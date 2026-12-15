#!/usr/bin/env python3
"""tools/build-data-manifest.py

Writes data/manifest.json: the SHA-256 and byte size of every live data file the site serves.

    python3 tools/build-data-manifest.py            # rewrite data/manifest.json (run LAST, after sw-precache.py)
    python3 tools/build-data-manifest.py --check    # change nothing; exit 1 if the manifest is stale or wrong
    NB_ROOT=<dir> ... --out <file>                  # read another checkout, write the manifest somewhere else

What is listed: every file under data/ except the two manifests, plus js/lakes.js and js/biting/*.js, because the
Android app copies numbers from those two (station ids, biting sets), plus js/conditions.js and js/astro.js.
Whisperwood is never listed.

Works on either repo (preview or live). privacy.html and data/updates.json are live-owned: promote.py never copies
them from preview, so preview's manifest must not be trusted on live. Rebuild the manifest in the live tree after
promotion (after promote's build and its sw.js VERSION bump), then check it there:
    python3 tools/build-data-manifest.py && python3 tools/build-data-manifest.py --check

The version number starts with the America/New_York date (YYYYMMDD00, then +1 per rebuild that changes something).
A change to sw.js VERSION alone also rewrites the manifest (new version, new sw_version), so --check goes green again.

Two levels, so the file the app reads on every check stays small (about 13 KB instead of about 250 KB):
  data/manifest.json        every top-level data/*.json, data/i18n/<lang>.json, js/lakes.js, js/biting/*.js,
                            AND data/manifest-pages.json itself (its hash and size), so nothing is unvouched.
  data/manifest-pages.json  the bulky rest: data/i18n/pages/*.json (one per page per language) and data/odnr/**.

Idempotent: when no listed file changed, the manifest is left byte for byte as it was (same version, same
generated), so tools/check-build-idempotent.py stays green. When anything changed, version goes up by at least 1.
"""
import argparse, datetime, hashlib, json, os, pathlib, sys, time
from zoneinfo import ZoneInfo

ROOT = pathlib.Path(os.environ.get("NB_ROOT") or pathlib.Path(__file__).resolve().parent.parent)
MANIFEST = "data/manifest.json"
PAGES = "data/manifest-pages.json"
PAGES_PREFIXES = ("data/i18n/pages/", "data/odnr/")
EXTRA = ["js/lakes.js", "js/conditions.js", "js/astro.js"]
EXTRA_GLOBS = ["js/biting/*.js"]
SKIP_PARTS = {"whisperwood"}          # never list Whisperwood, even if a file lands under data/
FORMAT = 1


def live_paths(root):
    paths = set()
    for p in (root / "data").rglob("*"):
        if p.is_file():
            rel = p.relative_to(root).as_posix()
            if rel not in (MANIFEST, PAGES) and not (SKIP_PARTS & set(rel.lower().split("/"))) and not p.name.startswith("."):
                paths.add(rel)
    for rel in EXTRA:
        if (root / rel).is_file():
            paths.add(rel)
    for g in EXTRA_GLOBS:
        paths.update(p.relative_to(root).as_posix() for p in root.glob(g) if p.is_file())
    return sorted(paths)


def is_pages(rel):
    return rel.startswith(PAGES_PREFIXES)


def file_entries(root, which="all"):
    out = {}
    for rel in live_paths(root):
        if which == "main" and is_pages(rel):
            continue
        if which == "pages" and not is_pages(rel):
            continue
        b = (root / rel).read_bytes()
        out[rel] = {"bytes": len(b), "sha256": hashlib.sha256(b).hexdigest()}
    return out


def sw_version(root):
    import re
    m = re.search(r'var VERSION = "([^"]+)"', (root / "sw.js").read_text(encoding="utf-8"))
    return m.group(1) if m else None


def render(m):
    # one file per line keeps git diffs readable; keys sorted so the bytes are stable
    head = {k: v for k, v in m.items() if k != "files"}
    lines = ["{"]
    for k in sorted(head):
        lines.append(f'  {json.dumps(k)}: {json.dumps(head[k])},')
    lines.append('  "files": {')
    items = sorted(m["files"].items())
    for i, (path, e) in enumerate(items):
        comma = "," if i < len(items) - 1 else ""
        lines.append(f'    {json.dumps(path)}: {{"bytes": {e["bytes"]}, "sha256": "{e["sha256"]}"}}{comma}')
    lines.append("  }")
    lines.append("}")
    return ("\n".join(lines) + "\n").encode("utf-8")


