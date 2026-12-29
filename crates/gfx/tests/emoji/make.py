# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Makes the small fonts of emojis that the tests draw, so that they need none of the computer's.

    pip install fonttools pillow; python3 crates/gfx/tests/emoji/make.py

Each has a red square for 😀, a green one for 👍, 👍 with a dark skin in blue, and 👩‍👧 and 🇫🇷 in one drawing, blue
too. `shapes.ttf` says it with shapes and colours (COLR, as on Windows), `shades.ttf` the same with shades (its
second version), `pictures.ttf` with pictures (sbix, as on a Mac).
"""
import io
import os

from fontTools.colorLib.builder import buildCOLR, buildCPAL
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import newTable
from fontTools.ttLib.tables.sbixGlyph import Glyph
from fontTools.ttLib.tables.sbixStrike import Strike
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
EM = 1000
MAP = {0x20: "space", 0x1F600: "red", 0x1F44D: "green", 0x1F3FF: "skin", 0x1F469: "woman", 0x1F467: "girl", 0x200D: "joiner", 0x1F1EB: "f", 0x1F1F7: "r"}
DRAWN = {"red": 0, "green": 1, "both": 2}
ORDER = [".notdef", "square"] + list(MAP.values()) + ["both"]
COLORS = [(1, 0, 0, 1), (0, 1, 0, 1), (0, 0, 1, 1)]


def square():
    pen = TTGlyphPen(None)
    pen.moveTo((100, -100))
    pen.lineTo((100, 900))
    pen.lineTo((1100, 900))
    pen.lineTo((1100, -100))
    pen.closePath()
    return pen.glyph()


def base():
    f = FontBuilder(EM, isTTF=True)
    f.setupGlyphOrder(ORDER)
    f.setupCharacterMap(MAP)
    empty = TTGlyphPen(None).glyph()
    f.setupGlyf({g: square() if g == "square" else empty for g in ORDER})
    f.setupHorizontalMetrics({g: (0 if g == "joiner" else 1200, 100 if g == "square" else 0) for g in ORDER})
    f.setupHorizontalHeader(ascent=950, descent=-250)
    f.setupNameTable({"familyName": "Kalka Test Emoji", "styleName": "Regular"})
    f.setupOS2()
    f.setupPost(keepGlyphNames=False)
    addOpenTypeFeaturesFromString(f.font, "feature ccmp { sub green skin by both; sub woman joiner girl by both; sub f r by both; } ccmp;")
    return f.font


def save(font, name):
    font["head"].created = font["head"].modified = 0
    font.recalcTimestamp = False
    font.save(os.path.join(HERE, name))


f = base()
f["COLR"] = buildCOLR({g: [("square", c)] for g, c in DRAWN.items()}, version=0)
f["CPAL"] = buildCPAL([COLORS])
save(f, "shapes.ttf")

f = base()
line = {"Extend": "pad", "ColorStop": [(0.0, 0), (1.0, 2)]}
shades = {
    # From red on the left to blue on the right.
    "red": {"Format": 10, "Glyph": "square", "Paint": {"Format": 4, "ColorLine": line, "x0": 100, "y0": 0, "x1": 1100, "y1": 0, "x2": 100, "y2": 1000}},
    # A green square half the size, moved up: only what is in the red one stays.
    "green": {
        "Format": 32,
        "CompositeMode": "src_in",
        "SourcePaint": {"Format": 14, "dx": 0, "dy": 500, "Paint": {"Format": 10, "Glyph": "square", "Paint": {"Format": 2, "PaletteIndex": 1, "Alpha": 1.0}}},
        "BackdropPaint": {"Format": 10, "Glyph": "square", "Paint": {"Format": 2, "PaletteIndex": 0, "Alpha": 1.0}},
    },
    # Red in the middle, blue around.
    "both": {"Format": 10, "Glyph": "square", "Paint": {"Format": 6, "ColorLine": line, "x0": 600, "y0": 400, "r0": 0, "x1": 600, "y1": 400, "r1": 500}},
}
f["COLR"] = buildCOLR(shades, version=1, glyphMap=f.getReverseGlyphMap())
f["CPAL"] = buildCPAL([COLORS])
save(f, "shades.ttf")

f = base()
f["sbix"] = newTable("sbix")
f["sbix"].version, f["sbix"].flags, f["sbix"].numStrikes = 1, 1, 1
strike = Strike(ppem=100, resolution=72)
for g in ORDER:
    data = None
    if g in DRAWN:
        out = io.BytesIO()
        Image.new("RGBA", (100, 100), tuple(int(v * 255) for v in COLORS[DRAWN[g]])).save(out, "PNG")
        data = out.getvalue()
    strike.glyphs[g] = Glyph(glyphName=g, graphicType="png " if data else None, imageData=data, originOffsetX=10 if data else 0, originOffsetY=-10 if data else 0)
f["sbix"].strikes = {100: strike}
save(f, "pictures.ttf")
