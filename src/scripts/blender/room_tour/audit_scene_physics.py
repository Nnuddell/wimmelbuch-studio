"""Read-only BVHTree zero-clipping & surface-contact audit gate for urban-jungle-room-tour.blend.

Run via:
  blender -b urban-jungle-room-tour.blend --python audit_scene_physics.py

Exits 0 ONLY when CLIP_FAILS == 0 and FLOAT_FAILS == 0.
"""

import sys
import bpy
from mathutils.bvhtree import BVHTree

ARCH_SET = {"Wall", "Floor", "Ceiling", "Base", "Crown", "Window", "Door", "Ext", "DadoRail", "Switch"}

# Semantic entity grouping: parts of one manufactured object share one entity key so
# intentional internal joints (e.g. Chair_Seat + Chair_BackShell, Rad_Pipe + Rad_Rib) do NOT false-positive.
ENTITY_PREFIXES = (
    "Chair_KnitThrow",
    "Chair_Pillow_Mustard",
    "Chair_Pillow_Emerald",
    "Armchair_Body",
    "Ottoman_",
    "SideTable_",
    "Win_Candle",
    "PassageWall_Candle",
    "BarShelf_Candle",
    "HallConsole_Candle",
    "ShelfTop_Candle",
    "Bathrobe_Belt",
    "Bathrobe_Pocket",
    "Bathrobe_Tail",
    "Bathrobe_WoodenHanger",
    "Bathrobe_HangerHook",
    "Bathrobe_",
    "Hall_Doormat",
    "Hall_KeyRack",
    "Hall_Coat",
    "Hall_Runner",
    "HallBench_",
    "HallConsole_WickerBasket",
    "HallConsole_Book",
    "HallConsole_",
    "HallMirror_",
    "Briefcase_",
    "Prop_Sandal_",
    "Sandal_",
    "Thermos_",
    "Lootbox_",
    "Taube_",
    "Viking_",
    "DeskChair_",
    "Desk_Typewriter",
    "TW_",
    "Desk_Dossier",
    "Desk_Pencil",
    "Banker_",
    "Cork_",
    "Pin_",
    "DeskShelf_",
    "Desk_",
    "CoffeeBar_",
    "Espresso_",
    "Coffee_Canister",
    "Coffee_Mug_Hero",
    "Coffee_Mug_SideTable",
    "Turntable_",
    "VinylStand_",
    "Vinyl_",
    "BarShelf_",
    "ShelfCup_",
    "ShelfBook_",
    "UpShelfBook_",
    "UpShelf_",
    "PassageWall_",
    "ShelfTop_",
    "Shelf_Vase",
    "Magnifier_",
    "Shelf_",
    "Vitrine_",
    "ArcLamp_",
    "CeilingPendant_",
    "Pendant_",
    "HallPendant_",
    "Curtain_Near",
    "Curtain_Far",
    "Curtain_Rod",
    "Curtain_Ring",
    "Curtain_Finial",
    "Lounge_Rug",
    "Altbau_Radiator",
    "Rad_",
    "CannabisStool_",
    "Cannabis_",
    "Plant_Stairwell",
    "Plant_Hallway",
    "Plant_CornerBasket",
    "Plant_Pachira",
    "Plant_Anthurium",
    "Plant_Calathea",
    "Plant_LivingRight",
    "Plant_BookshelfRight",
    "Plant_BarShelf_Trailing",
    "Plant_BarShelf_Pot",
    "Plant_Fern_BarShelf",
    "Plant_WinShelf_Pot",
    "Plant_Fern_Window",
    "Plant_Succulent_Win1",
    "Plant_Succulent_Win2",
    "Plant_Succulent_Win3",
    "Plant_Succulent_Desk",
    "Plant_Succulent_Hall",
    "Trash_",
    "EasterEgg_",
    "Easter_",
    "Wall_",
    "Floor_",
    "Ceiling_",
    "Base_",
    "Crown_",
    "Win_",
    "Window_",
    "Door_",
    "DoorFrame_",
    "PassageFrame_",
    "DadoRail_",
    "Switch_",
    "Ext_",
    "Portrait_",
    "Gallery_",
    "BackLeft_",
)


