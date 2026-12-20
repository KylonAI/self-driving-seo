"use client";

// One captured AI answer, drawn as the screen it came from: chatgpt.com,
// gemini.google.com, Google AI Mode and a claude.ai chat. Layouts, colours and
// type follow the real pages as measured on Dec 19, 2026 (logged out; Claude from
// a public shared chat). The text and sources are exactly what was captured; the
// line under each screen says where and when.

import { useMemo, useState, type ReactElement, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import styles from "./ai-answer-screen.module.css";

export type AnswerEngine = "chatgpt" | "gemini" | "google_ai_mode" | "claude";

export interface AnswerSource {
  position?: number;
  title: string;
  url: string;
  domain: string;
}

export interface CapturedAnswer {
  question: string;
  engine: AnswerEngine | string;
  status?: string;
  markdown?: string;
  sources?: AnswerSource[];
  captureMethod?: "consumer_page" | "api_web_search" | string;
  capturedFrom?: string;
  capturedAt?: string;
  country?: string;
  /** Claude only: the web search it ran before answering. */
  searchedFor?: string;
}

const ENGINE_ORDER: AnswerEngine[] = ["chatgpt", "gemini", "google_ai_mode", "claude"];
const ENGINE_TAB: Record<AnswerEngine, string> = {
  chatgpt: "ChatGPT",
  gemini: "Gemini",
  google_ai_mode: "Google AI Mode",
  claude: "Claude",
};

function favicon(domain: string, size = 32) {
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=${size}`;
}

function hostOf(url?: string) {
  try {
    return new URL(url ?? "").hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** "milan-novotny.com" -> "milan-novotny": how the apps label a source pill. */
function siteName(url?: string) {
  const parts = hostOf(url).split(".");
  return parts.length > 1 ? parts.slice(0, -1).join(".") : parts[0];
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

type HNode = { type: string; value?: string; tagName?: string; children?: HNode[]; properties?: Record<string, unknown> };

/** rehype plugin: wraps brand and competitor names in <mark>. */
function highlightNames(brand: string[], rivals: string[]) {
  const all = [...brand, ...rivals].map((n) => n.trim()).filter((n) => n.length >= 2);
  if (!all.length) return () => () => {};
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])(${all.map(escapeRe).join("|")})(?![\\p{L}\\p{N}_])`, "giu");
  const isBrand = (m: string) => brand.some((b) => b.toLowerCase() === m.toLowerCase());
  const walk = (node: HNode) => {
    if (!node.children || node.tagName === "a" || node.tagName === "code" || node.tagName === "pre") return;
    const next: HNode[] = [];
    for (const child of node.children) {
      if (child.type !== "text" || !child.value) {
        walk(child);
        next.push(child);
        continue;
      }
      let last = 0;
      const v = child.value;
      for (const m of v.matchAll(re)) {
        const i = m.index ?? 0;
        if (i > last) next.push({ type: "text", value: v.slice(last, i) });
        next.push({
          type: "element",
          tagName: "mark",
          properties: { className: [isBrand(m[0]) ? styles.markBrand : styles.markRival] },
          children: [{ type: "text", value: m[0] }],
        });
        last = i + m[0].length;
      }
      if (last < v.length) next.push({ type: "text", value: v.slice(last) });
    }
    node.children = next;
  };
  return () => (tree: HNode) => walk(tree);
}

const MD_LINK = String.raw`\[[^\]\n]+\]\((https?:[^)\s]+)(?:\s+"[^"]*")?\)`;

/**
 * ChatGPT prints its citations as source chips. The captured markdown has them as
 * links right after a sentence, often several back to back: turn each run into one
 * chip ("site +2"), as chatgpt.com shows it. Links inside a sentence stay links.
 */
export function chatgptCitations(md: string): string {
  const run = new RegExp(`(^|[.!?:;)\\]]\\s*|\\n)((?:${MD_LINK}\\s*){1,})`, "g");
  return md.replace(run, (whole, lead: string, links: string) => {
    const urls = [...links.matchAll(new RegExp(MD_LINK, "g"))].map((m) => m[1]);
    if (!urls.length) return whole;
    const tail = links.match(/\s*$/)?.[0] ?? "";
    const more = urls.length > 1 ? `+${urls.length - 1}` : "";
    return `${lead}[${siteName(urls[0])}](${urls[0]} "cite${more}")${tail}`;
  });
}

