"""Run in a fresh background Blender process with --factory-startup."""
import bpy
import json
import numpy as np
from pathlib import Path
from subprocess import check_output

root = Path(__file__).resolve().parents[1]
source = """
import {vineGeometry} from './src/vine-geometry.js'
const mesh=vineGeometry()
const data={faces:[...mesh.index.array]}
for(const name of ['position','bud','color','growth','uv'])
  data[name]=[...mesh.attributes[name].array]
console.log(JSON.stringify(data))
"""
data = json.loads(check_output(['node','--input-type=module','-e',source],cwd=root))
def arr(name, n=3):
    return np.array(data[name], dtype=float).reshape(-1,n)

def z_up(p):
    return np.column_stack((p[:,0],-p[:,2],p[:,1])).astype('f')

def smooth(a,b,t):
    k=np.clip((t-a)/(b-a),0,1)
    return k*k*(3-2*k)

pos, bud = arr('position'), arr('bud')
birth, leaf = arr('growth',2).T
high = smooth(-.05,.52,bud[:,1])
# Bake the shader deformation to editable shapes. The web version calculates
# these offsets each frame on the GPU and does not load any of the keyframes.
def stage(age):
    released=smooth(3.55,3.88,age)
    phase=min(age,(4.32-age)*1.05)
    opened=smooth(birth-.045,birth+.052+leaf*.075,phase)
    tip=1-smooth(birth,birth+.18,phase)
    p=bud+(pos-bud)*opened[:,None]
    loose=(1-smooth(.15,.64,age))*.42+released*.58
    twist=high*(loose*.65+tip*.19+.025*np.sin(age*3.9+birth*17))
    c,s=np.cos(twist),np.sin(twist)
    x,y,z=p.T
    y+=.035*tip*high+high*np.sin(age*4+bud[:,2]*14)*.006
    y-=.085*(1-smooth(0,.11,phase))+.11*released
    y+=leaf*opened*.008*np.sin(age*6+bud[:,0]*31)*arr('uv',2)[:,1]
    return z_up(np.column_stack(((c*x-s*z)*(1+loose*high),y,(s*x+c*z)*(1+loose*high))))

if not bpy.app.background:
    raise RuntimeError('Run with blender --background --factory-startup --python scripts/editable-vines.py')
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.render.fps=24
scene.frame_end=105
mesh=bpy.data.meshes.new('Alpine climber')
mesh.from_pydata(z_up(pos).tolist(),[],arr('faces').astype(int).tolist())
mesh.polygons.foreach_set('use_smooth',np.ones(len(mesh.polygons),dtype=bool))
obj=bpy.data.objects.new('Vines • four stems, eight shoots',mesh)
scene.collection.objects.link(obj)
obj.select_set(True)
bpy.context.view_layer.objects.active=obj
for name,mask in [('Leaves',leaf>0),('Stems',leaf==0)]:
    obj.vertex_groups.new(name=name).add(np.where(mask)[0].tolist(),1,'REPLACE')
colors=mesh.color_attributes.new(name='Foliage',type='FLOAT_COLOR',domain='POINT')
colors.data.foreach_set('color',np.column_stack((arr('color'),np.ones(len(pos)))).astype('f').ravel())
mat=bpy.data.materials.new('Alpine green • vertex tones')
mat.use_nodes=True
nodes=mat.node_tree.nodes
shader=next(n for n in nodes if n.type=='BSDF_PRINCIPLED')
shader.inputs['Roughness'].default_value=.72
tint=nodes.new('ShaderNodeVertexColor')
tint.layer_name='Foliage'
tint.location=(-560,290)
mat.node_tree.links.new(tint.outputs['Color'],shader.inputs['Base Color'])
mesh.materials.append(mat)
obj.shape_key_add(name='Basis')
frames=list(range(1,22))+list(range(25,86,5))+list(range(86,106))
for i,f in enumerate(frames):
    key=obj.shape_key_add(name=f'{(f-1)/24:.2f} s',from_mix=False)
    key.data.foreach_set('co',stage((f-1)/24).ravel())
    key.value=0
    if i:key.keyframe_insert('value',frame=frames[i-1])
    key.value=1
    key.keyframe_insert('value',frame=f)
    key.value=0
    if i+1<len(frames):key.keyframe_insert('value',frame=frames[i+1])
for title,frame in [('Emerge',1),('Wind',6),('Hold',14),('Release',86),('Retract',94)]:
    scene.timeline_markers.new(title,frame=frame)
scene.frame_set(40)
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        space=area.spaces.active
        space.region_3d.view_distance=2.1
        space.region_3d.view_location=(0,0,.29)
        space.shading.color_type='VERTEX'
        space.overlay.show_floor=False
        space.overlay.show_overlays=False
bpy.ops.wm.save_as_mainfile(filepath=str(root/'blender'/'Vines.blend'),compress=True)
