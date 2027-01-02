"""Blender 5.3 read-only optimizer, Cycles-HIP interior HDRI + 4x OIDN lightmap baker & glTF/GLB exporter.

Path-free and platform-independent. Opens the source .blend read-only (never calls save_mainfile!).
Outputs into --out-dir:
  - apartment-hub.glb     (WebP textures, no Draco, all CURVEs converted & modifiers applied, clearcoat + roughness maps preserved)
  - hub-lm-arch-main.webp (2048x2048 sRGB, OIDN-denoised irradiance for walls/floors/ceiling)
  - hub-lm-arch-trim.webp (1536x1536 sRGB, OIDN-denoised irradiance for trims/frames/radiator/switches)
  - hub-lm-furn-hero.webp (2048x2048 sRGB, OIDN-denoised irradiance for hero furniture, curtains & bathrobe)
  - hub-lm-furn-props.webp (1536x1536 sRGB, OIDN-denoised irradiance for larger furniture/decor props)
  - hub-env-room-hdr.webp (1024x512 HDR-encoded equirectangular Cycles interior probe, ROOM_HDR_MAX=24.0)
  - hub-env-sunset.webp   (2048x1024 HDR-encoded sunset sky background outside the window, SKY_HDR_MAX=8.0)
"""

import argparse
import hashlib
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time

import bmesh
import bpy
import numpy as np

LM_SCALE = 8.0
ROOM_HDR_MAX = 24.0
SKY_HDR_MAX = 8.0

FOLIAGE_INCLUDE_TOKENS = (
    "potted_plant",
    "pachira",
    "calathea",
    "fern",
    "anthurium",
    "cannabis",
    "leaf",
    "leaves",
    "foliage",
)

FOLIAGE_EXCLUDE_TOKENS = (
    "soil",
    "dirt",
    "bark",
    "trunk",
    "stem",
    "wood",
    "basket",
    "pebble",
    "vase",
)

HERO_TEX_KEYWORDS = (
    "wallpaper_sage_botanical",
    "herringbone_parquet",
    "taube-avatar",
    "tex_wartemarke",
    "tex_kehrwoche",
    "tex_thermos",
    "tex_lootbox",
    "tex_brassnameplate",
    "tex_vinylcover",
    "cannabis_leaf_rgba",
)

DYNAMIC_ROOT_NAMES = (
    "Door_Pivot",
    "Door_Handle_Pivot",
    "Coffee_Mug_Hero_Root",
    "Vitrine_DoorL_Pivot",
    "Vitrine_DoorR_Pivot",
)

DYNAMIC_LEAF_NAMES = {
    "Turntable_Platter",
    "Turntable_Vinyl",
    "Turntable_Label",
    "Turntable_Spindle",
}

SKIP_LM_NAME_TOKENS = (
    "glass",
    "acrylic",
    "steam",
    "bulb",
    "flame",
    "ledstrip",
    "emeraldcore",
    "indicator",
    "globe",
    "mirror",
    "lens",
)

SKIP_LM_PROP_TOKENS = (
    "espresso_",
    "kettle",
    "tea_set",
    "camera_01",
    "mantel_clock",
    "ceramic_vase",
    "wicker_basket",
    "carved_wooden_plate",
    "round_spectacles",
    "binder_notebook",
    "stationery_supplies",
    "brass_candleholder",
    "curtain_rod",
    "curtain_ring",
    "curtain_finial",
    "curtain_bracket",
    "hallmirror_",
    "deskchair_leg",
    "deskchair_wheel",
    "deskchair_caster",
    "deskchair_piston",
    "deskchair_column",
    "banker_stem",
    "banker_arm",
    "banker_cap",
    "banker_pull",
    "arclamp_",
    "pendant_cord",
    "pendant_canopy",
    "pendant_rod",
    "rad_pipe",
    "rad_bracket",
    "briefcase_",
)

ARCH_MAIN_PREFIXES = ("Wall_", "Floor_", "Ceiling_")
FURN_HERO_PREFIXES = (
    "Curtain_Near",
    "Curtain_Far",
    "Shelf_",
    "Vitrine_",
    "Chair_",
    "Ottoman_",
    "Lounge_Rug",
    "Hall_Runner",
    "CoffeeBar_",
    "BarShelf_",
    "Desk_Top",
    "Desk_Drawer",
    "Desk_Leg",
    "Cork_",
    "HallBench_",
    "HallConsole_",
    "Bathrobe_",
)

HUB_CAMERA_ANCHORS = [
    ("Anchor_Cam_Door", (0.00, -4.16, 1.24), (0.00, -2.40, 1.18)),
    ("Anchor_Cam_Hall1", (0.26, -2.02, 1.25), (-0.45, -0.95, 1.10)),
    ("Anchor_Cam_Hall2", (-0.14, -1.36, 1.24), (1.22, -0.88, 1.05)),
    ("Anchor_Cam_BarApproach", (1.05, 0.52, 1.22), (2.32, 1.05, 1.02)),
    ("Anchor_Cam_Hub", (0.00, 0.50, 1.28), (0.00, 4.97, 1.22)),
    ("Anchor_Cam_Shelf", (0.00, 2.42, 1.22), (0.00, 4.97, 1.15)),
    ("Anchor_Cam_Vitrine", (-1.44, 1.92, 1.18), (-1.52, 0.255, 1.14)),
    ("Anchor_Cam_Chair", (-1.28, 2.86, 0.85), (0.20, 1.20, 0.42)),
    ("Anchor_Cam_Desk", (1.18, 3.68, 1.26), (2.55, 3.88, 1.18)),
    ("Anchor_Cam_Bar", (0.92, 1.38, 1.24), (2.50, 1.36, 1.12)),
]

HUB_POINT_ANCHORS = [
    ("Anchor_Hotspot_Shelf", (0.00, 4.78, 1.72)),
    ("Anchor_Hotspot_Vitrine", (-1.52, 0.50, 1.56)),
    ("Anchor_Hotspot_Desk", (2.35, 3.88, 1.46)),
    ("Anchor_Hotspot_Bar", (2.24, 1.36, 1.30)),
    ("Anchor_Hotspot_Door", (0.00, -2.26, 1.32)),
    ("Anchor_Shelf_Tier0", (-0.74, 4.97, 1.502)),
    ("Anchor_Shelf_Tier1", (-0.74, 4.97, 0.882)),
    ("Anchor_Shelf_Tier2", (-0.74, 4.97, 0.262)),
    ("Anchor_Vitrine_Tier0", (-1.52, 0.255, 1.695)),
    ("Anchor_Vitrine_Tier1", (-1.52, 0.255, 1.275)),
    ("Anchor_Vitrine_Tier2", (-1.52, 0.255, 0.855)),
    ("Anchor_Vitrine_Tier3", (-1.52, 0.255, 0.435)),
    ("Anchor_Pinboard_Center", (2.81, 3.92, 1.44)),
    ("Anchor_TrophyBoard_Left", (2.74, 3.58, 1.954)),
]


def _parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="Export optimized Three.js apartment hub GLB + interior HDRI + 4x OIDN lightmaps.")
    parser.add_argument("--blend", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--lm-size", type=int, default=2048)
    parser.add_argument("--lm-samples", type=int, default=96)
    parser.add_argument("--tex-max", type=int, default=512)
    parser.add_argument("--webp-quality", type=int, default=78)
    parser.add_argument("--skip-bake", action="store_true")
    parser.add_argument("--skip-meshopt", action="store_true")
    return parser.parse_args(argv)


def _mesh_tris(obj):
    if obj.type != "MESH" or obj.data is None:
        return 0
    return sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons)


def _collect_subtree_names(root_names):
    out = set()
    for name in root_names:
        robj = bpy.data.objects.get(name)
        if robj is None:
            continue
        stack = [robj]
        while stack:
            node = stack.pop()
            if node.name in out:
                continue
            out.add(node.name)
            stack.extend(list(node.children))
    return out


def _collection_name_of(obj):
    if obj.users_collection:
        return obj.users_collection[0].name
    return ""


