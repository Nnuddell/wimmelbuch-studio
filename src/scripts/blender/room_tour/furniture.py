"""Modern furniture (v3): Box-UV cushions/cylinders, Poly Haven CC0 decor/pillow/books/vases/baskets, fixed vinyl sleeve UVs & cozy clutter."""

import math
import os
import bpy
import bmesh
from mathutils import Vector
from .architecture import link_obj, make_box, _make_uv_quad, _add_area_light, assign_box_uvs
from .polyhaven import import_polyhaven_model, resolve_model_path as _model_path
from mathutils.bvhtree import BVHTree


def _collect_subtree_meshes(root_obj):
    out = []
    stack = [root_obj]
    while stack:
        node = stack.pop()
        if node.type == "MESH":
            out.append(node)
        stack.extend(list(node.children))
    return out


def _build_bvh(obj, deps):
    eo = obj.evaluated_get(deps)
    me = eo.to_mesh()
    if len(me.polygons) == 0:
        eo.to_mesh_clear()
        return None
    mw = obj.matrix_world
    verts = [mw @ v.co for v in me.vertices]
    polys = [tuple(p.vertices) for p in me.polygons]
    eo.to_mesh_clear()
    return BVHTree.FromPolygons(verts, polys)


def _separate_obj_from_colliders(target_root, collider_objs, push_local_vec=(0.0, -0.015, 0.012), max_iters=32):
    """Push target_root along chair-local vector until BVHTree reports zero overlaps with colliders."""
    push_dir = Vector(push_local_vec)
    target_meshes = _collect_subtree_meshes(target_root)
    if not target_meshes:
        return
    for _ in range(max_iters):
        bpy.context.view_layer.update()
        deps = bpy.context.evaluated_depsgraph_get()
        t_bvhs = [b for b in (_build_bvh(m, deps) for m in target_meshes) if b is not None]
        c_bvhs = [b for b in (_build_bvh(c, deps) for c in collider_objs if c is not None) if b is not None]
        hit = False
        for tb in t_bvhs:
            for cb in c_bvhs:
                if len(tb.overlap(cb)) >= 2:
                    hit = True
                    break
            if hit:
                break
        if not hit:
            return
        target_root.location.x += push_dir.x
        target_root.location.y += push_dir.y
        target_root.location.z += push_dir.z
    bpy.context.view_layer.update()


def _make_uv_disc(name, radius, mat, col, location, rotation=(0.0, 0.0, 0.0), parent=None, segs=36):
    """Planar circular disc in local X-Z facing -Y (matching _make_uv_quad) with [0..1] planar UVs."""
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()
    verts = []
    for i in range(segs):
        a = (i / segs) * math.tau
        x = math.cos(a) * radius
        z = math.sin(a) * radius
        verts.append(bm.verts.new((x, 0.0, z)))
    f = bm.faces.new(verts)
    for lp in f.loops:
        co = lp.vert.co
        lp[uv_layer].uv = (0.5 + co.x / (2.0 * radius), 0.5 + co.z / (2.0 * radius))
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


