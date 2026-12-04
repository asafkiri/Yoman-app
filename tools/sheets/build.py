#!/usr/bin/env python3
"""Redraw the partners' documents as SVG sheets for the site's document folders.

Each page of a PDF becomes content/documents/<doc>-<n>.svg, drawn from the
page's own coordinates. The script reads MuPDF's SVG rendering of the page
(exact paint order and clips), then:
- drops what the page's clips hide, and keeps a clip only where it cuts,
- bakes the transforms into page coordinates (points, y down),
- writes text as text, one x per glyph, in the documents' own fonts,
- removes the people's names and re-lays the line they were on,
- draws pictures from --art (vector outlines traced by art.py), and leaves
  out any other picture: the run stops if a page shows one it cannot draw.
It then writes each page's size and words into content/documents.json, where
the document's entry, written by hand, must already be, and checks that no
name is left in what it wrote. Run fonts.py after it.

Usage: build.py --repo DIR --names FILE [--art FILE] [--font KEY=TTF ...] DOC=FILE.pdf ...
The names file (one name per line) stays outside the repository.
Needs PyMuPDF and fontTools.
"""
import sys, re, json, math, html, argparse, pathlib
import xml.etree.ElementTree as ET
import pymupdf
from fontTools.ttLib import TTFont

FONT_DEFAULTS = {
    'r': '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    'b': '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    'i': '/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf',
    'h': '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
    'hb': '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
}
ap_ = argparse.ArgumentParser(description=__doc__.split('\n')[0])
ap_.add_argument('--repo', required=True, type=pathlib.Path)
ap_.add_argument('--names', required=True, type=pathlib.Path, help='one name per line; never in the repository')
ap_.add_argument('--art', type=pathlib.Path, help='traced pictures, from art.py')
ap_.add_argument('--font', action='append', default=[], help='KEY=TTF, to replace a default font file')
ap_.add_argument('docs', nargs='+', metavar='DOC=FILE.pdf')
ARGS = ap_.parse_args()
DOCS = [tuple(a.split('=', 1)) for a in ARGS.docs]
OUT = ARGS.repo / 'content' / 'documents'
INDEX = ARGS.repo / 'content' / 'documents.json'

SVG = '{http://www.w3.org/2000/svg}'

def tg(el):
    return el.tag.rsplit('}', 1)[-1]

# ---------------------------------------------------------------- fonts
FONTFILES = dict(FONT_DEFAULTS, **dict(f.split('=', 1) for f in ARGS.font))

class Metrics:
    def __init__(self, path):
        f = TTFont(path)
        self.cmap = f.getBestCmap()
        self.hmtx = f['hmtx'].metrics
        self.upm = f['head'].unitsPerEm
        hh = f['hhea']
        self.asc, self.desc = hh.ascent / self.upm, -hh.descent / self.upm

    def adv(self, ch, size):
        g = self.cmap.get(ord(ch))
        return size * 0.6 if g is None else self.hmtx[g][0] / self.upm * size

    def has(self, ch):
        return ord(ch) in self.cmap

FONTS = {k: Metrics(v) for k, v in FONTFILES.items()}
SEEN_FONTS = {}

def fontkey(family, weight, style):
    fam = family.split('+')[-1].replace(' ', '')
    bold = 'Bold' in fam or weight == 'bold'
    italic = 'Oblique' in fam or 'Italic' in fam or style == 'italic'
    if 'Liberation' in fam or 'Helvetica' in fam or 'Arial' in fam:
        assert not italic, fam
        k = 'hb' if bold else 'h'
    elif fam.startswith('DejaVuSans'):
        assert not (bold and italic), fam
        k = 'b' if bold else 'i' if italic else 'r'
    else:
        raise ValueError('font ' + fam)
    SEEN_FONTS[(fam, weight, style)] = k
    return k

# ---------------------------------------------------------------- geometry
I = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)
NUM = r'[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?'

def mat(s):
    if not s:
        return I
    n = [float(v) for v in re.findall(NUM, s)]
    assert s.lstrip().startswith('matrix') and len(n) == 6, s
    return tuple(n)

def mul(p, c):
    """The matrix that applies c first, then p."""
    a1, b1, c1, d1, e1, f1 = p
    a2, b2, c2, d2, e2, f2 = c
    return (a1 * a2 + c1 * b2, b1 * a2 + d1 * b2, a1 * c2 + c1 * d2,
            b1 * c2 + d1 * d2, a1 * e2 + c1 * f2 + e1, b1 * e2 + d1 * f2 + f1)

