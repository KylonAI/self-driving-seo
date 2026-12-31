"use client";

import { useState } from "react";
import { Box, ImportAudit, Page, Prov, WithState } from "@/components/seo-kit";
import { useDropRule, useSetRelation, useTrackQuestions, useUpdateStrategy } from "@/lib/seo/client";

function EditableText({ label, value, onSave, placeholder }: { label: string; value: string | null; onSave: (v: string) => void; placeholder: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  if (!editing)
    return (
      <button type="button" className="text-left text-sm text-zinc-900 hover:underline" onClick={() => { setDraft(value ?? ""); setEditing(true); }} aria-label={`Edit ${label}`}>
        {value || <span className="text-zinc-400">{placeholder}</span>}
      </button>
    );
  return (
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); onSave(draft); setEditing(false); }}>
      <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} className="h-9 flex-1 rounded-lg border border-zinc-300 px-3 text-sm" aria-label={label} />
      <button type="submit" className="rounded-lg bg-zinc-900 px-3 text-sm text-white">Save</button>
    </form>
  );
}

const PUBLISH: Record<string, string> = { github: "GitHub pull request", cms: "CMS draft", manual: "Paste-ready file", kylon_app: "Kylon App draft" };
const RUN: Record<string, string> = { check: "Monday check", plan: "Monday plan", drive: "Daily drive", report: "Monday report", manual: "Asked by you" };

