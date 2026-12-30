"""
Strict QA & Showcase Render Suite for Genshin-Style 3D Mochi (Pixiv 167-bone Armature + 58 Studio Blendshapes):
  1. assets/models/mochi_turnaround.png : Natural A-pose Front | 3/4 Left | 3/4 Right | Back
  2. assets/models/mochi_closeup.png    : High-res Genshin-style 3/4 & Front Face Closeup
  3. models/mochi-3d/qa/qa_genshin_expressions_<tag>.png : Basis | aa | blink | happy | pout | surprised
  4. models/mochi-3d/qa/qa_genshin_angles_<tag>.png      : Left 90 | Right 90 | Top 45 | Low 30
  5. models/mochi-3d/qa/qa_genshin_pose_<tag>.png        : Head Tilt | Cheerful Wave | Friendly Nod
"""
import socket
import json
import sys

TAG = sys.argv[1] if len(sys.argv) > 1 else "g1"

BLENDER_CODE = f"""
import os, math, bpy
import numpy as np
from mathutils import Vector, Quaternion

TAG = {TAG!r}
QA_DIR  = "/Users/toby/weball/fd/OmniMate/models/mochi-3d/qa"
OUT_DIR = "/Users/toby/weball/fd/OmniMate/assets/models"
os.makedirs(QA_DIR, exist_ok=True)
os.makedirs(OUT_DIR, exist_ok=True)

arm  = bpy.data.objects.get("Armature")
face = bpy.data.objects.get("Face")
cam  = bpy.data.objects.get("Cam")
scene = bpy.context.scene
assert arm and face and cam, "Armature, Face, and Cam must exist!"

def render_to_arr(pos, target, res_x, res_y, tag):
    cam.location = Vector(pos)
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    tmp = f"/tmp/_gqa_{{tag}}.png"
    scene.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(tmp)
    arr = np.empty(im.size[0] * im.size[1] * 4, dtype=np.float32)
    im.pixels.foreach_get(arr)
    out = arr.reshape((im.size[1], im.size[0], 4))
    bpy.data.images.remove(im)
    os.remove(tmp)
    return out

def save_grid(panels, out_path, cols=None):
    if cols is None:
        comp = np.concatenate(panels, axis=1)
    else:
        rows = [np.concatenate(panels[r:r+cols], axis=1) for r in range(0, len(panels), cols)]
        comp = np.concatenate(rows[::-1], axis=0)
    im = bpy.data.images.new("GQAComp", width=comp.shape[1], height=comp.shape[0], alpha=True)
    im.pixels.foreach_set(comp.ravel())
    im.filepath_raw = out_path
    im.file_format = "PNG"
    im.save()
    bpy.data.images.remove(im)

def set_world_rot(bname, axis_world, deg):
    pb = arm.pose.bones.get(bname)
    if not pb: return
    pb.rotation_mode = "QUATERNION"
    rm = pb.bone.matrix_local.to_3x3()
    local_axis = rm.inverted() @ Vector(axis_world).normalized()
    pb.rotation_quaternion = pb.rotation_quaternion @ Quaternion(local_axis, math.radians(deg))

def reset_all(a_pose=True):
    if face.data.shape_keys:
        for kb in face.data.shape_keys.key_blocks:
            kb.value = 0.0
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = Quaternion((1.0, 0.0, 0.0, 0.0))
    if a_pose:
        # Relax T-pose into cute natural Genshin anime standing A-pose!
        set_world_rot("J_Bip_L_UpperArm", (0, 1, 0), +56)
        set_world_rot("J_Bip_R_UpperArm", (0, 1, 0), -56)
        set_world_rot("J_Bip_L_LowerArm", (0, 0, 1), -12)
        set_world_rot("J_Bip_R_LowerArm", (0, 0, 1), +12)
    bpy.context.view_layer.update()

def set_expr(pairs):
    for kname, val in pairs:
        if kname in face.data.shape_keys.key_blocks:
            face.data.shape_keys.key_blocks[kname].value = val
    bpy.context.view_layer.update()

# 1. Showcase Turnaround (Natural A-Pose: Front | 3/4 Left | 3/4 Right | Back)
reset_all(a_pose=True)
set_expr([("Face_Blendshape.Fcl_MTH_Fun", 0.55)])
turn_shots = [
    ("front",   (0.0, -2.55, 0.68),   (0.0, 0.0, 0.64)),
    ("q_left",  (1.65, -2.00, 0.70),  (0.0, 0.0, 0.64)),
    ("q_right", (-1.65, -2.00, 0.70), (0.0, 0.0, 0.64)),
    ("back",    (0.0, 2.55, 0.68),    (0.0, 0.0, 0.64)),
]
turn_panels = [render_to_arr(p, t, 480, 640, tag) for tag, p, t in turn_shots]
save_grid(turn_panels, os.path.join(OUT_DIR, "mochi_turnaround.png"))

# 2. High-res Closeup (Front + 3/4 side-by-side to prove unmistakable 3D Genshin depth!)
close_front = render_to_arr((0.0, -1.05, 0.99), (0.0, 0.0, 0.97), 720, 720, "close_f")
close_34    = render_to_arr((0.68, -0.88, 1.00), (0.0, 0.0, 0.97), 720, 720, "close_34")
save_grid([close_front, close_34], os.path.join(OUT_DIR, "mochi_closeup.png"))

# 3. 6 Real Studio Blendshape Expressions!
expr_map = [
    ("Basis",     []),
    ("aa",        [("Face_Blendshape.Fcl_MTH_A", 1.0)]),
    ("blink",     [("Face_Blendshape.Fcl_EYE_Close", 1.0)]),
    ("happy",     [("Face_Blendshape.Fcl_EYE_Joy", 1.0), ("Face_Blendshape.Fcl_MTH_Joy", 0.9), ("Face_Blendshape.Fcl_BRW_Joy", 0.8)]),
    ("pout",      [("Face_Blendshape.Fcl_BRW_Angry", 0.65), ("Face_Blendshape.Fcl_MTH_U", 0.45), ("Face_Blendshape.Fcl_MTH_Small", 0.8)]),
    ("surprised", [("Face_Blendshape.Fcl_ALL_Surprised", 1.0)]),
]
expr_panels = []
for ename, pairs in expr_map:
    reset_all(a_pose=True)
    set_expr(pairs)
    expr_panels.append(render_to_arr((0.0, -0.96, 1.02), (0.0, 0.0, 1.00), 440, 440, f"e_{{ename}}"))
save_grid(expr_panels, os.path.join(QA_DIR, f"qa_genshin_expressions_{{TAG}}.png"), cols=3)

# 4. Dead Angles (Pure Left 90 | Pure Right 90 | Top-Down 45 | Low-Angle 30)
reset_all(a_pose=True)
set_expr([("Face_Blendshape.Fcl_MTH_Fun", 0.5)])
angle_shots = [
    ("left90",  (2.55, 0.0, 0.66),   (0.0, 0.0, 0.64)),
    ("right90", (-2.55, 0.0, 0.66),  (0.0, 0.0, 0.64)),
    ("top45",   (0.0, -1.75, 2.15),  (0.0, 0.0, 0.72)),
    ("low30",   (0.50, -2.05, 0.28), (0.0, 0.0, 0.65)),
]
angle_panels = [render_to_arr(p, t, 440, 560, tag) for tag, p, t in angle_shots]
save_grid(angle_panels, os.path.join(QA_DIR, f"qa_genshin_angles_{{TAG}}.png"))

# 5. Dynamic Genshin Poses (Head Tilt | Cheerful Wave | Friendly Nod)
pose_panels = []
reset_all(a_pose=True)
set_world_rot("J_Bip_C_Head", (0, 1, 0), 16)
set_world_rot("J_Bip_C_Head", (0, 0, 1), -8)
set_world_rot("J_Adj_L_FaceEye", (0, 0, 1), -8)
set_world_rot("J_Adj_R_FaceEye", (0, 0, 1), -8)
set_expr([("Face_Blendshape.Fcl_MTH_Fun", 0.75)])
pose_panels.append(render_to_arr((0.0, -2.40, 0.70), (0.0, 0.0, 0.66), 460, 600, "p_tilt"))

reset_all(a_pose=True)
set_world_rot("J_Bip_R_UpperArm", (0, 1, 0), +95)  # lift right arm UP cleanly from A-pose!
set_world_rot("J_Bip_R_UpperArm", (0, 0, 1), +25)
set_world_rot("J_Bip_R_LowerArm", (0, 1, 0), +45)
set_world_rot("J_Bip_C_Head", (0, 1, 0), -8)
set_expr([("Face_Blendshape.Fcl_EYE_Joy", 1.0), ("Face_Blendshape.Fcl_MTH_Joy", 0.9)])
pose_panels.append(render_to_arr((0.0, -2.45, 0.70), (0.0, 0.0, 0.66), 460, 600, "p_wave"))

reset_all(a_pose=True)
set_world_rot("J_Bip_C_Head", (1, 0, 0), +16)
set_world_rot("J_Bip_C_Chest", (1, 0, 0), +6)
set_expr([("Face_Blendshape.Fcl_MTH_Fun", 0.6)])
pose_panels.append(render_to_arr((0.75, -2.25, 0.72), (0.0, 0.0, 0.66), 460, 600, "p_nod"))
save_grid(pose_panels, os.path.join(QA_DIR, f"qa_genshin_pose_{{TAG}}.png"))

# Leave Blender viewport posed in adorable standing A-pose!
reset_all(a_pose=True)
set_expr([("Face_Blendshape.Fcl_MTH_Fun", 0.55)])
cam.location = Vector((0.65, -2.35, 0.72))
cam.rotation_euler = (Vector((0.0, 0.0, 0.66)) - cam.location).to_track_quat("-Z", "Y").to_euler()
print(f"[Genshin QA {{TAG}}] Rendered all 5 verification boards cleanly!")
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
