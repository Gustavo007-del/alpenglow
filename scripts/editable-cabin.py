"""Build blender/Cabin.blend with Blender -b --factory-startup -P scripts/editable-cabin.py."""
from collections import defaultdict
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy
import numpy as np
from mathutils import Vector


if not bpy.app.background:
    raise RuntimeError("Use a separate background Blender process.")

# cabin.py runs its GLB export at module scope. Load only its definitions so the
# web asset is never written. Reuse its random seed, original quads and AO bake.
source = Path(__file__).resolve().with_name("cabin.py")
definitions, marker, _ = source.read_text(encoding="utf-8").partition("\ndef preview():")
if not marker or "bpy.ops.export_scene" in definitions:
    raise RuntimeError("Check the definition boundary in cabin.py before rebuilding.")
hut = {"__file__": str(source), "__name__": "cabin_generator"}
exec(compile(definitions, str(source), "exec"), hut)
scene = bpy.context.scene
scene.name = "Alpenglow | Cabin"
scene.unit_settings.system = 'METRIC'
parts = bpy.data.collections.new("Cabin")
scene.collection.children.link(parts)


def part_name(stage, mid, span):
    side = "left" if mid.x < 0 else "right"
    if stage == "foundation":
        return "Foundation" if mid.z < 0 else "Wall backing"
    if stage == "walls":
        if abs(mid.x) < 2:
            return "Front gable" if mid.y < 0 else "Rear gable"
        if -1.3 < mid.y < .2 and abs(span.y) < 1.5:
            return "Vent " + side
        return "Wall " + side
    if stage == "doors":
        if 0 < abs(mid.x) < .1:
            return "Door latch"
        if mid.x == 0 or abs(mid.x) > 1.58:
            return "Door frame"
        return "Door " + side
    return {"logs": "Logs ", "roof": "Roof frame ", "log_supports": "Log supports "}[stage] + side


def generate():
    # Track each piece while creating it. The upper surfaces of the tiles and
    # the ridge caps are emitted directly between calls to the timber helpers.
    faces = hut["faces"]
    groups = defaultdict(list)
    cursor = 0

    def track(builder):
        def add(a, b, *args, **kwargs):
            nonlocal cursor
            mid = (Vector(a) + Vector(b)) * .5
            start = len(faces)
            if cursor != start:
                assert stage == "roof"
                key = "Roof tiles left" if mid.x < 0 else "Roof tiles right"
                groups[key].append(slice(cursor, start))
            builder(a, b, *args, **kwargs)
            cursor = len(faces)
            key = part_name(stage, mid, Vector(b) - Vector(a))
            groups[key].append(slice(start, cursor))
        return add

    for helper in ("beam", "ring"):
        hut[helper] = track(hut[helper])
    for stage in ("foundation", "walls", "doors", "logs", "roof", "log_supports"):
        hut[stage]()
        if cursor != len(faces):
            assert stage == "roof"
            groups["Ridge caps"].append(slice(cursor, len(faces)))
            cursor = len(faces)
    return groups


def materials(folder):
    mat = hut["create_atlas"](folder)
    mat.name = "Cabin • Terracotta"
    nodes = mat.node_tree.nodes
    layout = {"OUTPUT_MATERIAL": (650, 180), "BSDF_PRINCIPLED": (270, 180),
              "MIX_RGB": (-10, 180), "VERTEX_COLOR": (-430, 70), "NORMAL_MAP": (-10, -260)}
    for node in nodes:
        if node.type == "TEX_IMAGE":
            image = node.image
            normal = image.colorspace_settings.name == "Non-Color"
            node.location = (-520, -260 if normal else 450)
            image.pack()
            image.filepath = "//textures/Cabin-" + ("normal.jpg" if normal else "albedo.jpg")
            image.packed_files[0].filepath = image.filepath
            nodes.active = node if not normal else nodes.active
        else:
            node.location = layout[node.type]
    for variant in ("Blue", "Slate"):
        alt = mat.copy()
        alt.name = "Cabin • " + variant
        alt.use_fake_user = True
        color = next(n for n in alt.node_tree.nodes if n.type == 'VERTEX_COLOR')
        color.layer_name = variant + " roof"
    return mat


def build_part(name, slices, mat, uvs, layers):
    # The web generator makes a separate vertex for every face corner. Weld
    # coincident points within each piece, leaving UVs and colors on corners.
    positions, faces, corners = [], [], []
    for section in slices:
        indices = {}
        for face in hut["faces"][section]:
            polygon = []
            for corner in face:
                point = tuple(hut["verts"][corner])
                if point not in indices:
                    indices[point] = len(positions)
                    positions.append(point)
                polygon.append(indices[point])
            corners.extend(face)
            faces.append(polygon)
    xyz = np.asarray(positions, dtype=np.float32)
    origin = (xyz.max(axis=0) + xyz.min(axis=0)) * .5
    if name in ("Door left", "Door right"):
        origin = (-1.55 if name == "Door left" else 1.55, -3.135, .08)
    mesh = bpy.data.meshes.new("Cabin • " + name)
    mesh.from_pydata((xyz - origin).tolist(), [], faces)
    mesh.materials.append(mat)
    uv = mesh.uv_layers.new(name="UVMap")
    uv.data.foreach_set("uv", uvs[corners].ravel())
    for label, colors in layers.items():
        attr = mesh.color_attributes.new(name=label, type='FLOAT_COLOR', domain='CORNER')
        attr.data.foreach_set("color", colors[corners].ravel())
    mesh.color_attributes.active_color_index = 0
    mesh.color_attributes.render_color_index = 0
    mesh.update()
    obj = bpy.data.objects.new(mesh.name, mesh)
    parts.objects.link(obj)
    obj.location = origin


with TemporaryDirectory() as temp:
    clay = materials(Path(temp))
groups = generate()
assembled = hut["assemble"](clay)
raw = assembled.data
base = np.empty((len(raw.loops), 4), dtype=np.float32)
raw.color_attributes['Color'].data.foreach_get("color", base.ravel())
uvs = np.asarray(hut["uvs"], dtype=np.float32)
layers = {"Color": base}
# Match src/forest.js in Blender's Z-up system with glTF's V axis reversed.
mask = (np.asarray(hut["verts"])[:, 2] > 2.25) & (uvs[:, 1] < .25)
for label, tint in (("Blue roof", (.38, .67, .96)), ("Slate roof", (.56, .65, .67))):
    layers[label] = base.copy()
    layers[label][mask, :3] *= tint
for name, slices in groups.items():
    build_part(name, slices, clay, uvs, layers)
assert sum(len(obj.data.polygons) for obj in parts.objects) == len(raw.polygons)
bpy.data.objects.remove(assembled, do_unlink=True)
bpy.data.meshes.remove(raw)

scene.world = bpy.data.worlds.new("Cabin sky")
scene.world.color = (.53, .61, .74)
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == 'VIEW_3D':
            space = area.spaces.active
            space.shading.type = 'MATERIAL'
            space.shading.studio_light = 'forest.exr'
            view = space.region_3d
            view.view_location = Vector((0, 0, 1.50))
            view.view_rotation = Vector((-11.4, 12.9, -6.18)).to_track_quat('-Z', 'Y')
            view.view_distance = 13.6
            space.overlay.show_floor = False
            space.overlay.show_axis_x = space.overlay.show_axis_y = False
            space.overlay.show_cursor = False
bpy.context.view_layer.update()
out = source.parents[1] / "blender" / "Cabin.blend"
out.parent.mkdir(exist_ok=True)
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(out), compress=True)
