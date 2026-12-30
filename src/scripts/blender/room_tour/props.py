"""Canon props (v3): Refined solid burgundy terrycloth bathrobe (flat sleeves, shawl lapel, flat belt, clean UVs), Poly Haven bookshelf vase, Adiletten + socks, briefcase, thermos, lootbox, Taube 47, Viking helmet, Easter eggs."""

import math
import os
import bpy
import bmesh
from .architecture import link_obj, make_box
from .furniture import _make_cylinder, _make_soft_cushion, _build_pillar_candle
from .polyhaven import import_polyhaven_model


def _model_path(polyhaven_cache, asset_id, res="1k"):
    if not polyhaven_cache:
        return None
    p = os.path.join(polyhaven_cache, "models", asset_id, f"{asset_id}_{res}.blend")
    return p if os.path.isfile(p) else None


def _build_sunglasses(name, location, rotation, scale, mats, col, parent=None, folded=False):
    root = bpy.data.objects.new(name, None)
    root.location = location
    root.rotation_euler = rotation
    root.scale = (scale, scale, scale)
    link_obj(root, col)
    if parent is not None:
        root.parent = parent
    for side in (-1.0, 1.0):
        make_box(f"{name}_Frame_{side:.0f}", (0.056, 0.012, 0.042), (side * 0.036, 0.0, 0.0), mats["sunglasses_black"], col, bevel=0.008, parent=root)
        make_box(f"{name}_Lens_{side:.0f}", (0.044, 0.006, 0.030), (side * 0.036, -0.005, 0.0), mats["sunglasses_lens"], col, bevel=0.005, parent=root)
        if not folded:
            make_box(f"{name}_Arm_{side:.0f}", (0.008, 0.115, 0.010), (side * 0.064, 0.054, 0.008), mats["sunglasses_black"], col, bevel=0.002, parent=root)
        else:
            make_box(f"{name}_Arm_{side:.0f}", (0.008, 0.018, 0.010), (side * 0.064, 0.008, 0.008), mats["sunglasses_black"], col, bevel=0.002, parent=root)
    make_box(f"{name}_Bridge", (0.022, 0.010, 0.010), (0.0, -0.002, 0.010), mats["sunglasses_black"], col, bevel=0.002, parent=root)
    return root


def _build_wooden_hanger(mats, col, parent):
    """Sleek curved oak wooden coat hanger with brass hook on closet rod."""
    c = bpy.data.curves.new("Bathrobe_HangerWood", type="CURVE")
    c.dimensions = "3D"
    c.bevel_depth = 0.011
    c.bevel_resolution = 5
    sp = c.splines.new("BEZIER")
    pts = [(-0.205, 0.0, -0.145), (-0.095, 0.0, -0.075), (0.0, 0.0, -0.052), (0.095, 0.0, -0.075), (0.205, 0.0, -0.145)]
    sp.bezier_points.add(len(pts) - 1)
    for i, pt in enumerate(pts):
        sp.bezier_points[i].co = pt
        sp.bezier_points[i].handle_left_type = "AUTO"
        sp.bezier_points[i].handle_right_type = "AUTO"
    hanger = bpy.data.objects.new("Bathrobe_WoodenHanger", c)
    hanger.data.materials.append(mats["oak"])
    hanger.parent = parent
    link_obj(hanger, col)

    # Brass hook wrapping rod cleanly at local Z = 0
    hc = bpy.data.curves.new("Bathrobe_HangerHook", type="CURVE")
    hc.dimensions = "3D"
    hc.bevel_depth = 0.0032
    hc.bevel_resolution = 4
    hsp = hc.splines.new("BEZIER")
    hpts = [(0.0, 0.0, -0.052), (0.0, 0.0, -0.022), (0.016, 0.0, 0.008), (0.0, 0.0, 0.020), (-0.018, 0.0, 0.006)]
    hsp.bezier_points.add(len(hpts) - 1)
    for i, pt in enumerate(hpts):
        hsp.bezier_points[i].co = pt
        hsp.bezier_points[i].handle_left_type = "AUTO"
        hsp.bezier_points[i].handle_right_type = "AUTO"
    hook = bpy.data.objects.new("Bathrobe_HangerHook", hc)
    hook.data.materials.append(mats["brass"])
    hook.parent = parent
    link_obj(hook, col)
    return hanger


