"""Matériaux procéduraux Blender (nœuds) destinés à être « cuits » en textures : tissu, jean, cuir, peau, cheveux, écossais, camouflage, métal."""
import bpy
import blib as B


class N:
    """Petit assistant pour construire des graphes de nœuds."""
    def __init__(self, name):
        self.m = bpy.data.materials.new(name)
        self.m.use_nodes = True
        self.t = self.m.node_tree
        self.nodes = self.t.nodes
        self.bsdf = self.nodes['Principled BSDF']
        self.out = self.nodes['Material Output']
        self.coord = self.n('ShaderNodeTexCoord')

    def n(self, kind, **kw):
        node = self.nodes.new(kind)
        for k, v in kw.items():
            if k in node.inputs:
                node.inputs[k].default_value = v
            else:
                setattr(node, k, v)
        return node

    def l(self, a, b):
        self.t.links.new(a, b)

    def obj(self):
        return self.coord.outputs['Object']

    def noise(self, scale, detail=4, rough=0.55, vec=None, dim='3D'):
        nz = self.n('ShaderNodeTexNoise', noise_dimensions=dim)
        nz.inputs['Scale'].default_value = scale
        nz.inputs['Detail'].default_value = detail
        nz.inputs['Roughness'].default_value = rough
        self.l(vec or self.obj(), nz.inputs['Vector'])
        return nz.outputs['Fac']

    def voronoi(self, scale, vec=None, feature='F1', dist='EUCLIDEAN'):
        v = self.n('ShaderNodeTexVoronoi', feature=feature, distance=dist)
        v.inputs['Scale'].default_value = scale
        self.l(vec or self.obj(), v.inputs['Vector'])
        return v.outputs['Distance']

    def wave(self, scale, kind='BANDS', direction='X', distortion=0.0, detail=2.0, vec=None, profile='SIN'):
        w = self.n('ShaderNodeTexWave', wave_type=kind, bands_direction=direction, wave_profile=profile)
        w.inputs['Scale'].default_value = scale
        w.inputs['Distortion'].default_value = distortion
        w.inputs['Detail'].default_value = detail
        self.l(vec or self.obj(), w.inputs['Vector'])
        return w.outputs['Fac']

    def math(self, op, a, b=None, clamp=False):
        m = self.n('ShaderNodeMath', operation=op, use_clamp=clamp)
        for i, x in enumerate((a, b)):
            if x is None:
                continue
            if isinstance(x, (int, float)):
                m.inputs[i].default_value = x
            else:
                self.l(x, m.inputs[i])
        return m.outputs[0]

    def ramp(self, fac, stops):
        r = self.n('ShaderNodeValToRGB')
        el = r.color_ramp.elements
        while len(el) > 2:
            el.remove(el[-1])
        for i, (pos, col) in enumerate(stops):
            e = el[i] if i < 2 else el.new(pos)
            e.position = pos
            e.color = (*B.srgb(col), 1) if isinstance(col, str) else col
        self.l(fac, r.inputs['Fac'])
        return r.outputs['Color']

    def mix(self, fac, a, b, blend='MIX'):
        m = self.n('ShaderNodeMix', data_type='RGBA', blend_type=blend)
        for sock, val in ((m.inputs[0], fac), (m.inputs[6], a), (m.inputs[7], b)):
            if isinstance(val, (int, float)):
                sock.default_value = val
            elif isinstance(val, tuple):
                sock.default_value = (*val, 1) if len(val) == 3 else val
            elif isinstance(val, str):
                sock.default_value = (*B.srgb(val), 1)
            else:
                self.l(val, sock)
        return m.outputs[2]

    def attr(self, name):
        a = self.n('ShaderNodeVertexColor', layer_name=name)
        return a.outputs['Color']

    def sep(self, col):
        s = self.n('ShaderNodeSeparateColor')
        self.l(col, s.inputs['Color'])
        return s.outputs

    def bump(self, h, strength=0.3, dist=0.002):
        b = self.n('ShaderNodeBump')
        b.inputs['Strength'].default_value = strength
        b.inputs['Distance'].default_value = dist
        self.l(h, b.inputs['Height'])
        self.l(b.outputs['Normal'], self.bsdf.inputs['Normal'])
        return b

    def color(self, c):
        self.l(c, self.bsdf.inputs['Base Color'])

    def rough(self, r):
        if isinstance(r, (int, float)):
            self.bsdf.inputs['Roughness'].default_value = r
        else:
            self.l(r, self.bsdf.inputs['Roughness'])

    def metal(self, v):
        self.bsdf.inputs['Metallic'].default_value = v

    def scaled(self, sx, sy, sz):
        mp = self.n('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = (sx, sy, sz)
        self.l(self.obj(), mp.inputs['Vector'])
        return mp.outputs['Vector']


def fabric(name, col, dark=None, weave=900, dirt=0.12, rough=0.85):
    """Tissu tissé (coton, toile) avec usure et salissures."""
    g = N(name)
    dark = dark or col
    w1 = g.wave(min(weave, 260), direction='X'); w2 = g.wave(min(weave, 260), direction='Z')
    weave_h = g.math('MULTIPLY', g.math('ADD', w1, w2), 0.5)
    big = g.noise(6, 6, 0.6)
    base = g.mix(g.math('MULTIPLY', big, 0.45), col, dark)
    d = g.noise(14, 8, 0.7)
    dm = g.math('MULTIPLY', g.math('SUBTRACT', d, 0.55), 3.0 * dirt, clamp=True)
    c = g.mix(dm, base, '#3b3428')
    c = g.mix(g.math('MULTIPLY', weave_h, 0.06), c, '#000000')
    g.color(c)
    g.rough(rough)
    g.bump(g.math('ADD', g.math('MULTIPLY', weave_h, 0.4), g.math('MULTIPLY', g.noise(60, 4), 0.6)), 0.25, 0.002)
    return g.m


def denim(name, col='#2c3e5c', light='#5a7396'):
    g = N(name)
    v = g.scaled(1, 1, 1)
    tw = g.wave(160, direction='DIAGONAL', vec=v)
    fade = g.noise(3, 3)
    base = g.mix(g.math('MULTIPLY', fade, 0.7), col, light)
    c = g.mix(g.math('MULTIPLY', tw, 0.08), base, '#ffffff', 'SCREEN')
    dirt = g.math('MULTIPLY', g.math('SUBTRACT', g.noise(10, 8), 0.58), 2.5, clamp=True)
    c = g.mix(dirt, c, '#4a4030')
    g.color(c)
    g.rough(0.9)
    g.bump(g.math('ADD', tw, g.math('MULTIPLY', g.noise(40, 3), 0.5)), 0.22, 0.002)
    return g.m


def leather(name, col='#3b2a1e', rough=0.55):
    g = N(name)
    cr = g.voronoi(120, feature='DISTANCE_TO_EDGE')
    n = g.noise(20, 6)
    c = g.mix(g.math('MULTIPLY', n, 0.6), col, '#1a120c')
    wear = g.math('MULTIPLY', g.math('SUBTRACT', g.noise(8, 4), 0.6), 3, clamp=True)
    c = g.mix(wear, c, '#7a6048')
    g.color(c)
    g.rough(rough)
    g.bump(g.math('ADD', g.math('MULTIPLY', cr, 0.5), n), 0.3, 0.002)
    return g.m


def rubber(name, col='#1e1e1e'):
    g = N(name)
    n = g.noise(30, 4)
    g.color(g.mix(g.math('MULTIPLY', n, 0.4), col, '#3a3a3a'))
    g.rough(0.8)
    g.bump(n, 0.15)
    return g.m


def metal(name, col='#5a5f66', rough=0.35, m=1.0, wear=0.3):
    g = N(name)
    n = g.noise(12, 6)
    sc = g.wave(300, direction='X', distortion=8)
    c = g.mix(g.math('MULTIPLY', n, wear), col, '#2a2a2a')
    g.color(c)
    g.rough(g.math('ADD', rough, g.math('MULTIPLY', n, 0.25)))
    g.metal(m)
    g.bump(g.math('MULTIPLY', sc, 0.2), 0.05)
    return g.m


def plastic(name, col, rough=0.45):
    g = N(name)
    n = g.noise(10, 4)
    g.color(g.mix(g.math('MULTIPLY', n, 0.25), col, '#000000'))
    g.rough(rough)
    return g.m


def plaid(name, c1='#8e1b1b', c2='#1d1d1d', c3='#d6b35a'):
    """Chemise de bûcheron (écossais)."""
    g = N(name)
    a = g.wave(9, direction='X', profile='SAW')
    b = g.wave(9, direction='Z', profile='SAW')
    sa = g.math('GREATER_THAN', a, 0.62)
    sb = g.math('GREATER_THAN', b, 0.62)
    both = g.math('MULTIPLY', sa, sb)
    one = g.math('MAXIMUM', sa, sb)
    thin = g.math('MAXIMUM', g.math('GREATER_THAN', g.wave(9, direction='X'), 0.985), g.math('GREATER_THAN', g.wave(9, direction='Z'), 0.985))
    c = g.mix(g.math('MULTIPLY', one, 0.6), c1, c2)
    c = g.mix(both, c, c2)
    c = g.mix(g.math('MULTIPLY', thin, 0.7), c, c3)
    w = g.wave(220, direction='DIAGONAL')
    c = g.mix(g.math('MULTIPLY', w, 0.08), c, '#000000')
    g.color(c)
    g.rough(0.88)
    g.bump(w, 0.2)
    return g.m


def camo(name, cols=('#4b5230', '#6b6a3e', '#3a3324', '#8a8458')):
    g = N(name)
    n1 = g.noise(7, 3, 0.5)
    n2 = g.noise(9, 3, 0.5)
    c = g.ramp(n1, [(0.0, cols[0]), (0.45, cols[0]), (0.46, cols[1]), (1.0, cols[1])])
    c = g.mix(g.math('GREATER_THAN', n2, 0.58), c, cols[2])
    c = g.mix(g.math('LESS_THAN', n2, 0.3), c, cols[3])
    w1 = g.wave(700, direction='X'); w2 = g.wave(700, direction='Z')
    h = g.math('ADD', w1, w2)
    c = g.mix(g.math('MULTIPLY', h, 0.06), c, '#000000')
    g.color(c)
    g.rough(0.85)
    g.bump(h, 0.2)
    return g.m


def skin(name, col='#c99a7a', stubble=0.0, lips='#a0585a', blush=0.2):
    """Peau : variations de teinte, rougeurs, lèvres et barbe naissante (régions dans l'attribut « reg »)."""
    g = N(name)
    reg = g.sep(g.attr('reg'))  # R = lèvres, G = barbe naissante, B = rougeurs
    n = g.noise(25, 6, 0.6)
    pores = g.voronoi(900)
    c = g.mix(g.math('MULTIPLY', n, 0.12), col, '#8a5a4a')
    c = g.mix(g.math('MULTIPLY', reg[2], blush), c, '#d06060')
    c = g.mix(g.math('MULTIPLY', reg[0], 0.75), c, lips)
    if stubble > 0:
        dots = g.math('GREATER_THAN', g.noise(500, 2), 0.5)
        st = g.math('MULTIPLY', reg[1], g.math('ADD', 0.5, g.math('MULTIPLY', dots, 0.5)))
        c = g.mix(g.math('MULTIPLY', st, stubble), c, '#2a2220')
    g.color(c)
    g.rough(g.math('ADD', 0.5, g.math('MULTIPLY', n, 0.15)))
    g.bump(g.math('ADD', g.math('MULTIPLY', pores, 0.25), g.math('MULTIPLY', n, 0.2)), 0.05, 0.0008)
    try:
        g.bsdf.inputs['Subsurface Weight'].default_value = 0.0
    except KeyError:
        pass
    return g.m


def hair(name, col='#3b2a1e', light='#6a5038', scale=400, direction='Z'):
    g = N(name)
    v = g.scaled(1, 1, 0.15) if direction == 'Z' else g.scaled(0.15, 1, 1)
    st = g.noise(scale, 2, 0.5, vec=v)
    clump = g.noise(18, 4, 0.6)
    c = g.mix(g.math('MULTIPLY', st, 0.8), col, light)
    c = g.mix(g.math('MULTIPLY', clump, 0.5), c, '#000000')
    g.color(c)
    g.rough(0.55)
    g.bump(g.math('ADD', st, g.math('MULTIPLY', clump, 0.6)), 0.4, 0.002)
    return g.m


def knit(name, col, dark=None):
    """Tricot (bonnet, écharpe) : côtes verticales."""
    g = N(name)
    rib = g.wave(160, direction='X', profile='SIN')
    st = g.wave(420, direction='Z')
    h = g.math('ADD', rib, g.math('MULTIPLY', st, 0.4))
    c = g.mix(g.math('MULTIPLY', h, 0.25), col, dark or '#000000')
    g.color(c)
    g.rough(0.95)
    g.bump(h, 0.45, 0.003)
    return g.m


def fur(name, col='#f2efe8'):
    g = N(name)
    n = g.noise(90, 6, 0.7)
    c = g.mix(g.math('MULTIPLY', n, 0.35), col, '#9a9488')
    g.color(c)
    g.rough(0.95)
    g.bump(n, 0.6, 0.004)
    return g.m


def simple(name, col, rough=0.6, m=0.0):
    g = N(name)
    g.color(g.mix(0.0, col, col))
    g.rough(rough)
    g.metal(m)
    return g.m


def eye(name, iris='#4a6a8a'):
    """Œil : sclère légèrement rosée sur les bords, iris strié avec anneau limbique sombre, pupille, cornée brillante."""
    g = N(name)
    sep = g.n('ShaderNodeSeparateXYZ')
    g.l(g.coord.outputs['Normal'], sep.inputs['Vector'])
    f = g.math('MULTIPLY', sep.outputs['Y'], -1.0)
    # stries radiales de l'iris
    st = g.noise(260, 3, 0.6, vec=g.scaled(1, 0.05, 1))
    c = g.ramp(f, [(0.0, '#c9a8a0'), (0.45, '#e8e2da'), (0.79, '#e4ddd4'), (0.8, '#2a2a28'), (0.825, iris), (0.93, iris), (0.945, '#050505'), (1.0, '#050505')])
    irism = g.math('MULTIPLY', g.math('GREATER_THAN', f, 0.81), g.math('LESS_THAN', f, 0.94))
    c = g.mix(g.math('MULTIPLY', irism, g.math('MULTIPLY', st, 0.55)), c, '#000000')
    c = g.mix(g.math('MULTIPLY', irism, g.math('MULTIPLY', g.math('SUBTRACT', 1, st), 0.25)), c, '#ffffff', 'SCREEN')
    g.color(c)
    g.rough(0.04)
    return g.m


def eye_toon(name, iris='#4a6a8a'):
    """Œil stylisé : sclère claire, grand iris en dégradé (sombre au bord, lumineux au centre), anneau limbique,
    pupille, deux reflets peints (lisibles même de loin)."""
    g = N(name)
    nrm = g.coord.outputs['Normal']
    sep = g.n('ShaderNodeSeparateXYZ')
    g.l(nrm, sep.inputs['Vector'])
    f = g.math('MULTIPLY', sep.outputs['Y'], -1.0)
    st = g.noise(220, 3, 0.6, vec=g.scaled(1, 0.05, 1))
    ir = B.srgb(iris)
    dark = tuple(x * 0.35 for x in ir) + (1,)
    lite = tuple(min(1.0, x * 1.9 + 0.03) for x in ir) + (1,)
    mid = tuple(ir) + (1,)
    c = g.ramp(f, [(0.0, '#bdb2aa'), (0.35, '#e9e3dc'), (0.7, '#f3efe9'), (0.775, '#ece6de'), (0.79, '#1c2024'), (0.81, dark),
                   (0.86, mid), (0.94, lite), (0.952, '#0b0b0d'), (1.0, '#050506')])
    irism = g.math('MULTIPLY', g.math('GREATER_THAN', f, 0.81), g.math('LESS_THAN', f, 0.95))
    c = g.mix(g.math('MULTIPLY', irism, g.math('MULTIPLY', st, 0.35)), c, '#000000')
    for vec, thr in (((0.34, -0.84, 0.42), 0.9925), ((-0.2, -0.95, -0.24), 0.9978)):
        dp = g.n('ShaderNodeVectorMath', operation='DOT_PRODUCT')
        g.l(nrm, dp.inputs[0])
        v = __import__('mathutils').Vector(vec).normalized()
        dp.inputs[1].default_value = tuple(v)
        spot = g.math('GREATER_THAN', dp.outputs['Value'], thr)
        c = g.mix(spot, c, '#ffffff')
    g.color(c)
    g.rough(0.06)
    return g.m


def skin_toon(name, col='#c99a7a', stubble=0.0, lips=None, blush=0.28):
    """Peau stylisée : teinte unie et chaude, rougeurs douces (joues, nez, oreilles), lèvres légèrement plus
    rosées, barbe naissante en simple voile (pas de points)."""
    g = N(name)
    reg = g.sep(g.attr('reg'))  # R = lèvres, G = barbe naissante, B = rougeurs
    n = g.noise(9, 3, 0.5)
    base = B.srgb(col)
    lipc = lips or '#%02x%02x%02x' % tuple(int(min(255, max(0, v))) for v in (
        int(col[1:3], 16) * 0.86 + 18, int(col[3:5], 16) * 0.62, int(col[5:7], 16) * 0.62))
    c = g.mix(g.math('MULTIPLY', n, 0.05), col, '#7a4a3a')
    c = g.mix(g.math('MULTIPLY', reg[2], blush), c, '#e0786a')
    c = g.mix(g.math('MULTIPLY', reg[0], 0.7), c, lipc)
    if stubble > 0:
        c = g.mix(g.math('MULTIPLY', reg[1], stubble * 0.55), c, '#4a3c36')
    g.color(c)
    g.rough(g.math('ADD', 0.52, g.math('MULTIPLY', n, 0.08)))
    g.bump(g.noise(120, 2, 0.5), 0.02, 0.0005)
    return g.m


def hair_toon(name, col='#3b2a1e', light='#6a5038'):
    """Cheveux stylisés : mèches dessinées (stries dans le sens de la pousse), reflet clair sur le dessus,
    racines plus sombres."""
    g = N(name)
    sepz = g.n('ShaderNodeSeparateXYZ')
    g.l(g.coord.outputs['Normal'], sepz.inputs['Vector'])
    up = sepz.outputs['Z']
    v = g.scaled(1, 1, 0.12)
    st = g.noise(260, 2, 0.5, vec=v)
    clump = g.noise(40, 3, 0.55, vec=g.scaled(1, 1, 0.3))
    c = g.mix(g.math('MULTIPLY', st, 0.55), col, light)
    c = g.mix(g.math('MULTIPLY', g.math('SUBTRACT', 1.0, up, clamp=True), 0.25), c, '#000000')
    c = g.mix(g.math('MULTIPLY', g.math('MULTIPLY', g.math('SUBTRACT', up, 0.55, clamp=True), 2.2), 0.35), c, light)
    c = g.mix(g.math('MULTIPLY', clump, 0.25), c, '#000000')
    g.color(c)
    g.rough(0.62)
    g.bump(g.math('ADD', st, g.math('MULTIPLY', clump, 0.5)), 0.3, 0.0015)
    return g.m
