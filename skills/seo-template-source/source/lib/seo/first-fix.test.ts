import assert from "node:assert/strict";
import { test } from "node:test";
import { pasteProblem, pickFirstFix } from "./first-fix";

const site = "acme-pottery.com";
const plan = [
  { owner: "Marketing", title: "Pitch the lists AI cites", effort: 1, impact: 9, copyPasteFix: "<a href='https://list.test'>Pitch this one</a>" },
  { owner: "Developer", title: "Fix the broken link", effort: 1, impact: 8, copyPasteFix: "Render the href from data, not a quoted string." },
  { owner: "Content", title: "Publish a menu page", effort: 1, impact: 9, copyPasteFix: "<p>Lentil soup: [X] cal, from $[X]</p>" },
  { owner: "Developer", title: "Add Organization markup", effort: 2, impact: 7, evidence: "No sameAs found.", copyPasteFix: '{"@type":"Organization","name":"Acme"}' },
  { owner: "Developer", title: "Add a homepage heading", effort: 1, impact: 6, copyPasteFix: "<h1>Handmade pottery</h1>" },
];

test("picks the smallest item that is real markup: no pitches, no instructions, no blanks", () => {
  const fix = pickFirstFix(plan, [], site);
  assert.equal(fix?.title, "Add a homepage heading");
  assert.equal(fix?.suggestion, "<h1>Handmade pottery</h1>");
});

test("with no usable item, takes the worst problem that text can solve", () => {
  const fix = pickFirstFix(plan.slice(0, 3), [
    { id: "search_bot_blocked_live", page: "/", detail: "403", severity: "P1" },
    { id: "page_slow_timeout", page: "/team", detail: "Timed out", severity: "P1" },
    { id: "missing_og_image", page: "/", detail: "no og:image", severity: "P3" },
    { id: "orphan_sitemap_page", page: "/posts", detail: "0 internal links", severity: "P2" },
  ], site);
  assert.equal(fix?.title, "Fix /posts: 0 internal links");
  assert.equal(fix?.suggestion, null);
});

test("no first fix when nothing can be solved by pasting", () => {
  assert.equal(pickFirstFix([], [{ id: "hsts_missing", page: "/", detail: "Missing header", severity: "P3" }], site), null);
  assert.equal(pickFirstFix([], [], site), null);
});

test("survives odd audit items", () => {
  assert.equal(pickFirstFix([{}, { title: "x" }, { title: "y", copyPasteFix: "" }, null as never], [], site), null);
});

test("a text with a blank to fill in is not ready", () => {
  for (const t of ["<p>From $[X]</p>", "<h1>[Your brand]</h1>", "<title>{{YOUR TITLE}}</title>", "<h1><Your Brand></h1>", "<p>[Email] [Street address]</p>", "<p>XXX-XXX-XXXX</p>", "<p>[会社名]</p>", "<a href='https://yourdomain.com/'>Home</a>", "<p>TODO</p>", "/old -> 301 /relevant-replacement-page", "<meta content='YOUR_IMAGE_URL'>", "<img src='https://example.com/a.jpg'>"])
    assert.ok(pasteProblem(t, site), t);
});

test("brackets that are not blanks are fine", () => {
  for (const t of ["RewriteRule ^old$ /new [L,R=301]", "See [our price list](/pricing) and [price](/p)", 'el.href = links[name];', '<meta property="og:title" content="{{ page_title }}">', "[Link text][1]", "<h1>TODO EN CERAMICA</h1>", "<a href='https://my-example.com/'>Us</a>"])
    assert.equal(pasteProblem(t, site), null, t);
  assert.equal(pasteProblem("<a href='https://shop.example.com/a'>A</a>", "shop.example.com"), null);
});

test("structured data may be a script, running code may not", () => {
  const ld = (body: string) => `<script type="application/ld+json">${body}</script>`;
  assert.equal(pasteProblem(ld('{"@type":"Organization"}'), site), null);
  assert.ok(pasteProblem(ld('{"@type":"Organization",}'), site));
  assert.ok(pasteProblem("<script>track()</script>", site));
  assert.ok(pasteProblem('<script src="https://cdn.test/a.js"></script>', site));
  assert.ok(pasteProblem('{"@type":"Organization","name":"Acme"}', site), "bare structured data shows as text");
  for (const t of ['<img src="/a.png" onerror="go()">', "<svg onload=go()>", '<a href="javascript:go()">A</a>', '<iframe src="https://cdn.test"></iframe>']) assert.ok(pasteProblem(t, site), t);
  assert.ok(pasteProblem(`${ld("{}")}<script>track()</script>`, site));
});

test("puts bare structured data in its script tag", () => {
  const fix = pickFirstFix([plan[3]], [], site);
  assert.match(fix?.suggestion ?? "", /^<script type="application\/ld\+json">/);
  assert.equal(pasteProblem(fix!.suggestion!, site), null);
});

test("never picks redirects, tracking or other settings", () => {
  for (const copyPasteFix of ['{"redirects":[{"source":"/a"}]}', "<IfModule mod_rewrite.c>RewriteRule ^a$ /b</IfModule>", '<noscript><iframe src="https://tags.test"></iframe></noscript>'])
    assert.equal(pickFirstFix([{ owner: "Developer", title: "Set it up", copyPasteFix }], [], site), null, copyPasteFix);
});
