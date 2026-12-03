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


def grip_center(arm, side):
    """Centre de la poignée tenue : centre du cercle passant par les articulations du majeur fléchi."""
    R.upd()
    a, b, c = (R.head_pos(arm, 'f_middle%d.%s' % (i, side)) for i in (1, 2, 3))
    ab, ac = b - a, c - a
    n = ab.cross(ac)
    return a + (n.cross(ab) * ac.length_squared + ac.cross(n) * ab.length_squared) / (2 * n.length_squared)


def long_gun(arm, s, rw, fwd, reach, r_pole, l_pole, up=Vector((0, 0, 1)), left_curl=(55, 65, 45)):
    """Arme longue : main droite sur la poignée (pouce en haut), main gauche paume vers le haut sous le garde-main,
    à `reach` le long du canon (le jeu aligne l'arme sur les deux prises)."""
    B = fwd.normalized()
    U = (up - B * up.dot(B)).normalized()
    side = B.cross(U)  # droite de l'arme
    R.arm_ik(arm, 'R', rw, r_pole, B - U * 0.55, None, knuckle=U + B * 0.25)
    grip(arm, left=left_curl)
    g = grip_center(arm, 'R')
    dl = side + U * 0.35
    R.arm_ik(arm, 'L', g + B * (reach * s), l_pole, dl, None, knuckle=B)
    off = grip_center(arm, 'L') - R.head_pos(arm, 'hand.L')
    # prise gauche à `reach` sur le canon, rapprochée si le bras ne peut pas l'atteindre (bras presque tendu au plus)
    sh = R.head_pos(arm, 'upperarm.L')
    lim = 0.97 * (R.blen(arm, 'upperarm.L') + R.blen(arm, 'forearm.L'))
    r = reach * s
    while r > 0.12 * s and (g + B * r - off - sh).length > lim:
        r -= 0.005 * s
    R.arm_ik(arm, 'L', g + B * r - off, l_pole, dl, None, knuckle=B)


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


# Locomotion : le pied d'appui recule à vitesse constante sur toute la phase d'appui, donc la distance parcourue
# par cycle vaut 0,9·S / appui. Le jeu mesure cette distance sur le clip et règle la phase sur la vitesse réelle
# du personnage (client/src/render/survivor.js ; RUN_ST et WALK_ST y reprennent les parts d'appui) : les pieds
# ne glissent pas.
RUN = dict(stride=0.7, stance=0.22, land=0.22)   # 0,9 × 0,7 / 0,22 = 2,86 m par cycle (× échelle du personnage)
WALK = dict(stride=0.5, stance=0.6, land=0.18)  # 0,9 × 0,5 / 0,6 = 0,75 m par cycle
# (la jambe mesure ~0,85 m : foulée, point de contact et hauteur du bassin sont choisis pour que le pied atteigne
# toujours le sol sans tendre complètement la jambe, sinon il décolle et glisse)


