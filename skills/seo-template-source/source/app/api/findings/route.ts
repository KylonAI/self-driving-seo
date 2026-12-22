import { body, guarded } from "@/app/api/_shared";
import { setFindings } from "@/lib/seo/weekly";

/** Agent: move site problems along. */
export async function PATCH(request: Request) {
  return guarded(request, async () => setFindings(await body(request)), 200);
}