def ap(m, x, y):
    return (m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5])

def mscale(m):
    return math.sqrt(abs(m[0] * m[3] - m[1] * m[2]))

def bbox_of(pts):
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return (min(xs), min(ys), max(xs), max(ys))

def inter(a, b):
    r = (max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3]))
    return r if r[2] > r[0] and r[3] > r[1] else None

def inside(inner, outer, eps=0.25):
    return (inner[0] >= outer[0] - eps and inner[1] >= outer[1] - eps and
            inner[2] <= outer[2] + eps and inner[3] <= outer[3] + eps)

TOK = re.compile(r'([A-Za-z])|(' + NUM + ')')

def parse_d(d):
    toks = TOK.findall(d)
    i, cmd, segs = 0, None, []
    cx = cy = sx = sy = 0.0

    def num():
        nonlocal i
        a, b = toks[i]
        assert not a, d[:80]
        i += 1
        return float(b)

    while i < len(toks):
        a, _ = toks[i]
        if a:
            cmd = a
            i += 1
            if cmd in 'Zz':
                segs.append(('Z',))
                cx, cy = sx, sy
                continue
        assert cmd in ('M', 'L', 'H', 'V', 'C'), (cmd, d[:80])
        if cmd == 'M':
            cx, cy = num(), num()
            sx, sy = cx, cy
            segs.append(('M', cx, cy))
            cmd = 'L'
        elif cmd == 'L':
            cx, cy = num(), num()
            segs.append(('L', cx, cy))
        elif cmd == 'H':
            cx = num()
            segs.append(('L', cx, cy))
        elif cmd == 'V':
            cy = num()
            segs.append(('L', cx, cy))
        else:
            x1, y1, x2, y2, cx, cy = num(), num(), num(), num(), num(), num()
            segs.append(('C', x1, y1, x2, y2, cx, cy))
    return segs

def q(v):
    return int(round(v * 100))

def fmt(n):
    """A coordinate kept in hundredths of a point, written short."""
    sg = '-' if n < 0 else ''
    ip, fp = divmod(abs(n), 100)
    if fp == 0:
        return f'{sg}{ip}'
    return f'{sg}{ip if ip else ""}.' + f'{fp:02d}'.rstrip('0')

def nums(vals):
    s = ''
    for k, v in enumerate(vals):
        f = fmt(v)
        if k and not f.startswith('-'):
            s += ' '
        s += f
    return s

def tx_segs(segs, m):
    out, pts = [], []
    for s in segs:
        if s[0] == 'Z':
            out.append(('Z',))
            continue
        vals, t = s[1:], []
        for k in range(0, len(vals), 2):
            x, y = ap(m, vals[k], vals[k + 1])
            t += [q(x), q(y)]
            pts.append((x, y))
        out.append((s[0], *t))
    return out, pts

def emit_d(segs):
    out = []
    cx = cy = sx = sy = 0
    for s in segs:
        c = s[0]
        if c == 'M':
            x, y = s[1], s[2]
            out.append('M' + nums([x, y]) if not out else 'm' + nums([x - cx, y - cy]))
            cx, cy = sx, sy = x, y
        elif c == 'L':
            x, y = s[1], s[2]
            dx, dy = x - cx, y - cy
            if dy == 0:
                out.append('h' + fmt(dx))
            elif dx == 0:
                out.append('v' + fmt(dy))
            else:
                out.append('l' + nums([dx, dy]))
            cx, cy = x, y
        elif c == 'C':
            x1, y1, x2, y2, x, y = s[1:]
            out.append('c' + nums([x1 - cx, y1 - cy, x2 - cx, y2 - cy, x - cx, y - cy]))
            cx, cy = x, y
        else:
            out.append('z')
            cx, cy = sx, sy
    return ''.join(out)

def r2(v):
    return fmt(q(v))

