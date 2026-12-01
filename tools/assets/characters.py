"""Génère les survivants jouables (Blender) : anatomie sculptée (SDF), vêtements en couches sans
interpénétration, cheveux et barbe épousant la tête, accessoires posés sur la surface, mains à cinq doigts,
textures cuites, squelette (doigts compris) et animations → client/public/models/survivor_<id>.glb

Usage : python tools/assets/characters.py [id ...]   (python du module bpy)"""
import os
import sys
import math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Vector, Matrix, noise
import blib as B
import human as H
import anatomy as AN
import sdf as SDF
import dress as D
import mats as M
import rig as R
import bake as K
import anims as A

PREVIEW = os.environ.get('PREVIEW')
VOX = float(os.environ.get('VOX', '1'))  # >1 : maillages plus grossiers (essais rapides)


def V3(a):
    return Vector((float(a[0]), float(a[1]), float(a[2])))


# ---------------------------------------------------------------- coiffures (couches épousant le crâne)

HAIRLINES = {  # hauteur de la lisière (relative au centre de la tête) selon l'angle autour de la tête
    'short': ([0.0, 0.5, 0.95, 1.2, 1.45, 1.75, 2.1, math.pi], [0.06, 0.05, 0.022, -0.022, 0.03, 0.03, -0.035, -0.08]),
    'under': ([0.0, 0.5, 0.95, 1.2, 1.45, 1.75, 2.1, math.pi], [0.05, 0.04, 0.01, -0.03, 0.02, 0.02, -0.045, -0.09]),
    'curly': ([0.0, 0.5, 0.95, 1.2, 1.45, 1.75, 2.1, math.pi], [0.066, 0.056, 0.03, -0.012, 0.034, 0.03, -0.03, -0.075]),
    'buzz': ([0.0, 0.5, 0.95, 1.2, 1.45, 1.75, 2.1, math.pi], [0.062, 0.05, 0.024, -0.01, 0.032, 0.03, -0.03, -0.075]),
    'pony': ([0.0, 0.5, 0.95, 1.2, 1.45, 1.75, 2.1, math.pi], [0.058, 0.046, 0.014, -0.03, 0.02, 0.02, -0.05, -0.09]),
}


def hairline(style, d):
    A_, Hh = HAIRLINES[style]
    th = abs(math.atan2(d.x, -d.y))
    for k in range(len(A_) - 1):
        if th <= A_[k + 1]:
            u = (th - A_[k]) / (A_[k + 1] - A_[k])
            return Hh[k] + (Hh[k + 1] - Hh[k]) * u
    return Hh[-1]


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def make_hair(head, c, s, style, mat):
    """Cheveux : couche décalée du crâne, épaisseur nulle sur la lisière (pas de « casque »), mèches en relief."""
    T = {'short': 0.011, 'under': 0.009, 'curly': 0.017, 'buzz': 0.0028, 'pony': 0.008}[style]

    def th(v):
        d = (v - c) / s
        h = hairline(style, d)
        if d.z < h - 0.004:
            return 0.0
        k = smooth(h - 0.004, h + 0.02, d.z)
        t = T * k
        if style == 'short':
            # volume sur le dessus et mèche avant relevée
            t += k * 0.009 * smooth(0.04, 0.1, d.z) * (0.6 + 0.4 * smooth(0.04, -0.06, d.y))
            t += k * 0.0035 * noise.noise(Vector((d.x * 60, d.y * 18, d.z * 60)))
        elif style == 'curly':
            t += k * (0.006 * abs(noise.noise(Vector((d.x * 110, d.y * 110, d.z * 110)))) + 0.006 * smooth(0.03, 0.09, d.z))
        elif style in ('under', 'pony'):
            t += k * 0.002 * noise.noise(Vector((d.x * 50, d.y * 14, d.z * 50)))
        return max(t * s, 1e-5) if k > 0 or d.z >= h - 0.004 else 0.0
    o = D.surface_patch(head, 'hair', th, 0.0007 * s, mat, rim=0.0)
    out = [o]
    if style == 'pony':
        q = lambda x, y, z: c + Vector((x, y, z)) * s
        pts = [q(0, 0.088, 0.03), q(0, 0.11, -0.01), q(0, 0.13, -0.07), q(0.01, 0.13, -0.13), q(0.02, 0.115, -0.18)]
        out.append(D.ring_tube('pony', pts, 0.019 * s, mat, seg=12, fluffy=0.15, closed=False))
        out.append(D.ring_tube('tie', [q(0, 0.096, 0.03 - 0.012 * k) + Vector((0, 0.004 * math.sin(k), 0)) for k in range(2)], 0.016 * s, M.simple('hairtie', '#1a1a1a', 0.5), seg=12, closed=False))
    return out


