"""Squelette, poids de peau et animations (procédurales, avec cinématique inverse pour les pieds et les mains)."""
import math
import bpy
import numpy as np
from mathutils import Vector, Matrix, Quaternion, Euler
import blib as B

# (os, tête, queue, parent, rayon typique pour les poids)
def bone_defs(J):
    D = [
        ('root', Vector((0, 0, 0)), Vector((0, 0.12, 0)), None, 0),
        ('hips', J['hips'], J['spine'], 'root', 0.15),
        ('spine', J['spine'], J['chest'], 'hips', 0.15),
        ('chest', J['chest'], J['neck'], 'spine', 0.16),
        ('neck', J['neck'], J['head'], 'chest', 0.055),
        ('head', J['head'], J['head_end'], 'neck', 0.1),
    ]
    for s in ('L', 'R'):
        D += [
            ('shoulder.' + s, J['shoulder.' + s], J['upperarm.' + s], 'chest', 0.07),
            ('upperarm.' + s, J['upperarm.' + s], J['forearm.' + s], 'shoulder.' + s, 0.05),
            ('forearm.' + s, J['forearm.' + s], J['hand.' + s], 'upperarm.' + s, 0.042),
            ('hand.' + s, J['hand.' + s], J['hand_end.' + s], 'forearm.' + s, 0.035),
            ('thigh.' + s, J['thigh.' + s], J['shin.' + s], 'hips', 0.085),
            ('shin.' + s, J['shin.' + s], J['foot.' + s], 'thigh.' + s, 0.055),
            ('foot.' + s, J['foot.' + s], J['toe.' + s], 'shin.' + s, 0.05),
            ('toe.' + s, J['toe.' + s], J['toe_end.' + s], 'foot.' + s, 0.04),
        ]
    return D


def build_armature(J, name='rig'):
    arm_data = bpy.data.armatures.new(name)
    arm = B.new_obj(name, arm_data)
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm_data.edit_bones
    defs = bone_defs(J)
    for (n, h, t, par, r) in defs:
        b = eb.new(n)
        b.head = h; b.tail = t
        b.roll = 0.0
        if par:
            b.parent = eb[par]
            b.use_connect = (eb[par].tail - h).length < 1e-4
        b.use_deform = n != 'root'
    bpy.ops.object.mode_set(mode='OBJECT')
    arm['radii'] = {n: r for (n, h, t, par, r) in defs}
    for pb in arm.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    return arm


def seg_dist(P, a, b):
    ab = b - a
    t = np.clip(((P - a) @ ab) / max(ab @ ab, 1e-9), 0, 1)
    proj = a + t[:, None] * ab
    return np.linalg.norm(P - proj, axis=1)


def skin_weights(mesh_obj, arm, rigid=None, sharp=5.0):
    """Poids automatiques : distance normalisée aux segments d'os (3 os max par sommet).
    rigid : dict nom_de_groupe_de_sommets -> os (pièces rigides : chapeaux, sac, lunettes…)."""
    me = mesh_obj.data
    P = np.array([v.co[:] for v in me.vertices])
    names = [b.name for b in arm.data.bones if b.use_deform]
    radii = dict(arm['radii'])
    W = np.zeros((len(P), len(names)))
    for i, n in enumerate(names):
        b = arm.data.bones[n]
        a = np.array(b.head_local[:]); t = np.array(b.tail_local[:])
        d = seg_dist(P, a, t) / max(radii[n], 1e-3)
        w = 1.0 / (d ** sharp + 1e-6)
        # côté gauche / droit : pas d'influence croisée
        if n.endswith('.L'):
            w *= np.clip((P[:, 0] + 0.02) / 0.04, 0, 1)
        elif n.endswith('.R'):
            w *= np.clip((-P[:, 0] + 0.02) / 0.04, 0, 1)
        W[:, i] = w
    # garde les 3 plus forts
    idx = np.argsort(-W, axis=1)[:, :3]
    keep = np.zeros_like(W)
    rows = np.arange(len(P))[:, None]
    keep[rows, idx] = W[rows, idx]
    keep /= keep.sum(1, keepdims=True) + 1e-12
    groups = {n: mesh_obj.vertex_groups.new(name=n) for n in names}
    rigid = rigid or {}
    rigid_v = {}
    for gname, bone in rigid.items():
        vg = mesh_obj.vertex_groups.get(gname)
        if vg is None:
            continue
        for v in me.vertices:
            for g in v.groups:
                if g.group == vg.index and g.weight > 0.5:
                    rigid_v[v.index] = bone
    for vi in range(len(P)):
        if vi in rigid_v:
            groups[rigid_v[vi]].add([vi], 1.0, 'REPLACE')
            continue
        for j in range(len(names)):
            w = keep[vi, j]
            if w > 0.01:
                groups[names[j]].add([vi], float(w), 'REPLACE')
    # retire les groupes « pièces rigides » (inutiles à l'export)
    for gname in rigid:
        vg = mesh_obj.vertex_groups.get(gname)
        if vg:
            mesh_obj.vertex_groups.remove(vg)
    mod = mesh_obj.modifiers.new('arm', 'ARMATURE')
    mod.object = arm
    mesh_obj.parent = arm


