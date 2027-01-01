"""Cached Poly Haven CC0 asset & PBR texture loader (100% path-free)."""

import json
import os
import urllib.error
import urllib.request
import bpy
from mathutils import Vector

_USER_AGENT = "WimmelbuchStudio/1.0"
_API_BASE = "https://api.polyhaven.com/files/"

CURATED_DECOR_MODELS = (
    "anthurium_botany_01",
    "binder_notebook",
    "brass_candleholders",
    "calathea_orbifolia_01",
    "Camera_01",
    "carved_wooden_plate",
    "ceramic_vase_01",
    "ceramic_vase_03",
    "ceramic_vase_04",
    "fern_02",
    "mantel_clock_01",
    "pachira_aquatica_01",
    "potted_plant_01",
    "potted_plant_02",
    "potted_plant_04",
    "round_spectacles",
    "standing_picture_frame_01",
    "standing_picture_frame_02",
    "stationery_supplies",
    "tea_set_01",
    "throw_pillows_01",
    "vintage_electric_kettle",
    "wicker_basket_01",
    "wicker_basket_02",
)


def resolve_model_path(polyhaven_cache, asset_id, res="1k"):
    if not polyhaven_cache:
        return None
    p = os.path.join(polyhaven_cache, "models", asset_id, f"{asset_id}_{res}.blend")
    return p if os.path.isfile(p) else None


def ensure_curated_room_models(cache_dir, res="1k"):
    """Idempotently cache all curated CC0 Poly Haven decor models (0 EUR, skips existing)."""
    ok, failed = [], []
    for asset_id in CURATED_DECOR_MODELS:
        expected = os.path.join(cache_dir, "models", asset_id, f"{asset_id}_{res}.blend")
        if os.path.isfile(expected) and os.path.getsize(expected) > 0:
            ok.append(asset_id)
            continue
        try:
            ensure_polyhaven_model(asset_id, cache_dir, res=res)
            ok.append(asset_id)
            print(f"[polyhaven] Cached {asset_id} ({res})", flush=True)
        except Exception as exc:
            failed.append((asset_id, str(exc)))
            print(f"[polyhaven] WARN: Failed {asset_id}: {exc}", flush=True)
    return ok, failed


