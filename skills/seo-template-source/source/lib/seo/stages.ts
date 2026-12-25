import type { MoveStage } from "./types";

/**
 * The only stage changes an agent makes by itself. Everything else, above all starting a
 * proposed move, is a person's decision (POST /decide). your_turn to live records that a person
 * published or sent it; dropped to proposed re-asks, under the waiting limit.
 */
export const AGENT_MOVES: Record<MoveStage, MoveStage[]> = {
  proposed: [],
  drafting: ["your_turn"],
  your_turn: ["drafting", "live"],
  live: ["measured"],
  measured: [],
  dropped: ["proposed"],
};
export function agentMayMove(from: MoveStage, to: MoveStage) {
  return from === to || to === "dropped" || (AGENT_MOVES[from] ?? []).includes(to);
}
