"""Season II Book 1 sculptural 3D lootbox trophies (Tier 1) — NO floating price/value tags!"""

import math

import bmesh

from .materials_and_labels import (
    _finalize_bm,
    add_box,
    add_cyl,
    add_label_cyl_wrap,
    add_label_disc,
    add_label_quad,
    add_sphere,
    add_torus,
    add_tube,
    join_parts,
    make_star_prism,
)


def build_trophy_sternen_tuev(mats, col):
    """Plump golden Pixar star with cheeky cartoon eyes & slanted round 'TÜV 1996 ABGELAUFEN' badge."""
    parts = [
        add_cyl("st_mount", 0.022, 0.018, 0.010, (0.0, 0.0, 0.005), mats["brass"], col, segs=16, bevel=0.001),
        make_star_prism("st_star", 0.064, 0.032, 0.034, (0.0, 0.0, 0.070), mats["gold_matte"], col, points=5, bulge=0.018),
        # Glossy Pixar cartoon eyes facing -Y
        add_sphere("st_eye_l", 0.009, (-0.014, -0.028, 0.076), mats["white_gloss"], col, scale=(0.82, 0.45, 1.32), segs=12, rings=8),
        add_sphere("st_eye_r", 0.009, (0.014, -0.028, 0.076), mats["white_gloss"], col, scale=(0.82, 0.45, 1.32), segs=12, rings=8),
        add_sphere("st_pupil_l", 0.005, (-0.013, -0.0315, 0.077), mats["gloss_black"], col, scale=(0.85, 0.35, 1.35), segs=10, rings=8),
        add_sphere("st_pupil_r", 0.005, (0.013, -0.0315, 0.077), mats["gloss_black"], col, scale=(0.85, 0.35, 1.35), segs=10, rings=8),
        add_sphere("st_glint_l", 0.0022, (-0.011, -0.0332, 0.081), mats["white_gloss"], col, segs=8, rings=6),
        add_sphere("st_glint_r", 0.0022, (0.015, -0.0332, 0.081), mats["white_gloss"], col, segs=8, rings=6),
        # Cheeky angled dark eyebrows
        add_box("st_brow_l", (0.015, 0.004, 0.004), (-0.014, -0.028, 0.092), mats["hair_brown"], col, rot=(0.0, 0.25, 0.0), bevel=0.001),
        add_box("st_brow_r", (0.015, 0.004, 0.004), (0.014, -0.028, 0.092), mats["hair_brown"], col, rot=(0.0, -0.25, 0.0), bevel=0.001),
        # Slanted round German TÜV 1996 ABGELAUFEN sticker badge on lower-right arm (cleanly aligned with black rim!)
        add_cyl("st_badge_rim", 0.0265, 0.0265, 0.006, (0.026, -0.026, 0.044), mats["gloss_black"], col, rot=(math.pi * 0.5, 0.0, 0.12), segs=26),
        add_label_disc("st_badge_face", 0.0248, (0.0265, -0.0298, 0.044), mats["lbl_tuev"], col, rot=(0.0, 0.0, 0.12), segs=26),
    ]
    return join_parts(parts, "Trophy_sternen_tuev", col, ground_z=True, target_height=0.132)


def _bottle_cap(name, loc, mats, col, rot=(0, 0, 0)):
    bm = bmesh.new()
    segs = 36  # 18 crimps
    r_top = 0.0165
    r_bot_in = 0.0168
    r_bot_out = 0.0205
    h = 0.0085
    top_v = []
    bot_v = []
    for i in range(segs):
        a = (i / segs) * math.tau
        rb = r_bot_out if i % 2 == 0 else r_bot_in
        top_v.append(bm.verts.new((math.cos(a) * r_top, math.sin(a) * r_top, h)))
        bot_v.append(bm.verts.new((math.cos(a) * rb, math.sin(a) * rb, 0.0)))
    for i in range(segs):
        inext = (i + 1) % segs
        bm.faces.new((bot_v[i], bot_v[inext], top_v[inext], top_v[i]))
    bm.faces.new(top_v)
    bm.faces.new(list(reversed(bot_v)))
    return _finalize_bm(name, bm, mats["red_enamel"], col, loc=loc, rot=rot, smooth=True)


