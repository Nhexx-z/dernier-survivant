"""Vêtements, coiffures et accessoires : volumes « gonflés » autour du corps, remaillés en surfaces propres."""
import math
from mathutils import Vector
import blib as B
import human as H


def tag(o, group):
    """Marque tous les sommets d'une pièce rigide (attachée à un seul os)."""
    vg = o.vertex_groups.new(name=group)
    vg.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
    return o


def pants(p, J, mat, cargo=False, cuff=0.13, top=1.07, loose=0.014):
    parts = H.body_parts(p, J, inflate=loose, arms=False, hands=False, lower=top + 0.02)
    s = p.get('scale', 1)
    if cargo:
        for sx in (-1, 1):
            K = J['thigh.' + ('L' if sx > 0 else 'R')].lerp(J['shin.' + ('L' if sx > 0 else 'R')], 0.5)
            parts.append(B.prim('cube', 'pk', size=(0.03 * s, 0.05 * s, 0.065 * s), loc=K + Vector((0.075 * sx * s, -0.0, 0.0)), rot=(0, 0, 0)))
    o = B.union_remesh(parts, 'pants', voxel=0.007, smooth=0.5, smooth_iter=6)
    B.delete_verts(o, lambda v: v.z < cuff * s or v.z > top * s)
    B.decimate_to(o, 5000)
    B.set_mat(o, mat)
    return o


def top(p, J, mat, sleeve='long', hem=0.9, loose=0.022, neck=1.5, hood=False, collar=None, collar_mat=None, zip_mat=None):
    """Haut (veste, sweat, chemise). sleeve : long | short | none."""
    s = p.get('scale', 1)
    parts = H.body_parts(p, J, inflate=loose, legs=False, hands=False, arms=sleeve != 'none', upper=hem)
    if sleeve == 'short':
        pass
    o = B.union_remesh(parts, 'top', voxel=0.007, smooth=0.5, smooth_iter=6)
    # coupe : bas du vêtement, col, manches
    def cut(v):
        if v.z < hem * s:
            return True
        if v.z > neck * s and abs(v.x) < 0.08 * s:
            return True
        if sleeve == 'short':
            for side, sx in (('L', 1), ('R', -1)):
                S, E = J['upperarm.' + side], J['forearm.' + side]
                d = (E - S)
                t = (v - S).dot(d) / d.length_squared
                if t > 0.55 and (v.x * sx) > 0.2 * s:
                    return True
        else:
            for side, sx in (('L', 1), ('R', -1)):
                W, E = J['hand.' + side], J['forearm.' + side]
                d = (W - E)
                t = (v - E).dot(d) / d.length_squared
                if t > 0.9 and (v.x * sx) > 0.3 * s:
                    return True
        return False
    B.delete_verts(o, cut)
    B.decimate_to(o, 7000)
    B.set_mat(o, mat)
    res = [o]
    if hood:
        h = B.union_remesh([
            B.prim('sphere', 'hd', size=(0.13 * s, 0.075 * s, 0.07 * s), loc=(0, 0.1 * s, 1.47 * s), rot=(0.3, 0, 0)),
            B.capsule('hd2', Vector((-0.1 * s, 0.02 * s, 1.47 * s)), Vector((0.1 * s, 0.02 * s, 1.47 * s)), 0.045 * s),
        ], 'hood', voxel=0.006, smooth=0.5, smooth_iter=4)
        B.decimate_to(h, 1500)
        B.set_mat(h, mat)
        res.append(h)
    if collar:
        c = B.torus('collar', 0.072 * s * collar, 0.022 * s * collar, loc=(0, 0.012 * s, 1.475 * s), rot=(0.12, 0, 0), seg=32, rings=10)
        B.shade_smooth(c)
        B.set_mat(c, collar_mat or mat)
        res.append(c)
    if zip_mat:
        z = B.capsule('zip', Vector((0, -0.125 * s, hem * s + 0.02)), Vector((0, -0.118 * s, 1.43 * s)), 0.006 * s, seg=6, rings=2, sx=1.0, sy=0.6)
        B.deform(z, lambda v: Vector((v.x, v.y - 0.012 * s * max(0, 1 - abs(v.z - 1.24 * s) / 0.25), v.z)))
        B.set_mat(z, zip_mat)
        res.append(z)
    return res