def build_solid_burgundy_bathrobe(mats, col):
    """Natural Cloth-Simulated 100% SOLID DEEP BURGUNDY terrycloth bathrobe on wooden hanger — ZERO stripes!"""
    root = bpy.data.objects.new("Prop_Bathrobe_Root", None)
    root.location = (-1.26, -1.04, 1.72)
    root.rotation_euler = (0.0, 0.0, math.radians(58.0))
    link_obj(root, col)

    _build_wooden_hanger(mats, col, root)

    # Build a refined open-front draped coat shell with natural vertical pre-pleats + slim drooping sleeves!
    # Run REAL Blender CLOTH physics in vertical world space, freeze result via evaluated depsgraph.
    mesh = bpy.data.meshes.new("Bathrobe_Cloth_Mesh")
    bm = bmesh.new()
    segs = 38
    nz = 24
    rings = []
    pin_verts = []
    for iz in range(nz + 1):
        fz = iz / nz  # 0 at shoulder hanger line -> 1 at knee hem
        z = -0.082 - fz * 0.99  # hangs from -0.08 down to -1.07 (well above bench top Z=0.42 => local -1.30!)
        # Slender realistic tailored coat silhouette — NOT a stiff bell!
        rx = 0.215 * (1.0 - 0.14 * math.sin(fz * math.pi * 0.72)) + 0.032 * (fz ** 1.4)
        # Slight cinch at waist (fz ~ 0.42) for believable draped fabric
        cinch = 1.0 - 0.24 * math.exp(-((fz - 0.42) / 0.18) ** 2)
        rx *= cinch
        ry = (0.048 + 0.036 * (fz ** 0.75)) * (0.90 + 0.10 * cinch)
        ring = []
        for i in range(segs):
            # Slight overlapping lapel gap around front (-Y = 1.5*pi)
            ang = 2.0 * math.pi * i / segs
            pleat = math.sin(ang * 7.0) * (0.004 + 0.017 * (fz ** 1.25)) + math.cos(ang * 4.0 + 0.5) * (0.002 + 0.011 * fz)
            # Subtle shoulder slope along hanger arms
            sh_drop = -0.068 * ((abs(math.cos(ang))) ** 1.35) if fz < 0.12 else 0.0
            sh_blend = max(0.0, 1.0 - fz / 0.12)
            vx = math.cos(ang) * (rx + pleat * 0.65)
            vy = math.sin(ang) * (ry + pleat * 0.85)
            # Gentle front overlap curve
            if math.sin(ang) < -0.82:
                vy -= 0.009 * (1.0 - fz * 0.4)
            v = bm.verts.new((vx, vy, z + sh_drop * sh_blend))
            ring.append(v)
            if iz == 0 or (iz == 1 and abs(math.cos(ang)) > 0.35):
                pin_verts.append(v.index)
        rings.append(ring)

    bm.verts.ensure_lookup_table()
    bm.verts.index_update()
    pin_indices = [v.index for iz_r in (rings[0],) for v in iz_r]
    for iz in range(nz):
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((rings[iz][i], rings[iz][ni], rings[iz + 1][ni], rings[iz + 1][i]))
    bm.to_mesh(mesh)
    bm.free()

    robe = bpy.data.objects.new("Bathrobe_Body", mesh)
    for p in robe.data.polygons:
        p.use_smooth = True
    robe.data.materials.append(mats["bathrobe_burgundy"])
    # Temporarily place unparented at origin so gravity acts straight down -Z cleanly
    robe.location = (0.0, 0.0, 0.0)
    link_obj(robe, col)

    vg = robe.vertex_groups.new(name="Pin_Shoulders")
    vg.add(pin_indices, 1.0, "REPLACE")

    # Apply real Blender CLOTH simulation & bake 28 frames of natural gravity drape (with hanger collider!)
    scene = bpy.context.scene
    prev_frame = scene.frame_current
    prev_end = scene.frame_end
    scene.frame_end = max(prev_end, 40)
    added_cols = []
    for ho_name in ("Bathrobe_WoodenHanger",):
        ho = bpy.data.objects.get(ho_name)
        if ho is not None and ho.type == "MESH":
            added_cols.append((ho, ho.modifiers.new("TempHangerCol", "COLLISION")))
    cloth_mod = robe.modifiers.new("Cloth", "CLOTH")
    cs = cloth_mod.settings
    cs.quality = 8
    cs.mass = 0.46
    cs.tension_stiffness = 18.0
    cs.compression_stiffness = 12.0
    cs.shear_stiffness = 10.0
    cs.bending_stiffness = 2.4
    cs.air_damping = 2.2
    cs.vertex_group_mass = "Pin_Shoulders"
    cloth_mod.collision_settings.use_collision = True
    cloth_mod.collision_settings.distance_min = 0.006
    cloth_mod.collision_settings.use_self_collision = False

    for f in range(1, 29):
        scene.frame_set(f)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = robe.evaluated_get(depsgraph)
    baked_mesh = bpy.data.meshes.new_from_object(eval_obj)
    baked_mesh.name = "Bathrobe_BakedCloth_Mesh"
    robe.modifiers.remove(cloth_mod)
    for ho, cm in added_cols:
        ho.modifiers.remove(cm)
    # Assign clean cylindrical UVs onto baked Cloth-Sim coat body so terry_cloth PBR wraps seamlessly!
    uv_bm = bmesh.new()
    uv_bm.from_mesh(baked_mesh)
    uv_layer = uv_bm.loops.layers.uv.verify()
    for f in uv_bm.faces:
        for lp in f.loops:
            co = lp.vert.co
            u = (math.atan2(co.y, co.x) / (2.0 * math.pi) + 0.5) * 1.4
            v = (co.z + 1.1) * 1.1
            lp[uv_layer].uv = (u, v)
    uv_bm.to_mesh(baked_mesh)
    uv_bm.free()
    robe.data = baked_mesh
    robe.vertex_groups.clear()
    for p in robe.data.polygons:
        p.use_smooth = True
    sol = robe.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.0085
    sub = robe.modifiers.new("Subsurf", "SUBSURF")
    sub.levels = 1
    sub.render_levels = 1
    robe.parent = root
    scene.frame_end = prev_end
    scene.frame_set(prev_frame)

    # Flat folded shawl-lapel ribbon mesh hugging neck & V-opening cleanly (no sausage tube!)
    lm = bpy.data.meshes.new("Bathrobe_Collar_Mesh")
    lbm = bmesh.new()
    uv_l = lbm.loops.layers.uv.verify()
    n_arc = 28
    verts_l = []
    for i in range(n_arc + 1):
        t = i / n_arc  # 0 left chest -> 0.5 back neck -> 1 right chest
        ang = (t - 0.5) * 2.0  # -1..1
        # Clean tapered V-neck shawl collar hugging the neck and melting into the chest
        if abs(ang) < 0.38:
            u_a = ang / 0.38
            cx, cy, cz = u_a * 0.068, 0.034 - (u_a * u_a) * 0.022, -0.070 - (u_a * u_a) * 0.020
            nx, ny, nz = 0.0, 0.005, 0.030
        else:
            side = -1.0 if ang < 0 else 1.0
            s_t = (abs(ang) - 0.38) / 0.62
            cx = side * (0.068 * (1.0 - s_t * 0.78))
            cy = -0.034 - s_t * 0.016
            cz = -0.090 - s_t * 0.25
            nx, ny, nz = side * (0.034 * (1.0 - s_t * 0.70)), -0.006 * (1.0 - s_t * 0.5), 0.004
        fold = math.sin(t * math.pi * 6.0) * 0.003
        v_in = lbm.verts.new((cx, cy + fold, cz))
        v_out = lbm.verts.new((cx + nx, cy + ny + fold, cz + nz))
        verts_l.append((v_in, v_out, t))
    for i in range(n_arc):
        a0, a1, t0 = verts_l[i]
        b0, b1, t1 = verts_l[i + 1]
        f = lbm.faces.new((a0, a1, b1, b0))
        for lp, uv in zip(f.loops, [(t0 * 1.4, 0.0), (t0 * 1.4, 0.2), (t1 * 1.4, 0.2), (t1 * 1.4, 0.0)]):
            lp[uv_l].uv = uv
    lbm.to_mesh(lm)
    lbm.free()
    collar = bpy.data.objects.new("Bathrobe_Collar", lm)
    for p in collar.data.polygons:
        p.use_smooth = True
    csol = collar.modifiers.new("Solidify", "SOLIDIFY")
    csol.thickness = 0.012
    csub = collar.modifiers.new("Subsurf", "SUBSURF")
    csub.levels = 1
    collar.data.materials.append(mats["bathrobe_burgundy"])
    collar.parent = root
    link_obj(collar, col)

    # Flattened naturally collapsed terrycloth hanging sleeves with vertical creases & turned-back cuffs!
    for side in (-1.0, 1.0):
        sm = bpy.data.meshes.new(f"Bathrobe_Sleeve_{side:.0f}_Mesh")
        sbm = bmesh.new()
        uv_s = sbm.loops.layers.uv.verify()
        s_rings = 16
        s_segs = 18
        ring_verts = []
        for iz in range(s_rings + 1):
            fz = iz / s_rings
            top_taper = 0.65 + 0.35 * min(1.0, fz / 0.14)
            shoulder_pull = 0.028 * max(0.0, 1.0 - fz / 0.14)
            cx = side * (0.228 - shoulder_pull + math.sin(fz * math.pi * 0.85) * 0.028 - fz * 0.008)
            cy = -0.008 - fz * 0.010
            cz = -0.160 - fz * 0.525
            rx = (0.068 + fz * 0.008) * (0.94 + 0.08 * math.sin(fz * math.pi)) * top_taper
            ry = (0.034 - fz * 0.010) * (0.85 + 0.15 * min(1.0, fz / 0.14))  # flattened empty sleeve depth!
            cuff = 1.16 if fz > 0.86 else 1.0
            row = []
            for k in range(s_segs):
                a = 2.0 * math.pi * k / s_segs
                crease = math.sin(a * 4.0 + side) * 0.0045 * (0.3 + fz)
                vx = cx + math.cos(a) * rx * cuff + crease * 0.4
                vy = cy + math.sin(a) * ry * cuff + crease
                row.append(sbm.verts.new((vx, vy, cz)))
            ring_verts.append(row)
        for iz in range(s_rings):
            for k in range(s_segs):
                nk = (k + 1) % s_segs
                f = sbm.faces.new((ring_verts[iz][k], ring_verts[iz][nk], ring_verts[iz + 1][nk], ring_verts[iz + 1][k]))
                u0, u1 = k / s_segs * 0.6, (k + 1) / s_segs * 0.6
                v0, v1 = iz / s_rings * 0.9, (iz + 1) / s_rings * 0.9
                for lp, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                    lp[uv_s].uv = uv
        sbm.to_mesh(sm)
        sbm.free()
        sl = bpy.data.objects.new(f"Bathrobe_Sleeve_{side:.0f}", sm)
        for p in sl.data.polygons:
            p.use_smooth = True
        ssol = sl.modifiers.new("Solidify", "SOLIDIFY")
        ssol.thickness = 0.0075
        ssub = sl.modifiers.new("Subsurf", "SUBSURF")
        ssub.levels = 1
        sl.data.materials.append(mats["bathrobe_burgundy"])
        sl.parent = root
        link_obj(sl, col)

    # Flat fabric waist belt strap fitted tightly OUTSIDE baked robe surface via SHRINKWRAP (0 cm clipping!)
    bm_belt = bmesh.new()
    uv_b = bm_belt.loops.layers.uv.verify()
    b_steps = 36
    b_rows = []
    for i in range(b_steps + 1):
        t = i / b_steps
        ang = math.pi * (0.18 + 0.64 * t)
        bx = -math.cos(ang) * 0.148
        by = -math.sin(ang) * 0.115
        bz_mid = -0.495 - 0.012 * math.sin(ang)
        v_bot = bm_belt.verts.new((bx, by, bz_mid - 0.021))
        v_top = bm_belt.verts.new((bx, by, bz_mid + 0.021))
        b_rows.append((v_bot, v_top, t))
    for i in range(b_steps):
        a0, a1, t0 = b_rows[i]
        b0, b1, t1 = b_rows[i + 1]
        f = bm_belt.faces.new((a0, b0, b1, a1))
        for lp, uv in zip(f.loops, [(t0, 0.0), (t1, 0.0), (t1, 0.12), (t0, 0.12)]):
            lp[uv_b].uv = uv
    belt_mesh = bpy.data.meshes.new("Bathrobe_Belt_Mesh")
    bm_belt.to_mesh(belt_mesh)
    bm_belt.free()
    belt = bpy.data.objects.new("Bathrobe_Belt", belt_mesh)
    for p in belt.data.polygons:
        p.use_smooth = True
    belt.data.materials.append(mats["bathrobe_burgundy"])
    belt.parent = root
    link_obj(belt, col)
    bpy.context.view_layer.update()
    # Shrinkwrap to outer robe cloth surface with +1.2cm offset so Solidify never clips Bathrobe_Body!
    sw = belt.modifiers.new("BeltWrap", "SHRINKWRAP")
    sw.wrap_method = "NEAREST_SURFACEPOINT"
    sw.wrap_mode = "OUTSIDE_SURFACE"
    sw.target = robe
    sw.offset = 0.013
    bpy.context.view_layer.update()
    sw_deps = bpy.context.evaluated_depsgraph_get()
    sw_eval = belt.evaluated_get(sw_deps)
    sw_mesh = bpy.data.meshes.new_from_object(sw_eval)
    sw_mesh.name = "Bathrobe_Belt_Wrapped"
    belt.modifiers.remove(sw)
    belt.data = sw_mesh
    for p in belt.data.polygons:
        p.use_smooth = True
    bsol = belt.modifiers.new("Solidify", "SOLIDIFY")
    bsol.thickness = 0.007
    bsol.offset = 1.0

    # Measure front belt center Y at z ~ -0.50 so knot, tails, pocket & sunglasses sit strictly OUTSIDE robe
    front_ys = [v.co.y for v in belt.data.vertices if abs(v.co.x) < 0.04 and abs(v.co.z + 0.50) < 0.04]
    belt_front_y = (min(front_ys) - 0.014) if front_ys else -0.095
    pkt_ys = [v.co.y for v in robe.data.vertices if 0.04 < v.co.x < 0.14 and -0.68 < v.co.z < -0.56]
    pkt_front_y = (min(pkt_ys) - 0.018) if pkt_ys else -0.092

    # Crumpled flat belt knot
    _make_soft_cushion("Bathrobe_BeltKnot", (0.056, 0.028, 0.042), (0.0, belt_front_y - 0.010, -0.506), mats["bathrobe_burgundy"], col, bevel=0.012, rotation=(math.radians(8.0), math.radians(-10.0), math.radians(12.0)), puff=0.003, parent=root)

    # Flat wavy hanging ribbon tails clearing robe front cleanly
    for side in (-1.0, 1.0):
        tm = bpy.data.meshes.new(f"Bathrobe_Tail_{side:.0f}_Mesh")
        tbm = bmesh.new()
        uv_t = tbm.loops.layers.uv.verify()
        t_rows = []
        for i in range(14):
            fz = i / 13.0
            cx = side * (0.018 + fz * 0.052 + math.sin(fz * math.pi * 2.0) * 0.008)
            cy = belt_front_y - 0.012 - math.sin(fz * math.pi) * 0.014
            cz = -0.514 - fz * 0.275
            hw = 0.020 * (0.85 + 0.20 * fz)
            t_rows.append((tbm.verts.new((cx - hw, cy, cz)), tbm.verts.new((cx + hw, cy, cz)), fz))
        for i in range(13):
            a0, a1, f0 = t_rows[i]
            b0, b1, f1 = t_rows[i + 1]
            f = tbm.faces.new((a0, a1, b1, b0))
            for lp, uv in zip(f.loops, [(0.0, f0 * 0.6), (0.12, f0 * 0.6), (0.12, f1 * 0.6), (0.0, f1 * 0.6)]):
                lp[uv_t].uv = uv
        tbm.to_mesh(tm)
        tbm.free()
        tl = bpy.data.objects.new(f"Bathrobe_Tail_{side:.0f}", tm)
        for p in tl.data.polygons:
            p.use_smooth = True
        tsol = tl.modifiers.new("Solidify", "SOLIDIFY")
        tsol.thickness = 0.006
        tl.data.materials.append(mats["bathrobe_burgundy"])
        tl.parent = root
        link_obj(tl, col)

    make_box("Bathrobe_Pocket", (0.095, 0.020, 0.11), (0.092, pkt_front_y, -0.62), mats["bathrobe_burgundy"], col, bevel=0.007, parent=root)
    _build_sunglasses("Prop_Bathrobe_Sunglasses", (0.092, pkt_front_y - 0.016, -0.562), (math.radians(-14.0), math.radians(8.0), math.radians(-6.0)), 0.72, mats, col, parent=root, folded=True)


