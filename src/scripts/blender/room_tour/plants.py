"""Urban Jungle 3D plants (v3): Real CC0 Poly Haven botanical models + botanical alpha-cutout 7-fingered Cannabis plant (NO bookshelf plant!)."""

import math
import os
import bpy
import bmesh
from mathutils import Vector
from .architecture import link_obj
from .furniture import _make_cylinder, _add_tapered_leg
from .polyhaven import import_polyhaven_model


def _model_path(polyhaven_cache, asset_id, res="1k"):
    if not polyhaven_cache:
        return None
    p = os.path.join(polyhaven_cache, "models", asset_id, f"{asset_id}_{res}.blend")
    return p if os.path.isfile(p) else None


def _make_fluted_pot(name, r_bot, r_top, height, location, mat_pot, mat_soil, col, parent=None, fluted=True):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    segs = 48 if fluted else 32
    nz = 8
    rings = []
    for iz in range(nz + 1):
        fz = iz / nz
        z = fz * height
        r_base = r_bot + (r_top - r_bot) * (fz ** 0.85)
        ring = []
        for i in range(segs):
            ang = 2.0 * math.pi * i / segs
            flute = math.sin(ang * 24.0) * 0.0045 if (fluted and 0.08 < fz < 0.94) else 0.0
            r = r_base + flute
            ring.append(bm.verts.new((math.cos(ang) * r, math.sin(ang) * r, z)))
        rings.append(ring)
    c_bot = bm.verts.new((0.0, 0.0, 0.0))
    for i in range(segs):
        bm.faces.new((c_bot, rings[0][(i + 1) % segs], rings[0][i]))
    for iz in range(nz):
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((rings[iz][i], rings[iz][ni], rings[iz + 1][ni], rings[iz + 1][i]))
    lip_in = [bm.verts.new((math.cos(2 * math.pi * i / segs) * (r_top - 0.016), math.sin(2 * math.pi * i / segs) * (r_top - 0.016), height)) for i in range(segs)]
    lip_drop = [bm.verts.new((math.cos(2 * math.pi * i / segs) * (r_top - 0.018), math.sin(2 * math.pi * i / segs) * (r_top - 0.018), height - 0.045)) for i in range(segs)]
    for i in range(segs):
        ni = (i + 1) % segs
        bm.faces.new((rings[-1][i], rings[-1][ni], lip_in[ni], lip_in[i]))
        bm.faces.new((lip_in[i], lip_in[ni], lip_drop[ni], lip_drop[i]))
    bm.to_mesh(mesh)
    bm.free()
    pot = bpy.data.objects.new(name, mesh)
    pot.location = location
    for p in pot.data.polygons:
        p.use_smooth = True
    pot.data.materials.append(mat_pot)
    link_obj(pot, col)
    if parent is not None:
        pot.parent = parent
    soil_z = location[2] + height - 0.028
    _make_cylinder(name + "_Soil", r_top - 0.018, 0.024, (location[0], location[1], soil_z), mat_soil, col, vertices=24, parent=parent)
    return soil_z + 0.010


def _make_stem(name, p0, p1, r0, r1, mat, col, parent=None):
    v0, v1 = Vector(p0), Vector(p1)
    ctrl = (v0 + v1) * 0.5 + Vector((0.0, 0.0, 0.032))
    c = bpy.data.curves.new(name + "_Curve", type="CURVE")
    c.dimensions = "3D"
    c.bevel_depth = 1.0
    c.bevel_resolution = 3
    sp = c.splines.new("BEZIER")
    sp.bezier_points.add(2)
    for idx, (pt, rad) in enumerate([(v0, r0), (ctrl, (r0 + r1) * 0.5), (v1, r1)]):
        sp.bezier_points[idx].co = pt
        sp.bezier_points[idx].radius = rad
        sp.bezier_points[idx].handle_left_type = "AUTO"
        sp.bezier_points[idx].handle_right_type = "AUTO"
    obj = bpy.data.objects.new(name, c)
    obj.data.materials.append(mat)
    link_obj(obj, col)
    if parent is not None:
        obj.parent = parent
    return obj


def _make_botanical_leaf_card(name, location, rotation, size, mat, col, parent=None, droop=0.042, cup=0.018):
    """4x4 gently arched & V-cupped UV quad for botanical alpha-cutout 7-fingered Cannabis leaf."""
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()
    nx, ny = 4, 4
    verts = []
    uvs = []
    for iy in range(ny + 1):
        v = iy / ny  # 0 at petiole base -> 1 at leaf tip
        row = []
        uv_row = []
        for ix in range(nx + 1):
            u = ix / nx  # 0 left -> 1 right
            lx = (u - 0.5) * size
            ly = v * size * 0.96
            # Parabolic downward droop along V + gentle V-cupping along U for crisp 3D highlights
            lz = -droop * (v * v) * size + cup * abs(u - 0.5) * 2.0 * size * math.sin(v * math.pi * 0.9)
            row.append(bm.verts.new((lx, ly, lz)))
            uv_row.append((u, v))
        verts.append(row)
        uvs.append(uv_row)
    for iy in range(ny):
        for ix in range(nx):
            f = bm.faces.new((verts[iy][ix], verts[iy][ix + 1], verts[iy + 1][ix + 1], verts[iy + 1][ix]))
            for lp, uv in zip(f.loops, [uvs[iy][ix], uvs[iy][ix + 1], uvs[iy + 1][ix + 1], uvs[iy + 1][ix]]):
                lp[uv_layer].uv = uv
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    obj.rotation_euler = rotation
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.materials.append(mat)
    link_obj(obj, col)
    if parent is not None:
        obj.parent = parent
    return obj


