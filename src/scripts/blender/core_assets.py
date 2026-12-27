import math
import os
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix, Euler

PROJECT_ROOT = os.environ.get("WIMMELBUCH_ROOT") or os.path.abspath(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..")
)
LIB_DIR = os.path.join(PROJECT_ROOT, "assets-3d", "library", "core")
PREVIEW_ASSET_DIR = os.path.join(PROJECT_ROOT, "previews", "trilogie2-3d-core", "assets")
SCRATCH_DIR = os.environ.get("WIMMELBUCH_SCRATCH_DIR") or os.path.join(PROJECT_ROOT, "scratch")

os.makedirs(LIB_DIR, exist_ok=True)
os.makedirs(PREVIEW_ASSET_DIR, exist_ok=True)
os.makedirs(SCRATCH_DIR, exist_ok=True)


# ---------------------------------------------------------------------------
# Modular World-Theme & Style Plugin Registry (extensible for all 24 worlds)
# ---------------------------------------------------------------------------
WORLD_STYLE_BUILDERS = {}


def register_world_style(theme_id, config):
    """Register a full per-world 3D style plugin (custom PBR + all 6 asset builders + stage)."""
    WORLD_STYLE_BUILDERS[theme_id] = dict(config)


WORLD_THEMES = {
    "default": {
        "id": "default",
        "label": "Standard-Stamm-Set",
        "niemand_cap": False,
        "niemand_sleeve_dots": False,
        "niemand_cuff_check": False,
        "navi_race_stripe": False,
        "navi_red_rings": False,
        "navi_gold_star": False,
        "thermos_check_band": False,
        "thermos_pipe_collar": False,
        "lootbox_qblock": False,
        "tpose_cap": False,
        "ladder_curb_stripes": False,
        "stage_kart_curb": False,
        "world_bg": (0.068, 0.082, 0.120, 1.0),
    },
    "w01_mario": {
        "id": "w01_mario",
        "label": "Welt 1: Pilzkönigreich-Kart-Stau",
        "niemand_cap": True,
        "niemand_sleeve_dots": True,
        "niemand_cuff_check": True,
        "navi_race_stripe": True,
        "navi_red_rings": True,
        "navi_gold_star": True,
        "thermos_check_band": True,
        "thermos_pipe_collar": True,
        "lootbox_qblock": True,
        "tpose_cap": True,
        "ladder_curb_stripes": True,
        "stage_kart_curb": True,
        "world_bg": (0.082, 0.135, 0.245, 1.0),
    },
}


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


# ---------------------------------------------------------------------------
# Seamless UV Projection Helpers
# ---------------------------------------------------------------------------
def apply_box_uv(obj, scale=2.2):
    """Deterministic triplanar/box UV projection for flat/box meshes."""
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


def apply_cylindrical_uv(obj, axis="Z", scale_u=1.0, scale_v=1.0, center=(0.0, 0.0, 0.0)):
    """Seamless cylindrical UV mapping with wrap-seam correction per face."""
    if obj.type != "MESH" or not obj.data:
        return
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()

    cx, cy, cz = center
    # Find axis bounds for normalized v
    axis_vals = []
    for v in bm.verts:
        p = (v.co.x - cx, v.co.y - cy, v.co.z - cz)
        axis_vals.append(p[2] if axis == "Z" else (p[0] if axis == "X" else p[1]))
    vmin = min(axis_vals) if axis_vals else 0.0
    vspan = max(max(axis_vals) - vmin, 1e-4) if axis_vals else 1.0

    for f in bm.faces:
        us = []
        vs = []
        for loop in f.loops:
            px = loop.vert.co.x - cx
            py = loop.vert.co.y - cy
            pz = loop.vert.co.z - cz
            if axis == "Z":
                ang = math.atan2(py, px)
                ax = pz
            elif axis == "X":
                ang = math.atan2(pz, py)
                ax = px
            else:
                ang = math.atan2(px, pz)
                ax = py
            u01 = (ang + math.pi) / (2.0 * math.pi)
            v01 = (ax - vmin) / vspan
            us.append(u01)
            vs.append(v01)
        if max(us) - min(us) > 0.5:
            us = [u + 1.0 if u < 0.5 else u for u in us]
        for loop, u, v_uv in zip(f.loops, us, vs):
            loop[uv_layer].uv = (u * scale_u, v_uv * scale_v)
    bm.to_mesh(mesh)
    bm.free()


def apply_spherical_uv(obj, center=(0.0, 0.0, 0.0), front_neg_y=True):
    """Seamless spherical UV mapping where v=0.5 sits cleanly on the equator."""
    if obj.type != "MESH" or not obj.data:
        return
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    cx, cy, cz = center
    for f in bm.faces:
        us = []
        vs = []
        for loop in f.loops:
            dx = loop.vert.co.x - cx
            dy = loop.vert.co.y - cy
            dz = loop.vert.co.z - cz
            r = max(math.sqrt(dx * dx + dy * dy + dz * dz), 1e-5)
            lon = math.atan2(dx, -dy) if front_neg_y else math.atan2(dy, dx)
            u01 = 0.5 + lon / (2.0 * math.pi)
            v01 = 0.5 + math.asin(max(-1.0, min(1.0, dz / r))) / math.pi
            us.append(u01)
            vs.append(v01)
        if max(us) - min(us) > 0.5:
            us = [u + 1.0 if u < 0.5 else u for u in us]
        for loop, u, v_uv in zip(f.loops, us, vs):
            loop[uv_layer].uv = (u, v_uv)
    bm.to_mesh(mesh)
    bm.free()


# ---------------------------------------------------------------------------
# Fast Vectorized 512×512 Painterly Pixar PBR Texture Suite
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
    yy, xx = np.meshgrid(
        np.linspace(0, 1, size, endpoint=False),
        np.linspace(0, 1, size, endpoint=False),
        indexing="ij",
    )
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
        sy = fy * fy * (3.0 - 2.0 * fy)
        sx = fx * fx * (3.0 - 2.0 * fx)
        v00 = grid[y0, x0]
        v10 = grid[y0, x1]
        v01 = grid[y1, x0]
        v11 = grid[y1, x1]
        top = v00 * (1.0 - sx) + v10 * sx
        bot = v01 * (1.0 - sx) + v11 * sx
        out += (top * (1.0 - sy) + bot * sy) * amp
        amp_sum += amp
    return out / max(amp_sum, 1e-6)


def _tileable_voronoi_dimples(size, cells=10, seed=55):
    """Fast vectorized tileable soft cellular dimples (hammered gold look!)."""
    rng = np.random.default_rng(seed)
    pts = rng.random((cells, cells, 2)).astype(np.float32)
    yy, xx = np.meshgrid(
        np.linspace(0, cells, size, endpoint=False),
        np.linspace(0, cells, size, endpoint=False),
        indexing="ij",
    )
    cy = np.floor(yy).astype(np.int32)
    cx = np.floor(xx).astype(np.int32)
    min_d2 = np.full((size, size), 1e9, dtype=np.float32)
    second_d2 = np.full((size, size), 1e9, dtype=np.float32)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            ny = (cy + dy) % cells
            nx = (cx + dx) % cells
            px = (cy + dy) * 0.0 + (cx + dx) + pts[ny, nx, 0]
            py = (cy + dy) + pts[ny, nx, 1]
            d2 = (xx - px) ** 2 + (yy - py) ** 2
            closer = d2 < min_d2
            second_d2 = np.where(closer, min_d2, np.minimum(second_d2, d2))
            min_d2 = np.where(closer, d2, min_d2)
    d1 = np.sqrt(min_d2)
    d2 = np.sqrt(second_d2)
    # Soft concave dish in center with gentle raised facet ridge between cells
    ridge = np.clip(1.0 - (d2 - d1) * 2.2, 0.0, 1.0)
    dish = np.clip(d1 * 1.15, 0.0, 1.0) ** 1.4
    return np.clip(0.68 * dish + 0.32 * ridge, 0.0, 1.0)


def _height_to_normal_rgba(height, strength=2.6):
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


def _checkered_band(xx, yy, cols, rows, v0, v1):
    """Crisp anti-aliased checkered racing band mask & color."""
    mask_v = (yy >= v0) & (yy <= v1)
    edge_soft = np.clip(np.minimum(yy - v0, v1 - yy) * 180.0, 0.0, 1.0)
    tx = np.floor(xx * cols).astype(np.int32)
    ty = np.floor(((yy - v0) / max(v1 - v0, 1e-5)) * rows).astype(np.int32)
    is_white = ((tx + ty) % 2) == 0
    return mask_v.astype(np.float32) * edge_soft, is_white.astype(np.float32)


