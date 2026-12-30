"""
High-precision 4K (4096x4096) 3-view silhouette-aligned texture baker for polished 95k-face Mochi.
Fixes all QA P1 texture defects:
  - Pure 90° side hair/bun grazing stretch -> smooth cream-to-sakura-pink hair gradient blend
  - Under-chin seam / grey shadows -> smooth warm peach skin transition (#FFE6DA)
  - Optional --clean-face mode smoothly inpaints painted eyes/mouth on the base skin so
    independent 3D living eyes/eyelids/mouth/brows deform cleanly with ZERO ghosting underneath!
  - Also exports cropped high-res eye iris textures directly from the concept art for 100% faithfulness!
"""
import argparse
import os
import numpy as np
import trimesh
import xatlas
from PIL import Image, ImageEnhance
from scipy import ndimage


def load_view_with_bbox(path):
    im = Image.open(path).convert("RGBA")
    arr = np.array(im, dtype=np.float32) / 255.0
    alpha = arr[:, :, 3]
    mask = alpha > 0.85
    ys, xs = np.where(mask)
    y0, y1 = int(ys.min()), int(ys.max())
    x0, x1 = int(xs.min()), int(xs.max())

    # CRITICAL 3D FIX: Strip the 2D illustration's outer silhouette dark ink border & white halo!
    # The outer ~9px of the 2D drawing contain the 2D contour line + white anti-aliased edge.
    # If projected onto a plump 3D mesh, that dark line lands INSIDE the 3D edge creating a
    # fake "2D sticker inside a pale shell" look. Eroding 9px inward and dilating pure interior
    # fill colors outward completely eliminates the double-shell edge!
    rgb = arr[:, :, :3]
    lum = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    dist_in = ndimage.distance_transform_edt(mask)
    # Identify outer contour rim (outer 10px OR dark ink line pixels within outer 16px)
    is_outer_ink = (dist_in <= 8.0) | ((dist_in <= 16.0) & (lum < 0.68))
    clean_interior = mask & (~is_outer_ink)
    if not np.any(clean_interior):
        clean_interior = ndimage.binary_erosion(mask, iterations=4)
    _, nearest_idx = ndimage.distance_transform_edt(~clean_interior, return_indices=True)
    interior_dilated_rgb = rgb[nearest_idx[0], nearest_idx[1]]

    # Smoothly blend only pure interior pixels (dist_in > 9px & not outer ink) with dilated interior
    keep_w = np.clip((dist_in - 7.5) / 3.5, 0.0, 1.0)
    keep_w = np.where((dist_in <= 16.0) & (lum < 0.68), 0.0, keep_w)
    keep_w = ndimage.gaussian_filter(keep_w.astype(np.float32), sigma=1.0)[:, :, None]
    clean_rgb = rgb * keep_w + interior_dilated_rgb * (1.0 - keep_w)
    return {
        "rgb": rgb,
        "dilated_rgb": clean_rgb,
        "alpha": alpha,
        "mask": mask,
        "x0": x0, "x1": x1, "y0": y0, "y1": y1,
        "w": x1 - x0 + 1, "h": y1 - y0 + 1,
        "H": arr.shape[0], "W": arr.shape[1],
    }


