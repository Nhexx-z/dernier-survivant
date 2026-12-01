"""Armes (Blender) → client/public/models/weapons.glb. Origine = poignée (paume de la main), canon vers -Y (avant)."""
import os
import sys
import math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
import blib as B
import bake as K

B.reset()
steel = B.mat_principled('w_steel', B.srgb('#2a2d31'), 0.38, 0.85)
poly = B.mat_principled('w_poly', B.srgb('#1b1c1e'), 0.6, 0.0)
wood = B.mat_principled('w_wood', B.srgb('#6a4226'), 0.55, 0.0)
red = B.mat_principled('w_red', B.srgb('#8e1c16'), 0.35, 0.3)
brass = B.mat_principled('w_brass', B.srgb('#a8843a'), 0.3, 1.0)
olive = B.mat_principled('w_olive', B.srgb('#4a4f2c'), 0.6, 0.1)
chrome = B.mat_principled('w_chrome', B.srgb('#b8bcc2'), 0.2, 1.0)


def box(n, sx, sy, sz, x, y, z, m, rx=0, bev=True):
    o = B.prim('cube', n, size=(sx / 2, sy / 2, sz / 2), loc=(x, y, z), rot=(rx, 0, 0))
    if bev:
        b = o.modifiers.new('bv', 'BEVEL'); b.width = min(sx, sy, sz) * 0.18; b.segments = 2
        B.apply_mods(o)
    B.set_mat(o, m)
    return o


def cyl(n, r, L, x, y, z, m, axis='Y', seg=16, r2=None):
    rot = (math.pi / 2, 0, 0) if axis == 'Y' else (0, 0, 0)
    o = B.prim('cyl', n, loc=(x, y, z), rot=rot, seg=seg, r1=r, r2=r if r2 is None else r2, depth=L)
    B.shade_smooth(o)
    B.set_mat(o, m)
    return o


def finish(objs, name):
    o = K.join_with_mats(objs, name)
    for p in o.data.polygons:
        p.use_smooth = True
    o.data.set_sharp_from_angle(angle=math.radians(35)) if hasattr(o.data, 'set_sharp_from_angle') else None
    return o


out = []
# Pistolet (≈ 20 cm)
out.append(finish([
    box('slide', 0.03, 0.19, 0.032, 0, -0.07, 0.055, steel),
    box('frame', 0.028, 0.15, 0.022, 0, -0.06, 0.03, poly),
    box('grip', 0.03, 0.04, 0.11, 0, 0.0, -0.01, poly, rx=-0.28),
    box('guard', 0.008, 0.045, 0.006, 0, -0.04, 0.0, poly),
    cyl('muzzle', 0.007, 0.01, 0, -0.168, 0.058, chrome),
    box('sight', 0.006, 0.01, 0.008, 0, -0.155, 0.075, steel),
], 'pistol'))
# Fusil à pompe (≈ 95 cm)
out.append(finish([
    cyl('barrel', 0.012, 0.55, 0, -0.42, 0.045, steel),
    cyl('tube', 0.011, 0.42, 0, -0.35, 0.018, steel),
    box('recv', 0.034, 0.2, 0.06, 0, -0.07, 0.035, steel),
    box('pump', 0.04, 0.16, 0.036, 0, -0.38, 0.018, wood),
    box('grip', 0.032, 0.05, 0.1, 0, 0.02, -0.02, wood, rx=-0.35),
    box('stock', 0.036, 0.26, 0.07, 0, 0.17, 0.01, wood, rx=0.12),
    box('pad', 0.038, 0.02, 0.085, 0, 0.3, 0.0, poly, rx=0.12),
    cyl('bead', 0.003, 0.006, 0, -0.69, 0.06, brass, axis='Z'),
], 'shotgun'))
# Lance-flammes (≈ 80 cm)
out.append(finish([
    cyl('main', 0.022, 0.5, 0, -0.3, 0.05, steel),
    cyl('nozzle', 0.03, 0.12, 0, -0.6, 0.05, steel, r2=0.022),
    cyl('tip', 0.034, 0.03, 0, -0.665, 0.05, chrome),
    cyl('tank', 0.035, 0.3, 0, -0.22, -0.01, red),
    box('grip', 0.03, 0.045, 0.1, 0, 0.02, -0.01, poly, rx=-0.3),
    box('fgrip', 0.03, 0.04, 0.09, 0, -0.42, 0.0, poly, rx=0.2),
    cyl('hose', 0.01, 0.3, 0, 0.1, 0.02, poly),
    cyl('pilot', 0.006, 0.02, 0, -0.665, 0.02, brass),
], 'flamer'))
# Lance-roquettes porté dans le dos (origine : centre du tube)
out.append(finish([
    cyl('tubeL', 0.055, 0.95, 0, 0, 0, olive),
    cyl('ringA', 0.06, 0.04, 0, -0.45, 0, poly),
    cyl('ringB', 0.06, 0.04, 0, 0.45, 0, poly),
    box('sight', 0.03, 0.08, 0.05, 0.04, -0.1, 0.05, poly),
], 'rocket'))
# Réservoirs dorsaux du lance-flammes
out.append(finish([
    cyl('t1', 0.06, 0.42, -0.065, 0, 0, red, axis='Z'),
    cyl('t2', 0.06, 0.42, 0.065, 0, 0, red, axis='Z'),
    cyl('c1', 0.025, 0.04, -0.065, 0, 0.23, chrome, axis='Z'),
    cyl('c2', 0.025, 0.04, 0.065, 0, 0.23, chrome, axis='Z'),
    box('strap', 0.2, 0.03, 0.04, 0, 0, 0.12, poly),
], 'tanks'))
B.export_glb(os.path.join(B.MODELS, 'weapons.glb'), out, anim=False)
print('ok', [o.name for o in out])
