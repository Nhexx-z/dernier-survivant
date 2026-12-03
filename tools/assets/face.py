"""Têtes stylisées : crâne rond, joues pleines, petit nez, bouche douce, grands yeux en amande avec paupières,
cils et sourcils sculptés ; cheveux et barbes en volumes sculptés (pas de « casque »). Tout est construit par SDF,
comme le corps (sdf.py). Repère : mètres, Z vers le haut, le personnage regarde vers -Y, sa gauche est en +X."""
import math
import numpy as np
import sdf as S

EYE_R = 0.0166  # rayon du globe oculaire (relatif à la tête)


def V(v):
    return np.array([v.x, v.y, v.z]) if hasattr(v, 'x') else np.asarray(v, float)


def head_center(p, J):
    s = p.get('scale', 1.0) * p.get('headk', 1.0)
    return V(J['head']) + np.array([0, -0.004, 0.078]) * s, s


def cyl_y(cx, cz, r):
    """Cylindre infini d'axe Y (sert à découper l'ouverture des paupières)."""
    def f(P):
        return np.sqrt((P[:, 0] - cx) ** 2 + (P[:, 2] - cz) ** 2) - r
    return f


def almond(e, s, sx, w=0.0158, hu=0.0094, hl=0.006, tilt=0.07, lift=0.0006):
    """Ouverture des paupières : intersection de deux cylindres (arc supérieur plus bombé que l'inférieur),
    légèrement relevée vers l'extérieur. Renvoie (sdf, fonction z(x) du bord supérieur, du bord inférieur)."""
    ru = (w * w + hu * hu) / (2 * hu)
    rl = (w * w + hl * hl) / (2 * hl)
    ex, ez = e[0], e[2] + lift * s
    ca, sa = math.cos(tilt * sx), math.sin(tilt * sx)

    def f(P):
        q = P.copy()
        dx = (q[:, 0] - ex) / s; dz = (q[:, 2] - ez) / s
        # rotation inverse (coin extérieur relevé)
        rx = dx * ca + dz * sa; rz = -dx * sa + dz * ca
        du = np.sqrt(rx ** 2 + (rz - (hu - ru)) ** 2) - ru
        dl = np.sqrt(rx ** 2 + (rz - (rl - hl)) ** 2) - rl
        return np.maximum(du, dl) * s

    def edge(x, upper=True):
        """Point du bord (x relatif, en unités de tête) avant rotation → (dx, dz) tournés."""
        if upper:
            z = (hu - ru) + math.sqrt(max(0.0, ru * ru - x * x))
        else:
            z = (rl - hl) - math.sqrt(max(0.0, rl * rl - x * x))
        return x * ca - z * sa, x * sa + z * ca
    return f, edge


