"""Kinglet sprite sheet: every animation row (0-19) and the props row (20).

Every frame is built from explicit pixel rows and a few small helpers, so the
art is reproducible and editable. Needs Pillow. Run from the repository root:

    python tools/art/gen_sheet.py

The sheet is built in memory and checked first. Only when every check passes
are assets/mascot/sheet.png and assets/mascot/sheet.json written; a failed run
exits with status 1 and leaves both files exactly as they were. Review
previews (contact sheet, GIFs, filmstrips) always go to the git-ignored
.art-preview/ folder, so a rejected build can still be looked at; they are
drawn last, after the result of the checks has been printed.

Approved rows are pinned by hash in APPROVED_HASHES and APPROVED_PROPS_HASH.
The run fails if a single approved pixel changes, and the hashes written to
the metadata are those pinned values, never ones taken from the new image.
"""
import hashlib
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
ASSETS = ROOT / "assets" / "mascot"
PREVIEWS = ROOT / ".art-preview"  # git-ignored: review material, never shipped
SHEET_PNG, SHEET_JSON = "sheet.png", "sheet.json"
NEWLINE = chr(10)  # the metadata is written with LF on every platform

CELL_W, CELL_H = 48, 40
COLUMNS = 8
ROWS = 21  # rows 0-19 are animations, row 20 holds the props
ANCHOR = (24, 40)

# ---------------------------------------------------------------- palette --
# a..o are the 15 colours of the existing head atlas, unchanged.
PALETTE = {
    "a": "#140a2a",  # outline
    "b": "#b7a3ff",  # face
    "c": "#5a3fb0",  # hood
    "d": "#3a2780",  # hood shade
    "e": "#e8b23e",  # crown gold
    "f": "#2a0c26",  # mouth
    "g": "#a8741f",  # crown shade
    "h": "#ff2e3a",  # eye red
    "i": "#f4f0ff",  # teeth / white
    "j": "#8c76e6",  # chin shade
    "k": "#bbaaf5",  # lavender
    "l": "#ff8a93",  # blush
    "m": "#2fd37f",  # crown gem
    "n": "#e07a9a",  # tongue
    "o": "#ffe3e6",  # eye glint
    # new for the body
    "S": "#d3d9e6",  # steel light
    "s": "#8d96ad",  # steel mid
    "t": "#565e78",  # steel dark
    "W": "#63c8ff",  # wing light
    "w": "#2f86dc",  # wing mid
    "v": "#1d4a9c",  # wing dark
    "K": "#3b3550",  # boot
}


def rgba(key):
    h = PALETTE[key].lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255)


# ------------------------------------------------------------------- head --
# The established head (atlas frame 0,0), 23 columns x 15 rows, plus three
# star specks on the hood. Figure grid: head column 0 sits at grid column 4.
HEAD = [
    "........e..e...........",
    "..e..e..ee.e.....aaaa..",
    "..ee.eeeemeg....acddda.",
    "..emeemgggga...accdka..",
    "..aggggaaaaaaaacccdda..",
    "....aaacccccccccccdda..",
    "..aackcccbbbccccccdda..",
    ".acccaabbbbbbbbaacddda.",
    ".accbbbabbbbbbabbbddda.",
    "accbbhohbbbbbbhohbdidda",
    "accbbhhhbbbbbbhhhbdddda",
    ".acbbbifififififbbddda.",
    "..acbbbiffnnffibbcdda..",
    "...aaajjjjjjjjjddaaa...",
    "......aaaaaaaaaaa......",
]
HEAD_X = 4  # grid column of head column 0
EYE_ROWS = (9, 10)
EYES = {
    "open": ("accbbhohbbbbbbhohbdidda", "accbbhhhbbbbbbhhhbdddda"),
    "half": ("accbbbbbbbbbbbbbbbdidda", "accbbhhhbbbbbbhhhbdddda"),
    "closed": ("accbbbbbbbbbbbbbbbdidda", "accbbaaabbbbbbaaabdddda"),
    # both eyes slide one pixel to the side they look at, glint leading
    "left": ("accbohhbbbbbbohhbbdidda", "accbhhhbbbbbbhhhbbdddda"),
    "right": ("accbbbhhobbbbbbhhodidda", "accbbbhhhbbbbbbhhhdddda"),
    # the atlas's happy eyes, with blush either side
    "happy": ("accblhohlbbbblhohldidda", "accblhhhlbbbblhhhldddda"),
    # smiling shut: the lid line sits high, blush stays
    "smile": ("accbbaaabbbbbbaaabdidda", "accblbbblbbbblbbbldddda"),
    # the atlas's sleeping eyes
    "asleep": ("accbabbbbbbbbabbbbdidda", "accbbaaabbbbbbaaabdddda"),
}
# Other face rows, by head row. All taken from the atlas's own expressions.
FACES = {
    "grin": {},
    # atlas grumpy: flat mouth, small teeth
    "grumpy": {11: ".acbbbbbibibibbbbbddda.", 12: "..acbbbaaaaaaaabbcdda.."},
    # atlas happy: mouth open down into the chin
    "open": {13: "...aaajjffnnffjddaaa..."},
    # atlas asleep: soft brows, small round mouth
    "sleepy": {7: ".acccbbbbbbbbbbbccddda.", 8: ".accbbbbbbbbbbbbbbddda.",
               11: ".acbbbbbbbbbbbbbbbddda.", 12: "..acbbbbbffffbbbbcdda.."},
    # small round mouth with the normal brows: surprise
    "oh": {11: ".acbbbbbbbbbbbbbbbddda.", 12: "..acbbbbbffffbbbbcdda.."},
    # chewing: mouth shut, soft brows
    "chew": {7: ".acccbbbbbbbbbbbccddda.", 8: ".accbbbbbbbbbbbbbbddda.",
             11: ".acbbbbbbbbbbbbbbbddda.", 12: "..acbbbbaaaaaabbbcdda.."},
    "chew2": {7: ".acccbbbbbbbbbbbccddda.", 8: ".accbbbbbbbbbbbbbbddda.",
              11: ".acbbbbbaaaaaabbbbddda.", 12: "..acbbbbbbbbbbbbbcdda.."},
    # content: the grin with soft brows
    "soft": {7: ".acccbbbbbbbbbbbccddda.", 8: ".accbbbbbbbbbbbbbbddda."},
}