def _enable_cycles_hip(scene):
    scene.render.engine = "CYCLES"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
    except Exception:
        scene.cycles.device = "CPU"
        print("[export_hub_glb] Cycles fallback: CPU (addon missing)", flush=True)
        return
    for backend in ("HIP", "OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type == backend]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type == backend
                scene.cycles.device = "GPU"
                print(f"[export_hub_glb] Cycles GPU enabled ({backend}): {[d.name for d in gpus]}", flush=True)
                return
        except Exception as exc:
            print(f"[export_hub_glb] Backend {backend} unavailable: {exc}", flush=True)
    scene.cycles.device = "CPU"
    print("[export_hub_glb] Cycles fallback: CPU", flush=True)


def _reset_scene_to_frame1(scene):
    scene.frame_set(1)
    for name in list(DYNAMIC_ROOT_NAMES) + ["Cam_Tour1_Mobile", "Cam_Tour2_Mobile", "Cam_Tour1_Desktop", "Cam_Tour2_Desktop"]:
        obj = bpy.data.objects.get(name)
        if obj is not None and obj.animation_data is not None:
            obj.animation_data_clear()
        if obj is not None and getattr(obj, "data", None) is not None and getattr(obj.data, "animation_data", None) is not None:
            obj.data.animation_data_clear()

    door_pivot = bpy.data.objects.get("Door_Pivot")
    if door_pivot is not None:
        door_pivot.rotation_euler = (0.0, 0.0, 0.0)
    handle_pivot = bpy.data.objects.get("Door_Handle_Pivot")
    if handle_pivot is not None:
        handle_pivot.rotation_euler = (0.0, 0.0, 0.0)

    mug = bpy.data.objects.get("Coffee_Mug_Hero_Root")
    if mug is not None:
        mug.location = (2.25, 0.62, 0.852)
        mug.rotation_euler = (0.0, 0.0, 0.0)
        for node in [mug] + list(mug.children_recursive):
            if node.animation_data is not None:
                node.animation_data_clear()
            node.hide_render = False
            node.hide_viewport = False

    for obj in bpy.data.objects:
        if obj.type in ("MESH", "CURVE"):
            obj.hide_viewport = False
            if obj.name.startswith("Coffee_Mug_Hero"):
                obj.hide_render = False

    bpy.context.view_layer.update()


def _ensure_box_uv(obj, uv_name="UVMap", uv_scale=1.0):
    mesh = obj.data
    if len(mesh.uv_layers) == 0:
        mesh.uv_layers.new(name=uv_name)
    else:
        return mesh.uv_layers[0]
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_l = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for lp in f.loops:
            co = lp.vert.co
            if ax >= ay and ax >= az:
                u, v = co.y, co.z
            elif ay >= ax and ay >= az:
                u, v = co.x, co.z
            else:
                u, v = co.x, co.y
            lp[uv_l].uv = (u * uv_scale, v * uv_scale)
    bm.to_mesh(mesh)
    bm.free()
    return mesh.uv_layers[0]


def _convert_curves_and_apply_modifiers(scene):
    """Convert all 27 CURVE objects to meshes and bake all modifiers with fresh depsgraph + mesh.validate()."""
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")

    # 1) Convert every visible CURVE into a real MESH preserving parent, transform, collection & material
    curve_objs = [o for o in list(bpy.data.objects) if o.type == "CURVE" and not o.hide_render]
    converted_curves = 0
    for obj in curve_objs:
        name = obj.name
        parent = obj.parent
        mw = obj.matrix_world.copy()
        cols = list(obj.users_collection)
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.convert(target="MESH")
        m_obj = bpy.context.view_layer.objects.active
        m_obj.name = name
        m_obj.parent = parent
        m_obj.matrix_world = mw
        for col in cols:
            if m_obj.name not in col.objects:
                col.objects.link(m_obj)
        if len(m_obj.data.uv_layers) == 0:
            _ensure_box_uv(m_obj, "UVMap", 1.0)
        for p in m_obj.data.polygons:
            p.use_smooth = True
        m_obj.data.validate(verbose=False)
        converted_curves += 1

    bpy.context.view_layer.update()

    # 2) Adjust only extreme plant SUBSURFs before fetching a fresh evaluated depsgraph
    for obj in list(bpy.data.objects):
        if obj.type != "MESH" or not obj.modifiers:
            continue
        base_tris = _mesh_tris(obj)
        col_name = _collection_name_of(obj)
        lower = obj.name.lower()
        is_heavy_plant = (col_name == "Plants" or any(k in lower for k in ("potted_plant_", "pachira_", "calathea_", "fern_"))) and base_tris > 8000
        for mod in list(obj.modifiers):
            if mod.type == "SUBSURF":
                if is_heavy_plant:
                    obj.modifiers.remove(mod)
                else:
                    mod.levels = min(mod.levels, 1)
                    mod.render_levels = min(mod.render_levels, 1)

    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()

    baked_mods = 0
    for obj in list(bpy.data.objects):
        if obj.type != "MESH" or not obj.modifiers:
            continue
        col_name = _collection_name_of(obj)
        lower = obj.name.lower()
        is_plant = col_name == "Plants" or any(k in lower for k in ("leaf", "leaves", "fern", "calathea", "pachira", "anthurium", "potted_plant"))
        eval_obj = obj.evaluated_get(depsgraph)
        new_mesh = bpy.data.meshes.new_from_object(eval_obj, preserve_all_data_layers=True, depsgraph=depsgraph)
        new_mesh.name = obj.data.name + "_Baked"
        if len(new_mesh.materials) == 0 and len(obj.data.materials) > 0:
            for m in obj.data.materials:
                new_mesh.materials.append(m)
        old_mesh = obj.data
        obj.modifiers.clear()
        obj.data = new_mesh
        obj.data.validate(verbose=False)
        for p in obj.data.polygons:
            if not is_plant:
                p.use_smooth = True
        if old_mesh.users == 0:
            bpy.data.meshes.remove(old_mesh)
        baked_mods += 1

    bpy.context.view_layer.update()
    remaining_curves = [o.name for o in bpy.data.objects if o.type == "CURVE" and not o.hide_render]
    remaining_mods = [o.name for o in bpy.data.objects if o.type == "MESH" and o.modifiers]
    print(f"[export_hub_glb] CURVE_CHECK={'OK' if not remaining_curves else 'FAIL'} (converted={converted_curves}, remaining={len(remaining_curves)})", flush=True)
    print(f"[export_hub_glb] MODIFIER_CHECK={'OK' if not remaining_mods else 'FAIL'} (baked={baked_mods}, remaining={len(remaining_mods)})", flush=True)
    if remaining_curves or remaining_mods:
        raise RuntimeError(f"Unconverted curves={remaining_curves} or remaining mods={remaining_mods}")


def _decimate_meshes():
    """Decimate high-poly meshes cleanly while keeping all converted curves/hero props sharp."""
    total_before = sum(_mesh_tris(o) for o in bpy.data.objects if o.type == "MESH" and not o.hide_render)
    print(f"[export_hub_glb] TRIS_BEFORE={total_before}", flush=True)

    decimated_count = 0
    for obj in list(bpy.data.objects):
        if obj.type != "MESH" or obj.hide_render:
            continue
        cur_tris = _mesh_tris(obj)
        if cur_tris < 800:
            continue
        lower = obj.name.lower()
        col_name = _collection_name_of(obj)
        ratio = 1.0

        if "pebbles" in lower or "potted_plant_02_dirt" in lower:
            ratio = max(0.008, min(0.02, 380.0 / cur_tris))
        elif "brass_candleholder" in lower:
            ratio = max(0.03, min(0.08, 850.0 / cur_tris))
        elif "wicker_basket" in lower:
            ratio = max(0.05, min(0.14, 1000.0 / cur_tris))
        elif "ceramic_vase" in lower:
            ratio = min(1.0, 950.0 / cur_tris)
        elif "throw_pillows" in lower:
            ratio = min(1.0, 1200.0 / cur_tris)
        elif "curtain_" in lower:
            ratio = min(1.0, 1200.0 / cur_tris)
        elif any(k in lower for k in ("vintage_electric_kettle", "tea_set", "camera_01", "mantel_clock", "decorative_book_set", "hanging_picture_frame", "standing_picture_frame", "carved_wooden_plate", "round_spectacles", "binder_notebook", "stationery_supplies")):
            ratio = min(1.0, 900.0 / cur_tris)
        elif col_name == "Plants" or any(k in lower for k in ("potted_plant_", "pachira_aquatica_", "calathea_", "anthurium_", "fern_")):
            target = 1800.0 if (("leaves" in lower or "pachira" in lower) and cur_tris > 10000) else 1050.0
            ratio = min(1.0, target / cur_tris)
        elif any(lower.startswith(p) for p in ("chair_", "ottoman_", "bathrobe_")):
            if cur_tris > 1800:
                ratio = min(1.0, 1800.0 / cur_tris)
        elif any(lower.startswith(p) for p in ("wall_", "floor_", "ceiling_", "ext_")):
            ratio = 1.0
        elif cur_tris > 900:
            ratio = min(1.0, 820.0 / cur_tris)

        if ratio >= 0.96:
            continue

        if obj.data.users > 1:
            obj.data = obj.data.copy()
        mod = obj.modifiers.new("HubDecimate", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = float(ratio)
        mod.use_collapse_triangulate = True

        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        try:
            bpy.ops.object.modifier_apply(modifier=mod.name)
            obj.data.validate(verbose=False)
            decimated_count += 1
        except Exception as exc:
            print(f"[export_hub_glb] WARN: decimate failed on {obj.name}: {exc}", flush=True)
            if mod.name in obj.modifiers:
                obj.modifiers.remove(mod)

    bpy.ops.object.select_all(action="DESELECT")
    total_after = sum(_mesh_tris(o) for o in bpy.data.objects if o.type == "MESH" and not o.hide_render)
    print(f"[export_hub_glb] Decimated={decimated_count}, TRIS_AFTER={total_after}", flush=True)
    return total_after


def _make_single_user_for_objects(objs):
    seen = set()
    cloned = 0
    for obj in objs:
        if obj.data.name in seen or obj.data.users > 1:
            obj.data = obj.data.copy()
            cloned += 1
        seen.add(obj.data.name)
    return cloned


def _is_detail_prop_object(obj, dynamic_names):
    if obj.type != "MESH" or obj.hide_render:
        return False
    if obj.name in dynamic_names or obj.name in DYNAMIC_LEAF_NAMES:
        return False
    if obj.name.startswith(("Ext_", "Win_Glass_", "Vitrine_Glass_")) or obj.name == "HallMirror_Glass":
        return False
    if _collection_name_of(obj) == "Plants":
        return False
    lower = obj.name.lower()
    if any(tok in lower for tok in ("candleflame", "flame", "steam")):
        return False
    return any(tok in lower for tok in SKIP_LM_PROP_TOKENS)


def _is_skip_lm_object(obj, dynamic_names):
    if obj.type != "MESH" or obj.hide_render:
        return True
    if obj.name in dynamic_names or obj.name in DYNAMIC_LEAF_NAMES:
        return True
    if obj.name.startswith("Ext_"):
        return True
    lower = obj.name.lower()
    if any(tok in lower for tok in SKIP_LM_NAME_TOKENS):
        return True
    if any(tok in lower for tok in SKIP_LM_PROP_TOKENS):
        return True
    if len(obj.data.polygons) == 0:
        return True
    return False


def _classify_lm_group(obj):
    cname = _collection_name_of(obj)
    if obj.name.startswith(("Curtain_Near", "Curtain_Far")):
        return "furn_hero"
    if cname == "Architecture":
        if obj.name.startswith(ARCH_MAIN_PREFIXES):
            return "arch_main"
        return "arch_trim"
    if cname in ("Furniture", "Props"):
        if obj.name.startswith(FURN_HERO_PREFIXES):
            return "furn_hero"
        return "furn_props"
    return None


def _linear_to_srgb(arr):
    c = np.clip(arr, 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1.0 / 2.4) - 0.055)


def _srgb_to_linear(arr):
    c = np.clip(arr, 0.0, 1.0)
    return np.where(c <= 0.04045, c / 12.92, np.power((c + 0.055) / 1.055, 2.4))


def _encode_png_to_webp(tmp_png, out_path, quality=88):
    node = shutil.which("node")
    if node:
        repo_root = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", ".."))
        js = (
            "import('sharp').then(async ({default:s}) => {"
            f"await s({tmp_png!r}).webp({{quality:{int(quality)},effort:5,smartSubsample:true}}).toFile({out_path!r});"
            "})"
        )
        res = subprocess.run([node, "-e", js], cwd=repo_root, capture_output=True, text=True)
        if res.returncode == 0 and os.path.isfile(out_path) and os.path.getsize(out_path) > 0:
            os.remove(tmp_png)
            return os.path.getsize(out_path)
        print(f"[export_hub_glb] WARN: sharp fallback ({res.stderr.strip()[:200]})", flush=True)

    tmp_img = bpy.data.images.load(tmp_png, check_existing=False)
    tmp_img.filepath_raw = out_path
    tmp_img.file_format = "WEBP"
    tmp_img.save()
    bpy.data.images.remove(tmp_img)
    if os.path.isfile(tmp_png):
        os.remove(tmp_png)
    return os.path.getsize(out_path)


def _save_srgb_array_webp(rgba_srgb, out_path, quality=86):
    h, w, _ = rgba_srgb.shape
    tmp_name = "_HubTmpSrgbOut"
    old = bpy.data.images.get(tmp_name)
    if old is not None:
        bpy.data.images.remove(old)
    img = bpy.data.images.new(name=tmp_name, width=w, height=h, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "Non-Color"
    buf = np.ones((h, w, 4), dtype=np.float32)
    buf[:, :, :3] = np.clip(rgba_srgb[:, :, :3], 0.0, 1.0)
    img.pixels.foreach_set(buf.ravel())
    img.update()
    tmp_png = out_path + ".tmp.png"
    img.filepath_raw = tmp_png
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    return _encode_png_to_webp(tmp_png, out_path, quality=quality)


def _denoise_float_image_via_compositor(lin_rgba):
    """Run Blender 5.3 OpenImageDenoise (HDR=True, Accurate) via isolated blank-scene CompositorNodeTree."""
    h, w, _ = lin_rgba.shape
    t0 = time.time()
    tmp_in_name = "_HubTmpDenoiseIn"
    old = bpy.data.images.get(tmp_in_name)
    if old is not None:
        bpy.data.images.remove(old)
    img_in = bpy.data.images.new(name=tmp_in_name, width=w, height=h, alpha=False, float_buffer=True)
    img_in.colorspace_settings.name = "Non-Color"
    clean_in = np.ones((h, w, 4), dtype=np.float32)
    clean_in[:, :, :3] = np.nan_to_num(lin_rgba[:, :, :3], nan=0.0, posinf=LM_SCALE * 4.0, neginf=0.0)
    img_in.pixels.foreach_set(clean_in.ravel())
    img_in.update()

    tmp_sc = bpy.data.scenes.new("_HubTmpDenoiseScene")
    tmp_sc.render.engine = "BLENDER_WORKBENCH"
    tmp_sc.render.resolution_x = w
    tmp_sc.render.resolution_y = h
    tmp_sc.render.resolution_percentage = 100
    tmp_sc.render.use_compositing = True
    tmp_sc.render.use_sequencer = False
    tmp_sc.render.image_settings.file_format = "OPEN_EXR"
    tmp_sc.render.image_settings.color_depth = "32"
    tmp_sc.render.image_settings.color_mode = "RGBA"
    tmp_sc.view_settings.view_transform = "Raw"

    ng = bpy.data.node_groups.new("_HubTmpDenoiseComp", "CompositorNodeTree")
    tmp_sc.compositing_node_group = ng
    ng.interface.new_socket(name="Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    n_in = ng.nodes.new("CompositorNodeImage")
    n_in.image = img_in
    n_dn = ng.nodes.new("CompositorNodeDenoise")
    if "HDR" in n_dn.inputs:
        n_dn.inputs["HDR"].default_value = True
    if "Prefilter" in n_dn.inputs:
        try:
            n_dn.inputs["Prefilter"].default_value = "Accurate"
        except Exception:
            pass
    n_out = ng.nodes.new("NodeGroupOutput")
    ng.links.new(n_in.outputs["Image"], n_dn.inputs["Image"])
    ng.links.new(n_dn.outputs["Image"], n_out.inputs["Image"])

    fd, out_exr = tempfile.mkstemp(prefix="hub_dn_", suffix=".exr")
    os.close(fd)
    res_img = None
    try:
        tmp_sc.render.filepath = out_exr
        bpy.ops.render.render(write_still=True, scene=tmp_sc.name)
        res_img = bpy.data.images.load(out_exr, check_existing=False)
        out_px = np.empty(w * h * 4, dtype=np.float32)
        res_img.pixels.foreach_get(out_px)
        out_px = out_px.reshape((h, w, 4))
        std_b = float(np.std(clean_in[:, :, 0]))
        std_a = float(np.std(out_px[:, :, 0]))
        print(f"[export_hub_glb] OIDN denoised {w}x{h} in {time.time() - t0:.1f}s (std {std_b:.3f} -> {std_a:.3f})", flush=True)
        return out_px
    finally:
        if res_img is not None:
            bpy.data.images.remove(res_img)
        bpy.data.scenes.remove(tmp_sc)
        bpy.data.node_groups.remove(ng)
        bpy.data.images.remove(img_in)
        if os.path.isfile(out_exr):
            os.remove(out_exr)


def _render_room_interior_hdri(scene, out_path, width=1024, height=512, samples=64):
    """Render true 360° Cycles-HIP interior HDRI probe for realistic floor/metal/mirror reflections in Three.js."""
    t0 = time.time()
    door_pivot = bpy.data.objects.get("Door_Pivot")
    prev_door_rot = door_pivot.rotation_euler.copy() if door_pivot is not None else None
    if door_pivot is not None:
        # Keep door closed so hallway/mirror reflections match the closed front door in Three.js
        door_pivot.rotation_euler = (0.0, 0.0, 0.0)
        bpy.context.view_layer.update()

    cam_data = bpy.data.cameras.new("_TmpRoomProbeCam_Data")
    cam_data.type = "PANO"
    cam_data.panorama_type = "EQUIRECTANGULAR"
    cam_data.clip_start = 0.05
    cam_data.clip_end = 60.0
    cam_obj = bpy.data.objects.new("_TmpRoomProbeCam", cam_data)
    cam_obj.location = (0.15, 2.20, 1.00)
    # Look toward +X in Blender -> u=0.50 (+X desk/bar), u=0.25 (+Y bookshelf), u=0.75 (-Y hall), u=0/1 (-X window)
    cam_obj.rotation_euler = (math.pi * 0.5, 0.0, -math.pi * 0.5)
    scene.collection.objects.link(cam_obj)

    # Keep physical bulbs/sky visible; hide abstract point/area light discs so ceiling/vitrine don't get UFO speculars
    saved_light_vis = []

    prev_cam = scene.camera
    prev_rx = scene.render.resolution_x
    prev_ry = scene.render.resolution_y
    prev_pct = scene.render.resolution_percentage
    prev_fmt = scene.render.image_settings.file_format
    prev_depth = scene.render.image_settings.color_depth
    prev_mode = scene.render.image_settings.color_mode
    prev_vt = scene.view_settings.view_transform
    prev_look = scene.view_settings.look
    prev_samples = scene.cycles.samples

    fd, out_exr = tempfile.mkstemp(prefix="hub_room_probe_", suffix=".exr")
    os.close(fd)
    probe_img = None
    try:
        scene.camera = cam_obj
        scene.render.resolution_x = width
        scene.render.resolution_y = height
        scene.render.resolution_percentage = 100
        scene.render.image_settings.file_format = "OPEN_EXR"
        scene.render.image_settings.color_depth = "32"
        scene.render.image_settings.color_mode = "RGBA"
        scene.view_settings.view_transform = "Raw"
        scene.view_settings.look = "None"
        scene.cycles.samples = int(samples)
        scene.cycles.use_denoising = True
        try:
            scene.cycles.denoiser = "OPENIMAGEDENOISE"
            scene.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
            scene.cycles.denoising_prefilter = "ACCURATE"
        except Exception:
            pass
        scene.render.filepath = out_exr
        bpy.ops.render.render(write_still=True)

        probe_img = bpy.data.images.load(out_exr, check_existing=False)
        px = np.empty(width * height * 4, dtype=np.float32)
        probe_img.pixels.foreach_get(px)
        px = px.reshape((height, width, 4))
        rgb_lin = np.nan_to_num(px[:, :, :3], nan=0.0, posinf=ROOM_HDR_MAX, neginf=0.0)
        p50 = float(np.percentile(rgb_lin, 50))
        p99 = float(np.percentile(rgb_lin, 99))
        print(f"[export_hub_glb] Interior HDRI rendered in {time.time() - t0:.1f}s (p50={p50:.3f} p99={p99:.3f} max={float(rgb_lin.max()):.2f})", flush=True)

        # HDR-encoded WebP: encoded = (linear / ROOM_HDR_MAX) ^ (1 / 2.4)
        enc = np.power(np.clip(rgb_lin / ROOM_HDR_MAX, 0.0, 1.0), 1.0 / 2.4)
        rgba = np.ones((height, width, 4), dtype=np.float32)
        rgba[:, :, :3] = enc
        fsize = _save_srgb_array_webp(rgba, out_path, quality=92)
        print(f"[export_hub_glb] Saved {os.path.basename(out_path)} ({fsize / 1024:.1f} KB)", flush=True)
        return fsize
    finally:
        if probe_img is not None:
            bpy.data.images.remove(probe_img)
        scene.camera = prev_cam
        scene.render.resolution_x = prev_rx
        scene.render.resolution_y = prev_ry
        scene.render.resolution_percentage = prev_pct
        scene.render.image_settings.file_format = prev_fmt
        scene.render.image_settings.color_depth = prev_depth
        scene.render.image_settings.color_mode = prev_mode
        scene.view_settings.view_transform = prev_vt
        try:
            scene.view_settings.look = prev_look
        except Exception:
            pass
        scene.cycles.samples = prev_samples
        bpy.data.objects.remove(cam_obj, do_unlink=True)
        bpy.data.cameras.remove(cam_data)
        for lo, prev_vc in saved_light_vis:
            lo.visible_camera = prev_vc
        if door_pivot is not None and prev_door_rot is not None:
            door_pivot.rotation_euler = prev_door_rot
            bpy.context.view_layer.update()
        if os.path.isfile(out_exr):
            os.remove(out_exr)


def _export_sunset_env(scene, out_path, width=1024, height=512):
    """Export linear HDR-encoded sunset sky equirectangular map strictly for scene.background outside the window."""
    env_img = None
    if scene.world and scene.world.node_tree:
        for n in scene.world.node_tree.nodes:
            if n.type == "TEX_ENVIRONMENT" and n.image is not None:
                env_img = n.image
                break
    if env_img is None:
        yy = np.linspace(0.0, 1.0, height, dtype=np.float32)[:, None]
        top = np.array([0.22, 0.28, 0.62], dtype=np.float32)
        hor = np.array([2.80, 1.15, 0.36], dtype=np.float32)
        bot = np.array([0.12, 0.08, 0.06], dtype=np.float32)
        rgb_lin = np.where(yy[:, :, None] > 0.48, hor + (top - hor) * np.clip((yy[:, :, None] - 0.48) / 0.52, 0.0, 1.0), bot + (hor - bot) * np.clip(yy[:, :, None] / 0.48, 0.0, 1.0))
        rgb_lin = np.repeat(rgb_lin, width, axis=1)
        enc = np.power(np.clip(np.maximum(rgb_lin, 0.0) / SKY_HDR_MAX, 0.0, 1.0), 1.0 / 2.4)
        rgba = np.ones((height, width, 4), dtype=np.float32)
        rgba[:, :, :3] = enc
    else:
        sw, sh = env_img.size[0], env_img.size[1]
        tmp_copy = env_img.copy()
        tmp_copy.scale(width, height)
        px = np.empty(width * height * 4, dtype=np.float32)
        tmp_copy.pixels.foreach_get(px)
        bpy.data.images.remove(tmp_copy)
        px = px.reshape((height, width, 4))
        rgb_lin = np.nan_to_num(px[:, :, :3], nan=0.0, posinf=SKY_HDR_MAX, neginf=0.0)
        enc = np.power(np.clip(np.maximum(rgb_lin, 0.0) / SKY_HDR_MAX, 0.0, 1.0), 1.0 / 2.4)
        rgba = np.ones((height, width, 4), dtype=np.float32)
        rgba[:, :, :3] = enc
        print(f"[export_hub_glb] Sunset HDR sky from '{env_img.name}' ({sw}x{sh} -> {width}x{height}, p50={float(np.percentile(rgb_lin, 50)):.3f} p99={float(np.percentile(rgb_lin, 99)):.3f} max={float(rgb_lin.max()):.2f})", flush=True)

    return _save_srgb_array_webp(rgba, out_path, quality=90)


def _dilate_invalid_pixels(rgb, valid_mask, passes=48):
    """Vectorized multi-pass edge-extend inpainting so OIDN and mipmaps never bleed black gutters."""
    out = np.array(rgb, dtype=np.float32, copy=True)
    valid = np.array(valid_mask, dtype=bool, copy=True)
    if not np.any(valid) or np.all(valid):
        return out
    out[~valid] = 0.0
    # 4 cardinal neighbors + 4 diagonals (diagonals weighted 0.707)
    offsets = (
        (-1, 0, 1.0), (1, 0, 1.0), (0, -1, 1.0), (0, 1, 1.0),
        (-1, -1, 0.7071), (-1, 1, 0.7071), (1, -1, 0.7071), (1, 1, 0.7071),
    )
    h, w, _ = out.shape
    for _ in range(int(passes)):
        inv = ~valid
        if not np.any(inv):
            break
        acc = np.zeros((h, w, 3), dtype=np.float32)
        wsum = np.zeros((h, w), dtype=np.float32)
        for dy, dx, wt in offsets:
            s_y0 = max(0, -dy)
            s_y1 = h - max(0, dy)
            s_x0 = max(0, -dx)
            s_x1 = w - max(0, dx)
            d_y0 = max(0, dy)
            d_y1 = h - max(0, -dy)
            d_x0 = max(0, dx)
            d_x1 = w - max(0, -dx)
            nv = valid[s_y0:s_y1, s_x0:s_x1]
            if not np.any(nv):
                continue
            w_slice = wsum[d_y0:d_y1, d_x0:d_x1]
            w_slice += nv * wt
            a_slice = acc[d_y0:d_y1, d_x0:d_x1]
            a_slice += out[s_y0:s_y1, s_x0:s_x1] * (nv[:, :, None] * wt)
        fill = inv & (wsum > 0.0)
        if not np.any(fill):
            break
        out[fill] = acc[fill] / wsum[fill, None]
        valid[fill] = True
    return out


def _inpaint_gutters_and_denoise(raw_rgba, valid_mask, pre_passes=48, post_passes=24, clamp_max=None):
    """Fill UV gutters from island borders, run OIDN HDR on a hole-free image, then re-extend gutters."""
    rgb = np.nan_to_num(raw_rgba[:, :, :3], nan=0.0, posinf=(clamp_max if clamp_max is not None else LM_SCALE * 4.0), neginf=0.0)
    filled = _dilate_invalid_pixels(rgb, valid_mask, passes=pre_passes)
    dn_in = np.ones((raw_rgba.shape[0], raw_rgba.shape[1], 4), dtype=np.float32)
    dn_in[:, :, :3] = filled
    dn_out = _denoise_float_image_via_compositor(dn_in)
    dn_rgb = np.nan_to_num(dn_out[:, :, :3], nan=0.0, posinf=(clamp_max if clamp_max is not None else LM_SCALE * 4.0), neginf=0.0)
    if clamp_max is not None:
        dn_rgb = np.clip(dn_rgb, 0.0, clamp_max)
    return _dilate_invalid_pixels(dn_rgb, valid_mask, passes=post_passes)


def _strip_invisible_exterior_arch_faces(arch_objs):
    """Remove exterior shell faces never visible from inside apartment/stairwell (in-memory only!)."""
    rules = [
        (lambda n: n == "Ceiling_Main", lambda no, c: no.z > 0.7 and c.z > 2.86),
        (lambda n: n in ("Floor_LivingHall", "Floor_Stairwell"), lambda no, c: no.z < -0.7 and c.z < -0.01),
        (lambda n: n == "Wall_Living_Back", lambda no, c: no.y > 0.7 and c.y > 5.25),
        (lambda n: n == "Wall_Living_Right", lambda no, c: no.x > 0.7 and c.x > 2.90),
        (lambda n: n.startswith("Wall_Living_Left_"), lambda no, c: no.x < -0.7 and c.x < -2.90),
        (lambda n: n == "Wall_Hall_Left", lambda no, c: no.x < -0.7 and c.x < -1.53),
        (lambda n: n == "Wall_Hall_Right", lambda no, c: no.x > 0.7 and c.x > 1.53),
        (lambda n: n.startswith("Wall_Stair_L_"), lambda no, c: no.x < -0.7 and c.x < -1.67),
        (lambda n: n.startswith("Wall_Stair_R_"), lambda no, c: no.x > 0.7 and c.x > 1.67),
        (lambda n: n.startswith("Wall_Stair_Back_"), lambda no, c: no.y < -0.7 and c.y < -4.55),
    ]
    stripped = 0
    for obj in arch_objs:
        if obj.type != "MESH" or obj.data is None:
            continue
        pred = next((fn for match, fn in rules if match(obj.name)), None)
        if pred is None:
            continue
        mw = obj.matrix_world
        rot_m = mw.to_3x3().inverted().transposed()
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bm.normal_update()
        to_del = []
        for f in bm.faces:
            wn = (rot_m @ f.normal).normalized()
            wc = mw @ f.calc_center_median()
            if pred(wn, wc):
                to_del.append(f)
        if to_del and len(to_del) < len(bm.faces):
            bmesh.ops.delete(bm, geom=to_del, context="FACES")
            bm.to_mesh(obj.data)
            obj.data.validate(verbose=False)
            obj.data.update()
            stripped += len(to_del)
        bm.free()
    print(f"[export_hub_glb] Stripped {stripped} invisible exterior faces from arch_main", flush=True)
    return stripped


def _bake_island_coverage_mask(scene, joined_obj, img_size):
    """Bake exact 1-sample binary UV island mask (margin=0) on the joined bake mesh."""
    mask_name = f"_TMP_MASK_{img_size}"
    old_m = bpy.data.images.get(mask_name)
    if old_m is not None:
        bpy.data.images.remove(old_m)
    mask_img = bpy.data.images.new(name=mask_name, width=img_size, height=img_size, alpha=False, float_buffer=False)
    mask_img.colorspace_settings.name = "Non-Color"
    mask_img.pixels.foreach_set(np.zeros((img_size * img_size * 4,), dtype=np.float32))

    mask_mat = bpy.data.materials.new("_TMP_MASK_MAT")
    mask_mat.use_nodes = True
    mnt = mask_mat.node_tree
    mnt.nodes.clear()
    n_out = mnt.nodes.new("ShaderNodeOutputMaterial")
    n_em = mnt.nodes.new("ShaderNodeEmission")
    n_em.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    n_em.inputs["Strength"].default_value = 1.0
    mnt.links.new(n_em.outputs["Emission"], n_out.inputs["Surface"])
    bn = mnt.nodes.new("ShaderNodeTexImage")
    bn.image = mask_img
    bn.select = True
    mnt.nodes.active = bn

    saved_mats = [s.material for s in joined_obj.material_slots]
    prev_samples = scene.cycles.samples
    prev_adapt = scene.cycles.use_adaptive_sampling
    try:
        joined_obj.data.materials.clear()
        joined_obj.data.materials.append(mask_mat)
        scene.cycles.samples = 1
        scene.cycles.use_adaptive_sampling = False
        scene.render.bake.use_clear = True
        scene.render.bake.margin = 0
        bpy.ops.object.select_all(action="DESELECT")
        joined_obj.select_set(True)
        bpy.context.view_layer.objects.active = joined_obj
        bpy.ops.object.bake(type="EMIT", use_clear=True, margin=0)
        mpx = np.empty(img_size * img_size * 4, dtype=np.float32)
        mask_img.pixels.foreach_get(mpx)
        return mpx.reshape((img_size, img_size, 4))[:, :, 0] > 0.5
    finally:
        scene.cycles.samples = prev_samples
        scene.cycles.use_adaptive_sampling = prev_adapt
        joined_obj.data.materials.clear()
        for m in saved_mats:
            joined_obj.data.materials.append(m)
        bpy.data.materials.remove(mask_mat)
        bpy.data.images.remove(mask_img)


def _bake_lightmap_group(scene, group_name, objs, lm_size, lm_samples, out_path):
    """Unwrap group onto UVMap_LM (index 1), bake joined single-mesh Cycles irradiance, mask-inpaint gutters, and denoise via OIDN."""
    if not objs:
        print(f"[export_hub_glb] WARN: lightmap group '{group_name}' has 0 objects", flush=True)
        return 0
    t0 = time.time()
    cloned = _make_single_user_for_objects(objs)
    if group_name == "arch_main":
        _strip_invisible_exterior_arch_faces(objs)
    print(f"[export_hub_glb] Baking '{group_name}': {len(objs)} objs (cloned {cloned}), {lm_size}px @ {lm_samples}s", flush=True)

    for obj in objs:
        _ensure_box_uv(obj, "UVMap", 1.0)
        uv_layers = obj.data.uv_layers
        uv_layers[0].active_render = True
        lm_uv = uv_layers.get("UVMap_LM")
        if lm_uv is None:
            lm_uv = uv_layers.new(name="UVMap_LM")
        uv_layers.active = lm_uv
        obj["lightmapGroup"] = group_name

    t_uv = time.time()
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(82.0), island_margin=0.004, area_weight=0.75, correct_aspect=True, scale_to_bounds=False)
    try:
        bpy.ops.uv.pack_islands(margin=0.004, rotate=True)
    except TypeError:
        bpy.ops.uv.pack_islands(margin=0.004)
    bpy.ops.object.mode_set(mode="OBJECT")
    print(f"[export_hub_glb] UV unwrap+pack '{group_name}' done in {time.time() - t_uv:.1f}s", flush=True)

    # Single joined temporary world-space mesh -> 1x BVH pass
    temp_copies = []
    saved_hide = []
    for obj in objs:
        saved_hide.append((obj, obj.hide_render))
        dup_mesh = obj.data.copy()
        if len(dup_mesh.uv_layers) >= 1:
            dup_mesh.uv_layers[0].name = "UV0"
        lm_l = dup_mesh.uv_layers.get("UVMap_LM")
        if lm_l is not None:
            lm_l.name = "UVMap_LM"
        dup = bpy.data.objects.new(f"_TMP_BAKE_COPY_{obj.name}", dup_mesh)
        dup.matrix_world = obj.matrix_world.copy()
        scene.collection.objects.link(dup)
        temp_copies.append(dup)
        obj.hide_render = True

    bpy.ops.object.select_all(action="DESELECT")
    for dup in temp_copies:
        dup.select_set(True)
    bpy.context.view_layer.objects.active = temp_copies[0]
    if len(temp_copies) > 1:
        bpy.ops.object.join()
    joined_obj = bpy.context.view_layer.objects.active
    joined_obj.name = f"_TMP_BAKE_JOINED_{group_name}"
    joined_obj.data.validate(verbose=False)
    uv_names = [u.name for u in joined_obj.data.uv_layers]
    if "UV0" in joined_obj.data.uv_layers:
        joined_obj.data.uv_layers["UV0"].active_render = True
    if "UVMap_LM" in joined_obj.data.uv_layers:
        joined_obj.data.uv_layers["UVMap_LM"].active = True
        lm_data = joined_obj.data.uv_layers["UVMap_LM"].data
        if len(lm_data) > 0:
            us = [d.uv[0] for d in lm_data]
            vs = [d.uv[1] for d in lm_data]
            print(f"[export_hub_glb] Joined '{group_name}' uvs={uv_names} lm_range=([{min(us):.3f},{max(us):.3f}],[{min(vs):.3f},{max(vs):.3f}]) polys={len(joined_obj.data.polygons)}", flush=True)

    bake_img_name = f"LM_{group_name}_Bake"
    old_img = bpy.data.images.get(bake_img_name)
    if old_img is not None:
        bpy.data.images.remove(old_img)
    bake_img = bpy.data.images.new(name=bake_img_name, width=lm_size, height=lm_size, alpha=True, float_buffer=True)
    bake_img.colorspace_settings.name = "Non-Color"
    bake_img.pixels.foreach_set(np.zeros((lm_size * lm_size * 4,), dtype=np.float32))

    mats = {slot.material for slot in joined_obj.material_slots if slot.material is not None and slot.material.node_tree is not None}
    temp_nodes = []
    for mat in mats:
        nt = mat.node_tree
        for n in nt.nodes:
            n.select = False
        bnode = nt.nodes.new("ShaderNodeTexImage")
        bnode.name = f"_TMP_BAKE_{group_name}"
        bnode.image = bake_img
        bnode.select = True
        nt.nodes.active = bnode
        temp_nodes.append((nt, bnode))

    cy = scene.cycles
    cy.samples = int(lm_samples)
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.015
    cy.use_denoising = False  # Compositor OIDN runs cleanly once after gutter inpainting
    cy.max_bounces = 6
    cy.diffuse_bounces = 4
    cy.glossy_bounces = 3
    cy.sample_clamp_indirect = 8.0

    # Ensure bake runs cleanly in Cycles even after PANO HDRI render
    scene.render.engine = "CYCLES"
    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = False
    scene.render.bake.use_clear = True
    scene.render.bake.margin = 0

    joined_obj.hide_render = False
    joined_obj.hide_viewport = False
    for mat in mats:
        bnode = mat.node_tree.nodes.get(f"_TMP_BAKE_{group_name}")
        if bnode is not None:
            mat.node_tree.nodes.active = bnode
            bnode.select = True

    t_bake = time.time()
    bpy.ops.object.select_all(action="DESELECT")
    joined_obj.select_set(True)
    bpy.context.view_layer.objects.active = joined_obj
    valid_mask = None
    try:
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True, margin=0)
        valid_mask = _bake_island_coverage_mask(scene, joined_obj, lm_size)
    finally:
        for obj, prev_h in saved_hide:
            obj.hide_render = prev_h
        joined_mesh = joined_obj.data
        bpy.data.objects.remove(joined_obj, do_unlink=True)
        if joined_mesh and joined_mesh.users == 0:
            bpy.data.meshes.remove(joined_mesh)
    print(f"[export_hub_glb] Cycles bake '{group_name}' finished in {time.time() - t_bake:.1f}s", flush=True)

    px = np.empty(lm_size * lm_size * 4, dtype=np.float32)
    bake_img.pixels.foreach_get(px)
    px = px.reshape((lm_size, lm_size, 4))

    lum = px[:, :, 0] * 0.2126 + px[:, :, 1] * 0.7152 + px[:, :, 2] * 0.0722
    if valid_mask is None:
        valid_mask = lum > 1e-4
    cov = float(np.count_nonzero(valid_mask)) / max(1, valid_mask.size) * 100.0
    valid_lum = lum[valid_mask]
    p50 = float(np.percentile(valid_lum, 50)) if valid_lum.size else 0.0
    p95 = float(np.percentile(valid_lum, 95)) if valid_lum.size else 0.0
    print(f"[export_hub_glb] Bake '{group_name}' stats: mask_coverage={cov:.1f}% p50={p50:.3f} p95={p95:.3f} max={float(lum.max()):.3f}", flush=True)

    # Island-masked gutter inpainting -> OIDN HDR -> re-dilate denoised borders!
    dn_rgb = _inpaint_gutters_and_denoise(px, valid_mask, pre_passes=48, post_passes=24, clamp_max=LM_SCALE * 4.0)
    rgb_scaled = np.clip(dn_rgb / LM_SCALE, 0.0, 1.0)
    rgba_srgb = np.ones((lm_size, lm_size, 4), dtype=np.float32)
    rgba_srgb[:, :, :3] = _linear_to_srgb(rgb_scaled)
    fsize = _save_srgb_array_webp(rgba_srgb, out_path, quality=92)

    for nt, bnode in temp_nodes:
        try:
            nt.nodes.remove(bnode)
        except Exception:
            pass
    bpy.data.images.remove(bake_img)

    for obj in objs:
        if len(obj.data.uv_layers) > 0:
            obj.data.uv_layers[0].active_render = True
            obj.data.uv_layers[0].active = True

    bpy.ops.object.select_all(action="DESELECT")
    print(f"[export_hub_glb] Saved {os.path.basename(out_path)} ({fsize / 1024:.1f} KB) in {time.time() - t0:.1f}s", flush=True)
    return fsize


def _is_hero_image(img_name):
    lower = (img_name or "").lower()
    return any(k in lower for k in HERO_TEX_KEYWORDS)


def _read_image_np(img, max_dim=None):
    w, h = img.size[0], img.size[1]
    if w <= 0 or h <= 0:
        return None
    if max_dim and max(w, h) > max_dim:
        scale = float(max_dim) / float(max(w, h))
        nw = max(4, int(round(w * scale)))
        nh = max(4, int(round(h * scale)))
        tmp = img.copy()
        tmp.scale(nw, nh)
        px = np.empty(nw * nh * 4, dtype=np.float32)
        tmp.pixels.foreach_get(px)
        bpy.data.images.remove(tmp)
        return px.reshape((nh, nw, 4))
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    return px.reshape((h, w, 4))


def _make_packed_image(name, rgba, colorspace="sRGB"):
    old = bpy.data.images.get(name)
    if old is not None:
        bpy.data.images.remove(old)
    h, w, _ = rgba.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=(colorspace == "sRGB"), float_buffer=False)
    img.colorspace_settings.name = colorspace
    img.pixels.foreach_set(np.clip(rgba, 0.0, 1.0).astype(np.float32).ravel())
    img.update()
    try:
        img.pack()
    except Exception:
        pass
    return img


