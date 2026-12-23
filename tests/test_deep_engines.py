import json
import os
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SCRIPTS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "skills", "self-driving-seo", "scripts")
if SCRIPTS not in sys.path:
    sys.path.insert(0, SCRIPTS)

import ai_overviews
import link_check


def page(*links):
    return 200, "".join(f'<a href="{x}">x</a>' for x in links), None


SITE = {
    "/": page("/a", "/old", "/gone", "/moved-gone", "/temp", "/busy", "/private/x", "/file.pdf", "https://elsewhere.test/", "mailto:a@b.c", "/a#part"),
    "/a": page("/", "/gone", "/b/"),
    "/b/": page("/"),
    "/old": (301, "", "/a"),
    "/temp": (302, "", "/a"),
    "/moved-gone": (301, "", "/nowhere"),
    "/busy": (503, "", None),
    "/lonely": page("/"),
    "/robots.txt": (200, "User-agent: *\nDisallow: /private/", None),
}


class LinkCheckTest(unittest.TestCase):
    def serve(self, site):
        hits = []

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                hits.append(self.path)
                status, body, location = site.get(self.path, (404, "", None))
                body = body.replace("HOST", f"http://127.0.0.1:{self.server.server_port}")
                self.send_response(status)
                self.send_header("Content-Type", "text/xml" if self.path.endswith(".xml") else "text/html; charset=utf-8")
                if location:
                    self.send_header("Location", location)
                self.end_headers()
                self.wfile.write(body.encode())

            def log_message(self, *args):
                pass

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return f"http://127.0.0.1:{server.server_port}", hits

    def check(self, site, **kwargs):
        base, hits = self.serve(site)
        result = link_check.Check(base, pause=0, **kwargs).run()
        return {(f["kind"], f["page"].replace(base, "")): f["detail"].replace(base, "") for f in result["findings"]}, result, hits

    def with_map(self, *paths, **extra):
        urls = "".join(f"<url><loc>HOST{p}</loc></url>" for p in paths)
        return {**SITE, "/sitemap.xml": (200, f'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>', None), **extra}

    def test_finds_broken_redirected_and_orphan_pages(self):
        found, result, hits = self.check(self.with_map("/", "/a", "/b", "/lonely"))
        self.assertEqual(set(found), {("broken_link", "/gone"), ("broken_link", "/moved-gone"), ("redirected_link", "/old"), ("orphan_page", "/lonely")})
        self.assertIn("Linked from / and 1 more page.", found[("broken_link", "/gone")])
        self.assertIn("Link straight to /a.", found[("redirected_link", "/old")])
        self.assertTrue(result["complete"])
        self.assertIn("1 page did not answer", result["note"])
        self.assertNotIn("/private/x", hits)
        self.assertNotIn("/file.pdf", hits)

    def test_partial_check_never_calls_a_page_an_orphan(self):
        found, result, _ = self.check(self.with_map("/lonely"), max_pages=3)
        self.assertFalse(result["complete"])
        self.assertFalse([k for k in found if k[0] == "orphan_page"])

    def test_javascript_site_gets_no_orphans(self):
        site = self.with_map("/a", "/b/")
        site["/"] = (200, "<div id=root></div>", None)
        site["/a"] = site["/b/"] = site["/"]
        found, result, _ = self.check(site)
        self.assertEqual(found, {})
        self.assertIn("JavaScript", result["note"])

    def test_unreachable_home_fails_instead_of_reporting_no_problems(self):
        base, _ = self.serve({"/": (503, "", None)})
        with self.assertRaises(RuntimeError):
            link_check.Check(base).run()
        self.assertEqual(link_check.main(["--site", base]), 2)

    def test_a_page_that_asks_to_wait_is_read_again(self):
        found, result, hits = self.check(self.with_map("/"))
        self.assertEqual(hits.count("/busy"), 2)
        self.assertEqual(hits.count("/gone"), 1)

    def test_same_page_forms(self):
        self.assertEqual(link_check.same_page("https://www.a.com/x/"), link_check.same_page("http://a.com/x"))
        self.assertIsNone(link_check.clean("mailto:a@b.c"))
        self.assertIsNone(link_check.clean("http://[bad"))


