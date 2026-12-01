"""Décors (Blender) → client/public/models/props.glb. Chaque objet racine porte le nom du type de décor du jeu.
Les matériaux sont seulement nommés : le jeu y associe ses textures PBR (client/public/tex) et ses shaders (vent)."""
import os
import sys
import math
import random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler, noise
import blib as B
import bake as K

B.reset()
MATS = {}


def mat(name, col='#888888'):
    if name not in MATS:
        MATS[name] = B.mat_principled(name, B.srgb(col), 0.8)
    return MATS[name]


def uv_world(o, tile=1.0):
    """UV par projection cubique à l'échelle du monde (1 unité UV = `tile` mètres)."""
    me = o.data
    if not me.uv_layers:
        me.uv_layers.new()
    uv = me.uv_layers.active.data
    for p in me.polygons:
        n = p.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if ax == 0:
                u, v = co.y, co.z
            elif ax == 1:
                u, v = co.x, co.z
            else:
                u, v = co.x, co.y
            uv[li].uv = (u / tile, v / tile)


def uv_cyl(o, tile=1.0, axis_center=(0, 0)):
    """UV cylindrique (troncs) : u = angle × périmètre, v = hauteur."""
    me = o.data
    if not me.uv_layers:
        me.uv_layers.new()
    uv = me.uv_layers.active.data
    for p in me.polygons:
        ang = [math.atan2(me.vertices[me.loops[li].vertex_index].co.y - axis_center[1], me.vertices[me.loops[li].vertex_index].co.x - axis_center[0]) for li in p.loop_indices]
        ref = ang[0]
        for k, li in enumerate(p.loop_indices):
            co = me.vertices[me.loops[li].vertex_index].co
            a = ang[k]
            while a - ref > math.pi:
                a -= 2 * math.pi
            while a - ref < -math.pi:
                a += 2 * math.pi
            uv[li].uv = (a / (2 * math.pi) * 1.2 / tile * 1.0, co.z / tile)


def put(o, m, tile=1.0, mode='world'):
    B.set_mat(o, m)
    if mode == 'world':
        uv_world(o, tile)
    elif mode == 'cyl':
        uv_cyl(o, tile)
    return o


def branch(name, a, b, ra, rb, seg=8, rings=6, wobble=0.0, seed=0):
    """Branche/tronc effilé avec légère ondulation."""
    a = Vector(a); b = Vector(b)
    pts = []
    for i in range(rings + 1):
        t = i / rings
        p = a.lerp(b, t)
        if wobble:
            p += Vector((noise.noise(Vector((t * 3, seed, 0))), noise.noise(Vector((seed, t * 3, 1))), 0)) * wobble * math.sin(t * math.pi)
        pts.append((p, ra + (rb - ra) * t))
    bm = bmesh.new()
    rows = []
    for k, (p, r) in enumerate(pts):
        d = (pts[min(k + 1, len(pts) - 1)][0] - pts[max(k - 1, 0)][0]).normalized()
        q = Vector((0, 0, 1)).rotation_difference(d)
        ring = []
        for i in range(seg):
            ang = i / seg * 2 * math.pi
            ring.append(bm.verts.new(p + q @ Vector((math.cos(ang) * r, math.sin(ang) * r, 0))))
        rows.append(ring)
    for r0, r1 in zip(rows[:-1], rows[1:]):
        for i in range(seg):
            bm.faces.new((r0[i], r0[(i + 1) % seg], r1[(i + 1) % seg], r1[i]))
    bm.faces.new(list(reversed(rows[0])))
    c = bm.verts.new(pts[-1][0] + (pts[-1][0] - pts[-2][0]).normalized() * pts[-1][1])
    for i in range(seg):
        bm.faces.new((rows[-1][i], rows[-1][(i + 1) % seg], c))
    o = B.bm_to_obj(name, bm)
    B.shade_smooth(o)
    return o


