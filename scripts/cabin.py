"""Generate one weathered alpine hay hut for the meadow. Run in background Blender.

The +Z front in glTF corresponds to -Y here. The origin is at lawn level and
the stone skirt extends down the slope. All geometry shares one draw call.
"""
import math
import random
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy
import numpy as np
from mathutils import Vector as V
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "scripts" / "cabin-assets"
OUT = ROOT / "public" / "models" / "cabin.glb"
random.seed(102)
rand = random.uniform
pick = random.choice
X, Y, Z = (V(e) for e in [(1, 0, 0), (0, 1, 0), (0, 0, 1)])

if not bpy.app.background:
    raise RuntimeError("Launch in a separate background Blender process")
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def create_atlas(folder):
    """Pack scans and generate pitted mineral surfaces into repeatable UV strips."""
    def scan(name, normal):
        file = name + ("_nor_gl.jpg" if normal else "_diff.jpg")
        tex = bpy.data.images.load(str(ASSETS / file))
        if normal:
            tex.colorspace_settings.name = "Non-Color"
        pixels = np.empty(1024 * 1024 * 4, np.float32)
        tex.pixels.foreach_get(pixels)
        bpy.data.images.remove(tex)
        return pixels.reshape(1024, 1024, 4)[:, :, :3]

    def output(name, pixels, normal):
        tex = bpy.data.images.new(name, width=1024, height=2048, float_buffer=True)
        if normal:
            tex.colorspace_settings.name = "Non-Color"
        rgba = np.ones((2048, 1024, 4), dtype=np.float32)
        rgba[:, :, :3] = np.clip(pixels, 0, 1)
        tex.pixels.foreach_set(rgba.ravel())
        tex.file_format = 'JPEG'
        tex.filepath_raw = str(folder / (name + ".jpg"))
        tex.save(quality=84 if normal else 92)
        fresh = bpy.data.images.load(tex.filepath_raw)
        bpy.data.images.remove(tex)
        if normal:
            fresh.colorspace_settings.name = "Non-Color"
        return fresh

    rng = np.random.default_rng(517)

    def noise(scale, stretch=1):
        # Periodic, cubic-smoothed fractal noise at a given physical scale.
        y, x = np.mgrid[0:512, 0:1024] / scale
        x /= stretch
        a = rng.standard_normal((math.ceil(512 / scale), math.ceil(1024 / scale / stretch)))
        u, v = x.astype(int), y.astype(int)
        uu, vv = (u + 1) % a.shape[1], (v + 1) % a.shape[0]
        sx, sy = x - u, y - v
        sx, sy = sx * sx * (3 - 2 * sx), sy * sy * (3 - 2 * sy)
        return ((a[v, u] * (1 - sx) + a[v, uu] * sx) * (1 - sy) +
                (a[vv, u] * (1 - sx) + a[vv, uu] * sx) * sy)

    base = noise(64) * .42 + noise(19) * .27 + noise(6) * .21 + noise(2) * .1
    pores = noise(1)
    lichen = np.clip((base * .67 + .103 * pores + noise(5) * .31 - .64) * 7, 0, 1)
    surface = .46 + base * .28 + pores * .119 + lichen * .17
    height = base * .75 + pores * .05 + lichen * .17
    dy, dx = np.gradient(height)
    normals = np.stack([-dx, -dy, np.ones_like(dx)], axis=-1)
    normals /= np.linalg.norm(normals, axis=2, keepdims=True)
    tiles = np.stack([surface, surface, surface], axis=-1)
    # Sun bleaches the clay to a dusty red. A few colonies of chalky lichen
    # collect in the pores. The last strip stays neutral for stone and ironwork.
    tiles[:306] *= (.92, .36, .31)
    tiles[:306] += lichen[:306, :, None] * np.array([.052, .774, .54])
    timber = np.concatenate([scan("raw_plank_wall", False)[:512],
                             scan("wood_planks", False)])
    # Weathering bleaches the outer fibres, especially along exposed growth rings.
    intensity = timber @ np.array([.25, .65, .1])
    grain = np.concatenate([noise(1, 16) * .16 + noise(3, 32) * .14 + noise(1) * .11
                            for _ in range(3)])
    timber = (timber * .43 + intensity[:, :, None] * .57) ** 1.14 * 2.05
    timber *= np.clip(1 + grain, .18, 1.82)[:, :, None]
    albedo = output("Aged larch", np.concatenate([tiles, timber]), False)
    bump = output("Split grain", np.concatenate([.5 + normals * .5,
                    scan("raw_plank_wall", True)[:512], scan("wood_planks", True)]), True)

    mat = bpy.data.materials.new("Larch and fired clay")
    mat.use_nodes = True
    mat.use_backface_culling = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    shader = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    shader.inputs['Roughness'].default_value = .86
    albedo_node = nodes.new('ShaderNodeTexImage')
    albedo_node.image = albedo
    bump_node = nodes.new('ShaderNodeTexImage')
    bump_node.image = bump
    color = nodes.new('ShaderNodeVertexColor')
    color.layer_name = "Color"
    mult = nodes.new('ShaderNodeMixRGB')
    mult.blend_type = 'MULTIPLY'
    mult.inputs[0].default_value = 1
    links.new(albedo_node.outputs[0], mult.inputs[1])
    links.new(color.outputs[0], mult.inputs[2])
    links.new(mult.outputs[0], shader.inputs['Base Color'])
    normal = nodes.new('ShaderNodeNormalMap')
    normal.inputs[0].default_value = .92
    links.new(bump_node.outputs[0], normal.inputs[1])
    links.new(normal.outputs[0], shader.inputs['Normal'])
    return mat


