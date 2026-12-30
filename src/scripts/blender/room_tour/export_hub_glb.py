"""Blender 5.3 read-only optimizer, Cycles-HIP lightmap baker & glTF/GLB exporter for the Three.js Apartment Hub.

Path-free and platform-independent. Opens the source .blend read-only (never calls save_mainfile!).
Outputs into --out-dir:
  - apartment-hub.glb (WebP textures, no Draco, anchor empties & dynamic pivot hierarchy preserved)
  - hub-lm-arch.webp  (2048x2048 sRGB baked Cycles irradiance for static Architecture, LM_SCALE=2.5)
  - hub-lm-furn.webp  (2048x2048 sRGB baked Cycles irradiance for static Furniture + Props, LM_SCALE=2.5)
  - hub-env-sunset.webp (512x256 sRGB equirectangular sunset environment from packed HDRI)
"""

import argparse
import hashlib
import math
import os
import shutil
import subprocess
import sys
import time

import bmesh
import bpy
import numpy as np

LM_SCALE = 2.5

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

HUB_CAMERA_ANCHORS = [
    ("Anchor_Cam_Door", (0.00, -4.16, 1.24), (0.00, -2.40, 1.18)),
    ("Anchor_Cam_Hall1", (0.26, -2.02, 1.25), (-0.45, -0.95, 1.10)),
    ("Anchor_Cam_Hall2", (-0.14, -1.36, 1.24), (1.22, -0.88, 1.05)),
    ("Anchor_Cam_BarApproach", (1.05, 0.52, 1.22), (2.32, 1.05, 1.02)),
    ("Anchor_Cam_Hub", (0.12, 1.98, 1.28), (0.00, 4.97, 1.22)),
    ("Anchor_Cam_Shelf", (0.00, 2.42, 1.22), (0.00, 4.97, 1.15)),
    ("Anchor_Cam_Chair", (-1.28, 2.86, 0.85), (0.20, 1.20, 0.42)),
    ("Anchor_Cam_Desk", (1.18, 3.68, 1.26), (2.55, 3.88, 1.18)),
    ("Anchor_Cam_Bar", (0.92, 1.38, 1.24), (2.50, 1.36, 1.12)),
]

HUB_POINT_ANCHORS = [
    ("Anchor_Hotspot_Shelf", (0.00, 4.78, 1.72)),
    ("Anchor_Hotspot_Desk", (2.35, 3.88, 1.46)),
    ("Anchor_Hotspot_Bar", (2.24, 1.36, 1.30)),
    ("Anchor_Shelf_Tier0", (-0.74, 4.97, 1.502)),
    ("Anchor_Shelf_Tier1", (-0.74, 4.97, 0.882)),
    ("Anchor_Shelf_Tier2", (-0.74, 4.97, 0.262)),
    ("Anchor_Pinboard_Center", (2.81, 3.92, 1.44)),
    ("Anchor_TrophyBoard_Left", (2.74, 3.58, 1.954)),
]


