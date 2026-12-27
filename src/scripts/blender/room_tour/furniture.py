"""Modern furniture (v3): Box-UV cushions/cylinders, Poly Haven CC0 decor/pillow/books/vases/baskets, fixed vinyl sleeve UVs & cozy clutter."""

import math
import os
import bpy
import bmesh
from mathutils import Vector
from .architecture import link_obj, make_box, _make_uv_quad, _add_area_light, assign_box_uvs
from .polyhaven import import_polyhaven_model


def _model_path(polyhaven_cache, asset_id, res="1k"):
    if not polyhaven_cache:
        return None
    p = os.path.join(polyhaven_cache, "models", asset_id, f"{asset_id}_{res}.blend")
    return p if os.path.isfile(p) else None


def _make_cylinder(name, radius, depth, location, mat, col, vertices=28, rotation=(0.0, 0.0, 0.0), parent=None, taper_top=1.0):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=vertices, radius1=radius, radius2=radius * taper_top, depth=depth)
    bm.normal_update()
    assign_box_uvs(bm, uv_scale=1.0)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    obj.rotation_euler = rotation
    for p in obj.data.polygons:
        p.use_smooth = True
    if mat is not None:
        obj.data.materials.append(mat)
    link_obj(obj, col)
    if parent is not None:
        obj.parent = parent
    return obj


def _make_soft_cushion(name, size, location, mat, col, bevel=0.065, rotation=(0.0, 0.0, 0.0), parent=None, puff=0.025):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=4, use_grid_fill=True)
    sx, sy, sz = size
    for v in bm.verts:
        nx, ny, nz = v.co.x * 2.0, v.co.y * 2.0, v.co.z * 2.0
        p = 3.2
        r = max(1e-6, (abs(nx) ** p + abs(ny) ** p + abs(nz) ** p) ** (1.0 / p))
        round_k = min(1.0, bevel / max(min(sx, sy, sz) * 0.5, 1e-4))
        scale_f = (1.0 - round_k * 0.52) + (round_k * 0.52) / r
        vx, vy, vz = v.co.x * scale_f * sx, v.co.y * scale_f * sy, v.co.z * scale_f * sz
        if puff > 0.0:
            bulge = max(0.0, 1.0 - (nx * nx + ny * ny) * 0.48)
            vz += (1.0 if nz >= 0 else -1.0) * puff * bulge
        v.co = (vx, vy, vz)
    bm.normal_update()
    assign_box_uvs(bm, uv_scale=1.0)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    obj.rotation_euler = rotation
    for poly in obj.data.polygons:
        poly.use_smooth = True
    mod = obj.modifiers.new("Subsurf", "SUBSURF")
    mod.levels = 1
    mod.render_levels = 2
    if mat is not None:
        obj.data.materials.append(mat)
    link_obj(obj, col)
    if parent is not None:
        obj.parent = parent
    return obj


def _add_tapered_leg(name, top_pos, bot_pos, r_top, r_bot, mat_wood, mat_cap, col, parent=None):
    dx, dy, dz = bot_pos[0] - top_pos[0], bot_pos[1] - top_pos[1], bot_pos[2] - top_pos[2]
    length = math.sqrt(dx * dx + dy * dy + dz * dz)
    mid = ((top_pos[0] + bot_pos[0]) * 0.5, (top_pos[1] + bot_pos[1]) * 0.5, (top_pos[2] + bot_pos[2]) * 0.5)
    quat = Vector((0.0, 0.0, -1.0)).rotation_difference(Vector((dx, dy, dz)).normalized())
    leg = _make_cylinder(name, r_bot, length, mid, mat_wood, col, vertices=18, parent=parent, taper_top=r_top / max(r_bot, 1e-4))
    leg.rotation_euler = quat.to_euler()
    cap_h = 0.032
    t = cap_h / max(length, 1e-4)
    cap_mid = (bot_pos[0] - dx * t * 0.5, bot_pos[1] - dy * t * 0.5, bot_pos[2] - dz * t * 0.5)
    cap = _make_cylinder(name + "_Cap", r_bot * 1.04, cap_h, cap_mid, mat_cap, col, vertices=18, parent=parent, taper_top=1.06)
    cap.rotation_euler = quat.to_euler()
    return leg


def _make_framed_art(name, art_w, art_h, location, mat_art, mats, col, rotation=(0.0, 0.0, 0.0)):
    root = bpy.data.objects.new(name + "_Root", None)
    root.location = location
    root.rotation_euler = rotation
    link_obj(root, col)
    pad = 0.075
    fw, fh = art_w + pad * 2.0, art_h + pad * 2.0
    make_box(name + "_Back", (fw, 0.022, fh), (0.0, 0.0, 0.0), mats["steel_black"], col, bevel=0.003, parent=root)
    make_box(name + "_Top", (fw + 0.018, 0.034, 0.028), (0.0, -0.007, fh * 0.5 - 0.010), mats["steel_black"], col, bevel=0.003, parent=root)
    make_box(name + "_Bot", (fw + 0.018, 0.034, 0.028), (0.0, -0.007, -fh * 0.5 + 0.010), mats["steel_black"], col, bevel=0.003, parent=root)
    make_box(name + "_L", (0.028, 0.034, fh), (-fw * 0.5 + 0.010, -0.007, 0.0), mats["steel_black"], col, bevel=0.003, parent=root)
    make_box(name + "_R", (0.028, 0.034, fh), (fw * 0.5 - 0.010, -0.007, 0.0), mats["steel_black"], col, bevel=0.003, parent=root)
    make_box(name + "_Mat", (fw - 0.048, 0.010, fh - 0.048), (0.0, -0.013, 0.0), mats["paper_matte"], col, bevel=0.0, parent=root)
    _make_uv_quad(name + "_Art", art_w, art_h, mat_art, col, location=(0.0, -0.0195, 0.0), parent=root)
    return root


