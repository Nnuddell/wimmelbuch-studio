"""Blender 5.3 exporter for Hub3D vitrine trophies: 2 GLB packs, 12 WebP studio thumbs & contact sheet.

Usage (from repo root):
  blender --background --factory-startup --python src/scripts/blender/trophies/export_trophies.py -- \
    --out-glb-dir src/web/assets/room-hub \
    --out-thumb-dir src/web/assets/trophies \
    --contact-sheet /path/to/trophies-contact-sheet.png
"""

import argparse
import math
import os
import shutil
import subprocess
import sys
import tempfile

import bpy
from mathutils import Vector

_SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
_BLENDER_PARENT = os.path.dirname(_SCRIPT_DIR)
if _BLENDER_PARENT not in sys.path:
    sys.path.insert(0, _BLENDER_PARENT)

from trophies.build_s1_trophies import (
    build_trophy_akte_00,
    build_trophy_akte_01,
    build_trophy_akte_02,
    build_trophy_mecha_taube,
)
from trophies.build_s2_trophies import (
    build_trophy_dlc_staubsauger_pack,
    build_trophy_ehren_bohnen,
    build_trophy_gacha_fangball_defekt,
    build_trophy_glatzen_peruecke,
    build_trophy_kronkorken_quittung,
    build_trophy_pfeil_fuers_knie,
    build_trophy_quassel_kopf,
    build_trophy_sternen_tuev,
)
from trophies.materials_and_labels import create_trophy_materials
from trophies.shared_props import (
    build_boss_shroud,
    build_fallback_lootbox,
    build_pedestal_base,
    build_pedestal_boss,
    build_reserved_tier_decor,
    build_vitrine_riser,
)


def _repo_root():
    return os.path.abspath(os.path.join(_SCRIPT_DIR, "..", "..", "..", ".."))


def _parse_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1 :] if "--" in argv else []
    p = argparse.ArgumentParser(description="Export trophies-s1.glb, trophies-s2.glb, studio WebP thumbs & contact sheet.")
    p.add_argument("--out-glb-dir", required=True)
    p.add_argument("--out-thumb-dir", required=True)
    p.add_argument("--contact-sheet", default="")
    p.add_argument("--samples", type=int, default=32)
    p.add_argument("--thumb-size", type=int, default=256)
    p.add_argument("--webp-quality", type=int, default=84)
    p.add_argument("--skip-thumbs", action="store_true")
    p.add_argument("--pack", choices=["all", "s1", "s2"], default="all")
    p.add_argument("--only-thumbs", default="")
    p.add_argument("--include-back", action="store_true")
    return p.parse_args(argv)


def _mesh_tris(obj):
    return sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons) if obj.type == "MESH" else 0


def _clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def _enable_cycles_hip(scene):
    scene.render.engine = "CYCLES"
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        pass
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
    except Exception:
        scene.cycles.device = "CPU"
        print("[trophies] Cycles fallback: CPU", flush=True)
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
                print(f"[trophies] Cycles GPU enabled ({backend}): {[d.name for d in gpus]}", flush=True)
                return
        except Exception:
            continue
    scene.cycles.device = "CPU"
    print("[trophies] Cycles fallback: CPU", flush=True)


def _setup_studio(scene, size_px, samples):
    scene.render.resolution_x = size_px
    scene.render.resolution_y = size_px
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.cycles.samples = samples
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 4
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = -1.10

    world = bpy.data.worlds.new("TrophyStudioWorld")
    scene.world = world
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.32, 0.27, 0.22, 1.0)
        bg.inputs["Strength"].default_value = 0.36

    def add_area(name, loc, target, energy, color, sz):
        ld = bpy.data.lights.new(name=name, type="AREA")
        ld.energy = energy
        ld.color = color
        ld.size = sz
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        direction = Vector(target) - Vector(loc)
        lo.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lo)
        return lo

    # Warm 3-point Pixar studio rig (balanced for rich AgX saturation)
    add_area("Key", (-0.52, -0.68, 0.56), (0.0, 0.0, 0.09), 15.0, (1.0, 0.93, 0.82), 0.52)
    add_area("Fill", (0.62, -0.50, 0.30), (0.0, 0.0, 0.08), 5.5, (0.86, 0.92, 1.0), 0.65)
    add_area("Rim", (0.18, 0.66, 0.52), (0.0, 0.0, 0.10), 14.0, (1.0, 0.88, 0.68), 0.46)

    cam_d = bpy.data.cameras.new("StudioCam")
    cam_d.lens = 58.0
    cam_o = bpy.data.objects.new("StudioCam", cam_d)
    scene.collection.objects.link(cam_o)
    scene.camera = cam_o
    return cam_o


