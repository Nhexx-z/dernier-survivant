"""Habillage sans interpénétration.

Chaque vêtement est une COUCHE décalée de la peau (copie de la surface du corps, coupée par des plans, poussée
le long des normales). Les couches successives sont de plus en plus épaisses (pantalon < veste < gilet) et
reprennent les poids de peau du corps : elles se déforment exactement comme lui et ne peuvent pas le traverser.
Les accessoires (sangles, ceinture, écharpe, bonnet…) sont posés sur la surface par lancers de rayons."""
import math
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix, Quaternion, noise
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
import blib as B


# ---------------------------------------------------------------- outils

def bm_of(o, keep_weights=False):
    bm = bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    if not keep_weights:
        # les poids de la source n'ont pas de sens pour la nouvelle pièce (ils seront recopiés proprement)
        dl = bm.verts.layers.deform.active
        if dl is not None:
            bm.verts.layers.deform.remove(dl)
    return bm


def bvh_of(objs):
    bm = bmesh.new()
    for o in objs:
        me = o.data.copy(); me.transform(o.matrix_world); bm.from_mesh(me); bpy.data.meshes.remove(me)
    bm.verts.ensure_lookup_table()
    t = BVHTree.FromBMesh(bm)
    bm.free()
    return t


def region_of(J, P, radii=None):
    """Région dominante de chaque point : torse, bras G/D, jambe G/D, tête."""
    segs = {
        'torso': [(J['hips'], J['neck']), (J['shoulder.L'], J['shoulder.R'])],
        'arm.L': [(J['upperarm.L'], J['forearm.L']), (J['forearm.L'], J['hand.L'])],
        'arm.R': [(J['upperarm.R'], J['forearm.R']), (J['forearm.R'], J['hand.R'])],
        'leg.L': [(J['thigh.L'], J['shin.L']), (J['shin.L'], J['foot.L']), (J['foot.L'], J['toe.L'])],
        'leg.R': [(J['thigh.R'], J['shin.R']), (J['shin.R'], J['foot.R']), (J['foot.R'], J['toe.R'])],
        'head': [(J['neck'], J['head_end'])],
    }
    rad = radii or {'torso': 0.15, 'arm.L': 0.045, 'arm.R': 0.045, 'leg.L': 0.075, 'leg.R': 0.075, 'head': 0.08}
    names = list(segs)
    D = np.full((len(P), len(names)), 1e9)
    for i, n in enumerate(names):
        for a, b in segs[n]:
            a = np.array(a[:]); b = np.array(b[:]); ab = b - a
            t = np.clip(((P - a) @ ab) / (ab @ ab), 0, 1)
            d = np.linalg.norm(P - (a + t[:, None] * ab), axis=1) / rad[n]
            D[:, i] = np.minimum(D[:, i], d)
    return [names[i] for i in np.argmin(D, 1)]


def cut(bm, co, no):
    """Coupe par un plan et retire le côté où (v - co)·no > 0."""
    geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=Vector(co), plane_no=Vector(no).normalized(), clear_outer=True)
    bm.verts.ensure_lookup_table()


def biggest_parts(bm, keep_fn):
    """Supprime les îlots qui ne satisfont pas keep_fn(liste de sommets)."""
    seen = set()
    for v in list(bm.verts):
        if v.index in seen or not v.is_valid:
            continue
        stack = [v]; isl = []
        seen.add(v.index)
        while stack:
            x = stack.pop(); isl.append(x)
            for e in x.link_edges:
                o = e.other_vert(x)
                if o.index not in seen:
                    seen.add(o.index); stack.append(o)
        if not keep_fn(isl):
            bmesh.ops.delete(bm, geom=isl, context='VERTS')
    bm.verts.ensure_lookup_table()


def boundary_loops(bm):
    """Boucles de bord (listes ordonnées de sommets)."""
    edges = [e for e in bm.edges if e.is_boundary]
    adj = {}
    for e in edges:
        a, b = e.verts
        adj.setdefault(a, []).append(b); adj.setdefault(b, []).append(a)
    loops = []; used = set()
    for start in adj:
        if start in used:
            continue
        loop = [start]; used.add(start); prev = None; cur = start
        while True:
            nxt = [x for x in adj[cur] if x is not prev and x not in used]
            if not nxt:
                break
            prev, cur = cur, nxt[0]
            loop.append(cur); used.add(cur)
        if len(loop) > 5:
            loops.append(loop)
    return loops


def fold_noise(v, amp, freq, seed=0.0, axis=None):
    """Plis de tissu : bruit anisotrope (plus serré autour des membres)."""
    q = Vector((v.x * freq, v.y * freq, v.z * freq * 0.35)) + Vector((seed, seed * 1.7, seed * 0.3))
    n1 = noise.noise(q)
    n2 = noise.noise(q * 2.3 + Vector((3.1, 0, 0))) * 0.4
    return (n1 + n2) * amp


