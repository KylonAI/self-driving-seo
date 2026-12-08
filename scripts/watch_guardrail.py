#!/usr/bin/env python3
"""14-day post-publish SEO watch & regression guardrail.

Checks live HTML SEO tags (HTTP 200, title, meta description, canonical, valid JSON-LD)
and compares post-publish Search Console clicks/impressions against baseline.
"""
from __future__ import annotations

import argparse
import json
import re
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser
from typing import Any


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
    baseline_clicks: int,
    current_clicks: int,
    baseline_impressions: int,
    current_impressions: int,
    drop_threshold_pct: float = 25.0,
    min_baseline_impressions: int = 100,
) -> dict[str, Any]:
    alerts = []
    click_delta_pct = None
    impr_delta_pct = None

    if baseline_clicks >= 10:
        click_delta_pct = round(100.0 * (current_clicks - baseline_clicks) / baseline_clicks, 1)
        if click_delta_pct <= -drop_threshold_pct:
            alerts.append(f"clicks dropped {click_delta_pct}% ({baseline_clicks} -> {current_clicks})")

    if baseline_impressions > 0 and baseline_impressions >= min_baseline_impressions:
        impr_delta_pct = round(100.0 * (current_impressions - baseline_impressions) / baseline_impressions, 1)
        if impr_delta_pct <= -drop_threshold_pct:
            alerts.append(f"impressions dropped {impr_delta_pct}% ({baseline_impressions} -> {current_impressions})")

    return {
        "anomaly": len(alerts) > 0,
        "recommendation": "alert_owner_for_rollback" if alerts else "keep_watching",
        "click_delta_pct": click_delta_pct,
        "impr_delta_pct": impr_delta_pct,
        "alerts": alerts,
    }


def fetch_page(url: str, timeout: int = 15) -> tuple[bool, int | None, str]:
    parsed = urllib.parse.urlparse(url or "")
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


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="14-day post-publish SEO watch guardrail")
    parser.add_argument("--baseline", required=True, help="JSON file of shipped pages under 14-day watch")
    parser.add_argument("--drop-threshold", type=float, default=25.0, help="Alert threshold percentage drop")
    parser.add_argument("--dry-run", action="store_true", help="Skip live HTTP fetches; evaluate supplied fixtures only")
    args = parser.parse_args(argv)

    with open(args.baseline, "r", encoding="utf-8") as f:
        items = json.load(f).get("watch_items") or []

    results = []
    for item in items:
        reg = evaluate_regression(
            baseline_clicks=int(item.get("baseline_clicks_7d") or 0),
            current_clicks=int(item.get("current_clicks_7d") or 0),
            baseline_impressions=int(item.get("baseline_impr_7d") or 0),
            current_impressions=int(item.get("current_impr_7d") or 0),
            drop_threshold_pct=args.drop_threshold,
        )
        url = item.get("url")
        live_check: dict[str, Any]
        if args.dry_run:
            live_check = {"skipped": True, "reason": "dry-run"}
        elif not url:
            live_check = {"ok": False, "status": None, "error": "missing url"}
        else:
            ok, status, body = fetch_page(url)
            if not ok:
                live_check = {"ok": False, "status": status, "error": body}
            else:
                live_check = {"status": status, **inspect_html(body, item.get("expected_title"))}
        results.append({
            "ref": item.get("ref"),
            "url": url,
            "live_check": live_check,
            "traffic_check": reg,
        })

    all_live_ok = all(r["live_check"].get("ok", True) for r in results)
    print(json.dumps({"ok": all_live_ok, "checked": len(results), "results": results}, indent=2))
    return 0 if all_live_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