def build_pbr_library(theme_id="default"):
    theme = WORLD_THEMES.get(theme_id, WORLD_THEMES["default"])
    lib = {}
    S = 512
    yy, xx = np.meshgrid(
        np.linspace(0, 1, S, endpoint=False),
        np.linspace(0, 1, S, endpoint=False),
        indexing="ij",
    )

    # 1) Burgundy Plush Terrycloth (ZERO waffle grid — warm wine burgundy matching Books 1–3!)
    n_terry_soft = _tileable_noise(S, [(4, 0.30), (12, 0.25), (32, 0.22), (84, 0.15), (160, 0.08)], seed=11)
    n_terry_tuft = _tileable_noise(S, [(48, 0.55), (112, 0.30), (224, 0.15)], seed=13)
    h_terry = 0.54 * n_terry_soft + 0.36 * n_terry_tuft
    # Subtle soft vertical painterly drapery fold shading (Book 1–3 #7B2435 wine burgundy!)
    drape = 0.5 + 0.5 * np.sin(xx * 2.0 * math.pi * 6.0 + n_terry_soft * 1.4)
    h_terry = np.clip(h_terry + (drape - 0.5) * 0.18, 0.0, 1.0)
    t_sh = np.clip((h_terry - 0.5) * 2.0, -1.0, 1.0)
    base_terry = np.stack([
        0.46 + t_sh * 0.10,
        0.105 + t_sh * 0.028 + np.maximum(0.0, t_sh) * 0.012,
        0.165 + t_sh * 0.036 - np.maximum(0.0, t_sh) * 0.006,
    ], axis=-1)
    lib["terry"] = (
        _np_to_image(f"PBR_{theme_id}_terry_col", _rgb_to_rgba(base_terry), "sRGB"),
        _np_to_image(f"PBR_{theme_id}_terry_nrm", _height_to_normal_rgba(h_terry, 2.4), "Non-Color"),
        _np_to_image(f"PBR_{theme_id}_terry_rgh", _gray_to_rgba(0.80 + (1.0 - h_terry) * 0.14), "Non-Color"),
    )

    # 1b) Darker Plush Trim Terrycloth (deep wine lapels/belt/pockets/cuffs)
    base_terry_d = np.stack([
        0.315 + t_sh * 0.072,
        0.068 + t_sh * 0.020,
        0.114 + t_sh * 0.025,
    ], axis=-1)
    lib["terry_dark"] = (
        _np_to_image(f"PBR_{theme_id}_terry_d_col", _rgb_to_rgba(base_terry_d), "sRGB"),
        lib["terry"][1],
        lib["terry"][2],
    )

    # 1c) Ribbed Kraft Cardboard Coffee Sleeve (exact corrugated paper look from perspective sheet!)
    n_kr = _tileable_noise(S, [(16, 0.45), (64, 0.35), (192, 0.20)], seed=15)
    kr_rib = 0.5 + 0.5 * np.sin(xx * 2.0 * math.pi * 72.0)
    h_kr = 0.72 * (kr_rib ** 0.8) + 0.28 * n_kr
    base_kr = np.stack([
        0.54 + (h_kr - 0.5) * 0.10,
        0.37 + (h_kr - 0.5) * 0.08,
        0.22 + (h_kr - 0.5) * 0.06,
    ], axis=-1)
    lib["kraft_ribbed"] = (
        _np_to_image(f"PBR_{theme_id}_kraft_col", _rgb_to_rgba(base_kr), "sRGB"),
        _np_to_image(f"PBR_{theme_id}_kraft_nrm", _height_to_normal_rgba(h_kr, 2.2), "Non-Color"),
        _np_to_image(f"PBR_{theme_id}_kraft_rgh", _gray_to_rgba(0.84 + (1.0 - h_kr) * 0.10), "Non-Color"),
    )

    # 1d) Ribbed White Tennis Crew Socks (fine vertical knit ribs!)
    n_sk = _tileable_noise(S, [(24, 0.45), (96, 0.35), (224, 0.20)], seed=19)
    sk_rib = 0.5 + 0.5 * np.sin(xx * 2.0 * math.pi * 56.0)
    h_sk = 0.68 * (sk_rib ** 0.82) + 0.32 * n_sk
    base_sk = np.stack([
        0.93 + (h_sk - 0.5) * 0.045,
        0.92 + (h_sk - 0.5) * 0.045,
        0.90 + (h_sk - 0.5) * 0.048,
    ], axis=-1)
    lib["sock_rib"] = (
        _np_to_image(f"PBR_{theme_id}_sock_col", _rgb_to_rgba(base_sk), "sRGB"),
        _np_to_image(f"PBR_{theme_id}_sock_nrm", _height_to_normal_rgba(h_sk, 1.6), "Non-Color"),
        _np_to_image(f"PBR_{theme_id}_sock_rgh", _gray_to_rgba(0.85 + (1.0 - h_sk) * 0.09), "Non-Color"),
    )

    # 2) Fine Vertical Ribbed Black Turtleneck Knit (freq=44 + soft yarn fuzz)
    n_yarn = _tileable_noise(S, [(24, 0.35), (84, 0.40), (192, 0.25)], seed=17)
    rib = 0.5 + 0.5 * np.sin(xx * 2.0 * math.pi * 44.0)
    rib_sharp = rib ** 0.72
    stitch_v = 0.5 + 0.5 * np.sin(yy * 2.0 * math.pi * 92.0 + rib * 0.75)
    h_knit = 0.62 * rib_sharp + 0.22 * stitch_v + 0.16 * n_yarn
    base_knit = np.stack([
        0.105 + (h_knit - 0.5) * 0.055,
        0.112 + (h_knit - 0.5) * 0.055,
        0.132 + (h_knit - 0.5) * 0.060,
    ], axis=-1)
    lib["knit"] = (
        _np_to_image(f"PBR_{theme_id}_knit_col", _rgb_to_rgba(base_knit), "sRGB"),
        _np_to_image(f"PBR_{theme_id}_knit_nrm", _height_to_normal_rgba(h_knit, 2.8), "Non-Color"),
        _np_to_image(f"PBR_{theme_id}_knit_rgh", _gray_to_rgba(0.80 + (1.0 - h_knit) * 0.14), "Non-Color"),
    )

    # 3) Soft Heathered Charcoal Fleece (sweatpants & slippers)
    n_fl_lo = _tileable_noise(S, [(6, 0.35), (20, 0.35), (60, 0.30)], seed=21)
    n_fl_hi = _tileable_noise(S, [(96, 0.55), (224, 0.45)], seed=22)
    h_fl = 0.45 * n_fl_lo + 0.55 * n_fl_hi
    speck = (n_fl_hi - 0.5) * 0.07 + (n_fl_lo - 0.5) * 0.05
    base_fl = np.stack([
        0.245 + speck,
        0.258 + speck,
        0.288 + speck * 1.05,
    ], axis=-1)
    lib["fleece"] = (
        _np_to_image(f"PBR_{theme_id}_fleece_col", _rgb_to_rgba(base_fl), "sRGB"),
        _np_to_image(f"PBR_{theme_id}_fleece_nrm", _height_to_normal_rgba(h_fl, 1.4), "Non-Color"),
        _np_to_image(f"PBR_{theme_id}_fleece_rgh", _gray_to_rgba(0.84 + (1.0 - h_fl) * 0.11), "Non-Color"),
    )

    # 3b) Silky Combed Chestnut Hair PBR (directional streaks along V!)
    n_h1 = _tileable_noise(S, [(48, 0.50), (112, 0.35), (224, 0.15)], seed=26)
    n_h2 = _tileable_noise(S, [(6, 0.65), (16, 0.35)], seed=27)
    strand_base = np.repeat(n_h1[:1, :], S, axis=0)
    wave_shift = np.sin(yy * 2.0 * math.pi * 2.0 + n_h2 * 2.4) * 3.0
    col_idx = (np.arange(S)[None, :] + wave_shift.astype(np.int32)) % S
    # Smooth fractional blend along horizontal shifts
    strands = 0.55 * n_h1[np.arange(S)[:, None], col_idx] + 0.45 * (0.5 + 0.5 * np.sin((xx * 68.0 + n_h2 * 0.85) * 2.0 * math.pi))
    h_hair = 0.72 * strands + 0.28 * n_h2
    base_hair = np.stack([
        0.245 + (strands - 0.5) * 0.13 + (n_h2 - 0.5) * 0.05,
        0.135 + (strands - 0.5) * 0.08 + (n_h2 - 0.5) * 0.03,
        0.072 + (strands - 0.5) * 0.045 + (n_h2 - 0.5) * 0.02,
    ], axis=-1)
    lib["niemand_hair"] = (
        _np_to_image(f"PBR_{theme_id}_hair_col", _rgb_to_rgba(base_hair), "sRGB"),
        _np_to_image(f"PBR_{theme_id}_hair_nrm", _height_to_normal_rgba(h_hair, 1.8), "Non-Color"),
        _np_to_image(f"PBR_{theme_id}_hair_rgh", _gray_to_rgba(0.38 + (1.0 - strands) * 0.20), "Non-Color"),
    )

    # 4) Smooth Painterly Golden-Yellow Thermos Enamel (ZERO 1px lines!)
    n_th_lo = _tileable_noise(S, [(4, 0.55), (12, 0.30), (32, 0.15)], seed=31)
    n_th_micro = _tileable_noise(S, [(64, 0.50), (144, 0.50)], seed=32)
    grad_v = np.clip((yy - 0.08) / 0.84, 0.0, 1.0)
    # Soft painterly edge patina only right near top & bottom rims
    rim_dist = np.minimum(yy, 1.0 - yy)
    edge_wear = np.clip((0.065 - rim_dist) / 0.065, 0.0, 1.0) * np.clip((n_th_lo - 0.32) * 1.4, 0.0, 1.0) * 0.42
    # Bright sunny canary near upper body, richer honey-amber near lower base
    r_th = 0.90 + 0.07 * grad_v + (n_th_lo - 0.5) * 0.05
    g_th = 0.63 + 0.17 * grad_v + (n_th_lo - 0.5) * 0.05
    b_th = 0.09 + 0.09 * grad_v + (n_th_lo - 0.5) * 0.025
    # Subtle warm bronze-amber rim patina
    r_th = r_th * (1.0 - edge_wear) + 0.62 * edge_wear
    g_th = g_th * (1.0 - edge_wear) + 0.44 * edge_wear
    b_th = b_th * (1.0 - edge_wear) + 0.14 * edge_wear
    rgh_th = 0.24 + edge_wear * 0.22 + (n_th_micro - 0.5) * 0.08
    h_th = n_th_micro * 0.35 + n_th_lo * 0.25 - edge_wear * 0.35

    if theme["thermos_check_band"]:
        bm, is_w = _checkered_band(xx, yy, cols=20, rows=2, v0=0.06, v1=0.20)
        # Crisp thin dark racing pin-stripes bordering the checkered band
        pin_b = np.clip(1.0 - np.abs(yy - 0.056) * 240.0, 0.0, 1.0)
        pin_t = np.clip(1.0 - np.abs(yy - 0.204) * 240.0, 0.0, 1.0)
        cr = is_w * 0.96 + (1.0 - is_w) * 0.09
        cg = is_w * 0.95 + (1.0 - is_w) * 0.10
        cb = is_w * 0.92 + (1.0 - is_w) * 0.12
        r_th = r_th * (1.0 - bm) + cr * bm
        g_th = g_th * (1.0 - bm) + cg * bm
        b_th = b_th * (1.0 - bm) + cb * bm
        pin = np.maximum(pin_b, pin_t)
        r_th = r_th * (1.0 - pin) + 0.85 * pin
        g_th = g_th * (1.0 - pin) + 0.12 * pin
        b_th = b_th * (1.0 - pin) + 0.12 * pin

    base_th = np.stack([r_th, g_th, b_th], axis=-1)
    lib["thermos_yellow"] = (
        _np_to_image(f"PBR_{theme_id}_thermos_col", _rgb_to_rgba(base_th), "sRGB"),
        _np_to_image(f"PBR_{theme_id}_thermos_nrm", _height_to_normal_rgba(h_th, 1.0), "Non-Color"),
        _np_to_image(f"PBR_{theme_id}_thermos_rgh", _gray_to_rgba(rgh_th), "Non-Color"),
    )

    # 5) Anisotropic Spun Brushed Stainless Steel (silky horizontal lathe lines!)
    n_lathe = _tileable_noise(S, [(64, 0.45), (144, 0.35), (256, 0.20)], seed=41)
    row_sig = np.repeat(n_lathe.mean(axis=1, keepdims=True), S, axis=1)
    n_st_fine = _tileable_noise(S, [(96, 0.50), (224, 0.50)], seed=43)
    # Mix horizontal row band with subtle high-freq shimmer (NO low-freq blotches!)
    streak = 0.88 * (0.5 + (row_sig - row_sig.mean()) * 5.8) + 0.12 * n_st_fine
    streak = np.clip(streak, 0.0, 1.0)
    base_st = np.stack([
        0.84 + (streak - 0.5) * 0.10,
        0.865 + (streak - 0.5) * 0.10,
        0.90 + (streak - 0.5) * 0.09,
    ], axis=-1)
    lib["brushed_steel"] = (
        _np_to_image(f"PBR_{theme_id}_steel_col", _rgb_to_rgba(base_st), "sRGB"),
        _np_to_image(f"PBR_{theme_id}_steel_nrm", _height_to_normal_rgba(streak, 0.75), "Non-Color"),
        _np_to_image(f"PBR_{theme_id}_steel_rgh", _gray_to_rgba(0.16 + (1.0 - streak) * 0.09), "Non-Color"),
    )

    # 6) Hand-Beaten Pixar Hammered Antique Gold (cellular Voronoi dimples!)
    dimples = _tileable_voronoi_dimples(S, cells=11, seed=55)
    n_g_micro = _tileable_noise(S, [(24, 0.45), (72, 0.35), (160, 0.20)], seed=52)
    h_gold = 0.82 * dimples + 0.18 * n_g_micro
    g_sh = (h_gold - 0.5)
    base_gold = np.stack([
        0.94 + g_sh * 0.14,
        0.72 + g_sh * 0.18,
        0.22 + g_sh * 0.12,
    ], axis=-1)
    lib["hammered_gold"] = (
        _np_to_image(f"PBR_{theme_id}_gold_col", _rgb_to_rgba(base_gold), "sRGB"),
        _np_to_image(f"PBR_{theme_id}_gold_nrm", _height_to_normal_rgba(h_gold, 1.9), "Non-Color"),
        _np_to_image(f"PBR_{theme_id}_gold_rgh", _gray_to_rgba(0.20 + (1.0 - h_gold) * 0.14), "Non-Color"),
    )

    # 7) Satin Royal Violet Lacquer (Default) OR Sunny Golden ?-Block Enamel (World 1!)
    n_pu = _tileable_noise(S, [(6, 0.40), (18, 0.35), (56, 0.25)], seed=64)
    n_pu_f = _tileable_noise(S, [(80, 0.50), (192, 0.50)], seed=65)
    if theme["lootbox_qblock"]:
        # Warm vibrant golden-amber ?-Block enamel with soft bevel shading near border
        edge_d = np.minimum(np.minimum(xx, 1.0 - xx), np.minimum(yy, 1.0 - yy))
        patina = np.clip((0.10 - edge_d) / 0.10, 0.0, 1.0) * 0.32
        h_pu = 0.55 * n_pu + 0.45 * n_pu_f - patina * 0.4
        base_pu = np.stack([
            0.98 - patina * 0.20 + (n_pu - 0.5) * 0.05,
            0.74 - patina * 0.26 + (n_pu - 0.5) * 0.06,
            0.12 - patina * 0.06 + (n_pu - 0.5) * 0.04,
        ], axis=-1)
        rgh_pu = 0.24 + patina * 0.18 + (1.0 - n_pu_f) * 0.08
    else:
        grain = 0.5 + 0.5 * np.sin(xx * 2.0 * math.pi * 5.0 + n_pu * 3.2)
        h_pu = 0.38 * grain + 0.34 * n_pu + 0.28 * n_pu_f
        base_pu = np.stack([
            0.34 + (h_pu - 0.5) * 0.09,
            0.15 + (h_pu - 0.5) * 0.05,
            0.53 + (h_pu - 0.5) * 0.12,
        ], axis=-1)
        rgh_pu = 0.30 + (1.0 - h_pu) * 0.12
    lib["carved_purple"] = (
        _np_to_image(f"PBR_{theme_id}_purple_col", _rgb_to_rgba(base_pu), "sRGB"),
        _np_to_image(f"PBR_{theme_id}_purple_nrm", _height_to_normal_rgba(h_pu, 1.25), "Non-Color"),
        _np_to_image(f"PBR_{theme_id}_purple_rgh", _gray_to_rgba(rgh_pu), "Non-Color"),
    )

    # 8) Fine Matte Tabletop Primer Resin Gray (smooth, NO chunky stucco!)
    n_res_lo = _tileable_noise(S, [(8, 0.35), (24, 0.35), (64, 0.30)], seed=61)
    n_res_hi = _tileable_noise(S, [(128, 0.55), (256, 0.45)], seed=62)
    h_res = 0.45 * n_res_lo + 0.55 * n_res_hi
    base_res = np.stack([
        0.655 + (n_res_lo - 0.5) * 0.045 + (n_res_hi - 0.5) * 0.025,
        0.675 + (n_res_lo - 0.5) * 0.045 + (n_res_hi - 0.5) * 0.025,
        0.708 + (n_res_lo - 0.5) * 0.050 + (n_res_hi - 0.5) * 0.025,
    ], axis=-1)
    lib["resin"] = (
        _np_to_image(f"PBR_{theme_id}_resin_col", _rgb_to_rgba(base_res), "sRGB"),
        _np_to_image(f"PBR_{theme_id}_resin_nrm", _height_to_normal_rgba(h_res, 0.95), "Non-Color"),
        _np_to_image(f"PBR_{theme_id}_resin_rgh", _gray_to_rgba(0.66 + (1.0 - h_res) * 0.10), "Non-Color"),
    )

    # 9) Precision Anti-Slip Diamond Tread Aluminum
    # Alternating crisp rounded lozenge diamonds
    gx = (xx * 18.0) % 1.0 - 0.5
    gy = (yy * 18.0) % 1.0 - 0.5
    cell_x = np.floor(xx * 18.0).astype(np.int32)
    cell_y = np.floor(yy * 18.0).astype(np.int32)
    flip = ((cell_x + cell_y) % 2) == 0
    u_d = np.where(flip, gx * 0.707 + gy * 0.707, gx * 0.707 - gy * 0.707)
    v_d = np.where(flip, -gx * 0.707 + gy * 0.707, gx * 0.707 + gy * 0.707)
    loz = np.clip(1.0 - ((u_d / 0.14) ** 2 + (v_d / 0.34) ** 2), 0.0, 1.0)
    tread = loz ** 0.55
    base_tr = np.stack([
        0.74 + tread * 0.13 + (row_sig - 0.5) * 0.04,
        0.82 + tread * 0.11 + (row_sig - 0.5) * 0.04,
        0.90 + tread * 0.08 + (row_sig - 0.5) * 0.04,
    ], axis=-1)
    lib["diamond_tread"] = (
        _np_to_image(f"PBR_{theme_id}_tread_col", _rgb_to_rgba(base_tr), "sRGB"),
        _np_to_image(f"PBR_{theme_id}_tread_nrm", _height_to_normal_rgba(tread, 3.8), "Non-Color"),
        _np_to_image(f"PBR_{theme_id}_tread_rgh", _gray_to_rgba(0.32 - tread * 0.12), "Non-Color"),
    )

    # 10) Glossy Ceramic-Painted Cyan Drone Shell (+ Checkered Racing Stripe in W01!)
    n_dr = _tileable_noise(S, [(12, 0.35), (48, 0.30), (160, 0.35)], seed=71)
    d_grad = np.clip((yy - 0.15) / 0.70, 0.0, 1.0)
    r_dr = 0.14 + 0.18 * d_grad + (n_dr - 0.5) * 0.022
    g_dr = 0.58 + 0.20 * d_grad + (n_dr - 0.5) * 0.025
    b_dr = 0.78 + 0.14 * d_grad + (n_dr - 0.5) * 0.025
    if theme["navi_race_stripe"]:
        # Crown/forehead checkered racing band so it reads vividly ABOVE the display bezel!
        bm, is_w = _checkered_band(xx, yy, cols=20, rows=2, v0=0.635, v1=0.725)
        pin_b = np.clip(1.0 - np.abs(yy - 0.630) * 260.0, 0.0, 1.0)
        pin_t = np.clip(1.0 - np.abs(yy - 0.730) * 260.0, 0.0, 1.0)
        cr = is_w * 0.97 + (1.0 - is_w) * 0.08
        cg = is_w * 0.96 + (1.0 - is_w) * 0.09
        cb = is_w * 0.95 + (1.0 - is_w) * 0.12
        r_dr = r_dr * (1.0 - bm) + cr * bm
        g_dr = g_dr * (1.0 - bm) + cg * bm
        b_dr = b_dr * (1.0 - bm) + cb * bm
        pin = np.maximum(pin_b, pin_t)
        r_dr = r_dr * (1.0 - pin) + 0.88 * pin
        g_dr = g_dr * (1.0 - pin) + 0.14 * pin
        b_dr = b_dr * (1.0 - pin) + 0.12 * pin
    base_dr = np.stack([r_dr, g_dr, b_dr], axis=-1)
    lib["drone_cyan"] = (
        _np_to_image(f"PBR_{theme_id}_drone_col", _rgb_to_rgba(base_dr), "sRGB"),
        _np_to_image(f"PBR_{theme_id}_drone_nrm", _height_to_normal_rgba(n_dr, 0.45), "Non-Color"),
        _np_to_image(f"PBR_{theme_id}_drone_rgh", _gray_to_rgba(0.13 + (n_dr - 0.5) * 0.06), "Non-Color"),
    )

    # 11) Stage Pedestal: Studio Dark Slate OR Kart-Track Warm Asphalt
    n_sl = _tileable_noise(S, [(6, 0.40), (18, 0.30), (64, 0.20), (160, 0.10)], seed=81)
    n_sl_g = _tileable_noise(S, [(96, 0.55), (224, 0.45)], seed=82)
    if theme["stage_kart_curb"]:
        # Dark warm kart-track asphalt with subtle tire-track sheen bands
        tire = 0.5 + 0.5 * np.sin((yy * 2.0 * math.pi * 6.0) + n_sl * 0.6)
        base_sl = np.stack([
            0.165 + (n_sl_g - 0.5) * 0.055 + (n_sl - 0.5) * 0.03 - tire * 0.015,
            0.172 + (n_sl_g - 0.5) * 0.055 + (n_sl - 0.5) * 0.03 - tire * 0.015,
            0.195 + (n_sl_g - 0.5) * 0.058 + (n_sl - 0.5) * 0.03 - tire * 0.012,
        ], axis=-1)
        h_sl = 0.45 * n_sl + 0.55 * n_sl_g
        rgh_sl = 0.58 + (1.0 - tire) * 0.14 + (n_sl_g - 0.5) * 0.08
    else:
        base_sl = np.stack([
            0.145 + (n_sl - 0.5) * 0.040 + (n_sl_g - 0.5) * 0.020,
            0.168 + (n_sl - 0.5) * 0.042 + (n_sl_g - 0.5) * 0.020,
            0.222 + (n_sl - 0.5) * 0.048 + (n_sl_g - 0.5) * 0.022,
        ], axis=-1)
        h_sl = 0.55 * n_sl + 0.45 * n_sl_g
        rgh_sl = 0.48 + (1.0 - h_sl) * 0.16
    lib["slate"] = (
        _np_to_image(f"PBR_{theme_id}_slate_col", _rgb_to_rgba(base_sl), "sRGB"),
        _np_to_image(f"PBR_{theme_id}_slate_nrm", _height_to_normal_rgba(h_sl, 1.35), "Non-Color"),
        _np_to_image(f"PBR_{theme_id}_slate_rgh", _gray_to_rgba(rgh_sl), "Non-Color"),
    )

    # 12) Optional World-1 Coffee Sleeve (Red-White Polka Dots!) & Checkered Cuff Trim
    if theme["niemand_sleeve_dots"]:
        sr = np.full((S, S), 0.86, dtype=np.float32)
        sg = np.full((S, S), 0.13, dtype=np.float32)
        sb = np.full((S, S), 0.14, dtype=np.float32)
        # Staggered crisp cream-white mushroom dots
        for r_i, cy in enumerate((0.25, 0.72)):
            cols_n = 7
            offset = 0.5 / cols_n if (r_i % 2 == 1) else 0.0
            for c_i in range(cols_n):
                cx = (c_i / cols_n + offset) % 1.0
                dx = np.minimum(np.abs(xx - cx), 1.0 - np.abs(xx - cx))
                dy = (yy - cy) * 0.55
                d = np.sqrt(dx * dx + dy * dy)
                dot = np.clip((0.056 - d) / 0.008, 0.0, 1.0)
                sr = sr * (1.0 - dot) + 0.98 * dot
                sg = sg * (1.0 - dot) + 0.96 * dot
                sb = sb * (1.0 - dot) + 0.92 * dot
        # Thin white paper sleeve rim borders
        bdr = np.clip(1.0 - np.minimum(yy, 1.0 - yy) / 0.05, 0.0, 1.0)
        sr = sr * (1.0 - bdr) + 0.97 * bdr
        sg = sg * (1.0 - bdr) + 0.95 * bdr
        sb = sb * (1.0 - bdr) + 0.92 * bdr
        n_pap = _tileable_noise(S, [(48, 0.5), (144, 0.5)], seed=93)
        lib["coffee_sleeve_w01"] = (
            _np_to_image(f"PBR_{theme_id}_sleeve_col", _rgb_to_rgba(np.stack([sr, sg, sb], axis=-1)), "sRGB"),
            _np_to_image(f"PBR_{theme_id}_sleeve_nrm", _height_to_normal_rgba(n_pap, 0.8), "Non-Color"),
            _np_to_image(f"PBR_{theme_id}_sleeve_rgh", _gray_to_rgba(0.76 + (n_pap - 0.5) * 0.12), "Non-Color"),
        )

    if theme["niemand_cuff_check"]:
        tx = np.floor(xx * 16.0).astype(np.int32)
        ty = np.floor(yy * 4.0).astype(np.int32)
        is_w = ((tx + ty) % 2 == 0).astype(np.float32)
        c_col = np.stack([
            is_w * 0.96 + (1.0 - is_w) * 0.84,
            is_w * 0.95 + (1.0 - is_w) * 0.12,
            is_w * 0.92 + (1.0 - is_w) * 0.14,
        ], axis=-1)
        lib["cuff_check_w01"] = (
            _np_to_image(f"PBR_{theme_id}_cuff_col", _rgb_to_rgba(c_col), "sRGB"),
            lib["terry"][1],
            lib["terry"][2],
        )

    return lib


# ---------------------------------------------------------------------------
# Pure-Python 512×512 Decal & Skin Rasterizers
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
    d1 = sign(px, py, ax, ay, bx, by)
    d2 = sign(px, py, bx, by, cx, cy)
    d3 = sign(px, py, cx, cy, ax, ay)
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


def build_navibot_face_image(name="TEX_navibot_face"):
    w, h = 512, 384
    img, buf = make_rgba_image(name, w, h, fill=(0.016, 0.034, 0.068, 1.0))
    yy, xx = np.meshgrid(np.arange(h), np.arange(w), indexing="ij")
    r = np.hypot((xx - w * 0.5) / (w * 0.52), (yy - h * 0.5) / (h * 0.52))
    g = np.clip((1.0 - r) ** 2 * 0.16, 0, 1)
    buf[:, :, 0] += g * 0.08
    buf[:, :, 1] += g * 0.58
    buf[:, :, 2] += g * 0.90
    scan = 0.93 + 0.07 * np.sin(yy * 0.65)
    buf[:, :, :3] *= scan[:, :, None]

    glow = (0.12, 0.88, 1.0, 0.36)
    cyan = (0.58, 0.98, 1.0, 1.0)
    draw_ellipse(buf, w, h, 162, 224, 56, 48, glow, angle=0.06)
    draw_ellipse(buf, w, h, 162, 224, 36, 30, cyan, angle=0.06)
    draw_ellipse(buf, w, h, 162, 250, 48, 22, (0.016, 0.034, 0.068, 1.0), angle=-0.12)
    draw_segment(buf, w, h, 120, 268, 206, 282, 10, glow)
    draw_segment(buf, w, h, 120, 268, 206, 282, 5.5, cyan)
    draw_segment(buf, w, h, 304, 220, 348, 254, 14, glow)
    draw_segment(buf, w, h, 348, 254, 392, 220, 14, glow)
    draw_segment(buf, w, h, 304, 220, 348, 254, 8.5, cyan)
    draw_segment(buf, w, h, 348, 254, 392, 220, 8.5, cyan)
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


def build_thermos_warning_image(name="TEX_thermos_warn"):
    w, h = 256, 256
    img, buf = make_rgba_image(name, w, h, fill=(0.0, 0.0, 0.0, 0.0))
    ax, ay, bx, by, cx, cy = 128, 226, 228, 42, 28, 42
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
    red = (0.86, 0.08, 0.08, 1.0)
    draw_segment(buf, w, h, ax, ay - 6, bx - 8, by + 6, 10, red)
    draw_segment(buf, w, h, bx - 8, by + 6, cx + 8, cy + 6, 10, red)
    draw_segment(buf, w, h, cx + 8, cy + 6, ax, ay - 6, 10, red)
    blk = (0.05, 0.05, 0.06, 1.0)
    draw_segment(buf, w, h, 128, 168, 128, 108, 12, blk)
    draw_circle(buf, w, h, 128, 76, 13, blk)
    return finalize_image(img, buf)


def build_lootbox_tag_image(name="TEX_lootbox_tag"):
    w, h = 256, 384
    img, buf = make_rgba_image(name, w, h, fill=(0.92, 0.85, 0.69, 1.0))
    n = _tileable_noise(256, [(6, 0.5), (24, 0.5)], seed=91)
    buf[:, :, :3] -= (0.5 - np.pad(n, ((0, 128), (0, 0)), mode="reflect"))[:, :, None] * 0.07
    for y in range(h):
        for x in range(w):
            if x < 10 or x > w - 11 or y < 10 or y > h - 11:
                blend_px(buf, w, h, x, y, 0.62, 0.52, 0.36, 0.65)
    draw_circle(buf, w, h, 128, 330, 23, (0.45, 0.34, 0.20, 1.0))
    draw_circle(buf, w, h, 128, 330, 13, (0.10, 0.08, 0.12, 1.0))
    draw_text(buf, w, h, "99,99", 128, 200, 6, (0.14, 0.10, 0.08, 1.0))
    draw_text(buf, w, h, "€", 128, 118, 9, (0.76, 0.10, 0.10, 1.0))
    return finalize_image(img, buf)


def build_cap_n_badge_image(name="TEX_w01_cap_n"):
    """256×256 crisp circular transparent-edge white emblem with burgundy ring & bold bright-red 'N'."""
    S = 256
    img, buf = make_rgba_image(name, S, S, fill=(0.0, 0.0, 0.0, 0.0))
    # Circular white badge mask + burgundy inner border ring (ZERO square corners!)
    for y in range(S):
        for x in range(S):
            d = math.hypot(x - 128.0, y - 128.0)
            if d <= 122.0:
                a_bg = 1.0 if d <= 120.0 else max(0.0, (122.0 - d) / 2.0)
                blend_px(buf, S, S, x, y, 0.98, 0.96, 0.93, a_bg)
            if 102.0 <= d <= 116.0:
                a = 1.0 if 104.0 <= d <= 114.0 else max(0.0, 1.0 - min(abs(d - 104.0), abs(d - 114.0)) / 2.0)
                blend_px(buf, S, S, x, y, 0.72, 0.06, 0.08, a)
    # Bold Nintendo-style red 'N' drawn via anti-aliased thick segments
    red = (0.88, 0.06, 0.06, 1.0)
    dark = (0.45, 0.02, 0.03, 0.45)
    for (x0, y0, x1, y1, th) in (
        (82, 68, 82, 188, 17),
        (174, 68, 174, 188, 17),
        (84, 184, 172, 72, 15.5),
    ):
        draw_segment(buf, S, S, x0 + 4, y0 - 4, x1 + 4, y1 - 4, th, dark)
    draw_segment(buf, S, S, 82, 68, 82, 188, 16.5, red)
    draw_segment(buf, S, S, 174, 68, 174, 188, 16.5, red)
    draw_segment(buf, S, S, 84, 184, 172, 72, 15.0, red)
    draw_segment(buf, S, S, 68, 66, 98, 66, 6.5, red)
    draw_segment(buf, S, S, 158, 190, 188, 190, 6.5, red)
    return finalize_image(img, buf)


