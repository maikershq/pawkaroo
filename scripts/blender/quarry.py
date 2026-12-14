"""The quarry pool (the coins' habitat), built from a habitat description.

The habitat JSON has the shape deriveHabitat() returns in packages/core: seed
lays out every stone and leaf, water sets the pool level, age grows the tree,
lushness feeds the ivy, moss and ground cover. weather, wave and accent are not
baked here: they move continuously, so the live renderer draws them. The
familiar block (body, hue, feral, scale) is only used by the reference views
'scene' and 'pet'; the plate, depth and env outputs leave the familiar out so
a phone can draw it live on top.

    blender -b -P scripts/blender/quarry.py -- --out DIR [--size 1024]
        [--samples 64] [--views plate,depth,env,meta] [--habitat JSON]

The bake loop itself lives in look_scene.py; this file is the quarry's
composition — where its stones go, where the water sits and where the familiar
stands. Every other habitat is a composition of the same helpers
(scripts/blender/habitat.py).
The layout follows apps/web/habitat/world-water.js: three.js (x, y, z) is
Blender (x, -z, y).
"""

import math
import os
import random
import sys

import bpy
from mathutils import Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import look_familiar as familiar  # noqa: E402
import look_geometry as geo  # noqa: E402
import look_materials as mats  # noqa: E402
import look_scene  # noqa: E402

BOTTOM, FLOOR, DECK = -1.5, -1.3, 0.04
STEPS = [(0.825, 1.0, -0.12), (0.65, 0.825, -0.32), (0.475, 0.65, -0.52), (0.3, 0.475, -0.72)]
PERCH = (1.5, 0.32)


ARGS, HABITAT = look_scene.options('quarry.py')
rng = random.Random(HABITAT['seed'])
SHIFT = Vector(((HABITAT['seed'] % 97) * 0.37, (HABITAT['seed'] % 89) * 0.29, 0.37))
WATER = FLOOR + 0.25 + float(HABITAT['water']) * 0.9
GROWTH = 0.67 + 0.11 * int(HABITAT['age'])
LUSH = float(HABITAT['lushness'])


def skyline(x, y):
    """Planned wall height: stepped noise, lower toward the two front ends (as in the app)."""
    n = noise.noise(Vector((math.floor(x / 0.5) * 0.85, math.floor(y / 0.5) * 0.85, 0)) + SHIFT)
    return 1.1 + round(n * 0.9 / 0.15) * 0.15 - (0.45 if (x > 1.2 or y < -1.2) else 0.0)


def courses(z0, z1, low=0.3, high=0.52):
    out, z = [], z0
    while z < z1 - 1e-6:
        h = min(rng.uniform(low, high), z1 - z)
        if z1 - (z + h) < 0.12:
            h = z1 - z
        out.append((z, z + h))
        z += h
    return out


def lay(a0, a1, shortest=0.55, longest=1.25):
    cuts = [a0]
    while cuts[-1] < a1 - 1e-6:
        length = rng.uniform(shortest, longest)
        if a1 - (cuts[-1] + length) < shortest * 0.6:
            length = a1 - cuts[-1]
        cuts.append(min(a1, cuts[-1] + length))
    return list(zip(cuts, cuts[1:]))


