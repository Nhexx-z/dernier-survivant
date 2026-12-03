"""Personnage jouable unique : modèle fourni (source/hero.glb — pose T, sans squelette, maillages texturés).

Étapes : mise à l'échelle des survivants, squelette identique (mêmes os, mêmes noms → mêmes animations et même code
client), poids par diffusion de chaleur, couches de vêtements accordées sur la couche du dessous (aucune traversée),
passage en pose A (repos de toutes les animations), cuisson des clips, export.

Usage : .blender/bin/python tools/assets/hero.py      puis   node scripts/optimize-models.mjs survivor_
        PREVIEW=<dossier>/ pour les aperçus (Cycles)."""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector, Matrix  # noqa: E402
from mathutils.kdtree import KDTree  # noqa: E402
import blib as B  # noqa: E402
import rig as R  # noqa: E402
import anims as A  # noqa: E402

SRC = os.path.join(HERE, 'source', 'hero.glb')
ID = 'nova'
HEIGHT = 1.86                # taille des survivants du jeu (cheveux compris)
DROP = math.radians(42)      # pose A de repos des animations (human.ARM_DROP)
PREVIEW = os.environ.get('PREVIEW', '')

# Articulations mesurées sur le modèle source (mètres, pose T, regard vers -Y, gauche du personnage en +X).
# Côté gauche seulement : le droit est le miroir en X.
J_SRC = {
    'hips': (0, 0.0, 1.03), 'spine': (0, 0.0, 1.13), 'chest': (0, 0.0, 1.33),
    'neck': (0, 0.015, 1.625), 'head': (0, 0.01, 1.715), 'head_end': (0, 0.0, 1.95),
    'shoulder': (0.035, 0.005, 1.585), 'upperarm': (0.19, 0.025, 1.55), 'forearm': (0.475, 0.02, 1.547),
    'hand': (0.738, -0.03, 1.55), 'hand_end': (0.836, -0.054, 1.556),
    'thigh': (0.095, 0.0, 0.975), 'shin': (0.12, 0.005, 0.555), 'foot': (0.142, 0.035, 0.088),
}
# doigts : articulation de base (métacarpo-phalangienne) et bout ; pouce : 4 points mesurés
FING_SRC = {
    'index': ((0.832, -0.080, 1.555), (0.927, -0.088, 1.546)),
    'middle': ((0.836, -0.054, 1.556), (0.949, -0.058, 1.546)),
    'ring': ((0.832, -0.028, 1.555), (0.935, -0.023, 1.547)),
    'pinky': ((0.822, -0.003, 1.553), (0.903, 0.013, 1.548)),
}
THUMB_SRC = ((0.752, -0.060, 1.530), (0.782, -0.097, 1.510), (0.802, -0.118, 1.500), (0.815, -0.136, 1.494))
PHAL = (0.0, 0.47, 0.76, 1.0)  # répartition des phalanges le long du doigt
ARM_KEYS = ('forearm', 'hand', 'hand_end')

ROUGH = {'AvatarBody': 0.55, 'AvatarHead': 0.55, 'AvatarLeftEyeball': 0.12, 'AvatarRightEyeball': 0.12,
         'AvatarEyelashes': 0.8, 'outfit_top': 0.88, 'outfit_bottom': 0.82, 'outfit_shoes': 0.6}


def mirror(p, sx):
    return Vector((p[0] * sx, p[1], p[2]))


def skeleton_t(k):
    """Squelette en pose T (échelle k), au format de human.skeleton : J et doigts."""
    J = {'root': Vector((0, 0, 0))}
    for n in ('hips', 'spine', 'chest', 'neck', 'head', 'head_end'):
        J[n] = Vector(J_SRC[n]) * k
    fingers = {}
    for side, sx in (('L', 1), ('R', -1)):
        for n in ('shoulder', 'upperarm', 'forearm', 'hand', 'hand_end', 'thigh', 'shin', 'foot'):
            J[n + '.' + side] = mirror(J_SRC[n], sx) * k
        fd = {}
        for n, (a, b) in FING_SRC.items():
            a, b = mirror(a, sx) * k, mirror(b, sx) * k
            fd[n] = [a.lerp(b, t) for t in PHAL]
        fd['thumb'] = [mirror(p, sx) * k for p in THUMB_SRC]
        fingers[side] = fd
    return J, fingers


