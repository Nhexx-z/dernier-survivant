"""Corps humain paramétrique (volumes unis par remaillage voxel) : tête, cou, torse, bras, jambes, mains.
Unités : mètres, Z vers le haut, le personnage regarde vers -Y (sa gauche est en +X). Pose en A (bras à 40°)."""
import math
from mathutils import Vector
import blib as B

ARM_DROP = math.radians(42)


def skeleton(p):
    """Positions des articulations selon les paramètres p (taille, carrure…)."""
    s = p.get('scale', 1.0)
    sw = p.get('shoulders', 1.0)
    hw = p.get('hips', 1.0)
    J = {}
    J['root'] = Vector((0, 0, 0))
    J['hips'] = Vector((0, 0.0, 0.96))
    J['spine'] = Vector((0, 0.0, 1.06))
    J['chest'] = Vector((0, 0.0, 1.24))
    J['neck'] = Vector((0, 0.012, 1.48))
    J['head'] = Vector((0, 0.0, 1.585))
    J['head_end'] = Vector((0, 0.0, 1.78))
    for side, sx in (('L', 1), ('R', -1)):
        J['shoulder.' + side] = Vector((0.035 * sx, 0.005, 1.435))
        S = Vector((0.185 * sw * sx, 0.012, 1.425))
        d = Vector((math.cos(ARM_DROP) * sx, 0.0, -math.sin(ARM_DROP)))
        J['upperarm.' + side] = S
        J['forearm.' + side] = S + d * 0.29
        J['hand.' + side] = S + d * (0.29 + 0.255)
        J['hand_end.' + side] = S + d * (0.29 + 0.255 + 0.17)
        J['thigh.' + side] = Vector((0.092 * hw * sx, 0.0, 0.93))
        J['shin.' + side] = Vector((0.098 * hw * sx, -0.012, 0.51))
        J['foot.' + side] = Vector((0.104 * hw * sx, 0.018, 0.085))
        J['toe.' + side] = Vector((0.106 * hw * sx, -0.105, 0.025))
        J['toe_end.' + side] = Vector((0.106 * hw * sx, -0.165, 0.02))
    for k in J:
        J[k] = J[k] * s
    return J


def head_parts(p, J):
    """Volumes de la tête (crâne, mâchoire, pommettes, arcades, nez, oreilles, cou)."""
    s0 = p.get('scale', 1.0)
    s = s0 * p.get('headk', 1.0)  # tête légèrement agrandie (style)
    jaw = p.get('jaw', 1.0)
    c = J['head'] + Vector((0, -0.005, 0.085 * s))
    V = lambda x, y, z: c + Vector((x * s, y * s, z * s))
    P = []
    # crâne (plus large à l'arrière), front, visage
    P.append(B.prim('sphere', 'cr', size=(0.078 * s, 0.094 * s, 0.104 * s), loc=V(0, 0.012, 0.016)))
    P.append(B.prim('sphere', 'fh', size=(0.066 * s, 0.07 * s, 0.07 * s), loc=V(0, -0.018, 0.03)))
    P.append(B.prim('sphere', 'face', size=(0.058 * s * jaw, 0.07 * s, 0.075 * s), loc=V(0, -0.02, -0.035)))
    P.append(B.prim('sphere', 'jw', size=(0.056 * s * jaw, 0.06 * s, 0.045 * s), loc=V(0, -0.022, -0.07)))
    P.append(B.prim('sphere', 'ch', size=(0.019 * s * jaw, 0.016 * s, 0.016 * s), loc=V(0, -0.061, -0.096)))
    for sx in (-1, 1):
        P.append(B.prim('sphere', 'jang', size=(0.022 * s * jaw, 0.03 * s, 0.03 * s), loc=V(0.05 * sx * jaw, 0.0, -0.062)))
        P.append(B.prim('sphere', 'ck', size=(0.017 * s, 0.015 * s, 0.012 * s), loc=V(0.038 * sx, -0.05, -0.012)))
        P.append(B.prim('sphere', 'ear', size=(0.01 * s, 0.024 * s, 0.031 * s), loc=V(0.076 * sx, 0.01, -0.01), rot=(0.25, 0, 0.15 * sx)))
        P.append(B.prim('sphere', 'brow', size=(0.021 * s, 0.01 * s, 0.008 * s), loc=V(0.028 * sx, -0.073, 0.024), rot=(0, 0.2 * sx, -0.05 * sx)))
    nose = p.get('nose', 1.0)
    P.append(B.capsule('nose', V(0, -0.081, 0.012), V(0, -0.098 * nose, -0.026), 0.007 * s, 0.011 * s * nose))
    for sx in (-1, 1):
        P.append(B.prim('sphere', 'nw', size=(0.009 * s, 0.009 * s, 0.007 * s), loc=V(0.011 * sx, -0.088, -0.03)))
    P.append(B.capsule('lip', V(-0.017, -0.083, -0.052), V(0.017, -0.083, -0.052), 0.0055 * s))
    P.append(B.capsule('lip2', V(-0.015, -0.079, -0.063), V(0.015, -0.079, -0.063), 0.0062 * s))
    P.append(B.capsule('neck', J['neck'] + Vector((0, 0.0, -0.04 * s0)), V(0, 0.03, -0.06), 0.052 * s0 * p.get('neckw', 1.0), 0.046 * s0))
    return P, c