# ------------------------------------------------------------------ torso --
# Grid is 31 columns wide (0..30); the body's centre line is between 15 and 16.
#          0         1         2         3
#          0123456789012345678901234567890
TORSO = [
    "........aSSsaSSSSSsaSSsa.......",  # 15 pauldrons + chest top
    "........asstaSSiSSsasssa.......",  # 16
    "............asSSSSsa...........",  # 17 chest
    "............asssssta...........",  # 18 waist
    "............atteetta...........",  # 19 belt with gold buckle
    "...........aSsaSsaSsa..........",  # 20 skirt plates
    "...........astastasta..........",  # 21
    "...........aaaaaaaaaa..........",  # 22 skirt hem
]
TORSO_TOP = 15
CHEST_ROW = 2  # index in TORSO duplicated on an inhale
ARM = ["atta", "atta", "asta", "aaaa"]  # gauntlet, hangs from the pauldron
ARM_X = {"L": 9, "R": 19}
ARM_TOP = TORSO_TOP + 2
# an arm flung out sideways (right side; the left is its mirror)
ARM_OUT = ["aaaaa", "attsa", "aaaaa"]
ARM_OUT_X = 21
ARM_OUT_Y = TORSO_TOP + 1

# an arm raised up and out, clear of the head (right side; left is its mirror)
ARM_UP = ["....aaa", "...asSa", "..atsa.", ".atta..", "atta..."]
ARM_UP_X = 22
ARM_UP_Y = TORSO_TOP - 4
# an arm pointing straight out, past the wing
ARM_POINT = ["aaaaaaaaa.", "attssSSSSa", "aaaaaaaaa."]
ARM_POINT_X = 21
ARM_POINT_Y = TORSO_TOP + 1

LEG = "atta"     # one leg row, 4 wide
BOOT = "aKKta"   # boot row, toe to the right
SOLE = "aaaaa"
LEG_X = {"L": 11, "R": 16}  # grid column of each leg's left edge
FLOOR = 26  # figure row of the sole when grounded

# Right wing, as (row offset from the shoulder line, column offset from
# column 22, pixels). The left wing is its mirror image.
WING_UPPER = [
    (-1, 5, "WWWW"),
    (0, 0, "WWWWWWwww"),
    (1, 0, "wwwwwvv"),
    (2, 0, "vvvv"),
]
WING_LOWER = [
    (3, 0, "WW"),
    (4, 0, "wWWW"),
    (5, 0, "vwwWWW"),
    (6, 2, "vwwWW"),
    (7, 4, "vwW"),
]
WING_X = 22

# Small props, drawn last. The Zs use the darker lavender so they also read
# on white pages; the sparkle and the treat use the crown's gold.
Z_SMALL = ["jjj", "..j", ".j.", "jjj"]
Z_BIG = ["jjjj", "...j", "..j.", ".j..", "jjjj"]
SPARK = [".e.", "eie", ".e."]
SPARK_SMALL = ["e"]
NOTE = [".jj", ".j.", "jj.", "jj."]
# 16x16 props. The pivot is the top centre of the flap, where the strap sits.
BAG_PIVOT = (8, 5)
BAG_FULL = [
    "................",
    "................",
    "....aaaa.aaaa...",
    "...aiiiiaiiiia..",
    "...aikkiaikkia..",
    "..aaaaaaaaaaaaa.",
    "..aeeeeeeeeeeea.",
    "..aegggeeegggea.",
    "..aggggaeagggga.",
    "..agggggagggggga",
    "..agggggggggggga",
    "..agggggggggggga",
    "...aggggggggggga",
    "....aaaaaaaaaaa.",
    "................",
    "................",
]
BAG_EMPTY = [
    "................",
    "................",
    "................",
    "................",
    "................",
    "...aaaaaaaaaaa..",
    "..aeeeeeeeeeeea.",
    "..aegggeeegggea.",
    "..aggggaeagggga.",
    "...agggggaggga..",
    "...aggggggggga..",
    "....agggggggga..",
    ".....aaaaaaaa...",
    "................",
    "................",
    "................",
]
for _bag in (BAG_FULL, BAG_EMPTY):
    assert len(_bag) == 16 and all(len(r) == 16 for r in _bag), _bag
COIN = [".aaa.", "aeeea", "aeiea", "aggea", ".aaa."]
COIN_BITTEN = ["..aa.", ".aeea", "aeiea", "aggea", ".aaa."]

GRID_W = 31
GRID_X0 = ANCHOR[0] - 16  # grid column 0 in cell coordinates
GRID_Y0 = CELL_H - 1 - FLOOR  # figure row 0 in cell coordinates

for _row in TORSO:
    assert len(_row) == GRID_W, (_row, len(_row))
for _row in HEAD:
    assert len(_row) == 23, (_row, len(_row))
for _pair in EYES.values():
    for _row in _pair:
        assert len(_row) == 23, (_row, len(_row))
for _face in FACES.values():
    for _row in _face.values():
        assert len(_row) == 23, (_row, len(_row))


class Canvas:
    def __init__(self):
        self.px = {}

    def put(self, x, y, key):
        if key != ".":
            self.px[(x, y)] = key

    def rows(self, rows, x0, y0):
        for dy, row in enumerate(rows):
            for dx, key in enumerate(row):
                self.put(x0 + dx, y0 + dy, key)

    def outline(self, key="a"):
        """Outline every filled pixel with `key` where the neighbour is empty."""
        add = set()
        for (x, y) in self.px:
            for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if (nx, ny) not in self.px:
                    add.add((nx, ny))
        for p in add:
            self.px[p] = key

    def paste(self, other):
        self.px.update(other.px)


def wings(sway=0, lift=0):
    """Two blades a side, behind the shoulders. With `sway` the tips of the
    upper blades lag behind the body (positive: down, negative: up)."""
    c = Canvas()
    top = TORSO_TOP - lift
    for part, split, direction in ((WING_UPPER, 5, 1), (WING_LOWER, 99, 0)):
        for dy, dx0, pixels in part:
            for i, key in enumerate(pixels):
                dx = dx0 + i
                y = top + dy + (direction * sway if dx >= split else 0)
                c.put(WING_X + dx, y, key)                 # right wing
                c.put(GRID_W - 1 - (WING_X + dx), y, key)  # left wing, mirrored
    c.outline()
    return c


def leg(c, which, dx=0, lift=0, hem=0):
    """One leg and boot. A grounded boot puts its sole on FLOOR; the leg
    reaches up to the skirt hem wherever the body currently is."""
    x = LEG_X[which] + dx
    sole = FLOOR - lift
    for y in range(hem + 1, sole - 1):
        c.rows([LEG], x, y)
    c.rows([BOOT], x, sole - 1)
    c.rows([SOLE], x, sole)


SIDE_ARMS = {"out": (ARM_OUT, ARM_OUT_X, ARM_OUT_Y),
             "up": (ARM_UP, ARM_UP_X, ARM_UP_Y),
             "point": (ARM_POINT, ARM_POINT_X, ARM_POINT_Y)}


