"""Build the matching door insert without changing the original cabin."""
from pathlib import Path
import bpy, bmesh, math

if not bpy.app.background:
    raise RuntimeError("Use background Blender")
src = Path(__file__).with_name("cabin.py")
root = src.parents[1]
hut = {"__file__": str(src)}
exec(compile(src.read_text(encoding="utf8").split("\ndef preview():")[0], str(src), "exec"), hut)
bpy.ops.wm.open_mainfile(filepath=str(root/"blender/Cabin.blend"))
scene = bpy.context.scene
hut["scene"] = scene
part = lambda name: bpy.data.objects["Cabin • "+name]
left,right,latch = [part(name) for name in ("Door left","Door right","Door latch")]
mat = left.data.materials[0]

# The original solid backing and twelve front courses span the threshold.
bpy.data.objects.remove(part("Wall backing"),do_unlink=True)
for name,limit in [("Front gable",2.28),("Door frame",2.35)]:
    obj=part(name)
    bm=bmesh.new()
    bm.from_mesh(obj.data)
    def removed(v):
        x,y,z=obj.matrix_world @ v.co
        if name=="Front gable": return z<limit
        return abs(abs(x)-1.59)<.001 and abs(y+2.979)<.042
    bmesh.ops.delete(bm,geom=[v for v in bm.verts if removed(v)],context='VERTS')
    bm.to_mesh(obj.data)
    bm.free()

beam,wood,post = (hut[k] for k in ("beam","wooden","vertical"))
for side in [-1,1]:
    for i in range(12):
        z=.165+i*.184
        beam((side*1.52,-2.9,z),(side*2.34,-2.9,z),.103,.18,wood(.85),chamfer=.009)
        beam((side*1.53,-2.79,z),(side*2.29,-2.79,z),.082,.18,wood(.65),chamfer=.007)
    for i in range(14):
        z=.175+i*.17
        beam((side*2.24,-2.78,z),(side*2.24,2.78,z),.06,.168,wood(.74),chamfer=.007)
    for y in [-2.72,0,2.72]:
        post(side*2.22,y,.08,2.62,.14,.15,wood(.75),chamfer=.011)
    # Thin timber lining seals the seams between the exterior boards.
    beam((side*2.29,-2.85,1.34),(side*2.29,2.85,1.34),.03,2.52,wood(.21))
    beam((side*1.52,-2.841,1.19),(side*2.31,-2.841,1.19),.028,2.24,wood(.24))
beam((-2.29,2.83,1.34),(2.29,2.83,1.34),.022,2.52,wood(.22))
for i in range(14):
    z=.175+.17*i
    beam((-2.25,2.76,z),(2.25,2.76,z),.103,.168,wood(.68),chamfer=.008)
for i in range(25):
    x=(i-12)*.184
    beam((x,-2.89,.082),(x,2.84,.082),.182,.06,wood(1.23),chamfer=.005)
for y in [-2.69,0,2.67]:
    beam((-2.3,y,2.48),(2.3,y,2.48),.18,.19,wood(.76),chamfer=.01)
inside=hut["assemble"](mat)
inside.name="Interior"
left.name,right.name,latch.name="Left","Right","Latch"
bpy.ops.object.select_all(action='DESELECT')
for obj in (inside,left,right,latch):
    obj.select_set(True)
# Reuse the existing web atlas, normal map and the original baked corner colors.
bpy.ops.export_scene.gltf(filepath=str(root/"public/models/doorway.glb"),use_selection=True,
    export_format='GLB',export_animations=False,export_materials='NONE',export_vertex_color='ACTIVE')
latch.parent=right
latch.matrix_parent_inverse=right.matrix_world.inverted()
for obj,sign in [(left,-1),(right,1)]:
    for frame,angle in [(1,0),(16,1.74),(45,1.74),(60,0)]:
        obj.rotation_euler.z=sign*angle
        obj.keyframe_insert(data_path="rotation_euler",frame=frame)
scene.frame_end=60
scene.frame_set(25)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/"blender/CabinDoors.blend"),compress=True)
