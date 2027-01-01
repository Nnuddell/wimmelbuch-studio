"""Blender 5.3 Pixar-PBR material suite with cached Poly Haven CC0 PBR maps & botanical alpha foliage (v3)."""

import math
import os
import bpy
import numpy as np


def _set_input(bsdf, names, value):
    if isinstance(names, str):
        names = (names,)
    for n in names:
        sock = bsdf.inputs.get(n)
        if sock is not None:
            sock.default_value = value
            return sock
    return None


def _new_material(name):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (600, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (220, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def _bsdf_of(mat):
    for n in mat.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            return n
    return None


def make_simple_pbr(
    name,
    color=(0.8, 0.8, 0.8, 1.0),
    roughness=0.5,
    metallic=0.0,
    specular=0.5,
    coat=0.0,
    coat_rough=0.1,
    sheen=0.0,
    sheen_rough=0.45,
    sheen_tint=None,
    subsurface=0.0,
    subsurface_scale=0.02,
    emission_color=None,
    emission_strength=0.0,
    alpha=1.0,
    noise_scale=24.0,
    bump_strength=0.0,
    color_var=0.0,
    color_b=None,
):
    if len(color) == 3:
        color = (color[0], color[1], color[2], 1.0)
    mat = _new_material(name)
    nt = mat.node_tree
    bsdf = _bsdf_of(mat)
    _set_input(bsdf, "Base Color", color)
    _set_input(bsdf, "Roughness", roughness)
    _set_input(bsdf, "Metallic", metallic)
    _set_input(bsdf, ("Specular IOR Level", "Specular"), specular)
    if coat > 0.0:
        _set_input(bsdf, ("Coat Weight", "Clearcoat"), coat)
        _set_input(bsdf, ("Coat Roughness", "Clearcoat Roughness"), coat_rough)
    if sheen > 0.0:
        _set_input(bsdf, ("Sheen Weight", "Sheen"), sheen)
        _set_input(bsdf, "Sheen Roughness", sheen_rough)
        if sheen_tint is not None:
            if len(sheen_tint) == 3:
                sheen_tint = (*sheen_tint, 1.0)
            sock = bsdf.inputs.get("Sheen Tint")
            if sock is not None:
                if hasattr(sock.default_value, "__len__"):
                    sock.default_value = sheen_tint
                else:
                    sock.default_value = 0.65
    if subsurface > 0.0:
        _set_input(bsdf, ("Subsurface Weight", "Subsurface"), subsurface)
        _set_input(bsdf, "Subsurface Scale", subsurface_scale)
    if emission_color is not None and emission_strength > 0.0:
        if len(emission_color) == 3:
            emission_color = (*emission_color, 1.0)
        _set_input(bsdf, ("Emission Color", "Emission"), emission_color)
        _set_input(bsdf, "Emission Strength", emission_strength)
    if alpha < 1.0:
        _set_input(bsdf, "Alpha", alpha)
        if hasattr(mat, "blend_method"):
            try:
                mat.blend_method = "BLEND"
            except Exception:
                pass
        # Fix Principled BSDF alpha in Cycles: ensure Transparent mix doesn't turn opaque glossy white
        if name in ("Mat_Steam", "Mat_ClearAcrylic"):
            out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
            tr = nt.nodes.new("ShaderNodeBsdfTransparent")
            tr.location = (220, 220)
            ms = nt.nodes.new("ShaderNodeMixShader")
            ms.location = (440, 80)
            ms.inputs["Fac"].default_value = alpha
            _set_input(bsdf, "Alpha", 1.0)
            nt.links.new(tr.outputs["BSDF"], ms.inputs[1])
            nt.links.new(bsdf.outputs["BSDF"], ms.inputs[2])
            nt.links.new(ms.outputs["Shader"], out.inputs["Surface"])

    if bump_strength > 0.0 or color_var > 0.0:
        tex_coord = nt.nodes.new("ShaderNodeTexCoord")
        tex_coord.location = (-720, 0)
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.location = (-460, 0)
        noise.inputs["Scale"].default_value = noise_scale
        noise.inputs["Detail"].default_value = 6.0
        noise.inputs["Roughness"].default_value = 0.58
        nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])

        if color_var > 0.0:
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.location = (-120, 120)
            mix.inputs["Factor"].default_value = color_var
            c2 = color_b if color_b is not None else (
                max(0.0, color[0] * 0.78),
                max(0.0, color[1] * 0.78),
                max(0.0, color[2] * 0.78),
                1.0,
            )
            if len(c2) == 3:
                c2 = (*c2, 1.0)
            mix.inputs["A"].default_value = color
            mix.inputs["B"].default_value = c2
            ramp = nt.nodes.new("ShaderNodeValToRGB")
            ramp.location = (-280, 160)
            ramp.color_ramp.elements[0].position = 0.25
            ramp.color_ramp.elements[1].position = 0.78
            nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
            nt.links.new(ramp.outputs["Color"], mix.inputs["Factor"])
            nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])

        if bump_strength > 0.0:
            bump = nt.nodes.new("ShaderNodeBump")
            bump.location = (-80, -180)
            bump.inputs["Strength"].default_value = bump_strength
            bump.inputs["Distance"].default_value = 0.01
            nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
            nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def _np_to_image(name, rgba, colorspace="sRGB"):
    old = bpy.data.images.get(name)
    if old is not None:
        return old
    h, w, _ = rgba.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=True, float_buffer=False)
    img.colorspace_settings.name = colorspace
    flipped = np.flipud(np.clip(rgba, 0.0, 1.0)).astype(np.float32)
    img.pixels.foreach_set(flipped.ravel())
    img.update()
    img.pack()
    return img


def _tileable_fbm(size, freqs, seed=7):
    rng = np.random.default_rng(seed)
    yy, xx = np.meshgrid(
        np.linspace(0.0, 1.0, size, endpoint=False),
        np.linspace(0.0, 1.0, size, endpoint=False),
        indexing="ij",
    )
    out = np.zeros((size, size), dtype=np.float32)
    w_sum = 0.0
    for f, amp in freqs:
        g = rng.random((f, f)).astype(np.float32)
        gy = yy * f
        gx = xx * f
        y0 = np.floor(gy).astype(np.int32) % f
        x0 = np.floor(gx).astype(np.int32) % f
        y1 = (y0 + 1) % f
        x1 = (x0 + 1) % f
        fy = gy - np.floor(gy)
        fx = gx - np.floor(gx)
        sy = fy * fy * (3.0 - 2.0 * fy)
        sx = fx * fx * (3.0 - 2.0 * fx)
        top = g[y0, x0] * (1.0 - sx) + g[y0, x1] * sx
        bot = g[y1, x0] * (1.0 - sx) + g[y1, x1] * sx
        out += (top * (1.0 - sy) + bot * sy) * amp
        w_sum += amp
    return out / max(w_sum, 1e-6)


def _dist_to_segment(px, py, x0, y0, x1, y1):
    vx = x1 - x0
    vy = y1 - y0
    l2 = max(vx * vx + vy * vy, 1e-9)
    t = np.clip(((px - x0) * vx + (py - y0) * vy) / l2, 0.0, 1.0)
    dx = px - (x0 + t * vx)
    dy = py - (y0 + t * vy)
    return np.sqrt(dx * dx + dy * dy)


_GLYPHS = {
    "H": [((0.1, 0.0), (0.1, 1.0)), ((0.9, 0.0), (0.9, 1.0)), ((0.1, 0.5), (0.9, 0.5))],
    "E": [((0.12, 0.0), (0.12, 1.0)), ((0.12, 0.0), (0.88, 0.0)), ((0.12, 0.5), (0.76, 0.5)), ((0.12, 1.0), (0.88, 1.0))],
    "R": [((0.12, 0.0), (0.12, 1.0)), ((0.12, 0.0), (0.72, 0.0)), ((0.72, 0.0), (0.88, 0.14)), ((0.88, 0.14), (0.88, 0.36)), ((0.88, 0.36), (0.72, 0.5)), ((0.72, 0.5), (0.12, 0.5)), ((0.52, 0.5), (0.9, 1.0))],
    "N": [((0.1, 0.0), (0.1, 1.0)), ((0.1, 0.0), (0.9, 1.0)), ((0.9, 0.0), (0.9, 1.0))],
    "I": [((0.5, 0.0), (0.5, 1.0)), ((0.22, 0.0), (0.78, 0.0)), ((0.22, 1.0), (0.78, 1.0))],
    "M": [((0.06, 0.0), (0.06, 1.0)), ((0.06, 0.0), (0.5, 0.62)), ((0.5, 0.62), (0.94, 0.0)), ((0.94, 0.0), (0.94, 1.0))],
    "A": [((0.06, 1.0), (0.5, 0.0)), ((0.5, 0.0), (0.94, 1.0)), ((0.24, 0.66), (0.76, 0.66))],
    "D": [((0.12, 0.0), (0.12, 1.0)), ((0.12, 0.0), (0.64, 0.0)), ((0.64, 0.0), (0.9, 0.24)), ((0.9, 0.24), (0.9, 0.76)), ((0.9, 0.76), (0.64, 1.0)), ((0.64, 1.0), (0.12, 1.0))],
    "K": [((0.14, 0.0), (0.14, 1.0)), ((0.88, 0.0), (0.18, 0.52)), ((0.28, 0.45), (0.90, 1.0))],
    "W": [((0.05, 0.0), (0.24, 1.0)), ((0.24, 1.0), (0.50, 0.36)), ((0.50, 0.36), (0.76, 1.0)), ((0.76, 1.0), (0.95, 0.0))],
    "O": [((0.24, 0.0), (0.76, 0.0)), ((0.76, 0.0), (0.92, 0.24)), ((0.92, 0.24), (0.92, 0.76)), ((0.92, 0.76), (0.76, 1.0)), ((0.76, 1.0), (0.24, 1.0)), ((0.24, 1.0), (0.08, 0.76)), ((0.08, 0.76), (0.08, 0.24)), ((0.08, 0.24), (0.24, 0.0))],
    "C": [((0.86, 0.16), (0.68, 0.0)), ((0.68, 0.0), (0.28, 0.0)), ((0.28, 0.0), (0.10, 0.26)), ((0.10, 0.26), (0.10, 0.74)), ((0.10, 0.74), (0.28, 1.0)), ((0.28, 1.0), (0.68, 1.0)), ((0.68, 1.0), (0.86, 0.84))],
    "!": [((0.5, 0.0), (0.5, 0.68)), ((0.5, 0.90), (0.5, 0.98))],
    "4": [((0.72, 0.0), (0.72, 1.0)), ((0.72, 0.0), (0.10, 0.68)), ((0.10, 0.68), (0.92, 0.68))],
    "7": [((0.12, 0.0), (0.88, 0.0)), ((0.88, 0.0), (0.34, 1.0))],
    "1": [((0.52, 0.0), (0.52, 1.0)), ((0.24, 0.22), (0.52, 0.0)), ((0.22, 1.0), (0.82, 1.0))],
    "2": [((0.14, 0.22), (0.30, 0.0)), ((0.30, 0.0), (0.72, 0.0)), ((0.72, 0.0), (0.88, 0.22)), ((0.88, 0.22), (0.88, 0.42)), ((0.88, 0.42), (0.12, 1.0)), ((0.12, 1.0), (0.90, 1.0))],
    "T": [((0.08, 0.0), (0.92, 0.0)), ((0.5, 0.0), (0.5, 1.0))],
    " ": [],
}


