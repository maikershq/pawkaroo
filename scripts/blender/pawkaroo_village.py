"""Shared terrains for other residents of the three signature biomes."""
from math import cos, sin

from pawkaroo_shapes import FLOOR, IVORY, PI, base, box, bush, hill, pebble, rod


def quarry():
    base('d1b3cd')
    # A mine entrance, with gold peeking out of the side of the mountain.
    hill('967bbb', .87, 1.31, 1.25, 1.00, 2.24)
    hill('b999d3', -.336, 1.832, .685, .737, 1.47)
    hill('8667a9', 1.886, .693, .56, .616, 1.09)
    box('3b305c', (.83, .428, .641), (1.057, .32, 1.195), -.04, .13)
    for x in (.238, 1.444):
        box('b26a4c', (x, .289, .697), (.243, .28, 1.257), 0, .068)
    box('e89448', (.841, .282, 1.335), (1.798, .355, .298), 0, .102)
    for x in (.238, 1.444):
        pebble('ffd28b', (x, .105, 1.345), .062)
    rod('493353', (.848, .276, 1.265), (.848, .276, .929), .066)
    pebble('ffbe40', (.848, .205, .931), (.144, .141, .169))
    for u, v, r in ((-1.865, .645, .434), (-1.382, .739, .358), (-1.785, .999, .295),
                    (1.91, -.42, .193), (1.662, -.599, .135)):
        pebble('ad87c6', (u, v, FLOOR+r*.422), (r, .85*r, r*.8))
        pebble('ffb627', (u-.034, v-.02, FLOOR+r*1.163), (r*.61, r*.61, r*.556))


def flower(u, v, height, size, petals):
    rod('30966e', (u, v, .082), (u, v, height), .071)
    for sign in (-1, 1):
        pebble('6fbd58', (u+.181*sign, v, height*.43), (.146, .329, .112), -sign*1.42, .602)
    for n in range(7):
        a = n*PI*2/7 + .201
        pebble(petals, (u+size*.649*cos(a), v, height+size*.649*sin(a)),
               (size*.34, size*.242, size*.443), 0, 0).rotation_euler = (0, PI/2-a, PI/4)
    pebble('ffb32f', (u, v-.124, height), (size*.441, size*.336, size*.441))


def garden():
    base('ace4a2')
    bush(-1.833, .945, '78be71')
    flower(.67, 1.592, 1.735, .678, 'ffcee0')
    flower(1.724, .709, 1.172, .468, 'fff3d4')
    flower(-1.727, .686, .958, .354, 'fff1cd')
    # Soft rubber watering can, with a loop handle and a flared rose.
    blue = '4a80e5'
    rod(blue, (1.668, -.584, .078), (1.668, -.584, .684), .311, .092)
    rod(blue, (1.765, -.584, .227), (2.264, -.569, .718), .082)
    rod('adc8ff', (2.164, -.574, .62), (2.30, -.57, .756), .142, .037)
    for j in range(12):
        def loop(i):
            t = (i/12-.5)*PI
            return (1.424-.301*cos(t), -.576, .424+.206*sin(t))
        rod(blue, loop(j), loop(j+1), .053, .007)
    pebble('224a94', (1.668, -.584, .673), (.184, .184, .042))


def shrine():
    base('dec792')
    # Little roadside bell shrine. Round knotted rope and two red offerings.
    box('b76050', (.935, 1.111, .224), (2.064, 1.033, .314), -.199, .123)
    box('82515e', (.928, 1.122, 1.002), (1.589, .703, 1.366), -.199, .14)
    box('4e3b61', (.836, .718, .983), (1.136, .208, 1.196), -.199, .099)
    for sign in (-1, 1):
        box('ef583b', (.847+sign*.697, .669-sign*.139, 1.063), (.241, .264, 1.446), -.199, .093)
        roof = box('345383', (.89+sign*.534, 1.013-sign*.109, 1.873), (1.434, 1.332, .341), -.199, .156)
        roof.rotation_euler.y = sign*.462
    rod('ffc445', (.859, .536, 1.545), (.859, .536, 1.031), .064)
    pebble('ffb723', (.859, .521, 1.172), (.313, .317, .326))
    rod('ffce53', (.859, .521, .918), (.859, .521, 1.056), .381, .052)
    pebble('70405a', (.859, .521, .886), .119)
    bush(-1.797, .732, '94c863')
    for u, v in ((1.904, -.041), (1.54, -.584)):
        pebble('ed6256', (u, v, .236), .225)
        pebble('6bba69', (u+.074, v, .463), (.07, .137, .049), -1.32, .382)