def gait_leg(arm, J, s, side, sx, ph, S, stance, lift, land, lift_at=0.6, heel=0.9, knee_pole=0.1):
    """Jambe de locomotion. Appui : l'avant-pied (articulation des orteils) reste posé et recule de 0,9·S ; à partir
    de `lift_at` le talon se lève (pivot sur l'avant-pied, jusqu'à `heel` rad) : la jambe n'est jamais tendue à
    fond et le pied ne glisse pas. Vol : trajectoire d'Hermite de la poussée jusqu'à la pose (`land` = avance de la
    cheville au contact), avec une partie de la vitesse d'appui conservée aux deux bouts (le pied « griffe » le sol)."""
    ph %= 1.0
    base = J['foot.' + side].copy()
    base.x *= 0.82
    L = (J['toe.' + side] - J['foot.' + side]).length
    D = 0.9 * S
    d0 = toe_vec(J, side)

    def stance_ankle(u):
        flat = Vector((base.x, base.y - (land - u * D), base.z))
        ball = flat + d0 * L
        th = heel * ((u - lift_at) / (1 - lift_at)) ** 1.6 if u > lift_at else 0.0
        return ball - toe_vec(J, side, th) * L, th

    if ph < stance:
        a, pitch = stance_ankle(ph / stance)
    else:
        u = (ph - stance) / (1 - stance)
        a0, th0 = stance_ankle(1.0)
        a1 = Vector((base.x, base.y - land, base.z))
        f0, f1 = base.y - a0.y, land  # avance (vers l'avant = -y)
        m = -0.6 * D * (1 - stance) / stance  # vitesse d'appui (en avance par unité de vol), atténuée
        h00, h10, h01, h11 = 2 * u ** 3 - 3 * u ** 2 + 1, u ** 3 - 2 * u ** 2 + u, -2 * u ** 3 + 3 * u ** 2, u ** 3 - u ** 2
        f = h00 * f0 + h10 * m + h01 * f1 + h11 * m
        z = a0.z + (base.z - a0.z) * (u * u * (3 - 2 * u)) + lift * s * math.sin(u * math.pi) ** 0.75 * (1.25 - u * 0.75)
        a = Vector((base.x, base.y - f, z))
        # la pointe se relève en milieu de vol puis le pied se pose à plat
        pitch = th0 * (1 - u) ** 1.6 - 0.32 * math.sin(u * math.pi) ** 2 * u ** 0.5
    R.leg_ik(arm, side, a, Vector((knee_pole * sx, -1, 0.0)), toe_vec(J, side, pitch), Vector((1, 0, 0)))


def surv_run(J, s):
    S = RUN['stride'] * s; st = RUN['stance']

    def f(arm, t):
        # bassin au plus bas en milieu d'appui (genou qui amortit), au plus haut pendant la phase aérienne
        bob = math.cos(TAU * 2 * (t - st / 2 - 0.25))
        R.set_hips(arm, (0, 0, -0.04 * s + 0.02 * s * bob), rx=-10, rz=7 * math.sin(t * TAU), ry=3 * math.cos(t * TAU))
        gait_leg(arm, J, s, 'L', 1, t, S, st, 0.28, RUN['land'] * s)
        gait_leg(arm, J, s, 'R', -1, t + 0.5, S, st, 0.28, RUN['land'] * s)
        spine_pose(arm, lean=7, twist=-6 * math.sin(t * TAU), head=(-4, 0, 0))
        for side, sx in (('L', 1), ('R', -1)):
            sh = R.head_pos(arm, 'upperarm.' + side)
            sw = math.sin(t * TAU + (0 if side == 'R' else math.pi))
            w = sh + Vector((0.12 * sx * s, -0.2 * s * sw - 0.06 * s, -0.34 * s + 0.04 * s * abs(sw)))
            R.arm_ik(arm, side, w, Vector((0.4 * sx, 1, -0.3)), Vector((0, -0.6, -0.4)), Vector((0, 0, 1)))
        grip(arm)
    return f


def surv_walk(J, s):
    S = WALK['stride'] * s; st = WALK['stance']

    def f(arm, t):
        # marche : bassin au plus haut en milieu d'appui (jambe tendue), léger balancement latéral
        bob = math.cos(TAU * 2 * (t - st / 2))
        R.set_hips(arm, (0.012 * s * math.sin(t * TAU + 0.6), 0, -0.02 * s + 0.012 * s * bob), rx=-3, rz=4 * math.sin(t * TAU), ry=2 * math.cos(t * TAU))
        gait_leg(arm, J, s, 'L', 1, t, S, st, 0.12, WALK['land'] * s, heel=0.5)
        gait_leg(arm, J, s, 'R', -1, t + 0.5, S, st, 0.12, WALK['land'] * s, heel=0.5)
        spine_pose(arm, lean=3, twist=-4 * math.sin(t * TAU), head=(-2, 0, 0))
        arms_relaxed(arm, J, s, t)
        grip(arm)
    return f


