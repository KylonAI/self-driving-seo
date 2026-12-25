import { body, guarded } from "@/app/api/_shared";
import { callerIsPerson } from "@/lib/kylon/app-auth";
import { startDriving } from "@/lib/seo/drive";

/** The start card's answers: { goal?, goalTarget?, goalOf?, goalDate?, brandNames?, publishVia?: "github" | "cms" | "manual" | "kylon_app", publishTarget? }.
 * With kylon_app, publishTarget is the site's Kylon App id; every change goes out as a draft of it. */
export async function POST(request: Request) {
  return guarded(request, async (caller) => startDriving(await body(request), caller, (await callerIsPerson(request)) ? "you" : "agent"));
}
