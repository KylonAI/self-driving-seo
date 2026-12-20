import { body, guarded } from "@/app/api/_shared";
import { replacePlan } from "@/lib/seo/drive";

/** Agent: replace the "Next 24 hours" plan ({ items: [{ atLabel, text }] }). */
export async function PUT(request: Request) {
  return guarded(request, async () => {
    const { items } = await body<{ items: { atLabel: string; text: string }[] }>(request);
    await replacePlan(Array.isArray(items) ? items.filter((i) => i?.atLabel && i?.text) : []);
  });
}
