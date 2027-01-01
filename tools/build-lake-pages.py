#!/usr/bin/env python3
"""Build every lake's home page, Hoover too, from one template: <id>/index.html for every lake in js/lakes.js
(the lake list, names and order come from js/lakes.js; each page's title and description from data/quick-facts.json).
The template is tools/lake-home.html (the Hoover home markup; the site root index.html is the water picker).

Run from the repo root after any change to tools/lake-home.html, then run tools/stamp-version.py:
    python3 tools/build-lake-pages.py && python3 tools/stamp-version.py

Each copy:
  · gets <base href="../"> so every relative link, image, script and fetch() resolves from the site root
    (same files, same service worker scope); in-page links (#main, #get-the-app) become alum/#main and so on;
  · says which lake it is (<meta name="nb-home" content="alum">), which js/lakes-boot.js reads before first paint;
  · has its own title, description, canonical, og:url, og:title, og:description, og:image and JSON-LD url;
  · has the lake's names already filled in [data-lk] spots, so nothing swaps after paint;
  · has its own Quick facts block and JSON-LD (see below);
  · keeps only its own lake's blocks and pool chart (tools/lake_isolate.py drops every other lake's data-for element
    and sets <html data-lake="<id>">); the template keeps all of them. tools/check-lake-isolation.py checks this.
sitemap.xml gets today's <lastmod> (ET) for every lake home, and the root, whose content changed on this build.

Hoover's pool snapshot (the USGS snapshot routine's three lines: correction-line, the Checked time, water-temp) is
edited in hoover/index.html, the page visitors see. This script copies those three lines from hoover/index.html into
the template first, so a rebuild never undoes the routine's last update.

Quick facts: a static <details> block between <!-- nb:quick-facts --> markers, plain HTML with no script, built from
data/quick-facts.json (motors and speed, ramps and access, pool, night rules, sources, checked date). The gauge link or
"No public gauge" line comes from the lake's pool entry in js/lakes.js. A field missing from the JSON is left out.
JSON-LD (between <!-- nb:jsonld --> markers): every lake home gets its own WebPage, part of the WebSite that the
site root (the water picker) declares. Each WebPage carries dateModified = that lake's "checked" date, the same date
the page shows as "Facts checked". The template's own two blocks are refreshed with Hoover's.
Tonight at a glance: tools/glance_bake.py bakes the strip from each page's own pool card (level, temp, Checked time)
and sunset and last light from js/astro.js, and, for lakes other than Hoover, writes that lake's snapshot from js/lakes.js into the pool card's static lines.
Never edit the <lake>/index.html copies by hand (except the three snapshot lines in hoover/index.html); they are overwritten.
"""
import datetime, html, json, pathlib, re, sys

root = pathlib.Path(__file__).resolve().parent.parent
TEMPLATE = root / "tools" / "lake-home.html"
src = TEMPLATE.read_text()
SITE = "https://nightbiteoh.com/"
FACTS = json.loads((root / "data" / "quick-facts.json").read_text())["lakes"]
LAKES_JS = (root / ".github" / "build-inputs" / "src" / "js" / "lakes.js").read_text() if (root / ".github" / "build-inputs" / "src" / "js" / "lakes.js").is_file() else (root / "js" / "lakes.js").read_text()
WEBSITE_ID = SITE + "#website"
ORG_ID = SITE + "#organization"

# Every lake in js/lakes.js, Hoover too, in ORDER: name and short from js/lakes.js, the page's own
# <title> and meta description from data/quick-facts.json ("title", "description"). A new lake needs no edit here.
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import registry  # noqa: E402
import glance_bake  # noqa: E402  (the static Tonight at a glance strip and pool card snapshot lines)
import lake_isolate  # noqa: E402  (each lake home keeps only its own data-for blocks and chart)
import importlib.util  # noqa: E402

REG = registry.load(root)
_LAKES_GEO = [{"id": l, "lat": REG["lakes"][l]["lat"], "lng": REG["lakes"][l]["lng"]} for l in REG["order"]]
# Sunset and last light: a rebuild keeps the date already stamped in each page's sunset cell (data-sunset-for), so a
# plain build never moves every lake home's dated sunset to today (the Dec 7, 2026 glance_bake bare-run mistake, which
# build-lake-pages and so every promote still made). Only tools/glance_bake.py with a named page or --all rebakes a
# sunset for today. A page with no stamped sunset yet (a new lake) gets today.
_SUN_BY_DATE = {}


def kept_sunset(lake, existing):
    date = glance_bake.page_sunset_date(existing) if existing is not None else None
    key = date or "today"
    if key not in _SUN_BY_DATE:
        _SUN_BY_DATE[key] = glance_bake.compute_sunsets(root, _LAKES_GEO, date)
    return _SUN_BY_DATE[key].get(lake)


def read_or_none(path):
    return path.read_text() if path.exists() else None

# picker tile charts first (assets/tiles/<id>.png and their sw.js PRECACHE lines), so a lake whose chart was just
# added gets its tile on this build; see tools/build-tile-charts.py
_spec = importlib.util.spec_from_file_location("build_tile_charts", pathlib.Path(__file__).with_name("build-tile-charts.py"))
_tiles = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_tiles)
_changed = _tiles.build(root)
if _changed:
    print("build-tile-charts: " + ", ".join(_changed))
LAKES = {}
for _id in REG["order"]:
    _f = FACTS.get(_id) or {}
    if not (_f.get("title") and _f.get("description")):
        sys.exit(f"build-lake-pages: data/quick-facts.json needs a title and description for {_id}")
    if len(_f["title"]) > 60:
        sys.exit(f"build-lake-pages: title for {_id} is {len(_f['title'])} characters (keep at 60 or fewer)")
    if len(_f["description"]) > 155:
        sys.exit(f"build-lake-pages: description for {_id} is {len(_f['description'])} characters (keep at 155 or fewer, the check-meta limit)")
    LAKES[_id] = {"name": REG["lakes"][_id]["name"], "short": REG["lakes"][_id]["short"],
                  "title": _f["title"], "desc": _f["description"]}


import importlib.util as _ilu
_wd = _ilu.spec_from_file_location("wrap_dates", str(__import__("pathlib").Path(__file__).resolve().parent / "wrap-dates.py"))
_wdm = _ilu.module_from_spec(_wd); _wd.loader.exec_module(_wdm)
def WRAP_DATES(h): return _wdm.wrap(h)[0]

def sub1(pattern, repl, text, flags=0):
    new, n = re.subn(pattern, repl, text, count=1, flags=flags)
    if n != 1:
        sys.exit(f"build-lake-pages: pattern not found: {pattern}")
    return new


def esc(s):
    return s.replace("&", "&amp;").replace('"', "&quot;").replace("'", "&#39;")