class AiOverviewsTest(unittest.TestCase):
    def response(self, **result):
        return "Cost note\n" + json.dumps({"status_code": 20000, "cost": 0.02, "tasks": [{"status_code": 20000, "result": [result] if result else None}]}) + "\ntrailing"

    def test_request_leaves_out_every_brand_spelling(self):
        out = ai_overviews.request("polene-paris.com", ["Polène"], 300)
        self.assertEqual([f[2] for f in out["body"][0]["filters"] if f != "and"], ["%polène%", "%polene%"])
        self.assertEqual(out["estimateUsd"], 0.048)

    def test_about_keeps_only_searches_holding_one_of_the_phrases(self):
        body = ai_overviews.request("rival.com", ["Rival"], 300, ["Team Chat", "ai agent", "ai agents"])["body"][0]
        self.assertEqual(body["filters"], [["keyword_data.keyword", "not_like", "%rival%"], "and",
                                           [["keyword_data.keyword", "like", "%team chat%"], "or", ["keyword_data.keyword", "like", "%ai agent%"]]])
        one = ai_overviews.request("rival.com", ["Rival"], 300, ["team chat"])["body"][0]["filters"]
        self.assertEqual(one[2], ["keyword_data.keyword", "like", "%team chat%"])
        self.assertEqual(ai_overviews.about_of(body["filters"]), ["team chat", "ai agent"])
        self.assertEqual((ai_overviews.about_of(one), ai_overviews.about_of(one[:1]), ai_overviews.about_of(None)), (["team chat"], [], []))

    def test_about_never_drops_a_phrase_to_fit_the_filter_limit(self):
        with self.assertRaises(ValueError):
            ai_overviews.request("rival.com", ["Rival"], 300, [f"phrase {c}" for c in "abcdefgh"])
        with self.assertRaises(ValueError):
            ai_overviews.request("rival.com", ["Rival"], 300, ["%"])
        self.assertEqual(ai_overviews.main(["request", "--domain", "rival.com", "--about", "%"]), 2)

    def test_brand_defaults_to_the_domain_and_drops_covered_terms(self):
        self.assertEqual(ai_overviews.brand_terms("acme-shop.com", None), ["acme"])
        self.assertEqual(ai_overviews.brand_terms("x.com", ["Acme", "Acme Inc", "acme.com"]), ["acme"])

    def test_payload_keeps_what_the_app_needs(self):
        item = {"keyword_data": {"keyword": "zip tote", "keyword_info": {"search_volume": 100}, "serp_info": {"last_updated_time": "2026-11-20 23:00:16 +00:00"}},
                "ranked_serp_element": {"serp_item": {"url": "https://a.com/x", "title": "T", "text": "p" * 900, "rank_group": 2}}}
        entry, cost = ai_overviews.read_response("a.com", self.response(total_count=1, items=[item, {}]))
        self.assertEqual((entry["total"], len(entry["rows"]), cost), (1, 1, 0.02))
        self.assertEqual(entry["rows"][0]["volume"], 100)
        self.assertEqual(len(entry["rows"][0]["passage"]), 400)

    def test_no_result_is_an_error_but_zero_is_zero(self):
        entry, _ = ai_overviews.read_response("a.com", self.response(total_count=0, items=None))
        self.assertEqual(entry["total"], 0)
        for raw in (self.response(), "oops", json.dumps({"status_code": 40200, "status_message": "Payment Required"})):
            with self.assertRaises(ValueError):
                ai_overviews.read_response("a.com", raw)
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
            f.write("oops")
        self.addCleanup(os.unlink, f.name)
        self.assertEqual(ai_overviews.main(["payload", f"a.com={f.name}"]), 2)


if __name__ == "__main__":
    unittest.main()
