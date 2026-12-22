import assert from "node:assert/strict";
import { test } from "node:test";
import { standingOf } from "./standing";

const of = (markdown: string | null, domains: string[] = []) => standingOf({ markdown, sources: domains.map((d) => ({ domain: d, url: `https://${d}/` })) }, "www.acme.com", ["Acme"]);

test("a source or an inline link to the site is cited", () => {
  assert.equal(of("Try these.", ["www.acme.com"]), "cited");
  assert.equal(of("Try these.", ["shop.acme.com"]), "cited");
  assert.equal(of("See [this](https://acme.com/x)."), "cited");
});
test("the name without a link is mentioned, and look-alikes are not", () => {
  assert.equal(of("Acme is good.", ["other.com"]), "mentioned");
  assert.equal(of("Acmeology and notacme.com", ["notacme.com"]), "absent");
  assert.equal(of("Read https://blog.test/acme-review"), "absent");
});
test("an empty answer was not captured, which is not the same as absent", () => {
  assert.equal(of(null), "error");
  assert.equal(of("  "), "error");
});
