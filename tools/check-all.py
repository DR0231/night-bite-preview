#!/usr/bin/env python3
"""Run the builds and every site check in one go, write one log, and report only NEW failures.

    python3 tools/check-all.py                      # preview: build this checkout, then check the deployed preview
    python3 tools/check-all.py --target local       # build, serve this checkout locally (tools/serve.py), check that
    python3 tools/check-all.py --target live        # read-only: no build, checks https://nightbiteoh.com and the live checkout
    python3 tools/check-all.py --no-build --only check-meta,sweep --log /tmp/x.log
    python3 tools/check-all.py --target local --lakes seneca,dow --shots    # limit the lake checks, screenshot changed pages
    python3 tools/check-all.py --target local --all-lakes                  # every lake, in groups of 5, resumable
    python3 tools/check-all.py --target local --all-lakes --group 2        # just one group (one short step per wait)

Lake scope (check-waters, check-glance, check-glance-fallback, check-bait). A run never covers every lake by accident:
    --lakes a,b     exactly those lakes
    (neither)       the lakes whose files differ from origin/main (git diff, plus uncommitted and untracked files)
                    plus hoover as the reference; the choice is printed. Shared files (css, js, data) are listed too,
                    since they can touch every lake: add --lakes or use --all-lakes when that matters.
    --all-lakes     an explicit full run. Lakes are split into groups of --group-size (default 5). Each group runs as
                    its own check-all (no rebuild) and writes <state-dir>/group-N.json, plus a "site" group for the
                    static checks and the sweep. Rerunning the same command skips groups already done, so an
                    interrupted run resumes; --fresh starts over. Default state dir /workspace/nb-checks/all-lakes-<target>/.

Builds (in this checkout, skipped with --no-build and always skipped for live), in order:
    build-lakes-boot, build-lake-pages, build-docks, build-meta, clean-url-script, stamp-version, build-updates, footer-social, footer-contact, wrap-dates (S13),
    stamp-water-count (the home "What this site is" count from the registry), stamp-assets (content-hash ?v= on font and image URLs)
Checks: check-meta (0 errors), check-clean-urls (internal links, sitemap, canonical, og:url and hreflang use the clean URL when a twin exists; the clean-url boot script is in place; static), check-radius, check-docks (report only: a CHANGED dock page is a note, never a failure),
check-night-rules (the chip and a mocked NWS storm banner above the fold at 390, red light and high contrast; browser),
check-hours (night-rules data has official sources and every chip matches it; static),
check-ramp-names (one Hoover ramp spelling site-wide, lists match the map pins, every ramp pin has Directions; static),
check-copy (no spaced dashes, county names, short "Buckeye" or Dockside in any public page's copy, title or description; static),
check-lake-isolation (each lake home in scope ships only its own blocks, chart and map data, and every gauged lake has
its own pool snapshot for water.html; static, fast), check-glance-bake (each lake home's glance strip matches its pool
card; static), check-precache-refs (every script, style and first-paint image a lake home loads is in sw.js PRECACHE;
static), check-live-readings (fake gauge answers on Hoover: a reading over 6 h old, a temp alone, a saved reading or a
slow older answer is never shown or shared as live; the bite rating drops a temp over 3 h old; the share image prints the
reading's time; nothing fetched in a hidden tab; expired alerts go; about 1 minute; browser), check-corps-live (fake Corps
CWMS answers on Alum Creek and East Fork: a 7 h-old level is never tagged live, a hung CWMS fetch times out and drops
the live tag past 6 hours, a hung outflow does not hold back a USGS level; about 30 s; browser), check-sw-deploys (this
checkout's service worker across fake deploys on its own local server: a slow styles.css or page, a saved page
offline after a deploy, the kill switch; never one deploy's page with another's styles; about 2 minutes; browser),
check-glance, check-glance-fallback (USGS and NWS blocked, and JavaScript off, at 320 and 430 px: no placeholder,
a visible timestamp), check-bait, check-waters (the lake scope above), check-picker-flow (the water picker and switching
lakes from the header pill, about 1 minute), check-a11y-settings (Display panel: each setting applies, persists
after a reload and is set before first paint, at 390 and 1280 on /, hoover/ and species/, about 30 s),
check-trip-queue (Share a trip: queue down falls back to email/GitHub; a check trip sent for real lands pending, then is rejected and gone; needs /home/box/.nightbite/trip-queue-admin-token)
check-tap-targets (interactive elements at 390px are at least 44px tall, except inline links in running sentences, which are noted; about 15 s), check-min-font (visible text at 390px is at least 14px, 13px for header and footer nav; data sublabels and the USGS line are required; a short allowlist of legal fine print and compact chrome is noted; about 15 s), check-log-store (Log storage guard: loading writes nothing, unreadable saved text is never overwritten and can be saved to a file, full or blocked storage is reported; about 60 s), check-log-backup (Log backup status: file created vs checked, Test my backup saves nothing, trips not in a checked backup, unreadable status key kept, persist() not on load; about 60 s), check-log-tabs (Log with several tabs: redraw on another tab's change, close stale questions, no write from a stale copy, store-moved marker refuses writes; about 60 s), check-log-trash (Log trash and undo: removed trips go to the trash first, Clear asks and covers every water, restore writes the list first, empty asks, backups carry the trash, local date, unique ids; about 60 s), check-log-import (opening a backup never loses a real trip: same id and same content are skipped, look-alikes and copies kept, ids and extra fields kept, no-id trips get stable ids, unknown waters kept, BOM, newer versions refused, dry run, Undo this import, time-stamped file names; about 70 s), check-log-io (Log empty states, no dev notes, backup export, clear, import round trip with an old-format trip, merge
without duplicates, bad files refused; about 10 s), check-i18n (string files: missing keys per language, placeholders,
protected words, draft flag; static), check-manifest (install name and water count in site.webmanifest; static), check-biting-split (js/biting/<id>.js match
the combined biting data value for value; static), check-sw-precache (sw.js REVISIONS match the
precached files, none missing; static), check-pool-charts (every water in the registry has its refined pool card chart, assets/<id>-pool-chart.png, matching tools/build-pool-charts.py, the north mark keeps at least 3 px clear of the shoreline, and the lake page uses it at its native size; static), check-promote (promote.py skip list, What's new shape, stale HEAD, named git add; static), check-asset-revs (every static font and image URL carries its content hash; static), check-i18n-browser (language picker: Spanish applies, persists, falls back to English
for a missing key; facts stay English; about 20 s), sweep (every sitemap page).
Every browser check loads tools/no-analytics.cjs. Against live nothing is written: static checks read the live
checkout (--live-dir, default /workspace/the-night-bite) through NB_ROOT, and no build runs.

Known failures live in tools/known-failures.json. A FAIL or ERROR line that matches one is listed as known; anything
else is NEW. Exit code 1 only when there is a new failure (or a check crashed), 0 otherwise.

Stop early: the static checks run first. check-night-rules drives a browser, so it runs with the browser suite.
If any static check has a NEW failure (not one matched by
known-failures.json, or a crash), the browser suite is not started: the log says which checks were skipped, the last line
starts with FAILED and the exit code is 1. A KNOWN static failure never stops the browser suite. A stopped run is a failed
run, not a pass: the full suite (static and browser, no skips) must still pass before any preview push or push request.
Log: one file at --log (default /workspace/nb-checks/<target>-<time>/check-all.log) with every check's full output;
each check's own files (glance shots, sweep.log, ...) sit next to it.
"""
import argparse, datetime, json, os, pathlib, re, socket, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
sys.stdout.reconfigure(line_buffering=True)