def pool_cfg(lake):
    """The lake's pool entry in js/lakes.js: (src, gaugeUrl, site) or (None, None, None) when it has no public gauge."""
    m = re.search(r"\n    " + lake + r": \{\n.*?\n      pool: \{(.*?)\n      \},", LAKES_JS, re.S)
    if not m:
        sys.exit(f"build-lake-pages: no pool entry for {lake} in js/lakes.js")
    p = m.group(1)
    src = re.search(r'src: (?:"(\w+)"|null)', p)
    url = re.search(r'gaugeUrl: "([^"]+)"', p)
    site = re.search(r'site: "(\w+)"', p)
    return (src.group(1) if src else None, url.group(1) if url else None, site.group(1) if site else None)


def nice_date(iso):
    d = datetime.date.fromisoformat(iso)
    mon = d.strftime("%b") + ("." if d.month not in (5, 6, 7) else "")
    if d.month == 6: mon = "June"
    if d.month == 7: mon = "July"
    if d.month == 9: mon = "Sept."
    return f"{mon} {d.day}, {d.year}"


def stale_cfg(lake):
    """pool.stale in js/lakes.js (a USGS gauge that stopped reporting): (site, lastWhen, url), or None."""
    m = re.search(r"\n    " + lake + r": \{\n.*?\n      pool: \{(.*?)\n      \},", LAKES_JS, re.S)
    st = m and re.search(r'stale: \{ site: "(\w+)", last: "[^"]*", lastWhen: "([^"]+)", url: "([^"]+)" \}', m.group(1))
    return st.groups() if st else None


def t(s):
    return html.escape(s, quote=False)


def quick_facts(lake):
    F = FACTS[lake]
    src, gauge, site = pool_cfg(lake)
    rows = []
    if F.get("motors"):
        motors = t(F["motors"])
        W = F.get("wake")   # optional dated no wake line under Motors and speed, from an official rule or park map
        if W:
            links = "; ".join(f'<a href="{u}" target="_blank" rel="noopener">{t(n)}</a>' for n, u in W["sources"])
            motors += (f'<br><span class="qf-wake">{t(W["text"])} Checked <time datetime="{W["checked"]}">{nice_date(W["checked"])}</time>. '
                       f'Source: {links}.</span>')
        rows.append(("Motors and speed", motors))
    if F.get("ramps"):
        ramps = t(F["ramps"])
        D = F.get("docks")   # optional dated end of season dock line; official source, or a dated site-owner report
        if D:
            src_label, src_url = D["source"][0], D["source"][1] if len(D["source"]) > 1 else ""
            src_html = (f'Source: <a href="{src_url}" target="_blank" rel="noopener">{t(src_label)}</a>. '
                        if src_url else f'Source: {t(src_label)}. ')
            ramps += (f'<br><span class="qf-docks">Docks, checked <time datetime="{D["checked"]}">{nice_date(D["checked"])}</time>: '
                      f'{t(D["text"])} {src_html}'
                      f'<a href="water#docks">Dock season, all lakes</a>.</span>')
        rows.append(("Ramps and access", ramps))
    pool = t(F["pool"]) + " " if F.get("pool") else ""
    if src == "usgs" and gauge:
        pool += f'Live level: <a href="{gauge}" target="_blank" rel="noopener">USGS gauge {site}</a>.'
    elif src == "cwms" and gauge:
        pool += f'Live level: <a href="{gauge}" target="_blank" rel="noopener">Corps of Engineers gauge</a>.'
    elif stale_cfg(lake):
        st_site, st_when, st_url = stale_cfg(lake)
        pool += f'<a href="{st_url}" target="_blank" rel="noopener">USGS gauge {st_site}</a> has not reported since {st_when}, so this site shows no live level.'
    else:
        pool += "No public gauge, so this site shows no live level."
    rows.append(("Normal pool", pool))
    # Night rules is never left out: a sourced line, or the plain absence note from hours {none: true, note}.
    # On a night fishing site a missing row could read as permission, so a water with neither stops the build.
    H = F.get("hours") or {}
    night = F.get("night") or (H.get("note") if H.get("none") else None)
    if not night:
        raise SystemExit(f"{lake}: data/quick-facts.json needs a night line or hours {{none: true, note}}")
    night = t(night)
    if H.get("source"):
        night += f' Source: <a href="{H["source"][1]}" target="_blank" rel="noopener">{t(H["source"][0])}</a>.'
    rows.append(("Night rules", night))
    srcs = "; ".join(f'<a href="{u}" target="_blank" rel="noopener">{t(n)}</a>' for n, u in F["sources"])
    # rule lines get data-nb-rule: js/i18n.js adds a translated "draft, check the official source" note in other languages
    dl = "\n".join(f"          <div><dt>{k}</dt><dd{' data-nb-rule' if k in ('Motors and speed', 'Night rules') else ''}>{v}</dd></div>" for k, v in rows)
    return (
        '    <!-- nb:quick-facts (tools/build-lake-pages.py) -->\n'
        '    <details class="how-to-read quick-facts" id="quick-facts">\n'
        '      <summary><h2 class="qf-title">Quick facts</h2>'
        f'<span class="qf-checked">Facts checked <time datetime="{F["checked"]}">{nice_date(F["checked"])}</time></span></summary>\n'
        '      <div class="how-to-read-body">\n'
        '        <dl class="qf-list">\n'
        f'{dl}\n'
        '        </dl>\n'
        f'        <p class="meta qf-src">Sources: {srcs}.</p>\n'
        '        <details class="info-tip"><summary><span class="info-i" aria-hidden="true">i</span><span class="sr-only">About these facts</span></summary><p class="info-tip-body">Unofficial summary. Posted signs and the agencies above have the final word.</p></details>\n'
        '      </div>\n'
        '    </details>\n'
        '    <!-- /nb:quick-facts -->'
    )


def clock_label(hhmm):
    """"23:00" -> "11 p.m.", "06:30" -> "6:30 a.m." (the site's AP style)."""
    h, m = (int(x) for x in hhmm.split(":"))
    ap = "a.m." if h < 12 else "p.m."
    h12 = h % 12 or 12
    return f"{h12}{':%02d' % m if m else ''} {ap}"


