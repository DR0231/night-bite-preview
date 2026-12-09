# The Night Bite tools

Run everything from the repo root of the preview checkout. Python 3.10 or newer and Node 24 with Playwright (Chrome) are needed.
Setup on a fresh clone: `pip install -r tools/requirements.txt` (bs4, lxml, Pillow, shapely) and `cd tools && npm install && npx playwright-core install chromium`.
The browser checks find Playwright through `tools/playwright-path.cjs`: the `PLAYWRIGHT_CORE` environment variable first, then `node_modules`, then the box's pnpm copy.
Every browser run loads `tools/no-analytics.cjs`, so no test visit is counted on Cloudflare Web Analytics or the visits counter.

The scripts read their lists from the site itself, so a new lake or page needs no edit here:

* lakes: `js/lakes.js` (LAKES, ORDER, REGIONS) and `data/quick-facts.json` (lake page title, description, Quick facts)
* pages: `sitemap.xml`

`tools/registry.cjs` (Node) and `tools/registry.py` (Python) are the one place that reads them. Try `node tools/registry.cjs`.

Data rule: no invented data. Sources are USGS, the Army Corps, ODNR, NWS, MWCD and official city, park and marina pages.
A Google Maps listing is used only for bait shops.

## Everyday

| Script | What it does |
| --- | --- |
| `python3 tools/check-all.py` | Builds, then runs every check on the changed lakes plus hoover. Writes one log and exits 1 only on a failure that is not in `tools/known-failures.json` |
| `node tools/sweep.cjs` | Opens every sitemap page at 390, 820 and 1280 px. Checks status, console, links, title, h1, meta, canonical and alt text |
| `python3 tools/new-lake.py` | Adds a new lake to the registry, Quick facts, sitemap and Bait nearby, runs the builds, and prints a checklist of everything still unsourced |
| `python3 tools/promote.py` | Copies the preview to live. **Dry run by default** |

### check-all.py

```
python3 tools/check-all.py                         # preview: build here, check https://dr0231.github.io/night-bite-preview/
python3 tools/check-all.py --target local          # build, serve this checkout on 127.0.0.1 (tools/serve.py), check it
python3 tools/check-all.py --target live           # read-only: no build; checks nightbiteoh.com and /workspace/the-night-bite
python3 tools/check-all.py --target local --only check-meta,check-radius,check-docks    # static checks, about 20 s
python3 tools/check-all.py --target local --lakes dow --shots --log /workspace/nb-checks/dow/check-all.log
python3 tools/check-all.py --target local --all-lakes             # explicit full run: groups of 5, resumable
python3 tools/check-all.py --target local --all-lakes --group 3   # one group only, one short step at a time
```

**Lake scope.** check-waters, check-glance, check-glance-fallback and check-bait never cover every lake by accident:

* `--lakes a,b` checks exactly those lakes.
* With no `--lakes`, the run checks the lakes whose files differ from `origin/main` (`git diff`, plus uncommitted and untracked files; `--base-ref` changes the ref) plus `hoover` as the reference, and prints what it chose. A file counts for a lake when its folder or file name is the lake id (`dow/index.html`, `assets/tiles/dow.png`, `assets/dow-chart.png`). Shared files (css, js, data) are listed in the printed scope too, since they can touch every lake. Add `--lakes` or use `--all-lakes` when that matters.
* `--all-lakes` is the only way to check every lake. It builds once, then runs a `site` group (static checks and the sweep) and lake groups of `--group-size` (default 5), each as its own `check-all --no-build --lakes ...`. Each group writes `group-<n>.json` and its log under `--state-dir` (default `/workspace/nb-checks/all-lakes-<target>/`). Rerunning the same command skips groups that passed, so an interrupted run resumes. `--group <n|site>` runs one group, `--fresh` starts over.
* Start each run in the background and wait on it no more than about 5 minutes at a time. One lake group takes about 4 to 5 minutes.
* `node tools/registry.cjs --changed [REF]` prints the changed lakes and files on their own.

* Checks: check-meta, check-radius, check-docks (report only), check-hours, check-ramp-names, check-copy, check-lake-isolation, check-glance-bake, check-glance-bake-args, check-build-idempotent, check-precache-refs, check-glance, check-glance-fallback, check-live-readings, check-sw-deploys, check-bait, check-waters (the lake scope above), check-picker-flow, check-a11y-settings, check-log-io, check-log-store, check-log-import, check-log-trash, check-log-tabs, check-log-backup, check-trip-queue, check-night-rules, check-i18n, check-manifest, check-i18n-browser and sweep.
* `--skip` leaves checks out.
* A scoped run takes a few minutes. A full `--all-lakes` run takes over 30 minutes across 62 waters, which is why it is split into groups.
* Known failures go in `tools/known-failures.json` as `{check, match, target?, why}`. Add an entry only for a failure you have looked at and accepted. Then remove it once the failure is fixed.