def _build_pillar_candle(name, radius, height, location, wax_mat, mats, col, parent=None, dish_radius=None, light_energy=4.0):
    """Organic melted-top wax pillar candle with optional brass dish, wick, sculpted teardrop flame & Cycles point light."""
    root = bpy.data.objects.new(name + "_Root", None)
    root.location = location
    link_obj(root, col)
    if parent is not None:
        root.parent = parent

    z_base = 0.0
    if dish_radius is not None:
        _make_cylinder(f"{name}_Dish", dish_radius, 0.008, (0.0, 0.0, 0.004), mats["brass"], col, vertices=28, parent=root)
        z_base = 0.008

    # Melted concave wax top cylinder (24 segs, gentle organic height wave)
    bm = bmesh.new()
    segs, nz = 24, 5
    rings = []
    for iz in range(nz + 1):
        fz = iz / nz
        ring = []
        for i in range(segs):
            ang = 2.0 * math.pi * i / segs
            wave = (0.0028 * math.sin(ang * 3.0 + 0.7) + 0.0014 * math.cos(ang * 5.0 - 0.4)) if iz == nz else 0.0
            z = z_base + fz * height + wave
            r = radius * (1.0 - 0.015 * math.sin(fz * math.pi))
            ring.append(bm.verts.new((math.cos(ang) * r, math.sin(ang) * r, z)))
        rings.append(ring)
    c_bot = bm.verts.new((0.0, 0.0, z_base))
    for i in range(segs):
        bm.faces.new((c_bot, rings[0][(i + 1) % segs], rings[0][i]))
    for iz in range(nz):
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((rings[iz][i], rings[iz][ni], rings[iz + 1][ni], rings[iz + 1][i]))
    # Concave melted pool rim around wick
    inner_r = radius * 0.72
    inner_ring = [bm.verts.new((math.cos(2.0 * math.pi * i / segs) * inner_r, math.sin(2.0 * math.pi * i / segs) * inner_r, z_base + height - 0.0045)) for i in range(segs)]
    c_top = bm.verts.new((0.0, 0.0, z_base + height - 0.006))
    for i in range(segs):
        ni = (i + 1) % segs
        bm.faces.new((rings[-1][i], rings[-1][ni], inner_ring[ni], inner_ring[i]))
        bm.faces.new((inner_ring[i], inner_ring[ni], c_top))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    assign_box_uvs(bm, uv_scale=1.0)
    me = bpy.data.meshes.new(f"{name}_Wax_Mesh")
    bm.to_mesh(me)
    bm.free()
    wax = bpy.data.objects.new(f"{name}_Wax", me)
    for p in wax.data.polygons:
        p.use_smooth = True
    wax.data.materials.append(wax_mat)
    wax.parent = root
    link_obj(wax, col)

    # Dark charred wick
    _make_cylinder(f"{name}_Wick", 0.0016, 0.012, (0.0, 0.0, z_base + height - 0.004), mats["steel_black"], col, vertices=8, parent=root)

    # Teardrop flame with LOCAL ORIGIN AT FLAME BASE (so Three.js scale.y flickers upward naturally!)
    fbm = bmesh.new()
    f_segs, f_h = 12, 0.026
    profile = [(0.000, 0.0015), (0.005, 0.0068), (0.012, 0.0056), (0.019, 0.0030), (f_h, 0.0004)]
    f_rings = []
    for pz, pr in profile:
        f_rings.append([fbm.verts.new((math.cos(2.0 * math.pi * i / f_segs) * pr, math.sin(2.0 * math.pi * i / f_segs) * pr, pz)) for i in range(f_segs)])
    bot_v = fbm.verts.new((0.0, 0.0, 0.0))
    top_v = fbm.verts.new((0.0, 0.0, f_h + 0.001))
    for i in range(f_segs):
        ni = (i + 1) % f_segs
        fbm.faces.new((bot_v, f_rings[0][ni], f_rings[0][i]))
        fbm.faces.new((f_rings[-1][i], f_rings[-1][ni], top_v))
    for rz in range(len(f_rings) - 1):
        for i in range(f_segs):
            ni = (i + 1) % f_segs
            fbm.faces.new((f_rings[rz][i], f_rings[rz][ni], f_rings[rz + 1][ni], f_rings[rz + 1][i]))
    bmesh.ops.recalc_face_normals(fbm, faces=fbm.faces)
    fme = bpy.data.meshes.new(f"{name}_CandleFlame_Mesh")
    fbm.to_mesh(fme)
    fbm.free()
    flame = bpy.data.objects.new(f"{name}_CandleFlame", fme)
    flame.location = (0.0, 0.0, z_base + height + 0.005)
    for p in flame.data.polygons:
        p.use_smooth = True
    flame.data.materials.append(mats["candle_flame"])
    flame.parent = root
    link_obj(flame, col)

    if light_energy and light_energy > 0.0:
        ld = bpy.data.lights.new(name=f"Light_{name}_Data", type="POINT")
        ld.energy = float(light_energy)
        ld.color = (1.0, 0.60, 0.20)
        ld.shadow_soft_size = 0.025
        lo = bpy.data.objects.new(f"Light_{name}", ld)
        lo.location = (0.0, 0.0, z_base + height + 0.056)
        lo.parent = root
        link_obj(lo, col)
    return root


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
            y = -0.34 + fy * 0.44
            row, uv_row = [], []
            for ix in range(nx + 1):
                fx = ix / nx
                # Arch gently above right armrest & seat edge (clear of Chair_Backrest!)
                x = 0.18 + fx * 0.56
                arch = math.sin(max(0.0, min(1.0, (fx - 0.08) / 0.72)) * math.pi)
                z = 0.62 + arch * 0.145 + math.sin(fy * math.pi * 4.0) * 0.008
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
    chair_backrest = _make_cloud_cushion(
        "Chair_Backrest", (0.74, 0.26, 0.56), (0.0, 0.22, 0.69), boucle, piping, col,
        rotation=(math.radians(18.0), 0.0, 0.0), parent=chair_root,
        pressure=0.0, sink_depth=0.022, seam_pinch=0.080, add_piping=False, wrinkle_amp=0.010, cuts=8,
    )
    chair_arm_l = bpy.data.objects.get("Chair_Arm_L")

    # Real Cloth-draped cozy deep forest-emerald knit throw blanket (with ALL chair colliders incl. Backrest!)
    chair_throw = _make_draped_throw_blanket(
        "Chair_KnitThrow", [chair_arm_r, chair_seat, chair_backrest, chair_base], mats["knit_throw_emerald"], col, chair_root
    )
    _separate_obj_from_colliders(chair_throw, [chair_backrest], push_local_vec=(0.010, -0.016, 0.0), max_iters=18)

    # Layered cozy accent pillows: Mustard + Deep Emerald Velvet, strictly BVH-separated horizontally & seated flush on cushion
    seat_top_z = 0.454
    def _snap_pillow_to_seat(p_root, target_z=seat_top_z):
        bpy.context.view_layer.update()
        deps = bpy.context.evaluated_depsgraph_get()
        inv_chair = chair_root.matrix_world.inverted()
        min_z = None
        for m in _collect_subtree_meshes(p_root):
            eo = m.evaluated_get(deps)
            me = eo.to_mesh()
            xform = inv_chair @ m.matrix_world
            for v in me.vertices:
                lz = (xform @ v.co).z
                if min_z is None or lz < min_z:
                    min_z = lz
            eo.to_mesh_clear()
        if min_z is not None:
            p_root.location.z += (target_z - min_z)
            bpy.context.view_layer.update()

    pillow_bp = _model_path(polyhaven_cache, "throw_pillows_01")
    if pillow_bp:
        p_mustard = import_polyhaven_model(
            pillow_bp, "Chair_Pillow_Mustard", col,
            target_height=0.23,
            location=(-0.13, -0.02, 0.456),
            rotation_euler=(math.radians(14.0), math.radians(-8.0), math.radians(18.0)),
            parent=chair_root,
            material_tint=(0.84, 0.56, 0.14),
            material_tint_fac=0.92,
            filter_substr="pillow01",
        )
        _separate_obj_from_colliders(p_mustard, [chair_backrest, chair_arm_l, chair_arm_r, chair_throw], push_local_vec=(0.005, -0.012, 0.0), max_iters=24)
        _snap_pillow_to_seat(p_mustard)
        p_emerald = import_polyhaven_model(
            pillow_bp, "Chair_Pillow_Emerald", col,
            target_height=0.165,
            location=(0.11, -0.14, 0.456),
            rotation_euler=(math.radians(16.0), math.radians(8.0), math.radians(-16.0)),
            parent=chair_root,
            material_tint=(0.026, 0.15, 0.10),
            material_tint_fac=0.94,
            filter_substr="pillow02",
        )
        mustard_meshes = _collect_subtree_meshes(p_mustard)
        _separate_obj_from_colliders(p_emerald, [chair_backrest, chair_arm_l, chair_arm_r, chair_throw] + mustard_meshes, push_local_vec=(-0.002, -0.010, 0.0), max_iters=20)
        _snap_pillow_to_seat(p_emerald)
    else:
        _make_cloud_cushion(
            "Chair_Pillow_Mustard", (0.34, 0.14, 0.32), (-0.14, -0.04, 0.62), mats["mustard_pillow"], None, col,
            rotation=(math.radians(18.0), math.radians(-8.0), math.radians(16.0)), parent=chair_root,
            pressure=2.2, sink_depth=0.0, add_piping=False,
        )
        _make_cloud_cushion(
            "Chair_Pillow_Emerald", (0.26, 0.12, 0.25), (0.11, -0.12, 0.59), mats["emerald_velvet"], None, col,
            rotation=(math.radians(20.0), math.radians(8.0), math.radians(-16.0)), parent=chair_root,
            pressure=2.2, sink_depth=0.0, add_piping=False,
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
    st_root.location = (-0.42, 3.26, 0.0)
    link_obj(st_root, col)
    _make_cylinder("SideTable_Top", 0.24, 0.028, (0.0, 0.0, 0.486), mats["oak"], col, vertices=36, parent=st_root)
    for i in range(3):
        ang = math.radians(i * 120.0 + 20.0)
        _add_tapered_leg(f"SideTable_Leg_{i}", (math.cos(ang) * 0.135, math.sin(ang) * 0.135, 0.472), (math.cos(ang) * 0.195, math.sin(ang) * 0.195, rug_top), 0.019, 0.013, mats["oak"], mats["brass"], col, parent=st_root)
    # Cozy stacked art books, CC0 round reading spectacles, porcelain cup/saucer & warm glass votive tealight
    st_top_z = 0.500
    # Move coaster/saucer/mug slightly further from books (zero saucer<->book contact!)
    make_box("SideTable_Book_0", (0.16, 0.20, 0.022), (0.098, 0.078, st_top_z + 0.011), mats["dossier_blue"], col, bevel=0.003, rotation=(0.0, 0.0, math.radians(-16.0)), parent=st_root)
    make_box("SideTable_Book_1", (0.14, 0.18, 0.018), (0.095, 0.074, st_top_z + 0.031), mats["dossier_ochre"], col, bevel=0.003, rotation=(0.0, 0.0, math.radians(-8.0)), parent=st_root)
    spec_bp = _model_path(polyhaven_cache, "round_spectacles")
    if spec_bp:
        import_polyhaven_model(spec_bp, "SideTable_Spectacles", col, target_height=0.042, location=(-0.42 + 0.096, 3.26 + 0.072, st_top_z + 0.040), rotation_euler=(0.0, 0.0, math.radians(28.0)))
    _make_cylinder("SideTable_Coaster", 0.056, 0.007, (-0.092, -0.078, st_top_z + 0.0035), mats["cork_board"], col, vertices=24, parent=st_root)
    _make_cylinder("SideTable_Saucer", 0.066, 0.012, (-0.092, -0.078, st_top_z + 0.013), mats["ceramic_cream"], col, vertices=28, parent=st_root, taper_top=1.12)
    build_coffee_mug("Coffee_Mug_SideTable", (-0.42 - 0.092, 3.26 - 0.078, st_top_z + 0.019), mats, col, include_steam=False, scale=0.92)
    # Cozy brass tray with two melted-top wax pillar candles (replaces single cylinder)
    _make_cylinder("SideTable_CandleTray", 0.064, 0.008, (0.092, -0.114, st_top_z + 0.004), mats["brass"], col, vertices=28, parent=st_root)
    _build_pillar_candle("SideTable_CandleA", 0.025, 0.092, (0.074, -0.098, st_top_z + 0.008), mats["candle_wax"], mats, col, parent=st_root, dish_radius=None, light_energy=4.0)
    _build_pillar_candle("SideTable_CandleB", 0.022, 0.054, (0.114, -0.128, st_top_z + 0.008), mats["candle_wax_honey"], mats, col, parent=st_root, dish_radius=None, light_energy=0.0)

    # Windowsill candle duo on oval brass tray (cleanly centered between Win2 and Win3!)
    win_tray = _make_cylinder("Win_CandleTray", 0.105, 0.008, (-2.76, 2.58, 0.573 + 0.004), mats["brass"], col, vertices=32)
    win_tray.scale = (0.72, 1.35, 1.0)
    _build_pillar_candle("Win_Candle_Tall", 0.032, 0.135, (-2.76, 2.52, 0.581), mats["candle_wax"], mats, col, dish_radius=None, light_energy=5.0)
    _build_pillar_candle("Win_Candle_Short", 0.034, 0.088, (-2.76, 2.64, 0.581), mats["candle_wax_honey"], mats, col, dish_radius=None, light_energy=3.0)

    # Floor arc lamp seated strictly ON TOP of Lounge_Rug (z = 0.012!)
    lamp_root = bpy.data.objects.new("ArcLamp_Root", None)
    lamp_root.location = (-1.94, 3.68, rug_top)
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
    """Extended oak/walnut slatted sideboard: Italian E61 espresso machine, kettle, turntable, vinyl stand & richly styled shelves."""
    root = bpy.data.objects.new("CoffeeVinylBar_Root", None)
    root.location = (2.48, 1.36, 0.0)
    link_obj(root, col)

    for i, (lx, ly) in enumerate([(-0.22, -0.84), (0.22, -0.84), (-0.22, 0.84), (0.22, 0.84)]):
        make_box(f"CoffeeBar_Leg_{i}", (0.036, 0.036, 0.18), (lx, ly, 0.09), mats["steel_black"], col, bevel=0.004, parent=root)
    make_box("CoffeeBar_Body", (0.52, 1.84, 0.64), (0.0, 0.0, 0.50), mats["oak"], col, bevel=0.008, parent=root)
    for i in range(24):
        sy = -0.84 + i * (1.68 / 23.0)
        make_box(f"CoffeeBar_Slat_{i}", (0.018, 0.042, 0.58), (-0.262, sy, 0.50), mats["walnut"], col, bevel=0.003, parent=root)
    make_box("CoffeeBar_Top", (0.56, 1.92, 0.032), (0.0, 0.0, 0.836), mats["oak"], col, bevel=0.006, parent=root)
    make_box("CoffeeBar_Handle_1", (0.025, 0.14, 0.012), (-0.285, -0.18, 0.68), mats["steel_black"], col, bevel=0.003, parent=root)
    make_box("CoffeeBar_Handle_2", (0.025, 0.14, 0.012), (-0.285, 0.18, 0.68), mats["steel_black"], col, bevel=0.003, parent=root)

    top_z = 0.852
    # Authentic Italian E61 chrome & walnut espresso machine (front-left along sideboard)
    em_y = -0.24
    make_box("Espresso_Base", (0.35, 0.30, 0.044), (0.02, em_y, top_z + 0.022), mats["steel_black"], col, bevel=0.007, parent=root)
    make_box("Espresso_DripTray", (0.14, 0.28, 0.018), (-0.11, em_y, top_z + 0.038), mats["steel_brushed"], col, bevel=0.003, parent=root)
    # Slotted drip grate bars
    for gi in range(7):
        gy = em_y - 0.105 + gi * 0.035
        make_box(f"Espresso_GrateBar_{gi}", (0.12, 0.008, 0.004), (-0.11, gy, top_z + 0.049), mats["chrome_dark"], col, bevel=0.001, parent=root)
    make_box("Espresso_Body", (0.26, 0.29, 0.32), (0.06, em_y, top_z + 0.20), mats["steel_brushed"], col, bevel=0.020, parent=root)
    make_box("Espresso_FacePlate", (0.022, 0.27, 0.26), (-0.072, em_y, top_z + 0.22), mats["steel_brushed"], col, bevel=0.006, parent=root)
    # Top cup-warming guardrail (4 corner posts + 3 brass/steel rails)
    rail_z = top_z + 0.392
    for px in (-0.055, 0.17):
        for py in (em_y - 0.125, em_y + 0.125):
            _make_cylinder(f"Espresso_RailPost_{px:.2f}_{py:.2f}", 0.005, 0.036, (px, py, top_z + 0.376), mats["brass"], col, vertices=10, parent=root)
    make_box("Espresso_Rail_L", (0.23, 0.008, 0.008), (0.058, em_y - 0.125, rail_z), mats["brass"], col, bevel=0.002, parent=root)
    make_box("Espresso_Rail_R", (0.23, 0.008, 0.008), (0.058, em_y + 0.125, rail_z), mats["brass"], col, bevel=0.002, parent=root)
    make_box("Espresso_Rail_B", (0.008, 0.258, 0.008), (0.17, em_y, rail_z), mats["brass"], col, bevel=0.002, parent=root)
    # Sculpted E61 cylindrical chrome grouphead + brew lever + twin-spout walnut portafilter
    _make_cylinder("Espresso_GroupBell", 0.044, 0.066, (-0.118, em_y, top_z + 0.242), mats["steel_brushed"], col, vertices=26, parent=root)
    _make_cylinder("Espresso_GroupNeck", 0.032, 0.068, (-0.095, em_y, top_z + 0.258), mats["chrome_dark"], col, vertices=20, rotation=(0.0, math.pi * 0.5, 0.0), parent=root)
    _make_cylinder("Espresso_BrewLever", 0.006, 0.072, (-0.118, em_y + 0.056, top_z + 0.258), mats["steel_brushed"], col, vertices=10, rotation=(math.radians(52.0), 0.0, 0.0), parent=root)
    _make_cylinder("Espresso_Basket", 0.038, 0.028, (-0.118, em_y, top_z + 0.200), mats["chrome_dark"], col, vertices=22, parent=root)
    _make_cylinder("Espresso_Spout", 0.014, 0.022, (-0.118, em_y, top_z + 0.178), mats["steel_brushed"], col, vertices=14, parent=root)
    _make_cylinder("Espresso_Handle", 0.013, 0.135, (-0.195, em_y, top_z + 0.194), mats["walnut"], col, vertices=18, rotation=(0.0, math.radians(82.0), 0.0), parent=root, taper_top=1.18)
    _make_cylinder("Espresso_HandleCap", 0.016, 0.010, (-0.262, em_y, top_z + 0.184), mats["brass"], col, vertices=16, rotation=(0.0, math.radians(82.0), 0.0), parent=root)
    # Curved chrome steam wand + rotary brass steam knob
    sw_c = bpy.data.curves.new("Espresso_SteamWand", type="CURVE")
    sw_c.dimensions = "3D"
    sw_c.bevel_depth = 0.0055
    sw_c.bevel_resolution = 4
    sw_sp = sw_c.splines.new("BEZIER")
    for idx, pt in enumerate([(-0.082, em_y - 0.095, top_z + 0.232), (-0.135, em_y - 0.118, top_z + 0.178), (-0.145, em_y - 0.125, top_z + 0.112)]):
        if idx > 0:
            sw_sp.bezier_points.add(1)
        sw_sp.bezier_points[idx].co = pt
        sw_sp.bezier_points[idx].handle_left_type = "AUTO"
        sw_sp.bezier_points[idx].handle_right_type = "AUTO"
    sw_obj = bpy.data.objects.new("Espresso_SteamWand", sw_c)
    sw_obj.data.materials.append(mats["steel_brushed"])
    sw_obj.parent = root
    link_obj(sw_obj, col)
    _make_cylinder("Espresso_SteamKnob", 0.022, 0.026, (-0.092, em_y - 0.098, top_z + 0.278), mats["steel_black"], col, vertices=18, rotation=(0.0, math.pi * 0.5, 0.0), parent=root)
    # Two circular recessed pressure gauges (brass bezel + circular gauge_face dial!)
    for gi, gy in enumerate((em_y - 0.072, em_y + 0.072)):
        _make_cylinder(f"Espresso_GaugeRim_{gi}", 0.028, 0.012, (-0.084, gy, top_z + 0.305), mats["brass"], col, vertices=24, rotation=(0.0, math.pi * 0.5, 0.0), parent=root)
        _make_uv_disc(f"Espresso_GaugeDial_{gi}", 0.025, mats["gauge_face"], col, location=(-0.0908, gy, top_z + 0.305), rotation=(0.0, 0.0, math.radians(-90.0)), parent=root, segs=32)
    # Toggle switches & warm amber pilot lamp
    for ti, ty in enumerate((em_y + 0.082, em_y + 0.112)):
        _make_cylinder(f"Espresso_Toggle_{ti}", 0.004, 0.020, (-0.090, ty, top_z + 0.205), mats["steel_brushed"], col, vertices=8, rotation=(0.0, math.radians(65.0), 0.0), parent=root)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.0085, location=(-0.086, em_y - 0.098, top_z + 0.312))
    ind = bpy.context.active_object
    ind.name = "Espresso_Indicator"
    ind.data.materials.append(mats["indicator_amber"])
    ind.parent = root
    link_obj(ind, col)
    # Porcelain espresso cup on grate + 2 inverted warming cups on top tray
    _make_cylinder("Espresso_CupBottom", 0.024, 0.048, (-0.118, em_y, top_z + 0.076), mats["ceramic_cream"], col, vertices=20, parent=root, taper_top=1.18)
    _make_cylinder("Espresso_TopCup_0", 0.028, 0.052, (0.06, em_y - 0.055, top_z + 0.386), mats["ceramic_cream"], col, vertices=22, parent=root, taper_top=0.86)
    _make_cylinder("Espresso_TopCup_1", 0.028, 0.052, (0.06, em_y + 0.042, top_z + 0.386), mats["ceramic_sage"], col, vertices=22, parent=root, taper_top=0.86)

    # CC0 Vintage electric kettle & ceramic coffee canister beside espresso machine
    kettle_bp = _model_path(polyhaven_cache, "vintage_electric_kettle")
    if kettle_bp:
        import_polyhaven_model(kettle_bp, "CoffeeBar_Kettle", col, target_height=0.22, location=(2.48 + 0.04, 1.36 - 0.58, top_z), rotation_euler=(0.0, 0.0, math.radians(-115.0)))
    _make_cylinder("Coffee_Canister_1", 0.054, 0.15, (0.08, -0.78, top_z + 0.075), mats["ceramic_sage"], col, vertices=26, parent=root)
    _make_cylinder("Coffee_Canister_1_Lid", 0.056, 0.020, (0.08, -0.78, top_z + 0.160), mats["oak"], col, vertices=26, parent=root)

    # Hero steaming coffee mug ready at front edge (steam wisps rendered in Three.js!)
    build_coffee_mug("Coffee_Mug_Hero", (2.25, 0.62, top_z), mats, col, include_steam=False, scale=1.08)

    # Turntable / Vinyl Player (shifted slightly toward -Y for crisp >=7cm gap before vinyl sleeves!)
    tt_y = 0.28
    make_box("Turntable_Plinth", (0.36, 0.44, 0.068), (0.00, tt_y, top_z + 0.034), mats["walnut"], col, bevel=0.008, parent=root)
    _make_cylinder("Turntable_Platter", 0.156, 0.018, (-0.01, tt_y - 0.04, top_z + 0.077), mats["steel_brushed"], col, vertices=42, parent=root)
    _make_cylinder("Turntable_Vinyl", 0.148, 0.005, (-0.01, tt_y - 0.04, top_z + 0.088), mats["vinyl_black"], col, vertices=42, parent=root)
    _make_cylinder("Turntable_Label", 0.048, 0.006, (-0.01, tt_y - 0.04, top_z + 0.089), mats["vinyl_label"], col, vertices=28, parent=root)
    _make_cylinder("Turntable_Spindle", 0.006, 0.018, (-0.01, tt_y - 0.04, top_z + 0.095), mats["steel_brushed"], col, vertices=12, parent=root)
    _make_cylinder("Turntable_ArmBase", 0.028, 0.030, (0.08, tt_y + 0.15, top_z + 0.082), mats["steel_brushed"], col, vertices=20, parent=root)
    _make_cylinder("Turntable_Counterweight", 0.016, 0.022, (0.095, tt_y + 0.175, top_z + 0.098), mats["chrome_dark"], col, vertices=16, rotation=(math.pi * 0.5, 0.0, math.radians(-18.0)), parent=root)
    make_box("Turntable_Tonearm", (0.010, 0.20, 0.010), (0.045, tt_y + 0.07, top_z + 0.098), mats["steel_brushed"], col, bevel=0.002, rotation=(0.0, 0.0, math.radians(-18.0)), parent=root)
    make_box("Turntable_Headshell", (0.020, 0.032, 0.012), (0.018, tt_y - 0.018, top_z + 0.096), mats["steel_black"], col, bevel=0.002, rotation=(0.0, 0.0, math.radians(-18.0)), parent=root)
    _make_cylinder("Turntable_SpeedDial", 0.014, 0.012, (-0.125, tt_y + 0.15, top_z + 0.074), mats["brass"], col, vertices=18, parent=root)
    # Metallic rear hinges & tilted clear acrylic dust cover (kept well inside X < 2.80!)
    for hy in (tt_y - 0.13, tt_y + 0.13):
        make_box(f"Turntable_Hinge_{hy:.2f}", (0.026, 0.036, 0.024), (0.172, hy, top_z + 0.072), mats["steel_brushed"], col, bevel=0.003, parent=root)
    make_box("Turntable_DustCover", (0.34, 0.43, 0.016), (0.11, tt_y, top_z + 0.235), mats["clear_acrylic"], col, bevel=0.004, rotation=(0.0, math.radians(-62.0), 0.0), parent=root)

    # Vinyl sleeve stand shifted to y = 0.78 (clean gap from turntable!)
    vs_root = bpy.data.objects.new("VinylStand_Root", None)
    vs_root.location = (0.00, 0.78, top_z)
    vs_root.rotation_euler = (0.0, 0.0, math.radians(-14.0))
    vs_root.parent = root
    link_obj(vs_root, col)
    make_box("VinylStand_Base", (0.24, 0.32, 0.020), (0.0, 0.0, 0.010), mats["steel_black"], col, bevel=0.004, parent=vs_root)
    for i in range(5):
        cov_mat = mats[f"vinyl_cover_{i % 3}"]
        sx = -0.076 + i * 0.038
        make_box(f"Vinyl_Sleeve_{i}", (0.010, 0.30, 0.30), (sx, 0.0, 0.165), mats["paper_matte"], col, bevel=0.002, rotation=(0.0, math.radians(-10.0), 0.0), parent=vs_root)
        _make_uv_quad(
            f"Vinyl_SleeveArt_{i}", 0.292, 0.292, cov_mat, col,
            location=(sx - 0.0062, 0.0, 0.165),
            rotation=(0.0, math.radians(-10.0), math.radians(-90.0)),
            parent=vs_root,
        )

    # Two floating oak wall shelves above right wall (Z = 1.48 & 1.90) with real porcelain tea set, clock, books & vases
    for idx, sz in enumerate((1.48, 1.90)):
        make_box(f"BarShelf_{idx}", (0.24, 1.56, 0.032), (2.72, 1.36, sz), mats["oak"], col, bevel=0.005)
        for by in (0.76, 1.96):
            make_box(f"BarShelf_{idx}_Bracket_{by:.2f}", (0.19, 0.018, 0.056), (2.75, by, sz - 0.044), mats["steel_black"], col, bevel=0.002)

    s0 = 1.496
    tea_bp = _model_path(polyhaven_cache, "tea_set_01")
    if tea_bp:
        import_polyhaven_model(tea_bp, "ShelfBar_Teapot", col, target_height=0.145, location=(2.69, 0.96, s0), rotation_euler=(0.0, 0.0, math.radians(-90.0)), filter_substr="teapot_01")
    else:
        _make_cylinder("ShelfCup_0", 0.036, 0.072, (2.70, 0.96, s0 + 0.036), mats["ceramic_cream"], col, vertices=22)
    # Ceramic mugs with handles replacing plain transparent cylinders + cozy pillar candle between teapot & mugs
    _build_pillar_candle("BarShelf_Candle", 0.030, 0.098, (2.69, 1.18, s0), mats["candle_wax"], mats, col, dish_radius=0.044, light_energy=4.0)
    for i, gy in enumerate((1.38, 1.54)):
        build_coffee_mug(f"ShelfCup_Mug_{i}", (2.69, gy, s0), mats, col, include_steam=False, scale=0.80)
    make_box("ShelfBook_0", (0.18, 0.24, 0.030), (2.71, 1.92, s0 + 0.015), mats["dossier_blue"], col, bevel=0.003)
    make_box("ShelfBook_1", (0.16, 0.22, 0.026), (2.71, 1.91, s0 + 0.043), mats["dossier_red"], col, bevel=0.003)
    make_box("ShelfBook_2", (0.15, 0.20, 0.024), (2.71, 1.90, s0 + 0.068), mats["dossier_ochre"], col, bevel=0.003)

    # Upper bar shelf: clean crisp hardcover row (y=0.86..1.10), clock (1.28), vase (1.52); leaves y=0.66 pothos & y=1.88 fern!
    s1 = 1.916
    row_specs = [
        (0.86, 0.034, 0.220, 0.165, "dossier_red", 0.0),
        (0.90, 0.030, 0.195, 0.152, "dossier_blue", 0.0),
        (0.938, 0.036, 0.232, 0.172, "emerald_velvet", 0.0),
        (0.976, 0.028, 0.182, 0.148, "dossier_ochre", 0.0),
        (1.012, 0.034, 0.212, 0.166, "cognac_leather", 0.0),
        (1.050, 0.030, 0.202, 0.158, "walnut", 0.0),
    ]
    for i, (by, bw, bh, bd, mat_k, tilt_deg) in enumerate(row_specs):
        make_box(f"UpShelfBook_{i}", (bd, bw, bh), (2.71, by, s1 + bh * 0.5), mats[mat_k], col, bevel=0.003, rotation=(math.radians(tilt_deg), 0.0, 0.0))
        make_box(f"UpShelfBook_Pages_{i}", (bd - 0.012, bw - 0.008, bh - 0.014), (2.705, by, s1 + bh * 0.5), mats["paper_white"], col, bevel=0.0)
    clock_bp = _model_path(polyhaven_cache, "mantel_clock_01")
    if clock_bp:
        import_polyhaven_model(clock_bp, "UpShelf_MantelClock", col, target_height=0.16, location=(2.70, 1.28, s1), rotation_euler=(0.0, 0.0, math.radians(-90.0)), exclude_substr="glass")
    vase4_bp = _model_path(polyhaven_cache, "ceramic_vase_04")
    if vase4_bp:
        import_polyhaven_model(vase4_bp, "UpShelf_Vase04", col, target_height=0.18, location=(2.70, 1.54, s1), rotation_euler=(0.0, 0.0, math.radians(18.0)))


