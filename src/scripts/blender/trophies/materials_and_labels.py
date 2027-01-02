"""Shared Pixar-PBR materials, SVG->PNG sharp label renderer & bmesh modeling helpers.

All meshes follow the Hub3D trophy convention:
  - Pivot at ground (min Z == 0.000)
  - Centered around X = 0, Y = 0
  - Front faces -Y in Blender (exports to +Z in glTF 2.0 / Three.js)
"""

import math
import os
import shutil
import subprocess

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector


def _repo_root():
    return os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", ".."))


def _set_input(bsdf, names, value):
    if isinstance(names, str):
        names = (names,)
    for n in names:
        sock = bsdf.inputs.get(n)
        if sock is not None:
            sock.default_value = value
            return sock
    return None


def make_pbr_material(
    name,
    color=(0.8, 0.8, 0.8),
    roughness=0.35,
    metallic=0.0,
    coat=0.0,
    coat_rough=0.10,
    sheen=0.0,
    sheen_rough=0.55,
    emission_color=None,
    emission_strength=0.0,
    double_sided=False,
):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (420, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (120, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    rgba = (color[0], color[1], color[2], 1.0) if len(color) == 3 else color
    _set_input(bsdf, "Base Color", rgba)
    _set_input(bsdf, "Roughness", roughness)
    _set_input(bsdf, "Metallic", metallic)
    if coat > 0.0:
        _set_input(bsdf, ("Coat Weight", "Clearcoat"), coat)
        _set_input(bsdf, ("Coat Roughness", "Clearcoat Roughness"), coat_rough)
    if sheen > 0.0:
        _set_input(bsdf, ("Sheen Weight", "Sheen"), sheen)
        _set_input(bsdf, "Sheen Roughness", sheen_rough)
    if emission_color is not None and emission_strength > 0.0:
        ec = (*emission_color[:3], 1.0)
        _set_input(bsdf, ("Emission Color", "Emission"), ec)
        _set_input(bsdf, "Emission Strength", emission_strength)
    mat.use_backface_culling = not double_sided
    return mat


def make_image_material(
    name,
    image,
    roughness=0.28,
    metallic=0.0,
    coat=0.25,
    coat_rough=0.14,
    alpha_blend=False,
    double_sided=True,
    clamp=True,
):
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (480, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (140, 0)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.location = (-220, 60)
    tex.image = image
    tex.extension = "CLIP" if clamp else "REPEAT"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if alpha_blend:
        nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    _set_input(bsdf, "Roughness", roughness)
    _set_input(bsdf, "Metallic", metallic)
    if coat > 0.0:
        _set_input(bsdf, ("Coat Weight", "Clearcoat"), coat)
        _set_input(bsdf, ("Coat Roughness", "Clearcoat Roughness"), coat_rough)
    mat.use_backface_culling = not double_sided
    return mat


def render_svg_to_image(name, svg_str, width, height, tmp_dir):
    existing = bpy.data.images.get(name)
    if existing is not None:
        return existing
    os.makedirs(tmp_dir, exist_ok=True)
    png_path = os.path.join(tmp_dir, f"{name}.png")
    node = shutil.which("node")
    rendered = False
    if node:
        js = (
            "import fs from 'node:fs';"
            "import sharp from 'sharp';"
            "const svg = fs.readFileSync(0, 'utf8');"
            f"await sharp(Buffer.from(svg)).resize({int(width)}, {int(height)}).png().toFile({png_path!r});"
        )
        res = subprocess.run(
            [node, "--input-type=module", "-e", js],
            input=svg_str.encode("utf-8"),
            cwd=_repo_root(),
            capture_output=True,
        )
        if res.returncode == 0 and os.path.isfile(png_path) and os.path.getsize(png_path) > 0:
            rendered = True
        else:
            err = res.stderr.decode("utf-8", errors="replace").strip()[:240]
            print(f"[trophies] WARN sharp SVG failed for {name}: {err}", flush=True)

    if rendered:
        img = bpy.data.images.load(png_path, check_existing=False)
        img.name = name
        img.colorspace_settings.name = "sRGB"
        img.pack()
        return img

    # Fallback flat RGBA image so headless environments without sharp never crash
    img = bpy.data.images.new(name=name, width=width, height=height, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    rgba = np.full((height, width, 4), [0.85, 0.72, 0.42, 1.0], dtype=np.float32)
    img.pixels.foreach_set(rgba.ravel())
    img.update()
    img.pack()
    return img


def _svg_tuev_badge():
    ticks = []
    for i in range(12):
        ang = math.radians(i * 30 - 90)
        tx = 256 + math.cos(ang) * 188
        ty = 256 + math.sin(ang) * 188
        rot = i * 30
        label = str(i + 1)
        ticks.append(
            f'<text x="{tx:.1f}" y="{ty + 11:.1f}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" '
            f'font-weight="900" font-size="31" fill="#2a1904" transform="rotate({rot} {tx:.1f} {ty:.1f})">{label}</text>'
        )
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="bg" cx="42%" cy="35%" r="68%">
      <stop offset="0%" stop-color="#ffe77a"/>
      <stop offset="60%" stop-color="#f7b519"/>
      <stop offset="100%" stop-color="#d97706"/>
    </radialGradient>
  </defs>
  <circle cx="256" cy="256" r="246" fill="#2a1904"/>
  <circle cx="256" cy="256" r="230" fill="url(#bg)"/>
  <circle cx="256" cy="256" r="218" fill="none" stroke="#2a1904" stroke-width="5"/>
  <circle cx="256" cy="256" r="154" fill="#fff7d1" stroke="#2a1904" stroke-width="7"/>
  {''.join(ticks)}
  <text x="256" y="218" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="76" fill="#1e1508" letter-spacing="4">TÜV</text>
  <text x="256" y="310" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="88" fill="#1e1508">1996</text>
  <g transform="rotate(-17 256 368)">
    <rect x="66" y="328" width="380" height="74" rx="14" fill="#dc2626" stroke="#7f1d1d" stroke-width="7"/>
    <text x="256" y="378" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="44" fill="#fff8eb" letter-spacing="2">ABGELAUFEN!</text>
  </g>
</svg>"""


def _svg_passierschein():
    lines = "".join(
        f'<line x1="36" y1="{y}" x2="348" y2="{y}" stroke="#78716c" stroke-width="2" stroke-dasharray="6,5" opacity="0.55"/>'
        for y in (270, 314, 358, 402, 446)
    )
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="384" height="512" viewBox="0 0 384 512">
  <rect width="384" height="512" rx="10" fill="#f5ecd2"/>
  <rect x="14" y="14" width="356" height="484" rx="6" fill="none" stroke="#3f3223" stroke-width="5"/>
  <rect x="24" y="24" width="336" height="464" fill="none" stroke="#786248" stroke-width="2"/>
  <rect x="28" y="28" width="328" height="62" fill="#2c241b"/>
  <text x="192" y="54" text-anchor="middle" font-family="Courier New,monospace" font-weight="700" font-size="18" fill="#f5e6c4" letter-spacing="1">AMT FÜR</text>
  <text x="192" y="79" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="21" fill="#ffd970" letter-spacing="1">BUNKER-BÜROKRATIE</text>
  <text x="192" y="138" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="33" fill="#1e160d" letter-spacing="1">PASSIERSCHEIN</text>
  <line x1="38" y1="152" x2="346" y2="152" stroke="#1e160d" stroke-width="4"/>
  <text x="192" y="232" text-anchor="middle" font-family="Georgia,serif" font-weight="900" font-size="78" fill="#111111">A38-R</text>
  {lines}
  <rect x="38" y="276" width="308" height="54" rx="8" fill="#fee2e2" stroke="#991b1b" stroke-width="4"/>
  <text x="192" y="313" text-anchor="middle" font-family="Courier New,monospace" font-weight="900" font-size="30" fill="#7f1d1d">SCHALTER 404</text>
  <text x="42" y="388" font-family="Courier New,monospace" font-weight="700" font-size="19" fill="#443728">Gebühr: 12 Kronkorken</text>
  <text x="42" y="432" font-family="Courier New,monospace" font-weight="700" font-size="19" fill="#443728">Ausfertigung: 3-fach</text>
  <text x="42" y="472" font-family="Courier New,monospace" font-weight="700" font-size="16" fill="#574736">Status: Abgelehnt</text>
  <g transform="rotate(-18 278 416)">
    <circle cx="278" cy="416" r="66" fill="rgba(220,38,38,0.10)" stroke="#b91c1c" stroke-width="8"/>
    <circle cx="278" cy="416" r="53" fill="none" stroke="#b91c1c" stroke-width="3"/>
    <text x="278" y="410" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="22" fill="#b91c1c">GEPRÜFT</text>
    <text x="278" y="434" text-anchor="middle" font-family="Courier New,monospace" font-weight="900" font-size="16" fill="#b91c1c">404 OK</text>
  </g>
</svg>"""


def _svg_ehren_bohnen():
    return """<svg xmlns="http://www.w3.org/2000/svg" width="512" height="256" viewBox="0 0 512 256">
  <defs>
    <linearGradient id="cream" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#f7e8c0"/>
      <stop offset="50%" stop-color="#ebd094"/>
      <stop offset="100%" stop-color="#d5ad60"/>
    </linearGradient>
    <linearGradient id="band" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#691212"/>
      <stop offset="50%" stop-color="#9e1c1c"/>
      <stop offset="100%" stop-color="#691212"/>
    </linearGradient>
  </defs>
  <rect width="512" height="256" fill="url(#cream)"/>
  <rect x="0" y="0" width="512" height="26" fill="#5c1010"/>
  <rect x="0" y="230" width="512" height="26" fill="#5c1010"/>
  <rect x="0" y="26" width="512" height="6" fill="#c98e2c"/>
  <rect x="0" y="224" width="512" height="6" fill="#c98e2c"/>
  <rect x="140" y="42" width="232" height="172" rx="14" fill="none" stroke="#4a2208" stroke-width="5"/>
  <text x="256" y="72" text-anchor="middle" font-family="Georgia,serif" font-weight="900" font-size="16" fill="#4a2208" letter-spacing="1">SALOON ORIGINAL</text>
  <rect x="144" y="84" width="224" height="66" rx="10" fill="url(#band)" stroke="#f5cb66" stroke-width="4"/>
  <text x="256" y="126" text-anchor="middle" font-family="Georgia,serif" font-weight="900" font-size="24" fill="#fff7e2" letter-spacing="0.2">EHREN-BOHNEN</text>
  <g transform="translate(170,184)">
    <polygon points="0,-16 4,-5 16,-5 6,3 10,14 0,7 -10,14 -6,3 -16,-5 -4,-5" fill="#d97706" stroke="#4a2208" stroke-width="2.5"/>
  </g>
  <g transform="translate(342,184)">
    <polygon points="0,-16 4,-5 16,-5 6,3 10,14 0,7 -10,14 -6,3 -16,-5 -4,-5" fill="#d97706" stroke="#4a2208" stroke-width="2.5"/>
  </g>
  <rect x="196" y="162" width="120" height="44" rx="22" fill="#1b1209" stroke="#f5cb66" stroke-width="3.5"/>
  <text x="256" y="193" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="25" fill="#fde047">+500 %</text>
  <text x="256" y="248" text-anchor="middle" font-family="Courier New,monospace" font-weight="700" font-size="13" fill="#fde6a6" letter-spacing="1.5">HIGH NOON · SEHR BLÄHEND</text>
</svg>"""


def _svg_suitcase_stickers():
    return """<svg xmlns="http://www.w3.org/2000/svg" width="512" height="384" viewBox="0 0 512 384">
  <defs>
    <linearGradient id="alu" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#dfe4ea"/>
      <stop offset="48%" stop-color="#bcc6d1"/>
      <stop offset="100%" stop-color="#9aa6b4"/>
    </linearGradient>
  </defs>
  <rect width="512" height="384" fill="url(#alu)"/>
  <g fill="#7d8997" opacity="0.34">
    <rect x="0" y="54" width="512" height="10"/>
    <rect x="0" y="114" width="512" height="10"/>
    <rect x="0" y="174" width="512" height="10"/>
    <rect x="0" y="234" width="512" height="10"/>
    <rect x="0" y="294" width="512" height="10"/>
  </g>
  <g transform="rotate(-12 122 108)">
    <rect x="36" y="66" width="174" height="74" rx="12" fill="#e11d48" stroke="#fff7ed" stroke-width="6"/>
    <text x="123" y="114" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="25" fill="#fff7ed">FLOHMARKT</text>
  </g>
  <g transform="rotate(9 366 96)">
    <ellipse cx="366" cy="96" rx="102" ry="52" fill="#0284c7" stroke="#fffdf5" stroke-width="6"/>
    <text x="366" y="105" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="29" fill="#fef08a">STRAND</text>
  </g>
  <g transform="rotate(5 152 246)">
    <rect x="44" y="202" width="212" height="78" rx="10" fill="#15803d" stroke="#fffdf5" stroke-width="6"/>
    <text x="150" y="251" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="28" fill="#fef9c3">BAHNHOF</text>
  </g>
  <g transform="rotate(-10 384 236)">
    <rect x="292" y="182" width="184" height="92" rx="14" fill="#f59e0b" stroke="#2c1d0e" stroke-width="6"/>
    <text x="384" y="222" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="24" fill="#2c1d0e">DRACHEN-</text>
    <text x="384" y="256" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="30" fill="#7f1d1d">TÜV ✓</text>
  </g>
  <g transform="rotate(-6 266 318)">
    <rect x="190" y="286" width="152" height="58" rx="29" fill="#1e293b" stroke="#facc15" stroke-width="5"/>
    <text x="266" y="325" text-anchor="middle" font-family="Courier New,monospace" font-weight="900" font-size="26" fill="#fde047">AKTE 01</text>
  </g>
  <circle cx="268" cy="144" r="38" fill="#facc15" stroke="#1e293b" stroke-width="5"/>
  <text x="268" y="157" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="36" fill="#1e293b">47</text>
</svg>"""


def _svg_thermos():
    stripes_top = "".join(
        f'<polygon points="{x},0 {x + 28},0 {x + 12},34 {x - 16},34" fill="#18181b"/>'
        for x in range(-20, 560, 56)
    )
    stripes_bot = "".join(
        f'<polygon points="{x},222 {x + 28},222 {x + 12},256 {x - 16},256" fill="#18181b"/>'
        for x in range(-20, 560, 56)
    )
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="512" height="256" viewBox="0 0 512 256">
  <rect width="512" height="256" fill="#eab308"/>
  {stripes_top}
  {stripes_bot}
  <polygon points="256,42 316,148 196,148" fill="#facc15" stroke="#18181b" stroke-width="11" stroke-linejoin="round"/>
  <rect x="249" y="78" width="14" height="36" rx="7" fill="#18181b"/>
  <circle cx="256" cy="130" r="8.5" fill="#18181b"/>
  <rect x="166" y="162" width="180" height="42" rx="10" fill="#18181b"/>
  <text x="256" y="191" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="23" fill="#fef08a" letter-spacing="1.8">ZEITREISE</text>
</svg>"""


def _svg_wartemarke():
    holes = "".join(
        f'<circle cx="{x}" cy="12" r="7" fill="#1c1917"/>'
        for x in range(24, 240, 28)
    ) + "".join(
        f'<circle cx="{x}" cy="372" r="7" fill="#1c1917"/>'
        for x in range(24, 240, 28)
    )
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="256" height="384" viewBox="0 0 256 384">
  <rect width="256" height="384" rx="14" fill="#fde68a" stroke="#5c2808" stroke-width="10"/>
  {holes}
  <text x="128" y="72" text-anchor="middle" font-family="Courier New,monospace" font-weight="900" font-size="28" fill="#451a03">AMT · NR.</text>
  <text x="128" y="214" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="168" fill="#0f5f5a">∞</text>
  <line x1="26" y1="258" x2="230" y2="258" stroke="#5c2808" stroke-width="6" stroke-dasharray="10,7"/>
  <text x="128" y="304" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="34" fill="#18110a">BITTE</text>
  <text x="128" y="344" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="34" fill="#991b1b">WARTEN</text>
</svg>"""


def _svg_reserved_plaque():
    return """<svg xmlns="http://www.w3.org/2000/svg" width="512" height="128" viewBox="0 0 512 128">
  <defs>
    <linearGradient id="brass" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f2d58a"/>
      <stop offset="50%" stop-color="#d4a44a"/>
      <stop offset="100%" stop-color="#b4802a"/>
    </linearGradient>
  </defs>
  <rect width="512" height="128" rx="10" fill="url(#brass)"/>
  <rect x="8" y="8" width="496" height="112" rx="6" fill="none" stroke="#472d0d" stroke-width="5"/>
  <rect x="16" y="16" width="480" height="96" rx="4" fill="none" stroke="#634015" stroke-width="2"/>
  <circle cx="32" cy="64" r="7" fill="#472d0d"/>
  <circle cx="480" cy="64" r="7" fill="#472d0d"/>
  <text x="256" y="74" text-anchor="middle" font-family="Georgia,serif" font-weight="900" font-size="33" fill="#231405" letter-spacing="0.5">Reserviert · Neue Akten</text>
</svg>"""


def _svg_boss_seal():
    return """<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <radialGradient id="wax" cx="38%" cy="34%" r="68%">
      <stop offset="0%" stop-color="#f8d27a"/>
      <stop offset="52%" stop-color="#d49e38"/>
      <stop offset="100%" stop-color="#8c5a12"/>
    </radialGradient>
  </defs>
  <circle cx="128" cy="128" r="122" fill="#450a0a"/>
  <circle cx="128" cy="128" r="110" fill="url(#wax)"/>
  <circle cx="128" cy="128" r="92" fill="#5b0f18" stroke="#f5cf73" stroke-width="6"/>
  <path d="M96 122 V98 C96 78 160 78 160 98 V122" fill="none" stroke="#f8da85" stroke-width="14" stroke-linecap="round"/>
  <rect x="82" y="118" width="92" height="68" rx="14" fill="#f8da85" stroke="#472d0d" stroke-width="5"/>
  <circle cx="128" cy="147" r="10" fill="#472d0d"/>
  <path d="M123 151 L120 171 H136 L133 151 Z" fill="#472d0d"/>
</svg>"""


def _svg_barcode_nape():
    bars = [
        (24, 6), (34, 3), (41, 8), (53, 3), (60, 5), (69, 9), (82, 3), (89, 4),
        (97, 7), (108, 3), (115, 6), (125, 3), (132, 8), (144, 4), (152, 3),
        (159, 6), (169, 9), (182, 3), (189, 5), (198, 4), (206, 7), (217, 3), (224, 8),
    ]
    rects = "".join(
        f'<rect x="{x}" y="14" width="{w}" height="68" fill="#181210"/>'
        for x, w in bars
    )
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="256" height="128" viewBox="0 0 256 128">
  <rect width="256" height="128" fill="#e7b497"/>
  {rects}
  <text x="128" y="112" text-anchor="middle" font-family="Courier New,monospace" font-weight="900" font-size="26" fill="#181210" letter-spacing="4">470404</text>
</svg>"""


def _svg_security_badge():
    return """<svg xmlns="http://www.w3.org/2000/svg" width="256" height="128" viewBox="0 0 256 128">
  <defs>
    <linearGradient id="secBg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#172f5c"/>
      <stop offset="100%" stop-color="#0b162d"/>
    </linearGradient>
  </defs>
  <rect width="256" height="128" rx="14" fill="url(#secBg)"/>
  <rect x="6" y="6" width="244" height="116" rx="10" fill="none" stroke="#f5c542" stroke-width="5"/>
  <rect x="13" y="13" width="230" height="102" rx="6" fill="none" stroke="#d4a44a" stroke-width="1.5" opacity="0.7"/>
  <g transform="translate(46,64)">
    <polygon points="0,-24 6,-7 24,-7 9,4 15,21 0,11 -15,21 -9,4 -24,-7 -6,-7" fill="#f5c542" stroke="#78490a" stroke-width="2.5"/>
  </g>
  <text x="155" y="64" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="31" fill="#fff7db" letter-spacing="1.2">SECURITY</text>
  <line x1="78" y1="77" x2="232" y2="77" stroke="#f5c542" stroke-width="2.5"/>
  <text x="155" y="105" text-anchor="middle" font-family="Courier New,monospace" font-weight="900" font-size="24" fill="#fde047" letter-spacing="1.2">VIP · 12%</text>
</svg>"""


def _svg_battery_empty():
    return """<svg xmlns="http://www.w3.org/2000/svg" width="256" height="128" viewBox="0 0 256 128">
  <rect width="256" height="128" rx="10" fill="#181e26"/>
  <rect x="6" y="6" width="244" height="116" rx="7" fill="none" stroke="#94a3b8" stroke-width="5"/>
  <rect x="20" y="30" width="84" height="68" rx="8" fill="#271419" stroke="#ff4d4d" stroke-width="6"/>
  <rect x="104" y="48" width="11" height="32" rx="3" fill="#ff4d4d"/>
  <rect x="31" y="41" width="14" height="46" rx="3" fill="#ff4d4d"/>
  <text x="75" y="77" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="38" fill="#fecaca">!</text>
  <text x="182" y="63" text-anchor="middle" font-family="Courier New,monospace" font-weight="900" font-size="48" fill="#ff5c5c">0%</text>
  <text x="182" y="101" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="34" fill="#ffffff" letter-spacing="1.5">LEER</text>
</svg>"""


def create_trophy_materials(tmp_dir):
    mats = {
        # Shared collector architecture (deep linear-calibrated PBR colors for rich AgX saturation!)
        "walnut": make_pbr_material("Mat_Trophy_Walnut", (0.105, 0.052, 0.025), roughness=0.32, coat=0.40, coat_rough=0.14),
        "velvet_dark": make_pbr_material("Mat_Trophy_VelvetDark", (0.028, 0.022, 0.028), roughness=0.94, sheen=0.72, sheen_rough=0.50),
        "velvet_bordeaux": make_pbr_material("Mat_Trophy_VelvetBordeaux", (0.165, 0.009, 0.022), roughness=0.88, sheen=0.85, sheen_rough=0.42),
        "brass": make_pbr_material("Mat_Trophy_Brass", (0.80, 0.56, 0.16), roughness=0.22, metallic=0.94),
        "piano_black": make_pbr_material("Mat_Trophy_PianoBlack", (0.018, 0.017, 0.020), roughness=0.09, coat=0.88, coat_rough=0.05),
        "gold_chrome": make_pbr_material("Mat_Trophy_GoldChrome", (0.95, 0.64, 0.12), roughness=0.14, metallic=0.97, coat=0.48, coat_rough=0.06),
        "gold_matte": make_pbr_material("Mat_Trophy_GoldMatte", (0.92, 0.58, 0.06), roughness=0.26, metallic=0.82, coat=0.38, coat_rough=0.10),
        "silver_chrome": make_pbr_material("Mat_Trophy_SilverChrome", (0.78, 0.81, 0.86), roughness=0.15, metallic=0.96),
        "steel_dark": make_pbr_material("Mat_Trophy_SteelDark", (0.10, 0.115, 0.14), roughness=0.32, metallic=0.88),
        "iron_nord": make_pbr_material("Mat_Trophy_IronNord", (0.28, 0.31, 0.36), roughness=0.26, metallic=0.90),
        "box_linen": make_pbr_material("Mat_Trophy_BoxLinen", (0.58, 0.49, 0.36), roughness=0.84),
        "box_taupe": make_pbr_material("Mat_Trophy_BoxTaupe", (0.31, 0.25, 0.18), roughness=0.84),
        # Vinyl / Pixar palette
        "skin": make_pbr_material("Mat_Trophy_Skin", (0.80, 0.46, 0.31), roughness=0.36, coat=0.20, coat_rough=0.24),
        "burgundy": make_pbr_material("Mat_Trophy_Burgundy", (0.24, 0.018, 0.038), roughness=0.42, coat=0.24, coat_rough=0.22),
        "cream": make_pbr_material("Mat_Trophy_Cream", (0.86, 0.79, 0.64), roughness=0.40, coat=0.14, coat_rough=0.24),
        "hair_brown": make_pbr_material("Mat_Trophy_HairBrown", (0.11, 0.045, 0.018), roughness=0.44, coat=0.18, coat_rough=0.26),
        "slipper_blue": make_pbr_material("Mat_Trophy_SlipperBlue", (0.04, 0.19, 0.46), roughness=0.48, sheen=0.40),
        "kraft": make_pbr_material("Mat_Trophy_Kraft", (0.42, 0.25, 0.11), roughness=0.72),
        "gloss_black": make_pbr_material("Mat_Trophy_GlossBlack", (0.018, 0.018, 0.022), roughness=0.12, coat=0.90, coat_rough=0.04),
        "rubber_black": make_pbr_material("Mat_Trophy_RubberBlack", (0.035, 0.035, 0.040), roughness=0.70),
        "white_gloss": make_pbr_material("Mat_Trophy_WhiteGloss", (0.90, 0.88, 0.84), roughness=0.14, coat=0.88, coat_rough=0.06),
        "alu": make_pbr_material("Mat_Trophy_Alu", (0.64, 0.68, 0.73), roughness=0.24, metallic=0.90),
        "leather_cognac": make_pbr_material("Mat_Trophy_LeatherCognac", (0.28, 0.11, 0.035), roughness=0.36, coat=0.34, coat_rough=0.16),
        "pigeon_grey": make_pbr_material("Mat_Trophy_PigeonGrey", (0.32, 0.37, 0.45), roughness=0.34, coat=0.24, coat_rough=0.18),
        "pigeon_wing": make_pbr_material("Mat_Trophy_PigeonWing", (0.17, 0.21, 0.28), roughness=0.36, coat=0.22, coat_rough=0.20),
        "pigeon_neck": make_pbr_material("Mat_Trophy_PigeonNeck", (0.04, 0.48, 0.36), roughness=0.20, metallic=0.52, coat=0.68, coat_rough=0.08),
        "orange_beak": make_pbr_material("Mat_Trophy_OrangeBeak", (0.90, 0.30, 0.02), roughness=0.26, coat=0.40, coat_rough=0.14),
        "yellow_enamel": make_pbr_material("Mat_Trophy_YellowEnamel", (0.94, 0.62, 0.02), roughness=0.15, coat=0.90, coat_rough=0.05),
        "red_enamel": make_pbr_material("Mat_Trophy_RedEnamel", (0.62, 0.022, 0.025), roughness=0.14, coat=0.92, coat_rough=0.04),
        "red_feather": make_pbr_material("Mat_Trophy_RedFeather", (0.50, 0.025, 0.032), roughness=0.56, double_sided=True),
        "teal_enamel": make_pbr_material("Mat_Trophy_TealEnamel", (0.02, 0.46, 0.50), roughness=0.14, coat=0.92, coat_rough=0.05),
        "purple_loot": make_pbr_material("Mat_Trophy_PurpleLoot", (0.18, 0.038, 0.44), roughness=0.20, metallic=0.38, coat=0.78, coat_rough=0.07),
        "wood_shaft": make_pbr_material("Mat_Trophy_WoodShaft", (0.31, 0.14, 0.045), roughness=0.50),
        "bean_sauce": make_pbr_material("Mat_Trophy_BeanSauce", (0.30, 0.055, 0.015), roughness=0.14, coat=0.92, coat_rough=0.05),
        "bean_brown": make_pbr_material("Mat_Trophy_BeanBrown", (0.20, 0.048, 0.018), roughness=0.18, coat=0.84, coat_rough=0.07),
        "tin_metal": make_pbr_material("Mat_Trophy_TinMetal", (0.66, 0.68, 0.72), roughness=0.24, metallic=0.94),
        "clipboard_brown": make_pbr_material("Mat_Trophy_Clipboard", (0.28, 0.14, 0.055), roughness=0.50),
        "navy_security": make_pbr_material("Mat_Trophy_NavySecurity", (0.018, 0.042, 0.12), roughness=0.20, coat=0.75, coat_rough=0.08),
        "wig_brown": make_pbr_material("Mat_Trophy_WigBrown", (0.095, 0.036, 0.014), roughness=0.34, coat=0.35, coat_rough=0.18),
        "sage_skin": make_pbr_material("Mat_Trophy_SageSkin", (0.58, 0.36, 0.24), roughness=0.38, coat=0.18, coat_rough=0.26),
        "beard_grey": make_pbr_material("Mat_Trophy_BeardGrey", (0.62, 0.62, 0.60), roughness=0.52, sheen=0.45, sheen_rough=0.55),
        "horn_bone": make_pbr_material("Mat_Trophy_HornBone", (0.48, 0.40, 0.28), roughness=0.34, coat=0.25, coat_rough=0.18),
        "tongue_pink": make_pbr_material("Mat_Trophy_TonguePink", (0.58, 0.10, 0.12), roughness=0.22, coat=0.65, coat_rough=0.08),
        # Emissive accents (rich ruby laser-red without AgX salmon washout)
        "laser_red": make_pbr_material("Mat_Trophy_LaserRed", (0.85, 0.015, 0.02), roughness=0.10, emission_color=(1.0, 0.015, 0.02), emission_strength=1.45),
        "portal_cyan": make_pbr_material("Mat_Trophy_PortalCyan", (0.06, 0.80, 0.94), roughness=0.10, emission_color=(0.06, 0.82, 1.0), emission_strength=3.0),
        "plumbob_green": make_pbr_material("Mat_Trophy_PlumbobGreen", (0.06, 0.82, 0.10), roughness=0.08, coat=0.92, coat_rough=0.04, emission_color=(0.08, 0.88, 0.14), emission_strength=2.2),
        "loot_glow": make_pbr_material("Mat_Trophy_LootGlow", (1.0, 0.76, 0.16), roughness=0.16, emission_color=(1.0, 0.74, 0.14), emission_strength=2.8),
        "rune_gold": make_pbr_material("Mat_Trophy_RuneGold", (1.0, 0.72, 0.14), roughness=0.10, emission_color=(1.0, 0.68, 0.12), emission_strength=2.6),
        # SVG-rendered sharp German labels
        "lbl_tuev": make_image_material("Mat_Lbl_Tuev", render_svg_to_image("Tex_Label_Tuev", _svg_tuev_badge(), 512, 512, tmp_dir), roughness=0.24, coat=0.45, alpha_blend=False, double_sided=True),
        "lbl_passierschein": make_image_material("Mat_Lbl_Passierschein", render_svg_to_image("Tex_Label_Passierschein", _svg_passierschein(), 384, 512, tmp_dir), roughness=0.68, coat=0.0, double_sided=True),
        "lbl_ehren_bohnen": make_image_material("Mat_Lbl_EhrenBohnen", render_svg_to_image("Tex_Label_EhrenBohnen", _svg_ehren_bohnen(), 512, 256, tmp_dir), roughness=0.48, coat=0.08, double_sided=False),
        "lbl_suitcase": make_image_material("Mat_Lbl_Suitcase", render_svg_to_image("Tex_Label_SuitcaseStickers", _svg_suitcase_stickers(), 512, 384, tmp_dir), roughness=0.26, metallic=0.22, coat=0.40, double_sided=False),
        "lbl_thermos": make_image_material("Mat_Lbl_Thermos", render_svg_to_image("Tex_Label_Thermos", _svg_thermos(), 512, 256, tmp_dir), roughness=0.18, coat=0.80, double_sided=False),
        "lbl_wartemarke": make_image_material("Mat_Lbl_Wartemarke", render_svg_to_image("Tex_Label_Wartemarke", _svg_wartemarke(), 256, 384, tmp_dir), roughness=0.64, coat=0.0, double_sided=True),
        "lbl_reserved": make_image_material("Mat_Lbl_Reserved", render_svg_to_image("Tex_Label_ReservedPlaque", _svg_reserved_plaque(), 512, 128, tmp_dir), roughness=0.26, metallic=0.72, coat=0.25, double_sided=False),
        "lbl_boss_seal": make_image_material("Mat_Lbl_BossSeal", render_svg_to_image("Tex_Label_BossSeal", _svg_boss_seal(), 256, 256, tmp_dir), roughness=0.28, metallic=0.25, coat=0.45, double_sided=True),
        "lbl_barcode_nape": make_image_material("Mat_Lbl_BarcodeNape", render_svg_to_image("Tex_Label_BarcodeNape", _svg_barcode_nape(), 256, 128, tmp_dir), roughness=0.38, coat=0.16, double_sided=False),
        "lbl_security_badge": make_image_material("Mat_Lbl_SecurityBadge", render_svg_to_image("Tex_Label_SecurityBadge", _svg_security_badge(), 256, 128, tmp_dir), roughness=0.22, metallic=0.18, coat=0.50, double_sided=False),
        "lbl_battery_empty": make_image_material("Mat_Lbl_BatteryEmpty", render_svg_to_image("Tex_Label_BatteryEmpty", _svg_battery_empty(), 256, 128, tmp_dir), roughness=0.18, coat=0.60, double_sided=False),
    }
    return mats


# ---------------------------------------------------------------------------
# Reusable bmesh builders (every object gets UVMap & smooth normals)
# ---------------------------------------------------------------------------

def _apply_box_uv(bm, scale=4.0):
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
            lp[uv_layer].uv = (u * scale, v * scale)


def _finalize_bm(name, bm, mat, col, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), smooth=True, auto_uv=True):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if auto_uv:
        _apply_box_uv(bm)
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    if len(mesh.uv_layers) > 0:
        mesh.uv_layers[0].name = "UVMap"
    for p in mesh.polygons:
        p.use_smooth = smooth
    if mat is not None:
        mesh.materials.append(mat)
    mesh.validate(verbose=False)
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    obj.scale = scale
    col.objects.link(obj)
    return obj


def add_box(name, size, loc, mat, col, rot=(0, 0, 0), bevel=0.0, segments=2, smooth=False):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts[:])
    if bevel > 0.0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=segments, affect="EDGES", clamp_overlap=True)
    return _finalize_bm(name, bm, mat, col, loc=loc, rot=rot, smooth=smooth or bevel > 0.0)


def add_cyl(name, r1, r2, height, loc, mat, col, rot=(0, 0, 0), segs=18, bevel=0.0, cap=True, smooth=True, scale=(1, 1, 1)):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=height)
    if scale != (1, 1, 1):
        bmesh.ops.scale(bm, vec=Vector(scale), verts=bm.verts[:])
    if bevel > 0.0 and cap:
        ring_edges = [e for e in bm.edges if len(e.link_faces) == 2 and abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-4]
        if ring_edges:
            bmesh.ops.bevel(bm, geom=ring_edges, offset=bevel, segments=1, affect="EDGES", clamp_overlap=True)
    return _finalize_bm(name, bm, mat, col, loc=loc, rot=rot, smooth=smooth)


def add_sphere(name, radius, loc, mat, col, scale=(1, 1, 1), segs=16, rings=10, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius)
    bmesh.ops.scale(bm, vec=Vector(scale), verts=bm.verts[:])
    return _finalize_bm(name, bm, mat, col, loc=loc, rot=rot, smooth=True)


def add_torus(name, major_r, minor_r, loc, mat, col, rot=(0, 0, 0), major_seg=28, minor_seg=10):
    bm = bmesh.new()
    rings = []
    for i in range(major_seg):
        theta = (i / major_seg) * math.tau
        ct, st = math.cos(theta), math.sin(theta)
        ring = []
        for j in range(minor_seg):
            phi = (j / minor_seg) * math.tau
            cp, sp = math.cos(phi), math.sin(phi)
            r = major_r + minor_r * cp
            ring.append(bm.verts.new((r * ct, r * st, minor_r * sp)))
        rings.append(ring)
    for i in range(major_seg):
        r0 = rings[i]
        r1 = rings[(i + 1) % major_seg]
        for j in range(minor_seg):
            jn = (j + 1) % minor_seg
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
    return _finalize_bm(name, bm, mat, col, loc=loc, rot=rot, smooth=True)


def add_tube(name, points, radii, mat, col, segs=10, cap=True):
    """Sweep a circular cross-section along 3D polyline points."""
    bm = bmesh.new()
    n = len(points)
    pts = [Vector(p) for p in points]
    rads = radii if isinstance(radii, (list, tuple)) else [radii] * n
    prev_up = Vector((0, 0, 1))
    rings = []
    for i in range(n):
        if i == 0:
            tan = (pts[1] - pts[0]).normalized()
        elif i == n - 1:
            tan = (pts[-1] - pts[-2]).normalized()
        else:
            tan = (pts[i + 1] - pts[i - 1]).normalized()
        if tan.length < 1e-6:
            tan = Vector((0, 0, 1))
        if abs(tan.dot(prev_up)) > 0.92:
            prev_up = Vector((1, 0, 0))
        side = tan.cross(prev_up).normalized()
        up = side.cross(tan).normalized()
        prev_up = up
        r = rads[i]
        ring = []
        for s in range(segs):
            a = (s / segs) * math.tau
            offset = (side * math.cos(a) + up * math.sin(a)) * r
            ring.append(bm.verts.new(pts[i] + offset))
        rings.append(ring)
    for i in range(n - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((rings[i][s], rings[i][sn], rings[i + 1][sn], rings[i + 1][s]))
    if cap:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    return _finalize_bm(name, bm, mat, col, smooth=True)


def add_label_quad(name, width, height, loc, mat, col, rot=(0, 0, 0)):
    """Planar label facing -Y (front toward camera in Blender, +Z in glTF)."""
    bm = bmesh.new()
    hw, hh = width * 0.5, height * 0.5
    v0 = bm.verts.new((-hw, 0.0, -hh))
    v1 = bm.verts.new((+hw, 0.0, -hh))
    v2 = bm.verts.new((+hw, 0.0, +hh))
    v3 = bm.verts.new((-hw, 0.0, +hh))
    f = bm.faces.new((v0, v1, v2, v3))
    uv_layer = bm.loops.layers.uv.verify()
    uvs = ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))
    for lp, uv in zip(f.loops, uvs):
        lp[uv_layer].uv = uv
    return _finalize_bm(name, bm, mat, col, loc=loc, rot=rot, smooth=False, auto_uv=False)


def add_label_disc(name, radius, loc, mat, col, rot=(0, 0, 0), segs=24):
    """Round badge disc facing -Y with exact [0..1] planar UV mapping."""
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
    return _finalize_bm(name, bm, mat, col, loc=loc, rot=rot, smooth=False, auto_uv=False)


def add_label_cyl_wrap(name, radius, height, loc, mat, col, rot=(0, 0, 0), segs=28, arc_rad=math.tau):
    """Cylindrical label centered at -Y (front), seam strictly at back (+Y), zero mirroring."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()
    hh = height * 0.5
    half_arc = arc_rad * 0.5
    bot_v = []
    top_v = []
    for i in range(segs + 1):
        u = i / segs
        theta = -half_arc + u * arc_rad
        x = math.sin(theta) * radius
        y = -math.cos(theta) * radius
        bot_v.append((bm.verts.new((x, y, -hh)), u))
        top_v.append((bm.verts.new((x, y, +hh)), u))
    for i in range(segs):
        vb0, u0 = bot_v[i]
        vb1, u1 = bot_v[i + 1]
        vt1, _ = top_v[i + 1]
        vt0, _ = top_v[i]
        f = bm.faces.new((vb0, vb1, vt1, vt0))
        uvs = ((u0, 0.0), (u1, 0.0), (u1, 1.0), (u0, 1.0))
        for lp, uv in zip(f.loops, uvs):
            lp[uv_layer].uv = uv
    return _finalize_bm(name, bm, mat, col, loc=loc, rot=rot, smooth=True, auto_uv=False)


def join_parts(parts, name, col, ground_z=True, target_height=None, rot_offset=(0, 0, 0)):
    """Join multiple mesh parts into one multi-material object grounded at Z=0."""
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    obj.data.name = name + "_Mesh"
    if obj.name not in col.objects:
        col.objects.link(obj)
    for c in list(obj.users_collection):
        if c != col:
            c.objects.unlink(obj)

    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    # Rotate if requested (baked into geometry)
    if any(abs(v) > 1e-5 for v in rot_offset):
        mat_r = Euler(rot_offset, "XYZ").to_matrix().to_4x4()
        obj.data.transform(mat_r)

    # Measure world bbox in mesh space
    coords = [v.co.copy() for v in obj.data.vertices]
    xs = [c.x for c in coords]
    ys = [c.y for c in coords]
    zs = [c.z for c in coords]
    cx = (min(xs) + max(xs)) * 0.5
    cy = (min(ys) + max(ys)) * 0.5
    min_z = min(zs)
    h = max(zs) - min_z

    if target_height is not None and h > 1e-5:
        s = target_height / h
        obj.data.transform(Matrix.Scale(s, 4))
        coords = [v.co.copy() for v in obj.data.vertices]
        xs = [c.x for c in coords]
        ys = [c.y for c in coords]
        zs = [c.z for c in coords]
        cx = (min(xs) + max(xs)) * 0.5
        cy = (min(ys) + max(ys)) * 0.5
        min_z = min(zs)

    tz = -min_z if ground_z else 0.0
    obj.data.transform(Matrix.Translation(Vector((-cx, -cy, tz))))
    obj.location = (0.0, 0.0, 0.0)
    obj.rotation_euler = (0.0, 0.0, 0.0)
    obj.scale = (1.0, 1.0, 1.0)
    obj.data.validate(verbose=False)
    obj.data.update()
    return obj


def make_star_prism(name, outer_r, inner_r, depth, loc, mat, col, points=5, bulge=0.018):
    """Puffy rounded 3D Pixar star facing -Y."""
    bm = bmesh.new()
    n = points * 2
    ring_front = []
    ring_back = []
    hy = depth * 0.5
    for i in range(n):
        ang = math.pi * 0.5 + (i / n) * math.tau
        r = outer_r if i % 2 == 0 else inner_r
        x = math.cos(ang) * r
        z = math.sin(ang) * r
        ring_front.append(bm.verts.new((x, -hy, z)))
        ring_back.append(bm.verts.new((x, +hy, z)))
    cf = bm.verts.new((0.0, -hy - bulge, 0.0))
    cb = bm.verts.new((0.0, +hy + bulge, 0.0))
    for i in range(n):
        inext = (i + 1) % n
        bm.faces.new((ring_front[i], ring_front[inext], cf))
        bm.faces.new((ring_back[inext], ring_back[i], cb))
        bm.faces.new((ring_front[inext], ring_front[i], ring_back[i], ring_back[inext]))
    return _finalize_bm(name, bm, mat, col, loc=loc, smooth=False)
