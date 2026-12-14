"""Cameras, light and the baked outputs of a habitat look test.

A habitat state is baked once into three images that a phone can composite
without a GPU path tracer:

- plate.png: the habitat without its familiar, transparent background, the
  isometric camera of the app;
- depth.png: linear camera depth of the same view, 16 bits packed into the red
  (high byte) and green (low byte) channels, so a live familiar drawn with the
  same orthographic camera is hidden by whatever stands in front of it;
- env.png: an equirectangular view from the familiar's perch, so the live
  familiar reflects and is tinted by the place it sits in.

meta.json carries the camera, sun and perch in three.js axes (Y up), which is
everything the live renderer needs to line the familiar up with the plate.
Blender is Z up: three.js (x, y, z) = Blender (x, z, -y).
"""

import json
import math
import os
import tempfile
import time

import bpy
from mathutils import Vector

import look_geometry as geo
import look_materials as mats

NEAR, FAR = 1.0, 60.0
ORTHO_SCALE = 7.4
# Share of the frame left empty around the diorama, split top and bottom.
MARGIN = 0.05
ISO_DIRECTION = Vector((10, -10, 8.6)).normalized()
SUN_DIRECTION = Vector((0.42, 0.62, -0.66)).normalized()
SUN = {'strength': 3.2, 'colour': (1.0, 0.96, 0.9)}


def three(vector):
    return [round(vector.x, 5), round(vector.z, 5), round(-vector.y, 5)]


def world_and_sun():
    """One warm sun and a cool sky: the sun gives the blocks their shape, the
    sky fills only what the sun misses, so a wall's two faces separate instead
    of both running to white. Nothing here is strong enough to reach AgX's
    shoulder, which is where a plate stops looking made and starts looking grey.

    The fill is warm rather than blue, and that is deliberate: the familiar is
    shaded in a warm mauve (SHADE_TINT in pet-character.js), so a blue bounce on
    the stones made the habitat and the creature look lit by two different suns.
    The sky stays the cool half of the pair, weaker than it was, so the shadow
    side still reads as sky light rather than as a second lamp.
    """
    scene = bpy.context.scene
    world = bpy.data.worlds.new('sky')
    scene.world = world
    graph = mats.Graph(world)
    background = graph.node('ShaderNodeBackground', inputs={'Color': (0.6, 0.75, 0.98), 'Strength': 0.4})
    output = graph.node('ShaderNodeOutputWorld')
    graph.tree.links.new(background.outputs[0], output.inputs['Surface'])
    for name, direction, energy, colour, shadow in (
        ('sun', SUN_DIRECTION, SUN['strength'], SUN['colour'], True),
        ('fill', Vector((-1.0, 1.0, -0.9)), 0.24, (1.0, 0.93, 0.9), False),
    ):
        data = bpy.data.lights.new(name, 'SUN')
        data.energy, data.color, data.angle, data.use_shadow = energy, colour, math.radians(12.0 if shadow else 30.0), shadow
        obj = geo.link(bpy.data.objects.new(name, data))
        obj.rotation_mode = 'QUATERNION'
        obj.rotation_quaternion = Vector(direction).normalized().to_track_quat('-Z', 'Y')


def camera(name, location, aim, ortho=None, lens=50.0):
    data = bpy.data.cameras.new(name)
    obj = geo.link(bpy.data.objects.new(name, data))
    if ortho:
        data.type, data.ortho_scale = 'ORTHO', ortho
    else:
        data.lens = lens
    data.clip_start, data.clip_end = NEAR, FAR
    obj.location = location
    obj.rotation_mode = 'QUATERNION'
    obj.rotation_quaternion = (Vector(aim) - Vector(location)).to_track_quat('-Z', 'Y')
    bpy.context.view_layer.update()  # matrix_world is read right away by depth_material
    return obj


def iso_camera(aim, ortho=ORTHO_SCALE):
    return camera('iso', Vector(aim) + ISO_DIRECTION * 30, aim, ortho=ortho)


