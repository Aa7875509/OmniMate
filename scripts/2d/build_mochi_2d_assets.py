"""
Build Live2D-style layered 2D desktop companion assets for Mochi (小糯米) directly from:
  - assets/concept/character-expressions.png (3x3 unified high-res head & 9 adorable expressions)
  - assets/concept/character-turnaround.png  (full-body torso, collar, bow, cardigan, skirt, shoes)

ALL 9 heads, ahoge, blink overlay, and talking visemes are built strictly from ONE unified
high-res head template (character-expressions.png) mounted cleanly onto the cleaned full body
(character-turnaround.png), eliminating any double-face / double-cheek / eye-size-jump artifacts.

100% local pure Python (PIL + numpy + scipy) — zero non-commercial models or cloud dependencies.
Outputs into public/mochi-2d/:
  - rig.json                    : exact pixel anchors (canvas size, neck pivot, ahoge pivot, hitboxes)
  - layers/body.png             : cleaned full-body torso/collar/bow/cardigan/skirt/legs/shoes
  - layers/ahoge.png            : unified independent top ahoge curl for spring-damper bounce physics
  - layers/head_<expr>.png      : 9 unified high-res transparent head sprites (neutral, happy, shy,
                                  curious, pout, sad, surprised, sleepy, relaxed)
  - layers/blink.png            : interior-masked closed-eye overlay derived from relaxed head
  - layers/mouth_<closed|aa|ou|oh>.png : tight talking lip-sync viseme overlays
  - bust/expr_<expr>.png        : 9 standalone crisp bust expression sprites from the 3x3 sheet
And saves visual QA contact sheets to assets/mochi-2d/:
  - mochi_2d_qa_sheet.png       : 3x3 full-body expression verification grid
  - mochi_2d_face_zoom_qa.png   : 3x3 zoomed face close-up verification grid
  - mochi_2d_layers_qa.png      : body + head + neutral blink + surprised blink + mouth_aa board
"""
import json
import os
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = "/Users/toby/weball/fd/OmniMate"
TURN_PATH = os.path.join(ROOT, "assets/concept/character-turnaround.png")
EXPR_PATH = os.path.join(ROOT, "assets/concept/character-expressions.png")
PUB_DIR = os.path.join(ROOT, "public/mochi-2d")
LAYER_DIR = os.path.join(PUB_DIR, "layers")
BUST_DIR = os.path.join(PUB_DIR, "bust")
QA_DIR = os.path.join(ROOT, "assets/mochi-2d")
for d in (PUB_DIR, LAYER_DIR, BUST_DIR, QA_DIR):
    os.makedirs(d, exist_ok=True)

# 3x3 grid mapping matching docs/iterations/v2.13.0/01a-character-design.md
EXPR_GRID = [
    (0, 0, "happy"),
    (0, 1, "shy"),
    (0, 2, "curious"),
    (1, 0, "pout"),
    (1, 1, "sad"),
    (1, 2, "surprised"),
    (2, 0, "sleepy"),
    (2, 1, "neutral"),
    (2, 2, "relaxed"),
]

# Unified head mount geometry on 770x1326 Retina canvas
S_HEAD = 1.86
TARGET_CX = 390.0
TARGET_CHIN_Y = 463.0
BUST_CX = 165.0
BUST_CHIN_Y = 248.0


