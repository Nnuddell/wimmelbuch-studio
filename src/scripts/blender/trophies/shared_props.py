"""Shared vitrine props: pedestals, spoiler-free boss shroud, 2-step riser, archive boxes & fallback lootbox."""

import math

import bmesh

from .materials_and_labels import (
    _finalize_bm,
    add_box,
    add_cyl,
    add_label_disc,
    add_label_quad,
    add_sphere,
    add_torus,
    join_parts,
)


def build_pedestal_base(mats, col):
    """Unified rounded walnut/brass collector pedestal with dark velvet pad (top Z = 0.024, front Y = -0.045)."""
    parts = [
        add_box("pb_body", (0.116, 0.090, 0.0175), (0.0, 0.0, 0.01275), mats["walnut"], col, bevel=0.003, segments=2),
        add_box("pb_trim_bot", (0.120, 0.094, 0.004), (0.0, 0.0, 0.002), mats["brass"], col, bevel=0.001, segments=1),
        add_box("pb_trim_top", (0.118, 0.092, 0.003), (0.0, 0.0, 0.0205), mats["brass"], col, bevel=0.001, segments=1),
        add_box("pb_velvet", (0.104, 0.078, 0.0028), (0.0, 0.0, 0.0226), mats["velvet_dark"], col, bevel=0.001, segments=1),
    ]
    return join_parts(parts, "Pedestal_Base", col, ground_z=True)


def build_pedestal_boss(mats, col):
    """Two-tier piano-black/gold honor pedestal for the secret final boss (top Z = 0.036, front Y = -0.064)."""
    parts = [
        add_box("pbo_low", (0.170, 0.128, 0.016), (0.0, 0.0, 0.012), mats["piano_black"], col, bevel=0.003, segments=2),
        add_box("pbo_brass1", (0.174, 0.132, 0.004), (0.0, 0.0, 0.002), mats["gold_chrome"], col, bevel=0.001, segments=1),
        add_box("pbo_brass2", (0.156, 0.116, 0.004), (0.0, 0.0, 0.0215), mats["gold_chrome"], col, bevel=0.001, segments=1),
        add_box("pbo_high", (0.146, 0.106, 0.0115), (0.0, 0.0, 0.02875), mats["piano_black"], col, bevel=0.002, segments=1),
        add_box("pbo_velvet", (0.134, 0.094, 0.0025), (0.0, 0.0, 0.03475), mats["velvet_bordeaux"], col, bevel=0.001, segments=1),
    ]
    return join_parts(parts, "Pedestal_Boss", col, ground_z=True)


def build_boss_shroud(mats, col):
    """100% spoiler-free bordeaux velvet shroud with soft vertical folds, gold cord, tassels & vector lock seal."""
    bm = bmesh.new()
    segs = 36
    rings = 14
    h = 0.165
    ring_verts = []
    for ri in range(rings + 1):
        t = ri / rings
        z = t * h
        # Bell/capsule silhouette completely hiding whatever sits beneath
        base_r = 0.060 * (1.0 - 0.12 * t)
        if t > 0.72:
            u = (t - 0.72) / 0.28
            base_r *= math.cos(u * math.pi * 0.49)
        waist = 1.0 - 0.14 * math.exp(-((t - 0.28) / 0.075) ** 2)
        fold_amp = 0.0042 * (1.0 - 0.55 * t) * math.sin(min(1.0, t * 2.5) * math.pi * 0.5)
        rv = []
        for si in range(segs):
            a = (si / segs) * math.tau
            fold = math.sin(a * 9.0) * fold_amp + math.cos(a * 5.0 + 0.6) * (fold_amp * 0.4)
            r = max(0.004, base_r * waist + fold)
            rv.append(bm.verts.new((math.sin(a) * r, -math.cos(a) * r, z)))
        ring_verts.append(rv)
    for ri in range(rings):
        for si in range(segs):
            sn = (si + 1) % segs
            bm.faces.new((ring_verts[ri][si], ring_verts[ri][sn], ring_verts[ri + 1][sn], ring_verts[ri + 1][si]))
    bm.faces.new(list(reversed(ring_verts[0])))
    bm.faces.new(ring_verts[-1])
    shroud = _finalize_bm("shroud_cloth", bm, mats["velvet_bordeaux"], col, smooth=True)

    parts = [
        shroud,
        # Base brass trim ring
        add_torus("shroud_base_cord", 0.060, 0.0038, (0.0, 0.0, 0.004), mats["gold_chrome"], col, major_seg=28, minor_seg=8),
        # Waist gold cord
        add_torus("shroud_waist_cord", 0.050, 0.0046, (0.0, 0.0, 0.047), mats["gold_chrome"], col, major_seg=28, minor_seg=8),
        # Top gold finial knob
        add_sphere("shroud_finial", 0.011, (0.0, 0.0, 0.168), mats["gold_chrome"], col, scale=(1.0, 1.0, 1.15), segs=12, rings=8),
        # Hanging tassels on front-left & front-right of waist knot
        add_cyl("shroud_tassel_l", 0.006, 0.003, 0.022, (-0.014, -0.054, 0.032), mats["gold_chrome"], col, rot=(0.12, 0.18, 0.0), segs=10),
        add_cyl("shroud_tassel_r", 0.006, 0.003, 0.022, (0.014, -0.054, 0.032), mats["gold_chrome"], col, rot=(0.12, -0.18, 0.0), segs=10),
        # Crimson-gold wax lock seal facing -Y
        add_cyl("shroud_seal_rim", 0.020, 0.020, 0.006, (0.0, -0.054, 0.048), mats["gold_chrome"], col, rot=(math.pi * 0.5, 0.0, 0.0), segs=22),
        add_label_disc("shroud_seal_face", 0.0195, (0.0, -0.0575, 0.048), mats["lbl_boss_seal"], col, segs=22),
    ]
    return join_parts(parts, "Boss_Shroud", col, ground_z=True)


