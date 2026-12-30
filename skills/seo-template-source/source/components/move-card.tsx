"use client";

import { useState } from "react";
import { useDecide, useDecideWatch } from "@/lib/seo/client";
import type { PastOutreach, SeoMove, SeoWatch } from "@/lib/seo/types";

export const KIND_LABEL: Record<string, string> = { page: "Page", listing: "Listing", fix: "Fix", other: "Move" };
export const STAGE_LABEL: Record<string, string> = {
  proposed: "Proposed",
  drafting: "Drafting",
  your_turn: "Your turn",
  live: "Live",
  measured: "Measured",
  dropped: "Dropped",
};

/** The exact text to paste and where it goes. Shown as plain text, never rendered. */
function PasteBlock({ text, where }: { text: string; where: string }) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  };
  return (
    <div className="mt-2 rounded-lg border border-zinc-200">
      <div className="flex items-start justify-between gap-3 border-b border-zinc-200 px-3 py-2">
        <div className="min-w-0 text-xs text-zinc-700 break-words"><span className="font-medium text-zinc-900">Paste into:</span> {where}</div>
        <button type="button" onClick={copy} className="shrink-0 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white">
          {copied === "yes" ? "Copied" : "Copy"}
        </button>
      </div>
      <pre tabIndex={0} aria-label="Text to paste" className="max-h-60 overflow-auto px-3 py-2 font-mono text-xs whitespace-pre-wrap break-words text-zinc-800">{text}</pre>
      <div aria-live="polite" className="sr-only">{copied === "yes" ? "Copied" : ""}</div>
      {copied === "no" && <div className="px-3 pb-2 text-xs text-red-700">Couldn&apos;t copy. Select the text above instead.</div>}
    </div>
  );
}

const OUTCOME_LABEL: Record<string, string> = { no_reply: "No reply yet", talking: "The conversation is open", declined: "They declined", listed: "The listing is done" };

/** Whether anyone wrote to this site before, so a person doesn't pitch it twice. */
function EarlierContact({ past }: { past: PastOutreach | null }) {
  if (past?.contactedOn)
    return (
      <div className="mt-1.5 rounded-md bg-yellow-50 px-2 py-1 text-xs break-words text-yellow-900">
        Already contacted on {new Date(`${past.contactedOn}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}. {OUTCOME_LABEL[past.outcome ?? ""] ?? ""}{past.note ? `: ${past.note}` : "."}
      </div>
    );
  return (
    <div className="mt-1 text-xs break-words text-zinc-500">
      {past?.lookedIn.length ? `No earlier contact found. Searched: ${past.lookedIn.join(", ")}.` : past ? "Couldn't check for earlier contact: there was no email or CRM to search." : "Not checked for earlier contact yet."}
    </div>
  );
}

/** One move waiting for a person: what, why, the evidence, and the decision buttons. */
export function DecisionItem({ move }: { move: SeoMove }) {
  const decide = useDecide();
  const pending = decide.isPending;
  const proposed = move.stage === "proposed";
  const paste = move.stage === "your_turn" && move.pasteText && move.pasteWhere ? { text: move.pasteText, where: move.pasteWhere } : null;
  return (
    <div className="border-t border-zinc-100 py-3 first:border-0 first:pt-0">
      <div className="flex items-start gap-2">
        <span className="mt-0.5 rounded-md bg-zinc-100 px-1.5 py-0.5 text-[11px] text-zinc-700">{KIND_LABEL[move.kind]}</span>
        <div className="font-medium text-zinc-900">{move.title}</div>
      </div>
      {(move.owner || move.lane || move.locale) && (
        <div className="mt-1 text-[11px] text-zinc-500">{[move.owner && `For ${move.owner}`, move.lane, move.locale && move.locale.toUpperCase()].filter(Boolean).join(" · ")}</div>
      )}
      {move.evidence && <div className="mt-1.5 border-l-2 border-zinc-200 pl-2 text-xs text-zinc-600">{move.evidence}</div>}
      {move.changedSince && (
        <div className="mt-1.5 rounded-md bg-yellow-50 px-2 py-1 text-xs text-yellow-900">
          This page changed on {new Date(move.changedSince).toLocaleDateString("en-US", { month: "short", day: "numeric" })}, after this was proposed. Check it is still needed.
        </div>
      )}
      {move.kind === "listing" && <EarlierContact past={move.pastOutreach} />}
      {(move.ask ?? move.why) && <div className="mt-1 text-xs text-zinc-500">{move.ask ?? move.why}</div>}
      {paste && <PasteBlock {...paste} />}
      <div className="mt-2 flex flex-wrap gap-2">
        {proposed ? (
          <button type="button" disabled={pending} onClick={() => decide.mutate({ moveId: move.id, decision: "approved" })} className="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40">
            Go ahead
          </button>
        ) : (
          <>
            {move.actionUrl && (
              <a href={move.actionUrl} target="_blank" rel="noreferrer" className="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white">
                {move.actionLabel ?? "Open"}
              </a>
            )}
            <button type="button" disabled={pending} onClick={() => decide.mutate({ moveId: move.id, decision: "approved" })} className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium disabled:opacity-40">
              {move.kind === "listing" ? "I sent it" : paste ? "I pasted it" : "I published it"}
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

/** An automatic fix whose traffic dropped or whose page broke: put it back, or keep it. */
export function WatchItem({ watch, title }: { watch: SeoWatch; title: string | null }) {
  const decide = useDecideWatch();
  const goingBack = watch.decision === "revert";
  return (
    <div className="border-t border-zinc-100 py-3 first:border-0 first:pt-0">
      <div className="flex items-start gap-2">
        <span className="mt-0.5 rounded-md bg-red-100 px-1.5 py-0.5 text-[11px] text-red-800">{goingBack ? "Putting back" : "Check"}</span>
        <div className="font-medium break-all text-zinc-900">{watch.page}</div>
      </div>
      {watch.trafficNote && <div className="mt-1.5 border-l-2 border-zinc-200 pl-2 text-xs text-zinc-600">{watch.trafficNote}</div>}
      <div className="mt-1 text-xs text-zinc-500">
        {title ? `${title}. ` : ""}Published without asking on {new Date(watch.publishedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}; only link addresses changed.
        {goingBack && " The agent restores the old links on its next daily run. If that can't be done, or you fixed the page yourself, settle it here."}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {!goingBack && (
          <button type="button" disabled={decide.isPending} onClick={() => decide.mutate({ watchId: watch.id, decision: "revert" })} className="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40">
            Revert
          </button>
        )}
        <button type="button" disabled={decide.isPending} onClick={() => decide.mutate({ watchId: watch.id, decision: "keep" })} className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium disabled:opacity-40">
          {goingBack ? "Leave it as it is" : "Keep watching"}
        </button>
      </div>
      {decide.isError && <div className="mt-1 text-xs text-red-700">{decide.error.message}</div>}
    </div>
  );
}
