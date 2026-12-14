"""Orchard, forest floor, mineral, desert, ice and lotus pocket habitats."""

import math

from pawkaroo_shapes import FLOOR, IVORY, PI, base, box, bush, hill, loft, pebble, pos, rod


def _turned(name, color, u, v, profile):
    """Revolve a soft silhouette, with profile points ordered bottom to top."""
    return loft(name, color, [
        [pos(u + r*math.cos(j*PI/32), v + r*math.sin(j*PI/32), z) for j in range(64)]
        for r, z in profile
    ])


def canopy():
    base('bade85')
    # A forked apple tree with a honey-coloured swing under the long branch.
    bark = 'a55837'
    _turned('Trunk', bark, .42, 1.49, [
        (.41, .05), (.41, .10), (.39, .16), (.30, .33), (.26, .66), (.24, 1.52)])
    rod(bark, (.42, 1.49, .85), (-.33, 1.63, 1.61), .171)
    rod(bark, (.42, 1.49, 1.05), (1.79, 1.03, 1.52), .156)
    for u, v, z, r in ((-.37, 1.59, 1.64, .69), (.38, 1.53, 1.79, .84),
                       (1.08, 1.32, 1.77, .70), (1.65, 1.11, 1.59, .54)):
        pebble('72c441', (u, v, z), (r, .89*r, .78*r))
    for u, v, z in ((-.42, 1.03, 1.67), (.37, .82, 1.89), (1.53, .68, 1.67)):
        pebble('ff4331', (u, v, z), .176)
    for side in (-1, 1):
        u, v = 1.43 + side*.337, 1.09 - side*.112
        rod('ffd48c', (u, v, .45), (u, v, 1.56), .046)
    box('ffac32', (1.43, 1.09, .43), (.952, .492, .171), -.32, .078)
    bush(-1.75, .63, '389f63')
    pebble('ff4331', (1.97, -.27, .285), .224)
    pebble('489d37', (2.05, -.27, .493), (.083, .16, .055), -.94, .46)


def _toadstool(u, v, size, color):
    _turned('Stem', 'ffe7ba', u, v, [
        (r*size, FLOOR + z*size) for r, z in
        ((.39, -.02), (.45, .05), (.465, .21), (.43, .43), (.32, .88), (.32, 1.24))])
    z = FLOOR + 1.30*size
    pebble('ffc986', (u, v, z-.12*size), (.93*size, .93*size, .192*size))
    # The cream buttons follow the cap's curved surface, including its steep rim.
    profile = [(.82, -.19), (.93, -.17), (.99, -.10)]
    profile.extend((math.cos(i*PI/48), .83*math.sin(i*PI/48)) for i in range(25))
    _turned('Cap', color, u, v, [(r*size, z + h*size) for r, h in profile])
    for x, y, radius in ((-.23, -.24, .225), (.46, -.54, .16), (-.74, -.33, .134),
                         (.43, .22, .174), (-.28, .60, .141), (-.11, -.84, .124)):
        h = math.sqrt(1 - x*x - y*y)
        r = radius*size
        spot = pebble('fff3d4', (u+x*size, v+y*size, z+.83*h*size), (r, r, .31*r))
        spot.rotation_euler = pos(x, y, h/.83).to_track_quat('Z', 'Y').to_euler()


def mushroom():
    base('b5db9d')
    _toadstool(.83, 1.28, 1.09, 'fa4547')
    _toadstool(-1.25, 1.12, .70, 'ff9733')
    _toadstool(1.86, .06, .425, 'fd6955')
    for u, v in ((-1.83, .51), (1.42, -.34)):
        for angle in (-1.24, .38, 1.86):
            pebble('39ba72', (u-.16*math.sin(angle), v+.16*math.cos(angle), .246),
                   (.143, .324, .114), angle, .64)


def _crystal(color, u, v, radius, height, lean):
    # Keep six broad faces on the candy gems. Round each ridge and the tip.
    rings = []
    for t, r in ((0, .87), (.75, 1), (1, .19)):
        rings.append([pos(u+t*lean + r*radius*math.cos(j*PI/3+.26),
                          v + r*radius*math.sin(j*PI/3+.26), FLOOR + t*height)
                      for j in range(6)])
    gem = loft('Crystal', color, rings)
    bevel = gem.modifiers.new('Polished edges', 'BEVEL')
    bevel.width, bevel.segments = radius*.22, 6
    gem.modifiers.new('Gem faces', 'WEIGHTED_NORMAL')


