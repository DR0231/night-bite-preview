#!/usr/bin/env python3
"""The Night Bite: bake the "Tonight at a glance" strip (and, for lakes other than Hoover, the pool card's snapshot
lines) into a lake home's static HTML, so the strip never shows a placeholder: with JavaScript off, or with USGS or
NWS blocked or offline, it still shows the stamped snapshot (level, water temp) with its checked date and time,
and sunset and last light computed for a dated day.

The level and temp come from the page's own pool card (#correction-line and the Checked <time>), the same lines the
weekly USGS snapshot routine edits on hoover/index.html, so the strip and the card can never disagree.
Sunset and last light are computed at build time with js/astro.js (the same SunCalc port the pages use), labelled
with that date, and js/glance.js replaces them with the live computation once it runs. Never invents a value.
js/glance.js turns the absolute pool time into "last updated X hours ago" and swaps in live values when they arrive.

    python3 tools/glance_bake.py hoover/index.html   # rebake one page from its own snapshot lines (after the routine)
    python3 tools/glance_bake.py --all               # rebake every lake home (write mode needs a page or --all)
    python3 tools/glance_bake.py --check             # exit 1 if any lake home's strip is out of step with its card

With no page and no --all, write mode refuses and exits 2, so a bare run can never rebake every lake home by accident
(on Dec 7, 2026 a bare run moved 61 lake homes' dated sunset from Dec 3 to Dec 7). --check with no page still checks
every lake home and changes nothing. The only flags are --check and --all; any other flag (such as --lakes) is rejected
with exit 2. tools/check-glance-bake-args.py tests this in a temp copy.

Used by tools/build-lake-pages.py (every lake home and the template) and tools/promote.py (hoover/index.html, after
live's snapshot lines are kept). Lakes with no public gauge get one intentional "No public gauge" cell linking to the pool
card's source note; a gauge that stopped reporting says so. Never invents a value.
"""
import datetime, html, json, pathlib, re, subprocess, sys
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
KNOWN_FLAGS = ("--check", "--all")
USAGE = ("usage: python3 tools/glance_bake.py PAGE [PAGE ...]   rebake the named lake home(s)\n"
         "       python3 tools/glance_bake.py --all             rebake every lake home\n"
         "       python3 tools/glance_bake.py --check [PAGE ...]  check only, change nothing (no page: every lake home)")
# same pattern as js/glance.js and js/pool-readout.js
LINE_RE = re.compile(r"^\s*([\d.]+)\s*ft\s*·\s*(?:(-?\d+(?:\.\d+)?)\s*°F(?:\s+outflow)?|no temp|temp —|Corps profile [A-Z][a-z]{2,3}\.? \d{1,2})\s*·\s*~?([\d.]+)\s*ft\s+(above|below)\s+full pool\s*$")
GLANCE_RE = re.compile(r'[ \t]*<section class="glance" id="glance".*?</section>', re.S)


def t(s):
    return html.escape(str(s), quote=False)


def a(s):
    return html.escape(str(s), quote=True)


def when_et(iso):
    """'2026-11-02T17:00:00-05:00' -> 'Nov. 2, 5 PM ET' (the site's month style; minutes only when not :00)."""
    d = datetime.datetime.fromisoformat(iso).astimezone(ET)
    mon = {5: "May", 6: "June", 7: "July", 9: "Sept."}.get(d.month, d.strftime("%b") + ".")
    h = d.hour % 12 or 12
    tm = f"{h}:{d.minute:02d}" if d.minute else f"{h}"
    return f"{mon} {d.day}, {tm} {'AM' if d.hour < 12 else 'PM'} ET"


def page_snapshot(page):
    """(line text, checked ISO) from a page's pool card, or (None, None)."""
    m = re.search(r'<p class="pool-lead" id="correction-line">(.*?)</p>', page, re.S)
    c = re.search(r'id="correction-checked">\s*(?:Checked:\s*|Last saved reading:[^<]*)<time datetime="([^"]+)">', page)
    return (html.unescape(re.sub(r"<[^>]+>", "", m.group(1))).strip() if m else None, c.group(1) if c else None)