def head_sdf(p, J):
    c, s = head_center(p, J)
    s0 = p.get('scale', 1.0)
    fem = p.get('female', 0.0); jaw = p.get('jaw', 1.0); nose = p.get('nose', 1.0); lips = p.get('lips', 1.0)
    Q = lambda x, y, z: c + np.array([x, y, z]) * s
    sh = S.Shape()
    # crâne rond, masse du visage (front large, bas du visage court)
    sh.add(S.ellipsoid(Q(0, 0.012, 0.012), np.array([0.076, 0.089, 0.079]) * s))
    sh.add(S.ellipsoid(Q(0, -0.026, -0.016), np.array([0.062, 0.062, 0.056]) * s), 0.03 * s)
    # pommettes hautes et joues pleines (pas de bajoues)
    for sx in (-1, 1):
        sh.add(S.ellipsoid(Q(0.046 * sx, -0.044, -0.008), np.array([0.026, 0.024, 0.02]) * s), 0.024 * s)
        sh.add(S.ellipsoid(Q(0.054 * sx, -0.016, 0.016), np.array([0.02, 0.03, 0.028]) * s), 0.02 * s)  # tempes
    # mâchoire arrondie qui rejoint un petit menton
    for sx in (-1, 1):
        sh.add(S.capsule(Q(0.05 * sx * jaw, 0.004, -0.03), Q(0.011 * sx * jaw, -0.06, -0.072), (0.013 - fem * 0.002) * s), 0.025 * s)
    sh.add(S.ellipsoid(Q(0, -0.068, -0.071), np.array([0.0165 * jaw - fem * 0.003, 0.0145, 0.0125]) * s), 0.016 * s)
    # front et arcades très douces
    sh.add(S.capsule(Q(-0.034, -0.074, 0.026), Q(0.034, -0.074, 0.026), (0.0085 - fem * 0.002) * s), 0.03 * s)
    # yeux : grands, orbites peu profondes, paupières en coque ouverte en amande
    eyes = [Q(0.0318 * sx, -0.0672, 0.003) for sx in (-1, 1)]
    for e in eyes:
        # orbite : on dégage l'avant du globe, la paupière est ensuite posée dessus
        sock = S.Shape().add(S.sphere(e, (EYE_R + 0.0026) * s)).inter(lambda P, e=e: (P[:, 1] - (e[1] - 0.002 * s)), 0.002 * s)
        sh.sub(sock, 0.0035 * s)
    openings = []
    for e, sx in zip(eyes, (-1, 1)):
        op, edge = almond(e, s, sx, hu=0.0094 + fem * 0.0006)
        openings.append((op, edge))
        lid = S.Shape().add(S.sphere(e, (EYE_R + 0.0016) * s)).sub(op, 0.0012 * s).sub(S.sphere(e, (EYE_R + 0.0003) * s))
        # on ne garde que l'avant de la coque (la paupière ne fait pas le tour du globe)
        lid.inter(lambda P, e=e: (P[:, 1] - (e[1] + 0.004 * s)), 0.002 * s)
        sh.add(lid, 0.0035 * s)
    # nez court et arrondi, légèrement retroussé
    sh.add(S.round_cone(Q(0, -0.08, 0.0), Q(0, -0.0955 * nose, -0.019), 0.0048 * s, 0.007 * s * nose), 0.01 * s)
    sh.add(S.sphere(Q(0, -0.0948 * nose, -0.0225), 0.0086 * s * nose), 0.006 * s)
    for sx in (-1, 1):
        sh.add(S.sphere(Q(0.0096 * sx, -0.0872, -0.0272), 0.0062 * s * nose), 0.006 * s)
        sh.sub(S.ellipsoid(Q(0.0049 * sx, -0.0905 * nose, -0.0318), np.array([0.0024, 0.0036, 0.0015]) * s), 0.002 * s)
    # bouche : petite, lèvres douces, coins légèrement relevés (sourire discret)
    my = -0.0475
    sh.add(S.ellipsoid(Q(0, -0.0815, my + 0.0032), np.array([0.0166, 0.0085, 0.004 * lips + fem * 0.0008]) * s), 0.005 * s)
    sh.add(S.ellipsoid(Q(0, -0.079, my - 0.0042), np.array([0.0148, 0.0092, 0.0052 * lips + fem * 0.001]) * s), 0.005 * s)
    # fente de la bouche : sillon courbe, posé sur la surface réelle des lèvres (sourire discret aux coins)
    slot = []
    for k in range(9):
        u = (k - 4) / 4.0
        x = 0.0186 * u
        z = my + 0.0026 * abs(u) ** 2.2 - 0.0004 * (1 - abs(u))
        y = surface_y(sh, c[0] + x * s, c[2] + z * s)
        if y is not None:
            slot.append((c[0] + x * s, y, c[2] + z * s, 1 - 0.45 * abs(u) ** 2))
    mouth = S.Shape()
    for depth in (-0.0012, 0.0012, 0.0036):
        pts = [np.array([x, y + depth * s, z]) for (x, y, z, w) in slot]
        mouth.add(S.tube(pts, [0.00085 * s * w for (x, y, z, w) in slot]))
    sh.sub(mouth, 0.0009 * s)
    for sx in (-1, 1):
        sh.sub(S.sphere(np.array(slot[0 if sx < 0 else -1][:3]) + np.array([0.0012 * sx, 0.0006, 0.0004]) * s, 0.0008 * s), 0.0018 * s)  # coins
    sh.sub(S.ellipsoid(Q(0, -0.0905, my + 0.0095), np.array([0.0028, 0.0036, 0.0034]) * s), 0.0028 * s)  # philtrum
    sh.sub(S.capsule(Q(-0.0095, -0.0835, my - 0.0135), Q(0.0095, -0.0835, my - 0.0135), 0.001 * s), 0.0038 * s)  # creux sous la lèvre
    # dessous de la mâchoire bien marqué (angle net entre la mâchoire et le cou)
    sh.sub(S.ellipsoid(Q(0, -0.02, -0.098), np.array([0.05, 0.05, 0.02]) * s), 0.012 * s)
    # oreilles simples
    for sx in (-1, 1):
        R = S.rot(0.18, -0.1 * sx, 0.08 * sx)
        ear = S.Shape().add(S.ellipsoid(Q(0.075 * sx, 0.01, -0.008), np.array([0.008, 0.019, 0.027]) * s, R))
        ear.sub(S.ellipsoid(Q(0.081 * sx, 0.008, -0.01), np.array([0.005, 0.012, 0.017]) * s, R), 0.004 * s)
        sh.add(ear, 0.007 * s)
    # cou (descend sous le col, coupé ensuite contre le corps)
    nk = V(J['neck'])
    sh.add(S.round_cone(nk + np.array([0, 0.006, -0.075]) * s0, Q(0, 0.03, -0.058), 0.053 * s0 * p.get('neckw', 1.0), 0.043 * s0 * p.get('neckw', 1.0)), 0.014 * s)
    lo = np.minimum(c + np.array([-0.11, -0.13, -0.135]) * s, nk + np.array([-0.09, -0.09, -0.1]) * s0)
    hi = c + np.array([0.11, 0.13, 0.13]) * s
    return sh, lo, hi, eyes, openings