# ---------------------------------------------------------------- clips
class Clip:
    def __init__(self, cid, el):
        self.id = cid
        segs_all, pts, curves = [], [], False
        for p in el:
            if tg(p) != 'path':
                raise ValueError('clip child ' + tg(p))
            segs, ps = tx_segs(parse_d(p.get('d')), mat(p.get('transform')))
            segs_all += segs
            pts += ps
            curves = curves or any(s[0] == 'C' for s in segs)
            if p.get('clip-rule') or p.get('fill-rule'):
                raise ValueError('clip rule')
        self.segs = segs_all
        if not pts:
            self.empty, self.rect, self.bbox = True, True, None
            return
        self.bbox = bbox_of(pts)
        w, h = self.bbox[2] - self.bbox[0], self.bbox[3] - self.bbox[1]
        # A clip to an empty area ("0 0 0 0 re W n" in the file) hides everything under it.
        self.empty = w < 0.01 or h < 0.01
        xs = {round(p[0], 2) for p in pts}
        ys = {round(p[1], 2) for p in pts}
        self.rect = not curves and len(xs) <= 2 and len(ys) <= 2

# ---------------------------------------------------------------- items
class Item:
    pass

def text_item(el, M):
    m = mul(M, mat(el.get('transform')))
    spans = [c for c in el]
    assert len(spans) == 1 and tg(spans[0]) == 'tspan', 'text children'
    ts = spans[0]
    chars = ts.text or ''
    xs = [float(v) for v in ts.get('x').split()]
    y = float(ts.get('y'))
    assert len(xs) == len(chars), (len(xs), len(chars), chars)
    it = Item()
    it.kind = 'text'
    it.font = fontkey(el.get('font-family'), el.get('font-weight'), el.get('font-style'))
    it.fill = el.get('fill')
    s = mscale(m)
    it.size = float(el.get('font-size')) * s
    rot = (m[0] / s, m[1] / s, m[2] / s, m[3] / s)
    it.rot = None if (abs(rot[0] - 1) < 1e-6 and abs(rot[1]) < 1e-6 and abs(rot[2]) < 1e-6 and abs(rot[3] - 1) < 1e-6) else rot
    met = FONTS[it.font]
    it.glyphs = []  # (x, y, ch) in page coordinates; for rotated text, local x along the baseline
    pts = []
    for x, ch in zip(xs, chars):
        X, Y = ap(m, x, y)
        adv = met.adv(ch, it.size)
        if it.rot is None:
            it.glyphs.append((X, Y, ch))
        else:
            it.glyphs.append((x * s, y * s, ch))
        if not ch.isspace():
            for lx, ly in ((x, y - met.asc * it.size / s), (x + adv / s, y + met.desc * it.size / s)):
                pts.append(ap(m, lx, ly))
    if it.rot is not None:
        it.origin = (m[4], m[5])
    it.bbox = bbox_of(pts) if pts else None
    return it

def path_item(el, M):
    m = mul(M, mat(el.get('transform')))
    segs, pts = tx_segs(parse_d(el.get('d')), m)
    it = Item()
    it.kind = 'path'
    it.segs = segs
    s = mscale(m)
    fill, stroke = el.get('fill'), el.get('stroke')
    if stroke and stroke != 'none':
        assert fill == 'none', 'fill and stroke on one path'
        w = float(el.get('stroke-width', '1')) * s
        dash = el.get('stroke-dasharray')
        if dash:
            dash = ','.join(r2(float(v) * s) for v in re.findall(NUM, dash))
        it.style = ('s', stroke, r2(w), el.get('stroke-linecap', 'butt'), el.get('stroke-linejoin', 'miter'),
                    el.get('stroke-miterlimit', '4'), dash)
        pad = max(w / 2, 0.3)
    else:
        assert fill and fill != 'none', 'path with no paint'
        it.style = ('f', fill, el.get('fill-rule', 'nonzero'))
        pad = 0.05
    b = bbox_of(pts) if pts else None
    it.bbox = b and (b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad)
    for k in el.attrib:
        if k not in ('transform', 'd', 'fill', 'fill-rule', 'stroke', 'stroke-width', 'stroke-linecap',
                     'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray'):
            raise ValueError('path attribute ' + k)
    return it

