import math
import os
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Euler

import core_assets as ca
import styles.style_w01_mario as sw01


# ---------------------------------------------------------------------------
# World 1 Asset Pack PBR Suite (extends style_w01_mario.build_pbr_w01)
# ---------------------------------------------------------------------------
def make_mushroom_spots_pbr(name, base_rgb, spot_rgb=(0.985, 0.968, 0.935), seed=201, roughness=0.22):
    """Seamless spherical polka-dot texture (angular distance on unit sphere => ZERO pole distortion!)."""
    S = 512
    yy, xx = np.meshgrid(
        np.linspace(0, 1, S, endpoint=False),
        np.linspace(0, 1, S, endpoint=False),
        indexing="ij",
    )
    # Match core_assets.apply_spherical_uv: v=0.5 at equator, v=1.0 at +Z pole
    lon = (xx - 0.5) * (2.0 * math.pi)
    lat = (yy - 0.5) * math.pi
    clat = np.cos(lat)
    sx = clat * np.sin(lon)
    sy = -clat * np.cos(lon)
    sz = np.sin(lat)

    # Curated iconic Mushroom-cap spot centers (normalized unit vectors) & angular radii (radians)
    spots = [(0.0, 0.0, 1.0, 0.36)]
    for k in range(5):
        a = k * (2.0 * math.pi / 5.0) + 0.18
        el = math.radians(38.0)
        spots.append((math.cos(el) * math.sin(a), -math.cos(el) * math.cos(a), math.sin(el), 0.30))
    for k in range(6):
        a = k * (2.0 * math.pi / 6.0) + 0.52
        el = math.radians(8.0)
        spots.append((math.cos(el) * math.sin(a), -math.cos(el) * math.cos(a), math.sin(el), 0.25))

    mask = np.zeros((S, S), dtype=np.float32)
    for cx, cy, cz, rad in spots:
        dot = np.clip(sx * cx + sy * cy + sz * cz, -1.0, 1.0)
        ang = np.arccos(dot)
        m = np.clip((rad + 0.018 - ang) / 0.022, 0.0, 1.0)
        mask = np.maximum(mask, m)

    n = ca._tileable_noise(S, [(10, 0.45), (36, 0.35), (96, 0.20)], seed=seed)
    br, bg, bb = base_rgb
    sr, sg, sb = spot_rgb
    r = (br + (n - 0.5) * 0.035) * (1.0 - mask) + (sr + (n - 0.5) * 0.02) * mask
    g = (bg + (n - 0.5) * 0.030) * (1.0 - mask) + (sg + (n - 0.5) * 0.02) * mask
    b = (bb + (n - 0.5) * 0.030) * (1.0 - mask) + (sb + (n - 0.5) * 0.02) * mask

    h = 0.55 * n + 0.14 * mask
    return (
        ca._np_to_image(f"PBR_{name}_col", ca._rgb_to_rgba(np.stack([r, g, b], axis=-1)), "sRGB"),
        ca._np_to_image(f"PBR_{name}_nrm", ca._height_to_normal_rgba(h, 0.55), "Non-Color"),
        ca._np_to_image(f"PBR_{name}_rgh", ca._gray_to_rgba(roughness + (1.0 - n) * 0.06 + mask * 0.04), "Non-Color"),
    )


def _build_hex_distance_grid(size, cells=8):
    """Fast vectorized tileable hexagonal edge-distance map for Blue Spiny Shell plating."""
    yy, xx = np.meshgrid(
        np.linspace(0, cells, size, endpoint=False),
        np.linspace(0, cells, size, endpoint=False),
        indexing="ij",
    )
    # Use periodic triangular/hex lattice approximation via axial wrapping
    best_seam = np.ones((size, size), dtype=np.float32)
    hx = xx * 1.0
    hy = yy * 1.1547005
    q = np.floor(hx).astype(np.int32)
    r = np.floor(hy).astype(np.int32)

    pts = []
    # 2 staggered offset sub-grids for clean seamless hex tiling
    min_d1 = np.full((size, size), 1e9, dtype=np.float32)
    min_d2 = np.full((size, size), 1e9, dtype=np.float32)
    span_y = cells * 1.1547005
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            rr = (r + dy)
            row_off = 0.5 * (rr % 2)
            px = (q + dx) + row_off + 0.5
            py = (rr + 0.5)
            # Periodic distance
            ddx = xx - px
            ddy = hy - py
            ddx = ddx - np.round(ddx / cells) * cells
            ddy = ddy - np.round(ddy / span_y) * span_y
            d2 = ddx * ddx + ddy * ddy
            closer = d2 < min_d1
            min_d2 = np.where(closer, min_d1, np.minimum(min_d2, d2))
            min_d1 = np.where(closer, d2, min_d1)
    edge = np.sqrt(min_d2) - np.sqrt(min_d1)
    best_seam = np.clip(edge / 0.14, 0.0, 1.0)
    return best_seam


def _build_kart_badge_image(name, number_str, ring_rgb=(0.12, 0.14, 0.18), num_rgb=(0.86, 0.07, 0.07)):
    """Crisp 256×256 circular alpha-masked racing number decal (ZERO square corners)."""
    S = 256
    img, buf = ca.make_rgba_image(name, S, S, fill=(0.0, 0.0, 0.0, 0.0))
    for y in range(S):
        for x in range(S):
            d = math.hypot(x - 128.0, y - 128.0)
            if d <= 122.0:
                a_bg = 1.0 if d <= 119.5 else max(0.0, (122.0 - d) / 2.5)
                ca.blend_px(buf, S, S, x, y, 0.985, 0.975, 0.955, a_bg)
            if 103.0 <= d <= 117.0:
                edge = min(abs(d - 105.0), abs(d - 115.0))
                a = 1.0 if 105.0 <= d <= 115.0 else max(0.0, 1.0 - edge / 2.2)
                ca.blend_px(buf, S, S, x, y, ring_rgb[0], ring_rgb[1], ring_rgb[2], a)

    col = (num_rgb[0], num_rgb[1], num_rgb[2], 1.0)
    sh = (0.08, 0.08, 0.12, 0.28)
    if number_str == "1":
        segs = [
            (132, 62, 132, 194, 18),
            (92, 62, 172, 62, 12),
            (96, 158, 132, 194, 14),
        ]
    elif number_str == "7":
        segs = [
            (78, 188, 178, 188, 16),
            (176, 186, 108, 60, 17),
            (108, 128, 166, 128, 10),
        ]
    else:
        segs = [
            (96, 66, 160, 66, 14),
            (96, 190, 160, 190, 14),
            (96, 66, 96, 190, 14),
            (160, 66, 160, 190, 14),
        ]
    for x0, y0, x1, y1, th in segs:
        ca.draw_segment(buf, S, S, x0 + 5, y0 - 5, x1 + 5, y1 - 5, th, sh)
    for x0, y0, x1, y1, th in segs:
        ca.draw_segment(buf, S, S, x0, y0, x1, y1, th, col)
    return ca.finalize_image(img, buf)


