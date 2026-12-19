"""Run with Blender --background --factory-startup --python scripts/zipline.py."""
from pathlib import Path
from math import pi, sin, cos, atan2, hypot, tau
import bpy
from mathutils import Vector as V

if not bpy.app.background:
    raise RuntimeError("Build in a separate background instance")
src = Path(__file__).with_name("cabin.py")
root = src.parents[1]
hut = {"__file__": str(src)}
exec(compile(src.read_text(encoding="utf8").split("\ndef preview():")[0], str(src), "exec"), hut)
scene = bpy.context.scene
scene.name = 'Lake crossing'
with bpy.data.libraries.load(str(root/'blender/Cabin.blend')) as (source, dest):
    dest.materials = [next(m for m in source.materials if 'Terracotta' in m)]
wood = dest.materials[0]
beam, post, ring, stain = [hut[key] for key in ('beam','vertical','ring','wooden')]

def material(name, metallic, roughness):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    shader = next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    color = m.node_tree.nodes.new('ShaderNodeVertexColor')
    color.layer_name = 'Color'
    m.node_tree.links.new(color.outputs['Color'],shader.inputs['Base Color'])
    shader.inputs['Roughness'].default_value=roughness
    shader.inputs['Metallic'].default_value=metallic
    return m

metal=material('Gunmetal and brass',.59,.38)
leather=material('Tanned hide and canvas',.06,.73)
iron=V((.087,.108,.107))
black=V((.026,.035,.035))
silver=V((.45,.49,.48))
bronze=V((.52,.26,.054))
paint=V((.89,.222,.036))
cream=V((.96,.78,.43))
teal=V((.027,.155,.15))
hide=V((.33,.114,.033))
objects=[]

def finish(name,mat):
    if mat==wood:
        obj=hut["assemble"](mat)
    else:
        mesh=bpy.data.meshes.new(name)
        mesh.from_pydata(hut["verts"],[],hut["faces"])
        colors=mesh.color_attributes.new(name='Color',type='FLOAT_COLOR',domain='POINT')
        for d,c in zip(colors.data,hut["colors"]):
            d.color=(*c,1)
        mesh.materials.append(mat)
        mesh.update()
        obj=bpy.data.objects.new(name,mesh)
        scene.collection.objects.link(obj)
    obj.name=name
    obj.data.name=name
    objects.append(obj)
    for key in ('verts','faces','uvs','colors'):
        hut[key].clear()
    return obj

def rod(a,b,r,c=iron,n=10):
    ring(a,b,r,n,c)