def make_beard(head, c, s, mat, full=True):
    def th(v):
        d = (v - c) / s
        if d.y > 0.04:
            return 0.0
        # bas du visage, sous les pommettes ; la bouche reste dégagée
        jaw = smooth(-0.022, -0.05, d.z) * smooth(0.04, 0.0, d.y)
        if abs(d.x) < 0.022 and d.z > -0.047 and d.y < -0.06:
            jaw = 0.0  # pas sous le nez (la moustache est gérée à part)
        side = smooth(0.075, 0.05, abs(d.x)) if d.y > -0.02 else 1.0
        lips = math.sqrt((d.x / 0.026) ** 2 + ((d.z + 0.058) / 0.011) ** 2)
        if lips < 1.0 and d.y < -0.07:
            return 0.0
        must = smooth(-0.044, -0.05, d.z) * smooth(-0.033, -0.04, d.z) if False else 0.0
        t = jaw * side * (0.006 + 0.012 * smooth(-0.05, -0.11, d.z))
        if full and -0.052 < d.z < -0.036 and abs(d.x) < 0.03 and d.y < -0.07:
            t = max(t, 0.0045)
        t += 0.002 * noise.noise(Vector((d.x * 70, d.y * 70, d.z * 30))) * (1 if t > 0 else 0)
        return t * s if t > 0.0006 else 0.0
    return [D.surface_patch(head, 'beard', th, 0.0006 * s, mat, rim=0.0)]


def make_brows(head, c, s, mat, thick=1.0):
    def th(v):
        d = (v - c) / s
        if d.y > -0.04:
            return 0.0
        for sx in (-1, 1):
            x = d.x * sx
            if 0.008 < x < 0.05:
                u = (x - 0.008) / 0.042
                zc = 0.024 + 0.006 * math.sin(u * math.pi * 0.9) - 0.004 * u
                hw = (0.0045 * (1 - 0.6 * u) + 0.0012) * thick
                if abs(d.z - zc) < hw:
                    return 0.0012 * s
        return 0.0
    return [D.surface_patch(head, 'brows', th, 0.0003 * s, mat, rim=0.0)]


# ---------------------------------------------------------------- couvre-chefs

def santa_hat(bvh, c, s, red, fur):
    """Bonnet de Noël : bord en fourrure ajusté au crâne, cône qui monte puis retombe sur le côté,
    pompon blanc au bout."""
    zf = lambda th: c.z + s * (0.058 - 0.03 * (1 - math.cos(th)) / 2 + 0.008 * math.sin(th) * 0)
    ring = D.ray_ring(bvh, c, zf, n=56, out=0.007 * s, start=0.3)
    cen = sum(ring, Vector()) / len(ring)
    band = D.ring_tube('band', ring, 0.019 * s, fur, seg=12, fluffy=0.2, seed=3)
    # chemin du cône : monte, puis retombe vers l'arrière et la droite du personnage
    def path(t):
        return cen + Vector((-0.15 * t ** 2.4, 0.07 * t ** 2, 0.25 * t - 0.2 * t ** 3.2)) * s
    rows = []
    n = 22
    for i in range(n + 1):
        t = i / n
        p0 = path(t)
        tg = (path(min(1, t + 0.02)) - path(max(0, t - 0.02))).normalized()
        q = Vector((0, 0, 1)).rotation_difference(tg)
        k = (1 - t) ** 0.85 * 0.97 + 0.03
        ringt = []
        for r in ring[::2]:
            off = (r - cen)
            off = Vector((off.x, off.y, (off.z) * (1 - t)))
            off *= k
            ringt.append(p0 + q @ off + Vector((0, 0, 0.004 * s)))
        rows.append(ringt)
    import bmesh
    bm = bmesh.new()
    vrows = [[bm.verts.new(p) for p in r] for r in rows]
    m = len(vrows[0])
    for r0, r1 in zip(vrows[:-1], vrows[1:]):
        for k in range(m):
            bm.faces.new((r0[k], r0[(k + 1) % m], r1[(k + 1) % m], r1[k]))
    tip = bm.verts.new(path(1.0) + (path(1.0) - path(0.97)).normalized() * 0.01 * s)
    for k in range(m):
        bm.faces.new((vrows[-1][k], vrows[-1][(k + 1) % m], tip))
    bm.normal_update()
    cone = B.bm_to_obj('santa', bm)
    B.shade_smooth(cone)
    B.subdivide(cone, 1)
    # plis du tissu
    for v in cone.data.vertices:
        v.co += Vector((noise.noise(v.co * 40), noise.noise(v.co * 40 + Vector((5, 0, 0))), noise.noise(v.co * 40 + Vector((0, 9, 0))))) * 0.0025 * s
    B.set_mat(cone, red)
    tipp = path(1.0) + (path(1.0) - path(0.95)).normalized() * 0.02 * s + Vector((0, 0, -0.015 * s))
    pom = B.prim('ico', 'pompom', size=(0.036 * s,) * 3, loc=tuple(tipp), sub=4)
    B.shade_smooth(pom)
    B.displace_noise(pom, 0.006 * s, 0.006, 13)
    B.set_mat(pom, fur)
    return [band, cone, pom]