def build_desk_corner(mats, col, polyhaven_cache=None):
    """Cozy right-rear home-office nook: oak desk, cognac swivel chair, upgraded typewriter, curved banker lamp & detailed pinboard."""
    root = bpy.data.objects.new("DeskCorner_Root", None)
    root.location = (2.50, 3.88, 0.0)
    link_obj(root, col)

    top_z = 0.750
    make_box("Desk_Top", (0.62, 1.28, 0.034), (0.0, 0.0, top_z - 0.017), mats["oak"], col, bevel=0.006, parent=root)
    make_box("Desk_Drawer", (0.48, 0.36, 0.16), (0.0, 0.42, top_z - 0.114), mats["oak"], col, bevel=0.005, parent=root)
    make_box("Desk_DrawerHandle", (0.018, 0.12, 0.014), (-0.252, 0.42, top_z - 0.114), mats["brass"], col, bevel=0.003, parent=root)
    for i, (lx, ly) in enumerate([(-0.26, -0.58), (0.26, -0.58), (-0.26, 0.58), (0.26, 0.58)]):
        make_box(f"Desk_Leg_{i}", (0.036, 0.036, top_z - 0.034), (lx, ly, (top_z - 0.034) * 0.5), mats["steel_black"], col, bevel=0.004, parent=root)

    # Sculpted mid-century bent-walnut & cognac-leather executive swivel chair facing desk (+X, local front = -Y)
    chr_r = bpy.data.objects.new("DeskChair_Root", None)
    chr_r.location = (1.88, 3.88, 0.0)
    chr_r.rotation_euler = (0.0, 0.0, math.radians(78.0))
    link_obj(chr_r, col)
    # 5-star caster base resting flush at z=0.000
    _make_cylinder("DeskChair_Hub", 0.036, 0.042, (0.0, 0.0, 0.068), mats["steel_black"], col, vertices=20, parent=chr_r)
    for i in range(5):
        ang = math.radians(i * 72.0 + 18.0)
        sx, sy = math.sin(ang), math.cos(ang)
        make_box(f"DeskChair_Leg_{i}", (0.026, 0.24, 0.020), (sx * 0.125, sy * 0.125, 0.062), mats["steel_black"], col, bevel=0.005, rotation=(math.radians(4.5), 0.0, -ang), parent=chr_r)
        _make_cylinder(f"DeskChair_CasterStem_{i}", 0.010, 0.028, (sx * 0.23, sy * 0.23, 0.044), mats["steel_brushed"], col, vertices=12, parent=chr_r)
        _make_cylinder(f"DeskChair_Wheel_{i}", 0.022, 0.030, (sx * 0.23, sy * 0.23, 0.022), mats["steel_black"], col, vertices=18, rotation=(0.0, math.pi * 0.5, -ang), parent=chr_r)
    # Pneumatic column, chrome piston, under-seat tilt box & height paddle lever
    _make_cylinder("DeskChair_Column", 0.026, 0.21, (0.0, 0.0, 0.175), mats["steel_black"], col, vertices=20, parent=chr_r)
    _make_cylinder("DeskChair_Piston", 0.016, 0.13, (0.0, 0.0, 0.345), mats["steel_brushed"], col, vertices=18, parent=chr_r)
    make_box("DeskChair_TiltBox", (0.18, 0.18, 0.044), (0.0, 0.02, 0.412), mats["steel_black"], col, bevel=0.005, parent=chr_r)
    make_box("DeskChair_Lever", (0.11, 0.016, 0.008), (0.13, -0.02, 0.405), mats["steel_black"], col, bevel=0.002, rotation=(0.0, math.radians(-8.0), 0.0), parent=chr_r)
    # Continuous molded bent-walnut outer seat cradle + sweeping rear spine + curved wrap-around backrest shell
    _make_soft_cushion("DeskChair_WalnutSeat", (0.50, 0.47, 0.032), (0.0, -0.005, 0.440), mats["walnut"], col, bevel=0.014, puff=0.004, parent=chr_r)
    # Sweeping bent-walnut L-spine connecting seat cradle cleanly into backrest shell (ZERO floating gap!)
    sp_m = bpy.data.meshes.new("DeskChair_WalnutSpine_Mesh")
    sp_bm = bmesh.new()
    sp_w, sp_th = 0.26, 0.022
    sp_pts = [
        (0.08, 0.440), (0.16, 0.444), (0.215, 0.468),
        (0.242, 0.515), (0.252, 0.585), (0.258, 0.655),
    ]
    sp_rows = []
    for k, (py, pz) in enumerate(sp_pts):
        t = k / (len(sp_pts) - 1)
        nx, ny, nz = (0.0, 0.0, 1.0) if k < 2 else (0.0, -0.96, 0.28)
        dy_n, dz_n = ny * sp_th * 0.5, nz * sp_th * 0.5
        hw = sp_w * (0.5 - 0.04 * (1.0 - t))
        sp_rows.append([
            sp_bm.verts.new((-hw, py - dy_n, pz - dz_n)),
            sp_bm.verts.new((hw, py - dy_n, pz - dz_n)),
            sp_bm.verts.new((hw, py + dy_n, pz + dz_n)),
            sp_bm.verts.new((-hw, py + dy_n, pz + dz_n)),
        ])
    for k in range(len(sp_rows) - 1):
        a, b = sp_rows[k], sp_rows[k + 1]
        for s in range(4):
            ns = (s + 1) % 4
            sp_bm.faces.new((a[s], a[ns], b[ns], b[s]))
    sp_bm.faces.new(tuple(reversed(sp_rows[0])))
    sp_bm.faces.new(tuple(sp_rows[-1]))
    bmesh.ops.recalc_face_normals(sp_bm, faces=sp_bm.faces)
    assign_box_uvs(sp_bm, uv_scale=1.0)
    sp_bm.to_mesh(sp_m)
    sp_bm.free()
    spine_obj = bpy.data.objects.new("DeskChair_WalnutSpine", sp_m)
    for p in spine_obj.data.polygons:
        p.use_smooth = True
    spine_obj.data.materials.append(mats["walnut"])
    spine_obj.parent = chr_r
    link_obj(spine_obj, col)

    def _make_curved_arc_shell(nm, z_bot, z_top, r_in, r_out, half_deg, recline_deg, mat, segs=16):
        bm = bmesh.new()
        rad_half = math.radians(half_deg)
        rec = math.radians(recline_deg)
        rows_b, rows_t = [], []
        for s in range(segs + 1):
            ang = -rad_half + (2.0 * rad_half * s / segs)
            ca, sa = math.sin(ang), math.cos(ang)
            # Local center behind seat so backrest wraps gently forward toward -Y
            cy_off = 0.04
            xb_in, yb_in = ca * r_in, cy_off + sa * r_in
            xb_out, yb_out = ca * r_out, cy_off + sa * r_out
            h = z_top - z_bot
            dy_rec = math.sin(rec) * h
            dz_rec = math.cos(rec) * h
            rows_b.append((bm.verts.new((xb_in, yb_in, z_bot)), bm.verts.new((xb_out, yb_out, z_bot))))
            rows_t.append((bm.verts.new((xb_in, yb_in + dy_rec, z_bot + dz_rec)), bm.verts.new((xb_out, yb_out + dy_rec, z_bot + dz_rec))))
        for s in range(segs):
            bi0, bo0 = rows_b[s]; bi1, bo1 = rows_b[s + 1]
            ti0, to0 = rows_t[s]; ti1, to1 = rows_t[s + 1]
            bm.faces.new((bi0, bi1, ti1, ti0))
            bm.faces.new((bo1, bo0, to0, to1))
            bm.faces.new((ti0, ti1, to1, to0))
            bm.faces.new((bo0, bo1, bi1, bi0))
        bm.faces.new((rows_b[0][1], rows_b[0][0], rows_t[0][0], rows_t[0][1]))
        bm.faces.new((rows_b[-1][0], rows_b[-1][1], rows_t[-1][1], rows_t[-1][0]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        assign_box_uvs(bm, uv_scale=1.0)
        me = bpy.data.meshes.new(nm + "_Mesh")
        bm.to_mesh(me)
        bm.free()
        obj = bpy.data.objects.new(nm, me)
        for p in obj.data.polygons:
            p.use_smooth = True
        obj.data.materials.append(mat)
        obj.parent = chr_r
        link_obj(obj, col)
        return obj

    _make_curved_arc_shell("DeskChair_WalnutBack", 0.54, 0.87, 0.215, 0.233, 62.0, 10.0, mats["walnut"], segs=16)
    # Plush cognac-leather waterfall seat cushion + curved inner backrest pad + 2 subtle stitched horizontal bolsters
    _make_soft_cushion("DeskChair_Seat", (0.47, 0.44, 0.075), (0.0, -0.01, 0.472), mats["cognac_leather"], col, bevel=0.032, puff=0.012, parent=chr_r)
    _make_curved_arc_shell("DeskChair_BackPad", 0.552, 0.856, 0.175, 0.216, 56.0, 10.0, mats["cognac_leather"], segs=16)
    for bi, bz in enumerate((0.648, 0.748)):
        dy_b = math.sin(math.radians(10.0)) * (bz - 0.552)
        _make_curved_arc_shell(f"DeskChair_Bolster_{bi}", bz - 0.032, bz + 0.032, 0.168, 0.180, 50.0, 10.0, mats["cognac_leather"], segs=14)
        _ = dy_b
    # Curved loop armrests (steel tubes + cognac leather top pads)
    for side_lbl, sx in (("L", -0.236), ("R", 0.236)):
        ac = bpy.data.curves.new(f"DeskChair_Arm_{side_lbl}", type="CURVE")
        ac.dimensions = "3D"
        ac.bevel_depth = 0.009
        ac.bevel_resolution = 4
        asp = ac.splines.new("BEZIER")
        apts = [
            (sx * 0.96, -0.03, 0.440),
            (sx, -0.08, 0.545),
            (sx, -0.04, 0.635),
            (sx, 0.10, 0.635),
            (sx * 0.92, 0.20, 0.635),
        ]
        asp.bezier_points.add(len(apts) - 1)
        for k, pt in enumerate(apts):
            asp.bezier_points[k].co = pt
            asp.bezier_points[k].handle_left_type = "AUTO"
            asp.bezier_points[k].handle_right_type = "AUTO"
        a_obj = bpy.data.objects.new(f"DeskChair_Arm_{side_lbl}", ac)
        a_obj.data.materials.append(mats["steel_black"])
        a_obj.parent = chr_r
        link_obj(a_obj, col)
        _make_soft_cushion(f"DeskChair_ArmPad_{side_lbl}", (0.044, 0.24, 0.022), (sx, 0.05, 0.648), mats["cognac_leather"], col, bevel=0.009, puff=0.003, parent=chr_r)

    # Upgraded retro typewriter with curved paper sheet wrapping roller, spools, carriage lever & spacebar
    tw = bpy.data.objects.new("Desk_Typewriter", None)
    tw.location = (-0.04, -0.02, top_z)
    tw.rotation_euler = (0.0, 0.0, math.radians(-90.0))
    tw.parent = root
    link_obj(tw, col)
    make_box("TW_Base", (0.30, 0.28, 0.072), (0.0, 0.0, 0.036), mats["typewriter_body"], col, bevel=0.016, parent=tw)
    make_box("TW_Upper", (0.28, 0.16, 0.092), (0.0, 0.055, 0.092), mats["typewriter_body"], col, bevel=0.014, parent=tw)
    _make_cylinder("TW_Roller", 0.026, 0.34, (0.0, 0.078, 0.148), mats["sandal_black"], col, vertices=22, rotation=(0.0, math.pi * 0.5, 0.0), parent=tw)
    # Dual ribbon spools + metallic carriage return lever
    for side in (-0.088, 0.088):
        _make_cylinder(f"TW_Spool_{side:.2f}", 0.028, 0.014, (side, 0.035, 0.142), mats["steel_black"], col, vertices=18, parent=tw)
    _make_cylinder("TW_CarriageKnob_L", 0.018, 0.024, (-0.18, 0.078, 0.148), mats["steel_black"], col, vertices=14, rotation=(0.0, math.pi * 0.5, 0.0), parent=tw)
    make_box("TW_ReturnLever", (0.068, 0.010, 0.008), (-0.135, 0.060, 0.180), mats["steel_brushed"], col, bevel=0.003, rotation=(0.0, math.radians(-18.0), math.radians(15.0)), parent=tw)
    # Smoothly curved paper sheet emerging from behind rubber platen roller
    pm = bpy.data.meshes.new("TW_PaperSheet_Mesh")
    pbm = bmesh.new()
    pu = pbm.loops.layers.uv.verify()
    p_rows = []
    for i in range(13):
        t = i / 12.0
        # Curl from roller back (y=0.056, z=0.14) smoothly up & gently back
        py = 0.056 + math.sin(t * math.pi * 0.55) * 0.048 + t * 0.016
        pz = 0.140 + t * 0.195 - (t ** 2) * 0.012
        p_rows.append((pbm.verts.new((-0.098, py, pz)), pbm.verts.new((0.098, py, pz)), t))
    for i in range(12):
        a0, a1, t0 = p_rows[i]
        b0, b1, t1 = p_rows[i + 1]
        f = pbm.faces.new((a0, a1, b1, b0))
        for lp, uv in zip(f.loops, [(0.0, t0), (1.0, t0), (1.0, t1), (0.0, t1)]):
            lp[pu].uv = uv
    pbm.to_mesh(pm)
    pbm.free()
    paper = bpy.data.objects.new("TW_PaperSheet", pm)
    for p in paper.data.polygons:
        p.use_smooth = True
    paper.modifiers.new("Solidify", "SOLIDIFY").thickness = 0.0025
    paper.data.materials.append(mats["paper_white"])
    paper.parent = tw
    link_obj(paper, col)
    # Stepped round keys + wide spacebar
    for r_i, ky in enumerate((-0.098, -0.070, -0.042)):
        for c_i in range(7):
            kx = -0.105 + c_i * 0.035
            _make_cylinder(f"TW_KeyRim_{r_i}_{c_i}", 0.0125, 0.010, (kx, ky, 0.078 + r_i * 0.010), mats["steel_brushed"], col, vertices=12, parent=tw)
            _make_cylinder(f"TW_Key_{r_i}_{c_i}", 0.0105, 0.013, (kx, ky, 0.081 + r_i * 0.010), mats["paper_matte"], col, vertices=12, parent=tw)
    make_box("TW_Spacebar", (0.145, 0.016, 0.010), (0.0, -0.125, 0.076), mats["paper_matte"], col, bevel=0.003, parent=tw)

    # Stacked "AKTE" dossier folders + CC0 notebook & stationery supplies
    for idx, (mz, yaw, mk) in enumerate([(0.015, 4.0, "dossier_ochre"), (0.045, -6.0, "dossier_blue"), (0.075, 2.0, "dossier_red")]):
        make_box(f"Desk_Dossier_{idx}", (0.24, 0.31, 0.028), (0.02, 0.42, top_z + mz), mats[mk], col, bevel=0.003, rotation=(0.0, 0.0, math.radians(yaw)), parent=root)
        make_box(f"Desk_DossierPages_{idx}", (0.228, 0.296, 0.020), (0.016, 0.42, top_z + mz), mats["paper_white"], col, bevel=0.0, rotation=(0.0, 0.0, math.radians(yaw)), parent=root)
    nb_bp = _model_path(polyhaven_cache, "binder_notebook")
    if nb_bp:
        import_polyhaven_model(nb_bp, "Desk_Notebook", col, target_height=0.028, location=(2.50 - 0.14, 3.88 - 0.28, top_z), rotation_euler=(0.0, 0.0, math.radians(104.0)), filter_substr="closed")
    st_bp = _model_path(polyhaven_cache, "stationery_supplies")
    if st_bp:
        import_polyhaven_model(st_bp, "Desk_Stationery", col, target_height=0.11, location=(2.50 + 0.14, 3.88 - 0.30, top_z), rotation_euler=(0.0, 0.0, math.radians(-22.0)))
    else:
        _make_cylinder("Desk_PencilCup", 0.038, 0.098, (0.16, -0.34, top_z + 0.049), mats["ceramic_sage"], col, vertices=22, parent=root)

    # Authentic curved emerald-glass banker lamp (replaces 6-face prism box!)
    bk_x, bk_y = 0.03, -0.44
    _make_cylinder("Banker_Base", 0.076, 0.022, (bk_x, bk_y, top_z + 0.011), mats["brass"], col, vertices=28, parent=root, taper_top=0.88)
    _make_cylinder("Banker_BaseStep", 0.048, 0.020, (bk_x, bk_y, top_z + 0.030), mats["brass"], col, vertices=24, parent=root, taper_top=0.72)
    _make_cylinder("Banker_Stem", 0.010, 0.255, (bk_x, bk_y, top_z + 0.165), mats["brass"], col, vertices=16, parent=root)
    # Yoke arms cradling the curved glass shade
    for sy in (-0.116, 0.116):
        make_box(f"Banker_Arm_{sy:.2f}", (0.010, 0.012, 0.068), (bk_x - 0.008, bk_y + sy, top_z + 0.296), mats["brass"], col, bevel=0.002, parent=root)
        _make_cylinder(f"Banker_Cap_{sy:.2f}", 0.012, 0.014, (bk_x - 0.012, bk_y + sy, top_z + 0.320), mats["brass"], col, vertices=14, rotation=(math.pi * 0.5, 0.0, 0.0), parent=root)
    # True curved emerald-glass half-cylinder arch (20 segments!)
    bm_sh = bmesh.new()
    s_arc, s_len = 20, 0.215
    sr_x, sr_z = 0.068, 0.060
    sh_rings = []
    for side_y in (-s_len * 0.5, s_len * 0.5):
        row = []
        for k in range(s_arc + 1):
            ang = math.pi * (k / s_arc)
            row.append(bm_sh.verts.new((math.cos(ang) * sr_x, side_y, math.sin(ang) * sr_z)))
        sh_rings.append(row)
    for k in range(s_arc):
        bm_sh.faces.new((sh_rings[0][k], sh_rings[0][k + 1], sh_rings[1][k + 1], sh_rings[1][k]))
    sh_mesh = bpy.data.meshes.new("Banker_Shade_Mesh")
    bm_sh.to_mesh(sh_mesh)
    bm_sh.free()
    shade = bpy.data.objects.new("Banker_Shade", sh_mesh)
    shade.location = (bk_x - 0.012, bk_y, top_z + 0.286)
    shade.rotation_euler = (0.0, math.radians(-16.0), 0.0)
    for p in shade.data.polygons:
        p.use_smooth = True
    shade.modifiers.new("Solidify", "SOLIDIFY").thickness = 0.0055
    shade.data.materials.append(mats["banker_green"])
    shade.parent = root
    link_obj(shade, col)
    # Warm glowing bulb tucked inside arch + delicate brass pull chain
    bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.024, location=(bk_x - 0.016, bk_y, top_z + 0.305))
    b_bulb = bpy.context.active_object
    b_bulb.name = "Banker_Bulb"
    b_bulb.data.materials.append(mats["lamp_glow"])
    b_bulb.parent = root
    link_obj(b_bulb, col)
    _make_cylinder("Banker_PullChain", 0.0018, 0.085, (bk_x - 0.026, bk_y - 0.036, top_z + 0.236), mats["brass"], col, vertices=8, parent=root)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.006, location=(bk_x - 0.026, bk_y - 0.036, top_z + 0.194))
    b_ball = bpy.context.active_object
    b_ball.name = "Banker_PullBead"
    b_ball.data.materials.append(mats["brass"])
    b_ball.parent = root
    link_obj(b_ball, col)

    # Cork pinboard on right wall above desk: Wartemarke Easter Egg top-left, rest open for runtime Etappe-2 cards!
    make_box("Cork_Frame", (0.028, 0.88, 0.58), (2.835, 3.92, 1.44), mats["oak"], col, bevel=0.004)
    make_box("Cork_Panel", (0.016, 0.82, 0.52), (2.826, 3.92, 1.44), mats["cork_board"], col, bevel=0.0)
    _make_uv_quad("Pin_Wartemarke", 0.17, 0.12, mats["wartemarke"], col, location=(2.813, 3.64, 1.56), rotation=(0.0, 0.0, math.radians(-90.0)))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.0085, location=(2.808, 3.64, 1.612))
    tack = bpy.context.active_object
    tack.name = "Pin_Tack_0"
    tack.data.materials.append(mats["mario_red"])
    link_obj(tack, col)

    # Small oak wall shelf above pinboard (left half open for Etappe-2 trophies, right holds vintage camera w/o stray strap!)
    make_box("DeskShelf_Top", (0.20, 0.78, 0.028), (2.74, 3.92, 1.94), mats["oak"], col, bevel=0.004)
    cam_bp = _model_path(polyhaven_cache, "Camera_01")
    if cam_bp:
        import_polyhaven_model(cam_bp, "DeskShelf_Camera01", col, target_height=0.095, location=(2.72, 4.18, 1.954), rotation_euler=(0.0, 0.0, math.radians(-115.0)), exclude_substr="strap")
    spf_bp = _model_path(polyhaven_cache, "standing_picture_frame_01")
    if spf_bp:
        import_polyhaven_model(spf_bp, "DeskShelf_Frame01", col, target_height=0.16, location=(2.75, 3.60, 1.954), rotation_euler=(0.0, 0.0, math.radians(-84.0)))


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
            _add_area_light(f"Light_ShelfTier_{idx}", (0.0, 4.91, pz - 0.045), (math.radians(-6.0), 0.0, 0.0), 10.0, (1.0, 0.80, 0.50), w - 0.24, 0.10, col, spread_deg=115.0)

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
    bl_ld = bpy.data.lights.new(name="Light_BackLeft_Candle_Data", type="POINT")
    bl_ld.energy = 4.5
    bl_ld.color = (1.0, 0.60, 0.20)
    bl_ld.shadow_soft_size = 0.03
    bl_lo = bpy.data.objects.new("Light_BackLeft_Candle", bl_ld)
    bl_lo.location = (-1.24, 5.06, 1.42)
    link_obj(bl_lo, col)