def build_adiletten_and_socks(mats, col):
    """Black-and-white 3-stripe slide sandals (Adiletten) + white crew socks grounded flush at Z=0.000."""
    base_x, base_y = -0.90, -1.24
    for idx, (ox, oy, yaw) in enumerate([(-0.08, 0.06, 26.0), (0.08, -0.05, -6.0)]):
        sr = bpy.data.objects.new(f"Prop_Sandal_{idx}", None)
        sr.location = (base_x + ox, base_y + oy, 0.0)
        sr.rotation_euler = (0.0, 0.0, math.radians(yaw))
        link_obj(sr, col)
        sole = _make_soft_cushion(f"Sandal_Sole_{idx}", (0.105, 0.275, 0.028), (0.0, 0.0, 0.014), mats["sandal_black"], col, bevel=0.010, puff=0.001, parent=sr)
        bpy.context.view_layer.update()
        min_z = min(v.co.z + sole.location.z for v in sole.data.vertices)
        sole.location.z -= min_z
        _make_soft_cushion(f"Sandal_Sock_{idx}", (0.072, 0.12, 0.068), (0.0, -0.055, 0.054), mats["sock_white"], col, bevel=0.026, rotation=(math.radians(-16.0), 0.0, 0.0), puff=0.005, parent=sr)
        _make_soft_cushion(f"Sandal_Strap_{idx}", (0.108, 0.092, 0.048), (0.0, 0.032, 0.038), mats["sandal_black"], col, bevel=0.016, puff=0.004, parent=sr)
        for st_i, sy in enumerate((-0.024, 0.0, 0.024)):
            make_box(f"Sandal_Stripe_{idx}_{st_i}", (0.112, 0.013, 0.050), (0.0, 0.032 + sy, 0.039), mats["sock_white"], col, bevel=0.003, parent=sr)