def _eval_color_socket_constant(sock, depth=0):
    if sock is None:
        return (0.7, 0.7, 0.7, 1.0)
    if not sock.is_linked or depth > 6:
        val = sock.default_value
        if hasattr(val, "__len__"):
            return tuple(float(x) for x in val[:4]) if len(val) >= 4 else (float(val[0]), float(val[1]), float(val[2]), 1.0)
        return (float(val), float(val), float(val), 1.0)
    src = sock.links[0].from_node
    if src.type == "VALTORGB":
        els = src.color_ramp.elements
        if len(els) >= 2:
            c0 = els[0].color
            c1 = els[-1].color
            return tuple(0.5 * (float(c0[i]) + float(c1[i])) for i in range(4))
        return tuple(float(x) for x in els[0].color)
    if src.type == "MIX" and getattr(src, "data_type", "") == "RGBA":
        a = _eval_color_socket_constant(src.inputs.get("A"), depth + 1)
        b = _eval_color_socket_constant(src.inputs.get("B"), depth + 1)
        fac_sock = src.inputs.get("Factor")
        fac = float(fac_sock.default_value) if (fac_sock and not fac_sock.is_linked) else 0.5
        if getattr(src, "blend_type", "MIX") == "MULTIPLY":
            return tuple(a[i] * (1.0 - fac) + (a[i] * b[i]) * fac if i < 3 else 1.0 for i in range(4))
        return tuple(a[i] * (1.0 - fac) + b[i] * fac for i in range(4))
    if src.type == "HUE_SAT":
        return _eval_color_socket_constant(src.inputs.get("Color"), depth + 1)
    return (0.65, 0.65, 0.65, 1.0)


