"""Anatomie sculptée par SDF : corps (muscles, articulations), tête (crâne, visage, paupières, nez, lèvres,
oreilles) et mains à cinq doigts. Les repères des articulations viennent de human.skeleton()."""
import math
import numpy as np
import sdf as S


def SDF_ell(c, r):
    return S.ellipsoid(c, r)
import human as H

A42 = H.ARM_DROP


def V(v):
    return np.array([v.x, v.y, v.z]) if hasattr(v, 'x') else np.asarray(v, float)


# ---------------------------------------------------------------- mains

FINGERS = [  # nom, décalage vers le pouce, recul de l'articulation, longueurs des phalanges, rayon de base
    ('index', 0.031, 0.004, (0.043, 0.025, 0.020), 0.0094),
    ('middle', 0.010, 0.0, (0.047, 0.028, 0.021), 0.0098),
    ('ring', -0.011, 0.004, (0.044, 0.027, 0.020), 0.0092),
    ('pinky', -0.030, 0.012, (0.034, 0.021, 0.018), 0.0080),
]


def hand_frame(J, side):
    """Repère de la main : x = vers les doigts, t = côté du pouce (avant), n = paume."""
    sx = 1 if side == 'L' else -1
    x = np.array([math.cos(A42) * sx, 0.0, -math.sin(A42)])
    n = np.array([-math.sin(A42) * sx, 0.0, -math.cos(A42)])
    t = np.array([0.0, -1.0, 0.0])
    return V(J['hand.' + side]), x, t, n


def finger_joints(p, J, side, curl=(12, 18, 10)):
    """Positions des articulations de chaque doigt (repos légèrement fléchi)."""
    s = p.get('scale', 1.0) * p.get('handk', 1.0)
    W, x, t, n = hand_frame(J, side)
    L = lambda a, b, c: W + (x * a + t * b + n * c) * s
    out = {}
    for name, off, back, lens, r0 in FINGERS:
        base = L(0.094 - back, off, 0.002)
        d = x.copy()
        pts = [base]
        ang = 0.0
        spread = off * 1.2
        for i, ln in enumerate(lens):
            ang += math.radians(curl[i])
            dd = x * math.cos(ang) + n * math.sin(ang) + t * spread * 0.6
            dd /= np.linalg.norm(dd)
            pts.append(pts[-1] + dd * ln * s)
        out[name] = pts
    # pouce : métacarpien puis deux phalanges, vers l'avant et les doigts
    tb = L(0.018, 0.022, 0.008)
    t1 = tb + (x * 0.55 + t * 0.62 + n * 0.45) / np.linalg.norm([0.55, 0.62, 0.45]) * 0.042 * s
    t2 = t1 + (x * 0.8 + t * 0.35 + n * 0.45) / np.linalg.norm([0.8, 0.35, 0.45]) * 0.032 * s
    t3 = t2 + (x * 0.85 + t * 0.1 + n * 0.5) / np.linalg.norm([0.85, 0.1, 0.5]) * 0.026 * s
    out['thumb'] = [tb, t1, t2, t3]
    return out


def hand_sdf(p, J, side):
    s = p.get('scale', 1.0) * p.get('handk', 1.0)
    fem = p.get('female', 0.0)
    W, x, t, n = hand_frame(J, side)
    L = lambda a, b, c: W + (x * a + t * b + n * c) * s
    R = np.stack([x, t, n])
    sh = S.Shape()
    # poignet (s'enfonce dans l'avant-bras), paume, éminences
    sh.add(S.ellipsoid(L(-0.025, 0, 0), np.array([0.05, 0.03, 0.02]) * s, R))
    sh.add(S.box(L(0.048, 0.0, 0.0), np.array([0.047, 0.042 - fem * 0.004, 0.0135]) * s, R, 0.011 * s), 0.012 * s)
    sh.add(S.ellipsoid(L(0.035, 0.021, 0.008), np.array([0.033, 0.019, 0.013]) * s, R), 0.008 * s)  # éminence thénar
    sh.add(S.ellipsoid(L(0.05, -0.03, 0.006), np.array([0.038, 0.012, 0.011]) * s, R), 0.008 * s)  # hypothénar
    fj = finger_joints(p, J, side)
    for name, off, back, lens, r0 in FINGERS:
        pts = fj[name]
        r = r0 * s * (1 - fem * 0.12)
        radii = [r, r * 0.9, r * 0.82, r * 0.72]
        for i in range(3):
            sh.add(S.round_cone(pts[i], pts[i + 1], radii[i], radii[i + 1]), 0.003 * s)
        # jointure (phalange) légèrement plus épaisse
        sh.add(S.sphere(pts[0], r * 1.08), 0.004 * s)
    tp = fj['thumb']
    sh.add(S.round_cone(tp[0], tp[1], 0.015 * s, 0.0115 * s), 0.008 * s)
    sh.add(S.round_cone(tp[1], tp[2], 0.0115 * s, 0.0102 * s), 0.003 * s)
    sh.add(S.round_cone(tp[2], tp[3], 0.0102 * s, 0.0088 * s), 0.003 * s)
    lo = np.minimum.reduce([L(-0.07, -0.08, -0.06), L(0.2, 0.08, 0.08), L(-0.07, 0.08, 0.08), L(0.2, -0.08, -0.06)]) - 0.02
    hi = np.maximum.reduce([L(-0.07, -0.08, -0.06), L(0.2, 0.08, 0.08), L(-0.07, 0.08, 0.08), L(0.2, -0.08, -0.06)]) + 0.02
    return sh, lo, hi