export default function Strategy() {
  const update = useUpdateStrategy();
  const drop = useDropRule();
  const relation = useSetRelation();
  const track = useTrackQuestions();
  return (
    <WithState>
      {(s) => (
        <Page title="Strategy" sub="What the agent works toward. You and the agent both edit it; every item shows who set it.">
          <Box title="Goal and positioning">
            <dl className="grid gap-x-6 gap-y-3 text-sm md:grid-cols-[160px_1fr]">
              <dt className="text-zinc-500">Goal</dt>
              <dd className="flex flex-col gap-0.5"><EditableText label="Goal" value={s.site.goal} placeholder="Add the goal, e.g. be named when people building AI agents ask for SEO data" onSave={(goal) => update.mutate({ goal })} /><Prov who={s.site.goalBy} /></dd>
              <dt className="text-zinc-500">Brand names</dt>
              <dd className="flex flex-col gap-0.5"><EditableText label="Brand names" value={s.site.brandNames.join(", ")} placeholder="Add brand names" onSave={(v) => update.mutate({ brandNames: v.split(",").map((x) => x.trim()).filter(Boolean) })} /><Prov who={s.site.brandBy} /></dd>
              <dt className="text-zinc-500">Positioning</dt>
              <dd className="flex flex-col gap-0.5"><EditableText label="Positioning" value={s.site.positioning} placeholder="Add how you want AI to describe you" onSave={(positioning) => update.mutate({ positioning })} /><Prov who={s.site.positioningBy} /></dd>
              <dt className="text-zinc-500">Sells</dt>
              <dd><EditableText label="What you sell" value={s.site.category} placeholder="Add what you sell in a few words; sites that sell the same are never pitched for a listing" onSave={(category) => update.mutate({ category })} /></dd>
              <dt className="text-zinc-500">Market</dt>
              <dd><EditableText label="Market" value={s.site.market} placeholder="Two-letter country, e.g. US" onSave={(market) => update.mutate({ market })} /></dd>
              <dt className="text-zinc-500">Languages</dt>
              <dd><EditableText label="Languages" value={s.site.locales.join(", ")} placeholder="e.g. en, ja" onSave={(v) => update.mutate({ locales: v.split(",").map((x) => x.trim()).filter(Boolean) })} /></dd>
              <dt className="text-zinc-500">Waiting at once</dt>
              <dd><EditableText label="Waiting limit" value={`${s.site.maxWaiting} per person`} placeholder="e.g. 3" onSave={(v) => { const n = Number(v.replace(/[^0-9]/g, "")); if (Number.isInteger(n) && n > 0) update.mutate({ maxWaiting: n }); }} /></dd>
              <dt className="text-zinc-500">Publishes via</dt>
              <dd>
                <select aria-label="Publishes via" value={s.drive.goal.publishVia ?? ""} disabled={update.isPending} onChange={(e) => update.mutate({ publishVia: e.target.value })} className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-sm">
                  {!s.drive.goal.publishVia && <option value="" disabled>Not set yet</option>}
                  {Object.entries(PUBLISH).filter(([via]) => via !== "kylon_app" || s.drive.goal.publishTarget || s.drive.goal.publishVia === via).map(([via, label]) => <option key={via} value={via}>{label}</option>)}
                </select>
                {s.drive.goal.publishTarget ? <span className="text-zinc-400"> · {s.drive.goal.publishTarget}</span> : null}
              </dd>
            </dl>
          </Box>
          <Box title="Publish small fixes without asking">
            <div className="flex flex-wrap items-center gap-1.5">
              {([false, true] as const).map((on) => (
                <button key={String(on)} type="button" aria-pressed={s.site.autoPublishFixes === on} disabled={update.isPending} onClick={() => s.site.autoPublishFixes !== on && update.mutate({ autoPublishFixes: on })} className={`rounded-md border px-3 py-1 text-xs disabled:opacity-40 ${s.site.autoPublishFixes === on ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-200 bg-white text-zinc-600"}`}>
                  {on ? "On" : "Off"}
                </button>
              ))}
              {s.site.autoPublishAt && <span className="text-xs text-zinc-400">Changed {new Date(s.site.autoPublishAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>}
            </div>
            <p className="mt-2 text-sm text-zinc-500">
              When on, the agent replaces a link that goes through a permanent redirect with the address it ends at, and publishes that itself. The App checks that nothing but the link address changes. New pages and any change to wording still wait for you.
            </p>
            <p className="mt-1 text-sm text-zinc-500">Each page is watched for 7 days. You are asked only if its search traffic drops by 25% or more, beyond its usual ups and downs, or the page breaks. You can undo any of them.</p>
            {s.site.autoPublishFixes && (s.drive.goal.publishVia == null || s.drive.goal.publishVia === "manual") && <p className="mt-1 text-sm text-red-700">Your site is published by hand, so every fix still waits for you.</p>}
            {s.site.autoPublishFixes && s.drive.goal.publishVia != null && s.drive.goal.publishVia !== "manual" && s.site.changesCheckedAt && !s.site.changesReliable && <p className="mt-1 text-sm text-red-700">The agent can&apos;t see every recent change on your site, so fixes still wait for you.{s.site.changesNote ? ` ${s.site.changesNote}` : ""}</p>}
          </Box>
          <Box title="Cost cap">
            <div className="text-sm"><EditableText label="Cost cap" value={`$${s.site.runCapUsd.toFixed(2)} a run`} placeholder="Set a cap" onSave={(v) => { const cap = Number(v.replace(/[^0-9.]/g, "")); if (v.trim() && Number.isFinite(cap)) update.mutate({ runCapUsd: cap }); }} /></div>
            <p className="mt-1 text-sm text-zinc-500">The most one Automation run may spend on paid data in a day. The agent reserves each call first; one that doesn&apos;t fit is skipped and logged.</p>
            {update.isError && <p className="mt-2 text-sm text-red-700">{update.error.message}</p>}
            {s.costRuns.length > 0 && (
              <table className="mt-3 w-full text-sm">
                <thead><tr className="border-b border-zinc-200 text-left text-zinc-500"><th className="py-2 font-medium">Run</th><th className="py-2 font-medium">Date</th><th className="py-2 text-right font-medium">Spent</th><th className="py-2 text-right font-medium">Skipped calls</th></tr></thead>
                <tbody>
                  {s.costRuns.map((r) => (
                    <tr key={r.id} className="border-b border-zinc-100 last:border-0"><td className="py-2">{RUN[r.automation] ?? r.automation}</td><td className="py-2">{new Date(r.date + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })}</td><td className="py-2 text-right tabular-nums">${r.committedUsd.toFixed(2)} of ${r.capUsd.toFixed(2)}</td><td className="py-2 text-right tabular-nums">{r.refused || "—"}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </Box>
          <Box title="Sites AI cites instead">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-zinc-200 text-left text-zinc-500"><th className="py-2 font-medium">Site</th><th className="py-2 font-medium">Cited in answers that leave you out</th><th className="py-2 font-medium">What it is</th><th className="py-2 font-medium">Added by</th></tr></thead>
              <tbody>
                {s.competitors.map((c) => (
                  <tr key={c.id} className="border-b border-zinc-100 last:border-0">
                    <td className="py-2">{c.name}</td>
                    <td className="py-2">{c.citedIn}</td>
                    <td className="py-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(["rival", "source"] as const).map((r) => (
                          <button key={r} type="button" disabled={relation.isPending} onClick={() => relation.mutate({ name: c.name, domain: c.domain, relation: c.relation === r ? "unknown" : r })} className={`rounded-md border px-2 py-0.5 text-xs ${c.relation === r ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-200 bg-white text-zinc-600"}`}>
                            {r === "rival" ? "Competitor" : "Listing source"}
                          </button>
                        ))}
                      </div>
                    </td>
                    <td className="py-2"><Prov who={c.addedBy} at={c.updatedAt} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-zinc-500">Competitors are never pitched for a listing. A listing source is a list, review site, directory or forum; the agent only gets listed on a site without asking once you mark it here.</p>
            {relation.isError && <p className="mt-1 text-xs text-red-700">{relation.error.message}</p>}
          </Box>
          <Box title="Key pages">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-zinc-200 text-left text-zinc-500"><th className="py-2 font-medium">Page</th><th className="py-2 font-medium">Role</th><th className="py-2 font-medium">Target</th></tr></thead>
              <tbody>{s.keyPages.map((p) => (<tr key={p.id} className="border-b border-zinc-100 last:border-0"><td className="py-2">{p.path}</td><td className="py-2 capitalize">{p.role}</td><td className="py-2">{p.target}</td></tr>))}</tbody>
            </table>
          </Box>
          <Box title="Tracked questions">
            <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm">
              {s.questions.filter((q) => q.tracked).map((q) => (<li key={q.id}>{q.text} <span className="text-zinc-400">· {q.kind === "brand" ? "about you" : "buyer question"}{s.site.locales.length > 1 ? ` · ${q.locale.toUpperCase()}` : ""}</span></li>))}
            </ol>
            <p className="mt-3 text-xs text-zinc-500">Asked to ChatGPT, Gemini, Google AI Mode and Claude every Monday once the weekly check is on.</p>
            {s.questions.some((q) => !q.tracked) && (
              <div className="mt-4 border-t border-zinc-100 pt-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-sm font-medium">Suggested, not asked yet</div>
                  <button type="button" disabled={track.isPending} onClick={() => track.mutate({ ids: s.questions.filter((q) => !q.tracked).map((q) => q.id), tracked: true })} className="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40">Track all</button>
                </div>
                <ul className="mt-2 flex flex-col gap-1.5 text-sm">
                  {s.questions.filter((q) => !q.tracked).map((q) => (
                    <li key={q.id} className="flex items-start justify-between gap-3">
                      <span>{q.text} <span className="text-zinc-400">· {q.locale.toUpperCase()}</span></span>
                      <button type="button" disabled={track.isPending} onClick={() => track.mutate({ ids: [q.id], tracked: true })} className="text-xs text-zinc-500 underline">Track</button>
                    </li>
                  ))}
                </ul>
                {track.isError && <p className="mt-1 text-xs text-red-700">{track.error.message}</p>}
              </div>
            )}
          </Box>
          <Box title="Rules it learned">
            {s.drive.rules.filter((r) => r.status === "active").length ? (
              <ul className="flex flex-col gap-2 text-sm">
                {s.drive.rules.filter((r) => r.status === "active").map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-3">
                    <span>{r.rule} <span className="text-xs text-zinc-400">· learned {new Date(r.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span></span>
                    <button type="button" className="text-xs text-zinc-500 underline" onClick={() => drop.mutate({ ruleId: r.id })}>Drop</button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-zinc-500">None yet. When you approve the same kind of move 3 times in a row, it becomes a rule here and the agent stops asking. Sending always asks, and so does publishing anything that changes wording.</p>
            )}
          </Box>
          <Box title="Research log">
            <ul className="flex flex-col gap-2 text-sm">
              {s.log.map((l) => (<li key={l.id} className="grid grid-cols-[72px_1fr] gap-3"><span className="text-zinc-400">{new Date(l.entryDate + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span><span>{l.summary}</span></li>))}
            </ul>
          </Box>
          <Box title="Refresh from a newer audit"><ImportAudit compact /></Box>
        </Page>
      )}
    </WithState>
  );
}
