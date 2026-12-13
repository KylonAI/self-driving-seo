import io
import json
import os
import re
import sys
import unittest
from contextlib import redirect_stdout

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from scripts.watch_guardrail import evaluate_watch_item, main as watch_main
from scripts.weekly_scoreboard import (
    DEFAULT_T1_PATTERN,
    classify_ai_pages,
    compute_linear_curve,
    main as scoreboard_main,
    summarize_ai_week,
)

FIXTURES = os.path.join(os.path.dirname(__file__), "fixtures")
BRAND = re.compile(r"acme|akme", re.IGNORECASE)
HOSTS = {"example.com", "www.example.com"}


def load_weeks() -> dict:
    with open(os.path.join(FIXTURES, "weeks_sample.json"), "r", encoding="utf-8") as f:
        return json.load(f)


class TestAiSearchScoreboard(unittest.TestCase):
    def test_weekly_ai_numbers_and_trend(self) -> None:
        data = load_weeks()
        res = compute_linear_curve(data["weeks"], BRAND, HOSTS)
        self.assertTrue(res["ok"])
        w1, w2 = res["weeks"][0]["ai_search"], res["weeks"][1]["ai_search"]
        self.assertEqual((w1["ai_clicks"], w1["ai_impressions"]), (3, 400))
        self.assertEqual(w1["ai_share_of_site_impressions_pct"], 40.4)
        # Raw API rows (keys[0]) are read, and the other host's row is dropped
        self.assertEqual((w2["ai_clicks"], w2["ai_impressions"], w2["ai_pages"]), (9, 800, 3))
        self.assertEqual(w2["ai_ctr_pct"], 1.12)
        self.assertEqual(w2["ai_share_of_site_impressions_pct"], 53.0)
        self.assertEqual(w2["top_ai_pages"][0]["path"], "/blog/how-to-track-non-brand-seo")
        trend = res["ai_search_trend"]
        self.assertEqual(trend["ai_clicks"], [3, 9])
        self.assertEqual(trend["ai_clicks_multiplier"], 3.0)
        self.assertEqual(trend["ai_impressions_multiplier"], 2.0)
        self.assertIn("brand", trend["note"])
        # The non-brand curve is unchanged by the AI data
        self.assertEqual(res["headline_multiplier"], 4.0)

    def test_without_ai_data_output_is_unchanged(self) -> None:
        data = load_weeks()
        for w in data["weeks"]:
            w.pop("ai")
            w.pop("site_totals")
        res = compute_linear_curve(data["weeks"], BRAND)
        self.assertNotIn("ai_search", res["weeks"][0])
        self.assertNotIn("ai_search_trend", res)

    def test_failed_or_malformed_ai_source_is_reported_not_zero(self) -> None:
        failed = summarize_ai_week({"end": "2026-11-15", "ai": {"ok": False, "error": "scope not supported"}})
        self.assertEqual(failed["status"], "data_error")
        self.assertIn("scope not supported", failed["error"])
        self.assertNotIn("ai_clicks", failed)

        for bad in (
            {"ok": True},
            {"ok": True, "rows": [{"keys": [], "clicks": 1, "impressions": 2}]},
            {"ok": True, "rows": [{"url": "https://example.com/a", "clicks": -1, "impressions": 2}]},
            {"ok": True, "rows": [{"url": "https://example.com/a", "clicks": True, "impressions": 2}]},
        ):
            res = summarize_ai_week({"end": "2026-11-15", "ai": bad})
            self.assertEqual(res["status"], "data_error", bad)

        bad_totals = summarize_ai_week(
            {"end": "2026-11-15", "ai": [], "site_totals": {"impressions": "lots"}}
        )
        self.assertEqual(bad_totals["status"], "data_error")

    def test_failed_week_keeps_curve_and_trend_skips_it(self) -> None:
        data = load_weeks()
        data["weeks"][1]["ai"] = {"ok": False, "error": "quota"}
        res = compute_linear_curve(data["weeks"], BRAND, HOSTS)
        self.assertTrue(res["ok"])
        self.assertEqual(res["weeks"][1]["ai_search"]["status"], "data_error")
        self.assertEqual(res["ai_search_trend"]["weeks_with_data"], 1)

    def test_no_rows_is_a_real_zero_and_old_windows_are_unavailable(self) -> None:
        empty = summarize_ai_week({"start": "2026-11-09", "end": "2026-11-15", "ai": {"ok": True, "rows": []}})
        self.assertEqual(empty["status"], "ok")
        self.assertEqual((empty["ai_clicks"], empty["ai_impressions"]), (0, 0))
        self.assertIsNone(empty["ai_ctr_pct"])
        self.assertIn("no AI", empty["note"])

        old = summarize_ai_week({"start": "2026-05-04", "end": "2026-05-10", "ai": {"ok": True, "rows": []}})
        self.assertEqual(old["status"], "not_available")

        partial = summarize_ai_week({"start": "2026-05-15", "end": "2026-05-21", "ai": {"ok": True, "rows": []}})
        self.assertTrue(partial["partial_window"])

    def test_zero_first_week_has_no_multiplier(self) -> None:
        weeks = [
            {"start": "2026-11-09", "end": "2026-11-15", "queries": [], "ai": {"ok": True, "rows": []}},
            {
                "start": "2026-11-16",
                "end": "2026-11-22",
                "queries": [],
                "ai": [{"url": "https://example.com/a", "clicks": 2, "impressions": 40}],
            },
        ]
        trend = compute_linear_curve(weeks, BRAND)["ai_search_trend"]
        self.assertIsNone(trend["ai_clicks_multiplier"])
        self.assertEqual(trend["ai_clicks"], [0, 2])

    def test_ai_tracks_use_overall_position_for_track_4(self) -> None:
        data = load_weeks()
        res = classify_ai_pages(
            data["ai_pages"], data["pages"], re.compile(DEFAULT_T1_PATTERN), set(data["t2_paths"]), HOSTS
        )
        self.assertTrue(res["ok"])
        self.assertEqual(res["track_1"]["clicks"], 3)
        self.assertEqual(res["track_2"]["clicks"], 1)
        self.assertEqual(res["track_4"]["clicks"], 5)
        self.assertEqual(res["site_total"]["impressions"], 800)

        no_pages = classify_ai_pages(
            data["ai_pages"], None, re.compile(DEFAULT_T1_PATTERN), set(data["t2_paths"]), HOSTS
        )
        self.assertEqual(no_pages["track_4"]["status"], "unavailable")

        failed = classify_ai_pages(
            {"ok": False, "error": "403"}, data["pages"], re.compile(DEFAULT_T1_PATTERN), set(), HOSTS
        )
        self.assertFalse(failed["ok"])
        self.assertIn("403", failed["error"])

    def test_cli_includes_ai_sections(self) -> None:
        buf = io.StringIO()
        with redirect_stdout(buf):
            rc = scoreboard_main(
                ["--brand-regex", "acme|akme", "--weeks", os.path.join(FIXTURES, "weeks_sample.json")]
            )
        self.assertEqual(rc, 0)
        out = json.loads(buf.getvalue())
        self.assertIn("ai_search_trend", out)
        self.assertEqual(out["tracks_ai"]["track_4"]["clicks"], 5)


