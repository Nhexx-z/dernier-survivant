"""Génère les zombies (Blender) : corps décharné, vêtements déchirés, plaies, squelette et animations.
→ client/public/models/zombie_<variante>.glb  (couleurs des vêtements variables par instance : régions en couleurs de sommets)"""
import os
import sys
import math
import random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import bmesh
from mathutils import Vector
import blib as B
import human as H
import mats as M
import outfit as O
import rig as R
import bake as K
import anims as A

PREVIEW = os.environ.get('PREVIEW')

# Cheveux des zombies (tête d'anatomy.py, distincte de celle des survivants) : couche décalée du crâne, nulle sur
# la lisière, mèches en relief.
HAIRLINES = {  # hauteur de la lisière (relative au centre de la tête) selon l'angle autour de la tête
    'short': ([0.0, 0.5, 0.95, 1.2, 1.45, 1.75, 2.1, math.pi], [0.06, 0.05, 0.022, -0.022, 0.03, 0.03, -0.035, -0.08]),
    'pony': ([0.0, 0.5, 0.95, 1.2, 1.45, 1.75, 2.1, math.pi], [0.058, 0.046, 0.014, -0.03, 0.02, 0.02, -0.05, -0.09]),
}


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def hairline(style, d):
    A_, Hh = HAIRLINES[style]
    th = abs(math.atan2(d.x, -d.y))
    for k in range(len(A_) - 1):
        if th <= A_[k + 1]:
            u = (th - A_[k]) / (A_[k + 1] - A_[k])
            return Hh[k] + (Hh[k + 1] - Hh[k]) * u
    return Hh[-1]


def zombie_hair(head, c, s, style, mat):
    import dress as D
    from mathutils import noise
    T = {'short': 0.011, 'pony': 0.008}[style]

    def th(v):
        d = (v - c) / s
        h = hairline(style, d)
        if d.z < h - 0.004:
            return 0.0
        k = smooth(h - 0.004, h + 0.02, d.z)
        t = T * k
        if style == 'short':
            t += k * 0.009 * smooth(0.04, 0.1, d.z) * (0.6 + 0.4 * smooth(0.04, -0.06, d.y))
            t += k * 0.0035 * noise.noise(Vector((d.x * 60, d.y * 18, d.z * 60)))
        else:
            t += k * 0.002 * noise.noise(Vector((d.x * 50, d.y * 14, d.z * 50)))
        return max(t * s, 1e-5)
    out = [D.surface_patch(head, 'hair', th, 0.0007 * s, mat, rim=0.0)]
    if style == 'pony':
        q = lambda x, y, z: c + Vector((x, y, z)) * s
        pts = [q(0, 0.088, 0.03), q(0, 0.11, -0.01), q(0, 0.13, -0.07), q(0.01, 0.13, -0.13), q(0.02, 0.115, -0.18)]
        out.append(D.ring_tube('pony', pts, 0.019 * s, mat, seg=12, fluffy=0.15, closed=False))
        out.append(D.ring_tube('tie', [q(0, 0.096, 0.03 - 0.012 * k) + Vector((0, 0.004 * math.sin(k), 0)) for k in range(2)], 0.016 * s, M.simple('hairtie', '#1a1a1a', 0.5), seg=12, closed=False))
    return out


def zskin(name, col, bruise='#4a3a4a'):
    g = M.N(name)
    reg = g.sep(g.attr('reg'))
    n = g.noise(12, 6, 0.6)
    veins = g.voronoi(90, feature='DISTANCE_TO_EDGE')
    c = g.mix(g.math('MULTIPLY', n, 0.25), col, '#4a5a3a')
    br = g.math('MULTIPLY', g.math('SUBTRACT', g.noise(5, 4), 0.55), 3, clamp=True)
    c = g.mix(br, c, bruise)
    c = g.mix(g.math('MULTIPLY', g.math('LESS_THAN', veins, 0.03), 0.35), c, '#3a2a3a')
    blood = g.math('MAXIMUM', reg[0], g.math('MULTIPLY', g.math('SUBTRACT', g.noise(9, 6), 0.74), 3, clamp=True))
    c = g.mix(g.math('MULTIPLY', blood, 0.9), c, '#4a0c08')
    c = g.mix(g.math('MULTIPLY', reg[2], 0.7), c, '#2a1a1a')
    g.color(c)
    g.rough(g.math('SUBTRACT', 0.6, g.math('MULTIPLY', blood, 0.35)))
    g.bump(g.math('ADD', n, g.math('MULTIPLY', veins, 0.3)), 0.25, 0.002)
    return g.m