# ---------------------------------------------------------------- corps

def body_sdf(p, J, hands_cut=True):
    s = p.get('scale', 1.0)
    hw = p.get('hips', 1.0); bw = p.get('belly', 1.0); cw = p.get('chestw', 1.0); swk = p.get('shoulders', 1.0)
    aw = p.get('arms', 1.0); lw = p.get('legs', 1.0); fem = p.get('female', 0.0); mus = p.get('muscle', 1.0)
    P = lambda x, y, z: np.array([x, y, z]) * s
    sh = S.Shape()
    # bassin, fessiers, ventre, cage thoracique
    sh.add(S.ellipsoid(P(0, 0.012, 0.955), np.array([0.158 * hw + fem * 0.018, 0.106, 0.118]) * s))
    for sx in (-1, 1):
        sh.add(S.ellipsoid(P(0.068 * sx, 0.062 + fem * 0.006, 0.915), np.array([0.078 + fem * 0.006, 0.063 + fem * 0.006, 0.088]) * s, S.rot(0.15, 0, 0)), 0.035 * s)
    sh.add(S.ellipsoid(P(0, -0.006 * bw, 1.1), np.array([0.142 * max(1, bw * 0.97) - fem * 0.026, 0.098 * bw, 0.14]) * s), 0.06 * s)
    if bw > 1.05:
        sh.add(S.ellipsoid(P(0, -0.04 * bw, 1.06), np.array([0.13 * bw, 0.09 * bw, 0.13]) * s), 0.06 * s)
    if fem > 0.5:
        sh.add(S.ellipsoid(P(0, 0.004, 1.3), np.array([0.145 * cw, 0.105, 0.172]) * s), 0.06 * s)
    else:
        # cage thoracique d'homme : plus large en haut, face avant plate (forme en V)
        sh.add(S.box(P(0, 0.006, 1.315), np.array([0.158 * cw, 0.1, 0.13]) * s, None, 0.085 * s), 0.07 * s)
        sh.add(S.ellipsoid(P(0, 0.004, 1.24), np.array([0.15 * cw, 0.104, 0.11]) * s), 0.05 * s)
    sh.add(S.ellipsoid(P(0, 0.048, 1.37), np.array([0.135 * cw * swk, 0.058, 0.1]) * s), 0.05 * s)  # omoplates
    if fem > 0.5:
        for sx in (-1, 1):
            sh.add(S.ellipsoid(P(0.068 * sx, -0.084, 1.29), np.array([0.062, 0.055, 0.058]) * s, S.rot(0.25, 0, 0.12 * sx)), 0.03 * s)
    else:
        for sx in (-1, 1):
            sh.add(S.ellipsoid(P(0.066 * sx, -0.08, 1.345), np.array([0.08 * mus, 0.022 * mus, 0.05]) * s, S.rot(0.05, 0, 0.1 * sx)), 0.04 * s)
    # trapèzes, clavicules, cou
    for sx in (-1, 1):
        Sj = V(J['upperarm.' + ('L' if sx > 0 else 'R')])
        sh.add(S.round_cone(P(0.035 * sx, 0.02, 1.48), Sj + np.array([-0.025 * sx, 0.0, 0.022]) * s, (0.046 - fem * 0.008) * s, (0.04 - fem * 0.006) * s), 0.04 * s)
        sh.add(S.capsule(P(0.02 * sx, -0.058, 1.448), P(0.15 * sx * swk, -0.022, 1.455), 0.012 * s), 0.02 * s)
    nin = p.get('neckin', 1.0)  # < 1 : cou du corps aminci (la tête porte son propre cou)
    sh.add(S.round_cone(P(0, 0.012, 1.43), P(0, 0.018, 1.565), 0.058 * s * p.get('neckw', 1.0) * nin, 0.05 * s * p.get('neckw', 1.0) * nin), 0.03 * s)
    # bras
    for side, sx in (('L', 1), ('R', -1)):
        Sj, Ej, Wj = V(J['upperarm.' + side]), V(J['forearm.' + side]), V(J['hand.' + side])
        d = (Ej - Sj) / np.linalg.norm(Ej - Sj)
        Rf = S.frame(d, (0, -1, 0))
        sh.add(S.ellipsoid(Sj + np.array([0.006 * sx, 0, 0.008]) * s, np.array([0.075, 0.062, 0.06]) * s * aw * mus * (1 - fem * 0.12), S.frame(d, (0, 0, 1))), 0.035 * s)  # deltoïde
        sh.add(S.round_cone(Sj, Ej, 0.048 * s * aw * (1 - fem * 0.1), 0.036 * s * aw), 0.03 * s)
        sh.add(S.ellipsoid(Sj + (Ej - Sj) * 0.55 + np.array([0, -0.018, 0]) * s, np.array([0.075, 0.032 * mus, 0.03 * mus]) * s * aw, Rf), 0.02 * s)  # biceps
        sh.add(S.ellipsoid(Sj + (Ej - Sj) * 0.42 + np.array([0, 0.02, 0]) * s, np.array([0.085, 0.03 * mus, 0.032 * mus]) * s * aw, Rf), 0.02 * s)  # triceps
        sh.add(S.round_cone(Ej, Wj - d * 0.01 * s, 0.038 * s * aw, 0.024 * s), 0.02 * s)
        sh.add(S.ellipsoid(Ej + (Wj - Ej) * 0.25, np.array([0.075, 0.034, 0.03]) * s * aw * mus, Rf), 0.02 * s)  # avant-bras
    # jambes
    for side, sx in (('L', 1), ('R', -1)):
        Hj, Kj, Aj, Tj = V(J['thigh.' + side]), V(J['shin.' + side]), V(J['foot.' + side]), V(J['toe.' + side])
        d = (Kj - Hj) / np.linalg.norm(Kj - Hj)
        Rf = S.frame(d, (0, -1, 0))
        sh.add(S.round_cone(Hj + np.array([0.01 * sx, 0, 0.03]) * s, Kj, 0.092 * s * lw, 0.056 * s * lw), 0.04 * s)
        sh.add(S.ellipsoid(Hj + (Kj - Hj) * 0.45 + np.array([0.008 * sx, -0.022, 0]) * s, np.array([0.17, 0.062 * mus, 0.06 * mus]) * s * lw, Rf), 0.03 * s)  # quadriceps
        sh.add(S.ellipsoid(Hj + (Kj - Hj) * 0.3 + np.array([-0.03 * sx, 0.005, 0]) * s, np.array([0.13, 0.05, 0.045]) * s * lw, Rf), 0.03 * s)  # adducteurs
        sh.add(S.ellipsoid(Kj + np.array([0, -0.03, 0.008]) * s, np.array([0.026, 0.016, 0.03]) * s), 0.015 * s)  # rotule
        ds = (Aj - Kj) / np.linalg.norm(Aj - Kj)
        sh.add(S.round_cone(Kj, Aj + np.array([0, 0, 0.012]) * s, 0.05 * s * lw, 0.031 * s), 0.02 * s)
        sh.add(S.ellipsoid(Kj + (Aj - Kj) * 0.3 + np.array([0, 0.024, 0]) * s, np.array([0.12, 0.05, 0.046]) * s * lw * mus, S.frame(ds, (0, 1, 0))), 0.03 * s)  # mollet
        # pied
        sh.add(S.sphere(Aj + np.array([0, 0.03, -0.045]) * s, 0.032 * s), 0.02 * s)  # talon
        sh.add(S.round_cone(Aj + np.array([0, 0.01, -0.02]) * s, Tj + np.array([0, 0, -0.005]) * s, 0.034 * s, 0.028 * s), 0.02 * s)
        sh.add(S.box(Tj + np.array([0, -0.03, -0.012]) * s, np.array([0.036, 0.035, 0.012]) * s, None, 0.011 * s), 0.015 * s)
    lo = np.array([-0.9, -0.3, -0.02]) * s
    hi = np.array([0.9, 0.3, 1.62]) * s
    return sh, lo, hi


