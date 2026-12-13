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

# Google keeps generative AI (AI Overviews, AI Mode) performance data from this date.
AI_DATA_START = "2026-05-18"
AI_SCOPE_NOTE = (
    "AI numbers come from Search Console with scope=generativeAi (AI Overviews and AI Mode). "
    "Google gives no query breakdown for them, so they include brand searches and cannot be "
    "split into brand and non-brand."
)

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


def _non_negative_number(value: Any, field_name: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f"{field_name} must be a number, got {value!r}")
    if value != value or value < 0:  # NaN or negative
        raise ValueError(f"{field_name} must be >= 0, got {value!r}")
    return float(value)


def _ai_rows(source: Any, label: str) -> list[dict[str, Any]]:
    """Accept raw Search Analytics rows (keys[0] = page) or simplified {url, clicks, impressions} rows.

    `source` is either a list of rows or an object {"ok": bool, "rows": [...], "error": str}.
    Raises ValueError with a readable reason instead of returning an empty list on bad input.
    """
    if isinstance(source, dict):
        if source.get("ok") is False:
            raise ValueError(f"{label} failed: {source.get('error') or 'unknown error'}")
        rows = source.get("rows")
    else:
        rows = source
    if not isinstance(rows, list):
        raise ValueError(f"{label} rows must be a list")
    out = []
    for i, row in enumerate(rows):
        if not isinstance(row, dict):
            raise ValueError(f"{label} row {i} must be an object")
        url = row.get("url")
        if url is None:
            keys = row.get("keys")
            url = keys[0] if isinstance(keys, list) and keys else None
        if not isinstance(url, str) or not url:
            raise ValueError(f"{label} row {i} has no page URL (expected dimensions=[\"page\"])")
        out.append({
            "url": url,
            "clicks": _non_negative_number(row.get("clicks", 0), f"{label} row {i} clicks"),
            "impressions": _non_negative_number(row.get("impressions", 0), f"{label} row {i} impressions"),
        })
    return out


def summarize_ai_week(block: dict[str, Any], allowed_hosts: set[str] | None = None) -> dict[str, Any]:
    """Summarize one week of Search Console generative AI data (scope=generativeAi, dimensions=[page]).

    The week block may carry:
      "ai": {"ok": true, "rows": [...]}   rows from the generativeAi query (no rows = no AI impressions)
      "site_totals": {"impressions": N}   overall (default scope) totals for the same window, optional
    A missing or failed AI source is reported as such, never as zero.
    """
    if "ai" not in block:
        return {"status": "not_requested"}
    end = block.get("end")
    if isinstance(end, str) and end < AI_DATA_START:
        return {
            "status": "not_available",
            "reason": f"Search Console keeps generative AI data from {AI_DATA_START}",
        }
    try:
        rows = _ai_rows(block.get("ai"), "ai")
    except ValueError as e:
        return {"status": "data_error", "error": str(e)}

    kept = []
    for r in rows:
        path = normalize_path(r["url"], allowed_hosts)
        if path is not None:
            kept.append({**r, "path": path})

    clicks = int(sum(r["clicks"] for r in kept))
    impressions = int(sum(r["impressions"] for r in kept))
    top = sorted(kept, key=lambda r: (-r["impressions"], -r["clicks"], r["path"]))[:5]

    share = None
    totals = block.get("site_totals")
    if isinstance(totals, dict) and totals.get("impressions") is not None:
        try:
            site_impr = _non_negative_number(totals.get("impressions"), "site_totals.impressions")
        except ValueError as e:
            return {"status": "data_error", "error": str(e)}
        if site_impr > 0:
            share = round(100.0 * impressions / site_impr, 1)

    result: dict[str, Any] = {
        "status": "ok",
        "ai_clicks": clicks,
        "ai_impressions": impressions,
        "ai_ctr_pct": round(100.0 * clicks / impressions, 2) if impressions else None,
        "ai_pages": len([r for r in kept if r["impressions"] > 0]),
        "ai_share_of_site_impressions_pct": share,
        "top_ai_pages": [
            {"path": r["path"], "clicks": int(r["clicks"]), "impressions": int(r["impressions"])}
            for r in top
        ],
    }
    start = block.get("start")
    if isinstance(start, str) and start < AI_DATA_START:
        result["partial_window"] = True
    if not kept:
        result["note"] = "no AI Overviews or AI Mode impressions in this window"
    return result


