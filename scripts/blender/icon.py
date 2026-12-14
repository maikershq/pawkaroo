"""The familiar floating in a small stone pool on its own floating island: the
3D picture behind the waterline logo proposal (brand/proposals/waterline).

It uses the habitat bakes' own jade, water and stone materials, their sun and
their familiar (look_*.py, quarry.py), so the icon and the habitats share one
look. The float height and the bad-day state follow scripts/brand/waterline.mjs:
sink 0 floats about a quarter under water, sink 1 about half. Face, skin and
moods come from apps/lab/familiar-look.json through look_familiar.py.

    /Applications/Blender.app/Contents/MacOS/Blender -b -P scripts/blender/icon.py -- \\
        --out DIR [--frame island|icon] [--size 1024] [--samples 96] [--sink 0] [--mood calm] [--hue 160] [--feral 0.2] [--name NAME]

Frames: island shows the whole floating island (for pictures and stickers);
icon comes close and from higher over open water (no rim), so the familiar
stays large at launcher size.
Writes DIR/<name>.png (default: the frame's name) with a transparent background.
"""

import argparse
import math
import os
import random
import sys
import time

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import look_familiar as familiar  # noqa: E402
import look_geometry as geo  # noqa: E402
import look_materials as mats  # noqa: E402
import look_render as render  # noqa: E402

SQUASH = 0.86
RADIUS = 0.4
POOL = 1.0
WATER = 0.0
FLOOR = -0.62
EYE_TURN = 17.0  # degrees from the camera toward the picture's right, as the logo's eyes sit
ABSORB = 2.4  # the pool is shallower than the quarry's, so the water is made denser to show the waterline
FRAMES = {
    # view: from the camera toward the aim; distance along it; aim point
    'island': (Vector((-0.42, 1.0, -0.74)), 8.6, Vector((0, 0, -0.18))),
    'icon': (Vector((-0.3, 1.0, -0.8)), 4.1, Vector((0, 0, 0.0))),
}


def options():
    parser = argparse.ArgumentParser(prog='icon.py')
    parser.add_argument('--out', required=True)
    parser.add_argument('--size', type=int, default=1024)
    parser.add_argument('--samples', type=int, default=96)
    parser.add_argument('--hue', type=float, default=160.0)
    parser.add_argument('--feral', type=float, default=0.2)
    parser.add_argument('--sink', type=float, default=0.0)
    parser.add_argument('--mood', default='calm', help='a mood of apps/lab/familiar-look.json: calm, good, bad, asleep, joy, surprised')
    parser.add_argument('--frame', choices=sorted(FRAMES), default='island')
    parser.add_argument('--name', default=None)
    return parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])


ARGS = options()
rng = random.Random(7)


def cylinder(name, radius, z0, z1, material=None, segments=128):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=radius, radius2=radius, depth=z1 - z0)
    bm.to_mesh(mesh)
    bm.free()
    if material:
        mesh.materials.append(material)
    obj = geo.link(bpy.data.objects.new(name, mesh))
    obj.location = (0, 0, (z0 + z1) / 2)
    return obj


def rock(name):
    """The island's underside: plain weathered rock in the limestone's colours, no block cracks."""
    material = bpy.data.materials.new(name)
    g = mats.Graph(material)
    coords = g.node('ShaderNodeTexCoord').outputs['Object']
    colour = g.ramp(g.noise(coords, 2.4, 6.0, 0.6), [(0.35, (0.1, 0.09, 0.075)), (0.7, (0.3, 0.27, 0.22))])
    bump = g.node('ShaderNodeBump', inputs={'Strength': 0.5, 'Distance': 0.04, 'Height': g.noise(coords, 9.0, 5.0, 0.6)})
    g.output(g.principled(**{'Base Color': colour, 'Roughness': 0.85, 'Normal': bump.outputs['Normal']}).outputs[0])
    return material