def _parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="Export optimized Three.js apartment hub GLB + Cycles lightmaps.")
    parser.add_argument("--blend", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--lm-size", type=int, default=2048)
    parser.add_argument("--lm-samples", type=int, default=64)
    parser.add_argument("--tex-max", type=int, default=512)
    parser.add_argument("--webp-quality", type=int, default=78)
    parser.add_argument("--skip-bake", action="store_true")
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
    # Remove animations so Three.js owns door, handle, mug & camera motion cleanly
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
        mug.location = (2.26, 0.72, 0.852)
        mug.rotation_euler = (0.0, 0.0, 0.0)
        for node in [mug] + list(mug.children_recursive):
            if node.animation_data is not None:
                node.animation_data_clear()
            node.hide_render = False
            node.hide_viewport = False

    # Also ensure all visible meshes are unhidden for baking & export
    for obj in bpy.data.objects:
        if obj.type == "MESH":
            obj.hide_viewport = False
            if obj.name.startswith("Coffee_Mug_Hero"):
                obj.hide_render = False

    bpy.context.view_layer.update()


def _bake_modifiers_and_decimate(scene):
    """Apply modifiers preserving parent hierarchy and decimate high-poly meshes to ~75k-115k total tris."""
    total_before = sum(_mesh_tris(o) for o in bpy.data.objects if o.type == "MESH")
    print(f"[export_hub_glb] TRIS_BEFORE={total_before}", flush=True)

    # 1) Trim heavy subsurfs on plants, cap others at 1, then freeze modifiers into real meshes
    depsgraph = bpy.context.evaluated_depsgraph_get()
    converted = 0
    for obj in list(bpy.data.objects):
        if obj.type != "MESH" or not obj.modifiers:
            continue
        col_name = _collection_name_of(obj)
        lower = obj.name.lower()
        is_plant = col_name == "Plants" or any(k in lower for k in ("leaf", "leaves", "fern", "calathea", "pachira", "anthurium", "potted_plant"))
        for mod in list(obj.modifiers):
            if mod.type == "SUBSURF":
                if is_plant:
                    obj.modifiers.remove(mod)
                else:
                    mod.levels = min(mod.levels, 1)
                    mod.render_levels = min(mod.render_levels, 1)
        if not obj.modifiers:
            continue
        eval_obj = obj.evaluated_get(depsgraph)
        new_mesh = bpy.data.meshes.new_from_object(eval_obj, preserve_all_data_layers=True, depsgraph=depsgraph)
        new_mesh.name = obj.data.name + "_Baked"
        # Preserve material slots
        if len(new_mesh.materials) == 0 and len(obj.data.materials) > 0:
            for m in obj.data.materials:
                new_mesh.materials.append(m)
        old_mesh = obj.data
        obj.modifiers.clear()
        obj.data = new_mesh
        for p in obj.data.polygons:
            if not is_plant:
                p.use_smooth = True
        if old_mesh.users == 0:
            bpy.data.meshes.remove(old_mesh)
        converted += 1

    bpy.context.view_layer.update()

    # 2) Targeted decimation per mesh class (make single-user before applying if shared)
    bpy.ops.object.select_all(action="DESELECT")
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
            ratio = max(0.008, min(0.02, 420.0 / cur_tris))
        elif "brass_candleholder" in lower:
            ratio = max(0.03, min(0.08, 1000.0 / cur_tris))
        elif "wicker_basket" in lower:
            ratio = max(0.05, min(0.14, 1200.0 / cur_tris))
        elif "ceramic_vase" in lower:
            ratio = min(1.0, 1200.0 / cur_tris)
        elif "throw_pillows" in lower:
            ratio = min(1.0, 1400.0 / cur_tris)
        elif "curtain_" in lower:
            ratio = min(1.0, 1400.0 / cur_tris)
        elif col_name == "Plants" or any(k in lower for k in ("potted_plant_", "pachira_aquatica_", "calathea_", "anthurium_", "fern_")):
            target = 1000.0 if ("leaves" in lower and cur_tris > 12000) else 750.0
            ratio = min(1.0, target / cur_tris)
        elif any(lower.startswith(p) for p in ("chair_", "ottoman_", "bathrobe_")):
            if cur_tris > 2200:
                ratio = min(1.0, 2200.0 / cur_tris)
        elif any(lower.startswith(p) for p in ("wall_", "floor_", "ceiling_", "ext_")):
            ratio = 1.0
        elif cur_tris > 1100:
            ratio = min(1.0, 1000.0 / cur_tris)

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
            decimated_count += 1
        except Exception as exc:
            print(f"[export_hub_glb] WARN: decimate failed on {obj.name}: {exc}", flush=True)
            if mod.name in obj.modifiers:
                obj.modifiers.remove(mod)

    bpy.ops.object.select_all(action="DESELECT")
    total_after = sum(_mesh_tris(o) for o in bpy.data.objects if o.type == "MESH" and not o.hide_render)
    print(f"[export_hub_glb] Modifiers baked={converted}, decimated={decimated_count}, TRIS_AFTER={total_after}", flush=True)
    return total_after


def _ensure_box_uv(obj, uv_name="UVMap", uv_scale=1.0):
    mesh = obj.data
    if len(mesh.uv_layers) == 0:
        uv_layer = mesh.uv_layers.new(name=uv_name)
    else:
        uv_layer = mesh.uv_layers[0]
        return uv_layer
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


def _make_single_user_for_objects(objs):
    seen = set()
    cloned = 0
    for obj in objs:
        if obj.data.name in seen or obj.data.users > 1:
            if obj.data.name in seen:
                obj.data = obj.data.copy()
                cloned += 1
            elif obj.data.users > 1:
                obj.data = obj.data.copy()
                cloned += 1
        seen.add(obj.data.name)
    return cloned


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
    if len(obj.data.polygons) == 0:
        return True
    return False


def _linear_to_srgb(arr):
    c = np.clip(arr, 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1.0 / 2.4) - 0.055)


def _srgb_to_linear(arr):
    c = np.clip(arr, 0.0, 1.0)
    return np.where(c <= 0.04045, c / 12.92, np.power((c + 0.055) / 1.055, 2.4))