def build_vitrine_riser(mats, col):
    """Slim 2-step walnut & brass riser for vitrine tiers 2-4 (top Z = 0.065, width = 0.90, depth = 0.118)."""
    parts = [
        add_box("riser_plank", (0.900, 0.118, 0.014), (0.0, 0.0, 0.058), mats["walnut"], col, bevel=0.002, segments=2),
        add_box("riser_brass_lip", (0.902, 0.005, 0.010), (0.0, -0.0585, 0.058), mats["brass"], col, bevel=0.001, segments=1),
        add_box("riser_leg_l", (0.022, 0.094, 0.048), (-0.41, 0.0, 0.028), mats["steel_dark"], col, bevel=0.002, segments=1),
        add_box("riser_leg_m", (0.022, 0.094, 0.048), (0.0, 0.0, 0.028), mats["steel_dark"], col, bevel=0.002, segments=1),
        add_box("riser_leg_r", (0.022, 0.094, 0.048), (0.41, 0.0, 0.028), mats["steel_dark"], col, bevel=0.002, segments=1),
        add_box("riser_foot_l", (0.032, 0.102, 0.004), (-0.41, 0.0, 0.002), mats["brass"], col, bevel=0.001, segments=1),
        add_box("riser_foot_m", (0.032, 0.102, 0.004), (0.0, 0.0, 0.002), mats["brass"], col, bevel=0.001, segments=1),
        add_box("riser_foot_r", (0.032, 0.102, 0.004), (0.41, 0.0, 0.002), mats["brass"], col, bevel=0.001, segments=1),
    ]
    return join_parts(parts, "Vitrine_Riser_Tier", col, ground_z=True)


def _archive_box(prefix, w, d, h, loc, body_mat, lid_mat, mats, col):
    x, y, z = loc
    lid_h = 0.028
    parts = [
        add_box(f"{prefix}_body", (w, d, h - 0.006), (x, y, z + (h - 0.006) * 0.5), body_mat, col, bevel=0.003, segments=2),
        add_box(f"{prefix}_lid", (w + 0.010, d + 0.010, lid_h), (x, y, z + h - lid_h * 0.42), lid_mat, col, bevel=0.003, segments=2),
        # Front brass card holder frame
        add_box(f"{prefix}_holder", (0.072, 0.006, 0.030), (x, y - d * 0.5 - 0.002, z + h * 0.46), mats["brass"], col, bevel=0.001, segments=1),
        add_box(f"{prefix}_card", (0.060, 0.004, 0.020), (x, y - d * 0.5 - 0.0045, z + h * 0.46), mats["cream"], col),
    ]
    return parts


