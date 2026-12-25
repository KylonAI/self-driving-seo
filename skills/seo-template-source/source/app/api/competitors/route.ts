import { NextResponse } from "next/server";
import { authenticatedCallerId, callerIsPerson } from "@/lib/kylon/app-auth";
import { ImportError, upsertCompetitor } from "@/lib/seo/server";

/**
 * POST { name?, domain?, relation?: "rival" | "source" | "unknown" }: adds a site or changes what it is.
 * A rival is never pitched for a listing; a source is a list, review site, directory or forum.
 * An agent can only add sites or mark competitors; it never changes a site's domain or what a person
 * said a site is. Only a person marks a listing source (it lets learned rules skip the ask).
 */
export async function POST(request: Request) {
  if (!authenticatedCallerId(request)) return NextResponse.json({ error: "Sign in to Kylon first." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { name?: unknown; domain?: unknown; relation?: unknown };
  const person = await callerIsPerson(request);
  try {
    const result = await upsertCompetitor(
      {
        name: typeof body.name === "string" ? body.name : undefined,
        domain: typeof body.domain === "string" ? body.domain : undefined,
        relation: typeof body.relation === "string" ? body.relation : undefined,
      },
      person ? "you" : "agent",
    );
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof ImportError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
