"""Pawkaroo pocket habitats. Bake one or all with:
blender -b --factory-startup --python-exit-code 1 -P scripts/blender/pawkaroo.py -- [sea forge solana ...]
"""
import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import look_render as camera
from park_map import ATLAS_SCALE, FLOOR, ROOT, SPRITE_HEIGHT, SPRITE_WIDTH, camera_and_light
from park_stage import bake, webp
from pawkaroo_shapes import PI, base, box, bush, hill, loft, lotus, pebble, pos, rod
import pawkaroo_village as village
from pawkaroo_coast import sea, reef, tidepool
from pawkaroo_nature import canopy, mushroom, geode, mesa, glacier, sanctuary
from pawkaroo_built import courtyard, observatory, forge, foundry, steamworks, lantern

OFFSET = Vector((16, -16, 15.2))
OUTPUT = ROOT / 'apps/web/collector'


def quarry():
    base('c8abcd')
    hill('b37bcb', .29, 1.87, .88, .75, 2.60)
    hill('c78cd9', -.94, 1.43, .84, .71, 2.05)
    hill('ce97d9', 1.28, 1.25, .79, .69, 1.95)
    angle = .76

    def cart(x, y, z):
        return (1.69 + x*math.cos(angle) - y*math.sin(angle),
                -.25 + y*math.cos(angle) + x*math.sin(angle), z)

    for x in (-.81, -.27, .27, .81):
        box('b4663f', cart(x, 0, .118), (.17, 1.15, .10), angle, .045)
    for y in (-.31, .31):
        box('513846', cart(0, y, .197), (2.09, .12, .12), angle, .049)
        for x in (-.294, .294):
            rod('253056', cart(x, y-.087, .42), cart(x, y+.087, .42), .179, .045)
            rod('ffd683', cart(x, y-.11, .42), cart(x, y+.11, .42), .084, .035)
    box('fba739', cart(0, 0, .656), (1.01, .70, .419), angle, .10)
    box('ffbb49', cart(0, 0, .83), (1.065, .74, .145), angle, .058)
    for x, y, z, r in ((-.23, 0, .941, .205), (.19, .04, 1.035, .228), (.019, -.125, .939, .17)):
        pebble('ca8cee', cart(x, y, z), r)


def shrine():
    base('c0d26c')
    bush(-2.01, .87, '99c333')
    for u, v, r in ((1.03, -1.26, .49), (1.54, -.49, .425), (1.20, .186, .335)):
        pebble('ffe5bc', (u, v, .103), (r, .90*r, .121))
    angle = -.392

    def gate(x, z):
        return (1.36 + math.cos(angle)*x, 1.21 + math.sin(angle)*x, z)

    for side in (-.786, .786):
        rod('9f8c91', gate(side, .062), gate(side, .507), .39, .091)
        rod('ed4133', gate(side, .45), gate(side, 2.183), .261, .033)
    rod('f24b39', gate(-1.39, 1.514), gate(1.39, 1.514), .184, .097)
    box('d83728', gate(0, 2.123), (2.62, .5, .297), angle, .144)
    # Continuous upturned beam with hemispherical caps.
    rings = []
    for i in range(65):
        t = (i-32)/32
        u, v, z = gate(t * 1.435, 2.355 + .227 * t*t)
        rings.append([pos(u - math.sin(angle)*.34*math.cos(j*PI/32),
                          v + math.cos(angle)*.34*math.cos(j*PI/32),
                          z + .302*math.sin(j*PI/32)) for j in range(64)])
    loft('Lintel', '273673', rings)
    for side in (-1, 1):
        pebble('273673', gate(side*1.435, 2.582), (.31, .34, .302), angle)


def garden():
    base('8de4d3')
    # A scalloped oyster opens around one pearl. Keep the centre free to roam.
    u, v = 1.09, 1.22
    for i in range(-3, 4):
        t = i*.345
        bottom = (u, v, .255)
        top = (u + 1.25*math.sin(t), v + .57*math.cos(t), .54 + 1.395*math.cos(t))
        mid = tuple((a+b)*.5 for a, b in zip(bottom, top))
        petal = pebble('669bf4' if abs(i) % 2 else '86bcff', mid, (.347, .263, math.dist(top, bottom)/2+.23))
        petal.rotation_euler = (pos(*top)-pos(*bottom)).to_track_quat('Z', 'Y').to_euler()
    pebble('4384e6', (u, v-.22, .299), (1.01, .769, .247))
    pebble('bde8ff', (u, v-.23, .435), (.942, .705, .17))
    pebble('fff3dc', (u, v-.45, .988), .526)
    hill('39bfa7', -1.26, 1.52, .60, .51, 1.41)
    hill('5ed2ad', -1.84, 1.06, .443, .49, .839)
    hill('92ddae', -.849, 1.013, .451, .434, .761)
    lotus(1.741, -.64, 1)
    lotus(-1.935, .35, .72)
    for x, y, r in ((.972, -1.198, .152), (1.362, -1.318, .103), (2.06, .237, .115)):
        pebble('fff1d2', (x, y, FLOOR + .43*r), r)


BIOMES = {scene.__name__: scene for scene in (
    sea, reef, tidepool, canopy, mushroom, geode, mesa, glacier, sanctuary,
    village.quarry, village.garden, village.shrine,
    courtyard, observatory, forge, foundry, steamworks, lantern,
)}
SIGNATURES = {
    'solana': (quarry, -.22, -1.35),
    'bonk': (shrine, -.74, -1.05),
    'usd-coin': (garden, -.48, -1.06),
}


def render(asset):
    if asset in SIGNATURES:
        designer, u, v = SIGNATURES[asset]
        out = OUTPUT / 'pawkaroo' / asset
        biome = designer.__name__
    else:
        biome = asset
        designer = BIOMES[biome]
        u, v = (-.36, -1.05)
        out = OUTPUT / 'habitats' / biome
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = camera_and_light('CYCLES', 100, sprite=True)
    sprite = scene.camera
    camera.settings(SPRITE_WIDTH * ATLAS_SCALE, 24, height=SPRITE_HEIGHT * ATLAS_SCALE)
    sky = scene.world.node_tree.nodes['Background']
    sky.inputs[0].default_value = (.86, .84, 1, 1)
    sky.inputs[1].default_value = .69
    light = bpy.data.objects['Sunlight'].data
    light.energy, light.angle, light.color = 1.25, .51, (1, .86, .73)
    softbox = bpy.data.objects['Softbox behind diorama']
    softbox.location = pos(-3.3, .56, 5)
    softbox.rotation_euler = (-softbox.location).to_track_quat('-Z', 'Y').to_euler()
    softbox.data.energy = 235
    designer()
    out.mkdir(parents=True, exist_ok=True)
    camera.shoot(str(out/'tile.png'), sprite)
    webp(out/'tile.png', 'plate')
    bake(scene, out, biome, OFFSET, FLOOR, spawn=pos(u, v)[:2], aim=(0, 0, .56), ortho=6.76)


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
    for asset in args or [*BIOMES, *SIGNATURES]:
        render(asset)
