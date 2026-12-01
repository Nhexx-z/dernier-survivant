"""Génère les textures PBR du jeu (couleur, normales, occlusion/rugosité/hauteur) dans client/public/tex.

Usage : python tools/assets/textures.py [nom ...]
Les textures sont 100 % procédurales et tuilables (aucune image externe).
"""
import os
import sys
import numpy as np
import texlib as T
from texlib import fbm, blur, worley, warp, ramp, stamp, norm, hex2rgb, cavity_ao, rotate_sprite

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'client', 'public', 'tex')
os.makedirs(OUT, exist_ok=True)


def hsv_jitter(col, n, dh=0.04, ds=0.1, dv=0.18):
    """n variantes d'une couleur (multiplications aléatoires)."""
    c = np.array(col, np.float32)
    out = []
    for _ in range(n):
        v = 1 + (T.rng.random() - 0.5) * 2 * dv
        s = (T.rng.random() - 0.5) * 2 * ds
        g = c.mean()
        cc = (c - g) * (1 + s) + g
        cc = cc * v
        cc = cc + (T.rng.random(3) - 0.5) * dh
        out.append(np.clip(cc, 0, 1))
    return out


def blade_sprites(nvar=24, length=14, width=2.2):
    """Brins vus du dessus : traits effilés avec profil de hauteur."""
    sprs = []
    L = length; W = width
    s = int(L + 4)
    yy, xx = np.mgrid[0:s, 0:s].astype(np.float32)
    cx = (s - 1) / 2
    for k in range(nvar):
        ang = k / nvar * np.pi
        c, si = np.cos(ang), np.sin(ang)
        u = (xx - cx) * c + (yy - cx) * si          # le long du brin
        v = -(xx - cx) * si + (yy - cx) * c         # en travers
        t = (u + L / 2) / L                          # 0 base → 1 pointe
        wid = W * (1 - t * 0.85) * 0.5
        inside = (t >= 0) & (t <= 1) & (np.abs(v) <= wid + 0.5)
        prof = np.clip(1 - (np.abs(v) / (wid + 0.5)) ** 2, 0, 1)
        h = np.where(inside, prof * (0.55 + 0.45 * t), 0)
        sprs.append((h.astype(np.float32), t.astype(np.float32)))
    return sprs


def strokes(n, H, C, count, sprites, colors, layer=(0.2, 1.0), tipcol=None, scale_choices=None):
    """Dépose des brins (hauteur max) ; la couleur suit le brin le plus haut."""
    for i in range(count):
        h, t = sprites[T.rng.integers(len(sprites))]
        lv = layer[0] + T.rng.random() * (layer[1] - layer[0])
        sh = h * lv
        x, y = T.rng.random() * n, T.rng.random() * n
        hs, ws = sh.shape
        x0 = int(round(x - ws / 2)); y0 = int(round(y - hs / 2))
        ys = (np.arange(hs) + y0) % n; xs = (np.arange(ws) + x0) % n
        ix = np.ix_(ys, xs)
        sub = H[ix]
        m = sh > sub
        H[ix] = np.where(m, sh, sub)
        col = colors[T.rng.integers(len(colors))] * (0.55 + 0.45 * lv)
        if tipcol is not None:
            cc = col[None, None, :] * (1 - t[..., None] * 0.5) + tipcol[None, None, :] * (t[..., None] * 0.5)
        else:
            cc = np.broadcast_to(col, (hs, ws, 3))
        C[ix] = np.where(m[..., None], cc, C[ix])


def soil(n, dark='#3b2f22', light='#6b5639', s=1):
    T.seed(s)
    h = fbm(n, 2.2, 2) * 0.6 + fbm(n, 1.2, 40) * 0.4
    col = ramp(h, [(0, dark), (1, light)])
    return h, col


