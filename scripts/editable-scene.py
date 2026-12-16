"""Build an editable scene from web geometry and the three standalone Blender models.
Run with background Blender from the project directory, with Node.js on PATH.
"""
import bpy
import numpy as np
from pathlib import Path
from mathutils import Matrix, Vector
import math, json, subprocess, tempfile, sys, shutil

if not bpy.app.background:
    raise RuntimeError("Use background Blender so this does not replace an active scene.")
root=Path(__file__).resolve().parents[1]
out=root/'blender'
models=root/'public'/'models'
textures=root/'public'/'textures'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.name="Alpenglow | Alpine valley"
scene.unit_settings.system='METRIC'
scene.world=bpy.data.worlds.new('Sky • mountain air')
scene.world.color=(.41,.55,.75)
if scene.world.node_tree is None:scene.world.use_nodes=True
background=next(n for n in scene.world.node_tree.nodes if n.type=='BACKGROUND')
background.inputs['Color'].default_value=(.65,.92,1.3,1.)
background.inputs['Strength'].default_value=.94
scene.render.resolution_x=1680
scene.render.resolution_y=900
scene.render.resolution_percentage=100
scene.view_settings.view_transform='AgX'
scene.render.engine='CYCLES'
scene.cycles.samples=16
scene.cycles.use_denoising=True
scene.cycles.transparent_max_bounces=32

def collection(name,parent=None):
    c=bpy.data.collections.new(name)
    (parent or scene.collection).children.link(c)
    return c

land=collection('01  •  Meadow and mountains')
lake=collection('02  •  Water and shore')
woods=collection('03  •  Forest')
plants=collection('04  •  Grass and flowers')
houses=collection('05  •  Cabins')
hero=collection('06  •  Rabbit')
lighting=collection('07  •  Sun and camera')

def mesh(name,verts,faces,mat,parent,colors=None,uv=None,smooth=False):
    geo=bpy.data.meshes.new(name)
    verts=np.asarray(verts,dtype='f')
    faces=np.asarray(faces,dtype='i')
    geo.vertices.add(len(verts))
    geo.vertices.foreach_set('co',verts.ravel())
    geo.loops.add(faces.size)
    geo.loops.foreach_set('vertex_index',faces.ravel())
    geo.polygons.add(len(faces))
    geo.polygons.foreach_set('loop_start',np.arange(0,faces.size,faces.shape[1],dtype='i'))
    if smooth: geo.polygons.foreach_set('use_smooth',np.ones(len(faces),dtype='?'))
    geo.update(calc_edges=True)
    if uv is not None:
        uv=np.asarray(uv,dtype='f')
        layer=geo.uv_layers.new()
        layer.data.foreach_set('uv',uv[faces].ravel())
    if colors is not None:
        colors=np.asarray(colors,dtype='f')
        attr=geo.color_attributes.new(name='Tint',type='FLOAT_COLOR',domain='POINT')
        rgba=np.ones((len(verts),4),dtype='f')
        rgba[:,:3]=colors
        attr.data.foreach_set('color',rgba.ravel())
    geo.materials.append(mat)
    ob=bpy.data.objects.new(name,geo)
    parent.objects.link(ob)
    return ob

def material(name,color,texture=None,tint=False,alpha=False):
    m=bpy.data.materials.new(name)
    m.diffuse_color=(*color,1.)
    if m.node_tree is None:m.use_nodes=True
    n=m.node_tree.nodes
    link=m.node_tree.links.new
    shader=next(i for i in n if i.type=='BSDF_PRINCIPLED')
    shader.inputs['Roughness'].default_value=.82
    base=shader.inputs['Base Color']
    base.default_value=(*color,1.)
    rgb=None
    if texture:
        im=bpy.data.images.load(str(texture),check_existing=True)
        tex=n.new('ShaderNodeTexImage')
        tex.image=im
        tex.location=(-760,280)
        rgb=tex.outputs['Color']
        if alpha:
            link(tex.outputs['Alpha'],shader.inputs['Alpha'])
            m.surface_render_method='DITHERED'
    if tint:
        attr=n.new('ShaderNodeVertexColor')
        attr.layer_name='Tint'
        attr.location=(-760,-100)
        if rgb:
            mix=n.new('ShaderNodeMixRGB')
            mix.blend_type='MULTIPLY'
            mix.inputs[0].default_value=1.
            link(rgb,mix.inputs[1])
            link(attr.outputs['Color'],mix.inputs[2])
            mix.location=(-390,120)
            rgb=mix.outputs[0]
        else:
            rgb=attr.outputs['Color']
    if rgb:link(rgb,base)
    return m

