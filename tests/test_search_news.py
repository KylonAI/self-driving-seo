"""Offline tests for the weekly search news check, on synthetic pages shaped like the real ones."""

import importlib.util
import json
import unittest
from datetime import date
from pathlib import Path

PATH = Path(__file__).resolve().parent.parent / "skills/self-driving-seo/scripts/search_news.py"
spec = importlib.util.spec_from_file_location("search_news", PATH)
news = importlib.util.module_from_spec(spec)
spec.loader.exec_module(news)

DOCS = b"""<h2 id="december-2026">December 2026</h2><dl>
<dt>December 11</dt><dd>
<h3 id="ai-mode-doc">Updated <code>AI Mode</code> guidance</h3><p><b>What</b>: Changed the &amp; example.</p>
<h3 id="second">Second change</h3><p>Same day.</p></dd>
<dt>December 1</dt><dd><h3 id="older">Older change</h3><p>Old.</p></dd></dl>
<h2 id="2025-updates">2025 updates</h2><h3 id="december-2025">December 2025</h3><dl><dt>December 11</dt><dd><h3 id="last-year">Last year</h3></dd></dl>
<h3 id="november-2025">November 2025</h3><dl><dt>November 3</dt><dd><h3 id="earlier">Earlier last year</h3></dd></dl>
<h2>Related pages</h2><h3 id="footer">Footer link</h3>"""

STATUS = json.dumps([
    {"external_desc": "Core update", "begin": "2026-11-20T10:00:00+00:00", "end": "2026-12-12T10:00:00+00:00", "uri": "incidents/a",
     "most_recent_update": {"when": "2026-12-12T10:00:00+00:00", "text": "The rollout was complete."}},
    {"external_desc": "Spam update", "begin": "2026-12-13T10:00:00Z", "uri": "incidents/b"},
]).encode()


def feed(day: str, title: str) -> bytes:
    return (f"<rss><channel><item><title>{title}</title><link>https://example.com/post</link>"
            f"<pubDate>{day}</pubDate><description>&lt;p&gt;Hello&amp;#39;s&lt;/p&gt;</description></item></channel></rss>").encode()


PAGES = {
    news.DOCS: DOCS,
    news.BLOG: feed("Wed, 09 Dec 2026 00:00:00 +0000", "Blog post"),
    news.STATUS: STATUS,
    news.BING: feed("Thu, 10 Dec 2026 15:16:06 Z", "Bing post"),
}
TODAY = date(2026, 12, 14)


class SearchNewsTests(unittest.TestCase):
    def run_check(self, days=7, **changed):
        pages = {**PAGES, **{getattr(news, name): value for name, value in changed.items()}}

        def get(url):
            if isinstance(pages[url], Exception):
                raise pages[url]
            return pages[url]

        return news.collect(TODAY, days, get)

    def test_lists_the_week_from_all_sources_newest_first(self):
        result = self.run_check()
        self.assertTrue(result["ok"])
        self.assertEqual((result["since"], result["until"]), ("2026-12-07", "2026-12-13"))
        self.assertEqual([item["title"] for item in result["items"]], [
            "Spam update (announced or in progress)", "Core update (finished)", "Updated AI Mode guidance", "Second change", "Bing post", "Blog post",
        ])

    def test_docs_entries_keep_year_link_and_their_own_summary(self):
        items = {item["title"]: item for item in self.run_check(days=500)["items"]}
        self.assertEqual(items["Updated AI Mode guidance"]["url"], news.DOCS + "#ai-mode-doc")
        self.assertEqual(items["Updated AI Mode guidance"]["summary"], "What: Changed the & example.")
        self.assertEqual(items["Last year"]["date"], "2025-12-11")
        self.assertEqual(items["Earlier last year"]["date"], "2025-11-03")
        self.assertNotIn("Footer link", items)
        self.assertNotIn("November 2025", items)

    def test_feed_text_is_plain(self):
        item = next(i for i in self.run_check()["items"] if i["title"] == "Blog post")
        self.assertEqual(item["summary"], "Hello's")

    def test_weekly_runs_neither_overlap_nor_skip_a_day(self):
        this_week, next_week = news.collect(TODAY, 7, PAGES.get), news.collect(date(2026, 12, 21), 7, PAGES.get)
        self.assertEqual((date.fromisoformat(next_week["since"]) - date.fromisoformat(this_week["until"])).days, 1)

    def test_running_update_is_listed_every_week_until_it_finishes(self):
        status = json.dumps([{"external_desc": "Core update", "begin": "2026-11-24T10:00:00Z", "uri": "incidents/c",
                              "most_recent_update": {"when": "2026-11-24T10:00:00Z", "text": "Started."}}]).encode()
        item = next(i for i in self.run_check(STATUS=status)["items"] if i["title"].startswith("Core update"))
        self.assertTrue(item["ongoing"])

    def test_unreadable_source_is_named_and_the_rest_still_reported(self):
        result = self.run_check(BLOG=OSError("timed out"))
        self.assertFalse(result["ok"])
        self.assertEqual([f["source"] for f in result["failed"]], ["Google Search Central blog"])
        self.assertIn("Bing post", [item["title"] for item in result["items"]])

    def test_changed_layout_or_bad_data_is_a_failure_not_an_empty_week(self):
        result = self.run_check(DOCS=b"<html><p>new design</p></html>", STATUS=b"not json", BING=b"<html>")
        self.assertEqual(len(result["failed"]), 3)
        self.assertFalse(result["ok"])


if __name__ == "__main__":
    unittest.main()
