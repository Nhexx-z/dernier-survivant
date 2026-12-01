"""Animations des survivants et des zombies (poses calculées à chaque image, pieds et mains par cinématique inverse)."""
import math
from mathutils import Vector
import rig as R

TAU = math.pi * 2


def rest_ankle(J, side):
    return J['foot.' + side].copy()


def toe_vec(J, side, pitch=0.0):
    """Direction cheville → orteils ; pitch > 0 abaisse la pointe."""
    d = (J['toe.' + side] - J['foot.' + side]).normalized()
    if pitch:
        c, sn = math.cos(pitch), math.sin(pitch)
        d = Vector((d.x, d.y * c - d.z * sn, d.y * sn + d.z * c))
    return d


def grip(arm, right=(62, 78, 52), left=(42, 55, 38), thumb=(15, 25, 20)):
    """Mains qui tiennent l'arme (doigts fléchis)."""
    R.finger_curl(arm, 'R', right, thumb)
    R.finger_curl(arm, 'L', left, thumb)


def relaxed(arm):
    R.finger_curl(arm, 'R', (18, 25, 15), (8, 10, 8))
    R.finger_curl(arm, 'L', (18, 25, 15), (8, 10, 8))


def legs_planted(arm, J, s, spread=0.0, bend=0.0):
    for side, sx in (('L', 1), ('R', -1)):
        a = rest_ankle(J, side) + Vector((spread * sx * s, 0, 0))
        R.leg_ik(arm, side, a, Vector((0.15 * sx, -1, 0.1)), toe_vec(J, side), Vector((1, 0, 0)))


def spine_pose(arm, lean=0.0, twist=0.0, side=0.0, chest_lean=None, chest_twist=None, neck=(0, 0, 0), head=(0, 0, 0)):
    R.rot_rest(arm, 'spine', R.eul(lean, side * 0.5, twist * 0.5))
    R.rot_rest(arm, 'chest', R.eul(chest_lean if chest_lean is not None else lean * 0.6, side * 0.5, chest_twist if chest_twist is not None else twist * 0.5))
    R.rot_rest(arm, 'neck', R.eul(*neck))
    R.rot_rest(arm, 'head', R.eul(*head))
    R.upd()


def arms_relaxed(arm, J, s, t=0.0, swing=0.0):
    for side, sx in (('L', 1), ('R', -1)):
        sh = R.head_pos(arm, 'upperarm.' + side)
        w = sh + Vector((0.07 * sx * s, -0.02 * s + swing * sx * 0.0, -0.5 * s))
        R.arm_ik(arm, side, w, Vector((0.3 * sx, 1, -0.2)), Vector((0.05 * sx, -0.1, -1)), Vector((0, -1, 0)))


# ---------------------------------------------------------------- survivants

def surv_idle(J, s):
    def f(arm, t):
        b = math.sin(t * TAU)
        R.set_hips(arm, (0.01 * s * math.sin(t * TAU), 0, -0.012 * s + 0.004 * s * b), rz=1.5 * math.sin(t * TAU))
        legs_planted(arm, J, s, 0.02)
        spine_pose(arm, lean=2 + 0.8 * b, neck=(0, 0, 0), head=(-2, 0, 0))
        arms_relaxed(arm, J, s, t)
        grip(arm)
    return f


