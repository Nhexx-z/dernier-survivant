"""Génère les survivants jouables (Blender) : modèle, textures cuites, squelette, animations → client/public/models/survivor_<id>.glb

Usage : python tools/assets/characters.py [id ...]   (python du module bpy)"""
import os
import sys
import math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
import blib as B
import human as H
import mats as M
import outfit as O
import rig as R
import bake as K
import anims as A

PREVIEW = os.environ.get('PREVIEW')


def head_assembly(p, spec, skin_mat):
    """Tête, yeux, paupières, sourcils, cheveux, barbe et couvre-chef."""
    J = H.skeleton(p)
    s = p.get('scale', 1.0) * p.get('headk', 1.0)
    parts, c = H.head_parts(p, J)
    head = B.union_remesh(parts, 'head', voxel=0.002, smooth=0.6, smooth_iter=14)
    eyes = H.sculpt_face(head, c, s)
    B.decimate_to(head, 4500)
    # régions de la peau : R lèvres, G barbe naissante, B rougeurs
    me = head.data
    attr = me.color_attributes.new('reg', 'FLOAT_COLOR', 'POINT')
    for v in me.vertices:
        d = v.co - c
        lips = max(0.0, 1 - math.sqrt((d.x / (0.022 * s)) ** 2 + ((d.z + 0.058 * s) / (0.012 * s)) ** 2)) * (1 if d.y < -0.07 * s else 0)
        st = 0.0
        if d.z < -0.03 * s and d.y < 0.03 * s:
            st = min(1.0, (-0.03 * s - d.z) / (0.02 * s))
        if abs(d.x) < 0.03 * s and -0.05 * s < d.z < -0.035 * s and d.y < -0.07 * s:
            st = max(st, 0.8)
        st *= (1 - lips)
        bl = 0.0
        for sx in (-1, 1):
            q = d - Vector((0.042 * sx * s, -0.06 * s, -0.02 * s))
            bl = max(bl, 1 - q.length / (0.03 * s))
        q = d - Vector((0, -0.1 * s, -0.025 * s))
        bl = max(bl, (1 - q.length / (0.02 * s)) * 0.7)
        attr.data[v.index].color = (min(1, lips * 1.5), st, max(0, bl), 1)
    B.set_mat(head, skin_mat)
    out = [head]
    eye_m = M.eye('eye_' + spec['id'], spec.get('iris', '#4a6a8a'))
    for e in eyes:
        eb = B.prim('sphere', 'eye', size=(0.0136 * s,) * 3, loc=e + Vector((0, 0.0068 * s, 0)), seg=16, rings=12)
        B.shade_smooth(eb)
        B.set_mat(eb, eye_m)
        out.append(O.tag(eb, 'rig:head'))
        # paupière supérieure (calotte de peau au-dessus de l'œil)
        lid = B.prim('sphere', 'lid', size=(0.0148 * s,) * 3, loc=e + Vector((0, 0.0068 * s, 0)), seg=16, rings=12)
        B.delete_verts(lid, lambda v, e=e: (v - e).z < 0.006 * s)
        B.deform(lid, lambda v, e=e: Vector((v.x, v.y, v.z)))
        B.shade_smooth(lid)
        B.set_mat(lid, skin_mat)
        out.append(O.tag(lid, 'rig:head'))
    hair_m = M.hair('hair_' + spec['id'], spec['hair'], spec.get('hair2', '#6a5038'))
    out += O.brows(c, hair_m, s, spec.get('brow', 1.0))
    if spec.get('hairstyle'):
        out += O.hair_cap(p, c, hair_m, spec['hairstyle'], s)
    if spec.get('beard'):
        out += O.beard(p, c, hair_m, s, True)
    hat = spec.get('hat')
    if hat == 'santa':
        out += O.santa_hat(c, M.fabric('santa', B.srgb('#a3161a') + (1,) if False else '#a3161a', '#6e0c10', weave=700, dirt=0.15) if False else M.knit('santa', '#a8151b', '#5e0a0e'), M.fur('fur'), s)
    elif hat == 'helmet':
        out += O.helmet(c, M.camo('helmet_camo'), s, strap_mat=M.leather('hstrap', '#2a2418'))
    elif hat == 'fire':
        out += O.helmet(c, M.plastic('fireh', '#b8902a', 0.35), s, fire=True)
    if spec.get('goggles'):
        out += O.goggles(c, M.rubber('gframe', '#202020'), M.plastic('glens', spec.get('lens', '#3a8a9a'), 0.05), s, True)
    return out, J


