"use client";

import { useDecide } from "@/lib/seo/client";
import type { SeoMove } from "@/lib/seo/types";

export const KIND_LABEL: Record<string, string> = { page: "Page", listing: "Listing", fix: "Fix", question: "Questions", other: "Move" };
export const STAGE_LABEL: Record<string, string> = {
  proposed: "Proposed",
  drafting: "Drafting",
  your_turn: "Your turn",
  live: "Live",
  measured: "Measured",
  dropped: "Dropped",
};

/** One move waiting for a person: what, why, the evidence, and the decision buttons. */
export function DecisionItem({ move }: { move: SeoMove }) {
  const decide = useDecide();
  const pending = decide.isPending;
  const proposed = move.stage === "proposed";
  return (
    <div className="border-t border-zinc-100 py-3 first:border-0 first:pt-0">
      <div className="flex items-start gap-2">
        <span className="mt-0.5 rounded-md bg-zinc-100 px-1.5 py-0.5 text-[11px] text-zinc-700">{KIND_LABEL[move.kind]}</span>
        <div className="font-medium text-zinc-900">{move.title}</div>
      </div>
      {move.kind === "question" && (
        <ul className="mt-1.5 flex list-disc flex-col gap-0.5 pl-5 text-sm text-zinc-900">
          {move.targetQuestions.map((q) => <li key={q}>{q}</li>)}
        </ul>
      )}
      {(move.owner || move.lane || move.locale) && (
        <div className="mt-1 text-[11px] text-zinc-500">{[move.owner && `For ${move.owner}`, move.lane, move.locale && move.locale.toUpperCase()].filter(Boolean).join(" · ")}</div>
      )}
      {move.evidence && <div className="mt-1.5 border-l-2 border-zinc-200 pl-2 text-xs text-zinc-600">{move.evidence}</div>}
      {move.kind === "question" && <div className="mt-1 text-xs text-zinc-500">Asked to 4 AI apps every Monday once you approve. Nothing on your site changes.</div>}
      {(move.ask ?? move.why) && <div className="mt-1 text-xs text-zinc-500">{move.ask ?? move.why}</div>}
      <div className="mt-2 flex flex-wrap gap-2">
        {proposed ? (
          <button type="button" disabled={pending} onClick={() => decide.mutate({ moveId: move.id, decision: "approved" })} className="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40">
            {move.kind === "question" ? "Track these" : "Go ahead"}
          </button>
        ) : (
          <>
            {move.actionUrl && (
              <a href={move.actionUrl} target="_blank" rel="noreferrer" className="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white">
                {move.actionLabel ?? "Open"}
              </a>
            )}
            <button type="button" disabled={pending} onClick={() => decide.mutate({ moveId: move.id, decision: "approved" })} className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium disabled:opacity-40">
              {move.kind === "listing" ? "I sent it" : "I published it"}
            </button>
          </>
        )}
        <button type="button" disabled={pending} onClick={() => decide.mutate({ moveId: move.id, decision: "not_now" })} className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium disabled:opacity-40">
          Not now
        </button>
      </div>
      {decide.isError && <div className="mt-1 text-xs text-red-700">{decide.error.message}</div>}
    </div>
  );
}