def build(root, prev_bytes, files=None):
    files = files if files is not None else file_entries(root)
    prev = json.loads(prev_bytes) if prev_bytes else None
    sw = sw_version(root)
    if prev and prev.get("files") == files and prev.get("format") == FORMAT and prev.get("sw_version") == sw:
        return prev_bytes, prev, False                      # nothing changed: keep it exactly
    now = datetime.datetime.now(ZoneInfo("America/New_York"))
    floor = int(now.strftime("%Y%m%d00"))                  # e.g. 2026121500, Ohio date
    version = max((prev or {}).get("version", 0) + 1, floor)
    m = {"format": FORMAT, "version": version,
         "generated": now.astimezone(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
         "sw_version": sw, "count": len(files),
         "total_bytes": sum(e["bytes"] for e in files.values()), "files": files}
    return render(m), m, True


def check(root, mbytes, want=None):
    """The CI check: the manifest must list exactly the live files, with today's bytes and hashes."""
    problems = []
    try:
        m = json.loads(mbytes)
    except Exception as e:
        return [f"{MANIFEST} is not JSON: {e}"]
    if m.get("format") != FORMAT:
        problems.append(f"format is {m.get('format')}, expected {FORMAT}")
    want = want if want is not None else file_entries(root)
    have = m.get("files") or {}
    for p in sorted(set(want) - set(have)):
        problems.append(f"not listed: {p}")
    for p in sorted(set(have) - set(want)):
        problems.append(f"listed but missing: {p}")
    for p in sorted(set(want) & set(have)):
        if have[p] != want[p]:
            problems.append(f"stale entry: {p} (manifest {have[p]['sha256'][:12]}/{have[p]['bytes']} B, file {want[p]['sha256'][:12]}/{want[p]['bytes']} B)")
    if m.get("count") != len(have):
        problems.append(f"count {m.get('count')} but {len(have)} files listed")
    if mbytes != render(m):
        problems.append("manifest is not in canonical form (rebuild it with this tool)")
    if m.get("sw_version") != sw_version(root):
        problems.append(f"sw_version {m.get('sw_version')} but sw.js says {sw_version(root)}: run this tool after stamp-version.py")
    return problems


def entry(b):
    return {"bytes": len(b), "sha256": hashlib.sha256(b).hexdigest()}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--out-dir", help="write both manifests here instead of data/ (for a dry run)")
    a = ap.parse_args()
    d = pathlib.Path(a.out_dir) if a.out_dir else ROOT / "data"
    main_t, pages_t = d / "manifest.json", d / "manifest-pages.json"
    prev_main = main_t.read_bytes() if main_t.exists() else None
    prev_pages = pages_t.read_bytes() if pages_t.exists() else None
    pages_files = file_entries(ROOT, "pages")
    if a.check:
        probs = []
        if prev_pages is None or prev_main is None:
            probs.append("a manifest is missing")
        else:
            probs += ["pages: " + p for p in check(ROOT, prev_pages, pages_files)]
            main_want = file_entries(ROOT, "main"); main_want[PAGES] = entry(prev_pages)
            probs += ["main: " + p for p in check(ROOT, prev_main, main_want)]
        for p in probs:
            print("FAIL " + p)
        print(f"check-data-manifest: {len(probs)} problem(s)")
        return 1 if probs else 0
    pdata, pm, pchanged = build(ROOT, prev_pages, pages_files)
    if pchanged:
        pages_t.write_bytes(pdata)
    main_files = file_entries(ROOT, "main"); main_files[PAGES] = entry(pdata)
    mdata, mm, mchanged = build(ROOT, prev_main, main_files)
    if mchanged:
        main_t.write_bytes(mdata)
    for t, m, data, ch in ((pages_t, pm, pdata, pchanged), (main_t, mm, mdata, mchanged)):
        print(f"{t}: {m['count']} files, {m['total_bytes']} bytes listed, version {m['version']}"
              + ("" if ch else " (unchanged)") + f", manifest {len(data)} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
