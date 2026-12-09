import io
import json
import os
import re
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from unittest import mock

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from scripts.watch_guardrail import (
    evaluate_regression,
    evaluate_watch_item,
    fetch_page,
    inspect_html,
    main as watch_main,
)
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
        self.assertEqual(ok_res["status"], "ok")
        self.assertFalse(ok_res["anomaly"])
        self.assertEqual(ok_res["recommendation"], "keep_watching")

        drop_res = evaluate_regression(40, 22, 1200, 810, drop_threshold_pct=25.0)
        self.assertEqual(drop_res["status"], "anomaly")
        self.assertTrue(drop_res["anomaly"])
        self.assertEqual(drop_res["recommendation"], "alert_owner_for_rollback")
        self.assertEqual(len(drop_res["alerts"]), 2)

        zero_base = evaluate_regression(0, 0, 0, 0, drop_threshold_pct=25.0, min_baseline_impressions=0)
        self.assertEqual(zero_base["status"], "ok")
        self.assertFalse(zero_base["anomaly"])

    def test_missing_gsc_counts_wait_for_data_while_confirmed_zeros_alert(self) -> None:
        missing_both = evaluate_regression(40, None, 200, None, drop_threshold_pct=25.0)
        self.assertEqual(missing_both["status"], "waiting_for_data")
        self.assertFalse(missing_both["anomaly"])
        self.assertEqual(missing_both["recommendation"], "waiting_for_data")
        self.assertEqual(missing_both["alerts"], [])
        self.assertIsNone(missing_both["click_delta_pct"])
        self.assertIsNone(missing_both["impr_delta_pct"])

        missing_one = evaluate_regression(40, None, 200, 210, drop_threshold_pct=25.0)
        self.assertEqual(missing_one["status"], "waiting_for_data")
        self.assertFalse(missing_one["anomaly"])
        self.assertIn("current_clicks_7d", missing_one["reason"])

        confirmed_zero = evaluate_regression(40, 0, 200, 0, drop_threshold_pct=25.0)
        self.assertEqual(confirmed_zero["status"], "anomaly")
        self.assertTrue(confirmed_zero["anomaly"])
        self.assertEqual(confirmed_zero["recommendation"], "alert_owner_for_rollback")
        self.assertEqual(confirmed_zero["click_delta_pct"], -100.0)
        self.assertEqual(confirmed_zero["impr_delta_pct"], -100.0)
        self.assertEqual(len(confirmed_zero["alerts"]), 2)

    def test_incomplete_traffic_window_and_gsc_lag_wait_for_data(self) -> None:
        flagged = evaluate_regression(40, 0, 200, 0, window_complete=False)
        self.assertEqual(flagged["status"], "waiting_for_data")
        self.assertFalse(flagged["anomaly"])

        partial_days = evaluate_regression(40, 12, 200, 60, current_window_days=3, required_window_days=7)
        self.assertEqual(partial_days["status"], "waiting_for_data")
        self.assertFalse(partial_days["anomaly"])
        self.assertIn("3/7", partial_days["reason"])

        # Shipped Dec 1: 7 full post-publish days are Dec 2..Dec 8.
        # With 3-day GSC lag, Dec 10 only has 6 finalized days (through Dec 7); Dec 11 has 7.
        too_early = evaluate_regression(
            40, 0, 200, 0, shipped_at="2026-12-01", as_of="2026-12-10", gsc_lag_days=3
        )
        self.assertEqual(too_early["status"], "waiting_for_data")
        self.assertFalse(too_early["anomaly"])
        self.assertIn("6/7", too_early["reason"])

        complete_window = evaluate_regression(
            40, 0, 200, 0, shipped_at="2026-12-01", as_of="2026-12-11", gsc_lag_days=3
        )
        self.assertEqual(complete_window["status"], "anomaly")
        self.assertTrue(complete_window["anomaly"])
        self.assertEqual(complete_window["recommendation"], "alert_owner_for_rollback")

    def test_watch_item_keeps_live_checks_running_while_waiting_for_data(self) -> None:
        good_html = """<!doctype html><html><head>
        <title>Weekly SEO Audit Template</title>
        <meta name="description" content="Weekly audit checklist." />
        <link rel="canonical" href="https://example.com/templates/weekly-seo-audit" />
        </head></html>"""
        item = {
            "ref": "ACT-201",
            "url": "https://example.com/templates/weekly-seo-audit",
            "expected_title": "Weekly SEO Audit",
            "baseline_clicks_7d": 40,
            "baseline_impr_7d": 200,
        }
        with mock.patch("scripts.watch_guardrail.fetch_page", return_value=(True, 200, good_html)):
            res = evaluate_watch_item(item, dry_run=False)
        self.assertTrue(res["live_check"]["ok"])
        self.assertEqual(res["live_check"]["status"], 200)
        self.assertEqual(res["traffic_check"]["status"], "waiting_for_data")
        self.assertFalse(res["traffic_check"]["anomaly"])

        with mock.patch("scripts.watch_guardrail.fetch_page", return_value=(False, 500, "HTTP Error 500")):
            broken = evaluate_watch_item(item, dry_run=False)
        self.assertFalse(broken["live_check"]["ok"])
        self.assertEqual(broken["traffic_check"]["status"], "waiting_for_data")

    def test_watch_cli_handles_waiting_confirmed_zero_and_gsc_error(self) -> None:
        payload = {
            "watch_items": [
                {
                    "ref": "ACT-MISSING",
                    "url": "https://example.com/a",
                    "baseline_clicks_7d": 40,
                    "baseline_impr_7d": 200,
                },
                {
                    "ref": "ACT-ZERO",
                    "url": "https://example.com/b",
                    "baseline_clicks_7d": 40,
                    "current_clicks_7d": 0,
                    "baseline_impr_7d": 200,
                    "current_impr_7d": 0,
                },
            ]
        }
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tmp:
            json.dump(payload, tmp)
            tmp_path = tmp.name
        try:
            buf = io.StringIO()
            with redirect_stdout(buf):
                rc = watch_main(["--baseline", tmp_path, "--dry-run"])
            self.assertEqual(rc, 0)
            out = json.loads(buf.getvalue())
            self.assertTrue(out["ok"])
            self.assertEqual(out["results"][0]["traffic_check"]["status"], "waiting_for_data")
            self.assertFalse(out["results"][0]["traffic_check"]["anomaly"])
            self.assertEqual(out["results"][1]["traffic_check"]["status"], "anomaly")
            self.assertTrue(out["results"][1]["traffic_check"]["anomaly"])
        finally:
            os.unlink(tmp_path)

        err_payload = {
            "watch_items": [
                {
                    "ref": "ACT-ERR",
                    "url": "https://example.com/c",
                    "baseline_clicks_7d": 40,
                    "baseline_impr_7d": 200,
                    "gsc_ok": False,
                    "gsc_error": "GSC token expired",
                }
            ]
        }
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tmp:
            json.dump(err_payload, tmp)
            err_path = tmp.name
        try:
            buf = io.StringIO()
            with redirect_stdout(buf):
                rc = watch_main(["--baseline", err_path, "--dry-run"])
            self.assertEqual(rc, 1)
            out = json.loads(buf.getvalue())
            self.assertFalse(out["ok"])
            self.assertEqual(out["results"][0]["traffic_check"]["status"], "data_error")
            self.assertEqual(out["results"][0]["traffic_check"]["recommendation"], "investigate_data_source")
            self.assertFalse(out["results"][0]["traffic_check"]["anomaly"])
            self.assertIn("GSC token expired", out["results"][0]["traffic_check"]["error"])
        finally:
            os.unlink(err_path)

    def test_watch_edge_cases_validation_and_malformed_payloads(self) -> None:
        # traffic_error alone triggers data_error
        err_item = evaluate_watch_item(
            {"ref": "ACT-T", "url": "https://example.com/a", "traffic_error": "quota exceeded"},
            dry_run=True,
        )
        self.assertEqual(err_item["traffic_check"]["status"], "data_error")
        self.assertIn("quota exceeded", err_item["traffic_check"]["error"])

        # Non-boolean gsc_ok/traffic_ok -> data_error
        bad_flag = evaluate_watch_item(
            {"ref": "ACT-F", "url": "https://example.com/a", "gsc_ok": "false"},
            dry_run=True,
        )
        self.assertEqual(bad_flag["traffic_check"]["status"], "data_error")

        # window_complete=True with missing counts -> data_error (cannot wait forever)
        with self.assertRaises(ValueError):
            evaluate_regression(40, None, 200, None, window_complete=True)

        # shipped_at without as_of still enforces the window check (future ship date waits)
        future_ship = evaluate_regression(40, 0, 200, 0, shipped_at="2099-01-01")
        self.assertEqual(future_ship["status"], "waiting_for_data")
        self.assertFalse(future_ship["anomaly"])

        # Invalid dates are caught even when window_complete is True
        with self.assertRaises(ValueError):
            evaluate_regression(40, 40, 200, 200, shipped_at="not-a-date", window_complete=True)
        with self.assertRaises(ValueError):
            evaluate_regression(40, 40, 200, 200, as_of="2026-02-30")

        # Invalid numeric config params and parsed inputs are rejected
        with self.assertRaises(ValueError):
            evaluate_regression(40, 20, 200, 100, drop_threshold_pct=float("nan"))
        with self.assertRaises(ValueError):
            evaluate_regression(40, 20, 200, 100, drop_threshold_pct=-5.0)
        with self.assertRaises(ValueError):
            evaluate_regression(40, True, 200, 100)
        with self.assertRaises(ValueError):
            evaluate_regression(40, -1, 200, 100)
        with self.assertRaises(ValueError):
            evaluate_regression(40, 1.5, 200, 100)

        # Empty string counts treat as missing (waiting_for_data), string "0" is confirmed zero
        empty_str = evaluate_regression(40, "", 200, "")
        self.assertEqual(empty_str["status"], "waiting_for_data")
        str_zero = evaluate_regression(40, "0", 200, "0")
        self.assertEqual(str_zero["status"], "anomaly")

        # window_days: 0 in JSON -> data_error
        bad_win = evaluate_watch_item(
            {
                "ref": "ACT-W",
                "url": "https://example.com/a",
                "baseline_clicks_7d": 40,
                "current_clicks_7d": 40,
                "baseline_impr_7d": 200,
                "current_impr_7d": 200,
                "window_days": 0,
            },
            dry_run=True,
        )
        self.assertEqual(bad_win["traffic_check"]["status"], "data_error")

        # Non-dict watch item and non-string URL fail cleanly without crashing
        non_dict = evaluate_watch_item("not-a-dict", dry_run=True)
        self.assertFalse(non_dict["live_check"]["ok"])
        self.assertEqual(non_dict["traffic_check"]["status"], "data_error")

        ok_url, status_url, err_url = fetch_page(123)
        self.assertFalse(ok_url)
        self.assertIsNone(status_url)
        self.assertIn("invalid URL", err_url)

        # Malformed baseline JSON root and non-list watch_items exit 1 with ok=false
        for bad_payload in ([], {"watch_items": "oops"}):
            with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tmp:
                json.dump(bad_payload, tmp)
                bad_path = tmp.name
            try:
                buf = io.StringIO()
                with redirect_stdout(buf):
                    rc = watch_main(["--baseline", bad_path, "--dry-run"])
                self.assertEqual(rc, 1)
                parsed = json.loads(buf.getvalue())
                self.assertFalse(parsed["ok"])
            finally:
                os.unlink(bad_path)


if __name__ == "__main__":
    unittest.main()
