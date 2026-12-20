"use client";

import { DecisionItem, KIND_LABEL, STAGE_LABEL } from "@/components/move-card";
import { Page, WithState } from "@/components/seo-kit";

export default function Moves() {
  return (
    <WithState>
      {(s) => {
        const moves = s.drive.moves;
        const waiting = moves.filter((m) => m.stage === "proposed" || m.stage === "your_turn");
        return (
          <Page title="Moves" sub="Every piece of work toward the goal, and whether it worked. A move is measured on the questions it targets at the next Monday check.">
            {waiting.length > 0 && (
              <section>
                <h2 className="mb-2 text-sm font-semibold text-zinc-900">Waiting for you · {waiting.length}</h2>
                <div className="rounded-xl border border-zinc-200 bg-white p-4">{waiting.map((m) => <DecisionItem key={m.id} move={m} />)}</div>
              </section>
            )}
            <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
              <table className="w-full min-w-[760px] text-sm">
                <thead><tr className="border-b border-zinc-200 text-left text-zinc-500"><th className="p-3 font-medium">Move</th><th className="p-3 font-medium">Kind</th><th className="p-3 font-medium">Stage</th><th className="p-3 font-medium">Targets</th><th className="p-3 font-medium">Result</th></tr></thead>
                <tbody>
                  {moves.map((m) => (
                    <tr key={m.id} className="border-b border-zinc-100 align-top last:border-0">
                      <td className="max-w-[380px] p-3"><div className="font-medium text-zinc-900">{m.title}</div>{m.evidence && <div className="mt-0.5 text-xs text-zinc-500">{m.evidence}</div>}</td>
                      <td className="p-3">{KIND_LABEL[m.kind]}</td>
                      <td className="p-3 whitespace-nowrap">{STAGE_LABEL[m.stage]}</td>
                      <td className="p-3 text-xs text-zinc-600">{m.targetQuestions.length ? `${m.targetQuestions.length} question${m.targetQuestions.length === 1 ? "" : "s"}` : "—"}</td>
                      <td className="p-3 text-xs">{m.result ?? (m.stage === "live" ? "Waiting for the next Monday check" : "—")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Page>
        );
      }}
    </WithState>
  );
}
