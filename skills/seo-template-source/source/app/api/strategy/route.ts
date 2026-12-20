import { NextResponse } from "next/server";
import { authenticatedCallerId } from "@/lib/kylon/app-auth";
import { ImportError, updateStrategy } from "@/lib/seo/server";

/** PATCH { goal?, positioning?, brandNames? }: edits the strategy; marked as set by you. */
export async function PATCH(request: Request) {
  if (!authenticatedCallerId(request)) return NextResponse.json({ error: "Sign in to Kylon first." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { goal?: unknown; positioning?: unknown; brandNames?: unknown };
  try {
    await updateStrategy({
      goal: typeof body.goal === "string" ? body.goal : undefined,
      positioning: typeof body.positioning === "string" ? body.positioning : undefined,
      brandNames: Array.isArray(body.brandNames) ? body.brandNames.filter((n): n is string => typeof n === "string" && n.trim().length > 0) : undefined,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ImportError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