def pool_card(page, pool):
    """Non-Hoover lakes: the pool card's static lines carry this lake's own snapshot (js/lake-snapshot.js writes the
    same text after load), so a page with JavaScript off never shows Hoover's numbers under another lake's name."""
    S = pool.get("snapshot") or {}
    st = pool.get("stale")
    if st:
        line = "USGS gauge not reporting"
        checked = (f'ODNR fishing map pool: {t(pool["fullPool"])} ft. USGS gauge {st["site"]} last reported {t(st["last"])} on '
                   f'{t(st["lastWhen"])} and has posted nothing since, so there is no current reading to show. '
                   f'<a href="{a(st["url"])}" target="_blank" rel="noopener">USGS gauge page</a>.')
        temp, status = "No public water temp gauge", "The USGS lake level gauge here is not reporting right now. No water temp gauge. Never invented."
    elif not pool.get("src"):
        line = "No public lake level gauge"
        fp = (f'ODNR fishing map pool: {t(pool["fullPool"])} ft. ' if pool.get("fullPool") is not None
              else "No ODNR fishing map pool is posted for this lake. ")
        checked = (fp + "No USGS or Corps gauge posts this lake\u2019s level or "
                   "water temp, so there is no live reading to show.").replace("\u2019", "'")
        temp, status = "No public water temp gauge", "No public lake level or water temp gauge on this lake. Never invented."
    elif S:
        # Saved snapshots on lakes other than Hoover are not refreshed by the weekly routine, so they go stale.
        # The static card never shows one as the current level: words on #correction-line, the old reading only as a
        # dated sentence (js/lake-snapshot.js writes the same text, or the reading itself while it is under 72 hours old).
        ft = re.match(r"\s*([\d.]+)\s*ft", S["line"])
        line = "Check the live gauge"
        checked = (f'Last saved reading: {t(ft.group(1)) if ft else ""} ft on <time datetime="{a(S["at"])}">{when_et(S["at"])}</time>. '
                   f'<a href="{a(pool["gaugeUrl"])}" target="_blank" rel="noopener">Live {t(pool["srcName"])} gauge</a>.')
        # a Corps outflow temp is labelled outflow (never lake surface); a Corps profile only says so (js/lake-snapshot.js)
        # a lake with its own temp gauge (Griggs, Indian Lake): bake that lake's snapshot °F and time into
        # #water-temp (same text js/lake-snapshot.js writes). Leaving temp=None used to keep Hoover's number.
        if pool.get("temp"):
            # the saved temp is as old as the saved level, so it is not baked as the current temp
            temp = "No water temp in the last check"
        else:
            dam_temp = bool(re.search(r'(?:data-lake|nb-home" content)="(?:oshaughnessy|mosquito|berlin|westbranch|milton|caesarcreek|cjbrown)"', page))
            temp = ("USACE outflow temp, not lake surface" if pool.get("outflow")
                    else "No public lake surface temperature gauge" if dam_temp
                    else "No live water temp" if pool.get("profile") else "No public water temp gauge")
        dam_temp = bool(re.search(r'(?:data-lake|nb-home" content)="(?:oshaughnessy|mosquito|berlin|westbranch|milton|caesarcreek|cjbrown)"', page))
        note = ("" if pool.get("temp") else " USACE outflow temp; it is not lake surface temperature." if pool.get("outflow")
                else " No public lake surface temperature gauge on this lake." if dam_temp
                else " No live water temp; the Corps posts a temperature profile." if pool.get("profile") else " No public water temp gauge on this lake.")
        status = f'Provisional snapshot; your browser may refresh it from {t(pool["srcName"])}.' + note + " Never invented."
    else:
        return page
    page = re.sub(r'(<p class="pool-lead" id="correction-line">).*?(</p>)', lambda m: m.group(1) + t(line) + m.group(2), page, count=1, flags=re.S)
    page = re.sub(r'(<p class="meta" id="correction-checked">).*?(</p>)', lambda m: m.group(1) + "\n          " + checked + "\n        " + m.group(2), page, count=1, flags=re.S)
    if temp:
        page = re.sub(r'(<span class="value" id="water-temp">).*?(</span>\n)', lambda m: m.group(1) + temp + m.group(2), page, count=1, flags=re.S)
    page = re.sub(r'(<p class="meta" id="usgs-live-status"[^>]*>).*?(</p>)', lambda m: m.group(1) + "\n          " + status + "\n        " + m.group(2), page, count=1, flags=re.S)
    return page


