"""Procedural Cycles materials for the habitat look tests.

Every material is built from noise and Voronoi nodes, so the look tests need
no image textures and no downloads. Colours are linear (Blender's working
space), not sRGB hex. Stone reads its colour from world position, so blocks
that sit side by side share one continuous surface; the water level is baked
into the stone shader as the line where the damp band, the underwater tint
and the fake caustics begin.
"""

import bpy


def srgb(colour):
    """A palette colour — what it looks like on screen — in Blender's linear space.

    Palettes are written the way a designer reads them, so a cream is (0.93,
    0.90, 0.81). A shader wants that value un-gamma'd: fed straight in, every
    block renders a stop and a half too bright, the plate blows through AgX's
    shoulder and the whole diorama comes out the same pale grey.
    """
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in colour[:3])


# The characters ink their outline in #33200F (characters/bonk.character.json)
# and shade in a warm mauve (SHADE_TINT in pet-character.js), so the diorama edges
# go dark and warm rather than black or bright. This is a lighter brown from that
# same family on purpose: mixed at 15 % it has to read as pencil, and the
# character's own ink at that strength would read as an outline round every block.
INK = (0.33, 0.22, 0.15)


def handmade(g, position, bow=1.5, strength=0.6, grain=26.0, tooth=0.45):
    """The normal of a surface smoothed by hand, not moulded.

    An injection-moulded block is planar: its highlight is a straight band and
    its colour is a machine gradient, which is what reads as plastic next to a
    flat-shaded character. Two scales of height put that right without bringing
    back grit — a slow bow, because a pressed slab is never quite flat, and a
    coarse tooth, the grain of the material itself. Both are height only: they
    change where the light lands, never what the block is painted, so the plate
    stays clean at card size while its gradient stops being mathematical. The
    scale is deliberately coarse: a fine grain vanishes by the time 1024 px is
    drawn at card size, and the denoiser takes the rest of it.
    """
    pressed = g.node('ShaderNodeBump', inputs={
        'Strength': strength, 'Distance': 0.09, 'Height': g.noise(position, bow, 3.0, 0.55, 0.3),
    })
    grain_bump = g.node('ShaderNodeBump', inputs={
        'Strength': tooth, 'Distance': 0.018, 'Height': g.noise(position, grain, 3.0, 0.6),
        'Normal': pressed.outputs['Normal'],
    })
    return grain_bump.outputs['Normal']


def inked(g, colour, amount=0.15, start=0.55, ink=INK):
    """Draw a line of ink round a form, the way the characters are drawn.

    Facing falls to zero at the silhouette, so a mix toward the ink brown by
    (1 - facing) darkens exactly the edge the camera sees, and any size of block
    gets the same width in screen space. That is the one thing the diorama and
    the familiar can share outright: the familiar is inked at 1.5 px
    (OUTLINE_PIXELS in pet-character.js), so the habitat is inked too, faintly,
    instead of ending in a bare highlight. Pointiness and a shading bevel were
    both tried first and both silently did nothing on smooth-shaded geometry.
    """
    facing = g.node('ShaderNodeLayerWeight', inputs={'Blend': 0.35}).outputs['Facing']
    line = g.math('MULTIPLY', g.mask(facing, start, 1.0), amount)
    return g.mix(line, colour, srgb(ink))


def matte(g, colour, roughness=0.9, normal=None):
    """A matte clay skin: pigment, no clearcoat, almost no specular.

    Principled's default specular is IOR 1.45, which is the Fresnel of polished
    plastic; dropping it is most of the difference between a toy and a package.
    A clearcoat is the rest of it, and there is none.
    """
    wire = {'Base Color': colour, 'Roughness': roughness, 'Specular IOR Level': 0.18}
    if normal is not None:
        wire['Normal'] = normal
    return g.principled(**wire)


def tree_of(owner):
    if hasattr(owner, 'use_nodes'):
        try:
            owner.use_nodes = True
        except (AttributeError, TypeError):
            pass
    tree = owner.node_tree
    tree.nodes.clear()
    return tree


def socket(sockets, key):
    for item in sockets:
        if item.identifier == key:
            return item
    for item in sockets:
        if item.name == key and getattr(item, 'enabled', True):
            return item
    raise KeyError(key)