def pebbles(n, H, C, count, rmin, rmax, cols, flat=0.6):
    for i in range(count):
        r = rmin + T.rng.random() * (rmax - rmin)
        s = int(r * 2 + 3)
        yy, xx = np.mgrid[0:s, 0:s].astype(np.float32)
        c = (s - 1) / 2
        e = 0.6 + T.rng.random() * 0.5
        a = T.rng.random() * np.pi
        ca, sa = np.cos(a), np.sin(a)
        u = ((xx - c) * ca + (yy - c) * sa) / r
        v = (-(xx - c) * sa + (yy - c) * ca) / (r * e)
        d = u * u + v * v
        dome = np.sqrt(np.clip(1 - d, 0, 1)) * flat
        base = 0.35 + T.rng.random() * 0.3
        hh = np.where(d < 1, base + dome * 0.5, 0)
        x, y = T.rng.random() * n, T.rng.random() * n
        x0 = int(round(x - s / 2)); y0 = int(round(y - s / 2))
        ys = (np.arange(s) + y0) % n; xs = (np.arange(s) + x0) % n
        ix = np.ix_(ys, xs)
        sub = H[ix]
        m = hh > sub
        H[ix] = np.where(m, hh, sub)
        col = cols[T.rng.integers(len(cols))] * (0.8 + T.rng.random() * 0.35)
        shade = (0.75 + 0.25 * dome / max(flat, 1e-3))[..., None]
        C[ix] = np.where(m[..., None], col * shade, C[ix])


# ---------------------------------------------------------------- sols

def gen_grass():
    n = 1024
    h, col = soil(n, '#2c2617', '#5a4a2c', 11)
    H = h * 0.18
    C = col.copy()
    greens = hsv_jitter(hex2rgb('#4f7a2a'), 10, 0.03, 0.15, 0.2) + hsv_jitter(hex2rgb('#6d8f35'), 6, 0.03, 0.1, 0.2) + hsv_jitter(hex2rgb('#8f9a4a'), 3, 0.03, 0.1, 0.15)
    T.seed(12)
    sp = blade_sprites(24, 16, 2.6) + blade_sprites(16, 11, 2.0)
    strokes(n, H, C, 52000, sp, greens, (0.25, 1.0), tipcol=hex2rgb('#a8b860'))
    # Taches de variation (zones plus sèches / plus vertes)
    T.seed(13)
    m = fbm(n, 2.6, 2)
    C = C * (0.85 + 0.3 * m[..., None])
    dry = np.clip((fbm(n, 2.4, 2) - 0.62) * 4, 0, 1)[..., None]
    C = C * (1 - dry * 0.5) + C.mean(-1, keepdims=True) * np.array([1.25, 1.1, 0.7]) * dry * 0.5
    ao = cavity_ao(H, 3, 3.0)
    C *= (0.55 + 0.45 * ao)[..., None]
    rough = 0.82 + 0.1 * (1 - H)
    T.save_set(OUT, 'grass', C, H, rough, ao, nstr=5)


def gen_dirt():
    n = 1024
    T.seed(21)
    f1, f2, idx, _ = worley(n, 18)
    clods = norm(-f1) ** 0.6
    h = fbm(n, 2.0, 2) * 0.45 + clods * 0.3 + fbm(n, 1.0, 60) * 0.25
    C = ramp(h, [(0, '#2a2116'), (0.45, '#4f3e2a'), (0.8, '#6e583c'), (1, '#80694a')])
    H = h * 0.6
    pebbles(n, H, C, 700, 2, 7, [hex2rgb('#5d564c'), hex2rgb('#6a5a44'), hex2rgb('#4f473d'), hex2rgb('#7a6e5c')])
    # Brindilles
    sp = blade_sprites(16, 22, 1.6)
    strokes(n, H, C, 260, sp, [hex2rgb('#4a3826'), hex2rgb('#5c4630')], (0.5, 0.8))
    ao = cavity_ao(H, 4, 3.5)
    C *= (0.5 + 0.5 * ao)[..., None]
    T.save_set(OUT, 'dirt', C, H, 0.9 - H * 0.1, ao, nstr=7)


def leaf_sprite(L, W, curl, col, vein):
    s = int(L + 4)
    yy, xx = np.mgrid[0:s, 0:s].astype(np.float32)
    c = (s - 1) / 2
    u = (xx - c) / (L / 2); v = (yy - c) / (W / 2)
    shape = (np.abs(v) <= (1 - u * u) ** 0.8) & (np.abs(u) <= 1)
    prof = np.clip(1 - np.abs(v) * 0.6, 0, 1) * (0.7 + curl * np.abs(v))
    h = np.where(shape, prof, 0).astype(np.float32)
    colr = np.broadcast_to(col, (s, s, 3)).copy()
    mid = (np.abs(v) < 0.12) & shape
    colr[mid] = colr[mid] * vein
    # nervures secondaires
    sec = shape & (np.abs(np.sin((u * 5 + np.abs(v) * 2.2) * np.pi)) < 0.12)
    colr[sec] = colr[sec] * (vein * 0.5 + 0.5)
    return h, colr, shape


