"""Architecture (v2): Stairwell landing BEFORE entry door, open passage into living room, exterior rooftops/trees & Golden Hour lighting."""

import math
import os
import bpy
import bmesh


def link_obj(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def assign_box_uvs(bm, uv_scale=1.0):
    """Assign clean world/object-scale box UVs to all faces of a bmesh."""
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for lp in f.loops:
            co = lp.vert.co
            if ax >= ay and ax >= az:
                u, v = co.y, co.z
            elif ay >= ax and ay >= az:
                u, v = co.x, co.z
            else:
                u, v = co.x, co.y
            lp[uv_layer].uv = (u * uv_scale, v * uv_scale)


def make_box(name, size, location, mat, col, bevel=0.008, rotation=(0.0, 0.0, 0.0), parent=None, uv_scale=1.0):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)
    bm.normal_update()
    assign_box_uvs(bm, uv_scale=uv_scale)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    obj.rotation_euler = rotation
    for p in obj.data.polygons:
        p.use_smooth = bevel > 0.0
    if mat is not None:
        obj.data.materials.append(mat)
    link_obj(obj, col)
    if parent is not None:
        obj.parent = parent
    return obj


def _make_uv_quad(name, width, height, mat, col, location, rotation=(0.0, 0.0, 0.0), parent=None):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()
    hw, hh = width * 0.5, height * 0.5
    v0 = bm.verts.new((-hw, 0.0, -hh))
    v1 = bm.verts.new((hw, 0.0, -hh))
    v2 = bm.verts.new((hw, 0.0, hh))
    v3 = bm.verts.new((-hw, 0.0, hh))
    f = bm.faces.new((v0, v1, v2, v3))
    for loop, uv in zip(f.loops, [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]):
        loop[uv_layer].uv = uv
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    obj.rotation_euler = rotation
    if mat is not None:
        obj.data.materials.append(mat)
    link_obj(obj, col)
    if parent is not None:
        obj.parent = parent
    return obj


def _build_curtain_panel(name, x_pos, y_start, y_end, z_bot, z_top, mat, col, colliders=()):
    """Build a linen curtain draped with real Blender Cloth physics against sill, radiator & walls."""
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()
    ny, nz = 32, 22
    verts = []
    uvs = []
    for iz in range(nz + 1):
        fz = iz / nz
        z = z_bot + (z_top - z_bot) * fz
        row = []
        uv_row = []
        for iy in range(ny + 1):
            fy = iy / ny
            y = y_start + (y_end - y_start) * fy
            # Soft initial pleats (hanging freely at x_pos = -2.55, 14cm clear of Window_Sill!)
            amp_scale = 0.72 + 0.30 * (1.0 - fz)
            pleat = (math.sin(fy * math.pi * 10.0) * 0.036 + math.sin(fy * math.pi * 4.0 + 0.6) * 0.014) * amp_scale
            sway = math.sin(fz * math.pi) * 0.006
            row.append(bm.verts.new((x_pos + pleat + sway, y, z)))
            uv_row.append((fy * abs(y_end - y_start) * 1.4, fz * abs(z_top - z_bot) * 1.0))
        verts.append(row)
        uvs.append(uv_row)
    for iz in range(nz):
        for iy in range(ny):
            f = bm.faces.new((verts[iz][iy], verts[iz][iy + 1], verts[iz + 1][iy + 1], verts[iz + 1][iy]))
            coords = [uvs[iz][iy], uvs[iz][iy + 1], uvs[iz + 1][iy + 1], uvs[iz + 1][iy]]
            for lp, uv in zip(f.loops, coords):
                lp[uv_layer].uv = uv
    bm.verts.ensure_lookup_table()
    bm.verts.index_update()
    pin_indices = [v.index for v in verts[nz]]
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.materials.append(mat)
    link_obj(obj, col)

    # Real Blender Cloth simulation (pinned top rings, colliding against sill/radiator/wall/floor)
    scene = bpy.context.scene
    prev_frame = scene.frame_current
    prev_end = scene.frame_end
    added_cols = []
    try:
        vg = obj.vertex_groups.new(name="Curtain_Pin")
        vg.add(pin_indices, 1.0, "REPLACE")
        for cobj in colliders:
            if cobj is None or cobj.type != "MESH":
                continue
            cm = cobj.modifiers.new("TempCurtainCol", "COLLISION")
            if hasattr(cobj, "collision") and cobj.collision is not None:
                cobj.collision.thickness_outer = 0.012
            added_cols.append((cobj, cm))

        mod = obj.modifiers.new("CurtainCloth", "CLOTH")
        cs = mod.settings
        cs.quality = 5
        cs.mass = 0.28
        cs.tension_stiffness = 16.0
        cs.compression_stiffness = 12.0
        cs.shear_stiffness = 8.0
        cs.bending_stiffness = 0.85
        cs.air_damping = 2.4
        cs.vertex_group_mass = "Curtain_Pin"
        mod.collision_settings.use_collision = True
        mod.collision_settings.distance_min = 0.012
        mod.point_cache.frame_start = 1
        mod.point_cache.frame_end = 18
        scene.frame_end = max(prev_end, 20)
        for f in range(1, 19):
            scene.frame_set(f)
        bpy.context.view_layer.update()
        deps = bpy.context.evaluated_depsgraph_get()
        eval_obj = obj.evaluated_get(deps)
        eval_me = eval_obj.to_mesh()
        coords = [v.co.copy() for v in eval_me.vertices]
        eval_obj.to_mesh_clear()
        obj.modifiers.remove(mod)
        if len(coords) == len(obj.data.vertices) and all(math.isfinite(c.x + c.y + c.z) for c in coords):
            min_z_raw = min(c.z for c in coords)
            max_z_raw = max(c.z for c in coords)
            span_z = max(1e-4, max_z_raw - min_z_raw)
            # Linearly stretch baked drape hem down cleanly to z = 0.010m (zero floating!)
            for v, co in zip(obj.data.vertices, coords):
                t_top = (co.z - min_z_raw) / span_z
                nz = 0.012 + t_top * (max_z_raw - 0.012)
                v.co = (max(-2.65, co.x), co.y, nz)
            obj.data.update()
        obj.vertex_groups.clear()
    except Exception as exc:
        print(f"[room_tour] WARN: Curtain Cloth skipped on {name}: {exc}", flush=True)
        for m in list(obj.modifiers):
            if m.type == "CLOTH":
                obj.modifiers.remove(m)
    finally:
        for cobj, cm in added_cols:
            try:
                cobj.modifiers.remove(cm)
            except Exception:
                pass
        scene.frame_end = prev_end
        scene.frame_set(prev_frame)
        bpy.context.view_layer.update()

    sol = obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.0045
    sub = obj.modifiers.new("Subsurf", "SUBSURF")
    sub.levels = 1
    sub.render_levels = 1
    return obj