def cell(key, label, value, sub, href, state=False, unit=None, ext=False, empty=False, sub_key=True, dyn=False, extra=""):
    dyn_attr = " data-nb-dyn" if dyn else ""
    v = (f'<span class="glance-value glance-state" data-glance="{key}"{dyn_attr}>{value}</span>' if state else
         f'<span class="glance-value" data-glance="{key}"{dyn_attr}>{t(value)}' + (f'<span class="glance-unit"> {t(unit)}</span>' if unit else "") + "</span>")
    attrs = f' href="{a(href)}"' + (' target="_blank" rel="noopener"' if ext else "") + f' data-cell="{key}"' + (" data-empty" if empty else "") + ((" " + extra) if extra else "")
    return (f'        <a class="glance-cell"{attrs}>\n'
            f'          <span class="glance-label">{label}</span>\n'
            f'          {v}\n'
            f'          <span class="glance-sub" data-glance="{key}-sub"{dyn_attr}>{t(sub)}</span>\n'
            '        </a>')


def glance(page, pool, nws_page, prefix="", sun=None):
    """The whole <section class="glance"> for one lake, from the page's own pool card lines."""
    card = f"{prefix}#pool-snapshot"
    line, at = page_snapshot(page)
    m = LINE_RE.match(line or "")
    src_name = pool.get("srcName") or "USGS"
    has_temp = bool(pool.get("temp"))
    out = None if has_temp else pool.get("outflow")
    prof = None if has_temp or out else pool.get("profile")
    if pool.get("stale"):
        st = pool["stale"]
        pc = cell("pool", "Lake level", "No reading", "Gauge not reporting", card, state=True, empty=True)
        tc = cell("temp", "Water temp", "No gauge", "No public gauge", card, state=True, empty=True)
        stamp = f'USGS gauge {t(st["site"])} last reported {t(st["lastWhen"])}, so there is no current level. Nothing is estimated.'
        kind = "stale"
    elif not pool.get("src"):
        # one cell for both empty slots: this water has no public gauge (stale gauges keep two cells)
        pc = cell("pool", "Level and temp", "No public gauge", "Nothing estimated", card, state=True, empty=True)
        tc = ""
        stamp = "No public lake level or temp gauge on this water. Nothing is estimated."
        kind = "none"
    elif m and at:
        gauge = pool.get("gaugeUrl") or card
        pc = cell("pool", "Lake level", m.group(1), f"~{m.group(3)} ft {m.group(4)} full", gauge, unit="ft", ext=gauge != card)
        if out:
            tc = (cell("temp", "Outflow temp", str(round(float(m.group(2)))), "USACE outflow", out["url"], unit="°F", ext=True)
                  if m.group(2) is not None else
                  cell("temp", "Outflow temp", "No reading", "Not in the last check", out["url"], state=True, ext=True, empty=True))
        elif prof:
            tc = cell("temp", "Water temp", "Profile only", f'Corps, {prof["short"]}', prof["url"], state=True, ext=True, empty=True)
        elif not has_temp:
            tc = cell("temp", "Water temp", "No gauge", "No public gauge", card, state=True, empty=True)
        elif m.group(2) is not None:
            tc = cell("temp", "Water temp", str(round(float(m.group(2)))), f"{src_name} gauge", gauge, unit="°F", ext=gauge != card)
        else:
            tc = cell("temp", "Water temp", "No reading", "Not in the last check", gauge, state=True, ext=gauge != card, empty=True)
        what = "Level and temp" if has_temp else "Level"
        stamp = f'{what} last checked <time datetime="{a(at)}">{when_et(at)}</time>, {t(src_name)} gauge.'
        kind = "snapshot"
    elif line == "Check the live gauge" and at:   # a saved reading too old to show as current: words, and the old reading only as a dated sentence
        gauge = pool.get("gaugeUrl") or card
        pc = cell("pool", "Lake level", "Check gauge", f"{src_name} gauge", gauge, state=True, ext=gauge != card, empty=True)
        tc = (cell("temp", "Water temp", "Check gauge", f"{src_name} gauge", gauge, state=True, ext=gauge != card, empty=True) if has_temp
              else cell("temp", "Outflow temp", "Check gauge", "USACE outflow", out["url"], state=True, ext=True, empty=True) if out
              else cell("temp", "Water temp", "Profile only", f'Corps, {prof["short"]}', prof["url"], state=True, ext=True, empty=True) if prof
              else cell("temp", "Water temp", "No gauge", "No public gauge", card, state=True, empty=True))
        stamp = f'Last saved <time datetime="{a(at)}">{when_et(at)}</time>, too old to show as current. Tap Lake level for the live {t(src_name)} gauge.'
        kind = "nosnap"
    else:   # a gauge lake with no saved reading yet (a brand new water): point at the gauge, show no number
        gauge = pool.get("gaugeUrl") or card
        pc = cell("pool", "Lake level", "Check gauge", f"{src_name} gauge", gauge, state=True, ext=gauge != card, empty=True)
        tc = (cell("temp", "Water temp", "Check gauge", f"{src_name} gauge", gauge, state=True, ext=gauge != card, empty=True) if has_temp
              else cell("temp", "Outflow temp", "Check gauge", "USACE outflow", out["url"], state=True, ext=True, empty=True) if out
              else cell("temp", "Water temp", "Profile only", f'Corps, {prof["short"]}', prof["url"], state=True, ext=True, empty=True) if prof
              else cell("temp", "Water temp", "No gauge", "No public gauge", card, state=True, empty=True))
        stamp = f"No saved {t(src_name)} reading on this page yet. Tap Lake level for the live gauge."
        kind = "nosnap"
    if sun and sun.get("sunsetValue") and sun.get("lastLight"):
        sun_cell = cell("sunset", "Sunset", sun["sunsetValue"],
                        f'Last light {sun["lastLight"]}, {sun["dateLabel"]}',
                        f"{prefix}#conditions", unit=sun.get("sunsetUnit") or "PM",
                        dyn=True, extra=f'data-sunset-for="{a(sun["date"])}"')
    else:
        sun_cell = cell("sunset", "Sunset", "<noscript>JS is off</noscript>", "On this phone", f"{prefix}#conditions", state=True, empty=True)
    wind = cell("wind", "Wind tonight", "Check NWS", "At weather.gov", nws_page or f"{prefix}#conditions", state=True, ext=bool(nws_page), empty=True)
    return (
        f'    <section class="glance" id="glance" aria-labelledby="glance-title" data-baked="{kind}">\n'
        '      <!-- baked by tools/glance_bake.py from this page\'s pool card; js/glance.js keeps it current -->\n'
        '      <div class="glance-head">\n'
        '        <h2 class="glance-title" id="glance-title">Tonight at a glance</h2>\n'
        f'        <a class="glance-cell glance-bite" href="{prefix}#bite-how" data-empty>\n'
        '          <span class="glance-label">Bite</span>\n'
        '          <span class="glance-value glance-state" data-glance="bite">Needs forecast</span>\n'
        '        </a>\n'
        '      </div>\n'
        '      <div class="glance-grid">\n'
        + "\n".join(x for x in (pc, tc, sun_cell, wind) if x) + "\n"
        '      </div>\n'
        f'      <p class="glance-stamp" data-glance="stamp">{stamp}</p>\n'
        '    </section>'
    )


