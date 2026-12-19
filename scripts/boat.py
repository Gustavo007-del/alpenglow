"""Build the editable larch pier and four-seat lake launch in background Blender."""
from pathlib import Path
from math import sqrt
# Use the same scanned larch atlas, vertex occlusion and hardware as the cableway.
builder = Path(__file__).with_name('zipline.py')
exec(compile(builder.read_text(encoding='utf8').split('\ndef station(')[0],str(builder),'exec'))
scene.name = 'South shore • Alpine Lake'
leather.name='Marine enamel, canvas and rope'
quad, strip = hut['quad'],hut['strip']
pine=V((.017,.165,.147))
red=V((.81,.093,.024))
linen=V((.88,.777,.57))
rope=V((.60,.39,.185))
oak=V((1.47,.72,.33))
mahogany=V((1.04,.376,.155))

def circle(center,r,t,c,axis='Z',n=36,segments=8,colors=None):
    def point(i):
        a=tau*i/n
        u,v=r*cos(a),r*sin(a)
        return V(center)+V((u,v,0) if axis=='Z' else (u,0,v) if axis=='Y' else (0,u,v))
    for j in range(n):
        a,b=point(j),point(j+1)
        rod(a.lerp(b,-.065),b.lerp(a,-.065),t,c if not colors else colors[j%len(colors)],segments)

def cleat(x,y,z):
    for j in [-1,1]:
        rod((x,y+j*.055,z),(x,y+j*.045,z+.068),.021,bronze)
        rod((x,y,z+.059),(x,y+j*.136,z+.078),.019,bronze)
    beam((x,y-.093,z),(x,y+.093,z),.068,.017,iron,chamfer=.005)

# Ten metres of individually bevelled deck planking. Piles continue into
# the submerged bank, with the outer course left open to step aboard.
for j in range(50):
    y=.1+j*.2
    beam((-1.24,y,.561),(1.24,y,.561),.194,.118,stain(1.4),chamfer=.007)
for x in [-1,0,1]:
    beam((x,0,.421),(x,10,.421),.166,.18,stain(.76),chamfer=.007)
for s in [-1,1]:
    x=s*1.145
    for j in range(6):
        y=.15+j*1.94
        top=1.39 if j<3 else .905
        ring((x,y,-.48-j*.76),(x,y,top),.114,14,stain(2.52),True)
        if j<2:
            beam((x,y,.08),(x,y+1.94,.34),.119,.132,stain(),chamfer=.009)
    for z in [.97,1.356]:
        beam((x,.06,z),(x,4.15,z),.098,.083,stain(1.26),chamfer=.014)
    beam((s*1.19,.06,.42),(s*1.19,9.98,.42),.114,.192,stain(),chamfer=.014)
for j in range(6):
    y=.15+j*1.94
    beam((-1.22,y,.266),(1.22,y,.266),.174,.159,stain(),chamfer=.011)
finish('DockWood',wood)
for s in [-1,1]:
    x=s*1.145
    for j in range(6):
        y=.15+j*1.94
        top=1.39 if j<3 else .905
        rod((x,y,top-.047),(x,y,top+.007),.124,iron,16)
        rod((x,y,top-.059),(x,y,top-.045),.123,bronze,16)
        for z in [.38,.55]:
            rod((x,y,z),(x+s*.126,y,z),.024,iron,8)
    for j in range(50):
        for a in [-.054,.054]:
            rod((s*.952,.1+.2*j+a,.616),(s*.952,.1+.2*j+a,.623),.011,iron,6)
for y in [5.23,9.36]:cleat(1.055,y,.631)
# Ladder on the outside face of the pier.
for y in [6.58,7.05]:
    rod((-1.47,y,-1.12),(-1.47,y,.839),.031,silver)
    rod((-1.03,y,.611),(-1.03,y,.839),.031,silver)
    for i in range(12):
        arc=lambda k:(-1.25+.22*cos(k*pi/12),y,.839+.22*sin(k*pi/12))
        rod(arc(i),arc(i+1),.032,silver)
for j in range(6):
    rod((-1.47,6.555,.53-j*.266),(-1.47,7.075,.53-j*.266),.033,iron)
finish('DockMetal',metal)
for j in [3,4,5]:
    for i in range(4):circle((-1.145,.15+j*1.94,.66+.043*i),.134,.023,rope,n=16,segments=6)
# Flaked mooring line.
for i in range(105):
    def coil(k):
        a=k*.32
        r=.085+k*.0022
        return (-.62+r*cos(a),8.4+r*sin(a)*1.24,.648+.005*sin(a*3))
    rod(coil(i),coil(i+1),.022,rope,6)