def _build_exterior_tree(name, x, y, base_z, scale, mat, col):
    """Lightweight multi-cluster evening tree crown silhouette peeking between Altbau rooftops."""
    bm = bmesh.new()
    offsets = [
        (0.0, 0.0, 1.05, 0.92),
        (-0.55, 0.42, 0.72, 0.68),
        (0.45, -0.48, 0.78, 0.72),
        (0.28, 0.56, 0.95, 0.60),
    ]
    for ox, oy, oz, rad in offsets:
        ret = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=rad * scale)
        for v in ret["verts"]:
            wob = 1.0 + 0.14 * math.sin(v.co.x * 4.2 + ox * 3.0) * math.cos(v.co.y * 3.7 + oz * 2.5)
            v.co = (x + ox * scale + v.co.x * wob, y + oy * scale + v.co.y * wob, base_z + oz * scale + v.co.z * 0.85 * wob)
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.materials.append(mat)
    link_obj(obj, col)
    return obj


def _build_exterior_silhouettes(mats, col):
    """Staggered European Altbau rooftop skyline with dormers, warm glowing windows & sunset tree crowns (<3.5k tris)."""
    make_box("Ext_Ground", (28.0, 34.0, 0.25), (-20.0, 2.7, -5.2), mats["ext_roof_slate"], col, bevel=0.0)
    # 2 staggered rows well outside window (X in [-16, -24]); peak heights stay in lower ~25-35% of window!
    houses = [
        # (x, y, depth_x, width_y, base_z, wall_h, roof_h, facade_mat, roof_mat, lit_seed)
        (-16.2, -1.6, 3.6, 4.4, -5.1, 4.4, 0.95, "ext_facade_warm", "ext_roof_tile", 1),
        (-16.8, 2.6, 3.4, 3.8, -5.1, 4.2, 0.88, "ext_facade_slate", "ext_roof_slate", 2),
        (-16.0, 6.8, 3.8, 4.6, -5.1, 4.6, 1.05, "ext_facade_warm", "ext_roof_tile", 3),
        (-22.4, 0.2, 4.2, 5.2, -5.1, 5.0, 1.15, "ext_facade_slate", "ext_roof_slate", 4),
        (-22.8, 5.1, 4.2, 5.4, -5.1, 5.3, 1.25, "ext_facade_warm", "ext_roof_tile", 5),
        (-22.2, 10.2, 4.0, 4.6, -5.1, 4.8, 1.05, "ext_facade_slate", "ext_roof_slate", 6),
    ]
    for idx, (rx, ry, dx, wy, bz, wh, rh, fmat, rmat, seed) in enumerate(houses):
        make_box(f"Ext_House_{idx}", (dx, wy, wh), (rx, ry, bz + wh * 0.5), mats[fmat], col, bevel=0.0)
        # Subtle cornice band below roofline
        make_box(f"Ext_Cornice_{idx}", (dx + 0.16, wy + 0.12, 0.12), (rx, ry, bz + wh), mats["ext_roof_slate"], col, bevel=0.0)
        # Gabled pitched roof ridge running along Y
        mesh = bpy.data.meshes.new(f"Ext_Roof_{idx}_Mesh")
        bm = bmesh.new()
        hx, hy = dx * 0.54, wy * 0.51
        v0, v1, v2, v3 = bm.verts.new((-hx, -hy, 0.0)), bm.verts.new((hx, -hy, 0.0)), bm.verts.new((hx, hy, 0.0)), bm.verts.new((-hx, hy, 0.0))
        vr0, vr1 = bm.verts.new((0.0, -hy, rh)), bm.verts.new((0.0, hy, rh))
        bm.faces.new((v0, v1, vr0))
        bm.faces.new((v2, v3, vr1))
        bm.faces.new((v1, v2, vr1, vr0))
        bm.faces.new((v3, v0, vr0, vr1))
        bm.to_mesh(mesh)
        bm.free()
        roof = bpy.data.objects.new(f"Ext_Roof_{idx}", mesh)
        roof.location = (rx, ry, bz + wh + 0.04)
        roof.data.materials.append(mats[rmat])
        link_obj(roof, col)
        # Dormer windows (Dachgauben) on visible +X roof slope
        for di, dy in enumerate((-wy * 0.24, wy * 0.24)):
            make_box(f"Ext_Dormer_{idx}_{di}", (0.72, 0.68, 0.62), (rx + dx * 0.24, ry + dy, bz + wh + rh * 0.42), mats[fmat], col, bevel=0.0)
            is_lit = ((seed + di) % 3 == 0)
            make_box(f"Ext_DormerWin_{idx}_{di}", (0.04, 0.42, 0.40), (rx + dx * 0.24 + 0.37, ry + dy, bz + wh + rh * 0.42), mats["ext_window_lit" if is_lit else "ext_window_dark"], col, bevel=0.0)
        # Slim Altbau brick chimney
        make_box(f"Ext_Chimney_{idx}", (0.30, 0.34, 0.56), (rx - dx * 0.16, ry + wy * 0.18, bz + wh + rh + 0.18), mats[rmat], col, bevel=0.0)
        # Grid of evening facade windows facing +X toward the living room (~30% warm glowing amber!)
        fx = rx + dx * 0.5 + 0.025
        for row_i, wz in enumerate((bz + wh - 0.72, bz + wh - 1.85)):
            for col_i in range(3):
                wy_off = (col_i - 1) * (wy * 0.28)
                lit = ((seed * 7 + row_i * 3 + col_i * 5) % 10) < 3
                make_box(f"Ext_Win_{idx}_{row_i}_{col_i}", (0.04, 0.58, 0.84), (fx, ry + wy_off, wz), mats["ext_window_lit" if lit else "ext_window_dark"], col, bevel=0.0)

    # Silhouetted organic tree crowns peeking warmly between townhouses
    for ti, (tx, ty, tz, sc) in enumerate([
        (-13.8, 0.55, -1.75, 1.05),
        (-14.2, 4.75, -1.65, 1.18),
        (-19.2, 2.75, -1.10, 1.32),
        (-19.0, 8.20, -1.25, 1.24),
        (-13.4, -3.60, -1.90, 0.95),
    ]):
        _build_exterior_tree(f"Ext_Tree_{ti}", tx, ty, tz, sc, mats["ext_tree_sunset"], col)