def build_cannabis_on_stool(location, mats, col):
    """Charming 3-legged oak stool + terracotta pot + botanical alpha-cutout 7-fingered Cannabis plant."""
    stool = bpy.data.objects.new("CannabisStool_Root", None)
    stool.location = location
    link_obj(stool, col)
    seat_z = 0.48
    _make_cylinder("CannabisStool_Top", 0.20, 0.032, (0.0, 0.0, seat_z - 0.016), mats["oak"], col, vertices=32, parent=stool)
    for i in range(3):
        ang = math.radians(i * 120.0 + 35.0)
        _add_tapered_leg(
            f"CannabisStool_Leg_{i}",
            (math.cos(ang) * 0.11, math.sin(ang) * 0.11, seat_z - 0.032),
            (math.cos(ang) * 0.18, math.sin(ang) * 0.18, 0.0),
            0.018, 0.013, mats["oak"], mats["brass"], col, parent=stool,
        )
    soil_z = _make_fluted_pot("Cannabis_Pot", 0.088, 0.125, 0.19, (0.0, 0.0, seat_z), mats["terracotta"], mats["soil"], col, parent=stool, fluted=False)
    _make_cylinder("Cannabis_PotRim", 0.132, 0.030, (0.0, 0.0, seat_z + 0.176), mats["terracotta"], col, vertices=28, parent=stool)

    stem_top = soil_z + 0.45
    _make_stem("Cannabis_MainStem", (0.0, 0.0, soil_z), (0.008, -0.006, stem_top), 0.0075, 0.0032, mats["stem_green"], col, parent=stool)

    # 18 organically arranged 7-fingered fan leaves across 4 tiers (~1.16m total top height!)
    tiers = [
        (soil_z + 0.11, 5, 0.245, 0.082, -26.0, 0.0),
        (soil_z + 0.21, 5, 0.230, 0.072, -16.0, 38.0),
        (soil_z + 0.31, 4, 0.205, 0.056, -4.0, 16.0),
        (soil_z + 0.39, 4, 0.172, 0.038, 12.0, 56.0),
    ]
    for ti, (tz, count, card_sz, petiole, pitch_deg, deg_off) in enumerate(tiers):
        for j in range(count):
            ang = math.radians(deg_off + j * (360.0 / count) + (ti * 13 % 11) - 5.0)
            tip = (math.cos(ang) * petiole, math.sin(ang) * petiole, tz + 0.030 + 0.008 * (j % 2))
            _make_stem(f"Cannabis_Petiole_{ti}_{j}", (0.0, 0.0, tz), tip, 0.0032, 0.0019, mats["stem_green"], col, parent=stool)
            roll = math.radians(((j % 3) - 1) * 9.0)
            pitch = math.radians(pitch_deg + ((j % 2) * 8.0 - 4.0))
            _make_botanical_leaf_card(
                f"Cannabis_LeafCard_{ti}_{j}",
                tip,
                (pitch, roll, ang - math.pi * 0.5),
                card_sz * (0.94 + 0.12 * ((j + ti) % 2)),
                mats["leaf_cannabis"],
                col,
                parent=stool,
                droop=0.22 if ti < 2 else 0.16,
                cup=0.09,
            )

    # 4 smaller upright crown leaves at top node
    for j in range(4):
        ang = math.radians(j * 90.0 + 22.0)
        tip = (0.008 + math.cos(ang) * 0.016, -0.006 + math.sin(ang) * 0.016, stem_top - 0.008)
        _make_botanical_leaf_card(
            f"Cannabis_Crown_{j}",
            tip,
            (math.radians(32.0 + (j % 2) * 8.0), math.radians((j - 1.5) * 6.0), ang - math.pi * 0.5),
            0.135,
            mats["leaf_cannabis"],
            col,
            parent=stool,
            droop=0.12,
            cup=0.10,
        )


