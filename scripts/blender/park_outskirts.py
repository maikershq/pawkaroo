"""One continuous landscape around the registered 400 × 800 collector park."""

import math
import random


def _ground(project):
    u0, v0 = project(0, 0, 0)
    a, b = project(1, 0, 0)
    c, d = project(0, 1, 0)
    a, b, c, d = a - u0, b - v0, c - u0, d - v0
    det = a * d - b * c

    def ground(u, v):
        return ((u - u0) * d - (v - v0) * c) / det, ((v - v0) * a - (u - u0) * b) / det

    return ground


def _cottage(p, x, y, scale, roof, angle):
    def board(key, dx, dy, z, w, l, h):
        ox, oy = p.rotate(dx * scale, dy * scale, angle)
        p.box(key, x + ox, y + oy, z * scale, w * scale, l * scale, h * scale, angle, bevel=.018)

    p.island('path', x, y, .016, 2.45 * scale, 2.05 * scale, angle=angle)
    board('stone', 0, 0, 0, 3.2, 2.37, .27)
    board('trim', 0, 0, .24, 3.08, 2.28, 1.59)
    for side in (-1, 1):
        for end in (-1, 1):
            board('wood', 1.5 * side, 1.1 * end, .23, .16, .16, 1.59)
        board('wood', .97 * side, -1.15, .81, .78, .12, .75)
        board('glass', .97 * side, -1.23, .89, .61, .06, .55)
        board('trim', .97 * side, -1.27, .89, .055, .05, .55)
        board('wall', .97 * side, -1.26, .71, .86, .32, .19)
        board('wood', 1.54, .52 * side, .7, .12, .66, .8)
        board('glass', 1.61, .52 * side, .79, .05, .51, .62)
    board('wood', 0, -1.17, .24, .68, .14, 1.18)
    board('glass', 0, -1.25, .92, .46, .06, .34)
    board('stone', 0, -1.45, .02, 1, .57, .22)
    board('bark', 0, 0, 1.78, 3.64, 2.85, .17)
    p.gable(roof, x, y, 1.92 * scale, 3.67 * scale, 2.9 * scale, 1.14 * scale, angle=angle)
    board(roof, 0, 0, 2.99, 3.75, .21, .16)
    board('masonry', -.98, .5, 2.32, .44, .45, 1.1)
    board('red', -.98, .5, 3.36, .55, .55, .17)
    for index in range(5):
        ox, oy = p.rotate(-1.77 * scale, (.86 - .42 * index) * scale, angle)
        p.bush(x + ox, y + oy, .39 * scale, 'fern')


def _mill(p, x, y):
    p.island('path', x, y, .014, 2.8, 2.2, phase=1.6)
    p.frustum('stone', x, y, 0, 1.75, 1.63, .51, sides=12)
    p.frustum('trim', x, y, .47, 1.57, 1.03, 3.97, sides=12)
    p.frustum('wood', x, y, 4.29, 1.34, 1.34, .27, sides=12)
    p.frustum('red', x, y, 4.53, 1.4, .11, 1.46, sides=12)
    p.box('wood', x, y - 1.51, 0, .79, .2, 1.44)
    p.box('glass', x + 1.34, y, 1.97, .16, .58, .72)
    p.rod('wood', (x, y, 4.06), (x, y - 1.98, 4.06), .2)
    for index in range(4):
        angle = .62 + index * math.pi / 2

        def sail(a, b):
            dx, dz = p.rotate(a, b, angle)
            return x + dx, y - 1.91, 4.06 + dz

        p.rod('bark', sail(.14, 0), sail(3.12, 0), .082)
        p.mesh('white', [sail(.92, 0), sail(3.07, 0), sail(3.07, .76), sail(.92, .36)],
               [(0, 1, 2, 3)])
        p.rod('red', sail(2.94, 0), sail(2.94, .72), .065)
    p.pebble('brass', x, y - 2, 4.06, .32, .32, .32, detail=2)


