"""Bake the seedling camp with the registered collector map camera.

Run with Blender, ImageMagick, and cwebp on PATH:
    blender -b --python-exit-code 1 -P scripts/blender/empty_camp.py
    blender -b --python-exit-code 1 -P scripts/blender/empty_camp.py -- --preview /tmp/camp.png
"""

import argparse
import math
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import park_map as park


ASSETS = park.ROOT / 'apps/web/collector'
FLOOR = park.FLOOR
ANGLE = math.radians(22)
PALETTE = {
    'camp-canvas': ('f5ce99', 'ebba88', 'e28e72', 'bf6652'),
    'camp-binding': ('f9dfab', '966044', 'b67755'),
    'camp-linen': ('f8d9a1', 'e0aa63', 'cf6d55', '458481', '84935e'),
    'camp-earth': ('aaa064', 'b9a875', 'c5ad7f'),
    'camp-soil': ('785a42', '9c7951'),
    'camp-wood': ('997054', 'bd8558', 'd4a47b'),
    'camp-leaf': ('487644', '709444', '9db25c', '63995e'),
    'camp-pot': ('ae5840', 'd98056', 'e79969'),
    'camp-flame': ('f0763f', 'ffc55d', 'ffe193'),
}


def ground_projection(project):
    origin_x, origin_y = project(0, 0, 0)
    xx, xy = (a - b for a, b in zip(project(1, 0, 0), (origin_x, origin_y)))
    yx, yy = (a - b for a, b in zip(project(0, 1, 0), (origin_x, origin_y)))
    determinant = xx * yy - yx * xy

    def ground(u, v):
        u, v = u - origin_x, v - origin_y
        return (u * yy - v * yx) / determinant, (v * xx - u * xy) / determinant

    return ground


def leaf(key, a, direction, length, width, variant):
    root = Vector(a)
    direction = Vector(direction).normalized()
    side = direction.cross(Vector((0, 0, 1))).normalized()
    middle = root + direction * length * .53
    tip = root + direction * length
    vertices = [root, middle + side * width, tip, middle - side * width,
                middle + Vector((0, 0, width * .36))]
    park.mesh(key, vertices, [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], variant)