def _add_wall_sconce(name, x, y, z, mats, col):
    make_box(name + "_Base", (0.11, 0.032, 0.22), (x, y, z), mats["brass"], col, bevel=0.006)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.072, location=(x, y - 0.068, z + 0.02))
    globe = bpy.context.active_object
    globe.name = name + "_Globe"
    for p in globe.data.polygons:
        p.use_smooth = True
    globe.data.materials.append(mats["opal_glass"])
    link_obj(globe, col)


def _add_crown_strip(name, size, loc, mat, col):
    make_box(name, size, loc, mat, col, bevel=0.002)


def _add_light_switch(name, location, rot_z, mats, col):
    sr = bpy.data.objects.new(name, None)
    sr.location = location
    sr.rotation_euler = (0.0, 0.0, rot_z)
    link_obj(sr, col)
    make_box(name + "_Plate", (0.082, 0.012, 0.082), (0.0, 0.0, 0.0), mats["trim_white"], col, bevel=0.003, parent=sr)
    make_box(name + "_Rocker", (0.052, 0.012, 0.052), (0.0, -0.004, 0.0), mats["paper_white"], col, bevel=0.002, rotation=(math.radians(4.0), 0.0, 0.0), parent=sr)


def _build_radiator(mats, col):
    """Classic 14-rib white Altbau cast-iron radiator under the window."""
    rad = bpy.data.objects.new("Altbau_Radiator", None)
    rad.location = (-2.75, 2.70, 0.0)
    link_obj(rad, col)
    for i in range(14):
        ry = -0.65 + i * (1.30 / 13.0)
        make_box(f"Rad_Rib_{i}", (0.085, 0.048, 0.36), (0.0, ry, 0.315), mats["trim_white"], col, bevel=0.012, parent=rad)
    # Top & bottom manifold pipes
    for pz in (0.175, 0.455):
        bpy.ops.mesh.primitive_cylinder_add(vertices=18, radius=0.020, depth=1.38, location=(0.0, 0.0, pz), rotation=(math.pi * 0.5, 0.0, 0.0))
        pipe = bpy.context.active_object
        pipe.name = f"Rad_Pipe_{pz:.2f}"
        for p in pipe.data.polygons:
            p.use_smooth = True
        pipe.data.materials.append(mats["trim_white"])
        pipe.parent = rad
        link_obj(pipe, col)
    # Wall mounting brackets
    for by in (-0.52, 0.52):
        make_box(f"Rad_Bracket_{by:.2f}", (0.085, 0.024, 0.024), (-0.065, by, 0.315), mats["steel_brushed"], col, bevel=0.002, parent=rad)
    # Side thermostat valve
    bpy.ops.mesh.primitive_cylinder_add(vertices=18, radius=0.018, depth=0.068, location=(0.0, -0.735, 0.455), rotation=(math.pi * 0.5, 0.0, 0.0))
    val = bpy.context.active_object
    val.name = "Rad_Thermostat"
    val.data.materials.append(mats["paper_white"])
    val.parent = rad
    link_obj(val, col)


def _add_door_kassette(name_prefix, cx, cz, w, h, y_face, mats, col, parent):
    """Molded raised-frame Altbau door panel on -Y stairwell face."""
    t_bar = 0.024
    depth = 0.012
    make_box(f"{name_prefix}_Top", (w, depth, t_bar), (cx, y_face, cz + h * 0.5 - t_bar * 0.5), mats["door_white"], col, bevel=0.003, parent=parent)
    make_box(f"{name_prefix}_Bot", (w, depth, t_bar), (cx, y_face, cz - h * 0.5 + t_bar * 0.5), mats["door_white"], col, bevel=0.003, parent=parent)
    make_box(f"{name_prefix}_L", (t_bar, depth, h), (cx - w * 0.5 + t_bar * 0.5, y_face, cz), mats["door_white"], col, bevel=0.003, parent=parent)
    make_box(f"{name_prefix}_R", (t_bar, depth, h), (cx + w * 0.5 - t_bar * 0.5, y_face, cz), mats["door_white"], col, bevel=0.003, parent=parent)
    make_box(f"{name_prefix}_Inner", (w - t_bar * 2.6, 0.006, h - t_bar * 2.6), (cx, y_face + 0.002, cz), mats["door_white"], col, bevel=0.004, parent=parent)


