#!/usr/bin/env python3
"""A plain build must not move any lake home's dated sunset or any sitemap <lastmod>, in a temp copy only.

    python3 tools/check-build-idempotent.py

Runs the build order from tools/check-all.py (BUILDS) on a copy of this checkout, with the clock moved 3 days
forward (sitecustomize for Python, --require for Node, only in the child processes), and fails (exit 1) if:
  * any page's baked sunset date (data-sunset-for) changed
  * any sitemap.xml <lastmod> changed
  * this checkout changed while the test ran
Background: on Dec 7, 2026 a bare glance_bake run moved 61 lake homes' dated sunset from Dec 3 to Dec 7. The
glance_bake guard fixed that one script, but tools/build-lake-pages.py (run by check-all, new-lake and every
promote) still baked today's sunset into every lake home, and counted the content-hash ?v= stamps it strips
(stamp-assets.py puts them back later in the build) as content changes, so it dated every lake home's sitemap
<lastmod> today too.
Only tools/glance_bake.py with a named page or --all rebakes a sunset for today.
"""
import hashlib, os, pathlib, re, shutil, subprocess, sys, tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SKIP = {".git", "node_modules", "whisperwood", "__pycache__"}
BUILDS = ["build-lakes-boot.py", "build-lake-pages.py", "build-docks.py", "build-summaries.py", "build-meta.py",
          "clean-url-script.py", "stamp-version.py", "build-updates.py", "footer-social.py", "footer-contact.py",
          "wrap-dates.py", "stamp-water-count.py", "stamp-assets.py", "i18n-extract.py", "sw-precache.py"]
SUNSET_RE = re.compile(r'data-sunset-for="([^"]+)"')
LASTMOD_RE = re.compile(r"<loc>([^<]+)</loc>\s*<lastmod>([^<]*)</lastmod>")


def snapshot(root):
    out = {}
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP]
        for name in filenames:
            p = pathlib.Path(dirpath) / name
            out[str(p.relative_to(root))] = hashlib.sha256(p.read_bytes()).hexdigest()
    return out


def repo_state():
    status = subprocess.run(["git", "status", "--porcelain", "--untracked-files=all"], cwd=str(ROOT),
                            capture_output=True, text=True).stdout
    return snapshot(ROOT), status


def sunsets(root):
    out = {}
    for p in sorted(root.glob("*/index.html")) + [root / "tools" / "lake-home.html"]:
        if p.is_file():
            m = SUNSET_RE.search(p.read_text())
            if m:
                out[p.relative_to(root).as_posix()] = m.group(1)
    return out


def lastmods(root):
    return dict(LASTMOD_RE.findall((root / "sitemap.xml").read_text()))


SHIFT_DAYS = 3   # the build runs as if it were 3 days later

PY_SHIFT = """# written by tools/check-build-idempotent.py: move datetime.datetime.now() forward NB_TEST_DAY_SHIFT days
import os, datetime as _dt
_shift = int(os.environ.get("NB_TEST_DAY_SHIFT", "0"))
if _shift:
    _RealDT = _dt.datetime
    class _DT(_RealDT):
        @classmethod
        def now(cls, tz=None):
            return _RealDT.now(tz) + _dt.timedelta(days=_shift)
        @classmethod
        def utcnow(cls):
            return _RealDT.utcnow() + _dt.timedelta(days=_shift)
        @classmethod
        def today(cls):
            return _RealDT.today() + _dt.timedelta(days=_shift)
    _dt.datetime = _DT
"""

JS_SHIFT = """// written by tools/check-build-idempotent.py: move new Date() and Date.now() forward NB_TEST_DAY_SHIFT days
const days = parseInt(process.env.NB_TEST_DAY_SHIFT || "0", 10);
if (days) {
  const R = Date;
  const off = days * 864e5;
  global.Date = class extends R {
    constructor(...a) { if (a.length === 0) super(R.now() + off); else super(...a); }
    static now() { return R.now() + off; }
  };
}
"""


def shifted_env(tmp):
    """Environment for the build in the copy: clocks read SHIFT_DAYS later, so 'today' differs from any stamped day."""
    hooks = tmp / "clock"
    hooks.mkdir()
    (hooks / "sitecustomize.py").write_text(PY_SHIFT)
    (hooks / "shift-date.cjs").write_text(JS_SHIFT)
    env = dict(os.environ)
    env["NB_TEST_DAY_SHIFT"] = str(SHIFT_DAYS)
    env["PYTHONPATH"] = str(hooks) + (os.pathsep + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
    env["NODE_OPTIONS"] = (env.get("NODE_OPTIONS", "") + f" --require {hooks / 'shift-date.cjs'}").strip()
    return env


def main():
    real_before = repo_state()
    fails = []
    tmp = pathlib.Path(tempfile.mkdtemp(prefix="nb-build-idempotent-"))
    copy = tmp / "site"
    try:
        shutil.copytree(ROOT, copy, ignore=shutil.ignore_patterns(*SKIP), symlinks=True)
        env = shifted_env(tmp)
        sun_before, lm_before = sunsets(copy), lastmods(copy)
        for b in BUILDS:
            p = subprocess.run([sys.executable, str(copy / "tools" / b)], cwd=str(copy), env=env,
                               capture_output=True, text=True, timeout=600)
            if p.returncode:
                fails.append(f"{b} failed")
                print(f"FAIL build {b} exit {p.returncode}: " + (p.stdout + p.stderr).strip()[-400:])
                break
        sun_after, lm_after = sunsets(copy), lastmods(copy)
        moved = sorted(k for k in sun_before if sun_after.get(k) != sun_before[k])
        if moved:
            fails.append(f"{len(moved)} sunset date(s) moved")
            print(f"FAIL the build moved the dated sunset on {len(moved)} page(s), e.g. {moved[0]}: "
                  f"{sun_before[moved[0]]} -> {sun_after.get(moved[0])}. build-lake-pages.py must keep each page's "
                  "stamped data-sunset-for; only glance_bake.py with a named page or --all rebakes for today.")
        else:
            print(f"pass sunset dates kept on {len(sun_before)} page(s)")
        redated = sorted(k for k in lm_before if lm_after.get(k) != lm_before[k])
        if redated:
            fails.append(f"{len(redated)} sitemap lastmod(s) changed")
            print(f"FAIL the build changed sitemap <lastmod> for {len(redated)} page(s) although no content changed, "
                  f"e.g. {redated[0]}: {lm_before[redated[0]]} -> {lm_after.get(redated[0])}. build-lake-pages.py's "
                  "lastmod compare must ignore version and content-hash ?v= stamps.")
        else:
            print(f"pass sitemap lastmod kept on {len(lm_before)} page(s)")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    if repo_state() != real_before:
        fails.append("this checkout changed")
        print("FAIL this checkout changed during the test")
    print("check-build-idempotent: " + ("FAIL " + "; ".join(fails) if fails else "a plain build keeps sunset dates and sitemap lastmod"))
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