def build_all_plants(mats, col, polyhaven_cache=None):
    """Populate the apartment with real CC0 Poly Haven plants + Cannabis stool. Bookshelf top has ZERO plants!"""
    p1 = _model_path(polyhaven_cache, "potted_plant_01")
    p2 = _model_path(polyhaven_cache, "potted_plant_02")
    p4 = _model_path(polyhaven_cache, "potted_plant_04")
    pachira = _model_path(polyhaven_cache, "pachira_aquatica_01")
    anthurium = _model_path(polyhaven_cache, "anthurium_botany_01")
    calathea = _model_path(polyhaven_cache, "calathea_orbifolia_01")
    fern = _model_path(polyhaven_cache, "fern_02")
    basket1 = _model_path(polyhaven_cache, "wicker_basket_01")

    # 1. Stairwell landing plant (left of door)
    if p1:
        import_polyhaven_model(p1, "Plant_Stairwell", col, target_height=0.72, location=(-1.16, -2.76, 0.0), rotation_euler=(0.0, 0.0, math.radians(25.0)))

    # 2. Hallway floor plant (well clear of inward-swinging door!)
    if p2:
        import_polyhaven_model(p2, "Plant_Hallway", col, target_height=0.66, location=(-1.18, -1.96, 0.0), rotation_euler=(0.0, 0.0, math.radians(-35.0)))

    # 3. Far-left living room window corner: woven basket + Pachira aquatica tall tree
    if basket1:
        import_polyhaven_model(basket1, "Plant_CornerBasket", col, target_height=0.36, location=(-2.34, 4.32, 0.0), rotation_euler=(0.0, 0.0, math.radians(18.0)))
    else:
        _make_fluted_pot("Plant_CornerBasket_Fallback", 0.16, 0.22, 0.34, (-2.34, 4.32, 0.0), mats["wicker"], mats["soil"], col, fluted=False)
    _make_cylinder("Plant_CornerBasket_Soil", 0.185, 0.03, (-2.34, 4.32, 0.30), mats["soil"], col, vertices=24)
    if pachira:
        import_polyhaven_model(pachira, "Plant_Pachira_FarCorner", col, target_height=1.55, location=(-2.34, 4.32, 0.26), rotation_euler=(0.0, 0.0, math.radians(20.0)))

    # 4. Near-left window corner: fluted cream ceramic pot + Anthurium botany
    soil_m = _make_fluted_pot("Plant_Anthurium_Pot", 0.16, 0.22, 0.34, (-2.32, 1.24, 0.0), mats["ceramic_cream"], mats["soil"], col, fluted=True)
    if anthurium:
        import_polyhaven_model(anthurium, "Plant_Anthurium_NearCorner", col, target_height=0.86, location=(-2.32, 1.24, soil_m - 0.03), rotation_euler=(0.0, 0.0, math.radians(-40.0)))

    # 5. Mid-left lounge floor: sage ceramic pot + Calathea orbifolia
    soil_c = _make_fluted_pot("Plant_Calathea_Pot", 0.11, 0.15, 0.23, (-2.14, 1.92, 0.0), mats["ceramic_sage"], mats["soil"], col, fluted=False)
    if calathea:
        import_polyhaven_model(calathea, "Plant_Calathea_Lounge", col, target_height=0.58, location=(-2.14, 1.92, soil_c - 0.025), rotation_euler=(0.0, 0.0, math.radians(15.0)))

    # 6. Right living room floor between coffee bar & desk
    if p1:
        import_polyhaven_model(p1, "Plant_LivingRight", col, target_height=0.84, location=(2.36, 2.86, 0.0), rotation_euler=(0.0, 0.0, math.radians(140.0)))

    # 7. Botanical alpha-cutout 7-fingered Cannabis plant on oak stool (NO bookshelf plant!)
    build_cannabis_on_stool((-2.26, 2.66, 0.0), mats, col)

    # 8. Coffee-bar upper floating shelf: terracotta pot + feathery Fern draping gently toward room (-X)
    soil_bs = _make_fluted_pot("Plant_BarShelf_Pot", 0.078, 0.105, 0.14, (2.68, 1.78, 1.916), mats["terracotta"], mats["soil"], col, fluted=False)
    if fern:
        import_polyhaven_model(fern, "Plant_Fern_BarShelf", col, target_height=0.36, location=(2.68, 1.78, soil_bs - 0.015), rotation_euler=(0.0, math.radians(-22.0), math.radians(180.0)))

    # 9. Windowsill far end: terracotta pot + feathery Fern tilting subtly into room (+X)
    soil_ws = _make_fluted_pot("Plant_WinShelf_Pot", 0.072, 0.098, 0.13, (-2.74, 3.88, 0.573), mats["terracotta"], mats["soil"], col, fluted=False)
    if fern:
        import_polyhaven_model(fern, "Plant_Fern_Window", col, target_height=0.34, location=(-2.74, 3.88, soil_ws - 0.015), rotation_euler=(0.0, math.radians(18.0), 0.0))

    # 10. Real CC0 potted succulents (windowsill, desk & hallway console)
    if p4:
        for nm, loc, th, rz in [
            ("Plant_Succulent_Win1", (-2.78, 1.66, 0.573), 0.23, 15.0),
            ("Plant_Succulent_Win2", (-2.78, 2.02, 0.573), 0.18, 110.0),
            ("Plant_Succulent_Win3", (-2.78, 3.44, 0.573), 0.21, 215.0),
            ("Plant_Succulent_Desk", (2.66, 3.44, 0.750), 0.17, -45.0),
            ("Plant_Succulent_Hall", (1.26, -1.48, 0.800), 0.22, 65.0),
        ]:
            import_polyhaven_model(p4, nm, col, target_height=th, location=loc, rotation_euler=(0.0, 0.0, math.radians(rz)))