### sweep.cjs

```
node tools/sweep.cjs                                         # the preview, every sitemap page, links checked
node tools/sweep.cjs --base https://nightbiteoh.com/         # live (read-only)
node tools/sweep.cjs --pages water,alum/ --no-links
node tools/sweep.cjs --shots                                 # also screenshot pages changed since HEAD~1
node tools/sweep.cjs --shots water,species/saugeye --out /workspace/nb-checks/my-sweep
```

* Output is `sweep.log` with PASS, FAIL and NOTE lines, plus screenshots, in `--out`. The default is `/workspace/nb-checks/sweep-<time>`.
* Outside links that answered 200 are cached for 7 days in `/workspace/nb-checks/link-cache.json`.
* Each tab starts with no remembered lake.
* Exit codes: 0 means everything passed, 1 means at least one FAIL, 2 means the sweep crashed.

### biting-split.py

```
python3 tools/biting-split.py            # write js/biting/<id>.js from the combined sources
python3 tools/biting-split.py --check    # change nothing; exit 1 if any file is stale, missing, extra or differs in value
```

* Edit `.github/build-inputs/biting-data.js` (Hoover) and `.github/build-inputs/biting-data-lakes.js` (every other lake), never `js/biting/`. They live under `.github/` because GitHub Pages never publishes that folder, so the combined files are build inputs, not site files.
* Each lake gets one compact file with only its own set, under the same variable name. `js/lakes.js` loads it on
  demand (`NightBiteLakes.biting(id)`); pages that show biting data mark their `js/lakes.js` tag `data-biting` so the
  load starts in `<head>`.
* `stamp-version.py` runs it before `sw-precache.py`, which precaches each file with its lake home. The static gate
  runs `--check`, which evaluates the sources and every output file with node and compares them value by value.

### new-lake.py

```
python3 tools/new-lake.py --from lake.json --dry-run      # what it would write
python3 tools/new-lake.py --from lake.json                # write, build, print the checklist
python3 tools/new-lake.py --remove <slug> --yes           # undo a scaffold
```

* See `tools/new-lake.example.json` for the entry format, and `--help` for every field.
* A fact without an official source is left out, never guessed.
* NWS forecast grid, station and alert zones come from api.weather.gov.
* After it runs, work through the checklist, then run `check-all.py --target local --lakes <slug>`.
* Never commit a test lake.

### promote.py: preview to live

**Real mode is only used after D'Angelo has said "push" in chat for this promotion.** Until then, run the dry run and report what it shows.

```
python3 tools/promote.py                                     # DRY RUN: lists what would change on live, writes nothing
python3 tools/promote.py --whats-new entry.json --show-diff  # dry run including the What's new entry, with diffs
# only after "push" in chat:
python3 tools/promote.py --live --confirm-push --whats-new entry.json            # write the live working tree
python3 tools/promote.py --live --confirm-push --whats-new entry.json --commit --push
```

* Files: whatever changed in the preview since the range named in live's last "Promote preview A..B" commit (override with `--base`).
* Live keeps its own privacy page, What's new data, CNAME, robots.txt, IndexNow key, Google verification file and Whisperwood.
* Every promotion requires a new What's new entry (or `--small-fix`) and a newer sw.js VERSION, and runs
  `sw-precache.py` on the live tree after the builds. The default VERSION is the next vN with today's date.
* Nothing is committed without `--commit`, and nothing is pushed without `--push`. The push runs `git pull --rebase` first and never force-pushes.
* After a push it prints the IndexNow command, `python3 tools/indexnow.py --since HEAD~1 --send`, for you to run once nightbiteoh.com serves the new pages.
* To rehearse, copy the live checkout and run against the copy: `--live --confirm-push --live-dir /tmp/live-copy`.

## Builds

The builds and their order are `BUILDS` in `tools/check-all.py`; check-all, new-lake and promote run them. Each build's docstring says what it writes and whether it has a `--check`.

## Picker tile charts (`build-tile-charts.py`)

```
python3 tools/build-tile-charts.py                 # every lake in js/lakes.js
python3 tools/build-tile-charts.py --lake seneca   # one lake (repeat --lake for more)
python3 tools/build-tile-charts.py --check         # change nothing; exit 1 if a tile or sw.js would change
```