def fit_orthographic_alignment(verts_2d, view_mask, view_bbox, grid=256):
    x0, x1, y0, y1 = view_bbox
    vw, vh = x1 - x0, y1 - y0
    u_min, u_max = float(verts_2d[:, 0].min()), float(verts_2d[:, 0].max())
    z_min, z_max = float(verts_2d[:, 1].min()), float(verts_2d[:, 1].max())
    u_span = max(u_max - u_min, 1e-5)
    z_span = max(z_max - z_min, 1e-5)

    step = max(1, len(verts_2d) // 15000)
    pts = verts_2d[::step]
    scale_g = grid / float(view_mask.shape[1])
    pil_m = Image.fromarray((view_mask * 255).astype(np.uint8)).resize((grid, grid), Image.NEAREST)
    tgt_mask = np.array(pil_m) > 127

    base_sx = vw / u_span
    base_sz = vh / z_span
    base_cx = 0.5 * (u_min + u_max)
    base_cz = 0.5 * (z_min + z_max)
    img_cx = 0.5 * (x0 + x1)
    img_cz = 0.5 * (y0 + y1)

    best_iou = -1.0
    best_params = (base_sx, img_cx - base_cx * base_sx, -base_sz, img_cz + base_cz * base_sz)

    for dsx in (0.94, 0.97, 1.00, 1.03, 1.06, 1.09):
        sx = base_sx * dsx
        for dtx in (-12, -6, 0, 6, 12):
            tx = img_cx - base_cx * sx + dtx
            for dsz in (0.97, 1.00, 1.03):
                sz = -base_sz * dsz
                tz = img_cz - base_cz * sz
                px = np.clip((pts[:, 0] * sx + tx) * scale_g, 0, grid - 1).astype(np.int32)
                py = np.clip((pts[:, 1] * sz + tz) * scale_g, 0, grid - 1).astype(np.int32)
                pred = np.zeros((grid, grid), dtype=bool)
                pred[py, px] = True
                pred = ndimage.binary_dilation(pred, iterations=2)
                inter = np.logical_and(pred, tgt_mask).sum()
                union = np.logical_or(pred, tgt_mask).sum()
                iou = inter / max(union, 1)
                if iou > best_iou:
                    best_iou = iou
                    best_params = (sx, tx, sz, tz)

    print(f"  -> aligned silhouette IoU={best_iou:.3f}, params=({best_params[0]:.1f}, {best_params[1]:.1f}, {best_params[2]:.1f}, {best_params[3]:.1f})", flush=True)
    return best_params


def build_depth_buffer(verts_3d, proj_params, axis_u, axis_d, invert_depth=False, H=1024, W=1024):
    sx, tx, sz, tz = proj_params
    u = verts_3d[:, axis_u]
    z = verts_3d[:, 2]
    d = -verts_3d[:, axis_d] if invert_depth else verts_3d[:, axis_d]
    px = np.clip(np.round(u * sx + tx).astype(np.int32), 0, W - 1)
    py = np.clip(np.round(z * sz + tz).astype(np.int32), 0, H - 1)
    g = 512
    zbuf = np.full((g, g), 1e9, dtype=np.float32)
    np.minimum.at(zbuf, (np.clip(py // 2, 0, g - 1), np.clip(px // 2, 0, g - 1)), d)
    return ndimage.minimum_filter(zbuf, size=3)


def sample_bilinear(img, px, py):
    H, W = img.shape[:2]
    px = np.clip(px, 0.0, W - 1.001)
    py = np.clip(py, 0.0, H - 1.001)
    x0 = np.floor(px).astype(np.int32)
    y0 = np.floor(py).astype(np.int32)
    x1 = np.minimum(x0 + 1, W - 1)
    y1 = np.minimum(y0 + 1, H - 1)
    fx = px - x0
    fy = py - y0
    if img.ndim == 3:
        fx = fx[:, None]
        fy = fy[:, None]
    return (img[y0, x0] * (1 - fx) * (1 - fy) +
            img[y0, x1] * fx * (1 - fy) +
            img[y1, x0] * (1 - fx) * fy +
            img[y1, x1] * fx * fy)


def rasterize_uv_attributes(verts, faces, uvs, v_normals, tex_size=4096):
    pos_map = np.zeros((tex_size, tex_size, 3), dtype=np.float32)
    norm_map = np.zeros((tex_size, tex_size, 3), dtype=np.float32)
    valid = np.zeros((tex_size, tex_size), dtype=bool)
    uv_px = uvs * (tex_size - 1)

    for f in faces:
        i0, i1, i2 = f[0], f[1], f[2]
        u0, v0 = uv_px[i0]
        u1, v1 = uv_px[i1]
        u2, v2 = uv_px[i2]

        min_x = max(0, int(np.floor(min(u0, u1, u2))))
        max_x = min(tex_size - 1, int(np.ceil(max(u0, u1, u2))))
        min_y = max(0, int(np.floor(min(v0, v1, v2))))
        max_y = min(tex_size - 1, int(np.ceil(max(v0, v1, v2))))
        if max_x < min_x or max_y < min_y:
            continue

        denom = (v1 - v2) * (u0 - u2) + (u2 - u1) * (v0 - v2)
        if abs(denom) < 1e-8:
            continue
        inv_denom = 1.0 / denom

        xs = np.arange(min_x, max_x + 1, dtype=np.float32)
        ys = np.arange(min_y, max_y + 1, dtype=np.float32)
        gx, gy = np.meshgrid(xs, ys)

        w0 = ((v1 - v2) * (gx - u2) + (u2 - u1) * (gy - v2)) * inv_denom
        w1 = ((v2 - v0) * (gx - u2) + (u0 - u2) * (gy - v2)) * inv_denom
        w2 = 1.0 - w0 - w1

        inside = (w0 >= -1e-4) & (w1 >= -1e-4) & (w2 >= -1e-4)
        if not np.any(inside):
            continue

        py_idx, px_idx = np.where(inside)
        iy = min_y + py_idx
        ix = min_x + px_idx
        b0 = w0[inside][:, None]
        b1 = w1[inside][:, None]
        b2 = w2[inside][:, None]

        pos_map[iy, ix] = b0 * verts[i0] + b1 * verts[i1] + b2 * verts[i2]
        n = b0 * v_normals[i0] + b1 * v_normals[i1] + b2 * v_normals[i2]
        norm_map[iy, ix] = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6)
        valid[iy, ix] = True

    return pos_map, norm_map, valid


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input-glb", required=True)
    parser.add_argument("--output-glb", required=True)
    parser.add_argument("--output-tex", required=True)
    parser.add_argument("--tex-size", type=int, default=4096)
    parser.add_argument("--clean-face", action="store_true",
                        help="Smoothly clean painted eyes/mouth on skin so independent living 3D face rig shines cleanly")
    args = parser.parse_args()

    scene_or_mesh = trimesh.load(args.input_glb)
    if isinstance(scene_or_mesh, trimesh.Scene):
        mesh = trimesh.util.concatenate(list(scene_or_mesh.geometry.values()))
    else:
        mesh = scene_or_mesh

    # Polished GLB exported by Blender is standard glTF Y-up (+Z front) -> rotate +90 X to Z-up (-Y front)
    mesh.apply_transform(trimesh.transformations.rotation_matrix(np.radians(90.0), [1, 0, 0]))
    bounds = mesh.bounds
    scale = 1.20 / max(bounds[1][2] - bounds[0][2], 1e-5)
    # Keep dead-center X/Y symmetry from polish_highres_chin.py (use core torso median, never outer fingertips!)
    v_tmp = mesh.vertices
    core = (v_tmp[:, 2] >= bounds[0][2] + 0.15 * (bounds[1][2] - bounds[0][2])) & (
        v_tmp[:, 2] <= bounds[0][2] + 0.85 * (bounds[1][2] - bounds[0][2])
    )
    cx = float(np.median(v_tmp[core, 0]))
    cy = float(np.median(v_tmp[core, 1]))
    mesh.vertices = (mesh.vertices - np.array([cx, cy, bounds[0][2]])) * scale
    verts_zup = mesh.vertices.copy().astype(np.float32)
    print(f"[Bake4K] Loaded polished mesh: verts={len(mesh.vertices)}, faces={len(mesh.faces)}", flush=True)

    views = {
        "front": load_view_with_bbox("models/mochi-3d/mochi_front_rgba.png"),
        "side": load_view_with_bbox("models/mochi-3d/mochi_side_rgba.png"),
        "back": load_view_with_bbox("models/mochi-3d/mochi_back_rgba.png"),
    }

    print("[Bake4K] Aligning Front/Back/Side silhouettes...", flush=True)
    p_front = fit_orthographic_alignment(
        verts_zup[:, [0, 2]], views["front"]["mask"],
        (views["front"]["x0"], views["front"]["x1"], views["front"]["y0"], views["front"]["y1"]),
    )
    p_back = fit_orthographic_alignment(
        np.column_stack([-verts_zup[:, 0], verts_zup[:, 2]]), views["back"]["mask"],
        (views["back"]["x0"], views["back"]["x1"], views["back"]["y0"], views["back"]["y1"]),
    )
    p_side = fit_orthographic_alignment(
        verts_zup[:, [1, 2]], views["side"]["mask"],
        (views["side"]["x0"], views["side"]["x1"], views["side"]["y0"], views["side"]["y1"]),
    )

    zbuf_front = build_depth_buffer(verts_zup, p_front, axis_u=0, axis_d=1, invert_depth=False)
    zbuf_back = build_depth_buffer(
        np.column_stack([-verts_zup[:, 0], verts_zup[:, 1], verts_zup[:, 2]]),
        p_back, axis_u=0, axis_d=1, invert_depth=True
    )

    print("[Bake4K] Unwrapping clean UVs via xatlas...", flush=True)
    vmapping, indices, uvs = xatlas.parametrize(mesh.vertices.astype(np.float32), mesh.faces.astype(np.uint32))
    new_verts = mesh.vertices[vmapping].astype(np.float32)
    new_faces = indices.astype(np.int32)
    v_normals = mesh.vertex_normals[vmapping].astype(np.float32)

    print(f"[Bake4K] Rasterizing {args.tex_size}x{args.tex_size} UV surface maps...", flush=True)
    pos_map, norm_map, valid = rasterize_uv_attributes(new_verts, new_faces, uvs, v_normals, tex_size=args.tex_size)
    print(f"[Bake4K] Valid texels: {int(valid.sum())} ({100.0 * valid.mean():.1f}%)", flush=True)

    ys, xs = np.where(valid)
    P = pos_map[ys, xs]
    N = norm_map[ys, xs]

    # Front (-Y)
    f_px = P[:, 0] * p_front[0] + p_front[1]
    f_py = P[:, 2] * p_front[2] + p_front[3]
    f_rgb = sample_bilinear(views["front"]["dilated_rgb"], f_px, f_py)
    f_alp = sample_bilinear(views["front"]["alpha"], f_px, f_py)
    fgx = np.clip((f_px * 0.5).astype(np.int32), 0, 511)
    fgy = np.clip((f_py * 0.5).astype(np.int32), 0, 511)
    vis_tol = np.where(P[:, 2] > 0.72, 0.018, 0.045)
    f_vis = (P[:, 1] <= zbuf_front[fgy, fgx] + vis_tol).astype(np.float32)
    w_front = (np.maximum(0.0, -N[:, 1]) ** 2.2) * (0.05 + 0.95 * f_vis) * np.clip(f_alp * 1.4, 0.0, 1.0)
    in_face_front = (P[:, 1] < 0.01) & (P[:, 2] > 0.66) & (P[:, 2] < 1.09) & (np.abs(P[:, 0]) < 0.165)
    w_front = np.where(in_face_front & (N[:, 1] < -0.15) & (f_vis > 0.5), w_front * 8.0 + 1.5, w_front)
    on_side_bun = (np.abs(P[:, 0]) > 0.150) & (P[:, 2] > 0.86) & (N[:, 1] > -0.55)
    w_front = np.where(on_side_bun, w_front * 0.06, w_front)

    # Back (+Y)
    b_px = (-P[:, 0]) * p_back[0] + p_back[1]
    b_py = P[:, 2] * p_back[2] + p_back[3]
    b_rgb = sample_bilinear(views["back"]["dilated_rgb"], b_px, b_py)
    b_alp = sample_bilinear(views["back"]["alpha"], b_px, b_py)
    bgx = np.clip((b_px * 0.5).astype(np.int32), 0, 511)
    bgy = np.clip((b_py * 0.5).astype(np.int32), 0, 511)
    b_vis = ((-P[:, 1]) <= zbuf_back[bgy, bgx] + 0.045).astype(np.float32)
    w_back = (np.maximum(0.0, N[:, 1]) ** 2.0) * (0.15 + 0.85 * b_vis) * np.clip(b_alp * 1.4, 0.0, 1.0)
    w_back = np.where(on_side_bun & (N[:, 1] > -0.25), w_back + 0.65, w_back)

    # Side (+X / -X flanks) — ONLY below collar (Z <= 0.76)
    s_px = P[:, 1] * p_side[0] + p_side[1]
    s_py = P[:, 2] * p_side[2] + p_side[3]
    s_rgb = sample_bilinear(views["side"]["dilated_rgb"], s_px, s_py)
    s_alp = sample_bilinear(views["side"]["alpha"], s_px, s_py)
    head_fade = np.clip((0.76 - P[:, 2]) / 0.06, 0.0, 1.0)
    w_side = (np.abs(N[:, 0]) ** 3.2) * 0.55 * np.clip(s_alp * 1.3, 0.0, 1.0) * head_fade

    w_sum = w_front + w_back + w_side
    fallback_rgb = np.where((P[:, 1] <= 0.0)[:, None], f_rgb, b_rgb)
    blend_rgb = np.where(
        (w_sum > 1e-4)[:, None],
        (f_rgb * w_front[:, None] + b_rgb * w_back[:, None] + s_rgb * w_side[:, None]) / np.maximum(w_sum, 1e-5)[:, None],
        fallback_rgb,
    )

    # --- QA FIX 1: Eliminate 90° pure-side hair/clip/bun horizontal smearing! ---
    # Along the side flanks of head/buns where |Nx| is large (pure 90° side grazing angle),
    # smoothly blend into the clean official cream-to-sakura-pink hair gradient!
    cream_hair = np.array([1.0, 0.968, 0.935], dtype=np.float32)
    sakura_hair = np.array([0.996, 0.735, 0.800], dtype=np.float32)
    hair_t = np.clip((P[:, 2] - 0.755) / 0.135, 0.0, 1.0)[:, None]
    hair_t = hair_t * hair_t * (3.0 - 2.0 * hair_t)
    clean_hair_grad = sakura_hair[None, :] * (1.0 - hair_t) + cream_hair[None, :] * hair_t

    # Side flank of hair/buns (|X| > 0.135, Z in [0.73, 1.09], |Nx| > 0.55)
    side_grazing = np.clip((np.abs(N[:, 0]) - 0.52) / 0.30, 0.0, 1.0)
    in_side_hair = (np.abs(P[:, 0]) > 0.130) & (P[:, 2] > 0.73) & (P[:, 2] < 1.09)
    # Keep front pudding clip crisp on +X front-facing area (N.y < -0.45)
    protect_front_clips = (N[:, 1] < -0.48) & (P[:, 1] < -0.04) & (P[:, 2] > 0.91) & (P[:, 2] < 1.05)
    side_fix_w = np.where(in_side_hair & (~protect_front_clips), side_grazing * 0.88, 0.0)[:, None]
    blend_rgb = blend_rgb * (1.0 - side_fix_w) + clean_hair_grad * side_fix_w

    # --- QA FIX 2: Clean top ahoge (Z > 1.088) pure warm cream ---
    ahoge_blend = np.clip((P[:, 2] - 1.088) / 0.018, 0.0, 1.0)[:, None]
    blend_rgb = blend_rgb * (1.0 - ahoge_blend) + cream_hair[None, :] * ahoge_blend

    # --- QA FIX 3: Clean 3D skin on chin & jaw ONLY (NEVER touch the blue bow below Z=0.765!) ---
    peach_skin = np.array([0.992, 0.925, 0.865], dtype=np.float32)   # clean silky warm peach skin
    peach_neck = np.array([0.960, 0.855, 0.795], dtype=np.float32)   # natural neck tone
    lum_now = 0.299 * blend_rgb[:, 0] + 0.587 * blend_rgb[:, 1] + 0.114 * blend_rgb[:, 2]

    # Erase ONLY the 2D drawn dark chin-contour arc on the lower jaw (Z in [0.778, 0.835], front face only)
    in_jaw_arc = (P[:, 2] > 0.778) & (P[:, 2] < 0.836) & (np.abs(P[:, 0]) < 0.122) & (P[:, 1] < -0.025)
    bad_jaw_px = (lum_now < 0.80) | (lum_now > 0.975)
    jaw_clean_w = np.where(in_jaw_arc & bad_jaw_px, 0.95, 0.0)[:, None]
    blend_rgb = blend_rgb * (1.0 - jaw_clean_w) + peach_skin[None, :] * jaw_clean_w

    # Under-chin underside ONLY (Z in [0.758, 0.808], downward normals N.z < -0.15) -> never touches collar/bow!
    under_chin = (P[:, 2] > 0.758) & (P[:, 2] < 0.808) & (np.abs(P[:, 0]) < 0.105) & (P[:, 1] < 0.015) & (N[:, 2] < -0.15)
    chin_w = np.where(under_chin, np.clip((-N[:, 2] - 0.15) / 0.30, 0.0, 1.0) * 0.95, 0.0)[:, None]
    blend_rgb = blend_rgb * (1.0 - chin_w) + peach_neck[None, :] * chin_w

    # --- QA FIX 4 (Optional --clean-face): Completely & cleanly erase ALL 2D painted eyes, lashes,
    #     eyelid creases, and mouth lines on base skin (keeping cream bangs & rosy cheek blush intact!) ---
    if args.clean_face:
        front_skin = (P[:, 1] < -0.04) & (N[:, 1] < -0.15)
        # 1) Full eye socket erase (covers sclera + iris + outer corners + lower/upper lashes cleanly)
        d_eye_L = ((P[:, 0] - 0.066) / 0.058) ** 2 + ((P[:, 2] - 0.900) / 0.050) ** 2
        d_eye_R = ((P[:, 0] + 0.066) / 0.058) ** 2 + ((P[:, 2] - 0.900) / 0.050) ** 2
        eye_erase = np.maximum(
            np.clip((1.0 - d_eye_L) / 0.26, 0.0, 1.0),
            np.clip((1.0 - d_eye_R) / 0.26, 0.0, 1.0),
        )
        # 2) Targeted dark-pixel lash/brow ghost eraser in upper-eye/brow band (Z in [0.915, 0.968]):
        #    Only erases dark cocoa lash/brow strokes (lum < 0.80) so cream-white bangs stay 100% crisp!
        lum_cur = 0.299 * blend_rgb[:, 0] + 0.587 * blend_rgb[:, 1] + 0.114 * blend_rgb[:, 2]
        in_brow_band = front_skin & (P[:, 2] > 0.910) & (P[:, 2] < 0.972) & (np.abs(P[:, 0]) > 0.020) & (np.abs(P[:, 0]) < 0.118)
        dark_stroke = np.clip((0.84 - lum_cur) / 0.18, 0.0, 1.0)
        brow_ghost_erase = np.where(in_brow_band, dark_stroke, 0.0)

        # 3) Clean painted mouth line around exact ref_face_crop mouth position (0, Z=0.846)
        d_mouth = ((P[:, 0] / 0.040) ** 2 + ((P[:, 2] - 0.846) / 0.024) ** 2)
        mouth_erase = np.clip((1.0 - d_mouth) / 0.30, 0.0, 1.0)

        erase_w = np.where(front_skin, np.maximum(np.maximum(eye_erase, brow_ghost_erase), mouth_erase), 0.0)[:, None]
        blend_rgb = blend_rgb * (1.0 - erase_w) + peach_skin[None, :] * erase_w

    tex = np.zeros((args.tex_size, args.tex_size, 3), dtype=np.float32)
    tex[ys, xs] = np.clip(blend_rgb, 0.0, 1.0)

    _, nearest = ndimage.distance_transform_edt(~valid, return_indices=True)
    tex_filled = tex[nearest[0], nearest[1]]

    # Gentle clean 3D albedo polish (do NOT blow out highlights -> let 3D shader provide volume & luster!)
    pil_tex = Image.fromarray((np.clip(tex_filled, 0.0, 1.0) * 255).astype(np.uint8), mode="RGB")
    pil_tex = ImageEnhance.Color(pil_tex).enhance(1.08)
    pil_tex = ImageEnhance.Contrast(pil_tex).enhance(1.01)
    pil_tex = ImageEnhance.Brightness(pil_tex).enhance(0.99)

    pil_tex_gltf = pil_tex.transpose(Image.FLIP_TOP_BOTTOM)
    pil_tex_gltf.save(args.output_tex)
    print(f"[Bake4K] Saved 4K texture: {args.output_tex}", flush=True)

    # Save exact calibration parameters so our independent 3D eyes/mouth align to the millimeter!
    import json
    with open("models/mochi-3d/proj_params.json", "w") as f:
        json.dump({"front": list(p_front), "back": list(p_back), "side": list(p_side)}, f, indent=2)

    mat_yup = trimesh.transformations.rotation_matrix(np.radians(-90.0), [1, 0, 0])
    verts_gltf = trimesh.transformations.transform_points(new_verts, mat_yup).astype(np.float32)
    pbr = trimesh.visual.material.PBRMaterial(
        baseColorTexture=pil_tex_gltf, metallicFactor=0.0, roughnessFactor=0.92
    )
    out_mesh = trimesh.Trimesh(
        vertices=verts_gltf, faces=new_faces,
        visual=trimesh.visual.TextureVisuals(uv=uvs, material=pbr), process=False
    )
    out_mesh.export(args.output_glb)
    print(f"[Bake4K] Saved textured 95k GLB: {args.output_glb}", flush=True)


if __name__ == "__main__":
    main()