def gen_forest():
    n = 1024
    h, C = soil(n, '#1d160e', '#3e2f1e', 31)
    H = h * 0.15
    autumn = [hex2rgb(c) for c in ['#7a4a1f', '#8f5a22', '#a4682a', '#5e3a1a', '#6d5a2a', '#4a3a1e', '#8a7032', '#3d2c18', '#9b4a1c', '#5a4824']]
    T.seed(32)
    for i in range(5200):
        L = 10 + T.rng.random() * 16
        W = L * (0.4 + T.rng.random() * 0.25)
        col = autumn[T.rng.integers(len(autumn))] * (0.7 + T.rng.random() * 0.5)
        lh, lc, sh = leaf_sprite(L, W, T.rng.random() * 0.6, col, 0.7)
        ang = T.rng.random() * np.pi * 2
        lh = rotate_sprite(lh, ang); lc = rotate_sprite(lc, ang)
        lv = 0.25 + T.rng.random() * 0.75
        lh = lh * lv
        x, y = T.rng.random() * n, T.rng.random() * n
        s = lh.shape[0]
        x0 = int(round(x - s / 2)); y0 = int(round(y - s / 2))
        ix = np.ix_((np.arange(s) + y0) % n, (np.arange(s) + x0) % n)
        sub = H[ix]; m = lh > sub
        H[ix] = np.where(m, lh, sub)
        C[ix] = np.where(m[..., None], lc * (0.5 + 0.5 * lv), C[ix])
    # aiguilles de pin et brindilles
    sp = blade_sprites(20, 14, 1.0)
    strokes(n, H, C, 5000, sp, [hex2rgb('#6b4a26'), hex2rgb('#5a3d1e'), hex2rgb('#7d5a30')], (0.3, 1.0))
    sp = blade_sprites(16, 30, 1.8)
    strokes(n, H, C, 140, sp, [hex2rgb('#3d2a19'), hex2rgb('#4a3522')], (0.6, 1.0))
    T.seed(33)
    m = fbm(n, 2.5, 2)
    C = C * (0.75 + 0.45 * m[..., None])
    ao = cavity_ao(H, 4, 3.0)
    C *= (0.45 + 0.55 * ao)[..., None]
    T.save_set(OUT, 'forest', C, H, 0.85 - H * 0.15, ao, nstr=6)


def gen_moss():
    n = 512
    T.seed(41)
    h = fbm(n, 1.6, 8) * 0.5 + fbm(n, 2.6, 2) * 0.5
    bumps = norm(-worley(n, 24)[0]) ** 0.5
    H = h * 0.6 + bumps * 0.4
    C = ramp(H, [(0, '#1f2a10'), (0.5, '#3f5a1c'), (0.8, '#6f8a2c'), (1, '#9aa848')])
    ao = cavity_ao(H, 3, 3)
    C *= (0.6 + 0.4 * ao)[..., None]
    T.save_set(OUT, 'moss', C, H, np.full_like(H, 0.95), ao, nstr=5)


def gen_sand():
    n = 1024
    T.seed(51)
    w1 = fbm(n, 3.0, 1) * 60
    w2 = fbm(n, 3.0, 1) * 30
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    ph = (xx * 0.3 + yy) / n * 2 * np.pi * 22
    # rides asymétriques (crête plus raide)
    r = np.sin(ph + w1 / n * 40 * np.pi * 0.25 + w2 * 0.02)
    rip = np.where(r > 0, r ** 0.7, -(-r) ** 1.4) * 0.5 + 0.5
    ampm = np.clip(fbm(n, 2.4, 2) * 1.4 - 0.2, 0, 1)
    grain = fbm(n, 0.3, 200)
    H = rip * 0.35 * ampm + fbm(n, 2.2, 2) * 0.45 + grain * 0.2
    C = ramp(H, [(0, '#a8834e'), (0.45, '#c9a36a'), (0.8, '#dcbd86'), (1, '#e8cf9e')])
    C *= (0.9 + 0.2 * grain)[..., None]
    pebbles(n, H, C, 220, 2, 5, [hex2rgb('#8f7556'), hex2rgb('#a8916e'), hex2rgb('#6e5a43')])
    ao = cavity_ao(H, 5, 2.5)
    C *= (0.7 + 0.3 * ao)[..., None]
    T.save_set(OUT, 'sand', C, H, np.full_like(H, 0.93), ao, nstr=4)


