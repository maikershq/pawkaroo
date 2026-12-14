"""Bake the four Home road vehicles with the landscape's orthographic camera.

    blender -b --python-exit-code 1 -P scripts/blender/park_traffic.py

Requires cwebp. Each transparent 40 × 24 map-unit sprite faces right, with
the centre of its ground footprint at (20, 15). The road supplies shadows.
"""
import math
from pathlib import Path
import subprocess
import sys
import tempfile

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import park_map as park
from park_map import box, mesh, rod


OUT = park.ROOT / 'apps/web/collector/traffic'
WIDTH, HEIGHT, DENSITY = 40, 24, 8
GROUND_Y = 15
UNIT = park.ORTHO_SCALE / park.MAP_HEIGHT
COLOURS = {
    'orange': 'ff9b23', 'mint': '3cce9d', 'cherry': 'ed3543', 'lagoon': '188cca',
    'ivory': 'ffedbc', 'rubber': '232933', 'steel': '56626c', 'chrome': 'cfdfdf',
    'window': '27516a', 'sky': '457c97', 'gleam': '85d6ee', 'stop': 'ef3723', 'headlamp': 'fff3ba',
    'liner': '72402b', 'slat': 'c57537', 'bottle': '177762',
}


def shell(paint, base, top, bevel):
    """Loft two chamfered sections (z, rear, front, half-width, corner cut)."""
    vertices = []
    for z, rear, front, w, c in (base, top):
        vertices.extend((x, y, z) for x, y in (
            (rear + c, -w), (front - c, -w), (front, -w + c), (front, w - c),
            (front - c, w), (rear + c, w), (rear, w - c), (rear, -w + c)))
    faces = [tuple(reversed(range(8))), tuple(range(8, 16))]
    for i in range(8):
        j = (i + 1) % 8
        faces.append((i, j, j + 8, i + 8))
    mesh(paint, vertices, faces, bevel=bevel)


def chassis(paint, end, axle, belt, radius=2.35):
    box('rubber', 0, 0, 1.28, 2 * end - 1, 9.5, 2, bevel=.62)
    shell(paint, (1.95, -end + .4, end - .4, 5.34, .94),
          (belt, -end, end, 5.68, 1.05), .75)
    for sign in (-1, 1):
        box('chrome', sign * end, 0, 2.12, .98, 10.1, 1.12, bevel=.41)
        box('stop', -end + .26, sign * 4.65, belt - 2.12, 1.23, 1.73, 1.97, bevel=.42)
        box('headlamp', end - .33, sign * 4.29, belt - 1.92, 1.57, 2.04, 1.94, bevel=.55)
        for x in (-axle, axle):
            # Layer the visible sidewall, recessed steel rim and small enamel cap.
            def disc(key, r, start, depth):
                rod(key, (x, sign * start, radius), (x, sign * (start + depth), radius),
                    r, sides=20)
            disc('rubber', radius, 4.28, 1.86)
            disc('steel', radius * .66, 6.13, .11)
            disc('chrome', radius * .49, 6.23, .15)
            disc('ivory', radius * .23, 6.36, .12)


def cabin(paint, base, top, pillars=(), roof=None):
    """Sloping glass, painted pillars and reflections on the windscreen."""
    shell('window', base, top, .33)
    z, rear, front, width, cut = base
    high, back, nose, w, corner = top
    for side in (-1, 1):
        for x, upper in [(rear + cut, back + corner), (front - cut, nose - corner),
                         *((p, p) for p in pillars)]:
            rod(paint, (x, side * width, z), (upper, side * w, high), .33, sides=8)
        box('chrome', front - 1, side * 5.96, z, 1.12, 1.42, .78, bevel=.36)
        box('steel', front - 1.12, side * 6.17, z + .11, .96, 1.1, .61, bevel=.23)
    for y, size in ((-2.55, .81), (-1.29, .29)):
        mesh('gleam', [(front + .04, y, z), (front + .04, y + size, z),
                       (nose + .04, y + size + 1.46, high), (nose + .04, y + 1.46, high)],
             [(0, 1, 2, 3)])
    # Reflected sky and latch on the driver's door, on the side facing the camera.
    x = (pillars[-1] if pillars else rear + cut) + .89
    mesh('sky', [(x, -width - .04, z), (x + .63, -width - .04, z),
                 (x + 2.15, -w - .04, high), (x + 1.52, -w - .04, high)], [(0, 1, 2, 3)])
    box('chrome', x + .32, -5.68, z - 1.12, 1.85, .45, .48, bevel=.21)
    shell(roof or paint, (high - .18, back - .34, nose + .36, w + .45, corner),
          (high + .81, back, nose, w, corner), .45)