def build_trophy_vitrine(mats, col):
    """Matching steel/oak/walnut glass trophy vitrine against Wall_Passage_Left with 4 lit glass shelves & double hinged glass doors."""
    root = bpy.data.objects.new("Vitrine_Root", None)
    root.location = (-1.52, 0.255, 0.0)
    link_obj(root, col)

    w, d, h = 1.04, 0.36, 2.14
    for ix, sx in enumerate((-0.506, 0.506)):
        for iy, sy in enumerate((-0.166, 0.166)):
            make_box(f"Vitrine_Post_{ix}_{iy}", (0.028, 0.028, h), (sx, sy, h * 0.5), mats["steel_black"], col, bevel=0.003, parent=root)

    # Oak plinth resting flush at z = 0.000 & oak crown cap
    make_box("Vitrine_Plinth", (w - 0.02, d - 0.02, 0.08), (0.0, 0.0, 0.04), mats["oak"], col, bevel=0.005, parent=root)
    make_box("Vitrine_Crown", (w - 0.02, d - 0.02, 0.044), (0.0, 0.0, 2.118), mats["oak"], col, bevel=0.005, parent=root)

    # Walnut back panel & 12 vertical fluted slats (facing +Y into living room)
    make_box("Vitrine_BackSolid", (w - 0.03, 0.016, h - 0.14), (0.0, -d * 0.5 + 0.012, 1.09), mats["walnut"], col, bevel=0.002, parent=root)
    for i in range(12):
        sx = -0.44 + i * (0.88 / 11.0)
        make_box(f"Vitrine_BackSlat_{i}", (0.034, 0.016, h - 0.16), (sx, -d * 0.5 + 0.026, 1.09), mats["walnut"], col, bevel=0.003, parent=root)

    # Clear side glass panels (no transmission shader — fast clearcoat BLEND)
    make_box("Vitrine_Glass_SideL", (0.005, d - 0.056, 2.008), (-0.506, 0.0, 1.088), mats["window_glass"], col, bevel=0.0, parent=root)
    make_box("Vitrine_Glass_SideR", (0.005, d - 0.056, 2.008), (0.506, 0.0, 1.088), mats["window_glass"], col, bevel=0.0, parent=root)

    # 4 glass shelves (top surfaces at exact z = 1.695, 1.275, 0.855, 0.435) + slim side steel brackets
    for idx, sz in enumerate((1.688, 1.268, 0.848, 0.428)):
        make_box(f"Vitrine_Glass_Shelf_{idx}", (0.98, 0.30, 0.014), (0.0, 0.01, sz), mats["window_glass"], col, bevel=0.0, parent=root)
        for bx in (-0.484, 0.484):
            make_box(f"Vitrine_Bracket_{idx}_{bx:.2f}", (0.018, 0.28, 0.010), (bx, 0.01, sz - 0.012), mats["steel_black"], col, bevel=0.001, parent=root)

    # 4 warm LED strips & subtle Cycles area lights illuminating the 4 display shelves
    for idx, lz in enumerate((2.092, 1.677, 1.257, 0.837)):
        make_box(f"Vitrine_LEDStrip_{idx}", (0.92, 0.014, 0.007), (0.0, 0.115, lz), mats["led_warm"], col, bevel=0.001, parent=root)
        _add_area_light(
            f"Light_VitrineTier_{idx}",
            (-1.52, 0.31, lz - 0.022),
            (math.radians(6.0), 0.0, 0.0),
            7.0,
            (1.0, 0.84, 0.58),
            0.86,
            0.09,
            col,
            spread_deg=100.0,
        )

    # Double hinged glass doors with slim steel frames & vertical brass handles (animated in Three.js)
    door_h = 2.004
    cz = 1.088
    leaf_w = 0.494
    bar_t = 0.020
    bar_d = 0.018

    door_l = bpy.data.objects.new("Vitrine_DoorL_Pivot", None)
    door_l.location = (-0.50, 0.175, 0.0)
    door_l.parent = root
    link_obj(door_l, col)
    make_box("Vitrine_DoorL_Top", (leaf_w, bar_d, bar_t), (0.250, 0.0, cz + door_h * 0.5 - bar_t * 0.5), mats["steel_black"], col, bevel=0.002, parent=door_l)
    make_box("Vitrine_DoorL_Bot", (leaf_w, bar_d, bar_t), (0.250, 0.0, cz - door_h * 0.5 + bar_t * 0.5), mats["steel_black"], col, bevel=0.002, parent=door_l)
    make_box("Vitrine_DoorL_Outer", (bar_t, bar_d, door_h - bar_t * 2.0), (0.003 + bar_t * 0.5, 0.0, cz), mats["steel_black"], col, bevel=0.002, parent=door_l)
    make_box("Vitrine_DoorL_Inner", (bar_t, bar_d, door_h - bar_t * 2.0), (0.497 - bar_t * 0.5, 0.0, cz), mats["steel_black"], col, bevel=0.002, parent=door_l)
    make_box("Vitrine_DoorL_Glass", (leaf_w - bar_t * 2.0, 0.005, door_h - bar_t * 2.0), (0.250, 0.0, cz), mats["window_glass"], col, bevel=0.0, parent=door_l)
    _make_cylinder("Vitrine_DoorL_Handle", 0.007, 0.24, (0.464, 0.022, 1.08), mats["brass"], col, vertices=14, parent=door_l)
    for hy in (0.985, 1.175):
        _make_cylinder(f"Vitrine_DoorL_Stand_{hy:.2f}", 0.005, 0.020, (0.464, 0.012, hy), mats["brass"], col, vertices=10, rotation=(math.pi * 0.5, 0.0, 0.0), parent=door_l)

    door_r = bpy.data.objects.new("Vitrine_DoorR_Pivot", None)
    door_r.location = (0.50, 0.175, 0.0)
    door_r.parent = root
    link_obj(door_r, col)
    make_box("Vitrine_DoorR_Top", (leaf_w, bar_d, bar_t), (-0.250, 0.0, cz + door_h * 0.5 - bar_t * 0.5), mats["steel_black"], col, bevel=0.002, parent=door_r)
    make_box("Vitrine_DoorR_Bot", (leaf_w, bar_d, bar_t), (-0.250, 0.0, cz - door_h * 0.5 + bar_t * 0.5), mats["steel_black"], col, bevel=0.002, parent=door_r)
    make_box("Vitrine_DoorR_Outer", (bar_t, bar_d, door_h - bar_t * 2.0), (-0.003 - bar_t * 0.5, 0.0, cz), mats["steel_black"], col, bevel=0.002, parent=door_r)
    make_box("Vitrine_DoorR_Inner", (bar_t, bar_d, door_h - bar_t * 2.0), (-0.497 + bar_t * 0.5, 0.0, cz), mats["steel_black"], col, bevel=0.002, parent=door_r)
    make_box("Vitrine_DoorR_Glass", (leaf_w - bar_t * 2.0, 0.005, door_h - bar_t * 2.0), (-0.250, 0.0, cz), mats["window_glass"], col, bevel=0.0, parent=door_r)
    _make_cylinder("Vitrine_DoorR_Handle", 0.007, 0.24, (-0.464, 0.022, 1.08), mats["brass"], col, vertices=14, parent=door_r)
    for hy in (0.985, 1.175):
        _make_cylinder(f"Vitrine_DoorR_Stand_{hy:.2f}", 0.005, 0.020, (-0.464, 0.012, hy), mats["brass"], col, vertices=10, rotation=(math.pi * 0.5, 0.0, 0.0), parent=door_r)


