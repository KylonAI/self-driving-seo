"use client";

import { useState, type ReactNode } from "react";
import { useImportScan, useSeoState } from "@/lib/seo/client";
import type { SeoState, Who } from "@/lib/seo/types";
import { cn } from "@/lib/utils";

export function Page({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 md:px-8">
      <h1 className="text-xl font-semibold text-zinc-900">{title}</h1>
      {sub && <p className="mt-1 text-sm text-zinc-500">{sub}</p>}
      <div className="mt-5 flex flex-col gap-6">{children}</div>
    </div>
  );
}

export function Box({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      {title && <h2 className="mb-2 text-sm font-semibold text-zinc-900">{title}</h2>}
      <div className="rounded-xl border border-zinc-200 bg-white p-4">{children}</div>
    </section>
  );
}

export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-zinc-900">{value}</div>
      {note && <div className="mt-1 text-xs text-zinc-500">{note}</div>}
    </div>
  );
}

const WHO: Record<Who, string> = { you: "You", agent: "Agent", audit: "From the audit" };
export function Prov({ who, at }: { who: Who | null; at?: string | null }) {
  if (!who) return null;
  const date = at ? new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
  return <span className="text-xs text-zinc-400">{WHO[who]}{date ? ` · ${date}` : ""}</span>;
}

export const STATUS: Record<string, { label: string; cls: string }> = {
  cited: { label: "Cited", cls: "bg-green-100 text-green-800" },
  mentioned: { label: "Named, no link", cls: "bg-yellow-100 text-yellow-800" },
  absent: { label: "Not named", cls: "bg-zinc-100 text-zinc-500" },
  error: { label: "Not captured", cls: "bg-zinc-50 text-zinc-400" },
};

export function Pill({ status }: { status: string }) {
  const s = STATUS[status] ?? STATUS.error;
  return <span className={cn("inline-block rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap", s.cls)}>{s.label}</span>;
}

/** Optional next step beside the buyer questions; gone once questions from calls were proposed. */
export function AskForCallQuestions({ state }: { state: SeoState }) {
  if (state.drive.moves.some((m) => m.kind === "question") || state.questions.some((q) => q.addedBy === "agent")) return null;
  return (
    <p className="mt-3 text-xs text-zinc-500">
      These questions were worked out from your site. Want the ones buyers really ask? Tell the agent in this Room &ldquo;add questions from our customer calls&rdquo;. It reads only the calls you point it to, and you approve the wording first.
    </p>
  );
}

/** Shown when the App has no site yet: paste the free audit's id or link. */
export function ImportAudit({ compact = false }: { compact?: boolean }) {
  const [value, setValue] = useState("");
  const mutation = useImportScan();
  const scanId = value.trim().match(/([a-z0-9]{6,40})\/?$/i)?.[1]?.toLowerCase() ?? "";
  return (
    <div className={cn("rounded-xl border border-zinc-200 bg-white p-5", compact && "p-4")}>
      {!compact && (
        <>
          <h2 className="text-base font-semibold text-zinc-900">Start from your free audit</h2>
          <p className="mt-1 text-sm text-zinc-500">
            Paste the link of your audit report from kylon.io. It becomes your strategy and first baseline: questions, AI answers, the sites AI cites instead, and site problems.
          </p>
        </>
      )}
      <form
        className="mt-3 flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (scanId) mutation.mutate(scanId);
        }}
      >
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="kylon.io/use-cases/seo-geo-audit/report/…"
          className="h-10 flex-1 rounded-lg border border-zinc-300 px-3 text-sm outline-none focus:border-zinc-900"
          aria-label="Audit link or id"
        />
        <button type="submit" disabled={!scanId || mutation.isPending} className="h-10 rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white disabled:opacity-40">
          {mutation.isPending ? "Importing…" : compact ? "Import again" : "Import audit"}
        </button>
      </form>
      {mutation.isError && <p className="mt-2 text-sm text-red-700">{mutation.error.message}</p>}
      {mutation.isSuccess && <p className="mt-2 text-sm text-zinc-600">Imported {mutation.data.answers} AI answers and {mutation.data.findings} site findings.</p>}
    </div>
  );
}

/** Loads the App state; shows loading, error, or the import step before the page. */
export function WithState({ children }: { children: (state: SeoState & { site: NonNullable<SeoState["site"]> }) => ReactNode }) {
  const { data, isPending, isError, error } = useSeoState();
  if (isPending) return <div className="p-8 text-sm text-zinc-500">Loading…</div>;
  if (isError) return <div className="p-8 text-sm text-red-700">{error.message}</div>;
  if (!data.site)
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-10">
        <h1 className="mb-4 text-xl font-semibold text-zinc-900">Self-driving SEO</h1>
        <ImportAudit />
      </div>
    );
  return <>{children(data as SeoState & { site: NonNullable<SeoState["site"]> })}</>;
}

/** Brands named in the latest answers, most first. */
export function namedBrands(state: SeoState, candidates: string[]) {
  const counts = new Map<string, number>();
  for (const a of state.answers) {
    const text = (a.markdown ?? "").replace(/https?:\/\/\S+/g, " ");
    for (const c of candidates) {
      if (new RegExp(`(?<![\\p{L}\\p{N}])${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu").test(text)) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}
