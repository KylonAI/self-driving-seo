import assert from "node:assert/strict";
import test from "node:test";
import { coversOthers, isListingHost, pageSummary, cleanDomain, isPlatform, isRecommendedProduct, listingBlocker, looksLikeRival } from "./screen";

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

test("review sites and forums the answers name are still listing targets", () => {
  const texts = ["Reddit users like X.", "See Reddit threads and G2 reviews.", "G2 ranks it first."];
  assert.equal(isListingHost("www.reddit.com"), true);
  assert.equal(listingBlocker({ domain: "reddit.com", answerTexts: texts }), null);
  assert.equal(listingBlocker({ domain: "g2.com", answerTexts: texts }), null);
  assert.match(listingBlocker({ domain: "g2.com", relation: "rival", answerTexts: texts }) ?? "", /competitor/);
});

test("page summary reads title and descriptions in any attribute order", () => {
  const html = `<title>Ando: AI agents for your team</title><meta content="Ando's workspace for teams" name="description"><meta property='og:description' content='Agents that work'>`;
  assert.equal(pageSummary(html), "Ando: AI agents for your team Ando's workspace for teams Agents that work");
  assert.equal(looksLikeRival("AI agent workplace platform for teams", pageSummary(html)).rival, true);
  assert.equal(pageSummary("<p>nothing</p>"), null);
});

test("a competitor that words its trade differently is never a listing target", () => {
  // Real case: a family dentist's first plan suggested getting listed on another dentist's site.
  for (const page of [
    "Smiles of Exampleville & Sample Springs",
    "Exampleville Dentists & Specialists | Implants, Braces 15 specialists in one office. Book today!",
    "Example Dental | Dentists at 10 offices Dental care rated 4.9 stars from 7,100+ patient reviews. New Patient exams from $99.",
    "Example Marketing | The agency that drives revenue Read over 1,100 client reviews.",
    "Example Dental | Find a Dentist Near You",
    "Example Dental News and offers. Schedule your visit.",
    "Example Clinic Find the best information about living a healthier life.",
    "Example CRM Find the best plan for your team.",
  ]) assert.equal(coversOthers(page), false, page);
});

test("lists, guides and publications are listing targets, even when they name the brand's trade", () => {
  for (const page of [
    "Example Roasters List | Every coffee roaster in the country The most complete directory of independent coffee roasters.",
    "The Exampleville Newsletter: eat, do, know The free weekly newsletter.",
    "Find a Top Rated Dentist near you Find trusted, top-rated dentists near you using reviews.",
    "Example Coffee Independent city guides to specialty coffee shops and roasters.",
    "Example AI Independent Tool Reviews &amp; Rankings",
  ]) assert.equal(coversOthers(page), true, page);
});

test("a homepage that can't be read is no proof that a site lists others", () => {
  assert.equal(coversOthers(null), false);
  assert.equal(coversOthers(""), false);
});

test("words of one trade match, and a shared town does not", () => {
  const dentist = "Family dentistry in Exampleville, TX";
  assert.deepEqual(looksLikeRival(dentist, "Family dentist in Exampleville | Example Dental").shared.sort(), ["dentistry", "family"]);
  assert.equal(looksLikeRival("Independent coffee roaster", "Example Coffee Roastery").rival, true);
  assert.equal(looksLikeRival(dentist, "Roof repair in Exampleville, TX").rival, false);
});
