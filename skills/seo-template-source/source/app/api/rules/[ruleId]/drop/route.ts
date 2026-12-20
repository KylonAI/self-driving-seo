import { guarded } from "@/app/api/_shared";
import { dropRule } from "@/lib/seo/drive";

/** A person drops a learned rule; that kind of action asks again. */
export async function POST(request: Request, ctx: { params: Promise<{ ruleId: string }> }) {
  const { ruleId } = await ctx.params;
  return guarded(request, async () => dropRule(ruleId));
}