class Graph:
    """A thin builder over a node tree: values or sockets go in, sockets come out."""

    def __init__(self, owner):
        self.tree = tree_of(owner)

    def node(self, kind, inputs=None, **props):
        made = self.tree.nodes.new(kind)
        for key, value in props.items():
            setattr(made, key, value)
        for key, value in (inputs or {}).items():
            self.feed(made, key, value)
        return made

    def feed(self, made, key, value):
        target = socket(made.inputs, key)
        if isinstance(value, bpy.types.NodeSocket):
            self.tree.links.new(value, target)
        elif target.type == 'RGBA' and isinstance(value, tuple) and len(value) == 3:
            target.default_value = (*value, 1.0)
        else:
            target.default_value = value

    def math(self, op, a, b=0.0, clamp=False):
        made = self.node('ShaderNodeMath', operation=op, use_clamp=clamp)
        self.feed(made, made.inputs[0].identifier, a)
        if len(made.inputs) > 1:
            target = made.inputs[1]
            if isinstance(b, bpy.types.NodeSocket):
                self.tree.links.new(b, target)
            else:
                target.default_value = b
        return made.outputs[0]

    def ramp(self, fac, stops):
        made = self.node('ShaderNodeValToRGB')
        self.feed(made, 'Fac', fac)
        elements = made.color_ramp.elements
        while len(elements) < len(stops):
            elements.new(0.5)
        for element, (position, colour) in zip(elements, stops):
            element.position = position
            element.color = (*colour, 1.0) if len(colour) == 3 else colour
        return made.outputs['Color']

    def mask(self, fac, low, high):
        """0 below low, 1 above high, linear between (map range, clamped)."""
        made = self.node('ShaderNodeMapRange', clamp=True)
        self.feed(made, 'Value', fac)
        self.feed(made, 'From Min', low)
        self.feed(made, 'From Max', high)
        return made.outputs['Result']

    def mix(self, fac, a, b, blend='MIX'):
        made = self.node('ShaderNodeMix', data_type='RGBA', blend_type=blend, clamp_result=True)
        self.feed(made, 'Factor_Float', fac)
        self.feed(made, 'A_Color', a)
        self.feed(made, 'B_Color', b)
        return socket(made.outputs, 'Result_Color')

    def noise(self, vector, scale, detail=6.0, roughness=0.55, distortion=0.0):
        made = self.node('ShaderNodeTexNoise', inputs={'Vector': vector, 'Scale': scale, 'Detail': detail, 'Roughness': roughness, 'Distortion': distortion})
        return made.outputs['Fac']

    def voronoi_edge(self, vector, scale):
        made = self.node('ShaderNodeTexVoronoi', feature='DISTANCE_TO_EDGE', inputs={'Vector': vector, 'Scale': scale})
        return made.outputs['Distance']

    def stretch(self, vector, factors):
        made = self.node('ShaderNodeVectorMath', operation='MULTIPLY')
        self.feed(made, made.inputs[0].identifier, vector)
        made.inputs[1].default_value = factors
        return made.outputs[0]

    def principled(self, **values):
        made = self.node('ShaderNodeBsdfPrincipled')
        for key, value in values.items():
            try:
                self.feed(made, key, value)
            except KeyError:
                print(f'principled: no input {key}')
        return made

    def output(self, surface, volume=None):
        made = self.node('ShaderNodeOutputMaterial')
        self.tree.links.new(surface, made.inputs['Surface'])
        if volume is not None:
            self.tree.links.new(volume, made.inputs['Volume'])