def build_coffee_mug(name_prefix, location, mats, col, include_steam=True, scale=1.0, parent=None):
    root = bpy.data.objects.new(name_prefix + "_Root", None)
    root.location = location
    root.scale = (scale, scale, scale)
    link_obj(root, col)
    if parent is not None:
        root.parent = parent

    mesh = bpy.data.meshes.new(name_prefix + "_CupMesh")
    bm = bmesh.new()
    segs = 32
    profile = [(0.0, 0.0), (0.038, 0.0), (0.044, 0.008), (0.046, 0.092), (0.043, 0.098), (0.039, 0.098), (0.037, 0.012), (0.0, 0.012)]
    rings = []
    for r, z in profile:
        rings.append([bm.verts.new((0.0, 0.0, z))] if r == 0.0 else [bm.verts.new((math.cos(2 * math.pi * i / segs) * r, math.sin(2 * math.pi * i / segs) * r, z)) for i in range(segs)])
    for k in range(len(rings) - 1):
        r0, r1 = rings[k], rings[k + 1]
        if len(r0) == 1:
            for i in range(segs):
                bm.faces.new((r0[0], r1[(i + 1) % segs], r1[i]))
        elif len(r1) == 1:
            for i in range(segs):
                bm.faces.new((r0[i], r0[(i + 1) % segs], r1[0]))
        else:
            for i in range(segs):
                ni = (i + 1) % segs
                bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
    bm.to_mesh(mesh)
    bm.free()
    cup = bpy.data.objects.new(name_prefix, mesh)
    for p in cup.data.polygons:
        p.use_smooth = True
    cup.data.materials.append(mats["ceramic_cream"])
    cup.parent = root
    link_obj(cup, col)

    curve = bpy.data.curves.new(name_prefix + "_HandleCurve", type="CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = 0.007
    curve.bevel_resolution = 5
    sp = curve.splines.new("BEZIER")
    pts = [(0.041, 0.0, 0.076), (0.074, 0.0, 0.070), (0.074, 0.0, 0.028), (0.041, 0.0, 0.024)]
    sp.bezier_points.add(len(pts) - 1)
    for i, pt in enumerate(pts):
        sp.bezier_points[i].co = pt
        sp.bezier_points[i].handle_left_type = "AUTO"
        sp.bezier_points[i].handle_right_type = "AUTO"
    handle = bpy.data.objects.new(name_prefix + "_Handle", curve)
    handle.data.materials.append(mats["ceramic_cream"])
    handle.parent = root
    link_obj(handle, col)

    _make_cylinder(name_prefix + "_Coffee", 0.039, 0.004, (0.0, 0.0, 0.083), mats["coffee_dark"], col, vertices=24, parent=root)

    if include_steam:
        for idx, (ox, oy, h_top, amp) in enumerate([(-0.011, 0.004, 0.25, 0.014), (0.010, -0.005, 0.28, 0.016), (0.001, 0.009, 0.21, 0.011)]):
            sc = bpy.data.curves.new(f"{name_prefix}_Steam_{idx}", type="CURVE")
            sc.dimensions = "3D"
            sc.bevel_depth = 0.0055
            sc.bevel_resolution = 4
            ssp = sc.splines.new("NURBS")
            n_pts = 6
            ssp.points.add(n_pts - 1)
            for j in range(n_pts):
                t = j / (n_pts - 1)
                ssp.points[j].co = (ox + math.sin(t * math.pi * 2.2 + idx * 1.1) * amp, oy + math.cos(t * math.pi * 1.6 + idx) * amp * 0.5, 0.105 + t * (h_top - 0.105), 1.0)
                ssp.points[j].radius = 0.65 + 0.55 * math.sin(t * math.pi)
            ssp.use_endpoint_u = True
            sobj = bpy.data.objects.new(f"{name_prefix}_Steam_{idx}", sc)
            sobj.data.materials.append(mats["steam"])
            sobj.parent = root
            link_obj(sobj, col)
    return root


def _add_cushion_piping_loop(name, sx, sy, z_offset, corner_r, mat_piping, col, parent):
    """Build a crisp closed rounded welt piping loop hugging the cushion edge."""
    curve = bpy.data.curves.new(name + "_Curve", type="CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = 0.0065
    curve.bevel_resolution = 5
    sp = curve.splines.new("POLY")
    n_pts = 56
    sp.points.add(n_pts - 1)
    hw, hd = sx * 0.478, sy * 0.478
    p = max(2.8, min(5.5, 2.8 + (min(sx, sy) / max(corner_r * 2.0, 0.04)) * 0.35))
    for i in range(n_pts):
        ang = (2.0 * math.pi * i) / n_pts
        ca, sa = math.cos(ang), math.sin(ang)
        x = math.copysign(abs(ca) ** (2.0 / p), ca) * hw
        y = math.copysign(abs(sa) ** (2.0 / p), sa) * hd
        sp.points[i].co = (x, y, z_offset, 1.0)
    sp.use_cyclic_u = True
    obj = bpy.data.objects.new(name, curve)
    obj.data.materials.append(mat_piping)
    obj.parent = parent
    link_obj(obj, col)
    return obj


def _bake_cloth_pressure_safe(obj, size, pressure=2.4, frames=12):
    """Run real Blender Cloth pressure puff simulation in isolation and bake vertex positions safely."""
    scene = bpy.context.scene
    prev_frame = scene.frame_current
    orig_coords = [v.co.copy() for v in obj.data.vertices]
    try:
        # Pin a small central bottom/mid anchor band so the cushion inflates without drifting
        vg = obj.vertex_groups.new(name="Anchor")
        pinned = []
        sx, sy, sz = size
        for i, v in enumerate(obj.data.vertices):
            nx = abs(v.co.x) / max(sx * 0.5, 1e-4)
            ny = abs(v.co.y) / max(sy * 0.5, 1e-4)
            nz = v.co.z / max(sz * 0.5, 1e-4)
            if nz < -0.58 and nx < 0.55 and ny < 0.55:
                pinned.append(i)
            elif abs(nz) < 0.14 and nx < 0.25 and ny < 0.25:
                pinned.append(i)
        if not pinned:
            pinned = [min(range(len(obj.data.vertices)), key=lambda i: obj.data.vertices[i].co.length)]
        vg.add(pinned, 1.0, "REPLACE")

        mod = obj.modifiers.new("CloudCloth", "CLOTH")
        cs = mod.settings
        cs.quality = 5
        cs.mass = 0.35
        cs.air_damping = 2.0
        cs.tension_stiffness = 14.0
        cs.compression_stiffness = 12.0
        cs.shear_stiffness = 10.0
        cs.bending_stiffness = 0.35
        cs.use_pressure = True
        cs.uniform_pressure_force = float(pressure)
        cs.pressure_factor = 1.0
        cs.shrink_min = -0.03
        cs.vertex_group_mass = "Anchor"
        if hasattr(cs, "effector_weights") and cs.effector_weights is not None:
            cs.effector_weights.gravity = 0.16
        mod.point_cache.frame_start = 1
        mod.point_cache.frame_end = int(frames)

        for f in range(1, int(frames) + 1):
            scene.frame_set(f)
        bpy.context.view_layer.update()

        depsgraph = bpy.context.evaluated_depsgraph_get()
        eval_obj = obj.evaluated_get(depsgraph)
        eval_mesh = eval_obj.to_mesh()
        new_coords = [v.co.copy() for v in eval_mesh.vertices]
        eval_obj.to_mesh_clear()
        obj.modifiers.remove(mod)

        # Sanity check: reject any exploded deformation outside +-28% of intended cushion size
        if len(new_coords) == len(orig_coords):
            xs = [c.x for c in new_coords]
            ys = [c.y for c in new_coords]
            zs = [c.z for c in new_coords]
            ok_x = (max(xs) - min(xs)) <= sx * 1.28
            ok_y = (max(ys) - min(ys)) <= sy * 1.28
            ok_z = (max(zs) - min(zs)) <= sz * 1.32
            if ok_x and ok_y and ok_z and all(math.isfinite(c.x + c.y + c.z) for c in new_coords):
                for v, co in zip(obj.data.vertices, new_coords):
                    v.co = co
                obj.data.update()
            else:
                print(f"[room_tour] WARN: Cloth pressure out-of-bounds on {obj.name}, keeping sculpted base.", flush=True)
    except Exception as exc:
        print(f"[room_tour] WARN: Cloth pressure skipped on {obj.name}: {exc}", flush=True)
        for mod in list(obj.modifiers):
            if mod.type == "CLOTH":
                obj.modifiers.remove(mod)
    finally:
        scene.frame_set(prev_frame)
        bpy.context.view_layer.update()


def _make_cloud_cushion(
    name,
    size,
    location,
    mat,
    mat_piping,
    col,
    rotation=(0.0, 0.0, 0.0),
    parent=None,
    pressure=2.4,
    sink_depth=0.022,
    seam_pinch=0.07,
    add_piping=True,
    wrinkle_amp=0.008,
    cuts=8,
):
    """Build a plush, lived-in Cloud cushion with pinched seams, ergonomic sit dimple, subtle gathers & Cloth puff."""
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=cuts, use_grid_fill=True)
    sx, sy, sz = size
    for v in bm.verts:
        nx, ny, nz = v.co.x * 2.0, v.co.y * 2.0, v.co.z * 2.0
        # Soft squircle rounding for plump pillow corners
        p = 3.6
        r = max(1e-6, (abs(nx) ** p + abs(ny) ** p + abs(nz) ** p) ** (1.0 / p))
        round_k = 0.62
        scale_f = (1.0 - round_k) + round_k / r
        vx = v.co.x * scale_f * sx
        vy = v.co.y * scale_f * sy
        vz = v.co.z * scale_f * sz

        # Crown dome & pinched French-seam equator
        edge_r2 = min(1.3, nx * nx * 0.55 + ny * ny * 0.55)
        dome = max(0.0, 1.0 - edge_r2 * 0.68)
        vz += math.copysign(dome * sz * 0.14, nz) if abs(nz) > 0.05 else 0.0

        equator = max(0.0, 1.0 - abs(nz) * 2.2)
        pinch = 1.0 - seam_pinch * equator * (0.45 + 0.55 * min(1.0, abs(nx * ny) * 1.4))
        vx *= pinch
        vy *= pinch

        # Gentle ergonomic sit/back depression on top face so the cushion feels soft & inviting
        if nz > 0.25 and sink_depth > 0.0:
            gauss = math.exp(-((nx * 1.25) ** 2 + (ny * 1.15) ** 2))
            vz -= sink_depth * gauss

        # Subtle multi-scale organic seam gathers near edges & corners (zero sharp spikes)
        if wrinkle_amp > 0.0:
            edge_fac = max(0.0, min(1.0, max(abs(nx), abs(ny)) - 0.35) / 0.65)
            ang = math.atan2(ny, nx)
            gather = (
                math.sin(ang * 9.0 + nz * 2.2) * 0.45
                + math.sin(ang * 15.0 - nx * 4.5 + ny * 3.1) * 0.35
                + math.cos(nx * 11.0 + ny * 9.0) * 0.20
            )
            vz += gather * wrinkle_amp * edge_fac * (0.5 + 0.5 * abs(nz))
            vx += math.sin(ny * 8.5 + nz * 4.0) * wrinkle_amp * 0.38 * edge_fac
            vy += math.cos(nx * 8.5 + nz * 4.0) * wrinkle_amp * 0.38 * edge_fac

        v.co = (vx, vy, vz)

    bm.normal_update()
    assign_box_uvs(bm, uv_scale=1.0)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    if mat is not None:
        obj.data.materials.append(mat)
    link_obj(obj, col)

    # Run Cloth pressure simulation in clean unparented world space
    if pressure > 0.0:
        _bake_cloth_pressure_safe(obj, size, pressure=pressure, frames=12)

    # Re-assign clean box UVs after bake & add smooth Subsurf
    bm2 = bmesh.new()
    bm2.from_mesh(obj.data)
    bm2.normal_update()
    assign_box_uvs(bm2, uv_scale=1.0)
    bm2.to_mesh(obj.data)
    bm2.free()
    for poly in obj.data.polygons:
        poly.use_smooth = True

    mod = obj.modifiers.new("Subsurf", "SUBSURF")
    mod.levels = 1
    mod.render_levels = 2

    obj.location = location
    obj.rotation_euler = rotation
    if parent is not None:
        obj.parent = parent

    if add_piping and mat_piping is not None:
        corner_r = min(sx, sy) * 0.22
        _add_cushion_piping_loop(name + "_PipeTop", sx, sy, sz * 0.37, corner_r, mat_piping, col, obj)
        _add_cushion_piping_loop(name + "_PipeBot", sx, sy, -sz * 0.37, corner_r, mat_piping, col, obj)
    return obj


def _make_fallback_throw_mesh(name, mat, col, parent):
    """Snug multi-fold fallback blanket hugging the Cloud chair's right rounded armrest."""
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()
    nu, nv = 28, 22
    verts, uvs = [], []
    for iv in range(nv + 1):
        fv = iv / nv
        row, uv_row = [], []
        for iu in range(nu + 1):
            fu = iu / nu
            y = -0.30 + fu * 0.50
            if fv < 0.32:
                t = fv / 0.32
                x = 0.22 + t * 0.14
                z = 0.495 + math.sin(t * math.pi * 0.5) * 0.155
            elif fv < 0.62:
                t = (fv - 0.32) / 0.30
                x = 0.36 + t * 0.19
                z = 0.650 - math.sin(t * math.pi * 0.5) * 0.025
            else:
                t = (fv - 0.62) / 0.38
                x = 0.55 + math.sin(t * math.pi) * 0.025
                z = 0.625 - t * 0.37
            fold = math.sin(fu * math.pi * 5.0 + fv * 1.4) * 0.012
            row.append(bm.verts.new((x + fold * 0.5, y, z + fold)))
            uv_row.append((fu * 0.85, fv * 1.1))
        verts.append(row)
        uvs.append(uv_row)
    for iv in range(nv):
        for iu in range(nu):
            f = bm.faces.new((verts[iv][iu], verts[iv][iu + 1], verts[iv + 1][iu + 1], verts[iv + 1][iu]))
            for lp, uv in zip(f.loops, [uvs[iv][iu], uvs[iv][iu + 1], uvs[iv + 1][iu + 1], uvs[iv + 1][iu]]):
                lp[uv_layer].uv = uv
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    for p in obj.data.polygons:
        p.use_smooth = True
    sol = obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.011
    sub = obj.modifiers.new("Subsurf", "SUBSURF")
    sub.levels = 1
    sub.render_levels = 1
    obj.data.materials.append(mat)
    obj.parent = parent
    link_obj(obj, col)
    return obj


def _make_draped_throw_blanket(name, collider_objs, mat, col, parent):
    """Drape a real Cloth-simulated cozy knit blanket over the Cloud chair's right armrest."""
    scene = bpy.context.scene
    prev_frame = scene.frame_current
    added_col_mods = []
    blanket = None
    try:
        bpy.context.view_layer.update()
        mesh = bpy.data.meshes.new(name + "_Mesh")
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.verify()
        nx, ny = 24, 18
        verts, uvs = [], []
        for iy in range(ny + 1):
            fy = iy / ny
            y = -0.30 + fy * 0.48
            row, uv_row = [], []
            for ix in range(nx + 1):
                fx = ix / nx
                # Arch gently above right armrest & seat edge so gravity drapes naturally over both sides
                x = 0.14 + fx * 0.64
                arch = math.sin(max(0.0, min(1.0, (fx - 0.10) / 0.72)) * math.pi)
                z = 0.56 + arch * 0.145 + math.sin(fy * math.pi * 4.0) * 0.008
                row.append(bm.verts.new((x, y, z)))
                uv_row.append((fy * 0.85, fx * 1.15))
            verts.append(row)
            uvs.append(uv_row)
        for iy in range(ny):
            for ix in range(nx):
                f = bm.faces.new((verts[iy][ix], verts[iy][ix + 1], verts[iy + 1][ix + 1], verts[iy + 1][ix]))
                for lp, uv in zip(f.loops, [uvs[iy][ix], uvs[iy][ix + 1], uvs[iy + 1][ix + 1], uvs[iy + 1][ix]]):
                    lp[uv_layer].uv = uv
        bm.to_mesh(mesh)
        bm.free()

        blanket = bpy.data.objects.new(name, mesh)
        blanket.parent = parent
        blanket.data.materials.append(mat)
        link_obj(blanket, col)

        for cobj in collider_objs:
            if cobj is None:
                continue
            cm = cobj.modifiers.new("TempThrowCol", "COLLISION")
            if hasattr(cobj, "collision") and cobj.collision is not None:
                cobj.collision.thickness_outer = 0.010
                cobj.collision.cloth_friction = 14.0
            added_col_mods.append((cobj, cm))

        mod = blanket.modifiers.new("ThrowCloth", "CLOTH")
        cs = mod.settings
        cs.quality = 6
        cs.mass = 0.42
        cs.tension_stiffness = 8.0
        cs.compression_stiffness = 6.0
        cs.shear_stiffness = 5.0
        cs.bending_stiffness = 0.25
        mod.collision_settings.use_collision = True
        mod.collision_settings.distance_min = 0.008
        mod.collision_settings.collision_quality = 4
        if hasattr(mod.collision_settings, "use_self_collision"):
            mod.collision_settings.use_self_collision = True
            mod.collision_settings.self_distance_min = 0.006
        mod.point_cache.frame_start = 1
        mod.point_cache.frame_end = 20

        for f in range(1, 21):
            scene.frame_set(f)
        bpy.context.view_layer.update()

        depsgraph = bpy.context.evaluated_depsgraph_get()
        eval_obj = blanket.evaluated_get(depsgraph)
        eval_mesh = eval_obj.to_mesh()
        local_coords = [v.co.copy() for v in eval_mesh.vertices]
        eval_obj.to_mesh_clear()
        blanket.modifiers.remove(mod)

        max_z = max((c.z for c in local_coords), default=0.0)
        if len(local_coords) == len(blanket.data.vertices) and max_z >= 0.42 and all(math.isfinite(c.x + c.y + c.z) for c in local_coords):
            for v, co in zip(blanket.data.vertices, local_coords):
                v.co = co
            blanket.data.update()
            for p in blanket.data.polygons:
                p.use_smooth = True
            sol = blanket.modifiers.new("Solidify", "SOLIDIFY")
            sol.thickness = 0.011
            sub = blanket.modifiers.new("Subsurf", "SUBSURF")
            sub.levels = 1
            sub.render_levels = 1
        else:
            print(f"[room_tour] WARN: Throw blanket slipped (max_z={max_z:.2f}), using snug fallback.", flush=True)
            bpy.data.objects.remove(blanket, do_unlink=True)
            blanket = _make_fallback_throw_mesh(name, mat, col, parent)
    except Exception as exc:
        print(f"[room_tour] WARN: Cloth throw drape failed ({exc}), using snug fallback.", flush=True)
        if blanket is not None and blanket.name in bpy.data.objects:
            bpy.data.objects.remove(blanket, do_unlink=True)
        blanket = _make_fallback_throw_mesh(name, mat, col, parent)
    finally:
        for cobj, cm in added_col_mods:
            try:
                cobj.modifiers.remove(cm)
            except Exception:
                pass
        scene.frame_set(prev_frame)
        bpy.context.view_layer.update()
    return blanket


def _add_low_walnut_feet(prefix, hx, hy, mat_wood, col, parent, rug_top=0.012):
    """4 sturdy low dark-walnut recessed legs + slim shadow plinth."""
    foot_h = 0.064
    foot_z = rug_top + foot_h * 0.5
    for idx, (fx, fy) in enumerate([(-hx, -hy), (hx, -hy), (-hx, hy), (hx, hy)]):
        _make_cylinder(f"{prefix}_Foot_{idx}", 0.032, foot_h, (fx, fy, foot_z), mat_wood, col, vertices=18, parent=parent, taper_top=1.18)
    make_box(f"{prefix}_Plinth", (hx * 2.04, hy * 2.04, 0.032), (0.0, 0.0, rug_top + foot_h + 0.012), mat_wood, col, bevel=0.006, parent=parent)


def build_armchair_and_lounge(mats, col, polyhaven_cache=None):
    make_box("Lounge_Rug", (2.60, 2.20, 0.012), (-1.22, 2.86, 0.006), mats["rug_cream"], col, bevel=0.005, rotation=(0.0, 0.0, math.radians(-8.0)))
    make_box("Lounge_Rug_Border", (2.64, 2.24, 0.006), (-1.22, 2.86, 0.003), mats["rug_trim"], col, bevel=0.003, rotation=(0.0, 0.0, math.radians(-8.0)))

    # Cozy oversized Oat-Bouclé Cloud Armchair (Kuschel-Loungesessel)
    chair_root = bpy.data.objects.new("Armchair_Root", None)
    chair_root.location = (-1.38, 2.96, 0.0)
    chair_root.rotation_euler = (0.0, 0.0, math.radians(44.0))
    link_obj(chair_root, col)

    rug_top = 0.012
    boucle = mats["boucle_oat"]
    piping = mats["boucle_oat_piping"]

    _add_low_walnut_feet("Chair", 0.44, 0.39, mats["walnut"], col, chair_root, rug_top=rug_top)

    # Upholstered lower base deck
    chair_base = _make_soft_cushion(
        "Chair_Base", (1.06, 0.96, 0.17), (0.0, 0.0, 0.175), boucle, col, bevel=0.055, puff=0.010, parent=chair_root
    )
    # Soft wrap-around outer back shell joining seamlessly into both pillow-top arms
    _make_soft_cushion(
        "Chair_BackShell", (1.04, 0.20, 0.60), (0.0, 0.39, 0.47), boucle, col, bevel=0.082, rotation=(math.radians(12.0), 0.0, 0.0), puff=0.014, parent=chair_root
    )
    # Generous slightly flared pillow-top armrests (zero flat slabs!)
    _make_cloud_cushion(
        "Chair_Arm_L", (0.21, 0.92, 0.44), (-0.435, 0.01, 0.405), boucle, piping, col,
        rotation=(0.0, math.radians(-4.0), 0.0), parent=chair_root,
        pressure=0.0, sink_depth=0.008, seam_pinch=0.055, add_piping=False, wrinkle_amp=0.006, cuts=7,
    )
    chair_arm_r = _make_cloud_cushion(
        "Chair_Arm_R", (0.21, 0.92, 0.44), (0.435, 0.01, 0.405), boucle, piping, col,
        rotation=(0.0, math.radians(4.0), 0.0), parent=chair_root,
        pressure=0.0, sink_depth=0.008, seam_pinch=0.055, add_piping=False, wrinkle_amp=0.006, cuts=7,
    )

    # HERO Extra-thick Cloud Seat Cushion (overhangs front slightly)
    chair_seat = _make_cloud_cushion(
        "Chair_SeatCushion", (0.68, 0.78, 0.22), (0.0, -0.05, 0.365), boucle, piping, col,
        parent=chair_root, pressure=0.0, sink_depth=0.028, seam_pinch=0.075, add_piping=False, wrinkle_amp=0.009, cuts=8,
    )
    # HERO Giant Plump Slouched Cloud Backrest Pillow (zero tuft spheres!)
    _make_cloud_cushion(
        "Chair_Backrest", (0.74, 0.26, 0.56), (0.0, 0.22, 0.69), boucle, piping, col,
        rotation=(math.radians(18.0), 0.0, 0.0), parent=chair_root,
        pressure=0.0, sink_depth=0.022, seam_pinch=0.080, add_piping=False, wrinkle_amp=0.010, cuts=8,
    )

    # Layered cozy accent pillows: Mustard + Deep Emerald Velvet
    pillow_bp = _model_path(polyhaven_cache, "throw_pillows_01")
    if pillow_bp:
        import_polyhaven_model(
            pillow_bp, "Chair_Pillow_Mustard", col,
            target_height=0.35,
            location=(-0.14, 0.06, 0.468),
            rotation_euler=(math.radians(22.0), math.radians(-10.0), math.radians(18.0)),
            parent=chair_root,
            material_tint=(0.84, 0.56, 0.14),
            material_tint_fac=0.92,
        )
        import_polyhaven_model(
            pillow_bp, "Chair_Pillow_Emerald", col,
            target_height=0.27,
            location=(0.13, 0.00, 0.468),
            rotation_euler=(math.radians(25.0), math.radians(10.0), math.radians(-18.0)),
            parent=chair_root,
            material_tint=(0.026, 0.15, 0.10),
            material_tint_fac=0.94,
        )
    else:
        _make_cloud_cushion(
            "Chair_Pillow_Mustard", (0.36, 0.14, 0.34), (-0.14, 0.07, 0.61), mats["mustard_pillow"], None, col,
            rotation=(math.radians(22.0), math.radians(-10.0), math.radians(18.0)), parent=chair_root,
            pressure=2.2, sink_depth=0.0, add_piping=False,
        )
        _make_cloud_cushion(
            "Chair_Pillow_Emerald", (0.28, 0.12, 0.27), (0.13, 0.02, 0.58), mats["emerald_velvet"], None, col,
            rotation=(math.radians(25.0), math.radians(10.0), math.radians(-18.0)), parent=chair_root,
            pressure=2.2, sink_depth=0.0, add_piping=False,
        )

    # Real Cloth-draped cozy deep forest-emerald knit throw blanket
    _make_draped_throw_blanket(
        "Chair_KnitThrow", [chair_arm_r, chair_seat, chair_base], mats["knit_throw_emerald"], col, chair_root
    )

    # Matching oversized Cloud Ottoman
    ott_root = bpy.data.objects.new("Ottoman_Root", None)
    ott_root.location = (-0.70, 2.26, 0.0)
    ott_root.rotation_euler = (0.0, 0.0, math.radians(44.0))
    link_obj(ott_root, col)
    _add_low_walnut_feet("Ottoman", 0.29, 0.22, mats["walnut"], col, ott_root, rug_top=rug_top)
    _make_soft_cushion("Ottoman_Base", (0.72, 0.58, 0.15), (0.0, 0.0, 0.165), boucle, col, bevel=0.048, puff=0.008, parent=ott_root)
    _make_cloud_cushion(
        "Ottoman_Top", (0.74, 0.60, 0.20), (0.0, 0.0, 0.33), boucle, piping, col,
        parent=ott_root, pressure=0.0, sink_depth=0.018, seam_pinch=0.072, add_piping=False, wrinkle_amp=0.008, cuts=7,
    )

    st_root = bpy.data.objects.new("SideTable_Root", None)
    st_root.location = (-0.54, 3.16, 0.0)
    link_obj(st_root, col)
    _make_cylinder("SideTable_Top", 0.23, 0.028, (0.0, 0.0, 0.486), mats["oak"], col, vertices=36, parent=st_root)
    for i in range(3):
        ang = math.radians(i * 120.0 + 20.0)
        _add_tapered_leg(f"SideTable_Leg_{i}", (math.cos(ang) * 0.13, math.sin(ang) * 0.13, 0.472), (math.cos(ang) * 0.19, math.sin(ang) * 0.19, rug_top), 0.019, 0.013, mats["oak"], mats["brass"], col, parent=st_root)
    # Cozy stacked art books & cork coaster on side table
    make_box("SideTable_Book_0", (0.16, 0.21, 0.022), (0.075, 0.065, 0.511), mats["dossier_blue"], col, bevel=0.003, rotation=(0.0, 0.0, math.radians(-16.0)), parent=st_root)
    make_box("SideTable_Book_1", (0.14, 0.19, 0.018), (0.072, 0.062, 0.531), mats["dossier_ochre"], col, bevel=0.003, rotation=(0.0, 0.0, math.radians(-8.0)), parent=st_root)
    _make_cylinder("SideTable_Coaster", 0.056, 0.007, (-0.065, -0.055, 0.5035), mats["cork_board"], col, vertices=24, parent=st_root)
    _make_cylinder("SideTable_Saucer", 0.068, 0.012, (-0.065, -0.055, 0.513), mats["ceramic_cream"], col, vertices=28, parent=st_root, taper_top=1.12)
    build_coffee_mug("Coffee_Mug_SideTable", (-0.605, 3.105, 0.519), mats, col, include_steam=False, scale=0.92)

    lamp_root = bpy.data.objects.new("ArcLamp_Root", None)
    lamp_root.location = (-1.94, 3.68, 0.0)
    lamp_root.rotation_euler = (0.0, 0.0, math.radians(-58.0))
    link_obj(lamp_root, col)
    _make_cylinder("ArcLamp_Base", 0.19, 0.036, (0.0, 0.0, 0.018), mats["steel_black"], col, vertices=36, parent=lamp_root)
    ac = bpy.data.curves.new("ArcLamp_Arm", type="CURVE")
    ac.dimensions = "3D"
    ac.bevel_depth = 0.013
    ac.bevel_resolution = 6
    sp = ac.splines.new("BEZIER")
    pts = [(0.0, 0.0, 0.036), (0.0, 0.0, 1.38), (0.0, 0.34, 2.08), (0.0, 0.94, 1.88)]
    sp.bezier_points.add(len(pts) - 1)
    for i, pt in enumerate(pts):
        sp.bezier_points[i].co = pt
        sp.bezier_points[i].handle_left_type = "AUTO"
        sp.bezier_points[i].handle_right_type = "AUTO"
    arm_obj = bpy.data.objects.new("ArcLamp_Arm", ac)
    arm_obj.data.materials.append(mats["steel_black"])
    arm_obj.parent = lamp_root
    link_obj(arm_obj, col)
    mesh = bpy.data.meshes.new("ArcLamp_Shade_Mesh")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=28, v_segments=14, radius=0.19)
    for v in list(bm.verts):
        if v.co.z < -0.02:
            bm.verts.remove(v)
    bm.to_mesh(mesh)
    bm.free()
    shade = bpy.data.objects.new("ArcLamp_Shade", mesh)
    shade.location = (0.0, 0.94, 1.72)
    for p in shade.data.polygons:
        p.use_smooth = True
    sol = shade.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.008
    shade.data.materials.append(mats["steel_black"])
    shade.parent = lamp_root
    link_obj(shade, col)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.055, location=(0.0, 0.94, 1.71))
    bulb = bpy.context.active_object
    bulb.name = "ArcLamp_Bulb"
    bulb.data.materials.append(mats["lamp_glow"])
    bulb.parent = lamp_root
    link_obj(bulb, col)


