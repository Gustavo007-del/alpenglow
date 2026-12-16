"""Separate the GLB material atlas into editable bark and foliage sections."""
import bpy, bmesh
from pathlib import Path
from mathutils import Vector

root=Path(__file__).resolve().parents[1]
if not bpy.app.background:
    raise RuntimeError('Run this in background Blender.')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root/'public/models/fir.glb'))
scene=bpy.context.scene
source=next(o for o in scene.objects if o.type=='MESH')
parts=bpy.data.collections.new('Fir')
scene.collection.children.link(parts)
source.data.materials[0].name='Fir • Needles and bark'
nodes=source.data.materials[0].node_tree.nodes
next(node for node in nodes if node.type=='VERTEX_COLOR').layer_name='Color'
atlas=source.data.uv_layers.active.data
groups=[]
names=['Trunk','Dry twigs','Lower boughs','Middle boughs','Upper boughs','Crown']
# Each needle spray has 18 faces. Classify the connected pieces together.
vlinks=[set() for v in source.data.vertices]
for edge in source.data.edges:
    a,b=edge.vertices
    vlinks[a].add(b)
    vlinks[b].add(a)
tags={}
for face in source.data.polygons:
    v=face.vertices[0]
    if v in tags:
        continue
    seen={v}
    stack=[v]
    while stack:
        i=stack.pop()
        more=vlinks[i]-seen
        seen.update(more)
        stack.extend(more)
    z=sum(source.data.vertices[i].co.z for i in seen)/len(seen)
    if atlas[face.loop_start].uv.y < .425:
        tag=0 if len(seen)>14 else 1
    else:
        tag=2+sum(z>lim for lim in [4.1,6.7,8.75])
    tags.update({i:tag for i in seen})
mesh=source.data
total=0
for tag,name in enumerate(names):
    bm=bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.delete(bm,geom=[v for v in bm.verts if tags[v.index]!=tag],context='VERTS')
    if len(bm.faces)>0:
        data=bpy.data.meshes.new('Fir • '+name)
        bm.to_mesh(data)
        data.color_attributes.active_color_index=0
        data.color_attributes.render_color_index=0
        data.materials.append(mesh.materials[0])
        ob=bpy.data.objects.new(data.name,data)
        parts.objects.link(ob)
        ob.matrix_world=source.matrix_world.copy()
        total+=len(data.polygons)
        groups.append((name,len(data.polygons)))
    bm.free()
assert total==len(mesh.polygons) and len(groups)==6,groups
print('Fir sections',groups)
bpy.data.objects.remove(source,do_unlink=True)
bpy.data.meshes.remove(mesh)
for col in list(bpy.data.collections):
    if col!=parts and not col.objects and not col.children: bpy.data.collections.remove(col)
scene.name='Alpenglow | Fir'
scene.unit_settings.system='METRIC'
scene.world=bpy.data.worlds.new('Forest sky')
scene.world.color=(.34,.41,.5)
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            space=area.spaces.active
            space.shading.type='MATERIAL'
            r=space.region_3d
            r.view_location=Vector((0,0,5))
            r.view_rotation=Vector((-5,11,-1.3)).to_track_quat('-Z','Y')
            r.view_distance=16.8
            space.overlay.show_floor=False
            space.overlay.show_axis_x=False
            space.overlay.show_axis_y=False
bpy.ops.file.pack_all()
for img in bpy.data.images:
    if img.packed_file:
        img.name='Fir • Bark and foliage atlas'
        img.filepath_raw='//textures/Fir-atlas.png'
        img.packed_files[0].filepath=img.filepath_raw
out=root/'blender'/'Fir.blend'
out.parent.mkdir(exist_ok=True)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(out),compress=True)

