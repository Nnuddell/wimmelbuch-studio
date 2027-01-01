import importlib
import json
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

import scenes.w01_pilzkoenigreich_diorama as w01_scene
importlib.reload(w01_scene)

W01_LIB_DIR = os.path.join(core_assets.PROJECT_ROOT, "assets-3d", "library", "w01-pilzkoenigreich")
BOOK_DIR = os.path.join(core_assets.PROJECT_ROOT, "books", "herr-niemand-3d-prototyp")
SCENE_DIR = os.path.join(BOOK_DIR, "assets", "scenes", "01-pilzkoenigreich-kart-stau")
CHAR_DIR = os.path.join(BOOK_DIR, "assets", "characters")
os.makedirs(W01_LIB_DIR, exist_ok=True)
os.makedirs(SCENE_DIR, exist_ok=True)
os.makedirs(CHAR_DIR, exist_ok=True)


def _setup_render_engine():
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.view_settings.view_transform = (
        "AgX" if "AgX" in [i.identifier for i in sc.view_settings.bl_rna.properties["view_transform"].enum_items] else "Filmic"
    )
    return "BLENDER_EEVEE"


def _render_with_fallback(cam, out_path, w=1280, h=720):
    sc = bpy.context.scene
    sc.camera = cam
    sc.render.resolution_x = w
    sc.render.resolution_y = h
    sc.render.filepath = out_path
    try:
        bpy.ops.render.render(write_still=True)
    except Exception:
        sc.render.engine = "CYCLES"
        sc.cycles.device = "CPU"
        sc.cycles.samples = 16
        sc.cycles.use_denoising = True
        bpy.ops.render.render(write_still=True)
    return out_path