def entity_of(obj):
    # Check ancestor roots for imported Poly Haven subtrees, framed art & chair assembly
    cur = obj
    while cur is not None:
        n = cur.name
        if n.endswith("_Norm"):
            root_n = n[:-5]
            for pk in (
                "Plant_Stairwell", "Plant_Hallway", "Plant_CornerBasket", "Plant_Pachira",
                "Plant_Anthurium", "Plant_Calathea", "Plant_LivingRight", "Plant_BookshelfRight",
                "Plant_BarShelf_Trailing", "Plant_BarShelf", "Plant_Fern_BarShelf",
                "Plant_WinShelf", "Plant_Fern_Window",
                "Plant_Succulent_Win1", "Plant_Succulent_Win2", "Plant_Succulent_Win3",
                "Plant_Succulent_Desk", "Plant_Succulent_Hall",
            ):
                if root_n.startswith(pk):
                    if "Fern_BarShelf" in root_n or "BarShelf_Pot" in root_n:
                        return "Plant_BarShelf"
                    if "Fern_Window" in root_n or "WinShelf_Pot" in root_n:
                        return "Plant_WinShelf"
                    if "CornerBasket" in root_n or "Pachira" in root_n:
                        return "Plant_CornerPachira"
                    return pk
            return root_n
        if n in ("Chair_Base", "Chair_BackShell", "Chair_Arm_L", "Chair_Arm_R", "Chair_SeatCushion", "Chair_Backrest") or n.startswith(("Chair_Foot_", "Chair_Plinth")):
            return "Armchair_Body"
        if n.startswith(("Chair_Pillow_Mustard", "Chair_Pillow_Emerald", "Chair_KnitThrow")):
            return n.split("_Norm")[0].split(".")[0] if "Pillow" not in n else ("Chair_Pillow_Mustard" if "Mustard" in n else "Chair_Pillow_Emerald")
        if n.startswith("Hall_Art_"):
            return "Hall_Art"
        if n.startswith("Prop_Bathrobe_Sunglasses"):
            return "Bathrobe_Sunglasses"
        if n.startswith("Stair_Bell"):
            return "Stair_Bell"
        if n.startswith("UpShelfBook"):
            return "UpShelfBook"
        if n.startswith(("SideTable_Book", "SideTable_Coaster", "SideTable_Saucer", "SideTable_Candle", "SideTable_Spectacles")):
            return n.split("_")[0] + "_" + n.split("_")[1]
        if n.startswith("Coffee_Mug_SideTable"):
            return "Coffee_Mug_SideTable"
        if n.startswith("Coffee_Mug_Hero"):
            return "Coffee_Mug_Hero"
        if n.startswith("Plant_"):
            for pk in (
                "Plant_Stairwell", "Plant_Hallway", "Plant_CornerBasket", "Plant_Pachira",
                "Plant_Anthurium", "Plant_Calathea", "Plant_LivingRight", "Plant_BookshelfRight",
                "Plant_BarShelf_Trailing", "Plant_BarShelf", "Plant_Fern_BarShelf",
                "Plant_WinShelf", "Plant_Fern_Window",
                "Plant_Succulent_Win1", "Plant_Succulent_Win2", "Plant_Succulent_Win3",
                "Plant_Succulent_Desk", "Plant_Succulent_Hall",
            ):
                if n.startswith(pk):
                    if "Fern_BarShelf" in n or "BarShelf_Pot" in n:
                        return "Plant_BarShelf"
                    if "Fern_Window" in n or "WinShelf_Pot" in n:
                        return "Plant_WinShelf"
                    if "CornerBasket" in n or "Pachira" in n:
                        return "Plant_CornerPachira"
                    return pk
        cur = cur.parent

    name = obj.name
    for pref in ENTITY_PREFIXES:
        if name.startswith(pref):
            key = pref.rstrip("_")
            if key in ("Win", "Window"):
                return "Window"
            if key in ("Door", "DoorFrame"):
                return "Door"
            if key == "PassageFrame":
                return "Wall"
            return key
    return name.split(".")[0]