def build_pbr_w01_pack():
    lib = sw01.build_pbr_w01()
    S = 512
    yy, xx = np.meshgrid(
        np.linspace(0, 1, S, endpoint=False),
        np.linspace(0, 1, S, endpoint=False),
        indexing="ij",
    )

    # 1) Iconic Polka-Dot Mushroom Caps (red hero + blue/green/yellow helpers for Phase 3!)
    lib["mushroom_spots_red"] = make_mushroom_spots_pbr("w01_shroom_red", (0.87, 0.085, 0.075), seed=201, roughness=0.20)
    lib["mushroom_spots_blue"] = make_mushroom_spots_pbr("w01_shroom_blue", (0.10, 0.36, 0.90), seed=202, roughness=0.20)
    lib["mushroom_spots_green"] = make_mushroom_spots_pbr("w01_shroom_green", (0.10, 0.72, 0.24), seed=203, roughness=0.20)

    # 2) Sunny Cream Stucco (Mushroom House walls)
    n_st = ca._tileable_noise(S, [(6, 0.45), (20, 0.30), (64, 0.25)], seed=204)
    n_st_f = ca._tileable_noise(S, [(112, 0.6), (224, 0.4)], seed=205)
    h_st = 0.55 * n_st + 0.45 * n_st_f
    col_st = np.stack([
        0.955 + (h_st - 0.5) * 0.06,
        0.902 + (h_st - 0.5) * 0.06,
        0.798 + (h_st - 0.5) * 0.065,
    ], axis=-1)
    lib["stucco_cream"] = (
        ca._np_to_image("PBR_w01_stucco_col", ca._rgb_to_rgba(col_st), "sRGB"),
        ca._np_to_image("PBR_w01_stucco_nrm", ca._height_to_normal_rgba(h_st, 1.35), "Non-Color"),
        ca._np_to_image("PBR_w01_stucco_rgh", ca._gray_to_rgba(0.76 + (1.0 - h_st) * 0.14), "Non-Color"),
    )

    # 3) Classic Mario Terracotta Brick Block (4 staggered courses × 2 bricks per tile)
    rows = 4.0
    cols = 2.0
    row_idx = np.floor(yy * rows).astype(np.int32)
    rx = (xx * cols + 0.5 * (row_idx % 2)) % 1.0
    ry = (yy * rows) % 1.0
    mortar_x = np.minimum(rx, 1.0 - rx)
    mortar_y = np.minimum(ry, 1.0 - ry)
    brick_mask = np.clip((mortar_x - 0.032) / 0.028, 0.0, 1.0) * np.clip((mortar_y - 0.055) / 0.040, 0.0, 1.0)
    n_br = ca._tileable_noise(S, [(12, 0.4), (44, 0.35), (128, 0.25)], seed=206)
    cell_var = ((row_idx * 17 + np.floor(xx * cols + 0.5 * (row_idx % 2)).astype(np.int32) * 31) % 7) / 6.0 - 0.5
    h_br = brick_mask * (0.82 + 0.18 * n_br)
    r_br = (0.74 + cell_var * 0.08 + (n_br - 0.5) * 0.08) * brick_mask + 0.34 * (1.0 - brick_mask)
    g_br = (0.31 + cell_var * 0.04 + (n_br - 0.5) * 0.05) * brick_mask + 0.17 * (1.0 - brick_mask)
    b_br = (0.14 + cell_var * 0.02 + (n_br - 0.5) * 0.03) * brick_mask + 0.09 * (1.0 - brick_mask)
    lib["terracotta_brick"] = (
        ca._np_to_image("PBR_w01_brick_col", ca._rgb_to_rgba(np.stack([r_br, g_br, b_br], axis=-1)), "sRGB"),
        ca._np_to_image("PBR_w01_brick_nrm", ca._height_to_normal_rgba(h_br, 3.2), "Non-Color"),
        ca._np_to_image("PBR_w01_brick_rgh", ca._gray_to_rgba(0.68 + (1.0 - brick_mask) * 0.24 + (1.0 - n_br) * 0.08), "Non-Color"),
    )

    # 4) Chunky Kart Tire Rubber with diagonal chevron tread
    tread_ang = np.abs(xx - 0.5) * 2.0
    tread_wave = np.sin((yy * 18.0 - tread_ang * 1.4) * 2.0 * math.pi)
    groove = np.clip((tread_wave + 0.15) / 0.30, 0.0, 1.0)
    center_rib = np.clip((0.08 - np.abs(xx - 0.5)) / 0.02, 0.0, 1.0)
    h_tr = np.maximum(groove * 0.75 + 0.25, center_rib * 0.85)
    n_tr = ca._tileable_noise(S, [(24, 0.5), (96, 0.5)], seed=207)
    base_tr = 0.075 + h_tr * 0.035 + (n_tr - 0.5) * 0.018
    col_tr = np.stack([base_tr, base_tr * 1.03, base_tr * 1.12], axis=-1)
    lib["tire_rubber"] = (
        ca._np_to_image("PBR_w01_tire_col", ca._rgb_to_rgba(col_tr), "sRGB"),
        ca._np_to_image("PBR_w01_tire_nrm", ca._height_to_normal_rgba(h_tr + n_tr * 0.12, 3.0), "Non-Color"),
        ca._np_to_image("PBR_w01_tire_rgh", ca._gray_to_rgba(0.70 + (1.0 - h_tr) * 0.18), "Non-Color"),
    )

    # 5) Glossy Blue Spiny Shell Hexagonal Plating
    hex_mask = _build_hex_distance_grid(S, cells=7)
    n_bs = ca._tileable_noise(S, [(12, 0.5), (64, 0.5)], seed=208)
    plate_col = np.stack([
        (0.055 + (n_bs - 0.5) * 0.025) * hex_mask + 0.018 * (1.0 - hex_mask),
        (0.285 + (n_bs - 0.5) * 0.045) * hex_mask + 0.095 * (1.0 - hex_mask),
        (0.880 + (n_bs - 0.5) * 0.040) * hex_mask + 0.420 * (1.0 - hex_mask),
    ], axis=-1)
    lib["blue_shell_hex"] = (
        ca._np_to_image("PBR_w01_bshell_col", ca._rgb_to_rgba(plate_col), "sRGB"),
        ca._np_to_image("PBR_w01_bshell_nrm", ca._height_to_normal_rgba(hex_mask * 0.85 + n_bs * 0.10, 2.2), "Non-Color"),
        ca._np_to_image("PBR_w01_bshell_rgh", ca._gray_to_rgba(0.11 + (1.0 - hex_mask) * 0.30 + (1.0 - n_bs) * 0.04), "Non-Color"),
    )

    # 6) Rainbow Mario-Kart Boost Pad Chevrons (pointing toward -Y / yy decreasing)
    chev_u = np.abs(xx - 0.5) * 2.0
    phase = (yy * 3.0 + chev_u * 1.15) % 1.0
    band = np.floor((yy * 3.0 + chev_u * 1.15) * 5.0).astype(np.int32) % 5
    palette = np.array([
        [0.08, 0.90, 1.00],  # cyan
        [0.24, 0.95, 0.25],  # lime
        [1.00, 0.90, 0.12],  # yellow
        [1.00, 0.46, 0.08],  # orange
        [0.98, 0.18, 0.72],  # magenta
    ], dtype=np.float32)
    rgb_bo = palette[band]
    sep = np.clip((np.abs(phase - 0.5) - 0.04) / 0.03, 0.0, 1.0)
    rgb_bo = rgb_bo * (0.45 + 0.55 * sep[:, :, None])
    border_x = np.clip((np.minimum(xx, 1.0 - xx) - 0.06) / 0.02, 0.0, 1.0)
    rgb_bo = rgb_bo * border_x[:, :, None] + np.array([0.96, 0.97, 1.0])[None, None, :] * (1.0 - border_x[:, :, None]) * 0.35
    lib["boost_rainbow_img"] = ca._np_to_image("TEX_w01_boost_rainbow", ca._rgb_to_rgba(rgb_bo), "sRGB")

    # 7) Warm Stylized Cartoon Wood (Mushroom House door, flowerboxes, tree trunk)
    n_wd = ca._tileable_noise(S, [(6, 0.45), (24, 0.35), (80, 0.20)], seed=209)
    grain = 0.5 + 0.5 * np.sin((xx * 18.0 + n_wd * 2.8) * 2.0 * math.pi)
    h_wd = 0.65 * grain + 0.35 * n_wd
    col_wd = np.stack([
        0.42 + (h_wd - 0.5) * 0.16,
        0.24 + (h_wd - 0.5) * 0.11,
        0.12 + (h_wd - 0.5) * 0.06,
    ], axis=-1)
    lib["wood_warm"] = (
        ca._np_to_image("PBR_w01_wood_col", ca._rgb_to_rgba(col_wd), "sRGB"),
        ca._np_to_image("PBR_w01_wood_nrm", ca._height_to_normal_rgba(h_wd, 2.0), "Non-Color"),
        ca._np_to_image("PBR_w01_wood_rgh", ca._gray_to_rgba(0.68 + (1.0 - h_wd) * 0.16), "Non-Color"),
    )

    # 8) Racing Number Badges ("1" and "7")
    lib["kart_badge_1"] = _build_kart_badge_image("TEX_w01_kart_badge_1", "1", ring_rgb=(0.86, 0.07, 0.07), num_rgb=(0.12, 0.14, 0.20))
    lib["kart_badge_7"] = _build_kart_badge_image("TEX_w01_kart_badge_7", "7", ring_rgb=(0.08, 0.32, 0.86), num_rgb=(0.08, 0.24, 0.72))

    # 9) Cheeky Toad-face blush skin image (smooth porcelain peach)
    n_tf = ca._tileable_noise(256, [(10, 0.5), (36, 0.5)], seed=210)
    lib["toad_skin"] = (
        ca._np_to_image(
            "PBR_w01_toad_skin_col",
            ca._rgb_to_rgba(np.stack([0.97 + (n_tf - 0.5) * 0.02, 0.81 + (n_tf - 0.5) * 0.02, 0.68 + (n_tf - 0.5) * 0.02], axis=-1)),
            "sRGB",
        ),
        ca._np_to_image("PBR_w01_toad_skin_nrm", ca._height_to_normal_rgba(n_tf, 0.35), "Non-Color"),
        ca._np_to_image("PBR_w01_toad_skin_rgh", ca._gray_to_rgba(0.46 + (1.0 - n_tf) * 0.06), "Non-Color"),
    )

    # 10) Clean Cartoon Asphalt (isotropic speckle — ZERO horizontal banding!)
    n_as_lo = ca._tileable_noise(S, [(8, 0.4), (24, 0.35), (64, 0.25)], seed=211)
    n_as_hi = ca._tileable_noise(S, [(128, 0.55), (256, 0.45)], seed=212)
    h_as = 0.45 * n_as_lo + 0.55 * n_as_hi
    val_as = 0.145 + (h_as - 0.5) * 0.055
    col_as = np.stack([val_as * 0.96, val_as * 0.99, val_as * 1.12], axis=-1)
    lib["clean_asphalt"] = (
        ca._np_to_image("PBR_w01_asph_col", ca._rgb_to_rgba(col_as), "sRGB"),
        ca._np_to_image("PBR_w01_asph_nrm", ca._height_to_normal_rgba(h_as, 1.4), "Non-Color"),
        ca._np_to_image("PBR_w01_asph_rgh", ca._gray_to_rgba(0.76 + (1.0 - h_as) * 0.14), "Non-Color"),
    )

    # 11) Clean Fluffy Leaf Canopy Texture (ZERO lawn-mower stripes!)
    n_lf_lo = ca._tileable_noise(256, [(6, 0.45), (18, 0.35), (48, 0.20)], seed=213)
    n_lf_hi = ca._tileable_noise(256, [(72, 0.6), (144, 0.4)], seed=214)
    h_lf = 0.5 * n_lf_lo + 0.5 * n_lf_hi
    col_lf = np.stack([
        0.13 + (h_lf - 0.5) * 0.06,
        0.54 + (h_lf - 0.5) * 0.12,
        0.12 + (h_lf - 0.5) * 0.04,
    ], axis=-1)
    lib["cartoon_leaves"] = (
        ca._np_to_image("PBR_w01_leaves_col", ca._rgb_to_rgba(col_lf), "sRGB"),
        ca._np_to_image("PBR_w01_leaves_nrm", ca._height_to_normal_rgba(h_lf, 1.8), "Non-Color"),
        ca._np_to_image("PBR_w01_leaves_rgh", ca._gray_to_rgba(0.66 + (1.0 - h_lf) * 0.14), "Non-Color"),
    )

    return lib


def _add_mushroom_dome(name, radius, height, rim_z, mat_cap, mat_under, col, parent, segs=40):
    """True flat-bottomed plump mushroom cap dome with seamless spherical polka-dot UVs."""
    # Profile starts from center underside, curves up over rolled bottom rim, rises smoothly to crown
    prof = [
        (0.0, rim_z + 0.04),
        (radius * 0.72, rim_z + 0.04),
        (radius * 0.94, rim_z + 0.00),
        (radius * 1.03, rim_z + height * 0.14),
        (radius * 1.06, rim_z + height * 0.30),
        (radius * 1.00, rim_z + height * 0.50),
        (radius * 0.87, rim_z + height * 0.70),
        (radius * 0.65, rim_z + height * 0.86),
        (radius * 0.36, rim_z + height * 0.96),
        (0.0, rim_z + height),
    ]
    dome = ca.create_folded_lathe(name, prof, segs, mat_cap, col, parent, uv_repeat=(1.0, 1.0))
    # Map spherical UVs relative to dome equator near rim so polka-dots stay 100% round!
    ca.apply_spherical_uv(dome, center=(0.0, 0.0, rim_z + height * 0.12), front_neg_y=True)
    # Soft white/cream rim lip hiding seam under cap
    if mat_under is not None:
        ca.add_cyl(f"{name}_under", radius * 0.90, radius * 0.70, 0.08, (0.0, 0.0, rim_z + 0.015), (0, 0, 0), mat_under, col, parent, segs, bevel=0.02, uv_scale=None)
    return dome