def run(mode="build"):
    blend_path = os.path.join(W01_LIB_DIR, "w01-diorama-island.blend")
    world_glb = os.path.join(SCENE_DIR, "world.glb")
    meta_path = os.path.join(core_assets.SCRATCH_DIR, "w01-island-meta.json")

    if mode == "build":
        ctx = w01_scene.build_w01_island_scene()
        bpy.ops.wm.save_as_mainfile(filepath=blend_path)

        # Compute total triangles BEFORE merge (for anim + targets)
        extra_tris = 0
        for col in (ctx["col_anim"], ctx["col_targets"]):
            for o in col.all_objects:
                if o.type == "MESH" and o.data:
                    o.data.calc_loop_triangles()
                    extra_tris += len(o.data.loop_triangles)

        w01_scene.deduplicate_materials()
        merged_col = core_assets.ensure_collection("W01_STATIC_MERGED")
        merged_objs, static_tris = w01_scene.merge_collection_by_material(ctx["col_static"], merged_col)

        # Mobile-first targeted C++ Decimate on heavy non-decal static meshes (tires, chrome, foliage, bumper)
        skip_dec_tokens = ("badge", "finish", "rainbow", "glitch", "face", "creeper", "screen")
        for o in merged_objs:
            if any(tok in o.name.lower() for tok in skip_dec_tokens):
                continue
            o.data.calc_loop_triangles()
            if len(o.data.loop_triangles) >= 8000:
                bpy.ops.object.select_all(action="DESELECT")
                o.select_set(True)
                bpy.context.view_layer.objects.active = o
                mod = o.modifiers.new("MobileDecimate", "DECIMATE")
                mod.ratio = 0.40
                bpy.ops.object.modifier_apply(modifier=mod.name)

        # Also lighten repeated non-badge meshes inside non-Niemand target karts (tire/chrome/bumper)
        decimated_mesh_ids = set()
        for col in (ctx["col_anim"], ctx["col_targets"]):
            for o in col.all_objects:
                if o.type != "MESH" or not o.data or o.data.name in decimated_mesh_ids:
                    continue
                if o.name.startswith("HN_") or any(tok in o.name.lower() for tok in skip_dec_tokens):
                    continue
                o.data.calc_loop_triangles()
                if len(o.data.loop_triangles) >= 600:
                    mat_name = o.data.materials[0].name.lower() if (o.data.materials and o.data.materials[0]) else ""
                    if any(k in mat_name for k in ("tire", "chrome", "bumper", "kart_body", "kart_acc", "kart_rim", "leaf")):
                        bpy.ops.object.select_all(action="DESELECT")
                        o.select_set(True)
                        bpy.context.view_layer.objects.active = o
                        mod = o.modifiers.new("MobileDecimate", "DECIMATE")
                        mod.ratio = 0.42
                        bpy.ops.object.modifier_apply(modifier=mod.name)
                        decimated_mesh_ids.add(o.data.name)

        # Recompute final exact triangle totals after decimation
        static_tris = 0
        for o in merged_col.all_objects:
            if o.type == "MESH" and o.data:
                o.data.calc_loop_triangles()
                static_tris += len(o.data.loop_triangles)
        extra_tris = 0
        for col in (ctx["col_anim"], ctx["col_targets"]):
            for o in col.all_objects:
                if o.type == "MESH" and o.data:
                    o.data.calc_loop_triangles()
                    extra_tris += len(o.data.loop_triangles)

        bpy.ops.object.select_all(action="DESELECT")
        for obj in list(merged_col.all_objects) + list(ctx["col_anim"].all_objects) + list(ctx["col_targets"].all_objects):
            obj.select_set(True)

        bpy.ops.export_scene.gltf(
            filepath=world_glb,
            export_format="GLB",
            use_selection=True,
            export_apply=True,
            export_yup=True,
            export_texcoords=True,
            export_normals=True,
            export_materials="EXPORT",
            export_image_format="WEBP",
            export_image_quality=72,
        )
        bpy.ops.object.select_all(action="DESELECT")

        meta_out = {
            "blend": blend_path,
            "world_glb": world_glb,
            "world_glb_bytes": os.path.getsize(world_glb),
            "merged_static_meshes": len(merged_objs),
            "static_tris": static_tris,
            "extra_tris": extra_tris,
            "total_tris": static_tris + extra_tris,
            "target_names": [t[0].name for t in ctx["targets"]],
            "zones": ctx["zone_meta"],
            "targets": ctx["target_meta"],
        }
        with open(meta_path, "w", encoding="utf-8") as f:
            json.dump(meta_out, f, indent=2, ensure_ascii=False)
        return meta_out

    if mode == "render":
        engine = _setup_render_engine()
        def cam(name):
            c = bpy.data.objects.get(name)
            if c is None:
                raise RuntimeError(f"Missing camera {name} in {blend_path}")
            return c

        verify_renders = [
            _render_with_fallback(cam("CAM_overview"), os.path.join(core_assets.SCRATCH_DIR, "w01-island-overview.png"), 1280, 720),
            _render_with_fallback(cam("CAM_back"), os.path.join(core_assets.SCRATCH_DIR, "w01-island-back.png"), 1280, 720),
            _render_with_fallback(cam("CAM_pitlane"), os.path.join(core_assets.SCRATCH_DIR, "w01-island-pitlane.png"), 1280, 720),
            _render_with_fallback(cam("CAM_grandstand"), os.path.join(core_assets.SCRATCH_DIR, "w01-island-grandstand.png"), 1280, 720),
            _render_with_fallback(cam("CAM_rainbow"), os.path.join(core_assets.SCRATCH_DIR, "w01-island-rainbow.png"), 1280, 720),
            _render_with_fallback(cam("CAM_village"), os.path.join(core_assets.SCRATCH_DIR, "w01-island-village.png"), 1280, 720),
        ]
        cover_png = _render_with_fallback(cam("CAM_cover"), os.path.join(BOOK_DIR, "assets", "cover.png"), 1600, 900)
        scene_png = _render_with_fallback(cam("CAM_overview"), os.path.join(SCENE_DIR, "scene.png"), 1600, 900)
        avatars = [
            _render_with_fallback(cam("CAM_av_niemand"), os.path.join(CHAR_DIR, "niemand-avatar.png"), 512, 512),
            _render_with_fallback(cam("CAM_av_navibot"), os.path.join(CHAR_DIR, "navibot-avatar.png"), 512, 512),
            _render_with_fallback(cam("CAM_av_thermos"), os.path.join(CHAR_DIR, "thermos-avatar.png"), 512, 512),
            _render_with_fallback(cam("CAM_av_lootbox"), os.path.join(CHAR_DIR, "lootbox-avatar.png"), 512, 512),
            _render_with_fallback(cam("CAM_av_toad"), os.path.join(SCENE_DIR, "speaker-toad.png"), 512, 512),
        ]
        return {
            "engine": bpy.context.scene.render.engine,
            "initial_engine": engine,
            "verify_renders": verify_renders,
            "cover_png": cover_png,
            "scene_png": scene_png,
            "avatars": avatars,
        }

    raise ValueError(f"Unknown mode: {mode}")


if __name__ == "__main__":
    result = run(globals().get("BUILD_MODE", "build"))
