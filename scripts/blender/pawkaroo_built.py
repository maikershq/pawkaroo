"""Pocket architecture, modelled in the camera-relative coordinates of the park."""

from math import cos, sin

from pawkaroo_shapes import FLOOR, IVORY, PI, base, box, bush, loft, pebble, pos, rod


def _drum(color, u, v, bottom, top, radius, bevel):
    rod(color, (u, v, bottom), (u, v, top), radius, bevel)


def _bent_pipe(color, path, radius):
    """Sweep a circular section along a smooth path in a vertical plane."""
    rings = []
    for i, (u, v, z) in enumerate(path):
        a = path[max(0, i - 1)]
        b = path[min(i + 1, len(path) - 1)]
        dx, dz = b[0] - a[0], b[2] - a[2]
        scale = radius / (dx * dx + dz * dz) ** .5
        rings.append([pos(u - dz * scale * sin(j * PI / 24),
                          v + radius * cos(j * PI / 24),
                          z + dx * scale * sin(j * PI / 24)) for j in range(48)])
    loft('Curved pipe', color, rings)


def courtyard():
    base('ffd097')
    u, v = .96, .95
    # Two porcelain dishes, with a clover-shaped splash at the tip.
    _drum('da8265', u, v, FLOOR, .31, .76, .11)
    _drum(IVORY, u, v, .19, .54, .96, .155)
    _drum('37c2ea', u, v, .45, .559, .809, .053)
    _drum('ffe0a6', u, v, .51, 1.14, .24, .10)
    pebble(IVORY, (u, v, 1.11), (.52, .52, .226))
    _drum(IVORY, u, v, 1.07, 1.32, .649, .12)
    _drum('38cff4', u, v, 1.25, 1.342, .528, .042)
    for dx, dy in ((-.37, -.27), (.36, -.29), (0, -.49)):
        pebble('38cff4', (u + dx * 1.34, v + dy * 1.34, 1.205), (.095, .097, .148))
        rod('38cff4', (u + dx, v + dy, 1.285), (u + dx * 1.38, v + dy * 1.38, 1.255), .095)
        pebble('82edff', (u + dx * 1.43, v + dy * 1.43, .807), (.077, .077, .112))
    for side in (-1, 1):
        rod('31bce9', (u, v, 1.32), (u + side * .37, v, 1.76), .134)
    pebble('54d9fb', (u, v, 1.587), (.17, .17, .401))
    pebble('6de8ff', (u, v, 2.162), .116)
    # Terracotta planter with a clipped, two-tier topiary.
    x, y = -1.61, .81
    _drum('e46749', x, y, FLOOR, .57, .354, .102)
    _drum('ff8760', x, y, .437, .639, .422, .085)
    _drum('9e6248', x, y, .58, 1.07, .094, .04)
    pebble('52b975', (x, y, 1.159), .49)
    pebble('8bd34e', (x, y, 1.706), .319)


def observatory():
    base('9a9ddd')
    u, v = .85, 1.06
    _drum('394283', u, v, FLOOR, .337, .857, .12)
    _drum('5e67d9', u, v, .26, 1.139, .776, .125)
    pebble('497ced', (u, v, 1.074), (.766, .766, .77))
    _drum('ffbc48', u, v, .977, 1.164, .831, .087)
    for a in (-1.10, -.45, .20, .85, 1.50):
        box('ffeda6', (u + .752 * sin(a), v - .752 * cos(a), .657),
            (.182, .098, .308), a, .048)

    def axis(t):
        return u + 1.214 * t, v - .883 * t, 1.413 + .623 * t

    rod('ffbc48', axis(.21), axis(.81), .272, .075)
    rod('303674', axis(.59), axis(1), .34, .077)
    rod('ffbc48', axis(.876), axis(1.07), .413, .079)
    rod('254896', axis(1.04), axis(1.088), .327, .031)
    rod('50d9fa', axis(1.065), axis(1.107), .268, .03)
    # A ringed planet on a tiny brass orrery stand.
    x, y = -1.655, .636
    _drum('3e458a', x, y, FLOOR, .321, .397, .104)
    _drum('ffbc48', x, y, .239, 1.013, .085, .04)
    pebble('f784ac', (x, y, 1.072), .49)
    rod('ffcf65', (x - .022, y, 1.013), (x + .022, y, 1.131), .762, .059)


def forge():
    base('efae88')
    angle = -.44

    def hearth(x, y, z):
        return (.839 + x * cos(angle) - y * sin(angle),
                .949 + x * sin(angle) + y * cos(angle), z)

    box('624a62', hearth(0, 0, .229), (1.977, 1.295, .315), angle, .145)
    box('e25a43', hearth(0, .02, .93), (1.799, 1.101, 1.307), angle, .312)
    box('ff8053', hearth(0, .02, 1.493), (1.906, 1.149, .291), angle, .142)
    box('bb4142', hearth(.181, .016, 1.873), (.791, .736, .771), angle, .14)
    box('664459', hearth(.181, .016, 2.222), (.959, .866, .221), angle, .101)
    box('36283c', hearth(.181, .016, 2.321), (.623, .541, .066), angle, .032)
    # A round arch over a dark firebox, with three tongues of flame.
    for color, y, r in (('ffc168', -.529, .656), ('492544', -.59, .528)):
        rod(color, hearth(0, y + .14, .805), hearth(0, y - .079, .805), r, .074)
        box(color, hearth(0, y + .031, .58), (2 * r, .22, .501), angle, .073)
    for x, z, h in ((-.247, .618, .245), (.212, .652, .274), (-.053, .746, .411)):
        pebble('ff6326', hearth(x, -.686, z), (.167, .117, h), angle)
    pebble('ffcf39', hearth(-.012, -.77, .603), (.215, .116, .248), angle)
    box('725064', hearth(0, -.628, .331), (1.51, .459, .196), angle, .085)
    # A small steel anvil on a wooden stump.
    u, v = -1.74, .44
    _drum('a45137', u, v, FLOOR, .566, .459, .103)
    _drum('ffc178', u, v, .471, .613, .464, .063)
    box('444264', (u, v, .673), (.775, .536, .201), .31, .091)
    box('565579', (u, v, .863), (.427, .416, .474), .31, .12)
    box('63698c', (u, v, 1.105), (1.084, .551, .31), .31, .128)
    pebble('63698c', (u - .467, v - .148, 1.125), (.396, .203, .125), .31)


