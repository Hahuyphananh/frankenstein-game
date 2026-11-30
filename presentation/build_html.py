"""Render the generated PPTX to a self-contained HTML page (Chrome preview).

The deck is read back from Frankenstein_presentation.pptx, so what you see in
the browser is the actual file. No speaker notes are shown; each slide carries
its own script. Slides fade in as you scroll.

Run: python presentation/build_html.py
"""

import base64
from pathlib import Path

from pptx import Presentation

HERE = Path(__file__).resolve().parent
PPTX = HERE / "Frankenstein_presentation.pptx"
OUT = HERE / "apercu.html"

PX_PER_IN = 100.0
PX_PER_PT = PX_PER_IN / 72.0
STAGE = 1333.33
A_NS = "{http://schemas.openxmlformats.org/drawingml/2006/main}"


def u(value_px):
    """Pixels on the 1333px stage -> container query units."""
    return f"{value_px * 100 / STAGE:.3f}cqw"


def px(emu):
    return emu / 914400 * PX_PER_IN


def color_of(color, fallback=None):
    try:
        c = color.rgb
        return f"#{c[0]:02x}{c[1]:02x}{c[2]:02x}"
    except Exception:
        return fallback


def alpha_of(shape):
    el = shape._element.xml
    marker = '<a:alpha val="'
    if marker in el:
        start = el.index(marker) + len(marker)
        return int(el[start:el.index('"', start)]) / 100000
    return None


def esc(text):
    return (text.replace("&", "&amp;").replace("<", "&lt;")
            .replace(">", "&gt;").replace("\n", "<br>"))


def run_html(run):
    style = []
    font = run.font
    if font.name:
        style.append(f"font-family:'{font.name}',Arial,sans-serif")
    if font.size:
        style.append(f"font-size:{font.size.pt * PX_PER_PT * 100 / STAGE:.3f}cqw")
    if font.bold:
        style.append("font-weight:700")
    if font.italic:
        style.append("font-style:italic")
    col = color_of(font.color) if font.color and font.color.type is not None else None
    if col:
        style.append(f"color:{col}")
    rpr = run._r.find(f"{A_NS}rPr")
    spc = rpr.get("spc") if rpr is not None else None
    if spc:
        style.append(
            f"letter-spacing:{int(spc) / 100 * PX_PER_PT * 100 / STAGE:.3f}cqw")
    text = esc(run.text)
    link = getattr(run.hyperlink, "address", None)
    if link:
        text = f'<a href="{link}" style="color:inherit">{text}</a>'
    return f"<span style=\"{';'.join(style)}\">{text}</span>"


def textframe_html(shape):
    tf = shape.text_frame
    parts = []
    align = {1: "left", 2: "center", 3: "right"}
    for p in tf.paragraphs:
        runs = "".join(run_html(r) for r in p.runs)
        if not runs.strip():
            continue
        style = ["margin:0"]
        if p.space_before:
            style.append(f"margin-top:{u(p.space_before.pt * PX_PER_PT)}")
        if isinstance(p.line_spacing, float):
            style.append(f"line-height:{p.line_spacing:.2f}")
        a = align.get(p.alignment)
        if a:
            style.append(f"text-align:{a}")
        parts.append(f"<p style=\"{';'.join(style)}\">{runs}</p>")
    return "".join(parts)


