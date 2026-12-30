"""
Import raw TripoSG GLB into live Blender 5.3.1 via BlenderMCP, normalize scale/origin,
and render a 4-view clay turnaround to inspect orientation & sculpt quality before 2K texture projection.
"""
import socket
import json
import sys

BLENDER_CODE = r"""
import os, math, bpy
import numpy as np
from mathutils import Vector, Euler

RAW_GLB = "/Users/toby/weball/fd/OmniMate/models/mochi-3d/mochi_triposg_raw.glb"
OUT_IMG = "/Users/toby/weball/fd/OmniMate/models/mochi-3d/clay_inspect.png"

if bpy.context.object and bpy.context.object.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
for col in list(bpy.data.collections):
    bpy.data.collections.remove(col, do_unlink=True)
for bc in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights, bpy.data.images):
    for b in list(bc):
        if b.users == 0:
            bc.remove(b, do_unlink=True)

bpy.ops.import_scene.gltf(filepath=RAW_GLB)
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
print("Imported meshes:", [(m.name, len(m.data.vertices), len(m.data.polygons)) for m in meshes])

bpy.ops.object.select_all(action="DESELECT")
for m in meshes:
    m.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
obj = bpy.context.active_object
obj.name = "Mochi_Sculpt"

# Apply transforms and normalize height to 1.20m resting on Z=0
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
coords = np.array([v.co[:] for v in obj.data.vertices], dtype=np.float32)
mins = coords.min(axis=0)
maxs = coords.max(axis=0)
spans = maxs - mins
print("Raw bbox mins:", mins.tolist(), "maxs:", maxs.tolist(), "spans:", spans.tolist())

# Center X, Y and put min Z at 0, scale height (Z) to 1.20m
scale = 1.20 / max(spans[2], 1e-5)
cx = (mins[0] + maxs[0]) * 0.5
cy = (mins[1] + maxs[1]) * 0.5
z0 = mins[2]
for v in obj.data.vertices:
    v.co = Vector(((v.co.x - cx) * scale, (v.co.y - cy) * scale, (v.co.z - z0) * scale))
obj.data.update()
vals = [True] * len(obj.data.polygons)
obj.data.polygons.foreach_set("use_smooth", vals)
obj.data.update()

# Warm clay preview material
mat = bpy.data.materials.new("ClayMat")
mat.use_nodes = True
bsdf = mat.node_tree.nodes.get("Principled BSDF")
if bsdf:
    bsdf.inputs["Base Color"].default_value = (0.94, 0.86, 0.82, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.45
obj.data.materials.clear()
obj.data.materials.append(mat)

# Studio lighting
scene = bpy.context.scene
scene.view_settings.view_transform = "Standard"
world = bpy.data.worlds.new("StudioWorld")
scene.world = world
world.use_nodes = True
nt = world.node_tree
nt.nodes.clear()
out_w = nt.nodes.new("ShaderNodeOutputWorld")
bg = nt.nodes.new("ShaderNodeBackground")
bg.inputs["Color"].default_value = (0.95, 0.92, 0.90, 1.0)
bg.inputs["Strength"].default_value = 0.65
nt.links.new(bg.outputs["Background"], out_w.inputs["Surface"])

for name, loc, rot, energy in (
    ("Key", (1.6, -2.2, 2.0), (55, 0, 35), 220),
    ("Fill", (-2.0, -1.6, 1.3), (72, 0, -48), 95),
    ("Rim", (0.0, 2.1, 1.7), (115, 0, 180), 140),
):
    ld = bpy.data.lights.new(name, "AREA")
    ld.energy = energy
    ld.size = 2.4
    lo = bpy.data.objects.new(name, ld)
    lo.location = loc
    lo.rotation_euler = Euler(tuple(math.radians(a) for a in rot))
    scene.collection.objects.link(lo)

cam_d = bpy.data.cameras.new("Cam")
cam_d.lens = 55
cam = bpy.data.objects.new("Cam", cam_d)
scene.collection.objects.link(cam)
scene.camera = cam

for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
    try:
        scene.render.engine = eng
        break
    except Exception:
        pass

scene.render.resolution_x = 420
scene.render.resolution_y = 560
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"

shots = [
    ("front_negY", (0.0, -2.4, 0.63)),
    ("posX", (2.4, 0.0, 0.63)),
    ("back_posY", (0.0, 2.4, 0.63)),
    ("negX", (-2.4, 0.0, 0.63)),
]
panels = []
for tag, pos in shots:
    cam.location = Vector(pos)
    cam.rotation_euler = (Vector((0, 0, 0.61)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    tmp = f"/tmp/_clay_{tag}.png"
    scene.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(tmp)
    arr = np.empty(im.size[0] * im.size[1] * 4, dtype=np.float32)
    im.pixels.foreach_get(arr)
    panels.append(arr.reshape((im.size[1], im.size[0], 4)))
    bpy.data.images.remove(im)
    os.remove(tmp)

comp = np.concatenate(panels, axis=1)
out_im = bpy.data.images.new("ClayComp", width=comp.shape[1], height=comp.shape[0], alpha=True)
out_im.pixels.foreach_set(comp.ravel())
out_im.filepath_raw = OUT_IMG
out_im.file_format = "PNG"
out_im.save()
bpy.data.images.remove(out_im)
print("Saved clay turnaround:", OUT_IMG)
"""

s = socket.create_connection(("127.0.0.1", 9876), timeout=120)
s.sendall(json.dumps({"type": "execute_code", "params": {"code": BLENDER_CODE}}).encode("utf-8"))
s.settimeout(120)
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