def gen_cracked():
    n = 1024
    T.seed(61)
    f1, f2, idx, _ = worley(n, 14)
    e = f2 - f1
    crack = np.clip(1 - e / 3.0, 0, 1)
    f1b, f2b, _, _ = worley(n, 34)
    crack2 = np.clip(1 - (f2b - f1b) / 2.0, 0, 1) * (fbm(n, 2.5, 2) > 0.5)
    plates = np.clip(e / 25, 0, 1) ** 0.5
    H = plates * 0.5 + fbm(n, 1.5, 10) * 0.25 + fbm(n, 2.4, 2) * 0.25
    H = H * (1 - np.maximum(crack, crack2 * 0.7))
    C = ramp(fbm(n, 2.3, 2) * 0.6 + H * 0.4, [(0, '#8a6a46'), (0.5, '#b08c5e'), (1, '#cdaa7a')])
    C *= (1 - np.maximum(crack, crack2 * 0.6) * 0.65)[..., None]
    pebbles(n, H, C, 300, 2, 6, [hex2rgb('#7a6650'), hex2rgb('#9c8466')])
    ao = cavity_ao(H, 4, 3)
    C *= (0.65 + 0.35 * ao)[..., None]
    T.save_set(OUT, 'cracked', C, H, np.full_like(H, 0.92), ao, nstr=6)


def gen_deadgrass():
    n = 1024
    h, C = soil(n, '#211c15', '#463a2a', 71)
    H = h * 0.18
    cols = hsv_jitter(hex2rgb('#6b6a45'), 8, 0.03, 0.1, 0.2) + hsv_jitter(hex2rgb('#8a7d55'), 6, 0.03, 0.1, 0.2) + hsv_jitter(hex2rgb('#4f553a'), 6, 0.02, 0.1, 0.2)
    T.seed(72)
    sp = blade_sprites(24, 15, 2.2)
    strokes(n, H, C, 30000, sp, cols, (0.2, 1.0), tipcol=hex2rgb('#a29a72'))
    m = fbm(n, 2.5, 2)
    C = C * (0.8 + 0.35 * m[..., None])
    bare = np.clip((fbm(n, 2.6, 2) - 0.6) * 3, 0, 1)[..., None]
    h2, c2 = soil(n, '#2a2219', '#54442f', 73)
    C = C * (1 - bare) + c2 * bare
    ao = cavity_ao(H, 3, 3)
    C *= (0.55 + 0.45 * ao)[..., None]
    T.save_set(OUT, 'deadgrass', C, H, 0.88 - H * 0.1, ao, nstr=5)


def gen_gravel():
    n = 1024
    h, C = soil(n, '#2b2823', '#4a443b', 81)
    H = h * 0.1
    cols = [hex2rgb(c) for c in ['#6f6c66', '#86817a', '#5c5852', '#9a948a', '#77706a', '#8c8170', '#5f5a50']]
    T.seed(82)
    pebbles(n, H, C, 9000, 3, 9, cols, 0.8)
    ao = cavity_ao(H, 4, 3.5)
    C *= (0.45 + 0.55 * ao)[..., None]
    T.save_set(OUT, 'gravel', C, H, 0.75 + 0.15 * (1 - H), ao, nstr=8)


def gen_asphalt():
    n = 1024
    T.seed(91)
    base = fbm(n, 2.2, 2) * 0.6 + fbm(n, 1.0, 50) * 0.4
    speck = T.rng.random((n, n))
    agg = (speck > 0.93).astype(np.float32) * T.rng.random((n, n))
    H = base * 0.3 + agg * 0.5 + blur(agg, 0.8) * 0.4
    C = ramp(base, [(0, '#2a2b2d'), (1, '#45464a')])
    C += (agg * 0.18)[..., None]
    dark = (speck < 0.04)[..., None]
    C = np.where(dark, C * 0.55, C)
    f1, f2, _, _ = worley(n, 7)
    crack = np.clip(1 - (f2 - f1) / 1.6, 0, 1) * (fbm(n, 2.6, 2) > 0.62)
    H = H * (1 - crack)
    C *= (1 - crack * 0.6)[..., None]
    stain = np.clip((fbm(n, 2.8, 2) - 0.65) * 3, 0, 1)
    C *= (1 - stain * 0.25)[..., None]
    ao = cavity_ao(H, 2, 3)
    C *= (0.7 + 0.3 * ao)[..., None]
    rough = 0.88 - stain * 0.3 - agg * 0.1
    T.save_set(OUT, 'asphalt', C, H, rough, ao, nstr=5)