def sculpt_face(o, c, s):
    """Creuse les orbites, marque la bouche et les tempes."""
    eyes = [c + Vector((0.031 * s * sx, -0.07 * s, 0.006 * s)) for sx in (-1, 1)]

    def f(v):
        for e in eyes:
            d = (v - e)
            dd = math.sqrt((d.x / 0.024 / s) ** 2 + (d.y / 0.03 / s) ** 2 + (d.z / 0.018 / s) ** 2)
            if dd < 1.0:
                k = (1 - dd * dd) ** 2
                v.y += 0.006 * s * k
        # sillon de la bouche
        m = c + Vector((0, -0.086 * s, -0.0575 * s))
        d = v - m
        dd = math.sqrt((d.x / 0.024 / s) ** 2 + (d.y / 0.02 / s) ** 2 + (d.z / 0.0035 / s) ** 2)
        if dd < 1:
            v.y += 0.004 * s * (1 - dd * dd)
        # tempes légèrement creusées
        for sx in (-1, 1):
            t = c + Vector((0.07 * s * sx, -0.045 * s, 0.03 * s))
            d = v - t
            dd = d.length / (0.03 * s)
            if dd < 1:
                v.x -= 0.004 * s * sx * (1 - dd * dd)
        return v
    B.deform(o, f)
    return eyes


