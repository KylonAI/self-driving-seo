import { body, guarded } from "@/app/api/_shared";
import { callerIsPerson } from "@/lib/kylon/app-auth";
import { createMove, type MoveInput } from "@/lib/seo/drive";

/**
 * Propose a move toward the goal: { kind, title, why, evidence, ask, targetQuestions, stage, locale,
 * owner, lane, targetDomain, pasteText, pasteWhere }. A listing needs targetDomain and is screened (no competitors, no
 * platforms) and refused with 409 when nobody looked for earlier contact, or it was already contacted. 409 when the owner already has the site's waiting limit of moves waiting.
 */
export async function POST(request: Request) {
  return guarded(request, async () => createMove((await body<MoveInput>(request)) as MoveInput, (await callerIsPerson(request)) ? "you" : "agent"), 201);
}