def tent(x, y):
    def at(local_x, local_y, z):
        ox, oy = park.rotate(local_x, local_y, ANGLE)
        return x + ox, y + oy, z

    def board(key, local_x, local_y, z, width, length, height, variant=None, bevel=.035):
        wx, wy, _ = at(local_x, local_y, z)
        park.box(key, wx, wy, z, width, length, height, ANGLE, variant, bevel)

    def panel(key, coords, faces, variant, bevel=0):
        park.mesh(key, [at(*point) for point in coords], faces, variant, bevel)

    def cable(key, a, b, radius, variant=None):
        park.rod(key, at(*a), at(*b), radius, sides=8, variant=variant)

    board('camp-wood', 0, 0, FLOOR, 8.86, 8.62, .29, 0, .11)
    for floor_board in range(10):
        board('camp-wood', (floor_board - 4.5) * .855, -.025, .32,
              .827, 8.39, .105, floor_board % 3, .035)
    for row in range(3):
        board('camp-wood', 0, -4.92 - row * .33, .05, 2.3 + .24 * row,
              .8, .36 - .10 * row, (2 - row) % 3, .07)

    def roof_height(width, depth):
        fraction = width / 4.7
        sway = .13 * ((depth / 4.6) ** 2 - 1)
        return 5.42 - 4.69 * fraction - .18 * math.sin(math.pi * fraction) + sway

    cuts = (-4.65, -3.74, -2.72, -1.60, -.59, .54, 1.53, 2.57, 3.62, 4.48)
    widths = (0, 1.51, 3.04, 4.76)
    for side in (-1, 1):
        for index, (front, back) in enumerate(zip(cuts, cuts[1:])):
            band = (0, 2, 1, 2, 0, 2, 0, 2, 1)[index]
            for inner, outer in zip(widths, widths[1:]):
                coords = [(side * span, depth, roof_height(span, depth))
                          for span, depth in ((inner, front), (outer, front),
                                              (outer, back), (inner, back))]
                panel('camp-canvas', coords, [(0, 1, 2, 3)], band)
            outer = widths[-1]
            cable('camp-binding', (side * outer, front, roof_height(outer, front)),
                  (side * outer, back, roof_height(outer, back)), .047, 2)
            if index:
                for inner, outer in zip(widths, widths[1:]):
                    cable('camp-canvas', (side * inner, front, roof_height(inner, front) + .022),
                          (side * outer, front, roof_height(outer, front) + .022), .031, 0)
        for inner, outer in zip(widths, widths[1:]):
            cable('camp-binding', (side * inner, cuts[0], roof_height(inner, cuts[0])),
                  (side * outer, cuts[0], roof_height(outer, cuts[0])), .074, 0)
        panel('camp-canvas', [(side * 4.46, depth, height) for depth, height in
                              ((-4.39, .38), (4.28, .38), (4.28, .90), (-4.39, .90))],
              [(0, 1, 2, 3)], 3)
    for front, back in zip(cuts, cuts[1:]):
        cable('camp-binding', (0, front, roof_height(0, front)),
              (0, back, roof_height(0, back)), .063, 0)

    face_y = -4.40
    panel('camp-canvas', [(-4.46, 4.24, .38), (4.46, 4.24, .38),
                          (4.46, 4.24, .92), (0, 4.24, 5.30), (-4.46, 4.24, .92)],
          [(0, 1, 2, 3, 4)], 1)
    for side in (-1, 1):
        panel('camp-canvas', [(side * span, face_y, height) for span, height in
                              ((1.24, .38), (4.46, .38), (4.46, .94),
                               (0, 5.30), (0, 3.15), (1.24, 2.27))],
              [(0, 1, 2, 3, 4, 5)], 0)
        panel('camp-canvas', [(side * span, face_y - .11 - puff, height) for span, height, puff in
                              ((0, 3.16, 0), (1.20, 2.19, .25), (1.70, .44, .12),
                               (2.43, .46, .05), (2.12, 1.75, .17))],
              [(0, 1, 4), (1, 2, 3, 4)], 1 if side < 0 else 2)
        cable('camp-binding', (0, face_y - .17, 3.16),
              (side * 1.21, face_y - .38, 2.16), .041, 0)
        cable('camp-binding', (side * 1.21, face_y - .38, 2.16),
              (side * 1.72, face_y - .25, .48), .044, 0)
        cable('camp-binding', (side * 1.31, face_y - .39, 1.39),
              (side * 2.21, face_y - .27, 1.44), .075, 1)
        for depth in (-3.13, 2.79):
            stake = (side * 6.42, depth - .49, .24)
            cable('camp-binding', (side * 4.12, depth, roof_height(4.12, depth)),
                  stake, .037, 1)
            cable('camp-wood', (side * 6.48, depth - .54, .02), stake, .071, 2)

    board('camp-linen', 0, -3.16, .43, 2.04, 2.0, .04, 2, .034)
    for offset in (-.68, -.52, .52, .68):
        board('camp-linen', 0, -3.16 + offset, .46, 1.94, .055, .028, 0, .008)
    board('camp-wood', -.77, -1.9, .45, .68, 1.5, .47, 1, .05)
    board('camp-linen', -.76, -1.78, .89, .64, .98, .15, 3, .09)
    board('camp-linen', -.76, -2.28, .91, .64, .34, .18, 0, .09)

    cable('camp-wood', (0, -2.2, 5.17), (0, -2.2, 7.00), .078, 2)
    panel('camp-linen', [(0, -2.2, 6.91), (1.26, -2.24, 6.80), (2.01, -2.30, 6.87),
                         (1.68, -2.30, 6.45), (1.93, -2.31, 6.17), (1.16, -2.18, 6.28),
                         (0, -2.2, 6.24)], [(0, 1, 5, 6), (1, 2, 3, 4, 5)], 2)

    for side in (-1, 1):
        lx, ly, _ = at(side * 2.61, -4.69, .67)
        park.frustum('dark', lx, ly, .68, .164, .164, .098, sides=8, bevel=.02)
        park.frustum('paper-light', lx, ly, .765, .117, .145, .26, sides=8, bevel=.018)
        park.frustum('dark', lx, ly, 1.013, .168, .053, .14, sides=8, bevel=.022)


