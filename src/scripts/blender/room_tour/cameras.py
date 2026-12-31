"""Direct-Euler Steadicam camera choreography & Cycles HIP GPU video preset (100% path-free)."""

import math
import bpy
from .architecture import link_obj

CLIP1_START = 1
CLIP1_END = 300   # 10.0s @ 30fps (calm straight hallway walk)
CLIP2_START = 401
CLIP2_END = 550   # 5.0s @ 30fps (bookshelf -> Cloud armchair)


def _remove_obj_if_exists(name):
    obj = bpy.data.objects.get(name)
    if obj is not None:
        bpy.data.objects.remove(obj, do_unlink=True)


def _iter_fcurves(id_block):
    """Yield all F-curves safely on both classic actions and Blender 5.x layered/slotted actions."""
    ad = getattr(id_block, "animation_data", None)
    if ad is None or ad.action is None:
        return
    act = ad.action
    if hasattr(act, "fcurves") and act.fcurves:
        for fc in act.fcurves:
            yield fc
        return
    if hasattr(act, "layers"):
        for layer in act.layers:
            for strip in getattr(layer, "strips", ()):
                for cb in getattr(strip, "channelbags", ()):
                    for fc in getattr(cb, "fcurves", ()):
                        yield fc


def _set_bezier_handles(id_block, handle_type="AUTO_CLAMPED"):
    for fc in _iter_fcurves(id_block):
        for kp in fc.keyframe_points:
            kp.interpolation = "BEZIER"
            kp.handle_left_type = handle_type
            kp.handle_right_type = handle_type


def _clear_animation(id_block):
    if id_block is not None and id_block.animation_data is not None:
        id_block.animation_data_clear()


def _create_direct_camera(name, old_target_name, col, lens_mm=21.0):
    """Create a constraint-free XYZ Euler camera for buttery Steadicam pans (zero TRACK_TO whip-pans!)."""
    _remove_obj_if_exists(name)
    _remove_obj_if_exists(old_target_name)
    cdata = bpy.data.cameras.new(name + "_Data")
    cdata.sensor_fit = "AUTO"
    cdata.sensor_width = 36.0
    cdata.clip_start = 0.05
    cdata.clip_end = 60.0
    cdata.lens = lens_mm
    cam = bpy.data.objects.new(name, cdata)
    cam.rotation_mode = "XYZ"
    link_obj(cam, col)
    return cam


def _euler_from_pitch_yaw(pitch_deg, yaw_deg):
    """pitch_deg < 0 tilts gently downward; yaw_deg = 0 looks +Y, >0 LEFT (-X), <0 RIGHT (+X); roll = 0 strictly."""
    return (math.radians(90.0 + pitch_deg), 0.0, math.radians(yaw_deg))


def log_camera_smoothness(scene, cam, f_start, f_end, fps=30):
    """Print max yaw/pitch angular velocity (deg/s) and pitch range for a camera clip."""
    prev_f = scene.frame_current
    prev_y = prev_p = None
    max_ydps = max_pdps = 0.0
    min_p = 999.0
    max_p = -999.0
    max_yf = max_pf = f_start
    for f in range(f_start, f_end + 1):
        scene.frame_set(f)
        p = math.degrees(cam.rotation_euler.x) - 90.0
        y = math.degrees(cam.rotation_euler.z)
        min_p = min(min_p, p)
        max_p = max(max_p, p)
        if prev_y is not None:
            ydps = abs(y - prev_y) * fps
            pdps = abs(p - prev_p) * fps
            if ydps > max_ydps:
                max_ydps, max_yf = ydps, f
            if pdps > max_pdps:
                max_pdps, max_pf = pdps, f
        prev_y, prev_p = y, p
    scene.frame_set(prev_f)
    print(
        f"[room_tour] SMOOTHNESS {cam.name} [{f_start}..{f_end}]: "
        f"max_yaw_dps={max_ydps:.1f} deg/s (f{max_yf}), "
        f"max_pitch_dps={max_pdps:.1f} deg/s (f{max_pf}), "
        f"pitch=[{min_p:.1f}°, {max_p:.1f}°]",
        flush=True,
    )
    return max_ydps, max_pdps, min_p, max_p


