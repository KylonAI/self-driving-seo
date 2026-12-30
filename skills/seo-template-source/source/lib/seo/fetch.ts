import { onSite, type Hop } from "./safe";

const PRIVATE_TLD = /\.(internal|local|localdomain|localhost|lan|home|corp|intranet|test|invalid|example|arpa)$/;
export const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;
const AGENT = "Mozilla/5.0 (compatible; SelfDrivingSEO/1.3)";

/** Only public web addresses: no ports, no sign-in details, no bare IPs or private names. */
export function isPublicUrl(u: URL, secureOnly = true) {
  return (u.protocol === "https:" || (!secureOnly && u.protocol === "http:")) && !u.port && !u.username && !u.password && HOST.test(u.hostname) && !PRIVATE_TLD.test(u.hostname);
}

/**
 * Every answer from this address on, following up to five redirects by hand, and never leaving the
 * domain: a redirect to anywhere else ends the trail unread. Empty when any step can't be read.
 */
export async function trailOf(url: string, domain: string, get: typeof fetch = fetch): Promise<Hop[]> {
  const trail: Hop[] = [];
  let next = url;
  try {
    for (let i = 0; i < 6; i++) {
      const u = new URL(next);
      // A link may start at http; what it ends at has to be https (redirectBlocker).
      if (!onSite(u, domain)) return trail;
      if (!isPublicUrl(u, false)) return [];
      u.hash = "";
      const res = await get(u, { redirect: "manual", signal: AbortSignal.timeout(8000), headers: { "user-agent": AGENT } });
      await res.body?.cancel().catch(() => undefined);
      const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      trail.push({ url: u.toString(), status: res.status, location });
      if (!location) return trail;
      next = new URL(location, u).toString();
    }
  } catch {
    return [];
  }
  return [];
}

/** A public page's HTML, up to a size, or null when it can't be read. With a domain, it never leaves it. */
export async function readPage(url: string, max = 200_000, domain?: string): Promise<string | null> {
  try {
    for (let hop = 0; hop < 4; hop++) {
      const u = new URL(url);
      if (!isPublicUrl(u) || (domain && !onSite(u, domain))) return null;
      const res = await fetch(u, { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(8000), headers: { "user-agent": AGENT } });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        url = new URL(res.headers.get("location")!, u).toString();
        continue;
      }
      if (!res.ok || !res.body) return null;
      const reader = res.body.getReader();
      let html = "";
      const dec = new TextDecoder();
      while (html.length < max) {
        const { done, value } = await reader.read();
        if (done) break;
        html += dec.decode(value, { stream: true });
      }
      await reader.cancel().catch(() => undefined);
      return html;
    }
  } catch {
    return null;
  }
  return null;
}