def build_glowing_briefcase(mats, col):
    """Corrugated silver aluminum briefcase slightly ajar with emerald-green glow, combination dials & feet flush at Z=0."""
    br = bpy.data.objects.new("Prop_Briefcase_Root", None)
    br.location = (-1.12, -0.32, 0.0)
    br.rotation_euler = (0.0, 0.0, math.radians(-30.0))
    link_obj(br, col)
    for fx in (-0.16, 0.16):
        make_box(f"Briefcase_Foot_{fx:.2f}", (0.038, 0.10, 0.014), (fx, 0.0, 0.007), mats["steel_black"], col, bevel=0.003, parent=br)
    make_box("Briefcase_Half_L", (0.45, 0.058, 0.33), (0.0, -0.034, 0.178), mats["briefcase_alu"], col, bevel=0.012, parent=br)
    make_box("Briefcase_Half_R", (0.45, 0.058, 0.33), (0.0, 0.034, 0.178), mats["briefcase_alu"], col, bevel=0.012, parent=br)
    # Corrugated aluminum ribs on both outer shells
    for side_y in (-0.064, 0.064):
        for ri in range(4):
            rz = 0.092 + ri * 0.058
            make_box(f"Briefcase_Rib_{side_y:.2f}_{ri}", (0.37, 0.006, 0.012), (0.0, side_y, rz), mats["steel_brushed"], col, bevel=0.002, parent=br)
    make_box("Briefcase_EmeraldCore", (0.435, 0.018, 0.315), (0.0, 0.0, 0.178), mats["briefcase_glow"], col, bevel=0.003, parent=br)
    for cx in (-0.215, 0.215):
        for cz in (0.028, 0.33):
            make_box(f"Briefcase_Corner_{cx:.2f}_{cz:.2f}", (0.034, 0.132, 0.034), (cx, 0.0, cz), mats["steel_brushed"], col, bevel=0.005, parent=br)
    for lx in (-0.12, 0.12):
        make_box(f"Briefcase_Latch_{lx:.2f}", (0.042, 0.046, 0.028), (lx, 0.0, 0.348), mats["steel_black"], col, bevel=0.004, parent=br)
        # Combination dial cylinders beside each latch
        _make_cylinder(f"Briefcase_Dial_{lx:.2f}", 0.010, 0.014, (lx + (0.032 if lx < 0 else -0.032), -0.063, 0.320), mats["brass"], col, vertices=14, rotation=(math.pi * 0.5, 0.0, 0.0), parent=br)
    make_box("Briefcase_HandleBar", (0.140, 0.026, 0.024), (0.0, 0.0, 0.398), mats["steel_black"], col, bevel=0.007, parent=br)
    for hx in (-0.060, 0.060):
        make_box(f"Briefcase_HandlePost_{hx:.2f}", (0.020, 0.022, 0.056), (hx, 0.0, 0.370), mats["steel_brushed"], col, bevel=0.003, parent=br)


