import { NextResponse } from "next/server";
import { authenticatedCallerId, callerIsPerson } from "@/lib/kylon/app-auth";
import { ImportError, updateStrategy } from "@/lib/seo/server";

/**
 * PATCH { goal?, positioning?, brandNames?, runCapUsd?, market?, locales?, maxWaiting?, category? }:
 * edits the strategy; marked as set by you. Only a person changes the cost cap or the waiting limit.
 */
export async function PATCH(request: Request) {
  if (!authenticatedCallerId(request)) return NextResponse.json({ error: "Sign in to Kylon first." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as {
    goal?: unknown; positioning?: unknown; brandNames?: unknown; runCapUsd?: unknown; market?: unknown; locales?: unknown; maxWaiting?: unknown; category?: unknown;
  };
  if (body.runCapUsd !== undefined && !(await callerIsPerson(request))) return NextResponse.json({ error: "Only a person can change the cost cap, on the Strategy page." }, { status: 403 });
  if (body.maxWaiting !== undefined && !(await callerIsPerson(request))) return NextResponse.json({ error: "Only a person can change how many moves may wait, on the Strategy page." }, { status: 403 });
  try {
    await updateStrategy({
      goal: typeof body.goal === "string" ? body.goal : undefined,
      positioning: typeof body.positioning === "string" ? body.positioning : undefined,
      brandNames: Array.isArray(body.brandNames) ? body.brandNames.filter((n): n is string => typeof n === "string" && n.trim().length > 0) : undefined,
      runCapUsd: typeof body.runCapUsd === "number" ? body.runCapUsd : undefined,
      market: typeof body.market === "string" ? body.market : undefined,
      locales: Array.isArray(body.locales) ? body.locales.filter((l): l is string => typeof l === "string") : undefined,
      maxWaiting: body.maxWaiting === undefined || body.maxWaiting === null || body.maxWaiting === "" ? undefined : Number(body.maxWaiting),
      category: typeof body.category === "string" ? body.category : undefined,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ImportError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