def helmet(head_objs, c, s, mat, strap_mat):
    """Casque militaire : coque décalée du crâne (et des cheveux) avec un rebord."""
    bvh = D.bvh_of(head_objs)
    import bmesh
    bm = bmesh.new()
    sph = SDF.Shape().add(SDF.ellipsoid(np.array(c[:]) + np.array([0, 0.008, 0.03]) * s, np.array([0.098, 0.118, 0.1]) * s))
    v, f = SDF.mesh(sph, np.array(c[:]) - 0.15 * s, np.array(c[:]) + 0.15 * s, 0.004)
    o = SDF.to_blender('helmet', v, f)
    B.delete_verts(o, lambda q: (q.z - c.z) < (0.02 - 0.02 * smooth(0.0, 0.08, q.y - c.y)) * s)
    D.push_out(o, bvh, 0.006 * s)
    B.decimate_to(o, 2500)
    B.set_mat(o, mat)
    me = o.data
    bm = bmesh.new(); bm.from_mesh(me)
    loops = D.boundary_loops(bm)
    rim = []
    if loops:
        lp = max(loops, key=len)
        rim = [D.ring_tube('rim', [x.co.copy() for x in lp[::2]], 0.008 * s, mat, seg=8)]
    bm.free()
    return [o] + rim


def goggles(bvh, c, s, frame, lens, z=0.062):
    ring = D.ray_ring(bvh, c, lambda th: c.z + (z + 0.006 * (1 - math.cos(th)) * 0) * s, n=48, out=0.004 * s, start=0.3)
    strap = D.band('gstrap', ring, 0.014 * s, 0.004 * s, frame, closed=True)
    out = [strap]
    for sx in (-1, 1):
        hit = bvh.ray_cast(c + Vector((0.032 * sx, -0.3, z + 0.003)) * s, Vector((0, 1, 0)), 0.6)
        if hit[0] is None:
            continue
        p, n = hit[0], hit[1]
        q = Vector((0, 0, 1)).rotation_difference(n)
        # monture et verre construits à l'origine, orientés selon la surface, puis posés sur le front
        cup = B.prim('cyl', 'gcup', loc=(0, 0, 0), seg=20, r1=0.0205 * s, r2=0.0185 * s, depth=0.018 * s)
        cup.data.transform(Matrix.Translation(p + n * 0.009 * s) @ q.to_matrix().to_4x4())
        B.shade_smooth(cup)
        B.set_mat(cup, frame)
        ln = B.prim('sphere', 'glens', size=(0.0172 * s, 0.0172 * s, 0.006 * s), loc=(0, 0, 0), seg=16, rings=8)
        ln.data.transform(Matrix.Translation(p + n * 0.0185 * s) @ q.to_matrix().to_4x4())
        B.shade_smooth(ln)
        B.set_mat(ln, lens)
        out += [cup, ln]
    return out


# ---------------------------------------------------------------- personnages

SPECS = {
    'nova': dict(id='nova', name='Maxime', p={'scale': 1.0, 'headk': 1.03}, skin='#d6a585', hair='#3a271a', hair2='#6a4a30', hairstyle='short', iris='#5a7a4a', stubble=0.35,
                 top=('hoodie', '#2f5f8f'), pants=('denim', '#2c3a58'), boots='#6e4628', backpack=True),
    'orbis': dict(id='orbis', name='Hugo', p={'scale': 0.98, 'headk': 1.03}, skin='#e6b898', hair='#9a4a22', hair2='#c86a32', hairstyle='under', iris='#6a8aa8', stubble=0.0,
                  hat='santa', top=('parka', '#3f7a4c'), pants=('cargo', '#7c7052'), boots='#3a2c22', scarf='#efe6d2', gloves='#5a5a5a'),
    'volt': dict(id='volt', name='Marquis', p={'scale': 1.02, 'shoulders': 1.04, 'nose': 1.06, 'lips': 1.25, 'headk': 1.03}, skin='#6e4630', hair='#120e0c', hair2='#2a201a', hairstyle='curly', iris='#3a2a1a', stubble=0.3,
                 goggles=True, lens='#e09a2a', top=('work', '#e0aa2c'), pants=('work', '#34424c'), boots='#4a3220', gloves='#2a2a2a', toolbelt=True),
    'titan': dict(id='titan', name='Gaston', p={'scale': 1.06, 'shoulders': 1.1, 'belly': 1.22, 'chestw': 1.06, 'arms': 1.14, 'legs': 1.1, 'jaw': 1.1, 'neckw': 1.22, 'muscle': 1.1, 'headk': 1.02},
                  skin='#d09878', hair='#4a2e1a', hair2='#7a5030', hairstyle='buzz', beard=True, iris='#5a4a3a', stubble=0.0,
                  top=('plaid', '#b02a22'), pants=('denim', '#2f3d58'), boots='#5a3a22', belt=True),
    'rex': dict(id='rex', name='Rex', p={'scale': 1.03, 'shoulders': 1.06, 'muscle': 1.08, 'headk': 1.02}, skin='#b8825e', hair='#2a1e16', hairstyle='buzz', iris='#4a5a3a', stubble=0.6,
                hat='helmet', top=('camo', None), pants=('camo', None), boots='#1c1a18', gloves='#1e1e1e', vest=True),
    'lina': dict(id='lina', name='Lina', p={'scale': 0.95, 'female': 1.0, 'shoulders': 0.9, 'hips': 1.04, 'jaw': 0.88, 'nose': 0.86, 'lips': 1.2, 'neckw': 0.85, 'chestw': 0.92, 'arms': 0.9, 'muscle': 0.85, 'handk': 0.92, 'headk': 1.03},
                 skin='#f0c2a4', hair='#a8301e', hair2='#d8502e', hairstyle='pony', iris='#4a8a5a', stubble=0.0, brow=0.75, goggles=True, lens='#3a7a9a',
                 top=('fire', '#cda65a'), pants=('fire', '#b4924e'), boots='#222222', gloves='#6a4a2c'),
}