def aim_pistol(J, s):
    def f(arm, t):
        b = math.sin(t * TAU)
        R.set_hips(arm, (0, 0, -0.02 * s), rx=-2)
        legs_planted(arm, J, s, 0.03)
        spine_pose(arm, lean=5, chest_lean=4 + 0.6 * b, twist=-6, head=(-4, 0, 5))
        # main droite pouce en haut (jointures verticales), le pistolet suit la main ; la gauche enveloppe la droite
        rw = Vector((-0.05 * s, -0.40 * s, 1.30 * s + 0.004 * s * b))
        R.arm_ik(arm, 'R', rw, Vector((-0.7, 0.3, -1)), Vector((0.05, -1, -0.08)), None, knuckle=Vector((0, -0.12, 1)))
        grip(arm, left=(58, 70, 50))
        g = grip_center(arm, 'R')
        R.arm_ik(arm, 'L', g + Vector((0.065 * s, 0.04 * s, -0.012 * s)), Vector((0.8, 0.2, -1)), Vector((-0.55, -0.8, -0.05)), None,
                 knuckle=Vector((0, -0.12, 1)))
    return f


def aim_rifle(J, s):
    def f(arm, t):
        b = math.sin(t * TAU)
        # arme épaulée : buste tourné (épaule gauche en avant) pour que la main gauche tienne la pompe
        # (crosse contre l'épaule droite, regard ramené dans l'axe du canon)
        R.set_hips(arm, (0, 0, -0.03 * s), rx=-3, rz=-14)
        legs_planted(arm, J, s, 0.04)
        spine_pose(arm, lean=6, chest_lean=5 + 0.6 * b, twist=-34, neck=(0, 0, 12), head=(-5, 0, 22))
        rw = Vector((-0.12 * s, -0.19 * s, 1.33 * s + 0.004 * s * b))
        long_gun(arm, s, rw, Vector((0.15, -1, 0.0)), 0.38, Vector((-1, 0.5, -0.7)), Vector((0.4, 0.0, -1)))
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
        # pistolet baissé, canon vers le sol devant les pieds
        R.arm_ik(arm, 'R', sh + Vector((-0.06 * s, -0.08 * s, -0.5 * s)), Vector((-0.3, 1, -0.2)), Vector((0.05, -0.45, -1)), None,
                 knuckle=Vector((0, -1, 0.45)))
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
        # arme en travers du buste, canon vers le haut à gauche
        long_gun(arm, s, Vector((-0.13 * s, -0.13 * s, 1.03 * s)), Vector((0.62, -0.35, 0.62)), 0.32, Vector((-1, 0.6, -0.4)),
                 Vector((0.8, 0.2, -1)))
    return f


SURVIVOR_CLIPS = [
    ('idle', 60, surv_idle), ('run', 30, surv_run), ('walk', 30, surv_walk), ('aim_pistol', 30, aim_pistol), ('aim_rifle', 30, aim_rifle),
    ('dodge', 15, dodge), ('down', 36, down), ('menu_pistol', 120, menu_pistol), ('menu_rifle', 120, menu_rifle),
]


# ---------------------------------------------------------------- zombies

Z_STRIDE = 0.6  # genoux fléchis (bassin abaissé) : la cheville atteint le sol sur toute la foulée


def z_walk(J, s):
    """Démarche traînante : buste penché, bras tendus, une jambe qui traîne. Le pied d'appui recule de S pendant
    l'appui (55 % du cycle), soit S / 0,55 par cycle : le jeu règle la cadence dessus (zombies.js, CYCLE_M)."""
    S = Z_STRIDE * s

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
        R.set_hips(arm, (0.03 * s * math.sin(t * TAU), 0, -0.085 * s + 0.015 * s * bob), rx=-6, rz=8 * math.sin(t * TAU), ry=6 * math.sin(t * TAU))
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
