"""Fusion des pièces, dépliage UV et cuisson Cycles (couleur × occlusion, normales, rugosité) en un seul matériau."""
import math
import os
import bpy
import bmesh
import numpy as np
import blib as B


def join_with_mats(objs, name):
    mats = []
    for o in objs:
        for m in o.data.materials:
            if m not in mats:
                mats.append(m)
    groups = []
    for o in objs:
        for vg in o.vertex_groups:
            if vg.name not in groups:
                groups.append(vg.name)
    bm = bmesh.new()
    dl = bm.verts.layers.deform.verify()
    bad = set()
    for o in objs:
        me = o.data
        remap = [mats.index(m) for m in me.materials] or [0]
        for poly in me.polygons:
            poly.material_index = remap[min(poly.material_index, len(remap) - 1)]
        me.transform(o.matrix_world)
        names = {vg.index: vg.name for vg in o.vertex_groups}
        n0 = len(bm.verts)
        bm.from_mesh(me)
        bm.verts.ensure_lookup_table()
        # bmesh.from_mesh fusionne les groupes par index : on les renomme proprement
        for i, v in enumerate(me.vertices):
            bv = bm.verts[n0 + i]
            d = bv[dl]
            for k in list(d.keys()):
                del d[k]
            for g in v.groups:
                if g.group not in names:
                    bad.add(o.name)
                    continue
                d[groups.index(names[g.group])] = g.weight
    if bad:
        print('groupes inconnus ignorés dans :', sorted(bad))
    for o in objs:
        me = o.data
        bpy.data.objects.remove(o)
        if me.users == 0:
            bpy.data.meshes.remove(me)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = B.new_obj(name, me)
    for g in groups:
        ob.vertex_groups.new(name=g)
    for m in mats:
        me.materials.append(m)
    return ob


def select_only(o):
    for x in bpy.context.scene.objects:
        x.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def unwrap(o, margin=0.004, boost=None):
    """Dépliage automatique ; boost = (fonction(face) -> facteur) pour donner plus de pixels au visage."""
    select_only(o)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=margin, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    if boost:
        me = o.data
        uv = me.uv_layers.active.data
        # agrandit les îlots concernés autour de leur centre
        bm = bmesh.new(); bm.from_mesh(me)
        lay = bm.loops.layers.uv.active
        bm.faces.ensure_lookup_table()
        islands = bmesh_islands(bm, lay)
        for isl in islands:
            k = max(boost(f) for f in isl)
            if k == 1:
                continue
            cs = [l[lay].uv for f in isl for l in f.loops]
            cx = sum(c.x for c in cs) / len(cs); cy = sum(c.y for c in cs) / len(cs)
            for f in isl:
                for l in f.loops:
                    u = l[lay].uv
                    l[lay].uv = ((u.x - cx) * k + cx, (u.y - cy) * k + cy)
        bm.to_mesh(me); bm.free()
    select_only(o)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    try:
        bpy.ops.uv.pack_islands(rotate=True, margin=margin)
    except Exception as e:
        print('pack_islands', e)
    bpy.ops.object.mode_set(mode='OBJECT')


def bmesh_islands(bm, lay):
    """Îlots UV (faces reliées par des sommets UV communs)."""
    seen = set(); out = []
    edge_faces = {}
    for f in bm.faces:
        for l in f.loops:
            key = (l.vert.index, round(l[lay].uv.x, 5), round(l[lay].uv.y, 5))
            edge_faces.setdefault(key, []).append(f)
    adj = {f.index: set() for f in bm.faces}
    for fl in edge_faces.values():
        for a in fl:
            for b in fl:
                if a is not b:
                    adj[a.index].add(b.index)
    for f in bm.faces:
        if f.index in seen:
            continue
        stack = [f.index]; isl = []
        seen.add(f.index)
        while stack:
            i = stack.pop(); isl.append(bm.faces[i])
            for j in adj[i]:
                if j not in seen:
                    seen.add(j); stack.append(j)
        out.append(isl)
    return out


def _bake(o, kind, img, samples=1, **kw):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = samples
    sc.render.bake.margin = 8
    sc.render.bake.use_clear = True
    for m in o.data.materials:
        nt = m.node_tree
        n = nt.nodes.get('__bake') or nt.nodes.new('ShaderNodeTexImage')
        n.name = '__bake'
        n.image = img
        nt.nodes.active = n
    select_only(o)
    bpy.ops.object.bake(type=kind, **kw)


def px(img):
    a = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(img.size[1], img.size[0], 4)


