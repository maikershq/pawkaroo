"""The bake loop every habitat shares.

A habitat is a composition: it fills an empty Blender scene with stone, water,
plants and props, then hands back where the familiar stands and how high the
water sits. This module owns everything around that: the reset, the familiar on
its perch, the sky and sun, the isometric camera, the six outputs a phone needs
(plate, depth, env, mask, ground, sun) and the meta that describes them.

    blender -b -P scripts/blender/quarry.py -- --out DIR [--size 1024]
    blender -b -P scripts/blender/habitat.py -- --biome sea --out DIR

Views: plate, depth, env, meta (see look_render.py); mask, ground, sun (data
maps the live familiar moves with, see look_maps.py); scene (isometric with the
familiar), pet (a portrait), glb (geometry for other renderers).
"""

import argparse
import json
import math
import os
import random
import sys
import time

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import look_familiar as familiar  # noqa: E402
import look_maps as maps  # noqa: E402
import look_render as render  # noqa: E402

DEFAULT_HABITAT = {
    'biome': 'quarry', 'weather': 'clear', 'wave': 0.2, 'lushness': 0.8, 'age': 3, 'water': 0.6, 'accent': 340, 'seed': 11,
    'familiar': {'body': 'orb', 'hue': 160, 'feral': 0.2, 'opacity': 1, 'scale': 0.8},
}


def options(prog, add=None):
    parser = argparse.ArgumentParser(prog=prog)
    parser.add_argument('--out', required=True)
    parser.add_argument('--size', type=int, default=1280)
    parser.add_argument('--samples', type=int, default=64)
    parser.add_argument('--views', default='plate,depth,env,mask,ground,sun,meta')
    parser.add_argument('--habitat', default='{}')
    parser.add_argument('--png', action='store_true', help='keep plate, depth and env as PNG instead of WebP')
    if add:
        add(parser)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    habitat = {**DEFAULT_HABITAT, **json.loads(args.habitat)}
    habitat['familiar'] = {**DEFAULT_HABITAT['familiar'], **habitat.get('familiar', {})}
    return args, habitat


class Scene:
    """What a composition returns: the ground the familiar stands on.

    walls    the stones of the place, for anything that grows on a top face
    water    the water surface's height (drawing only; the phone's maps decide)
    deck     the height of the perch the familiar stands on
    perch    its x, y in Blender's frame
    name     the glb's file name
    """

    def __init__(self, walls, water, deck, perch, name, extra=None, ortho=None):
        self.ortho = ortho
        self.walls = walls
        self.water = water
        self.deck = deck
        self.perch = perch
        self.name = name
        self.extra = extra or {}


def build_familiar(habitat, centre, radius, facing=-60.0, squash=0.86):
    """The familiar on its perch, from the shared look (look_familiar.py)."""
    pet = habitat['familiar']
    forward = Vector((math.cos(math.radians(facing)), math.sin(math.radians(facing)), 0))
    parts, _ = familiar.build_familiar(centre, radius, float(pet['hue']), float(pet['feral']), forward, mood=pet.get('mood', 'calm'), squash=squash)
    return parts, forward


def bake(habitat, args, build):
    """Reset the scene, let `build` fill it, then write every view it was asked for."""
    started = time.time()
    out = os.path.abspath(args.out)
    os.makedirs(out, exist_ok=True)
    views = args.views.split(',')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = build(habitat)
    radius = 0.4 * float(habitat['familiar']['scale'])
    centre = Vector((scene.perch[0], scene.perch[1], scene.deck + 0.86 * radius - 0.012))
    pet_parts, forward = build_familiar(habitat, centre, radius)
    render.world_and_sun()
    render.hide(pet_parts, True)
    # The camera frames the diorama rather than guessing at it: a probe measures
    # the silhouette, and the fit centres it with a 5% margin. A composition that
    # grows (a taller tree, a bigger roof) stays whole without anyone re-aiming.
    aim, ortho = render.frame((0.15, 0.1, 0.3), scene.ortho)
    iso = render.iso_camera(aim, ortho)
    timings = {'build': round(time.time() - started, 2)}
    files = {}
    if 'glb' in views:
        render.export_glb(os.path.join(out, f'{scene.name}.glb'), random.Random(habitat['seed']))
    extra = {'water': round(scene.water, 4), **scene.extra, 'frame': {'margin': render.MARGIN, 'orthoScale': ortho, 'aim': render.three(Vector(aim))}}
    cut = []
    for view in ('plate', 'depth', 'env', 'mask', 'ground', 'sun'):
        if view not in views:
            continue
        path = os.path.join(out, f'{view}.png')
        if view == 'plate':
            render.settings(args.size, args.samples)
            timings[view] = render.shoot(path, iso)
            # The probe promised a margin; the real plate is what a phone shows,
            # so it is measured too and a cut one stops the bake.
            box = render.alpha_box(path, args.size)
            if box is None:
                raise SystemExit(f'plate: {scene.name} rendered empty')
            edges = (box[0], box[1], args.size - box[2], args.size - box[3])
            extra['frame']['box'] = box
            if min(edges) < args.size * 0.01:
                raise SystemExit(f'plate: {scene.name} is cut at the frame, margins {edges} px')
            if min(edges) < args.size * render.MARGIN * 0.6:
                print(f'plate: {scene.name} sits tight, margins {edges} px')
        elif view == 'depth':
            timings[view] = render.bake_depth(path, iso, args.size)
        elif view == 'env':
            timings[view] = render.bake_env(path, centre)
        elif view == 'mask':
            timings[view] = maps.bake_mask(path, iso, args.size)
        elif view == 'ground':
            timings[view], extra['ground'] = maps.bake_ground(path)
        else:
            timings[view], extra['sunView'] = maps.bake_sun(path, render.SUN_DIRECTION)
        files[view] = f'{view}.png' if args.png else render.to_webp(path, view)
    render.hide(pet_parts, False)
    if 'scene' in views:
        render.settings(args.size, args.samples)
        timings['scene'] = render.shoot(os.path.join(out, 'scene.png'), iso)
    if 'pet' in views:
        render.settings(args.size, args.samples)
        toward = (forward * 0.75 + Vector((0.5, -0.5, 0))).normalized()
        shot = render.camera('portrait', centre + toward * 2.4 + Vector((0, 0, 0.55)), centre + Vector((0, 0, 0.02)), lens=85)
        shot.data.dof.use_dof = True
        shot.data.dof.focus_distance = (shot.location - centre).length
        shot.data.dof.aperture_fstop = 2.8
        timings['pet'] = render.shoot(os.path.join(out, 'pet.png'), shot)
    timings['total'] = round(time.time() - started, 2)
    if 'meta' in views:
        perch = Vector((scene.perch[0], scene.perch[1], scene.deck))
        render.write_meta(os.path.join(out, 'meta.json'), habitat, iso, aim, perch, radius, scene.deck, args.size, timings, files, extra)
    print('timings', json.dumps(timings))