def bunting(a, b):
    a, b = Vector((*a, 2.92)), Vector((*b, 3.48))
    for point in (a, b):
        x, y, z = point
        park.frustum('camp-wood', x, y, 0, .093, .074, z + .18, sides=8, variant=1)
        park.pebble('camp-linen', x, y, z + .18, .139, .139, .145, 0, detail=2)

    def on_cord(t):
        return a.lerp(b, t) - Vector((0, 0, .69 * math.sin(math.pi * t)))

    for step in range(18):
        park.rod('camp-binding', on_cord(step / 18), on_cord((step + 1) / 18), .035, variant=1)
    for index, color in enumerate((2, 0, 4, 1, 2, 3, 0, 2)):
        start = .046 + index * .118
        left, right = on_cord(start), on_cord(start + .075)
        tip = left.lerp(right, .59) + Vector((0, -.10, -.58))
        park.mesh('camp-linen', [left, right, tip], [(0, 1, 2)], color)


def seedling(x, y, z, size, kind):
    for index in range(4):
        angle = math.tau * index / 4 + park.RNG.uniform(-.22, .22)
        dx, dy = park.rotate(1, 0, angle)
        leaf('camp-leaf', (x, y, z), (dx, dy, .65 + .52 * (index % 2)),
             size * (1.0 - .10 * index), size * .27, (index + kind) % 4)
    if kind == 2:
        park.pebble('camp-pot', x, y, z + .11, .13, .13, .11, 1, detail=2)


def planter(x, y, width, length, angle, soil=0):
    park.box('camp-soil', x, y, .06, width - .19, length - .19, .48,
             angle, variant=soil, bevel=.062)
    for index, height in enumerate((.05, .24, .43)):
        for sign in (-1, 1):
            dx, dy = park.rotate(sign * width / 2, 0, angle)
            park.box('camp-wood', x + dx, y + dy, height, .16, length, .176,
                     angle, index, .024)
            dx, dy = park.rotate(0, sign * length / 2, angle)
            park.box('camp-wood', x + dx, y + dy, height, width + .16, .16, .176,
                     angle, index, .024)
    for col in (-1, 1):
        for row in (-1, 1):
            dx, dy = park.rotate(col * width / 2, row * length / 2, angle)
            park.box('camp-wood', x + dx, y + dy, .025, .26, .26, .64, angle, 0, .055)


def seedbed(x, y, angle, kind):
    planter(x, y, 2.57, 4.28, angle, soil=kind % 2)
    for row in range(4):
        for col in range(3):
            dx, dy = park.rotate((col - 1) * .69, (row - 1.5) * .87, angle)
            seedling(x + dx, y + dy, .55, park.RNG.uniform(.36, .51), kind)
    dx, dy = park.rotate(-.97, -1.74, angle)
    park.frustum('camp-wood', x + dx, y + dy, .5, .065, .053, .45, sides=6, variant=0)
    park.box('camp-linen', x + dx, y + dy, .83, .4, .115, .26, angle, kind, .041)


def watering_can(x, y):
    def at(dx, dy, z):
        dx, dy = park.rotate(dx, dy, -.25)
        return (x + dx, y + dy, z)

    park.frustum('camp-linen', x, y, .07, .42, .47, .17, sides=16, variant=3, bevel=.07)
    park.frustum('camp-linen', x, y, .20, .47, .39, .54, sides=16, variant=3, bevel=.064)
    park.frustum('camp-linen', x, y, .69, .39, .327, .083, sides=16, variant=3)
    park.frustum('dark', x, y, .77, .292, .29, .017, sides=16, variant=1)
    park.band('glass', x, y, .77, .33, .33, .046, .044, steps=20)
    park.rod('camp-linen', at(.35, -.06, .33), at(1.05, -.13, .81),
             .13, tip=.066, variant=3)
    park.rod('gold', at(1.0, -.12, .76), at(1.13, -.14, .87), .155, tip=.196, sides=12)
    grip = [at(dx, 0, height) for dx, height in
            ((-.32, .68), (-.64, .92), (-.87, .83), (-.87, .53), (-.62, .37), (-.36, .37))]
    for a, b in zip(grip, grip[1:]):
        park.rod('camp-linen', a, b, .067, variant=3)


