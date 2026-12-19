"""Build Clover & Pine with Blender --background --factory-startup --python scripts/shop.py."""
from pathlib import Path
import random
# Share the cabins' scanned atlas, ambient occlusion bake and hardware helpers.
builder=Path(__file__).with_name('zipline.py')
exec(compile(builder.read_text(encoding='utf8').split('\ndef station(')[0],str(builder),'exec'))
scene.name='Clover & Pine'
quad,polygon=hut['quad'],hut['polygon']
painted=material('Pine enamel and woven canvas',.02,.71)
glass=material('Window glass',.17,.14)
light=material('Lantern panes',.02,.5)
gold=V((.86,.52,.173))
pine=V((.021,.135,.103))
mica=V((.92,.768,.478))
ivory=V((.985,.88,.644))
stone=V((.53,.455,.352))
oak=V((1.13,.73,.43))
rand=random.uniform
random.seed(588)
# Blender -Y faces the player. Heights are relative to the doorstep.
def rail(x1,x2,y,z,w,h,tint,b=.01,kind='larch'):
    beam((x1,y,z),(x2,y,z),w,h,tint,kind,chamfer=b)

hut['roof']()
for i,p in enumerate(hut['verts']):
    hut['verts'][i]=V((p[0]*1.067,p[1]*.644,p[2]+.38))
finish('Terracotta',wood)
rail(-2.54,2.54,0,1.26,3.21,2.52,stain(.47))
for row in range(4):
    for i in range(8):
        x=-2.604+i*.651
        rail(x+.007,x+.645,0,-.62+row*.17,3.43,.17,stone*rand(.78,1.17),.021,'stone')
for i in range(21):
    z=.066+.148*i
    w=min(2.565,(4.61-z)/.601)
    for y in [-1.628,1.628]:
        rail(-w,w,y,z,.102,.145,stain(1.29),.009)
for i in range(11):
    z=3.15+i*.14
    w=(4.61-z)/.601
    for y in [-1.627,1.627]:rail(-w,w,y,z,.101,.139,stain(1.12),.007)
for s in [-1,1]:
    for i in range(18):
        beam((s*2.537,-1.65,.073+i*.151),(s*2.537,1.65,.073+i*.151),.128,.149,stain(1.31),chamfer=.009)
    for y in [-1.701,1.687]:
        post(s*2.49,y,-.17,2.84,.218,.217,stain(.91),chamfer=.018)
        beam((s*2.48,y,2.27),(s*1.86,y,2.787),.143,.174,stain(1.12),chamfer=.009)
    beam((s*2.5,-1.666,2.546),(0,-1.666,4.477),.192,.16,stain(.81),chamfer=.012)
    # Paired boxed windows, projecting sills and carved casings.
    x=1.526*s
    for dz in [.708,2.213]:
        rail(x-.777,x+.777,-1.763,dz,.195,.146,oak,.014)
    for u in [-.664,.664]:
        post(x+u,-1.756,.709,2.205,.107,.151,oak,chamfer=.011)
    for j in range(3):
        rail(x-.688,x+.688,-2.055,.463+j*.087,.086,.082,stain(1.51),.006)
    for u in [-.641,.641]:
        beam((x+u,-2.04,.556),(x+u,-1.699,.556),.081,.262,oak,chamfer=.01)
        beam((x+u,-1.728,.162),(x+u,-1.995,.445),.066,.08,stain(),chamfer=.004)
    rail(x-.628,x+.628,-1.89,.656,.274,.065,stain(.36))
    post(s*.655,-1.752,-.053,2.326,.169,.211,stain(1.22),chamfer=.013)
    # Side elevation with crossed shutters and timber corner braces.
    for k in range(9):
        post(2.633*s,(k-4)*.122,1.038,2.182,.119,.078,stain(1.37),chamfer=.006)
    for z in [1.063,2.164]:
        beam((s*2.674,-.642,z),(s*2.674,.642,z),.104,.12,oak,chamfer=.008)
    beam((s*2.696,-.53,1.133),(s*2.696,.53,2.119),.065,.087,stain(),chamfer=.007)
