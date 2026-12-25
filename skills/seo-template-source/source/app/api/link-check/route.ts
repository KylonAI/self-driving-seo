import { body, guarded } from "@/app/api/_shared";
import { saveLinkCheck } from "@/lib/seo/deep";

/** Agent: save the weekly link check; its problems join the site problems. */
export async function POST(request: Request) {
  return guarded(request, async () => saveLinkCheck(await body(request)), 201);
}