def stone(name, light, dark, water_top, warm=0.0, pool=None, moss=1.0):
    """Toy stone: a hand-pressed block of coloured clay, not a rock — and not plastic.

    One soft gradient across the block, one shade per block, and a pastel green
    only where a top face would collect it. No cracks, no rust, no streaks: the
    plate is read at 200 px on a phone, where grit turns to noise and noise reads
    as cheap. What a block does have is a hand: its face bows rather than lying
    flat, its pigment washes unevenly, its edges take a pencil line, and its
    surface is matte, because the wet sheen of a clearcoat is what made the last
    diorama look moulded rather than made. The waterline stays in the signature
    because every composition still passes it, but a toy pool needs no damp band.
    """
    material = bpy.data.materials.new(name)
    g = Graph(material)
    geometry = g.node('ShaderNodeNewGeometry')
    position = geometry.outputs['Position']
    info = g.node('ShaderNodeObjectInfo')
    normal = g.node('ShaderNodeSeparateXYZ', inputs={'Vector': geometry.outputs['Normal']})

    # Very low frequency: enough to stop a block being one flat colour, not
    # enough to read as texture at card size.
    base = g.ramp(g.noise(position, 0.45, 2.0, 0.5), [(0.25, srgb(dark)), (0.85, srgb(light))])
    shade = g.node('ShaderNodeHueSaturation', inputs={
        'Color': base,
        # Hue is centred on 0.5, not on 0: a jitter around 0 rotates every block
        # by half a turn, which is how a cream wall renders slate blue.
        'Hue': g.math('ADD', g.math('MULTIPLY', info.outputs['Random'], 0.05), 0.48),
        'Saturation': g.math('ADD', g.math('MULTIPLY', info.outputs['Random'], 0.2), 0.9),
        'Value': g.math('ADD', g.math('MULTIPLY', info.outputs['Random'], 0.12), 0.94),
        'Fac': 1.0,
    }).outputs['Color']
    # Moss only on up faces, soft and pastel, and only where lushness asks: felt
    # over clay, not lichen. Big soft patches, no speckle.
    up = g.mask(normal.outputs['Z'], 0.6, 0.9)
    patch = g.mask(g.noise(position, 1.5, 2.0, 0.5), 0.48, 0.72)
    moss_amount = g.math('MULTIPLY', g.math('MULTIPLY', up, patch), min(1.0, moss))
    moss_colour = g.ramp(g.noise(position, 3.2, 2.0, 0.5), [(0.2, srgb((0.44, 0.79, 0.44))), (0.8, srgb((0.64, 0.92, 0.55)))])
    colour = g.mix(moss_amount, shade, moss_colour)
    # Pigment, not a gradient: a slow wash of lighter and darker clay laid over the
    # block, then a finer one on top, so two courses of the same stone never come
    # out one flat colour. Both are multiplies of near-white, so the hue the
    # palette asked for survives, and neither is fine enough to read as dirt.
    wash = g.ramp(g.noise(position, 5.0, 3.0, 0.6), [(0.28, (0.85, 0.84, 0.83)), (0.78, (1.0, 1.0, 1.0))])
    colour = g.mix(1.0, colour, wash, blend='MULTIPLY')
    brush = g.ramp(g.noise(position, 18.0, 2.0, 0.6), [(0.3, (0.95, 0.94, 0.94)), (0.7, (1.0, 1.0, 1.0))])
    colour = g.mix(1.0, colour, brush, blend='MULTIPLY')
    colour = inked(g, colour)
    surface = matte(g, colour, 0.9, handmade(g, position))
    g.output(surface.outputs[0])
    return material


