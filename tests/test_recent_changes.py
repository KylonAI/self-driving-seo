import contextlib
import io
import json
import os
import sys
import unittest
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_deep_engines as deep  # the local test site; also puts the skill's scripts on the path
import recent_changes

NOW = datetime(2026, 12, 15, 9, 0, tzinfo=timezone.utc)


def recent(dates, complete=True, days=7):
    return recent_changes.recent(dates, complete, days, NOW)


class RecentChangesTest(unittest.TestCase):
    def test_lists_pages_changed_in_the_window(self):
        got = recent({"https://a.test/": "2026-12-14T10:00:00+08:00", "https://a.test/b": "2026-12-09T08:00:00.123Z", "https://a.test/c": "2026-11-01"})
        self.assertTrue(got["reliable"])
        self.assertIsNone(got["note"])
        self.assertEqual([(c["page"], c["changedAt"]) for c in got["changes"]], [("https://a.test/", "2026-12-14T02:00:00Z"), ("https://a.test/b", "2026-12-09T08:00:00Z")])

    def test_a_bare_date_is_the_start_of_that_day_on_every_run(self):
        got = recent({"https://a.test/x": "2026-12-14", "https://a.test/y": "2026-12-15"})
        self.assertEqual([c["changedAt"] for c in got["changes"]], ["2026-12-15T00:00:00Z", "2026-12-14T00:00:00Z"])

    def test_missing_or_broken_dates_are_not_reliable(self):
        for bad in (None, "", "yesterday", "2026-12", "2027-03-01", "0001-01-01T00:00:00+08:00"):
            got = recent({"https://a.test/": "2026-12-01", "https://a.test/b": bad})
            self.assertFalse(got["reliable"], bad)
            self.assertIn("1 of 2 pages", got["note"])
        self.assertFalse(recent({})["reliable"])
        self.assertFalse(recent({"https://a.test/": "2026-12-01"}, complete=False)["reliable"])

    def test_a_build_date_on_most_pages_is_not_a_change(self):
        pages = {f"https://a.test/{n}": "2026-12-15T08:00:00Z" for n in range(8)}
        got = recent({**pages, "https://a.test/real": "2026-12-13T08:00:00Z"})
        self.assertFalse(got["reliable"])
        self.assertIn("build date", got["note"])
        self.assertEqual([c["page"] for c in got["changes"]], ["https://a.test/real"])

    def run_on(self, site):
        base, _ = deep.LinkCheckTest.serve(self, site)
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = recent_changes.main(["--site", base])
        return code, json.loads(out.getvalue().replace(base, "")) if out.getvalue() else None

    def test_reads_a_sitemap_index_from_the_live_site(self):
        ns = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'
        today = datetime.now(timezone.utc).strftime("%Y-%m-%dT00:00:00Z")
        site = {
            "/": deep.page("/a"), "/robots.txt": (200, "Sitemap: HOST/index.xml", None),
            "/index.xml": (200, f"<sitemapindex {ns}><sitemap><loc>HOST/s1.xml</loc><lastmod>2020-01-01</lastmod></sitemap></sitemapindex>", None),
            "/s1.xml": (200, f"<urlset {ns}><url><loc>HOST/a</loc><lastmod>{today}</lastmod></url><url><loc>HOST/</loc><lastmod>2020-01-01</lastmod></url></urlset>", None),
        }
        code, got = self.run_on(site)
        self.assertEqual((code, got["reliable"], [c["page"] for c in got["changes"]]), (0, True, ["/a"]))
        site["/index.xml"] = (200, site["/index.xml"][1].replace("</sitemapindex>", "<sitemap><loc>HOST/missing.xml</loc></sitemap></sitemapindex>"), None)
        code, got = self.run_on(site)
        self.assertFalse(got["reliable"])

    def test_a_site_that_does_not_answer_is_an_error_not_no_changes(self):
        with contextlib.redirect_stderr(io.StringIO()):
            code, got = self.run_on({"/": (500, "", None)})
        self.assertEqual((code, got), (2, None))


if __name__ == "__main__":
    unittest.main()