def feet_from_shoes(J, shoes, k):
    """Orteils et bout du pied : axe principal de chaque chaussure (pieds légèrement ouverts)."""
    P = np.array([v.co[:] for v in shoes.data.vertices])
    for side, sx in (('L', 1), ('R', -1)):
        S = P[(P[:, 0] * sx > 0) & (P[:, 2] < 0.06 * k)]
        c = S[:, :2].mean(0)
        _, _, vt = np.linalg.svd(S[:, :2] - c, full_matrices=False)
        ax = vt[0] if vt[0][1] < 0 else -vt[0]          # vers l'avant (-Y)
        t = (S[:, :2] - c) @ ax
        heel, tip = c + ax * t.min(), c + ax * t.max()
        ball = heel + (tip - heel) * 0.72
        J['toe.' + side] = Vector((ball[0], ball[1], 0.025 * k))
        J['toe_end.' + side] = Vector((tip[0], tip[1], 0.02 * k))
        print('pied', side, 'axe', np.round(ax, 3), 'talon', np.round(heel, 3), 'pointe', np.round(tip, 3))


def to_a_pose(J, fingers):
    """Même squelette, bras abaissés de DROP autour de l'épaule (rotation autour de Y)."""
    JA = {n: v.copy() for n, v in J.items()}
    FA = {}
    for side, sx in (('L', 1), ('R', -1)):
        U = J['upperarm.' + side]
        M = Matrix.Rotation(DROP * sx, 3, 'Y')
        for n in ARM_KEYS:
            JA[n + '.' + side] = U + M @ (J[n + '.' + side] - U)
        FA[side] = {n: [U + M @ (p - U) for p in pts] for n, pts in fingers[side].items()}
    return JA, FA


def align_leg_rolls(arm):
    """Jambes et pieds : axe X de repos = X du personnage (comme les anciens survivants aux pieds droits).
    Les animations orientent ces os avec X imposé ; sans cela, les pieds ouverts du modèle tourneraient sur eux-mêmes."""
    bpy.context.view_layer.objects.active = arm
    for x in bpy.context.scene.objects:
        x.select_set(x is arm)
    bpy.ops.object.mode_set(mode='EDIT')
    for side in ('L', 'R'):
        for n in ('thigh', 'shin', 'foot', 'toe'):
            b = arm.data.edit_bones[n + '.' + side]
            y = (b.tail - b.head).normalized()
            x = Vector((1, 0, 0)) - y * y.x
            b.align_roll(x.normalized().cross(y))
    bpy.ops.object.mode_set(mode='OBJECT')


def import_source(k):
    B.reset()
    bpy.ops.import_scene.gltf(filepath=SRC, merge_vertices=True)
    objs = {}
    for o in list(bpy.context.scene.objects):
        if o.type != 'MESH':
            if o.type == 'EMPTY':
                bpy.data.objects.remove(o)
            continue
        if o.name.startswith('AvatarTeeth'):  # bouche fermée : dents invisibles
            bpy.data.objects.remove(o)
            continue
        o.parent = None
        o.data.transform(o.matrix_world)
        o.matrix_world = Matrix.Identity(4)
        o.data.transform(Matrix.Scale(k, 4))
        for m in o.data.materials:
            n = m.node_tree.nodes.get('Principled BSDF') if m and m.use_nodes else None
            if n:
                n.inputs['Metallic'].default_value = 0.0
                n.inputs['Roughness'].default_value = ROUGH.get(o.name, 0.7)
                for l_ in list(n.inputs['Metallic'].links) + list(n.inputs['Roughness'].links):
                    m.node_tree.links.remove(l_)
        objs[o.name] = o
    return objs


def weights_of(o):
    """Poids par sommet : dict os -> tableau."""
    W = {g.name: np.zeros(len(o.data.vertices)) for g in o.vertex_groups}
    names = {g.index: g.name for g in o.vertex_groups}
    for v in o.data.vertices:
        for g in v.groups:
            W[names[g.group]][v.index] = g.weight
    return W