def build_ceiling_pendant(mats, col):
    """Designer 3-tier Scandinavian brass & opal-glass ceiling pendant over living room center."""
    pr = bpy.data.objects.new("CeilingPendant_Root", None)
    pr.location = (0.14, 2.55, 2.85)
    link_obj(pr, col)
    _make_cylinder("Pendant_Canopy", 0.085, 0.04, (0.0, 0.0, -0.02), mats["brass"], col, vertices=28, parent=pr)
    _make_cylinder("Pendant_Cord", 0.006, 0.56, (0.0, 0.0, -0.30), mats["steel_black"], col, vertices=12, parent=pr)
    # Layered wide saucer shades
    _make_cylinder("Pendant_ShadeTop", 0.30, 0.06, (0.0, 0.0, -0.52), mats["brass"], col, vertices=42, parent=pr, taper_top=0.35)
    _make_cylinder("Pendant_ShadeMid", 0.22, 0.048, (0.0, 0.0, -0.58), mats["cream"] if "cream" in mats else mats["ceramic_cream"], col, vertices=42, parent=pr, taper_top=0.52)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=22, ring_count=14, radius=0.085, location=(0.0, 0.0, -0.62))
    globe = bpy.context.active_object
    globe.name = "Pendant_OpalGlobe"
    globe.scale = (1.0, 1.0, 0.78)
    for p in globe.data.polygons:
        p.use_smooth = True
    globe.data.materials.append(mats["opal_glass"])
    globe.parent = pr
    link_obj(globe, col)