# ---------------------------------------------------------------------------
# Local Helpers
# ---------------------------------------------------------------------------
def _make_root(name, col, pos=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0)):
    root = bpy.data.objects.new(name, None)
    root.location = pos
    root.rotation_euler = rot
    ca.link_to_col(root, col)
    return root


def _add_wheel(prefix, pos, radius, width, mat_tire, mat_rim, mat_metal, col, parent):
    """Chunky Mario-Kart tire with rounded sidewall torus, recessed hub rim & 5 lug bolts."""
    grp = bpy.data.objects.new(prefix, None)
    grp.location = pos
    ca.link_to_col(grp, col)
    ca.parent_keep_local(grp, parent)

    ca.add_cyl(f"{prefix}_tire", radius, radius, width, (0, 0, 0), (0, math.pi * 0.5, 0), mat_tire, col, grp, 28, bevel=0.028, uv_mode="cyl_x", uv_scale=2.0)
    ca.add_torus(f"{prefix}_sw_l", radius * 0.84, radius * 0.16, (width * 0.38, 0, 0), (0, math.pi * 0.5, 0), mat_tire, col, grp, major_seg=28, minor_seg=10, uv_scale=None)
    ca.add_torus(f"{prefix}_sw_r", radius * 0.84, radius * 0.16, (-width * 0.38, 0, 0), (0, math.pi * 0.5, 0), mat_tire, col, grp, major_seg=28, minor_seg=10, uv_scale=None)

    side_sgn = 1.0 if pos[0] >= 0.0 else -1.0
    ca.add_cyl(f"{prefix}_rim", radius * 0.58, radius * 0.58, width * 1.02, (0, 0, 0), (0, math.pi * 0.5, 0), mat_rim, col, grp, 22, bevel=0.012, uv_scale=None)
    ca.add_cyl(f"{prefix}_cap", radius * 0.22, radius * 0.18, 0.036, (side_sgn * width * 0.53, 0, 0), (0, math.pi * 0.5, 0), mat_metal, col, grp, 16, bevel=0.005, uv_scale=None)
    for i in range(5):
        a = i * (2.0 * math.pi / 5.0)
        ca.add_uv_sphere(
            f"{prefix}_lug_{i}",
            0.014,
            (side_sgn * width * 0.525, radius * 0.38 * math.cos(a), radius * 0.38 * math.sin(a)),
            (0.65, 1.0, 1.0),
            mat_metal,
            col,
            grp,
            segs=10,
            rings=8,
            uv_scale=None,
        )
    return grp


# ---------------------------------------------------------------------------
# ASSET 1 & 2: Chunky Illumination Mario-Kart Racer (parameterized color/wing!)
# ---------------------------------------------------------------------------
KART_PRESETS = {
    "red": {
        "body": (0.76, 0.032, 0.032),
        "accent": (0.96, 0.95, 0.92),
        "rim": (0.96, 0.74, 0.08),
        "badge": "kart_badge_1",
        "seat": (0.12, 0.10, 0.14),
    },
    "blue": {
        "body": (0.038, 0.19, 0.78),
        "accent": (0.96, 0.97, 0.99),
        "rim": (0.20, 0.80, 0.98),
        "badge": "kart_badge_7",
        "seat": (0.11, 0.12, 0.17),
    },
    "green": {
        "body": (0.045, 0.54, 0.11),
        "accent": (0.96, 0.95, 0.90),
        "rim": (0.95, 0.80, 0.10),
        "badge": "kart_badge_1",
        "seat": (0.12, 0.11, 0.14),
    },
    "yellow": {
        "body": (0.92, 0.66, 0.03),
        "accent": (0.18, 0.15, 0.22),
        "rim": (0.90, 0.92, 0.96),
        "badge": "kart_badge_7",
        "seat": (0.13, 0.11, 0.14),
    },
}


def build_w01_kart(col, pbr, pos=(0, 0, 0), rot_z=0.0, color_key="red", number_str="1", with_spoiler=False):
    preset = KART_PRESETS.get(color_key, KART_PRESETS["red"])
    name = f"ASSET_w01_kart_{color_key}"
    root = _make_root(name, col, pos=pos, rot=(0.0, 0.0, rot_z))

    mat_body = ca.make_mat(f"MAT_w01_kart_body_{color_key}", preset["body"], roughness=0.16, metallic=0.18, coat=1.0)
    mat_accent = ca.make_mat(f"MAT_w01_kart_acc_{color_key}", preset["accent"], roughness=0.22, coat=0.75)
    mat_rim = ca.make_mat(f"MAT_w01_kart_rim_{color_key}", preset["rim"], roughness=0.22, metallic=0.65, coat=0.70)
    mat_tire = ca.make_mat("MAT_w01_tire", pbr_set=pbr["tire_rubber"], normal_strength=0.65)
    mat_bumper = ca.make_mat("MAT_w01_bumper", (0.11, 0.12, 0.14), roughness=0.62, metallic=0.08)
    mat_seat = ca.make_mat(f"MAT_w01_seat_{color_key}", preset["seat"], roughness=0.72, sheen=0.18)
    mat_chrome = ca.make_mat("MAT_w01_chrome", pbr_set=pbr["brushed_steel"], metallic=0.96, coat=0.55, normal_strength=0.06)
    mat_dark = ca.make_mat("MAT_w01_dark_hole", (0.025, 0.025, 0.032), roughness=0.88)
    mat_badge = ca.make_mat(
        f"MAT_w01_badge_{color_key}_{number_str}",
        (1, 1, 1),
        roughness=0.22,
        coat=0.75,
        image=pbr[preset["badge"]],
        alpha_clip_img=True,
    )
    mat_headlight = ca.make_mat("MAT_w01_hl_glow", (1.0, 0.96, 0.80), roughness=0.08, emission=(1.0, 0.94, 0.72), emission_strength=2.2)

    # Low chunky chassis pan + dark front/side wrap-around rubber bumper!
    ca.add_box("K_chassis", (0.64, 1.18, 0.14), (0, 0.02, 0.21), (0, 0, 0), mat_bumper, col, root, bevel=0.04, uv_scale=None)
    ca.add_torus("K_front_bumper", 0.34, 0.056, (0, -0.50, 0.18), (0, 0, 0), mat_bumper, col, root, major_seg=28, minor_seg=10, scale=(1.12, 0.82, 0.92), uv_scale=None)
    ca.add_box("K_rear_bumper", (0.74, 0.14, 0.10), (0, 0.68, 0.20), (0, 0, 0), mat_bumper, col, root, bevel=0.035, uv_scale=None)

    # Glossy rounded Kart nose cowling + racing stripe + proud number decal sitting cleanly ON TOP!
    ca.add_box("K_nose", (0.50, 0.54, 0.26), (0, -0.34, 0.35), (0.18, 0, 0), mat_body, col, root, bevel=0.085, uv_scale=None)
    ca.add_uv_sphere("K_nose_tip", 0.22, (0, -0.56, 0.28), (1.08, 0.96, 0.64), mat_body, col, root, segs=22, rings=14, uv_scale=None)
    ca.add_box("K_stripe", (0.12, 0.28, 0.030), (0, -0.18, 0.495), (0.18, 0, 0), mat_accent, col, root, bevel=0.010, uv_scale=None)
    # Round white front racing number plate tilted neatly ABOVE the sloped nose — 100% readable!
    ca.add_cyl("K_badge_base", 0.145, 0.142, 0.028, (0, -0.455, 0.470), (math.pi * 0.5 - 1.12, 0, 0), mat_accent, col, root, 28, bevel=0.005, uv_scale=None)
    ca.add_decal_plane("K_badge_dec", 0.265, 0.265, (0, -0.464, 0.486), (-1.12, 0, 0), mat_badge, col, root)

    # Cute round front Kart headlights pulled forward cleanly
    for sx in (-0.21, 0.21):
        ca.add_cyl(f"K_hl_bezel_{sx:.2f}", 0.062, 0.056, 0.060, (sx, -0.59, 0.35), (math.pi * 0.5, 0, 0), mat_chrome, col, root, 18, bevel=0.006, uv_scale=None)
        ca.add_uv_sphere(f"K_hl_lens_{sx:.2f}", 0.046, (sx, -0.614, 0.35), (1.0, 0.48, 1.0), mat_headlight, col, root, segs=14, rings=10, uv_scale=None)

    # Side engine pods (Kühler / Seitenkästen)
    for side, sx in (("L", 0.365), ("R", -0.365)):
        ca.add_box(f"K_pod_{side}", (0.20, 0.62, 0.20), (sx, 0.06, 0.29), (0, 0, 0), mat_body, col, root, bevel=0.055, uv_scale=None)
        ca.add_box(f"K_pod_stripe_{side}", (0.04, 0.48, 0.055), (sx + (0.095 if sx > 0 else -0.095), 0.06, 0.30), (0, 0, 0), mat_accent, col, root, bevel=0.014, uv_scale=None)

    # Rear engine cowl + chrome roll bar + sporty bucket seat!
    ca.add_box("K_engine", (0.48, 0.38, 0.29), (0, 0.44, 0.37), (-0.10, 0, 0), mat_body, col, root, bevel=0.06, uv_scale=None)
    ca.add_box("K_engine_block", (0.34, 0.22, 0.18), (0, 0.54, 0.31), (0, 0, 0), mat_chrome, col, root, bevel=0.025, uv_scale=None)
    ca.add_box("K_seat_base", (0.42, 0.36, 0.09), (0, 0.14, 0.29), (0, 0, 0), mat_seat, col, root, bevel=0.032, uv_scale=None)
    ca.add_box("K_seat_back", (0.42, 0.11, 0.40), (0, 0.31, 0.48), (-0.24, 0, 0), mat_seat, col, root, bevel=0.038, uv_scale=None)
    ca.add_tapered_tube(
        "K_rollbar",
        [(-0.20, 0.37, 0.40), (-0.19, 0.40, 0.72), (0.0, 0.41, 0.76), (0.19, 0.40, 0.72), (0.20, 0.37, 0.40)],
        0.024,
        [1.0] * 5,
        mat_chrome,
        col,
        root,
        bevel_res=10,
        samples_per_seg=4,
        uv_scale=(1.0, 1.0),
    )

    # Steering column & chunky steering wheel
    ca.add_cyl("K_steer_col", 0.026, 0.022, 0.28, (0, -0.22, 0.46), (-0.52, 0, 0), mat_chrome, col, root, 14, uv_scale=None)
    ca.add_torus("K_steer_wheel", 0.115, 0.022, (0, -0.14, 0.56), (1.05, 0, 0), mat_bumper, col, root, major_seg=24, minor_seg=10, uv_scale=None)
    ca.add_cyl("K_steer_hub", 0.042, 0.042, 0.032, (0, -0.14, 0.56), (1.05, 0, 0), mat_accent, col, root, 16, bevel=0.005, uv_scale=None)

    # Twin chunky angled chrome exhaust pipes at the back!
    for side, sx in (("L", 0.22), ("R", -0.22)):
        pts = [(sx * 0.78, 0.44, 0.38), (sx * 1.12, 0.58, 0.46), (sx * 1.24, 0.74, 0.62)]
        ca.add_tapered_tube(f"K_pipe_{side}", pts, 0.046, [0.85, 1.0, 1.22], mat_chrome, col, root, bevel_res=12, samples_per_seg=4, uv_scale=(1.0, 1.0))
        ca.add_cyl(f"K_pipe_hole_{side}", 0.040, 0.040, 0.030, (sx * 1.25, 0.75, 0.63), (0.85, 0, -0.18 if sx > 0 else 0.18), mat_dark, col, root, 16, uv_scale=None)

    # Optional Rear Racing Spoiler (Sport variant, e.g. Blue Kart #7!)
    if with_spoiler:
        for sx in (-0.22, 0.22):
            ca.add_box(f"K_wing_strut_{sx:.2f}", (0.045, 0.12, 0.26), (sx, 0.58, 0.64), (-0.18, 0, 0), mat_bumper, col, root, bevel=0.010, uv_scale=None)
        ca.add_box("K_wing_blade", (0.86, 0.22, 0.042), (0, 0.63, 0.77), (0.22, 0, 0), mat_body, col, root, bevel=0.012, uv_scale=None)
        for sx in (-0.43, 0.43):
            ca.add_box(f"K_wing_end_{sx:.2f}", (0.030, 0.28, 0.15), (sx, 0.63, 0.76), (0.16, 0, 0), mat_accent, col, root, bevel=0.008, uv_scale=None)

    # Visible front & rear axles + 4 chunky tires grounded cleanly at z=0!
    ca.add_cyl("K_axle_f", 0.028, 0.028, 0.88, (0, -0.42, 0.19), (0, math.pi * 0.5, 0), mat_chrome, col, root, 14, uv_scale=None)
    ca.add_cyl("K_axle_r", 0.034, 0.034, 0.94, (0, 0.44, 0.225), (0, math.pi * 0.5, 0), mat_chrome, col, root, 14, uv_scale=None)
    _add_wheel("K_wheel_FL", (0.43, -0.42, 0.19), 0.19, 0.16, mat_tire, mat_rim, mat_chrome, col, root)
    _add_wheel("K_wheel_FR", (-0.43, -0.42, 0.19), 0.19, 0.16, mat_tire, mat_rim, mat_chrome, col, root)
    _add_wheel("K_wheel_RL", (0.47, 0.44, 0.225), 0.225, 0.21, mat_tire, mat_rim, mat_chrome, col, root)
    _add_wheel("K_wheel_RR", (-0.47, 0.44, 0.225), 0.225, 0.21, mat_tire, mat_rim, mat_chrome, col, root)
    return root


