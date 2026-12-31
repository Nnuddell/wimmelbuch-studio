"""CLI runner for rendering mobile 9:16 3D camera tours (keybeats or full PNG sequences, 100% path-free)."""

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
    CLIP1_END,
    CLIP1_START,
    CLIP2_END,
    CLIP2_START,
    log_camera_smoothness,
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
    parser = argparse.ArgumentParser(description="Render mobile 9:16 camera tours from urban-jungle-room-tour.blend.")
    parser.add_argument("--blend", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument(
        "--mode",
        choices=["keyframes", "testclip", "clip1", "clip2", "both", "desktop-keyframes", "desktop-bg", "desktop-both", "ui-backdrops"],
        default="keyframes",
    )
    parser.add_argument("--width", type=int, default=720)
    parser.add_argument("--height", type=int, default=1280)
    parser.add_argument("--samples", type=int, default=48)
    parser.add_argument("--still-samples", type=int, default=64)
    parser.add_argument("--start-frame", type=int, default=300)
    parser.add_argument("--end-frame", type=int, default=359)
    parser.add_argument("--fps", type=int, default=30)
    parser.add_argument("--save-blend", action="store_true")
    return parser.parse_args(argv)


def _ensure_collection(name):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


def _render_sequence(scene, cam, f_start, f_end, out_subdir):
    os.makedirs(out_subdir, exist_ok=True)
    scene.camera = cam
    scene.frame_start = f_start
    scene.frame_end = f_end
    scene.render.filepath = os.path.join(out_subdir, "frame_")
    scene.render.use_file_extension = True
    t0 = time.time()
    bpy.ops.render.render(animation=True)
    elapsed = time.time() - t0
    count = f_end - f_start + 1
    print(f"[room_tour] Sequence {cam.name} [{f_start}..{f_end}] ({count} frames) done in {elapsed:.1f}s ({elapsed/count:.2f}s/frame)", flush=True)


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
    is_desktop_mode = args.mode.startswith("desktop-")
    is_ui_backdrops = args.mode == "ui-backdrops"
    cam1_d = cam2_d = None
    if is_desktop_mode or is_ui_backdrops:
        cam1_d, _ = setup_clip1_desktop(scene, col_cams)
        cam2_d, _ = setup_clip2_desktop(scene, col_cams)

    setup_cycles_video_render(scene, width=args.width, height=args.height, samples=args.samples, fps=args.fps)

    scene.frame_start = CLIP1_START
    scene.frame_end = CLIP2_END
    if is_desktop_mode:
        log_camera_smoothness(scene, cam1_d, CLIP1_START, CLIP1_END, fps=args.fps)
        log_camera_smoothness(scene, cam2_d, CLIP2_START, CLIP2_END, fps=args.fps)
        scene.camera = cam1_d
    else:
        log_camera_smoothness(scene, cam1, CLIP1_START, CLIP1_END, fps=args.fps)
        log_camera_smoothness(scene, cam2, CLIP2_START, CLIP2_END, fps=args.fps)
        scene.camera = cam1
    scene.frame_set(CLIP1_START)

    if args.save_blend:
        bpy.ops.wm.save_as_mainfile(filepath=blend_path)
        print(f"[room_tour] Saved updated blend with cameras: {blend_path}", flush=True)

    if args.mode == "ui-backdrops":
        t0 = time.time()
        render_sit_backdrop(scene, cam1_d, os.path.join(out_dir, "door-poster-desktop.png"), width=1280, height=720, samples=96, frame=CLIP1_START)
        render_sit_backdrop(scene, cam1, os.path.join(out_dir, "door-poster-mobile.png"), width=720, height=1280, samples=96, frame=CLIP1_START)
        render_apartment_bg_without_bookshelf(
            scene,
            col_cams,
            os.path.join(out_dir, "apartment-bg.png"),
            width=1920,
            height=1080,
            samples=96,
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
            samples=96,
            lens_mm=21.0,
            sensor_fit="AUTO",
            cam_name="Cam_ApartmentBg_Mobile",
        )
        render_sit_backdrop(scene, cam2_d, os.path.join(out_dir, "sit-bg-desktop.png"), width=1280, height=720, samples=96, frame=CLIP2_END)
        render_sit_backdrop(scene, cam2, os.path.join(out_dir, "sit-bg-mobile.png"), width=720, height=1280, samples=96, frame=CLIP2_END)
        # Reference frames WITH bookshelf for pixel-exact shelf bounding box measurement
        render_sit_backdrop(scene, cam1_d, os.path.join(out_dir, f"ref_desktop_f{CLIP1_END}.png"), width=1280, height=720, samples=24, frame=CLIP1_END)
        render_sit_backdrop(scene, cam1, os.path.join(out_dir, f"ref_mobile_f{CLIP1_END}.png"), width=720, height=1280, samples=24, frame=CLIP1_END)
        print(f"[room_tour] ui-backdrops done in {time.time() - t0:.2f}s", flush=True)
        return

    if args.mode == "desktop-bg":
        t0 = time.time()
        render_apartment_bg_without_bookshelf(scene, col_cams, os.path.join(out_dir, "apartment-bg.png"), width=1920, height=1080, samples=96)
        print(f"[room_tour] apartment-bg done in {time.time() - t0:.2f}s", flush=True)
        return

    if args.mode == "desktop-keyframes":
        kf_dir = os.path.join(out_dir, "desktop_keybeats")
        os.makedirs(kf_dir, exist_ok=True)
        beats = [
            (cam1_d, 1,         "desktop_f001.png"),
            (cam1_d, 22,        "desktop_f022.png"),
            (cam1_d, 74,        "desktop_f074.png"),
            (cam1_d, 130,       "desktop_f130.png"),
            (cam1_d, 180,       "desktop_f180.png"),
            (cam1_d, 235,       "desktop_f235.png"),
            (cam1_d, CLIP1_END, f"desktop_f{CLIP1_END}.png"),
            (cam2_d, 458,       "desktop_f458.png"),
            (cam2_d, 484,       "desktop_f484.png"),
            (cam2_d, 512,       "desktop_f512.png"),
            (cam2_d, CLIP2_END, f"desktop_f{CLIP2_END}.png"),
        ]
        for cam, frame, fname in beats:
            scene.camera = cam
            scene.frame_set(frame)
            scene.render.filepath = os.path.join(kf_dir, fname)
            t0 = time.time()
            bpy.ops.render.render(write_still=True)
            print(f"[room_tour] Desktop keybeat {fname} (f{frame}) in {time.time() - t0:.2f}s", flush=True)
        return

    if args.mode == "desktop-both":
        setup_cycles_video_render(scene, width=1280, height=720, samples=args.samples, fps=args.fps)
        _render_sequence(scene, cam1_d, CLIP1_START, CLIP1_END, os.path.join(out_dir, "desktop_clip1_frames"))
        _render_sequence(scene, cam2_d, CLIP2_START, CLIP2_END, os.path.join(out_dir, "desktop_clip2_frames"))
        return

    if args.mode == "testclip":
        stills_dir = os.path.join(out_dir, "stills")
        os.makedirs(stills_dir, exist_ok=True)
        setup_cycles_video_render(scene, width=1440, height=900, samples=args.still_samples, fps=args.fps)
        still_jobs = [
            ("Cam_Gate1_LivingRoomWide", 40, "wallpaper_01_living_room_wide.png"),
            ("Cam_Gate1_ArmchairPlants", 40, "wallpaper_02_armchair_plants.png"),
            ("Cam_Gate1_HallwayInside", 40, "wallpaper_03_hallway_inside.png"),
        ]
        for cam_name, frame, fname in still_jobs:
            cam_obj = bpy.data.objects.get(cam_name)
            if cam_obj is None:
                print(f"[room_tour] WARN: camera '{cam_name}' not found, skipping {fname}", flush=True)
                continue
            scene.camera = cam_obj
            scene.frame_set(frame)
            scene.render.filepath = os.path.join(stills_dir, fname)
            t0 = time.time()
            bpy.ops.render.render(write_still=True)
            print(f"[room_tour] Still {fname} (frame {frame}, 1440x900 @ {args.still_samples}s) in {time.time() - t0:.2f}s", flush=True)

        setup_cycles_video_render(scene, width=args.width, height=args.height, samples=args.samples, fps=args.fps)
        count = args.end_frame - args.start_frame + 1
        t_seq = time.time()
        _render_sequence(scene, cam1, args.start_frame, args.end_frame, os.path.join(out_dir, "testclip_frames"))
        elapsed = time.time() - t_seq
        sec_per_frame = elapsed / max(count, 1)
        eta_525_min = (sec_per_frame * 525.0) / 60.0
        print(f"[room_tour] PROJECTED 525-frame HD ETA: {eta_525_min:.1f} min ({sec_per_frame:.2f}s/frame)", flush=True)
    elif args.mode == "keyframes":
        kf_dir = os.path.join(out_dir, "keybeats")
        os.makedirs(kf_dir, exist_ok=True)
        beats = [
            (cam1, 1,         "clip1_f001.png"),
            (cam1, 22,        "clip1_f022.png"),
            (cam1, 74,        "clip1_f074.png"),
            (cam1, 130,       "clip1_f130.png"),
            (cam1, 180,       "clip1_f180.png"),
            (cam1, 235,       "clip1_f235.png"),
            (cam1, CLIP1_END, f"clip1_f{CLIP1_END}.png"),
            (cam2, 458,       "clip2_f458.png"),
            (cam2, 484,       "clip2_f484.png"),
            (cam2, 512,       "clip2_f512.png"),
            (cam2, CLIP2_END, f"clip2_f{CLIP2_END}.png"),
        ]
        times = []
        for cam, frame, fname in beats:
            scene.camera = cam
            scene.frame_set(frame)
            scene.render.filepath = os.path.join(kf_dir, fname)
            t0 = time.time()
            bpy.ops.render.render(write_still=True)
            dt = time.time() - t0
            times.append(dt)
            print(f"[room_tour] Keybeat {fname} (frame {frame}) in {dt:.2f}s", flush=True)
        if len(times) > 1:
            avg_warm = sum(times[1:]) / (len(times) - 1)
            print(f"[room_tour] Avg warm frame time: {avg_warm:.2f}s/frame", flush=True)
    else:
        if args.mode in ("clip1", "both"):
            _render_sequence(scene, cam1, CLIP1_START, CLIP1_END, os.path.join(out_dir, "clip1_frames"))
        if args.mode in ("clip2", "both"):
            _render_sequence(scene, cam2, CLIP2_START, CLIP2_END, os.path.join(out_dir, "clip2_frames"))


if __name__ == "__main__":
    main()
