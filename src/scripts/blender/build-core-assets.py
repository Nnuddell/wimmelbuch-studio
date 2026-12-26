import importlib
import os
import sys
import bpy

SCRIPT_DIR = r"c:\Users\Jannik Haupt\Downloads\Bücher\wimmelbuch-studio\src\scripts\blender"
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import core_assets

importlib.reload(core_assets)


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

    # --- PASS 1: Standard Core Set ---
    ctx_def = core_assets.build_core_parade("default")
    blend_def = os.path.join(core_assets.LIB_DIR, "core-parade.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_def)

    indiv = []
    for root, fname in ctx_def["assets"]:
        p = core_assets.export_single_asset(root, fname)
        indiv.append({"asset": root.name, "file": fname, "bytes": os.path.getsize(p)})

    parade_def = os.path.join(core_assets.PREVIEW_ASSET_DIR, "core-parade.glb")
    def_bytes = _export_parade(ctx_def["col_assets"], ctx_def["col_stage"], parade_def)

    def_renders = [
        _render_cam(ctx_def["cams"]["front"], "core-front.png"),
        _render_cam(ctx_def["cams"]["back"], "core-back.png"),
        _render_cam(ctx_def["cams"]["closeup_niemand"], "core-closeup-niemand.png"),
        _render_cam(ctx_def["cams"]["closeup_props"], "core-closeup-props.png"),
    ]
    bpy.context.scene.camera = ctx_def["cams"]["front"]

    summary["default"] = {
        "blend": blend_def,
        "parade_glb": parade_def,
        "parade_bytes": def_bytes,
        "individual": indiv,
        "renders": def_renders,
    }

    # --- PASS 2: World 1 (Pilzkönigreich-Kart-Stau) Adapted Core Set ---
    ctx_w01 = core_assets.build_core_parade("w01_mario")
    blend_w01 = os.path.join(core_assets.LIB_DIR, "core-parade-w01.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_w01)

    parade_w01 = os.path.join(core_assets.PREVIEW_ASSET_DIR, "core-parade-w01.glb")
    w01_bytes = _export_parade(ctx_w01["col_assets"], ctx_w01["col_stage"], parade_w01)

    w01_renders = [
        _render_cam(ctx_w01["cams"]["front"], "core-w01-front.png"),
        _render_cam(ctx_w01["cams"]["closeup_niemand"], "core-w01-closeup-niemand.png"),
    ]
    bpy.context.scene.camera = ctx_w01["cams"]["front"]

    summary["w01_mario"] = {
        "blend": blend_w01,
        "parade_glb": parade_w01,
        "parade_bytes": w01_bytes,
        "renders": w01_renders,
    }

    # Reload clean default scene so Blender stays ready with the Stamm-Set open
    bpy.ops.wm.open_mainfile(filepath=blend_def)
    bpy.ops.object.select_all(action="DESELECT")
    return summary


result = main()