def build_yellow_thermos(mats, col):
    tr = bpy.data.objects.new("Prop_YellowThermos_Root", None)
    tr.location = (1.22, -0.62, 0.800)
    tr.rotation_euler = (0.0, 0.0, math.radians(-42.0))
    link_obj(tr, col)
    mesh = bpy.data.meshes.new("Thermos_Body_Mesh")
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()
    segs, r, h = 36, 0.056, 0.255
    bot = [bm.verts.new((math.cos(math.pi * 0.5 + 2 * math.pi * i / segs) * r, math.sin(math.pi * 0.5 + 2 * math.pi * i / segs) * r, 0.0)) for i in range(segs)]
    top = [bm.verts.new((math.cos(math.pi * 0.5 + 2 * math.pi * i / segs) * r, math.sin(math.pi * 0.5 + 2 * math.pi * i / segs) * r, h)) for i in range(segs)]
    cb, ct = bm.verts.new((0.0, 0.0, 0.0)), bm.verts.new((0.0, 0.0, h))
    for i in range(segs):
        ni = (i + 1) % segs
        f = bm.faces.new((bot[i], bot[ni], top[ni], top[i]))
        u0, u1 = i / segs, (i + 1) / segs
        f.loops[0][uv_layer].uv, f.loops[1][uv_layer].uv, f.loops[2][uv_layer].uv, f.loops[3][uv_layer].uv = (u0, 0.0), (u1, 0.0), (u1, 1.0), (u0, 1.0)
        for lp in bm.faces.new((cb, bot[ni], bot[i])).loops:
            lp[uv_layer].uv = (0.05, 0.05)
        for lp in bm.faces.new((ct, top[i], top[ni])).loops:
            lp[uv_layer].uv = (0.05, 0.05)
    bm.to_mesh(mesh)
    bm.free()
    body = bpy.data.objects.new("Thermos_Body", mesh)
    for p in body.data.polygons:
        p.use_smooth = True
    body.data.materials.append(mats["thermos_yellow"])
    body.parent = tr
    link_obj(body, col)
    _make_cylinder("Thermos_Foot", 0.058, 0.022, (0.0, 0.0, 0.011), mats["thermos_yellow_plain"], col, vertices=32, parent=tr)
    _make_cylinder("Thermos_Neck", 0.048, 0.028, (0.0, 0.0, 0.268), mats["steel_black"], col, vertices=32, parent=tr)
    _make_cylinder("Thermos_Lid", 0.050, 0.072, (0.0, 0.0, 0.315), mats["steel_brushed"], col, vertices=32, parent=tr, taper_top=0.86)
    make_box("Thermos_Handle_TopTab", (0.032, 0.016, 0.020), (0.062, 0.0, 0.220), mats["steel_brushed"], col, bevel=0.003, parent=tr)
    make_box("Thermos_Handle_BotTab", (0.032, 0.016, 0.020), (0.062, 0.0, 0.052), mats["steel_brushed"], col, bevel=0.003, parent=tr)
    make_box("Thermos_Handle_Grip", (0.018, 0.024, 0.190), (0.082, 0.0, 0.136), mats["thermos_handle"], col, bevel=0.006, parent=tr)