def build_niemand_skin_maps(prefix="TEX_niemand_skin", style_mode="book_comic"):
    """512×512 Book-1–3 skin + subtle cheek/jaw contour + clearly visible groomed 3-day stubble!"""
    S = 512
    yy, xx = np.meshgrid(np.arange(S, dtype=np.float32), np.arange(S, dtype=np.float32), indexing="ij")
    n_lo = _tileable_noise(S, [(8, 0.5), (24, 0.35), (64, 0.15)], seed=77)
    n_pore = _tileable_noise(S, [(96, 0.55), (224, 0.45)], seed=79)

    # Slightly livelier sunlit peach in w01_nintendo; classic clean illustration tone in book_comic
    if style_mode == "w01_nintendo":
        r = np.full((S, S), 0.905, dtype=np.float32) + (n_lo - 0.5) * 0.028 + (n_pore - 0.5) * 0.014
        g = np.full((S, S), 0.700, dtype=np.float32) + (n_lo - 0.5) * 0.024 + (n_pore - 0.5) * 0.011
        b = np.full((S, S), 0.552, dtype=np.float32) + (n_lo - 0.5) * 0.020 + (n_pore - 0.5) * 0.010
    else:
        r = np.full((S, S), 0.892, dtype=np.float32) + (n_lo - 0.5) * 0.028 + (n_pore - 0.5) * 0.014
        g = np.full((S, S), 0.692, dtype=np.float32) + (n_lo - 0.5) * 0.024 + (n_pore - 0.5) * 0.011
        b = np.full((S, S), 0.548, dtype=np.float32) + (n_lo - 0.5) * 0.020 + (n_pore - 0.5) * 0.010

    # Soft cheek warmth & subtle cheekbone/nose contour matching niemand-sheet.png
    blush_l = np.exp(-(((xx - 196.0) / 48.0) ** 2 + ((yy - 252.0) / 34.0) ** 2))
    blush_r = np.exp(-(((xx - 316.0) / 48.0) ** 2 + ((yy - 252.0) / 34.0) ** 2))
    blush_nose = np.exp(-(((xx - 256.0) / 24.0) ** 2 + ((yy - 246.0) / 20.0) ** 2))
    blush = np.clip(blush_l * 0.14 + blush_r * 0.14 + blush_nose * 0.10, 0.0, 0.22)
    r = r * (1.0 - blush) + 0.89 * blush
    g = g * (1.0 - blush) + 0.49 * blush
    b = b * (1.0 - blush) + 0.40 * blush

    # Subtle comic cheek hollow & under-brow depth
    hollow_l = np.exp(-(((xx - 178.0) / 24.0) ** 2 + ((yy - 216.0) / 44.0) ** 2))
    hollow_r = np.exp(-(((xx - 334.0) / 24.0) ** 2 + ((yy - 216.0) / 44.0) ** 2))
    sock_l = np.exp(-(((xx - 220.0) / 32.0) ** 2 + ((yy - 294.0) / 20.0) ** 2))
    sock_r = np.exp(-(((xx - 292.0) / 32.0) ** 2 + ((yy - 294.0) / 20.0) ** 2))
    contour = (hollow_l + hollow_r) * 0.065 + (sock_l + sock_r) * 0.085
    r -= contour * 0.45
    g -= contour * 0.62
    b -= contour * 0.58

    # Prominent, crisp groomed Pixar 3-day beard & mustache stubble (matches niemand-3d-perspektive.webp!)
    rng = np.random.default_rng(78)
    stipple = rng.random((S, S)).astype(np.float32)
    n_beard = _tileable_noise(S, [(32, 0.45), (96, 0.55)], seed=83)
    # Sharper yet softly feathered upper cheek beard contour line around yy ≈ 224
    jaw_band = np.clip((224.0 - yy) / 26.0, 0.0, 1.0) * np.clip((yy - 52.0) / 30.0, 0.0, 1.0)
    jaw_w = np.clip(1.0 - (np.abs(xx - 256.0) / 148.0) ** 2.8, 0.0, 1.0)
    jaw_mask = jaw_band * jaw_w
    # Upper-lip mustache stubble + small under-lip soul-patch shadow
    lip_mask = np.clip(1.0 - np.hypot((xx - 256.0) / 58.0, (yy - 216.0) / 18.0), 0.0, 1.0) ** 1.05
    soul_patch = np.exp(-(((xx - 256.0) / 18.0) ** 2 + ((yy - 168.0) / 16.0) ** 2)) * 0.55
    # Clean narrow gap right over lips so sculpted lips read cleanly!
    mouth_clear = 1.0 - 0.90 * np.exp(-(((xx - 256.0) / 38.0) ** 2 + ((yy - 196.0) / 14.0) ** 2))
    beard_env = np.clip(np.maximum(np.maximum(jaw_mask, lip_mask * 0.90), soul_patch) * mouth_clear, 0.0, 1.0)
    hair_dots = np.clip((stipple * 0.64 + n_beard * 0.36 - 0.24) / 0.52, 0.0, 1.0)
    stubble = beard_env * (0.48 + 0.52 * hair_dots) * 0.48
    r = r * (1.0 - stubble) + 0.20 * stubble
    g = g * (1.0 - stubble) + 0.135 * stubble
    b = b * (1.0 - stubble) + 0.102 * stubble

    col_img = _np_to_image(f"{prefix}_col", _rgb_to_rgba(np.stack([r, g, b], axis=-1)), "sRGB")
    rgh = 0.50 + (1.0 - n_pore) * 0.08 + beard_env * 0.10
    rgh_img = _np_to_image(f"{prefix}_rgh", _gray_to_rgba(rgh), "Non-Color")
    nrm_h = n_pore * 0.30 - stubble * 0.65
    nrm_img = _np_to_image(f"{prefix}_nrm", _height_to_normal_rgba(nrm_h, 0.85), "Non-Color")
    return (col_img, nrm_img, rgh_img)


def add_inverted_hull_outline(target_obj, thickness, mat_ink, col, parent):
    """Clean single-sided inverted-hull comic ink silhouette outline (zero shadow acne!)."""
    if target_obj is None or target_obj.type != "MESH" or not target_obj.data:
        return None
    bm = bmesh.new()
    bm.from_mesh(target_obj.data)
    bm.normal_update()
    # Displace along smooth vertex normals
    for v in bm.verts:
        v.co = v.co + v.normal * thickness
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"{target_obj.name}_outline")
    bm.to_mesh(mesh)
    bm.free()
    out_obj = bpy.data.objects.new(f"{target_obj.name}_outline", mesh)
    out_obj.location = target_obj.location.copy()
    out_obj.rotation_euler = target_obj.rotation_euler.copy()
    out_obj.scale = target_obj.scale.copy()
    out_obj.visible_shadow = False
    link_to_col(out_obj, col)
    if out_obj.data.materials:
        out_obj.data.materials[0] = mat_ink
    else:
        out_obj.data.materials.append(mat_ink)
    set_smooth(out_obj)
    if parent:
        parent_keep_local(out_obj, parent)
    return out_obj


# ---------------------------------------------------------------------------
# Material Factory (Blender 5.3 Safe — Sheen, Subsurface, WebP-ready PBR!)
# ---------------------------------------------------------------------------
def make_mat(
    name,
    color=(0.8, 0.8, 0.8),
    roughness=0.55,
    metallic=0.0,
    emission=None,
    emission_strength=0.0,
    coat=0.0,
    alpha=1.0,
    sheen=0.0,
    sheen_roughness=0.55,
    sheen_tint=(1.0, 0.90, 0.88),
    subsurface=0.0,
    pbr_set=None,
    normal_strength=0.45,
    image=None,
    alpha_clip_img=False,
    emission_image=False,
):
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
    if sheen > 0.0 and "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = sheen
        if "Sheen Roughness" in bsdf.inputs:
            bsdf.inputs["Sheen Roughness"].default_value = sheen_roughness
        if "Sheen Tint" in bsdf.inputs:
            sock = bsdf.inputs["Sheen Tint"]
            if sock.type == "RGBA":
                sock.default_value = (sheen_tint[0], sheen_tint[1], sheen_tint[2], 1.0)
            else:
                sock.default_value = sum(sheen_tint) / 3.0
    if subsurface > 0.0 and "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = subsurface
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


def assign_mat(obj, mat, uv_mode="box", uv_scale=2.2):
    if obj.data.materials:
        obj.data.materials[0] = mat
    else:
        obj.data.materials.append(mat)
    if uv_mode == "box" and uv_scale is not None:
        apply_box_uv(obj, scale=uv_scale)
    elif uv_mode == "cyl_z":
        apply_cylindrical_uv(obj, axis="Z", scale_u=uv_scale if uv_scale else 1.0, scale_v=1.0)
    elif uv_mode == "cyl_x":
        apply_cylindrical_uv(obj, axis="X", scale_u=uv_scale if uv_scale else 1.0, scale_v=1.0)