def geode():
    base('c8bbed')
    _crystal('8761ef', .60, 1.58, .54, 2.36, .12)
    _crystal('bf75f1', 1.18, 1.03, .451, 1.73, .58)
    _crystal('58dfdd', .81, .80, .345, 1.08, .03)
    _crystal('a379ff', -.04, 1.65, .406, 1.46, -.44)
    for u, v, r in ((-.10, 1.13, .38), (.31, .87, .327), (1.25, .65, .38),
                    (1.70, .83, .29), (-1.72, .46, .335)):
        pebble('8469bf', (u, v, FLOOR+.36*r), (r, r*.90, r*.81))
    _crystal('5adad7', -1.60, .83, .309, 1.03, -.205)
    _crystal('b488ff', -1.33, .55, .254, .71, .14)


def mesa():
    base('ffd58a')
    # Alternating sandstone beds with a broad, overhanging caprock.
    for u, v, scale in ((-.48, 1.46, 1), (-1.49, .85, .62)):
        for color, z, h, r in (('d45637', .39, .80, .73), ('ff9850', .954, .41, .61),
                               ('e8693b', 1.48, .74, .536), ('ffa351', 1.98, .36, .686)):
            box(color, (u, v, FLOOR + z*scale), (2*r*scale, 1.50*r*scale, h*scale),
                .24, min(.235, h*.49)*scale)
    green = '23b679'
    u, v = 1.50, .835
    rod(green, (u, v, .02), (u, v, 1.86), .244)
    for side, z in ((-1, .89), (1, .615)):
        x, y = u + side*.49, v - side*.16
        rod(green, (u, v, z), (x, y, z), .16)
        rod(green, (x, y, z-.16), (x, y, z+.59), .16)
    for i in range(5):
        a = i*2*PI/5
        pebble('ff4a7b', (u-.12*math.sin(a), v+.12*math.cos(a), 1.846),
               (.091, .164, .079), a, .51)
    pebble('ffbf39', (u, v, 1.914), .094)
    for u, v, r in ((1.85, .12, .29), (1.51, .12, .17), (-1.90, .28, .28)):
        pebble('ee8949', (u, v, FLOOR+.29*r), (r, .83*r, .735*r))


def glacier():
    base('bce5fd')
    for u, v, w, h in ((-.42, 1.75, .67, 2.24), (-1.28, 1.19, .48, 1.65),
                       (-1.82, .78, .336, .97)):
        hill('65c6f4', u, v, w, .77*w, h)
        pebble('effaff', (u, v, FLOOR+.878*h), (.708*w, .565*w, .15*h))
    # A snowy igloo with a deep blue entrance framed by a continuous ice arch.
    u, v = 1.035, .96
    hill('f3fbff', u, v, .975, .856, 1.42)
    hill('3858a2', u, .163, .378, .233, .79)
    for x in (u-.391, u+.391):
        rod('86dafe', (x, .051, .012), (x, .051, .62), .154, .026)
    rings = []
    for i in range(49):
        a = i*PI/48
        rings.append([pos(u+(.391+.154*math.cos(t))*math.cos(a), .051+.154*math.sin(t),
                          .62+(.391+.154*math.cos(t))*math.sin(a))
                      for t in (j*PI/32 for j in range(64))])
    loft('Ice arch', '86dafe', rings)
    for x, y, r in ((1.96, .18, .32), (2.17, -.21, .195), (-1.87, .26, .25)):
        pebble('f3fbff', (x, y, FLOOR+.75*r), r)


def sanctuary():
    base('d1dfa4')
    u, v = .89, 1.15
    _turned('Offering bowl', IVORY, u, v, [
        (.60, .048), (.625, .13), (.592, .219), (.40, .32), (.365, .52),
        (.384, .625), (.49, .69), (.71, .78), (.86, .955), (.89, 1.06),
        (.874, 1.124), (.79, 1.153), (.74, 1.09)])
    rod('22b8a5', (u, v, .454), (u, v, .642), .422, .071)
    # Two staggered whorls of cupped petals frame the golden seed pod.
    for count, reach, z, tilt, color, size in (
            (8, .523, 1.327, .48, 'ff76a0', (.326, .604, .169)),
            (6, .353, 1.536, .966, 'ffb3c8', (.257, .556, .177))):
        for i in range(count):
            a = i*2*PI/count + tilt
            pebble(color, (u-reach*math.sin(a), v+reach*math.cos(a), z), size, a, tilt)
    pebble('ffc335', (u, v, 1.85), (.34, .34, .312))
    bush(-1.23, 1.15, '51bf8b')
    for x, y, z, r, color in ((-1.79, .475, .229, .539, '8192b6'),
                               (-1.74, .48, .54, .403, 'adbdd4'),
                               (-1.81, .48, .794, .276, '8192b6')):
        pebble(color, (x, y, z), (r, .776*r, .105+.20*r))