def build_golden_lootbox(mats, col):
    lr = bpy.data.objects.new("Prop_Lootbox_Root", None)
    lr.location = (1.24, -0.92, 0.800)
    lr.rotation_euler = (0.0, 0.0, math.radians(-44.0))
    link_obj(lr, col)
    mesh = bpy.data.meshes.new("Lootbox_Body_Mesh")
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()
    bmesh.ops.create_cube(bm, size=0.22)
    for f in bm.faces:
        if abs(f.normal.z) > 0.7:
            for lp in f.loops:
                lp[uv_layer].uv = (0.05, 0.05)
        else:
            verts = [lp.vert.co for lp in f.loops]
            cx = sum(v.x for v in verts) * 0.25
            cy = sum(v.y for v in verts) * 0.25
            tx, ty = -f.normal.y, f.normal.x
            for lp in f.loops:
                v = lp.vert.co
                lp[uv_layer].uv = (0.5 + ((v.x - cx) * tx + (v.y - cy) * ty) / 0.22, 0.5 + v.z / 0.22)
    bm.to_mesh(mesh)
    bm.free()
    box = bpy.data.objects.new("Lootbox_Body", mesh)
    box.location = (0.0, 0.0, 0.11)
    box.data.materials.append(mats["lootbox_q"])
    box.parent = lr
    link_obj(box, col)
    for sx in (-0.112, 0.112):
        for sy in (-0.112, 0.112):
            make_box(f"Lootbox_Trim_{sx:.2f}_{sy:.2f}", (0.022, 0.022, 0.232), (sx, sy, 0.116), mats["lootbox_trim"], col, bevel=0.004, parent=lr)
    make_box("Lootbox_TopCap", (0.244, 0.244, 0.020), (0.0, 0.0, 0.232), mats["lootbox_gold"], col, bevel=0.005, parent=lr)
    make_box("Lootbox_Latch", (0.044, 0.024, 0.036), (0.0, -0.118, 0.19), mats["lootbox_trim"], col, bevel=0.004, parent=lr)
    return 0.800 + 0.242


