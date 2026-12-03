"""Atlas de feuillage peint (client/public/tex/foliage.webp), 2 × 2 cases :
  0 (haut gauche)  : rameau de feuilles (arbres feuillus)
  1 (haut droite)  : touffe d'aiguilles (pins)
  2 (bas gauche)   : fronde de fougère
  3 (bas droite)   : petites feuilles rondes (buissons)
RVB = valeur peinte (gris : lumière, nervures, bord plus clair), A = découpe. La couleur vient du jeu (palette du lieu).
Usage : python tools/assets/foliage_tex.py
"""
import os
import math
import random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'client', 'public', 'tex')
S = 512          # taille d'une case (atlas = 2S)
SS = 3           # suréchantillonnage (bords nets après réduction)
rnd = random.Random(11)


def leaf_poly(cx, cy, ang, L, W, tip=0.0, n=18):
    """Feuille pointue : contour (liste de points) le long d'un axe."""
    pts = []
    ca, sa = math.cos(ang), math.sin(ang)
    for side in (1, -1):
        rng = range(n + 1) if side == 1 else range(n, -1, -1)
        for i in rng:
            t = i / n
            w = W * math.sin(math.pi * t) ** 0.8 * (1 - 0.25 * t) * (1 + tip * (t - 0.5))
            x, y = t * L, side * w
            pts.append((cx + x * ca - y * sa, cy + x * sa + y * ca))
    return pts


def cell(draw_fn):
    n = S * SS
    val = Image.new('L', (n, n), 0)
    alpha = Image.new('L', (n, n), 0)
    draw_fn(ImageDraw.Draw(val), ImageDraw.Draw(alpha), n)
    val = val.resize((S, S), Image.LANCZOS)
    alpha = alpha.resize((S, S), Image.LANCZOS)
    return np.asarray(val, np.float32) / 255, np.asarray(alpha, np.float32) / 255


def draw_leaf(dv, da, cx, cy, ang, L, W, shade, rib=True):
    pts = leaf_poly(cx, cy, ang, L, W)
    da.polygon(pts, fill=255)
    # dégradé peint : base plus sombre, bout plus clair, bord éclairé d'un côté
    for k in range(6):
        t = k / 6
        sub = leaf_poly(cx, cy, ang, L * (1 - t * 0.12), W * (1 - t * 0.85))
        v = int(255 * min(1, shade * (0.72 + 0.32 * t)))
        dv.polygon(sub, fill=v)
    if rib:
        ca, sa = math.cos(ang), math.sin(ang)
        dv.line([(cx, cy), (cx + L * 0.85 * ca, cy + L * 0.85 * sa)], fill=int(255 * shade * 0.55), width=max(2, int(W * 0.09)))


def branchy(dv, da, n):
    """Rameau : tige centrale + feuilles alternées, éventail vers le haut."""
    k = n / 512
    base = (n * 0.5, n * 0.97)
    for b in range(5):
        ang = -math.pi / 2 + (b - 2) * 0.42 + rnd.uniform(-0.1, 0.1)
        L = n * rnd.uniform(0.62, 0.8)
        ex, ey = base[0] + math.cos(ang) * L, base[1] + math.sin(ang) * L
        dv.line([base, (ex, ey)], fill=70, width=int(7 * k))
        da.line([base, (ex, ey)], fill=255, width=int(7 * k))
        for i in range(7):
            t = 0.2 + i / 7 * 0.8
            px, py = base[0] + (ex - base[0]) * t, base[1] + (ey - base[1]) * t
            for side in (-1, 1):
                if i == 6 and side == 1:
                    continue
                la = ang + side * rnd.uniform(0.55, 0.95)
                draw_leaf(dv, da, px, py, la, n * rnd.uniform(0.14, 0.2) * (1.1 - t * 0.35), n * rnd.uniform(0.045, 0.06), rnd.uniform(0.72, 1.0))
        draw_leaf(dv, da, ex, ey, ang, n * 0.17, n * 0.055, rnd.uniform(0.85, 1.0))