for y in [6.97,8.81]:
    rod((1.21,y,.624),(1.324,y,.32),.014,rope)
    for z,r in [(.0,.057),(.043,.082),(.092,.091),(.139,.091),(.184,.085),(.228,.069)]:
        rod((1.324,y,z),(1.324,y,z+.046),r,linen if z!=.043 else pine,12)
circle((-.987,2.88,1.05),.269,.079,red,'X',40,12,[linen]*3+[red]*7)
circle((-.987,2.88,1.05),.384,.012,rope,'X',32,6)
for j in range(4):
    a=j*pi/2+.16
    rod((-.987,2.88+.317*cos(a),1.05+.317*sin(a)),(-.987,2.88+.393*cos(a),1.05+.393*sin(a)),.014,linen)
finish('DockCanvas',leather)

# Fair half-breadths from transom to stem. Each strake follows the flare
# and sheer of the hull and overlaps the lower plank at its chine.
def breadth(y):
    u=(y+2.06)/4.46
    return .805+.205*sin(pi*u)-.785*u**4.55
def side(s,y,h):
    return V((s*breadth(y)*(.675+.335*sqrt(max(0,h))),y,
              -.293+.798*h+(.07+.073*h)*(y/2.4)**2+.074*(max(y,0)/2.4)**4))
def course(s,h1,h2,tint,extra=0,inner=False):
    v,dv,w=strip('larch')
    for i in range(25):
        a,b=-2.06+4.46*i/25,-2.06+4.46*(i+1)/25
        def p(y,h):
            return side(s,y,h)+V((s*(extra+(.009 if h==h1 else .002)),0,0))
        quad(p(a,h1),p(b,h1),p(b,h2),p(a,h2),i*.093,v,.093,dv,tint,reverse=(s<0)!=inner)
for s in [-1,1]:
    for j in range(5,10):
        course(s,j*.1,j*.1+.013,mahogany*.21)
        course(s,j*.1+.011,j*.1+.104,mahogany*(1.18 if j%2 else 1.04))
    course(s,.21,1,oak*.8,-.064,True)
    for i in range(25):
        a,b=-2.06+4.46*i/25,-2.06+4.46*(i+1)/25
        beam(side(s,a,1),side(s,b,1),.098,.054,oak*1.13,chamfer=.012)
        if i%2==0 and a<1.66:
            beam(side(s,a,.36)-V((.091*s,0,0)),side(s,a,.984)-V((.093*s,0,0)),.067,.057,oak,chamfer=.008)
    for x in [.061,.184,.307,.43,.553,.676,.799]:
        end=1.78 if x<.43 else 1.41 if x<.553 else 1.06 if x<.676 else .71 if x<.799 else .17
        beam((s*x,-1.99 if x<.799 else -1.21,.13),(s*x,end,.13),.119,.065,stain(1.72),chamfer=.005)
    # Fitted corner moulding protects the joint between planks and transom.
    beam((s*.65,-2.092,-.13),(s*.816,-2.092,.536),.067,.073,oak,chamfer=.009)
for i in range(5):
    z=-.224+i*.177
    w=.591+.061*i
    beam((-w,-2.06,z),(w,-2.06,z),.093,.174,mahogany*1.26,chamfer=.006)
beam((-.839,-2.06,.551),(.839,-2.06,.551),.115,.08,oak,chamfer=.012)
beam((0,-2.05,-.264),(0,2.36,-.14),.164,.12,mahogany,chamfer=.01)
beam((0,2.397,-.15),(0,2.397,.722),.098,.084,oak,chamfer=.016)
# Tapered foredeck and aft lockers, fitted benches and helm console.
for j in range(13):
    y=1.27+j*.085
    w=breadth(y)
    z=side(1,y,1).z
    beam((-w,y,z),(w,y,z),.082,.059,oak*(.85+.14*(j%2)),chamfer=.004)
for j in range(5):
    y=-1.97+.12*j
    beam((-breadth(y),y,.51),(breadth(y),y,.51),.114,.054,oak,chamfer=.006)
for y in [-.64,.62]:
    for dy in [-.267,.267]:
        beam((-.77,y+dy,.274),(.77,y+dy,.274),.071,.224,mahogany,chamfer=.01)
    beam((-.813,y,.392),(.813,y,.392),.638,.077,oak,chamfer=.013)
    beam((-.791,y-.337,.499),(.791,y-.337,.499),.059,.266,oak,chamfer=.022)
for x in [-.635,-.157]:post(x,.018,.166,.697,.066,.153,mahogany,chamfer=.01)
beam((-.705,.018,.645),(-.087,.018,.645),.208,.233,oak,chamfer=.025)
finish('LaunchWood',wood)