def _http_get_json(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": _USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _download_file(url, dest_path, timeout=90):
    if os.path.isfile(dest_path) and os.path.getsize(dest_path) > 0:
        return dest_path
    os.makedirs(os.path.dirname(os.path.abspath(dest_path)), exist_ok=True)
    tmp_path = dest_path + ".part"
    req = urllib.request.Request(url, headers={"User-Agent": _USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        with open(tmp_path, "wb") as fh:
            while True:
                chunk = resp.read(1024 * 256)
                if not chunk:
                    break
                fh.write(chunk)
    os.replace(tmp_path, dest_path)
    return dest_path


def ensure_polyhaven_texture(asset_id, cache_dir, res="1k"):
    """Download Diffuse, nor_gl, and Rough PBR maps into cache_dir/textures/<asset_id>/."""
    out_dir = os.path.join(cache_dir, "textures", asset_id)
    meta = _http_get_json(_API_BASE + asset_id)
    result = {}
    channel_map = {"diff": "Diffuse", "nor_gl": "nor_gl", "rough": "Rough"}
    for key, api_key in channel_map.items():
        node = meta.get(api_key, {}).get(res, {})
        fmt_entry = node.get("jpg") or node.get("png")
        if not fmt_entry or not fmt_entry.get("url"):
            continue
        ext = "jpg" if "jpg" in node and node["jpg"].get("url") else "png"
        fname = f"{asset_id}_{key}_{res}.{ext}"
        result[key] = _download_file(fmt_entry["url"], os.path.join(out_dir, fname))
    if "diff" not in result:
        raise RuntimeError(f"Poly Haven texture '{asset_id}' missing Diffuse ({res}).")
    return result


def ensure_polyhaven_model(asset_id, cache_dir, res="1k"):
    """Download a Poly Haven .blend model and all its relative texture includes."""
    out_dir = os.path.join(cache_dir, "models", asset_id)
    blend_path = os.path.join(out_dir, f"{asset_id}_{res}.blend")
    meta = _http_get_json(_API_BASE + asset_id)
    blend_info = meta.get("blend", {}).get(res, {}).get("blend")
    if not blend_info or not blend_info.get("url"):
        raise RuntimeError(f"Poly Haven model '{asset_id}' missing blend ({res}).")
    _download_file(blend_info["url"], blend_path)
    includes = blend_info.get("include") or {}
    for rel_path, info in includes.items():
        url = info.get("url")
        if not url:
            continue
        safe_rel = rel_path.replace("/", os.sep).replace("\\", os.sep)
        _download_file(url, os.path.join(out_dir, safe_rel))
    return blend_path


def ensure_polyhaven_hdri(asset_id, cache_dir, res="2k"):
    """Download a Poly Haven HDRI environment map (hdr preferred, exr fallback)."""
    out_dir = os.path.join(cache_dir, "hdris")
    meta = _http_get_json(_API_BASE + asset_id)
    hdri_node = meta.get("hdri", {}).get(res, {})
    entry = hdri_node.get("hdr") or hdri_node.get("exr")
    if not entry or not entry.get("url"):
        raise RuntimeError(f"Poly Haven HDRI '{asset_id}' missing ({res}).")
    ext = "hdr" if hdri_node.get("hdr", {}).get("url") else "exr"
    return _download_file(entry["url"], os.path.join(out_dir, f"{asset_id}_{res}.{ext}"))


def _apply_material_tint(mat, tint_rgb, tint_fac=0.88):
    if not mat.use_nodes:
        return
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        return
    bc = bsdf.inputs.get("Base Color")
    if bc is None:
        return
    if bc.is_linked:
        src_sock = bc.links[0].from_socket
        nt.links.remove(bc.links[0])
        # Convert texture luminance softly into target tint color (keeps cloth weave!)
        rgb_bw = nt.nodes.new("ShaderNodeRGBToBW")
        rgb_bw.location = (bsdf.location.x - 360, bsdf.location.y + 180)
        nt.links.new(src_sock, rgb_bw.inputs["Color"])
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.location = (bsdf.location.x - 200, bsdf.location.y + 220)
        ramp.color_ramp.elements[0].position = 0.0
        ramp.color_ramp.elements[0].color = (tint_rgb[0] * 0.48, tint_rgb[1] * 0.48, tint_rgb[2] * 0.48, 1.0)
        ramp.color_ramp.elements[1].position = 1.0
        ramp.color_ramp.elements[1].color = (min(1.0, tint_rgb[0] * 1.18), min(1.0, tint_rgb[1] * 1.18), min(1.0, tint_rgb[2] * 1.18), 1.0)
        nt.links.new(rgb_bw.outputs["Val"], ramp.inputs["Fac"])
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.location = (bsdf.location.x - 20, bsdf.location.y + 180)
        mix.inputs["Factor"].default_value = tint_fac
        nt.links.new(src_sock, mix.inputs["A"])
        nt.links.new(ramp.outputs["Color"], mix.inputs["B"])
        nt.links.new(mix.outputs["Result"], bc)
    else:
        bc.default_value = (tint_rgb[0], tint_rgb[1], tint_rgb[2], 1.0)


def _enhance_foliage_materials(objects):
    """Ensure alpha-cutout leaves render cleanly in Cycles with soft warm subsurface scattering."""
    seen = set()
    for obj in objects:
        if obj.type != "MESH":
            continue
        for slot in obj.material_slots:
            mat = slot.material
            if mat is None or mat.name in seen or not mat.use_nodes:
                continue
            seen.add(mat.name)
            lname = mat.name.lower()
            if not any(k in lname for k in ("leaf", "leaves", "foliage", "fern", "frond", "plant", "calathea", "anthurium", "pachira")):
                continue
            bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf is None:
                continue
            ss = bsdf.inputs.get("Subsurface Weight") or bsdf.inputs.get("Subsurface")
            if ss is not None and ss.default_value < 0.08:
                ss.default_value = 0.12
            ss_sc = bsdf.inputs.get("Subsurface Scale")
            if ss_sc is not None:
                ss_sc.default_value = 0.015
            # Check if alpha texture node exists but isn't wired
            a_sock = bsdf.inputs.get("Alpha")
            if a_sock is not None and not a_sock.is_linked:
                for node in mat.node_tree.nodes:
                    if node.type == "TEX_IMAGE" and node.image is not None:
                        iname = node.image.name.lower()
                        if "alpha" in iname or "opacity" in iname:
                            mat.node_tree.links.new(node.outputs["Color"], a_sock)
                            break


def _pack_object_images(objects):
    seen = set()
    for obj in objects:
        if obj.type != "MESH":
            continue
        for slot in obj.material_slots:
            mat = slot.material
            if mat is None or not mat.use_nodes:
                continue
            for node in mat.node_tree.nodes:
                if node.type == "TEX_IMAGE" and node.image is not None and node.image.name not in seen:
                    seen.add(node.image.name)
                    try:
                        if not node.image.packed_file:
                            node.image.pack()
                    except Exception:
                        pass


def _compute_world_bbox(mesh_objects):
    bpy.context.view_layer.update()
    xs, ys, zs = [], [], []
    for obj in mesh_objects:
        mw = obj.matrix_world
        for corner in obj.bound_box:
            wc = mw @ Vector(corner)
            xs.append(wc.x)
            ys.append(wc.y)
            zs.append(wc.z)
    if not xs:
        return Vector((0.0, 0.0, 0.0)), Vector((0.0, 0.0, 0.0))
    return Vector((min(xs), min(ys), min(zs))), Vector((max(xs), max(ys), max(zs)))


def import_polyhaven_model(
    blend_path,
    instance_name,
    col,
    target_height=None,
    location=(0.0, 0.0, 0.0),
    rotation_euler=(0.0, 0.0, 0.0),
    parent=None,
    material_tint=None,
    material_tint_fac=0.88,
    filter_substr=None,
    exclude_substr=None,
):
    """Append objects from a Poly Haven .blend, normalize XY center & min_z=0, scale to target_height."""
    if not blend_path or not os.path.isfile(blend_path):
        raise FileNotFoundError(f"Poly Haven blend not found: {blend_path}")

    skip_prefixes = ("wdg_", "wgt_", "cs_")
    with bpy.data.libraries.load(blend_path, link=False) as (data_from, data_to):
        want = []
        for oname in data_from.objects:
            if oname.lower().startswith(skip_prefixes):
                continue
            if filter_substr and filter_substr.lower() not in oname.lower():
                continue
            if exclude_substr and exclude_substr.lower() in oname.lower():
                continue
            want.append(oname)
        data_to.objects = want

    appended = []
    for obj in data_to.objects:
        if obj is None:
            continue
        if obj.type in ("CAMERA", "LIGHT", "ARMATURE") or obj.hide_render or obj.name.lower().startswith(skip_prefixes):
            bpy.data.objects.remove(obj, do_unlink=True)
            continue
        col.objects.link(obj)
        appended.append(obj)

    if not appended:
        raise RuntimeError(f"No usable objects loaded from {blend_path} (filter={filter_substr})")

    appended_set = set(appended)
    root = bpy.data.objects.new(instance_name, None)
    col.objects.link(root)

    norm = bpy.data.objects.new(instance_name + "_Norm", None)
    norm.parent = root
    col.objects.link(norm)

    for obj in appended:
        if obj.parent is None or obj.parent not in appended_set:
            mw = obj.matrix_world.copy()
            obj.parent = norm
            obj.matrix_parent_inverse = norm.matrix_world.inverted()
            obj.matrix_world = mw

    # Evaluate bounding box in world space (root is at origin with identity rot/scale)
    meshes = [o for o in appended if o.type == "MESH"]
    bmin, bmax = _compute_world_bbox(meshes)
    cx = (bmin.x + bmax.x) * 0.5
    cy = (bmin.y + bmax.y) * 0.5
    dz_min = bmin.z
    height = max(bmax.z - bmin.z, 1e-4)

    scale = (target_height / height) if target_height is not None else 1.0
    norm.scale = (scale, scale, scale)
    norm.location = (-cx * scale, -cy * scale, -dz_min * scale)
    bpy.context.view_layer.update()

    # Optional instance-safe material tint (e.g. mustard-gold throw pillow)
    if material_tint is not None:
        copied = {}
        for obj in meshes:
            for slot in obj.material_slots:
                if slot.material is None:
                    continue
                if slot.material.name not in copied:
                    dup = slot.material.copy()
                    dup.name = f"{slot.material.name}_{instance_name}_Tint"
                    _apply_material_tint(dup, material_tint, tint_fac=material_tint_fac)
                    copied[slot.material.name] = dup
                slot.material = copied[slot.material.name]

    _enhance_foliage_materials(meshes)
    _pack_object_images(meshes)

    # Apply requested transform & parent last
    root.location = location
    root.rotation_euler = rotation_euler
    if parent is not None:
        root.parent = parent
    bpy.context.view_layer.update()
    # Snap evaluated world min-Z precisely to requested location[2] when unparented & upright
    if parent is None and abs(rotation_euler[0]) < 1e-4 and abs(rotation_euler[1]) < 1e-4 and meshes:
        deps = bpy.context.evaluated_depsgraph_get()
        min_z = None
        for obj in meshes:
            eo = obj.evaluated_get(deps)
            me = eo.to_mesh()
            mw = obj.matrix_world
            for v in me.vertices:
                wz = (mw @ v.co).z
                if min_z is None or wz < min_z:
                    min_z = wz
            eo.to_mesh_clear()
        if min_z is not None and abs(location[2] - min_z) > 1e-4:
            root.location.z += (location[2] - min_z)
            bpy.context.view_layer.update()
    return root
