#!/usr/bin/env python3
"""Compute weekly non-brand SEO growth curve and four-track Search Console splits.

Standard library only. Never emits silent zeroes when an input source fails.
"""
from __future__ import annotations

import argparse
import json
import re
from typing import Any
from urllib.parse import urlparse

DEFAULT_T1_PATTERN = (
    r"^/(alternatives(/|$)|vs(/|$)|solutions(/|$)|"
    r"blog/[^/]*(-vs-|alternative|compared)[^/]*$)"
)


def is_brand_query(query: str, brand_re: re.Pattern[str]) -> bool:
    return bool(brand_re.search(query or ""))


def normalize_path(url: str, allowed_hosts: set[str] | None = None) -> str | None:
    parsed = urlparse(url or "")
    if allowed_hosts and parsed.netloc and parsed.netloc.lower() not in allowed_hosts:
        return None
    return parsed.path.rstrip("/") or "/"


def summarize_queries(rows: list[dict[str, Any]], brand_re: re.Pattern[str]) -> dict[str, Any]:
    non_brand = [r for r in rows if not is_brand_query(r.get("query") or "", brand_re)]
    clicks = int(sum((r.get("clicks") or 0) for r in non_brand))
    impressions = int(sum((r.get("impressions") or 0) for r in non_brand))
    clicked_queries = sorted(
        [r for r in non_brand if (r.get("clicks") or 0) > 0],
        key=lambda r: (-(r.get("clicks") or 0), -(r.get("impressions") or 0), r.get("query") or ""),
    )
    return {
        "non_brand_clicks": clicks,
        "non_brand_impressions": impressions,
        "non_brand_ctr_pct": round(100.0 * clicks / impressions, 2) if impressions else None,
        "non_brand_queries_with_clicks": len(clicked_queries),
        "top_queries": [
            {
                "query": r.get("query") or "",
                "clicks": int(r.get("clicks") or 0),
                "impressions": int(r.get("impressions") or 0),
            }
            for r in clicked_queries[:10]
        ],
    }


def compute_linear_curve(weekly_blocks: list[dict[str, Any]], brand_re: re.Pattern[str]) -> dict[str, Any]:
    if not weekly_blocks:
        return {"ok": False, "error": "no weekly blocks provided"}

    results = []
    baseline_clicks: int | None = None
    for idx, block in enumerate(weekly_blocks, start=1):
        if block.get("ok") is False:
            return {"ok": False, "error": f"week {idx} failed: {block.get('error', 'unknown error')}"}
        queries = block.get("queries")
        if not isinstance(queries, list):
            return {"ok": False, "error": f"week {idx} missing queries list"}
        summary = summarize_queries(queries, brand_re)
        if baseline_clicks is None:
            baseline_clicks = summary["non_brand_clicks"]
        multiplier = (
            round(summary["non_brand_clicks"] / baseline_clicks, 2)
            if baseline_clicks and baseline_clicks > 0
            else None
        )
        results.append({
            "week": idx,
            "start": block.get("start"),
            "end": block.get("end"),
            **summary,
            "linear_multiplier": multiplier,
        })

    return {
        "ok": True,
        "window": [results[0]["start"], results[-1]["end"]],
        "weeks": results,
        "headline_multiplier": results[-1]["linear_multiplier"],
        "queries_with_clicks_delta": [
            results[0]["non_brand_queries_with_clicks"],
            results[-1]["non_brand_queries_with_clicks"],
        ],
    }


def classify_pages(
    page_rows: list[dict[str, Any]],
    t1_re: re.Pattern[str],
    t2_paths: set[str],
    allowed_hosts: set[str] | None = None,
) -> dict[str, Any]:
    norm_t2 = {(p.rstrip("/") or "/") for p in t2_paths}

    def agg(items: list[dict[str, Any]]) -> dict[str, Any]:
        c = int(sum((r.get("clicks") or 0) for r in items))
        i = int(sum((r.get("impressions") or 0) for r in items))
        return {
            "pages": len([r for r in items if (r.get("impressions") or 0) > 0]),
            "clicks": c,
            "impressions": i,
            "ctr_pct": round(100.0 * c / i, 2) if i else None,
        }

    normalized = []
    for row in page_rows:
        path = normalize_path(row.get("url") or "", allowed_hosts)
        if path is not None:
            normalized.append({**row, "path": path})

    t1 = [r for r in normalized if t1_re.match(r["path"])]
    t2 = [r for r in normalized if r["path"] in norm_t2]
    t4 = [
        r for r in normalized
        if r.get("position") is not None
        and 4.0 <= float(r["position"]) <= 15.0
        and r["path"] != "/"
        and not t1_re.match(r["path"])
        and r["path"] not in norm_t2
    ]
    return {
        "ok": True,
        "site_total": agg(normalized),
        "track_1": agg(t1),
        "track_2": agg(t2),
        "track_4": agg(t4),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Compute weekly non-brand SEO scoreboard")
    parser.add_argument("--brand-regex", required=True, help="Case-insensitive regex matching brand queries")
    parser.add_argument("--weeks", required=True, help="JSON file with weekly query blocks")
    parser.add_argument("--t1-regex", default=DEFAULT_T1_PATTERN, help="Regex for Track 1 category/competitor paths")
    args = parser.parse_args(argv)

    with open(args.weeks, "r", encoding="utf-8") as f:
        payload = json.load(f)

    brand_re = re.compile(args.brand_regex, re.IGNORECASE)
    out = compute_linear_curve(payload.get("weeks") or [], brand_re)
    if out.get("ok") and "pages" in payload:
        t1_re = re.compile(args.t1_regex)
        t2_paths = set(payload.get("t2_paths") or [])
        hosts = set(h.lower() for h in (payload.get("allowed_hosts") or [])) or None
        out["tracks"] = classify_pages(payload["pages"], t1_re, t2_paths, hosts)

    print(json.dumps(out, indent=2, ensure_ascii=False))
    return 0 if out.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