verts, faces, uvs, colors = [], [], [], []


def polygon(points, uv, color, gradient=None, reverse=False):
    if reverse:
        points, uv = points[::-1], uv[::-1]
        if gradient:
            gradient = gradient[::-1]
    faces.append(tuple(range(len(verts), len(verts) + len(points))))
    verts.extend(points)
    uvs.extend(uv)
    if gradient:
        colors.extend(color * k for k in gradient)
    else:
        colors.extend([color] * len(points))


def quad(a, b, c, d, u, v, w, h, tint, **kw):
    polygon([a, b, c, d], [(u, v), (u + w, v), (u + w, v + h), (u, v + h)], tint, **kw)


def strip(kind):
    if kind == "stone":
        return rand(.162, .193), .045, .74
    if kind == "raw":
        a, b = pick([(535, 568), (577, 617), (628, 665), (685, 722), (744, 766),
                     (792, 835), (857, 897), (914, 951), (969, 1007)])
        return (1536 - b) / 2048, (b - a) / 2048, rand(.24, .4)
    a, b = pick([(10, 129), (151, 245), (270, 369), (394, 469), (500, 572),
                 (603, 694), (729, 801), (835, 905), (938, 1000)])
    return 1 - b / 2048, (b - a) / 2048, rand(.32, .53)


def beam(start, end, width, height, tint, kind="larch", up=Z, chamfer=0):
    """Oriented beam with UV grain along its axis and optional worn edges."""
    a, b = V(start), V(end)
    axis = (b - a).normalized()
    if abs(axis.dot(up)) > .99:
        up = X
    across = up.cross(axis).normalized()
    top = axis.cross(across)
    w, h = width / 2, height / 2
    t = min(w * .56, h * .56, chamfer)
    if t:
        outline = [(-w + t, -h), (w - t, -h), (w, -h + t), (w, h - t),
                   (w - t, h), (-w + t, h), (-w, h - t), (-w, -h + t)]
    else:
        outline = [(-w, -h), (w, -h), (w, h), (-w, h)]
    offsets = [across * x + top * y for x, y in outline]
    for i, offset in enumerate(offsets):
        rhs = offsets[(i + 1) % len(offsets)]
        v, dv, scale = strip(kind)
        band = V(tint)
        if t and i % 2:
            dv *= .15
            band *= 1.14
        quad(a + rhs, b + rhs, b + offset, a + offset, rand(0, 1),
             v, (a - b).length * scale, dv, band)
    v, dv, scale = strip(kind)
    st = [(x * scale, v + (y / height + .5) * dv) for x, y in outline]
    for p in [a, b]:
        polygon([p + o for o in offsets], st, V(tint) * .83, reverse=(p == a))


