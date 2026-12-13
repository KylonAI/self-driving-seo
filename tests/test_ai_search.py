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
        # Totals come from the property-level ai_totals, not the sum of page rows (400)
        self.assertEqual(w1["totals_basis"], "property")
        self.assertEqual((w1["ai_clicks"], w1["ai_impressions"]), (3, 350))
        self.assertEqual(w1["ai_share_of_site_impressions_pct"], 35.4)
        # Raw API responses are read; the other host's page row is dropped from top pages
        self.assertEqual((w2["ai_clicks"], w2["ai_impressions"], w2["ai_pages"]), (9, 700, 3))
        self.assertEqual(w2["ai_ctr_pct"], 1.29)
        self.assertEqual(w2["ai_share_of_site_impressions_pct"], 46.4)
        self.assertTrue(w2["includes_brand_searches"])
        self.assertEqual(w2["top_ai_pages"][0]["path"], "/blog/how-to-track-non-brand-seo")
        trend = res["ai_search_trend"]
        self.assertEqual(trend["ai_clicks"], [3, 9])
        self.assertEqual(trend["ai_clicks_multiplier"], 3.0)
        self.assertEqual(trend["ai_impressions"], [350, 700])
        self.assertEqual(trend["ai_impressions_multiplier"], 2.0)
        self.assertNotIn("stale", trend)
        self.assertIn("brand", trend["note"])
        # The non-brand curve is unchanged by the AI data
        self.assertEqual(res["headline_multiplier"], 4.0)

    def test_without_ai_data_output_is_unchanged(self) -> None:
        data = load_weeks()
        for w in data["weeks"]:
            w.pop("ai")
            w.pop("ai_totals")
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
            {},
            {"ok": True, "data": {"rows": [{"url": "https://example.com/a", "clicks": 5, "impressions": 9}]}},
            {"ok": True, "rows": "not a list"},
            {"ok": True, "rows": [{"keys": [], "clicks": 1, "impressions": 2}]},
            {"ok": True, "rows": [{"url": "https://example.com/a", "clicks": -1, "impressions": 2}]},
            {"ok": True, "rows": [{"url": "https://example.com/a", "clicks": True, "impressions": 2}]},
        ):
            res = summarize_ai_week({"end": "2026-11-15", "ai": bad})
            self.assertEqual(res["status"], "data_error", bad)

        bad_totals = summarize_ai_week(
            {"end": "2026-11-15", "ai_totals": {"clicks": 0, "impressions": 0}, "site_totals": {"impressions": "lots"}}
        )
        self.assertEqual(bad_totals["share_status"], "data_error")
        for bad_ai_totals in (
            {"clicks": -1, "impressions": 0},
            {"error": "quota exceeded", "clicks": 0, "impressions": 0},
            {},
        ):
            res = summarize_ai_week({"end": "2026-11-15", "ai_totals": bad_ai_totals})
            self.assertEqual(res["status"], "data_error", bad_ai_totals)
        no_impr = summarize_ai_week(
            {"end": "2026-11-15", "ai_totals": {"clicks": 1, "impressions": 100}, "site_totals": {"clicks": 128}}
        )
        self.assertEqual(no_impr["share_status"], "data_error")
        self.assertIn("no impressions", no_impr["share_error"])

    def test_failed_week_keeps_curve_and_trend_skips_it(self) -> None:
        data = load_weeks()
        data["weeks"][1]["ai"] = {"ok": False, "error": "quota"}
        res = compute_linear_curve(data["weeks"], BRAND, HOSTS)
        self.assertTrue(res["ok"])
        self.assertEqual(res["weeks"][1]["ai_search"]["status"], "data_error")
        trend = res["ai_search_trend"]
        self.assertEqual(trend["weeks_with_data"], 1)
        # One week is not a trend, and the failed latest week is called out
        self.assertIsNone(trend["ai_clicks_multiplier"])
        self.assertTrue(trend["stale"])
        self.assertEqual(trend["latest_week"]["status"], "data_error")
        self.assertIn("week 2: ai failed: quota", res["ai_errors"])

    def test_rows_with_position_mean_the_ai_scope_was_dropped(self) -> None:
        # A connector that drops "scope" returns overall rows, which carry position.
        # Those must never be read as AI numbers.
        week = {"start": "2026-11-09", "end": "2026-11-15"}
        totals = {"responseAggregationType": "byProperty",
                  "rows": [{"clicks": 3045, "impressions": 64929, "ctr": 0.0469, "position": 7.6}]}
        res = summarize_ai_week({**week, "ai_totals": totals})
        self.assertEqual(res["status"], "data_error")
        self.assertIn("without the AI scope", res["error"])
        pages = {"responseAggregationType": "byPage",
                 "rows": [{"keys": ["https://example.com/"], "clicks": 9, "impressions": 90, "position": 3.1}]}
        res = summarize_ai_week({**week, "ai": pages})
        self.assertEqual(res["status"], "data_error")
        self.assertIn("ai row 0 has position", res["error"])
        # Site totals are overall data and keep their position
        ok = summarize_ai_week({**week, "ai_totals": {"clicks": 5, "impressions": 100},
                                "site_totals": totals})
        self.assertEqual(ok["status"], "ok")
        self.assertEqual(ok["ai_share_of_site_impressions_pct"], 0.2)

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


