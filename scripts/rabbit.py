"""Rebuild public/models/rabbit.glb from Mint's CC0 White Pet Rabbit.

Source and license: https://mint.gg/free-3d-models/white-pet-rabbit
CC0 1.0 https://creativecommons.org/publicdomain/zero/1.0/

Usage: python scripts/rabbit.py [optional-original.glb]
Requires only the Python standard library. Add a skin, individual guard hairs,
and subtle occlusion. Keep the source UVs and all three embedded PBR textures.
"""
from pathlib import Path
import hashlib
import json
from math import exp, sqrt
import random
import struct
import sys
import urllib.request

source = 'https://mint.gg/free-3d-models/download/white-pet-rabbit'
data = Path(sys.argv[1]).read_bytes() if len(sys.argv) > 1 else urllib.request.urlopen(source, timeout=45).read()
if hashlib.sha256(data).hexdigest() != 'a2ec7475066395c9515d5a4b4d82057221e7cec14e92ce82bfb5dbbc4c0c99cf':
    raise ValueError('Expected the original 19,128-triangle model. Check its shape before rigging a new version.')
size, = struct.unpack_from('<I', data, 12)
doc = json.loads(data[20:20+size])

def read(index):
    view = doc['bufferViews'][index]
    start = 28 + size + view['byteOffset']
    return data[start:start+view['byteLength']]

points = list(struct.iter_unpack('<3f', read(0)))
normals = list(struct.iter_unpack('<3f', read(1)))
uvs = list(struct.iter_unpack('<2f', read(2)))
triangles = list(struct.iter_unpack('<3I', read(3)))
textures = [read(i['bufferView']) for i in doc['images']]

# Joint pivots in the source model's Y-up coordinates, nose facing +Z.
rig = [
    ('Pelvis', None, (0, -.41, -.29)),
    ('Chest', 'Pelvis', (0, -.33, -.08)),
    ('Head', 'Chest', (0, -.11, .39)),
    ('Nose', 'Head', (0, .01, .89)),
    ('Tail', 'Pelvis', (0, -.68, -.68)),
]
for side, sign in [('L', 1), ('R', -1)]:
    rig.extend([
        ('Ear'+side, 'Head', (sign*.145, .314, .488)),
        ('Tip'+side, 'Ear'+side, (sign*.203, .54, .46)),
        ('Arm'+side, 'Chest', (sign*.165, -.438, .30)),
        ('Paw'+side, 'Arm'+side, (sign*.165, -.792, .448)),
        ('Thigh'+side, 'Pelvis', (sign*.23, -.444, -.403)),
        ('Hock'+side, 'Thigh'+side, (sign*.234, -.793, -.186)),
    ])
joint = {name: i for i, (name, _, _) in enumerate(rig)}

def fade(lo, hi, value):
    x = min(1, max(0, (value-lo)/(hi-lo)))
    return x*x*(3-2*x)

def skin(pos):
    x,y,z = pos
    side = 'L' if x>0 else 'R'
    # Keep the split at the sagittal plane confined to separate limbs.
    head = fade(.11, .56, z + .64*y)
    ear = fade(.30, .462, y) * fade(.264, .42, z) * fade(.034, .099, abs(x))
    head += (1-head)*ear
    nose = fade(.846, .936, z)*fade(.16, .036, abs(x))
    tip = fade(.485,.71,y)
    tail = fade(-.59,-.80,z) * fade(-.34,-.55,y) * fade(.282,.15,abs(x))
    arm = fade(-.425,-.779,y) * fade(.136, .355, z) * fade(.038,.127,abs(x))
    paw = fade(-.71,-.846,y)
    thigh = fade(-.189,-.795,y) * fade(.047,.234,abs(x)) * fade(.29, -.04, z)
    hock = fade(-.656,-.81,y) * fade(-.337,-.09,z)
    chest = fade(-.373,.24,z)
    weights = {
        'Ear'+side: ear*(1-tip), 'Tip'+side: ear*tip,
        'Nose': nose, 'Head': max(0, head-ear-nose),
        'Tail': tail, 'Arm'+side: arm*(1-paw), 'Paw'+side: arm*paw,
        'Thigh'+side: thigh*(1-hock), 'Hock'+side: thigh*hock,
    }
    free = max(0,1-sum(weights.values()))
    weights.update(Chest=chest*free, Pelvis=(1-chest)*free)
    best = sorted(weights.items(), key=lambda kv: -kv[1])[:4]
    indices = tuple(joint[k] for k, _ in best)
    total = sum(w for _,w in best)
    packed = [round(w*255/total) for _,w in best]
    packed[0] += 255 - sum(packed)
    return indices, tuple(packed)

def shade(pos, n):
    x,y,z = pos
    # Contact occlusion, chin shadow and a warmer saddle in the white coat.
    o = (.57+.43*fade(-.925,-.673,y)) * (.89+.11*fade(-1, .23, n[1]))
    o *= 1-.34*exp(-((y+.222)/.109)**2-((z-.604)/.178)**2)
    o *= 1-.19*exp(-((y+.555)/.26)**2-((z-.077)/.10)**2)
    saddle = exp(-((y-.064)/.61)**2-((z+.231)/.47)**2)
    return tuple(round(o*(a-b*saddle)) for a,b in [(183,27),(174,33),(159,39)])

colors = [shade(p,n) for p,n in zip(points, normals)]
skins = [skin(p) for p in points]
def unit(v):
    length = sqrt(sum(c*c for c in v)) or 1
    return tuple(c/length for c in v)