/** "underline": inline links stay text (ChatGPT, AI Mode). "pill": links become source pills (Gemini). Claude's "cite" links are always pills. */
type LinkStyle = "underline" | "pill";

function Markdown({ text, brand, rivals, links }: { text: string; brand: string[]; rivals: string[]; links: LinkStyle }) {
  const plugin = useMemo(() => highlightNames(brand, rivals), [brand, rivals]);
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[plugin]}
      components={{
        a: ({ href, title, children }) =>
          title?.startsWith("cite") || links === "pill" ? (
            <a className={styles.pill} href={href} target="_blank" rel="noopener noreferrer nofollow">
              {siteName(href) || (children as ReactNode)}
              {title?.startsWith("cite+") ? <span className={styles.pillMore}> +{title.slice(5)}</span> : null}
            </a>
          ) : (
            <a className={styles.dotted} href={href} target="_blank" rel="noopener noreferrer nofollow">
              {children as ReactNode}
            </a>
          ),
      }}
    >
      {text}
    </ReactMarkdown>
  );
}

function isOwn(s: AnswerSource, ownDomain: string) {
  const own = ownDomain.replace(/^www\./, "").toLowerCase();
  return s.domain === own || s.domain.endsWith(`.${own}`);
}

function captureLine(a: CapturedAnswer) {
  const when = a.capturedAt
    ? new Date(a.capturedAt).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })
    : "";
  if (a.captureMethod === "api_web_search")
    return `Answer from the Claude API with web search${when ? `, ${when}` : ""}. claude.ai can answer differently.`;
  return `Captured from ${a.capturedFrom ?? ""}${a.country ? `, ${a.country}` : ""}${when ? `, ${when}` : ""}. Answers vary between runs.`;
}

interface ScreenProps {
  a: CapturedAnswer;
  brand: string[];
  rivals: string[];
  ownDomain: string;
}

const Icon = {
  plus: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>,
  mic: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>,
  up: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 19V5M6 11l6-6 6 6" /></svg>,
  pen: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M4 20h4L19 9l-4-4L4 16v4z" /></svg>,
  dot: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="12" cy="12" r="8" /></svg>,
  copy: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></svg>,
  thumb: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M7 10v10H4V10h3zm0 0 4-7a2 2 0 0 1 2 2v4h5a2 2 0 0 1 2 2l-1.5 7a2 2 0 0 1-2 2H7" /></svg>,
  share: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M12 3v12M7 8l5-5 5 5M5 14v5h14v-5" /></svg>,
  more: <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>,
  redo: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M20 12a8 8 0 1 1-3-6.2M20 4v5h-5" /></svg>,
  chev: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m6 9 6 6 6-6" /></svg>,
  side: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M9 4v16" /></svg>,
};

const GeminiMark = (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
    <defs>
      <linearGradient id="gemmark" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#1a73e8" />
        <stop offset="0.45" stopColor="#8e5cd9" />
        <stop offset="0.75" stopColor="#e8453c" />
        <stop offset="1" stopColor="#f9ab00" />
      </linearGradient>
    </defs>
    <path fill="url(#gemmark)" d="M12 2c.4 5.3 4.7 9.6 10 10-5.3.4-9.6 4.7-10 10-.4-5.3-4.7-9.6-10-10 5.3-.4 9.6-4.7 10-10z" />
  </svg>
);

const ClaudeMark = (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
    {Array.from({ length: 12 }, (_, i) => (
      <rect key={i} x="11.2" y="2" width="1.6" height="9" rx="0.8" fill="#d97757" transform={`rotate(${i * 30} 12 12)`} />
    ))}
  </svg>
);