def foundry():
    base('d89687')
    u, v = .89, 1.016
    # Pivoting crucible, rolled forward so the gold shows above the lip.
    for side in (-1, 1):
        x = u + side * .851
        _drum('554768', x, v, FLOOR, .313, .256, .09)
        _drum('6e5873', x, v, .222, 1.517, .169, .111)
        rod('ffab50', (x, v, 1.332), (u + side * .49, v, 1.332), .178, .045)
        rod('ffaf50', (x, v, 1.332), (x, v - .213, 1.332), .138, .046)

    def axis(t):
        return u, v - .68 * t, 1.328 + .733 * t

    rod('a7494d', axis(-.567), axis(.372), .636, .222)
    rod('eb6a3b', axis(-.332), axis(.431), .694, .138)
    rod('ffac4b', axis(.271), axis(.515), .777, .107)
    rod('ff6316', axis(.458), axis(.538), .647, .037)
    rod('ffcf32', axis(.503), axis(.554), .539, .024)
    # The stream follows the rim down into a single ingot mould.
    rod('ffca2b', axis(.551), (u, .056, 1.212), .149)
    rod('ffca2b', (u, .056, 1.338), (u, -.069, .289), .143)
    box('494365', (u, -.12, .212), (1.112, .756, .302), -.18, .133)
    box('ff8427', (u, -.12, .342), (.946, .593, .116), -.18, .057)
    pebble('ffce32', (u, -.112, .388), (.385, .233, .071), -.18)
    for x, y, z in ((-1.865, .3, .239), (-1.607, .806, .239), (-1.736, .553, .543)):
        box('ffb62e', (x, y, z), (1.057, .528, .339), -.47, .11)


def steamworks():
    base('a1d9bf')
    u, v = .86, 1.035
    _drum('3c5876', u, v, FLOOR, .365, .824, .13)
    _drum('27ada7', u, v, .28, 1.495, .734, .13)
    pebble('39c8b7', (u, v, 1.407), (.734, .734, .423))
    for z in (.411, 1.385):
        _drum('ff9957', u, v, z - .084, z + .084, .774, .077)
    _drum('345b79', u, v, 1.756, 2.024, .188, .061)
    _drum('fc914b', u, v, 1.907, 2.071, .254, .068)
    for dx, z, r in ((0, 2.123, .132), (-.193, 2.223, .179), (-.431, 2.229, .214)):
        pebble('fff3dc', (u + dx, v, z), r)
    # Oversized dial and a single vermilion needle.
    rod('ffbf4a', (u, v - .597, .914), (u, v - .894, .914), .392, .079)
    rod('fff3d4', (u, v - .846, .914), (u, v - .922, .914), .305, .031)
    rod('e9493f', (u, v - .927, .914), (u + .169, v - .927, 1.075), .043)
    pebble('344363', (u, v - .946, .914), .073)
    for side, reach, height in ((-1, 2.441, 1.17), (1, 1.248, .932)):
        x = u + side * reach
        y = v if side < 0 else .533
        path = [(u + side * .387, y, height)]
        for i in range(25):
            a = i * PI / 48
            path.append((x + side * .32 * (sin(a) - 1), y, height + .32 * (cos(a) - 1)))
        path.append((x, y, .218))
        _bent_pipe('f78b46', path, .157)
        _drum('375977', x, y, FLOOR, .355, .291, .082)
        _drum('ffbc55', x, y, .27, .432, .208, .068)


def lantern():
    base('ffc2aa')
    # A lacquered pole with an asymmetrical crossarm and two silk lamps.
    u, v = 1.066, 1.213
    _drum('77627c', u, v, FLOOR, .451, .356, .107)
    _drum('783750', u, v, .387, 2.342, .143, .075)
    _drum('ffb53b', u, v, 2.19, 2.362, .182, .066)
    rod('793651', (-.336, v, 2.164), (2.326, v, 2.164), .125)

    def lamp(x, z, size, silk, rib):
        _drum('ffb537', x, v, z + .48 * size, 2.171, .049, .02)
        for side in (-1, 1):
            h = z + side * .539 * size
            _drum('542f55', x, v, h - .092 * size, h + .092 * size, .319 * size, .06 * size)
        pebble(silk, (x, v, z), (.5 * size, .5 * size, .573 * size))
        for offset in (-.22, 0, .22):
            h = z + offset * size
            radius = (.511 if offset == 0 else .471) * size
            _drum(rib, x, v, h - .032 * size, h + .032 * size, radius, .029 * size)
        pebble('ffbc35', (x, v, z - .685 * size), .099 * size)
        _drum('ea4244', x, v, z - 1.021 * size, z - .732 * size, .078 * size, .038 * size)

    lamp(.129, 1.362, 1.046, 'ff5040', 'df303e')
    lamp(1.895, 1.477, .813, 'ffce5b', 'ff923e')
    bush(-1.765, .599, '62be8c')
    for x, y, z in ((-1.759, .565, .955), (-1.49, .332, .639), (-2.03, .301, .72)):
        pebble('ff8190', (x, y, z), .135)
