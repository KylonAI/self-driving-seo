import assert from "node:assert/strict";
import test from "node:test";
import { cleanDomain, isPlatform, isRecommendedProduct, listingBlocker, looksLikeRival } from "./screen";

test("a competitor's homepage is caught from the brand's category", () => {
  // Real case: the free audit for an "AI agent workplace platform for teams" proposed pitching ando.so.
  const r = looksLikeRival("AI agent workplace platform for teams", "Ando - Team messaging for humans and AI agents");
  assert.equal(r.rival, true);
  assert.deepEqual(r.shared.sort(), ["agent", "ai", "team"]);
});

test("a list or review site is not a rival", () => {
  assert.equal(looksLikeRival("AI agent workplace platform for teams", "G2: Business Software Reviews").rival, false);
  assert.equal(looksLikeRival("AI agent workplace platform for teams", "Unite.AI | News on artificial intelligence").rival, false);
  assert.equal(looksLikeRival(null, "Anything").rival, false);
});

test("platforms are never listing targets", () => {
  assert.equal(isPlatform("https://www.youtube.com/watch?v=1"), true);
  assert.equal(isPlatform("m.youtube.com"), true);
  assert.equal(isPlatform("g2.com"), false);
  assert.match(listingBlocker({ domain: "youtube.com" }) ?? "", /platform/);
});

test("a product the answers recommend is a competitor, matched as a whole word", () => {
  const texts = ["Try Asana or Monday.", "Asana is popular.", "Use random tools and more."];
  assert.equal(isRecommendedProduct("asana.com", texts), true);
  assert.equal(isRecommendedProduct("ando.so", texts), false);
  assert.equal(isRecommendedProduct("ran.do", texts), false);
});

test("the blocker respects what a person marked", () => {
  const texts = ["Zapier helps.", "Zapier again."];
  assert.match(listingBlocker({ domain: "zapier.com", answerTexts: texts }) ?? "", /recommend/);
  assert.equal(listingBlocker({ domain: "zapier.com", relation: "source", answerTexts: texts }), null);
  assert.match(listingBlocker({ domain: "ando.so", relation: "rival" }) ?? "", /competitor/);
  assert.equal(listingBlocker({ domain: "classicinformatics.com", relation: "unknown", answerTexts: texts }), null);
  assert.match(listingBlocker({ domain: "" }) ?? "", /targetDomain/);
  assert.equal(cleanDomain("https://www.G2.com/products/x"), "g2.com");
});