# ---------------------------------------------------------------- tête

def head_center(p, J):
    s = p.get('scale', 1.0) * p.get('headk', 1.0)
    return V(J['head']) + np.array([0, -0.005, 0.085]) * s, s


def head_sdf(p, J):
    c, s = head_center(p, J)
    s0 = p.get('scale', 1.0)
    fem = p.get('female', 0.0); jaw = p.get('jaw', 1.0); nose = p.get('nose', 1.0); lips = p.get('lips', 1.0)
    Q = lambda x, y, z: c + np.array([x, y, z]) * s
    sh = S.Shape()
    # crâne et masse du visage
    sh.add(S.ellipsoid(Q(0, 0.014, 0.016), np.array([0.076, 0.096, 0.097]) * s))
    sh.add(S.ellipsoid(Q(0, -0.03, -0.018), np.array([0.061, 0.068, 0.08]) * s), 0.03 * s)
    # mâchoire : branches jusqu'au menton
    for sx in (-1, 1):
        sh.add(S.capsule(Q(0.052 * sx * jaw, 0.002, -0.058), Q(0.015 * sx * jaw, -0.066, -0.09), (0.0155 - fem * 0.0035) * s), 0.025 * s)
        sh.add(S.ellipsoid(Q(0.045 * sx, -0.06, -0.006), np.array([0.022, 0.016, 0.013]) * s), 0.016 * s)  # pommettes
        sh.add(S.ellipsoid(Q(0.038 * sx, -0.052, -0.045), np.array([0.026, 0.024, 0.026]) * s), 0.02 * s)  # joues
        sh.add(S.ellipsoid(Q(0.058 * sx, -0.012, 0.022), np.array([0.018, 0.03, 0.028]) * s), 0.02 * s)  # tempes
    sh.add(S.ellipsoid(Q(0, -0.07, -0.094), np.array([0.021 * jaw - fem * 0.004, 0.016, 0.017]) * s), 0.014 * s)  # menton
    # arcades sourcilières et front
    sh.add(S.capsule(Q(-0.04, -0.075, 0.027), Q(0.04, -0.075, 0.027), (0.0102 - fem * 0.003) * s), 0.026 * s)
    # orbites
    eyes = [Q(0.0305 * sx, -0.071, 0.006) for sx in (-1, 1)]
    for e in eyes:
        sh.sub(S.ellipsoid(e + np.array([0, -0.012, 0.002]) * s, np.array([0.021, 0.016, 0.014]) * s), 0.009 * s)
    # paupières : coque autour du globe, ouverte en amande
    for e in eyes:
        lid = S.Shape().add(S.sphere(e, 0.0142 * s)).sub(S.ellipsoid(e + np.array([0, -0.012, -0.0008]) * s, np.array([0.0122, 0.02, 0.0046 + fem * 0.0007]) * s), 0.0015 * s).sub(S.sphere(e, 0.0124 * s))
        sh.add(lid, 0.003 * s)
    # nez : arête, pointe, ailes, narines
    sh.add(S.round_cone(Q(0, -0.083, 0.016), Q(0, -0.105 * nose, -0.022), 0.0074 * s, 0.0105 * s * nose), 0.008 * s)
    sh.add(S.sphere(Q(0, -0.108 * nose, -0.027), 0.0122 * s * nose), 0.006 * s)
    for sx in (-1, 1):
        sh.add(S.sphere(Q(0.0132 * sx, -0.097, -0.032), 0.0095 * s * nose), 0.006 * s)
    for sx in (-1, 1):
        sh.sub(S.ellipsoid(Q(0.0068 * sx, -0.103 * nose, -0.0382), np.array([0.0036, 0.0058, 0.0026]) * s), 0.002 * s)
    # lèvres et fente de la bouche
    sh.add(S.ellipsoid(Q(0, -0.089, -0.0525), np.array([0.0225, 0.012, 0.0058 * lips + fem * 0.001]) * s), 0.006 * s)
    sh.add(S.ellipsoid(Q(0, -0.086, -0.0625), np.array([0.02, 0.012, 0.0064 * lips + fem * 0.0012]) * s), 0.006 * s)
    sh.sub(S.ellipsoid(Q(0, -0.095, -0.0574), np.array([0.0232, 0.014, 0.001]) * s), 0.0012 * s)
    sh.sub(S.ellipsoid(Q(0, -0.094, -0.044), np.array([0.0035, 0.005, 0.005]) * s), 0.004 * s)  # philtrum
    # --- détails réalistes (discrets) ---
    for e in eyes:
        sh.sub(SDF_ell(e + np.array([0, -0.004, 0.011]) * s, np.array([0.0135, 0.011, 0.0012]) * s), 0.0015 * s)  # pli de paupière
        sh.add(S.ellipsoid(e + np.array([0, -0.006, -0.0128]) * s, np.array([0.011, 0.004, 0.0035]) * s), 0.004 * s)  # paupière inférieure
    for sx in (-1, 1):
        sh.sub(S.capsule(Q(0.019 * sx, -0.093, -0.033), Q(0.027 * sx, -0.084, -0.06), 0.001 * s), 0.003 * s)  # sillon naso-génien
        sh.sub(S.sphere(Q(0.0255 * sx, -0.085, -0.058), 0.0012 * s), 0.0015 * s)  # commissures
        sh.add(S.capsule(Q(0.0026 * sx, -0.0965, -0.042), Q(0.0032 * sx, -0.0955, -0.049), 0.0009 * s), 0.0015 * s)  # crêtes du philtrum
    sh.sub(S.capsule(Q(-0.014, -0.0905, -0.0745), Q(0.014, -0.0905, -0.0745), 0.0014 * s), 0.003 * s)  # sillon mento-labial
    # oreilles : pavillon et conque
    for sx in (-1, 1):
        R = S.rot(0.2, -0.1 * sx, 0.06 * sx)
        ear = S.Shape().add(S.ellipsoid(Q(0.072 * sx, 0.012, -0.012), np.array([0.0075, 0.02, 0.029]) * s, R))
        ear.sub(S.ellipsoid(Q(0.078 * sx, 0.01, -0.015), np.array([0.005, 0.012, 0.017]) * s, R), 0.003 * s)
        ear.add(S.ellipsoid(Q(0.076 * sx, 0.016, -0.002), np.array([0.0055, 0.016, 0.024]) * s, R), 0.002 * s)
        ear.sub(S.ellipsoid(Q(0.079 * sx, 0.014, -0.004), np.array([0.004, 0.011, 0.018]) * s, R), 0.0015 * s)
        sh.add(S.ellipsoid(Q(0.07 * sx, -0.006, -0.02), np.array([0.004, 0.005, 0.006]) * s), 0.003 * s)  # tragus
        sh.add(ear, 0.006 * s)
    # cou, sterno-cléido-mastoïdiens, pomme d'Adam
    sh.add(S.round_cone(V(J['neck']) + np.array([0, 0, -0.045]) * s0, Q(0, 0.03, -0.06), 0.053 * s0 * p.get('neckw', 1.0), 0.047 * s0), 0.03 * s)
    for sx in (-1, 1):
        sh.add(S.capsule(Q(0.05 * sx, 0.02, -0.06), V(J['neck']) + np.array([0.012 * sx, -0.042, -0.02]) * s0, 0.012 * s), 0.02 * s)
    lo = c + np.array([-0.11, -0.14, -0.22]) * s
    hi = c + np.array([0.11, 0.13, 0.13]) * s
    return sh, lo, hi, eyes