def wall(long0, long1, thick0, thick1, along_y, top_to=2.0):
    planned = []
    for z0, z1 in courses(BOTTOM, top_to):
        for a0, a1 in lay(long0, long1):
            parts = [(thick0, thick1)]
            if rng.random() > 0.6:
                split = thick0 + (thick1 - thick0) * rng.uniform(0.4, 0.6)
                parts = [(thick0, split), (split, thick1)]
            for t0, t1 in parts:
                lo, hi = ((t0, a0, z0), (t1, a1, z1)) if along_y else ((a0, t0, z0), (a1, t1, z1))
                if (z0 + z1) / 2 < skyline((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2):
                    planned.append((lo, hi))
    return planned


def overlap(a, b):
    dx = min(a[1][0], b[1][0]) - max(a[0][0], b[0][0])
    dy = min(a[1][1], b[1][1]) - max(a[0][1], b[0][1])
    return max(0.0, dx) * max(0.0, dy)


def supported(planned):
    """Keep a block only if blocks below carry most of it: no floating stones."""
    kept = []
    for block in sorted(planned, key=lambda item: item[0][2]):
        lo, hi = block
        area = (hi[0] - lo[0]) * (hi[1] - lo[1])
        if lo[2] <= BOTTOM + 1e-6 or sum(overlap(block, other) for other in kept if abs(other[1][2] - lo[2]) < 1e-6) > 0.6 * area:
            kept.append(block)
    return kept


def top_of(blocks, x, y):
    tops = [hi[2] for lo, hi in blocks if lo[0] <= x <= hi[0] and lo[1] <= y <= hi[1]]
    return max(tops) if tops else BOTTOM


def slabs(x0, x1, y0, y1):
    return [((a0, b0, BOTTOM), (a1, b1, FLOOR)) for a0, a1 in lay(x0, x1, 0.5, 0.9) for b0, b1 in lay(y0, y1, 0.5, 0.9)]


def build_stone():
    pool = ((-0.95, -2.0), (2.0, 0.95), (1.03, -0.17))
    limestone = mats.stone('limestone', (0.96, 0.93, 0.84), (0.76, 0.69, 0.55), WATER, pool=pool, moss=LUSH)
    sandstone = mats.stone('ledge', (1.0, 0.9, 0.64), (0.92, 0.72, 0.42), WATER, warm=-0.01, pool=pool, moss=LUSH * 0.8)
    walls = supported(wall(-2.0, 2.0, -2.0, -0.9, True) + wall(-0.9, 2.0, 0.9, 2.0, False))
    for index, (lo, hi) in enumerate(walls):
        geo.box(f'wall.{index}', lo, hi, limestone, jitter=0.012, rng=rng)
    ledge = []
    for z0, z1 in courses(BOTTOM, DECK):
        for a0, a1 in lay(1.0, 2.0, 0.45, 0.65):
            ledge.append(((a0, -0.2, z0), (a1, 0.9, z1)))
    for x0, x1, top in STEPS:
        for z0, z1 in courses(BOTTOM, top):
            split = rng.uniform(0.2, 0.5)
            ledge += [((x0, -0.2, z0), (x1, split, z1)), ((x0, split, z0), (x1, 0.9, z1))]
    for index, (lo, hi) in enumerate(ledge):
        geo.box(f'ledge.{index}', lo, hi, sandstone if hi[2] > DECK - 0.01 else limestone)
    for index, (lo, hi) in enumerate(slabs(-0.9, 2.0, -2.0, -0.2) + slabs(-0.9, 0.3, -0.2, 0.9)):
        geo.box(f'floor.{index}', lo, hi, limestone)
    gravel = mats.stone('pebble', (0.93, 0.89, 0.79), (0.72, 0.66, 0.54), WATER, pool=pool, moss=0.0)
    for index in range(90):
        x, y = rng.uniform(-0.85, 1.95), rng.uniform(-1.95, 0.85)
        if x > 0.28 and y > -0.22:
            continue
        geo.pebble(f'pebble.{index}', (x, y, FLOOR - 0.01), rng.uniform(0.03, 0.1), 0.7, gravel, rng)
    geo.pebble('boulder', (0.2, -1.2, FLOOR - 0.02), 0.17, 0.75, gravel, rng)
    return walls


def build_water():
    import bmesh
    outline = [(-0.95, -2.0), (2.0, -2.0), (2.0, -0.17), (1.03, -0.17), (1.03, 0.95), (-0.95, 0.95)]
    mesh = bpy.data.meshes.new('water')
    bm = bmesh.new()
    base = bm.faces.new([bm.verts.new((x, y, FLOOR - 0.01)) for x, y in outline])
    lid = bmesh.ops.extrude_face_region(bm, geom=[base])
    for vert in [item for item in lid['geom'] if isinstance(item, bmesh.types.BMVert)]:
        vert.co.z = WATER
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mats.water('water'))
    geo.link(bpy.data.objects.new('water', mesh))


def foliage(name, dark, light, translucent=0.3):
    """Leaf colours dry toward olive and straw as the habitat loses lushness."""
    dry = max(0.0, 1.0 - LUSH) * 0.75
    blend = lambda colour, straw: tuple(c * (1 - dry) + s * dry for c, s in zip(colour, straw))  # noqa: E731
    return mats.leaves(name, blend(dark, (0.36, 0.28, 0.1)), blend(light, (0.64, 0.52, 0.19)), translucent)


