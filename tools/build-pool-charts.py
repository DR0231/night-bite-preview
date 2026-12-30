#!/usr/bin/env python3
"""Refined pool card charts for every water in tools/registry.cjs: assets/<id>-pool-chart.png.

The old pool card charts (assets/<id>-chart.png, 48 px tall) are still the source of the root picker tiles
(tools/build-tile-charts.py), so they stay unchanged. Those 48 px sprites looked blocky when drawn large, and on
many waters their north mark sat on or next to the shoreline.

The refined charts are drawn at twice that native size (96 px tall) from the lake's own full-screen map shoreline
(assets/map/<id>-map-tall.png, traced from OpenStreetMap), north up. Same palette: transparent ground with the
chart grid, navy water, 1 px cream shoreline, slate texture dots where the full map has them, and the amber dam or
main ramp marker where the old chart put it (turned north up when the old chart was drawn turned). The pixel-art
north mark goes in the corner with the most open space, never on the shoreline. Narrow waters get a wider canvas,
and any water whose best corner is still tight gets a wider canvas again, so the mark keeps at least 3 px of clear
space.

Salt Fork, Acton and Clear Fork keep the sizes they were given first (CFG).

    python3 tools/build-pool-charts.py                  # write every refined chart
    python3 tools/build-pool-charts.py --lakes dow,kiser
    python3 tools/build-pool-charts.py --check          # exit 1 if a chart is missing or differs from the build,
                                                        # the north mark gap is under 3 px, or a lake page does not
                                                        # use its refined chart at its native size
"""
import argparse
import io
import re
import subprocess
import sys

import pathlib
from PIL import Image
NAVY=(10,22,40,255);GRID=(26,46,74,255);CREAM=(232,213,163,255);TEX=(138,154,170,255);AMB=(240,168,48,255)
def load(l, root=None):
    root = root or str(pathlib.Path(__file__).resolve().parent.parent)
    im=Image.open(f'{root}/assets/map/{l}-map-tall.png').convert('RGBA'); px=im.load(); W,H=im.size
    for y in range(0,17):
        for x in range(0,17): px[x,y]=(0,0,0,0)
    lake={(x,y) for y in range(H) for x in range(W) if px[x,y] not in ((0,0,0,0),GRID)}
    seen=set(); comps=[]
    for p in lake:
        if p in seen: continue
        st=[p]; seen.add(p); comp=[]
        while st:
            x,y=st.pop(); comp.append((x,y))
            for dx in (-1,0,1):
                for dy in (-1,0,1):
                    q=(x+dx,y+dy)
                    if q in lake and q not in seen: seen.add(q); st.append(q)
        comps.append(comp)
    comps.sort(key=len,reverse=True)
    main=set(comps[0])
    # outside flood fill from border over non-main pixels (4-connected)
    outside=set(); st=[]
    for x in range(W):
        for y in (0,H-1): st.append((x,y))
    for y in range(H):
        for x in (0,W-1): st.append((x,y))
    st=[p for p in st if p not in main]; outside.update(st)
    while st:
        x,y=st.pop()
        for q in ((x+1,y),(x-1,y),(x,y+1),(x,y-1)):
            if 0<=q[0]<W and 0<=q[1]<H and q not in outside and q not in main:
                outside.add(q); st.append(q)
    filled={(x,y) for y in range(H) for x in range(W)}-outside
    xs=[p[0] for p in filled]; ys=[p[1] for p in filled]
    return im, filled, (min(xs),min(ys),max(xs),max(ys))

from PIL import Image

# pixel-art north mark, 1 native px strokes: up arrow + N, 11 wide x 9 tall
GLYPH = [
"..#....#...#",
".###...##..#",
"#####..#.#.#",
"..#....#..##",
"..#....#...#",
"............",
]
GW, GH = 12, 6

CFG = {
  # canvas w,h ; marker centre as fraction of old chart lake bbox
  'saltfork':  dict(W=96,  H=96,  marker=(0.025, 0.575)),
  'acton':     dict(W=84,  H=96,  marker=(0.034, 0.125)),
  'clearfork': dict(W=120, H=96,  marker=(0.962, 0.943)),
}