function ChatGptScreen({ a, brand, rivals }: ScreenProps) {
  return (
    <div className={`${styles.app} ${styles.gpt}`}>
      <aside className={styles.side}>
        <div className={styles.gptBrand}>ChatGPT <span className={styles.ico}>{Icon.side}</span></div>
        {["New chat", "Images", "Shopping", "Plugins", "Deep research", "Settings"].map((n) => (
          <div key={n} className={styles.gptNav}><span className={styles.ico}>{n === "New chat" ? Icon.pen : Icon.dot}</span>{n}</div>
        ))}
      </aside>
      <div className={styles.main}>
        <div className={styles.topRight}><span className={styles.gptLogin}>Log in</span><span className={styles.gptSignup}>Sign up for free</span></div>
        <div className={styles.gptThread}>
          <div className={styles.gptUser}>{a.question}</div>
          <div className={styles.gptAnswer}>
            <Markdown text={chatgptCitations(a.markdown ?? "")} brand={brand} rivals={rivals} links="underline" />
          </div>
          <div className={styles.actions}>{Icon.copy}{Icon.thumb}<span className={styles.flip}>{Icon.thumb}</span>{Icon.share}{Icon.more}</div>
        </div>
        <div className={styles.composerWrap}>
          <div className={styles.gptComposer}>
            <span className={styles.ico}>{Icon.plus}</span>
            <span className={styles.placeholder}>Ask ChatGPT</span>
            <span className={styles.ico}>{Icon.mic}</span>
            <span className={styles.gptSend}>{Icon.up}</span>
          </div>
          <div className={styles.foot}>ChatGPT is AI and can make mistakes.</div>
        </div>
      </div>
    </div>
  );
}

function GeminiScreen({ a, brand, rivals }: ScreenProps) {
  return (
    <div className={`${styles.app} ${styles.gem}`}>
      <aside className={styles.side}>
        <div className={styles.gemBrand}>{GeminiMark}<span>Gemini</span></div>
        {["New chat", "Agent", "Scheduled", "Videos", "Images"].map((n, i) => (
          <div key={n} className={`${styles.gemNav} ${i === 0 ? styles.gemNavOn : ""}`}><span className={styles.ico}>{i === 0 ? Icon.pen : Icon.dot}</span>{n}</div>
        ))}
      </aside>
      <div className={styles.main}>
        <div className={styles.topRight}><span className={styles.gemSignin}>Sign in</span></div>
        <div className={styles.gemThread}>
          <div className={styles.gemUser}>{a.question}</div>
          <div className={styles.gemAnswer}>
            <Markdown text={a.markdown ?? ""} brand={brand} rivals={rivals} links="pill" />
          </div>
          <div className={styles.actions}>{Icon.redo}{Icon.copy}{Icon.more}</div>
        </div>
        <div className={styles.composerWrap}>
          <div className={styles.gemComposer}>
            <span className={styles.ico}>{Icon.plus}</span>
            <span className={styles.placeholder}>Ask Gemini</span>
            <span className={styles.gemModel}>Auto {Icon.chev}</span>
            <span className={styles.ico}>{Icon.mic}</span>
          </div>
          <div className={styles.foot}>Gemini is AI and can make mistakes.</div>
        </div>
      </div>
    </div>
  );
}

function AiModeScreen({ a, brand, rivals, ownDomain }: ScreenProps) {
  const sources = a.sources ?? [];
  const logo = "Google".split("").map((ch, i) => (
    <span key={i} style={{ color: ["#4285f4", "#ea4335", "#fbbc05", "#4285f4", "#34a853", "#ea4335"][i] }}>{ch}</span>
  ));
  return (
    <div className={`${styles.app} ${styles.aim}`}>
      <div className={styles.main}>
        <div className={styles.aimTop}>
          <span className={styles.aimLogo}>{logo}</span>
          <span className={styles.aimSearch}>{a.question}</span>
        </div>
        <div className={styles.aimTabs}>
          <span className={styles.aimTabOn}>AI Mode</span><span>All</span><span>Images</span><span>Videos</span><span>Shopping</span><span>News</span>
        </div>
        <div className={styles.aimBody}>
          <div className={styles.aimAnswer}>
            <div className={styles.aimQ}>{a.question}</div>
            <Markdown text={a.markdown ?? ""} brand={brand} rivals={rivals} links="underline" />
          </div>
          {sources.length > 0 && (
            <aside className={styles.aimSources}>
              <div className={styles.aimSourcesHead}>{sources.length} sites</div>
              {sources.slice(0, 6).map((s) => (
                <a key={s.url} className={styles.aimCard} href={s.url} target="_blank" rel="noopener noreferrer nofollow">
                  <span className={styles.aimCardTitle}>{s.title}</span>
                  <span className={styles.aimCardDomain}>
                    <img src={favicon(s.domain)} alt="" width={16} height={16} />
                    {s.domain}
                    {isOwn(s, ownDomain) && <span className={styles.ownTag}>Your site</span>}
                  </span>
                </a>
              ))}
            </aside>
          )}
        </div>
        <div className={styles.composerWrap}><div className={styles.aimComposer}><span className={styles.placeholder}>Ask anything</span><span className={styles.ico}>{Icon.mic}</span></div></div>
      </div>
    </div>
  );
}