def vertical(x, y, bottom, top, width, depth, color, **kw):
    beam((x, y, bottom), (x, y, top), depth, width, color, **kw)


def ring(a, b, radius, n, tint, bark=False):
    a, b = V(a), V(b)
    fwd = (b - a).normalized()
    right = fwd.cross(Z if abs(fwd.z) < .9 else Y).normalized()
    up = fwd.cross(right)
    angles = [i * math.tau / n for i in range(n)]
    pts = [(right * math.cos(r) + up * math.sin(r)) *
            radius * (rand(.85, 1.12) if bark else 1) for r in angles]
    v, dv, _ = strip("larch" if bark else "stone")
    for p, q in zip(pts, pts[1:] + pts[:1]):
        quad(a + q, b + q, b + p, a + p, rand(0, 1), v, (b - a).length, dv,
             V(tint) * (.35 if bark else 1))
    st = [(.5 + p.dot(right), .194 + p.dot(up) * .26) for p in pts]
    polygon([b + p for p in pts], st, V(tint))


def wooden(brightness=1):
    return V(pick([(.61, .55, .52), (.56, .45, .38), (.54, .51, .57),
                   (.56, .48, .43), (.72, .54, .42)])) * rand(.78, 1.13) * brightness


iron = V((.065, .049, .043))
shade = V((.014, .011, .009))


def foundation():
    beam((-2.32, 0, -.58), (2.32, 0, -.58), 5.74, 1.32, shade, "stone")
    beam((-2.33, 0, 1.33), (2.33, 0, 1.33), 5.70, 2.54, shade)
    for side in (-1, 1):
        for i in range(4):
            z = -.11 - .335 * i
            for xwall in [True, False]:
                half = 2.36 if xwall else 2.93
                d = Y * 2.88 if xwall else X * 2.35
                axial = X if xwall else Y
                start = -half
                while start < half - .01:
                    end = min(half, start + rand(.45, 1.05))
                    if half - end < .31:
                        end = half
                    pos = d * side + Z * rand(z - .01, z + .01)
                    color = V((.25, .227, .19)) * rand(.53, 1.17)
                    beam(pos + axial * start, pos + axial * (end - .006), rand(.16, .23),
                         .333, color, "stone", chamfer=.035 if i < 2 else 0)
                    start = end