* Makes `assets/tiles/<id>.png` from the pool card chart `assets/<id>-chart.png`: the north arrow taken out, and charts drawn north-left turned north up, so every tile on the root picker faces the same way. The pool card charts are never changed.
* Keeps exactly one `"assets/tiles/<id>.png"` line per tile in sw.js `PRECACHE`, and a full run drops tiles of lakes no longer in js/lakes.js.
* Idempotent: files are written only when their bytes would change. Needs Pillow to draw; without it the committed tiles stay as they are.
* Runs on its own inside `build-lake-pages.py` (so check-all, promote and every build keep tiles in step), and `new-lake.py` runs it with `--lake <slug>`. A new lake gets its tile on the first build after its chart is added. A chart needs the standard arrow in its top left corner; the script stops if it can't find one.

## One lake per lake home (`lake_isolate.py`, `check-lake-isolation.py`)

* `tools/lake-home.html` carries every lake's lake-only blocks (`data-for="<id>"` or a list of ids), every pool chart
  `<img>` and every map data script. `build-lake-pages.py` runs `lake_isolate.isolate()` on each built page, so
  `<id>/index.html` keeps only its own blocks (rewritten to `data-for="<id>"`), its own chart and its own
  `js/lake-map-data-<id>.js` (Hoover: `js/hoover-map-data.js`), and gets `<html data-lake="<id>">` so a page with
  JavaScript off shows its own lake. Switching lakes is a page load to that lake's home page, so nothing is lost.
  Shared pages (water, gear, stocking, species) still carry every lake and switch in place.
* A new lake needs its blocks and chart in `tools/lake-home.html` as before; the build does the rest.
* `python3 tools/check-lake-isolation.py [--lakes a,b]` (static, under a second; check-all runs it for the lake scope)
  fails on another lake's block, chart or map data script on a lake home, a missing or doubled own chart, a missing
  `data-lake`, or a lake with no chart in the template.
* `build-lake-pages.py` also sets `<lastmod>` in sitemap.xml to today (ET) for each lake home, and the root, whose
  content changed on that build (version stamps ignored), and gives picker tiles after the first row `loading="lazy"`.
* `check-meta.py` errors when two indexable pages share a `<title>`, meta description or first `<h1>`.

## Picker flow (`check-picker-flow.cjs`)

* `node tools/check-picker-flow.cjs <base> [out]` (about 1 minute; check-all runs it as `check-picker-flow`): the root
  picker (first visit, search by name and town, empty state, region chip, Enter, return visit, `?pick` with Last picked,
  tiles, Just browsing saves nothing, shared lake link, lazy tiles, plain links with JavaScript off), then switching
  lakes from the header pill at 390 and 1280 px (each switch lands on the lake's own address with only its own chart
  and blocks, and saves it), and a lake home with JavaScript off showing its own lake. Analytics blocked.

## Display settings (`a11y-inject.py`, `check-a11y-settings.cjs`)

- `js/a11y-boot.js` loads sync in every `<head>` (before the stylesheet; the CSP forbids inline script) and sets
  `data-text` (sm, lg, xl), `data-font` (readable), `data-motion` (reduce), `data-contrast` (more) on `<html>` from
  localStorage `nb-a11y`, so nothing flashes. Large and XL turn readable text on. `data-light` (red) is red light: only the palette tokens
  change (including the `--*-rgb` triplets used for tints), pictures get `--red-filter`, the lantern keeps its art, the
  phone toolbar color goes black, and the share card reads the same tokens.
- `js/a11y.js` (defer) builds the Display panel (a native `<dialog>`) on first open from any `[data-a11y-open]` button:
  one in the More menu, one in the footer nav. The buttons stay hidden without JavaScript.
- `python3 tools/a11y-inject.py` adds the head script, the panel script and both buttons to every page and to
  `tools/lake-home.html`. Idempotent; run it after adding a hand-written page. whisperwood* is skipped.
- `node tools/check-a11y-settings.cjs <base> [outDir] [pages]` (in check-all): each size, readable text, less motion
  and high contrast apply, persist after a reload, are on `<html>` before first paint, no sideways scroll at XL, the
  header still fits, Reset clears it, and no JS means no Display button. Red light at 390: red text on true black (no
  text color or share-card pixel with green or blue above 96), pictures filtered, lantern not, persists before paint. Pages default to `,hoover/,species/`.

## Other checks and helpers