def _draw_text_mask(h, w, text, x_center, y_center, char_w, char_h, spacing, stroke_px):
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    mask = np.zeros((h, w), dtype=np.float32)
    total_w = len(text) * char_w + max(0, len(text) - 1) * spacing
    cur_x = x_center - total_w * 0.5
    top_y = y_center - char_h * 0.5
    for ch in text:
        segs = _GLYPHS.get(ch.upper(), [])
        for (ax, ay), (bx, by) in segs:
            d = _dist_to_segment(
                xx, yy,
                cur_x + ax * char_w, top_y + ay * char_h,
                cur_x + bx * char_w, top_y + by * char_h,
            )
            hit = np.clip((stroke_px + 0.7 - d) / 1.4, 0.0, 1.0)
            mask = np.maximum(mask, hit)
        cur_x += char_w + spacing
    return mask


def build_herringbone_oak_material(name="Mat_HerringboneOak"):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    size = 1024
    yy, xx = np.meshgrid(
        np.linspace(0.0, 1.0, size, endpoint=False),
        np.linspace(0.0, 1.0, size, endpoint=False),
        indexing="ij",
    )
    n_rep = 6.0
    u = (xx + yy) * n_rep
    v = (xx - yy + 1.0) * n_rep
    plank_ratio = 4.0
    iu = np.floor(u).astype(np.int32)
    iv = np.floor(v).astype(np.int32)
    parity = (iu + iv) & 1

    su = np.where(parity == 0, u, v)
    sv = np.where(parity == 0, v, u)
    cell_a = np.floor(su).astype(np.int32)
    cell_b = np.floor(sv * plank_ratio).astype(np.int32)
    fa = su - np.floor(su)
    fb = sv * plank_ratio - np.floor(sv * plank_ratio)
    seam_mask = np.clip(np.minimum(np.minimum(fa, 1.0 - fa) / 0.018, np.minimum(fb, 1.0 - fb) / 0.055), 0.0, 1.0)

    pid = ((cell_a * 73856093) ^ (cell_b * 19349663) ^ (parity * 83492791)) & 0xFFFF
    tone = pid.astype(np.float32) / 65535.0
    grain_noise = _tileable_fbm(size, [(8, 0.45), (16, 0.3), (32, 0.15), (64, 0.1)], seed=13)
    ring = np.sin((sv * 34.0 + grain_noise * 4.6 + tone * 6.0) * math.pi) * 0.5 + 0.5
    fine = np.sin((sv * 95.0 + grain_noise * 7.5) * math.pi) * 0.5 + 0.5
    grain = 0.65 * ring + 0.35 * fine

    col_light = np.array([0.74, 0.56, 0.36], dtype=np.float32)
    col_mid = np.array([0.59, 0.41, 0.24], dtype=np.float32)
    col_dark = np.array([0.42, 0.27, 0.15], dtype=np.float32)
    rgb = np.zeros((size, size, 3), dtype=np.float32)
    for c in range(3):
        base = col_mid[c] + (tone - 0.5) * (col_light[c] - col_dark[c]) * 0.55
        rgb[:, :, c] = np.clip((base + (grain - 0.5) * 0.12) * (0.58 + 0.42 * seam_mask), 0.0, 1.0)

    rgba = np.ones((size, size, 4), dtype=np.float32)
    rgba[:, :, :3] = rgb
    img_col = _np_to_image("Tex_HerringboneOak_Col", rgba, colorspace="sRGB")

    rough_arr = np.clip(0.28 + 0.16 * (1.0 - grain) + 0.18 * (1.0 - seam_mask), 0.18, 0.72)
    rough_rgba = np.ones((size, size, 4), dtype=np.float32)
    rough_rgba[:, :, 0] = rough_rgba[:, :, 1] = rough_rgba[:, :, 2] = rough_arr
    img_rough = _np_to_image("Tex_HerringboneOak_Rough", rough_rgba, colorspace="Non-Color")

    h_map = np.clip(seam_mask * 0.8 + grain * 0.2, 0.0, 1.0)
    h_rgba = np.ones((size, size, 4), dtype=np.float32)
    h_rgba[:, :, 0] = h_rgba[:, :, 1] = h_rgba[:, :, 2] = h_map
    img_bump = _np_to_image("Tex_HerringboneOak_Bump", h_rgba, colorspace="Non-Color")

    mat = _new_material(name)
    nt = mat.node_tree
    bsdf = _bsdf_of(mat)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    tc.location = (-900, 0)
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.location = (-700, 0)
    mp.inputs["Scale"].default_value = (0.48, 0.48, 0.48)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])

    tex_c = nt.nodes.new("ShaderNodeTexImage")
    tex_c.image = img_col
    tex_c.location = (-400, 220)
    nt.links.new(mp.outputs["Vector"], tex_c.inputs["Vector"])
    nt.links.new(tex_c.outputs["Color"], bsdf.inputs["Base Color"])

    tex_r = nt.nodes.new("ShaderNodeTexImage")
    tex_r.image = img_rough
    tex_r.location = (-400, -40)
    nt.links.new(mp.outputs["Vector"], tex_r.inputs["Vector"])
    nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])

    tex_b = nt.nodes.new("ShaderNodeTexImage")
    tex_b.image = img_bump
    tex_b.location = (-400, -320)
    nt.links.new(mp.outputs["Vector"], tex_b.inputs["Vector"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.location = (-100, -260)
    bump.inputs["Strength"].default_value = 0.22
    bump.inputs["Distance"].default_value = 0.008
    nt.links.new(tex_b.outputs["Color"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    _set_input(bsdf, ("Coat Weight", "Clearcoat"), 0.25)
    _set_input(bsdf, ("Coat Roughness", "Clearcoat Roughness"), 0.24)
    return mat


def build_terrazzo_hall_material(name="Mat_TerrazzoHall"):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    size = 512
    fbm = _tileable_fbm(size, [(6, 0.5), (14, 0.3), (32, 0.2)], seed=41)
    rgba = np.ones((size, size, 4), dtype=np.float32)
    rgba[:, :, 0] = np.clip(0.69 + (fbm - 0.5) * 0.10, 0.54, 0.80)
    rgba[:, :, 1] = np.clip(0.65 + (fbm - 0.5) * 0.10, 0.50, 0.76)
    rgba[:, :, 2] = np.clip(0.59 + (fbm - 0.5) * 0.09, 0.45, 0.70)

    # Subtle terrazzo mineral flecks
    rng = np.random.default_rng(77)
    yy, xx = np.mgrid[0:size, 0:size]
    palette = [
        np.array([0.48, 0.35, 0.26]),
        np.array([0.36, 0.38, 0.37]),
        np.array([0.80, 0.74, 0.64]),
        np.array([0.56, 0.29, 0.22]),
    ]
    for _ in range(380):
        cx = int(rng.integers(0, size))
        cy = int(rng.integers(0, size))
        r = float(rng.uniform(2.0, 6.5))
        col = palette[int(rng.integers(0, len(palette)))]
        y0, y1 = max(0, int(cy - r)), min(size, int(cy + r + 1))
        x0, x1 = max(0, int(cx - r)), min(size, int(cx + r + 1))
        mask = (xx[y0:y1, x0:x1] - cx) ** 2 + (yy[y0:y1, x0:x1] - cy) ** 2 <= r * r
        patch = rgba[y0:y1, x0:x1, :3]
        patch[mask] = col

    # Subtle tile grid seams
    grid = (xx % 128 < 2) | (yy % 128 < 2)
    rgba[grid, :3] *= 0.74

    img = _np_to_image("Tex_TerrazzoHall", rgba, colorspace="sRGB")
    mat = _new_material(name)
    nt = mat.node_tree
    bsdf = _bsdf_of(mat)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (0.7, 0.7, 0.7)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(mp.outputs["Vector"], tex.inputs["Vector"])
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    _set_input(bsdf, "Roughness", 0.42)
    _set_input(bsdf, ("Coat Weight", "Clearcoat"), 0.16)
    return mat


def build_nameplate_material(name="Mat_BrassNameplate"):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    h, w = 256, 768
    rgba = np.ones((h, w, 4), dtype=np.float32)
    streak = np.tile(_tileable_fbm(256, [(16, 0.5), (64, 0.35), (128, 0.15)], seed=21), (1, 3))
    rgba[:, :, 0] = np.clip(0.82 + (streak - 0.5) * 0.12, 0.65, 0.94)
    rgba[:, :, 1] = np.clip(0.64 + (streak - 0.5) * 0.10, 0.48, 0.78)
    rgba[:, :, 2] = np.clip(0.26 + (streak - 0.5) * 0.06, 0.16, 0.38)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    border = (xx < 14) | (xx > w - 14) | (yy < 14) | (yy > h - 14)
    rgba[border, :3] *= 0.48
    for sx, sy in [(48, 48), (w - 48, 48), (48, h - 48), (w - 48, h - 48)]:
        rgba[np.sqrt((xx - sx) ** 2 + (yy - sy) ** 2) < 11, :3] = np.array([0.36, 0.27, 0.12], dtype=np.float32)
    txt = _draw_text_mask(h, w, "HERR NIEMAND", w * 0.5, h * 0.52, char_w=42, char_h=88, spacing=12, stroke_px=6.2)
    ink = np.array([0.11, 0.08, 0.05], dtype=np.float32)
    for c in range(3):
        rgba[:, :, c] = rgba[:, :, c] * (1.0 - txt) + ink[c] * txt
    img = _np_to_image("Tex_BrassNameplate", rgba, colorspace="sRGB")
    mat = _new_material(name)
    nt = mat.node_tree
    bsdf = _bsdf_of(mat)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.extension = "CLIP"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    _set_input(bsdf, "Metallic", 0.85)
    _set_input(bsdf, "Roughness", 0.28)
    return mat


def build_kehrwoche_note_material(name="Mat_KehrwocheNote"):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    h, w = 512, 384
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.array([0.97, 0.94, 0.84], dtype=np.float32)
    # Urgent red header strip
    rgba[:88, :, :3] = np.array([0.74, 0.14, 0.14], dtype=np.float32)
    # Decorative fake handwritten lines below headline
    for ly in (230, 278, 326, 374, 422):
        rgba[ly:ly + 9, 44:w - 44 - (ly % 60), :3] = np.array([0.28, 0.26, 0.23], dtype=np.float32)
    txt = _draw_text_mask(h, w, "KEHRWOCHE!", w * 0.5, 158, char_w=24, char_h=54, spacing=7, stroke_px=4.2)
    ink = np.array([0.14, 0.10, 0.08], dtype=np.float32)
    for c in range(3):
        rgba[:, :, c] = rgba[:, :, c] * (1.0 - txt) + ink[c] * txt
    img = _np_to_image("Tex_KehrwocheNote", rgba, colorspace="sRGB")
    mat = _new_material(name)
    nt = mat.node_tree
    bsdf = _bsdf_of(mat)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.extension = "CLIP"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    _set_input(bsdf, "Roughness", 0.86)
    return mat


def build_wartemarke_material(name="Mat_Wartemarke"):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    h, w = 320, 448
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.array([0.96, 0.90, 0.72], dtype=np.float32)
    rgba[:56, :, :3] = np.array([0.18, 0.28, 0.42], dtype=np.float32)
    txt = _draw_text_mask(h, w, "4712", w * 0.5, 194, char_w=64, char_h=126, spacing=18, stroke_px=9.0)
    ink = np.array([0.10, 0.10, 0.12], dtype=np.float32)
    for c in range(3):
        rgba[:, :, c] = rgba[:, :, c] * (1.0 - txt) + ink[c] * txt
    img = _np_to_image("Tex_Wartemarke", rgba, colorspace="sRGB")
    mat = _new_material(name)
    nt = mat.node_tree
    bsdf = _bsdf_of(mat)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.extension = "CLIP"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    _set_input(bsdf, "Roughness", 0.84)
    return mat


def build_vinyl_cover_material(name, col_a, col_b, seed=1):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    size = 256
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    rgba = np.ones((size, size, 4), dtype=np.float32)
    for c in range(3):
        rgba[:, :, c] = col_a[c] * (1.0 - yy) + col_b[c] * yy
    # Retro geometric vinyl art
    r = np.sqrt((xx - 0.5) ** 2 + (yy - 0.56) ** 2)
    circle = r < (0.26 + 0.04 * (seed % 2))
    rgba[circle, :3] = np.array([0.96, 0.82, 0.42], dtype=np.float32) if seed % 2 == 0 else np.array([0.94, 0.90, 0.84], dtype=np.float32)
    band = (yy > 0.12) & (yy < 0.19)
    rgba[band, :3] = np.array([0.12, 0.12, 0.14], dtype=np.float32)
    img = _np_to_image("Tex_" + name, rgba, colorspace="sRGB")
    mat = _new_material(name)
    nt = mat.node_tree
    bsdf = _bsdf_of(mat)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.extension = "CLIP"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    _set_input(bsdf, "Roughness", 0.42)
    _set_input(bsdf, ("Coat Weight", "Clearcoat"), 0.20)
    return mat


def build_window_glass_material(name="Mat_WindowGlass"):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = _new_material(name)
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (640, 0)
    transp = nt.nodes.new("ShaderNodeBsdfTransparent")
    transp.location = (-40, 120)
    transp.inputs["Color"].default_value = (0.98, 0.99, 1.0, 1.0)
    gloss = nt.nodes.new("ShaderNodeBsdfGlossy")
    gloss.location = (-40, -100)
    gloss.inputs["Color"].default_value = (0.94, 0.97, 1.0, 1.0)
    gloss.inputs["Roughness"].default_value = 0.04
    lw = nt.nodes.new("ShaderNodeLayerWeight")
    lw.location = (-260, 260)
    lw.inputs["Blend"].default_value = 0.14
    mix = nt.nodes.new("ShaderNodeMixShader")
    mix.location = (200, 0)
    nt.links.new(lw.outputs["Fresnel"], mix.inputs["Fac"])
    nt.links.new(transp.outputs["BSDF"], mix.inputs[1])
    nt.links.new(gloss.outputs["BSDF"], mix.inputs[2])

    # Architectural glass bypass: shadow & diffuse bounce rays pass 100% freely in Cycles
    lp = nt.nodes.new("ShaderNodeLightPath")
    lp.location = (-40, 380)
    math_bypass = nt.nodes.new("ShaderNodeMath")
    math_bypass.operation = "MAXIMUM"
    math_bypass.location = (200, 320)
    nt.links.new(lp.outputs["Is Shadow Ray"], math_bypass.inputs[0])
    nt.links.new(lp.outputs["Is Diffuse Ray"], math_bypass.inputs[1])
    transp_bypass = nt.nodes.new("ShaderNodeBsdfTransparent")
    transp_bypass.location = (200, 180)
    transp_bypass.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    mix_bypass = nt.nodes.new("ShaderNodeMixShader")
    mix_bypass.location = (430, 80)
    nt.links.new(math_bypass.outputs["Value"], mix_bypass.inputs["Fac"])
    nt.links.new(mix.outputs["Shader"], mix_bypass.inputs[1])
    nt.links.new(transp_bypass.outputs["BSDF"], mix_bypass.inputs[2])
    nt.links.new(mix_bypass.outputs["Shader"], out.inputs["Surface"])
    mat["hub3d_window_glass"] = True
    return mat


def build_clock_face_material(name="Mat_ClockFace"):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    size = 512
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    cx = cy = size * 0.5
    dx = (xx - cx) / (size * 0.5)
    dy = (yy - cy) / (size * 0.5)
    r = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)
    rgba = np.ones((size, size, 4), dtype=np.float32)
    rgba[:, :, :3] = np.array([0.96, 0.93, 0.87], dtype=np.float32)
    ring_outer = (r > 0.89) & (r < 0.93)
    rgba[ring_outer, :3] = np.array([0.22, 0.18, 0.14], dtype=np.float32)
    ring_inner = (r > 0.83) & (r < 0.845)
    rgba[ring_inner, :3] = np.array([0.52, 0.42, 0.24], dtype=np.float32)
    # 12 crisp hour markers + 60 subtle minute ticks
    for k in range(12):
        ta = (k / 12.0) * 2.0 * math.pi - math.pi * 0.5
        da = np.abs(np.arctan2(np.sin(ang - ta), np.cos(ang - ta)))
        major = (k % 3 == 0)
        half_w = 0.036 if major else 0.020
        r_lo = 0.68 if major else 0.72
        mask = (da < half_w) & (r > r_lo) & (r < 0.84)
        rgba[mask, :3] = np.array([0.12, 0.11, 0.10], dtype=np.float32)
    center = r < 0.045
    rgba[center, :3] = np.array([0.62, 0.46, 0.18], dtype=np.float32)
    img = _np_to_image("Tex_ClockFace", rgba, colorspace="sRGB")
    mat = _new_material(name)
    nt = mat.node_tree
    bsdf = _bsdf_of(mat)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.extension = "EXTEND"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    _set_input(bsdf, "Roughness", 0.72)
    return mat


def build_gauge_face_material(name="Mat_GaugeFace"):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    size = 128
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    dx = (xx - size * 0.5) / (size * 0.5)
    dy = (yy - size * 0.5) / (size * 0.5)
    r = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)
    rgba = np.ones((size, size, 4), dtype=np.float32)
    rgba[:, :, :3] = np.array([0.96, 0.94, 0.90], dtype=np.float32)
    arc = (r > 0.62) & (r < 0.74) & (dy < 0.35)
    rgba[arc, :3] = np.array([0.15, 0.16, 0.18], dtype=np.float32)
    green_zone = arc & (ang > -0.6) & (ang < 0.4)
    rgba[green_zone, :3] = np.array([0.18, 0.62, 0.34], dtype=np.float32)
    needle = (np.abs(np.arctan2(np.sin(ang + 0.35), np.cos(ang + 0.35))) < 0.08) & (r < 0.70)
    rgba[needle, :3] = np.array([0.78, 0.14, 0.12], dtype=np.float32)
    rgba[r < 0.12, :3] = np.array([0.12, 0.12, 0.14], dtype=np.float32)
    img = _np_to_image("Tex_GaugeFace", rgba, colorspace="sRGB")
    mat = _new_material(name)
    nt = mat.node_tree
    bsdf = _bsdf_of(mat)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.extension = "EXTEND"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    _set_input(bsdf, "Roughness", 0.25)
    _set_input(bsdf, ("Coat Weight", "Clearcoat"), 0.85)
    return mat


def build_thermos_label_material(name="Mat_ThermosWarning"):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    h, w = 512, 512
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.array([0.96, 0.77, 0.09], dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cx, cy = 256.0, 268.0
    p0, p1, p2 = (cx, cy - 104.0), (cx - 110.0, cy + 84.0), (cx + 110.0, cy + 84.0)

    def _sign(ax, ay, bx, by, px, py):
        return (px - bx) * (ay - by) - (ax - bx) * (py - by)

    inside = (_sign(*p0, *p1, xx, yy) >= 0) & (_sign(*p1, *p2, xx, yy) >= 0) & (_sign(*p2, *p0, xx, yy) >= 0)
    d_edge = np.minimum(_dist_to_segment(xx, yy, *p0, *p1), np.minimum(_dist_to_segment(xx, yy, *p1, *p2), _dist_to_segment(xx, yy, *p2, *p0)))
    rgba[inside | (d_edge < 22.0), :3] = np.array([0.08, 0.08, 0.09], dtype=np.float32)
    rgba[inside | (d_edge < 15.0), :3] = np.array([0.82, 0.14, 0.12], dtype=np.float32)
    rgba[inside & (d_edge > 16.0), :3] = np.array([0.97, 0.96, 0.93], dtype=np.float32)
    stem = _dist_to_segment(xx, yy, cx, cy - 42.0, cx, cy + 28.0) < 12.5
    dot = np.sqrt((xx - cx) ** 2 + (yy - (cy + 58.0)) ** 2) < 12.5
    rgba[stem | dot, :3] = np.array([0.07, 0.07, 0.08], dtype=np.float32)

    img = _np_to_image("Tex_ThermosWarning", rgba, colorspace="sRGB")
    mat = _new_material(name)
    nt = mat.node_tree
    bsdf = _bsdf_of(mat)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    _set_input(bsdf, "Metallic", 0.25)
    _set_input(bsdf, "Roughness", 0.22)
    _set_input(bsdf, ("Coat Weight", "Clearcoat"), 0.55)
    _set_input(bsdf, ("Coat Roughness", "Clearcoat Roughness"), 0.12)
    return mat


def build_lootbox_q_material(name="Mat_LootboxQ"):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    h, w = 512, 512
    rgba = np.ones((h, w, 4), dtype=np.float32)
    noise = _tileable_fbm(512, [(12, 0.5), (28, 0.35), (64, 0.15)], seed=31)
    rgba[:, :, 0] = np.clip(0.92 + (noise - 0.5) * 0.12, 0.72, 1.0)
    rgba[:, :, 1] = np.clip(0.67 + (noise - 0.5) * 0.10, 0.48, 0.84)
    rgba[:, :, 2] = np.clip(0.14 + (noise - 0.5) * 0.06, 0.06, 0.26)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    rgba[(xx < 26) | (xx > w - 26) | (yy < 26) | (yy > h - 26), :3] *= 0.62
    cx, cy = 256.0, 210.0
    r = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2)
    ang = np.arctan2(yy - cy, xx - cx)
    q_mask = (
        ((np.abs(r - 78.0) < 23.0) & ~((ang > 0.65) & (ang < 2.65)))
        | (_dist_to_segment(xx, yy, cx + 62.0, cy + 50.0, cx, cy + 96.0) < 22.0)
        | (_dist_to_segment(xx, yy, cx, cy + 96.0, cx, cy + 132.0) < 22.0)
        | (np.sqrt((xx - cx) ** 2 + (yy - (cy + 188.0)) ** 2) < 25.0)
    )
    q_shadow = (
        ((np.abs(np.sqrt((xx - cx - 8.0) ** 2 + (yy - cy - 8.0) ** 2) - 78.0) < 24.0)
         & ~((np.arctan2(yy - cy - 8.0, xx - cx - 8.0) > 0.65) & (np.arctan2(yy - cy - 8.0, xx - cx - 8.0) < 2.65)))
        | (_dist_to_segment(xx, yy, cx + 70.0, cy + 58.0, cx + 8.0, cy + 104.0) < 24.0)
        | (_dist_to_segment(xx, yy, cx + 8.0, cy + 104.0, cx + 8.0, cy + 140.0) < 24.0)
        | (np.sqrt((xx - cx - 8.0) ** 2 + (yy - (cy + 196.0)) ** 2) < 26.0)
    )
    rgba[q_shadow, :3] = np.array([0.36, 0.19, 0.04], dtype=np.float32)
    rgba[q_mask, :3] = np.array([1.0, 0.97, 0.86], dtype=np.float32)
    img = _np_to_image("Tex_LootboxQ", rgba, colorspace="sRGB")
    mat = _new_material(name)
    nt = mat.node_tree
    bsdf = _bsdf_of(mat)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    _set_input(bsdf, "Metallic", 0.78)
    _set_input(bsdf, "Roughness", 0.24)
    _set_input(bsdf, ("Coat Weight", "Clearcoat"), 0.45)
    return mat


def build_image_plane_material(name, image_path, roughness=0.42):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = _new_material(name)
    nt = mat.node_tree
    bsdf = _bsdf_of(mat)
    _set_input(bsdf, "Roughness", roughness)
    _set_input(bsdf, ("Specular IOR Level", "Specular"), 0.32)
    if image_path and os.path.isfile(image_path):
        img = bpy.data.images.load(image_path, check_existing=True)
        img.pack()
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        tex.extension = "CLIP"
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        _set_input(bsdf, "Base Color", (0.72, 0.70, 0.68, 1.0))
    return mat


def _load_packed_image(path, colorspace="sRGB"):
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = colorspace
    try:
        if not img.packed_file:
            img.pack()
    except Exception:
        pass
    return img


def build_polyhaven_pbr_material(
    name,
    tex_paths,
    uv_scale=(1.0, 1.0, 1.0),
    tint=None,
    tint_mode="LUMINANCE_RAMP",
    tint_fac=0.92,
    ramp_lo=0.78,
    ramp_hi=1.12,
    roughness_scale=1.0,
    normal_strength=0.60,
    coat=0.0,
    coat_rough=0.20,
    sheen=0.0,
    sheen_rough=0.48,
    sheen_tint=None,
    subsurface=0.0,
    subsurface_scale=0.016,
    translucent_mix=0.0,
):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = _new_material(name)
    nt = mat.node_tree
    bsdf = _bsdf_of(mat)
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")

    tc = nt.nodes.new("ShaderNodeTexCoord")
    tc.location = (-1080, 0)
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.location = (-860, 0)
    mp.inputs["Scale"].default_value = uv_scale
    nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])

    tex_c = nt.nodes.new("ShaderNodeTexImage")
    tex_c.location = (-560, 260)
    tex_c.image = _load_packed_image(tex_paths["diff"], colorspace="sRGB")
    nt.links.new(mp.outputs["Vector"], tex_c.inputs["Vector"])

    color_sock = tex_c.outputs["Color"]
    if tint is not None:
        if tint_mode == "LUMINANCE_RAMP":
            bw = nt.nodes.new("ShaderNodeRGBToBW")
            bw.location = (-320, 320)
            nt.links.new(tex_c.outputs["Color"], bw.inputs["Color"])
            ramp = nt.nodes.new("ShaderNodeValToRGB")
            ramp.location = (-180, 380)
            ramp.color_ramp.elements[0].position = 0.0
            ramp.color_ramp.elements[0].color = (tint[0] * ramp_lo, tint[1] * ramp_lo, tint[2] * ramp_lo, 1.0)
            ramp.color_ramp.elements[1].position = 1.0
            ramp.color_ramp.elements[1].color = (min(1.0, tint[0] * ramp_hi), min(1.0, tint[1] * ramp_hi), min(1.0, tint[2] * ramp_hi), 1.0)
            nt.links.new(bw.outputs["Val"], ramp.inputs["Fac"])
            if tint_fac >= 0.99:
                color_sock = ramp.outputs["Color"]
            else:
                mix = nt.nodes.new("ShaderNodeMix")
                mix.data_type = "RGBA"
                mix.location = (20, 260)
                mix.inputs["Factor"].default_value = tint_fac
                nt.links.new(tex_c.outputs["Color"], mix.inputs["A"])
                nt.links.new(ramp.outputs["Color"], mix.inputs["B"])
                color_sock = mix.outputs["Result"]
        else:
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.location = (-120, 240)
            mix.inputs["Factor"].default_value = tint_fac
            mix.inputs["B"].default_value = (tint[0], tint[1], tint[2], 1.0)
            nt.links.new(tex_c.outputs["Color"], mix.inputs["A"])
            color_sock = mix.outputs["Result"]
    nt.links.new(color_sock, bsdf.inputs["Base Color"])

    if "rough" in tex_paths:
        tex_r = nt.nodes.new("ShaderNodeTexImage")
        tex_r.location = (-560, -20)
        tex_r.image = _load_packed_image(tex_paths["rough"], colorspace="Non-Color")
        nt.links.new(mp.outputs["Vector"], tex_r.inputs["Vector"])
        if abs(roughness_scale - 1.0) > 0.01:
            math_n = nt.nodes.new("ShaderNodeMath")
            math_n.operation = "MULTIPLY"
            math_n.use_clamp = True
            math_n.location = (-220, -20)
            math_n.inputs[1].default_value = roughness_scale
            nt.links.new(tex_r.outputs["Color"], math_n.inputs[0])
            nt.links.new(math_n.outputs["Value"], bsdf.inputs["Roughness"])
        else:
            nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])

    if "nor_gl" in tex_paths and normal_strength > 0.0:
        tex_n = nt.nodes.new("ShaderNodeTexImage")
        tex_n.location = (-560, -320)
        tex_n.image = _load_packed_image(tex_paths["nor_gl"], colorspace="Non-Color")
        nt.links.new(mp.outputs["Vector"], tex_n.inputs["Vector"])
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.location = (-180, -300)
        nmap.inputs["Strength"].default_value = normal_strength
        nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    if coat > 0.0:
        _set_input(bsdf, ("Coat Weight", "Clearcoat"), coat)
        _set_input(bsdf, ("Coat Roughness", "Clearcoat Roughness"), coat_rough)
    if sheen > 0.0:
        _set_input(bsdf, ("Sheen Weight", "Sheen"), sheen)
        _set_input(bsdf, "Sheen Roughness", sheen_rough)
        if sheen_tint is not None:
            sock = bsdf.inputs.get("Sheen Tint")
            if sock is not None:
                sock.default_value = (*sheen_tint[:3], 1.0) if hasattr(sock.default_value, "__len__") else 0.7
    if subsurface > 0.0:
        _set_input(bsdf, ("Subsurface Weight", "Subsurface"), subsurface)
        _set_input(bsdf, "Subsurface Scale", subsurface_scale)

    if translucent_mix > 0.0:
        trans = nt.nodes.new("ShaderNodeBsdfTranslucent")
        trans.location = (220, -240)
        nt.links.new(color_sock, trans.inputs["Color"])
        mix_s = nt.nodes.new("ShaderNodeMixShader")
        mix_s.location = (460, 0)
        mix_s.inputs["Fac"].default_value = translucent_mix
        nt.links.new(bsdf.outputs["BSDF"], mix_s.inputs[1])
        nt.links.new(trans.outputs["BSDF"], mix_s.inputs[2])
        nt.links.new(mix_s.outputs["Shader"], out.inputs["Surface"])

    return mat


