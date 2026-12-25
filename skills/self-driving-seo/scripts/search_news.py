#!/usr/bin/env python3
"""List what Google and Bing officially announced about search in the last N days.

Reads four public pages, no key needed, standard library only:
  - Google Search documentation changes (includes AI Overviews and AI Mode)
  - Google Search Central blog
  - Google Search Status Dashboard (core and spam updates, outages)
  - Bing Webmaster blog (includes Copilot)

Prints JSON: {"since", "until", "ok", "items": [...], "failed": [...]}. A source that
can't be read, or whose layout changed, is listed under "failed" and sets "ok" to
false, so "nothing new" is never reported for a source that was not checked.
Exits 1 only when every source failed.
"""

from __future__ import annotations

import argparse
import html
import json
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from typing import Callable

DOCS = "https://developers.google.com/search/updates"
BLOG = "https://developers.google.com/search/blog/feed.xml"
STATUS = "https://status.search.google.com/incidents.json"
BING = "https://blogs.bing.com/webmaster/feed/"

MAX_BYTES = 5_000_000
SUMMARY_CHARS = 400


def clean(text: str | None) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", text or ""))).strip()[:SUMMARY_CHARS]


class _DocsPage(HTMLParser):
    """Google's page: <h2>December 2026</h2><dl><dt>December 11</dt><dd><h3 id=..>title</h3><p>...

    Past years sit under <h2>2025 updates</h2> with the months as <h3>."""

    def __init__(self) -> None:
        super().__init__()
        self.items: list[dict] = []
        self.year: int | None = None
        self.day: date | None = None
        self._tag: str | None = None
        self._buf: list[str] = []
        self._id = ""

    def handle_starttag(self, tag: str, attrs: list) -> None:
        if tag in ("h2", "dt", "h3"):
            self._tag, self._buf, self._id = tag, [], dict(attrs).get("id") or ""
            if tag != "h3":
                self.day = None

    def handle_data(self, data: str) -> None:
        if self._tag:
            self._buf.append(data)
        elif self.items and self.day and self.items[-1]["date"] == self.day:
            self.items[-1]["summary"] += data

    def handle_endtag(self, tag: str) -> None:
        if tag != self._tag:
            return
        text = clean("".join(self._buf))
        self._tag = None
        month = re.fullmatch(r"[A-Z][a-z]+ (20\d\d)", text)
        if tag == "h2" or (tag == "h3" and month):
            self.year, self.day = int(month.group(1)) if month else None, None
        elif tag == "dt" and self.year:
            try:
                self.day = datetime.strptime(f"{text} {self.year}", "%B %d %Y").date()
            except ValueError:
                self.day = None
        elif tag == "h3" and self.day:
            self.items.append({"date": self.day, "title": text, "url": f"{DOCS}#{self._id}", "summary": ""})


def parse_docs(raw: bytes) -> list[dict]:
    page = _DocsPage()
    page.feed(raw.decode("utf-8", "replace"))
    return page.items


def parse_feed(raw: bytes) -> list[dict]:
    items = []
    for node in ET.fromstring(raw).iter("item"):
        # Bing writes "Z", which older Pythons don't accept as an RFC 2822 zone.
        stamp = re.sub(r"\bZ$", "+0000", (node.findtext("pubDate") or "").strip())
        items.append({
            "date": parsedate_to_datetime(stamp).date(),
            "title": clean(node.findtext("title")),
            "url": (node.findtext("link") or "").strip(),
            "summary": clean(node.findtext("description")),
        })
    return items


def parse_status(raw: bytes) -> list[dict]:
    """An incident counts on the day of its latest update, so a finished rollout shows up again.

    One without an end is still running, so it is listed every week until it finishes."""
    items = []
    for incident in json.loads(raw):
        latest = incident.get("most_recent_update") or {}
        stamp = latest.get("when") or incident["begin"]
        items.append({
            "date": datetime.fromisoformat(stamp.replace("Z", "+00:00")).date(),
            "title": f"{clean(incident['external_desc'])} ({'finished' if incident.get('end') else 'announced or in progress'})",
            "url": f"https://status.search.google.com/{incident['uri']}",
            "summary": clean(latest.get("text")),
            "ongoing": not incident.get("end"),
        })
    return items


SOURCES: list[tuple[str, str, Callable[[bytes], list[dict]]]] = [
    ("Google Search documentation", DOCS, parse_docs),
    ("Google Search Central blog", BLOG, parse_feed),
    ("Google Search Status", STATUS, parse_status),
    ("Bing Webmaster blog", BING, parse_feed),
]


def fetch(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; search-news-check)"})
    with urllib.request.urlopen(request, timeout=20) as response:
        return response.read(MAX_BYTES)


def collect(today: date, days: int, get: Callable[[str], bytes] = fetch) -> dict:
    """Items dated in the last `days` days, today not included, so weekly runs neither overlap nor skip a day.

    Google updates that are still running are listed whatever their date."""
    since, until = today - timedelta(days=days), today - timedelta(days=1)
    items: list[dict] = []
    failed: list[dict] = []
    for name, url, parse in SOURCES:
        try:
            found = parse(get(url))
            if not found:
                raise ValueError("no dated entries found, the page layout may have changed")
        except Exception as error:  # one broken source must not hide the others
            failed.append({"source": name, "url": url, "error": f"{type(error).__name__}: {error}"[:200]})
            continue
        items += [
            {**item, "date": item["date"].isoformat(), "summary": clean(item["summary"]), "source": name}
            for item in found if item.get("ongoing") or since <= item["date"] <= until
        ]
    items.sort(key=lambda item: item["date"], reverse=True)
    return {"since": since.isoformat(), "until": until.isoformat(), "ok": not failed, "items": items, "failed": failed}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--days", type=int, default=7, help="how many full days back to look (default 7)")
    args = parser.parse_args()
    if args.days < 1:
        parser.error("--days must be at least 1")
    result = collect(datetime.now(timezone.utc).date(), args.days)
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return 1 if len(result["failed"]) == len(SOURCES) else 0


if __name__ == "__main__":
    sys.exit(main())