def _uv_mask(o, faces, size):
    """Masque (texels) des faces données dans l'atlas."""
    from PIL import Image, ImageDraw
    uv = o.data.uv_layers.active.data
    mask = Image.new('L', (size, size), 0)
    dr = ImageDraw.Draw(mask)
    for fi in faces:
        pl = o.data.polygons[fi]
        dr.polygon([(uv[li].uv[0] * size, uv[li].uv[1] * size) for li in pl.loop_indices], fill=255)
    return np.array(mask, np.float32) / 255.0


def _close_ao(o, A, faces, size, r=4):
    """Fermeture (max puis min) de l'occlusion sur les texels des faces données : efface les lignes sombres fines
    (croisement de deux surfaces) sans toucher aux ombres larges."""
    M = _uv_mask(o, faces, size)
    if not M.any():
        return A
    def filt(x, fn):
        out = x.copy()
        for dy in range(-r, r + 1):
            for dx in range(-r, r + 1):
                if dx * dx + dy * dy <= r * r:
                    out = fn(out, np.roll(np.roll(x, dy, 0), dx, 1))
        return out
    a = A[..., 0]
    cl = filt(filt(a, np.maximum), np.minimum)
    Md = filt(M, np.maximum)
    A = A.copy()
    A[..., 0] = a * (1 - Md) + np.maximum(a, cl) * Md
    print('occlusion corrigée : masque', int(M.sum()), 'texels, modifiés', int(((A[..., 0] - a) > 0.05).sum()))
    return A


def bake_all(o, name, size=1024, ao_samples=48, ao_strength=0.75, ao_fix_faces=None, ao_soft_faces=None, ao_soft=0.5):
    """Cuisson : renvoie le matériau final (un seul pour tout le personnage)."""
    imgs = {}
    def mk(n, color=True):
        im = bpy.data.images.new(name + '_' + n, size, size, alpha=False, float_buffer=not color)
        im.colorspace_settings.name = 'sRGB' if color else 'Non-Color'
        imgs[n] = im
        return im
    c = mk('c'); _bake(o, 'DIFFUSE', c, 1, pass_filter={'COLOR'})
    r = mk('r', False); _bake(o, 'ROUGHNESS', r, 1)
    nimg = mk('n', False); _bake(o, 'NORMAL', nimg, 1, normal_space='TANGENT')
    ao = mk('ao', False); _bake(o, 'AO', ao, ao_samples)
    # couleur × occlusion ; carte rugosité/métal (G/B) au format glTF
    C = px(c); A = px(ao); Rr = px(r)
    if ao_fix_faces:
        A = _close_ao(o, A, ao_fix_faces, size)
    k = ao_strength
    if ao_soft_faces:
        Ms = _uv_mask(o, ao_soft_faces, size)
        k = ao_strength * (1 - (1 - ao_soft) * Ms)
    occ = 1 - (1 - A[..., 0]) * k
    def img(n, data, cs):
        # l'espace colorimétrique doit être fixé AVANT d'écrire les pixels (sinon l'image générée est réinitialisée)
        im = bpy.data.images.new(name + '_' + n, size, size, alpha=False)
        im.colorspace_settings.name = cs
        im.pixels.foreach_set(np.ascontiguousarray(data, np.float32).ravel())
        im.update()
        im.pack()
        return im
    C2 = C.copy()
    C2[..., :3] *= occ[..., None]
    out = img('albedo', C2, 'sRGB')
    MR = np.ones_like(Rr)
    MR[..., 1] = Rr[..., 0]
    MR[..., 2] = 0.0
    mr = img('mr', MR, 'Non-Color')
    # matériau final
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    tc = nt.nodes.new('ShaderNodeTexImage'); tc.image = out
    nt.links.new(tc.outputs['Color'], bsdf.inputs['Base Color'])
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = nimg
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    tr = nt.nodes.new('ShaderNodeTexImage'); tr.image = mr
    sp = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(tr.outputs['Color'], sp.inputs['Color'])
    nt.links.new(sp.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sp.outputs['Blue'], bsdf.inputs['Metallic'])
    # le normal cuit en flottant : on le convertit en 8 bits pour l'export
    n8 = img('nrm', px(nimg), 'Non-Color')
    tn.image = n8
    o.data.materials.clear()
    o.data.materials.append(m)
    dbg = os.environ.get('BAKEDBG')
    if dbg:
        for im in (out, n8, mr, ao):
            im.filepath_raw = os.path.join(dbg, im.name + '.png'); im.file_format = 'PNG'; im.save()
    return m
