"""The familiar for Blender renders, from apps/lab/familiar-look.json: the same
face rule (eyes with catchlights, mouth, cheek blush, moods) and skin (moss,
glow) the live familiar draws on the phone, so portraits, icons and the app
show one creature. Face parts sit where a ray from the body's centre leaves the
lumpy body, so none sinks into a lump or floats over a dip.
"""

import colorsys
import json
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

import look_geometry as geo
import look_materials as mats

LOOK_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'apps', 'lab', 'familiar-look.json')
with open(LOOK_PATH, encoding='utf-8') as handle:
    LOOK = json.load(handle)
SQUASH = 0.86
UP = Vector((0, 0, 1))
GLOW_TO_EMISSION = 0.5  # the live shader's glow term, in Cycles emission strength


def eye_size(feral, radius):
    """Eyes narrow and widen with feral, as in packages/core creature.js (height 4+(1-f)*9, width 5+3f)."""
    return 0.13 * radius * (5 + 3 * feral) / 5.6, 0.19 * radius * (4 + (1 - feral) * 9) / 11.2


def stroke_mesh(name, arc, thickness, up=False, segments=28):
    """The live face's bendStroke (apps/lab/pet-face.js): an arc, chord 1 wide, centred, rounded ends."""
    turn = max(0.05, arc)
    chord = 2 * math.sin(turn / 2)
    middle = (1 + math.cos(turn / 2)) / 2
    verts = []
    for index in range(segments + 1):
        u = index / segments
        taper = math.sqrt(min(1.0, math.sin(math.pi * u) * 3))
        angle = -math.pi / 2 - turn / 2 + u * turn
        for v in (-0.5, 0.5):
            r = 1 + (v if up else -v) * thickness * chord * taper  # keeps faces pointing out, as pet-face.js
            y = (r * math.sin(angle) + middle) / chord
            verts.append(((r * math.cos(angle)) / chord, -y if up else y, 0.0))
    faces = [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(segments)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    return mesh


def blush(name, colour, strength):
    """A soft pink spot: full in the middle of the decal, gone at its edge."""
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    nodes.clear()
    coords = nodes.new('ShaderNodeTexCoord')
    # Distance across the decal (x, y), not through it: every visible point of a flat ellipsoid is 1 from its centre in 3D.
    flat = nodes.new('ShaderNodeVectorMath')
    flat.operation = 'MULTIPLY'
    flat.inputs[1].default_value = (1.0, 1.0, 0.0)
    links.new(coords.outputs['Object'], flat.inputs[0])
    length = nodes.new('ShaderNodeVectorMath')
    length.operation = 'LENGTH'
    links.new(flat.outputs['Vector'], length.inputs[0])
    fade = nodes.new('ShaderNodeMapRange')
    fade.inputs['From Min'].default_value, fade.inputs['From Max'].default_value = 1.0, 0.0
    fade.inputs['To Max'].default_value = strength
    fade.interpolation_type = 'SMOOTHSTEP'
    links.new(length.outputs['Value'], fade.inputs['Value'])
    shader = nodes.new('ShaderNodeBsdfPrincipled')
    shader.inputs['Base Color'].default_value = (*colour, 1.0)
    shader.inputs['Roughness'].default_value = 0.6
    links.new(fade.outputs['Result'], shader.inputs['Alpha'])
    output = nodes.new('ShaderNodeOutputMaterial')
    links.new(shader.outputs[0], output.inputs['Surface'])
    return material


def srgb(hex_colour):
    return tuple((int(hex_colour[i:i + 2], 16) / 255) ** 2.2 for i in (1, 3, 5))


def build_familiar(centre, radius, hue, feral, forward, mood='calm', squash=SQUASH):
    """The body, face and blush, facing forward (a horizontal vector). Returns every object made."""
    skin = LOOK['skin']
    hue = (hue % 360) / 360
    shade = lambda s, v: tuple(c ** 2.2 for c in colorsys.hsv_to_rgb(hue, s, v))  # noqa: E731
    body_material = mats.jade('jade', shade(0.92, 0.38), shade(0.86, 0.72), shade(0.62, 0.92), moss=skin['moss'], glow=skin['glow'] * GLOW_TO_EMISSION)
    body = geo.ellipsoid('familiar', centre, radius, squash, body_material, lumps=0.035, seed=4.0)
    bpy.context.view_layer.update()
    forward = Vector((forward.x, forward.y, 0)).normalized()
    side = UP.cross(forward).normalized()
    parts = [body]

    def place(lateral, vertical):
        """Where the face direction (lateral, vertical) leaves the body: point, normal, and a basis on the skin."""
        ahead = math.sqrt(max(0.0, 1 - lateral ** 2 - vertical ** 2))
        direction = side * lateral + forward * ahead + UP * vertical
        hit, point, normal, _ = body.ray_cast(Vector((0, 0, 0)), Vector((direction.x, direction.y, direction.z * squash)), distance=10 * radius)
        if not hit:
            point, normal = direction * radius, direction
        point, normal = body.matrix_world @ point, normal.normalized()
        x = UP.cross(normal).normalized()
        y = normal.cross(x).normalized()
        return point, normal, x, y

    def orient(obj, x, y, normal):
        obj.rotation_mode = 'QUATERNION'
        obj.rotation_quaternion = Matrix((x, y, normal)).transposed().to_quaternion()

    face, eyes, look = LOOK['moods'].get(mood, LOOK['moods']['calm']), LOOK['eyes'], LOOK
    width, height = (size * eyes['scale'] * face['eyes'] for size in eye_size(feral, radius))
    closed = min(1.0, face['happy'] + face['sleep'])
    ink = mats.obsidian('obsidian')
    shine = bpy.data.materials.new('catchlight')
    graph = mats.Graph(shine)
    graph.output(graph.node('ShaderNodeEmission', inputs={'Color': (1, 1, 1), 'Strength': 3.0}).outputs[0])
    for sign in (-1, 1):
        point, normal, x, y = place(eyes['lateral'] * sign, eyes['vertical'])
        if closed < 0.5:
            lid = 1 - 0.45 * face['lid']
            h = height * lid
            middle = point - normal * 0.012 * radius - y * height * (1 - lid) * 0.5
            eye = geo.ellipsoid(f'eye.{sign}', middle, 1.0, 1.0, ink, segments=48)
            orient(eye, x, y, normal)
            eye.scale = (width, h, eyes['depth'] * radius)
            parts.append(eye)
            for index, glint in enumerate(look['catchlights']):
                front = math.sqrt(max(0.0, 1 - glint['x'] ** 2 - glint['y'] ** 2))
                at = middle + x * glint['x'] * width + y * glint['y'] * h + normal * front * eyes['depth'] * radius
                spot = geo.ellipsoid(f'catchlight.{sign}.{index}', at, 1.0, 1.0, shine, segments=16)
                orient(spot, x, y, normal)
                spot.scale = (glint['r'] * width, glint['r'] * h, 0.004 * radius)
                parts.append(spot)
        else:
            shape = look['closedEyes']
            happy = face['happy'] >= face['sleep']
            stroke = geo.link(bpy.data.objects.new(f'closed.{sign}', stroke_mesh('closed', shape['arc'] * (1 if happy else 0.8), shape['thickness'], up=happy)))
            stroke.data.materials.append(ink)
            stroke.location = point + normal * 0.02 * radius
            orient(stroke, x, y, normal)
            stroke.scale = (shape['width'] * radius * face['eyes'],) * 3
            parts.append(stroke)
    mouth = look['mouth']
    point, normal, x, y = place(0.0, mouth['vertical'])
    smile = geo.link(bpy.data.objects.new('mouth', stroke_mesh('mouth', mouth['arc'] * max(0.05, face['smile']), mouth['thickness'])))
    smile.data.materials.append(ink)
    smile.location = point + normal * 0.02 * radius
    orient(smile, x, y, normal)
    smile.scale = (mouth['width'] * radius,) * 3
    parts.append(smile)
    cheeks = look['cheeks']
    pink = blush('blush', srgb(cheeks['colour']), cheeks['strength'])
    for sign in (-1, 1):
        point, normal, x, y = place(cheeks['lateral'] * sign, cheeks['vertical'])
        spot = geo.ellipsoid(f'blush.{sign}', point + normal * 0.006 * radius, 1.0, 1.0, pink, segments=32)
        orient(spot, x, y, normal)
        spot.scale = (cheeks['radius'] * radius, cheeks['radius'] * radius * 0.8, 0.01 * radius)
        parts.append(spot)
    return parts, body