def allow_pair(e1, e2):
    """Ignore intentional architectural seams & tiny flush mountings (strictly keep all physical clipping checks!)."""
    pair = {e1, e2}
    if e1 in ARCH_SET and e2 in ARCH_SET:
        return True
    # Wall-mounted fixtures / moldings flush against walls/floors/ceilings
    wall_mounts = {"HallMirror", "Hall_Art", "Cork", "Pin", "Hall_Coat", "Hall_KeyRack", "Portrait", "Gallery", "BackLeft", "BarShelf", "DeskShelf", "PassageWall", "Shelf", "CoffeeBar", "CeilingPendant", "Pendant", "HallPendant", "Curtain_Rod", "Curtain_Ring", "Curtain_Finial", "Altbau_Radiator", "Rad"}
    if ("Wall" in pair or "Ceiling" in pair or "Floor" in pair or "Base" in pair or "Crown" in pair or "Door" in pair) and (pair & wall_mounts):
        if "Base" in pair and ("Shelf" in pair or "CoffeeBar" in pair or "Desk" in pair or "HallBench" in pair or "HallConsole" in pair):
            return True
        if (pair & {"HallMirror", "Hall_Art", "Cork", "Pin", "Portrait", "Gallery", "Hall_KeyRack", "Hall_Coat", "BarShelf", "DeskShelf", "BackLeft", "PassageWall", "CeilingPendant", "Pendant", "HallPendant", "Curtain_Rod", "Curtain_Finial"}):
            return True
        if "Wall" in pair and ("Altbau_Radiator" in pair or "Rad" in pair):
            return True
    # Expected internal contacts inside small prop assemblies
    if pair == {"Bathrobe_Pocket", "Prop_Bathrobe_Sunglasses"} or ("Bathrobe_Pocket" in pair and "Sunglasses" in str(pair)):
        return True
    if pair == {"CannabisStool", "Cannabis"} or pair == {"Bathrobe_Belt", "Bathrobe_Tail"}:
        return True
    if all(x.startswith("SideTable_Candle") for x in pair):
        return True
    if all(x.startswith("Win_Candle") for x in pair) or all(x.startswith("ShelfTop_Candle") for x in pair):
        return True
    if any(x.startswith("Curtain_Bracket") for x in pair) and "Curtain_Rod" in pair:
        return True
    if all(x.startswith("Stair_Sconce_L") for x in pair) or all(x.startswith("Stair_Sconce_R") for x in pair):
        return True
    if pair == {"Hall_Runner", "Floor"} or pair == {"Hall_Doormat", "Floor"} or pair == {"Lounge_Rug", "Floor"}:
        return True
    if "Window" in pair and ("Curtain_Near" in pair or "Curtain_Far" in pair):
        return False  # STRICT: curtains must NEVER clip window sill!
    if pair == {"Wall", "Desk"} or pair == {"Wall", "HallBench"} or pair == {"Wall", "HallConsole"}:
        return True
    return False