def build_trophy_kronkorken_quittung(mats, col):
    """Stack of glossy red crimped bottle caps + slanted clipboard with 'PASSIERSCHEIN A38-R / SCHALTER 404'."""
    parts = [
        # Organic stack of 6 glossy red bottle caps on front-left
        _bottle_cap("kk_c0", (-0.028, -0.016, 0.000), mats, col, (0.0, 0.0, 0.12)),
        _bottle_cap("kk_c1", (-0.025, -0.014, 0.008), mats, col, (0.02, -0.03, 0.45)),
        _bottle_cap("kk_c2", (-0.030, -0.018, 0.016), mats, col, (-0.02, 0.03, 0.90)),
        _bottle_cap("kk_c3", (-0.026, -0.015, 0.024), mats, col, (0.03, 0.02, 1.35)),
        _bottle_cap("kk_c4", (-0.029, -0.017, 0.032), mats, col, (-0.02, -0.02, 0.25)),
        _bottle_cap("kk_c5", (-0.002, -0.030, 0.000), mats, col, (0.0, 0.0, 0.55)),
        # Rear angled clipboard stand
        add_box("kk_prop", (0.026, 0.042, 0.044), (0.020, 0.022, 0.022), mats["steel_dark"], col, bevel=0.002),
        # Slanted clipboard backing + crisp steel spring clip
        add_box("kk_board", (0.074, 0.006, 0.100), (0.022, 0.006, 0.056), mats["clipboard_brown"], col, rot=(math.radians(-14.0), 0.0, math.radians(-6.0)), bevel=0.002),
        add_box("kk_clip", (0.032, 0.010, 0.013), (0.024, -0.006, 0.103), mats["silver_chrome"], col, rot=(math.radians(-14.0), 0.0, math.radians(-6.0)), bevel=0.0015),
        # Sharp German official form facing -Y
        add_label_quad("kk_form", 0.066, 0.088, (0.021, 0.002, 0.055), mats["lbl_passierschein"], col, rot=(math.radians(-14.0), 0.0, math.radians(-6.0))),
        # Little red stamp handle beside caps
        add_cyl("kk_stamp_base", 0.010, 0.010, 0.008, (-0.028, 0.018, 0.004), mats["red_enamel"], col, segs=14),
        add_cyl("kk_stamp_neck", 0.004, 0.006, 0.016, (-0.028, 0.018, 0.015), mats["wood_shaft"], col, segs=12),
        add_sphere("kk_stamp_knob", 0.009, (-0.028, 0.018, 0.026), mats["red_enamel"], col, segs=12, rings=8),
    ]
    return join_parts(parts, "Trophy_kronkorken_quittung", col, ground_z=True, target_height=0.126)


def _plumbob(name, loc, mats, col):
    bm = bmesh.new()
    top = bm.verts.new((0.0, 0.0, 0.024))
    bot = bm.verts.new((0.0, 0.0, -0.024))
    ring = []
    for i in range(6):
        a = (i / 6) * math.tau
        ring.append(bm.verts.new((math.cos(a) * 0.012, math.sin(a) * 0.012, 0.0)))
    for i in range(6):
        inext = (i + 1) % 6
        bm.faces.new((ring[i], ring[inext], top))
        bm.faces.new((ring[inext], ring[i], bot))
    return _finalize_bm(name, bm, mats["plumbob_green"], col, loc=loc, smooth=False)