def night_chip(lake):
    """Night-rules chip under the hero (S5), from data/quick-facts.json "hours". Official source only; no hours, no chip.
    Static text works without JS; js/night-rules.js adds the live ET countdown from the data-* attributes."""
    H = FACTS[lake].get("hours")
    if not H or H.get("none"):
        return '    <!-- nb:night-rules (tools/build-lake-pages.py) -->\n    <!-- /nb:night-rules -->'
    o, c = H.get("open"), H.get("close")
    attrs = f' data-open="{o or ""}" data-close="{c or ""}" data-authority="{H["authority"]}"'
    if H.get("fishing_after_hours"):
        attrs += ' data-after="fishing"'
    reopen = clock_label(o) if o and ":" in o else ""
    if reopen:
        attrs += f' data-reopen="{reopen}"'
    return (
        '    <!-- nb:night-rules (tools/build-lake-pages.py) -->\n'
        f'    <a class="night-chip" id="night-rules" href="{H["source"][1]}" target="_blank" rel="noopener"{attrs}>\n'
        f'      <span class="night-chip-text">{t(H["chip"])}</span>\n'
        '      <span class="night-chip-left" data-nr="left" hidden></span>\n'
        f'      <span class="sr-only"> Source: {t(H["source"][0])} (opens in a new tab)</span>\n'
        '    </a>\n'
        '    <!-- /nb:night-rules -->'
    )



def sitemap_lastmods():
    """Sitemap lastmod by page path, so JSON-LD dateModified can use the same content date."""
    sm = root / "sitemap.xml"
    if not sm.exists():
        return {}
    out = {}
    for url, lm in re.findall(r"<loc>([^<]+)</loc>\s*<lastmod>([^<]*)</lastmod>", sm.read_text()):
        path = url.replace(SITE, "").strip("/")
        if path == "":
            key = "index.html"
        elif path.endswith(".html"):
            key = path
        else:
            key = path + "/index.html"
        if lm:
            out[key] = lm
    return out

LASTMODS = sitemap_lastmods()


def lake_coords(lake):
    m = re.search(r"\b" + re.escape(lake) + r":\s*\{[\s\S]*?lat:\s*([-0-9.]+),\s*lng:\s*([-0-9.]+)", (root / ".github" / "build-inputs" / "src" / "js" / "lakes.js").read_text() if (root / ".github" / "build-inputs" / "src" / "js" / "lakes.js").is_file() else (root / "js" / "lakes.js").read_text())
    if not m:
        return None
    return float(m.group(1)), float(m.group(2))

def official_same_as(lake):
    urls = []
    for src in (FACTS.get(lake) or {}).get("sources") or []:
        if not isinstance(src, list) or len(src) < 2 or not src[1]:
            continue
        u = src[1]
        if any(h in u for h in ("ohiodnr.gov", "usace.army.mil")) and u not in urls:
            urls.append(u)
    return urls

def lake_entity(lake, name, url):
    ent = {
        "@type": "Reservoir" if name.endswith("Reservoir") else "LakeBodyOfWater",
        "name": name,
        "url": url,
    }
    desc = (FACTS.get(lake) or {}).get("description")
    if desc:
        ent["description"] = desc
    coords = lake_coords(lake)
    if coords:
        ent["geo"] = {"@type": "GeoCoordinates", "latitude": coords[0], "longitude": coords[1]}
    ent["containedInPlace"] = {"@type": "State", "name": "Ohio"}
    same = official_same_as(lake)
    if same:
        ent["sameAs"] = same if len(same) > 1 else same[0]
    return ent

def jsonld(lake, name, url, title):
    F = FACTS[lake]
    page = {
        "@context": "https://schema.org", "@type": "WebPage", "@id": url + "#webpage", "url": url, "name": title,
        "isPartOf": {"@id": WEBSITE_ID},
        "about": lake_entity(lake, name, url),
        "dateModified": LASTMODS.get(lake + "/index.html") or F["checked"], "inLanguage": "en-US", "breadcrumb": {"@id": url + "#breadcrumb"},
    }
    # Home (the water picker) > this water: the same trail the header's Pick your water link gives
    crumbs = {"@context": "https://schema.org", "@type": "BreadcrumbList", "@id": url + "#breadcrumb", "itemListElement": [
        {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE},
        {"@type": "ListItem", "position": 2, "name": name, "item": url}]}
    items = [page, crumbs]
    body = json.dumps(items, ensure_ascii=False)
    return ('  <!-- nb:jsonld (tools/build-lake-pages.py) -->\n'
            f'  <script type="application/ld+json">\n  {body}\n  </script>\n'
            '  <!-- /nb:jsonld -->')


# Linking (review S1, V5): species pages and nearby waters, generated from js/lakes.js (species lists, regions, order),
# stocking.html (which waters have ODNR stocking rows), data/docks.json, data/drawdowns.json (MWCD schedule rows),
# data/quick-facts.json (sourced night lines, the same rows night.html lists), and rules.html (waters already listed
# with a lake-specific change: bass table rows and Hoover's crappie paragraph),
# so a new water picks them up on its build.
SPECIES_NAMES = dict(re.findall(r'"([a-z-]+)": "([^"]+)"', re.search(r"var SPECIES = \{(.*?)\};", LAKES_JS, re.S).group(1)))
SPECIES_PAGES = {p.stem for p in (root / "species").glob("*.html") if p.stem != "index"}
REGION_NAME = {r["id"]: r["name"] for r in REG["regions"]}


def _stocked():
    """Waters whose block in stocking.html#stocked has at least one table row (ODNR stocking records)."""
    s = (root / "stocking.html").read_text()
    i = s.find('id="stocked"')
    if i < 0:
        return set()
    sec = s[i:s.find("</section>", i)]
    out = set()
    for ids, body in re.findall(r'<div data-for="([^"]+)"(.*?)(?=<div data-for=|\Z)', sec, re.S):
        if "<tr" in body:
            out.update(ids.split())
    return out


STOCKED = _stocked()
DOCKS = set(json.loads((root / "data" / "docks.json").read_text()).get("lakes", {}))
# Schedule rows only, not not_listed (Beach City is named on the drawdown page as not on MWCD's table).
DRAWDOWNS = {r["lake"] for r in json.loads((root / "data" / "drawdowns.json").read_text()).get("rows", [])}
# Sourced night lines only, not the "no night rule sourced yet" placeholder on night.html.
NIGHT = {lid for lid, f in FACTS.items() if f.get("night")}


def _rules_covered():
    """Waters rules.html already lists with a lake-specific change.

    Bass table rows, plus Hoover's crappie paragraph. Does not include waters only named as keeping a
    rule, and does not treat the statewide March 1, 2027 bass change as covering every lake.
    """
    text = (root / "rules.html").read_text()
    out = set()
    bass = re.search(r'<section id="bass".*?<tbody[^>]*>(.*?)</tbody>', text, re.S)
    if bass:
        for lake in re.findall(r'<a href="([a-z0-9-]+)/">', bass.group(1)):
            if lake in REG["lakes"]:
                out.add(lake)
    if re.search(r'<section id="crappie".*?<a href="hoover/">', text, re.S):
        if "hoover" in REG["lakes"]:
            out.add("hoover")
    return out


# Lake-specific items already on rules.html (bass table rows and Hoover's crappie paragraph).
RULES = _rules_covered()


def lake_species(lake):
    return [sp for sp in (REG["lakes"][lake].get("species") or []) if sp in SPECIES_PAGES]


