import { guarded } from "@/app/api/_shared";
import { undoActivity } from "@/lib/seo/drive";

/** A person undoes something the agent did by itself; any rule of that kind is dropped. */
export async function POST(request: Request, ctx: { params: Promise<{ activityId: string }> }) {
  const { activityId } = await ctx.params;
  return guarded(request, async (caller) => undoActivity(activityId, caller));
}
