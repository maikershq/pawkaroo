"""Bake the continuous vinyl park, including both registered central clearings.

blender -b --factory-startup --python-exit-code 1 -P scripts/blender/pawkaroo_home.py -- /tmp/home
node scripts/slice-park-terrain.mjs --home /tmp/home
"""
import math
from pathlib import Path
import sys

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import empty_camp
import park_map as p
import park_outskirts

PALETTE = {
    'meadow': ('a6d979', 'd4e994'), 'grass': ('98ca69', 'bbe57f', 'd9ed9b'),
    'fir': ('32b99a', '5ece92', '4ac8b0', '89d76d'),
    'leaf': ('88cb53', 'a4d958', '6bc969', '75d782', 'b2df61'),
    'yellowleaf': ('ffbe51', 'ffd877'), 'pinkleaf': ('ff9bb5', 'ffa78f'),
    'bark': ('a96c49', 'bb8059'), 'wood': ('d08a50', 'ecac67'),
    'trim': ('fff0cf', 'ffe8bc', 'fff3d5'), 'stone': ('e9caac', 'efdbb9', 'fbe9ca'),
    'path': ('f5ce92', 'ffe4b9'), 'asphalt': ('8d99b7', 'b4c6dc'),
    'mark': ('fff4d6',), 'river': ('47c4de', '76deef'), 'sea': ('8decdf', '83ddeb'),
    'riverbank': ('ffdeb0', 'f9c594'), 'flower': ('fff6df', 'ff8eb2', 'ffbb48', 'fff0b0', 'cb91fa'),
    'red': ('ff6552', 'f75b49', 'ff917a'), 'roof': ('66afef', '4381fb'),
    'glass': ('375283', '4d71aa'), 'fern': ('74c74a', '96d95d', '47c789'),
    'forest-floor': ('a2d579', 'b4df80', 'a0d077'), 'gold': ('ffb92a', 'ffcf49'),
    'berry': ('ff6262', 'ff8347'), 'blue': ('385bf4',), 'cream': ('ffefcd',),
    'camp-earth': ('edbc80', 'ecca8a', 'fedc9b'), 'paver': ('ffe8c7', 'ffefce', 'ffdfae', 'ffd194'),
    'camp-canvas': ('ffdb7c', 'ffb149', 'ff846e', 'e06151'),
}
RIGHT = math.atan2(16, 18)
R = p.RNG


def offset(x, y, dx, dy, angle=RIGHT):
    a, b = p.rotate(dx, dy, angle)
    return x + a, y + b


def puff(key, x, y, z, rx, ry=None, rz=None, variant=None, detail=2):
    # Batch thousands of rounded pieces by finish. The mesh remains smooth
    # even at maximum map zoom, with extra silhouette detail for larger toys.
    points, faces = p.ICOS[3 if rx > .65 else detail]
    ry, rz = ry or rx, rz or rx
    vertices = [(x + a * rx, y + b * ry, z + c * rz) for a, b, c in points]
    p.mesh(key, vertices, faces, variant, bevel=0)


def tree(x, y, h, key='leaf', z=0):
    tone = R.randrange(len(p.PALETTE[key]))
    p.frustum('bark', x, y, z, h * .09, h * .068, h * .52, sides=14)
    if key == 'fir':
        # Tall gumdrop evergreens in pairs of stacked, overlapping cushions.
        puff(key, x, y, z + .48*h, .32*h, .32*h, .30*h, tone)
        puff(key, x, y, z + .74*h, .255*h, .255*h, .40*h, tone)
        return
    puff(key, x, y, z + .79*h, .37*h, .36*h, .44*h, tone)
    for side in (-1, 1):
        cx, cy = offset(x, y, .225*h*side, -.045*h)
        puff(key, cx, cy, z + h * (.61 + side*.025), h*.28, h*.29, h*.29, tone)
    if h > 1.8 and R.random() < .34:
        for dx, dy, dz in ((-.18, -.31, .87), (.18, -.325, .73), (.13, -.26, 1.04)):
            puff('berry', *offset(x, y, h*dx, h*dy), z + h*dz, .076*h)


