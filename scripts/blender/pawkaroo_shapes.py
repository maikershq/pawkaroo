"""Shared moulds and matte finishes for Pawkaroo's miniature terrain."""
import math

import bpy
from mathutils import Vector

from park_map import FLOOR

PI = math.pi
IVORY, BLUE = 'ffe7be', '334cf6'


# u runs across the screen and v recedes into the scene. The square base sits
# at 45 degrees to those axes. All heights, including the walk map, use Z up.
def pos(u, v, z=0):
    return Vector(((u - v) / math.sqrt(2), (u + v) / math.sqrt(2), z))


def coat(obj, color, bevel=0):
    mat = bpy.data.materials.get(color)
    if mat is None:
        mat = bpy.data.materials.new(color)
        mat.use_nodes = True
        node = mat.node_tree.nodes.get('Principled BSDF')
        rgb = [int(color[i:i+2], 16) / 255 for i in (0, 2, 4)]
        node.inputs['Base Color'].default_value = [((c + .055) / 1.055) ** 2.4 for c in rgb] + [1]
        node.inputs['Roughness'].default_value = .54
        node.inputs['Specular IOR Level'].default_value = .29
    obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    if bevel:
        edge = obj.modifiers.new('Soft edge', 'BEVEL')
        edge.width, edge.segments = bevel, 6
        obj.modifiers.new('Broad faces', 'WEIGHTED_NORMAL')
    return obj


def pebble(color, at, size, angle=0, tilt=0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, location=pos(*at))
    obj = bpy.context.object
    obj.scale = size if isinstance(size, tuple) else (size,) * 3
    obj.rotation_euler = (tilt, 0, PI/4 + angle)
    return coat(obj, color)


def box(color, at, dims, angle, radius):
    bpy.ops.mesh.primitive_cube_add(size=1, location=pos(*at))
    obj = bpy.context.object
    for vertex in obj.data.vertices:
        for i, size in enumerate(dims):
            vertex.co[i] *= size
    obj.rotation_euler.z = PI/4 + angle
    return coat(obj, color, radius)


def rod(color, start, end, radius, bevel=None):
    a, b = pos(*start), pos(*end)
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=radius, depth=(a-b).length, location=(a+b)/2)
    obj = bpy.context.object
    obj.rotation_euler = (b-a).to_track_quat('Z', 'Y').to_euler()
    return coat(obj, color, radius * .9 if bevel is None else bevel)


def loft(name, color, rings, closed=False):
    points = [p for ring in rings for p in ring]
    n, m = len(rings[0]), len(points)
    faces = []
    for i in range(0, m if closed else m-n, n):
        for j in range(n):
            a, b = i+j, i+(j+1) % n
            faces.append((a, b, (b+n) % m, (a+n) % m))
    if not closed:
        faces.extend([tuple(reversed(range(n))), tuple(range(m-n, m))])
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return coat(obj, color)


def base(color, *, water=None):
    def ring(r, z):
        pts = []
        for i, (x, y) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
            for j in range(33):
                t = (i+j/32)*PI/2
                pts.append((1.45*x + r*math.cos(t), 1.45*y + r*math.sin(t), z))
        return pts

    def layer(color, profile, closed=False):
        return loft('Plinth', color, [ring(r, z) for r, z in profile], closed)

    layer(BLUE, [(.87, -.35), (.93, -.34), (.98, -.30), (1, -.24),
                 (1, -.075), (.995, -.05), (.98, -.04), (.95, -.04)])
    layer(IVORY, [(.98, -.045), (1, -.025), (1, .123), (.992, .155),
                  (.969, .181), (.94, .19), (.872, .19), (.841, .18),
                  (.82, .154), (.817, .12), (.817, -.045)], True)
    level = water[1] if water else FLOOR
    ground = layer(color, [(.82, -.045), (.82, level), (.80, level), (.68, level)])
    if water:
        ground.name = water[0]
    for side in (-1, 1):
        pebble(BLUE, (.116*side, -3.055, .0), (.232, .113, .289), tilt=.22)
        pebble(IVORY, (.119*side, -3.165, .047), .077)


def hill(color, u, v, width, depth, height):
    rings = []
    # Rounded cap with a gentle taper to the foot, like blow-moulded vinyl.
    for i in range(33):
        a = i * (PI/2) / 32
        t = math.sin(a)
        r = (max(0, math.cos(a)) ** .63) * (1 - .19*t)
        rings.append([pos(u + width*r*math.cos(j*PI/32), v + depth*r*math.sin(j*PI/32),
                          FLOOR-.018 + height*t) for j in range(64)])
    loft('Mound', color, rings)


def bush(u, v, color):
    for x, y, z, r in ((.04, .20, .58, .38), (-.22, -.04, .32, .385), (.29, .004, .29, .34)):
        pebble(color, (u+x, v+y, FLOOR+z), r)


def lotus(u, v, size):
    pebble('38b999', (u, v, .13), (.63*size, .51*size, .086))
    for i in range(7):
        a = i * 2*PI/7
        pebble('ffb0ca' if i % 2 else 'ffd4d6',
               (u-.241*size*math.sin(a), v+.241*size*math.cos(a), .203+.12*size),
               (.15*size, .255*size, .108*size), a, .51)
    pebble('ffcb55', (u, v, .212+.173*size), .159*size)
