#!/usr/bin/env python3
"""Which pages of a site changed lately, from the dates in its sitemap. Reads only, respects
robots.txt, standard library only.

  python3 recent_changes.py --site example.com > site-changes.json

The output is the body for the Self-driving SEO App's POST /api/site-changes. "reliable" is always
false: a sitemap can carry an old date for a page that changed yesterday. "note" says what else is
wrong with the dates: none, some pages without one, or one date stamped on most pages at every
build. Read the site's own change history too and add it, as references/automatic-fixes.md says.
"""
import argparse
import json
import re
import sys
from collections import Counter
from datetime import datetime, time, timedelta, timezone

from link_check import Check

MAX_CHANGES = 2000


def when(value, now):
    """A sitemap date as a time, or None. A date without a time is the start of that day, so it reads
    the same on every run and never looks newer than a page read later that day."""
    value = (value or "").strip()
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            day = datetime.strptime(value, "%Y-%m-%d").date()
            if day > now.date() + timedelta(days=1):
                return None
            return min(datetime.combine(day, time(), timezone.utc), now)
        value = re.sub(r"\.\d+", "", value)
        at = datetime.fromisoformat(value[:-1] + "+00:00" if value[-1:] in "Zz" and value else value)
        at = (at if at.tzinfo else at.replace(tzinfo=timezone.utc)).astimezone(timezone.utc)
    except (ValueError, OverflowError):
        return None
    if at > now + timedelta(days=1):
        return None
    return min(at, now)


def recent(lastmod, complete, days, now):
    """The App's payload from {page: sitemap date}."""
    dates = {page: when(value, now) for page, value in lastmod.items()}
    known = {page: at for page, at in dates.items() if at}
    notes = []
    if not lastmod:
        notes.append("The site has no sitemap that lists its pages")
    elif not complete:
        notes.append("Some of the sitemap could not be read")
    if lastmod and len(known) < len(dates):
        notes.append(f"{len(dates) - len(known)} of {len(dates)} pages in the sitemap have no usable date")
    # A site that stamps its build date on every page says nothing about what changed.
    stamped = None
    if len(known) >= 5:
        day, count = Counter((lastmod[page] or "")[:10] for page in known).most_common(1)[0]
        if count * 2 > len(known):
            stamped = day
            notes.append(f"{count} of {len(known)} pages carry the same date, {day}, so it is likely a build date")
    since = now - timedelta(days=days)
    changes = sorted(
        ({"page": page, "changedAt": at.strftime("%Y-%m-%dT%H:%M:%SZ"), "source": "sitemap"}
         for page, at in known.items() if at >= since and (lastmod[page] or "")[:10] != stamped),
        key=lambda c: (c["changedAt"], c["page"]), reverse=True)
    if len(changes) > MAX_CHANGES:
        notes.append(f"Only the newest {MAX_CHANGES} of {len(changes)} changes are listed")
        changes = changes[:MAX_CHANGES]
    return {"changes": changes, "reliable": False, "note": ". ".join(notes) + "." if notes else None}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--site", required=True, help="Domain or home page link")
    parser.add_argument("--days", type=int, default=14)
    args = parser.parse_args(argv)
    try:
        check = Check(args.site, max_seconds=120)
        check.start()
    except (RuntimeError, ValueError) as err:
        print(f"recent changes failed: {err}", file=sys.stderr)
        return 2
    print(json.dumps(recent(check.lastmod, check.sitemap_read, args.days, datetime.now(timezone.utc)), ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
