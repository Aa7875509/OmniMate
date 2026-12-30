"""
Generate ultra-sharp 1024x1024 RGBA anime eye textures for Mochi (小糯米):
  - models/mochi-3d/mochi_eye_L_1k.png (character's left eye, viewer right)
  - models/mochi-3d/mochi_eye_R_1k.png (character's right eye, viewer left)
Faithfully matches assets/concept/character-turnaround.png & character-expressions.png:
  - Soft warm milk-white sclera with delicate warm-peach upper shadow (never grey!)
  - Large luminous caramel-amber-honey iris (#573018 top -> #B86D20 mid -> #F8CE56 golden bottom crescent)
  - Crisp warm-chocolate pupil + rich subtle radial iris sheen
  - Dual pearly anime sparkle highlights (big upper-left oval + cute lower-right twinkle dot)
  - Feathered rounded almond alpha mask so it sits seamlessly on Mochi's curved 3D eye domes
"""
import os
import numpy as np
from PIL import Image, ImageFilter

OUT_DIR = "/Users/toby/weball/fd/OmniMate/models/mochi-3d"
os.makedirs(OUT_DIR, exist_ok=True)


def make_eye_texture(size=1024, is_left=True):
    # Normalized coordinates u in [-1, 1] (left->right on viewer), v in [-1, 1] (bottom->top)
    lin = np.linspace(-1.0, 1.0, size, dtype=np.float32)
    u, v = np.meshgrid(lin, lin[::-1])  # v=+1 is top of image, v=-1 is bottom

    # 1. Soft rounded chibi almond sclera boundary (slightly wider at top, gently rounded bottom)
    # Shift slightly inward toward nose for cute chibi balance
    sx = u / 0.88
    sy = (v + 0.02 * (sx ** 2)) / 0.82
    # Slightly flatten very top edge to tuck cleanly under upper lash
    r_sclera = np.sqrt(sx ** 2 + (sy * np.where(sy > 0, 1.04, 1.08)) ** 2)
    alpha = np.clip((1.0 - r_sclera) / 0.075, 0.0, 1.0)
    alpha = alpha * alpha * (3.0 - 2.0 * alpha)

    # Sclera base color: luminous warm milk-white with subtle soft rose-peach upper lid tint (NO grey!)
    sclera_base = np.array([1.0, 0.992, 0.985], dtype=np.float32)
    sclera_top = np.array([0.968, 0.915, 0.912], dtype=np.float32)
    top_shade = np.clip((v - 0.18) / 0.55, 0.0, 1.0)[:, :, None]
    rgb = sclera_base * (1.0 - top_shade) + sclera_top * top_shade

    # 2. Large adorable chibi anime iris filling ~76% of the eye (matching ref_face_crop.png moe proportions!)
    icx = -0.025 if is_left else 0.025
    icy = -0.03
    rx, ry = 0.72, 0.78
    ix = (u - icx) / rx
    iy = (v - icy) / ry
    r_iris = np.sqrt(ix ** 2 + iy ** 2)
    iris_mask = np.clip((1.0 - r_iris) / 0.045, 0.0, 1.0)

    # Rich anime amber-honey vertical + radial gradient (matches Mochi's golden honey eyes!)
    t_vert = np.clip((iy + 0.85) / 1.70, 0.0, 1.0)
    c_gold = np.array([1.0, 0.865, 0.410], dtype=np.float32)      # bright luminous honey-gold lower crescent
    c_honey = np.array([0.820, 0.495, 0.165], dtype=np.float32)   # rich warm caramel mid
    c_cocoa = np.array([0.365, 0.195, 0.115], dtype=np.float32)   # warm chocolate top

    w_low = np.clip(1.0 - t_vert * 1.90, 0.0, 1.0)[:, :, None]
    w_high = np.clip((t_vert - 0.42) / 0.58, 0.0, 1.0)[:, :, None]
    w_mid = np.clip(1.0 - w_low - w_high, 0.0, 1.0)
    iris_rgb = c_gold * w_low + c_honey * w_mid + c_cocoa * w_high

    # Delicate anime radial iris shimmer striations
    angle = np.arctan2(iy, ix)
    rays = 0.5 + 0.5 * np.sin(angle * 28.0 + 0.4 * np.sin(angle * 9.0))
    ray_zone = np.exp(-((r_iris - 0.66) / 0.24) ** 2) * (1.0 - np.clip(iy, 0.0, 1.0) * 0.55)
    iris_rgb = iris_rgb + (rays * ray_zone)[:, :, None] * np.array([0.14, 0.09, 0.03], dtype=np.float32)

    # Extra glowing golden crescent bounce at bottom of iris (classic moe anime jewel eye!)
    crescent = np.exp(-(((ix / 0.64) ** 2 + ((iy + 0.50) / 0.30) ** 2) * 1.4))
    iris_rgb = iris_rgb * (1.0 - 0.60 * crescent[:, :, None]) + np.array([1.0, 0.92, 0.54], dtype=np.float32) * (0.60 * crescent[:, :, None])

    # Crisp dark-cocoa outer iris limbal ring (gives jewel-like pop!)
    limbal = np.exp(-((r_iris - 0.95) / 0.085) ** 2)
    c_ring = np.array([0.31, 0.17, 0.13], dtype=np.float32)
    iris_rgb = iris_rgb * (1.0 - 0.78 * limbal[:, :, None]) + c_ring * (0.78 * limbal[:, :, None])

    # Soft warm-espresso pupil at center (slightly smaller & gentler for warm moe gaze)
    r_pupil = np.sqrt((ix / 0.32) ** 2 + ((iy - 0.03) / 0.36) ** 2)
    pupil_mask = np.clip((1.0 - r_pupil) / 0.24, 0.0, 1.0)[:, :, None]
    c_pupil = np.array([0.27, 0.14, 0.10], dtype=np.float32)
    iris_rgb = iris_rgb * (1.0 - 0.85 * pupil_mask) + c_pupil * (0.85 * pupil_mask)

    # Subtle upper-lid warm shadow across very top of iris
    iris_top_sh = np.clip((iy - 0.38) / 0.52, 0.0, 1.0)[:, :, None] * 0.34
    iris_rgb = iris_rgb * (1.0 - iris_top_sh) + np.array([0.28, 0.15, 0.11], dtype=np.float32) * iris_top_sh

    # Composite iris over sclera
    rgb = rgb * (1.0 - iris_mask[:, :, None]) + iris_rgb * iris_mask[:, :, None]

    # 3. Sparkling pearly anime catchlights (large luscious upper-left pearl + warm lower-right sparkle!)
    h1_x = (u - (icx - 0.30)) / 0.205
    h1_y = (v - (icy + 0.28)) / 0.180
    h1 = np.clip((1.0 - np.sqrt(h1_x ** 2 + h1_y ** 2)) / 0.13, 0.0, 1.0)

    h2_x = (u - (icx + 0.28)) / 0.092
    h2_y = (v - (icy - 0.28)) / 0.088
    h2 = np.clip((1.0 - np.sqrt(h2_x ** 2 + h2_y ** 2)) / 0.16, 0.0, 1.0)

    h3_x = (u - (icx + 0.22)) / 0.055
    h3_y = (v - (icy + 0.34)) / 0.055
    h3 = np.clip((1.0 - np.sqrt(h3_x ** 2 + h3_y ** 2)) / 0.20, 0.0, 1.0) * 0.88

    hl = np.clip(h1 + h2 + h3, 0.0, 1.0)[:, :, None]
    rgb = rgb * (1.0 - hl) + np.array([1.0, 0.996, 0.985], dtype=np.float32) * hl

    rgba = np.concatenate([np.clip(rgb, 0.0, 1.0), alpha[:, :, None]], axis=2)
    im = Image.fromarray((rgba * 255.0).astype(np.uint8), mode="RGBA")
    out_path = os.path.join(OUT_DIR, f"mochi_eye_{'L' if is_left else 'R'}_1k.png")
    im.save(out_path)
    print(f"[EyeTex] Saved {out_path} ({im.size})")
    return out_path


if __name__ == "__main__":
    make_eye_texture(1024, is_left=True)
    make_eye_texture(1024, is_left=False)