def shape_html(shape, assets):
    x, y, w, h = px(shape.left), px(shape.top), px(shape.width), px(shape.height)

    if shape.shape_type == 13 and hasattr(shape, "image"):
        key = f"img{len(assets)}"
        assets[key] = base64.b64encode(shape.image.blob).decode("ascii")
        return (f'<img src="data:image/{shape.image.ext};base64,{{{key}}}" '
                f'style="position:absolute;left:{u(x)};top:{u(y)};'
                f'width:{u(w)};height:{u(h)}">')

    if shape.has_text_frame and shape.text_frame.text.strip():
        align = "center" if shape.text_frame.vertical_anchor == 3 else "flex-start"
        prefix = ""
        if shape.shape_type in (1, 5):  # autoshape with a fill behind its text
            fill = color_of(shape.fill.fore_color, "#15171a") or "#15171a"
            radius = "border-radius:999px;" if shape.shape_type == 5 else ""
            prefix = (f'<div style="position:absolute;left:{u(x)};top:{u(y)};'
                      f'width:{u(w)};height:{u(h)};background:{fill};'
                      f'{radius}"></div>')
        return prefix + (f'<div style="position:absolute;left:{u(x)};top:{u(y)};'
                         f'width:{u(w)};height:{u(h)};color:#b7b4ac;'
                         f'font-size:1.05cqw;line-height:1.2;display:flex;'
                         f'flex-direction:column;justify-content:{align}">'
                         f'{textframe_html(shape)}</div>')

    fill = color_of(shape.fill.fore_color, "#ffffff") or "#ffffff"
    alpha = alpha_of(shape)
    border = "none"
    try:
        line_col = color_of(shape.line.color)
        if line_col:
            border = f"1px solid {line_col}"
    except Exception:
        pass
    extra = ""
    if shape.shape_type == 5:  # rounded rectangle
        extra = "border-radius:999px;"
    return (f'<div style="position:absolute;left:{u(x)};top:{u(y)};'
            f'width:{u(w)};height:{u(h)};background:{fill};'
            f'{f"opacity:{alpha};" if alpha else ""}{extra}'
            f'border:{border}"></div>')


def build():
    prs = Presentation(str(PPTX))
    slides = []

    for index, slide in enumerate(prs.slides, start=1):
        bg = "#f7f5f0"
        try:
            bg = color_of(slide.background.fill.fore_color, bg) or bg
        except Exception:
            pass
        assets = {}
        body = "".join(shape_html(s, assets) for s in slide.shapes)
        for key, data in assets.items():
            body = body.replace("{" + key + "}", data)
        slides.append(
            f'<section class="slide" style="background:{bg}">{body}</section>')

    html = f"""<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>Projet créatif — Frankenstein</title>
<style>
  :root {{ color-scheme: light; }}
  * {{ box-sizing: border-box; }}
  body {{
    margin: 0; padding: 26px 0 70px;
    background: #08090b; color: #edeae4;
    font-family: Arial, Helvetica, sans-serif;
  }}
  header {{
    max-width: 1100px; margin: 0 auto 20px; padding: 0 20px;
    display: flex; align-items: baseline; gap: 16px; flex-wrap: wrap;
  }}
  header h1 {{ font-size: 15px; font-weight: 700; margin: 0; letter-spacing: .01em; }}
  header p {{
    margin: 0; color: #807d76; font-size: 11px;
    letter-spacing: .14em; text-transform: uppercase;
  }}
  .slide-wrap {{ max-width: 1100px; margin: 0 auto 34px; padding: 0 20px; }}
  .slide {{
    position: relative; width: 100%; aspect-ratio: 16 / 9;
    container-type: inline-size; overflow: hidden;
    box-shadow: 0 16px 38px rgba(0, 0, 0, .55);
    outline: 1px solid #1f2328;
    opacity: 0; transform: translateY(22px);
    transition: opacity .55s ease, transform .55s ease;
  }}
  .slide.in {{ opacity: 1; transform: none; }}
  .meta {{
    max-width: 1100px; margin: -18px auto 0; padding: 0 20px 0 36px;
    color: #8a8880; font-size: 10px; letter-spacing: .14em; text-transform: uppercase;
  }}
</style>
</head>
<body>
  <header>
    <h1>Projet créatif</h1>
    <p>{len(prs.slides)} diapositives · 16:9</p>
  </header>
  {"".join(f'<div class="slide-wrap">{s}</div>' for s in slides)}
<script>
  const slides = document.querySelectorAll('.slide');
  if ('IntersectionObserver' in window) {{
    const io = new IntersectionObserver((entries) => {{
      for (const e of entries) if (e.isIntersecting) e.target.classList.add('in');
    }}, {{ threshold: 0.15 }});
    slides.forEach((s) => io.observe(s));
  }}
  // safety net: never leave a slide hidden
  setTimeout(() => slides.forEach((s) => s.classList.add('in')), 1200);
</script>
</body>
</html>
"""
    OUT.write_text(html, encoding="utf-8")
    print(f"Wrote {OUT} ({len(prs.slides)} slides)")


if __name__ == "__main__":
    build()
