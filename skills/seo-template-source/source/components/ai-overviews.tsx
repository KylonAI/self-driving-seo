"use client";

import { Box } from "@/components/seo-kit";
import type { AioGroup } from "@/lib/seo/citations";
import { useAiOverviews } from "@/lib/seo/client";
import type { SeoAio, SeoState } from "@/lib/seo/types";

const n = (v: number) => v.toLocaleString("en-US");
const month = (v: string) => new Date(v).toLocaleDateString("en-US", { month: "short", year: "numeric" });
const path = (url: string) => {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, "") + (u.pathname === "/" ? "" : u.pathname);
  } catch {
    return url;
  }
};

function Searches({ rows, total, empty }: { rows: AioGroup[]; total: number; empty: string }) {
  if (!rows.length) return <p className="text-sm text-zinc-500">{empty}</p>;
  return (
    <div className="-m-4 max-h-[520px] overflow-auto rounded-xl">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-white"><tr className="border-b border-zinc-200 text-left text-zinc-500"><th className="p-3 font-medium">Search</th><th className="p-3 text-right font-medium">Searches a month</th><th className="hidden p-3 font-medium md:table-cell">Page Google cites</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.domain} ${r.keyword} ${r.url}`} className="border-b border-zinc-100 align-top last:border-0">
              <td className="p-3">
                {r.keyword}{r.variants.length > 0 && <span className="text-zinc-500" title={r.variants.join(", ")}> +{r.variants.length} wording{r.variants.length === 1 ? "" : "s"}</span>}
                <a href={r.url} target="_blank" rel="noreferrer" className="mt-1 block break-all text-zinc-500 underline decoration-zinc-300 md:hidden">{path(r.url)}</a>
              </td>
              <td className="p-3 text-right tabular-nums">{r.volume == null ? "—" : n(r.volume)}</td>
              <td className="hidden max-w-[380px] p-3 md:table-cell">
                <a href={r.url} target="_blank" rel="noreferrer" className="break-all underline decoration-zinc-300 hover:decoration-zinc-900">{path(r.url)}</a>
                {r.passage && <p className="mt-1 line-clamp-2 text-zinc-500">{r.passage}</p>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {total > rows.length && <p className="p-3 text-sm text-zinc-500">Showing the {rows.length} most searched of {n(total)}.</p>}
    </div>
  );
}

function Pulled({ aio }: { aio: SeoAio }) {
  const rivals = aio.domains.some((d) => !d.own && d.pulled > 0);
  const [from, to] = [aio.seenFrom && month(aio.seenFrom), aio.seenTo && month(aio.seenTo)];
  const mine = aio.domains.find((d) => d.own);
  return (
    <>
      <Box title="Searches whose AI Overview cites each site">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-zinc-200 text-left text-zinc-500"><th className="py-2 font-medium">Site</th><th className="py-2 text-right font-medium">Searches</th><th className="py-2 text-right font-medium">Since last check</th></tr></thead>
          <tbody>
            {aio.domains.map((d) => {
              const change = d.previousTotal == null ? null : d.total - d.previousTotal;
              return (
                <tr key={d.domain} className="border-b border-zinc-100 align-top last:border-0">
                  <td className={`py-2 ${d.own ? "font-medium" : ""}`}>{d.domain}{d.own && " (you)"}{d.about.length > 0 && <span className="block text-zinc-500">Only searches about {d.about.join(", ")}</span>}</td>
                  <td className="py-2 text-right tabular-nums">{n(d.total)}</td>
                  <td className="py-2 text-right tabular-nums text-zinc-500">{change == null ? "First check" : change === 0 ? "No change" : `${change > 0 ? "+" : "−"}${n(Math.abs(change))}`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-3 text-sm text-zinc-500">
          Searches with a brand name are left out. United States, English. Google&apos;s results change often: these were seen {!from ? "at an unknown date" : from === to ? `in ${from}` : `between ${from} and ${to}`}.
        </p>
      </Box>
      <Box title="Competitors are cited, you aren't">
        <Searches rows={aio.gap} total={aio.gapTotal} empty={rivals ? "Every search that cites a competitor also cites you." : "No competitor citations were found in this check."} />
      </Box>
      {mine && mine.pulled < mine.total && <p className="text-sm text-zinc-500">This check read your {n(mine.pulled)} most searched of {n(mine.total)}, so a less searched term above may cite you after all.</p>}
      <Box title="You are cited">
        <Searches rows={aio.cited} total={aio.citedTotal} empty="Google's AI Overviews don't cite your site for any search in this check." />
      </Box>
    </>
  );
}

export function AiOverviews() {
  const { data, isPending, isError, error } = useAiOverviews();
  if (isPending) return <p className="text-sm text-zinc-500">Loading…</p>;
  if (isError) return <p className="text-sm text-red-700">{error.message}</p>;
  if (!data) return <Box><p className="text-sm text-zinc-500">The Monday check fills this in: which searches show a Google AI Overview that cites you, and which cite your competitors instead.</p></Box>;
  return <Pulled aio={data} />;
}

/** What the apps searched the web for when they answered a buyer question without naming the brand. */
export function LostSearches({ state }: { state: SeoState }) {
  const NAME: Record<string, string> = { chatgpt: "ChatGPT", gemini: "Gemini", google_ai_mode: "Google AI Mode", claude: "Claude" };
  const buyer = new Set(state.questions.filter((q) => q.kind === "buyer").map((q) => q.text));
  const lost = state.answers.filter((a) => a.status === "absent" && a.searchedFor?.trim() && buyer.has(a.question));
  const questions = [...new Set(lost.map((a) => a.question))];
  if (!questions.length) return <Box><p className="text-sm text-zinc-500">No app showed what it searched for in the answers that leave you out.</p></Box>;
  return (
    <>
      {questions.map((q) => (
        <Box key={q} title={q}>
          <ul className="flex flex-col gap-3 text-sm">
            {lost.filter((a) => a.question === q).map((a) => (
              <li key={a.id} className="grid gap-1 md:grid-cols-[140px_1fr]">
                <span className="text-zinc-500">{NAME[a.engine] ?? a.engine}</span>
                <span className="flex flex-col gap-1">{a.searchedFor!.split("\n").map((x) => x.trim()).filter(Boolean).map((x) => <span key={x}>{x}</span>)}</span>
              </li>
            ))}
          </ul>
        </Box>
      ))}
    </>
  );
}
