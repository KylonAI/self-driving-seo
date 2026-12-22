import { body, guarded } from "@/app/api/_shared";
import { saveAnswers } from "@/lib/seo/weekly";

/** Agent: save the weekly check's answers; the App works out standings and totals. */
export async function POST(request: Request) {
  return guarded(request, async () => saveAnswers(await body(request)), 201);
}