def smoothstep(x):
    t = np.clip(x, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def extract_clean_rgba(rgb_arr, bg_tol=22.0, seed_all_edges=True):
    """Flood-fill background matte removal with soft anti-aliased edge decontamination (zero white halo)."""
    arr = rgb_arr.astype(np.float32)
    H, W = arr.shape[:2]
    corner_patches = [
        arr[:8, :8].reshape(-1, 3),
        arr[:8, -8:].reshape(-1, 3),
    ]
    if seed_all_edges:
        corner_patches.extend([
            arr[-8:, :8].reshape(-1, 3),
            arr[-8:, -8:].reshape(-1, 3),
        ])
    bg_rgb = np.median(np.concatenate(corner_patches, axis=0), axis=0)

    dist_bg = np.linalg.norm(arr - bg_rgb[None, None, :], axis=2)
    is_bg_cand = dist_bg < bg_tol

    # Flood-fill strictly from exterior border so white collar/socks/hair interior stay opaque.
    seed = np.zeros((H, W), dtype=bool)
    seed[0, :] = is_bg_cand[0, :]
    seed[:, 0] = is_bg_cand[:, 0]
    seed[:, -1] = is_bg_cand[:, -1]
    if seed_all_edges:
        seed[-1, :] = is_bg_cand[-1, :]

    bg_mask = ndimage.binary_propagation(seed, mask=is_bg_cand)
    fg_mask = ~bg_mask

    dist_fg = ndimage.distance_transform_edt(fg_mask)
    alpha = np.where(fg_mask, 1.0, 0.0).astype(np.float32)
    border_in = fg_mask & (dist_fg <= 1.8)
    fringe_factor = np.clip((dist_bg - 6.0) / 28.0, 0.0, 1.0)
    alpha = np.where(border_in & (dist_bg < 28.0), fringe_factor, alpha)
    alpha = np.clip(ndimage.gaussian_filter(alpha, sigma=0.55) * 1.08 - 0.04, 0.0, 1.0)

    clean_rgb = arr.copy()
    semi = (alpha > 0.05) & (alpha < 0.96)
    a_safe = np.maximum(alpha, 0.25)[:, :, None]
    decontam = np.clip((arr - bg_rgb[None, None, :] * (1.0 - a_safe)) / a_safe, 0.0, 255.0)
    clean_rgb = np.where(semi[:, :, None], decontam, clean_rgb)

    rgba = np.concatenate([clean_rgb, (alpha * 255.0)[:, :, None]], axis=2)
    return np.clip(rgba, 0, 255).astype(np.uint8)


def find_face_landmarks(rgba, y_frac=(0.14, 0.36), x_frac=(0.30, 0.70)):
    """Locate left eye center, right eye center, and eye_dist strictly inside the face band."""
    H, W = rgba.shape[:2]
    rgb = rgba[:, :, :3].astype(np.float32)
    alp = rgba[:, :, 3] > 180
    y0, y1 = int(H * y_frac[0]), int(H * y_frac[1])
    x0, x1 = int(W * x_frac[0]), int(W * x_frac[1])
    s = rgb[y0:y1, x0:x1]
    sa = alp[y0:y1, x0:x1]
    amber = sa & ((s[:, :, 0] - s[:, :, 2]) > 45) & (s[:, :, 0] < 225) & (s[:, :, 1] < 185) & (s[:, :, 0] > 70)
    ys, xs = np.where(amber)
    ys = ys + y0
    xs = xs + x0
    cx_mid = W * 0.5
    left_m = xs < cx_mid - 10
    right_m = xs > cx_mid + 10
    lx, ly = float(np.median(xs[left_m])), float(np.median(ys[left_m]))
    rx, ry = float(np.median(xs[right_m])), float(np.median(ys[right_m]))
    return {
        "left_eye": (lx, ly),
        "right_eye": (rx, ry),
        "eye_cx": 0.5 * (lx + rx),
        "eye_cy": 0.5 * (ly + ry),
        "eye_dist": rx - lx,
    }


def keep_largest_component(rgba, alpha_thresh=20):
    out = rgba.copy()
    lbl, num = ndimage.label(out[:, :, 3] > alpha_thresh)
    if num > 1:
        sizes = ndimage.sum(out[:, :, 3] > alpha_thresh, lbl, range(1, num + 1))
        main_label = int(np.argmax(sizes)) + 1
        out[(lbl != main_label) & (lbl > 0), 3] = 0
    return out


def cut_bust_head_only(cell_rgba):
    """Cleanly cut head + hair + low twin buns ABOVE the scalloped collar & neck (zero collar pixels)."""
    H, W = cell_rgba.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    dx = np.abs(xx - BUST_CX)
    y_cut = np.where(
        dx <= 26.0,
        249.8 - 4.3 * (dx / 26.0) ** 2,
        np.where(dx <= 46.0, 245.5, 255.5),
    )
    y_cut_1d = ndimage.gaussian_filter1d(y_cut[0], sigma=2.5)
    y_cut_s = np.broadcast_to(y_cut_1d[None, :], (H, W))
    keep = np.clip((y_cut_s - yy) / 2.2, 0.0, 1.0)
    out = cell_rgba.copy()
    out[:, :, 3] = np.round(cell_rgba[:, :, 3].astype(np.float32) * keep).astype(np.uint8)
    return keep_largest_component(out, alpha_thresh=20)


def mount_to_canvas(sprite_330, W_CANV, H_CANV):
    nw = int(round(sprite_330.shape[1] * S_HEAD))
    nh = int(round(sprite_330.shape[0] * S_HEAD))
    pil_s = Image.fromarray(sprite_330, mode="RGBA").resize((nw, nh), Image.LANCZOS)
    tx = int(round(TARGET_CX - BUST_CX * S_HEAD))
    ty = int(round(TARGET_CHIN_Y - BUST_CHIN_Y * S_HEAD))
    canv = Image.new("RGBA", (W_CANV, H_CANV), (0, 0, 0, 0))
    canv.alpha_composite(pil_s, (tx, ty))
    return np.array(canv)


def main():
    # ------------------------------------------------------------------
    # 1. Extract & Clean Full-Body Front Mochi (body.png at 2x Retina!)
    # ------------------------------------------------------------------
    turn_im = Image.open(TURN_PATH).convert("RGB")
    t_arr = np.array(turn_im)
    front_crop = t_arr[:, :460]
    front_rgba = extract_clean_rgba(front_crop, bg_tol=20.0, seed_all_edges=True)

    ys, xs = np.where(front_rgba[:, :, 3] > 20)
    y0, y1 = max(0, int(ys.min()) - 14), min(front_rgba.shape[0], int(ys.max()) + 14)
    x0, x1 = max(0, int(xs.min()) - 28), min(front_rgba.shape[1], int(xs.max()) + 28)
    front_tight = front_rgba[y0:y1, x0:x1]

    SCALE = 2
    W_CANV = front_tight.shape[1] * SCALE
    H_CANV = front_tight.shape[0] * SCALE
    full_im = Image.fromarray(front_tight, mode="RGBA").resize((W_CANV, H_CANV), Image.LANCZOS)
    full_arr = np.array(full_im)
    yy, xx = np.mgrid[0:H_CANV, 0:W_CANV].astype(np.float32)
    dx_body = np.abs(xx - TARGET_CX)

    # Smooth collar-top arc outside neck cylinder (|x - 390| > 36) to remove ALL pink hair-tip remnants & detached dashes!
    y_collar_top = 460.5 + 24.5 * np.minimum(1.0, (np.maximum(0.0, dx_body - 36.0) / 95.0) ** 1.15)
    body_keep = np.where(
        dx_body <= 36.0,
        np.clip((yy - 439.0) / 1.5, 0.0, 1.0),
        np.clip((yy - y_collar_top) / 1.5, 0.0, 1.0),
    )
    body_mask_f = np.clip(ndimage.gaussian_filter(body_keep.astype(np.float32), sigma=0.6), 0.0, 1.0)

    body_arr = full_arr.copy()
    body_arr[:, :, 3] = np.round(full_arr[:, :, 3].astype(np.float32) * body_mask_f).astype(np.uint8)

    # Clean soft neck cylinder directly behind chin so head tilts never expose a gap
    neck_rgb = np.array([235, 182, 167], dtype=np.uint8)
    neck_fill_m = (yy >= 440.0) & (yy <= 474.0) & (dx_body <= 36.0)
    need_neck = neck_fill_m & (body_arr[:, :, 3] < 220)
    body_arr[need_neck, :3] = neck_rgb
    body_arr[need_neck, 3] = 255

    # Remove or neutralize any stray pinkish hair-tip slivers still dipping onto top 22px of collar
    b_rgb = body_arr[:, :, :3].astype(np.float32)
    is_pink_sliver = (
        (body_arr[:, :, 3] > 20)
        & (yy < 492.0)
        & (dx_body > 36.0)
        & ((b_rgb[:, :, 0] - b_rgb[:, :, 2]) > 22.0)
        & (b_rgb[:, :, 0] > 175.0)
    )
    upper_sliver = is_pink_sliver & (yy < y_collar_top + 8.0)
    inner_sliver = is_pink_sliver & (~upper_sliver)
    body_arr[upper_sliver, 3] = 0
    body_arr[inner_sliver, :3] = np.array([251, 250, 246], dtype=np.uint8)

    body_arr = keep_largest_component(body_arr, alpha_thresh=70)
    far_faint = (body_arr[:, :, 3] <= 70) & (~ndimage.binary_dilation(body_arr[:, :, 3] > 70, iterations=2))
    body_arr[far_faint, 3] = 0
    Image.fromarray(body_arr, mode="RGBA").save(os.path.join(LAYER_DIR, "body.png"))
    print(f"[2D] Saved cleaned body.png: {W_CANV}x{H_CANV}, cleared upper={int(upper_sliver.sum())}, inpainted inner={int(inner_sliver.sum())}")

    # ------------------------------------------------------------------
    # 2. Extract & Calibrate All 9 Unified High-Res Heads (character-expressions.png)
    # ------------------------------------------------------------------
    expr_im = Image.open(EXPR_PATH).convert("RGB")
    e_arr = np.array(expr_im)
    bounds_r = [(6, 336), (347, 677), (688, 1018)]
    bounds_c = [(6, 336), (347, 677), (688, 1018)]

    bust_cells = {}
    for r_i, c_i, name in EXPR_GRID:
        r0, r1 = bounds_r[r_i]
        c0, c1 = bounds_c[c_i]
        cell_rgba = extract_clean_rgba(e_arr[r0:r1, c0:c1], bg_tol=22.0, seed_all_edges=False)
        bust_cells[name] = cell_rgba
        bust_2x = Image.fromarray(cell_rgba, mode="RGBA").resize(
            (cell_rgba.shape[1] * 2, cell_rgba.shape[0] * 2), Image.LANCZOS
        )
        bust_2x.save(os.path.join(BUST_DIR, f"expr_{name}.png"))

    # Locate exact ahoge stem root on neutral cell (330x330)
    neut_raw = bust_cells["neutral"]
    n_bin = neut_raw[:, :, 3] > 80
    n_widths = n_bin.sum(axis=1)
    top_y_cell = int(np.where(n_widths > 0)[0][0])
    crown_y_cell = top_y_cell
    for r in range(top_y_cell, 140):
        if n_widths[r] > 60:
            crown_y_cell = r
            break
    ahoge_cx_cell = float(np.median(np.where(n_bin[max(top_y_cell, crown_y_cell - 4)])[0]))
    print(f"[2D] Neutral bust ahoge root: top_y={top_y_cell}, crown_y={crown_y_cell}, ahoge_cx={ahoge_cx_cell:.1f}")

    # Extract ONE unified ahoge from neutral cell (overlaps 2-3px into crown for gap-free bounce!)
    yy_c, xx_c = np.mgrid[0:330, 0:330].astype(np.float32)
    ahoge_fade_y = np.clip((50.0 - yy_c) / 4.0, 0.0, 1.0)
    ahoge_x_mask = np.clip((44.0 - np.abs(xx_c - BUST_CX)) / 6.0, 0.0, 1.0)
    ahoge_cell = neut_raw.copy()
    ahoge_cell[:, :, 3] = np.round(neut_raw[:, :, 3].astype(np.float32) * ahoge_fade_y * ahoge_x_mask).astype(np.uint8)
    ahoge_cell = keep_largest_component(ahoge_cell, alpha_thresh=15)
    ahoge_arr = mount_to_canvas(ahoge_cell, W_CANV, H_CANV)
    Image.fromarray(ahoge_arr, mode="RGBA").save(os.path.join(LAYER_DIR, "ahoge.png"))

    # Mask removing native ahoge from ALL 9 heads so all 9 share the exact same live spring ahoge
    no_ahoge_mask = 1.0 - np.clip((49.0 - yy_c) / 4.0, 0.0, 1.0) * np.clip((42.0 - np.abs(xx_c - BUST_CX)) / 6.0, 0.0, 1.0)

    # Calibrate, cut above collar, remove native ahoge, and mount all 9 heads onto 770x1326 canvas
    head_layers = {}
    for _, _, ename in EXPR_GRID:
        c_rgba = bust_cells[ename].copy()
        if ename == "curious":
            # De-rotate clockwise (-3.4 deg) to level eyes and shift +4px right onto neck pivot
            pil_c = Image.fromarray(c_rgba, mode="RGBA").rotate(-3.4, resample=Image.BICUBIC, center=(165, 177))
            arr_r = np.array(pil_c)
            shifted = np.zeros_like(arr_r)
            shifted[:, 4:] = arr_r[:, :-4]
            c_rgba = shifted
        elif ename == "pout":
            # Keep 100% of pout's eyes/brows/blush/mouth; replace ONLY lower chin/hand region from neutral
            hand_m = np.clip((yy_c - 228.0) / 5.0, 0.0, 1.0) * np.clip((58.0 - np.abs(xx_c - BUST_CX)) / 8.0, 0.0, 1.0)
            blended = c_rgba.astype(np.float32) * (1.0 - hand_m[:, :, None]) + neut_raw.astype(np.float32) * hand_m[:, :, None]
            c_rgba = np.clip(blended, 0, 255).astype(np.uint8)

        head_330 = cut_bust_head_only(c_rgba)
        head_330[:, :, 3] = np.round(head_330[:, :, 3].astype(np.float32) * no_ahoge_mask).astype(np.uint8)
        mounted = mount_to_canvas(head_330, W_CANV, H_CANV)
        head_layers[ename] = mounted
        Image.fromarray(mounted, mode="RGBA").save(os.path.join(LAYER_DIR, f"head_{ename}.png"))

    # ------------------------------------------------------------------
    # 3. Measure Landmarks & Extract Razor-Clean Blink + Lip-Sync Overlays
    # ------------------------------------------------------------------
    lm_head = find_face_landmarks(head_layers["neutral"], y_frac=(0.14, 0.36), x_frac=(0.30, 0.70))
    ecx, ecy, ed = lm_head["eye_cx"], lm_head["eye_cy"], lm_head["eye_dist"]
    print(f"[2D] Mounted unified head eyes: center=({ecx:.1f}, {ecy:.1f}), eye_dist={ed:.1f}")

    # Superellipse (p=3.6) eye-band mask centered on TARGET_CX: covers outer upper lashes cleanly while staying inside cheeks!
    rx_blink = 128.0
    ry_blink = 60.0
    dx_b = np.abs(xx - TARGET_CX) / rx_blink
    dy_b = np.abs(yy - (ecy - 1.0)) / ry_blink
    r_blink = (dx_b ** 3.6 + dy_b ** 3.6) ** (1.0 / 3.6)
    blink_mask = smoothstep((1.0 - r_blink) / 0.11)
    blink_arr = head_layers["relaxed"].copy()
    blink_arr[:, :, 3] = np.round(blink_arr[:, :, 3].astype(np.float32) * blink_mask).astype(np.uint8)
    Image.fromarray(blink_arr, mode="RGBA").save(os.path.join(LAYER_DIR, "blink.png"))

    # Tight talking lip-sync viseme overlays strictly clear of cheek blush and chin line (y=463)
    mouth_cy = ecy + ed * 0.435
    rx_mouth = ed * 0.22
    ry_mouth = ed * 0.145
    r_mouth = np.sqrt(((xx - ecx) / rx_mouth) ** 2 + ((yy - mouth_cy) / ry_mouth) ** 2)
    mouth_mask = smoothstep((1.0 - r_mouth) / 0.26)
    for v_name, src_expr in (("closed", "neutral"), ("aa", "happy"), ("ou", "curious"), ("oh", "surprised")):
        m_arr = head_layers[src_expr].copy()
        m_arr[:, :, 3] = np.round(m_arr[:, :, 3].astype(np.float32) * mouth_mask).astype(np.uint8)
        Image.fromarray(m_arr, mode="RGBA").save(os.path.join(LAYER_DIR, f"mouth_{v_name}.png"))

    # ------------------------------------------------------------------
    # 4. Write rig.json Metadata (both public & src/assets bundled copy!)
    # ------------------------------------------------------------------
    neck_pivot_x = TARGET_CX
    neck_pivot_y = TARGET_CHIN_Y + 11.0
    tx_mount = TARGET_CX - BUST_CX * S_HEAD
    ty_mount = TARGET_CHIN_Y - BUST_CHIN_Y * S_HEAD
    ahoge_pivot_x = tx_mount + ahoge_cx_cell * S_HEAD
    ahoge_pivot_y = ty_mount + crown_y_cell * S_HEAD
    top_y_canvas = int(np.where(ahoge_arr[:, :, 3] > 20)[0].min())

    rig = {
        "width": W_CANV,
        "height": H_CANV,
        "neckPivot": {"x": round(neck_pivot_x, 1), "y": round(neck_pivot_y, 1)},
        "ahogePivot": {"x": round(ahoge_pivot_x, 1), "y": round(ahoge_pivot_y, 1)},
        "eyeCenter": {"x": round(ecx, 1), "y": round(ecy, 1)},
        "eyeDist": round(ed, 1),
        "expressions": [name for _, _, name in EXPR_GRID],
        "hitboxes": {
            "head": {
                "x": round((ecx - ed * 1.15) / W_CANV, 3),
                "y": round(top_y_canvas / H_CANV, 3),
                "w": round((ed * 2.30) / W_CANV, 3),
                "h": round((ecy - top_y_canvas) / H_CANV, 3),
            },
            "cheek": {
                "x": round((ecx - ed * 1.00) / W_CANV, 3),
                "y": round((ecy + ed * 0.05) / H_CANV, 3),
                "w": round((ed * 2.00) / W_CANV, 3),
                "h": round((ed * 0.65) / H_CANV, 3),
            },
            "body": {
                "x": round((ecx - ed * 1.25) / W_CANV, 3),
                "y": round(TARGET_CHIN_Y / H_CANV, 3),
                "w": round((ed * 2.50) / W_CANV, 3),
                "h": round((H_CANV - TARGET_CHIN_Y) / H_CANV, 3),
            },
        },
    }
    for rig_path in (
        os.path.join(PUB_DIR, "rig.json"),
        os.path.join(ROOT, "src/assets/mochi2dRig.json"),
    ):
        os.makedirs(os.path.dirname(rig_path), exist_ok=True)
        with open(rig_path, "w", encoding="utf-8") as f:
            json.dump(rig, f, indent=2, ensure_ascii=False)
        print(f"[2D] Wrote rig JSON -> {rig_path}")

    # ------------------------------------------------------------------
    # 5. Render Visual QA Sheets (Full-Body 3x3, Face Zoom 3x3, Layers 5-Panel)
    # ------------------------------------------------------------------
    body_pil = Image.fromarray(body_arr, mode="RGBA")
    ahoge_pil = Image.fromarray(ahoge_arr, mode="RGBA")
    blink_pil = Image.fromarray(blink_arr, mode="RGBA")
    mouth_aa_pil = Image.open(os.path.join(LAYER_DIR, "mouth_aa.png")).convert("RGBA")

    # 5a. 3x3 Full-Body QA Sheet
    cell_w, cell_h = 340, 480
    sheet = Image.new("RGBA", (cell_w * 3, cell_h * 3), (242, 238, 240, 255))
    # 5b. 3x3 Zoomed Face Close-up QA Sheet (400% style tight crop around head + collar!)
    z_w, z_h = 320, 320
    zoom_sheet = Image.new("RGBA", (z_w * 3, z_h * 3), (242, 238, 240, 255))

    for r_i, c_i, ename in EXPR_GRID:
        composed = Image.new("RGBA", (W_CANV, H_CANV), (0, 0, 0, 0))
        composed.alpha_composite(body_pil)
        composed.alpha_composite(Image.fromarray(head_layers[ename], mode="RGBA"))
        composed.alpha_composite(ahoge_pil)

        face_crop = composed.crop((115, 25, 665, 575)).resize((z_w - 8, z_h - 8), Image.LANCZOS)
        zoom_sheet.alpha_composite(face_crop, (c_i * z_w + 4, r_i * z_h + 4))

        composed.thumbnail((cell_w - 16, cell_h - 16), Image.LANCZOS)
        ox = c_i * cell_w + (cell_w - composed.width) // 2
        oy = r_i * cell_h + (cell_h - composed.height) // 2
        sheet.alpha_composite(composed, (ox, oy))

    qa_sheet_p = os.path.join(QA_DIR, "mochi_2d_qa_sheet.png")
    sheet.save(qa_sheet_p)
    qa_zoom_p = os.path.join(QA_DIR, "mochi_2d_face_zoom_qa.png")
    zoom_sheet.save(qa_zoom_p)
    print(f"[2D] Saved 3x3 full-body QA sheet: {qa_sheet_p}")
    print(f"[2D] Saved 3x3 face-zoom QA sheet: {qa_zoom_p}")

    # 5c. 5-Panel Layer Verification Board: body | head_neutral | neutral+blink | surprised+blink | neutral+mouth_aa
    p_neutral_blink = Image.new("RGBA", (W_CANV, H_CANV), (0, 0, 0, 0))
    p_neutral_blink.alpha_composite(body_pil)
    p_neutral_blink.alpha_composite(Image.fromarray(head_layers["neutral"], mode="RGBA"))
    p_neutral_blink.alpha_composite(blink_pil)
    p_neutral_blink.alpha_composite(ahoge_pil)

    p_surprised_blink = Image.new("RGBA", (W_CANV, H_CANV), (0, 0, 0, 0))
    p_surprised_blink.alpha_composite(body_pil)
    p_surprised_blink.alpha_composite(Image.fromarray(head_layers["surprised"], mode="RGBA"))
    p_surprised_blink.alpha_composite(blink_pil)
    p_surprised_blink.alpha_composite(ahoge_pil)

    p_talk_aa = Image.new("RGBA", (W_CANV, H_CANV), (0, 0, 0, 0))
    p_talk_aa.alpha_composite(body_pil)
    p_talk_aa.alpha_composite(Image.fromarray(head_layers["neutral"], mode="RGBA"))
    p_talk_aa.alpha_composite(mouth_aa_pil)
    p_talk_aa.alpha_composite(ahoge_pil)

    panels = [
        ("body", body_pil.crop((115, 400, 665, 950))),
        ("head_neutral", Image.fromarray(head_layers["neutral"], mode="RGBA").crop((115, 25, 665, 575))),
        ("neutral+blink", p_neutral_blink.crop((115, 25, 665, 575))),
        ("surprised+blink", p_surprised_blink.crop((115, 25, 665, 575))),
        ("neutral+mouth_aa", p_talk_aa.crop((115, 25, 665, 575))),
    ]
    pw, ph = 280, 280
    board = Image.new("RGBA", (pw * len(panels), ph), (236, 233, 240, 255))
    for idx, (_, p_im) in enumerate(panels):
        p_fit = p_im.resize((pw - 12, ph - 12), Image.LANCZOS)
        board.alpha_composite(p_fit, (idx * pw + 6, 6))
    qa_layers_p = os.path.join(QA_DIR, "mochi_2d_layers_qa.png")
    board.save(qa_layers_p)
    print(f"[2D] Saved 5-panel layer QA board: {qa_layers_p}")


if __name__ == "__main__":
    main()
