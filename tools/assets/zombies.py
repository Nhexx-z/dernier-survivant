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
    'zm': dict(p={'scale': 1.0, 'arms': 0.82, 'legs': 0.85, 'chestw': 0.94, 'belly': 0.9, 'jaw': 1.05}, skin='#8fae78', top='tshirt', hair=True, seed=3),
    'zf': dict(p={'scale': 0.95, 'female': 1.0, 'shoulders': 0.9, 'arms': 0.78, 'legs': 0.82, 'jaw': 0.9, 'nose': 0.85, 'neckw': 0.85}, skin='#9ab884', top='shirt', hair=True, long_hair=True, seed=5),
    'zfat': dict(p={'scale': 1.03, 'belly': 1.75, 'chestw': 1.22, 'shoulders': 1.12, 'arms': 1.35, 'legs': 1.3, 'neckw': 1.5, 'jaw': 1.2}, skin='#86a46c', top='tank', hair=False, seed=7),
    'zbig': dict(p={'scale': 1.12, 'shoulders': 1.3, 'chestw': 1.3, 'arms': 1.55, 'legs': 1.35, 'neckw': 1.6, 'jaw': 1.25, 'belly': 1.1}, skin='#7c9a5e', top='none', hair=False, spikes=True, seed=9),
}


def build(vid, spec):
    B.reset()
    p = spec['p']
    s = p.get('scale', 1.0)
    J = H.skeleton(p)
    skin = zskin('zskin_' + vid, spec['skin'])
    parts, c = H.head_parts(p, J)
    head = B.union_remesh(parts, 'head', voxel=0.003, smooth=0.6, smooth_iter=10)
    eyes = H.sculpt_face(head, c, s)
    B.decimate_to(head, 1600)
    me = head.data
    reg = me.color_attributes.new('reg', 'FLOAT_COLOR', 'POINT')
    for v in me.vertices:
        d = v.co - c
        mouth = max(0.0, 1 - math.sqrt((d.x / (0.035 * s)) ** 2 + ((d.z + 0.075 * s) / (0.035 * s)) ** 2)) * (1 if d.y < -0.05 * s else 0)
        sock = 0.0
        for e in eyes:
            sock = max(sock, 1 - (v.co - e).length / (0.026 * s))
        reg.data[v.index].color = (min(1, mouth * 1.6), 0, max(0, sock), 1)
    B.set_mat(head, skin)
    regions(head, (0, 0, 1))
    pieces = [head]
    eye_m = M.simple('zeye', '#e8e6c0', 0.2)
    for e in eyes:
        eb = B.prim('sphere', 'eye', size=(0.012 * s,) * 3, loc=e + Vector((0, 0.008 * s, 0)), seg=10, rings=8)
        B.set_mat(eb, eye_m)
        regions(eb, (1, 1, 1))
        pieces.append(O.tag(eb, 'rig:head'))
    # corps visible (peau) : bras, mains, cou
    exposed = H.body_parts(p, J, inflate=0.0, legs=spec['top'] == 'none', torso=spec['top'] in ('none', 'tank'), arms=True, hands=True)
    body = B.union_remesh(exposed, 'body', voxel=0.008, smooth=0.5, smooth_iter=6)
    B.decimate_to(body, 2800)
    reg = body.data.color_attributes.new('reg', 'FLOAT_COLOR', 'POINT')
    for v in body.data.vertices:
        reg.data[v.index].color = (0, 0, 0, 1)
    B.set_mat(body, skin)
    regions(body, (0, 0, 1))
    pieces.append(body)
    cloth = zcloth('zcloth_' + vid)
    if spec['top'] in ('tshirt', 'shirt', 'tank'):
        res = O.top(p, J, cloth, sleeve='short' if spec['top'] != 'tank' else 'none', hem=0.9, loose=0.012 if spec['top'] != 'tank' else 0.008)
        t = res[0]
        tear(t, 0.5, spec['seed'])
        B.decimate_to(t, 2200)
        regions(t, (1, 0, 0))
        pieces.append(t)
    pants = O.pants(p, J, cloth, loose=0.012, cuff=0.16 if spec['top'] != 'none' else 0.3)
    tear(pants, 0.35, spec['seed'] + 1)
    B.decimate_to(pants, 2000)
    regions(pants, (0, 1, 0))
    pieces.append(pants)
    if spec['top'] == 'none':
        # pieds nus : la jambe descend jusqu'au sol (déjà dans le corps)
        pass
    else:
        for b in O.boots(p, J, M.leather('zboot', '#2a241e', 0.7), M.rubber('zsole'), high=0.16):
            regions(b, (0, 0, 0))
            pieces.append(b)
    if spec.get('hair'):
        hm = M.hair('zhair_' + vid, '#2a241c', '#4a4030')
        hs = O.hair_cap(p, c, hm, 'pony' if spec.get('long_hair') else 'short', s)
        for h in hs:
            tear(h, 0.6, spec['seed'] + 3)
            regions(h, (0, 0, 0))
        pieces += hs
    if spec.get('spikes'):
        bone_m = M.simple('zbone', '#d8d0b8', 0.5)
        for i in range(5):
            sp = B.prim('cyl', 'spike', loc=(0.06 * (i - 2) * s, 0.13 * s, (1.2 + 0.06 * abs(i - 2)) * s), rot=(-0.6, 0, 0.15 * (i - 2)), seg=6, r1=0.018 * s, r2=0.0, depth=0.12 * s)
            B.set_mat(sp, bone_m)
            regions(sp, (0, 0, 0))
            pieces.append(O.tag(sp, 'rig:chest'))
    obj = K.join_with_mats(pieces, 'zombie_' + vid)
    # la couleur de sommets exportée = régions de teinte
    ca = obj.data.color_attributes
    if ca.get('reg2'):
        ca.active_color = ca['reg2']
        ca.render_color_index = list(ca).index(ca['reg2'])
    B.decimate_to(obj, spec.get('tris', 6000))
    print(vid, 'triangles', sum(len(pp.vertices) - 2 for pp in obj.data.polygons))
    K.unwrap(obj, 0.004, lambda f: 1.8 if f.calc_center_median().z > 1.5 * s else 1.0)
    K.bake_all(obj, 'zb_' + vid, 512, ao_samples=24, ao_strength=0.7)
    arm = R.build_armature(J, 'zrig_' + vid)
    rigid = {g.name: g.name.split(':')[1] for g in obj.vertex_groups if g.name.startswith('rig:')}
    R.skin_weights(obj, arm, rigid)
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
    try:
        bpy.ops.export_scene.gltf(**kw)
    except TypeError as e:
        print('export option', e)
        kw.pop('export_vertex_color'); kw['export_colors'] = True
        bpy.ops.export_scene.gltf(**kw)
    print('écrit', path, os.path.getsize(path) // 1024, 'Ko')


if __name__ == '__main__':
    ids = [a for a in sys.argv[1:] if a in VARIANTS] or list(VARIANTS)
    for v in ids:
        build(v, VARIANTS[v])
