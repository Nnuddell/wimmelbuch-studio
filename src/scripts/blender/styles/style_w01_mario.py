import math
import bpy
import bmesh
import numpy as np
from mathutils import Vector

import core_assets as ca


# ---------------------------------------------------------------------------
# World 1 PBR Library: Bright Glossy Nintendo / Illumination-Movie Style
# ---------------------------------------------------------------------------
def build_pbr_w01():
    lib = ca.build_pbr_library("w01_mario")
    S = 512
    yy, xx = np.meshgrid(
        np.linspace(0, 1, S, endpoint=False),
        np.linspace(0, 1, S, endpoint=False),
        indexing="ij",
    )

    # 1) Sleek athletic Kart racing-suit burgundy twill
    n_tw = ca._tileable_noise(S, [(12, 0.35), (48, 0.35), (144, 0.30)], seed=101)
    twill = 0.5 + 0.5 * np.sin((xx + yy) * 2.0 * math.pi * 64.0)
    h_rb = 0.55 * twill + 0.45 * n_tw
    base_rb = np.stack([
        0.54 + (h_rb - 0.5) * 0.08,
        0.055 + (h_rb - 0.5) * 0.025,
        0.115 + (h_rb - 0.5) * 0.032,
    ], axis=-1)
    lib["racing_burgundy"] = (
        ca._np_to_image("PBR_w01_rb_col", ca._rgb_to_rgba(base_rb), "sRGB"),
        ca._np_to_image("PBR_w01_rb_nrm", ca._height_to_normal_rgba(h_rb, 1.35), "Non-Color"),
        ca._np_to_image("PBR_w01_rb_rgh", ca._gray_to_rgba(0.38 + (1.0 - h_rb) * 0.14), "Non-Color"),
    )

    # 2) Crisp satin-white racing vinyl/leather
    n_rw = ca._tileable_noise(S, [(16, 0.4), (72, 0.35), (192, 0.25)], seed=102)
    base_rw = np.stack([
        0.955 + (n_rw - 0.5) * 0.025,
        0.948 + (n_rw - 0.5) * 0.025,
        0.935 + (n_rw - 0.5) * 0.028,
    ], axis=-1)
    lib["racing_white"] = (
        ca._np_to_image("PBR_w01_rw_col", ca._rgb_to_rgba(base_rw), "sRGB"),
        ca._np_to_image("PBR_w01_rw_nrm", ca._height_to_normal_rgba(n_rw, 0.65), "Non-Color"),
        ca._np_to_image("PBR_w01_rw_rgh", ca._gray_to_rgba(0.28 + (1.0 - n_rw) * 0.10), "Non-Color"),
    )

    # 3) Glossy Mario-Red & White Racing Shell for Lakitu Navi-Bot 404
    n_nv = ca._tileable_noise(S, [(12, 0.35), (64, 0.35), (180, 0.30)], seed=103)
    # Upper hemisphere bright Nintendo red, lower belly crisp cream-white, checkered forehead racing band!
    belly = np.clip((0.36 - yy) / 0.018, 0.0, 1.0)
    r_nv = (0.88 + (n_nv - 0.5) * 0.03) * (1.0 - belly) + 0.96 * belly
    g_nv = (0.095 + (n_nv - 0.5) * 0.02) * (1.0 - belly) + 0.95 * belly
    b_nv = (0.085 + (n_nv - 0.5) * 0.02) * (1.0 - belly) + 0.93 * belly
    # Crisp thin gold/dark divider line above white belly
    div = np.clip(1.0 - np.abs(yy - 0.36) * 180.0, 0.0, 1.0)
    r_nv = r_nv * (1.0 - div) + 0.12 * div
    g_nv = g_nv * (1.0 - div) + 0.13 * div
    b_nv = b_nv * (1.0 - div) + 0.16 * div
    # Checkered racing band clearly visible across forehead ABOVE screen bezel
    bm, is_w = ca._checkered_band(xx, yy, cols=20, rows=2, v0=0.635, v1=0.725)
    cr = is_w * 0.97 + (1.0 - is_w) * 0.08
    cg = is_w * 0.96 + (1.0 - is_w) * 0.09
    cb = is_w * 0.95 + (1.0 - is_w) * 0.12
    r_nv = r_nv * (1.0 - bm) + cr * bm
    g_nv = g_nv * (1.0 - bm) + cg * bm
    b_nv = b_nv * (1.0 - bm) + cb * bm
    lib["navi_kart_shell"] = (
        ca._np_to_image("PBR_w01_navi_col", ca._rgb_to_rgba(np.stack([r_nv, g_nv, b_nv], axis=-1)), "sRGB"),
        ca._np_to_image("PBR_w01_navi_nrm", ca._height_to_normal_rgba(n_nv, 0.45), "Non-Color"),
        ca._np_to_image("PBR_w01_navi_rgh", ca._gray_to_rgba(0.14 + (1.0 - n_nv) * 0.06), "Non-Color"),
    )

    # 4) Glossy Super-Mario ?-Block Golden-Amber Enamel
    n_qb = ca._tileable_noise(S, [(8, 0.4), (24, 0.35), (80, 0.25)], seed=104)
    edge_d = np.minimum(np.minimum(xx, 1.0 - xx), np.minimum(yy, 1.0 - yy))
    bevel_s = np.clip((0.12 - edge_d) / 0.12, 0.0, 1.0) * 0.28
    base_qb = np.stack([
        0.99 - bevel_s * 0.16 + (n_qb - 0.5) * 0.04,
        0.74 - bevel_s * 0.24 + (n_qb - 0.5) * 0.05,
        0.09 - bevel_s * 0.05 + (n_qb - 0.5) * 0.03,
    ], axis=-1)
    lib["qblock_gold"] = (
        ca._np_to_image("PBR_w01_qb_col", ca._rgb_to_rgba(base_qb), "sRGB"),
        ca._np_to_image("PBR_w01_qb_nrm", ca._height_to_normal_rgba(n_qb - bevel_s * 0.4, 1.0), "Non-Color"),
        ca._np_to_image("PBR_w01_qb_rgh", ca._gray_to_rgba(0.18 + bevel_s * 0.16 + (1.0 - n_qb) * 0.06), "Non-Color"),
    )

    # 5) Iconic High-Gloss Mario Warp-Pipe Emerald Green
    n_wp = ca._tileable_noise(S, [(12, 0.4), (64, 0.35), (160, 0.25)], seed=105)
    grad_wp = 0.5 + 0.5 * np.sin(xx * 2.0 * math.pi)
    base_wp = np.stack([
        0.06 + grad_wp * 0.04 + (n_wp - 0.5) * 0.02,
        0.58 + grad_wp * 0.12 + (n_wp - 0.5) * 0.03,
        0.13 + grad_wp * 0.05 + (n_wp - 0.5) * 0.02,
    ], axis=-1)
    lib["warp_pipe_green"] = (
        ca._np_to_image("PBR_w01_pipe_col", ca._rgb_to_rgba(base_wp), "sRGB"),
        ca._np_to_image("PBR_w01_pipe_nrm", ca._height_to_normal_rgba(n_wp, 0.40), "Non-Color"),
        ca._np_to_image("PBR_w01_pipe_rgh", ca._gray_to_rgba(0.12 + (1.0 - n_wp) * 0.06), "Non-Color"),
    )

    # 6) Vibrant Cartoon-Green Mario-Kart Grass Outer Ring
    n_gr_lo = ca._tileable_noise(S, [(6, 0.4), (18, 0.35), (48, 0.25)], seed=106)
    n_gr_hi = ca._tileable_noise(S, [(72, 0.55), (192, 0.45)], seed=107)
    stripes = 0.5 + 0.5 * np.sin(xx * 2.0 * math.pi * 8.0)
    base_gr = np.stack([
        0.16 + stripes * 0.05 + (n_gr_lo - 0.5) * 0.06,
        0.58 + stripes * 0.08 + (n_gr_lo - 0.5) * 0.08,
        0.14 + stripes * 0.02 + (n_gr_hi - 0.5) * 0.04,
    ], axis=-1)
    lib["cartoon_grass"] = (
        ca._np_to_image("PBR_w01_grass_col", ca._rgb_to_rgba(base_gr), "sRGB"),
        ca._np_to_image("PBR_w01_grass_nrm", ca._height_to_normal_rgba(0.5 * n_gr_lo + 0.5 * n_gr_hi, 1.5), "Non-Color"),
        ca._np_to_image("PBR_w01_grass_rgh", ca._gray_to_rgba(0.76 + (1.0 - n_gr_hi) * 0.14), "Non-Color"),
    )

    # 7) Checkered Finish-Line Strip Texture
    tx = np.floor(xx * 20.0).astype(np.int32)
    ty = np.floor(yy * 4.0).astype(np.int32)
    is_w = ((tx + ty) % 2 == 0).astype(np.float32)
    chk = np.stack([
        is_w * 0.96 + (1.0 - is_w) * 0.07,
        is_w * 0.95 + (1.0 - is_w) * 0.08,
        is_w * 0.93 + (1.0 - is_w) * 0.10,
    ], axis=-1)
    lib["finish_check"] = (
        ca._np_to_image("PBR_w01_finish_col", ca._rgb_to_rgba(chk), "sRGB"),
        lib["slate"][1],
        lib["slate"][2],
    )

    # 8) Crisp 'N' Cap Emblem Decal
    lib["cap_n_badge"] = ca.build_cap_n_badge_image("TEX_w01_cap_n_badge")
    return lib


