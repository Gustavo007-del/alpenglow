"""Rebuild blender/Rabbit.blend from the site's rigged rabbit and face details.

Run from the project root with Blender 5.2:
    blender --background --factory-startup --python scripts/editable-rabbit.py
"""
from math import sin
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector


ROOT = Path(__file__).resolve().parents[1]
SCALE = .72 / 1.819  # src/rabbit.js
BODY_FACES = 19128   # scripts/rabbit.py appends one triangle per guard hair


def offset(x, y, z):
    """Convert a local Three.js vector to Blender metres, looking down -Y."""
    return SCALE * Vector((x, -z, y))


def split_coat(body, collection, placement):
    mesh = body.data
    start = mesh.polygons[BODY_FACES].vertices[0]
    assert len(mesh.vertices) - start == (len(mesh.polygons) - BODY_FACES) * 3
    fur = body.copy()
    fur.data = mesh.copy()
    collection.objects.link(fur)
    for obj, label, hairs in [(body, 'Body', False), (fur, 'Guard hairs', True)]:
        obj.name = obj.data.name = 'Rabbit • ' + label
        # Retain the original corner normals, UVs, colour layer and skin weights.
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        discard = [v for v in bm.verts if (v.index < start) == hairs]
        bmesh.ops.delete(bm, geom=discard, context='VERTS')
        bm.to_mesh(obj.data)
        bm.free()
        obj.data.transform(placement)
        obj.data.update()
    assert len(body.data.polygons) == BODY_FACES
    return fur


def shape_rig(rig, placement):
    # glTF stores joint pivots. Give each Blender bone a useful tail for posing
    # while keeping the source rest pivots and all parent relationships.
    rig.name = 'Rabbit'
    rig.data.name = 'Rabbit • Skeleton'
    rig.data.display_type = 'STICK'
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    bones = rig.data.edit_bones
    links = {'Pelvis': 'Chest', 'Chest': 'Head', 'Head': 'Nose'}
    tips = {'Nose': (0, .008, .947), 'Tail': (0, -.63, -.883)}
    for side, sign in [('L', 1), ('R', -1)]:
        for parent, child in [('Ear', 'Tip'), ('Arm', 'Paw'), ('Thigh', 'Hock')]:
            links[parent + side] = child + side
        tips['Tip' + side] = (sign * .32, .872, .46)
        tips['Paw' + side] = (sign * .17, -.85, .61)
        tips['Hock' + side] = (sign * .29, -.85, .07)
    for name, child in links.items():
        bones[name].tail = bones[child].head
    for name, (x, y, z) in tips.items():
        bones[name].tail = (x, -z, y)
    for bone in bones:
        bone.align_roll(Vector((0, 0, 1)))
    bpy.ops.object.mode_set(mode='OBJECT')
    rig.data.transform(placement)
    bpy.context.view_layer.update()


def face_material(name, hex_color, roughness=.5, alpha=1, luminous=False):
    mat = bpy.data.materials.new('Rabbit • ' + name)
    # THREE colour literals are sRGB. Blender sockets take linear values.
    rgb = tuple(((b / 255 + .055) / 1.055) ** 2.4 for b in bytes.fromhex(hex_color))
    mat.diffuse_color = (*rgb, alpha)
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*rgb, 1)
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Alpha'].default_value = alpha
    if luminous:
        shader.inputs['Emission Color'].default_value = (*rgb, 1)
        shader.inputs['Emission Strength'].default_value = 1
    return mat


