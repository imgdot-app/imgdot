"""Estrae in tracciati vettoriali le lettere del logo da MADE Outer Sans, ognuna a sé: spazi e puntino li disegna build-logo.mjs."""
import json, os
from fontTools.ttLib import TTFont
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

NAME = [('i', 'Bold'), ('m', 'Bold'), ('g', 'Bold'), ('D', 'Regular'), ('O', 'Regular'), ('T', 'Regular')]

def contours(glyph):
    pen = RecordingPen(); glyph.draw(pen)
    out = [[]]
    for op in pen.value:
        out[-1].append(op)
        if op[0] in ('closePath', 'endPath'): out.append([])
    return [c for c in out if c]

def letter(ch, weight):
    font = TTFont(os.path.expanduser(f'~/Library/Fonts/MADE Outer Sans {weight} PERSONAL USE.otf'))
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    def bounds(draw):
        p = BoundsPen(glyphs); draw(p); return p.bounds
    k = 100 / bounds(glyphs[cmap[ord('I')]].draw)[3]  # maiuscole alte 100, y verso il basso
    parts = contours(glyphs[cmap[ord(ch)]])
    if ch == 'i': parts = [min(parts, key=lambda c: min(p[1] for _, pts in c for p in pts))]  # solo l'asta: il puntino è un cerchio perfetto
    shape = RecordingPen(); shape.value = [op for c in parts for op in c]
    x0, _, x1, _ = bounds(shape.replay)
    pen = SVGPathPen(glyphs, ntos=lambda v: ('%.3f' % v).rstrip('0').rstrip('.'))
    shape.replay(TransformPen(pen, (k, 0, 0, -k, -x0 * k, 100)))
    return {'letter': ch, 'w': round((x1 - x0) * k, 3), 'd': pen.getCommands()}

if __name__ == '__main__':
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'letters.json'), 'w') as f:
        json.dump([letter(*l) for l in NAME], f)