def aerial_perspective():
    # A subtle distance tint on the landscape keeps this lightweight in Cycles.
    for name in ['Hayfield • moss and grass','High mountains • crags','fir-1 • cutout','fir-2 • cutout','aspen • cutout']:
        mat=bpy.data.materials.get(name)
        if not mat:continue
        nodes=mat.node_tree.nodes
        link=mat.node_tree.links.new
        shader=next(n for n in nodes if n.type=='BSDF_PRINCIPLED')
        camera=nodes.new('ShaderNodeCameraData')
        camera.location=(-810,-325)
        mist=nodes.new('ShaderNodeMapRange')
        mist.location=(-410,-300)
        mist.label='Aerial perspective'
        mist.inputs['From Min'].default_value=35.
        mist.inputs['From Max'].default_value=880.
        mist.inputs['To Max'].default_value=.71
        link(camera.outputs['View Distance'],mist.inputs['Value'])
        shader.inputs['Emission Color'].default_value=(.165,.335,.55,1.)
        link(mist.outputs['Result'],shader.inputs['Emission Strength'])

def grid(rows,cols):
    start=np.arange(rows*cols,dtype='i').reshape(rows,cols)[:-1,:-1].ravel()
    return np.stack([start,start+cols,start+cols+1,start+1],axis=1)
def xyz(a):
    return a[:,[0,2,1]]*np.array([1.,-1.,1.],dtype='f')

def terrain():
    p=xyz(read('terrain',3))
    n=round(len(p)**.5)
    tree=read('forest',1)
    meadow=np.array([2.1,2.5,.64],dtype='f')
    shade=np.array([.55,1.15,.57],dtype='f')
    colors=meadow*(1.-tree)+shade*tree
    colors[p[:,2]<.45]=[1.1,.97,1.05]
    m=material('Hayfield • moss and grass',(.43,.54,.11),textures/'grass_ground.jpg',True)
    mesh('Rolling meadow',p,grid(n,n),m,land,colors,p[:,:2]*.062,True)
    z=np.fromfile(textures/'ridge.bin',dtype='<f4').reshape(129,2048)
    z=np.column_stack([z,z[:,0]])
    r=np.linspace(555,1755,129)[:,None]
    a=np.linspace(-math.pi,math.pi,2049)[None,:]
    v=np.stack([np.sin(a)*r,np.cos(a)*r,z],axis=2).reshape(-1,3)
    snow=np.clip((z.ravel()-212)*.008,0,.94)[:,None]
    tint=(1-snow)*np.array([.47,.72,1.2])+snow*np.array([2.1,2.4,2.7])
    rock=material('High mountains • crags',(.16,.22,.32),textures/'rocky_terrain.jpg',True)
    mesh('Mountain range',v,grid(129,2049)[:,::-1],rock,land,tint,v[:,:2]*.012,True)

def shore():
    water=material('Alpine lake • ripples',(.035,.21,.29))
    nodes=water.node_tree.nodes
    shader=next(i for i in nodes if i.type=='BSDF_PRINCIPLED')
    shader.inputs['Roughness'].default_value=.16
    shader.inputs['IOR'].default_value=1.333
    shader.inputs['Metallic'].default_value=.27
    noise=nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value=295.
    noise.inputs['Detail'].default_value=4.
    noise.location=(-680,100)
    normal=nodes.new('ShaderNodeBump')
    normal.inputs['Strength'].default_value=.31
    normal.inputs['Distance'].default_value=.075
    normal.location=(-350,90)
    water.node_tree.links.new(noise.outputs['Fac'],normal.inputs['Height'])
    water.node_tree.links.new(normal.outputs['Normal'],shader.inputs['Normal'])
    x,y=np.meshgrid(np.linspace(-154,154,241),np.linspace(89,-89,153))
    v=np.stack((x,y,x*0),axis=2).reshape(-1,3)
    ob=mesh('Lake • animated surface',v,grid(153,241),water,lake,smooth=True)
    ob.location=(27,150,0)
    ob.shape_key_add(name='Still water')
    for j,(h,fx,fz,w) in enumerate([(.024,1.2,2.,1.2),(.017,2.9,-1.65,1.54)]):
        for k,trig in enumerate([np.sin,np.cos]):
            key=ob.shape_key_add(name=('Swell','Ripple')[j]+' '+('A','B')[k])
            q=v.copy()
            q[:,2]=h*trig((q[:,0]+27)*fx+(-q[:,1]-150)*fz)
            key.data.foreach_set('co',q.astype('f').ravel())
            key.slider_min=-1.
            key.driver_add('value').driver.expression=('cos','sin')[k]+f'((frame-1)*{w}/24)'
    m=material('Reeds • amber tips',(.32,.35,.07),tint=True)
    p=xyz(read('reeds',3))
    mesh('Reeds',p,np.arange(len(p)).reshape(-1,3),m,lake,read('reed-colors',3))
    rock=material('Shore • wet stones',(.2,.17,.15),textures/'rocky_terrain.jpg',True)
    base=read('stone',3)
    transforms=read('stone-offsets',16).reshape(-1,4,4)
    p=(base@transforms[:,:3,:3]+transforms[:,3:4,:3]).reshape(-1,3)
    tint=np.repeat(read('stone-colors',3),len(base),axis=0)
    mesh('Shoreline stones',xyz(p),np.arange(len(p)).reshape(-1,3),rock,lake,tint,np.tile(base[:,[0,2]]*.3,(len(transforms),1)),True)

