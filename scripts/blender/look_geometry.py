"""Mesh builders for the habitat look tests: cut stone blocks, leaf cards,
branches and the familiar's body. Everything is plain mesh data made from
Python (no particle systems, no add-ons), so a render is a pure function of
the seed and runs the same in background mode on any machine."""

import math

import bmesh
import bpy
from mathutils import Quaternion, Vector, noise


def link(obj, collection=None):
    (collection or bpy.context.scene.collection).objects.link(obj)
    return obj


def box(name, lo, hi, material, gap=0.012, jitter=None, rng=None, bevel=None):
    """A cut block from lo to hi (minus a joint gap), bevelled, subdivided and
    lightly displaced so its edges chip like weathered limestone."""
    lo = Vector(lo) + Vector((gap, gap, gap))
    hi = Vector(hi) - Vector((gap, gap, gap))
    size = hi - lo
    verts = [(x, y, z) for x in (0, size.x) for y in (0, size.y) for z in (0, size.z)]
    faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(material)
    obj = link(bpy.data.objects.new(name, mesh))
    obj.location = lo
    if jitter and rng:
        obj.location += Vector((rng.uniform(-jitter, jitter), rng.uniform(-jitter, jitter), 0))
        obj.rotation_euler.z = rng.uniform(-0.012, 0.012)
    round_edge = obj.modifiers.new('round', 'BEVEL')
    # A toy block is pressed, not moulded: wide rounded edges, four segments so
    # the highlight rolls instead of banding, under half the block's smallest
    # side. A plinth asks for more (a pillow, not a brick), so the radius is a
    # parameter, and it wobbles per block so a course of stone does not repeat
    # one identical highlight along its whole length.
    radius = min(0.07 if bevel is None else bevel, min(size) * 0.45)
    round_edge.width = min(radius * (rng.uniform(0.85, 1.15) if rng else 1.0), min(size) * 0.45)
    round_edge.segments = 4
    round_edge.limit_method = 'ANGLE'
    subdivide = obj.modifiers.new('fine', 'SUBSURF')
    subdivide.subdivision_type = 'SIMPLE'
    subdivide.levels = subdivide.render_levels = 3
    displace = obj.modifiers.new('weather', 'DISPLACE')
    displace.texture = weather_texture()
    displace.texture_coords = 'GLOBAL'
    # A wobble at the silhouette, not a texture: at card size the edge of a block
    # is the only place a hand shows, and a perfectly straight one is the
    # strongest single cue that a machine made it.
    displace.strength = 0.018
    return obj


def weather_texture():
    texture = bpy.data.textures.get('weather')
    if texture is None:
        texture = bpy.data.textures.new('weather', 'CLOUDS')
        texture.noise_scale = 0.25
        texture.noise_depth = 2
    return texture


def frame(normal, spin, tilt, rng):
    """A rotation whose local Z is the given normal, turned by spin about it
    and tipped by up to tilt radians, so leaf cards are not all coplanar."""
    base = Vector(normal).normalized().to_track_quat('Z', 'Y')
    turn = Quaternion((0, 0, 1), spin)
    axis = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), 0))
    axis = axis.normalized() if axis.length > 1e-6 else Vector((1, 0, 0))
    tip = Quaternion(axis, rng.uniform(0, tilt))
    return base @ tip @ turn


def random_frame(rng):
    axis = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))).normalized()
    return Quaternion(axis, rng.uniform(0, math.tau))


class LeafBatch:
    """Accumulates leaf cards into one mesh with a per-leaf random attribute."""

    def __init__(self):
        self.verts, self.faces, self.seeds = [], [], []

    def add(self, centre, rotation, length, rng, width=0.42):
        w = length * width
        cup = length * 0.06
        local = [(0, -length * 0.5, 0), (-w * 0.5, -length * 0.08, cup), (0, length * 0.5, 0), (w * 0.5, -length * 0.08, cup), (0, -length * 0.02, cup * 1.6)]
        start = len(self.verts)
        centre = Vector(centre)
        self.verts.extend(tuple(centre + rotation @ Vector(point)) for point in local)
        mid = start + 4
        seed = rng.random()
        for a, b in ((0, 3), (3, 2), (2, 1), (1, 0)):
            self.faces.append((mid, start + a, start + b))
            self.seeds.append(seed)

    def build(self, name, material):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts, [], self.faces)
        attribute = mesh.attributes.new('leafrand', 'FLOAT', 'FACE')
        attribute.data.foreach_set('value', self.seeds)
        mesh.materials.append(material)
        return link(bpy.data.objects.new(name, mesh))


