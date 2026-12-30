"""
Generate crisp Genshin-Impact-style 3D textures calibrated to Pixiv VRM1 base UVs:
  - mochi_face_genshin.png     : Luminous peach anime face + rosy sakura cheek blush + tiny cute strokes
  - mochi_eye_iris_genshin.png : Sparkling Genshin-style golden-amber-honey jewel eyes (exact UV circles!)
  - mochi_eye_hl_genshin.png   : Crisp dual pearly anime eye catchlights
  - mochi_eyeline_genshin.png  : Warm velvety cocoa-brown anime eyelashes
  - mochi_brow_genshin.png     : Soft warm cocoa eyebrows matching cream-sakura hair
  - mochi_body_genshin.png     : Matching warm peach skin + crisp white knee-high socks + cream safety shorts
  - mochi_shoes_genshin.png    : Warm caramel-brown leather Mary-Jane shoes with white sock lining
  - mochi_hair_genshin.png     : Cream-to-sakura-pink vertical gradient + silky hair strands + Genshin angel-ring
"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC_DIR = "/Users/toby/weball/fd/OmniMate/models/mochi-3d/pixiv_tex"
OUT_DIR = "/Users/toby/weball/fd/OmniMate/models/mochi-3d/genshin_tex"
os.makedirs(OUT_DIR, exist_ok=True)


def paint_face():
    im = Image.open(os.path.join(SRC_DIR, "Face_00.png")).convert("RGBA")
    arr = np.array(im, dtype=np.float32) / 255.0
    H, W = arr.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    u, v = xx / W, yy / H  # v=0 top, v=1 bottom

    # Warm luminous anime peach tint
    rgb = arr[:, :, :3].copy()
    rgb[:, :, 0] = np.clip(rgb[:, :, 0] * 1.01 + 0.015, 0, 1)
    rgb[:, :, 1] = np.clip(rgb[:, :, 1] * 0.995 + 0.005, 0, 1)
    rgb[:, :, 2] = np.clip(rgb[:, :, 2] * 0.985, 0, 1)

    # Adorable Genshin-style soft rosy sakura cheek blush right under both eyes
    blush_color = np.array([1.0, 0.50, 0.58], dtype=np.float32)
    for cx in (0.330, 0.670):
        d2 = ((u - cx) / 0.080) ** 2 + ((v - 0.635) / 0.046) ** 2
        w = np.exp(-d2 * 1.45) * 0.42
        rgb = rgb * (1.0 - w[:, :, None]) + blush_color * w[:, :, None]

    # Soft tiny rosy nose-tip blush glow & delicate glossy peach-pink lower lip tint!
    d_nose = ((u - 0.50) / 0.020) ** 2 + ((v - 0.652) / 0.015) ** 2
    wn = np.exp(-d_nose * 1.9) * 0.16
    rgb = rgb * (1.0 - wn[:, :, None]) + np.array([1.0, 0.62, 0.64]) * wn[:, :, None]

    d_lip = ((u - 0.50) / 0.042) ** 2 + ((v - 0.768) / 0.012) ** 2
    wlip = np.exp(-d_lip * 2.0) * 0.28
    rgb = rgb * (1.0 - wlip[:, :, None]) + np.array([1.0, 0.62, 0.66]) * wlip[:, :, None]

    out = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(out, "RGBA")
    for cx in (0.330, 0.670):
        for off in (-0.020, 0.0, 0.020):
            x0 = int((cx + off - 0.007) * W)
            y0 = int(0.644 * H)
            x1 = int((cx + off + 0.007) * W)
            y1 = int(0.624 * H)
            draw.line([(x0, y0), (x1, y1)], fill=(255, 118, 140, 88), width=4)

    out_p = os.path.join(OUT_DIR, "mochi_face_genshin.png")
    out.save(out_p)
    print(f"[Tex] Saved {out_p}")


def paint_eye_iris():
    # Use original EyeIris_00.png alpha/location to locate exact left & right iris UV circles!
    src = Image.open(os.path.join(SRC_DIR, "EyeIris_00.png")).convert("RGBA")
    arr = np.array(src, dtype=np.float32) / 255.0
    H, W = arr.shape[:2]
    alpha = arr[:, :, 3]
    lum = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
    mask = (alpha > 0.1) & (lum > 0.02)

    out_rgba = np.zeros((H, W, 4), dtype=np.float32)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)

    # Paint each eye iris separately in left half [0..W/2] and right half [W/2..W]
    for half_idx, (x_start, x_end) in enumerate([(0, W // 2), (W // 2, W)]):
        sub_m = mask[:, x_start:x_end]
        ys, xs = np.where(sub_m)
        if len(xs) == 0:
            continue
        cx = x_start + 0.5 * (xs.min() + xs.max())
        cy = 0.5 * (ys.min() + ys.max())
        rx = 0.5 * (xs.max() - xs.min()) * 1.12
        ry = 0.5 * (ys.max() - ys.min()) * 1.12
        print(f"  Iris {half_idx}: center=({cx:.1f},{cy:.1f}) r=({rx:.1f},{ry:.1f})")

        ix = (xx - cx) / max(rx, 1.0)
        iy = (cy - yy) / max(ry, 1.0)  # +1 top, -1 bottom
        r = np.sqrt(ix ** 2 + iy ** 2)
        in_iris = np.clip((1.0 - r) / 0.045, 0.0, 1.0)

        # Genshin Impact 5-star crystalline honey-amber jewel eye!
        t_v = np.clip((iy + 0.90) / 1.80, 0.0, 1.0)
        c_gold  = np.array([1.0,  0.88, 0.30], dtype=np.float32)
        c_honey = np.array([0.88, 0.49, 0.12], dtype=np.float32)
        c_cocoa = np.array([0.32, 0.14, 0.09], dtype=np.float32)

        w_lo = np.clip(1.0 - t_v * 1.80, 0.0, 1.0)[:, :, None]
        w_hi = np.clip((t_v - 0.36) / 0.64, 0.0, 1.0)[:, :, None]
        w_md = np.clip(1.0 - w_lo - w_hi, 0.0, 1.0)
        iris = c_gold * w_lo + c_honey * w_md + c_cocoa * w_hi

        # Delicate Genshin radial crystalline shimmer facets + inner jewel ring!
        ang = np.arctan2(iy, ix)
        facets = 0.5 + 0.5 * np.sin(ang * 26.0 + 0.4 * np.sin(ang * 9.0))
        f_zone = np.exp(-((r - 0.64) / 0.24) ** 2) * (1.0 - np.clip(iy, 0, 1) * 0.50)
        iris = iris + (facets * f_zone)[:, :, None] * np.array([0.18, 0.12, 0.05], dtype=np.float32)
        jewel_ring = np.exp(-((r - 0.52) / 0.065) ** 2) * np.clip(-iy + 0.55, 0, 1)
        iris = iris + jewel_ring[:, :, None] * np.array([0.22, 0.16, 0.04], dtype=np.float32)

        # Luminous golden lower crescent glow (iconic Genshin anime jewel eye!)
        cres = np.exp(-(((ix / 0.68) ** 2 + ((iy + 0.50) / 0.30) ** 2) * 1.35))
        iris = iris * (1.0 - 0.72 * cres[:, :, None]) + np.array([1.0, 0.95, 0.54]) * (0.72 * cres[:, :, None])

        # Crisp dark-cocoa limbal outer ring
        limbal = np.exp(-((r - 0.95) / 0.080) ** 2)
        iris = iris * (1.0 - 0.85 * limbal[:, :, None]) + np.array([0.24, 0.11, 0.09]) * (0.85 * limbal[:, :, None])

        # Soft expressive warm-chocolate pupil with subtle inner golden rim
        r_pup = np.sqrt((ix / 0.34) ** 2 + ((iy - 0.02) / 0.38) ** 2)
        pup = np.clip((1.0 - r_pup) / 0.20, 0.0, 1.0)[:, :, None]
        iris = iris * (1.0 - 0.90 * pup) + np.array([0.20, 0.09, 0.07]) * (0.90 * pup)

        # Subtle upper-lid curved reflection shadow
        top_sh = np.clip((iy - 0.35) / 0.55, 0.0, 1.0)[:, :, None] * 0.38
        iris = iris * (1.0 - top_sh) + np.array([0.24, 0.11, 0.08]) * top_sh

        # Iconic 4-point star sparkle + pearly catchlights inside iris!
        h1 = np.clip((1.0 - np.sqrt(((ix + 0.36) / 0.26) ** 2 + ((iy - 0.34) / 0.24) ** 2)) / 0.13, 0, 1)
        h2 = np.clip((1.0 - np.sqrt(((ix - 0.34) / 0.14) ** 2 + ((iy + 0.32) / 0.13) ** 2)) / 0.16, 0, 1)
        # Tiny 4-point diamond star glint at upper-right!
        sx_s = abs(ix - 0.24) / 0.14
        sy_s = abs(iy - 0.34) / 0.14
        star_glint = np.clip(1.0 - (sx_s ** 0.55 + sy_s ** 0.55), 0, 1) * 0.92
        hl = np.clip(h1 + h2 + star_glint, 0, 1)[:, :, None]
        iris = iris * (1.0 - hl) + np.array([1.0, 0.996, 0.988]) * hl

        # Composite into full texture
        out_rgba[:, :, :3] = out_rgba[:, :, :3] * (1.0 - in_iris[:, :, None]) + np.clip(iris, 0, 1) * in_iris[:, :, None]
        out_rgba[:, :, 3] = np.maximum(out_rgba[:, :, 3], in_iris)

    out_p = os.path.join(OUT_DIR, "mochi_eye_iris_genshin.png")
    Image.fromarray((np.clip(out_rgba, 0, 1) * 255).astype(np.uint8), mode="RGBA").save(out_p)
    print(f"[Tex] Saved {out_p}")


def tint_face_stroke(src_name, out_name, target_rgb, dilate_px=0):
    im = Image.open(os.path.join(SRC_DIR, src_name)).convert("RGBA")
    if dilate_px > 0:
        # Thicken eyelashes smoothly for lush, expressive Genshin-style eyes!
        a_ch = im.split()[3].filter(ImageFilter.MaxFilter(size=dilate_px * 2 + 1))
        a_ch = a_ch.filter(ImageFilter.GaussianBlur(radius=0.8))
        im.putalpha(a_ch)
    arr = np.array(im, dtype=np.float32) / 255.0
    alpha = arr[:, :, 3:4]
    out = np.concatenate([
        np.broadcast_to(np.array(target_rgb, dtype=np.float32), arr[:, :, :3].shape).copy(),
        alpha,
    ], axis=2)
    out_p = os.path.join(OUT_DIR, out_name)
    Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8), mode="RGBA").save(out_p)
    print(f"[Tex] Saved {out_p}")


def paint_body_with_socks():
    im = Image.open(os.path.join(SRC_DIR, "Body_00.png")).convert("RGBA")
    arr = np.array(im, dtype=np.float32) / 255.0
    H, W = arr.shape[:2]
    rgb = arr[:, :, :3].copy()

    # Replace black underwear bands on Body_00.png with cute soft cream-white camisole & safety shorts!
    lum = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    is_black = lum < 0.22
    cream_under = np.array([0.99, 0.97, 0.95], dtype=np.float32)
    rgb[is_black] = cream_under

    # Slightly warm peach skin tone matching face
    skin_m = ~is_black
    rgb[skin_m, 0] = np.clip(rgb[skin_m, 0] * 1.01 + 0.012, 0, 1)
    rgb[skin_m, 1] = np.clip(rgb[skin_m, 1] * 0.995 + 0.004, 0, 1)
    rgb[skin_m, 2] = np.clip(rgb[skin_m, 2] * 0.985, 0, 1)

    out_p = os.path.join(OUT_DIR, "mochi_body_genshin.png")
    Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8), mode="RGB").save(out_p)
    print(f"[Tex] Saved {out_p}")


def paint_shoes():
    im = Image.open(os.path.join(SRC_DIR, "Shoes_01.png")).convert("RGBA")
    arr = np.array(im, dtype=np.float32) / 255.0
    rgb = arr[:, :, :3].copy()
    lum = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]

    # Recolor black sneaker upper -> warm caramel-chocolate Mary-Jane leather (#7C4A34),
    # keeping white soles/accents soft warm cream (#F7EFE8)!
    leather = np.array([0.48, 0.27, 0.19], dtype=np.float32)
    sole = np.array([0.32, 0.18, 0.13], dtype=np.float32)
    cream = np.array([0.97, 0.94, 0.91], dtype=np.float32)

    is_dark = lum < 0.35
    is_white = lum > 0.85
    out = rgb.copy()
    out[is_dark] = leather * (0.75 + 0.7 * lum[is_dark, None])
    out[is_white] = cream
    # Blueish background padding -> leather tone so UV seams stay clean brown
    is_bg = (~is_dark) & (~is_white) & (rgb[:, :, 2] > rgb[:, :, 0] + 0.08)
    out[is_bg] = leather
    # Grey hex sole -> warm dark brown sole
    is_grey = (~is_dark) & (~is_white) & (~is_bg)
    out[is_grey] = sole * (0.85 + 0.25 * lum[is_grey, None])

    out_p = os.path.join(OUT_DIR, "mochi_shoes_genshin.png")
    Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8), mode="RGB").save(out_p)
    print(f"[Tex] Saved {out_p}")


def paint_hair_gradient():
    # 1024x1024 silky cream-to-sakura-pink hair strand texture with Genshin angel-ring specular band!
    # UV v=1 (top of image, row 0) = hair root (warm cream #FFF6EE)
    # UV v=0 (bottom of image, row H-1) = hair tip (luminous sakura pink #FF98B3)
    H, W = 1024, 1024
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    u = xx / W
    v_root_to_tip = yy / H  # 0 at root (top), 1 at tip (bottom)

    # Rich creamy vanilla-milk-tea root -> lush peach-sakura mid -> vibrant sakura-pink tips!
    # Gives gorgeous depth & unmistakable Genshin anime contrast (never washed-out white!)
    c_cream  = np.array([0.995, 0.928, 0.870], dtype=np.float32)
    c_peach  = np.array([0.995, 0.825, 0.835], dtype=np.float32)
    c_sakura = np.array([0.985, 0.545, 0.690], dtype=np.float32)

    t1 = np.clip((v_root_to_tip - 0.42) / 0.28, 0.0, 1.0)[:, :, None]
    t2 = np.clip((v_root_to_tip - 0.66) / 0.32, 0.0, 1.0)[:, :, None]
    rgb = c_cream * (1.0 - t1) + c_peach * t1
    rgb = rgb * (1.0 - t2) + c_sakura * t2

    # Crisp silky Genshin vertical hair-strand shading (stronger subtle contrast so every lock pops in 3D!)
    strands = (
        0.52 * np.sin(u * 2.0 * np.pi * 38.0) +
        0.30 * np.sin(u * 2.0 * np.pi * 84.0 + 1.3) +
        0.18 * np.sin(u * 2.0 * np.pi * 165.0 + 0.7)
    )
    rgb = rgb + strands[:, :, None] * 0.036

    # Iconic Genshin Impact zigzag/soft-wave "Angel Ring" luminous hair specular band!
    ring_wave = 0.28 + 0.028 * np.sin(u * 2.0 * np.pi * 6.0) + 0.015 * np.sin(u * 2.0 * np.pi * 14.0 + 0.8)
    ring_band = np.exp(-((v_root_to_tip - ring_wave) / 0.052) ** 2)
    ring_mod = 0.50 + 0.50 * np.clip(0.5 + 0.5 * np.sin(u * 2.0 * np.pi * 18.0), 0, 1)
    angel = (ring_band * ring_mod * 0.42)[:, :, None]
    rgb = rgb * (1.0 - angel) + np.array([1.0, 0.992, 0.985], dtype=np.float32) * angel

    # Warm caramel-peach shadow at root (v < 0.12) for real crown volume
    root_sh = np.clip((0.12 - v_root_to_tip) / 0.12, 0.0, 1.0)[:, :, None] * 0.16
    rgb = rgb * (1.0 - root_sh) + np.array([0.84, 0.69, 0.66]) * root_sh

    out_p = os.path.join(OUT_DIR, "mochi_hair_genshin.png")
    Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8), mode="RGB").save(out_p)
    print(f"[Tex] Saved {out_p}")


def paint_cardigan_knit():
    # Crisp 1024x1024 warm cream knitted cardigan fabric texture with delicate cable-knit ribs!
    H, W = 1024, 1024
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    u, v = xx / W, yy / H

    base = np.array([0.995, 0.962, 0.915], dtype=np.float32)  # warm creamy milk-tea knit
    # Delicate vertical knit rib + subtle chevron stitch texture
    rib = 0.5 + 0.5 * np.sin(u * 2.0 * np.pi * 48.0)
    stitch = 0.5 + 0.5 * np.sin((v * 140.0 + np.abs(np.sin(u * np.pi * 48.0)) * 2.2) * 2.0 * np.pi)
    pat = (rib * 0.65 + stitch * 0.35 - 0.5) * 0.045
    rgb = np.clip(base[None, None, :] + pat[:, :, None], 0.0, 1.0)

    out_p = os.path.join(OUT_DIR, "mochi_cardigan_knit.png")
    Image.fromarray((rgb * 255).astype(np.uint8), mode="RGB").save(out_p)
    print(f"[Tex] Saved {out_p}")


if __name__ == "__main__":
    paint_face()
    paint_eye_iris()
    tint_face_stroke("FaceEyeline_00.png", "mochi_eyeline_genshin.png", (0.30, 0.17, 0.16), dilate_px=3)
    tint_face_stroke("FaceBrow_00.png",    "mochi_brow_genshin.png",    (0.54, 0.36, 0.32), dilate_px=1)
    paint_body_with_socks()
    paint_shoes()
    paint_hair_gradient()
    paint_cardigan_knit()