def water(name, tint=(0.44, 0.96, 0.9), density=0.9, skin=(0.55, 0.94, 0.9), deep=(0.16, 0.72, 0.72), glow=0.3, glow_colour=(0.36, 0.95, 0.88)):
    """Candy water: a painted body with a satin lid, turquoise through the middle.

    The body is painted, not refractive: a glass block seen from the side looks
    edge-on through two units of water and turns black, and on a phone that
    reads as a hole cut in the diorama. Only the top face is real, with a
    turquoise volume under it, so the shallows show the stones on the floor and
    the middle runs mint to teal. Shadow rays cross a clear pane, or the sun
    never reaches the bottom and the pool turns to grey soup.

    The lid is satin, not a mirror: a polished lid is a second sky, complete with
    its own sun, and a pool that reflects like glass reads as poured resin rather
    than drawn water. A slow swell under a finer ripple keeps it moving instead.
    """
    material = bpy.data.materials.new(name)
    g = Graph(material)
    geometry = g.node('ShaderNodeNewGeometry')
    normal = g.node('ShaderNodeSeparateXYZ', inputs={'Vector': geometry.outputs['Normal']})
    top = g.mask(normal.outputs['Z'], 0.8, 0.95)
    buoyant = g.noise(g.stretch(geometry.outputs['Position'], (1.0, 1.4, 1.0)), 2.4, 2.0, 0.5)
    swell = g.node('ShaderNodeBump', inputs={'Strength': g.math('MULTIPLY', top, 0.45), 'Distance': 0.07, 'Height': buoyant})
    ripple = g.node('ShaderNodeBump', inputs={
        'Strength': g.math('MULTIPLY', top, 0.32), 'Distance': 0.02, 'Height': g.noise(g.stretch(geometry.outputs['Position'], (1.0, 1.6, 1.0)), 9.0, 2.0, 0.5),
        'Normal': swell.outputs['Normal'],
    })
    lid = g.principled(**{
        'Base Color': (1.0, 1.0, 1.0), 'Roughness': 0.11, 'IOR': 1.333, 'Transmission Weight': 1.0,
        'Normal': ripple.outputs['Normal'],
    })
    # A glass lid alone shows the volume as one even turquoise and reads as a sheet
    # of acrylic, so a share of the lid is painted instead: broad bands of the
    # water's own two greens, drawn on the surface the way the pool is drawn. The
    # bands are large (one every two units) because a band the width of a stone
    # would read as a pattern, and the water is the one thing on the plate that
    # should never look printed.
    bands = g.ramp(g.noise(g.stretch(geometry.outputs['Position'], (1.0, 1.5, 1.0)), 2.6, 3.0, 0.55), [(0.3, srgb(deep)), (0.76, srgb(skin))])
    painted = g.principled(**{'Base Color': bands, 'Roughness': 0.5, 'Specular IOR Level': 0.2, 'Normal': ripple.outputs['Normal']})
    drawn = g.node('ShaderNodeMixShader', inputs={'Fac': 0.38})
    g.tree.links.new(painted.outputs[0], drawn.inputs[1])
    g.tree.links.new(lid.outputs[0], drawn.inputs[2])
    # Generated Z runs 0 at the bed to 1 at the lid, so the painted body can be
    # teal at the bottom and mint at the top: a flat fill reads as a slab of
    # glass standing in the diorama, a gradient reads as water with depth.
    body_depth = g.node('ShaderNodeSeparateXYZ', inputs={'Vector': g.node('ShaderNodeTexCoord').outputs['Generated']})
    body_colour = g.mix(g.mask(body_depth.outputs['Z'], 0.05, 0.95), srgb(deep), srgb(skin))
    body = g.principled(**{'Base Color': body_colour, 'Roughness': 0.3, 'IOR': 1.333, 'Transmission Weight': 0.35, 'Coat Weight': 0.08, 'Coat Roughness': 0.42})
    clear = g.node('ShaderNodeBsdfTransparent', inputs={'Color': (0.94, 1.0, 0.98)})
    path = g.node('ShaderNodeLightPath')
    # Camera rays get the body, shadow rays get a clear pane so the sun still
    # reaches the floor of the pool.
    solid = g.node('ShaderNodeMixShader', inputs={'Fac': path.outputs['Is Shadow Ray']})
    g.tree.links.new(body.outputs[0], solid.inputs[1])
    g.tree.links.new(clear.outputs[0], solid.inputs[2])
    # Shadow rays cross the bare glass, or the painted share of the lid would
    # throw a shadow of its own bands onto the bottom of the pool.
    crossing = g.node('ShaderNodeMixShader', inputs={'Fac': path.outputs['Is Shadow Ray']})
    g.tree.links.new(drawn.outputs[0], crossing.inputs[1])
    g.tree.links.new(lid.outputs[0], crossing.inputs[2])
    surface = g.node('ShaderNodeMixShader', inputs={'Fac': top})
    g.tree.links.new(solid.outputs[0], surface.inputs[1])
    g.tree.links.new(crossing.outputs[0], surface.inputs[2])
    absorb = g.node('ShaderNodeVolumeAbsorption', inputs={'Color': srgb(tint), 'Density': density})
    scatter = g.node('ShaderNodeVolumeScatter', inputs={'Color': srgb((0.72, 1.0, 0.96)), 'Density': 0.25})
    # A pool is a hole in the ground, so its water sits in the shadow of its own
    # rim and paints itself grey. A little light from inside keeps the shallows
    # mint and the middle teal on a phone at 200 px, and spills mint onto the
    # stones at the rim, which is what makes a toy pool read as full.
    glow = g.node('ShaderNodeEmission', inputs={'Color': srgb(glow_colour), 'Strength': glow})
    wet = g.node('ShaderNodeAddShader')
    g.tree.links.new(absorb.outputs[0], wet.inputs[0])
    g.tree.links.new(scatter.outputs[0], wet.inputs[1])
    volume = g.node('ShaderNodeAddShader')
    g.tree.links.new(wet.outputs[0], volume.inputs[0])
    g.tree.links.new(glow.outputs[0], volume.inputs[1])
    g.output(surface.outputs[0], volume.outputs[0])
    return material


