import { NextResponse } from "next/server";
import { authenticatedCallerId, callerIsPerson } from "@/lib/kylon/app-auth";
import { ImportError, updateStrategy } from "@/lib/seo/server";

/** PATCH { goal?, positioning?, brandNames?, runCapUsd? }: edits the strategy; marked as set by you. */
export async function PATCH(request: Request) {
  if (!authenticatedCallerId(request)) return NextResponse.json({ error: "Sign in to Kylon first." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { goal?: unknown; positioning?: unknown; brandNames?: unknown; runCapUsd?: unknown };
  if (body.runCapUsd !== undefined && !(await callerIsPerson(request))) return NextResponse.json({ error: "Only a person can change the cost cap, on the Strategy page." }, { status: 403 });
  try {
    await updateStrategy({
      goal: typeof body.goal === "string" ? body.goal : undefined,
      positioning: typeof body.positioning === "string" ? body.positioning : undefined,
      brandNames: Array.isArray(body.brandNames) ? body.brandNames.filter((n): n is string => typeof n === "string" && n.trim().length > 0) : undefined,
      runCapUsd: typeof body.runCapUsd === "number" ? body.runCapUsd : undefined,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ImportError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