def gen_pavers():
    n = 1024
    T.seed(101)
    k = 4
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    s = n / k
    gx = (xx % s) / s; gy = (yy % s) / s
    jit = fbm(n, 3, 1) * 6
    edge = np.minimum(np.minimum(gx, 1 - gx), np.minimum(gy, 1 - gy)) * s + jit - 3
    gap = np.clip(1 - edge / 5, 0, 1)
    tid = (np.floor(xx / s) + np.floor(yy / s) * 7) % 13
    tv = (tid / 13.0)
    surf = fbm(n, 2.0, 4) * 0.5 + fbm(n, 1.0, 80) * 0.5
    bevel = np.clip(edge / 10, 0, 1) ** 0.5
    H = bevel * (0.75 + surf * 0.25)
    C = ramp(surf * 0.4 + tv * 0.6, [(0, '#77736c'), (0.5, '#8e8a82'), (1, '#a39e94')])
    C *= (0.88 + 0.12 * tv)[..., None]
    dirt = blur(gap, 6)
    C *= (1 - dirt * 0.35)[..., None]
    C = C * (1 - gap[..., None]) + hex2rgb('#2f2a22') * gap[..., None]
    stain = np.clip((fbm(n, 2.6, 2) - 0.6) * 2.5, 0, 1)
    C *= (1 - stain * 0.2)[..., None]
    ao = cavity_ao(H, 4, 3)
    C *= (0.6 + 0.4 * ao)[..., None]
    T.save_set(OUT, 'pavers', C, H, 0.85 + gap * 0.1, ao, nstr=7)


# ---------------------------------------------------------------- matériaux d'objets

def gen_bark():
    n = 512
    T.seed(111)
    a = fbm(n, 2.4, 2, aniso=(0.12, 1.0))
    b = fbm(n, 1.8, 8, aniso=(0.25, 1.0))
    f1, f2, _, _ = worley(n, 10)
    plates = np.clip((f2 - f1) / 18, 0, 1)
    pl = warp(plates, fbm(n, 2, 2) * 20, 0)
    pl = norm(blur(pl, 1))
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    fiss = np.abs(np.sin((xx / n * 14 + a * 2.2) * np.pi))
    H = norm(fiss ** 0.5 * 0.55 + b * 0.25 + pl * 0.2)
    C = ramp(H, [(0, '#1c140d'), (0.4, '#3d2e22'), (0.75, '#5e4b3a'), (1, '#7a6a58')])
    lich = np.clip((fbm(n, 2.6, 2) - 0.66) * 4, 0, 1) * (H > 0.5)
    C = C * (1 - lich[..., None] * 0.6) + hex2rgb('#7f8a5a') * lich[..., None] * 0.6
    ao = cavity_ao(H, 3, 3)
    C *= (0.5 + 0.5 * ao)[..., None]
    T.save_set(OUT, 'bark', C, H, np.full_like(H, 0.92), ao, nstr=10)


def gen_rock():
    n = 512
    T.seed(121)
    h = fbm(n, 2.3, 1) * 0.55 + fbm(n, 1.4, 16) * 0.3
    f1, f2, _, _ = worley(n, 6)
    cr = np.clip(1 - (f2 - f1) / 2.2, 0, 1) * (fbm(n, 2.5, 2) > 0.45)
    speck = (T.rng.random((n, n)) > 0.97) * 0.5
    H = norm(h - cr * 0.35 + blur(speck, 0.6) * 0.15)
    C = ramp(fbm(n, 2.4, 2) * 0.6 + H * 0.4, [(0, '#4a4844'), (0.5, '#77736b'), (1, '#a29d93')])
    C += (blur(speck.astype(np.float32), 0.5) * 0.35)[..., None]
    lich = np.clip((fbm(n, 2.4, 3) - 0.62) * 5, 0, 1)
    C = C * (1 - lich[..., None] * 0.55) + hex2rgb('#a8a06a') * lich[..., None] * 0.55
    ao = cavity_ao(H, 4, 3)
    C *= (0.55 + 0.45 * ao)[..., None]
    T.save_set(OUT, 'rock', C, H, 0.85 - lich * 0.05, ao, nstr=9)


