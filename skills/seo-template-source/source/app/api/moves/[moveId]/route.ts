import { body, guarded } from "@/app/api/_shared";
import { updateMove, type MoveInput } from "@/lib/seo/drive";

/** Agent: move a move along (stage, ask, actionLabel/actionUrl for Your turn, namedAfter/result once measured). */
export async function PATCH(request: Request, ctx: { params: Promise<{ moveId: string }> }) {
  const { moveId } = await ctx.params;
  return guarded(request, async () => updateMove(moveId, (await body<MoveInput>(request)) as MoveInput));
}