def shell(src, name, keep_region, cuts, offset, mat, J, regions, folds=0.002, fold_freq=26, rim=0.004, seed=0.0, extra_off=None, neck=None, drape=0):
    """Couche de vêtement copiée du corps.
    keep_region : ensemble de régions conservées ; cuts : [(point, normale)] (côté normale retiré)."""
    bm = bm_of(src, keep_weights=True)
    kill = [v for v in bm.verts if regions[v.index] not in keep_region]
    bmesh.ops.delete(bm, geom=kill, context='VERTS')
    for co, no in cuts:
        cut(bm, co, no)
    if neck:
        # encolure ronde : on retire un cylindre autour du cou puis on aligne proprement le bord
        (nx, ny), rad, zmin = neck
        kill = [v for v in bm.verts if v.co.z > zmin and math.hypot(v.co.x - nx, v.co.y - ny) < rad]
        bmesh.ops.delete(bm, geom=kill, context='VERTS')
        for v in bm.verts:
            if v.is_boundary and v.co.z > zmin - 0.01:
                r = math.hypot(v.co.x - nx, v.co.y - ny)
                if r < rad + 0.025 and r > 1e-4:
                    k = rad / r
                    v.co.x = nx + (v.co.x - nx) * k; v.co.y = ny + (v.co.y - ny) * k
    bm.normal_update()
    for v in bm.verts:
        o = offset + (extra_off(v.co) if extra_off else 0.0)
        v.co = v.co + v.normal * (o + fold_noise(v.co, folds, fold_freq, seed))
    bm.normal_update()
    if drape:
        # le tissu ne suit pas chaque muscle : lissage (les creux se remplissent, les bosses s'adoucissent),
        # puis on repousse hors de la peau avec une marge (le vêtement ne peut pas rentrer dans le corps)
        bvh = bvh_of([src])
        inner = [v for v in bm.verts if not v.is_boundary]
        for it in range(drape):
            bmesh.ops.smooth_vert(bm, verts=inner, factor=0.6, use_axis_x=True, use_axis_y=True, use_axis_z=True)
            m = offset * 0.75
            for v in bm.verts:
                loc, nrm, idx, dist = bvh.find_nearest(v.co)
                if loc is None:
                    continue
                d = (v.co - loc).dot(nrm)
                if d < m:
                    v.co = v.co + nrm * (m - d)
        bm.normal_update()
    # ourlet : bande repliée vers l'intérieur sur chaque bord
    if rim > 0:
        loops = boundary_loops(bm)
        bnd = [e for e in bm.edges if e.is_boundary]
        res = bmesh.ops.extrude_edge_only(bm, edges=bnd)
        newv = [x for x in res['geom'] if isinstance(x, bmesh.types.BMVert)]
        for v in newv:
            nrm = Vector((0, 0, 0))
            for e in v.link_edges:
                for f in e.link_faces:
                    nrm += f.normal
            v.co = v.co - (v.normal if v.normal.length > 0 else nrm.normalized()) * rim
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = B.new_obj(name, me)
    for g in src.vertex_groups:
        ob.vertex_groups.new(name=g.name)
    B.shade_smooth(ob)
    B.set_mat(ob, mat)
    return ob


def blend_weights(dst, src, t_of):
    """Mélange les poids de dst vers ceux de la peau src la plus proche (t_of(co) : 0 = inchangé, 1 = poids de src)."""
    me = src.data
    kd = KDTree(len(me.vertices))
    for v in me.vertices:
        kd.insert(v.co, v.index)
    kd.balance()
    names = {g.index: g.name for g in src.vertex_groups}
    dnames = {g.index: g.name for g in dst.vertex_groups}
    for v in dst.data.vertices:
        t = t_of(v.co)
        if t <= 0.0:
            continue
        new = {}
        for g in v.groups:
            new[dnames[g.group]] = g.weight * (1 - t)
        res = kd.find_n(v.co, 3)
        tot = sum(1.0 / (d + 1e-4) for (co, i, d) in res)
        for (co, i, d) in res:
            k = t / (d + 1e-4) / tot
            for g in me.vertices[i].groups:
                nm = names[g.group]
                new[nm] = new.get(nm, 0.0) + g.weight * k
        for nm, w in new.items():
            vg = dst.vertex_groups.get(nm) or dst.vertex_groups.new(name=nm)
            if w < 0.005:
                vg.remove([v.index])
            else:
                vg.add([v.index], w, 'REPLACE')


