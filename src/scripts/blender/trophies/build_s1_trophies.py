"""Season I hero 3D figurines (Tier 0): AKTE 00, AKTE 01, AKTE 02 & gold-chrome MECHA-TAUBE 4700."""

import math

from .materials_and_labels import (
    add_box,
    add_cyl,
    add_label_cyl_wrap,
    add_label_quad,
    add_sphere,
    add_torus,
    add_tube,
    join_parts,
)


def build_trophy_akte_00(mats, col):
    """Mini-Herr-Niemand: burgundy bathrobe vinyl figurine, sunglasses, messy hair, slippers & coffee-to-go."""
    parts = [
        # Blue cozy slippers
        add_sphere("hn_slip_l", 0.017, (-0.019, -0.008, 0.010), mats["slipper_blue"], col, scale=(0.82, 1.42, 0.58), segs=12, rings=8),
        add_sphere("hn_slip_r", 0.017, (0.019, -0.008, 0.010), mats["slipper_blue"], col, scale=(0.82, 1.42, 0.58), segs=12, rings=8),
        # Lower robe skirt flaring down slightly
        add_cyl("hn_robe_low", 0.044, 0.034, 0.068, (0.0, 0.0, 0.048), mats["burgundy"], col, segs=18, bevel=0.003),
        # Upper chunky vinyl torso
        add_cyl("hn_robe_top", 0.036, 0.029, 0.042, (0.0, 0.0, 0.095), mats["burgundy"], col, segs=18, bevel=0.004),
        # Cream robe lapel / collar V-neck facing -Y
        add_box("hn_lapel_l", (0.011, 0.010, 0.044), (-0.013, -0.028, 0.097), mats["cream"], col, rot=(0.08, 0.0, -0.26), bevel=0.002),
        add_box("hn_lapel_r", (0.011, 0.010, 0.044), (0.013, -0.028, 0.097), mats["cream"], col, rot=(0.08, 0.0, 0.26), bevel=0.002),
        add_box("hn_shirt_v", (0.016, 0.008, 0.030), (0.0, -0.029, 0.100), mats["white_gloss"], col, bevel=0.002),
        # Cream robe belt + hanging knot ends
        add_torus("hn_belt", 0.035, 0.0055, (0.0, 0.0, 0.072), mats["cream"], col, major_seg=20, minor_seg=8),
        add_box("hn_knot", (0.014, 0.010, 0.012), (0.002, -0.039, 0.071), mats["cream"], col, bevel=0.002),
        add_box("hn_tail_l", (0.008, 0.005, 0.026), (-0.005, -0.040, 0.056), mats["cream"], col, rot=(0.06, 0.0, 0.16), bevel=0.001),
        add_box("hn_tail_r", (0.008, 0.005, 0.028), (0.007, -0.040, 0.055), mats["cream"], col, rot=(0.06, 0.0, -0.18), bevel=0.001),
        # Left arm casually down in pocket pose
        add_tube("hn_arm_l", [(-0.034, 0.0, 0.104), (-0.048, -0.004, 0.082), (-0.042, -0.016, 0.064)], [0.012, 0.011, 0.010], mats["burgundy"], col, segs=10),
        add_sphere("hn_hand_l", 0.010, (-0.040, -0.020, 0.062), mats["skin"], col, segs=10, rings=8),
        # Right arm raised holding coffee-to-go cup
        add_tube("hn_arm_r", [(0.034, 0.0, 0.104), (0.050, -0.012, 0.094), (0.048, -0.030, 0.096)], [0.012, 0.011, 0.010], mats["burgundy"], col, segs=10),
        add_sphere("hn_hand_r", 0.0105, (0.048, -0.035, 0.097), mats["skin"], col, segs=10, rings=8),
        # Coffee-to-go cup with kraft sleeve & black lid
        add_cyl("hn_cup", 0.010, 0.0135, 0.030, (0.050, -0.040, 0.105), mats["white_gloss"], col, segs=14, bevel=0.001),
        add_cyl("hn_cup_sleeve", 0.0112, 0.0126, 0.012, (0.050, -0.040, 0.104), mats["kraft"], col, segs=14),
        add_cyl("hn_cup_lid", 0.0145, 0.0135, 0.0055, (0.050, -0.040, 0.122), mats["gloss_black"], col, segs=14, bevel=0.001),
        # Big stylized Pixar/vinyl head + ears + button nose
        add_sphere("hn_head", 0.031, (0.0, 0.0, 0.144), mats["skin"], col, scale=(0.98, 0.94, 1.06), segs=18, rings=12),
        add_sphere("hn_ear_l", 0.0075, (-0.029, 0.002, 0.143), mats["skin"], col, segs=10, rings=8),
        add_sphere("hn_ear_r", 0.0075, (0.029, 0.002, 0.143), mats["skin"], col, segs=10, rings=8),
        add_sphere("hn_nose", 0.0075, (0.0, -0.030, 0.140), mats["skin"], col, scale=(0.9, 1.15, 0.9), segs=10, rings=8),
        # Iconic boxy black sunglasses
        add_box("hn_shades_l", (0.022, 0.008, 0.015), (-0.0125, -0.0285, 0.148), mats["gloss_black"], col, bevel=0.002),
        add_box("hn_shades_r", (0.022, 0.008, 0.015), (0.0125, -0.0285, 0.148), mats["gloss_black"], col, bevel=0.002),
        add_box("hn_shades_br", (0.008, 0.006, 0.005), (0.0, -0.029, 0.151), mats["gloss_black"], col),
        add_box("hn_shades_arm_l", (0.004, 0.030, 0.004), (-0.025, -0.013, 0.149), mats["gloss_black"], col),
        add_box("hn_shades_arm_r", (0.004, 0.030, 0.004), (0.025, -0.013, 0.149), mats["gloss_black"], col),
        # Messy chestnut hair tufts
        add_sphere("hn_hair_cap", 0.0315, (0.0, 0.004, 0.156), mats["hair_brown"], col, scale=(1.04, 1.0, 0.80), segs=14, rings=10),
        add_sphere("hn_tuft_1", 0.014, (-0.016, -0.012, 0.172), mats["hair_brown"], col, scale=(1.2, 0.9, 0.8), rot=(0.2, -0.4, 0.3), segs=10, rings=8),
        add_sphere("hn_tuft_2", 0.015, (0.006, -0.015, 0.176), mats["hair_brown"], col, scale=(1.1, 0.95, 0.85), rot=(-0.2, 0.35, -0.2), segs=10, rings=8),
        add_sphere("hn_tuft_3", 0.013, (0.020, -0.004, 0.169), mats["hair_brown"], col, scale=(1.2, 0.85, 0.75), rot=(0.15, 0.65, -0.3), segs=10, rings=8),
        add_sphere("hn_tuft_4", 0.012, (-0.022, 0.010, 0.166), mats["hair_brown"], col, scale=(1.0, 1.0, 0.85), segs=10, rings=8),
    ]
    return join_parts(parts, "Trophy_akte_00", col, ground_z=True, target_height=0.168)