def surv_run(J, s, stride=0.75):
    S = stride * s

    def leg(side, sx, ph, arm):
        ph %= 1.0
        base = J['foot.' + side].copy()
        stance = 0.36
        if ph < stance:
            u = ph / stance
            f = 0.45 * S - u * 0.9 * S
            z = base.z
            pitch = 0.0 if u < 0.7 else (u - 0.7) / 0.3 * 0.9
        else:
            u = (ph - stance) / (1 - stance)
            f = -0.45 * S + (1 - math.cos(u * math.pi)) * 0.5 * 0.9 * S
            z = base.z + 0.24 * s * math.sin(u * math.pi) ** 0.8 * (1.2 - u * 0.6)
            pitch = 0.9 * (1 - u) - 0.25 * u
        a = Vector((base.x * 0.85, base.y - f, z + (0.03 * s if ph >= stance else 0.0)))
        R.leg_ik(arm, side, a, Vector((0.1 * sx, -1, 0.0)), toe_vec(J, side, pitch), Vector((1, 0, 0)))

    def f(arm, t):
        bob = math.cos(t * TAU * 2)
        R.set_hips(arm, (0, 0, -0.025 * s + 0.022 * s * bob), rx=-7, rz=6 * math.sin(t * TAU), ry=2.5 * math.cos(t * TAU))
        leg('L', 1, t, arm)
        leg('R', -1, t + 0.5, arm)
        spine_pose(arm, lean=6, twist=-5 * math.sin(t * TAU), head=(-3, 0, 0))
        for side, sx in (('L', 1), ('R', -1)):
            sh = R.head_pos(arm, 'upperarm.' + side)
            sw = math.sin(t * TAU + (0 if side == 'R' else math.pi))
            w = sh + Vector((0.12 * sx * s, -0.18 * s * sw - 0.08 * s, -0.36 * s))
            R.arm_ik(arm, side, w, Vector((0.4 * sx, 1, -0.3)), Vector((0, -0.6, -0.4)), Vector((0, 0, 1)))
        grip(arm)
    return f


def aim_pistol(J, s):
    def f(arm, t):
        b = math.sin(t * TAU)
        R.set_hips(arm, (0, 0, -0.02 * s), rx=-2)
        legs_planted(arm, J, s, 0.03)
        spine_pose(arm, lean=5, chest_lean=4 + 0.6 * b, twist=-6, head=(-4, 0, 5))
        rw = Vector((-0.035 * s, -0.43 * s, 1.31 * s + 0.004 * s * b))
        lw = Vector((0.005 * s, -0.38 * s, 1.275 * s + 0.004 * s * b))
        R.arm_ik(arm, 'R', rw, Vector((-0.7, 0.3, -1)), Vector((0.02, -0.55, -0.85)), Vector((-1, 0, 0)))
        R.arm_ik(arm, 'L', lw, Vector((0.8, 0.2, -1)), Vector((-0.45, -0.6, -0.5)), Vector((0, 0, 1)))
        grip(arm)
    return f


def aim_rifle(J, s):
    def f(arm, t):
        b = math.sin(t * TAU)
        R.set_hips(arm, (0, 0, -0.03 * s), rx=-3, rz=-6)
        legs_planted(arm, J, s, 0.04)
        spine_pose(arm, lean=6, chest_lean=5 + 0.6 * b, twist=-10, head=(-5, 0, 8))
        rw = Vector((-0.12 * s, -0.23 * s, 1.17 * s + 0.004 * s * b))
        lw = Vector((-0.05 * s, -0.55 * s, 1.215 * s + 0.004 * s * b))
        R.arm_ik(arm, 'R', rw, Vector((-1, 0.5, -0.7)), Vector((0.05, -0.5, -0.85)), Vector((-1, 0, 0)))
        R.arm_ik(arm, 'L', lw, Vector((0.4, 0.0, -1)), Vector((-0.3, -0.7, -0.3)), Vector((0, 0, 1)))
        grip(arm, left=(55, 65, 45))
    return f


def dodge(J, s):
    def f(arm, t):
        e = t * t * (3 - 2 * t)
        ang = 360 * e
        tuck = math.sin(t * math.pi)
        R.set_hips(arm, (0, 0, -0.45 * s * tuck), rx=ang)
        for side, sx in (('L', 1), ('R', -1)):
            R.rot_rest(arm, 'thigh.' + side, R.eul(-120 * tuck - 5, 0, 0))
            R.rot_rest(arm, 'shin.' + side, R.eul(130 * tuck, 0, 0))
            R.rot_rest(arm, 'upperarm.' + side, R.eul(-70 * tuck, 0, 30 * sx * tuck))
            R.rot_rest(arm, 'forearm.' + side, R.eul(-90 * tuck, 0, 0))
        spine_pose(arm, lean=35 * tuck, head=(30 * tuck, 0, 0))
        grip(arm, left=(70, 85, 60))
    return f


