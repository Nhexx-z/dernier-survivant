"""Contrôle des traversées de vêtements pendant les animations (build NOBAKE + CHECK=1).

Pour chaque paire (couche intérieure, couche extérieure), on retient les sommets de la couche intérieure
recouverts au repos (juste sous la couche extérieure), puis on compte, image par image, ceux qui ressortent
au-dessus d'elle une fois le squelette posé."""
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import rig as R

PAIRS = (('pants', 'top'), ('top', 'vest'), ('boots', 'pants'))


def _posed(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    oe = obj.evaluated_get(dg)
    me = oe.to_mesh()
    V = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', V)
    V = V.reshape(-1, 3) @ np.array(obj.matrix_world)[:3, :3].T + np.array(obj.matrix_world)[:3, 3]
    polys = [(tuple(p.vertices), p.material_index) for p in me.polygons]
    oe.to_mesh_clear()
    return V, polys


def _parts(obj, polys, nV):
    names = [(m.name.split('.')[0] if m else '') for m in obj.data.materials]
    vmat = [set() for _ in range(nV)]
    for vs, mi in polys:
        for v in vs:
            vmat[v].add(names[mi] if mi < len(names) else '')
    return names, vmat


def _signed(bvh, P):
    out = np.full(len(P), np.nan)
    for i, q in enumerate(P):
        loc, nrm, idx, dist = bvh.find_nearest(Vector(q), 0.08)
        if loc is not None:
            out[i] = (Vector(q) - loc).dot(nrm)
    return out


def check(obj, arm, clips, J, s, samples=12):
    R.reset_pose(arm); R.upd()
    V0, polys = _posed(obj)
    names, vmat = _parts(obj, polys, len(V0))
    report = []
    for inner, outer in PAIRS:
        if inner not in names or outer not in names:
            continue
        opolys = [vs for vs, mi in polys if mi < len(names) and names[mi] == outer]
        iv = np.array([i for i in range(len(V0)) if inner in vmat[i] and outer not in vmat[i]])
        if not len(opolys) or not len(iv):
            continue
        d0 = _signed(BVHTree.FromPolygons([tuple(v) for v in V0], opolys), V0[iv])
        cov = iv[(d0 < -0.0005) & (d0 > -0.03)]  # recouverts au repos
        if not len(cov):
            continue
        worst = []
        for name, frames, fn in clips:
            f = fn(J, s)
            mx, at, where = 0.0, 0, None
            for k in range(samples):
                t = k / samples
                R.reset_pose(arm); f(arm, t); R.upd()
                V, _ = _posed(obj)
                d = _signed(BVHTree.FromPolygons([tuple(v) for v in V], opolys), V[cov])
                frac = float(np.nanmean(d > 0.001)) if np.isfinite(d).any() else 0.0
                if frac > mx:
                    mx, at, where = frac, t, V0[cov[d > 0.001]]
            worst.append((name, round(100 * mx, 2), round(at, 2)))
            if mx > 0:
                q = np.percentile(where, [10, 50, 90], axis=0)
                print('  ', inner, outer, name, 'z', np.round(q[:, 2] / s, 3), '|x|', np.round(np.percentile(abs(where[:, 0]), [10, 50, 90]) / s, 3),
                      'y', np.round(q[:, 1] / s, 3))
        report.append((inner, outer, len(cov), worst))
    R.reset_pose(arm); R.upd()
    for inner, outer, n, worst in report:
        print('TRAVERSEE', inner, 'sous', outer, n, 'sommets :', ' '.join(f'{c}={p}%@{t}' for c, p, t in worst))
    return report
