import { body, guarded } from "@/app/api/_shared";
import { saveAioPull } from "@/lib/seo/deep";

/** Agent: save the weekly AI Overview citations for the site and up to three competitors. */
export async function POST(request: Request) {
  return guarded(request, async () => saveAioPull(await body(request)), 201);
}
