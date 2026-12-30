"""
Strict QA visual inspection of Mochi VRM in Blender 5.3.1:
  1. qa_angles.png      : Pure Left 90° | Pure Right 90° | Top-Down 45° | Low-Angle Chin/Skirt
  2. qa_expressions.png : Face close-up of Basis | aa=1 | blink=1 | happy=1 | pout=1 | surprised=1
  3. qa_pose_rig.png    : Pose stress test: Head tilt 20° | Cheerful right-arm wave | Head nod 18° + eye lookAt
  4. assets/models/mochi_turnaround.png : Front | 3/4 Left | 3/4 Right | Back showcase
  5. assets/models/mochi_closeup.png    : High-res front face & upper body showcase
"""
import socket
import json
import sys

ROUND_TAG = sys.argv[1] if len(sys.argv) > 1 else "r1"

BLENDER_CODE = f"""
import os, math, bpy
import numpy as np
from mathutils import Vector, Euler, Quaternion

ROUND_TAG = {ROUND_TAG!r}
QA_DIR = "/Users/toby/weball/fd/OmniMate/models/mochi-3d/qa"
OUT_DIR = "/Users/toby/weball/fd/OmniMate/assets/models"
os.makedirs(QA_DIR, exist_ok=True)
os.makedirs(OUT_DIR, exist_ok=True)

body = bpy.data.objects.get("Mochi_Body")
face = bpy.data.objects.get("Mochi_FaceRig")
eye_l = bpy.data.objects.get("Mochi_Eye_L")
eye_r = bpy.data.objects.get("Mochi_Eye_R")
arm  = bpy.data.objects.get("Mochi_Armature")
cam  = bpy.data.objects.get("Cam")
scene = bpy.context.scene
assert body and arm and cam, "Mochi_Body, Mochi_Armature, and Cam must exist in scene"

sk_objs = [o for o in (face, eye_l, eye_r, body) if o and o.data.shape_keys]

def render_to_arr(pos, target, res_x, res_y, tag):
    cam.location = Vector(pos)
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    tmp = f"/tmp/_qa_{{tag}}.png"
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
        rows = []
        for r in range(0, len(panels), cols):
            rows.append(np.concatenate(panels[r:r+cols], axis=1))
        comp = np.concatenate(rows[::-1], axis=0)
    im = bpy.data.images.new("QAComp", width=comp.shape[1], height=comp.shape[0], alpha=True)
    im.pixels.foreach_set(comp.ravel())
    im.filepath_raw = out_path
    im.file_format = "PNG"
    im.save()
    bpy.data.images.remove(im)

def reset_pose_and_keys():
    for o in sk_objs:
        for kb in o.data.shape_keys.key_blocks:
            kb.value = 0.0
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = Quaternion((1.0, 0.0, 0.0, 0.0))
    bpy.context.view_layer.update()

def set_world_rot(bone_name, axis_world, angle_deg):
    pb = arm.pose.bones[bone_name]
    pb.rotation_mode = "QUATERNION"
    # Convert world rotation axis into bone's rest-space local axis!
    rest_mat = pb.bone.matrix_local.to_3x3()
    local_axis = rest_mat.inverted() @ Vector(axis_world).normalized()
    pb.rotation_quaternion = pb.rotation_quaternion @ Quaternion(local_axis, math.radians(angle_deg))

reset_pose_and_keys()

# 1. Dead-angle QA (Pure Left 90 | Pure Right 90 | Top-Down 45 | Low-Angle Chin/Skirt)
angle_shots = [
    ("left90",  (2.45, 0.0, 0.63),   (0.0, 0.0, 0.61)),
    ("right90", (-2.45, 0.0, 0.63),  (0.0, 0.0, 0.61)),
    ("top45",   (0.0, -1.65, 2.05),  (0.0, 0.0, 0.72)),
    ("low30",   (0.45, -1.95, 0.25), (0.0, 0.0, 0.62)),
]
angle_panels = [render_to_arr(p, t, 460, 580, tag) for tag, p, t in angle_shots]
save_grid(angle_panels, os.path.join(QA_DIR, f"qa_angles_{{ROUND_TAG}}.png"))
save_grid(angle_panels, os.path.join(QA_DIR, "qa_angles.png"))

# 2. Expression & Viseme Deformation QA (6-panel 2x3 grid of face close-ups!)
expr_tests = ["Basis", "aa", "blink", "happy", "pout", "surprised"]
expr_panels = []
for ename in expr_tests:
    reset_pose_and_keys()
    if ename != "Basis":
        for o in sk_objs:
            if ename in o.data.shape_keys.key_blocks:
                o.data.shape_keys.key_blocks[ename].value = 1.0
    bpy.context.view_layer.update()
    expr_panels.append(render_to_arr((0.0, -1.08, 0.88), (0.0, 0.0, 0.865), 460, 460, f"expr_{{ename}}"))
save_grid(expr_panels, os.path.join(QA_DIR, f"qa_expressions_{{ROUND_TAG}}.png"), cols=3)
save_grid(expr_panels, os.path.join(QA_DIR, "qa_expressions.png"), cols=3)

# 3. Rig & Pose Stress Test (Head tilt 20° + eye look | Cheerful right-arm wave | Head nod 18°)
pose_panels = []

# Pose A: Curious head tilt 18 deg + slight happy smile + subtle eye glance
reset_pose_and_keys()
set_world_rot("head", (0, 1, 0), 18)
set_world_rot("head", (0, 0, 1), -6)
set_world_rot("ahoge_1", (0, 1, 0), 14)
set_world_rot("leftEye", (0, 0, 1), -7)
set_world_rot("rightEye", (0, 0, 1), -7)
bpy.context.view_layer.update()
pose_panels.append(render_to_arr((0.0, -2.25, 0.66), (0.0, 0.0, 0.64), 480, 600, "pose_tilt"))

# Pose B: Cheerful wave greeting (raise RIGHT arm UP around world +Y axis by +65 deg + elbow bend up!)
reset_pose_and_keys()
set_world_rot("rightUpperArm", (0, 1, 0), +62)   # lifts right arm (-X,-Z) UP toward (-X,+Z)!
set_world_rot("rightUpperArm", (0, 0, 1), +18)   # angles slightly forward toward viewer!
set_world_rot("rightLowerArm", (0, 1, 0), +40)   # bends forearm cheerfully upward to wave!
set_world_rot("head", (0, 1, 0), -8)
for o in sk_objs:
    if "happy" in o.data.shape_keys.key_blocks:
        o.data.shape_keys.key_blocks["happy"].value = 1.0
bpy.context.view_layer.update()
pose_panels.append(render_to_arr((0.0, -2.35, 0.65), (0.0, 0.0, 0.62), 480, 600, "pose_wave"))

# Pose C: Friendly nod (head pitch DOWN +16 deg + chest +5 deg)
reset_pose_and_keys()
set_world_rot("head", (1, 0, 0), +16)
set_world_rot("chest", (1, 0, 0), +5)
bpy.context.view_layer.update()
pose_panels.append(render_to_arr((0.65, -2.15, 0.66), (0.0, 0.0, 0.63), 480, 600, "pose_nod"))

save_grid(pose_panels, os.path.join(QA_DIR, f"qa_pose_rig_{{ROUND_TAG}}.png"))
save_grid(pose_panels, os.path.join(QA_DIR, "qa_pose_rig.png"))

# 4. High-res showcase turnaround (Front | 3/4 Left | 3/4 Right | Back) & Closeup
reset_pose_and_keys()
turn_shots = [
    ("front",   (0.0, -2.45, 0.64),   (0.0, 0.0, 0.61)),
    ("q_left",  (1.55, -1.95, 0.64),  (0.0, 0.0, 0.61)),
    ("q_right", (-1.55, -1.95, 0.64), (0.0, 0.0, 0.61)),
    ("back",    (0.0, 2.45, 0.64),    (0.0, 0.0, 0.61)),
]
turn_panels = [render_to_arr(p, t, 480, 640, tag) for tag, p, t in turn_shots]
save_grid(turn_panels, os.path.join(OUT_DIR, "mochi_turnaround.png"))

close_arr = render_to_arr((0.0, -1.25, 0.85), (0.0, 0.0, 0.83), 900, 900, "closeup")
save_grid([close_arr], os.path.join(OUT_DIR, "mochi_closeup.png"))

# Restore clean neutral pose in live Blender viewport
reset_pose_and_keys()
cam.location = Vector((0.0, -2.45, 0.64))
cam.rotation_euler = (Vector((0.0, 0.0, 0.61)) - cam.location).to_track_quat("-Z", "Y").to_euler()

vrm_sz = os.path.getsize(os.path.join(OUT_DIR, "mochi_v1.vrm"))
tot_tris = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
tot_verts = sum(len(o.data.vertices) for o in bpy.data.objects if o.type == "MESH")
sk_count = len(face.data.shape_keys.key_blocks) - 1 if (face and face.data.shape_keys) else 0
print(f"[QA METRICS {{ROUND_TAG}}] total_tris={{tot_tris}}, total_verts={{tot_verts}}, face_expr_keys={{sk_count}}, vrm_MB={{vrm_sz/1048576:.2f}}")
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