rail(-2.63,2.63,-1.75,2.733,.18,.196,stain(.825))
rail(-.81,.81,-1.773,2.293,.224,.168,oak)
# Stone threshold and two treads step down to the unmodified slope.
for y,z,w in [(-1.958,-.104,.59),(-2.475,-.212,.467)]:
    rail(-.976,.976,y,z,w,.216,stone*1.35,.017,'stone')
rail(-1.736,1.736,-1.841,3.049,.176,.627,oak,.024)
post(0,-1.71,3.297,4.472,.132,.124,stain(1.08),chamfer=.011)
# Small masonry chimney with a two-course flared crown.
for i in range(9):
    z=3.15+.181*i
    rail(1.388,1.933,.871,z,.54,.18,stone*rand(.82,1.14),.016,'stone')
for z in [4.68,4.81]:rail(1.325,2,.871,z,.65,.118,stain(1.09),.012,'stone')
finish('Larch',wood)

# Painted entrance door with raised panels, glazed upper lights and brass inlay.
rail(-.581,.581,-1.746,1.103,.135,2.2,pine*.72)
for j in range(9):
    x=-.501+j*.125
    post(x,-1.822,.045,2.171,.123,.052,pine*rand(.8,1.26),chamfer=.006)
for x in [-.506,.506]:post(x,-1.845,.022,2.205,.125,.052,pine*1.3,chamfer=.01)
for z in [.098,.967,2.114]:rail(-.5,.5,-1.849,z,.069,.126,pine*1.23)
for x in [-.218,.218]:
    rail(x-.17,x+.17,-1.863,.522,.038,.596,pine*1.24,.012)
for x in [-1.526,0,1.526]:
    w=.616 if x else .405
    low,high=(.775,2.15) if x else (1.036,2.042)
    for j in [-1,0,1]:
        post(x+j*w,-1.889,low,high,.043,.05,ivory*.76,chamfer=.004)
    for j in range(4):
        rail(x-w,x+w,-1.888,low+(high-low)*j/3,.048,.044,ivory*.81,.004)
rail(-1.685,1.685,-1.933,3.049,.038,.539,pine*.78,.014)
# Striped scalloped awning with a curved fabric profile and sewn hem.
for j in range(21):
    a=-2.394+j*.228
    b=a+.228
    color=ivory if j%2 else pine*1.24
    def canopy(x,t):
        return (x,-1.783-.884*t,2.622-.431*t-.066*sin(pi*t))
    for i in range(6):
        lo,hi=i/6,(i+1)/6
        quad(canopy(a,hi),canopy(b,hi),canopy(b,lo),canopy(a,lo),0,0,1,1,color)
    for i in range(8):
        def hem(k,h):
            return (a+.228*k/8,-2.666,2.191-h*(.084+.076*sin(pi*k/8)))
        quad(hem(i,1),hem(i+1,1),hem(i+1,0),hem(i,0),0,0,1,1,color*.89)
# Leafy geranium and alpine daisy window boxes.
for side in [-1,1]:
    for i in range(44):
        x=1.526*side+rand(-.602,.602)
        y=rand(-2.063,-1.802)
        base=V((x,y,.671))
        a=rand(0,tau)
        d=V((cos(a),sin(a),0))
        top=base+d*rand(.041,.159)+V((0,0,rand(.073,.244)))
        rod(base,top,.005,V((.045,.163,.019)),5)
        for j in [-1,1]:
            t=base.lerp(top,.37)
            p=t+d*.107*j+V((0,-.089,rand(-.097,.073)))
            m=t.lerp(p,.49)+V((0,0,.06))
            w=V((.031,j*.026,.012))
            color=V((.109,.306,.028))*rand(.47,1.44)
            quad(t,m-w,p,m+w,0,0,1,1,color)
        if i%3==0:continue
        tint=random.choice([ivory,ivory,V((.883,.073,.02)),V((.86,.246,.056))])
        for k in range(5):
            o=k*tau/5+a
            v=V((cos(o),.3*sin(o),sin(o)))*.039
            w=V((-sin(o),0,cos(o)))*.015
            quad(top,top+v*.61-w,top+v,top+v*.61+w,0,0,1,1,tint)
        rod(top,top+V((0,-.012,0)),.012,gold,6)
