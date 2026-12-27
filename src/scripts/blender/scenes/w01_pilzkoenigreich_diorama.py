import math
import re
import bpy
import bmesh
import numpy as np
from mathutils import Vector

import core_assets as ca
import styles.style_w01_mario as sw01
import packs.w01_pilzkoenigreich_assets as wp


# ---------------------------------------------------------------------------
# Fast Material Cache & Zero-bpy.ops Prototype Hierarchy Cloning
# ---------------------------------------------------------------------------
def get_mat(name, *args, **kwargs):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    return ca.make_mat(name, *args, **kwargs)


def clone_hierarchy(src_root, new_name, col, pos=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), parent=None, mat_map=None):
    """Clone an entire object hierarchy using pure bpy.data (ZERO bpy.ops, O(1) speed!)."""
    root_clone = bpy.data.objects.new(new_name, None)
    root_clone.location = pos
    root_clone.rotation_euler = rot
    root_clone.scale = scale
    ca.link_to_col(root_clone, col)
    if parent is not None:
        ca.parent_keep_local(root_clone, parent)

    def _rec(src_parent, dst_parent):
        for ch in src_parent.children:
            if ch.type == "MESH" and ch.data is not None:
                mat = ch.data.materials[0] if ch.data.materials else None
                base_mname = re.sub(r"\.\d+$", "", mat.name) if mat is not None else ""
                swap_mat = (
                    (mat_map.get(mat.name) or mat_map.get(base_mname))
                    if (mat_map and mat is not None)
                    else None
                )
                if swap_mat is not None:
                    me = ch.data.copy()
                    if me.materials:
                        me.materials[0] = swap_mat
                    else:
                        me.materials.append(swap_mat)
                else:
                    me = ch.data
                c = bpy.data.objects.new(f"{new_name}_{ch.name}", me)
            else:
                c = bpy.data.objects.new(f"{new_name}_{ch.name}", None)
            c.location = ch.location.copy()
            c.rotation_euler = ch.rotation_euler.copy()
            c.scale = ch.scale.copy()
            ca.link_to_col(c, col)
            ca.parent_keep_local(c, dst_parent)
            _rec(ch, c)

    _rec(src_root, root_clone)
    return root_clone


def _make_empty(name, col, pos=(0, 0, 0), rot=(0, 0, 0), parent=None):
    obj = bpy.data.objects.new(name, None)
    obj.location = pos
    obj.rotation_euler = rot
    ca.link_to_col(obj, col)
    if parent is not None:
        ca.parent_keep_local(obj, parent)
    return obj