def mushroom_patch(x, y, soil_height):
    park.island('camp-earth', x, y, soil_height, 2.17, 1.88, phase=3.4)
    for dx, dy, r, h in ((-.62, .54, .81, 1.23), (.63, .28, .52, .84),
                          (.60, -.65, .44, .68), (-1.09, -.66, .32, .54)):
        px, py = x + dx, y + dy
        park.frustum('camp-binding', px, py, FLOOR, r * .26, r * .14, h,
                     sides=10, variant=0, bias=(.1, 0), bevel=.035)
        park.frustum('camp-linen', px + .1, py, h - .03, r * .53, r * .86, .13,
                     sides=12, variant=0, bevel=.03)
        park.pebble('camp-pot', px + .10, py, h + r * .33, r, r * .94, r * .50, 1, detail=2)
        for index in range(8):
            distance = r * (.13 + .073 * index)
            ox, oy = park.rotate(distance, 0, index * 2.399)
            z = h + r * (.31 + .48 * math.sqrt(1 - (distance / r) ** 2))
            spot = park.RNG.uniform(.078, .14) * r
            park.pebble('camp-linen', px + .10 + ox, py + oy, z, spot, spot, spot * .37, 0, detail=2)
    park.flowers(x, y, 1.6, 33, .032, 3, 2.2)


def fire_ring(x, y):
    park.island('camp-earth', x, y, .021, 2.13, 1.99, phase=1.3)
    park.frustum('camp-soil', x, y, .04, 1.05, 1.03, .14, sides=14, variant=0)
    for index in range(12):
        dx, dy = park.rotate(1.12, 0, math.tau * index / 12)
        park.pebble('stone', x + dx, y + dy, .23, .36, .31,
                    park.RNG.uniform(.20, .30), index % 3, detail=2)
    for angle in (.18, 2.32, 4.26):
        dx, dy = park.rotate(.66, 0, angle)
        park.rod('bark', (x - dx, y - dy, .21), (x + dx, y + dy, .38), .18, sides=8)
        park.rod('camp-wood', (x + dx, y + dy, .38), (x + dx * 1.04, y + dy * 1.04, .39),
                 .14, sides=8, variant=2)
    for dx, dy, radius, height, color in ((-.23, 0, .44, 1.22, 0), (.23, .15, .41, .96, 1),
                                             (.05, -.22, .35, .76, 2)):
        park.frustum('camp-flame', x + dx, y + dy, .31, radius, radius * .57, height * .48,
                     sides=7, variant=color, bias=(-.06, .06))
        park.frustum('camp-flame', x + dx - .06, y + dy + .06, .31 + height * .48,
                     radius * .57, .025, height * .52, sides=7, variant=color, bias=(.22, .02))
    for angle in (1.16, 2.63, 4.96):
        dx, dy = park.rotate(2.35, 0, angle)
        park.frustum('bark', x + dx, y + dy, .014, .47, .39, .51,
                     sides=10, variant=0, bevel=.032)
        park.frustum('camp-wood', x + dx, y + dy, .50, .385, .370, .057,
                     sides=10, variant=2, bevel=.02)
        park.band('camp-binding', x + dx, y + dy, .555, .24, .23, .019, .008, steps=14)


def stepping_stones(ground):
    # Start on the tent apron, curve around the garden, and meet the landing.
    def center(t):
        return (209 - 7.6 * t - 24 * math.sin(2 * math.pi * t) + 10 * math.sin(math.pi * t),
                414 + 200 * t)

    ribbon = []
    for index in range(49):
        t = index / 48
        u, v = center(t)
        previous, following = Vector(center(t - .01)), Vector(center(t + .01))
        dx, dy = (following - previous).normalized()
        width = 5.85 + .67 * math.cos(t * 19) + .43 * math.sin(t * 25)
        for side in (-1, 1):
            ribbon.append((*ground(u + side * dy * width, v - side * dx * width), .011))
    park.mesh('camp-earth', ribbon,
              [(i, i + 1, i + 3, i + 2) for i in range(0, len(ribbon) - 2, 2)], variant=1)

    for index in range(25):
        u, v = center(index / 24)
        x, y = ground(u, v)
        size = park.RNG.uniform(.37, .57)
        park.pebble('paver', x, y, .055, size * 1.28, size, .11, index % 4, detail=2)
        if index % 3 == 1:
            dx, dy = ground(u - 8 - index % 5, v - 4)
            park.pebble('paver', dx, dy, .049, .24, .35, .08, 0, detail=2)


