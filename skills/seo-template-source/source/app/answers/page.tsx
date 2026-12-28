"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import AiAnswerScreens, { type CapturedAnswer } from "@/components/ai-answer-screen";
import { AiOverviews, LostSearches } from "@/components/ai-overviews";
import { AskForCallQuestions, Page, Pill, WithState } from "@/components/seo-kit";

const ENGINES = ["chatgpt", "gemini", "google_ai_mode", "claude"];
const NAME: Record<string, string> = { chatgpt: "ChatGPT", gemini: "Gemini", google_ai_mode: "Google AI Mode", claude: "Claude" };
const VIEWS = [["", "Your questions"], ["overviews", "Google AI Overviews"], ["searches", "Searches behind lost answers"]] as const;
const SUB: Record<string, string> = {
  "": "Every tracked question in every app. Open a question to see each answer as it appeared.",
  overviews: "Which Google searches show an AI Overview that cites you or a competitor.",
  searches: "What the apps searched the web for before answering without you. Ranking for these searches makes it easier for them to find you.",
};
const TONE: Record<string, { label: string; tone: "good" | "mid" | "bad" | "neutral" }> = {
  cited: { label: "Cited", tone: "good" },
  mentioned: { label: "Named, no link", tone: "mid" },
  absent: { label: "Not named", tone: "bad" },
  error: { label: "Not captured", tone: "neutral" },
};

function Answers() {
  const params = useSearchParams();
  const router = useRouter();
  const open = Number(params.get("q") ?? "-1");
  const view = VIEWS.some(([v]) => v === params.get("view")) ? params.get("view")! : "";
  return (
    <WithState>
      {(s) => {
        const questions = [...new Set(s.answers.map((a) => a.question))];
        const waiting = s.questions.filter((q) => q.tracked && !questions.includes(q.text));
        const rows = (q: string) => s.answers.filter((a) => a.question === q) as unknown as CapturedAnswer[];
        return (
          <Page title="AI answers" sub={SUB[view]}>
            <div role="tablist" aria-label="AI answers" className="-mb-2 flex gap-1 overflow-x-auto">
              {VIEWS.map(([v, label]) => (
                <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => router.replace(v ? `/answers?view=${v}` : "/answers", { scroll: false })} className={`rounded-lg px-3 py-1.5 text-sm whitespace-nowrap ${view === v ? "bg-zinc-900 text-white" : "text-zinc-700 hover:bg-zinc-100"}`}>{label}</button>
              ))}
            </div>
            {view === "overviews" && <AiOverviews />}
            {view === "searches" && <LostSearches state={s} />}
            {view === "" && (<>
            <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
              <table className="w-full min-w-[720px] text-sm">
                <thead><tr className="border-b border-zinc-200 text-left text-zinc-500"><th className="p-3 font-medium">Question</th>{ENGINES.map((e) => <th key={e} className="p-3 font-medium">{NAME[e]}</th>)}</tr></thead>
                <tbody>
                  {questions.map((q, i) => (
                    <tr key={q} className={`cursor-pointer border-b border-zinc-100 last:border-0 hover:bg-zinc-50 ${open === i ? "bg-zinc-50" : ""}`} onClick={() => router.replace(`/answers?q=${open === i ? -1 : i}`, { scroll: false })}>
                      <td className="max-w-[360px] p-3">{q}</td>
                      {ENGINES.map((e) => { const a = s.answers.find((x) => x.question === q && x.engine === e); return <td key={e} className="p-3">{a ? <Pill status={a.status} /> : <span className="text-zinc-300">—</span>}</td>; })}
                    </tr>
                  ))}
                  {waiting.map((q) => (
                    <tr key={q.id} className="border-b border-zinc-100 last:border-0">
                      <td className="max-w-[360px] p-3">{q.text}</td>
                      <td colSpan={ENGINES.length} className="p-3 text-zinc-500">No answers yet. Next check: Monday.</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <AskForCallQuestions state={s} />
            {open >= 0 && questions[open] && (
              <section>
                <h2 className="mb-1 text-base font-semibold text-zinc-900">{questions[open]}</h2>
                <AiAnswerScreens answers={rows(questions[open])} brandNames={s.site.brandNames} ownDomain={s.site.domain} standingOf={(a) => TONE[a.status ?? "error"] ?? TONE.error} />
              </section>
            )}
            </>)}
          </Page>
        );
      }}
    </WithState>
  );
}

export default function AnswersPage() {
  return (
    <Suspense>
      <Answers />
    </Suspense>
  );
}
