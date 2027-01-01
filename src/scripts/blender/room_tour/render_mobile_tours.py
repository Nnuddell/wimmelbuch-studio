"""CLI runner for rendering static room UI backdrops from urban-jungle-room-tour.blend (100% path-free)."""

import argparse
import os
import sys
import time
import bpy

_SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
_PARENT_DIR = os.path.dirname(_SCRIPT_DIR)
if _PARENT_DIR not in sys.path:
    sys.path.insert(0, _PARENT_DIR)

from room_tour.cameras import (
    CLIP1_START,
    CLIP2_END,
    render_apartment_bg_without_bookshelf,
    render_sit_backdrop,
    setup_clip1_desktop,
    setup_clip1_mobile,
    setup_clip2_desktop,
    setup_clip2_mobile,
    setup_cycles_video_render,
)


def _parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="Render static room UI backdrops from urban-jungle-room-tour.blend.")
    parser.add_argument("--blend", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument(
        "--mode",
        choices=["ui-backdrops", "desktop-bg"],
        default="ui-backdrops",
    )
    parser.add_argument("--samples", type=int, default=96)
    parser.add_argument("--save-blend", action="store_true")
    return parser.parse_args(argv)


def _ensure_collection(name):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


def main():
    args = _parse_args()
    blend_path = os.path.abspath(args.blend)
    out_dir = os.path.abspath(args.out_dir)
    os.makedirs(out_dir, exist_ok=True)

    bpy.ops.wm.open_mainfile(filepath=blend_path)
    scene = bpy.context.scene
    col_cams = _ensure_collection("Cameras")

    cam1, _ = setup_clip1_mobile(scene, col_cams)
    cam2, _ = setup_clip2_mobile(scene, col_cams)
    cam1_d, _ = setup_clip1_desktop(scene, col_cams)
    cam2_d, _ = setup_clip2_desktop(scene, col_cams)

    setup_cycles_video_render(scene, width=1280, height=720, samples=args.samples, fps=30)
    scene.frame_set(CLIP1_START)

    if args.save_blend:
        bpy.ops.wm.save_as_mainfile(filepath=blend_path)
        print(f"[room_tour] Saved updated blend with cameras: {blend_path}", flush=True)

    if args.mode == "ui-backdrops":
        t0 = time.time()
        render_sit_backdrop(scene, cam1_d, os.path.join(out_dir, "door-poster-desktop.png"), width=1280, height=720, samples=args.samples, frame=CLIP1_START)
        render_sit_backdrop(scene, cam1, os.path.join(out_dir, "door-poster-mobile.png"), width=720, height=1280, samples=args.samples, frame=CLIP1_START)
        render_apartment_bg_without_bookshelf(
            scene,
            col_cams,
            os.path.join(out_dir, "apartment-bg.png"),
            width=1920,
            height=1080,
            samples=args.samples,
            lens_mm=17.5,
            sensor_fit="HORIZONTAL",
            cam_name="Cam_ApartmentBg_Desktop",
        )
        render_apartment_bg_without_bookshelf(
            scene,
            col_cams,
            os.path.join(out_dir, "apartment-bg-mobile.png"),
            width=900,
            height=1600,
            samples=args.samples,
            lens_mm=21.0,
            sensor_fit="AUTO",
            cam_name="Cam_ApartmentBg_Mobile",
        )
        render_sit_backdrop(scene, cam2_d, os.path.join(out_dir, "sit-bg-desktop.png"), width=1280, height=720, samples=args.samples, frame=CLIP2_END)
        render_sit_backdrop(scene, cam2, os.path.join(out_dir, "sit-bg-mobile.png"), width=720, height=1280, samples=args.samples, frame=CLIP2_END)
        print(f"[room_tour] ui-backdrops done in {time.time() - t0:.2f}s", flush=True)
        return

    if args.mode == "desktop-bg":
        t0 = time.time()
        render_apartment_bg_without_bookshelf(scene, col_cams, os.path.join(out_dir, "apartment-bg.png"), width=1920, height=1080, samples=args.samples)
        print(f"[room_tour] apartment-bg done in {time.time() - t0:.2f}s", flush=True)
        return


if __name__ == "__main__":
    main()
