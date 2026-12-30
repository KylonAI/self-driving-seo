/**
 * Which sites a listing move may pitch. A listing goes on a list, a review site, a directory or a
 * forum. Never on a competitor (it sells what you sell) and never on a platform where "getting
 * listed" means something else (a creator video, a social post).
 */

export type Relation = "rival" | "source" | "unknown";

/** Hosts where a person, not a listing, is the way in. They are other moves, never listings. */
export const PLATFORM_HOSTS = [
  "youtube.com", "youtu.be", "tiktok.com", "instagram.com", "facebook.com", "x.com", "twitter.com",
  "linkedin.com", "threads.net", "pinterest.com", "vimeo.com", "spotify.com", "podcasts.apple.com",
];

/**
 * Lists, review sites, directories and forums: answers name them as places to look, not as
 * products, so naming them in answers doesn't make them a competitor.
 */
export const LISTING_HOSTS = [
  "g2.com", "capterra.com", "getapp.com", "softwareadvice.com", "trustradius.com", "trustpilot.com", "gartner.com",
  "producthunt.com", "alternativeto.net", "saasworthy.com", "futurepedia.io", "theresanaiforthat.com", "reddit.com",
  "quora.com", "news.ycombinator.com", "github.com", "wikipedia.org", "medium.com", "substack.com", "forbes.com",
];

/** Listing hosts where every page has its own author, so one contact there says nothing about the next. */
const SHARED_HOSTS = ["reddit.com", "quora.com", "news.ycombinator.com", "github.com", "wikipedia.org", "medium.com", "substack.com", "forbes.com"];

export const cleanDomain = (d: string) =>
  d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");

export const isPlatform = (domain: string) => {
  const d = cleanDomain(domain);
  return PLATFORM_HOSTS.some((h) => d === h || d.endsWith(`.${h}`));
};

export const isSharedHost = (domain: string) => {
  const d = cleanDomain(domain);
  return SHARED_HOSTS.some((h) => d === h || d.endsWith(`.${h}`));
};

export const isListingHost = (domain: string) => {
  const d = cleanDomain(domain);
  return LISTING_HOSTS.some((h) => d === h || d.endsWith(`.${h}`));
};

/** The name part of a domain: "ones" for ones.com, "monday" for monday.com. */
export const domainStem = (domain: string) => {
  const d = cleanDomain(domain);
  return d.split(".").slice(0, -1).join(".") || d;
};

/**
 * A site whose name the answers themselves recommend is a product, so a competitor, not a list.
 * Matches the stem as a whole word in at least two answers, so short stems like "ando" don't
 * match "and" or "random".
 */
export function isRecommendedProduct(domain: string, answerTexts: string[]) {
  const stem = domainStem(domain);
  if (stem.length < 3) return false;
  const word = new RegExp(`(^|[^a-z0-9])${stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`, "i");
  return answerTexts.filter((t) => word.test(t)).length >= 2;
}

const STOP = new Set([
  "a", "an", "and", "the", "for", "of", "to", "in", "on", "with", "your", "you", "our", "we", "is", "are", "by", "at", "from",
  "best", "top", "new", "all", "one", "app", "apps", "tool", "tools", "platform", "software", "online", "free", "home",
]);

/** Words of one trade share a root: dentist, dentistry, dental; roaster, roastery; plumber, plumbing. */
const root = (w: string) => {
  const one = w.replace(/s$/, "");
  const cut = one.replace(/(istry|ist|al|ery|er|ing|ic)$/, "");
  return cut.length >= 4 ? cut : one;
};
const words = (s: string) =>
  new Map(
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/[\s-]+/)
      .map((w) => w.replace(/s$/, ""))
      .filter((w) => w.length > 1 && !STOP.has(w))
      .map((w) => [root(w), w] as const),
  );

/**
 * Whether a site's own homepage title and description say it sells what the brand's category says.
 * Two or more shared meaningful words ("ai", "agent", "team", ...) is enough to treat it as a rival
 * until a person says otherwise. The place in a local category ("in Springfield, IL") doesn't count: every
 * business in town shares it. Returns the shared words so the reason can be shown.
 */
export function looksLikeRival(category: string | null | undefined, homepage: string | null | undefined) {
  if (!category || !homepage) return { rival: false, shared: [] as string[] };
  const cat = words(category.replace(/\s(?:in|near|around|across)\s+[A-Z].*$/, ""));
  const shared = [...words(homepage).keys()].filter((r) => cat.has(r)).map((r) => cat.get(r)!);
  return { rival: shared.length >= 2, shared };
}

/** What a site that covers other businesses calls itself. */
const LISTS = [
  /\b(?:directory|directories|newsletter|magazine|journal|news|roundups?|rankings|listings|marketplace)\b/i,
  /\bguides\b|\bguide (?:to|for)\b/i,
  /\b(?:independent|in-depth|expert|honest|unbiased|product|tool|software) (?:\w+ )?reviews\b/i,
  /\breviews (?:and|&|&amp;) (?:ratings|rankings|comparisons|guides)\b/i,
  /\bcompare (?:\d|(?:the )?(?:best|top)\b)/i,
  /\bfind (?:the best|(?:a |the )?top|trusted)\b(?! (?:information|advice|ways?|fit|plans?|prices?|deals?|options?|solutions?)\b)/i,
];
/** What a business says to its own customers. */
const SELLS = /\b(?:shop|order|book|schedule|call|appointments?|new patients?|free trial|get a quote|free quote|free estimate|we (?:offer|provide|specialize))\b/i;