TOOLS = pathlib.Path(__file__).resolve().parent
ROOT = TOOLS.parent
BASES = {"preview": "https://dr0231.github.io/night-bite-preview/", "live": "https://nightbiteoh.com/"}
BUILDS = ["build-lakes-boot.py", "build-lake-pages.py", "build-docks.py", "build-summaries.py", "build-meta.py", "clean-url-script.py", "stamp-version.py", "build-updates.py", "footer-social.py", "footer-contact.py", "wrap-dates.py", "stamp-water-count.py", "stamp-assets.py", "i18n-extract.py", "sw-precache.py"]
CHECKS = ["check-meta", "check-clean-urls", "check-radius", "check-hours", "check-ramp-names", "check-copy", "check-docks", "check-lake-isolation", "check-glance-bake", "check-glance-bake-args", "check-build-idempotent", "check-precache-refs", "check-glance", "check-glance-fallback", "check-live-readings", "check-corps-live", "check-lakes-js-fallback", "check-sw-deploys", "check-bait", "check-waters", "check-picker-flow", "check-a11y-settings", "check-tap-targets", "check-min-font", "check-log-io", "check-log-store", "check-log-import", "check-log-trash", "check-log-tabs", "check-log-backup", "check-log-oldformats", "check-log-photos", "check-log-find", "check-trip-queue", "check-night-rules", "check-i18n", "check-manifest", "check-biting-split", "check-sw-precache", "check-promote", "check-asset-revs", "check-pool-charts", "check-feed", "check-i18n-browser", "sweep"]
BROWSER = {"check-night-rules", "check-glance", "check-glance-fallback", "check-live-readings", "check-corps-live", "check-lakes-js-fallback", "check-sw-deploys", "check-bait", "check-waters", "check-picker-flow", "check-a11y-settings", "check-tap-targets", "check-min-font", "check-log-io", "check-log-store", "check-log-import", "check-log-trash", "check-log-tabs", "check-log-backup", "check-log-oldformats", "check-log-photos", "check-log-find", "check-trip-queue", "check-i18n-browser", "sweep"}

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("--target", choices=["preview", "live", "local"], default="preview")
ap.add_argument("--base", help="override the site URL for the browser checks")
ap.add_argument("--no-build", action="store_true", help="skip the builds")
ap.add_argument("--log", help="log file (default /workspace/nb-checks/<target>-<time>/check-all.log)")
ap.add_argument("--only", help="comma list of checks to run (" + ",".join(CHECKS) + ")")
ap.add_argument("--skip", help="comma list of checks to skip")
ap.add_argument("--lakes", help="comma list of lake ids for the lake checks (default: changed vs origin/main, plus hoover)")
ap.add_argument("--all-lakes", action="store_true", help="explicit full run over every lake, in resumable groups")
ap.add_argument("--group", help="with --all-lakes: run only this group (a number, or 'site')")
ap.add_argument("--group-size", type=int, default=5, help="with --all-lakes: lakes per group (default 5)")
ap.add_argument("--state-dir", help="with --all-lakes: where group results go (default /workspace/nb-checks/all-lakes-<target>/)")
ap.add_argument("--fresh", action="store_true", help="with --all-lakes: forget earlier group results and start over")
ap.add_argument("--base-ref", default="origin/main", help="git ref the default lake scope is diffed against")
ap.add_argument("--shots", nargs="?", const="changed", help="sweep screenshots: paths a,b or 'changed' (default when bare)")
ap.add_argument("--jobs", type=int, default=2, help="browser checks run at once (default 2)")
ap.add_argument("--live-dir", default="/workspace/the-night-bite", help="live checkout, read only (target live)")
a = ap.parse_args()
sys.path.insert(0, str(TOOLS))
import registry  # noqa: E402

