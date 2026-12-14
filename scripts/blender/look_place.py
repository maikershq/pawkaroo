"""The pieces every composition builds its place from.

A composition (habitat.py, habitat_built.py) answers one question: where the
stones go, how high the water sits, where the familiar stands. The bake loop
around it lives in look_scene.py; the two calls it needs to lay stone and water
live here, so a second module of places can build with them without importing
the first.

    blender -b -P scripts/blender/habitat.py -- --biome sea --out DIR
"""

import bmesh
import bpy

import look_geometry as geo
import look_materials as mats

# The diorama's own frame in Blender z: the bottom of the plinth, and the floor
# the beds and pools are cut down to. Every composition shares them, so a plate
# from one biome sits beside another as the same depth of block.
BOTTOM, FLOOR = -1.5, -1.3


def water_surface(x0, x1, y0, y1, top, material=None, floor=None):
    """A flat lid over the pool from `floor` (the diorama floor by default) to `top`."""
    mesh = bpy.data.meshes.new('water')
    bm = bmesh.new()
    bottom = (FLOOR if floor is None else floor) - 0.01
    base = bm.faces.new([bm.verts.new((x, y, bottom)) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))])
    lid = bmesh.ops.extrude_face_region(bm, geom=[base])
    for vert in [item for item in lid['geom'] if isinstance(item, bmesh.types.BMVert)]:
        vert.co.z = top
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(material or mats.water('water'))
    geo.link(bpy.data.objects.new('water', mesh))


def block(name, lo, hi, material, rng, jitter=0.01):
    """One block of stone: the call every composition makes, so they all weather alike."""
    return geo.box(name, lo, hi, material, jitter=jitter, rng=rng)