def bake(page, pool, nws_page, prefix="", card=True, sun=None):
    """page HTML -> page HTML with the pool card (card=True, lakes other than Hoover) and the glance strip baked."""
    if card:
        page = pool_card(page, pool)
    new, n = GLANCE_RE.subn(lambda m_: glance(page, pool, nws_page, prefix, sun=sun), page, count=1)
    if n != 1:
        raise SystemExit("glance_bake: no <section class=\"glance\" id=\"glance\"> in the page")
    return new


def lake_cfg(root, lake):
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
    import registry
    c = registry.load(root)["lakes"][lake]
    return c.get("pool") or {}, (c.get("nws") or {}).get("page")



def page_sunset_date(page):
    """The ISO date a baked sunset cell was computed for, or None."""
    m = re.search(r'data-cell="sunset"[^>]*\bdata-sunset-for="([^"]+)"', page) or re.search(
        r'\bdata-sunset-for="([^"]+)"[^>]*data-cell="sunset"', page)
    return m.group(1) if m else None


def compute_sunsets(root, lakes, date=None):
    """id -> sunset dict, computed by tools/bake-sunset.cjs with js/astro.js."""
    payload = {"lakes": lakes}
    if date:
        payload["date"] = date
    proc = subprocess.run(
        ["node", str(pathlib.Path(__file__).resolve().parent / "bake-sunset.cjs")],
        input=json.dumps(payload), text=True, capture_output=True, cwd=str(root),
    )
    if proc.returncode != 0:
        raise SystemExit("glance_bake: bake-sunset.cjs failed: " + (proc.stderr or proc.stdout or str(proc.returncode)).strip())
    try:
        return json.loads(proc.stdout)
    except json.JSONDecodeError:
        raise SystemExit("glance_bake: bake-sunset.cjs wrote invalid JSON: " + proc.stdout[:400])


