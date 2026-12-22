"use client";

import { DecisionItem, KIND_LABEL, STAGE_LABEL } from "@/components/move-card";
import { Box, Page, WithState } from "@/components/seo-kit";

const FOUND: Record<string, string> = { broken_link: "Broken link", redirected_link: "Link goes through a redirect", orphan_page: "No page links here" };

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
            <Box title={`Site problems · ${s.findings.filter((f) => f.status === "open" || f.status === "in_draft").length}`}>
              {s.findings.some((f) => f.status === "open" || f.status === "in_draft") ? (
                <ul className="flex flex-col gap-3 text-sm">
                  {s.findings.filter((f) => f.status === "open" || f.status === "in_draft").slice(0, 30).map((f) => (
                    <li key={f.id}>
                      <div className="break-all text-zinc-900">{FOUND[f.kind] ? `${FOUND[f.kind]}: ` : ""}{f.page}{f.status === "in_draft" && <span className="text-zinc-500"> · in today&apos;s draft</span>}</div>
                      {f.detail && <div className="mt-0.5 break-words text-zinc-500">{f.detail}</div>}
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-zinc-500">No open problems.</p>}
              {s.findings.filter((f) => f.status === "open" || f.status === "in_draft").length > 30 && <p className="mt-3 text-sm text-zinc-500">Showing the 30 most important.</p>}
              <p className="mt-3 text-sm text-zinc-500">
                {s.linkCheck
                  ? `Links last checked ${new Date(s.linkCheck.ranAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}: ${s.linkCheck.pages.toLocaleString("en-US")} pages, ${s.linkCheck.links.toLocaleString("en-US")} links${s.linkCheck.complete ? "" : ". Not every page was read"}${s.linkCheck.note ? `. ${s.linkCheck.note}` : ""}.`.replace(/\.\.$/, ".")
                  : "The Monday check also looks for broken links, redirects and pages nothing links to."}
              </p>
            </Box>
          </Page>
        );
      }}
    </WithState>
  );
}
