#!/usr/bin/env python3
"""Minify CSS and JS from readable sources into the files the site serves.

Readable sources live in .github/build-inputs/src/ (css/styles.css and js/**/*.js).
The served files stay at css/styles.css and js/**/*.js, so page URLs do not change.
esbuild (already on the box) does the minify. Output is written only when it changes,
so a second run is a no-op.

    python3 tools/minify-assets.py
    python3 tools/minify-assets.py --check

Edit the sources, not the served files. A later build overwrites the served copies.
Whisperwood is not included.
"""
import argparse
import pathlib
import shutil
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / ".github" / "build-inputs" / "src"
ESBUILD = shutil.which("esbuild") or "/exec-daemon/node_modules/esbuild-wasm/bin/esbuild"
CHUNK = 25


def pairs():
    out = []
    css = SRC / "css" / "styles.css"
    if css.is_file():
        out.append((css, ROOT / "css" / "styles.css"))
    js_root = SRC / "js"
    if js_root.is_dir():
        for src in sorted(js_root.rglob("*.js")):
            rel = src.relative_to(SRC)
            if "whisperwood" in rel.parts:
                continue
            if rel.parts[:2] == ("js", "biting"):
                continue  # generated compact data; biting-split --check compares the served file
            out.append((src, ROOT / rel))
    return out


def run_esbuild(files, outdir):
    cmd = [ESBUILD, *[str(f) for f in files], "--minify", "--charset=utf8", "--outdir=" + str(outdir), "--log-level=error"]
    r = subprocess.run(cmd, capture_output=True)
    if r.returncode:
        sys.stderr.write(r.stderr.decode() or "esbuild failed\n")
        sys.exit("minify-assets: esbuild failed")


def built():
    items = pairs()
    result = {}
    with tempfile.TemporaryDirectory() as tmp:
        tmp = pathlib.Path(tmp)
        for i in range(0, len(items), CHUNK):
            chunk = items[i:i + CHUNK]
            outdir = tmp / str(i)
            outdir.mkdir()
            # Same basename can exist in js/ and js/biting/. Minify one folder at a time.
            by_parent = {}
            for src, dst in chunk:
                by_parent.setdefault(src.parent, []).append((src, dst))
            for parent, group in by_parent.items():
                try:
                    dest_dir = outdir / parent.relative_to(SRC)
                except ValueError:
                    dest_dir = outdir / parent.relative_to(ROOT)
                dest_dir.mkdir(parents=True, exist_ok=True)
                run_esbuild([src for src, _ in group], dest_dir)
                for src, dst in group:
                    result[dst] = (dest_dir / src.name).read_bytes()
    return items, result


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()
    if not pathlib.Path(ESBUILD).exists():
        sys.exit("minify-assets: esbuild not found")
    items, result = built()
    changed = []
    stale = []
    for src, dst in items:
        data = result[dst]
        old = dst.read_bytes() if dst.exists() else None
        if old != data:
            if args.check:
                stale.append(dst.relative_to(ROOT).as_posix())
            else:
                dst.parent.mkdir(parents=True, exist_ok=True)
                dst.write_bytes(data)
                changed.append(dst.relative_to(ROOT).as_posix())
    if args.check:
        if stale:
            print("FAIL minify-assets: served file differs from minified source: " + ", ".join(stale[:12]))
            return 1
        print(f"minify-assets: {len(items)} served CSS/JS files match their minified sources")
        return 0
    print(f"minify-assets: updated {len(changed)} of {len(items)} files")
    return 0


if __name__ == "__main__":
    sys.exit(main())