def relax_legs(o, keep=0.4, to='hips', keep_of=None):
    """Un haut ne colle pas à la cuisse : l'essentiel de l'influence des cuisses passe au bassin (sinon le bas du
    vêtement s'enroule autour de la jambe levée). keep_of(co) : part gardée propre à chaque sommet."""
    gi = {g.name: g.index for g in o.vertex_groups}
    th = {gi[n] for n in ('thigh.L', 'thigh.R') if n in gi}
    if not th:
        return
    hv = o.vertex_groups.get(to) or o.vertex_groups.new(name=to)
    for v in o.data.vertices:
        moved, cur = 0.0, 0.0
        k = keep_of(v.co) if keep_of else keep
        if k >= 0.999:
            continue
        for g in v.groups:
            if g.group in th:
                moved += g.weight * (1 - k)
                g.weight *= k
            elif g.group == hv.index:
                cur = g.weight
        if moved > 0:
            hv.add([v.index], cur + moved, 'REPLACE')


def push_out(obj, bvh, margin, only=None):
    """Repousse hors d'une surface (BVH) les sommets qui y entrent ou en sont trop proches (option : seulement ceux
    pour lesquels only(co) est vrai)."""
    me = obj.data
    for v in me.vertices:
        if only and not only(v.co):
            continue
        loc, nrm, idx, dist = bvh.find_nearest(v.co)
        if loc is None:
            continue
        d = (v.co - loc).dot(nrm)
        if d < margin:
            v.co = v.co + nrm * (margin - d)
    me.update()


def ray_ring(bvh, center, z_of_theta, radial=None, n=48, out=0.004, start=0.4, tilt=None, max_r=None):
    """Anneau de points posés sur une surface : rayons tirés de l'extérieur vers l'axe vertical.
    max_r : on traverse ce qui est plus loin de l'axe (les bras le long du corps) pour toucher le torse."""
    pts = []
    for i in range(n):
        th = i / n * 2 * math.pi
        d = Vector((math.sin(th), -math.cos(th), 0))
        z = z_of_theta(th)
        origin = Vector((center[0], center[1], z)) + d * start
        hit = bvh.ray_cast(origin, -d, start * 1.5)
        while max_r and hit[0] is not None and math.hypot(hit[0].x - center[0], hit[0].y - center[1]) > max_r:
            o2 = hit[0] - d * 1e-4
            hit = bvh.ray_cast(o2, -d, (o2 - Vector((center[0], center[1], z))).length + 1e-3)
        if hit[0] is None:
            continue
        pts.append(hit[0] + hit[1] * out)
    return pts


def ray_path(bvh, pts_xyz, toward, out=0.004):
    """Projette une polyligne sur la surface en tirant des rayons dans la direction `toward`."""
    res = []
    for p in pts_xyz:
        p = Vector(p); t = Vector(toward).normalized()
        hit = bvh.ray_cast(p - t * 0.5, t, 1.5)
        if hit[0] is not None:
            res.append(hit[0] + hit[1] * out)
    return res


def resample(pts, step, closed=True):
    """Points régulièrement espacés le long d'une polyligne (pas de rangées tassées ou étirées)."""
    P = [Vector(p) for p in pts]
    if closed:
        P = P + [P[0]]
    L = [0.0]
    for a, b in zip(P[:-1], P[1:]):
        L.append(L[-1] + (b - a).length)
    n = max(3 if closed else 2, int(round(L[-1] / step)))
    out, k = [], 0
    for m in range(n if closed else n + 1):
        t = L[-1] * m / n
        while k < len(L) - 2 and L[k + 1] < t:
            k += 1
        seg = L[k + 1] - L[k]
        u = (t - L[k]) / seg if seg > 1e-9 else 0.0
        out.append(P[k].lerp(P[k + 1], u))
    return out


def ring_tube(name, pts, r, mat, seg=10, fluffy=0.0, seed=0, closed=True):
    """Tube (col, poignet, bordure en fourrure) le long d'une boucle de points.
    Repères à rotation minimale : le tube ne se vrille pas là où la boucle devient verticale."""
    P = [Vector(p) for p in pts]
    N = len(P)
    T = []
    for i in range(N):
        if closed:
            tg = P[(i + 1) % N] - P[(i - 1) % N]
        else:
            tg = P[min(i + 1, N - 1)] - P[max(i - 1, 0)]
        T.append(tg.normalized() if tg.length > 1e-9 else Vector((1, 0, 0)))
    up = Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0))
    A = [T[0].cross(up).normalized()]
    for i in range(1, N):
        a = A[-1] - T[i] * A[-1].dot(T[i])
        A.append(a.normalized() if a.length > 1e-9 else A[-1])
    if closed:
        # écart de rotation accumulé sur le tour : réparti le long de la boucle
        a = A[-1] - T[0] * A[-1].dot(T[0]); a.normalize()
        tw = math.atan2(T[0].cross(A[0]).dot(a), A[0].dot(a))
        A = [Quaternion(T[i], -tw * i / N) @ A[i] for i in range(N)]
    bm = bmesh.new()
    rows = []
    for i, c in enumerate(P):
        a = A[i]; b = T[i].cross(a).normalized()
        ring = []
        for k in range(seg):
            ang = k / seg * 2 * math.pi
            rr = r * (1 + (noise.noise(Vector((i * 0.7, k * 0.9, seed))) * fluffy if fluffy else 0))
            ring.append(bm.verts.new(c + (a * math.cos(ang) + b * math.sin(ang)) * rr))
        rows.append(ring)
    pairs = list(zip(rows[:-1], rows[1:])) + ([(rows[-1], rows[0])] if closed else [])
    for r0, r1 in pairs:
        for k in range(seg):
            bm.faces.new((r0[k], r0[(k + 1) % seg], r1[(k + 1) % seg], r1[k]))
    if not closed:
        bm.faces.new(list(reversed(rows[0]))); bm.faces.new(rows[-1])
    bm.normal_update()
    o = B.bm_to_obj(name, bm)
    B.shade_smooth(o)
    B.set_mat(o, mat)
    return o