/**
 * Whether a homepage says the site covers other businesses, so a brand can ask to be listed there.
 * Asks for proof instead of ruling out rivals: a competitor's homepage rarely names the trade in the
 * same words, and suggesting that a brand gets listed on a competitor is worse than suggesting
 * nothing. A homepage that can't be read is no proof.
 */
export function coversOthers(homepage: string | null | undefined) {
  return !!homepage && LISTS.some((r) => r.test(homepage)) && !SELLS.test(homepage);
}

export interface ListingCheck {
  domain: string;
  relation?: Relation | null;
  answerTexts?: string[];
}

/** Why a domain can't be a listing target, or null when it can be pitched. */
export function listingBlocker(c: ListingCheck): string | null {
  const d = cleanDomain(c.domain);
  if (!d) return "A listing move needs the site to get listed on (targetDomain).";
  if (c.relation === "rival") return `${d} is marked as a competitor. Listing moves never pitch a competitor.`;
  if (isPlatform(d)) return `${d} is a platform for people's posts and videos, not a list. Propose it as an other move (a creator video or a post) instead.`;
  if (c.relation !== "source" && !isListingHost(d) && c.answerTexts && isRecommendedProduct(d, c.answerTexts))
    return `The answers recommend ${d} as a product, so it is a competitor. Mark it as a listing source on the Strategy page if that is wrong.`;
  return null;
}

export type Outcome = "no_reply" | "talking" | "declined" | "listed";
export const OUTCOMES: Outcome[] = ["no_reply", "talking", "declined", "listed"];

/** How long each way a contact ended keeps the site from being pitched again. */
const CONTACT: Record<Outcome, { days: number; said: string }> = {
  no_reply: { days: 90, said: "with no reply yet" },
  talking: { days: 90, said: "and the conversation is open" },
  declined: { days: 365, said: "and they declined" },
  listed: { days: Infinity, said: "and the listing is done" },
};

/** Why earlier contact rules a site out as a new listing move, or null. */
export function contactBlocker(domain: string, c: Pick<Contact, "contactedOn" | "outcome">, now = Date.now()): string | null {
  if (!c.contactedOn || !c.outcome || isSharedHost(domain)) return null;
  const { days, said } = CONTACT[c.outcome];
  if (now - Date.parse(`${c.contactedOn}T00:00:00Z`) > days * 86400_000) return null;
  return `${cleanDomain(domain)} was already contacted on ${c.contactedOn}, ${said}. Pick another site; anything more to say goes in that conversation.`;
}

/** The same site, or one a subdomain of the other. On a shared host only the exact address is the same. */
export function sameSite(a: string, b: string) {
  return a === b || (!isSharedHost(a) && !isSharedHost(b) && (a.endsWith(`.${b}`) || b.endsWith(`.${a}`)));
}

export interface Contact {
  contactedOn: string | null;
  outcome: Outcome | null;
  note: string | null;
  /** Dates of contacts that turned out to be about another site. */
  dismissed: string[];
}

/**
 * What is known after one more search. Finding nothing, something older, or a contact already
 * dismissed changes nothing. An unanswered email after a no or a yes doesn't undo that answer, and
 * more talk doesn't undo a listing. wrongMatch replaces what was saved, and remembers its date so
 * the next search doesn't save it again. Sending the same correction twice changes nothing more.
 */
export function mergeContact(old: Contact, found: { contactedOn: string | null; outcome: Outcome | null; note: string | null; wrongMatch?: boolean }): Contact {
  const { contactedOn, outcome, note } = found;
  if (found.wrongMatch) {
    const dismissed = [...new Set([...old.dismissed, ...(old.contactedOn ? [old.contactedOn] : [])])].filter((d) => d !== contactedOn);
    return { contactedOn, outcome, note, dismissed };
  }
  if (!contactedOn || contactedOn < (old.contactedOn ?? "") || old.dismissed.includes(contactedOn)) return old;
  const stands = old.outcome === "listed" ? outcome !== "declined" && outcome !== "listed" : old.outcome === "declined" && outcome === "no_reply";
  if (stands) return { ...old, contactedOn };
  return { contactedOn, outcome, note, dismissed: old.dismissed };
}

/** The title plus the description and og:description, whatever order the attributes come in. */
export function pageSummary(html: string): string | null {
  const parts = [html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? ""];
  for (const tag of html.match(/<meta\s[^>]*>/gi) ?? []) {
    const attr = (name: string) => tag.match(new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i"));
    const key = attr("name") ?? attr("property");
    const k = (key?.[2] ?? key?.[3] ?? "").toLowerCase();
    if (k !== "description" && k !== "og:description") continue;
    const c = attr("content");
    parts.push(c?.[2] ?? c?.[3] ?? "");
  }
  return parts.join(" ").replace(/\s+/g, " ").trim() || null;
}