def build_pool(rim=True):
    """A floating rock island: a rough base, a ring of boulders and clear water; without the rim, open, deeper water."""
    floor = FLOOR if rim else -1.2
    gravel = mats.stone('pebble', (0.55, 0.5, 0.42), (0.26, 0.23, 0.19), WATER, moss=0.0)
    boulder = mats.stone('boulder', (0.4, 0.37, 0.31), (0.15, 0.135, 0.11), WATER, moss=0.9)
    pool = POOL if rim else 3.2
    # A rounded rock with the pool carved out of it: its lip stands just above the water all round.
    base = geo.pebble('island', (0, 0, WATER - 0.68), pool + 0.55, 0.62, rock('rock'), rng)
    base.rotation_euler.z = 0.4
    base.modifiers.new('smooth', 'SUBSURF').levels = 2  # no facets on the silhouette
    cutter = cylinder('cut', pool, floor, WATER + 3.0)
    cutter.hide_render = True
    carve = base.modifiers.new('pool', 'BOOLEAN')
    carve.operation, carve.object = 'DIFFERENCE', cutter
    count = 13 if rim else 0
    for index in range(count):
        angle = math.tau * (index + rng.uniform(-0.15, 0.15)) / count
        size = rng.uniform(0.21, 0.29)
        reach = POOL + 0.08
        geo.pebble(f'rim.{index}', (math.cos(angle) * reach, math.sin(angle) * reach, WATER - 0.04), size, 0.72, boulder, rng)
    for index in range(6):
        angle, reach = rng.uniform(0, math.tau), rng.uniform(0.25, 0.75)
        geo.pebble(f'bed.{index}', (math.cos(angle) * reach, math.sin(angle) * reach, floor + 0.04), rng.uniform(0.05, 0.1), 0.6, gravel, rng)
    water = mats.water('water')
    for node in water.node_tree.nodes:
        if node.bl_idname == 'ShaderNodeVolumeAbsorption':
            node.inputs['Density'].default_value = ABSORB
    cylinder('water', pool + 0.06, floor - 0.001, WATER, water)


def meniscus(radius):
    """A thin light line where the body meets the water, as the live familiar's shader draws it."""
    material = bpy.data.materials.new('meniscus')
    g = mats.Graph(material)
    g.output(g.principled(**{'Base Color': (0.8, 1.0, 0.93), 'Roughness': 0.2, 'Emission Color': (0.6, 1.0, 0.85), 'Emission Strength': 0.12}).outputs[0])
    mesh = bpy.data.meshes.new('meniscus')
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=False, segments=160, radius=radius)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(material)
    obj = geo.link(bpy.data.objects.new('meniscus', mesh))
    obj.location = (0, 0, WATER)
    obj.modifiers.new('tube', 'SKIN')
    for vertex in obj.data.skin_vertices[0].data:
        vertex.radius = (0.006, 0.006)
    obj.modifiers.new('smooth', 'SUBSURF').levels = 2
    obj.scale.z = 0.4
    return obj


def build_familiar(view):
    """The familiar from the shared look (look_familiar.py), floating as high as the mood says, eyes a little to the right."""
    above = RADIUS * SQUASH * (0.46 - 0.4 * ARGS.sink)
    centre = Vector((0, 0, WATER + above))
    toward = Vector((-view.x, -view.y, 0)).normalized()
    side = Vector((-toward.y, toward.x, 0))  # the picture's right, seen from the camera
    turn = math.radians(EYE_TURN)
    forward = (toward * math.cos(turn) + side * math.sin(turn)).normalized()
    _, body = familiar.build_familiar(centre, RADIUS, ARGS.hue, ARGS.feral, forward, mood=ARGS.mood)
    below = (WATER - centre.z) / (RADIUS * SQUASH)
    meniscus(RADIUS * math.sqrt(max(0.0, 1 - below ** 2)) + 0.004)
    return body


def main():
    started = time.time()
    out = os.path.abspath(ARGS.out)
    os.makedirs(out, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    view, distance, aim = FRAMES[ARGS.frame]
    view = view.normalized()
    build_pool(rim=ARGS.frame == 'island')
    build_familiar(view)
    render.world_and_sun()
    shot = render.camera(ARGS.frame, aim - view * distance, aim, lens=85)
    render.settings(ARGS.size, ARGS.samples)
    name = ARGS.name or f'familiar-{ARGS.frame}'
    seconds = render.shoot(os.path.join(out, f'{name}.png'), shot)
    print(f'icon: {name}.png rendered in {seconds}s, {round(time.time() - started, 1)}s in all')


main()
