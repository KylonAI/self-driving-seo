import { body, guarded } from "@/app/api/_shared";
import { addLog } from "@/lib/seo/weekly";

/** Agent: log what was checked or bought and what it showed. */
export async function POST(request: Request) {
  return guarded(request, async () => addLog(await body(request)), 201);
}