def cards(name, centers, count, size, m, rnd, normal_from=None, droop=0.0, tilt=1.0):
    """Cartes de feuillage : quadrilatères orientés au hasard autour de centres (x, y, z, rayon)."""
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('UVMap')
    normals = []
    for (cx, cy, cz, cr, *rest) in centers:
        sy = rest[0] if rest else 1.0
        for _ in range(count):
            d = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1) * sy)).normalized()
            p = Vector((cx, cy, cz)) + d * cr * (0.55 + 0.45 * rnd.random())
            s = size * (0.75 + 0.5 * rnd.random())
            # orientation : face vers l'extérieur, inclinaison aléatoire
            z = (d + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))) * tilt).normalized()
            x = z.cross(Vector((0, 0, 1)))
            if x.length < 1e-3:
                x = Vector((1, 0, 0))
            x.normalize()
            y = x.cross(z).normalized()
            rot = rnd.uniform(0, 6.28)
            xr = x * math.cos(rot) + y * math.sin(rot); yr = -x * math.sin(rot) + y * math.cos(rot)
            vs = [bm.verts.new(p + (xr * u + yr * v) * s * 0.5 + Vector((0, 0, -droop * s * (v + 1) * 0.5 if False else 0))) for (u, v) in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            f = bm.faces.new(vs)
            for l, (u, v) in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
                l[uvl].uv = (u, v)
            nrm = (p - Vector(normal_from if normal_from else (cx, cy, cz))).normalized()
            normals += [nrm] * 4
    o = B.bm_to_obj(name, bm)
    me = o.data
    B.shade_smooth(o)
    # normales « sphériques » : éclairage doux du feuillage
    loop_normals = []
    for p in me.polygons:
        for li in p.loop_indices:
            vi = me.loops[li].vertex_index
            loop_normals.append(normals[vi])
    me.normals_split_custom_set(loop_normals)
    B.set_mat(o, m)
    return o


def rock(name, size, seed, flat=0.6, m='rock'):
    o = B.prim('ico', name, size=(size, size, size * flat), sub=4)
    t1 = bpy.data.textures.new('rv%d' % seed, 'VORONOI'); t1.noise_scale = size * 0.6
    d = o.modifiers.new('d', 'DISPLACE'); d.texture = t1; d.strength = size * 0.35; d.mid_level = 0.5
    t2 = bpy.data.textures.new('rc%d' % seed, 'CLOUDS'); t2.noise_scale = size * 0.3; t2.noise_depth = 3
    d2 = o.modifiers.new('d2', 'DISPLACE'); d2.texture = t2; d2.strength = size * 0.12
    B.apply_mods(o)
    B.deform(o, lambda v: Vector((v.x, v.y, max(v.z, -size * flat * 0.15))))
    B.decimate_to(o, 900)
    B.shade_smooth(o)
    # mousse sur le dessus
    me = o.data
    me.materials.append(mat(m, '#888888'))
    me.materials.append(mat('moss', '#4a6a2a'))
    for p in me.polygons:
        p.material_index = 1 if (p.normal.z > 0.72 and m == 'rock' and p.center.z > size * flat * 0.35) else 0
    uv_world(o, 1.2)
    return o


def finish(name, objs):
    o = K.join_with_mats(objs, name)
    return o


OUT = []
rnd = random.Random(7)

# ---------------- arbres
def tree(name, h=4.6, seed=1, autumn=False):
    r = random.Random(seed)
    parts = [put(branch('trunk', (0, 0, -0.1), (0.05, 0.02, h * 0.62), 0.24, 0.12, seg=10, rings=8, wobble=0.12, seed=seed), mat('bark', '#5a4530'), 1.0, 'cyl')]
    # racines
    for i in range(5):
        a = i / 5 * 6.28 + r.random()
        parts.append(put(branch('root', (0, 0, 0.35), (math.cos(a) * 0.6, math.sin(a) * 0.6, -0.05), 0.12, 0.04, seg=6, rings=3), mat('bark'), 1.0, 'cyl'))
    tops = []
    for i in range(5):
        a = i / 5 * 6.28 + r.random() * 0.8
        st = Vector((0.03, 0.0, h * (0.45 + 0.08 * i)))
        en = st + Vector((math.cos(a) * 1.1, math.sin(a) * 1.1, 0.9 + r.random() * 0.6))
        parts.append(put(branch('br', st, en, 0.09, 0.03, seg=6, rings=4, wobble=0.15, seed=seed + i), mat('bark'), 1.0, 'cyl'))
        tops.append((en.x, en.y, en.z + 0.3, 0.95 + r.random() * 0.3, 0.75))
    tops.append((0.0, 0.0, h * 0.95, 1.4, 0.7))
    tops.append((0.2, -0.3, h * 0.78, 1.2, 0.7))
    parts.append(cards('leaves', tops, 22, 1.05, mat('deadleaves' if autumn else 'leaves', '#4a7a2a'), r, normal_from=(0, 0, h * 0.75)))
    return finish(name, parts)

OUT.append(tree('tree', 4.6, 1))

def pine(name, h=6.0, seed=2):
    r = random.Random(seed)
    parts = [put(branch('trunk', (0, 0, -0.1), (0, 0, h), 0.2, 0.03, seg=9, rings=6, wobble=0.05, seed=seed), mat('bark'), 1.0, 'cyl')]
    bm_objs = []
    layers = 9
    for L in range(layers):
        t = L / layers
        z = h * (0.22 + 0.76 * t)
        rad = 1.6 * (1 - t) ** 0.9 + 0.25
        n = int(9 - 4 * t)
        for k in range(n):
            a = k / n * 6.28 + r.random() * 0.5 + L
            # carte d'aiguilles : du tronc vers l'extérieur, en pente vers le bas
            bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
            d = Vector((math.cos(a), math.sin(a), -0.45))
            side = Vector((-math.sin(a), math.cos(a), 0)) * rad * 0.42
            p0 = Vector((0, 0, z + 0.15)); p1 = p0 + d * rad
            vs = [bm.verts.new(v) for v in (p0 - side * 0.3, p0 + side * 0.3, p1 + side, p1 - side)]
            f = bm.faces.new(vs)
            for l, uvv in zip(f.loops, ((0.35, 0), (0.65, 0), (1, 1), (0, 1))):
                l[uvl].uv = uvv
            bm_objs.append(B.bm_to_obj('pc', bm))
    pc = K.join_with_mats(bm_objs, 'pinecards') if False else None
    j = B.join(bm_objs, 'pinecards')
    me = j.data
    B.shade_smooth(j)
    ln = []
    for p in me.polygons:
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            ln.append((Vector((co.x, co.y, 0)) * 1.0 + Vector((0, 0, 0.8))).normalized())
    me.normals_split_custom_set(ln)
    B.set_mat(j, mat('pine', '#2a4a22'))
    parts.append(j)
    return finish(name, parts)

OUT.append(pine('pine'))

def deadtree(name, seed=3):
    r = random.Random(seed)
    parts = [put(branch('trunk', (0, 0, -0.1), (0.1, 0.05, 3.6), 0.22, 0.08, seg=9, rings=8, wobble=0.2, seed=seed), mat('deadbark', '#4a4038'), 1.0, 'cyl')]
    for i in range(6):
        a = i / 6 * 6.28 + r.random()
        st = Vector((0.05, 0.02, 1.6 + i * 0.32))
        en = st + Vector((math.cos(a) * 1.2, math.sin(a) * 1.2, 0.5 + r.random() * 0.9))
        parts.append(put(branch('br', st, en, 0.08, 0.015, seg=6, rings=5, wobble=0.25, seed=seed + i), mat('deadbark'), 1.0, 'cyl'))
        en2 = en + Vector((r.uniform(-0.5, 0.5), r.uniform(-0.5, 0.5), 0.5))
        parts.append(put(branch('tw', en, en2, 0.03, 0.008, seg=5, rings=3, wobble=0.1, seed=seed + i + 9), mat('deadbark'), 1.0, 'cyl'))
    return finish(name, parts)

OUT.append(deadtree('deadtree'))

def bush(name, seed=4, berries=True):
    r = random.Random(seed)
    parts = [cards('bushleaves', [(0.0, 0.0, 0.45, 0.6, 0.7), (0.4, 0.15, 0.35, 0.45, 0.7), (-0.35, -0.1, 0.35, 0.45, 0.7)], 26, 0.7, mat('bushleaves', '#3a5a22'), r, normal_from=(0, 0, 0.1))]
    for i in range(5):
        a = i / 5 * 6.28
        parts.append(put(branch('st', (0, 0, 0), (math.cos(a) * 0.4, math.sin(a) * 0.4, 0.6), 0.03, 0.01, seg=5, rings=2), mat('bark'), 1.0, 'cyl'))
    if berries:
        for i in range(10):
            a = r.random() * 6.28; rr = 0.5 + r.random() * 0.2
            b = B.prim('sphere', 'berry', size=(0.035,) * 3, loc=(math.cos(a) * rr, math.sin(a) * rr, 0.35 + r.random() * 0.4), seg=8, rings=6)
            B.set_mat(b, mat('berry', '#a01818'))
            parts.append(b)
    return finish(name, parts)

OUT.append(bush('bush'))

def fern(name, seed=5):
    r = random.Random(seed)
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
    for i in range(9):
        a = i / 9 * 6.28 + r.random() * 0.3
        L = 0.75 + r.random() * 0.25
        d = Vector((math.cos(a), math.sin(a), 0)); sd = Vector((-math.sin(a), math.cos(a), 0)) * 0.2
        # fronde arquée en 3 segments
        pts = [Vector((0, 0, 0.02)), d * L * 0.35 + Vector((0, 0, 0.32)), d * L * 0.7 + Vector((0, 0, 0.36)), d * L + Vector((0, 0, 0.18))]
        rows = []
        for k, pnt in enumerate(pts):
            w = 0.2 * math.sin(min(1, (k + 0.3) / 3) * math.pi) + 0.02
            rows.append((bm.verts.new(pnt - sd * w / 0.2), bm.verts.new(pnt + sd * w / 0.2), k / 3))
        for (a0, b0, v0), (a1, b1, v1) in zip(rows[:-1], rows[1:]):
            f = bm.faces.new((a0, b0, b1, a1))
            for l, uvv in zip(f.loops, ((0, v0), (1, v0), (1, v1), (0, v1))):
                l[uvl].uv = uvv
    o = B.bm_to_obj('fern', bm)
    B.shade_smooth(o)
    me = o.data
    me.normals_split_custom_set([Vector((0, 0, 1))] * len(me.loops))
    B.set_mat(o, mat('fern', '#3a6a22'))
    return finish(name, [o])

OUT.append(fern('fern'))

# ---------------- rochers
OUT.append(finish('rock', [rock('r1', 0.62, 3), rock('r2', 0.32, 5)]))
OUT[-1].data.transform(Matrix.Identity(4))
r2 = bpy.data.objects.get('rock')
for v in r2.data.vertices:
    pass
OUT.append(finish('sandrock', [rock('s1', 0.68, 9, 0.55, 'sandrock'), rock('s2', 0.3, 11, 0.6, 'sandrock')]))

# déplace le petit rocher à côté du grand
for name, off in (('rock', (0.55, 0.3, 0)), ('sandrock', (-0.6, 0.2, 0))):
    o = bpy.data.objects[name]
    pass

# ---------------- bois
def stump(name):
    parts = [put(branch('st', (0, 0, -0.05), (0, 0, 0.42), 0.42, 0.38, seg=14, rings=3, wobble=0.04), mat('bark'), 1.0, 'cyl')]
    for i in range(5):
        a = i / 5 * 6.28 + 0.4
        parts.append(put(branch('root', (0, 0, 0.25), (math.cos(a) * 0.75, math.sin(a) * 0.75, -0.05), 0.15, 0.05, seg=6, rings=3), mat('bark'), 1.0, 'cyl'))
    top = B.prim('cyl', 'top', loc=(0, 0, 0.43), seg=20, r1=0.37, r2=0.37, depth=0.02)
    put(top, mat('stumptop', '#a88a5a'), 0.8)
    parts.append(top)
    return finish(name, parts)

OUT.append(stump('stump'))

def log(name):
    o = B.prim('cyl', 'lg', loc=(0, 0, 0.3), rot=(0, math.pi / 2, 0), seg=14, r1=0.3, r2=0.28, depth=2.2)
    B.shade_smooth(o)
    put(o, mat('bark'), 1.0, 'world')
    m = rock('lm', 0.25, 13)
    m.location = (0.3, 0.05, 0.52); m.scale = (1.6, 1.0, 0.35)
    m.data.materials.clear(); m.data.materials.append(mat('moss'))
    for p in m.data.polygons:
        p.material_index = 0
    return finish(name, [o, m])

OUT.append(log('log'))

def mushroom(name):
    parts = []
    for (x, y, h, r) in ((0, 0, 0.3, 0.22), (0.3, 0.2, 0.2, 0.15), (-0.2, 0.25, 0.14, 0.1)):
        st = B.prim('cyl', 'stem', loc=(x, y, h / 2), seg=10, r1=r * 0.3, r2=r * 0.25, depth=h)
        B.set_mat(st, mat('stem', '#e8dcc0')); parts.append(st)
        cap = B.prim('sphere', 'cap', size=(r, r, r * 0.55), loc=(x, y, h), seg=16, rings=8)
        B.delete_verts(cap, lambda v, h=h: v.z < h - 0.01)
        B.shade_smooth(cap)
        B.set_mat(cap, mat('mushcap', '#a8221a')); parts.append(cap)
        for k in range(6):
            a = k / 6 * 6.28 + x
            sp = B.prim('sphere', 'spot', size=(r * 0.12, r * 0.12, r * 0.05), loc=(x + math.cos(a) * r * 0.55, y + math.sin(a) * r * 0.55, h + r * 0.4), seg=6, rings=4)
            B.set_mat(sp, mat('spot', '#f0ead8')); parts.append(sp)
    return finish(name, parts)

OUT.append(mushroom('mushroom'))

def crate(name):
    parts = [put(B.prim('cube', 'c', size=(0.44, 0.44, 0.44), loc=(0, 0, 0.45)), mat('wood', '#7a5532'), 0.9)]
    for z in (0.06, 0.84):
        for (sx, sy) in ((0.47, 0.05), (0.05, 0.47)):
            for s in (-1, 1):
                e = B.prim('cube', 'e', size=(sx, sy, 0.05), loc=(s * (0.44 if sx < 0.1 else 0), s * (0.44 if sy < 0.1 else 0), z))
                put(e, mat('wooddark', '#5a3a22'), 0.9); parts.append(e)
    for s in (-1, 1):
        for s2 in (-1, 1):
            e = B.prim('cube', 'p', size=(0.05, 0.05, 0.45), loc=(s * 0.44, s2 * 0.44, 0.45))
            put(e, mat('wooddark'), 0.9); parts.append(e)
    return finish(name, parts)

OUT.append(crate('crate'))

def barrel(name):
    b = B.prim('cyl', 'b', loc=(0, 0, 0.45), seg=24, r1=0.34, r2=0.34, depth=0.9)
    B.shade_smooth(b)
    put(b, mat('paint_red'), 1.2, 'cyl')
    parts = [b]
    for z in (0.08, 0.32, 0.58, 0.82):
        t = B.torus('rib', 0.345, 0.015, loc=(0, 0, z), seg=28, rings=6)
        B.shade_smooth(t); put(t, mat('paint_red'), 1.2, 'cyl'); parts.append(t)
    cap = B.prim('cyl', 'cap', loc=(0, 0, 0.905), seg=24, r1=0.3, r2=0.3, depth=0.01)
    put(cap, mat('metal', '#3a3a3a'), 1.0); parts.append(cap)
    return finish(name, parts)

OUT.append(barrel('barrel'))

# ---------------- cimetière
def grave(name):
    slab = B.prim('cube', 's', size=(0.38, 0.09, 0.42), loc=(0, 0, 0.42))
    top = B.prim('cyl', 't', loc=(0, 0, 0.84), rot=(math.pi / 2, 0, 0), seg=24, r1=0.38, r2=0.38, depth=0.18)
    o = B.union_remesh([slab, top], 'gs', voxel=0.015, smooth=0.3, smooth_iter=2)
    B.delete_verts(o, lambda v: v.z < -0.01)
    B.decimate_to(o, 500)
    put(o, mat('concrete', '#8a8a84'), 0.8)
    base = B.prim('cube', 'b', size=(0.48, 0.16, 0.08), loc=(0, 0, 0.06))
    put(base, mat('concrete'), 0.8)
    mound = B.prim('sphere', 'm', size=(0.45, 0.9, 0.14), loc=(0, -0.95, 0.0), seg=16, rings=8)
    B.delete_verts(mound, lambda v: v.z < -0.02)
    put(mound, mat('soil', '#4a3a2a'), 1.0)
    return finish(name, [o, base, mound])

OUT.append(grave('grave'))

def cross(name):
    a = B.prim('cube', 'a', size=(0.08, 0.08, 0.7), loc=(0, 0, 0.7))
    b = B.prim('cube', 'b', size=(0.36, 0.08, 0.08), loc=(0, 0, 1.02))
    o = B.union_remesh([a, b], 'cr', voxel=0.012, smooth=0.3, smooth_iter=2)
    B.decimate_to(o, 400)
    put(o, mat('concrete'), 0.8)
    mound = B.prim('sphere', 'm', size=(0.35, 0.7, 0.1), loc=(0, -0.7, 0.0), seg=14, rings=6)
    B.delete_verts(mound, lambda v: v.z < -0.02)
    put(mound, mat('soil'), 1.0)
    return finish(name, [o, mound])

OUT.append(cross('cross'))

def coffin(name):
    bm = bmesh.new()
    prof = [(-1.0, 0.18), (-0.55, 0.3), (1.0, 0.2)]
    rows = []
    for z in (0.0, 0.34):
        ring = [bm.verts.new((x, y, z)) for (x, y) in [(prof[0][0], -prof[0][1]), (prof[1][0], -prof[1][1]), (prof[2][0], -prof[2][1]), (prof[2][0], prof[2][1]), (prof[1][0], prof[1][1]), (prof[0][0], prof[0][1])]]
        rows.append(ring)
    for i in range(6):
        bm.faces.new((rows[0][i], rows[0][(i + 1) % 6], rows[1][(i + 1) % 6], rows[1][i]))
    bm.faces.new(list(reversed(rows[0]))); bm.faces.new(rows[1])
    o = B.bm_to_obj('cf', bm)
    o.data.transform(Matrix.Scale(0.95, 4))
    put(o, mat('wooddark'), 0.9)
    return finish(name, [o])

OUT.append(coffin('coffin'))

def pumpkin(name):
    o = B.prim('sphere', 'p', size=(0.32, 0.32, 0.25), loc=(0, 0, 0.25), seg=32, rings=16)
    B.deform(o, lambda v: Vector((v.x, v.y, v.z)) * (1 - 0.06 * (0.5 + 0.5 * math.cos(8 * math.atan2(v.y, v.x)))) + Vector((0, 0, 0.25 * 0.06 * 0)))
    B.shade_smooth(o)
    put(o, mat('pumpkin', '#d0661a'), 1.0)
    st = put(branch('stem', (0, 0, 0.48), (0.03, 0.02, 0.6), 0.04, 0.02, seg=6, rings=2), mat('stem2', '#4a5a22'), 1.0)
    face = []
    for (x, z, w, h) in ((-0.1, 0.3, 0.07, 0.07), (0.1, 0.3, 0.07, 0.07), (0, 0.18, 0.2, 0.05)):
        f = B.prim('cube', 'f', size=(w / 2, 0.01, h / 2), loc=(x, -0.305, z), rot=(0, 0.785 if h == w else 0, 0))
        B.set_mat(f, mat('pumpface', '#ffcc55')); face.append(f)
    return finish(name, [o, st] + face)

OUT.append(pumpkin('pumpkin'))

# ---------------- désert
def cactus(name):
    parts = [B.capsule('c', (0, 0, 0), (0, 0, 1.85), 0.2, 0.18, seg=12, rings=4)]
    parts.append(B.capsule('a1', (0, 0, 0.9), (-0.45, 0, 0.95), 0.12, seg=10, rings=3))
    parts.append(B.capsule('a2', (-0.45, 0, 0.95), (-0.45, 0, 1.45), 0.12, seg=10, rings=3))
    parts.append(B.capsule('a3', (0, 0, 1.15), (0.38, 0, 1.2), 0.11, seg=10, rings=3))
    parts.append(B.capsule('a4', (0.38, 0, 1.2), (0.38, 0, 1.6), 0.11, seg=10, rings=3))
    o = B.union_remesh(parts, 'cactus', voxel=0.025, smooth=0.5, smooth_iter=3)
    B.delete_verts(o, lambda v: v.z < -0.05)
    # côtes verticales
    B.deform(o, lambda v: v + Vector((v.x, v.y, 0)).normalized() * 0.012 * math.cos(16 * math.atan2(v.y, v.x)) if Vector((v.x, v.y)).length > 0.05 else v)
    B.decimate_to(o, 1500)
    put(o, mat('cactus', '#3a6a2a'), 0.8, 'cyl')
    fl = B.prim('sphere', 'fl', size=(0.06, 0.06, 0.04), loc=(0, 0, 2.03), seg=8, rings=6)
    B.set_mat(fl, mat('flower', '#e0507a'))
    return finish(name, [o, fl])

OUT.append(cactus('cactus'))

def skull(name):
    c = B.prim('sphere', 'c', size=(0.16, 0.2, 0.14), loc=(0, 0, 0.12))
    s = B.prim('sphere', 'sn', size=(0.08, 0.2, 0.07), loc=(0, -0.2, 0.08))
    o = B.union_remesh([c, s], 'sk', voxel=0.012, smooth=0.4, smooth_iter=3)
    B.delete_verts(o, lambda v: v.z < 0.0)
    B.decimate_to(o, 600)
    B.set_mat(o, mat('bone', '#d8ccb0'))
    parts = [o]
    for sx in (-1, 1):
        h = branch('horn', (sx * 0.14, 0.02, 0.17), (sx * 0.42, -0.06, 0.32), 0.04, 0.008, seg=6, rings=4)
        B.set_mat(h, mat('bone')); parts.append(h)
        e = B.prim('sphere', 'eye', size=(0.035,) * 3, loc=(sx * 0.07, -0.13, 0.17), seg=8, rings=6)
        B.set_mat(e, mat('black', '#151210')); parts.append(e)
    return finish(name, parts)

OUT.append(skull('skull'))

def twigball(name, n=55, R=0.42, seed=8):
    r = random.Random(seed)
    parts = []
    for i in range(n):
        a = Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1))).normalized() * R * (0.6 + 0.4 * r.random())
        b = Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1))).normalized() * R * (0.6 + 0.4 * r.random())
        parts.append(branch('tw', a + Vector((0, 0, R)), b + Vector((0, 0, R)), 0.012, 0.006, seg=4, rings=3, wobble=0.08, seed=i))
    o = B.join(parts, 'tb')
    B.set_mat(o, mat('straw', '#8a6a42'))
    return finish(name, [o])