def arm(c, which, pose, y_up):
    if pose in SIDE_ARMS:
        rows, x, y = SIDE_ARMS[pose]
        if which == "R":
            c.rows(rows, x, y - y_up)
        else:
            mirrored = [row[::-1] for row in rows]
            c.rows(mirrored, GRID_W - x - len(rows[0]), y - y_up)
    else:
        c.rows(ARM, ARM_X[which], ARM_TOP - y_up + pose)


def figure(eyes="open", face="grin", rise=0, inhale=False, legs=None, wing_sway=0,
           arms=None, head_dx=0, head_dy=0, legs_front=False, air=0, props=(), pole=None):
    """Compose one frame.

    rise:    whole upper body (head, torso, wings) lifted by this many pixels;
             negative lowers it. Grounded legs stretch or fold to keep their
             boots on the floor.
    inhale:  head, shoulders and wings rise one pixel and the chest gains a row.
    legs:    {"L": (dx, lift), "R": (dx, lift)}; order of keys = draw order.
    arms:    {"L": dy, "R": dy}; -1 swings an arm up one pixel, "out" flings it
             sideways.
    head_dx, head_dy: the head alone, relative to the shoulders.
    legs_front: boots drawn over the skirt (sitting).
    air:     the whole figure lifted off the floor by this many pixels.
    props:   [(rows, x, y)] in grid coordinates, drawn last, not lifted by air.
    pole:    (x, top, length): a sign-pole stub in the hand, moving with the body.
    """
    legs = legs or {"L": (0, 0), "R": (0, 0)}
    arms = arms or {"L": 0, "R": 0}
    c = Canvas()
    up = rise + (1 if inhale else 0)
    c.paste(wings(sway=wing_sway, lift=up))
    hem = TORSO_TOP + len(TORSO) - 1 - rise

    def draw_legs():
        for which, (dx, lift) in legs.items():
            leg(c, which, dx=dx, lift=lift, hem=hem)

    if not legs_front:
        draw_legs()
    for which, pose in arms.items():
        if pose not in SIDE_ARMS:
            arm(c, which, pose, up)
    torso = list(TORSO)
    if inhale:
        torso.insert(CHEST_ROW, TORSO[CHEST_ROW])
    c.rows(torso, 0, TORSO_TOP - up)
    for which, pose in arms.items():
        if pose in SIDE_ARMS:
            arm(c, which, pose, up)
    if legs_front:
        draw_legs()
    head = list(HEAD)
    for row, pixels in FACES[face].items():
        head[row] = pixels
    head[EYE_ROWS[0]], head[EYE_ROWS[1]] = EYES[eyes]
    c.rows(head, HEAD_X + head_dx, -up + head_dy)
    if pole:
        px_, top, length = pole
        c.rows(["aaa"] + ["aga"] * length, px_ - 1, top - up - 1)
    if air:
        c.px = {(x, y - air): k for (x, y), k in c.px.items()}
    for rows, x, y in props:
        c.rows(rows, x, y)
    return c


def render(c):
    im = Image.new("RGBA", (CELL_W, CELL_H), (0, 0, 0, 0))
    for (x, y), key in c.px.items():
        cx, cy = x + GRID_X0, y + GRID_Y0
        if not (0 <= cx < CELL_W and 0 <= cy < CELL_H):
            raise SystemExit(f"pixel outside the cell at {cx},{cy}")
        im.putpixel((cx, cy), rgba(key))
    return im


# ------------------------------------------------------------- animations --
# Walk: 6 frames, one art pixel of travel per frame, so the stride is 6 px per
# cycle. A grounded boot moves back exactly 1 px per frame: +2, +1, 0, -1,
# then swings forward lifted (0, +1) and lands at +2.
STANCE = [2, 1, 0, -1]
SWING = [(0, 2), (1, 1)]  # (dx, lift) while the boot travels forward


def _phase(p):
    p %= 6
    return (STANCE[p], 0) if p < 4 else SWING[p - 4]


WALK = []
for f in range(6):
    r, l = _phase(f), _phase(f + 3)
    both_down = r[1] == 0 and l[1] == 0
    # the leg further forward is drawn last, in front
    order = {"L": l, "R": r} if r[0] >= l[0] else {"R": r, "L": l}
    # arms swing against the legs
    arms = {"L": -1 if r[0] > 0 else 0, "R": -1 if l[0] > 0 else 0}
    WALK.append(dict(legs=order, rise=0 if both_down else 1, arms=arms,
                     wing_sway=0 if both_down else 1))

SPLAY = {"L": (-1, 0), "R": (1, 0)}
SEATED = dict(rise=-3, legs=SPLAY, legs_front=True)
ASLEEP = dict(SEATED, eyes="asleep", face="sleepy", head_dy=1, wing_sway=1)
SULK = dict(eyes="half", face="grumpy", head_dy=1, wing_sway=1)
PETTED = dict(eyes="smile", face="soft")

