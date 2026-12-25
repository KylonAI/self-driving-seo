import { body, guarded } from "@/app/api/_shared";
import { settleCost } from "@/lib/seo/deep";

/** Agent: after the call, replace the estimate with what it really cost. */
export async function PATCH(request: Request, ctx: { params: Promise<{ costId: string }> }) {
  const { costId } = await ctx.params;
  return guarded(request, async () => settleCost(costId, await body(request)));
}
