"""Nature stylisée (Blender) : rochers à facettes biseautées, arbres au feuillage touffu, pins en étages,
buissons, fougères, souches, champignons, cactus et petits détails de sol. Plusieurs variantes de chaque.

Conventions pour le jeu (props.js) :
  • un objet racine par variante : « rock », « rock~1 », « rock~2 »… (le jeu choisit la variante par objet)
  • attribut de couleur « Col » (COLOR_0) :
      roches/bois : R = convexité (arêtes claires, creux sombres), G = hauteur relative, B = valeur aléatoire par pièce
      feuillage   : R = profondeur dans la ramure (0 = cœur, 1 = surface), G = valeur aléatoire par carte, B = hauteur relative
  • UV du feuillage : case de l'atlas foliage.webp (0 rameau, 1 aiguilles, 2 fougère, 3 feuilles rondes)
  • normales du feuillage : « sphériques » (depuis le centre de chaque touffe) pour un éclairage doux et peint.
Les matériaux sont seulement nommés (srock, sbark, sleaf, sblob…) : le jeu leur applique ses shaders stylisés.
"""
import math
import random
import bpy
import bmesh
from mathutils import Vector, Matrix, noise
import blib as B
import bake as K

MATS = {}


def mat(name, col='#888888'):
    if name not in MATS:
        MATS[name] = B.mat_principled(name, B.srgb(col), 0.8)
    return MATS[name]


def ensure_attrs(o):
    me = o.data
    if 'Col' not in me.color_attributes:
        a = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        for d in a.data:
            d.color = (0.5, 0.5, 0.5, 1)
    me.color_attributes.active_color = me.color_attributes['Col']
    if not me.uv_layers:
        me.uv_layers.new(name='UVMap')
    elif me.uv_layers[0].name != 'UVMap':
        me.uv_layers[0].name = 'UVMap'
    return o


def paint(o, fn):
    """Couleur par sommet : fn(co, normal, index) → (r, g, b)."""
    me = o.data
    if 'Col' not in me.color_attributes:
        me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    a = me.color_attributes['Col']
    for v in me.vertices:
        a.data[v.index].color = (*fn(v.co, v.normal, v.index), 1.0)
    me.color_attributes.active_color = a
    return o


def merge(objs, name):
    for o in objs:
        ensure_attrs(o)
    o = K.join_with_mats(objs, name)
    o.data.color_attributes.active_color = o.data.color_attributes['Col']
    return o


def convexity(o, gain=2.2):
    """Convexité par sommet (arêtes vives → 1, creux → 0) à partir des voisins."""
    bm = bmesh.new(); bm.from_mesh(o.data)
    bm.verts.ensure_lookup_table(); bm.normal_update()
    out = []
    for v in bm.verts:
        s, n = 0.0, 0
        for e in v.link_edges:
            w = e.other_vert(v)
            d = (v.co - w.co)
            if d.length > 1e-6:
                s += v.normal.dot(d.normalized()); n += 1
        out.append(max(0.0, min(1.0, 0.5 + gain * (s / max(n, 1)))))
    bm.free()
    return out


def sharp_by_angle(o, deg=38):
    B.shade_smooth(o)
    try:
        o.data.set_sharp_from_angle(angle=math.radians(deg))
    except Exception:
        pass
    return o


# ---------------------------------------------------------------- rochers

def hull_rock(name, seed, size=(1.0, 1.0, 0.7), npts=24, bevel=0.07, sink=0.28, m='srock', twist=0.0):
    """Rocher stylisé : enveloppe convexe de points sur un ellipsoïde → grandes facettes, arêtes biseautées."""
    r = random.Random(seed)
    bm = bmesh.new()
    vs = []
    for i in range(npts):
        u = r.uniform(-1, 1); th = r.uniform(0, 2 * math.pi); s = math.sqrt(1 - u * u)
        d = Vector((s * math.cos(th), s * math.sin(th), u))
        rad = r.uniform(0.72, 1.0)
        p = Vector((d.x * size[0], d.y * size[1], d.z * size[2])) * rad
        if twist:
            a = twist * p.z
            p = Vector((p.x * math.cos(a) - p.y * math.sin(a), p.x * math.sin(a) + p.y * math.cos(a), p.z))
        vs.append(bm.verts.new(p))
    res = bmesh.ops.convex_hull(bm, input=vs)
    kill = {g for g in res['geom_interior'] + res['geom_unused'] if isinstance(g, bmesh.types.BMVert)}
    if kill:
        bmesh.ops.delete(bm, geom=list(kill), context='VERTS')
    # base aplatie (posée sur le sol)
    zc = -size[2] * sink
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, zc), plane_no=(0, 0, -1), clear_outer=True)
    bmesh.ops.holes_fill(bm, edges=bm.edges[:], sides=0)
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(7), verts=bm.verts[:], edges=bm.edges[:])
    bm.normal_update()
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel * max(size), offset_type='OFFSET', segments=2, profile=0.62, affect='EDGES', clamp_overlap=True)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bmesh.ops.translate(bm, vec=Vector((0, 0, -zc - size[2] * 0.06)), verts=bm.verts[:])
    bm.normal_update()
    o = B.bm_to_obj(name, bm)
    sharp_by_angle(o, 36)
    B.set_mat(o, mat(m, '#8a8a90'))
    cv = convexity(o)
    zmax = max(v.co.z for v in o.data.vertices) or 1
    rv = r.random()
    paint(o, lambda co, n, i: (cv[i], max(0, co.z) / zmax, rv))
    return o