def build_architecture(mats, col):
    h_ceil = 2.85
    wt = 0.14

    # 1. Floors: Terrazzo stairwell landing (Y < -2.40) + Herringbone oak inside apartment (Y >= -2.40)
    make_box("Floor_Stairwell", (3.60, 2.20, 0.06), (0.0, -3.50, -0.03), mats["floor_terrazzo"], col, bevel=0.0)
    make_box("Floor_LivingHall", (6.00, 7.80, 0.06), (0.0, 1.50, -0.03), mats["floor_oak"], col, bevel=0.0)
    make_box("Ceiling_Main", (6.00, 10.20, 0.08), (0.0, 0.50, h_ceil + 0.04), mats["ceiling"], col, bevel=0.0)

    # 2. Stairwell landing walls (Y in [-4.50, -2.40], X in [-1.62, +1.62]) — upper plaster + lower sage-taupe Altbau dado!
    dado_h = 1.12
    up_h = h_ceil - dado_h
    up_z = dado_h + up_h * 0.5
    make_box("Wall_Stair_L_Up", (wt, 2.18, up_h), (-1.62 - wt * 0.5, -3.45, up_z), mats["wall_stair"], col, bevel=0.0)
    make_box("Wall_Stair_L_Lo", (wt, 2.18, dado_h), (-1.62 - wt * 0.5, -3.45, dado_h * 0.5), mats["wall_stair_lower"], col, bevel=0.0)
    make_box("Wall_Stair_R_Up", (wt, 2.18, up_h), (1.62 + wt * 0.5, -3.45, up_z), mats["wall_stair"], col, bevel=0.0)
    make_box("Wall_Stair_R_Lo", (wt, 2.18, dado_h), (1.62 + wt * 0.5, -3.45, dado_h * 0.5), mats["wall_stair_lower"], col, bevel=0.0)
    make_box("Wall_Stair_Back_Up", (3.56, wt, up_h), (0.0, -4.50 - wt * 0.5, up_z), mats["wall_stair"], col, bevel=0.0)
    make_box("Wall_Stair_Back_Lo", (3.56, wt, dado_h), (0.0, -4.50 - wt * 0.5, dado_h * 0.5), mats["wall_stair_lower"], col, bevel=0.0)

    # Chair-rail moldings along stairwell dado top
    make_box("DadoRail_Stair_L", (0.024, 2.16, 0.036), (-1.608, -3.45, dado_h), mats["trim_white"], col, bevel=0.004)
    make_box("DadoRail_Stair_R", (0.024, 2.16, 0.036), (1.608, -3.45, dado_h), mats["trim_white"], col, bevel=0.004)
    make_box("DadoRail_Stair_Back", (3.26, 0.024, 0.036), (0.0, -4.488, dado_h), mats["trim_white"], col, bevel=0.004)

    # Outer front-entry partition wall at Y = -2.40 with doorway X in [-0.47, +0.47], Z in [0, 2.12]
    side_w = 1.62 - 0.47
    make_box("Wall_Entry_L", (side_w, wt, h_ceil), (-0.47 - side_w * 0.5, -2.40, h_ceil * 0.5), mats["wall_hall"], col, bevel=0.0)
    make_box("Wall_Entry_R", (side_w, wt, h_ceil), (0.47 + side_w * 0.5, -2.40, h_ceil * 0.5), mats["wall_hall"], col, bevel=0.0)
    make_box("Wall_Entry_Head", (0.94, wt, h_ceil - 2.12), (0.0, -2.40, 2.12 + (h_ceil - 2.12) * 0.5), mats["wall_hall"], col, bevel=0.0)
    # Matching painted dado panels + white chair rail on the stairwell face (-Y) of the entry wall
    make_box("Wall_Entry_L_Dado", (side_w, 0.008, dado_h), (-0.47 - side_w * 0.5, -2.473, dado_h * 0.5), mats["wall_stair_lower"], col, bevel=0.0)
    make_box("Wall_Entry_R_Dado", (side_w, 0.008, dado_h), (0.47 + side_w * 0.5, -2.473, dado_h * 0.5), mats["wall_stair_lower"], col, bevel=0.0)
    make_box("DadoRail_Entry_L", (side_w, 0.024, 0.036), (-0.47 - side_w * 0.5, -2.478, dado_h), mats["trim_white"], col, bevel=0.004)
    make_box("DadoRail_Entry_R", (side_w, 0.024, 0.036), (0.47 + side_w * 0.5, -2.478, dado_h), mats["trim_white"], col, bevel=0.004)

    # Oak stairwell handrail along left stairwell wall
    make_box("Stair_Handrail", (0.048, 1.38, 0.038), (-1.52, -3.60, 0.96), mats["oak"], col, bevel=0.009)
    for hy in (-4.12, -3.08):
        make_box(f"Stair_HandrailPost_{hy:.2f}", (0.092, 0.020, 0.020), (-1.565, hy, 0.935), mats["steel_black"], col, bevel=0.003)

    # Entry door trim frame (wider stepped Altbau casing)
    make_box("DoorFrame_Left", (0.068, wt + 0.042, 2.16), (-0.49, -2.40, 1.08), mats["trim_white"], col, bevel=0.005)
    make_box("DoorFrame_Right", (0.068, wt + 0.042, 2.16), (0.49, -2.40, 1.08), mats["trim_white"], col, bevel=0.005)
    make_box("DoorFrame_Top", (1.05, wt + 0.042, 0.068), (0.0, -2.40, 2.16), mats["trim_white"], col, bevel=0.005)

    # Stairwell exterior touches (doormat, sconces, brass doorbell, light switch, Kehrwoche note!)
    make_box("Stair_Doormat", (0.78, 0.46, 0.018), (0.0, -2.74, 0.009), mats["doormat_coir"], col, bevel=0.004)
    _add_wall_sconce("Stair_Sconce_L", -0.96, -2.485, 1.88, mats, col)
    _add_wall_sconce("Stair_Sconce_R", 0.96, -2.485, 1.88, mats, col)
    make_box("Stair_BellPlate", (0.068, 0.014, 0.11), (0.64, -2.478, 1.32), mats["brass"], col, bevel=0.004)
    bpy.ops.mesh.primitive_cylinder_add(vertices=18, radius=0.016, depth=0.018, location=(0.64, -2.488, 1.32), rotation=(math.pi * 0.5, 0.0, 0.0))
    bell_btn = bpy.context.active_object
    bell_btn.name = "Stair_BellBtn"
    bell_btn.data.materials.append(mats["steel_black"])
    link_obj(bell_btn, col)
    _add_light_switch("Switch_Stair", (0.64, -2.480, 1.00), 0.0, mats, col)

    make_box("Stair_KehrwocheBacking", (0.205, 0.004, 0.275), (-0.70, -2.475, 1.44), mats["paper_matte"], col, bevel=0.0, rotation=(0.0, math.radians(-2.5), 0.0))
    _make_uv_quad("Stair_KehrwocheFace", 0.20, 0.27, mats["kehrwoche_note"], col, location=(-0.70, -2.479, 1.44), rotation=(0.0, math.radians(-2.5), 0.0))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.012, location=(-0.70, -2.484, 1.56))
    pin = bpy.context.active_object
    pin.name = "Stair_KehrwochePin"
    pin.data.materials.append(mats["mario_red"])
    link_obj(pin, col)

    # 3. Hallway side walls: X in [-1.48, +1.48], Y in [-2.40, 0.00]
    make_box("Wall_Hall_Left", (wt, 2.46, h_ceil), (-1.48 - wt * 0.5, -1.20, h_ceil * 0.5), mats["wall_hall"], col, bevel=0.0)
    make_box("Wall_Hall_Right", (wt, 2.46, h_ceil), (1.48 + wt * 0.5, -1.20, h_ceil * 0.5), mats["wall_hall"], col, bevel=0.0)
    _add_light_switch("Switch_Hall", (0.64, -2.322, 1.10), math.pi, mats, col)

    # 4. OPEN modern passage between Hallway & Living Room at Y = 0.00 (X in [-0.88, +0.88], Z in [0, 2.38], NO door!)
    p_left_w = -0.88 - (-2.85)
    make_box("Wall_Passage_Left", (p_left_w, wt, h_ceil), (-2.85 + p_left_w * 0.5, 0.0, h_ceil * 0.5), mats["wall_cream"], col, bevel=0.0)
    p_right_w = 2.85 - 0.88
    make_box("Wall_Passage_Right", (p_right_w, wt, h_ceil), (0.88 + p_right_w * 0.5, 0.0, h_ceil * 0.5), mats["wall_cream"], col, bevel=0.0)
    make_box("Wall_Passage_Head", (1.76, wt, h_ceil - 2.38), (0.0, 0.0, 2.38 + (h_ceil - 2.38) * 0.5), mats["wall_cream"], col, bevel=0.0)
    make_box("PassageFrame_L", (0.056, wt + 0.032, 2.42), (-0.895, 0.0, 1.21), mats["trim_white"], col, bevel=0.004)
    make_box("PassageFrame_R", (0.056, wt + 0.032, 2.42), (0.895, 0.0, 1.21), mats["trim_white"], col, bevel=0.004)
    make_box("PassageFrame_T", (1.846, wt + 0.032, 0.056), (0.0, 0.0, 2.41), mats["trim_white"], col, bevel=0.004)
    _add_light_switch("Switch_Living", (1.06, 0.075, 1.10), math.pi, mats, col)

    # 5. Living room walls: X in [-2.85, +2.85], Y in [0.00, +5.20]
    make_box("Wall_Living_Back", (5.98, wt, h_ceil), (0.0, 5.20 + wt * 0.5, h_ceil * 0.5), mats["wall_accent_botanical"], col, bevel=0.0)
    make_box("Wall_Living_Right", (wt, 5.34, h_ceil), (2.85 + wt * 0.5, 2.60, h_ceil * 0.5), mats["wall_cream"], col, bevel=0.0)
    make_box("Wall_Living_Left_Near", (wt, 1.30, h_ceil), (-2.85 - wt * 0.5, 0.65, h_ceil * 0.5), mats["wall_cream"], col, bevel=0.0)
    make_box("Wall_Living_Left_Far", (wt, 1.15, h_ceil), (-2.85 - wt * 0.5, 4.675, h_ceil * 0.5), mats["wall_cream"], col, bevel=0.0)
    make_box("Wall_Living_Left_Sill", (wt, 2.80, 0.55), (-2.85 - wt * 0.5, 2.70, 0.275), mats["wall_cream"], col, bevel=0.0)
    make_box("Wall_Living_Left_Head", (wt, 2.80, h_ceil - 2.58), (-2.85 - wt * 0.5, 2.70, 2.58 + (h_ceil - 2.58) * 0.5), mats["wall_cream"], col, bevel=0.0)
    make_box("Window_Sill", (0.28, 2.92, 0.036), (-2.83, 2.70, 0.555), mats["trim_white"], col, bevel=0.005)
    make_box("Window_Sill_Ext", (0.12, 2.92, 0.028), (-3.02, 2.70, 0.550), mats["ext_roof_slate"], col, bevel=0.003)

    wx = -2.92
    make_box("Win_Bot", (0.06, 2.82, 0.055), (wx, 2.70, 0.595), mats["steel_black"], col, bevel=0.003)
    make_box("Win_Top", (0.06, 2.82, 0.055), (wx, 2.70, 2.555), mats["steel_black"], col, bevel=0.003)
    make_box("Win_Left", (0.06, 0.055, 2.02), (wx, 1.32, 1.575), mats["steel_black"], col, bevel=0.003)
    make_box("Win_Right", (0.06, 0.055, 2.02), (wx, 4.08, 1.575), mats["steel_black"], col, bevel=0.003)
    make_box("Win_Mullion_1", (0.05, 0.038, 1.96), (wx, 2.23, 1.575), mats["steel_black"], col, bevel=0.002)
    make_box("Win_Mullion_2", (0.05, 0.038, 1.96), (wx, 3.17, 1.575), mats["steel_black"], col, bevel=0.002)
    make_box("Win_Transom", (0.045, 2.76, 0.032), (wx, 2.70, 2.06), mats["steel_black"], col, bevel=0.002)
    # 6 real architectural window glass panes + chamfered inner glazing beads
    pane_ys = [(1.348, 2.210), (2.250, 3.150), (3.190, 4.052)]
    pane_zs = [(0.624, 2.044), (2.076, 2.528)]
    p_idx = 0
    for y0, y1 in pane_ys:
        for z0, z1 in pane_zs:
            cy, cz = (y0 + y1) * 0.5, (z0 + z1) * 0.5
            pw, ph = y1 - y0, z1 - z0
            make_box(f"Win_Glass_{p_idx}", (0.005, pw, ph), (wx, cy, cz), mats["window_glass"], col, bevel=0.0)
            make_box(f"Win_BeadTop_{p_idx}", (0.014, pw, 0.012), (wx + 0.016, cy, z1 - 0.006), mats["steel_black"], col, bevel=0.002)
            make_box(f"Win_BeadBot_{p_idx}", (0.014, pw, 0.012), (wx + 0.016, cy, z0 + 0.006), mats["steel_black"], col, bevel=0.002)
            p_idx += 1
    # Matte-black window latch handles
    for idx, my in enumerate((2.23, 3.17)):
        make_box(f"Win_HandleBase_{idx}", (0.022, 0.028, 0.068), (wx + 0.032, my, 1.38), mats["steel_black"], col, bevel=0.003)
        make_box(f"Win_HandleLever_{idx}", (0.034, 0.016, 0.115), (wx + 0.052, my, 1.335), mats["steel_black"], col, bevel=0.004)

    # Classic Altbau ribbed cast-iron radiator under window
    _build_radiator(mats, col)

    # Curtains hung cleanly inside room at X = -2.54 (15cm clear of Window_Sill & radiator!)
    curt_x = -2.54
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.013, depth=3.84, location=(curt_x, 2.70, 2.70), rotation=(math.pi * 0.5, 0.0, 0.0))
    rod = bpy.context.active_object
    rod.name = "Curtain_Rod"
    rod.data.materials.append(mats["steel_black"])
    link_obj(rod, col)
    # Curtain rod finials & wall brackets
    for fy in (0.76, 4.64):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.022, location=(curt_x, fy, 2.70))
        fn = bpy.context.active_object
        fn.name = f"Curtain_Finial_{fy:.2f}"
        fn.data.materials.append(mats["brass"])
        link_obj(fn, col)
    for by in (0.84, 2.70, 4.56):
        make_box(f"Curtain_Bracket_{by:.2f}", (0.31, 0.018, 0.022), (-2.695, by, 2.70), mats["steel_black"], col, bevel=0.002)
    for idx, ry in enumerate([0.88, 1.02, 1.16, 1.30, 1.46, 3.94, 4.08, 4.22, 4.36, 4.52]):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.020, minor_radius=0.0035, location=(curt_x, ry, 2.70), rotation=(math.pi * 0.5, 0.0, 0.0))
        ring = bpy.context.active_object
        ring.name = f"Curtain_Ring_{idx}"
        ring.data.materials.append(mats["steel_black"])
        link_obj(ring, col)
    curt_cols = [
        bpy.data.objects.get("Window_Sill"),
        bpy.data.objects.get("Floor_LivingHall"),
        bpy.data.objects.get("Wall_Living_Left_Near"),
        bpy.data.objects.get("Wall_Living_Left_Far"),
    ]
    _build_curtain_panel("Curtain_Near", curt_x, 0.86, 1.50, 0.012, 2.685, mats["curtain_linen"], col, colliders=curt_cols)
    _build_curtain_panel("Curtain_Far", curt_x, 3.90, 4.54, 0.012, 2.685, mats["curtain_linen"], col, colliders=curt_cols)

    # Taller profiled Altbau baseboards (0.105 m + stepped cap trim!)
    bh, bt = 0.105, 0.018
    # Base_Entry_* stops flush at outer edge of DoorFrame_Left/Right (x = +-0.526, 0 overlap!)
    entry_base_w = 1.62 - 0.526
    for nm, sz, lc in [
        ("Base_Back", (5.72, bt, bh), (0.0, 5.20 - bt * 0.5, bh * 0.5)),
        ("Base_Right", (bt, 5.22, bh), (2.85 - bt * 0.5, 2.60, bh * 0.5)),
        ("Base_Left_Near", (bt, 5.22, bh), (-2.85 + bt * 0.5, 2.60, bh * 0.5)),
        ("Base_Hall_L", (bt, 2.38, bh), (-1.48 + bt * 0.5, -1.20, bh * 0.5)),
        ("Base_Hall_R", (bt, 2.38, bh), (1.48 - bt * 0.5, -1.20, bh * 0.5)),
        ("Base_Stair_L", (bt, 2.12, bh), (-1.62 + bt * 0.5, -3.45, bh * 0.5)),
        ("Base_Stair_R", (bt, 2.12, bh), (1.62 - bt * 0.5, -3.45, bh * 0.5)),
        ("Base_Stair_Back", (3.24, bt, bh), (0.0, -4.50 + bt * 0.5, bh * 0.5)),
        ("Base_Entry_L", (entry_base_w, bt, bh), (-0.526 - entry_base_w * 0.5, -2.475 - bt * 0.5, bh * 0.5)),
        ("Base_Entry_R", (entry_base_w, bt, bh), (0.526 + entry_base_w * 0.5, -2.475 - bt * 0.5, bh * 0.5)),
    ]:
        make_box(nm, sz, lc, mats["trim_white"], col, bevel=0.002)
        cap_sz = (sz[0] + (0.006 if sz[0] < 0.05 else 0.0), sz[1] + (0.006 if sz[1] < 0.05 else 0.0), 0.018)
        make_box(nm + "_Cap", cap_sz, (lc[0], lc[1], bh + 0.009), mats["trim_white"], col, bevel=0.003)

    # Stepped Altbau ceiling crown moldings (Stuckleisten) around living room, hallway & stairwell!
    for tier_idx, (ch, cd, cz) in enumerate([(0.052, 0.068, h_ceil - 0.026), (0.036, 0.034, h_ceil - 0.070)]):
        for nm, sz, lc in [
            (f"Crown_Liv_Back_{tier_idx}", (5.72, cd, ch), (0.0, 5.20 - cd * 0.5, cz)),
            (f"Crown_Liv_Front_{tier_idx}", (5.72, cd, ch), (0.0, 0.07 + cd * 0.5, cz)),
            (f"Crown_Liv_Left_{tier_idx}", (cd, 5.20, ch), (-2.85 + cd * 0.5, 2.60, cz)),
            (f"Crown_Liv_Right_{tier_idx}", (cd, 5.20, ch), (2.85 - cd * 0.5, 2.60, cz)),
            (f"Crown_Hall_L_{tier_idx}", (cd, 2.40, ch), (-1.48 + cd * 0.5, -1.20, cz)),
            (f"Crown_Hall_R_{tier_idx}", (cd, 2.40, ch), (1.48 - cd * 0.5, -1.20, cz)),
            (f"Crown_Hall_Back_{tier_idx}", (2.96, cd, ch), (0.0, -2.33 + cd * 0.5, cz)),
            (f"Crown_Stair_Front_{tier_idx}", (3.24, cd, ch), (0.0, -2.47 - cd * 0.5, cz)),
            (f"Crown_Stair_L_{tier_idx}", (cd, 2.10, ch), (-1.62 + cd * 0.5, -3.45, cz)),
            (f"Crown_Stair_R_{tier_idx}", (cd, 2.10, ch), (1.62 - cd * 0.5, -3.45, cz)),
        ]:
            _add_crown_strip(nm, sz, lc, mats["trim_white"], col)

    # 6. Animated Apartment Entry Door AT Y = -2.40 (Altbau Kassettentür with peephole & lock cylinder!)
    door_pivot = bpy.data.objects.new("Door_Pivot", None)
    door_pivot.location = (-0.455, -2.37, 0.0)
    link_obj(door_pivot, col)

    # Door slab bottom clears interior coir doormat (z = 0..0.009) with 3mm sweep gap (z_min = 0.012)!
    make_box("Door_Slab", (0.91, 0.044, 2.098), (0.455, 0.0, 1.061), mats["door_white"], col, bevel=0.004, parent=door_pivot)
    _add_door_kassette("Door_Kassette_Top", 0.455, 1.48, 0.62, 0.72, -0.025, mats, col, door_pivot)
    _add_door_kassette("Door_Kassette_Bot", 0.455, 0.54, 0.62, 0.64, -0.025, mats, col, door_pivot)
    _add_door_kassette("Door_Kassette_In_Top", 0.455, 1.48, 0.62, 0.72, 0.025, mats, col, door_pivot)
    _add_door_kassette("Door_Kassette_In_Bot", 0.455, 0.54, 0.62, 0.64, 0.025, mats, col, door_pivot)

    make_box("Door_Nameplate_Base", (0.295, 0.008, 0.098), (0.455, -0.032, 1.48), mats["brass"], col, bevel=0.002, parent=door_pivot)
    _make_uv_quad("Door_Nameplate_Face", 0.288, 0.092, mats["nameplate"], col, location=(0.455, -0.0368, 1.48), parent=door_pivot)

    # Brass peephole (Türspion) above nameplate + interior viewer
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.015, depth=0.014, location=(0.455, -0.033, 1.63), rotation=(math.pi * 0.5, 0.0, 0.0))
    peep = bpy.context.active_object
    peep.name = "Door_PeepholeRim"
    peep.data.materials.append(mats["brass"])
    peep.parent = door_pivot
    link_obj(peep, col)
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.008, depth=0.016, location=(0.455, -0.035, 1.63), rotation=(math.pi * 0.5, 0.0, 0.0))
    peep_lens = bpy.context.active_object
    peep_lens.name = "Door_PeepholeLens"
    peep_lens.data.materials.append(mats["sunglasses_lens"])
    peep_lens.parent = door_pivot
    link_obj(peep_lens, col)
    bpy.ops.mesh.primitive_cylinder_add(vertices=18, radius=0.012, depth=0.014, location=(0.455, 0.028, 1.63), rotation=(math.pi * 0.5, 0.0, 0.0))
    peep_in = bpy.context.active_object
    peep_in.name = "Door_Peephole_Room"
    peep_in.data.materials.append(mats["brass"])
    peep_in.parent = door_pivot
    link_obj(peep_in, col)

    # Rosette, handle lever & lock cylinder below lever
    make_box("Door_Rosette_Hall", (0.056, 0.012, 0.056), (0.81, -0.026, 1.02), mats["steel_black"], col, bevel=0.006, parent=door_pivot)
    make_box("Door_Rosette_Room", (0.056, 0.012, 0.056), (0.81, 0.026, 1.02), mats["steel_black"], col, bevel=0.006, parent=door_pivot)
    make_box("Door_KeyRosette_Hall", (0.044, 0.010, 0.054), (0.81, -0.026, 0.91), mats["steel_black"], col, bevel=0.006, parent=door_pivot)
    make_box("Door_KeyRosette_Room", (0.044, 0.010, 0.054), (0.81, 0.026, 0.91), mats["steel_black"], col, bevel=0.006, parent=door_pivot)
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.012, depth=0.014, location=(0.81, -0.031, 0.91), rotation=(math.pi * 0.5, 0.0, 0.0))
    cyl = bpy.context.active_object
    cyl.name = "Door_LockCylinder"
    cyl.data.materials.append(mats["steel_brushed"])
    cyl.parent = door_pivot
    link_obj(cyl, col)

    handle_pivot = bpy.data.objects.new("Door_Handle_Pivot", None)
    handle_pivot.location = (0.81, 0.0, 1.02)
    handle_pivot.parent = door_pivot
    link_obj(handle_pivot, col)
    make_box("Door_Lever_Hall", (0.125, 0.018, 0.020), (-0.055, -0.068, 0.0), mats["steel_black"], col, bevel=0.005, parent=handle_pivot)
    make_box("Door_Lever_Stem_Hall", (0.020, 0.048, 0.020), (0.0, -0.044, 0.0), mats["steel_black"], col, bevel=0.004, parent=handle_pivot)
    make_box("Door_Lever_Room", (0.125, 0.018, 0.020), (-0.055, 0.068, 0.0), mats["steel_black"], col, bevel=0.005, parent=handle_pivot)
    make_box("Door_Lever_Stem_Room", (0.020, 0.048, 0.020), (0.0, 0.044, 0.0), mats["steel_black"], col, bevel=0.004, parent=handle_pivot)

    door_pivot.rotation_euler = (0.0, 0.0, 0.0)
    door_pivot.keyframe_insert(data_path="rotation_euler", frame=1)
    door_pivot.keyframe_insert(data_path="rotation_euler", frame=14)
    door_pivot.rotation_euler = (0.0, 0.0, math.radians(98.0))
    door_pivot.keyframe_insert(data_path="rotation_euler", frame=40)

    handle_pivot.rotation_euler = (0.0, 0.0, 0.0)
    handle_pivot.keyframe_insert(data_path="rotation_euler", frame=1)
    handle_pivot.keyframe_insert(data_path="rotation_euler", frame=8)
    handle_pivot.rotation_euler = (0.0, math.radians(-30.0), 0.0)
    handle_pivot.keyframe_insert(data_path="rotation_euler", frame=14)
    handle_pivot.rotation_euler = (0.0, 0.0, 0.0)
    handle_pivot.keyframe_insert(data_path="rotation_euler", frame=24)

    # 7. Exterior rooftops & trees (no sunset card — real Poly Haven sunset HDRI shines straight through!)
    _build_exterior_silhouettes(mats, col)

    return door_pivot, handle_pivot


