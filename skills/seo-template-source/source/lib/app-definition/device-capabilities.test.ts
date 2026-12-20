import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAppRegistration } from "./contracts";
import type { AppDefinition } from "./types";

const definition = (): AppDefinition => ({
  app: { id: "capability_app", name: "Location", description: "Location", version: "1.0.0", baseUrl: "https://example.test" },
  dataViewer: { mode: "disabled" }, entities: [],
});
test("device declarations survive registration with their exact published purpose", () => {
  const app = definition();
  app.capabilities = [{ scope: "location", purpose: "  Show your current position.  " }];
  const declaration = buildAppRegistration(app).manifest.capabilities;
  assert.deepEqual(declaration, [{ scope: "location", purpose: "Show your current position." }]);
});
test("omitting declarations stays omission and an explicit empty set stays empty", () => {
  const app = definition();
  assert.equal("capabilities" in buildAppRegistration(app).manifest, false);
  app.capabilities = [];
  assert.deepEqual(buildAppRegistration(app).manifest.capabilities, []);
});
test("invalid scopes, duplicate scopes and invalid purposes cannot reach a preview", () => {
  for (const capabilities of [null, {}, [{ scope: "camera", purpose: "Photo" }],
    [{ scope: "location", purpose: "" }], [{ scope: "location", purpose: "a\nb" }],
    [{ scope: "location", purpose: "x".repeat(301) }],
    [{ scope: "location", purpose: "A" }, { scope: "location", purpose: "B" }]]) {
    const app = definition();
    app.capabilities = capabilities as AppDefinition["capabilities"];
    assert.throws(() => buildAppRegistration(app));
  }
});