def rock_cluster(name, seed, main=(0.62, 0.55, 0.45), extra=2, m='srock', spread=0.75):
    r = random.Random(seed)
    parts = [hull_rock('rm', seed, main, m=m)]
    for k in range(extra):
        s = r.uniform(0.22, 0.42)
        a = r.uniform(0, 2 * math.pi)
        o = hull_rock('rs', seed * 13 + k, (main[0] * s * r.uniform(0.9, 1.3), main[1] * s, main[2] * s * r.uniform(0.9, 1.4)), m=m)
        o.location = (math.cos(a) * main[0] * spread * r.uniform(0.9, 1.25), math.sin(a) * main[1] * spread * r.uniform(0.9, 1.25), 0)
        o.rotation_euler = (0, 0, r.uniform(0, 6.28))
        bpy.context.view_layer.update()
        parts.append(o)
    return merge(parts, name)


def layered_rock(name, seed, R=0.7, layers=4, H=0.85, m='srock'):
    """Roche sédimentaire (désert) : strates empilées, de plus en plus petites."""
    r = random.Random(seed)
    parts = []
    z = 0.0
    for L in range(layers):
        k = 1 - L / layers * 0.55
        h = H / layers * r.uniform(0.85, 1.2)
        o = hull_rock('lr', seed * 7 + L, (R * k * r.uniform(0.9, 1.1), R * k * r.uniform(0.75, 1.0), h * 0.75), npts=18, bevel=0.05, sink=0.05, m=m)
        o.location = (r.uniform(-0.06, 0.06), r.uniform(-0.06, 0.06), z)
        o.rotation_euler = (0, 0, r.uniform(0, 6.28))
        bpy.context.view_layer.update()
        parts.append(o)
        z += h * 0.72
    o = merge(parts, name)
    zmax = max(v.co.z for v in o.data.vertices) or 1
    a = o.data.color_attributes['Col']
    for v in o.data.vertices:
        c = a.data[v.index].color
        a.data[v.index].color = (c[0], max(0, v.co.z) / zmax, c[2], 1)
    return o


# ---------------------------------------------------------------- bois

def tube(name, pts, radii, seg=8, cap=True):
    """Tube le long d'une polyligne (tronc, branche, racine)."""
    bm = bmesh.new()
    rows = []
    up = Vector((0, 0, 1))
    for k, (p, rr) in enumerate(zip(pts, radii)):
        d = (pts[min(k + 1, len(pts) - 1)] - pts[max(k - 1, 0)]).normalized()
        q = up.rotation_difference(d)
        rows.append([bm.verts.new(p + q @ Vector((math.cos(i / seg * 6.2832) * rr, math.sin(i / seg * 6.2832) * rr, 0))) for i in range(seg)])
    for r0, r1 in zip(rows[:-1], rows[1:]):
        for i in range(seg):
            bm.faces.new((r0[i], r0[(i + 1) % seg], r1[(i + 1) % seg], r1[i]))
    if cap:
        c = bm.verts.new(pts[-1] + (pts[-1] - pts[-2]).normalized() * radii[-1] * 0.6)
        for i in range(seg):
            bm.faces.new((rows[-1][i], rows[-1][(i + 1) % seg], c))
    o = B.bm_to_obj(name, bm)
    B.shade_smooth(o)
    return o


def curve(a, b, bend, n=7, seed=0, wob=0.0):
    a, b, bend = Vector(a), Vector(b), Vector(bend)
    out = []
    for i in range(n):
        t = i / (n - 1)
        p = a.lerp(b, t) + bend * math.sin(math.pi * t)
        if wob:
            p += Vector((noise.noise(Vector((t * 4, seed, 0.3))), noise.noise(Vector((seed, t * 4, 1.7))), 0)) * wob * math.sin(math.pi * t)
        out.append(p)
    return out


def wood_paint(o, rv, zmax):
    cv = convexity(o, 1.5)
    paint(o, lambda co, n, i: (cv[i], max(0, co.z) / zmax, rv))
    return o


def trunk(name, h, r0, r1, seed, lean=(0.0, 0.0), m='sbark', flare=True):
    r = random.Random(seed)
    pts = curve((0, 0, -0.05), (lean[0], lean[1], h), (r.uniform(-0.12, 0.12), r.uniform(-0.12, 0.12), 0), n=9, seed=seed, wob=0.05)
    rad = [r0 * (1 + (0.55 * (1 - i / 3) ** 2 if flare and i < 3 else 0)) * (1 - i / 8) + r1 * i / 8 for i in range(9)]
    o = tube(name, pts, rad, seg=10)
    B.set_mat(o, mat(m, '#5a4030'))
    return o