class TestAiSearchWatch(unittest.TestCase):
    def base_item(self, **extra) -> dict:
        item = {
            "ref": "ACT-1",
            "url": "https://example.com/a",
            "baseline_clicks_7d": 20,
            "current_clicks_7d": 22,
            "baseline_impr_7d": 600,
            "current_impr_7d": 610,
        }
        item.update(extra)
        return item

    def test_items_without_ai_fields_are_unchanged(self) -> None:
        res = evaluate_watch_item(self.base_item(), dry_run=True)
        self.assertNotIn("ai_traffic_check", res)

    def test_ai_drop_alerts_separately(self) -> None:
        res = evaluate_watch_item(
            self.base_item(
                baseline_ai_clicks_7d=12, current_ai_clicks_7d=6, baseline_ai_impr_7d=300, current_ai_impr_7d=280
            ),
            dry_run=True,
        )
        self.assertEqual(res["traffic_check"]["status"], "ok")
        ai = res["ai_traffic_check"]
        self.assertEqual(ai["status"], "anomaly")
        self.assertEqual(ai["recommendation"], "alert_owner_for_rollback")
        self.assertTrue(all(a.startswith("AI ") for a in ai["alerts"]))

    def test_missing_ai_counts_wait_and_errors_fail_loud(self) -> None:
        waiting = evaluate_watch_item(self.base_item(baseline_ai_impr_7d=300, current_ai_impr_7d=None), dry_run=True)
        self.assertEqual(waiting["ai_traffic_check"]["status"], "waiting_for_data")

        err = evaluate_watch_item(self.base_item(ai_gsc_error="scope=generativeAi rejected"), dry_run=True)
        self.assertEqual(err["ai_traffic_check"]["status"], "data_error")
        self.assertEqual(err["traffic_check"]["status"], "ok")

        complete_missing = evaluate_watch_item(
            self.base_item(window_complete=True, baseline_ai_impr_7d=300), dry_run=True
        )
        self.assertEqual(complete_missing["ai_traffic_check"]["status"], "data_error")

    def test_ai_check_respects_window_and_lag(self) -> None:
        res = evaluate_watch_item(
            self.base_item(
                shipped_at="2026-12-01",
                baseline_ai_impr_7d=300,
                current_ai_impr_7d=10,
                baseline_ai_clicks_7d=0,
                current_ai_clicks_7d=0,
            ),
            as_of="2026-12-06",
            dry_run=True,
        )
        self.assertEqual(res["ai_traffic_check"]["status"], "waiting_for_data")

    def test_ai_data_error_makes_cli_not_ok(self) -> None:
        import tempfile

        payload = {"watch_items": [self.base_item(ai_gsc_error="403")]}
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tmp:
            json.dump(payload, tmp)
            path = tmp.name
        try:
            buf = io.StringIO()
            with redirect_stdout(buf):
                rc = watch_main(["--baseline", path, "--dry-run"])
            self.assertEqual(rc, 1)
            self.assertFalse(json.loads(buf.getvalue())["ok"])
        finally:
            os.unlink(path)


if __name__ == "__main__":
    unittest.main()