def boots(p, J, mat, sole_mat, high=0.2):
    s = p.get('scale', 1)
    res = []
    for side, sx in (('L', 1), ('R', -1)):
        A, T = J['foot.' + side], J['toe.' + side]
        parts = [
            B.capsule('bt', Vector((A.x, A.y + 0.035 * s, 0.045 * s)), Vector((T.x, T.y - 0.035 * s, 0.045 * s)), 0.05 * s, 0.045 * s, sx=0.82, sy=1.0),
            B.capsule('sh', Vector((A.x, A.y + 0.01 * s, 0.05 * s)), Vector((A.x, A.y + 0.005 * s, high * s)), 0.058 * s, 0.05 * s),
        ]
        o = B.union_remesh(parts, 'boot', voxel=0.005, smooth=0.5, smooth_iter=4)
        B.delete_verts(o, lambda v: v.z < 0.012 * s)
        B.decimate_to(o, 1200)
        B.set_mat(o, mat)
        sole = B.loft('sole', [(0.0, A.x, (A.y + T.y) / 2 - 0.01 * s, 0.05 * s, 0.155 * s), (0.022 * s, A.x, (A.y + T.y) / 2 - 0.01 * s, 0.052 * s, 0.158 * s)], seg=24)
        B.set_mat(sole, sole_mat)
        res += [o, sole]
    return res


def gloves(p, J, mat):
    o = B.union_remesh(H.body_parts(p, J, inflate=0.004, legs=False, arms=False, torso=False, hands=True), 'gloves', voxel=0.004, smooth=0.5, smooth_iter=4)
    B.decimate_to(o, 2000)
    B.set_mat(o, mat)
    return o


def hands(p, J, mat):
    o = B.union_remesh(H.body_parts(p, J, inflate=0.0, legs=False, arms=False, torso=False, hands=True), 'hands', voxel=0.004, smooth=0.5, smooth_iter=4)
    # avant-bras courts sous la manche
    B.decimate_to(o, 1800)
    B.set_mat(o, mat)
    return o


def forearms(p, J, mat):
    s = p.get('scale', 1)
    parts = []
    for side in ('L', 'R'):
        E, W = J['forearm.' + side], J['hand.' + side]
        S = J['upperarm.' + side]
        parts.append(B.capsule('fa', S.lerp(E, 0.5), E, 0.042 * s, 0.04 * s))
        parts.append(B.capsule('fa2', E, W.lerp(E, 0.05), 0.04 * s, 0.029 * s))
    o = B.union_remesh(parts, 'forearms', voxel=0.005, smooth=0.5, smooth_iter=4)
    B.decimate_to(o, 1600)
    B.set_mat(o, mat)
    return o


def belt(p, mat, buckle_mat, z=1.02, rx=0.165, ry=0.115):
    s = p.get('scale', 1)
    b = B.loft('belt', [(z * s - 0.022 * s, 0, 0.006 * s, rx * s, ry * s), (z * s + 0.022 * s, 0, 0.006 * s, rx * s * 0.99, ry * s * 0.99)], seg=40, cap=False)
    B.set_mat(b, mat)
    bk = B.prim('cube', 'buckle', size=(0.03 * s, 0.006 * s, 0.024 * s), loc=(0, -(ry + 0.004) * s, z * s))
    B.set_mat(bk, buckle_mat)
    return [b, bk]