def zcloth(name, col='#b8b4aa'):
    """Tissu neutre (teinté par instance) très sale, taché de sang."""
    g = M.N(name)
    w1 = g.wave(240, direction='X'); w2 = g.wave(240, direction='Z')
    weave = g.math('MULTIPLY', g.math('ADD', w1, w2), 0.5)
    d = g.noise(10, 8, 0.7)
    c = g.mix(g.math('MULTIPLY', g.math('SUBTRACT', d, 0.5), 1.0, clamp=True), col, '#6a6050')
    bl = g.math('MULTIPLY', g.math('SUBTRACT', g.noise(6, 8, 0.75), 0.68), 4, clamp=True)
    c = g.mix(bl, c, '#5a0e0a')
    c = g.mix(g.math('MULTIPLY', weave, 0.12), c, '#000000')
    g.color(c)
    g.rough(0.92)
    g.bump(g.math('ADD', weave, g.math('MULTIPLY', d, 0.8)), 0.25)
    return g.m


def tear(o, amount=0.25, seed=1, zmin=None):
    """Déchire un vêtement : supprime des faces selon un bruit (trous et bords effilochés)."""
    rnd = random.Random(seed)
    cells = [(Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.2, 0.2), rnd.uniform(0.2, 1.6))), rnd.uniform(0.03, 0.07)) for _ in range(int(40 * amount))]
    bm = bmesh.new(); bm.from_mesh(o.data)
    kill = []
    for f in bm.faces:
        c = f.calc_center_median()
        for (p, r) in cells:
            if (c - p).length < r:
                kill.append(f); break
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(o.data); bm.free()
    return o


def regions(o, rgb):
    """Couleur de sommets « reg2 » : R = haut, G = bas, B = peau (teintes par instance dans le jeu)."""
    me = o.data
    a = me.color_attributes.get('reg2') or me.color_attributes.new('reg2', 'FLOAT_COLOR', 'POINT')
    for i in range(len(me.vertices)):
        a.data[i].color = (*rgb, 1)
    return o


VARIANTS = {
    'zm': dict(p={'scale': 1.0, 'muscle': 0.8, 'arms': 0.9, 'legs': 0.92, 'chestw': 0.95, 'belly': 0.92, 'jaw': 1.05}, skin='#8fae78', top='tshirt', hair='short', seed=3),
    'zf': dict(p={'scale': 0.95, 'female': 1.0, 'shoulders': 0.9, 'arms': 0.86, 'legs': 0.88, 'jaw': 0.9, 'nose': 0.86, 'neckw': 0.85, 'muscle': 0.8, 'handk': 0.92}, skin='#9ab884', top='shirt', hair='pony', seed=5),
    'zfat': dict(p={'scale': 1.03, 'belly': 1.8, 'chestw': 1.2, 'shoulders': 1.1, 'arms': 1.3, 'legs': 1.28, 'neckw': 1.5, 'jaw': 1.2, 'muscle': 0.9}, skin='#86a46c', top='tank', hair=None, seed=7),
    'zbig': dict(p={'scale': 1.12, 'shoulders': 1.28, 'chestw': 1.28, 'arms': 1.45, 'legs': 1.32, 'neckw': 1.55, 'jaw': 1.25, 'belly': 1.08, 'muscle': 1.45, 'handk': 1.15}, skin='#7c9a5e', top='none', hair=None, spikes=True, seed=9),
}


