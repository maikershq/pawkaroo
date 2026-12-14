"""Data maps baked beside a habitat plate, so a live familiar can move in it.

Every map here is data, not a picture: one sample, no filter, no colour
management, rendered to float EXR and written as exact 8-bit PNG. A 16-bit value
is split over two channels (red = high byte, green = low byte).

- depth: camera depth of the isometric view; the familiar hides behind stone.
- mask: red = water surface, green = how much the pixel sways in the wind
  (canopy 1, ivy 0.6, ground cover 0.3); the live renderer moves those pixels.
- ground: the block seen from straight above, 256 px over its 4 x 4 units:
  red/green = height, blue = 1 for stone, 0.5 for water, 0 for nothing. Leaves
  and branches are left out, so a familiar walks under the tree, not on it.
- sun: depth seen from the sun (a shadow map), so the live familiar darkens
  under the canopy and behind walls.
"""

import os
import tempfile

import bpy
import numpy as np
from mathutils import Vector

import look_materials as mats
import look_render as render

HEIGHT_RANGE = (-2.0, 3.0)
GROUND = {'size': 256, 'x0': -2.0, 'x1': 2.0, 'y0': -2.0, 'y1': 2.0}
SUN_VIEW = {'size': 512, 'orthoScale': 8.0, 'distance': 30.0, 'target': Vector((0.0, 0.0, 0.3))}
SWAY = {'canopy': 1.0, 'ivy': 0.6, 'cover': 0.3}
FLOATING = ('water', 'fallen')
NOT_GROUND = ('canopy', 'ivy', 'cover', 'fallen')


