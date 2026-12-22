import type { AnswerSource, AnswerStatus } from "./types";
import { hostOf } from "./citations";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Whether an answer cites the site (a source or an inline link to it), only names the brand,
 * or leaves it out. Worked out here so every week is judged by the same rule.
 */
export function standingOf(answer: { markdown?: string | null; sources?: Pick<AnswerSource, "url" | "domain">[] }, domain: string, brandNames: string[]): AnswerStatus {
  const own = hostOf(domain);
  const isOwn = (link: string) => {
    const host = hostOf(link);
    return host === own || host.endsWith(`.${own}`);
  };
  const text = answer.markdown ?? "";
  if (!text.trim()) return "error";
  if ((answer.sources ?? []).some((s) => isOwn(s.domain || s.url)) || (text.match(/https?:\/\/[^\s)\]>"']+/g) ?? []).some(isOwn)) return "cited";
  const words = text.replace(/https?:\/\/\S+/g, " ");
  return [...brandNames, own].some((b) => b.trim() && new RegExp(`(?<![\\p{L}\\p{N}])${escape(b.trim())}(?![\\p{L}\\p{N}])`, "iu").test(words)) ? "mentioned" : "absent";
}