def library(name,extras=()):
    with bpy.data.libraries.load(str(out/(name+'.blend')),link=False) as (src,dst):
        assert name in src.collections,(name,src.collections)
        dst.collections=[name]
        dst.materials=[m for m in src.materials if m in extras]
    return dst.collections[0]
def instance(name,source,parent,location,angle,scale):
    obj=bpy.data.objects.new(name,None)
    obj.instance_type='COLLECTION'
    obj.instance_collection=source
    obj.empty_display_size=.34
    obj.location=location
    obj.rotation_euler.z=angle
    obj.scale=(scale,)*3
    parent.objects.link(obj)
    return obj
def place(source,target,position,angle,scale=1.):
    target.children.link(source)
    transform=Matrix.Translation(position)@Matrix.Rotation(angle,4,'Z')@Matrix.Scale(scale,4)
    bpy.context.view_layer.update()
    for ob in source.all_objects:
        if not ob.parent:ob.matrix_world=transform@ob.matrix_world
def models_in_valley():
    colors=['Cabin • Blue','Cabin • Slate']
    source=library('Cabin',colors)
    variants=[source]
    for color in colors:
        variant=bpy.data.collections.new(color)
        for part in source.all_objects:
            clone=part.copy()
            variant.objects.link(clone)
            if clone.material_slots and color in bpy.data.materials:
                clone.material_slots[0].link='OBJECT'
                clone.material_slots[0].material=bpy.data.materials[color]
        variants.append(variant)
    for i,(x,z,a,s,roof,y) in enumerate(layout['cabins']):
        if i:
            instance('Hay hut %02d'%(i+1),variants[roof],houses,(x,-z,y-.025),a,s)
        else:
            editable=bpy.data.collections.new('Hay hut 01 • edit parts')
            for part in variants[roof].all_objects:editable.objects.link(part.copy())
            place(editable,houses,(x,-z,y-.025),a,s)
    rabbit=library('Rabbit')
    place(rabbit,hero,(0,0,layout['spawn']+.013),math.pi-1.18)
    fir=library('Fir')
    far=read('trees',7)
    near=(far[:,0]**2+(far[:,2]-4.8)**2<37**2)&(far[:,4]!=2)
    for x,y,z,h,t,var,angle in far[near]:
        instance('Fir',fir,woods,(x,-z,y+.17),angle,h/10.44)
    far=far[~near]
    for i,name in enumerate(['fir-1','fir-2','aspen']):
        p=far[far[:,4]==i]
        if not len(p):continue
        m=material(name+' • cutout',(.09,.24,.064),models/(name+'.png'),alpha=True)
        tex=next(n.image for n in m.node_tree.nodes if n.type=='TEX_IMAGE')
        w=p[:,3]*tex.size[0]/tex.size[1]*(.87+.26*p[:,5])
        base=xyz(p[:,:3])
        base[:,2]-=.017*p[:,3]
        a=np.arctan2(base[:,0],base[:,1]+4.8)
        step=np.stack([np.cos(a)*w/2,-np.sin(a)*w/2,0*w],axis=1)
        up=np.stack([w*0,w*0,p[:,3]],axis=1)
        verts=np.stack([base-step,base+step,base+step+up,base-step+up],axis=1).reshape(-1,3)
        st=np.tile([[0,0],[1,0],[1,1],[0,1]],(len(p),1))
        mesh(name+' • distant trees',verts,np.arange(len(verts)).reshape(-1,4),m,woods,uv=st)