def collect(root):
    clips = {}
    masks = {}
    for el in root.iter():
        if tg(el) == 'clipPath':
            clips[el.get('id')] = Clip(el.get('id'), el)
        elif tg(el) == 'mask':
            masks[el.get('id')] = el
    items = []

    def walk(el, M, chain):
        t = tg(el)
        if t in ('defs', 'clipPath', 'mask'):
            return
        if t in ('svg', 'g'):
            for k in el.attrib:
                if k not in ('clip-path', 'transform', 'mask', 'version', 'width', 'height', 'viewBox'):
                    raise ValueError('group attribute ' + k)
            M2 = mul(M, mat(el.get('transform')))
            c = chain
            if el.get('clip-path'):
                c = chain + [clips[el.get('clip-path')[5:-1]]]
            if el.get('mask'):
                items.append(art_item(el, M2, c))
                return
            for ch in el:
                walk(ch, M2, c)
        elif t == 'path':
            it = path_item(el, M)
            it.chain = chain
            items.append(it)
        elif t == 'text':
            it = text_item(el, M)
            it.chain = chain
            items.append(it)
        elif t in ('use', 'image'):
            items.append(art_item(el, M, chain))
        else:
            raise ValueError('element ' + t)

    walk(root, I, [])
    return items

def art_item(el, M, chain):
    """A picture (a masked group, or a picture alone): a placeholder for its traced outlines."""
    found = []

    def add(node, m):
        w, h = float(node.get('width')), float(node.get('height'))
        found.append((w, h, bbox_of([ap(m, x, y) for x, y in ((0, 0), (w, 0), (0, h), (w, h))])))

    def walk(node, m):
        for ch in node:
            m2 = mul(m, mat(ch.get('transform')))
            if tg(ch) in ('use', 'image'):
                add(ch, m2)
            elif tg(ch) == 'g':
                walk(ch, m2)

    if tg(el) in ('use', 'image'):
        add(el, mul(M, mat(el.get('transform'))))
    else:
        walk(el, M)
    assert len(found) == 1, found
    it = Item()
    it.kind, it.chain = 'art', chain
    it.size_px = found[0][:2]
    it.bbox = found[0][2]
    return it

ART = json.loads(ARGS.art.read_text(encoding='utf-8')) if ARGS.art else {}

def replace_art(items, pid):
    out = []
    for it in items:
        if it.kind != 'art' or getattr(it, 'dead', False):
            out.append(it)
            continue
        if it.size_px == (1.0, 1.0):
            continue  # a 1x1 picture that is fully transparent: nothing to draw
        hits = [a for a in ART.get(pid, []) if all(abs(u - v) < 0.6 for u, v in zip(a['box'], it.bbox))]
        if len(hits) != 1:
            raise SystemExit(f'{pid}: a picture at {[round(v) for v in it.bbox]} has no traced outlines in --art (art.py)')
        a = hits[0]
        layers = list(a['layers'])
        if a['ground']:
            x0, y0, x1, y1 = a['box']
            layers.insert(0, {'fill': a['ground'], 'segs': [['M', x0, y0], ['L', x1, y0], ['L', x1, y1], ['L', x0, y1], ['Z']]})
        for layer in layers:
            p = Item()
            p.kind, p.chain, p.need = 'path', it.chain, it.need
            p.style = ('f', layer['fill'], 'evenodd')
            p.segs = [(sg[0], *[q(v) for v in sg[1:]]) for sg in layer['segs']]
            pts = [(sg[k], sg[k + 1]) for sg in layer['segs'] for k in range(1, len(sg), 2)]
            p.bbox = bbox_of(pts)
            out.append(p)
    return out

def visible(it):
    """None if the clips hide the item, else the clips that still cut it."""
    if it.bbox is None:
        return None
    need = []
    for c in it.chain:
        if c.empty or inter(it.bbox, c.bbox) is None:
            return None
        if c.rect and inside(it.bbox, c.bbox):
            continue
        need.append(c)
    return need

# ---------------------------------------------------------------- names
SEP = '|'

def name_tokens():
    """Every word of every name in the names file, longest first."""
    words = {w for line in ARGS.names.read_text(encoding='utf-8').splitlines() for w in line.split()}
    if not words:
        raise SystemExit('the names file is empty')
    return sorted(words, key=len, reverse=True)

TOKENS = name_tokens()
# A line is touched only if it holds a name. On such a line, a part goes if it
# holds a name or the advisor's label (the word alone, as in a sentence, stays).
DROP_WORDS = TOKENS + ['מנחה:']

def has_name(s, words=TOKENS):
    return any(w in s or w[::-1] in s for w in words)