def _save_rgba_webp(rgba_srgb, out_path, quality=84):
    """Save HxWx4 sRGB float [0..1] array as WebP using Blender's image writer (falls back to PNG+sharp)."""
    h, w, _ = rgba_srgb.shape
    tmp_name = "_HubTmpExportImg"
    old = bpy.data.images.get(tmp_name)
    if old is not None:
        bpy.data.images.remove(old)
    img = bpy.data.images.new(name=tmp_name, width=w, height=h, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    # Blender pixel buffer is bottom-up
    buf = np.ones((h, w, 4), dtype=np.float32)
    buf[:, :, :3] = np.clip(rgba_srgb[:, :, :3], 0.0, 1.0)
    img.pixels.foreach_set(buf.ravel())
    img.update()

    saved_webp = False
    scene = bpy.context.scene
    prev_fmt = scene.render.image_settings.file_format
    prev_q = scene.render.image_settings.quality
    try:
        img.filepath_raw = out_path
        img.file_format = "WEBP"
        try:
            scene.render.image_settings.file_format = "WEBP"
            scene.render.image_settings.quality = int(quality)
            img.save_render(out_path, scene=scene)
            saved_webp = os.path.isfile(out_path) and os.path.getsize(out_path) > 0
        except Exception:
            img.save()
            saved_webp = os.path.isfile(out_path) and os.path.getsize(out_path) > 0
    except Exception as exc:
        print(f"[export_hub_glb] WARN: direct WEBP save failed for {out_path}: {exc}", flush=True)
    finally:
        scene.render.image_settings.file_format = prev_fmt
        scene.render.image_settings.quality = prev_q

    if not saved_webp:
        tmp_png = out_path + ".tmp.png"
        img.filepath_raw = tmp_png
        img.file_format = "PNG"
        img.save()
        node = shutil.which("node")
        if node:
            js = (
                "import('sharp').then(async ({default:s}) => {"
                f"await s({tmp_png!r}).webp({{quality:{int(quality)},effort:5}}).toFile({out_path!r});"
                "})"
            )
            res = subprocess.run([node, "-e", js], capture_output=True, text=True)
            if res.returncode == 0 and os.path.isfile(out_path):
                os.remove(tmp_png)
                saved_webp = True
        if not saved_webp:
            raise RuntimeError(f"Failed to encode WebP: {out_path}")

    bpy.data.images.remove(img)
    return os.path.getsize(out_path)


def _save_lm_image_via_sharp_or_blender(lin_rgba, out_path, quality=84):
    """Encode linear irradiance HxWx4 array (Blender bottom-up) scaled by LM_SCALE into sRGB WebP."""
    h, w, _ = lin_rgba.shape
    rgb_lin = np.nan_to_num(lin_rgba[:, :, :3], nan=0.0, posinf=LM_SCALE, neginf=0.0)
    rgb_scaled = np.clip(rgb_lin / LM_SCALE, 0.0, 1.0)
    rgb_srgb = _linear_to_srgb(rgb_scaled)

    # Save via PNG + Blender WEBP / sharp, preserving exact sRGB values without view-transform!
    tmp_name = "_HubTmpBakeOut"
    old = bpy.data.images.get(tmp_name)
    if old is not None:
        bpy.data.images.remove(old)
    img = bpy.data.images.new(name=tmp_name, width=w, height=h, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "Non-Color"
    buf = np.ones((h, w, 4), dtype=np.float32)
    buf[:, :, :3] = np.clip(rgb_srgb, 0.0, 1.0)
    img.pixels.foreach_set(buf.ravel())
    img.update()

    tmp_png = out_path + ".tmp.png"
    img.filepath_raw = tmp_png
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)

    # Prefer sharp for clean high-efficiency WebP encoding; fall back to PIL or Blender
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

    # Fallback: Blender raw image.save() as WEBP (no AgX view transform)
    tmp_img = bpy.data.images.load(tmp_png, check_existing=False)
    tmp_img.filepath_raw = out_path
    tmp_img.file_format = "WEBP"
    tmp_img.save()
    bpy.data.images.remove(tmp_img)
    if os.path.isfile(tmp_png):
        os.remove(tmp_png)
    return os.path.getsize(out_path)


def _bake_lightmap_group(scene, group_name, objs, lm_size, lm_samples, out_path):
    """Unwrap all objects in group onto UVMap_LM (index 1) and bake Cycles direct+indirect diffuse irradiance."""
    if not objs:
        print(f"[export_hub_glb] WARN: lightmap group '{group_name}' has 0 objects", flush=True)
        return 0
    t0 = time.time()
    cloned = _make_single_user_for_objects(objs)
    print(f"[export_hub_glb] Baking group '{group_name}': {len(objs)} objs (cloned {cloned} shared meshes), {lm_size}px @ {lm_samples}s", flush=True)

    # Ensure UVMap (index 0) and UVMap_LM (index 1) exist cleanly on every object
    for obj in objs:
        _ensure_box_uv(obj, "UVMap", 1.0)
        uv_layers = obj.data.uv_layers
        # Keep existing first UV map active_render=True for diffuse textures
        uv0 = uv_layers[0]
        uv0.active_render = True
        lm_uv = uv_layers.get("UVMap_LM")
        if lm_uv is None:
            lm_uv = uv_layers.new(name="UVMap_LM")
        # Ensure UVMap_LM is at index 1 if more than 2 existed (rare)
        uv_layers.active = lm_uv
        obj["lightmapGroup"] = group_name

    # Multi-object Edit Mode smart project + island pack for zero overlaps across the atlas
    t_uv = time.time()
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=0.006, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    try:
        bpy.ops.uv.pack_islands(margin=0.005, rotate=True)
    except TypeError:
        bpy.ops.uv.pack_islands(margin=0.005)
    bpy.ops.object.mode_set(mode="OBJECT")
    print(f"[export_hub_glb] UV unwrap+pack '{group_name}' done in {time.time() - t_uv:.1f}s", flush=True)

    # Create ONE joined temporary world-space duplicate so Cycles bakes & denoises ONCE instead of N times!
    t_join = time.time()
    temp_copies = []
    saved_hide = []
    for obj in objs:
        saved_hide.append((obj, obj.hide_render))
        dup_mesh = obj.data.copy()
        # Normalize UV names on duplicate strictly to UV0 / UVMap_LM so join() never splits UVs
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
    if "UV0" in joined_obj.data.uv_layers:
        joined_obj.data.uv_layers["UV0"].active_render = True
    if "UVMap_LM" in joined_obj.data.uv_layers:
        joined_obj.data.uv_layers["UVMap_LM"].active = True
    print(f"[export_hub_glb] Joined temp bake mesh '{group_name}' ({_mesh_tris(joined_obj)} tris) in {time.time() - t_join:.1f}s", flush=True)

    # Ensure float bake image exists
    bake_img_name = f"LM_{group_name}_Bake"
    old_img = bpy.data.images.get(bake_img_name)
    if old_img is not None:
        bpy.data.images.remove(old_img)
    bake_img = bpy.data.images.new(name=bake_img_name, width=lm_size, height=lm_size, alpha=False, float_buffer=True)
    bake_img.colorspace_settings.name = "Non-Color"
    bake_img.pixels.foreach_set(np.zeros((lm_size * lm_size * 4,), dtype=np.float32))

    # Inject temporary unlinked active bake image node into every material used by this group
    mats = set()
    for slot in joined_obj.material_slots:
        if slot.material is not None and slot.material.node_tree is not None:
            mats.add(slot.material)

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

    # Cycles bake settings: direct + indirect irradiance WITHOUT surface color!
    cy = scene.cycles
    cy.samples = int(lm_samples)
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.03
    cy.use_denoising = True
    try:
        cy.denoiser = "OPENIMAGEDENOISE"
        cy.denoising_input_passes = "RGB_ALBEDO_NORMAL"
        cy.denoising_prefilter = "ACCURATE"
    except Exception:
        pass
    cy.max_bounces = 6
    cy.diffuse_bounces = 4
    cy.glossy_bounces = 3
    cy.sample_clamp_indirect = 6.0

    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = False
    scene.render.bake.use_clear = True
    scene.render.bake.margin = 8
    scene.render.bake.margin_type = "EXTEND"

    # Single-object bake = 1 BVH pass + 1 OIDN denoise pass!
    t_bake = time.time()
    bpy.ops.object.select_all(action="DESELECT")
    joined_obj.select_set(True)
    bpy.context.view_layer.objects.active = joined_obj
    try:
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True, margin=8)
    finally:
        # Always restore original visibility and remove temp joined copy
        for obj, prev_h in saved_hide:
            obj.hide_render = prev_h
        joined_mesh = joined_obj.data
        bpy.data.objects.remove(joined_obj, do_unlink=True)
        if joined_mesh and joined_mesh.users == 0:
            bpy.data.meshes.remove(joined_mesh)
    print(f"[export_hub_glb] Cycles bake '{group_name}' finished in {time.time() - t_bake:.1f}s", flush=True)

    # Read linear irradiance pixels
    px = np.empty(lm_size * lm_size * 4, dtype=np.float32)
    bake_img.pixels.foreach_get(px)
    px = px.reshape((lm_size, lm_size, 4))

    # Diagnostic stats
    lum = px[:, :, 0] * 0.2126 + px[:, :, 1] * 0.7152 + px[:, :, 2] * 0.0722
    nonzero = lum[lum > 1e-4]
    p50 = float(np.percentile(nonzero, 50)) if nonzero.size else 0.0
    p95 = float(np.percentile(nonzero, 95)) if nonzero.size else 0.0
    cov = float(nonzero.size) / max(1, lum.size) * 100.0
    print(f"[export_hub_glb] Bake '{group_name}' stats: coverage={cov:.1f}% p50={p50:.3f} p95={p95:.3f} max={float(lum.max()):.3f}", flush=True)

    fsize = _save_lm_image_via_sharp_or_blender(px, out_path, quality=84)

    # Remove temp bake nodes & image, restore UVMap as active + active_render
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