def add_face(collection, rig):
    def attach(obj, name, mat, bone_name, location):
        # Blender parents at the bone tail. Use the bind pivot for the same
        # local face coordinates and motion as Head.add() and Nose.add().
        obj.name = obj.data.name = 'Rabbit • ' + name
        obj.data.materials.append(mat)
        bone = rig.data.bones[bone_name]
        tail = bone.matrix_local @ Matrix.Translation((0, bone.length, 0))
        obj.parent = rig
        obj.parent_type = 'BONE'
        obj.parent_bone = bone_name
        obj.matrix_parent_inverse = tail.inverted() @ Matrix.Translation(bone.head_local)
        obj.location = location

    eyes = face_material('Eyes', '29181a', roughness=.18)
    glints = face_material('Catchlights', 'ffffec', luminous=True)
    strands = face_material('Whiskers', 'fff4df', alpha=.24)
    for side, sign, y in [('L', 1, .301), ('R', -1, .286)]:
        for glint in (False, True):
            bpy.ops.mesh.primitive_uv_sphere_add(
                segments=8 if glint else 16, ring_count=6 if glint else 12,
                radius=SCALE * (.007 if glint else 1))
            obj = bpy.context.object
            for face in obj.data.polygons:
                face.use_smooth = True
            if glint:
                attach(obj, 'Glint.' + side, glints, 'Head', offset(sign*.182, y+.016, .351))
            else:
                obj.data.transform(Matrix.Diagonal((.04, .029, .047, 1)))
                obj.rotation_euler.z = sign * 1.08
                attach(obj, 'Eye.' + side, eyes, 'Head', offset(sign*.169, y, .325))

        # Each of the site's line strips becomes an editable, tapered spline.
        curve = bpy.data.curves.new('Whiskers', 'CURVE')
        curve.dimensions = '3D'
        curve.bevel_depth = .00062
        curve.bevel_resolution = 2
        for k in range(6):
            spline = curve.splines.new('POLY')
            spline.points.add(4)
            for j, point in enumerate(spline.points):
                t = j / 4
                co = offset(sign * (.076 + (.228 + .04*sin(k*7))*t),
                            -.032 + .006*k + (.028*k - .092)*t - t*t*.046,
                            .004 + .03*t - (.038 + .008*k)*t*t)
                point.co = (*co, 1)
                point.radius = 1 - .74*t
        obj = bpy.data.objects.new('Whiskers', curve)
        collection.objects.link(obj)
        attach(obj, 'Whiskers.' + side, strands, 'Nose', (0, 0, 0))


def configure_view(scene, rig):
    scene.name = 'Alpenglow | Rabbit'
    scene.unit_settings.system = 'METRIC'
    scene.world = bpy.data.worlds.new('Rabbit studio')
    scene.world.color = (.34, .41, .5)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = rig
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type != 'VIEW_3D':
                continue
            view = area.spaces.active
            view.shading.type = 'MATERIAL'
            view.clip_start = .002
            view.overlay.show_axis_x = view.overlay.show_axis_y = False
            view.overlay.show_floor = view.overlay.show_cursor = False
            view.overlay.show_relationship_lines = False
            region = view.region_3d
            region.view_location = (0, 0, .35)
            region.view_rotation = Vector((-7, 8, -2.4)).to_track_quat('-Z', 'Y')
            region.view_distance = 1.34


def main():
    if not bpy.app.background:
        raise RuntimeError('Run in a fresh background Blender process.')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(ROOT / 'public/models/rabbit.glb'),
                              import_pack_images=True, disable_bone_shape=True,
                              merge_vertices=False)
    scene = bpy.context.scene
    body = scene.objects['Coat']
    rig = body.parent
    collection = bpy.data.collections.new('Rabbit')
    scene.collection.children.link(collection)
    for obj in [body, rig]:
        scene.collection.objects.unlink(obj)
        collection.objects.link(obj)
    bpy.context.view_layer.active_layer_collection = bpy.context.view_layer.layer_collection.children['Rabbit']
    floor = min(v.co.z for v in body.data.vertices)
    placement = Matrix.Scale(SCALE, 4) @ Matrix.Translation((0, 0, -floor))
    shape_rig(rig, placement)
    fur = split_coat(body, collection, placement)
    coat = body.active_material
    coat.name = 'Rabbit • Coat'
    coat.node_tree.nodes['Normal Map'].inputs['Strength'].default_value = .58
    coat.node_tree.nodes.active = coat.node_tree.nodes['Image Texture']
    for image in list(bpy.data.images):
        image.filepath_raw = '//textures/Rabbit-' + image.name + '.jpg'
        image.packed_files[0].filepath = image.filepath_raw
        image.name = 'Rabbit • ' + image.name
    add_face(collection, rig)
    configure_view(scene, rig)
    assert all(img.packed_file for img in bpy.data.images)
    assert len(collection.objects) == len(scene.objects) == 9
    assert len(rig.data.bones) == len(body.vertex_groups) == len(fur.vertex_groups) == 17
    assert all(obj.data.has_custom_normals for obj in (body, fur))
    path = ROOT / 'blender' / 'Rabbit.blend'
    path.parent.mkdir(exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(path), compress=True)


if __name__ == '__main__':
    main()
