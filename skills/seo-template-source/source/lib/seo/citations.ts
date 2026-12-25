/** Pure helpers for Google AI Overview citations; no server imports, so tests can run them. */

export interface AioCitation { domain: string; keyword: string; volume: number | null; url: string; title: string | null; passage: string | null; position: number | null; seenAt: string | null }
export interface AioGroup extends AioCitation { variants: string[] }

const FILLER = new Set(["a", "an", "and", "the", "for", "of", "in", "on", "to", "with", "that", "by", "is", "are"]);

/** The same search in another word order, plural or accent gets the same key. */
export function searchKey(keyword: string): string {
  const words = keyword
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !FILLER.has(w))
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
  return [...new Set(words)].sort().join(" ");
}

/**
 * Google reports one volume for all wordings of a search, so rows with the same cited page
 * and the same volume are shown as one search with its variants. Highest volume first.
 */
export function groupSearches(rows: AioCitation[]): AioGroup[] {
  const groups = new Map<string, AioGroup>();
  for (const r of [...rows].sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0))) {
    const key = r.volume ? `${r.domain}|${r.url}|${r.volume}` : `${r.domain}|${r.url}|${searchKey(r.keyword)}`;
    const hit = groups.get(key);
    if (hit) hit.variants.push(r.keyword);
    else groups.set(key, { ...r, variants: [] });
  }
  return [...groups.values()];
}

/** Searches where a competitor is cited and the site isn't. */
export function citationGap(own: AioCitation[], others: AioCitation[]): AioGroup[] {
  const mine = new Set(own.map((r) => searchKey(r.keyword)));
  return groupSearches(others.filter((r) => !mine.has(searchKey(r.keyword))));
}

/** What the page and the agent read: the gap and the site's own citations, cut to the most searched. */
export function summarize(citations: AioCitation[], ownDomain: string, limit: number) {
  const own = citations.filter((c) => c.domain === ownDomain);
  const gap = citationGap(own, citations.filter((c) => c.domain !== ownDomain));
  const cited = groupSearches(own);
  const seen = citations.flatMap((c) => (c.seenAt ? [c.seenAt] : [])).sort();
  return { seenFrom: seen[0] ?? null, seenTo: seen.at(-1) ?? null, gap: gap.slice(0, limit), gapTotal: gap.length, cited: cited.slice(0, limit), citedTotal: cited.length };
}

export const hostOf = (value: string) =>
  value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/^www\./, "");
