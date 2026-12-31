/**
 * What the agent may publish without asking, when a person has turned that on: link addresses,
 * and nothing else. Everything here fails toward asking a person.
 */

export interface LinkChange { page: string; before: string; after: string }
export interface LinkSwap { from: string; to: string }
type Differ = { ok: true; swaps: LinkSwap[] } | { ok: false; reason: string };

const ASK = "Ask a person to publish it.";
const HREF = /(?<![\w:-])(href["']?\s*[=:]\s*\{?\s*)(["'])([^"']*)\2/gi;
const MD_LINK = /\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)/g;
const MD_REF = /^( {0,3}\[(?!\^)[^\]\n]+\]:[ \t]*)(\S+)/gm;
/**
 * What search engines read as data, and code samples, where an address is the visible text. A
 * backtick is one too: it opens a code sample in Markdown and a computed value in code.
 */
const NOT_A_PLAIN_LINK = [
  /`|~~~|<!--/,
  /<link[\s>]|<LINK[\s>]/, // <Link> is an ordinary link in React
  /<\/?(base|meta|script|style|pre|samp|kbd|textarea|template|xmp|iframe|object|embed|head|snippet|terminal|syntaxhighlighter|[\w.]*code[\w.]*)\b/i,
  /canonical|hreflang|http-equiv|ld\+json|["']@(context|type|id|graph)["']/i,
  /\b(itemprop|itemscope|itemtype|itemid|property|typeof|vocab|resource|about)\s*=/i,
];
const REL = /\brel["']?\s*[=:]\s*\{?\s*(?:["']([^"']*)["'])?/gi;
const PLAIN_REL = /^(noopener|noreferrer|nofollow|ugc|sponsored|external)$/i;
const A_FILE = /\.(png|jpe?g|gif|webp|avif|svg|ico|mp4|webm|mov|mp3|css|m?js)$/i;

const isPlain = (text: string) => !NOT_A_PLAIN_LINK.some((r) => r.test(text)) && [...text.matchAll(REL)].every((m) => m[1] !== undefined && m[1].split(/\s+/).filter(Boolean).every((v) => PLAIN_REL.test(v)));

interface Target { start: number; end: number; value: string }

/** Where the link addresses are. An href whose tag isn't in the snippet is left out, so changing it is refused. */
function targets(text: string): Target[] {
  const found: Target[] = [];
  for (const m of text.matchAll(HREF)) {
    // In JSON the name is quoted too, "href": "…": look from before its own quote.
    const name = /["']/.test(m[1][4]) && text[m.index - 1] === m[1][4] ? m.index - 1 : m.index;
    if (inString(text.slice(0, name), text.slice(m.index + m[0].length))) continue;
    if (/=\s*\{?\s*$/.test(m[1])) {
      const tag = [...text.slice(0, m.index).matchAll(/<([A-Za-z][\w.]*)/g)].at(-1);
      if (!tag || !/^(a|A|[A-Z][a-z][\w.]*)$/.test(tag[1]) || /image|head|script|meta|seo/i.test(tag[1])) continue;
      // Past the end of that tag, href="…" is text people read.
      if (/>/.test(text.slice(tag.index, m.index).replace(/=>|"[^"]*"|'[^']*'/g, ""))) continue;
    } else if (!isProperty(text.slice(0, m.index), text.slice(m.index + m[0].length))) continue;
    const start = m.index + m[1].length + 1;
    found.push({ start, end: start + m[3].length, value: m[3] });
  }
  for (const m of text.matchAll(MD_LINK)) {
    if (!/[\s)]/.test(text[m.index + m[0].length] ?? "") || isImage(text, m.index) || indented(text, m.index) || inString(text.slice(0, m.index), text.slice(m.index + m[0].length))) continue;
    found.push({ start: m.index + 2, end: m.index + 2 + m[1].length, value: m[1] });
  }
  for (const m of text.matchAll(MD_REF)) {
    const start = m.index + m[1].length;
    found.push({ start, end: start + m[2].length, value: m[2] });
  }
  return found.sort((a, b) => a.start - b.start);
}

/** Walks past quoted strings. An apostrophe in a word opens nothing. */
function quoteLeftOpen(text: string, onClose?: (rest: string) => boolean): boolean {
  let open = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (open && c === "\\") i++;
    else if (c === open) open = "";
    else if (!open && (c === '"' || c === "'")) {
      if (i === 0 || /[\s=(:,[{>+?&|!;]$|\b[bfru]{1,2}$/i.test(text.slice(Math.max(0, i - 4), i))) open = c;
      else if (onClose?.(text.slice(i + 1))) return true;
    }
  }
  return onClose ? false : open !== "";
}

/** Whether a link sits inside a quoted string, title='href="…"' or "See <a href='…'>", so its address may be text or data. */
const inString = (before: string, after: string) => quoteLeftOpen(before) || quoteLeftOpen(after, (rest) => /^\s*([,;)\]}]|\/?>|$)/.test(rest));

/** Four spaces in, a line of Markdown is a code sample. */
const indented = (text: string, at: number) => /^( {4}| *\t)/.test(text.slice(text.lastIndexOf("\n", at) + 1));

/** Whether href: "…" sits among the properties of an object, { label: "Guide", href: "…" }, and not in text. */
function isProperty(before: string, after: string) {
  const bare = before.replace(/"[^"\n]*"|'[^'\n]*'/g, '""');
  const open = bare.lastIndexOf("{");
  return open >= 0
    && /(^|[[(,=:]|=>|\breturn)\s*$/.test(bare.slice(0, open))
    && /^\s*(["\w$-]+\s*:\s*[^:{}<>]*,\s*)*["']?$/.test(bare.slice(open + 1))
    && /^\s*[,}]/.test(after);
}

/** Whether the "]" at this place closes a Markdown image or an escaped \[, whose address is what people see. */
function isImage(text: string, close: number) {
  let depth = 0;
  for (let i = close; i >= 0; i--) {
    if (text[i] === "]") depth++;
    else if (text[i] === "[" && --depth === 0) return text[i - 1] === "!" || text[i - 1] === "\\";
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

const decoded = (v: string) => v.replace(/&(amp|#38|#x26);/gi, "&");
const isAddress = (v: string) => /^https?:\/\/[^\s{}$<>"'`\\]+$/i.test(v) || /^\/(?![/\\])[^\s{}$<>"'`\\]*$/.test(v);

/** The link addresses that change between two snippets, or why this isn't only a link change. */
export function onlyLinksDiffer(before: string, after: string): Differ {
  if (!before.trim() || !after.trim()) return { ok: false, reason: "Send the text before and after the change." };
  if (before.includes("\u0000") || after.includes("\u0000")) return { ok: false, reason: "Send plain text." };
  if (before === after) return { ok: false, reason: "Nothing changes here." };
  if (!isPlain(before) || !isPlain(after))
    return { ok: false, reason: `This touches a tag search engines read or a code sample, not a plain link. ${ASK}` };
  const a = targets(before);
  const b = targets(after);
  if (a.length !== b.length || skeleton(before, a) !== skeleton(after, b))
    return { ok: false, reason: `More than a link address changes. ${ASK}` };
  const swaps: LinkSwap[] = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i].value === b[i].value) continue;
    if (!isAddress(a[i].value) || !isAddress(b[i].value)) return { ok: false, reason: `Only full web addresses and paths like /pricing can change without asking. ${ASK}` };
    const [from, to] = [decoded(a[i].value), decoded(b[i].value)];
    if ([from, to].some((v) => A_FILE.test(v.replace(/[?#].*$/, "")))) return { ok: false, reason: `This is the address of an image or another file, not of a page. ${ASK}` };
    if (!swaps.some((s) => s.from === from && s.to === to)) swaps.push({ from, to });
  }
  return swaps.length ? { ok: true, swaps } : { ok: false, reason: "Nothing changes here." };
}

/** The addresses a page's HTML links to, resolved against the page, and how many times each. */
export function linksOn(html: string, page: string): Map<string, number> {
  const out = new Map<string, number>();
  const shown = html.replace(/<!--[\s\S]*?-->|<(script|style|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, "");
  for (const m of shown.matchAll(/<a\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
    try {
      const url = new URL(decoded(m[1] ?? m[2] ?? m[3]).trim(), page).toString();
      out.set(url, (out.get(url) ?? 0) + 1);
    } catch {
      /* not an address */
    }
  }
  return out;
}

const bare = (host: string) => host.toLowerCase().replace(/^www\./, "");

/** Whether an address is on this domain itself, with or without www. A subdomain is another site. */
export const onSite = (u: URL, domain: string) => /^https?:$/.test(u.protocol) && bare(u.hostname) === bare(domain);

/** One name per page, however it was written: full address or path, with or without a trailing slash. */
export function pagePath(page: string, domain: string): string | null {
  try {
    const p = page.trim();
    // example.com/a without https:// is that page, not a folder called example.com.
    const u = new URL(p.startsWith("/") || /^https?:/i.test(p) ? p : `https://${p}`, `https://${domain}/`);
    if (!onSite(u, domain)) return null;
    return u.pathname.replace(/\/+$/, "") || "/";
  } catch {
    return null;
  }
}

export interface Hop { url: string; status: number; location: string | null }

const HOME = /^\/([a-z]{2}(-[a-z]{2,4}){0,2}\/?)?((index|home|default)(\.\w+)?\/?)?$/i;
/** The homepage itself. A two-letter path may be a language or a page, /ai or /hr, so it isn't enough. */
const THE_HOME = /^\/((index|home|default)(\.\w+)?\/?)?$/i;
const flat = (p: string) => p.replace(/\/+$/, "").toLowerCase();

/**
 * Whether the old address says, by a permanent redirect, that the new one replaces it. trail is
 * every answer from the old address on. Every step has to stay on the site's own domain. Null when
 * it does; otherwise why a person has to decide.
 */
export function redirectBlocker(from: string, to: string, trail: Hop[], domain: string): string | null {
  const [a, b] = [new URL(from), new URL(to)];
  const last = trail.at(-1);
  if (!onSite(a, domain) || !onSite(b, domain)) return `Only links between pages of ${domain} change without asking. ${ASK}`;
  if (trail.some((h) => !onSite(new URL(h.url), domain) || (h.location && !onSite(new URL(h.location, h.url), domain)))) return `${from} now leads to another site. ${ASK}`;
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
  if (HOME.test(b.pathname) && !THE_HOME.test(a.pathname) && flat(a.pathname) !== flat(b.pathname)) return `${from} now leads to a homepage, so the page it was is probably gone. ${ASK}`;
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
/** How much a page's numbers swing by themselves, against pure chance: impressions far more than clicks. */
const SWING = { clicks: 1.5, impressions: 6 };

/** Whether a fall is more than the usual ups and downs of numbers this small. was is a two-week average. Nothing at all is never usual. */
const isReal = (now: number, was: number, swing: number) => now === 0 || was - now >= 3 * Math.sqrt(1.5 * was * swing);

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
  const lower = compared.filter((k) => sum[k] <= usual[k] * (1 - DROP));
  const down = lower.filter((k) => isReal(sum[k], usual[k], SWING[k]));
  if (n < 3) return { status: "done", note: `Search Console had only ${n} full days after publishing, too few to compare.` };
  if (down.length && !x.keep)
    return { status: "alert", note: `${down.map((k) => `${k === "clicks" ? "Clicks" : "Impressions"} down ${drop(sum[k], usual[k])}% (${sum[k]}, usually ${Math.round(usual[k])})`).join("; ")} over ${n} days.` };
  if (!full && !late) return { status: "watching", note: `${n} of ${x.days} full days: ${lower.length ? "a little lower, within the usual ups and downs" : compared.length ? "no drop so far" : "too little search traffic to compare so far"}.` };
  if (!compared.length) return { status: "done", note: `Too little search traffic to compare over ${n} days: ${sum.clicks} clicks, ${sum.impressions} impressions.` };
  if (down.length) return { status: "done", note: `Traffic was down over ${n} days; a person chose to keep the change.` };
  if (lower.length) return { status: "done", note: `${lower.map((k) => `${sum[k]} ${k}, usually ${Math.round(usual[k])}`).join("; ")} over ${n} days: lower, but within the usual ups and downs of a page this small.` };
  return { status: "done", note: `No drop over ${n} days: ${compared.map((k) => `${sum[k]} ${k}, usually ${Math.round(usual[k])}`).join("; ")}.` };
}

/** How far back the site's own change history has to be read before a fix goes out without asking. */
const HISTORY_DAYS = 14;
const HISTORY_NAMES: Record<string, string> = { github: "GitHub repository", cms: "CMS", kylon_app: "Kylon App" };

export interface SiteHistory { readFrom?: unknown; since?: unknown }

/**
 * Why the check can't vouch for every recent change, or null. A sitemap can carry an old date for a
 * page that changed yesterday, so only the history of the place the site is published from counts.
 */
export function historyGap(history: SiteHistory | null | undefined, publishVia: string | null, now: number): string | null {
  const place = HISTORY_NAMES[publishVia ?? ""];
  if (!place) return "The site is published by hand, so there is no change history to read.";
  if (!history) return `The sitemap's dates can be out of date, and the change history of the site's ${place} wasn't read back ${HISTORY_DAYS} days.`;
  if (history.readFrom !== publishVia) return `The change history that was read isn't from the site's ${place}, where it is published.`;
  const since = typeof history.since === "string" ? Date.parse(history.since) : NaN;
  // A day of slack: "14 days ago" as a date reads differently in each time zone.
  if (Number.isNaN(since) || now - since < (HISTORY_DAYS - 1) * 86_400_000) return `The site's change history has to be read back ${HISTORY_DAYS} days.`;
  return null;
}