def build_trophy_akte_01(mats, col):
    """Aluminum travel suitcase plastered with colorful German stickers + cheeky Mini-Taube 47 wearing sunglasses."""
    parts = [
        # Suitcase rubber feet
        add_box("sc_foot_1", (0.016, 0.016, 0.006), (-0.036, -0.016, 0.003), mats["rubber_black"], col),
        add_box("sc_foot_2", (0.016, 0.016, 0.006), (0.036, -0.016, 0.003), mats["rubber_black"], col),
        add_box("sc_foot_3", (0.016, 0.016, 0.006), (-0.036, 0.016, 0.003), mats["rubber_black"], col),
        add_box("sc_foot_4", (0.016, 0.016, 0.006), (0.036, 0.016, 0.003), mats["rubber_black"], col),
        # Main aluminum shell
        add_box("sc_body", (0.108, 0.048, 0.076), (0.0, 0.0, 0.044), mats["alu"], col, bevel=0.006, segments=2),
        # Crisp sticker-covered front & back labels
        add_label_quad("sc_lbl_front", 0.098, 0.068, (0.0, -0.0246, 0.044), mats["lbl_suitcase"], col),
        add_label_quad("sc_lbl_back", 0.098, 0.068, (0.0, 0.0246, 0.044), mats["lbl_suitcase"], col, rot=(0.0, 0.0, math.pi)),
        # Cognac leather corner protectors
        add_box("sc_corner_bl", (0.018, 0.052, 0.018), (-0.048, 0.0, 0.013), mats["leather_cognac"], col, bevel=0.003),
        add_box("sc_corner_br", (0.018, 0.052, 0.018), (0.048, 0.0, 0.013), mats["leather_cognac"], col, bevel=0.003),
        add_box("sc_corner_tl", (0.018, 0.052, 0.018), (-0.048, 0.0, 0.075), mats["leather_cognac"], col, bevel=0.003),
        add_box("sc_corner_tr", (0.018, 0.052, 0.018), (0.048, 0.0, 0.075), mats["leather_cognac"], col, bevel=0.003),
        # Brass latches & carry handle
        add_box("sc_latch_l", (0.014, 0.016, 0.010), (-0.026, -0.022, 0.083), mats["brass"], col, bevel=0.0015),
        add_box("sc_latch_r", (0.014, 0.016, 0.010), (0.026, -0.022, 0.083), mats["brass"], col, bevel=0.0015),
        add_tube("sc_handle", [(-0.022, 0.004, 0.081), (-0.020, 0.004, 0.098), (0.020, 0.004, 0.098), (0.022, 0.004, 0.081)], 0.0045, mats["leather_cognac"], col, segs=8),
        # Plump Pixar Mini-Taube 47 perched proudly on top-right
        add_sphere("pg_body", 0.026, (0.006, 0.0, 0.114), mats["pigeon_grey"], col, scale=(0.92, 1.18, 0.96), rot=(0.24, 0.0, -0.18), segs=16, rings=10),
        add_sphere("pg_wing_l", 0.020, (-0.017, 0.004, 0.114), mats["pigeon_wing"], col, scale=(0.45, 1.15, 0.72), rot=(0.2, -0.25, -0.1), segs=12, rings=8),
        add_sphere("pg_wing_r", 0.020, (0.028, 0.004, 0.114), mats["pigeon_wing"], col, scale=(0.45, 1.15, 0.72), rot=(0.2, 0.25, 0.1), segs=12, rings=8),
        add_box("pg_tail", (0.022, 0.032, 0.008), (0.008, 0.032, 0.104), mats["pigeon_wing"], col, rot=(0.22, 0.0, -0.16), bevel=0.002),
        # Iridescent turquoise neck ring + head
        add_torus("pg_neck", 0.0155, 0.0065, (0.002, -0.012, 0.134), mats["pigeon_neck"], col, rot=(0.15, 0.0, 0.0), major_seg=18, minor_seg=8),
        add_sphere("pg_head", 0.0185, (0.001, -0.015, 0.150), mats["pigeon_grey"], col, scale=(0.94, 1.0, 1.04), segs=14, rings=10),
        # Orange beak + tiny feet clutching suitcase top
        add_cyl("pg_beak", 0.0065, 0.0012, 0.019, (-0.001, -0.038, 0.148), mats["orange_beak"], col, rot=(math.pi * 0.54, 0.0, 0.0), segs=10),
        add_cyl("pg_leg_l", 0.0028, 0.0028, 0.018, (-0.004, -0.002, 0.090), mats["orange_beak"], col, segs=8),
        add_cyl("pg_leg_r", 0.0028, 0.0028, 0.018, (0.014, -0.002, 0.090), mats["orange_beak"], col, segs=8),
        add_box("pg_foot_l", (0.012, 0.016, 0.004), (-0.004, -0.006, 0.083), mats["orange_beak"], col, bevel=0.001),
        add_box("pg_foot_r", (0.012, 0.016, 0.004), (0.014, -0.006, 0.083), mats["orange_beak"], col, bevel=0.001),
        # Cool mini black sunglasses
        add_box("pg_shades", (0.028, 0.008, 0.010), (0.001, -0.031, 0.153), mats["gloss_black"], col, bevel=0.002),
    ]
    return join_parts(parts, "Trophy_akte_01", col, ground_z=True, target_height=0.172)