def build(l, marker=None, corner=None, size=None):
    c = CFG.get(l, {}); W, H = size or (c['W'], c['H'])
    src, filled, (x0, y0, x1, y1) = load(l)
    sp = src.load()
    tex = [(x, y) for y in range(src.height) for x in range(src.width) if sp[x, y] == TEX and (x, y) in filled]
    lw, lh = x1 - x0 + 1, y1 - y0 + 1
    s = min((W - 8) / lw, (H - 8) / lh)
    tw, th = lw * s, lh * s
    ox, oy = (W - tw) / 2, (H - th) / 2
    SS = 8
    m = Image.new('L', (lw, lh), 0)
    for x, y in filled:
        if x0 <= x <= x1 and y0 <= y <= y1: m.putpixel((x - x0, y - y0), 255)
    big = m.resize((int(round(tw * SS)), int(round(th * SS))), Image.LANCZOS)
    inside = set()
    for Y in range(H):
        for X in range(W):
            # coverage of output pixel by lake
            bx0 = int(round((X - ox) * SS)); by0 = int(round((Y - oy) * SS))
            cnt = tot = 0
            for j in range(SS):
                for i in range(SS):
                    bx, by = bx0 + i, by0 + j
                    tot += 1
                    if 0 <= bx < big.width and 0 <= by < big.height and big.getpixel((bx, by)) >= 128:
                        cnt += 1
            if cnt / tot >= 0.45: inside.add((X, Y))
    out = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    px = out.load()
    # background grid, same rhythm as the old chart scaled 2x: dotted lines every 24 px, dots between
    for Y in range(H):
        for X in range(W):
            if X % 2 == 0 and Y % 24 == 2: px[X, Y] = GRID
            elif X % 24 == 2 and Y % 12 == 0: px[X, Y] = GRID
    shore = set()
    for (X, Y) in inside:
        edge = any((X + dx, Y + dy) not in inside for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))
        if edge: shore.add((X, Y))
    for (X, Y) in inside:
        px[X, Y] = CREAM if (X, Y) in shore else NAVY
    if tex:
        placed = set()
        for (x, y) in tex:
            X = int(ox + (x - x0 + 0.5) * s); Y = int(oy + (y - y0 + 0.5) * s)
            if (X, Y) in inside and all((X + dx, Y + dy) in inside and (X + dx, Y + dy) not in shore for dx in range(-1, 2) for dy in range(-1, 2)):                placed.add((X, Y))
        for (X, Y) in placed:
            px[X, Y] = TEX
    # marker: 3x3 amber
    fx, fy = marker or c['marker']
    mx, my = int(round(ox + fx * tw)), int(round(oy + fy * th))
    # snap to nearest interior
    best = min(inside, key=lambda p: (p[0] - mx) ** 2 + (p[1] - my) ** 2)
    mx, my = best
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if 0 <= mx + dx < W and 0 <= my + dy < H: px[mx + dx, my + dy] = AMB
    # north mark: choose corner with most clearance from lake
    cands = {'TL': (3, 3), 'TR': (W - 3 - GW, 3), 'BL': (3, H - 3 - GH), 'BR': (W - 3 - GW, H - 3 - GH)}
    def clear(gx, gy):
        # min distance from glyph box (expanded) to any lake pixel
        d = 99
        for (X, Y) in inside:
            dx = max(gx - X, 0, X - (gx + GW - 1)); dy = max(gy - Y, 0, Y - (gy + GH - 1))
            d = min(d, max(dx, dy))
        return d
    scores = {k: clear(*v) for k, v in cands.items()}
    pick = corner or max(scores, key=lambda k: (scores[k], k == 'TL'))
    gx, gy = cands[pick]
    for j, row in enumerate(GLYPH):
        for i, ch in enumerate(row):
            if ch == '#':
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        X, Y = gx + i + dx, gy + j + dy
                        if 0 <= X < W and 0 <= Y < H and px[X, Y] != CREAM: px[X, Y] = NAVY
    for j, row in enumerate(GLYPH):
        for i, ch in enumerate(row):
            if ch == '#': px[gx + i, gy + j] = CREAM
    return out, scores, pick, (mx, my), (ox, oy, tw, th)