def main(argv):
    root = pathlib.Path(__file__).resolve().parent.parent
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
    import registry
    R = registry.load(root)
    unknown = [x for x in argv if x.startswith("-") and x not in KNOWN_FLAGS]
    if unknown:
        print("glance_bake: unknown flag " + ", ".join(unknown) + "\n" + USAGE, file=sys.stderr)
        return 2
    check = "--check" in argv
    bake_all = "--all" in argv
    pages = [x for x in argv if not x.startswith("-")]
    if bake_all and pages:
        print("glance_bake: use --all or name pages, not both\n" + USAGE, file=sys.stderr)
        return 2
    if not pages and not bake_all and not check:
        print("glance_bake: refusing to write with no page named. Name the page(s) to rebake, e.g. "
              "hoover/index.html, or pass --all to rebake every lake home.\n" + USAGE, file=sys.stderr)
        return 2
    import importlib.util
    spec = importlib.util.spec_from_file_location("wrap_dates_mod", pathlib.Path(__file__).resolve().parent / "wrap-dates.py")
    wd = importlib.util.module_from_spec(spec); spec.loader.exec_module(wd)
    wrap_dates = lambda h: wd.wrap(h)[0]
    files = pages or [registry.home(l) + "index.html" for l in R["order"]]
    bad = []
    lakes_geo = [{"id": l, "lat": R["lakes"][l]["lat"], "lng": R["lakes"][l]["lng"]} for l in R["order"] if l in {pathlib.Path(f).parent.name for f in files}]
    sun_by_date = {}
    def sun_for(lake, date=None):
        key = date or "today"
        if key not in sun_by_date:
            sun_by_date[key] = compute_sunsets(root, lakes_geo, date)
        return sun_by_date[key].get(lake)
    for f in files:
        p = root / f
        lake = p.parent.name
        c = R["lakes"][lake]
        old = p.read_text()
        # --check rebakes for the date already stamped in the cell, so a day-old sunset is still in step
        bake_date = page_sunset_date(old) if check else None
        new = bake(old, c.get("pool") or {}, (c.get("nws") or {}).get("page"), prefix=lake + "/", card=False, sun=sun_for(lake, bake_date))
        # the full build wraps written dates after baking (build-lake-pages.py runs wrap-dates); do the same here so a
        # standalone rebake keeps <time datetime> for js/i18n.js and --check compares like with like (Pymatuning's stale date)
        new = wrap_dates(new)
        if new != old:
            if check:
                bad.append(f)
            else:
                p.write_text(new)
                print(f"glance_bake: wrote {f}")
    if check:
        print("glance_bake --check: " + ("out of step: " + ", ".join(bad) if bad else f"{len(files)} pages in step"))
        return 1 if bad else 0
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
