"""Generate the FRANKENSTEIN presentation (16:9 PPTX for Google Slides).

Six slides. Slide 1 introduces the game and its link; slides 2-5 pair up the
game elements (one per speaker) with why they exist, their link to the novel
and what they mean; slide 6 thanks the audience.

Run:  python presentation/build_deck.py
"""

from pathlib import Path

from PIL import Image
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = Path(__file__).resolve().parent
IMG_DIR = OUT_DIR / "img"

PAPER = RGBColor(0x0E, 0x10, 0x13)
INK = RGBColor(0xED, 0xEA, 0xE4)
BODY = RGBColor(0xB7, 0xB4, 0xAC)
MUTED = RGBColor(0x80, 0x7D, 0x76)
LINE = RGBColor(0x2B, 0x2F, 0x35)
PANEL = RGBColor(0x17, 0x1A, 0x1F)
ACCENT = RGBColor(0xC2, 0xA8, 0x78)

SANS = "Arial"
W, H = 13.333, 7.5
M = 0.8
CW = W - 2 * M
URL = "hahuyphananh.github.io/frankenstein-game"
URL_FULL = "https://hahuyphananh.github.io/frankenstein-game/"
TOTAL = 6


def add_slide(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = PAPER
    return slide


def add_transition(slide, effect="fade", speed="med"):
    sld = slide._element
    trans = sld.makeelement(qn("p:transition"), {})
    trans.set("spd", speed)
    trans.append(sld.makeelement(qn(f"p:{effect}"), {}))
    sld.append(trans)


def _spacing(run, hundredths):
    rPr = run._r.get_or_add_rPr()
    rPr.set("spc", str(int(hundredths)))


def textbox(slide, x, y, w, h, anchor=MSO_ANCHOR.TOP):
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = box.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = anchor
    tf.margin_left = 0
    tf.margin_right = 0
    tf.margin_top = 0
    tf.margin_bottom = 0
    return tf


def para(tf, text, *, size=16, color=BODY, bold=False, italic=False,
         space_before=0, align=PP_ALIGN.LEFT, spacing=0, line=None, first=False):
    p = tf.paragraphs[0] if first else tf.add_paragraph()
    p.alignment = align
    p.space_before = Pt(space_before)
    if line:
        p.line_spacing = line
    run = p.add_run()
    run.text = text
    run.font.name = SANS
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.italic = italic
    run.font.color.rgb = color
    if spacing:
        _spacing(run, spacing)
    return p


def rect(slide, x, y, w, h, color, *, shape=MSO_SHAPE.RECTANGLE, line_color=None):
    shp = slide.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
    shp.fill.solid()
    shp.fill.fore_color.rgb = color
    if line_color is None:
        shp.line.fill.background()
    else:
        shp.line.color.rgb = line_color
        shp.line.width = Pt(0.75)
    shp.shadow.inherit = False
    return shp


def picture(slide, path, x, y, w, caption=None):
    pic = slide.shapes.add_picture(str(path), Inches(x), Inches(y), width=Inches(w))
    pic.line.color.rgb = LINE
    pic.line.width = Pt(1)
    if caption:
        px_w, px_h = pic.image.size
        used_h = w * px_h / px_w
        tf = textbox(slide, x, y + used_h + 0.14, w, 0.3)
        para(tf, caption, size=9, color=MUTED, first=True)
    return pic


def label(slide, text, y=0.52):
    tf = textbox(slide, M, y, CW - 1.6, 0.25)
    para(tf, text.upper(), size=8.5, color=MUTED, bold=True, spacing=180, first=True)


def title(slide, text, y=0.92, size=29, w=11.6):
    tf = textbox(slide, M, y, w, 1.4)
    para(tf, text, size=size, color=INK, bold=True, line=1.06, first=True)


def element(slide, x, y, name, lines, w=5.6):
    """One game element: its name, then why / novel / meaning."""
    tf = textbox(slide, x, y, w, 0.3)
    para(tf, name, size=14, color=INK, bold=True, first=True)
    ty = y + 0.36
    for head, text in lines:
        tf = textbox(slide, x, ty, w, 0.4)
        p = tf.paragraphs[0]
        p.line_spacing = 1.2
        r1 = p.add_run()
        r1.text = head + "  "
        r1.font.name = SANS
        r1.font.size = Pt(7.5)
        r1.font.bold = True
        r1.font.color.rgb = ACCENT
        _spacing(r1, 150)
        r2 = p.add_run()
        r2.text = text
        r2.font.name = SANS
        r2.font.size = Pt(12.5)
        r2.font.color.rgb = BODY
        ty += 0.42


def stat(slide, number, caption, *, x, y=2.35, h=1.9):
    rect(slide, x, y, 0.03, h, ACCENT)
    tf = textbox(slide, x + 0.38, y - 0.12, 2.6, 1.1)
    para(tf, number, size=58, color=ACCENT, bold=True, line=1.0, first=True)
    tf = textbox(slide, x + 0.38, y + 0.95, 2.6, 0.8)
    para(tf, caption, size=11, color=MUTED, line=1.35, first=True)


def footer(slide, n):
    tf = textbox(slide, W - M - 1.0, H - 0.5, 1.0, 0.25)
    para(tf, f"{n} / {TOTAL}", size=7.5, color=MUTED, bold=True, spacing=120,
         align=PP_ALIGN.RIGHT, first=True)


def notes(slide, text):
    slide.notes_slide.notes_text_frame.text = text


def prepare_images():
    IMG_DIR.mkdir(parents=True, exist_ok=True)
    src = ROOT / "screenshots" / "rage-wake.png"
    if not src.exists():
        raise SystemExit(f"Capture introuvable : {src}")
    with Image.open(src) as im:
        board = im.crop((250, 190, 1172, 690))
        board.save(IMG_DIR / "board.png")
        # zooms around the two actors (source coordinates), doubled so the
        # pixel art stays crisp when projected
        # Henri, la personne protégée, avec son étiquette au-dessus
        im.crop((485, 480, 715, 680)).resize((460, 400), Image.NEAREST).save(
            IMG_DIR / "person.png")
        im.crop((490, 280, 720, 480)).resize((460, 400), Image.NEAREST).save(
            IMG_DIR / "victor.png")


def build():
    prepare_images()
    prs = Presentation()
    prs.slide_width = Inches(W)
    prs.slide_height = Inches(H)

    # 01 — accueil -----------------------------------------------------------
    s = add_slide(prs)
    label(s, "01 · Le jeu")
    tf = textbox(s, M, 0.95, 6.4, 1.2)
    para(tf, "Projet créatif", size=34, color=INK, bold=True, line=1.06, first=True)
    tf = textbox(s, M, 1.72, 6.4, 0.8)
    para(tf, "Frankenstein, un jeu d'arcade en 2D", size=16, color=MUTED, first=True)
    para(tf, "Fait par Huy Phan Anh Ha et Derek Tsung", size=13, color=ACCENT,
         space_before=6)

    tf = textbox(s, M, 2.7, 5.9, 1.5)
    para(tf, "Vous êtes la Créature. Il faut échapper à Victor et atteindre la "
             "personne qu'il protège. Un seul contact et la partie s'arrête.",
         size=14, color=BODY, line=1.45, first=True)

    tf = textbox(s, M, 3.85, 6.0, 0.3)
    p = tf.paragraphs[0]
    r1 = p.add_run()
    r1.text = "Jouer au jeu : "
    r1.font.name = SANS
    r1.font.size = Pt(10.5)
    r1.font.color.rgb = MUTED
    r2 = p.add_run()
    r2.text = URL
    r2.font.name = SANS
    r2.font.size = Pt(10.5)
    r2.font.bold = True
    r2.font.color.rgb = ACCENT
    r2.hyperlink.address = URL_FULL


    picture(s, ROOT / "screenshots" / "rage-wake-closeup.png", 7.0, 2.05, 5.5,
            caption="En jeu : la traque, de nuit.")

    footer(s, 1)
    notes(s, "Bonjour. Notre projet est un jeu d'arcade inspiré de Frankenstein : "
             "on joue la Créature dans un village la nuit. Le lien est à l'écran. "
             "On va prendre quatre éléments du jeu et expliquer pourquoi ils sont "
             "là. Derek : le village, la ruée, Victor, les fins. Huy : la Créature, "
             "la vie unique, la personne protégée, le chrono.")
    add_transition(s)

    # 02 — village + créature ------------------------------------------------
    s = add_slide(prs)
    label(s, "02 · Le village et la Créature")
    title(s, "Le village enferme, la Créature obéit au joueur")
    element(s, M, 2.05, "Le village", [
        ("POURQUOI", "Huit plans de 25 × 15 cases : chaque carrefour est un choix."),
        ("ROMAN", "Le village est le lieu du rejet, pas un décor gothique."),
        ("SENS", "Un monde déjà construit, sans place prévue pour elle."),
    ])
    element(s, M, 3.95, "On joue la Créature", [
        ("POURQUOI", "Elle ne parle jamais en son nom : trois récits la racontent."),
        ("ROMAN", "Lui donner la main, c'est lui rendre une voix."),
        ("SENS", "Le monstre dont on parle devient un sujet qui agit."),
    ])
    picture(s, IMG_DIR / "board.png", 7.0, 2.05, 5.5,
            caption="Le village, vu du dessus.")
    notes(s, "Derek : le village. Huit plans différents, un labyrinthe, pour que "
             "chaque carrefour soit un choix. Dans le roman, le village n'est pas "
             "un décor : c'est là qu'on la chasse. Huy : la Créature. Le joueur la "
             "dirige, alors que dans le roman elle ne parle jamais en son nom. "
             "Là, elle agit, et c'est nous qui décidons.")
    footer(s, 2)
    add_transition(s)

    # 03 — ruée + vie unique ------------------------------------------------
    s = add_slide(prs)
    label(s, "03 · La ruée et la vie unique")
    title(s, "La ruée abîme le décor, une seule vie rend tout définitif")
    element(s, M, 2.05, "La ruée", [
        ("POURQUOI", "0,65 s à 2,2× la vitesse, jusqu'à quatre murs brisés."),
        ("ROMAN", "Sa force surhumaine est aussi ce qui la rend monstrueuse."),
        ("SENS", "Les murs qu'elle casse restent ouverts, même pour Victor."),
    ])
    element(s, M, 3.95, "Une seule vie", [
        ("POURQUOI", "Un contact avec Victor et la partie s'arrête."),
        ("ROMAN", "La Créature n'a qu'une existence, et personne ne la répare."),
        ("SENS", "Ce n'est pas une punition, c'est de l'irréversible."),
    ])
    picture(s, IMG_DIR / "victor.png", 8.15, 2.05, 4.2,
            caption="Victor en Rage, derrière vous.")
    notes(s, "Derek : la ruée. Moins d'une seconde pour traverser les murs. On l'a "
             "ajoutée parce qu'à la course, Victor gagne toujours. Les murs cassés "
             "restent cassés, donc il peut passer aussi. Huy : une seule vie. On a "
             "retiré les vies multiples de l'arcade : une erreur et c'est fini, "
             "comme dans le roman, où personne ne répare la Créature.")
    footer(s, 3)
    add_transition(s)

    # 04 — Victor + personne protégée ---------------------------------------
    s = add_slide(prs)
    label(s, "04 · Victor et la personne protégée")
    title(s, "Victor traque sans relâche, l'enjeu est une personne")
    element(s, M, 2.05, "Victor", [
        ("POURQUOI", "Quatre pouvoirs en cycle : Rage, Éclair, Brume, Serment."),
        ("ROMAN", "Fureur (ch. 10, 23), étincelle de vie (ch. 4), brume des glaciers, serment des noces (ch. 20)."),
        ("SENS", "Sa culpabilité tourne en boucle : il ne s'arrête jamais."),
    ])
    element(s, M, 3.95, "La personne protégée", [
        ("POURQUOI", "Elizabeth, Henri ou William, tiré au sort : la partie a un enjeu."),
        ("ROMAN", "La Créature frappe ce que Victor aime, pas Victor lui-même."),
        ("SENS", "La vengeance vise les innocents, jamais l'auteur du mal."),
    ])
    picture(s, IMG_DIR / "person.png", 8.15, 2.05, 4.2,
            caption="La personne protégée, avec son étiquette.")
    notes(s, "Derek : Victor. Il change de pouvoir toutes les trois secondes, et "
             "chaque pouvoir vient du roman : la fureur du Montanvert (ch. 10) et "
             "la rage qui le prend après Elizabeth (ch. 23), l'étincelle de vie "
             "(ch. 4), la brume des glaciers, et le serment de la Créature d'être là "
             "la nuit des noces (ch. 20). Le serment vient avant la mort d'Elizabeth, "
             "la rage de vengeance après. Huy : la personne protégée. Elle change "
             "à chaque partie. Et c'est la logique du roman : la Créature ne frappe "
             "pas Victor, elle frappe ceux qu'il aime.")
    footer(s, 4)
    add_transition(s)

    # 05 — fins + chrono -----------------------------------------------------
    s = add_slide(prs)
    label(s, "05 · Les fins et le chrono")
    title(s, "Les fins refusent la victoire, le chrono invite à recommencer")
    element(s, M, 2.05, "Les fins", [
        ("POURQUOI", "Six fins : capture, interception, temps écoulé ou arrivée."),
        ("ROMAN", "Shelley ne propose aucune bonne sortie, le jeu non plus."),
        ("SENS", "Gagner pour la Créature, c'est perdre pour tout le monde."),
    ], w=6.6)
    element(s, M, 3.95, "Le chrono", [
        ("POURQUOI", "Un temps et un record par difficulté, gardé sur l'appareil."),
        ("ROMAN", "Le mythe de Frankenstein est aussi celui du progrès sans fin."),
        ("SENS", "On rejoue pour battre un chiffre, jamais pour sauver quelqu'un."),
    ], w=6.6)
    stat(s, "6", "fins différentes,\naucune victoire nette", x=8.7, y=2.3)
    stat(s, "3", "difficultés,\nchacune avec son record", x=8.7, y=4.35, h=1.6)
    notes(s, "Derek : les fins. Il y en a six, et aucune ne ressemble à une "
             "victoire. Si on atteint la personne, la Créature gagne, mais tout le "
             "monde perd. Huy : le chrono. Un temps, un record, trois difficultés. "
             "Ça donne envie de recommencer, et c'est un peu la morale du livre : "
             "on améliore un chiffre, on ne sauve personne.")
    footer(s, 5)
    add_transition(s)

    # 06 — merci -------------------------------------------------------------
    s = add_slide(prs)
    label(s, "06 · Merci")
    tf = textbox(s, M, 1.7, 11.0, 1.2)
    para(tf, "Merci de nous avoir écoutés", size=44, color=INK, bold=True,
         line=1.05, first=True)
    rect(s, M, 3.05, 1.2, 0.03, ACCENT)

    tf = textbox(s, M, 3.45, 6.0, 0.3)
    para(tf, "JOUER AU JEU", size=8.5, color=MUTED, bold=True, spacing=180,
         first=True)

    tf = textbox(s, M, 3.8, CW, 0.7)
    p = tf.paragraphs[0]
    link = p.add_run()
    link.text = URL
    link.font.name = SANS
    link.font.size = Pt(30)
    link.font.bold = True
    link.font.color.rgb = ACCENT
    link.hyperlink.address = URL_FULL

    tf = textbox(s, M, 4.75, CW, 0.4)
    para(tf, "Le jeu s'ouvre dans le navigateur, sans installation.", size=12,
         color=BODY, first=True)
    notes(s, "Merci de nous avoir écoutés. Le lien du jeu est à l'écran : il "
             "s'ouvre directement dans le navigateur. On répond maintenant à vos "
             "questions.")
    footer(s, 6)
    add_transition(s)

    out = OUT_DIR / "Frankenstein_presentation.pptx"
    prs.save(out)
    print(f"Saved {out} ({len(prs.slides)} slides)")


if __name__ == "__main__":
    build()