# ---------------------------------------------------------------------------
# ASSET 3: Cute Toad-Style Mushroom Racer / Crowd NPC!
# ---------------------------------------------------------------------------
def build_w01_toad_racer(col, pbr, pos=(0, 0, 0), rot_z=0.0, cap_color="red", vest_color=(0.09, 0.30, 0.86)):
    root = _make_root("ASSET_w01_toad_racer", col, pos=pos, rot=(0.0, 0.0, rot_z))

    cap_key = f"mushroom_spots_{cap_color}" if f"mushroom_spots_{cap_color}" in pbr else "mushroom_spots_red"
    mat_cap = ca.make_mat(f"MAT_w01_toad_cap_{cap_color}", pbr_set=pbr[cap_key], coat=0.72, normal_strength=0.14)
    mat_skin = ca.make_mat("MAT_w01_toad_skin", pbr_set=pbr["toad_skin"], subsurface=0.12, normal_strength=0.08)
    mat_white = ca.make_mat("MAT_w01_toad_white", (0.97, 0.96, 0.93), roughness=0.45, sheen=0.22)
    mat_vest = ca.make_mat("MAT_w01_toad_vest", vest_color, roughness=0.42, sheen=0.28)
    mat_gold = ca.make_mat("MAT_w01_toad_gold", pbr_set=pbr["hammered_gold"], metallic=0.82, coat=0.50, normal_strength=0.14)
    mat_shoe = ca.make_mat("MAT_w01_toad_shoe", (0.36, 0.19, 0.09), roughness=0.36, coat=0.45)
    mat_eye = ca.make_mat("MAT_w01_toad_eye", (0.03, 0.03, 0.04), roughness=0.08, coat=1.0)
    mat_spec = ca.make_mat("MAT_w01_toad_spec", (1.0, 1.0, 1.0), roughness=0.05, emission=(1, 1, 1), emission_strength=0.8)
    mat_blush = ca.make_mat("MAT_w01_toad_blush", (0.96, 0.45, 0.42), roughness=0.60)
    mat_mouth = ca.make_mat("MAT_w01_toad_mouth", (0.72, 0.22, 0.20), roughness=0.48)

    # Chunky cartoon brown shoes grounded at z=0
    for side, sx in (("L", 0.105), ("R", -0.105)):
        ca.add_uv_sphere(f"TD_shoe_{side}", 0.098, (sx, -0.055, 0.072), (0.96, 1.48, 0.72), mat_shoe, col, root, segs=18, rings=12, uv_scale=None)
        ca.add_cyl(f"TD_sole_{side}", 0.084, 0.088, 0.026, (sx, -0.052, 0.015), (0, 0, 0), mat_skin, col, root, 18, bevel=0.004, uv_scale=None)

    # Cute puffy white bloomer pants + torso
    ca.add_uv_sphere("TD_pants", 0.195, (0.0, 0.0, 0.24), (1.06, 0.96, 0.80), mat_white, col, root, segs=24, rings=16, uv_scale=None)
    ca.add_uv_sphere("TD_shirt", 0.165, (0.0, 0.0, 0.41), (0.98, 0.88, 1.02), mat_white, col, root, segs=22, rings=16, uv_scale=None)

    # Iconic open blue vest with golden trim panels!
    for side, sx in (("L", 0.095), ("R", -0.095)):
        ca.add_box(f"TD_vest_front_{side}", (0.11, 0.15, 0.24), (sx, -0.055, 0.40), (0, 0, 0.16 if sx > 0 else -0.16), mat_vest, col, root, bevel=0.026, uv_scale=None)
        ca.add_box(f"TD_vest_trim_{side}", (0.022, 0.032, 0.23), (sx * 0.48, -0.132, 0.40), (0, 0, 0), mat_gold, col, root, bevel=0.006, uv_scale=None)
    ca.add_box("TD_vest_back", (0.29, 0.14, 0.24), (0.0, 0.085, 0.40), (0, 0, 0), mat_vest, col, root, bevel=0.035, uv_scale=None)

    # Expressive arms (left arm raised cheerfully clear of cap, right arm fist pumped!)
    l_pts = [(0.155, 0.0, 0.46), (0.285, -0.04, 0.54), (0.375, -0.08, 0.67)]
    ca.add_tapered_tube("TD_arm_L", l_pts, 0.050, [1.0, 0.94, 0.90], mat_skin, col, root, bevel_res=10, samples_per_seg=4, uv_scale=(1.0, 1.0))
    ca.add_uv_sphere("TD_glove_L", 0.068, (0.388, -0.085, 0.705), (1.0, 0.85, 1.08), mat_white, col, root, segs=16, rings=12, uv_scale=None)
    r_pts = [(-0.155, 0.0, 0.46), (-0.255, -0.06, 0.39), (-0.275, -0.14, 0.33)]
    ca.add_tapered_tube("TD_arm_R", r_pts, 0.050, [1.0, 0.94, 0.90], mat_skin, col, root, bevel_res=10, samples_per_seg=4, uv_scale=(1.0, 1.0))
    ca.add_uv_sphere("TD_glove_R", 0.068, (-0.278, -0.155, 0.32), (1.0, 1.0, 1.0), mat_white, col, root, segs=16, rings=12, uv_scale=None)

    # Cute round Pixar head + clearly visible glossy oval eyes + cheek blush + happy open smile!
    ca.add_uv_sphere("TD_head", 0.165, (0.0, -0.01, 0.65), (1.04, 1.00, 0.98), mat_skin, col, root, segs=26, rings=18, uv_scale=None)
    for side, sx in (("L", 0.056), ("R", -0.056)):
        ca.add_uv_sphere(f"TD_eye_{side}", 0.029, (sx, -0.158, 0.672), (0.72, 0.52, 1.56), mat_eye, col, root, segs=14, rings=10, uv_scale=None)
        ca.add_uv_sphere(f"TD_eye_hi_{side}", 0.010, (sx + 0.007, -0.172, 0.692), (1.0, 0.55, 1.0), mat_spec, col, root, segs=8, rings=6, uv_scale=None)
        ca.add_uv_sphere(f"TD_blush_{side}", 0.027, (sx * 1.92, -0.145, 0.628), (1.15, 0.45, 0.72), mat_blush, col, root, segs=12, rings=8, uv_scale=None)
    # Happy smile arc
    ca.add_tapered_tube(
        "TD_smile",
        [(-0.044, -0.166, 0.608), (0.0, -0.172, 0.588), (0.044, -0.166, 0.608)],
        0.010,
        [0.75, 1.25, 0.75],
        mat_mouth,
        col,
        root,
        bevel_res=8,
        samples_per_seg=4,
        uv_scale=(1.0, 1.0),
    )

    # True flat-bottomed plump Polka-Dot Mushroom Cap sitting cleanly ABOVE Toad's eyes!
    _add_mushroom_dome("TD_cap", 0.34, 0.44, 0.745, mat_cap, mat_white, col, root, segs=36)
    return root