def down(J, s):
    def f(arm, t):
        b = math.sin(t * TAU)
        R.set_hips(arm, (0, 0.25 * s, -0.84 * s), rx=-88, rz=4 * b)
        for side, sx in (('L', 1), ('R', -1)):
            R.rot_rest(arm, 'thigh.' + side, R.eul(-25 - (10 * b if side == 'L' else 0), 0, 6 * sx))
            R.rot_rest(arm, 'shin.' + side, R.eul(40 + (15 * b if side == 'L' else 0), 0, 0))
        spine_pose(arm, lean=8 + 3 * b, head=(20 + 4 * b, 0, 10))
        R.rot_rest(arm, 'upperarm.R', R.eul(-120 - 10 * b, 0, -20))
        R.rot_rest(arm, 'forearm.R', R.eul(-20, 0, 0))
        R.rot_rest(arm, 'upperarm.L', R.eul(-10, 0, 25))
        R.rot_rest(arm, 'forearm.L', R.eul(-30, 0, 0))
        relaxed(arm)
    return f


def menu_pistol(J, s):
    def f(arm, t):
        b = math.sin(t * TAU * 2)
        w = math.sin(t * TAU)
        R.set_hips(arm, (0.025 * s * (0.6 + 0.4 * w), 0, -0.012 * s), rz=-3 * (0.6 + 0.4 * w), ry=-2)
        for side, sx in (('L', 1), ('R', -1)):
            a = rest_ankle(J, side) + Vector((0.03 * sx * s, (-0.04 if side == 'L' else 0.03) * s, 0))
            R.leg_ik(arm, side, a, Vector((0.25 * sx, -1, 0.1)), toe_vec(J, side) + Vector((0.25 * sx, 0, 0)), Vector((1, 0, 0)))
        look = math.sin(t * TAU) * 18
        spine_pose(arm, lean=2 + 0.8 * b, side=2, twist=4, neck=(0, 0, look * 0.4), head=(-3 + 2 * math.sin(t * TAU * 3), 0, look * 0.6))
        sh = R.head_pos(arm, 'upperarm.R')
        R.arm_ik(arm, 'R', sh + Vector((-0.06 * s, -0.08 * s, -0.5 * s)), Vector((-0.3, 1, -0.2)), Vector((0.0, -0.35, -1)), Vector((-1, 0, 0)))
        sh = R.head_pos(arm, 'upperarm.L')
        R.arm_ik(arm, 'L', sh + Vector((0.07 * s, 0.0, -0.51 * s)), Vector((0.3, 1, -0.2)), Vector((0.05, -0.1, -1)), Vector((0, -1, 0)))
        grip(arm, left=(20, 28, 18))
    return f


def menu_rifle(J, s):
    def f(arm, t):
        b = math.sin(t * TAU * 2)
        w = math.sin(t * TAU)
        R.set_hips(arm, (0.02 * s * (0.6 + 0.4 * w), 0, -0.015 * s), rz=-3, ry=-4)
        for side, sx in (('L', 1), ('R', -1)):
            a = rest_ankle(J, side) + Vector((0.04 * sx * s, (-0.05 if side == 'L' else 0.04) * s, 0))
            R.leg_ik(arm, side, a, Vector((0.25 * sx, -1, 0.1)), toe_vec(J, side) + Vector((0.3 * sx, 0, 0)), Vector((1, 0, 0)))
        look = math.sin(t * TAU) * 14
        spine_pose(arm, lean=3 + 0.8 * b, twist=8, neck=(0, 0, look * 0.4), head=(-4, 0, look * 0.6 - 6))
        R.arm_ik(arm, 'R', Vector((-0.13 * s, -0.13 * s, 1.03 * s)), Vector((-1, 0.6, -0.4)), Vector((0.1, -0.4, -0.9)), Vector((-1, 0, 0)))
        R.arm_ik(arm, 'L', Vector((0.1 * s, -0.24 * s, 1.24 * s)), Vector((0.8, 0.2, -1)), Vector((-0.5, -0.5, 0.2)), Vector((0, 0, 1)))
        grip(arm, left=(55, 65, 45))
    return f