def station(name,step,dz):
    # Broad, individually bevelled boards, frame, trestles and stair stringers.
    for i in range(21):
        y=-2+i*.2
        beam((-2.18,y,-.061),(2.18,y,-.061),.195,.122,stain(1.32),chamfer=.008)
    for x in [-1.99,0,1.99]:
        beam((x,-2.14,-.216),(x,2.14,-.216),.19,.202,stain(.82),chamfer=.008)
    for side in (-1,1):
        x=side*2.02
        for y in (-1.74,1.91):
            post(side*1.94,y,-2.35,-.28,.248,.248,stain(.74),chamfer=.015)
            beam((.21*side,y,-.33),(1.94*side,y,-1.32),.134,.17,stain(.83),chamfer=.009)
            beam((side*1.94,y,-1.19),(side*1.94,0,-.3),.17,.129,stain(.7),chamfer=.008)
        for y in (-2,0,2):
            post(x,y,-.16,1.09,.126,.132,stain(),chamfer=.009)
        beam((x,-2.11,1.055),(x,2.11,1.055),.155,.104,stain(1.14),chamfer=.012)
        for y in (-2,2):
            end=1.09 if y<0 else .88
            post(side*end,y,-.13,1.062,.139,.141,stain(),chamfer=.01)
            beam((x,y,1.055),(side*end,y,1.055),.15,.105,stain(),chamfer=.009)
        # Gantry posts and the diagonal knees carry the termination beam.
        post(x,-1.6,-.46,3.66,.32,.32,stain(1.1),chamfer=.022)
        beam((x,-1.6,2.35),(side*1.03,-1.6,3.36),.205,.16,stain(),chamfer=.012)
        beam((x,.18,.12),(x,-1.6,2.95),.16,.174,stain(),chamfer=.015)
        beam((side*1.013,-2.1,-.14),(side*1.013,-4.07,-.145-5*step),.13,.16,stain(.9),chamfer=.012)
        post(side*1.09,-3.88,-1.15,1.02-5*step,.13,.13,stain(),chamfer=.01)
        beam((side*1.09,-2,1.061),(side*1.09,-3.98,1.061-5*step),.142,.098,stain(1.13),chamfer=.011)
    for i in range(5):
        y=-2.29-i*.38
        beam((-1.13,y,-(i+1)*step-.057),(1.13,y,-(i+1)*step-.057),.375,.114,stain(1.26),chamfer=.01)
    for y in (-1.766,-1.434):
        beam((-2.39,y,3.38),(2.39,y,3.38),.155,.29,stain(.92),chamfer=.013)
    finish(name+'Wood',wood)

    for side in (-1,1):
        x=2.02*side
        for y in (-2,0,2):
            post(x,y,.0,.13,.17,.17,iron)
            post(x,y,.955,1.014,.139,.15,bronze)
        for z in (.35,.69):
            rod((x,-2,z),(x,2,z),.018,silver,7)
            for end,y in ((.88,2),(1.09,-2)):
                rod((x,y,z),(side*end,y,z),.017,silver,7)
            rod((side*1.09,-2,z),(side*1.09,-3.88,z-step*5),.017,silver,7)
        for z in (.12,2.45,2.92,3.56):
            post(x,-1.6,z-.083,z+.083,.345,.345,iron,chamfer=.013)
            rod((x,-1.78,z),(x,-1.811,z),.035,silver,6)
        for z,col in [(1.54,paint),(1.67,cream)]:
            post(x,-1.6,z,z+.111,.325,.325,col)
        for y in (-1.87,-1.33):
            for px in (x,side*1.17,side*.17):
                rod((px,y-.036,3.37),(px,y+.036,3.37),.05,iron,8)
        post(x,-1.6,3.65,3.716,.384,.38,black,chamfer=.012)
        # Steel suspension fork, compression spring and ferrules.
        beam((side*.36,-1.6,3.54),(side*.068,-1.6,2.12+dz),.105,.067,iron,chamfer=.009)
    rod((0,-1.93,2.12+dz),(0,-.77,2.12+dz*.48),.056,iron,16)
    for j in range(12):
        d=.83+j*.051
        rod((0,-d,2.12+dz*d/1.6),(0,-d-.03,2.12+dz*(d+.03)/1.6),.09,silver if j%2 else bronze,16)
    rod((0,-1.71,2.12+dz),(0,-1.46,2.12+dz),.117,iron,16)
    for y in (-1.82,-1.45):
        for x in (-.115,.115):
            post(x,y,3.19,3.584,.066,.077,bronze)
    finish(name+'Iron',metal)

station('Launch',.061,.187)
station('Landing',.106,-.046)

# Grooved sheaves turn about the X axle, independently of the hanging frame.
for i in range(2):
    rod((-.039,0,0),(.039,0,0),.077,iron,24)
    for sign in (-1,1):
        rod((.032*sign,0,0),(.046*sign,0,0),.101,bronze,24)
        rod((.046*sign,0,0),(.052*sign,0,0),.081,black,24)
        for j in range(6):
            a=j*tau/6
            rod((.054*sign,0,0),(.054*sign,.076*cos(a),.076*sin(a)),.009,silver,6)
        rod((.052*sign,0,0),(.067*sign,0,0),.036,bronze,12)
    wheel=finish('Roller'+str(i),metal)
    wheel.location=(0,(i-.5)*.35,.101)