def _aim_camera_at(cam_o, objs, yaw_deg=18.0, pitch_deg=14.0, pad=1.24):
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    for obj in objs:
        for corner in obj.bound_box:
            wc = obj.matrix_world @ Vector(corner)
            mins.x = min(mins.x, wc.x)
            mins.y = min(mins.y, wc.y)
            mins.z = min(mins.z, wc.z)
            maxs.x = max(maxs.x, wc.x)
            maxs.y = max(maxs.y, wc.y)
            maxs.z = max(maxs.z, wc.z)
    center = (mins + maxs) * 0.5
    size = maxs - mins
    radius = max(size.x, size.y, size.z) * 0.5
    fov_y = 2.0 * math.atan((cam_o.data.sensor_width * 0.5) / cam_o.data.lens)
    dist = (radius * pad) / max(0.1, math.sin(fov_y * 0.5))
    yaw = math.radians(yaw_deg)
    pitch = math.radians(pitch_deg)
    # Front faces -Y -> camera at -Y with subtle +yaw rotates to -X/+X
    dx = math.sin(yaw) * math.cos(pitch) * dist
    dy = -math.cos(yaw) * math.cos(pitch) * dist
    dz = math.sin(pitch) * dist
    cam_o.location = center + Vector((dx, dy, dz))
    direction = center - cam_o.location
    cam_o.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def _export_pack_glb(objs, out_path, webp_quality=82):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.hide_viewport = False
        obj.hide_render = False
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        use_selection=True,
        export_format="GLB",
        export_image_format="WEBP",
        export_image_quality=int(webp_quality),
        export_draco_mesh_compression_enable=False,
        export_meshopt_compression_enable=False,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_apply=True,
        export_animations=False,
        export_unused_images=False,
        export_lights=False,
        export_cameras=False,
    )
    return os.path.getsize(out_path)


def _convert_png_to_webp(png_path, webp_path, quality=84):
    node = shutil.which("node")
    if not node:
        raise RuntimeError("Node.js ('node') executable not found in PATH.")
    os.makedirs(os.path.dirname(webp_path), exist_ok=True)
    js = (
        "import sharp from 'sharp';"
        f"await sharp({png_path!r}).webp({{quality:{int(quality)},alphaQuality:95,effort:5}}).toFile({webp_path!r});"
    )
    res = subprocess.run([node, "--input-type=module", "-e", js], cwd=_repo_root(), capture_output=True)
    if res.returncode != 0:
        raise RuntimeError(f"sharp webp convert failed: {res.stderr.decode('utf-8', errors='replace')}")


def _compose_contact_sheet(items, out_png):
    """Compose labeled grid of front + 3/4 views using Node + sharp."""
    node = shutil.which("node")
    if not node or not items:
        return
    import json

    os.makedirs(os.path.dirname(out_png), exist_ok=True)
    payload = json.dumps({"items": items, "out": out_png})
    js = """
import fs from 'node:fs';
import sharp from 'sharp';
const { items, out } = JSON.parse(fs.readFileSync(0, 'utf8'));
const hasBack = items.some((it) => Boolean(it.back));
const cellW = 240, cellH = 266, cols = hasBack ? 3 : 4, gap = 12, pad = 20;
const viewsPerItem = hasBack ? 3 : 2;
const totalTiles = items.length * viewsPerItem;
const rows = Math.ceil(totalTiles / cols);
const W = pad * 2 + cols * cellW + (cols - 1) * gap;
const H = pad * 2 + rows * cellH + (rows - 1) * gap + 42;
const composites = [];
const labelsSvg = [];
let idx = 0;
for (const it of items) {
  const viewList = [['FRONT', it.front], ['3/4', it.threeQ]];
  if (hasBack && it.back) viewList.push(['BACK', it.back]);
  for (const [viewName, imgPath] of viewList) {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = pad + c * (cellW + gap);
    const y = pad + 42 + r * (cellH + gap);
    composites.push({ input: await sharp(imgPath).resize(220, 220, { fit: 'contain', background: { r: 36, g: 28, b: 22, alpha: 0 } }).toBuffer(), left: x + 10, top: y + 8 });
    labelsSvg.push(`<rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="12" fill="#2d231b" stroke="#8a6b36" stroke-width="2"/>`);
    labelsSvg.push(`<text x="${x + cellW / 2}" y="${y + 248}" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="14" fill="#f5e6c4">${it.label} · ${viewName}</text>`);
    idx += 1;
  }
}
const bgSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <rect width="${W}" height="${H}" fill="#1a140f"/>
  <text x="${W / 2}" y="38" text-anchor="middle" font-family="Georgia,serif" font-weight="900" font-size="24" fill="#f5d487">3D-Sammelobjekte Kontaktsheet (Blender 5.3 · Cycles)</text>
  ${labelsSvg.join('')}
</svg>`;
const base = await sharp(Buffer.from(bgSvg)).png().toBuffer();
await sharp(base).composite(composites).png().toFile(out);
console.log('CONTACT_SHEET_OK:', out, W + 'x' + H);
"""
    res = subprocess.run([node, "--input-type=module", "-e", js], input=payload.encode("utf-8"), cwd=_repo_root(), capture_output=True)
    if res.returncode != 0:
        raise RuntimeError(f"contact sheet failed: {res.stderr.decode('utf-8', errors='replace')}")
    print(res.stdout.decode("utf-8", errors="replace").strip(), flush=True)


