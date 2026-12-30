"""
Pro-grade 3-view (Front / Side / Back) silhouette-aligned + Z-buffer visibility-aware
2K anime texture baker for Mochi (TripoSG 839k-face sculpt -> crisp 55k-face textured GLB).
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
    arr = np.array(im, dtype=np.float32) / 255.0  # H x W x 4
    alpha = arr[:, :, 3]
    mask = alpha > 0.5
    ys, xs = np.where(mask)
    y0, y1 = int(ys.min()), int(ys.max())
    x0, x1 = int(xs.min()), int(xs.max())
    # Erode by 3px before EDT dilation so any slight 3D overhang samples CLEAN interior pastel color
    # (sakura pink tips, cream wool, skin) instead of the dark outer 2D ink line!
    interior = ndimage.binary_erosion(mask, iterations=3)
    if not np.any(interior):
        interior = mask
    _, nearest_idx = ndimage.distance_transform_edt(~interior, return_indices=True)
    interior_dilated_rgb = arr[nearest_idx[0], nearest_idx[1], :3]
    # Keep crisp original pixels well inside interior, smoothly blend to clean interior color at silhouette edge
    dist_in = ndimage.distance_transform_edt(mask)
    edge_blend = np.clip((dist_in - 1.0) / 3.0, 0.0, 1.0)[:, :, None]
    clean_rgb = arr[:, :, :3] * edge_blend + interior_dilated_rgb * (1.0 - edge_blend)
    return {
        "rgb": arr[:, :, :3],
        "dilated_rgb": clean_rgb,
        "alpha": alpha,
        "mask": mask,
        "x0": x0, "x1": x1, "y0": y0, "y1": y1,
        "w": x1 - x0 + 1, "h": y1 - y0 + 1,
        "H": arr.shape[0], "W": arr.shape[1],
    }


def fit_orthographic_alignment(verts_2d, view_mask, view_bbox, grid=256):
    """
    Find optimal (sx, tx, sz, tz) mapping mesh 2D coords (u_m, z_m) -> image pixels (px, py)
    by maximizing silhouette IoU against the 2D turnaround alpha mask!
    """
    x0, x1, y0, y1 = view_bbox
    vw = x1 - x0
    vh = y1 - y0
    u_min, u_max = float(verts_2d[:, 0].min()), float(verts_2d[:, 0].max())
    z_min, z_max = float(verts_2d[:, 1].min()), float(verts_2d[:, 1].max())
    u_span = max(u_max - u_min, 1e-5)
    z_span = max(z_max - z_min, 1e-5)

    # Subsample mesh points for super-fast IoU search (~15k pts)
    step = max(1, len(verts_2d) // 15000)
    pts = verts_2d[::step]

    # Downsample target view mask to 256x256 for fast IoU
    H, W = view_mask.shape
    scale_g = grid / float(W)
    pil_m = Image.fromarray((view_mask * 255).astype(np.uint8)).resize((grid, grid), Image.NEAREST)
    tgt_mask = np.array(pil_m) > 127

    # Baseline mapping: match bbox
    base_sx = vw / u_span
    base_sz = vh / z_span
    base_cx = 0.5 * (u_min + u_max)
    base_cz = 0.5 * (z_min + z_max)
    img_cx = 0.5 * (x0 + x1)
    img_cz = 0.5 * (y0 + y1)

    best_iou = -1.0
    best_params = (base_sx, img_cx - base_cx * base_sx, -base_sz, img_cz + base_cz * base_sz)

    # Search small scale & horizontal offset perturbations around bbox match
    for dsx in (0.94, 0.97, 1.00, 1.03, 1.06, 1.09):
        sx = base_sx * dsx
        for dtx in (-14, -7, 0, 7, 14):
            tx = img_cx - base_cx * sx + dtx
            for dsz in (0.97, 1.00, 1.03):
                sz = -base_sz * dsz
                tz = img_cz - base_cz * sz
                px = np.clip((pts[:, 0] * sx + tx) * scale_g, 0, grid - 1).astype(np.int32)
                py = np.clip((pts[:, 1] * sz + tz) * scale_g, 0, grid - 1).astype(np.int32)
                pred = np.zeros((grid, grid), dtype=bool)
                pred[py, px] = True
                # Light 1px dilation fills point-cloud sparsity
                pred = ndimage.binary_dilation(pred, iterations=2)
                inter = np.logical_and(pred, tgt_mask).sum()
                union = np.logical_or(pred, tgt_mask).sum()
                iou = inter / max(union, 1)
                if iou > best_iou:
                    best_iou = iou
                    best_params = (sx, tx, sz, tz)

    print(f"  -> aligned silhouette IoU={best_iou:.3f}, params=({best_params[0]:.1f}, {best_params[1]:.1f}, {best_params[2]:.1f}, {best_params[3]:.1f})")
    return best_params


def build_depth_buffer(verts_3d, proj_params, axis_u, axis_d, invert_depth=False, H=1024, W=1024):
    """
    Build a smooth 2D minimum-depth buffer (closest surface to camera) so occluded surfaces
    (like back of bangs or inner torso behind arms) don't receive front projection bleeding!
    """
    sx, tx, sz, tz = proj_params
    u = verts_3d[:, axis_u]
    z = verts_3d[:, 2]
    d = -verts_3d[:, axis_d] if invert_depth else verts_3d[:, axis_d]

    px = np.clip(np.round(u * sx + tx).astype(np.int32), 0, W - 1)
    py = np.clip(np.round(z * sz + tz).astype(np.int32), 0, H - 1)

    # Use 512x512 depth grid with small dilation so sparse vertices form watertight depth map
    g = 512
    gpx = np.clip(px // 2, 0, g - 1)
    gpy = np.clip(py // 2, 0, g - 1)
    zbuf = np.full((g, g), 1e9, dtype=np.float32)
    np.minimum.at(zbuf, (gpy, gpx), d)
    # 3x3 min filter closes tiny gaps between mesh vertices
    zbuf = ndimage.minimum_filter(zbuf, size=3)
    return zbuf


def sample_bilinear(img, px, py):
    H, W = img.shape[:2]
    px = np.clip(px, 0.0, W - 1.001)
    py = np.clip(py, 0.0, H - 1.001)
    x0 = np.floor(px).astype(np.int32)
    y0 = np.floor(py).astype(np.int32)
    x1 = np.minimum(x0 + 1, W - 1)
    y1 = np.minimum(y0 + 1, H - 1)
    fx = (px - x0)
    fy = (py - y0)
    if img.ndim == 3:
        fx = fx[:, None]
        fy = fy[:, None]
    return (img[y0, x0] * (1 - fx) * (1 - fy) +
            img[y0, x1] * fx * (1 - fy) +
            img[y1, x0] * (1 - fx) * fy +
            img[y1, x1] * fx * fy)


def rasterize_uv_attributes(verts, faces, uvs, v_normals, tex_size=2048):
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
    parser.add_argument("--rot-x-deg", type=float, default=90.0)
    parser.add_argument("--rot-z-deg", type=float, default=0.0)
    parser.add_argument("--tex-size", type=int, default=2048)
    parser.add_argument("--target-faces", type=int, default=55000)
    args = parser.parse_args()

    scene_or_mesh = trimesh.load(args.input_glb)
    if isinstance(scene_or_mesh, trimesh.Scene):
        mesh = trimesh.util.concatenate(list(scene_or_mesh.geometry.values()))
    else:
        mesh = scene_or_mesh

    print(f"[Bake] Raw mesh: verts={len(mesh.vertices)}, faces={len(mesh.faces)}", flush=True)

    # Rotate to Blender Z-up, facing -Y
    if abs(args.rot_x_deg) > 1e-3:
        mesh.apply_transform(trimesh.transformations.rotation_matrix(np.radians(args.rot_x_deg), [1, 0, 0]))
    if abs(args.rot_z_deg) > 1e-3:
        mesh.apply_transform(trimesh.transformations.rotation_matrix(np.radians(args.rot_z_deg), [0, 0, 1]))

    # Normalize to 1.20m height, feet on Z=0, centered X/Y
    bounds = mesh.bounds
    spans = bounds[1] - bounds[0]
    scale = 1.20 / max(spans[2], 1e-5)
    mesh.vertices = (mesh.vertices - np.array([
        0.5 * (bounds[0][0] + bounds[1][0]),
        0.5 * (bounds[0][1] + bounds[1][1]),
        bounds[0][2],
    ])) * scale
    raw_verts_zup = mesh.vertices.copy().astype(np.float32)

    # Decimate smoothly to ~55k crisp triangles
    if args.target_faces > 0 and len(mesh.faces) > args.target_faces:
        import fast_simplification
        ratio = 1.0 - (args.target_faces / len(mesh.faces))
        v_s, f_s = fast_simplification.simplify(
            mesh.vertices.astype(np.float32),
            mesh.faces.astype(np.int32),
            target_reduction=float(np.clip(ratio, 0.05, 0.96)),
        )
        mesh = trimesh.Trimesh(vertices=v_s, faces=f_s, process=True)
        # Keep original crisp manifold geometry straight from 839k TripoSG sculpt (no Taubin spike artifacts!)
        print(f"[Bake] Decimated crisp mesh: verts={len(mesh.vertices)}, faces={len(mesh.faces)}", flush=True)

    # Load 3 turnaround views
    views = {
        "front": load_view_with_bbox("models/mochi-3d/mochi_front_rgba.png"),
        "side": load_view_with_bbox("models/mochi-3d/mochi_side_rgba.png"),
        "back": load_view_with_bbox("models/mochi-3d/mochi_back_rgba.png"),
    }

    # Silhouette-align each view automatically!
    print("[Bake] Aligning Front view (-Y)...", flush=True)
    p_front = fit_orthographic_alignment(
        raw_verts_zup[:, [0, 2]],
        views["front"]["mask"],
        (views["front"]["x0"], views["front"]["x1"], views["front"]["y0"], views["front"]["y1"]),
    )
    print("[Bake] Aligning Back view (+Y)...", flush=True)
    # In Back view (+Y looking toward -Y), viewer-left is +X -> negate X!
    p_back = fit_orthographic_alignment(
        np.column_stack([-raw_verts_zup[:, 0], raw_verts_zup[:, 2]]),
        views["back"]["mask"],
        (views["back"]["x0"], views["back"]["x1"], views["back"]["y0"], views["back"]["y1"]),
    )
    print("[Bake] Aligning Side view (+X, facing left in image -> -Y is left)...", flush=True)
    p_side = fit_orthographic_alignment(
        raw_verts_zup[:, [1, 2]],
        views["side"]["mask"],
        (views["side"]["x0"], views["side"]["x1"], views["side"]["y0"], views["side"]["y1"]),
    )

    # Build Z-buffers from dense 839k raw sculpt for accurate occlusion handling!
    zbuf_front = build_depth_buffer(raw_verts_zup, p_front, axis_u=0, axis_d=1, invert_depth=False)
    zbuf_back = build_depth_buffer(
        np.column_stack([-raw_verts_zup[:, 0], raw_verts_zup[:, 1], raw_verts_zup[:, 2]]),
        p_back, axis_u=0, axis_d=1, invert_depth=True
    )

    # UV unwrap with xatlas
    print("[Bake] Unwrapping UVs via xatlas...", flush=True)
    vmapping, indices, uvs = xatlas.parametrize(mesh.vertices.astype(np.float32), mesh.faces.astype(np.uint32))
    new_verts = mesh.vertices[vmapping].astype(np.float32)
    new_faces = indices.astype(np.int32)
    v_normals = mesh.vertex_normals[vmapping].astype(np.float32)

    print(f"[Bake] Rasterizing {args.tex_size}x{args.tex_size} UV maps...", flush=True)
    pos_map, norm_map, valid = rasterize_uv_attributes(new_verts, new_faces, uvs, v_normals, tex_size=args.tex_size)
    print(f"[Bake] Valid texels: {int(valid.sum())} ({100.0 * valid.mean():.1f}%)", flush=True)

    ys, xs = np.where(valid)
    P = pos_map[ys, xs]
    N = norm_map[ys, xs]

    # Sample Front (-Y)
    f_px = P[:, 0] * p_front[0] + p_front[1]
    f_py = P[:, 2] * p_front[2] + p_front[3]
    f_rgb = sample_bilinear(views["front"]["dilated_rgb"], f_px, f_py)
    f_alp = sample_bilinear(views["front"]["alpha"], f_px, f_py)
    # Front visibility test against front Z-buffer (tight 0.018m on head so bangs/eyes NEVER double-project!)
    fgx = np.clip((f_px * 0.5).astype(np.int32), 0, 511)
    fgy = np.clip((f_py * 0.5).astype(np.int32), 0, 511)
    vis_tol = np.where(P[:, 2] > 0.72, 0.018, 0.045)
    f_vis = (P[:, 1] <= zbuf_front[fgy, fgx] + vis_tol).astype(np.float32)
    w_front = (np.maximum(0.0, -N[:, 1]) ** 2.2) * (0.05 + 0.95 * f_vis) * np.clip(f_alp * 1.4, 0.0, 1.0)
    # Lock visible front face/eyes/cheeks/mouth/bangs cleanly to Front View!
    in_face_front = (P[:, 1] < 0.01) & (P[:, 2] > 0.66) & (P[:, 2] < 1.09) & (np.abs(P[:, 0]) < 0.165)
    w_front = np.where(in_face_front & (N[:, 1] < -0.15) & (f_vis > 0.5), w_front * 8.0 + 1.5, w_front)
    # Prevent front star/moon/pudding clips from smearing sideways onto the side of the buns
    on_side_bun = (np.abs(P[:, 0]) > 0.150) & (P[:, 2] > 0.86) & (N[:, 1] > -0.55)
    w_front = np.where(on_side_bun, w_front * 0.08, w_front)

    # Sample Back (+Y)
    b_px = (-P[:, 0]) * p_back[0] + p_back[1]
    b_py = P[:, 2] * p_back[2] + p_back[3]
    b_rgb = sample_bilinear(views["back"]["dilated_rgb"], b_px, b_py)
    b_alp = sample_bilinear(views["back"]["alpha"], b_px, b_py)
    bgx = np.clip((b_px * 0.5).astype(np.int32), 0, 511)
    bgy = np.clip((b_py * 0.5).astype(np.int32), 0, 511)
    b_vis = ((-P[:, 1]) <= zbuf_back[bgy, bgx] + 0.045).astype(np.float32)
    w_back = (np.maximum(0.0, N[:, 1]) ** 2.0) * (0.15 + 0.85 * b_vis) * np.clip(b_alp * 1.4, 0.0, 1.0)
    w_back = np.where(on_side_bun & (N[:, 1] > -0.25), w_back + 0.65, w_back)

    # Sample Side (+X / -X flanks) — ONLY on torso/sleeves/skirt/legs (Z <= 0.78), ZERO on head/clips so ZERO duplicate pudding/eye!
    s_px = P[:, 1] * p_side[0] + p_side[1]
    s_py = P[:, 2] * p_side[2] + p_side[3]
    s_rgb = sample_bilinear(views["side"]["dilated_rgb"], s_px, s_py)
    s_alp = sample_bilinear(views["side"]["alpha"], s_px, s_py)
    w_side = (np.abs(N[:, 0]) ** 3.2) * 0.55 * np.clip(s_alp * 1.3, 0.0, 1.0)
    # Smoothly fade out side projection above collar (Z > 0.74) so head/hair/clips come cleanly from Front + Back only!
    head_fade = np.clip((0.78 - P[:, 2]) / 0.06, 0.0, 1.0)
    w_side = w_side * head_fade

    w_sum = w_front + w_back + w_side
    fallback_rgb = np.where((P[:, 1] <= 0.0)[:, None], f_rgb, b_rgb)
    blend_rgb = np.where(
        (w_sum > 1e-4)[:, None],
        (f_rgb * w_front[:, None] + b_rgb * w_back[:, None] + s_rgb * w_side[:, None]) / np.maximum(w_sum, 1e-5)[:, None],
        fallback_rgb,
    )

    # Cleanly paint the delicate curved top ahoge (Z > 1.095) warm cream-white (#FFF8F0) — zero outline zebra stripes!
    cream_hair = np.array([1.0, 0.968, 0.935], dtype=np.float32)
    ahoge_blend = np.clip((P[:, 2] - 1.088) / 0.018, 0.0, 1.0)[:, None]
    blend_rgb = blend_rgb * (1.0 - ahoge_blend) + cream_hair[None, :] * ahoge_blend

    tex = np.zeros((args.tex_size, args.tex_size, 3), dtype=np.float32)
    tex[ys, xs] = np.clip(blend_rgb, 0.0, 1.0)

    # Dilate valid UV islands into empty gutters (eliminates seam bleeding)
    _, nearest = ndimage.distance_transform_edt(~valid, return_indices=True)
    tex_filled = tex[nearest[0], nearest[1]]

    # Subtle anime luster polish (richer pastel warmth, crisp eyes & sakura pink tips)
    pil_tex = Image.fromarray((np.clip(tex_filled, 0.0, 1.0) * 255).astype(np.uint8), mode="RGB")
    pil_tex = ImageEnhance.Color(pil_tex).enhance(1.14)
    pil_tex = ImageEnhance.Contrast(pil_tex).enhance(1.04)
    pil_tex = ImageEnhance.Brightness(pil_tex).enhance(1.00)

    # glTF UV convention: V=0 bottom -> flip top-bottom for PNG image
    pil_tex_gltf = pil_tex.transpose(Image.FLIP_TOP_BOTTOM)
    pil_tex_gltf.save(args.output_tex)
    print("[Bake] Saved 2K anime texture:", args.output_tex, flush=True)

    # Convert vertices back to standard glTF Y-up (+Z front) so Blender imports cleanly at Z=0..1.20 facing -Y!
    mat_yup = trimesh.transformations.rotation_matrix(np.radians(-90.0), [1, 0, 0])
    verts_gltf = trimesh.transformations.transform_points(new_verts, mat_yup).astype(np.float32)

    pbr = trimesh.visual.material.PBRMaterial(
        baseColorTexture=pil_tex_gltf,
        metallicFactor=0.0,
        roughnessFactor=0.78,
    )
    out_mesh = trimesh.Trimesh(
        vertices=verts_gltf,
        faces=new_faces,
        visual=trimesh.visual.TextureVisuals(uv=uvs, material=pbr),
        process=False,
    )
    out_mesh.export(args.output_glb)
    print("[Bake] Saved textured GLB:", args.output_glb, flush=True)


if __name__ == "__main__":
    main()
