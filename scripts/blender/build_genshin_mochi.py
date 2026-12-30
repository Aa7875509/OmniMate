"""
Build TRUE Genshin-Impact-Style (Klee / Nahida / Sigewinne 4.5-head proportions) 3D Mochi VRM 1.0
live in Blender 5.3.1, starting from Pixiv Inc.'s official commercial-permitted VRM 1.0 studio base
(VRM1_Constraint_Twist_Sample.vrm — commercialUsage: corporation, allowModificationRedistribution):
  - Retargets all 167 humanoid/finger/eye bones + Face (58 real blendshapes!) + Body + Shoes
    smoothly to adorable Genshin loli/chibi proportions (~1.20m tall, ~4.5 heads tall)
  - Replaces generic T-shirt & shorts with TRUE 3D layered Genshin garments:
      * 3D Scalloped Sailor/Peter-Pan Collar (with thickness)
      * 3D Puffy Sky-Blue Ribbon Bow + Sculpted 3D Kitty-Head Brooch
      * 3D Oversized Cream Knit Cardigan (open V-front, pink ribbed hem/placket/cuffs, 3D pockets & buttons)
      * 3D 20-Pleat Accordion Sky-Blue Skirt (hollow flared overhang with thickness)
      * 3D White Knee-High Socks with sculpted ribbed top cuffs + Caramel Mary-Jane Shoes
  - Replaces generic brown hair with TRUE Genshin-grade 3D layered ribbon-strand Hair:
      * 9 curved 3D front bangs locks (real forehead depth & soft cast shadow!)
      * 6 cheek-framing side locks + 22 layered fluffy bob back/side locks (cream -> sakura pink!)
      * Sculpted coiled 3D Twin Buns + bouncy 3D Ahoge (rigged with 2-joint VRM 1.0 SpringBones!)
      * Real 3D Sculpted Hair Clips: Golden Crescent Moon, 5-Pointed Star & Caramel Pudding on Saucer!
  - True Genshin Impact MToon 1.0 Cel-Shading + Directional 3D SUN Lighting (ZERO 2D stickers!)
Exports:
  - assets/models/mochi_v1.blend
  - assets/models/mochi_v1.vrm
"""
import socket
import json

