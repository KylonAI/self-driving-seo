import assert from "node:assert/strict";
import { test } from "node:test";
import { trailOf } from "./fetch";
import { judgeWatch, linksOn, onlyLinksDiffer, pacificDay, pagePath, redirectBlocker, type Hop, type TrafficDay } from "./safe";

const refused = (before: string, after: string) => assert.equal(onlyLinksDiffer(before, after).ok, false, `${before} => ${after}`);
const allowed = (before: string, after: string, swaps: [string, string][]) => assert.deepEqual(onlyLinksDiffer(before, after), { ok: true, swaps: swaps.map(([from, to]) => ({ from, to })) });

test("a new link address changes no wording", () => {
  allowed("See the [guide](https://a.com/old).", "See the [guide](https://a.com/new).", [["https://a.com/old", "https://a.com/new"]]);
  allowed('<a class="x" href="/old">Guide</a>', '<a class="x" href="/new">Guide</a>', [["/old", "/new"]]);
  allowed("<Link onClick={() => go()} href={'/old'}>Guide</Link>", "<Link onClick={() => go()} href={'/new'}>Guide</Link>", [["/old", "/new"]]);
  allowed('{ label: "Guide", href: "/old" }', '{ label: "Guide", href: "/new" }', [["/old", "/new"]]);
  allowed("[guide]: https://a.com/old", "[guide]: https://a.com/new", [["https://a.com/old", "https://a.com/new"]]);
  allowed("[a](https://a.com/x_(b)) [c](/same)", "[a](https://a.com/y_(b)) [c](/same)", [["https://a.com/x_(b)", "https://a.com/y_(b)"]]);
  allowed("[![logo](/logo.png)](/old)", "[![logo](/logo.png)](/new)", [["/old", "/new"]]);
});

test("anything else is a person's call", () => {
  refused("See the [guide](/old).", "See our [guide](/new).");
  refused("[old name](/old)", "[new name](/new)");
  refused("![chart](/old.png)", "![chart](/new.png)");
  refused('<img src="/old.png">', '<img src="/new.png">');
  refused("Visit https://a.com/old", "Visit https://a.com/new");
  refused("[^1]: https://a.com/old", "[^1]: https://a.com/new");
  refused('<a href="/old">Guide</a>', '<a href="/new" rel="nofollow">Guide</a>');
  refused('<a href="/old">Guide</a>', "Guide");
  refused("[guide](/same)", "[guide](/same)");
  refused("", "[guide](/new)");
});

test("tags search engines read, code and odd addresses need a person", () => {
  refused('<link rel="canonical" href="/old">', '<link rel="canonical" href="/new">');
  refused('href="/old"', 'href="/new"');
  refused('<p>Write href="/old" here</p>', '<p>Write href="/new" here</p>');
  refused("```\n[a](/old)\n```", "```\n[a](/new)\n```");
  refused("[a](/old)", "[a](javascript:alert(1))");
  refused("[a](/old)", "[a](//evil.com/x)");
  refused("[a](/old)", "[a](mailto:x@a.com)");
  refused("<a href={`/old`}>a</a>", "<a href={`/${x}`}>a</a>");
});

const at = (url: string, status = 200, location: string | null = null): Hop => ({ url, status, location });