def _export_sunset_env(scene, out_path, width=512, height=256):
    """Export compact sRGB equirectangular sunset environment map from the world HDRI."""
    env_img = None
    if scene.world and scene.world.use_nodes and scene.world.node_tree:
        for n in scene.world.node_tree.nodes:
            if n.type == "TEX_ENVIRONMENT" and n.image is not None:
                env_img = n.image
                break
    if env_img is None:
        # Procedural warm golden sunset fallback gradient
        yy = np.linspace(0.0, 1.0, height, dtype=np.float32)[:, None]
        top = np.array([0.26, 0.34, 0.56], dtype=np.float32)
        hor = np.array([0.96, 0.66, 0.38], dtype=np.float32)
        bot = np.array([0.16, 0.12, 0.10], dtype=np.float32)
        rgb = np.where(yy[:, :, None] > 0.48, hor + (top - hor) * np.clip((yy[:, :, None] - 0.48) / 0.52, 0.0, 1.0), bot + (hor - bot) * np.clip(yy[:, :, None] / 0.48, 0.0, 1.0))
        rgb = np.repeat(rgb, width, axis=1)
        rgba = np.ones((height, width, 4), dtype=np.float32)
        rgba[:, :, :3] = rgb
    else:
        sw, sh = env_img.size[0], env_img.size[1]
        tmp_copy = env_img.copy()
        tmp_copy.scale(width, height)
        px = np.empty(width * height * 4, dtype=np.float32)
        tmp_copy.pixels.foreach_get(px)
        bpy.data.images.remove(tmp_copy)
        px = px.reshape((height, width, 4))
        rgb_lin = np.nan_to_num(px[:, :, :3], nan=0.0, posinf=4.0, neginf=0.0)
        # Gentle Reinhard exposure tone-map for crisp LDR PMREM reflections
        rgb_exp = np.maximum(rgb_lin, 0.0) * 0.85
        rgb_tm = rgb_exp / (1.0 + rgb_exp * 0.55)
        rgb_srgb = _linear_to_srgb(rgb_tm)
        rgba = np.ones((height, width, 4), dtype=np.float32)
        rgba[:, :, :3] = np.clip(rgb_srgb, 0.0, 1.0)
        print(f"[export_hub_glb] Sunset env from '{env_img.name}' ({sw}x{sh} -> {width}x{height})", flush=True)

    return _save_srgb_array_webp(rgba, out_path, quality=82)


