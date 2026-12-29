import { body, guarded } from "@/app/api/_shared";
import { clearForPublishing } from "@/lib/seo/auto";

/** Agent: { changes: [{ page, before, after }] }. Clears a fix to go out without a person, when a person allowed that. */
export async function POST(request: Request, ctx: { params: Promise<{ moveId: string }> }) {
  const { moveId } = await ctx.params;
  return guarded(request, async () => clearForPublishing(moveId, await body(request)));
}