def limb(name, a, b, ra, rb, seed, m='sbark', bend=None):
    r = random.Random(seed)
    bend = bend or (r.uniform(-0.15, 0.15), r.uniform(-0.15, 0.15), r.uniform(0.05, 0.25))
    pts = curve(a, b, bend, n=5, seed=seed, wob=0.04)
    o = tube(name, pts, [ra + (rb - ra) * i / 4 for i in range(5)], seg=6)
    B.set_mat(o, mat(m, '#5a4030'))
    return o


# ---------------------------------------------------------------- feuillage

ATLAS = {0: (0.0, 0.5), 1: (0.5, 0.5), 2: (0.0, 0.0), 3: (0.5, 0.0)}   # coin bas-gauche de chaque case (UV)


def blob(name, c, rad, seed, squash=0.85, m='sblob'):
    o = B.prim('ico', name, size=(rad, rad, rad * squash), loc=c, sub=2)
    B.deform(o, lambda v: Vector(c) + (v - Vector(c)) * (1 + 0.16 * noise.noise((v - Vector(c)) * 2.2 / rad + Vector((seed, seed * 0.7, 0)))))
    B.shade_smooth(o)
    B.set_mat(o, mat(m, '#2a4a22'))
    return o


def leaf_cards(name, puffs, per, size, cell, seed, m='sleaf', center=None, droop=0.0, top_bias=0.35):
    """Cartes de feuilles posées sur la surface des touffes, tournées vers l'extérieur.
    puffs : liste (x, y, z, rayon[, aplatissement])."""
    r = random.Random(seed)
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('UVMap')
    col = bm.verts.layers.float_color.new('Col')
    normals = []
    u0, v0 = ATLAS[cell]
    allc = [Vector(p[:3]) for p in puffs]
    zs = [p[2] for p in puffs]
    zlo, zhi = min(zs) - max(p[3] for p in puffs), max(zs) + max(p[3] for p in puffs)
    cc = Vector(center) if center else sum(allc, Vector()) / len(allc)
    for (cx, cy, cz, cr, *rest) in puffs:
        sq = rest[0] if rest else 0.85
        pc = Vector((cx, cy, cz))
        for _ in range(per):
            d = Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1) + top_bias)).normalized()
            depth = r.uniform(0.7, 1.05)
            p = pc + Vector((d.x * cr, d.y * cr, d.z * cr * sq)) * depth
            s = size * r.uniform(0.75, 1.2)
            z = (d + Vector((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-0.6, 1))) * 0.55).normalized()
            x = z.cross(Vector((0, 0, 1)))
            if x.length < 1e-3:
                x = Vector((1, 0, 0))
            x.normalize()
            y = x.cross(z).normalized()
            # la carte pend un peu (le rameau part du bas de l'image)
            ang = r.uniform(-0.6, 0.6) + math.atan2(d.y, d.x) * 0.0
            xr = x * math.cos(ang) + y * math.sin(ang); yr = -x * math.sin(ang) + y * math.cos(ang)
            if droop:
                yr = (yr - Vector((0, 0, droop))).normalized()
            corners = [p + (xr * u * 0.5 + yr * (v - 0.25)) * s for (u, v) in ((-1, -0.05), (1, -0.05), (1, 0.95), (-1, 0.95))]
            vs = [bm.verts.new(c) for c in corners]
            f = bm.faces.new(vs)
            for l, (uu, vv) in zip(f.loops, ((0.02, 0.02), (0.98, 0.02), (0.98, 0.98), (0.02, 0.98))):
                l[uvl].uv = (u0 + uu * 0.5, v0 + vv * 0.5)
            nrm = ((p - pc).normalized() * 0.65 + (p - cc).normalized() * 0.35 + Vector((0, 0, 0.25))).normalized()
            dep = min(1.0, (p - pc).length / max(cr, 1e-3))
            rv = r.random()
            for v in vs:
                hz = (v.co.z - zlo) / max(zhi - zlo, 1e-3)
                v[col] = (dep, rv, max(0.0, min(1.0, hz)), 1.0)
                normals.append(nrm)
    o = B.bm_to_obj(name, bm)
    me = o.data
    B.shade_smooth(o)
    me.normals_split_custom_set_from_vertices(normals)
    me.color_attributes.active_color = me.color_attributes['Col']
    B.set_mat(o, mat(m, '#4a7a2a'))
    return o


def blob_paint(o, cc, cr):
    zs = [v.co.z for v in o.data.vertices]
    zlo, zhi = min(zs), max(zs)
    paint(o, lambda co, n, i: (0.25, 0.5, (co.z - zlo) / max(zhi - zlo, 1e-3)))
    return o


def canopy(puffs, per, size, cell, seed, center=None, top_bias=0.35, blob_k=0.82, m='sleaf'):
    parts = []
    for k, (cx, cy, cz, cr, *rest) in enumerate(puffs):
        sq = rest[0] if rest else 0.85
        b = blob('bl', (cx, cy, cz), cr * blob_k, seed + k, squash=sq)
        parts.append(blob_paint(b, (cx, cy, cz), cr))
    parts.append(leaf_cards('lv', puffs, per, size, cell, seed, center=center, top_bias=top_bias, m=m))
    return parts


# ---------------------------------------------------------------- arbres