def face_regions(v, c, s, eyes=None):
    """Régions peintes du visage : R = lèvres, G = barbe naissante, B = rougeurs (joues, nez, oreilles)."""
    d = (v - c) / s
    lips = 0.0
    if d[1] < -0.07:
        lips = max(0.0, 1 - math.sqrt((d[0] / 0.0172) ** 2 + ((d[2] + 0.049) / 0.0062) ** 2))
        lips = min(1.0, lips * 1.8)
    # barbe naissante : joues basses, mâchoire et menton seulement (s'efface sous la mâchoire, pas sur le cou)
    sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(min(1.0, max(0.0, (x - a) / (b - a))))
    # au centre (lèvre supérieure, sous le nez) elle ne commence qu'au coin des lèvres : pas de tache de moustache
    top = -0.026 - 0.026 * (1 - sm(0.016, 0.036, abs(d[0])))
    st = sm(top, top - 0.018, d[2]) * (1 - sm(-0.072, -0.084, d[2])) * (1 - sm(-0.012, 0.016, d[1]))
    st *= (1 - lips)
    bl = 0.0
    for sx in (-1, 1):
        q = d - np.array([0.042 * sx, -0.06, -0.026])
        bl = max(bl, 1 - np.linalg.norm(q) / 0.026)
    bl = max(bl, (1 - np.linalg.norm(d - np.array([0, -0.098, -0.022])) / 0.016) * 0.7)
    for sx in (-1, 1):
        bl = max(bl, (1 - np.linalg.norm(d - np.array([0.08 * sx, 0.01, -0.006])) / 0.028) * 0.6)
    return lips, st, max(0.0, bl)


# ---------------------------------------------------------------- cheveux, barbe, sourcils, cils

