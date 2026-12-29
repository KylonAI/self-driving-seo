/**
 * What the agent may publish without asking, when a person has turned that on: link addresses,
 * and nothing else. Everything here fails toward asking a person.
 */

export interface LinkChange { page: string; before: string; after: string }
export interface LinkSwap { from: string; to: string }
type Differ = { ok: true; swaps: LinkSwap[] } | { ok: false; reason: string };

const ASK = "Ask a person to publish it.";
const HREF = /(?<![\w:-])(href["']?\s*[=:]\s*\{?\s*)(["'`])([^"'`]*)\2/gi;
const MD_LINK = /\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)/g;
const MD_REF = /^( {0,3}\[(?!\^)[^\]\n]+\]:[ \t]*)(\S+)/gm;
/** Tags search engines read, and code samples, where an address is the visible text. */
const NOT_A_PLAIN_LINK = /<link[\s>]|<LINK[\s>]|<base[\s>]|canonical|hreflang|http-equiv|\brel["']?\s*:|```|<pre[\s>]|<code[\s>]/;

interface Target { start: number; end: number; value: string }

/** Where the link addresses are. An href whose tag isn't in the snippet is left out, so changing it is refused. */
function targets(text: string): Target[] {
  const found: Target[] = [];
  for (const m of text.matchAll(HREF)) {
    if (/=\s*\{?\s*$/.test(m[1])) {
      const tag = [...text.slice(0, m.index).matchAll(/<([A-Za-z][\w.]*)/g)].at(-1);
      if (!tag || /^(link|base|image|use)$/.test(tag[1])) continue;
      // Past the end of that tag, href="…" is text people read.
      if (/>/.test(text.slice(tag.index, m.index).replace(/=>|"[^"]*"|'[^']*'/g, ""))) continue;
    }
    const start = m.index + m[1].length + 1;
    found.push({ start, end: start + m[3].length, value: m[3] });
  }
  for (const m of text.matchAll(MD_LINK)) {
    if (!/[\s)]/.test(text[m.index + m[0].length] ?? "") || isImage(text, m.index)) continue;
    found.push({ start: m.index + 2, end: m.index + 2 + m[1].length, value: m[1] });
  }
  for (const m of text.matchAll(MD_REF)) {
    const start = m.index + m[1].length;
    found.push({ start, end: start + m[2].length, value: m[2] });
  }
  return found.sort((a, b) => a.start - b.start);
}

/** Whether the "]" at this place closes a Markdown image, whose address is what people see. */
function isImage(text: string, close: number) {
  let depth = 0;
  for (let i = close; i >= 0; i--) {
    if (text[i] === "]") depth++;
    else if (text[i] === "[" && --depth === 0) return text[i - 1] === "!";
  }
  return true;
}

function skeleton(text: string, at: Target[]) {
  let out = "";
  let from = 0;
  for (const t of at) {
    out += `${text.slice(from, t.start)}\u0000`;
    from = t.end;
  }
  return out + text.slice(from);
}

const isAddress = (v: string) => /^https?:\/\/[^\s{}$<>"'`\\]+$/i.test(v) || /^\/(?![/\\])[^\s{}$<>"'`\\]*$/.test(v);

/** The link addresses that change between two snippets, or why this isn't only a link change. */
export function onlyLinksDiffer(before: string, after: string): Differ {
  if (!before.trim() || !after.trim()) return { ok: false, reason: "Send the text before and after the change." };
  if (before.includes("\u0000") || after.includes("\u0000")) return { ok: false, reason: "Send plain text." };
  if (before === after) return { ok: false, reason: "Nothing changes here." };
  if (NOT_A_PLAIN_LINK.test(before) || NOT_A_PLAIN_LINK.test(after))
    return { ok: false, reason: `This touches a tag search engines read or a code sample, not a plain link. ${ASK}` };
  const a = targets(before);
  const b = targets(after);
  if (a.length !== b.length || skeleton(before, a) !== skeleton(after, b))
    return { ok: false, reason: `More than a link address changes. ${ASK}` };
  const swaps: LinkSwap[] = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i].value === b[i].value) continue;
    if (!isAddress(a[i].value) || !isAddress(b[i].value)) return { ok: false, reason: `Only full web addresses and paths like /pricing can change without asking. ${ASK}` };
    if (!swaps.some((s) => s.from === a[i].value && s.to === b[i].value)) swaps.push({ from: a[i].value, to: b[i].value });
  }
  return swaps.length ? { ok: true, swaps } : { ok: false, reason: "Nothing changes here." };
}

/** The addresses a page's HTML links to, resolved against the page. */
export function linksOn(html: string, page: string): Set<string> {
  const out = new Set<string>();
  for (const m of html.matchAll(/<a\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    try {
      out.add(new URL((m[1] ?? m[2]).replace(/&amp;/g, "&").trim(), page).toString());
    } catch {
      /* not an address */
    }
  }
  return out;
}

/** One name per page, however it was written: full address or path, with or without a trailing slash. */
export function pagePath(page: string, domain: string): string | null {
  try {
    const u = new URL(page.trim(), `https://${domain}/`);
    const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
    if (!/^https?:$/.test(u.protocol) || bare(u.hostname) !== bare(domain)) return null;
    return u.pathname.replace(/\/+$/, "") || "/";
  } catch {
    return null;
  }
}

export interface Hop { url: string; status: number; location: string | null }

const HOME = /^\/([a-z]{2}(-[a-z]{2})?\/?)?$/i;
const host = (u: URL) => u.hostname.toLowerCase().replace(/^www\./, "");
const sameSite = (a: URL, b: URL) => host(a) === host(b) || host(a).endsWith(`.${host(b)}`) || host(b).endsWith(`.${host(a)}`);

/**
 * Whether the old address says, by a permanent redirect, that the new one replaces it. trail is
 * every answer from the old address on. Null when it does; otherwise why a person has to decide.
 */
export function redirectBlocker(from: string, to: string, trail: Hop[]): string | null {
  const [a, b] = [new URL(from), new URL(to)];
  const last = trail.at(-1);
  if (!last) return `${from} couldn't be read. ${ASK}`;
  if (b.protocol !== "https:") return `The new address must start with https. ${ASK}`;
  if (trail.length === 1) return `${from} answers ${last.status} and doesn't redirect, so where it should point is a choice. ${ASK}`;
  if (trail.slice(0, -1).some((h) => h.status !== 301 && h.status !== 308)) return `${from} redirects only for now, not permanently. ${ASK}`;
  if (last.status !== 200) return `${from} ends at ${last.url}, which answers ${last.status}. ${ASK}`;
  // As a browser does it: a redirect keeps the #part unless it brings its own.
  let hash = a.hash;
  for (const h of trail) if (h.location) hash = new URL(h.location, h.url).hash || hash;
  const end = new URL(last.url);
  end.hash = hash;
  if (end.toString() !== b.toString()) return `${from} leads to ${end}, not to ${to}. ${ASK}`;
  if (!sameSite(a, b)) return `${from} now leads to another site. ${ASK}`;
  if (!HOME.test(a.pathname) && HOME.test(b.pathname)) return `${from} now leads to a homepage, so the page it was is probably gone. ${ASK}`;
  return null;
}

export interface TrafficDay { date: string; clicks: number; impressions: number }
export interface WatchVerdict { status: "watching" | "alert" | "done"; note: string }

const DAY = 86_400_000;
/** Search Console counts days in Pacific time. */
export const pacificDay = (at: Date | string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
const shift = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const drop = (now: number, was: number) => Math.round((1 - now / was) * 100);

/** 25% down, counted only where the page usually gets enough to compare. */
export const DROP = 0.25;
const ENOUGH = { clicks: 10, impressions: 100 };

/**
 * Compares each full day since publishing with the same weekdays of the two weeks before it. The
 * publishing day is left out, because it is part old page and part new. A day Search Console
 * doesn't list, inside the range read, had no traffic.
 */
export function judgeWatch(x: { publishedAt: string; days: number; now: string; keep?: boolean; daily?: TrafficDay[]; dataFrom?: string | null; dataThrough?: string | null }): WatchVerdict {
  const p = pacificDay(x.publishedAt);
  const today = pacificDay(x.now);
  const baseFrom = shift(p, -14);
  const read = x.daily && x.dataFrom && x.dataThrough && x.dataFrom <= baseFrom ? x.daily : null;
  // Search Console runs about three days behind; after a few more there is nothing to wait for.
  const late = today > shift(p, x.days + 5);
  if (!read) return late
    ? { status: "done", note: `The page stayed up for ${x.days} days. There were no Search Console numbers to compare.` }
    : { status: "watching", note: "No Search Console numbers for this page yet." };
  const by = new Map(read.map((d) => [d.date, d]));
  const at = (date: string) => by.get(date) ?? { clicks: 0, impressions: 0 };
  const sum = { clicks: 0, impressions: 0 };
  const usual = { clicks: 0, impressions: 0 };
  let n = 0;
  for (let i = 1; i <= x.days; i++) {
    const date = shift(p, i);
    if (date > x.dataThrough! || date >= today) break;
    n++;
    const back = (Math.floor(i / 7) + 1) * 7;
    for (const k of ["clicks", "impressions"] as const) {
      sum[k] += at(date)[k];
      usual[k] += (at(shift(date, -back))[k] + at(shift(date, -back - 7))[k]) / 2;
    }
  }
  const full = n >= x.days;
  if (n < 3 && !late) return { status: "watching", note: `${n} of ${x.days} full days of search numbers so far.` };
  const compared = (["clicks", "impressions"] as const).filter((k) => usual[k] >= ENOUGH[k]);
  const down = compared.filter((k) => sum[k] <= usual[k] * (1 - DROP));
  if (n >= 3 && down.length && !x.keep)
    return { status: "alert", note: `${down.map((k) => `${k === "clicks" ? "Clicks" : "Impressions"} down ${drop(sum[k], usual[k])}% (${sum[k]}, usually ${Math.round(usual[k])})`).join("; ")} over ${n} days.` };
  if (!full && !late) return { status: "watching", note: `${n} of ${x.days} full days: ${compared.length ? "no drop so far" : "too little search traffic to compare so far"}.` };
  if (!compared.length) return { status: "done", note: `Too little search traffic to compare over ${n} days: ${sum.clicks} clicks, ${sum.impressions} impressions.` };
  if (down.length) return { status: "done", note: `Traffic was down over ${n} days; a person chose to keep the change.` };
  return { status: "done", note: `No drop over ${n} days: ${compared.map((k) => `${sum[k]} ${k}, usually ${Math.round(usual[k])}`).join("; ")}.` };
}