def _save_srgb_array_webp(rgba_srgb, out_path, quality=82):
    h, w, _ = rgba_srgb.shape
    tmp_name = "_HubTmpEnvOut"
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

    node = shutil.which("node")
    if node:
        repo_root = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", ".."))
        js = (
            "import('sharp').then(async ({default:s}) => {"
            f"await s({tmp_png!r}).webp({{quality:{int(quality)},effort:5}}).toFile({out_path!r});"
            "})"
        )
        res = subprocess.run([node, "-e", js], cwd=repo_root, capture_output=True, text=True)
        if res.returncode == 0 and os.path.isfile(out_path) and os.path.getsize(out_path) > 0:
            os.remove(tmp_png)
            return os.path.getsize(out_path)
    tmp_img = bpy.data.images.load(tmp_png, check_existing=False)
    tmp_img.filepath_raw = out_path
    tmp_img.file_format = "WEBP"
    tmp_img.save()
    bpy.data.images.remove(tmp_img)
    if os.path.isfile(tmp_png):
        os.remove(tmp_png)
    return os.path.getsize(out_path)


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


def _make_packed_srgb_image(name, rgba_srgb):
    old = bpy.data.images.get(name)
    if old is not None:
        bpy.data.images.remove(old)
    h, w, _ = rgba_srgb.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(np.clip(rgba_srgb, 0.0, 1.0).astype(np.float32).ravel())
    img.update()
    try:
        img.pack()
    except Exception:
        pass
    return img


def _eval_color_socket_constant(sock, depth=0):
    """Best-effort constant RGBA evaluation for procedural Blender color chains (Noise/ValToRGB/Mix)."""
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
        bt = getattr(src, "blend_type", "MIX")
        if bt == "MULTIPLY":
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
        if inp.is_linked and inp.name in ("Color", "A", "B", "Fac"):
            if n.type == "MIX" and inp.name == "B":
                continue
            found = _find_upstream_tex_image(inp, depth + 1)
            if found is not None:
                return found
    return None


def _eval_color_chain_on_image(sock, base_lin_rgb):
    """Apply Mix(MULTIPLY/MIX), HueSat, and ColorRamp nodes from materials.py cleanly in linear space."""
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
        out = lum + (col - lum) * sat
        return np.clip(out * val, 0.0, 1.0)
    if n.type == "VALTORGB":
        inp_sock = n.inputs.get("Fac")
        if inp_sock and inp_sock.is_linked and inp_sock.links[0].from_node.type == "RGBTOBW":
            bw = base_lin_rgb[:, :, 0] * 0.2126 + base_lin_rgb[:, :, 1] * 0.7152 + base_lin_rgb[:, :, 2] * 0.0722
        else:
            bw = base_lin_rgb[:, :, 0] * 0.2126 + base_lin_rgb[:, :, 1] * 0.7152 + base_lin_rgb[:, :, 2] * 0.0722
        els = sorted(n.color_ramp.elements, key=lambda e: e.position)
        pos = np.array([float(e.position) for e in els], dtype=np.float32)
        out = np.empty_like(base_lin_rgb)
        for ch in range(3):
            vals = np.array([float(e.color[ch]) for e in els], dtype=np.float32)
            out[:, :, ch] = np.interp(bw, pos, vals)
        return np.clip(out, 0.0, 1.0)
    if n.type == "MIX" and getattr(n, "data_type", "") == "RGBA":
        a_sock = n.inputs.get("A")
        b_sock = n.inputs.get("B")
        f_sock = n.inputs.get("Factor")
        fac = float(f_sock.default_value) if (f_sock and not f_sock.is_linked) else 0.85
        a_img = _eval_color_chain_on_image(a_sock, base_lin_rgb) if (a_sock and a_sock.is_linked) else np.array(a_sock.default_value[:3], dtype=np.float32)[None, None, :]
        b_img = _eval_color_chain_on_image(b_sock, base_lin_rgb) if (b_sock and b_sock.is_linked) else np.array(b_sock.default_value[:3], dtype=np.float32)[None, None, :]
        bt = getattr(n, "blend_type", "MIX")
        if bt == "MULTIPLY":
            return np.clip(a_img * (1.0 - fac) + (a_img * b_img) * fac, 0.0, 1.0)
        return np.clip(a_img * (1.0 - fac) + b_img * fac, 0.0, 1.0)
    return base_lin_rgb


def _extract_uv_scale(tex_node):
    if tex_node is None:
        return None
    vec = tex_node.inputs.get("Vector")
    if vec and vec.is_linked and vec.links[0].from_node.type == "MAPPING":
        mp = vec.links[0].from_node
        sc = mp.inputs.get("Scale")
        if sc is not None:
            return tuple(float(x) for x in sc.default_value)
    return None