def gen_wood():
    n = 512
    T.seed(131)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    planks = 4
    py = (yy / n * planks)
    pid = np.floor(py)
    fy = py - pid
    wv = fbm(n, 2.8, 1, aniso=(1.0, 0.3)) * 1.2 + pid * 1.7
    grain = np.sin((fy * 18 + wv * 2 + np.sin(xx / n * np.pi * 2 * 2 + pid) * 0.6) * np.pi)
    grain = grain * 0.5 + 0.5
    fine = fbm(n, 1.0, 60, aniso=(1.0, 0.1))
    seam = np.clip(1 - np.minimum(fy, 1 - fy) * n / planks / 2.5, 0, 1)
    H = (1 - seam) * (0.7 + grain * 0.2 + fine * 0.1)
    tone = (pid * 0.37) % 1
    C = ramp(grain * 0.5 + fine * 0.2 + tone * 0.3, [(0, '#5a3b22'), (0.5, '#7c5533'), (1, '#9a6e44')])
    C *= (1 - seam[..., None] * 0.7)
    weather = fbm(n, 2.5, 2)
    C = C * (0.8 + weather[..., None] * 0.3)
    ao = cavity_ao(H, 3, 3)
    C *= (0.6 + 0.4 * ao)[..., None]
    T.save_set(OUT, 'wood', C, H, 0.8 + seam * 0.1, ao, nstr=6)


def gen_paint():
    """Métal peint écaillé, en plusieurs teintes (même relief)."""
    n = 512
    T.seed(141)
    grime = fbm(n, 2.4, 2)
    chips = np.clip((fbm(n, 2.0, 4) - 0.68) * 8, 0, 1)
    rust = np.clip((fbm(n, 2.6, 2) * 0.7 + chips * 0.6 - 0.62) * 4, 0, 1)
    sc = np.zeros((n, n), np.float32)
    sp = blade_sprites(16, 40, 1.2)
    Cs = np.zeros((n, n, 3), np.float32)
    strokes(n, sc, Cs, 28, sp, [np.ones(3)], (0.8, 1.0))
    scratch = (sc > 0.3).astype(np.float32)
    H = 0.6 - chips * 0.2 - rust * 0.15 + fbm(n, 1, 60) * 0.05 - scratch * 0.1
    H = norm(H)
    ao = cavity_ao(H, 3, 2)
    for name, col in [('red', '#8e1f1a'), ('green', '#2e4f35'), ('blue', '#2b4a6e'), ('yellow', '#b8902a'), ('white', '#c9c6bd'), ('olive', '#4b5230')]:
        base = hex2rgb(col)
        C = np.broadcast_to(base, (n, n, 3)) * (0.8 + 0.25 * grime[..., None])
        C = C * (1 - chips[..., None]) + hex2rgb('#5a5a58') * chips[..., None]
        C = C * (1 - rust[..., None]) + ramp(fbm(n, 1.5, 8), [(0, '#4a2412'), (1, '#8a4a22')]) * rust[..., None]
        C = C * (1 - scratch[..., None] * 0.35) + hex2rgb('#6a6a66') * scratch[..., None] * 0.35
        C *= (0.7 + 0.3 * ao)[..., None]
        T.save_rgb(f'{OUT}/paint_{name}_c.webp', C, 86)
    rough = 0.45 + rust * 0.45 + grime * 0.1
    T.save_rgb(f'{OUT}/paint_n.webp', T.normal_map(H, 4), 92)
    T.save_rgb(f'{OUT}/paint_m.webp', np.stack([ao, rough, H], -1), 90)


def gen_concrete():
    n = 512
    T.seed(151)
    h = fbm(n, 2.2, 2) * 0.5 + fbm(n, 1.0, 80) * 0.5
    pores = (T.rng.random((n, n)) > 0.985).astype(np.float32)
    H = norm(h - blur(pores, 0.8) * 0.8)
    C = ramp(fbm(n, 2.4, 2) * 0.7 + h * 0.3, [(0, '#5f5d58'), (0.5, '#86837c'), (1, '#a6a299')])
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    streak = fbm(n, 2.0, 2, aniso=(1.0, 0.08)) * (1 - yy / n) ** 0.5
    C *= (1 - np.clip((streak - 0.5) * 1.5, 0, 0.35))[..., None]
    lich = np.clip((fbm(n, 2.4, 3) - 0.65) * 5, 0, 1)
    lc = ramp(fbm(n, 1.5, 6), [(0, '#9a9a5a'), (1, '#c8c49a')])
    C = C * (1 - lich[..., None] * 0.6) + lc * lich[..., None] * 0.6
    ao = cavity_ao(H, 3, 3)
    C *= (0.6 + 0.4 * ao)[..., None]
    T.save_set(OUT, 'concrete', C, H, np.full_like(H, 0.9), ao, nstr=5)