test("only a permanent redirect on the same site says where a link belongs", () => {
  const ok = (from: string, to: string, trail: Hop[]) => assert.equal(redirectBlocker(from, to, trail), null);
  const ask = (from: string, to: string, trail: Hop[], why: RegExp) => assert.match(redirectBlocker(from, to, trail) ?? "", why);
  ok("https://a.com/old", "https://a.com/new", [at("https://a.com/old", 308, "/new"), at("https://a.com/new")]);
  ok("http://a.com/p", "https://www.a.com/p", [at("http://a.com/p", 301, "https://www.a.com/p"), at("https://www.a.com/p")]);
  ok("https://docs.a.com/x#top", "https://a.com/docs/x#top", [at("https://docs.a.com/x", 301, "https://a.com/docs/x"), at("https://a.com/docs/x")]);
  ask("https://docs.a.com/x#top", "https://a.com/docs/x", [at("https://docs.a.com/x", 301, "https://a.com/docs/x"), at("https://a.com/docs/x")], /leads to/);
  ask("https://a.com/old", "https://a.com/other", [at("https://a.com/old", 301, "/new"), at("https://a.com/new")], /leads to/);
  ask("https://a.com/old", "https://a.com/new", [at("https://a.com/old", 302, "/new"), at("https://a.com/new")], /only for now/);
  ask("https://a.com/old", "https://a.com/new", [at("https://a.com/old", 404)], /is a choice/);
  ask("https://a.com/old", "https://a.com/new", [at("https://a.com/old", 301, "/new"), at("https://a.com/new", 404)], /answers 404/);
  ask("https://a.com/old", "https://b.com/new", [at("https://a.com/old", 301, "https://b.com/new"), at("https://b.com/new")], /another site/);
  ask("https://x.github.io/p", "https://y.github.io/p", [at("https://x.github.io/p", 301, "https://y.github.io/p"), at("https://y.github.io/p")], /another site/);
  ask("https://a.com/blog/post", "https://a.com/en", [at("https://a.com/blog/post", 301, "/en"), at("https://a.com/en")], /homepage/);
  ask("https://a.com/old", "https://a.com/new", [], /couldn't be read/);
});

test("the App never fetches a private address, even by redirect", async () => {
  const asked: string[] = [];
  const get = (async (u: URL) => {
    asked.push(u.toString());
    return new Response(null, { status: 301, headers: { location: "http://169.254.169.254/latest" } });
  }) as unknown as typeof fetch;
  assert.deepEqual(await trailOf("https://a.com/old", get), []);
  assert.deepEqual(asked, ["https://a.com/old"]);
  for (const bad of ["http://localhost/x", "https://a.internal/x", "https://a.com:8443/x", "https://u:p@a.com/x", "http://10.0.0.1/"]) assert.deepEqual(await trailOf(bad, get), []);
  assert.equal(asked.length, 1);
});

test("one name per page", () => {
  assert.equal(pagePath("https://www.a.com/blog/x/", "a.com"), "/blog/x");
  assert.equal(pagePath("/blog/x?y=1", "a.com"), "/blog/x");
  assert.equal(pagePath("https://a.com", "a.com"), "/");
  assert.equal(pagePath("https://b.com/x", "a.com"), null);
  assert.deepEqual([...linksOn('<a class="b" href="/new?a=1&amp;b=2">x</a><link href="/no">', "https://a.com/p")], ["https://a.com/new?a=1&b=2"]);
});

const day = (n: number) => new Date(Date.parse("2026-12-01T12:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
const traffic = (before: number, after: number, through = 7): TrafficDay[] =>
  Array.from({ length: 15 + through }, (_, i) => ({ date: day(i - 14), clicks: i - 14 > 0 ? after : i === 14 ? 999 : before, impressions: 0 }));
const judge = (daily: TrafficDay[] | undefined, through: number, more: object = {}) =>
  judgeWatch({ publishedAt: "2026-12-01T18:00:00Z", days: 7, now: `${day(through + 3)}T18:00:00Z`, daily, dataFrom: day(-14), dataThrough: day(through), ...more });

test("the 7-day watch alerts on a real drop and leaves the publishing day out", () => {
  assert.equal(judge(traffic(10, 10), 2).status, "watching");
  assert.equal(judge(traffic(10, 1), 2).status, "watching");
  assert.equal(judge(traffic(10, 7), 3).status, "alert");
  assert.match(judge(traffic(10, 7), 3).note, /Clicks down 30% \(21, usually 30\) over 3 days/);
  assert.equal(judge(traffic(10, 8), 3).status, "watching");
  assert.equal(judge(traffic(10, 10), 7).status, "done");
  assert.match(judge(traffic(10, 10), 7).note, /No drop over 7 days: 70 clicks, usually 70/);
});

test("weekdays are compared with the same weekdays", () => {
  const weekly = Array.from({ length: 22 }, (_, i) => {
    const date = day(i - 14);
    const weekend = [0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay());
    return { date, clicks: weekend ? 2 : 20, impressions: 0 };
  });
  for (const through of [3, 4, 5, 6]) assert.equal(judge(weekly, through).status, "watching");
  assert.equal(judge(weekly, 7).status, "done");
});

test("the watch says so when it can't compare", () => {
  assert.match(judge(traffic(0, 0), 7).note, /Too little search traffic/);
  assert.match(judge(undefined, 3).note, /No Search Console numbers/);
  assert.equal(judge(undefined, 3).status, "watching");
  const late = judge(undefined, 10);
  assert.equal(late.status, "done");
  assert.match(late.note, /no Search Console numbers/);
  // Numbers that start too late to have the two weeks before are no comparison.
  assert.equal(judge(traffic(10, 1), 4, { dataFrom: day(-5) }).status, "watching");
});

test("once a person keeps a change, a drop no longer asks", () => {
  assert.equal(judge(traffic(10, 1), 4, { keep: true }).status, "watching");
  const done = judge(traffic(10, 1), 7, { keep: true });
  assert.equal(done.status, "done");
  assert.match(done.note, /a person chose to keep/);
});

test("days follow Pacific time", () => {
  assert.equal(pacificDay("2026-12-02T07:00:00Z"), "2026-12-01");
  assert.equal(pacificDay("2026-12-02T09:00:00Z"), "2026-12-02");
});