def build_trophy_dlc_staubsauger_pack(mats, col):
    """Retro 1950s glossy turquoise-white Pixar canister vacuum with coiled hose + green floating crystal (no price tag)."""
    parts = [
        # Chunky turquoise lower shell + white upper dome
        add_sphere("vac_body_low", 0.032, (-0.012, 0.002, 0.026), mats["teal_enamel"], col, scale=(0.95, 1.32, 0.72), segs=18, rings=10),
        add_sphere("vac_body_top", 0.030, (-0.012, 0.002, 0.034), mats["white_gloss"], col, scale=(0.90, 1.24, 0.62), segs=18, rings=10),
        # Chrome waist bumper trim & top handle
        add_torus("vac_trim", 0.032, 0.0032, (-0.012, 0.002, 0.028), mats["silver_chrome"], col, major_seg=22, minor_seg=8),
        add_tube("vac_handle", [(-0.012, -0.016, 0.048), (-0.012, -0.010, 0.064), (-0.012, 0.018, 0.064), (-0.012, 0.024, 0.046)], 0.0042, mats["silver_chrome"], col, segs=8),
        # Big retro whitewall wheels
        add_cyl("vac_wl_tire", 0.016, 0.016, 0.008, (-0.040, 0.008, 0.016), mats["rubber_black"], col, rot=(0.0, math.pi * 0.5, 0.0), segs=18),
        add_cyl("vac_wl_hub", 0.009, 0.009, 0.010, (-0.040, 0.008, 0.016), mats["white_gloss"], col, rot=(0.0, math.pi * 0.5, 0.0), segs=14),
        add_cyl("vac_wr_tire", 0.016, 0.016, 0.008, (0.016, 0.008, 0.016), mats["rubber_black"], col, rot=(0.0, math.pi * 0.5, 0.0), segs=18),
        add_cyl("vac_wr_hub", 0.009, 0.009, 0.010, (0.016, 0.008, 0.016), mats["white_gloss"], col, rot=(0.0, math.pi * 0.5, 0.0), segs=14),
        # Chrome front nozzle port & curvy S-hose to floor head
        add_cyl("vac_port", 0.0085, 0.0095, 0.016, (-0.012, -0.036, 0.028), mats["silver_chrome"], col, rot=(math.pi * 0.5, 0.0, 0.0), segs=12),
        add_tube(
            "vac_hose",
            [
                (-0.012, -0.044, 0.028),
                (-0.002, -0.056, 0.022),
                (0.026, -0.050, 0.036),
                (0.046, -0.028, 0.068),
                (0.046, -0.016, 0.088),
            ],
            0.0055,
            mats["rubber_black"],
            col,
            segs=10,
        ),
        add_cyl("vac_wand", 0.0042, 0.0042, 0.084, (0.046, -0.016, 0.048), mats["silver_chrome"], col, rot=(0.08, -0.06, 0.0), segs=10),
        add_box("vac_head", (0.036, 0.024, 0.011), (0.046, -0.018, 0.0055), mats["teal_enamel"], col, bevel=0.0025),
        # Glowing green plumbob crystal hovering directly above vacuum on slim stem
        add_cyl("vac_plumbob_pin", 0.0016, 0.0016, 0.034, (-0.012, 0.002, 0.072), mats["silver_chrome"], col, segs=8),
        _plumbob("vac_plumbob", (-0.012, 0.002, 0.104), mats, col),
    ]
    return join_parts(parts, "Trophy_dlc_staubsauger_pack", col, ground_z=True, target_height=0.140)


def build_trophy_gacha_fangball_defekt(mats, col):
    """Defective glossy red-white-gold capsule ball popped crookedly open with spring & cartoon shoe bursting out (no % tag)."""
    pts_helix = []
    for i in range(30):
        t = i / 29.0
        a = t * math.tau * 3.2
        r = 0.014 * (1.0 - 0.18 * t)
        pts_helix.append((0.006 * t, -0.004 + math.sin(a) * r, 0.044 + t * 0.048))
    # Back-tilted upper red dome
    tilt_x = math.radians(-62.0)
    parts = [
        # Stand ring
        add_torus("gb_stand", 0.028, 0.0055, (0.0, 0.0, 0.0055), mats["gold_chrome"], col, major_seg=24, minor_seg=8),
        # Lower white half-sphere shell (built via scaled sphere clipped visually by dark interior disc)
        add_sphere("gb_lower", 0.038, (0.0, 0.0, 0.038), mats["white_gloss"], col, scale=(1.0, 1.0, 0.88), segs=22, rings=12),
        add_cyl("gb_interior", 0.035, 0.035, 0.006, (0.0, 0.0, 0.045), mats["gloss_black"], col, segs=20),
        add_torus("gb_band_bot", 0.0375, 0.0045, (0.0, 0.0, 0.043), mats["gold_chrome"], col, major_seg=24, minor_seg=8),
        # Gold release button on front (-Y)
        add_cyl("gb_btn_rim", 0.012, 0.012, 0.007, (0.0, -0.038, 0.041), mats["gloss_black"], col, rot=(math.pi * 0.5, 0.0, 0.0), segs=16),
        add_cyl("gb_btn_core", 0.0085, 0.0085, 0.009, (0.0, -0.040, 0.041), mats["gold_chrome"], col, rot=(math.pi * 0.5, 0.0, 0.0), segs=16),
        # Crookedly sprung-open red top dome tilted back & slightly sideways
        add_sphere("gb_top", 0.038, (0.006, 0.032, 0.088), mats["red_enamel"], col, scale=(1.0, 1.0, 0.62), rot=(tilt_x, -0.16, 0.14), segs=20, rings=10),
        add_torus("gb_band_top", 0.0365, 0.0042, (0.006, 0.021, 0.072), mats["gold_chrome"], col, rot=(tilt_x, -0.16, 0.14), major_seg=22, minor_seg=8),
        # Silver coiled spring shooting upward
        add_tube("gb_spring", pts_helix, 0.0032, mats["silver_chrome"], col, segs=8),
        # Chunky brown cartoon shoe popped out at top of spring!
        add_sphere("gb_shoe_toe", 0.018, (0.006, -0.018, 0.100), mats["leather_cognac"], col, scale=(0.95, 1.38, 0.72), rot=(-0.22, 0.18, 0.28), segs=14, rings=10),
        add_cyl("gb_shoe_heel", 0.015, 0.013, 0.024, (0.002, 0.004, 0.108), mats["leather_cognac"], col, rot=(-0.22, 0.18, 0.28), segs=12),
        add_box("gb_shoe_sole", (0.030, 0.056, 0.008), (0.006, -0.010, 0.092), mats["cream"], col, rot=(-0.22, 0.18, 0.28), bevel=0.002),
    ]
    return join_parts(parts, "Trophy_gacha_fangball_defekt", col, ground_z=True, target_height=0.136)


