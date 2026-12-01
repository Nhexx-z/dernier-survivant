"""Modélisation par champs de distance signée (SDF), façon sculpture numérique.

Les formes (ellipsoïdes, cônes arrondis, boîtes…) sont combinées par unions et soustractions lissées, puis
la surface est extraite (marching cubes) : on obtient une peau continue, sans les « boules » d'une simple union.
Toutes les fonctions travaillent sur des tableaux de points (N, 3) en mètres."""
import math
import numpy as np


def _len(v):
    return np.sqrt(np.einsum('ij,ij->i', v, v))


def frame(axis, up=(0, 0, 1)):
    """Base orthonormée dont le premier axe est `axis` (lignes = axes locaux)."""
    x = np.asarray(axis, float); x = x / np.linalg.norm(x)
    u = np.asarray(up, float)
    if abs(np.dot(u, x)) > 0.95:
        u = np.array([0.0, 1.0, 0.0]) if abs(x[1]) < 0.9 else np.array([1.0, 0.0, 0.0])
    z = u - x * np.dot(u, x); z /= np.linalg.norm(z)
    y = np.cross(z, x)
    return np.stack([x, y, z])


def rot(rx=0.0, ry=0.0, rz=0.0):
    """Matrice de rotation (lignes = axes locaux) à partir d'angles en radians."""
    cx, sx, cy, sy, cz, sz = math.cos(rx), math.sin(rx), math.cos(ry), math.sin(ry), math.cos(rz), math.sin(rz)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return (Rz @ Ry @ Rx).T


# ---------------------------------------------------------------- primitives

def sphere(c, r):
    c = np.asarray(c, float)
    return lambda P: _len(P - c) - r


def ellipsoid(c, radii, R=None):
    c = np.asarray(c, float); rr = np.asarray(radii, float)

    def f(P):
        q = P - c
        if R is not None:
            q = q @ np.asarray(R).T
        k0 = _len(q / rr)
        k1 = _len(q / (rr * rr))
        return k0 * (k0 - 1.0) / np.maximum(k1, 1e-9)
    return f


def round_cone(a, b, r1, r2=None):
    """Cône arrondi (tronc de cône à bouts sphériques) entre a et b."""
    if r2 is None:
        r2 = r1
    a = np.asarray(a, float); b = np.asarray(b, float)
    ba = b - a
    l2 = float(ba @ ba)
    rr = r1 - r2
    a2 = l2 - rr * rr
    il2 = 1.0 / l2

    def f(P):
        pa = P - a
        y = pa @ ba
        z = y - l2
        q = pa * l2 - np.outer(y, ba)
        x2 = np.einsum('ij,ij->i', q, q)
        y2 = y * y * l2
        z2 = z * z * l2
        k = np.sign(rr) * rr * rr * x2
        d3 = (np.sqrt(np.maximum(x2 * a2 * il2, 0)) + y * rr) * il2 - r1
        d1 = np.sqrt(x2 + z2) * il2 - r2
        d2 = np.sqrt(x2 + y2) * il2 - r1
        out = np.where(np.sign(z) * a2 * z2 > k, d1, np.where(np.sign(y) * a2 * y2 < k, d2, d3))
        return out
    return f


def capsule(a, b, r):
    return round_cone(a, b, r, r)


def box(c, half, R=None, r=0.0):
    """Boîte aux arêtes arrondies (rayon r)."""
    c = np.asarray(c, float); h = np.asarray(half, float) - r

    def f(P):
        q = P - c
        if R is not None:
            q = q @ np.asarray(R).T
        q = np.abs(q) - h
        return _len(np.maximum(q, 0)) + np.minimum(np.max(q, axis=1), 0) - r
    return f


def tube(points, radii):
    """Suite de cônes arrondis le long d'une polyligne."""
    fs = [round_cone(points[i], points[i + 1], radii[i], radii[i + 1]) for i in range(len(points) - 1)]
    return lambda P: np.min(np.stack([f(P) for f in fs]), axis=0)


# ---------------------------------------------------------------- opérateurs lissés

def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return b * (1 - h) + a * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


class Shape:
    """Accumule des opérations : add (union lissée), sub (soustraction lissée), inter (intersection)."""
    def __init__(self):
        self.ops = []

    def add(self, f, k=0.0):
        self.ops.append(('add', f, k)); return self

    def sub(self, f, k=0.0):
        self.ops.append(('sub', f, k)); return self

    def inter(self, f, k=0.0):
        self.ops.append(('inter', f, k)); return self

    def __call__(self, P):
        d = None
        for op, f, k in self.ops:
            v = f(P)
            if d is None:
                d = v
            elif op == 'add':
                d = smin(d, v, k)
            elif op == 'sub':
                d = smax(d, -v, k)
            else:
                d = smax(d, v, k)
        return d


# ---------------------------------------------------------------- extraction de surface

def mesh(fn, lo, hi, step, chunk=600000):
    """Marching cubes sur la boîte [lo, hi] : renvoie (sommets, faces)."""
    from skimage.measure import marching_cubes
    lo = np.asarray(lo, float); hi = np.asarray(hi, float)
    n = np.ceil((hi - lo) / step).astype(int) + 1
    xs = lo[0] + np.arange(n[0]) * step
    ys = lo[1] + np.arange(n[1]) * step
    zs = lo[2] + np.arange(n[2]) * step
    vol = np.empty((n[0], n[1], n[2]), np.float32)
    # évaluation par tranches de Z
    per = max(1, chunk // (n[0] * n[1]))
    X, Y = np.meshgrid(xs, ys, indexing='ij')
    for k0 in range(0, n[2], per):
        k1 = min(n[2], k0 + per)
        Z = zs[k0:k1]
        P = np.stack([np.repeat(X[..., None], len(Z), 2).ravel(), np.repeat(Y[..., None], len(Z), 2).ravel(), np.broadcast_to(Z, (n[0], n[1], len(Z))).ravel()], 1)
        vol[:, :, k0:k1] = fn(P).reshape(n[0], n[1], len(Z))
    verts, faces, normals, _ = marching_cubes(vol, 0.0, spacing=(step, step, step))
    verts = verts + lo
    return verts, faces


def to_blender(name, verts, faces):
    import bpy
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts.tolist(), [], faces.tolist())
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for p in me.polygons:
        p.use_smooth = True
    return ob