def walls():
    for side in [-1, 1]:
        # Stacked rough-sawn larch, ties and cross-bracing.
        for i in range(14):
            z = .156 + .185 * i
            x = side * rand(2.37, 2.387)
            beam((x, -3.0, z), (x, 3, z + rand(-.02, .02)), .15,
                 rand(.174, .185), wooden(.84 if i < 11 else .6), chamfer=.011)
        for y in [-2.92, 2.92]:
            vertical(side * 2.395, y, -.04, 2.72, .24, .245, wooden(.78), chamfer=.019)
            beam((side * 2.458, y * .97, 1.15), (side * 2.458, y * .59, 2.46),
                 .108, .127, wooden(.66), chamfer=.008)
            for z in [.3, 1.18, 2.4]:
                ring((side * 2.51, y, z), (side * 2.535, y, z), .022, 7, iron)
        for z in [.132, 2.51]:
            beam((side * 2.415, -3.11, z), (side * 2.415, 3.11, z), .18, .185,
                 wooden(.7), chamfer=.013)
        # A narrow, recessed, slatted vent under the eaves with a rain ledge.
        y = -.57
        beam((side * 2.46, y - .58, 1.63), (side * 2.46, y + .58, 1.63),
             .045, .86, shade, "stone")
        for j in range(6):
            z = 1.29 + j * .126
            beam((side * 2.488, y - .56, z), (side * 2.488, y + .56, z), .052, .076,
                 wooden(.6), chamfer=.008)
        for sign in [-1, 1]:
            vertical(side * 2.5, y + .589 * sign, 1.19, 2.09, .096, .093, wooden(.8))
            z = 1.64 + .43 * sign
            beam((side * 2.53, y - .715, z), (side * 2.53, y + .715, z),
                 .231, .084, wooden(), chamfer=.009)
        # Lower part of each gable, inset planks along the top and a hayloft opening.
        for i in range(13):
            z = .165 + i * .184
            beam((-2.34, side * 2.9, z), (2.34, side * 2.9, z), .103, .18,
                 wooden(.85), chamfer=.009)
        for i in range(9):
            z = 2.498 + i * .188
            length = (4.25 - z) / .64 - .07
            beam((-length, side * 2.9, z), (length, side * 2.9, z), .105,
                 .182, wooden(.75), chamfer=.008)
        beam((-2.61, side * 2.99, 2.42), (2.61, side * 2.99, 2.42),
             .159, .165, wooden(.72), chamfer=.011)
        beam((-.6, side * 2.966, 3.208), (.6, side * 2.966, 3.208),
             .044, .68, shade, "stone")
        for post in [-.61, 0, .61]:
            vertical(post, side * 3, 2.87, 3.57, .095, .1, wooden(.8))
        for z in [2.86, 3.56]:
            beam((-.759, side * 3.0, z), (.759, side * 3.0, z), .168, .096, wooden(.81))


def doors():
    beam((-1.59, -2.979, 1.212), (1.59, -2.979, 1.212), .082, 2.28, shade, "stone")
    for side in (-1, 1):
        for i in range(8):
            x = (.101 + .19 * i) * side
            vertical(x, rand(-3.038, -3.027), rand(.077, .106), 2.29, .184, .062,
                     wooden(.58), kind="raw", chamfer=.005)
        vertical(side * 1.611, -3.021, .048, 2.363, .173, .214, wooden(.95), chamfer=.013)
        beam((side * 1.45, -3.095, .47), (side * .105, -3.095, 1.991),
             .07, .104, wooden(.85), chamfer=.008)
        for z in [.392, 2.056]:
            beam((side * .035, -3.09, z), (side * 1.515, -3.09, z), .073, .147,
                 wooden(.92), chamfer=.009)
            beam((side * .72, -3.145, z), (side * 1.572, -3.145, z), .025, .062,
                 iron, "stone")
            ring((side * 1.55, -3.135, z - .086), (side * 1.55, -3.135, z + .086),
                 .034, 8, iron)
            for magnitude in [.753, 1.12, 1.443]:
                ring((side * magnitude, -3.15, z), (side * magnitude, -3.177, z),
                     .019, 6, iron * 2.4)
        vertical(side * .119, -3.09, 1.004, 1.313, .069, .059, iron, kind="stone")
    beam((-.312, -3.146, 1.17), (.369, -3.146, 1.17), .054, .072, iron * 1.47, "stone")
    beam((-1.811, -3.064, 2.331), (1.811, -3.064, 2.331), .156, .137,
         wooden(.94), chamfer=.016)
    beam((-1.715, -3.077, .021), (1.715, -3.077, .021), .405, .149,
         (.267, .211, .194), "stone", chamfer=.019)


def logs():
    for side in [-1, 1]:
        for level in range(6):
            y = .54 + level * .085
            while y < 2.54 - level * .078:
                radius = rand(.068, .108)
                z = .199 + .153 * level + rand(-.015, .015)
                ring((side * 2.47, y, z), (side * rand(2.90, 3.02), y, z), radius,
                     7, V((.63, .369, .155)) * rand(.37, .95), bark=True)
                y += radius * 2 + .009