def _scale_image_inplace(img, max_dim):
    w, h = img.size[0], img.size[1]
    if w <= 0 or h <= 0 or max(w, h) <= max_dim:
        return
    scale = float(max_dim) / float(max(w, h))
    nw = max(4, int(round(w * scale)))
    nh = max(4, int(round(h * scale)))
    try:
        img.scale(nw, nh)
    except Exception as exc:
        print(f"[export_hub_glb] WARN: could not resize '{img.name}': {exc}", flush=True)


def _deduplicate_identical_images():
    """Deduplicate identical packed images (same dims + pixel SHA256) without ever merging distinct images."""
    canonical = {}
    remapped = {}
    saved = 0
    for img in list(bpy.data.images):
        if img.users == 0 or img.source != "FILE":
            continue
        w, h = img.size[0], img.size[1]
        if w <= 0 or h <= 0:
            continue
        try:
            # Sample full pixels via hash for exact equality check (fast for <=1k images)
            px = np.empty(w * h * 4, dtype=np.float32)
            img.pixels.foreach_get(px)
            digest = hashlib.sha1(px[:: max(1, (w * h * 4) // 4096)].tobytes()).hexdigest()
            full_digest = hashlib.sha1(px.tobytes()).hexdigest()
            key = (w, h, digest, full_digest)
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
        print(f"[export_hub_glb] Deduplicated {saved} identical images", flush=True)


def _merge_static_group(scene, group_name, objs, lightmap_group=None):
    """Join static meshes into a single draw-efficient multi-material mesh after bake & material flattening."""
    valid = [o for o in objs if o is not None and o.type == "MESH" and not o.hide_render and o.name in bpy.data.objects and len(o.data.polygons) > 0]
    if len(valid) <= 1:
        return valid
    t0 = time.time()
    # Keep object world transforms cleanly while removing parents & normalizing UV layer names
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
            # Strip extra UV layers on non-lightmapped plants so join() stays clean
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
    if len(merged.data.uv_layers) >= 1:
        merged.data.uv_layers[0].active_render = True
        merged.data.uv_layers[0].active = True
    if lightmap_group is not None:
        merged["lightmapGroup"] = lightmap_group
    else:
        if "lightmapGroup" in merged:
            del merged["lightmapGroup"]
    # Move merged object into scene root collection so it exports cleanly
    if merged.name not in scene.collection.objects:
        for col in list(merged.users_collection):
            col.objects.unlink(merged)
        scene.collection.objects.link(merged)
    print(f"[export_hub_glb] Merged {len(valid)} objs -> {group_name} ({len(merged.material_slots)} mats, {_mesh_tris(merged)} tris) in {time.time() - t0:.1f}s", flush=True)
    return [merged]


def _simplify_materials_for_gltf(tex_max=512):
    """Flatten complex Blender shader nodes into crisp glTF-native Principled BSDF graphs AFTER baking."""
    # Downscale raw images first (keeping hero textures up to 1024px)
    resized_imgs = set()
    used_mats = {
        slot.material
        for obj in bpy.data.objects
        if obj.type == "MESH" and not obj.hide_render
        for slot in obj.material_slots
        if slot.material is not None
    }

    for mat in sorted(used_mats, key=lambda m: m.name):
        if not mat.use_nodes or not mat.node_tree:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        out = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None)
        if bsdf is None or out is None:
            continue

        # Capture existing scalar properties before rebuilding minimal glTF node graph
        rough_val = float(bsdf.inputs["Roughness"].default_value) if "Roughness" in bsdf.inputs else 0.6
        metal_val = float(bsdf.inputs["Metallic"].default_value) if "Metallic" in bsdf.inputs else 0.0
        em_col = tuple(float(x) for x in bsdf.inputs["Emission Color"].default_value[:4]) if "Emission Color" in bsdf.inputs else (0.0, 0.0, 0.0, 1.0)
        em_str = float(bsdf.inputs["Emission Strength"].default_value) if "Emission Strength" in bsdf.inputs else 0.0
        em_linked = bool(bsdf.inputs["Emission Color"].is_linked) if "Emission Color" in bsdf.inputs else False
        # Avoid Poly Haven unused default Emission Strength=1.0 blowing out dark leaves/pots!
        if not em_linked and em_col[0] < 0.02 and em_col[1] < 0.02 and em_col[2] < 0.02:
            em_str = 0.0

        bc_sock = bsdf.inputs.get("Base Color")
        const_bc = tuple(float(x) for x in bc_sock.default_value[:4]) if bc_sock is not None else (0.7, 0.7, 0.7, 1.0)
        alpha_val = float(bsdf.inputs["Alpha"].default_value) if "Alpha" in bsdf.inputs else 1.0
        if mat.name == "Mat_ClearAcrylic":
            alpha_val = 0.24
        elif mat.name == "Mat_MagnifierGlass":
            alpha_val = 0.34
        elif mat.name == "Mat_MirrorGlass":
            metal_val = 1.0
            rough_val = 0.04
            alpha_val = 1.0

        # Ensure Principled BSDF is directly connected to Output (fix MixShader translucent foliage / acrylic)
        if out.inputs["Surface"].is_linked and out.inputs["Surface"].links[0].from_node != bsdf:
            for lk in list(out.inputs["Surface"].links):
                nt.links.remove(lk)
            nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        # Handle Base Color
        if bc_sock is not None and bc_sock.is_linked:
            src_node = bc_sock.links[0].from_node
            tex_node = _find_upstream_tex_image(bc_sock)
            if src_node.type == "TEX_IMAGE" and src_node.image is not None:
                img = src_node.image
                target_max = 1024 if _is_hero_image(img.name) else tex_max
                if img.name not in resized_imgs:
                    _scale_image_inplace(img, target_max)
                    resized_imgs.add(img.name)
            elif tex_node is not None and tex_node.image is not None:
                img = tex_node.image
                uv_scale = _extract_uv_scale(tex_node)
                target_max = 1024 if (_is_hero_image(img.name) or "wallpaper" in mat.name.lower() or "herringbone" in mat.name.lower()) else tex_max
                raw_rgba = _read_image_np(img, max_dim=target_max)
                if raw_rgba is not None:
                    # Convert to linear if image is sRGB before evaluating Blender linear math nodes
                    if img.colorspace_settings.name == "sRGB":
                        lin_rgb = _srgb_to_linear(raw_rgba[:, :, :3])
                    else:
                        lin_rgb = raw_rgba[:, :, :3]
                    baked_lin = _eval_color_chain_on_image(bc_sock, lin_rgb)
                    baked_srgb = _linear_to_srgb(baked_lin)
                    out_rgba = np.ones_like(raw_rgba)
                    out_rgba[:, :, :3] = baked_srgb
                    out_rgba[:, :, 3] = raw_rgba[:, :, 3]
                    flat_img = _make_packed_srgb_image(f"GLTF_BC_{mat.name}", out_rgba)
                    resized_imgs.add(flat_img.name)
                    new_tex = nt.nodes.new("ShaderNodeTexImage")
                    new_tex.image = flat_img
                    new_tex.extension = tex_node.extension
                    if uv_scale is not None:
                        tc = nt.nodes.new("ShaderNodeTexCoord")
                        mp = nt.nodes.new("ShaderNodeMapping")
                        mp.inputs["Scale"].default_value = uv_scale
                        nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])
                        nt.links.new(mp.outputs["Vector"], new_tex.inputs["Vector"])
                    for lk in list(bc_sock.links):
                        nt.links.remove(lk)
                    nt.links.new(new_tex.outputs["Color"], bc_sock)
                else:
                    c_avg = _eval_color_socket_constant(bc_sock)
                    for lk in list(bc_sock.links):
                        nt.links.remove(lk)
                    bc_sock.default_value = c_avg
            else:
                # Procedural noise/color mix -> evaluate constant average color cleanly
                c_avg = _eval_color_socket_constant(bc_sock)
                for lk in list(bc_sock.links):
                    nt.links.remove(lk)
                bc_sock.default_value = c_avg
        elif bc_sock is not None:
            bc_sock.default_value = const_bc

        # Handle Alpha for botanical cutout leaves (glTF MASK)
        alpha_sock = bsdf.inputs.get("Alpha")
        if mat.name == "Mat_LeafCannabisAlpha" and bc_sock is not None and bc_sock.is_linked:
            bc_tex = bc_sock.links[0].from_node
            if bc_tex.type == "TEX_IMAGE" and alpha_sock is not None:
                for lk in list(alpha_sock.links):
                    nt.links.remove(lk)
                nt.links.new(bc_tex.outputs["Alpha"], alpha_sock)
                mat.use_backface_culling = False
                if hasattr(mat, "blend_method"):
                    try:
                        mat.blend_method = "CLIP"
                        mat.alpha_threshold = 0.45
                    except Exception:
                        pass
                rough_val = 0.46
        elif alpha_sock is not None and alpha_sock.is_linked:
            a_tex = _find_upstream_tex_image(alpha_sock)
            if a_tex is not None and a_tex.image is not None:
                if a_tex.image.name not in resized_imgs:
                    _scale_image_inplace(a_tex.image, tex_max)
                    resized_imgs.add(a_tex.image.name)
                mat.use_backface_culling = False
                if hasattr(mat, "blend_method"):
                    try:
                        mat.blend_method = "CLIP"
                        mat.alpha_threshold = 0.4
                    except Exception:
                        pass
            else:
                for lk in list(alpha_sock.links):
                    nt.links.remove(lk)
                alpha_sock.default_value = alpha_val
        elif alpha_sock is not None and alpha_val < 0.99:
            alpha_sock.default_value = alpha_val
            if hasattr(mat, "blend_method"):
                try:
                    mat.blend_method = "BLEND"
                except Exception:
                    pass

        # Downscale linked Normal / Roughness / Metallic maps cleanly, drop procedural bump-only noise
        for sock_name in ("Normal", "Roughness", "Metallic"):
            sock = bsdf.inputs.get(sock_name)
            if sock is None or not sock.is_linked:
                continue
            src = sock.links[0].from_node
            if sock_name == "Normal" and src.type == "BUMP":
                for lk in list(sock.links):
                    nt.links.remove(lk)
                continue
            if sock_name == "Roughness" and src.type == "MAP_RANGE":
                # Keep simple scalar roughness (lightmap + env handle shading cleanly; saves huge GLB bytes)
                for lk in list(sock.links):
                    nt.links.remove(lk)
                bsdf.inputs["Roughness"].default_value = float(src.inputs["To Min"].default_value) * 0.5 + float(src.inputs["To Max"].default_value) * 0.5
                continue
            tx = _find_upstream_tex_image(sock)
            if tx is not None and tx.image is not None:
                if tx.image.name not in resized_imgs:
                    cap = 256 if "candle" in tx.image.name.lower() else min(tex_max, 512)
                    _scale_image_inplace(tx.image, cap)
                    resized_imgs.add(tx.image.name)
            else:
                for lk in list(sock.links):
                    nt.links.remove(lk)

        # Restore clamped scalar properties
        if "Roughness" in bsdf.inputs and not bsdf.inputs["Roughness"].is_linked:
            bsdf.inputs["Roughness"].default_value = rough_val
        if "Metallic" in bsdf.inputs and not bsdf.inputs["Metallic"].is_linked:
            bsdf.inputs["Metallic"].default_value = metal_val
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = min(em_str, 4.0)
        if "Emission Color" in bsdf.inputs and not em_linked and em_str > 0.0:
            bsdf.inputs["Emission Color"].default_value = em_col

        # Drop Poly Haven emission image links that aren't true lights
        if mat.name.startswith(("potted_plant", "calathea", "fern", "pachira", "anthurium", "wicker", "ceramic_vase", "throw_pillows")):
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = 0.0
            if "Emission Color" in bsdf.inputs and bsdf.inputs["Emission Color"].is_linked:
                for lk in list(bsdf.inputs["Emission Color"].links):
                    nt.links.remove(lk)

    print(f"[export_hub_glb] Simplified {len(used_mats)} materials for glTF ({len(resized_imgs)} textures processed)", flush=True)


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

    # 1) Optimize geometry (original materials & lights untouched for Cycles bake!)
    total_tris = _bake_modifiers_and_decimate(scene)

    # 2) Partition static meshes into arch / furn lightmap groups
    dynamic_names = _collect_subtree_names(DYNAMIC_ROOT_NAMES)
    arch_objs, furn_objs = [], []
    for obj in bpy.data.objects:
        if _is_skip_lm_object(obj, dynamic_names):
            continue
        cname = _collection_name_of(obj)
        if cname == "Architecture":
            arch_objs.append(obj)
        elif cname in ("Furniture", "Props"):
            furn_objs.append(obj)

    lm_arch_path = os.path.join(out_dir, "hub-lm-arch.webp")
    lm_furn_path = os.path.join(out_dir, "hub-lm-furn.webp")
    lm_arch_bytes = lm_furn_bytes = 0
    if not args.skip_bake:
        lm_arch_bytes = _bake_lightmap_group(scene, "arch", arch_objs, args.lm_size, args.lm_samples, lm_arch_path)
        lm_furn_bytes = _bake_lightmap_group(scene, "furn", furn_objs, args.lm_size, args.lm_samples, lm_furn_path)
    else:
        print("[export_hub_glb] Skipping Cycles bake (--skip-bake)", flush=True)

    # 3) Export compact sunset HDRI environment BEFORE modifying world/materials
    env_path = os.path.join(out_dir, "hub-env-sunset.webp")
    env_bytes = _export_sunset_env(scene, env_path, width=512, height=256)

    # 4) Deduplicate images, flatten materials for glTF, merge static meshes per group & create anchor empties
    _deduplicate_identical_images()
    _simplify_materials_for_gltf(tex_max=args.tex_max)
    plant_objs = [
        obj for obj in list(bpy.data.objects)
        if obj.type == "MESH" and not obj.hide_render and _collection_name_of(obj) == "Plants" and obj.name not in dynamic_names
    ]
    _merge_static_group(scene, "Static_Arch_Merged", arch_objs, lightmap_group="arch")
    _merge_static_group(scene, "Static_Furn_Merged", furn_objs, lightmap_group="furn")
    _merge_static_group(scene, "Static_Plants_Merged", plant_objs, lightmap_group=None)
    _create_hub_anchors(scene)

    # 5) Select only exportable objects (exclude cameras & lights)
    bpy.ops.object.select_all(action="DESELECT")
    mesh_count = 0
    for obj in bpy.data.objects:
        if obj.type in ("MESH", "EMPTY") and not obj.hide_render:
            obj.select_set(True)
            if obj.type == "MESH":
                mesh_count += 1

    # Verify required nodes exist
    expected_nodes = (
        list(DYNAMIC_ROOT_NAMES)
        + ["Turntable_Platter", "Bookshelf_Root"]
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
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_extras=True,
        export_apply=False,
        export_animations=False,
        export_unused_images=False,
        export_lights=False,
        export_cameras=False,
    )

    glb_bytes = os.path.getsize(glb_path)
    total_mb = (glb_bytes + lm_arch_bytes + lm_furn_bytes + env_bytes) / 1048576.0
    print(
        f"[export_hub_glb] DONE in {time.time() - t_start:.1f}s | "
        f"GLB_MB={glb_bytes / 1048576.0:.2f} | "
        f"LM_ARCH_KB={lm_arch_bytes / 1024.0:.1f} | "
        f"LM_FURN_KB={lm_furn_bytes / 1024.0:.1f} | "
        f"ENV_KB={env_bytes / 1024.0:.1f} | "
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
