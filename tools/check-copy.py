#!/usr/bin/env python3
"""Site copy rules from night-bite-style-rules that a script can check. Exit 1 on any error.

    python3 tools/check-copy.py

Static twin of the copy rules in tools/check-waters.cjs, for every public page and in CI (no browser).
In each page's visible text, its <title> and meta description / og:description, and alt, title and aria-label text:
  * no spaced dash (" - ", " – ", " — "): use a comma, period or parentheses
  * "Buckeye" is always "Buckeye Lake" (Buckeye Trail and Buckeye State are fine), same rule as check-waters.cjs
  * no county names ("Fairfield County"); "County Road" and "County Highway" in an address are fine, and so is a
    credited organization's real name listed in CREDITS below
  * no Dockside (it stays off the site)
Whisperwood (whisperwood.html, whisperwood/) is the game's own copy and is skipped, like tools/ and previews/.
NB_ROOT=<dir> checks another copy of the site.
"""
import html, os, pathlib, re, sys
from html.parser import HTMLParser

root = pathlib.Path(os.environ.get("NB_ROOT") or pathlib.Path(__file__).resolve().parent.parent)
SKIP_PREFIX = ("previews/", "review/", "tools/", "whisperwood", ".git/", "node_modules/")
CREDITS = ("Visit Fairfield County",)
DASH = re.compile(r"\S\s+[-\u2013\u2014]\s+\S")
BUCKEYE = re.compile(r"\bBuckeye\b(?! Lake\b)(?! (?:Trail|State)\b)(?!-)")
COUNTY = re.compile(r"\b[A-Z][a-z]+ Count(?:y|ies)\b(?! (?:Road|Rd|Highway|Hwy|Line)\b)")
ATTRS = ("alt", "title", "aria-label")


class Text(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.skip, self.parts, self.title = 0, [], False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "title":
            self.title = True
        if tag == "meta" and (a.get("name") == "description" or a.get("property") == "og:description") and a.get("content"):
            self.parts.append((f"meta[{a.get('name') or a.get('property')}]", a["content"]))
        if tag in ("script", "style", "template"):
            self.skip += 1
        for k, v in attrs:
            if k in ATTRS and v and not self.skip:
                self.parts.append((f"{tag}[{k}]", v))

    def handle_endtag(self, tag):
        if tag == "title":
            self.title = False
        if tag in ("script", "style", "template") and self.skip:
            self.skip -= 1

    def handle_data(self, data):
        if self.title and data.strip():
            self.parts.append(("title", data))
        elif not self.skip and data.strip():
            self.parts.append(("text", data))


def pages():
    for p in sorted(root.rglob("*.html")):
        rel = p.relative_to(root).as_posix()
        if rel.startswith(SKIP_PREFIX) or re.match(r"google[0-9a-f]+\.html$", rel):
            continue
        yield rel, p


def strip_credits(s):
    for c in CREDITS:
        s = s.replace(c, "")
    return s


errors, n = [], 0
for rel, p in pages():
    n += 1
    t = Text()
    t.feed(p.read_text(errors="ignore"))
    for where, s in t.parts:
        s1 = " ".join(s.split())
        show = lambda m: s1[max(0, m.start() - 30):m.end() + 30]
        for m in DASH.finditer(s1):
            errors.append(f"{rel}: spaced dash in {where}: \u201c{show(m)}\u201d (use a comma, period or parentheses)")
        for m in BUCKEYE.finditer(s1):
            errors.append(f"{rel}: \u201cBuckeye\u201d without \u201cLake\u201d in {where}: \u201c{show(m)}\u201d (write Buckeye Lake in full)")
        for m in COUNTY.finditer(strip_credits(s1)):
            errors.append(f"{rel}: county name in {where}: \u201c{m.group(0)}\u201d (no county names in copy)")
        if re.search(r"\bDockside\b", s1):
            errors.append(f"{rel}: Dockside in {where} (Dockside stays off the site)")

for e in errors:
    print("ERROR", e)
print(f"check-copy: {n} pages, {len(errors)} errors")
sys.exit(1 if errors else 0)
