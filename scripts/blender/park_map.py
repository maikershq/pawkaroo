"""Bake the collector landscape and transparent habitat sprites from one camera.

Blender background usage:
    blender -b -P scripts/blender/park_map.py -- --out /tmp/zoofolio-park
    blender -b -P scripts/blender/park_map.py -- --only world --out /tmp/zoofolio-park
    blender -b -P scripts/blender/park_map.py -- --only stages --stage-out apps/web/collector/habitats

ImageMagick assembles the RGBA renders. Encode park-map.png with cwebp -q 87 -m 6
and park-tiles.png with cwebp -resize 1056 1824 -sharp_yuv -q 92 -m 6 for the overview.
The per-biome tiles for zoom are already encoded by render_atlas.
"""
import argparse
import json
import math
from pathlib import Path
import random
import subprocess
import sys

import bmesh
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[2]
WIDTH, HEIGHT = 960, 1920
MAP_WIDTH, MAP_HEIGHT = 400, 800
ORTHO_SCALE = 42.44
CAMERA_AIM = Vector((0, 0, .36))
CAMERA_OFFSET = Vector((16, -18, 19))
FLOOR = 0.075
TILE_X, TILE_Y = 5, 5.25
PARK_SITE = {'left': 14, 'top': 168, 'right': 386, 'bottom': 608}
ENTRANCE_X = 14.45
SPRITE_WIDTH, SPRITE_HEIGHT = 352, 304
SPRITE_ORIGIN_X, SPRITE_ORIGIN_Y = 176, 184
ATLAS_COLUMNS = 3
ATLAS_SCALE = 2  # Raster density only. Map placement and sprite anchors stay in logical pixels.
RNG = random.Random(211)
MESHES = {}
PALETTE = {
    'meadow': ('83ac46', 'b5cc6b'),
    'grass': ('729844', '98b651', '688d46', 'abbd59'),
    'fir': ('226e61', '2b9079', '3b9c84', '4e9f82', '6f9a68'),
    'leaf': ('59833f', '6c9b43', '85ad47', 'a0b94e', '47874e'),
    'yellowleaf': ('ac9d47', 'cab05a', 'd4bc69'),
    'pinkleaf': ('bb716e', 'd48681', 'd9958e', 'e4aa93'),
    'forest-floor': ('879f54', '96a959', 'a8b562'),
    'bark': ('725749', '896747'), 'wood': ('92674c', 'ad8161'),
    'trim': ('f6dfa9', 'f9e9c5', 'ead199'), 'wall': ('ba7757', 'cf8862', 'd68f67'),
    'masonry': ('c38c6a', 'dfa37e', 'ad7158'), 'stone': ('85857a', 'a19b89', 'b3a68e'),
    'path': ('cfbb8e', 'd8c59d'), 'asphalt': ('666f70', '838784'),
    'mark': ('e9d8b5',), 'dark': ('3d4949', '4d4848'),
    'sand': ('d7b781', 'ead2a0'), 'foam': ('cde8d6', 'e4ebd0'),
    'river': ('267ca8', '3cacc7'), 'sea': ('38a9ae', '67ccbf'),
    'riverbank': ('bcab71', 'd3bc80'),
    'flower': ('ef9148', 'e76572', 'f2bd54', 'f3e8a7', '8763a4'),
    'red': ('af563f', 'c76c51', 'd38d5e'),
    'slate': ('465d5b', '6c7871', '899484'),
    'quarry': ('927c8c', 'ab92a4'), 'ore': ('a299bd', 'b7aacc', 'c6afce', '817798'),
    'garden': ('7b9b52', '99b771'), 'plantbed': ('81734e', '957e54'),
    'courtyard': ('c6ad92', 'dfc6a8'), 'paver': ('d2beab', 'ddc9b5', 'e8d4b8', 'cdb8a2'),
    'forge': ('8e705e', 'ad8769'), 'clinker': ('786963', '92796d', 'a8907d'),
    'ember': ('e8884a', 'ed9b52', 'f7bb67'), 'gold': ('e4b46a', 'f2cb85'),
    'shrine': ('a6a583', 'c5b899'), 'shrinepaver': ('9b9d8c', 'afae9b', 'bab5a0'),
    'shrineroof': ('446f67', '62847a', '537973'),
    'roof': ('778e7b', '8b9b81'), 'van': ('cd894c', 'e5aa65'),
    'glass': ('669291', 'a3c4b8'), 'white': ('eadbc3', 'f7e7c9'),
    'geode': ('45405d', '695475'), 'crystal': ('6d56a3', '9c77d1', 'c5a5ec', '83d2d7'),
    'geode-light': ('a7faee', 'dfc5fa'),
    'mesa': ('c98452', 'e2a76e'), 'sandstone': ('a95743', 'c57653', 'df9b66', 'f5bd84'),
    'cactus': ('487f61', '78a053', 'a1bb70'),
    'reef': ('50b9b1', '81dacc'), 'coral': ('e46b72', 'f78c79', 'eeab82', 'b26cac'),
    'kelp': ('428979', '5fac96', '79c4a4'),
    'tidepool': ('796c91', 'a99ab3'), 'tidal-water': ('437299', '5696ab'),
    'pearl': ('f8d3c7', 'fff3d4'), 'shell': ('aa7d9d', 'd4a9b5', 'edc4bc'),
    'canopy': ('4e8058', '78a96b'), 'fern': ('3e9363', '70b570', 'a0c876'),
    'mushroom': ('75616f', 'aa8b8b'), 'spore': ('ffe5b1', 'ffeacd'),
    'mushroom-cap': ('bb5369', 'd06b80', 'df8c99', 'a66391'),
    'observatory': ('576879', '8197a0'), 'midnight': ('354866', '4c617d', '63798d'),
    'brass': ('b88742', 'e0bb6c', 'f4ce80'),
    'sanctuary': ('b5b39a', 'd7cdb1'), 'lotus-water': ('5caca5', '86c8bc'),
    'lotus-leaf': ('589068', '74ab79', '9bc892'), 'lotus-petal': ('d5819f', 'e9a1b6', 'f7c4c9'),
    'foundry': ('725650', '94716a'), 'copper': ('a3573f', 'c47251', 'e09a70'),
    'molten': ('ff9842', 'ffc770'),
    'steamworks': ('758579', '9eaa8c'), 'enamel': ('618877', '8caf95', 'abbc91'),
    'steam': ('d9e2cd', 'e4ecdd'),
    'lantern': ('977a6e', 'b89682'), 'paper-light': ('ffc481', 'ffe3a2'),
    'glacier': ('899fb0', 'b2c4cb'), 'ice': ('70a0b7', '99cad9', 'c2dde4', 'deeae9'),
    'snow': ('cddbe0', 'dee6e4', 'ebeee7'),
}
TEXTURED = {
    'meadow', 'river', 'sea', 'quarry', 'garden', 'courtyard', 'forge', 'shrine',
    'sand', 'riverbank', 'path', 'geode', 'mesa', 'reef', 'tidepool', 'tidal-water',
    'canopy', 'mushroom', 'observatory', 'sanctuary', 'lotus-water', 'foundry',
    'steamworks', 'lantern', 'glacier',
}
WATER = {'river', 'sea', 'reef', 'tidal-water', 'lotus-water'}
EMISSIVE = {'geode-light': .84, 'spore': .52, 'paper-light': 1.1, 'molten': 2.2,
            'pearl': .12, 'ember': .72}


