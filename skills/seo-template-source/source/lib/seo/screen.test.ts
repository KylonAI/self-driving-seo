import assert from "node:assert/strict";
import test from "node:test";
import { contactBlocker, isListingHost, isSharedHost, mergeContact, sameSite, pageSummary, cleanDomain, isPlatform, isRecommendedProduct, listingBlocker, looksLikeRival } from "./screen";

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

test("a site already contacted isn't pitched again until its quiet time is over", () => {
  const now = Date.parse("2026-06-30T12:00:00Z");
  const on = (contactedOn: string | null, outcome: "no_reply" | "talking" | "declined" | "listed" | null, domain = "some-list.com") => contactBlocker(domain, { contactedOn, outcome }, now);
  assert.equal(on(null, null), null);
  assert.match(on("2026-06-01", "no_reply") ?? "", /already contacted on 2026-06-01, with no reply/);
  assert.match(on("2026-06-01", "talking") ?? "", /conversation is open/);
  assert.equal(on("2026-03-01", "no_reply"), null);
  assert.match(on("2026-03-01", "declined") ?? "", /declined/);
  assert.equal(on("2025-06-01", "declined"), null);
  assert.match(on("2020-01-01", "listed") ?? "", /listing is done/);
});

test("one contact on a forum or blog host says nothing about the next", () => {
  assert.equal(isSharedHost("old.reddit.com"), true);
  assert.equal(isSharedHost("g2.com"), false);
  assert.equal(contactBlocker("reddit.com", { contactedOn: new Date().toISOString().slice(0, 10), outcome: "declined" }), null);
});

test("a site and its subdomains are one site, except on a shared host", () => {
  assert.equal(sameSite("blog.some-list.com", "some-list.com"), true);
  assert.equal(sameSite("some-list.com", "blog.some-list.com"), true);
  assert.equal(sameSite("awesome-list.com", "list.com"), false);
  assert.equal(sameSite("ann.substack.com", "substack.com"), false);
});

test("a new search adds to what is known and never weakens it", () => {
  const none = { contactedOn: null, outcome: null, note: null, dismissed: [] as string[] };
  const no = { contactedOn: "2026-06-01", outcome: "declined" as const, note: "Link exchanges only", dismissed: [] as string[] };
  const mail = (contactedOn: string) => ({ contactedOn, outcome: "no_reply" as const, note: null });
  assert.deepEqual(mergeContact(no, none), no);
  assert.deepEqual(mergeContact(no, mail("2026-05-01")), no);
  assert.deepEqual(mergeContact(no, mail("2026-06-02")), { ...no, contactedOn: "2026-06-02" });
  assert.equal(mergeContact(no, { contactedOn: "2026-07-01", outcome: "talking", note: null }).outcome, "talking");
  const cleared = mergeContact(no, { ...none, wrongMatch: true });
  assert.deepEqual(cleared, { ...none, dismissed: ["2026-06-01"] });
  assert.deepEqual(mergeContact(cleared, no), cleared);
  assert.equal(mergeContact(cleared, mail("2026-06-02")).contactedOn, "2026-06-02");
  assert.equal(mergeContact(no, { ...mail("2026-05-01"), wrongMatch: true }).contactedOn, "2026-05-01");
});

test("a dismissed contact stays away without hiding a real one", () => {
  const none = { contactedOn: null, outcome: null, note: null };
  const wrong = { contactedOn: "2026-06-01", outcome: "declined" as const, note: "Another site", dismissed: [] as string[] };
  const real = { contactedOn: "2026-05-01", outcome: "declined" as const, note: "Real" };
  // An older real answer found later counts, and the wrong one doesn't come back over it.
  const found = mergeContact(mergeContact(wrong, { ...none, wrongMatch: true }), real);
  assert.deepEqual(found, { ...real, dismissed: ["2026-06-01"] });
  assert.deepEqual(mergeContact(found, wrong), found);
  // Correcting with the real one at once does the same, also when it is sent twice.
  const once = mergeContact(wrong, { ...real, wrongMatch: true });
  assert.deepEqual(once, found);
  assert.deepEqual(mergeContact(once, { ...real, wrongMatch: true }), once);
  // A second wrong match doesn't forget the first.
  const second = mergeContact(mergeContact(found, { ...wrong, contactedOn: "2026-07-01" }), { ...none, wrongMatch: true });
  assert.deepEqual(second.dismissed, ["2026-06-01", "2026-07-01"]);
  assert.equal(mergeContact(second, wrong).contactedOn, null);
});

test("a site that lists us stays listed until they say no", () => {
  const listed = { contactedOn: "2026-01-01", outcome: "listed" as const, note: "Our page", dismissed: [] as string[] };
  const later = (outcome: "talking" | "no_reply" | "declined") => mergeContact(listed, { contactedOn: "2026-06-01", outcome, note: null });
  assert.deepEqual(later("talking"), { ...listed, contactedOn: "2026-06-01" });
  assert.deepEqual(later("no_reply"), { ...listed, contactedOn: "2026-06-01" });
  assert.equal(later("declined").outcome, "declined");
});

test("page summary reads title and descriptions in any attribute order", () => {
  const html = `<title>Ando: AI agents for your team</title><meta content="Ando's workspace for teams" name="description"><meta property='og:description' content='Agents that work'>`;
  assert.equal(pageSummary(html), "Ando: AI agents for your team Ando's workspace for teams Agents that work");
  assert.equal(looksLikeRival("AI agent workplace platform for teams", pageSummary(html)).rival, true);
  assert.equal(pageSummary("<p>nothing</p>"), null);
});
