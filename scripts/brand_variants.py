#!/usr/bin/env python3
"""Find likely misspellings of the brand in Search Console queries.

The weekly scoreboard splits brand from non-brand searches with --brand-regex. When people
misspell the brand ("kylo ai", "kyion", "ky lon"), those searches land in non-brand and
inflate it. This lists query words that are one or two edits from a brand name, with the
searches they came from, so a person can add the real ones to the brand regex.

It only suggests. Close words are often real words ("nylon" is one edit from "kylon"), so a
person reads the sample searches and decides.

Input: the same weeks JSON the scoreboard reads ({"weeks": [{"queries": [{"query", "clicks",
"impressions"}]}]}) or a plain list of query rows. Standard library only.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from typing import Any, Iterable

WORD = re.compile(r"[a-z0-9]+")


def edit_distance(a: str, b: str, limit: int = 3) -> int:
    """Optimal string alignment distance (insert, delete, substitute, swap neighbours).

    Stops early and returns limit + 1 once the distance must exceed limit.
    """
    if abs(len(a) - len(b)) > limit:
        return limit + 1
    prev2: list[int] = []
    prev = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        cur = [i] + [0] * len(b)
        for j in range(1, len(b) + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                cur[j] = min(cur[j], prev2[j - 2] + 1)
        if min(cur) > limit:
            return limit + 1
        prev2, prev = prev, cur
    return prev[-1]


def max_edits(brand: str) -> int:
    """One edit for short names, two from seven letters up."""
    return 2 if len(brand) >= 7 else 1


def query_rows(data: Any) -> Iterable[dict[str, Any]]:
    if isinstance(data, list):
        yield from (r for r in data if isinstance(r, dict))
        return
    for week in (data or {}).get("weeks", []):
        yield from (r for r in week.get("queries", []) if isinstance(r, dict))


def candidates(query: str) -> list[tuple[str, str, bool]]:
    """(shown as, compared as, split) for each word and each pair of neighbouring words.

    A pair is compared joined, so "ky lon" is caught as "kylon" even with no other edit.
    """
    words = WORD.findall((query or "").lower())
    return [(w, w, False) for w in words] + [(f"{a} {b}", a + b, True) for a, b in zip(words, words[1:])]


def find_variants(
    rows: Iterable[dict[str, Any]],
    brands: list[str],
    brand_re: re.Pattern[str] | None = None,
    min_impressions: int = 0,
    samples: int = 3,
) -> list[dict[str, Any]]:
    names = sorted({re.sub(r"[^a-z0-9]", "", b.lower()) for b in brands if b.strip()} - {""})
    found: dict[str, dict[str, Any]] = {}
    for row in rows:
        query = str(row.get("query") or "")
        if not query or (brand_re and brand_re.search(query)):
            continue
        clicks = int(row.get("clicks") or 0)
        impressions = int(row.get("impressions") or 0)
        seen: set[str] = set()
        for shown, word, split in candidates(query):
            if shown in seen or len(word) < 4 or (word in names and not split):
                continue
            # A pair that already holds the brand as a word ("kylon x") is the brand, not a misspelling.
            if split and any(part in names for part in shown.split(" ")):
                continue
            seen.add(shown)
            best: tuple[int, str] | None = None
            for name in names:
                if len(name) < 4:
                    continue
                d = edit_distance(word, name, max_edits(name)) + (1 if split else 0)
                if 0 < d <= max_edits(name) + (1 if split else 0) and (best is None or d < best[0]):
                    best = (d, name)
            if best:
                v = found.setdefault(shown, {"variant": shown, "brand": best[1], "edits": best[0], "clicks": 0, "impressions": 0, "queries": {}})
                v["clicks"] += clicks
                v["impressions"] += impressions
                v["queries"][query] = v["queries"].get(query, 0) + impressions
    out = []
    for v in found.values():
        if v["impressions"] < min_impressions:
            continue
        top = sorted(v["queries"].items(), key=lambda kv: (-kv[1], kv[0]))[:samples]
        out.append({**{k: v[k] for k in ("variant", "brand", "edits", "clicks", "impressions")}, "query_count": len(v["queries"]), "sample_queries": [q for q, _ in top]})
    return sorted(out, key=lambda v: (-v["impressions"], -v["clicks"], v["variant"]))


def suggested_regex(current: str | None, variants: list[str]) -> str:
    """The current brand regex with the chosen variants added as whole words."""
    extra = "|".join(re.escape(v).replace(r"\ ", r"\s*") for v in sorted(set(variants)))
    if not extra:
        return current or ""
    added = rf"\b({extra})\b"
    return f"(?:{current})|{added}" if current else added


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Suggest brand misspellings found in Search Console queries")
    parser.add_argument("--weeks", required=True, help="Weeks JSON (as for weekly_scoreboard.py) or a list of query rows")
    parser.add_argument("--brand", action="append", required=True, help="A brand name; repeat for each name")
    parser.add_argument("--brand-regex", help="The brand regex in use now; searches it already matches are skipped")
    parser.add_argument("--min-impressions", type=int, default=0)
    args = parser.parse_args(argv)
    with open(args.weeks, "r", encoding="utf-8") as f:
        data = json.load(f)
    brand_re = re.compile(args.brand_regex, re.I) if args.brand_regex else None
    variants = find_variants(query_rows(data), args.brand, brand_re, args.min_impressions)
    json.dump(
        {
            "variants": variants,
            "note": "Suggestions only. Read the sample searches; add the ones that mean the brand to --brand-regex.",
            "regex_with_all": suggested_regex(args.brand_regex, [v["variant"] for v in variants]),
        },
        sys.stdout,
        indent=2,
    )
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