def chips(items):
    return "".join(f'<li><a class="lake-chip" href="{href}">{t(label)}</a></li>' for href, label in items)



# Added species notes (D'Angelo: fish people fish for, in the lake, 1990 or later, not on the ODNR list).
# Pattern follows the Hoover bowfin note. MWCD rows say "MWCD lists".
def _note(text, href, label):
    return f'      <p class="meta lake-links-note">{text} <a href="{href}" target="_blank" rel="noopener">{label}</a></p>'

_MWCD = "https://www.mwcd.org/wp-content/uploads/2023/08/2017-Annual-Report-of-Operations.pdf"
# 2026 Ohio Sport Fish Consumption Advisory (ODH, updated May 2026). Its table is the 2025 advisory list.
_ODH_ADV = "https://odh.ohio.gov/wps/wcm/connect/gov/cd619fce-6bcb-4e15-9bf4-8d4d50e4155f/BEHRP-FC-Advisory-Booklet-2026-12042026-ADA.pdf?MOD=AJPERES&amp;CONVERT_TO=url&amp;CACHEID=ROOTWORKSPACE.Z18_JQGCH4S04P41206HNUKVF31000-cd619fce-6bcb-4e15-9bf4-8d4d50e4155f-q9m3o4v"
_ODH_LABEL = "Ohio fish consumption advisory"

def _adv(text):
    return _note(text, _ODH_ADV, _ODH_LABEL)

