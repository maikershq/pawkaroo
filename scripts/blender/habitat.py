"""The habitats that are not the quarry, one composition per biome.

Each one answers the same question the quarry does — where the stones go, how
high the water sits, where the familiar stands — and the bake loop around it is
shared (look_scene.py). A biome that is not here yet falls back to the quarry in
the app, so a missing composition is a missing picture, never a broken screen.

    blender -b -P scripts/blender/habitat.py -- --biome sea --out DIR
        [--size 1024] [--samples 64] [--habitat JSON]

The layout follows apps/web/habitat/world-water.js: three.js (x, y, z) is
Blender (x, -z, y).
"""

import math
import os
import random
import sys

from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import look_geometry as geo  # noqa: E402
import look_materials as mats  # noqa: E402
import look_scene  # noqa: E402
from habitat_built import BUILT  # noqa: E402
from look_place import BOTTOM, FLOOR, block, water_surface  # noqa: E402

# The garden's pond, in Blender x/y: water inside, one rim's width of stone round
# it. Kept as constants because the water, the rim and the planting all read them.
POND_X0, POND_X1, POND_Y0, POND_Y1, POND_RIM = -1.72, -0.50, -1.24, 0.64, 0.06


def sea(habitat, rng):
    """The lagoon an onchain token lives in: a reef ring round open water."""
    lush = float(habitat['lushness'])
    water = -0.06 - 0.1 * (1 - float(habitat['water']))
    # Sun-bleached limestone with a green cast, warm peach sand, and a cool slate
    # only where the stones are under the water. The first palette was lavender
    # and white, which is a colour no beach is, and it read as moulded packaging
    # beside a warm amber familiar: three cold greys fighting the one warm thing
    # on the plate. Sand and reef stay two different stones now, not two shades
    # of the same cream.
    rock = mats.stone('sea-rock', (0.93, 0.9, 0.79), (0.78, 0.73, 0.6), water, moss=min(1.0, lush * 0.8))
    sand = mats.stone('sand', (1.0, 0.95, 0.83), (0.96, 0.85, 0.66), water, moss=0.0)
    wet = mats.stone('wet-rock', (0.64, 0.73, 0.7), (0.47, 0.58, 0.56), water, moss=0.0)

    # The base: one moulded course of deep water under the sand, with the same
    # pillow edge as the garden's plinth. A diorama in a row of three is read by
    # its foot first, and a hard lavender box was the thing that looked cheap.
    deep = mats.stone('sea-deep', (0.32, 0.54, 0.54), (0.2, 0.4, 0.42), water, moss=0.0)
    geo.box('skirt', (-1.98, -1.98, BOTTOM), (1.98, 1.98, BOTTOM + 0.34), deep, rng=rng, jitter=0, bevel=0.11)
    # The bed under the lagoon, in two courses so the diorama's skin has joints
    # rather than one glassy slab, then the lagoon itself.
    xs = (-2.0, -0.55, 0.5, 1.4, 2.0)
    ys = (-2.0, -0.4, 1.2, 2.0)
    for index, (z0, z1) in enumerate(((BOTTOM + 0.32, -1.02), (-1.02, -0.5))):
        for column, (x0, x1) in enumerate(zip(xs, xs[1:])):
            for row, (y0, y1) in enumerate(zip(ys, ys[1:])):
                block(f'bed.{index}.{column}.{row}', (x0, y0, z0), (x1, y1, z1), sand if z0 > -1.02 else wet, rng, jitter=0.006)
    water_surface(-1.72, 1.62, -1.72, 1.08, water)

    walls = []
    reef = [
        # back reef, wide enough to hold the familiar and the reeds
        ((-2.0, 1.08, -0.5), (2.0, 2.0, 0.34)),
        # right reef
        ((1.62, -2.0, -0.5), (2.0, 2.0, 0.26)),
        # the two near edges: low, broken, so the water never shows a side
        ((-2.0, -2.0, -0.5), (-1.72, -1.05, 0.08)),
        ((-1.72, -2.0, -0.5), (0.35, -1.72, 0.06)),
        ((1.0, -2.0, -0.5), (1.62, -1.72, 0.1)),
        ((-2.0, -1.72, -0.5), (-1.6, 0.2, 0.1)),
        ((-2.0, 0.9, -0.5), (-1.72, 1.08, 0.12)),
    ]
    for index, (lo, hi) in enumerate(reef):
        block(f'reef.{index}', lo, hi, sand if index == 1 and hi[2] < 0.3 else rock, rng, jitter=0.008)
        walls.append((lo, hi))
    # The shallows: stones half under the water, and a few boulders above it.
    for index in range(30):
        x, y = rng.uniform(-1.6, 1.5), rng.uniform(-1.6, 1.0)
        geo.pebble(f'stone.{index}', (x, y, FLOOR - 0.42), rng.uniform(0.05, 0.13), 0.6, wet, rng)
    for index, (x, y, size) in enumerate(((0.5, -1.2, 0.24), (-0.8, -0.5, 0.18), (1.1, -0.7, 0.15), (-0.2, 0.55, 0.2))):
        geo.pebble(f'boulder.{index}', (x, y, water - size * 0.5), size, 0.7, rock, rng)

    # Reeds along the back reef: rounded tufts on short stalks. A pencil-thin
    # stalk under a tiny crown reads as a cocktail stick on a phone, so the stems
    # are thicker than a reed and the tufts are as wide as the familiar's eye.
    # Coral in the corners of the reef and shells on the near sand: the dressing
    # that says "lagoon" rather than "swimming pool". Peaches and corals only, so
    # the water stays the brightest thing on the plate.
    coral = mats.stone('coral', (1.0, 0.78, 0.8), (0.96, 0.6, 0.64), water, moss=0.0)
    coral2 = mats.stone('coral-2', (1.0, 0.88, 0.74), (0.98, 0.74, 0.52), water, moss=0.0)
    # Each clump sits on the reef top it belongs to (0.34 on the back reef, 0.26 on
    # the right one): coral that hovers over lower rock reads as floating sweets.
    for index, (cx, cy, top, count) in enumerate(((-1.3, 1.5, 0.34, 8), (0.6, 1.55, 0.34, 7), (1.78, 0.62, 0.26, 6))):
        for k in range(count):
            geo.pebble(f'coral.{index}.{k}', (cx + rng.uniform(-0.16, 0.16), cy + rng.uniform(-0.14, 0.14), top + rng.uniform(0.01, 0.07)),
                       rng.uniform(0.03, 0.055), 1.15, coral if k % 2 else coral2, rng)
    shell = mats.stone('shell', (1.0, 0.97, 0.92), (0.93, 0.87, 0.8), water, moss=0.0)
    for index, (sx, sy) in enumerate(((-1.45, -1.35), (-0.2, -1.6), (0.8, -1.45), (1.2, -0.6), (-1.5, -0.55))):
        geo.pebble(f'shell.{index}', (sx, sy, 0.08), 0.05, 0.45, shell, rng)
    # Reeds grow in clumps, not in a row: three or four blades from one spot, each
    # a little shorter, and the feather is narrow and tall. The first pass was one
    # stem every 17 cm with a round tuft on top, which at card size read as a line
    # of identical conifers along the back of the plate.
    stems = geo.LeafBatch()
    for clump in range(9):
        cx, cy = rng.uniform(-1.92, 1.86), rng.uniform(1.15, 1.78)
        for blade in range(rng.randint(2, 4)):
            base = Vector((cx + rng.uniform(-0.11, 0.11), cy + rng.uniform(-0.1, 0.1), 0.34))
            height = rng.uniform(0.3, 0.66) * (0.6 + 0.5 * lush)
            lean = Vector((rng.uniform(-0.13, 0.13), rng.uniform(-0.08, 0.08), height))
            tip = base + lean
            name = f'reed.{clump}.{blade}'
            geo.branch(name, [base, base.lerp(tip, 0.6), tip], [0.024, 0.019, 0.011], mats.bark(f'stem.{clump}.{blade}'))
            geo.crown(stems, tip + Vector((0, 0, 0.05)), (0.075, 0.07, 0.19), 240, 0.07, rng)
    stems.build('reeds', mats.leaves('reed-leaf', (0.46, 0.72, 0.36), (0.74, 0.92, 0.54), 0.35))
    # A little growth on the reef itself.
    cover = geo.LeafBatch()
    for index in range(70):
        x, y = rng.uniform(-1.95, 1.95), rng.uniform(1.1, 1.95)
        geo.crown(cover, (x, y, 0.35), (0.07, 0.07, 0.05), 50, 0.04, rng)
    # Two small trees on the back reef: the sea needs height as much as the garden
    # does, and a plate with one flat back line reads as a box of water.
    for index, (tx, ty, size) in enumerate(((-0.35, 1.62, 0.9), (1.25, 1.35, 0.78))):
        foot = Vector((tx, ty, 0.34))
        top = foot + Vector((rng.uniform(-0.05, 0.05), rng.uniform(-0.04, 0.04), 0.42 * size))
        geo.branch(f'sea-trunk.{index}', [foot, top], [0.045, 0.03], mats.bark(f'sea-bark.{index}'))
        geo.crown(cover, top + Vector((0, 0, 0.16 * size)), (0.22 * size, 0.2 * size, 0.16 * size), int(900 * (0.6 + 0.4 * lush)), 0.055, rng)
    cover.build('cover', mats.leaves('reef-moss', (0.3, 0.58, 0.32), (0.55, 0.8, 0.46), 0.25))
    return look_scene.Scene(walls=walls, water=water, deck=0.34, perch=(1.15, 1.5), name='sea')