# ---------------------------------------------------------------------------
# Geometry Helpers (seamless cylindrical UVs, pure-bmesh swept tubes!)
# ---------------------------------------------------------------------------
def create_folded_lathe(
    name,
    profile,
    segments,
    mat,
    col,
    parent=None,
    fold_fn=None,
    scale_xy=(1.0, 1.0),
    uv_repeat=(1.0, 1.0),
):
    """Lathe mesh with exact per-loop cylindrical UVs (ZERO wrap seams!)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()
    z_vals = [z for _, z in profile]
    z_min = min(z_vals)
    z_span = max(max(z_vals) - z_min, 1e-4)
    u_rep, v_rep = uv_repeat

    rings = []
    ring_vs = []
    for r, z in profile:
        v_coord = ((z - z_min) / z_span) * v_rep
        ring_vs.append(v_coord)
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
        va, vb = ring_vs[k], ring_vs[k + 1]
        if len(a) == 1 and len(b) > 1:
            for i in range(segments):
                ni = (i + 1) % segments
                u0 = (i / segments) * u_rep
                u1 = ((i + 1) / segments) * u_rep
                f = bm.faces.new((a[0], b[ni], b[i]))
                f.loops[0][uv_layer].uv = ((u0 + u1) * 0.5, va)
                f.loops[1][uv_layer].uv = (u1, vb)
                f.loops[2][uv_layer].uv = (u0, vb)
        elif len(a) > 1 and len(b) == 1:
            for i in range(segments):
                ni = (i + 1) % segments
                u0 = (i / segments) * u_rep
                u1 = ((i + 1) / segments) * u_rep
                f = bm.faces.new((a[i], a[ni], b[0]))
                f.loops[0][uv_layer].uv = (u0, va)
                f.loops[1][uv_layer].uv = (u1, va)
                f.loops[2][uv_layer].uv = ((u0 + u1) * 0.5, vb)
        elif len(a) > 1 and len(b) > 1:
            for i in range(segments):
                ni = (i + 1) % segments
                u0 = (i / segments) * u_rep
                u1 = ((i + 1) / segments) * u_rep
                f = bm.faces.new((a[i], a[ni], b[ni], b[i]))
                f.loops[0][uv_layer].uv = (u0, va)
                f.loops[1][uv_layer].uv = (u1, va)
                f.loops[2][uv_layer].uv = (u1, vb)
                f.loops[3][uv_layer].uv = (u0, vb)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    link_to_col(obj, col)
    assign_mat(obj, mat, uv_mode=None, uv_scale=None)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def _catmull_rom_sample(points, radii, samples_per_seg=6):
    pts = [Vector(p) for p in points]
    rads = list(radii) if radii else [1.0] * len(pts)
    if len(pts) < 2:
        return pts, rads
    if len(pts) == 2:
        out_p, out_r = [], []
        for s in range(samples_per_seg + 1):
            t = s / samples_per_seg
            out_p.append(pts[0].lerp(pts[1], t))
            out_r.append(rads[0] * (1.0 - t) + rads[1] * t)
        return out_p, out_r

    out_p, out_r = [], []
    n = len(pts)
    for i in range(n - 1):
        p0 = pts[max(0, i - 1)]
        p1 = pts[i]
        p2 = pts[i + 1]
        p3 = pts[min(n - 1, i + 2)]
        r0 = rads[max(0, i - 1)]
        r1 = rads[i]
        r2 = rads[i + 1]
        r3 = rads[min(n - 1, i + 2)]
        steps = samples_per_seg if i < n - 2 else samples_per_seg + 1
        for s in range(steps):
            t = s / samples_per_seg
            t2 = t * t
            t3 = t2 * t
            p = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            r = 0.5 * (
                (2.0 * r1)
                + (-r0 + r2) * t
                + (2.0 * r0 - 5.0 * r1 + 4.0 * r2 - r3) * t2
                + (-r0 + 3.0 * r1 - 3.0 * r2 + r3) * t3
            )
            out_p.append(p)
            out_r.append(max(r, 0.05))
    return out_p, out_r


def add_tapered_tube(
    name,
    points,
    base_radius,
    radii,
    mat,
    col,
    parent=None,
    bevel_res=10,
    samples_per_seg=6,
    scale_flat=None,
    uv_scale=(1.0, 1.5),
):
    """Pure-bmesh smooth Catmull-Rom swept tube with exact seamless UVs along length!"""
    pts, rads = _catmull_rom_sample(points, radii, samples_per_seg=samples_per_seg)
    segs = max(8, bevel_res)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()

    # Compute cumulative arc length for clean V coordinates
    arc = [0.0]
    for i in range(1, len(pts)):
        arc.append(arc[-1] + (pts[i] - pts[i - 1]).length)
    total_len = max(arc[-1], 1e-4)

    rings = []
    ring_vs = []
    prev_n = None
    for i, (p, r_mult) in enumerate(zip(pts, rads)):
        if i == 0:
            tang = (pts[1] - pts[0]).normalized()
        elif i == len(pts) - 1:
            tang = (pts[-1] - pts[-2]).normalized()
        else:
            tang = (pts[i + 1] - pts[i - 1]).normalized()
        if tang.length < 1e-5:
            tang = Vector((0, 0, 1))
        if prev_n is None:
            ref = Vector((0, 1, 0)) if abs(tang.y) < 0.9 else Vector((1, 0, 0))
            norm = tang.cross(ref).normalized()
        else:
            proj = prev_n - tang * prev_n.dot(tang)
            if proj.length < 1e-5:
                ref = Vector((0, 1, 0)) if abs(tang.y) < 0.9 else Vector((1, 0, 0))
                norm = tang.cross(ref).normalized()
            else:
                norm = proj.normalized()
        prev_n = norm
        bino = tang.cross(norm).normalized()
        r = base_radius * r_mult
        ring = []
        for s in range(segs):
            ang = (2.0 * math.pi * s) / segs
            offset = (norm * math.cos(ang) + bino * math.sin(ang)) * r
            if scale_flat is not None:
                offset = Vector((offset.x * scale_flat[0], offset.y * scale_flat[1], offset.z * scale_flat[2]))
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)
        ring_vs.append((arc[i] / total_len) * uv_scale[1])

    u_rep = uv_scale[0]
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        va, vb = ring_vs[i], ring_vs[i + 1]
        for s in range(segs):
            ns = (s + 1) % segs
            u0 = (s / segs) * u_rep
            u1 = ((s + 1) / segs) * u_rep
            f = bm.faces.new((a[s], a[ns], b[ns], b[s]))
            f.loops[0][uv_layer].uv = (u0, va)
            f.loops[1][uv_layer].uv = (u1, va)
            f.loops[2][uv_layer].uv = (u1, vb)
            f.loops[3][uv_layer].uv = (u0, vb)

    # Smooth rounded caps on both ends
    c_start = bm.verts.new(pts[0] - (pts[1] - pts[0]).normalized() * (base_radius * rads[0] * 0.35))
    for s in range(segs):
        ns = (s + 1) % segs
        f = bm.faces.new((c_start, rings[0][ns], rings[0][s]))
        for lp in f.loops:
            lp[uv_layer].uv = (0.5, 0.0)
    c_end = bm.verts.new(pts[-1] + (pts[-1] - pts[-2]).normalized() * (base_radius * rads[-1] * 0.35))
    for s in range(segs):
        ns = (s + 1) % segs
        f = bm.faces.new((rings[-1][s], rings[-1][ns], c_end))
        for lp in f.loops:
            lp[uv_layer].uv = (0.5, uv_scale[1])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    link_to_col(obj, col)
    assign_mat(obj, mat, uv_mode=None, uv_scale=None)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_uv_sphere(name, radius, loc, scale, mat, col, parent=None, segs=28, rings=18, uv_mode="box", uv_scale=2.4):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    link_to_col(obj, col)
    if uv_mode == "spherical":
        assign_mat(obj, mat, uv_mode=None, uv_scale=None)
        apply_spherical_uv(obj, center=(0.0, 0.0, 0.0), front_neg_y=True)
    else:
        assign_mat(obj, mat, uv_mode=uv_mode, uv_scale=uv_scale)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_box(name, size, loc, rot, mat, col, parent=None, bevel=0.018, uv_scale=2.2):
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
    assign_mat(obj, mat, uv_mode="box" if uv_scale is not None else None, uv_scale=uv_scale)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_cyl(name, r1, r2, depth, loc, rot, mat, col, parent=None, verts=24, bevel=0.0, uv_mode="cyl_z", uv_scale=1.0):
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
    assign_mat(obj, mat, uv_mode=uv_mode if uv_scale is not None else None, uv_scale=uv_scale)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_torus(name, major_r, minor_r, loc, rot, mat, col, parent=None, major_seg=32, minor_seg=12, scale=(1, 1, 1), uv_scale=2.2):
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
    assign_mat(obj, mat, uv_mode="box" if uv_scale is not None else None, uv_scale=uv_scale)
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
    assign_mat(obj, mat, uv_mode=None, uv_scale=None)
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
        cols_v.append((
            bm.verts.new((radius * math.cos(ang), radius * math.sin(ang), z0)),
            bm.verts.new((radius * math.cos(ang), radius * math.sin(ang), z1)),
            u,
        ))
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
    assign_mat(obj, mat, uv_mode=None, uv_scale=None)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_star_3d(name, outer_r, inner_r, thickness, loc, rot, mat, col, parent=None):
    """Crisp beveled 3D 5-pointed Super Star for World-1 Navi-Bot."""
    bm = bmesh.new()
    front_ring = []
    back_ring = []
    for i in range(10):
        ang = math.pi * 0.5 + i * (math.pi / 5.0)
        rad = outer_r if (i % 2 == 0) else inner_r
        px, pz = rad * math.cos(ang), rad * math.sin(ang)
        front_ring.append(bm.verts.new((px, -thickness * 0.35, pz)))
        back_ring.append(bm.verts.new((px, thickness * 0.35, pz)))
    cf = bm.verts.new((0.0, -thickness * 0.9, 0.0))
    cb = bm.verts.new((0.0, thickness * 0.9, 0.0))
    for i in range(10):
        ni = (i + 1) % 10
        bm.faces.new((cf, front_ring[i], front_ring[ni]))
        bm.faces.new((cb, back_ring[ni], back_ring[i]))
        bm.faces.new((front_ring[i], back_ring[i], back_ring[ni], front_ring[ni]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    link_to_col(obj, col)
    assign_mat(obj, mat, uv_mode="box", uv_scale=4.0)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def add_sculpted_hand(name, wrist_pos, palm_rot, curl, mat_skin, col, parent, finger_scale=1.0, side="L"):
    hand = bpy.data.objects.new(name, None)
    hand.location = wrist_pos
    hand.rotation_euler = palm_rot
    link_to_col(hand, col)
    parent_keep_local(hand, parent)
    sgn = 1.0 if side == "L" else -1.0
    add_box(f"{name}_palm", (0.068 * finger_scale, 0.036 * finger_scale, 0.072 * finger_scale), (0, 0, -0.025), (0, 0, 0), mat_skin, col, hand, bevel=0.014, uv_scale=None)
    # Ordered from index (thumb side +0.026*sgn) to pinky (-0.026*sgn), curling toward palm (-Y)
    finger_layout = [
        (0.026 * sgn, 0.052, 0.88),   # Index
        (0.009 * sgn, 0.058, 0.94),   # Middle
        (-0.009 * sgn, 0.054, 1.00),  # Ring
        (-0.026 * sgn, 0.044, 1.08),  # Pinky
    ]
    for idx, (fx, flen_b, c_mult) in enumerate(finger_layout):
        flen = flen_b * finger_scale
        ang = curl * c_mult
        add_tapered_tube(
            f"{name}_f{idx}",
            [
                (fx * finger_scale, 0.0, -0.052 * finger_scale),
                (fx * finger_scale, -math.sin(ang) * flen * 0.55, -0.052 * finger_scale - math.cos(ang) * flen * 0.55),
                (fx * finger_scale, -math.sin(ang * 1.45) * flen, -0.052 * finger_scale - math.cos(ang * 1.45) * flen),
            ],
            0.0095 * finger_scale,
            [1.05, 0.92, 0.72],
            mat_skin,
            col,
            hand,
            bevel_res=10,
            samples_per_seg=4,
            uv_scale=(1.0, 1.0),
        )
    add_tapered_tube(
        f"{name}_thumb",
        [
            (0.032 * sgn * finger_scale, -0.005, -0.018),
            (0.042 * sgn * finger_scale, -0.017, -0.038),
            (0.036 * sgn * finger_scale, -0.028, -0.056),
        ],
        0.0098 * finger_scale,
        [1.12, 0.96, 0.78],
        mat_skin,
        col,
        hand,
        bevel_res=10,
        samples_per_seg=4,
        uv_scale=(1.0, 1.0),
    )
    return hand


def add_cup_gripping_hand(name, cup_loc, mat_skin, col, root, knuckle_mat=None, finger_scale=1.0, cup_r=0.046):
    """Sculpted left hand (bare skin OR glove) wrapping 4 fingers cleanly across FRONT (-Y) of cup!"""
    cx, cy, cz = cup_loc
    hand = bpy.data.objects.new(name, None)
    link_to_col(hand, col)
    parent_keep_local(hand, root)
    kmat = knuckle_mat if knuckle_mat is not None else mat_skin

    palm_r = cup_r + 0.008 * finger_scale
    add_box(
        f"{name}_palm",
        (0.025 * finger_scale, 0.056 * finger_scale, 0.066 * finger_scale),
        (cx + palm_r, cy + 0.002, cz - 0.003),
        (0.04, 0.0, -0.08),
        mat_skin,
        col,
        hand,
        bevel=0.011 * finger_scale,
        uv_scale=None,
    )
    add_tapered_tube(
        f"{name}_knuckles",
        [
            (cx + palm_r, cy - 0.008, cz + 0.024 * finger_scale),
            (cx + palm_r + 0.002, cy - 0.007, cz + 0.007 * finger_scale),
            (cx + palm_r + 0.001, cy - 0.006, cz - 0.009 * finger_scale),
            (cx + palm_r - 0.001, cy - 0.004, cz - 0.024 * finger_scale),
        ],
        0.0108 * finger_scale,
        [0.95, 1.05, 1.02, 0.88],
        kmat,
        col,
        hand,
        bevel_res=10,
        samples_per_seg=3,
        uv_scale=(1.0, 1.0),
    )

    finger_specs = [
        ("index",  cz + 0.023 * finger_scale, -1.96, 0.0086 * finger_scale),
        ("middle", cz + 0.007 * finger_scale, -2.02, 0.0088 * finger_scale),
        ("ring",   cz - 0.009 * finger_scale, -1.88, 0.0082 * finger_scale),
        ("pinky",  cz - 0.024 * finger_scale, -1.66, 0.0074 * finger_scale),
    ]
    for fname, fz, th_end, base_r in finger_specs:
        thetas = np.linspace(-0.08, th_end, 6)
        radii_cyl = [cup_r + d for d in (0.0095, 0.0090, 0.0082, 0.0076, 0.0070, 0.0064)]
        pts = [(cx + rc * math.cos(th), cy + rc * math.sin(th), fz - idx * 0.0007) for idx, (th, rc) in enumerate(zip(thetas, radii_cyl))]
        add_tapered_tube(
            f"{name}_{fname}",
            pts,
            base_r,
            [1.06, 1.00, 0.96, 0.92, 0.84, 0.68],
            mat_skin,
            col,
            hand,
            bevel_res=10,
            samples_per_seg=4,
            uv_scale=(1.0, 1.0),
        )

    th_r = cup_r + 0.0075
    thumb_pts = [
        (cx + palm_r - 0.004, cy + 0.018, cz + 0.013),
        (cx + th_r * math.cos(0.45), cy + th_r * math.sin(0.45), cz + 0.020),
        (cx + th_r * math.cos(0.86), cy + th_r * math.sin(0.86), cz + 0.030),
        (cx + (th_r - 0.001) * math.cos(1.24), cy + (th_r - 0.001) * math.sin(1.24), cz + 0.038),
        (cx + (th_r - 0.002) * math.cos(1.56), cy + (th_r - 0.002) * math.sin(1.56), cz + 0.041),
    ]
    add_tapered_tube(
        f"{name}_thumb",
        thumb_pts,
        0.0100 * finger_scale,
        [1.15, 1.02, 0.96, 0.88, 0.72],
        mat_skin,
        col,
        hand,
        bevel_res=10,
        samples_per_seg=4,
        uv_scale=(1.0, 1.0),
    )
    return hand


def add_coffee_cup(col, root, cup_loc, mat_cup, mat_sleeve, mat_lid, mat_sip, tilt=(0.03, -0.02, 0.0), scale_r=1.0, height=0.135):
    """Reusable sleek white to-go coffee cup + sleeve + lid + sipping hole (returns cup obj for outline)."""
    cup = add_cyl("HN_coffee_cup", 0.031 * scale_r, 0.044 * scale_r, height, cup_loc, tilt, mat_cup, col, root, 32, bevel=0.003, uv_mode="cyl_z", uv_scale=1.0)
    add_cyl("HN_coffee_sleeve", 0.037 * scale_r, 0.043 * scale_r, height * 0.48, (cup_loc[0], cup_loc[1], cup_loc[2] - 0.002), tilt, mat_sleeve, col, root, 32, bevel=0.002, uv_mode="cyl_z", uv_scale=1.0)
    add_cyl("HN_coffee_lid_rim", 0.048 * scale_r, 0.048 * scale_r, 0.016, (cup_loc[0] + 0.001, cup_loc[1] - 0.002, cup_loc[2] + height * 0.525), tilt, mat_lid, col, root, 32, bevel=0.003, uv_scale=None)
    add_cyl("HN_coffee_lid_top", 0.042 * scale_r, 0.038 * scale_r, 0.016, (cup_loc[0] + 0.002, cup_loc[1] - 0.002, cup_loc[2] + height * 0.625), tilt, mat_lid, col, root, 32, bevel=0.003, uv_scale=None)
    add_box("HN_coffee_sip", (0.015, 0.008, 0.005), (cup_loc[0] + 0.002, cup_loc[1] - 0.029 * scale_r, cup_loc[2] + height * 0.688), tilt, mat_sip, col, root, bevel=0.001, uv_scale=None)
    return cup


def _add_trapezoid_lens(name, hw_top, hw_bot, hh, thick, loc, rot, mat, col, parent, bevel=0.004):
    """Authentic beveled trapezoidal Wayfarer sunglass lens/frame shape (matches niemand-sheet.png!)."""
    bm = bmesh.new()
    ht, hb, h, d = hw_top, hw_bot, hh, thick * 0.5
    # 8 rounded-trapezoid silhouette points around front/back
    prof = [
        (-ht, h * 0.92), (-ht * 0.85, h), (ht * 0.85, h), (ht, h * 0.92),
        (hb, -h * 0.65), (hb * 0.68, -h), (-hb * 0.68, -h), (-hb, -h * 0.65),
    ]
    vf = [bm.verts.new((px, -d, pz)) for px, pz in prof]
    vb = [bm.verts.new((px, d, pz)) for px, pz in prof]
    bm.faces.new(vf)
    bm.faces.new(list(reversed(vb)))
    n = len(prof)
    for i in range(n):
        ni = (i + 1) % n
        bm.faces.new((vf[i], vb[i], vb[ni], vf[ni]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    link_to_col(obj, col)
    assign_mat(obj, mat, uv_mode=None, uv_scale=None)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def build_niemand_book_head(col, root, pbr, theme_id="default", style_mode="book_comic", head_z=1.630):
    """Authentic Book-1–3 angular male head, clear 3-day beard, Wayfarer shades & fitted swept hair!"""
    is_w01 = style_mode == "w01_nintendo"
    skin_maps = build_niemand_skin_maps(f"TEX_{theme_id}_niemand_skin", style_mode=style_mode)
    mat_skin = make_mat("MAT_niemand_skin", pbr_set=skin_maps, normal_strength=0.18, coat=0.10 if is_w01 else 0.03, subsurface=0.20 if is_w01 else 0.16)
    mat_skin_plain = make_mat("MAT_niemand_skin_plain", (0.76, 0.45, 0.30) if is_w01 else (0.74, 0.44, 0.29), roughness=0.50 if is_w01 else 0.62, coat=0.10 if is_w01 else 0.02, subsurface=0.20 if is_w01 else 0.18)
    mat_hair = make_mat("MAT_niemand_hair", pbr_set=pbr["niemand_hair"], normal_strength=0.22, coat=0.30 if is_w01 else 0.14)
    mat_glass_frame = make_mat("MAT_sunglass_frame", (0.020, 0.022, 0.026), roughness=0.22 if is_w01 else 0.32, coat=0.80 if is_w01 else 0.45)
    mat_glass_lens = make_mat("MAT_sunglass_lens", (0.012, 0.015, 0.020), roughness=0.05, metallic=0.45, coat=1.0)
    mat_chrome = make_mat("MAT_niemand_rivet", pbr_set=pbr["brushed_steel"], metallic=0.95, roughness=0.18, normal_strength=0.06)
    mat_lip = make_mat("MAT_niemand_lip", (0.36, 0.21, 0.17), roughness=0.72, coat=0.02, subsurface=0.05)
    mat_mouth = make_mat("MAT_niemand_mouth", (0.20, 0.10, 0.08), roughness=0.78)

    # High-res Pixar angular lean adult male cranium & jaw (matches niemand-3d-perspektive.webp!)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=36, radius=0.108)
    uv_layer = bm.loops.layers.uv.verify()

    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        x *= 0.88   # Slim masculine width
        y *= 1.04   # Natural adult depth
        z *= 1.18   # ~0.255m crown-to-chin height
        front = max(0.0, -y / 0.11)
        side_mask = math.exp(-(((z + 0.015) / 0.055) ** 2)) * (abs(x) / 0.095)
        # Flat slightly squared forehead above brow
        if z > 0.035 and y < 0:
            y += 0.009 * front * min(1.0, (z - 0.035) / 0.07)
        # Defined cheek planes & cheekbones
        cheek = math.exp(-(((abs(x) - 0.058) / 0.022) ** 2)) * math.exp(-(((z + 0.008) / 0.026) ** 2))
        y -= 0.012 * front * cheek
        x += (1.0 if x > 0 else -1.0) * 0.0045 * cheek
        # Flatten side cheeks slightly for sculpted Pixar planes
        if z < 0.010 and z > -0.068:
            x *= 1.0 - 0.05 * min(1.0, side_mask)
        # Soft distinct brow ridge
        brow = math.exp(-(((z - 0.038) / 0.015) ** 2)) * math.exp(-((x / 0.076) ** 2))
        y -= 0.012 * front * brow
        # Angular masculine jawline with distinct jaw corner & squared chin!
        if z < -0.014:
            t = min(1.0, (-z - 0.014) / 0.112)
            jaw_corner = math.exp(-(((t - 0.38) / 0.20) ** 2)) * 0.0075
            x = x * (1.0 - 0.20 * (t ** 1.15)) + (1.0 if x > 0 else -1.0) * jaw_corner * (abs(x) / 0.06 if abs(x) > 0.001 else 0.0)
            if y < 0:
                chin_bump = math.exp(-((x / 0.042) ** 2)) * math.exp(-(((t - 0.86) / 0.24) ** 2))
                y -= 0.017 * front * chin_bump
            else:
                y -= 0.011 * t * (1.0 - front)
            if z < -0.112:
                z = -0.112 + (z + 0.112) * 0.30
        v.co = Vector((x, y - 0.006, z + head_z))

    # Front-centered cylindrical/spherical UVs so 3-day stubble wraps around cheeks & jaw!
    for f in bm.faces:
        us, vs = [], []
        for loop in f.loops:
            co = loop.vert.co
            dx, dy, dz = co.x, co.y + 0.006, co.z - head_z
            lon = math.atan2(dx, -dy)
            us.append(0.5 + lon / (math.pi * 2.0))
            vs.append(0.5 + dz / 0.265)
        if max(us) - min(us) > 0.5:
            us = [u + 1.0 if u < 0.5 else u for u in us]
        for loop, u, v_uv in zip(f.loops, us, vs):
            loop[uv_layer].uv = (u, v_uv)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("HN_head_sculpt")
    bm.to_mesh(mesh)
    bm.free()
    head = bpy.data.objects.new("HN_head_sculpt", mesh)
    link_to_col(head, col)
    assign_mat(head, mat_skin, uv_mode=None, uv_scale=None)
    set_smooth(head)
    parent_keep_local(head, root)

    # Straight sculpted Pixar nose bridge + defined tip + subtle nostrils
    add_tapered_tube(
        "HN_nose_bridge",
        [(0, -0.104, head_z + 0.024), (0, -0.125, head_z - 0.003), (0, -0.130, head_z - 0.020)],
        0.0128,
        [0.64, 0.92, 1.16],
        mat_skin_plain,
        col,
        root,
        bevel_res=12,
        samples_per_seg=4,
        uv_scale=(1.0, 1.0),
    )
    add_uv_sphere("HN_nose_tip", 0.0125, (0.0, -0.129, head_z - 0.021), (1.05, 0.95, 0.82), mat_skin_plain, col, root, segs=14, rings=10, uv_mode=None, uv_scale=None)
    for sx in (-0.011, 0.011):
        add_uv_sphere(f"HN_nostril_{sx:.3f}", 0.0088, (sx, -0.121, head_z - 0.023), (1.05, 0.88, 0.62), mat_skin_plain, col, root, segs=12, rings=8, uv_mode=None, uv_scale=None)

    # Subtle natural masculine lips (understated warm tan-brown, zero pouty lipstick look!)
    add_tapered_tube(
        "HN_upper_lip",
        [(-0.026, -0.104, head_z - 0.056), (-0.010, -0.114, head_z - 0.051), (0.0, -0.115, head_z - 0.053), (0.010, -0.114, head_z - 0.051), (0.026, -0.104, head_z - 0.056)],
        0.0038,
        [0.45, 0.90, 0.84, 0.90, 0.45],
        mat_lip,
        col,
        root,
        bevel_res=10,
        samples_per_seg=3,
        uv_scale=(1.0, 1.0),
    )
    add_tapered_tube(
        "HN_lower_lip",
        [(-0.021, -0.105, head_z - 0.059), (0.0, -0.116, head_z - 0.061), (0.021, -0.105, head_z - 0.059)],
        0.0046,
        [0.48, 1.05, 0.48],
        mat_lip,
        col,
        root,
        bevel_res=10,
        samples_per_seg=4,
        uv_scale=(1.0, 1.0),
    )
    add_tapered_tube(
        "HN_mouth_line",
        [(-0.028, -0.103, head_z - 0.056), (0.0, -0.117, head_z - 0.055), (0.028, -0.103, head_z - 0.056)],
        0.0020,
        [0.45, 1.0, 0.45],
        mat_mouth,
        col,
        root,
        bevel_res=8,
        samples_per_seg=4,
        uv_scale=(1.0, 1.0),
    )

    # Expressive darker Pixar eyebrows — left brow slightly skeptically arched!
    for side, pts in (
        ("R", [(-0.074, -0.102, head_z + 0.046), (-0.045, -0.116, head_z + 0.051), (-0.017, -0.117, head_z + 0.047)]),
        ("L", [(0.017, -0.117, head_z + 0.049), (0.046, -0.116, head_z + 0.058), (0.075, -0.101, head_z + 0.050)]),
    ):
        add_tapered_tube(f"HN_brow_{side}", pts, 0.0068, [0.58, 1.15, 0.72], mat_hair, col, root, bevel_res=10, samples_per_seg=4, uv_scale=(1.0, 1.0))

    # Well-proportioned ears tucked cleanly behind temples
    for side, sx in (("L", 0.095), ("R", -0.095)):
        add_uv_sphere(f"HN_ear_{side}", 0.023, (sx, 0.004, head_z - 0.008), (0.44, 0.74, 1.24), mat_skin_plain, col, root, segs=16, rings=12, uv_mode=None, uv_scale=None)
        add_torus(f"HN_ear_rim_{side}", 0.013, 0.0045, (sx * 1.05, 0.007, head_z - 0.008), (0, math.pi * 0.5, 0), mat_skin_plain, col, root, major_seg=14, minor_seg=8, scale=(1.0, 0.85, 1.25), uv_scale=None)

    # Short, well-proportioned masculine adult neck (matches niemand-sheet.png!)
    add_cyl("HN_neck", 0.052, 0.054, 0.085, (0.0, 0.0, head_z - 0.116), (0, 0, 0), mat_skin_plain, col, root, 22, uv_scale=None)

    # Larger subtly curved Trapezoidal Black Wayfarer Sunglasses seated snugly on nose bridge!
    for side, sx, yaw in (("L", 0.041, -0.10), ("R", -0.041, 0.10)):
        tilt = 0.022 if sx > 0 else -0.022
        _add_trapezoid_lens(f"HN_frame_{side}", 0.038, 0.030, 0.0255, 0.0115, (sx, -0.117, head_z + 0.016), (0.04, tilt, yaw), mat_glass_frame, col, root, bevel=0.0028)
        _add_trapezoid_lens(f"HN_lens_{side}", 0.032, 0.0245, 0.0205, 0.0115, (sx, -0.120, head_z + 0.015), (0.04, tilt, yaw), mat_glass_lens, col, root, bevel=0.0022)
        add_uv_sphere(f"HN_rivet_{side}", 0.0034, (sx + (0.031 if sx > 0 else -0.031), -0.122, head_z + 0.034), (1.0, 0.55, 0.8), mat_chrome, col, root, segs=10, rings=8, uv_scale=None)
    # Chunky straight brow bar + snug bridge resting over nose bridge
    add_box("HN_brow_bar", (0.156, 0.012, 0.0095), (0.0, -0.118, head_z + 0.037), (0, 0, 0), mat_glass_frame, col, root, bevel=0.0026, uv_scale=None)
    add_box("HN_bridge", (0.022, 0.013, 0.011), (0.0, -0.121, head_z + 0.025), (0, 0, 0), mat_glass_frame, col, root, bevel=0.0026, uv_scale=None)
    for side, sx in (("L", 0.078), ("R", -0.078)):
        add_tapered_tube(f"HN_temple_{side}", [(sx, -0.112, head_z + 0.030), (sx * 1.24, -0.046, head_z + 0.026), (sx * 1.24, 0.018, head_z + 0.008)], 0.0046, [1.0, 0.9, 0.65], mat_glass_frame, col, root, bevel_res=8, uv_scale=(1.0, 1.0))

    # Multi-layered Pixar Haircut: fitted cap + nape + sideburns + 20 thin flattened ribbon locks!
    hair_base = add_uv_sphere("HN_hair_base", 0.104, (0.0, 0.015, head_z + 0.044), (0.93, 1.02, 0.86), mat_hair, col, root, segs=32, rings=22, uv_mode="spherical")
    add_uv_sphere("HN_hair_nape", 0.093, (0.0, 0.045, head_z - 0.008), (0.91, 0.78, 0.86), mat_hair, col, root, segs=26, rings=18, uv_mode="spherical")
    ribbon_locks = [
        # Swept front bangs fanning organically from left side-part across right forehead (6 thin layers)
        [(-0.072, -0.030, head_z + 0.100), (-0.090, -0.084, head_z + 0.074), (-0.082, -0.102, head_z + 0.052)],
        [(-0.050, -0.040, head_z + 0.112), (-0.072, -0.092, head_z + 0.086), (-0.064, -0.110, head_z + 0.062)],
        [(-0.022, -0.048, head_z + 0.120), (-0.046, -0.100, head_z + 0.094), (-0.038, -0.114, head_z + 0.070)],
        [(0.008, -0.052, head_z + 0.122), (-0.016, -0.102, head_z + 0.098), (-0.010, -0.116, head_z + 0.074)],
        [(0.028, -0.048, head_z + 0.120), (0.056, -0.096, head_z + 0.095), (0.074, -0.092, head_z + 0.068)],
        [(0.048, -0.034, head_z + 0.112), (0.078, -0.074, head_z + 0.086), (0.094, -0.064, head_z + 0.054)],
        # Layered crown sweeps toward side-part (5 sleek flattened sweeps)
        [(-0.052, 0.010, head_z + 0.128), (-0.004, -0.036, head_z + 0.144), (0.058, -0.054, head_z + 0.112)],
        [(-0.020, 0.022, head_z + 0.132), (-0.058, -0.014, head_z + 0.138), (-0.092, -0.044, head_z + 0.100)],
        [(0.008, 0.016, head_z + 0.132), (0.038, -0.022, head_z + 0.140), (0.078, -0.042, head_z + 0.108)],
        [(0.028, 0.036, head_z + 0.126), (0.076, 0.002, head_z + 0.120), (0.100, -0.026, head_z + 0.074)],
        [(-0.034, 0.044, head_z + 0.124), (-0.078, 0.014, head_z + 0.116), (-0.100, -0.016, head_z + 0.072)],
        # Tapered sides & clean sideburns tucked right in front of both ears (4 locks)
        [(-0.088, 0.014, head_z + 0.068), (-0.096, -0.016, head_z + 0.030), (-0.092, -0.024, head_z - 0.018)],
        [(0.088, 0.014, head_z + 0.068), (0.096, -0.016, head_z + 0.030), (0.092, -0.024, head_z - 0.018)],
        [(-0.084, 0.038, head_z + 0.072), (-0.098, 0.032, head_z + 0.026), (-0.088, 0.026, head_z - 0.022)],
        [(0.084, 0.038, head_z + 0.072), (0.098, 0.032, head_z + 0.026), (0.088, 0.026, head_z - 0.022)],
        # Layered tapered back/nape strands matching niemand-3d-turnaround.webp back view! (5 locks)
        [(-0.064, 0.066, head_z + 0.072), (-0.074, 0.094, head_z + 0.016), (-0.058, 0.082, head_z - 0.048)],
        [(-0.032, 0.076, head_z + 0.076), (-0.036, 0.102, head_z + 0.014), (-0.028, 0.088, head_z - 0.056)],
        [(0.0, 0.078, head_z + 0.078), (0.0, 0.106, head_z + 0.012), (0.0, 0.090, head_z - 0.060)],
        [(0.032, 0.076, head_z + 0.076), (0.036, 0.102, head_z + 0.014), (0.028, 0.088, head_z - 0.056)],
        [(0.064, 0.066, head_z + 0.072), (0.074, 0.094, head_z + 0.016), (0.058, 0.082, head_z - 0.048)],
    ]
    for i, pts in enumerate(ribbon_locks):
        is_crown = i < 11
        add_tapered_tube(
            f"HN_hair_{i}",
            pts,
            0.0195 if is_crown else 0.0165,
            [1.06, 0.86, 0.14],
            mat_hair,
            col,
            root,
            bevel_res=10,
            samples_per_seg=4,
            scale_flat=(1.0, 0.38, 1.0) if is_crown else (0.85, 0.42, 1.0),
            uv_scale=(0.8, 1.0),
        )
    return head, hair_base, mat_skin_plain, mat_hair, mat_glass_frame


def add_niemand_trademark_head(col, root, pbr, theme_id="default", skin_coat=0.06):
    """Backward-compatible wrapper returning (head, mat_skin_plain, mat_hair, mat_glass_frame)."""
    head, _, mat_skin_plain, mat_hair, mat_glass_frame = build_niemand_book_head(col, root, pbr, theme_id=theme_id, style_mode="book_comic")
    return head, mat_skin_plain, mat_hair, mat_glass_frame


def add_mario_racing_cap(name, loc, rot, scale_val, mat_red, mat_white, col, parent):
    """Adorable puffy Pixar red-and-white polka-dot Pilzkönigreich racing cap!"""
    cap = bpy.data.objects.new(name, None)
    cap.location = loc
    cap.rotation_euler = rot
    cap.scale = (scale_val, scale_val, scale_val)
    link_to_col(cap, col)
    parent_keep_local(cap, parent)

    # Puffy mushroom-inspired crown dome (slightly wider & softer like Mario/Toad cap!)
    dome_prof = [
        (0.0, 0.0), (0.145, 0.0), (0.165, 0.025), (0.172, 0.068),
        (0.158, 0.118), (0.122, 0.158), (0.072, 0.180), (0.0, 0.186),
    ]
    create_folded_lathe(f"{name}_dome", dome_prof, 36, mat_red, col, cap, scale_xy=(1.04, 1.06), uv_repeat=(2.0, 1.0))

    # Crisp dark-trimmed lower cap band
    add_torus(f"{name}_band", 0.152, 0.014, (0.0, 0.0, 0.010), (0, 0, 0), mat_red, col, cap, major_seg=36, minor_seg=10, scale=(1.04, 1.06, 1.0), uv_scale=None)

    # Curved front visor brim sweeping out cleanly along -Y
    bm = bmesh.new()
    segs = 18
    inner_v = []
    outer_v = []
    for i in range(segs + 1):
        t = i / segs
        ang = -math.pi * 0.5 + (t - 0.5) * 1.65
        ri = 0.146
        ro = 0.242 - 0.048 * ((t - 0.5) * 2.0) ** 2
        droop_i = 0.004
        droop_o = -0.026 + 0.022 * ((t - 0.5) * 2.0) ** 2
        inner_v.append(bm.verts.new((ri * math.cos(ang) * 1.04, ri * math.sin(ang) * 1.06, droop_i)))
        outer_v.append(bm.verts.new((ro * math.cos(ang) * 1.05, ro * math.sin(ang) * 1.07, droop_o)))
    for i in range(segs):
        bm.faces.new((inner_v[i], outer_v[i], outer_v[i + 1], inner_v[i + 1]))
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.018)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"{name}_brim")
    bm.to_mesh(mesh)
    bm.free()
    brim = bpy.data.objects.new(f"{name}_brim", mesh)
    link_to_col(brim, col)
    assign_mat(brim, mat_red, uv_mode="box", uv_scale=3.0)
    set_smooth(brim)
    parent_keep_local(brim, cap)

    # Front white circular emblem badge seated cleanly OUTSIDE the curved dome surface!
    add_cyl(f"{name}_badge", 0.043, 0.040, 0.018, (0.0, -0.180, 0.095), (math.pi * 0.5 - 0.36, 0.0, 0.0), mat_white, col, cap, 24, bevel=0.003, uv_scale=None)
    # 5 crisp white 3D mushroom polka-dot patches hugging the dome!
    dots = [
        (0.0, 0.0, 0.186, 0.048, (0.0, 0.0, 0.0)),            # Top center
        (-0.132, -0.046, 0.129, 0.036, (0.40, -0.95, 0.0)),    # Front left
        (0.132, -0.046, 0.129, 0.036, (0.40, 0.95, 0.0)),      # Front right
        (-0.116, 0.098, 0.116, 0.038, (-0.75, -0.82, 0.0)),    # Back left
        (0.116, 0.098, 0.116, 0.038, (-0.75, 0.82, 0.0)),      # Back right
    ]
    for i, (dx, dy, dz, dr, drot) in enumerate(dots):
        add_cyl(f"{name}_dot_{i}", dr, dr * 0.94, 0.014, (dx, dy, dz), drot, mat_white, col, cap, 22, bevel=0.003, uv_scale=None)
    return cap


def add_sculpted_niemand_head(mat_skin, mat_hair, col, root):
    """Organic Pixar sculpted head with brow ridge, cheekbones, masculine jaw, chin, nose, lips & ears."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=36, v_segments=28, radius=0.135)
    uv_layer = bm.loops.layers.uv.verify()

    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        x *= 0.89
        y *= 0.96
        z *= 1.15
        front = max(0.0, -y / 0.13)
        if z < -0.02:
            t = min(1.0, (-z - 0.02) / 0.13)
            x *= 1.0 - 0.12 * t
            y += 0.012 * t * (1.0 - front)
            if y < 0:
                y -= 0.014 * front * math.exp(-((x / 0.052) ** 2)) * (1.0 - abs(t - 0.65))
        cheek = math.exp(-(((abs(x) - 0.065) / 0.032) ** 2)) * math.exp(-(((z + 0.015) / 0.035) ** 2))
        y -= 0.014 * front * cheek
        brow = math.exp(-(((z - 0.048) / 0.018) ** 2)) * math.exp(-((x / 0.088) ** 2))
        y -= 0.016 * front * brow
        sock = math.exp(-(((abs(x) - 0.044) / 0.026) ** 2)) * math.exp(-(((z - 0.018) / 0.022) ** 2))
        y += 0.010 * front * sock
        lip = math.exp(-((x / 0.038) ** 2)) * math.exp(-(((z + 0.072) / 0.014) ** 2))
        y -= 0.012 * front * lip
        v.co = Vector((x, y - 0.010, z + 1.650))

    # Front-centered UV so stubble & rosy blush align symmetrically on cheeks/chin
    for f in bm.faces:
        us = []
        vs = []
        for loop in f.loops:
            co = loop.vert.co
            dx, dy, dz = co.x, co.y + 0.010, co.z - 1.650
            lon = math.atan2(dx, -dy)
            us.append(0.5 + lon / (math.pi * 2.0))
            vs.append(0.5 + dz / 0.31)
        if max(us) - min(us) > 0.5:
            us = [u + 1.0 if u < 0.5 else u for u in us]
        for loop, u, v_uv in zip(f.loops, us, vs):
            loop[uv_layer].uv = (u, v_uv)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("HN_head_sculpt")
    bm.to_mesh(mesh)
    bm.free()
    head = bpy.data.objects.new("HN_head_sculpt", mesh)
    link_to_col(head, col)
    assign_mat(head, mat_skin, uv_mode=None, uv_scale=None)
    set_smooth(head)
    parent_keep_local(head, root)

    # Matching smooth skin tone for sculpted nose/ears/neck/hands
    mat_skin_plain = make_mat("MAT_niemand_skin_plain", (0.76, 0.45, 0.30), roughness=0.50, coat=0.06, subsurface=0.22)
    add_tapered_tube(
        "HN_nose_bridge",
        [(0, -0.125, 1.678), (0, -0.146, 1.646), (0, -0.144, 1.628)],
        0.017,
        [0.75, 1.05, 1.20],
        mat_skin_plain,
        col,
        root,
        bevel_res=10,
        samples_per_seg=4,
        uv_scale=(1.0, 1.0),
    )
    for sx in (-0.013, 0.013):
        add_uv_sphere(f"HN_nostril_{sx:.2f}", 0.012, (sx, -0.138, 1.625), (1.0, 0.9, 0.72), mat_skin_plain, col, root, segs=12, rings=10, uv_mode=None, uv_scale=None)

    mat_lip = make_mat("MAT_niemand_lip", (0.48, 0.21, 0.17), roughness=0.42, coat=0.18)
    add_tapered_tube("HN_mouth_line", [(-0.036, -0.132, 1.584), (0.0, -0.148, 1.586), (0.036, -0.131, 1.589)], 0.0046, [0.65, 1.0, 0.72], mat_lip, col, root, bevel_res=8, samples_per_seg=4, uv_scale=(1.0, 1.0))
    add_tapered_tube("HN_lower_lip", [(-0.024, -0.131, 1.576), (0.0, -0.145, 1.574), (0.024, -0.130, 1.578)], 0.0062, [0.5, 1.0, 0.5], mat_lip, col, root, bevel_res=8, samples_per_seg=4, uv_scale=(1.0, 1.0))

    for side, pts in (
        ("R", [(-0.088, -0.118, 1.706), (-0.052, -0.138, 1.714), (-0.020, -0.138, 1.706)]),
        ("L", [(0.020, -0.138, 1.708), (0.056, -0.138, 1.720), (0.088, -0.118, 1.710)]),
    ):
        add_tapered_tube(f"HN_brow_{side}", pts, 0.0085, [0.65, 1.15, 0.75], mat_hair, col, root, bevel_res=8, samples_per_seg=4, uv_scale=(1.0, 1.2))

    for side, sx in (("L", 0.118), ("R", -0.118)):
        add_uv_sphere(f"HN_ear_{side}", 0.029, (sx, 0.002, 1.646), (0.48, 0.76, 1.24), mat_skin_plain, col, root, segs=16, rings=12, uv_mode=None, uv_scale=None)
        add_torus(f"HN_ear_rim_{side}", 0.017, 0.006, (sx * 1.05, 0.006, 1.646), (0, math.pi * 0.5, 0), mat_skin_plain, col, root, major_seg=14, minor_seg=8, scale=(1.0, 0.85, 1.25), uv_scale=None)
    return head, mat_skin_plain


