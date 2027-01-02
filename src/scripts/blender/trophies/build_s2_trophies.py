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


def build_trophy_glatzen_peruecke(mats, col):
    """Hitman-style bald vinyl mannequin head with skewed tiny security wig, shades, earpiece & nape barcode."""
    head_r = 0.036
    head_z = 0.094
    wig_tilt = (math.radians(-6.0), math.radians(-16.0), math.radians(6.0))
    # Coiled security earpiece wire running from right ear (+X) down into collar
    coil_pts = []
    for i in range(18):
        t = i / 17.0
        a = t * math.tau * 3.0
        coil_pts.append((
            0.036 - 0.013 * t + math.cos(a) * 0.0028,
            0.004 + 0.006 * t + math.sin(a) * 0.0028,
            0.088 - 0.056 * t,
        ))
    # Single stray hair strand curving tightly from the crooked wig across only ~12% of the barcode corner (+Y)
    stray_pts = [
        (0.004, 0.0320, 0.104),
        (0.009, 0.0342, 0.095),
        (0.013, 0.0349, 0.088),
        (0.017, 0.0342, 0.082),
    ]
    badge_tilt = (math.radians(-20.0), 0.0, 0.0)
    parts = [
        # Stepped wig-stand base (non-coplanar: black disc z=0..0.008, brass collar z=0.008..0.016)
        add_cyl("gp_base_disc", 0.033, 0.031, 0.008, (0.0, 0.0, 0.004), mats["gloss_black"], col, segs=22, bevel=0.0012),
        add_cyl("gp_base_ring", 0.028, 0.026, 0.008, (0.0, 0.0, 0.012), mats["brass"], col, segs=22, bevel=0.0012),
        add_cyl("gp_neck_post", 0.012, 0.011, 0.028, (0.0, 0.0, 0.030), mats["silver_chrome"], col, segs=14),
        # Dark blue security collar block + front tilted SECURITY · VIP · 12% emblem
        add_box("gp_collar", (0.056, 0.044, 0.024), (0.0, 0.0, 0.044), mats["navy_security"], col, bevel=0.004, segments=2),
        add_box("gp_badge_back", (0.052, 0.006, 0.026), (0.0, -0.024, 0.034), mats["navy_security"], col, rot=badge_tilt, bevel=0.0015, segments=1),
        add_label_quad("gp_badge_face", 0.048, 0.024, (0.0, -0.0276, 0.0352), mats["lbl_security_badge"], col, rot=badge_tilt),
        # Neck cylinder rising cleanly into glossy bald vinyl head
        add_cyl("gp_neck", 0.017, 0.018, 0.024, (0.0, 0.0, 0.062), mats["skin"], col, segs=16),
        add_sphere("gp_head", head_r, (0.0, 0.0, head_z), mats["skin"], col, scale=(0.95, 0.98, 1.10), segs=20, rings=12),
        # Ears & button nose
        add_sphere("gp_ear_l", 0.0082, (-0.033, 0.001, 0.092), mats["skin"], col, scale=(0.62, 0.90, 1.20), segs=10, rings=6),
        add_sphere("gp_ear_r", 0.0082, (0.033, 0.001, 0.092), mats["skin"], col, scale=(0.62, 0.90, 1.20), segs=10, rings=6),
        add_sphere("gp_nose", 0.0080, (0.0, -0.035, 0.088), mats["skin"], col, scale=(0.90, 1.12, 0.94), segs=10, rings=6),
        # Subtle skeptical eyebrows
        add_box("gp_brow_l", (0.014, 0.005, 0.0038), (-0.013, -0.032, 0.106), mats["wig_brown"], col, rot=(0.0, -0.10, 0.0), bevel=0.001, segments=1),
        add_box("gp_brow_r", (0.014, 0.005, 0.0038), (0.013, -0.032, 0.108), mats["wig_brown"], col, rot=(0.0, 0.22, 0.0), bevel=0.001, segments=1),
        # Sleek glossy black security sunglasses (crisp single-segment chamfer, flat faces)
        add_box("gp_shades_l", (0.023, 0.009, 0.014), (-0.0135, -0.0345, 0.097), mats["gloss_black"], col, bevel=0.0012, segments=1, smooth=False),
        add_box("gp_shades_r", (0.023, 0.009, 0.014), (0.0135, -0.0345, 0.097), mats["gloss_black"], col, bevel=0.0012, segments=1, smooth=False),
        add_box("gp_shades_br", (0.009, 0.006, 0.0045), (0.0, -0.0355, 0.100), mats["gloss_black"], col, smooth=False),
        add_box("gp_shades_arm_l", (0.004, 0.034, 0.004), (-0.028, -0.016, 0.098), mats["gloss_black"], col, smooth=False),
        add_box("gp_shades_arm_r", (0.004, 0.034, 0.004), (0.028, -0.016, 0.098), mats["gloss_black"], col, smooth=False),
        # Thick fake handlebar mustache under nose
        add_sphere("gp_stache_l", 0.0115, (-0.009, -0.0345, 0.077), mats["wig_brown"], col, scale=(1.25, 0.58, 0.60), rot=(0.0, 0.24, -0.14), segs=10, rings=6),
        add_sphere("gp_stache_r", 0.0115, (0.009, -0.0345, 0.077), mats["wig_brown"], col, scale=(1.25, 0.58, 0.60), rot=(0.0, -0.24, 0.14), segs=10, rings=6),
        # Right-ear (+X) security earpiece bud + coiled acoustic cable
        add_sphere("gp_earpiece", 0.0062, (0.0365, -0.002, 0.090), mats["silver_chrome"], col, scale=(0.82, 0.90, 0.95), segs=10, rings=6),
        add_sphere("gp_earpiece_tip", 0.0038, (0.034, -0.003, 0.089), mats["rubber_black"], col, segs=8, rings=6),
        add_tube("gp_coil_wire", coil_pts, 0.0020, mats["rubber_black"], col, segs=6),
        # Undersized crooked brown security wig tilted ~16° toward -X so the shiny bald dome gleams on +X
        add_sphere("gp_wig_cap", 0.0295, (-0.010, -0.003, 0.123), mats["wig_brown"], col, scale=(1.04, 1.02, 0.62), rot=wig_tilt, segs=16, rings=8),
        add_sphere("gp_wig_swoop", 0.022, (-0.019, -0.016, 0.126), mats["wig_brown"], col, scale=(1.22, 0.92, 0.58), rot=(0.14, -0.34, 0.28), segs=12, rings=8),
        # Two crisp silver bobby pins lifted clear of scalp clamping the crooked wig edge
        add_box("gp_pin_1", (0.019, 0.0045, 0.0034), (0.014, -0.022, 0.1225), mats["silver_chrome"], col, rot=(0.24, 0.54, -0.38), bevel=0.0006, segments=1, smooth=False),
        add_box("gp_pin_2", (0.018, 0.0045, 0.0034), (0.017, -0.003, 0.1255), mats["silver_chrome"], col, rot=(-0.08, 0.52, 0.14), bevel=0.0006, segments=1, smooth=False),
        # Back-of-neck (+Y) Agent-47 barcode tattoo flush on curved nape + single stray hair covering ~12%
        add_label_cyl_wrap(
            "gp_barcode",
            0.0346,
            0.0182,
            (0.0, 0.0, 0.083),
            mats["lbl_barcode_nape"],
            col,
            rot=(0.0, 0.0, math.pi),
            segs=16,
            arc_rad=math.radians(66.0),
        ),
        add_tube("gp_stray_hair", stray_pts, [0.0017, 0.0014, 0.0011, 0.0007], mats["wig_brown"], col, segs=6),
    ]
    return join_parts(parts, "Trophy_glatzen_peruecke", col, ground_z=True, target_height=0.136)


