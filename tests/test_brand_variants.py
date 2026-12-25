import io
import json
import os
import re
import sys
import tempfile
import unittest
from contextlib import redirect_stdout

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from scripts.brand_variants import edit_distance, find_variants, main, suggested_regex


class TestBrandVariants(unittest.TestCase):
    def test_edit_distance(self) -> None:
        self.assertEqual(edit_distance("kylon", "kylon"), 0)
        self.assertEqual(edit_distance("kyion", "kylon"), 1)
        self.assertEqual(edit_distance("klyon", "kylon"), 1)  # neighbours swapped
        self.assertEqual(edit_distance("kylo", "kylon"), 1)
        self.assertGreater(edit_distance("notion", "kylon", limit=1), 1)

    def test_finds_misspellings_and_joined_words(self) -> None:
        rows = [
            {"query": "kyion ai workspace", "clicks": 2, "impressions": 40},
            {"query": "ky lon agents", "clicks": 1, "impressions": 15},
            {"query": "kylon pricing", "clicks": 9, "impressions": 90},
            {"query": "ai agent workspace", "clicks": 3, "impressions": 300},
        ]
        out = find_variants(rows, ["Kylon"], re.compile(r"kylon", re.I))
        variants = {v["variant"]: v for v in out}
        self.assertIn("kyion", variants)
        self.assertIn("ky lon", variants)
        self.assertEqual(variants["ky lon"]["sample_queries"], ["ky lon agents"])
        self.assertNotIn("workspace", variants)
        self.assertNotIn("lon agents", variants)
        self.assertEqual(variants["kyion"]["impressions"], 40)

    def test_skips_queries_the_regex_already_matches(self) -> None:
        rows = [{"query": "kylon kyion", "clicks": 1, "impressions": 10}]
        self.assertEqual(find_variants(rows, ["kylon"], re.compile("kylon", re.I)), [])

    def test_brand_next_to_another_word_is_not_a_variant(self) -> None:
        rows = [{"query": "kylon x", "clicks": 1, "impressions": 10}, {"query": "a kylon", "clicks": 1, "impressions": 10}]
        self.assertEqual(find_variants(rows, ["kylon"]), [])

    def test_picks_the_closest_brand(self) -> None:
        out = find_variants([{"query": "kylonbx", "clicks": 0, "impressions": 3}], ["kylonaa", "kylonbb"])
        self.assertEqual((out[0]["brand"], out[0]["edits"]), ("kylonbb", 1))

    def test_short_brand_allows_one_edit_only(self) -> None:
        rows = [{"query": "kyyyon", "clicks": 0, "impressions": 5}]
        self.assertEqual(find_variants(rows, ["kylon"]), [])

    def test_suggested_regex_keeps_current(self) -> None:
        rx = suggested_regex("kylon", ["kyion", "ky lon"])
        self.assertTrue(re.search(rx, "Kyion AI", re.I))
        self.assertTrue(re.search(rx, "ky lon agents", re.I))
        self.assertTrue(re.search(rx, "kylon", re.I))
        self.assertIsNone(re.search(rx, "nylon bags", re.I))

    def test_cli_reads_weeks_file(self) -> None:
        weeks = {"weeks": [{"start": "2026-12-01", "end": "2026-12-07", "queries": [{"query": "kyion", "clicks": 1, "impressions": 7}]}]}
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
            json.dump(weeks, f)
        try:
            buf = io.StringIO()
            with redirect_stdout(buf):
                main(["--weeks", f.name, "--brand", "Kylon", "--brand-regex", "kylon"])
            out = json.loads(buf.getvalue())
            self.assertEqual(out["variants"][0]["variant"], "kyion")
        finally:
            os.unlink(f.name)


if __name__ == "__main__":
    unittest.main()