def build_taube_47(top_z, mats, col):
    """Organic unified subsurf pigeon body+chest+neck+head with layered wings & fanned tail, grounded flush on lootbox."""
    pr = bpy.data.objects.new("Prop_Taube47_Root", None)
    pr.location = (1.24, -0.92, top_z)
    pr.rotation_euler = (0.0, 0.0, math.radians(-58.0))
    link_obj(pr, col)
    for side in (-1.0, 1.0):
        _make_cylinder(f"Taube_Leg_{side:.0f}", 0.0048, 0.044, (side * 0.022, 0.002, 0.022), mats["pigeon_feet"], col, vertices=12, parent=pr)
        for toe, tyaw in ((-0.014, -22.0), (0.0, 0.0), (0.014, 22.0)):
            make_box(f"Taube_Toe_{side:.0f}_{toe:.3f}", (0.005, 0.028, 0.004), (side * 0.022 + toe * 0.7, -0.010, 0.002), mats["pigeon_feet"], col, bevel=0.001, rotation=(0.0, 0.0, math.radians(tyaw)), parent=pr)
    # Unified curved spine profile from tail base -> plump breast -> slender neck -> rounded head
    bm = bmesh.new()
    segs = 24
    spine = [
        (0.088, 0.058, 0.018, 0.012),
        (0.054, 0.072, 0.046, 0.042),
        (0.016, 0.082, 0.062, 0.060),
        (-0.020, 0.094, 0.060, 0.058),
        (-0.040, 0.122, 0.044, 0.042),
        (-0.048, 0.150, 0.032, 0.031),
        (-0.052, 0.178, 0.034, 0.035),
        (-0.054, 0.200, 0.024, 0.022),
    ]
    rings = []
    for cy, cz, rx, rz in spine:
        ring = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            ring.append(bm.verts.new((math.cos(a) * rx, cy + math.sin(a) * rz * 0.85, cz + math.sin(a) * rz * 0.55)))
        rings.append(ring)
    c_tail = bm.verts.new((0.0, 0.106, 0.052))
    c_top = bm.verts.new((0.0, -0.054, 0.214))
    for i in range(segs):
        ni = (i + 1) % segs
        bm.faces.new((c_tail, rings[0][ni], rings[0][i]))
        bm.faces.new((c_top, rings[-1][i], rings[-1][ni]))
    for k in range(len(rings) - 1):
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((rings[k][i], rings[k][ni], rings[k + 1][ni], rings[k + 1][i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm_mesh = bpy.data.meshes.new("Taube_Body_Mesh")
    bm.to_mesh(bm_mesh)
    bm.free()
    body = bpy.data.objects.new("Taube_Body", bm_mesh)
    for p in body.data.polygons:
        p.use_smooth = True
    body.modifiers.new("Subsurf", "SUBSURF").levels = 1
    body.data.materials.append(mats["pigeon_grey"])
    body.parent = pr
    link_obj(body, col)
    # Iridescent green/violet neck collar band hugging unified body
    _make_cylinder("Taube_NeckCollar", 0.036, 0.032, (0.0, -0.044, 0.140), mats["pigeon_neck"], col, vertices=22, rotation=(math.radians(-18.0), 0.0, 0.0), parent=pr, taper_top=0.84)
    # Layered sculpted wing shells
    for side in (-1.0, 1.0):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.052, location=(side * 0.046, 0.018, 0.092))
        w = bpy.context.active_object
        w.name = f"Taube_Wing_{side:.0f}"
        w.scale = (0.32, 1.28, 0.72)
        w.rotation_euler = (math.radians(-14.0), math.radians(side * 12.0), math.radians(-side * 4.0))
        for p in w.data.polygons:
            p.use_smooth = True
        w.data.materials.append(mats["pigeon_wing"])
        w.parent = pr
        link_obj(w, col)
    # 3 fanned tail feathers
    for ti, tyaw in enumerate((-14.0, 0.0, 14.0)):
        make_box(f"Taube_Tail_{ti}", (0.028, 0.115, 0.008), (math.sin(math.radians(tyaw)) * 0.028, 0.114, 0.050), mats["pigeon_wing"], col, bevel=0.003, rotation=(math.radians(16.0), 0.0, math.radians(tyaw)), parent=pr)
    _make_cylinder("Taube_Beak", 0.009, 0.028, (0.0, -0.092, 0.178), mats["sandal_black"], col, vertices=12, rotation=(math.radians(-98.0), 0.0, 0.0), parent=pr, taper_top=0.08)
    _build_sunglasses("Taube_Sunglasses", (0.0, -0.072, 0.190), (0.0, 0.0, 0.0), 0.56, mats, col, parent=pr)


def build_viking_helmet(mats, col):
    vr = bpy.data.objects.new("Prop_VikingHelmet_Root", None)
    vr.location = (1.26, -1.21, 0.800)
    vr.rotation_euler = (0.0, 0.0, math.radians(-52.0))
    link_obj(vr, col)
    mesh = bpy.data.meshes.new("Viking_Dome_Mesh")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=28, v_segments=14, radius=0.082)
    for v in list(bm.verts):
        if v.co.z < 0.0:
            bm.verts.remove(v)
    bm.to_mesh(mesh)
    bm.free()
    dome = bpy.data.objects.new("Viking_Dome", mesh)
    for p in dome.data.polygons:
        p.use_smooth = True
    sol = dome.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.008
    dome.data.materials.append(mats["viking_iron"])
    dome.parent = vr
    link_obj(dome, col)
    # Center ridge crest over iron dome
    make_box("Viking_Ridge", (0.016, 0.168, 0.018), (0.0, 0.0, 0.078), mats["brass"], col, bevel=0.006, parent=vr)
    _make_cylinder("Viking_Band", 0.087, 0.022, (0.0, 0.0, 0.011), mats["brass"], col, vertices=30, parent=vr)
    # Rivets around brow band
    for ri in range(10):
        ang = 2.0 * math.pi * ri / 10.0
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.0055, location=(math.cos(ang) * 0.089, math.sin(ang) * 0.089, 0.011))
        rv = bpy.context.active_object
        rv.name = f"Viking_Rivet_{ri}"
        rv.data.materials.append(mats["brass"])
        rv.parent = vr
        link_obj(rv, col)
    for side in (-1.0, 1.0):
        # Brass mounting collar around each horn base
        _make_cylinder(f"Viking_HornCollar_{side:.0f}", 0.026, 0.018, (side * 0.072, 0.0, 0.042), mats["brass"], col, vertices=20, rotation=(0.0, math.radians(side * 72.0), 0.0), parent=vr)
        c = bpy.data.curves.new(f"Viking_Horn_{side:.0f}", type="CURVE")
        c.dimensions = "3D"
        c.bevel_depth = 1.0
        c.bevel_resolution = 5
        sp = c.splines.new("BEZIER")
        pts = [((side * 0.072, 0.0, 0.042), 0.022), ((side * 0.128, 0.0, 0.068), 0.015), ((side * 0.145, 0.0, 0.132), 0.004)]
        sp.bezier_points.add(len(pts) - 1)
        for i, (pt, rad) in enumerate(pts):
            sp.bezier_points[i].co = pt
            sp.bezier_points[i].radius = rad
            sp.bezier_points[i].handle_left_type = "AUTO"
            sp.bezier_points[i].handle_right_type = "AUTO"
        horn = bpy.data.objects.new(f"Viking_Horn_{side:.0f}", c)
        horn.data.materials.append(mats["viking_horn"])
        horn.parent = vr
        link_obj(horn, col)