SPECS = {
    'nova': dict(id='nova', name='Maxime', p={'scale': 1.0, 'headk': 1.08}, skin='#d6a585', hair='#3a271a', hair2='#6a4a30', hairstyle='short', iris='#5a7a4a', stubble=0.3,
                 top=('hoodie', '#2f5f8f'), pants=('denim', '#2c3a58'), boots='#6e4628', backpack=True),
    'orbis': dict(id='orbis', name='Hugo', p={'scale': 0.98, 'headk': 1.08}, skin='#e6b898', hair='#9a4a22', hair2='#c86a32', hairstyle='under', iris='#6a8aa8', stubble=0.0,
                  hat='santa', top=('parka', '#3f7a4c'), pants=('cargo', '#7c7052'), boots='#3a2c22', scarf='#efe6d2', gloves='#5a5a5a', collar=True),
    'volt': dict(id='volt', name='Marquis', p={'scale': 1.02, 'shoulders': 1.04, 'nose': 1.08, 'headk': 1.08}, skin='#6e4630', hair='#120e0c', hair2='#2a201a', hairstyle='curly', iris='#3a2a1a', stubble=0.3,
                 goggles=True, lens='#e09a2a', top=('work', '#e0aa2c'), pants=('work', '#34424c'), boots='#4a3220', gloves='#2a2a2a', toolbelt=True),
    'titan': dict(id='titan', name='Gaston', p={'scale': 1.06, 'shoulders': 1.12, 'belly': 1.2, 'chestw': 1.08, 'arms': 1.16, 'legs': 1.1, 'jaw': 1.1, 'neckw': 1.25, 'headk': 1.06},
                  skin='#d09878', hair='#4a2e1a', hair2='#7a5030', hairstyle='buzz', beard=True, iris='#5a4a3a', stubble=0.0,
                  top=('plaid', '#b02a22'), pants=('denim', '#2f3d58'), boots='#5a3a22'),
    'rex': dict(id='rex', name='Rex', p={'scale': 1.03, 'shoulders': 1.06, 'headk': 1.06}, skin='#b8825e', hair='#2a1e16', hairstyle='buzz', iris='#4a5a3a', stubble=0.5,
                hat='helmet', top=('camo', None), pants=('camo', None), boots='#1c1a18', gloves='#1e1e1e', vest=True),
    'lina': dict(id='lina', name='Lina', p={'scale': 0.95, 'female': 1.0, 'shoulders': 0.9, 'hips': 1.04, 'jaw': 0.88, 'nose': 0.85, 'neckw': 0.85, 'chestw': 0.92, 'arms': 0.9, 'headk': 1.1},
                 skin='#f0c2a4', hair='#a8301e', hair2='#d8502e', hairstyle='pony', iris='#4a8a5a', stubble=0.0, brow=0.8, goggles=True, lens='#3a7a9a',
                 top=('fire', '#cda65a'), pants=('fire', '#b4924e'), boots='#222222', gloves='#6a4a2c'),
}


