#!/usr/bin/env python3
"""Compute weekly non-brand SEO growth curve and four-track Search Console splits.

Standard library only. Never emits silent zeroes when an input source fails.
"""
from __future__ import annotations

import argparse
import json
import re
from datetime import date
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


def _parse_day(value: Any, field_name: str) -> date | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError(f"{field_name} must be an ISO date (YYYY-MM-DD), got {value!r}")
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise ValueError(f"{field_name} must be an ISO date (YYYY-MM-DD), got {value!r}") from None


def _response_rows(source: Any, label: str) -> list[Any]:
    """Return the row list from a list, a raw Search Analytics response, or {"ok", "rows", "error"}.

    Google omits `rows` entirely when nothing matched, so a raw response (it always carries
    `responseAggregationType`) with no `rows` is an empty result. Any other object without
    `rows` is malformed and raises, as does a failed source, so nothing turns into a silent zero.
    """
    if isinstance(source, list):
        return source
    if not isinstance(source, dict):
        raise ValueError(f"{label} must be a list of rows or an object, got {type(source).__name__}")
    err = source.get("error")
    if source.get("ok") is False or err:
        reason = err if isinstance(err, str) else (json.dumps(err) if err else "unknown error")
        raise ValueError(f"{label} failed: {reason}")
    if "rows" not in source:
        if "responseAggregationType" in source:
            return []
        raise ValueError(
            f"{label} has no rows and is not a Search Console response "
            "(expected a list of rows, {\"rows\": [...]}, or the raw API response)"
        )
    rows = source.get("rows")
    if not isinstance(rows, list):
        raise ValueError(f"{label} rows must be a list")
    return rows


SCOPE_IGNORED_HINT = (
    "Google returns no position for scope=generativeAi, so a row with position means the "
    "request ran without the AI scope (some connectors drop the field) and these are overall numbers"
)


def _reject_position(row: dict[str, Any], label: str, i: int) -> None:
    if "position" in row:
        raise ValueError(f"{label} row {i} has position: {SCOPE_IGNORED_HINT}")


def _ai_rows(source: Any, label: str) -> list[dict[str, Any]]:
    """Page-level rows: raw Search Analytics rows (keys[0] = page URL) or simplified {url, clicks, impressions}."""
    out = []
    for i, row in enumerate(_response_rows(source, label)):
        if not isinstance(row, dict):
            raise ValueError(f"{label} row {i} must be an object")
        _reject_position(row, label, i)
        url = row.get("url")
        if url is None:
            keys = row.get("keys")
            url = keys[0] if isinstance(keys, list) and keys else None
        parsed = urlparse(url) if isinstance(url, str) else None
        if parsed is None or parsed.scheme not in ("http", "https") or not parsed.netloc:
            raise ValueError(
                f"{label} row {i} has no page URL, got {url!r} (expected dimensions=[\"page\"])"
            )
        out.append({
            "url": url,
            "clicks": _non_negative_number(row.get("clicks", 0), f"{label} row {i} clicks"),
            "impressions": _non_negative_number(row.get("impressions", 0), f"{label} row {i} impressions"),
        })
    return out


def _totals(
    source: Any, label: str, require_impressions: bool = False, ai_scope: bool = False
) -> dict[str, float]:
    """Property-level totals from a query with no dimensions.

    Accepts {"clicks": N, "impressions": N}, a raw response whose single row has no keys,
    or a raw response with no rows (a real zero). A failed source raises ValueError.
    """
    if isinstance(source, dict) and ("clicks" in source or "impressions" in source) and "rows" not in source:
        if source.get("ok") is False or source.get("error"):
            reason = source.get("error") or "unknown error"
            raise ValueError(f"{label} failed: {reason}")
        if require_impressions and "impressions" not in source:
            raise ValueError(f"{label} has no impressions")
        rows = [source]
    else:
        rows = _response_rows(source, label)
    clicks = impressions = 0.0
    for i, row in enumerate(rows):
        if not isinstance(row, dict):
            raise ValueError(f"{label} row {i} must be an object")
        if row.get("keys"):
            raise ValueError(f"{label} must come from a query with no dimensions, row {i} has keys")
        if ai_scope:
            _reject_position(row, label, i)
        clicks += _non_negative_number(row.get("clicks", 0), f"{label} clicks")
        impressions += _non_negative_number(row.get("impressions", 0), f"{label} impressions")
    return {"clicks": clicks, "impressions": impressions}


