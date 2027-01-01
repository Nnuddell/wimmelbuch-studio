"""Entry-point script for building urban-jungle-room-tour.blend (v3 — Cycles HIP + Poly Haven CC0) and rendering 5 Gate 1 stills."""

import argparse
import os
import sys
import time
import bpy
from mathutils import Vector

_SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
_PARENT_DIR = os.path.dirname(_SCRIPT_DIR)
_REPO_ROOT = os.path.abspath(os.path.join(_SCRIPT_DIR, "..", "..", "..", ".."))
if _PARENT_DIR not in sys.path:
    sys.path.insert(0, _PARENT_DIR)

from room_tour.materials import create_material_library
from room_tour.architecture import build_architecture, setup_golden_hour_lighting, link_obj
from room_tour.furniture import (
    build_armchair_and_lounge,
    build_ceiling_pendant,
    build_coffee_vinyl_bar,
    build_desk_corner,
    build_bookshelf_and_portrait,
    build_trophy_vitrine,
    build_hallway_furniture,
    build_passage_wall_decor,
)
from room_tour.plants import build_all_plants
from room_tour.props import build_all_props
from room_tour.polyhaven import ensure_curated_room_models


def _parse_cli_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    default_cache = os.path.join(_REPO_ROOT, "assets-3d", "room-tour", "polyhaven_cache")
    default_cannabis = os.path.join(_REPO_ROOT, "assets-3d", "room-tour", "textures", "cannabis_leaf_rgba.png")
    default_wallpaper = os.path.join(_REPO_ROOT, "assets-3d", "room-tour", "textures", "wallpaper_sage_botanical.png")
    parser = argparse.ArgumentParser(description="Build Golden Hour Urban-Jungle 3D apartment v3 (Cycles HIP + Poly Haven CC0).")
    parser.add_argument("--blend-out", required=True)
    parser.add_argument("--render-dir", required=True)
    parser.add_argument("--taube-tex", default="")
    parser.add_argument("--gallery-root", default="", help="Optional path to books/herr-niemand/assets/scenes")
    parser.add_argument("--polyhaven-cache", default=default_cache)
    parser.add_argument("--cannabis-leaf-tex", default=default_cannabis)
    parser.add_argument("--wallpaper-tex", default=default_wallpaper)
    parser.add_argument("--samples", type=int, default=96)
    parser.add_argument("--width", type=int, default=1440)
    parser.add_argument("--height", type=int, default=900)
    parser.add_argument("--skip-render", action="store_true")
    return parser.parse_args(argv)


def _clear_scene_safe():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for col in list(bpy.data.collections):
        bpy.data.collections.remove(col, do_unlink=True)
    for pool in (bpy.data.meshes, bpy.data.materials, bpy.data.curves, bpy.data.lights, bpy.data.cameras, bpy.data.images):
        for db in list(pool):
            if db.users == 0:
                pool.remove(db)


def _make_collection(name):
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def _create_camera(name, location, target, lens_mm, col):
    cdata = bpy.data.cameras.new(name + "_Data")
    cdata.lens = lens_mm
    cdata.clip_start = 0.05
    cdata.clip_end = 60.0
    cam = bpy.data.objects.new(name, cdata)
    cam.location = location
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat("-Z", "Y").to_euler()
    link_obj(cam, col)
    return cam


def _resolve_gallery_paths(gallery_root):
    if not gallery_root:
        return []
    scenes = [
        "02-bahnhof-delay",
        "03-all-inclusive-strand",
        "05-mittelalter-messe",
        "06-piraten-steueroase",
    ]
    out = []
    for sc in scenes:
        p = os.path.join(gallery_root, sc, "thumb.webp")
        out.append(p if os.path.isfile(p) else "")
    return out


def _find_hdri(polyhaven_cache, asset_id="belfast_sunset_puresky", res="2k"):
    if not polyhaven_cache:
        return None
    for ext in ("hdr", "exr"):
        p = os.path.join(polyhaven_cache, "hdris", f"{asset_id}_{res}.{ext}")
        if os.path.isfile(p):
            return p
    return None