* `check-copy.py` (static, in check-all and CI): the copy rules check-waters.cjs checks in the browser, on every public page's text, title, description and alt text: no spaced dashes, no county names, "Buckeye" only as Buckeye Lake (or Buckeye Trail/State), no Dockside. `Visit Fairfield County` is allowed as a credited name.
* `check-meta.py`, `check-radius.py`, `check-docks.py`, `check-glance.cjs`, `check-bait.cjs` and `check-waters.cjs` are each also runnable alone. Run alone, `check-waters.cjs [BASE] [OUT]` with no lake ids checks the changed lakes plus hoover and prints them; `--all-lakes [--group N] [--fresh]` runs every lake in groups of 5 with a `group-N.json` per group in OUT, resuming on rerun. `check-glance.cjs`, `check-glance-fallback.cjs` and `check-bait.cjs` take `NB_LAKES=a,b` (check-all sets it). `NB_ROOT=DIR` points the static checks at another checkout.
* `serve.py --root DIR --port 8642` serves a checkout like GitHub Pages does (clean URLs, a 301 to add the trailing slash, and 404.html for missing pages).
* `indexnow.py` is for live only, after a push.
* `nav-labels.py` gives each header nav link one label, so page text reads "Species", "Water" and "Whisperwood Vale" once (the old full + short spans read "SpeciesSpecies", "WaterLake"). On phones the Water link still shows "Lake" from `data-short` through CSS. `--check` changes nothing and exits 1 if a page has the old spans; check-meta reports the same as an error. whisperwood.html is never touched.
* `nav-desk-more.py [--check]` marks each header nav (classes `nav-ww` and `nav-more-desk`) so on wide screens (901px and up) Whisperwood Vale sits in the More menu, with Display; Log, About and What's new stay in the row. Phones are unchanged. check-meta errors on an unmarked nav. whisperwood.html is never touched.

## Tonight at a glance: baked strip and its fallback check

* `glance_bake.py` bakes the "Tonight at a glance" strip into every lake home from that page's own pool card (level,
  water temp, the Checked `<time>`), and writes each non-Hoover lake's own snapshot (js/lakes.js `pool.snapshot`) into
  its pool card's static lines. `build-lake-pages.py` calls it, so a normal build keeps them in step. With JavaScript
  off, or USGS and NWS blocked, the page still shows the stamped reading with its date and time, "Needs forecast"
  for the bite, "Check NWS" for wind and "No gauge" (linked to the pool card note) where a lake has no public gauge.
  js/glance.js turns the stamp into "last updated X hours ago" and swaps in live values when they arrive.
* After the weekly USGS snapshot routine edits Hoover's three snapshot lines, rebake the strip from them:
  `python3 tools/glance_bake.py hoover/index.html` (or run the normal build). `python3 tools/glance_bake.py --check`
  exits 1 if any lake home's strip is out of step with its pool card. It runs in the GitHub gate and in check-all
  (as check-glance-bake).
* Write mode needs a named page or `--all`. With no page and no `--all`, `glance_bake.py` refuses and exits 2, so a
  bare run can never rebake every lake home by accident (on Dec 7, 2026 a bare run moved 61 lake homes' dated sunset
  from Dec 3 to Dec 7). `--all` rebakes every lake home. `--check` with no page still checks every lake home and
  changes nothing. The only flags are `--check` and `--all`; any other flag, such as `--lakes`, is rejected with
  exit 2 and the usage. `tools/check-glance-bake-args.py` tests this in a temp copy (check-glance-bake-args in
  check-all and in the GitHub gate).
* `tools/build-lake-pages.py` (run by check-all, new-lake and every promote) keeps the sunset date already stamped in
  each lake home's sunset cell, and its sitemap `<lastmod>` compare ignores version and content-hash `?v=` stamps, so a
  plain build never moves every lake home's dated sunset or lastmod to today. `tools/check-build-idempotent.py` runs the
  build order on a temp copy with the clock 3 days ahead and fails if a sunset date or lastmod moved (check-all and the
  GitHub gate).
* `check-glance-fallback.cjs [BASE] [OUT] [--lakes a,b]` loads each lake home with USGS, the Corps and NWS blocked
  and again with JavaScript off, at 320 and 430 px, and fails on any "--", "Loading", "unavailable" or
  "NWS not available" in the strip, a gauge lake without a visible timestamp, a missing "No gauge" state, clipped
  text or sideways scroll. Default lakes hoover,alum,knox,pymatuning (USGS, Corps, no gauge, stale gauge). Then it
  opens water.html?lake=<id> with the gauges blocked: Griggs and Indian Lake must show their own snapshot water temp
  with its time, and no lake may keep Hoover's baked temp.

