import { body, guarded } from "@/app/api/_shared";
import { startDriving } from "@/lib/seo/drive";

/** The start card's answers: { goal?, goalTarget?, goalOf?, goalDate?, brandNames?, publishVia? }. */
export async function POST(request: Request) {
  return guarded(request, async (caller) => startDriving(await body(request), caller));
}
