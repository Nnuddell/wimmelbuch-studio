import math
import os
import bpy
import bmesh
from mathutils import Vector, Euler, Matrix

PROJECT_ROOT = r"c:\Users\Jannik Haupt\Downloads\Bücher\wimmelbuch-studio"
LIB_DIR = os.path.join(PROJECT_ROOT, "assets-3d", "library", "core")
PREVIEW_ASSET_DIR = os.path.join(PROJECT_ROOT, "previews", "trilogie2-3d-core", "assets")
SCRATCH_DIR = r"C:\Users\Jannik Haupt\.gemini\antigravity\brain\a73d61e7-c103-405b-b9df-7d5d72193786\scratch"

os.makedirs(LIB_DIR, exist_ok=True)
os.makedirs(PREVIEW_ASSET_DIR, exist_ok=True)
os.makedirs(SCRATCH_DIR, exist_ok=True)


# ---------------------------------------------------------------------------
# Safe Scene Reset (NEVER call read_factory_settings - it unloads MCP!)
# ---------------------------------------------------------------------------
def clear_scene():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for col in list(bpy.data.collections):
        bpy.data.collections.remove(col, do_unlink=True)
    for datablocks in (
        bpy.data.meshes,
        bpy.data.materials,
        bpy.data.curves,
        bpy.data.lights,
        bpy.data.cameras,
        bpy.data.images,
    ):
        for db in list(datablocks):
            if db.users == 0:
                datablocks.remove(db)


def ensure_collection(name, parent=None):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        if parent is None:
            bpy.context.scene.collection.children.link(col)
        else:
            parent.children.link(col)
    return col