# ---------------------------------------------------------------------------
# Extra World-1 Island PBR Textures (low VRAM: 256-512px max, shared everywhere!)
# ---------------------------------------------------------------------------
def build_island_pbr():
    lib = wp.build_pbr_w01_pack()
    S = 512
    yy, xx = np.meshgrid(
        np.linspace(0, 1, S, endpoint=False),
        np.linspace(0, 1, S, endpoint=False),
        indexing="ij",
    )

    wp.KART_PRESETS["pink"] = {
        "body": (0.90, 0.19, 0.56),
        "accent": (0.98, 0.96, 0.98),
        "rim": (0.98, 0.84, 0.24),
        "badge": "kart_badge_1",
        "seat": (0.14, 0.10, 0.16),
    }
    wp.KART_PRESETS["purple"] = {
        "body": (0.44, 0.14, 0.84),
        "accent": (0.96, 0.95, 0.99),
        "rim": (0.96, 0.78, 0.14),
        "badge": "kart_badge_7",
        "seat": (0.12, 0.11, 0.17),
    }
    wp.KART_PRESETS["gold"] = {
        "body": (0.96, 0.74, 0.08),
        "accent": (0.99, 0.98, 0.92),
        "rim": (0.98, 0.96, 0.90),
        "badge": "kart_badge_1",
        "seat": (0.16, 0.12, 0.08),
    }

    # Earth/dirt floating island skirt texture
    n_dt = ca._tileable_noise(256, [(6, 0.45), (20, 0.35), (64, 0.20)], seed=301)
    strata = 0.5 + 0.5 * np.sin(yy[:256, :256] * 2.0 * math.pi * 6.0 + n_dt * 1.6)
    col_dt = np.stack([
        0.44 + (strata - 0.5) * 0.08 + (n_dt - 0.5) * 0.06,
        0.27 + (strata - 0.5) * 0.06 + (n_dt - 0.5) * 0.04,
        0.14 + (strata - 0.5) * 0.03 + (n_dt - 0.5) * 0.03,
    ], axis=-1)
    lib["island_dirt"] = (
        ca._np_to_image("PBR_w01i_dirt_col", ca._rgb_to_rgba(col_dt), "sRGB"),
        ca._np_to_image("PBR_w01i_dirt_nrm", ca._height_to_normal_rgba(0.6 * n_dt + 0.4 * strata, 1.8), "Non-Color"),
        ca._np_to_image("PBR_w01i_dirt_rgh", ca._gray_to_rgba(0.86 + (1.0 - n_dt) * 0.10), "Non-Color"),
    )

    # Pixelated Minecraft Creeper texture
    rng = np.random.default_rng(404)
    greens = np.array([
        [0.18, 0.62, 0.16],
        [0.24, 0.72, 0.20],
        [0.14, 0.52, 0.12],
        [0.30, 0.78, 0.24],
        [0.42, 0.80, 0.36],
    ], dtype=np.float32)
    grid = greens[rng.integers(0, len(greens), size=(16, 16))]
    lib["creeper_skin"] = ca._np_to_image(
        "TEX_w01i_creeper_skin",
        ca._rgb_to_rgba(np.repeat(np.repeat(grid, 16, axis=0), 16, axis=1)),
        "sRGB",
    )

    face = grid.copy()
    def rect(x0, y0, x1, y1):
        face[y0:y1, x0:x1] = [0.03, 0.04, 0.03]
    rect(2, 9, 6, 13)
    rect(10, 9, 14, 13)
    rect(6, 5, 10, 9)
    rect(4, 3, 12, 7)
    rect(4, 1, 6, 5)
    rect(10, 1, 12, 5)
    lib["creeper_face"] = ca._np_to_image(
        "TEX_w01i_creeper_face",
        ca._rgb_to_rgba(np.repeat(np.repeat(face, 16, axis=0), 16, axis=1)),
        "sRGB",
    )

    # 99% Glitch Loading Sign texture
    w, h = 512, 256
    img_s, buf_s = ca.make_rgba_image("TEX_w01i_glitch99", w, h, fill=(0.06, 0.05, 0.12, 1.0))
    for y in range(h):
        for x in range(w):
            if x < 10 or x >= w - 10 or y < 10 or y >= h - 10:
                buf_s[y, x, :3] = [0.95, 0.16, 0.78] if ((x // 24 + y // 24) % 2 == 0) else [0.12, 0.90, 1.0]
    buf_s[52:102, 46:w - 46, :3] = [0.18, 0.18, 0.24]
    bar_end = 46 + int((w - 92) * 0.94)
    buf_s[60:94, 54:bar_end, :3] = [0.18, 0.95, 0.85]
    ca.draw_text(buf_s, w, h, "99", 210, 174, 13, (0.98, 0.30, 0.90, 1.0))
    ca.draw_circle(buf_s, w, h, 344, 202, 15, (0.20, 0.96, 1.0, 1.0))
    ca.draw_circle(buf_s, w, h, 344, 202, 6, (0.06, 0.05, 0.12, 1.0))
    ca.draw_circle(buf_s, w, h, 392, 146, 15, (0.20, 0.96, 1.0, 1.0))
    ca.draw_circle(buf_s, w, h, 392, 146, 6, (0.06, 0.05, 0.12, 1.0))
    ca.draw_segment(buf_s, w, h, 344, 144, 394, 204, 7, (0.20, 0.96, 1.0, 1.0))
    buf_s[126:136, :, :3] = np.roll(buf_s[126:136, :, :3], 14, axis=1)
    lib["glitch_99_sign"] = ca.finalize_image(img_s, buf_s)

    # Extra purple mushroom cap for shady Black Market dealer
    lib["mushroom_spots_purple"] = wp.make_mushroom_spots_pbr("w01_shroom_purple", (0.42, 0.10, 0.72), seed=219, roughness=0.22)
    return lib


# ---------------------------------------------------------------------------
# Reusable Prototype Builder (Built ONCE, cloned 80+ times in < 0.1 s!)
# ---------------------------------------------------------------------------
def _build_mini_toad_proto(name, col, pbr, waving=True):
    root = _make_empty(name, col)
    mat_cap = get_mat("MAT_fan_cap_red", pbr_set=pbr["mushroom_spots_red"], coat=0.65, normal_strength=0.10)
    mat_skin = get_mat("MAT_fan_skin", pbr_set=pbr["toad_skin"], normal_strength=0.04)
    mat_wht = get_mat("MAT_fan_wht", (0.96, 0.95, 0.92), roughness=0.45)
    mat_vest = get_mat("MAT_fan_vest_base", (0.10, 0.32, 0.86), roughness=0.45)
    mat_eye = get_mat("MAT_fan_eye", (0.04, 0.04, 0.05), roughness=0.12)

    ca.add_uv_sphere(f"{name}_body", 0.16, (0, 0, 0.24), (1.0, 0.92, 1.05), mat_wht, col, root, segs=12, rings=8, uv_scale=None)
    ca.add_box(f"{name}_vest", (0.28, 0.22, 0.22), (0, 0.01, 0.36), (0, 0, 0), mat_vest, col, root, bevel=0.03, uv_scale=None)
    ca.add_uv_sphere(f"{name}_head", 0.145, (0, -0.01, 0.56), (1.02, 0.98, 0.95), mat_skin, col, root, segs=12, rings=8, uv_scale=None)
    for sx in (-0.048, 0.048):
        ca.add_uv_sphere(f"{name}_eye_{sx:.2f}", 0.020, (sx, -0.14, 0.58), (0.75, 0.5, 1.4), mat_eye, col, root, segs=8, rings=6, uv_scale=None)
    wp._add_mushroom_dome(f"{name}_cap", 0.29, 0.36, 0.65, mat_cap, mat_wht, col, root, segs=16)
    if waving:
        # Connected cheering arms angled cleanly OUT-and-UP from shoulders!
        ca.add_cyl(f"{name}_armL", 0.036, 0.032, 0.22, (0.20, -0.02, 0.45), (0, 0.72, 0), mat_skin, col, root, 8, uv_scale=None)
        ca.add_uv_sphere(f"{name}_glL", 0.048, (0.285, -0.02, 0.535), (1, 1, 1), mat_wht, col, root, segs=8, rings=6, uv_scale=None)
        ca.add_cyl(f"{name}_armR", 0.036, 0.032, 0.22, (-0.20, -0.02, 0.45), (0, -0.72, 0), mat_skin, col, root, 8, uv_scale=None)
        ca.add_uv_sphere(f"{name}_glR", 0.048, (-0.285, -0.02, 0.535), (1, 1, 1), mat_wht, col, root, segs=8, rings=6, uv_scale=None)
    return root


def _make_shared_mat_palettes(pbr):
    """Cached shared materials for color-swapping cloned Karts, Toads & Houses!"""
    mats = {
        "cap": {
            "red": get_mat("MAT_fan_cap_red", pbr_set=pbr["mushroom_spots_red"], coat=0.65, normal_strength=0.10),
            "blue": get_mat("MAT_fan_cap_blue", pbr_set=pbr["mushroom_spots_blue"], coat=0.65, normal_strength=0.10),
            "green": get_mat("MAT_fan_cap_green", pbr_set=pbr["mushroom_spots_green"], coat=0.65, normal_strength=0.10),
            "purple": get_mat("MAT_fan_cap_purple", pbr_set=pbr["mushroom_spots_purple"], coat=0.65, normal_strength=0.10),
        },
        "vest": {
            "blue": get_mat("MAT_fan_vest_base", (0.10, 0.32, 0.86), roughness=0.45),
            "gold": get_mat("MAT_fan_vest_gold", (0.94, 0.72, 0.10), roughness=0.45),
            "red": get_mat("MAT_fan_vest_red", (0.86, 0.16, 0.14), roughness=0.45),
            "orange": get_mat("MAT_fan_vest_org", (0.96, 0.48, 0.06), roughness=0.45),
            "dark": get_mat("MAT_fan_vest_dark", (0.10, 0.10, 0.14), roughness=0.45),
        },
        "kart_body": {},
        "kart_rim": {},
        "house_cap": {
            "red": get_mat("MAT_w01_mh_cap_red", pbr_set=pbr["mushroom_spots_red"], coat=0.72, normal_strength=0.18),
            "blue": get_mat("MAT_w01_mh_cap_blue", pbr_set=pbr["mushroom_spots_blue"], coat=0.72, normal_strength=0.18),
            "green": get_mat("MAT_w01_mh_cap_green", pbr_set=pbr["mushroom_spots_green"], coat=0.72, normal_strength=0.18),
        },
    }
    for ck, pr in wp.KART_PRESETS.items():
        mats["kart_body"][ck] = get_mat(f"MAT_w01_kart_body_{ck}", pr["body"], roughness=0.16, metallic=0.18, coat=1.0)
        mats["kart_rim"][ck] = get_mat(f"MAT_w01_kart_rim_{ck}", pr["rim"], roughness=0.22, metallic=0.65, coat=0.70)
    return mats


def build_prototypes(col_protos, pbr):
    pal = _make_shared_mat_palettes(pbr)
    protos = {
        "kart_std": wp.build_w01_kart(col_protos, pbr, color_key="red", number_str="1", with_spoiler=False),
        "kart_wing": wp.build_w01_kart(col_protos, pbr, color_key="blue", number_str="7", with_spoiler=True),
        "toad_wave": _build_mini_toad_proto("PROTO_toad_wave", col_protos, pbr, waving=True),
        "toad_seat": _build_mini_toad_proto("PROTO_toad_seat", col_protos, pbr, waving=False),
        "house": wp.build_w01_mushroom_house(col_protos, pbr, cap_color="red"),
        "tree": wp.build_w01_cartoon_tree(col_protos, pbr),
        "pipe": wp.build_w01_warp_pipe(col_protos, pbr),
        "banana": wp.build_w01_banana_peel(col_protos, pbr),
        "boost": wp.build_w01_boost_pad(col_protos, pbr),
        "coin": wp.build_w01_gold_coin(col_protos, pbr),
        "blocks": wp.build_w01_block_cluster(col_protos, pbr),
        "blue_shell": wp.build_w01_blue_shell(col_protos, pbr),
        "cone": wp.build_w01_traffic_cone(col_protos, pbr),
        "barricade": wp.build_w01_barricade(col_protos, pbr),
        "curb_red": _make_empty("PROTO_curb_red", col_protos),
        "curb_wht": _make_empty("PROTO_curb_wht", col_protos),
        "dash": _make_empty("PROTO_dash", col_protos),
        "tire_stack": _make_empty("PROTO_tire", col_protos),
    }
    mat_red = get_mat("MAT_i_red", (0.86, 0.065, 0.055), roughness=0.34, coat=0.42)
    mat_wht = get_mat("MAT_i_wht", (0.96, 0.95, 0.92), roughness=0.34, coat=0.42)
    mat_dash = get_mat("MAT_i_dash", (0.98, 0.90, 0.22), roughness=0.40)
    mat_tire = get_mat("MAT_w01_tire", pbr_set=pbr["tire_rubber"], normal_strength=0.65)
    ca.add_box("CRB_r", (0.34, 1.38, 0.11), (0, 0, 0), (0, 0, 0), mat_red, col_protos, protos["curb_red"], bevel=0.02, uv_scale=None)
    ca.add_box("CRB_w", (0.34, 1.38, 0.11), (0, 0, 0), (0, 0, 0), mat_wht, col_protos, protos["curb_wht"], bevel=0.02, uv_scale=None)
    ca.add_box("DSH_m", (0.95, 0.16, 0.014), (0, 0, 0), (0, 0, 0), mat_dash, col_protos, protos["dash"], bevel=0.0, uv_scale=None)
    ca.add_torus("TIR_m", 0.22, 0.085, (0, 0, 0), (0, 0, 0), mat_tire, col_protos, protos["tire_stack"], major_seg=14, minor_seg=8, uv_scale=None)
    return protos, pal


def spawn_kart(protos, pal, name, col, pos, rot=(0, 0, 0), scale=(1, 1, 1), color_key="red", with_spoiler=False, parent=None):
    base_key = "wing" if with_spoiler else "std"
    proto = protos[f"kart_{base_key}"]
    src_col = "blue" if with_spoiler else "red"
    mat_map = {}
    if color_key != src_col:
        mat_map[f"MAT_w01_kart_body_{src_col}"] = pal["kart_body"][color_key]
        mat_map[f"MAT_w01_kart_rim_{src_col}"] = pal["kart_rim"][color_key]
    return clone_hierarchy(proto, name, col, pos=pos, rot=rot, scale=scale, parent=parent, mat_map=mat_map)


def spawn_toad(protos, pal, name, col, pos, rot_z=0.0, cap_color="red", vest_key="blue", waving=True, parent=None):
    proto = protos["toad_wave"] if waving else protos["toad_seat"]
    mat_map = {}
    if cap_color != "red":
        mat_map["MAT_fan_cap_red"] = pal["cap"][cap_color]
    if vest_key != "blue":
        mat_map["MAT_fan_vest_base"] = pal["vest"][vest_key]
    return clone_hierarchy(proto, name, col, pos=pos, rot=(0, 0, rot_z), parent=parent, mat_map=mat_map)


def spawn_house(protos, pal, name, col, pos, rot_z=0.0, cap_color="red", parent=None):
    mat_map = {}
    if cap_color != "red":
        mat_map["MAT_w01_mh_cap_red"] = pal["house_cap"][cap_color]
    return clone_hierarchy(protos["house"], name, col, pos=pos, rot=(0, 0, rot_z), parent=parent, mat_map=mat_map)


# ---------------------------------------------------------------------------
# Floating Island Terrain, Oval Track & Crossroad Plaza (Static)
# ---------------------------------------------------------------------------
def build_island_terrain(col, pbr, protos):
    root = _make_empty("STATIC_island_terrain", col)
    mat_grass = get_mat("MAT_i_grass", pbr_set=pbr["cartoon_grass"], normal_strength=0.22, sheen=0.10)
    mat_dirt = get_mat("MAT_i_dirt", pbr_set=pbr["island_dirt"], normal_strength=0.35)
    mat_asph = get_mat("MAT_i_asph", pbr_set=pbr["clean_asphalt"], normal_strength=0.16)
    mat_sidewalk = get_mat("MAT_i_sidewalk", (0.78, 0.77, 0.74), roughness=0.72)
    mat_finish = get_mat("MAT_i_finish", pbr_set=pbr["finish_check"], normal_strength=0.08)

    grass_slab = ca.add_cyl("IS_grass", 1.0, 0.97, 0.56, (0, 0.4, -0.33), (0, 0, 0), mat_grass, col, root, 48, bevel=0.08, uv_mode="box", uv_scale=0.18)
    grass_slab.scale = (16.2, 12.2, 1.0)
    bpy.context.view_layer.objects.active = grass_slab
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    ca.apply_box_uv(grass_slab, scale=0.18)

    dirt_mid = ca.add_cyl("IS_dirt_mid", 1.0, 0.84, 2.0, (0, 0.4, -1.60), (0, 0, 0), mat_dirt, col, root, 36, bevel=0.0, uv_mode="box", uv_scale=0.16)
    dirt_mid.scale = (15.4, 11.4, 1.0)
    bpy.context.view_layer.objects.active = dirt_mid
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    ca.apply_box_uv(dirt_mid, scale=0.16)

    dirt_bot = ca.add_cyl("IS_dirt_bot", 0.42, 0.84, 1.8, (0, 0.4, -3.50), (0, 0, 0), mat_dirt, col, root, 28, bevel=0.0, uv_mode="box", uv_scale=0.18)
    dirt_bot.scale = (12.8, 9.4, 1.0)
    bpy.context.view_layer.objects.active = dirt_bot
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    ca.apply_box_uv(dirt_bot, scale=0.18)

    bm = bmesh.new()
    segs = 64
    rx_in, ry_in = 6.9, 4.1
    rx_out, ry_out = 12.2, 8.6
    cy_off = -0.35
    v_in_t, v_out_t, v_in_b, v_out_b = [], [], [], []
    for i in range(segs):
        a = (2.0 * math.pi * i) / segs
        ca_v, sa_v = math.cos(a), math.sin(a)
        v_in_t.append(bm.verts.new((rx_in * ca_v, cy_off + ry_in * sa_v, 0.00)))
        v_out_t.append(bm.verts.new((rx_out * ca_v, cy_off + ry_out * sa_v, 0.00)))
        v_in_b.append(bm.verts.new((rx_in * ca_v, cy_off + ry_in * sa_v, -0.09)))
        v_out_b.append(bm.verts.new((rx_out * ca_v, cy_off + ry_out * sa_v, -0.09)))
    uv_l = bm.loops.layers.uv.verify()
    for i in range(segs):
        ni = (i + 1) % segs
        f_top = bm.faces.new((v_in_t[i], v_out_t[i], v_out_t[ni], v_in_t[ni]))
        for lp in f_top.loops:
            lp[uv_l].uv = (lp.vert.co.x * 0.24, lp.vert.co.y * 0.24)
        bm.faces.new((v_out_b[i], v_out_b[ni], v_out_t[ni], v_out_t[i]))
        bm.faces.new((v_in_t[i], v_in_t[ni], v_in_b[ni], v_in_b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("IS_track_oval")
    bm.to_mesh(mesh)
    bm.free()
    track_obj = bpy.data.objects.new("IS_track_oval", mesh)
    ca.link_to_col(track_obj, col)
    ca.assign_mat(track_obj, mat_asph, uv_mode=None, uv_scale=None)
    ca.set_smooth(track_obj)
    ca.parent_keep_local(track_obj, root)

    ca.add_box("IS_plaza_main", (11.2, 9.6, 0.08), (0.0, -3.2, -0.042), (0, 0, 0), mat_asph, col, root, bevel=0.0, uv_scale=0.24)
    ca.add_box("IS_pit_apron", (7.4, 7.6, 0.08), (7.6, -2.8, -0.044), (0, 0, 0), mat_asph, col, root, bevel=0.0, uv_scale=0.24)
    ca.add_box("IS_village_walk", (4.6, 7.8, 0.09), (-7.6, -1.6, -0.03), (0, 0, 0), mat_sidewalk, col, root, bevel=0.02, uv_scale=0.45)

    # Cloned red/white outer curbs (ZERO bpy.ops in loop!)
    curb_segs = 52
    for i in range(curb_segs):
        a = (2.0 * math.pi * i) / curb_segs
        cx = (rx_out + 0.14) * math.cos(a)
        cy = cy_off + (ry_out + 0.14) * math.sin(a)
        tx = -(rx_out + 0.14) * math.sin(a)
        ty = (ry_out + 0.14) * math.cos(a)
        ang_z = math.atan2(ty, tx) - math.pi * 0.5
        clone_hierarchy(
            protos["curb_red"] if (i % 2 == 0) else protos["curb_wht"],
            f"IS_curb_{i}", col, pos=(cx, cy, 0.005), rot=(0, 0, ang_z), parent=root,
        )

    for i in range(0, 36, 2):
        a = (2.0 * math.pi * i) / 36
        mx = 9.55 * math.cos(a)
        my = cy_off + 6.35 * math.sin(a)
        if abs(mx) < 5.0 and my < 1.2:
            continue
        tx = -9.55 * math.sin(a)
        ty = 6.35 * math.cos(a)
        ang_z = math.atan2(ty, tx)
        clone_hierarchy(protos["dash"], f"IS_dash_{i}", col, pos=(mx, my, 0.003), rot=(0, 0, ang_z), parent=root)

    strip = ca.add_box("IS_finish_line", (3.20, 0.72, 0.012), (0.0, -0.8, 0.004), (0, 0, 0), mat_finish, col, root, bevel=0.0, uv_scale=None)
    bm2 = bmesh.new()
    bm2.from_mesh(strip.data)
    uv2 = bm2.loops.layers.uv.verify()
    for f in bm2.faces:
        for lp in f.loops:
            lp[uv2].uv = ((lp.vert.co.x + 1.6) / 3.2, (lp.vert.co.y + 0.36) / 0.72)
    bm2.to_mesh(strip.data)
    bm2.free()
    return root


# ---------------------------------------------------------------------------
# Elevated Glowing Rainbow Overpass Bridge (Static)
# ---------------------------------------------------------------------------
def build_rainbow_bridge(col, pbr, protos, pal):
    root = _make_empty("STATIC_rainbow_bridge", col)
    mat_rb = get_mat(
        "MAT_i_rainbow", (1, 1, 1), roughness=0.14, coat=0.85,
        image=pbr["boost_rainbow_img"], emission_image=True, emission_strength=1.15,
    )
    # Repeat rainbow chevrons along the ENTIRE 24 m bridge (ca.make_mat defaults to CLIP!)
    for node in mat_rb.node_tree.nodes:
        if node.type == "TEX_IMAGE":
            node.extension = "REPEAT"
    mat_rail_c = get_mat("MAT_i_rb_cyan", (0.14, 0.90, 1.0), roughness=0.2, emission=(0.14, 0.90, 1.0), emission_strength=1.1)
    mat_rail_m = get_mat("MAT_i_rb_mag", (0.98, 0.22, 0.74), roughness=0.2, emission=(0.98, 0.22, 0.74), emission_strength=1.1)
    mat_pillar = get_mat("MAT_i_pillar", (0.92, 0.91, 0.88), roughness=0.45, coat=0.30)
    mat_gold = get_mat("MAT_i_rb_gold", pbr_set=pbr["hammered_gold"], metallic=0.86, normal_strength=0.12)

    segs = 28
    half_w = 1.65
    y_mid = 3.6
    def deck_z(x):
        t = abs(x) / 12.0
        if t <= 0.42:
            return 3.25
        u = min(1.0, (t - 0.42) / 0.58)
        return 3.25 * (0.5 + 0.5 * math.cos(u * math.pi))

    # Solid thin glowing Rainbow Top Strip sitting cleanly at deck_z(x) + 0.045 (guaranteed +Z normal!)
    bm_top = bmesh.new()
    uv_t = bm_top.loops.layers.uv.verify()
    rows_t = []
    for i in range(segs + 1):
        u = i / segs
        x = -12.0 + 24.0 * u
        z = deck_z(x) + 0.045
        rows_t.append((
            bm_top.verts.new((x, y_mid - half_w + 0.06, z)),
            bm_top.verts.new((x, y_mid + half_w - 0.06, z)),
            u,
        ))
    for i in range(segs):
        a, b = rows_t[i], rows_t[i + 1]
        # Counter-clockwise viewed from +Z => guaranteed upward normal!
        ft = bm_top.faces.new((a[0], b[0], b[1], a[1]))
        ft.smooth = False
        ft.loops[0][uv_t].uv = (0.0, a[2] * 3.5)
        ft.loops[1][uv_t].uv = (0.0, b[2] * 3.5)
        ft.loops[2][uv_t].uv = (1.0, b[2] * 3.5)
        ft.loops[3][uv_t].uv = (1.0, a[2] * 3.5)
    bmesh.ops.solidify(bm_top, geom=bm_top.faces[:], thickness=0.04)
    me_top = bpy.data.meshes.new("RB_top_rainbow")
    bm_top.to_mesh(me_top)
    bm_top.free()
    top_obj = bpy.data.objects.new("RB_top_rainbow", me_top)
    ca.link_to_col(top_obj, col)
    ca.assign_mat(top_obj, mat_rb, uv_mode=None, uv_scale=None)
    ca.parent_keep_local(top_obj, root)

    bm = bmesh.new()
    rows = []
    for i in range(segs + 1):
        x = -12.0 + 24.0 * (i / segs)
        z = deck_z(x)
        v_fl = bm.verts.new((x, y_mid - half_w, z))
        v_fr = bm.verts.new((x, y_mid + half_w, z))
        v_bl = bm.verts.new((x, y_mid - half_w, z - 0.28))
        v_br = bm.verts.new((x, y_mid + half_w, z - 0.28))
        rows.append((v_fl, v_fr, v_bl, v_br))
    for i in range(segs):
        a, b = rows[i], rows[i + 1]
        bm.faces.new((a[2], b[2], b[0], a[0]))
        bm.faces.new((a[1], b[1], b[3], a[3]))
        bm.faces.new((a[3], b[3], b[2], a[2]))
        bm.faces.new((a[0], b[0], b[1], a[1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("RB_deck_body")
    bm.to_mesh(mesh)
    bm.free()
    deck = bpy.data.objects.new("RB_deck_body", mesh)
    ca.link_to_col(deck, col)
    ca.assign_mat(deck, mat_pillar, uv_mode=None, uv_scale=None)
    ca.parent_keep_local(deck, root)

    pts_f = [(-12.0 + 24.0 * i / 12, y_mid - half_w, deck_z(-12.0 + 24.0 * i / 12) + 0.24) for i in range(13)]
    pts_b = [(-12.0 + 24.0 * i / 12, y_mid + half_w, deck_z(-12.0 + 24.0 * i / 12) + 0.24) for i in range(13)]
    ca.add_tapered_tube("RB_rail_F", pts_f, 0.08, [1.0] * len(pts_f), mat_rail_c, col, root, bevel_res=8, samples_per_seg=3, uv_scale=(1.0, 2.0))
    ca.add_tapered_tube("RB_rail_B", pts_b, 0.08, [1.0] * len(pts_b), mat_rail_m, col, root, bevel_res=8, samples_per_seg=3, uv_scale=(1.0, 2.0))

    for px in (-5.6, -1.8, 1.8, 5.6):
        z_top = deck_z(px) - 0.18
        ca.add_cyl(f"RB_pil_{px:.1f}", 0.34, 0.28, z_top, (px, y_mid, z_top * 0.5), (0, 0, 0), mat_pillar, col, root, 16, uv_scale=None)
        ca.add_torus(f"RB_ring_{px:.1f}", 0.35, 0.05, (px, y_mid, 0.20), (0, 0, 0), mat_gold, col, root, major_seg=16, minor_seg=8, uv_scale=None)

    for idx, (kx, ky, kz, rx, ry, rz, ck, sp, cc) in enumerate((
        (-3.6, 3.3, 3.26, 0.0, 0.16, -1.25, "green", False, "green"),
        (-1.5, 4.0, 3.26, 0.12, -0.18, 2.15, "yellow", True, "blue"),
        (3.4, 3.4, 3.26, -0.14, 0.12, -1.85, "pink", False, "red"),
        (5.5, 3.9, 3.16, 0.05, 0.12, 1.55, "purple", True, "green"),
    )):
        k = spawn_kart(protos, pal, f"RB_kart_{idx}", col, pos=(kx, ky, kz), rot=(rx, ry, rz), color_key=ck, with_spoiler=sp, parent=root)
        spawn_toad(protos, pal, f"RB_drv_{idx}", col, pos=(0, 0.14, 0.26), cap_color=cc, vest_key="gold", waving=False, parent=k)

    for ti, loc in enumerate(((-2.5, 2.7, 3.52), (2.2, 4.3, 3.62), (4.4, 2.8, 3.42))):
        clone_hierarchy(protos["tire_stack"], f"RB_ltire_{ti}", col, pos=loc, rot=(0.6 + ti * 0.4, 0.4, ti * 0.8), parent=root)
    return root


# ---------------------------------------------------------------------------
# Pit-Lane Pavilions + 40k Chainsword Sight-Gag + 99% Glitch Sign (Static)
# ---------------------------------------------------------------------------
def build_pitlane_zone(col, pbr, protos, pal):
    root = _make_empty("STATIC_pitlane", col)
    mat_red = get_mat("MAT_pit_red", (0.86, 0.07, 0.06), roughness=0.28, coat=0.55)
    mat_wht = get_mat("MAT_pit_wht", (0.96, 0.95, 0.93), roughness=0.32, coat=0.40)
    mat_metal = get_mat("MAT_pit_metal", pbr_set=pbr["brushed_steel"], metallic=0.88, normal_strength=0.06)
    mat_wood = get_mat("MAT_pit_wood", pbr_set=pbr["wood_warm"], normal_strength=0.38)
    mat_yel = get_mat("MAT_pit_yel", (0.96, 0.76, 0.08), roughness=0.30)

    for idx, py in enumerate((-1.2, -4.6)):
        px = 8.9
        for s in range(5):
            sy = py - 1.0 + s * 0.50
            ca.add_box(f"PT_roof_{idx}_{s}", (2.4, 0.51, 0.14), (px, sy, 2.38), (0, -0.06, 0), mat_red if (s % 2 == 0) else mat_wht, col, root, bevel=0.02, uv_scale=None)
        for ox in (-1.05, 1.05):
            for oy in (-1.1, 1.1):
                ca.add_cyl(f"PT_post_{idx}_{ox:.1f}_{oy:.1f}", 0.06, 0.06, 2.35, (px + ox, py + oy, 1.175), (0, 0, 0), mat_metal, col, root, 10, uv_scale=None)
        ca.add_box(f"PT_bench_{idx}", (0.85, 1.85, 0.84), (px - 0.65, py, 0.42), (0, 0, 0), mat_wood, col, root, bevel=0.02, uv_scale=1.2)
        for tz in range(3):
            clone_hierarchy(protos["tire_stack"], f"PT_tstack_{idx}_{tz}", col, pos=(px + 0.55, py + 0.95, 0.09 + tz * 0.18), parent=root)
        spawn_toad(protos, pal, f"PT_mech_{idx}", col, pos=(px - 1.35, py + 0.45, 0.0), rot_z=-1.45, cap_color="blue" if idx == 0 else "green", vest_key="orange", waving=(idx == 0), parent=root)

    # Cheeky Warhammer 40k Chainsword resting on front bench!
    cs = _make_empty("PT_40k_chainsword", col, pos=(8.25, -0.95, 0.88), rot=(0.0, 0.0, 0.55), parent=root)
    ca.add_box("CS_body", (0.14, 0.82, 0.09), (0, 0.0, 0.04), (0, 0, 0), mat_red, col, cs, bevel=0.015, uv_scale=None)
    ca.add_box("CS_hilt", (0.06, 0.24, 0.06), (0, -0.50, 0.04), (0, 0, 0), mat_yel, col, cs, bevel=0.01, uv_scale=None)
    for ti in range(6):
        ca.add_box(f"CS_tooth_{ti}", (0.04, 0.06, 0.05), (-0.09, -0.25 + ti * 0.11, 0.04), (0, 0, 0.3), mat_metal, col, cs, bevel=0.004, uv_scale=None)

    # 99% Loaded Glitch Sign beside T-Pose Dummy
    mat_sign = get_mat(
        "MAT_i_glitch99", (1, 1, 1), roughness=0.20,
        image=pbr["glitch_99_sign"], emission_image=True, emission_strength=1.55,
    )
    sg = _make_empty("PT_glitch_sign", col, pos=(5.25, -7.85, 0.0), rot=(0, 0, -0.28), parent=root)
    ca.add_cyl("SG_post", 0.055, 0.055, 1.85, (0, 0, 0.925), (0, 0, 0), mat_metal, col, sg, 10, uv_scale=None)
    ca.add_box("SG_frame", (1.68, 0.12, 0.88), (0, 0, 1.98), (0, 0, 0), mat_metal, col, sg, bevel=0.02, uv_scale=None)
    ca.add_decal_plane("SG_face", 1.56, 0.78, (0, -0.068, 1.98), (0, 0, 0), mat_sign, col, sg)
    return root


# ---------------------------------------------------------------------------
# Spectator Grandstand (Static — leaves clear spot for TARGET_creeper!)
# ---------------------------------------------------------------------------
def build_grandstand_zone(col, pbr, protos, pal):
    root = _make_empty("STATIC_grandstand", col)
    mat_conc = get_mat("MAT_gs_conc", (0.76, 0.75, 0.72), roughness=0.72)
    mat_red = get_mat("MAT_gs_red", (0.86, 0.08, 0.07), roughness=0.34, coat=0.45)
    mat_wht = get_mat("MAT_gs_wht", (0.96, 0.95, 0.92), roughness=0.34, coat=0.45)
    mat_blue = get_mat("MAT_gs_blue", (0.10, 0.36, 0.86), roughness=0.34, coat=0.45)
    mat_metal = get_mat("MAT_gs_metal", pbr_set=pbr["brushed_steel"], metallic=0.82, normal_strength=0.06)

    gx, gy = 5.6, 8.0
    for tier in range(3):
        sz_h = 0.58 * (tier + 1)
        ca.add_box(f"GS_tier_{tier}", (8.6, 1.15, sz_h), (gx, gy + tier * 1.05, sz_h * 0.5), (0, 0, 0), mat_conc, col, root, bevel=0.03, uv_scale=None)
        ca.add_box(f"GS_seat_{tier}", (8.6, 0.32, 0.08), (gx, gy + tier * 1.05 - 0.15, sz_h + 0.04), (0, 0, 0), mat_red if tier % 2 == 0 else mat_blue, col, root, bevel=0.015, uv_scale=None)

    for px in (gx - 4.0, gx, gx + 4.0):
        ca.add_cyl(f"GS_pil_{px:.1f}", 0.10, 0.10, 4.1, (px, gy + 2.75, 2.05), (0, 0, 0), mat_metal, col, root, 10, uv_scale=None)
    for s in range(9):
        sx = gx - 4.0 + s * 1.0
        ca.add_box(f"GS_roof_{s}", (1.02, 2.9, 0.14), (sx, gy + 2.15, 4.08), (-0.16, 0, 0), mat_red if s % 2 == 0 else mat_wht, col, root, bevel=0.02, uv_scale=None)

    palette = [("red", "blue"), ("blue", "gold"), ("green", "red")]
    fan_idx = 0
    for tier in range(3):
        fy = gy + tier * 1.05 - 0.05
        fz = 0.58 * (tier + 1)
        for sx in (gx - 3.4, gx - 2.1, gx - 0.85, gx + 0.45, gx + 1.8, gx + 3.2):
            if tier == 1 and abs(sx - (gx + 0.45)) < 0.3:
                continue
            cap_c, vest_k = palette[(fan_idx + tier) % len(palette)]
            spawn_toad(protos, pal, f"GS_fan_{fan_idx}", col, pos=(sx, fy, fz), cap_color=cap_c, vest_key=vest_k, waving=(fan_idx % 2 == 0), parent=root)
            fan_idx += 1
    return root


# ---------------------------------------------------------------------------
# Village Houses, Trees, Tunnel, Finish Arch & Ambient Kart-Stau (Static)
# ---------------------------------------------------------------------------
def build_village_static(col, pbr, protos, pal):
    root = _make_empty("STATIC_village", col)
    for idx, (hx, hy, rz, cc) in enumerate((
        (-11.4, -0.6, -0.68, "red"),
        (-10.0, 5.6, -0.42, "blue"),
        (-6.2, 8.3, 0.0, "green"),
    )):
        spawn_house(protos, pal, f"VL_house_{idx}", col, pos=(hx, hy, 0.0), rot_z=rz, cap_color=cc, parent=root)

    for idx, (tx, ty, rz, sc) in enumerate((
        (-13.2, -3.5, 0.4, 1.15),
        (-12.8, 3.0, -0.8, 1.05),
        (-7.6, 6.2, 1.2, 0.92),
        (-2.2, 8.6, 0.2, 1.10),
        (11.6, 6.8, -0.5, 1.12),
        (13.2, -1.5, 0.9, 0.96),
        (14.1, -8.0, 2.0, 1.00),
        (-9.8, -7.6, -0.4, 0.95),
    )):
        clone_hierarchy(protos["tree"], f"VL_tree_{idx}", col, pos=(tx, ty, 0.0), rot=(0, 0, rz), scale=(sc, sc, sc), parent=root)

    # Cozy rounded Green-Hill Tunnel arch shifted to far-left back curve (leaves Black Market & Lootbox 100% open!)
    mat_hill = get_mat("MAT_i_tunnel_hill", pbr_set=pbr["cartoon_leaves"], normal_strength=0.22)
    mat_stone = get_mat("MAT_i_tunnel_stone", (0.58, 0.56, 0.53), roughness=0.78)
    tun = _make_empty("VL_tunnel", col, pos=(-12.1, 1.9, 0.0), rot=(0, 0, 1.15), parent=root)
    ca.add_torus("TN_arch", 1.75, 0.52, (0, 0, 0.0), (math.pi * 0.5, 0, 0), mat_stone, col, tun, major_seg=20, minor_seg=10, scale=(1.0, 1.0, 1.12), uv_scale=None)
    ca.add_torus("TN_hill", 2.12, 0.72, (0, 0.0, 0.22), (math.pi * 0.5, 0, 0), mat_hill, col, tun, major_seg=20, minor_seg=10, scale=(1.12, 1.0, 1.22), uv_scale=None)

    clone_hierarchy(protos["pipe"], "VL_pipe_hero", col, pos=(11.5, -5.0, 0.0), parent=root)
    clone_hierarchy(protos["pipe"], "VL_pipe_left", col, pos=(-7.5, 2.0, 0.0), scale=(0.85, 0.85, 0.85), parent=root)

    fa = wp.build_w01_finish_arch(col, pbr, pos=(0.0, -0.8, 0.0), rot_z=0.0)
    ca.parent_keep_local(fa, root)

    for idx, (kx, ky, rz, ck, sp, cc) in enumerate((
        (-1.1, -1.9, 0.08, "red", False, "red"),
        (1.2, -2.0, -0.10, "blue", True, "blue"),
        (0.0, -5.6, 0.04, "green", False, "green"),
        (3.4, -3.5, -0.22, "yellow", True, "red"),
        (-3.6, -2.8, 0.26, "pink", False, "blue"),
        (4.1, -5.6, -0.35, "purple", True, "green"),
        (-4.6, 1.5, 0.55, "red", False, "red"),
        (5.2, 1.4, -0.60, "yellow", False, "blue"),
        (-1.6, 6.2, 1.55, "blue", True, "green"),
        (8.6, 2.5, -1.52, "green", False, "red"),
        (10.0, -2.4, -3.14, "purple", True, "blue"),
    )):
        k = spawn_kart(protos, pal, f"ST_kart_{idx}", col, pos=(kx, ky, 0.0), rot=(0, 0, rz), color_key=ck, with_spoiler=sp, parent=root)
        spawn_toad(protos, pal, f"ST_drv_{idx}", col, pos=(0, 0.14, 0.26), cap_color=cc, vest_key="blue", waving=False, parent=k)

    for bi, (bx, by, rz) in enumerate(((0.0, -7.2, 0.0), (5.8, -2.2, 0.35), (-5.6, -1.2, -0.25))):
        clone_hierarchy(protos["boost"], f"ST_boost_{bi}", col, pos=(bx, by, 0.0), rot=(0, 0, rz), parent=root)
    for pi, (px, py, rz) in enumerate(((2.1, -3.8, 0.4), (-2.6, -4.4, -0.5), (1.0, -7.6, 0.8), (6.4, 0.5, 1.2))):
        clone_hierarchy(protos["banana"], f"ST_ban_{pi}", col, pos=(px, py, 0.0), rot=(0, 0, rz), parent=root)
    return root


# ---------------------------------------------------------------------------
# Animated Ambient Props (NOT merged!)
# ---------------------------------------------------------------------------
def build_animated_props(col_anim, protos):
    roots = []
    for idx, (bx, by, bz, rz) in enumerate(((-3.6, 1.8, 2.55, 0.20), (3.9, 1.7, 2.55, -0.22))):
        roots.append(clone_hierarchy(protos["blocks"], f"ANIM_blocks_{idx}", col_anim, pos=(bx, by, bz), rot=(0, 0, rz)))
    for idx, (cx, cy, cz) in enumerate((
        (0.0, -7.1, 0.46),
        (2.4, -4.6, 0.46),
        (-2.2, -2.4, 0.46),
        (5.8, -2.2, 0.46),
        (-0.8, 3.6, 3.72),
        (2.2, 3.6, 3.72),
        (-5.2, 3.6, 3.72),
    )):
        roots.append(clone_hierarchy(protos["coin"], f"ANIM_w01_coin_{idx}", col_anim, pos=(cx, cy, cz), rot=(0, 0, idx * 0.4)))
    return roots


# ---------------------------------------------------------------------------
# ALL 14 Interactive Search Targets (strictly un-merged TARGET_<id>!)
# ---------------------------------------------------------------------------
def build_all_targets(col_t, pbr, protos, pal):
    targets = []

    t_niemand = sw01.build_herr_niemand_w01(col_t, pbr, ca.WORLD_THEMES["w01_mario"], pos=(-5.6, -4.6, 0.0))
    t_niemand.name = "TARGET_niemand"
    t_niemand.rotation_euler = (0, 0, 0.35)
    targets.append((t_niemand, "niemand", "village"))

    t_thermos = sw01.build_thermos_w01(col_t, pbr, ca.WORLD_THEMES["w01_mario"], pos=(8.25, -4.6, 0.85))
    t_thermos.name = "TARGET_thermos"
    t_thermos.rotation_euler = (0, 0, -1.15)
    targets.append((t_thermos, "thermos", "pitlane"))

    t_loot = sw01.build_lootbox_w01(col_t, pbr, ca.WORLD_THEMES["w01_mario"], pos=(-9.6, -3.55, 0.0))
    t_loot.name = "TARGET_lootbox"
    t_loot.rotation_euler = (0, 0, -0.35)
    targets.append((t_loot, "lootbox", "village"))

    t_navi = sw01.build_navibot_w01(col_t, pbr, ca.WORLD_THEMES["w01_mario"], pos=(1.95, -1.55, 2.30))
    t_navi.name = "TARGET_navibot"
    t_navi.rotation_euler = (0, 0, -0.25)
    targets.append((t_navi, "navibot", "overview"))

    t_crash = _make_empty("TARGET_blue_shell_crash", col_t, pos=(-2.2, -6.2, 0.0))
    mat_boom = get_mat("MAT_i_boom", (1.0, 0.72, 0.12), roughness=0.25, emission=(1.0, 0.58, 0.08), emission_strength=2.2)
    mat_boom_c = get_mat("MAT_i_boom_c", (1.0, 0.96, 0.78), roughness=0.18, emission=(1.0, 0.94, 0.65), emission_strength=2.8)
    for bi in range(8):
        ang = bi * (math.pi / 4.0)
        ca.add_cyl(f"CR_spike_{bi}", 0.24, 0.02, 1.05, (0.55 * math.cos(ang), 0.55 * math.sin(ang), 0.42), (math.pi * 0.5, 0, ang - math.pi * 0.5), mat_boom, col_t, t_crash, 8, uv_scale=None)
    ca.add_uv_sphere("CR_core", 0.52, (0, 0, 0.45), (1.1, 1.1, 0.65), mat_boom_c, col_t, t_crash, segs=14, rings=10, uv_scale=None)
    clone_hierarchy(protos["blue_shell"], "CR_shell", col_t, pos=(0.0, -0.05, 0.85), rot=(0.35, -0.15, 0.42), parent=t_crash)
    spawn_kart(protos, pal, "CR_fly1", col_t, pos=(-0.95, 0.25, 0.52), rot=(-0.38, -0.52, 0.65), scale=(0.78, 0.78, 0.78), color_key="red", with_spoiler=False, parent=t_crash)
    spawn_kart(protos, pal, "CR_fly2", col_t, pos=(0.95, 0.35, 0.48), rot=(0.35, 0.50, -0.55), scale=(0.78, 0.78, 0.78), color_key="blue", with_spoiler=True, parent=t_crash)
    targets.append((t_crash, "blue_shell_crash", "overview"))

    t_mkt = _make_empty("TARGET_schwarzmarkt", col_t, pos=(-8.2, -2.2, 0.0), rot=(0, 0, -0.45))
    mat_wood = get_mat("MAT_mk_wood", pbr_set=pbr["wood_warm"], normal_strength=0.38)
    mat_red = get_mat("MAT_mk_red", (0.86, 0.07, 0.06), roughness=0.30)
    mat_wht = get_mat("MAT_mk_wht", (0.96, 0.95, 0.92), roughness=0.30)
    mat_star = get_mat("MAT_mk_star", pbr_set=pbr["hammered_gold"], metallic=0.86, emission=(1.0, 0.80, 0.14), emission_strength=1.5)
    mat_pot_p = get_mat("MAT_mk_pot_p", (0.76, 0.18, 0.98), roughness=0.14, emission=(0.76, 0.18, 0.98), emission_strength=1.8)
    mat_pot_g = get_mat("MAT_mk_pot_g", (0.18, 0.98, 0.42), roughness=0.14, emission=(0.18, 0.98, 0.42), emission_strength=1.8)
    mat_dark = get_mat("MAT_mk_dark", (0.05, 0.05, 0.07), roughness=0.25)

    ca.add_box("MK_counter", (2.2, 0.92, 0.92), (0, 0, 0.46), (0, 0, 0), mat_wood, col_t, t_mkt, bevel=0.03, uv_scale=1.2)
    for sx in (-1.0, 1.0):
        ca.add_cyl(f"MK_post_{sx:.1f}", 0.06, 0.06, 2.1, (sx, -0.35, 1.05), (0, 0, 0), mat_wood, col_t, t_mkt, 10, uv_scale=None)
    for si in range(6):
        ca.add_box(f"MK_awn_{si}", (0.40, 1.35, 0.12), (-1.0 + si * 0.40, -0.10, 2.12), (-0.25, 0, 0), mat_red if si % 2 == 0 else mat_wht, col_t, t_mkt, bevel=0.02, uv_scale=None)
    dealer = spawn_toad(protos, pal, "MK_dealer", col_t, pos=(0.0, 0.55, 0.0), cap_color="purple", vest_key="dark", waving=False, parent=t_mkt)
    ca.add_box("MK_shades", (0.22, 0.06, 0.06), (0, -0.15, 0.59), (0, 0, 0), mat_dark, col_t, dealer, bevel=0.01, uv_scale=None)
    ca.add_box("MK_crate", (0.62, 0.62, 0.56), (-1.38, -0.15, 0.28), (0, 0, 0.2), mat_wood, col_t, t_mkt, bevel=0.02, uv_scale=1.6)
    ca.add_star_3d("MK_star_item", 0.24, 0.10, 0.07, (-1.38, -0.15, 0.80), (0, 0, 0.25), mat_star, col_t, t_mkt)
    ca.add_uv_sphere("MK_pot1", 0.12, (0.35, -0.10, 1.04), (1, 1, 1.15), mat_pot_p, col_t, t_mkt, segs=12, rings=8, uv_scale=None)
    ca.add_uv_sphere("MK_pot2", 0.11, (0.68, -0.05, 1.03), (1, 1, 1.15), mat_pot_g, col_t, t_mkt, segs=12, rings=8, uv_scale=None)
    targets.append((t_mkt, "schwarzmarkt", "village"))

    t_prz = _make_empty("TARGET_prinzessin", col_t, pos=(2.35, -6.25, 0.0), rot=(0, 0, -0.25))
    mat_pink = get_mat("MAT_pz_pink", (0.98, 0.42, 0.68), roughness=0.35, sheen=0.30)
    mat_blonde = get_mat("MAT_pz_blonde", (0.98, 0.84, 0.24), roughness=0.38)
    mat_skin = get_mat("MAT_pz_skin", pbr_set=pbr["toad_skin"], normal_strength=0.04)
    mat_bin = get_mat("MAT_pz_bin", pbr_set=pbr["brushed_steel"], metallic=0.82, normal_strength=0.14)
    mat_gold = get_mat("MAT_pz_gold", pbr_set=pbr["hammered_gold"], metallic=0.92, coat=0.65, normal_strength=0.12)

    ca.add_cyl("PZ_skirt", 0.42, 0.16, 0.88, (0, 0, 0.44), (0, 0, 0), mat_pink, col_t, t_prz, 18, uv_scale=None)
    ca.add_cyl("PZ_torso", 0.15, 0.18, 0.42, (0, 0, 1.04), (0, 0, 0), mat_pink, col_t, t_prz, 14, uv_scale=None)
    ca.add_uv_sphere("PZ_head", 0.16, (0, -0.01, 1.40), (1, 0.96, 1.04), mat_skin, col_t, t_prz, segs=16, rings=12, uv_scale=None)
    ca.add_uv_sphere("PZ_hair", 0.19, (0, 0.08, 1.46), (1.06, 0.92, 1.00), mat_blonde, col_t, t_prz, segs=16, rings=12, uv_scale=None)
    ca.add_cyl("PZ_hair_tail", 0.18, 0.22, 0.42, (0, 0.18, 1.24), (0.28, 0, 0), mat_blonde, col_t, t_prz, 12, uv_scale=None)
    mat_eye_p = get_mat("MAT_fan_eye", (0.04, 0.04, 0.05), roughness=0.12)
    for sx in (-0.052, 0.052):
        ca.add_uv_sphere(f"PZ_eye_{sx:.2f}", 0.022, (sx, -0.152, 1.41), (0.75, 0.5, 1.35), mat_eye_p, col_t, t_prz, segs=8, rings=6, uv_scale=None)
    ca.add_box("PZ_frown", (0.09, 0.02, 0.018), (0, -0.158, 1.345), (0, 0, 0), mat_eye_p, col_t, t_prz, bevel=0.004, uv_scale=None)
    for sx, sgn in ((0.22, 1.0), (-0.22, -1.0)):
        ca.add_cyl(f"PZ_arm_{sgn:+.0f}", 0.042, 0.036, 0.44, (sx * 1.45, -0.08, 1.30), (0.3, -0.68 * sgn, 0), mat_pink, col_t, t_prz, 10, uv_scale=None)
        ca.add_uv_sphere(f"PZ_hand_{sgn:+.0f}", 0.048, (sx * 2.05, -0.14, 1.48), (1, 1, 1), mat_skin, col_t, t_prz, segs=10, rings=8, uv_scale=None)
    ca.add_cyl("PZ_bin", 0.28, 0.24, 0.72, (0.72, -0.05, 0.36), (0, 0, 0), mat_bin, col_t, t_prz, 16, bevel=0.015, uv_scale=None)
    ca.add_torus("PZ_bin_rim", 0.28, 0.03, (0.72, -0.05, 0.72), (0, 0, 0), mat_bin, col_t, t_prz, major_seg=18, minor_seg=8, uv_scale=None)
    crown = _make_empty("PZ_crown", col_t, pos=(0.74, -0.06, 0.80), rot=(0.25, 0.48, -0.2), parent=t_prz)
    ca.add_cyl("CRN_band", 0.14, 0.12, 0.10, (0, 0, 0), (0, 0, 0), mat_gold, col_t, crown, 14, uv_scale=None)
    for ci in range(5):
        ang = ci * (2.0 * math.pi / 5.0)
        ca.add_cyl(f"CRN_pt_{ci}", 0.045, 0.008, 0.14, (0.12 * math.cos(ang), 0.12 * math.sin(ang), 0.09), (0, 0, 0), mat_gold, col_t, crown, 8, uv_scale=None)
    targets.append((t_prz, "prinzessin", "overview"))

    t_pir = _make_empty("TARGET_piranha", col_t, pos=(-7.5, 2.0, 1.10), rot=(0, 0, 0.55))
    mat_stem = get_mat("MAT_pr_stem", (0.14, 0.72, 0.18), roughness=0.35, coat=0.45)
    mat_phead = get_mat("MAT_pr_head", pbr_set=pbr["mushroom_spots_red"], coat=0.72, normal_strength=0.14)
    mat_lip = get_mat("MAT_pr_lip", (0.98, 0.96, 0.93), roughness=0.25, coat=0.55)
    mat_in = get_mat("MAT_pr_in", (0.42, 0.04, 0.06), roughness=0.65)
    ca.add_tapered_tube("PR_stem", [(0, 0, -0.15), (0.04, -0.04, 0.35), (0.0, -0.10, 0.72)], 0.085, [1.0, 0.92, 0.85], mat_stem, col_t, t_pir, bevel_res=10, samples_per_seg=4, uv_scale=(1.0, 1.0))
    for lx in (-0.26, 0.26):
        ca.add_uv_sphere(f"PR_leaf_{lx:.2f}", 0.16, (lx, 0.0, 0.22), (1.35, 0.65, 0.32), mat_stem, col_t, t_pir, segs=12, rings=8, uv_scale=None)
    head = _make_empty("PR_head_grp", col_t, pos=(0.0, -0.12, 0.88), rot=(-0.28, 0, 0), parent=t_pir)
    ca.add_uv_sphere("PR_bulb", 0.34, (0, 0.06, 0.0), (1.02, 1.05, 0.96), mat_phead, col_t, head, segs=20, rings=14, uv_mode="spherical")
    ca.add_torus("PR_lips", 0.28, 0.075, (0, -0.22, 0.0), (math.pi * 0.5, 0, 0), mat_lip, col_t, head, major_seg=20, minor_seg=10, scale=(1.15, 0.65, 1.0), uv_scale=None)
    ca.add_uv_sphere("PR_mouth", 0.22, (0, -0.20, 0.0), (1.0, 0.45, 0.55), mat_in, col_t, head, segs=12, rings=8, uv_scale=None)
    for tx in (-0.16, -0.05, 0.05, 0.16):
        ca.add_cyl(f"PR_tU_{tx:.2f}", 0.032, 0.004, 0.09, (tx, -0.28, 0.09), (0, math.pi, 0), mat_lip, col_t, head, 8, uv_scale=None)
        ca.add_cyl(f"PR_tL_{tx:.2f}", 0.032, 0.004, 0.09, (tx, -0.28, -0.09), (0, 0, 0), mat_lip, col_t, head, 8, uv_scale=None)
    targets.append((t_pir, "piranha", "village"))

    t_bau = _make_empty("TARGET_baustelle", col_t, pos=(-0.15, -3.9, 0.0), rot=(0, 0, 0.08))
    mat_hat = get_mat("MAT_bau_hat", (0.98, 0.80, 0.04), roughness=0.22, coat=0.72)
    for bi, (bx, by, rz) in enumerate(((-0.48, 0.15, 0.35), (0.45, 0.18, -0.45))):
        wkr = spawn_toad(protos, pal, f"BAU_t_{bi}", col_t, pos=(bx, by, 0.0), rot_z=rz, cap_color="red" if bi == 0 else "green", vest_key="orange", waving=(bi == 0), parent=t_bau)
        ca.add_uv_sphere(f"BAU_hat_{bi}", 0.23, (0, 0, 0.96), (1.06, 1.12, 0.72), mat_hat, col_t, wkr, segs=14, rings=10, uv_scale=None)
    clone_hierarchy(protos["barricade"], "BAU_bar", col_t, pos=(0.0, -0.35, 0.0), parent=t_bau)
    for cx in (-0.82, 0.84):
        clone_hierarchy(protos["cone"], f"BAU_cone_{cx:.2f}", col_t, pos=(cx, -0.28, 0.0), parent=t_bau)
    targets.append((t_bau, "baustelle", "overview"))

    t_tp = sw01.build_tpose_w01(col_t, pbr, ca.WORLD_THEMES["w01_mario"], pos=(6.75, -7.2, 0.0))
    t_tp.name = "TARGET_tpose"
    t_tp.rotation_euler = (0, 0, -0.22)
    targets.append((t_tp, "tpose", "pitlane"))

    t_crp = _make_empty("TARGET_creeper", col_t, pos=(6.05, 8.98, 1.16), rot=(0, 0, 0.0))
    mat_crp_body = get_mat("MAT_crp_body", (1, 1, 1), roughness=0.78, image=pbr["creeper_skin"])
    mat_crp_face = get_mat("MAT_crp_face", (1, 1, 1), roughness=0.78, image=pbr["creeper_face"])
    ca.add_box("CRP_feet", (0.42, 0.38, 0.30), (0, 0, 0.15), (0, 0, 0), mat_crp_body, col_t, t_crp, bevel=0.008, uv_scale=1.6)
    ca.add_box("CRP_torso", (0.34, 0.22, 0.56), (0, 0, 0.58), (0, 0, 0), mat_crp_body, col_t, t_crp, bevel=0.008, uv_scale=1.6)
    ca.add_box("CRP_head", (0.42, 0.42, 0.42), (0, 0, 1.07), (0, 0, 0), mat_crp_body, col_t, t_crp, bevel=0.010, uv_scale=1.6)
    ca.add_decal_plane("CRP_face", 0.40, 0.40, (0, -0.214, 1.07), (0, 0, 0), mat_crp_face, col_t, t_crp)
    targets.append((t_crp, "creeper", "grandstand"))

    t_lad = sw01.build_ladder_w01(col_t, pbr, ca.WORLD_THEMES["w01_mario"], pos=(11.02, -5.0, 0.0))
    t_lad.name = "TARGET_poolleiter"
    t_lad.rotation_euler = (0, 0, -math.pi * 0.5)
    targets.append((t_lad, "poolleiter", "pitlane"))

    t_wrf = _make_empty("TARGET_werfer", col_t, pos=(0.6, 3.55, 3.26), rot=(0, 0, -0.15))
    spawn_kart(protos, pal, "WRF_kart", col_t, pos=(0, 0, 0), color_key="blue", with_spoiler=True, parent=t_wrf)
    spawn_toad(protos, pal, "WRF_toad", col_t, pos=(0, 0.14, 0.30), cap_color="blue", vest_key="gold", waving=True, parent=t_wrf)
    clone_hierarchy(protos["blue_shell"], "WRF_shell", col_t, pos=(0.0, -0.05, 1.38), rot=(0.25, 0, 0.25), scale=(0.72, 0.72, 0.72), parent=t_wrf)
    targets.append((t_wrf, "werfer", "rainbow"))

    t_1st = _make_empty("TARGET_erstplatzierter", col_t, pos=(-12.1, -7.1, 0.0), rot=(0, 0, 0.85))
    spawn_kart(protos, pal, "1ST_kart", col_t, pos=(0, 0, 0.52), rot=(1.15, 0.35, 0.0), color_key="gold", with_spoiler=True, parent=t_1st)
    mat_bush = get_mat("MAT_1st_bush", pbr_set=pbr["cartoon_leaves"], normal_strength=0.25)
    mat_smk = get_mat("MAT_1st_smoke", (0.86, 0.86, 0.88), roughness=0.90)
    for bi, (bx, by, br) in enumerate(((-0.75, 0.35, 0.42), (0.72, 0.28, 0.38), (0.05, 0.82, 0.48), (-0.55, -0.35, 0.34))):
        ca.add_uv_sphere(f"BSH_{bi}", br, (bx, by, br * 0.65), (1.15, 1.05, 0.78), mat_bush, col_t, t_1st, segs=12, rings=8, uv_scale=1.2)
    for si, (sx, sy, sz, sr) in enumerate(((0.0, 0.0, 1.25, 0.22), (0.18, -0.08, 1.62, 0.28), (0.05, 0.12, 2.04, 0.32))):
        ca.add_uv_sphere(f"SMK_{si}", sr, (sx, sy, sz), (1, 1, 0.85), mat_smk, col_t, t_1st, segs=10, rings=8, uv_scale=None)
    targets.append((t_1st, "erstplatzierter", "village"))

    return targets


# ---------------------------------------------------------------------------
# Mobile-First Material Dedup & Static Merge by Material (< 65 Draw Calls!)
# ---------------------------------------------------------------------------
def deduplicate_materials():
    """Collapse .001/.002 duplicate materials back to their base material name."""
    remapped = 0
    for obj in bpy.data.objects:
        if obj.type != "MESH" or not obj.data or not obj.data.materials:
            continue
        for i, mat in enumerate(list(obj.data.materials)):
            if mat is None:
                continue
            base_name = re.sub(r"\.\d+$", "", mat.name)
            if base_name != mat.name:
                base_mat = bpy.data.materials.get(base_name)
                if base_mat is not None:
                    obj.data.materials[i] = base_mat
                    remapped += 1
    for mat in list(bpy.data.materials):
        if mat.users == 0:
            bpy.data.materials.remove(mat)
    return remapped


def merge_collection_by_material(col, merged_col):
    buckets = {}
    all_meshes = [o for o in col.all_objects if o.type == "MESH" and o.data and len(o.data.polygons) > 0]
    for obj in all_meshes:
        mat = obj.data.materials[0] if obj.data.materials else None
        key = mat.name if mat else "__NONE__"
        buckets.setdefault(key, (mat, []))[1].append(obj)

    bpy.context.view_layer.update()
    created = []
    total_tris = 0
    for key, (mat, objs) in buckets.items():
        if not objs:
            continue
        bm_out = bmesh.new()
        uv_out = bm_out.loops.layers.uv.verify()
        for obj in objs:
            me = obj.data
            mw = obj.matrix_world
            bm_src = bmesh.new()
            bm_src.from_mesh(me)
            uv_src = bm_src.loops.layers.uv.active
            vmap = {}
            for v in bm_src.verts:
                vmap[v.index] = bm_out.verts.new(mw @ v.co)
            for f in bm_src.faces:
                try:
                    nf = bm_out.faces.new([vmap[v.index] for v in f.verts])
                    nf.smooth = f.smooth
                    if uv_src is not None:
                        for ls, ld in zip(f.loops, nf.loops):
                            ld[uv_out].uv = ls[uv_src].uv.copy()
                except ValueError:
                    pass
            bm_src.free()
        safe_name = "MERGED_" + "".join(ch if ch.isalnum() or ch == "_" else "_" for ch in key)
        me_out = bpy.data.meshes.new(safe_name)
        bm_out.to_mesh(me_out)
        bm_out.free()
        if mat is not None:
            me_out.materials.append(mat)
        me_out.calc_loop_triangles()
        total_tris += len(me_out.loop_triangles)
        obj_out = bpy.data.objects.new(safe_name, me_out)
        ca.link_to_col(obj_out, merged_col)
        created.append(obj_out)

    for obj in list(col.all_objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    return created, total_tris


# ---------------------------------------------------------------------------
# Cameras (5 Zone Presets + Cover + Avatar Close-ups)
# ---------------------------------------------------------------------------
CAMERA_ZONE_SPECS = [
    ("overview", "Übersicht", "🌐", (0.0, -23.5, 11.8), (0.0, -0.5, 0.8), 32),
    ("pitlane", "Boxengasse", "🔧", (15.5, -13.0, 5.2), (8.2, -3.5, 0.9), 34),
    ("grandstand", "Tribüne", "🏟️", (5.8, 1.2, 6.2), (5.8, 8.8, 1.5), 34),
    ("rainbow", "Brücke", "🌈", (-2.6, -7.8, 6.8), (0.4, 3.5, 3.6), 34),
    ("village", "Dorf", "🍄", (-16.2, -11.5, 6.0), (-8.2, -2.0, 1.0), 34),
]


def setup_island_studio(col):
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
        bg.inputs["Color"].default_value = (0.18, 0.42, 0.78, 1.0)
        bg.inputs["Strength"].default_value = 0.95

    def add_sun(name, loc, rot, energy, color):
        ld = bpy.data.lights.new(name, type="SUN")
        ld.energy = energy
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        lo.rotation_euler = rot
        ca.link_to_col(lo, col)
        return lo

    add_sun("SunKey", (12, -16, 20), (0.78, 0.08, 0.56), 3.6, (1.0, 0.95, 0.86))
    add_sun("SunFill", (-14, -8, 12), (1.05, 0.0, -0.95), 0.95, (0.76, 0.88, 1.0))

    def aim_cam(name, loc, target, lens=34):
        cd = bpy.data.cameras.new(name)
        cd.lens = lens
        co = bpy.data.objects.new(name, cd)
        co.location = loc
        co.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        ca.link_to_col(co, col)
        return co

    cams = {}
    for zid, _lbl, _em, loc, tgt, lens in CAMERA_ZONE_SPECS:
        cams[zid] = aim_cam(f"CAM_{zid}", loc, tgt, lens=lens)
    cams["back"] = aim_cam("CAM_back", (-2.5, 22.5, 11.4), (0.0, 0.0, 1.2), lens=32)
    cams["cover"] = aim_cam("CAM_cover", (8.8, -21.2, 10.6), (-0.8, 0.2, 1.1), lens=32)
    cams["av_niemand"] = aim_cam("CAM_av_niemand", (-5.15, -6.10, 1.56), (-5.60, -4.60, 1.46), lens=48)
    cams["av_navibot"] = aim_cam("CAM_av_navibot", (1.60, -2.95, 2.58), (1.95, -1.55, 2.54), lens=46)
    cams["av_thermos"] = aim_cam("CAM_av_thermos", (7.10, -5.25, 1.24), (8.25, -4.60, 1.18), lens=48)
    cams["av_lootbox"] = aim_cam("CAM_av_lootbox", (-9.05, -5.05, 0.68), (-9.60, -3.55, 0.36), lens=44)
    cams["av_toad"] = aim_cam("CAM_av_toad", (0.20, 1.75, 4.18), (0.60, 3.55, 4.02), lens=46)
    scene.camera = cams["overview"]
    return cams


def _remove_collection_tree(col):
    for obj in list(col.all_objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.collections.remove(col)


def build_w01_island_scene():
    ca.clear_scene()
    pbr = build_island_pbr()
    col_protos = ca.ensure_collection("W01_PROTOS")
    col_static = ca.ensure_collection("W01_STATIC")
    col_anim = ca.ensure_collection("W01_ANIM")
    col_targets = ca.ensure_collection("W01_TARGETS")
    col_studio = ca.ensure_collection("W01_STUDIO")

    protos, pal = build_prototypes(col_protos, pbr)

    build_island_terrain(col_static, pbr, protos)
    build_rainbow_bridge(col_static, pbr, protos, pal)
    build_pitlane_zone(col_static, pbr, protos, pal)
    build_grandstand_zone(col_static, pbr, protos, pal)
    build_village_static(col_static, pbr, protos, pal)
    anim_roots = build_animated_props(col_anim, protos)
    targets = build_all_targets(col_targets, pbr, protos, pal)
    cams = setup_island_studio(col_studio)

    # Remove temporary prototypes & deduplicate .001 materials cleanly before saving/exporting!
    _remove_collection_tree(col_protos)
    deduplicate_materials()
    bpy.context.view_layer.update()

    def to_three(v):
        return [round(float(v[0]), 3), round(float(v[2]), 3), round(float(-v[1]), 3)]

    zone_meta = [
        {"id": zid, "label": lbl, "emoji": em, "pos": to_three(loc), "target": to_three(tgt)}
        for zid, lbl, em, loc, tgt, _lens in CAMERA_ZONE_SPECS
    ]
    target_meta = [
        {"id": tid, "nodeName": root.name, "zoneId": zid, "pos": to_three(root.location)}
        for root, tid, zid in targets
    ]

    return {
        "col_static": col_static,
        "col_anim": col_anim,
        "col_targets": col_targets,
        "cams": cams,
        "anim_roots": anim_roots,
        "targets": targets,
        "zone_meta": zone_meta,
        "target_meta": target_meta,
    }