def _plot(p, x, y, orchard):
    # Three split-rail sides leave the field open towards the farm lane.
    corners = ((-3.3, -2.5), (-3.3, 2.5), (3.3, 2.5), (3.3, -2.5))
    for (a, b), (c, d) in zip(corners, corners[1:]):
        for i in range(6):
            p.box('wood', x + a + (c - a) * i / 5, y + b + (d - b) * i / 5,
                  0, .13, .13, .84, bevel=0)
        for z in (.27, .61):
            p.line('wood', (x + a, y + b, z), (x + c, y + d, z), .095, .11, bevel=0)
    for row in (-1, 0, 1):
        cy = y + row * 1.56
        if orchard:
            for column in range(4):
                cx = x + (column - 1.5) * 1.6
                p.broadleaf(cx, cy, p.RNG.uniform(1.43, 1.88))
                for i in range(4):
                    dx, dy = p.rotate(.59, 0, i * 1.57)
                    p.pebble('flower', cx + dx, cy + dy, 1.32, .14, .14, .14, variant=1)
        else:
            p.box('plantbed', x, cy, .01, 5.85, 1.24, .16, bevel=.04)
            for column in range(9):
                cx = x + (column - 4) * .63
                p.bush(cx, cy, .32, 'fern')
                if row != 0:
                    p.pebble('flower', cx, cy, .34, .26, .28, .24, variant=0, detail=2)


def _lake(p, x, y, r, phase):
    for key, scale, z in (('riverbank', 1, .012), ('sea', .95, .018), ('river', .81, .024)):
        p.island(key, x, y, z, r * scale, r * .81 * scale, count=44, phase=phase)
    for i in range(36):
        angle = math.tau * i / 36
        if p.RNG.random() < .32:
            continue
        radius = r * (1 + .11 * math.sin(3 * angle + phase) + .065 * math.cos(5 * angle - phase))
        cx, cy = x + radius * math.cos(angle), y + radius * .81 * math.sin(angle)
        size = p.RNG.uniform(.19, .68)
        p.pebble('stone', cx, cy, .11, size, size * .82, size * .71)
        p.tuft(cx + .28, cy, .51, key='fern')
    for _ in range(24):
        dx, dy = p.rotate(r * p.RNG.uniform(.09, .66), 0, p.RNG.uniform(0, math.tau))
        p.ripple(x + dx, y + dy * .81, .036, p.RNG.uniform(.44, 1.32), .69)
    for i in range(12):
        p.box('wood', x, y - r * .81 + (i - 5) * .26, .22, 1.32, .249, .14, bevel=.012)
    for side in (-.59, .59):
        for offset in (-1.25, 0, 1.49):
            p.frustum('bark', x + side, y - r * .81 + offset, 0, .11, .11, .62, sides=7)