for s in [-1,1]:
    # Follow the curved cross-section through the waterline. A single
    # flat panel here would cut through the flared timber at the bow.
    for i in range(6):
        course(s,i*.1,min(.56,(i+1)*.1+.011),pine*(1-.035*(i%2)),.019)
    course(s,.563,.601,linen,.019)
    course(s,.827,.959,pine,.018)
    course(s,.787,.817,linen,.018)
    course(s,.87,.893,linen,.03)
    for y in [-.64,.62]:
        x=s*(.39 if y<0 else .36)
        beam((x-.355,y,.463),(x+.355,y,.463),.592,.087,hide,chamfer=.028)
        for i in range(8):
            u=x-.305+i*.087
            beam((u,y-.281,.506),(u,y+.281,.506),.086,.045,hide*1.65,chamfer=.014)
        beam((x-.354,y-.289,.541),(x+.354,y-.289,.541),.078,.169,hide*1.65,chamfer=.021)
        for dy in [-.278,.278]:rod((x-.337,y+dy,.512),(x+.337,y+dy,.512),.008,cream,6)
    for i in [4,11,16]:
        y=-2.06+4.46*i/25
        a=side(s,y,1)
        rod(a,a+V((.03*s,0,.036)),.023,linen)
for low,high,c in [(0,.56,pine),(.56,.604,linen),(.828,.951,pine)]:
    def edge(s,h):
        return (s*(.63+.196*h),-2.112,side(s,-2.06,h).z)
    quad(edge(-1,low),edge(1,low),edge(1,high),edge(-1,high),0,0,1,1,c)
# Enamel outboard cowling with vents, cream band and cavitation plate.
beam((0,-2.247,-.299),(0,-2.247,.62),.202,.191,black,chamfer=.036)
for z,h,c in [(.393,.178,black),(.509,.056,linen),(.641,.204,pine),(.755,.034,linen)]:
    beam((0,-2.484,z),(0,-2.037,z),.39,h,c,chamfer=min(.056,h*.32))
for j in range(4):
    beam((-.122,-2.49,.572+.033*j),(.122,-2.49,.572+.033*j),.012,.016,black,chamfer=.002)
beam((0,-2.45,-.101),(0,-2.09,-.101),.331,.041,black,chamfer=.01)
circle((-.39,-.155,.714),.154,.018,hide,'Y',32,10)
finish('LaunchEnamel',leather)
for s in [-1,1]:
    for i in range(25):
        a,b=-2.06+4.46*i/25,-2.06+4.46*(i+1)/25
        rod(side(s,a,.964)+V((.031*s,0,0)),side(s,b,.964)+V((.031*s,0,0)),.014,bronze,6)
    cleat(.61*s,-1.77,.546)
    rod((s*.518,1.41,.591),(s*.518,1.41,.648),.048,red if s==-1 else pine,12)
    for y in [-1.78,-.96,-.25,.35,.99,1.62]:
        a=side(s,y,.716)
        rod(a,a+V((s*.022,0,0)),.012,bronze,8)
cleat(0,1.95,.66)
for i in range(3):
    a=i*tau/3+.52
    rod((-.39,-.155,.714),(-.39+.147*cos(a),-.155,.714+.147*sin(a)),.011,bronze)
rod((-.39,.02,.713),(-.39,-.18,.713),.04,bronze,16)
rod((-.13,.016,.705),(-.13,-.061,.835),.012,silver)
rod((-.16,-.061,.835),(-.1,-.061,.835),.023,black)
for x in [-.563,-.231]:
    rod((x,-.086,.683),(x,-.097,.683),.05,bronze,16)
    rod((x,-.098,.683),(x,-.101,.683),.041,linen,16)
    rod((x,-.103,.683),(x-.018,-.103,.707),.004,black,6)
finish('LaunchMetal',metal)

bpy.ops.export_scene.gltf(filepath=str(root/'public/models/boat.glb'),export_format='GLB',
    export_vertex_color='ACTIVE',export_materials='NONE',export_animations=False)
for label,loc in [('Dock',(2,82,0)),('Launch',(4.48,89.5,0))]:
    parent=bpy.data.objects.new(label,None)
    scene.collection.objects.link(parent)
    parent.location=loc
    for obj in objects:
        if obj.name.startswith(label):obj.parent=parent
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        area.spaces.active.region_3d.view_location=(3,88,0)
        area.spaces.active.region_3d.view_distance=10
        area.spaces.active.shading.color_type='VERTEX'
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'blender/Boat.blend'),compress=True)