def oak(name, seed, h=2.3, puffs=None, r_trunk=0.2, m_bark='sbark', per=55, card=0.95):
    r = random.Random(seed)
    parts = [trunk('tr', h, r_trunk, r_trunk * 0.5, seed, m=m_bark)]
    top = Vector((0, 0, h))
    for k, (x, y, z, rad, *rest) in enumerate(puffs):
        if Vector((x, y)).length > 0.35:
            st = Vector((0, 0, h * r.uniform(0.62, 0.9)))
            parts.append(limb('lb', st, Vector((x * 0.75, y * 0.75, z - rad * 0.35)), r_trunk * 0.5, r_trunk * 0.18, seed + k, m=m_bark))
    zmax = h + 2
    for p in parts:
        wood_paint(p, r.random(), zmax)
    parts += canopy(puffs, per, card, 0, seed, center=(0, 0, puffs[0][2]))
    return merge(parts, name)


def ring_puffs(seed, n, R, z, rad, top=True, jit=0.25, sq=0.8):
    r = random.Random(seed)
    out = []
    for i in range(n):
        a = i / n * 6.2832 + r.uniform(-0.3, 0.3)
        out.append((math.cos(a) * R * r.uniform(1 - jit, 1 + jit), math.sin(a) * R * r.uniform(1 - jit, 1 + jit), z + r.uniform(-0.25, 0.25), rad * r.uniform(0.85, 1.15), sq))
    if top:
        out.insert(0, (r.uniform(-0.15, 0.15), r.uniform(-0.15, 0.15), z + rad * 0.55, rad * 1.1, sq))
    return out


def pine(name, seed, h=5.6, tiers=6, R=1.5, m_bark='sbark'):
    r = random.Random(seed)
    parts = [trunk('tr', h * 0.9, 0.17, 0.05, seed, m=m_bark, flare=True)]
    wood_paint(parts[0], r.random(), h)
    # étages : cône intérieur sombre + jupe de cartes d'aiguilles inclinées vers le bas
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap'); col = bm.verts.layers.float_color.new('Col')
    normals = []
    u0, v0 = ATLAS[1]
    for L in range(tiers):
        t = L / tiers
        z = h * (0.2 + 0.72 * t)
        rad = R * (1 - t) ** 0.85 + 0.25
        cone = B.prim('cyl', 'cn', loc=(0, 0, z + rad * 0.2), seg=12, r1=rad * 0.82, r2=0.05, depth=rad * 0.9)
        B.deform(cone, lambda v, s=L: v + Vector((noise.noise(v * 2.0 + Vector((s, 0, 0))), noise.noise(v * 2.0 + Vector((0, s, 0))), 0)) * 0.08)
        B.shade_smooth(cone); B.set_mat(cone, mat('sblob', '#1e3a22'))
        zs0 = z - rad * 0.25
        paint(cone, lambda co, n, i, zz=zs0, rr=rad: (0.3, 0.5, min(1, max(0, (co.z - 0) / h))))
        parts.append(cone)
        n = int(16 - 8 * t)
        for k in range(n):
            a = k / n * 6.2832 + r.uniform(-0.2, 0.2) + L * 0.7
            d = Vector((math.cos(a), math.sin(a), 0))
            side = Vector((-math.sin(a), math.cos(a), 0))
            p0 = Vector((0, 0, z + rad * 0.45)) + d * rad * 0.1
            p1 = p0 + d * rad * r.uniform(0.95, 1.15) + Vector((0, 0, -rad * 0.55))
            w = rad * r.uniform(0.55, 0.7)
            # la carte d'aiguilles : base près du tronc (bas de l'image) → bout (haut de l'image)
            vs = [bm.verts.new(v) for v in (p0 - side * w * 0.5, p0 + side * w * 0.5, p1 + side * w * 0.5, p1 - side * w * 0.5)]
            f = bm.faces.new(vs)
            for l, (uu, vv) in zip(f.loops, ((0.02, 0.02), (0.98, 0.02), (0.98, 0.98), (0.02, 0.98))):
                l[uvl].uv = (u0 + uu * 0.5, v0 + vv * 0.5)
            nrm = (d * 0.7 + Vector((0, 0, 0.75))).normalized()
            rv = r.random()
            for v in vs:
                v[col] = (min(1, 0.35 + (v.co - Vector((0, 0, v.co.z))).length / max(rad, 0.1) * 0.65), rv, min(1, v.co.z / h), 1)
                normals.append(nrm)
    o = B.bm_to_obj('pc', bm)
    B.shade_smooth(o)
    o.data.normals_split_custom_set_from_vertices(normals)
    B.set_mat(o, mat('sneedle', '#2a4a22'))
    parts.append(o)
    # pointe
    tip = B.prim('cyl', 'tp', loc=(0, 0, h * 0.97), seg=8, r1=0.22, r2=0.02, depth=0.7)
    B.shade_smooth(tip); B.set_mat(tip, mat('sblob')); paint(tip, lambda co, n, i: (0.6, 0.5, 1.0))
    parts.append(tip)
    return merge(parts, name)