OUT.append(twigball('tumbleweed'))

def drybush(name, seed=12):
    r = random.Random(seed)
    parts = []
    for i in range(14):
        a = r.random() * 6.28
        en = Vector((math.cos(a) * 0.5, math.sin(a) * 0.5, 0.5 + r.random() * 0.4))
        parts.append(branch('tw', (0, 0, 0), en, 0.025, 0.006, seg=5, rings=4, wobble=0.12, seed=i))
        parts.append(branch('tw2', en * 0.6, en * 0.6 + Vector((r.uniform(-0.3, 0.3), r.uniform(-0.3, 0.3), 0.3)), 0.012, 0.004, seg=4, rings=2))
    o = B.join(parts, 'db')
    B.set_mat(o, mat('straw'))
    return finish(name, [o])

OUT.append(drybush('drybush'))

# ---------------- ville
def car(name):
    L, W = 3.7, 1.66
    # profil (x le long de la voiture, vers l'avant -Y) : sections (y, z_bas, z_haut, demi-largeur)
    secs = [(-1.85, 0.32, 0.72, 0.78), (-1.6, 0.25, 0.82, 0.82), (-0.9, 0.22, 0.9, 0.83), (-0.55, 0.22, 1.38, 0.8), (0.55, 0.22, 1.42, 0.8), (1.0, 0.22, 0.98, 0.83), (1.65, 0.25, 0.88, 0.82), (1.88, 0.33, 0.76, 0.78)]
    bm = bmesh.new()
    rows = []
    for (y, z0, z1, hw) in secs:
        top_w = hw * (0.78 if z1 > 1.2 else 0.95)
        ring = [bm.verts.new(v) for v in ((-hw, y, z0), (hw, y, z0), (hw, y, (z0 + z1) / 2 + 0.05), (top_w, y, z1), (-top_w, y, z1), (-hw, y, (z0 + z1) / 2 + 0.05))]
        rows.append(ring)
    for r0, r1 in zip(rows[:-1], rows[1:]):
        for i in range(6):
            bm.faces.new((r0[i], r1[i], r1[(i + 1) % 6], r0[(i + 1) % 6]))
    bm.faces.new(rows[0]); bm.faces.new(list(reversed(rows[-1])))
    body = B.bm_to_obj('body', bm)
    sub = body.modifiers.new('s', 'SUBSURF'); sub.levels = 2
    B.apply_mods(body)
    B.shade_smooth(body)
    body.data.transform(Matrix.Rotation(math.pi, 4, 'Z'))
    body.data.materials.append(mat('carbody', '#a02020'))
    body.data.materials.append(mat('glass', '#101820'))
    for p in body.data.polygons:
        c = p.center
        win = c.z > 0.98 and c.z < 1.33 and abs(c.y) < 1.0
        p.material_index = 1 if win else 0
    uv_world(body, 1.0)
    parts = [body]
    for (x, y) in ((-0.74, 1.22), (0.74, 1.22), (-0.74, -1.2), (0.74, -1.2)):
        t = B.prim('cyl', 'tire', loc=(x, y, 0.32), rot=(0, math.pi / 2, 0), seg=18, r1=0.32, r2=0.32, depth=0.22)
        B.shade_smooth(t); B.set_mat(t, mat('rubber', '#151515')); parts.append(t)
        rm = B.prim('cyl', 'rim', loc=(x + (0.115 if x > 0 else -0.115), y, 0.32), rot=(0, math.pi / 2, 0), seg=12, r1=0.18, r2=0.18, depth=0.01)
        B.set_mat(rm, mat('chrome', '#b0b4b8')); parts.append(rm)
    for s in (-1, 1):
        hl = B.prim('cube', 'hl', size=(0.14, 0.02, 0.06), loc=(s * 0.55, -1.86, 0.7))
        B.set_mat(hl, mat('headlight', '#f0f0e0')); parts.append(hl)
        tl = B.prim('cube', 'tl', size=(0.14, 0.02, 0.05), loc=(s * 0.55, 1.88, 0.72))
        B.set_mat(tl, mat('taillight', '#a01010')); parts.append(tl)
    bump = B.prim('cube', 'bp', size=(0.82, 0.05, 0.07), loc=(0, -1.9, 0.38)); B.set_mat(bump, mat('metal', '#2a2a2a')); parts.append(bump)
    bump2 = B.prim('cube', 'bp2', size=(0.82, 0.05, 0.07), loc=(0, 1.92, 0.38)); B.set_mat(bump2, mat('metal')); parts.append(bump2)
    return finish(name, parts)