def build_coffee_vinyl_bar(mats, col, polyhaven_cache=None):
    """Extended oak/walnut slatted sideboard: espresso machine + hero mug + turntable + colorful vinyl covers + 2 floating shelves."""
    root = bpy.data.objects.new("CoffeeVinylBar_Root", None)
    root.location = (2.48, 1.36, 0.0)
    link_obj(root, col)

    for i, (lx, ly) in enumerate([(-0.22, -0.78), (0.22, -0.78), (-0.22, 0.78), (0.22, 0.78)]):
        make_box(f"CoffeeBar_Leg_{i}", (0.036, 0.036, 0.18), (lx, ly, 0.09), mats["steel_black"], col, bevel=0.004, parent=root)
    make_box("CoffeeBar_Body", (0.52, 1.72, 0.64), (0.0, 0.0, 0.50), mats["oak"], col, bevel=0.008, parent=root)
    for i in range(22):
        sy = -0.78 + i * (1.56 / 21.0)
        make_box(f"CoffeeBar_Slat_{i}", (0.018, 0.042, 0.58), (-0.262, sy, 0.50), mats["walnut"], col, bevel=0.003, parent=root)
    make_box("CoffeeBar_Top", (0.56, 1.78, 0.032), (0.0, 0.0, 0.836), mats["oak"], col, bevel=0.006, parent=root)
    make_box("CoffeeBar_Handle_1", (0.025, 0.14, 0.012), (-0.285, -0.18, 0.68), mats["steel_black"], col, bevel=0.003, parent=root)
    make_box("CoffeeBar_Handle_2", (0.025, 0.14, 0.012), (-0.285, 0.18, 0.68), mats["steel_black"], col, bevel=0.003, parent=root)

    top_z = 0.852
    # Espresso machine (front-left along sideboard) — keep front face clear of extra boxes
    make_box("Espresso_Base", (0.34, 0.30, 0.045), (0.02, -0.22, top_z + 0.0225), mats["steel_black"], col, bevel=0.008, parent=root)
    make_box("Espresso_Body", (0.28, 0.29, 0.32), (0.05, -0.22, top_z + 0.20), mats["steel_brushed"], col, bevel=0.018, parent=root)
    make_box("Espresso_Head", (0.14, 0.26, 0.12), (-0.09, -0.22, top_z + 0.30), mats["steel_brushed"], col, bevel=0.014, parent=root)
    _make_cylinder("Espresso_Group", 0.044, 0.042, (-0.11, -0.22, top_z + 0.225), mats["chrome_dark"], col, vertices=22, parent=root)
    _make_cylinder("Espresso_Handle", 0.013, 0.14, (-0.20, -0.22, top_z + 0.215), mats["oak"], col, vertices=16, rotation=(0.0, math.radians(82.0), 0.0), parent=root)
    make_box("Espresso_Tray", (0.11, 0.24, 0.012), (-0.10, -0.22, top_z + 0.048), mats["steel_brushed"], col, bevel=0.002, parent=root)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.011, location=(-0.162, -0.30, top_z + 0.31))
    ind = bpy.context.active_object
    ind.name = "Espresso_Indicator"
    ind.data.materials.append(mats["indicator_amber"])
    ind.parent = root
    link_obj(ind, col)
    _make_cylinder("Espresso_TopCup", 0.030, 0.056, (0.06, -0.27, top_z + 0.388), mats["ceramic_cream"], col, vertices=22, parent=root, taper_top=1.12)

    # Coffee bean canisters
    _make_cylinder("Coffee_Canister_1", 0.056, 0.16, (0.04, -0.50, top_z + 0.08), mats["ceramic_sage"], col, vertices=26, parent=root)
    _make_cylinder("Coffee_Canister_1_Lid", 0.058, 0.022, (0.04, -0.50, top_z + 0.171), mats["oak"], col, vertices=26, parent=root)
    _make_cylinder("Coffee_Canister_2", 0.048, 0.12, (0.06, -0.66, top_z + 0.06), mats["ceramic_cream"], col, vertices=24, parent=root)
    _make_cylinder("Coffee_Canister_2_Lid", 0.050, 0.018, (0.06, -0.66, top_z + 0.129), mats["oak"], col, vertices=24, parent=root)

    # Hero steaming coffee mug ready at front edge (for Clip 1 pickup!)
    build_coffee_mug("Coffee_Mug_Hero", (2.26, 0.72, top_z), mats, col, include_steam=False, scale=1.10)

    # Turntable / Vinyl Player (rear half of sideboard)
    make_box("Turntable_Plinth", (0.36, 0.44, 0.068), (0.02, 0.34, top_z + 0.034), mats["walnut"], col, bevel=0.008, parent=root)
    _make_cylinder("Turntable_Platter", 0.156, 0.018, (0.01, 0.28, top_z + 0.077), mats["steel_brushed"], col, vertices=42, parent=root)
    _make_cylinder("Turntable_Vinyl", 0.148, 0.005, (0.01, 0.28, top_z + 0.088), mats["vinyl_black"], col, vertices=42, parent=root)
    _make_cylinder("Turntable_Label", 0.048, 0.006, (0.01, 0.28, top_z + 0.089), mats["vinyl_label"], col, vertices=28, parent=root)
    _make_cylinder("Turntable_Spindle", 0.006, 0.018, (0.01, 0.28, top_z + 0.095), mats["steel_brushed"], col, vertices=12, parent=root)
    _make_cylinder("Turntable_ArmBase", 0.028, 0.030, (0.09, 0.49, top_z + 0.082), mats["steel_brushed"], col, vertices=20, parent=root)
    make_box("Turntable_Tonearm", (0.010, 0.20, 0.010), (0.055, 0.41, top_z + 0.098), mats["steel_brushed"], col, bevel=0.002, rotation=(0.0, 0.0, math.radians(-18.0)), parent=root)
    # Tilted clear acrylic dust cover
    make_box("Turntable_DustCover", (0.355, 0.435, 0.072), (0.13, 0.34, top_z + 0.25), mats["clear_acrylic"], col, bevel=0.005, rotation=(0.0, math.radians(-58.0), 0.0), parent=root)

    # Vinyl sleeve stand angled toward the living room so colorful retro album art pops clearly!
    vs_root = bpy.data.objects.new("VinylStand_Root", None)
    vs_root.location = (0.02, 0.72, top_z)
    vs_root.rotation_euler = (0.0, 0.0, math.radians(-18.0))
    vs_root.parent = root
    link_obj(vs_root, col)
    make_box("VinylStand_Base", (0.26, 0.34, 0.020), (0.0, 0.0, 0.010), mats["steel_black"], col, bevel=0.004, parent=vs_root)
    for i in range(5):
        cov_mat = mats[f"vinyl_cover_{i % 3}"]
        sx = -0.08 + i * 0.038
        make_box(f"Vinyl_Sleeve_{i}", (0.010, 0.31, 0.31), (sx, 0.0, 0.165), mats["paper_matte"], col, bevel=0.002, rotation=(0.0, math.radians(-10.0), 0.0), parent=vs_root)
        # Explicit UV decal quad on visible -X front face of every sleeve (fixes black box UVs!)
        _make_uv_quad(
            f"Vinyl_SleeveArt_{i}", 0.302, 0.302, cov_mat, col,
            location=(sx - 0.0062, 0.0, 0.165),
            rotation=(0.0, math.radians(-10.0), math.radians(-90.0)),
            parent=vs_root,
        )

    # Two floating oak wall shelves above right wall (Z = 1.48 & 1.90) with cups, glasses, vase & books
    for idx, sz in enumerate((1.48, 1.90)):
        make_box(f"BarShelf_{idx}", (0.24, 1.56, 0.032), (2.72, 1.36, sz), mats["oak"], col, bevel=0.005)
        for by in (0.76, 1.96):
            make_box(f"BarShelf_{idx}_Bracket_{by:.2f}", (0.19, 0.018, 0.056), (2.75, by, sz - 0.044), mats["steel_black"], col, bevel=0.002)

    s0 = 1.496
    for i, cy in enumerate((0.80, 0.96, 1.12)):
        _make_cylinder(f"ShelfCup_{i}", 0.036, 0.072, (2.70, cy, s0 + 0.036), mats["ceramic_cream" if i % 2 == 0 else "ceramic_sage"], col, vertices=22)
    for i, gy in enumerate((1.34, 1.48, 1.62)):
        _make_cylinder(f"ShelfGlass_{i}", 0.032, 0.115, (2.70, gy, s0 + 0.0575), mats["clear_acrylic"], col, vertices=22)
    make_box("ShelfBook_0", (0.18, 0.24, 0.032), (2.71, 1.92, s0 + 0.016), mats["dossier_blue"], col, bevel=0.003)
    make_box("ShelfBook_1", (0.16, 0.22, 0.028), (2.71, 1.91, s0 + 0.046), mats["dossier_red"], col, bevel=0.003)
    make_box("ShelfBook_2", (0.15, 0.20, 0.026), (2.71, 1.90, s0 + 0.073), mats["dossier_ochre"], col, bevel=0.003)

    s1 = 1.916
    row_specs = [
        (0.71, 0.034, 0.225, 0.168, "dossier_red", 0.0),
        (0.75, 0.030, 0.198, 0.155, "dossier_blue", 0.0),
        (0.788, 0.038, 0.235, 0.178, "emerald_velvet", 0.0),
        (0.826, 0.028, 0.185, 0.152, "dossier_ochre", 0.0),
        (0.862, 0.036, 0.215, 0.170, "cognac_leather", 0.0),
        (0.900, 0.032, 0.205, 0.162, "walnut", 0.0),
        (0.938, 0.036, 0.228, 0.175, "dossier_blue", 0.0),
        (1.005, 0.030, 0.202, 0.158, "dossier_red", -16.0),
    ]
    for i, (by, bw, bh, bd, mat_k, tilt_deg) in enumerate(row_specs):
        make_box(
            f"UpShelfBook_{i}",
            (bd, bw, bh),
            (2.71, by, s1 + bh * 0.5),
            mats[mat_k],
            col,
            bevel=0.003,
            rotation=(math.radians(tilt_deg), 0.0, 0.0),
        )
    vase2_bp = _model_path(polyhaven_cache, "ceramic_vase_02")
    if vase2_bp:
        import_polyhaven_model(vase2_bp, "UpShelf_Vase02", col, target_height=0.22, location=(2.71, 1.32, s1), rotation_euler=(0.0, 0.0, math.radians(24.0)), filter_substr="ceramic_vase_02")
    else:
        _make_cylinder("UpShelf_Jar", 0.050, 0.14, (2.72, 1.24, s1 + 0.07), mats["ceramic_cream"], col, vertices=24)


