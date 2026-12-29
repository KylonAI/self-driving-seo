"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import type { SeoAio, SeoState } from "./types";

async function readJson<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `Request failed (${res.status})`);
  return body as T;
}

export function useSeoState() {
  return useQuery({ queryKey: queryKeys.seo(), queryFn: async () => readJson<SeoState>(await fetch("/api/seo", { cache: "no-store" })) });
}

export function useAiOverviews() {
  return useQuery({ queryKey: [...queryKeys.seo(), "ai-overviews"], queryFn: async () => (await readJson<{ check: SeoAio | null }>(await fetch("/api/ai-overviews", { cache: "no-store" }))).check });
}

export function useImportScan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (scanId: string) =>
      readJson<{ answers: number; findings: number }>(
        await fetch("/api/import-scan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scanId }) }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.seo() }),
  });
}

export function useUpdateStrategy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { goal?: string; positioning?: string; brandNames?: string[]; runCapUsd?: number; market?: string; locales?: string[]; maxWaiting?: number; category?: string; autoPublishFixes?: boolean; publishVia?: string }) =>
      readJson<{ ok: true }>(await fetch("/api/strategy", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(input) })),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.seo() }),
  });
}

function usePost<TVars>(path: (v: TVars) => string, payload?: (v: TVars) => unknown) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: TVars) =>
      readJson<unknown>(await fetch(path(v), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload?.(v) ?? {}) })),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.seo() }),
  });
}

export const useDecide = () =>
  usePost<{ moveId: string; decision: "approved" | "not_now" }>((v) => `/api/moves/${v.moveId}/decide`, (v) => ({ decision: v.decision }));
export const useDecideWatch = () =>
  usePost<{ watchId: string; decision: "keep" | "revert" }>((v) => `/api/watch/${v.watchId}/decide`, (v) => ({ decision: v.decision }));
export const useUndo = () => usePost<{ activityId: string }>((v) => `/api/activity/${v.activityId}/undo`);
export const useSetRelation = () =>
  usePost<{ name: string; domain: string | null; relation: "rival" | "source" | "unknown" }>(() => "/api/competitors", (v) => ({ name: v.name, domain: v.domain ?? undefined, relation: v.relation }));
export function useTrackQuestions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { ids: string[]; tracked: boolean }) =>
      readJson<unknown>(await fetch("/api/questions", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(v) })),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.seo() }),
  });
}
export const useDropRule = () => usePost<{ ruleId: string }>((v) => `/api/rules/${v.ruleId}/drop`);