def wildflowers():
    points=read('plants',6)
    base=xyz(points[:,:3])
    base[:,2]-=.021
    a,b,c=points[:,3:].T
    st=np.stack([np.cos(a*6.283),np.sin(a*6.283),0*a],axis=1)
    dx=st*(.005+.008*b)[:,None]
    bend=(st*.31+np.array([.19,-.09,0]))*(.13+c*.147)[:,None]
    up=np.stack([a*0,a*0,.115+c*.16],axis=1)
    verts=np.stack([base-dx,base+dx,base+.4*dx+.61*up+.27*bend,
                    base-.4*dx+.61*up+.27*bend,base+up+bend],axis=1).reshape(-1,3)
    faces=(np.arange(len(points))[:,None,None]*5+np.array([[0,1,2],[0,2,3],[3,2,4]])).reshape(-1,3)
    tint=np.stack([.085+b*.38,.21+b*.25,.017+c*.033],axis=1)
    cols=(tint[:,None,:]*np.array([.24,.24,.91,.91,1.48])[None,:,None]).reshape(-1,3)
    m=material('Summer grass • blade gradients',(.29,.34,.05),tint=True)
    mesh('Grass • ridge patch',verts,faces,m,plants,cols)
    stems=[]; faces=[]; colors=[]
    for p,q in zip(base[::230],points[::230]):
        a,b,c=q[3:]
        peak=p+np.array([.042,.02,.26+.14*b])
        j=len(stems)
        stems.extend([p-[.004,0,0],p+[.004,0,0],peak])
        faces.append([j,j+1,j+2])
        colors.extend([[.11,.29,.03]]*3)
        petal=(.97,.7,.07) if b>.69 else ((.41,.21,.86) if b<.23 else (.96,.91,.73))
        for k in range(10):
            t=k*.62832+a
            radial=np.array([math.cos(t),math.sin(t),.33+math.sin(t)*.4])
            spread=np.array([-math.sin(t),math.cos(t),0])*.007
            j=len(stems)
            stems.extend([peak,peak+radial*.029-spread,peak+radial*.042,peak+radial*.029+spread])
            faces.extend([[j,j+1,j+2],[j,j+2,j+3]])
            colors.extend([(.9,.38,.027),petal,petal,petal])
    m=material('Meadow petals',(.92,.72,.4),tint=True)
    mesh('Wildflowers • ridge patch',stems,faces,m,plants,colors)

def setup_view():
    x,y,z=layout['sun']
    light=bpy.data.lights.new('Low sun','SUN')
    light.energy=5.3
    light.angle=.049
    light.color=(1.,.77,.49)
    sun=bpy.data.objects.new('Golden hour',light)
    lighting.objects.link(sun)
    sun.location=(0,0,38)
    sun.rotation_euler=Vector((-x,z,-y)).to_track_quat('-Z','Y').to_euler()
    data=bpy.data.cameras.new('Ridge viewpoint')
    cam=bpy.data.objects.new('Meadow camera',data)
    lighting.objects.link(cam)
    data.sensor_fit='VERTICAL'
    data.angle_y=math.radians(46)
    data.clip_start=.052
    data.clip_end=3000
    cam.location=(0,-math.cos(.34)*5.1,layout['spawn']+.322+5.1*math.sin(.34))
    cam.rotation_euler=(math.pi/2-.14,0,0)
    scene.camera=cam
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                space=area.spaces.active
                space.clip_end=3800.
                space.clip_start=.045
                space.shading.type='MATERIAL'
                space.shading.use_scene_world=True
                space.shading.use_scene_lights=True
                space.shading.color_type='MATERIAL'
                space.shading.show_cavity=True
                space.overlay.show_overlays=False
                space.region_3d.view_distance=6
                space.region_3d.view_location=(0,0,layout['spawn']+.45)
                space.region_3d.view_rotation=cam.rotation_euler.to_quaternion()
                space.region_3d.view_perspective='CAMERA'
                space.region_3d.view_camera_zoom=14
    scene['Note']='Use Material Preview or Rendered view for packed textures. Edit the first hut directly. The other huts and firs use collection instances.'
    scene['Landscape']='WebGL wind, camera-facing foliage and creature controls run on the website. This scene has editable grass samples, static tree cards and an animated lake.'

def build(folder):
    global layout,read
    layout=json.loads((folder/'scene.json').read_text())
    def read(name,n):return np.fromfile(folder/(name+'.bin'),dtype='<f4').reshape(-1,n)
    terrain()
    shore()
    wildflowers()
    models_in_valley()
    aerial_perspective()
    setup_view()
    bpy.context.view_layer.update()
    bpy.ops.file.pack_all()
    for img in bpy.data.images:
        if img.source=='FILE':
            assert img.packed_file, img.name
    scene.frame_set(1)
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'Alpenglow.blend'),compress=True)

if '--' in sys.argv:
    build(Path(sys.argv[sys.argv.index('--')+1]).resolve())
else:
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run([shutil.which('node') or 'node',str(root/'scripts/blender-layout.mjs'),tmp],cwd=root,check=True)
        build(Path(tmp))