def build_desk_corner(mats, col):
    """Cozy right-rear home-office nook: oak desk, cognac swivel chair, retro typewriter, AKTE folders, green banker lamp & cork pinboard."""
    root = bpy.data.objects.new("DeskCorner_Root", None)
    root.location = (2.50, 3.88, 0.0)
    link_obj(root, col)

    # Oak desk top (0.62 x 1.28 x 0.034, top Z = 0.750)
    top_z = 0.750
    make_box("Desk_Top", (0.62, 1.28, 0.034), (0.0, 0.0, top_z - 0.017), mats["oak"], col, bevel=0.006, parent=root)
    make_box("Desk_Drawer", (0.48, 0.36, 0.16), (0.0, 0.42, top_z - 0.114), mats["oak"], col, bevel=0.005, parent=root)
    make_box("Desk_DrawerHandle", (0.018, 0.12, 0.014), (-0.252, 0.42, top_z - 0.114), mats["brass"], col, bevel=0.003, parent=root)
    for i, (lx, ly) in enumerate([(-0.26, -0.58), (0.26, -0.58), (-0.26, 0.58), (0.26, 0.58)]):
        make_box(f"Desk_Leg_{i}", (0.036, 0.036, top_z - 0.034), (lx, ly, (top_z - 0.034) * 0.5), mats["steel_black"], col, bevel=0.004, parent=root)

    # Cognac-leather & oak swivel chair pulled slightly back & angled naturally
    chr_r = bpy.data.objects.new("DeskChair_Root", None)
    chr_r.location = (1.76, 3.82, 0.0)
    chr_r.rotation_euler = (0.0, 0.0, math.radians(-116.0))
    link_obj(chr_r, col)
    _make_cylinder("DeskChair_Post", 0.022, 0.36, (0.0, 0.0, 0.24), mats["steel_black"], col, vertices=18, parent=chr_r)
    for i in range(5):
        ang = math.radians(i * 72.0)
        make_box(f"DeskChair_Arm_{i}", (0.026, 0.24, 0.024), (math.sin(ang) * 0.12, math.cos(ang) * 0.12, 0.068), mats["steel_black"], col, bevel=0.004, rotation=(0.0, 0.0, -ang), parent=chr_r)
        _make_cylinder(f"DeskChair_Wheel_{i}", 0.022, 0.026, (math.sin(ang) * 0.23, math.cos(ang) * 0.23, 0.022), mats["steel_black"], col, vertices=16, rotation=(0.0, math.pi * 0.5, -ang), parent=chr_r)
    _make_soft_cushion("DeskChair_Seat", (0.48, 0.46, 0.09), (0.0, 0.0, 0.46), mats["cognac_leather"], col, bevel=0.038, puff=0.016, parent=chr_r)
    _make_soft_cushion("DeskChair_Back", (0.46, 0.09, 0.42), (0.0, 0.22, 0.72), mats["cognac_leather"], col, bevel=0.038, rotation=(math.radians(10.0), 0.0, 0.0), puff=0.014, parent=chr_r)

    # Retro typewriter sitting on desk facing -X (toward swivel chair)
    tw = bpy.data.objects.new("Desk_Typewriter", None)
    tw.location = (-0.04, -0.02, top_z)
    tw.rotation_euler = (0.0, 0.0, math.radians(-90.0))
    tw.parent = root
    link_obj(tw, col)
    make_box("TW_Base", (0.30, 0.28, 0.075), (0.0, 0.0, 0.0375), mats["typewriter_body"], col, bevel=0.014, parent=tw)
    make_box("TW_Upper", (0.28, 0.16, 0.095), (0.0, 0.055, 0.095), mats["typewriter_body"], col, bevel=0.012, parent=tw)
    _make_cylinder("TW_Roller", 0.026, 0.34, (0.0, 0.078, 0.148), mats["sandal_black"], col, vertices=22, rotation=(0.0, math.pi * 0.5, 0.0), parent=tw)
    make_box("TW_PaperSheet", (0.20, 0.005, 0.22), (0.0, 0.088, 0.238), mats["paper_white"], col, bevel=0.0, rotation=(math.radians(12.0), 0.0, 0.0), parent=tw)
    # Rows of tiny round keys
    for r_i, ky in enumerate((-0.095, -0.068, -0.040)):
        for c_i in range(7):
            kx = -0.105 + c_i * 0.035
            _make_cylinder(f"TW_Key_{r_i}_{c_i}", 0.011, 0.012, (kx, ky, 0.082 + r_i * 0.010), mats["paper_matte"], col, vertices=12, parent=tw)

    # Stacked "AKTE" dossier folders
    for idx, (mz, yaw, mk) in enumerate([(0.016, 4.0, "dossier_ochre"), (0.048, -6.0, "dossier_blue"), (0.080, 2.0, "dossier_red")]):
        make_box(f"Desk_Dossier_{idx}", (0.24, 0.31, 0.030), (0.02, 0.42, top_z + mz), mats[mk], col, bevel=0.003, rotation=(0.0, 0.0, math.radians(yaw)), parent=root)

    # Pencil cup
    _make_cylinder("Desk_PencilCup", 0.038, 0.098, (0.16, -0.34, top_z + 0.049), mats["ceramic_sage"], col, vertices=22, parent=root)
    for i, ang in enumerate((0.2, 1.4, 2.6)):
        _make_cylinder(f"Desk_Pencil_{i}", 0.0045, 0.16, (0.16 + math.cos(ang) * 0.014, -0.34 + math.sin(ang) * 0.014, top_z + 0.10), mats["mustard_pillow" if i == 0 else "oak"], col, vertices=8, rotation=(math.radians(10 * (i - 1)), math.radians(8), ang), parent=root)

    # Glowing brass & emerald-glass banker lamp
    _make_cylinder("Banker_Base", 0.072, 0.024, (0.04, -0.44, top_z + 0.012), mats["brass"], col, vertices=26, parent=root)
    _make_cylinder("Banker_Stem", 0.010, 0.28, (0.04, -0.44, top_z + 0.16), mats["brass"], col, vertices=16, parent=root)
    make_box("Banker_Shade", (0.11, 0.21, 0.076), (0.02, -0.44, top_z + 0.31), mats["banker_green"], col, bevel=0.022, rotation=(0.0, math.radians(-18.0), 0.0), parent=root)

    # Cork pinboard on right wall above desk with "Wartemarke 4712" + postcards
    make_box("Cork_Frame", (0.028, 0.88, 0.58), (2.835, 3.92, 1.44), mats["oak"], col, bevel=0.004)
    make_box("Cork_Panel", (0.016, 0.82, 0.52), (2.826, 3.92, 1.44), mats["cork_board"], col, bevel=0.0)
    # Wartemarke 4712 facing -X
    _make_uv_quad("Pin_Wartemarke", 0.19, 0.135, mats["wartemarke"], col, location=(2.815, 3.74, 1.50), rotation=(0.0, 0.0, math.radians(-90.0)))
    # Two pinned mini postcards
    make_box("Pin_Card_A", (0.004, 0.16, 0.12), (2.815, 4.02, 1.52), mats["vinyl_cover_1"], col, bevel=0.0, rotation=(math.radians(6.0), 0.0, 0.0))
    make_box("Pin_Card_B", (0.004, 0.15, 0.11), (2.815, 3.96, 1.32), mats["paper_matte"], col, bevel=0.0, rotation=(math.radians(-4.0), 0.0, 0.0))

    # Small oak wall shelf above pinboard for Staffel-II Easter eggs
    make_box("DeskShelf_Top", (0.20, 0.72, 0.028), (2.74, 3.92, 1.94), mats["oak"], col, bevel=0.004)


