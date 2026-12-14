"""The built places: the three habitats that are architecture rather than landscape.

habitat.py holds the grown places (a lagoon, a walled garden) and this holds the
three an asset class asks for once it is made of people's work rather than of
weather: a courtyard for a tokenized stock, a forge for a commodity, a shrine for
a real-world asset. They share the clay vocabulary of the other plates — matte
stone, pigment washes, a pencil line on the edges — and the same bake loop, so a
row of six plates reads as one set of toys.

    blender -b -P scripts/blender/habitat.py -- --biome courtyard --out DIR

Two rules learned the hard way on the grown places, applied here from the start:

- No wide empty slab. A terrace reads as CGI however well it is shaded, so every
  floor is laid as slabs with joints and carries something at the familiar's own
  scale: pots, tools, coals, tufts in the cracks.
- Every place has water, because the familiar's species decides whether it swims
  (pet-species.js mediumOf) and no class should be unable to host a swimmer. The
  courtyard has a fountain, the forge a quenching trough, the shrine a basin, and
  all three use the same mint so water is one material across the whole set.
"""

import math
import os
import sys

from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import look_geometry as geo  # noqa: E402
import look_materials as mats  # noqa: E402
import look_place  # noqa: E402
import look_scene  # noqa: E402
from look_place import BOTTOM, block, water_surface  # noqa: E402

# Every plate stands on the same band, so six cards in a row share a horizon.
GROUND = -0.12


def paved(xs, ys, bottom, top, material, rng, prefix='flag'):
    """A floor laid as slabs with joints, rather than one swept block."""
    for column, (x0, x1) in enumerate(zip(xs, xs[1:])):
        for row, (y0, y1) in enumerate(zip(ys, ys[1:])):
            block(f'{prefix}.{column}.{row}', (x0, y0, bottom), (x1, y1, top), material, rng, jitter=0.005)


def rim_frame(x0, x1, y0, y1, bottom, top, width, material, rng, prefix):
    """Four walls round a hole: a trough, a basin, any water you can stand beside."""
    for name, lo, hi in (
        (f'{prefix}.n', (x0, y1, bottom), (x1, y1 + width, top)),
        (f'{prefix}.s', (x0, y0 - width, bottom), (x1, y0, top)),
        (f'{prefix}.w', (x0 - width, y0, bottom), (x0, y1, top)),
        (f'{prefix}.e', (x1, y0, bottom), (x1 + width, y1, top)),
    ):
        block(name, lo, hi, material, rng, jitter=0.003)


def stone_ring(count, cx, cy, reach, z, size, squash, material, rng, prefix):
    """A ring of rounded stones: a basin's edge, a fountain's lip, a door's frame."""
    for index in range(count):
        angle = index / count * math.tau
        geo.pebble(f'{prefix}.{index}', (cx + math.cos(angle) * reach, cy + math.sin(angle) * reach, z), size, squash, material, rng)


def tufts(batch, spots, ground, rng, lush, spread=0.07, every=2):
    """Moss in the joints: small enough to read as growth, not as another object."""
    for index, (x, y) in enumerate(spots[::every]):
        geo.crown(batch, (x + rng.uniform(-spread, spread), y + rng.uniform(-spread, spread), ground + 0.01),
                  (0.045, 0.045, 0.03), int(90 * (0.4 + lush)), 0.03, rng)