def needles(dv, da, n):
    """Touffe d'aiguilles : rameaux retombants couverts d'aiguilles fines."""
    k = n / 512
    for b in range(7):
        ang = -math.pi / 2 + (b - 3) * 0.33
        L = n * rnd.uniform(0.6, 0.85)
        bx, by = n * 0.5, n * 0.98
        pts = []
        for i in range(24):
            t = i / 23
            a = ang + (t ** 2) * 0.5 * (1 if b >= 3 else -1)
            pts.append((bx + math.cos(a) * L * t, by + math.sin(a) * L * t))
        dv.line(pts, fill=60, width=int(6 * k)); da.line(pts, fill=255, width=int(6 * k))
        for i in range(2, 24):
            px, py = pts[i]
            t = i / 23
            seg_a = math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0])
            for side in (-1, 1):
                na = seg_a + side * rnd.uniform(0.6, 1.1)
                ln = n * 0.11 * (1.15 - t * 0.6)
                q = (px + math.cos(na) * ln, py + math.sin(na) * ln)
                v = int(255 * rnd.uniform(0.62, 1.0))
                w = max(2, int(5 * k))
                dv.line([(px, py), q], fill=v, width=w); da.line([(px, py), q], fill=255, width=w)


def frond(dv, da, n):
    """Fronde de fougère : rachis courbe + folioles décroissantes."""
    k = n / 512
    pts = []
    for i in range(40):
        t = i / 39
        pts.append((n * 0.5 + math.sin(t * 1.4) * n * 0.05, n * 0.98 - t * n * 0.92))
    dv.line(pts, fill=70, width=int(7 * k)); da.line(pts, fill=255, width=int(7 * k))
    for i in range(3, 39, 2):
        t = i / 39
        px, py = pts[i]
        for side in (-1, 1):
            L = n * 0.36 * math.sin(math.pi * (0.15 + 0.85 * t)) * (1.05 - t * 0.5)
            a = -math.pi / 2 + side * (1.25 - t * 0.35)
            draw_leaf(dv, da, px, py, a, L, n * 0.032 * (1.1 - t * 0.4), rnd.uniform(0.7, 1.0), rib=False)


def round_leaves(dv, da, n):
    """Petites feuilles arrondies serrées (buissons)."""
    for i in range(70):
        a = rnd.uniform(0, 2 * math.pi)
        r = n * 0.36 * math.sqrt(rnd.random())
        cx, cy = n * 0.5 + math.cos(a) * r, n * 0.52 + math.sin(a) * r
        draw_leaf(dv, da, cx, cy, rnd.uniform(0, 2 * math.pi), n * rnd.uniform(0.1, 0.15), n * rnd.uniform(0.045, 0.06), rnd.uniform(0.66, 1.0))


def main():
    cells = [cell(branchy), cell(needles), cell(frond), cell(round_leaves)]
    atlas = np.zeros((2 * S, 2 * S, 4), np.float32)
    for i, (v, a) in enumerate(cells):
        y, x = (i // 2) * S, (i % 2) * S
        # étend la couleur sous les bords transparents (pas de liseré sombre avec les mipmaps)
        vi = Image.fromarray((v * 255).astype(np.uint8))
        for _ in range(6):
            vi = Image.fromarray(np.maximum(np.asarray(vi), np.asarray(vi.filter(ImageFilter.MaxFilter(5)))))
        vv = np.asarray(vi, np.float32) / 255
        vv = np.where(a > 0.02, v / np.maximum(a, 0.02), vv)
        atlas[y:y + S, x:x + S, 0] = np.clip(vv, 0, 1)
        atlas[y:y + S, x:x + S, 1] = np.clip(vv, 0, 1)
        atlas[y:y + S, x:x + S, 2] = np.clip(vv, 0, 1)
        atlas[y:y + S, x:x + S, 3] = a
    img = Image.fromarray((atlas * 255).astype(np.uint8), 'RGBA')
    os.makedirs(OUT, exist_ok=True)
    img.save(os.path.join(OUT, 'foliage.webp'), 'WEBP', quality=92, method=6)
    print('foliage.webp', img.size)


if __name__ == '__main__':
    main()
