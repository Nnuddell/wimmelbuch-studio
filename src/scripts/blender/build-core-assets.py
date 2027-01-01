import importlib
import os
import sys
import bpy

SCRIPT_DIR = (
    os.path.dirname(os.path.abspath(__file__))
    if "__file__" in globals()
    else os.environ.get("WIMMELBUCH_BLENDER_DIR")
    or os.path.join(os.getcwd(), "src", "scripts", "blender")
)
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import core_assets
importlib.reload(core_assets)

import styles.style_w01_mario as style_w01_mario
importlib.reload(style_w01_mario)

W01_LIB_DIR = os.path.join(core_assets.PROJECT_ROOT, "assets-3d", "library", "w01-pilzkoenigreich")
os.makedirs(W01_LIB_DIR, exist_ok=True)


def _render_cam(cam, filename):
    out = os.path.join(core_assets.SCRATCH_DIR, filename)
    bpy.context.scene.camera = cam
    bpy.context.scene.render.filepath = out
    bpy.ops.render.render(write_still=True)
    return out


def _export_parade(col_assets, col_stage, out_glb):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in list(col_assets.objects) + list(col_stage.objects):
        obj.select_set(True)
    core_assets.export_glb(out_glb, use_selection=True)
    bpy.ops.object.select_all(action="DESELECT")
    return os.path.getsize(out_glb)


def main():
    summary = {"default": {}, "w01_mario": {}}

    # --- PASS 1: Book-1–3 Comic Basis-Stamm-Set ---
    ctx_def = core_assets.build_core_parade("default")
    blend_def = os.path.join(core_assets.LIB_DIR, "core-parade.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_def)

    indiv_def = []
    for root, fname in ctx_def["assets"]:
        p = core_assets.export_single_asset(root, fname, out_dir=core_assets.LIB_DIR)
        indiv_def.append({"asset": root.name, "file": fname, "bytes": os.path.getsize(p)})

    parade_def = os.path.join(core_assets.PREVIEW_ASSET_DIR, "core-parade.glb")
    def_bytes = _export_parade(ctx_def["col_assets"], ctx_def["col_stage"], parade_def)
    def_renders = [
        _render_cam(ctx_def["cams"]["front"], "core-front.png"),
        _render_cam(ctx_def["cams"]["closeup_niemand"], "core-closeup-niemand.png"),
        _render_cam(ctx_def["cams"]["niemand_full"], "core-niemand-full.png"),
        _render_cam(ctx_def["cams"]["niemand_side"], "core-niemand-side.png"),
        _render_cam(ctx_def["cams"]["closeup_hand_r"], "core-hand-r.png"),
        _render_cam(ctx_def["cams"]["closeup_feet"], "core-feet.png"),
    ]
    summary["default"] = {
        "blend": blend_def,
        "parade_glb": parade_def,
        "parade_bytes": def_bytes,
        "individual": indiv_def,
        "renders": def_renders,
    }

    # --- PASS 2: World-1 (Book-1–3 Herr Niemand + Nintendo Shader + 5 W01 Props!) ---
    ctx_w01 = core_assets.build_core_parade("w01_mario")
    blend_w01 = os.path.join(W01_LIB_DIR, "core-w01-parade.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_w01)

    indiv_w01 = []
    for root, fname in ctx_w01["assets"]:
        p = core_assets.export_single_asset(root, fname, out_dir=W01_LIB_DIR)
        indiv_w01.append({"asset": root.name, "file": fname, "bytes": os.path.getsize(p)})

    parade_w01 = os.path.join(core_assets.PREVIEW_ASSET_DIR, "core-parade-w01.glb")
    w01_bytes = _export_parade(ctx_w01["col_assets"], ctx_w01["col_stage"], parade_w01)

    w01_renders = [
        _render_cam(ctx_w01["cams"]["front"], "core-w01-front.png"),
        _render_cam(ctx_w01["cams"]["closeup_niemand"], "core-w01-closeup-niemand.png"),
        _render_cam(ctx_w01["cams"]["niemand_full"], "core-w01-niemand-full.png"),
        _render_cam(ctx_w01["cams"]["closeup_hand_r"], "core-w01-hand-r.png"),
        _render_cam(ctx_w01["cams"]["back"], "core-w01-back.png"),
    ]
    bpy.context.scene.camera = ctx_w01["cams"]["front"]

    summary["w01_mario"] = {
        "blend": blend_w01,
        "parade_glb": parade_w01,
        "parade_bytes": w01_bytes,
        "individual": indiv_w01,
        "renders": w01_renders,
    }

    bpy.ops.object.select_all(action="DESELECT")
    return summary


if __name__ == "__main__":
    result = main()
