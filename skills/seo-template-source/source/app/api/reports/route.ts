import { body, guarded } from "@/app/api/_shared";
import { saveReport } from "@/lib/seo/weekly";

/** Agent: save the week's report. */
export async function POST(request: Request) {
  return guarded(request, async () => saveReport(await body(request)), 201);
}