def add_extruded_question_mark(pos, rot, mat_gold, col, parent):
    pts_curve = [
        (-0.024, 0, 0.030), (-0.024, 0, 0.052), (0.0, 0, 0.060),
        (0.026, 0, 0.050), (0.026, 0, 0.026), (0.0, 0, 0.012), (0.0, 0, -0.010),
    ]
    q_top = add_tapered_tube("LB_q3d_hook", pts_curve, 0.0115, [0.85, 1.0, 1.05, 1.05, 1.0, 0.95, 0.88], mat_gold, col, parent, bevel_res=10, samples_per_seg=4, uv_scale=(1.0, 2.0))
    q_top.location = pos
    q_top.rotation_euler = rot
    q_dot = add_uv_sphere("LB_q3d_dot", 0.013, (pos[0], pos[1], pos[2] - 0.038), (1.0, 0.85, 1.0), mat_gold, col, parent, segs=14, rings=10, uv_scale=4.0)
    return q_top, q_dot


def _robe_front_r(z):
    """Exact interpolated front radius of HN_robe_body profile for seamless V-neck contour."""
    prof = [
        (0.285, 0.43), (0.278, 0.52), (0.260, 0.65), (0.238, 0.80),
        (0.214, 0.92), (0.200, 1.00), (0.218, 1.10), (0.242, 1.24),
        (0.252, 1.35), (0.228, 1.425), (0.165, 1.460), (0.105, 1.472),
    ]
    if z <= prof[0][1]:
        return prof[0][0]
    if z >= prof[-1][1]:
        return prof[-1][0]
    for i in range(len(prof) - 1):
        r0, z0 = prof[i]
        r1, z1 = prof[i + 1]
        if z0 <= z <= z1:
            t = (z - z0) / max(z1 - z0, 1e-5)
            return r0 * (1.0 - t) + r1 * t
    return prof[-1][0]


# ---------------------------------------------------------------------------
# ASSET 1: Herr Niemand (100% Authentic Books 1–3: Lean, Open Robe, Adiletten!)
# ---------------------------------------------------------------------------
def _open_robe_half_angle(z):
    """Exact front opening half-angle (radians around -Y) exposing turtleneck & sweatpants!"""
    if z < 0.72:
        t = (z - 0.44) / 0.28
        return 0.46 * (1.0 - t) + 0.36 * t
    if z < 0.96:
        t = (z - 0.72) / 0.24
        return 0.36 * (1.0 - t) + 0.28 * t
    if z < 1.24:
        t = (z - 0.96) / 0.28
        return 0.28 * (1.0 - t) + 0.38 * t
    t = min(1.0, (z - 1.24) / 0.22)
    return 0.38 * (1.0 - t) + 0.48 * t


def _robe_r_at(z):
    prof = [
        (0.242, 0.44), (0.236, 0.56), (0.222, 0.72), (0.198, 0.86),
        (0.180, 0.96), (0.192, 1.08), (0.214, 1.24), (0.220, 1.33),
        (0.196, 1.40), (0.156, 1.44), (0.116, 1.462),
    ]
    if z <= prof[0][1]:
        return prof[0][0]
    if z >= prof[-1][1]:
        return prof[-1][0]
    for i in range(len(prof) - 1):
        r0, z0 = prof[i]
        r1, z1 = prof[i + 1]
        if z0 <= z <= z1:
            t = (z - z0) / max(z1 - z0, 1e-5)
            return r0 * (1.0 - t) + r1 * t
    return prof[-1][0]


def _build_open_robe_shell(name, mat, col, parent, scale_xy=(1.02, 0.76)):
    """TRUE OPEN wrap-front bathrobe shell with deeper Pixar drapery folds & natural sloped shoulders!"""
    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.verify()
    zs = [0.44, 0.50, 0.58, 0.66, 0.74, 0.82, 0.90, 0.96, 1.04, 1.13, 1.22, 1.31, 1.39, 1.458]
    n_ang = 48
    grid = []
    for iz, z in enumerate(zs):
        r_base = _robe_r_at(z)
        # Slightly fuller flared bottom hem for natural draped bathrobe weight
        if z < 0.74:
            r_base += (0.74 - z) * 0.035
        gap = _open_robe_half_angle(z)
        a_start = -math.pi * 0.5 + gap
        a_end = math.pi * 1.5 - gap
        skirt_w = max(0.0, min(1.0, (0.96 - z) / 0.52))
        upper_w = max(0.0, min(1.0, (z - 0.96) / 0.42)) * (1.0 - max(0.0, (z - 1.30) / 0.16))
        waist_w = math.exp(-(((z - 0.96) / 0.10) ** 2))
        shoulder_t = max(0.0, min(1.0, (z - 1.30) / 0.158))
        row = []
        for ia in range(n_ang + 1):
            ta = ia / n_ang
            ang = a_start + (a_end - a_start) * ta
            folds = 1.0 + skirt_w * (0.068 * math.cos(ang * 7.0 + 0.35) + 0.036 * math.cos(ang * 13.0 - 0.6))
            folds += upper_w * (0.034 * math.cos(ang * 8.0 - 0.25))
            folds += waist_w * 0.040 * math.cos(ang * 10.0 + 0.2)
            rr = r_base * folds
            z_drop = 0.018 * shoulder_t * (math.cos(ang) ** 2)
            row.append(bm.verts.new((rr * math.cos(ang) * scale_xy[0], rr * math.sin(ang) * scale_xy[1], z - z_drop)))
        grid.append(row)

    for iz in range(len(zs) - 1):
        v0 = (zs[iz] - zs[0]) / (zs[-1] - zs[0]) * 2.2
        v1 = (zs[iz + 1] - zs[0]) / (zs[-1] - zs[0]) * 2.2
        for ia in range(n_ang):
            u0 = (ia / n_ang) * 3.4
            u1 = ((ia + 1) / n_ang) * 3.4
            f = bm.faces.new((grid[iz][ia], grid[iz][ia + 1], grid[iz + 1][ia + 1], grid[iz + 1][ia]))
            f.loops[0][uv_l].uv = (u0, v0)
            f.loops[1][uv_l].uv = (u1, v0)
            f.loops[2][uv_l].uv = (u1, v1)
            f.loops[3][uv_l].uv = (u0, v1)

    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.012)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    link_to_col(obj, col)
    assign_mat(obj, mat, uv_mode=None, uv_scale=None)
    set_smooth(obj)
    if parent:
        parent_keep_local(obj, parent)
    return obj


def _build_adilette_strap_image(name="TEX_adilette_strap"):
    """Crisp black Adilette strap with EXACTLY 3 parallel white stripes (zero floating tubes!)."""
    w, h = 256, 256
    img, buf = make_rgba_image(name, w, h, fill=(0.024, 0.027, 0.032, 1.0))
    for y in range(h):
        v = y / (h - 1)
        # 3 crisp balanced white stripes across the middle of the black strap
        is_w = (0.17 <= v <= 0.31) or (0.43 <= v <= 0.57) or (0.69 <= v <= 0.83)
        if is_w:
            buf[y, :, 0] = 0.96
            buf[y, :, 1] = 0.96
            buf[y, :, 2] = 0.95
    return finalize_image(img, buf)


def _add_adilette_slide(side, sx, rot_z, mat_sole, mat_sock, mat_strap, col, root):
    """Iconic white ribbed crew sock + contoured black 3-stripe Adilette slide grounded at z = 0!"""
    foot = bpy.data.objects.new(f"HN_foot_{side}", None)
    foot.location = (sx, 0.0, 0.0)
    foot.rotation_euler = (0.0, 0.0, rot_z)
    link_to_col(foot, col)
    parent_keep_local(foot, root)

    # Contoured black Adilette footbed grounded cleanly at z = 0.0 with subtle raised outer rim!
    add_uv_sphere(f"HN_slide_sole_{side}", 0.056, (0.0, -0.052, 0.013), (0.88, 2.04, 0.25), mat_sole, col, foot, segs=28, rings=14, uv_scale=None)
    add_cyl(f"HN_slide_flat_{side}", 0.046, 0.050, 0.018, (0.0, -0.052, 0.009), (0, 0, 0), mat_sole, col, foot, 28, bevel=0.004, uv_scale=None)
    add_torus(f"HN_slide_rim_{side}", 0.051, 0.0065, (0.0, -0.052, 0.018), (0, 0, 0), mat_sole, col, foot, major_seg=32, minor_seg=8, scale=(0.89, 2.04, 1.0), uv_scale=None)

    # Ribbed white tennis sock (lower natural forefoot curve flowing smoothly into ankle shaft!)
    add_uv_sphere(f"HN_sock_foot_{side}", 0.046, (0.0, -0.054, 0.036), (0.88, 2.02, 0.46), mat_sock, col, foot, segs=24, rings=14, uv_mode="cyl_z", uv_scale=1.0)
    add_cyl(f"HN_sock_shaft_{side}", 0.042, 0.045, 0.148, (0.0, 0.006, 0.116), (0, 0, 0), mat_sock, col, foot, 28, uv_mode="cyl_z", uv_scale=1.0)

    # Wide smooth black Adilette instep strap with exact flush-mapped 3 white stripes!
    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.verify()
    segs = 24
    y0, y1 = -0.108, -0.018
    rx_s, rz_s = 0.0475, 0.0435
    z_base = 0.017
    row_f, row_b = [], []
    for i in range(segs + 1):
        ang = math.pi * (i / segs)
        px = rx_s * math.cos(ang)
        pz = z_base + rz_s * math.sin(ang)
        row_f.append(bm.verts.new((px, y0, pz)))
        row_b.append(bm.verts.new((px, y1, pz)))
    for i in range(segs):
        u0, u1 = i / segs, (i + 1) / segs
        f = bm.faces.new((row_f[i], row_f[i + 1], row_b[i + 1], row_b[i]))
        f.loops[0][uv_l].uv = (u0, 0.0)
        f.loops[1][uv_l].uv = (u1, 0.0)
        f.loops[2][uv_l].uv = (u1, 1.0)
        f.loops[3][uv_l].uv = (u0, 1.0)
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.010)
    # Assign exact (u, v) by y coordinate across all solidified faces (outer & inner clean!)
    for f in bm.faces:
        for lp in f.loops:
            v_uv = max(0.0, min(1.0, (lp.vert.co.y - y0) / (y1 - y0)))
            ang_uv = max(0.0, min(1.0, math.atan2(max(0.0, lp.vert.co.z - z_base), lp.vert.co.x) / math.pi))
            lp[uv_l].uv = (ang_uv, v_uv)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    m = bpy.data.meshes.new(f"HN_slide_strap_{side}")
    bm.to_mesh(m)
    bm.free()
    strap = bpy.data.objects.new(f"HN_slide_strap_{side}", m)
    link_to_col(strap, col)
    assign_mat(strap, mat_strap, uv_mode=None, uv_scale=None)
    set_smooth(strap)
    parent_keep_local(strap, foot)