def build_reserved_tier_decor(mats, col):
    """Tasteful closed linen/taupe archival boxes + angled brass 'Reserviert · Neue Akten' plaque."""
    parts = []
    parts.extend(_archive_box("arch_left", 0.24, 0.175, 0.112, (-0.255, 0.020, 0.0), mats["box_linen"], mats["box_taupe"], mats, col))
    parts.extend(_archive_box("arch_right_bot", 0.25, 0.175, 0.088, (0.255, 0.024, 0.0), mats["box_taupe"], mats["box_linen"], mats, col))
    parts.extend(_archive_box("arch_right_top", 0.20, 0.150, 0.066, (0.252, 0.026, 0.088), mats["box_linen"], mats["box_taupe"], mats, col))
    # Subtle brass bookend/box in center-back
    parts.extend(_archive_box("arch_mid", 0.20, 0.155, 0.092, (0.0, 0.036, 0.0), mats["box_linen"], mats["box_linen"], mats, col))

    # Front-center angled brass plaque stand: "Reserviert · Neue Akten" (legible across the room)
    tilt = math.radians(-20.0)
    parts.append(add_box("res_stand_base", (0.23, 0.052, 0.010), (0.0, -0.072, 0.005), mats["walnut"], col, bevel=0.002, segments=1))
    parts.append(add_box("res_plaque_back", (0.285, 0.007, 0.072), (0.0, -0.072, 0.041), mats["brass"], col, rot=(tilt, 0.0, 0.0), bevel=0.0015, segments=1))
    parts.append(add_label_quad("res_plaque_face", 0.276, 0.068, (0.0, -0.0762, 0.0428), mats["lbl_reserved"], col, rot=(tilt, 0.0, 0.0)))
    return join_parts(parts, "Reserved_Tier_Decor", col, ground_z=True)


def build_fallback_lootbox(mats, col):
    """Stylized slightly open gold-and-violet mini lootbox chest for future worlds (7-24)."""
    w, d, bh = 0.098, 0.076, 0.054
    parts = [
        # Lower chest body
        add_box("lb_body", (w, d, bh), (0.0, 0.0, bh * 0.5), mats["purple_loot"], col, bevel=0.005, segments=2),
        # Golden interior glow core peeking out
        add_box("lb_glow", (w - 0.018, d - 0.018, 0.012), (0.0, 0.0, bh - 0.002), mats["loot_glow"], col),
        # Gold bands around lower body
        add_box("lb_band_l", (0.010, d + 0.006, bh + 0.002), (-0.032, 0.0, bh * 0.5), mats["gold_chrome"], col, bevel=0.0015),
        add_box("lb_band_r", (0.010, d + 0.006, bh + 0.002), (0.032, 0.0, bh * 0.5), mats["gold_chrome"], col, bevel=0.0015),
        add_box("lb_rim", (w + 0.008, d + 0.008, 0.008), (0.0, 0.0, bh - 0.002), mats["gold_chrome"], col, bevel=0.0015),
        # Front diamond-ish brass clasp
        add_box("lb_lock", (0.022, 0.012, 0.024), (0.0, -d * 0.5 - 0.004, bh * 0.72), mats["gold_chrome"], col, bevel=0.002),
        add_box("lb_keyhole", (0.006, 0.004, 0.009), (0.0, -d * 0.5 - 0.009, bh * 0.72), mats["piano_black"], col),
        # Lid hinged open backward ~32 deg around back top edge (0, +d/2, bh)
        add_box("lb_lid", (w + 0.002, d + 0.002, 0.032), (0.0, 0.014, bh + 0.030), mats["purple_loot"], col, rot=(math.radians(-32.0), 0.0, 0.0), bevel=0.008, segments=2),
        add_box("lb_lid_band_l", (0.010, d + 0.008, 0.035), (-0.032, 0.014, bh + 0.030), mats["gold_chrome"], col, rot=(math.radians(-32.0), 0.0, 0.0), bevel=0.0015),
        add_box("lb_lid_band_r", (0.010, d + 0.008, 0.035), (0.032, 0.014, bh + 0.030), mats["gold_chrome"], col, rot=(math.radians(-32.0), 0.0, 0.0), bevel=0.0015),
        # Floating little golden sparkle diamonds peeking above opening
        add_box("lb_gem1", (0.014, 0.014, 0.014), (-0.014, -0.008, bh + 0.028), mats["loot_glow"], col, rot=(0.78, 0.52, 0.35)),
        add_box("lb_gem2", (0.010, 0.010, 0.010), (0.016, -0.010, bh + 0.034), mats["portal_cyan"], col, rot=(0.45, 0.78, 0.25)),
    ]
    return join_parts(parts, "Fallback_Lootbox", col, ground_z=True, target_height=0.118)