def _find_upstream_tex_image(sock, depth=0):
    if sock is None or not sock.is_linked or depth > 6:
        return None
    n = sock.links[0].from_node
    if n.type == "TEX_IMAGE" and n.image is not None:
        return n
    for inp in n.inputs:
        if inp.is_linked and inp.name in ("Color", "A", "B", "Fac", "Value"):
            if n.type == "MIX" and inp.name == "B":
                continue
            found = _find_upstream_tex_image(inp, depth + 1)
            if found is not None:
                return found
    return None


def _eval_color_chain_on_image(sock, base_lin_rgb):
    if sock is None or not sock.is_linked:
        return base_lin_rgb
    n = sock.links[0].from_node
    if n.type == "TEX_IMAGE":
        return base_lin_rgb
    if n.type == "HUE_SAT":
        col = _eval_color_chain_on_image(n.inputs.get("Color"), base_lin_rgb)
        sat = float(n.inputs["Saturation"].default_value)
        val = float(n.inputs["Value"].default_value)
        lum = (col[:, :, 0] * 0.2126 + col[:, :, 1] * 0.7152 + col[:, :, 2] * 0.0722)[:, :, None]
        return np.clip((lum + (col - lum) * sat) * val, 0.0, 1.0)
    if n.type == "VALTORGB":
        bw = base_lin_rgb[:, :, 0] * 0.2126 + base_lin_rgb[:, :, 1] * 0.7152 + base_lin_rgb[:, :, 2] * 0.0722
        els = sorted(n.color_ramp.elements, key=lambda e: e.position)
        pos = np.array([float(e.position) for e in els], dtype=np.float32)
        out = np.empty_like(base_lin_rgb)
        for ch in range(3):
            vals = np.array([float(e.color[ch]) for e in els], dtype=np.float32)
            out[:, :, ch] = np.interp(bw, pos, vals)
        return np.clip(out, 0.0, 1.0)
    if n.type == "MIX" and getattr(n, "data_type", "") == "RGBA":
        a_sock, b_sock, f_sock = n.inputs.get("A"), n.inputs.get("B"), n.inputs.get("Factor")
        fac = float(f_sock.default_value) if (f_sock and not f_sock.is_linked) else 0.85
        a_img = _eval_color_chain_on_image(a_sock, base_lin_rgb) if (a_sock and a_sock.is_linked) else np.array(a_sock.default_value[:3], dtype=np.float32)[None, None, :]
        b_img = _eval_color_chain_on_image(b_sock, base_lin_rgb) if (b_sock and b_sock.is_linked) else np.array(b_sock.default_value[:3], dtype=np.float32)[None, None, :]
        if getattr(n, "blend_type", "MIX") == "MULTIPLY":
            return np.clip(a_img * (1.0 - fac) + (a_img * b_img) * fac, 0.0, 1.0)
        return np.clip(a_img * (1.0 - fac) + b_img * fac, 0.0, 1.0)
    return base_lin_rgb


