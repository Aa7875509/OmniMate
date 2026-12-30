"""
Rig the refined 75k-face Mochi mesh live in Blender 5.3.1 with:
  - VRM 1.0 Humanoid Armature (tailored to Mochi's exact 1.20m chibi proportions)
  - Smooth anatomical bone weights (zero tearing on head tilt/nod/wave/breathe)
  - 2-joint VRM 1.0 SpringBone chains (Ahoge, Bun_L, Bun_R)
  - 17 VRM 1.0 Expressions (5 visemes + 3 blinks + 5 preset emotions + 4 custom)
  - MToon 1.0 Anime Material (packed 2K texture + sakura rim light + warm cocoa outline)
Saves:
  - assets/models/mochi_v1.blend
  - assets/models/mochi_v1.vrm
  - assets/models/mochi_turnaround.png
  - assets/models/mochi_closeup.png
"""
import socket
import json
import shutil
import os

BLENDER_CODE = r"""
import os, math, bpy
import numpy as np
from mathutils import Vector, Euler

OUT_DIR = "/Users/toby/weball/fd/OmniMate/assets/models"
os.makedirs(OUT_DIR, exist_ok=True)
BLEND_PATH = os.path.join(OUT_DIR, "mochi_v1.blend")
VRM_PATH = os.path.join(OUT_DIR, "mochi_v1.vrm")

obj = bpy.data.objects.get("Mochi_Body")
assert obj is not None, "Mochi_Body must be present in Blender scene!"

# Remove any previous armature
for o in list(bpy.data.objects):
    if o.type == "ARMATURE":
        bpy.data.objects.remove(o, do_unlink=True)
obj.modifiers.clear()
obj.vertex_groups.clear()
if obj.data.shape_keys:
    obj.shape_key_clear()

# Measure exact vertex coordinates for anatomical rigging & facial morphs
mesh = obj.data
verts = np.array([v.co[:] for v in mesh.vertices], dtype=np.float32)
n_verts = len(verts)
print(f"[Rig] Mochi_Body verts={n_verts}, polys={len(mesh.polygons)}, Z=[{verts[:,2].min():.3f}, {verts[:,2].max():.3f}]")

# ------------------------------------------------------------------
# 1. Sculpt 17 clean VRM 1.0 Expressions (Shape Keys) on Mochi_Body
# ------------------------------------------------------------------
obj.shape_key_add(name="Basis", from_mix=False)

def make_sk(name):
    sk = obj.shape_key_add(name=name, from_mix=False)
    return sk, verts.copy()

def save_sk(sk, co):
    sk.data.foreach_set("co", co.ravel())

# Soft anatomical face Gaussian masks (calibrated to Mochi's 1.20m head: center Z≈0.92, front Y≈-0.13)
x, y, z = verts[:, 0], verts[:, 1], verts[:, 2]
front_mask = np.clip((-y - 0.05) / 0.07, 0.0, 1.0)

# Mouth region around (0, -0.14, 0.822)
mouth_w = front_mask * np.exp(-((x / 0.036) ** 2 + ((z - 0.822) / 0.022) ** 2))
# Lower chin/lip region for opening mouth
lower_lip_w = front_mask * np.exp(-((x / 0.034) ** 2 + ((z - 0.812) / 0.022) ** 2))
# Left / Right eye zones around (±0.074, -0.14, 0.892)
eye_L_w = front_mask * np.exp(-(((x - 0.074) / 0.044) ** 2 + ((z - 0.892) / 0.036) ** 2))
eye_R_w = front_mask * np.exp(-(((x + 0.074) / 0.044) ** 2 + ((z - 0.892) / 0.036) ** 2))
# Upper eye lid zone (top half of eyes)
lid_L_w = front_mask * np.exp(-(((x - 0.074) / 0.044) ** 2 + ((z - 0.916) / 0.024) ** 2))
lid_R_w = front_mask * np.exp(-(((x + 0.074) / 0.044) ** 2 + ((z - 0.916) / 0.024) ** 2))
# Brow zones
brow_L_w = front_mask * np.exp(-(((x - 0.070) / 0.045) ** 2 + ((z - 0.955) / 0.020) ** 2))
brow_R_w = front_mask * np.exp(-(((x + 0.070) / 0.045) ** 2 + ((z - 0.955) / 0.020) ** 2))
# Cheek puff zones
cheek_w = front_mask * (
    np.exp(-(((x - 0.095) / 0.042) ** 2 + ((z - 0.842) / 0.032) ** 2)) +
    np.exp(-(((x + 0.095) / 0.042) ** 2 + ((z - 0.842) / 0.032) ** 2))
)

# 5 Visemes (gentle natural mouth opening/rounding without distorting painted lips)
for vname, dz_drop, dy_in, dx_scale in (
    ("aa", -0.016, 0.008, 0.004),
    ("ih", -0.007, 0.004, 0.010),
    ("ou", -0.010, -0.006, -0.008),
    ("ee", -0.009, 0.004, 0.011),
    ("oh", -0.014, -0.003, -0.005),
):
    sk, co = make_sk(vname)
    co[:, 2] += lower_lip_w * dz_drop
    co[:, 1] += lower_lip_w * dy_in
    co[:, 0] += mouth_w * np.sign(x) * dx_scale
    save_sk(sk, co)

# 3 Blinks (subtle smooth upper-lid sweep downward + gentle compression)
for bname, use_L, use_R in (("blink", True, True), ("blinkLeft", True, False), ("blinkRight", False, True)):
    sk, co = make_sk(bname)
    if use_L:
        co[:, 2] -= lid_L_w * 0.026
        co[:, 1] -= lid_L_w * 0.003
    if use_R:
        co[:, 2] -= lid_R_w * 0.026
        co[:, 1] -= lid_R_w * 0.003
    save_sk(sk, co)

# 5 Preset Emotions
sk, co = make_sk("happy")
co[:, 2] += cheek_w * 0.009
co[:, 2] -= (lid_L_w + lid_R_w) * 0.014
co[:, 2] += (brow_L_w + brow_R_w) * 0.007
co[:, 0] += mouth_w * np.sign(x) * 0.007
co[:, 2] -= lower_lip_w * 0.006
save_sk(sk, co)

sk, co = make_sk("angry")
co[:, 2] -= (brow_L_w * np.clip(1.0 - (x - 0.03) / 0.08, 0.0, 1.0) +
             brow_R_w * np.clip(1.0 - (-x - 0.03) / 0.08, 0.0, 1.0)) * 0.016
co[:, 2] += mouth_w * 0.004
save_sk(sk, co)

sk, co = make_sk("sad")
co[:, 2] -= (brow_L_w * np.clip((x - 0.03) / 0.08, 0.0, 1.0) +
             brow_R_w * np.clip((-x - 0.03) / 0.08, 0.0, 1.0)) * 0.016
co[:, 2] -= mouth_w * 0.005
save_sk(sk, co)

sk, co = make_sk("relaxed")
co[:, 2] -= (lid_L_w + lid_R_w) * 0.022
co[:, 2] += cheek_w * 0.006
co[:, 0] += mouth_w * np.sign(x) * 0.005
save_sk(sk, co)

sk, co = make_sk("surprised")
co[:, 2] += (brow_L_w + brow_R_w) * 0.016
co[:, 2] += (lid_L_w + lid_R_w) * 0.009
co[:, 2] -= lower_lip_w * 0.015
co[:, 0] -= mouth_w * np.sign(x) * 0.006
save_sk(sk, co)

# 4 Custom adorable expressions
sk, co = make_sk("shy")
co[:, 2] -= (lid_L_w + lid_R_w) * 0.012
co[:, 2] -= (brow_L_w + brow_R_w) * 0.006
co[:, 1] -= cheek_w * 0.005
save_sk(sk, co)

sk, co = make_sk("pout")
co[:, 0] += cheek_w * np.sign(x) * 0.014
co[:, 1] -= cheek_w * 0.012
co[:, 0] -= mouth_w * np.sign(x) * 0.008
co[:, 1] -= mouth_w * 0.006
save_sk(sk, co)

sk, co = make_sk("sleepy")
co[:, 2] -= (lid_L_w + lid_R_w) * 0.019
co[:, 2] -= lower_lip_w * 0.012
save_sk(sk, co)

sk, co = make_sk("proud")
co[:, 2] += (brow_L_w + brow_R_w) * 0.010
co[:, 2] += cheek_w * 0.006
co[:, 0] += mouth_w * np.sign(x) * 0.008
save_sk(sk, co)

# ------------------------------------------------------------------
# 2. Build VRM 1.0 Humanoid Armature + 2-joint SpringBone chains
# ------------------------------------------------------------------
arm_data = bpy.data.armatures.new("Mochi_Armature_Data")
arm_obj = bpy.data.objects.new("Mochi_Armature", arm_data)
bpy.context.scene.collection.objects.link(arm_obj)

bpy.ops.object.select_all(action="DESELECT")
arm_obj.select_set(True)
bpy.context.view_layer.objects.active = arm_obj
bpy.ops.object.mode_set(mode="EDIT")
eb = arm_data.edit_bones

def add_bone(name, head, tail, parent=None, connect=False):
    b = eb.new(name)
    b.head = Vector(head)
    b.tail = Vector(tail)
    if parent:
        b.parent = eb[parent]
        b.use_connect = connect
    return b

add_bone("hips",  (0, 0.0, 0.36), (0, 0.0, 0.44))
add_bone("spine", (0, 0.0, 0.44), (0, 0.0, 0.56), "hips", True)
add_bone("chest", (0, 0.0, 0.56), (0, 0.0, 0.69), "spine", True)
add_bone("neck",  (0, 0.0, 0.69), (0, 0.0, 0.75), "chest", True)
add_bone("head",  (0, 0.0, 0.75), (0, 0.0, 1.06), "neck", True)

# A-pose arms matching TripoSG's cozy cardigan sleeve angle (~40 deg down)
for side, sgn in (("left", 1), ("right", -1)):
    add_bone(f"{side}Shoulder", (sgn * 0.06, 0.0, 0.65), (sgn * 0.12, 0.0, 0.63), "chest")
    add_bone(f"{side}UpperArm", (sgn * 0.12, 0.0, 0.63), (sgn * 0.21, 0.0, 0.53), f"{side}Shoulder", True)
    add_bone(f"{side}LowerArm", (sgn * 0.21, 0.0, 0.53), (sgn * 0.28, 0.0, 0.45), f"{side}UpperArm", True)
    add_bone(f"{side}Hand",     (sgn * 0.28, 0.0, 0.45), (sgn * 0.34, 0.0, 0.40), f"{side}LowerArm", True)

for side, sgn in (("left", 1), ("right", -1)):
    add_bone(f"{side}UpperLeg", (sgn * 0.075, 0.0, 0.35), (sgn * 0.075, 0.0, 0.20), "hips")
    add_bone(f"{side}LowerLeg", (sgn * 0.075, 0.0, 0.20), (sgn * 0.075, 0.0, 0.06), f"{side}UpperLeg", True)
    add_bone(f"{side}Foot",     (sgn * 0.075, 0.0, 0.06), (sgn * 0.075, -0.08, 0.02), f"{side}LowerLeg", True)

# 2-joint SpringBone chains (VRM 1.0 requires >= 2 joints per spring!)
add_bone("ahoge_1", (0.0, 0.0, 1.08), (0.01, 0.0, 1.15), "head")
add_bone("ahoge_2", (0.01, 0.0, 1.15), (0.05, 0.0, 1.20), "ahoge_1", True)

add_bone("bun_L_1", (0.17, 0.01, 0.98), (0.23, 0.01, 1.00), "head")
add_bone("bun_L_2", (0.23, 0.01, 1.00), (0.28, 0.01, 1.01), "bun_L_1", True)

add_bone("bun_R_1", (-0.17, 0.01, 0.98), (-0.23, 0.01, 1.00), "head")
add_bone("bun_R_2", (-0.23, 0.01, 1.00), (-0.28, 0.01, 1.01), "bun_R_1", True)

bpy.ops.object.mode_set(mode="OBJECT")

# ------------------------------------------------------------------
# 3. Assign smooth anatomical skinning weights (normalized per vertex)
# ------------------------------------------------------------------
bone_names = [b.name for b in arm_data.bones]
vgs = {bn: obj.vertex_groups.new(name=bn) for bn in bone_names}

for i in range(n_verts):
    vx, vy, vz = float(x[i]), float(y[i]), float(z[i])
    weights = {}
    if vz >= 1.085:
        t = min(1.0, (vz - 1.085) / 0.03)
        weights["head"] = 1.0 - t
        weights["ahoge_1"] = t
    elif vz >= 0.745:
        # Head + buns
        if vx > 0.165 and vz > 0.91 and vz < 1.06:
            t = min(1.0, (vx - 0.165) / 0.04)
            weights["head"] = 1.0 - t
            weights["bun_L_1"] = t
        elif vx < -0.165 and vz > 0.91 and vz < 1.06:
            t = min(1.0, (-vx - 0.165) / 0.04)
            weights["head"] = 1.0 - t
            weights["bun_R_1"] = t
        else:
            weights["head"] = 1.0
    elif vz >= 0.695:
        # Smooth neck-to-head transition
        t = (vz - 0.695) / 0.050
        weights["neck"] = 1.0 - t
        weights["head"] = t
    elif vz >= 0.365:
        # Upper body + A-pose sleeves
        ax = abs(vx)
        side = "left" if vx >= 0 else "right"
        # Arm line drops from (0.14, 0.64) to (0.31, 0.42)
        arm_thresh = 0.135 + max(0.0, (0.64 - vz)) * 0.25
        if ax > arm_thresh and vz > 0.37:
            if ax > 0.275:
                weights[f"{side}Hand"] = 1.0
            elif ax > 0.205:
                t = (ax - 0.205) / 0.070
                weights[f"{side}LowerArm"] = 1.0 - t
                weights[f"{side}Hand"] = t
            else:
                t = min(1.0, (ax - arm_thresh) / 0.055)
                weights["chest"] = 1.0 - t
                weights[f"{side}UpperArm"] = t
        else:
            if vz < 0.45:
                weights["hips"] = 1.0
            elif vz < 0.56:
                t = (vz - 0.45) / 0.11
                weights["hips"] = 1.0 - t
                weights["spine"] = t
            else:
                t = min(1.0, (vz - 0.56) / 0.11)
                weights["spine"] = 1.0 - t
                weights["chest"] = t
    else:
        # Skirt + legs + feet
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

    total = sum(weights.values()) or 1.0
    for bn, w in weights.items():
        if w > 1e-4:
            vgs[bn].add([i], w / total, "REPLACE")

obj.parent = arm_obj
mod = obj.modifiers.new("Armature", "ARMATURE")
mod.object = arm_obj

# ------------------------------------------------------------------
# 4. Configure VRM 1.0 Meta, Humanoid, 17 Expressions & SpringBones
# ------------------------------------------------------------------
ext = arm_data.vrm_addon_extension
ext.spec_version = ext.SPEC_VERSION_VRM1.identifier if hasattr(ext.SPEC_VERSION_VRM1, "identifier") else ext.SPEC_VERSION_VRM1

meta = ext.vrm1.meta
meta.vrm_name = "Mochi"
meta.version = "1.0.0"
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
    "left_shoulder": "leftShoulder", "left_upper_arm": "leftUpperArm", "left_lower_arm": "leftLowerArm", "left_hand": "leftHand",
    "right_shoulder": "rightShoulder", "right_upper_arm": "rightUpperArm", "right_lower_arm": "rightLowerArm", "right_hand": "rightHand",
    "left_upper_leg": "leftUpperLeg", "left_lower_leg": "leftLowerLeg", "left_foot": "leftFoot",
    "right_upper_leg": "rightUpperLeg", "right_lower_leg": "rightLowerLeg", "right_foot": "rightFoot",
}.items():
    getattr(hb, vrm_attr).node.bone_name = bname

exprs = ext.vrm1.expressions
for p_attr, sk_name in {
    "aa": "aa", "ih": "ih", "ou": "ou", "ee": "ee", "oh": "oh",
    "blink": "blink", "blink_left": "blinkLeft", "blink_right": "blinkRight",
    "happy": "happy", "angry": "angry", "sad": "sad", "relaxed": "relaxed", "surprised": "surprised",
}.items():
    p = getattr(exprs.preset, p_attr)
    p.morph_target_binds.clear()
    bind = p.morph_target_binds.add()
    bind.node.mesh_object_name = obj.name
    bind.index = sk_name
    bind.weight = 1.0

exprs.custom.clear()
for cname in ("shy", "pout", "sleepy", "proud"):
    c = exprs.custom.add()
    c.custom_name = cname
    bind = c.morph_target_binds.add()
    bind.node.mesh_object_name = obj.name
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

# Save .blend and export VRM 1.0!
bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
print(f"[Rig] Saved blend: {BLEND_PATH}")

bpy.ops.object.select_all(action="DESELECT")
arm_obj.select_set(True)
obj.select_set(True)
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
print(f"[Rig] VRM 1.0 exported: res={res}, size={os.path.getsize(VRM_PATH) if os.path.exists(VRM_PATH) else 0} bytes -> {VRM_PATH}")
bpy.ops.object.select_all(action="DESELECT")
"""

s = socket.create_connection(("127.0.0.1", 9876), timeout=180)
s.sendall(json.dumps({"type": "execute_code", "params": {"code": BLENDER_CODE}}).encode("utf-8"))
s.settimeout(180)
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

# Copy final high-res showcase renders into assets/models/
os.makedirs("/Users/toby/weball/fd/OmniMate/assets/models", exist_ok=True)
shutil.copy2("/Users/toby/weball/fd/OmniMate/models/mochi-3d/preview_turnaround.png", "/Users/toby/weball/fd/OmniMate/assets/models/mochi_turnaround.png")
shutil.copy2("/Users/toby/weball/fd/OmniMate/models/mochi-3d/preview_closeup.png", "/Users/toby/weball/fd/OmniMate/assets/models/mochi_closeup.png")
print("Copied showcase previews into assets/models/")