def build_cannabis_leaf_alpha_material(name="Mat_LeafCannabisAlpha", image_path=None):
    """Crisp Cycles alpha-cutout botanical cannabis leaf shader with translucent backlit glow & vein bump."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    if not image_path or not os.path.isfile(image_path):
        return make_simple_pbr(name, color=(0.065, 0.27, 0.052), roughness=0.38, subsurface=0.30)

    mat = _new_material(name)
    nt = mat.node_tree
    bsdf = _bsdf_of(mat)
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")

    img = _load_packed_image(image_path, colorspace="sRGB")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.location = (-520, 80)
    tex.image = img
    tex.extension = "CLIP"

    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    _set_input(bsdf, "Roughness", 0.36)
    _set_input(bsdf, ("Coat Weight", "Clearcoat"), 0.16)
    _set_input(bsdf, ("Coat Roughness", "Clearcoat Roughness"), 0.28)
    _set_input(bsdf, ("Specular IOR Level", "Specular"), 0.42)

    # Subtle vein bump derived from leaf color luminance
    bump = nt.nodes.new("ShaderNodeBump")
    bump.location = (-120, -180)
    bump.inputs["Strength"].default_value = 0.14
    bump.inputs["Distance"].default_value = 0.004
    nt.links.new(tex.outputs["Color"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    # Warm sunlight transmission through leaf blade
    trans = nt.nodes.new("ShaderNodeBsdfTranslucent")
    trans.location = (180, -240)
    nt.links.new(tex.outputs["Color"], trans.inputs["Color"])
    mix_leaf = nt.nodes.new("ShaderNodeMixShader")
    mix_leaf.location = (400, 0)
    mix_leaf.inputs["Fac"].default_value = 0.24
    nt.links.new(bsdf.outputs["BSDF"], mix_leaf.inputs[1])
    nt.links.new(trans.outputs["BSDF"], mix_leaf.inputs[2])

    # Crisp alpha cutout via Transparent BSDF
    trsp = nt.nodes.new("ShaderNodeBsdfTransparent")
    trsp.location = (400, 220)
    mix_alpha = nt.nodes.new("ShaderNodeMixShader")
    mix_alpha.location = (620, 80)
    out.location = (840, 80)
    nt.links.new(tex.outputs["Alpha"], mix_alpha.inputs["Fac"])
    nt.links.new(trsp.outputs["BSDF"], mix_alpha.inputs[1])
    nt.links.new(mix_leaf.outputs["Shader"], mix_alpha.inputs[2])
    nt.links.new(mix_alpha.outputs["Shader"], out.inputs["Surface"])
    return mat


def _find_cached_ph_tex(cache_dir, asset_id, res="1k"):
    if not cache_dir:
        return None
    d = os.path.join(cache_dir, "textures", asset_id)
    if not os.path.isdir(d):
        return None
    out = {}
    for key in ("diff", "nor_gl", "rough"):
        for ext in ("jpg", "png"):
            p = os.path.join(d, f"{asset_id}_{key}_{res}.{ext}")
            if os.path.isfile(p):
                out[key] = p
                break
    return out if "diff" in out else None


def build_wallpaper_material(
    name,
    wallpaper_tex_path,
    paper_tex_paths=None,
    uv_scale=(0.82, 0.82, 1.0),
    paper_uv_scale=(2.0, 2.0, 1.0),
    normal_strength=0.08,
    roughness_range=(0.74, 0.86),
):
    """Build a non-woven botanical wallpaper material with subtle paper-weave normal & roughness maps."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    if not wallpaper_tex_path or not os.path.isfile(wallpaper_tex_path):
        if paper_tex_paths:
            return build_polyhaven_pbr_material(
                name,
                paper_tex_paths,
                uv_scale=paper_uv_scale,
                tint=(0.48, 0.57, 0.48),
                tint_mode="LUMINANCE_RAMP",
                tint_fac=0.96,
                ramp_lo=0.90,
                ramp_hi=1.04,
                normal_strength=0.09,
            )
        return make_simple_pbr(name, color=(0.48, 0.57, 0.48), roughness=0.80)

    mat = _new_material(name)
    nt = mat.node_tree
    bsdf = _bsdf_of(mat)

    tc = nt.nodes.new("ShaderNodeTexCoord")
    tc.location = (-1080, 0)

    mp_art = nt.nodes.new("ShaderNodeMapping")
    mp_art.location = (-860, 220)
    mp_art.inputs["Scale"].default_value = uv_scale
    nt.links.new(tc.outputs["UV"], mp_art.inputs["Vector"])

    tex_art = nt.nodes.new("ShaderNodeTexImage")
    tex_art.location = (-560, 240)
    tex_art.image = _load_packed_image(wallpaper_tex_path, colorspace="sRGB")
    tex_art.extension = "REPEAT"
    nt.links.new(mp_art.outputs["Vector"], tex_art.inputs["Vector"])

    hsv = nt.nodes.new("ShaderNodeHueSaturation")
    hsv.location = (-200, 240)
    hsv.inputs["Saturation"].default_value = 0.94
    hsv.inputs["Value"].default_value = 0.94
    nt.links.new(tex_art.outputs["Color"], hsv.inputs["Color"])
    nt.links.new(hsv.outputs["Color"], bsdf.inputs["Base Color"])

    _set_input(bsdf, ("Specular IOR Level", "Specular"), 0.34)
    _set_input(bsdf, ("Sheen Weight", "Sheen"), 0.06)
    _set_input(bsdf, "Sheen Roughness", 0.65)

    has_rough_map = False
    if paper_tex_paths:
        mp_paper = nt.nodes.new("ShaderNodeMapping")
        mp_paper.location = (-860, -180)
        mp_paper.inputs["Scale"].default_value = paper_uv_scale
        nt.links.new(tc.outputs["UV"], mp_paper.inputs["Vector"])

        if "nor_gl" in paper_tex_paths and normal_strength > 0.0:
            tex_n = nt.nodes.new("ShaderNodeTexImage")
            tex_n.location = (-560, -340)
            tex_n.image = _load_packed_image(paper_tex_paths["nor_gl"], colorspace="Non-Color")
            nt.links.new(mp_paper.outputs["Vector"], tex_n.inputs["Vector"])
            nmap = nt.nodes.new("ShaderNodeNormalMap")
            nmap.location = (-180, -320)
            nmap.inputs["Strength"].default_value = normal_strength
            nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
            nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

        if "rough" in paper_tex_paths:
            tex_r = nt.nodes.new("ShaderNodeTexImage")
            tex_r.location = (-560, -60)
            tex_r.image = _load_packed_image(paper_tex_paths["rough"], colorspace="Non-Color")
            nt.links.new(mp_paper.outputs["Vector"], tex_r.inputs["Vector"])
            mr = nt.nodes.new("ShaderNodeMapRange")
            mr.location = (-180, -60)
            mr.clamp = True
            mr.inputs["From Min"].default_value = 0.0
            mr.inputs["From Max"].default_value = 1.0
            mr.inputs["To Min"].default_value = roughness_range[0]
            mr.inputs["To Max"].default_value = roughness_range[1]
            nt.links.new(tex_r.outputs["Color"], mr.inputs["Value"])
            nt.links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])
            has_rough_map = True

    if not has_rough_map:
        _set_input(bsdf, "Roughness", 0.80)

    return mat


