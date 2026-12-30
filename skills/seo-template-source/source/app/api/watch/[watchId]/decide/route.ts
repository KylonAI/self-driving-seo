import { body, guarded } from "@/app/api/_shared";
import { callerIsPerson } from "@/lib/kylon/app-auth";
import { decideWatch } from "@/lib/seo/auto";
import { DriveError } from "@/lib/seo/drive";

/** A person: { decision: "keep" | "revert" } on an automatic fix whose numbers dropped or whose page broke. */
export async function POST(request: Request, ctx: { params: Promise<{ watchId: string }> }) {
  const { watchId } = await ctx.params;
  return guarded(request, async (caller) => {
    if (!(await callerIsPerson(request))) throw new DriveError(403, "Only a person decides whether to keep a change.");
    const { decision } = await body<{ decision: string }>(request);
    if (decision !== "keep" && decision !== "revert") throw new DriveError(400, 'decision must be "keep" or "revert".');
    await decideWatch(watchId, decision, caller);
  });
}