# ---------------------------------------------------------------------------
# Helpers: Contoured Jacket Profile & Crisp 3D '?' Block Symbol
# ---------------------------------------------------------------------------
def _jacket_r(z):
    prof = [
        (0.215, 0.84), (0.200, 0.96), (0.214, 1.08), (0.244, 1.24),
        (0.256, 1.35), (0.232, 1.43), (0.165, 1.465), (0.105, 1.478),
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


def _add_block_question_3d(name, pos, rot, scale_val, mat_face, mat_shadow, col, parent):
    """Chunky Nintendo ?-Block extruded 3D symbol with crisp drop-shadow offset."""
    grp = bpy.data.objects.new(name, None)
    grp.location = pos
    grp.rotation_euler = rot
    grp.scale = (scale_val, scale_val, scale_val)
    ca.link_to_col(grp, col)
    ca.parent_keep_local(grp, parent)

    pts = [
        (-0.044, 0.0, 0.038),
        (-0.044, 0.0, 0.068),
        (-0.015, 0.0, 0.088),
        (0.025, 0.0, 0.084),
        (0.046, 0.0, 0.056),
        (0.036, 0.0, 0.020),
        (0.0, 0.0, 0.002),
        (0.0, 0.0, -0.022),
    ]
    # Dark brown shadow slightly behind (+Y) and shifted right/down
    sh_pts = [(p[0] + 0.008, p[1] + 0.007, p[2] - 0.008) for p in pts]
    ca.add_tapered_tube(f"{name}_sh_hook", sh_pts, 0.0175, [1.0] * len(pts), mat_shadow, col, grp, bevel_res=10, samples_per_seg=4, uv_scale=(1.0, 1.0))
    ca.add_box(f"{name}_sh_dot", (0.034, 0.022, 0.034), (0.008, 0.007, -0.068), (0, 0, 0), mat_shadow, col, grp, bevel=0.006, uv_scale=None)
    # Crisp bright white foreground '?'
    ca.add_tapered_tube(f"{name}_hook", pts, 0.0165, [1.0] * len(pts), mat_face, col, grp, bevel_res=10, samples_per_seg=4, uv_scale=(1.0, 1.0))
    ca.add_box(f"{name}_dot", (0.032, 0.022, 0.032), (0.0, 0.0, -0.060), (0, 0, 0), mat_face, col, grp, bevel=0.006, uv_scale=None)
    return grp


def _add_mario_n_cap(name, loc, rot, scale_val, mat_red, mat_under, mat_white, mat_badge, col, parent):
    """Glossy Mario-Red 'N' Racing Cap — clean seated brim & proud white emblem disc (ZERO slit!)."""
    cap = bpy.data.objects.new(name, None)
    cap.location = loc
    cap.rotation_euler = rot
    cap.scale = (scale_val, scale_val, scale_val)
    ca.link_to_col(cap, col)
    ca.parent_keep_local(cap, parent)

    dome_prof = [
        (0.0, 0.0), (0.146, 0.0), (0.166, 0.028), (0.174, 0.072),
        (0.160, 0.122), (0.124, 0.160), (0.072, 0.184), (0.0, 0.190),
    ]
    ca.create_folded_lathe(f"{name}_dome", dome_prof, 40, mat_red, col, cap, scale_xy=(1.04, 1.06), uv_repeat=(2.0, 1.0))
    ca.add_torus(f"{name}_band", 0.154, 0.015, (0.0, 0.0, 0.012), (0, 0, 0), mat_under, col, cap, major_seg=40, minor_seg=10, scale=(1.04, 1.06, 1.0), uv_scale=None)

    # Sturdy curved racing visor brim
    bm = bmesh.new()
    segs = 20
    inner_v, outer_v = [], []
    for i in range(segs + 1):
        t = i / segs
        ang = -math.pi * 0.5 + (t - 0.5) * 1.70
        ri = 0.146
        ro = 0.252 - 0.050 * ((t - 0.5) * 2.0) ** 2
        droop_i = 0.004
        droop_o = -0.028 + 0.022 * ((t - 0.5) * 2.0) ** 2
        inner_v.append(bm.verts.new((ri * math.cos(ang) * 1.04, ri * math.sin(ang) * 1.06, droop_i)))
        outer_v.append(bm.verts.new((ro * math.cos(ang) * 1.05, ro * math.sin(ang) * 1.07, droop_o)))
    for i in range(segs):
        bm.faces.new((inner_v[i], outer_v[i], outer_v[i + 1], inner_v[i + 1]))
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.022)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"{name}_brim")
    bm.to_mesh(mesh)
    bm.free()
    brim = bpy.data.objects.new(f"{name}_brim", mesh)
    ca.link_to_col(brim, col)
    ca.assign_mat(brim, mat_red, uv_mode="box", uv_scale=3.0)
    ca.set_smooth(brim)
    ca.parent_keep_local(brim, cap)

    # Proud circular white backing disc + optional flush circular alpha-masked 'N' decal!
    ca.add_cyl(f"{name}_badge_disc", 0.048, 0.046, 0.018, (0.0, -0.184, 0.098), (math.pi * 0.5 - 0.34, 0.0, 0.0), mat_white, col, cap, 28, bevel=0.003, uv_scale=None)
    if mat_badge is not None:
        ca.add_decal_plane(f"{name}_badge_n", 0.092, 0.092, (0.0, -0.197, 0.102), (-0.34, 0.0, 0.0), mat_badge, col, cap)
    return cap