def courtyard(habitat, rng):
    """The courtyard a tokenized stock lives in: paving, an arcade, a fountain.

    A stock is a share of something built, so this place is architecture: a low
    parapet with a colonnade standing clear of it, a fountain at the centre, and a
    bench. The arcade stands in front of the wall rather than behind it — the
    first pass put the piers behind the coping, where the wall hid them.
    """
    lush = float(habitat['lushness'])
    ground = GROUND
    paving = mats.stone('paving', (0.89, 0.85, 0.74), (0.76, 0.71, 0.6), 0.0, moss=0.0)
    wall = mats.stone('travertine', (0.96, 0.92, 0.83), (0.85, 0.8, 0.69), 0.0, moss=0.0)
    rose = mats.stone('terracotta', (0.94, 0.72, 0.6), (0.85, 0.57, 0.46), 0.0, moss=0.0)
    skirt = mats.stone('court-skirt', (0.9, 0.8, 0.73), (0.79, 0.66, 0.58), 0.0, moss=0.0)
    pale = mats.stone('basin-rim', (0.93, 0.9, 0.83), (0.82, 0.78, 0.7), 0.0, moss=0.0)
    water_top = ground + 0.1
    waist = ground - 0.3
    walls = [((-2.0, -2.0, BOTTOM), (2.0, 2.0, ground))]

    block('skirt', (-2.0, -2.0, BOTTOM), (2.0, 2.0, waist), skirt, rng, jitter=0)
    paved((-2.0, -1.0, 0.0, 1.0, 2.0), (-2.0, -1.0, 0.0, 1.0, 2.0), waist, ground, paving, rng)
    # A parapet on two sides, low enough to see over, with a rose coping.
    for index, (lo, hi) in enumerate((
        ((-2.0, 1.72, ground), (2.0, 2.0, ground + 0.42)),
        ((1.72, -2.0, ground), (2.0, 1.72, ground + 0.42)),
    )):
        block(f'parapet.{index}', lo, hi, wall, rng, jitter=0.006)
        block(f'coping.{index}', (lo[0] - 0.06, lo[1] - 0.06, hi[2]), (hi[0] + 0.06, hi[1] + 0.06, hi[2] + 0.1), rose, rng, jitter=0.004)
        walls.append((lo, hi))
    # The colonnade: five piers standing clear of the parapet, carrying a lintel.
    for index in range(5):
        x = -1.8 + index * 0.9
        block(f'pier.{index}', (x, 1.42, ground), (x + 0.2, 1.66, ground + 0.9), wall, rng, jitter=0.004)
        block(f'pier.base.{index}', (x - 0.04, 1.38, ground), (x + 0.24, 1.7, ground + 0.12), rose, rng, jitter=0.003)
    block('lintel', (-1.9, 1.36, ground + 0.9), (1.9, 1.7, ground + 1.04), rose, rng, jitter=0.004)

    # The fountain: a big lip, water inside it, a spout with a ball on top.
    fx, fy, reach = -0.5, -0.4, 0.58
    stone_ring(16, fx, fy, reach, water_top + 0.03, 0.085, 0.7, pale, rng, 'rim')
    water_surface(fx - reach + 0.09, fx + reach - 0.09, fy - reach + 0.09, fy + reach - 0.09, water_top, mats.pond('court-basin'), floor=ground - 0.14)
    block('spout', (fx - 0.07, fy - 0.07, water_top), (fx + 0.07, fy + 0.07, water_top + 0.3), pale, rng, jitter=0.002)
    geo.pebble('spout.ball', (fx, fy, water_top + 0.37), 0.095, 1.0, rose, rng)

    # A cypress at the back-left, the tall silhouette the garden's round tree
    # cannot give, and a smaller one on the right to answer it.
    canopy = geo.LeafBatch()
    for index, (cx, cy, height, width) in enumerate(((-1.55, 1.2, 1.15, 0.2), (1.3, 1.15, 0.85, 0.16))):
        foot = Vector((cx, cy, ground))
        geo.branch(f'cyp.trunk.{index}', [foot, foot + Vector((0, 0, height * 0.32))], [0.045, 0.032], mats.bark(f'cyp.bark.{index}'))
        geo.crown(canopy, foot + Vector((0, 0, height * 0.7)), (width, width, height * 0.52), int(1100 * (0.5 + lush)), 0.05, rng)
    canopy.build('cypress', mats.leaves('cypress', (0.24, 0.44, 0.3), (0.4, 0.62, 0.4), 0.2))

    # A bench on the left: two legs and a seat, the one piece of furniture.
    block('bench.seat', (-1.62, -1.5, ground + 0.2), (-0.95, -1.05, ground + 0.27), rose, rng, jitter=0.003)
    for index, bx in enumerate((-1.56, -1.06)):
        block(f'bench.leg.{index}', (bx, -1.44, ground), (bx + 0.08, -1.11, ground + 0.2), pale, rng, jitter=0.002)

    # Three pots on the coping of the right wall, and pots on the paving.
    planters = geo.LeafBatch()
    for index in range(3):
        py = -1.35 + index * 0.95
        geo.pebble(f'pot.wall.{index}', (1.86, py, ground + 0.55), 0.09, 0.95, rose, rng)
        geo.crown(planters, (1.86, py, ground + 0.67), (0.12, 0.12, 0.1), int(320 * (0.5 + lush)), 0.038, rng)
    for index, (px, py) in enumerate(((0.95, -1.6), (1.35, -1.25))):
        geo.pebble(f'pot.floor.{index}', (px, py, ground + 0.14), 0.085, 0.95, rose, rng)
        geo.crown(planters, (px, py, ground + 0.26), (0.11, 0.11, 0.09), int(260 * (0.5 + lush)), 0.036, rng)
    planters.build('planters', mats.leaves('court-plant', (0.36, 0.6, 0.38), (0.56, 0.78, 0.46), 0.25))

    moss = geo.LeafBatch()
    joints = [(x, y) for x in (-1.5, -0.5, 0.5, 1.5) for y in (-1.5, -0.5, 0.5, 1.5)]
    tufts(moss, joints, ground, rng, lush, every=1)
    moss.build('joint-moss', mats.leaves('court-moss', (0.34, 0.56, 0.34), (0.52, 0.72, 0.42), 0.2))
    return look_scene.Scene(walls=walls, water=water_top, deck=ground, perch=(0.75, -1.55), name='courtyard')