def summarize_ai_week(block: dict[str, Any], allowed_hosts: set[str] | None = None) -> dict[str, Any]:
    """Summarize one week of Search Console generative AI data (scope=generativeAi).

    The week block may carry:
      "ai_totals":   generativeAi query with no dimensions: property totals (AI clicks, impressions)
      "ai":          generativeAi query with dimensions=["page"]: top AI pages
      "site_totals": default-scope query with no dimensions: property totals for the AI share
    Totals and share come from the property-level queries. Google counts a property impression
    once even when several of its pages appear in one AI answer, so summing page rows overcounts;
    without "ai_totals" the totals fall back to page rows, labelled as such, and no share is given.
    A missing or failed source is reported as such, never as zero.
    """
    if "ai" not in block and "ai_totals" not in block:
        return {"status": "not_requested"}
    try:
        start = _parse_day(block.get("start"), "start")
        end = _parse_day(block.get("end"), "end")
    except ValueError as e:
        return {"status": "data_error", "error": str(e)}
    ai_start = date.fromisoformat(AI_DATA_START)
    if end is not None and end < ai_start:
        return {
            "status": "not_available",
            "reason": f"Search Console keeps generative AI data from {AI_DATA_START}",
        }

    try:
        rows = _ai_rows(block["ai"], "ai") if "ai" in block else []
        totals = _totals(block["ai_totals"], "ai_totals", ai_scope=True) if "ai_totals" in block else None
    except ValueError as e:
        return {"status": "data_error", "error": str(e)}

    kept = []
    for r in rows:
        path = normalize_path(r["url"], allowed_hosts)
        if path is not None:
            kept.append({**r, "path": path})
    top = sorted(kept, key=lambda r: (-r["impressions"], -r["clicks"], r["path"]))[:5]

    if totals is not None:
        basis = "property"
        clicks, impressions = int(totals["clicks"]), int(totals["impressions"])
    else:
        basis = "page_rows"
        clicks = int(sum(r["clicks"] for r in kept))
        impressions = int(sum(r["impressions"] for r in kept))

    result: dict[str, Any] = {
        "status": "ok",
        "totals_basis": basis,
        "ai_clicks": clicks,
        "ai_impressions": impressions,
        "ai_ctr_pct": round(100.0 * clicks / impressions, 2) if impressions else None,
        "ai_pages": len([r for r in kept if r["impressions"] > 0]) if "ai" in block else None,
        "ai_share_of_site_impressions_pct": None,
        "top_ai_pages": [
            {"path": r["path"], "clicks": int(r["clicks"]), "impressions": int(r["impressions"])}
            for r in top
        ],
        "includes_brand_searches": True,
    }

    if basis == "page_rows":
        result["share_status"] = "needs ai_totals (property-level generativeAi query with no dimensions)"
    elif "site_totals" not in block:
        result["share_status"] = "needs site_totals"
    else:
        try:
            site = _totals(block["site_totals"], "site_totals", require_impressions=True)
        except ValueError as e:
            result["share_status"] = "data_error"
            result["share_error"] = str(e)
        else:
            if site["impressions"] > 0:
                result["ai_share_of_site_impressions_pct"] = round(100.0 * impressions / site["impressions"], 1)
            if impressions > site["impressions"]:
                result["share_status"] = "data_error"
                result["share_error"] = (
                    f"AI impressions ({impressions}) exceed site impressions ({int(site['impressions'])}); "
                    "check that both totals cover the same window and search type"
                )
                result["ai_share_of_site_impressions_pct"] = None

    if start is not None and start < ai_start:
        result["partial_window"] = True
        result["partial_reason"] = f"window starts before {AI_DATA_START}, when Google's AI data begins"
    if impressions == 0 and not kept:
        if rows and allowed_hosts:
            result["note"] = "no AI impressions for the allowed hosts in this window"
        else:
            result["note"] = "no AI Overviews or AI Mode impressions in this window"
    return result