def face_regions(v, c, s):
    """Régions de peau (lèvres, barbe naissante, rougeurs) pour un sommet v."""
    d = (v - c) / s
    lips = max(0.0, 1 - math.sqrt((d[0] / 0.024) ** 2 + ((d[2] + 0.06) / 0.0125) ** 2)) * (1 if d[1] < -0.072 else 0)
    st = 0.0
    if d[2] < -0.032 and d[1] < 0.035:
        st = min(1.0, (-0.032 - d[2]) / 0.018)
    if abs(d[0]) < 0.03 and -0.05 < d[2] < -0.036 and d[1] < -0.07:
        st = max(st, 0.85)
    st *= (1 - min(1, lips * 2))
    bl = 0.0
    for sx in (-1, 1):
        q = d - np.array([0.042 * sx, -0.06, -0.018])
        bl = max(bl, 1 - np.linalg.norm(q) / 0.03)
    bl = max(bl, (1 - np.linalg.norm(d - np.array([0, -0.104, -0.027])) / 0.018) * 0.8)
    for sx in (-1, 1):
        bl = max(bl, (1 - np.linalg.norm(d - np.array([0.08 * sx, 0.008, -0.008])) / 0.03) * 0.6)  # oreilles
    return min(1, lips * 1.6), st, max(0, bl)