def build(vid, spec):
    import numpy as np
    import anatomy as AN
    import sdf as SDF
    import dress as D
    B.reset()
    p = spec['p']
    s = p.get('scale', 1.0)
    J = H.skeleton(p)
    sh, lo, hi = AN.body_sdf(p, J)
    v, f = SDF.mesh(sh, lo, hi, 0.0075)
    body = SDF.to_blender('body', v, f)
    B.decimate_to(body, 12000)
    hs, lo, hi, eyes = AN.head_sdf(p, J)
    v, f = SDF.mesh(hs, lo, hi, 0.0022)
    head = SDF.to_blender('head', v, f)
    B.decimate_to(head, 3500)
    hands = []
    for side in ('L', 'R'):
        s2, lo, hi = AN.hand_sdf(p, J, side)
        v, f = SDF.mesh(s2, lo, hi, 0.003)
        o = SDF.to_blender('hand' + side, v, f)
        B.decimate_to(o, 900)
        hands.append(o)
    c3, hk = AN.head_center(p, J)
    c = Vector(c3.tolist())
    skin = zskin('zskin_' + vid, spec['skin'])
    for o in [body, head] + hands:
        B.set_mat(o, skin)
        regions(o, (0, 0, 1))
    me = head.data
    reg = me.color_attributes.new('reg', 'FLOAT_COLOR', 'POINT')
    for vv in me.vertices:
        d = vv.co - c
        mouth = max(0.0, 1 - math.sqrt((d.x / (0.035 * hk)) ** 2 + ((d.z + 0.07 * hk) / (0.035 * hk)) ** 2)) * (1 if d.y < -0.05 * hk else 0)
        sock = 0.0
        for e in eyes:
            sock = max(sock, 1 - (vv.co - Vector(e.tolist())).length / (0.026 * hk))
        reg.data[vv.index].color = (min(1, mouth * 1.6), 0, max(0, sock), 1)
    fj = {sd: AN.finger_joints(p, J, sd, curl=(25, 35, 25)) for sd in ('L', 'R')}
    fingers = {sd: {k: [Vector(x.tolist()) for x in pts] for k, pts in fj[sd].items()} for sd in ('L', 'R')}
    arm = R.build_armature(J, 'zrig_' + vid, fingers)
    if not R.heat_weights(body, arm, exclude=('f_',)):
        for g in list(body.vertex_groups):
            body.vertex_groups.remove(g)
        R.skin_weights(body, arm, only=lambda n: not n.startswith('f_'))
    R.skin_weights(head, arm, only=lambda n: n in ('neck', 'head', 'chest'))
    for o, sd in zip(hands, ('L', 'R')):
        R.skin_weights(o, arm, only=lambda n, sd=sd: n.endswith('.' + sd) and (n.startswith('f_') or n.startswith('hand') or n.startswith('forearm')), sharp=6.0)
    P = np.array([x.co[:] for x in body.data.vertices])
    rg = D.region_of(J, P)
    cloth = zcloth('zcloth_' + vid)
    pieces = []
    pants = D.shell(body, 'pants', {'torso', 'leg.L', 'leg.R'}, [((0, 0, 1.04 * s), (0, 0.12, 1)), ((0, 0, (0.2 if spec['top'] != 'none' else 0.36) * s), (0, 0, -1))],
                    0.009, cloth, J, rg, folds=0.003, seed=spec['seed'])
    tear(pants, 0.45, spec['seed'] + 1)
    regions(pants, (0, 1, 0))
    pieces.append(pants)
    if spec['top'] != 'none':
        cuts = [((0, 0, 0.92 * s), (0, 0, -1)), ((0, 0, 1.6 * s), (0, 0, 1))]
        for sd in ('L', 'R'):
            Sj, Ej = J['upperarm.' + sd], J['forearm.' + sd]
            d = (Ej - Sj).normalized()
            if spec['top'] == 'tank':
                cuts.append((tuple(Sj - d * 0.02 * s), tuple(d)))
            else:
                cuts.append((tuple(Sj + d * 0.16 * s), tuple(d)))
        regs = {'torso', 'arm.L', 'arm.R', 'leg.L', 'leg.R'}
        top = D.shell(body, 'top', regs, cuts, 0.008, cloth, J, rg, folds=0.003, seed=spec['seed'] + 2,
                      neck=((0.0, 0.006 * s), 0.08 * s, 1.4 * s))
        tear(top, 0.6, spec['seed'] + 3)
        regions(top, (1, 0, 0))
        pieces.append(top)
        boots = D.shell(body, 'shoes', {'leg.L', 'leg.R'}, [((0, 0, 0.13 * s), (0, 0, 1))], 0.012, M.leather('zboot', '#2a241e', 0.7), J, rg, folds=0.001, rim=0.004)
        regions(boots, (0, 0, 0))
        pieces.append(boots)
    eye_m = M.simple('zeye', '#e8e6c0', 0.2)
    headwear = []
    for e in eyes:
        eb = B.prim('sphere', 'eye', size=(0.0123 * hk,) * 3, loc=tuple(e.tolist()), seg=10, rings=8)
        B.set_mat(eb, eye_m)
        regions(eb, (1, 1, 1))
        headwear.append(eb)
    if spec.get('hair'):
        hm = M.hair('zhair_' + vid, '#2a241c', '#4a4030')
        for h in zombie_hair(head, c, hk, spec['hair'], hm):
            tear(h, 0.5, spec['seed'] + 5)
            regions(h, (0, 0, 0))
            headwear.append(h)
    if spec.get('spikes'):
        bone_m = M.simple('zbone', '#d8d0b8', 0.5)
        bv = D.bvh_of([body])
        for i in range(5):
            x = 0.055 * (i - 2) * s
            hit = bv.ray_cast(Vector((x, 0.6, (1.22 + 0.05 * abs(i - 2)) * s)), Vector((0, -1, 0)), 1.0)
            if hit[0] is None:
                continue
            sp = B.prim('cyl', 'spike', loc=tuple(hit[0] + hit[1] * 0.04 * s), rot=(-1.2, 0, 0.15 * (i - 2)), seg=6, r1=0.02 * s, r2=0.0, depth=0.12 * s)
            B.set_mat(sp, bone_m)
            regions(sp, (0, 0, 0))
            vg = sp.vertex_groups.new(name='chest'); vg.add(list(range(len(sp.data.vertices))), 1.0, 'REPLACE')
            pieces.append(sp)
    for o in headwear:
        for g in list(o.vertex_groups):
            o.vertex_groups.remove(g)
        vg = o.vertex_groups.new(name='head'); vg.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
    for o in pieces:
        if not o.vertex_groups:
            D.copy_weights(o, body)
    bvh_cloth = D.bvh_of([x for x in pieces if x.name.startswith(('pants', 'top', 'shoes'))])
    import bmesh
    bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table()
    kill = []
    for vv in bm.verts:
        loc, nrm, idx, dist = bvh_cloth.find_nearest(vv.co)
        if False:  # la peau reste sous les vêtements déchirés (visible par les trous)
            kill.append(vv)
    bmesh.ops.delete(bm, geom=kill, context='VERTS')
    bm.to_mesh(body.data); bm.free()
    allp = [o for o in [body, head] + hands + pieces + headwear if len(o.data.vertices)]
    for o in allp:
        if not o.data.color_attributes.get('reg'):
            a_ = o.data.color_attributes.new('reg', 'FLOAT_COLOR', 'POINT')
            for i in range(len(o.data.vertices)):
                a_.data[i].color = (0, 0, 0, 1)
        if not o.data.color_attributes.get('reg2'):
            regions(o, (0, 0, 0))
    obj = K.join_with_mats(allp, 'zombie_' + vid)
    B.decimate_to(obj, spec.get('tris', 4000))  # ~70 px de haut en jeu : au-delà, les triangles ne se voient plus (et coûtent cher au GPU)
    ca = obj.data.color_attributes
    if ca.get('reg2'):
        ca.active_color = ca['reg2']
        ca.render_color_index = list(ca).index(ca['reg2'])
    print(vid, 'triangles', sum(len(pp.vertices) - 2 for pp in obj.data.polygons))
    R.attach(obj, arm)
    K.unwrap(obj, 0.004, lambda f: 1.8 if f.calc_center_median().z > 1.5 * s else 1.0)
    K.bake_all(obj, 'zb_' + vid, 1024, ao_samples=24, ao_strength=0.7)
    for name, frames, fn in A.ZOMBIE_CLIPS:
        R.bake_clip(arm, name, frames, fn(J, s))
    R.reset_pose(arm)
    if PREVIEW:
        arm.animation_data.action = bpy.data.actions['walk']
        bpy.context.scene.frame_set(8)
        B.preview(PREVIEW + vid + '_walk.jpg', target=(0, 0, 0.85 * s), dist=3.2, el=10, az=-35, res=(400, 520), samples=10)
        arm.animation_data.action = None
    path = os.path.join(B.MODELS, 'zombie_' + vid + '.glb')
    bpy.context.scene.frame_set(1)
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True); obj.select_set(True)
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_animations=True, export_skins=True, export_yup=True,
              export_image_format='WEBP', export_vertex_color='ACTIVE', export_cameras=False, export_lights=False)
    bpy.ops.export_scene.gltf(**kw)
    print('écrit', path, os.path.getsize(path) // 1024, 'Ko')


if __name__ == '__main__':
    ids = [a for a in sys.argv[1:] if a in VARIANTS] or list(VARIANTS)
    for v in ids:
        build(v, VARIANTS[v])
