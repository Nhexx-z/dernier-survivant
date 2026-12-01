"""Outils de génération de textures procédurales tuilables (numpy).

Toutes les opérations sont périodiques : les textures se répètent sans couture.
"""
import numpy as np
from PIL import Image

rng = np.random.default_rng(1)


def seed(s):
    global rng
    rng = np.random.default_rng(s)


def fbm(n, beta=2.0, lo=1.0, hi=None, aniso=(1.0, 1.0)):
    """Bruit fractal périodique par synthèse spectrale (0..1). beta : pente du spectre."""
    fx = np.fft.fftfreq(n)[None, :] * n * aniso[0]
    fy = np.fft.fftfreq(n)[:, None] * n * aniso[1]
    f = np.sqrt(fx * fx + fy * fy)
    f[0, 0] = 1
    amp = f ** (-beta / 2.0)
    amp[f < lo] = 0
    if hi:
        amp *= np.exp(-(f / hi) ** 2)
    ph = rng.random((n, n)) * 2 * np.pi
    spec = amp * np.exp(1j * ph)
    out = np.real(np.fft.ifft2(spec))
    return norm(out)


def norm(a):
    a = a - a.min()
    m = a.max()
    return a / m if m > 0 else a


def blur(a, r):
    """Flou gaussien périodique (rayon en pixels)."""
    n = a.shape[0]
    fx = np.fft.fftfreq(n)[None, :]
    fy = np.fft.fftfreq(n)[:, None]
    g = np.exp(-2 * (np.pi * r) ** 2 * (fx * fx + fy * fy))
    if a.ndim == 3:
        return np.stack([np.real(np.fft.ifft2(np.fft.fft2(a[..., c]) * g)) for c in range(a.shape[2])], -1)
    return np.real(np.fft.ifft2(np.fft.fft2(a) * g))


def worley(n, cells, jitter=1.0):
    """Distances F1, F2 à des points répartis sur une grille (périodique) et identifiant de cellule."""
    pts = []
    for i in range(cells):
        for j in range(cells):
            pts.append(((i + 0.5 + (rng.random() - 0.5) * jitter) / cells * n, (j + 0.5 + (rng.random() - 0.5) * jitter) / cells * n))
    pts = np.array(pts)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    f1 = np.full((n, n), 1e9, np.float32)
    f2 = np.full((n, n), 1e9, np.float32)
    idx = np.zeros((n, n), np.int32)
    for k, (px, py) in enumerate(pts):
        dx = np.abs(xx - px); dx = np.minimum(dx, n - dx)
        dy = np.abs(yy - py); dy = np.minimum(dy, n - dy)
        d = np.sqrt(dx * dx + dy * dy)
        m2 = d < f2
        nf2 = np.where(d < f1, f1, np.where(m2, d, f2))
        idx = np.where(d < f1, k, idx)
        f1 = np.minimum(f1, d)
        f2 = nf2
    return f1, f2, idx, len(pts)


def warp(a, dx, dy):
    """Déforme une image par un champ de déplacement (pixels), périodique, interpolation bilinéaire."""
    n = a.shape[0]
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    x = (xx + dx) % n
    y = (yy + dy) % n
    x0 = np.floor(x).astype(int); y0 = np.floor(y).astype(int)
    fx = x - x0; fy = y - y0
    x1 = (x0 + 1) % n; y1 = (y0 + 1) % n
    if a.ndim == 3:
        fx = fx[..., None]; fy = fy[..., None]
    return (a[y0, x0] * (1 - fx) * (1 - fy) + a[y0, x1] * fx * (1 - fy) + a[y1, x0] * (1 - fx) * fy + a[y1, x1] * fx * fy)


def normal_map(h, strength):
    """Carte de normales (convention OpenGL, Y vers le haut) depuis une hauteur 0..1."""
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5
    dy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * 0.5
    nx = -dx * strength; ny = -dy * strength; nz = np.ones_like(h)
    l = np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.stack([nx / l, ny / l, nz / l], -1) * 0.5 + 0.5


