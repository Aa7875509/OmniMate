"""
Import textured Mochi GLB into live Blender 5.3.1 via BlenderMCP, apply anime MToon 1.0
shading + warm studio lighting + rim light, frame live viewport, and render
(1) 4-angle turnaround (Front | 3/4 Left | 3/4 Right | Back)
(2) High-res face & upper-body close-up
for strict visual self-inspection!
"""
import socket
import json

BLENDER_CODE = r"""
import os, math, bpy
import numpy as np
from mathutils import Vector, Euler

GLB_PATH = "/Users/toby/weball/fd/OmniMate/models/mochi-3d/mochi_textured.glb"
TEX_PATH = "/Users/toby/weball/fd/OmniMate/models/mochi-3d/mochi_albedo_2k.png"
TURN_OUT = "/Users/toby/weball/fd/OmniMate/models/mochi-3d/preview_turnaround.png"
FACE_OUT = "/Users/toby/weball/fd/OmniMate/models/mochi-3d/preview_closeup.png"

def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(srgb_to_linear(int(h[i:i+2], 16) / 255.0) for i in (0, 2, 4))

def hex_rgba(h, a=1.0):
    r, g, b = hex_rgb(h)
    return (r, g, b, a)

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

bpy.ops.import_scene.gltf(filepath=GLB_PATH)
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
bpy.ops.object.select_all(action="DESELECT")
for m in meshes:
    m.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
obj = bpy.context.active_object
obj.name = "Mochi_Body"
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# Ensure UV layer named UVMap & smooth normals
if obj.data.uv_layers:
    obj.data.uv_layers[0].name = "UVMap"
obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
obj.data.update()

# Load 2K anime texture cleanly and pack
tex_img = bpy.data.images.load(TEX_PATH, check_existing=False)
tex_img.name = "Mochi_Albedo_2K"
tex_img.pack()

# Build crisp Anime MToon 1.0 material (bright pastel lit, soft peach-warm shade, delicate cocoa outline, soft sakura rim!)
mat = bpy.data.materials.new("Mochi_MToon")
mat.use_nodes = True
m1 = mat.vrm_addon_extension.mtoon1
m1.enabled = True
m1.alpha_mode = "OPAQUE"
m1.double_sided = False
m1.pbr_metallic_roughness.base_color_factor = (1.0, 1.0, 1.0, 1.0)
m1.pbr_metallic_roughness.base_color_texture.index.source = tex_img

mt = m1.extensions.vrmc_materials_mtoon
mt.shade_color_factor = hex_rgb("#F4DDD9")
mt.shade_multiply_texture.index.source = tex_img
mt.shading_shift_factor = -0.18
mt.shading_toony_factor = 0.72
mt.gi_equalization_factor = 0.92
# Subtle sakura-pink anime rim light!
mt.parametric_rim_color_factor = hex_rgb("#FFD8E4")
mt.parametric_rim_fresnel_power_factor = 3.5
mt.parametric_rim_lift_factor = 0.10
mt.rim_lighting_mix_factor = 0.35
# Delicate warm cocoa brown anime outline (never harsh black!)
mt.outline_width_mode = "worldCoordinates"
mt.outline_width_factor = 0.0009
mt.outline_color_factor = hex_rgb("#6A4B4E")
mt.outline_lighting_mix_factor = 0.55

# Make Blender EEVEE viewport/render match luminous anime figure look (soft unlit-weighted Principled mix)
nt = mat.node_tree
bsdf = None
for n in nt.nodes:
    if n.type == "BSDF_PRINCIPLED":
        bsdf = n
        break
if bsdf:
    bsdf.inputs["Roughness"].default_value = 0.88
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.10
    # Gentle self-illumination keeps pastel anime colors clean without blowing out highlights!
    if "Emission Strength" in bsdf.inputs:
        bsdf.inputs["Emission Strength"].default_value = 0.22
        for l in bsdf.inputs["Base Color"].links:
            nt.links.new(l.from_socket, bsdf.inputs["Emission Color"])

obj.data.materials.clear()
obj.data.materials.append(mat)

# Soft dreamy warm-pastel studio backdrop (gently darker warm taupe-cream so cream hair/collar POP!)
scene = bpy.context.scene
scene.view_settings.view_transform = "Standard"
scene.view_settings.exposure = -0.14
world = bpy.data.worlds.new("Mochi_Studio")
scene.world = world
world.use_nodes = True
wnt = world.node_tree
wnt.nodes.clear()
out_w = wnt.nodes.new("ShaderNodeOutputWorld")
bg = wnt.nodes.new("ShaderNodeBackground")
bg.inputs["Color"].default_value = hex_rgba("#EFE5DF")
bg.inputs["Strength"].default_value = 0.82
wnt.links.new(bg.outputs["Background"], out_w.inputs["Surface"])

for name, loc, rot, energy, color in (
    ("KeyLight", (1.3, -2.3, 1.90), (60, 0, 28), 115, "#FFF6EE"),
    ("FillLight", (-1.8, -1.9, 1.25), (76, 0, -40), 55, "#F2F7FF"),
    ("RimLight", (0.2, 2.0, 1.75), (118, 0, 174), 105, "#FFC8DA"),
):
    ld = bpy.data.lights.new(name, "AREA")
    ld.energy = energy
    ld.size = 2.6
    ld.color = hex_rgb(color)
    lo = bpy.data.objects.new(name, ld)
    lo.location = loc
    lo.rotation_euler = Euler(tuple(math.radians(a) for a in rot))
    scene.collection.objects.link(lo)

cam_d = bpy.data.cameras.new("Cam")
cam_d.lens = 60
cam = bpy.data.objects.new("Cam", cam_d)
scene.collection.objects.link(cam)
scene.camera = cam

for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
    try:
        scene.render.engine = eng
        break
    except Exception:
        pass

scene.render.image_settings.file_format = "PNG"

def render_panel(pos, target, res_x, res_y, out_path):
    cam.location = Vector(pos)
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)

# 1. 4-angle turnaround: Front | 3/4 Front-Left | 3/4 Front-Right | Back
shots = [
    ("front", (0.0, -2.55, 0.62), (0.0, 0.0, 0.60)),
    ("3qL",   (1.22, -2.24, 0.66), (0.0, 0.0, 0.61)),
    ("3qR",   (-1.22, -2.24, 0.66), (0.0, 0.0, 0.61)),
    ("back",  (0.0, 2.55, 0.62), (0.0, 0.0, 0.60)),
]
panels = []
for tag, pos, tgt in shots:
    tmp = f"/tmp/_mochi_t_{tag}.png"
    render_panel(pos, tgt, 460, 620, tmp)
    im = bpy.data.images.load(tmp)
    arr = np.empty(im.size[0] * im.size[1] * 4, dtype=np.float32)
    im.pixels.foreach_get(arr)
    panels.append(arr.reshape((im.size[1], im.size[0], 4)))
    bpy.data.images.remove(im)
    os.remove(tmp)

comp = np.concatenate(panels, axis=1)
out_im = bpy.data.images.new("MochiTurn", width=comp.shape[1], height=comp.shape[0], alpha=True)
out_im.pixels.foreach_set(comp.ravel())
out_im.filepath_raw = TURN_OUT
out_im.file_format = "PNG"
out_im.save()
bpy.data.images.remove(out_im)

# 2. High-res Face & Upper-Body Close-Up (Front + 3/4)
c_panels = []
for tag, pos, tgt in (
    ("c_front", (0.0, -1.25, 0.88), (0.0, 0.0, 0.85)),
    ("c_3q",    (0.55, -1.12, 0.90), (0.0, 0.0, 0.85)),
):
    tmp = f"/tmp/_mochi_{tag}.png"
    render_panel(pos, tgt, 640, 640, tmp)
    im = bpy.data.images.load(tmp)
    arr = np.empty(im.size[0] * im.size[1] * 4, dtype=np.float32)
    im.pixels.foreach_get(arr)
    c_panels.append(arr.reshape((im.size[1], im.size[0], 4)))
    bpy.data.images.remove(im)
    os.remove(tmp)

c_comp = np.concatenate(c_panels, axis=1)
out_c = bpy.data.images.new("MochiClose", width=c_comp.shape[1], height=c_comp.shape[0], alpha=True)
out_c.pixels.foreach_set(c_comp.ravel())
out_c.filepath_raw = FACE_OUT
out_c.file_format = "PNG"
out_c.save()
bpy.data.images.remove(out_c)

# Frame live viewport in Material Preview so user sees her live!
for window in bpy.context.window_manager.windows:
    for area in window.screen.areas:
        if area.type == "VIEW_3D":
            for space in area.spaces:
                if space.type == "VIEW_3D":
                    space.shading.type = "MATERIAL"
                    space.shading.use_scene_lights = True
                    space.shading.use_scene_world = True
                    if space.region_3d:
                        space.region_3d.view_location = Vector((0.0, 0.0, 0.62))
                        space.region_3d.view_distance = 2.25
                        space.region_3d.view_rotation = Euler((math.radians(84), 0, math.radians(15))).to_quaternion()

print("DONE rendering turnaround & closeup!")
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