def log_supports():
    for side in [-1, 1]:
        for y in [.38, 2.69]:
            vertical(2.741 * side, y, -.12, 1.01, .085, .098, wooden(.62), chamfer=.01)
        for x in [2.571, 2.886]:
            beam((x * side, .38, .045), (x * side, 2.69, .045), .11, .145, wooden(.61))


def roof():
    # Eave-to-ridge slope and battens. Tile lips are actual relief geometry.
    slope, peak = .64, 4.301
    columns, rows = 28, 11
    wid, step = 6.97 / columns, 3.015 / rows
    for side in [-1, 1]:
        normal = V((slope * side, 0, 1)).normalized()
        down = V((side, 0, -slope))
        ridge = Z * peak
        beam(ridge - normal * .067, ridge + down * 3 - normal * .067, 6.94, .103,
             wooden(.5))
        for j in range(12):
            p = ridge + Y * (-3.267 + .594 * j) - normal * .193
            beam(p, p + down * 2.99, .122, .18, wooden(.74), chamfer=.012)
        for y in [-3.496, 3.496]:
            p = ridge + Y * y - normal * .045
            beam(p - down * .048, p + down * 3.05, .122, .21, wooden(1.02),
                 chamfer=.012)
        for x in [2.963, 1.439]:
            p = ridge + down * x - normal * .159
            beam(p - Y * 3.467, p + Y * 3.467, .106, .166, wooden(.93))

        for row in range(rows):
            for col in range(columns):
                base = ridge + Y * (-3.485 + wid * col) + down * (row * step)
                base += normal * rand(.001, .008)
                u, v = rand(0, 1), rand(.003, .049)
                # Fold along the long edge, then roll over into the pan of the next tile.
                profile = [(0, .011), (.154, .045), (.315, .011), (.63, 0), (1, .01)]
                upper, lower = [], []
                for s, r in profile:
                    anchor = base + Y * (wid * s) + normal * r
                    upper.append(anchor + down * -.014)
                    lower.append(anchor + down * (step + rand(.009, .016)) + normal * .034)
                tint = V(pick([(.59, .453, .361), (.589, .398, .314), (.478, .352, .285),
                               (.36, .297, .304), (.483, .421, .378)])) * rand(.75, 1.08)
                for i in range(len(profile) - 1):
                    a, b = profile[i][0], profile[i + 1][0]
                    uv = u + a * .136
                    du = (b - a) * .136
                    quad(upper[i], upper[i + 1], lower[i + 1], lower[i], uv, v, du,
                         .092, tint, gradient=[.49, .49, 1, 1], reverse=side > 0)
                    inset = normal * (.064 if row == rows - 1 else .037)
                    quad(lower[i], lower[i + 1], lower[i + 1] - inset, lower[i] - inset,
                         uv, v + .092, du, .006, tint * .53, reverse=side > 0)
        p = ridge - normal * .016
        for y in [-3.5, 3.5]:
            line = p + Y * y + normal * .121
            beam(line - down * .02, line + down * 3.07, .167, .05, (.336, .113, .08),
                 "stone", chamfer=.009)

    # Arched terracotta ridge caps overlap like shingles.
    for i in range(19):
        mid = V((0, -3.555 + .374 * i, peak + .026))
        directions = [X * math.cos(j * math.pi / 7) + Z * math.sin(j * math.pi / 7)
                      for j in range(8)]
        tint = V((.49, .438, .371)) * rand(.63, 1.14)
        if i in (0, 18):
            center = mid + (Y * .39 if i == 18 else Y * 0)
            polygon([center + d * (.125 if i else .114) for d in directions],
                    [(.43 + d.x * .09, .021 + d.z * .05) for d in directions],
                    tint * .84, reverse=(i == 18))
        for a, b in zip(directions[:-1], directions[1:]):
            quad(mid + a * .142, mid + a * .125 + Y * .39, mid + b * .125 + Y * .39,
                 mid + b * .142, .04 * i, .04, .156, .03, tint)
            quad(mid + a * .114, mid + a * .142, mid + b * .142, mid + b * .114,
                 .03, .02, .012, .03, tint * .51)