class TestAiSearchReviewFixes(unittest.TestCase):
    def test_page_rows_without_totals_are_labelled_and_give_no_share(self) -> None:
        res = summarize_ai_week({
            "end": "2026-11-15",
            "ai": [
                {"url": "https://example.com/a", "clicks": 1, "impressions": 400},
                {"url": "https://example.com/b", "clicks": 1, "impressions": 400},
                {"url": "https://example.com/c", "clicks": 1, "impressions": 400},
            ],
            "site_totals": {"impressions": 1000},
        })
        self.assertEqual(res["totals_basis"], "page_rows")
        self.assertEqual(res["ai_impressions"], 1200)
        self.assertIsNone(res["ai_share_of_site_impressions_pct"])
        self.assertIn("ai_totals", res["share_status"])

    def test_ai_above_site_impressions_is_flagged_not_shown(self) -> None:
        res = summarize_ai_week({
            "end": "2026-11-15",
            "ai_totals": {"clicks": 1, "impressions": 1200},
            "site_totals": {"impressions": 1000},
        })
        self.assertIsNone(res["ai_share_of_site_impressions_pct"])
        self.assertEqual(res["share_status"], "data_error")

    def test_raw_empty_api_response_is_a_real_zero(self) -> None:
        res = summarize_ai_week({
            "end": "2026-11-15",
            "ai": {"responseAggregationType": "byPage"},
            "ai_totals": {"responseAggregationType": "byProperty"},
            "site_totals": {"rows": [{"clicks": 10, "impressions": 500}]},
        })
        self.assertEqual(res["status"], "ok")
        self.assertEqual((res["ai_clicks"], res["ai_impressions"]), (0, 0))
        self.assertEqual(res["ai_share_of_site_impressions_pct"], 0.0)
        self.assertIn("no AI", res["note"])

    def test_failed_site_totals_or_totals_with_keys_are_reported(self) -> None:
        failed = summarize_ai_week({
            "end": "2026-11-15",
            "ai_totals": {"clicks": 1, "impressions": 10},
            "site_totals": {"ok": False, "error": "quota"},
        })
        self.assertEqual(failed["status"], "ok")
        self.assertEqual(failed["share_status"], "data_error")
        self.assertIn("quota", failed["share_error"])
        curve = compute_linear_curve(
            [{"end": "2026-11-15", "queries": [], "ai_totals": {"clicks": 1, "impressions": 10},
              "site_totals": {"ok": False, "error": "quota"}}],
            BRAND,
        )
        self.assertEqual(curve["ai_errors"], ["week 1: share: site_totals failed: quota"])

        keyed = summarize_ai_week({
            "end": "2026-11-15",
            "ai_totals": {"rows": [{"keys": ["https://example.com/a"], "clicks": 1, "impressions": 10}]},
        })
        self.assertEqual(keyed["status"], "data_error")

    def test_non_page_keys_and_bad_dates_are_errors(self) -> None:
        country = summarize_ai_week({"end": "2026-11-15", "ai": [{"keys": ["usa"], "clicks": 1, "impressions": 2}]})
        self.assertEqual(country["status"], "data_error")
        bad_date = summarize_ai_week({"end": "12/06/2026", "ai": []})
        self.assertEqual(bad_date["status"], "data_error")

    def test_partial_window_is_not_a_trend_baseline(self) -> None:
        weeks = [
            {"start": "2026-05-15", "end": "2026-05-21", "queries": [], "ai_totals": {"clicks": 4, "impressions": 40}},
            {"start": "2026-05-22", "end": "2026-05-28", "queries": [], "ai_totals": {"clicks": 7, "impressions": 70}},
            {"start": "2026-05-29", "end": "2026-06-04", "queries": [], "ai_totals": {"clicks": 14, "impressions": 140}},
        ]
        res = compute_linear_curve(weeks, BRAND)
        self.assertTrue(res["weeks"][0]["ai_search"]["partial_window"])
        trend = res["ai_search_trend"]
        self.assertEqual(trend["first_week"], 2)
        self.assertEqual(trend["ai_clicks_multiplier"], 2.0)

    def test_host_filter_note_and_unmatched_track_4(self) -> None:
        only_other = summarize_ai_week(
            {"end": "2026-11-15", "ai": [{"url": "https://other.example/a", "clicks": 1, "impressions": 5}]},
            HOSTS,
        )
        self.assertIn("allowed hosts", only_other["note"])

        res = classify_ai_pages(
            [{"url": "https://example.com/blog/x", "clicks": 5, "impressions": 50}],
            [{"url": "https://example.com/other", "clicks": 1, "impressions": 10, "position": 7.0}],
            re.compile(DEFAULT_T1_PATTERN),
            set(),
            HOSTS,
        )
        self.assertEqual(res["track_4"]["status"], "partial")
        self.assertEqual(res["track_4"]["unmatched_pages"], 1)
        self.assertEqual(res["track_4"]["unmatched_clicks"], 5)

    def test_output_without_ai_input_matches_main(self) -> None:
        data = load_weeks()
        data.pop("ai_pages")
        for w in data["weeks"]:
            for k in ("ai", "ai_totals", "site_totals"):
                w.pop(k)
        with open(os.path.join(FIXTURES, "watch_sample.json"), "r", encoding="utf-8") as f:
            watch = json.load(f)
        for item in watch["watch_items"]:
            for k in list(item):
                if "ai_" in k:
                    item.pop(k)
        import tempfile

        with tempfile.TemporaryDirectory() as tmp:
            weeks_path = os.path.join(tmp, "weeks.json")
            watch_path = os.path.join(tmp, "watch.json")
            with open(weeks_path, "w", encoding="utf-8") as f:
                json.dump(data, f)
            with open(watch_path, "w", encoding="utf-8") as f:
                json.dump(watch, f)
            buf = io.StringIO()
            with redirect_stdout(buf):
                scoreboard_main(["--brand-regex", "acme|akme", "--weeks", weeks_path])
            with open(os.path.join(FIXTURES, "expected_no_ai_scoreboard.json"), encoding="utf-8") as f:
                self.assertEqual(json.loads(buf.getvalue()), json.load(f))
            buf = io.StringIO()
            with redirect_stdout(buf):
                watch_main(["--baseline", watch_path, "--dry-run"])
            with open(os.path.join(FIXTURES, "expected_no_ai_watch.json"), encoding="utf-8") as f:
                self.assertEqual(json.loads(buf.getvalue()), json.load(f))

    def test_ai_watch_messages_name_ai_fields_and_use_item_window(self) -> None:
        item = {
            "ref": "ACT-2",
            "url": "https://example.com/a",
            "baseline_clicks_7d": 20,
            "current_clicks_7d": 20,
            "baseline_impr_7d": 600,
            "current_impr_7d": 600,
            "baseline_ai_impr_7d": 300,
        }
        res = evaluate_watch_item(item, dry_run=True)
        reason = res["ai_traffic_check"]["reason"]
        self.assertIn("current_ai_impr_7d", reason)
        self.assertNotIn(" current_impr_7d", reason)

        bad = evaluate_watch_item({**item, "current_ai_impr_7d": -1}, dry_run=True)
        self.assertIn("current_ai_impr_7d", bad["ai_traffic_check"]["error"])

        lagged = evaluate_watch_item(
            {
                **item,
                "shipped_at": "2026-12-01",
                "as_of": "2026-12-12",
                "gsc_lag_days": 6,
                "baseline_ai_clicks_7d": 0,
                "current_ai_clicks_7d": 0,
                "current_ai_impr_7d": 10,
            },
            as_of="2026-12-30",
            dry_run=True,
        )
        # Item-level as_of and lag win: 11 - 6 = 5 finalized days < 7
        self.assertEqual(lagged["ai_traffic_check"]["status"], "waiting_for_data")


if __name__ == "__main__":
    unittest.main()
