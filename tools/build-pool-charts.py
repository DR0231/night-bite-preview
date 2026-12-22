#!/usr/bin/env python3
"""Refined pool card charts for the no-gauge waters Salt Fork, Acton and Clear Fork: assets/<id>-pool-chart.png.

The old pool card charts (assets/<id>-chart.png, 48 px tall) are still the source of the root picker tiles
(tools/build-tile-charts.py), so they stay unchanged. Those 48 px sprites were drawn at 4x on the pool card, which
made them blocky, and their north mark sat on the shoreline on Acton and Clear Fork.

The refined charts are drawn at twice that native size from the lake's own full-screen map shoreline
(assets/map/<id>-map-tall.png, traced from OpenStreetMap), so the pool card shows them at 2x with fine pixel steps.
Same palette: transparent ground with the chart grid, navy water, 1 px cream shoreline, slate texture dots where the
full map has them, and the amber dam or main ramp marker where the old chart put it. The pixel-art north mark goes
in the corner with the most open space, never on the shoreline.

    python3 tools/build-pool-charts.py           # write the three charts
    python3 tools/build-pool-charts.py --check   # exit 1 if a chart would change
"""
import argparse
import io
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

def build(l, marker=None, corner=None):
    c = CFG[l]; W, H = c['W'], c['H']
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

def png_bytes(im):
    b = io.BytesIO()
    im.save(b, "PNG", optimize=True)
    return b.getvalue()


def main():
    ap = argparse.ArgumentParser(description="Refined pool card charts for Salt Fork, Acton and Clear Fork")
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    root = pathlib.Path(__file__).resolve().parent.parent
    bad = 0
    for l in CFG:
        out, scores, pick, mk, geo = build(l)
        data = png_bytes(out)
        dst = root / "assets" / f"{l}-pool-chart.png"
        same = dst.exists() and dst.read_bytes() == data
        print(f"{l}: {out.width}x{out.height}, north mark {pick}, corner clearance {scores}" + ("" if same else ", differs"))
        if not same:
            if a.check:
                bad = 1
            else:
                dst.write_bytes(data)
    sys.exit(bad)


if __name__ == "__main__":
    main()