def forge(habitat, rng):
    """The forge yard a commodity lives in: a hearth, an anvil, stacked ingots.

    A commodity is dug and smelted, so this is the one working place in the set.
    It stays a toy: warm grey stone rather than black, one fire instead of a
    gloom, and the ingots are the brightest thing on the plate after the coals.
    """
    lush = float(habitat['lushness'])
    ground = GROUND
    soot = mats.stone('basalt', (0.63, 0.58, 0.55), (0.46, 0.42, 0.39), 0.0, moss=0.0)
    brick = mats.stone('firebrick', (0.87, 0.64, 0.5), (0.74, 0.46, 0.36), 0.0, moss=0.0)
    skirt = mats.stone('forge-skirt', (0.5, 0.43, 0.4), (0.36, 0.3, 0.28), 0.0, moss=0.0)
    gold = mats.stone('ingot', (0.99, 0.85, 0.46), (0.9, 0.66, 0.24), 0.0, moss=0.0)
    iron = mats.stone('iron', (0.56, 0.55, 0.57), (0.38, 0.37, 0.4), 0.0, moss=0.0)
    coals = mats.ember('coals', (0.5, 0.22, 0.14), (0.24, 0.12, 0.1), strength=2.6)
    cinder = mats.ember('cinder', (0.34, 0.26, 0.22), (0.2, 0.15, 0.13), strength=1.1)
    trough = mats.stone('trough', (0.7, 0.66, 0.62), (0.55, 0.51, 0.48), 0.0, moss=0.0)
    water_top = ground + 0.06
    waist = ground - 0.3
    walls = []

    block('skirt', (-2.0, -2.0, BOTTOM), (2.0, 2.0, waist), skirt, rng, jitter=0)
    paved((-2.0, -0.66, 0.66, 2.0), (-2.0, -0.66, 0.66, 2.0), waist, ground, soot, rng, prefix='yard')
    walls.append(((-2.0, -2.0, BOTTOM), (2.0, 2.0, ground)))
    # The hearth: a firebrick block, the coals in its mouth, a hood and a chimney.
    # The one fire on any plate, so it is also where the eye lands first.
    block('hearth', (-1.85, 1.1, ground), (-0.35, 1.95, ground + 0.62), brick, rng, jitter=0.006)
    block('hearth.mouth', (-1.55, 1.02, ground + 0.08), (-0.65, 1.16, ground + 0.42), coals, rng, jitter=0.002)
    block('hood', (-1.95, 1.05, ground + 0.62), (-0.25, 1.98, ground + 0.8), brick, rng, jitter=0.005)
    block('chimney', (-1.5, 1.4, ground + 0.8), (-0.7, 1.9, ground + 1.5), brick, rng, jitter=0.005)
    walls.append(((-1.85, 1.1, ground), (-0.35, 1.95, ground + 0.62)))
    # A lean-to on the right: two posts and a slab, so the chimney is not the only
    # height and the right half is not sky.
    for index, lx in enumerate((0.55, 1.75)):
        block(f'rack.post.{index}', (lx - 0.06, 1.5, ground), (lx + 0.06, 1.62, ground + 0.62), iron, rng, jitter=0.002)
    block('rack.roof', (0.42, 1.42, ground + 0.62), (1.88, 1.72, ground + 0.72), brick, rng, jitter=0.004)
    # Tools leaning on the rack: three thin bars, which is enough to read as work.
    for index in range(3):
        geo.branch(f'tool.{index}', [Vector((0.8 + index * 0.3, 1.42, ground)), Vector((0.86 + index * 0.3, 1.44, ground + 0.52))], [0.02, 0.016], iron)
    # An anvil in two blocks, bigger than the first pass, which read as a hole.
    block('anvil.base', (0.66, -0.48, ground), (1.02, -0.02, ground + 0.32), iron, rng, jitter=0.004)
    block('anvil.top', (0.5, -0.6, ground + 0.32), (1.28, 0.1, ground + 0.5), iron, rng, jitter=0.004)
    geo.pebble('anvil.horn', (1.34, -0.25, ground + 0.41), 0.1, 0.55, iron, rng)
    # Ingots in two stacks, the way they come out of the mould.
    for index, (ix, iy, level) in enumerate(((1.15, -1.15, 0), (1.39, -1.15, 0), (1.27, -1.15, 0), (1.21, -0.86, 0), (1.27, -1.08, 1),
                                             (1.62, -0.95, 0), (1.5, -0.75, 0))):
        block(f'ingot.{index}', (ix - 0.11, iy - 0.08, ground + level * 0.1), (ix + 0.11, iy + 0.08, ground + 0.1 + level * 0.1), gold, rng, jitter=0.003)
    # A heap of coal by the hearth: dark lumps with two still hot, so the pile has
    # a front edge instead of being one more grey mass.
    for index in range(7):
        hot = index >= 5
        geo.pebble(f'coal.{index}', (-0.2 + rng.uniform(-0.3, 0.3), 0.9 + rng.uniform(-0.18, 0.18), ground + 0.07), rng.uniform(0.07, 0.12), 0.8, cinder if hot else iron, rng)
    # The quenching trough: four walls round a hole of water, because a solid
    # block with a water top is a puddle on a box. Same mint as every other pool.
    rim_frame(-1.72, -0.5, -1.88, -1.06, ground, water_top + 0.1, 0.12, trough, rng, 'trough')
    water_surface(-1.72, -0.5, -1.88, -1.06, water_top, mats.pond('quench'), floor=ground - 0.12)
    # Two barrels and a crate fill the front-right corner.
    for index, (bx, by) in enumerate(((1.6, -1.6), (1.35, -1.72))):
        geo.pebble(f'barrel.{index}', (bx, by, ground + 0.16), 0.12, 1.05, trough, rng)
    block('crate', (0.35, -1.75, ground), (0.68, -1.42, ground + 0.28), mats.stone('crate', (0.78, 0.66, 0.5), (0.66, 0.52, 0.38), 0.0, moss=0.0), rng, jitter=0.003)
    moss = geo.LeafBatch()
    tufts(moss, [(x, y) for x in (-0.33, 0.33, 1.0, 1.7) for y in (-1.0, -0.33, 0.33, 1.0)], ground, rng, lush, every=2)
    moss.build('forge-moss', mats.leaves('forge-moss', (0.32, 0.42, 0.3), (0.46, 0.58, 0.38), 0.18))
    return look_scene.Scene(walls=walls, water=water_top, deck=ground, perch=(0.0, -1.1), name='forge')


