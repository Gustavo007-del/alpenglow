"""Bake a polar height field and directional lighting for the distant ranges.
Run from the project root with numpy and Pillow. No reference images required.
"""
import numpy as np
from PIL import Image
from pathlib import Path

out = Path('public/textures')
N, M = 8192, 641
rng = np.random.default_rng(4993)
a = (np.arange(N, dtype='f') / N - .5) * np.float32(np.pi * 2)
r = np.linspace(555, 1755, M, dtype='f')[:, None]
x, z = r * np.sin(a), -r * np.cos(a)
def saturate(v):
    return np.clip(v, 0, 1)
def interp(u):
    u = saturate(u)
    return u*u*(3-2*u)
def noise(p, q, s):
    grid = rng.random((600,600), dtype='f') * 2 - 1
    u = p / s + 300.0
    v = q / s + 300.0
    ix, iz = np.floor(u).astype('i') % 598, np.floor(v).astype('i') % 598
    fx, fz = interp(u-np.floor(u)), interp(v-np.floor(v))
    return ((1-fz)*((1-fx)*grid[iz, ix] + fx*grid[iz, ix+1]) +
            fz*((1-fx)*grid[iz+1, ix]+fx*grid[iz+1,ix+1]))
def chain(theta, radius, sigma, mag):
    return mag * np.exp(-((a-theta)/sigma)**2 - ((r-radius)/(sigma*710))**2)
u, v = x.copy(), z.copy()
for freq, strength in [(170,51),(68,17),(34,7.5),(16,3.0),(8,1.6),(4,.85)]:
    u += noise(x,z,freq)*strength
    v += noise(x,z,freq)*strength
ru = np.sqrt(u*u+v*v)
near = 140+58*np.sin(6*a-.9)+30*np.cos(15*a+.2)+14*np.sin(36*a)
far = 245+50*np.sin(7*a-.6)+31*np.cos(17*a)+22*np.sin(31*a-.8)
h = np.maximum(near-.67*np.abs(ru-1010-76*np.sin(a*8)),
               far-.84*np.abs(ru-1470+125*np.cos(a*5)))
for args in [(-.55,1080,.19,175),(-.18,1420,.19,303),(-.06,1380,.16,239),
             (.26,1110,.25,253),(.37,1050,.17,242),(.52,1090,.21,186),
             (-1.3,1020,.4,295),(1.2,1100,.36,314),(2.4,1110,.38,304)]:
    h = np.maximum(h,chain(*args))
ridge = 0
for scale, amp in [(220,110),(100,54),(51,31),(24,16),(12,8),(6,4),(3,2.4),(1.7,1.15)]:
    n = np.abs(noise(u+v*.32,v*.81,scale))
    ridge += (.335-n)*amp
h += ridge * (.76 + .47*saturate(h/280))
h = np.maximum(h, -28)
h[:3] = -28
h[-1] = -28
# World-space derivatives and self-shadowing along the grazing sun direction.
dr, da = np.gradient(h)
dr /= r[1]-r[0]
da /= r*(2*np.pi/N)
dx = dr*np.sin(a) + da*np.cos(a)
dz = -dr*np.cos(a) + da*np.sin(a)
ny = 1/np.sqrt(1+dx*dx+dz*dz)
light = saturate((.81*dx+.53*dz+.315)*ny)
shadow, cov = 0, 0
for step in (3,7,14,26,45,75,110,180,280):
    sx,sz = x-.84*step,z-.54*step
    qr = np.clip(((np.sqrt(sx*sx+sz*sz)-555)/(r[1]-r[0])).round().astype('i'),0,M-1)
    qa = ((.5 + np.arctan2(sx,-sz)/(2*np.pi))*N).round().astype('i')%N
    other = h[qr,qa]
    shadow = np.maximum(shadow,interp((other-h-.30*step)/(.13*step+1.5)))
    cov += np.maximum(0, (np.roll(h,step,axis=1)+np.roll(h,-step,axis=1)-2*h)/(step*2))
ao = saturate(1-cov*.087)
snow = interp((h-148+ridge*.12+noise(x,z,44)*25)/105)*interp((ny-.53)/.34)
# R = directional light, G = occlusion, B = snow traces
lighting = np.stack((light*(1-.89*shadow),ao*(.44+.56*ny),snow),axis=-1)
Image.fromarray((lighting*255).astype('uint8')).save(out/'granite.webp',quality=91,method=5)
h[::5,::4].astype('<f4').tofile(out/'ridge.bin')
print('Peaks:',h.shape,h.max())