def build_trophy_pfeil_fuers_knie(mats, col):
    """Polished Nordic iron/brass knee-guard with leather straps & wooden arrow with red fletching (no +0 tag)."""
    from mathutils import Euler, Vector

    arrow_rot = (math.radians(36.0), math.radians(-38.0), math.radians(-20.0))
    arrow_m = Euler(arrow_rot, "XYZ").to_matrix()
    shaft_dir = arrow_m @ Vector((0.0, 0.0, 1.0))
    entry_pt = Vector((0.002, -0.029, 0.056))
    arrow_origin = entry_pt + shaft_dir * 0.052
    shaft_top = arrow_origin + shaft_dir * 0.044
    nock_pt = arrow_origin + shaft_dir * 0.064

    parts = [
        # Subtle foot stand under guard
        add_box("pf_base", (0.052, 0.034, 0.010), (0.0, 0.0, 0.005), mats["steel_dark"], col, bevel=0.002),
        # Curved Nordic iron knee guard (flared front shell facing -Y)
        add_cyl("pf_plate_main", 0.032, 0.028, 0.088, (0.0, 0.004, 0.056), mats["iron_nord"], col, scale=(1.08, 0.72, 1.0), segs=18, bevel=0.002),
        add_sphere("pf_knee_boss", 0.032, (0.0, -0.016, 0.058), mats["iron_nord"], col, scale=(1.02, 0.62, 1.24), segs=16, rings=10),
        # Brass ornamental trim ridges & rivets
        add_torus("pf_trim_top", 0.029, 0.0042, (0.0, 0.004, 0.096), mats["brass"], col, major_seg=22, minor_seg=8),
        add_torus("pf_trim_bot", 0.032, 0.0042, (0.0, 0.004, 0.016), mats["brass"], col, major_seg=22, minor_seg=8),
        add_box("pf_ridge_v", (0.009, 0.012, 0.072), (0.0, -0.033, 0.058), mats["brass"], col, bevel=0.002),
        add_sphere("pf_rivet_l", 0.0045, (-0.022, -0.023, 0.082), mats["brass"], col, segs=8, rings=6),
        add_sphere("pf_rivet_r", 0.0045, (0.022, -0.023, 0.082), mats["brass"], col, segs=8, rings=6),
        # Two cognac leather straps wrapping behind
        add_torus("pf_strap_1", 0.031, 0.005, (0.0, 0.006, 0.078), mats["leather_cognac"], col, major_seg=20, minor_seg=8),
        add_torus("pf_strap_2", 0.032, 0.005, (0.0, 0.006, 0.034), mats["leather_cognac"], col, major_seg=20, minor_seg=8),
        # Diagonal chunky Pixar wooden arrow embedded cleanly into front-center knee boss!
        add_cyl("pf_arrow_shaft", 0.0046, 0.0046, 0.132, tuple(arrow_origin), mats["wood_shaft"], col, rot=arrow_rot, segs=10),
        # Iron collar wrapping entry hole
        add_cyl("pf_arrow_collar", 0.0085, 0.0085, 0.008, tuple(entry_pt), mats["steel_dark"], col, rot=arrow_rot, segs=10),
        # Brass nock tip
        add_sphere("pf_nock", 0.0062, tuple(nock_pt), mats["brass"], col, segs=8, rings=6),
    ]
    # Three crisp red feathers radiating cleanly around the local shaft Z axis
    for fi in range(3):
        spin = Euler((0.0, 0.0, fi * (math.tau / 3.0)), "XYZ").to_matrix()
        f_rot = (arrow_m @ spin).to_euler("XYZ")
        f_off = (arrow_m @ spin) @ Vector((0.0, 0.011, 0.0))
        parts.append(add_box(f"pf_feath_{fi}", (0.0028, 0.020, 0.028), tuple(shaft_top + f_off), mats["red_feather"], col, rot=tuple(f_rot), bevel=0.0008))
    return join_parts(parts, "Trophy_pfeil_fuers_knie", col, ground_z=True, target_height=0.136)