def gen_cactus():
    n = 512
    T.seed(161)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    ribs = np.abs(np.sin(xx / n * np.pi * 16))
    H = ribs ** 0.6 * 0.8 + fbm(n, 1.5, 10) * 0.2
    C = ramp(H * 0.7 + fbm(n, 2.4, 2) * 0.3, [(0, '#1f3a1f'), (0.6, '#3f6b35'), (1, '#6f9850')])
    # épines (points clairs le long des arêtes)
    sp = ((ribs > 0.97) & (np.sin(yy / n * np.pi * 120) > 0.92)).astype(np.float32)
    C = C * (1 - sp[..., None]) + hex2rgb('#e8e0c0') * sp[..., None]
    H = np.maximum(H, sp)
    ao = cavity_ao(H, 3, 2)
    C *= (0.6 + 0.4 * ao)[..., None]
    T.save_set(OUT, 'cactus', C, H, np.full_like(H, 0.7), ao, nstr=6)


# ---------------------------------------------------------------- feuillages (cartes avec alpha)

def gen_leaves(name, cols, n=512, count=170, L=(38, 62), shape_w=(0.38, 0.55), seedv=171, radius=0.44):
    T.seed(seedv)
    A = np.zeros((n, n), np.float32)
    C = np.zeros((n, n, 3), np.float32)
    c = n / 2
    # quelques rameaux sous les feuilles
    for k in range(6):
        ang = k / 6 * 2 * np.pi + T.rng.random()
        for t in np.linspace(0, 1, 80):
            x = c + np.cos(ang) * t * n * radius; y = c + np.sin(ang) * t * n * radius
            r = 2.6 * (1 - t) + 0.8
            X0, X1 = int(x - 4), int(x + 5); Y0, Y1 = int(y - 4), int(y + 5)
            yy, xx = np.mgrid[Y0:Y1, X0:X1]
            m = ((xx - x) ** 2 + (yy - y) ** 2 <= r * r) & (xx >= 0) & (xx < n) & (yy >= 0) & (yy < n)
            A[yy[m], xx[m]] = 1; C[yy[m], xx[m]] = hex2rgb('#3a2a1c')
    order = sorted(range(count), key=lambda i: T.rng.random())
    for i in order:
        Ll = L[0] + T.rng.random() * (L[1] - L[0])
        W = Ll * (shape_w[0] + T.rng.random() * (shape_w[1] - shape_w[0]))
        lv = 0.35 + 0.65 * T.rng.random()
        col = cols[T.rng.integers(len(cols))] * (0.65 + 0.5 * lv)
        lh, lc, sh = leaf_sprite(Ll, W, 0.4, col, 0.75)
        rr = (T.rng.random() ** 0.7) * n * radius
        a = T.rng.random() * 2 * np.pi
        x = c + np.cos(a) * rr; y = c + np.sin(a) * rr
        ang = a + (T.rng.random() - 0.5) * 1.4
        lc = rotate_sprite(lc, ang); sh = rotate_sprite(sh.astype(np.float32), ang)
        # dégradé d'éclairage le long de la feuille
        x0 = int(x - lc.shape[1] / 2); y0 = int(y - lc.shape[0] / 2)
        x1 = min(n, x0 + lc.shape[1]); y1 = min(n, y0 + lc.shape[0])
        xs0 = max(0, x0); ys0 = max(0, y0)
        sub = (slice(ys0, y1), slice(xs0, x1))
        spr = (slice(ys0 - y0, y1 - y0), slice(xs0 - x0, x1 - x0))
        m = sh[spr] > 0.5
        A[sub] = np.where(m, 1, A[sub])
        C[sub] = np.where(m[..., None], lc[spr], C[sub])
    A = np.clip(blur(A, 0.6) * 1.2, 0, 1)
    T.save_rgba(f'{OUT}/{name}_c.webp', np.concatenate([C, A[..., None]], -1), 88)


