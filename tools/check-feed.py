#!/usr/bin/env python3
"""Check the What's new Atom feed matches data/updates.json and is linked from home and /updates."""
import json, sys
from pathlib import Path
from xml.etree import ElementTree as ET

root = Path(__file__).resolve().parents[1]
errors = []
feed_path = root / "updates.xml"
if not feed_path.exists():
    print("FAIL updates.xml is missing")
    sys.exit(1)

data = json.loads((root / "data" / "updates.json").read_text())
dated = [e for e in data["entries"] if not e.get("draft")]
drafts = [e for e in data["entries"] if e.get("draft")]

try:
    tree = ET.parse(feed_path)
except ET.ParseError as e:
    print(f"FAIL updates.xml is not well-formed XML: {e}")
    sys.exit(1)

ns = {"a": "http://www.w3.org/2005/Atom"}
entries = tree.findall("a:entry", ns)
ids = []
for entry in entries:
    eid = (entry.findtext("a:id", default="", namespaces=ns) or "").rsplit("#", 1)[-1]
    ids.append(eid)
want = [e["id"] for e in dated]
if ids != want:
    errors.append(f"feed entries {ids} != dated What's new ids {want}")
feed_text = feed_path.read_text()
for e in drafts:
    if e["id"] in feed_text or (e.get("title") and e["title"] in feed_text):
        errors.append(f"draft {e['id']} is in the feed")

for rel in ("index.html", "updates.html"):
    html = (root / rel).read_text()
    if 'rel="alternate" type="application/atom+xml"' not in html or "updates.xml" not in html:
        errors.append(f"{rel} has no Atom alternate link")

if "whisperwood" in feed_text:
    errors.append("feed mentions whisperwood")

if errors:
    for e in errors:
        print("FAIL", e)
    sys.exit(1)
print(f"check-feed: {len(dated)} dated entries, {len(drafts)} drafts kept off the feed, alternate links on home and updates")