def build(spec):
    B.reset()
    p = spec['p']
    s = p.get('scale', 1.0)
    skin_m = M.skin('skin_' + spec['id'], spec['skin'], spec.get('stubble', 0.0))
    pieces, J = head_assembly(p, spec, skin_m)
    kind, col = spec['top']
    loose = 0.022
    if kind == 'hoodie':
        top_m = M.fabric('top', col, '#1a2a3d', weave=800, dirt=0.3)
        pieces += O.top(p, J, top_m, hem=0.9, loose=0.024, hood=True, zip_mat=M.metal('zip', '#8a8a8a', 0.4))
    elif kind == 'parka':
        top_m = M.fabric('top', col, '#1f3324', weave=600, dirt=0.25)
        pieces += O.top(p, J, top_m, hem=0.82, loose=0.038, collar=1.25, collar_mat=M.fur('collar', '#cbbd9e'), zip_mat=M.metal('zip', '#6a6a6a', 0.4))
    elif kind == 'work':
        top_m = M.fabric('top', col, '#8a6a12', weave=700, dirt=0.45)
        pieces += O.top(p, J, top_m, hem=0.9, loose=0.026, collar=1.0, zip_mat=M.metal('zip', '#3a3a3a', 0.4))
    elif kind == 'plaid':
        top_m = M.plaid('top')
        pieces += O.top(p, J, top_m, hem=0.94, loose=0.016, collar=0.95)
    elif kind == 'camo':
        top_m = M.camo('top')
        pieces += O.top(p, J, top_m, hem=0.92, loose=0.022, collar=0.95)
    elif kind == 'fire':
        top_m = M.fabric('top', col, '#7a6236', weave=500, dirt=0.4)
        pieces += O.top(p, J, top_m, hem=0.8, loose=0.036, collar=1.2, zip_mat=M.plastic('stripe', '#d8c43a', 0.3))
    pk, pc = spec['pants']
    if pk == 'denim':
        pm = M.denim('pants', pc)
    elif pk == 'camo':
        pm = M.camo('pants')
    else:
        pm = M.fabric('pants', pc, '#2a2a22', weave=650, dirt=0.4)
    pieces.append(O.pants(p, J, pm, cargo=pk in ('cargo', 'camo'), loose=0.016 if pk != 'fire' else 0.028))
    pieces += O.boots(p, J, M.leather('boots', spec['boots']), M.rubber('sole'))
    if spec.get('gloves'):
        pieces.append(O.gloves(p, J, M.leather('gloves', spec['gloves'], 0.6)))
    else:
        pieces.append(O.hands(p, J, skin_m))
    if kind == 'plaid':
        pieces += O.belt(p, M.leather('belt', '#2a1a10', 0.5), M.metal('buckle', '#b09050', 0.3), z=0.97, rx=0.175 * p.get('belly', 1), ry=0.118 * p.get('belly', 1))
    elif spec.get('toolbelt'):
        pieces += O.belt(p, M.leather('belt', '#3a2616', 0.6), M.metal('buckle', '#888888', 0.3), z=0.98)
        for x in (-0.12, 0.12):
            pc_ = B.prim('cube', 'tpouch', size=(0.03, 0.025, 0.05), loc=(x * s, -0.1 * s, 0.93 * s))
            B.set_mat(pc_, M.leather('tp', '#4a3020', 0.6))
            pieces.append(pc_)
    if spec.get('backpack'):
        pieces += O.backpack(p, M.fabric('pack', '#5a5232', '#3a3420', weave=500, dirt=0.4), M.fabric('strap', '#222222', '#111111', weave=900))
    if spec.get('vest'):
        pieces += O.vest(p, M.fabric('vest', '#3d4228', '#262a18', weave=500, dirt=0.35), None)
    if spec.get('scarf'):
        pieces += O.scarf(p, M.knit('scarf', spec['scarf'], '#8a8276'))
    if spec.get('collar') and kind != 'parka':
        pass
    body = K.join_with_mats(pieces, 'survivor_' + spec['id'])
    print('triangles', sum(len(pp.vertices) - 2 for pp in body.data.polygons))
    if PREVIEW:
        B.preview(PREVIEW + spec['id'] + '_pre.jpg', target=(0, 0, 0.92 * s), dist=3.1, el=6, az=-28, res=(480, 640), samples=12)
        B.preview(PREVIEW + spec['id'] + '_face.jpg', target=(0, -0.02, 1.66 * s), dist=0.75, el=4, az=-22, res=(400, 400), samples=12)
    # UV : visage et mains plus détaillés
    def boost(f):
        return 2.2 if f.calc_center_median().z > 1.5 * s else 1.0
    K.unwrap(body, 0.003, boost)
    K.bake_all(body, 'surv_' + spec['id'], 1024, ao_samples=32)
    arm = R.build_armature(J, 'rig_' + spec['id'])
    rigid = {g.name: g.name.split(':')[1] for g in body.vertex_groups if g.name.startswith('rig:')}
    R.skin_weights(body, arm, rigid)
    for name, frames, fn in A.SURVIVOR_CLIPS:
        R.bake_clip(arm, name, frames, fn(J, s))
    R.reset_pose(arm)
    if PREVIEW:
        arm.animation_data.action = bpy.data.actions['menu_rifle']
        bpy.context.scene.frame_set(20)
        B.preview(PREVIEW + spec['id'] + '_menu.jpg', target=(0, 0, 0.9 * s), dist=3.1, el=6, az=-28, res=(480, 640), samples=12)
        arm.animation_data.action = bpy.data.actions['run']
        bpy.context.scene.frame_set(6)
        B.preview(PREVIEW + spec['id'] + '_run.jpg', target=(0, 0, 0.9 * s), dist=3.1, el=6, az=-70, res=(480, 640), samples=12)
        arm.animation_data.action = None
    path = os.path.join(B.MODELS, 'survivor_' + spec['id'] + '.glb')
    bpy.context.scene.frame_set(1)
    B.export_glb(path, [arm, body], anim=True)
    print('écrit', path, os.path.getsize(path) // 1024, 'Ko')


if __name__ == '__main__':
    ids = [a for a in sys.argv[1:] if a in SPECS] or list(SPECS)
    for i in ids:
        build(SPECS[i])