def crown(batch, centre, radii, count, size, rng):
    """Leaves filling an ellipsoid, denser toward its skin like a real canopy."""
    for _ in range(count):
        direction = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))).normalized()
        reach = rng.random() ** 0.3
        point = Vector(centre) + Vector((direction.x * radii[0], direction.y * radii[1], direction.z * radii[2])) * reach
        batch.add(point, random_frame(rng), size * rng.uniform(0.7, 1.3), rng)


def curtain(batch, start, along, normal, width, hang, count, size, rng, top, seed=0.0):
    """Ivy hanging from a wall top: strands of uneven length down the face.
    start is the (x, y) where the strip begins on the face; top(x, y) gives the
    wall's height there, so the ivy follows a stepped skyline."""
    along = Vector(along).normalized()
    out = Vector(normal).normalized()
    placed = 0
    tries = 0
    while placed < count and tries < count * 8:
        tries += 1
        s = rng.random()
        t = rng.random() ** 1.6
        reach = hang * (0.35 + 0.65 * (0.5 + 0.5 * noise.noise(Vector((s * 6.0 + seed, seed, 0.3)))))
        if t * hang > reach:
            continue
        foot = Vector((start[0], start[1], 0)) + along * (s * width)
        point = Vector((foot.x, foot.y, top(foot.x - out.x * 0.1, foot.y - out.y * 0.1) + 0.03 - t * hang)) + out * rng.uniform(0.01, 0.05)
        batch.add(point, frame(out, rng.uniform(0, math.tau), 0.7, rng), size * rng.uniform(0.7, 1.25), rng)
        placed += 1


def ground_cover(batch, rect, z, count, size, rng, threshold=0.05, seed=0.0, skip=None):
    """Low clover and moss tufts on a wall top, patchy rather than uniform.

    `skip` is a rectangle to leave bare: grass does not grow on the garden's pond.
    """
    (x0, y0), (x1, y1) = rect
    placed = 0
    tries = 0
    while placed < count and tries < count * 10:
        tries += 1
        x, y = rng.uniform(x0, x1), rng.uniform(y0, y1)
        if skip and skip[0][0] <= x <= skip[1][0] and skip[0][1] <= y <= skip[1][1]:
            continue
        if noise.noise(Vector((x * 2.2 + seed, y * 2.2, 0.7))) < threshold:
            continue
        batch.add((x, y, z + rng.uniform(0.0, 0.03)), frame((0, 0, 1), rng.uniform(0, math.tau), 1.0, rng), size * rng.uniform(0.6, 1.2), rng)
        placed += 1


def branch(name, points, radii, material):
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = 1.0
    curve.bevel_resolution = 4
    curve.use_fill_caps = True
    spline = curve.splines.new('NURBS')
    spline.points.add(len(points) - 1)
    for point, co, radius in zip(spline.points, points, radii):
        point.co = (*co, 1.0)
        point.radius = radius
    spline.use_endpoint_u = True
    spline.order_u = 3
    curve.materials.append(material)
    return link(bpy.data.objects.new(name, curve))


def pebble(name, centre, radius, squash, material, rng):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=radius)
    for vert in bm.verts:
        wobble = 1.0 + 0.18 * noise.noise(vert.co * (3.0 / radius) + Vector((rng.random() * 9, 0, 0)))
        vert.co = Vector((vert.co.x * wobble, vert.co.y * wobble * rng.uniform(0.8, 1.1), vert.co.z * wobble * squash))
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))
    mesh.materials.append(material)
    obj = link(bpy.data.objects.new(name, mesh))
    obj.location = centre
    obj.rotation_euler.z = rng.uniform(0, math.tau)
    return obj


def ellipsoid(name, centre, radius, squash, material, segments=96, lumps=0.0, seed=0.0):
    """A smooth body: a UV sphere squashed in Z, with optional low-frequency lumps."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=segments // 2, radius=radius)
    for vert in bm.verts:
        bulge = 1.0 + lumps * noise.noise(vert.co * (1.6 / radius) + Vector((seed, seed * 0.5, 0)))
        vert.co = Vector((vert.co.x * bulge, vert.co.y * bulge, vert.co.z * squash * bulge))
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))
    mesh.materials.append(material)
    obj = link(bpy.data.objects.new(name, mesh))
    obj.location = centre
    return obj