def deadtree(name, seed, h=3.4):
    r = random.Random(seed)
    parts = [trunk('tr', h, 0.2, 0.06, seed, lean=(r.uniform(-0.3, 0.3), r.uniform(-0.3, 0.3)), m='sdead')]
    for i in range(6):
        a = i / 6 * 6.2832 + r.random()
        st = Vector((0, 0, h * (0.45 + i * 0.08)))
        en = st + Vector((math.cos(a) * 1.15, math.sin(a) * 1.15, 0.45 + r.random() * 0.8))
        parts.append(limb('br', st, en, 0.075, 0.018, seed + i, m='sdead'))
        en2 = en + Vector((r.uniform(-0.55, 0.55), r.uniform(-0.55, 0.55), r.uniform(0.2, 0.6)))
        parts.append(limb('tw', en, en2, 0.025, 0.008, seed + i + 9, m='sdead'))
    for p in parts:
        wood_paint(p, r.random(), h + 1.5)
    return merge(parts, name)


# ---------------------------------------------------------------- petits végétaux

def bush(name, seed, flowers=None, berries=False, R=0.55):
    r = random.Random(seed)
    puffs = [(0, 0, R * 0.62, R, 0.78)]
    for k in range(3):
        a = k / 3 * 6.2832 + r.uniform(-0.4, 0.4)
        puffs.append((math.cos(a) * R * 0.7, math.sin(a) * R * 0.7, R * 0.45, R * r.uniform(0.62, 0.8), 0.75))
    parts = canopy(puffs, 34, 0.62, 3, seed, center=(0, 0, R * 0.3), top_bias=0.6, blob_k=0.86)
    if flowers or berries:
        for k in range(16 if flowers else 12):
            p = r.choice(puffs)
            d = Vector((r.gauss(0, 1), r.gauss(0, 1), abs(r.gauss(0, 1)) + 0.6)).normalized()
            c = Vector(p[:3]) + Vector((d.x * p[3], d.y * p[3], d.z * p[3] * p[4])) * 1.02
            if flowers:
                f = B.prim('cyl', 'fl', loc=c, seg=6, r1=0.075, r2=0.06, depth=0.025)
                B.set_mat(f, mat('sflower', flowers))
                paint(f, lambda co, n, i: (1.0, r.random(), 1.0))
            else:
                f = B.prim('ico', 'be', size=(0.045, 0.045, 0.045), loc=c, sub=1)
                B.shade_smooth(f); B.set_mat(f, mat('berry', '#b01820'))
                paint(f, lambda co, n, i: (1.0, 0.5, 1.0))
            parts.append(f)
    return merge(parts, name)


def fern(name, seed, n=9, L=0.8, cell=2):
    r = random.Random(seed)
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap'); col = bm.verts.layers.float_color.new('Col')
    normals = []
    u0, v0 = ATLAS[cell]
    for i in range(n):
        a = i / n * 6.2832 + r.uniform(-0.25, 0.25)
        LL = L * r.uniform(0.75, 1.1)
        d = Vector((math.cos(a), math.sin(a), 0)); sd = Vector((-math.sin(a), math.cos(a), 0))
        rows = []
        seg = 5
        for k in range(seg + 1):
            t = k / seg
            pnt = d * LL * t + Vector((0, 0, 0.05 + math.sin(t * 2.6) * LL * 0.42 - t * t * LL * 0.12))
            w = LL * 0.36 * (1 - t * 0.4)
            rows.append((bm.verts.new(pnt - sd * w * 0.5), bm.verts.new(pnt + sd * w * 0.5), t))
        rv = r.random()
        for (a0, b0, t0), (a1, b1, t1) in zip(rows[:-1], rows[1:]):
            f = bm.faces.new((a0, b0, b1, a1))
            for l, (uu, vv) in zip(f.loops, ((0.02, t0), (0.98, t0), (0.98, t1), (0.02, t1))):
                l[uvl].uv = (u0 + uu * 0.5, v0 + min(vv, 0.98) * 0.5)
        for (va, vb, t) in rows:
            for v in (va, vb):
                v[col] = (0.4 + 0.6 * t, rv, min(1, v.co.z / (L * 0.5)), 1)
    o = B.bm_to_obj(name, bm)
    me = o.data
    B.shade_smooth(o)
    for v in me.vertices:
        normals.append((Vector((v.co.x, v.co.y, 0)) * 0.6 + Vector((0, 0, 1))).normalized())
    me.normals_split_custom_set_from_vertices(normals)
    me.color_attributes.active_color = me.color_attributes['Col']
    B.set_mat(o, mat('sleaf', '#3a6a22'))
    return o


def stump(name, seed):
    r = random.Random(seed)
    pts = [Vector((0, 0, -0.05)), Vector((0, 0, 0.2)), Vector((0.02, 0, 0.42))]
    body = tube('st', pts, [0.44, 0.38, 0.36], seg=14, cap=False)
    B.set_mat(body, mat('sbark'))
    parts = [body]
    for i in range(5):
        a = i / 5 * 6.2832 + r.uniform(-0.3, 0.3)
        parts.append(limb('rt', (math.cos(a) * 0.2, math.sin(a) * 0.2, 0.22), (math.cos(a) * 0.78, math.sin(a) * 0.78, -0.06), 0.15, 0.04, seed + i, bend=(0, 0, 0.12)))
    top = B.prim('cyl', 'top', loc=(0.02, 0, 0.425), seg=16, r1=0.355, r2=0.355, depth=0.02)
    B.deform(top, lambda v: Vector((v.x, v.y, v.z + noise.noise(v * 5) * 0.02)))
    B.set_mat(top, mat('srings', '#c8a878'))
    for p in parts:
        wood_paint(p, r.random(), 0.6)
    paint(top, lambda co, n, i: (math.hypot(co.x - 0.02, co.y) / 0.355, 1.0, 0.5))
    parts.append(top)
    # touffe de mousse
    m = hull_rock('ms', seed + 3, (0.22, 0.16, 0.06), npts=14, bevel=0.2, m='smoss')
    m.location = (0.18, 0.1, 0.38); bpy.context.view_layer.update()
    parts.append(m)
    return merge(parts, name)