def bush(x, y, s, key='leaf', z=0):
    tone = R.randrange(len(p.PALETTE[key]))
    for a, b, radius in ((0, .14, .84), (-.58, -.12, .59), (.58, -.12, .63)):
        puff(key, *offset(x, y, a*s, b*s), z + .45*s, s*radius, s*radius, s*radius, tone)


def bloom(x, y, size, tone, z=.012):
    for i in range(5):
        a = i * math.tau / 5
        dx, dy = p.rotate(size*.59, 0, a)
        puff('flower', x + dx, y + dy, z + .38*size, .45*size, .45*size, .36*size, tone)
    puff('gold', x, y, z + .61*size, .44*size, .44*size, .36*size, 0)


def flowers(x, y, spread, count, z=.014, variant=None, scale=1):
    for _ in range(max(1, count // 6)):
        dx, dy = p.rotate(R.uniform(0, spread), 0, R.random()*math.tau)
        bloom(x + dx, y + dy, scale * R.uniform(.105, .17), variant if variant is not None else R.randrange(5), z)


def tuft(x, y, s, z=.012, key='grass'):
    for a, b in ((-.27, .7), (.29, .45)):
        puff(key, *offset(x, y, a*s, 0), z + s*.18, s*.29, s*.29, s*b)


class Scenery:
    """Reuse the hamlet and camp placement recipes with the Home sculpt library."""
    broadleaf = staticmethod(tree)
    fir = staticmethod(lambda x, y, h, z=0: tree(x, y, h, 'fir', z))
    tuft = staticmethod(tuft)
    bush = staticmethod(bush)
    flowers = staticmethod(flowers)
    pebble = staticmethod(puff)

    def __getattr__(self, attr):
        return getattr(p, attr)


def mushroom(x, y, h):
    puff('cream', x, y, .36*h, .33*h, .33*h, .47*h)
    puff('red', x, y, .76*h, .62*h, .62*h, .44*h, 0)
    for a in range(4):
        dx, dy = p.rotate(.38*h, 0, a*math.pi/2)
        puff('cream', x+dx, y+dy, 1.07*h, .115*h, .115*h, .091*h)


def lodge(ground):
    # A berry-shaped park keeper's cottage, with a round door and leaf stem.
    x, y = ground(192, 142)
    angle = RIGHT - .29
    def at(a, b):
        return offset(x, y, a, b, angle)
    p.frustum('cream', x, y, 0, 1.64, 1.52, 1.82, sides=56, bevel=.22)
    p.frustum('wood', x, y, .03, 1.72, 1.7, .27, sides=56, bevel=.13)
    puff('red', x, y, 1.91, 2.13, 2.13, 1.33, 0)
    for i in range(8):
        dx, dy = p.rotate(1.56, 0, i*math.tau/8)
        puff('cream', x + dx, y + dy, 2.75, .19, .19, .14)
    for i in range(5):
        dx, dy = p.rotate(.51, 0, i*math.tau/5)
        puff('leaf', x+dx, y+dy, 3.13, .52, .52, .23, 0)
    p.frustum('bark', x, y, 3.09, .16, .13, .57, sides=24, bevel=.11, bias=(.14, 0))
    p.box('blue', *at(0, -1.55), .04, .94, .36, 1.27, angle, bevel=.18)
    puff('blue', *at(0, -1.57), 1.11, .466, .21, .46)
    puff('gold', *at(.24, -1.76), .65, .098)
    for sign in (-1, 1):
        p.rod('wood', (*at(sign*.94, -1.13), .89), (*at(sign*1.11, -1.33), .89), .36, sides=32)
        p.rod('glass', (*at(sign*1.11, -1.33), .89), (*at(sign*1.15, -1.38), .89), .255, sides=32)
        bush(*at(sign*1.47, -.98), .56)
    for i in range(4):
        puff('stone', *at(.14*math.sin(3*i), -1.93 - .68*i), .045, .46, .36, .12)
    for u, v in ((133, 152), (214, 172), (229, 154)):
        bloom(*ground(u, v), .39, 0)


def landscape(project):
    ground = park_outskirts._ground(project)
    p.box('meadow', 0, 0, -.32, 220, 220, .32, bevel=0, variant=0)
    p.road(-36, 72)
    p.ribbon('riverbank', -36, 72, 405, p.river_y, lambda x: p.river_width(x)+.69, .014)
    p.ribbon('river', -36, 72, 405, p.river_y, p.river_width, .020)
    for side in (-1, 1):
        p.ribbon('sea', -36, 72, 405, lambda x: p.river_y(x) + side*(.5*p.river_width(x)-.12),
                 lambda x: .25, .024)
        for i in range(127):
            x = -34 + i*.83 + R.uniform(-.29, .29)
            y = p.river_y(x) + side*(p.river_width(x)/2 + R.uniform(-.02, .44))
            size = R.uniform(.13, .43)
            puff('stone', x, y, .084, size, size*.84, size*.64)
            if R.random() < .43:
                tuft(x+.22, y+side*.31, size*1.3, key='fern')
    p.park_frontage(project)
    lodge(ground)
    for u, v, count, rise in ((-6, 181, 6, 1.65), (266, 179, 6, -1.03),
                              (40, 628, 5, -.60), (283, 636, 5, -.65)):
        previous = None
        for i in range(count):
            x, y = ground(u + i*12.2, v + i*rise)
            p.frustum('cream', x, y, .01, .119, .119, .66, sides=18, bevel=.093)
            if previous:
                for z in (.21, .46):
                    p.rod('cream', (*previous, z), (x, y, z), .067)
            previous = x, y
    for u, v in ((179, 630), (224, 630)):
        x, y = ground(u, v)
        p.frustum('blue', x, y, 0, .107, .083, 1, sides=16)
        p.frustum('blue', x, y, 0, .19, .13, .32, sides=16, bevel=.06)
        puff('cream', x, y, 1.13, .238)
        puff('gold', x, y, 1.37, .091)


    # Map-space art direction keeps the lawn clear of canopies and the
    # crossing clear for the live cars. Flower beds register to butterflies.
    for u, v, h, species in (
        (-8, 41, 5, 'leaf'), (54, 60, 5, 'fir'), (118, 47, 4, 'leaf'),
        (169, 64, 3.1, 'fir'), (214, 47, 4.5, 'leaf'), (263, 65, 3.7, 'fir'),
        (326, 35, 4.7, 'leaf'), (385, 60, 5, 'fir'), (8, 115, 3, 'fir'),
        (66, 131, 4.1, 'leaf'), (129, 116, 3.6, 'fir'), (243, 108, 3.1, 'fir'),
        (293, 118, 3.7, 'leaf'), (342, 90, 2.8, 'fir'), (398, 125, 4, 'leaf'),
        (9, 180, 3.25, 'leaf'), (49, 176, 2.1, 'fir'), (96, 182, 2.5, 'pinkleaf'),
        (275, 168, 2.9, 'leaf'), (313, 159, 2.1, 'fir'), (369, 179, 3.9, 'fir'),
        (405, 169, 2.6, 'yellowleaf'), (19, 627, 2.3, 'fir'), (73, 627, 1.56, 'leaf'),
        (133, 632, 1.23, 'fir'), (263, 638, 1.4, 'leaf'), (345, 631, 1.68, 'fir'),
        (388, 630, 2.5, 'leaf'), (44, 698, 1.33, 'leaf'), (185, 713, 1.48, 'fir'),
        (297, 713, 1.45, 'leaf'), (367, 719, 1.7, 'fir'),
    ):
        tree(*ground(u, v), h, species)
    for side in (-1, 1):
        for v in range(238, 588, 53):
            tree(*ground(200+side*210, v), R.uniform(2.1, 2.95), R.choice(('leaf', 'fir')))
    for u in range(-5, 446, 53):
        tree(*ground(u, 794 + R.randrange(17)), R.uniform(1.5, 2.33), R.choice(('leaf', 'fir')))
    for u, v in ((42, 139), (118, 158), (254, 148), (356, 188), (95, 628), (299, 630),
                 (16, 699), (213, 713), (348, 728)):
        bush(*ground(u, v), R.uniform(.59, .93))
    for u, v in ((58, 181), (145, 164), (234, 176), (331, 186), (48, 620), (159, 632),
                 (319, 629), (98, 699), (155, 716), (279, 721), (340, 718)):
        for dx, dy, s, tone in ((-8, 2, .26, 0), (0, -1, .41, 1), (10, 4, .31, 2)):
            bloom(*ground(u+dx, v+dy), s, tone)
    for u, v in ((27, 194), (115, 191), (312, 179), (112, 630), (364, 630), (237, 710)):
        mushroom(*ground(u, v), .67)
        mushroom(*ground(u+9, v+3), .42)
    for _ in range(370):
        u, v = R.uniform(0, 400), R.uniform(0, 800)
        x, y = ground(u, v)
        if abs(y-p.road_y(x)) < 1.7 or abs(y-p.river_y(x)) < p.river_width(x)/2+.36:
            continue
        if 160 < u < 230 and 592 < v < 652:
            continue
        size = R.uniform(.055, .15)
        puff('grass', x, y, .002, size, size, .027)
        if size > .106:
            puff('grass', x+.19, y+.09, .002, size*.63, size*.63, .024)
    p.validate_lawn(project)


def finish():
    p.finish_meshes()
    p.MESHES.clear()
    for obj in bpy.context.scene.objects:
        if obj.type != 'MESH':
            continue
        if obj.modifiers:
            obj.modifiers[0].segments = 4
        elif obj.name.split('.')[0] not in ('meadow', 'asphalt', 'river', 'riverbank', 'path', 'sea'):
            obj.data.polygons.foreach_set('use_smooth', [True]*len(obj.data.polygons))
        mat = obj.data.materials[0]
        shader = mat.node_tree.nodes['Principled BSDF']
        shader.inputs['Roughness'].default_value = .58
        shader.inputs['Specular IOR Level'].default_value = .29
        for node in mat.node_tree.nodes:
            if node.type == 'BUMP':
                node.inputs['Strength'].default_value = 0


def main():
    args = sys.argv[sys.argv.index('--')+1:]
    out = Path(args[0])
    out.mkdir(exist_ok=True, parents=True)
    preview = '--preview' in args
    bpy.ops.wm.read_factory_settings(use_empty=True)
    p.PALETTE.update(empty_camp.PALETTE)
    p.PALETTE.update(PALETTE)
    p.ICOS[3] = p.ico_template(3)
    p.TEXTURED.intersection_update(('meadow', 'river', 'path'))
    R.seed(621)
    scene = p.camera_and_light('CYCLES', 50 if preview else 100)
    scene.view_settings.view_transform = 'Khronos PBR Neutral'
    scene.view_settings.look = 'None'
    scene.view_settings.exposure = .09
    sky = scene.world.node_tree.nodes['Background']
    sky.inputs[0].default_value = (.86, .9, 1, 1)
    sky.inputs[1].default_value = .63
    sun = bpy.data.lights['Sunlight']
    sun.angle = math.radians(25)
    sun.energy = 2.03
    sun.color = (1, .94, .86)
    scene.cycles.samples = 4 if preview else 9
    scene.cycles.max_bounces = 2
    scene.cycles.diffuse_bounces = 1
    scene.cycles.glossy_bounces = 1
    project = p.map_projection(scene)
    landscape(project)
    scenery = Scenery()
    if not preview:
        park_outskirts.build(scenery, project)
    finish()

    def render(name):
        scene.render.filepath = str(out / name)
        bpy.ops.render.render(write_still=True)

    if preview:
        render('preview.png')
        return
    scene.camera.data.ortho_scale = p.ORTHO_SCALE*2.5
    scene.camera.location += p.CAMERA_OFFSET.normalized()*72
    scene.camera.data.clip_end = 210
    scene.render.resolution_x = p.WIDTH*5
    scene.render.resolution_y = p.HEIGHT*2
    render('park-world.png')

    scene.camera.data.ortho_scale = p.ORTHO_SCALE
    scene.render.resolution_x = p.WIDTH
    scene.render.resolution_y = p.HEIGHT
    empty_camp.park = scenery
    R.seed(318)
    empty_camp.seedling_camp(project)
    finish()
    render('empty-camp.png')


if __name__ == '__main__':
    main()