def body_parts(p, J, inflate=0.0, legs=True, arms=True, torso=True, hands=True, lower=None, upper=None, thighs=True, shins=True):
    """Volumes du corps (éventuellement gonflés pour faire des vêtements)."""
    s = p.get('scale', 1.0)
    bw = p.get('belly', 1.0)
    cw = p.get('chestw', 1.0)
    fem = p.get('female', 0.0)
    i = inflate
    P = []
    if torso:
        secs = [
            (0.84, 0, 0.012, 0.135, 0.10),
            (0.92, 0, 0.012, 0.162 + fem * 0.02, 0.112),
            (1.00, 0, 0.004, 0.157 + fem * 0.01, 0.104 * bw),
            (1.07, 0, -0.008 * bw, (0.146 - fem * 0.02) * max(1, bw * 0.95), 0.098 * bw),
            (1.15, 0, -0.012 * bw, 0.152 * max(1, bw * 0.92), 0.104 * bw),
            (1.24, 0, -0.016, 0.168 * cw, 0.112),
            (1.32, 0, -0.012, 0.18 * cw, 0.114),
            (1.40, 0, 0.0, 0.176 * cw, 0.102),
            (1.455, 0, 0.012, 0.125 * cw, 0.074),
            (1.50, 0, 0.016, 0.062, 0.058),
        ]
        secs = [(z * s, x, y * s, (rx + i) * s * p.get('shoulders', 1.0) ** (1 if z > 1.2 else 0), (ry + i) * s) for (z, x, y, rx, ry) in secs]
        if lower is not None:
            secs = [q for q in secs if q[0] <= lower * s + 0.0001]
        if upper is not None:
            secs = [q for q in secs if q[0] >= upper * s - 0.0001]
        if len(secs) >= 2:
            P.append(B.loft('torso', secs, seg=28))
        if fem > 0 and (upper is None or upper < 1.2) and (lower is None or lower > 1.3):
            for sx in (-1, 1):
                P.append(B.prim('sphere', 'br', size=(0.062 * s, 0.055 * s, 0.058 * s), loc=(0.07 * s * sx, -0.085 * s, 1.27 * s)))
        if (upper is None or upper <= 0.95):
            for sx in (-1, 1):
                P.append(B.prim('sphere', 'glute', size=((0.078 + i) * s, (0.072 + i) * s, (0.085 + i) * s), loc=(0.068 * s * sx, 0.055 * s, 0.9 * s)))
    if arms:
        for side, sx in (('L', 1), ('R', -1)):
            S, E, W, Hd = J['upperarm.' + side], J['forearm.' + side], J['hand.' + side], J['hand_end.' + side]
            if upper is None or upper < 1.4:
                P.append(B.capsule('trap', Vector((0.06 * s * sx, 0.01 * s, 1.445 * s)), S, (0.048 + i * 0.6) * s, (0.054 + i * 0.6) * s))
                P.append(B.prim('sphere', 'delt', size=((0.056 + i * 0.7) * s, (0.055 + i * 0.7) * s, (0.06 + i * 0.7) * s), loc=S + Vector((0.0, 0, 0.0))))
                P.append(B.capsule('uarm', S, E, (0.05 + i) * s * p.get('arms', 1.0), (0.04 + i) * s * p.get('arms', 1.0)))
                P.append(B.capsule('farm', E, W.lerp(E, 0.08), (0.041 + i) * s * p.get('arms', 1.0), (0.029 + i) * s))
    if hands:
        for side, sx in (('L', 1), ('R', -1)):
            W, Hd = J['hand.' + side], J['hand_end.' + side]
            d = (Hd - W).normalized()
            palm_c = W + d * 0.05 * s
            P.append(B.capsule('palm', W + d * 0.012 * s, W + d * 0.08 * s, (0.026 + i) * s, (0.03 + i) * s, sx=1.0, sy=0.55))
            P.append(B.capsule('fing', W + d * 0.08 * s, W + d * 0.16 * s, (0.026 + i) * s, (0.018 + i) * s, sx=1.0, sy=0.5))
            P.append(B.capsule('thumb', W + d * 0.02 * s + Vector((0, -0.022 * s, 0)), W + d * 0.075 * s + Vector((0, -0.05 * s, -0.01 * s)), (0.012 + i) * s, (0.01 + i) * s))
    if legs:
        for side, sx in (('L', 1), ('R', -1)):
            Hp, K, A = J['thigh.' + side], J['shin.' + side], J['foot.' + side]
            lw = p.get('legs', 1.0)
            if thighs:
                P.append(B.capsule('thigh', Hp + Vector((0.008 * sx * s, 0, 0.02 * s)), K, (0.088 + i) * s * lw, (0.056 + i) * s * lw))
                P.append(B.prim('sphere', 'quad', size=((0.07 + i) * s * lw, (0.072 + i) * s * lw, (0.13 + i) * s), loc=Hp.lerp(K, 0.4) + Vector((0, -0.01 * s, 0))))
            if shins:
                P.append(B.capsule('shin', K, A + Vector((0, 0, 0.02 * s)), (0.054 + i) * s * lw, (0.036 + i) * s * lw))
                P.append(B.prim('sphere', 'calf', size=((0.052 + i) * s * lw, (0.058 + i) * s * lw, (0.11 + i) * s), loc=K.lerp(A, 0.3) + Vector((0, 0.022 * s, 0))))
    return P