SURVIVOR_CLIPS = [
    ('idle', 60, surv_idle), ('run', 20, surv_run), ('aim_pistol', 30, aim_pistol), ('aim_rifle', 30, aim_rifle),
    ('dodge', 15, dodge), ('down', 36, down), ('menu_pistol', 120, menu_pistol), ('menu_rifle', 120, menu_rifle),
]


# ---------------------------------------------------------------- zombies

def z_walk(J, s):
    """Démarche traînante : buste penché, bras tendus, une jambe qui traîne."""
    S = 0.5 * s

    def leg(side, sx, ph, arm, drag):
        ph %= 1.0
        base = J['foot.' + side].copy()
        stance = 0.55
        if ph < stance:
            u = ph / stance
            f = 0.5 * S - u * S
            z = base.z
            pitch = 0.0
        else:
            u = (ph - stance) / (1 - stance)
            f = -0.5 * S + (1 - math.cos(u * math.pi)) * 0.5 * S
            z = base.z + (0.03 if drag else 0.11) * s * math.sin(u * math.pi)
            pitch = (0.6 if drag else 0.2) * math.sin(u * math.pi)
        a = Vector((base.x * 1.15, base.y - f, z))
        R.leg_ik(arm, side, a, Vector((0.25 * sx, -1, 0.0)), toe_vec(J, side, pitch) + Vector((0.2 * sx, 0, 0)), Vector((1, 0, 0)))

    def f(arm, t):
        bob = math.cos(t * TAU * 2)
        R.set_hips(arm, (0.03 * s * math.sin(t * TAU), 0, -0.05 * s + 0.02 * s * bob), rx=-6, rz=8 * math.sin(t * TAU), ry=6 * math.sin(t * TAU))
        leg('L', 1, t, arm, False)
        leg('R', -1, t + 0.5, arm, True)
        spine_pose(arm, lean=18, side=6 * math.sin(t * TAU), twist=-10 * math.sin(t * TAU), chest_lean=12,
                   neck=(8, 0, 10 * math.sin(t * TAU * 0.5)), head=(-15 + 6 * bob, 0, 18 + 6 * math.sin(t * TAU)))
        for side, sx in (('L', 1), ('R', -1)):
            ph = t * TAU + (0 if side == 'L' else 2.1)
            sh = R.head_pos(arm, 'upperarm.' + side)
            w = sh + Vector((0.06 * sx * s + 0.03 * s * math.sin(ph), -0.5 * s - 0.06 * s * math.sin(ph), -0.12 * s + 0.07 * s * math.cos(ph) - (0.12 * s if side == 'R' else 0)))
            R.arm_ik(arm, side, w, Vector((0.6 * sx, 0.3, -1)), Vector((0.05 * sx, -0.8, -0.5)), Vector((0, 0, 1)))
        R.finger_curl(arm, 'R', (30, 45, 40), (10, 10, 10)); R.finger_curl(arm, 'L', (30, 45, 40), (10, 10, 10))
    return f