def relayout_names(items):
    """Remove the names from every line that holds them, and re-lay what is left."""
    texts = [it for it in items if it.kind == 'text' and it.rot is None and not getattr(it, 'dead', False)]
    lines = {}
    for it in texts:
        key = (round(it.glyphs[0][1], 1), it.font, round(it.size, 2), it.fill)
        lines.setdefault(key, []).append(it)
    report = []
    for key, group in lines.items():
        glyphs = sorted({(round(g[0], 2), g[2]) for it in group for g in it.glyphs}, key=lambda g: g[0])
        visual = ''.join(ch for _, ch in glyphs)
        if not has_name(visual):
            continue
        met = FONTS[key[1]]
        size = key[2]
        # Split at wide gaps first: a page number at the other end of the line stays where it is.
        chunks, cur = [], []
        for g in glyphs:
            if cur and not g[1].isspace():
                prev = [h for h in cur if not h[1].isspace()]
                if prev and g[0] - (prev[-1][0] + met.adv(prev[-1][1], size)) > 4 * size:
                    chunks.append(cur)
                    cur = []
            cur.append(g)
        chunks.append(cur)
        kept_all = []
        for chunk in chunks:
            ink = [g for g in chunk if not g[1].isspace()]
            if not has_name(''.join(ch for _, ch in chunk)):
                kept_all += ink
                continue
            right = max(x + met.adv(ch, size) for x, ch in ink)
            segs, cur, seps = [], [], []
            for g in chunk:
                if g[1] == SEP:
                    segs.append(cur)
                    seps.append(g)
                    cur = []
                else:
                    cur.append(g)
            segs.append(cur)
            segs = [[g for g in s if not g[1].isspace()] for s in segs]
            sep_geo = None
            for k, sp in enumerate(seps):
                left_seg, right_seg = segs[k], segs[k + 1]
                if left_seg and right_seg:
                    sep_geo = (min(x for x, _ in right_seg) - (sp[0] + met.adv(SEP, size)),
                               sp[0] - max(x + met.adv(ch, size) for x, ch in left_seg))
                    break
            keep = [s for s in segs if s and not has_name(''.join(ch for _, ch in s), DROP_WORDS)]
            cursor = right
            placed = []
            for k, s in enumerate(reversed(keep)):
                if k:
                    sx = cursor - sep_geo[0] - met.adv(SEP, size)
                    placed.append((sx, SEP))
                    cursor = sx - sep_geo[1]
                s_right = max(x + met.adv(ch, size) for x, ch in s)
                shift = cursor - s_right
                placed += [(x + shift, ch) for x, ch in s]
                cursor = min(x for x, _ in s) + shift
            kept_all += placed
            report.append((len(ink), len(placed)))
        # One text item in place of the group, painted where the first of them was.
        first = min(items.index(it) for it in group)
        new = Item()
        new.kind, new.font, new.fill, new.size, new.rot = 'text', key[1], key[3], size, None
        y = group[0].glyphs[0][1]
        new.glyphs = [(x, y, ch) for x, ch in sorted(kept_all)]
        new.bbox = group[0].bbox
        new.chain = group[0].chain
        new.need = getattr(group[0], 'need', [])
        for it in group:
            it.dead = True
        if new.glyphs:
            items[first] = new
        else:
            items[first].dead = True
    return report

# ---------------------------------------------------------------- output
def esc(s):
    return html.escape(s, quote=False)

def render(items, pid, extra=''):
    defs = {}
    body = []
    open_key, close = None, ''

    def set_clip(need):
        nonlocal open_key, close
        key = tuple(c.id for c in need)
        if key == open_key:
            return
        body.append(close)
        open_key, close = key, ''
        if not need:
            return
        rects = [c for c in need if c.rect]
        others = [c for c in need if not c.rect]
        if rects:
            b = rects[0].bbox
            for c in rects[1:]:
                b = inter(b, c.bbox) or (b[0], b[1], b[0], b[1])
            x, y, w, h = r2(b[0]), r2(b[1]), r2(b[2] - b[0]), r2(b[3] - b[1])
            body.append(f'<svg x="{x}" y="{y}" width="{w}" height="{h}" viewBox="{x} {y} {w} {h}">')
            close = '</svg>' + close
        for c in others:
            cid = f'{pid}-{c.id.replace("clip_", "c")}'
            if cid not in defs:
                defs[cid] = f'<clipPath id="{cid}"><path d="{emit_d(c.segs)}"/></clipPath>'
            body.append(f'<g clip-path="url(#{cid})">')
            close = '</g>' + close

    run = None  # a run of paths with one style, written as one path

    def flush():
        nonlocal run
        if run:
            style, segs = run[0], run[1]
            body.append(path_tag(style, segs))
        run = None

    for it in items:
        if getattr(it, 'dead', False):
            continue
        need = it.need
        if tuple(c.id for c in need) != open_key:
            flush()
            set_clip(need)
        if it.kind == 'path':
            if run and run[0] == it.style and (it.style[0] == 's' or not any(inter(it.bbox, b) for b in run[2])):
                run[1].extend(it.segs)
                run[2].append(it.bbox)
                continue
            flush()
            run = [it.style, list(it.segs), [it.bbox]]
        else:
            flush()
            body.append(text_tag(it))
    flush()
    body.append(close)
    d = ''.join(defs.values())
    return (f'<defs>{d}</defs>' if d else '') + ''.join(body) + extra

