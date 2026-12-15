#!/usr/bin/env python3
"""14-day post-publish SEO watch & regression guardrail.

Checks live HTML SEO tags (HTTP 200, title, meta description, canonical, valid JSON-LD)
and compares post-publish Search Console clicks/impressions against baseline. When a watch
item carries generative AI counts (Search Console scope=generativeAi), the same check runs
separately on AI Overviews / AI Mode clicks and impressions.
"""
from __future__ import annotations

import argparse
from datetime import date, datetime, timedelta, timezone
import json
import math
import re
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser
from typing import Any

ISO_DATE_RE = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")


def _parse_optional_non_negative_int(value: Any, field_name: str) -> int | None:
    if value is None:
        return None
    if isinstance(value, bool):
        raise ValueError(f"{field_name} must be a non-negative integer, got boolean")
    if isinstance(value, int):
        parsed = value
    elif isinstance(value, float):
        if not math.isfinite(value) or not value.is_integer():
            raise ValueError(f"{field_name} must be an integer, got {value!r}")
        parsed = int(value)
    elif isinstance(value, str):
        stripped = value.strip()
        if stripped == "":
            return None
        try:
            parsed = int(stripped)
        except ValueError as exc:
            raise ValueError(f"{field_name} must be an integer, got {value!r}") from exc
    else:
        raise ValueError(f"{field_name} must be an integer, got {type(value).__name__}")
    if parsed < 0:
        raise ValueError(f"{field_name} must be >= 0, got {parsed}")
    return parsed


def _parse_optional_bool(value: Any, field_name: str) -> bool | None:
    if value is None:
        return None
    if isinstance(value, bool):
        return value
    raise ValueError(f"{field_name} must be a boolean, got {type(value).__name__}")


def _parse_iso_date(value: Any, field_name: str) -> date:
    if not isinstance(value, str):
        raise ValueError(f"{field_name} must be a YYYY-MM-DD date string")
    stripped = value.strip()
    if not ISO_DATE_RE.match(stripped):
        raise ValueError(f"{field_name} must be a YYYY-MM-DD date string, got {value!r}")
    return date.fromisoformat(stripped)


def _waiting_result(reason: str) -> dict[str, Any]:
    return {
        "status": "waiting_for_data",
        "anomaly": False,
        "recommendation": "waiting_for_data",
        "reason": reason,
        "click_delta_pct": None,
        "impr_delta_pct": None,
        "alerts": [],
    }


def _data_error_result(error: str) -> dict[str, Any]:
    return {
        "status": "data_error",
        "anomaly": False,
        "recommendation": "investigate_data_source",
        "error": error,
        "click_delta_pct": None,
        "impr_delta_pct": None,
        "alerts": [],
    }


class SeoTagParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self._svg_depth = 0
        self._in_title = False
        self._captured_title = False
        self._in_ld = False
        self._ld_buf: list[str] = []
        self.title_parts: list[str] = []
        self.meta_description: str | None = None
        self.canonical: str | None = None
        self.json_ld_count = 0
        self.invalid_json_ld = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        t = tag.lower()
        if t == "svg":
            self._svg_depth += 1
        elif t == "title" and self._svg_depth == 0 and not self._captured_title:
            self._in_title = True
        elif t == "meta" and attr_map.get("name", "").lower() == "description":
            self.meta_description = attr_map.get("content", "").strip()
        elif t == "link" and "canonical" in attr_map.get("rel", "").lower().split():
            self.canonical = attr_map.get("href", "").strip()
        elif t == "script" and attr_map.get("type", "").lower() == "application/ld+json":
            self._in_ld = True
            self._ld_buf = []
            self.json_ld_count += 1

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t == "svg" and self._svg_depth > 0:
            self._svg_depth -= 1
        elif t == "title" and self._in_title:
            self._in_title = False
            self._captured_title = True
        elif t == "script" and self._in_ld:
            self._in_ld = False
            raw = "".join(self._ld_buf).strip()
            try:
                json.loads(raw)
            except json.JSONDecodeError:
                self.invalid_json_ld += 1

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.title_parts.append(data)
        elif self._in_ld:
            self._ld_buf.append(data)

    @property
    def title(self) -> str:
        return re.sub(r"\s+", " ", "".join(self.title_parts)).strip()


def inspect_html(html: str, expected_title_substring: str | None = None) -> dict[str, Any]:
    parser = SeoTagParser()
    parser.feed(html)
    issues = []
    if not parser.title:
        issues.append("missing <title>")
    elif expected_title_substring is not None:
        if not isinstance(expected_title_substring, str):
            issues.append("invalid expected_title (must be a string)")
        elif expected_title_substring and expected_title_substring.lower() not in parser.title.lower():
            issues.append(f"title missing expected text: {expected_title_substring}")
    if not parser.meta_description:
        issues.append("missing meta description")
    if not parser.canonical:
        issues.append("missing canonical link")
    if parser.invalid_json_ld > 0:
        issues.append(f"invalid JSON-LD syntax ({parser.invalid_json_ld} block(s))")
    return {
        "ok": len(issues) == 0,
        "title": parser.title,
        "meta_description_len": len(parser.meta_description or ""),
        "canonical": parser.canonical,
        "json_ld_blocks": parser.json_ld_count,
        "issues": issues,
    }


