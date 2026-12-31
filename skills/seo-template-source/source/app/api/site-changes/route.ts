import { body, guarded } from "@/app/api/_shared";
import { saveSiteChanges } from "@/lib/seo/auto";

/** Agent: { changes: [{ page, changedAt, source, summary? }], reliable, siteHistory?: { readFrom, since }, note? }, what recently changed on the site. */
export async function POST(request: Request) {
  return guarded(request, async () => saveSiteChanges(await body(request)), 201);
}