ADDED_SPECIES_NOTES = {
    "alum": [
        _note("Brown bullheads aren&rsquo;t listed on ODNR&rsquo;s Alum Creek Lake page, but a 1996 Ohio State University Museum record shows brown bullheads in Alum Creek Lake (OSUM 78560).", "https://www.gbif.org/occurrence/868429146", "Museum record"),
        _note("Rock bass aren&rsquo;t listed on ODNR&rsquo;s Alum Creek Lake page, but a 1996 Ohio State University Museum record shows rock bass in Alum Creek Lake (OSUM 78537).", "https://www.gbif.org/occurrence/868429177", "Museum record"),
        _note("Warmouth aren&rsquo;t listed on ODNR&rsquo;s Alum Creek Lake page, but a 1996 Ohio State University Museum record shows warmouth in Alum Creek Lake (OSUM 78535).", "https://www.gbif.org/occurrence/868429145", "Museum record"),
    ],
    "buckeye": [
        _note("Common carp aren&rsquo;t listed on ODNR&rsquo;s Buckeye Lake page, but a 2004 Ohio State University Museum record shows common carp in Buckeye Lake (OSUMU 590137).", "https://www.gbif.org/occurrence/1800553798", "Museum record"),
        _note("Redear sunfish aren&rsquo;t listed on ODNR&rsquo;s Buckeye Lake page, but a 2004 Ohio State University Museum record shows redear sunfish in Buckeye Lake (OSUM 101876).", "https://www.gbif.org/occurrence/868360440", "Museum record"),
        _note("Smallmouth bass aren&rsquo;t listed on ODNR&rsquo;s Buckeye Lake page, but a 2004 Ohio State University Museum record shows smallmouth bass in Buckeye Lake (OSUM 101868).", "https://www.gbif.org/occurrence/868360620", "Museum record"),
    ],
    "seneca": [
        _note("Flathead catfish aren&rsquo;t listed on ODNR&rsquo;s Seneca Lake page, but MWCD lists flathead catfish at Seneca Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
        _note("Bullheads aren&rsquo;t listed on ODNR&rsquo;s Seneca Lake page, but MWCD lists bullheads at Seneca Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
        _note("Channel catfish aren&rsquo;t listed on ODNR&rsquo;s Seneca Lake page, but MWCD lists channel catfish at Seneca Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
    ],
    "dillon": [
        _note("A 2008 USGS Nonindigenous Aquatic Species record shows common carp in Dillon Lake (NAS 1427834).", "https://nas.er.usgs.gov/queries/SpecimenViewer.aspx?SpecimenID=1427834", "USGS carp record"),
        _note("A 2008 USGS Nonindigenous Aquatic Species record shows grass carp in Dillon Lake (NAS 1427830).", "https://nas.er.usgs.gov/queries/SpecimenViewer.aspx?SpecimenID=1427830", "USGS grass carp record"),
    ],
    "saltfork": [
        _note("A 2008 USGS Nonindigenous Aquatic Species record shows redear sunfish in Salt Fork Lake (NAS 1427915).", "https://nas.er.usgs.gov/queries/SpecimenViewer.aspx?SpecimenID=1427915", "USGS redear record"),
    ],
    "pymatuning": [
        _note("A 2012 USGS Nonindigenous Aquatic Species record shows common carp in Pymatuning Lake (NAS 554481).", "https://nas.er.usgs.gov/queries/SpecimenViewer.aspx?SpecimenID=554481", "USGS carp record"),
    ],
    "leesville": [
        _note("MWCD lists northern pike at Leesville Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
        _note("MWCD lists bullheads at Leesville Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "eastfork": [
        _note("White perch aren&rsquo;t listed on ODNR&rsquo;s East Fork Lake page, but a 2007 Ohio State University Museum record shows white perch in East Fork Lake (OSUM 109345).", "https://www.gbif.org/occurrence/868368619", "Museum record"),
    ],
    "rockyfork": [
        _note("White perch aren&rsquo;t listed on ODNR&rsquo;s Rocky Fork Lake page, but a 1997 Ohio State University Museum record shows white perch in Rocky Fork Lake (OSUM 78974).", "https://www.gbif.org/occurrence/868429637", "Museum record"),
        _note("Black bullheads aren&rsquo;t listed on ODNR&rsquo;s Rocky Fork Lake page, but a 1999 Ohio State University Museum record shows black bullheads in Rocky Fork Lake (OSUM 89313).", "https://www.gbif.org/occurrence/868440972", "Museum record"),
    ],
    "portagelakes": [
        _note("A 2012 USGS Nonindigenous Aquatic Species record shows grass carp in North Reservoir, one of the Portage Lakes (NAS 1427817).", "https://nas.er.usgs.gov/queries/SpecimenViewer.aspx?SpecimenID=1427817", "USGS grass carp record"),
        _note("Redear sunfish aren&rsquo;t listed on ODNR&rsquo;s Portage Lakes page, but a 2012 Ohio State University Museum record shows redear sunfish in Turkeyfoot Lake, one of the Portage Lakes (OSUM 112725).", "https://www.gbif.org/occurrence/868372061", "Museum record"),
        _note("Warmouth aren&rsquo;t listed on ODNR&rsquo;s Portage Lakes page, but a 1992 Ohio State University Museum record shows warmouth in Turkeyfoot Lake, one of the Portage Lakes (OSUM 91441).", "https://www.gbif.org/occurrence/868443324", "Museum record"),
    ],
    "mogadore": [
        _note("A 2001 USGS Nonindigenous Aquatic Species record shows redear sunfish in Mogadore Reservoir (NAS 1427988).", "https://nas.er.usgs.gov/queries/SpecimenViewer.aspx?SpecimenID=1427988", "USGS redear record"),
    ],
    "tappan": [
        _note("MWCD lists flathead catfish at Tappan Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
        _note("MWCD lists bullheads at Tappan Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
    ],
    "piedmont": [
        _note("A 2008 USGS Nonindigenous Aquatic Species record shows common carp in Piedmont Lake (NAS 1427833).", "https://nas.er.usgs.gov/queries/SpecimenViewer.aspx?SpecimenID=1427833", "USGS carp record"),
        _note("Flathead catfish aren&rsquo;t listed on ODNR&rsquo;s Piedmont Lake page, but MWCD lists flathead catfish at Piedmont Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
        _note("Bullheads aren&rsquo;t listed on ODNR&rsquo;s Piedmont Lake page, but MWCD lists bullheads at Piedmont Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
        _note("Channel catfish aren&rsquo;t listed on ODNR&rsquo;s Piedmont Lake page, but MWCD lists channel catfish at Piedmont Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
        _note("Yellow perch aren&rsquo;t listed on ODNR&rsquo;s Piedmont Lake page, but MWCD lists yellow perch at Piedmont Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
    ],
    "clendening": [
        _note("MWCD lists flathead catfish at Clendening Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
        _note("MWCD lists bullheads at Clendening Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
        _note("MWCD lists smallmouth bass at Clendening Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
    ],
    "atwood": [
        _note("MWCD lists northern pike at Atwood Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
        _note("MWCD lists bullheads at Atwood Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "charlesmill": [
        _note("A 2009 USGS Nonindigenous Aquatic Species record shows common carp in Charles Mill Lake (NAS 1427898).", "https://nas.er.usgs.gov/queries/SpecimenViewer.aspx?SpecimenID=1427898", "USGS carp record"),
        _note("MWCD lists flathead catfish at Charles Mill Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
        _note("MWCD lists bullheads at Charles Mill Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
    ],
    "beachcity": [
        _note("MWCD lists channel catfish at Beach City Lake in its 2017 annual report.", _MWCD, "MWCD 2017 annual report"),
    ],
    "punderson": [
        _note("A 2012 USGS Nonindigenous Aquatic Species record shows common carp in Punderson Lake (NAS 1428037).", "https://nas.er.usgs.gov/queries/SpecimenViewer.aspx?SpecimenID=1428037", "USGS carp record"),
        _note("A 2011 Ohio State University Museum record shows warmouth in Punderson Lake (OSUM 111407).", "https://www.gbif.org/occurrence/868370474", "Museum record"),
    ],
    "hargus": [
        _note("A 1996 Ohio State University Museum record shows warmouth in Hargus Creek Lake (OSUM 89799).", "https://www.gbif.org/occurrence/868441509", "Museum record"),
    ],
    "jackson": [
        _note("A 2012 USGS Nonindigenous Aquatic Species record shows redear sunfish in Jackson Lake (NAS 1427916).", "https://nas.er.usgs.gov/queries/SpecimenViewer.aspx?SpecimenID=1427916", "USGS redear record"),
    ],
    "oshaughnessy": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "griggs": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "indian": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "delaware": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "deercreek": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "madison": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "knox": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "logan": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "berlin": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "milton": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "cjbrown": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "ladue": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists brown bullheads at this water."),
    ],
    "paintcreek": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "cowan": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "acton": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists channel catfish at this water."),
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "guilford": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "lakewhite": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "wolfrun": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists common carp at this water."),
    ],
    "findlayreservoirs": [
        _adv("Ohio&rsquo;s 2025 fish consumption advisory lists channel catfish for Findlay Reservoir #2."),
    ],
}

def lake_links(lake):
    """Lake home block: this water's species pages, the other waters in its picker region, stocking, docks, drawdowns, night access and rule changes."""
    c = REG["lakes"][lake]
    sp = lake_species(lake)
    region = c.get("region")
    sibs = [o for o in REG["order"] if o != lake and REG["lakes"][o].get("region") == region]
    parts = ['    <!-- nb:lake-links (tools/build-lake-pages.py) -->',
             '    <section class="bento-card lake-links" id="more-waters" aria-labelledby="more-waters-title">',
             '      <h2 id="more-waters-title">Species and more waters</h2>']
    if sp:
        parts += ['      <h3 class="lake-links-label">Species pages for this water</h3>',
                  f'      <ul class="lake-chips">{chips([("species/" + x, SPECIES_NAMES.get(x, x)) for x in sp])}</ul>']
    if lake == "hoover":
        # Bowfin note (D'Angelo, Dec 21 2026): not on ODNR's Hoover page, but a 2005 museum specimen is in the USGS NAS database.
        parts += ['      <p class="meta lake-links-note">Bowfin aren&rsquo;t listed on ODNR&rsquo;s Hoover page, but a 2005 museum specimen from Hoover Reservoir&rsquo;s Galena backwaters is in the USGS Nonindigenous Aquatic Species database (Ohio State University Museum OSUM 103663). '
                  '<a href="https://nas.er.usgs.gov/Queries/SpecimenViewer.aspx?SpecimenID=1340417" target="_blank" rel="noopener">USGS bowfin record</a></p>']
    notes = ADDED_SPECIES_NOTES.get(lake, [])
    if len(notes) > 3:
        parts += ['      <details class="how-to-read lake-links-more">',
                  '        <summary>More fish records</summary>',
                  '        <div class="how-to-read-body">']
        parts += ['  ' + n for n in notes]
        parts += ['        </div>', '      </details>']
    else:
        parts += notes
    if lake == "pleasanthill":
        parts.append('      <p class="meta lake-links-note">ODNR&rsquo;s Pleasant Hill Reservoir Fishing Area page lists freshwater drum. <a href="https://ohiodnr.gov/go-and-do/plan-a-visit/find-a-property/pleasant-hill-reservoir-fishing-area" target="_blank" rel="noopener">ODNR, Pleasant Hill Reservoir Fishing Area</a></p>')
    if sibs:
        parts += ['      <details class="how-to-read lake-links-more">',
                  f'        <summary>More waters in {t(REGION_NAME.get(region, region))}</summary>',
                  f'        <div class="how-to-read-body"><ul class="lake-chips">{chips([(registry.home(o), REG["lakes"][o]["name"]) for o in sibs])}</ul></div>',
                  '      </details>']
    also = []
    if lake in STOCKED:
        also.append(f'<a href="stocking?lake={lake}#stocked">Stocking records</a>')
    if lake in DOCKS:
        also.append(f'<a href="water?lake={lake}#docks">Dock season</a>')
    if lake in DRAWDOWNS:
        also.append(f'<a href="drawdown#{lake}">Winter drawdowns</a>')
    if lake in NIGHT:
        also.append(f'<a href="night#{lake}">Night access</a>')
    if lake in RULES:
        also.append(f'<a href="rules#{lake}">Rule changes</a>')
    also.append('<a href="./?pick">All waters</a>')
    parts += [f'      <p class="meta lake-links-also">{" &middot; ".join(also)}</p>',
              '    </section>',
              '    <!-- /nb:lake-links -->']
    return "\n".join(parts)


def species_lakes(sp, name):
    """Species page block: every lake home whose js/lakes.js species list has this fish, grouped by picker region."""
    lakes = [o for o in REG["order"] if sp in (REG["lakes"][o].get("species") or [])]
    parts = ['    <!-- nb:species-lakes (tools/build-lake-pages.py) -->',
             '    <section id="waters" class="species-section species-waters">',
             '      <h2>Waters with this fish</h2>']
    if not lakes:
        parts += ['      <p>No water on this site lists it yet. A water is listed only when an ODNR source shows the fish there.</p>']
    else:
        parts += ['      <p class="meta">Lake homes on this site that list it, from ODNR sources. Open a region.</p>']
        for r in REG["regions"]:
            ls = [o for o in lakes if REG["lakes"][o].get("region") == r["id"]]
            if not ls:
                continue
            parts += ['      <details class="how-to-read species-waters-region">',
                      f'        <summary>{t(r["name"])}</summary>',
                      f'        <div class="how-to-read-body"><ul class="lake-chips">{chips([("../" + registry.home(o), REG["lakes"][o]["name"]) for o in ls])}</ul></div>',
                      '      </details>']
    parts += ['    </section>', '    <!-- /nb:species-lakes -->']
    return "\n".join(parts)


def fill(h, lake, name, url, title):
    h = sub1(r"[ \t]*<!-- nb:quick-facts.*?<!-- /nb:quick-facts -->", lambda m: quick_facts(lake), h, re.S)
    h = sub1(r"[ \t]*<!-- nb:lake-links.*?<!-- /nb:lake-links -->", lambda m: lake_links(lake), h, re.S)
    h = sub1(r"[ \t]*<!-- nb:night-rules.*?<!-- /nb:night-rules -->", lambda m: night_chip(lake), h, re.S)
    h = sub1(r"[ \t]*<!-- nb:jsonld.*?<!-- /nb:jsonld -->", lambda m: jsonld(lake, name, url, title), h, re.S)
    return h


# Hoover's pool snapshot lines: hoover/index.html (where the USGS snapshot routine writes) -> the template
SNAP = [r'^[ \t]*<p class="pool-lead" id="correction-line">.*$', r'^[ \t]*Checked: <time datetime=.*$',
        r'^[ \t]*<span class="value" id="water-temp">.*$']
_hv = root / "hoover" / "index.html"
if _hv.exists():
    _old = _hv.read_text()
    for pat in SNAP:
        o = re.search(pat, _old, re.M); m = re.search(pat, src, re.M)
        if o and m and o.group(0) != m.group(0):
            src = src[:m.start()] + o.group(0) + src[m.end():]

# the template's own Quick facts and JSON-LD: Hoover's, so it reads like the page it becomes
new_src = fill(src, "hoover", "Hoover Reservoir", SITE + "hoover/", LAKES["hoover"]["title"])
# and its glance strip, baked from Hoover's own pool card lines (tools/glance_bake.py)
new_src = glance_bake.bake(new_src, REG["lakes"]["hoover"].get("pool") or {}, (REG["lakes"]["hoover"].get("nws") or {}).get("page"), card=False, sun=kept_sunset("hoover", TEMPLATE.read_text()))
if new_src != TEMPLATE.read_text():
    TEMPLATE.write_text(new_src)
    print("wrote tools/lake-home.html (Hoover quick facts, JSON-LD, snapshot lines)")
src = new_src
TEMPLATE_NOTE = re.compile(r"<!-- Template for every lake home.*?-->\n", re.S)
src = TEMPLATE_NOTE.sub("", src, count=1)
# the template's own noindex (it is copied to live with the tools, but is not a page); never on the lake homes
src = re.sub(r'[ \t]*<meta name="robots" content="noindex" data-nb-template>\n', "", src, count=1)

# share tags (og:* and twitter:*) exactly as tools/build-meta.py writes them, the ?v= stamps from sw.js VERSION
# (as tools/stamp-version.py writes them) and the What's new data-updates date from the site root, so running this
# script alone never regresses a lake home's own twitter: tags, stamps or New dot
_bm = importlib.util.spec_from_file_location("build_meta", pathlib.Path(__file__).with_name("build-meta.py"))
build_meta = importlib.util.module_from_spec(_bm); _bm.loader.exec_module(build_meta)
_ver = re.search(r'var VERSION = "([^"]+)"', (root / "sw.js").read_text())
STAMP_RE = re.compile(r'((?:src|href)=")((?:\.\./|/night-bite-preview/|/)?(?:css/[\w.-]+\.css|js/[\w.-]+\.js))(?:\?v=[^"]*)?(")')
_upd = re.search(r'<a href="(?:\.\./|/night-bite-preview/|/)?updates" data-updates="([^"]*)"', (root / "index.html").read_text())
UPD_RE = re.compile(r'(<a href="(?:\.\./|/night-bite-preview/|/)?updates")(?: data-updates="[^"]*")?')


def finish(rel, h):
    h, err = build_meta.share(rel, h)
    if err:
        sys.exit("build-lake-pages: " + err)
    if _ver:
        h = STAMP_RE.sub(lambda x: x.group(1) + x.group(2) + "?v=" + _ver.group(1) + x.group(3), h)
    if _upd:
        h = UPD_RE.sub(lambda m: f'{m.group(1)} data-updates="{_upd.group(1)}"', h)
    return h


# sitemap.xml <lastmod>: today (ET) for every page whose content changed on this build (version stamps ignored)
LASTMOD = set()


def unstamped(text):
    # version stamps (?v=v54-2026-12-03) and content-hash stamps on fonts and images (?v=1255b9427df4) are not content:
    # this build writes pages before stamp-assets.py puts the content hashes back, so counting them would date every
    # lake home's sitemap <lastmod> today on every build
    text = re.sub(r"v\d+-\d{4}-\d\d-\d\d", "", text)
    return re.sub(r"\?v=[0-9a-f]{12}(?![0-9a-zA-Z-])", "", text)



# Pool card panel classes, decided at build time from the chart image and the lake's gauge:
#   pool-chart-1x     gauged waters draw the chart at 1x (96 px tall), so the panel's dotted grid uses the 1x tile
#   pool-chart-stack  on desktop (1000 px and up) the map beside its name and key gets about 194 px; a map drawn wider
#                     than that would shrink or crowd, so its name and key stay under the map
POOL_CARD_SIDE_MAX = 192   # widest drawn map that fits beside its caption (Salt Fork and Wellington, 192 px)


def pool_card_classes(h, lake):
    png = root / "assets" / f"{lake}-pool-chart.png"
    if not png.exists():
        return h
    b = png.read_bytes()
    nw = int.from_bytes(b[16:20], "big")
    gauged = bool((REG["lakes"].get(lake, {}).get("pool") or {}).get("src"))
    drawn = nw * (1 if gauged else 2)
    cls = "pool-chart" + (" pool-chart-1x" if gauged else "") + (" pool-chart-stack" if drawn > POOL_CARD_SIDE_MAX else "")
    return h.replace('<figure class="pool-chart">', f'<figure class="{cls}">', 1)

for lake, L in LAKES.items():
    url = SITE + lake + "/"
    h = src
    h = sub1(r'(<meta charset="utf-8">\n)', r'\1  <base href="../">\n', h)
    h = sub1(r'<meta name="nb-home" content="hoover">', f'<meta name="nb-home" content="{lake}">', h)
    h = sub1(r"<title>[^<]*</title>", f"<title>{L['title']}</title>", h)
    h = sub1(r'(<meta name="description" content=")[^"]*(")', r"\g<1>" + esc(L["desc"]) + r"\2", h)
    h = sub1(r'(<link rel="canonical" href=")[^"]*(")', r"\g<1>" + url + r"\2", h)
    h = sub1(r'(<meta property="og:title" content=")[^"]*(")', r"\g<1>" + esc(L["title"]) + r"\2", h)
    h = sub1(r'(<meta property="og:description" content=")[^"]*(")', r"\g<1>" + esc(L["desc"]) + r"\2", h)
    h = sub1(r'(<meta property="og:url" content=")[^"]*(")', r"\g<1>" + url + r"\2", h)
    # each lake shares with its own card (assets/og/og-<lake>.png: same art, the lake's name; no live data)
    h = sub1(r'(<meta property="og:image" content=")[^"]*(")', r"\g<1>" + SITE + f"assets/og/og-{lake}.png" + r"\2", h)
    h = sub1(r'(<meta property="og:image:alt" content=")[^"]*(")', r"\g<1>" + esc(f"The Night Bite: {L['name']} fishing hub, a pixel lantern over a moonlit tree line") + r"\2", h)
    h = fill(h, lake, L["name"], url, L["title"])
    # the map image alt names this lake (the template carries Hoover's)
    h = h.replace("Outline map of Hoover Reservoir with pins", f"Outline map of {L['name']} with pins", 1)
    # this lake's own snapshot in the pool card (not Hoover's) and the glance strip baked from it, so the first paint,
    # a page with JavaScript off and a page whose USGS or NWS calls fail all show a stamped reading, never "--"
    _c = REG["lakes"][lake]
    h = glance_bake.bake(h, _c.get("pool") or {}, (_c.get("nws") or {}).get("page"), card=lake != "hoover", sun=kept_sunset(lake, read_or_none(root / lake / "index.html")))
    # in-page links and Home links: with <base href="../"> they would otherwise point at the root page
    h = re.sub(r'href="#', f'href="{lake}/#', h)
    h = re.sub(r'href="\./"', f'href="{lake}/"', h)
    # lake names in place before first paint (js/lakes.js would fill the same text)
    for key in ("name", "short"):
        h = re.sub(r'(<span[^>]*data-lk="' + key + r'"[^>]*>)[^<]*(</span>)', r"\g<1>" + L[key] + r"\2", h)
    # only this lake's blocks and chart: the template carries every lake's; switching lakes is a page load
    h = lake_isolate.isolate(h, lake)
    # Pool card (pilot Dec 21 2026, all waters Dec 22 2026): Pool details starts collapsed on every water, so a rebuild
    # keeps it. The headline reading and its Checked line sit above the chart, outside Pool details.
    h = h.replace('<details class="how-to-read pool-more" id="pool-more" open>', '<details class="how-to-read pool-more" id="pool-more">', 1)
    h = pool_card_classes(h, lake)
    # S13: written dates in <time datetime> so js/i18n.js writes them with Intl in the picked language
    h = WRAP_DATES(h)
    h = h.replace("<!DOCTYPE html>\n", "<!DOCTYPE html>\n<!-- Built from tools/lake-home.html by tools/build-lake-pages.py. Do not edit by hand (except the three snapshot lines in hoover/index.html). -->\n", 1)
    h = finish(f"{lake}/index.html", h)
    out = root / lake / "index.html"
    out.parent.mkdir(exist_ok=True)
    if out.exists() and unstamped(out.read_text()) != unstamped(h):
        LASTMOD.add(url)
    out.write_text(h)
    print(f"wrote {out.relative_to(root)}")


# The site root (index.html) is the water picker: plain links to every lake home, grouped by region in the order of
# REGIONS in js/lakes.js (empty regions left out), and the site-wide JSON-LD (WebSite, Organization, WebPage).
# Written between markers, so a new lake in js/lakes.js shows up here with no edit to index.html.
def chart_img(lid, eager=False):
    """The picker tile's chart: assets/tiles/<id>.png (north up, no arrow; tools/build-tile-charts.py makes it from the
    pool card chart). Drawn at a whole-number scale (1x to 3x) that fits a 148px tall well, so pixels stay crisp."""
    src = f"assets/tiles/{lid}.png"
    f = root / src
    if not f.exists():
        return ""   # a new lake with no chart yet; tools/new-lake.py lists the missing tile
    b = f.read_bytes()
    w, h = int.from_bytes(b[16:20], "big"), int.from_bytes(b[20:24], "big")   # PNG IHDR
    k = max(1, min(3, 148 // h, 300 // w))
    lazy = "" if eager else ' loading="lazy"'
    return f'<img src="{src}" alt="" width="{w * k}" height="{h * k}"{lazy} decoding="async">'


EAGER_TILES = 4   # the first row on the widest layout loads at once; the rest load as they scroll into view


def picker_tile(lid):
    c = REG["lakes"][lid]
    pool = c.get("pool") or {}
    q = " ".join([c["name"], c["short"], c.get("area") or ""] + list(c.get("aliases") or [])).lower()
    gauge = ("Live level" + (" and temp" if pool.get("temp") else "")) if pool.get("src") else "No public gauge"
    # the area line only when it says more than the region heading above it (West central Ohio under Central Ohio)
    rname = next((r["name"] for r in REG["regions"] if r["id"] == c["region"]), "")
    area = (f'<span class="wp-area">{html.escape(c["area"], quote=False)}</span>'
            if c.get("area") and c["area"].lower() != rname.lower() else "")
    return (f'          <li class="wp-item"><a class="wp-tile" href="{registry.home(lid)}" data-water="{lid}" data-q="{esc(q)}">'
            f'<span class="wp-art" aria-hidden="true">{chart_img(lid, REG["order"].index(lid) < EAGER_TILES)}</span>'
            f'<span class="wp-head"><span class="wp-name">{html.escape(c["name"], quote=False)}</span>'
            f'{area}</span>'
            f'<span class="wp-gauge"{" data-live" if pool.get("src") else ""}>{gauge}</span></a></li>')


def water_picker():
    parts = []
    for rg in REG["regions"]:
        ids = [i for i in REG["order"] if REG["lakes"][i]["region"] == rg["id"]]
        if not ids:
            continue
        name = html.escape(rg["name"], quote=False)
        parts.append(f'      <section class="wp-region" id="region-{rg["id"]}" data-region="{rg["id"]}" aria-labelledby="wp-h-{rg["id"]}">\n'
                     f'        <h3 class="wp-region-title" id="wp-h-{rg["id"]}">{name}</h3>\n'
                     f'        <ul class="wp-grid">\n' + "\n".join(picker_tile(i) for i in ids) + '\n        </ul>\n      </section>')
    return ("      <!-- nb:water-picker (tools/build-lake-pages.py, from js/lakes.js) -->\n" + "\n".join(parts)
            + "\n      <!-- /nb:water-picker -->")


def picker_chips():
    chips = ['        <a class="wp-chip" href="#waters" data-chip="all">All waters</a>']
    for rg in REG["regions"]:
        if any(REG["lakes"][i]["region"] == rg["id"] for i in REG["order"]):
            chips.append(f'        <a class="wp-chip" href="#region-{rg["id"]}" data-chip="{rg["id"]}">'
                         f'{html.escape(rg["name"].replace(" Ohio", ""), quote=False)}</a>')
    return ("      <!-- nb:water-chips (tools/build-lake-pages.py, from js/lakes.js) -->\n" + "\n".join(chips)
            + "\n      <!-- /nb:water-chips -->")


def root_jsonld(title):
    checked = LASTMODS.get("index.html") or max((FACTS.get(i) or {}).get("checked", "") for i in REG["order"])
    data = [
        {"@context": "https://schema.org", "@type": "WebSite", "@id": WEBSITE_ID, "name": "The Night Bite",
         "alternateName": ["Night Bite OH", "The Night Bite Ohio", "nightbiteoh.com"], "url": SITE,
         "inLanguage": "en-US", "publisher": {"@id": ORG_ID}},
        {"@context": "https://schema.org", "@type": "Organization", "@id": ORG_ID, "name": "The Night Bite", "url": SITE,
         "logo": {"@type": "ImageObject", "url": SITE + "assets/icons/icon-512.png", "width": 512, "height": 512},
         "sameAs": ["https://www.facebook.com/profile.php?id=61596457070134", "https://www.instagram.com/nightbiteohio/", "https://x.com/NightBiteOH"]},
        {"@context": "https://schema.org", "@type": "WebPage", "@id": SITE + "#webpage", "url": SITE, "name": title,
         "isPartOf": {"@id": WEBSITE_ID}, "dateModified": checked or None, "inLanguage": "en-US"},
    ]
    if not checked:
        del data[2]["dateModified"]
    return ("  <!-- nb:jsonld (tools/build-lake-pages.py) -->\n  <script type=\"application/ld+json\">\n  "
            + json.dumps(data, ensure_ascii=False) + "\n  </script>\n  <!-- /nb:jsonld -->")


ROOT_PAGE = root / "index.html"
r = ROOT_PAGE.read_text()
if 'name="nb-root"' not in r:
    sys.exit("build-lake-pages: index.html is not the water picker (<meta name=\"nb-root\"> missing)")
r_title = html.unescape(re.search(r"<title>([^<]*)</title>", r).group(1))
new_r = sub1(r"[ \t]*<!-- nb:water-picker.*?<!-- /nb:water-picker -->", lambda m: water_picker(), r, re.S)
new_r = sub1(r"[ \t]*<!-- nb:water-chips.*?<!-- /nb:water-chips -->", lambda m: picker_chips(), new_r, re.S)
new_r = sub1(r"[ \t]*<!-- nb:jsonld.*?<!-- /nb:jsonld -->", lambda m: root_jsonld(r_title), new_r, re.S)
new_r = WRAP_DATES(new_r)
if new_r != r:
    if unstamped(new_r) != unstamped(r):
        LASTMOD.add(SITE)
    ROOT_PAGE.write_text(new_r)
    print("wrote index.html (water picker tiles and region chips, site JSON-LD)")

# species pages: the "Waters with this fish" block, between markers (first build puts it after the Notes section)
for sp_page in sorted((root / "species").glob("*.html")):
    if sp_page.stem == "index":
        continue
    s0 = sp_page.read_text()
    if "<!-- nb:stocked-only -->" in s0:
        continue   # species/trout.html: stocked fish on no water's species list, so no "Waters with this fish" block
    sp_name = SPECIES_NAMES.get(sp_page.stem, sp_page.stem)
    blk = species_lakes(sp_page.stem, sp_name)
    if "<!-- nb:species-lakes" in s0:
        s1 = sub1(r"[ \t]*<!-- nb:species-lakes.*?<!-- /nb:species-lakes -->", lambda m: blk, s0, re.S)
    else:
        m = re.search(r'\n    <div class="card-grid cols-2">', s0)
        if not m:
            sys.exit(f"build-lake-pages: {sp_page.relative_to(root)} has no card grid to put the waters block before")
        s1 = s0[:m.start()] + "\n" + blk + "\n" + s0[m.start():]
    if s1 != s0:
        if unstamped(s1) != unstamped(s0):
            LASTMOD.add(SITE + "species/" + sp_page.stem)
        sp_page.write_text(s1)
        print(f"wrote {sp_page.relative_to(root)} (waters with this fish)")

if LASTMOD:
    import zoneinfo
    today = datetime.datetime.now(zoneinfo.ZoneInfo("America/New_York")).date().isoformat()
    SM = root / "sitemap.xml"
    sm = SM.read_text()
    for u in sorted(LASTMOD):
        sm = re.sub(r"(<loc>" + re.escape(u) + r"</loc>\s*<lastmod>)[^<]*(</lastmod>)", r"\g<1>" + today + r"\2", sm)
    if sm != SM.read_text():
        SM.write_text(sm)
        print(f"sitemap.xml: lastmod {today} for {len(LASTMOD)} changed page(s)")


# Every water needs its own pool-card sizing rule, or the chart falls back to 286x96 and stretches.
# Add any missing rules before the pages are checked.
import subprocess as _pool_css_subprocess
_pool_css_subprocess.run([sys.executable, str(pathlib.Path(__file__).resolve().parent / "pool-chart-css.py")], check=True)