def evaluate_regression(
    baseline_clicks: int | None,
    current_clicks: int | None,
    baseline_impressions: int | None,
    current_impressions: int | None,
    drop_threshold_pct: float = 25.0,
    min_baseline_impressions: int = 100,
    *,
    window_complete: bool | None = None,
    current_window_days: int | None = None,
    required_window_days: int = 7,
    shipped_at: str | None = None,
    as_of: str | None = None,
    gsc_lag_days: int = 3,
) -> dict[str, Any]:
    if isinstance(drop_threshold_pct, bool) or not isinstance(drop_threshold_pct, (int, float)):
        raise ValueError(f"drop_threshold_pct must be a finite number >= 0, got {drop_threshold_pct!r}")
    if not math.isfinite(drop_threshold_pct) or drop_threshold_pct < 0:
        raise ValueError(f"drop_threshold_pct must be a finite number >= 0, got {drop_threshold_pct!r}")
    if isinstance(min_baseline_impressions, bool) or not isinstance(min_baseline_impressions, int) or min_baseline_impressions < 0:
        raise ValueError(f"min_baseline_impressions must be an integer >= 0, got {min_baseline_impressions!r}")
    if isinstance(required_window_days, bool) or not isinstance(required_window_days, int) or required_window_days < 1:
        raise ValueError(f"required_window_days must be an integer >= 1, got {required_window_days!r}")
    if isinstance(gsc_lag_days, bool) or not isinstance(gsc_lag_days, int) or gsc_lag_days < 0:
        raise ValueError(f"gsc_lag_days must be an integer >= 0, got {gsc_lag_days!r}")

    parsed_window_complete = _parse_optional_bool(window_complete, "window_complete")
    parsed_window_days = _parse_optional_non_negative_int(current_window_days, "current_window_days")
    parsed_base_clicks = _parse_optional_non_negative_int(baseline_clicks, "baseline_clicks_7d")
    parsed_cur_clicks = _parse_optional_non_negative_int(current_clicks, "current_clicks_7d")
    parsed_base_impr = _parse_optional_non_negative_int(baseline_impressions, "baseline_impr_7d")
    parsed_cur_impr = _parse_optional_non_negative_int(current_impressions, "current_impr_7d")

    shipped_date = _parse_iso_date(shipped_at, "shipped_at") if shipped_at is not None else None
    as_of_date = _parse_iso_date(as_of, "as_of") if as_of is not None else None
    if shipped_date is not None and as_of_date is None:
        as_of_date = datetime.now(timezone.utc).date()

    if parsed_window_complete is False:
        return _waiting_result("traffic window marked incomplete")

    if parsed_window_days is not None and parsed_window_days < required_window_days:
        return _waiting_result(
            f"traffic window incomplete ({parsed_window_days}/{required_window_days} complete days)"
        )

    if (
        shipped_date is not None
        and as_of_date is not None
        and parsed_window_complete is not True
        and parsed_window_days is None
    ):
        finalized_end = as_of_date - timedelta(days=gsc_lag_days)
        finalized_days = max(0, (finalized_end - shipped_date).days)
        if finalized_days < required_window_days:
            return _waiting_result(
                f"traffic window incomplete ({finalized_days}/{required_window_days} finalized days "
                f"as of {as_of_date.isoformat()}, accounting for {gsc_lag_days}-day Search Console lag)"
            )

    missing_fields = []
    if parsed_base_clicks is None:
        missing_fields.append("baseline_clicks_7d")
    if parsed_base_impr is None:
        missing_fields.append("baseline_impr_7d")
    if parsed_cur_clicks is None:
        missing_fields.append("current_clicks_7d")
    if parsed_cur_impr is None:
        missing_fields.append("current_impr_7d")
    if missing_fields:
        if parsed_window_complete is True:
            raise ValueError(
                f"window_complete is true but Search Console counts are missing: {', '.join(missing_fields)}"
            )
        return _waiting_result(f"missing Search Console counts: {', '.join(missing_fields)}")

    alerts = []
    click_delta_pct = None
    impr_delta_pct = None

    if parsed_base_clicks >= 10:
        click_delta_pct = round(100.0 * (parsed_cur_clicks - parsed_base_clicks) / parsed_base_clicks, 1)
        if click_delta_pct <= -drop_threshold_pct:
            alerts.append(f"clicks dropped {click_delta_pct}% ({parsed_base_clicks} -> {parsed_cur_clicks})")

    if parsed_base_impr > 0 and parsed_base_impr >= min_baseline_impressions:
        impr_delta_pct = round(100.0 * (parsed_cur_impr - parsed_base_impr) / parsed_base_impr, 1)
        if impr_delta_pct <= -drop_threshold_pct:
            alerts.append(f"impressions dropped {impr_delta_pct}% ({parsed_base_impr} -> {parsed_cur_impr})")

    return {
        "status": "anomaly" if alerts else "ok",
        "anomaly": len(alerts) > 0,
        "recommendation": "alert_owner_for_rollback" if alerts else "keep_watching",
        "click_delta_pct": click_delta_pct,
        "impr_delta_pct": impr_delta_pct,
        "alerts": alerts,
    }


