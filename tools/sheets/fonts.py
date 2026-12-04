#!/usr/bin/env python3
"""Subset the sheets' fonts to the characters that content/documents/*.svg use.

The fonts are the documents' own: DejaVu Sans, Bold and Oblique (keys r, b, i)
and Liberation Sans and Bold (h, hb; the documents' Helvetica is drawn with it).
They are renamed as their licenses ask of a changed font: DejaVu (Bitstream
Vera license) may not keep the names Bitstream or Vera, and Liberation (SIL OFL
1.1) may not keep its reserved names Liberation, Arimo, Tinos or Cousine. The
copyright and license stay in each file, and in assets/fonts/LICENSE-*.txt.

Usage: fonts.py --repo DIR [--font KEY=TTF ...]
Needs fontTools and brotli.
"""
import re, html, argparse, pathlib
from fontTools import subset
from fontTools.ttLib import TTFont

DEFAULTS = {
    'r': '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    'b': '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    'i': '/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf',
    'h': '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
    'hb': '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
}
FACES = {  # key: (file, family, style, weight); the CSS is in assets/project.css
    'r': ('sheet-sans', 'Sheet Sans', 'Regular', 400),
    'b': ('sheet-sans-bold', 'Sheet Sans', 'Bold', 700),
    'i': ('sheet-sans-oblique', 'Sheet Sans', 'Oblique', 400),
    'h': ('sheet-grotesk', 'Sheet Grotesk', 'Regular', 400),
    'hb': ('sheet-grotesk-bold', 'Sheet Grotesk', 'Bold', 700),
}
TEXT = re.compile(r'<text(?: class="([a-z]+)")?[^>]*>([^<]*)</text>')

ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
ap.add_argument('--repo', required=True, type=pathlib.Path)
ap.add_argument('--font', action='append', default=[], help='KEY=TTF, to replace a default font file')
args = ap.parse_args()
src = dict(DEFAULTS, **dict(f.split('=', 1) for f in args.font))

used = {k: set() for k in FACES}
for svg in sorted((args.repo / 'content' / 'documents').glob('*.svg')):
    for cls, chars in TEXT.findall(svg.read_text(encoding='utf-8')):
        used[cls or 'r'].update(html.unescape(chars))

for key, (fname, family, style, weight) in FACES.items():
    font = TTFont(src[key])
    missing = [c for c in used[key] if ord(c) not in font.getBestCmap()]
    if missing:
        raise SystemExit(f'{src[key]} has no glyph for {missing}')
    opts = subset.Options()
    opts.layout_features = []      # each glyph has its own place: no kerning, no ligatures
    opts.hinting = False
    opts.notdef_outline = True
    opts.name_IDs = [0, 13, 14]    # the copyright and the license stay; the names are written below
    opts.flavor = 'woff2'
    opts.drop_tables += ['FFTM', 'MATH', 'kern', 'GDEF', 'GPOS', 'GSUB']
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=sorted({ord(c) for c in used[key]} | {0x20}))
    sub.subset(font)
    full = family if style == 'Regular' else f'{family} {style}'
    ps = family.replace(' ', '') + ('' if style == 'Regular' else f'-{style}')
    for nid, val in ((1, family), (2, style), (3, f'{ps};subset'), (4, full), (6, ps)):
        font['name'].setName(val, nid, 3, 1, 0x409)
        font['name'].setName(val, nid, 1, 0, 0)
    font['OS/2'].usWeightClass = weight
    out = args.repo / 'assets' / 'fonts' / f'{fname}.woff2'
    font.save(out)
    print(out.name, len(used[key]), 'characters,', out.stat().st_size, 'bytes')