def main():
    args = _parse_cli_args()
    _clear_scene_safe()

    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = 165
    scene.render.fps = 30
    scene.render.resolution_x = args.width
    scene.render.resolution_y = args.height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"

    col_arch = _make_collection("Architecture")
    col_furn = _make_collection("Furniture")
    col_plants = _make_collection("Plants")
    col_props = _make_collection("Props")
    col_lights = _make_collection("Lights")
    col_cams = _make_collection("Cameras")

    ph_cache = os.path.abspath(args.polyhaven_cache) if args.polyhaven_cache else None
    cannabis_tex = os.path.abspath(args.cannabis_leaf_tex) if (args.cannabis_leaf_tex and os.path.isfile(args.cannabis_leaf_tex)) else None
    wallpaper_tex = os.path.abspath(args.wallpaper_tex) if (args.wallpaper_tex and os.path.isfile(args.wallpaper_tex)) else None
    taube_tex = os.path.abspath(args.taube_tex) if (args.taube_tex and os.path.isfile(args.taube_tex)) else None
    gallery_paths = [os.path.abspath(p) if p else "" for p in _resolve_gallery_paths(args.gallery_root)]
    hdri_path = _find_hdri(ph_cache)

    print(f"[room_tour] polyhaven_cache={ph_cache} (exists={bool(ph_cache and os.path.isdir(ph_cache))})")
    print(f"[room_tour] cannabis_tex={cannabis_tex}")
    print(f"[room_tour] wallpaper_tex={wallpaper_tex}")
    print(f"[room_tour] hdri_path={hdri_path}")

    mats = create_material_library(
        taube_tex_path=taube_tex,
        gallery_paths=gallery_paths,
        polyhaven_cache=ph_cache,
        cannabis_leaf_tex=cannabis_tex,
        wallpaper_tex_path=wallpaper_tex,
    )

    if ph_cache:
        os.makedirs(ph_cache, exist_ok=True)
        ensure_curated_room_models(ph_cache, res="1k")
    build_architecture(mats, col_arch)
    build_armchair_and_lounge(mats, col_furn, polyhaven_cache=ph_cache)
    build_ceiling_pendant(mats, col_furn)
    build_coffee_vinyl_bar(mats, col_furn, polyhaven_cache=ph_cache)
    build_desk_corner(mats, col_furn, polyhaven_cache=ph_cache)
    build_bookshelf_and_portrait(mats, col_furn, polyhaven_cache=ph_cache)
    build_trophy_vitrine(mats, col_furn)
    build_passage_wall_decor(mats, col_furn, polyhaven_cache=ph_cache)
    build_hallway_furniture(mats, col_furn, polyhaven_cache=ph_cache)
    build_all_plants(mats, col_plants, polyhaven_cache=ph_cache)
    build_all_props(mats, col_props, polyhaven_cache=ph_cache)
    setup_golden_hour_lighting(scene, col_lights, hdri_path=hdri_path, samples=args.samples)

    # 5 Gate-1 v3 inspection cameras
    cam_stair = _create_camera("Cam_Gate1_StairwellDoor", (0.0, -4.18, 1.24), (0.0, -2.40, 1.18), 20.0, col_cams)
    cam_hall = _create_camera("Cam_Gate1_HallwayInside", (0.46, -1.98, 1.24), (-0.18, -0.54, 1.02), 14.5, col_cams)
    cam_wide = _create_camera("Cam_Gate1_LivingRoomWide", (-0.12, 0.22, 1.48), (0.28, 3.30, 1.08), 16.5, col_cams)
    cam_lounge = _create_camera("Cam_Gate1_ArmchairPlants", (0.50, 1.42, 1.16), (-1.56, 2.94, 0.80), 22.0, col_cams)
    cam_right = _create_camera("Cam_Gate1_CoffeeVinylDesk", (-0.36, 1.18, 1.38), (2.28, 2.98, 1.12), 18.0, col_cams)

    scene.camera = cam_wide
    scene.frame_set(40)

    bpy.ops.file.pack_all()
    os.makedirs(os.path.dirname(os.path.abspath(args.blend_out)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.blend_out))
    print(f"[room_tour] Saved blend: {os.path.abspath(args.blend_out)} ({len(bpy.data.objects)} objects)")

    if not args.skip_render:
        os.makedirs(os.path.abspath(args.render_dir), exist_ok=True)
        jobs = [
            (1, cam_stair, "gate1_v3_01_stairwell_door.png"),
            (40, cam_hall, "gate1_v3_02_hallway_inside.png"),
            (40, cam_wide, "gate1_v3_03_living_room_wide.png"),
            (40, cam_lounge, "gate1_v3_04_armchair_plants_window.png"),
            (40, cam_right, "gate1_v3_05_coffee_vinyl_desk_gallery.png"),
        ]
        for frame, cam, fname in jobs:
            t0 = time.time()
            scene.frame_set(frame)
            scene.camera = cam
            scene.render.filepath = os.path.join(os.path.abspath(args.render_dir), fname)
            bpy.ops.render.render(write_still=True)
            print(f"[room_tour] Rendered {fname} (frame {frame}) in {time.time() - t0:.1f}s", flush=True)


if __name__ == "__main__":
    main()