# Waters whose old pool card chart (assets/<id>-chart.png) is drawn turned, so a long lake fits the card: the old
# chart equals the north-up map turned k quarter turns counter-clockwise. Read from each old chart's north arrow
# (a left arrow means north is left, k=1) and confirmed by matching shapes. The other turned charts still carry an
# up arrow, so for them the shape match decides (k=3). Portage Lakes matched poorly on shape; its up arrow and its
# outline put it at k=0. Only used to carry the amber marker over to the north-up refined chart.
TURNED = {
    'hoover': 1, 'alum': 1, 'oshaughnessy': 1, 'griggs': 1, 'delaware': 1, 'madison': 1, 'burroak': 1,
    'mosquito': 1, 'pymatuning': 1, 'milton': 1,
    'buckeye': 3, 'logan': 3, 'dow': 3, 'westbranch': 3, 'grandlakestmarys': 3, 'rockyfork': 3, 'cowan': 3,
    'clendening': 3, 'atwood': 3, 'pleasanthill': 3, 'highlandtown': 3, 'kiser': 3, 'stonelick': 3, 'lakewhite': 3,
}

H = 96          # native height of every refined chart (twice the old 48 px)
MIN_W = 44      # narrow waters get side room so the north mark has an open corner
MIN_CLEAR = 4   # builder target for the corner clearance score (the check requires at least 3 px)


def registry_ids(root):
    import json
    import subprocess
    out = subprocess.check_output(["node", str(root / "tools" / "registry.cjs")], cwd=root)
    return json.loads(out)["order"]


def _components(mask):
    seen = set()
    comps = []
    for p in mask:
        if p in seen:
            continue
        st = [p]
        seen.add(p)
        comp = []
        while st:
            x, y = st.pop()
            comp.append((x, y))
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    q = (x + dx, y + dy)
                    if q in mask and q not in seen:
                        seen.add(q)
                        st.append(q)
        comps.append(comp)
    comps.sort(key=len, reverse=True)
    return comps


def old_marker(l, root):
    """Amber marker centre(s) on the old chart, as fractions of the old lake body box, turned north-up."""
    im = Image.open(root / "assets" / f"{l}-chart.png").convert("RGBA")
    px = im.load()
    W, Hh = im.size
    lake = {(x, y) for y in range(Hh) for x in range(W) if px[x, y] in (NAVY, CREAM, TEX, AMB)}
    body = set(_components(lake)[0])
    # fill holes (4-connected outside flood)
    outside = set()
    st = [(x, y) for x in range(W) for y in (0, Hh - 1)] + [(x, y) for y in range(Hh) for x in (0, W - 1)]
    st = [p for p in st if p not in body]
    outside.update(st)
    while st:
        x, y = st.pop()
        for q in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= q[0] < W and 0 <= q[1] < Hh and q not in outside and q not in body:
                outside.add(q)
                st.append(q)
    filled = {(x, y) for y in range(Hh) for x in range(W)} - outside
    xs = [p[0] for p in filled]
    ys = [p[1] for p in filled]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    amb = {(x, y) for y in range(Hh) for x in range(W) if px[x, y] == AMB}
    marks = []
    for comp in _components(amb):
        fx = (sum(p[0] for p in comp) / len(comp) - x0) / max(1, x1 - x0)
        fy = (sum(p[1] for p in comp) / len(comp) - y0) / max(1, y1 - y0)
        for _ in range(TURNED.get(l, 0)):
            fx, fy = 1 - fy, fx
        marks.append((fx, fy))
    # one marker: merge pieces that belong to one mark (Piedmont's old mark is split)
    fx = sum(m[0] for m in marks) / len(marks)
    fy = sum(m[1] for m in marks) / len(marks)
    return fx, fy


def canvas_for(l, root):
    src, filled, (x0, y0, x1, y1) = load(l, str(root))
    lw, lh = x1 - x0 + 1, y1 - y0 + 1
    return max(MIN_W, int(round(lw * (H - 8) / lh)) + 8), H


