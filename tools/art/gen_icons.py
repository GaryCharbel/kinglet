"""Draws the extension's icons on whole-pixel grids.

Run:  python tools/art/gen_icons.py

The icons are approved artwork. Their pixels are pinned in icons.json next
to this script: the script builds every icon in memory, compares each with
its pinned hash, and writes the files to public/icon only when all of them
match. A changed drawing therefore fails here until it has been approved
and its entry in icons.json updated.

Directions
  A  the mascot's head on a transparent background, hand-drawn at 16 px;
     the 32 and 48 px icons are that drawing at x2 and x3.
  B  a close-up on a dark violet tile, hand-drawn at 16 px; the 128 px icon
     is that drawing at x8.
Each has an "off" variant (dimmed, eyes not red) for when the extension is
switched off.
"""
import hashlib
import json
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
OUT = HERE.parent.parent / "public" / "icon"
PINS = HERE / "icons.json"

PAL = {
    ".": None,
    "a": "#e8b23e",  # crown gold
    "d": "#a8741f",  # crown shade
    "c": "#2fd37f",  # gem
    "b": "#140a2a",  # outline
    "e": "#5a3fb0",  # hood
    "f": "#3a2780",  # hood shade
    "g": "#b7a3ff",  # face
    "h": "#ff2e3a",  # eye
    "j": "#f4f0ff",  # tooth
    "k": "#2a0c26",  # mouth
    "l": "#e07a9a",  # tongue
    "m": "#8c76e6",  # chin shade
    "T": "#140C2C",  # tile fill
    "E": "#3A2A6B",  # tile edge
}

A16 = [
    ".a..a..a........",
    ".aa.a.aa...bbbb.",
    ".acaaaca..beffb.",
    ".ddddddd.beeffb.",
    "..bbbbbbbbeeeffb",
    ".beeeeeeeeeeeffb",
    "beegggggggggeffb",
    "beegbbgggbbgeffb",
    "beeghhggghhgeffb",
    "beeghhggghhgeffb",
    "beegjkjkjkjgeffb",
    ".beggkklkkggefb.",
    "..begggggggefb..",
    "...bbmmmmmmfbb..",
    ".....bbbbbbb....",
    "................",
]

B16 = [
    ".EEEEEEEEEEEEEE.",
    "ETTTaTTaaTTaTTTE",
    "ETTTaaaaaaaaTTTE",
    "ETTTacaaaacaTTTE",
    "ETTTddddddddTTTE",
    "ETTeeeeeeeeeeTTE",
    "ETeeggggggggeeTE",
    "ETegbbggggbbgeTE",
    "ETeghhgggghhgeTE",
    "ETeghhgggghhgeTE",
    "ETeggggggggggeTE",
    "ETegjkjkkjkjgeTE",
    "ETeggkkllkkggeTE",
    "ETTeemmmmmmeeTTE",
    "ETTTTTTTTTTTTTTE",
    ".EEEEEEEEEEEEEE.",
]


def rgba(hexcol):
    h = hexcol.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255)


def from_rows(rows):
    h, w = len(rows), len(rows[0])
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    for y, row in enumerate(rows):
        assert len(row) == w, (y, row, len(row))
        for x, ch in enumerate(row):
            col = PAL[ch]
            if col:
                im.putpixel((x, y), rgba(col))
    return im


def scale(im, n):
    return im.resize((im.width * n, im.height * n), Image.NEAREST)


EYES = {rgba("#ff2e3a")[:3]}


def off(im):
    """Dimmed, colourless version: every colour goes to a violet-grey of its own brightness."""
    out = im.copy()
    px = out.load()
    for y in range(out.height):
        for x in range(out.width):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            if (r, g, b) in EYES:
                px[x, y] = (86, 80, 104, 255)  # eyes go dark: clearly "not glowing"
                continue
            lum = (r * 299 + g * 587 + b * 114) // 1000
            # Compress the range so it sits back but stays visible on dark toolbars.
            lum = 58 + lum * 125 // 255
            px[x, y] = (lum, lum * 235 // 255, min(255, lum + 18), 255)
    return out


def build():
    """Every shipped icon, by file name."""
    a16, b16 = from_rows(A16), from_rows(B16)
    on = {
        "16.png": a16,
        "32.png": scale(a16, 2),
        "48.png": scale(a16, 3),
        "128.png": scale(b16, 8),
    }
    icons = dict(on)
    for name, im in on.items():
        icons[f"off-{name}"] = off(im)
    return icons


def pixel_hash(im):
    """SHA-256 of the decoded RGBA pixels, row by row."""
    return hashlib.sha256(im.convert("RGBA").tobytes()).hexdigest()


def main():
    pins = {entry["file"]: entry for entry in json.loads(PINS.read_text(encoding="utf-8"))["icons"]}
    icons = build()
    problems = []
    for name in sorted(set(pins) | set(icons)):
        if name not in pins:
            problems.append(f"{name}: drawn here but not listed in {PINS.name}")
        elif name not in icons:
            problems.append(f"{name}: listed in {PINS.name} but not drawn here")
        elif pins[name].get("status") != "approved":
            problems.append(f"{name}: not marked approved in {PINS.name}")
        elif icons[name].size != (pins[name]["size"], pins[name]["size"]):
            problems.append(f"{name}: is {icons[name].size[0]} px, {PINS.name} says {pins[name]['size']} px")
        elif pixel_hash(icons[name]) != pins[name]["sha256"]:
            problems.append(f"{name}: its pixels differ from the approved ones")
    if problems:
        print("Icons were NOT written:")
        for problem in problems:
            print(f"  - {problem}")
        print(f"A changed icon needs approval first, then its entry in {PINS.name} is updated.")
        return 1
    OUT.mkdir(parents=True, exist_ok=True)
    for name, im in icons.items():
        im.save(OUT / name)
    print(f"Wrote {len(icons)} approved icons to {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
