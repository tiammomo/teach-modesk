"""Regenerate the optional local UI font with fonttools[woff]==4.69.1 and brotli==1.2.1.

All inputs are the existing OFL-licensed Noto Sans SC variable shards. Copy
only independent horizontal glyphs, preserving their original weight deltas.
The full font remains available as the next fallback for arbitrary input.
"""
from pathlib import Path
import re
import sys
from fontTools.ttLib import TTFont
from fontTools.fontBuilder import FontBuilder

root = Path(__file__).resolve().parent.parent
dest = root / 'packages/web/fonts'
src = root / 'node_modules/@fontsource-variable/noto-sans-sc'
codes = set(map(ord, (dest / 'characters.txt').read_text(encoding='utf8').strip()))
# LanDesk also works when opened from a local file, without the Vite host.
lan = '--lan' in sys.argv
if lan:
    folder = root / 'teach-landesk'
    codes = {ord(c) for file in [*folder.glob('src/*.ts*'), *folder.glob('web/*.html'),
                                  folder / 'web/demo.js', folder / 'web/advisor.js', *folder.glob('*.go')]
             if not file.name.endswith('_test.go')
             for c in re.findall(r'[一-鿿]', file.read_text(encoding='utf8'))}
    codes.update(map(ord, '　，。、！？（）：【】「」'))
base = TTFont(src / 'files/noto-sans-sc-119-wght-normal.woff2', recalcTimestamp=False)
glyphs = {'.notdef': base['glyf']['.notdef']}
metrics = {'.notdef': base['hmtx']['.notdef']}
weights = {'.notdef': []}
mapping = {}
for file in sorted((src / 'files').glob('*-wght-normal.woff2')):
    font = TTFont(file)
    cmap = font.getBestCmap()
    for code in sorted((codes - mapping.keys()) & cmap.keys()):
        original = cmap[code]
        name = f'uni{code:04X}'
        glyph = font['glyf'][original]
        if glyph.isComposite() or font['head'].unitsPerEm != base['head'].unitsPerEm:
            raise ValueError(f'Unsupported glyph {name}')
        glyphs[name] = glyph
        metrics[name] = font['hmtx'][original]
        weights[name] = font['gvar'].variations[original]
        mapping[code] = name
if mapping.keys() != codes:
    raise ValueError(f'Missing glyphs {codes - mapping.keys()}')

builder = FontBuilder(base['head'].unitsPerEm, isTTF=True)
builder.setupGlyphOrder(list(glyphs))
builder.setupCharacterMap(mapping)
builder.setupGlyf(glyphs)
builder.setupHorizontalMetrics(metrics)
for tag in ['head', 'hhea', 'OS/2', 'post', 'name', 'fvar', 'avar', 'STAT', 'gasp', 'prep']:
    builder.font[tag] = base[tag]
builder.font['OS/2'].recalcUnicodeRanges(builder.font)
builder.setupGvar(weights)
for record in builder.font['name'].names:
    if record.nameID in (1, 3, 4, 6, 16, 25):
        name = 'MoDeskHan' if record.nameID in (6, 25) else 'MoDesk Han'
        record.string = name.encode(record.getEncoding())
builder.font.recalcTimestamp = False
builder.font.flavor = 'woff2'
builder.save(folder / 'web/MoDeskHan.woff2' if lan else dest / 'MoDeskHan.woff2')
(dest / 'LICENSE').write_bytes((src / 'LICENSE').read_bytes())
print(f'{len(mapping)} glyphs')