def path_tag(style, segs):
    d = emit_d(segs)
    if style[0] == 'f':
        _, fill, rule = style
        a = f' fill="{fill}"'
        if rule == 'evenodd':
            a += ' fill-rule="evenodd"'
    else:
        _, stroke, w, cap, join, miter, dash = style
        a = f' stroke="{stroke}"'
        if w != '1':
            a += f' stroke-width="{w}"'
        if cap != 'butt':
            a += f' stroke-linecap="{cap}"'
        if join != 'miter':
            a += f' stroke-linejoin="{join}"'
        if miter != '10':
            a += f' stroke-miterlimit="{miter}"'
        if dash:
            a += f' stroke-dasharray="{dash}"'
    return f'<path{a} d="{d}"/>'

def text_tag(it):
    gl = [g for g in it.glyphs if not g[2].isspace()]
    if not gl:
        return ''
    for g in gl:
        if not FONTS[it.font].has(g[2]):
            raise ValueError(f'glyph {g[2]!r} missing in font {it.font}')
    ys = {round(g[1], 2) for g in gl}
    cls = '' if it.font == 'r' else f' class="{it.font}"'
    xs = ' '.join(r2(g[0]) for g in gl)
    chars = esc(''.join(g[2] for g in gl))
    a = f'{cls} font-size="{r2(it.size)}" fill="{it.fill}"'
    if it.rot is None:
        assert len(ys) == 1, ys
        return f'<text{a} x="{xs}" y="{r2(gl[0][1])}">{chars}</text>'
    r = it.rot
    m = ' '.join(f'{round(v, 5):g}' for v in r) + f' {r2(it.origin[0])} {r2(it.origin[1])}'
    return f'<text{a} transform="matrix({m})" x="{xs}" y="{r2(gl[0][1])}">{chars}</text>'

# ---------------------------------------------------------------- reading text
LTR = re.compile(r'[A-Za-z0-9À-ɏͰ-Ͽ]')
MIRROR = str.maketrans('()[]{}<>', ')(][}{><')
INNER = set(' .,:;/-–+×=%°²³·*^_~\'"()[]≈≤≥<>')
OPENS, CLOSES = '([{', ')]}'

def logical(visual):
    """An RTL line in visual order (left to right), in reading order.

    Runs of Latin letters and digits keep their order; everything else is read
    from right to left, with brackets mirrored. A bracket at the edge of a run
    goes with the run only if its pair is in the run."""
    n = len(visual)
    runs, i = [], 0
    while i < n:
        if not LTR.match(visual[i]):
            i += 1
            continue
        j = last = i
        while j < n and (LTR.match(visual[j]) or visual[j] in INNER):
            if LTR.match(visual[j]) or visual[j] in '%°²³':
                last = j
            j += 1
        a, b = i, last + 1
        grew = True
        while grew:
            grew = False
            run = visual[a:b]
            for o, c in zip(OPENS, CLOSES):
                if run.count(o) > run.count(c) and b < n and visual[b] == c:
                    b, grew = b + 1, True
                elif run.count(c) > run.count(o) and a > 0 and visual[a - 1] == o:
                    a, grew = a - 1, True
                elif run.count(o) == run.count(c) and 0 < a and b < n and visual[a - 1] == o and visual[b] == c:
                    a, b, grew = a - 1, b + 1, True
        if runs and a < runs[-1][1]:
            a = runs.pop()[0]
        runs.append((a, b))
        i = b
    out, pos = [], n
    for a, b in reversed(runs):
        out.append(visual[b:pos][::-1].translate(MIRROR))
        out.append(visual[a:b])
        pos = a
    out.append(visual[:pos][::-1].translate(MIRROR))
    return ''.join(out)