# ---------------------------------------------------------------------------
# ASSET 4: Iconic Pilzhaus / Mushroom House!
# ---------------------------------------------------------------------------
def build_w01_mushroom_house(col, pbr, pos=(0, 0, 0), rot_z=0.0, cap_color="red"):
    root = _make_root("ASSET_w01_mushroom_house", col, pos=pos, rot=(0.0, 0.0, rot_z))

    cap_key = f"mushroom_spots_{cap_color}" if f"mushroom_spots_{cap_color}" in pbr else "mushroom_spots_red"
    mat_cap = ca.make_mat(f"MAT_w01_mh_cap_{cap_color}", pbr_set=pbr[cap_key], coat=0.72, normal_strength=0.18)
    mat_stucco = ca.make_mat("MAT_w01_mh_stucco", pbr_set=pbr["stucco_cream"], normal_strength=0.32)
    mat_stone = ca.make_mat("MAT_w01_mh_stone", (0.58, 0.56, 0.53), roughness=0.82)
    mat_wood = ca.make_mat("MAT_w01_mh_wood", pbr_set=pbr["wood_warm"], normal_strength=0.45)
    mat_brick = ca.make_mat("MAT_w01_mh_brick", pbr_set=pbr["terracotta_brick"], normal_strength=0.55)
    mat_shutter = ca.make_mat("MAT_w01_mh_shutter", (0.14, 0.42, 0.84), roughness=0.42, coat=0.28)
    mat_glass = ca.make_mat("MAT_w01_mh_glass", (1.0, 0.88, 0.48), roughness=0.12, emission=(1.0, 0.80, 0.34), emission_strength=1.4)
    mat_brass = ca.make_mat("MAT_w01_mh_brass", pbr_set=pbr["hammered_gold"], metallic=0.90, normal_strength=0.15)
    mat_gills = ca.make_mat("MAT_w01_mh_gills", (0.94, 0.86, 0.72), roughness=0.78)
    mat_leaf = ca.make_mat("MAT_w01_mh_leaf", (0.18, 0.62, 0.16), roughness=0.65)
    mat_fl_a = ca.make_mat("MAT_w01_mh_fl_a", (0.98, 0.32, 0.46), roughness=0.48)
    mat_fl_b = ca.make_mat("MAT_w01_mh_fl_b", (1.00, 0.82, 0.18), roughness=0.48)

    # Stone foundation + plump slightly tapered cream stucco cylinder body!
    ca.add_cyl("MH_base", 0.90, 0.84, 0.18, (0, 0, 0.09), (0, 0, 0), mat_stone, col, root, 36, bevel=0.025, uv_scale=None)
    body_prof = [
        (0.0, 0.16), (0.81, 0.16), (0.83, 0.55), (0.79, 0.95), (0.74, 1.32), (0.0, 1.32),
    ]
    ca.create_folded_lathe("MH_body", body_prof, 36, mat_stucco, col, root, uv_repeat=(3.0, 1.5))

    # Cozy stone step + arched wooden door + brass doorknob + iron hinge straps!
    ca.add_box("MH_step", (0.58, 0.28, 0.09), (0, -0.84, 0.045), (0, 0, 0), mat_stone, col, root, bevel=0.02, uv_scale=None)
    ca.add_box("MH_door_frame", (0.54, 0.14, 0.74), (0, -0.78, 0.46), (0, 0, 0), mat_wood, col, root, bevel=0.03, uv_scale=1.6)
    ca.add_cyl("MH_door_arch_f", 0.27, 0.27, 0.14, (0, -0.78, 0.82), (math.pi * 0.5, 0, 0), mat_wood, col, root, 22, bevel=0.02, uv_scale=None)
    ca.add_box("MH_door_panel", (0.42, 0.10, 0.68), (0, -0.815, 0.44), (0, 0, 0), mat_wood, col, root, bevel=0.02, uv_scale=2.2)
    ca.add_cyl("MH_door_arch_p", 0.21, 0.21, 0.10, (0, -0.815, 0.78), (math.pi * 0.5, 0, 0), mat_wood, col, root, 20, bevel=0.015, uv_scale=None)
    ca.add_uv_sphere("MH_knob", 0.036, (0.14, -0.88, 0.48), (1.0, 0.8, 1.0), mat_brass, col, root, segs=12, rings=10, uv_scale=None)
    for hz in (0.34, 0.64):
        ca.add_box(f"MH_hinge_{hz:.2f}", (0.28, 0.025, 0.034), (-0.06, -0.87, hz), (0, 0, 0), mat_stone, col, root, bevel=0.005, uv_scale=None)

    # 2 cozy round porthole windows on sides/front-quarters with blue shutters & flowerboxes!
    for idx, ang_deg in enumerate((-56, 56, 180)):
        ang = math.radians(ang_deg) - math.pi * 0.5
        r_win = 0.785
        wx, wy = r_win * math.cos(ang), r_win * math.sin(ang)
        rot_z_w = ang + math.pi * 0.5
        wgrp = bpy.data.objects.new(f"MH_win_{idx}", None)
        wgrp.location = (wx, wy, 0.86)
        wgrp.rotation_euler = (0, 0, rot_z_w)
        ca.link_to_col(wgrp, col)
        ca.parent_keep_local(wgrp, root)

        ca.add_torus(f"MH_wframe_{idx}", 0.165, 0.034, (0, -0.02, 0), (math.pi * 0.5, 0, 0), mat_wood, col, wgrp, major_seg=22, minor_seg=8, uv_scale=None)
        ca.add_cyl(f"MH_wglass_{idx}", 0.15, 0.15, 0.04, (0, -0.01, 0), (math.pi * 0.5, 0, 0), mat_glass, col, wgrp, 20, uv_scale=None)
        ca.add_box(f"MH_wcross_h_{idx}", (0.30, 0.024, 0.024), (0, -0.032, 0), (0, 0, 0), mat_wood, col, wgrp, bevel=0.004, uv_scale=None)
        ca.add_box(f"MH_wcross_v_{idx}", (0.024, 0.024, 0.30), (0, -0.032, 0), (0, 0, 0), mat_wood, col, wgrp, bevel=0.004, uv_scale=None)
        if idx < 2:
            for side, sx in (("L", 0.215), ("R", -0.215)):
                ca.add_box(f"MH_shutter_{idx}_{side}", (0.095, 0.036, 0.29), (sx, -0.022, 0), (0, 0, -0.28 if sx > 0 else 0.28), mat_shutter, col, wgrp, bevel=0.010, uv_scale=None)
            # Flowerbox below window
            ca.add_box(f"MH_fbox_{idx}", (0.34, 0.13, 0.095), (0, -0.075, -0.215), (0, 0, 0), mat_wood, col, wgrp, bevel=0.012, uv_scale=None)
            for fx, fm in ((-0.10, mat_fl_a), (0.0, mat_fl_b), (0.10, mat_fl_a)):
                ca.add_uv_sphere(f"MH_bush_{idx}_{fx:.2f}", 0.046, (fx, -0.075, -0.155), (1.15, 0.9, 0.78), mat_leaf, col, wgrp, segs=10, rings=8, uv_scale=None)
                ca.add_uv_sphere(f"MH_fl_{idx}_{fx:.2f}", 0.030, (fx, -0.088, -0.125), (1, 1, 0.85), fm, col, wgrp, segs=10, rings=8, uv_scale=None)

    # Cream ribbed mushroom underside + giant flat-bottomed spotted red mushroom cap dome (ZERO door overlap!)
    _add_mushroom_dome("MH_roof_cap", 1.12, 1.22, 1.26, mat_cap, mat_gills, col, root, segs=44)

    # Cozy slightly tilted terracotta brick chimney emerging solidly from the red dome slope!
    ca.add_box("MH_chimney", (0.28, 0.28, 0.62), (0.50, 0.22, 2.22), (-0.06, 0.12, 0.20), mat_brick, col, root, bevel=0.02, uv_scale=2.0)
    ca.add_box("MH_chimney_cap", (0.35, 0.35, 0.09), (0.54, 0.20, 2.52), (-0.06, 0.12, 0.20), mat_stone, col, root, bevel=0.018, uv_scale=None)
    return root


# ---------------------------------------------------------------------------
# ASSET 5: Iconic Emerald Warp-Pipe (matches sims-pool-ladder-w01 height!)
# ---------------------------------------------------------------------------
def build_w01_warp_pipe(col, pbr, pos=(0, 0, 0), rot_z=0.0):
    root = _make_root("ASSET_w01_warp_pipe", col, pos=pos, rot=(0.0, 0.0, rot_z))

    mat_pipe = ca.make_mat("MAT_w01_wp_green", pbr_set=pbr["warp_pipe_green"], metallic=0.10, coat=0.96, normal_strength=0.08)
    mat_dark = ca.make_mat("MAT_w01_wp_hole", (0.015, 0.022, 0.018), roughness=0.95)
    mat_base = ca.make_mat("MAT_w01_wp_base", (0.34, 0.36, 0.38), roughness=0.80)

    ca.add_cyl("WP_base_ring", 0.54, 0.52, 0.075, (0, 0, 0.0375), (0, 0, 0), mat_base, col, root, 40, bevel=0.012, uv_scale=None)
    # Hollow lathe pipe shaft + stepped flared lip + deep interior tube!
    pipe_prof = [
        (0.45, 0.06),
        (0.45, 0.96),
        (0.55, 0.97),
        (0.56, 1.00),
        (0.56, 1.32),
        (0.54, 1.35),
        (0.39, 1.35),
        (0.37, 1.31),
        (0.37, 0.42),
    ]
    ca.create_folded_lathe("WP_shell", pipe_prof, 44, mat_pipe, col, root, uv_repeat=(1.0, 1.0))
    # Pitch-black interior bottom cap
    ca.add_cyl("WP_hole_cap", 0.375, 0.375, 0.04, (0, 0, 0.42), (0, 0, 0), mat_dark, col, root, 36, uv_scale=None)
    return root