ANIMATIONS = {
    # ---- A1: the first approved set (idle, blink, walk) ----
    "idle": dict(row=0, durations=[1500, 1500], play="loop", clock="slow", status="approved",
                 frames=[dict(), dict(inhale=True)]),
    "blink": dict(row=1, durations=[70, 110], play="once", clock="fast", status="approved",
                  frames=[dict(eyes="half"), dict(eyes="closed")]),
    "walk": dict(row=3, durations=[110] * 6, play="loop", clock="fast", status="approved",
                 frames=WALK, strideWidth=6),
    # ---- A2: the rest of the Phase 1 rows, approved ----
    "look": dict(row=2, durations=[1200, 1200], play="once", clock="slow",
                 frames=[dict(eyes="left", head_dx=-1), dict(eyes="right", head_dx=1)]),
    "sit_down": dict(row=4, durations=[120, 120], play="once", clock="fast", reversedAs="stand",
                     frames=[dict(rise=-2, wing_sway=-1),
                             dict(SEATED, wing_sway=1)]),
    "sit_watch": dict(row=5, durations=[4000, 120], play="loop", clock="mixed",
                      frames=[dict(SEATED), dict(SEATED, eyes="closed")]),
    "fall_asleep": dict(row=6, durations=[200, 200], play="once", clock="fast", reversedAs="wake",
                        frames=[dict(SEATED, eyes="half", face="soft"),
                                dict(SEATED, eyes="closed", face="sleepy", head_dy=1)]),
    "sleep": dict(row=7, durations=[1200] * 3, play="loop", clock="slow",
                  frames=[dict(ASLEEP, props=[(Z_SMALL, 28, 11)]),
                          dict(ASLEEP, inhale=True, props=[(Z_SMALL, 30, 7), (Z_BIG, 33, 1)]),
                          dict(ASLEEP, props=[(Z_BIG, 31, 3)])]),
    "sulk": dict(row=8, durations=[2000, 2000], play="loop", clock="slow",
                 frames=[dict(SULK), dict(SULK, inhale=True, head_dy=2)]),
    "eat": dict(row=9, durations=[140] * 4, play=2, clock="fast",
                frames=[dict(eyes="happy", face="open", arms={"L": 0, "R": -2},
                             props=[(COIN, 21, 10)]),
                        dict(eyes="smile", face="chew", arms={"L": 0, "R": -2}, head_dy=1,
                             props=[(COIN_BITTEN, 16, 10)]),
                        dict(eyes="smile", face="chew2", arms={"L": 0, "R": -1}),
                        dict(eyes="smile", face="chew", head_dy=1)]),
    "petted": dict(row=10, durations=[130] * 3, play=2, clock="fast",
                   frames=[dict(PETTED, head_dy=1),
                           dict(PETTED, head_dy=1, rise=-1, wing_sway=-1,
                                props=[(SPARK, 32, 4)]),
                           dict(PETTED, props=[(SPARK, 33, 1), (SPARK_SMALL, 31, 7)])]),
    "picked_up": dict(row=11, durations=[250, 250], play="loop", clock="fast", airborne=True,
                      frames=[dict(face="oh", air=5, rise=1, wing_sway=1,
                                   legs={"L": (-1, 0), "R": (1, 0)}),
                              dict(face="oh", air=5, rise=1, wing_sway=0,
                                   legs={"L": (0, 0), "R": (0, 0)},
                                   arms={"L": "out", "R": "out"})]),
    "fall": dict(row=12, durations=[100, 100], play="loop", clock="fast", airborne=True,
                 frames=[dict(face="open", air=3, wing_sway=-1, arms={"L": "out", "R": "out"},
                              legs={"L": (-1, 1), "R": (1, 0)}),
                         dict(face="open", air=3, wing_sway=-2, arms={"L": "out", "R": "out"},
                              legs={"L": (-1, 0), "R": (1, 1)})]),
    "land": dict(row=13, durations=[70, 90, 110], play="once", clock="fast",
                 frames=[dict(rise=-2, head_dy=1, eyes="closed", wing_sway=1, legs=SPLAY),
                         dict(rise=1, wing_sway=-1),
                         dict(rise=-1)]),
}
A1 = ["idle", "blink", "walk"]
A2 = [n for n in ANIMATIONS if n not in A1]
for _name in A2:
    ANIMATIONS[_name]["status"] = "approved"

# ---- A3: the later-phase rows, approved ----
# Run: the walk's leg pattern at two art pixels a frame, so the stride is 12.
RUN_STANCE = [3, 1, -1, -3]
RUN_SWING = [(-1, 3), (1, 2)]


def _run_phase(p):
    p %= 6
    return (RUN_STANCE[p], 0) if p < 4 else RUN_SWING[p - 4]


# The stub ends above the crown, so the board never covers the face.
POLE = (27, -3, 14)      # in the raised right hand
POLE_LOW = (25, 3, 13)   # half-way up, hand still out to the side
RUN = []
for f in range(6):
    r, l = _run_phase(f), _run_phase(f + 3)
    both_down = r[1] == 0 and l[1] == 0
    order = {"L": l, "R": r} if r[0] >= l[0] else {"R": r, "L": l}
    RUN.append(dict(legs=order, rise=0 if both_down else 1, head_dx=1, wing_sway=-1,
                    arms={"L": -1 if r[0] > 0 else 0, "R": "up"}, pole=POLE))

MUSIC = dict(eyes="happy", face="open")
DANCE = [
    dict(MUSIC, rise=-1, head_dx=-1, arms={"L": "up", "R": 0}, props=[(NOTE, 33, 8)]),
    dict(MUSIC, rise=1, head_dx=-1, arms={"L": "up", "R": 0}, wing_sway=1,
         legs={"R": (0, 0), "L": (-1, 1)}, props=[(NOTE, 34, 5)]),
    dict(MUSIC, rise=-1, props=[(NOTE, 33, 2)]),
    dict(MUSIC, rise=1, arms={"L": "up", "R": "up"}, wing_sway=-1, props=[(NOTE, 34, -2)]),
    dict(MUSIC, rise=-1, head_dx=1, arms={"L": 0, "R": "up"}, props=[(NOTE, -5, 8)]),
    dict(MUSIC, rise=1, head_dx=1, arms={"L": 0, "R": "up"}, wing_sway=1,
         legs={"L": (0, 0), "R": (1, 1)}, props=[(NOTE, -6, 5)]),
    dict(MUSIC, rise=-1, props=[(NOTE, -5, 2)]),
    dict(MUSIC, rise=1, arms={"L": "up", "R": "up"}, wing_sway=-1, props=[(NOTE, -6, -2)]),
]
UP = {"L": "up", "R": "up"}
ANIMATIONS.update({
    "dance": dict(row=14, durations=[120] * 8, play="loop", clock="fast", phase=2, frames=DANCE),
    "raise_sign": dict(row=15, durations=[100, 100], play="once", clock="fast", phase=2,
                       frames=[dict(arms={"L": 0, "R": "out"}, pole=POLE_LOW),
                               dict(arms={"L": 0, "R": "up"}, pole=POLE)]),
    "hold_sign": dict(row=16, durations=[1500, 1500], play="loop", clock="slow", phase=2,
                      frames=[dict(arms={"L": 0, "R": "up"}, pole=POLE),
                              dict(arms={"L": 0, "R": "up"}, pole=POLE, inhale=True)]),
    "run_sign": dict(row=17, durations=[80] * 6, play="loop", clock="fast", phase=3,
                     frames=RUN, strideWidth=12),
    "cheer": dict(row=18, durations=[110] * 4, play=3, clock="fast", phase=3,
                  airborneFrames=[1, 2, 3],
                  frames=[dict(MUSIC, rise=-1),
                          dict(MUSIC, air=3, arms=UP, wing_sway=-2, legs=SPLAY),
                          dict(MUSIC, air=5, arms=UP, wing_sway=-1,
                               props=[(SPARK, 33, -4), (SPARK_SMALL, -4, -1)]),
                          dict(MUSIC, air=2, arms=UP, wing_sway=1,
                               props=[(SPARK, -5, -3), (SPARK_SMALL, 35, 0)])]),
    "point": dict(row=19, durations=[100, 1200, 1200], play="once", clock="mixed", phase=3,
                  frames=[dict(eyes="right", arms={"L": 0, "R": "out"}),
                          dict(eyes="right", arms={"L": 0, "R": "point"}),
                          dict(eyes="right", arms={"L": 0, "R": "point"}, inhale=True)]),
})
A3 = ["dance", "raise_sign", "hold_sign", "run_sign", "cheer", "point"]
for _name in A3:
    ANIMATIONS[_name]["status"] = "approved"