def north_gap(im):
    """Smallest gap in px between the north mark (its cream arrow and N, plus the 1 px navy outline) and the
    nearest shoreline or amber marker pixel, as a Chebyshev distance minus 1: 0 means touching.
    Also returns the mark's cream pixel count. Other cream pixels (shoreline, arms, islands) all count as shore."""
    px = im.load()
    W, Hh = im.size
    want = {(i, j) for j, row in enumerate(GLYPH) for i, ch in enumerate(row) if ch == '#'}
    glyph = set()
    for gy in range(Hh - GH + 1):
        for gx in range(W - GW + 1):
            if all(px[gx + i, gy + j] == CREAM for i, j in want) and not any(
                    px[gx + i, gy + j] == CREAM for j in range(GH) for i in range(GW) if (i, j) not in want):
                glyph = {(gx + i, gy + j) for i, j in want}
                break
        if glyph:
            break
    if not glyph:
        return -1, 0
    mark = set(glyph)
    for (x, y) in glyph:
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                mark.add((x + dx, y + dy))
    others = [(x, y) for y in range(Hh) for x in range(W)
              if (px[x, y] == CREAM and (x, y) not in glyph) or px[x, y] == AMB]
    best = 99
    for (gx, gy) in mark:
        for (sx, sy) in others:
            best = min(best, max(abs(gx - sx), abs(gy - sy)))
    return best - 1, len(glyph)


def make(l, root):
    """The refined chart for one water, plus info."""
    if l in CFG:
        out, scores, pick, mk, geo = build(l)
        return out, scores, pick
    marker = old_marker(l, root)
    W, Hh = canvas_for(l, root)
    for _ in range(16):
        out, scores, pick, mk, geo = build(l, marker=marker, size=(W, Hh))
        if max(scores.values()) >= MIN_CLEAR and north_gap(out)[0] >= 3:
            break
        W += 6
    return out, scores, pick


def png_bytes(im):
    b = io.BytesIO()
    im.save(b, "PNG", optimize=True)
    return b.getvalue()


def main():
    ap = argparse.ArgumentParser(description="Refined pool card charts for every water in tools/registry.cjs")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--lakes", help="comma list, only these waters (default: every water in the registry)")
    a = ap.parse_args()
    root = pathlib.Path(__file__).resolve().parent.parent
    ids = registry_ids(root)
    if a.lakes:
        want = [s.strip() for s in a.lakes.split(",") if s.strip()]
        ids = [l for l in ids if l in want]
    bad = 0
    worst = (99, "")
    for l in ids:
        out, scores, pick = make(l, root)
        data = png_bytes(out)
        dst = root / "assets" / f"{l}-pool-chart.png"
        same = dst.exists() and dst.read_bytes() == data
        gap, nglyph = north_gap(out)
        problems = []
        if not same:
            problems.append("missing" if not dst.exists() else "differs from the build")
        if gap < 3:
            problems.append(f"north mark gap {gap} px (needs 3)")
        if nglyph < 20:
            problems.append("north mark missing")
        page = root / l / "index.html"
        if page.exists():
            h = page.read_text(encoding="utf-8")
            if f'assets/{l}-pool-chart.png' not in h or not re.search(
                    rf'<img src="assets/{l}-pool-chart\.png[^"]*"[^>]*width="{out.width}" height="{out.height}"', h):
                problems.append("page does not use the refined chart at its native size")
        if gap < worst[0]:
            worst = (gap, l)
        print(f"{l}: {out.width}x{out.height}, north mark {pick}, gap {gap} px" + (", " + "; ".join(problems) if problems else ""))
        if problems:
            if a.check:
                bad = 1
            elif not same:
                dst.write_bytes(data)
    if bad:
        print(f"FAILED: pool card charts")
    else:
        print(f"OK: {len(ids)} refined pool card charts, smallest north mark gap {worst[0]} px ({worst[1]})")
    if a.check:
        rendered = subprocess.run(["node", str(root / "tools" / "check-pool-chart-render.cjs")], cwd=root)
        if rendered.returncode:
            bad = 1
    sys.exit(bad)


if __name__ == "__main__":
    main()
