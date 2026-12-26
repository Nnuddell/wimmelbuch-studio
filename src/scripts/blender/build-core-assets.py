import math
import os
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix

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


def apply_box_uv(obj, scale=2.2):
    """Deterministic triplanar/box UV projection so every glTF PBR map tiles cleanly."""
    if obj.type != "MESH" or not obj.data:
        return
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        nx, ny, nz = abs(f.normal.x), abs(f.normal.y), abs(f.normal.z)
        for loop in f.loops:
            co = loop.vert.co
            if nz >= nx and nz >= ny:
                u, v = co.x * scale, co.y * scale
            elif nx >= ny:
                u, v = co.y * scale, co.z * scale
            else:
                u, v = co.x * scale, co.z * scale
            loop[uv_layer].uv = (u, v)
    bm.to_mesh(mesh)
    bm.free()


# ---------------------------------------------------------------------------
# Fast Numpy Tileable Noise & PBR Texture Suite (BaseColor + Normal + Roughness)
# ---------------------------------------------------------------------------
def _np_to_image(name, rgba, colorspace="sRGB"):
    h, w, _ = rgba.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=True, float_buffer=False)
    img.colorspace_settings.name = colorspace
    img.pixels.foreach_set(np.clip(rgba, 0.0, 1.0).astype(np.float32).ravel())
    img.update()
    img.pack()
    return img


def _tileable_noise(size, freqs, seed=42):
    rng = np.random.default_rng(seed)
    yy, xx = np.meshgrid(np.linspace(0, 1, size, endpoint=False), np.linspace(0, 1, size, endpoint=False), indexing="ij")
    out = np.zeros((size, size), dtype=np.float32)
    amp_sum = 0.0
    for f, amp in freqs:
        grid = rng.random((f, f)).astype(np.float32)
        gy = yy * f
        gx = xx * f
        y0 = np.floor(gy).astype(np.int32) % f
        x0 = np.floor(gx).astype(np.int32) % f
        y1 = (y0 + 1) % f
        x1 = (x0 + 1) % f
        fy = gy - np.floor(gy)
        fx = gx - np.floor(gx)
        # Smoothstep
        sy = fy * fy * (3 - 2 * fy)
        sx = fx * fx * (3 - 2 * fx)
        v00 = grid[y0, x0]
        v10 = grid[y0, x1]
        v01 = grid[y1, x0]
        v11 = grid[y1, x1]
        top = v00 * (1 - sx) + v10 * sx
        bot = v01 * (1 - sx) + v11 * sx
        out += (top * (1 - sy) + bot * sy) * amp
        amp_sum += amp
    return out / max(amp_sum, 1e-6)


def _height_to_normal_rgba(height, strength=3.0):
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * strength
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * strength
    nx = -dx
    ny = -dy
    nz = np.ones_like(height)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgba = np.ones((height.shape[0], height.shape[1], 4), dtype=np.float32)
    rgba[:, :, 0] = nx * inv * 0.5 + 0.5
    rgba[:, :, 1] = ny * inv * 0.5 + 0.5
    rgba[:, :, 2] = nz * inv * 0.5 + 0.5
    return rgba


