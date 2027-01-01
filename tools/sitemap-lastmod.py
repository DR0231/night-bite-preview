#!/usr/bin/env python3
"""Set each sitemap.xml <lastmod> to the page's real last content change.

Ignores ?v= stamps, version labels, JSON-LD dateModified, and baked gauge lines
(correction line, Checked time, glance stamp, live status).

.github/build-inputs/sitemap-lastmod.json remembers a content hash and date per page.
First run (no state): the date comes from git history, unless the working tree
already differs from HEAD, in which case the date is today (ET).
Later runs: an unchanged hash keeps its date; a changed hash becomes today.
Safe to run twice. Does not deploy.
"""
import datetime, hashlib, json, os, pathlib, re, subprocess, sys
from zoneinfo import ZoneInfo

ROOT = pathlib.Path(__file__).resolve().parent.parent
STATE = ROOT / ".github" / "build-inputs" / "sitemap-lastmod.json"
SM = ROOT / "sitemap.xml"
ET = ZoneInfo("America/New_York")
TODAY = datetime.datetime.now(ET).date().isoformat()


def path_for(url):
    p = url.replace("https://nightbiteoh.com", "").strip("/")
    if p == "":
        return "index.html"
    if p.endswith(".html"):
        return p
    if (ROOT / p).is_dir():
        return p + "/index.html"
    if (ROOT / (p + ".html")).exists():
        return p + ".html"
    return p


def norm(text):
    # Visible text plus meaningful links, images and JSON-LD. Markup-only edits, such as an
    # sr-only status line, classes, ids or version stamps, do not change this.
    text = re.sub(r"\?v=[^\"'\s>]+", "", text)
    text = re.sub(r"v\d+-\d{4}-\d\d-\d\d", "", text)
    text = re.sub(r'"dateModified":\s*"[^"]*"', "", text)
    m = re.search(r"<main\b[^>]*>(.*)</main>", text, re.S)
    body = m.group(1) if m else ""
    lds = " ".join(re.findall(r'<script type="application/ld\+json">(.*?)</script>', text, re.S))
    body = re.sub(r"<!--.*?-->", "", body, flags=re.S)
    # <time> wrappers are added later by wrap-dates.py. Dropping the tags without a space keeps
    # "2026</time>;" the same as "2026;", so a plain build does not look like a content change.
    body = re.sub(r"</?time\b[^>]*>", "", body, flags=re.S)
    body = re.sub(r"<script\b[^>]*>.*?</script>", "", body, flags=re.S)
    body = re.sub(r"<style\b[^>]*>.*?</style>", "", body, flags=re.S)
    body = re.sub(r'<([a-zA-Z0-9]+)\b[^>]*\bclass="[^"]*\bsr-only\b[^"]*"[^>]*>.*?</\1>', "", body, flags=re.S)
    body = re.sub(r'<p class="pool-lead" id="correction-line">.*?</p>', "", body, flags=re.S)
    body = re.sub(r'<p class="glance-stamp"[^>]*>.*?</p>', "", body, flags=re.S)
    body = re.sub(r'<p[^>]*id="usgs-live-status"[^>]*>.*?</p>', "", body, flags=re.S)
    body = re.sub(r'<p[^>]*id="correction-checked"[^>]*>.*?</p>', "", body, flags=re.S)
    attrs = " ".join(re.findall(r'\b(?:href|src|alt)="([^"]*)"', body))
    visible = re.sub(r"<[^>]+>", " ", body)
    return re.sub(r"\s+", " ", visible + "\n" + attrs + "\n" + lds).strip()


def digest(text):
    return hashlib.sha256(norm(text).encode()).hexdigest()[:16]


def git_show(rev, path):
    try:
        return subprocess.check_output(["git", "show", f"{rev}:{path}"], cwd=ROOT, text=True, stderr=subprocess.DEVNULL)
    except subprocess.CalledProcessError:
        return None


def history_date(path):
    log = subprocess.check_output(["git", "log", "--format=%H %cI", "--", path], cwd=ROOT, text=True).splitlines()
    prev = None
    last = None
    for line in log:
        h, iso = line.split()
        cur = git_show(h, path)
        if cur is None:
            break
        n = norm(cur)
        if prev is None:
            prev = n
            last = iso
            continue
        if n != prev:
            break
        last = iso
        prev = n
    if not last:
        return TODAY
    return datetime.datetime.fromisoformat(last).astimezone(ET).date().isoformat()


def main():
    sm = SM.read_text()
    rows = re.findall(r"<loc>([^<]+)</loc>\s*<lastmod>([^<]*)</lastmod>", sm)
    state = {}
    if STATE.exists():
        state = json.loads(STATE.read_text())
    changed = []
    for url, lm in rows:
        path = path_for(url)
        fp = ROOT / path
        if not fp.exists():
            continue
        text = fp.read_text()
        h = digest(text)
        rec = state.get(path)
        if rec and rec.get("hash") == h:
            date = rec["date"]
        elif rec:
            date = TODAY
        else:
            head = git_show("HEAD", path)
            if head is not None and digest(head) != h:
                date = TODAY
            else:
                date = history_date(path)
        if lm and date < lm:
            date = lm
        state[path] = {"hash": h, "date": date}
        if date != lm:
            sm = re.sub(
                r"(<loc>" + re.escape(url) + r"</loc>\s*<lastmod>)[^<]*(</lastmod>)",
                r"\g<1>" + date + r"\2",
                sm,
                count=1,
            )
            changed.append(f"{path}: {lm} -> {date}")
    if sm != SM.read_text():
        SM.write_text(sm)
    # JSON-LD dateModified uses the sitemap lastmod, the content modification date, so the two stay equal.
    synced = 0
    for url, lm in re.findall(r"<loc>([^<]+)</loc>\s*<lastmod>([^<]*)</lastmod>", sm):
        path = path_for(url)
        fp = ROOT / path
        if not fp.exists() or not lm:
            continue
        text = fp.read_text()
        new_text, n = re.subn(r'"dateModified":\s*"[^"]*"', '"dateModified": "' + lm + '"', text)
        if n and new_text != text:
            fp.write_text(new_text)
            synced += 1
    if synced:
        print(f"sitemap-lastmod: dateModified synced on {synced} page(s)")
    STATE.write_text(json.dumps(state, indent=2, sort_keys=True) + "\n")
    print(f"sitemap-lastmod: {len(changed)} date(s) updated")
    for c in changed:
        print(" ", c)


if __name__ == "__main__":
    main()