PROPS_ROW = 20
PROPS = {"mailbag_full": (0, BAG_FULL), "mailbag_empty": (1, BAG_EMPTY)}
BAG_ON = ["idle", "walk", "sit_watch"]  # animations that carry a `back` point
BACK_X = 3    # grid column the bag's pivot hangs from
BACK_Y = 17   # grid row of the pivot when standing at rest


def _up(spec):
    return spec.get("rise", 0) + (1 if spec.get("inhale") else 0)


def cell_point(x, y):
    return [x + GRID_X0, y + GRID_Y0]


def sign_point(spec):
    """Top centre of the pole stub: the code-drawn board sits on this point."""
    x, top, _ = spec["pole"]
    return cell_point(x, top - _up(spec) - 1 - spec.get("air", 0))


def back_point(spec):
    """Where the mailbag's pivot goes. It follows the shoulders, and rests on
    the floor when the mascot sits."""
    return cell_point(BACK_X, min(BACK_Y - _up(spec), FLOOR - 8))


def attach_points(name):
    frames = ANIMATIONS[name]["frames"]
    out = {}
    if all("pole" in f for f in frames):
        out["sign"] = [sign_point(f) for f in frames]
    if name in BAG_ON:
        out["back"] = [back_point(f) for f in frames]
    return out


# sha256 of each approved row's RGBA bytes: the pixels must never change
APPROVED_HASHES = {
    "idle": "183bfee1d6d43420a99793268ae0719a4861020fc280d1e64ac1d509ee872f61",
    "blink": "6ddd2fb74eb90dd9938517270e6efb31e322c50c759ed383d0f8b08e01d03252",
    "look": "8a6a08ac261d664179b0b16a1cd1c106d6e9c4f32e290ce09dfe4ff941842884",
    "walk": "32f7b8d928bb5d28906135dcfc2c639b4397c7edfaec80b8ef3bacc9329ec508",
    "sit_down": "73fb15cd46566a05b2e5c20b6774e8ce4d33d58d98218f2fd2b717caacc962ca",
    "sit_watch": "06bd2c099eb8ec04947eff9e8faabf0a370918b221e9a3a0a1d050858383449d",
    "fall_asleep": "b66e11fc41acb3bc34f706385a575d06bf5dba4e39d6242f56850445143b2bcb",
    "sleep": "e4c7b374317cce3e0f76b86f965b687e8b21c18dfaf4e1ea3eb4451726d304f7",
    "sulk": "9894b951cabfb51a26e192e18e06e70a7f2e9cc8868b7a5abd224b2e9e1df43a",
    "eat": "603845b1a69705f2d4f6f63efd40955eee97fa53f3c0291c04814f8f36e40573",
    "petted": "653103d43c5b988eaca81403848a6b49aa9238fcb9a027341185b34bfbc3b101",
    "picked_up": "9137ee4874c5ad80425edd969dc384d2d68f7752de0b91fd1b64ca0b980bb24a",
    "fall": "e4f3978d7bec056e06e170162432a379bb02e20fe853e0bf6e5b316d1ad59a94",
    "land": "67e2e53a4c240ca3f4f8fbe8a08ab7d36ba00231c37da81f09120d7b9653a6ef",
    # A3, approved by the owner on 2026-12-24
    "dance": "e7e00007b7e278704d9f0cda7fac6ef668901b5254e4241f0347aa36a3242198",
    "raise_sign": "8c20a6934b1fada4d9b2b488925bfcc1d9023acf216e1a09e30adedec8646d12",
    "hold_sign": "fe856478d8689c5866ac7ad2398790e72d5786ad9d95ccec850cae118be3bc88",
    "run_sign": "6dd89b56745a70c2e77e89d97088c0cef5146acc119a498847cb9501724fdffd",
    "cheer": "acbea6f8c3c3761c22fb5b18f2857a7997801df93f2f43ac5cfe929abfb46f21",
    "point": "b5d5d4562fb4acbea492fbfc6e569935a04a19a116f8b73a4d6a7f7fb0bdddae",
}
# the props row (mailbag full and empty), approved with A3
APPROVED_PROPS_HASH = "4ffe3765e150e988ccab4294ceee7cf66e97b695da9b224570594706721e3cee"

BACKGROUNDS = ["#ffffff", "#0e0e10", "#0f0f0f", "#0d1117"]

# Playback order for review: frame indexes as the engine would show them.
PLAYBACK = {
    "idle": [0, 1, 0, 1],
    "blink": [0, 1, 0],
    "walk": [0, 1, 2, 3, 4, 5],
    "look": [0, 1],
    "sit_down": [0, 1, 1, 0],          # sit, then reversed to stand
    "sit_watch": [0, 1, 0],
    "fall_asleep": [0, 1, 1, 0],       # fall asleep, then reversed to wake
    "sleep": [0, 1, 2, 0, 1, 2],
    "sulk": [0, 1, 0, 1],
    "eat": [0, 1, 2, 3, 0, 1, 2, 3],   # played twice
    "petted": [0, 1, 2, 0, 1, 2],      # played twice
    "picked_up": [0, 1, 0, 1],
    "fall": [0, 1, 0, 1],
    "land": [0, 1, 2],
    "dance": list(range(8)) * 2,
    "raise_sign": [0, 1],
    "hold_sign": [0, 1, 0, 1],
    "run_sign": list(range(6)) * 2,
    "cheer": [0, 1, 2, 3] * 3,       # played three times
    "point": [0, 1, 2],
}

_cache = {}


def frames_of(name):
    if name not in _cache:
        _cache[name] = [render(figure(**spec)) for spec in ANIMATIONS[name]["frames"]]
    return _cache[name]


def prop_image(rows):
    im = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    for y, row in enumerate(rows):
        for x, key in enumerate(row):
            if key != ".":
                im.putpixel((x, y), rgba(key))
    return im


def build_sheet():
    sheet = Image.new("RGBA", (CELL_W * COLUMNS, CELL_H * ROWS), (0, 0, 0, 0))
    for name, a in ANIMATIONS.items():
        for i, im in enumerate(frames_of(name)):
            sheet.paste(im, (i * CELL_W, a["row"] * CELL_H))
    for name, (col, rows) in PROPS.items():
        sheet.paste(prop_image(rows), (col * CELL_W, PROPS_ROW * CELL_H))
    return sheet


