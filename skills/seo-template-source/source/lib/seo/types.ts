import type { AioGroup } from "./citations";
import type { Relation } from "./screen";

export type Who = "you" | "agent" | "audit";
export type AnswerStatus = "cited" | "mentioned" | "absent" | "error";

export interface AnswerSource {
  position?: number;
  title: string;
  url: string;
  domain: string;
}

export interface SeoAnswer {
  id: string;
  runId: string;
  question: string;
  engine: string;
  status: AnswerStatus;
  markdown: string | null;
  sources: AnswerSource[];
  captureMethod: string | null;
  capturedFrom: string | null;
  capturedAt: string | null;
  country: string | null;
  searchedFor: string | null;
}

export interface SeoSite {
  id: string;
  domain: string;
  brandNames: string[];
  goal: string | null;
  positioning: string | null;
  market: string;
  scanId: string | null;
  goalBy: Who | null;
  positioningBy: Who | null;
  brandBy: Who | null;
  createdAt: string;
  runCapUsd: number;
  /** Languages the site is tracked in, e.g. ["en", "ja"]; each question and move can carry one. */
  locales: string[];
  /** Most moves that may wait for one owner (or for anyone, on moves with no owner) at once. */
  maxWaiting: number;
  /** What the brand sells, in a few words; competitors are screened against it. */
  category: string | null;
  /** Fixes that change no wording go out without asking. Off until a person turns it on. */
  autoPublishFixes: boolean;
  autoPublishAt: string | null;
  /** Who last turned it on or off: the person to ask when a page drops. */
  autoPublishBy: string | null;
  /** The last check of what changed on the site, and whether it could see every change. */
  changesCheckedAt: string | null;
  changesReliable: boolean;
  changesNote: string | null;
}

export interface SeoCompetitor { id: string; name: string; domain: string | null; citedIn: number; relation: Relation; addedBy: Who; updatedAt: string }
export interface SeoKeyPage { id: string; path: string; role: string; target: string | null; addedBy: Who; updatedAt: string }
export interface SeoQuestion { id: string; text: string; kind: "buyer" | "brand"; tracked: boolean; locale: string; addedBy: Who }
export interface SeoRun { id: string; source: string; scanId: string | null; ranAt: string; answers: number; named: number; buyerAnswers: number; buyerNamed: number }
export interface SeoFinding { id: string; kind: string; page: string | null; detail: string | null; severity: string; status: string }
export interface SeoFix { id: string; title: string; page: string | null; diff: string | null; status: string; previewUrl: string | null; publishedAt: string | null; createdAt: string }
export interface SeoWatch { id: string; page: string; publishedAt: string; liveCheck: string; trafficNote: string | null; status: string; /** Set when it was published without asking. */ moveId: string | null; days: number; decision: "keep" | "revert" | "reverted" | null }
export interface SeoLog { id: string; entryDate: string; summary: string; createdBy: Who }
export interface SeoReport { id: string; weekOf: string; verdict: string; moves: { title: string; detail: string }[]; checked: { item: string; decision: string }[]; agentNote: string | null }

export interface SeoAio {
  pulledAt: string;
  /** about: the phrases a site's searches were limited to; empty means all of them. previousTotal: only when the last check had the same ones. */
  domains: { domain: string; own: boolean; total: number; pulled: number; about: string[]; previousTotal: number | null }[];
  seenFrom: string | null;
  seenTo: string | null;
  /** Searches that cite a competitor and not the site, most searched first, cut to the limit asked for. */
  gap: AioGroup[];
  gapTotal: number;
  /** Searches that cite the site, most searched first, cut to the limit asked for. */
  cited: AioGroup[];
  citedTotal: number;
}
export interface SeoLinkCheck { ranAt: string; pages: number; links: number; complete: boolean; problems: number; note: string | null }
/** One Automation's spend for one day against its cap. committedUsd includes estimates not settled yet. */
export interface SeoCostRun { id: string; automation: string; date: string; capUsd: number; committedUsd: number; refused: number }

export interface SeoState {
  site: SeoSite | null;
  competitors: SeoCompetitor[];
  keyPages: SeoKeyPage[];
  questions: SeoQuestion[];
  runs: SeoRun[];
  answers: SeoAnswer[];
  findings: SeoFinding[];
  fixes: SeoFix[];
  watch: SeoWatch[];
  log: SeoLog[];
  reports: SeoReport[];
  drive: SeoDrive;
  linkCheck: SeoLinkCheck | null;
  costRuns: SeoCostRun[];
}

export type MoveKind = "page" | "listing" | "fix" | "other";
export type MoveStage = "proposed" | "drafting" | "your_turn" | "live" | "measured" | "dropped";
export interface PastOutreach {
  /** The last contact, YYYY-MM-DD. Null when none was found. */
  contactedOn: string | null;
  outcome: "no_reply" | "talking" | "declined" | "listed" | null;
  note: string | null;
  /** Where the agent searched. Empty when it had nowhere to search. */
  lookedIn: string[];
  checkedAt: string;
}

export interface SeoMove {
  id: string;
  kind: MoveKind;
  title: string;
  why: string | null;
  evidence: string | null;
  targetQuestions: string[];
  stage: MoveStage;
  ask: string | null;
  actionLabel: string | null;
  actionUrl: string | null;
  liveAt: string | null;
  namedBefore: number | null;
  namedAfter: number | null;
  result: string | null;
  /** Language of the change, when the site has more than one. */
  locale: string | null;
  /** Who acts on it: a workspace member's name or id. */
  owner: string | null;
  /** The team's own name for the line of work, e.g. "competitor pages". */
  lane: string | null;
  /** For a listing: the site to get listed on. */
  targetDomain: string | null;
  /** For a listing: whether anyone contacted that site before. Null until someone looked. */
  pastOutreach: PastOutreach | null;
  /** The site's pages it touches, as paths. */
  pages: string[];
  evidenceAt: string | null;
  /** One of its pages changed after the evidence was read, while it waits for a person. */
  changedSince: string | null;
  /** The link changes the App checked, and what to restore on a revert. */
  safeChanges: { page: string; before: string; after: string }[] | null;
  clearedAt: string | null;
  /** The exact text to paste. Ready for a person only on a your_turn move that also has pasteWhere. */
  pasteText: string | null;
  /** The page and the spot the text goes, in plain words. */
  pasteWhere: string | null;
  addedBy: Who;
  createdAt: string;
  updatedAt: string;
}
export interface SeoRule { id: string; kind: string; rule: string; learnedBy: string | null; status: string; createdAt: string }
export interface SeoActivity { id: string; kind: string; text: string; detail: string | null; canUndo: boolean; undoneAt: string | null; watched: boolean; createdAt: string }
export interface SeoPlanItem { id: string; atLabel: string; text: string }
export interface RuleProgress { kind: string; label: string; streak: number }
export type PublishVia = "github" | "cms" | "manual" | "kylon_app";
export interface SeoGoal { target: number | null; of: number | null; date: string | null; startedAt: string | null; publishVia: string | null; publishTarget: string | null }
export interface SeoDrive {
  goal: SeoGoal;
  moves: SeoMove[];
  rules: SeoRule[];
  ruleProgress: RuleProgress[];
  activity: SeoActivity[];
  plan: SeoPlanItem[];
  doneByItselfWeek: number;
  /** Share of last week's decisions a person made rather than the agent; null before a full week. */
  tookOverPct: number | null;
}