finish('Canvas',painted)
# Recessed panes with sky tint and warm lower reflections.
for x in [-1.526,0,1.526]:
    w=.606 if x else .406
    low,high=(.77,2.155) if x else (1.031,2.048)
    for k in range(3):
        z=low+k*(high-low)/3
        h=z+(high-low)/3
        for u in [x-w,x]:
            tint=[V((.403,.194,.054)),V((.117,.226,.233)),V((.193,.348,.43))][k]
            quad((u,-1.858,z),(u+w,-1.858,z),(u+w,-1.858,h),(u,-1.858,h),0,0,1,1,tint*rand(.82,1.1),gradient=[.55,.74,1.05,1.3])
finish('Glazing',glass)
for s in [-1,1]:
    x=s*2.48
    # Lanterns with metal ribs, hipped caps and a projecting wrought hook.
    beam((x,-1.74,2.08),(x,-2.105,2.08),.045,.045,black,chamfer=.005)
    rod((x,-2.076,2.093),(x,-2.076,1.871),.019,iron)
    for z,r in [(1.55,.101),(1.578,.088),(1.897,.114),(1.937,.085),(1.974,.051)]:
        rod((x,-2.076,z),(x,-2.076,z+.036),r,bronze,8)
    for i in range(4):
        u,v=x+.061*cos(pi*.5*i+.78),-2.076+.061*sin(pi*.5*i+.78)
        rod((u,v,1.58),(u,v,1.906),.009,black,6)
    rod((s*2.332,-1.784,1.85),(s*2.332,-2.642,2.146),.019,iron)
    rail(-1.608,1.608,-1.959,3.049+s*.222,.012,.015,gold,.002)
    for z in [.465,.552,.643]:
        for d in [-.591,.591]:rod((s*1.526+d,-2.081,z),(s*1.526+d,-2.107,z),.012,bronze,6)
    for z in [.264,.824,1.993]:rail(-.587,-.441,-1.894,z,.026,.056,iron,.008)
rod((-2.432,-2.624,2.16),(2.432,-2.624,2.16),.028,bronze)
rod((.419,-1.863,.926),(.419,-1.98,.926),.033,bronze)
rod((.419,-1.961,.926),(.419,-2.009,.926),.061,gold,14)
# Gable sunburst and a cast rim on the circular vent.
for i in range(24):
    def rim(k):return (.21*cos(k*tau/24),-1.901,3.784+.21*sin(k*tau/24))
    rod(rim(i),rim(i+1),.023,bronze,7)
    if i%3==0:rod((0,-1.901,3.784),rim(i),.012,gold,6)
rod((0,-1.673,3.784),(0,-1.865,3.784),.225,black,24)
finish('Hardware',metal)
for s in [-1,1]:rod((s*2.48,-2.076,1.61),(s*2.48,-2.076,1.901),.077,V((1,.493,.107)),8)
finish('Lanterns',light)
# Convert the sign to editable geometry. No font files needed in the browser.
curve=bpy.data.curves.new('Shop sign','FONT')
curve.body='Clover & Pine'
curve.align_x='CENTER'
curve.align_y='CENTER'
curve.font=bpy.data.fonts.load('C:/Windows/Fonts/georgiab.ttf') if Path('C:/Windows/Fonts/georgiab.ttf').exists() else bpy.data.fonts[0]
curve.extrude=.016
curve.resolution_u=3
sign=bpy.data.objects.new('Lettering',curve)
scene.collection.objects.link(sign)
sign.rotation_euler.x=pi/2
sign.location=(0,-1.968,3.052)
bpy.context.view_layer.update()
sign.scale=(2.61/sign.dimensions.x,)*3
bpy.ops.object.select_all(action='DESELECT')
sign.select_set(True)
bpy.context.view_layer.objects.active=sign
bpy.ops.object.convert(target='MESH')
bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
sign.data.materials.append(painted)
colors=sign.data.color_attributes.new(name='Color',type='FLOAT_COLOR',domain='POINT')
for d in colors.data:d.color=(*mica,1)
bpy.ops.export_scene.gltf(filepath=str(root/'public/models/shop.glb'),export_format='GLB',
    export_vertex_color='ACTIVE',export_materials='NONE',export_animations=False)
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        area.spaces.active.region_3d.view_location=(0,0,1.9)
        area.spaces.active.region_3d.view_distance=9
        area.spaces.active.shading.color_type='VERTEX'
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'blender/Shop.blend'),compress=True)