def srgb(code):
    channels = [int(code[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(value / 12.92 if value < .04045 else ((value + .055) / 1.055) ** 2.4
                 for value in channels) + (1,)


def surface_finish(mat, key, shader, coordinates, noise):
    """Small-scale relief is baked into the colour plate, never the walkable height field."""
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    if key in {'gold', 'brass', 'copper', 'dark'}:
        shader.inputs['Metallic'].default_value = .64 if key != 'dark' else .38
        shader.inputs['Roughness'].default_value = .32
    elif key in {'crystal', 'ice', 'glass', 'pearl', 'geode-light', 'enamel'}:
        shader.inputs['Roughness'].default_value = .23
        shader.inputs['Coat Weight'].default_value = .43
    elif key in {'flower', 'pinkleaf', 'leaf', 'fern', 'mushroom-cap', 'lotus-petal', 'coral'}:
        shader.inputs['Roughness'].default_value = .53
        shader.inputs['Sheen Weight'].default_value = .18
    if key in WATER:
        # Distort a cellular pattern to suggest light refracting across the pool bed.
        offset = nodes.new('ShaderNodeVectorMath')
        offset.operation = 'MULTIPLY_ADD'
        links.new(noise.outputs['Color'], offset.inputs[0])
        offset.inputs[1].default_value = (.58, .58, 0)
        links.new(coordinates.outputs['Object'], offset.inputs[2])
        caustics = nodes.new('ShaderNodeTexVoronoi')
        caustics.voronoi_dimensions = '2D'
        caustics.feature = 'DISTANCE_TO_EDGE'
        caustics.inputs['Scale'].default_value = 3.2
        links.new(offset.outputs[0], caustics.inputs['Vector'])
        glow = nodes.new('ShaderNodeValToRGB')
        glow.color_ramp.elements[0].color = (.17, .30, .23, 1)
        glow.color_ramp.elements[1].color = (0, 0, 0, 1)
        glow.color_ramp.elements[1].position = .066
        links.new(caustics.outputs['Distance'], glow.inputs[0])
        links.new(glow.outputs[0], shader.inputs['Emission Color'])
        shader.inputs['Emission Strength'].default_value = .44
        shader.inputs['Roughness'].default_value = .24
        return
    if key not in TEXTURED | {'stone', 'ore', 'slate', 'sandstone', 'bark', 'wood', 'plantbed',
                              'masonry', 'trim', 'clinker', 'shrinepaver', 'paver', 'snow', 'wall'}:
        return
    grain = nodes.new('ShaderNodeTexNoise')
    grain.inputs['Scale'].default_value = 31
    grain.inputs['Detail'].default_value = 2
    coord = nodes.new('ShaderNodeTexCoord').outputs['Object']
    if key in {'wood', 'bark'}:
        stretch = nodes.new('ShaderNodeVectorMath')
        stretch.operation = 'MULTIPLY'
        stretch.inputs[1].default_value = (.11, 1, 1) if key == 'wood' else (1, 1, .12)
        links.new(coord, stretch.inputs[0])
        coord = stretch.outputs[0]
    links.new(coord, grain.inputs[0])
    relief = nodes.new('ShaderNodeBump')
    relief.inputs['Strength'].default_value = .21
    relief.inputs['Distance'].default_value = .014
    links.new(grain.outputs['Fac'], relief.inputs['Height'])
    normal = shader.inputs['Normal']
    if normal.is_linked:
        links.new(normal.links[0].from_socket, relief.inputs['Normal'])
    links.new(relief.outputs[0], normal)


def material(key, variant, habitat=False):
    color = PALETTE[key][variant]
    mat = bpy.data.materials.new(f'{key}.{variant}')
    mat.diffuse_color = srgb(color)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    shader = nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = srgb(color)
    shader.inputs['Roughness'].default_value = .79
    if key in EMISSIVE:
        shader.inputs['Emission Color'].default_value = srgb(color)
        shader.inputs['Emission Strength'].default_value = EMISSIVE[key]
    coordinates = noise = None
    if key in TEXTURED:
        links = mat.node_tree.links
        coordinates = nodes.new('ShaderNodeTexCoord')
        noise = nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 1.4 if key in WATER else 2.7
        noise.inputs['Detail'].default_value = 2.5
        links.new(coordinates.outputs['Object'], noise.inputs['Vector'])
        ramp = nodes.new('ShaderNodeValToRGB')
        ramp.color_ramp.elements[0].position = .12
        ramp.color_ramp.elements[0].color = srgb(PALETTE[key][0])
        ramp.color_ramp.elements[1].position = .83
        ramp.color_ramp.elements[1].color = srgb(PALETTE[key][-1])
        links.new(noise.outputs['Fac'], ramp.inputs[0])
        links.new(ramp.outputs['Color'], shader.inputs['Base Color'])
        bump = nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = .11
        bump.inputs['Distance'].default_value = .14
        links.new(noise.outputs['Fac'], bump.inputs['Height'])
        links.new(bump.outputs['Normal'], shader.inputs['Normal'])
        if key == 'meadow':
            terrain = nodes.new('ShaderNodeTexNoise')
            terrain.inputs['Scale'].default_value = .16
            terrain.inputs['Detail'].default_value = 2
            links.new(coordinates.outputs['Object'], terrain.inputs['Vector'])
            links.new(terrain.outputs['Fac'], ramp.inputs[0])
            bump.inputs['Strength'].default_value = .075
    if key in WATER:
        shader.inputs['Roughness'].default_value = .37
        shader.inputs['Specular IOR Level'].default_value = .32
    if habitat:
        surface_finish(mat, key, shader, coordinates, noise)
    return mat


def mesh(key, verts, faces, variant=None, bevel=0):
    if variant is None:
        variant = RNG.randrange(len(PALETTE[key]))
    points, polygons = MESHES.setdefault((key, variant, bevel), ([], []))
    offset = len(points)
    points.extend(verts)
    polygons.extend(tuple(offset + k for k in face) for face in faces)


def finish_meshes(habitat=False, detail=False):
    materials = {}
    for (key, variant, bevel), (vertices, faces) in MESHES.items():
        name = f'{key}.{variant}.{bevel:g}'
        data = bpy.data.meshes.new(name)
        data.from_pydata(vertices, [], faces)
        data.update()
        obj = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(obj)
        if detail:
            obj['decoration'] = True
        if (key, variant) not in materials:
            materials[key, variant] = material(key, variant, habitat)
        data.materials.append(materials[key, variant])
        if bevel:
            edge = obj.modifiers.new('Rounded clay edges', 'BEVEL')
            edge.width = bevel
            edge.segments = 4 if habitat else 2
            edge.harden_normals = True
            normals = obj.modifiers.new('Face normals', 'WEIGHTED_NORMAL')
            normals.keep_sharp = True


def rotate(x, y, angle):
    return (x * math.cos(angle) - y * math.sin(angle),
            x * math.sin(angle) + y * math.cos(angle))


def box(key, x, y, z, width, length, height, angle=0, variant=None, bevel=.035):
    verts = []
    for layer in (0, height):
        for dx, dy in ((-width / 2, -length / 2), (width / 2, -length / 2),
                       (width / 2, length / 2), (-width / 2, length / 2)):
            rx, ry = rotate(dx, dy, angle)
            verts.append((x + rx, y + ry, z + layer))
    mesh(key, verts, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5),
                      (2, 3, 7, 6), (3, 0, 4, 7)], variant, bevel)


def frustum(key, x, y, z, r0, r1, height, sides=10, angle=0, variant=None, bias=(0, 0), bevel=0):
    verts = []
    for step, radius in enumerate((r0, r1)):
        for i in range(sides):
            direction = angle + math.tau * i / sides
            verts.append((x + radius * math.cos(direction) + step * bias[0],
                          y + radius * math.sin(direction) + step * bias[1], z + height * step))
    faces = [tuple(reversed(range(sides))), tuple(range(sides, sides * 2))]
    for i in range(sides):
        n = (i + 1) % sides
        faces.append((i, n, n + sides, i + sides))
    mesh(key, verts, faces, variant, bevel)


def ico_template(subdivisions):
    data = bmesh.new()
    bmesh.ops.create_icosphere(data, subdivisions=subdivisions, radius=1)
    data.verts.index_update()
    points = [tuple(v.co) for v in data.verts]
    faces = [tuple(v.index for v in face.verts) for face in data.faces]
    data.free()
    return points, faces


def pebble(key, x, y, z, rx, ry, rz, variant=None, detail=1):
    points, faces = ICOS[detail]
    angle = RNG.random() * math.tau
    verts = []
    for ux, uy, uz in points:
        dx, dy = rotate(ux * rx, uy * ry, angle)
        verts.append((x + dx, y + dy, z + uz * rz))
    mesh(key, verts, faces, variant)


def line(key, a, b, width, height, variant=None, bevel=.015):
    x, y, z = a
    nx, ny, _ = b
    box(key, (x + nx) / 2, (y + ny) / 2, z, math.hypot(nx - x, ny - y), width,
        height, math.atan2(ny - y, nx - x), variant, bevel)


def tuft(x, y, s, z=.012, key='grass'):
    verts = []
    for i in range(4):
        angle = RNG.uniform(0, math.tau)
        dx, dy = rotate(s * .32, 0, angle)
        ox, oy = rotate(0, s * .12, angle)
        verts.extend([(x + dx - ox, y + dy - oy, z), (x + dx + ox, y + dy + oy, z),
                      (x + dx * 1.8, y + dy * 1.8, z + s * RNG.uniform(.6, 1.4))])
    mesh(key, verts, [(0, 1, 2), (3, 4, 5), (6, 7, 8), (9, 10, 11)])


def broadleaf(x, y, h, key='leaf', z=0):
    frustum('bark', x, y, z, h * .09, h * .055, h * .62, sides=7, bias=(h * .06, 0))
    pebble(key, x + h * .05, y, z + h * .75, h * .41, h * .4, h * .41, detail=2)
    for angle in (.18, 2.27, 4.37):
        r = h * RNG.uniform(.15, .29)
        dx, dy = rotate(r, 0, angle)
        pebble(key, x + dx, y + dy, z + h * RNG.uniform(.59, .87),
               h * .25, h * .25, h * .28, detail=2)


def fir(x, y, h, z=0):
    frustum('bark', x, y, z, h * .066, h * .031, h * .48, sides=7)
    for idx, (base, radius, height) in enumerate(((.22, .29, .47), (.40, .245, .45),
                                                  (.58, .195, .4), (.75, .125, .32))):
        angle = RNG.uniform(-.35, .35)
        frustum('fir', x, y, z + h * base, h * radius, h * .021, h * height,
                sides=7, angle=angle, variant=idx, bias=(h * .04, 0))


def bush(x, y, s, key='leaf', z=0):
    for dx, dy, scale in ((0, 0, 1), (.59, .11, .68), (-.55, .25, .6)):
        pebble(key, x + dx * s, y + dy * s, z + s * .31, s * scale, s * scale,
               s * scale * .76, detail=2)


def flowers(x, y, spread, count, z=FLOOR, variant=None, scale=1):
    for _ in range(count):
        dx, dy = rotate(RNG.uniform(0, spread), 0, RNG.random() * math.tau)
        size = scale * RNG.uniform(.035, .063)
        tuft(x + dx, y + dy, size, z)
        pebble('flower', x + dx, y + dy, z + size * 1.28, size, size, size * .72,
               variant=variant)


def bench(x, y, angle=0, z=FLOOR):
    for dx in (-.28, .28):
        xx, yy = rotate(dx, 0, angle)
        box('bark', x + xx, y + yy, z, .065, .29, .14, angle, bevel=.012)
    box('wood', x, y, z + .14, .75, .28, .07, angle, bevel=.018)
    xx, yy = rotate(0, .13, angle)
    box('wood', x + xx, y + yy, z + .25, .75, .055, .15, angle, bevel=.012)


def barrel(x, y, z=FLOOR):
    frustum('wood', x, y, z, .143, .16, .17, sides=10)
    frustum('wood', x, y, z + .17, .16, .143, .17, sides=10)
    for height in (.06, .25):
        frustum('dark', x, y, z + height, .157, .157, .034, sides=10)


def tiles(key, x, y, width, length, n_cols, n_rows, z=FLOOR, gap=.027):
    dx, dy = width / n_cols, length / n_rows
    for i in range(n_cols):
        for j in range(n_rows):
            box(key, x - width / 2 + dx * (i + .5), y - length / 2 + dy * (j + .5),
                z, dx - gap, dy - gap, .035, bevel=.012)


def ripple(x, y, z, length, angle=0, key='foam'):
    xs = [-.5, -.31, .09, .43, .5, .08, -.34]
    ys = [-.012, .012, .025, 0, -.006, -.012, -.018]
    points = []
    for dx, dy in zip(xs, ys):
        rx, ry = rotate(dx * length, dy * length, angle)
        points.append((x + rx, y + ry, z))
    mesh(key, points, [tuple(reversed(range(7)))])


def island(key, x, y, z, rx, ry, count=18, angle=0, phase=0):
    vertices = [(x, y, z)]
    for i in range(count):
        theta = math.tau * i / count
        mix = 1 + .11 * math.sin(3 * theta + phase) + .065 * math.cos(5 * theta - phase)
        dx, dy = rotate(math.cos(theta) * rx * mix, math.sin(theta) * ry * mix, angle)
        vertices.append((x + dx, y + dy, z))
    mesh(key, vertices, [(0, i + 1, (i + 1) % count + 1) for i in range(count)])


def tile_shell(biome):
    """Keep the floor and half-wall surfaces inside a shared rectangular footprint."""
    # The floor overlaps the inside of the walls while their outside faces
    # define the full plot dimensions.
    box(biome, 0, 0, 0, TILE_X - .13, TILE_Y - .13, FLOOR, variant=0, bevel=0)
    for z, width, height, key in ((0, .125, .388, 'wall'), (.388, .155, .098, 'trim')):
        inset = .012 if key == 'wall' else 0
        # Split the coping and masonry at the plot boundary. Two plots line up
        # as one wall whose width is twice that of an exposed edge.
        for side in (-1, 1):
            box(key, 0, side * (TILE_Y - width - inset) / 2, z, TILE_X - 2 * inset, width - inset, height,
                variant=1, bevel=.011)
            box(key, side * (TILE_X - width - inset) / 2, 0, z, width - inset, TILE_Y - 2 * width, height,
                variant=1, bevel=.011)

    for x in (-TILE_X / 2 + .102, TILE_X / 2 - .102):
        for y in (-TILE_Y / 2 + .102, TILE_Y / 2 - .102):
            box('wall', x, y, .023, .174, .174, .421, variant=1, bevel=.015)
            box('trim', x, y, .439, .174, .174, .079, variant=1, bevel=.016)

    for i in range(-3, 4):
        for side in (-1, 1):
            box('masonry', i * .63, side * (TILE_Y / 2 - .128), .16, .29, .026,
                .077, bevel=.008)
            box('masonry', side * (TILE_X / 2 - .128), i * .67, .16, .026, .29,
                .077, bevel=.008)

    # A recessed wooden plinth under the rim, with brass pins on the coping.
    # Keep every new edge inside the footprint so adjacent plots still abut.
    for angle, span, across in ((0, TILE_X, TILE_Y), (math.pi / 2, TILE_Y, TILE_X)):
        for side in (-1, 1):
            for z, height, key in ((.015, .062, 'bark'), (.315, .049, 'wood')):
                px, py = rotate(0, side * (across / 2 - .074), angle)
                box(key, px, py, z, span - .055, .148, height, angle, variant=0, bevel=.012)
            for i in range(-4, 5):
                px, py = rotate(i * (span - .21) / 8, side * (across / 2 - .08), angle)
                frustum('brass', px, py, .482 if abs(i) < 4 else .515, .032, .027,
                        .013, sides=8, variant=1, bevel=.004)


def quarry(x, y):
    for dx, dy, width, height in ((-1.42, 1.4, .75, 1.85), (-.6, 1.55, .65, 1.37),
                                  (-1.75, .69, .58, 1.23), (-.85, .83, .68, 1.03)):
        frustum('ore', x + dx, y + dy, FLOOR, width, width * .59, height * .78,
                sides=5, angle=dx, bias=(.07, .05))
        frustum('ore', x + dx + .07, y + dy + .05, FLOOR + height * .78,
                width * .59, .04, height * .22, sides=5, angle=dx, bias=(.13, -.09))
    for dx, dy, scale in ((1.2, 1.47, .6), (1.58, .62, .39), (-1.57, -.72, .39),
                          (1.63, -1.6, .43), (.44, 1.43, .47), (-1.02, .44, .48),
                          (.24, -.77, .35), (-.86, -1.47, .38)):
        pebble('stone', x + dx, y + dy, FLOOR + scale * .46, scale, scale * .9, scale * .85)
        for _ in range(4):
            px, py = rotate(scale * RNG.uniform(.5, 1.3), 0, RNG.random() * math.tau)
            pebble('ore', x + dx + px, y + dy + py, FLOOR + .06, .14, .13, .13)
    # Rails on closely spaced sleepers and a tipped quarry cart.
    for i in range(9):
        box('wood', x + .56, y - 1.92 + i * .29, FLOOR, .71, .105, .055, bevel=.009)
    for dx in (.34, .79):
        box('dark', x + dx, y - .74, FLOOR + .048, .052, 2.48, .055, bevel=.011)
    box('wood', x + .56, y - .73, FLOOR + .13, .59, .72, .22, angle=-.1)
    box('dark', x + .56, y - .73, FLOOR + .32, .53, .64, .06, angle=-.1)
    for i in range(7):
        pebble('ore', x + .56 + RNG.uniform(-.2, .2), y - .73 + RNG.uniform(-.22, .22),
               FLOOR + .41, .124, .11, .12)
    barrel(x - 1.4, y - 1.83)
    for _ in range(27):
        px, py = x + RNG.uniform(-2.2, 2.2), y + RNG.uniform(-2.2, 2.2)
        tuft(px, py, RNG.uniform(.07, .14), FLOOR)


def quarry_details(x, y):
    for side in (-1, 1):
        for offset in (-.22, .22):
            a = (x + .56 + side * .25, y - .73 + offset, FLOOR + .156)
            b = (a[0] + side * .079, a[1], a[2])
            rod('dark', a, b, .101, sides=14)
            rod('brass', b, (b[0] + side * .014, b[1], b[2]), .042, sides=10)
    for dx, dy in ((-1.6, -.69), (1.29, 1.52), (-1.25, .48), (1.72, -1.65)):
        flecks('ore', x + dx, y + dy, .56, .52, 16, .049)
        shard('crystal', x + dx - .22, y + dy - .15, FLOOR, .104, .39, lean=(-.09, -.04))
        shard('ore', x + dx - .09, y + dy - .27, FLOOR, .077, .32, lean=(.04, -.04))


def sea(x, y):
    island('sand', x + .02, y - .03, FLOOR + .011, 2.17, 1.98, angle=-.25, phase=2)
    island('foam', x + .1, y - .41, FLOOR + .019, 1.84, 1.31, angle=-.28, phase=2)
    island('sea', x + .1, y - .42, FLOOR + .022, 1.75, 1.23, angle=-.28, phase=2)
    lx, ly = x - 1.16, y + .93
    frustum('stone', lx, ly, FLOOR, .69, .54, .23, sides=10, bevel=.023)
    for i, key in enumerate(('white', 'red', 'white', 'red')):
        frustum(key, lx, ly, FLOOR + .2 + i * .32, .39 - i * .033, .357 - i * .033,
                .32, sides=12, bevel=.016)
    frustum('trim', lx, ly, FLOOR + 1.48, .42, .42, .11, sides=12, bevel=.025)
    frustum('glass', lx, ly, FLOOR + 1.57, .272, .272, .37, sides=9)
    for i in range(8):
        dx, dy = rotate(.274, 0, i * math.tau / 8)
        frustum('white', lx + dx, ly + dy, FLOOR + 1.57, .036, .031, .37, sides=5)
    frustum('red', lx, ly, FLOOR + 1.92, .4, .05, .26, sides=12, bevel=.03)
    pebble('dark', lx, ly, FLOOR + 2.19, .069, .069, .085)
    box('dark', lx + .111, ly - .364, FLOOR + .22, .15, .07, .29, bevel=.032)
    for dx, dy, size in ((1.32, 1.31, .31), (1.7, .85, .37), (1.49, .85, .27), (-1.6, -.64, .19),
                         (1.73, -.53, .24), (-1.51, -1.07, .24), (-.44, 1.66, .23)):
        pebble('stone', x + dx, y + dy, FLOOR + size * .51, size, size, size * .8)
    for dx, dy, reach in ((-.7, -.62, .38), (-.12, -.87, .28), (.76, -.81, .55),
                          (.74, -.33, .45), (-.16, -.26, .68), (-.43, .22, .42),
                          (.27, .33, .48), (1.17, -.50, .26)):
        ripple(x + dx, y + dy, FLOOR + .028, reach, -.23)
    dx, dy = x + .96, y - 1.65
    box('wood', dx, dy, FLOOR + .11, 1.06, 1.09, .08, .2, bevel=.02)
    for sx in (-.41, .41):
        for sy in (-.43, .43):
            px, py = rotate(sx, sy, .2)
            frustum('bark', dx + px, dy + py, FLOOR, .072, .065, .17, sides=7)
    for i in range(4):
        px, py = rotate(0, (i - 1.5) * .20, .2)
        box('trim', dx + px, dy + py, FLOOR + .190, .94, .012, .008, .2, bevel=0)
    for px, py in ((.42, 1.55), (1.44, 1.58), (-1.72, .31), (-1.61, -1.6)):
        bush(x + px, y + py, .21, z=FLOOR)
        tuft(x + px + .17, y + py - .19, .15, FLOOR)


def sea_details(x, y):
    lx, ly = x - 1.16, y + .93
    dx, dy = x + .96, y - 1.65
    band('brass', lx, ly, FLOOR + 1.74, .40, .40, .023, .025)
    for i in range(12):
        px, py = rotate(.39, 0, math.tau * i / 12)
        frustum('brass', lx + px, ly + py, FLOOR + 1.58, .013, .013, .17, sides=6)
    for sx in (-.42, .42):
        for sy in (-.41, -.20, 0, .20, .41):
            px, py = rotate(sx, sy, .2)
            frustum('dark', dx + px, dy + py, FLOOR + .188, .014, .014, .006, sides=8)
    for px, py in ((1.39, .87), (-1.44, -.72), (-.34, 1.53)):
        flecks('pearl', x + px, y + py, .4, .37, 13, .048)


def garden(x, y):
    box('sand', x, y, FLOOR, .63, 4.3, .025, bevel=.025)
    box('sand', x, y, FLOOR + .001, 4.32, .64, .025, bevel=.025)
    for cx, cy, hue in ((-1.25, 1.27, 4), (1.24, 1.29, 1), (-1.23, -1.27, 2), (1.25, -1.26, 3)):
        for strip in (-.43, .43):
            box('masonry', x + cx + strip, y + cy, FLOOR, .70, 1.82, .11, bevel=.055)
            box('plantbed', x + cx + strip, y + cy, FLOOR + .106, .59, 1.68, .035, bevel=.023)
            for i in range(5):
                for offset in (-.13, .13):
                    fx = x + cx + strip + offset + RNG.uniform(-.04, .04)
                    fy = y + cy + (i - 2) * .29 + RNG.uniform(-.03, .03)
                    tuft(fx, fy, .094, FLOOR + .125)
                    # Preserve the seeded arrangement while replacing the single bud
                    # with a corolla, a stalk and two leaves above the soil.
                    phase = RNG.random() * math.tau
                    frustum('leaf', fx, fy, FLOOR + .136, .014, .012, .16, variant=0)
                    for j in range(6):
                        theta = phase + j * math.tau / 6
                        dx, dy = rotate(.065, 0, theta)
                        rod('flower', (fx, fy, FLOOR + .282),
                            (fx + dx, fy + dy, FLOOR + .311), .024, .044, sides=8, variant=hue)
                        if j in (0, 3):
                            rod('leaf', (fx, fy, FLOOR + .157),
                                (fx + dx * 1.5, fy + dy * 1.5, FLOOR + .224),
                                .036, .005, sides=5, variant=j)
                    pebble('gold', fx, fy, FLOOR + .324, .027, .027, .025)
    # Trellis across the path behind the crossing.
    for side in (-.48, .48):
        box('bark', x + side, y + .55, FLOOR, .104, .11, .95, bevel=.022)
        box('wood', x + side, y + .55, FLOOR + .86, .12, .73, .09, bevel=.02)
    for notch in (-.24, -.08, .08, .24):
        box('wood', x, y + .55 + notch, FLOOR + .95, 1.27, .071, .07, bevel=.018)
    for i in range(7):
        fx, fy = x + .45 - .15 * i, y + .59 + RNG.uniform(-.18, .18)
        pebble('leaf', fx, fy, FLOOR + 1.05, .25, .23, .15, detail=2)
        pebble('flower', fx + .045, fy - .04, FLOOR + 1.17, .082, .08, .045, variant=1)
    bench(x + 1.9, y + .01, math.pi / 2)
    for xx, yy in ((x - 1.96, y), (x + 1.99, y + 1.99), (x - 2, y + 1.99)):
        bush(xx, yy, .22, z=FLOOR)


def fountain(x, y):
    frustum('masonry', x, y, FLOOR, .92, .95, .18, sides=12, bevel=.035)
    frustum('sea', x, y, FLOOR + .186, .81, .81, .012, sides=12)
    for i in range(14):
        angle = math.tau * i / 14
        dx, dy = rotate(.84, 0, angle)
        box('trim', x + dx, y + dy, FLOOR + .15, .15, .36, .12, angle, bevel=.031)
    frustum('trim', x, y, FLOOR + .18, .24, .12, .53, sides=9, bevel=.025)
    frustum('white', x, y, FLOOR + .62, .13, .3, .16, sides=10, bevel=.02)
    frustum('sea', x, y, FLOOR + .773, .252, .252, .012, sides=12)
    frustum('trim', x, y, FLOOR + .78, .076, .067, .22, sides=8)
    pebble('foam', x, y, FLOOR + 1.0, .106, .105, .093, detail=2)
    for angle in (.2, 1.8, 3.3, 4.9):
        for i in range(4):
            dx, dy = rotate(.26 + i * .068, 0, angle)
            pebble('foam', x + dx, y + dy, FLOOR + .73 - i * .11, .04, .043, .06)


def courtyard(x, y):
    tiles('paver', x, y, 4.64, 4.89, 8, 9)
    fountain(x - .18, y - .22)
    for dx in (-1.82, -1.02, -.22, .58):
        box('masonry', x + dx, y + 1.7, FLOOR, .33, .34, .13, bevel=.025)
        frustum('trim', x + dx, y + 1.7, FLOOR + .13, .116, .091, .91, sides=8, bevel=.021)
        box('trim', x + dx, y + 1.7, FLOOR + .94, .26, .24, .14)
    box('trim', x - .63, y + 1.7, FLOOR + 1.055, 2.97, .44, .13, bevel=.028)
    box('red', x - .63, y + 1.7, FLOOR + 1.184, 3.05, .47, .093, bevel=.026)
    for dx, dy, s in ((1.53, 1.54, .64), (1.79, 1.16, .42), (-1.96, -.87, .44), (1.87, -1.65, .44)):
        frustum('red', x + dx, y + dy, FLOOR, s * .37, s * .49, .25, sides=8, bevel=.023)
        bush(x + dx, y + dy, s * .44, z=FLOOR + .28)
    bench(x + 1.56, y + .17, math.pi / 2)
    bench(x - 1.36, y - 1.53, -.16)
    for dx, dy in ((1.73, -.74), (-1.88, 1.28), (-1.88, -1.8), (.91, -1.87)):
        flowers(x + dx, y + dy, .17, 4, FLOOR + .04)


def forge(x, y):
    tiles('clinker', x, y, 4.62, 4.85, 6, 7, gap=.055)
    fx, fy = x - .88, y + .89
    box('stone', fx, fy, FLOOR, 2.14, 1.53, .20, bevel=.08)
    box('red', fx, fy + .22, FLOOR + .2, 1.83, .89, .78, bevel=.06)
    for side in (-.72, .72):
        box('masonry', fx + side, fy - .44, FLOOR + .17, .4, .55, .82, bevel=.05)
    box('dark', fx, fy - .26, FLOOR + .24, 1.13, .107, .55, bevel=.045)
    box('red', fx, fy - .10, FLOOR + .965, 1.98, .93, .26, bevel=.06)
    box('clinker', fx, fy - .10, FLOOR + 1.18, 2.05, .99, .11, bevel=.038)
    for i in range(4):
        box('masonry', fx - .18, fy + .04, FLOOR + 1.27 + i * .205, .71 - i * .033,
            .66 - i * .033, .209, variant=i % 3, bevel=.027)
    box('clinker', fx - .18, fy + .04, FLOOR + 2.083, .84, .77, .14, bevel=.048)
    box('dark', fx - .18, fy + .04, FLOOR + 2.205, .45, .39, .03, bevel=.025)
    for _ in range(18):
        dx, dy = RNG.uniform(-.5, .5), RNG.uniform(-.62, -.37)
        pebble('ember', fx + dx, fy + dy, FLOOR + RNG.uniform(.25, .41), .11, .115, .12)
    for i, (dx, dy, scale) in enumerate(((-1.44, -1.53, .58), (-.84, -1.45, .48), (-.45, -1.66, .32))):
        island('dark', x + dx, y + dy, FLOOR + .046 + i * .001, scale, scale * .62)
        island('ember', x + dx, y + dy, FLOOR + .052 + i * .001, scale * .81, scale * .48)
    ax, ay = x + .91, y - .65
    box('masonry', ax, ay, FLOOR, .64, .61, .22, bevel=.051)
    box('dark', ax, ay, FLOOR + .19, .40, .37, .25, bevel=.035)
    box('dark', ax, ay, FLOOR + .43, .80, .34, .15, bevel=.048)
    pebble('dark', ax + .41, ay, FLOOR + .52, .23, .16, .083)
    for bx, by in ((1.59, 1.39), (1.88, 1.19)):
        barrel(x + bx, y + by)
    for i in range(7):
        box('gold', x + 1.52 + RNG.uniform(-.2, .26), y - 1.72 + RNG.uniform(-.24, .23),
            FLOOR + .055 + i * .013, .31, .21, .085, RNG.uniform(-.43, .43), bevel=.026)


def shrine(x, y):
    tiles('shrinepaver', x, y - .39, 1.48, 3.87, 3, 8, gap=.038)
    for dx, dy, size in ((-1.5, .97, .69), (1.53, 1.0, .63), (-1.71, -.47, .48),
                          (1.81, -.72, .49), (-1.72, -1.61, .39)):
        bush(x + dx, y + dy, size * .5, z=FLOOR)
        pebble('stone', x + dx - .2, y + dy - .39, FLOOR + .1, size * .41, size * .32, .16)
    broadleaf(x + 1.58, y + 1.34, 1.64, 'pinkleaf', FLOOR)
    for dx in (-.72, .72):
        frustum('stone', x + dx, y - .27, FLOOR, .181, .166, .21, sides=8, bevel=.027)
        frustum('red', x + dx, y - .27, FLOOR + .12, .125, .107, 1.33, sides=9, bevel=.026)
    box('red', x, y - .27, FLOOR + .97, 1.94, .17, .105, bevel=.029)
    box('red', x, y - .27, FLOOR + 1.32, 2.15, .25, .146, bevel=.032)
    line('shrineroof', (x - 1.20, y - .27, FLOOR + 1.46),
         (x + 1.20, y - .27, FLOOR + 1.46), .32, .102, bevel=.040)
    for dx in (-1.15, 1.15):
        box('shrineroof', x + dx, y - .27, FLOOR + 1.47, .35, .33, .18, bevel=.055)
    sx, sy = x - .07, y + 1.3
    box('stone', sx, sy, FLOOR, 1.82, 1.24, .17, bevel=.048)
    box('trim', sx, sy, FLOOR + .17, 1.45, 1.09, .53, bevel=.038)
    box('wood', sx, sy - .547, FLOOR + .22, .62, .068, .47, bevel=.025)
    gable('shrineroof', sx, sy, FLOOR + .692, 1.82, 1.44, .48, bevel=.043)
    box('shrineroof', sx, sy, FLOOR + 1.145, 1.95, .12, .105, bevel=.042)
    for dx in (-1.06, 1.06):
        lx, ly = x + dx, y - 1.27
        frustum('stone', lx, ly, FLOOR, .151, .118, .44, sides=8, bevel=.018)
        box('gold', lx, ly, FLOOR + .405, .20, .20, .22)
        frustum('shrineroof', lx, ly, FLOOR + .60, .198, .049, .16, sides=4, angle=math.pi / 4)
    for _ in range(31):
        px, py = x + RNG.uniform(-2.03, 2.03), y + RNG.uniform(-2.11, 2.11)
        pebble('flower', px, py, FLOOR + .037, .044, .049, .036, variant=1)


def gable(key, x, y, z, width, length, height, bevel=.018, angle=0):
    frame = [(-width / 2, -length / 2, 0), (-width / 2, length / 2, 0),
             (-width / 2, 0, height), (width / 2, -length / 2, 0),
             (width / 2, length / 2, 0), (width / 2, 0, height)]
    verts = []
    for dx, dy, dz in frame:
        rx, ry = rotate(dx, dy, angle)
        verts.append((x + rx, y + ry, z + dz))
    mesh(key, verts, [(2, 1, 0), (3, 4, 5), (0, 1, 4, 3), (0, 3, 5, 2),
                      (1, 2, 5, 4)], bevel=bevel)


def rod(key, start, end, radius, tip=None, sides=10, variant=None):
    """Clay cylinder, including tilted beams, tapered branches and telescope tubes."""
    origin, finish = Vector(start), Vector(end)
    aim = (finish - origin).to_track_quat('Z', 'Y')
    verts = []
    for point, width in ((origin, radius), (finish, radius if tip is None else tip)):
        for i in range(sides):
            angle = i * math.tau / sides
            verts.append(tuple(point + aim @ Vector((width * math.cos(angle), width * math.sin(angle), 0))))
    faces = [tuple(reversed(range(sides))), tuple(range(sides, sides * 2))]
    for i in range(sides):
        j = (i + 1) % sides
        faces.append((i, j, j + sides, i + sides))
    mesh(key, verts, faces, variant, bevel=.015)


def band(key, x, y, z, rx, ry, thickness, height, steps=32, start=0, sweep=math.tau):
    """Flat annulus, or a curved border when given an arc."""
    verts = []
    for i in range(steps + 1):
        a = start + i * sweep / steps
        for inset, up in ((0, 0), (thickness, 0), (thickness, height), (0, height)):
            verts.append((x + (rx - inset) * math.cos(a), y + (ry - inset) * math.sin(a), z + up))
    faces = [(3, 2, 1, 0), tuple(range(steps * 4, steps * 4 + 4))]
    faces.extend((k + j, k + (j + 1) % 4, k + (j + 1) % 4 + 4, k + j + 4)
                 for k in range(0, steps * 4, 4) for j in range(4))
    mesh(key, verts, faces, bevel=.012)


def flecks(key, x, y, rx, ry, count, size=.055):
    for _ in range(count):
        angle, distance = RNG.uniform(0, math.tau), math.sqrt(RNG.random())
        px = x + math.cos(angle) * distance * rx
        py = y + math.sin(angle) * distance * ry
        s = size * RNG.uniform(.55, 1.55)
        pebble(key, px, py, FLOOR + s * .33, s, s * .8, s * .54)


def shard(key, x, y, z, size, height, lean=(.16, -.09)):
    angle = RNG.random() * math.tau
    drift_x, drift_y = lean
    frustum(key, x, y, z, size, size * .82, height * .77, sides=5, angle=angle,
            bias=(drift_x, drift_y))
    frustum(key, x + drift_x, y + drift_y, z + height * .77, size * .82, .012,
            height * .23, sides=5, angle=angle, bias=(drift_x * .25, drift_y * .25))


def geode(x, y):
    cx, cy = x - .86, y + 1.02
    island('slate', cx, cy - .16, FLOOR + .014, 1.35, 1.21, phase=1)
    # A broken-open basalt rock with a crystal-lined entrance facing forward.
    for i in range(11):
        angle = math.pi * i / 10
        px, pz = cx + 1.03 * math.cos(angle), FLOOR + .34 + 1.54 * math.sin(angle)
        pebble('slate', px, cy, pz, .48, .62, .49, variant=i % 3, detail=2)
        pebble('crystal', cx + .78 * math.cos(angle), cy - .33,
               FLOOR + .27 + 1.2 * math.sin(angle), .24, .26, .29, variant=i % 4)
    for px, py, s, height in ((-.79, 1.22, .39, 1.62), (-.36, .74, .24, 1.13),
                              (-1.25, .48, .26, .92), (-1.63, -.32, .19, .74),
                              (1.36, 1.23, .27, 1.12), (1.66, 1.41, .18, .64),
                              (-1.66, -1.31, .15, .55), (1.63, -1.54, .17, .45)):
        shard('crystal', x + px, y + py, FLOOR, s, height)
        shard('geode-light', x + px + .23, y + py - .19, FLOOR, s * .35, height * .43,
              lean=(.045, -.07))
    for i in range(6):
        pebble('slate', x + .21 + i * .12, y - 1.8 + i * .37, FLOOR + .029,
               .25, .14, .065, variant=i % 3)
    flecks('geode-light', x - .9, y + .33, 1.04, .99, 34, .037)
    flecks('crystal', x + 1.32, y - .18, .57, 1.56, 23)


def mesa(x, y):
    for px, py, radius, height in ((-1.30, 1.36, .93, 2.22),
                                    (-.08, 1.58, .62, 1.57), (-1.46, .22, .64, .89)):
        for i in range(6):
            broad = radius * (1 - i * .07)
            frustum('sandstone', x + px + i * .027, y + py, FLOOR + height * i / 6,
                    broad, broad * (.82 if i % 2 else .94), height / 6,
                    sides=7, angle=.23 + px, variant=(i + 1) % 4,
                    bias=(.027, 0), bevel=.022)
    for px, py, h in ((1.38, 1.24, 1.42), (1.88, .22, .79), (-1.72, -1.51, .65)):
        px, py = x + px, y + py
        frustum('cactus', px, py, FLOOR, h * .12, h * .11, h * .89, sides=9, bevel=.025)
        pebble('cactus', px, py, FLOOR + h * .89, h * .11, h * .11, h * .15, detail=2)
        for side, base, size in ((-1, .52, .33), (1, .36, .25)):
            arm = px + side * h * size
            rod('cactus', (px, py, FLOOR + h * base), (arm, py, FLOOR + h * (base + .05)), h * .075)
            frustum('cactus', arm, py, FLOOR + h * (base + .03), h * .075, h * .064,
                    h * .28, sides=9, bevel=.03)
        flowers(px + .08, py - .12, .18, 8, variant=0)
    island('sand', x + .55, y - .98, FLOOR + .013, 1.11, 1.47, angle=.28, phase=2)
    for px, py, angle in ((-.63, -.64, -.42), (.87, -.22, .47), (1.21, -1.64, -.12)):
        ripple(x + px, y + py, FLOOR + .017, .85, angle, 'sandstone')
    flecks('sandstone', x, y, 2.17, 2.02, 76)


def coral_branch(x, y, height, variant):
    base = (x, y, FLOOR + .03)
    tip = (x + .12 * height, y, FLOOR + height)
    rod('coral', base, tip, .125 * height, .052 * height, variant=variant)
    for side, level, angle in ((1, .37, .1), (-1, .52, -.24), (1, .75, .35)):
        b = (x + .12 * height * level, y, FLOOR + height * level)
        elbow = (x + side * .24 * height, y + angle * height, b[2] + .1 * height)
        bloom = (elbow[0] + side * .08 * height, elbow[1], elbow[2] + .24 * height)
        rod('coral', b, elbow, .08 * height, .064 * height, variant=variant)
        rod('coral', elbow, bloom, .066 * height, .046 * height, variant=variant)
        pebble('coral', *bloom, .07 * height, .073 * height, .073 * height, variant=2)


def reef(x, y):
    island('foam', x + .01, y - 1.14, FLOOR + .015, 1.99, 1.15, angle=.15, phase=4)
    island('sand', x + .13, y - 1.23, FLOOR + .022, 1.84, 1.02, angle=.15, phase=4)
    for px, py, s, variant in ((-1.32, 1.15, 1.99, 0), (-.79, 1.50, 1.45, 1),
                                (-1.78, .43, .73, 2), (.62, 1.33, 1.69, 3),
                                (1.32, .98, 1.21, 0), (1.67, .69, .79, 1)):
        pebble('slate', x + px, y + py, FLOOR + .11, .38, .36, .24)
        coral_branch(x + px, y + py, s, variant)
    for px, py, s in ((-1.59, -.43, .64), (1.57, -.89, .65), (.12, 1.26, .65), (-.45, .29, .42)):
        for i in range(6):
            angle = i * math.tau / 6
            dx, dy = rotate(s * .30, 0, angle)
            frustum('kelp', x + px, y + py, FLOOR + .02, s * .13, .018,
                    s * RNG.uniform(.44, .91), sides=4, angle=angle, bias=(dx, dy))
        pearl = (x + px + .16, y + py - .20, FLOOR + .09)
        pebble('pearl', *pearl, .13, .10, .088, detail=2)
    for px, py in ((.35, .58), (.98, .15), (-1.55, -.17), (-.76, .58), (-.15, .14)):
        ripple(x + px, y + py, FLOOR + .014, .58, key='foam')
    flecks('coral', x - .63, y + .47, 1.62, 1.65, 36, .069)


def tidepool(x, y):
    for px, py, rx, ry, angle in ((-.79, 1.01, 1.35, 1.06, .27), (1.39, 1.31, .54, .58, .42),
                                    (-1.53, -1.02, .44, .42, .63)):
        island('shell', x + px, y + py, FLOOR + .014, rx + .13, ry + .11, angle=angle, phase=2)
        island('tidal-water', x + px, y + py, FLOOR + .02, rx, ry, angle=angle, phase=2)
        for i in range(5):
            ripple(x + px - rx * .46 + .17 * i, y + py + math.sin(i * 2) * ry * .49,
                   FLOOR + .024, rx * .43, angle, key='foam')
    # Oversized open mussel, with fan ribs and a pearl inside.
    cx, cy = x - .78, y + 1.17
    pebble('shell', cx, cy, FLOOR + .16, .69, .53, .25, detail=2)
    pebble('pearl', cx, cy - .20, FLOOR + .35, .24, .24, .25, detail=2)
    for step in range(11):
        angle = math.pi * step / 10
        dx = .74 * math.cos(angle)
        z = FLOOR + .26 + .85 * math.sin(angle)
        end = (cx + dx, cy + .42, z)
        rod('shell', (cx, cy + .12, FLOOR + .18), end, .126, .088,
            variant=step % 3)
        pebble('shell', *end, .12, .12, .12, variant=step % 3, detail=2)
    band('shell', x + .61, y - .29, FLOOR + .011, 1.78, 1.68, .47, .085,
         steps=19, start=3.87, sweep=2.46)
    for px, py, s in ((1.53, -.75, .33), (-1.63, -1.42, .24), (1.71, 1.52, .29)):
        pebble('shell', x + px, y + py, FLOOR + s * .4, s, s * .8, s * .75)
    for px, py in ((-1.45, .12), (.94, -1.55)):
        for i in range(5):
            dx, dy = rotate(.21, 0, i * math.tau / 5)
            rod('coral', (x + px, y + py, FLOOR + .051),
                (x + px + dx, y + py + dy, FLOOR + .038), .056, .013, sides=6, variant=2)
    flecks('pearl', x, y - 1.56, 1.77, .46, 33, .039)


def fern(x, y, span):
    for i in range(7):
        a = math.tau * i / 7
        direction = Vector((math.cos(a), math.sin(a), 0))
        start = Vector((x, y, FLOOR + .027))
        mid = start + direction * span * .55 + Vector((0, 0, span * .35))
        end = start + direction * span + Vector((0, 0, span * .22))
        rod('fern', start, mid, .029, .020, variant=1)
        rod('fern', mid, end, .021, .004, variant=2)
        for j in range(2, 6):
            t = j / 6
            stem = start.lerp(mid, 2 * t) if t <= .5 else mid.lerp(end, 2 * t - 1)
            for side in (-1, 1):
                cross = Vector((-direction.y, direction.x, .40)) * side
                leaf = stem + (cross + direction * .30) * span * (.31 - t * .20)
                rod('fern', stem, leaf, span * .066, .007, sides=4, variant=(i + j) % 3)


def canopy(x, y):
    tx, ty = x - 1.21, y + 1.20
    frustum('bark', tx, ty, FLOOR, .48, .27, 2.14, sides=9, bias=(.12, 0), bevel=.04)
    for i in range(6):
        dx, dy = rotate(.78, 0, i * math.tau / 6)
        rod('bark', (tx, ty, FLOOR + .46), (tx + dx, ty + dy, FLOOR + .04), .18, .043)
    for px, py, z, s in ((-.45, .02, 2.21, .85), (.24, -.25, 2.47, .96),
                          (.69, .28, 2.12, .78), (-.10, .46, 2.45, .8)):
        rod('bark', (tx, ty, FLOOR + 1.34), (tx + px, ty + py, FLOOR + z), .145, .062)
        pebble('fern', tx + px, ty + py, FLOOR + z + .08, s, s * .76, s * .58, detail=2)
    # Boardwalk between the tree's deck and the smaller lookout.
    for px, py in ((.92, 1.53), (1.58, 1.53), (1.24, .96)):
        rod('bark', (x + px, y + py, FLOOR), (x + px, y + py, FLOOR + 1.26), .083)
    for i in range(13):
        fy = y + 1.18 + .16 * math.sin(i * .15)
        drop = .16 * math.sin(i * math.pi / 12)
        px = x - .93 + i * .193
        box('wood', px, fy, FLOOR + 1.18 - drop, .178, .56, .065, bevel=.018)
        for side in (-1, 1):
            if i % 3 == 0:
                rod('bark', (px, fy + side * .30, FLOOR + 1.18 - drop),
                    (px, fy + side * .30, FLOOR + 1.52 - drop), .026)
            if i != 12:
                rod('wood', (px, fy + side * .30, FLOOR + 1.46 - drop),
                    (px + .20, y + 1.18 + .16 * math.sin((i + 1) * .15) + side * .30,
                     FLOOR + 1.46 - .16 * math.sin((i + 1) * math.pi / 12)), .025)
    island('plantbed', x + .31, y - .69, FLOOR + .014, 1.04, 1.12, phase=2)
    for px, py, size in ((-1.63, -.48, .72), (.79, .29, .70), (1.74, -.88, .52),
                           (-1.28, -1.79, .43), (.18, 1.86, .56)):
        fern(x + px, y + py, size)
    flowers(x + .35, y - .91, 1.04, 33, variant=2)
    flecks('leaf', x, y - .12, 1.93, 1.89, 36)


def mushroom(x, y):
    for px, py, radius, h in ((-1.29, 1.29, .92, 2.04), (-.42, 1.48, .66, 1.37),
                               (1.14, .96, .65, 1.54), (1.68, .27, .38, .94),
                               (-1.72, -.36, .39, .87), (1.28, -1.49, .30, .67)):
        px, py = x + px, y + py
        centre = FLOOR + h * .74
        frustum('shell', px, py, FLOOR, radius * .24, radius * .13, h * .79,
                sides=10, bias=(radius * .12, 0), bevel=.024)
        frustum('spore', px + radius * .12, py, centre - .075, radius * .50, radius * .88,
                .11, sides=13, bevel=.03)
        pebble('mushroom-cap', px + radius * .12, py, centre + radius * .22,
               radius, radius * .93, radius * .49, detail=2)
        for i in range(10):
            a = i * 2.399
            reach = radius * (.15 + .065 * i)
            dx, dy = rotate(reach, 0, a)
            height = radius * (.17 + .49 * math.sqrt(1 - (reach / radius) ** 2))
            size = radius * RNG.uniform(.045, .12)
            pebble('spore', px + radius * .12 + dx, py + dy,
                   centre + height, size, size, size * .38, detail=2)
    for px, py, size in ((-.61, -.52, .48), (-1.13, -.91, .49), (1.23, .13, .55),
                           (.48, .75, .49), (1.29, -1.54, .46), (-1.35, -1.63, .42)):
        island('leaf', x + px, y + py, FLOOR + .013, size, size * .59, phase=px)
        for i in range(8):
            dx, dy = rotate(RNG.uniform(.10, size), 0, i * 2.399)
            h = RNG.uniform(.042, .18)
            frustum('shell', x + px + dx, y + py + dy, FLOOR, .019, .015, h, sides=6)
            pebble('spore', x + px + dx, y + py + dy, FLOOR + h, .065, .061, .044, detail=2)
    flecks('shell', x, y - .72, 1.90, 1.15, 65)


def observatory(x, y):
    tiles('midnight', x, y, 4.52, 4.77, 9, 9, gap=.022)
    cx, cy = x - .86, y + .98
    frustum('paver', cx, cy, FLOOR + .024, 1.05, .96, .24, sides=16, bevel=.036)
    frustum('midnight', cx, cy, FLOOR + .22, .89, .89, .90, sides=16, bevel=.029)
    frustum('brass', cx, cy, FLOOR + 1.08, .93, .93, .09, sides=16, bevel=.02)
    pebble('glass', cx, cy, FLOOR + 1.13, .90, .90, .68, detail=2)
    for level in (.31, .56, .8):
        frustum('brass', cx, cy, FLOOR + level, .892, .896, .025, sides=16)
    box('dark', cx + .12, cy - .85, FLOOR + .25, .31, .16, .65, bevel=.065)
    for angle in (-1.36, -.62, .08):
        dx, dy = rotate(.91, 0, angle)
        box('paper-light', cx + dx, cy + dy, FLOOR + .68, .047, .16, .24,
            angle=angle, bevel=.026)
    end = Vector((cx + .61, cy - .56, FLOOR + 2.40))
    start = Vector((cx - .48, cy + .09, FLOOR + 1.47))
    rod('brass', start, end, .24, .285, sides=16, variant=0)
    rod('midnight', start.lerp(end, .31), start.lerp(end, .72), .253, .273, sides=16, variant=0)
    rod('brass', start.lerp(end, .91), end, .301, .301, sides=16, variant=2)
    rod('glass', end, end + (end - start) * .012, .244, sides=16, variant=1)
    for radius in (.69, 1.18):
        band('brass', x + .64, y - .84, FLOOR + .036, radius, radius, .055, .025)
    for i in range(8):
        dx, dy = rotate(.69, 0, i * math.tau / 8)
        line('brass', (x + .64, y - .84, FLOOR + .036),
             (x + .64 + dx, y - .84 + dy, FLOOR + .036), .042, .016, bevel=0)
    for px, py in ((.42, 1.37), (1.66, 1.26), (-1.77, -1.32), (1.69, -1.92), (-.70, -1.78)):
        box('brass', x + px, y + py, FLOOR + .033, .19, .19, .042, math.pi / 4, bevel=.028)
    bench(x + 1.74, y + 1.23, math.pi / 2)


def lotus(x, y, size, z):
    for level, scale in enumerate((1, .61)):
        for i in range(8):
            angle = i * math.tau / 8 + level * .26
            dx, dy = rotate(size * scale * .54, 0, angle)
            rod('lotus-petal', (x, y, z + level * size * .13),
                (x + dx, y + dy, z + size * (.19 + level * .2)),
                size * scale * .20, .012, sides=5, variant=(i + level) % 3)
    pebble('gold', x, y, z + size * .28, size * .21, size * .21, size * .14, detail=2)


def sanctuary(x, y):
    cx, cy = x - .57, y + .63
    island('paver', cx, cy, FLOOR + .014, 1.68, 1.39, phase=3)
    island('lotus-water', cx, cy, FLOOR + .021, 1.54, 1.25, phase=3)
    for dx, dy, s in ((-.96, -.31, .31), (-.64, .29, .41), (.32, -.45, .34),
                       (.74, .41, .26), (-.20, .83, .33)):
        frustum('lotus-leaf', cx + dx, cy + dy, FLOOR + .024,
                s, s * .94, .037, sides=10, bevel=.012)
        lotus(cx + dx, cy + dy, s * .77, FLOOR + .063)
    frustum('stone', cx, cy, FLOOR, .46, .38, .48, sides=12, bevel=.037)
    frustum('masonry', cx, cy, FLOOR + .46, .38, .64, .24, sides=12, bevel=.043)
    frustum('lotus-water', cx, cy, FLOOR + .69, .60, .59, .018, sides=12)
    lotus(cx, cy, .81, FLOOR + .69)
    for i in range(6):
        dx, dy = rotate(.36, 0, i * math.tau / 6)
        rod('foam', (cx + dx * .14, cy + dy * .14, FLOOR + .76),
            (cx + dx, cy + dy, FLOOR + .95), .030, .018)
    for px, py, s in ((1.24, 1.27, 1.80), (-1.64, 1.56, 1.26)):
        broadleaf(x + px, y + py, s, 'pinkleaf', FLOOR)
    for i in range(9):
        px, py = rotate(1.69, 0, -1.75 + i * .196)
        pebble('paver', cx + px, cy + py, FLOOR + .016, .24, .21, .051, detail=2)
    for px, py in ((1.56, -.94), (-1.5, -1.54), (1.55, .28)):
        flowers(x + px, y + py, .24, 15, variant=1)
        bush(x + px, y + py, .18, 'lotus-leaf', FLOOR)


def foundry(x, y):
    tiles('clinker', x, y, 4.54, 4.79, 8, 8, gap=.045)
    cx, cy = x - .72, y + .95
    box('slate', cx, cy, FLOOR + .024, 1.77, 1.22, .24, bevel=.05)
    for dx in (-.81, .81):
        box('copper', cx + dx, cy, FLOOR + .21, .20, .34, 1.34, bevel=.053)
        rod('brass', (cx + dx, cy, FLOOR + 1.31),
            (cx + dx * .70, cy - .26, FLOOR + 1.47), .135, .12)
    # Tipped crucible, with a bright lip and ingot moulds waiting below.
    bottom = Vector((cx, cy + .17, FLOOR + 1.24))
    mouth = Vector((cx, cy - .33, FLOOR + 1.56))
    rod('copper', bottom, mouth, .42, .65, sides=15, variant=0)
    rod('brass', mouth, mouth + (mouth - bottom) * .14, .67, .67, sides=15, variant=1)
    rod('molten', mouth + (mouth - bottom) * .141, mouth + (mouth - bottom) * .15,
        .56, .56, sides=15)
    rod('molten', (cx, cy - .79, FLOOR + 1.28), (cx + .24, cy - 1.27, FLOOR + .18),
        .093, .045, sides=9)
    island('molten', cx + .28, cy - 1.36, FLOOR + .041, .48, .30, phase=2)
    for i in range(4):
        px = x + .17 + i * .46
        box('dark', px, y + .02, FLOOR + .033, .35, .58, .12, bevel=.047)
        box('copper', px, y + .02, FLOOR + .136, .27, .49, .058, bevel=.027)
    for i in range(8):
        px = x + .94 + i % 4 * .30
        box('brass', px, y + 1.24 + i // 4 * .25, FLOOR + .029, .23, .18, .086, bevel=.027)
    for px, py in ((-1.85, -.61), (1.87, 1.91), (1.74, -.72)):
        barrel(x + px, y + py, FLOOR + .028)
    flecks('copper', x - 1.59, y - .92, .48, 1.06, 28, .069)


def steamworks(x, y):
    tiles('enamel', x, y, 4.55, 4.77, 7, 7, gap=.040)
    for px, py, radius, height in ((-1.22, 1.14, .64, 1.68), (.30, 1.30, .49, 1.13)):
        px, py = x + px, y + py
        frustum('slate', px, py, FLOOR + .024, radius * 1.15, radius * 1.07,
                .18, sides=14, bevel=.027)
        frustum('enamel', px, py, FLOOR + .19, radius, radius, height, sides=16, bevel=.04)
        pebble('enamel', px, py, FLOOR + height + .14, radius, radius, radius * .42, detail=2)
        for z in (.29, height + .11):
            frustum('copper', px, py, FLOOR + z, radius * 1.06, radius * 1.06, .095, sides=16, bevel=.02)
        gauge = (px + .12, py - radius, FLOOR + height * .76)
        rod('brass', gauge, (gauge[0], gauge[1] - .12, gauge[2]), .175, sides=14)
        rod('white', (gauge[0], gauge[1] - .12, gauge[2]),
            (gauge[0], gauge[1] - .13, gauge[2]), .128, sides=14)
        rod('dark', (gauge[0], gauge[1] - .137, gauge[2]),
            (gauge[0] + .061, gauge[1] - .137, gauge[2] + .056), .018, .009)
    z = FLOOR + 1.31
    pipe = [(x + .31, y + 1.12, z), (x + 1.72, y + 1.12, z),
            (x + 1.72, y - .13, z), (x + 1.72, y - .13, FLOOR + .29)]
    for a, b in zip(pipe, pipe[1:]):
        rod('copper', a, b, .115)
        pebble('copper', *a, .129, .129, .129, detail=2)
    frustum('slate', x + 1.72, y - .13, FLOOR + .027, .27, .21, .28, sides=10, bevel=.02)
    for i in range(10):
        px = x - 1.45 + i * .051
        py = y + 1.30 + math.sin(i * 1.5) * .13
        s = .08 + .018 * i
        pebble('steam', px, py, FLOOR + 1.93 + i * .051, s, s * .83, s * .91, detail=2)
    for i in range(8):
        box('slate', x - 1.44 + i * .12, y - .53, FLOOR + .034, .065, .76, .027, bevel=.014)
    for px, py in ((-1.64, -.93), (1.77, -1.57), (-1.67, -1.85)):
        box('dark', x + px, y + py, FLOOR + .03, .37, .30, .18, bevel=.037)
        box('brass', x + px, y + py, FLOOR + .19, .22, .15, .043, bevel=.021)


def paper_lantern(x, y, z, size):
    frustum('wood', x, y, z, size * .70, size * .63, size * .11, sides=10)
    pebble('paper-light', x, y, z + size * .64, size * .68, size * .68, size * .66, detail=2)
    frustum('wood', x, y, z + size * 1.18, size * .67, size * .62, size * .12, sides=10)
    for height in (.31, .64, .96):
        ring = size * (.64 if height == .64 else .57)
        band('red', x, y, z + size * height, ring, ring, .012, .018, steps=14)


def lantern(x, y):
    cx, cy = x - .65, y + .84
    for i in range(5):
        box('stone' if i % 2 == 0 else 'shrinepaver', cx, cy + i * .126,
            FLOOR + i * .137, 2.21 - .22 * i, 2.0 - .24 * i, .143, bevel=.044)
    for dx, dy in ((-.59, -.43), (.59, -.43), (-.59, .43), (.59, .43)):
        box('red', cx + dx, cy + .47 + dy, FLOOR + .68, .14, .14, 1.02, bevel=.025)
    gable('shrineroof', cx, cy + .47, FLOOR + 1.69, 1.67, 1.40, .40, bevel=.042)
    box('shrineroof', cx, cy + .47, FLOOR + 2.067, 1.72, .089, .078, bevel=.031)
    for i in range(3):
        paper_lantern(cx + (i - 1) * .35, cy - .01, FLOOR + 1.28, .205)
    for px, py in ((-1.63, -.65), (1.38, -.76), (1.56, .30), (-1.30, -1.57)):
        frustum('stone', x + px, y + py, FLOOR, .16, .105, .38, sides=7, bevel=.018)
        paper_lantern(x + px, y + py, FLOOR + .40, .226)
    broadleaf(x + 1.31, y + 1.24, 1.90, 'red', FLOOR)
    tiles('shrinepaver', x + .24, y - 1.06, 1.34, 1.61, 3, 5, gap=.056)
    flecks('red', x + 1.33, y + .58, .63, 1.22, 43)


def glacier(x, y):
    island('snow', x, y - .04, FLOOR + .012, 2.10, 2.04, angle=.13, phase=2)
    cx, cy = x - .72, y + 1.07
    for dx, dy, size, h in ((-.63, .28, .65, 1.89), (.41, .39, .70, 2.29),
                             (-.9, -.10, .45, 1.38), (.92, .18, .38, 1.22),
                             (1.67, -.27, .41, .92), (-1.01, -1.49, .34, .58)):
        shard('ice', cx + dx, cy + dy, FLOOR, size, h, lean=(.26, .12))
        pebble('snow', cx + dx, cy + dy, FLOOR + .07, size * 1.36, size, .12, detail=2)
    for dx in (-.54, .54):
        frustum('ice', cx + dx, cy - .38, FLOOR + .018, .20, .15, 1.12, sides=7, bevel=.019)
    box('snow', cx, cy - .38, FLOOR + 1.08, 1.49, .41, .15, bevel=.044)
    box('slate', cx, cy - .35, FLOOR + 1.24, .31, .27, .17, bevel=.033)
    pebble('geode-light', cx, cy - .44, FLOOR + 1.37, .14, .14, .17, detail=2)
    band('ice', x + .29, y - .62, FLOOR + .018, 1.26, 1.11, .073, .027)
    for i in range(6):
        dx, dy = rotate(1.12, 0, i * math.tau / 6)
        size = .064 + .032 * (i % 3)
        shard('geode-light', x + .29 + dx, y - .62 + dy, FLOOR + .016,
              size, size * 2.62, lean=(.047, -.013))
    for px, py, h in ((1.62, 1.38, 1.37), (1.72, .81, 1.06), (-1.74, -1.56, .78)):
        fir(x + px, y + py, h, FLOOR)
        for level in (.54, .83):
            frustum('snow', x + px + .03, y + py, FLOOR + h * level,
                    h * (.22 if level == .54 else .12), .016, h * .22, sides=7, bias=(.022, 0))
    flecks('snow', x, y, 2.04, 2.04, 65)


def ribbon(key, start, end, samples, center, width, z, variant=0):
    vertices = []
    for i in range(samples + 1):
        x = start + (end - start) * i / samples
        mid, radius = center(x), width(x) / 2
        vertices.extend([(x, mid - radius, z), (x, mid + radius, z)])
    faces = [(i, i + 2, i + 3, i + 1) for i in range(0, samples * 2, 2)]
    mesh(key, vertices, faces, variant)


def river_y(x):
    return .66 * x - 34.2 + 1.18 * math.sin((x - 3.1) * .31) - .66 * math.cos(x * .18)


def river_width(x):
    return 2.64 + .43 * math.sin(x * .31 + .4) + .25 * math.cos(x * .46)


def road_y(x):
    return .65 * x - 26.05 + .58 * math.sin((x - 13.0) * .24)


def road_angle(x):
    return math.atan2(road_y(x + .05) - road_y(x - .05), .1)


def road(x0, x1):
    samples = round((x1 - x0) * 160 / 70)
    ribbon('riverbank', x0, x1, samples, road_y, lambda x: 2.95, .009)
    ribbon('asphalt', x0, x1, samples, road_y, lambda x: 2.72, .014)
    for offset in (-1.18, 1.18):
        ribbon('asphalt', x0, x1, samples, lambda x: road_y(x) + offset,
               lambda x: .047, .017, variant=1)
    for i in range(-45, 50):
        x = ENTRANCE_X + i * 1.24
        if x < x0 or x + .63 > x1 or i in (-1, 0):
            continue
        line('mark', (x, road_y(x), .022), (x + .63, road_y(x + .63), .022),
             .049, .006, bevel=.006)
    if not x0 < ENTRANCE_X < x1:
        return
    angle = road_angle(ENTRANCE_X)
    for i in range(6):
        x = ENTRANCE_X + (i - 2.5) * .165
        box('mark', x, road_y(x), .022, .095, 1.85, .007, angle, bevel=.005)


def map_projection(scene):
    # The orthographic map is affine, so sample its axes once for the lawn checks.
    def screen(point):
        uv = world_to_camera_view(scene, scene.camera, Vector(point))
        return uv.x * MAP_WIDTH, (1 - uv.y) * MAP_HEIGHT

    origin = screen((0, 0, 0))
    axes = [screen(point) for point in ((1, 0, 0), (0, 1, 0), (0, 0, 1))]
    (xx, xy), (yx, yy), (zx, zy) = [tuple(a - b for a, b in zip(axis, origin)) for axis in axes]

    def project(x, y, z):
        return origin[0] + xx * x + yx * y + zx * z, origin[1] + xy * x + yy * y + zy * z

    return project


def overlaps_lawn(points):
    xs, ys = zip(*points)
    left, right, top, bottom = min(xs), max(xs), min(ys), max(ys)
    if right <= 20 or left >= 380 or bottom <= 201 or top >= 600:
        return False
    # The widest layouts taper towards the entry. Keep the two shoulders
    # plantable while protecting the stepped footprint of the 1–18 room sites.
    if top >= 559 and (right <= 48 or left >= 361):
        return False
    if top >= 585 and (right <= 83 or left >= 329):
        return False
    return True


def validate_lawn(project):
    # Check faces as well as trunks and feet: the tilted camera can project a
    # canopy or roof into the lawn even when its base sits well outside it.
    for (key, _, _), (vertices, faces) in MESHES.items():
        if key in {'meadow', 'grass'}:
            continue
        points = [project(*point) for point in vertices]
        if any(overlaps_lawn([points[index] for index in face]) for face in faces):
            raise ValueError(f'{key} geometry reaches the reserved park lawn')


def park_frontage(project):
    x, y = ENTRANCE_X, road_y(ENTRANCE_X)
    angle = road_angle(x)
    nx, ny = rotate(0, 1, angle)
    _, road_screen_y = project(x, y, FLOOR)
    _, approach_screen_y = project(x + nx, y + ny, FLOOR)
    reach = (road_screen_y - PARK_SITE['bottom'] - 12) / (road_screen_y - approach_screen_y)
    px, py = x + nx * reach, y + ny * reach
    line('path', (x + nx * 1.13, y + ny * 1.13, .012), (px, py, .012), 1.04, .025)
    box('path', px, py, .027, 1.73, .92, .025, angle, bevel=.027)
    for side in (-1, 1):
        ox, oy = rotate(side * .75, -.29, angle)
        frustum('masonry', px + ox, py + oy, .052, .13, .13, .30, sides=8, bevel=.016)
        frustum('trim', px + ox, py + oy, .352, .15, .12, .056, sides=8, bevel=.016)
    return px, py


def grove(project, entrance):
    sx, sy = project(0, 0, 0)
    xx, xy = (a - b for a, b in zip(project(1, 0, 0), (sx, sy)))
    yx, yy = (a - b for a, b in zip(project(0, 1, 0), (sx, sy)))
    determinant = xx * yy - yx * xy

    def ground(u, v):
        u, v = u - sx, v - sy
        return (u * yy - v * yx) / determinant, (v * xx - u * xy) / determinant

    def plantable(x, y, radius, height):
        u, v = project(x, y, 0)
        if abs(u - entrance[0]) < 26 + 15 * radius and abs(v - entrance[1]) < 25 + 10 * radius:
            return False
        if abs(y - road_y(x)) < 1.53 + radius or abs(y - river_y(x)) < river_width(x) / 2 + .4 + radius:
            return False
        corners = [project(x + dx, y + dy, z)
                   for dx in (-radius, radius) for dy in (-radius, radius) for z in (0, height)]
        return not overlaps_lawn(corners)

    # Cluster centres are in map units so the wooded margins remain visible
    # at portrait scale. The wide gaps are meadows and the park approach.
    copses = (
        (3, 37, 54, 29, 21, 2.75), (76, 63, 54, 33, 19, 2.55),
        (178, 19, 53, 26, 19, 3.05), (275, 60, 67, 45, 28, 2.9),
        (380, 40, 54, 53, 20, 2.7), (27, 149, 49, 37, 17, 2.05),
        (109, 162, 34, 20, 11, 1.75), (219, 148, 48, 23, 16, 2.10),
        (359, 155, 44, 27, 20, 2.1),
        (-12, 268, 27, 40, 16, 1.9), (408, 295, 23, 38, 15, 2.2),
        (-12, 379, 26, 43, 16, 1.92), (402, 393, 21, 43, 17, 2.05),
        (-9, 490, 28, 40, 17, 1.9), (413, 517, 33, 58, 18, 2.2),
        (23, 600, 41, 28, 31, 1.55), (107, 630, 44, 15, 21, 1.3),
        (291, 634, 43, 13, 24, 1.35), (372, 615, 48, 24, 27, 1.65),
        (23, 699, 51, 24, 22, 1.43), (196, 707, 46, 22, 17, 1.45),
        (355, 705, 62, 24, 22, 1.55), (59, 790, 79, 24, 24, 1.7),
        (206, 794, 63, 22, 24, 1.7), (345, 790, 75, 22, 24, 1.65),
    )
    trees = []
    for u, v, wide, high, attempts, size in copses:
        for _ in range(attempts):
            dx, dy = rotate(math.sqrt(RNG.random()), 0, RNG.random() * math.tau)
            x, y = ground(u + wide * dx, v + high * dy)
            conifer = RNG.random() < .58
            height = size * RNG.uniform(.58, 1.35)
            radius = height * (.31 if conifer else .57)
            if not plantable(x, y, radius, height * 1.2):
                continue
            if any(math.hypot(x - tx, y - ty) < min(.95, .41 * (height + other))
                   for tx, ty, other in trees):
                continue
            trees.append((x, y, height))
            if conifer:
                fir(x, y, height)
            else:
                roll = RNG.random()
                key = 'leaf' if roll < .78 else 'yellowleaf' if roll < .95 else 'pinkleaf'
                broadleaf(x, y, height, key)
            island('forest-floor', x, y, .006, radius * .82, radius * .69, phase=height)
            for _ in range(4):
                dx, dy = rotate(RNG.uniform(radius * .58, radius + .46), 0, RNG.random() * math.tau)
                if plantable(x + dx, y + dy, .34, .34):
                    if RNG.random() < .26:
                        bush(x + dx, y + dy, RNG.uniform(.13, .22), key='fern')
                    else:
                        tuft(x + dx, y + dy, RNG.uniform(.12, .29))

    for u, v in ((47, 105), (156, 98), (296, 125), (333, 188),
                 (39, 618), (89, 623), (147, 626), (261, 625), (333, 632),
                 (50, 704), (136, 697), (259, 707), (394, 720), (145, 771), (315, 788)):
        x, y = ground(u, v)
        if not plantable(x, y, .48, .22):
            continue
        for _ in range(8):
            dx, dy = rotate(RNG.uniform(.04, .42), 0, RNG.random() * math.tau)
            flowers(x + dx, y + dy, .12, 4, .014, variant=RNG.randrange(5), scale=1.65)

    for _ in range(2900):
        u, v = RNG.uniform(-12, 412), RNG.uniform(-15, 814)
        x, y = ground(u, v)
        if abs(y - road_y(x)) < 1.52 or abs(y - river_y(x)) < river_width(x) / 2 + .36:
            continue
        if not plantable(x, y, .38, .36):
            tuft(x, y, RNG.uniform(.05, .13))
            continue
        roll = RNG.random()
        if roll < .055:
            bush(x, y, RNG.uniform(.12, .30), key='fern')
        elif roll < .1:
            size = RNG.uniform(.08, .27)
            pebble('stone', x, y, size * .29, size, size * .82, size * .66)
        elif roll < .135:
            flowers(x, y, .24, 7, .015, scale=1.35)
        else:
            tuft(x, y, RNG.uniform(.09, .24))

    print(f'Planted {len(trees)} grove trees')


def landscape(project, extended=False):
    span = 220 if extended else 90
    box('meadow', 0, 0, -.32, span, span, .32, bevel=0, variant=0)
    road(-35, 35)
    ribbon('riverbank', -36, 36, 190, river_y, lambda x: river_width(x) + .69, .014)
    ribbon('river', -36, 36, 190, river_y, river_width, .020)
    for side in (-1, 1):
        ribbon('sea', -36, 36, 190, lambda x: river_y(x) + side * (.5 * river_width(x) - .12),
               lambda x: .25, .024)
        for i in range(47):
            x = -22 + i * .95 + RNG.uniform(-.35, .35)
            y = river_y(x) + side * (.5 * river_width(x) + RNG.uniform(-.03, .37))
            size = RNG.uniform(.11, .38)
            pebble('stone', x, y, .04 + size * .29, size, size * .74, size * .81)
            if RNG.random() < .60:
                tuft(x + RNG.uniform(-.25, .25), y + side * .25, size * .78)
            if RNG.random() < .78:
                for _ in range(3):
                    tuft(x + RNG.uniform(-.31, .31), y + side * RNG.uniform(.15, .41),
                         RNG.uniform(.13, .37), key='fern')
    for _ in range(108):
        x = RNG.uniform(-20, 20)
        y = river_y(x) + RNG.uniform(-.37, .37) * river_width(x)
        angle = math.atan2(river_y(x + .05) - river_y(x - .05), .1)
        ripple(x, y, .026, RNG.uniform(.25, .84), angle, key='foam' if RNG.random() < .48 else 'sea')

    entrance_x, entrance_y = park_frontage(project)
    # Vehicles now travel independently. Preserve the old random sequence
    # for the registered trees, flowers and riverbanks after the two pickups.
    for _ in range(2):
        for material_key in ('dark', 'stone') * 4:  # Tire and hub rotations and colors.
            RNG.random()
            RNG.randrange(len(PALETTE[material_key]))
        for _ in range(7):  # Body, windows, bed and lights.
            RNG.randrange(2)
    for x in (8.75, 12.35, 18.05, 21.66):
        y = road_y(x) + 1.5
        frustum('dark', x, y, 0, .068, .048, .74, sides=8)
        angle = road_angle(x)
        ox, oy = rotate(0, -.12, angle)
        box('dark', x + ox, y + oy, .72, .074, .30, .058, angle, bevel=.016)
        ox, oy = rotate(0, -.225, angle)
        box('trim', x + ox, y + oy, .671, .12, .18, .085, angle, bevel=.029)

    # A couple of waterside wayfinding props and an orchard utility shed.
    for x in (10.13, 16.4, 22.47):
        y = river_y(x) + river_width(x) / 2 + .66
        box('path', x, y, .012, 1.13, .80, .023, bevel=.065)
        bench(x, y + .09, -.12, .041)
    for i in range(11):
        x = 10.96 + i * .41
        y = river_y(x) + river_width(x) / 2 + .54
        frustum('wood', x, y, .014, .062, .054, .39, sides=7, bevel=.011)
        if i > 0:
            previous = x - .41
            py = river_y(previous) + river_width(previous) / 2 + .54
            line('wood', (previous, py, .236), (x, y, .236), .048, .05)
    sx, sy = 22.4, road_y(22.4) - 4.4
    box('path', sx, sy - .13, .01, 2.24, 1.76, .07, bevel=.072)
    box('masonry', sx, sy, .064, 1.55, 1.05, .72, bevel=.048)
    box('dark', sx - .31, sy - .51, .075, .39, .076, .5, bevel=.03)
    box('glass', sx + .30, sy - .54, .38, .36, .055, .23, bevel=.023)
    gable('roof', sx, sy, .754, 1.75, 1.28, .36, bevel=.038)
    barrel(sx - .89, sy - .43, .025)

    grove(project, project(entrance_x, entrance_y, 0))
    validate_lawn(project)


def camera_and_light(engine, percent, sprite=False):
    scene = bpy.context.scene
    scene.render.engine = engine
    scene.render.resolution_x = SPRITE_WIDTH if sprite else WIDTH
    scene.render.resolution_y = SPRITE_HEIGHT if sprite else HEIGHT
    scene.render.resolution_percentage = 100 if sprite else percent
    scene.render.film_transparent = sprite
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA' if sprite else 'RGB'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = .43
    scene.world = bpy.data.worlds.new('Park daylight')
    scene.world.use_nodes = True
    sky = scene.world.node_tree.nodes['Background']
    sky.inputs[0].default_value = (.77, .88, 1.0, 1.0)
    sky.inputs[1].default_value = .46

    camera_data = bpy.data.cameras.new('Collector map orthographic')
    camera = bpy.data.objects.new('Collector map camera', camera_data)
    scene.collection.objects.link(camera)
    rotation = (-CAMERA_OFFSET).to_track_quat('-Z', 'Y')
    camera.rotation_euler = rotation.to_euler()
    camera.location = CAMERA_AIM + CAMERA_OFFSET
    camera_data.type = 'ORTHO'
    camera_data.ortho_scale = ORTHO_SCALE
    if sprite:
        # Crop the same world units per pixel and position (0, 0, FLOOR) at
        # the designated sprite anchor, including the extra room above roofs.
        pixel = ORTHO_SCALE / HEIGHT
        shift = Vector(((SPRITE_WIDTH / 2 - SPRITE_ORIGIN_X) * pixel,
                        (SPRITE_ORIGIN_Y - SPRITE_HEIGHT / 2) * pixel, 0))
        camera.location = Vector((0, 0, FLOOR)) + CAMERA_OFFSET + rotation @ shift
        camera_data.ortho_scale = SPRITE_WIDTH * pixel
    scene.camera = camera

    sun_data = bpy.data.lights.new('Sunlight', 'SUN')
    sun = bpy.data.objects.new('Sunlight', sun_data)
    scene.collection.objects.link(sun)
    sun.rotation_euler = Vector((.64, .42, -1.32)).to_track_quat('-Z', 'Y').to_euler()
    sun_data.energy = 2.25
    sun_data.angle = math.radians(13)
    sun_data.color = (1, .88, .73)
    if sprite:
        scene.view_settings.view_transform = 'Khronos PBR Neutral'
        scene.view_settings.look = 'None'
        scene.view_settings.exposure = -.10
        sky.inputs[0].default_value = (.68, .80, 1, 1)
        sky.inputs[1].default_value = .50
        sun_data.angle = math.radians(9)
        rim = bpy.data.lights.new('Softbox behind diorama', 'AREA')
        rim.energy, rim.size, rim.color = 125, 4.5, (1, .82, .64)
        lamp = bpy.data.objects.new(rim.name, rim)
        scene.collection.objects.link(lamp)
        lamp.location = (1.3, 3.9, 4.8)
        lamp.rotation_euler = (-lamp.location).to_track_quat('-Z', 'Y').to_euler()
    if engine == 'CYCLES':
        scene.cycles.samples = 20 if percent == 100 else 8
        scene.cycles.use_denoising = True
        scene.cycles.max_bounces = 4
        scene.cycles.diffuse_bounces = 2
        scene.cycles.glossy_bounces = 2

    bpy.context.view_layer.update()
    return scene


def atlas_slots():
    return {biome: (index % ATLAS_COLUMNS * SPRITE_WIDTH, index // ATLAS_COLUMNS * SPRITE_HEIGHT)
            for index, biome in enumerate(DESIGNERS)}


def atlas_rows():
    return math.ceil(len(DESIGNERS) / ATLAS_COLUMNS)


def export_tile(scene, path):
    def project(x, y):
        return world_to_camera_view(scene, scene.camera, Vector((x, y, FLOOR)))

    center = project(0, 0)

    def relative(x, y):
        point = project(x, y) - center
        return [round(point.x * MAP_WIDTH, 4), round(-point.y * MAP_HEIGHT, 4)]

    corners = [relative(-TILE_X / 2, TILE_Y / 2), relative(TILE_X / 2, TILE_Y / 2),
               relative(TILE_X / 2, -TILE_Y / 2), relative(-TILE_X / 2, -TILE_Y / 2)]
    sprite = {
        'width': SPRITE_WIDTH, 'height': SPRITE_HEIGHT,
        'originX': SPRITE_ORIGIN_X, 'originY': SPRITE_ORIGIN_Y,
        'scale': WIDTH / MAP_WIDTH,
        'atlasWidth': ATLAS_COLUMNS * SPRITE_WIDTH, 'atlasHeight': atlas_rows() * SPRITE_HEIGHT,
    }
    lines = ['// Generated by scripts/blender/park_map.py.',
             '// Step vectors and clockwise floor corners use 400 × 800 map units, relative to the center.',
             '// Sprite dimensions, origins and atlas slots are in pixels.',
             'export const PARK_TILE = {',
             f'  xStep: {json.dumps(relative(TILE_X, 0))},',
             f'  yStep: {json.dumps(relative(0, TILE_Y))},',
             f'  corners: {json.dumps(corners)},',
             f'  sprite: {json.dumps(sprite)},',
             '  slots: {']
    lines.extend(f'    {biome}: {json.dumps(slot)},' for biome, slot in atlas_slots().items())
    path.write_text('\n'.join([*lines, '  },', '};', '',
                              '// Clear lawn bounds in map units, including space for room art above the floors.',
                              f'export const PARK_SITE = {json.dumps(PARK_SITE)};', '']), encoding='utf-8')


def build_habitat(biome):
    RNG.seed(211)
    MESHES.clear()
    tile_shell(biome)
    DESIGNERS[biome](0, 0)
    finish_meshes(habitat=True)
    # Tiny set dressing casts real shadows, but must never become a step or
    # a dry patch in an otherwise continuous pool.
    details = {'quarry': quarry_details, 'sea': sea_details}
    if biome in details:
        MESHES.clear()
        details[biome](0, 0)
        finish_meshes(habitat=True, detail=True)


def render(scene, path, biome=None):
    if biome is None:
        finish_meshes()
    else:
        build_habitat(biome)
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


def render_world(scene, output):
    # Keep the central camera projection for every placement. Widen the lens
    # only after the adjoining ground, trees, roads and water have been built.
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import park_outskirts
    project = map_projection(scene)
    landscape(project, extended=True)
    road(35, 70)
    ribbon('riverbank', 36, 72, 95, river_y, lambda x: river_width(x) + .69, .014)
    ribbon('river', 36, 72, 95, river_y, river_width, .020)
    for side in (-1, 1):
        ribbon('sea', 36, 72, 95, lambda x: river_y(x) + side * (.5 * river_width(x) - .12),
               lambda x: .25, .024)
    park_outskirts.build(sys.modules[__name__], project)
    scene.camera.data.ortho_scale = ORTHO_SCALE * 2.5
    scene.camera.location += CAMERA_OFFSET.normalized() * 72
    scene.camera.data.clip_end = 210
    scene.render.resolution_x = WIDTH * 5
    scene.render.resolution_y = HEIGHT * 2
    render(scene, output / 'park-world.png')


def render_atlas(args):
    size = f'{SPRITE_WIDTH * ATLAS_COLUMNS * ATLAS_SCALE}x{SPRITE_HEIGHT * atlas_rows() * ATLAS_SCALE}'
    composite = ['magick', '-size', size, 'xc:transparent']
    for biome, (slot_x, slot_y) in atlas_slots().items():
        bpy.ops.wm.read_factory_settings(use_empty=True)
        scene = camera_and_light(args.engine, 100, sprite=True)
        scene.render.resolution_x *= ATLAS_SCALE
        scene.render.resolution_y *= ATLAS_SCALE
        path = args.out / f'park-tile-{biome}.png'
        render(scene, path, biome)
        destination = args.out / biome / 'tile.webp'
        destination.parent.mkdir(exist_ok=True)
        subprocess.run(['cwebp', '-quiet', '-q', '92', '-sharp_yuv', '-m', '6',
                        str(path), '-o', str(destination)], check=True)
        composite.extend([str(path), '-geometry', f'+{slot_x * ATLAS_SCALE}+{slot_y * ATLAS_SCALE}',
                          '-compose', 'Over', '-composite'])
    subprocess.run([*composite, f'PNG32:{args.out / "park-tiles.png"}'], check=True)


def render_stages(args):
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from park_stage import bake

    for biome in args.stage_biome or DESIGNERS:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        scene = camera_and_light('CYCLES', 100, sprite=True)
        build_habitat(biome)
        bake(scene, args.stage_out / biome, biome, CAMERA_OFFSET, FLOOR)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, default=Path('/tmp/zoofolio-park'))
    parser.add_argument('--geometry', type=Path, default=ROOT / 'apps/web/collector/park-map-geometry.js')
    parser.add_argument('--engine', choices=('CYCLES', 'BLENDER_EEVEE'), default='CYCLES')
    parser.add_argument('--percent', type=int, default=100)
    parser.add_argument('--only', choices=('map', 'world', 'atlas', 'stages'))
    parser.add_argument('--stage-out', type=Path, default=ROOT / 'apps/web/collector/habitats')
    parser.add_argument('--stage-biome', action='append', choices=tuple(DESIGNERS),
                        help='Limit --only stages to an individual habitat. Repeat to select more.')
    parser.add_argument('--geometry-only', action='store_true')
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = camera_and_light(args.engine, args.percent)
    export_tile(scene, args.geometry)
    if args.geometry_only:
        return
    if args.only == 'stages':
        render_stages(args)
        return
    args.out.mkdir(parents=True, exist_ok=True)
    if args.only == 'world':
        render_world(scene, args.out)
        return
    if args.only != 'atlas':
        landscape(map_projection(scene))
        render(scene, args.out / 'park-map.png')
    if args.only != 'map':
        render_atlas(args)


ICOS = {level: ico_template(level) for level in (1, 2)}
DESIGNERS = {'quarry': quarry, 'sea': sea, 'garden': garden, 'courtyard': courtyard,
             'forge': forge, 'shrine': shrine, 'geode': geode, 'mesa': mesa,
             'reef': reef, 'tidepool': tidepool, 'canopy': canopy, 'mushroom': mushroom,
             'observatory': observatory, 'sanctuary': sanctuary, 'foundry': foundry,
             'steamworks': steamworks, 'lantern': lantern, 'glacier': glacier}


if __name__ == '__main__':
    main()