def garden(habitat, rng):
    """The walled garden a stablecoin lives in: beds, a sunken basin, a hedge."""
    lush = float(habitat['lushness'])
    # The garden sits in the same band as the quarry's deck, so the two read as
    # one set of dioramas rather than a block and a plate.
    ground = -0.12
    kerb_top = ground + 0.12
    # The pond is a shallow basin, not a tank: a thin slab of water under a glass
    # lid, its surface one rim's height below the stone. Deep water seen from
    # above goes grey at card size, shallow candy water stays mint.
    water = ground + 0.24 - 0.03 * float(habitat['water'])
    rim_top = water + 0.05
    # A garden in a picture book, not a yard: moss instead of bare soil, cream
    # instead of brown, and a plinth moulded like a toy brick (two courses, wide
    # rounded edges) because one flat slab is what read as cheap at card size.
    earth = mats.stone('soil', (0.62, 0.76, 0.5), (0.46, 0.6, 0.4), water, moss=0.35)
    kerb = mats.stone('kerb', (0.98, 0.97, 0.92), (0.89, 0.93, 0.85), water, moss=min(1.0, lush * 0.5))
    rim = mats.stone('basin', (0.92, 0.97, 0.94), (0.8, 0.89, 0.85), water, moss=0.0)
    gravel = mats.stone('gravel', (1.0, 0.96, 0.88), (0.94, 0.87, 0.76), water, moss=0.0)
    plinth = mats.stone('plinth', (1.0, 0.97, 0.9), (0.94, 0.9, 0.8), water, moss=0.0)
    skirt = mats.stone('skirt', (0.8, 0.92, 0.83), (0.65, 0.8, 0.69), water, moss=0.0)

    # The plinth is stone, not soil: a garden floating on a dark brown slab reads
    # as a chocolate box, and it is most of what the card shows.
    base = (-2.0, -2.0, BOTTOM)
    waist = ground - 0.26
    geo.box('skirt', base, (2.0, 2.0, waist), skirt, rng=rng, jitter=0, bevel=0.1)
    geo.box('floor', (-1.97, -1.97, waist - 0.02), (1.97, 1.97, ground), plinth, rng=rng, jitter=0, bevel=0.15)
    walls = [((-2.0, -2.0, BOTTOM), (2.0, 2.0, ground))]
    # Two soil beds either side of a stone path, each held by a low kerb.
    for index, (x0, x1, y0, y1) in enumerate(((-1.9, -0.4, -1.9, 1.9), (0.5, 1.9, -1.9, 0.15))):
        block(f'bed.{index}', (x0, y0, ground), (x1, y1, ground + 0.1), earth, rng, jitter=0)
        for edge, (ex0, ey0, ex1, ey1) in enumerate(((x0 - 0.07, y0 - 0.07, x0 + 0.05, y1 + 0.07), (x1 - 0.05, y0 - 0.07, x1 + 0.07, y1 + 0.07),
                                                     (x0, y1 - 0.05, x1, y1 + 0.07), (x0, y0 - 0.07, x1, y0 + 0.05))):
            lo, hi = (ex0, ey0, ground), (ex1, ey1, kerb_top)
            block(f'kerb.{index}.{edge}', lo, hi, kerb, rng, jitter=0.005)
            walls.append((lo, hi))
    # The pond, sunk into the left bed: rim above the water, water above the soil.
    # It fills most of the bed on purpose. A familiar with fins lives in the water
    # (pet-species.js mediumOf), so this is not decoration: it has to be wide
    # enough to swim in, and deep enough not to read as a grey tray.
    pond = (POND_X0, POND_X1, POND_Y0, POND_Y1)
    edge = POND_RIM
    basin = mats.pond('basin')
    water_surface(*pond, water, basin, floor=water - 0.2)
    # The edge is a ring of rounded stones, not four walls: a basin with straight
    # white sides reads as a bathtub set in a lawn, and this is the one place the
    # eye goes first (the water is the brightest thing on the plate).
    ring = []
    steps = 13
    for step in range(steps + 1):
        t = step / steps
        ring.append((POND_X0 - edge + t * (POND_X1 - POND_X0 + 2 * edge), POND_Y0 - edge))
        ring.append((POND_X0 - edge + t * (POND_X1 - POND_X0 + 2 * edge), POND_Y1 + edge))
    for step in range(1, steps):
        t = step / steps
        ring.append((POND_X0 - edge, POND_Y0 - edge + t * (POND_Y1 - POND_Y0 + 2 * edge)))
        ring.append((POND_X1 + edge, POND_Y0 - edge + t * (POND_Y1 - POND_Y0 + 2 * edge)))
    for index, (px, py) in enumerate(ring):
        geo.pebble(f'rim.{index}', (px, py, water + 0.02), 0.072, 0.6, rim, rng)
    # Stepping stones down the path.
    for index in range(9):
        geo.pebble(f'step.{index}', (0.05 + rng.uniform(-0.04, 0.04), -1.8 + index * 0.42, ground - 0.01), 0.2, 0.14, gravel, rng)
    # A clipped hedge along the back, low enough not to hide the beds.
    hedge = geo.LeafBatch()
    for index in range(26):
        x = -1.87 + index * 0.148
        width = 0.15 + 0.035 * math.sin(index * 1.7) + 0.012 * math.cos(index * 0.6)
        geo.crown(hedge, (x, 1.95, ground + 0.1 + width * 0.95), (width, width * 0.9, width * 1.25), int(620 * (0.5 + lush)), 0.048, rng)
    hedge.build('hedge', mats.leaves('hedge', (0.36, 0.68, 0.4), (0.62, 0.88, 0.54), 0.2))
    # A little tree at the back: the one thing that gives the garden height, and
    # what the eye lands on first when the plates are a row of cards. Its crown
    # sits clear of the hedge, so the trunk reads against the sky, not the box.
    wood = mats.bark('bark')
    root = Vector((-1.62, 1.5, ground + 0.1))
    geo.branch('trunk', [root, root + Vector((0.05, 0.02, 0.4)), root + Vector((0.1, -0.02, 0.78))], [0.05, 0.038, 0.024], wood)
    canopy = geo.LeafBatch()
    geo.crown(canopy, root + Vector((0.1, -0.02, 1.0)), (0.32, 0.3, 0.26), int(2600 * (0.55 + 0.45 * lush)), 0.062, rng)
    geo.crown(canopy, root + Vector((-0.07, 0.07, 0.84)), (0.2, 0.19, 0.16), int(900 * (0.55 + 0.45 * lush)), 0.058, rng)
    canopy.build('canopy', mats.leaves('garden-leaf', (0.96, 0.66, 0.78), (1.0, 0.85, 0.9), 0.34))
    # Flowers are domes, not leaf cards: a scatter of tiny cards reads as sand at
    # card size, while a round head in pink or butter reads as a flower from the
    # first glance. Each one sits on a small green tuft.
    petal = mats.stone('petal', (1.0, 0.78, 0.84), (0.95, 0.52, 0.64), water, moss=0.0)
    daisy = mats.stone('daisy', (1.0, 0.97, 0.8), (0.99, 0.85, 0.5), water, moss=0.0)
    tufts = geo.LeafBatch()
    for index in range(150):
        left = rng.random() > 0.4
        x = rng.uniform(-1.8, -0.55) if left else rng.uniform(0.6, 1.8)
        y = rng.uniform(-1.8, 1.8)
        if POND_X0 - POND_RIM - 0.04 < x < POND_X1 + POND_RIM + 0.04 and POND_Y0 - POND_RIM - 0.04 < y < POND_Y1 + POND_RIM + 0.04:
            continue
        if not left and y > 0.05:
            continue
        if left and -1.95 < x < -1.2 and 1.05 < y < 1.95:
            continue
        kind = daisy if rng.random() > 0.62 else petal
        size = rng.uniform(0.06, 0.1)
        geo.pebble(f'bloom.{index}', (x, y, ground + 0.1 + size * 0.35), size, 0.55, kind, rng)
        for _ in range(3):
            geo.crown(tufts, (x + rng.uniform(-0.04, 0.04), y + rng.uniform(-0.04, 0.04), ground + 0.11), (0.03, 0.03, 0.02), 12, 0.038, rng)
    # Mushrooms along the beds: two pebbles each, a pale stalk and a pastel cap.
    stalk = mats.stone('stalk', (0.99, 0.98, 0.95), (0.93, 0.91, 0.86), water, moss=0.0)
    caps = (mats.stone('cap-pink', (1.0, 0.8, 0.86), (0.97, 0.62, 0.74), water, moss=0.0),
            mats.stone('cap-butter', (1.0, 0.95, 0.8), (0.98, 0.86, 0.6), water, moss=0.0))
    for index in range(9):
        mx = -1.75 + index * 0.44 + rng.uniform(-0.08, 0.08)
        my = -1.55 if index % 2 else 1.4 + rng.uniform(-0.1, 0.1)
        if POND_X0 - POND_RIM < mx < POND_X1 + POND_RIM and POND_Y0 - POND_RIM < my < POND_Y1 + POND_RIM:
            continue
        geo.pebble(f'mush.stalk.{index}', (mx, my, ground + 0.14), 0.028, 1.9, stalk, rng)
        geo.pebble(f'mush.cap.{index}', (mx, my, ground + 0.2), 0.056, 0.72, caps[index % 2], rng)
    # Grass across both beds: bare soil at card size reads as a brown rectangle.
    dry = ((POND_X0 - POND_RIM, POND_Y0 - POND_RIM), (POND_X1 + POND_RIM, POND_Y1 + POND_RIM))
    for index, rect in enumerate((((-1.88, -1.88), (-0.42, 1.88)), ((0.52, -1.88), (1.88, 0.13)))):
        geo.ground_cover(tufts, rect, ground + 0.09, int(1050 * (0.5 + 0.5 * lush)), 0.055, rng, threshold=-0.2, seed=index * 2.7, skip=dry)
    tufts.build('tufts', mats.leaves('tuft', (0.4, 0.74, 0.44), (0.68, 0.93, 0.56), 0.25))
    # Two pots at the mouth of the path: the corners the eye passes on its way in,
    # and the one part of the plate that was bare cream.
    pot_mat = mats.stone('pot', (0.98, 0.78, 0.68), (0.9, 0.62, 0.52), water, moss=0.0)
    pots = geo.LeafBatch()
    for index, (px, py) in enumerate(((-0.32, -1.62), (0.42, -1.62))):
        geo.pebble(f'pot.{index}', (px, py, ground + 0.17), 0.095, 0.95, pot_mat, rng)
        geo.crown(pots, (px, py, ground + 0.29), (0.12, 0.12, 0.1), int(320 * (0.5 + lush)), 0.04, rng)
    pots.build('pots', mats.leaves('pot-blossom', (0.94, 0.6, 0.74), (1.0, 0.82, 0.88), 0.3))
    shrubs = geo.LeafBatch()
    for index, (x, y, size) in enumerate(((1.35, -1.2, 0.3), (1.5, -0.4, 0.22), (0.85, -1.55, 0.2))):
        geo.crown(shrubs, (x, y, ground + 0.1 + size * 0.8), (size, size, size * 1.1), int(2200 * (0.5 + lush)), 0.055, rng)
    shrubs.build('shrubs', mats.leaves('shrub', (0.28, 0.58, 0.33), (0.52, 0.8, 0.46), 0.25))
    return look_scene.Scene(walls=walls, water=water, deck=ground, perch=(0.05, -1.15), name='garden')


# Grown places here; built places in habitat_built.py, because six compositions
# in one file is how a 291-line module becomes 500.
COMPOSITIONS = {'sea': sea, 'garden': garden, **BUILT}


def main():
    args, habitat = look_scene.options('habitat.py', add=lambda parser: parser.add_argument('--biome', required=True, choices=sorted(COMPOSITIONS)))
    habitat['biome'] = args.biome
    look_scene.bake(habitat, args, lambda built: COMPOSITIONS[args.biome](built, random.Random(built['seed'])))


main()