def _enable_cycles_hip(scene):
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    device_found = False
    for backend in ("HIP", "OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type == backend]
            if gpus:
                for d in prefs.devices:
                    d.use = (d.type == backend)
                scene.cycles.device = "GPU"
                print(f"[room_tour] Cycles GPU enabled ({backend}): {[d.name for d in gpus]}", flush=True)
                device_found = True
                break
        except Exception as exc:
            print(f"[room_tour] Cycles backend {backend} unavailable: {exc}", flush=True)
    if not device_found:
        scene.cycles.device = "CPU"
        print("[room_tour] Cycles fallback: CPU", flush=True)


def setup_cycles_video_render(scene, width=720, height=1280, samples=48, fps=30):
    """Configure crisp, temporally stable Cycles HIP GPU HD video rendering (anti-grissel preset)."""
    _enable_cycles_hip(scene)
    r = scene.render
    r.resolution_x = int(width)
    r.resolution_y = int(height)
    r.resolution_percentage = 100
    r.fps = int(fps)
    r.image_settings.file_format = "PNG"
    r.use_persistent_data = True

    cy = scene.cycles
    cy.samples = int(samples)
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.02 if samples >= 32 else 0.04
    if hasattr(cy, "use_animated_seed"):
        cy.use_animated_seed = False
    cy.seed = 42
    cy.use_denoising = True
    try:
        cy.denoiser = "OPENIMAGEDENOISE"
        cy.denoising_input_passes = "RGB_ALBEDO_NORMAL"
        cy.denoising_prefilter = "ACCURATE"
    except Exception:
        pass
    cy.max_bounces = 6
    cy.diffuse_bounces = 3
    cy.glossy_bounces = 3
    cy.transmission_bounces = 4
    cy.transparent_max_bounces = 10
    cy.sample_clamp_indirect = 5.0


def _set_obj_tree_hide_render(root_obj, frame, hidden):
    """Keyframe hide_render on an Empty AND all of its descendants (Blender doesn't inherit hide_render!)."""
    stack = [root_obj]
    while stack:
        node = stack.pop()
        node.hide_render = hidden
        node.keyframe_insert(data_path="hide_render", frame=frame)
        stack.extend(list(node.children))


def _ensure_door_and_mug_animation():
    """Keyframes for entry door open/close cycle, downward handle press & grounded hero coffee mug."""
    door_pivot = bpy.data.objects.get("Door_Pivot")
    if door_pivot is not None:
        _clear_animation(door_pivot)
        for frame, deg_z in [(1, 0.0), (18, 0.0), (74, 98.0), (180, 98.0), (255, 0.0), (300, 0.0), (580, 0.0)]:
            door_pivot.rotation_euler = (0.0, 0.0, math.radians(deg_z))
            door_pivot.keyframe_insert(data_path="rotation_euler", frame=frame)
        _set_bezier_handles(door_pivot)

    handle_pivot = bpy.data.objects.get("Door_Handle_Pivot")
    if handle_pivot is not None:
        _clear_animation(handle_pivot)
        # Lever extends along -X: negative Y rotation pushes lever downward in Blender right-handed space.
        for frame, deg_y in [(1, 0.0), (10, 0.0), (22, -32.0), (36, 0.0), (250, 0.0), (256, -8.0), (262, 0.0), (580, 0.0)]:
            handle_pivot.rotation_euler = (0.0, math.radians(deg_y), 0.0)
            handle_pivot.keyframe_insert(data_path="rotation_euler", frame=frame)
        _set_bezier_handles(handle_pivot)

    mug = bpy.data.objects.get("Coffee_Mug_Hero_Root")
    if mug is not None:
        _clear_animation(mug)
        mug.location = (2.25, 0.62, 0.852)
        mug.rotation_euler = (0.0, 0.0, 0.0)
        mug.hide_render = False
        for child in mug.children_recursive:
            _clear_animation(child)
            child.hide_render = False


def setup_clip1_mobile(scene, col):
    """Clip 1 (Frames 1..300, 10.0s @ 30fps): Calm straight hallway Steadicam walk (zero detour!)."""
    _ensure_door_and_mug_animation()
    cam = _create_direct_camera("Cam_Tour1_Mobile", "Cam_Tour1_Target", col, lens_mm=21.0)

    keys = [
        (1,   (0.00, -4.16, 1.24), -2.0, 0.0, 21.0),
        (34,  (0.00, -4.16, 1.24), -2.0, 0.0, 21.0),
        (80,  (0.00, -3.15, 1.24), -2.2, 0.0, 21.0),
        (130, (0.00, -1.60, 1.25), -2.8, 0.0, 21.0),
        (180, (0.00,  0.00, 1.25), -2.5, 0.0, 21.0),
        (235, (0.00,  1.50, 1.24), -2.0, 0.0, 21.0),
        (280, (0.00,  2.38, 1.22), -1.5, 0.0, 21.0),
        (292, (0.00,  2.42, 1.22), -1.5, 0.0, 21.0),
        (300, (0.00,  2.42, 1.22), -1.5, 0.0, 21.0),
    ]
    for frame, loc, pitch_deg, yaw_deg, lens in keys:
        cam.location = loc
        cam.rotation_euler = _euler_from_pitch_yaw(pitch_deg, yaw_deg)
        cam.data.lens = lens
        cam.keyframe_insert(data_path="location", frame=frame)
        cam.keyframe_insert(data_path="rotation_euler", frame=frame)
        cam.data.keyframe_insert(data_path="lens", frame=frame)

    _set_bezier_handles(cam)
    _set_bezier_handles(cam.data)
    return cam, None


def setup_clip2_mobile(scene, col):
    """Clip 2 (Frames 401..550, 5.0s @ 30fps): Smooth clockwise Steadicam walk into emerald armchair cushions."""
    cam = _create_direct_camera("Cam_Tour2_Mobile", "Cam_Tour2_Target", col, lens_mm=21.0)

    keys = [
        (401, (0.00,  2.42, 1.22),  -1.5,    0.0, 21.0),
        (430, (-0.26, 2.36, 1.21),  -7.0,   44.0, 21.0),
        (458, (-0.62, 2.40, 1.18), -11.0,   62.0, 21.0),
        (484, (-0.96, 2.62, 1.14), -11.5,   12.0, 21.0),
        (512, (-1.20, 2.80, 0.99), -13.5,  -68.0, 21.0),
        (538, (-1.28, 2.86, 0.85), -15.0, -138.0, 21.0),
        (550, (-1.28, 2.86, 0.85), -15.0, -138.0, 21.0),
    ]
    for frame, loc, pitch_deg, yaw_deg, lens in keys:
        cam.location = loc
        cam.rotation_euler = _euler_from_pitch_yaw(pitch_deg, yaw_deg)
        cam.data.lens = lens
        cam.keyframe_insert(data_path="location", frame=frame)
        cam.keyframe_insert(data_path="rotation_euler", frame=frame)
        cam.data.keyframe_insert(data_path="lens", frame=frame)

    _set_bezier_handles(cam)
    _set_bezier_handles(cam.data)
    return cam, None


def setup_clip1_desktop(scene, col, lens_mm=17.5):
    """Desktop 16:9 Clip 1 (Frames 1..300, 10.0s @ 30fps): Calm straight hallway Steadicam walk framed for 16:9."""
    _ensure_door_and_mug_animation()
    cam = _create_direct_camera("Cam_Tour1_Desktop", "Cam_Tour1_Desktop_Target", col, lens_mm=lens_mm)
    cam.data.sensor_fit = "HORIZONTAL"

    keys = [
        (1,   (0.00, -4.36, 1.24), -1.8, 0.0, lens_mm),
        (34,  (0.00, -4.36, 1.24), -1.8, 0.0, lens_mm),
        (80,  (0.00, -3.22, 1.24), -2.0, 0.0, lens_mm),
        (130, (0.00, -1.60, 1.25), -2.8, 0.0, lens_mm),
        (180, (0.00,  0.00, 1.25), -2.5, 0.0, lens_mm),
        (235, (0.00,  1.50, 1.24), -2.0, 0.0, lens_mm),
        (280, (0.00,  2.38, 1.22), -1.5, 0.0, lens_mm),
        (292, (0.00,  2.42, 1.22), -1.5, 0.0, lens_mm),
        (300, (0.00,  2.42, 1.22), -1.5, 0.0, lens_mm),
    ]
    for frame, loc, pitch_deg, yaw_deg, lens in keys:
        cam.location = loc
        cam.rotation_euler = _euler_from_pitch_yaw(pitch_deg, yaw_deg)
        cam.data.lens = lens
        cam.keyframe_insert(data_path="location", frame=frame)
        cam.keyframe_insert(data_path="rotation_euler", frame=frame)
        cam.data.keyframe_insert(data_path="lens", frame=frame)

    _set_bezier_handles(cam)
    _set_bezier_handles(cam.data)
    return cam, None


def setup_clip2_desktop(scene, col, lens_mm=17.5):
    """Desktop 16:9 Clip 2 (Frames 401..550, 5.0s @ 30fps): Smooth clockwise glide into Oat-Boucle Cloud chair."""
    cam = _create_direct_camera("Cam_Tour2_Desktop", "Cam_Tour2_Desktop_Target", col, lens_mm=lens_mm)
    cam.data.sensor_fit = "HORIZONTAL"

    keys = [
        (401, (0.00,  2.42, 1.22),  -1.5,    0.0, lens_mm),
        (430, (-0.26, 2.36, 1.21),  -7.0,   44.0, lens_mm),
        (458, (-0.62, 2.40, 1.18), -11.0,   62.0, lens_mm),
        (484, (-0.96, 2.62, 1.14), -11.5,   12.0, lens_mm),
        (512, (-1.20, 2.80, 0.99), -13.5,  -68.0, lens_mm),
        (538, (-1.28, 2.86, 0.85), -15.0, -138.0, lens_mm),
        (550, (-1.28, 2.86, 0.85), -15.0, -138.0, lens_mm),
    ]
    for frame, loc, pitch_deg, yaw_deg, lens in keys:
        cam.location = loc
        cam.rotation_euler = _euler_from_pitch_yaw(pitch_deg, yaw_deg)
        cam.data.lens = lens
        cam.keyframe_insert(data_path="location", frame=frame)
        cam.keyframe_insert(data_path="rotation_euler", frame=frame)
        cam.data.keyframe_insert(data_path="lens", frame=frame)

    _set_bezier_handles(cam)
    _set_bezier_handles(cam.data)
    return cam, None


def render_apartment_bg_without_bookshelf(
    scene,
    col,
    out_path,
    width=1920,
    height=1080,
    samples=96,
    lens_mm=17.5,
    sensor_fit="HORIZONTAL",
    cam_name="Cam_ApartmentBg_Desktop",
):
    """Render bookshelf-free apartment backdrop aligned pixel-for-pixel to Clip 1's end pose."""
    _remove_obj_if_exists(cam_name)
    cam = _create_direct_camera(cam_name, f"{cam_name}_Target", col, lens_mm=lens_mm)
    cam.data.sensor_fit = sensor_fit
    cam.location = (0.00, 2.42, 1.22)
    cam.rotation_euler = _euler_from_pitch_yaw(-1.5, 0.0)

    root_names = [
        "Bookshelf_Root",
        "Light_ShelfTier_1",
        "Light_ShelfTier_2",
        "Light_ShelfTier_3",
        "Shelf_Vase01",
        "Shelf_Vase",
        "Shelf_VaseLip",
        "ShelfTop_Book_0",
        "ShelfTop_Book_1",
        "ShelfTop_Frame02",
        "ShelfTop_CandleTray",
        "ShelfTop_CandleA_Root",
        "ShelfTop_CandleB_Root",
        "Prop_Magnifier_Root",
    ]
    saved_hide = []
    seen = set()
    for rname in root_names:
        robj = bpy.data.objects.get(rname)
        if robj is None:
            continue
        stack = [robj]
        while stack:
            node = stack.pop()
            if node.name in seen:
                continue
            seen.add(node.name)
            saved_hide.append((node, node.hide_render))
            node.hide_render = True
            stack.extend(list(node.children))

    prev_cam = scene.camera
    prev_frame = scene.frame_current
    try:
        setup_cycles_video_render(scene, width=width, height=height, samples=samples, fps=30)
        scene.camera = cam
        scene.frame_set(CLIP1_END)
        scene.render.filepath = out_path
        bpy.ops.render.render(write_still=True)
        print(f"[room_tour] Rendered bookshelf-free backdrop ({len(saved_hide)} nodes hidden): {out_path}", flush=True)
    finally:
        for node, prev_hidden in saved_hide:
            node.hide_render = prev_hidden
        scene.camera = prev_cam
        scene.frame_set(prev_frame)
    return cam


def render_sit_backdrop(scene, cam, out_path, width, height, samples=96, frame=550):
    """Render seated Cloud-Armchair backdrop aligned pixel-for-pixel to Clip 2's end frame."""
    prev_cam = scene.camera
    prev_frame = scene.frame_current
    try:
        setup_cycles_video_render(scene, width=width, height=height, samples=samples, fps=30)
        scene.camera = cam
        scene.frame_set(frame)
        scene.render.filepath = out_path
        bpy.ops.render.render(write_still=True)
        print(f"[room_tour] Rendered sit backdrop {width}x{height} f{frame}: {out_path}", flush=True)
    finally:
        scene.camera = prev_cam
        scene.frame_set(prev_frame)