def link_to_col(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def parent_keep_local(child, parent):
    child.parent = parent
    child.matrix_parent_inverse = Matrix.Identity(4)


def set_smooth(obj):
    if obj.type == "MESH" and obj.data:
        for p in obj.data.polygons:
            p.use_smooth = True


def apply_subsurf(obj, levels=1):
    mod = obj.modifiers.new("Subsurf", "SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


# ---------------------------------------------------------------------------
# Pure-Python Decal Texture Rasterizer (zero PIL dependency!)
# ---------------------------------------------------------------------------
def make_rgba_image(name, w, h, fill=(0, 0, 0, 0)):
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    buf = list(fill) * (w * h)
    return img, buf


def finalize_image(img, buf):
    img.pixels.foreach_set(buf)
    img.update()
    img.pack()
    return img


def blend_px(buf, w, h, x, y, r, g, b, a):
    if x < 0 or y < 0 or x >= w or y >= h or a <= 0.0:
        return
    idx = (y * w + x) * 4
    inv = 1.0 - a
    oa = buf[idx + 3]
    na = a + oa * inv
    if na <= 1e-6:
        return
    buf[idx] = (r * a + buf[idx] * oa * inv) / na
    buf[idx + 1] = (g * a + buf[idx + 1] * oa * inv) / na
    buf[idx + 2] = (b * a + buf[idx + 2] * oa * inv) / na
    buf[idx + 3] = na


def draw_circle(buf, w, h, cx, cy, rad, col, feather=1.5):
    x0 = max(0, int(cx - rad - feather - 1))
    x1 = min(w - 1, int(cx + rad + feather + 1))
    y0 = max(0, int(cy - rad - feather - 1))
    y1 = min(h - 1, int(cy + rad + feather + 1))
    for y in range(y0, y1 + 1):
        dy = y - cy
        for x in range(x0, x1 + 1):
            d = math.hypot(x - cx, dy)
            if d <= rad + feather:
                a = 1.0 if d <= rad else max(0.0, 1.0 - (d - rad) / max(feather, 0.001))
                blend_px(buf, w, h, x, y, col[0], col[1], col[2], col[3] * a)


def draw_ellipse(buf, w, h, cx, cy, rx, ry, col, angle=0.0):
    ca, sa = math.cos(angle), math.sin(angle)
    rmax = max(rx, ry) + 3
    x0, x1 = max(0, int(cx - rmax)), min(w - 1, int(cx + rmax))
    y0, y1 = max(0, int(cy - rmax)), min(h - 1, int(cy + rmax))
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            dx, dy = x - cx, y - cy
            lx = (dx * ca + dy * sa) / rx
            ly = (-dx * sa + dy * ca) / ry
            d = math.hypot(lx, ly)
            if d <= 1.03:
                a = 1.0 if d <= 0.96 else max(0.0, (1.03 - d) / 0.07)
                blend_px(buf, w, h, x, y, col[0], col[1], col[2], col[3] * a)


def draw_segment(buf, w, h, x0, y0, x1, y1, thickness, col):
    minx = max(0, int(min(x0, x1) - thickness - 2))
    maxx = min(w - 1, int(max(x0, x1) + thickness + 2))
    miny = max(0, int(min(y0, y1) - thickness - 2))
    maxy = min(h - 1, int(max(y0, y1) + thickness + 2))
    vx, vy = x1 - x0, y1 - y0
    l2 = vx * vx + vy * vy
    if l2 < 1e-6:
        draw_circle(buf, w, h, x0, y0, thickness, col)
        return
    for y in range(miny, maxy + 1):
        for x in range(minx, maxx + 1):
            t = max(0.0, min(1.0, ((x - x0) * vx + (y - y0) * vy) / l2))
            px = x0 + t * vx
            py = y0 + t * vy
            d = math.hypot(x - px, y - py)
            if d <= thickness + 1.5:
                a = 1.0 if d <= thickness else max(0.0, 1.0 - (d - thickness) / 1.5)
                blend_px(buf, w, h, x, y, col[0], col[1], col[2], col[3] * a)


def point_in_tri(px, py, ax, ay, bx, by, cx, cy):
    def sign(x1, y1, x2, y2, x3, y3):
        return (x1 - x3) * (y2 - y3) - (x2 - x3) * (y1 - y3)
    d1 = sign(px, py, ax, ay, bx, by)
    d2 = sign(px, py, bx, by, cx, cy)
    d3 = sign(px, py, cx, cy, ax, ay)
    has_neg = (d1 < 0) or (d2 < 0) or (d3 < 0)
    has_pos = (d1 > 0) or (d2 > 0) or (d3 > 0)
    return not (has_neg and has_pos)


def dist_to_seg(px, py, x0, y0, x1, y1):
    vx, vy = x1 - x0, y1 - y0
    l2 = vx * vx + vy * vy
    if l2 < 1e-6:
        return math.hypot(px - x0, py - y0)
    t = max(0.0, min(1.0, ((px - x0) * vx + (py - y0) * vy) / l2))
    return math.hypot(px - (x0 + t * vx), py - (y0 + t * vy))


BITMAP_FONT = {
    "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
    "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    "9": ["01110", "10001", "10001", "01111", "00001", "10001", "01110"],
    ",": ["00000", "00000", "00000", "00000", "00110", "00110", "01100"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "€": ["01110", "10001", "11110", "10000", "11110", "10001", "01110"],
    "?": ["01110", "10001", "00001", "00110", "00100", "00000", "00100"],
    "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
}


def draw_text(buf, w, h, text, cx, cy, scale, col):
    gw, gh = 5, 7
    gap = 2
    total_w = len(text) * (gw + gap) * scale - gap * scale
    start_x = int(cx - total_w / 2)
    start_y = int(cy - (gh * scale) / 2)
    for ci, ch in enumerate(text):
        glyph = BITMAP_FONT.get(ch)
        if not glyph:
            continue
        ox = start_x + ci * (gw + gap) * scale
        for ry, row in enumerate(reversed(glyph)):
            for rx, bit in enumerate(row):
                if bit == "1":
                    for dy in range(scale):
                        for dx in range(scale):
                            blend_px(buf, w, h, ox + rx * scale + dx, start_y + ry * scale + dy, col[0], col[1], col[2], col[3])


def build_navibot_face_image():
    w, h = 512, 384
    img, buf = make_rgba_image("TEX_navibot_face", w, h, fill=(0.025, 0.045, 0.085, 1.0))
    # Subtle soft cyan vignette glow inside display
    for y in range(h):
        for x in range(w):
            dx = (x - w * 0.5) / (w * 0.52)
            dy = (y - h * 0.5) / (h * 0.52)
            r = math.hypot(dx, dy)
            if r < 1.0:
                g = (1.0 - r) ** 2 * 0.14
                blend_px(buf, w, h, x, y, 0.08, 0.55, 0.85, g)
    cyan_glow = (0.12, 0.88, 1.0, 0.35)
    cyan = (0.48, 0.96, 1.0, 1.0)
    # Left eye: cheeky half-closed happy smirk eye
    draw_ellipse(buf, w, h, 165, 224, 52, 46, cyan_glow, angle=0.06)
    draw_ellipse(buf, w, h, 165, 224, 34, 28, cyan, angle=0.06)
    # Cut upper eyelid curve for cheeky expression
    draw_ellipse(buf, w, h, 165, 248, 44, 20, (0.025, 0.045, 0.085, 1.0), angle=-0.10)
    draw_segment(buf, w, h, 125, 260, 205, 272, 9, cyan_glow)
    draw_segment(buf, w, h, 125, 260, 205, 272, 5.5, cyan)
    # Right eye: bright glowing wink arc
    draw_segment(buf, w, h, 305, 222, 348, 252, 13, cyan_glow)
    draw_segment(buf, w, h, 348, 252, 392, 222, 13, cyan_glow)
    draw_segment(buf, w, h, 305, 222, 348, 252, 8.5, cyan)
    draw_segment(buf, w, h, 348, 252, 392, 222, 8.5, cyan)
    # Cheeky big half-moon grin mouth
    for x in range(180, 333):
        t = (x - 256) / 76.0
        if abs(t) <= 1.0:
            top_y = 148 - (1.0 - t * t) * 6
            bot_y = 148 - (1.0 - t * t) * 58
            for y in range(int(bot_y) - 6, int(top_y) + 6):
                if bot_y <= y <= top_y:
                    blend_px(buf, w, h, x, y, cyan[0], cyan[1], cyan[2], 1.0)
                else:
                    blend_px(buf, w, h, x, y, cyan_glow[0], cyan_glow[1], cyan_glow[2], 0.35)
    # Tiny "404" corner readout
    draw_text(buf, w, h, "404", 256, 52, 5, (0.35, 0.90, 1.0, 0.85))
    return finalize_image(img, buf)


def build_thermos_warning_image():
    w, h = 256, 256
    # Transparent outside the white triangle so it blends invisibly onto the yellow metal in Blender AND Three.js!
    img, buf = make_rgba_image("TEX_thermos_warn", w, h, fill=(0.0, 0.0, 0.0, 0.0))
    ax, ay = 128, 226
    bx, by = 228, 42
    cx, cy = 28, 42
    for y in range(h):
        for x in range(w):
            d_edge = min(
                dist_to_seg(x, y, ax, ay, bx, by),
                dist_to_seg(x, y, bx, by, cx, cy),
                dist_to_seg(x, y, cx, cy, ax, ay),
            )
            inside = point_in_tri(x, y, ax, ay, bx, by, cx, cy)
            if inside or d_edge < 18:
                a = 1.0 if (inside or d_edge < 16.5) else max(0.0, (18.0 - d_edge) / 1.5)
                blend_px(buf, w, h, x, y, 0.98, 0.98, 0.96, a)
    red = (0.85, 0.08, 0.08, 1.0)
    draw_segment(buf, w, h, ax, ay - 6, bx - 8, by + 6, 10, red)
    draw_segment(buf, w, h, bx - 8, by + 6, cx + 8, cy + 6, 10, red)
    draw_segment(buf, w, h, cx + 8, cy + 6, ax, ay - 6, 10, red)
    blk = (0.05, 0.05, 0.06, 1.0)
    draw_segment(buf, w, h, 128, 168, 128, 108, 12, blk)
    draw_circle(buf, w, h, 128, 76, 13, blk)
    return finalize_image(img, buf)


def build_lootbox_question_image():
    w, h = 256, 256
    img, buf = make_rgba_image("TEX_lootbox_q", w, h, fill=(0.94, 0.72, 0.18, 1.0))
    # Inner bevel dark-bronze square
    for y in range(28, 228):
        for x in range(28, 228):
            blend_px(buf, w, h, x, y, 0.45, 0.25, 0.06, 0.22)
    draw_text(buf, w, h, "?", 128, 128, 20, (0.28, 0.12, 0.03, 1.0))
    draw_text(buf, w, h, "?", 128, 133, 20, (1.0, 0.96, 0.72, 0.95))
    return finalize_image(img, buf)


def build_lootbox_tag_image():
    w, h = 256, 384
    img, buf = make_rgba_image("TEX_lootbox_tag", w, h, fill=(0.91, 0.85, 0.70, 1.0))
    # Border tint
    for y in range(h):
        for x in range(w):
            if x < 10 or x > w - 11 or y < 10 or y > h - 11:
                blend_px(buf, w, h, x, y, 0.65, 0.56, 0.40, 0.6)
    draw_circle(buf, w, h, 128, 330, 22, (0.42, 0.34, 0.22, 1.0))
    draw_circle(buf, w, h, 128, 330, 13, (0.12, 0.10, 0.14, 1.0))
    draw_text(buf, w, h, "99,99", 128, 200, 6, (0.16, 0.12, 0.10, 1.0))
    draw_text(buf, w, h, "€", 128, 118, 9, (0.72, 0.14, 0.14, 1.0))
    return finalize_image(img, buf)


def build_niemand_face_image():
    w, h = 512, 512
    # Transparent alpha base so decal melts seamlessly onto the rounded 3D head!
    img, buf = make_rgba_image("TEX_niemand_face", w, h, fill=(0.0, 0.0, 0.0, 0.0))
    # Soft stubble beard shadow on lower chin/jaw
    for y in range(105, 240):
        for x in range(155, 357):
            dx = (x - 256) / 96.0
            dy = (y - 165) / 62.0
            d = math.hypot(dx, dy)
            if d < 1.0:
                stipple = ((x * 73 + y * 151) % 17) / 17.0
                a = (1.0 - d * d) * 0.42 * (0.45 + 0.55 * stipple)
                blend_px(buf, w, h, x, y, 0.18, 0.12, 0.10, a)
    # Wry deadpan mouth
    draw_segment(buf, w, h, 212, 185, 300, 192, 5.5, (0.42, 0.22, 0.19, 0.96))
    draw_segment(buf, w, h, 224, 196, 288, 200, 3.0, (0.60, 0.36, 0.28, 0.50))
    # Thick expressive dark eyebrows peeking right above the sunglasses
    brow = (0.14, 0.08, 0.05, 1.0)
    draw_segment(buf, w, h, 152, 366, 226, 354, 11, brow)
    draw_segment(buf, w, h, 286, 358, 358, 374, 11, brow)
    return finalize_image(img, buf)


# ---------------------------------------------------------------------------
# Material Helper (Blender 4/5 safe & 100% glTF-exportable!)
# ---------------------------------------------------------------------------
def make_mat(name, color=(0.8, 0.8, 0.8), roughness=0.55, metallic=0.0, emission=None, emission_strength=0.0, coat=0.0, alpha=1.0, image=None, emission_image=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (color[0], color[1], color[2], 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.5
    if alpha < 1.0 and "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = alpha
    if emission is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (emission[0], emission[1], emission[2], 1.0)
    if emission_strength > 0.0 and "Emission Strength" in bsdf.inputs:
        bsdf.inputs["Emission Strength"].default_value = emission_strength

    if image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        tex.extension = "CLIP"
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha < 0.0 or (image.name in ("TEX_thermos_warn", "TEX_niemand_face")):
            nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
            if hasattr(mat, "blend_method"):
                mat.blend_method = "BLEND"
        if emission_image and "Emission Color" in bsdf.inputs:
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength if emission_strength > 0 else 1.4
    return mat


def assign_mat(obj, mat):
    if obj.data.materials:
        obj.data.materials[0] = mat
    else:
        obj.data.materials.append(mat)


# ---------------------------------------------------------------------------
# Geometry Helpers
# ---------------------------------------------------------------------------
def create_lathe(name, profile, segments, mat, col, parent=None, cap_bottom=True, cap_top=True):
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r <= 1e-5:
            v = bm.verts.new((0.0, 0.0, z))
            rings.append([v])
        else:
            ring = []
            for i in range(segments):
                ang = (2.0 * math.pi * i) / segments
                ring.append(bm.verts.new((r * math.cos(ang), r * math.sin(ang), z)))
            rings.append(ring)
    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        if len(a) == 1 and len(b) > 1:
            for i in range(segments):
                bm.faces.new((a[0], b[(i + 1) % segments], b[i]))
        elif len(a) > 1 and len(b) == 1:
            for i in range(segments):
                bm.faces.new((a[i], a[(i + 1) % segments], b[0]))
        elif len(a) > 1 and len(b) > 1:
            for i in range(segments):
                ni = (i + 1) % segments
                bm.faces.new((a[i], a[ni], b[ni], b[i]))
    if cap_bottom and len(rings[0]) > 2:
        bm.faces.new(list(reversed(rings[0])))
    if cap_top and len(rings[-1]) > 2:
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    link_to_col(obj, col)
    assign_mat(obj, mat)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_uv_sphere(name, radius, loc, scale, mat, col, parent=None, segs=24, rings=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    link_to_col(obj, col)
    assign_mat(obj, mat)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_box(name, size, loc, rot, mat, col, parent=None, bevel=0.02):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 3
        bpy.ops.object.modifier_apply(modifier=mod.name)
    link_to_col(obj, col)
    assign_mat(obj, mat)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_cyl(name, r1, r2, depth, loc, rot, mat, col, parent=None, verts=24):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    link_to_col(obj, col)
    assign_mat(obj, mat)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_torus(name, major_r, minor_r, loc, rot, mat, col, parent=None, major_seg=32, minor_seg=12, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r,
        minor_radius=minor_r,
        major_segments=major_seg,
        minor_segments=minor_seg,
        location=loc,
        rotation=rot,
    )
    obj = bpy.context.active_object
    obj.name = name
    if scale != (1, 1, 1):
        obj.scale = scale
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    link_to_col(obj, col)
    assign_mat(obj, mat)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_tube_curve(name, points, radius, mat, col, parent=None, bevel_res=6, res=16):
    cdata = bpy.data.curves.new(name + "_curve", type="CURVE")
    cdata.dimensions = "3D"
    cdata.resolution_u = res
    cdata.bevel_depth = radius
    cdata.bevel_resolution = bevel_res
    cdata.use_fill_caps = True
    spline = cdata.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for i, pt in enumerate(points):
        spline.points[i].co = (pt[0], pt[1], pt[2], 1.0)
    cobj = bpy.data.objects.new(name + "_tmp", cdata)
    link_to_col(cobj, col)
    bpy.ops.object.select_all(action="DESELECT")
    cobj.select_set(True)
    bpy.context.view_layer.objects.active = cobj
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.active_object
    obj.name = name
    assign_mat(obj, mat)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_smooth_tube(name, points, radius, mat, col, parent=None, bevel_res=6):
    cdata = bpy.data.curves.new(name + "_sc", type="CURVE")
    cdata.dimensions = "3D"
    cdata.resolution_u = 18
    cdata.bevel_depth = radius
    cdata.bevel_resolution = bevel_res
    cdata.use_fill_caps = True
    spline = cdata.splines.new("NURBS")
    spline.points.add(len(points) - 1)
    for i, pt in enumerate(points):
        spline.points[i].co = (pt[0], pt[1], pt[2], 1.0)
    spline.use_endpoint_u = True
    cobj = bpy.data.objects.new(name + "_tmp", cdata)
    link_to_col(cobj, col)
    bpy.ops.object.select_all(action="DESELECT")
    cobj.select_set(True)
    bpy.context.view_layer.objects.active = cobj
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.active_object
    obj.name = name
    assign_mat(obj, mat)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_decal_plane(name, w, h, loc, rot, mat, col, parent=None):
    mesh = bpy.data.meshes.new(name)
    hw, hh = w * 0.5, h * 0.5
    verts = [(-hw, 0.0, -hh), (hw, 0.0, -hh), (hw, 0.0, hh), (-hw, 0.0, hh)]
    mesh.from_pydata(verts, [], [(0, 1, 2, 3)])
    uv_layer = mesh.uv_layers.new(name="UVMap")
    uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    for i, uv in enumerate(uvs):
        uv_layer.data[i].uv = uv
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    link_to_col(obj, col)
    assign_mat(obj, mat)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_curved_decal_patch(name, radius, z_center, height, angle_center, angle_span, mat, col, parent=None, segs=16):
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    z0, z1 = z_center - height * 0.5, z_center + height * 0.5
    cols_v = []
    for i in range(segs + 1):
        u = i / segs
        ang = angle_center - angle_span * 0.5 + u * angle_span
        x = radius * math.cos(ang)
        y = radius * math.sin(ang)
        vb = bm.verts.new((x, y, z0))
        vt = bm.verts.new((x, y, z1))
        cols_v.append((vb, vt, u))
    for i in range(segs):
        vb0, vt0, u0 = cols_v[i]
        vb1, vt1, u1 = cols_v[i + 1]
        f = bm.faces.new((vb0, vb1, vt1, vt0))
        f.loops[0][uv_layer].uv = (u0, 0.0)
        f.loops[1][uv_layer].uv = (u1, 0.0)
        f.loops[2][uv_layer].uv = (u1, 1.0)
        f.loops[3][uv_layer].uv = (u0, 1.0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    link_to_col(obj, col)
    assign_mat(obj, mat)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


# ---------------------------------------------------------------------------
# ASSET 1: Herr Niemand (matching turnaround sheet!)
# ---------------------------------------------------------------------------
def add_beveled_cyl(name, r1, r2, depth, loc, mat, col, parent=None, verts=48, bevel=0.025):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = bevel
    mod.segments = 3
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(40)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    link_to_col(obj, col)
    assign_mat(obj, mat)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def build_herr_niemand(col, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_herr_niemand", None)
    root.location = pos
    link_to_col(root, col)

    # True deep burgundy in Blender linear RGB (equivalent to rich sRGB #76192C!)
    mat_robe = make_mat("MAT_niemand_robe", (0.18, 0.011, 0.028), roughness=0.92)
    mat_robe_dark = make_mat("MAT_niemand_robe_dark", (0.105, 0.006, 0.016), roughness=0.94)
    mat_turtle = make_mat("MAT_niemand_turtleneck", (0.032, 0.034, 0.040), roughness=0.84)
    mat_pants = make_mat("MAT_niemand_pants", (0.095, 0.100, 0.115), roughness=0.88)
    mat_slipper = make_mat("MAT_niemand_slipper", (0.075, 0.075, 0.085), roughness=0.92)
    mat_skin = make_mat("MAT_niemand_skin", (0.72, 0.44, 0.30), roughness=0.58)
    mat_face = make_mat("MAT_niemand_face", (0.72, 0.44, 0.30), roughness=0.56, image=build_niemand_face_image())
    mat_hair = make_mat("MAT_niemand_hair", (0.075, 0.036, 0.018), roughness=0.68)
    mat_glass_frame = make_mat("MAT_sunglass_frame", (0.03, 0.03, 0.035), roughness=0.22, coat=0.6)
    mat_glass_lens = make_mat("MAT_sunglass_lens", (0.02, 0.025, 0.035), roughness=0.06, metallic=0.35, coat=1.0)
    mat_cup = make_mat("MAT_coffee_cup", (0.95, 0.94, 0.92), roughness=0.45)
    mat_cup_lid = make_mat("MAT_coffee_lid", (0.97, 0.97, 0.96), roughness=0.30, coat=0.3)

    # Cozy slippers firmly grounded at z = 0
    for side, sx in (("L", 0.11), ("R", -0.11)):
        add_uv_sphere(f"HN_slipper_{side}", 0.085, (sx, -0.055, 0.042), (0.82, 1.65, 0.50), mat_slipper, col, root)
        add_cyl(f"HN_sole_{side}", 0.068, 0.070, 0.022, (sx, -0.055, 0.011), (0, 0, 0), mat_turtle, col, root, 20)
        # Bare ankle / cuff transition
        add_cyl(f"HN_ankle_{side}", 0.042, 0.045, 0.08, (sx, 0.0, 0.095), (0, 0, 0), mat_skin, col, root, 16)
        # Jogging pants leg + elastic cuff
        add_cyl(f"HN_cuff_{side}", 0.055, 0.062, 0.055, (sx, 0.0, 0.145), (0, 0, 0), mat_pants, col, root, 18)
        add_cyl(f"HN_leg_{side}", 0.072, 0.095, 0.52, (sx, 0.0, 0.42), (0, 0, 0), mat_pants, col, root, 20)

    # Soft draped bathrobe lower skirt + upper torso (lathed with slight gentle bell flare)
    robe_profile = [
        (0.0, 0.43),
        (0.275, 0.43),
        (0.265, 0.56),
        (0.245, 0.72),
        (0.215, 0.88),
        (0.205, 0.99),  # cinched waist
        (0.228, 1.12),
        (0.248, 1.27),
        (0.238, 1.38),
        (0.185, 1.44),
        (0.105, 1.465),
        (0.0, 1.465),
    ]
    robe = create_lathe("HN_robe_body", robe_profile, 28, mat_robe, col, root)
    robe.scale = (1.06, 0.78, 1.0)
    bpy.ops.object.select_all(action="DESELECT")
    robe.select_set(True)
    bpy.context.view_layer.objects.active = robe
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # Front black turtleneck visible in V-opening
    turtle_torso = add_uv_sphere("HN_turtleneck_front", 0.14, (0.0, -0.105, 1.28), (0.64, 0.62, 1.22), mat_turtle, col, root)
    add_cyl("HN_turtleneck_collar", 0.078, 0.074, 0.10, (0.0, -0.01, 1.48), (0, 0, 0), mat_turtle, col, root, 22)

    # Front vertical center trim / bathrobe overlap edge & darker hem band
    add_box("HN_robe_trim_mid", (0.055, 0.05, 0.56), (0.0, -0.195, 0.71), (0, 0, 0), mat_robe_dark, col, root, bevel=0.015)

    # Plush shawl collar tucked neatly flanking the black V-neck
    add_smooth_tube(
        "HN_shawl_collar_R",
        [(-0.015, -0.18, 1.01), (-0.072, -0.182, 1.18), (-0.105, -0.130, 1.38), (-0.090, 0.02, 1.485), (0.0, 0.095, 1.495)],
        0.036, mat_robe_dark, col, root,
    )
    add_smooth_tube(
        "HN_shawl_collar_L",
        [(0.015, -0.18, 1.01), (0.072, -0.182, 1.18), (0.105, -0.130, 1.38), (0.090, 0.02, 1.485), (0.0, 0.095, 1.495)],
        0.036, mat_robe_dark, col, root,
    )

    # Waist belt sash + knot + two dangling ends
    belt = add_torus("HN_belt", 0.215, 0.032, (0.0, 0.0, 1.00), (0, 0, 0), mat_robe_dark, col, root, scale=(1.08, 0.80, 1.15))
    add_uv_sphere("HN_belt_knot", 0.042, (0.0, -0.195, 0.995), (1.1, 0.8, 0.95), mat_robe, col, root)
    add_smooth_tube("HN_belt_tail_R", [(-0.02, -0.195, 0.97), (-0.055, -0.225, 0.82), (-0.068, -0.23, 0.67)], 0.026, mat_robe_dark, col, root)
    add_smooth_tube("HN_belt_tail_L", [(0.02, -0.195, 0.97), (0.050, -0.222, 0.80), (0.060, -0.225, 0.63)], 0.026, mat_robe_dark, col, root)

    # Two front patch pockets
    for side, sx in (("L", 0.135), ("R", -0.135)):
        add_box(f"HN_pocket_{side}", (0.115, 0.045, 0.145), (sx, -0.185, 0.78), (0, 0, 0.25 if sx < 0 else -0.25), mat_robe_dark, col, root, bevel=0.015)

    # Right arm relaxed downward
    add_smooth_tube("HN_arm_R", [(-0.22, 0.0, 1.36), (-0.30, -0.02, 1.14), (-0.285, -0.04, 0.90)], 0.070, mat_robe, col, root)
    add_torus("HN_cuff_R", 0.066, 0.020, (-0.282, -0.042, 0.895), (0.12, 0.0, 0.0), mat_robe_dark, col, root)
    add_uv_sphere("HN_hand_R", 0.048, (-0.275, -0.048, 0.825), (0.85, 0.68, 1.15), mat_skin, col, root)

    # Left arm bent forward holding the white to-go coffee cup!
    add_smooth_tube("HN_arm_L", [(0.22, 0.0, 1.36), (0.31, -0.04, 1.16), (0.235, -0.22, 1.13)], 0.068, mat_robe, col, root)
    add_torus("HN_cuff_L", 0.064, 0.020, (0.242, -0.205, 1.135), (1.35, 0.0, -0.45), mat_robe_dark, col, root)
    add_uv_sphere("HN_hand_L", 0.046, (0.215, -0.255, 1.14), (1.0, 0.92, 0.88), mat_skin, col, root)

    # White to-go coffee cup + white lid
    cup = add_cyl("HN_coffee_cup", 0.036, 0.050, 0.145, (0.195, -0.285, 1.185), (0.04, -0.03, 0.0), mat_cup, col, root, 24)
    add_cyl("HN_coffee_lid_rim", 0.054, 0.054, 0.018, (0.197, -0.286, 1.262), (0.04, -0.03, 0.0), mat_cup_lid, col, root, 24)
    add_cyl("HN_coffee_lid_top", 0.048, 0.044, 0.018, (0.198, -0.286, 1.276), (0.04, -0.03, 0.0), mat_cup_lid, col, root, 24)

    # Head, face decal (alpha-feathered curved patch hugged tight to head!), ears, nose
    add_cyl("HN_neck", 0.058, 0.062, 0.09, (0.0, -0.005, 1.54), (0, 0, 0), mat_skin, col, root, 20)
    add_uv_sphere("HN_head", 0.135, (0.0, -0.01, 1.65), (0.90, 0.96, 1.14), mat_skin, col, root, segs=32, rings=24)
    # Tightly curved alpha decal matching head profile so zero rectangular jaw edge sticks out
    bm_fd = bmesh.new()
    uv_fd = bm_fd.loops.layers.uv.new("UVMap")
    segs_u, segs_v = 18, 12
    grid_v = []
    for iv in range(segs_v + 1):
        v = iv / segs_v
        lat = -0.62 + v * 1.18  # radians below/above eye center
        row_v = []
        for iu in range(segs_u + 1):
            u = iu / segs_u
            lon = -math.pi * 0.5 + (u - 0.5) * 1.28
            r_lat = math.cos(lat)
            x = 0.126 * r_lat * math.cos(lon)
            y = -0.01 + 0.134 * r_lat * math.sin(lon)
            z = 1.65 + 0.157 * math.sin(lat)
            row_v.append((bm_fd.verts.new((x, y, z)), u, v))
        grid_v.append(row_v)
    for iv in range(segs_v):
        for iu in range(segs_u):
            a, ua, va = grid_v[iv][iu]
            b, ub, vb = grid_v[iv][iu + 1]
            c, uc, vc = grid_v[iv + 1][iu + 1]
            d, ud, vd = grid_v[iv + 1][iu]
            f = bm_fd.faces.new((a, b, c, d))
            f.loops[0][uv_fd].uv = (ua, va)
            f.loops[1][uv_fd].uv = (ub, vb)
            f.loops[2][uv_fd].uv = (uc, vc)
            f.loops[3][uv_fd].uv = (ud, vd)
    bmesh.ops.recalc_face_normals(bm_fd, faces=bm_fd.faces)
    mesh_fd = bpy.data.meshes.new("HN_face_decal")
    bm_fd.to_mesh(mesh_fd)
    bm_fd.free()
    obj_fd = bpy.data.objects.new("HN_face_decal", mesh_fd)
    link_to_col(obj_fd, col)
    assign_mat(obj_fd, mat_face)
    set_smooth(obj_fd)
    parent_keep_local(obj_fd, root)
    # Nose & ears
    add_uv_sphere("HN_nose", 0.024, (0.0, -0.145, 1.642), (0.78, 1.15, 1.05), mat_skin, col, root)
    for side, sx in (("L", 0.122), ("R", -0.122)):
        add_uv_sphere(f"HN_ear_{side}", 0.028, (sx, 0.0, 1.645), (0.55, 0.78, 1.22), mat_skin, col, root)

    # Iconic black rectangular sunglasses!
    for side, sx in (("L", 0.050), ("R", -0.050)):
        add_box(f"HN_lens_{side}", (0.072, 0.014, 0.048), (sx, -0.144, 1.668), (0, 0, 0), mat_glass_lens, col, root, bevel=0.005)
        add_box(f"HN_frame_{side}", (0.080, 0.010, 0.055), (sx, -0.140, 1.668), (0, 0, 0), mat_glass_frame, col, root, bevel=0.004)
    add_box("HN_bridge", (0.028, 0.012, 0.012), (0.0, -0.145, 1.676), (0, 0, 0), mat_glass_frame, col, root, bevel=0.002)
    for side, sx in (("L", 0.090), ("R", -0.090)):
        add_smooth_tube(f"HN_temple_{side}", [(sx, -0.138, 1.678), (sx * 1.28, -0.06, 1.675), (sx * 1.32, 0.02, 1.662)], 0.006, mat_glass_frame, col, root)

    # Tousled dark-brown stylized hair (full volume + back nape coverage + overlapping swept locks!)
    add_uv_sphere("HN_hair_cap", 0.140, (0.0, 0.020, 1.71), (0.95, 1.02, 0.86), mat_hair, col, root, segs=24, rings=16)
    add_uv_sphere("HN_hair_back", 0.122, (0.0, 0.058, 1.645), (0.96, 0.80, 0.94), mat_hair, col, root, segs=22, rings=14)
    locks = [
        [(-0.08, -0.08, 1.76), (-0.11, -0.115, 1.72), (-0.09, -0.132, 1.69)],
        [(-0.03, -0.09, 1.79), (-0.055, -0.125, 1.76), (-0.04, -0.138, 1.72)],
        [(0.02, -0.09, 1.80), (0.04, -0.125, 1.77), (0.08, -0.118, 1.73)],
        [(0.07, -0.06, 1.79), (0.11, -0.095, 1.75), (0.122, -0.065, 1.70)],
        [(-0.06, 0.00, 1.83), (-0.02, -0.05, 1.85), (0.06, -0.07, 1.81)],
        [(0.00, 0.02, 1.835), (-0.06, -0.03, 1.845), (-0.11, -0.06, 1.80)],
        [(0.04, 0.04, 1.82), (0.09, -0.01, 1.81), (0.125, -0.03, 1.74)],
        [(-0.08, 0.05, 1.78), (-0.125, 0.02, 1.74), (-0.128, -0.02, 1.68)],
        [(0.08, 0.06, 1.77), (0.122, 0.04, 1.71), (0.115, 0.02, 1.64)],
        [(-0.06, 0.09, 1.76), (-0.08, 0.13, 1.66), (-0.07, 0.11, 1.56)],
        [(0.00, 0.11, 1.76), (0.00, 0.142, 1.66), (0.00, 0.118, 1.555)],
        [(0.06, 0.09, 1.75), (0.08, 0.13, 1.66), (0.07, 0.11, 1.56)],
    ]
    for i, pts in enumerate(locks):
        add_smooth_tube(f"HN_hair_lock_{i}", pts, 0.030 if i < 6 else 0.026, mat_hair, col, root)

    return root


# ---------------------------------------------------------------------------
# ASSET 2: Navi-Bot 404 (glossy cyan-blue hovering drone!)
# ---------------------------------------------------------------------------
def build_navibot_404(col, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_navibot_404", None)
    root.location = pos
    link_to_col(root, col)

    mat_shell = make_mat("MAT_navi_shell", (0.14, 0.56, 0.74), roughness=0.22, metallic=0.42, coat=0.8)
    mat_dark = make_mat("MAT_navi_dark", (0.08, 0.11, 0.16), roughness=0.28, metallic=0.75)
    mat_silver = make_mat("MAT_navi_silver", (0.76, 0.82, 0.88), roughness=0.20, metallic=0.90)
    mat_cyan_glow = make_mat("MAT_navi_cyan_glow", (0.28, 0.92, 1.0), roughness=0.15, emission=(0.22, 0.88, 1.0), emission_strength=3.2)
    mat_face = make_mat("MAT_navi_face", (0.02, 0.05, 0.09), roughness=0.06, coat=1.0, image=build_navibot_face_image(), emission_image=True, emission_strength=2.2)

    # Spherical main drone body
    add_uv_sphere("NB_body", 0.25, (0, 0, 0.26), (1.05, 0.96, 1.0), mat_shell, col, root, segs=32, rings=24)
    # Recessed dark bezel frame on front (-Y)
    add_box("NB_bezel", (0.37, 0.08, 0.275), (0, -0.205, 0.255), (0, 0, 0), mat_dark, col, root, bevel=0.055)
    # Curved glossy screen face decal
    add_decal_plane("NB_screen", 0.305, 0.225, (0, -0.248, 0.255), (0, 0, 0), mat_face, col, root)

    # Side ear thruster pods
    for side, sx in (("L", 0.255), ("R", -0.255)):
        add_cyl(f"NB_ear_{side}", 0.095, 0.080, 0.08, (sx, 0.0, 0.26), (0, math.pi * 0.5 * (1 if sx > 0 else -1), 0), mat_dark, col, root, 24)
        add_torus(f"NB_ear_ring_{side}", 0.068, 0.012, (sx * 1.12, 0.0, 0.26), (0, math.pi * 0.5, 0), mat_silver, col, root)
        add_cyl(f"NB_ear_glow_{side}", 0.042, 0.042, 0.015, (sx * 1.15, 0.0, 0.26), (0, math.pi * 0.5, 0), mat_cyan_glow, col, root, 20)

    # Cute angled side wing fins connected to ear pods with silver hinge arms (nothing floats!)
    for side, sx in (("L", 0.255), ("R", -0.255)):
        rot_y = 0.58 if sx > 0 else -0.58
        add_cyl(f"NB_hinge_{side}", 0.016, 0.016, 0.08, (sx * 0.96, -0.01, 0.165), (0, math.pi * 0.5 * (1 if sx > 0 else -1), 0), mat_silver, col, root, 12)
        add_box(f"NB_wing_{side}", (0.040, 0.13, 0.22), (sx * 1.06, -0.015, 0.085), (0.08, rot_y, 0.0), mat_shell, col, root, bevel=0.016)
        add_box(f"NB_wing_trim_{side}", (0.044, 0.10, 0.028), (sx * 1.15, -0.015, 0.032), (0.08, rot_y, 0.0), mat_cyan_glow, col, root, bevel=0.008)

    # Glowing bottom hover ring
    add_torus("NB_hover_base", 0.135, 0.022, (0, 0, 0.025), (0, 0, 0), mat_dark, col, root)
    add_torus("NB_hover_glow", 0.110, 0.014, (0, 0, 0.012), (0, 0, 0), mat_cyan_glow, col, root)

    # Top curved antenna + glowing "!" exclamation shard
    add_cyl("NB_ant_base", 0.042, 0.028, 0.04, (0, 0.0, 0.51), (0, 0, 0), mat_silver, col, root, 16)
    add_cyl("NB_ant_stem", 0.012, 0.012, 0.11, (0, 0.0, 0.575), (0, 0, 0), mat_silver, col, root, 12)
    add_box("NB_excl_bar", (0.038, 0.024, 0.125), (0, 0.0, 0.72), (0, 0.08, 0), mat_cyan_glow, col, root, bevel=0.009)
    add_uv_sphere("NB_excl_dot", 0.022, (0, 0.0, 0.625), (1.0, 0.75, 1.0), mat_cyan_glow, col, root, segs=16, rings=12)

    return root


# ---------------------------------------------------------------------------
# ASSET 3: Gelbe Glitch-Thermoskanne
# ---------------------------------------------------------------------------
def build_glitch_thermos(col, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_glitch_thermos", None)
    root.location = pos
    link_to_col(root, col)

    mat_yellow = make_mat("MAT_thermos_yellow", (0.78, 0.50, 0.025), roughness=0.32, metallic=0.18, coat=0.45)
    mat_steel = make_mat("MAT_thermos_steel", (0.78, 0.81, 0.85), roughness=0.22, metallic=0.92)
    mat_black = make_mat("MAT_thermos_black", (0.04, 0.045, 0.055), roughness=0.48, metallic=0.25)
    mat_warn = make_mat("MAT_thermos_warn", (1.0, 1.0, 1.0), roughness=0.34, image=build_thermos_warning_image())
    mat_glitch_v = make_mat("MAT_glitch_violet", (0.68, 0.22, 1.0), roughness=0.15, emission=(0.72, 0.24, 1.0), emission_strength=4.2)
    mat_glitch_c = make_mat("MAT_glitch_cyan", (0.18, 0.94, 1.0), roughness=0.15, emission=(0.18, 0.94, 1.0), emission_strength=4.0)

    # Retro lathed yellow thermos body
    body_profile = [
        (0.0, 0.0),
        (0.148, 0.0),
        (0.158, 0.022),
        (0.158, 0.44),
        (0.150, 0.47),
        (0.138, 0.49),
        (0.0, 0.49),
    ]
    create_lathe("TH_body", body_profile, 32, mat_yellow, col, root)
    # Brushed steel bottom ring
    add_torus("TH_base_ring", 0.150, 0.014, (0, 0, 0.014), (0, 0, 0), mat_steel, col, root)
    # Grooved stainless steel cup lid on top
    lid_profile = [
        (0.0, 0.485),
        (0.148, 0.485),
        (0.152, 0.505),
        (0.150, 0.625),
        (0.136, 0.665),
        (0.105, 0.680),
        (0.0, 0.680),
    ]
    create_lathe("TH_lid", lid_profile, 32, mat_steel, col, root)
    for gz in (0.505, 0.520, 0.535):
        add_torus(f"TH_lid_groove_{gz:.3f}", 0.152, 0.004, (0, 0, gz), (0, 0, 0), mat_black, col, root)

    # Black D-shaped side handle mounted on right side (+X)
    add_box("TH_handle_top_mount", (0.045, 0.042, 0.036), (0.165, 0.0, 0.415), (0, 0, 0), mat_steel, col, root, bevel=0.006)
    add_box("TH_handle_bot_mount", (0.045, 0.042, 0.036), (0.165, 0.0, 0.105), (0, 0, 0), mat_steel, col, root, bevel=0.006)
    add_smooth_tube(
        "TH_handle_grip",
        [(0.175, 0.0, 0.415), (0.245, 0.0, 0.40), (0.258, 0.0, 0.26), (0.245, 0.0, 0.12), (0.175, 0.0, 0.105)],
        0.022, mat_black, col, root,
    )

    # Curved warning triangle decal on front (-Y side)
    add_curved_decal_patch("TH_warning_decal", 0.161, 0.315, 0.155, -math.pi * 0.5, 0.96, mat_warn, col, root, segs=12)

    # Glowing 3D violet-cyan glitch crack on left side (-X / slightly front)
    crack_segs = [
        ((-0.148, -0.055, 0.28), (-0.152, -0.058, 0.35), 0.014, mat_glitch_v),
        ((-0.150, -0.058, 0.28), (-0.145, -0.065, 0.20), 0.015, mat_glitch_c),
        ((-0.145, -0.065, 0.20), (-0.138, -0.072, 0.13), 0.010, mat_glitch_v),
        ((-0.148, -0.055, 0.25), (-0.125, -0.098, 0.27), 0.012, mat_glitch_c),
        ((-0.148, -0.055, 0.22), (-0.120, -0.102, 0.19), 0.011, mat_glitch_v),
        ((-0.148, -0.055, 0.25), (-0.155, 0.010, 0.29), 0.011, mat_glitch_c),
    ]
    for i, (p0, p1, r, m) in enumerate(crack_segs):
        add_tube_curve(f"TH_crack_{i}", [p0, p1], r, m, col, root)

    # Floating voxel glitch cubes grouped under ANIM_thermos_voxels
    vox_parent = bpy.data.objects.new("ANIM_thermos_voxels", None)
    link_to_col(vox_parent, col)
    parent_keep_local(vox_parent, root)
    voxels = [
        ((-0.21, -0.07, 0.26), 0.040, mat_glitch_v),
        ((-0.25, -0.05, 0.31), 0.028, mat_glitch_c),
        ((-0.23, -0.10, 0.20), 0.032, mat_glitch_c),
        ((-0.28, -0.06, 0.24), 0.022, mat_glitch_v),
        ((-0.19, 0.02, 0.32), 0.026, mat_glitch_v),
        ((-0.22, -0.02, 0.16), 0.022, mat_glitch_v),
        ((-0.31, -0.09, 0.28), 0.018, mat_glitch_c),
    ]
    for i, (loc, sz, m) in enumerate(voxels):
        add_box(f"TH_voxel_{i}", (sz, sz, sz), loc, (0.2 * i, 0.35 * i, 0.15 * i), m, col, vox_parent, bevel=0.002)

    return root


# ---------------------------------------------------------------------------
# ASSET 4: Legendäre Lootbox (purple-gold treasure chest!)
# ---------------------------------------------------------------------------
def build_legendary_lootbox(col, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_legendary_lootbox", None)
    root.location = pos
    link_to_col(root, col)

    mat_purple = make_mat("MAT_loot_purple", (0.14, 0.045, 0.28), roughness=0.38, metallic=0.20, coat=0.55)
    mat_gold = make_mat("MAT_loot_gold", (0.84, 0.56, 0.08), roughness=0.22, metallic=0.92, coat=0.4)
    mat_rune = make_mat("MAT_loot_rune", (0.72, 0.22, 1.0), roughness=0.15, emission=(0.76, 0.24, 1.0), emission_strength=4.2)
    mat_glow = make_mat("MAT_loot_glow", (1.0, 0.78, 0.22), roughness=0.10, emission=(1.0, 0.74, 0.18), emission_strength=6.0)
    mat_padlock_q = make_mat("MAT_loot_padlock_q", (0.92, 0.70, 0.18), roughness=0.24, metallic=0.85, image=build_lootbox_question_image())
    mat_tag = make_mat("MAT_loot_tag", (0.91, 0.85, 0.70), roughness=0.85, image=build_lootbox_tag_image())
    mat_rope = make_mat("MAT_loot_rope", (0.72, 0.62, 0.44), roughness=0.9)

    # Lower chest box
    add_box("LB_base", (0.72, 0.50, 0.34), (0, 0, 0.17), (0, 0, 0), mat_purple, col, root, bevel=0.025)
    # Chunky gold bottom skirt & vertical corner columns
    add_box("LB_gold_bottom", (0.77, 0.55, 0.065), (0, 0, 0.0325), (0, 0, 0), mat_gold, col, root, bevel=0.012)
    for sx in (-0.34, 0.34):
        for sy in (-0.23, 0.23):
            add_box(f"LB_corner_{sx:.1f}_{sy:.1f}", (0.085, 0.085, 0.35), (sx, sy, 0.175), (0, 0, 0), mat_gold, col, root, bevel=0.012)
    # Top lip rim
    add_box("LB_rim_lower", (0.77, 0.55, 0.045), (0, 0, 0.335), (0, 0, 0), mat_gold, col, root, bevel=0.008)

    # Glowing seam peeking from cracked lid!
    glow_strip = add_box("ANIM_lootbox_glow", (0.68, 0.46, 0.042), (0, 0, 0.362), (0, 0, 0), mat_glow, col, root, bevel=0.006)

    # Slightly opened arched treasure chest lid
    lid_pivot = bpy.data.objects.new("LB_lid_pivot", None)
    lid_pivot.location = (0, 0.24, 0.37)
    lid_pivot.rotation_euler = (-0.11, 0, 0)
    link_to_col(lid_pivot, col)
    parent_keep_local(lid_pivot, root)

    add_cyl("LB_lid_arch", 0.25, 0.25, 0.72, (0, -0.24, 0.01), (0, math.pi * 0.5, 0), mat_purple, col, lid_pivot, 28)
    for bx in (-0.34, 0.0, 0.34):
        add_cyl(f"LB_lid_band_{bx:.1f}", 0.272, 0.272, 0.068 if bx == 0 else 0.075, (bx, -0.24, 0.01), (0, math.pi * 0.5, 0), mat_gold, col, lid_pivot, 28)
    # Glowing angular rune framing on front, back & lid panels (matches turnaround sheet!)
    for sx in (-0.19, 0.19):
        add_box(f"LB_rune_top_f_{sx:.2f}", (0.155, 0.016, 0.016), (sx, -0.252, 0.265), (0, 0, 0), mat_rune, col, root, bevel=0.002)
        add_box(f"LB_rune_bot_f_{sx:.2f}", (0.155, 0.016, 0.016), (sx, -0.252, 0.110), (0, 0, 0), mat_rune, col, root, bevel=0.002)
        add_box(f"LB_rune_l_f_{sx:.2f}", (0.016, 0.016, 0.170), (sx - 0.070, -0.252, 0.188), (0, 0, 0), mat_rune, col, root, bevel=0.002)
        add_box(f"LB_rune_r_f_{sx:.2f}", (0.016, 0.016, 0.170), (sx + 0.070, -0.252, 0.188), (0, 0, 0), mat_rune, col, root, bevel=0.002)
        add_box(f"LB_rune_top_b_{sx:.2f}", (0.155, 0.016, 0.016), (sx, 0.252, 0.265), (0, 0, 0), mat_rune, col, root, bevel=0.002)
        add_box(f"LB_rune_bot_b_{sx:.2f}", (0.155, 0.016, 0.016), (sx, 0.252, 0.110), (0, 0, 0), mat_rune, col, root, bevel=0.002)
        add_cyl(f"LB_lid_rune_{sx:.2f}", 0.258, 0.258, 0.022, (sx, -0.24, 0.01), (0, math.pi * 0.5, 0), mat_rune, col, lid_pivot, 24)

    # Big chunky golden "?" padlock on the front (-Y)
    add_torus("LB_lock_shackle", 0.062, 0.018, (0, -0.278, 0.325), (math.pi * 0.5, 0, 0), mat_gold, col, root)
    add_box("LB_lock_body", (0.165, 0.068, 0.155), (0, -0.285, 0.228), (0, 0, 0), mat_gold, col, root, bevel=0.018)
    add_decal_plane("LB_lock_face", 0.140, 0.135, (0, -0.322, 0.228), (0, 0, 0), mat_padlock_q, col, root)

    # Goofy dangling price tag ("99,99 €") on right side (+X)
    add_smooth_tube("LB_tag_string", [(0.36, -0.14, 0.35), (0.415, -0.17, 0.28), (0.425, -0.18, 0.21)], 0.006, mat_rope, col, root)
    add_box("LB_tag_card", (0.115, 0.010, 0.175), (0.432, -0.182, 0.125), (0.05, 0.18, -0.18), mat_tag, col, root, bevel=0.003)
    add_decal_plane("LB_tag_decal_f", 0.110, 0.168, (0.431, -0.189, 0.125), (0.05, 0.18, -0.18), mat_tag, col, root)
    add_decal_plane("LB_tag_decal_b", 0.110, 0.168, (0.433, -0.175, 0.125), (-0.05, -0.18, math.pi - 0.18), mat_tag, col, root)

    return root


# ---------------------------------------------------------------------------
# ASSET 5: Grauer T-Pose-NPC (unpainted tabletop debug soldier!)
# ---------------------------------------------------------------------------
def build_tpose_npc(col, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_tpose_npc", None)
    root.location = pos
    link_to_col(root, col)

    mat_gray = make_mat("MAT_tpose_gray", (0.58, 0.60, 0.63), roughness=0.76)
    mat_base = make_mat("MAT_tpose_base", (0.28, 0.30, 0.33), roughness=0.80)

    # Round tabletop miniature base
    add_cyl("TP_base", 0.32, 0.295, 0.055, (0, 0, 0.0275), (0, 0, 0), mat_base, col, root, 32)
    # Boots & legs
    for side, sx in (("L", 0.105), ("R", -0.105)):
        add_box(f"TP_boot_{side}", (0.115, 0.21, 0.09), (sx, -0.04, 0.10), (0, 0, 0), mat_gray, col, root, bevel=0.020)
        add_cyl(f"TP_leg_{side}", 0.072, 0.092, 0.68, (sx, 0.0, 0.46), (0, 0, 0), mat_gray, col, root, 18)
    # Armored torso & shoulder pads
    add_box("TP_pelvis", (0.31, 0.21, 0.14), (0, 0, 0.84), (0, 0, 0), mat_gray, col, root, bevel=0.03)
    add_box("TP_chest", (0.40, 0.26, 0.46), (0, 0, 1.14), (0, 0, 0), mat_gray, col, root, bevel=0.055)
    for side, sx in (("L", 0.245), ("R", -0.245)):
        add_uv_sphere(f"TP_pauldron_{side}", 0.105, (sx, 0, 1.32), (1.05, 1.0, 0.88), mat_gray, col, root)
        # Rigid horizontal T-pose arms!
        add_cyl(f"TP_arm_{side}", 0.058, 0.048, 0.56, (sx + (0.28 if sx > 0 else -0.28), 0, 1.29), (0, math.pi * 0.5 * (1 if sx > 0 else -1), 0), mat_gray, col, root, 16)
        add_uv_sphere(f"TP_hand_{side}", 0.052, (sx + (0.58 if sx > 0 else -0.58), 0, 1.29), (1.2, 0.72, 0.82), mat_gray, col, root)
    # Helmeted head
    add_cyl("TP_neck", 0.068, 0.068, 0.09, (0, 0, 1.40), (0, 0, 0), mat_gray, col, root, 16)
    add_uv_sphere("TP_head", 0.132, (0, 0, 1.54), (0.94, 0.98, 1.05), mat_gray, col, root)
    add_uv_sphere("TP_helmet", 0.148, (0, 0.01, 1.59), (1.08, 1.06, 0.72), mat_gray, col, root)
    add_box("TP_visor", (0.16, 0.05, 0.05), (0, -0.125, 1.545), (0, 0, 0), mat_base, col, root, bevel=0.012)
    return root


# ---------------------------------------------------------------------------
# ASSET 6: Geklaute Sims-Poolleiter (gleaming chrome!)
# ---------------------------------------------------------------------------
def build_sims_pool_ladder(col, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_sims_pool_ladder", None)
    root.location = pos
    link_to_col(root, col)

    mat_chrome = make_mat("MAT_ladder_chrome", (0.88, 0.91, 0.95), roughness=0.14, metallic=0.96, coat=0.5)
    mat_step = make_mat("MAT_ladder_step", (0.72, 0.82, 0.90), roughness=0.38, metallic=0.25)
    mat_rubber = make_mat("MAT_ladder_rubber", (0.12, 0.16, 0.22), roughness=0.85)

    for side, sx in (("L", 0.28), ("R", -0.28)):
        pts = [
            (sx, -0.02, 0.0),
            (sx, -0.02, 0.95),
            (sx, -0.01, 1.18),
            (sx, 0.08, 1.38),
            (sx, 0.28, 1.44),
            (sx, 0.44, 1.32),
            (sx, 0.48, 1.08),
            (sx, 0.48, 0.72),
        ]
        add_smooth_tube(f"PL_rail_{side}", pts, 0.028, mat_chrome, col, root, bevel_res=8)
        # Bottom rubber cap + deck escutcheon flanges
        add_cyl(f"PL_foot_{side}", 0.036, 0.036, 0.03, (sx, -0.02, 0.015), (0, 0, 0), mat_rubber, col, root, 16)
        add_cyl(f"PL_flange_b_{side}", 0.062, 0.055, 0.025, (sx, 0.48, 0.73), (0, 0, 0), mat_chrome, col, root, 20)

    # 4 non-slip treads
    for i, z in enumerate((0.20, 0.45, 0.70, 0.95)):
        add_box(f"PL_step_{i}", (0.52, 0.115, 0.030), (0, -0.02, z), (0, 0, 0), mat_step, col, root, bevel=0.008)
        add_box(f"PL_step_grip_{i}", (0.44, 0.025, 0.008), (0, -0.045, z + 0.017), (0, 0, 0), mat_rubber, col, root, bevel=0.002)
    return root


# ---------------------------------------------------------------------------
# Presentation Stage (excluded from individual library exports)
# ---------------------------------------------------------------------------
def build_stage_pedestal(col):
    root = bpy.data.objects.new("STAGE_pedestal", None)
    link_to_col(root, col)
    mat_slate = make_mat("MAT_stage_slate", (0.09, 0.105, 0.145), roughness=0.58, metallic=0.14)
    mat_gold = make_mat("MAT_stage_gold", (0.85, 0.62, 0.14), roughness=0.28, metallic=0.88)
    mat_block = make_mat("MAT_stage_block", (0.13, 0.155, 0.205), roughness=0.45, metallic=0.18)

    add_beveled_cyl("STAGE_disc", 3.35, 3.25, 0.16, (0, 0.2, -0.08), mat_slate, col, root, 64, bevel=0.025)
    add_torus("STAGE_rim", 3.28, 0.032, (0, 0.2, 0.0), (0, 0, 0), mat_gold, col, root, major_seg=64, minor_seg=12)
    # Crisp beveled riser pedestal for the yellow thermos
    add_beveled_cyl("STAGE_thermos_riser", 0.30, 0.28, 0.42, (0.35, -0.10, 0.21), mat_block, col, root, 40, bevel=0.025)
    # Subtle hover disc beneath Navi-Bot 404
    add_beveled_cyl("STAGE_navi_ring", 0.24, 0.24, 0.024, (-0.82, -0.35, 0.012), mat_block, col, root, 32, bevel=0.006)
    return root


def select_hierarchy(obj):
    bpy.ops.object.select_all(action="DESELECT")
    stack = [obj]
    while stack:
        cur = stack.pop()
        cur.select_set(True)
        for ch in cur.children:
            stack.append(ch)
    bpy.context.view_layer.objects.active = obj


def export_single_asset(root, filename):
    orig_loc = root.location.copy()
    root.location = (0.0, 0.0, 0.0)
    bpy.context.view_layer.update()
    select_hierarchy(root)
    out_path = os.path.join(LIB_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    root.location = orig_loc
    bpy.context.view_layer.update()
    return out_path


def setup_studio_lighting_and_cameras(col):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "AgX" if "AgX" in [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items] else "Filmic"

    world = bpy.data.worlds.get("World") or bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.075, 0.09, 0.13, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    def add_light(name, ltype, loc, rot, energy, color, size=2.0):
        ldata = bpy.data.lights.new(name, type=ltype)
        ldata.energy = energy
        ldata.color = color
        if hasattr(ldata, "size"):
            ldata.size = size
        lobj = bpy.data.objects.new(name, ldata)
        lobj.location = loc
        lobj.rotation_euler = rot
        link_to_col(lobj, col)
        return lobj

    add_light("KeyLight", "AREA", (3.5, -5.0, 5.2), (0.95, 0.0, 0.62), 620.0, (1.0, 0.94, 0.86), size=3.5)
    add_light("FillLight", "AREA", (-4.8, -3.5, 3.2), (1.15, 0.0, -0.92), 260.0, (0.76, 0.86, 1.0), size=4.0)
    add_light("RimLight", "AREA", (0.2, 5.2, 4.4), (-1.05, 0.0, 3.14), 380.0, (0.72, 0.84, 1.0), size=4.5)

    def aim_camera(name, loc, target, lens=40):
        cdata = bpy.data.cameras.new(name)
        cdata.lens = lens
        cobj = bpy.data.objects.new(name, cdata)
        cobj.location = loc
        direction = Vector(target) - Vector(loc)
        cobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        link_to_col(cobj, col)
        return cobj

    cam_front = aim_camera("CAM_front", (0.0, -6.45, 2.55), (0.0, 0.28, 0.88), lens=38)
    cam_back = aim_camera("CAM_back", (-0.6, 6.45, 2.65), (0.0, 0.22, 0.88), lens=38)
    scene.camera = cam_front
    return cam_front, cam_back


def main():
    clear_scene()
    col_assets = ensure_collection("CORE_ASSETS")
    col_stage = ensure_collection("STAGE")
    col_studio = ensure_collection("STUDIO")

    build_stage_pedestal(col_stage)

    assets = [
        (build_herr_niemand(col_assets, (-2.15, -0.05, 0.0)), "herr-niemand.glb"),
        (build_navibot_404(col_assets, (-0.82, -0.35, 0.88)), "navibot-404.glb"),
        (build_glitch_thermos(col_assets, (0.35, -0.10, 0.42)), "glitch-thermos.glb"),
        (build_legendary_lootbox(col_assets, (1.58, -0.05, 0.0)), "legendary-lootbox.glb"),
        (build_tpose_npc(col_assets, (-1.18, 1.72, 0.0)), "tpose-npc.glb"),
        (build_sims_pool_ladder(col_assets, (1.05, 1.48, 0.0)), "sims-pool-ladder.glb"),
    ]

    cam_front, cam_back = setup_studio_lighting_and_cameras(col_studio)
    bpy.context.view_layer.update()

    # Save master .blend
    blend_path = os.path.join(LIB_DIR, "core-parade.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)

    # Export each individual reusable asset centered at (0,0,0)
    exported = []
    for root, fname in assets:
        p = export_single_asset(root, fname)
        exported.append({"asset": root.name, "path": p, "bytes": os.path.getsize(p)})

    # Export combined parade scene (assets + stage, excluding lights/cameras)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in list(col_assets.objects) + list(col_stage.objects):
        obj.select_set(True)
    parade_glb = os.path.join(PREVIEW_ASSET_DIR, "core-parade.glb")
    bpy.ops.export_scene.gltf(
        filepath=parade_glb,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )

    # Render front & back studio verification PNGs
    front_png = os.path.join(SCRATCH_DIR, "core-front.png")
    back_png = os.path.join(SCRATCH_DIR, "core-back.png")
    bpy.context.scene.camera = cam_front
    bpy.context.scene.render.filepath = front_png
    bpy.ops.render.render(write_still=True)

    bpy.context.scene.camera = cam_back
    bpy.context.scene.render.filepath = back_png
    bpy.ops.render.render(write_still=True)

    bpy.context.scene.camera = cam_front
    bpy.ops.object.select_all(action="DESELECT")

    return {
        "blend": blend_path,
        "parade_glb": parade_glb,
        "parade_bytes": os.path.getsize(parade_glb),
        "exported": exported,
        "front_png": front_png,
        "back_png": back_png,
    }


result = main()