def pond(name, light=(0.46, 0.9, 0.84), dark=(0.22, 0.72, 0.69), glow=0.03):
    """Small candy water: painted, not refractive.

    A garden basin is a few tens of pixels across on a card, and a glass lid over
    a shallow volume in the shade of its own rim renders grey: two units of water
    seen edge-on turn a puddle into a slab of slate. So the little pool is opaque
    mint with ripples drawn into its colour, one soft sheen, and a little light
    from inside so it stays mint even where the hedge shadows it.

    The glow is deliberately small. At the strength the first pass used, the
    emission competed with the sun and flattened every ripple it was meant to
    light: the basin came out one flat cyan rectangle, which is the most plastic
    thing a diorama can contain. The two greens are deeper than a mint sweet for
    the same reason: a small pool has no room for the swell that gives a big one
    its life, so it has to carry its colour at a lower value or it reads as a
    tray of acrylic. A flat pool is a flat mirror, so its specular and its coat
    are near zero as well: what is left is painted water with a ripple in it.
    """
    material = bpy.data.materials.new(name)
    g = Graph(material)
    position = g.node('ShaderNodeNewGeometry').outputs['Position']
    ripple = g.noise(g.stretch(position, (1.0, 1.3, 1.0)), 7.0, 3.0, 0.5)
    colour = g.mix(g.mask(ripple, 0.35, 0.72), srgb(dark), srgb(light))
    # One broad swell of pale mint over the small ripple, so the basin has pools of
    # its own light rather than one flat fill. Two scales, because one is a
    # pattern and the eye finds the repetition immediately.
    swell = g.noise(g.stretch(position, (1.0, 1.4, 1.0)), 1.8, 2.0, 0.5)
    pale = tuple(min(1.0, channel * 1.12) for channel in light)
    colour = g.mix(g.math('MULTIPLY', g.mask(swell, 0.55, 0.95), 0.55), colour, srgb(pale))
    bump = g.node('ShaderNodeBump', inputs={'Strength': 0.55, 'Distance': 0.03, 'Height': ripple})
    surface = g.principled(**{
        'Base Color': colour,
        'Roughness': 0.42,
        'Specular IOR Level': 0.08,
        'Coat Weight': 0.05,
        'Coat Roughness': 0.5,
        'Emission Color': srgb(light),
        'Emission Strength': glow,
        'Normal': bump.outputs['Normal'],
    })
    g.output(surface.outputs[0])
    return material


def ember(name, light, dark, fire=(1.0, 0.62, 0.24), strength=2.0):
    """Stone with a fire in it: a forge's coals, a lantern's head, a vault's light.

    The emission is gated by the same noise that paints the stone, so the block
    has hot spots and cool crust instead of glowing evenly. An evenly emissive
    box reads as a lamp, and a lamp is the one thing a diorama should not have in
    place of a fire. Kept matte like the rest: the glow is the only light the
    material carries, so a clearcoat on top of it would put a wet highlight on a
    coal.
    """
    material = bpy.data.materials.new(name)
    g = Graph(material)
    position = g.node('ShaderNodeNewGeometry').outputs['Position']
    heat = g.noise(position, 6.5, 3.0, 0.6)
    crust = g.ramp(heat, [(0.3, srgb(dark)), (0.75, srgb(light))])
    glow = g.ramp(heat, [(0.42, srgb((0.62, 0.2, 0.07))), (0.8, srgb(fire))])
    surface = g.principled(**{
        'Base Color': crust,
        'Roughness': 0.92,
        'Specular IOR Level': 0.18,
        'Emission Color': glow,
        'Emission Strength': g.math('MULTIPLY', g.mask(heat, 0.3, 0.85), strength),
        'Normal': handmade(g, position, grain=34.0, tooth=0.5),
    })
    g.output(surface.outputs[0])
    return material