def _eval_scalar_chain_on_image(sock, raw_gray):
    """Evaluate MATH (MULTIPLY/ADD) & MAP_RANGE chains on grayscale Roughness textures."""
    if sock is None or not sock.is_linked:
        return raw_gray
    n = sock.links[0].from_node
    if n.type == "TEX_IMAGE":
        return raw_gray
    if n.type == "MATH":
        a = _eval_scalar_chain_on_image(n.inputs[0], raw_gray) if n.inputs[0].is_linked else float(n.inputs[0].default_value)
        b = _eval_scalar_chain_on_image(n.inputs[1], raw_gray) if (len(n.inputs) > 1 and n.inputs[1].is_linked) else (float(n.inputs[1].default_value) if len(n.inputs) > 1 else 1.0)
        if n.operation == "MULTIPLY":
            return np.clip(a * b, 0.02, 1.0)
        if n.operation == "ADD":
            return np.clip(a + b, 0.02, 1.0)
        return np.clip(a, 0.02, 1.0)
    if n.type == "MAP_RANGE":
        val = _eval_scalar_chain_on_image(n.inputs["Value"], raw_gray)
        f0, f1 = float(n.inputs["From Min"].default_value), float(n.inputs["From Max"].default_value)
        t0, t1 = float(n.inputs["To Min"].default_value), float(n.inputs["To Max"].default_value)
        u = np.clip((val - f0) / max(1e-6, f1 - f0), 0.0, 1.0)
        return np.clip(t0 + (t1 - t0) * u, 0.02, 1.0)
    return raw_gray


def _extract_uv_scale(tex_node):
    if tex_node is None:
        return None
    vec = tex_node.inputs.get("Vector")
    if vec and vec.is_linked and vec.links[0].from_node.type == "MAPPING":
        sc = vec.links[0].from_node.inputs.get("Scale")
        if sc is not None:
            return tuple(float(x) for x in sc.default_value)
    return None


def _scale_image_inplace(img, max_dim):
    w, h = img.size[0], img.size[1]
    if w <= 0 or h <= 0 or max(w, h) <= max_dim:
        return
    scale = float(max_dim) / float(max(w, h))
    nw, nh = max(4, int(round(w * scale))), max(4, int(round(h * scale)))
    try:
        img.scale(nw, nh)
    except Exception as exc:
        print(f"[export_hub_glb] WARN: could not resize '{img.name}': {exc}", flush=True)


def _deduplicate_identical_images():
    canonical = {}
    remapped = {}
    saved = 0
    for img in list(bpy.data.images):
        if img.users == 0 or img.source not in ("FILE", "GENERATED"):
            continue
        w, h = img.size[0], img.size[1]
        if w <= 0 or h <= 0:
            continue
        try:
            px = np.empty(w * h * 4, dtype=np.float32)
            img.pixels.foreach_get(px)
            full_digest = hashlib.sha1(px.tobytes()).hexdigest()
            key = (w, h, img.colorspace_settings.name, full_digest)
        except Exception:
            continue
        if key in canonical:
            remapped[img] = canonical[key]
            saved += 1
        else:
            canonical[key] = img
    if remapped:
        for mat in bpy.data.materials:
            if not mat.node_tree:
                continue
            for n in mat.node_tree.nodes:
                if n.type == "TEX_IMAGE" and n.image in remapped:
                    n.image = remapped[n.image]
        for dup in list(remapped.keys()):
            if dup.users == 0:
                try:
                    bpy.data.images.remove(dup)
                except Exception:
                    pass
        print(f"[export_hub_glb] Deduplicated {saved} identical images", flush=True)


def _merge_static_group(scene, group_name, objs, lightmap_group=None):
    valid = [o for o in objs if o is not None and o.type == "MESH" and not o.hide_render and o.name in bpy.data.objects and len(o.data.polygons) > 0]
    if len(valid) <= 1:
        return valid
    t0 = time.time()
    for o in valid:
        mw = o.matrix_world.copy()
        if o.data.users > 1:
            o.data = o.data.copy()
        o.parent = None
        o.matrix_world = mw
        if len(o.data.uv_layers) >= 1:
            o.data.uv_layers[0].name = "UV0"
        if lightmap_group is not None:
            lm_uv = o.data.uv_layers.get("UVMap_LM")
            if lm_uv is not None:
                lm_uv.name = "UVMap_LM"
            elif len(o.data.uv_layers) >= 2:
                o.data.uv_layers[1].name = "UVMap_LM"
        else:
            while len(o.data.uv_layers) > 1:
                o.data.uv_layers.remove(o.data.uv_layers[-1])

    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    for o in valid:
        o.select_set(True)
    bpy.context.view_layer.objects.active = valid[0]
    bpy.ops.object.join()
    merged = bpy.context.view_layer.objects.active
    merged.name = group_name
    merged.data.validate(verbose=False)
    if len(merged.data.uv_layers) >= 1:
        merged.data.uv_layers[0].active_render = True
        merged.data.uv_layers[0].active = True
    if lightmap_group is not None:
        merged["lightmapGroup"] = lightmap_group
    elif "lightmapGroup" in merged:
        del merged["lightmapGroup"]
    if merged.name not in scene.collection.objects:
        for col in list(merged.users_collection):
            col.objects.unlink(merged)
        scene.collection.objects.link(merged)
    print(f"[export_hub_glb] Merged {len(valid)} objs -> {group_name} ({len(merged.material_slots)} mats, {_mesh_tris(merged)} tris) in {time.time() - t0:.1f}s", flush=True)
    return [merged]


def _fix_export_geometry_overlaps():
    """Fix in-memory geometry intersections before baking (source .blend remains strictly read-only)."""
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")

    fixed_bands = 0
    for band_name in ("Hall_Runner_Band_0", "Hall_Runner_Band_1"):
        band = bpy.data.objects.get(band_name)
        if band is None or band.type != "MESH" or len(band.data.vertices) == 0:
            continue
        mw = band.matrix_world
        mwi = mw.inverted()
        zs = [(mw @ v.co).z for v in band.data.vertices]
        z0, z1 = min(zs), max(zs)
        span = max(1e-6, z1 - z0)
        for v in band.data.vertices:
            wp = mw @ v.co
            u = (wp.z - z0) / span
            wp.z = 0.0102 + u * 0.0018
            v.co = mwi @ wp
        band.data.update()
        fixed_bands += 1

    pin_a = bpy.data.objects.get("Pin_Card_A")
    fixed_pin = False
    if pin_a is not None and pin_a.type == "MESH" and len(pin_a.data.polygons) > 0:
        pin_a.location.x = 2.811
        mesh = pin_a.data
        if len(mesh.uv_layers) == 0:
            mesh.uv_layers.new(name="UVMap")
        uv_layer = mesh.uv_layers[0]
        ys = [v.co.y for v in mesh.vertices]
        zs = [v.co.z for v in mesh.vertices]
        y0, y1 = min(ys), max(ys)
        z0, z1 = min(zs), max(zs)
        yspan = max(1e-6, y1 - y0)
        zspan = max(1e-6, z1 - z0)
        for poly in mesh.polygons:
            for li in poly.loop_indices:
                vi = mesh.loops[li].vertex_index
                co = mesh.vertices[vi].co
                uv_layer.data[li].uv = ((co.y - y0) / yspan, (co.z - z0) / zspan)
        mesh.update()
        fixed_pin = True

    bpy.context.view_layer.update()
    print(f"[export_hub_glb] Pre-bake overlaps fixed: hall_bands={fixed_bands}, pin_card_a={fixed_pin}", flush=True)


def _get_or_create_gltf_output_group():
    """Return official Blender glTF 2.0 custom output node group ('glTF Material Output' with 'Occlusion')."""
    ng = bpy.data.node_groups.get("glTF Material Output")
    if ng is None:
        ng = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
    has_occ = any(
        getattr(item, "in_out", "") == "INPUT" and getattr(item, "name", "") == "Occlusion"
        for item in ng.interface.items_tree
    )
    if not has_occ:
        ng.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    return ng


def _bake_ao_group(scene, group_name, objs, ao_size=1024, ao_samples=32, ao_distance=0.45):
    """Bake Cycles-HIP Ambient Occlusion reusing UVMap_LM (TEXCOORD_1), mask-inpaint gutters & OIDN-denoise."""
    if not objs:
        return None
    t0 = time.time()
    temp_copies = []
    saved_hide = []
    for obj in objs:
        saved_hide.append((obj, obj.hide_render))
        dup_mesh = obj.data.copy()
        if len(dup_mesh.uv_layers) >= 1:
            dup_mesh.uv_layers[0].name = "UV0"
        lm_l = dup_mesh.uv_layers.get("UVMap_LM")
        if lm_l is not None:
            lm_l.name = "UVMap_LM"
        dup = bpy.data.objects.new(f"_TMP_AO_COPY_{obj.name}", dup_mesh)
        dup.matrix_world = obj.matrix_world.copy()
        scene.collection.objects.link(dup)
        temp_copies.append(dup)
        obj.hide_render = True

    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    for dup in temp_copies:
        dup.select_set(True)
    bpy.context.view_layer.objects.active = temp_copies[0]
    if len(temp_copies) > 1:
        bpy.ops.object.join()
    joined_obj = bpy.context.view_layer.objects.active
    joined_obj.name = f"_TMP_AO_JOINED_{group_name}"
    joined_obj.data.validate(verbose=False)
    if "UV0" in joined_obj.data.uv_layers:
        joined_obj.data.uv_layers["UV0"].active_render = True
    if "UVMap_LM" in joined_obj.data.uv_layers:
        joined_obj.data.uv_layers["UVMap_LM"].active = True

    ao_bake_name = f"_TMP_AO_BAKE_{group_name}"
    old_img = bpy.data.images.get(ao_bake_name)
    if old_img is not None:
        bpy.data.images.remove(old_img)
    bake_img = bpy.data.images.new(name=ao_bake_name, width=ao_size, height=ao_size, alpha=True, float_buffer=True)
    bake_img.colorspace_settings.name = "Non-Color"
    bake_img.pixels.foreach_set(np.zeros((ao_size * ao_size * 4,), dtype=np.float32))

    ao_mat = bpy.data.materials.new("_TMP_AO_MAT")
    ao_mat.use_nodes = True
    ant = ao_mat.node_tree
    ant.nodes.clear()
    n_out = ant.nodes.new("ShaderNodeOutputMaterial")
    n_em = ant.nodes.new("ShaderNodeEmission")
    n_em.inputs["Strength"].default_value = 1.0
    n_ao = ant.nodes.new("ShaderNodeAmbientOcclusion")
    n_ao.samples = 16
    n_ao.only_local = False
    n_ao.inputs["Distance"].default_value = float(ao_distance)
    ant.links.new(n_ao.outputs["AO"], n_em.inputs["Color"])
    ant.links.new(n_em.outputs["Emission"], n_out.inputs["Surface"])
    bnode = ant.nodes.new("ShaderNodeTexImage")
    bnode.image = bake_img
    bnode.select = True
    ant.nodes.active = bnode

    joined_obj.data.materials.clear()
    joined_obj.data.materials.append(ao_mat)

    cy = scene.cycles
    cy.samples = int(ao_samples)
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.03
    cy.use_denoising = False
    scene.render.engine = "CYCLES"
    scene.render.bake.use_clear = True
    scene.render.bake.margin = 0

    joined_obj.hide_render = False
    joined_obj.hide_viewport = False
    bpy.ops.object.select_all(action="DESELECT")
    joined_obj.select_set(True)
    bpy.context.view_layer.objects.active = joined_obj
    valid_mask = None
    try:
        bpy.ops.object.bake(type="EMIT", use_clear=True, margin=0)
        valid_mask = _bake_island_coverage_mask(scene, joined_obj, ao_size)
    finally:
        for obj, prev_h in saved_hide:
            obj.hide_render = prev_h
        joined_mesh = joined_obj.data
        bpy.data.objects.remove(joined_obj, do_unlink=True)
        if joined_mesh and joined_mesh.users == 0:
            bpy.data.meshes.remove(joined_mesh)
        bpy.data.materials.remove(ao_mat)

    px = np.empty(ao_size * ao_size * 4, dtype=np.float32)
    bake_img.pixels.foreach_get(px)
    px = px.reshape((ao_size, ao_size, 4))
    if valid_mask is None:
        valid_mask = px[:, :, 0] > 1e-4
    dn_rgb = _inpaint_gutters_and_denoise(px, valid_mask, pre_passes=32, post_passes=16, clamp_max=1.0)
    ao_gray = np.clip(0.32 + 0.68 * np.nan_to_num(dn_rgb[:, :, 0], nan=1.0, posinf=1.0, neginf=0.0), 0.0, 1.0)
    out_rgba = np.ones((ao_size, ao_size, 4), dtype=np.float32)
    out_rgba[:, :, 0] = ao_gray
    out_rgba[:, :, 1] = ao_gray
    out_rgba[:, :, 2] = ao_gray
    ao_img = _make_packed_image(f"GLTF_AO_{group_name}", out_rgba, colorspace="Non-Color")

    bpy.data.images.remove(bake_img)
    v_ao = ao_gray[valid_mask]
    p10, p50, p90 = [float(np.percentile(v_ao, q)) for q in (10, 50, 90)] if v_ao.size else (1.0, 1.0, 1.0)
    print(f"[export_hub_glb] AO baked '{group_name}' ({ao_size}px @ {ao_samples}s, dist={ao_distance:.2f}m, p10={p10:.3f} p50={p50:.3f} p90={p90:.3f} mean={float(v_ao.mean()) if v_ao.size else 1.0:.3f}) in {time.time() - t0:.1f}s", flush=True)
    return ao_img