def build_trophy_akte_02(mats, col):
    """Yellow time-travel thermos inside glowing gold-cyan portal ring + ∞ waiting ticket."""
    tilt = math.radians(-14.0)
    parts = [
        # Subtle steel anchor ring at bottom supporting the portal ring cleanly on the pedestal
        add_cyl("th_stand", 0.034, 0.030, 0.009, (-0.008, 0.0, 0.0045), mats["steel_dark"], col, segs=20, bevel=0.001),
        # Tilted yellow enamel thermos flask
        add_cyl("th_foot", 0.025, 0.026, 0.014, (-0.012, 0.0, 0.030), mats["rubber_black"], col, rot=(0.0, tilt, 0.0), segs=22, bevel=0.002),
        add_cyl("th_body", 0.026, 0.026, 0.092, (-0.024, 0.0, 0.081), mats["yellow_enamel"], col, rot=(0.0, tilt, 0.0), segs=24),
        # Warning triangle + ZEITREISE wrap centered toward -Y
        add_label_cyl_wrap("th_lbl", 0.0266, 0.056, (-0.024, 0.0, 0.082), mats["lbl_thermos"], col, rot=(0.0, tilt, 0.0), segs=24, arc_rad=math.pi * 1.15),
        # Shoulder + brushed steel cup lid
        add_cyl("th_shoulder", 0.026, 0.019, 0.018, (-0.037, 0.0, 0.132), mats["yellow_enamel"], col, rot=(0.0, tilt, 0.0), segs=22, bevel=0.002),
        add_cyl("th_cap", 0.020, 0.018, 0.026, (-0.042, 0.0, 0.152), mats["silver_chrome"], col, rot=(0.0, tilt, 0.0), segs=22, bevel=0.003),
        # Diagonal dual-layer gold & cyan glowing portal ring around thermos
        add_torus("th_portal_outer", 0.058, 0.0055, (-0.016, 0.002, 0.086), mats["gold_chrome"], col, rot=(math.radians(66.0), math.radians(-22.0), math.radians(16.0)), major_seg=32, minor_seg=10),
        add_torus("th_portal_inner", 0.051, 0.0035, (-0.016, 0.002, 0.086), mats["portal_cyan"], col, rot=(math.radians(66.0), math.radians(-22.0), math.radians(16.0)), major_seg=32, minor_seg=8),
        # Portal sparks attached cleanly onto outer ring radius
        add_box("th_spark_1", (0.011, 0.011, 0.011), (-0.062, -0.012, 0.118), mats["portal_cyan"], col, rot=(0.5, 0.7, 0.3)),
        add_box("th_spark_2", (0.009, 0.009, 0.009), (0.032, -0.014, 0.122), mats["gold_chrome"], col, rot=(0.7, 0.2, 0.6)),
        # ∞ waiting ticket propped neatly at bottom-right
        add_box("th_ticket_base", (0.032, 0.022, 0.008), (0.038, -0.014, 0.004), mats["brass"], col, bevel=0.001),
        add_box("th_ticket_back", (0.044, 0.003, 0.064), (0.038, -0.015, 0.036), mats["cream"], col, rot=(math.radians(-14.0), math.radians(6.0), math.radians(12.0)), bevel=0.0005),
        add_label_quad("th_ticket_face", 0.042, 0.062, (0.037, -0.018, 0.036), mats["lbl_wartemarke"], col, rot=(math.radians(-14.0), math.radians(6.0), math.radians(12.0))),
    ]
    return join_parts(parts, "Trophy_akte_02", col, ground_z=True, target_height=0.176)