def build_bookshelf_and_portrait(mats, col, polyhaven_cache=None):
    """Empty modern 3-tier oak & matte-black bookshelf + curated Staffel-I gallery wall + brass candleholders!"""
    root = bpy.data.objects.new("Bookshelf_Root", None)
    root.location = (0.0, 4.97, 0.0)
    link_obj(root, col)

    w, d, h = 1.62, 0.36, 2.18
    for ix, sx in enumerate((-w * 0.5, w * 0.5)):
        for iy, sy in enumerate((-d * 0.5, d * 0.5)):
            make_box(f"Shelf_Post_{ix}_{iy}", (0.032, 0.032, h), (sx, sy, h * 0.5), mats["steel_black"], col, bevel=0.004, parent=root)
    make_box("Shelf_BackSolid", (w - 0.02, 0.018, h - 0.18), (0.0, d * 0.5 - 0.012, h * 0.5 + 0.07), mats["walnut"], col, bevel=0.002, parent=root)
    for i in range(18):
        sx = -(w * 0.5 - 0.07) + i * ((w - 0.14) / 17.0)
        make_box(f"Shelf_BackSlat_{i}", (0.038, 0.018, h - 0.20), (sx, d * 0.5 - 0.026, h * 0.5 + 0.07), mats["walnut"], col, bevel=0.003, parent=root)

    for idx, pz in enumerate([0.24, 0.86, 1.48, 2.10]):
        make_box(f"Shelf_Plank_{idx}", (w - 0.02, d - 0.02, 0.044), (0.0, 0.0, pz), mats["oak"], col, bevel=0.006, parent=root)
        if idx >= 1:
            make_box(f"Shelf_LEDStrip_{idx}", (w - 0.14, 0.016, 0.008), (0.0, -d * 0.5 + 0.055, pz - 0.025), mats["led_warm"], col, bevel=0.002, parent=root)
            _add_area_light(f"Light_ShelfTier_{idx}", (0.0, 4.91, pz - 0.045), (math.radians(-6.0), 0.0, 0.0), 14.0, (1.0, 0.76, 0.42), w - 0.24, 0.10, col, spread_deg=115.0)

    for sx in (-w * 0.5, w * 0.5):
        for pz in (0.24, 2.10):
            make_box(f"Shelf_Cross_{sx:.2f}_{pz:.2f}", (0.022, d - 0.02, 0.022), (sx, 0.0, pz), mats["steel_black"], col, bevel=0.002, parent=root)

    # Curated 4-frame gallery wall right of bookshelf (Taube 47 + real Staffel-I worlds!)
    _make_framed_art("Portrait_Taube47", 0.36, 0.36, (1.36, 5.175, 1.72), mats["taube_portrait"], mats, col)
    _make_framed_art("Gallery_Bahnhof", 0.50, 0.28, (2.10, 5.175, 1.72), mats["gallery_0"], mats, col)
    _make_framed_art("Gallery_Strand", 0.50, 0.28, (1.36, 5.175, 1.18), mats["gallery_1"], mats, col)
    _make_framed_art("Gallery_Mittelalter", 0.50, 0.28, (2.10, 5.175, 1.18), mats["gallery_2"], mats, col)

    # Left-of-bookshelf gallery frame (Piraten-Steueroase) + small oak wall ledge with Poly Haven brass candleholders
    _make_framed_art("Gallery_Piraten", 0.56, 0.32, (-1.40, 5.175, 1.66), mats["gallery_3"], mats, col)
    make_box("BackLeft_Ledge", (0.68, 0.16, 0.028), (-1.40, 5.11, 1.16), mats["oak"], col, bevel=0.004)
    cnd_bp = _model_path(polyhaven_cache, "brass_candleholders")
    if cnd_bp:
        import_polyhaven_model(cnd_bp, "BackLeft_Candleholders", col, target_height=0.22, location=(-1.28, 5.10, 1.174), rotation_euler=(0.0, 0.0, math.radians(-12.0)))
    else:
        _make_cylinder("BackLeft_Candle", 0.040, 0.11, (-1.24, 5.09, 1.23), mats["ceramic_cream"], col, vertices=22)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.012, location=(-1.24, 5.09, 1.30))
        flame = bpy.context.active_object
        flame.name = "BackLeft_CandleFlame"
        flame.scale = (0.7, 0.7, 1.4)
        flame.data.materials.append(mats["indicator_amber"])
        link_obj(flame, col)