def build_passage_wall_decor(mats, col, polyhaven_cache=None):
    """Decorate the bare beige Wall_Passage_Right facing the living room (+Y): brass wall clock, print & ceramic vase ledge."""
    wall_y = 0.072
    # 1. Round brushed-brass wall clock (facing +Y into living room!)
    cr = bpy.data.objects.new("PassageWall_Clock_Root", None)
    cr.location = (1.92, wall_y + 0.018, 1.88)
    cr.rotation_euler = (math.pi * 0.5, 0.0, math.pi)
    link_obj(cr, col)
    _make_cylinder("PassageWall_ClockBody", 0.19, 0.036, (0.0, 0.0, 0.0), mats["brass"], col, vertices=44, parent=cr)
    _make_cylinder("PassageWall_ClockRim", 0.196, 0.016, (0.0, 0.0, 0.016), mats["brass"], col, vertices=44, parent=cr)
    _make_uv_disc("PassageWall_ClockDial", 0.184, mats["clock_face"], col, location=(0.0, 0.0, 0.0248), rotation=(-math.pi * 0.5, 0.0, 0.0), parent=cr, segs=48)
    # Clock hands set to cozy 18:10 Golden Hour!
    make_box("PassageWall_ClockHour", (0.014, 0.095, 0.005), (-0.036, 0.012, 0.028), mats["steel_black"], col, bevel=0.001, rotation=(0.0, 0.0, math.radians(72.0)), parent=cr)
    make_box("PassageWall_ClockMin", (0.010, 0.135, 0.005), (0.046, 0.034, 0.0305), mats["steel_black"], col, bevel=0.001, rotation=(0.0, 0.0, math.radians(-58.0)), parent=cr)
    _make_cylinder("PassageWall_ClockPin", 0.010, 0.010, (0.0, 0.0, 0.0315), mats["brass"], col, vertices=14, parent=cr)

    # 2. Framed print left of clock facing +Y
    _make_framed_art("PassageWall_Print", 0.38, 0.28, (1.30, wall_y + 0.012, 1.66), mats["gallery_0"], mats, col, rotation=(0.0, 0.0, math.pi))

    # 3. Short floating oak ledge below clock (clear of CoffeeBar which starts at X>=2.20, Y>=0.40!)
    make_box("PassageWall_Ledge", (0.54, 0.14, 0.026), (1.92, wall_y + 0.070, 1.18), mats["oak"], col, bevel=0.004)
    _build_pillar_candle("PassageWall_Candle", 0.030, 0.105, (1.70, wall_y + 0.075, 1.193), mats["candle_wax_honey"], mats, col, dish_radius=0.044, light_energy=4.0)
    v3_bp = _model_path(polyhaven_cache, "ceramic_vase_03")
    if v3_bp:
        import_polyhaven_model(v3_bp, "PassageWall_Vase03", col, target_height=0.22, location=(1.84, wall_y + 0.075, 1.193), rotation_euler=(0.0, 0.0, math.radians(15.0)))
    make_box("PassageWall_MiniFrame", (0.12, 0.016, 0.16), (2.06, wall_y + 0.048, 1.273), mats["walnut"], col, bevel=0.003, rotation=(math.radians(-8.0), 0.0, math.radians(-12.0)))