function ClaudeScreen({ a, brand, rivals }: ScreenProps) {
  return (
    <div className={`${styles.app} ${styles.cla}`}>
      <div className={styles.main}>
        <div className={styles.claBrand}>{ClaudeMark}<span>Claude</span></div>
        <div className={styles.claThread}>
          <div className={styles.claUser}>{a.question}</div>
          {a.searchedFor && (
            <div className={styles.claSearched}>Searched the web <span>{a.searchedFor}</span> ›</div>
          )}
          <div className={styles.claAnswer}>
            <Markdown text={a.markdown ?? ""} brand={brand} rivals={rivals} links="underline" />
          </div>
        </div>
        <div className={styles.composerWrap}>
          <div className={styles.claComposer}>
            <span className={styles.placeholder}>Reply to Claude...</span>
            <span className={styles.claBar}>
              <span className={styles.ico}>{Icon.plus}</span>
              <span className={styles.claModel}>Sonnet 5.5 {Icon.chev}</span>
              <span className={styles.claSend}>{Icon.up}</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

const SCREENS: Record<AnswerEngine, (p: ScreenProps) => ReactElement> = {
  chatgpt: ChatGptScreen,
  gemini: GeminiScreen,
  google_ai_mode: AiModeScreen,
  claude: ClaudeScreen,
};

export function hasRenderableAnswers(rows: CapturedAnswer[]): boolean {
  return rows.some((r) => typeof r.markdown === "string" && r.markdown.trim().length > 0);
}

/** Engine tabs for one question; each tab shows that engine's screen. */
export default function AiAnswerScreens({
  answers,
  brandNames,
  ownDomain,
  rivalNames = [],
  standingOf,
}: {
  answers: CapturedAnswer[];
  brandNames: string[];
  ownDomain: string;
  rivalNames?: string[];
  standingOf?: (a: CapturedAnswer) => { label: string; tone: "good" | "mid" | "bad" | "neutral" };
}) {
  const ordered = ENGINE_ORDER.map((e) => answers.find((a) => a.engine === e)).filter((a): a is CapturedAnswer => !!a);
  const [active, setActive] = useState(0);
  if (!ordered.length) return null;
  const a = ordered[Math.min(active, ordered.length - 1)];
  const Screen = SCREENS[a.engine as AnswerEngine];
  return (
    <div className={styles.wrap}>
      <div className={styles.tabs} role="tablist">
        {ordered.map((x, i) => {
          const st = standingOf?.(x);
          return (
            <button
              key={x.engine}
              role="tab"
              aria-selected={i === active}
              className={`${styles.tab} ${i === active ? styles.tabOn : ""}`}
              onClick={() => setActive(i)}
              type="button"
            >
              {ENGINE_TAB[x.engine as AnswerEngine] ?? x.engine}
              {st && <span className={`${styles.dot} ${styles[`dot_${st.tone}`]}`} title={st.label} />}
            </button>
          );
        })}
      </div>
      {a.markdown ? (
        <>
          <div className={styles.frame}>
            {Screen && <Screen a={a} brand={brandNames} rivals={rivalNames} ownDomain={ownDomain} />}
          </div>
          <p className={styles.capture} suppressHydrationWarning>{captureLine(a)}</p>
        </>
      ) : (
        <div className={styles.failed}>
          We couldn&apos;t capture {ENGINE_TAB[a.engine as AnswerEngine] ?? a.engine}&apos;s answer this time, so it is left out of the counts.
        </div>
      )}
    </div>
  );
}