# ---------------------------------------------------------------------------
# ASSET 6: Floating Brick + Golden ?-Block Cluster!
# ---------------------------------------------------------------------------
def build_w01_block_cluster(col, pbr, pos=(0, 0, 0), rot_z=0.0):
    root = _make_root("ASSET_w01_block_cluster", col, pos=pos, rot=(0.0, 0.0, rot_z))

    mat_brick = ca.make_mat("MAT_w01_bc_brick", pbr_set=pbr["terracotta_brick"], normal_strength=0.65)
    mat_qb = ca.make_mat("MAT_w01_bc_qb", pbr_set=pbr["qblock_gold"], metallic=0.18, coat=0.78, normal_strength=0.14)
    mat_brown = ca.make_mat("MAT_w01_bc_brown", (0.24, 0.11, 0.02), roughness=0.52, metallic=0.35)
    mat_white = ca.make_mat("MAT_w01_bc_white", (0.99, 0.98, 0.94), roughness=0.16, coat=0.65, emission=(1.0, 0.98, 0.90), emission_strength=0.60)

    sz = 0.50
    zc = sz * 0.5
    # Flanking classic terracotta brick blocks
    for side, ox in (("L", -sz), ("R", sz)):
        ca.add_box(f"BC_brick_{side}", (sz - 0.008, sz - 0.008, sz - 0.008), (ox, 0, zc), (0, 0, 0), mat_brick, col, root, bevel=0.022, uv_scale=2.0)

    # Central Golden ?-Block with corner rivets + front/back 3D '?' marks!
    ca.add_box("BC_qblock", (sz, sz, sz), (0, 0, zc), (0, 0, 0), mat_qb, col, root, bevel=0.026, uv_scale=2.0)
    for rx in (-0.195, 0.195):
        for rz in (0.06, 0.44):
            for ry in (-0.254, 0.254):
                ca.add_uv_sphere(f"BC_riv_{rx:.2f}_{ry:.2f}_{rz:.2f}", 0.020, (rx, ry, rz), (1, 0.55, 1), mat_brown, col, root, segs=12, rings=8, uv_scale=None)
    sw01._add_block_question_3d("BC_q_front", (0, -0.258, zc), (0, 0, 0), 1.48, mat_white, mat_brown, col, root)
    sw01._add_block_question_3d("BC_q_back", (0, 0.258, zc), (0, 0, math.pi), 1.48, mat_white, mat_brown, col, root)
    return root


# ---------------------------------------------------------------------------
# ASSET 7: Iconic Spiny Blue Shell (Stachi-Panzer with feathered wings!)
# ---------------------------------------------------------------------------
def build_w01_blue_shell(col, pbr, pos=(0, 0, 0), rot=(0.0, 0.0, 0.0)):
    root = _make_root("ASSET_w01_blue_shell", col, pos=pos, rot=rot)

    mat_blue = ca.make_mat("MAT_w01_bs_shell", pbr_set=pbr["blue_shell_hex"], metallic=0.22, coat=1.0, normal_strength=0.45)
    mat_white = ca.make_mat("MAT_w01_bs_white", (0.97, 0.97, 0.99), roughness=0.20, coat=0.80)
    mat_belly = ca.make_mat("MAT_w01_bs_belly", (0.92, 0.84, 0.68), roughness=0.58)
    mat_dark = ca.make_mat("MAT_w01_bs_dark", (0.06, 0.09, 0.16), roughness=0.38, metallic=0.40)

    # Cream lower underbelly + cobalt-blue hex dome + crisp white equatorial rim!
    ca.add_uv_sphere("BS_belly", 0.30, (0, 0, 0.16), (1.0, 1.08, 0.52), mat_belly, col, root, segs=30, rings=16, uv_scale=None)
    ca.add_uv_sphere("BS_dome", 0.325, (0, 0, 0.20), (1.0, 1.08, 0.88), mat_blue, col, root, segs=36, rings=24, uv_mode="spherical")
    ca.add_torus("BS_rim", 0.318, 0.044, (0, 0, 0.165), (0, 0, 0), mat_white, col, root, major_seg=36, minor_seg=12, scale=(1.0, 1.08, 0.82), uv_scale=None)

    # 1 Top center spike + 5 perimeter ring spikes on dark collar rings!
    spike_dirs = [(Vector((0.0, 0.0, 1.0)), 0.155)]
    for k in range(5):
        ang = k * (2.0 * math.pi / 5.0) - math.pi * 0.5
        el = math.radians(40.0)
        d = Vector((math.cos(el) * math.cos(ang), math.cos(el) * math.sin(ang), math.sin(el))).normalized()
        spike_dirs.append((d, 0.145))

    for i, (d, sp_len) in enumerate(spike_dirs):
        surf = Vector((d.x * 0.305, d.y * 0.330, 0.20 + d.z * 0.270))
        q = d.to_track_quat("Z", "Y").to_euler()
        ca.add_cyl(f"BS_col_{i}", 0.056, 0.048, 0.032, surf, q, mat_dark, col, root, 16, bevel=0.005, uv_scale=None)
        tip_pos = surf + d * (sp_len * 0.52)
        ca.add_cyl(f"BS_spike_{i}", 0.046, 0.006, sp_len, tip_pos, q, mat_white, col, root, 16, uv_scale=None)

    # Pair of cute stylized white feathered wings!
    for side, sgn in (("L", 1.0), ("R", -1.0)):
        wgrp = bpy.data.objects.new(f"BS_wing_{side}", None)
        wgrp.location = (0.315 * sgn, 0.02, 0.23)
        wgrp.rotation_euler = (-0.18, -0.22 * sgn, 0.18 * sgn)
        ca.link_to_col(wgrp, col)
        ca.parent_keep_local(wgrp, root)
        for fi, (fy, fz, fl, fw, rot_y) in enumerate((
            (0.00, 0.11, 0.26, 0.085, -0.58),
            (0.03, 0.04, 0.22, 0.075, -0.35),
            (0.05, -0.02, 0.16, 0.064, -0.10),
        )):
            ca.add_uv_sphere(
                f"BS_feather_{side}_{fi}",
                0.05,
                (sgn * fl * 0.42, fy, fz),
                (fl / 0.10, 0.34, fw / 0.095),
                mat_white,
                col,
                wgrp,
                segs=14,
                rings=10,
                uv_scale=None,
            )
    return root


# ---------------------------------------------------------------------------
# ASSET 8: Slippery Cartoon Banana Peel (with cheeky Pixar eyes!)
# ---------------------------------------------------------------------------
def build_w01_banana_peel(col, pbr, pos=(0, 0, 0), rot_z=0.0):
    root = _make_root("ASSET_w01_banana_peel", col, pos=pos, rot=(0.0, 0.0, rot_z))

    mat_yel = ca.make_mat("MAT_w01_ban_yel", (0.98, 0.80, 0.08), roughness=0.22, coat=0.78)
    mat_stem = ca.make_mat("MAT_w01_ban_stem", (0.28, 0.17, 0.07), roughness=0.78)
    mat_core = ca.make_mat("MAT_w01_ban_core", (0.97, 0.93, 0.72), roughness=0.62)
    mat_eye = ca.make_mat("MAT_w01_ban_eye", (0.03, 0.03, 0.04), roughness=0.08, coat=1.0)
    mat_spec = ca.make_mat("MAT_w01_ban_spec", (1, 1, 1), roughness=0.05, emission=(1, 1, 1), emission_strength=0.6)

    # Central cream crown + chunky brown banana stem on top!
    ca.add_uv_sphere("BN_core", 0.085, (0, 0, 0.285), (0.98, 0.98, 0.92), mat_core, col, root, segs=18, rings=12, uv_scale=None)
    ca.add_tapered_tube(
        "BN_stem",
        [(0.0, 0.0, 0.34), (0.015, 0.012, 0.43), (0.032, 0.020, 0.48)],
        0.026,
        [1.15, 0.92, 0.85],
        mat_stem,
        col,
        root,
        bevel_res=10,
        samples_per_seg=4,
        uv_scale=(1.0, 1.0),
    )

    # 4 splayed curving yellow peels grounded solidly at z=0.02!
    for i in range(4):
        ang = i * (math.pi * 0.5) + math.pi * 0.25
        ca_v, sa_v = math.cos(ang), math.sin(ang)
        pts = [
            (0.055 * ca_v, 0.055 * sa_v, 0.28),
            (0.145 * ca_v, 0.145 * sa_v, 0.20),
            (0.225 * ca_v, 0.225 * sa_v, 0.065),
            (0.295 * ca_v, 0.295 * sa_v, 0.030),
        ]
        # Build flattened strap curve via tapered tube + tip nub
        peel = ca.add_tapered_tube(
            f"BN_peel_{i}",
            pts,
            0.056,
            [1.02, 1.12, 0.92, 0.42],
            mat_yel,
            col,
            root,
            bevel_res=10,
            samples_per_seg=5,
            scale_flat=(1.0, 1.0, 0.62),
            uv_scale=(1.0, 1.0),
        )
        ca.add_uv_sphere(f"BN_tip_{i}", 0.020, (0.302 * ca_v, 0.302 * sa_v, 0.032), (1, 1, 0.8), mat_stem, col, root, segs=10, rings=8, uv_scale=None)

    # Cheeky Pixar eyes facing -Y!
    for sx in (-0.034, 0.034):
        ca.add_uv_sphere(f"BN_eye_{sx:.3f}", 0.020, (sx, -0.078, 0.295), (0.76, 0.55, 1.48), mat_eye, col, root, segs=12, rings=8, uv_scale=None)
        ca.add_uv_sphere(f"BN_eye_hi_{sx:.3f}", 0.007, (sx + 0.005, -0.090, 0.308), (1, 0.6, 1), mat_spec, col, root, segs=8, rings=6, uv_scale=None)
    return root