def log(name, seed):
    r = random.Random(seed)
    pts = curve((-1.1, 0, 0.27), (1.1, 0.05, 0.25), (0, 0.06, 0.02), n=7, seed=seed, wob=0.02)
    body = tube('lg', pts, [0.28, 0.29, 0.28, 0.27, 0.27, 0.26, 0.25], seg=14, cap=False)
    B.set_mat(body, mat('sbark'))
    wood_paint(body, r.random(), 0.6)
    parts = [body]
    for end, sgn in ((pts[0], -1), (pts[-1], 1)):
        cap = B.prim('cyl', 'cap', loc=end, rot=(0, math.pi / 2, 0), seg=14, r1=0.27, r2=0.27, depth=0.02)
        B.set_mat(cap, mat('srings'))
        paint(cap, lambda co, n, i, e=end: (math.hypot(co.y - e.y, co.z - e.z) / 0.27, 1.0, 0.5))
        parts.append(cap)
    m = hull_rock('ms', seed + 5, (0.55, 0.2, 0.09), npts=16, bevel=0.2, m='smoss')
    m.location = (0.2, 0.0, 0.42); bpy.context.view_layer.update()
    parts.append(m)
    for k in range(3):
        parts.append(mushroom_one('mu', (-0.5 + k * 0.17, 0.27, 0.12), 0.07 + k * 0.01, 0.12, seed + k))
    return merge(parts, name)


def mushroom_one(name, c, r, h, seed):
    c = Vector(c)
    st = B.prim('cyl', 'stem', loc=c + Vector((0, 0, h / 2)), seg=10, r1=r * 0.32, r2=r * 0.26, depth=h)
    B.shade_smooth(st); B.set_mat(st, mat('sstem', '#efe4cc'))
    paint(st, lambda co, n, i: (0.6, (co.z - c.z) / h, 0.5))
    cap = B.prim('sphere', 'cap', size=(r, r, r * 0.62), loc=c + Vector((0, 0, h)), seg=16, rings=8)
    B.delete_verts(cap, lambda v: v.z < c.z + h - r * 0.08)
    B.shade_smooth(cap); B.set_mat(cap, mat('scap', '#c0281e'))
    rr = random.Random(seed)
    # pois blancs : couleur R = 1 sur quelques zones de la calotte
    spots = [Vector((rr.gauss(0, 1), rr.gauss(0, 1), abs(rr.gauss(0, 1)) + 0.5)).normalized() for _ in range(7)]
    paint(cap, lambda co, n, i: (1.0 if any((co - (c + Vector((0, 0, h)))).normalized().dot(s) > 0.94 for s in spots) else 0.0, 0.5, 0.5))
    return merge([st, cap], name)


def mushrooms(name, seed):
    r = random.Random(seed)
    parts = [mushroom_one('m0', (0, 0, 0), 0.22, 0.3, seed), mushroom_one('m1', (0.3, 0.2, 0), 0.15, 0.2, seed + 1), mushroom_one('m2', (-0.2, 0.25, 0), 0.1, 0.14, seed + 2)]
    return merge(parts, name)


def saguaro(name, seed):
    parts = [B.capsule('c', (0, 0, -0.1), (0, 0, 1.95), 0.21, 0.19, seg=14, rings=4)]
    parts.append(B.capsule('a1', (0, 0, 0.85), (-0.48, 0, 0.92), 0.13, seg=12, rings=3))
    parts.append(B.capsule('a2', (-0.48, 0, 0.92), (-0.5, 0, 1.5), 0.13, seg=12, rings=3))
    parts.append(B.capsule('a3', (0, 0, 1.1), (0.42, 0, 1.18), 0.12, seg=12, rings=3))
    parts.append(B.capsule('a4', (0.42, 0, 1.18), (0.44, 0, 1.62), 0.12, seg=12, rings=3))
    o = B.union_remesh(parts, 'cactus', voxel=0.025, smooth=0.5, smooth_iter=3)
    B.delete_verts(o, lambda v: v.z < -0.05)
    B.deform(o, lambda v: v + Vector((v.x, v.y, 0)).normalized() * 0.018 * math.cos(14 * math.atan2(v.y, v.x)) if Vector((v.x, v.y)).length > 0.05 else v)
    B.decimate_to(o, 1600)
    B.set_mat(o, mat('scactus', '#3a6a2a'))
    cv = convexity(o, 3.0)
    paint(o, lambda co, n, i: (cv[i], co.z / 2.0, 0.5))
    fl = []
    for k, c in enumerate(((0, 0, 2.08), (-0.5, 0, 1.64), (0.44, 0, 1.75))):
        f = B.prim('cyl', 'fl', loc=c, seg=7, r1=0.08, r2=0.06, depth=0.04)
        B.set_mat(f, mat('sflower', '#ff6a9a')); paint(f, lambda co, n, i: (1.0, 0.3 * k, 1.0)); fl.append(f)
    return merge([o] + fl, name)