def set_weights(o, W):
    for g in list(o.vertex_groups):
        o.vertex_groups.remove(g)
    n = len(o.data.vertices)
    M = np.stack([W[b] for b in W], 1) if W else np.zeros((n, 0))
    names = list(W)
    # 4 influences au plus (glTF), renormalisées
    idx = np.argsort(-M, axis=1)[:, :4]
    keep = np.zeros_like(M)
    rows = np.arange(n)[:, None]
    keep[rows, idx] = M[rows, idx]
    keep[keep < 0.01] = 0
    keep /= keep.sum(1, keepdims=True) + 1e-12
    groups = {b: o.vertex_groups.new(name=b) for b in names}
    for j, b in enumerate(names):
        nz = np.nonzero(keep[:, j])[0]
        for i in nz:
            groups[b].add([int(i)], float(keep[i, j]), 'REPLACE')


def kd_of(P):
    kd = KDTree(len(P))
    for i, p in enumerate(P):
        kd.insert(p, i)
    kd.balance()
    return kd


def proxy_weights(pieces, arm, voxel=0.008):
    """Enveloppe fermée de tout le personnage (remaillage voxel) + diffusion de chaleur : un seul champ de poids,
    lisse et cohérent pour toutes les couches (peau, t-shirt, jean, chaussures)."""
    cps = []
    for o in pieces:
        c = o.copy(); c.data = o.data.copy()
        bpy.context.scene.collection.objects.link(c)
        cps.append(c)
    for x in bpy.context.scene.objects:
        x.select_set(x in cps)
    bpy.context.view_layer.objects.active = cps[0]
    bpy.ops.object.join()
    px = cps[0]
    px.data.remesh_voxel_size = voxel
    px.data.remesh_voxel_adaptivity = 0.0
    bpy.ops.object.voxel_remesh()
    print('enveloppe', len(px.data.vertices), 'sommets')
    R.heat_weights(px, arm)
    W = weights_of(px)
    P = np.array([v.co[:] for v in px.data.vertices])
    tot = sum(W.values()) if W else np.zeros(len(P))
    good = np.nonzero(tot > 0.01)[0]
    bad = np.nonzero(tot <= 0.01)[0]
    if len(bad):  # sommets oubliés : poids du plus proche voisin pondéré
        kd = kd_of(P[good])
        for i in bad:
            _, j, _ = kd.find(P[i])
            for b_ in W:
                W[b_][i] = W[b_][good[j]]
        print('enveloppe : %d sommets complétés' % len(bad))
    bpy.data.objects.remove(px)
    return P, W, kd_of(P)


def transfer(o, P, W, kd, own=None, own_f=None):
    """Poids de l'enveloppe interpolés sur la pièce ; own/own_f : poids propres conservés (mains)."""
    n = len(o.data.vertices)
    bones = set(W) | (set(own) if own else set())
    out = {b_: np.zeros(n) for b_ in bones}
    for v in o.data.vertices:
        hits = kd.find_n(v.co, 6)
        ws = np.array([1.0 / (d + 0.002) ** 2 for _, _, d in hits])
        ws /= ws.sum()
        ids = [j for _, j, _ in hits]
        f = own_f[v.index] if own_f is not None else 0.0
        for b_ in W:
            out[b_][v.index] = (1 - f) * float(W[b_][ids] @ ws)
        if f > 0:
            for b_, arr in own.items():
                out[b_][v.index] += f * arr[v.index]
    set_weights(o, out)


def rigid(o, bone):
    for g in list(o.vertex_groups):
        o.vertex_groups.remove(g)
    o.vertex_groups.new(name=bone).add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')


