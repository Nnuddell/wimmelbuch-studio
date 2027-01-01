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

import packs.w01_pilzkoenigreich_assets as w01_pack
importlib.reload(w01_pack)

W01_LIB_DIR = os.path.join(core_assets.PROJECT_ROOT, "assets-3d", "library", "w01-pilzkoenigreich")
PREVIEW_W01_DIR = os.path.join(core_assets.SCRATCH_DIR, "trilogie2-w01-assets")


def _render_cam(cam, filename):
    out = os.path.join(core_assets.SCRATCH_DIR, filename)
    bpy.context.scene.camera = cam
    bpy.context.scene.render.filepath = out
    bpy.ops.render.render(write_still=True)
    return out


def export_single_asset_clean(root, filename, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    old_parent = root.parent
    old_mpi = root.matrix_parent_inverse.copy()
    old_loc = root.location.copy()
    old_rot = root.rotation_euler.copy()

    root.parent = None
    root.location = (0.0, 0.0, 0.0)
    root.rotation_euler = (0.0, 0.0, 0.0)
    bpy.context.view_layer.update()

    core_assets.select_hierarchy(root)
    out_path = os.path.join(out_dir, filename)
    core_assets.export_glb(out_path, use_selection=True)

    root.parent = old_parent
    root.matrix_parent_inverse = old_mpi
    root.location = old_loc
    root.rotation_euler = old_rot
    bpy.context.view_layer.update()
    return out_path


def _export_parade(col_assets, col_stage, out_glb):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in list(col_assets.objects) + list(col_stage.objects):
        obj.select_set(True)
    core_assets.export_glb(out_glb, use_selection=True)
    bpy.ops.object.select_all(action="DESELECT")
    return os.path.getsize(out_glb)


def main():
    os.makedirs(W01_LIB_DIR, exist_ok=True)
    os.makedirs(PREVIEW_W01_DIR, exist_ok=True)
    ctx = w01_pack.build_w01_pack_parade()
    blend_path = os.path.join(W01_LIB_DIR, "w01-pack-parade.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)

    indiv = []
    for root, fname in ctx["assets"]:
        p = export_single_asset_clean(root, fname, W01_LIB_DIR)
        indiv.append({"asset": root.name, "file": fname, "bytes": os.path.getsize(p)})

    sub_indiv = []
    for fname, sub_root in ctx["sub_props"].items():
        p = export_single_asset_clean(sub_root, fname, W01_LIB_DIR)
        sub_indiv.append({"asset": sub_root.name, "file": fname, "bytes": os.path.getsize(p)})

    parade_glb = os.path.join(PREVIEW_W01_DIR, "w01-pack-parade.glb")
    parade_bytes = _export_parade(ctx["col_assets"], ctx["col_stage"], parade_glb)

    renders = [
        _render_cam(ctx["cams"]["front"], "w01-pack-front.png"),
        _render_cam(ctx["cams"]["back"], "w01-pack-back.png"),
        _render_cam(ctx["cams"]["top34"], "w01-pack-top34.png"),
        _render_cam(ctx["cams"]["closeup_karts_toad"], "w01-pack-closeup-karts-toad.png"),
        _render_cam(ctx["cams"]["closeup_house_tree"], "w01-pack-closeup-house-tree.png"),
        _render_cam(ctx["cams"]["closeup_items_arch"], "w01-pack-closeup-items-arch.png"),
    ]
    bpy.context.scene.camera = ctx["cams"]["front"]
    bpy.ops.object.select_all(action="DESELECT")

    return {
        "blend": blend_path,
        "parade_glb": parade_glb,
        "parade_bytes": parade_bytes,
        "individual": indiv,
        "sub_individual": sub_indiv,
        "renders": renders,
    }


if __name__ == "__main__":
    result = main()