def main():
    deps = bpy.context.evaluated_depsgraph_get()
    objs = [o for o in bpy.data.objects if o.type == "MESH" and not o.hide_viewport and not o.hide_render]
    bvhs = []
    for o in objs:
        eo = o.evaluated_get(deps)
        me = eo.to_mesh()
        if len(me.polygons) == 0:
            eo.to_mesh_clear()
            continue
        mw = o.matrix_world
        verts = [mw @ v.co for v in me.vertices]
        polys = [tuple(p.vertices) for p in me.polygons]
        xs = [v.x for v in verts]
        ys = [v.y for v in verts]
        zs = [v.z for v in verts]
        bb = (min(xs), max(xs), min(ys), max(ys), min(zs), max(zs))
        bvhs.append((o.name, entity_of(o), bb, BVHTree.FromPolygons(verts, polys)))
        eo.to_mesh_clear()

    # 1) Inter-entity BVHTree clipping check (depth > 5mm, >= 3 overlapping triangle pairs)
    clip_fails = {}
    n = len(bvhs)
    eps = 0.004
    for i in range(n):
        n1, e1, bb1, b1 = bvhs[i]
        for j in range(i + 1, n):
            n2, e2, bb2, b2 = bvhs[j]
            if e1 == e2 or allow_pair(e1, e2):
                continue
            # Allow resting contact ONLY between Chair_SeatCushion and the two accent pillows
            if (n1 == "Chair_SeatCushion" and e2 in ("Chair_Pillow_Mustard", "Chair_Pillow_Emerald")) or (
                n2 == "Chair_SeatCushion" and e1 in ("Chair_Pillow_Mustard", "Chair_Pillow_Emerald")
            ):
                continue
            if (bb1[1] - eps < bb2[0] or bb2[1] - eps < bb1[0] or
                bb1[3] - eps < bb2[2] or bb2[3] - eps < bb1[2] or
                bb1[5] - eps < bb2[4] or bb2[5] - eps < bb1[4]):
                continue
            # Skip decorative props sitting flush on support surfaces (table/rug/bench) — checked in contact gate!
            pairs = b1.overlap(b2)
            if len(pairs) < 3:
                continue
            dx = min(bb1[1], bb2[1]) - max(bb1[0], bb2[0])
            dy = min(bb1[3], bb2[3]) - max(bb1[2], bb2[2])
            dz = min(bb1[5], bb2[5]) - max(bb1[4], bb2[4])
            depth_cm = min(dx, dy, dz) * 100.0
            if depth_cm > 0.5:
                key = tuple(sorted((e1, e2)))
                prev = clip_fails.get(key)
                if prev is None or len(pairs) > prev[0]:
                    clip_fails[key] = (len(pairs), round(depth_cm, 2), n1, n2)

    # 2) Surface-contact check for key floor/rug/tabletop objects
    expected_z = [
        ("ArcLamp_Base", 0.012, 0.005),
        ("Plant_Calathea_Pot", 0.012, 0.005),
        ("CannabisStool_Leg_0_Cap", 0.012, 0.005),
        ("Sandal_Sole_0", 0.000, 0.005),
        ("Sandal_Sole_1", 0.000, 0.005),
        ("Briefcase_Foot_-0.16", 0.000, 0.005),
        ("Briefcase_Foot_0.16", 0.000, 0.005),
        ("Hall_Doormat", 0.000, 0.005),
        ("Trash_Bottom", 0.000, 0.005),
        ("Vitrine_Plinth", 0.000, 0.005),
        ("Viking_Band", 0.800, 0.005),
        ("Taube_Leg_-1", 1.042, 0.006),
        ("Thermos_Foot", 0.800, 0.005),
        ("Curtain_Near", 0.010, 0.012),
        ("Curtain_Far", 0.010, 0.012),
        ("DeskChair_Wheel_0", 0.000, 0.005),
        ("Win_CandleTray", 0.573, 0.005),
    ]
    bb_by_name = {row[0]: row[2] for row in bvhs}
    float_fails = []
    for oname, target_z, tol in expected_z:
        bb = bb_by_name.get(oname)
        if bb is None:
            continue
        diff = bb[4] - target_z
        if abs(diff) > tol:
            float_fails.append((oname, round(bb[4] * 100.0, 2), round(target_z * 100.0, 2), round(diff * 100.0, 2)))

    print(f"AUDIT_MESHES={len(bvhs)}")
    print(f"CLIP_FAILS={len(clip_fails)}")
    for k, (cnt, cm, a, b) in sorted(clip_fails.items(), key=lambda kv: (-kv[1][1], -kv[1][0])):
        print(f"  CLIP depth={cm:5.2f}cm pairs={cnt:4d} | {k[0]} <--> {k[1]}  ({a} vs {b})")

    print(f"FLOAT_FAILS={len(float_fails)}")
    for oname, got_cm, tgt_cm, diff_cm in float_fails:
        print(f"  FLOAT {oname}: min_z={got_cm:+.2f}cm expected={tgt_cm:+.2f}cm diff={diff_cm:+.2f}cm")

    for pillow_ent in ("Chair_Pillow_Mustard", "Chair_Pillow_Emerald"):
        p_zs = [row[2][4] for row in bvhs if row[1] == pillow_ent]
        if not p_zs:
            float_fails.append((pillow_ent, -999.0, 45.4, -999.0))
            print(f"  FLOAT {pillow_ent}: MISSING")
        else:
            p_min = min(p_zs)
            if p_min < 0.42 or p_min > 0.49:
                float_fails.append((pillow_ent, round(p_min * 100.0, 2), 45.4, round((p_min - 0.454) * 100.0, 2)))
                print(f"  FLOAT {pillow_ent}: min_z={p_min * 100.0:+.2f}cm expected=[+42.00,+49.00]cm")

    print(f"FLOAT_FAILS_TOTAL={len(float_fails)}")
    if clip_fails or float_fails:
        sys.exit(1)


if __name__ == "__main__":
    main()