def build_desk_easter_eggs(mats, col):
    """Wire wastebasket with wires seated inside base plate + draped grey office necktie + mini coin & mushroom."""
    bx, by = 2.04, 3.38
    _make_cylinder("Trash_Bottom", 0.115, 0.014, (bx, by, 0.007), mats["steel_black"], col, vertices=24)
    for i in range(14):
        ang = 2.0 * math.pi * i / 14.0
        _make_cylinder(f"Trash_Wire_{i}", 0.0038, 0.304, (bx + math.cos(ang) * 0.122, by + math.sin(ang) * 0.122, 0.153), mats["steel_black"], col, vertices=8, rotation=(math.sin(ang) * 0.06, -math.cos(ang) * 0.06, 0.0))
    bpy.ops.mesh.primitive_torus_add(major_radius=0.135, minor_radius=0.007, location=(bx, by, 0.305))
    trim = bpy.context.active_object
    trim.name = "Trash_Rim"
    trim.data.materials.append(mats["steel_black"])
    link_obj(trim, col)
    # Discarded grey office necktie draped casually over the rim!
    tc = bpy.data.curves.new("EasterEgg_OfficeTie", type="CURVE")
    tc.dimensions = "3D"
    tc.bevel_depth = 0.018
    tc.bevel_resolution = 3
    tsp = tc.splines.new("BEZIER")
    tpts = [
        (bx - 0.04, by + 0.03, 0.14),
        (bx - 0.09, by - 0.05, 0.28),
        (bx - 0.14, by - 0.09, 0.31),
        (bx - 0.18, by - 0.13, 0.19),
    ]
    tsp.bezier_points.add(len(tpts) - 1)
    for i, pt in enumerate(tpts):
        tsp.bezier_points[i].co = pt
        tsp.bezier_points[i].handle_left_type = "AUTO"
        tsp.bezier_points[i].handle_right_type = "AUTO"
    tie = bpy.data.objects.new("EasterEgg_OfficeTie", tc)
    tie.scale = (1.0, 1.0, 1.0)
    tie.data.materials.append(mats["tie_grey"])
    link_obj(tie, col)

    # Mini gold coin & cute tiny red mushroom on floating shelf above desk (Z = 1.954)
    sz = 1.954
    _make_cylinder("Easter_Coin", 0.036, 0.009, (2.74, 3.74, sz + 0.036), mats["lootbox_gold"], col, vertices=28, rotation=(0.0, math.radians(78.0), math.radians(15.0)))
    # Cute mini red/white-spot mushroom
    _make_cylinder("Easter_ShroomStem", 0.022, 0.048, (2.74, 4.02, sz + 0.024), mats["ceramic_cream"], col, vertices=18, taper_top=0.80)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.044, location=(2.74, 4.02, sz + 0.052))
    cap = bpy.context.active_object
    cap.name = "Easter_ShroomCap"
    cap.scale = (1.0, 1.0, 0.68)
    for p in cap.data.polygons:
        p.use_smooth = True
    cap.data.materials.append(mats["mario_red"])
    link_obj(cap, col)
    for ox, oy, oz in [(0.0, -0.035, 0.012), (-0.030, 0.010, 0.014), (0.026, 0.016, 0.012), (0.0, 0.0, 0.028)]:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.009, location=(2.74 + ox, 4.02 + oy, sz + 0.052 + oz))
        dot = bpy.context.active_object
        dot.name = "Easter_ShroomDot"
        dot.data.materials.append(mats["paper_white"])
        link_obj(dot, col)


def build_shelf_top_decor(mats, col, polyhaven_cache=None):
    """Balanced top-plank silhouette (all 3 bookshelf tiers remain 100% open for Etappe-2 3D books!)."""
    top_z = 2.122
    vase1_bp = _model_path(polyhaven_cache, "ceramic_vase_01")
    if vase1_bp:
        import_polyhaven_model(vase1_bp, "Shelf_Vase01", col, target_height=0.24, location=(0.56, 4.96, top_z), rotation_euler=(0.0, 0.0, math.radians(-15.0)))
    else:
        _make_cylinder("Shelf_Vase", 0.056, 0.18, (0.56, 4.96, top_z + 0.09), mats["ceramic_sage"], col, vertices=24, taper_top=0.58)
        _make_cylinder("Shelf_VaseLip", 0.036, 0.030, (0.56, 4.96, top_z + 0.185), mats["ceramic_sage"], col, vertices=24, taper_top=1.12)
    # Left side: small 2-book stack + CC0 standing picture frame
    make_box("ShelfTop_Book_0", (0.21, 0.15, 0.026), (-0.54, 4.95, top_z + 0.013), mats["dossier_blue"], col, bevel=0.003, rotation=(0.0, 0.0, math.radians(6.0)))
    make_box("ShelfTop_Book_1", (0.18, 0.13, 0.022), (-0.54, 4.95, top_z + 0.037), mats["dossier_ochre"], col, bevel=0.003, rotation=(0.0, 0.0, math.radians(-5.0)))
    frame_bp = _model_path(polyhaven_cache, "standing_picture_frame_02")
    if frame_bp:
        import_polyhaven_model(frame_bp, "ShelfTop_Frame02", col, target_height=0.19, location=(-0.22, 4.98, top_z), rotation_euler=(0.0, 0.0, math.radians(168.0)))
    # Oval brass tray with warm pillar candle duo on top plank (all 3 bookshelf tiers remain 100% open!)
    st_tray = _make_cylinder("ShelfTop_CandleTray", 0.092, 0.008, (0.19, 4.95, top_z + 0.004), mats["brass"], col, vertices=28)
    st_tray.scale = (1.15, 0.72, 1.0)
    _build_pillar_candle("ShelfTop_CandleA", 0.030, 0.125, (0.14, 4.95, top_z + 0.008), mats["candle_wax"], mats, col, dish_radius=None, light_energy=4.5)
    _build_pillar_candle("ShelfTop_CandleB", 0.028, 0.080, (0.24, 4.95, top_z + 0.008), mats["candle_wax_honey"], mats, col, dish_radius=None, light_energy=0.0)
    mr = bpy.data.objects.new("Prop_Magnifier_Root", None)
    mr.location = (0.39, 4.89, top_z + 0.010)
    mr.rotation_euler = (0.0, 0.0, math.radians(-26.0))
    link_obj(mr, col)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.052, minor_radius=0.008, location=(0.0, 0.0, 0.0))
    rim = bpy.context.active_object
    rim.name = "Magnifier_Rim"
    rim.data.materials.append(mats["brass"])
    rim.parent = mr
    link_obj(rim, col)
    _make_cylinder("Magnifier_Glass", 0.048, 0.005, (0.0, 0.0, 0.0), mats["glass_lens"], col, vertices=24, parent=mr)
    _make_cylinder("Magnifier_Handle", 0.012, 0.115, (0.0, -0.108, 0.0), mats["walnut"], col, vertices=16, rotation=(math.pi * 0.5, 0.0, 0.0), parent=mr)


def build_all_props(mats, col, polyhaven_cache=None):
    build_solid_burgundy_bathrobe(mats, col)
    build_adiletten_and_socks(mats, col)
    build_glowing_briefcase(mats, col)
    build_yellow_thermos(mats, col)
    loot_top_z = build_golden_lootbox(mats, col)
    build_taube_47(loot_top_z, mats, col)
    build_viking_helmet(mats, col)
    build_desk_easter_eggs(mats, col)
    build_shelf_top_decor(mats, col, polyhaven_cache=polyhaven_cache)
