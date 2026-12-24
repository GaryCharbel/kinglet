"""Draws the README illustrations (concept art) from the mascot sprite atlas.

Run:  python tools/art/readme_art.py
Writes docs/img/hero.gif, docs/img/sites.gif and docs/img/moods.gif.
Everything is drawn on a small pixel grid and scaled up with no smoothing.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
OUT = HERE.parent.parent / "docs" / "img"
SCALE = 4
TICK_MS = 100
TICKS = 20  # one 2 s loop

BG = (10, 6, 34)
PANEL = (20, 12, 44)
PANEL_HOT = (27, 16, 56)
EDGE = (58, 42, 107)
VIOLET = (143, 123, 224)
LAVENDER = (187, 170, 245)
WHITE = (236, 230, 255)
RED = (255, 59, 59)
GOLD = (230, 176, 60)
DARK = (20, 10, 40)

ATLAS = Image.open(HERE / "mascot-atlas.png").convert("RGBA")
FW, FH = 30, 15
REG = ImageFont.truetype(str(HERE / "Silkscreen-Regular.ttf"), 8)
BOLD = ImageFont.truetype(str(HERE / "Silkscreen-Bold.ttf"), 8)
BIG = ImageFont.truetype(str(HERE / "Silkscreen-Bold.ttf"), 32)

# row in the atlas, and how many ticks each frame is held
MOODS = {
    "idle": (0, [12, 8]),
    "music": (2, [5, 5, 5, 5]),
    "grumpy": (3, [20]),
    "sleep": (4, [7, 7, 6]),
    "cheer": (5, [6, 7, 7]),
}


def frame(mood, tick, zoom=2):
    row, holds = MOODS[mood]
    t = tick % sum(holds)
    col = 0
    for i, h in enumerate(holds):
        if t < h:
            col = i
            break
        t -= h
    im = ATLAS.crop((col * FW, row * FH, col * FW + FW, row * FH + FH))
    return im.resize((FW * zoom, FH * zoom), Image.NEAREST)


def text(d, xy, s, font=REG, fill=WHITE, anchor="la"):
    d.text(xy, s, font=font, fill=fill, anchor=anchor)


def canvas(w, h):
    im = Image.new("RGBA", (w, h), BG + (255,))
    d = ImageDraw.Draw(im)
    d.fontmode = "1"  # no smoothing: crisp pixel type
    return im, d


def box(d, x, y, w, h, fill=PANEL, edge=EDGE):
    d.rectangle((x + 1, y, x + w - 2, y + h - 1), fill=fill)
    d.rectangle((x, y + 1, x + w - 1, y + h - 2), fill=fill)
    d.line((x + 1, y, x + w - 2, y), fill=edge)
    d.line((x + 1, y + h - 1, x + w - 2, y + h - 1), fill=edge)
    d.line((x, y + 1, x, y + h - 2), fill=edge)
    d.line((x + w - 1, y + 1, x + w - 1, y + h - 2), fill=edge)


def sign(d, cx, bottom, s, fill=PANEL_HOT, edge=VIOLET, ink=WHITE):
    """A speech sign centred on cx whose bottom edge sits at `bottom`."""
    w = int(d.textlength(s, font=REG)) + 10
    x = cx - w // 2
    box(d, x, bottom - 15, w, 15, fill=fill, edge=edge)
    text(d, (x + 5, bottom - 12), s, font=REG, fill=ink)
    d.rectangle((cx - 1, bottom, cx, bottom + 1), fill=edge)


def save(frames, name):
    big = [f.resize((f.width * SCALE, f.height * SCALE), Image.NEAREST).convert("P", palette=Image.ADAPTIVE, colors=64) for f in frames]
    OUT.mkdir(parents=True, exist_ok=True)
    big[0].save(OUT / name, save_all=True, append_images=big[1:], duration=TICK_MS, loop=0, optimize=True)
    print(name, big[0].size, (OUT / name).stat().st_size, "bytes")


def hero():
    W, H = 360, 112
    frames = []
    for t in range(TICKS * 2):
        im, d = canvas(W, H)
        box(d, 8, 8, W - 16, H - 16)
        # browser top bar
        d.line((9, 21, W - 10, 21), fill=EDGE)
        for i, c in enumerate((RED, VIOLET, LAVENDER)):
            d.rectangle((14 + i * 6, 13, 16 + i * 6, 15), fill=c)
        box(d, 40, 11, 190, 8, fill=BG, edge=EDGE)
        text(d, (22, 28), "KINGLET", font=BIG, fill=WHITE)
        text(d, (24, 64), "A TINY TYRANT FOR YOUR TABS", fill=VIOLET)
        # floor = bottom edge of the page
        d.line((9, H - 14, W - 10, H - 14), fill=EDGE)
        mood = "idle"
        # walk in from the right during the first half, then stand
        x = 250 if t >= 12 else 286 - t * 3
        m = frame(mood, t)
        im.alpha_composite(m, (x, H - 14 - m.height))
        if t >= 16:
            sign(d, x + 30, H - 14 - m.height - 4, "BROWSE, PEASANT.")
        frames.append(im)
    save(frames, "hero.gif")


def chest(d, x, y):
    d.rectangle((x, y + 3, x + 11, y + 9), fill=GOLD)
    d.rectangle((x + 1, y, x + 10, y + 3), fill=(176, 128, 40))
    d.line((x, y + 3, x + 11, y + 3), fill=DARK)
    d.rectangle((x + 5, y + 2, x + 6, y + 5), fill=WHITE)
    d.rectangle((x, y, x + 11, y + 9), outline=DARK)


def sites():
    W, H = 360, 92
    cols = [
        ("TWITCH", "cheer", "CHEST SEIZED."),
        ("YOUTUBE", "music", "DECENT TUNE."),
        ("GITHUB", "idle", "ALL GREEN."),
    ]
    frames = []
    for t in range(TICKS):
        im, d = canvas(W, H)
        for i, (label, mood, line) in enumerate(cols):
            x = 6 + i * 117
            box(d, x, 6, 114, H - 12)
            text(d, (x + 6, 10), label, font=BOLD, fill=VIOLET)
            d.rectangle((x + 104, 12, x + 106, 14), fill=RED)  # live dot
            floor = H - 16
            d.line((x + 1, floor, x + 112, floor), fill=EDGE)
            m = frame(mood, t)
            mx = x + 57 - 30
            im.alpha_composite(m, (mx, floor - m.height))
            sign(d, x + 57, floor - m.height - 4, line)
            if label == "TWITCH":
                chest(d, x + 94, floor - 10)
        frames.append(im)
    save(frames, "sites.gif")


def moods():
    W, H = 360, 62
    cols = [("IDLE", "idle"), ("FED", "cheer"), ("HUNGRY", "grumpy"), ("ASLEEP", "sleep")]
    frames = []
    for t in range(TICKS):
        im, d = canvas(W, H)
        for i, (label, mood) in enumerate(cols):
            x = 6 + i * 88
            box(d, x, 6, 84, H - 12)
            m = frame(mood, t)
            im.alpha_composite(m, (x + 42 - 30, 12))
            text(d, (x + 42, H - 18), label, font=BOLD, fill=LAVENDER, anchor="ma")
        frames.append(im)
    save(frames, "moods.gif")


if __name__ == "__main__":
    hero()
    sites()
    moods()