def pickup():
    chassis('orange', 13, 8.53, 6.25, 2.66)
    cabin('orange', (6, -2.52, 8.46, 5.04, .94), (10.51, -2.1, 5.85, 4.55, .92))
    box('liner', -7.52, 0, 6.17, 8.65, 8.94, .24, bevel=.11)
    for y in (-3, -1.5, 0, 1.5, 3):
        box('slat', -7.47, y, 6.38, 7.94, .47, .28, bevel=.13)
    for side in (-1, 1):
        box('orange', -7.38, side * 4.97, 6, 9.66, 1.09, 1.34, bevel=.37)
    box('orange', -12.02, 0, 6, 1.19, 9.76, 1.34, bevel=.32)


def shuttle():
    chassis('mint', 15.18, 10.16, 6.1)
    box('ivory', 0, 0, 5.08, 29.74, 11.46, 1.5, bevel=.54)
    cabin('ivory', (6.34, -14.41, 14.55, 5.42, 1.05),
          (11.8, -13.69, 12.27, 4.86, 1.24), (-8.05, -3.1, 1.85, 6.8))
    for x in (-10.75, -5.66, -.57, 4.52, 9.61):
        box('mint', x, 0, 12.56, 2.6, 9.56, .18, bevel=.08)
    box('bottle', -.5, 0, 12.69, 7.36, 4.28, .36, bevel=.16)
    box('ivory', -.5, 0, 12.98, 6.55, 3.49, .45, bevel=.22)


def coupe():
    chassis('cherry', 12.09, 7.66, 5.26, 2.27)
    cabin('cherry', (5.01, -9.93, 6.36, 5.18, 1.43),
          (8.85, -5.25, 2.76, 4.21, 1.34), (-2.96,))
    for y in (-2.52, 2.52):
        box('cherry', 8.59, y, 5.09, 4.46, .42, .4, bevel=.18)
    box('cherry', -10.63, 0, 5.04, 1.34, 9.62, .86, bevel=.34)


def wagon():
    chassis('lagoon', 12.96, 8.28, 5.88, 2.52)
    cabin('lagoon', (5.66, -11.91, 8.68, 5.19, .87),
          (10.42, -10.64, 5.52, 4.51, .95), (-6.77, -.8), roof='ivory')
    for y in (-3.38, 3.38):
        box('steel', -2.59, y, 11.16, 13.87, .83, .78, bevel=.32)
    for x in (-7.68, -2.59, 2.5):
        box('ivory', x, 0, 11.83, .9, 8.34, .65, bevel=.29)


def bake(build, png):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = park.camera_and_light('CYCLES', 100, sprite=True)
    scene.view_settings.exposure += .25
    scene.render.resolution_x = WIDTH * DENSITY
    scene.render.resolution_y = HEIGHT * DENSITY
    camera = scene.camera
    camera.data.ortho_scale = WIDTH * UNIT
    camera.location = park.CAMERA_OFFSET + camera.rotation_euler.to_quaternion() @ Vector(
        (0, (GROUND_Y - HEIGHT / 2) * UNIT, 0))
    park.MESHES.clear()
    build()
    park.finish_meshes()
    for obj in scene.objects:
        if obj.type != 'MESH':
            continue
        obj.scale = (UNIT,) * 3
        obj.rotation_euler.z = math.atan2(park.CAMERA_OFFSET.x, -park.CAMERA_OFFSET.y)
        shader = obj.active_material.node_tree.nodes['Principled BSDF']
        if obj.name.split('.')[0] != 'rubber':
            shader.inputs['Roughness'].default_value = .31
            shader.inputs['Coat Weight'].default_value = .38
    bpy.context.view_layer.update()
    uv = world_to_camera_view(scene, camera, Vector((0, 0, 0)))
    assert abs(uv.x - .5) < .0001 and abs((1 - uv.y) * HEIGHT - GROUND_Y) < .001
    scene.render.filepath = str(png)
    bpy.ops.render.render(write_still=True)
    subprocess.run(['cwebp', '-quiet', '-lossless', '-m', '6', str(png),
                    '-o', str(OUT / f'{build.__name__}.webp')], check=True)


if __name__ == '__main__':
    park.PALETTE.update({key: (value,) for key, value in COLOURS.items()})
    park.EMISSIVE.update(headlamp=.53, stop=.21)
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for vehicle in (pickup, shuttle, coupe, wagon):
            bake(vehicle, Path(tmp) / f'{vehicle.__name__}.png')