def summarize_ai_trend(weeks: list[dict[str, Any]]) -> dict[str, Any] | None:
    """First vs last full week with AI data. Partial windows never serve as either end."""
    with_ai = [w for w in weeks if "ai_search" in w]
    ok_weeks = [
        w for w in with_ai
        if w["ai_search"].get("status") == "ok" and not w["ai_search"].get("partial_window")
    ]
    if not ok_weeks:
        return None
    first, last = ok_weeks[0]["ai_search"], ok_weeks[-1]["ai_search"]
    same = ok_weeks[0] is ok_weeks[-1]

    def mult(a: int, b: int) -> float | None:
        return round(b / a, 2) if (a > 0 and not same) else None

    trend: dict[str, Any] = {
        "weeks_with_data": len(ok_weeks),
        "first_week": ok_weeks[0]["week"],
        "last_week": ok_weeks[-1]["week"],
        "ai_clicks": [first["ai_clicks"], last["ai_clicks"]],
        "ai_impressions": [first["ai_impressions"], last["ai_impressions"]],
        "ai_clicks_multiplier": mult(first["ai_clicks"], last["ai_clicks"]),
        "ai_impressions_multiplier": mult(first["ai_impressions"], last["ai_impressions"]),
        "note": AI_SCOPE_NOTE,
    }
    if first.get("totals_basis") != last.get("totals_basis"):
        trend["warning"] = "first and last weeks use different totals (property vs page rows); not comparable"
        trend["ai_clicks_multiplier"] = trend["ai_impressions_multiplier"] = None
    latest = with_ai[-1]
    if latest is not ok_weeks[-1]:
        trend["latest_week"] = {
            "week": latest["week"],
            "status": latest["ai_search"].get("status"),
            "error": latest["ai_search"].get("error") or latest["ai_search"].get("partial_reason"),
        }
        trend["stale"] = True
    return trend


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
    ai_errors = []
    for w in results:
        ai = w.get("ai_search") or {}
        if ai.get("status") == "data_error":
            ai_errors.append(f"week {w['week']}: {ai['error']}")
        elif ai.get("share_status") == "data_error":
            ai_errors.append(f"week {w['week']}: share: {ai['share_error']}")
    if ai_errors:
        out["ai_errors"] = ai_errors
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
    else:
        unmatched = [
            r for r in joined
            if r["position"] is None
            and r["impressions"] > 0
            and normalize_path(r["url"], allowed_hosts) is not None
        ]
        if unmatched:
            out["track_4"]["status"] = "partial"
            out["track_4"]["unmatched_pages"] = len(unmatched)
            out["track_4"]["unmatched_clicks"] = int(sum(r["clicks"] for r in unmatched))
            out["track_4"]["reason"] = "some AI pages have no position in the overall page rows"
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
    raw_hosts = payload.get("allowed_hosts")
    curve_hosts = (
        set(h.lower() for h in raw_hosts if isinstance(h, str)) or None
        if isinstance(raw_hosts, list)
        else None
    )
    out = compute_linear_curve(payload.get("weeks") or [], brand_re, curve_hosts)
    if out.get("ok") and ("pages" in payload or "ai_pages" in payload):
        hosts = set(h.lower() for h in (payload.get("allowed_hosts") or [])) or None
        t1_re = re.compile(args.t1_regex)
        t2_paths = set(payload.get("t2_paths") or [])
        if "pages" in payload:
            out["tracks"] = classify_pages(payload["pages"], t1_re, t2_paths, hosts)
        if "ai_pages" in payload:
            out["tracks_ai"] = classify_ai_pages(
                payload["ai_pages"], payload.get("pages"), t1_re, t2_paths, hosts
            )
            if out["tracks_ai"].get("ok") is False:
                out.setdefault("ai_errors", []).append(f"ai_pages: {out['tracks_ai']['error']}")

    print(json.dumps(out, indent=2, ensure_ascii=False))
    return 0 if out.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
