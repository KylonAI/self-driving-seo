import { body, guarded } from "@/app/api/_shared";
import { saveOutreach } from "@/lib/seo/outreach";

/** Agent: { sites: [{ domain, contactedOn, outcome?, note?, wrongMatch? }], lookedIn, moveId? }, who was already contacted about a listing. */
export async function POST(request: Request) {
  return guarded(request, async () => saveOutreach(await body(request)), 201);
}
