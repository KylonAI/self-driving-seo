import assert from "node:assert/strict";
import { test } from "node:test";
import { citationGap, groupSearches, hostOf, searchKey, summarize, type AioCitation } from "./citations";

const row = (keyword: string, volume: number | null, url = "https://a.com/x", domain = "a.com"): AioCitation => ({ domain, keyword, volume, url, title: null, passage: null, position: 1, seenAt: null });

test("word order, plurals, filler words and accents don't make a new search", () => {
  assert.equal(searchKey("tote bags with zip"), searchKey("zip tote bag"));
  assert.equal(searchKey("Numéro neuf"), searchKey("neuf numero"));
  assert.notEqual(searchKey("leather tote"), searchKey("leather pouch"));
  assert.equal(searchKey("dress"), "dress");
});

test("wordings of one search are shown once, highest volume first", () => {
  const g = groupSearches([row("leather tote", 8100), row("tote bag that zips", 12100), row("zip tote bag", 12100)]);
  assert.deepEqual(g.map((x) => [x.keyword, x.variants.length]), [["tote bag that zips", 1], ["leather tote", 0]]);
});

test("rows without a volume are only grouped when the search is the same", () => {
  assert.equal(groupSearches([row("red bag", null), row("blue bag", null), row("bags red", null)]).length, 2);
});

test("the gap leaves out searches that already cite the site", () => {
  const gap = citationGap([row("zip tote bag", 100)], [row("tote bags with zip", 100, "https://b.com/", "b.com"), row("work tote", 50, "https://b.com/", "b.com")]);
  assert.deepEqual(gap.map((x) => x.keyword), ["work tote"]);
});

test("the summary is cut to the limit but keeps the full counts", () => {
  const seen = (r: AioCitation, seenAt: string) => ({ ...r, seenAt });
  const s = summarize([seen(row("red tote", 9), "2026-11-01"), seen(row("blue tote", 5), "2026-09-01"), row("work bag", 7, "https://b.com/", "b.com"), row("tote red", 9, "https://b.com/", "b.com"), row("gym bag", 3, "https://b.com/", "b.com")], "a.com", 1);
  assert.deepEqual([s.gap.map((g) => g.keyword), s.gapTotal, s.cited.map((g) => g.keyword), s.citedTotal], [["work bag"], 2, ["red tote"], 2]);
  assert.deepEqual([s.seenFrom, s.seenTo], ["2026-09-01", "2026-11-01"]);
});

test("hostOf reads links and bare domains", () => {
  assert.equal(hostOf("https://www.Example.com/a?b"), "example.com");
  assert.equal(hostOf("example.com"), "example.com");
});
