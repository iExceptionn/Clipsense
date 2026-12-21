# Zet Archivo om naar het lettertypeformaat van three.js (typeface JSON), voor 3D-tekst in animaties.
# Alleen nodig als het lettertype verandert. Vereist: pip install fonttools brotli
# Gebruik: python scripts/make-font3d.py
import json
import os

from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = os.path.join(os.path.dirname(__file__), '..', 'src', 'fonts')
SOURCE = os.path.join(ROOT, 'archivo-latin-standard-normal.woff2')
WEIGHTS = {'regular': 500, 'bold': 800}


class OutlinePen(BasePen):
    # Schrijft de omtrek in de volgorde die three.js verwacht: eerst het eindpunt, dan de hulppunten.
    def __init__(self, glyphs):
        super().__init__(glyphs)
        self.parts = []

    def add(self, action, *points):
        self.parts.append(action)
        for x, y in points:
            self.parts += [str(round(x)), str(round(y))]

    def _moveTo(self, point):
        self.add('m', point)

    def _lineTo(self, point):
        self.add('l', point)

    def _qCurveToOne(self, control, point):
        self.add('q', point, control)

    def _curveToOne(self, control1, control2, point):
        self.add('b', point, control1, control2)

    def _closePath(self):
        pass


def convert(weight):
    font = TTFont(SOURCE)
    font = instantiateVariableFont(font, {'wght': weight, 'wdth': 100})
    glyph_set = font.getGlyphSet()
    metrics = font['hmtx'].metrics
    glyphs = {}
    for code, name in font.getBestCmap().items():
        pen = OutlinePen(glyph_set)
        glyph_set[name].draw(pen)
        bounds = font['glyf'][name]
        glyphs[chr(code)] = {
            'ha': metrics[name][0],
            'x_min': getattr(bounds, 'xMin', 0),
            'x_max': getattr(bounds, 'xMax', 0),
            'o': ' '.join(pen.parts),
        }
    head = font['head']
    post = font['post']
    return {
        'glyphs': glyphs,
        'familyName': 'Archivo',
        'ascender': font['hhea'].ascent,
        'descender': font['hhea'].descent,
        'underlinePosition': post.underlinePosition,
        'underlineThickness': post.underlineThickness,
        'boundingBox': {'yMin': head.yMin, 'xMin': head.xMin, 'yMax': head.yMax, 'xMax': head.xMax},
        'resolution': head.unitsPerEm,
        'original_font_information': {'license': 'SIL Open Font License 1.1, see LICENSE.txt', 'weight': weight},
    }


for label, weight in WEIGHTS.items():
    target = os.path.join(ROOT, f'archivo-3d-{label}.json')
    with open(target, 'w', encoding='utf-8') as file:
        json.dump(convert(weight), file, separators=(',', ':'), ensure_ascii=False)
    print(target, os.path.getsize(target))
