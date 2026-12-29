/**
 * The ready-made first fix: which audit item the agent writes up before any setup, and what a
 * text must be before a person is told to paste it. No I/O, so the rules are tested on their own.
 */

/** One item of the audit's action plan. copyPasteFix is the audit's suggestion, never checked on the page. */
export interface AuditFix { owner?: string; title?: string; effort?: number; impact?: number; evidence?: string; copyPasteFix?: string }
export interface AuditFinding { id: string; page: string; detail: string; severity: string }
export interface FirstFix { title: string; evidence: string; suggestion: string | null }

/** Site problems that text on a page can't solve: they need the host, the CDN, the server or a redirect. */
const NOT_A_PASTE = /timeout|slow|blocked|redirect|hsts|not_200|robots/;
/** Plan items a first fix never does: redirects, crawler rules, tracking. */
const OFF_LIMITS = /redirect|robots\.txt|\btracking\b|analytics|tag manager|<IfModule|RewriteRule/i;
const BLANK_WORDS = "x+|your|insert|add|enter|tbd|todo|name|brand|company|business|store|product|service|price|date|number|link|url|city|street|phone|address|email";
const PLACEHOLDER = [
  // [X], [Your brand], [add price]: not arr[name], not a [label](link) or [label][1].
  new RegExp(`(?<!\\w)\\[\\s*(?:${BLANK_WORDS})\\b[^\\]"'\\n]*\\](?![(\\[])`, "i"),
  /\[(?:会社名|店舗名|店名|商品名|サービス名|住所|電話番号|メールアドレス)\]/,
  // {{ page_title }} is a real template tag on Shopify and others; {{YOUR TITLE}} is a blank.
  /\{\{\s*(?:(?:your|insert|add|enter)\b[^}\n]*|[A-Z][A-Z_ ]*)\}\}/,
  /<your\b[^>]*>/i,
  /\b(?:YOUR|INSERT|REPLACE)_[A-Z_]+/,
  /\byour-?(?:domain|site|website|company|brand|business|store)\.[a-z]{2,}/i,
  /\bX{3,}\b/,
  /\b(?:lorem ipsum|relevant-replacement-page)\b/i,
  /\bTODO\s*(?:[:(\]<]|$)/,
];
/** Anything that runs on, or loads into, the page. Structured data scripts are checked on their own. */
const ACTIVE = /<(?:iframe|object|embed)\b|<[a-z][^>]*\son[a-z]+\s*=|javascript:/i;

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const NO_CODE = "A paste-ready text can't add running code to the site. Only structured data (application/ld+json) may be a script.";

/** Why this text isn't ready to paste, in words for the agent; null when it is. */
export function pasteProblem(text: string, siteDomain = ""): string | null {
  if (PLACEHOLDER.some((p) => p.test(text))) return "The text still has a blank to fill in. Write the real value, or pick another fix.";
  if (/(?<![\w-])example\.(?:com|org|net)\b/i.test(text) && !/(^|\.)example\.(?:com|org|net)$/i.test(siteDomain)) return "The text still has an example.com address. Use the site's own.";
  if (/^\s*[{[]\s*["{]/.test(text) && /"@(?:type|context|graph)"/.test(text)) return "Structured data needs its <script type=\"application/ld+json\"> tag, or it shows as text on the page.";
  if (ACTIVE.test(text)) return NO_CODE;
  for (const [, attrs, code] of text.matchAll(/<script\b([^>]*)>([\s\S]*?)(?:<\/script\s*>|$)/gi)) {
    if (!/type\s*=\s*["']?application\/ld\+json/i.test(attrs) || /\bsrc\s*=/i.test(attrs)) return NO_CODE;
    if (parsed(code) === undefined) return "The structured data isn't valid JSON.";
  }
  return null;
}

/** The audit's suggestion when it is markup: HTML as it is, bare structured data in its script tag. Else null. */
function markup(fix: string, siteDomain: string): string | null {
  const raw = fix.trim();
  if (raw.length > 8000) return null;
  const data = raw.startsWith("{") ? parsed(raw) : undefined;
  const text = data && typeof data === "object" && "@type" in data ? `<script type="application/ld+json">\n${JSON.stringify(data, null, 2).replace(/</g, "\\u003c")}\n</script>` : raw;
  return text.startsWith("<") && !OFF_LIMITS.test(text) && !pasteProblem(text, siteDomain) ? text : null;
}

/**
 * The first fix from an audit: an action plan item that is already markup, the smallest and most
 * useful first; else the worst site problem that text on a page can solve; else none.
 */
export function pickFirstFix(plan: AuditFix[], findings: AuditFinding[], siteDomain: string): FirstFix | null {
  const [item] = plan
    .filter((p) => p && typeof p.title === "string" && p.title.trim() && typeof p.copyPasteFix === "string" && p.owner !== "Marketing" && !OFF_LIMITS.test(p.title))
    .map((p) => ({ ...p, text: markup(p.copyPasteFix!, siteDomain) }))
    .filter((p) => p.text)
    .sort((a, b) => (Number(a.effort) || 9) - (Number(b.effort) || 9) || (Number(b.impact) || 0) - (Number(a.impact) || 0));
  if (item) return { title: item.title!.trim(), evidence: `Found by your audit. ${typeof item.evidence === "string" ? item.evidence : ""}`.trim().slice(0, 600), suggestion: item.text };
  const [f] = findings.filter((x) => !NOT_A_PASTE.test(x.id)).sort((a, b) => a.severity.localeCompare(b.severity));
  return f ? { title: `Fix ${f.page}: ${f.detail}`, evidence: `Found by your audit (${f.severity}).`, suggestion: null } : null;
}
