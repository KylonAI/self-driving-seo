import { body, guarded } from "@/app/api/_shared";
import { decide, DriveError } from "@/lib/seo/drive";

/** A person: { decision: "approved" | "not_now" } on a move waiting for them. */
export async function POST(request: Request, ctx: { params: Promise<{ moveId: string }> }) {
  const { moveId } = await ctx.params;
  return guarded(request, async (caller) => {
    const { decision } = await body<{ decision: string }>(request);
    if (decision !== "approved" && decision !== "not_now") throw new DriveError(400, 'decision must be "approved" or "not_now".');
    await decide(moveId, decision, caller);
  });
}
