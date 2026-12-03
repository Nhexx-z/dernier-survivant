"""Outils Blender (bpy) partagés par les scripts de génération des modèles du jeu."""
import math
import os
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix, Euler, Quaternion

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
TEX = os.path.join(ROOT, 'client', 'public', 'tex')
MODELS = os.path.join(ROOT, 'client', 'public', 'models')
os.makedirs(MODELS, exist_ok=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = 'METRIC'
    return sc


def link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def new_obj(name, me):
    return link(bpy.data.objects.new(name, me))


def bm_to_obj(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return new_obj(name, me)


# ---------------------------------------------------------------- primitives (bmesh)

def prim(kind, name='p', size=(1, 1, 1), loc=(0, 0, 0), rot=(0, 0, 0), seg=24, rings=16, depth=1.0, r1=None, r2=None, sub=2):
    bm = bmesh.new()
    if kind == 'sphere':
        bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    elif kind == 'ico':
        bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
    elif kind == 'cube':
        bmesh.ops.create_cube(bm, size=2.0)
    elif kind == 'cyl':
        bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r1 if r1 is not None else 1.0, radius2=r2 if r2 is not None else 1.0, depth=depth)
    elif kind == 'torus':
        bm.free()
        return torus(name, size[0], size[1], loc, rot, seg, rings)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Euler(rot).to_matrix(), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    return bm_to_obj(name, bm)


def torus(name, R, r, loc=(0, 0, 0), rot=(0, 0, 0), seg=32, rings=12):
    bm = bmesh.new()
    verts = []
    for i in range(seg):
        a = i / seg * 2 * math.pi
        for j in range(rings):
            b = j / rings * 2 * math.pi
            x = (R + r * math.cos(b)) * math.cos(a)
            y = (R + r * math.cos(b)) * math.sin(a)
            z = r * math.sin(b)
            verts.append(bm.verts.new((x, y, z)))
    for i in range(seg):
        for j in range(rings):
            a = verts[i * rings + j]; b = verts[((i + 1) % seg) * rings + j]
            c = verts[((i + 1) % seg) * rings + (j + 1) % rings]; d = verts[i * rings + (j + 1) % rings]
            bm.faces.new((a, b, c, d))
    bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Euler(rot).to_matrix(), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    return bm_to_obj(name, bm)


def capsule(name, a, b, ra, rb=None, seg=20, rings=8, sx=1.0, sy=1.0):
    """Capsule effilée entre les points a et b (rayons ra, rb), section elliptique (sx, sy)."""
    if rb is None:
        rb = ra
    a = Vector(a); b = Vector(b)
    axis = b - a
    L = axis.length
    bm = bmesh.new()
    rows = []
    # demi-sphère basse, cylindre, demi-sphère haute (profil continu)
    prof = []
    for j in range(rings + 1):
        t = j / rings * (math.pi / 2)
        prof.append((-math.cos(t) * ra, math.sin(t) * ra))
    for j in range(rings + 1):
        t = j / rings * (math.pi / 2)
        prof.append((L + math.sin(t) * rb, math.cos(t) * rb))
    for (h, r) in prof:
        ring = []
        for i in range(seg):
            ang = i / seg * 2 * math.pi
            ring.append(bm.verts.new((math.cos(ang) * r * sx, math.sin(ang) * r * sy, h)))
        rows.append(ring)
    for k in range(len(rows) - 1):
        for i in range(seg):
            v = [rows[k][i], rows[k][(i + 1) % seg], rows[k + 1][(i + 1) % seg], rows[k + 1][i]]
            try:
                bm.faces.new(v)
            except ValueError:
                pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    # orientation : Z local → axe a→b
    q = Vector((0, 0, 1)).rotation_difference(axis.normalized())
    bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=q.to_matrix(), verts=bm.verts)
    bmesh.ops.translate(bm, vec=a, verts=bm.verts)
    bm.normal_update()
    return bm_to_obj(name, bm)


def loft(name, sections, seg=24, cap=True):
    """Surface passant par des sections elliptiques : [(z, cx, cy, rx, ry), ...] le long de Z (ou points 3D)."""
    bm = bmesh.new()
    rows = []
    for s in sections:
        if len(s) == 5:
            z, cx, cy, rx, ry = s; tilt = 0.0
        else:
            z, cx, cy, rx, ry, tilt = s
        ring = []
        for i in range(seg):
            a = i / seg * 2 * math.pi
            x = cx + math.cos(a) * rx
            y = cy + math.sin(a) * ry
            ring.append(bm.verts.new((x, y, z + math.sin(a) * tilt)))
        rows.append(ring)
    for k in range(len(rows) - 1):
        for i in range(seg):
            bm.faces.new([rows[k][i], rows[k][(i + 1) % seg], rows[k + 1][(i + 1) % seg], rows[k + 1][i]])
    if cap:
        bm.faces.new(list(reversed(rows[0])))
        bm.faces.new(rows[-1])
    bm.normal_update()
    return bm_to_obj(name, bm)


# ---------------------------------------------------------------- modificateurs

def apply_mods(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev)
    old = obj.data
    obj.modifiers.clear()
    obj.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return obj


def join(objs, name):
    """Fusionne des objets (sans opérateur) : bmesh."""
    bm = bmesh.new()
    for o in objs:
        o.data.transform(o.matrix_world)
        bm.from_mesh(o.data)
    for o in objs:
        me = o.data
        bpy.data.objects.remove(o)
        if me.users == 0:
            bpy.data.meshes.remove(me)
    return bm_to_obj(name, bm)