HAIRLINES = {  # hauteur de la lisière (relative au centre de la tête) selon l'angle autour de la tête (0 = front)
    'short': ([0.0, 0.45, 0.85, 1.15, 1.4, 1.75, 2.2, math.pi], [0.06, 0.055, 0.036, -0.004, 0.028, 0.024, -0.026, -0.058]),
    'under': ([0.0, 0.45, 0.85, 1.15, 1.4, 1.75, 2.2, math.pi], [0.058, 0.052, 0.034, -0.008, 0.024, 0.02, -0.03, -0.062]),
    'curly': ([0.0, 0.45, 0.85, 1.15, 1.4, 1.75, 2.2, math.pi], [0.06, 0.056, 0.04, 0.0, 0.028, 0.026, -0.024, -0.056]),
    'buzz': ([0.0, 0.45, 0.85, 1.15, 1.4, 1.75, 2.2, math.pi], [0.06, 0.055, 0.036, 0.0, 0.028, 0.026, -0.024, -0.056]),
    'pony': ([0.0, 0.45, 0.85, 1.15, 1.4, 1.75, 2.2, math.pi], [0.058, 0.052, 0.032, -0.01, 0.022, 0.018, -0.032, -0.062]),
}


def _smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def hair_sdf(style, head, c, s, part=1.0):
    """Cheveux : surface décalée du crâne (épaisseur variable), coupée à la lisière, avec mèches sculptées
    et sillons de mèches. `part` = côté de la raie (+1 : vers la gauche du personnage)."""
    A_, Hh = HAIRLINES[style]
    base = {'short': 0.006, 'under': 0.005, 'curly': 0.011, 'buzz': 0.0022, 'pony': 0.005}[style]
    crown = c + np.array([0.0, 0.03, 0.07]) * s

    def thick(P):
        d = (P - c) / s
        th = np.abs(np.arctan2(d[:, 0], -d[:, 1]))
        h = np.interp(th, A_, Hh)
        t = np.full(len(P), base) * (0.12 + 0.88 * _smooth(h, h + 0.026, d[:, 2]))  # s'affine sur la lisière
        top = _smooth(0.0, 0.07, d[:, 2])
        if style == 'short':
            t += 0.011 * top * _smooth(0.07, -0.05, d[:, 1]) * _smooth(h + 0.005, h + 0.04, d[:, 2])  # volume sur le dessus, vers l'avant
            t += 0.004 * _smooth(0.02, 0.06, d[:, 2])
        elif style == 'curly':
            t += 0.008 * top
        elif style in ('under', 'pony'):
            t += 0.003 * top
        if style != 'buzz':
            # sillons de mèches : rayons partant du sommet de la tête
            q = P - crown
            phi = np.arctan2(q[:, 0], -q[:, 1])
            n = 26 if style != 'curly' else 34
            g = np.abs(np.sin(phi * n / 2 + 0.6 * np.sin(phi * 3)))
            t -= (0.0016 if style != 'curly' else 0.001) * (1 - g) ** 2 * _smooth(-0.04, 0.02, d[:, 2])
        return t * s

    def hairline(P):
        d = (P - c) / s
        th = np.abs(np.arctan2(d[:, 0], -d[:, 1]))
        h = np.interp(th, A_, Hh)
        return (h - d[:, 2]) * s

    sh = S.Shape()
    sh.add(lambda P: head(P) - thick(P))
    Q = lambda x, y, z: c + np.array([x, y, z]) * s
    if style == 'short':
        # frange balayée sur le côté : mèches qui partent de la raie
        # mèche avant balayée sur le côté (un seul volume doux, pas de « boudins »)
        sh.add(S.round_cone(Q(-0.022 * part, -0.035, 0.092), Q(0.04 * part, -0.07, 0.062), 0.012 * s, 0.006 * s), 0.016 * s)
    elif style == 'curly':
        rng = np.random.RandomState(7)
        for i in range(70):
            th = rng.uniform(-math.pi, math.pi); el = rng.uniform(0.15, 1.45)
            dv = np.array([math.sin(th) * math.cos(el), -math.cos(th) * math.cos(el), math.sin(el)])
            p0 = c + np.array([0, 0.012, 0.012]) * s + dv * np.array([0.08, 0.09, 0.079]) * s * 1.06
            sh.add(S.sphere(p0, rng.uniform(0.011, 0.016) * s), 0.004 * s)
    elif style == 'pony':
        # cheveux tirés en arrière, queue de cheval
        pts = [Q(0, 0.086, 0.03), Q(0, 0.104, 0.0), Q(0, 0.118, -0.05), Q(0.006, 0.116, -0.1), Q(0.014, 0.104, -0.15), Q(0.02, 0.09, -0.185)]
        rad = [0.02, 0.022, 0.021, 0.018, 0.013, 0.006]
        sh.add(S.tube(pts, [r * s for r in rad]), 0.01 * s)
    hl = hairline
    out = S.Shape().add(sh).inter(hl, 0.006 * s)
    if style == 'pony':
        out.add(S.tube(pts[1:], [r * s for r in rad[1:]]), 0.006 * s)  # la queue descend sous la lisière
    lo = c + np.array([-0.12, -0.13, -0.08]) * s
    hi = c + np.array([0.12, 0.14, 0.13]) * s
    if style == 'pony':
        lo = c + np.array([-0.12, -0.13, -0.21]) * s
    return out, lo, hi


