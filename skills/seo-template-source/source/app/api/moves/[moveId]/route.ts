import { body, guarded } from "@/app/api/_shared";
import { callerIsPerson } from "@/lib/kylon/app-auth";
import { updateMove, type MoveInput } from "@/lib/seo/drive";

/**
 * Move a move along (stage, ask, actionLabel/actionUrl for Your turn, namedAfter/result once measured,
 * pasteText/pasteWhere when the person pastes the change, owner, lane, locale, targetDomain). An agent can't start a proposed move; a person decides it.
 */
export async function PATCH(request: Request, ctx: { params: Promise<{ moveId: string }> }) {
  const { moveId } = await ctx.params;
  return guarded(request, async () => updateMove(moveId, (await body<MoveInput>(request)) as MoveInput, (await callerIsPerson(request)) ? "you" : "agent"));
}