def build_tree(walls):
    """A gnarled tree rooted in the back corner, leaning out over the pool; age grows it."""
    wood = mats.bark('bark')
    canopy = geo.LeafBatch()
    root = Vector((-1.45, 1.45, top_of(walls, -1.45, 1.45)))
    lean = Vector((0.75, -0.7, 0.0)) * GROWTH

    def along(t):
        wobble = Vector((0.08 * math.sin(t * 7.0), 0.06 * math.cos(t * 5.0), 0))
        return root + lean * (t ** 1.8) + Vector((0, 0, 1.6 * GROWTH * t)) + wobble * t

    radii = [r * (0.7 + 0.3 * GROWTH) for r in (0.12, 0.095, 0.08, 0.068, 0.055, 0.042, 0.03)]
    geo.branch('trunk', [along(t / 6) for t in range(7)], radii, wood)
    leaves = GROWTH ** 2 * (0.5 + 0.5 * LUSH)
    for index, angle in enumerate((0.2, 3.4, 1.3, 4.6, 5.6, 2.4, 0.9, 5.1)[:4 + int(HABITAT['age'])]):
        start = along(0.42 + index * 0.07)
        heading = Vector((math.cos(angle), math.sin(angle), rng.uniform(0.15, 0.6))).normalized()
        length = rng.uniform(0.55, 0.95) * GROWTH
        middle = start + heading * (length * 0.5) + Vector((0, 0, 0.1))
        tip = start + heading * length + Vector((0, 0, rng.uniform(0.0, 0.15)))
        geo.branch(f'bough.{index}', [start, middle, tip], [0.045, 0.028, 0.012], wood)
        for spot, scale, count in ((tip, 1.0, 2600), (middle + Vector((0, 0, 0.14)), 0.7, 1200)):
            reach = tuple(r * scale * GROWTH * rng.uniform(0.8, 1.25) for r in (0.42, 0.42, 0.28))
            geo.crown(canopy, spot + Vector((rng.uniform(-0.08, 0.08), rng.uniform(-0.08, 0.08), 0.05)), reach, int(count * leaves), 0.07, rng)
    geo.crown(canopy, along(1.0) + Vector((0, 0, 0.22)), tuple(r * GROWTH for r in (0.6, 0.6, 0.36)), int(4200 * leaves), 0.072, rng)
    for index, angle in enumerate((2.0, 3.9, 0.4)):
        reach = Vector((math.cos(angle), math.sin(angle), 0))
        geo.branch(f'root.{index}', [root + Vector((0, 0, 0.12)), root + reach * 0.25 + Vector((0, 0, 0.02)), root + reach * 0.45 + Vector((0, 0, -0.06))], [0.06, 0.035, 0.015], wood)
    fallen = geo.LeafBatch()
    for _ in range(int(70 * (1.6 - LUSH))):
        x, y = rng.uniform(-0.85, 1.0), rng.uniform(-1.9, 0.85)
        if (x > 0.28 and y > -0.22) or rng.random() > 0.35 + 0.4 * (0.5 - x / 4):
            continue
        fallen.add((x, y, WATER + 0.004), geo.frame((0, 0, 1), rng.uniform(0, math.tau), 0.15, rng), 0.06, rng, width=0.5)
    fallen.build('fallen', mats.leaves('fallen', (0.78, 0.58, 0.32), (0.95, 0.8, 0.52), 0.1))
    canopy.build('canopy', foliage('leaf', (0.33, 0.62, 0.34), (0.6, 0.85, 0.5)))


def build_growth(walls):
    ivy = geo.LeafBatch()
    top = lambda x, y: top_of(walls, x, y)  # noqa: E731
    strips = [
        ((-0.86, -1.15), (0, 1, 0), (1, 0, 0), 0.7, 1.1),
        ((-0.6, 0.86), (1, 0, 0), (0, -1, 0), 0.8, 1.2),
        ((-0.86, 0.1), (0, 1, 0), (1, 0, 0), 0.55, 0.8),
        ((2.0, 1.0), (0, 1, 0), (1, 0, 0), 0.8, 0.9),
        ((-1.9, -2.0), (1, 0, 0), (0, -1, 0), 0.7, 0.9),
    ]
    for index, (start, along, normal, width, hang) in enumerate(strips[:1 + round(4 * LUSH)]):
        geo.curtain(ivy, start, along, normal, width, hang * (0.5 + 0.6 * LUSH), int(2600 * LUSH / 0.8), 0.05, rng, top, seed=index * 3.1)
    ivy.build('ivy', foliage('ivy', (0.3, 0.6, 0.33), (0.56, 0.82, 0.47), 0.2))
    cover = geo.LeafBatch()
    for lo, hi in walls:
        if any(abs(other[0][2] - hi[2]) < 1e-6 and overlap((lo, hi), other) > 0 for other in walls):
            continue
        area = (hi[0] - lo[0]) * (hi[1] - lo[1])
        geo.ground_cover(cover, ((lo[0], lo[1]), (hi[0], hi[1])), hi[2] + 0.01, int(area * 2250 * LUSH), 0.036, rng, threshold=0.3 - 0.42 * LUSH, seed=lo[0])
    cover.build('cover', foliage('clover', (0.36, 0.66, 0.37), (0.63, 0.86, 0.52), 0.25))


def build(habitat):
    """Fill the empty scene with the quarry: stones, pool, tree, growth."""
    walls = build_stone()
    build_water()
    build_tree(walls)
    build_growth(walls)
    return look_scene.Scene(walls=walls, water=WATER, deck=DECK, perch=PERCH, name='quarry')


look_scene.bake(HABITAT, ARGS, build)