def reading_text(items):
    """The page's words, line by line, for the site's search."""
    rows = []
    for it in items:
        if getattr(it, 'dead', False) or it.kind != 'text' or it.rot is not None:
            continue
        for x, y, ch in it.glyphs:
            rows.append((round(y), x, ch, it.size, it.font))
    rows.sort(key=lambda g: (g[0], g[1]))
    lines = []
    i = 0
    while i < len(rows):
        j = i
        while j < len(rows) and rows[j][0] == rows[i][0]:
            j += 1
        line = rows[i:j]
        chunks, cur = [], []
        for g in line:
            if cur:
                p = cur[-1]
                gap = g[1] - (p[1] + FONTS[p[4]].adv(p[2], p[3]))
                if gap > 1.2 * g[3]:
                    chunks.append(cur)
                    cur = []
            cur.append(g)
        chunks.append(cur)
        for c in reversed(chunks):
            seen, vis = set(), []
            for g in c:
                k = (round(g[1], 1), g[2])
                if k in seen:
                    continue
                seen.add(k)
                vis.append(g)
            # a space where the words stand apart, also where the file draws no space glyph
            s = ''
            for k, g in enumerate(vis):
                if k and not g[2].isspace() and not vis[k - 1][2].isspace():
                    p = vis[k - 1]
                    if g[1] - (p[1] + FONTS[p[4]].adv(p[2], p[3])) > 0.18 * g[3]:
                        s += ' '
                s += g[2]
            t = re.sub(r'\s+', ' ', logical(s)).strip()
            if t:
                lines.append(t)
        i = j
    return lines

# ---------------------------------------------------------------- main
def names_left(items, lines):
    """True if a name is still on the page: in a line as read, or in a piece of text."""
    if any(has_name(l) for l in lines):
        return True
    return any(has_name(''.join(g[2] for g in it.glyphs)) for it in items
               if it.kind == 'text' and not getattr(it, 'dead', False))

def main():
    index = json.loads(INDEX.read_text(encoding='utf-8'))
    entries = {d['id']: d for f in index['folders'] for d in f['docs']}
    OUT.mkdir(parents=True, exist_ok=True)
    for did, pdf in DOCS:
        if did not in entries:
            raise SystemExit(f'{did}: write its entry in {INDEX} first (folder, id, title)')
        entry = entries[did]
        old = entry.get('pages', [])
        pages = []
        for pno, page in enumerate(pymupdf.open(pdf)):
            pid = f'{did}-{pno + 1}'
            items = collect(ET.fromstring(page.get_svg_image(text_as_path=False)))
            for it in items:
                it.need = visible(it)
                if it.need is None:
                    it.dead = True
            report = relayout_names(items)
            items = replace_art(items, pid)
            text = reading_text(items)
            if names_left(items, text):
                raise SystemExit(f'{pid}: a name is still on the page; nothing was written for it')
            W, H = page.rect.width, page.rect.height
            svg = (f'<svg xmlns="http://www.w3.org/2000/svg" class="paper" viewBox="0 0 {r2(W)} {r2(H)}" '
                   f'fill="none" stroke-miterlimit="10"><rect width="{r2(W)}" height="{r2(H)}" fill="#fff"/>'
                   f'{render(items, pid)}</svg>\n')
            (OUT / f'{pid}.svg').write_text(svg, encoding='utf-8')
            live = [it for it in items if not getattr(it, 'dead', False)]
            print(pid, len(svg.encode()), 'bytes,', len(live), 'items drawn,',
                  sum(1 for it in live if it.need), 'clipped; name lines (glyphs before, after):', report)
            prev = old[pno] if pno < len(old) else {}
            pages.append({'file': f'{pid}.svg', 'title': prev.get('title', ''),
                          'w': round(W, 2), 'h': round(H, 2), 'text': '\n'.join(text)})
        for stale in OUT.glob(f'{did}-*.svg'):
            if stale.name not in {p['file'] for p in pages}:
                stale.unlink()
        if len(old) != len(pages):
            print(f'{did}: {len(old)} pages before, {len(pages)} now: check the page titles in {INDEX}')
        entry['pages'] = pages
    INDEX.write_text(json.dumps(index, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print('fonts in the files:', sorted(set(SEEN_FONTS.values())), '- now run fonts.py')

main()
