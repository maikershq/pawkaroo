"""Coastal pocket habitats. The back lagoon stays open for true swimmers."""
import math

from park_stage import WATER_SURFACES
from pawkaroo_shapes import PI, IVORY, pebble, rod, box, base, loft, pos


def lagoon(name, water, sand):
    base(water, water=WATER_SURFACES[name])
    # Wide, mostly flat strand at the front for walking and hovering visitors.
    # The clear centre of the water lies just behind it.
    rings = []
    for width, depth, z in ((1.64, .81, .02), (1.63, .80, .115),
                            (1.58, .77, .16), (1.5, .71, .179), (1.36, .60, .182)):
        rings.append([pos(-.27 + width*math.cos(t*PI/48), -1.285 + depth*math.sin(t*PI/48), z)
                      for t in range(96)])
    loft('Sand', sand, rings)


def star(u, v, z, size, colour, angle=0):
    pebble(colour, (u, v, z), (.48*size, .48*size, .24*size))
    for k in range(5):
        a = angle + k * 2*PI/5
        end = (u+math.cos(a)*.95*size, v+math.sin(a)*.95*size, z)
        rod(colour, (u, v, z), end, size*.204)
    for k in range(5):
        a = angle + k * 2*PI/5
        pebble('ffe9ac', (u+math.cos(a)*.42*size, v+math.sin(a)*.42*size, z+.205*size), .067*size)


def sea():
    lagoon('sea', '50c6e8', 'ffdb94')
    u, v = 1.31, .916
    pebble('879bc1', (u, v, .12), (.91, .745, .42))
    pebble('b6bad4', (.668, 1.27, .16), (.345, .384, .228))
    pebble('8da4cb', (1.933, .461, .15), (.41, .323, .295))
    # A candy-striped lighthouse with a lemon lamp and a little navy door.
    for i, colour in enumerate(('fff1cf', 'f8523f', 'fff1cf')):
        z = .395 + i*.406
        rod(colour, (u, v, z), (u, v, z+.431), .486-i*.034, .043)
    rod('2f437a', (u, v, 1.58), (u, v, 1.761), .59, .08)
    rod('ffbc39', (u, v, 1.71), (u, v, 2.171), .338, .052)
    for t in (-.12, 1.48, 3.08, 4.68):
        x, y = u+.343*math.cos(t), v+.343*math.sin(t)
        rod('304376', (x, y, 1.704), (x, y, 2.174), .043)
    pebble('f54a3d', (u, v, 2.17), (.512, .512, .209))
    pebble('354884', (u, v, 2.407), .112)
    box('304376', (u-.156, v-.439, .678), (.268, .126, .417), -.32, .062)
    pebble('304376', (u-.156, v-.439, .853), (.137, .074, .131), -.32)
    for x, y, s in ((-1.785, .90, .46), (-2.184, .44, .29)):
        pebble('75a8bd', (x, y, .125), (s, .75*s, s*.6))
    star(1.71, -.654, .144, .34, 'fc7353')


def coral(u, v, z, h, color):
    def point(dx, dz):
        return u+dx*h, v, z+dz*h
    thick = h*.093
    rod(color, point(0, -.015), point(0, 1), thick)
    for sign, y in ((-1, .545), (1, .31)):
        rod(color, point(-.04*sign, y), point(.346*sign, y+.052), thick*.84)
        rod(color, point(.273*sign, y-.022), point(.31*sign, y+.353), thick*.84)


def reef():
    lagoon('reef', '38b2cf', 'f2bea2')
    for u, v, r, color in ((1.33, 1.13, .831, '8e72cd'), (1.842, .525, .592, 'ba8de5'),
                           (.783, 1.585, .524, 'bd95d9'), (-1.79, .845, .59, '806dc7')):
        pebble(color, (u, v, .085), (r, .78*r, .74*r))
    coral(1.31, 1.15, .55, 1.802, 'fd695b')
    coral(1.967, .478, .397, .919, 'ffb539')
    coral(-1.781, .84, .391, .937, 'ff89a0')
    for x, y, h in ((1.194, .447, .753), (1.507, .361, .555), (1.654, .099, .46)):
        rod('51cdac', (x, y, .081), (x+.073, y, h), .148, .04)
        pebble('218b96', (x+.073, y, h+.003), (.09, .09, .014))
    for i, (x, y, r) in enumerate(((1.676, -.79, .208), (1.988, -.574, .145), (-2.12, .287, .141))):
        pebble('fff7d9', (x, y, .114+r*.4), r)


def tidepool():
    lagoon('tidepool', '70d9d3', 'eed098')
    # A stack of tide-worn stones with a sprout and two plump anemones.
    for x, y, z, r, c in ((1.28, 1.063, .343, .92, '69849e'), (1.236, 1.079, .855, .738, '86abc3'),
                          (1.303, 1.103, 1.275, .504, 'acc4d5'), (1.85, .4, .238, .524, '778aa6'),
                          (-1.879, .557, .219, .575, '8896b9'), (-1.485, 1.142, .135, .452, 'adbace')):
        pebble(c, (x, y, z), (r, r*.78, .388*r))
    for a, length, color in ((-1.33, .529, '38b58c'), (.93, .389, 'a2db54'), (.19, .472, '63ce8e')):
        pebble(color, (1.27 - .22*math.sin(a), 1.08 + .22*math.cos(a), 1.571),
               (.157, length, .102), a, .925)
    for x, y, z, s, color in ((-1.832, .56, .402, .485, 'fb8567'), (1.829, .39, .404, .386, 'ee83aa')):
        for i in range(8):
            a = i * PI/4
            pebble(color, (x-.453*s*math.sin(a), y+.453*s*math.cos(a), z+.26*s),
                   (.209*s, .244*s, .663*s), a, -.53)
        pebble('ffcb4e', (x, y, z+.57*s), s*.354)
    star(1.73, -.656, .15, .428, 'ff9b35', .42)