TOPS = {  # matière, longueur (ourlet), décalage (épaisseur du vêtement), capuche, col, manches
    'hoodie': dict(hem=0.89, off=0.017, hood=True, collar=0.012, cuff=0.011, band=0.011, neckr=0.074),
    'parka': dict(hem=0.8, off=0.03, collar=0.024, cuff=0.014, fur=True, band=0.01, neckr=0.078),
    'work': dict(hem=0.9, off=0.018, collar=0.013, cuff=0.01, band=0.009, neckr=0.074),
    'plaid': dict(hem=0.93, off=0.009, collar=0.011, cuff=0.008, neckr=0.07),
    'camo': dict(hem=0.92, off=0.013, collar=0.011, cuff=0.009, neckr=0.07),
    'fire': dict(hem=0.78, off=0.028, collar=0.02, cuff=0.013, stripes=True, band=0.008, neckr=0.076),
}


def top_mat(kind, col):
    if kind == 'hoodie':
        return M.fabric('top', col, '#1a2a3d', weave=800)
    if kind == 'parka':
        return M.fabric('top', col, '#1f3324', weave=600)
    if kind == 'work':
        return M.fabric('top', col, '#8a6a12', weave=700, dirt=0.2)
    if kind == 'plaid':
        return M.plaid('top')
    if kind == 'camo':
        return M.camo('top')
    return M.fabric('top', col, '#7a6236', weave=500, dirt=0.25)