def build_hallway_furniture(mats, col, polyhaven_cache=None):
    """Fully furnished hallway: doormat, clean runner bands, key rack, coat rack, bench, console, prints & leather-strap brass mirror."""
    # Interior woven coir doormat (z = 0..0.009, cleanly under Door_Slab z_min = 0.012!)
    make_box("Hall_Doormat", (0.78, 0.46, 0.009), (0.0, -2.02, 0.0045), mats["doormat_coir"], col, bevel=0.002)

    make_box("Hall_Runner", (0.86, 1.56, 0.010), (0.0, -0.94, 0.005), mats["runner_rug"], col, bevel=0.004)
    # Runner bands raised cleanly above Hall_Runner top (z=0.010) -> zero Z-fighting & 4cm gap from doormat!
    for idx, ry in enumerate((-1.60, -0.28)):
        make_box(f"Hall_Runner_Band_{idx}", (0.858, 0.11, 0.002), (0.0, ry, 0.0110), mats["runner_band"], col, bevel=0.0005)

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

    # Small oak key rack with 4 brass pegs next to hallway light switch (Wall_Entry_R interior face Y=-2.33)
    make_box("Hall_KeyRack_Board", (0.34, 0.020, 0.095), (0.98, -2.320, 1.28), mats["oak"], col, bevel=0.004)
    for ki in range(4):
        kx = 0.86 + ki * 0.08
        _make_cylinder(f"Hall_KeyRack_Peg_{ki}", 0.008, 0.030, (kx, -2.300, 1.275), mats["brass"], col, vertices=12, rotation=(math.pi * 0.5, 0.0, 0.0))

    # Small curated framed prints on bare hallway walls (clear of coat rack & mirror!)
    _make_framed_art("Hall_Art_PassageL", 0.32, 0.24, (-1.85, -0.075, 1.56), mats["gallery_2"], mats, col)
    _make_framed_art("Hall_Art_EntryL", 0.28, 0.36, (-1.00, -2.322, 1.54), mats["gallery_1"], mats, col, rotation=(0.0, 0.0, math.pi))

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

    # Carved wooden catch-all tray on console top (front-right) + glowing mirror-reflected pillar candle
    plate_bp = _model_path(polyhaven_cache, "carved_wooden_plate")
    if plate_bp:
        import_polyhaven_model(plate_bp, "HallConsole_Tray", col, target_height=0.024, location=(1.26, -1.51, 0.800), rotation_euler=(0.0, 0.0, math.radians(15.0)))
    _build_pillar_candle("HallConsole_Candle", 0.026, 0.112, (1.18, -1.39, 0.800), mats["candle_wax"], mats, col, dish_radius=0.038, light_energy=4.5)
    # Woven wicker basket & CC0 hardcover books on bottom console shelf (Z = 0.232)
    bask2_bp = _model_path(polyhaven_cache, "wicker_basket_02")
    if bask2_bp:
        import_polyhaven_model(bask2_bp, "HallConsole_WickerBasket", col, target_height=0.28, location=(1.26, -0.74, 0.232), rotation_euler=(0.0, 0.0, math.radians(14.0)))
    # Crisp 3-book hardcover stack beside wicker basket (0 intra-book overlap, super low poly!)
    for i, (bz, yaw_deg, mk) in enumerate([(0.246, -4.0, "dossier_blue"), (0.274, 5.0, "dossier_ochre"), (0.302, -2.0, "dossier_red")]):
        make_box(f"HallConsole_Book_{i}", (0.22, 0.28, 0.028), (1.26, -1.26, bz), mats[mk], col, bevel=0.003, rotation=(0.0, 0.0, math.radians(yaw_deg)))

    # Upgraded round brass hallway mirror: deep profiled brass bezel, flush dark backing disc, glass facing -X & leather hanging strap!
    mr = bpy.data.objects.new("HallMirror_Root", None)
    mr.location = (1.462, -0.98, 1.56)
    mr.rotation_euler = (0.0, -math.pi * 0.5, 0.0)
    link_obj(mr, col)
    # Deep profiled outer brass frame (hollow tube built from bmesh so front glass sits cleanly recessed!)
    bm_fr = bmesh.new()
    segs, r_out, r_in, d_front, d_back = 52, 0.356, 0.324, 0.022, -0.014
    ro_f = [bm_fr.verts.new((math.cos(2 * math.pi * i / segs) * r_out, math.sin(2 * math.pi * i / segs) * r_out, d_front)) for i in range(segs)]
    ro_b = [bm_fr.verts.new((math.cos(2 * math.pi * i / segs) * r_out, math.sin(2 * math.pi * i / segs) * r_out, d_back)) for i in range(segs)]
    ri_f = [bm_fr.verts.new((math.cos(2 * math.pi * i / segs) * r_in, math.sin(2 * math.pi * i / segs) * r_in, d_front)) for i in range(segs)]
    ri_s = [bm_fr.verts.new((math.cos(2 * math.pi * i / segs) * r_in, math.sin(2 * math.pi * i / segs) * r_in, 0.004)) for i in range(segs)]
    for i in range(segs):
        ni = (i + 1) % segs
        bm_fr.faces.new((ro_b[i], ro_b[ni], ro_f[ni], ro_f[i]))
        bm_fr.faces.new((ro_f[i], ro_f[ni], ri_f[ni], ri_f[i]))
        bm_fr.faces.new((ri_f[i], ri_f[ni], ri_s[ni], ri_s[i]))
    bmesh.ops.recalc_face_normals(bm_fr, faces=bm_fr.faces)
    fr_mesh = bpy.data.meshes.new("HallMirror_Frame_Mesh")
    bm_fr.to_mesh(fr_mesh)
    bm_fr.free()
    mframe = bpy.data.objects.new("HallMirror_BrassRim", fr_mesh)
    for p in mframe.data.polygons:
        p.use_smooth = True
    mframe.data.materials.append(mats["brass"])
    mframe.parent = mr
    link_obj(mframe, col)
    # Flush dark wall backing disc
    _make_cylinder("HallMirror_Back", 0.348, 0.014, (0.0, 0.0, -0.008), mats["steel_black"], col, vertices=48, parent=mr)
    # Planar glass disc facing -X (Three.js replaces material with real-time planar mirror!)
    _make_cylinder("HallMirror_Glass", 0.326, 0.004, (0.0, 0.0, 0.006), mats["mirror_glass"], col, vertices=52, parent=mr)
    # Cognac leather hanging strap looping cleanly over top rim up to brass wall peg at Z=2.04
    lc = bpy.data.curves.new("HallMirror_LeatherStrap", type="CURVE")
    lc.dimensions = "3D"
    lc.bevel_depth = 0.010
    lc.bevel_resolution = 3
    lsp = lc.splines.new("BEZIER")
    for idx, pt in enumerate([
        (-0.32, 0.16, 0.002),
        (-0.24, 0.28, 0.002),
        (0.0, 0.48, 0.002),
        (0.24, 0.28, 0.002),
        (0.32, 0.16, 0.002),
    ]):
        if idx > 0:
            lsp.bezier_points.add(1)
        # Note: mr has rotation_euler=(0,-90°,0) so local +X maps to world +Z! Wait: use world-space strap instead for clarity!
        lsp.bezier_points[idx].co = pt
        lsp.bezier_points[idx].handle_left_type = "AUTO"
        lsp.bezier_points[idx].handle_right_type = "AUTO"
    bpy.data.curves.remove(lc)
    sc = bpy.data.curves.new("HallMirror_LeatherStrap", type="CURVE")
    sc.dimensions = "3D"
    sc.bevel_depth = 0.009
    sc.bevel_resolution = 3
    ssp = sc.splines.new("BEZIER")
    for idx, pt in enumerate([
        (1.462, -0.98 - 0.33, 1.72),
        (1.462, -0.98 - 0.22, 1.88),
        (1.462, -0.98, 2.04),
        (1.462, -0.98 + 0.22, 1.88),
        (1.462, -0.98 + 0.33, 1.72),
    ]):
        if idx > 0:
            ssp.bezier_points.add(1)
        ssp.bezier_points[idx].co = pt
        ssp.bezier_points[idx].handle_left_type = "AUTO"
        ssp.bezier_points[idx].handle_right_type = "AUTO"
    strap = bpy.data.objects.new("HallMirror_LeatherStrap", sc)
    strap.data.materials.append(mats["leather_strap"])
    link_obj(strap, col)
    # Turned brass wall peg at top of leather strap
    _make_cylinder("HallMirror_WallPeg", 0.018, 0.036, (1.460, -0.98, 2.04), mats["brass"], col, vertices=20, rotation=(0.0, math.pi * 0.5, 0.0))