def assemble(mat):
    mesh = bpy.data.meshes.new("Alpine hay store")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new("Hay loft", mesh)
    scene.collection.objects.link(obj)
    uv = mesh.uv_layers.new(name="UVMap")
    uv.data.foreach_set("uv", np.asarray(uvs, dtype=np.float32).ravel())
    attr = mesh.color_attributes.new(name="Color", type='BYTE_COLOR', domain='CORNER')
    # Short, cosine-weighted rays bake ambient contact into each face corner.
    tree = BVHTree.FromPolygons(verts, faces)
    rays = []
    samples = 24
    for j in range(samples):
        a = j * 2.39996323
        r = math.sqrt((j + .5) / samples)
        rays.append(V((r * math.cos(a), r * math.sin(a), math.sqrt(1 - r*r))))
    for face in mesh.polygons:
        n = face.normal
        center = face.center
        rot = Z.rotation_difference(n)
        dirs = [rot @ r for r in rays]
        for index in face.loop_indices:
            p = verts[index]
            pos = p.lerp(center, .107) + n * .0037
            occluded = 0
            if p.z < 2.33 or center.z < peak_at(p.x) + .015:
                for d in dirs:
                    distance = tree.ray_cast(pos, d, .93)[3]
                    if distance is not None:
                        occluded += 1 - distance / .93
            shade_factor = (1 - .84 * occluded / samples) ** 1.25
            ground = max(.32, min(1, .48 + p.z * .94))
            attr.data[index].color = (*colors[index] * (shade_factor * ground), 1)
    return obj


def peak_at(x):
    return 4.3 - abs(x) * .64


def preview():
    # Inspect the delivered mesh and materials after a round trip through glTF.
    for o in list(scene.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.import_scene.gltf(filepath=str(OUT))
    cam = bpy.data.objects.new('Camera', bpy.data.cameras.new('Lens'))
    scene.collection.objects.link(cam)
    cam.location = (11.4, -12.9, 7.94)
    cam.rotation_euler = (V((0, 0, 1.76)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = 58
    scene.camera = cam
    scene.world = bpy.data.worlds.new("Sky")
    scene.world.color = (.53, .61, .74)
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", 'SUN'))
    scene.collection.objects.link(sun)
    sun.data.energy = 3.5
    sun.data.angle = .08
    sun.data.color = (1, .79, .56)
    sun.rotation_euler = V((-1, .28, -.56)).to_track_quat('-Z', 'Y').to_euler()
    bpy.ops.mesh.primitive_plane_add(size=100)
    lawn = bpy.data.materials.new('Lawn')
    lawn.diffuse_color = (.21, .29, .061, 1)
    bpy.context.object.data.materials.append(lawn)
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 4
    scene.cycles.max_bounces = 2
    scene.render.resolution_x = 950
    scene.render.resolution_y = 750
    scene.render.resolution_percentage = 100
    scene.render.filepath = str(ASSETS / 'preview.png')
    print("Preview", scene.render.filepath)
    bpy.ops.render.render(write_still=True)


if "--preview-only" not in sys.argv:
    with TemporaryDirectory() as temp:
        atlas = create_atlas(Path(temp))
        foundation()
        walls()
        doors()
        logs()
        roof()
        log_supports()
        assemble(atlas)
        OUT.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=str(OUT), export_format="GLB", export_yup=True,
                                  export_vertex_color="ACTIVE", export_animations=False)
        print("Wrote", OUT, OUT.stat().st_size, "bytes")
if "--preview" in sys.argv or "--preview-only" in sys.argv:
    preview()