def create_material_library(
    taube_tex_path=None,
    gallery_paths=None,
    polyhaven_cache=None,
    cannabis_leaf_tex=None,
    wallpaper_tex_path=None,
):
    gallery_paths = list(gallery_paths or [])
    linen_tex = _find_cached_ph_tex(polyhaven_cache, "rough_linen")

    def _ph(name, asset_id, fallback_fn, **kwargs):
        tp = _find_cached_ph_tex(polyhaven_cache, asset_id)
        if tp:
            return build_polyhaven_pbr_material(name, tp, **kwargs)
        return fallback_fn()

    mats = {
        "wall_cream": _ph("Mat_WallCream", "rough_linen", lambda: make_simple_pbr("Mat_WallCream", color=(0.90, 0.86, 0.80), roughness=0.84), uv_scale=(1.8, 1.8, 1.0), tint=(0.93, 0.89, 0.83), tint_mode="LUMINANCE_RAMP", tint_fac=0.96, ramp_lo=0.91, ramp_hi=1.04, normal_strength=0.09, roughness_scale=0.96),
        "wall_hall": _ph("Mat_WallHall", "rough_linen", lambda: make_simple_pbr("Mat_WallHall", color=(0.86, 0.82, 0.76), roughness=0.84), uv_scale=(1.8, 1.8, 1.0), tint=(0.89, 0.85, 0.78), tint_mode="LUMINANCE_RAMP", tint_fac=0.96, ramp_lo=0.90, ramp_hi=1.04, normal_strength=0.10, roughness_scale=0.96),
        "wall_accent_botanical": build_wallpaper_material("Mat_WallpaperBotanicalSage", wallpaper_tex_path, paper_tex_paths=linen_tex, uv_scale=(0.82, 0.82, 1.0), paper_uv_scale=(2.0, 2.0, 1.0), normal_strength=0.08),
        "wall_stair": _ph("Mat_WallStair", "white_plaster_02", lambda: make_simple_pbr("Mat_WallStair", color=(0.86, 0.81, 0.74), roughness=0.86), uv_scale=(0.55, 0.55, 1.0), tint=(0.88, 0.83, 0.76), tint_mode="LUMINANCE_RAMP", tint_fac=0.90, normal_strength=0.07),
        "wall_stair_lower": _ph("Mat_WallStairLower", "white_plaster_02", lambda: make_simple_pbr("Mat_WallStairLower", color=(0.48, 0.54, 0.46), roughness=0.60, coat=0.14), uv_scale=(0.55, 0.55, 1.0), tint=(0.44, 0.51, 0.42), tint_mode="LUMINANCE_RAMP", tint_fac=0.94, roughness_scale=0.82, coat=0.12, coat_rough=0.28, normal_strength=0.05),
        "ceiling": make_simple_pbr("Mat_Ceiling", color=(0.91, 0.88, 0.83), roughness=0.92, specular=0.18),
        "trim_white": make_simple_pbr("Mat_TrimWhite", color=(0.92, 0.90, 0.86), roughness=0.36, coat=0.18, coat_rough=0.22),
        "door_white": make_simple_pbr("Mat_DoorWhite", color=(0.93, 0.91, 0.87), roughness=0.32, coat=0.26, coat_rough=0.20, noise_scale=35.0, bump_strength=0.015),
        "floor_oak": _ph("Mat_HerringboneOak", "herringbone_parquet", lambda: build_herringbone_oak_material("Mat_HerringboneOak"), uv_scale=(0.58, 0.58, 1.0), tint=(0.96, 0.84, 0.70), tint_mode="MULTIPLY", tint_fac=0.80, normal_strength=0.45, roughness_scale=1.18, coat=0.10, coat_rough=0.38),
        "floor_terrazzo": _ph("Mat_TerrazzoHall", "terrazzo_tiles", lambda: build_terrazzo_hall_material("Mat_TerrazzoHall"), uv_scale=(0.75, 0.75, 1.0), normal_strength=0.32, coat=0.14, coat_rough=0.26),
        "oak": _ph("Mat_WarmOak", "oak_veneer_01", lambda: make_simple_pbr("Mat_WarmOak", color=(0.56, 0.37, 0.20), roughness=0.38, coat=0.22), uv_scale=(1.1, 1.1, 1.0), tint=(0.86, 0.72, 0.54), tint_mode="MULTIPLY", tint_fac=0.85, normal_strength=0.35, coat=0.18, coat_rough=0.26),
        "walnut": _ph("Mat_DarkWalnut", "natural_walnut_veneer", lambda: make_simple_pbr("Mat_DarkWalnut", color=(0.18, 0.10, 0.06), roughness=0.44, coat=0.14), uv_scale=(1.1, 1.1, 1.0), tint=(0.58, 0.44, 0.34), tint_mode="MULTIPLY", tint_fac=0.90, normal_strength=0.38, coat=0.15, coat_rough=0.28),
        "steel_black": make_simple_pbr("Mat_MatteBlackSteel", color=(0.050, 0.052, 0.058), roughness=0.36, metallic=0.78, noise_scale=60.0, bump_strength=0.025),
        "steel_brushed": make_simple_pbr("Mat_BrushedSteel", color=(0.78, 0.80, 0.82), roughness=0.22, metallic=0.94, noise_scale=85.0, bump_strength=0.025),
        "chrome_dark": make_simple_pbr("Mat_DarkChrome", color=(0.19, 0.20, 0.22), roughness=0.22, metallic=0.92),
        "brass": make_simple_pbr("Mat_Brass", color=(0.84, 0.64, 0.26), roughness=0.24, metallic=0.93),
        "mirror_glass": make_simple_pbr("Mat_MirrorGlass", color=(0.95, 0.96, 0.97), roughness=0.02, metallic=1.0),
        "clear_acrylic": make_simple_pbr("Mat_ClearAcrylic", color=(0.90, 0.95, 0.97), roughness=0.05, coat=1.0, alpha=0.22),
        "nameplate": build_nameplate_material("Mat_BrassNameplate"),
        "kehrwoche_note": build_kehrwoche_note_material("Mat_KehrwocheNote"),
        "wartemarke": build_wartemarke_material("Mat_Wartemarke"),
        "doormat_coir": make_simple_pbr("Mat_DoormatCoir", color=(0.48, 0.34, 0.19), roughness=0.98, noise_scale=160.0, bump_strength=0.36, color_var=0.22, color_b=(0.30, 0.20, 0.10)),
        "runner_rug": _ph("Mat_HallRunner", "wool_boucle", lambda: make_simple_pbr("Mat_HallRunner", color=(0.62, 0.49, 0.38), roughness=0.94, sheen=0.40), uv_scale=(1.8, 1.8, 1.0), tint=(0.62, 0.49, 0.38), tint_mode="LUMINANCE_RAMP", tint_fac=1.0, normal_strength=0.75, sheen=0.35),
        "runner_band": make_simple_pbr("Mat_RunnerBand", color=(0.24, 0.17, 0.13), roughness=0.94, sheen=0.28, noise_scale=110.0, bump_strength=0.18),
        "emerald_velvet": _ph("Mat_EmeraldVelvet", "velour_velvet", lambda: make_simple_pbr("Mat_EmeraldVelvet", color=(0.024, 0.145, 0.098), roughness=0.78, sheen=0.95), uv_scale=(2.4, 2.4, 1.0), tint=(0.024, 0.145, 0.098), tint_mode="LUMINANCE_RAMP", tint_fac=1.0, ramp_lo=0.55, ramp_hi=1.22, normal_strength=0.65, sheen=0.95, sheen_rough=0.42, sheen_tint=(0.18, 0.50, 0.36)),
        "emerald_velvet_dark": _ph("Mat_EmeraldVelvetDark", "velour_velvet", lambda: make_simple_pbr("Mat_EmeraldVelvetDark", color=(0.018, 0.11, 0.075), roughness=0.80, sheen=0.85), uv_scale=(2.4, 2.4, 1.0), tint=(0.018, 0.11, 0.075), tint_mode="LUMINANCE_RAMP", tint_fac=1.0, ramp_lo=0.55, ramp_hi=1.18, normal_strength=0.65, sheen=0.85, sheen_rough=0.46, sheen_tint=(0.16, 0.45, 0.32)),
        "boucle_oat": _ph("Mat_BoucleOat", "wool_boucle", lambda: make_simple_pbr("Mat_BoucleOat", color=(0.91, 0.86, 0.78), roughness=0.92, sheen=0.82, noise_scale=140.0, bump_strength=0.30), uv_scale=(2.8, 2.8, 1.0), tint=(0.91, 0.86, 0.78), tint_mode="LUMINANCE_RAMP", tint_fac=0.98, ramp_lo=0.78, ramp_hi=1.06, normal_strength=0.92, roughness_scale=1.02, sheen=0.85, sheen_rough=0.62, sheen_tint=(0.98, 0.95, 0.89)),
        "boucle_oat_piping": _ph("Mat_BoucleOatPiping", "wool_boucle", lambda: make_simple_pbr("Mat_BoucleOatPiping", color=(0.82, 0.76, 0.68), roughness=0.92, sheen=0.75, noise_scale=140.0, bump_strength=0.28), uv_scale=(3.2, 3.2, 1.0), tint=(0.82, 0.76, 0.68), tint_mode="LUMINANCE_RAMP", tint_fac=0.98, ramp_lo=0.76, ramp_hi=1.04, normal_strength=0.85, roughness_scale=1.02, sheen=0.75, sheen_rough=0.62, sheen_tint=(0.95, 0.91, 0.84)),
        "cognac_leather": _ph("Mat_CognacLeather", "brown_leather", lambda: make_simple_pbr("Mat_CognacLeather", color=(0.46, 0.20, 0.08), roughness=0.38, coat=0.24), uv_scale=(1.8, 1.8, 1.0), tint=(0.85, 0.54, 0.34), tint_mode="MULTIPLY", tint_fac=0.88, normal_strength=0.45, coat=0.20, coat_rough=0.26),
        "mustard_pillow": make_simple_pbr("Mat_MustardPillow", color=(0.76, 0.50, 0.10), roughness=0.84, sheen=0.68, sheen_rough=0.52, sheen_tint=(0.95, 0.78, 0.38), noise_scale=90.0, bump_strength=0.14),
        "knit_throw": _ph("Mat_KnitThrow", "knitted_fleece", lambda: make_simple_pbr("Mat_KnitThrow", color=(0.90, 0.85, 0.76), roughness=0.92, sheen=0.55), uv_scale=(2.8, 2.8, 1.0), tint=(0.90, 0.85, 0.76), tint_mode="LUMINANCE_RAMP", tint_fac=1.0, normal_strength=0.85, sheen=0.50, sheen_rough=0.60),
        "knit_throw_emerald": _ph("Mat_KnitThrowEmerald", "knitted_fleece", lambda: make_simple_pbr("Mat_KnitThrowEmerald", color=(0.055, 0.185, 0.125), roughness=0.92, sheen=0.68), uv_scale=(3.2, 3.2, 1.0), tint=(0.055, 0.185, 0.125), tint_mode="LUMINANCE_RAMP", tint_fac=1.0, ramp_lo=0.58, ramp_hi=1.18, normal_strength=0.92, sheen=0.68, sheen_rough=0.55, sheen_tint=(0.18, 0.44, 0.30)),
        "rug_cream": _ph("Mat_WovenRug", "wool_boucle", lambda: make_simple_pbr("Mat_WovenRug", color=(0.70, 0.63, 0.53), roughness=0.94, sheen=0.38), uv_scale=(1.4, 1.4, 1.0), tint=(0.70, 0.63, 0.53), tint_mode="LUMINANCE_RAMP", tint_fac=1.0, ramp_lo=0.82, ramp_hi=1.08, normal_strength=0.80, sheen=0.38, sheen_rough=0.62),
        "rug_trim": make_simple_pbr("Mat_RugTrim", color=(0.56, 0.44, 0.32), roughness=0.92, noise_scale=85.0, bump_strength=0.18),
        "curtain_linen": _ph("Mat_CurtainLinen", "rough_linen", lambda: make_simple_pbr("Mat_CurtainLinen", color=(0.92, 0.88, 0.80), roughness=0.88, subsurface=0.14), uv_scale=(2.2, 2.2, 1.0), tint=(0.92, 0.88, 0.80), tint_mode="LUMINANCE_RAMP", tint_fac=1.0, normal_strength=0.45, sheen=0.35, translucent_mix=0.28),
        "ceramic_cream": make_simple_pbr("Mat_CeramicCream", color=(0.90, 0.86, 0.79), roughness=0.24, coat=0.58, coat_rough=0.14, noise_scale=30.0, bump_strength=0.02),
        "ceramic_sage": make_simple_pbr("Mat_CeramicSage", color=(0.45, 0.55, 0.44), roughness=0.30, coat=0.42, coat_rough=0.18),
        "terracotta": make_simple_pbr("Mat_Terracotta", color=(0.64, 0.27, 0.14), roughness=0.78, specular=0.22, noise_scale=42.0, bump_strength=0.10, color_var=0.16, color_b=(0.48, 0.19, 0.09)),
        "wicker": make_simple_pbr("Mat_WickerBasket", color=(0.55, 0.39, 0.22), roughness=0.82, noise_scale=52.0, bump_strength=0.26, color_var=0.22, color_b=(0.35, 0.23, 0.11)),
        "soil": make_simple_pbr("Mat_PottingSoil", color=(0.08, 0.05, 0.03), roughness=0.96, noise_scale=90.0, bump_strength=0.34),
        "leaf_monstera": make_simple_pbr("Mat_LeafMonstera", color=(0.035, 0.19, 0.055), roughness=0.30, coat=0.38, coat_rough=0.22, subsurface=0.22, subsurface_scale=0.018, noise_scale=28.0, bump_strength=0.05, color_var=0.18, color_b=(0.018, 0.11, 0.032)),
        "leaf_fig": make_simple_pbr("Mat_LeafFig", color=(0.032, 0.16, 0.042), roughness=0.28, coat=0.45, coat_rough=0.20, subsurface=0.18, subsurface_scale=0.016, noise_scale=24.0, bump_strength=0.06),
        "leaf_cannabis": build_cannabis_leaf_alpha_material("Mat_LeafCannabisAlpha", cannabis_leaf_tex),
        "leaf_pothos": make_simple_pbr("Mat_LeafPothos", color=(0.065, 0.26, 0.058), roughness=0.30, coat=0.34, coat_rough=0.22, subsurface=0.22, subsurface_scale=0.015, color_var=0.28, color_b=(0.22, 0.36, 0.08), noise_scale=20.0),
        "leaf_snake": make_simple_pbr("Mat_LeafSnake", color=(0.055, 0.21, 0.072), roughness=0.34, subsurface=0.14, color_var=0.34, color_b=(0.26, 0.36, 0.11), noise_scale=16.0, bump_strength=0.04),
        "leaf_calathea": make_simple_pbr("Mat_LeafCalathea", color=(0.055, 0.20, 0.075), roughness=0.34, subsurface=0.20, color_var=0.36, color_b=(0.18, 0.35, 0.14), noise_scale=22.0),
        "stem_green": make_simple_pbr("Mat_StemGreen", color=(0.12, 0.28, 0.09), roughness=0.56, subsurface=0.18),
        "wood_trunk": make_simple_pbr("Mat_WoodTrunk", color=(0.24, 0.16, 0.09), roughness=0.82, noise_scale=44.0, bump_strength=0.16),
        "coffee_dark": make_simple_pbr("Mat_CoffeeLiquid", color=(0.08, 0.04, 0.018), roughness=0.08, coat=0.95, coat_rough=0.04),
        "steam": make_simple_pbr("Mat_Steam", color=(0.98, 0.96, 0.92), roughness=0.9, emission_color=(1.0, 0.94, 0.84), emission_strength=0.40, alpha=0.14),
        "lamp_glow": make_simple_pbr("Mat_LampGlow", color=(1.0, 0.88, 0.64), roughness=0.4, emission_color=(1.0, 0.78, 0.44), emission_strength=7.5),
        "opal_glass": make_simple_pbr("Mat_OpalGlass", color=(1.0, 0.93, 0.78), roughness=0.26, emission_color=(1.0, 0.80, 0.48), emission_strength=3.6),
        "banker_green": make_simple_pbr("Mat_BankerGreenGlass", color=(0.08, 0.56, 0.24), roughness=0.16, coat=0.8, emission_color=(0.12, 0.76, 0.34), emission_strength=2.8),
        "led_warm": make_simple_pbr("Mat_ShelfLedWarm", color=(1.0, 0.86, 0.60), roughness=0.2, emission_color=(1.0, 0.76, 0.42), emission_strength=6.8),
        "indicator_amber": make_simple_pbr("Mat_IndicatorAmber", color=(1.0, 0.62, 0.12), roughness=0.2, emission_color=(1.0, 0.56, 0.10), emission_strength=8.0),
        # 100% SOLID DEEP BURGUNDY / WINE-RED TERRYCLOTH — ZERO STRIPES!
        "bathrobe_burgundy": _ph("Mat_BathrobeBurgundySolid", "terry_cloth", lambda: make_simple_pbr("Mat_BathrobeBurgundySolid", color=(0.17, 0.014, 0.028), roughness=0.94, sheen=0.75, noise_scale=180.0, bump_strength=0.26), uv_scale=(3.8, 3.8, 1.0), tint=(0.17, 0.014, 0.028), tint_mode="LUMINANCE_RAMP", tint_fac=1.0, normal_strength=0.95, sheen=0.78, sheen_rough=0.58, sheen_tint=(0.38, 0.06, 0.10)),
        "sock_white": make_simple_pbr("Mat_SockWhite", color=(0.91, 0.90, 0.88), roughness=0.88, sheen=0.42, noise_scale=120.0, bump_strength=0.14),
        "sandal_black": make_simple_pbr("Mat_SandalBlack", color=(0.045, 0.045, 0.052), roughness=0.46, specular=0.38),
        "sunglasses_black": make_simple_pbr("Mat_SunglassesBlack", color=(0.025, 0.026, 0.030), roughness=0.12, coat=0.85, coat_rough=0.06),
        "sunglasses_lens": make_simple_pbr("Mat_SunglassesLens", color=(0.015, 0.018, 0.026), roughness=0.05, metallic=0.35, coat=1.0, coat_rough=0.03),
        "briefcase_alu": make_simple_pbr("Mat_BriefcaseAluminum", color=(0.74, 0.77, 0.80), roughness=0.26, metallic=0.92, noise_scale=65.0, bump_strength=0.04),
        "briefcase_glow": make_simple_pbr("Mat_BriefcaseEmeraldGlow", color=(0.14, 0.98, 0.48), roughness=0.15, emission_color=(0.10, 0.98, 0.46), emission_strength=11.0),
        "thermos_yellow": build_thermos_label_material("Mat_ThermosWarning"),
        "thermos_yellow_plain": make_simple_pbr("Mat_ThermosYellowPlain", color=(0.96, 0.77, 0.09), roughness=0.22, metallic=0.25, coat=0.55, coat_rough=0.12),
        "thermos_handle": make_simple_pbr("Mat_ThermosHandle", color=(0.08, 0.08, 0.09), roughness=0.45),
        "lootbox_gold": make_simple_pbr("Mat_LootboxGold", color=(0.94, 0.68, 0.14), roughness=0.24, metallic=0.84, coat=0.45, coat_rough=0.14),
        "lootbox_trim": make_simple_pbr("Mat_LootboxTrim", color=(0.45, 0.25, 0.06), roughness=0.34, metallic=0.72),
        "lootbox_q": build_lootbox_q_material("Mat_LootboxQ"),
        "pigeon_grey": make_simple_pbr("Mat_PigeonGrey", color=(0.39, 0.43, 0.48), roughness=0.68, sheen=0.52, sheen_rough=0.45, noise_scale=95.0, bump_strength=0.06),
        "pigeon_wing": make_simple_pbr("Mat_PigeonWing", color=(0.24, 0.28, 0.33), roughness=0.72, sheen=0.42),
        "pigeon_neck": make_simple_pbr("Mat_PigeonNeckIridescent", color=(0.14, 0.38, 0.32), roughness=0.28, metallic=0.42, coat=0.65, coat_rough=0.18, sheen=0.85, sheen_tint=(0.68, 0.25, 0.72)),
        "pigeon_feet": make_simple_pbr("Mat_PigeonFeet", color=(0.76, 0.30, 0.32), roughness=0.55),
        "viking_iron": make_simple_pbr("Mat_VikingIron", color=(0.40, 0.42, 0.46), roughness=0.34, metallic=0.86, noise_scale=42.0, bump_strength=0.07),
        "viking_horn": make_simple_pbr("Mat_VikingHorn", color=(0.89, 0.83, 0.69), roughness=0.42, subsurface=0.15),
        "glass_lens": make_simple_pbr("Mat_MagnifierGlass", color=(0.78, 0.90, 0.95), roughness=0.05, coat=1.0, alpha=0.36),
        "paper_matte": make_simple_pbr("Mat_MattePassepartout", color=(0.94, 0.91, 0.86), roughness=0.88),
        "paper_white": make_simple_pbr("Mat_PaperWhite", color=(0.96, 0.95, 0.92), roughness=0.82),
        "cork_board": make_simple_pbr("Mat_CorkBoard", color=(0.56, 0.37, 0.20), roughness=0.92, noise_scale=130.0, bump_strength=0.30, color_var=0.20, color_b=(0.42, 0.26, 0.13)),
        "tie_grey": make_simple_pbr("Mat_TieGreyWool", color=(0.24, 0.26, 0.29), roughness=0.86, sheen=0.32, noise_scale=120.0, bump_strength=0.12),
        "dossier_ochre": make_simple_pbr("Mat_DossierOchre", color=(0.72, 0.56, 0.28), roughness=0.78),
        "dossier_blue": make_simple_pbr("Mat_DossierBlue", color=(0.20, 0.30, 0.44), roughness=0.72),
        "dossier_red": make_simple_pbr("Mat_DossierRed", color=(0.52, 0.14, 0.14), roughness=0.72),
        "vinyl_black": make_simple_pbr("Mat_VinylRecord", color=(0.03, 0.03, 0.035), roughness=0.18, coat=0.75, coat_rough=0.10, noise_scale=220.0, bump_strength=0.08),
        "vinyl_label": make_simple_pbr("Mat_VinylLabel", color=(0.86, 0.36, 0.12), roughness=0.42),
        "vinyl_cover_0": build_vinyl_cover_material("VinylCover_0", (0.14, 0.32, 0.48), (0.06, 0.14, 0.24), seed=0),
        "vinyl_cover_1": build_vinyl_cover_material("VinylCover_1", (0.76, 0.30, 0.14), (0.42, 0.12, 0.08), seed=1),
        "vinyl_cover_2": build_vinyl_cover_material("VinylCover_2", (0.18, 0.42, 0.28), (0.09, 0.22, 0.14), seed=2),
        "typewriter_body": make_simple_pbr("Mat_TypewriterBody", color=(0.12, 0.22, 0.19), roughness=0.30, metallic=0.35, coat=0.48, coat_rough=0.16),
        "mario_red": make_simple_pbr("Mat_EasterRed", color=(0.82, 0.10, 0.09), roughness=0.22, coat=0.65, coat_rough=0.12),
        "sky_roof": make_simple_pbr("Mat_SkyRoofDark", color=(0.035, 0.025, 0.030), roughness=0.92, specular=0.10),
        "sky_tree": make_simple_pbr("Mat_SkyTreeDark", color=(0.055, 0.095, 0.048), roughness=0.92, specular=0.08),
        "taube_portrait": build_image_plane_material("Mat_TaubePortrait", taube_tex_path, roughness=0.42),
        # Architectural window glass (Cycles Fresnel transparent+glossy; marked for glTF clearcoat BLEND)
        "window_glass": build_window_glass_material("Mat_WindowGlass"),
        # Staggered Altbau exterior skyline & evening trees outside the living room window
        "ext_facade_warm": make_simple_pbr("Mat_ExtFacadeWarm", color=(0.42, 0.30, 0.22), roughness=0.88, specular=0.14, noise_scale=28.0, bump_strength=0.06),
        "ext_facade_slate": make_simple_pbr("Mat_ExtFacadeSlate", color=(0.36, 0.22, 0.18), roughness=0.88, specular=0.14, noise_scale=28.0, bump_strength=0.06),
        "ext_roof_tile": make_simple_pbr("Mat_ExtRoofTile", color=(0.14, 0.065, 0.055), roughness=0.82, specular=0.18, noise_scale=36.0, bump_strength=0.08),
        "ext_roof_slate": make_simple_pbr("Mat_ExtRoofSlate", color=(0.075, 0.080, 0.105), roughness=0.80, specular=0.20, noise_scale=36.0, bump_strength=0.06),
        "ext_window_lit": make_simple_pbr("Mat_ExtWindowLit", color=(1.0, 0.80, 0.46), roughness=0.18, emission_color=(1.0, 0.72, 0.34), emission_strength=3.2),
        "ext_window_dark": make_simple_pbr("Mat_ExtWindowDark", color=(0.04, 0.05, 0.08), roughness=0.15, coat=0.8, coat_rough=0.06),
        "ext_tree_sunset": make_simple_pbr("Mat_ExtTreeSunset", color=(0.045, 0.078, 0.040), roughness=0.88, specular=0.08, noise_scale=22.0, bump_strength=0.08),
        # Decor micro-materials
        "clock_face": build_clock_face_material("Mat_ClockFace"),
        "gauge_face": build_gauge_face_material("Mat_GaugeFace"),
        "red_string": make_simple_pbr("Mat_PinRedString", color=(0.68, 0.09, 0.08), roughness=0.85),
        "candle_wax": make_simple_pbr("Mat_CandleWax", color=(0.95, 0.90, 0.80), roughness=0.45, subsurface=0.35),
        "candle_wax_honey": make_simple_pbr("Mat_CandleWaxHoney", color=(0.90, 0.72, 0.42), roughness=0.42, subsurface=0.35),
        "candle_flame": make_simple_pbr("Mat_CandleFlame", color=(1.0, 0.78, 0.28), roughness=0.2, emission_color=(1.0, 0.64, 0.16), emission_strength=5.2),
        "leather_strap": make_simple_pbr("Mat_MirrorLeatherStrap", color=(0.38, 0.17, 0.075), roughness=0.42, coat=0.18, coat_rough=0.26, noise_scale=65.0, bump_strength=0.06),
    }
    for i in range(4):
        gp = gallery_paths[i] if i < len(gallery_paths) else None
        mats[f"gallery_{i}"] = build_image_plane_material(f"Mat_Gallery_{i}", gp, roughness=0.42)
    return mats