def seedling_camp(project):
    ground = ground_projection(project)
    x, y = ground(194, 372)
    park.island('camp-earth', x, y, .012, 6.5, 5.8, angle=ANGLE, phase=2.1)
    park.island('camp-earth', *ground(207, 421), .014, 4.95, 3.42, angle=ANGLE, phase=.48)
    stepping_stones(ground)
    tent(x, y)

    bunting(ground(93, 395), ground(151, 426))
    bunting(ground(235, 474), ground(303, 466))
    fire_ring(*ground(231, 443))
    mushroom_patch(*ground(115, 441), .017)
    mushroom_patch(*ground(140, 484), .025)
    for u, v, angle, kind in ((279, 383, -.10, 0), (292, 411, -.10, 2),
                               (309, 438, -.10, 1)):
        x, y = ground(u, v)
        park.island('camp-earth', x, y, .012, 2, 2.82, angle=angle, phase=kind)
        seedbed(x, y, angle, kind)
    watering_can(*ground(278, 446))

    # Keep these shallow depressions aligned with the three interactive flower anchors.
    planter(*ground(270, 486), 3.72, 1.92, math.atan2(16, 18))
    for u in (255, 270, 285):
        x, y = ground(u, 486)
        park.band('camp-soil', x, y, .546, .37, .33, .089, .021, steps=14)

    for u, v, height, key in ((113, 322, 3.6, 'pinkleaf'), (96, 344, 2.4, 'fir'),
                               (131, 334, 2.2, 'yellowleaf'), (257, 316, 3.5, 'fir'),
                               (286, 317, 2.8, 'leaf'), (309, 353, 2.5, 'fir'),
                               (79, 456, 2.4, 'fir'), (89, 472, 1.68, 'leaf'),
                               (318, 497, 1.86, 'yellowleaf'), (327, 512, 2.15, 'fir'),
                               (102, 534, 1.8, 'leaf'), (116, 533, 1.52, 'fir')):
        x, y = ground(u, v)
        if key == 'fir':
            park.fir(x, y, height)
        else:
            park.broadleaf(x, y, height, key)
        park.flowers(x, y, height * .72, 22, .06, scale=1.75)

    for u, v, count, color in ((144, 294, 27, 3), (269, 351, 35, 2), (89, 394, 24, 0),
                                (264, 477, 33, 3), (323, 468, 21, 1), (119, 503, 34, 3),
                                (195, 516, 19, 3), (243, 533, 22, 2), (197, 556, 13, 0),
                                (240, 570, 14, 3), (186, 586, 17, 2)):
        x, y = ground(u, v)
        park.flowers(x, y, 1.18, count, .045, color, 2.15)
        park.bush(x + .70, y + .38, .36, 'fern')


def bake(out, preview):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = park.camera_and_light('CYCLES', 50 if preview else 100)
    project = park.map_projection(scene)
    park.RNG.seed(211)
    park.landscape(project)
    park.RNG.seed(318)
    park.PALETTE.update(PALETTE)
    park.TEXTURED.update(('camp-earth', 'camp-soil'))
    seedling_camp(project)
    if preview:
        park.render(scene, out)
        return

    # Merge the camp clearing back into the shipping map to keep the river,
    # road, and peripheral canopy registered under the motion layers.
    with TemporaryDirectory(prefix='zoofolio-camp-') as temporary:
        directory = Path(temporary)
        raw = directory / 'render.png'
        composite = directory / 'composite.png'
        park.render(scene, raw)
        subprocess.run([
            'magick', str(ASSETS / 'park-map.webp'), str(raw), '(', '-size',
            f'{park.WIDTH}x{park.HEIGHT}', 'xc:black', '-fill', 'white', '-draw',
            'roundrectangle 100,570 855,1506 90,100', '-blur', '0x19', ')',
            '-compose', 'Over', '-composite', str(composite),
        ], check=True)
        subprocess.run(['cwebp', '-quiet', '-q', '87', '-m', '6', str(composite), '-o', str(out)],
                       check=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, default=ASSETS / 'empty-camp.webp')
    parser.add_argument('--preview', type=Path, help='Render a half-resolution PNG instead')
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    bake(args.preview or args.out, preview=args.preview is not None)