def fetch_page(url: Any, timeout: int = 15) -> tuple[bool, int | None, str]:
    if not isinstance(url, str):
        return False, None, f"unsupported or invalid URL: {url!r}"
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return False, None, f"unsupported or invalid URL: {url}"
    req = urllib.request.Request(url, headers={"User-Agent": "self-driving-seo-watch/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return True, resp.status, resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        return False, e.code, str(e)
    except Exception as e:
        return False, None, str(e)


def _extract_error_message(item: dict[str, Any]) -> str | None:
    for key in ("gsc_error", "traffic_error"):
        val = item.get(key)
        if val is None:
            continue
        if isinstance(val, str):
            stripped = val.strip()
            if stripped:
                return stripped
            continue
        return str(val)
    return None


AI_FIELDS = (
    "baseline_ai_clicks_7d",
    "current_ai_clicks_7d",
    "baseline_ai_impr_7d",
    "current_ai_impr_7d",
    "ai_gsc_error",
)


_AI_FIELD_RENAMES = {
    "baseline_clicks_7d": "baseline_ai_clicks_7d",
    "current_clicks_7d": "current_ai_clicks_7d",
    "baseline_impr_7d": "baseline_ai_impr_7d",
    "current_impr_7d": "current_ai_impr_7d",
}


def _ai_field_names(message: str) -> str:
    """Messages from evaluate_regression name the main fields; point them at the AI fields instead."""
    return re.sub(
        r"\b(baseline_clicks_7d|current_clicks_7d|baseline_impr_7d|current_impr_7d)\b",
        lambda m: _AI_FIELD_RENAMES[m.group(1)],
        message,
    )


def _ai_traffic_check(
    item: dict[str, Any],
    *,
    drop_threshold_pct: float,
    required_days: int,
    lag_days: int,
    as_of: str | None,
) -> dict[str, Any]:
    """Regression check on generative AI clicks/impressions. Items without AI fields are not tracked."""
    if not any(k in item for k in AI_FIELDS):
        return {"status": "not_tracked"}
    err = item.get("ai_gsc_error")
    if err is not None and (not isinstance(err, str) or err.strip()):
        return _data_error_result(str(err).strip())
    try:
        res = evaluate_regression(
            baseline_clicks=item.get("baseline_ai_clicks_7d"),
            current_clicks=item.get("current_ai_clicks_7d"),
            baseline_impressions=item.get("baseline_ai_impr_7d"),
            current_impressions=item.get("current_ai_impr_7d"),
            drop_threshold_pct=drop_threshold_pct,
            window_complete=item.get("window_complete"),
            current_window_days=item.get("current_window_days"),
            required_window_days=required_days,
            shipped_at=item.get("shipped_at"),
            as_of=as_of,
            gsc_lag_days=lag_days,
        )
    except ValueError as e:
        return _data_error_result(_ai_field_names(f"AI counts: {e}"))
    for key in ("reason", "error"):
        if isinstance(res.get(key), str):
            res[key] = _ai_field_names(res[key])
    res["alerts"] = [f"AI {a}" for a in res["alerts"]]
    return res


def evaluate_watch_item(
    item: Any,
    *,
    drop_threshold_pct: float = 25.0,
    window_days: int = 7,
    gsc_lag_days: int = 3,
    as_of: str | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    if not isinstance(item, dict):
        return {
            "ref": None,
            "url": None,
            "live_check": {"ok": False, "status": None, "error": "watch item must be a JSON object"},
            "traffic_check": _data_error_result("watch item must be a JSON object"),
        }

    url = item.get("url")
    live_check: dict[str, Any]
    if dry_run:
        live_check = {"skipped": True, "reason": "dry-run"}
    elif not url:
        live_check = {"ok": False, "status": None, "error": "missing url"}
    else:
        ok, status, body = fetch_page(url)
        if not ok:
            live_check = {"ok": False, "status": status, "error": body}
        else:
            live_check = {"status": status, **inspect_html(body, item.get("expected_title"))}

    window_error: str | None = None
    required_days = window_days
    lag_days = gsc_lag_days
    item_as_of = item.get("as_of")
    resolved_as_of = item_as_of if item_as_of is not None else as_of
    try:
        item_window_days = _parse_optional_non_negative_int(item.get("window_days"), "window_days")
        required_days = window_days if item_window_days is None else item_window_days
        item_lag_days = _parse_optional_non_negative_int(item.get("gsc_lag_days"), "gsc_lag_days")
        lag_days = gsc_lag_days if item_lag_days is None else item_lag_days
    except ValueError as e:
        window_error = str(e)

    try:
        traffic_ok = _parse_optional_bool(item.get("traffic_ok"), "traffic_ok")
        gsc_ok = _parse_optional_bool(item.get("gsc_ok"), "gsc_ok")
        err_msg = _extract_error_message(item)
        if traffic_ok is False or gsc_ok is False or err_msg is not None:
            reg = _data_error_result(err_msg or "Search Console fetch failed")
        elif window_error is not None:
            reg = _data_error_result(window_error)
        else:
            shipped_at = item.get("shipped_at")
            reg = evaluate_regression(
                baseline_clicks=item.get("baseline_clicks_7d"),
                current_clicks=item.get("current_clicks_7d"),
                baseline_impressions=item.get("baseline_impr_7d"),
                current_impressions=item.get("current_impr_7d"),
                drop_threshold_pct=drop_threshold_pct,
                window_complete=item.get("window_complete"),
                current_window_days=item.get("current_window_days"),
                required_window_days=required_days,
                shipped_at=shipped_at,
                as_of=resolved_as_of,
                gsc_lag_days=lag_days,
            )
    except ValueError as e:
        reg = _data_error_result(str(e))

    result = {
        "ref": item.get("ref"),
        "url": url,
        "live_check": live_check,
        "traffic_check": reg,
    }
    ai_check = _data_error_result(window_error) if window_error is not None else _ai_traffic_check(
        item,
        drop_threshold_pct=drop_threshold_pct,
        required_days=required_days,
        lag_days=lag_days,
        as_of=resolved_as_of,
    )
    if ai_check.get("status") != "not_tracked" and (
        window_error is None or any(k in item for k in AI_FIELDS)
    ):
        result["ai_traffic_check"] = ai_check
    return result


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="14-day post-publish SEO watch guardrail")
    parser.add_argument("--baseline", required=True, help="JSON file of shipped pages under 14-day watch")
    parser.add_argument("--drop-threshold", type=float, default=25.0, help="Alert threshold percentage drop")
    parser.add_argument(
        "--window-days",
        type=int,
        default=7,
        help="Required complete post-publish days before evaluating traffic regression",
    )
    parser.add_argument(
        "--gsc-lag-days",
        type=int,
        default=3,
        help="Search Console reporting lag in days when evaluating shipped_at dates",
    )
    parser.add_argument(
        "--as-of",
        default=None,
        help="Reference UTC date (YYYY-MM-DD) for shipped_at window completeness checks",
    )
    parser.add_argument("--dry-run", action="store_true", help="Skip live HTTP fetches; evaluate supplied fixtures only")
    args = parser.parse_args(argv)

    if not math.isfinite(args.drop_threshold) or args.drop_threshold < 0:
        parser.error("--drop-threshold must be a finite number >= 0")
    if args.window_days < 1:
        parser.error("--window-days must be >= 1")
    if args.gsc_lag_days < 0:
        parser.error("--gsc-lag-days must be >= 0")
    if args.as_of is not None:
        try:
            _parse_iso_date(args.as_of, "--as-of")
        except ValueError as e:
            parser.error(str(e))

    with open(args.baseline, "r", encoding="utf-8") as f:
        payload = json.load(f)

    if not isinstance(payload, dict):
        print(json.dumps({"ok": False, "error": "baseline JSON root must be an object"}, indent=2))
        return 1

    items = payload.get("watch_items")
    if items is None:
        items = []
    if not isinstance(items, list):
        print(json.dumps({"ok": False, "error": "watch_items must be a list"}, indent=2))
        return 1

    results = [
        evaluate_watch_item(
            item,
            drop_threshold_pct=args.drop_threshold,
            window_days=args.window_days,
            gsc_lag_days=args.gsc_lag_days,
            as_of=args.as_of,
            dry_run=args.dry_run,
        )
        for item in items
    ]

    all_live_ok = all(r["live_check"].get("ok", True) for r in results)
    all_traffic_valid = all(
        r["traffic_check"].get("status") != "data_error"
        and (r.get("ai_traffic_check") or {}).get("status") != "data_error"
        for r in results
    )
    overall_ok = all_live_ok and all_traffic_valid
    print(json.dumps({"ok": overall_ok, "checked": len(results), "results": results}, indent=2))
    return 0 if overall_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