def _add_area_light(name, location, rotation, energy, color, size, size_y, col, use_shadow=True, is_portal=False, spread_deg=110.0):
    ldata = bpy.data.lights.new(name=name + "_Data", type="AREA")
    ldata.shape = "RECTANGLE"
    ldata.size = size
    ldata.size_y = size_y
    if hasattr(ldata, "is_portal"):
        ldata.is_portal = is_portal
    elif hasattr(ldata, "cycles") and hasattr(ldata.cycles, "is_portal"):
        ldata.cycles.is_portal = is_portal
    if not is_portal:
        ldata.energy = energy
        ldata.color = color
        if hasattr(ldata, "use_shadow"):
            ldata.use_shadow = use_shadow
        if hasattr(ldata, "spread"):
            ldata.spread = math.radians(spread_deg)
    lobj = bpy.data.objects.new(name, ldata)
    lobj.location = location
    lobj.rotation_euler = rotation
    link_obj(lobj, col)
    return lobj


def _add_point_light(name, location, energy, color, radius, col):
    ldata = bpy.data.lights.new(name=name + "_Data", type="POINT")
    ldata.energy = energy
    ldata.color = color
    ldata.shadow_soft_size = radius
    lobj = bpy.data.objects.new(name, ldata)
    lobj.location = location
    link_obj(lobj, col)
    return lobj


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
                print(f"[room_tour] Cycles GPU enabled ({backend}): {[d.name for d in gpus]}")
                device_found = True
                break
        except Exception as exc:
            print(f"[room_tour] Cycles backend {backend} unavailable: {exc}")
    if not device_found:
        scene.cycles.device = "CPU"
        print("[room_tour] Cycles fallback: CPU")