def summarize_ai_trend(weeks: list[dict[str, Any]]) -> dict[str, Any] | None:
    ok_weeks = [w for w in weeks if (w.get("ai_search") or {}).get("status") == "ok"]
    if not ok_weeks:
        return None
    first, last = ok_weeks[0]["ai_search"], ok_weeks[-1]["ai_search"]
    return {
        "weeks_with_data": len(ok_weeks),
        "first_week": ok_weeks[0]["week"],
        "last_week": ok_weeks[-1]["week"],
        "ai_clicks": [first["ai_clicks"], last["ai_clicks"]],
        "ai_impressions": [first["ai_impressions"], last["ai_impressions"]],
        "ai_clicks_multiplier": (
            round(last["ai_clicks"] / first["ai_clicks"], 2) if first["ai_clicks"] > 0 else None
        ),
        "ai_impressions_multiplier": (
            round(last["ai_impressions"] / first["ai_impressions"], 2) if first["ai_impressions"] > 0 else None
        ),
        "note": AI_SCOPE_NOTE,
    }


def compute_linear_curve(
    weekly_blocks: list[dict[str, Any]],
    brand_re: re.Pattern[str],
    allowed_hosts: set[str] | None = None,
) -> dict[str, Any]:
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
        week = {
            "week": idx,
            "start": block.get("start"),
            "end": block.get("end"),
            **summary,
            "linear_multiplier": multiplier,
        }
        ai = summarize_ai_week(block, allowed_hosts)
        if ai["status"] != "not_requested":
            week["ai_search"] = ai
        results.append(week)

    out: dict[str, Any] = {
        "ok": True,
        "window": [results[0]["start"], results[-1]["end"]],
        "weeks": results,
        "headline_multiplier": results[-1]["linear_multiplier"],
        "queries_with_clicks_delta": [
            results[0]["non_brand_queries_with_clicks"],
            results[-1]["non_brand_queries_with_clicks"],
        ],
    }
    trend = summarize_ai_trend(results)
    if trend is not None:
        out["ai_search_trend"] = trend
    return out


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


def classify_ai_pages(
    ai_source: Any,
    overall_pages: list[dict[str, Any]] | None,
    t1_re: re.Pattern[str],
    t2_paths: set[str],
    allowed_hosts: set[str] | None = None,
) -> dict[str, Any]:
    """Split generative AI clicks and impressions by track.

    Google returns no average position for AI data, so Track 4 (pages at position 4 to 15)
    uses each page's position from the overall `pages` rows. Without those rows Track 4 is
    reported as unavailable instead of zero.
    """
    try:
        rows = _ai_rows(ai_source, "ai_pages")
    except ValueError as e:
        return {"ok": False, "error": str(e)}
    positions: dict[str, Any] = {}
    for row in overall_pages or []:
        path = normalize_path(row.get("url") or "", allowed_hosts)
        if path is not None and row.get("position") is not None:
            positions[path] = row.get("position")
    joined = []
    for r in rows:
        path = normalize_path(r["url"], allowed_hosts)
        joined.append({**r, "position": positions.get(path) if path is not None else None})
    out = classify_pages(joined, t1_re, t2_paths, allowed_hosts)
    if not overall_pages:
        out["track_4"] = {"status": "unavailable", "reason": "needs overall page rows with position"}
    out["note"] = AI_SCOPE_NOTE
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Compute weekly non-brand SEO scoreboard")
    parser.add_argument("--brand-regex", required=True, help="Case-insensitive regex matching brand queries")
    parser.add_argument("--weeks", required=True, help="JSON file with weekly query blocks")
    parser.add_argument("--t1-regex", default=DEFAULT_T1_PATTERN, help="Regex for Track 1 category/competitor paths")
    args = parser.parse_args(argv)

    with open(args.weeks, "r", encoding="utf-8") as f:
        payload = json.load(f)

    brand_re = re.compile(args.brand_regex, re.IGNORECASE)
    hosts = set(h.lower() for h in (payload.get("allowed_hosts") or [])) or None
    out = compute_linear_curve(payload.get("weeks") or [], brand_re, hosts)
    if out.get("ok"):
        t1_re = re.compile(args.t1_regex)
        t2_paths = set(payload.get("t2_paths") or [])
        if "pages" in payload:
            out["tracks"] = classify_pages(payload["pages"], t1_re, t2_paths, hosts)
        if "ai_pages" in payload:
            out["tracks_ai"] = classify_ai_pages(
                payload["ai_pages"], payload.get("pages"), t1_re, t2_paths, hosts
            )

    print(json.dumps(out, indent=2, ensure_ascii=False))
    return 0 if out.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