if a.lakes and a.all_lakes:
    sys.exit("check-all: use --lakes or --all-lakes, not both")
if (a.group or a.fresh) and not a.all_lakes:
    sys.exit("check-all: --group and --fresh only go with --all-lakes")
ALL_IDS = registry.load()["order"]
LAKE_CHECKS = {"check-night-rules", "check-lake-isolation", "check-glance", "check-glance-fallback", "check-bait", "check-waters"}


def all_lakes_run():
    """Explicit full run: one 'site' group (static checks + sweep), then lake groups of --group-size, each a child
    check-all with --lakes and --no-build, each writing group-N.json so a rerun resumes where it stopped."""
    size = max(1, a.group_size)
    groups = {"site": None}
    for i in range(0, len(ALL_IDS), size):
        groups[str(i // size + 1)] = ALL_IDS[i:i + size]
    state = pathlib.Path(a.state_dir or f"/workspace/nb-checks/all-lakes-{a.target}")
    state.mkdir(parents=True, exist_ok=True)
    if a.fresh:
        for f in state.glob("group-*.json"):
            f.unlink()
    plan = {k: v for k, v in groups.items() if a.group in (None, k)}
    if not plan:
        sys.exit(f"check-all: no group {a.group}; groups are " + ", ".join(groups))
    print(f"check-all --all-lakes {a.target}: {len(ALL_IDS)} lakes in {len(groups) - 1} groups of {size} plus 'site'. State: {state}")
    for k, v in groups.items():
        print(f"  group {k}: {'static checks + sweep' if v is None else ','.join(v)}")
    if a.target != "live" and not a.no_build and a.group in (None, "site"):
        for b in BUILDS:
            p = subprocess.run([sys.executable, str(TOOLS / b)], cwd=ROOT, capture_output=True, text=True)
            if p.returncode:
                sys.exit(f"BUILD FAILED: {b}\n{p.stdout}{p.stderr}")
    passthru = ["--target", a.target, "--jobs", str(a.jobs), "--live-dir", a.live_dir] + (["--base", a.base] if a.base else [])
    worst = 0
    for k, v in plan.items():
        res = state / f"group-{k}.json"
        if res.exists() and json.loads(res.read_text()).get("exit") == 0:
            print(f"  group {k}: done earlier, skipped ({res})")
            continue
        sel = [c for c in CHECKS if c in only]
        sel = [c for c in sel if (c in LAKE_CHECKS) == (v is not None)]
        if not sel:
            continue
        cmd = [sys.executable, str(TOOLS / "check-all.py"), *passthru, "--no-build", "--only", ",".join(sel),
               "--log", str(state / f"group-{k}" / "check-all.log")] + (["--lakes", ",".join(v)] if v else ["--lakes", "hoover"])
        if a.shots and v is None:
            cmd += ["--shots", a.shots]
        print(f"  group {k}: running {','.join(sel)}" + (f" on {','.join(v)}" if v else ""))
        t0 = time.time()
        p = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
        tail = [l for l in p.stdout.strip().splitlines() if l.strip()][-1:] or [""]
        res.write_text(json.dumps({"group": k, "lakes": v, "checks": sel, "exit": p.returncode, "secs": round(time.time() - t0),
                                   "result": tail[0], "log": str(state / f"group-{k}" / "check-all.log"),
                                   "at": datetime.datetime.now().isoformat(timespec="seconds")}, indent=1) + "\n")
        print(f"  group {k}: exit {p.returncode} in {time.time() - t0:.0f}s :: {tail[0]}")
        worst = max(worst, p.returncode)
    has = lambda v: any(c in only and (c in LAKE_CHECKS) == (v is not None) for c in CHECKS)
    left = [k for k, v in groups.items() if has(v) and not ((state / f"group-{k}.json").exists() and json.loads((state / f"group-{k}.json").read_text()).get("exit") == 0)]
    print("all groups passed" if not left else "groups not passed yet: " + ", ".join(left) + " (rerun the same command to resume)")
    sys.exit(1 if worst else 0)

stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
log_path = pathlib.Path(a.log) if a.log else pathlib.Path(f"/workspace/nb-checks/{a.target}-{stamp}/check-all.log")
OUT = log_path.parent
OUT.mkdir(parents=True, exist_ok=True)
log_lines = []


def log(s=""):
    log_lines.append(s)


def run(cmd, env=None, timeout=3600):
    t0 = time.time()
    try:
        p = subprocess.run(cmd, cwd=ROOT, env={**os.environ, **(env or {})}, capture_output=True, text=True, timeout=timeout)
        out, code = p.stdout + (("\n" + p.stderr) if p.stderr.strip() else ""), p.returncode
    except subprocess.TimeoutExpired as e:
        out, code = (e.stdout or "") if isinstance(e.stdout, str) else "", 124
        out += f"\ntimed out after {timeout}s"
    return code, out, time.time() - t0


only = set(a.only.split(",")) if a.only else set(CHECKS)
only -= set(a.skip.split(",")) if a.skip else set()
unknown = only - set(CHECKS)
if unknown:
    sys.exit("check-all: unknown check(s): " + ", ".join(sorted(unknown)))
if a.all_lakes:
    all_lakes_run()

# ---- lake scope: never every lake by accident
if a.lakes:
    LAKES = [x for x in a.lakes.split(",") if x]
    bad = [x for x in LAKES if x not in ALL_IDS]
    if bad:
        sys.exit("check-all: unknown lake(s): " + ", ".join(bad))
    scope_note = "lakes from --lakes: " + ",".join(LAKES)
else:
    ch = registry.changed(a.base_ref)
    if ch.get("error"):
        print("check-all: " + ch["error"] + "; scoping to hoover")
    LAKES = [x for x in ALL_IDS if x in set(ch.get("lakes", [])) | {"hoover"}]
    scope_note = (f"lakes changed vs {a.base_ref}: {','.join(ch.get('lakes', [])) or 'none'}, plus hoover -> {','.join(LAKES)}"
                  + (f" (shared files also changed: {', '.join(ch['shared'][:6])}{' ...' if len(ch['shared']) > 6 else ''};"
                     " add --lakes or use --all-lakes for more)" if ch.get("shared") else ""))
if only & LAKE_CHECKS:
    print("check-all scope: " + scope_note)
known = json.loads((TOOLS / "known-failures.json").read_text())["known"]
notes, server = [], None
log(f"# check-all {a.target} {datetime.datetime.now().isoformat(timespec='seconds')}")
log("scope " + scope_note)

# ---- builds (never against live)
if a.target == "live":
    if not a.no_build:
        notes.append("live is read-only: builds skipped")
elif not a.no_build:
    before = subprocess.run(["git", "status", "--porcelain"], cwd=ROOT, capture_output=True, text=True).stdout
    for b in BUILDS:
        code, out, secs = run([sys.executable, str(TOOLS / b)])
        log(f"## build {b} (exit {code}, {secs:.0f}s)\n{out.strip()}\n")
        if code:
            print(f"BUILD FAILED: {b}\n{out.strip()}")
            pathlib.Path(log_path).write_text("\n".join(log_lines) + "\n")
            sys.exit(1)
    after = subprocess.run(["git", "status", "--porcelain"], cwd=ROOT, capture_output=True, text=True).stdout
    if after != before:
        notes.append("the builds changed files in this checkout; review with git status before committing")

# ---- target
static_env = {}
if a.target == "live":
    static_env = {"NB_ROOT": a.live_dir}
    base = a.base or BASES["live"]
elif a.target == "preview":
    base = a.base or BASES["preview"]
    st = subprocess.run(["git", "status", "--porcelain", "--untracked-files=no"], cwd=ROOT, capture_output=True, text=True).stdout
    if st.strip() and only & BROWSER:
        notes.append("this checkout has uncommitted edits; browser checks test the deployed preview, not them (use --target local)")
else:
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
    server = subprocess.Popen([sys.executable, str(TOOLS / "serve.py"), "--port", str(port)], cwd=ROOT,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = a.base or f"http://127.0.0.1:{port}/night-bite-preview/"
    for _ in range(50):
        try:
            socket.create_connection(("127.0.0.1", port), timeout=0.2).close(); break
        except OSError:
            time.sleep(0.1)
base = base.rstrip("/") + "/"
log(f"base {base}\n")


def fail_lines(name, out):
    if name in ("check-meta", "check-clean-urls", "check-manifest"):
        return [l[len("ERROR:"):].strip() for l in out.splitlines() if l.startswith("ERROR:")]
    if name in ("check-radius", "check-hours", "check-ramp-names", "check-copy"):
        return [l[len("ERROR"):].strip() for l in out.splitlines() if l.startswith("ERROR ")]
    return [l[len("FAIL"):].strip() for l in out.splitlines() if l.startswith("FAIL ")]


def is_known(name, line):
    for k in known:
        if not re.fullmatch(k["check"], name):
            continue
        if k.get("target") and k["target"] != a.target:
            continue
        if re.search(k["match"], line):
            return True
    return False


def cmd_for(name):
    d = str(OUT / name)
    py = sys.executable
    return {
        "check-meta": ([py, str(TOOLS / "check-meta.py")], static_env),
        "check-clean-urls": ([py, str(TOOLS / "check-clean-urls.py")], static_env),
        "check-radius": ([py, str(TOOLS / "check-radius.py")], static_env),
        "check-hours": ([py, str(TOOLS / "check-hours.py")], static_env),
        "check-ramp-names": ([py, str(TOOLS / "check-ramp-names.py")], static_env),
        "check-copy": ([py, str(TOOLS / "check-copy.py")], static_env),
        "check-i18n": ([py, str(TOOLS / "check-i18n.py")], static_env),
        "check-manifest": ([py, str(TOOLS / "check-manifest.py")], static_env),
        "check-biting-split": ([py, str(TOOLS / "biting-split.py"), "--check"], static_env),
        "check-sw-precache": ([py, str(TOOLS / "sw-precache.py"), "--check"], static_env),
        "check-promote": ([py, str(TOOLS / "check-promote.py")], static_env),
        "check-asset-revs": ([py, str(TOOLS / "stamp-assets.py"), "--check"], static_env),
        "check-pool-charts": ([py, str(TOOLS / "build-pool-charts.py"), "--check"], static_env),
        "check-feed": ([py, str(TOOLS / "check-feed.py")], static_env),
        "check-glance-bake": ([py, str(TOOLS / "glance_bake.py"), "--check"], static_env),
        "check-glance-bake-args": ([py, str(TOOLS / "check-glance-bake-args.py")], {}),
        "check-build-idempotent": ([py, str(TOOLS / "check-build-idempotent.py")], {}),
        "check-precache-refs": ([py, str(TOOLS / "check-precache-refs.py")], static_env),
        "check-live-readings": (["node", str(TOOLS / "check-live-readings.cjs"), base, d], {}),
        "check-corps-live": (["node", str(TOOLS / "check-corps-live.cjs"), base, d], {}),
        "check-lakes-js-fallback": (["node", str(TOOLS / "check-lakes-js-fallback.cjs"), base, d], {}),
        "check-sw-deploys": (["node", str(TOOLS / "check-sw-deploys.cjs"), d], {}),
        "check-i18n-browser": (["node", str(TOOLS / "check-i18n.cjs"), base, d], {}),
        "check-docks": ([py, str(TOOLS / "check-docks.py")], {}),
        "check-lake-isolation": ([py, str(TOOLS / "check-lake-isolation.py")], dict(static_env, NB_LAKES=",".join(LAKES))),
        "check-glance": (["node", str(TOOLS / "check-glance.cjs"), base, d], {"NB_LAKES": ",".join(LAKES)}),
        "check-night-rules": (["node", str(TOOLS / "check-night-rules.cjs"), base, d], {"NB_LAKES": ",".join(LAKES)}),
        "check-glance-fallback": (["node", str(TOOLS / "check-glance-fallback.cjs"), base, d], {"NB_LAKES": ",".join(LAKES)}),
        "check-bait": (["node", str(TOOLS / "check-bait.cjs")], {"BASE": base, "OUT": d, "NB_LAKES": ",".join(LAKES)}),
        "check-waters": (["node", str(TOOLS / "check-waters.cjs"), base, d, ",".join(LAKES)], {}),
        "check-picker-flow": (["node", str(TOOLS / "check-picker-flow.cjs"), base, d], {}),
        "check-a11y-settings": (["node", str(TOOLS / "check-a11y-settings.cjs"), base, d], {}),
        "check-tap-targets": (["node", str(TOOLS / "check-tap-targets.cjs"), base, d], {"NB_LAKES": ",".join(LAKES)}),
        "check-min-font": (["node", str(TOOLS / "check-min-font.cjs"), base, d], {"NB_LAKES": ",".join(LAKES)}),
        "check-log-io": (["node", str(TOOLS / "check-log-io.cjs"), base, d], {}),
        "check-log-store": (["node", str(TOOLS / "check-log-store.cjs"), base, d], {}),
        "check-log-import": (["node", str(TOOLS / "check-log-import.cjs"), base, d], {}),
        "check-log-trash": (["node", str(TOOLS / "check-log-trash.cjs"), base, d], {}),
        "check-log-tabs": (["node", str(TOOLS / "check-log-tabs.cjs"), base, d], {}),
        "check-log-backup": (["node", str(TOOLS / "check-log-backup.cjs"), base, d], {}),
        "check-log-oldformats": (["node", str(TOOLS / "check-log-oldformats.cjs"), base, d], {}),
        "check-log-photos": (["node", str(TOOLS / "check-log-photos.cjs"), base, d], {}),
        "check-log-find": (["node", str(TOOLS / "check-log-find.cjs"), base, d], {}),
        "check-trip-queue": (["node", str(TOOLS / "check-trip-queue.cjs"), base, d], {}),
        "sweep": (["node", str(TOOLS / "sweep.cjs"), "--base", base, "--out", d] + (["--shots", a.shots] if a.shots else []), {}),
    }[name]


def one(name):
    (OUT / name).mkdir(exist_ok=True)
    cmd, env = cmd_for(name)
    code, out, secs = run(cmd, env)
    return name, code, out, secs


def classify(name, code, out):
    """-> (summary line, new failure lines, known failure lines) for one finished check."""
    fl = fail_lines(name, out)
    kn = [l for l in fl if is_known(name, l)]
    nw = [l for l in fl if not is_known(name, l)]
    if name == "check-docks":
        res = next((l for l in out.splitlines() if l.startswith("RESULT:")), "no RESULT line")
        line = f"{name:13} {res[len('RESULT: '):] if res.startswith('RESULT:') else res} (report only)"
        if not res.startswith("RESULT:"):
            nw.append(f"check-docks crashed (exit {code})")
    else:
        if code and not fl:
            nw.append(f"{name} exited {code} with no FAIL lines (crashed?): {out.strip().splitlines()[-1] if out.strip() else ''}")
        last = [l for l in out.strip().splitlines() if l.strip()][-1:] or [""]
        line = f"{name:13} {len(nw)} new, {len(kn)} known   [{last[0][:110]}]"
    return line, nw, kn


results, skipped = {}, []
try:
    order = [c for c in CHECKS if c in only]
    with ThreadPoolExecutor(max_workers=max(1, a.jobs)) as ex:
        quick = [ex.submit(one, c) for c in order if c not in BROWSER]
        for f in quick:
            n, code, out, secs = f.result(); results[n] = (code, out, secs)
        # a NEW static failure (not a known one) ends the run before the browser suite starts
        static_new = [f"{n}: {l}" for n in order if n in results and n not in BROWSER for l in classify(n, results[n][0], results[n][1])[1]]
        if static_new:
            skipped = [c for c in order if c in BROWSER]
            print(f"new static failure, browser suite not started ({len(skipped)} checks skipped): {static_new[0][:200]}")
        else:
            for f in [ex.submit(one, c) for c in order if c in BROWSER]:
                n, code, out, secs = f.result(); results[n] = (code, out, secs)
finally:
    if server:
        server.terminate()

# ---- summary
new, old, summary = [], [], []
for name in [c for c in CHECKS if c in results]:
    code, out, secs = results[name]
    log(f"## {name} (exit {code}, {secs:.0f}s)\n$ {' '.join(cmd_for(name)[0])}\n{out.strip()}\n")
    line, nw, kn = classify(name, code, out)
    summary.append(line)
    new += [f"{name}: {l}" for l in nw]
    old += [f"{name}: {l}" for l in kn]

if skipped:
    summary += [f"{c:13} SKIPPED (new static failure; browser suite not started)" for c in skipped]
    notes.append(f"stopped before the browser suite: a new static failure. {len(skipped)} browser checks did not run, so this run is not a pass: " + ", ".join(skipped))
log("## summary\n" + "\n".join(summary))
log("## new failures\n" + ("\n".join(new) or "none"))
log("## known failures (tools/known-failures.json)\n" + ("\n".join(old) or "none"))
if notes:
    log("## notes\n" + "\n".join(notes))
log_path.write_text("\n".join(log_lines) + "\n")

print(f"check-all {a.target} ({base})")
if only & LAKE_CHECKS:
    print("  scope: " + scope_note)
for s in summary:
    print("  " + s)
for n in notes:
    print("  note: " + n)
if new:
    print(f"NEW FAILURES ({len(new)}):")
    for l in new[:40]:
        print("  " + l[:300])
    if len(new) > 40:
        print(f"  ... {len(new) - 40} more in the log")
stopped = f" Browser suite not started ({len(skipped)} checks skipped) after a new static failure." if skipped else ""
print(f"{'FAILED' if new else 'OK'}: {len(new)} new, {len(old)} known.{stopped} Log: {log_path}")
sys.exit(1 if new else 0)