def backpack(p, mat, strap_mat):
    s = p.get('scale', 1)
    body = B.union_remesh([
        B.prim('cube', 'bp', size=(0.15 * s, 0.07 * s, 0.2 * s), loc=(0, 0.19 * s, 1.25 * s)),
        B.prim('cube', 'bp2', size=(0.11 * s, 0.04 * s, 0.09 * s), loc=(0, 0.26 * s, 1.2 * s)),
        B.prim('sphere', 'roll', size=(0.17 * s, 0.05 * s, 0.05 * s), loc=(0, 0.18 * s, 1.47 * s)),
    ], 'backpack', voxel=0.008, smooth=0.6, smooth_iter=6)
    B.decimate_to(body, 1500)
    B.set_mat(body, mat)
    res = [tag(body, 'rig:chest')]
    for sx in (-1, 1):
        pts = [(0.085 * sx, 0.15, 1.40), (0.095 * sx, 0.06, 1.505), (0.1 * sx, -0.07, 1.47), (0.105 * sx, -0.158, 1.36),
               (0.11 * sx, -0.158, 1.22), (0.135 * sx, -0.11, 1.1), (0.16 * sx, 0.0, 1.08), (0.13 * sx, 0.15, 1.12)]
        pts = [Vector(q) * s for q in pts]
        out = lambda c: (c.x, c.y, 0.0) if abs(c.y) > 0.0 else (0, 0, 1)
        st = B.sweep('strap', pts, 0.042 * s, 0.008 * s, normal_hint=lambda c: (c.x * 0.3, c.y, 0.35), samples=5)
        B.set_mat(st, strap_mat)
        res.append(tag(st, 'rig:chest'))
    return res


def vest(p, mat, pouch_mat):
    s = p.get('scale', 1)
    parts = H.body_parts(p, H.skeleton(p), inflate=0.04, legs=False, arms=False, hands=False, upper=1.04, lower=1.44)
    for i, x in enumerate((-0.09, -0.03, 0.03, 0.09)):
        parts.append(B.prim('cube', 'pouch', size=(0.026 * s, 0.03 * s, 0.045 * s), loc=(x * s, -0.155 * s, 1.12 * s)))
    o = B.union_remesh(parts, 'vest', voxel=0.007, smooth=0.5, smooth_iter=4)
    B.decimate_to(o, 3000)
    B.set_mat(o, mat)
    return [o]


def hair_cap(p, c, mat, style='short', s=1.0):
    """Coiffures. c : centre de la tête."""
    V = lambda x, y, z: c + Vector((x * s, y * s, z * s))
    res = []
    if style in ('short', 'curly', 'buzz', 'pony', 'under'):
        th = {'short': 0.009, 'curly': 0.016, 'buzz': 0.003, 'pony': 0.007, 'under': 0.008}[style]
        parts = [B.prim('sphere', 'hc', size=((0.079 + th) * s, (0.096 + th) * s, (0.106 + th) * s), loc=V(0, 0.012, 0.018)),
                 B.prim('sphere', 'hf', size=((0.067 + th) * s, (0.071 + th) * s, (0.071 + th) * s), loc=V(0, -0.016, 0.032))]
        if style == 'short':
            parts.append(B.prim('sphere', 'fr', size=(0.06 * s, 0.04 * s, 0.03 * s), loc=V(0.008, -0.055, 0.085), rot=(0.4, 0, 0.2)))
        o = B.union_remesh(parts, 'hair', voxel=0.004, smooth=0.5, smooth_iter=4)
        # ligne des cheveux : hauteur selon l'angle autour de la tête (front, tempes, favoris, oreilles, nuque)
        A = [0.0, 0.55, 0.95, 1.2, 1.45, 1.75, 2.1, math.pi]
        Hf = [0.058, 0.046, 0.02, -0.025, 0.03, 0.03, -0.03, -0.078]
        if style == 'under':
            Hf = [0.04, 0.03, 0.0, -0.03, 0.02, 0.02, -0.04, -0.085]

        def outside(v):
            d = v - c
            th = abs(math.atan2(d.x, -d.y))
            # interpolation linéaire
            for k in range(len(A) - 1):
                if th <= A[k + 1]:
                    u = (th - A[k]) / (A[k + 1] - A[k])
                    h = Hf[k] + (Hf[k + 1] - Hf[k]) * u
                    break
            return d.z < h * s
        B.delete_verts(o, outside)
        if style == 'curly':
            B.displace_noise(o, 0.008 * s, 0.012, 3, 'VORONOI')
        elif style in ('short', 'pony'):
            B.displace_noise(o, 0.004 * s, 0.02, 5)
        B.decimate_to(o, 2500)
        B.set_mat(o, mat)
        res.append(tag(o, 'rig:head'))
    if style == 'pony':
        t = B.union_remesh([B.capsule('pt', V(0, 0.09, 0.02), V(0, 0.13, -0.12), 0.026 * s, 0.014 * s),
                            B.prim('sphere', 'pb', size=(0.03 * s, 0.03 * s, 0.035 * s), loc=V(0, 0.095, 0.02))], 'pony', voxel=0.004, smooth=0.5, smooth_iter=3)
        B.decimate_to(t, 900)
        B.set_mat(t, mat)
        res.append(tag(t, 'rig:head'))
    return res