def _wire_group_ao(obj_name, ao_img, suffix):
    """Attach baked UV1 AO to a merged static group via official glTF Material Output node group."""
    if ao_img is None:
        return
    target_obj = bpy.data.objects.get(obj_name)
    if target_obj is None or target_obj.type != "MESH":
        return
    other_mats = {
        slot.material
        for obj in bpy.data.objects
        if obj.type == "MESH" and obj != target_obj and not obj.hide_render
        for slot in obj.material_slots
        if slot.material is not None
    }
    gltf_out_ng = _get_or_create_gltf_output_group()
    wired = 0
    for slot in target_obj.material_slots:
        mat = slot.material
        if mat is None or not mat.node_tree:
            continue
        if mat in other_mats:
            mat = mat.copy()
            mat.name = f"{slot.material.name}_{suffix}"
            slot.material = mat
        nt = mat.node_tree
        if any(n.type == "GROUP" and n.node_tree == gltf_out_ng for n in nt.nodes):
            continue
        uvm = nt.nodes.new("ShaderNodeUVMap")
        uvm.uv_map = "UVMap_LM"
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = ao_img
        tex.extension = "CLIP"
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        sep.mode = "RGB"
        grp = nt.nodes.new("ShaderNodeGroup")
        grp.node_tree = gltf_out_ng
        nt.links.new(uvm.outputs["UV"], tex.inputs["Vector"])
        nt.links.new(tex.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Red"], grp.inputs["Occlusion"])
        _prune_disconnected_nodes(nt)
        wired += 1
    print(f"[export_hub_glb] Wired official glTF Material Output AO (UV1) on {wired} {suffix} materials", flush=True)


def _is_foliage_material(mat_name):
    lower = (mat_name or "").lower()
    if any(tok in lower for tok in FOLIAGE_EXCLUDE_TOKENS):
        return False
    if re.search(r"(?:^|[^a-z])pot(?:$|[^a-z])", lower):
        return False
    return any(tok in lower for tok in FOLIAGE_INCLUDE_TOKENS)


def _is_double_sided_material(mat_name, is_foliage):
    if is_foliage:
        return True
    lower = (mat_name or "").lower()
    return any(tok in lower for tok in ("curtain", "acrylic", "flame", "steam", "lens", "paper", "wartemarke", "kehrwoche", "bathrobe", "blanket", "knit"))


def _attach_uv_mapping(nt, tex_node, uv_scale):
    if uv_scale is None:
        return
    uvm = nt.nodes.new("ShaderNodeUVMap")
    uvm.uv_map = "UV0"
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.vector_type = "POINT"
    mp.inputs["Scale"].default_value = uv_scale
    nt.links.new(uvm.outputs["UV"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], tex_node.inputs["Vector"])


def _height_to_normal_rgba(height_gray, strength=1.6):
    g = height_gray.astype(np.float32)
    gx = (
        np.roll(g, -1, axis=1) - np.roll(g, 1, axis=1)
    ) * strength
    gy = (
        np.roll(g, 1, axis=0) - np.roll(g, -1, axis=0)
    ) * strength
    nx = -gx
    ny = gy
    nz = np.ones_like(g)
    inv_len = 1.0 / np.sqrt(np.maximum(1e-8, nx * nx + ny * ny + nz * nz))
    rgba = np.ones((g.shape[0], g.shape[1], 4), dtype=np.float32)
    rgba[:, :, 0] = np.clip(nx * inv_len * 0.5 + 0.5, 0.0, 1.0)
    rgba[:, :, 1] = np.clip(ny * inv_len * 0.5 + 0.5, 0.0, 1.0)
    rgba[:, :, 2] = np.clip(nz * inv_len * 0.5 + 0.5, 0.0, 1.0)
    return rgba


def _prune_disconnected_nodes(nt):
    roots = [
        n for n in nt.nodes
        if n.type == "OUTPUT_MATERIAL"
        or (n.type == "GROUP" and n.node_tree is not None and n.node_tree.name == "glTF Material Output")
    ]
    if not roots:
        return 0
    keep = set()
    stack = list(roots)
    while stack:
        node = stack.pop()
        if node in keep:
            continue
        keep.add(node)
        for inp in node.inputs:
            for lk in inp.links:
                if lk.from_node not in keep:
                    stack.append(lk.from_node)
    removed = 0
    for node in list(nt.nodes):
        if node not in keep:
            nt.nodes.remove(node)
            removed += 1
    return removed


def _simplify_materials_for_gltf(tex_max=512):
    """Build spec-compliant glTF 2.0 Principled BSDF materials per Blender 5.3 scene_gltf2 manual."""
    foliage_lift = np.array([1.18, 1.24, 1.08], dtype=np.float32)
    foliage_lifted = 0
    orm_packed = 0
    mask_fixed = 0
    bump_converted = 0
    pruned_nodes = 0
    resized_imgs = set()
    pure_emissives = {
        "Mat_ShelfLedWarm": ((1.0, 0.72, 0.34, 1.0), 1.65),
        "Mat_LampGlow": ((1.0, 0.82, 0.52, 1.0), 1.45),
        "Mat_OpalGlass": ((1.0, 0.82, 0.52, 1.0), 1.45),
        "Mat_BriefcaseEmeraldGlow": ((0.02, 0.85, 0.32, 1.0), 1.35),
        "Mat_CandleFlame": ((1.0, 0.68, 0.18, 1.0), 3.6),
    }
    matte_hygiene_tokens = ("wallpaper", "wall", "curtain", "rug", "boucle", "knit", "sock", "runner")
    used_mats = {
        slot.material
        for obj in bpy.data.objects
        if obj.type == "MESH" and not obj.hide_render
        for slot in obj.material_slots
        if slot.material is not None
    }

    for mat in sorted(used_mats, key=lambda m: m.name):
        if not mat.node_tree:
            continue
        nt = mat.node_tree
        if mat.name == "Mat_WindowGlass" or mat.get("hub3d_window_glass"):
            nt.nodes.clear()
            w_bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
            w_bsdf.inputs["Base Color"].default_value = (0.86, 0.93, 0.98, 1.0)
            w_bsdf.inputs["Roughness"].default_value = 0.05
            w_bsdf.inputs["Metallic"].default_value = 0.0
            if "Coat Weight" in w_bsdf.inputs:
                w_bsdf.inputs["Coat Weight"].default_value = 0.75
            if "Coat Roughness" in w_bsdf.inputs:
                w_bsdf.inputs["Coat Roughness"].default_value = 0.05
            if "Alpha" in w_bsdf.inputs:
                w_bsdf.inputs["Alpha"].default_value = 0.10
            w_out = nt.nodes.new("ShaderNodeOutputMaterial")
            nt.links.new(w_bsdf.outputs["BSDF"], w_out.inputs["Surface"])
            mat.use_backface_culling = True
            continue
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        out = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None)
        if bsdf is None or out is None:
            continue

        is_foliage = _is_foliage_material(mat.name)
        rough_val = float(bsdf.inputs["Roughness"].default_value) if "Roughness" in bsdf.inputs else 0.6
        metal_val = float(bsdf.inputs["Metallic"].default_value) if "Metallic" in bsdf.inputs else 0.0
        coat_w = float(bsdf.inputs["Coat Weight"].default_value) if "Coat Weight" in bsdf.inputs else 0.0
        coat_r = float(bsdf.inputs["Coat Roughness"].default_value) if "Coat Roughness" in bsdf.inputs else 0.25
        em_col = tuple(float(x) for x in bsdf.inputs["Emission Color"].default_value[:4]) if "Emission Color" in bsdf.inputs else (0.0, 0.0, 0.0, 1.0)
        em_str = float(bsdf.inputs["Emission Strength"].default_value) if "Emission Strength" in bsdf.inputs else 0.0
        em_linked = bool(bsdf.inputs["Emission Color"].is_linked) if "Emission Color" in bsdf.inputs else False
        if not em_linked and em_col[0] < 0.02 and em_col[1] < 0.02 and em_col[2] < 0.02:
            em_str = 0.0

        bc_sock = bsdf.inputs.get("Base Color")
        const_bc = tuple(float(x) for x in bc_sock.default_value[:4]) if bc_sock is not None else (0.7, 0.7, 0.7, 1.0)
        alpha_sock = bsdf.inputs.get("Alpha")
        alpha_val = float(alpha_sock.default_value) if alpha_sock is not None else 1.0
        tw_sock = bsdf.inputs.get("Transmission Weight")
        had_transmission = False
        if tw_sock is not None:
            had_transmission = bool(tw_sock.is_linked) or float(tw_sock.default_value) > 0.25
            for lk in list(tw_sock.links):
                nt.links.remove(lk)
            tw_sock.default_value = 0.0
        orig_bc_tex = _find_upstream_tex_image(bc_sock)
        orig_bc_img_name = orig_bc_tex.image.name if (orig_bc_tex is not None and orig_bc_tex.image is not None) else None

        if out.inputs["Surface"].is_linked and out.inputs["Surface"].links[0].from_node != bsdf:
            for lk in list(out.inputs["Surface"].links):
                nt.links.remove(lk)
            nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        # 1) Base Color flattening (with foliage lift & explicit UVMap + Mapping POINT)
        final_bc_tex_node = None
        if mat.name in pure_emissives:
            if bc_sock is not None:
                for lk in list(bc_sock.links):
                    nt.links.remove(lk)
                bc_sock.default_value = (0.0, 0.0, 0.0, 1.0)
            rough_val = 1.0
            em_col, em_str = pure_emissives[mat.name]
            em_linked = False
        elif mat.name == "Mat_ClearAcrylic":
            if bc_sock is not None:
                for lk in list(bc_sock.links):
                    nt.links.remove(lk)
                bc_sock.default_value = (0.94, 0.97, 1.0, 1.0)
            rough_val = 0.05
            coat_w = 0.85
            coat_r = 0.05
            if "Transmission Weight" in bsdf.inputs:
                bsdf.inputs["Transmission Weight"].default_value = 0.0
            if "IOR" in bsdf.inputs:
                bsdf.inputs["IOR"].default_value = 1.49
            alpha_val = 0.22
        elif mat.name == "Mat_MagnifierGlass":
            if bc_sock is not None:
                for lk in list(bc_sock.links):
                    nt.links.remove(lk)
                bc_sock.default_value = (0.92, 0.97, 1.0, 1.0)
            rough_val = 0.04
            coat_w = 0.80
            coat_r = 0.05
            if "Transmission Weight" in bsdf.inputs:
                bsdf.inputs["Transmission Weight"].default_value = 0.0
            if "IOR" in bsdf.inputs:
                bsdf.inputs["IOR"].default_value = 1.52
            alpha_val = 0.34
        elif bc_sock is not None and bc_sock.is_linked:
            src_node = bc_sock.links[0].from_node
            tex_node = orig_bc_tex
            if is_foliage and tex_node is not None and tex_node.image is not None:
                img = tex_node.image
                uv_scale = _extract_uv_scale(tex_node)
                target_max = 1024 if _is_hero_image(img.name) else tex_max
                raw_rgba = _read_image_np(img, max_dim=target_max)
                if raw_rgba is not None:
                    lin_rgb = _srgb_to_linear(raw_rgba[:, :, :3]) if img.colorspace_settings.name == "sRGB" else raw_rgba[:, :, :3]
                    baked_lin = lin_rgb if src_node.type == "TEX_IMAGE" else _eval_color_chain_on_image(bc_sock, lin_rgb)
                    baked_lin = np.clip(baked_lin * foliage_lift[None, None, :], 0.0, 1.0)
                    out_rgba = np.ones_like(raw_rgba)
                    out_rgba[:, :, :3] = _linear_to_srgb(baked_lin)
                    out_rgba[:, :, 3] = raw_rgba[:, :, 3]
                    flat_img = _make_packed_image(f"GLTF_BC_{mat.name}", out_rgba, colorspace="sRGB")
                    resized_imgs.add(flat_img.name)
                    new_tex = nt.nodes.new("ShaderNodeTexImage")
                    new_tex.image = flat_img
                    new_tex.extension = tex_node.extension
                    _attach_uv_mapping(nt, new_tex, uv_scale)
                    for lk in list(bc_sock.links):
                        nt.links.remove(lk)
                    nt.links.new(new_tex.outputs["Color"], bc_sock)
                    final_bc_tex_node = new_tex
                    foliage_lifted += 1
            elif src_node.type == "TEX_IMAGE" and src_node.image is not None:
                img = src_node.image
                target_max = 1024 if _is_hero_image(img.name) else tex_max
                if img.name not in resized_imgs:
                    _scale_image_inplace(img, target_max)
                    resized_imgs.add(img.name)
                final_bc_tex_node = src_node
            elif tex_node is not None and tex_node.image is not None:
                img = tex_node.image
                uv_scale = _extract_uv_scale(tex_node)
                target_max = 1024 if (_is_hero_image(img.name) or "wallpaper" in mat.name.lower() or "herringbone" in mat.name.lower()) else tex_max
                raw_rgba = _read_image_np(img, max_dim=target_max)
                if raw_rgba is not None:
                    lin_rgb = _srgb_to_linear(raw_rgba[:, :, :3]) if img.colorspace_settings.name == "sRGB" else raw_rgba[:, :, :3]
                    baked_lin = _eval_color_chain_on_image(bc_sock, lin_rgb)
                    out_rgba = np.ones_like(raw_rgba)
                    out_rgba[:, :, :3] = _linear_to_srgb(baked_lin)
                    out_rgba[:, :, 3] = raw_rgba[:, :, 3]
                    flat_img = _make_packed_image(f"GLTF_BC_{mat.name}", out_rgba, colorspace="sRGB")
                    resized_imgs.add(flat_img.name)
                    new_tex = nt.nodes.new("ShaderNodeTexImage")
                    new_tex.image = flat_img
                    new_tex.extension = tex_node.extension
                    _attach_uv_mapping(nt, new_tex, uv_scale)
                    for lk in list(bc_sock.links):
                        nt.links.remove(lk)
                    nt.links.new(new_tex.outputs["Color"], bc_sock)
                    final_bc_tex_node = new_tex
                else:
                    c_avg = _eval_color_socket_constant(bc_sock)
                    for lk in list(bc_sock.links):
                        nt.links.remove(lk)
                    bc_sock.default_value = c_avg
            else:
                c_avg = _eval_color_socket_constant(bc_sock)
                for lk in list(bc_sock.links):
                    nt.links.remove(lk)
                bc_sock.default_value = c_avg
        elif bc_sock is not None:
            if is_foliage:
                bc_sock.default_value = (
                    min(1.0, const_bc[0] * float(foliage_lift[0])),
                    min(1.0, const_bc[1] * float(foliage_lift[1])),
                    min(1.0, const_bc[2] * float(foliage_lift[2])),
                    const_bc[3],
                )
                foliage_lifted += 1
            else:
                bc_sock.default_value = const_bc

        if mat.name == "Mat_MirrorGlass":
            metal_val = 1.0
            rough_val = 0.03
            alpha_val = 1.0
        elif mat.name == "Mat_BankerGreenGlass":
            if bc_sock is not None:
                for lk in list(bc_sock.links):
                    nt.links.remove(lk)
                bc_sock.default_value = (0.03, 0.28, 0.10, 1.0)
            rough_val = 0.16
            coat_w = 0.80
            coat_r = 0.10
            em_col = (0.04, 0.56, 0.20, 1.0)
            em_str = 0.92
            em_linked = False
        elif mat.name == "Mat_BathrobeBurgundySolid":
            if "Sheen Weight" in bsdf.inputs:
                bsdf.inputs["Sheen Weight"].default_value = 0.20
            if "Sheen Roughness" in bsdf.inputs:
                bsdf.inputs["Sheen Roughness"].default_value = 0.78
        elif had_transmission and mat.name not in ("Mat_ClearAcrylic", "Mat_MagnifierGlass", "Mat_WindowGlass"):
            if alpha_val >= 0.99:
                alpha_val = 0.24
            rough_val = min(rough_val, 0.10)
            coat_w = max(coat_w, 0.85)
            coat_r = min(coat_r, 0.08)

        # 2) Official glTF Alpha Modes: OPAQUE for mirror, fast clearcoat BLEND for glass/acrylic, Math(ROUND) MASK for foliage
        if alpha_sock is not None:
            if mat.name == "Mat_MirrorGlass":
                for lk in list(alpha_sock.links):
                    nt.links.remove(lk)
                alpha_sock.default_value = 1.0
            elif mat.name in ("Mat_ClearAcrylic", "Mat_MagnifierGlass", "Mat_WindowGlass"):
                for lk in list(alpha_sock.links):
                    nt.links.remove(lk)
                alpha_sock.default_value = 0.14 if mat.name == "Mat_WindowGlass" else alpha_val
                if mat.name == "Mat_WindowGlass":
                    rough_val = 0.04
                    coat_w = 1.0
                    coat_r = 0.03
            elif mat.name == "Mat_LeafCannabisAlpha" and final_bc_tex_node is not None:
                for lk in list(alpha_sock.links):
                    nt.links.remove(lk)
                rnd = nt.nodes.new("ShaderNodeMath")
                rnd.operation = "ROUND"
                nt.links.new(final_bc_tex_node.outputs["Alpha"], rnd.inputs[0])
                nt.links.new(rnd.outputs["Value"], alpha_sock)
                rough_val = 0.46
                mask_fixed += 1
            elif is_foliage and alpha_sock.is_linked:
                a_src = alpha_sock.links[0].from_node
                a_tex = _find_upstream_tex_image(alpha_sock)
                a_out_sock = None
                if final_bc_tex_node is not None and a_tex is not None and a_tex.image is not None and a_tex.image.name == orig_bc_img_name:
                    a_out_sock = final_bc_tex_node.outputs["Alpha"]
                elif a_tex is not None and a_tex.image is not None:
                    if a_tex.image.name not in resized_imgs:
                        _scale_image_inplace(a_tex.image, tex_max)
                        resized_imgs.add(a_tex.image.name)
                    a_out_sock = a_tex.outputs["Alpha"] if (a_src.type == "TEX_IMAGE" and alpha_sock.links[0].from_socket.name == "Alpha") else a_tex.outputs["Color"]
                for lk in list(alpha_sock.links):
                    nt.links.remove(lk)
                if a_out_sock is not None:
                    rnd = nt.nodes.new("ShaderNodeMath")
                    rnd.operation = "ROUND"
                    nt.links.new(a_out_sock, rnd.inputs[0])
                    nt.links.new(rnd.outputs["Value"], alpha_sock)
                    mask_fixed += 1
                else:
                    alpha_sock.default_value = alpha_val
            elif alpha_sock.is_linked:
                # Soft-transparent alpha (e.g. brass_candleholders_flame) stays BLEND
                a_tex = _find_upstream_tex_image(alpha_sock)
                if a_tex is not None and a_tex.image is not None:
                    if a_tex.image.name not in resized_imgs:
                        _scale_image_inplace(a_tex.image, tex_max)
                        resized_imgs.add(a_tex.image.name)
                else:
                    for lk in list(alpha_sock.links):
                        nt.links.remove(lk)
                    alpha_sock.default_value = alpha_val
            elif alpha_val < 0.99:
                alpha_sock.default_value = alpha_val

        # 3) Canonical glTF ORM packing (R=1.0, G=Roughness, B=Metallic) via SeparateColor(RGB)
        r_sock = bsdf.inputs.get("Roughness")
        m_sock = bsdf.inputs.get("Metallic")
        r_tex = _find_upstream_tex_image(r_sock) if (r_sock is not None and r_sock.is_linked) else None
        m_tex = _find_upstream_tex_image(m_sock) if (m_sock is not None and m_sock.is_linked) else None
        if (r_tex is not None and r_tex.image is not None) or (m_tex is not None and m_tex.image is not None):
            driver_tex = r_tex if (r_tex is not None and r_tex.image is not None) else m_tex
            orm_scale = _extract_uv_scale(driver_tex)
            orm_cap = 256 if "candle" in driver_tex.image.name.lower() else min(tex_max, 512)
            r_np = _read_image_np(r_tex.image, max_dim=orm_cap) if (r_tex is not None and r_tex.image is not None) else None
            m_np = _read_image_np(m_tex.image, max_dim=orm_cap) if (m_tex is not None and m_tex.image is not None) else None
            if r_np is not None:
                oh, ow = r_np.shape[0], r_np.shape[1]
                gray_r = r_np[:, :, 0]
                if mat.name == "Mat_HerringboneOak":
                    ev_r = np.clip(gray_r * 0.92 + 0.18, 0.32, 0.68)
                elif mat.name == "Mat_WarmOak":
                    ev_r = np.clip(gray_r * 0.72 + 0.20, 0.38, 0.72)
                elif mat.name == "Mat_DarkWalnut":
                    ev_r = np.clip(gray_r * 0.70 + 0.22, 0.42, 0.74)
                elif mat.name == "Mat_CognacLeather":
                    ev_r = np.clip(gray_r * 0.65 + 0.18, 0.34, 0.64)
                elif r_sock.links[0].from_node.type in ("MATH", "MAP_RANGE"):
                    ev_r = _eval_scalar_chain_on_image(r_sock, gray_r)
                else:
                    ev_r = np.clip(gray_r, 0.02, 1.0)
            else:
                oh, ow = m_np.shape[0], m_np.shape[1]
                ev_r = np.full((oh, ow), rough_val, dtype=np.float32)
            if m_np is not None:
                if m_np.shape[0] != oh or m_np.shape[1] != ow:
                    tmp_m = m_tex.image.copy()
                    tmp_m.scale(ow, oh)
                    m_px = np.empty(ow * oh * 4, dtype=np.float32)
                    tmp_m.pixels.foreach_get(m_px)
                    bpy.data.images.remove(tmp_m)
                    ev_m = np.clip(m_px.reshape((oh, ow, 4))[:, :, 0], 0.0, 1.0)
                else:
                    ev_m = np.clip(m_np[:, :, 0], 0.0, 1.0)
            else:
                ev_m = np.full((oh, ow), metal_val, dtype=np.float32)

            orm_rgba = np.ones((oh, ow, 4), dtype=np.float32)
            orm_rgba[:, :, 0] = 1.0
            orm_rgba[:, :, 1] = ev_r
            orm_rgba[:, :, 2] = ev_m
            orm_img = _make_packed_image(f"GLTF_ORM_{mat.name}", orm_rgba, colorspace="Non-Color")
            resized_imgs.add(orm_img.name)
            orm_node = nt.nodes.new("ShaderNodeTexImage")
            orm_node.image = orm_img
            orm_node.extension = driver_tex.extension
            _attach_uv_mapping(nt, orm_node, orm_scale)
            sep_node = nt.nodes.new("ShaderNodeSeparateColor")
            sep_node.mode = "RGB"
            nt.links.new(orm_node.outputs["Color"], sep_node.inputs["Color"])
            if r_sock is not None:
                for lk in list(r_sock.links):
                    nt.links.remove(lk)
                r_sock.default_value = 1.0
                nt.links.new(sep_node.outputs["Green"], r_sock)
            if m_sock is not None:
                for lk in list(m_sock.links):
                    nt.links.remove(lk)
                m_sock.default_value = 1.0
                nt.links.new(sep_node.outputs["Blue"], m_sock)
            orm_packed += 1
        else:
            if r_sock is not None and r_sock.is_linked:
                for lk in list(r_sock.links):
                    nt.links.remove(lk)
            if m_sock is not None and m_sock.is_linked:
                for lk in list(m_sock.links):
                    nt.links.remove(lk)

        # 4) Normal map validation + TEX_IMAGE height bump -> tangent-space normal map conversion
        n_sock = bsdf.inputs.get("Normal")
        if n_sock is not None and n_sock.is_linked:
            n_src = n_sock.links[0].from_node
            if n_src.type == "BUMP":
                h_tex = _find_upstream_tex_image(n_src.inputs.get("Height"))
                b_str = float(n_src.inputs["Strength"].default_value) if "Strength" in n_src.inputs else 0.14
                for lk in list(n_sock.links):
                    nt.links.remove(lk)
                if h_tex is not None and h_tex.image is not None:
                    h_np = _read_image_np(h_tex.image, max_dim=min(tex_max, 512))
                    if h_np is not None:
                        nm_rgba = _height_to_normal_rgba(h_np[:, :, 0], strength=1.8)
                        nm_img = _make_packed_image(f"GLTF_NM_{mat.name}", nm_rgba, colorspace="Non-Color")
                        resized_imgs.add(nm_img.name)
                        nm_tex = nt.nodes.new("ShaderNodeTexImage")
                        nm_tex.image = nm_img
                        nm_tex.extension = h_tex.extension
                        _attach_uv_mapping(nt, nm_tex, _extract_uv_scale(h_tex))
                        nm_node = nt.nodes.new("ShaderNodeNormalMap")
                        nm_node.space = "TANGENT"
                        nm_node.inputs["Strength"].default_value = min(0.45, b_str * 2.5)
                        nt.links.new(nm_tex.outputs["Color"], nm_node.inputs["Color"])
                        nt.links.new(nm_node.outputs["Normal"], n_sock)
                        bump_converted += 1
            else:
                tx = _find_upstream_tex_image(n_sock)
                if tx is not None and tx.image is not None:
                    try:
                        tx.image.colorspace_settings.name = "Non-Color"
                    except Exception:
                        pass
                    if tx.image.name not in resized_imgs:
                        cap = 256 if "candle" in tx.image.name.lower() else min(tex_max, 512)
                        _scale_image_inplace(tx.image, cap)
                        resized_imgs.add(tx.image.name)
                    if n_src.type == "NORMAL_MAP":
                        n_src.space = "TANGENT"
                else:
                    for lk in list(n_sock.links):
                        nt.links.remove(lk)

        if mat.name == "Mat_HerringboneOak":
            coat_w = 0.12
            coat_r = 0.32
        elif mat.name == "Mat_WarmOak":
            coat_w = 0.08
            coat_r = 0.36
        elif mat.name == "Mat_DarkWalnut":
            coat_w = 0.06
            coat_r = 0.38
        elif mat.name == "Mat_CognacLeather":
            coat_w = 0.12
            coat_r = 0.30
        elif mat.name in ("Mat_DoorWhite", "Mat_TrimWhite"):
            rough_val = 0.48
            coat_w = 0.0
            coat_r = 0.35

        if is_foliage and r_sock is not None and not r_sock.is_linked:
            rough_val = 0.46

        if r_sock is not None and not r_sock.is_linked:
            r_sock.default_value = rough_val
        if m_sock is not None and not m_sock.is_linked:
            m_sock.default_value = metal_val
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat_w
        if "Coat Roughness" in bsdf.inputs:
            bsdf.inputs["Coat Roughness"].default_value = coat_r
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = min(em_str, 5.5)
        if "Emission Color" in bsdf.inputs and not em_linked and em_str > 0.0:
            bsdf.inputs["Emission Color"].default_value = em_col

        if mat.name.startswith(("potted_plant", "calathea", "fern", "pachira", "anthurium", "wicker", "ceramic_vase", "throw_pillows")):
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = 0.0
            if "Emission Color" in bsdf.inputs and bsdf.inputs["Emission Color"].is_linked:
                for lk in list(bsdf.inputs["Emission Color"].links):
                    nt.links.remove(lk)

        # 5) Specular/IOR hygiene: omit unnecessary KHR_materials_specular / KHR_materials_ior on matte/foliage
        if mat.name not in ("Mat_ClearAcrylic", "Mat_MagnifierGlass") and (is_foliage or any(t in mat.name.lower() for t in matte_hygiene_tokens)):
            if "Specular IOR Level" in bsdf.inputs and not bsdf.inputs["Specular IOR Level"].is_linked:
                bsdf.inputs["Specular IOR Level"].default_value = 0.5
            if "IOR" in bsdf.inputs and not bsdf.inputs["IOR"].is_linked:
                bsdf.inputs["IOR"].default_value = 1.5

        # 6) Backface culling: closed solids -> doubleSided=false; thin/cutout/transmissive -> doubleSided=true
        mat.use_backface_culling = not _is_double_sided_material(mat.name, is_foliage)

        # 7) Prune unreachable/orphan shader nodes to eliminate duplicate glTF texture warnings
        pruned_nodes += _prune_disconnected_nodes(nt)

    print(
        f"[export_hub_glb] Spec-compliant {len(used_mats)} mats "
        f"(textures={len(resized_imgs)}, foliage_lifted={foliage_lifted}, orm={orm_packed}, "
        f"mask={mask_fixed}, bump2nm={bump_converted}, pruned_nodes={pruned_nodes})",
        flush=True,
    )