def beard_sdf(head, c, s):
    """Barbe pleine : ligne des joues en diagonale (des favoris aux coins de la bouche), bouche dégagée, moustache,
    arrêt net sous la mâchoire (pas sur le cou). L'épaisseur s'annule sur les bords : la barbe naît de la peau au
    lieu de former un masque."""
    def region(P):
        d = (P - c) / s
        x, y, z = np.abs(d[:, 0]), d[:, 1], d[:, 2]
        cheek = -0.044 + 0.066 * _smooth(-0.075, 0.03, y)  # ligne des joues, rejoint les favoris devant l'oreille
        side = _smooth(0.016, 0.03, x)
        top = cheek * side + (-0.058) * (1 - side)  # au centre : sous la lèvre inférieure
        low = -0.098 + 0.065 * _smooth(-0.05, 0.03, y)  # sous le menton, puis remonte le long de la mâchoire
        r = np.maximum(d[:, 2] - top, low - d[:, 2])
        r = np.maximum(r, y - 0.036)  # devant les oreilles
        mouth = 0.012 - np.sqrt((d[:, 0] / 1.45) ** 2 + ((d[:, 2] + 0.047) / 0.8) ** 2)
        return np.maximum(r, mouth) * s

    def thick(P):
        d = (P - c) / s
        t = 0.0042 + 0.011 * _smooth(-0.058, -0.096, d[:, 2]) * _smooth(0.01, -0.06, d[:, 1])
        edge = _smooth(0.0, 0.011, -region(P) / s)
        return t * edge * s
    sh = S.Shape().add(lambda P: head(P) - thick(P)).inter(region, 0.003 * s)
    Q = lambda x, y, z: c + np.array([x, y, z]) * s
    for sx in (-1, 1):
        # moustache : de part et d'autre du philtrum jusqu'aux coins de la bouche
        sh.add(S.round_cone(Q(0.003 * sx, -0.0915, -0.0365), Q(0.0215 * sx, -0.0825, -0.0475), 0.0044 * s, 0.0024 * s), 0.004 * s)
    lo = c + np.array([-0.1, -0.13, -0.13]) * s
    hi = c + np.array([0.1, 0.06, 0.0]) * s
    return sh, lo, hi


def surface_y(head, x, z, y0=-0.16, y1=0.0, n=400):
    """Premier point de la surface (vers +Y) sur la droite (x, ·, z) — positions en mètres."""
    ys = np.linspace(y0, y1, n)
    P = np.stack([np.full(n, x), ys, np.full(n, z)], 1)
    d = head(P)
    i = int(np.argmax(d < 0))
    if i == 0:
        return None
    a, b = ys[i - 1], ys[i]
    da, db = d[i - 1], d[i]
    return a + (b - a) * da / (da - db)


