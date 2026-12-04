#!/usr/bin/env python3
"""Trace the pictures of the parking document (A12) into filled vector outlines, for build.py --art.

The document shows 13 formulas on page 1 and a chart on page 2 as pictures.
Each is traced at its own resolution and placed in page coordinates (points,
y down) where the page draws it. The places and the chart's colors are this
document's: a new version may need them changed (build.py stops on a picture
it has no outlines for).
Usage: art.py <parking.pdf> <out.json> [doc id, default parking]
Needs PyMuPDF, numpy and potracer.
"""
import sys, json
import numpy as np
import pymupdf
import potrace

PDF, OUT = sys.argv[1], sys.argv[2]
DOC = sys.argv[3] if len(sys.argv) > 3 else 'parking'
doc = pymupdf.open(PDF)

def rgba(xref, page):
    smask = [im for im in page.get_images(full=True) if im[0] == xref][0][1]
    base = pymupdf.Pixmap(doc, xref)
    W, H = base.width, base.height
    rgb = np.frombuffer(base.samples, np.uint8).reshape(H, W, base.n)[:, :, :3].astype(float)
    a = np.frombuffer(pymupdf.Pixmap(doc, smask).samples, np.uint8).reshape(H, W).astype(float) if smask else np.full((H, W), 255.0)
    return rgb, a

def upsample(cov, k):
    """Bilinear upsampling, so the 0.5 contour follows the smoothed edge between pixels."""
    H, W = cov.shape
    ys = np.clip((np.arange(H * k) + 0.5) / k - 0.5, 0, H - 1)
    xs = np.clip((np.arange(W * k) + 0.5) / k - 0.5, 0, W - 1)
    y0 = np.floor(ys).astype(int); y1 = np.minimum(y0 + 1, H - 1); fy = (ys - y0)[:, None]
    x0 = np.floor(xs).astype(int); x1 = np.minimum(x0 + 1, W - 1); fx = (xs - x0)[None, :]
    top = cov[y0][:, x0] * (1 - fx) + cov[y0][:, x1] * fx
    bot = cov[y1][:, x0] * (1 - fx) + cov[y1][:, x1] * fx
    return top * (1 - fy) + bot * fy

def trace_cov(cov, box, k, turdsize=2):
    H, W = cov.shape
    return trace(upsample(cov, k) >= 0.5, box, W * k, H * k, turdsize=turdsize * k * k)

def trace(mask, box, W, H, turdsize=2):
    """Outlines of a boolean mask, in page points."""
    x0, y0, x1, y1 = box
    sx, sy = (x1 - x0) / W, (y1 - y0) / H
    P = lambda p: (x0 + p.x * sx, y0 + p.y * sy)
    bm = potrace.Bitmap(~mask)  # the tracer draws the False pixels
    plist = bm.trace(turdsize=turdsize, turnpolicy=potrace.POTRACE_TURNPOLICY_MINORITY,
                     alphamax=1.0, opticurve=True, opttolerance=0.2)
    segs = []
    for curve in plist:
        segs.append(['M', *P(curve.start_point)])
        for s in curve.segments:
            if s.is_corner:
                segs.append(['L', *P(s.c)])
                segs.append(['L', *P(s.end_point)])
            else:
                segs.append(['C', *P(s.c1), *P(s.c2), *P(s.end_point)])
        segs.append(['Z'])
    return segs

out = {f'{DOC}-1': [], f'{DOC}-2': []}

# ---- page 1: the formulas (one color each, on a transparent ground)
page = doc[0]
VISIBLE = [(46.4, 474.7), (73.6, 630.8), (111.0, 661.1), (101.1, 691.3), (102.0, 715.9), (108.6, 748.1), (86.9, 784.0),
           (367.9, 630.8), (380.2, 661.1), (364.6, 691.3), (366.0, 715.9), (371.7, 748.1), (343.3, 784.0)]
places = [i for i in page.get_image_info(xrefs=True)
          if any(abs(i['bbox'][0] - x) < 0.6 and abs(i['bbox'][1] - y) < 0.6 for x, y in VISIBLE)]
assert len(places) == 13
for info in places:
    rgb, a = rgba(info['xref'], page)
    H, W = a.shape
    # The picture's mask is hard (every touched pixel is opaque); the edges are
    # smoothed in the color, toward white. Coverage comes from the color.
    lum = rgb.mean(axis=2)
    inked = a > 127
    core = inked & (lum <= np.percentile(lum[inked], 30))
    col = np.median(rgb[core], axis=0).round().astype(int)
    d = col - 255.0
    cover = np.clip(((rgb - 255.0) @ d) / (d @ d), 0, 1) * (a / 255.0)
    segs = trace_cov(cover, info['bbox'], 4)
    out[f'{DOC}-1'].append({'box': info['bbox'], 'ground': None,
                             'layers': [{'fill': '#%02x%02x%02x' % tuple(col), 'segs': segs}]})

# ---- page 2: the chart (opaque, white ground, a few flat colors)
page = doc[1]
info = [i for i in page.get_image_info(xrefs=True) if i['width'] == 1035 and abs(i['bbox'][1] - 104) < 1][0]
rgb, a = rgba(info['xref'], page)
H, W = a.shape
PALETTE = [  # in the order the chart draws them
    ('grid', (202, 217, 229)),
    ('frame', (212, 212, 212)),
    ('black', (0, 0, 0)),
    ('ink', (23, 56, 75)),
    ('blue', (36, 104, 153)),
    ('orange', (216, 128, 38)),
    ('red', (180, 59, 101)),
]
white = np.array([255.0, 255.0, 255.0])
best_err = np.full((H, W), np.inf)
best_k = np.full((H, W), -1)
best_t = np.zeros((H, W))
for k, (_, c) in enumerate(PALETTE):
    d = np.array(c, float) - white
    # pixel = white + t * d  ->  t by least squares, kept in [0, 1]
    t = np.clip(((rgb - white) @ d) / (d @ d), 0, 1)
    err = np.linalg.norm(rgb - (white + t[..., None] * d), axis=2)
    better = err < best_err
    best_err[better], best_k[better], best_t[better] = err[better], k, t[better]
layers = []
for k, (name, c) in enumerate(PALETTE):
    cov = np.where(best_k == k, best_t, 0.0)
    if (cov >= 0.5).sum() == 0:
        continue
    layers.append({'fill': '#%02x%02x%02x' % c, 'segs': trace_cov(cov, info['bbox'], 3, turdsize=1), 'name': name,
                   'pixels': int((cov >= 0.5).sum())})
out[f'{DOC}-2'].append({'box': info['bbox'], 'ground': '#ffffff', 'layers': layers})
print('chart layers', [(l['name'], l['pixels'], len(l['segs'])) for l in layers],
      'unexplained pixels', int(((best_err > 40) & (rgb.min(axis=2) < 240)).sum()))
json.dump(out, open(OUT, 'w'))
print('formulas', len(out[f'{DOC}-1']), 'segments', sum(len(l['segs']) for f in out[f'{DOC}-1'] for l in f['layers']))