def setup_golden_hour_lighting(scene, col, hdri_path=None, samples=96):
    _enable_cycles_hip(scene)
    cy = scene.cycles
    cy.samples = int(samples)
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.02
    cy.use_denoising = True
    try:
        cy.denoiser = "OPENIMAGEDENOISE"
        cy.denoising_input_passes = "RGB_ALBEDO_NORMAL"
        cy.denoising_prefilter = "ACCURATE"
    except Exception:
        pass
    cy.max_bounces = 8
    cy.diffuse_bounces = 4
    cy.glossy_bounces = 4
    cy.transmission_bounces = 6
    cy.transparent_max_bounces = 12
    cy.sample_clamp_indirect = 8.0

    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        try:
            scene.view_settings.look = "None"
        except Exception:
            pass
    scene.view_settings.exposure = 0.0

    world = scene.world or bpy.data.worlds.new("World_GoldenHour")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    out.location = (520, 0)
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.location = (260, 0)
    if hdri_path and os.path.isfile(hdri_path):
        img = bpy.data.images.load(hdri_path, check_existing=True)
        try:
            img.pack()
        except Exception:
            pass
        tc = nt.nodes.new("ShaderNodeTexCoord")
        tc.location = (-560, 0)
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.location = (-360, 0)
        mp.inputs["Rotation"].default_value = (0.0, 0.0, math.radians(-129.0))
        env = nt.nodes.new("ShaderNodeTexEnvironment")
        env.location = (-100, 0)
        env.image = img
        bg.inputs["Strength"].default_value = 1.25
        nt.links.new(tc.outputs["Generated"], mp.inputs["Vector"])
        nt.links.new(mp.outputs["Vector"], env.inputs["Vector"])
        nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    else:
        bg.inputs["Color"].default_value = (0.85, 0.56, 0.36, 1.0)
        bg.inputs["Strength"].default_value = 0.45
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    # Warm Golden Hour sun pouring diagonally through the left window across armchair, rug & parquet
    sun_d = bpy.data.lights.new("Sun_GoldenHour_Data", type="SUN")
    sun_d.energy = 14.0
    sun_d.color = (1.0, 0.72, 0.42)
    sun_d.angle = math.radians(1.6)
    sun = bpy.data.objects.new("Sun_GoldenHour", sun_d)
    sun.location = (-4.8, 2.2, 2.5)
    sun.rotation_euler = (math.radians(66.0), 0.0, math.radians(-68.0))
    link_obj(sun, col)

    # Window HDRI sky portal (massively cleans Cycles indirect noise!)
    _add_area_light("Portal_Window", (-2.98, 2.70, 1.56), (math.radians(90.0), 0.0, math.radians(-90.0)), 0.0, (1.0, 1.0, 1.0), 2.72, 1.98, col, is_portal=True)

    # Warm physical practical lights (zero fake side fill lights -> natural Cycles bounce & ZERO diagonal cuts!)
    _add_point_light("Light_ArcLampPool", (-1.34, 2.86, 1.64), 44.0, (1.0, 0.74, 0.42), 0.16, col)
    _add_point_light("Light_CeilingPendant", (0.14, 2.55, 2.12), 42.0, (1.0, 0.80, 0.54), 0.26, col)
    _add_point_light("Light_DeskBanker", (2.46, 3.48, 0.99), 28.0, (1.0, 0.86, 0.56), 0.08, col)

    # Hallway lighting: warm pendant + soft overhead ceiling bounce
    _add_point_light("Light_HallPendant", (0.0, -1.16, 2.28), 52.0, (1.0, 0.82, 0.56), 0.22, col)
    _add_area_light("Light_HallBounce", (0.0, -1.25, 2.74), (0.0, 0.0, 0.0), 12.0, (1.0, 0.84, 0.62), 1.2, 1.4, col, spread_deg=130.0)
    _add_point_light("Light_BriefcaseEmerald", (-1.02, -0.36, 0.24), 7.5, (0.12, 1.0, 0.46), 0.05, col)

    # Stairwell landing lighting: warm sconces + soft overhead ceiling lamp
    _add_point_light("Light_StairSconce_L", (-0.96, -2.62, 1.88), 38.0, (1.0, 0.76, 0.44), 0.11, col)
    _add_point_light("Light_StairSconce_R", (0.96, -2.62, 1.88), 38.0, (1.0, 0.76, 0.44), 0.11, col)
    _add_area_light("Light_StairOverhead", (0.0, -3.45, 2.74), (0.0, 0.0, 0.0), 36.0, (1.0, 0.84, 0.60), 1.4, 1.2, col, spread_deg=130.0)
