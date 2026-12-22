import assert from "node:assert/strict";
import { test } from "node:test";
import { agentMayMove } from "./stages";

test("an agent never starts a proposed move", () => {
  assert.equal(agentMayMove("proposed", "drafting"), false);
  assert.equal(agentMayMove("proposed", "your_turn"), false);
  assert.equal(agentMayMove("proposed", "dropped"), true);
});

test("dropping and re-proposing is no way around the ask", () => {
  assert.equal(agentMayMove("dropped", "drafting"), false);
  assert.equal(agentMayMove("dropped", "your_turn"), false);
  assert.equal(agentMayMove("dropped", "live"), false);
  assert.equal(agentMayMove("dropped", "proposed"), true);
});

test("the normal path after a person said go ahead", () => {
  assert.equal(agentMayMove("drafting", "your_turn"), true);
  assert.equal(agentMayMove("your_turn", "drafting"), true);
  assert.equal(agentMayMove("your_turn", "live"), true);
  assert.equal(agentMayMove("live", "measured"), true);
  assert.equal(agentMayMove("measured", "your_turn"), false);
  assert.equal(agentMayMove("live", "your_turn"), false);
});