OUT.append(car('car'))

def hydrant(name):
    parts = [put(B.prim('cyl', 'b', loc=(0, 0, 0.3), seg=16, r1=0.12, r2=0.11, depth=0.55), mat('paint_red'), 0.6, 'cyl')]
    top = B.prim('sphere', 't', size=(0.12, 0.12, 0.09), loc=(0, 0, 0.58), seg=16, rings=8); put(top, mat('paint_red'), 0.6); parts.append(top)
    for s in (-1, 1):
        n = B.prim('cyl', 'n', loc=(s * 0.15, 0, 0.42), rot=(0, math.pi / 2, 0), seg=10, r1=0.05, r2=0.05, depth=0.1); put(n, mat('paint_red'), 0.6); parts.append(n)
    base = B.prim('cyl', 'bs', loc=(0, 0, 0.03), seg=16, r1=0.16, r2=0.16, depth=0.06); put(base, mat('paint_red'), 0.6); parts.append(base)
    return finish(name, parts)

OUT.append(hydrant('hydrant'))

def trash(name):
    b = B.prim('cyl', 'b', loc=(0, 0, 0.42), seg=20, r1=0.3, r2=0.34, depth=0.84); B.shade_smooth(b); put(b, mat('paint_green'), 1.0, 'cyl')
    lid = B.prim('cyl', 'l', loc=(0, 0, 0.87), seg=20, r1=0.36, r2=0.3, depth=0.08); B.shade_smooth(lid); put(lid, mat('metal'), 1.0)
    bags = [rock('bag', 0.22, 21, 0.7, 'trashbag')]
    bags[0].location = (0.45, 0.25, 0.12)
    for p in bags[0].data.polygons:
        p.material_index = 0
    return finish(name, [b, lid] + bags)