def row_hash(sheet, row):
    box = (0, row * CELL_H, CELL_W * COLUMNS, (row + 1) * CELL_H)
    return hashlib.sha256(sheet.crop(box).tobytes()).hexdigest()


def body_box(sheet):
    """Tight box of the idle rest frame, used for pointer hits."""
    box = sheet.crop((0, 0, CELL_W, CELL_H)).getbbox()
    return dict(x=box[0], y=box[1], w=box[2] - box[0], h=box[3] - box[1])


def metadata(sheet):
    used = sorted({k for name in ANIMATIONS for spec in ANIMATIONS[name]["frames"]
                   for k in figure(**spec).px.values()}
                  | {k for _, rows in PROPS.values() for row in rows for k in row if k != "."})
    meta = {
        "version": 1,
        "image": SHEET_PNG,
        "cell": {"w": CELL_W, "h": CELL_H},
        "columns": COLUMNS,
        "anchor": {"x": ANCHOR[0], "y": ANCHOR[1]},
        "body": body_box(sheet),
        "palette": [PALETTE[k] for k in used],
        "animations": {},
        "props": {},
    }
    for name, a in sorted(ANIMATIONS.items(), key=lambda kv: kv[1]["row"]):
        entry = {"row": a["row"], "frames": a["durations"], "play": a["play"],
                 "clock": a["clock"], "mirror": True, "phase": a.get("phase", 1),
                 "status": a.get("status", "draft")}
        for key in ("strideWidth", "reversedAs", "airborne", "airborneFrames"):
            if key in a:
                entry[key] = a[key]
        attach = attach_points(name)
        if attach:
            entry["attach"] = attach
        # The pinned hash, never one taken from this build: a changed row
        # must fail the check, not arrive on disk with a matching hash.
        if entry["status"] == "approved" and name in APPROVED_HASHES:
            entry["sha256"] = APPROVED_HASHES[name]
        meta["animations"][name] = entry
    for name, (col, _) in PROPS.items():
        meta["props"][name] = {"row": PROPS_ROW, "column": col, "w": 16, "h": 16,
                               "pivot": {"x": BAG_PIVOT[0], "y": BAG_PIVOT[1]},
                               "phase": 4, "status": "approved",
                               "sha256": APPROVED_PROPS_HASH}
    return meta


# ----------------------------------------------------------------- checks --
def check(sheet, meta):
    errors = []
    if sheet.size != (CELL_W * COLUMNS, CELL_H * ROWS):
        errors.append(f"sheet size {sheet.size}")
    px = sheet.load()
    colours = set()
    for y in range(sheet.height):
        for x in range(sheet.width):
            r, g, b, al = px[x, y]
            if al not in (0, 255):
                errors.append(f"alpha {al} at {x},{y}")
            if al:
                colours.add((r, g, b))
    if len(colours) > 24:
        errors.append(f"{len(colours)} colours (max 24)")
    declared = {}
    for name, a in meta["animations"].items():
        for i in range(len(a["frames"])):
            declared[(a["row"], i)] = (name, a.get("airborne", False)
                                       or i in a.get("airborneFrames", []))
        for key, points in a.get("attach", {}).items():
            if len(points) != len(a["frames"]):
                errors.append(f"{name}: {key} needs one attach point per frame")
            for x, y in points:
                if not (0 <= x < CELL_W and 0 <= y < CELL_H):
                    errors.append(f"{name}: {key} point {x},{y} is outside the cell")
    props = {}
    for name, pr in meta["props"].items():
        props[(pr["row"], pr["column"])] = (name, pr)
    for row in range(ROWS):
        for col in range(COLUMNS):
            cell = sheet.crop((col * CELL_W, row * CELL_H,
                               (col + 1) * CELL_W, (row + 1) * CELL_H))
            filled = cell.getbbox() is not None
            if (row, col) in props:
                name, pr = props[(row, col)]
                box = cell.getbbox()
                if box is None:
                    errors.append(f"prop {name} is empty")
                elif box[2] > pr["w"] or box[3] > pr["h"]:
                    errors.append(f"prop {name} is larger than {pr['w']}x{pr['h']}")
                continue
            if (row, col) in declared:
                name, airborne = declared[(row, col)]
                if not filled:
                    errors.append(f"{name} frame {col} is empty")
                    continue
                bottom = any(cell.getpixel((x, CELL_H - 1))[3] for x in range(CELL_W))
                if airborne and bottom:
                    errors.append(f"{name} frame {col}: airborne but touches the baseline")
                if not airborne and not bottom:
                    errors.append(f"{name} frame {col}: no boot on the baseline")
            elif filled:
                errors.append(f"pixels in undeclared cell {row},{col}")
    if row_hash(sheet, PROPS_ROW) != APPROVED_PROPS_HASH:
        errors.append("approved props row changed")
    for name, a in meta["animations"].items():
        if a["status"] == "approved" and name not in APPROVED_HASHES:
            errors.append(f"'{name}' is approved but has no pinned hash in APPROVED_HASHES")
    for name, expected in APPROVED_HASHES.items():
        got = row_hash(sheet, ANIMATIONS[name]["row"])
        if got != expected:
            errors.append(f"approved row '{name}' changed (hash {got[:12]}, expected {expected[:12]})")
        if meta["animations"][name]["status"] != "approved":
            errors.append(f"'{name}' should be approved")
    return errors, len(colours)


# --------------------------------------------------------------- previews --
def scaled(im, k):
    return im.resize((im.width * k, im.height * k), Image.NEAREST)


def on(im, bg, pad=0):
    out = Image.new("RGBA", (im.width + pad * 2, im.height + pad * 2), bg)
    out.alpha_composite(im, (pad, pad))
    return out


def contact(names, filename):
    all_frames = [(f"{n} {i}", im) for n in names for i, im in enumerate(frames_of(n))]
    scales = [2, 3, 4]
    col_w = CELL_W * 4 + 8
    label_h = 14
    block_h = sum(CELL_H * s + 6 for s in scales) + label_h
    W = 70 + col_w * len(all_frames)
    H = 20 + block_h * len(BACKGROUNDS)
    sheet = Image.new("RGBA", (W, H), "#202028")
    d = ImageDraw.Draw(sheet)
    for bi, bg in enumerate(BACKGROUNDS):
        y0 = 20 + bi * block_h
        d.rectangle((66, y0, W - 4, y0 + block_h - 6), fill=bg)
        d.text((4, y0 + 4), bg, fill="#ffffff")
        ink = "#000000" if bg == "#ffffff" else "#bbbbbb"
        for fi, (label, im) in enumerate(all_frames):
            x0 = 70 + fi * col_w
            d.text((x0 + 2, y0 + 1), label, fill=ink)
            y = y0 + label_h
            for s in scales:
                sheet.alpha_composite(scaled(im, s), (x0, y))
                if fi == 0:
                    d.text((40, y + 4), f"{s}x", fill="#ffffff")
                y += CELL_H * s + 6
    sheet.save(PREVIEWS / filename)