# ---------------------------------------------------------------------------
# ASSET 9: Checkered Start/Finish Gantry Arch with Traffic Lights!
# ---------------------------------------------------------------------------
def build_w01_finish_arch(col, pbr, pos=(0, 0, 0), rot_z=0.0):
    root = _make_root("ASSET_w01_finish_arch", col, pos=pos, rot=(0.0, 0.0, rot_z))

    mat_red = ca.make_mat("MAT_w01_fa_red", (0.88, 0.07, 0.06), roughness=0.22, coat=0.72)
    mat_wht = ca.make_mat("MAT_w01_fa_wht", (0.97, 0.96, 0.94), roughness=0.24, coat=0.68)
    mat_finish = ca.make_mat("MAT_w01_fa_check", pbr_set=pbr["finish_check"], normal_strength=0.10)
    mat_metal = ca.make_mat("MAT_w01_fa_metal", pbr_set=pbr["brushed_steel"], metallic=0.88, coat=0.35, normal_strength=0.06)
    mat_base = ca.make_mat("MAT_w01_fa_base", (0.38, 0.40, 0.44), roughness=0.78)
    mat_dark = ca.make_mat("MAT_w01_fa_dark", (0.09, 0.10, 0.13), roughness=0.45, metallic=0.42)
    mat_lr = ca.make_mat("MAT_w01_fa_lr", (1.0, 0.14, 0.12), roughness=0.10, emission=(1.0, 0.12, 0.10), emission_strength=3.6)
    mat_ly = ca.make_mat("MAT_w01_fa_ly", (1.0, 0.80, 0.08), roughness=0.10, emission=(1.0, 0.78, 0.08), emission_strength=3.6)
    mat_lg = ca.make_mat("MAT_w01_fa_lg", (0.14, 0.98, 0.30), roughness=0.10, emission=(0.14, 0.98, 0.28), emission_strength=3.6)

    # Twin red-white striped racing gantry pillars grounded on concrete plinths
    for side, sx in (("L", -1.60), ("R", 1.60)):
        ca.add_box(f"FA_base_{side}", (0.48, 0.48, 0.22), (sx, 0, 0.11), (0, 0, 0), mat_base, col, root, bevel=0.03, uv_scale=None)
        for seg in range(7):
            z0 = 0.22 + seg * 0.34
            ca.add_cyl(f"FA_pil_{side}_{seg}", 0.14, 0.14, 0.345, (sx, 0, z0 + 0.17), (0, 0, 0), mat_red if (seg % 2 == 0) else mat_wht, col, root, 24, uv_scale=None)
        ca.add_uv_sphere(f"FA_cap_{side}", 0.175, (sx, 0, 2.66), (1, 1, 0.82), mat_red, col, root, segs=20, rings=14, uv_scale=None)

    # Horizontal truss beams + crisp checkered Start/Finish banner!
    for bz in (2.06, 2.58):
        ca.add_box(f"FA_beam_{bz:.2f}", (3.32, 0.14, 0.10), (0, 0, bz), (0, 0, 0), mat_metal, col, root, bevel=0.015, uv_scale=None)
    banner = ca.add_box("FA_banner", (3.00, 0.09, 0.48), (0, 0, 2.32), (0, 0, 0), mat_finish, col, root, bevel=0.012, uv_scale=None)
    bm = bmesh.new()
    bm.from_mesh(banner.data)
    uv_l = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for lp in f.loops:
            lp[uv_l].uv = ((lp.vert.co.x + 1.50) / 3.00, (lp.vert.co.z + 0.24) / 0.48)
    bm.to_mesh(banner.data)
    bm.free()

    # Central Start-Light Traffic Box hanging beneath the gantry — glowing lenses clearly visible from both sides!
    ca.add_cyl("FA_lbox_mount", 0.04, 0.04, 0.16, (0, 0, 2.00), (0, 0, 0), mat_metal, col, root, 12, uv_scale=None)
    ca.add_box("FA_lbox", (0.76, 0.22, 0.28), (0, 0, 1.82), (0, 0, 0), mat_dark, col, root, bevel=0.028, uv_scale=None)
    for lx, lm, lbl in ((-0.23, mat_lr, "R"), (0.0, mat_ly, "Y"), (0.23, mat_lg, "G")):
        for face_y, sgn in ((-0.120, -1.0), (0.120, 1.0)):
            ca.add_uv_sphere(f"FA_lens_{lbl}_{sgn:+.0f}", 0.072, (lx, face_y, 1.815), (1.0, 0.38, 1.0), lm, col, root, segs=18, rings=12, uv_scale=None)
            # Flat top rain visor ABOVE the lens (never blocking the glow!)
            ca.add_box(f"FA_visor_{lbl}_{sgn:+.0f}", (0.155, 0.070, 0.018), (lx, face_y + 0.028 * sgn, 1.895), (0, 0, 0), mat_dark, col, root, bevel=0.005, uv_scale=None)
    return root


# ---------------------------------------------------------------------------
# ASSET 10: Stylized Fluffy Cartoon Tree (matching style-a-mario.webp!)
# ---------------------------------------------------------------------------
def build_w01_cartoon_tree(col, pbr, pos=(0, 0, 0), rot_z=0.0):
    root = _make_root("ASSET_w01_cartoon_tree", col, pos=pos, rot=(0.0, 0.0, rot_z))

    mat_bark = ca.make_mat("MAT_w01_tree_bark", pbr_set=pbr["wood_warm"], normal_strength=0.55)
    mat_leaf_m = ca.make_mat("MAT_w01_tree_leaf_m", pbr_set=pbr["cartoon_leaves"], normal_strength=0.32, sheen=0.18)
    mat_leaf_hi = ca.make_mat("MAT_w01_tree_leaf_hi", (0.24, 0.68, 0.14), roughness=0.66, sheen=0.20)
    mat_leaf_dk = ca.make_mat("MAT_w01_tree_leaf_dk", (0.09, 0.40, 0.10), roughness=0.72, sheen=0.14)
    mat_fruit = ca.make_mat("MAT_w01_tree_fruit", (0.90, 0.08, 0.08), roughness=0.16, coat=0.92)

    # Gently curved cartoon trunk + flared root skirt grounded at z=0!
    trunk_pts = [(0.0, 0.0, 0.0), (0.04, -0.02, 0.42), (-0.02, 0.02, 0.85), (0.0, 0.0, 1.25)]
    ca.add_tapered_tube("TR_trunk", trunk_pts, 0.18, [1.35, 0.92, 0.78, 0.72], mat_bark, col, root, bevel_res=14, samples_per_seg=5, uv_scale=(1.5, 1.5))

    puffs = [
        ((0.00, 0.00, 1.56), 0.56, mat_leaf_m),
        ((0.36, -0.18, 1.38), 0.40, mat_leaf_hi),
        ((-0.38, -0.14, 1.40), 0.42, mat_leaf_dk),
        ((0.28, 0.28, 1.42), 0.38, mat_leaf_dk),
        ((-0.26, 0.28, 1.44), 0.40, mat_leaf_m),
        ((0.02, -0.34, 1.44), 0.38, mat_leaf_hi),
        ((0.00, 0.06, 1.94), 0.42, mat_leaf_hi),
        ((0.28, 0.02, 1.76), 0.30, mat_leaf_m),
        ((-0.28, -0.02, 1.78), 0.30, mat_leaf_hi),
    ]
    for i, (loc, rad, m) in enumerate(puffs):
        ca.add_uv_sphere(f"TR_puff_{i}", rad, loc, (1.06, 1.02, 0.92), m, col, root, segs=22, rings=14, uv_scale=1.2)

    for i, loc in enumerate(((0.42, -0.52, 1.42), (-0.38, -0.48, 1.56), (0.04, -0.70, 1.38))):
        ca.add_uv_sphere(f"TR_fruit_{i}", 0.068, loc, (1, 1, 0.94), mat_fruit, col, root, segs=14, rings=10, uv_scale=None)
    return root


# ---------------------------------------------------------------------------
# ASSET 11 (+ 4 individual sub-props): Track Traffic & Power-Up Props!
# ---------------------------------------------------------------------------
def build_w01_boost_pad(col, pbr, pos=(0, 0, 0), rot_z=0.0):
    root = _make_root("SUB_w01_boost_pad", col, pos=pos, rot=(0.0, 0.0, rot_z))
    mat_frame = ca.make_mat("MAT_w01_bp_frame", (0.20, 0.22, 0.28), roughness=0.40, metallic=0.65)
    mat_glow = ca.make_mat(
        "MAT_w01_bp_rainbow",
        (1, 1, 1),
        roughness=0.14,
        coat=0.80,
        image=pbr["boost_rainbow_img"],
        emission_image=True,
        emission_strength=1.45,
    )
    ca.add_box("BP_frame", (0.82, 1.06, 0.048), (0, 0, 0.024), (0, 0, 0), mat_frame, col, root, bevel=0.015, uv_scale=None)
    # Flush top glowing rainbow panel!
    top = ca.add_box("BP_panel", (0.72, 0.96, 0.022), (0, 0, 0.045), (0, 0, 0), mat_glow, col, root, bevel=0.005, uv_scale=None)
    bm = bmesh.new()
    bm.from_mesh(top.data)
    uv_l = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for lp in f.loops:
            lp[uv_l].uv = ((lp.vert.co.x + 0.36) / 0.72, (lp.vert.co.y + 0.48) / 0.96)
    bm.to_mesh(top.data)
    bm.free()
    return root


def build_w01_gold_coin(col, pbr, pos=(0, 0, 0), rot_z=0.0):
    root = _make_root("ANIM_w01_coin", col, pos=pos, rot=(0.0, 0.0, rot_z))
    mat_gold = ca.make_mat(
        "MAT_w01_coin_gold",
        pbr_set=pbr["hammered_gold"],
        metallic=0.90,
        coat=0.82,
        emission=(1.0, 0.78, 0.14),
        emission_strength=0.45,
        normal_strength=0.12,
    )
    mat_slot = ca.make_mat("MAT_w01_coin_slot", (0.76, 0.48, 0.04), roughness=0.35, metallic=0.78)
    ca.add_cyl("CN_disc", 0.21, 0.21, 0.058, (0, 0, 0.21), (math.pi * 0.5, 0, 0), mat_gold, col, root, 32, bevel=0.014, uv_scale=None)
    ca.add_torus("CN_rim", 0.195, 0.022, (0, 0, 0.21), (math.pi * 0.5, 0, 0), mat_gold, col, root, major_seg=32, minor_seg=10, uv_scale=None)
    ca.add_box("CN_slot_f", (0.048, 0.018, 0.20), (0, -0.028, 0.21), (0, 0, 0), mat_slot, col, root, bevel=0.005, uv_scale=None)
    ca.add_box("CN_slot_b", (0.048, 0.018, 0.20), (0, 0.028, 0.21), (0, 0, 0), mat_slot, col, root, bevel=0.005, uv_scale=None)
    return root


def build_w01_traffic_cone(col, pbr, pos=(0, 0, 0), rot_z=0.0):
    root = _make_root("SUB_w01_traffic_cone", col, pos=pos, rot=(0.0, 0.0, rot_z))
    mat_org = ca.make_mat("MAT_w01_cone_org", (0.98, 0.38, 0.04), roughness=0.32, coat=0.45)
    mat_wht = ca.make_mat("MAT_w01_cone_wht", (0.97, 0.97, 0.96), roughness=0.28, coat=0.55)
    ca.add_box("TC_base", (0.28, 0.28, 0.036), (0, 0, 0.018), (0, 0, 0), mat_org, col, root, bevel=0.008, uv_scale=None)
    ca.add_cyl("TC_seg0", 0.105, 0.075, 0.13, (0, 0, 0.10), (0, 0, 0), mat_org, col, root, 22, uv_scale=None)
    ca.add_cyl("TC_seg1", 0.075, 0.056, 0.085, (0, 0, 0.205), (0, 0, 0), mat_wht, col, root, 22, uv_scale=None)
    ca.add_cyl("TC_seg2", 0.056, 0.032, 0.105, (0, 0, 0.300), (0, 0, 0), mat_org, col, root, 22, bevel=0.005, uv_scale=None)
    return root


