import json
import os
import re
import sys
import unittest

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from scripts.watch_guardrail import evaluate_regression, fetch_page, inspect_html
from scripts.weekly_scoreboard import DEFAULT_T1_PATTERN, classify_pages, compute_linear_curve

FIXTURES = os.path.join(os.path.dirname(__file__), "fixtures")


class TestSelfDrivingSeoEngine(unittest.TestCase):
    def test_brand_filtering_and_linear_multiplier(self) -> None:
        with open(os.path.join(FIXTURES, "weeks_sample.json"), "r", encoding="utf-8") as f:
            data = json.load(f)
        brand_re = re.compile(r"acme|akme", re.IGNORECASE)
        res = compute_linear_curve(data["weeks"], brand_re)
        self.assertTrue(res["ok"])
        self.assertEqual(res["weeks"][0]["non_brand_clicks"], 5)
        self.assertEqual(res["weeks"][1]["non_brand_clicks"], 20)
        self.assertEqual(res["headline_multiplier"], 4.0)
        self.assertEqual(res["queries_with_clicks_delta"], [2, 3])

    def test_failed_or_missing_queries_never_becomes_zero(self) -> None:
        brand_re = re.compile(r"acme", re.IGNORECASE)
        res = compute_linear_curve([{"ok": False, "error": "GSC token expired"}], brand_re)
        self.assertFalse(res["ok"])
        self.assertIn("GSC token expired", res["error"])

        res_missing = compute_linear_curve([{"start": "2026-11-09", "end": "2026-11-15"}], brand_re)
        self.assertFalse(res_missing["ok"])
        self.assertIn("missing queries list", res_missing["error"])

    def test_track_classification_handles_trailing_slash_and_null_position(self) -> None:
        with open(os.path.join(FIXTURES, "weeks_sample.json"), "r", encoding="utf-8") as f:
            data = json.load(f)
        pages = list(data["pages"]) + [{"url": "https://example.com/blog/null-pos", "clicks": 1, "impressions": 10, "position": None}]
        res = classify_pages(
            pages,
            re.compile(DEFAULT_T1_PATTERN),
            {"/templates/weekly-seo-audit/"},
            {"example.com", "www.example.com"},
        )
        self.assertEqual(res["track_1"]["clicks"], 14)
        self.assertEqual(res["track_2"]["clicks"], 9)
        self.assertEqual(res["track_4"]["clicks"], 11)
        self.assertEqual(res["site_total"]["clicks"], 155)

    def test_html_tag_verification_ignores_svg_title_and_validates_json_ld(self) -> None:
        good_html = """<!doctype html><html><head>
        <title>Track Non-Brand SEO Growth</title>
        <meta name="description" content="Measure non-brand Google clicks on a linear scale." />
        <link rel="canonical" href="https://example.com/blog/non-brand-seo" />
        <script type="application/ld+json">{"@type":"FAQPage"}</script>
        </head><body><svg><title>Icon Title</title></svg></body></html>"""
        res = inspect_html(good_html, expected_title_substring="Non-Brand SEO")
        self.assertTrue(res["ok"])
        self.assertEqual(res["title"], "Track Non-Brand SEO Growth")
        self.assertEqual(res["json_ld_blocks"], 1)

        bad_ld_html = """<html><head>
        <title>Track Non-Brand SEO Growth</title>
        <meta name="description" content="ok" />
        <link rel="canonical" href="https://example.com/x" />
        <script type="application/ld+json">{broken json</script>
        </head></html>"""
        res_ld = inspect_html(bad_ld_html)
        self.assertFalse(res_ld["ok"])
        self.assertTrue(any("invalid JSON-LD" in i for i in res_ld["issues"]))

    def test_fetch_page_rejects_non_http_schemes(self) -> None:
        ok, status, err = fetch_page("file:///etc/passwd")
        self.assertFalse(ok)
        self.assertIsNone(status)
        self.assertIn("unsupported", err)

    def test_regression_guardrail(self) -> None:
        ok_res = evaluate_regression(20, 28, 600, 790, drop_threshold_pct=25.0)
        self.assertFalse(ok_res["anomaly"])
        self.assertEqual(ok_res["recommendation"], "keep_watching")

        drop_res = evaluate_regression(40, 22, 1200, 810, drop_threshold_pct=25.0)
        self.assertTrue(drop_res["anomaly"])
        self.assertEqual(drop_res["recommendation"], "alert_owner_for_rollback")
        self.assertEqual(len(drop_res["alerts"]), 2)

        zero_base = evaluate_regression(0, 0, 0, 0, drop_threshold_pct=25.0, min_baseline_impressions=0)
        self.assertFalse(zero_base["anomaly"])


if __name__ == "__main__":
    unittest.main()