for side in (-1,1):
    x=.082*side
    for y in (-.175,.175):
        beam((x,y,.102),(x,0,-.186),.028,.07,iron,chamfer=.005)
        rod((0,y,.101),(x*1.36,y,.101),.025,silver,8)
    beam((x,-.218,.098),(x,.218,.098),.019,.062,paint,chamfer=.008)
rod((-.122,0,-.155),(.122,0,-.155),.035,bronze)
finish('Carriage',metal)

for i in range(16):
    def link(j):
        return (.055*cos(j*tau/16),0,-.242+.083*sin(j*tau/16))
    rod(link(i),link(i+1),.014,silver)
rod((-.238,0,-.355),(.238,0,-.355),.027,bronze)
rod((0,0,-.296),(0,0,-.356),.025,iron)
for side in (-1,1):
    x=side*.296
    for y in (-.25,.25):
        rod((x-side*.04,y,-1.26),(x+side*.029,y,-1.26),.03,bronze)
        rod((x+side*.02,y,-1.26),(x+side*.04,y,-1.26),.013,silver)
    rod((side*.222,0,-.36),(side*.222,0,-.337),.043,iron,12)
finish('Suspension',metal)
for side in (-1,1):
    x=side*.296
    for y in (-.25,.25):
        beam((side*.206,0,-.355),(x,y,-1.282),.047,.021,hide,chamfer=.004)
        beam((side*.213,0,-.355),(x+side*.007,y,-1.282),.023,.016,paint,chamfer=.002)
    beam((x,-.34,-1.325),(x,.34,-1.325),.039,.196,teal,chamfer=.012)
    beam((x,-.34,-1.23),(x,.34,-1.23),.048,.027,hide,chamfer=.006)
    for i in range(17):
        rod((x+side*.021,-.318+i*.039,-1.27),(x+side*.021,-.297+i*.039,-1.27),.0033,cream,5)
for i in range(12):
    x=(i-5.5)*.049
    beam((x,-.37,-1.437),(x,.37,-1.437),.05,.038,hide*(.76 if i%2 else .98),chamfer=.006)
for y in (-.356,.356):
    beam((-.306,y,-1.42),(.306,y,-1.42),.053,.072,bronze,chamfer=.012)
finish('Sling',leather)

bpy.ops.export_scene.gltf(filepath=str(root/'public/models/zipline.glb'),export_format='GLB',
    export_vertex_color='ACTIVE',export_materials='NONE',export_animations=False)

# Lay out an editable full-size study, keeping the GLB parts in local space.
def parent(name,location,angle):
    group=bpy.data.objects.new(name,None)
    scene.collection.objects.link(group)
    group.location=location
    group.rotation_euler.z=angle
    return group
a=atan2(41,225)
stations=[parent('Launch',(103,4,22.27),a),parent('Landing',(62,229,5.67),a+pi)]
carrier=parent('Trolley',(103,4,24.39),a)
for obj in objects:
    obj.parent=stations[0] if obj.name.startswith('Launch') else stations[1] if obj.name.startswith('Landing') else carrier
curve=bpy.data.curves.new('Tensioned steel cable','CURVE')
curve.dimensions='3D'
curve.bevel_depth=.024
curve.bevel_resolution=2
spline=curve.splines.new('POLY')
spline.points.add(128)
for i,point in enumerate(spline.points):
    t=(i/128)*(1+3.2/hypot(41,225))-1.6/hypot(41,225)
    point.co=(103-41*t,4+225*t,24.39-16.6*t-10*t*(1-t),1)
line=bpy.data.objects.new('Span',curve)
scene.collection.objects.link(line)
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        area.spaces.active.region_3d.view_location=(103,4,23.5)
        area.spaces.active.region_3d.view_distance=11
        area.spaces.active.shading.color_type='VERTEX'
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'blender/Zipline.blend'),compress=True)