def build(park, project):
    """Append the outer world without changing the registered park's random sequence."""
    p = park
    ground = _ground(project)
    rng = random.Random(9017)
    state = p.RNG.getstate()
    p.RNG.seed(621)
    clearings = []

    def site(u, v, radius):
        x, y = ground(u, v)
        clearings.append((x, y, radius))
        return x, y

    for u, v, radius, phase in ((86, -170, 6.35, .9), (797, 285, 8.3, 3.7),
                                 (-550, 895, 5.25, 5.1), (-596, -201, 4.14, 2.4)):
        _lake(p, *site(u, v, radius * 1.08), radius, phase)
    for u, v, scale, roof, angle in (
            (296, -133, 1.39, 'red', .17), (389, -191, .93, 'slate', -.32),
            (-154, 244, 1.2, 'shrineroof', -.19), (-242, 168, .81, 'red', .23),
            (-326, 244, 1.1, 'roof', .17), (541, 418, 1.18, 'red', -.32),
            (659, 476, .82, 'slate', .13), (602, 173, .9, 'wood', .27),
            (340, 964, 1.17, 'shrineroof', .32), (-196, 1019, .92, 'red', .03),
            (-645, 351, .96, 'slate', -.08), (951, -206, 1.26, 'red', .14),
            (881, 1026, 1.14, 'roof', -.26)):
        _cottage(p, *site(u, v, 2.62 * scale), scale, roof, angle)
    _mill(p, *site(90, 975, 3.27))
    for u, v, orchard in ((209, 1031, False), (425, 1091, True), (-86, 934, True),
                           (-230, 368, True), (535, 262, False), (1058, -102, True),
                           (-533, 419, False), (1010, 975, False)):
        _plot(p, *site(u, v, 4.21), orchard)

    # Smooth footpaths through the hamlets. The contours follow map coordinates.
    lanes = (
        ((-284, 588), (-306, 445), (-367, 330), (-244, 274), (-148, 281),
         (-96, 123), (-181, -57), (-99, -110), (24, -120)),
        ((306, -118), (305, -80), (441, -54), (565, 84), (621, 199),
         (653, 313), (559, 439), (577, 530), (614, 676)),
        ((-213, 1027), (-127, 1054), (78, 1005), (193, 1102), (313, 1040),
         (346, 980)),
        ((-685, 561), (-698, 451), (-641, 369), (-519, 292), (-352, 319)),
        ((935, -191), (890, -105), (927, 35), (842, 133), (706, 144), (616, 195)),
        ((863, 1045), (909, 1085), (1060, 1069), (1230, 1130)),
    )
    for lane_index, lane in enumerate(lanes):
        points = [lane[0], *lane, lane[-1]]
        strip = []
        prev = None
        for quartet in zip(points, points[1:], points[2:], points[3:]):
            for i in range(18):
                t = i / 18
                u, v = (b + .5 * t * (c - a + t * (2*a - 5*b + 4*c - d +
                         t * (3*(b - c) + d - a))) for a, b, c, d in zip(*quartet))
                x, y = ground(u, v)
                if prev:
                    angle = math.atan2(y - prev[1], x - prev[0])
                    dx, dy = p.rotate(0, .45 + .045 * math.sin(i / 3), angle)
                    z = .008 + lane_index * .001
                    strip.extend(((x + dx, y + dy, z), (x - dx, y - dy, z)))
                prev = x, y
                clearings.append((x, y, .64))
        p.mesh('path', strip, [(i, i + 1, i + 3, i + 2) for i in range(0, len(strip) - 2, 2)], 0)

    # Bucket physical footprints so seedlings avoid lanes, piers and one another.
    buckets = {}

    def reserve(x, y, r):
        for col in range(math.floor((x - r) / 4), math.floor((x + r) / 4) + 1):
            for row in range(math.floor((y - r) / 4), math.floor((y + r) / 4) + 1):
                buckets.setdefault((col, row), []).append((x, y, r))

    for x, y, r in clearings:
        reserve(x, y, r + 2.5)

    def open_site(u, v, radius, height):
        if -20 * radius < u < 400 + 20 * radius and -12 * radius < v < 800 + 17 * height + 12 * radius:
            return None
        x, y = ground(u, v)
        for mid, extent in ((p.road_y(x), 1.57), (p.river_y(x), p.river_width(x) / 2 + .46)):
            if -extent - radius * 1.45 - height * 1.7 < y - mid < extent + radius * 1.45:
                return None
        for tx, ty, r in buckets.get((math.floor(x / 4), math.floor(y / 4)), ()):
            if math.hypot(tx - x, ty - y) < r - 2.5 + radius:
                return None
        return x, y

    groves = [(rng.uniform(-830, 1230), rng.uniform(-420, 1220), rng.uniform(40, 108),
               rng.uniform(25, 78), rng.uniform(1.9, 3.72), rng.uniform(.19, .94))
              for _ in range(164)]
    groves.extend([(8, -49, 108, 34, 2.53, .78), (250, -35, 122, 34, 2.63, .73),
                   (174, 879, 128, 37, 2.13, .41), (379, 874, 84, 36, 2.41, .61),
                   (-65, 448, 49, 148, 2.36, .69), (465, 328, 48, 178, 2.62, .53)])
    planted = 0
    for _ in range(6500):
        u, v, w, h, size, evergreen = rng.choice(groves)
        height = rng.uniform(.58, 1.33) * size
        conifer = rng.random() < evergreen
        radius = height * (.32 if conifer else .57)
        spot = open_site(rng.gauss(u, w * .63), rng.gauss(v, h * .63), radius, height * 1.17)
        if not spot:
            continue
        x, y = spot
        reserve(x, y, 2.5 + radius * .58)
        if conifer:
            p.fir(x, y, height)
        else:
            p.broadleaf(x, y, height, rng.choices(('leaf', 'yellowleaf', 'pinkleaf'), (78, 15, 7))[0])
        p.island('forest-floor', x, y, .005, radius * .93, radius * .81, count=10, phase=height)
        planted += 1
        if planted >= 1720:
            break

    for _ in range(4400):
        spot = open_site(rng.uniform(-810, 1210), rng.uniform(-410, 1210), .43, .52)
        if not spot:
            continue
        x, y = spot
        roll = rng.random()
        if roll < .08:
            p.flowers(x, y, .68, 11, z=.016, variant=rng.randrange(5), scale=2.24)
        elif roll < .23:
            p.bush(x, y, rng.uniform(.21, .47), 'fern')
        elif roll < .34:
            r = rng.uniform(.14, .44)
            p.pebble('stone', x, y, r * .32, r, r * .75, r * .64)
        else:
            p.tuft(x, y, rng.uniform(.14, .34))
    p.RNG.setstate(state)
    print(f'Planted {planted} trees outside the park')