def build_trophy_quassel_kopf(mats, col):
    """Nordic talking belt-head trophy with curved horns, golden eyes, open mouth, braided beard & '0% LEER' battery."""
    from mathutils import Euler, Vector

    # Curved left/right ram horns sweeping outward, upward & slightly back (kept compact within pedestal width)
    horn_l_pts = [
        (-0.024, 0.004, 0.106),
        (-0.036, 0.008, 0.114),
        (-0.044, 0.016, 0.126),
        (-0.045, 0.022, 0.138),
        (-0.037, 0.018, 0.146),
    ]
    horn_r_pts = [(-p[0], p[1], p[2]) for p in horn_l_pts]
    horn_rads = [0.0082, 0.0070, 0.0056, 0.0038, 0.0018]

    def _horn_band_transform(pts, idx):
        p = Vector(pts[idx])
        p_prev = Vector(pts[max(0, idx - 1)])
        p_next = Vector(pts[min(len(pts) - 1, idx + 1)])
        tangent = (p_next - p_prev).normalized()
        return tuple(p), tuple(tangent.to_track_quat("Z", "Y").to_euler("XYZ"))

    hl1_pos, hl1_rot = _horn_band_transform(horn_l_pts, 1)
    hl2_pos, hl2_rot = _horn_band_transform(horn_l_pts, 2)
    hr1_pos, hr1_rot = _horn_band_transform(horn_r_pts, 1)
    hr2_pos, hr2_rot = _horn_band_transform(horn_r_pts, 2)

    # Forged Nordic belt hook rising from back of leather belt ring into base of head
    hook_pts = [
        (0.0, 0.030, 0.014),
        (0.0, 0.036, 0.036),
        (0.0, 0.028, 0.056),
        (0.0, 0.012, 0.068),
    ]

    # Two braided beard tails dropping slightly onto front belt edge
    braid_l_pts = [(-0.013, -0.028, 0.056), (-0.014, -0.032, 0.042), (-0.012, -0.031, 0.029)]
    braid_r_pts = [(0.013, -0.028, 0.056), (0.014, -0.032, 0.042), (0.012, -0.031, 0.029)]

    # Battery gauge tucked neatly against right temple (+X/-Y), angled toward 3/4 camera
    bat_ang = math.radians(52.0)
    bat_rot = (0.0, 0.0, bat_ang)
    bat_m = Euler(bat_rot, "XYZ").to_matrix()
    bat_center_v = Vector((0.0305, -0.014, 0.089))
    bat_lbl_pos = tuple(bat_center_v + bat_m @ Vector((0.0, -0.0059, 0.0)))
    bat_led_pos = tuple(bat_center_v + bat_m @ Vector((-0.0125, -0.0058, 0.0085)))

    parts = [
        # Looped cognac leather belt base (non-coplanar resting on torus radius at z=0)
        add_torus("qk_belt_ring", 0.031, 0.0085, (0.0, 0.0, 0.0085), mats["leather_cognac"], col, major_seg=18, minor_seg=6),
        # Front brass belt buckle with prong & side iron rivets
        add_box("qk_buckle", (0.026, 0.009, 0.020), (0.0, -0.039, 0.0115), mats["brass"], col, bevel=0.002, segments=1, smooth=False),
        add_box("qk_buckle_in", (0.016, 0.010, 0.012), (0.0, -0.040, 0.0115), mats["leather_cognac"], col, smooth=False),
        add_box("qk_buckle_pin", (0.0032, 0.006, 0.011), (0.0, -0.044, 0.0115), mats["brass"], col, smooth=False),
        add_sphere("qk_rivet_l", 0.0035, (-0.023, -0.030, 0.011), mats["iron_nord"], col, segs=8, rings=5),
        add_sphere("qk_rivet_r", 0.0035, (0.023, -0.030, 0.011), mats["iron_nord"], col, segs=8, rings=5),
        # Iron belt hook & cradle post supporting the severed talking head
        add_tube("qk_hook", hook_pts, [0.0060, 0.0058, 0.0054, 0.0050], mats["iron_nord"], col, segs=7),
        add_cyl("qk_neck_stub", 0.018, 0.022, 0.024, (0.0, 0.004, 0.056), mats["sage_skin"], col, segs=10),
        # Weathered Nordic talking head
        add_sphere("qk_head", 0.032, (0.0, 0.0, 0.088), mats["sage_skin"], col, scale=(0.94, 1.0, 1.12), segs=14, rings=9),
        add_sphere("qk_brow_ridge", 0.024, (0.0, -0.021, 0.106), mats["sage_skin"], col, scale=(1.12, 0.56, 0.50), segs=10, rings=5),
        add_sphere("qk_ear_l", 0.0072, (-0.029, 0.001, 0.089), mats["sage_skin"], col, scale=(0.62, 0.90, 1.18), segs=8, rings=5),
        add_sphere("qk_nose", 0.0085, (0.0, -0.032, 0.088), mats["sage_skin"], col, scale=(0.86, 1.24, 0.92), segs=8, rings=5),
        # Iconic curved horns with brass bands aligned perpendicularly to horn tangent
        add_tube("qk_horn_l", horn_l_pts, horn_rads, mats["horn_bone"], col, segs=8),
        add_tube("qk_horn_r", horn_r_pts, horn_rads, mats["horn_bone"], col, segs=8),
        add_torus("qk_hband_l1", 0.0072, 0.0018, hl1_pos, mats["brass"], col, rot=hl1_rot, major_seg=10, minor_seg=5),
        add_torus("qk_hband_l2", 0.0058, 0.0016, hl2_pos, mats["brass"], col, rot=hl2_rot, major_seg=10, minor_seg=5),
        add_torus("qk_hband_r1", 0.0072, 0.0018, hr1_pos, mats["brass"], col, rot=hr1_rot, major_seg=10, minor_seg=5),
        add_torus("qk_hband_r2", 0.0058, 0.0016, hr2_pos, mats["brass"], col, rot=hr2_rot, major_seg=10, minor_seg=5),
        # Glowing golden storyteller eyes in dark sockets + bushy grey eyebrows
        add_sphere("qk_socket_l", 0.0088, (-0.0115, -0.0255, 0.097), mats["gloss_black"], col, scale=(0.95, 0.50, 0.92), segs=8, rings=5),
        add_sphere("qk_socket_r", 0.0088, (0.0115, -0.0255, 0.097), mats["gloss_black"], col, scale=(0.95, 0.50, 0.92), segs=8, rings=5),
        add_sphere("qk_eye_l", 0.0056, (-0.0115, -0.0290, 0.097), mats["rune_gold"], col, scale=(1.0, 0.65, 1.0), segs=8, rings=5),
        add_sphere("qk_eye_r", 0.0056, (0.0115, -0.0290, 0.097), mats["rune_gold"], col, scale=(1.0, 0.65, 1.0), segs=8, rings=5),
        add_box("qk_ebow_l", (0.016, 0.007, 0.0052), (-0.012, -0.028, 0.107), mats["beard_grey"], col, rot=(0.0, -0.24, 0.0), bevel=0.0014, segments=1),
        add_box("qk_ebow_r", (0.016, 0.007, 0.0052), (0.012, -0.028, 0.107), mats["beard_grey"], col, rot=(0.0, 0.24, 0.0), bevel=0.0014, segments=1),
        # Wide-open chattering mouth with clearly visible white teeth & glossy pink tongue
        add_box("qk_mouth", (0.025, 0.014, 0.017), (0.0, -0.031, 0.0715), mats["piano_black"], col, bevel=0.002, segments=1),
        add_box("qk_teeth", (0.019, 0.008, 0.0058), (0.0, -0.036, 0.0762), mats["white_gloss"], col, bevel=0.0008, segments=1, smooth=False),
        add_sphere("qk_tongue", 0.0086, (0.0, -0.0355, 0.0672), mats["tongue_pink"], col, scale=(1.12, 0.72, 0.56), segs=8, rings=5),
        # Full silver-grey mustache + sculpted beard + twin braids with brass clasps
        add_sphere("qk_stache_l", 0.011, (-0.010, -0.030, 0.081), mats["beard_grey"], col, scale=(1.22, 0.65, 0.52), rot=(0.0, 0.30, -0.18), segs=8, rings=5),
        add_sphere("qk_stache_r", 0.011, (0.010, -0.030, 0.081), mats["beard_grey"], col, scale=(1.22, 0.65, 0.52), rot=(0.0, -0.30, 0.18), segs=8, rings=5),
        add_sphere("qk_beard_l", 0.017, (-0.015, -0.022, 0.061), mats["beard_grey"], col, scale=(0.82, 0.78, 1.15), segs=8, rings=6),
        add_sphere("qk_beard_r", 0.017, (0.015, -0.022, 0.061), mats["beard_grey"], col, scale=(0.82, 0.78, 1.15), segs=8, rings=6),
        add_sphere("qk_beard_chin", 0.020, (0.0, -0.024, 0.055), mats["beard_grey"], col, scale=(1.08, 0.80, 0.94), segs=8, rings=6),
        add_tube("qk_braid_l", braid_l_pts, [0.0085, 0.0068, 0.0046], mats["beard_grey"], col, segs=7),
        add_tube("qk_braid_r", braid_r_pts, [0.0085, 0.0068, 0.0046], mats["beard_grey"], col, segs=7),
        add_cyl("qk_clasp_l", 0.0076, 0.0076, 0.0065, (-0.0135, -0.032, 0.040), mats["brass"], col, segs=9),
        add_cyl("qk_clasp_r", 0.0076, 0.0076, 0.0065, (0.0135, -0.032, 0.040), mats["brass"], col, segs=9),
        # Temple-mounted steel battery pack with corner-aligned red LED & sharp '0% LEER' gauge!
        add_box("qk_bat_body", (0.036, 0.011, 0.022), tuple(bat_center_v), mats["steel_dark"], col, rot=bat_rot, bevel=0.0018, segments=1, smooth=False),
        add_label_quad("qk_bat_lbl", 0.032, 0.016, bat_lbl_pos, mats["lbl_battery_empty"], col, rot=bat_rot),
        add_sphere("qk_bat_led", 0.0028, bat_led_pos, mats["laser_red"], col, segs=7, rings=5),
    ]
    return join_parts(parts, "Trophy_quassel_kopf", col, ground_z=True, target_height=0.138)