def beard(p, c, mat, s=1.0, full=True):
    V = lambda x, y, z: c + Vector((x * s, y * s, z * s))
    parts = [B.prim('sphere', 'bj', size=(0.066 * s, 0.072 * s, 0.07 * s), loc=V(0, -0.02, -0.05)),
             B.prim('sphere', 'bc', size=(0.032 * s, 0.03 * s, 0.04 * s), loc=V(0, -0.064, -0.105))]
    if full:
        parts.append(B.capsule('mu', V(-0.026, -0.088, -0.043), V(0.026, -0.088, -0.043), 0.009 * s))
    o = B.union_remesh(parts, 'beard', voxel=0.003, smooth=0.5, smooth_iter=4)
    def outside(v):
        d = v - c
        if d.y > 0.035 * s:
            return True
        if d.z > -0.03 * s and not (abs(d.x) < 0.04 * s and d.z < -0.035 * s):
            return True if d.z > -0.032 * s else False
        # dégage la bouche
        if abs(d.x) < 0.018 * s and -0.068 * s < d.z < -0.048 * s and d.y < -0.06 * s:
            return True
        return False
    B.delete_verts(o, outside)
    B.displace_noise(o, 0.004 * s, 0.01, 7)
    B.decimate_to(o, 1500)
    B.set_mat(o, mat)
    return [tag(o, 'rig:head')]


def brows(c, mat, s=1.0, thick=1.0):
    res = []
    for sx in (-1, 1):
        a = c + Vector((0.012 * sx * s, -0.081 * s, 0.026 * s))
        b = c + Vector((0.046 * sx * s, -0.073 * s, 0.024 * s))
        o = B.capsule('brow', a, b, 0.0045 * s * thick, 0.003 * s * thick, seg=8, rings=3, sx=1.0, sy=0.6)
        B.set_mat(o, mat)
        res.append(tag(o, 'rig:head'))
    return res


def santa_hat(c, red, fur, s=1.0):
    """Bonnet de Noël : cône rouge tombant vers l'arrière, bord en fourrure et pompon."""
    V = lambda x, y, z: c + Vector((x * s, y * s, z * s))
    secs = []
    n = 14
    for i in range(n + 1):
        t = i / n
        # la pointe retombe vers l'arrière et sur le côté
        z = 0.05 + t * 0.3 - (t ** 3) * 0.24
        y = 0.012 + (t ** 2) * 0.1
        x = (t ** 2.6) * 0.13
        r = 0.097 * (1 - t) ** 0.75 + 0.01
        secs.append((c.z + z * s, c.x + x * s, c.y + y * s, r * s, r * s * 1.05))
    cone = B.loft('santa', secs, seg=28)
    B.shade_smooth(cone)
    B.subdivide(cone, 1)
    B.displace_noise(cone, 0.003 * s, 0.03, 9)
    B.set_mat(cone, red)
    band = B.torus('band', 0.094 * s, 0.02 * s, loc=V(0, 0.012, 0.045), rot=(0.18, 0, 0), seg=40, rings=12)
    B.shade_smooth(band)
    B.displace_noise(band, 0.004 * s, 0.01, 11)
    B.set_mat(band, fur)
    tip = secs[-1]
    pom = B.prim('ico', 'pom', size=(0.03 * s,) * 3, loc=(tip[1], tip[2] + 0.01 * s, tip[0] - 0.02 * s), sub=3)
    B.shade_smooth(pom)
    B.displace_noise(pom, 0.006 * s, 0.006, 13)
    B.set_mat(pom, fur)
    return [tag(cone, 'rig:head'), tag(band, 'rig:head'), tag(pom, 'rig:head')]