def build_w01_barricade(col, pbr, pos=(0, 0, 0), rot_z=0.0):
    root = _make_root("SUB_w01_barricade", col, pos=pos, rot=(0.0, 0.0, rot_z))
    mat_red = ca.make_mat("MAT_w01_bar_red", (0.88, 0.08, 0.06), roughness=0.30, coat=0.45)
    mat_wht = ca.make_mat("MAT_w01_bar_wht", (0.96, 0.95, 0.93), roughness=0.30, coat=0.45)
    mat_leg = ca.make_mat("MAT_w01_bar_leg", (0.48, 0.50, 0.54), roughness=0.48, metallic=0.68)
    for sx in (-0.34, 0.34):
        ca.add_box(f"BR_leg_f_{sx:.2f}", (0.04, 0.04, 0.56), (sx, -0.09, 0.26), (-0.28, 0, 0), mat_leg, col, root, bevel=0.006, uv_scale=None)
        ca.add_box(f"BR_leg_b_{sx:.2f}", (0.04, 0.04, 0.56), (sx, 0.09, 0.26), (0.28, 0, 0), mat_leg, col, root, bevel=0.006, uv_scale=None)
    for bz in (0.28, 0.48):
        for i in range(5):
            bx = -0.34 + i * 0.17
            ca.add_box(f"BR_pl_{bz:.2f}_{i}", (0.172, 0.055, 0.115), (bx, 0, bz), (0, 0, 0), mat_red if (i % 2 == 0) else mat_wht, col, root, bevel=0.008, uv_scale=None)
    return root


def build_w01_track_props(col, pbr, pos=(0, 0, 0), rot_z=0.0):
    root = _make_root("ASSET_w01_track_props", col, pos=pos, rot=(0.0, 0.0, rot_z))
    sub_bp = build_w01_boost_pad(col, pbr, pos=(-0.20, 0.02, 0.0), rot_z=0.0)
    ca.parent_keep_local(sub_bp, root)
    sub_coin = build_w01_gold_coin(col, pbr, pos=(-0.20, -0.02, 0.28), rot_z=0.22)
    ca.parent_keep_local(sub_coin, root)
    sub_cone = build_w01_traffic_cone(col, pbr, pos=(0.48, -0.32, 0.0), rot_z=0.0)
    ca.parent_keep_local(sub_cone, root)
    sub_bar = build_w01_barricade(col, pbr, pos=(0.56, 0.34, 0.0), rot_z=-0.32)
    ca.parent_keep_local(sub_bar, root)
    return root, {
        "boost-pad.glb": sub_bp,
        "gold-coin.glb": sub_coin,
        "traffic-cone.glb": sub_cone,
        "barricade.glb": sub_bar,
    }


# ---------------------------------------------------------------------------
# Wide Parade Stage & Studio Lighting
# ---------------------------------------------------------------------------
def build_w01_pack_stage(col, pbr):
    root = _make_root("STAGE_w01_pack_pedestal", col)

    mat_asph = ca.make_mat("MAT_w01pk_asph", pbr_set=pbr["clean_asphalt"], metallic=0.04, normal_strength=0.18)
    mat_grass = ca.make_mat("MAT_w01pk_grass", pbr_set=pbr["cartoon_grass"], normal_strength=0.28, sheen=0.14)
    mat_finish = ca.make_mat("MAT_w01pk_finish", pbr_set=pbr["finish_check"], normal_strength=0.10)
    mat_red = ca.make_mat("MAT_w01pk_red", (0.86, 0.065, 0.055), roughness=0.34, coat=0.45)
    mat_wht = ca.make_mat("MAT_w01pk_wht", (0.96, 0.95, 0.92), roughness=0.34, coat=0.45)

    ca.add_cyl("STAGE_grass_rim", 5.25, 5.10, 0.22, (0, 0.0, -0.13), (0, 0, 0), mat_grass, col, root, 72, bevel=0.03, uv_mode="box", uv_scale=0.26)
    ca.add_cyl("STAGE_disc", 4.55, 4.46, 0.22, (0, 0.0, -0.11), (0, 0, 0), mat_asph, col, root, 72, bevel=0.025, uv_mode="box", uv_scale=0.32)

    strip = ca.add_box("STAGE_finish_line", (3.00, 0.56, 0.012), (0, 2.35, -0.002), (0, 0, 0), mat_finish, col, root, bevel=0.002, uv_scale=None)
    bm = bmesh.new()
    bm.from_mesh(strip.data)
    uv_l = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for lp in f.loops:
            lp[uv_l].uv = ((lp.vert.co.x + 1.50) / 3.00, (lp.vert.co.y + 0.28) / 0.56)
    bm.to_mesh(strip.data)
    bm.free()

    segs = 44
    r_mid = 4.52
    arc_len = (2.0 * math.pi * r_mid) / segs
    for i in range(segs):
        ang = (2.0 * math.pi * i) / segs
        ca.add_box(
            f"STAGE_curb_{i}",
            (0.22, arc_len * 1.03, 0.088),
            (r_mid * math.cos(ang), r_mid * math.sin(ang), 0.016),
            (0, 0, ang),
            mat_red if (i % 2 == 0) else mat_wht,
            col,
            root,
            bevel=0.016,
            uv_scale=None,
        )
    return root


def setup_pack_cameras(col):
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
        bg.inputs["Color"].default_value = (0.14, 0.28, 0.54, 1.0)
        bg.inputs["Strength"].default_value = 0.90

    def add_light(name, ltype, loc, rot, energy, color, size=3.5):
        ldata = bpy.data.lights.new(name, type=ltype)
        ldata.energy = energy
        ldata.color = color
        if hasattr(ldata, "size"):
            ldata.size = size
        lobj = bpy.data.objects.new(name, ldata)
        lobj.location = loc
        lobj.rotation_euler = rot
        ca.link_to_col(lobj, col)
        return lobj

    add_light("KeyLight", "AREA", (5.5, -7.8, 7.6), (0.90, 0.0, 0.58), 1150.0, (1.0, 0.94, 0.85), size=4.6)
    add_light("FillLight", "AREA", (-6.8, -4.8, 4.6), (1.12, 0.0, -0.92), 480.0, (0.76, 0.87, 1.0), size=5.4)
    add_light("RimLight", "AREA", (0.2, 8.2, 6.2), (-1.05, 0.0, 3.14), 660.0, (0.78, 0.88, 1.0), size=5.8)

    def aim_camera(name, loc, target, lens=36):
        cdata = bpy.data.cameras.new(name)
        cdata.lens = lens
        cobj = bpy.data.objects.new(name, cdata)
        cobj.location = loc
        cobj.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        ca.link_to_col(cobj, col)
        return cobj

    cams = {
        "front": aim_camera("CAM_w01_front", (0.0, -9.8, 3.85), (0.0, 0.0, 0.85), lens=34),
        "back": aim_camera("CAM_w01_back", (-0.8, 9.6, 3.95), (0.0, 0.0, 0.85), lens=34),
        "top34": aim_camera("CAM_w01_top34", (6.2, -7.6, 6.8), (0.0, 0.1, 0.72), lens=34),
        "closeup_karts_toad": aim_camera("CAM_w01_kt", (0.25, -4.15, 1.38), (0.0, -0.60, 0.56), lens=38),
        "closeup_house_tree": aim_camera("CAM_w01_ht", (-6.85, -3.55, 2.25), (-3.15, 0.35, 1.15), lens=36),
        "closeup_items_arch": aim_camera("CAM_w01_ia", (1.6, -5.85, 2.05), (0.55, -0.75, 0.78), lens=34),
    }
    scene.camera = cams["front"]
    return cams


def build_w01_pack_parade():
    ca.clear_scene()
    pbr = build_pbr_w01_pack()
    col_assets = ca.ensure_collection("W01_PACK_ASSETS")
    col_stage = ca.ensure_collection("W01_PACK_STAGE")
    col_studio = ca.ensure_collection("W01_PACK_STUDIO")

    build_w01_pack_stage(col_stage, pbr)

    track_props_root, sub_props = build_w01_track_props(col_assets, pbr, pos=(1.72, -2.48, 0.0), rot_z=-0.18)

    assets = [
        (build_w01_finish_arch(col_assets, pbr, pos=(0.0, 2.35, 0.0), rot_z=0.0), "finish-arch.glb"),
        (build_w01_mushroom_house(col_assets, pbr, pos=(-3.00, 1.35, 0.0), rot_z=0.42), "mushroom-house.glb"),
        (build_w01_warp_pipe(col_assets, pbr, pos=(2.75, 1.45, 0.0), rot_z=0.0), "warp-pipe.glb"),
        (build_w01_block_cluster(col_assets, pbr, pos=(3.15, -0.35, 1.05), rot_z=-0.38), "brick-qblock-cluster.glb"),
        (build_w01_cartoon_tree(col_assets, pbr, pos=(-3.45, -0.95, 0.0), rot_z=0.25), "cartoon-tree.glb"),
        (build_w01_kart(col_assets, pbr, pos=(-1.45, -0.55, 0.0), rot_z=0.28, color_key="red", number_str="1", with_spoiler=False), "kart-red.glb"),
        (build_w01_toad_racer(col_assets, pbr, pos=(0.0, -0.80, 0.0), rot_z=0.0), "toad-racer.glb"),
        (build_w01_kart(col_assets, pbr, pos=(1.45, -0.55, 0.0), rot_z=-0.28, color_key="blue", number_str="7", with_spoiler=True), "kart-blue.glb"),
        (build_w01_blue_shell(col_assets, pbr, pos=(-1.45, -2.35, 0.36), rot=(0.34, 0.0, 0.45)), "blue-shell.glb"),
        (build_w01_banana_peel(col_assets, pbr, pos=(0.0, -2.45, 0.0), rot_z=-0.20), "banana-peel.glb"),
        (track_props_root, "track-props.glb"),
    ]

    cams = setup_pack_cameras(col_studio)
    bpy.context.view_layer.update()
    return {
        "col_assets": col_assets,
        "col_stage": col_stage,
        "assets": assets,
        "sub_props": sub_props,
        "cams": cams,
    }