def build_herr_niemand(col, pbr, theme, pos=(0, 0, 0), style_mode="book_comic"):
    """100% authentic Book-1–3 Herr Niemand with subtle per-world shader & sleeve adaptation!"""
    root = bpy.data.objects.new("ASSET_herr_niemand", None)
    root.location = pos
    link_to_col(root, col)

    is_w01 = style_mode == "w01_nintendo"
    # Rich plush terrycloth shader (lineless Pixar Style A — NO shiny vinyl clearcoat!)
    mat_robe = make_mat(
        "MAT_niemand_robe",
        pbr_set=pbr["terry"],
        normal_strength=0.26 if is_w01 else 0.30,
        sheen=0.42,
        sheen_roughness=0.62,
        sheen_tint=(0.72, 0.18, 0.24) if is_w01 else (0.64, 0.15, 0.21),
        coat=0.0,
    )
    mat_robe_dark = make_mat(
        "MAT_niemand_robe_dark",
        pbr_set=pbr["terry_dark"],
        normal_strength=0.26 if is_w01 else 0.30,
        sheen=0.34,
        sheen_roughness=0.68,
        sheen_tint=(0.56, 0.13, 0.19) if is_w01 else (0.50, 0.11, 0.17),
        coat=0.0,
    )
    mat_w01_check = (
        make_mat("MAT_niemand_w01_check", pbr_set=pbr["kart_cuff_check"], normal_strength=0.14, sheen=0.18)
        if (is_w01 and "kart_cuff_check" in pbr)
        else None
    )
    mat_turtle = make_mat(
        "MAT_niemand_turtleneck",
        pbr_set=pbr["knit"],
        normal_strength=0.34,
        sheen=0.18,
        sheen_roughness=0.68,
        sheen_tint=(0.35, 0.37, 0.42),
    )
    mat_pants = make_mat(
        "MAT_niemand_pants",
        pbr_set=pbr["fleece"],
        normal_strength=0.22,
        sheen=0.20,
        sheen_roughness=0.66,
        sheen_tint=(0.45, 0.47, 0.52),
    )
    mat_sock = make_mat("MAT_niemand_sock", pbr_set=pbr["sock_rib"], normal_strength=0.28, sheen=0.22) if "sock_rib" in pbr else make_mat("MAT_niemand_sock", (0.93, 0.92, 0.89), roughness=0.88, sheen=0.18)
    mat_slide = make_mat("MAT_niemand_slide", (0.025, 0.028, 0.034), roughness=0.42 if is_w01 else 0.54, coat=0.28 if is_w01 else 0.12)
    mat_strap = make_mat("MAT_niemand_strap", (1.0, 1.0, 1.0), roughness=0.44 if is_w01 else 0.56, coat=0.22 if is_w01 else 0.10, image=_build_adilette_strap_image(f"TEX_{theme['id']}_adilette_strap"))
    mat_cup = make_mat("MAT_coffee_cup", (0.95, 0.94, 0.90), roughness=0.34 if is_w01 else 0.46, coat=0.26 if is_w01 else 0.08)
    if theme.get("niemand_sleeve_dots") and "coffee_sleeve_w01" in pbr:
        mat_cup_sleeve = make_mat("MAT_coffee_sleeve_w01", pbr_set=pbr["coffee_sleeve_w01"], normal_strength=0.14)
    elif "kraft_ribbed" in pbr:
        mat_cup_sleeve = make_mat("MAT_coffee_sleeve_kraft", pbr_set=pbr["kraft_ribbed"], normal_strength=0.34)
    else:
        mat_cup_sleeve = make_mat("MAT_coffee_sleeve", (0.50, 0.34, 0.20), roughness=0.88)
    mat_cup_lid = make_mat("MAT_coffee_lid", (0.97, 0.97, 0.96), roughness=0.24 if is_w01 else 0.32, coat=0.38 if is_w01 else 0.16)
    mat_cord = make_mat("MAT_niemand_cord", (0.14, 0.15, 0.17), roughness=0.82)

    # 1) Authentic Pixar Style-A Head + Sculpted Lips + Layered Hair + Wayfarer Shades!
    head_obj, hair_base, mat_skin_plain, _, mat_glass_frame = build_niemand_book_head(
        col, root, pbr, theme_id=theme["id"], style_mode=style_mode, head_z=1.630
    )

    # 2) Ribbed White Tennis Crew Socks + Contoured Black 3-Stripe Adiletten Slides!
    _add_adilette_slide("L", 0.102, -0.14, mat_slide, mat_sock, mat_strap, col, root)
    _add_adilette_slide("R", -0.102, 0.14, mat_slide, mat_sock, mat_strap, col, root)

    # 3) Organically Folded Dark-Gray Sweatpants + Ribbed Ankle Cuffs + Drawstring Cords!
    leg_prof = [
        (0.056, 0.180), (0.062, 0.220), (0.066, 0.340),
        (0.072, 0.490), (0.070, 0.560), (0.078, 0.720), (0.084, 0.900),
    ]
    for side, sx in (("L", 0.098), ("R", -0.098)):
        def _pant_fold(ang, z, ph=(0.4 if side == "L" else -0.4)):
            knee = math.exp(-(((z - 0.51) / 0.09) ** 2))
            ankle = math.exp(-(((z - 0.23) / 0.05) ** 2))
            return 1.0 + knee * 0.048 * math.cos(ang * 3.0 + ph) + ankle * 0.055 * math.cos(ang * 6.0 - ph)
        leg_obj = create_folded_lathe(f"HN_leg_{side}", leg_prof, 30, mat_pants, col, root, fold_fn=_pant_fold, scale_xy=(0.98, 1.04), uv_repeat=(2.2, 2.0))
        leg_obj.location = (sx, 0.002, 0.0)
        add_cyl(f"HN_jog_cuff_{side}", 0.050, 0.054, 0.048, (sx, 0.004, 0.194), (0, 0, 0), mat_pants, col, root, 26, bevel=0.008, uv_mode="cyl_z", uv_scale=1.6)
    add_uv_sphere("HN_pants_pelvis", 0.165, (0.0, 0.004, 0.90), (1.02, 0.72, 0.58), mat_pants, col, root, uv_scale=2.2)
    # Two dangling sweatpants drawstring cords clearly visible in the open robe gap!
    for sx, x_bot, z_bot in ((-0.014, -0.020, 0.74), (0.014, 0.022, 0.76)):
        add_tapered_tube(
            f"HN_drawstring_{sx:.3f}",
            [(sx, -0.106, 0.935), (sx * 1.25, -0.114, 0.84), (x_bot, -0.112, z_bot)],
            0.0048,
            [1.0, 0.92, 1.15],
            mat_cord,
            col,
            root,
            bevel_res=8,
            uv_scale=(1.0, 1.0),
        )

    # 4) Full Fitted Black Ribbed Turtleneck Sweater (tucked cleanly inside robe shoulders!)
    tn_prof = [
        (0.0, 0.88), (0.145, 0.88), (0.140, 0.98), (0.150, 1.10),
        (0.156, 1.26), (0.146, 1.355), (0.112, 1.425), (0.074, 1.462), (0.0, 1.472),
    ]
    tn_body = create_folded_lathe("HN_turtleneck_body", tn_prof, 38, mat_turtle, col, root, scale_xy=(1.02, 0.72), uv_repeat=(2.8, 2.0))
    add_cyl("HN_turtleneck_collar", 0.060, 0.058, 0.064, (0.0, 0.0, 1.476), (0, 0, 0), mat_turtle, col, root, 28, uv_mode="cyl_z", uv_scale=1.0)
    add_torus("HN_turtleneck_fold", 0.059, 0.012, (0.0, 0.0, 1.496), (0, 0, 0), mat_turtle, col, root, uv_scale=2.2)

    # 5) TRUE OPEN Burgundy Bathrobe Shell + Flat Wide Shawl Lapels + Flat Fabric Belt + Pockets!
    robe_shell = _build_open_robe_shell("HN_robe_shell", mat_robe, col, root, scale_xy=(1.04, 0.76))

    # Wide, flat tailored shawl lapels resting cleanly against chest (NO pool noodles!)
    for side, sgn in (("R", -1.0), ("L", 1.0)):
        lapel_pts = []
        for z in (0.96, 1.08, 1.22, 1.34, 1.415, 1.454):
            r = _robe_r_at(z)
            g = _open_robe_half_angle(z)
            ang = -math.pi * 0.5 + (g if sgn > 0 else -g)
            sh_t = max(0.0, min(1.0, (z - 1.30) / 0.158))
            z_adj = z - 0.028 * sh_t * (math.cos(ang) ** 2)
            lapel_pts.append((r * 1.04 * math.cos(ang) + 0.002 * sgn, r * 0.76 * math.sin(ang), z_adj))
        lapel_pts.extend([(0.088 * sgn, 0.022, 1.466), (0.044 * sgn, 0.090, 1.472), (0.0, 0.104, 1.474)])
        add_tapered_tube(
            f"HN_shawl_{side}",
            lapel_pts,
            0.032,
            [0.96, 1.06, 1.12, 1.04, 0.88, 0.72, 0.62, 0.56, 0.52],
            mat_robe_dark,
            col,
            root,
            bevel_res=14,
            samples_per_seg=4,
            scale_flat=(1.62, 0.25, 1.0),
            uv_scale=(1.4, 2.8),
        )
        # Flat hemmed facing strips along lower open robe edges (z=0.44..0.96)
        low_pts = []
        for z in (0.44, 0.58, 0.72, 0.85, 0.96):
            r = _robe_r_at(z)
            if z < 0.74:
                r += (0.74 - z) * 0.035
            g = _open_robe_half_angle(z)
            ang = -math.pi * 0.5 + (g if sgn > 0 else -g)
            low_pts.append((r * 1.05 * math.cos(ang), r * 0.77 * math.sin(ang), z))
        add_tapered_tube(
            f"HN_hem_edge_{side}",
            low_pts,
            0.026,
            [1.0] * len(low_pts),
            mat_robe_dark,
            col,
            root,
            bevel_res=12,
            samples_per_seg=3,
            scale_flat=(1.35, 0.28, 1.0),
            uv_scale=(1.0, 1.8),
        )

    # True flat folded fabric waist sash belt (NO round donut!) + soft knot + flat wavy tails!
    belt_prof = [
        (0.194, 0.935), (0.211, 0.946), (0.214, 0.964), (0.211, 0.982), (0.194, 0.992),
    ]
    create_folded_lathe(
        "HN_belt",
        belt_prof,
        48,
        mat_robe_dark,
        col,
        root,
        fold_fn=lambda ang, z: 1.0 + 0.022 * math.cos(ang * 9.0 + 0.3) + 0.015 * math.sin((z - 0.964) * 90.0),
        scale_xy=(1.04, 0.78),
        uv_repeat=(3.2, 0.45),
    )
    add_uv_sphere("HN_belt_knot", 0.040, (0.0, -0.166, 0.962), (1.28, 0.50, 0.88), mat_robe, col, root, segs=22, rings=14, uv_scale=2.8)
    add_tapered_tube(
        "HN_belt_tail_R",
        [(-0.018, -0.164, 0.946), (-0.056, -0.186, 0.81), (-0.068, -0.180, 0.69), (-0.078, -0.188, 0.61)],
        0.030,
        [0.86, 1.04, 0.98, 0.88],
        mat_robe_dark,
        col,
        root,
        bevel_res=12,
        scale_flat=(1.15, 0.22, 1.0),
        uv_scale=(1.0, 1.6),
    )
    add_tapered_tube(
        "HN_belt_tail_L",
        [(0.018, -0.164, 0.946), (0.052, -0.184, 0.79), (0.062, -0.178, 0.66), (0.072, -0.185, 0.57)],
        0.030,
        [0.86, 1.04, 0.98, 0.88],
        mat_robe_dark,
        col,
        root,
        bevel_res=12,
        scale_flat=(1.15, 0.22, 1.0),
        uv_scale=(1.0, 1.6),
    )

    # Flat patch pockets on the lower open front robe panels
    for side, sx, rz in (("L", 0.132, -0.28), ("R", -0.132, 0.28)):
        add_box(f"HN_pocket_{side}", (0.102, 0.028, 0.135), (sx, -0.146, 0.74), (0, 0, rz), mat_robe_dark, col, root, bevel=0.012, uv_scale=2.8)
        lip_mat = mat_w01_check if mat_w01_check is not None else mat_robe
        lip_uv = None if mat_w01_check is not None else 2.8
        lip_obj = add_box(f"HN_pocket_lip_{side}", (0.108, 0.036, 0.030), (sx, -0.149, 0.805), (0, 0, rz), lip_mat, col, root, bevel=0.006, uv_scale=lip_uv)
        if mat_w01_check is not None:
            # Continuous perimeter unwrap around front, sides & back so NO gray side edge ever appears!
            bm_lp = bmesh.new()
            bm_lp.from_mesh(lip_obj.data)
            uv_lp = bm_lp.loops.layers.uv.verify()
            for f in bm_lp.faces:
                us_p = [0.5 + math.atan2(lp.vert.co.y, lp.vert.co.x) / (2.0 * math.pi) for lp in f.loops]
                if max(us_p) - min(us_p) > 0.5:
                    us_p = [u + 1.0 if u < 0.5 else u for u in us_p]
                for lp, u_p in zip(f.loops, us_p):
                    v_p = (lp.vert.co.z + 0.015) / 0.030
                    lp[uv_lp].uv = (u_p * 1.4, v_p)
            bm_lp.to_mesh(lip_obj.data)
            bm_lp.free()

    # 6) Natural Sloped Shoulders, Fuller Sleeves & True Folded-Back Bathrobe Cuffs!
    for side, sx in (("R", -0.172), ("L", 0.172)):
        add_uv_sphere(f"HN_shoulder_{side}", 0.058, (sx, 0.002, 1.366), (1.02, 0.98, 0.90), mat_robe, col, root, segs=22, rings=16, uv_scale=2.8)

    cuff_mat = mat_w01_check if mat_w01_check is not None else mat_robe_dark
    cuff_uv = 1.0 if mat_w01_check is not None else 2.2

    # Right arm relaxed downward with wide folded-back bathrobe cuff
    arm_r_pts = [(-0.174, 0.002, 1.368), (-0.236, -0.012, 1.155), (-0.228, -0.038, 0.944)]
    add_tapered_tube("HN_arm_R", arm_r_pts, 0.060, [1.08, 0.95, 0.80], mat_robe, col, root, bevel_res=16, samples_per_seg=5, uv_scale=(2.0, 2.0))
    dir_r = (Vector(arm_r_pts[-1]) - Vector(arm_r_pts[-2])).normalized()
    rot_cuff_r = dir_r.to_track_quat("Z", "Y").to_euler()
    cuff_r_pos = Vector(arm_r_pts[-1]) + dir_r * 0.008
    add_cyl("HN_cuff_R", 0.056, 0.053, 0.068, cuff_r_pos, rot_cuff_r, cuff_mat, col, root, 32, bevel=0.008, uv_mode="cyl_z", uv_scale=cuff_uv)
    add_cyl("HN_inner_cuff_R", 0.034, 0.036, 0.030, (-0.227, -0.041, 0.920), rot_cuff_r, mat_turtle, col, root, 22, uv_scale=None)
    add_cyl("HN_wrist_R", 0.022, 0.024, 0.044, (-0.226, -0.041, 0.908), rot_cuff_r, mat_skin_plain, col, root, 16, uv_scale=None)
    add_sculpted_hand("HN_hand_R", (-0.226, -0.042, 0.904), (0.04, 0.0, 1.32), 0.22, mat_skin_plain, col, root, finger_scale=0.88, side="R")

    # Left arm bent forward holding sleek coffee cup cleanly at upper-chest height!
    cup_loc = (0.165, -0.238, 1.212)
    arm_l_pts = [(0.174, 0.002, 1.368), (0.256, -0.025, 1.170), (0.230, -0.156, 1.188)]
    add_tapered_tube("HN_arm_L", arm_l_pts, 0.060, [1.08, 0.95, 0.78], mat_robe, col, root, bevel_res=16, samples_per_seg=5, uv_scale=(2.0, 2.0))
    dir_l = (Vector(arm_l_pts[-1]) - Vector(arm_l_pts[-2])).normalized()
    rot_cuff_l = dir_l.to_track_quat("Z", "Y").to_euler()
    cuff_l_pos = Vector(arm_l_pts[-1]) + dir_l * 0.004
    add_cyl("HN_cuff_L", 0.052, 0.050, 0.064, cuff_l_pos, rot_cuff_l, cuff_mat, col, root, 32, bevel=0.008, uv_mode="cyl_z", uv_scale=cuff_uv)
    add_cyl("HN_inner_cuff_L", 0.030, 0.033, 0.028, (0.227, -0.174, 1.192), rot_cuff_l, mat_turtle, col, root, 22, uv_scale=None)
    add_tapered_tube(
        "HN_wrist_L",
        [(0.228, -0.174, 1.192), (0.221, -0.205, 1.200), (0.214, -0.234, 1.206)],
        0.022,
        [1.04, 0.96, 0.92],
        mat_skin_plain,
        col,
        root,
        bevel_res=12,
        samples_per_seg=4,
        uv_scale=(1.0, 1.0),
    )

    add_coffee_cup(col, root, cup_loc, mat_cup, mat_cup_sleeve, mat_cup_lid, mat_glass_frame, scale_r=1.0, height=0.135)
    add_cup_gripping_hand("HN_hand_L", cup_loc, mat_skin_plain, col, root, finger_scale=0.88, cup_r=0.040)

    # 7) World-1 Pilzkönigreich Integration (Super-Star lapel pin + cheeky pocket mushroom)
    #    (Lineless Pixar Style-A rendering in BOTH default and w01_mario!)
    if is_w01:
        mat_w01_star = make_mat(
            "MAT_niemand_w01_star",
            pbr_set=pbr["hammered_gold"],
            metallic=0.88,
            coat=0.80,
            emission=(1.0, 0.78, 0.14),
            emission_strength=0.9,
            normal_strength=0.14,
        )
        mat_w01_eye = make_mat("MAT_niemand_w01_eye", (0.03, 0.025, 0.02), roughness=0.20)
        # Golden 3D Super-Star pin resting cleanly on front of wide flat right shawl lapel
        add_star_3d("HN_w01_star_pin", 0.032, 0.015, 0.011, (-0.096, -0.165, 1.290), (0.14, 0.0, 0.28), mat_w01_star, col, root)
        for ex, ey in ((-0.101, -0.175), (-0.091, -0.177)):
            add_uv_sphere(f"HN_w01_star_eye_{ex:.3f}", 0.0024, (ex, ey, 1.292), (0.8, 0.6, 1.8), mat_w01_eye, col, root, segs=8, rings=6, uv_scale=None)

        # Cheeky red-and-white Super Mushroom peeking cleanly over checkered right pocket lip!
        mat_sh_red = make_mat("MAT_niemand_w01_shroom_red", (0.88, 0.065, 0.055), roughness=0.20, coat=0.92)
        mat_sh_wht = make_mat("MAT_niemand_w01_shroom_wht", (0.97, 0.96, 0.93), roughness=0.25, coat=0.60)
        mat_sh_stem = make_mat("MAT_niemand_w01_shroom_stem", (0.96, 0.84, 0.68), roughness=0.45, coat=0.15)
        shroom = bpy.data.objects.new("HN_w01_pocket_shroom", None)
        shroom.location = (-0.134, -0.142, 0.825)
        shroom.rotation_euler = (0.14, -0.20, 0.28)
        link_to_col(shroom, col)
        parent_keep_local(shroom, root)
        add_cyl("HN_shroom_stem", 0.020, 0.024, 0.038, (0.0, 0.0, 0.014), (0, 0, 0), mat_sh_stem, col, shroom, 18, uv_scale=None)
        for sx_e in (-0.007, 0.007):
            add_uv_sphere(f"HN_shroom_eye_{sx_e:.3f}", 0.0030, (sx_e, -0.023, 0.015), (0.75, 0.6, 1.75), mat_w01_eye, col, shroom, segs=8, rings=6, uv_scale=None)
        add_uv_sphere("HN_shroom_cap", 0.044, (0.0, 0.0, 0.046), (1.06, 0.96, 0.78), mat_sh_red, col, shroom, segs=22, rings=14, uv_scale=None)
        shroom_dots = [
            ("top", (0.0, 0.0, 0.078), 0.014, (1.05, 0.95, 0.36), (0.0, 0.0, 0.0)),
            ("fl", (-0.024, -0.028, 0.052), 0.013, (0.95, 0.42, 0.92), (0.28, -0.45, -0.62)),
            ("fr", (0.024, -0.028, 0.052), 0.013, (0.95, 0.42, 0.92), (0.28, 0.45, 0.62)),
            ("bl", (-0.026, 0.024, 0.052), 0.013, (0.95, 0.42, 0.92), (-0.28, -0.45, 0.62)),
            ("br", (0.026, 0.024, 0.052), 0.013, (0.95, 0.42, 0.92), (-0.28, 0.45, -0.62)),
        ]
        for dn, dloc, dr, dsc, drot in shroom_dots:
            d_obj = add_uv_sphere(f"HN_shroom_dot_{dn}", dr, dloc, dsc, mat_sh_wht, col, shroom, segs=12, rings=8, uv_scale=None)
            d_obj.rotation_euler = drot

    return root


