#!/usr/bin/env python3
"""Keep a per-lake pool-card sizing rule for every water.

A lake home chart with no .pool-chart img[data-for="<id>"] rule falls back to the
default 286x96 (143x48 under 360 px), which stretches the map. This writes the
missing rules, and the layout-list entries, from the chart PNG size and whether
the water has a gauge. Existing rules are left alone.

    python3 tools/pool-chart-css.py          # add missing rules
    python3 tools/pool-chart-css.py --check  # exit 1 if any water has no sizing rule
"""
import argparse
import json
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
CSS = ROOT / ".github" / "build-inputs" / "src" / "css" / "styles.css"
if not CSS.is_file():
    CSS = ROOT / "css" / "styles.css"

# Largest drawn width that still fits the desktop pool panel beside or under the caption.
DESKTOP_MAX = 400
# Ungauged 2x width that still fits the phone card. Wider charts stay at 1x below 1000 px.
PHONE_2X_MAX = 300


def registry():
    out = subprocess.check_output(["node", str(ROOT / "tools" / "registry.cjs")], cwd=ROOT)
    return json.loads(out)


def png_size(path):
    b = path.read_bytes()
    return int.from_bytes(b[16:20], "big"), int.from_bytes(b[20:24], "big")


def half(n):
    return int(n / 2 + 0.5)


def has_rule(css, lake):
    return re.search(rf'\.pool-chart img\[data-for="{re.escape(lake)}"\]\s*\{{', css) is not None


def sizes(nw, nh, gauged):
    base = (nw, nh)
    small = (half(nw), half(nh))
    if gauged:
        card = (nw, nh)
        scale = 1
        for s in (4, 3, 2, 1):
            if nw * s <= DESKTOP_MAX:
                scale = s
                break
        desk = (nw * scale, nh * scale)
        narrow = None
        return base, small, card, narrow, desk, scale
    if nw * 2 <= PHONE_2X_MAX:
        card = (nw * 2, nh * 2)
        narrow = None
        scale = 4 if nw * 4 <= DESKTOP_MAX else (3 if nw * 3 <= DESKTOP_MAX else 2)
        desk = (nw * scale, nh * scale)
    else:
        card = (nw, nh)
        narrow = (nw, nh)
        scale = 2 if nw * 2 <= DESKTOP_MAX else 1
        desk = (nw * scale, nh * scale)
    return base, small, card, narrow, desk, scale


def rule(lake, w, h, indent="", extra=""):
    return f'{indent}.pool-chart img[data-for="{lake}"] {{ width: {w}px; height: {h}px;{extra} }}\n'


def insert_after_line(css, pattern, addition):
    m = None
    for m in re.finditer(pattern, css):
        pass
    if not m:
        raise SystemExit(f"anchor not found: {pattern}")
    end = m.end()
    if end < len(css) and css[end] == "\n":
        end += 1
    return css[:end] + addition + css[end:]


def add_to_lists(css, lake, gauged, desk_scale):
    """Add the lake to layout lists that already name findleylake (ungauged) or eastfork."""
    lines = css.splitlines(True)
    out = []
    for line in lines:
        out.append(line)
        if f'data-for="{lake}"' in line:
            continue
        if "img[data-for=" not in line or "{" in line:
            continue
        anchor = "findleylake" if not gauged else "eastfork"
        if f'img[data-for="{anchor}"]' not in line:
            continue
        # 4x grid list is only for charts drawn at 4x on desktop
        out.append(line.replace(f'img[data-for="{anchor}"]', f'img[data-for="{lake}"]'))
    css = "".join(out)
    if desk_scale != 4:
        # drop the new lake from the 4x grid selector if we just copied it there
        lines = css.splitlines(True)
        cleaned = []
        in4 = False
        for line in lines:
            if "4x, dotted grid" in line:
                in4 = True
            if "3x, dotted grid" in line:
                in4 = False
            if in4 and f'data-for="{lake}"' in line and "{" not in line:
                continue
            cleaned.append(line)
        css = "".join(cleaned)
    return css


def ensure(css, lakes, reg):
    added = []
    for lake in lakes:
        png = ROOT / "assets" / f"{lake}-pool-chart.png"
        if not png.exists() or has_rule(css, lake):
            continue
        nw, nh = png_size(png)
        gauged = bool((((reg.get("lakes") or {}).get(lake) or {}).get("pool") or {}).get("src"))
        base, small, card, narrow, desk, scale = sizes(nw, nh, gauged)
        css = insert_after_line(
            css,
            r'\.pool-chart img\[data-for="findleylake"\] \{ width: 46px; height: 96px; \}',
            rule(lake, *base),
        )
        css = insert_after_line(
            css,
            r'  \.pool-chart img\[data-for="findleylake"\] \{ width: 23px; height: 48px; \}',
            rule(lake, *small, indent="  "),
        )
        extra = " max-width: 100%;" if card[1] == nh * 2 else ""
        css = insert_after_line(
            css,
            r'\.pool-chart img\[data-for="findleylake"\] \{ width: 92px; height: 192px; max-width: 100%; \}',
            rule(lake, *card, extra=extra),
        )
        if narrow:
            block = (
                "@media (max-width: 359px) {\n"
                + rule(lake, *narrow, indent="  ")
                + "}\n"
            )
            marker = '@media (max-width: 359px) { .pool-chart img[data-for="fergusonmetzger"] { width: 125px; height: 96px; } }\n'
            if marker not in css:
                raise SystemExit("359 anchor missing")
            css = css.replace(marker, marker + block, 1)
        desk_rule = (
            f'  [data-lake] .bento-pool .pool-chart img[data-for="{lake}"] '
            f'{{ width: {desk[0]}px; height: {desk[1]}px; max-width: none; }}\n'
        )
        css = insert_after_line(
            css,
            r'  \[data-lake\] \.bento-pool \.pool-chart img\[data-for="findleylake"\] \{ width: 184px; height: 384px; max-width: none; \}',
            desk_rule,
        )
        css = add_to_lists(css, lake, gauged, scale)
        added.append(lake)
    return css, added


def missing(css, lakes):
    miss = []
    for lake in lakes:
        png = ROOT / "assets" / f"{lake}-pool-chart.png"
        if png.exists() and not has_rule(css, lake):
            miss.append(lake)
    return miss


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    reg = registry()
    lakes = reg["order"]
    css = CSS.read_text()
    if a.check:
        miss = missing(css, lakes)
        if miss:
            print("FAIL pool chart sizing rule missing: " + ", ".join(miss))
            sys.exit(1)
        print(f"OK: {len(lakes)} waters have a pool chart sizing rule")
        return
    css2, added = ensure(css, lakes, reg)
    if css2 != css:
        CSS.write_text(css2)
    print("added pool chart CSS for: " + (", ".join(added) if added else "none"))


if __name__ == "__main__":
    main()