def cross(a,b):
    x,y,z = a
    i,j,k = b
    return y*k-z*j, z*i-x*k, x*j-y*i

# Single-pass short guard hairs, sampled from the coat. Each hair shares skin
# weights and samples the underlying texture at its root. Keep 16-bit indices.
rng = random.Random(23)
def mix(values,a,b,c):
    return tuple(a*i+b*j+c*k for i,j,k in zip(*values))

faces = list(triangles)
rng.shuffle(faces)
for face in faces:
    if len(points)+3 > 65535:
        break
    u,v = rng.random(), rng.random()
    if u+v > 1:
        u,v = 1-u,1-v
    def sample(values):
        return mix([values[i] for i in face], u,v,1-u-v)
    p = sample(points)
    x,y,z = p
    n = unit(sample(normals))
    if y < -.816 or n[1] < -.76 or z>.835 or (y>.304 and n[2]>.02):
        continue
    if .079<y<.285 and .63<z<.808 and abs(x)>.10:
        continue
    uv = sample(uvs)
    hair = skin(p)
    base = shade(p,n)
    width = rng.uniform(.003,.007)
    length = rng.uniform(.014,.052) * (1-.64*fade(.046,.415,y))
    if z<-.69:
        length *= 1.4
    flow = unit((.28*x+rng.uniform(-.41,.41), -.6+rng.uniform(-.34,.34), -.8+rng.uniform(-.42,.42)))
    # Comb the fibers down the flanks, lifting away from the surface.
    dot = sum(i*j for i,j in zip(flow,n))
    axis = unit(tuple(a+b*(rng.uniform(.43,.72)-dot) for a,b in zip(flow,n)))
    across = unit(cross(axis,n))
    size = len(points)
    triangles.append((size,size+1,size+2))
    level = rng.uniform(.74,1.09)
    for direction in (-1,1,0):
        if direction:
            new = tuple(c+direction*d*width-.0015*k for c,d,k in zip(p,across,n))
            tint = level
        else:
            new = tuple(c+length*d for c,d in zip(p,axis))
            tint = level+.23
        points.append(new)
        normals.append(n)
        uvs.append(uv)
        skins.append(hair)
        colors.append(tuple(min(255,round(c*tint)) for c in base))

doc['asset'].update(generator='rabbit.py',copyright='Mint - White Pet Rabbit (CC0 1.0), adapted for the meadow')
doc['nodes'] = [dict(name='Coat', mesh=0, skin=0)]
matrices = []
for i,(name,parent,p) in enumerate(rig):
    pivot = rig[joint[parent]][2] if parent else (0,0,0)
    kids = [1+j for j,(_,key,_) in enumerate(rig) if key==name]
    node = dict(name=name, translation=[a-b for a,b in zip(p,pivot)])
    if kids:
        node['children'] = kids
    doc['nodes'].append(node)
    x,y,z = p
    matrices.append((1,0,0,0,0,1,0,0,0,0,1,0,-x,-y,-z,1))

doc['scenes'] = [dict(nodes=[0,1])]
doc['bufferViews'],doc['accessors'] = [],[]
binary = bytearray()
def pad(blob, character=b'\x00'):
    return blob + character*(-len(blob)%4)
def write(blob):
    view = dict(buffer=0,byteLength=len(blob),byteOffset=len(binary))
    doc['bufferViews'].append(view)
    binary.extend(pad(blob))
    return len(doc['bufferViews'])-1

def accessor(items,fmt,kind,**options):
    pack = struct.Struct('<'+fmt).pack
    view = write(b''.join(pack(*v) for v in items))
    comp = dict(f=5126, H=5123, B=5121)[fmt[-1]]
    doc['accessors'].append(dict(bufferView=view,componentType=comp,count=len(items),type=kind,**options))
    return len(doc['accessors'])-1

primitive = doc['meshes'][0]['primitives'][0]
primitive['attributes'] = {
    'POSITION':accessor(points,'3f','VEC3',min=list(map(min,zip(*points))),max=list(map(max,zip(*points)))),
    'NORMAL':accessor(normals,'3f','VEC3'),
    'TEXCOORD_0':accessor([(round(x*65535),round(y*65535)) for x,y in uvs],'2H','VEC2',normalized=True),
    'COLOR_0':accessor([(*rgb,255) for rgb in colors],'4B','VEC4',normalized=True),
    'JOINTS_0':accessor([s[0] for s in skins],'4B','VEC4'),
    'WEIGHTS_0':accessor([s[1] for s in skins],'4B','VEC4',normalized=True)
}
primitive['indices'] = accessor([(i,) for f in triangles for i in f],'H','SCALAR')
doc['skins'] = [dict(joints=list(range(1,len(rig)+1)),skeleton=1,
                     inverseBindMatrices=accessor(matrices,'16f','MAT4'))]
for info,tex in zip(doc['images'],textures):
    info['bufferView'] = write(tex)
doc['buffers'] = [dict(byteLength=len(binary))]
doc['materials'][0]['pbrMetallicRoughness']['metallicFactor'] = 0
manifest = pad(json.dumps(doc,separators=(',',':')).encode(),b' ')
result = b'glTF' + struct.pack('<3I',2,28+len(manifest)+len(binary),len(manifest)) + b'JSON' + manifest
result += struct.pack('<I',len(binary))+b'BIN\x00'+binary
path = Path(__file__).resolve().parents[1]/'public/models/rabbit.glb'
path.parent.mkdir(exist_ok=True,parents=True)
path.write_bytes(result)
print(f'{len(triangles)} triangles, {len(result):,} bytes, {len(rig)} joints')