def build_trophy_mecha_taube(mats, col):
    """Grand gold-chrome MECHA-TAUBE 4700 with armored spread wings, laser visor & chest reactor."""
    parts = [
        # Dark armored perch block
        add_box("mt_perch", (0.072, 0.056, 0.016), (0.0, 0.0, 0.008), mats["steel_dark"], col, bevel=0.003, segments=2),
        # Articulated steel/gold talon legs
        add_cyl("mt_leg_l", 0.007, 0.009, 0.046, (-0.018, -0.002, 0.038), mats["steel_dark"], col, rot=(0.08, -0.10, 0.0), segs=10),
        add_cyl("mt_leg_r", 0.007, 0.009, 0.046, (0.018, -0.002, 0.038), mats["steel_dark"], col, rot=(0.08, 0.10, 0.0), segs=10),
        add_box("mt_claw_l", (0.022, 0.030, 0.009), (-0.018, -0.012, 0.019), mats["gold_chrome"], col, bevel=0.002),
        add_box("mt_claw_r", (0.022, 0.030, 0.009), (0.018, -0.012, 0.019), mats["gold_chrome"], col, bevel=0.002),
        # Broad armored golden chest & core torso
        add_sphere("mt_torso", 0.044, (0.0, 0.006, 0.096), mats["gold_chrome"], col, scale=(0.98, 1.18, 1.08), rot=(0.24, 0.0, 0.0), segs=18, rings=12),
        add_box("mt_chest_plate", (0.058, 0.038, 0.058), (0.0, -0.026, 0.104), mats["gold_chrome"], col, rot=(0.20, 0.0, 0.0), bevel=0.006, segments=2),
        # Glowing red circular chest reactor
        add_cyl("mt_react_rim", 0.018, 0.018, 0.010, (0.0, -0.046, 0.106), mats["steel_dark"], col, rot=(math.pi * 0.5 + 0.2, 0.0, 0.0), segs=18, bevel=0.001),
        add_cyl("mt_react_core", 0.012, 0.012, 0.012, (0.0, -0.048, 0.106), mats["laser_red"], col, rot=(math.pi * 0.5 + 0.2, 0.0, 0.0), segs=16),
        # Shoulder pauldrons
        add_sphere("mt_pauldron_l", 0.022, (-0.044, -0.002, 0.124), mats["gold_chrome"], col, scale=(1.0, 1.15, 0.85), segs=12, rings=8),
        add_sphere("mt_pauldron_r", 0.022, (0.044, -0.002, 0.124), mats["gold_chrome"], col, scale=(1.0, 1.15, 0.85), segs=12, rings=8),
        # Layered armored spread wings (heroic angled pigeon silhouette)
        add_box("mt_wing_l1", (0.076, 0.018, 0.042), (-0.068, 0.012, 0.132), mats["gold_chrome"], col, rot=(0.14, 0.24, -0.18), bevel=0.003),
        add_box("mt_wing_l2", (0.068, 0.012, 0.024), (-0.100, 0.022, 0.144), mats["gold_matte"], col, rot=(0.16, 0.36, -0.24), bevel=0.0025),
        add_box("mt_wing_l3", (0.058, 0.010, 0.016), (-0.090, 0.024, 0.114), mats["steel_dark"], col, rot=(0.14, 0.16, -0.18), bevel=0.002),
        add_box("mt_wing_r1", (0.076, 0.018, 0.042), (0.068, 0.012, 0.132), mats["gold_chrome"], col, rot=(0.14, -0.24, 0.18), bevel=0.003),
        add_box("mt_wing_r2", (0.068, 0.012, 0.024), (0.100, 0.022, 0.144), mats["gold_matte"], col, rot=(0.16, -0.36, 0.24), bevel=0.0025),
        add_box("mt_wing_r3", (0.058, 0.010, 0.016), (0.090, 0.024, 0.114), mats["steel_dark"], col, rot=(0.14, -0.16, 0.18), bevel=0.002),
        # Armored fan tail at back (+Y)
        add_box("mt_tail_mid", (0.032, 0.058, 0.010), (0.0, 0.054, 0.072), mats["gold_chrome"], col, rot=(-0.28, 0.0, 0.0), bevel=0.002),
        add_box("mt_tail_l", (0.022, 0.050, 0.008), (-0.022, 0.050, 0.074), mats["steel_dark"], col, rot=(-0.28, 0.16, -0.32), bevel=0.002),
        add_box("mt_tail_r", (0.022, 0.050, 0.008), (0.022, 0.050, 0.074), mats["steel_dark"], col, rot=(-0.28, -0.16, 0.32), bevel=0.002),
        # Sculpted mecha pigeon neck + armored head + crest antenna
        add_cyl("mt_neck", 0.026, 0.021, 0.034, (0.0, -0.014, 0.144), mats["steel_dark"], col, rot=(0.16, 0.0, 0.0), segs=14),
        add_sphere("mt_head", 0.026, (0.0, -0.020, 0.172), mats["gold_chrome"], col, scale=(0.98, 1.15, 1.02), segs=16, rings=10),
        add_box("mt_helmet_crest", (0.010, 0.038, 0.020), (0.0, -0.010, 0.194), mats["gold_matte"], col, rot=(-0.25, 0.0, 0.0), bevel=0.002),
        # Continuous glowing red laser visor wrapping across front
        add_box("mt_visor", (0.048, 0.016, 0.012), (0.0, -0.043, 0.175), mats["laser_red"], col, bevel=0.002),
        # Sharp gold mecha beak clearly projecting beneath visor
        add_cyl("mt_beak", 0.011, 0.0015, 0.036, (0.0, -0.056, 0.160), mats["gold_chrome"], col, rot=(math.pi * 0.56, 0.0, 0.0), segs=6),
    ]
    return join_parts(parts, "Trophy_mecha_taube", col, ground_z=True, target_height=0.208)