def build_trophy_ehren_bohnen(mats, col):
    """Slightly dented glossy tin can with curled lid, overflowing shiny baked beans & crisp Western label."""
    r = 0.036
    h = 0.086
    parts = [
        # Metallic can core & top/bottom rolled rims
        add_cyl("eb_can", r, r, h, (0.0, 0.0, h * 0.5), mats["tin_metal"], col, segs=28),
        add_torus("eb_rim_bot", r, 0.0032, (0.0, 0.0, 0.003), mats["tin_metal"], col, major_seg=28, minor_seg=8),
        add_torus("eb_rim_top", r, 0.0032, (0.0, 0.0, h - 0.002), mats["tin_metal"], col, major_seg=28, minor_seg=8),
        # Crisp Western paper label wrapped around front (centered on -Y, seam on +Y!)
        add_label_cyl_wrap("eb_lbl", r + 0.0010, h - 0.014, (0.0, 0.0, h * 0.5), mats["lbl_ehren_bohnen"], col, segs=32, arc_rad=math.tau * 0.96),
        # Rich glossy tomato sauce surface & bulging 3D baked beans overflowing top edge
        add_cyl("eb_sauce", r - 0.003, r - 0.003, 0.010, (0.0, 0.0, h - 0.003), mats["bean_sauce"], col, segs=22),
    ]
    bean_coords = [
        (-0.016, -0.012, h + 0.004, 0.2),
        (0.004, -0.018, h + 0.005, -0.4),
        (0.020, -0.006, h + 0.003, 0.6),
        (-0.004, 0.002, h + 0.010, 0.1),
        (0.014, 0.012, h + 0.006, -0.5),
        (-0.018, 0.010, h + 0.006, 0.8),
        (0.002, 0.018, h + 0.004, 0.3),
        (-0.010, -0.002, h + 0.012, -0.2),
        (0.011, -0.008, h + 0.011, 0.5),
        (0.000, -0.032, h - 0.006, 0.1),
    ]
    for i, (bx, by, bz, brot) in enumerate(bean_coords):
        parts.append(
            add_sphere(
                f"eb_bean_{i}",
                0.0095,
                (bx, by, bz),
                mats["bean_brown"] if i % 2 == 0 else mats["bean_sauce"],
                col,
                scale=(1.28, 0.78, 0.74),
                rot=(0.25, brot, brot * 1.4),
                segs=10,
                rings=8,
            )
        )
    # Tin lid curled upward at the back (+Y)
    parts.append(
        add_cyl(
            "eb_lid",
            r - 0.002,
            r - 0.002,
            0.003,
            (0.0, 0.026, h + 0.024),
            mats["tin_metal"],
            col,
            rot=(math.radians(-68.0), 0.0, 0.0),
            segs=24,
        )
    )
    return join_parts(parts, "Trophy_ehren_bohnen", col, ground_z=True, target_height=0.128)