## Live readings never shown stale (`check-live-readings.cjs`, Nov. 12, 2026)

The rule: a gauge reading older than 6 hours is never tagged, labelled or shared as live (js/usgs.js shows the newest
one plainly, with its time, as `data-source="old"`); the pool card is tagged live only when the level itself
refreshed; only a fresh lake surface temp reaches the bite rating, and js/conditions.js drops it after 3 hours; a saved
reading is shown as saved, never shared, and dropped when it came from another gauge; a slow older answer never
replaces a newer one; the share image prints the reading's own time; nothing fetches in a hidden tab.

* `node tools/check-live-readings.cjs [BASE] [OUT]` loads Hoover's home with fake USGS answers (Playwright routes;
  nothing real is asked of USGS or the Corps) and checks each case: fresh, 9 days old, an old temp beside a fresh
  level, a temp alone, a saved reading, a saved reading from another gauge, a 4 hour old temp, a slow older answer, an
  old 7 day chart, a hidden tab, an expired alert, and Glance wind after a failed NWS refresh (real weather.gov for the
  first load; skipped when it can't be reached). About 1 minute. It runs in the GitHub gate against tools/serve.py.
* `python3 tools/check-precache-refs.py [--lakes a,b]` fails when a lake home, tools/lake-home.html or offline.html
  loads a script, stylesheet or first-paint image that sw.js PRECACHE doesn't list (static; in the gate and check-all).
* `check-lake-isolation.py` also fails when a gauged lake has no `pool.snapshot` (water.html would keep Hoover's line).

## Deploys never mix (`check-sw-deploys.cjs`, Nov. 16, 2026)

The rule: a page never shows one deploy's HTML with another deploy's styles or scripts, on a slow connection, offline
or across an update, and the kill switch leaves no `nb-` cache behind (SERVICE-WORKER.md, "Deploys never mix" and
"Kill switch").

* `node tools/check-sw-deploys.cjs [OUT] [--legacy DIR] [--code DIR] [--only a,b] [--expect-fail]` copies this
  checkout into fake deploys (a marker in a page, in styles.css and in nav.js, its own VERSION, stamp-version.py),
  serves them on its own Pages-like local server and drives Chrome through them: a 6 second styles.css or page after a
  deploy, a saved page offline or slow after a deploy, four deploys in a row, a normal deploy with no reload, and the
  kill switch alone or with tools/sw-kill-switch-page.js. `--legacy <older checkout>` adds the cases where the v134
  worker hands over to this one. `--code <v134 checkout> --expect-fail` shows the old bugs (N1 and N2 fail there).
  Each case gets its own browser. About 2 minutes. In the GitHub gate and check-all.

## Night-rules chip (S5)
* `data/quick-facts.json` `hours` per lake feeds the chip under each lake hero (built by `build-lake-pages.py`, countdown in `js/night-rules.js`, Eastern time). Only from an official city, ODNR, Army Corps or MWCD page, linked as `source`. `fishing_after_hours` is `true` only when the source says so, otherwise `null`. No official hours: `{"none": true, "note": "..."}`; no chip, and the Night rules row says so.
* `check-hours.py` (static, all lakes): every entry parses, has an official https source, and each lake home's chip matches it. `check-night-rules.cjs [BASE] [OUT]` (`NB_LAKES=a,b`): chip above the fold at 390, source link, countdown text, red light and high contrast, plus a mocked NWS storm banner above the fold. `new-lake.py` takes an optional `hours` object (see `new-lake.example.json`).

* `build-hoover-ramps.py [--check]`: Hoover ramp names come from one place, the pins in `js/hoover-map-data.js`. It rewrites the Hoover rows of the water.html Ramp / access table, both log.html Ramp selects and the Hoover `spots` and `spotAliases` in js/lakes.js (between `nb:hoover-ramps` markers). Table notes live in the script. `spotAliases` maps old saved names (Redbank, Walnut Road, Maxtown, Oxbow (upper ramp)) to the official ones, so old trips show the new name without rewriting what was saved. `check-ramp-names.py` (static, in check-all) fails on an old spelling anywhere in site copy, a list out of date with the pins, or a ramp pin without Directions.

## Trip queue (`trip-queue.py`, `check-trip-queue.cjs`)

- Share a trip on /log posts to the nb-trip-queue Worker (https://nb-trip-queue.nightbiteoh.workers.dev, source and notes in `workers/trip-queue/`). Trips wait as pending in KV; nothing is published by the Worker.
- `python3 tools/trip-queue.py list` shows pending trips; `approve ID [--write]` marks one approved (and with `--write` adds it to `data/community-log.json`, not committed); `reject ID` deletes it. The admin token is read from `/home/box/.nightbite/trip-queue-admin-token` (chmod 600) and never printed.
- `node tools/check-trip-queue.cjs <base> [outDir]` (in check-all, about 5 s): CSP allows the Worker, the honeypot is off screen, a blocked queue shows the email/GitHub fallback, then one real trip marked `check: true` with notes "[nb-check] automated test trip" is sent, found pending through the admin list, rejected and confirmed gone. Red light and high contrast keep the status readable. From a local base it sends with the preview's Origin, since the Worker only answers nightbiteoh.com and dr0231.github.io.

## Log storage guard (`check-log-store.cjs`)

- `node tools/check-log-store.cjs <base> [outDir]` (in check-all, about 60 s, phone width, one fresh browser context per case). A spy on `localStorage` records every write.
- Loading the Log writes nothing and leaves the saved text byte for byte the same, for no log, a good log (with an old trip that has no lake and an Example trip), text that isn't JSON, JSON that isn't a list, a list with a junk item, and a broken Example.
- With unreadable text: the note shows, the list and "No trips saved" line are hidden, Add a trip is refused and keeps the form, Clear my trips and Open a backup are refused, nothing is written, and "Save the unreadable text" downloads the exact bytes. "Start a new log" copies the bytes to a `nightbite-log-unreadable-` key first (and changes nothing if that copy fails), then a new trip saves and the copy downloads unchanged.
- Storage full on add and on remove is reported and nothing changes. Blocked storage shows its own note. A good empty phone still saves a trip.
- It was written first and fails against the old `js/log.js`; it passes on the guarded layer.

## Log backup status (`check-log-backup.cjs`)

- `node tools/check-log-backup.cjs <base> [outDir]` (in check-all, about 60 s, phone width).
- "Save a backup" says "Backup file created", never "Saved": the page can't know the file reached the disk. It records `created` in `nightbite-log-backup-v1`, its own small key.
- The status counts trips (log and trash, a trip in both counted once) not in a checked backup, not days. Only a passing "Test my backup" (pick a file; every current trip, trash included, is in it, copies counted one for one; saves no trips) records `checked`.
- An unreadable status key is never written over and is reported; the trips are not affected.
- persist(): not on page load. After the first saved trip, or a tap on "Ask the browser to keep my trips", it asks and shows the browser's answer plainly, saying it is not a backup. Whether a browser grants it is up to the browser (unverified here).
- It was written first and fails on the step 4 code; it passes now.


## Old Log formats (`check-log-oldformats.cjs`)

- `node tools/check-log-oldformats.cjs <base> [outDir]` (in check-all, about 30 s, phone width). Fixtures in `tools/fixtures/log-old/` copy every stored-log shape and backup file shape found in the git history of `js/log.js`. Each stored shape is loaded and must show every real trip, not be rewritten on load, and keep every old trip after a new trip is saved. Each backup file is opened with Open a backup, and every real trip in it (list and trash) must be on the phone.

## Log with several tabs (`check-log-tabs.cjs`)

- `node tools/check-log-tabs.cjs <base> [outDir]` (in check-all, about 60 s, phone width). Two pages of one browser context are two tabs that share `localStorage`. A hook on `localStorage.getItem` can play "the other tab" just before this page's compare-and-swap read.
- Another tab's change to the log or the trash redraws this tab and shows a short note. An open Clear question, Empty the trash question, import dry run or undo toast is closed.
- Every write checks, right before writing, that the saved text is still the text the change was worked out from. If another tab wrote in between, this tab refuses and says so, and the other tab's trip stays. For Remove and Clear the trash copy is written first; if the list then changed, the trash copy is taken back only if it still holds what we wrote, otherwise the trip is in both places (never in neither).
- Store-moved marker `nightbite-log-store-moved` (for the later IndexedDB move): when it is set, every write is refused and a note says to reload. Nothing sets it yet.
- Review fixes (Claude, read-only, model claude-opus-5-5): "Start a new log" and "Start a new trash" now ask in an in-page panel instead of `window.confirm` (a native dialog can hide another tab's change from this tab's reads), and the reset goes through the compare-and-swap write. Two trash copies of one trip are restored once. The Add button of an import dry run writes the plan the dry run showed, so a change since the preview (this tab or another) refuses it; a change in this tab also closes the dry run. A page restored from the back/forward cache is treated like a change in another tab.
- What localStorage can't close: the compare-and-swap check and the write are two steps. Another tab can write between them, and that write is then overwritten. The window is a few microseconds of synchronous code with no other tab able to run in between in the same process, but two tabs are two processes, so it is not impossible. Closing it fully needs Web Locks (`navigator.locks`), which is async. Also an old cached page without these checks can still write the old way.
- It was written first and fails on the step 3 code; it passes now.

## Log trash and undo (`check-log-trash.cjs`)

- `node tools/check-log-trash.cjs <base> [outDir]` (in check-all, about 60 s, phone width, one fresh browser context per case, a spy on `localStorage` records the order of writes and can fail writes to one key).
- Remove, Clear and Undo this import copy the trips to `nightbite-log-trash-v1` first (written and read back), then take them out of `nightbite-log-v1`. If the trash write fails nothing is removed; if the list write fails the trash goes back as it was. The trash stays until the user empties it. `nightbite-log-v1` stays a plain list.
- Undo toast: outside `#log-list`, survives a redraw. Clear asks first, says it covers every water, offers a backup first, and moves every trip on every water to the trash.
- Trash view: count, Restore one, Restore all (list written first, trash second; a failure between leaves the trip in both places, never in neither; an id clash keeps both), Empty the trash asks first and offers a backup. Trash text that can't be read is kept, offered as a download and blocks removing until "Start a new trash" (copies it first).
- Backups carry the trash as a top-level `trash` list (file version stays 1); Save a backup works when only the trash has trips; opening a file never puts a trip in both lists.
- Date and ids: the form's default date is the local date (11:30 PM in New York is still that day); new ids are `user-<time>-<random>`.
- It was written first and fails on the step 2 code; it passes now.

## Log backup files (`check-log-import.cjs`)

- `node tools/check-log-import.cjs <base> [outDir]` (in check-all, about 70 s, phone width, one fresh browser context per case).
- Opening a backup skips a trip only when a trip here has the same id and the same content (each trip here matches one file trip, so copies in a file are kept). A look-alike with another id is kept and noted. Two different trips with one id are both kept; the incoming one gets its old id plus a mark made from its content, so opening the same file again adds nothing. A trip with no id gets an id made from its content, the same in every browser.
- Waters the page doesn't list are kept and shown under their own name (never Hoover); a trip with no lake is a Hoover trip (old format). Extra fields are kept and exported. A leading BOM is ignored, fields with `|` aren't mixed up, long text is shortened and counted.
- One limit both ways (`NightBiteLogIO.limits`): a 6000-trip log over 2 MB exports and opens again; too many trips or too many characters are refused. A backup with `version` above 1 is refused with its own message; a bad version is refused.
- In the page: opening a file shows a dry run and saves nothing until Add; Cancel saves nothing; Add saves and offers "Undo this import", which removes only those trips and survives a redraw. Backup names are `night-bite-log-YYYY-MM-DD-HHMMSS.json`.
- It was written first and fails on the step 1 code; it passes now.

## Log backup (`check-log-io.cjs`)

- `node tools/check-log-io.cjs <base> [outDir]` (in check-all, about 10 s, phone width): with nothing saved the trip list is hidden, one line shows, Add a trip is open and Community is hidden (the JSON only has an Example trip); no Example card or dev notes (JSON file names, localStorage, mailto) in the page text. Then it saves two trips through the form plus one old-format trip (no `lake`, ramp "Redbank"), clicks Save a backup (file `night-bite-log-YYYY-MM-DD-HHMMSS.json`), clears, opens the file (dry run, then Add) and checks the same trips come back; the old trip shows as "Red Bank ramp" with its saved text kept. Opening it again adds nothing; non-JSON, foreign and bad entries are refused; a bare array merges. The status line is readable in red light and high contrast. It uses its own browser profile and clears it after, so it is safe against live.
- Format and rules: the backup code in `js/log.js` and the cases this check runs.

## ODNR contour maps (`build-odnr-contours.py`)

- `python3 tools/build-odnr-contours.py --lake hoover` renders the retained ODNR GeoJSON offline into `assets/maps/hoover-depth-contours.svg` and `.webp`. Add `--download` only when refreshing the raw files in `data/odnr/hoover/`; Pillow is needed for the WebP fallback.
- Written ODNR permission covers Hoover only. Do not add another lake until its permission is confirmed. Keep the ODNR citation, revision/survey dates, units, PDF link and Not for navigation note on the page.

## Languages (`check-i18n.py`, `check-i18n.cjs`, `data/i18n/`)
- Strings: `data/i18n/en.json` is the source (`{"_meta": {"lang", "name", "review"}, "strings": {key: text}}`). Each other language is `data/i18n/<code>.json` with the same keys, `_meta.name` in its own language and `_meta.review: "draft"` until a person reviews it. Add the code and name to `LANGS` in `js/a11y-boot.js` (the picker lists only those) and the file to `PRECACHE` in `sw.js`. Right-to-left languages also set `_meta.dir: "rtl"`.
- Only UI chrome goes in the files: nav, Display panel, glance labels, night-rules chip and weather alert labels, Log form labels, footer. Never lake names, ramp names, species, levels, rules or regulations. `{name}` placeholders (for example `{time} left`) must survive.
- How it applies: `js/a11y-boot.js` sets `<html lang>` from `nb-lang` before paint; `js/a11y.js` loads `js/i18n.js` only when the language isn't English. It swaps text whose English matches a string, inside the chrome scopes listed at the top of `js/i18n.js`, and shows a "Draft translation" marker at the top of `<main>`. A missing key keeps English. Static HTML stays English.
- `python3 tools/check-i18n.py` (static, in check-all): missing keys per language (listed), extra keys, placeholder mismatches, protected words (agencies, weather.gov) dropped, draft flag, files vs `LANGS`, and no lake or ramp names in en.json.
- `.github/build-inputs/i18n-tm/<lang>.json` is the translation memory (about 14 MB for all languages). Only `tools/i18n-extract.py` (and `i18n-numcheck.py`) read it, to write the small per page files in `data/i18n/pages/`; no browser code fetches it and it is not precached. It sits under `.github/` because GitHub Pages never publishes that folder, so it stays in the repo but out of the deployed site (moved from `data/i18n/tm/` on Nov 16, 2026). `promote.py` carries `.github/build-inputs/` to live so live's builds can read it. `i18n-extract.py` stops if the folder is missing rather than write empty page files.
- `node tools/check-i18n.cjs <base> [outDir]` (check-all name `check-i18n-browser`, about 20 s, phone width): Spanish applies from the footer Language button, persists over a reload, keeps lake name, rule chip and numbers, Log labels swap while species and ramps stay English, a missing key falls back to English, the marker reads in red light and high contrast, English restores everything.

## Log photos (`check-log-photos.cjs`)

- `node tools/check-log-photos.cjs <base> [outDir] [--only store|form|trash|backup]` (in check-all, phone width). Photos live only on this device, in IndexedDB (`nightbite-log-photos`, store `photos`), never in localStorage and never uploaded. `js/log-photos.js` keeps them.
- store: loading the Log, reading photos and listing them never creates the photo database (an upgrade from nothing is cancelled). A picked photo is drawn on a canvas and saved again as a JPEG, longest side at most 1600 px plus a 400 px thumbnail, turned upright by its EXIF orientation, with no EXIF (and so no GPS) left. A text file or a broken picture is refused with a reason. A save reads back; a full storage refuses the whole save. A photo in a backup file must match its sum.
- form: Add photos on the Add a trip form (up to 6 a trip). Save trip stores the photos first, then writes the trip with their ids; if the trip can't be written, the photos just saved are deleted. Storage full keeps the form as it was. The card shows thumbnails; a tap opens the larger view; Remove this photo takes it off the trip first, then deletes it, and Undo puts it back.
- trash: a removed trip keeps its photos in the trash; Empty the trash deletes the photos no other trip, trash entry or kept copy names (photos saved in the last 10 minutes are left alone).
- backup: Save a backup includes the photos unless unticked; Test my backup counts them; Open a backup brings them back byte for byte, gives a new id to a photo that clashes with a different one here, skips a damaged one, and adds nothing if storage is full. Old backups without photos still open.
- card: date and water on top, species, then the size line only when a length or weight was typed (optional fields on the form, saved as numbers in `length` and `weight`), then spot, bait, keep or release, notes, photos.

## Log sort, filter and search (`check-log-find.cjs`)

- `node tools/check-log-find.cjs <base> [outDir]` (in check-all, phone width). Newest, oldest or biggest first; filters for water (with All lakes), species, only trips with photos and a date range; a search over notes, spots and bait; a count of matching trips; 20 cards at a time with Show more.
- The choices are kept in `nightbite-log-view-v1` on this device, written only when the user changes one (never on load). The search text is not kept. Sorting and filtering never rewrite the trips.
