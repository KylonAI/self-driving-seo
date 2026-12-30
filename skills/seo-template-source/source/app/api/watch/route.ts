import { body, guarded } from "@/app/api/_shared";
import { saveWatch } from "@/lib/seo/weekly";

/** Agent: add or update a watched page. For one published without asking, the App works out the status. */
export async function POST(request: Request) {
  return guarded(request, async () => saveWatch(await body(request)), 201);
}
