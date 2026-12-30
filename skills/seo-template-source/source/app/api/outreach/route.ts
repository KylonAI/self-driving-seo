import { body, guarded } from "@/app/api/_shared";
import { callerIsPerson } from "@/lib/kylon/app-auth";
import { saveOutreach } from "@/lib/seo/outreach";

/** Agent: { sites: [{ domain, contactedOn, outcome?, note? }], lookedIn }, who was already contacted about a listing. */
export async function POST(request: Request) {
  return guarded(request, async () => saveOutreach(await body(request), (await callerIsPerson(request)) ? "you" : "agent"), 201);
}