# ---------------------------------------------------------------------------
# ASSET 1 (W01): Kart-Rennfahrer-Niemand!
# ---------------------------------------------------------------------------
def build_herr_niemand_w01(col, pbr, theme, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_herr_niemand", None)
    root.location = pos
    ca.link_to_col(root, col)

    mat_burg = ca.make_mat("MAT_w01_suit_burg", pbr_set=pbr["racing_burgundy"], normal_strength=0.18, sheen=0.16, sheen_roughness=0.62, coat=0.18)
    mat_white = ca.make_mat("MAT_w01_suit_white", pbr_set=pbr["racing_white"], normal_strength=0.12, coat=0.35)
    mat_black = ca.make_mat("MAT_w01_suit_black", (0.032, 0.036, 0.044), roughness=0.42, coat=0.22)
    mat_red = ca.make_mat("MAT_w01_mario_red", (0.82, 0.045, 0.042), roughness=0.28, coat=0.62, sheen=0.12)
    mat_red_dark = ca.make_mat("MAT_w01_red_dark", (0.50, 0.025, 0.028), roughness=0.40, coat=0.35)
    mat_gold = ca.make_mat("MAT_w01_gold", pbr_set=pbr["hammered_gold"], metallic=0.92, coat=0.55, normal_strength=0.18)
    mat_steel = ca.make_mat("MAT_w01_zipper", pbr_set=pbr["brushed_steel"], metallic=0.95, roughness=0.16, normal_strength=0.08)
    mat_badge = ca.make_mat("MAT_w01_cap_n_badge", (1.0, 1.0, 1.0), roughness=0.28, coat=0.30, image=pbr["cap_n_badge"], alpha_clip_img=True)
    mat_cup = ca.make_mat("MAT_coffee_cup", (0.95, 0.94, 0.91), roughness=0.38, coat=0.22)
    mat_sleeve = ca.make_mat("MAT_coffee_sleeve_w01", pbr_set=pbr["coffee_sleeve_w01"], normal_strength=0.14)
    mat_lid = ca.make_mat("MAT_coffee_lid", (0.98, 0.98, 0.97), roughness=0.24, coat=0.42)

    # Permanent Trademark Head (Wayfarer sunglasses + deadpan smirk + stubble + tousled chestnut hair!)
    _, mat_skin_plain, _, mat_glass_frame = ca.add_niemand_trademark_head(col, root, pbr, theme_id="w01_mario", skin_coat=0.10)

    # 1) Chunky Rot-Weiße Kart-Renn-Sneaker grounded cleanly at z = 0
    for side, sx in (("L", 0.114), ("R", -0.114)):
        ca.add_cyl(f"HN_sole_{side}", 0.080, 0.082, 0.038, (sx, -0.056, 0.019), (0, 0, 0), mat_white, col, root, 26, bevel=0.009, uv_scale=None)
        ca.add_uv_sphere(f"HN_sneaker_{side}", 0.092, (sx, -0.054, 0.068), (0.86, 1.66, 0.56), mat_burg, col, root, uv_scale=3.0)
        ca.add_uv_sphere(f"HN_toecap_{side}", 0.072, (sx, -0.140, 0.056), (0.96, 0.95, 0.58), mat_white, col, root, uv_scale=None)
        # 3 crisp white lace bars across instep
        for li, (ly, lz) in enumerate(((-0.105, 0.105), (-0.078, 0.116), (-0.050, 0.122))):
            ca.add_box(f"HN_lace_{side}_{li}", (0.068, 0.014, 0.012), (sx, ly, lz), (0.35, 0, 0), mat_white, col, root, bevel=0.004, uv_scale=None)
        ca.add_torus(f"HN_ankle_pad_{side}", 0.058, 0.018, (sx, 0.006, 0.128), (0.12, 0, 0), mat_black, col, root, uv_scale=None)

    # 2) Athletic Racing-Suit Trousers + White Side Stripes + Sculpted Knee-Guards
    for side, sx in (("L", 0.114), ("R", -0.114)):
        sgn = 1.0 if sx > 0 else -1.0
        ca.add_cyl(f"HN_w01_leg_{side}", 0.076, 0.104, 0.72, (sx, 0.0, 0.49), (0, 0, 0), mat_burg, col, root, 26, uv_mode="cyl_z", uv_scale=1.8)
        ca.add_tapered_tube(
            f"HN_w01_leg_stripe_{side}",
            [(sx + 0.076 * sgn, 0.0, 0.16), (sx + 0.090 * sgn, 0.0, 0.50), (sx + 0.104 * sgn, 0.0, 0.84)],
            0.016,
            [1.0, 1.0, 1.0],
            mat_white,
            col,
            root,
            bevel_res=10,
            scale_flat=(0.65, 1.35, 1.0),
            uv_scale=(1.0, 1.0),
        )
        # Sculpted white padded racing knee-guard
        ca.add_uv_sphere(f"HN_w01_knee_{side}", 0.068, (sx, -0.078, 0.48), (1.02, 0.52, 1.18), mat_white, col, root, segs=18, rings=14, uv_scale=None)
        ca.add_torus(f"HN_w01_knee_trim_{side}", 0.052, 0.008, (sx, -0.076, 0.48), (math.pi * 0.5, 0, 0), mat_black, col, root, scale=(1.0, 1.15, 0.8), uv_scale=None)

    # Seamless pelvis bridging legs into jacket waist
    ca.add_uv_sphere("HN_w01_pelvis", 0.195, (0.0, 0.0, 0.86), (1.08, 0.78, 0.62), mat_burg, col, root, uv_scale=2.2)

    # 3) Contoured Burgundy Racing Jacket (seamless cylindrical UVs!)
    jacket_prof = [
        (0.0, 0.84), (0.215, 0.84), (0.200, 0.96), (0.214, 1.08), (0.244, 1.24),
        (0.256, 1.35), (0.232, 1.43), (0.165, 1.465), (0.105, 1.478), (0.0, 1.478),
    ]
    ca.create_folded_lathe("HN_w01_jacket", jacket_prof, 44, mat_burg, col, root, scale_xy=(1.06, 0.78), uv_repeat=(3.0, 2.0))

    # Crisp contoured white chest yoke band (tracks EXACT chest surface proudly by +13mm!)
    bm_y = bmesh.new()
    nz, nx = 8, 16
    grid = []
    for iz in range(nz + 1):
        z = 1.24 + (1.445 - 1.24) * (iz / nz)
        ry = _jacket_r(z) * 0.78 + 0.011
        rx = _jacket_r(z) * 1.06 + 0.011
        row = []
        for ix in range(nx + 1):
            ang = -math.pi * 0.5 + ((ix / nx) - 0.5) * 2.15
            row.append(bm_y.verts.new((rx * math.cos(ang), ry * math.sin(ang), z)))
        grid.append(row)
    for iz in range(nz):
        for ix in range(nx):
            bm_y.faces.new((grid[iz][ix], grid[iz][ix + 1], grid[iz + 1][ix + 1], grid[iz + 1][ix]))
    bmesh.ops.solidify(bm_y, geom=bm_y.faces[:], thickness=0.018)
    bmesh.ops.recalc_face_normals(bm_y, faces=bm_y.faces)
    m_y = bpy.data.meshes.new("HN_w01_chest_yoke")
    bm_y.to_mesh(m_y)
    bm_y.free()
    yoke = bpy.data.objects.new("HN_w01_chest_yoke", m_y)
    ca.link_to_col(yoke, col)
    ca.assign_mat(yoke, mat_white, uv_mode="box", uv_scale=2.2)
    ca.set_smooth(yoke)
    ca.parent_keep_local(yoke, root)

    # Central vertical black zipper placket + gleaming silver zipper + pull tab
    zip_pts = [(0.0, -(_jacket_r(z) * 0.78 + 0.018), z) for z in np.linspace(0.86, 1.468, 9)]
    ca.add_tapered_tube("HN_w01_zip_trim", zip_pts, 0.018, [1.0] * len(zip_pts), mat_black, col, root, bevel_res=10, scale_flat=(1.35, 0.45, 1.0), uv_scale=(1.0, 1.0))
    zip_pts_s = [(0.0, -(_jacket_r(z) * 0.78 + 0.025), z) for z in np.linspace(0.86, 1.468, 9)]
    ca.add_tapered_tube("HN_w01_zip_metal", zip_pts_s, 0.0085, [1.0] * len(zip_pts_s), mat_steel, col, root, bevel_res=8, scale_flat=(1.1, 0.5, 1.0), uv_scale=(1.0, 1.0))
    ca.add_box("HN_w01_zip_pull", (0.018, 0.012, 0.030), (0.0, -0.155, 1.445), (0.28, 0, 0), mat_steel, col, root, bevel=0.003, uv_scale=None)

    # Standing padded black-and-white racing collar + red chin strap tab
    ca.add_cyl("HN_w01_collar", 0.086, 0.082, 0.088, (0.0, -0.006, 1.495), (0, 0, 0), mat_black, col, root, 28, bevel=0.008, uv_scale=None)
    ca.add_torus("HN_w01_collar_stripe", 0.086, 0.008, (0.0, -0.006, 1.522), (0, 0, 0), mat_white, col, root, uv_scale=None)
    ca.add_box("HN_w01_collar_tab", (0.056, 0.024, 0.034), (0.0, -0.088, 1.495), (0, 0, 0), mat_red, col, root, bevel=0.006, uv_scale=None)

    # Black padded waist racing belt + chunky golden buckle
    ca.add_torus("HN_w01_belt", 0.214, 0.032, (0.0, 0.0, 0.96), (0, 0, 0), mat_black, col, root, major_seg=42, minor_seg=12, scale=(1.06, 0.80, 1.15), uv_scale=None)
    ca.add_box("HN_w01_buckle", (0.095, 0.038, 0.072), (0.0, -0.184, 0.96), (0, 0, 0), mat_gold, col, root, bevel=0.010, uv_scale=2.6)
    ca.add_box("HN_w01_buckle_in", (0.062, 0.042, 0.040), (0.0, -0.186, 0.96), (0, 0, 0), mat_black, col, root, bevel=0.005, uv_scale=None)

    # Small circular 'N' chest sponsor patch on right chest (angled OUTWARD cleanly on -X/-Y normal!)
    ca.add_cyl("HN_w01_chest_disc", 0.039, 0.037, 0.014, (-0.118, -0.212, 1.345), (math.pi * 0.5, 0.0, -0.46), mat_white, col, root, 26, bevel=0.002, uv_scale=None)
    ca.add_decal_plane("HN_w01_chest_n", 0.074, 0.074, (-0.123, -0.222, 1.345), (0.0, 0.0, -0.46), mat_badge, col, root)

    # Rounded padded racing shoulder guards with crisp white piping!
    for side, sx in (("R", -0.200), ("L", 0.200)):
        ca.add_uv_sphere(f"HN_w01_shpad_{side}", 0.098, (sx, -0.005, 1.352), (1.14, 1.06, 0.96), mat_burg, col, root, segs=22, rings=16, uv_scale=2.4)
        ca.add_torus(f"HN_w01_shrim_{side}", 0.088, 0.012, (sx * 1.12, -0.005, 1.342), (0, math.pi * 0.5, 0), mat_white, col, root, uv_scale=None)

    # 4) Right Arm + White Outer Stripe + White Racing Glove
    arm_r_pts = [(-0.200, -0.005, 1.352), (-0.300, -0.020, 1.150), (-0.286, -0.042, 0.910)]
    ca.add_tapered_tube("HN_arm_R", arm_r_pts, 0.070, [1.14, 0.96, 0.78], mat_burg, col, root, bevel_res=14, samples_per_seg=5, uv_scale=(2.0, 2.0))
    st_r = [(p[0] - 0.056, p[1], p[2]) for p in arm_r_pts]
    ca.add_tapered_tube("HN_w01_arm_st_R", st_r, 0.014, [1.0, 0.95, 0.90], mat_white, col, root, bevel_res=10, samples_per_seg=5, scale_flat=(0.6, 1.3, 1.0), uv_scale=(1.0, 1.0))
    dir_r = (Vector(arm_r_pts[-1]) - Vector(arm_r_pts[-2])).normalized()
    rot_cuff_r = dir_r.to_track_quat("Z", "Y").to_euler()
    ca.add_torus("HN_cuff_R", 0.052, 0.016, arm_r_pts[-1], rot_cuff_r, mat_black, col, root, uv_scale=None)
    ca.add_cyl("HN_w01_gaunt_R", 0.052, 0.046, 0.068, (-0.281, -0.045, 0.875), (0.08, -0.06, 0), mat_white, col, root, 22, bevel=0.008, uv_scale=None)
    ca.add_sculpted_hand("HN_hand_R", (-0.275, -0.048, 0.848), (0.08, 0.0, -0.25), 0.35, mat_white, col, root, finger_scale=1.02)
    ca.add_box("HN_w01_knuck_R", (0.064, 0.016, 0.024), (-0.278, -0.068, 0.822), (0.08, 0, -0.25), mat_burg, col, root, bevel=0.006, uv_scale=None)

    # 5) Left Arm + White Outer Stripe + Flared Gauntlet + White Gloved Coffee Grip!
    cup_loc = (0.202, -0.288, 1.192)
    arm_l_pts = [(0.200, -0.005, 1.352), (0.318, -0.045, 1.168), (0.284, -0.198, 1.166)]
    ca.add_tapered_tube("HN_arm_L", arm_l_pts, 0.070, [1.14, 0.96, 0.78], mat_burg, col, root, bevel_res=14, samples_per_seg=5, uv_scale=(2.0, 2.0))
    st_l = [(p[0] + 0.056, p[1], p[2]) for p in arm_l_pts]
    ca.add_tapered_tube("HN_w01_arm_st_L", st_l, 0.014, [1.0, 0.95, 0.90], mat_white, col, root, bevel_res=10, samples_per_seg=5, scale_flat=(0.6, 1.3, 1.0), uv_scale=(1.0, 1.0))
    dir_l = (Vector(arm_l_pts[-1]) - Vector(arm_l_pts[-2])).normalized()
    rot_cuff_l = dir_l.to_track_quat("Z", "Y").to_euler()
    ca.add_torus("HN_cuff_L", 0.044, 0.013, arm_l_pts[-1], rot_cuff_l, mat_black, col, root, uv_scale=None)
    # Snug flared white padded racing glove cuff bridging cuff cleanly with zero gap!
    ca.add_tapered_tube(
        "HN_w01_gaunt_L",
        [(0.284, -0.198, 1.166), (0.272, -0.242, 1.176), (0.258, -0.282, 1.186)],
        0.044,
        [1.06, 0.96, 0.80],
        mat_white,
        col,
        root,
        bevel_res=12,
        samples_per_seg=4,
        uv_scale=(1.0, 1.0),
    )

    # Coffee cup with bright red-white polka-dot sleeve + crisp WHITE gloved hand gripping FRONT!
    ca.add_coffee_cup(col, root, cup_loc, mat_cup, mat_sleeve, mat_lid, mat_glass_frame)
    ca.add_cup_gripping_hand("HN_hand_L", cup_loc, mat_white, col, root, knuckle_mat=mat_burg, finger_scale=1.02)

    # 6) Glossy Mario-Red 'N' Racing Cap (tilted cleanly above hair fringe & brows!)
    _add_mario_n_cap("HN_w01_cap", (0.0, 0.024, 1.772), (-0.18, 0.03, 0.0), 0.96, mat_red, mat_red_dark, mat_white, mat_badge, col, root)
    return root


# ---------------------------------------------------------------------------
# ASSET 2 (W01): Lakitu-Wolken-Kart-Drohne (Navi-Bot 404)!
# ---------------------------------------------------------------------------
def build_navibot_w01(col, pbr, theme, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_navibot_404", None)
    root.location = pos
    ca.link_to_col(root, col)

    mat_shell = ca.make_mat("MAT_w01_navi_shell", pbr_set=pbr["navi_kart_shell"], metallic=0.22, coat=1.0, normal_strength=0.08)
    mat_red = ca.make_mat("MAT_w01_navi_red", (0.86, 0.065, 0.055), roughness=0.18, coat=0.98)
    mat_white = ca.make_mat("MAT_w01_navi_wht", (0.96, 0.95, 0.93), roughness=0.22, coat=0.80)
    mat_dark = ca.make_mat("MAT_w01_navi_dark", (0.055, 0.072, 0.105), roughness=0.22, metallic=0.72, coat=0.68)
    mat_cloud = ca.make_mat("MAT_w01_cloud", (0.96, 0.97, 0.99), roughness=0.88, sheen=0.20, sheen_tint=(0.9, 0.95, 1.0))
    mat_cyan_glow = ca.make_mat("MAT_navi_cyan_glow", (0.28, 0.92, 1.0), roughness=0.12, emission=(0.24, 0.92, 1.0), emission_strength=4.0)
    mat_halo = ca.make_mat("MAT_navi_halo", (0.28, 0.92, 1.0), roughness=0.1, emission=(0.24, 0.90, 1.0), emission_strength=2.5, alpha=0.24)
    mat_voxel_p = ca.make_mat("MAT_navi_vox_p", (0.72, 0.25, 1.0), roughness=0.15, emission=(0.74, 0.25, 1.0), emission_strength=4.0)
    mat_face = ca.make_mat(
        "MAT_navi_face",
        (0.02, 0.04, 0.08),
        roughness=0.05,
        coat=1.0,
        image=ca.build_navibot_face_image("TEX_w01_navibot_face"),
        emission_image=True,
        emission_strength=2.4,
    )

    # Fluffy White 3D Lakitu Cloud cradling Navi-Bot from below!
    cloud_puffs = [
        (0.0, 0.0, -0.02, 0.22),
        (-0.22, -0.05, 0.01, 0.16),
        (0.22, -0.05, 0.01, 0.16),
        (-0.15, 0.14, 0.02, 0.16),
        (0.15, 0.14, 0.02, 0.16),
        (0.0, -0.18, -0.01, 0.15),
        (-0.18, -0.14, -0.02, 0.13),
        (0.18, -0.14, -0.02, 0.13),
        (-0.34, 0.04, 0.04, 0.12),
        (0.34, 0.04, 0.04, 0.12),
        (0.0, 0.22, 0.04, 0.14),
        (-0.12, 0.0, -0.11, 0.14),
        (0.12, 0.0, -0.11, 0.14),
        (0.0, 0.08, -0.13, 0.13),
    ]
    for i, (cx, cy, cz, cr) in enumerate(cloud_puffs):
        ca.add_uv_sphere(f"NB_w01_cloud_{i}", cr, (cx, cy, cz), (1.12, 1.05, 0.80), mat_cloud, col, root, segs=20, rings=14, uv_scale=None)

    # Glossy Mario-Red & White Racing Drone Shell with checkered forehead band!
    ca.add_uv_sphere("NB_body", 0.255, (0, 0, 0.28), (1.05, 0.97, 1.0), mat_shell, col, root, segs=40, rings=28, uv_mode="spherical")
    ca.add_torus("NB_seam_equator", 0.256, 0.005, (0, 0, 0.28), (0, 0, 0), mat_dark, col, root, major_seg=44, minor_seg=8, scale=(1.05, 0.97, 1.0), uv_scale=None)
    ca.add_box("NB_bezel_main", (0.385, 0.085, 0.278), (0, -0.208, 0.275), (0, 0, 0), mat_dark, col, root, bevel=0.052, uv_scale=None)
    ca.add_box("NB_bezel_notch_top", (0.145, 0.090, 0.036), (0, -0.212, 0.400), (0, 0, 0), mat_red, col, root, bevel=0.012, uv_scale=None)
    ca.add_box("NB_bezel_notch_bot", (0.115, 0.090, 0.032), (0, -0.212, 0.148), (0, 0, 0), mat_white, col, root, bevel=0.010, uv_scale=None)
    ca.add_decal_plane("NB_screen", 0.312, 0.228, (0, -0.254, 0.275), (0, 0, 0), mat_face, col, root)

    # Sporty Red-and-White Ear Thrusters & Spoiler Wings
    for side, sx in (("L", 0.260), ("R", -0.260)):
        rot_y = math.pi * 0.5 * (1 if sx > 0 else -1)
        ca.add_cyl(f"NB_ear_{side}", 0.098, 0.082, 0.085, (sx, 0.0, 0.28), (0, rot_y, 0), mat_white, col, root, 28, bevel=0.008, uv_scale=None)
        ca.add_torus(f"NB_ear_ring_{side}", 0.072, 0.015, (sx * 1.13, 0.0, 0.28), (0, math.pi * 0.5, 0), mat_red, col, root, uv_scale=None)
        ca.add_torus(f"NB_ear_glow_{side}", 0.048, 0.010, (sx * 1.16, 0.0, 0.28), (0, math.pi * 0.5, 0), mat_cyan_glow, col, root, uv_scale=None)

    for side, sx in (("L", 0.260), ("R", -0.260)):
        rot_y = 0.58 if sx > 0 else -0.58
        sgn = 1.0 if sx > 0 else -1.0
        ca.add_cyl(f"NB_hinge_{side}", 0.018, 0.018, 0.09, (sx * 0.96, -0.01, 0.19), (0, math.pi * 0.5 * sgn, 0), mat_white, col, root, 16, uv_scale=None)
        ca.add_box(f"NB_wing_{side}", (0.044, 0.145, 0.220), (sx * 1.15, -0.01, 0.13), (0.08, rot_y, 0.0), mat_red, col, root, bevel=0.014, uv_scale=None)
        ca.add_box(f"NB_wing_trim_{side}", (0.048, 0.115, 0.030), (sx * 1.24, -0.01, 0.08), (0.08, rot_y, 0.0), mat_white, col, root, bevel=0.008, uv_scale=None)

    for i, loc in enumerate(((-0.38, -0.06, 0.12), (0.38, -0.05, 0.13), (-0.32, 0.08, 0.20), (0.32, 0.08, 0.21))):
        ca.add_box(f"NB_spark_{i}", (0.020, 0.020, 0.020), loc, (0.3 * i, 0.5 * i, 0.2), mat_voxel_p if i % 2 == 0 else mat_cyan_glow, col, root, bevel=0.003, uv_scale=None)

    # Antenna + Glowing '!' + Iconic Golden Super-Star with cute black eyes!
    ca.add_cyl("NB_ant_base", 0.050, 0.032, 0.048, (0, 0.0, 0.53), (0, 0, 0), mat_white, col, root, 20, bevel=0.005, uv_scale=None)
    ca.add_cyl("NB_ant_stem", 0.013, 0.011, 0.115, (0, 0.0, 0.598), (0, 0, 0), mat_red, col, root, 12, uv_scale=None)
    ca.add_box("NB_excl_bar", (0.040, 0.024, 0.130), (0, 0.0, 0.745), (0, 0.07, 0), mat_cyan_glow, col, root, bevel=0.009, uv_scale=None)
    ca.add_box("NB_excl_halo", (0.068, 0.044, 0.162), (0, 0.0, 0.745), (0, 0.07, 0), mat_halo, col, root, bevel=0.020, uv_scale=None)
    ca.add_uv_sphere("NB_excl_dot", 0.022, (0, 0.0, 0.645), (1.0, 0.75, 1.0), mat_cyan_glow, col, root, segs=16, rings=12, uv_scale=None)

    mat_star = ca.make_mat("MAT_navi_w01_star", pbr_set=pbr["hammered_gold"], metallic=0.82, coat=0.85, emission=(1.0, 0.78, 0.12), emission_strength=1.6, normal_strength=0.14)
    ca.add_star_3d("NB_w01_star", 0.105, 0.046, 0.038, (0.135, -0.02, 0.695), (0.0, -0.22, -0.15), mat_star, col, root)
    mat_eye = ca.make_mat("MAT_navi_star_eye", (0.03, 0.025, 0.02), roughness=0.20)
    for ex in (0.120, 0.150):
        ca.add_uv_sphere(f"NB_star_eye_{ex:.3f}", 0.007, (ex, -0.048, 0.698), (0.8, 0.6, 1.8), mat_eye, col, root, segs=10, rings=8, uv_scale=None)
    return root


# ---------------------------------------------------------------------------
# ASSET 3 (W01): Pilzkönigreich-Turbo-Thermos (Warp-Pipe Collar & Red Handle!)
# ---------------------------------------------------------------------------
def build_thermos_w01(col, pbr, theme, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_glitch_thermos", None)
    root.location = pos
    ca.link_to_col(root, col)

    mat_yellow = ca.make_mat("MAT_w01_th_yellow", pbr_set=pbr["thermos_yellow"], metallic=0.14, coat=0.85, normal_strength=0.12)
    mat_steel = ca.make_mat("MAT_w01_th_steel", pbr_set=pbr["brushed_steel"], metallic=0.95, coat=0.35, normal_strength=0.08)
    mat_pipe = ca.make_mat("MAT_w01_th_pipe", pbr_set=pbr["warp_pipe_green"], metallic=0.10, coat=0.96, normal_strength=0.08)
    mat_red = ca.make_mat("MAT_w01_th_red", (0.86, 0.06, 0.055), roughness=0.22, coat=0.90)
    mat_white = ca.make_mat("MAT_w01_th_white", (0.96, 0.95, 0.92), roughness=0.25, coat=0.6)
    mat_crack_dark = ca.make_mat("MAT_thermos_scorch", (0.06, 0.04, 0.09), roughness=0.88)
    mat_warn = ca.make_mat("MAT_w01_th_warn", (1.0, 1.0, 1.0), roughness=0.26, image=ca.build_thermos_warning_image("TEX_w01_thermos_warn"), alpha_clip_img=True)
    mat_glitch_v = ca.make_mat("MAT_glitch_violet", (0.68, 0.22, 1.0), roughness=0.15, emission=(0.72, 0.24, 1.0), emission_strength=4.6)
    mat_glitch_c = ca.make_mat("MAT_glitch_cyan", (0.18, 0.94, 1.0), roughness=0.15, emission=(0.18, 0.94, 1.0), emission_strength=4.4)
    mat_glitch_w = ca.make_mat("MAT_glitch_core", (0.95, 0.85, 1.0), roughness=0.05, emission=(0.95, 0.88, 1.0), emission_strength=6.5)

    # Plumper, bouncier Nintendo-Pixar barrel silhouette!
    body_prof = [(0.0, 0.0), (0.154, 0.0), (0.168, 0.025), (0.168, 0.43), (0.158, 0.455), (0.0, 0.455)]
    ca.create_folded_lathe("TH_body", body_prof, 48, mat_yellow, col, root, uv_repeat=(1.0, 1.0))
    ca.add_torus("TH_base_ring", 0.160, 0.017, (0, 0, 0.016), (0, 0, 0), mat_steel, col, root, major_seg=44, uv_scale=None)

    # Iconic stepped high-gloss green Mario Warp-Pipe Collar!
    ca.add_cyl("TH_w01_pipe_base", 0.168, 0.168, 0.048, (0, 0, 0.460), (0, 0, 0), mat_pipe, col, root, 44, bevel=0.008, uv_mode="cyl_z", uv_scale=1.0)
    ca.add_cyl("TH_w01_pipe_lip", 0.184, 0.184, 0.044, (0, 0, 0.494), (0, 0, 0), mat_pipe, col, root, 44, bevel=0.010, uv_mode="cyl_z", uv_scale=1.0)

    lid_prof = [(0.0, 0.505), (0.154, 0.505), (0.160, 0.530), (0.156, 0.640), (0.140, 0.684), (0.105, 0.700), (0.0, 0.700)]
    ca.create_folded_lathe("TH_lid", lid_prof, 48, mat_steel, col, root, uv_repeat=(1.0, 1.0))
    for gz in (0.532, 0.550):
        ca.add_torus(f"TH_lid_groove_{gz:.3f}", 0.159, 0.005, (0, 0, gz), (0, 0, 0), mat_red, col, root, uv_scale=None)

    # Glossy Mario-Red Racing Handle + White Bolt Caps
    for hz in (0.405, 0.115):
        ca.add_box(f"TH_mount_{hz:.2f}", (0.052, 0.048, 0.042), (0.174, 0.0, hz), (0, 0, 0), mat_steel, col, root, bevel=0.008, uv_scale=None)
        for ry in (-0.014, 0.014):
            ca.add_uv_sphere(f"TH_riv_{hz:.2f}_{ry:.2f}", 0.007, (0.178, ry, hz), (1, 1, 1), mat_white, col, root, segs=10, rings=8, uv_scale=None)
    ca.add_tapered_tube(
        "TH_handle_grip",
        [(0.184, 0, 0.405), (0.262, 0, 0.390), (0.278, 0, 0.260), (0.262, 0, 0.130), (0.184, 0, 0.115)],
        0.026,
        [0.95, 1.02, 1.15, 1.02, 0.95],
        mat_red,
        col,
        root,
        bevel_res=12,
        samples_per_seg=5,
        scale_flat=(1.0, 0.88, 1.0),
        uv_scale=(1.0, 1.0),
    )

    ca.add_curved_decal_patch("TH_warning_decal", 0.171, 0.305, 0.158, -math.pi * 0.5, 0.96, mat_warn, col, root, segs=18)

    # Glitch crack + 10 floating pixel glitch cubes!
    scorch_segs = [
        ((-0.162, -0.058, 0.24), (-0.156, -0.070, 0.37)),
        ((-0.162, -0.058, 0.24), (-0.150, -0.077, 0.11)),
        ((-0.160, -0.060, 0.27), (-0.125, -0.112, 0.30)),
        ((-0.158, -0.062, 0.19), (-0.118, -0.118, 0.15)),
    ]
    for i, (p0, p1) in enumerate(scorch_segs):
        ca.add_tapered_tube(f"TH_scorch_{i}", [p0, p1], 0.017, [1.2, 0.35], mat_crack_dark, col, root, bevel_res=8, samples_per_seg=3, uv_scale=(1.0, 1.0))

    ca.add_box("TH_crack_core", (0.028, 0.045, 0.095), (-0.164, -0.060, 0.245), (0.08, 0.12, 0.35), mat_glitch_w, col, root, bevel=0.005, uv_scale=None)
    crack_segs = [
        ((-0.162, -0.062, 0.26), (-0.162, -0.062, 0.35), 0.013, mat_glitch_v),
        ((-0.162, -0.062, 0.26), (-0.154, -0.070, 0.18), 0.014, mat_glitch_c),
        ((-0.154, -0.070, 0.18), (-0.146, -0.077, 0.11), 0.009, mat_glitch_v),
        ((-0.160, -0.062, 0.24), (-0.132, -0.106, 0.27), 0.012, mat_glitch_c),
        ((-0.160, -0.062, 0.21), (-0.128, -0.110, 0.17), 0.010, mat_glitch_v),
    ]
    for i, (p0, p1, r, m) in enumerate(crack_segs):
        ca.add_tapered_tube(f"TH_crack_{i}", [p0, p1], r, [1.1, 0.6], m, col, root, bevel_res=8, samples_per_seg=3, uv_scale=(1.0, 1.0))

    vox_parent = bpy.data.objects.new("ANIM_thermos_voxels", None)
    ca.link_to_col(vox_parent, col)
    ca.parent_keep_local(vox_parent, root)
    voxels = [
        ((-0.225, -0.074, 0.255), 0.044, mat_glitch_v),
        ((-0.268, -0.052, 0.312), 0.030, mat_glitch_c),
        ((-0.246, -0.108, 0.192), 0.034, mat_glitch_c),
        ((-0.298, -0.064, 0.238), 0.024, mat_glitch_v),
        ((-0.200, 0.024, 0.322), 0.028, mat_glitch_v),
        ((-0.236, -0.024, 0.152), 0.024, mat_glitch_v),
        ((-0.328, -0.094, 0.280), 0.019, mat_glitch_c),
        ((-0.280, 0.012, 0.210), 0.021, mat_glitch_w),
        ((-0.214, -0.128, 0.288), 0.019, mat_glitch_w),
        ((-0.354, -0.054, 0.224), 0.015, mat_glitch_v),
    ]
    for i, (loc, sz, m) in enumerate(voxels):
        ca.add_box(f"TH_voxel_{i}", (sz, sz, sz), loc, (0.2 * i, 0.35 * i, 0.15 * i), m, col, vox_parent, bevel=0.002, uv_scale=None)
    return root


# ---------------------------------------------------------------------------
# ASSET 4 (W01): Echter Super-Mario-?-Block als Legendäre Lootbox!
# ---------------------------------------------------------------------------
def build_lootbox_w01(col, pbr, theme, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_legendary_lootbox", None)
    root.location = pos
    ca.link_to_col(root, col)

    mat_qb = ca.make_mat("MAT_w01_qblock", pbr_set=pbr["qblock_gold"], metallic=0.18, coat=0.78, normal_strength=0.14)
    mat_gold = ca.make_mat("MAT_w01_lb_gold", pbr_set=pbr["hammered_gold"], metallic=0.88, coat=0.62, normal_strength=0.20)
    mat_brown = ca.make_mat("MAT_w01_qb_brown", (0.24, 0.11, 0.02), roughness=0.52, metallic=0.35)
    mat_white = ca.make_mat("MAT_w01_qb_white", (0.99, 0.98, 0.94), roughness=0.18, coat=0.65, emission=(1.0, 0.98, 0.90), emission_strength=0.55)
    mat_glow = ca.make_mat("MAT_loot_glow", (1.0, 0.82, 0.22), roughness=0.10, emission=(1.0, 0.78, 0.18), emission_strength=6.5)
    mat_halo = ca.make_mat("MAT_loot_halo", (1.0, 0.80, 0.22), roughness=0.10, emission=(1.0, 0.78, 0.20), emission_strength=2.8, alpha=0.26)
    mat_tag = ca.make_mat("MAT_loot_tag", roughness=0.82, image=ca.build_lootbox_tag_image("TEX_w01_lootbox_tag"))
    mat_rope = ca.make_mat("MAT_loot_rope", (0.68, 0.56, 0.36), roughness=0.90)

    # Chunky golden ?-Block base chest
    ca.add_box("LB_base", (0.72, 0.52, 0.36), (0, 0, 0.18), (0, 0, 0), mat_qb, col, root, bevel=0.026, uv_scale=1.35)
    ca.add_box("LB_gold_bottom", (0.78, 0.58, 0.068), (0, 0, 0.034), (0, 0, 0), mat_brown, col, root, bevel=0.014, uv_scale=None)
    for sx in (-0.345, 0.345):
        for sy in (-0.242, 0.242):
            ca.add_box(f"LB_corner_{sx:.1f}_{sy:.1f}", (0.092, 0.092, 0.370), (sx, sy, 0.185), (0, 0, 0), mat_gold, col, root, bevel=0.016, uv_scale=2.2)
            # Chunky ?-Block corner rivets!
            for rz in (0.10, 0.27):
                ca.add_uv_sphere(f"LB_riv_fb_{sx:.2f}_{sy:.2f}_{rz:.2f}", 0.018, (sx, sy + (0.048 if sy > 0 else -0.048), rz), (1, 0.55, 1), mat_brown, col, root, segs=12, rings=8, uv_scale=None)
                ca.add_uv_sphere(f"LB_riv_lr_{sx:.2f}_{sy:.2f}_{rz:.2f}", 0.018, (sx + (0.048 if sx > 0 else -0.048), sy, rz), (0.55, 1, 1), mat_brown, col, root, segs=12, rings=8, uv_scale=None)

    ca.add_box("LB_rim_lower", (0.78, 0.58, 0.046), (0, 0, 0.355), (0, 0, 0), mat_gold, col, root, bevel=0.010, uv_scale=2.2)
    ca.add_box("ANIM_lootbox_glow", (0.68, 0.48, 0.046), (0, 0, 0.382), (0, 0, 0), mat_glow, col, root, bevel=0.008, uv_scale=None)
    ca.add_box("LB_glow_halo", (0.76, 0.56, 0.095), (0, 0, 0.392), (0, 0, 0), mat_halo, col, root, bevel=0.025, uv_scale=None)

    # Arched ?-Block chest lid with golden bands & big white top '?'!
    lid_pivot = bpy.data.objects.new("LB_lid_pivot", None)
    lid_pivot.location = (0, 0.25, 0.392)
    lid_pivot.rotation_euler = (-0.115, 0, 0)
    ca.link_to_col(lid_pivot, col)
    ca.parent_keep_local(lid_pivot, root)

    ca.add_cyl("LB_lid_arch", 0.26, 0.26, 0.72, (0, -0.25, 0.01), (0, math.pi * 0.5, 0), mat_qb, col, lid_pivot, 36, uv_mode="cyl_x", uv_scale=1.0)
    for bx in (-0.34, 0.34):
        ca.add_cyl(f"LB_lid_band_{bx:.1f}", 0.282, 0.282, 0.078, (bx, -0.25, 0.01), (0, math.pi * 0.5, 0), mat_gold, col, lid_pivot, 36, bevel=0.008, uv_mode="cyl_x", uv_scale=1.0)

    # Crisp 3D White '?' Emblems on front, back, left/right sides & lid front-top!
    _add_block_question_3d("LB_q_front_L", (-0.195, -0.268, 0.195), (0, 0, 0), 1.05, mat_white, mat_brown, col, root)
    _add_block_question_3d("LB_q_front_R", (0.195, -0.268, 0.195), (0, 0, 0), 1.05, mat_white, mat_brown, col, root)
    _add_block_question_3d("LB_q_back_L", (-0.195, 0.268, 0.195), (0, 0, math.pi), 1.05, mat_white, mat_brown, col, root)
    _add_block_question_3d("LB_q_back_R", (0.195, 0.268, 0.195), (0, 0, math.pi), 1.05, mat_white, mat_brown, col, root)
    _add_block_question_3d("LB_q_side_L", (0.370, 0.0, 0.195), (0, 0, math.pi * 0.5), 1.05, mat_white, mat_brown, col, root)
    _add_block_question_3d("LB_q_side_R", (-0.370, 0.0, 0.195), (0, 0, -math.pi * 0.5), 1.05, mat_white, mat_brown, col, root)
    _add_block_question_3d("LB_q_lid_top", (0.0, -0.435, 0.205), (-0.78, 0, 0), 1.35, mat_white, mat_brown, col, lid_pivot)

    # Chunky gold padlock + 3D '?' + coin-ring hanging the 99,99 € price tag!
    ca.add_torus("LB_lock_shackle", 0.064, 0.020, (0, -0.292, 0.340), (math.pi * 0.5, 0, 0), mat_gold, col, root, uv_scale=2.5)
    ca.add_box("LB_lock_body", (0.168, 0.072, 0.158), (0, -0.300, 0.236), (0, 0, 0), mat_gold, col, root, bevel=0.020, uv_scale=2.6)
    ca.add_box("LB_lock_inlay", (0.128, 0.016, 0.118), (0, -0.332, 0.236), (0, 0, 0), mat_brown, col, root, bevel=0.006, uv_scale=None)
    ca.add_extruded_question_mark((0.0, -0.342, 0.236), (0, 0, 0), mat_white, col, root)

    # Gold coin loop holding the 99,99 € tag
    ca.add_torus("LB_w01_coin_ring", 0.032, 0.008, (0.395, -0.175, 0.315), (0, math.pi * 0.5, -0.35), mat_gold, col, root, uv_scale=None)
    ca.add_tapered_tube("LB_tag_string", [(0.405, -0.180, 0.292), (0.432, -0.195, 0.220)], 0.006, [1.0, 1.0], mat_rope, col, root, bevel_res=8, uv_scale=(1.0, 1.0))
    ca.add_box("LB_tag_card", (0.120, 0.010, 0.180), (0.440, -0.196, 0.126), (0.04, 0.16, -0.26), mat_tag, col, root, bevel=0.003, uv_scale=None)
    ca.add_decal_plane("LB_tag_decal_f", 0.115, 0.174, (0.438, -0.203, 0.126), (0.04, 0.16, -0.26), mat_tag, col, root)
    ca.add_decal_plane("LB_tag_decal_b", 0.115, 0.174, (0.442, -0.189, 0.126), (-0.04, -0.16, math.pi - 0.26), mat_tag, col, root)
    return root


# ---------------------------------------------------------------------------
# ASSET 5 (W01): Unbemalter grauer T-Pose-Klempner-Dummy!
# ---------------------------------------------------------------------------
def build_tpose_w01(col, pbr, theme, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_tpose_npc", None)
    root.location = pos
    ca.link_to_col(root, col)

    # Kept 100% unpainted tabletop primer-gray for the hilarious running gag!
    mat_gray = ca.make_mat("MAT_tpose_gray", pbr_set=pbr["resin"], normal_strength=0.15)
    mat_base = ca.make_mat("MAT_tpose_base", (0.20, 0.22, 0.25), roughness=0.72)
    mat_hi = ca.make_mat("MAT_tpose_btn", (0.44, 0.46, 0.50), roughness=0.52)

    ca.add_cyl("TP_base", 0.34, 0.305, 0.056, (0, 0, 0.028), (0, 0, 0), mat_base, col, root, 40, bevel=0.008, uv_scale=None)

    # Oversized chunky cartoon plumber boots & legs
    for side, sx in (("L", 0.116), ("R", -0.116)):
        ca.add_uv_sphere(f"TP_boot_{side}", 0.105, (sx, -0.058, 0.115), (0.94, 1.56, 0.64), mat_gray, col, root, uv_scale=2.0)
        ca.add_cyl(f"TP_sole_{side}", 0.088, 0.090, 0.032, (sx, -0.055, 0.068), (0, 0, 0), mat_base, col, root, 22, bevel=0.005, uv_scale=None)
        ca.add_cyl(f"TP_leg_{side}", 0.086, 0.108, 0.54, (sx, 0.0, 0.42), (0, 0, 0), mat_gray, col, root, 24, uv_mode="cyl_z", uv_scale=1.5)

    # Plump cartoon plumber belly & sculpted overalls (Latzhose!)
    ca.add_uv_sphere("TP_belly", 0.265, (0.0, -0.015, 0.88), (1.06, 0.94, 1.02), mat_gray, col, root, segs=30, rings=22, uv_scale=2.0)
    ca.add_uv_sphere("TP_chest", 0.228, (0.0, 0.0, 1.18), (1.08, 0.84, 0.88), mat_gray, col, root, segs=28, rings=20, uv_scale=2.0)
    # Overalls front bib + back panel + shoulder straps + 2 big round buttons!
    ca.add_box("TP_overall_bib", (0.275, 0.075, 0.275), (0.0, -0.165, 1.11), (-0.12, 0, 0), mat_gray, col, root, bevel=0.025, uv_scale=2.0)
    ca.add_box("TP_overall_back", (0.290, 0.075, 0.295), (0.0, 0.165, 1.11), (0.12, 0, 0), mat_gray, col, root, bevel=0.025, uv_scale=2.0)
    for side, sx in (("L", 0.108), ("R", -0.108)):
        ca.add_tapered_tube(
            f"TP_strap_{side}",
            [(sx, -0.175, 1.22), (sx, -0.100, 1.37), (sx, 0.065, 1.37), (sx, 0.175, 1.22)],
            0.032,
            [1.0, 1.0, 1.0, 1.0],
            mat_gray,
            col,
            root,
            bevel_res=10,
            scale_flat=(1.1, 0.45, 1.0),
            uv_scale=(1.0, 1.0),
        )
        # Big iconic round overall button!
        ca.add_cyl(f"TP_btn_{side}", 0.042, 0.040, 0.024, (sx, -0.205, 1.215), (math.pi * 0.5 - 0.14, 0, 0), mat_hi, col, root, 22, bevel=0.005, uv_scale=None)

    # Rigid T-Pose arms + puffy cartoon plumber gloves!
    for side, sx in (("L", 0.245), ("R", -0.245)):
        sgn = 1.0 if sx > 0 else -1.0
        ca.add_uv_sphere(f"TP_sh_{side}", 0.102, (sx, 0, 1.27), (1.06, 1.02, 0.94), mat_gray, col, root, uv_scale=2.0)
        ca.add_cyl(f"TP_arm_{side}", 0.064, 0.056, 0.50, (sx + 0.25 * sgn, 0, 1.26), (0, math.pi * 0.5 * sgn, 0), mat_gray, col, root, 20, uv_mode="cyl_x", uv_scale=1.5)
        ca.add_torus(f"TP_glove_cuff_{side}", 0.066, 0.024, (sx + 0.50 * sgn, 0, 1.26), (0, math.pi * 0.5, 0), mat_hi, col, root, uv_scale=None)
        ca.add_sculpted_hand(f"TP_hand_{side}", (sx + 0.54 * sgn, 0, 1.26), (0, math.pi * 0.5 * -sgn, 0), 0.18, mat_gray, col, root, finger_scale=1.35)

    # Cartoon plumber head + big round Pixar nose + chunky wavy 3D mustache + plump gray cap!
    ca.add_cyl("TP_neck", 0.072, 0.072, 0.095, (0, 0, 1.38), (0, 0, 0), mat_gray, col, root, 20, uv_scale=None)
    ca.add_uv_sphere("TP_head", 0.160, (0, 0, 1.545), (0.98, 0.98, 1.04), mat_gray, col, root, segs=28, rings=20, uv_scale=2.0)
    for side, sx in (("L", 0.155), ("R", -0.155)):
        ca.add_uv_sphere(f"TP_ear_{side}", 0.042, (sx, 0.01, 1.535), (0.48, 0.78, 1.15), mat_gray, col, root, segs=14, rings=10, uv_scale=None)
    # Big round cartoon plumber nose
    ca.add_uv_sphere("TP_w01_nose", 0.062, (0.0, -0.165, 1.535), (1.12, 1.18, 0.94), mat_gray, col, root, segs=20, rings=14, uv_scale=None)
    # Symmetrical chunky wavy 3D Mario mustache!
    for side, sgn in (("L", 1.0), ("R", -1.0)):
        ca.add_tapered_tube(
            f"TP_w01_stache_{side}",
            [
                (0.010 * sgn, -0.168, 1.482),
                (0.056 * sgn, -0.162, 1.472),
                (0.106 * sgn, -0.132, 1.484),
                (0.136 * sgn, -0.098, 1.508),
            ],
            0.030,
            [1.12, 1.24, 1.02, 0.58],
            mat_base,
            col,
            root,
            bevel_res=10,
            samples_per_seg=4,
            uv_scale=(1.0, 1.0),
        )
    # Plump unpainted matte-gray Mario cap with proud circular front badge disc (ZERO slit / square!)
    _add_mario_n_cap("TP_w01_cap", (0.0, 0.012, 1.622), (-0.10, 0.0, 0.0), 1.04, mat_gray, mat_base, mat_hi, None, col, root)
    return root


# ---------------------------------------------------------------------------
# ASSET 6 (W01): Warp-Pipe- & Kart-Curb-Poolleiter!
# ---------------------------------------------------------------------------
def build_ladder_w01(col, pbr, theme, pos=(0, 0, 0)):
    root = bpy.data.objects.new("ASSET_sims_pool_ladder", None)
    root.location = pos
    ca.link_to_col(root, col)

    mat_pipe = ca.make_mat("MAT_w01_pl_pipe", pbr_set=pbr["warp_pipe_green"], metallic=0.10, coat=0.96, normal_strength=0.08)
    mat_red = ca.make_mat("MAT_w01_pl_red", (0.86, 0.065, 0.055), roughness=0.28, coat=0.72)
    mat_wht = ca.make_mat("MAT_w01_pl_wht", (0.96, 0.95, 0.92), roughness=0.28, coat=0.72)
    mat_gold = ca.make_mat("MAT_w01_pl_gold", pbr_set=pbr["hammered_gold"], metallic=0.92, coat=0.55, normal_strength=0.18)

    for side, sx in (("L", 0.28), ("R", -0.28)):
        pts = [(sx, -0.02, 0.0), (sx, -0.02, 0.95), (sx, -0.01, 1.18), (sx, 0.08, 1.38), (sx, 0.28, 1.44), (sx, 0.44, 1.32), (sx, 0.48, 1.08), (sx, 0.48, 0.72)]
        ca.add_tapered_tube(f"PL_rail_{side}", pts, 0.036, [1.0] * len(pts), mat_pipe, col, root, bevel_res=14, samples_per_seg=6, uv_scale=(1.0, 2.5))
        # Iconic wide stepped green Warp-Pipe collars at bottom feet & deck mounts!
        ca.add_cyl(f"PL_foot_{side}", 0.058, 0.058, 0.056, (sx, -0.02, 0.028), (0, 0, 0), mat_pipe, col, root, 26, bevel=0.008, uv_scale=None)
        ca.add_cyl(f"PL_flange_b_{side}", 0.072, 0.064, 0.052, (sx, 0.48, 0.745), (0, 0, 0), mat_pipe, col, root, 26, bevel=0.008, uv_scale=None)

    # 4 Chunky Red-White Racing Curb Steps with shiny golden coin-bolt caps!
    for i, z in enumerate((0.22, 0.47, 0.72, 0.97)):
        for k in range(5):
            seg_w = 0.098
            ox = -0.196 + k * seg_w
            ca.add_box(f"PL_curb_{i}_{k}", (seg_w - 0.003, 0.132, 0.042), (ox, -0.02, z), (0, 0, 0), mat_red if (k % 2 == 0) else mat_wht, col, root, bevel=0.010, uv_scale=None)
        for sx in (-0.28, 0.28):
            ca.add_cyl(f"PL_bolt_{i}_{sx:.2f}", 0.022, 0.022, 0.018, (sx * 1.135, -0.02, z), (0, math.pi * 0.5, 0), mat_gold, col, root, 18, bevel=0.004, uv_scale=None)
    return root


# ---------------------------------------------------------------------------
# STAGE (W01): Pilzkönigreich-Rennstrecke (Asphalt + Finish Line + Curbs + Grass!)
# ---------------------------------------------------------------------------
def build_stage_w01(col, pbr, theme):
    root = bpy.data.objects.new("STAGE_pedestal", None)
    ca.link_to_col(root, col)

    mat_asph = ca.make_mat("MAT_w01_asphalt", pbr_set=pbr["slate"], metallic=0.06, normal_strength=0.22)
    mat_grass = ca.make_mat("MAT_w01_grass", pbr_set=pbr["cartoon_grass"], normal_strength=0.28, sheen=0.14)
    mat_finish = ca.make_mat("MAT_w01_finish", pbr_set=pbr["finish_check"], normal_strength=0.12)
    mat_red = ca.make_mat("MAT_stage_curb_red", (0.86, 0.065, 0.055), roughness=0.34, coat=0.45)
    mat_wht = ca.make_mat("MAT_stage_curb_wht", (0.96, 0.95, 0.92), roughness=0.34, coat=0.45)
    mat_pipe = ca.make_mat("MAT_w01_riser_pipe", pbr_set=pbr["warp_pipe_green"], metallic=0.10, coat=0.92, normal_strength=0.08)

    # Outer vibrant cartoon-green grass ring framing the turntable diorama!
    ca.add_cyl("STAGE_grass_rim", 3.68, 3.58, 0.16, (0, 0.2, -0.095), (0, 0, 0), mat_grass, col, root, 64, bevel=0.025, uv_mode="box", uv_scale=0.32)
    # Main Kart-track asphalt disc
    ca.add_cyl("STAGE_disc", 3.24, 3.16, 0.16, (0, 0.2, -0.08), (0, 0, 0), mat_asph, col, root, 64, bevel=0.020, uv_mode="box", uv_scale=0.36)

    # Checkered Start/Finish stripe flush across the track!
    strip = ca.add_box("STAGE_finish_line", (6.0, 0.56, 0.010), (0, 0.85, -0.002), (0, 0, 0), mat_finish, col, root, bevel=0.001, uv_scale=None)
    bm = bmesh.new()
    bm.from_mesh(strip.data)
    uv_l = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for lp in f.loops:
            lp[uv_l].uv = ((lp.vert.co.x + 3.0) / 6.0, (lp.vert.co.y + 0.28) / 0.56)
    bm.to_mesh(strip.data)
    bm.free()

    # Alternating glossy red-and-white racing curbs around track perimeter
    segs = 36
    r_mid = 3.22
    arc_len = (2.0 * math.pi * r_mid) / segs
    for i in range(segs):
        ang = (2.0 * math.pi * i) / segs
        cx = r_mid * math.cos(ang)
        cy = 0.2 + r_mid * math.sin(ang)
        ca.add_box(f"STAGE_curb_{i}", (0.18, arc_len * 1.03, 0.072), (cx, cy, 0.010), (0, 0, ang), mat_red if (i % 2 == 0) else mat_wht, col, root, bevel=0.014, uv_scale=None)

    # Warp-Pipe riser pedestal under the Glitch-Thermos!
    ca.add_cyl("STAGE_thermos_riser", 0.28, 0.28, 0.34, (0.35, -0.10, 0.17), (0, 0, 0), mat_pipe, col, root, 40, bevel=0.012, uv_mode="cyl_z", uv_scale=1.0)
    ca.add_cyl("STAGE_thermos_riser_lip", 0.33, 0.33, 0.095, (0.35, -0.10, 0.375), (0, 0, 0), mat_pipe, col, root, 40, bevel=0.016, uv_mode="cyl_z", uv_scale=1.0)
    ca.add_cyl("STAGE_navi_ring", 0.26, 0.26, 0.024, (-0.82, -0.35, 0.012), (0, 0, 0), mat_wht, col, root, 32, bevel=0.006, uv_scale=None)
    return root


# ---------------------------------------------------------------------------
# Auto-Register World 1 Full-Style Plugin into core_assets
# ---------------------------------------------------------------------------
ca.register_world_style("w01_mario", {
    "label": "Welt 1: Pilzkönigreich-Kart-Stau (Voll-Stil)",
    "file_suffix": "w01",
    "world_bg": (0.11, 0.22, 0.42, 1.0),
    "build_pbr": build_pbr_w01,
    "build_herr_niemand": build_herr_niemand_w01,
    "build_navibot_404": build_navibot_w01,
    "build_glitch_thermos": build_thermos_w01,
    "build_legendary_lootbox": build_lootbox_w01,
    "build_tpose_npc": build_tpose_w01,
    "build_sims_pool_ladder": build_ladder_w01,
    "build_stage_pedestal": build_stage_w01,
})
