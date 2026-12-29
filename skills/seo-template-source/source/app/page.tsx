"use client";

import { DecisionItem, KIND_LABEL, STAGE_LABEL, WatchItem } from "@/components/move-card";
import { WithState } from "@/components/seo-kit";
import { useUndo } from "@/lib/seo/client";
import type { SeoMove } from "@/lib/seo/types";
import { cn } from "@/lib/utils";

const ROAD: SeoMove["stage"][] = ["proposed", "drafting", "your_turn", "live", "measured"];
const when = (iso: string) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  if (mins < 1440) return `${Math.round(mins / 60)}h ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

export default function SelfDriving() {
  const undo = useUndo();
  return (
    <WithState>
      {(s) => {
        const d = s.drive;
        const brand = s.site.brandNames[0] ?? s.site.domain;
        const started = Boolean(d.goal.startedAt);
        const waiting = d.moves.filter((m) => m.stage === "proposed" || m.stage === "your_turn");
        const flagged = s.watch.filter((w) => w.moveId && w.status === "alert");
        const alerts = flagged.filter((w) => w.decision !== "revert");
        const live = d.moves.filter((m) => m.stage === "live");
        const runs = [...s.runs].reverse();
        const max = Math.max(1, d.goal.of ?? 0, ...runs.map((r) => r.buyerAnswers));
        const latest = s.runs[0];
        return (
          <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h1 className="text-xl font-semibold text-zinc-900">{s.site.domain}</h1>
                <p className="mt-1 max-w-2xl text-sm text-zinc-500">
                  Gets {brand} named when people ask AI apps and search engines. It drafts the pages, fixes and outreach; you publish and send{s.site.autoPublishFixes ? ", except link fixes that change no wording" : ""}.
                </p>
              </div>
              <span className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-1 text-sm">
                <i className={cn("inline-block h-2 w-2 rounded-full", started ? "bg-green-600" : "bg-zinc-300")} />
                {started ? "Self-driving · learning" : "Ready to start"}
              </span>
            </div>

            <div className="mt-4 grid overflow-hidden rounded-xl border border-zinc-200 bg-white md:grid-cols-[1.4fr_1fr_1fr_1fr_1fr]">
              <div className="p-4">
                <div className="text-xs text-zinc-500">Goal{d.goal.date ? ` · by ${new Date(d.goal.date + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}</div>
                <div className="font-medium text-zinc-900">{s.site.goal ?? "No goal yet"}</div>
                <div className="relative mt-2 flex h-14 items-end gap-1.5">
                  {d.goal.target != null && (
                    <div className="absolute inset-x-0 border-t border-dashed border-zinc-400" style={{ bottom: `${(d.goal.target / max) * 56}px` }}>
                      <span className="absolute -top-4 right-0 text-[11px] text-zinc-500">target {d.goal.target}</span>
                    </div>
                  )}
                  {runs.map((r) => (
                    <span key={r.id} className="flex-1 rounded-t bg-zinc-900" style={{ height: `${Math.max(3, (r.buyerNamed / max) * 56)}px` }} title={`${r.buyerNamed} of ${r.buyerAnswers}`} />
                  ))}
                  {Array.from({ length: Math.max(0, 10 - runs.length) }).map((_, i) => (
                    <span key={i} className="h-[3px] flex-1 rounded-t bg-zinc-200" />
                  ))}
                </div>
                <div className="mt-1 text-xs text-zinc-500">
                  {latest ? `Now ${latest.buyerNamed} of ${latest.buyerAnswers} buyer answers name ${brand} (${new Date(latest.ranAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })})` : "No answers yet"} · each Monday's check adds a bar
                </div>
              </div>
              {[
                ["Moves live", live.length, "watched after they go out"],
                ["Waiting for you", waiting.length + alerts.length, alerts.length ? `${alerts.length} to check` : waiting[0] ? `oldest ${when(waiting[0].createdAt)}` : "nothing now"],
                ["Done by itself", d.doneByItselfWeek, "this week"],
                ["You took over", d.tookOverPct == null ? "—" : `${d.tookOverPct}%`, d.tookOverPct == null ? "counts after a full week" : "of last week's decisions"],
              ].map(([label, value, note]) => (
                <div key={String(label)} className="border-t border-zinc-100 p-4 md:border-t-0 md:border-l">
                  <div className="text-xs text-zinc-500">{label}</div>
                  <div className="mt-1 text-2xl font-semibold text-zinc-900">{value}</div>
                  <div className="text-xs text-zinc-500">{note}</div>
                </div>
              ))}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
              {d.rules.filter((r) => r.status === "active").length
                ? `${d.rules.filter((r) => r.status === "active").length} rule${d.rules.length === 1 ? "" : "s"} learned (see Strategy).`
                : "No rules yet: these wait for you. Approve the same kind 3 times in a row and it becomes a rule."}
              {d.ruleProgress.map((r) => (
                <span key={r.kind} className="rounded-full border border-zinc-200 bg-white px-2.5 py-0.5">
                  {r.label} · {r.streak} of 3
                </span>
              ))}
            </div>

            <h2 className="mt-7 mb-2 flex justify-between text-sm font-semibold text-zinc-900">The road<span className="font-normal text-zinc-500">dashed waits for you · green is the measured result</span></h2>
            <div className="grid gap-2.5 md:grid-cols-5">
              {ROAD.map((stage) => {
                const ms = d.moves.filter((m) => m.stage === stage);
                return (
                  <div key={stage} className="min-h-28 rounded-xl bg-zinc-100 p-2">
                    <div className="mx-1 mb-2 text-xs font-semibold text-zinc-600">{STAGE_LABEL[stage]} · {ms.length}</div>
                    {ms.map((m) => (
                      <div key={m.id} className={cn("mb-2 rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-[13px]", (stage === "proposed" || stage === "your_turn") && "border-dashed")}>
                        <span className="mr-1 text-[11px] text-zinc-500">{KIND_LABEL[m.kind]}</span>
                        {m.title}
                        {m.result && <div className="mt-1.5 rounded-md bg-green-50 px-1.5 py-1 text-[11px] text-green-900">{m.result}</div>}
                      </div>
                    ))}
                    {!ms.length && <div className="mx-1 text-xs text-zinc-400">{stage === "measured" ? "Moves land here after a Monday check measures them." : "None"}</div>}
                  </div>
                );
              })}
            </div>

            <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_1.35fr_1fr]">
              <section>
                <h2 className="mb-2 flex justify-between text-sm font-semibold text-zinc-900">Next 24 hours<span className="font-normal text-zinc-500">what it plans</span></h2>
                <div className="rounded-xl border border-zinc-200 bg-white p-4">
                  {d.plan.length ? d.plan.map((p) => (
                    <div key={p.id} className="border-t border-zinc-100 py-2.5 first:border-0 first:pt-0 last:pb-0">
                      <div className="text-sm font-medium text-zinc-900">{p.atLabel}</div>
                      <div className="text-sm text-zinc-600">{p.text}</div>
                    </div>
                  )) : <div className="text-sm text-zinc-500">No plan yet.</div>}
                </div>
              </section>
              <section>
                <h2 className="mb-2 flex justify-between text-sm font-semibold text-zinc-900">Your turn · {waiting.length + alerts.length}<span className="font-normal text-zinc-500">oldest first</span></h2>
                <div className="rounded-xl border border-zinc-200 bg-white p-4">
                  {flagged.map((w) => <WatchItem key={w.id} watch={w} title={d.moves.find((m) => m.id === w.moveId)?.title ?? null} />)}
                  {waiting.length ? waiting.slice(0, 3).map((m) => <DecisionItem key={m.id} move={m} />) : !flagged.length && <div className="text-sm text-zinc-500">Nothing needs you right now.</div>}
                  {waiting.length > 3 && <div className="mt-2 text-xs text-zinc-500">{waiting.length - 3} more on the Moves page.</div>}
                </div>
              </section>
              <section>
                <h2 className="mb-2 flex justify-between text-sm font-semibold text-zinc-900">Done by itself<span className="font-normal text-zinc-500">latest first</span></h2>
                <div className="rounded-xl border border-zinc-200 bg-white p-4">
                  {d.activity.length ? d.activity.filter((a, i) => i < 6 || a.watched).map((a) => (
                    <div key={a.id} className={cn("border-t border-zinc-100 py-2.5 text-sm first:border-0 first:pt-0 last:pb-0", a.undoneAt && "text-zinc-400 line-through")}>
                      {a.canUndo && (
                        <button type="button" className="float-right text-xs text-zinc-500 underline" onClick={() => undo.mutate({ activityId: a.id })}>
                          Undo
                        </button>
                      )}
                      {a.text}
                      <div className="text-xs text-zinc-500">{a.detail ? `${a.detail} · ` : ""}{when(a.createdAt)}</div>
                    </div>
                  )) : <div className="text-sm text-zinc-500">Nothing yet.</div>}
                  {undo.isError && <div className="mt-2 text-xs text-red-700">{undo.error.message}</div>}
                </div>
              </section>
            </div>
          </div>
        );
      }}
    </WithState>
  );
}