def _create_hub_anchors(scene):
    col = bpy.data.collections.get("HubAnchors")
    if col is None:
        col = bpy.data.collections.new("HubAnchors")
        scene.collection.children.link(col)
    created = 0
    for name, loc, target in HUB_CAMERA_ANCHORS:
        emp = bpy.data.objects.new(name, None)
        emp.empty_display_type = "PLAIN_AXES"
        emp.empty_display_size = 0.1
        emp.location = loc
        col.objects.link(emp)
        tgt = bpy.data.objects.new(name + "_Target", None)
        tgt.empty_display_type = "PLAIN_AXES"
        tgt.empty_display_size = 0.08
        tgt.location = target
        col.objects.link(tgt)
        created += 2
    for name, loc in HUB_POINT_ANCHORS:
        emp = bpy.data.objects.new(name, None)
        emp.empty_display_type = "PLAIN_AXES"
        emp.empty_display_size = 0.1
        emp.location = loc
        col.objects.link(emp)
        created += 1
    print(f"[export_hub_glb] Created {created} HubAnchors empties", flush=True)


def _post_optimize_hub_glb(glb_path):
    """Run Node EXT_meshopt_compression post-export hook when node & devDependencies are available."""
    node = shutil.which("node")
    repo_root = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", ".."))
    opt_script = os.path.join(repo_root, "src", "scripts", "optimize-hub-glb.mjs")
    gltf_core = os.path.join(repo_root, "node_modules", "@gltf-transform", "core")
    if not node:
        print(
            "[export_hub_glb] INFO: 'node' not found in PATH — skipping EXT_meshopt_compression. "
            "Run 'npm run optimize:hub3d' after export to shrink apartment-hub.glb.",
            flush=True,
        )
        return False
    if not os.path.isfile(opt_script) or not os.path.isdir(gltf_core):
        print(
            "[export_hub_glb] INFO: optimize-hub-glb.mjs or @gltf-transform/core not installed — skipping EXT_meshopt_compression. "
            "Run 'npm ci && npm run optimize:hub3d' to shrink apartment-hub.glb.",
            flush=True,
        )
        return False
    before_mb = os.path.getsize(glb_path) / 1048576.0
    res = subprocess.run(
        [node, opt_script, glb_path],
        cwd=repo_root,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if res.returncode != 0:
        err_msg = (res.stderr or res.stdout or "").strip()[:300]
        print(
            f"[export_hub_glb] WARN: meshopt post-optimization failed (keeping uncompressed GLB): {err_msg}",
            flush=True,
        )
        return False
    after_mb = os.path.getsize(glb_path) / 1048576.0
    print(f"[export_hub_glb] Post-optimized GLB with EXT_meshopt_compression: {before_mb:.2f} MB -> {after_mb:.2f} MB", flush=True)
    return True


def main():
    t_start = time.time()
    args = _parse_args()
    blend_path = os.path.abspath(args.blend)
    out_dir = os.path.abspath(args.out_dir)
    os.makedirs(out_dir, exist_ok=True)

    print(f"[export_hub_glb] Opening read-only: {blend_path}", flush=True)
    bpy.ops.wm.open_mainfile(filepath=blend_path)
    scene = bpy.context.scene
    _enable_cycles_hip(scene)
    _reset_scene_to_frame1(scene)

    # 1) Convert all 27 CURVEs -> MESH, apply all modifiers, fix overlaps & decimate
    _convert_curves_and_apply_modifiers(scene)
    _fix_export_geometry_overlaps()
    total_tris = _decimate_meshes()

    # 2) Render true 360° Cycles-HIP interior HDRI BEFORE flattening materials!
    room_hdr_path = os.path.join(out_dir, "hub-env-room-hdr.webp")
    room_hdr_bytes = _render_room_interior_hdri(scene, room_hdr_path, width=1024, height=512, samples=96) if not args.skip_bake else 0

    # 3) Partition static meshes into 4 high-density lightmap groups
    dynamic_names = _collect_subtree_names(DYNAMIC_ROOT_NAMES)
    lm_groups = {
        "arch_main": [],
        "arch_trim": [],
        "furn_hero": [],
        "furn_props": [],
    }
    for obj in bpy.data.objects:
        if _is_skip_lm_object(obj, dynamic_names):
            continue
        g = _classify_lm_group(obj)
        if g in lm_groups:
            lm_groups[g].append(obj)

    arch_main_samples = max(int(args.lm_samples), 192)
    furn_hero_samples = max(int(args.lm_samples), 160)
    trim_props_samples = max(int(args.lm_samples), 128)
    lm_specs = [
        ("arch_main", args.lm_size, arch_main_samples, "hub-lm-arch-main.webp"),
        ("arch_trim", 1536, trim_props_samples, "hub-lm-arch-trim.webp"),
        ("furn_hero", args.lm_size, furn_hero_samples, "hub-lm-furn-hero.webp"),
        ("furn_props", 1536, trim_props_samples, "hub-lm-furn-props.webp"),
    ]
    lm_bytes_map = {}
    arch_ao_img = None
    furn_hero_ao_img = None
    arch_trim_ao_img = None
    if not args.skip_bake:
        for gname, gsize, gsamples, gfile in lm_specs:
            lm_bytes_map[gname] = _bake_lightmap_group(scene, gname, lm_groups[gname], gsize, gsamples, os.path.join(out_dir, gfile))
        arch_ao_img = _bake_ao_group(scene, "arch_main", lm_groups["arch_main"], ao_size=1024, ao_samples=32, ao_distance=0.45)
        furn_hero_ao_img = _bake_ao_group(scene, "furn_hero", lm_groups["furn_hero"], ao_size=1024, ao_samples=32, ao_distance=0.28)
        arch_trim_ao_img = _bake_ao_group(scene, "arch_trim", lm_groups["arch_trim"], ao_size=512, ao_samples=24, ao_distance=0.18)
    else:
        print("[export_hub_glb] Skipping Cycles bake (--skip-bake)", flush=True)

    # 4) Export crisp 2048x1024 warm window sunset sky background map
    env_sky_path = os.path.join(out_dir, "hub-env-sunset.webp")
    env_sky_bytes = _export_sunset_env(scene, env_sky_path, width=2048, height=1024)

    # 5) Dedup images before & after material bake, flatten materials preserving roughness & clearcoat, merge static groups & add anchors
    _deduplicate_identical_images()
    _simplify_materials_for_gltf(tex_max=args.tex_max)
    _deduplicate_identical_images()
    detail_prop_objs = [
        obj for obj in list(bpy.data.objects)
        if _is_detail_prop_object(obj, dynamic_names)
    ]
    plant_objs = [
        obj for obj in list(bpy.data.objects)
        if obj.type == "MESH" and not obj.hide_render and _collection_name_of(obj) == "Plants" and obj.name not in dynamic_names
    ]
    _merge_static_group(scene, "Static_ArchMain_Merged", lm_groups["arch_main"], lightmap_group="arch_main")
    _wire_group_ao("Static_ArchMain_Merged", arch_ao_img, "ArchMain")
    _merge_static_group(scene, "Static_ArchTrim_Merged", lm_groups["arch_trim"], lightmap_group="arch_trim")
    _wire_group_ao("Static_ArchTrim_Merged", arch_trim_ao_img, "ArchTrim")
    _merge_static_group(scene, "Static_FurnHero_Merged", lm_groups["furn_hero"], lightmap_group="furn_hero")
    _wire_group_ao("Static_FurnHero_Merged", furn_hero_ao_img, "FurnHero")
    _merge_static_group(scene, "Static_FurnProps_Merged", lm_groups["furn_props"], lightmap_group="furn_props")
    _merge_static_group(scene, "Static_DetailProps_Merged", detail_prop_objs, lightmap_group=None)
    _merge_static_group(scene, "Static_Plants_Merged", plant_objs, lightmap_group=None)
    ext_objs = [
        obj for obj in list(bpy.data.objects)
        if obj.type == "MESH" and not obj.hide_render and obj.name.startswith("Ext_") and obj.name not in dynamic_names
    ]
    win_glass_objs = [
        obj for obj in list(bpy.data.objects)
        if obj.type == "MESH" and not obj.hide_render and obj.name.startswith("Win_Glass_") and obj.name not in dynamic_names
    ]
    vitrine_glass_objs = [
        obj for obj in list(bpy.data.objects)
        if obj.type == "MESH" and not obj.hide_render and obj.name.startswith("Vitrine_Glass_") and obj.name not in dynamic_names
    ]
    _merge_static_group(scene, "Static_Exterior_Merged", ext_objs, lightmap_group=None)
    _merge_static_group(scene, "Static_WindowGlass_Merged", win_glass_objs, lightmap_group=None)
    _merge_static_group(scene, "Static_VitrineGlass_Merged", vitrine_glass_objs, lightmap_group=None)
    _create_hub_anchors(scene)

    bpy.ops.object.select_all(action="DESELECT")
    mesh_count = 0
    for obj in bpy.context.view_layer.objects:
        if obj.type in ("MESH", "EMPTY") and not obj.hide_render:
            try:
                obj.select_set(True)
                if obj.type == "MESH":
                    mesh_count += 1
            except RuntimeError:
                pass

    expected_nodes = (
        list(DYNAMIC_ROOT_NAMES)
        + ["Turntable_Platter", "Bookshelf_Root", "HallMirror_Glass"]
        + [a[0] for a in HUB_CAMERA_ANCHORS]
        + [a[0] + "_Target" for a in HUB_CAMERA_ANCHORS]
        + [a[0] for a in HUB_POINT_ANCHORS]
    )
    missing = [n for n in expected_nodes if bpy.data.objects.get(n) is None]

    glb_path = os.path.join(out_dir, "apartment-hub.glb")
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        use_selection=True,
        export_format="GLB",
        export_image_format="WEBP",
        export_image_quality=int(args.webp_quality),
        export_draco_mesh_compression_enable=False,
        export_meshopt_compression_enable=False,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_shared_accessors=True,
        export_vertex_color="NONE",
        export_materials="EXPORT",
        export_extras=True,
        export_apply=False,
        export_animations=False,
        export_unused_images=False,
        export_lights=False,
        export_cameras=False,
    )

    if not args.skip_meshopt:
        _post_optimize_hub_glb(glb_path)

    glb_bytes = os.path.getsize(glb_path)
    lm_total = sum(lm_bytes_map.values())
    total_mb = (glb_bytes + lm_total + room_hdr_bytes + env_sky_bytes) / 1048576.0
    print(
        f"[export_hub_glb] DONE in {time.time() - t_start:.1f}s | "
        f"GLB_MB={glb_bytes / 1048576.0:.2f} | "
        f"LM_ARCH_MAIN_KB={lm_bytes_map.get('arch_main', 0) / 1024.0:.1f} | "
        f"LM_ARCH_TRIM_KB={lm_bytes_map.get('arch_trim', 0) / 1024.0:.1f} | "
        f"LM_FURN_HERO_KB={lm_bytes_map.get('furn_hero', 0) / 1024.0:.1f} | "
        f"LM_FURN_PROPS_KB={lm_bytes_map.get('furn_props', 0) / 1024.0:.1f} | "
        f"ENV_ROOM_KB={room_hdr_bytes / 1024.0:.1f} | "
        f"ENV_SKY_KB={env_sky_bytes / 1024.0:.1f} | "
        f"TOTAL_MB={total_mb:.2f} | "
        f"TOTAL_TRIS={total_tris} | "
        f"MESH_COUNT={mesh_count} | "
        f"NODE_CHECK={'OK' if not missing else 'MISSING:' + ','.join(missing)}",
        flush=True,
    )
    if missing:
        raise RuntimeError(f"Missing expected nodes: {missing}")


if __name__ == "__main__":
    main()