OUT.append(trash('trash'))

def cone(name):
    c = B.prim('cyl', 'c', loc=(0, 0, 0.36), seg=18, r1=0.17, r2=0.03, depth=0.66)
    B.shade_smooth(c)
    c.data.materials.append(mat('cone', '#e0601a')); c.data.materials.append(mat('conewhite', '#e8e8e8'))
    for p in c.data.polygons:
        p.material_index = 1 if 0.4 < p.center.z < 0.5 or 0.22 < p.center.z < 0.3 else 0
    base = B.prim('cube', 'b', size=(0.24, 0.24, 0.025), loc=(0, 0, 0.025)); B.set_mat(base, mat('cone'))
    return finish(name, [c, base])

OUT.append(cone('cone'))

def lamp(name):
    pole = put(B.prim('cyl', 'p', loc=(0, 0, 2.2), seg=12, r1=0.06, r2=0.08, depth=4.4), mat('metal'), 1.0, 'cyl')
    base = put(B.prim('cyl', 'b', loc=(0, 0, 0.2), seg=12, r1=0.14, r2=0.17, depth=0.4), mat('metal'), 1.0, 'cyl')
    arm = branch('arm', (0, 0, 4.3), (0, -0.75, 4.42), 0.04, 0.035, seg=6, rings=3)
    B.set_mat(arm, mat('metal'))
    head = B.prim('cube', 'h', size=(0.16, 0.3, 0.06), loc=(0, -0.85, 4.4)); B.set_mat(head, mat('metal'))
    bulb = B.prim('cube', 'bl', size=(0.12, 0.24, 0.015), loc=(0, -0.85, 4.33)); B.set_mat(bulb, mat('lampbulb', '#fff0c0'))
    return finish(name, [pole, base, arm, head, bulb])