def gen_needles(name='pine', n=512):
    T.seed(181)
    A = np.zeros((n, n), np.float32)
    C = np.zeros((n, n, 3), np.float32)
    cols = hsv_jitter(hex2rgb('#2c4a26'), 6, 0.02, 0.1, 0.25) + hsv_jitter(hex2rgb('#3d5e2e'), 4, 0.02, 0.1, 0.2)
    def line(x0, y0, x1, y1, w, col):
        L = int(max(abs(x1 - x0), abs(y1 - y0))) + 1
        for t in np.linspace(0, 1, L * 2):
            x = x0 + (x1 - x0) * t; y = y0 + (y1 - y0) * t
            r = w * (1 - t * 0.6)
            for dx in range(-2, 3):
                for dy in range(-2, 3):
                    if dx * dx + dy * dy <= r * r + 0.3:
                        X = int(x + dx); Y = int(y + dy)
                        if 0 <= X < n and 0 <= Y < n:
                            A[Y, X] = 1; C[Y, X] = col
    # tige principale verticale + rameaux latéraux couverts d'aiguilles
    line(n / 2, n - 4, n / 2, 8, 2.5, hex2rgb('#3b2b1c'))
    for k in range(9):
        y = n - 30 - k * (n - 60) / 9
        for s in (-1, 1):
            L = (n * 0.42) * (1 - k / 12)
            x1 = n / 2 + s * L; y1 = y - L * 0.5
            line(n / 2, y, x1, y1, 1.6, hex2rgb('#3b2b1c'))
            for t in np.linspace(0.05, 1, 22):
                bx = n / 2 + (x1 - n / 2) * t; by = y + (y1 - y) * t
                for side in (-1, 1):
                    ang = np.arctan2(y1 - y, x1 - n / 2) + side * (0.9 + T.rng.random() * 0.3)
                    nl = 14 + T.rng.random() * 8
                    line(bx, by, bx + np.cos(ang) * nl, by + np.sin(ang) * nl, 1.0, cols[T.rng.integers(len(cols))])
    A = np.clip(blur(A, 0.5) * 1.3, 0, 1)
    T.save_rgba(f'{OUT}/{name}_c.webp', np.concatenate([C, A[..., None]], -1), 90)


def gen_fern(n=512):
    T.seed(191)
    A = np.zeros((n, n), np.float32)
    C = np.zeros((n, n, 3), np.float32)
    cols = hsv_jitter(hex2rgb('#3f6a26'), 6, 0.02, 0.1, 0.2)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    for k in range(26):
        t = k / 26
        y = n - 20 - t * (n - 40)
        L = n * 0.46 * np.sin(np.pi * (0.12 + 0.88 * t)) ** 0.8 * (1 - t * 0.55)
        for s in (-1, 1):
            ang = -0.45  # folioles inclinées vers la pointe
            ca, sa = np.cos(ang), np.sin(ang)
            dx = (xx - n / 2) * s; dy = yy - y
            u = dx * ca - dy * sa; v = dx * sa + dy * ca
            u = u / max(L, 1); v = v / 5.5
            m = (u > 0) & (u < 1) & (np.abs(v) < (1 - u) ** 0.6 * (1 + 0.25 * np.sin(u * 40)))
            col = cols[T.rng.integers(len(cols))] * (0.8 + 0.3 * T.rng.random())
            A[m] = 1
            C[m] = col * (0.75 + 0.4 * (np.abs(v[m]) < 0.2))[..., None]
    m = (np.abs(xx - n / 2) < 2.2) & (yy > 15)
    A[m] = 1; C[m] = hex2rgb('#4a5a24')
    A = np.clip(blur(A, 0.6) * 1.3, 0, 1)
    T.save_rgba(f'{OUT}/fern_c.webp', np.concatenate([C, A[..., None]], -1), 88)


ALL = {
    'grass': gen_grass, 'dirt': gen_dirt, 'forest': gen_forest, 'moss': gen_moss, 'sand': gen_sand, 'cracked': gen_cracked,
    'deadgrass': gen_deadgrass, 'gravel': gen_gravel, 'asphalt': gen_asphalt, 'pavers': gen_pavers,
    'bark': gen_bark, 'rock': gen_rock, 'wood': gen_wood, 'paint': gen_paint, 'concrete': gen_concrete, 'cactus': gen_cactus,
    'leaves': lambda: gen_leaves('leaves', hsv_jitter(hex2rgb('#3e6b2a'), 8, 0.03, 0.12, 0.25) + hsv_jitter(hex2rgb('#5a7f30'), 4, 0.03, 0.1, 0.2)),
    'bushleaves': lambda: gen_leaves('bushleaves', hsv_jitter(hex2rgb('#355a24'), 8, 0.03, 0.1, 0.25), count=260, L=(26, 44), shape_w=(0.45, 0.6), seedv=172),
    'deadleaves': lambda: gen_leaves('deadleaves', [hex2rgb(c) for c in ['#6b5a2a', '#7a4a1f', '#5a4824', '#8a6a32']], count=90, L=(30, 50), seedv=173),
    'pine': gen_needles, 'fern': gen_fern,
}

if __name__ == '__main__':
    names = sys.argv[1:] or list(ALL)
    for nm in names:
        print('·', nm, flush=True)
        ALL[nm]()