def helmet(c, mat, s=1.0, fire=False, strap_mat=None):
    V = lambda x, y, z: c + Vector((x * s, y * s, z * s))
    parts = [B.prim('sphere', 'hm', size=(0.1 * s, 0.115 * s, 0.09 * s), loc=V(0, 0.008, 0.04))]
    if fire:
        parts.append(B.prim('sphere', 'brim', size=(0.13 * s, 0.17 * s, 0.018 * s), loc=V(0, 0.03, 0.03)))
        parts.append(B.capsule('ridge', V(0, -0.08, 0.1), V(0, 0.12, 0.08), 0.014 * s))
    o = B.union_remesh(parts, 'helmet', voxel=0.005, smooth=0.5, smooth_iter=4)
    B.delete_verts(o, lambda v: v.z < c.z + 0.03 * s - (0.03 * s if (v.y - c.y) > 0.05 * s else 0))
    B.decimate_to(o, 2000)
    B.set_mat(o, mat)
    res = [tag(o, 'rig:head')]
    if not fire:
        band = B.torus('hb', 0.101 * s, 0.006 * s, loc=V(0, 0.008, 0.055), seg=32, rings=6)
        B.deform(band, lambda v: Vector((v.x, c.y + (v.y - c.y) * 1.14, v.z)))
        B.set_mat(band, strap_mat or mat)
        res.append(tag(band, 'rig:head'))
    return res


def goggles(c, frame, lens, s=1.0, on_forehead=True):
    z = 0.06 if on_forehead else 0.008
    V = lambda x, y, zz: c + Vector((x * s, y * s, zz * s))
    res = []
    for sx in (-1, 1):
        cup = B.prim('cyl', 'gc', size=(1, 1, 1), loc=V(0.03 * sx, -0.086, z), rot=(math.pi / 2 - 0.35, 0, 0), seg=20, r1=0.022 * s, r2=0.02 * s, depth=0.02 * s)
        B.set_mat(cup, frame)
        ln = B.prim('sphere', 'gl', size=(0.019 * s, 0.006 * s, 0.019 * s), loc=V(0.03 * sx, -0.097, z + 0.004), rot=(-0.35, 0, 0))
        B.set_mat(ln, lens)
        res += [tag(cup, 'rig:head'), tag(ln, 'rig:head')]
    strap = B.torus('gs', 0.088 * s, 0.006 * s, loc=V(0, 0.01, z + 0.005), rot=(-0.25, 0, 0), seg=40, rings=6)
    B.deform(strap, lambda v: Vector((v.x * 0.98, c.y + (v.y - c.y) * 1.12, v.z)))
    B.set_mat(strap, frame)
    res.append(tag(strap, 'rig:head'))
    return res


def scarf(p, mat):
    s = p.get('scale', 1)
    t = B.torus('scarf', 0.07 * s, 0.03 * s, loc=(0, 0.008 * s, 1.49 * s), rot=(0.15, 0, 0), seg=32, rings=12)
    B.displace_noise(t, 0.006 * s, 0.03, 17)
    B.set_mat(t, mat)
    tail = B.capsule('st', Vector((0.04 * s, -0.07 * s, 1.47 * s)), Vector((0.06 * s, -0.1 * s, 1.28 * s)), 0.026 * s, 0.022 * s, sx=1.0, sy=0.45)
    B.set_mat(tail, mat)
    return [tag(t, 'rig:chest'), tag(tail, 'rig:chest')]