BLENDER_CODE = r"""
import os, math, bpy, bmesh
import numpy as np
from mathutils import Vector, Euler, Matrix

BASE_VRM   = "/Users/toby/weball/fd/OmniMate/models/gate-test/VRM1_Constraint_Twist_Sample.vrm"
TEX_DIR    = "/Users/toby/weball/fd/OmniMate/models/mochi-3d/genshin_tex"
OUT_DIR    = "/Users/toby/weball/fd/OmniMate/assets/models"
os.makedirs(OUT_DIR, exist_ok=True)
BLEND_PATH = os.path.join(OUT_DIR, "mochi_v1.blend")
VRM_PATH   = os.path.join(OUT_DIR, "mochi_v1.vrm")

# ------------------------------------------------------------------
# 0. Clean scene manually (preserve Blender preferences & MCP add-on)
# ------------------------------------------------------------------
if bpy.context.object and bpy.context.object.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)
for c in list(bpy.data.collections):
    bpy.data.collections.remove(c, do_unlink=True)
for bc in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights, bpy.data.images, bpy.data.armatures):
    for b in list(bc):
        if b.users == 0:
            bc.remove(b, do_unlink=True)

# ------------------------------------------------------------------
# 1. Import Pixiv Official Commercial VRM 1.0 Studio Base
# ------------------------------------------------------------------
bpy.ops.import_scene.vrm(filepath=BASE_VRM)
arm_obj  = bpy.data.objects.get("Armature")
body_obj = bpy.data.objects.get("Body")
face_obj = bpy.data.objects.get("Face")
old_hair = bpy.data.objects.get("Hair")
assert arm_obj and body_obj and face_obj, "Base VRM objects missing!"

# Delete generic long straight brown hair & any temporary VRM import collider empties/meshes we don't need
if old_hair:
    bpy.data.objects.remove(old_hair, do_unlink=True)
for o in list(bpy.data.objects):
    if "BlenderVrmAddonImport" in o.name:
        bpy.data.objects.remove(o, do_unlink=True)

# ------------------------------------------------------------------
# 2. Retarget Proportions to Genshin Impact Loli/Chibi Style (~1.20m, 4.5 heads tall!)
#    Piecewise-smooth spatial warp applied identically to ALL 167 bones, Body, Face & 58 Shape Keys!
# ------------------------------------------------------------------
def remap_vec(v):
    x, y, z = float(v[0]), float(v[1]), float(v[2])
    # Head pivot Y in base VRM is ~0.025
    if z <= 0.908:
        # Legs & feet: cute shorter Genshin child legs (0.000 -> 0.575)
        z_new = z * (0.575 / 0.908)
        sx = 0.88
        sy = 0.88
        x_new = x * sx
        y_new = y * sy
    elif z <= 1.313:
        # Torso & T-pose arms (0.908..1.313 -> 0.575..0.885)
        t = (z - 0.908) / (1.313 - 0.908)
        z_new = 0.575 + t * 0.310
        # Gently shorten outstretched arms horizontally (|x| > 0.11) to cute child arm length!
        if abs(x) > 0.11:
            sgn = 1.0 if x >= 0 else -1.0
            x_new = sgn * (0.11 * 0.84 + (abs(x) - 0.11) * 0.72)
        else:
            x_new = x * 0.84
        y_new = y * 0.88
    elif z <= 1.375:
        # Smooth neck transition (1.313..1.375 -> 0.885..0.930)
        t = (z - 1.313) / (1.375 - 1.313)
        st = t * t * (3.0 - 2.0 * t)
        z_new = 0.885 + t * 0.045
        sx = 0.84 * (1.0 - st) + 1.20 * st
        sy = 0.88 * (1.0 - st) + 1.16 * st
        x_new = x * sx
        y_new = 0.022 + (y - 0.022) * sy
    else:
        # Head & Face: adorable larger rounder Genshin Klee/Nahida head! (1.375..1.60 -> 0.930..1.20)
        dz = z - 1.375
        z_new = 0.930 + dz * 1.18
        x_new = x * 1.20
        y_new = 0.022 + (y - 0.022) * 1.16
        # Subtle cute apple-cheek & chin roundness + Genshin Klee/Nahida bigger moe eyes (+13% taller)!
        if y < -0.02 and 1.38 < z < 1.445 and abs(x) < 0.075:
            wc = math.exp(-((x / 0.055) ** 2 + ((z - 1.412) / 0.025) ** 2))
            x_new *= (1.0 + 0.048 * wc)
            y_new -= 0.003 * wc
        # Smooth radial anime eye-zone enlargement around both eye centers (base eye ~ x=±0.033, z=1.456)
        if y < -0.03 and 1.425 < z < 1.495 and 0.010 < abs(x) < 0.068:
            ex = (abs(x) - 0.034) / 0.024
            ez = (z - 1.458) / 0.020
            we = math.exp(-(ex * ex + ez * ez) * 1.1)
            z_new += (z - 1.458) * 0.16 * we
            x_new += (x - (0.034 if x > 0 else -0.034)) * 0.10 * we
    return Vector((x_new, y_new, z_new))

# 2a. Remap all Armature bones in EDIT mode
bpy.ops.object.select_all(action="DESELECT")
arm_obj.select_set(True)
bpy.context.view_layer.objects.active = arm_obj
bpy.ops.object.mode_set(mode="EDIT")
eb = arm_obj.data.edit_bones
# Cache old positions first so connected bones remap cleanly
old_bone_pos = {b.name: (b.head.copy(), b.tail.copy()) for b in eb}
for b in eb:
    h_old, t_old = old_bone_pos[b.name]
    b.head = remap_vec(h_old)
    b.tail = remap_vec(t_old)

# Remove old long-hair spring bones (J_Sec_Hair*) and add Mochi's clean 2-joint Ahoge & Twin Bun SpringBones!
for b in list(eb):
    if "J_Sec_Hair" in b.name:
        eb.remove(b)

head_b = eb["J_Bip_C_Head"]
def add_spring_chain(prefix, pts, parent_b):
    prev = parent_b
    for idx in range(len(pts) - 1):
        nb = eb.new(f"{prefix}_{idx+1}")
        nb.head = Vector(pts[idx])
        nb.tail = Vector(pts[idx + 1])
        nb.parent = prev
        nb.use_connect = (idx > 0)
        prev = nb

# Measure head top & side anchors cleanly after remapping
head_base = head_b.head.copy()
bpy.ops.object.mode_set(mode="OBJECT")

# 2b. Remap Body mesh & Face mesh (including ALL 58 Shape Keys!)
for m_obj in (body_obj, face_obj):
    me = m_obj.data
    if me.shape_keys:
        # Remap Basis and every single Shape Key directly so all 58 facial blendshapes scale seamlessly!
        for kb in me.shape_keys.key_blocks:
            for item in kb.data:
                item.co = remap_vec(item.co)
        # Sync base mesh vertices to Basis
        basis_pts = [item.co.copy() for item in me.shape_keys.key_blocks[0].data]
        for v, p in zip(me.vertices, basis_pts):
            v.co = p
    else:
        for v in me.vertices:
            v.co = remap_vec(v.co)
    me.update()

# Measure exact remapped Face & Body landmarks so our 3D hair & outfit fit to the millimeter!
face_pts = np.array([v.co[:] for v in face_obj.data.vertices], dtype=np.float32)
f_min, f_max = face_pts.min(axis=0), face_pts.max(axis=0)
H_CX = 0.0
H_CY = float(0.5 * (f_min[1] + f_max[1]) + 0.008)  # skull center Y
H_CZ = float(0.5 * (f_min[2] + f_max[2]) + 0.012)  # skull center Z
H_TOP = float(f_max[2]) + 0.018                     # crown top Z
H_RX = float(0.5 * (f_max[0] - f_min[0]))           # head half-width (~0.105)
H_RY = float(0.5 * (f_max[1] - f_min[1]))           # head half-depth (~0.115)
print(f"[Genshin] Remapped Face bounds: X=[{f_min[0]:.3f},{f_max[0]:.3f}] Y=[{f_min[1]:.3f},{f_max[1]:.3f}] Z=[{f_min[2]:.3f},{f_max[2]:.3f}]")
print(f"[Genshin] Skull center=({H_CX:.3f},{H_CY:.3f},{H_CZ:.3f}), top={H_TOP:.3f}, rx={H_RX:.3f}, ry={H_RY:.3f}")

# Add Mochi's 2-joint SpringBones (Ahoge, Bun_L, Bun_R) using exact measured skull coordinates!
bpy.ops.object.select_all(action="DESELECT")
arm_obj.select_set(True)
bpy.context.view_layer.objects.active = arm_obj
bpy.ops.object.mode_set(mode="EDIT")
eb = arm_obj.data.edit_bones
head_b = eb["J_Bip_C_Head"]
add_spring_chain("J_Mochi_Ahoge", [(0.0, H_CY - 0.01, H_TOP), (0.015, H_CY - 0.01, H_TOP + 0.055), (0.055, H_CY - 0.01, H_TOP + 0.095)], head_b)
add_spring_chain("J_Mochi_BunL",  [(0.115, H_CY + 0.01, H_CZ + 0.068), (0.155, H_CY + 0.01, H_CZ + 0.082), (0.195, H_CY + 0.01, H_CZ + 0.088)], head_b)
add_spring_chain("J_Mochi_BunR",  [(-0.115, H_CY + 0.01, H_CZ + 0.068), (-0.155, H_CY + 0.01, H_CZ + 0.082), (-0.195, H_CY + 0.01, H_CZ + 0.088)], head_b)
bpy.ops.object.mode_set(mode="OBJECT")

# Measure key torso/arm/leg bone positions for exact garment sculpting
def b_head(name):
    return arm_obj.data.bones[name].head_local.copy()
def b_tail(name):
    return arm_obj.data.bones[name].tail_local.copy()

P_HIPS  = b_head("J_Bip_C_Hips")
P_SPINE = b_head("J_Bip_C_Spine")
P_CHEST = b_head("J_Bip_C_Chest")
P_UCHST = b_head("J_Bip_C_UpperChest")
P_NECK  = b_head("J_Bip_C_Neck")
P_HEAD  = b_head("J_Bip_C_Head")
P_L_SH  = b_head("J_Bip_L_UpperArm")
P_L_ELB = b_head("J_Bip_L_LowerArm")
P_L_WR  = b_head("J_Bip_L_Hand")
P_L_LEG = b_head("J_Bip_L_UpperLeg")
P_L_KNE = b_head("J_Bip_L_LowerLeg")
P_L_FT  = b_head("J_Bip_L_Foot")
print(f"[Genshin] Key Z: foot={P_L_FT.z:.3f} knee={P_L_KNE.z:.3f} hips={P_HIPS.z:.3f} chest={P_CHEST.z:.3f} neck={P_NECK.z:.3f} head={P_HEAD.z:.3f}")
print(f"[Genshin] L Arm: sh={P_L_SH.x:.3f}, elb={P_L_ELB.x:.3f}, wr={P_L_WR.x:.3f} (z={P_L_SH.z:.3f}, y={P_L_SH.y:.3f})")

# ------------------------------------------------------------------
# 3. Strip Generic White T-Shirt & Black Shorts from Body (keep Skin + Shoes + Scalp!)
# ------------------------------------------------------------------
bm_b = bmesh.new()
bm_b.from_mesh(body_obj.data)
del_mat_idxs = set()
for idx, m in enumerate(body_obj.data.materials):
    if m and (m.name.startswith("Tops_") or m.name.startswith("Bottoms_")):
        del_mat_idxs.add(idx)
del_faces = [f for f in bm_b.faces if f.material_index in del_mat_idxs]
if del_faces:
    bmesh.ops.delete(bm_b, geom=del_faces, context="FACES")
bm_b.to_mesh(body_obj.data)
bm_b.free()
body_obj.data.update()
print(f"[Genshin] Stripped generic T-shirt & shorts -> Body polys={len(body_obj.data.polygons)}")

# ------------------------------------------------------------------
# 4. Load Painted Genshin Mochi Textures & Configure Genshin MToon 1.0 Materials!
# ------------------------------------------------------------------
def srgb_lin(r, g, b):
    def f(u):
        return u / 12.92 if u <= 0.04045 else ((u + 0.055) / 1.055) ** 2.4
    return (f(r), f(g), f(b))

def load_packed(fname, name):
    p = os.path.join(TEX_DIR, fname)
    img = bpy.data.images.load(p, check_existing=False)
    img.name = name
    img.colorspace_settings.name = "sRGB"
    img.pack()
    return img

img_face     = load_packed("mochi_face_genshin.png",     "Mochi_Face_Tex")
img_iris     = load_packed("mochi_eye_iris_genshin.png", "Mochi_EyeIris_Tex")
img_eyeline  = load_packed("mochi_eyeline_genshin.png",  "Mochi_Eyeline_Tex")
img_brow     = load_packed("mochi_brow_genshin.png",     "Mochi_Brow_Tex")
img_body     = load_packed("mochi_body_genshin.png",     "Mochi_Body_Tex")
img_shoes    = load_packed("mochi_shoes_genshin.png",    "Mochi_Shoes_Tex")
img_hair     = load_packed("mochi_hair_genshin.png",     "Mochi_Hair_Tex")
img_cardigan = load_packed("mochi_cardigan_knit.png",    "Mochi_Cardigan_Tex")

def tune_mtoon(mat, tex_img=None, base_color=None, shade_color=(0.90, 0.76, 0.78),
               shift=-0.06, toony=0.62, gi_eq=0.32, rim_color=(1.0, 0.90, 0.94), rim_lift=0.07,
               outline_w=0.0009, outline_col=(0.36, 0.23, 0.22), alpha_mode=None, double_sided=None):
    mat.use_nodes = True
    m1 = mat.vrm_addon_extension.mtoon1
    m1.enabled = True
    if alpha_mode is not None:
        m1.alpha_mode = alpha_mode
    if double_sided is not None:
        m1.double_sided = double_sided
    if base_color is not None:
        m1.pbr_metallic_roughness.base_color_factor = base_color
    if tex_img is not None:
        m1.pbr_metallic_roughness.base_color_texture.index.source = tex_img
    mt = m1.extensions.vrmc_materials_mtoon
    mt.shade_color_factor = shade_color
    if tex_img is not None:
        mt.shade_multiply_texture.index.source = tex_img
    mt.shading_shift_factor = shift
    mt.shading_toony_factor = toony
    mt.gi_equalization_factor = gi_eq
    mt.parametric_rim_color_factor = rim_color if rim_lift > 0 else (0.0, 0.0, 0.0)
    mt.parametric_rim_lift_factor = rim_lift
    mt.parametric_rim_fresnel_power_factor = 4.5
    if outline_w > 0:
        mt.outline_width_mode = "worldCoordinates"
        mt.outline_width_factor = outline_w
        mt.outline_color_factor = outline_col
    else:
        mt.outline_width_mode = "none"

# Upgrade existing Pixiv Face & Body materials to Genshin Mochi palette & cel-shading!
for mat in bpy.data.materials:
    n = mat.name
    if n.startswith("Face_00_SKIN"):
        tune_mtoon(mat, tex_img=img_face, base_color=(1,1,1,1), shade_color=(0.93, 0.77, 0.76),
                   shift=-0.12, toony=0.58, gi_eq=0.38, rim_lift=0.05, outline_w=0.00055)
    elif n.startswith("Body_00_SKIN"):
        tune_mtoon(mat, tex_img=img_body, base_color=(1,1,1,1), shade_color=(0.92, 0.76, 0.76),
                   shift=-0.08, toony=0.60, gi_eq=0.32, rim_lift=0.06, outline_w=0.00075)
    elif n.startswith("EyeIris_00"):
        tune_mtoon(mat, tex_img=img_iris, base_color=(1,1,1,1), shade_color=(0.98, 0.94, 0.92),
                   shift=-0.50, toony=0.70, gi_eq=0.80, rim_lift=0.0, outline_w=0.0, alpha_mode="MASK")
    elif n.startswith("EyeWhite_00"):
        tune_mtoon(mat, base_color=(1, 0.992, 0.988, 1), shade_color=(0.92, 0.87, 0.89),
                   shift=-0.30, toony=0.65, gi_eq=0.75, rim_lift=0.0, outline_w=0.0)
    elif n.startswith("EyeHighlight_00"):
        tune_mtoon(mat, base_color=(1, 1, 1, 1), shade_color=(1, 1, 1),
                   shift=-0.95, toony=0.90, gi_eq=1.0, rim_lift=0.0, outline_w=0.0)
    elif n.startswith("FaceEyeline_00"):
        tune_mtoon(mat, tex_img=img_eyeline, base_color=(1,1,1,1), shade_color=(1,1,1),
                   shift=-0.90, toony=0.90, gi_eq=0.95, rim_lift=0.0, outline_w=0.0, alpha_mode="MASK")
    elif n.startswith("FaceBrow_00"):
        tune_mtoon(mat, tex_img=img_brow, base_color=(1,1,1,1), shade_color=(1,1,1),
                   shift=-0.90, toony=0.90, gi_eq=0.95, rim_lift=0.0, outline_w=0.0, alpha_mode="MASK")
    elif n.startswith("FaceMouth_00"):
        tune_mtoon(mat, shade_color=(0.90, 0.65, 0.70), shift=-0.25, toony=0.65, gi_eq=0.60, rim_lift=0.0, outline_w=0.0)
    elif n.startswith("Shoes_01"):
        tune_mtoon(mat, tex_img=img_shoes, base_color=(1,1,1,1), shade_color=(0.76, 0.62, 0.60),
                   shift=-0.02, toony=0.62, gi_eq=0.25, rim_lift=0.08, outline_w=0.00095)
    elif n.startswith("HairBack_00"):
        # Smooth inner scalp cap recolored to warm cream so ZERO bald gaps ever show!
        tune_mtoon(mat, tex_img=None, base_color=(*srgb_lin(1.0, 0.96, 0.92), 1.0),
                   shade_color=srgb_lin(0.92, 0.80, 0.80), shift=-0.06, toony=0.62, gi_eq=0.35, rim_lift=0.04, outline_w=0.0)
        mat.vrm_addon_extension.mtoon1.pbr_metallic_roughness.base_color_texture.index.source = None
        mat.vrm_addon_extension.mtoon1.extensions.vrmc_materials_mtoon.shade_multiply_texture.index.source = None

# Create crisp Genshin MToon 1.0 materials for our new 3D Hair, Clips & Layered Outfit!
def new_mat(name, **kw):
    m = bpy.data.materials.new(name=name)
    tune_mtoon(m, **kw)
    return m

mat_hair = new_mat("Mochi_Hair_MToon", tex_img=img_hair, base_color=(1,1,1,1),
                   shade_color=(0.88, 0.67, 0.74), shift=0.02, toony=0.58, gi_eq=0.22,
                   rim_color=(1.0, 0.88, 0.94), rim_lift=0.09, outline_w=0.0009, double_sided=True)
mat_cardigan = new_mat("Mochi_Cardigan_MToon", tex_img=img_cardigan, base_color=(1,1,1,1),
                       shade_color=(0.84, 0.71, 0.68), shift=0.04, toony=0.55, gi_eq=0.20,
                       rim_lift=0.06, outline_w=0.0010, double_sided=True)
mat_pink_rib = new_mat("Mochi_PinkRib_MToon", base_color=(*srgb_lin(0.99, 0.74, 0.80), 1.0),
                       shade_color=srgb_lin(0.82, 0.50, 0.62), shift=0.03, toony=0.58, gi_eq=0.22,
                       rim_lift=0.06, outline_w=0.0009, double_sided=True)
mat_collar   = new_mat("Mochi_Collar_MToon", base_color=(*srgb_lin(0.99, 0.98, 0.97), 1.0),
                       shade_color=srgb_lin(0.81, 0.75, 0.82), shift=0.02, toony=0.58, gi_eq=0.22,
                       rim_lift=0.05, outline_w=0.00085, double_sided=True)
mat_bow_blue = new_mat("Mochi_BowBlue_MToon", base_color=(*srgb_lin(0.54, 0.80, 0.97), 1.0),
                       shade_color=srgb_lin(0.30, 0.52, 0.78), shift=0.03, toony=0.60, gi_eq=0.20,
                       rim_lift=0.09, outline_w=0.0009, double_sided=True)
mat_skirt    = new_mat("Mochi_SkirtBlue_MToon", base_color=(*srgb_lin(0.50, 0.77, 0.95), 1.0),
                       shade_color=srgb_lin(0.28, 0.49, 0.76), shift=0.05, toony=0.60, gi_eq=0.18,
                       rim_lift=0.08, outline_w=0.0010, double_sided=True)
mat_socks    = new_mat("Mochi_SocksWhite_MToon", base_color=(*srgb_lin(0.99, 0.98, 0.97), 1.0),
                       shade_color=srgb_lin(0.80, 0.77, 0.84), shift=0.02, toony=0.58, gi_eq=0.22,
                       rim_lift=0.05, outline_w=0.0008, double_sided=True)
mat_gold     = new_mat("Mochi_ClipGold_MToon", base_color=(*srgb_lin(1.0, 0.87, 0.36), 1.0),
                       shade_color=srgb_lin(0.86, 0.62, 0.18), shift=-0.05, toony=0.68, gi_eq=0.30,
                       rim_lift=0.14, outline_w=0.0008)
mat_caramel  = new_mat("Mochi_PuddingCaramel_MToon", base_color=(*srgb_lin(0.45, 0.21, 0.11), 1.0),
                       shade_color=srgb_lin(0.28, 0.12, 0.06), shift=-0.05, toony=0.68, gi_eq=0.30,
                       rim_lift=0.14, outline_w=0.0008)
mat_button   = new_mat("Mochi_Button_MToon", base_color=(*srgb_lin(0.98, 0.86, 0.84), 1.0),
                       shade_color=srgb_lin(0.82, 0.64, 0.64), shift=-0.04, toony=0.62, gi_eq=0.30,
                       rim_lift=0.08, outline_w=0.0006)
mat_cocoa    = new_mat("Mochi_CocoaDark_MToon", base_color=(*srgb_lin(0.32, 0.20, 0.18), 1.0),
                       shade_color=srgb_lin(0.24, 0.14, 0.13), shift=-0.8, toony=0.9, gi_eq=0.9, rim_lift=0.0, outline_w=0.0)

# ------------------------------------------------------------------
# 5. Sculpt TRUE Genshin-Grade 3D Layered Ribbon Hair + Coiled Twin Buns + Ahoge!
# ------------------------------------------------------------------
bm_h = bmesh.new()
uv_h = bm_h.loops.layers.uv.new("UVMap")
hair_groups = []  # (vert_idx, group_name) for SpringBone rigging!

def eval_catmull(ctrl, n_steps):
    # Smooth Catmull-Rom spline sampling through 3D control points
    pts = [Vector(p) for p in ctrl]
    pts = [pts[0] + (pts[0] - pts[1])] + pts + [pts[-1] + (pts[-1] - pts[-2])]
    out = []
    n_seg = len(ctrl) - 1
    for i in range(n_steps + 1):
        gt = (i / n_steps) * n_seg
        seg = min(int(gt), n_seg - 1)
        t = gt - seg
        p0, p1, p2, p3 = pts[seg], pts[seg+1], pts[seg+2], pts[seg+3]
        t2, t3 = t*t, t*t*t
        p = 0.5 * ((2*p1) + (-p0 + p2)*t + (2*p0 - 5*p1 + 4*p2 - p3)*t2 + (-p0 + 3*p1 - 3*p2 + p3)*t3)
        out.append(p)
    return out

def add_hair_strand(ctrl_pts, base_w, base_thick, n_len=14, taper_pow=0.65,
                    v_start=0.02, v_end=0.98, bone_tag="J_Bip_C_Head", mat_idx=0):
    # Builds a crisp 3D arched-diamond cross-section anime hair strand (classic Genshin/miHoYo strand topology!)
    # UV v: 1.0 = root (cream), 0.0 = tip (sakura pink) — matches mochi_hair_genshin.png!
    spine = eval_catmull(ctrl_pts, n_len)
    skull_c = Vector((H_CX, H_CY, H_CZ))
    rings = []
    # Cross section: 6 vertices around an arched diamond/lens (gives crisp 3D center ridge & thick volume!)
    prof = [
        (-1.0,  0.00, 0.00),
        (-0.55, 0.72, 0.25),
        ( 0.0,  1.00, 0.50),
        ( 0.55, 0.72, 0.75),
        ( 1.0,  0.00, 1.00),
        ( 0.0, -0.45, 0.50),
    ]
    for i, p in enumerate(spine):
        t = i / n_len  # 0 root -> 1 tip
        # Smooth anime lock taper: slightly fuller near upper-mid, sharp cute point at tip!
        if t < 0.15:
            w_fac = 0.55 + 0.45 * (t / 0.15)
        else:
            w_fac = max(0.03, (1.0 - (t - 0.15) / 0.85) ** taper_pow)
        w = base_w * w_fac
        th = base_thick * max(0.06, w_fac)

        if i == 0:
            tang = (spine[1] - spine[0]).normalized()
        elif i == n_len:
            tang = (spine[-1] - spine[-2]).normalized()
        else:
            tang = (spine[i+1] - spine[i-1]).normalized()

        out_dir = (p - skull_c)
        if out_dir.length < 1e-4:
            out_dir = Vector((0, -1, 0))
        out_dir.normalize()
        # Gram-Schmidt orthogonal frame: right = tang x out, normal = right x tang
        right = tang.cross(out_dir)
        if right.length < 1e-4:
            right = Vector((1, 0, 0))
        right.normalize()
        norm = right.cross(tang).normalized()
        if norm.dot(out_dir) < 0:
            norm = -norm

        uv_v = 1.0 - (v_start * (1.0 - t) + v_end * t)  # 1.0 top (cream) -> 0.0 bottom (sakura)
        ring = []
        for px, py, uv_u in prof:
            pos = p + right * (px * w) + norm * (py * th)
            bv = bm_h.verts.new(pos)
            ring.append((bv, uv_u, uv_v))
        rings.append(ring)

    n_p = len(prof)
    for i in range(n_len):
        r0, r1 = rings[i], rings[i+1]
        for j in range(n_p):
            jn = (j + 1) % n_p
            v00, u00, w00 = r0[j]
            v10, u10, w10 = r0[jn]
            v11, u11, w11 = r1[jn]
            v01, u01, w01 = r1[j]
            f = bm_h.faces.new((v00, v10, v11, v01))
            f.smooth = True
            f.material_index = mat_idx
            for loop, uv in zip(f.loops, [(u00, w00), (u10, w10), (u11, w11), (u01, w01)]):
                loop[uv_h].uv = uv
    return rings

# 5a. Silky Egg-Round Inner Hair Volume Shell (tight hug on top crown, ZERO mushroom squareness!)
crown_bm = bmesh.new()
bmesh.ops.create_uvsphere(crown_bm, u_segments=32, v_segments=20, radius=1.0)
for v in crown_bm.verts:
    vx, vy, vz = v.co.x, v.co.y, v.co.z
    # Gentle egg-shaped anime cranium (slightly tapered toward crown top, snug at temples!)
    top_taper = 1.0 - 0.14 * max(0.0, vz) ** 1.5
    if vy < -0.15 and vz < 0.25:
        v.co = Vector((vx * 0.082, H_CY + vy * 0.068, H_CZ + vz * 0.082))
    else:
        v.co = Vector((
            vx * (H_RX + 0.009) * top_taper,
            H_CY + 0.006 + vy * (H_RY + 0.015) * top_taper,
            H_CZ + 0.014 + vz * 0.114,
        ))
face_open = [f for f in crown_bm.faces if f.calc_center_median().y < H_CY - 0.048 and f.calc_center_median().z < H_CZ + 0.048]
bmesh.ops.delete(crown_bm, geom=face_open, context="FACES")
uv_c = crown_bm.loops.layers.uv.new("UVMap")
for f in crown_bm.faces:
    f.smooth = True
    for loop in f.loops:
        z_v = loop.vert.co.z
        # Map top crown to warm cream root (v=0.92), lower nape to soft peach-pink (v=0.38)
        uv_v = max(0.32, min(0.96, 0.32 + 0.64 * (z_v - (H_CZ - 0.09)) / 0.22))
        loop[uv_c].uv = (0.5, uv_v)
tmp_me = bpy.data.meshes.new("_tmp_crown")
crown_bm.to_mesh(tmp_me)
crown_bm.free()
bm_h.from_mesh(tmp_me)
bpy.data.meshes.remove(tmp_me)

# 5b. Organic Sweeping Genshin Front Bangs (Nahida / Klee / Mochi art style!):
#     Starts from the smooth crown part point (0.0, H_CY+0.005, H_TOP+0.004), hugs the round
#     egg-shaped forehead curve smoothly (NO square forehead shelf!), and sweeps gracefully
#     down to eyebrow/upper-eyelash height (H_CZ - 0.008 .. +0.002) with varied organic widths!
bang_specs = [
    # (x_mid, x_tip, z_tip, rad_off, width, thick)
    (-0.004,  0.010, H_CZ - 0.008, 0.013, 0.036, 0.011),  # signature central Mochi swooping bang!
    (-0.030, -0.022, H_CZ - 0.004, 0.011, 0.032, 0.010),  # left-inner curved lock framing left brow
    ( 0.030,  0.040, H_CZ - 0.005, 0.011, 0.032, 0.010),  # right-inner curved lock framing right brow
    (-0.056, -0.052, H_CZ - 0.008, 0.010, 0.034, 0.011),  # left outer brow sweep
    ( 0.058,  0.056, H_CZ - 0.007, 0.010, 0.034, 0.011),  # right outer brow sweep
    (-0.082, -0.086, H_CZ - 0.026, 0.010, 0.035, 0.012),  # left temple framing bang
    ( 0.084,  0.088, H_CZ - 0.026, 0.010, 0.035, 0.012),  # right temple framing bang
    # 2 delicate wispy center accent strands hovering slightly forward for true Genshin 3D layering!
    (-0.016, -0.010, H_CZ - 0.011, 0.016, 0.015, 0.006),
    ( 0.020,  0.015, H_CZ - 0.010, 0.016, 0.014, 0.006),
]
for bx_m, bx_t, bz, r_off, bw, bth in bang_specs:
    phi_m = max(-0.88, min(0.88, bx_m / (H_RX + 0.018)))
    phi_t = max(-0.88, min(0.88, bx_t / (H_RX + 0.018)))
    # Smooth spherical forehead arc: gently hugs the rounded crown, then glides forward over brows!
    y_hi  = H_CY - (H_RY * 0.62 + r_off * 0.6) * math.sqrt(max(0.18, 1.0 - (phi_m * 0.62) ** 2))
    y_mid = H_CY - (H_RY * 0.96 + r_off)       * math.sqrt(max(0.18, 1.0 - (phi_m * 0.88) ** 2))
    y_tip = H_CY - (H_RY * 1.02 + r_off * 0.85) * math.sqrt(max(0.18, 1.0 - (phi_t * 0.92) ** 2))
    ctrl = [
        (bx_m * 0.08, H_CY + 0.008, H_TOP + 0.003),
        (bx_m * 0.56, y_hi,         H_TOP - 0.018),
        (bx_m * 0.94, y_mid,        0.46 * (H_TOP - 0.018) + 0.54 * bz),
        (bx_t,        y_tip,        bz),
    ]
    add_hair_strand(ctrl, base_w=bw, base_thick=bth, n_len=16, taper_pow=0.58, v_start=0.02, v_end=0.46)

# 5c. Silky Cheek-Framing Side Locks (smooth round crown -> graceful silky outward sakura J-curl tips!)
for sgn in (-1.0, 1.0):
    side_specs = [
        (0.104, H_CY - 0.048, 0.092, H_CZ - 0.118, 0.036, 0.014),  # soft cheek-hugging inner lock
        (0.112, H_CY - 0.022, 0.136, H_CZ - 0.128, 0.042, 0.015),  # graceful outward sakura sweep
        (0.118, H_CY + 0.010, 0.152, H_CZ - 0.122, 0.046, 0.016),  # bouncy outer fluffy wing
    ]
    for sx_m, sy_m, sx_t, sz_t, sw, sth in side_specs:
        ctrl = [
            (sgn * 0.012, H_CY + 0.008, H_TOP + 0.002),
            (sgn * (sx_m * 0.62), sy_m + 0.012, H_TOP - 0.038),
            (sgn * (sx_m * 0.96), sy_m,         H_CZ - 0.034),
            (sgn * (0.45 * sx_m + 0.55 * sx_t), sy_m - 0.004, sz_t - 0.003),
            (sgn * sx_t,          sy_m - 0.006, sz_t + 0.002),
        ]
        add_hair_strand(ctrl, base_w=sw, base_thick=sth, n_len=20, taper_pow=0.58, v_start=0.03, v_end=0.98)

# 5d. Lush Full-Coverage Round-Top Genshin Bob Back Curtain (silky graceful sakura J-curl tips!)
for layer_idx, (n_locks, rad_add, z_tip_base, flare_out, w_l) in enumerate([
    (20, 0.012, H_CZ - 0.138, 0.024, 0.058),
    (14, 0.020, H_CZ - 0.124, 0.042, 0.046),
]):
    for k in range(n_locks):
        ang_deg = -115.0 + (230.0 * k / max(n_locks - 1, 1))
        if layer_idx == 1:
            ang_deg += 6.5 if (k % 2 == 0) else -6.5
        ang = math.radians(ang_deg)
        dx, dy = math.sin(ang), math.cos(ang)
        rx_h = H_RX + rad_add
        ry_h = H_RY + rad_add + 0.056
        z_tip = z_tip_base + 0.010 * math.sin(k * 1.9)
        ctrl = [
            (dx * 0.010, H_CY + 0.018 + dy * 0.010, H_TOP + 0.002),
            (dx * (rx_h * 0.68), H_CY + 0.018 + dy * (ry_h * 0.72), H_TOP - 0.036),
            (dx * (rx_h * 0.98), H_CY + 0.020 + dy * (ry_h * 0.98), H_CZ - 0.046),
            (dx * (rx_h + flare_out * 0.58), H_CY + 0.022 + dy * (ry_h + flare_out * 0.58), z_tip - 0.002),
            (dx * (rx_h + flare_out),        H_CY + 0.024 + dy * (ry_h + flare_out),        z_tip + 0.002),
        ]
        add_hair_strand(ctrl, base_w=w_l, base_thick=0.020, n_len=20, taper_pow=0.56, v_start=0.03, v_end=0.98)

# 5e. Plump Snug Coiled 3D Twin Buns (nestled naturally on upper sides!) + Wispy Curl Tendrils!
bun_vert_sets = {"L": [], "R": []}
for side_tag, sgn in (("L", +1.0), ("R", -1.0)):
    bc = Vector((sgn * (H_RX + 0.016), H_CY + 0.012, H_CZ + 0.068))
    v_before = len(bm_h.verts)
    for ring_k, (r_maj, r_w, z_sh, phase) in enumerate([
        (0.038, 0.026,  0.000, 0.0),
        (0.026, 0.024,  0.010, 2.0),
        (0.014, 0.022, -0.008, 4.0),
    ]):
        coil_pts = []
        for s in range(13):
            th = phase + (s / 12.0) * 2.0 * math.pi * 1.15
            px = bc.x + sgn * (0.016 * math.sin(th * 0.5) + (ring_k - 1) * 0.009)
            py = bc.y + r_maj * math.cos(th)
            pz = bc.z + r_maj * math.sin(th) + z_sh * 0.4
            coil_pts.append((px, py, pz))
        add_hair_strand(coil_pts, base_w=r_w, base_thick=0.018, n_len=20, taper_pow=0.22, v_start=0.08, v_end=0.80)

    # 2 soft curled tendrils beneath each bun
    for w_i, (dy_w, dz_w, out_w) in enumerate([(-0.016, -0.056, 0.030), (0.014, -0.064, 0.024)]):
        ctrl_w = [
            (bc.x - sgn * 0.010, bc.y + dy_w * 0.3, bc.z - 0.020),
            (bc.x + sgn * 0.016, bc.y + dy_w,       bc.z - 0.042),
            (bc.x + sgn * (out_w + 0.010), bc.y + dy_w * 1.1, bc.z + dz_w),
            (bc.x + sgn * (out_w + 0.002), bc.y + dy_w * 0.7, bc.z + dz_w - 0.012),
        ]
        add_hair_strand(ctrl_w, base_w=0.016, base_thick=0.009, n_len=12, taper_pow=0.68, v_start=0.45, v_end=0.98)

    bm_h.verts.ensure_lookup_table()
    bun_vert_sets[side_tag] = list(range(v_before, len(bm_h.verts)))

# 5f. Iconic Bouncy 3D Ahoge on Crown!
v_ahoge_start = len(bm_h.verts)
ahoge_ctrl = [
    (0.000, H_CY - 0.012, H_TOP - 0.004),
    (-0.006, H_CY - 0.016, H_TOP + 0.048),
    (0.024, H_CY - 0.014, H_TOP + 0.088),
    (0.066, H_CY - 0.008, H_TOP + 0.082),
]
add_hair_strand(ahoge_ctrl, base_w=0.016, base_thick=0.009, n_len=14, taper_pow=0.75, v_start=0.02, v_end=0.32)
bm_h.verts.ensure_lookup_table()
ahoge_verts = list(range(v_ahoge_start, len(bm_h.verts)))

bmesh.ops.recalc_face_normals(bm_h, faces=bm_h.faces)
hair_me = bpy.data.meshes.new("Mochi_Hair_Mesh")
bm_h.to_mesh(hair_me)
bm_h.free()
hair_me.materials.append(mat_hair)
hair_obj = bpy.data.objects.new("Mochi_Hair", hair_me)
bpy.context.scene.collection.objects.link(hair_obj)

# Rig Mochi_Hair cleanly to head + 2-joint SpringBones (Ahoge, Bun_L, Bun_R), THEN Subsurf Lv1 for silky smooth curves!
vg_h_head  = hair_obj.vertex_groups.new(name="J_Bip_C_Head")
vg_h_ahoge = hair_obj.vertex_groups.new(name="J_Mochi_Ahoge_1")
vg_h_bunL  = hair_obj.vertex_groups.new(name="J_Mochi_BunL_1")
vg_h_bunR  = hair_obj.vertex_groups.new(name="J_Mochi_BunR_1")
bunL_set, bunR_set, ahoge_set = set(bun_vert_sets["L"]), set(bun_vert_sets["R"]), set(ahoge_verts)
for v in hair_me.vertices:
    i = v.index
    if i in ahoge_set:
        t = max(0.0, min(1.0, (v.co.z - H_TOP) / 0.055))
        vg_h_head.add([i], 1.0 - t, "REPLACE")
        if t > 1e-3: vg_h_ahoge.add([i], t, "REPLACE")
    elif i in bunL_set:
        t = max(0.0, min(1.0, (v.co.x - (H_RX + 0.01)) / 0.055))
        vg_h_head.add([i], 1.0 - t * 0.75, "REPLACE")
        if t > 1e-3: vg_h_bunL.add([i], t * 0.75, "REPLACE")
    elif i in bunR_set:
        t = max(0.0, min(1.0, (-v.co.x - (H_RX + 0.01)) / 0.055))
        vg_h_head.add([i], 1.0 - t * 0.75, "REPLACE")
        if t > 1e-3: vg_h_bunR.add([i], t * 0.75, "REPLACE")
    else:
        vg_h_head.add([i], 1.0, "REPLACE")
bpy.ops.object.select_all(action="DESELECT")
hair_obj.select_set(True)
bpy.context.view_layer.objects.active = hair_obj
sub_h = hair_obj.modifiers.new("HairSmoothSubsurf", "SUBSURF")
sub_h.levels = 1
sub_h.render_levels = 1
bpy.ops.object.modifier_apply(modifier=sub_h.name)
hair_obj.parent = arm_obj
hair_obj.modifiers.new("Armature", "ARMATURE").object = arm_obj

# ------------------------------------------------------------------
# 6. Sculpt Real 3D Hair Accessories (Golden Crescent Moon, 5-Point Star & Caramel Pudding!)
# ------------------------------------------------------------------
clip_objs = []

def link_head_mesh(bm_in, name, mat, loc, rot_deg=(0,0,0)):
    bmesh.ops.recalc_face_normals(bm_in, faces=bm_in.faces)
    me = bpy.data.meshes.new(name + "_Mesh")
    bm_in.to_mesh(me)
    bm_in.free()
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    ob.location = Vector(loc)
    ob.rotation_euler = Euler([math.radians(a) for a in rot_deg], "XYZ")
    bpy.context.scene.collection.objects.link(ob)
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    clip_objs.append(ob)
    return ob

# 6a. 3D 5-Pointed Golden Star Clip (viewer left = -X side, upper temple)
bm_star = bmesh.new()
n_pts = 10
r_out, r_in, half_d = 0.022, 0.010, 0.0065
vf = bm_star.verts.new((0, -half_d * 1.35, 0))
vb = bm_star.verts.new((0,  half_d * 1.10, 0))
rim_v = []
for k in range(n_pts):
    ang = math.radians(90 + k * 36)
    r = r_out if (k % 2 == 0) else r_in
    rim_v.append(bm_star.verts.new((r * math.cos(ang), 0.0, r * math.sin(ang))))
for k in range(n_pts):
    kn = (k + 1) % n_pts
    bm_star.faces.new((vf, rim_v[k], rim_v[kn]))
    bm_star.faces.new((vb, rim_v[kn], rim_v[k]))
link_head_mesh(bm_star, "Clip_Star", mat_gold,
               loc=(-(H_RX + 0.008), H_CY - 0.072, H_CZ + 0.078), rot_deg=(-12, 18, -32))

# 6b. 3D Golden Crescent Moon Clip (right below the star!)
bm_moon = bmesh.new()
n_arc = 14
moon_rings = []
for k in range(n_arc + 1):
    t = k / n_arc
    ang = math.radians(55 + t * 230)  # C-shaped crescent opening right
    rad_c = 0.019
    cx_m = rad_c * math.cos(ang)
    cz_m = rad_c * math.sin(ang)
    tube_r = 0.0068 * math.sin(t * math.pi) ** 0.65 + 0.0012
    ring = []
    for j in range(8):
        phi = (j / 8.0) * 2.0 * math.pi
        nx, nz = math.cos(ang), math.sin(ang)
        px = cx_m + nx * tube_r * math.cos(phi)
        py = tube_r * 0.85 * math.sin(phi)
        pz = cz_m + nz * tube_r * math.cos(phi)
        ring.append(bm_moon.verts.new((px, py, pz)))
    moon_rings.append(ring)
for k in range(n_arc):
    for j in range(8):
        jn = (j + 1) % 8
        bm_moon.faces.new((moon_rings[k][j], moon_rings[k][jn], moon_rings[k+1][jn], moon_rings[k+1][j]))
link_head_mesh(bm_moon, "Clip_Moon", mat_gold,
               loc=(-(H_RX + 0.014), H_CY - 0.068, H_CZ + 0.036), rot_deg=(-8, 12, -38))

# 6c. 3D Caramel Pudding Clip on White Mini-Saucer (viewer right = +X side!)
pud_loc = Vector((H_RX + 0.010, H_CY - 0.064, H_CZ + 0.068))
pud_rot = (-10, -18, 30)
# White mini-saucer
bm_pl = bmesh.new()
bmesh.ops.create_cone(bm_pl, cap_ends=True, cap_tris=False, segments=20, radius1=0.025, radius2=0.028, depth=0.005)
link_head_mesh(bm_pl, "Clip_PuddingPlate", mat_collar, loc=pud_loc + Vector((0, 0, -0.013)), rot_deg=pud_rot)
# Custard pudding body
bm_pd = bmesh.new()
bmesh.ops.create_cone(bm_pd, cap_ends=True, cap_tris=False, segments=20, radius1=0.020, radius2=0.0155, depth=0.022)
link_head_mesh(bm_pd, "Clip_PuddingBody", mat_gold, loc=pud_loc, rot_deg=pud_rot)
# Glossy dark caramel glaze cap
bm_cm = bmesh.new()
bmesh.ops.create_cone(bm_cm, cap_ends=True, cap_tris=False, segments=20, radius1=0.0168, radius2=0.0145, depth=0.0085)
for v in bm_cm.verts:
    if v.co.z < 0:
        ang = math.atan2(v.co.y, v.co.x)
        v.co.z -= 0.0028 * (0.5 + 0.5 * math.sin(ang * 7.0))  # cute caramel drip waves!
link_head_mesh(bm_cm, "Clip_PuddingCaramel", mat_caramel, loc=pud_loc + Vector((0, 0, 0.010)), rot_deg=pud_rot)

# 6d. Cute Pastel Sky-Blue Ribbon Rings wrapping the base of BOTH Twin Buns!
for sgn in (-1.0, 1.0):
    bm_br = bmesh.new()
    n_u_r, n_v_r = 24, 8
    r_maj_b, r_min_b = 0.044, 0.0055
    ring_v = []
    for iu in range(n_u_r):
        th = (iu / n_u_r) * 2.0 * math.pi
        row = []
        for iv in range(n_v_r):
            ph = (iv / n_v_r) * 2.0 * math.pi
            px = r_min_b * math.cos(ph)
            py = (r_maj_b + r_min_b * math.sin(ph)) * math.cos(th)
            pz = (r_maj_b + r_min_b * math.sin(ph)) * math.sin(th)
            row.append(bm_br.verts.new((px, py, pz)))
        ring_v.append(row)
    for iu in range(n_u_r):
        iun = (iu + 1) % n_u_r
        for iv in range(n_v_r):
            ivn = (iv + 1) % n_v_r
            bm_br.faces.new((ring_v[iu][iv], ring_v[iu][ivn], ring_v[iun][ivn], ring_v[iun][iv]))
    link_head_mesh(bm_br, f"BunRibbon_{sgn}", mat_bow_blue,
                   loc=(sgn * (H_RX + 0.006), H_CY + 0.012, H_CZ + 0.068), rot_deg=(0, sgn * -14, 0))

# Join all hair clips & bun ribbons into one clean Mochi_Clips object bound 100% to J_Bip_C_Head
bpy.ops.object.select_all(action="DESELECT")
for co in clip_objs:
    if co.data.uv_layers:
        co.data.uv_layers[0].name = "UVMap"
    co.select_set(True)
bpy.context.view_layer.objects.active = clip_objs[0]
bpy.ops.object.join()
clips_obj = bpy.context.active_object
clips_obj.name = "Mochi_Clips"
vg_cl = clips_obj.vertex_groups.new(name="J_Bip_C_Head")
vg_cl.add(list(range(len(clips_obj.data.vertices))), 1.0, "REPLACE")
clips_obj.parent = arm_obj
clips_obj.modifiers.new("Armature", "ARMATURE").object = arm_obj

# ------------------------------------------------------------------
# 7. Build TRUE 3D Layered Genshin Outfit!
#    (Scalloped Collar + Puffy Bow w/ Kitty Brooch + Oversized Knit Cardigan + 20-Pleat Skirt + Knee Socks!)
# ------------------------------------------------------------------
def transfer_body_weights(target_obj, smooth_iters=4):
    # Cleanly transfer Pixiv's studio-grade 167-bone skinning weights from Body onto our new 3D garments!
    bpy.ops.object.select_all(action="DESELECT")
    target_obj.select_set(True)
    bpy.context.view_layer.objects.active = target_obj
    if not target_obj.data.uv_layers:
        target_obj.data.uv_layers.new(name="UVMap")
    else:
        target_obj.data.uv_layers[0].name = "UVMap"
    dt = target_obj.modifiers.new("TransferWeights", "DATA_TRANSFER")
    dt.object = body_obj
    dt.use_vert_data = True
    dt.data_types_verts = {"VGROUP_WEIGHTS"}
    dt.vert_mapping = "POLYINTERP_NEAREST"
    bpy.ops.object.datalayout_transfer(modifier=dt.name)
    bpy.ops.object.modifier_apply(modifier=dt.name)
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=0.5, repeat=smooth_iters)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    target_obj.parent = arm_obj
    target_obj.modifiers.new("Armature", "ARMATURE").object = arm_obj

def make_loft_obj(name, rings_pts, mat, closed_u=True, solidify=0.0, uv_scale=(1.0, 1.0)):
    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.new("UVMap")
    n_v = len(rings_pts)
    n_u = len(rings_pts[0])
    v_grid = []
    for iv, rpts in enumerate(rings_pts):
        row = [bm.verts.new(Vector(p)) for p in rpts]
        v_grid.append(row)
    u_lim = n_u if closed_u else (n_u - 1)
    for iv in range(n_v - 1):
        for iu in range(u_lim):
            iun = (iu + 1) % n_u
            f = bm.faces.new((v_grid[iv][iu], v_grid[iv][iun], v_grid[iv+1][iun], v_grid[iv+1][iu]))
            f.smooth = True
            u0, u1 = (iu / n_u) * uv_scale[0], ((iu + 1) / n_u) * uv_scale[0]
            v0, v1 = (iv / max(n_v - 1, 1)) * uv_scale[1], ((iv + 1) / max(n_v - 1, 1)) * uv_scale[1]
            for loop, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                loop[uv_l].uv = uv
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if solidify > 0:
        bpy.ops.object.select_all(action="DESELECT")
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        sol = ob.modifiers.new("Solidify", "SOLIDIFY")
        sol.thickness = solidify
        sol.offset = 1.0
        bpy.ops.object.modifier_apply(modifier=sol.name)
    return ob

# Measure torso cross-section radii directly from remapped Body vertices!
b_pts = np.array([v.co[:] for v in body_obj.data.vertices], dtype=np.float32)
def body_slice_radii(z_val, pad_x=0.018, pad_y=0.018):
    m = (np.abs(b_pts[:, 2] - z_val) < 0.025) & (np.abs(b_pts[:, 0]) < 0.145)
    if m.sum() < 10:
        return 0.095 + pad_x, 0.075 + pad_y, 0.005
    xs, ys = b_pts[m, 0], b_pts[m, 1]
    rx = float(np.percentile(np.abs(xs), 96)) + pad_x
    ym = float(0.5 * (ys.min() + ys.max()))
    ry = float(0.5 * (ys.max() - ys.min())) + pad_y
    return rx, ry, ym

# 7a. Inner Cream Shirt + Scalloped 3D Sailor/Peter-Pan Collar!
shirt_rings = []
n_seg_t = 36
for iv, z_v in enumerate(np.linspace(P_HIPS.z - 0.01, P_NECK.z + 0.010, 12)):
    rx, ry, ym = body_slice_radii(z_v, pad_x=0.008, pad_y=0.009)
    if z_v > P_NECK.z - 0.015:
        rx, ry = min(rx, 0.044), min(ry, 0.044)
    ring = []
    for k in range(n_seg_t):
        a = (k / n_seg_t) * 2.0 * math.pi
        ring.append((rx * math.sin(a), ym - ry * math.cos(a), z_v))
    shirt_rings.append(ring)
shirt_obj = make_loft_obj("Mochi_InnerShirt", shirt_rings, mat_collar, closed_u=True, solidify=0.0025)

# Scalloped 3D Sailor Collar + Delicate Sakura-Pink Edge Piping draping cleanly over shoulders!
collar_rings = []
n_col = 64
for iv, t_c in enumerate(np.linspace(0.0, 1.0, 7)):
    ring = []
    for k in range(n_col):
        a = (k / n_col) * 2.0 * math.pi
        scallop = 0.012 * (t_c ** 1.35) * abs(math.sin(a * 6.0))
        rx = 0.045 + t_c * 0.092 + scallop
        ry = 0.045 + t_c * 0.076 + scallop
        front_dip = -0.026 * (t_c ** 1.2) * max(0.0, math.cos(a)) ** 2
        z_v = (P_NECK.z + 0.015) - t_c * 0.044 + front_dip
        ring.append((rx * math.sin(a), P_NECK.y - ry * math.cos(a), z_v))
    collar_rings.append(ring)
collar_main = make_loft_obj("Mochi_Collar_Base", collar_rings, mat_collar, closed_u=True, solidify=0.0048)

# Delicate pink trim tube ONLY along outer shoulders & back collar edge (clears front kitty bow 100%!)
bm_pipe = bmesh.new()
pipe_rings = []
outer_ring = collar_rings[-1]
valid_ks = [k for k in range(n_col) if abs(((k / n_col) * 360.0 + 180.0) % 360.0 - 180.0) > 42.0]
for idx_p, k in enumerate(valid_ks):
    p = Vector(outer_ring[k])
    p_next = Vector(outer_ring[valid_ks[min(idx_p + 1, len(valid_ks) - 1)]])
    tang = (p_next - p)
    if tang.length < 1e-5: tang = Vector((1, 0, 0))
    tang.normalize()
    up = Vector((0, 0, 1))
    out_n = tang.cross(up).normalized()
    ring_p = []
    for j in range(6):
        phi = (j / 6.0) * 2.0 * math.pi
        ring_p.append(bm_pipe.verts.new(p + out_n * (0.0024 * math.cos(phi)) + up * (0.0024 * math.sin(phi))))
    pipe_rings.append(ring_p)
for idx_p in range(len(pipe_rings) - 1):
    for j in range(6):
        jn = (j + 1) % 6
        f = bm_pipe.faces.new((pipe_rings[idx_p][j], pipe_rings[idx_p][jn], pipe_rings[idx_p+1][jn], pipe_rings[idx_p+1][j]))
        f.smooth = True
bmesh.ops.recalc_face_normals(bm_pipe, faces=bm_pipe.faces)
me_pipe = bpy.data.meshes.new("Mochi_CollarPipe_M")
bm_pipe.to_mesh(me_pipe); bm_pipe.free()
me_pipe.materials.append(mat_pink_rib)
ob_pipe = bpy.data.objects.new("Mochi_CollarPipe", me_pipe)
bpy.context.scene.collection.objects.link(ob_pipe)
bpy.ops.object.select_all(action="DESELECT")
for co_p in (collar_main, ob_pipe):
    if not co_p.data.uv_layers: co_p.data.uv_layers.new(name="UVMap")
    else: co_p.data.uv_layers[0].name = "UVMap"
    co_p.select_set(True)
bpy.context.view_layer.objects.active = collar_main
bpy.ops.object.join()
collar_obj = bpy.context.active_object
collar_obj.name = "Mochi_Collar"

# 7b. Sculpted 3D Puffy Sky-Blue Ribbon Bow + Detailed 3D Kitty-Head Brooch (cleanly in front of collar!)
bow_parts = []
bow_center = Vector((0.0, P_UCHST.y - 0.091, P_NECK.z - 0.050))

def add_bow_part(bm_p, name, mat, loc, rot=(0,0,0), scale=(1,1,1)):
    bmesh.ops.recalc_face_normals(bm_p, faces=bm_p.faces)
    me = bpy.data.meshes.new(name + "_M")
    bm_p.to_mesh(me)
    bm_p.free()
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    ob.location = Vector(loc)
    ob.rotation_euler = Euler([math.radians(a) for a in rot], "XYZ")
    ob.scale = Vector(scale)
    bpy.context.scene.collection.objects.link(ob)
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bow_parts.append(ob)

# Left & Right plump pleated 3D ribbon loops (classic anime bow fold crease!)
for sgn in (-1.0, 1.0):
    bm_lp = bmesh.new()
    bmesh.ops.create_uvsphere(bm_lp, u_segments=22, v_segments=16, radius=1.0)
    for v in bm_lp.verts:
        u_t = 0.5 * (v.co.x * sgn + 1.0)
        v.co.x = sgn * (0.005 + u_t * 0.064)
        # Cute horizontal pinch crease in the middle of each bow loop!
        crease = 1.0 - 0.25 * math.exp(-((v.co.z / 0.22) ** 2)) * (1.0 - u_t * 0.6)
        v.co.z *= (0.013 + 0.023 * (u_t ** 0.72)) * crease
        v.co.y *= 0.014 * (0.55 + 0.55 * math.sin(u_t * math.pi))
        v.co.y += 0.012 * (u_t ** 1.45)
    add_bow_part(bm_lp, f"BowLoop_{sgn}", mat_bow_blue, loc=bow_center, rot=(0, sgn * -8, 0))

    bm_tl = bmesh.new()
    bmesh.ops.create_cube(bm_tl, size=1.0)
    bmesh.ops.subdivide_edges(bm_tl, edges=bm_tl.edges, cuts=4, use_grid_fill=True)
    for v in bm_tl.verts:
        t_dn = 0.5 - v.co.z
        v.co.x = v.co.x * (0.019 + 0.015 * t_dn) + sgn * (0.014 + 0.030 * t_dn)
        v.co.z = -t_dn * 0.076 + (0.012 * (1.0 - abs(v.co.x) * 2.0) if t_dn > 0.84 else 0.0)
        v.co.y = v.co.y * 0.0065 - 0.002 + 0.006 * t_dn
    add_bow_part(bm_tl, f"BowTail_{sgn}", mat_bow_blue, loc=bow_center)

# Detailed 3D White Kitty-Head Brooch (plump head + inner-pink ears + bead eyes + pink nose + rosy blush!)
bm_kh = bmesh.new()
bmesh.ops.create_uvsphere(bm_kh, u_segments=20, v_segments=14, radius=1.0)
add_bow_part(bm_kh, "KittyHead", mat_collar, loc=bow_center + Vector((0, -0.013, 0.002)), scale=(0.021, 0.012, 0.0175))
# Cute tiny pink kitty nose!
bm_kn = bmesh.new()
bmesh.ops.create_uvsphere(bm_kn, u_segments=10, v_segments=8, radius=0.0024)
add_bow_part(bm_kn, "KittyNose", mat_pink_rib, loc=bow_center + Vector((0, -0.0252, -0.0005)), scale=(1.2, 0.8, 0.8))
for sgn in (-1.0, 1.0):
    bm_ke = bmesh.new()
    bmesh.ops.create_cone(bm_ke, cap_ends=True, segments=12, radius1=0.0078, radius2=0.0012, depth=0.013)
    add_bow_part(bm_ke, f"KittyEar_{sgn}", mat_collar,
                 loc=bow_center + Vector((sgn * 0.013, -0.012, 0.017)), rot=(0, sgn * 22, 0))
    bm_kei = bmesh.new()
    bmesh.ops.create_cone(bm_kei, cap_ends=True, segments=10, radius1=0.0044, radius2=0.0008, depth=0.008)
    add_bow_part(bm_kei, f"KittyEarIn_{sgn}", mat_pink_rib,
                 loc=bow_center + Vector((sgn * 0.0128, -0.0155, 0.016)), rot=(0, sgn * 22, 0))
    bm_key = bmesh.new()
    bmesh.ops.create_uvsphere(bm_key, u_segments=10, v_segments=8, radius=0.0023)
    add_bow_part(bm_key, f"KittyEye_{sgn}", mat_cocoa,
                 loc=bow_center + Vector((sgn * 0.0072, -0.0242, 0.0025)))
    bm_kbl = bmesh.new()
    bmesh.ops.create_uvsphere(bm_kbl, u_segments=10, v_segments=8, radius=0.0032)
    add_bow_part(bm_kbl, f"KittyBlush_{sgn}", mat_pink_rib,
                 loc=bow_center + Vector((sgn * 0.0115, -0.0222, -0.0025)), scale=(1.1, 0.45, 0.7))

bpy.ops.object.select_all(action="DESELECT")
for bp in bow_parts:
    if bp.data.uv_layers: bp.data.uv_layers[0].name = "UVMap"
    bp.select_set(True)
bpy.context.view_layer.objects.active = bow_parts[0]
bpy.ops.object.join()
bow_obj = bpy.context.active_object
bow_obj.name = "Mochi_Bow"

# 7c. Oversized Cream Knit Cardigan (Body + Open V-Front + Pink Ribbed Hem/Placket/Cuffs + 3D Pockets & Buttons!)
card_z0 = P_HIPS.z - 0.035   # cozy hem slightly below hips (~0.54)
card_z1 = P_NECK.z - 0.012   # shoulder top (~0.873)
card_rings = []
n_card = 40
for iv, z_v in enumerate(np.linspace(card_z0, card_z1, 14)):
    t_z = (z_v - card_z0) / (card_z1 - card_z0)
    rx, ry, ym = body_slice_radii(z_v, pad_x=0.026 + 0.014 * (1.0 - t_z), pad_y=0.024 + 0.012 * (1.0 - t_z))
    # Gently taper in slightly right at shoulders (t_z > 0.85)
    if t_z > 0.85:
        sh_f = (t_z - 0.85) / 0.15
        rx = rx * (1.0 - 0.25 * sh_f)
        ry = ry * (1.0 - 0.22 * sh_f)
    ring = []
    # Open V-front gap at top chest so the scalloped collar & sky-blue kitty bow shine cleanly!
    gap_deg = max(3.0, 48.0 * max(0.0, (t_z - 0.50) / 0.50) ** 1.15)
    for k in range(n_card):
        a = math.radians(gap_deg + (360.0 - 2.0 * gap_deg) * (k / (n_card - 1)))
        # Subtle cozy cloth fold ripples along lower hem
        fold = 0.004 * (1.0 - t_z) * math.sin(a * 8.0)
        ring.append(((rx + fold) * math.sin(a), ym - (ry + fold) * math.cos(a), z_v))
    card_rings.append(ring)
card_body = make_loft_obj("Mochi_Cardigan_Torso", card_rings, mat_cardigan, closed_u=False, solidify=0.0065, uv_scale=(2.0, 1.5))

# Sakura-pink ribbed bottom hem band on cardigan
hem_rings = []
for z_v in np.linspace(card_z0 - 0.028, card_z0 + 0.004, 4):
    rx, ry, ym = body_slice_radii(card_z0, pad_x=0.039, pad_y=0.035)
    ring = []
    for k in range(n_card):
        a = math.radians(3.0 + 354.0 * (k / (n_card - 1)))
        ring.append((rx * math.sin(a), ym - ry * math.cos(a), z_v))
    hem_rings.append(ring)
card_hem = make_loft_obj("Mochi_Cardigan_Hem", hem_rings, mat_pink_rib, closed_u=False, solidify=0.0075)

# Sakura-pink ribbed center button placket + 4 real 3D buttons + 2 real 3D front pockets!
card_extras = [card_body, card_hem]
# Center placket strip
plack_rings = []
for z_v in np.linspace(card_z0 - 0.026, P_CHEST.z + 0.045, 8):
    _, ry, ym = body_slice_radii(z_v, pad_x=0.026, pad_y=0.030)
    y_front = ym - ry - 0.007
    plack_rings.append([(-0.017, y_front, z_v), (0.0, y_front - 0.002, z_v), (0.017, y_front, z_v)])
card_extras.append(make_loft_obj("Mochi_Placket", plack_rings, mat_pink_rib, closed_u=False, solidify=0.005))

# 4 cute 3D buttons down the pink placket!
for b_i, z_b in enumerate(np.linspace(card_z0 + 0.015, P_CHEST.z + 0.025, 4)):
    _, ry, ym = body_slice_radii(z_b, pad_x=0.026, pad_y=0.030)
    bm_btn = bmesh.new()
    bmesh.ops.create_cone(bm_btn, cap_ends=True, segments=16, radius1=0.0085, radius2=0.0075, depth=0.005)
    me_btn = bpy.data.meshes.new(f"Btn_{b_i}")
    bm_btn.to_mesh(me_btn); bm_btn.free()
    me_btn.polygons.foreach_set("use_smooth", [True] * len(me_btn.polygons))
    me_btn.materials.append(mat_button)
    ob_btn = bpy.data.objects.new(f"Btn_{b_i}", me_btn)
    ob_btn.location = Vector((0.0, ym - ry - 0.013, z_b))
    ob_btn.rotation_euler = Euler((math.radians(90), 0, 0), "XYZ")
    bpy.context.scene.collection.objects.link(ob_btn)
    bpy.ops.object.select_all(action="DESELECT"); ob_btn.select_set(True); bpy.context.view_layer.objects.active = ob_btn
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    card_extras.append(ob_btn)

# 2 real 3D patch pockets on front lower cardigan (with pink ribbed top lip!)
for sgn in (-1.0, 1.0):
    pk_z0, pk_z1 = card_z0 + 0.018, card_z0 + 0.088
    pk_rings = []
    for z_v in np.linspace(pk_z0, pk_z1, 5):
        rx, ry, ym = body_slice_radii(z_v, pad_x=0.042, pad_y=0.038)
        row = []
        for deg in np.linspace(16, 48, 6):
            a = math.radians(sgn * deg)
            row.append((rx * math.sin(a), ym - ry * math.cos(a) - 0.004, z_v))
        if sgn < 0: row = row[::-1]
        pk_rings.append(row)
    card_extras.append(make_loft_obj(f"Pocket_{sgn}", pk_rings, mat_cardigan, closed_u=False, solidify=0.0055))
    # Pink top trim on pocket
    pt_rings = []
    for z_v in np.linspace(pk_z1 - 0.008, pk_z1 + 0.006, 3):
        rx, ry, ym = body_slice_radii(z_v, pad_x=0.044, pad_y=0.040)
        row = []
        for deg in np.linspace(15, 49, 6):
            a = math.radians(sgn * deg)
            row.append((rx * math.sin(a), ym - ry * math.cos(a) - 0.005, z_v))
        if sgn < 0: row = row[::-1]
        pt_rings.append(row)
    card_extras.append(make_loft_obj(f"PocketTrim_{sgn}", pt_rings, mat_pink_rib, closed_u=False, solidify=0.0065))

# Cozy 3D Puffed Cardigan Sleeves + Sakura-Pink Ribbed Cuffs (tucked deeply into torso -> ZERO armpit gap!)
for sgn in (-1.0, 1.0):
    sh_p = Vector((sgn * P_L_SH.x, P_L_SH.y, P_L_SH.z))
    wr_p = Vector((sgn * P_L_WR.x, P_L_WR.y, P_L_WR.z))
    sl_rings = []
    n_sl = 24
    for iv, t_s in enumerate(np.linspace(-0.20, 0.90, 16)):
        cx = sh_p.x * (1.0 - t_s) + wr_p.x * t_s
        cy = sh_p.y * (1.0 - t_s) + wr_p.y * t_s
        cz = sh_p.z * (1.0 - t_s) + wr_p.z * t_s - 0.008 * math.sin(max(0.0, t_s) * math.pi)
        if t_s < 0.0:
            sh_t = (t_s + 0.20) / 0.20
            rad = 0.036 + 0.011 * sh_t
            cz -= 0.014 * (1.0 - sh_t)
        else:
            rad = 0.047 + 0.016 * math.sin(t_s * math.pi * 0.90)
        ring = []
        for k in range(n_sl):
            a = (k / n_sl) * 2.0 * math.pi
            rz = rad * (1.18 if math.sin(a) < 0 else 0.90)
            ring.append((cx, cy + rad * math.cos(a), cz + rz * math.sin(a)))
        if sgn < 0:
            ring = ring[::-1]
        sl_rings.append(ring)
    card_extras.append(make_loft_obj(f"Sleeve_{sgn}", sl_rings, mat_cardigan, closed_u=True, solidify=0.005, uv_scale=(1.2, 1.5)))

    # Sakura-pink ribbed cuff right before hand!
    cf_rings = []
    for iv, t_s in enumerate(np.linspace(0.87, 0.97, 4)):
        cx = sh_p.x * (1.0 - t_s) + wr_p.x * t_s
        cy = sh_p.y * (1.0 - t_s) + wr_p.y * t_s
        cz = sh_p.z * (1.0 - t_s) + wr_p.z * t_s
        rad = 0.040 - 0.005 * (iv / 3.0)
        ring = []
        for k in range(n_sl):
            a = (k / n_sl) * 2.0 * math.pi
            ring.append((cx, cy + rad * math.cos(a), cz + rad * math.sin(a)))
        if sgn < 0: ring = ring[::-1]
        cf_rings.append(ring)
    card_extras.append(make_loft_obj(f"Cuff_{sgn}", cf_rings, mat_pink_rib, closed_u=True, solidify=0.006))

# Join all cardigan pieces into one clean Mochi_Cardigan object!
bpy.ops.object.select_all(action="DESELECT")
for ce in card_extras:
    if not ce.data.uv_layers: ce.data.uv_layers.new(name="UVMap")
    else: ce.data.uv_layers[0].name = "UVMap"
    ce.select_set(True)
bpy.context.view_layer.objects.active = card_extras[0]
bpy.ops.object.join()
cardigan_obj = bpy.context.active_object
cardigan_obj.name = "Mochi_Cardigan"

# 7d. 20-Pleat 3D Accordion Sky-Blue Skirt (emerges seamlessly directly from under pink hem -> ZERO gap!)
sk_z_top = P_HIPS.z + 0.015          # anchored inside cardigan (~0.590)
sk_z_clear = card_z0 - 0.014         # starts gentle flare RIGHT inside pink hem (~0.526 -> ZERO gap!)
sk_z_bot = P_L_KNE.z + 0.085         # cute mid-thigh skirt length (~0.411)
n_pleats = 20
n_sk_u = n_pleats * 4
sk_rings = []
for iv, z_v in enumerate(np.linspace(sk_z_bot, sk_z_top, 14)):
    t_dn = (sk_z_top - z_v) / (sk_z_top - sk_z_bot)
    t_flare = max(0.0, (sk_z_clear - z_v) / max(sk_z_clear - sk_z_bot, 1e-4))
    # Snug just inside pink hem (rx=0.114 vs cardigan hem ~0.128) -> ZERO gap & ZERO poke-through!
    rx_base = 0.112 + 0.010 * t_dn + 0.068 * (t_flare ** 0.90)
    ry_base = 0.094 + 0.008 * t_dn + 0.064 * (t_flare ** 0.90)
    pleat_amp = 0.002 + 0.013 * (t_flare ** 0.80)
    ring = []
    for k in range(n_sk_u):
        a = (k / n_sk_u) * 2.0 * math.pi
        phase = k % 4
        p_off = pleat_amp * (1.0 if phase == 0 else (0.35 if phase == 1 else (-0.85 if phase == 2 else -0.25)))
        ring.append(((rx_base + p_off) * math.sin(a), P_HIPS.y - (ry_base + p_off) * math.cos(a), z_v))
    sk_rings.append(ring)
skirt_obj = make_loft_obj("Mochi_Skirt", sk_rings, mat_skirt, closed_u=True, solidify=0.0040)

# 7e. 3D White Knee-High Socks (snug slim ankle stopping cleanly AT shoe collar -> ZERO toe flare!)
sock_parts = []
for sgn in (-1.0, 1.0):
    lx = sgn * P_L_KNE.x
    z_sock_bot = P_L_FT.z + 0.010   # stops cleanly at ankle collar inside brown Mary-Jane shoe!
    z_sock_top = P_L_KNE.z - 0.018
    s_rings = []
    n_s = 22
    for iv, z_v in enumerate(np.linspace(z_sock_bot, z_sock_top, 10)):
        # Sample leg slice safely ABOVE shoe vertices (z_sample >= P_L_FT.z + 0.032)
        z_samp = max(z_v, P_L_FT.z + 0.035)
        m = (np.abs(b_pts[:, 2] - z_samp) < 0.022) & ((b_pts[:, 0] * sgn) > 0.012)
        if m.sum() > 8:
            sub = b_pts[m]
            cx_l = float(0.5 * (sub[:, 0].min() + sub[:, 0].max()))
            cy_l = float(0.5 * (sub[:, 1].min() + sub[:, 1].max()))
            rx_l = min(0.044, float(0.5 * (sub[:, 0].max() - sub[:, 0].min())) + 0.0035)
            ry_l = min(0.046, float(0.5 * (sub[:, 1].max() - sub[:, 1].min())) + 0.0035)
        else:
            cx_l, cy_l, rx_l, ry_l = lx, 0.015, 0.032, 0.032
        cuff_bump = 0.0035 if iv >= 8 else 0.0
        ring = []
        for k in range(n_s):
            a = (k / n_s) * 2.0 * math.pi
            ring.append((cx_l + (rx_l + cuff_bump) * math.cos(a), cy_l + (ry_l + cuff_bump) * math.sin(a), z_v))
        s_rings.append(ring)
    sock_parts.append(make_loft_obj(f"Sock_{sgn}", s_rings, mat_socks, closed_u=True, solidify=0.0028))

    # Cute double sakura-pink accent stripe rings cleanly visible at knee-sock top cuff!
    for st_idx, (z_st0, z_st1) in enumerate([(z_sock_top - 0.022, z_sock_top - 0.014), (z_sock_top - 0.036, z_sock_top - 0.030)]):
        st_rings = []
        for z_v in (z_st0, z_st1):
            m = (np.abs(b_pts[:, 2] - z_v) < 0.022) & ((b_pts[:, 0] * sgn) > 0.012)
            sub = b_pts[m] if m.sum() > 8 else np.array([[lx, 0.015, z_v]])
            cx_l = float(0.5 * (sub[:, 0].min() + sub[:, 0].max()))
            cy_l = float(0.5 * (sub[:, 1].min() + sub[:, 1].max()))
            rx_l = min(0.052, float(0.5 * (sub[:, 0].max() - sub[:, 0].min())) + 0.0105)
            ry_l = min(0.054, float(0.5 * (sub[:, 1].max() - sub[:, 1].min())) + 0.0105)
            st_rings.append([(cx_l + rx_l * math.cos(k/n_s*2*math.pi), cy_l + ry_l * math.sin(k/n_s*2*math.pi), z_v) for k in range(n_s)])
        sock_parts.append(make_loft_obj(f"SockStripe_{sgn}_{st_idx}", st_rings, mat_pink_rib, closed_u=True, solidify=0.0028))

    # Real 3D Brown Leather Mary-Jane Instep Strap + Gleaming Golden Side Buckle on Each Shoe!
    # Measure shoe instep region (z in [0.022, 0.068])
    sm_m = (b_pts[:, 2] > 0.015) & (b_pts[:, 2] < 0.075) & ((b_pts[:, 0] * sgn) > 0.010)
    if sm_m.sum() > 10:
        sh_sub = b_pts[sm_m]
        sh_cx = float(0.5 * (sh_sub[:, 0].min() + sh_sub[:, 0].max()))
        sh_rx = float(0.5 * (sh_sub[:, 0].max() - sh_sub[:, 0].min())) + 0.003
        sh_y  = float(np.percentile(sh_sub[:, 1], 42))
        sh_z  = 0.044
        strap_rings = []
        for dy_s in (-0.0075, 0.0075):
            row = []
            for k in range(13):
                ang = math.radians(-10 + 200 * (k / 12.0))  # arch over top of instep!
                px = sh_cx + sh_rx * math.cos(ang)
                pz = sh_z + 0.024 * math.sin(ang)
                row.append((px, sh_y + dy_s, pz))
            strap_rings.append(row)
        sock_parts.append(make_loft_obj(f"MJStrap_{sgn}", strap_rings, mat_caramel, closed_u=False, solidify=0.0038))
        # Cute 3D golden square buckle on outer side of Mary-Jane strap!
        bm_bk = bmesh.new()
        bmesh.ops.create_cube(bm_bk, size=1.0)
        for v in bm_bk.verts:
            v.co = Vector((sh_cx + sgn * (sh_rx + 0.003) + v.co.x * 0.005, sh_y + v.co.y * 0.014, sh_z + 0.008 + v.co.z * 0.014))
        me_bk = bpy.data.meshes.new(f"MJBuckle_{sgn}_M")
        bm_bk.to_mesh(me_bk); bm_bk.free()
        me_bk.materials.append(mat_gold)
        ob_bk = bpy.data.objects.new(f"MJBuckle_{sgn}", me_bk)
        bpy.context.scene.collection.objects.link(ob_bk)
        sock_parts.append(ob_bk)

bpy.ops.object.select_all(action="DESELECT")
for sp_o in sock_parts:
    if not sp_o.data.uv_layers: sp_o.data.uv_layers.new(name="UVMap")
    else: sp_o.data.uv_layers[0].name = "UVMap"
    sp_o.select_set(True)
bpy.context.view_layer.objects.active = sock_parts[0]
bpy.ops.object.join()
socks_obj = bpy.context.active_object
socks_obj.name = "Mochi_Socks"

# Transfer clean studio skinning weights from Body onto ALL 5 new 3D layered garments!
for g_obj, sm_it in ((shirt_obj, 3), (collar_obj, 4), (bow_obj, 2), (cardigan_obj, 6), (skirt_obj, 6), (socks_obj, 3)):
    transfer_body_weights(g_obj, smooth_iters=sm_it)

# ------------------------------------------------------------------
# 8. Configure VRM 1.0 Meta, 17+ Expressions (on Pixiv's 58 Studio Blendshapes!) & SpringBones!
# ------------------------------------------------------------------
ext = arm_obj.data.vrm_addon_extension
ext.spec_version = ext.SPEC_VERSION_VRM1.identifier if hasattr(ext.SPEC_VERSION_VRM1, "identifier") else ext.SPEC_VERSION_VRM1

meta = ext.vrm1.meta
meta.vrm_name = "Mochi"
meta.version = "3.0.0-genshin"
meta.authors.clear()
a = meta.authors.add(); a.value = "Omni Mate (Base: pixiv Inc. VRM1 Sample)"
meta.commercial_usage = "corporation"
meta.avatar_permission = "everyone"
meta.credit_notation = "unnecessary"
meta.modification = "allowModification"
meta.allow_redistribution = True
meta.allow_excessively_sexual_usage = False
meta.allow_excessively_violent_usage = False
meta.allow_antisocial_or_hate_usage = False

# Map ALL 17+ VRM 1.0 Expressions cleanly onto Face's 58 real 3D studio blendshapes!
exprs = ext.vrm1.expressions
def bind_preset(attr, pairs):
    p = getattr(exprs.preset, attr)
    p.morph_target_binds.clear()
    for sk_name, w in pairs:
        if sk_name in face_obj.data.shape_keys.key_blocks:
            b = p.morph_target_binds.add()
            b.node.mesh_object_name = face_obj.name
            b.index = sk_name
            b.weight = w

bind_preset("aa",          [("Face_Blendshape.Fcl_MTH_A", 1.0)])
bind_preset("ih",          [("Face_Blendshape.Fcl_MTH_I", 1.0)])
bind_preset("ou",          [("Face_Blendshape.Fcl_MTH_U", 1.0)])
bind_preset("ee",          [("Face_Blendshape.Fcl_MTH_E", 1.0)])
bind_preset("oh",          [("Face_Blendshape.Fcl_MTH_O", 1.0)])
bind_preset("blink",       [("Face_Blendshape.Fcl_EYE_Close", 1.0)])
bind_preset("blink_left",  [("Face_Blendshape.Fcl_EYE_Close_L", 1.0)])
bind_preset("blink_right", [("Face_Blendshape.Fcl_EYE_Close_R", 1.0)])
bind_preset("happy",       [("Face_Blendshape.Fcl_EYE_Joy", 1.0), ("Face_Blendshape.Fcl_MTH_Joy", 0.9), ("Face_Blendshape.Fcl_BRW_Joy", 0.8)])
bind_preset("angry",       [("Face_Blendshape.Fcl_ALL_Angry", 1.0)])
bind_preset("sad",         [("Face_Blendshape.Fcl_ALL_Sorrow", 1.0)])
bind_preset("relaxed",     [("Face_Blendshape.Fcl_EYE_Close", 1.0), ("Face_Blendshape.Fcl_MTH_Fun", 0.7)])
bind_preset("surprised",   [("Face_Blendshape.Fcl_ALL_Surprised", 1.0)])

exprs.custom.clear()
for cname, pairs in (
    ("shy",    [("Face_Blendshape.Fcl_BRW_Sorrow", 0.65), ("Face_Blendshape.Fcl_MTH_Small", 0.6)]),
    ("pout",   [("Face_Blendshape.Fcl_BRW_Angry", 0.65), ("Face_Blendshape.Fcl_MTH_U", 0.45), ("Face_Blendshape.Fcl_MTH_Small", 0.8)]),
    ("sleepy", [("Face_Blendshape.Fcl_EYE_Close", 0.58), ("Face_Blendshape.Fcl_MTH_O", 0.55)]),
    ("proud",  [("Face_Blendshape.Fcl_BRW_Fun", 0.8), ("Face_Blendshape.Fcl_MTH_Fun", 1.0), ("Face_Blendshape.Fcl_EYE_Fun", 0.5)]),
):
    c = exprs.custom.add()
    c.custom_name = cname
    for sk_name, w in pairs:
        if sk_name in face_obj.data.shape_keys.key_blocks:
            b = c.morph_target_binds.add()
            b.node.mesh_object_name = face_obj.name
            b.index = sk_name
            b.weight = w

# Clean SpringBone chains for Mochi's Ahoge & Twin Buns (clear broken deleted J_Sec_Hair refs!)
sb = ext.spring_bone1
sb.springs.clear()
for s_name, j_bones, stiff, drag, grav, rad in (
    ("Ahoge", ["J_Mochi_Ahoge_1", "J_Mochi_Ahoge_2"], 1.35, 0.35, 0.05, 0.015),
    ("Bun_L", ["J_Mochi_BunL_1",  "J_Mochi_BunL_2"],  1.15, 0.45, 0.06, 0.040),
    ("Bun_R", ["J_Mochi_BunR_1",  "J_Mochi_BunR_2"],  1.15, 0.45, 0.06, 0.040),
):
    sp = sb.springs.add()
    sp.vrm_name = s_name
    for jb in j_bones:
        j = sp.joints.add()
        j.node.bone_name = jb
        j.stiffness = stiff
        j.drag_force = drag
        j.gravity_power = grav
        j.hit_radius = rad

# ------------------------------------------------------------------
# 9. TRUE Genshin Impact 3D Directional Cel-Lighting & Studio Camera!
# ------------------------------------------------------------------
scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE"
scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"
scene.view_settings.exposure = 0.0
scene.render.film_transparent = False

world = bpy.data.worlds.get("World") or bpy.data.worlds.new("World")
scene.world = world
world.use_nodes = True
wn = world.node_tree.nodes
wl = world.node_tree.links
wn.clear()
w_out = wn.new("ShaderNodeOutputWorld")
w_lp  = wn.new("ShaderNodeLightPath")
w_cam = wn.new("ShaderNodeBackground")
w_cam.inputs[0].default_value = (0.86, 0.85, 0.89, 1.0)  # clean Genshin-style soft sky-studio backdrop!
w_cam.inputs[1].default_value = 0.90
w_gi = wn.new("ShaderNodeBackground")
w_gi.inputs[0].default_value = (0.96, 0.93, 0.98, 1.0)   # crisp Genshin sky ambient -> rich 3D volume!
w_gi.inputs[1].default_value = 0.24
w_mix = wn.new("ShaderNodeMixShader")
wl.new(w_lp.outputs["Is Camera Ray"], w_mix.inputs["Fac"])
wl.new(w_gi.outputs["Background"],  w_mix.inputs[1])
wl.new(w_cam.outputs["Background"], w_mix.inputs[2])
wl.new(w_mix.outputs["Shader"], w_out.inputs["Surface"])

# Crisp directional SUN key light (casts soft Genshin bangs-on-forehead & collar shadows!)
sun_d = bpy.data.lights.new("Sun_Genshin_Key", type="SUN")
sun_d.energy = 2.15
sun_d.color = (1.0, 0.985, 0.965)
sun_d.angle = math.radians(12.0)
sun_d.use_shadow = True
sun_o = bpy.data.objects.new("Sun_Genshin_Key", sun_d)
sun_o.location = Vector((1.8, -2.2, 2.4))
sun_o.rotation_euler = (Vector((0.0, 0.0, 0.65)) - sun_o.location).to_track_quat("-Z", "Y").to_euler()
scene.collection.objects.link(sun_o)

# Subtle cool-sky fill on shadow side
fill_d = bpy.data.lights.new("Fill_Genshin_Sky", type="SUN")
fill_d.energy = 0.38
fill_d.color = (0.88, 0.92, 1.0)
fill_d.use_shadow = False
fill_o = bpy.data.objects.new("Fill_Genshin_Sky", fill_d)
fill_o.location = Vector((-2.2, -1.0, 0.8))
fill_o.rotation_euler = (Vector((0.0, 0.0, 0.65)) - fill_o.location).to_track_quat("-Z", "Y").to_euler()
scene.collection.objects.link(fill_o)

# Camera
cam_d = bpy.data.cameras.new("Cam")
cam_d.lens = 58.0
cam_o = bpy.data.objects.new("Cam", cam_d)
scene.collection.objects.link(cam_o)
scene.camera = cam_o
cam_o.location = Vector((0.0, -2.55, 0.68))
cam_o.rotation_euler = (Vector((0.0, 0.0, 0.64)) - cam_o.location).to_track_quat("-Z", "Y").to_euler()

for area in bpy.context.screen.areas:
    if area.type == "VIEW_3D":
        for sp in area.spaces:
            if sp.type == "VIEW_3D":
                sp.shading.type = "MATERIAL"

# Save .blend and export VRM 1.0!
bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
print(f"[Genshin] Saved blend: {BLEND_PATH}")

export_objs = [arm_obj, body_obj, face_obj, hair_obj, clips_obj, shirt_obj, collar_obj, bow_obj, cardigan_obj, skirt_obj, socks_obj]
bpy.ops.object.select_all(action="DESELECT")
for o in export_objs:
    o.select_set(True)
bpy.context.view_layer.objects.active = arm_obj

res = bpy.ops.export_scene.vrm(
    filepath=VRM_PATH,
    use_addon_preferences=False,
    export_invisibles=False,
    export_only_selections=True,
    export_try_sparse_sk=True,
    armature_object_name=arm_obj.name,
    ignore_warning=True,
)
vrm_sz = os.path.getsize(VRM_PATH) if os.path.exists(VRM_PATH) else 0
tot_tris = sum(len(o.data.polygons) for o in export_objs if o.type == "MESH")
print(f"[Genshin] VRM 1.0 exported: res={res}, tris={tot_tris}, size={vrm_sz/1048576:.2f} MB -> {VRM_PATH}")
bpy.ops.object.select_all(action="DESELECT")
"""

s = socket.create_connection(("127.0.0.1", 9876), timeout=240)
s.sendall(json.dumps({"type": "execute_code", "params": {"code": BLENDER_CODE}}).encode("utf-8"))
s.settimeout(240)
chunks = []
while True:
    d = s.recv(65536)
    if not d: break
    chunks.append(d)
    try:
        print(json.dumps(json.loads(b"".join(chunks).decode("utf-8")), indent=2, ensure_ascii=False))
        break
    except json.JSONDecodeError:
        continue
s.close()