OUT.append(lamp('lamp'))

def dumpster(name):
    b = B.prim('cube', 'b', size=(1.0, 0.65, 0.5), loc=(0, 0, 0.6)); put(b, mat('paint_green'), 1.0)
    lid = B.prim('cube', 'l', size=(1.04, 0.7, 0.04), loc=(0, 0.02, 1.13), rot=(0.06, 0, 0)); put(lid, mat('paint_green'), 1.0)
    parts = [b, lid]
    for (x, y) in ((-0.85, -0.5), (0.85, -0.5), (-0.85, 0.5), (0.85, 0.5)):
        w = B.prim('cyl', 'w', loc=(x, y, 0.06), rot=(0, math.pi / 2, 0), seg=10, r1=0.06, r2=0.06, depth=0.05); B.set_mat(w, mat('rubber')); parts.append(w)
    bag = rock('bag', 0.24, 31, 0.7, 'trashbag'); bag.location = (0.9, -0.75, 0.15); parts.append(bag)
    return finish(name, parts)

OUT.append(dumpster('dumpster'))

# déplacements des petits éléments (rochers secondaires)
for nm, sel, off in (('rock', 'small', (0.5, 0.35, 0)), ('sandrock', 'small', (-0.6, 0.25, 0))):
    pass

B.export_glb(os.path.join(B.MODELS, 'props.glb'), OUT, anim=False)
print('props', len(OUT), sum(len(p.vertices) - 2 for o in OUT for p in o.data.polygons), 'triangles')
if os.environ.get('PREVIEW'):
    for i, o in enumerate(OUT):
        o.location = ((i % 7) * 5.0, (i // 7) * 5.0, 0)
    B.preview(os.environ['PREVIEW'] + 'props.jpg', target=(15, 7.5, 0.8), dist=30, el=35, az=-10, res=(1400, 900), samples=12, lens=40)