def prickly(name, seed):
    r = random.Random(seed)
    parts = []
    pads = [((0, 0, 0.3), 0.0, 0.0), ((0.25, 0.02, 0.72), 0.5, 0.25), ((-0.22, -0.02, 0.68), -0.6, -0.2), ((0.05, 0.0, 1.05), 0.15, 0.0), ((0.5, 0.05, 1.0), 0.9, 0.3)]
    for k, (c, tilt, yaw) in enumerate(pads):
        p = B.prim('sphere', 'pad', size=(0.24, 0.07, 0.3), loc=(0, 0, 0), seg=16, rings=10)
        p.rotation_euler = (0, tilt, yaw + r.uniform(-0.3, 0.3)); p.location = c
        bpy.context.view_layer.update()
        B.shade_smooth(p); B.set_mat(p, mat('scactus'))
        paint(p, lambda co, n, i: (0.5 + 0.5 * abs(n.y) * 0.0 + 0.3, 0.5, 0.5))
        parts.append(p)
    for c in ((0.05, 0, 1.36), (0.62, 0.05, 1.28), (0.28, 0.02, 1.0)):
        f = B.prim('cyl', 'fl', loc=c, seg=7, r1=0.07, r2=0.05, depth=0.04)
        B.set_mat(f, mat('sflower', '#ffc23a')); paint(f, lambda co, n, i: (1.0, 0.8, 1.0)); parts.append(f)
    return merge(parts, name)


def drybush(name, seed):
    r = random.Random(seed)
    parts = []
    for i in range(14):
        a = r.random() * 6.28
        en = Vector((math.cos(a) * 0.5, math.sin(a) * 0.5, 0.45 + r.random() * 0.4))
        parts.append(limb('tw', (0, 0, 0), en, 0.025, 0.007, seed + i, m='sdead'))
        parts.append(limb('tw2', en * 0.6, en * 0.6 + Vector((r.uniform(-0.3, 0.3), r.uniform(-0.3, 0.3), 0.3)), 0.012, 0.004, seed + 40 + i, m='sdead'))
    for p in parts:
        wood_paint(p, r.random(), 1.0)
    return merge(parts, name)


# ---------------------------------------------------------------- détails de sol (non solides)

def pebbles(name, seed, n=7, R=0.35):
    r = random.Random(seed)
    parts = []
    for k in range(n):
        s = r.uniform(0.05, 0.12)
        o = hull_rock('pb', seed * 31 + k, (s * r.uniform(1, 1.5), s, s * r.uniform(0.5, 0.8)), npts=12, bevel=0.12)
        a = r.uniform(0, 6.28); d = R * math.sqrt(r.random())
        o.location = (math.cos(a) * d, math.sin(a) * d, 0); o.rotation_euler = (0, 0, r.uniform(0, 6.28))
        bpy.context.view_layer.update()
        parts.append(o)
    return merge(parts, name)


def rosette(name, seed, n=9, L=0.28, cell=3, m='sleaf'):
    """Petite plante en rosette (feuilles étalées au ras du sol)."""
    r = random.Random(seed)
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap'); col = bm.verts.layers.float_color.new('Col')
    u0, v0 = ATLAS[cell]
    for i in range(n):
        a = i / n * 6.2832 + r.uniform(-0.2, 0.2)
        d = Vector((math.cos(a), math.sin(a), 0)); sd = Vector((-math.sin(a), math.cos(a), 0))
        LL = L * r.uniform(0.8, 1.2)
        p0 = Vector((0, 0, 0.02)); p1 = d * LL + Vector((0, 0, LL * r.uniform(0.25, 0.6)))
        w = LL * 0.7
        vs = [bm.verts.new(v) for v in (p0 - sd * w * 0.3, p0 + sd * w * 0.3, p1 + sd * w * 0.5, p1 - sd * w * 0.5)]
        f = bm.faces.new(vs)
        for l, (uu, vv) in zip(f.loops, ((0.15, 0.02), (0.85, 0.02), (0.98, 0.98), (0.02, 0.98))):
            l[uvl].uv = (u0 + uu * 0.5, v0 + vv * 0.5)
        rv = r.random()
        for v in vs:
            v[col] = (0.5 + v.co.length / L * 0.5, rv, min(1, v.co.z / (L * 0.5)), 1)
    o = B.bm_to_obj(name, bm)
    B.shade_smooth(o)
    o.data.normals_split_custom_set_from_vertices([(Vector((v.co.x, v.co.y, 0)) * 0.5 + Vector((0, 0, 1))).normalized() for v in o.data.vertices])
    o.data.color_attributes.active_color = o.data.color_attributes['Col']
    B.set_mat(o, mat(m, '#3a6a22'))
    return o


