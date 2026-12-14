"""Bake walkable square plates and data maps from the park's clay geometry."""

import json
import subprocess

import bpy
import numpy as np
from mathutils import Vector

import look_maps as maps
import look_render as camera


SIZE = 1536
DEPTH_SIZE = 768  # Nearest-sampled 16-bit occlusion data shares the camera, not the colour texel grid.
GROUND = {'size': 192, 'x0': -2.27, 'x1': 2.27, 'y0': -2.27, 'y1': 2.27}
PLACEMENT = {
    'quarry': (1.22, -.72), 'sea': (.96, -1.65), 'garden': (.06, -.70),
    'courtyard': (.76, -.89), 'forge': (.37, -1.35), 'shrine': (.20, -.99),
    'geode': (.53, -.84), 'mesa': (.64, -1.00), 'reef': (.43, -1.08),
    'tidepool': (.44, -.76), 'canopy': (.54, -.73), 'mushroom': (.47, -.79),
    'observatory': (.64, -.84), 'sanctuary': (.73, -.89), 'foundry': (.30, -1.21),
    'steamworks': (.32, -.91), 'lantern': (.32, -1.18), 'glacier': (.29, -.62),
}
WATER_SURFACES = {
    'sea': ('sea', .097), 'reef': ('reef', .075),
    'tidepool': ('tidal-water', .095), 'sanctuary': ('lotus-water', .096),
}
FOLIAGE = {'leaf': .32, 'pinkleaf': .43, 'fern': .31, 'fir': .22,
           'kelp': .38, 'grass': .18, 'flower': .25}
GROUND_HIDDEN = {*FOLIAGE, 'steam', 'mushroom-cap'}
HOT = {'ember', 'molten'}


def ground_map(path, water_key, water_level, perch):
    size = GROUND['size']
    top = camera.camera('Walkable ground', (0, 0, 10), (0, 0, 0),
                        ortho=GROUND['x1'] - GROUND['x0'])
    top.rotation_quaternion = (1, 0, 0, 0)
    bpy.context.view_layer.update()
    hidden = [obj for obj in bpy.context.scene.objects
              if maps.kind(obj) in GROUND_HIDDEN or obj.get('decoration')]
    # Keep the original collision silhouette even when a smoother visual bevel
    # would move the edge of a dock or stone into the neighbouring ground cell.
    edges = [(mod, mod.segments) for obj in bpy.context.scene.objects
             for mod in obj.modifiers if mod.type == 'BEVEL']
    for mod, _ in edges:
        mod.segments = 2
    camera.hide(hidden, True)
    marks = maps.flag_objects(
        lambda obj: 0.5 if maps.kind(obj) == water_key else 0 if maps.kind(obj) in HOT else 1)
    pixels, _ = maps.render_float(top, size, override=maps.height_override())
    maps.unflag_objects(marks)
    camera.hide(hidden, False)
    for mod, segments in edges:
        mod.segments = segments

    low, high = maps.HEIGHT_RANGE
    flags = np.where(pixels[:, 3] > .5, pixels[:, 2], 0)
    if water_level is not None:
        # A raised fountain is solid from the walker's perspective, even when
        # its separate basin has the same material as the pool at ground level.
        height = low + pixels[:, 0] * (high - low)
        flags = np.where((flags == .5) & (height > water_level + .04), 1, flags)
    out = np.zeros_like(pixels)
    out[:, 0], out[:, 1] = maps.split16(pixels[:, 0])
    out[:, 2], out[:, 3] = flags, 1
    maps.save_map(str(path), out, size)
    col = int(size * (perch.x - GROUND['x0']) / (GROUND['x1'] - GROUND['x0']))
    row = int(size * (perch.y - GROUND['y0']) / (GROUND['y1'] - GROUND['y0']))
    sample = out[row * size + col]
    packed_height = round(float(sample[0]) * 255) * 256 + round(float(sample[1]) * 255)
    perch.z = low + packed_height * (high - low) / 65535
    return {**GROUND, 'low': low, 'high': high}


def motion_mask(path, iso, water_key):
    still = maps.flat('Still surfaces', (0, 0, 0))
    water = maps.flat('Moving water', (1, 0, 0))
    foliage = {key: maps.flat(key, (0, sway, 0)) for key, sway in FOLIAGE.items()}
    materials = maps.swap_materials(
        lambda obj: water if maps.kind(obj) == water_key else foliage.get(maps.kind(obj), still))
    pixels, _ = maps.render_float(iso, 384)
    maps.restore_materials(materials)
    pixels[pixels[:, 3] < .5, :3] = 0
    pixels[:, 3] = 1
    maps.save_map(str(path), pixels, 384)


def webp(path, kind):
    target = path.with_suffix('.webp')
    options = ['-q', '92', '-sharp_yuv', '-alpha_q', '100'] if kind == 'plate' else ['-q', '81'] if kind == 'env' else ['-lossless']
    subprocess.run(['cwebp', '-quiet', '-m', '6', *options, str(path), '-o', str(target)],
                   check=True)
    path.unlink()
    return target.name


def bake(scene, out, biome, camera_offset, floor, *, spawn=None, aim=None, ortho=8.05):
    out.mkdir(parents=True, exist_ok=True)
    x, y = spawn or PLACEMENT[biome]
    target = Vector(aim or (x * .52, y * .50, .72))
    iso = camera.camera('Familiar stage', target + camera_offset, target, ortho=ortho)
    scene.render.resolution_x = SIZE
    scene.render.resolution_y = SIZE
    if scene.render.engine == 'CYCLES':
        scene.cycles.samples = 32
    stage_sun = bpy.data.objects['Sunlight']
    sun_direction = stage_sun.rotation_euler.to_quaternion() @ Vector((0, 0, -1))
    water_key, water_level = WATER_SURFACES.get(biome, (None, None))
    perch = Vector((x, y, floor))
    paths = {kind: out / f'{kind}.png' for kind in ('plate', 'depth', 'env', 'mask', 'ground', 'sun')}

    camera.shoot(str(paths['plate']), iso)
    camera.bake_depth(str(paths['depth']), iso, DEPTH_SIZE)
    camera.bake_env(str(paths['env']), perch + Vector((0, 0, .35)), size=256)
    motion_mask(paths['mask'], iso, water_key)
    ground = ground_map(paths['ground'], water_key, water_level, perch)
    _, sun_view = maps.bake_sun(str(paths['sun']), sun_direction)

    meta = {
        'size': SIZE, 'depthSize': DEPTH_SIZE, 'habitat': {'biome': biome, 'weather': 'clear'},
        'camera': {'position': camera.three(iso.location), 'target': camera.three(target),
                   'orthoScale': iso.data.ortho_scale, 'near': camera.NEAR, 'far': camera.FAR},
        'sun': {'direction': camera.three(sun_direction), 'colour': list(stage_sun.data.color),
                'strength': stage_sun.data.energy},
        'perch': camera.three(perch), 'ground': ground, 'sunView': sun_view,
        'files': {kind: webp(path, kind) for kind, path in paths.items()},
    }
    if water_level is not None:
        meta['water'] = water_level
    (out / 'meta.json').write_text(json.dumps(meta, indent=2) + '\n', encoding='utf-8')