def shrine(habitat, rng):
    """The shrine a real-world asset lives in: a step, a gate, a vault door.

    The class is value that exists somewhere physical, so the place keeps it: one
    broad step up to a gate, a round door of warm light set in the wall behind it,
    and lanterns on the way in. The first pass stacked three pale terraces and
    read as a wedding cake; one step and a paved top walk reads as a place.
    """
    lush = float(habitat['lushness'])
    ground = GROUND
    pale = mats.stone('shrine-stone', (0.9, 0.9, 0.86), (0.77, 0.77, 0.72), 0.0, moss=0.0)
    warm = mats.stone('shrine-trim', (0.99, 0.91, 0.78), (0.91, 0.79, 0.62), 0.0, moss=0.0)
    beam = mats.stone('beam', (0.44, 0.38, 0.35), (0.3, 0.26, 0.24), 0.0, moss=0.0)
    skirt = mats.stone('shrine-skirt', (0.76, 0.76, 0.74), (0.6, 0.6, 0.58), 0.0, moss=0.0)
    vault = mats.ember('vault', (0.72, 0.6, 0.34), (0.42, 0.34, 0.2), fire=(1.0, 0.86, 0.5), strength=1.5)
    lamp = mats.ember('lamp', (0.9, 0.86, 0.8), (0.6, 0.56, 0.5), fire=(1.0, 0.9, 0.62), strength=1.6)
    walls = [((-2.0, -2.0, BOTTOM), (2.0, 2.0, ground))]

    # One step, then a floor laid as slabs so the approach is walked on, not a
    # terrace.
    block('skirt', (-2.0, -2.0, BOTTOM), (2.0, 2.0, -0.72), skirt, rng, jitter=0)
    block('step', (-1.88, -1.88, -0.72), (1.88, 1.88, -0.44), pale, rng, jitter=0.004)
    paved((-1.6, -0.55, 0.5, 1.6), (-1.6, -0.55, 0.5, 1.6), -0.44, ground, pale, rng, prefix='walk')
    # The gate: two posts, a lintel, and a second wider lintel above it.
    for index, gx in enumerate((-0.92, 0.92)):
        block(f'post.{index}', (gx - 0.13, 1.09, ground), (gx + 0.13, 1.4, ground + 1.12), warm, rng, jitter=0.003)
        block(f'post.foot.{index}', (gx - 0.17, 1.05, ground), (gx + 0.17, 1.44, ground + 0.1), beam, rng, jitter=0.002)
    block('lintel.low', (-1.24, 1.05, ground + 0.98), (1.24, 1.44, ground + 1.1), warm, rng, jitter=0.003)
    block('lintel.high', (-1.4, 1.02, ground + 1.12), (1.4, 1.47, ground + 1.24), beam, rng, jitter=0.003)
    # The vault behind the gate: a wall with a frame of stones round the door.
    block('vault.wall', (-1.25, 1.45, ground), (1.25, 1.95, ground + 0.98), pale, rng, jitter=0.005)
    block('vault.head', (-1.35, 1.4, ground + 0.98), (1.35, 1.98, ground + 1.08), beam, rng, jitter=0.004)
    walls.append(((-1.25, 1.45, ground), (1.25, 1.95, ground + 0.98)))
    # The door: a square frame of dark stone with the round light set inside it,
    # proud of the wall by two centimetres. A ring of stones round it read as a
    # sunburst; a frame reads as something built to be opened.
    block('vault.frame', (-0.52, 1.36, ground + 0.14), (0.52, 1.46, ground + 0.86), beam, rng, jitter=0.003)
    block('vault.face', (-0.42, 1.33, ground + 0.22), (0.42, 1.45, ground + 0.78), warm, rng, jitter=0.002)
    geo.pebble('vault.door', (0.0, 1.32, ground + 0.5), 0.26, 0.3, vault, rng)
    # Lanterns: two tall ones flanking the gate, three small ones down the path.
    for index, lx in enumerate((-1.12, 1.12)):
        block(f'lamp.post.{index}', (lx - 0.055, 0.5, ground), (lx + 0.055, 0.62, ground + 0.5), beam, rng, jitter=0.002)
        block(f'lamp.head.{index}', (lx - 0.115, 0.44, ground + 0.5), (lx + 0.115, 0.68, ground + 0.72), lamp, rng, jitter=0.002)
    for index, (lx, ly) in enumerate(((-0.85, -0.35), (0.85, -0.35), (0.0, -1.35))):
        geo.pebble(f'votive.{index}', (lx, ly, ground + 0.07), 0.075, 0.75, lamp, rng)
    # The basin at the front-left, with the same mint as every other pool.
    stone_ring(18, -1.11, -1.26, 0.36, ground + 0.05, 0.06, 0.7, warm, rng, 'basin.rim')
    water_surface(-1.42, -0.8, -1.57, -0.95, ground + 0.03, mats.pond('purify'), floor=ground - 0.14)
    # Stepping stones from the front edge to the gate.
    for index in range(5):
        geo.pebble(f'step.in.{index}', (0.02 + rng.uniform(-0.05, 0.05), -1.55 + index * 0.4, ground + 0.01), 0.16, 0.12, warm, rng)
    block('bench.seat', (0.55, -1.62, ground + 0.2), (1.3, -1.2, ground + 0.27), warm, rng, jitter=0.003)
    for index, bx in enumerate((0.62, 1.2)):
        block(f'bench.leg.{index}', (bx, -1.55, ground), (bx + 0.08, -1.27, ground + 0.2), beam, rng, jitter=0.002)
    shrubs = geo.LeafBatch()
    for index, (sx, sy, size) in enumerate(((-1.3, 0.75, 0.22), (1.3, 0.75, 0.22), (-1.35, 0.1, 0.17), (1.35, 0.05, 0.19),
                                            (-1.5, -0.62, 0.15), (1.5, -0.75, 0.16))):
        geo.crown(shrubs, (sx, sy, ground + size * 0.8), (size, size, size * 1.1), int(2200 * (0.5 + lush)), 0.05, rng)
    tufts(shrubs, [(x, y) for x in (-1.3, -0.4, 0.4, 1.3) for y in (-1.2, -0.1)], ground, rng, lush, every=1)
    shrubs.build('shrubs', mats.leaves('shrine-shrub', (0.3, 0.56, 0.36), (0.5, 0.76, 0.48), 0.22))
    return look_scene.Scene(walls=walls, water=ground + 0.04, deck=ground, perch=(0.0, -0.15), name='shrine')


BUILT = {'courtyard': courtyard, 'forge': forge, 'shrine': shrine}