def z_crawl(J, s):
    """Rampe au sol en se tirant avec les bras."""
    def f(arm, t):
        ph = t * TAU
        R.set_hips(arm, (0.03 * s * math.sin(ph), 0.35 * s, -0.7 * s + 0.02 * s * math.sin(ph * 2)), rx=78, rz=8 * math.sin(ph))
        for side, sx in (('L', 1), ('R', -1)):
            k = math.sin(ph + (0 if side == 'L' else math.pi))
            R.rot_rest(arm, 'thigh.' + side, R.eul(-15 + 12 * k, 0, 10 * sx))
            R.rot_rest(arm, 'shin.' + side, R.eul(30 - 20 * k, 0, 0))
        spine_pose(arm, lean=-12, side=8 * math.sin(ph), neck=(-30, 0, 0), head=(-25, 0, 12 * math.sin(ph)))
        for side, sx in (('L', 1), ('R', -1)):
            k = math.sin(ph + (0 if side == 'L' else math.pi))
            sh = R.head_pos(arm, 'upperarm.' + side)
            w = Vector((sh.x + 0.12 * sx * s, sh.y - 0.25 * s - 0.2 * s * k, 0.06 * s + max(0, math.cos(ph + (0 if side == 'L' else math.pi))) * 0.1 * s))
            R.arm_ik(arm, side, w, Vector((0.8 * sx, 0.5, 0.6)), Vector((0, -1, -0.2)), Vector((0, 0, 1)))
        R.finger_curl(arm, 'R', (40, 50, 40), (10, 10, 10)); R.finger_curl(arm, 'L', (40, 50, 40), (10, 10, 10))
    return f


def z_attack(J, s):
    """Fente en avant et coups de griffes."""
    def f(arm, t):
        k = math.sin(t * math.pi)
        R.set_hips(arm, (0, -0.08 * s * k, -0.06 * s * k), rx=-6 - 10 * k)
        legs_planted(arm, J, s, 0.05)
        spine_pose(arm, lean=20 + 15 * k, chest_lean=10 + 10 * k, head=(-20, 0, 10))
        for side, sx in (('L', 1), ('R', -1)):
            ph = t * TAU * 2 + (0 if side == 'L' else math.pi)
            sh = R.head_pos(arm, 'upperarm.' + side)
            w = sh + Vector((0.05 * sx * s - 0.12 * sx * s * math.sin(ph), -0.45 * s - 0.1 * s * k, 0.05 * s + 0.18 * s * math.cos(ph)))
            R.arm_ik(arm, side, w, Vector((0.7 * sx, 0.2, -0.6)), Vector((-0.2 * sx, -0.9, -0.4)), Vector((0, 0, 1)))
        R.finger_curl(arm, 'R', (35, 50, 45), (10, 10, 10)); R.finger_curl(arm, 'L', (35, 50, 45), (10, 10, 10))
    return f


def z_death(J, s):
    """Titube, les genoux lâchent, tombe sur le dos."""
    def f(arm, t):
        u = min(1.0, t / 0.75)
        e = u * u * (3 - 2 * u)
        bounce = math.sin(min(1, max(0, (t - 0.75) / 0.25)) * math.pi) * 0.03 * s
        R.set_hips(arm, (0, 0.55 * s * e, -0.82 * s * e + bounce), rx=-80 * e)
        for side, sx in (('L', 1), ('R', -1)):
            R.rot_rest(arm, 'thigh.' + side, R.eul(-35 * math.sin(e * math.pi) - 10 * e, 0, 8 * sx * e))
            R.rot_rest(arm, 'shin.' + side, R.eul(70 * math.sin(e * math.pi) + 15 * e, 0, 0))
            R.rot_rest(arm, 'upperarm.' + side, R.eul(-60 * (1 - e) - 10, 0, (20 + 50 * e) * sx))
            R.rot_rest(arm, 'forearm.' + side, R.eul(-40 * (1 - e) - 20, 0, 0))
        spine_pose(arm, lean=20 * (1 - e) - 5 * e, head=(-10 * (1 - e) + 25 * e, 0, 30 * e))
        R.finger_curl(arm, 'R', (25, 30, 20), (10, 10, 10)); R.finger_curl(arm, 'L', (25, 30, 20), (10, 10, 10))
    return f


ZOMBIE_CLIPS = [('walk', 36, z_walk), ('crawl', 30, z_crawl), ('attack', 24, z_attack), ('death', 36, z_death)]