# ---------------------------------------------------------------------------
# ASSET 2: Navi-Bot 404 (Pixar Drone + World-1 Checkered Stripe & Star!)
# ---------------------------------------------------------------------------
def build_navibot_404(col, pbr, theme, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_navibot_404", None)
    root.location = pos
    link_to_col(root, col)

    mat_shell = make_mat("MAT_navi_shell", pbr_set=pbr["drone_cyan"], metallic=0.38, coat=1.0, normal_strength=0.10)
    mat_dark = make_mat("MAT_navi_dark", (0.052, 0.075, 0.112), roughness=0.24, metallic=0.80, coat=0.65)
    mat_silver = make_mat("MAT_navi_silver", pbr_set=pbr["brushed_steel"], metallic=0.94, roughness=0.18, normal_strength=0.12)
    mat_cyan_glow = make_mat("MAT_navi_cyan_glow", (0.28, 0.92, 1.0), roughness=0.12, emission=(0.24, 0.92, 1.0), emission_strength=4.0)
    mat_halo = make_mat("MAT_navi_halo", (0.28, 0.92, 1.0), roughness=0.1, emission=(0.24, 0.90, 1.0), emission_strength=2.5, alpha=0.26)
    mat_voxel_p = make_mat("MAT_navi_vox_p", (0.72, 0.25, 1.0), roughness=0.15, emission=(0.74, 0.25, 1.0), emission_strength=4.0)
    mat_face = make_mat(
        "MAT_navi_face",
        (0.02, 0.04, 0.08),
        roughness=0.05,
        coat=1.0,
        image=build_navibot_face_image(f"TEX_{theme['id']}_navibot_face"),
        emission_image=True,
        emission_strength=2.4,
    )

    # Spherical UVs so the W01 checkered racing stripe wraps cleanly along the equator!
    add_uv_sphere("NB_body", 0.255, (0, 0, 0.26), (1.05, 0.97, 1.0), mat_shell, col, root, segs=40, rings=28, uv_mode="spherical")
    add_torus("NB_seam_equator", 0.256, 0.0045, (0, 0, 0.26), (0, 0, 0), mat_dark, col, root, major_seg=44, minor_seg=8, scale=(1.05, 0.97, 1.0), uv_scale=None)
    add_torus("NB_seam_top", 0.165, 0.004, (0, 0, 0.455), (0, 0, 0), mat_dark, col, root, major_seg=32, minor_seg=8, uv_scale=None)
    for ang_deg in (-55, -25, 25, 55, 140, 220):
        a = math.radians(ang_deg)
        add_uv_sphere(f"NB_rivet_{ang_deg}", 0.009, (0.215 * math.cos(a), 0.205 * math.sin(a), 0.39), (1, 1, 1), mat_silver, col, root, segs=10, rings=8, uv_scale=None)

    add_box("NB_bezel_main", (0.385, 0.085, 0.278), (0, -0.208, 0.255), (0, 0, 0), mat_dark, col, root, bevel=0.052, uv_scale=None)
    add_box("NB_bezel_notch_top", (0.145, 0.090, 0.036), (0, -0.212, 0.380), (0, 0, 0), mat_shell, col, root, bevel=0.012, uv_scale=None)
    add_box("NB_bezel_notch_bot", (0.115, 0.090, 0.032), (0, -0.212, 0.128), (0, 0, 0), mat_shell, col, root, bevel=0.010, uv_scale=None)
    add_decal_plane("NB_screen", 0.312, 0.228, (0, -0.254, 0.255), (0, 0, 0), mat_face, col, root)

    mat_ear_accent = make_mat("MAT_navi_w01_red", (0.86, 0.075, 0.065), roughness=0.22, metallic=0.25, coat=0.95) if theme["navi_red_rings"] else mat_silver
    for side, sx in (("L", 0.260), ("R", -0.260)):
        rot_y = math.pi * 0.5 * (1 if sx > 0 else -1)
        add_cyl(f"NB_ear_{side}", 0.098, 0.082, 0.085, (sx, 0.0, 0.26), (0, rot_y, 0), mat_dark, col, root, 28, bevel=0.008, uv_scale=None)
        add_torus(f"NB_ear_ring_{side}", 0.072, 0.014, (sx * 1.13, 0.0, 0.26), (0, math.pi * 0.5, 0), mat_ear_accent, col, root, uv_scale=None)
        add_torus(f"NB_ear_glow_{side}", 0.048, 0.010, (sx * 1.16, 0.0, 0.26), (0, math.pi * 0.5, 0), mat_cyan_glow, col, root, uv_scale=None)

    for side, sx in (("L", 0.260), ("R", -0.260)):
        rot_y = 0.58 if sx > 0 else -0.58
        sgn = 1.0 if sx > 0 else -1.0
        add_cyl(f"NB_hinge_{side}", 0.018, 0.018, 0.09, (sx * 0.96, -0.01, 0.17), (0, math.pi * 0.5 * sgn, 0), mat_silver, col, root, 16, uv_scale=None)
        add_uv_sphere(f"NB_joint_{side}", 0.026, (sx * 1.05, -0.01, 0.17), (1, 1, 1), mat_dark, col, root, segs=12, rings=10, uv_scale=None)
        add_box(f"NB_wing_{side}", (0.040, 0.135, 0.235), (sx * 1.14, -0.015, 0.082), (0.08, rot_y, 0.0), mat_silver, col, root, bevel=0.015, uv_scale=2.2)
        add_box(f"NB_wing_trim_{side}", (0.046, 0.105, 0.028), (sx * 1.24, -0.015, 0.025), (0.08, rot_y, 0.0), mat_cyan_glow, col, root, bevel=0.008, uv_scale=None)

    for i, loc in enumerate(((-0.34, -0.08, 0.03), (-0.28, 0.05, 0.00), (0.35, -0.06, 0.04), (0.30, 0.08, 0.01))):
        add_box(f"NB_spark_{i}", (0.018, 0.018, 0.018), loc, (0.3 * i, 0.5 * i, 0.2), mat_voxel_p if i % 2 == 0 else mat_cyan_glow, col, root, bevel=0.002, uv_scale=None)

    add_torus("NB_hover_base", 0.138, 0.022, (0, 0, 0.025), (0, 0, 0), mat_dark, col, root, uv_scale=None)
    add_torus("NB_hover_glow", 0.112, 0.014, (0, 0, 0.012), (0, 0, 0), mat_cyan_glow, col, root, uv_scale=None)
    add_cyl("NB_ant_base", 0.048, 0.030, 0.045, (0, 0.0, 0.51), (0, 0, 0), mat_silver, col, root, 20, bevel=0.005, uv_scale=None)
    add_cyl("NB_ant_stem", 0.012, 0.010, 0.115, (0, 0.0, 0.578), (0, 0, 0), mat_silver, col, root, 12, uv_scale=None)
    add_box("NB_excl_bar", (0.040, 0.024, 0.130), (0, 0.0, 0.725), (0, 0.07, 0), mat_cyan_glow, col, root, bevel=0.009, uv_scale=None)
    add_box("NB_excl_halo", (0.068, 0.044, 0.162), (0, 0.0, 0.725), (0, 0.07, 0), mat_halo, col, root, bevel=0.020, uv_scale=None)
    add_uv_sphere("NB_excl_dot", 0.022, (0, 0.0, 0.625), (1.0, 0.75, 1.0), mat_cyan_glow, col, root, segs=16, rings=12, uv_scale=None)

    if theme["navi_gold_star"]:
        mat_star = make_mat("MAT_navi_w01_star", pbr_set=pbr["hammered_gold"], metallic=0.88, coat=0.7, emission=(1.0, 0.78, 0.14), emission_strength=1.4, normal_strength=0.18)
        add_star_3d("NB_w01_star", 0.088, 0.038, 0.034, (0.115, -0.02, 0.665), (0.0, -0.22, -0.15), mat_star, col, root)
        mat_eye = make_mat("MAT_navi_star_eye", (0.04, 0.03, 0.02), roughness=0.25)
        for ex in (0.102, 0.128):
            add_uv_sphere(f"NB_star_eye_{ex:.3f}", 0.006, (ex, -0.045, 0.668), (0.8, 0.6, 1.7), mat_eye, col, root, segs=10, rings=8, uv_scale=None)
    return root


# ---------------------------------------------------------------------------
# ASSET 3: Gelbe Glitch-Thermoskanne (512px Enamel + Checkered Band & Pipe!)
# ---------------------------------------------------------------------------
def build_glitch_thermos(col, pbr, theme, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_glitch_thermos", None)
    root.location = pos
    link_to_col(root, col)

    mat_yellow = make_mat("MAT_thermos_yellow", pbr_set=pbr["thermos_yellow"], metallic=0.16, coat=0.68, normal_strength=0.14)
    mat_steel = make_mat("MAT_thermos_steel", pbr_set=pbr["brushed_steel"], metallic=0.94, coat=0.28, normal_strength=0.10)
    mat_black = make_mat("MAT_thermos_black", (0.045, 0.048, 0.055), roughness=0.44, metallic=0.25)
    mat_crack_dark = make_mat("MAT_thermos_scorch", (0.06, 0.04, 0.09), roughness=0.88)
    mat_warn = make_mat("MAT_thermos_warn", (1.0, 1.0, 1.0), roughness=0.30, image=build_thermos_warning_image(f"TEX_{theme['id']}_thermos_warn"), alpha_clip_img=True)
    mat_glitch_v = make_mat("MAT_glitch_violet", (0.68, 0.22, 1.0), roughness=0.15, emission=(0.72, 0.24, 1.0), emission_strength=4.6)
    mat_glitch_c = make_mat("MAT_glitch_cyan", (0.18, 0.94, 1.0), roughness=0.15, emission=(0.18, 0.94, 1.0), emission_strength=4.4)
    mat_glitch_w = make_mat("MAT_glitch_core", (0.95, 0.85, 1.0), roughness=0.05, emission=(0.95, 0.88, 1.0), emission_strength=6.5)

    # Seamless cylindrical UVs (u_rep=1.0 so checkered band aligns crisply around!)
    body_profile = [(0.0, 0.0), (0.148, 0.0), (0.160, 0.022), (0.160, 0.44), (0.150, 0.472), (0.138, 0.492), (0.0, 0.492)]
    create_folded_lathe("TH_body", body_profile, 48, mat_yellow, col, root, uv_repeat=(1.0, 1.0))
    add_torus("TH_base_ring", 0.152, 0.015, (0, 0, 0.015), (0, 0, 0), mat_steel, col, root, major_seg=44, uv_scale=None)
    add_torus("TH_mid_seam", 0.161, 0.004, (0, 0, 0.100 if theme["thermos_check_band"] else 0.090), (0, 0, 0), mat_crack_dark, col, root, major_seg=44, uv_scale=None)

    if theme["thermos_pipe_collar"]:
        mat_pipe_green = make_mat("MAT_thermos_w01_pipe", (0.05, 0.56, 0.14), roughness=0.22, coat=0.92, metallic=0.12)
        add_torus("TH_w01_pipe_ring", 0.156, 0.016, (0, 0, 0.466), (0, 0, 0), mat_pipe_green, col, root, major_seg=44, minor_seg=12, uv_scale=None)

    lid_profile = [(0.0, 0.485), (0.150, 0.485), (0.155, 0.505), (0.152, 0.625), (0.138, 0.668), (0.106, 0.684), (0.0, 0.684)]
    create_folded_lathe("TH_lid", lid_profile, 48, mat_steel, col, root, uv_repeat=(1.0, 1.0))
    for gz in (0.505, 0.520, 0.535):
        add_torus(f"TH_lid_groove_{gz:.3f}", 0.154, 0.0045, (0, 0, gz), (0, 0, 0), mat_black, col, root, uv_scale=None)

    for hz in (0.415, 0.105):
        add_box(f"TH_mount_{hz:.2f}", (0.048, 0.044, 0.038), (0.166, 0.0, hz), (0, 0, 0), mat_steel, col, root, bevel=0.006, uv_scale=None)
        for ry in (-0.013, 0.013):
            add_uv_sphere(f"TH_riv_{hz:.2f}_{ry:.2f}", 0.005, (0.168, ry, hz), (1, 1, 1), mat_black, col, root, segs=8, rings=6, uv_scale=None)
    add_tapered_tube(
        "TH_handle_grip",
        [(0.176, 0, 0.415), (0.248, 0, 0.40), (0.262, 0, 0.26), (0.248, 0, 0.12), (0.176, 0, 0.105)],
        0.023,
        [0.92, 1.0, 1.12, 1.0, 0.92],
        mat_black,
        col,
        root,
        bevel_res=12,
        samples_per_seg=5,
        scale_flat=(1.0, 0.85, 1.0),
        uv_scale=(1.0, 1.0),
    )

    add_curved_decal_patch("TH_warning_decal", 0.163, 0.315, 0.158, -math.pi * 0.5, 0.96, mat_warn, col, root, segs=18)

    scorch_segs = [
        ((-0.154, -0.056, 0.25), (-0.148, -0.068, 0.38)),
        ((-0.154, -0.056, 0.25), (-0.142, -0.075, 0.11)),
        ((-0.152, -0.058, 0.28), (-0.118, -0.108, 0.31)),
        ((-0.150, -0.060, 0.20), (-0.112, -0.114, 0.16)),
        ((-0.154, -0.052, 0.26), (-0.162, 0.025, 0.31)),
    ]
    for i, (p0, p1) in enumerate(scorch_segs):
        add_tapered_tube(f"TH_scorch_{i}", [p0, p1], 0.017, [1.2, 0.35], mat_crack_dark, col, root, bevel_res=8, samples_per_seg=3, uv_scale=(1.0, 1.0))

    add_box("TH_crack_core", (0.028, 0.045, 0.095), (-0.156, -0.058, 0.255), (0.08, 0.12, 0.35), mat_glitch_w, col, root, bevel=0.005, uv_scale=None)
    crack_segs = [
        ((-0.154, -0.060, 0.27), (-0.154, -0.060, 0.36), 0.013, mat_glitch_v),
        ((-0.154, -0.060, 0.27), (-0.146, -0.068, 0.19), 0.014, mat_glitch_c),
        ((-0.146, -0.068, 0.19), (-0.138, -0.075, 0.12), 0.009, mat_glitch_v),
        ((-0.152, -0.060, 0.25), (-0.125, -0.102, 0.28), 0.012, mat_glitch_c),
        ((-0.152, -0.060, 0.22), (-0.120, -0.106, 0.18), 0.010, mat_glitch_v),
        ((-0.156, -0.055, 0.25), (-0.160, 0.015, 0.29), 0.010, mat_glitch_c),
    ]
    for i, (p0, p1, r, m) in enumerate(crack_segs):
        add_tapered_tube(f"TH_crack_{i}", [p0, p1], r, [1.1, 0.6], m, col, root, bevel_res=8, samples_per_seg=3, uv_scale=(1.0, 1.0))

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
        add_box(f"TH_voxel_{i}", (sz, sz, sz), loc, (0.2 * i, 0.35 * i, 0.15 * i), m, col, vox_parent, bevel=0.002, uv_scale=None)
    return root


# ---------------------------------------------------------------------------
# ASSET 4: Legendäre Lootbox (Default Royal Purple / World-1 ?-Block Gold!)
# ---------------------------------------------------------------------------
def build_legendary_lootbox(col, pbr, theme, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_legendary_lootbox", None)
    root.location = pos
    link_to_col(root, col)

    is_qblock = theme["lootbox_qblock"]
    mat_panel = make_mat(
        "MAT_loot_panel",
        pbr_set=pbr["carved_purple"],
        metallic=0.28 if is_qblock else 0.22,
        coat=0.65 if is_qblock else 0.55,
        normal_strength=0.16 if is_qblock else 0.18,
    )
    mat_gold = make_mat("MAT_loot_gold", pbr_set=pbr["hammered_gold"], metallic=0.92, coat=0.48, normal_strength=0.25)
    mat_gold_dark = make_mat("MAT_loot_gold_dark", (0.28, 0.14, 0.03), roughness=0.52, metallic=0.65)
    rune_col = (1.0, 0.86, 0.22) if is_qblock else (0.76, 0.24, 1.0)
    mat_rune = make_mat("MAT_loot_rune", rune_col, roughness=0.14, emission=rune_col, emission_strength=4.8 if is_qblock else 4.5)
    mat_glow = make_mat("MAT_loot_glow", (1.0, 0.80, 0.24), roughness=0.10, emission=(1.0, 0.76, 0.20), emission_strength=6.5)
    mat_halo = make_mat("MAT_loot_halo", (1.0, 0.78, 0.24), roughness=0.10, emission=(1.0, 0.76, 0.22), emission_strength=2.8, alpha=0.24)
    mat_tag = make_mat("MAT_loot_tag", roughness=0.84, image=build_lootbox_tag_image(f"TEX_{theme['id']}_lootbox_tag"))
    mat_rope = make_mat("MAT_loot_rope", (0.68, 0.56, 0.36), roughness=0.90)

    add_box("LB_base", (0.72, 0.50, 0.34), (0, 0, 0.17), (0, 0, 0), mat_panel, col, root, bevel=0.024, uv_scale=1.6)
    add_box("LB_gold_bottom", (0.78, 0.56, 0.068), (0, 0, 0.034), (0, 0, 0), mat_gold, col, root, bevel=0.014, uv_scale=2.2)
    for sx in (-0.345, 0.345):
        for sy in (-0.232, 0.232):
            add_box(f"LB_corner_{sx:.1f}_{sy:.1f}", (0.088, 0.088, 0.355), (sx, sy, 0.175), (0, 0, 0), mat_gold, col, root, bevel=0.013, uv_scale=2.2)
            for rz in (0.09, 0.18, 0.27):
                add_uv_sphere(f"LB_riv_fb_{sx:.2f}_{sy:.2f}_{rz:.2f}", 0.012, (sx, sy + (0.044 if sy > 0 else -0.044), rz), (1, 0.6, 1), mat_gold, col, root, segs=10, rings=8, uv_scale=2.5)
                add_uv_sphere(f"LB_riv_lr_{sx:.2f}_{sy:.2f}_{rz:.2f}", 0.012, (sx + (0.044 if sx > 0 else -0.044), sy, rz), (0.6, 1, 1), mat_gold, col, root, segs=10, rings=8, uv_scale=2.5)
    for rx in (-0.22, -0.11, 0.11, 0.22):
        add_uv_sphere(f"LB_briv_f_{rx:.2f}", 0.011, (rx, -0.282, 0.035), (1, 0.6, 1), mat_gold, col, root, segs=10, rings=8, uv_scale=2.5)
        add_uv_sphere(f"LB_briv_b_{rx:.2f}", 0.011, (rx, 0.282, 0.035), (1, 0.6, 1), mat_gold, col, root, segs=10, rings=8, uv_scale=2.5)

    add_box("LB_rim_lower", (0.78, 0.56, 0.046), (0, 0, 0.335), (0, 0, 0), mat_gold, col, root, bevel=0.009, uv_scale=2.2)
    add_box("ANIM_lootbox_glow", (0.68, 0.46, 0.046), (0, 0, 0.365), (0, 0, 0), mat_glow, col, root, bevel=0.008, uv_scale=None)
    add_box("LB_glow_halo", (0.76, 0.54, 0.095), (0, 0, 0.375), (0, 0, 0), mat_halo, col, root, bevel=0.025, uv_scale=None)

    lid_pivot = bpy.data.objects.new("LB_lid_pivot", None)
    lid_pivot.location = (0, 0.24, 0.372)
    lid_pivot.rotation_euler = (-0.115, 0, 0)
    link_to_col(lid_pivot, col)
    parent_keep_local(lid_pivot, root)

    # Seamless cylindrical UVs on curved chest lid arch!
    add_cyl("LB_lid_arch", 0.25, 0.25, 0.72, (0, -0.24, 0.01), (0, math.pi * 0.5, 0), mat_panel, col, lid_pivot, 36, uv_mode="cyl_x", uv_scale=1.0)
    for bx in (-0.34, 0.0, 0.34):
        add_cyl(f"LB_lid_band_{bx:.1f}", 0.274, 0.274, 0.068 if bx == 0 else 0.078, (bx, -0.24, 0.01), (0, math.pi * 0.5, 0), mat_gold, col, lid_pivot, 36, bevel=0.006, uv_mode="cyl_x", uv_scale=1.0)
        for ang_deg in (20, 65, 115, 160):
            ar = math.radians(ang_deg)
            add_uv_sphere(f"LB_lriv_{bx:.1f}_{ang_deg}", 0.011, (bx, -0.24 + 0.274 * math.cos(ar), 0.01 + 0.274 * math.sin(ar)), (1, 1, 1), mat_gold, col, lid_pivot, segs=10, rings=8, uv_scale=2.5)

    for sx in (-0.19, 0.19):
        for side_y in (-0.253, 0.253):
            add_box(f"LB_rt_{sx:.2f}_{side_y:.2f}", (0.155, 0.016, 0.016), (sx, side_y, 0.265), (0, 0, 0), mat_rune, col, root, bevel=0.002, uv_scale=None)
            add_box(f"LB_rb_{sx:.2f}_{side_y:.2f}", (0.155, 0.016, 0.016), (sx, side_y, 0.110), (0, 0, 0), mat_rune, col, root, bevel=0.002, uv_scale=None)
            add_box(f"LB_rl_{sx:.2f}_{side_y:.2f}", (0.016, 0.016, 0.170), (sx - 0.070, side_y, 0.188), (0, 0, 0), mat_rune, col, root, bevel=0.002, uv_scale=None)
            add_box(f"LB_rr_{sx:.2f}_{side_y:.2f}", (0.016, 0.016, 0.170), (sx + 0.070, side_y, 0.188), (0, 0, 0), mat_rune, col, root, bevel=0.002, uv_scale=None)
        add_cyl(f"LB_lid_rune_{sx:.2f}", 0.259, 0.259, 0.022, (sx, -0.24, 0.01), (0, math.pi * 0.5, 0), mat_rune, col, lid_pivot, 28, uv_scale=None)

    add_torus("LB_lock_shackle", 0.062, 0.019, (0, -0.280, 0.326), (math.pi * 0.5, 0, 0), mat_gold, col, root, uv_scale=2.5)
    add_box("LB_lock_body", (0.172, 0.070, 0.160), (0, -0.288, 0.228), (0, 0, 0), mat_gold, col, root, bevel=0.018, uv_scale=2.6)
    add_box("LB_lock_inlay", (0.132, 0.016, 0.122), (0, -0.320, 0.228), (0, 0, 0), mat_gold_dark, col, root, bevel=0.006, uv_scale=None)
    add_extruded_question_mark((0.0, -0.330, 0.228), (0, 0, 0), mat_gold, col, root)

    add_tapered_tube("LB_tag_string", [(0.36, -0.15, 0.35), (0.422, -0.185, 0.28), (0.432, -0.195, 0.215)], 0.006, [1.0, 0.9, 1.0], mat_rope, col, root, bevel_res=8, uv_scale=(1.0, 1.0))
    add_box("LB_tag_card", (0.120, 0.010, 0.180), (0.440, -0.196, 0.126), (0.04, 0.16, -0.26), mat_tag, col, root, bevel=0.003, uv_scale=None)
    add_decal_plane("LB_tag_decal_f", 0.115, 0.174, (0.438, -0.203, 0.126), (0.04, 0.16, -0.26), mat_tag, col, root)
    add_decal_plane("LB_tag_decal_b", 0.115, 0.174, (0.442, -0.189, 0.126), (-0.04, -0.16, math.pi - 0.26), mat_tag, col, root)
    return root


# ---------------------------------------------------------------------------
# ASSET 5: Grauer T-Pose-NPC (Smooth Primer Resin + Optional W01 Mini Cap!)
# ---------------------------------------------------------------------------
def build_tpose_npc(col, pbr, theme, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_tpose_npc", None)
    root.location = pos
    link_to_col(root, col)

    mat_gray = make_mat("MAT_tpose_gray", pbr_set=pbr["resin"], normal_strength=0.16)
    mat_base = make_mat("MAT_tpose_base", (0.20, 0.22, 0.25), roughness=0.72)

    add_cyl("TP_base", 0.33, 0.295, 0.056, (0, 0, 0.028), (0, 0, 0), mat_base, col, root, 40, bevel=0.008, uv_scale=None)
    for side, sx in (("L", 0.105), ("R", -0.105)):
        add_box(f"TP_boot_{side}", (0.118, 0.22, 0.095), (sx, -0.042, 0.102), (0, 0, 0), mat_gray, col, root, bevel=0.022, uv_scale=2.2)
        add_box(f"TP_sole_{side}", (0.122, 0.228, 0.025), (sx, -0.042, 0.068), (0, 0, 0), mat_base, col, root, bevel=0.005, uv_scale=None)
        add_cyl(f"TP_leg_{side}", 0.072, 0.095, 0.67, (sx, 0, 0.465), (0, 0, 0), mat_gray, col, root, 22, uv_mode="cyl_z", uv_scale=1.5)
        add_uv_sphere(f"TP_knee_{side}", 0.062, (sx, -0.068, 0.48), (1.0, 0.72, 1.05), mat_gray, col, root, segs=16, rings=12, uv_scale=2.2)

    add_box("TP_pelvis", (0.32, 0.22, 0.145), (0, 0, 0.84), (0, 0, 0), mat_gray, col, root, bevel=0.032, uv_scale=2.2)
    add_box("TP_belt", (0.35, 0.245, 0.055), (0, 0, 0.90), (0, 0, 0), mat_base, col, root, bevel=0.012, uv_scale=None)
    for px in (-0.13, -0.05, 0.05, 0.13):
        add_box(f"TP_pouch_{px:.2f}", (0.056, 0.048, 0.075), (px, -0.135, 0.895), (0, 0, 0), mat_gray, col, root, bevel=0.010, uv_scale=2.2)
    add_box("TP_chest", (0.41, 0.27, 0.46), (0, 0, 1.15), (0, 0, 0), mat_gray, col, root, bevel=0.055, uv_scale=2.0)
    add_box("TP_plate_f", (0.31, 0.06, 0.28), (0, -0.130, 1.20), (0.08, 0, 0), mat_gray, col, root, bevel=0.020, uv_scale=2.0)
    add_box("TP_backpack", (0.26, 0.13, 0.31), (0, 0.175, 1.18), (0, 0, 0), mat_gray, col, root, bevel=0.025, uv_scale=2.0)
    for side, sx in (("L", 0.245), ("R", -0.245)):
        sgn = 1.0 if sx > 0 else -1.0
        add_uv_sphere(f"TP_pauldron_{side}", 0.110, (sx, 0, 1.325), (1.06, 1.04, 0.90), mat_gray, col, root, uv_scale=2.2)
        add_cyl(f"TP_arm_{side}", 0.058, 0.048, 0.56, (sx + 0.28 * sgn, 0, 1.29), (0, math.pi * 0.5 * sgn, 0), mat_gray, col, root, 20, uv_mode="cyl_x", uv_scale=1.5)
        add_uv_sphere(f"TP_elbow_{side}", 0.056, (sx + 0.29 * sgn, 0.02, 1.29), (1.0, 0.9, 0.95), mat_gray, col, root, segs=12, rings=10, uv_scale=2.2)
        add_sculpted_hand(f"TP_hand_{side}", (sx + 0.58 * sgn, 0, 1.29), (0, math.pi * 0.5 * -sgn, 0), 0.15, mat_gray, col, root, finger_scale=1.05)

    add_cyl("TP_neck", 0.068, 0.068, 0.09, (0, 0, 1.40), (0, 0, 0), mat_gray, col, root, 18, uv_scale=None)
    add_uv_sphere("TP_head", 0.132, (0, 0, 1.54), (0.94, 0.98, 1.05), mat_gray, col, root, uv_scale=2.2)
    add_uv_sphere("TP_helmet", 0.152, (0, 0.012, 1.595), (1.09, 1.08, 0.74), mat_gray, col, root, uv_scale=2.2)
    add_box("TP_visor", (0.165, 0.055, 0.046), (0, -0.125, 1.548), (0, 0, 0), mat_base, col, root, bevel=0.012, uv_scale=None)
    add_box("TP_chin", (0.135, 0.065, 0.065), (0, -0.112, 1.482), (0, 0, 0), mat_gray, col, root, bevel=0.018, uv_scale=2.2)

    if theme["tpose_cap"]:
        # Cheeky unpainted matte-gray miniature Mushroom/Kart racing cap!
        add_mario_racing_cap("TP_w01_cap", (0.0, 0.015, 1.662), (-0.08, 0.0, 0.0), 0.88, mat_gray, mat_base, col, root)
    return root


# ---------------------------------------------------------------------------
# ASSET 6: Geklaute Sims-Poolleiter (Silky Chrome + Diamond Tread + W01 Curbs!)
# ---------------------------------------------------------------------------
def build_sims_pool_ladder(col, pbr, theme, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_sims_pool_ladder", None)
    root.location = pos
    link_to_col(root, col)

    mat_chrome = make_mat("MAT_ladder_chrome", pbr_set=pbr["brushed_steel"], metallic=0.96, coat=0.65, normal_strength=0.10)
    mat_step = make_mat("MAT_ladder_step", pbr_set=pbr["diamond_tread"], metallic=0.58, normal_strength=0.62)
    mat_rubber = make_mat("MAT_ladder_rubber", (0.09, 0.12, 0.17), roughness=0.84)
    mat_curb_red = make_mat("MAT_ladder_w01_red", (0.86, 0.08, 0.07), roughness=0.45) if theme["ladder_curb_stripes"] else mat_rubber
    mat_curb_wht = make_mat("MAT_ladder_w01_wht", (0.95, 0.94, 0.90), roughness=0.45) if theme["ladder_curb_stripes"] else mat_rubber

    for side, sx in (("L", 0.28), ("R", -0.28)):
        pts = [(sx, -0.02, 0.0), (sx, -0.02, 0.95), (sx, -0.01, 1.18), (sx, 0.08, 1.38), (sx, 0.28, 1.44), (sx, 0.44, 1.32), (sx, 0.48, 1.08), (sx, 0.48, 0.72)]
        add_tapered_tube(f"PL_rail_{side}", pts, 0.029, [1.0] * len(pts), mat_chrome, col, root, bevel_res=14, samples_per_seg=6, uv_scale=(1.0, 2.5))
        add_cyl(f"PL_foot_{side}", 0.038, 0.038, 0.032, (sx, -0.02, 0.016), (0, 0, 0), mat_curb_red if (side == "L" and theme["ladder_curb_stripes"]) else mat_rubber, col, root, 22, bevel=0.004, uv_scale=None)
        if theme["ladder_curb_stripes"] and side == "R":
            add_cyl(f"PL_foot_band_{side}", 0.039, 0.039, 0.016, (sx, -0.02, 0.020), (0, 0, 0), mat_curb_wht, col, root, 22, uv_scale=None)
        add_cyl(f"PL_flange_b_{side}", 0.068, 0.056, 0.028, (sx, 0.48, 0.73), (0, 0, 0), mat_chrome, col, root, 24, bevel=0.005, uv_scale=None)
        add_torus(f"PL_flange_ring_{side}", 0.064, 0.006, (sx, 0.48, 0.720), (0, 0, 0), mat_curb_red, col, root, uv_scale=None)

    for i, z in enumerate((0.20, 0.45, 0.70, 0.95)):
        add_box(f"PL_step_{i}", (0.52, 0.122, 0.032), (0, -0.02, z), (0, 0, 0), mat_step, col, root, bevel=0.008, uv_scale=3.2)
        if theme["ladder_curb_stripes"]:
            for k in range(5):
                seg_w = 0.088
                ox = -0.176 + k * seg_w
                add_box(f"PL_curb_{i}_{k}", (seg_w - 0.002, 0.026, 0.009), (ox, -0.048, z + 0.018), (0, 0, 0), mat_curb_red if (k % 2 == 0) else mat_curb_wht, col, root, bevel=0.002, uv_scale=None)
        else:
            add_box(f"PL_step_grip_{i}", (0.44, 0.024, 0.008), (0, -0.048, z + 0.018), (0, 0, 0), mat_rubber, col, root, bevel=0.002, uv_scale=None)
        for sx in (-0.28, 0.28):
            add_uv_sphere(f"PL_bolt_{i}_{sx:.2f}", 0.010, (sx * 1.09, -0.02, z), (0.6, 1, 1), mat_chrome, col, root, segs=10, rings=8, uv_scale=None)
    return root


# ---------------------------------------------------------------------------
# Presentation Stage (Studio Slate OR Kart-Track Asphalt + Red-White Curbs!)
# ---------------------------------------------------------------------------
def build_stage_pedestal(col, pbr, theme):
    root = bpy.data.objects.new("STAGE_pedestal", None)
    link_to_col(root, col)
    mat_slate = make_mat("MAT_stage_slate", pbr_set=pbr["slate"], metallic=0.10, normal_strength=0.22 if theme["stage_kart_curb"] else 0.18)
    mat_gold = make_mat("MAT_stage_gold", pbr_set=pbr["hammered_gold"], metallic=0.88, normal_strength=0.24)
    mat_block = make_mat("MAT_stage_block", (0.11, 0.13, 0.18), roughness=0.44, metallic=0.24)

    add_cyl("STAGE_disc", 3.35, 3.25, 0.16, (0, 0.2, -0.08), (0, 0, 0), mat_slate, col, root, 64, bevel=0.025, uv_mode="box", uv_scale=0.35)
    if theme["stage_kart_curb"]:
        # Alternating red-and-white Mario-Kart racing curbs around turntable rim!
        mat_red = make_mat("MAT_stage_curb_red", (0.84, 0.075, 0.065), roughness=0.40, coat=0.3)
        mat_wht = make_mat("MAT_stage_curb_wht", (0.95, 0.94, 0.91), roughness=0.40, coat=0.3)
        segs = 32
        r_mid = 3.28
        arc_len = (2.0 * math.pi * r_mid) / segs
        for i in range(segs):
            ang = (2.0 * math.pi * i) / segs
            cx = r_mid * math.cos(ang)
            cy = 0.2 + r_mid * math.sin(ang)
            add_box(f"STAGE_curb_{i}", (0.14, arc_len * 1.02, 0.075), (cx, cy, 0.012), (0, 0, ang), mat_red if (i % 2 == 0) else mat_wht, col, root, bevel=0.012, uv_scale=None)
    else:
        add_torus("STAGE_rim", 3.28, 0.032, (0, 0.2, 0.0), (0, 0, 0), mat_gold, col, root, major_seg=64, minor_seg=12, uv_scale=1.2)

    add_cyl("STAGE_thermos_riser", 0.30, 0.28, 0.42, (0.35, -0.10, 0.21), (0, 0, 0), mat_block, col, root, 40, bevel=0.025, uv_scale=None)
    add_cyl("STAGE_navi_ring", 0.24, 0.24, 0.024, (-0.82, -0.35, 0.012), (0, 0, 0), mat_block, col, root, 32, bevel=0.006, uv_scale=None)
    return root


# ---------------------------------------------------------------------------
# Studio Lighting, Cameras & WebP glTF 2.0 Exporter
# ---------------------------------------------------------------------------
def select_hierarchy(obj):
    bpy.ops.object.select_all(action="DESELECT")
    stack = [obj]
    while stack:
        cur = stack.pop()
        cur.select_set(True)
        stack.extend(cur.children)
    bpy.context.view_layer.objects.active = obj


def export_glb(filepath, use_selection=True):
    """Export glTF 2.0 Binary with embedded WebP textures (crisp 512px, ~50-65% smaller!)."""
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        use_selection=use_selection,
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=85,
    )
    return filepath


def export_single_asset(root, filename, out_dir=None):
    target_dir = out_dir if out_dir is not None else LIB_DIR
    os.makedirs(target_dir, exist_ok=True)
    orig = root.location.copy()
    root.location = (0.0, 0.0, 0.0)
    bpy.context.view_layer.update()
    select_hierarchy(root)
    out_path = os.path.join(target_dir, filename)
    export_glb(out_path, use_selection=True)
    root.location = orig
    bpy.context.view_layer.update()
    return out_path


def setup_studio_cameras(col, theme):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = (
        "AgX" if "AgX" in [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items] else "Filmic"
    )

    world = bpy.data.worlds.get("World") or bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = theme["world_bg"]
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

    add_light("KeyLight", "AREA", (3.5, -5.0, 5.2), (0.95, 0.0, 0.62), 620.0, (1.0, 0.94, 0.86), size=3.2)
    add_light("FillLight", "AREA", (-4.8, -3.5, 3.2), (1.15, 0.0, -0.92), 270.0, (0.76, 0.86, 1.0), size=4.0)
    add_light("RimLight", "AREA", (0.2, 5.2, 4.4), (-1.05, 0.0, 3.14), 410.0, (0.72, 0.84, 1.0), size=4.2)

    def aim_camera(name, loc, target, lens=40):
        cdata = bpy.data.cameras.new(name)
        cdata.lens = lens
        cobj = bpy.data.objects.new(name, cdata)
        cobj.location = loc
        cobj.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        link_to_col(cobj, col)
        return cobj

    cams = {
        "front": aim_camera("CAM_front", (0.0, -6.55, 2.55), (0.0, 0.25, 0.90), lens=38),
        "back": aim_camera("CAM_back", (-0.6, 6.55, 2.65), (0.0, 0.22, 0.90), lens=38),
        # Close-up framed cleanly from coffee-holding hand to hair crown!
        "closeup_niemand": aim_camera("CAM_close_hn", (-1.82, -1.78, 1.52), (-2.10, -0.06, 1.43), lens=44),
        # Close-up of right hand, right pocket & World-1 pocket mushroom
        "closeup_hand_r": aim_camera("CAM_hand_r", (-2.68, -0.68, 0.92), (-2.37, -0.09, 0.87), lens=50),
        # Close-up of ribbed tennis socks & 3-stripe Adiletten slides
        "closeup_feet": aim_camera("CAM_feet", (-1.85, -0.95, 0.24), (-2.15, -0.05, 0.14), lens=50),
        # Full-body Book-1–3 sheet comparisons (showing white socks & 3-stripe Adiletten clearly!)
        "niemand_full": aim_camera("CAM_hn_full", (-2.15, -4.45, 1.00), (-2.15, -0.05, 0.92), lens=40),
        "niemand_side": aim_camera("CAM_hn_side", (-6.15, -0.05, 1.00), (-2.15, -0.05, 0.92), lens=40),
        "closeup_props": aim_camera("CAM_close_props", (0.45, -2.85, 1.15), (0.42, -0.15, 0.72), lens=42),
    }
    scene.camera = cams["front"]
    return cams


def build_core_parade(theme_id="default"):
    base_theme = dict(WORLD_THEMES.get(theme_id, WORLD_THEMES["default"]))
    plugin = WORLD_STYLE_BUILDERS.get(theme_id) or {}
    if "world_bg" in plugin:
        base_theme["world_bg"] = plugin["world_bg"]
    if "label" in plugin:
        base_theme["label"] = plugin["label"]

    clear_scene()
    pbr = plugin["build_pbr"]() if "build_pbr" in plugin else build_pbr_library(theme_id)
    col_assets = ensure_collection("CORE_ASSETS")
    col_stage = ensure_collection("STAGE")
    col_studio = ensure_collection("STUDIO")

    stage_fn = plugin.get("build_stage_pedestal", build_stage_pedestal)
    hn_fn = plugin.get("build_herr_niemand", build_herr_niemand)
    nb_fn = plugin.get("build_navibot_404", build_navibot_404)
    th_fn = plugin.get("build_glitch_thermos", build_glitch_thermos)
    lb_fn = plugin.get("build_legendary_lootbox", build_legendary_lootbox)
    tp_fn = plugin.get("build_tpose_npc", build_tpose_npc)
    pl_fn = plugin.get("build_sims_pool_ladder", build_sims_pool_ladder)

    suffix = f"-{plugin['file_suffix']}" if plugin.get("file_suffix") else ""
    stage_fn(col_stage, pbr, base_theme)
    assets = [
        (hn_fn(col_assets, pbr, base_theme, (-2.15, -0.05, 0.0)), f"herr-niemand{suffix}.glb"),
        (nb_fn(col_assets, pbr, base_theme, (-0.82, -0.35, 0.88)), f"navibot-404{suffix}.glb"),
        (th_fn(col_assets, pbr, base_theme, (0.35, -0.10, 0.42)), f"glitch-thermos{suffix}.glb"),
        (lb_fn(col_assets, pbr, base_theme, (1.58, -0.05, 0.0)), f"legendary-lootbox{suffix}.glb"),
        (tp_fn(col_assets, pbr, base_theme, (-1.18, 1.72, 0.0)), f"tpose-npc{suffix}.glb"),
        (pl_fn(col_assets, pbr, base_theme, (1.05, 1.48, 0.0)), f"sims-pool-ladder{suffix}.glb"),
    ]
    cams = setup_studio_cameras(col_studio, base_theme)
    bpy.context.view_layer.update()
    return {
        "theme": base_theme,
        "col_assets": col_assets,
        "col_stage": col_stage,
        "assets": assets,
        "cams": cams,
    }
