#!/usr/bin/env python3
"""Weekly link check: broken internal links, links that go through a permanent redirect,
and sitemap pages nothing links to. Reads only, respects robots.txt, standard library only.

  python3 link_check.py --site example.com > link-check.json

The output is the body for the Self-driving SEO App's POST /api/link-check.
"""
import argparse
import gzip
import json
import re
import sys
import time
import urllib.error
import urllib.request
import urllib.robotparser
import xml.etree.ElementTree as ET
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from urllib.parse import quote, urljoin, urlsplit, urlunsplit

AGENT = "KylonLinkCheck/1.0"
MAX_BYTES = 3_000_000
MAX_FINDINGS = 500
NOT_PAGES = re.compile(r"\.(?:jpe?g|png|gif|webp|avif|svg|ico|css|js|mjs|json|xml|txt|pdf|zip|gz|mp4|webm|mp3|woff2?|ttf|dmg|exe)$", re.I)
SKIP_PATHS = re.compile(r"^/(?:cdn-cgi|cart|checkout|account|login|logout|signin|signup|wp-admin|api)(?:/|$)", re.I)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


OPENER = urllib.request.build_opener(NoRedirect)


def fetch(url, timeout=15):
    """(status, location, content type, body). Status 0 means no answer."""
    try:
        request = urllib.request.Request(url, headers={"User-Agent": AGENT, "Accept": "text/html,application/xhtml+xml,*/*;q=0.5"})
        with OPENER.open(request, timeout=timeout) as res:
            return res.status, None, res.headers.get("Content-Type", ""), res.read(MAX_BYTES)
    except urllib.error.HTTPError as err:
        with err:
            return err.code, err.headers.get("Location"), "", b""
    except Exception:  # timeouts, DNS, TLS, malformed answers: "could not read", never "broken"
        return 0, None, "", b""