def leaves(name, dark, light, translucent=0.3):
    """Leaf cards: per-leaf colour from the 'leafrand' face attribute, light through the back.

    Matte like the stone: a leaf card is small, so the tooth is finer than the
    blocks get, and the sheen is gone for the same reason it went from the stone —
    a glossy leaf mass reads as a bowl of plastic fern.
    """
    material = bpy.data.materials.new(name)
    g = Graph(material)
    position = g.node('ShaderNodeNewGeometry').outputs['Position']
    seed = g.node('ShaderNodeAttribute', attribute_name='leafrand', attribute_type='GEOMETRY')
    colour = g.ramp(seed.outputs['Fac'], [(0.0, srgb(dark)), (1.0, srgb(light))])
    leaf = g.principled(**{
        'Base Color': colour, 'Roughness': 0.8, 'Specular IOR Level': 0.15,
        'Normal': handmade(g, position, bow=6.0, strength=0.35, grain=48.0, tooth=0.4),
    })
    back = g.node('ShaderNodeBsdfTranslucent', inputs={'Color': colour})
    surface = g.node('ShaderNodeMixShader', inputs={'Fac': translucent})
    g.tree.links.new(leaf.outputs[0], surface.inputs[1])
    g.tree.links.new(back.outputs[0], surface.inputs[2])
    g.output(surface.outputs[0])
    return material


def bark(name):
    material = bpy.data.materials.new(name)
    g = Graph(material)
    position = g.node('ShaderNodeNewGeometry').outputs['Position']
    grain = g.noise(g.stretch(position, (6.0, 6.0, 1.2)), 1.6, 4.0, 0.5)
    colour = g.ramp(grain, [(0.3, srgb((0.44, 0.31, 0.22))), (0.7, srgb((0.63, 0.48, 0.35)))])
    bump = g.node('ShaderNodeBump', inputs={'Strength': 0.18, 'Distance': 0.008, 'Height': grain})
    g.output(g.principled(**{'Base Color': colour, 'Roughness': 0.85, 'Normal': bump.outputs['Normal']}).outputs[0])
    return material


def jade(name, dark, mid, light, moss=1.0, glow=0.0):
    """The familiar's body: polished, wet jade with light under the skin and a little moss on top (moss 0 to 1);
    glow adds light from inside, as the live familiar's shader does (apps/lab/familiar-look.json)."""
    material = bpy.data.materials.new(name)
    g = Graph(material)
    coords = g.node('ShaderNodeTexCoord').outputs['Object']
    geometry = g.node('ShaderNodeNewGeometry')
    normal = g.node('ShaderNodeSeparateXYZ', inputs={'Vector': geometry.outputs['Normal']})
    cloud = g.noise(coords, 3.2, 7.0, 0.62, 0.4)
    colour = g.ramp(cloud, [(0.32, dark), (0.55, mid), (0.78, light)])
    warp = g.node('ShaderNodeTexNoise', inputs={'Vector': coords, 'Scale': 1.4, 'Detail': 3.0}).outputs['Color']
    bent = g.node('ShaderNodeMix', data_type='VECTOR', inputs={'Factor_Float': 0.35, 'A_Vector': coords, 'B_Vector': warp})
    vein = g.mask(g.voronoi_edge(socket(bent.outputs, 'Result_Vector'), 1.7), 0.012, 0.0)
    vein = g.math('MULTIPLY', vein, g.mask(g.noise(coords, 2.0, 3.0, 0.5), 0.48, 0.6))
    colour = g.mix(g.math('MULTIPLY', vein, 0.3), colour, light)
    cap = g.math('MULTIPLY', g.mask(normal.outputs['Z'], 0.8, 0.95), g.mask(g.noise(coords, 6.0, 5.0, 0.6), 0.42, 0.52))
    cap = g.math('MULTIPLY', cap, moss)
    green = g.ramp(g.noise(coords, 40.0, 3.0, 0.6), [(0.35, (0.05, 0.1, 0.015)), (0.7, (0.16, 0.24, 0.035))])
    colour = g.mix(cap, colour, green)
    rough = g.math('ADD', 0.16, g.math('MULTIPLY', cap, 0.7))
    surface = g.principled(**{
        'Base Color': colour, 'Roughness': rough, 'Subsurface Weight': 0.35, 'Subsurface Radius': (0.35, 1.0, 0.6),
        'Subsurface Scale': 0.08, 'Coat Weight': g.math('SUBTRACT', 0.55, g.math('MULTIPLY', cap, 0.55)), 'Coat Roughness': 0.04,
        **({'Emission Color': colour, 'Emission Strength': glow} if glow else {}),
    })
    g.output(surface.outputs[0])
    return material


def obsidian(name):
    material = bpy.data.materials.new(name)
    g = Graph(material)
    g.output(g.principled(**{'Base Color': (0.004, 0.006, 0.008), 'Roughness': 0.08, 'Coat Weight': 1.0, 'Coat Roughness': 0.02}).outputs[0])
    return material