def build():
    # échelle : même taille que les autres survivants
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SRC)
    top = max((o.matrix_world @ v.co).z for o in bpy.context.scene.objects if o.type == 'MESH' for v in o.data.vertices)
    k = HEIGHT / top
    print('taille source %.3f m -> échelle %.4f' % (top, k))
    objs = import_source(k)
    J, fingers = skeleton_t(k)
    feet_from_shoes(J, objs['outfit_shoes'], k)
    arm = R.build_armature(J, 'rig_' + ID, fingers)
    # poids : enveloppe commune ; mains et doigts (séparés, sans vêtement) : chaleur sur la peau elle-même
    body = objs['AvatarBody']
    R.heat_weights(body, arm)
    own = weights_of(body)
    Pb = np.array([v.co[:] for v in body.data.vertices])
    wr = abs(J['hand.L'].x)
    t_ = np.clip((np.abs(Pb[:, 0]) - (wr - 0.045 * k)) / (0.05 * k), 0, 1)
    own_f = t_ * t_ * (3 - 2 * t_) * (Pb[:, 2] > 1.2 * k)
    for o in objs.values():
        for m_ in [m_ for m_ in o.modifiers if m_.type == 'ARMATURE']:
            o.modifiers.remove(m_)
        for g in list(o.vertex_groups):
            o.vertex_groups.remove(g)
        o.parent = None
    pieces = [objs[n] for n in ('AvatarBody', 'AvatarHead', 'outfit_shoes', 'outfit_bottom', 'outfit_top')]
    P, W, kd = proxy_weights(pieces, arm)
    for o in pieces:
        transfer(o, P, W, kd, own if o is body else None, own_f if o is body else None)
    for n in ('AvatarLeftEyeball', 'AvatarRightEyeball', 'AvatarEyelashes'):
        rigid(objs[n], 'head')
    for o in objs.values():
        for m_ in [m_ for m_ in o.modifiers if m_.type == 'ARMATURE']:
            o.modifiers.remove(m_)
        R.attach(o, arm)
    # pose A : bras abaissés, appliqués au maillage, puis squelette reconstruit au repos en pose A
    R.reset_pose(arm)
    for side, sx in (('L', 1), ('R', -1)):
        R.rot_rest(arm, 'upperarm.' + side, Matrix.Rotation(DROP * sx, 3, 'Y'))
    R.upd()
    for o in objs.values():
        bpy.context.view_layer.objects.active = o
        for x in bpy.context.scene.objects:
            x.select_set(x is o)
        bpy.ops.object.modifier_apply(modifier='arm')
        o.parent = None
    bpy.data.objects.remove(arm)
    JA, FA = to_a_pose(J, fingers)
    arm = R.build_armature(JA, 'rig_' + ID, FA)
    align_leg_rolls(arm)
    import bake as K
    obj = K.join_with_mats(list(objs.values()), 'survivor_' + ID)
    R.attach(obj, arm)
    print('triangles', sum(len(p.vertices) - 2 for p in obj.data.polygons))
    s = 1.0
    for name, frames, fn in A.SURVIVOR_CLIPS:
        R.bake_clip(arm, name, frames, fn(JA, s))
    R.reset_pose(arm)
    if PREVIEW:
        B.preview(PREVIEW + 'hero_pre.jpg', target=(0, 0, 0.95), dist=3.3, el=6, az=-28, res=(480, 640), samples=12)
        B.preview(PREVIEW + 'hero_face.jpg', target=(0, -0.02, 1.68), dist=0.75, el=4, az=-22, res=(420, 420), samples=16)
        for clip, fr, az in (('run', 4, -70), ('run', 19, -110), ('walk', 8, -70), ('aim_pistol', 5, -40), ('menu_rifle', 20, -28),
                             ('idle', 10, -20), ('dodge', 6, -70), ('down', 20, -40), ('aim_rifle', 5, -40)):
            arm.animation_data.action = bpy.data.actions[clip]
            bpy.context.scene.frame_set(fr)
            B.preview(PREVIEW + 'hero_' + clip + str(fr) + '.jpg', target=(0, 0, 0.92), dist=3.3, el=6, az=az, res=(480, 640), samples=12)
        arm.animation_data.action = None
    path = os.environ.get('OUT') or os.path.join(B.MODELS, 'survivor_' + ID + '.glb')
    bpy.context.scene.frame_set(1)
    B.export_glb(path, [arm, obj], anim=True)
    print('écrit', path, os.path.getsize(path) // 1024, 'Ko')


if __name__ == '__main__':
    build()