def twig(name, seed):
    r = random.Random(seed)
    parts = [limb('tw', (-0.45, 0, 0.03), (0.45, 0.05, 0.05), 0.03, 0.012, seed, m='sbark', bend=(0, 0.08, 0.02))]
    parts.append(limb('tw2', (0.0, 0.02, 0.04), (0.18, 0.25, 0.05), 0.015, 0.006, seed + 1, m='sbark', bend=(0.02, 0, 0.02)))
    for p in parts:
        wood_paint(p, r.random(), 0.2)
    return merge(parts, name)


def succulent(name, seed):
    r = random.Random(seed)
    parts = []
    for k in range(14):
        a = k / 14 * 6.2832 * 2.0
        rad = 0.05 + k * 0.012
        lf = B.prim('ico', 'lf', size=(0.09, 0.035, 0.03), loc=(0, 0, 0), sub=2)
        tilt = 1.2 - k * 0.06
        lf.rotation_euler = (0, -tilt, a); lf.location = (math.cos(a) * rad, math.sin(a) * rad, 0.05)
        bpy.context.view_layer.update()
        B.shade_smooth(lf); B.set_mat(lf, mat('scactus'))
        paint(lf, lambda co, n, i, kk=k: (0.5, 0.4 + kk / 28, 0.5))
        parts.append(lf)
    return merge(parts, name)


# ---------------------------------------------------------------- catalogue

def build():
    """Renvoie la liste des objets (une racine par variante)."""
    out = []
    # rochers : blocs isolés, amas, bloc haut, dalle
    out.append(rock_cluster('rock', 3, (0.62, 0.55, 0.48), extra=2))
    out.append(rock_cluster('rock~1', 7, (0.7, 0.5, 0.62), extra=1))
    out.append(rock_cluster('rock~2', 11, (0.55, 0.6, 0.85), extra=2, spread=0.85))
    out.append(rock_cluster('rock~3', 17, (0.78, 0.62, 0.34), extra=3))
    out.append(rock_cluster('rock~4', 23, (0.6, 0.6, 0.6), extra=0))
    out.append(rock_cluster('rock~5', 29, (0.66, 0.48, 0.5), extra=3, spread=0.9))
    out.append(layered_rock('sandrock', 5, R=0.72, layers=4, H=0.9))
    out.append(layered_rock('sandrock~1', 9, R=0.66, layers=5, H=1.25))
    out.append(layered_rock('sandrock~2', 13, R=0.8, layers=3, H=0.6))
    # arbres feuillus : chêne rond, arbre haut, arbre étalé, bouleau
    out.append(oak('tree', 1, h=2.2, puffs=ring_puffs(1, 5, 0.95, 3.35, 1.05)))
    out.append(oak('tree~1', 2, h=2.6, puffs=[(0, 0, 3.0, 1.0, 0.95), (0.1, -0.1, 3.95, 0.92, 0.95), (-0.05, 0.08, 4.75, 0.7, 0.95), (0.45, 0.2, 3.35, 0.7, 0.9), (-0.42, -0.25, 3.5, 0.68, 0.9)]))
    out.append(oak('tree~2', 3, h=2.0, puffs=ring_puffs(3, 6, 1.35, 2.95, 0.95, sq=0.7)))
    out.append(oak('tree~3', 4, h=2.8, r_trunk=0.13, m_bark='sbirch', puffs=ring_puffs(4, 4, 0.7, 3.6, 0.78), per=48, card=0.8))
    out.append(pine('pine', 2, h=5.6, tiers=6, R=1.5))
    out.append(pine('pine~1', 6, h=6.4, tiers=7, R=1.25))
    out.append(pine('pine~2', 8, h=4.8, tiers=5, R=1.6))
    out.append(deadtree('deadtree', 3))
    out.append(deadtree('deadtree~1', 12, h=3.0))
    out.append(bush('bush', 4))
    out.append(bush('bush~1', 14, flowers='#fff4f8'))
    out.append(bush('bush~2', 24, berries=True))
    out.append(bush('bush~3', 34, flowers='#ffd23a', R=0.5))
    out.append(fern('fern', 5))
    out.append(fern('fern~1', 15, n=12, L=0.9))
    out.append(stump('stump', 6))
    out.append(log('log', 7))
    out.append(mushrooms('mushroom', 8))
    out.append(saguaro('cactus', 9))
    out.append(prickly('cactus~1', 19))
    out.append(drybush('drybush', 12))
    # détails
    out.append(pebbles('d_pebbles', 41))
    out.append(pebbles('d_pebbles~1', 43, n=5, R=0.25))
    out.append(rock_cluster('d_stone', 47, (0.2, 0.17, 0.13), extra=1, spread=1.1))
    out.append(rock_cluster('d_stone~1', 53, (0.26, 0.2, 0.18), extra=0))
    out.append(rosette('d_plant', 61))
    out.append(rosette('d_plant~1', 67, n=7, L=0.38, cell=0))
    out.append(fern('d_fern', 71, n=7, L=0.45))
    out.append(mushrooms('d_mush', 73))
    out.append(twig('d_twig', 79))
    out.append(succulent('d_succ', 83))
    return out