def playback(name):
    """(frame image, duration) in the order the engine would show them."""
    a = ANIMATIONS[name]
    frames = frames_of(name)
    return [(frames[i], a["durations"][i]) for i in PLAYBACK[name]]


def gif(name, bg="#0e0e10", k=4):
    seq = playback(name)
    ims = [on(scaled(f, k), bg).convert("P", palette=Image.ADAPTIVE, colors=64) for f, _ in seq]
    durations = [d for _, d in seq]
    if name == "sit_watch":
        durations = [1500 if d > 1500 else d for d in durations]  # shorter hold for review
    ims[0].save(PREVIEWS / f"{name}.gif", save_all=True, append_images=ims[1:],
                duration=durations, loop=0, disposal=2, optimize=False)


def all_gif(names, bg="#0e0e10", k=4):
    """Every listed animation in turn, captioned with its status, for a one-file review."""
    W, H = CELL_W * k, CELL_H * k + 16
    ims, durations = [], []
    for name in names:
        seq = playback(name)
        total = sum(d for _, d in seq)
        loops = max(1, round(2400 / total)) if ANIMATIONS[name]["play"] == "loop" else 1
        if name == "sit_watch":
            seq = [(f, 1500 if d > 1500 else d) for f, d in seq]
            loops = 1
        for _ in range(loops):
            for f, d in seq:
                im = Image.new("RGBA", (W, H), bg)
                im.alpha_composite(scaled(f, k), (0, 0))
                ImageDraw.Draw(im).text((4, H - 14), f"{name}  ({ANIMATIONS[name].get('status', 'draft')})",
                                        fill="#bbaaf5")
                ims.append(im.convert("P", palette=Image.ADAPTIVE, colors=64))
                durations.append(d)
        durations[-1] += 500  # a beat between animations
    ims[0].save(PREVIEWS / "all-p1.gif", save_all=True, append_images=ims[1:],
                duration=durations, loop=0, disposal=2, optimize=False)


def filmstrips(names, k=8):
    """One strip per animation, frames in playback order, for judging motion."""
    out_dir = PREVIEWS / "filmstrips"
    out_dir.mkdir(exist_ok=True)
    for name in names:
        seq = playback(name)
        strip = Image.new("RGBA", (len(seq) * CELL_W * k, CELL_H * k + 14), "#0e0e10")
        d = ImageDraw.Draw(strip)
        for i, (f, ms) in enumerate(seq):
            bg = "#0e0e10" if i % 2 == 0 else "#17171c"
            strip.alpha_composite(on(scaled(f, k), bg), (i * CELL_W * k, 14))
            d.text((i * CELL_W * k + 4, 1), f"{name} #{PLAYBACK[name][i]}  {ms} ms", fill="#bbaaf5")
        strip.save(out_dir / f"{name}.png")


def walk_across(k=4, bg="#0e0e10"):
    frames = frames_of("walk")
    strip_w = CELL_W + 6 * 8  # eight cycles of travel in art pixels
    out = []
    for step in range(6 * 8):
        im = Image.new("RGBA", (strip_w, CELL_H + 2), bg)
        d = ImageDraw.Draw(im)
        for x in range(0, strip_w, 6):  # floor ticks one stride apart
            d.point((x, CELL_H + 1), fill="#565e78")
        d.line((0, CELL_H, strip_w, CELL_H), fill="#2b2636")
        im.alpha_composite(frames[step % 6], (step, 0))  # 1 px per frame
        out.append(scaled(im, k).convert("P", palette=Image.ADAPTIVE, colors=64))
    out[0].save(PREVIEWS / "walk-across.gif", save_all=True, append_images=out[1:],
                duration=110, loop=0, disposal=2)


# ------------------------------------------------- A3 review compositions --
STAGE_W, STAGE_H = 140, 64
STAGE_X, STAGE_Y = (STAGE_W - CELL_W) // 2, STAGE_H - CELL_H
FONT_PATH = str(HERE / "Silkscreen-Regular.ttf")
SIGN_TEXT = "ALL GREEN."


def stage(cell, bg=None):
    """A cell on a wider canvas, so a board or a jump has room in previews."""
    im = Image.new("RGBA", (STAGE_W, STAGE_H), bg or (0, 0, 0, 0))
    im.alpha_composite(cell, (STAGE_X, STAGE_Y))
    return im


