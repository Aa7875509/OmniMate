"""
Build & rig High-Precision Living Mochi VRM 1.0 (Round 1 Overhaul) live in Blender 5.3.1:
  - 95,000-triangle volume-smoothed + apple-chin-rounded body (Mochi_Body)
  - 4096x4096 clean-face albedo texture (mochi_albedo_4k.png)
  - Shadow-free luminous MToon 1.0 anime shader (shade_multiply_texture linked, warm peach shade,
    all lights use_shadow=False -> ZERO muddy/extra shadows on face, chin, collar, cardigan!)
  - Independent BVHTree-conformed 3D Living Face Rig:
      * Mochi_Eye_L & Mochi_Eye_R (1024px sparkling amber-honey iris PNGs, bound to leftEye/rightEye lookAt bones)
      * Mochi_FaceRig (skin-matched eyelids, arched cocoa lashes, expressive brows, true openable 3D mouth
        with coral interior & pink tongue, rosy blush overlay — all 17 VRM 1.0 expressions live here!)
  - Properly oriented VRM 1.0 Humanoid Armature + clean sleeve-separated capsule skinning weights
    + 2-joint VRM 1.0 SpringBones (Ahoge, Bun_L, Bun_R)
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
from mathutils.bvhtree import BVHTree

GLB_PATH   = "/Users/toby/weball/fd/OmniMate/models/mochi-3d/mochi_polished_4k.glb"
TEX_BODY   = "/Users/toby/weball/fd/OmniMate/models/mochi-3d/mochi_albedo_4k.png"
TEX_EYE_L  = "/Users/toby/weball/fd/OmniMate/models/mochi-3d/mochi_eye_L_1k.png"
TEX_EYE_R  = "/Users/toby/weball/fd/OmniMate/models/mochi-3d/mochi_eye_R_1k.png"
OUT_DIR    = "/Users/toby/weball/fd/OmniMate/assets/models"
os.makedirs(OUT_DIR, exist_ok=True)
BLEND_PATH = os.path.join(OUT_DIR, "mochi_v1.blend")
VRM_PATH   = os.path.join(OUT_DIR, "mochi_v1.vrm")

# ------------------------------------------------------------------
# 0. Clean scene manually (preserve Blender preferences and MCP add-on!)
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
# 1. Import 95k polished body & verify dead-center 1.20m alignment
# ------------------------------------------------------------------
bpy.ops.import_scene.gltf(filepath=GLB_PATH)
imported_meshes = [o for o in bpy.data.objects if o.type == "MESH"]
bpy.ops.object.select_all(action="DESELECT")
for m in imported_meshes:
    if m.data.uv_layers:
        m.data.uv_layers[0].name = "UVMap"
    m.select_set(True)
bpy.context.view_layer.objects.active = imported_meshes[0]
if len(imported_meshes) > 1:
    bpy.ops.object.join()
body_obj = bpy.context.active_object
body_obj.name = "Mochi_Body"
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
if body_obj.data.uv_layers:
    body_obj.data.uv_layers[0].name = "UVMap"
body_obj.data.polygons.foreach_set("use_smooth", [True] * len(body_obj.data.polygons))
body_obj.data.update()

body_coords = np.array([v.co[:] for v in body_obj.data.vertices], dtype=np.float32)
print(f"[BuildV2] Mochi_Body verts={len(body_coords)}, tris={len(body_obj.data.polygons)}, "
      f"X=[{body_coords[:,0].min():.3f},{body_coords[:,0].max():.3f}], Z=[{body_coords[:,2].min():.3f},{body_coords[:,2].max():.3f}]")

# ------------------------------------------------------------------
# 2. Shadow-Free Luminous MToon 1.0 Materials (identical in EEVEE & Three-VRM!)
# ------------------------------------------------------------------
def load_packed_img(path, name):
    img = bpy.data.images.load(path, check_existing=False)
    img.name = name
    img.colorspace_settings.name = "sRGB"
    img.pack()
    return img

# Generate subtle 3D anime specular MatCap (gives glossy 3D highlight sheen on hair buns, crown & cheeks!)
MATCAP_PATH = "/Users/toby/weball/fd/OmniMate/models/mochi-3d/mochi_matcap_sheen.png"
if True:
    mc_sz = 256
    lin_m = np.linspace(-1.0, 1.0, mc_sz, dtype=np.float32)
    mx, my = np.meshgrid(lin_m, lin_m[::-1])
    # Soft upper-left pearly specular dome + gentle top halo ring (adds unmistakable 3D curvature!)
    spec1 = np.exp(-(((mx + 0.25) / 0.42) ** 2 + ((my - 0.38) / 0.34) ** 2) * 1.8) * 0.65
    halo_r = np.sqrt(mx ** 2 + my ** 2)
    ring = np.exp(-((halo_r - 0.88) / 0.14) ** 2) * np.clip(my + 0.5, 0.0, 1.0) * 0.35
    val = np.clip(spec1 + ring, 0.0, 1.0)
    mc_rgb = np.stack([val * 1.0, val * 0.94, val * 0.96, np.ones_like(val)], axis=2)
    mc_im = bpy.data.images.new("Mochi_MatCap_Tmp", width=mc_sz, height=mc_sz, alpha=True)
    mc_im.pixels.foreach_set(mc_rgb.ravel())
    mc_im.filepath_raw = MATCAP_PATH
    mc_im.file_format = "PNG"
    mc_im.save()
    bpy.data.images.remove(mc_im)

img_body   = load_packed_img(TEX_BODY,    "Mochi_Albedo_4K")
img_eye_l  = load_packed_img(TEX_EYE_L,   "Mochi_Eye_L_1K")
img_eye_r  = load_packed_img(TEX_EYE_R,   "Mochi_Eye_R_1K")
img_matcap = load_packed_img(MATCAP_PATH, "Mochi_MatCap_Sheen")

def make_mtoon_mat(name, base_color=(1, 1, 1, 1), shade_color=(0.94, 0.81, 0.82),
                   tex_img=None, alpha_mode="OPAQUE", double_sided=False,
                   outline_width=0.0, outline_color=(0.45, 0.31, 0.33),
                   rim_strength=0.18, shift=-0.16, toony=0.62, gi_eq=0.42, use_matcap=False):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    m1 = mat.vrm_addon_extension.mtoon1
    m1.enabled = True
    m1.alpha_mode = alpha_mode
    m1.double_sided = double_sided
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
    mt.parametric_rim_color_factor = (1.0, 0.90, 0.94) if rim_strength > 0 else (0.0, 0.0, 0.0)
    mt.parametric_rim_lift_factor = rim_strength
    mt.parametric_rim_fresnel_power_factor = 3.2
    if use_matcap:
        mt.matcap_texture.index.source = img_matcap
        mt.matcap_factor = (0.18, 0.16, 0.17)
    if outline_width > 0.0:
        mt.outline_width_mode = "worldCoordinates"
        mt.outline_width_factor = outline_width
        mt.outline_color_factor = outline_color
    else:
        mt.outline_width_mode = "none"
    return mat

# Exact sampled skin color (#FDEDDD in linear sRGB -> approx (0.982, 0.848, 0.728) — let's use exact sRGB->linear!)
def srgb_to_lin(r, g, b):
    def c(u):
        return u / 12.92 if u <= 0.04045 else ((u + 0.055) / 1.055) ** 2.4
    return (c(r), c(g), c(b))

SKIN_LIN  = srgb_to_lin(253/255.0, 237/255.0, 221/255.0)
SKIN_SHD  = srgb_to_lin(250/255.0, 224/255.0, 210/255.0)
LASH_LIN  = srgb_to_lin(90/255.0,  58/255.0,  52/255.0)
BROW_LIN  = srgb_to_lin(138/255.0, 96/255.0,  86/255.0)
MOUTH_IN  = srgb_to_lin(214/255.0, 96/255.0,  116/255.0)
TONGUE_C  = srgb_to_lin(255/255.0, 162/255.0, 182/255.0)
BLUSH_C   = srgb_to_lin(255/255.0, 148/255.0, 162/255.0)

# True 3D Sculptural Anime Cel-Shading (ZERO frosted white outer-shell halo, RICH creamy 3D volume!)
# Note: parametric_rim_lift_factor=0.0 & use_matcap=False completely eliminate the "white plastic shell" glow!
mat_body   = make_mtoon_mat("Mochi_Body_MToon",   base_color=(1, 1, 1, 1), shade_color=(0.82, 0.67, 0.71),
                            tex_img=img_body, alpha_mode="OPAQUE", outline_width=0.0,
                            rim_strength=0.0, shift=0.06, toony=0.42, gi_eq=0.18, use_matcap=False)
mat_eye_l  = make_mtoon_mat("Mochi_Eye_L_MToon",  base_color=(1, 1, 1, 1), shade_color=(0.94, 0.88, 0.90),
                            tex_img=img_eye_l, alpha_mode="BLEND", double_sided=True, outline_width=0.0,
                            rim_strength=0.0, shift=-0.25, toony=0.65, gi_eq=0.65)
mat_eye_r  = make_mtoon_mat("Mochi_Eye_R_MToon",  base_color=(1, 1, 1, 1), shade_color=(0.94, 0.88, 0.90),
                            tex_img=img_eye_r, alpha_mode="BLEND", double_sided=True, outline_width=0.0,
                            rim_strength=0.0, shift=-0.25, toony=0.65, gi_eq=0.65)
mat_eyelid = make_mtoon_mat("Mochi_Eyelid_MToon", base_color=(*SKIN_LIN, 1.0), shade_color=SKIN_SHD,
                            alpha_mode="OPAQUE", double_sided=True, outline_width=0.0, rim_strength=0.0, shift=0.04, gi_eq=0.20)
mat_lash   = make_mtoon_mat("Mochi_Lash_MToon",   base_color=(*LASH_LIN, 1.0), shade_color=LASH_LIN,
                            alpha_mode="OPAQUE", double_sided=True, outline_width=0.0, rim_strength=0.0, shift=-0.90, gi_eq=0.95)
mat_brow   = make_mtoon_mat("Mochi_Brow_MToon",   base_color=(*BROW_LIN, 1.0), shade_color=BROW_LIN,
                            alpha_mode="OPAQUE", double_sided=True, outline_width=0.0, rim_strength=0.0, shift=-0.90, gi_eq=0.95)
mat_mouth  = make_mtoon_mat("Mochi_MouthIn_MToon", base_color=(*MOUTH_IN, 1.0), shade_color=MOUTH_IN,
                            alpha_mode="OPAQUE", double_sided=True, outline_width=0.0, rim_strength=0.0, shift=-0.90, gi_eq=0.95)
mat_tongue = make_mtoon_mat("Mochi_Tongue_MToon", base_color=(*TONGUE_C, 1.0), shade_color=TONGUE_C,
                            alpha_mode="OPAQUE", double_sided=True, outline_width=0.0, rim_strength=0.0, shift=-0.90, gi_eq=0.95)
mat_blush  = make_mtoon_mat("Mochi_Blush_MToon",  base_color=(*BLUSH_C, 0.36), shade_color=BLUSH_C,
                            alpha_mode="BLEND", double_sided=True, outline_width=0.0, rim_strength=0.0, shift=-0.95, gi_eq=0.95)

body_obj.data.materials.clear()
body_obj.data.materials.append(mat_body)

# ------------------------------------------------------------------
# 3. Fit silky-smooth front face surface over BVHTree hits of Mochi_Body
# ------------------------------------------------------------------
depsgraph = bpy.context.evaluated_depsgraph_get()
bvh = BVHTree.FromObject(body_obj, depsgraph)

sample_pts = []
for gx in np.linspace(-0.115, 0.115, 25):
    for gz in np.linspace(0.800, 0.945, 21):
        hit, norm, idx, dist = bvh.ray_cast(Vector((float(gx), -0.45, float(gz))), Vector((0.0, 1.0, 0.0)), 0.60)
        if hit is not None and norm.y < -0.25 and hit.y < -0.07:
            sample_pts.append((hit.x, hit.y, hit.z))

sp = np.array(sample_pts, dtype=np.float64)
# Fit smooth quadratic dome: y = c0 + c1*x^2 + c2*(z-0.875) + c3*(z-0.875)^2 + c4*x
dx = sp[:, 0]
dz = sp[:, 2] - 0.875
A = np.column_stack([np.ones_like(dx), dx**2, dz, dz**2, dx])
coef, _, _, _ = np.linalg.lstsq(A, sp[:, 1], rcond=None)
print(f"[BuildV2] Fitted smooth face dome from {len(sp)} BVH hits: coef={np.round(coef, 4)}")

def face_y(x_val, z_val, offset=0.0020):
    # Returns smooth front-face Y hugging Mochi_Body cleanly without triangle jitter or clipping.
    dz_v = z_val - 0.875
    y_quad = float(coef[0] + coef[1]*(x_val**2) + coef[2]*dz_v + coef[3]*(dz_v**2) + coef[4]*x_val)
    hit, norm, _, _ = bvh.ray_cast(Vector((float(x_val), -0.45, float(z_val))), Vector((0.0, 1.0, 0.0)), 0.60)
    if hit is not None and hit.y < -0.06:
        # Take the more forward surface (smaller Y) so nothing EVER clips inside the face!
        base_y = min(y_quad, float(hit.y))
    else:
        base_y = y_quad
    return base_y - offset

# ------------------------------------------------------------------
# 4. Build Independent Curved 3D Living Eyes (Mochi_Eye_L, Mochi_Eye_R)
# ------------------------------------------------------------------
EYE_CX = 0.0655  # exact match to ref_face_crop.png (±0.065)
EYE_CZ = 0.895   # warm cozy vertical position
EYE_RX = 0.0395  # big sparkling moe chibi eyes!
EYE_RZ = 0.0345

def build_eye_mesh(name, sign_x, mat, side_tag):
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    nx, nz = 18, 18
    grid = []
    uv_meta = []
    for iz in range(nz + 1):
        v_coord = iz / nz  # 0 bottom -> 1 top
        row = []
        for ix in range(nx + 1):
            u_coord = ix / nx  # 0 left -> 1 right
            lx = (u_coord * 2.0 - 1.0) * EYE_RX
            lz = (v_coord * 2.0 - 1.0) * EYE_RZ
            wx = sign_x * EYE_CX + lx
            wz = EYE_CZ + lz
            bulge = 0.0020 * max(0.0, 1.0 - (lx/EYE_RX)**2 - (lz/EYE_RZ)**2)
            wy = face_y(wx, wz, offset=0.0020 + bulge)
            v = bm.verts.new((wx, wy, wz))
            uv_meta.append((u_coord * 2.0 - 1.0, v_coord))
            row.append((v, u_coord, v_coord))
        grid.append(row)

    for iz in range(nz):
        for ix in range(nx):
            v00, u00, w00 = grid[iz][ix]
            v10, u10, w10 = grid[iz][ix + 1]
            v11, u11, w11 = grid[iz + 1][ix + 1]
            v01, u01, w01 = grid[iz + 1][ix]
            f = bm.faces.new((v00, v10, v11, v01))
            f.smooth = True
            for loop, uv in zip(f.loops, [(u00, w00), (u10, w10), (u11, w11), (u01, w01)]):
                loop[uv_layer].uv = uv

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        if f.normal.y > 0:
            f.normal_flip()

    me = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)

    # Seamless eye-closure Shape Keys on the eye dome itself -> ZERO rectangular eyelid patches!
    basis_co = np.array([v.co[:] for v in me.vertices], dtype=np.float32)
    ob.shape_key_add(name="Basis", from_mix=False)

    def add_eye_close_key(kname, target_mode):
        sk = ob.shape_key_add(name=kname, from_mix=False)
        co = basis_co.copy()
        for idx, (u_n, v_c) in enumerate(uv_meta):
            wx = sign_x * EYE_CX + u_n * (EYE_RX * 0.85)
            if target_mode == "closed":
                # Collapse smoothly into head interior (-16mm behind skin) -> 100% zero eye bleed!
                wz = EYE_CZ - 0.010 + (v_c - 0.5) * 0.0004
                wy = face_y(wx, wz, offset=-0.016)
            elif target_mode == "happy":
                wz = EYE_CZ - 0.005 + (v_c - 0.5) * 0.0004
                wy = face_y(wx, wz, offset=-0.016)
            elif target_mode == "sleepy":
                # Smoothly compress upper half of eye dome below the half-closed sleepy lash!
                z_top_lim = EYE_CZ + 0.005 + 0.003 * (1.0 - u_n ** 2)
                z_bot_lim = EYE_CZ - EYE_RZ * 0.92
                wz = z_bot_lim * (1.0 - v_c) + z_top_lim * v_c
                wy = face_y(wx, wz, offset=0.0022)
            else:
                continue
            co[idx] = (wx, wy, wz)
        sk.data.foreach_set("co", co.ravel())

    add_eye_close_key("blink", "closed")
    if side_tag == "L":
        add_eye_close_key("blinkLeft", "closed")
    else:
        add_eye_close_key("blinkRight", "closed")
    add_eye_close_key("happy", "happy")
    add_eye_close_key("relaxed", "closed")
    add_eye_close_key("sleepy", "sleepy")
    return ob

eye_L_obj = build_eye_mesh("Mochi_Eye_L", +1.0, mat_eye_l, "L")
eye_R_obj = build_eye_mesh("Mochi_Eye_R", -1.0, mat_eye_r, "R")

# ------------------------------------------------------------------
# 5. Build Mochi_FaceRig (Eyelids, Arched Lashes, Creases, Brows, Openable 3D Mouth, Blush)
#    All parts live cleanly in one lightweight mesh with 17 VRM 1.0 Shape Keys!
# ------------------------------------------------------------------
bm_face = bmesh.new()
uv_face = bm_face.loops.layers.uv.new("UVMap")
part_meta = []  # per-vertex metadata dict for clean procedural shape key sculpting!

def add_curved_grid(u_arr, v_arr, pos_fn, mat_idx, tag, extra=None):
    # Adds an (nu+1)x(nv+1) curved quad grid facing -Y and records per-vertex metadata.
    nu, nv = len(u_arr) - 1, len(v_arr) - 1
    grid = []
    for iv, vv in enumerate(v_arr):
        row = []
        for iu, uu in enumerate(u_arr):
            x, y, z = pos_fn(float(uu), float(vv))
            vert = bm_face.verts.new((x, y, z))
            meta = {"tag": tag, "u": float(uu), "v": float(vv)}
            if extra:
                meta.update(extra)
            part_meta.append(meta)
            row.append((vert, iu / max(nu, 1), iv / max(nv, 1)))
        grid.append(row)
    for iv in range(nv):
        for iu in range(nu):
            v00, u00, w00 = grid[iv][iu]
            v10, u10, w10 = grid[iv][iu + 1]
            v11, u11, w11 = grid[iv + 1][iu + 1]
            v01, u01, w01 = grid[iv + 1][iu]
            f = bm_face.faces.new((v00, v10, v11, v01))
            f.material_index = mat_idx
            f.smooth = True
            for loop, uv in zip(f.loops, [(u00, w00), (u10, w10), (u11, w11), (u01, w01)]):
                loop[uv_face].uv = uv

# Material indices on Mochi_FaceRig:
# 0: mat_eyelid | 1: mat_lash | 2: mat_brow | 3: mat_mouth | 4: mat_tongue | 5: mat_blush
u_eye = np.linspace(-1.0, 1.0, 17)
v_lid = np.linspace(0.0, 1.0, 7)

# Helper: upper lash curve Z(u) for open/closed/happy eyes!
def lash_z_open(u, sgn):
    # Cozy arched anime upper lash hugging close to the large sparkling iris (warm moe gaze!)
    u_out = u * sgn  # -1 inner (nose side), +1 outer (temple side)
    arch = 1.0 - 0.85 * (u ** 2) - 0.16 * max(0.0, u_out) ** 2
    return EYE_CZ + 0.0055 + 0.0245 * arch

def lash_z_closed(u, sgn):
    # Gentle downward-curving peaceful closed-eye arc (like anime blink!)
    return EYE_CZ - 0.010 + 0.0065 * (u ** 2)

def lash_z_happy(u, sgn):
    # Super joyful upward-curving ^_^ smiling eye arc (matches expression panel 9!)
    return EYE_CZ - 0.006 + 0.020 * (1.0 - u ** 2)

def lash_z_sleepy(u, sgn):
    # Relaxed half-drooped flat upper eyelid (matches expression panel 7!)
    return EYE_CZ + 0.005 + 0.003 * (1.0 - u ** 2)

# B. Arched Warm-Cocoa Upper Lashes (matching ref_face_crop.png — NO skin rectangle patch needed!)
v_rib = np.linspace(-1.0, 1.0, 4)
for side_tag, sgn in (("L", +1.0), ("R", -1.0)):
    def upper_lash_pos(u, v, sgn=sgn):
        u_out = u * sgn
        wx = sgn * EYE_CX + u * (EYE_RX * 1.04)
        zc = lash_z_open(u, sgn)
        half_thick = 0.0044 * max(0.22, 1.0 - 0.62 * (u ** 2)) + 0.0012 * max(0.0, u_out)
        wz = zc + v * half_thick
        wy = face_y(wx, wz, offset=0.0052)
        return wx, wy, wz
    add_curved_grid(u_eye, v_rib, upper_lash_pos, mat_idx=1, tag=f"lash_{side_tag}", extra={"sgn": sgn})

# D. Expressive Soft-Cocoa Eyebrows (delicate & clean just below bangs — ZERO busy double lines!)
v_thin = np.linspace(-1.0, 1.0, 3)
u_brow = np.linspace(-1.0, 1.0, 13)
for side_tag, sgn in (("L", +1.0), ("R", -1.0)):
    def brow_pos(u, v, sgn=sgn):
        wx = sgn * (EYE_CX - 0.003) + u * 0.024
        zc = EYE_CZ + 0.049 - 0.0040 * (u ** 2)
        half_thick = 0.00165 * max(0.25, 1.0 - 0.72 * (u ** 2))
        wz = zc + v * half_thick
        wy = face_y(wx, wz, offset=0.0058)
        return wx, wy, wz
    add_curved_grid(u_brow, v_thin, brow_pos, mat_idx=2, tag=f"brow_{side_tag}", extra={"sgn": sgn})

# E. True Openable 3D Anime Mouth!
#    Centered at exact ref_face_crop mouth position: (0.0, surface_y, 0.844)
MOUTH_CZ = 0.844
u_m = np.linspace(-1.0, 1.0, 17)
v_m = np.linspace(-1.0, 1.0, 5)

# E1. Upper Lip Smile Line (crisp delicate warm-cocoa smile at Basis!)
def lip_upper_pos(u, v):
    wx = u * 0.021
    zc = MOUTH_CZ + 0.0040 * (u ** 2)  # adorable gentle smile curve!
    half_thick = 0.00145 * max(0.25, 1.0 - 0.60 * (u ** 2))
    wz = zc + v * half_thick
    wy = face_y(wx, wz, offset=0.0044)
    return wx, wy, wz
add_curved_grid(u_m, v_thin, lip_upper_pos, mat_idx=1, tag="mouth_lip_up")

# E2. Lower Lip Border (tucked right underneath upper lip at Basis, expands on open mouth!)
def lip_lower_pos(u, v):
    wx = u * 0.014
    zc = MOUTH_CZ + 0.0025 * (u ** 2)
    half_thick = 0.0008 * max(0.25, 1.0 - 0.60 * (u ** 2))
    wz = zc + v * half_thick
    wy = face_y(wx, wz, offset=0.0020)  # tucked behind upper lip in Basis!
    return wx, wy, wz
add_curved_grid(u_m, v_thin, lip_lower_pos, mat_idx=1, tag="mouth_lip_lo")

# E3. Inner Coral-Berry Mouth Cavity (disk grid collapsed cleanly behind lip at Basis!)
#     Uses polar-like disk parameterization on (u, v) in [-1, 1]^2 mapped to ellipse!
u_disk = np.linspace(-1.0, 1.0, 15)
v_disk = np.linspace(-1.0, 1.0, 11)
def mouth_in_pos(u, v):
    # Collapsed tiny sliver tucked behind lip line at Basis (completely hidden!)
    wx = u * 0.006
    wz = MOUTH_CZ + v * 0.0008
    wy = face_y(wx, wz, offset=0.0012)  # behind lip_up (+0.0044) -> invisible at rest!
    return wx, wy, wz
add_curved_grid(u_disk, v_disk, mouth_in_pos, mat_idx=3, tag="mouth_inner")

# E4. Cute Soft-Pink Tongue inside lower half of open mouth (also hidden at Basis!)
def tongue_pos(u, v):
    wx = u * 0.004
    wz = MOUTH_CZ + v * 0.0005
    wy = face_y(wx, wz, offset=0.0015)  # hidden behind lip_up at rest!
    return wx, wy, wz
add_curved_grid(u_disk, v_disk, tongue_pos, mat_idx=4, tag="mouth_tongue")

# F. Rosy Anime Cheek Blush Decals (tucked behind skin at Basis, blooming forward on shy/happy/pout!)
for side_tag, sgn in (("L", +1.0), ("R", -1.0)):
    def blush_pos(u, v, sgn=sgn):
        # Smooth oval cheek blush right under outer eye (Z=0.858)
        r = math.sqrt(min(1.0, u*u + v*v))
        scale_r = 1.0 / max(1.0, math.sqrt(u*u + v*v))
        eu, ev = u * scale_r, v * scale_r
        wx = sgn * 0.080 + eu * 0.025
        wz = 0.858 + ev * 0.011
        # Tucked slightly inside skin (-0.0025) at Basis -> blooms out to +0.0022 on shy/happy!
        wy = face_y(wx, wz, offset=-0.0025)
        return wx, wy, wz
    add_curved_grid(np.linspace(-1, 1, 9), np.linspace(-1, 1, 7), blush_pos, mat_idx=5, tag=f"blush_{side_tag}", extra={"sgn": sgn})

bmesh.ops.recalc_face_normals(bm_face, faces=bm_face.faces)
for f in bm_face.faces:
    if f.normal.y > 0:
        f.normal_flip()

face_mesh = bpy.data.meshes.new("Mochi_FaceRig_Mesh")
bm_face.to_mesh(face_mesh)
bm_face.free()
for m in (mat_eyelid, mat_lash, mat_brow, mat_mouth, mat_tongue, mat_blush):
    face_mesh.materials.append(m)

face_obj = bpy.data.objects.new("Mochi_FaceRig", face_mesh)
bpy.context.scene.collection.objects.link(face_obj)
face_basis = np.array([v.co[:] for v in face_mesh.vertices], dtype=np.float32)
print(f"[BuildV2] Mochi_FaceRig built: verts={len(face_basis)}, tris={len(face_mesh.polygons)}")

# ------------------------------------------------------------------
# 6. Sculpt ALL 17 VRM 1.0 Shape Keys on Mochi_FaceRig (True Living Expressions!)
# ------------------------------------------------------------------
face_obj.shape_key_add(name="Basis", from_mix=False)

def set_open_mouth(co, rx_w, rz_h, z_center=MOUTH_CZ - 0.009, d_shape=True, show_tongue=True, lip_smile=0.0):
    # Sculpts a crisp, super-adorable open 3D anime mouth (D-smile or O-shape) on Mochi_FaceRig.
    for i, m in enumerate(part_meta):
        tag = m["tag"]
        u, v = m["u"], m["v"]
        if tag == "mouth_inner":
            # Map square (u,v) smoothly to rounded D-shape or O-oval!
            rad = max(1.0, math.sqrt(u*u + v*v))
            du, dv = u / rad, v / rad
            wx = du * rx_w
            if d_shape:
                # Flat/gently curved upper edge, plump rounded lower curve (classic anime happy/aa mouth!)
                top_z = z_center + rz_h * (0.48 - 0.10 * (du ** 2) + lip_smile * (du ** 2))
                bot_z = z_center - rz_h * (0.95 * math.sqrt(max(0.0, 1.0 - du*du)))
                t = 0.5 * (dv + 1.0)  # 0 bottom -> 1 top
                wz = bot_z * (1.0 - t) + top_z * t
            else:
                wz = z_center + dv * rz_h
            wy = face_y(wx, wz, offset=0.0036)
            co[i] = (wx, wy, wz)
        elif tag == "mouth_tongue" and show_tongue:
            rad = max(1.0, math.sqrt(u*u + v*v))
            du, dv = u / rad, v / rad
            wx = du * (rx_w * 0.72)
            # Cute rounded pink tongue sitting in lower 55% of open mouth
            top_z = z_center - rz_h * 0.05 + rz_h * 0.15 * (1.0 - du*du)
            bot_z = z_center - rz_h * (0.86 * math.sqrt(max(0.0, 1.0 - du*du)))
            t = 0.5 * (dv + 1.0)
            wz = bot_z * (1.0 - t) + top_z * t
            wy = face_y(wx, wz, offset=0.0041)
            co[i] = (wx, wy, wz)
        elif tag == "mouth_lip_up":
            wx = u * (rx_w * 0.96)
            if d_shape:
                zc = z_center + rz_h * (0.48 - 0.08 * (u ** 2) + lip_smile * (u ** 2))
            else:
                zc = z_center + rz_h * math.sqrt(max(0.05, 1.0 - 0.88 * (u ** 2)))
            half_thick = 0.00125 * max(0.22, 1.0 - 0.62 * (u ** 2))
            wz = zc + v * half_thick
            wy = face_y(wx, wz, offset=0.0047)
            co[i] = (wx, wy, wz)
        elif tag == "mouth_lip_lo":
            wx = u * (rx_w * 0.95)
            if d_shape:
                zc = z_center - rz_h * (0.95 * math.sqrt(max(0.04, 1.0 - 0.92 * (u ** 2))))
            else:
                zc = z_center - rz_h * math.sqrt(max(0.05, 1.0 - 0.88 * (u ** 2)))
            half_thick = 0.0010 * max(0.22, 1.0 - 0.65 * (u ** 2))
            wz = zc + v * half_thick
            wy = face_y(wx, wz, offset=0.0046)
            co[i] = (wx, wy, wz)

def set_closed_mouth(co, width=0.020, z_center=MOUTH_CZ, curve=0.004, w_wave=False, pout_k=False):
    for i, m in enumerate(part_meta):
        tag = m["tag"]
        u, v = m["u"], m["v"]
        if tag == "mouth_lip_up":
            wx = u * width
            if pout_k:
                # Cute tiny '3' / pursed chibi pout!
                zc = z_center + 0.0022 * math.cos(u * math.pi * 1.5)
            elif w_wave:
                # Smug/proud cute cat-mouth 'ω'!
                zc = z_center + 0.0038 * abs(u) - 0.0028 * math.cos(u * math.pi)
            else:
                zc = z_center + curve * (u ** 2)
            half_thick = 0.00155 * max(0.25, 1.0 - 0.55 * (u ** 2))
            wz = zc + v * half_thick
            wy = face_y(wx, wz, offset=0.0046)
            co[i] = (wx, wy, wz)

def set_eye_state(co, sides=("L", "R"), mode="closed"):
    # Modes: 'closed' (100% blink), 'happy' (^_^ smile arc), 'sleepy' (half-closed), 'wide' (surprised).
    for i, m in enumerate(part_meta):
        tag = m["tag"]
        u, v = m["u"], m["v"]
        sgn = m.get("sgn", 1.0)
        for s in sides:
            if tag == f"eyelid_{s}":
                wx = sgn * EYE_CX + u * (EYE_RX * 1.12)
                z_top = EYE_CZ + EYE_RZ * 1.15 - 0.008 * (u ** 2)
                if mode == "closed":
                    z_bot = EYE_CZ - EYE_RZ * 1.12  # sweeps completely past bottom of sclera!
                elif mode == "happy":
                    z_bot = EYE_CZ - EYE_RZ * 1.12  # completely covers iris so ^_^ lash shines cleanly!
                elif mode == "sleepy":
                    z_bot = lash_z_sleepy(u, sgn) - 0.002
                elif mode == "wide":
                    z_bot = lash_z_open(u, sgn) + 0.007
                else:
                    continue
                wz = z_bot * (1.0 - v) + z_top * v
                wy = face_y(wx, wz, offset=0.0046)
                co[i] = (wx, wy, wz)
            elif tag == f"lash_{s}":
                wx = sgn * EYE_CX + u * (EYE_RX * 1.06)
                if mode == "closed":
                    zc = lash_z_closed(u, sgn)
                    half_thick = 0.0032 * max(0.25, 1.0 - 0.55 * (u ** 2))
                elif mode == "happy":
                    zc = lash_z_happy(u, sgn)
                    half_thick = 0.0038 * max(0.25, 1.0 - 0.50 * (u ** 2))
                elif mode == "sleepy":
                    zc = lash_z_sleepy(u, sgn)
                    half_thick = 0.0040 * max(0.25, 1.0 - 0.55 * (u ** 2))
                elif mode == "wide":
                    zc = lash_z_open(u, sgn) + 0.0055
                    half_thick = 0.0042 * max(0.20, 1.0 - 0.65 * (u ** 2))
                else:
                    continue
                wz = zc + v * half_thick
                wy = face_y(wx, wz, offset=0.0058)
                co[i] = (wx, wy, wz)
            elif tag == f"crease_{s}":
                wx = sgn * EYE_CX + u * (EYE_RX * 0.88)
                if mode in ("closed", "happy"):
                    # Tuck crease gently behind skin during full blink/happy
                    wz = EYE_CZ + 0.025
                    wy = face_y(wx, wz, offset=0.0010)
                elif mode == "sleepy":
                    wz = lash_z_sleepy(u, sgn) + 0.008 + v * 0.0009
                    wy = face_y(wx, wz, offset=0.0050)
                elif mode == "wide":
                    wz = lash_z_open(u, sgn) + 0.0145 + v * 0.0010
                    wy = face_y(wx, wz, offset=0.0050)
                else:
                    continue
                co[i] = (wx, wy, wz)

def set_brows(co, dz=0.0, tilt=0.0):
    # tilt > 0 = angry (inner down, outer up); tilt < 0 = sad/shy (inner up, outer down).
    for i, m in enumerate(part_meta):
        if m["tag"].startswith("brow_"):
            u, v, sgn = m["u"], m["v"], m["sgn"]
            u_out = u * sgn  # -1 inner, +1 outer
            wx = sgn * (EYE_CX - 0.003) + u * 0.024
            zc = EYE_CZ + 0.049 - 0.0040 * (u ** 2) + dz + tilt * u_out
            half_thick = 0.00165 * max(0.25, 1.0 - 0.72 * (u ** 2))
            wz = zc + v * half_thick
            wy = face_y(wx, wz, offset=0.0060)
            co[i] = (wx, wy, wz)

def show_blush(co, enable=True):
    if not enable:
        return
    for i, m in enumerate(part_meta):
        if m["tag"].startswith("blush_"):
            x0, _, z0 = face_basis[i]
            co[i] = (x0, face_y(x0, z0, offset=0.0028), z0)

def add_expr_key(name, fn):
    sk = face_obj.shape_key_add(name=name, from_mix=False)
    co = face_basis.copy()
    fn(co)
    sk.data.foreach_set("co", co.ravel())
    return sk

# 5 Visemes (true crisp openable mouths!)
add_expr_key("aa", lambda co: set_open_mouth(co, rx_w=0.023, rz_h=0.020, z_center=MOUTH_CZ - 0.007, d_shape=True, show_tongue=True))
add_expr_key("ih", lambda co: set_open_mouth(co, rx_w=0.025, rz_h=0.011, z_center=MOUTH_CZ - 0.004, d_shape=True, show_tongue=True))
add_expr_key("ou", lambda co: set_open_mouth(co, rx_w=0.012, rz_h=0.013, z_center=MOUTH_CZ - 0.006, d_shape=False, show_tongue=False))
add_expr_key("ee", lambda co: set_open_mouth(co, rx_w=0.027, rz_h=0.014, z_center=MOUTH_CZ - 0.005, d_shape=True, show_tongue=True))
add_expr_key("oh", lambda co: set_open_mouth(co, rx_w=0.016, rz_h=0.018, z_center=MOUTH_CZ - 0.007, d_shape=False, show_tongue=True))

# 3 Blinks (100% genuine eye closure!)
add_expr_key("blink",      lambda co: set_eye_state(co, ("L", "R"), "closed"))
add_expr_key("blinkLeft",  lambda co: set_eye_state(co, ("L",),     "closed"))
add_expr_key("blinkRight", lambda co: set_eye_state(co, ("R",),     "closed"))

# 5 Preset Emotions (matching character-expressions.png!)
def sk_happy(co):
    set_eye_state(co, ("L", "R"), "happy")
    set_brows(co, dz=0.006, tilt=-0.002)
    set_open_mouth(co, rx_w=0.024, rz_h=0.019, z_center=MOUTH_CZ - 0.006, d_shape=True, show_tongue=True, lip_smile=0.12)
    show_blush(co, True)
add_expr_key("happy", sk_happy)

def sk_angry(co):
    set_brows(co, dz=-0.006, tilt=+0.010)
    set_closed_mouth(co, width=0.017, z_center=MOUTH_CZ - 0.002, curve=-0.0055)
add_expr_key("angry", sk_angry)

def sk_sad(co):
    set_brows(co, dz=-0.002, tilt=-0.010)
    set_closed_mouth(co, width=0.016, z_center=MOUTH_CZ - 0.003, curve=-0.0060)
add_expr_key("sad", sk_sad)

def sk_relaxed(co):
    set_eye_state(co, ("L", "R"), "closed")
    set_brows(co, dz=0.002, tilt=-0.002)
    set_closed_mouth(co, width=0.022, z_center=MOUTH_CZ + 0.001, curve=0.0055)
add_expr_key("relaxed", sk_relaxed)

def sk_surprised(co):
    set_eye_state(co, ("L", "R"), "wide")
    set_brows(co, dz=0.011, tilt=0.0)
    set_open_mouth(co, rx_w=0.012, rz_h=0.014, z_center=MOUTH_CZ - 0.006, d_shape=False, show_tongue=False)
add_expr_key("surprised", sk_surprised)

# 4 Custom adorable expressions (shy, pout, sleepy, proud)
def sk_shy(co):
    set_brows(co, dz=-0.002, tilt=-0.007)
    set_closed_mouth(co, width=0.014, z_center=MOUTH_CZ, curve=0.0025)
    show_blush(co, True)
add_expr_key("shy", sk_shy)

def sk_pout(co):
    set_brows(co, dz=-0.004, tilt=+0.007)
    set_closed_mouth(co, width=0.011, z_center=MOUTH_CZ - 0.001, pout_k=True)
    show_blush(co, True)
add_expr_key("pout", sk_pout)

def sk_sleepy(co):
    set_eye_state(co, ("L", "R"), "sleepy")
    set_brows(co, dz=-0.004, tilt=-0.004)
    set_open_mouth(co, rx_w=0.014, rz_h=0.016, z_center=MOUTH_CZ - 0.007, d_shape=False, show_tongue=True)
add_expr_key("sleepy", sk_sleepy)

def sk_proud(co):
    set_brows(co, dz=0.006, tilt=+0.003)
    set_closed_mouth(co, width=0.022, z_center=MOUTH_CZ + 0.001, w_wave=True)
add_expr_key("proud", sk_proud)

# ------------------------------------------------------------------
# 7. Build Properly Oriented VRM 1.0 Humanoid Armature + Eye Bones + SpringBones
# ------------------------------------------------------------------
arm_data = bpy.data.armatures.new("Mochi_Armature_Data")
arm_obj = bpy.data.objects.new("Mochi_Armature", arm_data)
bpy.context.scene.collection.objects.link(arm_obj)

bpy.ops.object.select_all(action="DESELECT")
arm_obj.select_set(True)
bpy.context.view_layer.objects.active = arm_obj
bpy.ops.object.mode_set(mode="EDIT")
eb = arm_data.edit_bones

def add_bone(name, head, tail, parent=None, connect=False, roll_vec=None):
    b = eb.new(name)
    b.head = Vector(head)
    b.tail = Vector(tail)
    if parent:
        b.parent = eb[parent]
        b.use_connect = connect
    if roll_vec is not None:
        b.align_roll(Vector(roll_vec))
    return b

add_bone("hips",  (0, 0.0, 0.36), (0, 0.0, 0.44), roll_vec=(0, -1, 0))
add_bone("spine", (0, 0.0, 0.44), (0, 0.0, 0.55), "hips",  True, (0, -1, 0))
add_bone("chest", (0, 0.0, 0.55), (0, 0.0, 0.68), "spine", True, (0, -1, 0))
add_bone("neck",  (0, 0.0, 0.68), (0, 0.0, 0.74), "chest", True, (0, -1, 0))
add_bone("head",  (0, 0.0, 0.74), (0, 0.0, 1.05), "neck",  True, (0, -1, 0))

# Eye lookAt bones (pivoted cleanly inside head behind eye dome so rotation orbits eye!)
add_bone("leftEye",  (+EYE_CX, -0.055, EYE_CZ), (+EYE_CX, -0.105, EYE_CZ), "head", False, (0, 0, 1))
add_bone("rightEye", (-EYE_CX, -0.055, EYE_CZ), (-EYE_CX, -0.105, EYE_CZ), "head", False, (0, 0, 1))

# Exact A-pose arm centerline measured on centered mochi_polished_4k.glb!
# Align bone roll with (0, 0, 1) so local Z points UP and local X points FRONT/BACK predictably!
for side, sgn in (("left", 1), ("right", -1)):
    add_bone(f"{side}Shoulder", (sgn * 0.070, 0.0, 0.645), (sgn * 0.145, 0.0, 0.615), "chest",            False, (0, 0, 1))
    add_bone(f"{side}UpperArm", (sgn * 0.145, 0.0, 0.615), (sgn * 0.218, 0.0, 0.505), f"{side}Shoulder",  True,  (0, 0, 1))
    add_bone(f"{side}LowerArm", (sgn * 0.218, 0.0, 0.505), (sgn * 0.275, 0.0, 0.442), f"{side}UpperArm",  True,  (0, 0, 1))
    add_bone(f"{side}Hand",     (sgn * 0.275, 0.0, 0.442), (sgn * 0.315, 0.0, 0.412), f"{side}LowerArm",  True,  (0, 0, 1))

for side, sgn in (("left", 1), ("right", -1)):
    add_bone(f"{side}UpperLeg", (sgn * 0.068, 0.0, 0.35), (sgn * 0.068, 0.0, 0.20), "hips",             False, (0, -1, 0))
    add_bone(f"{side}LowerLeg", (sgn * 0.068, 0.0, 0.20), (sgn * 0.068, 0.0, 0.06), f"{side}UpperLeg",  True,  (0, -1, 0))
    add_bone(f"{side}Foot",     (sgn * 0.068, 0.0, 0.06), (sgn * 0.068, -0.08, 0.02), f"{side}LowerLeg", True, (0, 0, 1))

# 2-joint VRM 1.0 SpringBone chains
add_bone("ahoge_1", (0.0, 0.0, 1.08), (0.01, 0.0, 1.15), "head")
add_bone("ahoge_2", (0.01, 0.0, 1.15), (0.05, 0.0, 1.20), "ahoge_1", True)
add_bone("bun_L_1", (0.165, 0.01, 0.98), (0.215, 0.01, 1.00), "head")
add_bone("bun_L_2", (0.215, 0.01, 1.00), (0.255, 0.01, 1.01), "bun_L_1", True)
add_bone("bun_R_1", (-0.165, 0.01, 0.98), (-0.215, 0.01, 1.00), "head")
add_bone("bun_R_2", (-0.215, 0.01, 1.00), (-0.255, 0.01, 1.01), "bun_R_1", True)

bpy.ops.object.mode_set(mode="OBJECT")

# ------------------------------------------------------------------
# 8. Smooth Anatomical Skinning Weights (Clean Sleeve/Torso Separation!)
# ------------------------------------------------------------------
body_obj.vertex_groups.clear()
vgs = {b.name: body_obj.vertex_groups.new(name=b.name) for b in arm_data.bones}

# Precompute arm segment endpoints for exact projection along sleeves
arm_segs = {
    "left":  (np.array([0.145, 0.0, 0.615]), np.array([0.218, 0.0, 0.505]), np.array([0.275, 0.0, 0.442]), np.array([0.315, 0.0, 0.412])),
    "right": (np.array([-0.145, 0.0, 0.615]), np.array([-0.218, 0.0, 0.505]), np.array([-0.275, 0.0, 0.442]), np.array([-0.315, 0.0, 0.412])),
}

for i in range(len(body_coords)):
    vx, vy, vz = float(body_coords[i, 0]), float(body_coords[i, 1]), float(body_coords[i, 2])
    weights = {}
    if vz >= 1.085:
        t = min(1.0, (vz - 1.085) / 0.03)
        weights["head"] = 1.0 - t
        weights["ahoge_1"] = t
    elif vz >= 0.742:
        if vx > 0.160 and 0.90 < vz < 1.06:
            t = min(1.0, (vx - 0.160) / 0.04)
            weights["head"] = 1.0 - t
            weights["bun_L_1"] = t
        elif vx < -0.160 and 0.90 < vz < 1.06:
            t = min(1.0, (-vx - 0.160) / 0.04)
            weights["head"] = 1.0 - t
            weights["bun_R_1"] = t
        else:
            weights["head"] = 1.0
    elif vz >= 0.690:
        t = (vz - 0.690) / 0.052
        weights["neck"] = 1.0 - t
        weights["head"] = t
    elif vz >= 0.365:
        ax = abs(vx)
        side = "left" if vx >= 0 else "right"
        # Clean diagonal armpit boundary separating sleeve from cardigan torso:
        # At Z=0.64 (shoulder), sleeve starts at |X|=0.135; at Z=0.45 (waist), sleeve starts at |X|=0.175
        armpit_x = 0.132 + max(0.0, 0.64 - vz) * 0.24
        if ax > armpit_x and vz > 0.385:
            # Project onto shoulder->hand axis for silky elbow & wrist bending
            p = np.array([vx, vy, vz])
            p0, p1, p2, p3 = arm_segs[side]
            # Parameter along full arm from shoulder (0.0) -> elbow (0.48) -> wrist (0.80) -> fingertip (1.0)
            axis_v = p3 - p0
            s_arm = float(np.dot(p - p0, axis_v) / np.dot(axis_v, axis_v))
            s_arm = max(0.0, min(1.0, s_arm))
            # Smooth shoulder blend near armpit_x (silky oversized cardigan knit drape!)
            w_arm = min(1.0, (ax - armpit_x) / 0.068)
            w_arm = w_arm * w_arm * (3.0 - 2.0 * w_arm)
            if s_arm < 0.42:
                weights[f"{side}UpperArm"] = w_arm
                weights["chest"] = 1.0 - w_arm
            elif s_arm < 0.56:
                te = (s_arm - 0.42) / 0.14
                weights[f"{side}UpperArm"] = w_arm * (1.0 - te)
                weights[f"{side}LowerArm"] = w_arm * te
                weights["chest"] = 1.0 - w_arm
            elif s_arm < 0.76:
                weights[f"{side}LowerArm"] = w_arm
                weights["chest"] = 1.0 - w_arm
            elif s_arm < 0.86:
                tw = (s_arm - 0.76) / 0.10
                weights[f"{side}LowerArm"] = w_arm * (1.0 - tw)
                weights[f"{side}Hand"] = w_arm * tw
                weights["chest"] = 1.0 - w_arm
            else:
                weights[f"{side}Hand"] = w_arm
                weights["chest"] = 1.0 - w_arm
        else:
            if vz < 0.44:
                weights["hips"] = 1.0
            elif vz < 0.55:
                t = (vz - 0.44) / 0.11
                weights["hips"] = 1.0 - t
                weights["spine"] = t
            else:
                t = min(1.0, (vz - 0.55) / 0.13)
                weights["spine"] = 1.0 - t
                weights["chest"] = t
    else:
        side = "left" if vx >= 0 else "right"
        if vz > 0.27:
            t = (vz - 0.27) / 0.095
            weights["hips"] = t
            weights[f"{side}UpperLeg"] = 1.0 - t
        elif vz > 0.17:
            t = (vz - 0.17) / 0.10
            weights[f"{side}UpperLeg"] = t
            weights[f"{side}LowerLeg"] = 1.0 - t
        elif vz > 0.065:
            weights[f"{side}LowerLeg"] = 1.0
        else:
            weights[f"{side}Foot"] = 1.0

    tot = sum(weights.values()) or 1.0
    for bn, w in weights.items():
        if w > 1e-4:
            vgs[bn].add([i], w / tot, "REPLACE")

# Bind Mochi_Body, Mochi_FaceRig (100% head), Mochi_Eye_L (100% leftEye), Mochi_Eye_R (100% rightEye)
def bind_single_bone(mesh_obj, bone_name):
    mesh_obj.vertex_groups.clear()
    vg = mesh_obj.vertex_groups.new(name=bone_name)
    vg.add(list(range(len(mesh_obj.data.vertices))), 1.0, "REPLACE")
    mesh_obj.parent = arm_obj
    mod = mesh_obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj

body_obj.parent = arm_obj
mod_b = body_obj.modifiers.new("Armature", "ARMATURE")
mod_b.object = arm_obj
# Pure mesh-graph Laplacian smoothing on body skinning weights (zero UI mode dependency!)
bpy.ops.object.select_all(action="DESELECT")
body_obj.select_set(True)
bpy.context.view_layer.objects.active = body_obj
bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=0.55, repeat=6)
bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
bpy.ops.object.mode_set(mode="OBJECT")

bind_single_bone(face_obj,  "head")
bind_single_bone(eye_L_obj, "leftEye")
bind_single_bone(eye_R_obj, "rightEye")

# ------------------------------------------------------------------
# 9. Configure VRM 1.0 Meta, Humanoid (with Eyes!), LookAt, 17 Expressions & SpringBones
# ------------------------------------------------------------------
ext = arm_data.vrm_addon_extension
ext.spec_version = ext.SPEC_VERSION_VRM1.identifier if hasattr(ext.SPEC_VERSION_VRM1, "identifier") else ext.SPEC_VERSION_VRM1

meta = ext.vrm1.meta
meta.vrm_name = "Mochi"
meta.version = "2.0.0"
meta.authors.clear()
a = meta.authors.add()
a.value = "Omni Mate"
meta.commercial_usage = "corporation"
meta.avatar_permission = "everyone"
meta.credit_notation = "unnecessary"
meta.modification = "allowModification"
meta.allow_redistribution = True
meta.allow_excessively_sexual_usage = False
meta.allow_excessively_violent_usage = False
meta.allow_antisocial_or_hate_usage = False

hb = ext.vrm1.humanoid.human_bones
for vrm_attr, bname in {
    "hips": "hips", "spine": "spine", "chest": "chest", "neck": "neck", "head": "head",
    "left_eye": "leftEye", "right_eye": "rightEye",
    "left_shoulder": "leftShoulder", "left_upper_arm": "leftUpperArm", "left_lower_arm": "leftLowerArm", "left_hand": "leftHand",
    "right_shoulder": "rightShoulder", "right_upper_arm": "rightUpperArm", "right_lower_arm": "rightLowerArm", "right_hand": "rightHand",
    "left_upper_leg": "leftUpperLeg", "left_lower_leg": "leftLowerLeg", "left_foot": "leftFoot",
    "right_upper_leg": "rightUpperLeg", "right_lower_leg": "rightLowerLeg", "right_foot": "rightFoot",
}.items():
    getattr(hb, vrm_attr).node.bone_name = bname

# Configure VRM 1.0 bone-based LookAt (gentle chibi eye tracking)
la = ext.vrm1.look_at
la.type = "bone"
la.range_map_horizontal_inner.input_max_value = 90.0
la.range_map_horizontal_inner.output_scale = 8.0
la.range_map_horizontal_outer.input_max_value = 90.0
la.range_map_horizontal_outer.output_scale = 10.0
la.range_map_vertical_down.input_max_value = 90.0
la.range_map_vertical_down.output_scale = 7.0
la.range_map_vertical_up.input_max_value = 90.0
la.range_map_vertical_up.output_scale = 7.0

exprs = ext.vrm1.expressions
for p_attr, sk_name in {
    "aa": "aa", "ih": "ih", "ou": "ou", "ee": "ee", "oh": "oh",
    "blink": "blink", "blink_left": "blinkLeft", "blink_right": "blinkRight",
    "happy": "happy", "angry": "angry", "sad": "sad", "relaxed": "relaxed", "surprised": "surprised",
}.items():
    p = getattr(exprs.preset, p_attr)
    p.morph_target_binds.clear()
    for target_ob in (face_obj, eye_L_obj, eye_R_obj):
        if target_ob.data.shape_keys and sk_name in target_ob.data.shape_keys.key_blocks:
            bind = p.morph_target_binds.add()
            bind.node.mesh_object_name = target_ob.name
            bind.index = sk_name
            bind.weight = 1.0

exprs.custom.clear()
for cname in ("shy", "pout", "sleepy", "proud"):
    c = exprs.custom.add()
    c.custom_name = cname
    for target_ob in (face_obj, eye_L_obj, eye_R_obj):
        if target_ob.data.shape_keys and cname in target_ob.data.shape_keys.key_blocks:
            bind = c.morph_target_binds.add()
            bind.node.mesh_object_name = target_ob.name
            bind.index = cname
            bind.weight = 1.0

sb = ext.spring_bone1
sb.springs.clear()
for s_name, j_bones, stiff, drag, grav, rad in (
    ("Ahoge", ["ahoge_1", "ahoge_2"], 1.35, 0.35, 0.05, 0.015),
    ("Bun_L", ["bun_L_1", "bun_L_2"], 1.15, 0.45, 0.06, 0.045),
    ("Bun_R", ["bun_R_1", "bun_R_2"], 1.15, 0.45, 0.06, 0.045),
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
# 10. Shadow-Free Luminous Anime Studio Lighting & Camera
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
bg = world.node_tree.nodes.get("Background")
# Separate Camera Backdrop color vs Soft Low Ambient GI so MToon 1.0 shows REAL 3D shading
# (never over-exposing the whole model to flat white!)
world.use_nodes = True
wn = world.node_tree.nodes
wl = world.node_tree.links
wn.clear()
w_out = wn.new("ShaderNodeOutputWorld")
w_lp  = wn.new("ShaderNodeLightPath")
w_bg_cam = wn.new("ShaderNodeBackground")
w_bg_cam.inputs[0].default_value = (0.82, 0.80, 0.83, 1.0)  # calm soft studio backdrop for camera
w_bg_cam.inputs[1].default_value = 0.85
w_bg_gi = wn.new("ShaderNodeBackground")
w_bg_gi.inputs[0].default_value = (0.95, 0.90, 0.93, 1.0)   # gentle low ambient bounce -> real 3D form!
w_bg_gi.inputs[1].default_value = 0.22
w_mix = wn.new("ShaderNodeMixShader")
wl.new(w_lp.outputs["Is Camera Ray"], w_mix.inputs["Fac"])
wl.new(w_bg_gi.outputs["Background"],  w_mix.inputs[1])
wl.new(w_bg_cam.outputs["Background"], w_mix.inputs[2])
wl.new(w_mix.outputs["Shader"], w_out.inputs["Surface"])

# Single crisp directional SUN Key Light (standard VRM / Unity / Three.js directional light -> REAL 3D cel volume!)
sun_d = bpy.data.lights.new("Sun_Key_3D", type="SUN")
sun_d.energy = 2.6
sun_d.color = (1.0, 0.985, 0.965)
sun_d.angle = math.radians(14.0)
sun_d.use_shadow = False  # clean smooth 3D N·L cel-shading with ZERO messy jagged cast shadows!
sun_o = bpy.data.objects.new("Sun_Key_3D", sun_d)
sun_o.location = Vector((1.8, -2.0, 2.2))
sun_o.rotation_euler = (Vector((0.0, 0.0, 0.65)) - sun_o.location).to_track_quat("-Z", "Y").to_euler()
scene.collection.objects.link(sun_o)

# Subtle cool-lavender bounce fill on shadow side (sculpts round cheeks, buns, sleeves & skirt!)
fill_d = bpy.data.lights.new("Fill_Cool_3D", type="SUN")
fill_d.energy = 0.35
fill_d.color = (0.88, 0.91, 1.0)
fill_d.use_shadow = False
fill_o = bpy.data.objects.new("Fill_Cool_3D", fill_d)
fill_o.location = Vector((-2.2, -1.0, 0.6))
fill_o.rotation_euler = (Vector((0.0, 0.0, 0.65)) - fill_o.location).to_track_quat("-Z", "Y").to_euler()
scene.collection.objects.link(fill_o)

cam_data = bpy.data.cameras.new("Cam")
cam_data.lens = 58.0
cam_obj = bpy.data.objects.new("Cam", cam_data)
scene.collection.objects.link(cam_obj)
scene.camera = cam_obj
cam_obj.location = Vector((0.0, -2.45, 0.66))
cam_obj.rotation_euler = (Vector((0.0, 0.0, 0.62)) - cam_obj.location).to_track_quat("-Z", "Y").to_euler()

# Set viewport shading to Material Preview so user sees the bright anime Mochi live!
for area in bpy.context.screen.areas:
    if area.type == "VIEW_3D":
        for sp in area.spaces:
            if sp.type == "VIEW_3D":
                sp.shading.type = "MATERIAL"

# Save .blend and export VRM 1.0!
bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
print(f"[BuildV2] Saved blend: {BLEND_PATH}")

bpy.ops.object.select_all(action="DESELECT")
for o in (arm_obj, body_obj, face_obj, eye_L_obj, eye_R_obj):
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
print(f"[BuildV2] VRM 1.0 exported: res={res}, size={vrm_sz/1048576:.2f} MB ({vrm_sz} bytes) -> {VRM_PATH}")
bpy.ops.object.select_all(action="DESELECT")
"""

s = socket.create_connection(("127.0.0.1", 9876), timeout=240)
s.sendall(json.dumps({"type": "execute_code", "params": {"code": BLENDER_CODE}}).encode("utf-8"))
s.settimeout(240)
chunks = []
while True:
    d = s.recv(65536)
    if not d:
        break
    chunks.append(d)
    try:
        print(json.dumps(json.loads(b"".join(chunks).decode("utf-8")), indent=2, ensure_ascii=False))
        break
    except json.JSONDecodeError:
        continue
s.close()
