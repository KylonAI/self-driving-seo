"use client";

import { Box, Page, WithState } from "@/components/seo-kit";

export default function Reports() {
  return (
    <WithState>
      {(s) => (
        <Page title="Reports" sub="One report a week, same shape: the verdict, the moves, what else was checked.">
          {s.reports.length ? (
            s.reports.map((r) => (
              <Box key={r.id} title={`Week of ${new Date(r.weekOf + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`}>
                <p className="text-base text-zinc-900">{r.verdict}</p>
                <ol className="mt-3 list-decimal pl-5 text-sm">{r.moves.map((m) => <li key={m.title}><b className="font-medium">{m.title}</b> <span className="text-zinc-600">{m.detail}</span></li>)}</ol>
                {r.checked.length > 0 && <details className="mt-3 text-sm"><summary className="cursor-pointer text-zinc-500">What else was checked</summary><ul className="mt-2 pl-5">{r.checked.map((c) => <li key={c.item}>{c.item}: {c.decision}</li>)}</ul></details>}
              </Box>
            ))
          ) : (
            <Box><p className="text-sm text-zinc-500">The first weekly report arrives after the Monday check runs. Until then, the Overview shows where you stand from your free audit.</p></Box>
          )}
        </Page>
      )}
    </WithState>
  );
}