def build(spec):
    B.reset()
    p = spec['p']
    s = p.get('scale', 1.0)
    J = H.skeleton(p)
    # ---- anatomie
    sh, lo, hi = AN.body_sdf(p, J)
    v, f = SDF.mesh(sh, lo, hi, 0.0062 * VOX)
    body = SDF.to_blender('body', v, f)
    B.decimate_to(body, 21000)
    hs, lo, hi, eyes = AN.head_sdf(p, J)
    v, f = SDF.mesh(hs, lo, hi, 0.0016 * VOX)
    head = SDF.to_blender('head', v, f)
    B.decimate_to(head, 7500)
    hands = []
    for side in ('L', 'R'):
        s2, lo, hi = AN.hand_sdf(p, J, side)
        v, f = SDF.mesh(s2, lo, hi, 0.0022 * VOX)
        o = SDF.to_blender('hand' + side, v, f)
        B.decimate_to(o, 2200)
        hands.append(o)
    c3, hk = AN.head_center(p, J)
    c = V3(c3)
    skin_m = M.skin('skin_' + spec['id'], spec['skin'], spec.get('stubble', 0.0))
    for o in [body, head] + hands:
        B.set_mat(o, skin_m)
    # régions de peau du visage (lèvres, barbe naissante, rougeurs)
    me = head.data
    attr = me.color_attributes.new('reg', 'FLOAT_COLOR', 'POINT')
    for vv in me.vertices:
        l, st, bl = AN.face_regions(np.array(vv.co[:]), c3, hk)
        attr.data[vv.index].color = (l, st, bl, 1)
    # ---- squelette (avec doigts) et poids du corps
    fj = {sd: AN.finger_joints(p, J, sd) for sd in ('L', 'R')}
    fingers = {sd: {k: [V3(x) for x in pts] for k, pts in fj[sd].items()} for sd in ('L', 'R')}
    arm = R.build_armature(J, 'rig_' + spec['id'], fingers)
    if not R.heat_weights(body, arm, exclude=('f_',)):
        for g in list(body.vertex_groups):
            body.vertex_groups.remove(g)
        R.skin_weights(body, arm, only=lambda n: not n.startswith('f_'))
    R.skin_weights(head, arm, only=lambda n: n in ('neck', 'head', 'chest'))
    for o, sd in zip(hands, ('L', 'R')):
        R.skin_weights(o, arm, only=lambda n, sd=sd: n.endswith('.' + sd) and (n.startswith('f_') or n.startswith('hand') or n.startswith('forearm')), sharp=6.0)
    # ---- vêtements en couches
    P = np.array([x.co[:] for x in body.data.vertices])
    regions = D.region_of(J, P)
    kind, col = spec['top']
    T = TOPS[kind]
    topm = top_mat(kind, col)
    pk, pc = spec['pants']
    pm = M.denim('pants', pc) if pk == 'denim' else M.camo('pants') if pk == 'camo' else M.fabric('pants', pc, '#2a2a22', weave=650, dirt=0.18)
    pants_off = 0.009 if pk != 'fire' else 0.018
    waist = 1.05 * s
    pieces = []
    pants = D.shell(body, 'pants', {'torso', 'leg.L', 'leg.R'}, [((0, 0, waist), (0, 0.12, 1)), ((0, 0, 0.115 * s), (0, 0, -1))],
                    pants_off, pm, J, regions, folds=0.0026, seed=1.3, extra_off=lambda q: 0.009 * smooth(0.6 * s, 0.2 * s, q.z))
    pieces.append(pants)
    cuts = [((0, 0, max(T['hem'], 0.9) * s), (0, 0, -1)), ((0, 0, 1.6 * s), (0, 0, 1))]
    for sd in ('L', 'R'):
        W, E = J['hand.' + sd], J['forearm.' + sd]
        d = (W - E).normalized()
        cuts.append((tuple(W - d * 0.018 * s), tuple(d)))
    top = D.shell(body, 'top', {'torso', 'arm.L', 'arm.R', 'leg.L', 'leg.R'}, cuts, T['off'], topm, J, regions, folds=0.003, seed=2.1,
                  neck=((0.0, 0.006 * s), T.get('neckr', 0.072) * s, 1.4 * s),
                  extra_off=(lambda q: 0.004 * smooth(1.2 * s, 1.0 * s, q.z) * smooth(0.95 * s, 1.0 * s, q.z) if T['hem'] < 0.9 else 0.0))
    pieces.append(top)
    if T['hem'] < 0.9:
        # pan du manteau qui tombe droit sous les hanches (ne suit pas l'entrejambe)
        Pz = np.array([x.co[:] for x in body.data.vertices])
        secs = []
        for z in np.linspace(0.94, T['hem'], 6):
            band_ = Pz[np.abs(Pz[:, 2] - z * s) < 0.02 * s]
            band_ = band_[np.abs(band_[:, 0]) < 0.3 * s]
            rx = (np.abs(band_[:, 0]).max() if len(band_) else 0.17 * s) + T['off'] + 0.01 * s + (0.94 - z) * 0.12 * s
            cy = (band_[:, 1].max() + band_[:, 1].min()) / 2 if len(band_) else 0.0
            ry = ((band_[:, 1].max() - band_[:, 1].min()) / 2 if len(band_) else 0.11 * s) + T['off'] + 0.012 * s + (0.94 - z) * 0.08 * s
            secs.append((z * s, 0.0, cy, rx, ry))
        skirt = B.loft('coat', secs, seg=40, cap=False)
        for vv in skirt.data.vertices:
            vv.co += Vector((vv.co.x, vv.co.y, 0)).normalized() * D.fold_noise(vv.co, 0.004, 18, 5.5)
        B.shade_smooth(skirt)
        B.set_mat(skirt, topm)
        pieces.append(skirt)
        top_parts = [top, skirt]
    else:
        top_parts = [top]
    bvh_top = D.bvh_of(top_parts)
    # col et poignets (tubes posés sur les bords)
    import bmesh
    bmT = bmesh.new(); bmT.from_mesh(top.data)
    for lp in D.boundary_loops(bmT):
        pts = [x.co.copy() for x in lp]
        cz = sum(q.z for q in pts) / len(pts)
        if cz > 1.35 * s:
            m = M.fur('collar', '#cbbd9e') if T.get('fur') else topm
            pieces.append(D.ring_tube('collar', pts[::2], T['collar'] * s, m, seg=10, fluffy=0.25 if T.get('fur') else 0.0))
        elif abs(sum(q.x for q in pts) / len(pts)) > 0.3 * s:
            pieces.append(D.ring_tube('cuff', pts[::2], T['cuff'] * s, topm, seg=8))
        elif T.get('band') and cz < 1.0 * s:
            pieces.append(D.ring_tube('hemband', pts[::2], T['band'] * s, topm, seg=8))
    bmT.free()
    if T.get('stripes'):
        stripe = M.plastic('stripe', '#d8c43a', 0.3)
        for z in (0.98, 1.1):
            ring = D.ray_ring(bvh_top, Vector((0, 0, 0)), lambda th, z=z: z * s, n=64, out=0.002 * s, start=0.5)
            pieces.append(D.band('stripe', ring, 0.045 * s, 0.003 * s, stripe, closed=True))
    if kind != 'plaid':
        zip_pts = D.ray_path(bvh_top, [(0, -0.4, z * s) for z in np.linspace(T['hem'] + 0.03, 1.43, 16)], (0, 1, 0), out=0.0025 * s)
        if len(zip_pts) > 3:
            pieces.append(D.band('zip', zip_pts, 0.012 * s, 0.003 * s, M.metal('zip', '#4a4a4a', 0.4)))
    if T.get('hood'):
        cz = 1.47 * s
        hood = SDF.Shape().add(SDF.ellipsoid(np.array([0, 0.11, cz]) * 1.0, np.array([0.13, 0.065, 0.075]) * s, SDF.rot(0.35, 0, 0)))
        hood.add(SDF.capsule(np.array([-0.1, 0.04, cz - 0.02]), np.array([0.1, 0.04, cz - 0.02]), 0.04 * s), 0.04 * s)
        v, f = SDF.mesh(hood, np.array([-0.2, -0.05, cz - 0.15]), np.array([0.2, 0.25, cz + 0.12]), 0.005)
        ho = SDF.to_blender('hood', v, f)
        D.push_out(ho, D.bvh_of([top, head]), 0.004 * s)
        B.decimate_to(ho, 2200)
        B.set_mat(ho, topm)
        pieces.append(ho)
    # bottes et semelles
    bm_ = M.leather('boots', spec['boots'])
    boots = D.shell(body, 'boots', {'leg.L', 'leg.R'}, [((0, 0, 0.21 * s), (0, 0, 1))], 0.013, bm_, J, regions, folds=0.0012, seed=4.4, rim=0.006)
    for vv in boots.data.vertices:
        if vv.co.z < 0.03 * s:
            vv.co.z = max(0.018 * s, vv.co.z)
    pieces.append(boots)
    for sd in ('L', 'R'):
        A_, T_ = J['foot.' + sd], J['toe_end.' + sd]
        yc = (A_.y + 0.06 * s + T_.y) / 2
        sole = B.loft('sole', [(0.0, A_.x, yc, 0.052 * s, 0.158 * s), (0.02 * s, A_.x, yc, 0.054 * s, 0.16 * s)], seg=28)
        B.shade_smooth(sole)
        B.set_mat(sole, M.rubber('sole'))
        pieces.append(sole)
    # gants ou mains nues
    if spec.get('gloves'):
        gm = M.leather('gloves', spec['gloves'], 0.6)
        for o, sd in zip(hands, ('L', 'R')):
            W = J['hand.' + sd]; E = J['forearm.' + sd]; d = (W - E).normalized()
            P2 = np.array([x.co[:] for x in o.data.vertices])
            g = D.shell(o, 'glove', {'all'}, [(tuple(W - d * 0.03 * s), tuple(-d))], 0.0022, gm, J, ['all'] * len(P2), folds=0.0006, rim=0.002)
            pieces.append(g)
    # ceinture
    bvh_pants = D.bvh_of([pants])
    if spec.get('belt') or spec.get('toolbelt'):
        bz = (0.99 if spec.get('belt') else 0.98) * s
        ring = D.ray_ring(D.bvh_of([pants, top]), Vector((0, 0, 0)), lambda th: bz, n=64, out=0.003 * s, start=0.5)
        pieces.append(D.band('belt', ring, 0.038 * s, 0.006 * s, M.leather('belt', '#2a1a10', 0.5), closed=True))
        front = min(ring, key=lambda q: q.y)
        bk = B.prim('cube', 'buckle', size=(0.024 * s, 0.004 * s, 0.02 * s), loc=tuple(front + Vector((0, -0.004 * s, 0))))
        B.set_mat(bk, M.metal('buckle', '#b09050', 0.3))
        pieces.append(bk)
        if spec.get('toolbelt'):
            for th in (-0.9, 0.9, 2.2):
                q = min(ring, key=lambda r: abs(math.atan2(r.x, -r.y) - th))
                pc_ = B.prim('cube', 'tpouch', size=(0.028 * s, 0.022 * s, 0.045 * s), loc=tuple(q + (q - Vector((0, 0, q.z))).normalized() * 0.018 * s + Vector((0, 0, -0.03 * s))))
                B.set_mat(pc_, M.leather('tp', '#4a3020', 0.6))
                pieces.append(pc_)
    # gilet tactique
    if spec.get('vest'):
        vest = D.shell(body, 'vest', {'torso'}, [((0, 0, 1.03 * s), (0, 0, -1)), ((0, 0, 1.43 * s), (0, 0.3, 1))], T['off'] + 0.02, M.fabric('vest', '#3d4228', '#262a18', weave=500), J, regions, folds=0.0015, seed=7.7, rim=0.006)
        pieces.append(vest)
        bv = D.bvh_of([vest])
        for x in (-0.085, -0.03, 0.03, 0.085):
            hit = bv.ray_cast(Vector((x * s, -0.5, 1.12 * s)), Vector((0, 1, 0)), 1.0)
            if hit[0] is not None:
                po = B.prim('cube', 'pouch', size=(0.024 * s, 0.018 * s, 0.04 * s), loc=tuple(hit[0] + Vector((0, -0.016 * s, 0))))
                B.set_mat(po, M.fabric('pouch', '#454a2c', '#2a2e1a', weave=500))
                pieces.append(po)
    # sac à dos et sangles posés sur la veste
    if spec.get('backpack'):
        pack = SDF.Shape().add(SDF.box(np.array([0, 0.2, 1.24]) * s, np.array([0.15, 0.075, 0.2]) * s, None, 0.05 * s))
        pack.add(SDF.box(np.array([0, 0.275, 1.18]) * s, np.array([0.11, 0.04, 0.09]) * s, None, 0.03 * s), 0.02 * s)
        pack.add(SDF.capsule(np.array([-0.15, 0.17, 1.47]) * s, np.array([0.15, 0.17, 1.47]) * s, 0.05 * s), 0.02 * s)
        v, f = SDF.mesh(pack, np.array([-0.25, 0.05, 0.95]) * s, np.array([0.25, 0.38, 1.6]) * s, 0.006)
        po = SDF.to_blender('backpack', v, f)
        D.push_out(po, bvh_top, 0.006 * s)
        B.decimate_to(po, 2500)
        B.set_mat(po, M.fabric('pack', '#5a5232', '#3a3420', weave=500, dirt=0.2))
        pieces.append(po)
        for sx in (-1, 1):
            bvs = D.bvh_of([top, po])
            path = []
            # (point de départ du rayon, direction) : dos, dessus de l'épaule, poitrine, flanc (depuis l'intérieur), bas du sac
            rays = [((0.085, 0.6, 1.40), (0, -1, 0)), ((0.1, 0.06, 1.8), (0, 0, -1)), ((0.1, -0.02, 1.8), (0, 0, -1)),
                    ((0.105, -0.6, 1.40), (0, 1, 0)), ((0.11, -0.6, 1.28), (0, 1, 0)), ((0.12, -0.6, 1.17), (0, 1, 0)),
                    ((0.0, -0.03, 1.11), (1, 0, 0)), ((0.13, 0.6, 1.12), (0, -1, 0))]
            for (x, y, z), dv in rays:
                org = Vector((x * sx, y, z)) * s
                dvv = Vector((dv[0] * sx, dv[1], dv[2]))
                hit = bvs.ray_cast(org, dvv, 1.0)
                if hit[0] is not None:
                    path.append(hit[0] + hit[1] * 0.004 * s)
            if len(path) > 3:
                pieces.append(D.band('strap', path, 0.04 * s, 0.006 * s, M.fabric('strap', '#222222', '#111111', weave=900)))
    if spec.get('scarf'):
        # autour du cou (rayons sur le cou seul), puis repoussée hors du col
        ring = D.ray_ring(D.bvh_of([head]), Vector((0, 0.012 * s, 0)), lambda th: (1.488 - 0.012 * math.cos(th)) * s, n=40, out=0.024 * s, start=0.12)
        sm = M.knit('scarf', spec['scarf'], '#8a8276')
        sc_ = D.ring_tube('scarf', ring, 0.02 * s, sm, seg=12, fluffy=0.12)
        D.push_out(sc_, D.bvh_of(top_parts), 0.004 * s)
        pieces.append(sc_)
        tail = D.ray_path(D.bvh_of([top]), [(0.05 * s, -0.4, z * s) for z in (1.44, 1.38, 1.3, 1.24)], (0, 1, 0), out=0.02 * s)
        if len(tail) > 2:
            pieces.append(D.band('scarftail', tail, 0.06 * s, 0.012 * s, sm))
    # ---- cheveux, barbe, sourcils, couvre-chef
    hair_m = M.hair('hair_' + spec['id'], spec['hair'], spec.get('hair2', '#6a5038'))
    headwear = []
    if spec.get('hairstyle'):
        headwear += make_hair(head, c, hk, spec['hairstyle'], hair_m)
    if spec.get('beard'):
        headwear += make_beard(head, c, hk, hair_m)
    headwear += make_brows(head, c, hk, hair_m, spec.get('brow', 1.0))
    eye_m = M.eye('eye_' + spec['id'], spec.get('iris', '#4a6a8a'))
    lash_m = M.simple('lash', '#120d0a', 0.7)
    for e in eyes:
        # ligne de cils le long du bord de la paupière supérieure
        E = Vector(e.tolist())
        pts = []
        for k in range(13):
            th = math.radians(10 + 160 * k / 12)
            dx = 0.0118 * math.cos(th) * hk; dz = (0.0046 * math.sin(th) - 0.0004) * hk
            dy = -math.sqrt(max(0.0, (0.0137 * hk) ** 2 - dx * dx - dz * dz))
            pts.append(E + Vector((dx, dy, dz)))
        headwear.append(D.ring_tube('lash', pts, 0.00065 * hk, lash_m, seg=5, closed=False))
    for e in eyes:
        eb = B.prim('sphere', 'eye', size=(0.0123 * hk,) * 3, loc=tuple(e), seg=20, rings=14)
        B.shade_smooth(eb)
        B.set_mat(eb, eye_m)
        headwear.append(eb)
    bvh_head = D.bvh_of([head] + [o for o in headwear if o.name.startswith('hair')])
    hat = spec.get('hat')
    if hat == 'santa':
        headwear += santa_hat(bvh_head, c, hk, M.knit('santa', '#b3161c', '#6a0a0e'), M.fur('fur', '#f4f1ea'))
    elif hat == 'helmet':
        headwear += helmet([head] + [o for o in headwear if o.name.startswith('hair')], c, hk, M.camo('helmet_camo'), M.leather('hstrap', '#2a2418'))
    if spec.get('goggles'):
        headwear += goggles(bvh_head, c, hk, M.rubber('gframe', '#202020'), M.plastic('glens', spec.get('lens', '#3a8a9a'), 0.05))
    for o in headwear:
        # couvre-chefs, yeux et cheveux suivent la tête rigidement
        for g in list(o.vertex_groups):
            o.vertex_groups.remove(g)
        vg = o.vertex_groups.new(name='head')
        vg.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
    # ---- poids des vêtements : copiés du corps (même déformation → aucune traversée)
    for o in pieces:
        if not len(o.data.vertices) or len(o.vertex_groups):
            continue  # les couches de vêtements ont déjà les poids exacts du corps
        D.copy_weights(o, body)
    # ---- on retire la peau cachée sous les vêtements (garde le cou, les poignets et ce qui dépasse)
    bvh_cloth = D.bvh_of([pants, top, boots])
    keep = []
    for vv in body.data.vertices:
        loc, nrm, idx, dist = bvh_cloth.find_nearest(vv.co)
        hidden = loc is not None and dist < 0.045 and vv.co.z < 1.43 * s
        keep.append(not hidden)
    import bmesh
    bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table()
    kill = [bm.verts[i] for i, k in enumerate(keep) if not k]
    bmesh.ops.delete(bm, geom=kill, context='VERTS')
    bm.to_mesh(body.data); bm.free()
    allp = [body, head] + hands + pieces + headwear
    allp = [o for o in allp if len(o.data.vertices)]
    for o in allp:
        if not o.data.color_attributes.get('reg'):
            a_ = o.data.color_attributes.new('reg', 'FLOAT_COLOR', 'POINT')
            for i in range(len(o.data.vertices)):
                a_.data[i].color = (0, 0, 0, 1)
    obj = K.join_with_mats(allp, 'survivor_' + spec['id'])
    print('triangles', sum(len(pp.vertices) - 2 for pp in obj.data.polygons))
    R.attach(obj, arm)
    if PREVIEW:
        B.preview(PREVIEW + spec['id'] + '_pre.jpg', target=(0, 0, 0.92 * s), dist=3.1, el=6, az=-28, res=(480, 640), samples=12)
        B.preview(PREVIEW + spec['id'] + '_face.jpg', target=tuple(c + Vector((0, 0, -0.01))), dist=0.8, el=4, az=-22, res=(420, 420), samples=16)
    def boost(fc):
        z = fc.calc_center_median().z
        return 2.4 if z > 1.52 * s else 1.0
    K.unwrap(obj, 0.002, boost)
    K.bake_all(obj, 'surv_' + spec['id'], 2048, ao_samples=32)
    for name, frames, fn in A.SURVIVOR_CLIPS:
        R.bake_clip(arm, name, frames, fn(J, s))
    R.reset_pose(arm)
    if PREVIEW:
        for clip, fr, az in (('menu_rifle', 20, -28), ('aim_pistol', 5, -40), ('run', 6, -70)):
            arm.animation_data.action = bpy.data.actions[clip]
            bpy.context.scene.frame_set(fr)
            B.preview(PREVIEW + spec['id'] + '_' + clip + '.jpg', target=(0, 0, 0.9 * s), dist=3.1, el=6, az=az, res=(480, 640), samples=12)
        arm.animation_data.action = None
    path = os.path.join(B.MODELS, 'survivor_' + spec['id'] + '.glb')
    bpy.context.scene.frame_set(1)
    B.export_glb(path, [arm, obj], anim=True)
    print('écrit', path, os.path.getsize(path) // 1024, 'Ko')


if __name__ == '__main__':
    ids = [a for a in sys.argv[1:] if a in SPECS] or list(SPECS)
    for i in ids:
        build(SPECS[i])
