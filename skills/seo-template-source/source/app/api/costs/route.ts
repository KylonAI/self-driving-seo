import { body, guarded } from "@/app/api/_shared";
import { reserveCost } from "@/lib/seo/deep";

/** Agent: reserve an estimate before a paid call; 409 when it doesn't fit under the run's cap. */
export async function POST(request: Request) {
  return guarded(request, async () => reserveCost(await body(request)), 201);
}