def band(name, pts, w, t, mat, closed=False):
    """Sangle / bande plate posée sur une surface (épaisseur vers l'extérieur)."""
    P = [Vector(p) for p in pts]
    if closed:
        P = P + [P[0]]
    return _band(name, P, w, t, mat)


def _band(name, P, w, t, mat):
    bm = bmesh.new()
    rows = []
    N = len(P)
    cen = sum(P, Vector()) / N
    for i, c in enumerate(P):
        tg = (P[min(i + 1, N - 1)] - P[max(i - 1, 0)]).normalized()
        outv = (c - cen); outv = outv - tg * outv.dot(tg); outv.normalize()
        side = tg.cross(outv).normalized()
        rows.append([bm.verts.new(c + side * sx * w / 2 + outv * nz * t / 2) for (sx, nz) in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    for r0, r1 in zip(rows[:-1], rows[1:]):
        for k in range(4):
            bm.faces.new((r0[k], r0[(k + 1) % 4], r1[(k + 1) % 4], r1[k]))
    bm.faces.new(list(reversed(rows[0]))); bm.faces.new(rows[-1])
    bm.normal_update()
    o = B.bm_to_obj(name, bm)
    B.set_mat(o, mat)
    return o


def surface_patch(src, name, pred, offset, mat, rim=0.002, folds=0.0):
    """Pièce découpée dans une surface (poche, sourcils, barbe, cheveux…) puis décalée.
    pred(v) -> épaisseur (0 = hors de la pièce)."""
    bm = bm_of(src, keep_weights=True)
    bm.normal_update()
    th = {v.index: pred(v.co) for v in bm.verts}
    kill = [v for v in bm.verts if th[v.index] <= 0]
    keep_n = {v.index: v.normal.copy() for v in bm.verts}
    idx = {v: v.index for v in bm.verts}
    bmesh.ops.delete(bm, geom=kill, context='VERTS')
    for v in bm.verts:
        o = th[idx[v]] + offset
        v.co = v.co + keep_n[idx[v]] * (o + (fold_noise(v.co, folds, 60) if folds else 0))
    bm.normal_update()
    if rim > 0:
        bnd = [e for e in bm.edges if e.is_boundary]
        res = bmesh.ops.extrude_edge_only(bm, edges=bnd)
        for v in [x for x in res['geom'] if isinstance(x, bmesh.types.BMVert)]:
            v.co = v.co - v.normal * rim
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = B.new_obj(name, me)
    for g in src.vertex_groups:
        o.vertex_groups.new(name=g.name)
    B.shade_smooth(o)
    B.set_mat(o, mat)
    return o


def copy_weights(dst, src):
    """Reprend les poids de peau du sommet du corps le plus proche (même déformation, pas de traversée)."""
    me = src.data
    kd = KDTree(len(me.vertices))
    for v in me.vertices:
        kd.insert(v.co, v.index)
    kd.balance()
    names = {g.index: g.name for g in src.vertex_groups}
    groups = {}
    for v in dst.data.vertices:
        res = kd.find_n(v.co, 3)
        wsum = {}
        tot = 0.0
        for (co, i, d) in res:
            k = 1.0 / (d + 1e-4)
            tot += k
            for g in me.vertices[i].groups:
                wsum[g.group] = wsum.get(g.group, 0.0) + g.weight * k
        for gi, w in wsum.items():
            w /= tot
            if w < 0.01:
                continue
            nm = names[gi]
            vg = groups.get(nm) or dst.vertex_groups.get(nm) or dst.vertex_groups.new(name=nm)
            groups[nm] = vg
            vg.add([v.index], w, 'REPLACE')
