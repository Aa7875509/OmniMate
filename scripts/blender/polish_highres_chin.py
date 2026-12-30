"""
Step 1: High-precision mesh polishing (95k tris, zero spikes) + smooth round chibi chin
sculpting inside Blender 5.3.1 using volume-preserving CORRECTIVE_SMOOTH & spherical cheek/chin
refinement, then export the polished mesh to models/mochi-3d/mochi_polished_95k.glb.
"""
import socket
import json

BLENDER_CODE = r"""
import os, math, bpy
import numpy as np
from mathutils import Vector

RAW_GLB = "/Users/toby/weball/fd/OmniMate/models/mochi-3d/mochi_triposg_raw.glb"
POLISHED_GLB = "/Users/toby/weball/fd/OmniMate/models/mochi-3d/mochi_polished_95k.glb"

if bpy.context.object and bpy.context.object.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
for col in list(bpy.data.collections):
    bpy.data.collections.remove(col, do_unlink=True)
for bc in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights, bpy.data.images, bpy.data.armatures):
    for b in list(bc):
        if b.users == 0:
            bc.remove(b, do_unlink=True)

bpy.ops.import_scene.gltf(filepath=RAW_GLB)
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
bpy.ops.object.select_all(action="DESELECT")
for m in meshes:
    m.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
obj = bpy.context.active_object
obj.name = "Mochi_HighRes"
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# 0. Remove any tiny disconnected Marching Cubes floating dust specs (keep ONLY main body island!)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.separate(type="LOOSE")
bpy.ops.object.mode_set(mode="OBJECT")
parts = sorted([o for o in bpy.data.objects if o.type == "MESH"], key=lambda o: len(o.data.vertices), reverse=True)
obj = parts[0]
for dust in parts[1:]:
    print(f"[Polish] Removing floating dust fragment: {dust.name} ({len(dust.data.vertices)} verts)")
    bpy.data.objects.remove(dust, do_unlink=True)
obj.name = "Mochi_HighRes"
bpy.ops.object.select_all(action="DESELECT")
obj.select_set(True)
bpy.context.view_layer.objects.active = obj

# Normalize to exact 1.20m height, feet on Z=0, centered symmetrically on body core X/Y (facing -Y)
coords = np.array([v.co[:] for v in obj.data.vertices], dtype=np.float32)
mins, maxs = coords.min(axis=0), coords.max(axis=0)
scale = 1.20 / max(maxs[2] - mins[2], 1e-5)
# Use torso/head core vertices (excluding outstretched fingertips) for dead-center X alignment
core_mask = (coords[:, 2] >= mins[2] + 0.15 * (maxs[2] - mins[2])) & (coords[:, 2] <= mins[2] + 0.85 * (maxs[2] - mins[2]))
cx = float(np.median(coords[core_mask, 0]))
cy = float(np.median(coords[core_mask, 1]))
z0 = float(mins[2])
for v in obj.data.vertices:
    v.co = Vector(((v.co.x - cx) * scale, (v.co.y - cy) * scale, (v.co.z - z0) * scale))
obj.data.update()

# 1. High-precision collapse decimate from 839k -> ~95k crisp triangles (keeps ultra-high detail!)
ratio = 95000.0 / max(len(obj.data.polygons), 1)
if ratio < 0.99:
    dec = obj.modifiers.new("Decimate", "DECIMATE")
    dec.decimate_type = "COLLAPSE"
    dec.ratio = ratio
    bpy.ops.object.modifier_apply(modifier=dec.name)

# 2. Global volume-preserving Smooth (eliminates Marching Cubes micro-lumps with ZERO needle spikes!)
cs = obj.modifiers.new("CorrectiveSmooth", "CORRECTIVE_SMOOTH")
cs.factor = 0.55
cs.iterations = 10
cs.smooth_type = "LENGTH_WEIGHTED"
bpy.ops.object.modifier_apply(modifier=cs.name)

# 3. Dedicated Face & Chin Roundness Polish:
#    Create a soft vertex group over the front cheeks + chin + jawline so we smooth & round
#    the chin into a silky, plump, adorable chibi apple-face curve (no flat/jagged chin!).
mesh = obj.data
vg_face = obj.vertex_groups.new(name="FaceChinSmooth")
vg_chin = obj.vertex_groups.new(name="ChinRound")
for v in mesh.vertices:
    vx, vy, vz = v.co.x, v.co.y, v.co.z
    # Front face + lower cheeks + chin + neck join
    if vy < -0.02 and 0.755 <= vz <= 0.975 and abs(vx) <= 0.175:
        w = math.exp(-((vx / 0.135) ** 2 + ((vz - 0.855) / 0.088) ** 2))
        if w > 0.05:
            vg_face.add([v.index], float(min(1.0, w * 1.4)), "REPLACE")
    # Chin & lower jaw curve specifically (Z in [0.765, 0.845])
    if vy < -0.03 and 0.765 <= vz <= 0.850 and abs(vx) <= 0.135:
        wc = math.exp(-((vx / 0.095) ** 2 + ((vz - 0.805) / 0.036) ** 2))
        if wc > 0.05:
            vg_chin.add([v.index], float(min(1.0, wc * 1.5)), "REPLACE")

# Extra silky smooth on face & chin (erases every lump/flat spot on cheeks, chin & under-chin!)
sm_face = obj.modifiers.new("SmoothFace", "SMOOTH")
sm_face.factor = 0.72
sm_face.iterations = 20
sm_face.vertex_group = "FaceChinSmooth"
bpy.ops.object.modifier_apply(modifier=sm_face.name)

# Gently plump & round the lower chin arc smoothly into a silky U-curve apple-face!
chin_center = Vector((0.0, -0.018, 0.884))
for v in mesh.vertices:
    vx, vy, vz = v.co.x, v.co.y, v.co.z
    if vy < -0.02 and 0.755 <= vz <= 0.860 and abs(vx) <= 0.145:
        w = math.exp(-((vx / 0.112) ** 2 + ((vz - 0.802) / 0.040) ** 2))
        d = v.co - chin_center
        # Smooth plump chibi apple-chin ellipsoid
        en = math.sqrt((d.x / 0.160) ** 2 + (d.y / 0.144) ** 2 + (d.z / 0.126) ** 2)
        if en > 1e-4:
            target = chin_center + d / en
            blend = 0.45 * w
            v.co = v.co.lerp(target, blend)
mesh.update()

# Final silky smoothing on chin & jaw underside
sm_chin = obj.modifiers.new("SmoothChinFinal", "SMOOTH")
sm_chin.factor = 0.65
sm_chin.iterations = 14
sm_chin.vertex_group = "ChinRound"
bpy.ops.object.modifier_apply(modifier=sm_chin.name)

obj.vertex_groups.clear()
mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
mesh.update()

print(f"[Polish] Final high-precision mesh: verts={len(mesh.vertices)}, tris={len(mesh.polygons)}")

bpy.ops.object.select_all(action="DESELECT")
obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=POLISHED_GLB, export_format="GLB", use_selection=True)
print(f"[Polish] Exported: {POLISHED_GLB}")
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