def brow_points(head, c, s, sx, arch=1.0, lift=0.0):
    pts = []
    for k in range(9):
        u = k / 8
        x = (0.011 + 0.04 * u) * sx
        z = 0.0265 + lift + (0.0065 * math.sin(u * math.pi * 0.85) - 0.006 * u) * arch
        X = c[0] + x * s; Z = c[2] + z * s
        y = surface_y(head, X, Z)
        if y is None:
            continue
        pts.append(np.array([X, y + 0.0006 * s, Z]))
    return pts


def lash_points(e, edge, s, sx, n=13):
    """Bord de la paupière supérieure, posé sur la coque de la paupière."""
    pts = []
    for k in range(n):
        u = k / (n - 1)
        x = (-0.0158 + 0.0316 * u)
        dx, dz = edge(x, True)
        X = e[0] + dx * s * 1.0; Z = e[2] + (dz + 0.0006) * s
        r = (EYE_R + 0.0017) * s
        yy = r * r - (X - e[0]) ** 2 - (Z - e[2]) ** 2
        if yy <= 0:
            continue
        pts.append(np.array([X, e[1] - math.sqrt(yy), Z]))
    if sx < 0:
        pts = pts[::-1]
    return pts  # de l'intérieur (nez) vers l'extérieur


def taper_tube(name, pts, radii, mat, seg=8, flat=1.0, outward=None):
    """Tube effilé le long d'une polyligne (cils, sourcils). `flat` < 1 aplatit la section dans la direction
    `outward(point)` (normale de la peau), pour que la pièce reste couchée sur la surface."""
    import bmesh
    from mathutils import Vector
    import blib as B
    P = [Vector(tuple(p)) for p in pts]
    N = len(P)
    bm = bmesh.new()
    rows = []
    for i, cpt in enumerate(P):
        tg = (P[min(i + 1, N - 1)] - P[max(i - 1, 0)]).normalized()
        o = Vector(tuple(outward(np.array(cpt[:])))) if outward else Vector((0, -1, 0))
        o = (o - tg * o.dot(tg)).normalized()
        sd = tg.cross(o).normalized()
        r = radii[i]
        ring = []
        for k in range(seg):
            a = k / seg * 2 * math.pi
            ring.append(bm.verts.new(cpt + (sd * math.cos(a) + o * math.sin(a) * flat) * r))
        rows.append(ring)
    for r0, r1 in zip(rows[:-1], rows[1:]):
        for k in range(seg):
            bm.faces.new((r0[k], r0[(k + 1) % seg], r1[(k + 1) % seg], r1[k]))
    # bouts fermés en pointe
    for ring, end in ((rows[0], P[0] - (P[1] - P[0]).normalized() * radii[0] * 0.6), (rows[-1], P[-1] + (P[-1] - P[-2]).normalized() * radii[-1] * 0.6)):
        tip = bm.verts.new(end)
        for k in range(seg):
            bm.faces.new((ring[k], ring[(k + 1) % seg], tip) if ring is rows[-1] else (ring[(k + 1) % seg], ring[k], tip))
    bm.normal_update()
    o = B.bm_to_obj(name, bm)
    B.shade_smooth(o)
    B.set_mat(o, mat)
    return o


def head_normal(head):
    """Normale de la surface (gradient numérique du SDF)."""
    def f(p):
        e = 0.0005
        P = np.array([p + np.array([e, 0, 0]), p - np.array([e, 0, 0]), p + np.array([0, e, 0]), p - np.array([0, e, 0]), p + np.array([0, 0, e]), p - np.array([0, 0, e])])
        d = head(P)
        g = np.array([d[0] - d[1], d[2] - d[3], d[4] - d[5]])
        return g / (np.linalg.norm(g) + 1e-12)
    return f