def _validate_objects(objs):
    for obj in objs:
        if obj.type != "MESH":
            raise RuntimeError(f"Non-mesh trophy object: {obj.name}")
        if obj.modifiers:
            raise RuntimeError(f"Unapplied modifier on {obj.name}: {[m.name for m in obj.modifiers]}")
        xs = [v.co.x for v in obj.data.vertices]
        ys = [v.co.y for v in obj.data.vertices]
        zs = [v.co.z for v in obj.data.vertices]
        min_z, max_z = min(zs), max(zs)
        w = max(xs) - min(xs)
        d = max(ys) - min(ys)
        if abs(min_z) > 0.002:
            raise RuntimeError(f"Object {obj.name} not grounded: min_z={min_z:.4f}")
        print(
            f"  [mesh] {obj.name:28s} tris={_mesh_tris(obj):5d}  w={w:.3f}m  d={d:.3f}m  h={max_z - min_z:.3f}m  min_z={min_z:.4f}",
            flush=True,
        )


def main():
    args = _parse_args()
    out_glb_dir = os.path.abspath(args.out_glb_dir)
    out_thumb_dir = os.path.abspath(args.out_thumb_dir)
    os.makedirs(out_glb_dir, exist_ok=True)
    os.makedirs(out_thumb_dir, exist_ok=True)

    _clear_scene()
    scene = bpy.context.scene
    col = scene.collection

    only_thumb_ids = {s.strip() for s in args.only_thumbs.split(",") if s.strip()}

    with tempfile.TemporaryDirectory(prefix="wb_trophies_") as tmp_dir:
        mats = create_trophy_materials(tmp_dir)

        s1_trophies = []
        s1_pack = []
        boss_shroud = None
        reserved = None
        if args.pack in ("all", "s1"):
            print("[trophies] Building Season I + shared collector props...", flush=True)
            pedestal_base = build_pedestal_base(mats, col)
            pedestal_boss = build_pedestal_boss(mats, col)
            boss_shroud = build_boss_shroud(mats, col)
            riser = build_vitrine_riser(mats, col)
            reserved = build_reserved_tier_decor(mats, col)
            s1_trophies = [
                ("akte-00", build_trophy_akte_00(mats, col)),
                ("akte-01", build_trophy_akte_01(mats, col)),
                ("akte-02", build_trophy_akte_02(mats, col)),
                ("mecha-taube", build_trophy_mecha_taube(mats, col)),
            ]
            s1_pack = [pedestal_base, pedestal_boss, boss_shroud, riser, reserved] + [o for _, o in s1_trophies]

        s2_trophies = []
        s2_pack = []
        fallback_lootbox = None
        if args.pack in ("all", "s2"):
            print("[trophies] Building Season II Book 1 + fallback lootbox...", flush=True)
            fallback_lootbox = build_fallback_lootbox(mats, col)
            s2_trophies = [
                ("sternen-tuev", build_trophy_sternen_tuev(mats, col)),
                ("kronkorken-quittung", build_trophy_kronkorken_quittung(mats, col)),
                ("dlc-staubsauger-pack", build_trophy_dlc_staubsauger_pack(mats, col)),
                ("gacha-fangball-defekt", build_trophy_gacha_fangball_defekt(mats, col)),
                ("pfeil-fuers-knie", build_trophy_pfeil_fuers_knie(mats, col)),
                ("ehren-bohnen", build_trophy_ehren_bohnen(mats, col)),
                ("glatzen-peruecke", build_trophy_glatzen_peruecke(mats, col)),
                ("quassel-kopf", build_trophy_quassel_kopf(mats, col)),
            ]
            s2_pack = [fallback_lootbox] + [o for _, o in s2_trophies]

        all_objs = s1_pack + s2_pack
        _validate_objects(all_objs)

        if s1_pack:
            s1_glb = os.path.join(out_glb_dir, "trophies-s1.glb")
            s1_bytes = _export_pack_glb(s1_pack, s1_glb, webp_quality=82)
            print(f"[trophies] EXPORTED trophies-s1.glb = {s1_bytes / 1024:.1f} KB ({s1_bytes / 1048576:.3f} MB)", flush=True)
        if s2_pack:
            s2_glb = os.path.join(out_glb_dir, "trophies-s2.glb")
            s2_bytes = _export_pack_glb(s2_pack, s2_glb, webp_quality=82)
            print(f"[trophies] EXPORTED trophies-s2.glb = {s2_bytes / 1024:.1f} KB ({s2_bytes / 1048576:.3f} MB)", flush=True)

        if not args.skip_thumbs:
            _enable_cycles_hip(scene)
            cam_o = _setup_studio(scene, args.thumb_size, args.samples)
            for o in all_objs:
                o.hide_render = True
                o.hide_viewport = True

            contact_items = []

            def render_view(active_objs, png_path, yaw_deg, pitch_deg, pad=1.22):
                for o in all_objs:
                    o.hide_render = o not in active_objs
                    o.hide_viewport = o not in active_objs
                bpy.context.view_layer.update()
                _aim_camera_at(cam_o, active_objs, yaw_deg=yaw_deg, pitch_deg=pitch_deg, pad=pad)
                scene.render.filepath = png_path
                bpy.ops.render.render(write_still=True)

            # Render selected (or all) trophy studio thumbs (front-3/4 for crisp readability)
            thumb_jobs = [("s1", tid, obj) for tid, obj in s1_trophies] + [("s2", tid, obj) for tid, obj in s2_trophies]
            if only_thumb_ids:
                thumb_jobs = [j for j in thumb_jobs if j[1] in only_thumb_ids]
            for season_dir, tid, obj in thumb_jobs:
                png_3q = os.path.join(tmp_dir, f"{tid}_3q.png")
                render_view([obj], png_3q, yaw_deg=18.0, pitch_deg=12.0, pad=1.20)
                out_webp = os.path.join(out_thumb_dir, season_dir, f"{tid}.webp")
                _convert_png_to_webp(png_3q, out_webp, quality=args.webp_quality)
                print(f"  [thumb] {season_dir}/{tid}.webp = {os.path.getsize(out_webp) / 1024:.1f} KB", flush=True)

                if args.contact_sheet:
                    png_fr = os.path.join(tmp_dir, f"{tid}_front.png")
                    render_view([obj], png_fr, yaw_deg=0.0, pitch_deg=6.0, pad=1.20)
                    item = {"label": tid, "front": png_fr, "threeQ": png_3q}
                    if args.include_back:
                        png_bk = os.path.join(tmp_dir, f"{tid}_back.png")
                        render_view([obj], png_bk, yaw_deg=180.0, pitch_deg=10.0, pad=1.20)
                        item["back"] = png_bk
                    contact_items.append(item)

            if args.contact_sheet and not only_thumb_ids:
                extras = []
                if boss_shroud is not None:
                    extras.append(("Boss_Shroud", boss_shroud))
                if fallback_lootbox is not None:
                    extras.append(("Fallback_Lootbox", fallback_lootbox))
                if reserved is not None:
                    extras.append(("Reserved_Tier_Decor", reserved))
                for extra_label, extra_obj in extras:
                    ef = os.path.join(tmp_dir, f"{extra_label}_front.png")
                    e3 = os.path.join(tmp_dir, f"{extra_label}_3q.png")
                    render_view([extra_obj], ef, yaw_deg=0.0, pitch_deg=10.0, pad=1.18)
                    render_view([extra_obj], e3, yaw_deg=28.0, pitch_deg=16.0, pad=1.18)
                    item = {"label": extra_label, "front": ef, "threeQ": e3}
                    if args.include_back:
                        eb = os.path.join(tmp_dir, f"{extra_label}_back.png")
                        render_view([extra_obj], eb, yaw_deg=180.0, pitch_deg=10.0, pad=1.18)
                        item["back"] = eb
                    contact_items.append(item)

            if args.contact_sheet and contact_items:
                _compose_contact_sheet(contact_items, os.path.abspath(args.contact_sheet))

    print("[trophies] DONE", flush=True)


if __name__ == "__main__":
    main()