# ---------------------------------------------------------------- pose

def upd():
    bpy.context.view_layer.update()


def reset_pose(arm):
    for pb in arm.pose.bones:
        pb.rotation_quaternion = Quaternion()
        pb.location = Vector()
        pb.scale = Vector((1, 1, 1))
    upd()


def rot_rest(arm, name, R):
    """Rotation R (matrice 3x3, axes du repère de l'armature au repos) appliquée à l'os relativement à son parent."""
    pb = arm.pose.bones[name]
    M = arm.data.bones[name].matrix_local.to_3x3()
    q = (M.inverted() @ R @ M).to_quaternion()
    pb.rotation_quaternion = q


def eul(x=0, y=0, z=0):
    return Euler((math.radians(x), math.radians(y), math.radians(z)), 'XYZ').to_matrix()


def aim(arm, name, d, side=None):
    """Oriente l'os vers la direction d (repère armature) en gardant une torsion stable."""
    pb = arm.pose.bones[name]
    Y = Vector(d).normalized()
    rest = arm.data.bones[name].matrix_local.to_3x3()
    if side is None:
        side = rest.col[0]
    X = (Vector(side) - Y * Vector(side).dot(Y))
    if X.length < 1e-4:
        X = rest.col[2] - Y * rest.col[2].dot(Y)
    X.normalize()
    Z = X.cross(Y)
    M = Matrix((X, Y, Z)).transposed().to_4x4()
    M.translation = pb.matrix.translation
    pb.matrix = M
    upd()


def head_pos(arm, name):
    return arm.pose.bones[name].matrix.translation.copy()


def ik2(a, target, l1, l2, pole):
    """Deux segments : renvoie la position du coude/genou."""
    d = target - a
    L = d.length
    L = min(max(L, abs(l1 - l2) + 1e-4), l1 + l2 - 1e-4)
    dn = d.normalized()
    x = (l1 * l1 - l2 * l2 + L * L) / (2 * L)
    h = math.sqrt(max(l1 * l1 - x * x, 0))
    p = pole - dn * pole.dot(dn)
    if p.length < 1e-6:
        p = Vector((0, -1, 0))
    p.normalize()
    return a + dn * x + p * h


def blen(arm, n):
    return arm.data.bones[n].length


def leg_ik(arm, s, ankle, pole, toe_dir, side):
    hip = head_pos(arm, 'thigh.' + s)
    l1, l2 = blen(arm, 'thigh.' + s), blen(arm, 'shin.' + s)
    knee = ik2(hip, ankle, l1, l2, pole)
    aim(arm, 'thigh.' + s, knee - hip, side)
    aim(arm, 'shin.' + s, ankle - head_pos(arm, 'shin.' + s), side)
    aim(arm, 'foot.' + s, toe_dir, side)
    aim(arm, 'toe.' + s, Vector((toe_dir.x, toe_dir.y, 0)).normalized() if Vector((toe_dir.x, toe_dir.y)).length > 1e-3 else toe_dir, side)


def arm_ik(arm, s, wrist, pole, hand_dir, hand_side):
    sh = head_pos(arm, 'upperarm.' + s)
    l1, l2 = blen(arm, 'upperarm.' + s), blen(arm, 'forearm.' + s)
    el = ik2(sh, wrist, l1, l2, pole)
    aim(arm, 'upperarm.' + s, el - sh, Vector((0, 0, 1)))
    aim(arm, 'forearm.' + s, wrist - head_pos(arm, 'forearm.' + s), Vector((0, 0, 1)))
    aim(arm, 'hand.' + s, hand_dir, hand_side)


def key_all(arm, frame, bones=None):
    for pb in arm.pose.bones:
        if bones and pb.name not in bones:
            continue
        pb.keyframe_insert('rotation_quaternion', frame=frame)
        if pb.name in ('root', 'hips'):
            pb.keyframe_insert('location', frame=frame)


def new_action(arm, name):
    if arm.animation_data is None:
        arm.animation_data_create()
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data.action = act
    return act


def bake_clip(arm, name, frames, fn, fps=30):
    """Crée l'action `name` : fn(arm, t) pose le squelette au temps t (0..1)."""
    act = new_action(arm, name)
    for f in range(frames + 1):
        reset_pose(arm)
        fn(arm, f / frames)
        upd()
        key_all(arm, f + 1)
    # interpolation linéaire (échantillonnage dense)
    for fc in act.fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = 'LINEAR'
    tr = arm.animation_data.nla_tracks.new()
    tr.name = name
    tr.strips.new(name, 1, act)
    tr.mute = True
    arm.animation_data.action = None
    return act


def set_hips(arm, loc=(0, 0, 0), rx=0, ry=0, rz=0):
    """Bassin : déplacement (repère armature) et rotation."""
    pb = arm.pose.bones['hips']
    rot_rest(arm, 'hips', eul(rx, ry, rz))
    M = arm.data.bones['hips'].matrix_local.to_3x3()
    pb.location = M.inverted() @ Vector(loc)
    upd()
