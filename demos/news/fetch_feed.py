#!/usr/bin/env python3
"""Fetch RSS feeds and write feed.json for the NewsApp web version (stdlib only)."""
import html, json, re, sys, urllib.request
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from pathlib import Path

FEEDS = {
    "headlines": [("BBC News", "https://feeds.bbci.co.uk/news/rss.xml"),
                  ("NPR", "https://feeds.npr.org/1001/rss.xml")],
    "us": [("NPR National", "https://feeds.npr.org/1003/rss.xml"),
           ("BBC US & Canada", "https://feeds.bbci.co.uk/news/world/us_and_canada/rss.xml")],
    "world": [("BBC World", "https://feeds.bbci.co.uk/news/world/rss.xml"),
              ("NPR World", "https://feeds.npr.org/1004/rss.xml")],
}
MEDIA = "{http://search.yahoo.com/mrss/}"
OUT = Path(__file__).with_name("feed.json")
MAX_PER_TAB = 30

def clean(text, limit=280):
    text = html.unescape(re.sub(r"<[^>]+>", " ", text or ""))
    text = re.sub(r"\s+", " ", text).strip()
    return text if len(text) <= limit else text[:limit].rsplit(" ", 1)[0] + "..."

def image_of(item):
    for tag in (MEDIA + "thumbnail", MEDIA + "content"):
        el = item.find(tag)
        if el is not None and el.get("url"):
            return el.get("url")
    enc = item.find("enclosure")
    if enc is not None and (enc.get("type") or "").startswith("image"):
        return enc.get("url")
    m = re.search(r'<img[^>]+src="([^"]+)"', item.findtext("description") or "")
    return m.group(1) if m else None

def iso(date):
    try:
        return parsedate_to_datetime(date).isoformat()
    except Exception:
        return None

def fetch(source, url):
    req = urllib.request.Request(url, headers={"User-Agent": "NewsAppWeb/1.0 (RSS reader)"})
    with urllib.request.urlopen(req, timeout=30) as r:
        root = ET.fromstring(r.read())
    out = []
    for item in root.iter("item"):
        title, link = clean(item.findtext("title"), 300), (item.findtext("link") or "").strip()
        if title and link:
            out.append({"title": title, "link": link, "source": source,
                        "published": iso(item.findtext("pubDate")),
                        "summary": clean(item.findtext("description")),
                        "image": image_of(item)})
    return out

def main():
    tabs, errors = {}, 0
    for tab, feeds in FEEDS.items():
        items, seen = [], set()
        for source, url in feeds:
            try:
                for a in fetch(source, url):
                    if a["link"] not in seen:
                        seen.add(a["link"]); items.append(a)
            except Exception as e:
                errors += 1
                print(f"warn: {url}: {e}", file=sys.stderr)
        items.sort(key=lambda a: a["published"] or "", reverse=True)
        tabs[tab] = items[:MAX_PER_TAB]
    if not any(tabs.values()):
        print("error: no articles fetched, keeping existing feed.json", file=sys.stderr)
        return 1
    data = {"sample": False, "tabs": tabs}
    old = None
    if OUT.exists():
        try:
            old = json.loads(OUT.read_text())
        except Exception:
            pass
    if old and old.get("tabs") == tabs:
        print("no change"); return 0
    from datetime import datetime, timezone
    data["updated"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    OUT.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")
    print(f"wrote {OUT} ({sum(map(len, tabs.values()))} articles, {errors} feed errors)")
    return 0

if __name__ == "__main__":
    sys.exit(main())
