import { body, guarded } from "@/app/api/_shared";
import { saveWatch } from "@/lib/seo/weekly";

/** Agent: add or update a page in the 14-day watch. */
export async function POST(request: Request) {
  return guarded(request, async () => saveWatch(await body(request)), 201);
}