def _rgb_to_rgba(rgb):
    rgba = np.ones((rgb.shape[0], rgb.shape[1], 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(rgb, 0.0, 1.0)
    return rgba


def _gray_to_rgba(g):
    rgba = np.ones((g.shape[0], g.shape[1], 4), dtype=np.float32)
    c = np.clip(g, 0.0, 1.0)
    rgba[:, :, 0] = c
    rgba[:, :, 1] = c
    rgba[:, :, 2] = c
    return rgba


def build_pbr_library():
    lib = {}
    S = 256
    yy, xx = np.meshgrid(np.linspace(0, 1, S, endpoint=False), np.linspace(0, 1, S, endpoint=False), indexing="ij")

    # 1) Burgundy Terrycloth (plush bathrobe loops!)
    n_lo = _tileable_noise(S, [(4, 0.5), (10, 0.35), (24, 0.15)], seed=11)
    n_hi = _tileable_noise(S, [(48, 0.6), (96, 0.4)], seed=12)
    loops = 0.5 + 0.5 * np.sin(xx * 2 * math.pi * 34 + n_lo * 2.5) * np.sin(yy * 2 * math.pi * 34 + n_hi * 2.2)
    h_terry = 0.45 * n_hi + 0.35 * loops + 0.20 * n_lo
    base_terry = np.stack([
        0.47 + (h_terry - 0.5) * 0.16,
        0.095 + (h_terry - 0.5) * 0.045,
        0.165 + (h_terry - 0.5) * 0.06,
    ], axis=-1)
    lib["terry"] = (
        _np_to_image("PBR_terry_col", _rgb_to_rgba(base_terry), "sRGB"),
        _np_to_image("PBR_terry_nrm", _height_to_normal_rgba(h_terry, 4.2), "Non-Color"),
        _np_to_image("PBR_terry_rgh", _gray_to_rgba(0.86 + (1.0 - h_terry) * 0.12), "Non-Color"),
    )

    # 1b) Darker Burgundy Trim Terrycloth
    base_terry_d = base_terry * 0.72
    lib["terry_dark"] = (
        _np_to_image("PBR_terry_d_col", _rgb_to_rgba(base_terry_d), "sRGB"),
        lib["terry"][1],
        lib["terry"][2],
    )

    # 2) Vertical Ribbed Black Turtleneck Knit
    rib = 0.5 + 0.5 * np.sin(xx * 2 * math.pi * 30)
    knit_v = 0.5 + 0.5 * np.sin(yy * 2 * math.pi * 60 + rib * 0.8)
    h_knit = 0.65 * rib + 0.25 * knit_v + 0.10 * n_hi
    base_knit = np.stack([
        0.11 + (h_knit - 0.5) * 0.05,
        0.115 + (h_knit - 0.5) * 0.05,
        0.13 + (h_knit - 0.5) * 0.05,
    ], axis=-1)
    lib["knit"] = (
        _np_to_image("PBR_knit_col", _rgb_to_rgba(base_knit), "sRGB"),
        _np_to_image("PBR_knit_nrm", _height_to_normal_rgba(h_knit, 3.8), "Non-Color"),
        _np_to_image("PBR_knit_rgh", _gray_to_rgba(0.80 + (1.0 - h_knit) * 0.15), "Non-Color"),
    )

    # 3) Heathered Charcoal Fleece (sweatpants & slippers)
    n_fl = _tileable_noise(S, [(8, 0.3), (28, 0.35), (72, 0.35)], seed=21)
    base_fl = np.stack([
        0.26 + (n_fl - 0.5) * 0.08,
        0.27 + (n_fl - 0.5) * 0.08,
        0.30 + (n_fl - 0.5) * 0.08,
    ], axis=-1)
    lib["fleece"] = (
        _np_to_image("PBR_fleece_col", _rgb_to_rgba(base_fl), "sRGB"),
        _np_to_image("PBR_fleece_nrm", _height_to_normal_rgba(n_fl, 2.2), "Non-Color"),
        _np_to_image("PBR_fleece_rgh", _gray_to_rgba(0.84 + (n_fl - 0.5) * 0.12), "Non-Color"),
    )

    # 4) Weathered Golden-Yellow Thermos Paint (subtle scratches & chips!)
    rng = np.random.default_rng(33)
    n_th = _tileable_noise(S, [(6, 0.45), (16, 0.35), (42, 0.20)], seed=31)
    scratch = np.zeros((S, S), dtype=np.float32)
    for _ in range(42):
        x0, y0 = rng.integers(0, S, 2)
        ang = rng.uniform(0, math.pi)
        length = rng.integers(14, 52)
        for t in range(length):
            sx = int(x0 + math.cos(ang) * t) % S
            sy = int(y0 + math.sin(ang) * t) % S
            scratch[sy, sx] = 1.0
    h_th = n_th * 0.5 - scratch * 0.65
    wear = np.clip(scratch * 0.6 + np.maximum(0.0, n_th - 0.72) * 1.4, 0.0, 1.0)
    base_th = np.stack([
        0.92 * (1 - wear) + 0.62 * wear + (n_th - 0.5) * 0.06,
        0.72 * (1 - wear) + 0.56 * wear + (n_th - 0.5) * 0.05,
        0.13 * (1 - wear) + 0.38 * wear + (n_th - 0.5) * 0.03,
    ], axis=-1)
    lib["thermos_yellow"] = (
        _np_to_image("PBR_thermos_col", _rgb_to_rgba(base_th), "sRGB"),
        _np_to_image("PBR_thermos_nrm", _height_to_normal_rgba(h_th, 2.8), "Non-Color"),
        _np_to_image("PBR_thermos_rgh", _gray_to_rgba(0.28 + wear * 0.30 + (n_th - 0.5) * 0.12), "Non-Color"),
    )

    # 5) Brushed Stainless Steel (horizontal lathe streaks!)
    n_st = _tileable_noise(S, [(4, 0.25), (32, 0.45), (96, 0.30)], seed=41)
    streak = np.repeat(n_st.mean(axis=1, keepdims=True), S, axis=1) * 0.65 + n_st * 0.35
    h_st = streak
    base_st = np.stack([
        0.84 + (streak - 0.5) * 0.10,
        0.86 + (streak - 0.5) * 0.10,
        0.89 + (streak - 0.5) * 0.10,
    ], axis=-1)
    lib["brushed_steel"] = (
        _np_to_image("PBR_steel_col", _rgb_to_rgba(base_st), "sRGB"),
        _np_to_image("PBR_steel_nrm", _height_to_normal_rgba(h_st, 2.0), "Non-Color"),
        _np_to_image("PBR_steel_rgh", _gray_to_rgba(0.20 + (1.0 - streak) * 0.18), "Non-Color"),
    )

    # 6) Hammered Antique Gold (Lootbox trim & padlock!)
    n_g1 = _tileable_noise(S, [(8, 0.45), (18, 0.35), (36, 0.20)], seed=51)
    dimple = np.abs(n_g1 - 0.5) * 2.0
    h_gold = dimple * 0.75 + n_hi * 0.25
    base_gold = np.stack([
        0.92 + (h_gold - 0.5) * 0.12,
        0.70 + (h_gold - 0.5) * 0.14,
        0.22 + (h_gold - 0.5) * 0.10,
    ], axis=-1)
    lib["hammered_gold"] = (
        _np_to_image("PBR_gold_col", _rgb_to_rgba(base_gold), "sRGB"),
        _np_to_image("PBR_gold_nrm", _height_to_normal_rgba(h_gold, 3.2), "Non-Color"),
        _np_to_image("PBR_gold_rgh", _gray_to_rgba(0.22 + (1.0 - h_gold) * 0.20), "Non-Color"),
    )

    # 7) Carved Royal Purple Metal/Wood Panels (Lootbox body!)
    grain = 0.5 + 0.5 * np.sin(xx * 2 * math.pi * 6 + n_lo * 5.0)
    h_pu = grain * 0.4 + n_lo * 0.4 + n_hi * 0.2
    base_pu = np.stack([
        0.34 + (h_pu - 0.5) * 0.10,
        0.16 + (h_pu - 0.5) * 0.06,
        0.52 + (h_pu - 0.5) * 0.14,
    ], axis=-1)
    lib["carved_purple"] = (
        _np_to_image("PBR_purple_col", _rgb_to_rgba(base_pu), "sRGB"),
        _np_to_image("PBR_purple_nrm", _height_to_normal_rgba(h_pu, 2.8), "Non-Color"),
        _np_to_image("PBR_purple_rgh", _gray_to_rgba(0.36 + (1.0 - h_pu) * 0.18), "Non-Color"),
    )

    # 8) Fine Tabletop Resin Primer Gray (T-Pose Dummy!)
    n_res = _tileable_noise(S, [(10, 0.25), (36, 0.35), (84, 0.40)], seed=61)
    base_res = np.stack([
        0.64 + (n_res - 0.5) * 0.06,
        0.66 + (n_res - 0.5) * 0.06,
        0.69 + (n_res - 0.5) * 0.06,
    ], axis=-1)
    lib["resin"] = (
        _np_to_image("PBR_resin_col", _rgb_to_rgba(base_res), "sRGB"),
        _np_to_image("PBR_resin_nrm", _height_to_normal_rgba(n_res, 1.8), "Non-Color"),
        _np_to_image("PBR_resin_rgh", _gray_to_rgba(0.70 + (n_res - 0.5) * 0.14), "Non-Color"),
    )

    # 9) Anti-Slip Diamond Tread (Sims Pool Ladder steps!)
    d1 = np.abs(np.sin((xx + yy) * 2 * math.pi * 14))
    d2 = np.abs(np.sin((xx - yy) * 2 * math.pi * 14))
    tread = np.maximum(np.clip(d1 - 0.72, 0, 1), np.clip(d2 - 0.72, 0, 1)) * 3.5
    base_tr = np.stack([
        0.74 + tread * 0.08,
        0.83 + tread * 0.07,
        0.91 + tread * 0.06,
    ], axis=-1)
    lib["diamond_tread"] = (
        _np_to_image("PBR_tread_col", _rgb_to_rgba(base_tr), "sRGB"),
        _np_to_image("PBR_tread_nrm", _height_to_normal_rgba(tread, 4.5), "Non-Color"),
        _np_to_image("PBR_tread_rgh", _gray_to_rgba(0.42 - tread * 0.12), "Non-Color"),
    )

    # 10) Glossy Painted Cyan Drone Shell with Subtle Micro-Grain
    n_dr = _tileable_noise(S, [(6, 0.4), (24, 0.35), (64, 0.25)], seed=71)
    base_dr = np.stack([
        0.24 + (n_dr - 0.5) * 0.04,
        0.67 + (n_dr - 0.5) * 0.06,
        0.83 + (n_dr - 0.5) * 0.06,
    ], axis=-1)
    lib["drone_cyan"] = (
        _np_to_image("PBR_drone_col", _rgb_to_rgba(base_dr), "sRGB"),
        _np_to_image("PBR_drone_nrm", _height_to_normal_rgba(n_dr, 0.9), "Non-Color"),
        _np_to_image("PBR_drone_rgh", _gray_to_rgba(0.18 + (n_dr - 0.5) * 0.08), "Non-Color"),
    )

    # 11) Stage Dark Slate Stone
    n_sl = _tileable_noise(S, [(5, 0.4), (14, 0.35), (36, 0.25)], seed=81)
    base_sl = np.stack([
        0.16 + (n_sl - 0.5) * 0.05,
        0.185 + (n_sl - 0.5) * 0.05,
        0.24 + (n_sl - 0.5) * 0.06,
    ], axis=-1)
    lib["slate"] = (
        _np_to_image("PBR_slate_col", _rgb_to_rgba(base_sl), "sRGB"),
        _np_to_image("PBR_slate_nrm", _height_to_normal_rgba(n_sl, 2.0), "Non-Color"),
        _np_to_image("PBR_slate_rgh", _gray_to_rgba(0.55 + (n_sl - 0.5) * 0.16), "Non-Color"),
    )

    return lib


# ---------------------------------------------------------------------------
# Pure-Python Decal Rasterizer (Navi-Bot Face, Warning Triangle, Price Tag, Skin Stubble)
# ---------------------------------------------------------------------------
def make_rgba_image(name, w, h, fill=(0, 0, 0, 0)):
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    buf = np.zeros((h, w, 4), dtype=np.float32)
    buf[:, :] = fill
    return img, buf


def finalize_image(img, buf):
    img.pixels.foreach_set(np.clip(buf, 0.0, 1.0).ravel())
    img.update()
    img.pack()
    return img


def blend_px(buf, w, h, x, y, r, g, b, a):
    if x < 0 or y < 0 or x >= w or y >= h or a <= 0.0:
        return
    oa = buf[y, x, 3]
    inv = 1.0 - a
    na = a + oa * inv
    if na <= 1e-6:
        return
    buf[y, x, 0] = (r * a + buf[y, x, 0] * oa * inv) / na
    buf[y, x, 1] = (g * a + buf[y, x, 1] * oa * inv) / na
    buf[y, x, 2] = (b * a + buf[y, x, 2] * oa * inv) / na
    buf[y, x, 3] = na


def draw_circle(buf, w, h, cx, cy, rad, col, feather=1.5):
    x0, x1 = max(0, int(cx - rad - feather - 1)), min(w - 1, int(cx + rad + feather + 1))
    y0, y1 = max(0, int(cy - rad - feather - 1)), min(h - 1, int(cy + rad + feather + 1))
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            d = math.hypot(x - cx, y - cy)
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
            d = math.hypot((dx * ca + dy * sa) / rx, (-dx * sa + dy * ca) / ry)
            if d <= 1.04:
                a = 1.0 if d <= 0.95 else max(0.0, (1.04 - d) / 0.09)
                blend_px(buf, w, h, x, y, col[0], col[1], col[2], col[3] * a)


def draw_segment(buf, w, h, x0, y0, x1, y1, thickness, col):
    minx, maxx = max(0, int(min(x0, x1) - thickness - 2)), min(w - 1, int(max(x0, x1) + thickness + 2))
    miny, maxy = max(0, int(min(y0, y1) - thickness - 2)), min(h - 1, int(max(y0, y1) + thickness + 2))
    vx, vy = x1 - x0, y1 - y0
    l2 = vx * vx + vy * vy
    if l2 < 1e-6:
        draw_circle(buf, w, h, x0, y0, thickness, col)
        return
    for y in range(miny, maxy + 1):
        for x in range(minx, maxx + 1):
            t = max(0.0, min(1.0, ((x - x0) * vx + (y - y0) * vy) / l2))
            d = math.hypot(x - (x0 + t * vx), y - (y0 + t * vy))
            if d <= thickness + 1.5:
                a = 1.0 if d <= thickness else max(0.0, 1.0 - (d - thickness) / 1.5)
                blend_px(buf, w, h, x, y, col[0], col[1], col[2], col[3] * a)


def point_in_tri(px, py, ax, ay, bx, by, cx, cy):
    def sign(x1, y1, x2, y2, x3, y3):
        return (x1 - x3) * (y2 - y3) - (x2 - x3) * (y1 - y3)
    d1, d2, d3 = sign(px, py, ax, ay, bx, by), sign(px, py, bx, by, cx, cy), sign(px, py, cx, cy, ax, ay)
    return not (((d1 < 0) or (d2 < 0) or (d3 < 0)) and ((d1 > 0) or (d2 > 0) or (d3 > 0)))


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
    "€": ["01110", "10001", "11110", "10000", "11110", "10001", "01110"],
    "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
}


def draw_text(buf, w, h, text, cx, cy, scale, col):
    gw, gh, gap = 5, 7, 2
    total_w = len(text) * (gw + gap) * scale - gap * scale
    start_x, start_y = int(cx - total_w / 2), int(cy - (gh * scale) / 2)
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
    img, buf = make_rgba_image("TEX_navibot_face", w, h, fill=(0.018, 0.036, 0.070, 1.0))
    yy, xx = np.meshgrid(np.arange(h), np.arange(w), indexing="ij")
    r = np.hypot((xx - w * 0.5) / (w * 0.52), (yy - h * 0.5) / (h * 0.52))
    g = np.clip((1.0 - r) ** 2 * 0.16, 0, 1)
    buf[:, :, 0] += g * 0.08
    buf[:, :, 1] += g * 0.58
    buf[:, :, 2] += g * 0.90
    # Subtle horizontal scanline feel
    scan = 0.92 + 0.08 * np.sin(yy * 0.65)
    buf[:, :, :3] *= scan[:, :, None]

    glow = (0.12, 0.88, 1.0, 0.36)
    cyan = (0.58, 0.98, 1.0, 1.0)
    # Left smirking eye + arched eyebrow
    draw_ellipse(buf, w, h, 162, 224, 56, 48, glow, angle=0.06)
    draw_ellipse(buf, w, h, 162, 224, 36, 30, cyan, angle=0.06)
    draw_ellipse(buf, w, h, 162, 250, 48, 22, (0.018, 0.036, 0.070, 1.0), angle=-0.12)
    draw_segment(buf, w, h, 120, 268, 206, 282, 10, glow)
    draw_segment(buf, w, h, 120, 268, 206, 282, 5.5, cyan)
    # Right cheeky wink arc
    draw_segment(buf, w, h, 304, 220, 348, 254, 14, glow)
    draw_segment(buf, w, h, 348, 254, 392, 220, 14, glow)
    draw_segment(buf, w, h, 304, 220, 348, 254, 8.5, cyan)
    draw_segment(buf, w, h, 348, 254, 392, 220, 8.5, cyan)
    # Big glowing grin
    for x in range(178, 335):
        t = (x - 256) / 78.0
        if abs(t) <= 1.0:
            top_y = 148 - (1.0 - t * t) * 7
            bot_y = 148 - (1.0 - t * t) * 60
            for y in range(int(bot_y) - 6, int(top_y) + 6):
                if bot_y <= y <= top_y:
                    blend_px(buf, w, h, x, y, cyan[0], cyan[1], cyan[2], 1.0)
                else:
                    blend_px(buf, w, h, x, y, glow[0], glow[1], glow[2], 0.34)
    draw_text(buf, w, h, "404", 256, 48, 5, (0.40, 0.94, 1.0, 0.92))
    return finalize_image(img, buf)


def build_thermos_warning_image():
    w, h = 256, 256
    img, buf = make_rgba_image("TEX_thermos_warn", w, h, fill=(0.0, 0.0, 0.0, 0.0))
    ax, ay, bx, by, cx, cy = 128, 226, 228, 42, 28, 42
    for y in range(h):
        for x in range(w):
            d_edge = min(dist_to_seg(x, y, ax, ay, bx, by), dist_to_seg(x, y, bx, by, cx, cy), dist_to_seg(x, y, cx, cy, ax, ay))
            inside = point_in_tri(x, y, ax, ay, bx, by, cx, cy)
            if inside or d_edge < 18:
                a = 1.0 if (inside or d_edge < 16.5) else max(0.0, (18.0 - d_edge) / 1.5)
                blend_px(buf, w, h, x, y, 0.98, 0.98, 0.96, a)
    red = (0.86, 0.08, 0.08, 1.0)
    draw_segment(buf, w, h, ax, ay - 6, bx - 8, by + 6, 10, red)
    draw_segment(buf, w, h, bx - 8, by + 6, cx + 8, cy + 6, 10, red)
    draw_segment(buf, w, h, cx + 8, cy + 6, ax, ay - 6, 10, red)
    blk = (0.05, 0.05, 0.06, 1.0)
    draw_segment(buf, w, h, 128, 168, 128, 108, 12, blk)
    draw_circle(buf, w, h, 128, 76, 13, blk)
    return finalize_image(img, buf)


def build_lootbox_tag_image():
    w, h = 256, 384
    img, buf = make_rgba_image("TEX_lootbox_tag", w, h, fill=(0.91, 0.84, 0.68, 1.0))
    n = _tileable_noise(256, [(6, 0.5), (24, 0.5)], seed=91)
    buf[:, :, :3] -= (0.5 - np.pad(n, ((0, 128), (0, 0)), mode="reflect"))[:, :, None] * 0.08
    for y in range(h):
        for x in range(w):
            if x < 10 or x > w - 11 or y < 10 or y > h - 11:
                blend_px(buf, w, h, x, y, 0.62, 0.52, 0.36, 0.65)
    draw_circle(buf, w, h, 128, 330, 23, (0.45, 0.34, 0.20, 1.0))
    draw_circle(buf, w, h, 128, 330, 13, (0.10, 0.08, 0.12, 1.0))
    draw_text(buf, w, h, "99,99", 128, 200, 6, (0.14, 0.10, 0.08, 1.0))
    draw_text(buf, w, h, "€", 128, 118, 9, (0.76, 0.10, 0.10, 1.0))
    return finalize_image(img, buf)


def build_niemand_stubble_image():
    """Seamless warm skin + subtle 3-day stubble beard texture mapped onto sculpted head!"""
    w, h = 256, 256
    img, buf = make_rgba_image("TEX_niemand_skin", w, h, fill=(0.86, 0.66, 0.52, 1.0))
    n = _tileable_noise(w, [(16, 0.3), (48, 0.4), (96, 0.3)], seed=77)
    buf[:, :, 0] += (n - 0.5) * 0.04
    buf[:, :, 1] += (n - 0.5) * 0.03
    buf[:, :, 2] += (n - 0.5) * 0.025
    # Cheek & nose warm blush at center UV (front faces -Y -> mapped near u=0.5)
    draw_ellipse(buf, w, h, 128, 134, 52, 30, (0.82, 0.50, 0.40, 0.18))
    # Subtle stippled stubble around jaw/chin/upper lip (v in [0.16, 0.42])
    rng = np.random.default_rng(78)
    stipple = rng.random((h, w)).astype(np.float32)
    yy, xx = np.meshgrid(np.arange(h), np.arange(w), indexing="ij")
    jaw_mask = np.clip(1.0 - np.hypot((xx - 128) / 62.0, (yy - 82) / 38.0), 0.0, 1.0)
    lip_mask = np.clip(1.0 - np.hypot((xx - 128) / 26.0, (yy - 110) / 8.0), 0.0, 1.0)
    stubble = np.maximum(jaw_mask, lip_mask * 0.7) * (0.35 + 0.65 * (stipple > 0.45)) * 0.28
    buf[:, :, 0] = buf[:, :, 0] * (1 - stubble) + 0.18 * stubble
    buf[:, :, 1] = buf[:, :, 1] * (1 - stubble) + 0.13 * stubble
    buf[:, :, 2] = buf[:, :, 2] * (1 - stubble) + 0.11 * stubble
    return finalize_image(img, buf)


# ---------------------------------------------------------------------------
# Material Factory (Blender 4/5 safe, full PBR maps -> glTF 2.0 native!)
# ---------------------------------------------------------------------------
def make_mat(name, color=(0.8, 0.8, 0.8), roughness=0.55, metallic=0.0, emission=None, emission_strength=0.0, coat=0.0, alpha=1.0, pbr_set=None, normal_strength=0.75, image=None, alpha_clip_img=False, emission_image=False):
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
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
    if emission is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (emission[0], emission[1], emission[2], 1.0)
    if emission_strength > 0.0 and "Emission Strength" in bsdf.inputs:
        bsdf.inputs["Emission Strength"].default_value = emission_strength

    if pbr_set is not None:
        col_img, nrm_img, rgh_img = pbr_set
        tc = nt.nodes.new("ShaderNodeTexImage")
        tc.image = col_img
        nt.links.new(tc.outputs["Color"], bsdf.inputs["Base Color"])
        tr = nt.nodes.new("ShaderNodeTexImage")
        tr.image = rgh_img
        nt.links.new(tr.outputs["Color"], bsdf.inputs["Roughness"])
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = nrm_img
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    elif image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        tex.extension = "CLIP"
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha_clip_img:
            nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
            if hasattr(mat, "blend_method"):
                mat.blend_method = "BLEND"
        if emission_image and "Emission Color" in bsdf.inputs:
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength if emission_strength > 0 else 1.5
    return mat


def assign_mat(obj, mat, uv_scale=2.4):
    if obj.data.materials:
        obj.data.materials[0] = mat
    else:
        obj.data.materials.append(mat)
    if uv_scale is not None:
        apply_box_uv(obj, scale=uv_scale)


# ---------------------------------------------------------------------------
# Geometry Helpers (with organic folds, tapered hair strands & extruded glyphs!)
# ---------------------------------------------------------------------------
def create_folded_lathe(name, profile, segments, mat, col, parent=None, fold_fn=None, scale_xy=(1.0, 1.0), uv_scale=2.4):
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r <= 1e-5:
            rings.append([bm.verts.new((0.0, 0.0, z))])
        else:
            ring = []
            for i in range(segments):
                ang = (2.0 * math.pi * i) / segments
                mod = fold_fn(ang, z) if fold_fn else 1.0
                rr = r * mod
                ring.append(bm.verts.new((rr * math.cos(ang) * scale_xy[0], rr * math.sin(ang) * scale_xy[1], z)))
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
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    link_to_col(obj, col)
    assign_mat(obj, mat, uv_scale=uv_scale)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_uv_sphere(name, radius, loc, scale, mat, col, parent=None, segs=28, rings=18, uv_scale=2.4):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    link_to_col(obj, col)
    assign_mat(obj, mat, uv_scale=uv_scale)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_box(name, size, loc, rot, mat, col, parent=None, bevel=0.018, uv_scale=2.4):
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
    assign_mat(obj, mat, uv_scale=uv_scale)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_cyl(name, r1, r2, depth, loc, rot, mat, col, parent=None, verts=24, bevel=0.0, uv_scale=2.4):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 3
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(40)
        bpy.ops.object.modifier_apply(modifier=mod.name)
    link_to_col(obj, col)
    assign_mat(obj, mat, uv_scale=uv_scale)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_torus(name, major_r, minor_r, loc, rot, mat, col, parent=None, major_seg=32, minor_seg=12, scale=(1, 1, 1), uv_scale=2.4):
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
    assign_mat(obj, mat, uv_scale=uv_scale)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_tapered_tube(name, points, base_radius, radii, mat, col, parent=None, bevel_res=6, scale_flat=None, uv_scale=3.0):
    cdata = bpy.data.curves.new(name + "_tc", type="CURVE")
    cdata.dimensions = "3D"
    cdata.resolution_u = 18
    cdata.bevel_depth = base_radius
    cdata.bevel_resolution = bevel_res
    cdata.use_fill_caps = True
    spline = cdata.splines.new("NURBS")
    spline.points.add(len(points) - 1)
    for i, pt in enumerate(points):
        spline.points[i].co = (pt[0], pt[1], pt[2], 1.0)
        spline.points[i].radius = radii[i] if radii else 1.0
    spline.use_endpoint_u = True
    cobj = bpy.data.objects.new(name + "_tmp", cdata)
    link_to_col(cobj, col)
    bpy.ops.object.select_all(action="DESELECT")
    cobj.select_set(True)
    bpy.context.view_layer.objects.active = cobj
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.active_object
    obj.name = name
    if scale_flat is not None:
        obj.scale = scale_flat
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    assign_mat(obj, mat, uv_scale=uv_scale)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_decal_plane(name, w, h, loc, rot, mat, col, parent=None):
    mesh = bpy.data.meshes.new(name)
    hw, hh = w * 0.5, h * 0.5
    mesh.from_pydata([(-hw, 0.0, -hh), (hw, 0.0, -hh), (hw, 0.0, hh), (-hw, 0.0, hh)], [], [(0, 1, 2, 3)])
    uv_layer = mesh.uv_layers.new(name="UVMap")
    for i, uv in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
        uv_layer.data[i].uv = uv
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    link_to_col(obj, col)
    assign_mat(obj, mat, uv_scale=None)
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
        cols_v.append((bm.verts.new((radius * math.cos(ang), radius * math.sin(ang), z0)), bm.verts.new((radius * math.cos(ang), radius * math.sin(ang), z1)), u))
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
    assign_mat(obj, mat, uv_scale=None)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_sculpted_hand(name, wrist_pos, palm_rot, curl, mat_skin, col, parent, finger_scale=1.0):
    hand = bpy.data.objects.new(name, None)
    hand.location = wrist_pos
    hand.rotation_euler = palm_rot
    link_to_col(hand, col)
    parent_keep_local(hand, parent)
    add_box(f"{name}_palm", (0.068 * finger_scale, 0.036 * finger_scale, 0.072 * finger_scale), (0, 0, -0.025), (0, 0, 0), mat_skin, col, hand, bevel=0.014)
    # 4 articulated stylized fingers
    for idx, fx in enumerate((-0.026, -0.009, 0.009, 0.026)):
        flen = (0.056 if idx in (1, 2) else 0.046) * finger_scale
        ang = curl * (0.85 + idx * 0.08)
        add_tapered_tube(
            f"{name}_f{idx}",
            [(fx * finger_scale, 0.0, -0.052 * finger_scale),
             (fx * finger_scale, -math.sin(ang) * flen * 0.55, -0.052 * finger_scale - math.cos(ang) * flen * 0.55),
             (fx * finger_scale, -math.sin(ang * 1.45) * flen, -0.052 * finger_scale - math.cos(ang * 1.45) * flen)],
            0.0095 * finger_scale, [1.05, 0.92, 0.72], mat_skin, col, hand, bevel_res=5
        )
    # Opposable thumb
    add_tapered_tube(
        f"{name}_thumb",
        [(0.035 * finger_scale, -0.005, -0.020), (0.052 * finger_scale, -0.022, -0.042), (0.046 * finger_scale, -0.038, -0.062)],
        0.0115 * finger_scale, [1.1, 0.95, 0.76], mat_skin, col, hand, bevel_res=5
    )
    return hand


def add_sculpted_niemand_head(mat_skin, mat_hair, col, root):
    """Organic Pixar sculpted head with brow ridge, cheekbones, masculine jaw, chin, nose, lips & ears."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=24, radius=0.135)
    uv_layer = bm.loops.layers.uv.verify()

    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        # Base stylized oval
        x *= 0.89
        y *= 0.96
        z *= 1.15
        # Sculpted front face (-Y side)
        front = max(0.0, -y / 0.13)
        # Stronger masculine jaw & square-soft chin
        if z < -0.02:
            t = min(1.0, (-z - 0.02) / 0.13)
            x *= 1.0 - 0.12 * t
            y += 0.012 * t * (1.0 - front)
            if y < 0:
                y -= 0.014 * front * math.exp(-((x / 0.052) ** 2)) * (1.0 - abs(t - 0.65))
        # Subtle cheekbones
        cheek = math.exp(-(((abs(x) - 0.065) / 0.032) ** 2)) * math.exp(-(((z + 0.015) / 0.035) ** 2))
        y -= 0.014 * front * cheek
        # Brow ridge
        brow = math.exp(-(((z - 0.048) / 0.018) ** 2)) * math.exp(-((x / 0.088) ** 2))
        y -= 0.016 * front * brow
        # Gentle eye sockets right behind glasses
        sock = math.exp(-(((abs(x) - 0.044) / 0.026) ** 2)) * math.exp(-(((z - 0.018) / 0.022) ** 2))
        y += 0.010 * front * sock
        # Subtle lip mound
        lip = math.exp(-((x / 0.038) ** 2)) * math.exp(-(((z + 0.072) / 0.014) ** 2))
        y -= 0.012 * front * lip
        v.co = Vector((x, y - 0.010, z + 1.650))

    # Spherical front-centered UV so stubble texture lines up perfectly on chin & cheeks
    for f in bm.faces:
        for loop in f.loops:
            co = loop.vert.co
            dx, dy, dz = co.x, co.y + 0.010, co.z - 1.650
            lon = math.atan2(dx, -dy)  # 0 at straight front (-Y)
            u = 0.5 + lon / (math.pi * 2.0)
            v_uv = 0.5 + dz / 0.31
            loop[uv_layer].uv = (u, v_uv)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("HN_head_sculpt")
    bm.to_mesh(mesh)
    bm.free()
    head = bpy.data.objects.new("HN_head_sculpt", mesh)
    link_to_col(head, col)
    assign_mat(head, mat_skin, uv_scale=None)
    set_smooth(head)
    parent_keep_local(head, root)

    # Sculpted nose bridge + tip + nostrils
    add_tapered_tube("HN_nose_bridge", [(0, -0.125, 1.678), (0, -0.146, 1.646), (0, -0.144, 1.628)], 0.017, [0.75, 1.05, 1.20], mat_skin, col, root, bevel_res=6, uv_scale=None)
    for sx in (-0.013, 0.013):
        add_uv_sphere(f"HN_nostril_{sx:.2f}", 0.012, (sx, -0.138, 1.625), (1.0, 0.9, 0.72), mat_skin, col, root, segs=12, rings=10, uv_scale=None)

    # Subtle 3D deadpan mouth crease + sculpted lower lip sitting cleanly ON the chin surface!
    mat_lip = make_mat("MAT_niemand_lip", (0.50, 0.24, 0.19), roughness=0.48)
    add_tapered_tube("HN_mouth_line", [(-0.036, -0.132, 1.584), (0.0, -0.148, 1.586), (0.036, -0.131, 1.589)], 0.0046, [0.65, 1.0, 0.72], mat_lip, col, root, bevel_res=4, uv_scale=None)
    add_tapered_tube("HN_lower_lip", [(-0.024, -0.131, 1.576), (0.0, -0.145, 1.574), (0.024, -0.130, 1.578)], 0.0060, [0.5, 1.0, 0.5], mat_lip, col, root, bevel_res=4, uv_scale=None)

    # 3D expressive eyebrows peeking above the sunglasses!
    for side, pts in (
        ("R", [(-0.088, -0.118, 1.706), (-0.052, -0.138, 1.714), (-0.020, -0.138, 1.706)]),
        ("L", [(0.020, -0.138, 1.708), (0.056, -0.138, 1.720), (0.088, -0.118, 1.710)]),
    ):
        add_tapered_tube(f"HN_brow_{side}", pts, 0.0085, [0.65, 1.15, 0.75], mat_hair, col, root, bevel_res=5, uv_scale=None)

    # Detailed ears with inner depression rim
    for side, sx in (("L", 0.118), ("R", -0.118)):
        add_uv_sphere(f"HN_ear_{side}", 0.029, (sx, 0.002, 1.646), (0.48, 0.76, 1.24), mat_skin, col, root, segs=16, rings=12, uv_scale=None)
        add_torus(f"HN_ear_rim_{side}", 0.017, 0.006, (sx * 1.05, 0.006, 1.646), (0, math.pi * 0.5, 0), mat_skin, col, root, major_seg=14, minor_seg=8, scale=(1.0, 0.85, 1.25), uv_scale=None)
    return head


def add_extruded_question_mark(pos, rot, mat_gold, col, parent):
    """True 3D extruded golden '?' symbol for the lootbox padlock!"""
    pts_curve = [(-0.024, 0, 0.030), (-0.024, 0, 0.052), (0.0, 0, 0.060), (0.026, 0, 0.050), (0.026, 0, 0.026), (0.0, 0, 0.012), (0.0, 0, -0.010)]
    q_top = add_tapered_tube("LB_q3d_hook", pts_curve, 0.0115, [0.85, 1.0, 1.05, 1.05, 1.0, 0.95, 0.88], mat_gold, col, parent, bevel_res=5, uv_scale=4.0)
    q_top.location = pos
    q_top.rotation_euler = rot
    q_dot = add_uv_sphere("LB_q3d_dot", 0.013, (pos[0], pos[1], pos[2] - 0.038), (1.0, 0.85, 1.0), mat_gold, col, parent, segs=14, rings=10, uv_scale=4.0)
    return q_top, q_dot


# ---------------------------------------------------------------------------
# ASSET 1: Herr Niemand (Pixar Detail Edition!)
# ---------------------------------------------------------------------------
def build_herr_niemand(col, pbr, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_herr_niemand", None)
    root.location = pos
    link_to_col(root, col)

    mat_robe = make_mat("MAT_niemand_robe", pbr_set=pbr["terry"], normal_strength=0.45)
    mat_robe_dark = make_mat("MAT_niemand_robe_dark", pbr_set=pbr["terry_dark"], normal_strength=0.45)
    mat_turtle = make_mat("MAT_niemand_turtleneck", pbr_set=pbr["knit"], normal_strength=0.60)
    mat_pants = make_mat("MAT_niemand_pants", pbr_set=pbr["fleece"], normal_strength=0.40)
    mat_slipper = make_mat("MAT_niemand_slipper", color=(0.075, 0.078, 0.088), roughness=0.92, pbr_set=pbr["fleece"], normal_strength=0.7)
    mat_sole = make_mat("MAT_niemand_sole", (0.035, 0.038, 0.044), roughness=0.82)
    mat_skin = make_mat("MAT_niemand_skin", image=build_niemand_stubble_image(), roughness=0.52, coat=0.08)
    mat_skin_plain = make_mat("MAT_niemand_skin_plain", (0.72, 0.44, 0.30), roughness=0.54)
    mat_hair = make_mat("MAT_niemand_hair", (0.068, 0.032, 0.015), roughness=0.56, coat=0.25)
    mat_glass_frame = make_mat("MAT_sunglass_frame", (0.025, 0.025, 0.030), roughness=0.18, coat=0.9)
    mat_glass_lens = make_mat("MAT_sunglass_lens", (0.015, 0.020, 0.028), roughness=0.04, metallic=0.45, coat=1.0)
    mat_chrome = make_mat("MAT_niemand_rivet", pbr_set=pbr["brushed_steel"], metallic=0.95, roughness=0.2)
    mat_cup = make_mat("MAT_coffee_cup", (0.94, 0.93, 0.90), roughness=0.46)
    mat_cup_sleeve = make_mat("MAT_coffee_sleeve", (0.42, 0.25, 0.13), roughness=0.92)
    mat_cup_lid = make_mat("MAT_coffee_lid", (0.97, 0.97, 0.96), roughness=0.28, coat=0.35)

    # Plush slippers with thick sculpted sole + fleece upper + feet grounded at z = 0
    for side, sx in (("L", 0.112), ("R", -0.112)):
        add_cyl(f"HN_sole_{side}", 0.072, 0.074, 0.026, (sx, -0.055, 0.013), (0, 0, 0), mat_sole, col, root, 24, bevel=0.006)
        add_uv_sphere(f"HN_slipper_{side}", 0.088, (sx, -0.056, 0.048), (0.84, 1.66, 0.50), mat_slipper, col, root, uv_scale=4.5)
        add_torus(f"HN_slip_collar_{side}", 0.054, 0.014, (sx, 0.015, 0.068), (0.18, 0, 0), mat_slipper, col, root, uv_scale=4.5)
        add_cyl(f"HN_ankle_{side}", 0.042, 0.045, 0.085, (sx, 0.0, 0.105), (0, 0, 0), mat_skin_plain, col, root, 16)
        add_torus(f"HN_jog_cuff_{side}", 0.056, 0.017, (sx, 0.0, 0.155), (0, 0, 0), mat_pants, col, root, uv_scale=5.0)
        add_cyl(f"HN_leg_{side}", 0.074, 0.098, 0.50, (sx, 0.0, 0.42), (0, 0, 0), mat_pants, col, root, 22, uv_scale=3.2)

    # Tiny dangling jogging-pants drawstring peeking out below bathrobe hem!
    for sx in (-0.018, 0.018):
        add_tapered_tube(f"HN_drawstring_{sx:.2f}", [(sx, -0.115, 0.62), (sx * 1.3, -0.125, 0.50), (sx * 1.1, -0.120, 0.42)], 0.0055, [1.0, 0.9, 1.15], mat_cup, col, root, uv_scale=2.0)

    # Draped terrycloth bathrobe with REAL vertical cloth folds!
    def robe_folds(ang, z):
        skirt_w = max(0.0, min(1.0, (0.98 - z) / 0.55))
        waist_w = math.exp(-(((z - 1.00) / 0.10) ** 2))
        folds = 1.0 + skirt_w * (0.045 * math.cos(ang * 7 + 0.4) + 0.028 * math.cos(ang * 13 - 0.8))
        folds += waist_w * 0.032 * math.cos(ang * 11)
        return folds

    robe_profile = [
        (0.0, 0.43), (0.285, 0.43), (0.278, 0.52), (0.260, 0.65), (0.238, 0.80),
        (0.214, 0.92), (0.200, 1.00), (0.218, 1.10), (0.242, 1.24), (0.252, 1.35),
        (0.228, 1.425), (0.165, 1.460), (0.105, 1.472), (0.0, 1.472),
    ]
    create_folded_lathe("HN_robe_body", robe_profile, 40, mat_robe, col, root, fold_fn=robe_folds, scale_xy=(1.06, 0.78), uv_scale=5.0)

    # Soft bottom hem fold trim
    add_torus("HN_hem_trim", 0.278, 0.015, (0, 0, 0.44), (0, 0, 0), mat_robe_dark, col, root, major_seg=40, minor_seg=10, scale=(1.06, 0.78, 1.0), uv_scale=5.0)

    # Clean seamless black ribbed turtleneck V-panel recessed neatly between the burgundy shawl lapels!
    bm_v = bmesh.new()
    v_verts = [
        (-0.015, -0.222, 1.04), (0.015, -0.222, 1.04),
        (0.088, -0.204, 1.460), (-0.088, -0.204, 1.460),
        (-0.015, -0.155, 1.04), (0.015, -0.155, 1.04),
        (0.088, -0.135, 1.460), (-0.088, -0.135, 1.460),
    ]
    bvs = [bm_v.verts.new(p) for p in v_verts]
    for face in ((0, 1, 2, 3), (4, 7, 6, 5), (0, 3, 7, 4), (1, 5, 6, 2), (3, 2, 6, 7), (0, 4, 5, 1)):
        bm_v.faces.new([bvs[i] for i in face])
    bmesh.ops.recalc_face_normals(bm_v, faces=bm_v.faces)
    m_v = bpy.data.meshes.new("HN_turtleneck_v")
    bm_v.to_mesh(m_v)
    bm_v.free()
    obj_v = bpy.data.objects.new("HN_turtleneck_v", m_v)
    link_to_col(obj_v, col)
    assign_mat(obj_v, mat_turtle, uv_scale=5.0)
    set_smooth(obj_v)
    parent_keep_local(obj_v, root)
    add_cyl("HN_turtleneck_collar", 0.078, 0.074, 0.105, (0.0, -0.01, 1.48), (0, 0, 0), mat_turtle, col, root, 26, uv_scale=5.0)
    add_torus("HN_turtleneck_fold", 0.076, 0.016, (0.0, -0.01, 1.515), (0, 0, 0), mat_turtle, col, root, uv_scale=5.0)

    # Vertical bathrobe overlap edge
    add_box("HN_robe_trim_mid", (0.056, 0.048, 0.56), (0.0, -0.198, 0.71), (0, 0, 0), mat_robe_dark, col, root, bevel=0.016, uv_scale=5.0)

    # Tailored shawl collar proudly framing the black turtleneck V-opening!
    for side, sgn in (("R", -1.0), ("L", 1.0)):
        add_tapered_tube(
            f"HN_shawl_{side}",
            [(0.018 * sgn, -0.214, 1.01), (0.068 * sgn, -0.222, 1.18), (0.102 * sgn, -0.205, 1.41), (0.090 * sgn, 0.02, 1.485), (0.0, 0.098, 1.495)],
            0.038, [0.85, 1.10, 1.18, 1.02, 0.90], mat_robe_dark, col, root, scale_flat=(1.0, 0.92, 1.0), uv_scale=5.0
        )

    # Gathered waist belt sash + fluffy knot + FLAT ribbon belt tails!
    add_torus("HN_belt", 0.214, 0.034, (0, 0, 1.00), (0, 0, 0), mat_robe_dark, col, root, major_seg=36, minor_seg=12, scale=(1.07, 0.80, 1.18), uv_scale=3.5)
    add_uv_sphere("HN_belt_knot", 0.046, (0.0, -0.195, 0.995), (1.15, 0.78, 0.96), mat_robe, col, root, uv_scale=3.5)
    add_tapered_tube("HN_belt_tail_R", [(-0.022, -0.198, 0.975), (-0.062, -0.228, 0.82), (-0.078, -0.232, 0.65)], 0.032, [0.9, 1.05, 0.95], mat_robe_dark, col, root, scale_flat=(1.0, 0.36, 1.0), uv_scale=3.5)
    add_tapered_tube("HN_belt_tail_L", [(0.022, -0.198, 0.975), (0.055, -0.225, 0.80), (0.068, -0.228, 0.61)], 0.032, [0.9, 1.05, 0.95], mat_robe_dark, col, root, scale_flat=(1.0, 0.36, 1.0), uv_scale=3.5)

    # Stitched front patch pockets with folded top lip
    for side, sx in (("L", 0.138), ("R", -0.138)):
        rz = 0.25 if sx < 0 else -0.25
        add_box(f"HN_pocket_{side}", (0.118, 0.042, 0.145), (sx, -0.186, 0.78), (0, 0, rz), mat_robe_dark, col, root, bevel=0.015, uv_scale=3.5)
        add_box(f"HN_pocket_lip_{side}", (0.122, 0.048, 0.028), (sx, -0.190, 0.848), (0, 0, rz), mat_robe, col, root, bevel=0.008, uv_scale=3.5)

    # Smooth rounded shoulder caps blending sleeves seamlessly into torso (no sharp cylinder step!)
    add_uv_sphere("HN_shoulder_R", 0.088, (-0.215, -0.005, 1.345), (1.05, 1.05, 0.95), mat_robe, col, root, segs=20, rings=14, uv_scale=5.0)
    add_uv_sphere("HN_shoulder_L", 0.088, (0.215, -0.005, 1.345), (1.05, 1.05, 0.95), mat_robe, col, root, segs=20, rings=14, uv_scale=5.0)

    # Right arm relaxed downward + rolled cuff + sculpted hand!
    add_tapered_tube("HN_arm_R", [(-0.22, -0.005, 1.345), (-0.305, -0.02, 1.14), (-0.285, -0.042, 0.90)], 0.070, [1.02, 1.00, 0.90], mat_robe, col, root, uv_scale=5.0)
    add_torus("HN_cuff_R", 0.068, 0.022, (-0.282, -0.042, 0.895), (0.12, 0.0, 0.0), mat_robe_dark, col, root, uv_scale=5.0)
    add_sculpted_hand("HN_hand_R", (-0.275, -0.048, 0.855), (0.08, 0.0, -0.25), 0.35, mat_skin_plain, col, root, finger_scale=1.0)

    # Left arm bent forward holding the coffee cup with cardboard sleeve & sculpted hand!
    add_tapered_tube("HN_arm_L", [(0.22, -0.005, 1.345), (0.312, -0.04, 1.16), (0.238, -0.215, 1.135)], 0.068, [1.02, 1.00, 0.88], mat_robe, col, root, uv_scale=5.0)
    add_torus("HN_cuff_L", 0.065, 0.022, (0.242, -0.205, 1.136), (1.35, 0.0, -0.45), mat_robe_dark, col, root, uv_scale=3.5)
    add_sculpted_hand("HN_hand_L", (0.212, -0.255, 1.168), (1.45, 0.0, 0.45), 0.95, mat_skin_plain, col, root, finger_scale=0.95)

    # Detailed white to-go coffee cup with corrugated kraft sleeve & sipping-hole lid!
    cup_loc = (0.195, -0.288, 1.188)
    add_cyl("HN_coffee_cup", 0.036, 0.050, 0.145, cup_loc, (0.04, -0.03, 0.0), mat_cup, col, root, 28, bevel=0.003)
    add_cyl("HN_coffee_sleeve", 0.042, 0.048, 0.064, (0.195, -0.288, 1.186), (0.04, -0.03, 0.0), mat_cup_sleeve, col, root, 28, bevel=0.002)
    add_cyl("HN_coffee_lid_rim", 0.054, 0.054, 0.018, (0.197, -0.289, 1.265), (0.04, -0.03, 0.0), mat_cup_lid, col, root, 28, bevel=0.004)
    add_cyl("HN_coffee_lid_top", 0.048, 0.044, 0.018, (0.198, -0.289, 1.279), (0.04, -0.03, 0.0), mat_cup_lid, col, root, 28, bevel=0.004)
    add_box("HN_coffee_sip", (0.016, 0.009, 0.006), (0.198, -0.320, 1.288), (0.04, -0.03, 0), mat_glass_frame, col, root, bevel=0.001)

    # Neck + Sculpted Pixar Head!
    add_cyl("HN_neck", 0.056, 0.060, 0.095, (0.0, -0.005, 1.54), (0, 0, 0), mat_skin_plain, col, root, 22)
    add_sculpted_niemand_head(mat_skin, mat_hair, col, root)

    # Wayfarer Sunglasses with chrome corner rivets & sculpted bridge!
    for side, sx in (("L", 0.050), ("R", -0.050)):
        tilt = 0.04 if sx > 0 else -0.04
        add_box(f"HN_lens_{side}", (0.072, 0.012, 0.048), (sx, -0.145, 1.668), (0.06, tilt, 0), mat_glass_lens, col, root, bevel=0.006)
        add_box(f"HN_frame_{side}", (0.082, 0.012, 0.057), (sx, -0.140, 1.669), (0.06, tilt, 0), mat_glass_frame, col, root, bevel=0.006)
        add_uv_sphere(f"HN_rivet_{side}", 0.0045, (sx + (0.034 if sx > 0 else -0.034), -0.148, 1.686), (1.0, 0.6, 0.8), mat_chrome, col, root, segs=10, rings=8)
    add_box("HN_bridge", (0.028, 0.013, 0.013), (0.0, -0.146, 1.678), (0, 0, 0), mat_glass_frame, col, root, bevel=0.003)
    for side, sx in (("L", 0.090), ("R", -0.090)):
        add_tapered_tube(f"HN_temple_{side}", [(sx, -0.138, 1.680), (sx * 1.28, -0.058, 1.676), (sx * 1.32, 0.024, 1.656)], 0.0065, [1.0, 0.9, 0.7], mat_glass_frame, col, root, bevel_res=4)

    # Tapered Pixar Tousled Hair (18 flowing locks from roots to sharp soft tips!)
    add_uv_sphere("HN_hair_cap", 0.130, (0.0, 0.024, 1.716), (0.93, 0.98, 0.82), mat_hair, col, root, segs=24, rings=16)
    add_uv_sphere("HN_hair_back", 0.120, (0.0, 0.058, 1.646), (0.95, 0.80, 0.94), mat_hair, col, root, segs=22, rings=14)
    locks = [
        # Front swept fringe & dynamic side part
        [(-0.088, -0.055, 1.768), (-0.118, -0.108, 1.735), (-0.100, -0.135, 1.705)],
        [(-0.045, -0.065, 1.795), (-0.072, -0.118, 1.770), (-0.062, -0.144, 1.728)],
        [(-0.005, -0.075, 1.815), (-0.020, -0.128, 1.795), (-0.015, -0.148, 1.750)],
        [(0.022, -0.078, 1.820), (0.048, -0.128, 1.792), (0.082, -0.125, 1.745)],
        [(0.065, -0.058, 1.802), (0.105, -0.102, 1.765), (0.122, -0.082, 1.716)],
        # Crown swept waves
        [(-0.065, 0.010, 1.835), (-0.015, -0.045, 1.862), (0.068, -0.065, 1.822)],
        [(-0.005, 0.025, 1.842), (-0.068, -0.022, 1.855), (-0.118, -0.052, 1.802)],
        [(0.035, 0.035, 1.835), (0.095, -0.008, 1.822), (0.128, -0.038, 1.752)],
        [(0.000, 0.062, 1.825), (0.048, 0.025, 1.840), (0.108, -0.002, 1.795)],
        # Side volume & sideburns
        [(-0.095, 0.042, 1.775), (-0.130, 0.012, 1.730), (-0.126, -0.032, 1.665)],
        [(0.095, 0.042, 1.775), (0.130, 0.012, 1.730), (0.126, -0.032, 1.665)],
        [(-0.112, 0.005, 1.700), (-0.126, -0.025, 1.655), (-0.116, -0.042, 1.615)],
        [(0.112, 0.005, 1.700), (0.126, -0.025, 1.655), (0.116, -0.042, 1.615)],
        # Tapered layered nape locks (back view!)
        [(-0.082, 0.078, 1.762), (-0.102, 0.125, 1.675), (-0.086, 0.115, 1.568)],
        [(-0.032, 0.098, 1.770), (-0.038, 0.140, 1.670), (-0.028, 0.120, 1.552)],
        [(0.022, 0.098, 1.770), (0.028, 0.140, 1.670), (0.022, 0.120, 1.552)],
        [(0.078, 0.078, 1.760), (0.098, 0.122, 1.672), (0.082, 0.112, 1.566)],
    ]
    for i, pts in enumerate(locks):
        add_tapered_tube(f"HN_hair_{i}", pts, 0.031 if i < 9 else 0.027, [1.05, 0.85, 0.18], mat_hair, col, root, bevel_res=5)
    return root


# ---------------------------------------------------------------------------
# ASSET 2: Navi-Bot 404 (Pixar Drone Edition!)
# ---------------------------------------------------------------------------
def build_navibot_404(col, pbr, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_navibot_404", None)
    root.location = pos
    link_to_col(root, col)

    mat_shell = make_mat("MAT_navi_shell", pbr_set=pbr["drone_cyan"], metallic=0.42, coat=0.95, normal_strength=0.4)
    mat_dark = make_mat("MAT_navi_dark", (0.055, 0.078, 0.115), roughness=0.26, metallic=0.78, coat=0.6)
    mat_silver = make_mat("MAT_navi_silver", pbr_set=pbr["brushed_steel"], metallic=0.94, roughness=0.2, normal_strength=0.5)
    mat_cyan_glow = make_mat("MAT_navi_cyan_glow", (0.28, 0.92, 1.0), roughness=0.12, emission=(0.24, 0.92, 1.0), emission_strength=4.0)
    mat_halo = make_mat("MAT_navi_halo", (0.28, 0.92, 1.0), roughness=0.1, emission=(0.24, 0.90, 1.0), emission_strength=2.5, alpha=0.26)
    mat_voxel_p = make_mat("MAT_navi_vox_p", (0.72, 0.25, 1.0), roughness=0.15, emission=(0.74, 0.25, 1.0), emission_strength=4.0)
    mat_face = make_mat("MAT_navi_face", (0.02, 0.04, 0.08), roughness=0.05, coat=1.0, image=build_navibot_face_image(), emission_image=True, emission_strength=2.4)

    # Spherical glossy drone shell with subtle panel seam torus rings & rivets!
    add_uv_sphere("NB_body", 0.255, (0, 0, 0.26), (1.05, 0.97, 1.0), mat_shell, col, root, segs=36, rings=24)
    add_torus("NB_seam_equator", 0.256, 0.0045, (0, 0, 0.26), (0, 0, 0), mat_dark, col, root, major_seg=44, minor_seg=8, scale=(1.05, 0.97, 1.0))
    add_torus("NB_seam_top", 0.165, 0.004, (0, 0, 0.455), (0, 0, 0), mat_dark, col, root, major_seg=32, minor_seg=8)
    for ang_deg in (-55, -25, 25, 55, 140, 220):
        a = math.radians(ang_deg)
        add_uv_sphere(f"NB_rivet_{ang_deg}", 0.009, (0.215 * math.cos(a), 0.205 * math.sin(a), 0.39), (1, 1, 1), mat_silver, col, root, segs=10, rings=8)

    # Notched sci-fi face display bezel (matches turnaround sheet!)
    add_box("NB_bezel_main", (0.385, 0.085, 0.278), (0, -0.208, 0.255), (0, 0, 0), mat_dark, col, root, bevel=0.052)
    add_box("NB_bezel_notch_top", (0.145, 0.090, 0.036), (0, -0.212, 0.380), (0, 0, 0), mat_shell, col, root, bevel=0.012)
    add_box("NB_bezel_notch_bot", (0.115, 0.090, 0.032), (0, -0.212, 0.128), (0, 0, 0), mat_shell, col, root, bevel=0.010)
    add_decal_plane("NB_screen", 0.312, 0.228, (0, -0.254, 0.255), (0, 0, 0), mat_face, col, root)

    # Multi-layered ear thruster pods
    for side, sx in (("L", 0.260), ("R", -0.260)):
        rot_y = math.pi * 0.5 * (1 if sx > 0 else -1)
        add_cyl(f"NB_ear_{side}", 0.098, 0.082, 0.085, (sx, 0.0, 0.26), (0, rot_y, 0), mat_dark, col, root, 28, bevel=0.008)
        add_torus(f"NB_ear_ring_{side}", 0.072, 0.013, (sx * 1.13, 0.0, 0.26), (0, math.pi * 0.5, 0), mat_silver, col, root)
        add_torus(f"NB_ear_glow_{side}", 0.048, 0.010, (sx * 1.16, 0.0, 0.26), (0, math.pi * 0.5, 0), mat_cyan_glow, col, root)

    # Two-piece mechanical wings with hinged joints
    for side, sx in (("L", 0.260), ("R", -0.260)):
        rot_y = 0.58 if sx > 0 else -0.58
        sgn = 1.0 if sx > 0 else -1.0
        add_cyl(f"NB_hinge_{side}", 0.018, 0.018, 0.09, (sx * 0.96, -0.01, 0.17), (0, math.pi * 0.5 * sgn, 0), mat_silver, col, root, 16)
        add_uv_sphere(f"NB_joint_{side}", 0.026, (sx * 1.05, -0.01, 0.17), (1, 1, 1), mat_dark, col, root, segs=12, rings=10)
        add_box(f"NB_wing_{side}", (0.040, 0.135, 0.235), (sx * 1.14, -0.015, 0.082), (0.08, rot_y, 0.0), mat_silver, col, root, bevel=0.015)
        add_box(f"NB_wing_trim_{side}", (0.046, 0.105, 0.028), (sx * 1.24, -0.015, 0.025), (0.08, rot_y, 0.0), mat_cyan_glow, col, root, bevel=0.008)

    # Floating tiny glitch sparks around Navi-Bot
    for i, loc in enumerate(((-0.34, -0.08, 0.03), (-0.28, 0.05, 0.00), (0.35, -0.06, 0.04), (0.30, 0.08, 0.01))):
        add_box(f"NB_spark_{i}", (0.018, 0.018, 0.018), loc, (0.3 * i, 0.5 * i, 0.2), mat_voxel_p if i % 2 == 0 else mat_cyan_glow, col, root, bevel=0.002)

    # Glowing hover ring + soft halo + crystalline "!" antenna
    add_torus("NB_hover_base", 0.138, 0.022, (0, 0, 0.025), (0, 0, 0), mat_dark, col, root)
    add_torus("NB_hover_glow", 0.112, 0.014, (0, 0, 0.012), (0, 0, 0), mat_cyan_glow, col, root)
    add_cyl("NB_ant_base", 0.048, 0.030, 0.045, (0, 0.0, 0.51), (0, 0, 0), mat_silver, col, root, 20, bevel=0.005)
    add_cyl("NB_ant_stem", 0.012, 0.010, 0.115, (0, 0.0, 0.578), (0, 0, 0), mat_silver, col, root, 12)
    add_box("NB_excl_bar", (0.040, 0.024, 0.130), (0, 0.0, 0.725), (0, 0.07, 0), mat_cyan_glow, col, root, bevel=0.009)
    add_box("NB_excl_halo", (0.068, 0.044, 0.162), (0, 0.0, 0.725), (0, 0.07, 0), mat_halo, col, root, bevel=0.020)
    add_uv_sphere("NB_excl_dot", 0.022, (0, 0.0, 0.625), (1.0, 0.75, 1.0), mat_cyan_glow, col, root, segs=16, rings=12)
    return root


# ---------------------------------------------------------------------------
# ASSET 3: Gelbe Glitch-Thermoskanne (Weathered PBR + 10 Voxels!)
# ---------------------------------------------------------------------------
def build_glitch_thermos(col, pbr, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_glitch_thermos", None)
    root.location = pos
    link_to_col(root, col)

    mat_yellow = make_mat("MAT_thermos_yellow", pbr_set=pbr["thermos_yellow"], metallic=0.18, coat=0.45, normal_strength=0.45)
    mat_steel = make_mat("MAT_thermos_steel", pbr_set=pbr["brushed_steel"], metallic=0.94, coat=0.3, normal_strength=0.20)
    mat_black = make_mat("MAT_thermos_black", (0.045, 0.048, 0.055), roughness=0.46, metallic=0.25)
    mat_crack_dark = make_mat("MAT_thermos_scorch", (0.06, 0.04, 0.09), roughness=0.90)
    mat_warn = make_mat("MAT_thermos_warn", (1.0, 1.0, 1.0), roughness=0.32, image=build_thermos_warning_image(), alpha_clip_img=True)
    mat_glitch_v = make_mat("MAT_glitch_violet", (0.68, 0.22, 1.0), roughness=0.15, emission=(0.72, 0.24, 1.0), emission_strength=4.6)
    mat_glitch_c = make_mat("MAT_glitch_cyan", (0.18, 0.94, 1.0), roughness=0.15, emission=(0.18, 0.94, 1.0), emission_strength=4.4)
    mat_glitch_w = make_mat("MAT_glitch_core", (0.95, 0.85, 1.0), roughness=0.05, emission=(0.95, 0.88, 1.0), emission_strength=6.5)

    body_profile = [(0.0, 0.0), (0.148, 0.0), (0.160, 0.022), (0.160, 0.44), (0.150, 0.472), (0.138, 0.492), (0.0, 0.492)]
    create_folded_lathe("TH_body", body_profile, 40, mat_yellow, col, root, uv_scale=2.2)
    add_torus("TH_base_ring", 0.152, 0.015, (0, 0, 0.015), (0, 0, 0), mat_steel, col, root, major_seg=40)
    add_torus("TH_mid_seam", 0.161, 0.004, (0, 0, 0.090), (0, 0, 0), mat_crack_dark, col, root, major_seg=40)

    lid_profile = [(0.0, 0.485), (0.150, 0.485), (0.155, 0.505), (0.152, 0.625), (0.138, 0.668), (0.106, 0.684), (0.0, 0.684)]
    create_folded_lathe("TH_lid", lid_profile, 40, mat_steel, col, root, uv_scale=2.8)
    for gz in (0.505, 0.520, 0.535):
        add_torus(f"TH_lid_groove_{gz:.3f}", 0.154, 0.0045, (0, 0, gz), (0, 0, 0), mat_black, col, root)

    # Riveted metal mounts + ergonomic two-part handle
    for hz in (0.415, 0.105):
        add_box(f"TH_mount_{hz:.2f}", (0.048, 0.044, 0.038), (0.166, 0.0, hz), (0, 0, 0), mat_steel, col, root, bevel=0.006)
        for ry in (-0.013, 0.013):
            add_uv_sphere(f"TH_riv_{hz:.2f}_{ry:.2f}", 0.005, (0.168, ry, hz), (1, 1, 1), mat_black, col, root, segs=8, rings=6)
    add_tapered_tube("TH_handle_grip", [(0.176, 0, 0.415), (0.248, 0, 0.40), (0.262, 0, 0.26), (0.248, 0, 0.12), (0.176, 0, 0.105)], 0.023, [0.92, 1.0, 1.12, 1.0, 0.92], mat_black, col, root, scale_flat=(1.0, 0.85, 1.0))

    # Crisp transparent warning triangle sticker
    add_curved_decal_patch("TH_warning_decal", 0.163, 0.315, 0.158, -math.pi * 0.5, 0.96, mat_warn, col, root, segs=16)

    # Dark jagged crack branches radiating behind glowing core!
    scorch_segs = [
        ((-0.154, -0.056, 0.25), (-0.148, -0.068, 0.38)),
        ((-0.154, -0.056, 0.25), (-0.142, -0.075, 0.11)),
        ((-0.152, -0.058, 0.28), (-0.118, -0.108, 0.31)),
        ((-0.150, -0.060, 0.20), (-0.112, -0.114, 0.16)),
        ((-0.154, -0.052, 0.26), (-0.162, 0.025, 0.31)),
    ]
    for i, (p0, p1) in enumerate(scorch_segs):
        add_tapered_tube(f"TH_scorch_{i}", [p0, p1], 0.017, [1.2, 0.35], mat_crack_dark, col, root)

    # Bright white-violet-cyan energy crack core
    add_box("TH_crack_core", (0.028, 0.045, 0.095), (-0.156, -0.058, 0.255), (0.08, 0.12, 0.35), mat_glitch_w, col, root, bevel=0.005)
    crack_segs = [
        ((-0.154, -0.060, 0.27), (-0.154, -0.060, 0.36), 0.013, mat_glitch_v),
        ((-0.154, -0.060, 0.27), (-0.146, -0.068, 0.19), 0.014, mat_glitch_c),
        ((-0.146, -0.068, 0.19), (-0.138, -0.075, 0.12), 0.009, mat_glitch_v),
        ((-0.152, -0.060, 0.25), (-0.125, -0.102, 0.28), 0.012, mat_glitch_c),
        ((-0.152, -0.060, 0.22), (-0.120, -0.106, 0.18), 0.010, mat_glitch_v),
        ((-0.156, -0.055, 0.25), (-0.160, 0.015, 0.29), 0.010, mat_glitch_c),
    ]
    for i, (p0, p1, r, m) in enumerate(crack_segs):
        add_tapered_tube(f"TH_crack_{i}", [p0, p1], r, [1.1, 0.6], m, col, root)

    # 10 animated floating pixel glitch voxels!
    vox_parent = bpy.data.objects.new("ANIM_thermos_voxels", None)
    link_to_col(vox_parent, col)
    parent_keep_local(vox_parent, root)
    voxels = [
        ((-0.215, -0.072, 0.262), 0.042, mat_glitch_v),
        ((-0.255, -0.050, 0.318), 0.028, mat_glitch_c),
        ((-0.235, -0.105, 0.198), 0.032, mat_glitch_c),
        ((-0.288, -0.062, 0.242), 0.022, mat_glitch_v),
        ((-0.192, 0.022, 0.328), 0.026, mat_glitch_v),
        ((-0.228, -0.022, 0.158), 0.022, mat_glitch_v),
        ((-0.318, -0.092, 0.285), 0.018, mat_glitch_c),
        ((-0.270, 0.012, 0.215), 0.020, mat_glitch_w),
        ((-0.205, -0.125, 0.292), 0.018, mat_glitch_w),
        ((-0.345, -0.052, 0.228), 0.014, mat_glitch_v),
    ]
    for i, (loc, sz, m) in enumerate(voxels):
        add_box(f"TH_voxel_{i}", (sz, sz, sz), loc, (0.2 * i, 0.35 * i, 0.15 * i), m, col, vox_parent, bevel=0.002)
    return root


# ---------------------------------------------------------------------------
# ASSET 4: Legendäre Lootbox (40+ Gold Rivets + 3D Extruded '?' + Halo!)
# ---------------------------------------------------------------------------
def build_legendary_lootbox(col, pbr, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_legendary_lootbox", None)
    root.location = pos
    link_to_col(root, col)

    mat_purple = make_mat("MAT_loot_purple", pbr_set=pbr["carved_purple"], metallic=0.22, coat=0.55, normal_strength=0.42)
    mat_gold = make_mat("MAT_loot_gold", pbr_set=pbr["hammered_gold"], metallic=0.92, coat=0.45, normal_strength=0.45)
    mat_gold_dark = make_mat("MAT_loot_gold_dark", (0.28, 0.15, 0.04), roughness=0.55, metallic=0.65)
    mat_rune = make_mat("MAT_loot_rune", (0.72, 0.22, 1.0), roughness=0.14, emission=(0.76, 0.24, 1.0), emission_strength=4.5)
    mat_glow = make_mat("MAT_loot_glow", (1.0, 0.80, 0.24), roughness=0.10, emission=(1.0, 0.76, 0.20), emission_strength=6.5)
    mat_halo = make_mat("MAT_loot_halo", (1.0, 0.78, 0.24), roughness=0.10, emission=(1.0, 0.76, 0.22), emission_strength=2.8, alpha=0.24)
    mat_tag = make_mat("MAT_loot_tag", roughness=0.86, image=build_lootbox_tag_image())
    mat_rope = make_mat("MAT_loot_rope", (0.68, 0.56, 0.36), roughness=0.92)

    add_box("LB_base", (0.72, 0.50, 0.34), (0, 0, 0.17), (0, 0, 0), mat_purple, col, root, bevel=0.024, uv_scale=2.2)
    add_box("LB_gold_bottom", (0.78, 0.56, 0.068), (0, 0, 0.034), (0, 0, 0), mat_gold, col, root, bevel=0.014, uv_scale=2.8)
    for sx in (-0.345, 0.345):
        for sy in (-0.232, 0.232):
            add_box(f"LB_corner_{sx:.1f}_{sy:.1f}", (0.088, 0.088, 0.355), (sx, sy, 0.175), (0, 0, 0), mat_gold, col, root, bevel=0.013, uv_scale=2.8)
            # 3D Gold Rivets on front/back faces of every corner column!
            for rz in (0.09, 0.18, 0.27):
                add_uv_sphere(f"LB_riv_fb_{sx:.2f}_{sy:.2f}_{rz:.2f}", 0.012, (sx, sy + (0.044 if sy > 0 else -0.044), rz), (1, 0.6, 1), mat_gold, col, root, segs=10, rings=8)
                add_uv_sphere(f"LB_riv_lr_{sx:.2f}_{sy:.2f}_{rz:.2f}", 0.012, (sx + (0.044 if sx > 0 else -0.044), sy, rz), (0.6, 1, 1), mat_gold, col, root, segs=10, rings=8)
    # Front/back center bottom rivets
    for rx in (-0.22, -0.11, 0.11, 0.22):
        add_uv_sphere(f"LB_briv_f_{rx:.2f}", 0.011, (rx, -0.282, 0.035), (1, 0.6, 1), mat_gold, col, root, segs=10, rings=8)
        add_uv_sphere(f"LB_briv_b_{rx:.2f}", 0.011, (rx, 0.282, 0.035), (1, 0.6, 1), mat_gold, col, root, segs=10, rings=8)

    add_box("LB_rim_lower", (0.78, 0.56, 0.046), (0, 0, 0.335), (0, 0, 0), mat_gold, col, root, bevel=0.009, uv_scale=2.8)

    # Radiant cracked-lid glow core + soft transparent light halo!
    add_box("ANIM_lootbox_glow", (0.68, 0.46, 0.046), (0, 0, 0.365), (0, 0, 0), mat_glow, col, root, bevel=0.008)
    add_box("LB_glow_halo", (0.76, 0.54, 0.095), (0, 0, 0.375), (0, 0, 0), mat_halo, col, root, bevel=0.025)

    lid_pivot = bpy.data.objects.new("LB_lid_pivot", None)
    lid_pivot.location = (0, 0.24, 0.372)
    lid_pivot.rotation_euler = (-0.115, 0, 0)
    link_to_col(lid_pivot, col)
    parent_keep_local(lid_pivot, root)

    add_cyl("LB_lid_arch", 0.25, 0.25, 0.72, (0, -0.24, 0.01), (0, math.pi * 0.5, 0), mat_purple, col, lid_pivot, 32, uv_scale=2.2)
    for bx in (-0.34, 0.0, 0.34):
        add_cyl(f"LB_lid_band_{bx:.1f}", 0.274, 0.274, 0.068 if bx == 0 else 0.078, (bx, -0.24, 0.01), (0, math.pi * 0.5, 0), mat_gold, col, lid_pivot, 32, bevel=0.006, uv_scale=2.8)
        # Rivets around the arched gold straps!
        for ang_deg in (20, 65, 115, 160):
            ar = math.radians(ang_deg)
            add_uv_sphere(f"LB_lriv_{bx:.1f}_{ang_deg}", 0.011, (bx, -0.24 + 0.274 * math.cos(ar), 0.01 + 0.274 * math.sin(ar)), (1, 1, 1), mat_gold, col, lid_pivot, segs=10, rings=8)

    # Angular glowing violet rune frames on front, back & lid sides
    for sx in (-0.19, 0.19):
        for side_y in (-0.253, 0.253):
            add_box(f"LB_rt_{sx:.2f}_{side_y:.2f}", (0.155, 0.016, 0.016), (sx, side_y, 0.265), (0, 0, 0), mat_rune, col, root, bevel=0.002)
            add_box(f"LB_rb_{sx:.2f}_{side_y:.2f}", (0.155, 0.016, 0.016), (sx, side_y, 0.110), (0, 0, 0), mat_rune, col, root, bevel=0.002)
            add_box(f"LB_rl_{sx:.2f}_{side_y:.2f}", (0.016, 0.016, 0.170), (sx - 0.070, side_y, 0.188), (0, 0, 0), mat_rune, col, root, bevel=0.002)
            add_box(f"LB_rr_{sx:.2f}_{side_y:.2f}", (0.016, 0.016, 0.170), (sx + 0.070, side_y, 0.188), (0, 0, 0), mat_rune, col, root, bevel=0.002)
        add_cyl(f"LB_lid_rune_{sx:.2f}", 0.259, 0.259, 0.022, (sx, -0.24, 0.01), (0, math.pi * 0.5, 0), mat_rune, col, lid_pivot, 28)

    # Chunky gold padlock with TRUE 3D extruded '?' symbol!
    add_torus("LB_lock_shackle", 0.062, 0.019, (0, -0.280, 0.326), (math.pi * 0.5, 0, 0), mat_gold, col, root)
    add_box("LB_lock_body", (0.172, 0.070, 0.160), (0, -0.288, 0.228), (0, 0, 0), mat_gold, col, root, bevel=0.018, uv_scale=3.0)
    add_box("LB_lock_inlay", (0.132, 0.016, 0.122), (0, -0.320, 0.228), (0, 0, 0), mat_gold_dark, col, root, bevel=0.006)
    add_extruded_question_mark((0.0, -0.330, 0.228), (0, 0, 0), mat_gold, col, root)

    # Price tag ("99,99 €") hanging off right front corner
    add_tapered_tube("LB_tag_string", [(0.36, -0.15, 0.35), (0.422, -0.185, 0.28), (0.432, -0.195, 0.215)], 0.006, [1.0, 0.9, 1.0], mat_rope, col, root)
    add_box("LB_tag_card", (0.120, 0.010, 0.180), (0.440, -0.196, 0.126), (0.04, 0.16, -0.26), mat_tag, col, root, bevel=0.003, uv_scale=None)
    add_decal_plane("LB_tag_decal_f", 0.115, 0.174, (0.438, -0.203, 0.126), (0.04, 0.16, -0.26), mat_tag, col, root)
    add_decal_plane("LB_tag_decal_b", 0.115, 0.174, (0.442, -0.189, 0.126), (-0.04, -0.16, math.pi - 0.26), mat_tag, col, root)
    return root


# ---------------------------------------------------------------------------
# ASSET 5: Grauer T-Pose-NPC (Detailed Tabletop Primer Soldier!)
# ---------------------------------------------------------------------------
def build_tpose_npc(col, pbr, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_tpose_npc", None)
    root.location = pos
    link_to_col(root, col)

    mat_gray = make_mat("MAT_tpose_gray", pbr_set=pbr["resin"], normal_strength=0.65)
    mat_base = make_mat("MAT_tpose_base", (0.22, 0.24, 0.27), roughness=0.78)

    add_cyl("TP_base", 0.33, 0.295, 0.056, (0, 0, 0.028), (0, 0, 0), mat_base, col, root, 40, bevel=0.008)
    for side, sx in (("L", 0.105), ("R", -0.105)):
        add_box(f"TP_boot_{side}", (0.118, 0.22, 0.095), (sx, -0.042, 0.102), (0, 0, 0), mat_gray, col, root, bevel=0.022)
        add_box(f"TP_sole_{side}", (0.122, 0.228, 0.025), (sx, -0.042, 0.068), (0, 0, 0), mat_base, col, root, bevel=0.005)
        add_cyl(f"TP_leg_{side}", 0.072, 0.095, 0.67, (sx, 0, 0.465), (0, 0, 0), mat_gray, col, root, 20)
        add_uv_sphere(f"TP_knee_{side}", 0.062, (sx, -0.068, 0.48), (1.0, 0.72, 1.05), mat_gray, col, root, segs=16, rings=12)

    add_box("TP_pelvis", (0.32, 0.22, 0.145), (0, 0, 0.84), (0, 0, 0), mat_gray, col, root, bevel=0.032)
    add_box("TP_belt", (0.35, 0.245, 0.055), (0, 0, 0.90), (0, 0, 0), mat_base, col, root, bevel=0.012)
    for px in (-0.13, -0.05, 0.05, 0.13):
        add_box(f"TP_pouch_{px:.2f}", (0.056, 0.048, 0.075), (px, -0.135, 0.895), (0, 0, 0), mat_gray, col, root, bevel=0.010)
    add_box("TP_chest", (0.41, 0.27, 0.46), (0, 0, 1.15), (0, 0, 0), mat_gray, col, root, bevel=0.055)
    add_box("TP_plate_f", (0.31, 0.06, 0.28), (0, -0.130, 1.20), (0.08, 0, 0), mat_gray, col, root, bevel=0.020)
    add_box("TP_backpack", (0.26, 0.13, 0.31), (0, 0.175, 1.18), (0, 0, 0), mat_gray, col, root, bevel=0.025)
    for side, sx in (("L", 0.245), ("R", -0.245)):
        sgn = 1.0 if sx > 0 else -1.0
        add_uv_sphere(f"TP_pauldron_{side}", 0.110, (sx, 0, 1.325), (1.06, 1.04, 0.90), mat_gray, col, root)
        add_cyl(f"TP_arm_{side}", 0.058, 0.048, 0.56, (sx + 0.28 * sgn, 0, 1.29), (0, math.pi * 0.5 * sgn, 0), mat_gray, col, root, 18)
        add_uv_sphere(f"TP_elbow_{side}", 0.056, (sx + 0.29 * sgn, 0.02, 1.29), (1.0, 0.9, 0.95), mat_gray, col, root, segs=12, rings=10)
        add_sculpted_hand(f"TP_hand_{side}", (sx + 0.58 * sgn, 0, 1.29), (0, math.pi * 0.5 * -sgn, 0), 0.15, mat_gray, col, root, finger_scale=1.05)

    add_cyl("TP_neck", 0.068, 0.068, 0.09, (0, 0, 1.40), (0, 0, 0), mat_gray, col, root, 18)
    add_uv_sphere("TP_head", 0.132, (0, 0, 1.54), (0.94, 0.98, 1.05), mat_gray, col, root)
    add_uv_sphere("TP_helmet", 0.152, (0, 0.012, 1.595), (1.09, 1.08, 0.74), mat_gray, col, root)
    add_box("TP_visor", (0.165, 0.055, 0.046), (0, -0.125, 1.548), (0, 0, 0), mat_base, col, root, bevel=0.012)
    add_box("TP_chin", (0.135, 0.065, 0.065), (0, -0.112, 1.482), (0, 0, 0), mat_gray, col, root, bevel=0.018)
    return root


# ---------------------------------------------------------------------------
# ASSET 6: Geklaute Sims-Poolleiter (Chrome + Diamond-Tread Anti-Slip Steps!)
# ---------------------------------------------------------------------------
def build_sims_pool_ladder(col, pbr, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_sims_pool_ladder", None)
    root.location = pos
    link_to_col(root, col)

    mat_chrome = make_mat("MAT_ladder_chrome", pbr_set=pbr["brushed_steel"], metallic=0.96, coat=0.6, normal_strength=0.4)
    mat_step = make_mat("MAT_ladder_step", pbr_set=pbr["diamond_tread"], metallic=0.35, normal_strength=1.15)
    mat_rubber = make_mat("MAT_ladder_rubber", (0.09, 0.12, 0.17), roughness=0.86)

    for side, sx in (("L", 0.28), ("R", -0.28)):
        pts = [(sx, -0.02, 0.0), (sx, -0.02, 0.95), (sx, -0.01, 1.18), (sx, 0.08, 1.38), (sx, 0.28, 1.44), (sx, 0.44, 1.32), (sx, 0.48, 1.08), (sx, 0.48, 0.72)]
        add_tapered_tube(f"PL_rail_{side}", pts, 0.029, [1.0] * len(pts), mat_chrome, col, root, bevel_res=8)
        add_cyl(f"PL_foot_{side}", 0.038, 0.038, 0.032, (sx, -0.02, 0.016), (0, 0, 0), mat_rubber, col, root, 20, bevel=0.004)
        add_cyl(f"PL_flange_b_{side}", 0.068, 0.056, 0.028, (sx, 0.48, 0.73), (0, 0, 0), mat_chrome, col, root, 24, bevel=0.005)
        add_torus(f"PL_flange_ring_{side}", 0.064, 0.006, (sx, 0.48, 0.720), (0, 0, 0), mat_rubber, col, root)

    for i, z in enumerate((0.20, 0.45, 0.70, 0.95)):
        add_box(f"PL_step_{i}", (0.52, 0.122, 0.032), (0, -0.02, z), (0, 0, 0), mat_step, col, root, bevel=0.008, uv_scale=4.0)
        add_box(f"PL_step_grip_{i}", (0.44, 0.024, 0.008), (0, -0.048, z + 0.018), (0, 0, 0), mat_rubber, col, root, bevel=0.002)
        for sx in (-0.28, 0.28):
            add_uv_sphere(f"PL_bolt_{i}_{sx:.2f}", 0.010, (sx * 1.09, -0.02, z), (0.6, 1, 1), mat_chrome, col, root, segs=10, rings=8)
    return root


# ---------------------------------------------------------------------------
# Presentation Stage
# ---------------------------------------------------------------------------
def build_stage_pedestal(col, pbr):
    root = bpy.data.objects.new("STAGE_pedestal", None)
    link_to_col(root, col)
    mat_slate = make_mat("MAT_stage_slate", pbr_set=pbr["slate"], metallic=0.14, normal_strength=0.55)
    mat_gold = make_mat("MAT_stage_gold", pbr_set=pbr["hammered_gold"], metallic=0.88, normal_strength=0.45)
    mat_block = make_mat("MAT_stage_block", (0.12, 0.14, 0.19), roughness=0.48, metallic=0.22)

    add_cyl("STAGE_disc", 3.35, 3.25, 0.16, (0, 0.2, -0.08), (0, 0, 0), mat_slate, col, root, 64, bevel=0.025, uv_scale=0.6)
    add_torus("STAGE_rim", 3.28, 0.032, (0, 0.2, 0.0), (0, 0, 0), mat_gold, col, root, major_seg=64, minor_seg=12)
    add_cyl("STAGE_thermos_riser", 0.30, 0.28, 0.42, (0.35, -0.10, 0.21), (0, 0, 0), mat_block, col, root, 40, bevel=0.025)
    add_cyl("STAGE_navi_ring", 0.24, 0.24, 0.024, (-0.82, -0.35, 0.012), (0, 0, 0), mat_block, col, root, 32, bevel=0.006)
    return root


def select_hierarchy(obj):
    bpy.ops.object.select_all(action="DESELECT")
    stack = [obj]
    while stack:
        cur = stack.pop()
        cur.select_set(True)
        stack.extend(cur.children)
    bpy.context.view_layer.objects.active = obj


def export_single_asset(root, filename):
    orig = root.location.copy()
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
    root.location = orig
    bpy.context.view_layer.update()
    return out_path


def setup_studio_and_render(col):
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
        bg.inputs["Color"].default_value = (0.068, 0.082, 0.120, 1.0)
        bg.inputs["Strength"].default_value = 0.80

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

    add_light("KeyLight", "AREA", (3.5, -5.0, 5.2), (0.95, 0.0, 0.62), 620.0, (1.0, 0.94, 0.86), size=3.2)
    add_light("FillLight", "AREA", (-4.8, -3.5, 3.2), (1.15, 0.0, -0.92), 260.0, (0.76, 0.86, 1.0), size=4.0)
    add_light("RimLight", "AREA", (0.2, 5.2, 4.4), (-1.05, 0.0, 3.14), 400.0, (0.72, 0.84, 1.0), size=4.2)

    def aim_camera(name, loc, target, lens=40):
        cdata = bpy.data.cameras.new(name)
        cdata.lens = lens
        cobj = bpy.data.objects.new(name, cdata)
        cobj.location = loc
        cobj.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        link_to_col(cobj, col)
        return cobj

    cams = {
        "core-front.png": aim_camera("CAM_front", (0.0, -6.45, 2.55), (0.0, 0.28, 0.88), lens=38),
        "core-back.png": aim_camera("CAM_back", (-0.6, 6.45, 2.65), (0.0, 0.22, 0.88), lens=38),
        "core-closeup-niemand.png": aim_camera("CAM_close_hn", (-1.75, -1.75, 1.62), (-2.15, -0.05, 1.48), lens=50),
        "core-closeup-props.png": aim_camera("CAM_close_props", (0.45, -2.85, 1.15), (0.42, -0.15, 0.72), lens=42),
    }
    scene.camera = cams["core-front.png"]
    return cams


def main():
    clear_scene()
    pbr = build_pbr_library()
    col_assets = ensure_collection("CORE_ASSETS")
    col_stage = ensure_collection("STAGE")
    col_studio = ensure_collection("STUDIO")

    build_stage_pedestal(col_stage, pbr)
    assets = [
        (build_herr_niemand(col_assets, pbr, (-2.15, -0.05, 0.0)), "herr-niemand.glb"),
        (build_navibot_404(col_assets, pbr, (-0.82, -0.35, 0.88)), "navibot-404.glb"),
        (build_glitch_thermos(col_assets, pbr, (0.35, -0.10, 0.42)), "glitch-thermos.glb"),
        (build_legendary_lootbox(col_assets, pbr, (1.58, -0.05, 0.0)), "legendary-lootbox.glb"),
        (build_tpose_npc(col_assets, pbr, (-1.18, 1.72, 0.0)), "tpose-npc.glb"),
        (build_sims_pool_ladder(col_assets, pbr, (1.05, 1.48, 0.0)), "sims-pool-ladder.glb"),
    ]
    cams = setup_studio_and_render(col_studio)
    bpy.context.view_layer.update()

    blend_path = os.path.join(LIB_DIR, "core-parade.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)

    exported = []
    for root, fname in assets:
        p = export_single_asset(root, fname)
        exported.append({"asset": root.name, "bytes": os.path.getsize(p)})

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

    renders = []
    for fname, cam in cams.items():
        out = os.path.join(SCRATCH_DIR, fname)
        bpy.context.scene.camera = cam
        bpy.context.scene.render.filepath = out
        bpy.ops.render.render(write_still=True)
        renders.append(out)
    bpy.context.scene.camera = cams["core-front.png"]
    bpy.ops.object.select_all(action="DESELECT")

    return {
        "blend": blend_path,
        "parade_bytes": os.path.getsize(parade_glb),
        "exported": exported,
        "renders": renders,
    }


result = main()