def cavity_ao(h, r=6, k=4.0):
    """Occlusion ambiante approchée : les creux plus sombres que leur voisinage."""
    d = blur(h, r) - h
    return np.clip(1 - np.maximum(d, 0) * k, 0, 1)


def hex2rgb(s):
    s = s.lstrip('#')
    return np.array([int(s[i:i + 2], 16) / 255 for i in (0, 2, 4)], np.float32)


def ramp(t, stops):
    """Dégradé de couleurs : stops = [(t, '#rrggbb'), ...]"""
    t = np.clip(t, 0, 1)
    out = np.zeros(t.shape + (3,), np.float32)
    ts = [s[0] for s in stops]
    cs = [hex2rgb(s[1]) for s in stops]
    for c in range(3):
        out[..., c] = np.interp(t, ts, [cc[c] for cc in cs])
    return out


def stamp(dst, x, y, spr, mode='max', mask=None):
    """Applique un petit tableau (spr) en (x, y) avec repli périodique. mode: max | over | add | mul."""
    n = dst.shape[0]
    h, w = spr.shape[:2]
    x0 = int(round(x - w / 2)); y0 = int(round(y - h / 2))
    ys = (np.arange(h) + y0) % n
    xs = (np.arange(w) + x0) % n
    sub = dst[np.ix_(ys, xs)]
    if mode == 'max':
        res = np.maximum(sub, spr)
    elif mode == 'add':
        res = sub + spr
    elif mode == 'mul':
        res = sub * spr
    elif mode == 'over':
        m = mask if mask.ndim == sub.ndim else mask[..., None]
        res = sub * (1 - m) + spr * m
    dst[np.ix_(ys, xs)] = res


def save_rgb(path, rgb, q=88):
    img = Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGB')
    img.save(path, 'WEBP', quality=q, method=6)


def save_rgba(path, rgba, q=90):
    img = Image.fromarray((np.clip(rgba, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA')
    img.save(path, 'WEBP', quality=q, method=6)


def _down(a, size):
    """Réduction par moyenne de blocs (taille divisible)."""
    n = a.shape[0]
    if n <= size:
        return a
    k = n // size
    if a.ndim == 3:
        return a.reshape(size, k, size, k, a.shape[2]).mean((1, 3))
    return a.reshape(size, k, size, k).mean((1, 3))


def save_set(out, name, albedo, height, rough, ao=None, nstr=6.0, q=84, aux=512):
    """Écrit name_c (couleur), name_n (normales), name_m (R=occlusion, G=rugosité, B=hauteur).
    Les cartes auxiliaires sont réduites à `aux` pixels (le détail fin est porté par la couleur)."""
    if ao is None:
        ao = cavity_ao(height)
    save_rgb(f'{out}/{name}_c.webp', albedo, q)
    nm = normal_map(height, nstr)
    if nm.shape[0] > aux:
        nm = _down(nm * 2 - 1, aux)
        nm = nm / np.linalg.norm(nm, axis=-1, keepdims=True) * 0.5 + 0.5
    save_rgb(f'{out}/{name}_n.webp', nm, 86)
    save_rgb(f'{out}/{name}_m.webp', _down(np.stack([ao, rough, height], -1), aux), 84)


def rotate_sprite(spr, ang):
    """Rotation d'un sprite carré (interpolation au plus proche)."""
    h, w = spr.shape[:2]
    s = int(np.ceil(np.hypot(h, w))) + 2
    yy, xx = np.mgrid[0:s, 0:s].astype(np.float32)
    cx = cy = (s - 1) / 2
    c, si = np.cos(-ang), np.sin(-ang)
    sx = (xx - cx) * c - (yy - cy) * si + (w - 1) / 2
    sy = (xx - cx) * si + (yy - cy) * c + (h - 1) / 2
    ok = (sx >= 0) & (sx <= w - 1) & (sy >= 0) & (sy <= h - 1)
    sxi = np.clip(np.round(sx).astype(int), 0, w - 1)
    syi = np.clip(np.round(sy).astype(int), 0, h - 1)
    out = spr[syi, sxi]
    if out.ndim == 3:
        out = out * ok[..., None]
    else:
        out = out * ok
    return out