def alpha_box(path, size):
    """The box that holds the diorama: (x0, y0, x1, y1) in pixels, y down, None when empty.

    Read off the render's own alpha, so it describes what is on the plate rather
    than what the composition meant to draw.
    """
    import numpy as np

    image = bpy.data.images.load(path)
    pixels = np.empty(size * size * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    # Blender stores the bottom row first; flip to y down so the box matches the picture.
    filled = pixels.reshape(size, size, 4)[:, :, 3][::-1, :] > 0.5
    rows = np.flatnonzero(filled.any(axis=1))
    columns = np.flatnonzero(filled.any(axis=0))
    if rows.size == 0 or columns.size == 0:
        return None
    return (int(columns[0]), int(rows[0]), int(columns[-1]) + 1, int(rows[-1]) + 1)


def frame(aim, ortho=ORTHO_SCALE, margin=MARGIN, probe=256, wider=1.7):
    """Aim and scale that centre the diorama and leave `margin` of the frame empty.

    The probe is deliberately wider than the finished shot (wider=1.7): measuring
    a silhouette through the camera that is clipping it gives a box with one edge
    glued to the frame, and every number computed from it is wrong. One sample is
    enough, because alpha only says whether a ray hit anything.

    Without this the camera is a guess, and a guess crops the tree as soon as the
    canopy grows. A composition that is still cut after fitting is louder than a
    cropped plate: the plate is what a phone shows.
    """
    ortho = ortho or ORTHO_SCALE
    wide = ortho * wider
    scene = bpy.context.scene
    settings(probe, 1)
    shot = iso_camera(aim, wide)
    path = os.path.join(tempfile.mkdtemp(), 'probe.png')
    scene.camera = shot
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    box = alpha_box(path, probe)
    data = shot.data
    bpy.data.objects.remove(shot)
    bpy.data.cameras.remove(data)
    if box is None:
        return Vector(aim), ortho
    # Pixels to world: the probe covers `wide` units across `probe` pixels.
    units = wide / probe
    centre = ((box[0] + box[2]) / 2, (box[1] + box[3]) / 2)
    reach = max(box[2] - box[0], box[3] - box[1])
    # Screen right is f x up and screen up is right x f, with f the way the camera looks.
    forward = -ISO_DIRECTION
    right = forward.cross(Vector((0, 0, 1))).normalized()
    up = right.cross(forward).normalized()
    shift = right * ((centre[0] - probe / 2) * units) + up * ((probe / 2 - centre[1]) * units)
    fitted = wide * reach / (probe * (1 - 2 * margin))
    print(f'frame: box {box} of {probe}, shift {tuple(round(v, 3) for v in shift)}, ortho {round(fitted, 3)}')
    return Vector(aim) + shift, round(fitted, 4)


def settings(size, samples, transparent=True, height=None):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    preferences = bpy.context.preferences.addons['cycles'].preferences
    try:
        preferences.compute_device_type = 'METAL'
        preferences.get_devices()
        for device in preferences.devices:
            device.use = True
        scene.cycles.device = 'GPU'
    except (TypeError, AttributeError) as error:
        print('cycles: GPU unavailable,', error)
    cycles = scene.cycles
    cycles.samples = samples
    cycles.use_denoising = samples > 4
    # Bounce counts stay where they were measured. Cutting them to 4/2/2 moved the
    # plate by 0.45 %, and the loops below already skip caustics: a matte diorama
    # under one sun does not pay for the bounces it cannot use, and the rest are
    # load-bearing.
    cycles.max_bounces, cycles.diffuse_bounces, cycles.glossy_bounces = 8, 3, 4
    cycles.transmission_bounces, cycles.transparent_max_bounces, cycles.volume_bounces = 8, 12, 0
    cycles.adaptive_threshold = 0.02
    cycles.caustics_reflective = cycles.caustics_refractive = False
    cycles.blur_glossy = 1.0
    cycles.filter_width = 1.5
    scene.render.resolution_x = size
    scene.render.resolution_y = height or size
    scene.render.film_transparent = transparent
    # The bake renders six views of one scene. Without this, Cycles rebuilds the
    # whole scene — every block's subdivision and displacement — before each of
    # them, which is why a one-sample depth pass could cost more than the plate.
    scene.render.use_persistent_data = True
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.color_depth = '8'
    # Not AgX: it walks every bright colour toward the same grey, and a toy
    # palette lives entirely up there (a cream top face measured 188,189,185
    # under AgX, and 184,177,159 under Standard). Standard keeps the palette's
    # own chroma, which is what the paper UI and the card art are drawn with.
    scene.view_settings.view_transform = 'Standard'
    try:
        scene.view_settings.look = 'None'
    except TypeError:
        pass
    scene.view_settings.exposure = 0.0
    bpy.context.view_layer.material_override = None


def shoot(path, camera_object):
    scene = bpy.context.scene
    scene.camera = camera_object
    scene.render.filepath = path
    started = time.time()
    bpy.ops.render.render(write_still=True)
    return round(time.time() - started, 2)


def hide(objects, hidden):
    for obj in objects:
        obj.hide_render = hidden


def depth_material(camera_object):
    """Emission = linear distance along the view axis, mapped NEAR..FAR to 0..1."""
    forward = camera_object.matrix_world.to_quaternion() @ Vector((0, 0, -1))
    offset = forward.dot(camera_object.matrix_world.translation) + NEAR
    material = bpy.data.materials.new('depth')
    g = mats.Graph(material)
    position = g.node('ShaderNodeNewGeometry').outputs['Position']
    dot = g.node('ShaderNodeVectorMath', operation='DOT_PRODUCT')
    g.tree.links.new(position, dot.inputs[0])
    dot.inputs[1].default_value = forward
    value = g.math('DIVIDE', g.math('SUBTRACT', dot.outputs['Value'], offset), FAR - NEAR)
    emit = g.node('ShaderNodeEmission', inputs={'Color': (1, 1, 1), 'Strength': value})
    g.output(emit.outputs[0])
    return material


def bake_depth(path, camera_object, size):
    """Render depth to EXR (scene-linear floats), then pack it as 16-bit RG in a PNG."""
    import numpy as np

    settings(size, 1)
    scene = bpy.context.scene
    scene.cycles.filter_width = 0.01
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '32'
    bpy.context.view_layer.material_override = depth_material(camera_object)
    raw = os.path.join(tempfile.mkdtemp(), 'depth.exr')
    seconds = shoot(raw, camera_object)
    scene.view_settings.exposure = 0.0
    bpy.context.view_layer.material_override = None
    image = bpy.data.images.load(raw)
    pixels = np.empty(size * size * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    pixels = pixels.reshape(-1, 4)
    value = np.where(pixels[:, 3] > 0.5, np.clip(pixels[:, 0], 0.0, 1.0), 1.0)
    packed = np.rint(value * 65535.0).astype(np.uint32)
    out = np.zeros((size * size, 4), dtype=np.float32)
    out[:, 0] = (packed >> 8) / 255.0
    out[:, 1] = (packed & 255) / 255.0
    out[:, 3] = 1.0
    target = bpy.data.images.new('depth-packed', size, size, alpha=True)
    target.colorspace_settings.name = 'Non-Color'
    target.pixels.foreach_set(out.ravel())
    target.filepath_raw = path
    target.file_format = 'PNG'
    target.save()
    return seconds


def bake_env(path, centre, size=512):
    """An equirectangular view from the perch, image centre facing +X (three.js +X)."""
    settings(size, 32, transparent=False, height=size // 2)
    pano = camera('pano', centre, Vector(centre) + Vector((1, 0, 0)))
    pano.data.type = 'PANO'
    try:
        pano.data.panorama_type = 'EQUIRECTANGULAR'
    except AttributeError:
        pano.data.cycles.panorama_type = 'EQUIRECTANGULAR'
    pano.data.clip_start = 0.05
    return shoot(path, pano)


# What a phone downloads per habitat state: the plate lossy (it is a picture), the
# depth lossless (it is data: one wrong byte puts a stone in front of the familiar).
WEBP_QUALITY = {'plate': 90, 'depth': 100, 'env': 80, 'mask': 100, 'ground': 100, 'sun': 100}


def to_webp(png, kind):
    """Re-encode a baked PNG as WebP (quality 100 is lossless in Blender) and drop the PNG."""
    scene = bpy.context.scene
    image = bpy.data.images.load(png)
    image.colorspace_settings.name = 'Non-Color'
    target = png[:-4] + '.webp'
    scene.render.image_settings.file_format = 'WEBP'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.quality = WEBP_QUALITY[kind]
    scene.view_settings.view_transform = 'Standard'
    image.save_render(target, scene=scene)
    bpy.data.images.remove(image)
    os.remove(png)
    return os.path.basename(target)


def write_meta(path, habitat, iso, aim, perch, radius, deck, size, timings, files=None, extra=None):
    meta = {
        'size': size,
        'habitat': habitat,
        'camera': {'position': three(iso.location), 'target': three(Vector(aim)), 'orthoScale': iso.data.ortho_scale, 'near': NEAR, 'far': FAR},
        'sun': {'direction': three(SUN_DIRECTION), 'colour': SUN['colour'], 'strength': SUN['strength']},
        'perch': three(Vector(perch)),
        'radius': radius,
        'deck': deck,
        'depth': 'red = high byte, green = low byte of round(65535 * (distance - near) / (far - near))',
        'timings': timings,
        'files': files or {},
        'bytes': {kind: os.path.getsize(os.path.join(os.path.dirname(path), name)) for kind, name in (files or {}).items()},
        **(extra or {}),
    }
    with open(path, 'w') as handle:
        json.dump(meta, handle, indent=2)


def export_glb(path, rng):
    """Write the built habitat as one GLB (modifiers applied, curves meshed, a
    per-block tint in COLOR_0) so another renderer can light the same geometry."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in [item for item in bpy.data.objects if item.type == 'CURVE']:
        mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph))
        meshed = geo.link(bpy.data.objects.new(obj.name, mesh))
        meshed.matrix_world = obj.matrix_world
        bpy.data.objects.remove(obj)
    tints = {'limestone': (0.46, 0.42, 0.35), 'pebble': (0.55, 0.5, 0.42), 'ledge': (0.5, 0.33, 0.17)}
    for obj in [item for item in bpy.data.objects if item.type == 'MESH' and item.data.materials]:
        base = tints.get(obj.data.materials[0].name)
        if base is None:
            continue
        shade = rng.uniform(0.7, 1.15)
        colours = obj.data.color_attributes.new('tint', 'FLOAT_COLOR', 'POINT')
        colours.data.foreach_set('color', [c for _ in obj.data.vertices for c in (base[0] * shade, base[1] * shade, base[2] * shade, 1.0)])
        obj.data.color_attributes.active_color = colours
    options = dict(filepath=path, export_format='GLB', export_apply=True, export_yup=True, export_cameras=False, export_lights=False)
    try:
        bpy.ops.export_scene.gltf(export_vertex_color='ACTIVE', **options)
    except TypeError:
        bpy.ops.export_scene.gltf(**options)