def build_hallway_furniture(mats, col, polyhaven_cache=None):
    """Fully furnished hallway (Y in [-2.40, 0.00]): coat rack + shoe bench + kilim runner + pendant + console + wicker basket + mirror."""
    make_box("Hall_Runner", (0.86, 1.66, 0.010), (0.0, -1.08, 0.005), mats["runner_rug"], col, bevel=0.004)
    for idx, ry in enumerate((-1.80, -0.36)):
        make_box(f"Hall_Runner_Band_{idx}", (0.858, 0.11, 0.0115), (0.0, ry, 0.0058), mats["runner_band"], col, bevel=0.002)

    # Warm hallway ceiling pendant lamp
    _make_cylinder("HallPendant_Canopy", 0.065, 0.03, (0.0, -1.16, 2.835), mats["brass"], col, vertices=22)
    _make_cylinder("HallPendant_Cord", 0.005, 0.34, (0.0, -1.16, 2.66), mats["steel_black"], col, vertices=10)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=22, ring_count=14, radius=0.11, location=(0.0, -1.16, 2.40))
    hp_g = bpy.context.active_object
    hp_g.name = "HallPendant_Globe"
    for p in hp_g.data.polygons:
        p.use_smooth = True
    hp_g.data.materials.append(mats["opal_glass"])
    link_obj(hp_g, col)

    # Left wall open coat rack (Y in [-1.42, -0.64], cleanly clear of inward-swinging door!)
    make_box("Hall_CoatShelf", (0.28, 0.86, 0.028), (-1.34, -1.04, 1.88), mats["oak"], col, bevel=0.004)
    for by in (-1.38, -0.70):
        make_box(f"Hall_CoatBracket_{by:.2f}", (0.26, 0.020, 0.16), (-1.35, by, 1.79), mats["steel_black"], col, bevel=0.003)
    _make_cylinder("Hall_CoatRod", 0.012, 0.80, (-1.26, -1.04, 1.72), mats["steel_black"], col, vertices=18, rotation=(math.pi * 0.5, 0.0, 0.0))

    # Left wall oak shoe bench (Z = 0..0.42, neatly below hanging bathrobe!)
    b_root = bpy.data.objects.new("HallBench_Root", None)
    b_root.location = (-1.26, -1.04, 0.0)
    link_obj(b_root, col)
    make_box("HallBench_Top", (0.40, 0.88, 0.036), (0.0, 0.0, 0.402), mats["oak"], col, bevel=0.006, parent=b_root)
    for i, (lx, ly) in enumerate([(-0.17, -0.40), (0.17, -0.40), (-0.17, 0.40), (0.17, 0.40)]):
        make_box(f"HallBench_Leg_{i}", (0.030, 0.030, 0.384), (lx, ly, 0.192), mats["steel_black"], col, bevel=0.003, parent=b_root)
    # Slatted lower shoe rack at Z = 0.14
    for sx in (-0.11, 0.0, 0.11):
        make_box(f"HallBench_Slat_{sx:.2f}", (0.048, 0.82, 0.016), (sx, 0.0, 0.14), mats["oak"], col, bevel=0.002, parent=b_root)

    # Right wall slender console table (X = 1.26, Y = -0.98, top Z = 0.800)
    c_root = bpy.data.objects.new("HallConsole_Root", None)
    c_root.location = (1.26, -0.98, 0.0)
    link_obj(c_root, col)
    make_box("HallConsole_Top", (0.38, 1.24, 0.032), (0.0, 0.0, 0.784), mats["oak"], col, bevel=0.005, parent=c_root)
    make_box("HallConsole_Shelf", (0.34, 1.16, 0.024), (0.0, 0.0, 0.22), mats["oak"], col, bevel=0.004, parent=c_root)
    for i, (lx, ly) in enumerate([(-0.16, -0.57), (0.16, -0.57), (-0.16, 0.57), (0.16, 0.57)]):
        make_box(f"HallConsole_Leg_{i}", (0.024, 0.024, 0.768), (lx, ly, 0.384), mats["steel_black"], col, bevel=0.003, parent=c_root)

    # Woven wicker basket & stacked books on bottom console shelf (Z = 0.232)
    bask2_bp = _model_path(polyhaven_cache, "wicker_basket_02")
    if bask2_bp:
        import_polyhaven_model(bask2_bp, "HallConsole_WickerBasket", col, target_height=0.28, location=(1.26, -0.74, 0.232), rotation_euler=(0.0, 0.0, math.radians(14.0)))
    # Horizontal stack of 3 hardcover coffee-table books beside wicker basket (Z = 0.232)
    for i, (bz, yaw_deg, mk) in enumerate([(0.246, -4.0, "dossier_blue"), (0.274, 5.0, "dossier_ochre"), (0.302, -2.0, "dossier_red")]):
        make_box(f"HallConsole_Book_{i}", (0.22, 0.28, 0.028), (1.26, -1.26, bz), mats[mk], col, bevel=0.003, rotation=(0.0, 0.0, math.radians(yaw_deg)))

    # Large round brass mirror above right hallway console (facing -X)
    mr = bpy.data.objects.new("HallMirror_Root", None)
    mr.location = (1.462, -0.98, 1.56)
    mr.rotation_euler = (0.0, math.pi * 0.5, 0.0)
    link_obj(mr, col)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.34, minor_radius=0.016, location=(0.0, 0.0, 0.0))
    mrim = bpy.context.active_object
    mrim.name = "HallMirror_BrassRim"
    mrim.data.materials.append(mats["brass"])
    mrim.parent = mr
    link_obj(mrim, col)
    _make_cylinder("HallMirror_Glass", 0.33, 0.012, (0.0, 0.0, 0.0), mats["mirror_glass"], col, vertices=48, parent=mr)