def union_remesh(objs, name, voxel=0.006, smooth=0.0, smooth_iter=0, decimate=None, adapt=0.0):
    """Union de volumes par remaillage voxel (surface unique et étanche), lissage puis réduction."""
    o = join(objs, name)
    m = o.modifiers.new('rm', 'REMESH')
    m.mode = 'VOXEL'; m.voxel_size = voxel; m.adaptivity = adapt; m.use_smooth_shade = True
    if smooth_iter:
        s = o.modifiers.new('sm', 'SMOOTH'); s.factor = smooth; s.iterations = smooth_iter
    if decimate:
        d = o.modifiers.new('dc', 'DECIMATE'); d.ratio = decimate
    apply_mods(o)
    shade_smooth(o)
    return o


def decimate_to(o, tris):
    n = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if n > tris:
        d = o.modifiers.new('dc', 'DECIMATE'); d.ratio = tris / n
        apply_mods(o)
    shade_smooth(o)
    return o


def subdivide(o, levels=1):
    m = o.modifiers.new('sub', 'SUBSURF'); m.levels = levels; m.render_levels = levels
    apply_mods(o)
    shade_smooth(o)
    return o


def shade_smooth(o):
    for p in o.data.polygons:
        p.use_smooth = True


def displace_noise(o, strength=0.003, scale=0.05, seed=0, kind='CLOUDS'):
    t = bpy.data.textures.new('dn%d' % seed, type=kind)
    if kind == 'CLOUDS':
        t.noise_scale = scale
    elif kind == 'VORONOI':
        t.noise_scale = scale
    m = o.modifiers.new('ds', 'DISPLACE'); m.texture = t; m.strength = strength; m.mid_level = 0.5
    apply_mods(o)
    return o


def delete_verts(o, pred):
    bm = bmesh.new(); bm.from_mesh(o.data)
    kill = [v for v in bm.verts if pred(v.co)]
    bmesh.ops.delete(bm, geom=kill, context='VERTS')
    bm.to_mesh(o.data); bm.free()
    return o


def deform(o, fn):
    """Applique fn(Vector) -> Vector à chaque sommet."""
    me = o.data
    for v in me.vertices:
        v.co = fn(v.co.copy())
    me.update()
    return o


# ---------------------------------------------------------------- matériaux

def mat_principled(name, color=(0.8, 0.8, 0.8), rough=0.7, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    return m


def set_mat(o, m):
    o.data.materials.clear()
    o.data.materials.append(m)
    return o


def srgb(h):
    """'#rrggbb' -> couleur linéaire (Blender travaille en linéaire)."""
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


# ---------------------------------------------------------------- rendu d'aperçu (Cycles)

def preview(path, target=(0, 0, 0.9), dist=3.2, el=10, az=-25, res=(640, 800), samples=24, lens=50, world=(0.35, 0.38, 0.42)):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = False
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.film_transparent = False
    if not sc.world:
        sc.world = bpy.data.worlds.new('w')
    sc.world.use_nodes = True
    sc.world.node_tree.nodes['Background'].inputs['Color'].default_value = (*world, 1)
    sc.world.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0
    cam = bpy.data.objects.get('__cam')
    if not cam:
        cam = new_obj('__cam', bpy.data.cameras.new('__cam'))
        sun = new_obj('__sun', bpy.data.lights.new('__sun', 'SUN'))
        sun.data.energy = 3.5
        sun.rotation_euler = Euler((math.radians(50), 0, math.radians(-35)))
    cam.data.lens = lens
    t = Vector(target)
    e = math.radians(el); a = math.radians(az)
    cam.location = t + Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * dist
    cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = cam
    sc.render.filepath = path
    sc.render.image_settings.file_format = 'JPEG'
    bpy.ops.render.render(write_still=True)


def export_glb(path, objs=None, anim=True, draco=False, vertex_color=None):
    bpy.ops.object.select_all(action='DESELECT')
    if objs:
        for o in objs:
            o.select_set(True)
    kw = dict(filepath=path, export_format='GLB', use_selection=bool(objs), export_apply=False,
              export_animations=anim, export_skins=True, export_yup=True, export_texcoords=True, export_normals=True,
              export_materials='EXPORT', export_image_format='WEBP', export_cameras=False, export_lights=False)
    if vertex_color:
        kw['export_vertex_color'] = vertex_color
        kw['export_all_vertex_colors'] = True
    try:
        bpy.ops.export_scene.gltf(**kw)
    except TypeError:
        kw.pop('export_image_format')
        bpy.ops.export_scene.gltf(**kw)


def sweep(name, pts, w, t, normal_hint=(0, 0, 1), samples=6):
    """Bande plate (sangle) qui suit une polyligne lissée : largeur w, épaisseur t."""
    P = [Vector(p) for p in pts]
    # Catmull-Rom
    C = []
    for i in range(len(P) - 1):
        p0 = P[max(i - 1, 0)]; p1 = P[i]; p2 = P[i + 1]; p3 = P[min(i + 2, len(P) - 1)]
        for k in range(samples):
            u = k / samples
            u2, u3 = u * u, u * u * u
            C.append(0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3))
    C.append(P[-1])
    bm = bmesh.new()
    rings = []
    for i, c in enumerate(C):
        tg = (C[min(i + 1, len(C) - 1)] - C[max(i - 1, 0)]).normalized()
        nh = Vector(normal_hint) if callable(normal_hint) is False else Vector(normal_hint(c))
        side = tg.cross(nh)
        if side.length < 1e-4:
            side = tg.cross(Vector((1, 0, 0)))
        side.normalize()
        nrm = side.cross(tg).normalized()
        ring = [bm.verts.new(c + side * sx * w / 2 + nrm * nz * t / 2) for (sx, nz) in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        rings.append(ring)
    for a, b in zip(rings[:-1], rings[1:]):
        for k in range(4):
            bm.faces.new((a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bm.normal_update()
    return bm_to_obj(name, bm)