def with_board(cell, point, text=SIGN_TEXT):
    """Preview only: the board the extension draws in code, on the attach point."""
    from PIL import ImageFont
    font = ImageFont.truetype(FONT_PATH, 8)
    im = stage(cell)
    d = ImageDraw.Draw(im)
    d.fontmode = "1"
    tw = int(d.textlength(text, font=font))
    w, h = tw + 8, 13
    cx, by = STAGE_X + point[0], STAGE_Y + point[1]
    x0 = max(0, min(STAGE_W - w, cx - w // 2))
    y0 = by - h
    d.rectangle((x0, y0, x0 + w - 1, y0 + h - 1), fill="#1B1038", outline="#8F7BE0")
    d.text((x0 + 4, y0 + 2), text, font=font, fill="#ECE6FF")
    return im


def with_bag(cell, point, bag_rows):
    """Preview only: a mailbag prop composited at the `back` point."""
    im = cell.copy()
    im.alpha_composite(prop_image(bag_rows), (point[0] - BAG_PIVOT[0], point[1] - BAG_PIVOT[1]))
    return im


def review(name):
    """(stage image, ms) in playback order, with the board on sign animations."""
    a = ANIMATIONS[name]
    frames = frames_of(name)
    points = attach_points(name).get("sign")
    out = []
    for i in PLAYBACK[name]:
        im = with_board(frames[i], points[i]) if points else stage(frames[i])
        out.append((im, a["durations"][i]))
    return out


def bag_walk(bag_rows):
    frames = frames_of("walk")
    points = attach_points("walk")["back"]
    return [(stage(with_bag(frames[i], points[i], bag_rows)), 110) for i in list(range(6)) * 2]


def save_gif(seq, filename, caption=None, bg="#0e0e10", k=4):
    ims, durations = [], []
    for item in seq:
        im, ms = item[0], item[1]
        text = item[2] if len(item) > 2 else caption
        frame = Image.new("RGBA", (STAGE_W * k, STAGE_H * k + (16 if text else 0)), bg)
        frame.alpha_composite(scaled(im, k), (0, 0))
        if text:
            ImageDraw.Draw(frame).text((4, STAGE_H * k + 2), text, fill="#bbaaf5")
        ims.append(frame.convert("P", palette=Image.ADAPTIVE, colors=64))
        durations.append(ms)
    ims[0].save(PREVIEWS / filename, save_all=True, append_images=ims[1:], duration=durations,
                loop=0, disposal=2, optimize=False)


def a3_filmstrips(k=8):
    out_dir = PREVIEWS / "filmstrips"
    out_dir.mkdir(exist_ok=True)
    strips = {name: review(name) for name in A3}
    strips["mailbag"] = bag_walk(BAG_FULL)[:6] + bag_walk(BAG_EMPTY)[:6]
    for name, seq in strips.items():
        strip = Image.new("RGBA", (len(seq) * STAGE_W * k, STAGE_H * k + 14), "#0e0e10")
        d = ImageDraw.Draw(strip)
        for i, (im, ms) in enumerate(seq):
            bg = "#0e0e10" if i % 2 == 0 else "#17171c"
            tile = Image.new("RGBA", (STAGE_W * k, STAGE_H * k), bg)
            tile.alpha_composite(scaled(im, k))
            strip.alpha_composite(tile, (i * STAGE_W * k, 14))
            d.text((i * STAGE_W * k + 4, 1), f"{name} step {i}  {ms} ms", fill="#bbaaf5")
        strip.save(out_dir / f"{name}.png")


def contact_a3():
    """Every A3 frame and prop, then the sign and mailbag compositions."""
    items = [(f"{n} {i}", im) for n in A3 for i, im in enumerate(frames_of(n))]
    items += [(name, prop_image(rows)) for name, (_, rows) in PROPS.items()]
    hold, run = attach_points("hold_sign")["sign"], attach_points("run_sign")["sign"]
    items += [("hold_sign 0 + board", with_board(frames_of("hold_sign")[0], hold[0])),
              ("run_sign 0 + board", with_board(frames_of("run_sign")[0], run[0])),
              ("run_sign 3 + board", with_board(frames_of("run_sign")[3], run[3]))]
    for anim, idx in (("idle", 0), ("walk", 0), ("walk", 2), ("sit_watch", 0)):
        point = attach_points(anim)["back"][idx]
        for label, rows in (("full", BAG_FULL), ("empty", BAG_EMPTY)):
            items.append((f"{anim} {idx} + bag {label}",
                          with_bag(frames_of(anim)[idx], point, rows)))
    scales = [2, 3, 4]
    widths = [max(im.width * 4 + 8, 130) for _, im in items]
    max_h = max(im.height for _, im in items)
    label_h = 14
    block_h = sum(max_h * s + 6 for s in scales) + label_h
    W = 70 + sum(widths)
    H = 20 + block_h * len(BACKGROUNDS)
    sheet = Image.new("RGBA", (W, H), "#202028")
    d = ImageDraw.Draw(sheet)
    for bi, bg in enumerate(BACKGROUNDS):
        y0 = 20 + bi * block_h
        d.rectangle((66, y0, W - 4, y0 + block_h - 6), fill=bg)
        d.text((4, y0 + 4), bg, fill="#ffffff")
        ink = "#000000" if bg == "#ffffff" else "#bbbbbb"
        x0 = 70
        for fi, (label, im) in enumerate(items):
            d.text((x0 + 2, y0 + 1), label, fill=ink)
            y = y0 + label_h
            for s in scales:
                sheet.alpha_composite(scaled(im, s), (x0, y + (max_h - im.height) * s))
                if fi == 0:
                    d.text((40, y + 4), f"{s}x", fill="#ffffff")
                y += max_h * s + 6
            x0 += widths[fi]
    sheet.save(PREVIEWS / "contact-a3.png")


def write_previews():
    PREVIEWS.mkdir(parents=True, exist_ok=True)
    contact_a3()
    everything = []
    for name in A3:
        seq = review(name)
        save_gif(seq, f"{name}.gif")
        loops = max(1, round(2400 / sum(ms for _, ms in seq))) if ANIMATIONS[name]["play"] == "loop" else 1
        part = [(im, ms, f"{name}  ({ANIMATIONS[name].get('status', 'draft')})") for im, ms in seq] * loops
        part[-1] = (part[-1][0], part[-1][1] + 500, part[-1][2])
        everything += part
    bag = bag_walk(BAG_FULL) + bag_walk(BAG_EMPTY)
    save_gif(bag, "mailbag.gif")
    everything += [(im, ms, "mailbag on the walk: full, then empty  (approved)") for im, ms in bag]
    save_gif(everything, "all-a3.gif")
    a3_filmstrips()


def main():
    # Everything is built and checked in memory. The approved files are only
    # replaced by a build that passed. The result of the checks is printed
    # before any preview is drawn, so trouble in a preview cannot hide it.
    sheet = build_sheet()
    meta = metadata(sheet)
    errors, n = check(sheet, meta)
    print(f"sheet {sheet.size}, {n} colours, body box {meta['body']}, "
          f"{sum(len(a['frames']) for a in ANIMATIONS.values())} frames + {len(PROPS)} props")
    if errors:
        print("CHECK FAILED:")
        for e in errors[:20]:
            print("  -", e)
        print(f"{ASSETS.relative_to(ROOT).as_posix()} was not touched", flush=True)
        write_previews()
        print(f"previews of the rejected build are in {PREVIEWS.name}/")
        sys.exit(1)
    ASSETS.mkdir(parents=True, exist_ok=True)
    sheet.save(ASSETS / SHEET_PNG)
    (ASSETS / SHEET_JSON).write_text(json.dumps(meta, indent=2) + NEWLINE, encoding="utf-8",
                                     newline=NEWLINE)
    approved = sum(1 for a in meta["animations"].values() if a["status"] == "approved")
    print("checks passed: cell size, alpha 0/255, colours <= 24, baseline for grounded frames, "
          "airborne frames off the baseline, no stray cells, props within 16x16, one attach "
          f"point per frame inside the cell, all {approved} approved animation rows and the "
          "props row unchanged")
    print(f"wrote {ASSETS.relative_to(ROOT).as_posix()}/{SHEET_PNG} and {SHEET_JSON}", flush=True)
    write_previews()
    print(f"previews are in {PREVIEWS.name}/")


if __name__ == "__main__":
    main()