def render_float(camera_object, width, height=None, override=None):
    """One sample, no pixel filter, float EXR: exact values, N x 4, bottom row first."""
    render.settings(width, 1, height=height)
    scene = bpy.context.scene
    scene.cycles.filter_width = 0.01
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '32'
    bpy.context.view_layer.material_override = override
    raw = os.path.join(tempfile.mkdtemp(), 'map.exr')
    seconds = render.shoot(raw, camera_object)
    bpy.context.view_layer.material_override = None
    image = bpy.data.images.load(raw)
    pixels = np.empty(len(image.pixels), dtype=np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    return pixels.reshape(-1, 4), seconds


def save_map(path, channels, width, height=None):
    image = bpy.data.images.new(os.path.basename(path), width, height or width, alpha=True)
    image.colorspace_settings.name = 'Non-Color'
    image.alpha_mode = 'STRAIGHT'
    image.pixels.foreach_set(np.clip(channels, 0.0, 1.0).astype(np.float32).ravel())
    image.filepath_raw = path
    image.file_format = 'PNG'
    image.save()
    bpy.data.images.remove(image)


def split16(value):
    packed = np.rint(np.clip(value, 0.0, 1.0) * 65535.0).astype(np.uint32)
    return (packed >> 8) / 255.0, (packed & 255) / 255.0


def flat(name, colour):
    material = bpy.data.materials.new(name)
    g = mats.Graph(material)
    g.output(g.node('ShaderNodeEmission', inputs={'Color': colour, 'Strength': 1.0}).outputs[0])
    return material


FLAG_PROPERTY = 'map_flag'


def height_override():
    """One material for the whole ground map: height in red, the object's flag in blue.

    A data map used to give every object a new material slot, which changes the
    scene Cycles has already synchronised: each map therefore paid for a full
    re-sync of every block's subdivision and displacement, and persistent data
    could not keep anything. An override plus an object property is one change to
    the view layer instead of hundreds, and it produces the same bytes.
    """
    material = bpy.data.materials.new('map-height')
    g = mats.Graph(material)
    position = g.node('ShaderNodeSeparateXYZ', inputs={'Vector': g.node('ShaderNodeNewGeometry').outputs['Position']})
    height = g.mask(position.outputs['Z'], *HEIGHT_RANGE)
    flag = g.node('ShaderNodeAttribute', attribute_name=FLAG_PROPERTY, attribute_type='OBJECT').outputs['Fac']
    colour = g.node('ShaderNodeCombineColor', inputs={'Red': height, 'Green': 0.0, 'Blue': flag})
    g.output(g.node('ShaderNodeEmission', inputs={'Color': colour.outputs[0], 'Strength': 1.0}).outputs[0])
    return material


def flag_objects(choose):
    """Mark every object with the map flag choose(obj) returns, and give the undo."""
    saved = {}
    for obj in bpy.data.objects:
        if obj.type not in ('MESH', 'CURVE'):
            continue
        saved[obj.name] = obj.get(FLAG_PROPERTY, None)
        obj[FLAG_PROPERTY] = choose(obj)
    return saved


def unflag_objects(saved):
    for name, value in saved.items():
        obj = bpy.data.objects.get(name)
        if obj is None:
            continue
        if value is None:
            del obj[FLAG_PROPERTY]
        else:
            obj[FLAG_PROPERTY] = value


def swap_materials(choose):
    """Give every visible mesh and curve the material choose(obj) returns; return how to undo it."""
    saved = {}
    for obj in bpy.data.objects:
        if obj.type not in ('MESH', 'CURVE') or obj.hide_render or not obj.material_slots:
            continue
        saved[obj.name] = [slot.material for slot in obj.material_slots]
        material = choose(obj)
        for slot in obj.material_slots:
            slot.material = material
    return saved


def restore_materials(saved):
    for name, materials in saved.items():
        for slot, material in zip(bpy.data.objects[name].material_slots, materials):
            slot.material = material


def kind(obj):
    return obj.name.split('.')[0]


def bake_mask(path, camera_object, size):
    water = flat('mask-water', (1.0, 0.0, 0.0))
    still = flat('mask-still', (0.0, 0.0, 0.0))
    sway = {name: flat(f'mask-{name}', (0.0, weight, 0.0)) for name, weight in SWAY.items()}
    saved = swap_materials(lambda obj: water if kind(obj) in FLOATING else sway.get(kind(obj), still))
    pixels, seconds = render_float(camera_object, size)
    restore_materials(saved)
    out = np.zeros_like(pixels)
    seen = pixels[:, 3] > 0.5
    out[:, 0] = np.where(seen, pixels[:, 0], 0.0)
    out[:, 1] = np.where(seen, pixels[:, 1], 0.0)
    out[:, 3] = 1.0
    save_map(path, out, size)
    return seconds


def bake_ground(path):
    """Walkable height from straight above; leaves and branches hidden."""
    size = GROUND['size']
    top = render.camera('top', Vector((0.0, 0.0, 10.0)), Vector((0.0, 0.0, 0.0)), ortho=GROUND['x1'] - GROUND['x0'])
    top.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)  # straight down, image up = +y: to_track_quat is undefined here
    bpy.context.view_layer.update()
    hidden = [obj for obj in bpy.data.objects if not obj.hide_render and (obj.type == 'CURVE' or kind(obj) in NOT_GROUND)]
    render.hide(hidden, True)
    saved = flag_objects(lambda obj: 0.5 if kind(obj) == 'water' else 1.0)
    pixels, seconds = render_float(top, size, override=height_override())
    unflag_objects(saved)
    render.hide(hidden, False)
    seen = pixels[:, 3] > 0.5
    out = np.zeros_like(pixels)
    out[:, 0], out[:, 1] = split16(pixels[:, 0])
    out[:, 2] = np.where(seen, pixels[:, 2], 0.0)
    out[:, 3] = 1.0
    save_map(path, out, size)
    meta = {
        **GROUND, 'low': HEIGHT_RANGE[0], 'high': HEIGHT_RANGE[1],
        'layout': 'Blender x,y; first PNG row = y1 (three.js z = -y1); red/green = 16-bit height from low to high; blue: 255 stone, 128 water, 0 none',
    }
    return seconds, meta


def bake_sun(path, sun_direction):
    """A shadow map: depth seen from the sun, everything but the familiar."""
    target = SUN_VIEW['target']
    view = render.camera('sun-view', target - Vector(sun_direction) * SUN_VIEW['distance'], target, ortho=SUN_VIEW['orthoScale'])
    seconds = render.bake_depth(path, view, SUN_VIEW['size'])
    meta = {
        'size': SUN_VIEW['size'], 'orthoScale': SUN_VIEW['orthoScale'], 'near': render.NEAR, 'far': render.FAR,
        'position': render.three(view.location), 'target': render.three(target),
        'depth': 'packed as the iso depth map; up = world up, as three.js lookAt',
    }
    return seconds, meta