class Links(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.base = None
        self.hrefs = []

    def handle_starttag(self, tag, attrs):
        href = dict(attrs).get("href")
        if tag == "base" and href and self.base is None:
            self.base = href
        elif tag in ("a", "area") and href:
            self.hrefs.append(href.strip())


def bare(host):
    host = (host or "").lower()
    return host[4:] if host.startswith("www.") else host


def clean(url):
    """A comparable URL, or None when it isn't a page address. Fragments go; so do default ports."""
    try:
        parts = urlsplit(url)
        port = parts.port
        host = parts.hostname
    except ValueError:
        return None
    if parts.scheme not in ("http", "https") or not host:
        return None
    if port and port != {"http": 80, "https": 443}[parts.scheme]:
        host = f"{host}:{port}"
    return urlunsplit((parts.scheme, host.lower(), quote(parts.path or "/", safe="/%:@!$&'()*+,;=~-._"), parts.query, ""))


def same_page(url):
    """One key for http/https, www and trailing-slash forms of a page."""
    parts = urlsplit(url)
    return f"{bare(parts.netloc)}{parts.path.rstrip('/') or '/'}"


class Check:
    def __init__(self, site, max_pages=2000, max_seconds=480, workers=6, scheme="https", pause=5):
        site = site if "://" in site else f"{scheme}://{site}"
        self.home = clean(site)
        if not self.home:
            raise ValueError("--site must be a domain or a link")
        self.host = bare(urlsplit(self.home).netloc)
        self.max_pages, self.deadline, self.workers, self.pause = max_pages, time.monotonic() + max_seconds, workers, pause
        self.seen = {}  # url -> (status, location)
        self.sources = defaultdict(set)  # linked url -> pages that link to it
        self.links = 0
        self.pages = 0
        self.retried = set()
        self.robots = None
        self.lastmod = {}  # sitemap page -> the date its sitemap gives, or None
        self.sitemap_read = True  # False once any sitemap could not be read in full

    def internal(self, url):
        return bare(urlsplit(url).netloc) == self.host

    def wanted(self, url):
        parts = urlsplit(url)
        return self.internal(url) and not parts.query and not NOT_PAGES.search(parts.path) and not SKIP_PATHS.match(parts.path)

    def allowed(self, url):
        return self.robots is None or self.robots.can_fetch(AGENT, url)

    def follow(self, url, hops=6):
        """Follow redirects by hand. (final url, final status, content type, body)."""
        seen = set()
        for _ in range(hops):
            status, location, ctype, body = fetch(url)
            if status not in (301, 302, 303, 307, 308) or not location:
                return url, status, ctype, body
            url = clean(urljoin(url, location))
            if not url or url in seen:
                return url, 0, "", b""
            seen.add(url)
        return url, 0, "", b""

    def sitemap(self, declared):
        root = urljoin(self.home, "/sitemap.xml")
        queue, done, found = list(declared) or [root], set(), []
        while queue and len(done) < 30 and len(found) < 5000 and time.monotonic() < self.deadline:
            url = queue.pop(0)
            if url in done:
                continue
            done.add(url)
            _, status, _, body = self.follow(url)
            if status != 200:
                self.sitemap_read = False
                continue
            try:
                if body[:2] == b"\x1f\x8b":
                    body = gzip.decompress(body)
                if b"<!DOCTYPE" in body[:2000] or b"<!ENTITY" in body:
                    self.sitemap_read = False
                    continue
                tree = ET.fromstring(body)
            except (ET.ParseError, OSError, EOFError):
                self.sitemap_read = False
                continue
            locs = [e.text.strip() for e in tree.iter() if e.tag.endswith("}loc") or e.tag == "loc" if e.text]
            if tree.tag.endswith("sitemapindex"):
                queue += locs
            else:
                found += [u for u in map(clean, locs) if u and self.wanted(u)]
                for entry in tree:
                    values = {e.tag.rsplit("}", 1)[-1]: (e.text or "").strip() for e in entry}
                    page = clean(values.get("loc", ""))
                    if page and self.wanted(page):
                        self.lastmod[page] = values.get("lastmod") or None
        self.sitemap_read = self.sitemap_read and not queue
        return list(dict.fromkeys(found))

    def read(self, url):
        status, location, ctype, body = fetch(url)
        hrefs = []
        if status == 200 and "html" in ctype.lower():
            parser = Links()
            charset = re.search(r"charset=([\w-]+)", ctype, re.I)
            try:
                parser.feed(body.decode(charset.group(1) if charset else "utf-8", "replace"))
            except LookupError:
                parser.feed(body.decode("utf-8", "replace"))
            try:
                base = urljoin(url, parser.base or "")
                hrefs = [u for u in (clean(urljoin(base, h)) for h in parser.hrefs) if u]
            except ValueError:
                hrefs = []
        return url, status, location, hrefs

    def start(self):
        """Find the site's home and robots.txt, and list the pages its sitemaps name."""
        final, status, _, _ = self.follow(self.home)
        if status != 200:
            raise RuntimeError(f"{self.home} answered {status or 'nothing'}, so the site could not be checked.")
        if not self.internal(final):
            raise RuntimeError(f"{self.home} redirects to {final}. Check that site instead.")
        self.home = final
        _, status, _, body = self.follow(urljoin(self.home, "/robots.txt"))
        declared = []
        if status == 200:
            self.robots = urllib.robotparser.RobotFileParser()
            self.robots.parse(body.decode("utf-8", "replace").splitlines())
            declared = self.robots.site_maps() or []
        return self.sitemap(declared)

    def run(self):
        listed = self.start()
        queue, queued = [], set()

        def add(url):
            if url not in queued:
                queued.add(url)
                if self.allowed(url):
                    queue.append(url)

        add(self.home)
        first = True
        home_links = 0
        size = self.workers * 2
        with ThreadPoolExecutor(self.workers) as pool:
            while (queue or listed) and len(self.seen) < self.max_pages and time.monotonic() < self.deadline:
                if not queue:  # linked pages first, then what only the sitemap knows
                    add(listed.pop(0))
                    continue
                batch = queue[: min(size, self.max_pages - len(self.seen))]
                del queue[: len(batch)]
                asked_to_wait = False
                for url, status, location, hrefs in pool.map(self.read, batch):
                    if status in (0, 429, 503) and url not in self.retried:  # once more, later and slower
                        self.retried.add(url)
                        queue.append(url)
                        asked_to_wait = asked_to_wait or status != 0
                        continue
                    self.seen[url] = (status, location)
                    self.pages += status == 200
                    for target in dict.fromkeys(hrefs):
                        if self.wanted(target) and target != url:
                            self.links += 1
                            self.sources[target].add(url)
                            add(target)
                    if status in (301, 302, 303, 307, 308) and location:
                        target = clean(urljoin(url, location))
                        if target and self.wanted(target):
                            add(target)
                    if first:
                        first, home_links = False, len(hrefs)
                if asked_to_wait:
                    size = max(1, size // 2)
                    time.sleep(self.pause)
        finished = not queue and not listed
        return self.result(finished, home_links)

    def where(self, url):
        pages = sorted(self.sources[url], key=lambda u: (len(u), u))
        more = f" and {len(pages) - 1} more page{'s' if len(pages) > 2 else ''}" if len(pages) > 1 else ""
        return f"Linked from {pages[0]}{more}"

    def end_of(self, url):
        """(last url, status, every hop permanent)."""
        permanent, seen = True, set()
        while url in self.seen and url not in seen:
            seen.add(url)
            status, location = self.seen[url]
            if status not in (301, 302, 303, 307, 308) or not location:
                return url, status, permanent
            permanent = permanent and status in (301, 308)
            url = clean(urljoin(url, location)) or url
        return url, None, permanent

    def result(self, finished, home_links):
        findings, notes = [], []
        unread = [u for u, (s, _) in self.seen.items() if s == 0 or s in (401, 403, 408, 429) or s >= 500]
        linked = set()
        for url in sorted(self.sources):
            if url not in self.seen:
                continue
            last, status, permanent = self.end_of(url)
            linked.add(same_page(url))
            linked.add(same_page(last))
            if status in (404, 410):
                via = f", redirects to {last}" if last != url else ""
                findings.append({"kind": "broken_link", "page": url, "detail": f"Answers {status}{via}. {self.where(url)}."})
            elif last != url and permanent and status == 200:
                findings.append({"kind": "redirected_link", "page": url, "detail": f"Link straight to {last}. {self.where(url)}."})
        complete = finished and len(unread) <= max(1, len(self.seen) // 20)
        orphans = [u for u, (s, _) in self.seen.items() if s == 200 and same_page(u) not in linked and same_page(u) != same_page(self.home)]
        if not complete:
            notes.append("Pages without links to them were not looked for")
        elif home_links == 0 or (len(orphans) > 10 and len(orphans) * 2 > self.pages):
            notes.append("The site adds its links with JavaScript, so pages without links to them could not be told apart")
            orphans = []
        else:
            findings += [{"kind": "orphan_page", "page": u, "detail": "In the sitemap, but no other page links to it."} for u in sorted(orphans)]
        if unread:
            notes.append(f"{len(unread)} page{'s' if len(unread) > 1 else ''} did not answer and {'were' if len(unread) > 1 else 'was'} not counted as broken")
        if len(findings) > MAX_FINDINGS:
            notes.append(f"Only the first {MAX_FINDINGS} of {len(findings)} problems were saved")
            complete = False
        order = {"broken_link": 0, "orphan_page": 1, "redirected_link": 2}
        findings.sort(key=lambda f: order[f["kind"]])
        return {"pages": self.pages, "links": self.links, "complete": complete, "note": ". ".join(notes) or None, "findings": findings[:MAX_FINDINGS]}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--site", required=True, help="Domain or home page link")
    parser.add_argument("--max-pages", type=int, default=2000)
    parser.add_argument("--max-seconds", type=int, default=480, help="Stops here and saves what it has")
    args = parser.parse_args(argv)
    try:
        result = Check(args.site, args.max_pages, args.max_seconds).run()
    except (RuntimeError, ValueError) as err:
        print(f"link check failed: {err}", file=sys.stderr)
        return 2
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
