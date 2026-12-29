import { NextResponse } from "next/server";
import { authenticatedCallerId, callerIsPerson } from "@/lib/kylon/app-auth";
import { ImportError, updateStrategy } from "@/lib/seo/server";

/**
 * PATCH { goal?, positioning?, brandNames?, runCapUsd?, market?, locales?, maxWaiting?, category?, autoPublishFixes?, publishVia? }:
 * edits the strategy; marked as set by whoever sent it. Only a person changes the cost cap, the
 * waiting limit, how the site publishes, or whether fixes that change no wording go out without asking.
 */
export async function PATCH(request: Request) {
  if (!authenticatedCallerId(request)) return NextResponse.json({ error: "Sign in to Kylon first." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as {
    goal?: unknown; positioning?: unknown; brandNames?: unknown; runCapUsd?: unknown; market?: unknown; locales?: unknown; maxWaiting?: unknown; category?: unknown; autoPublishFixes?: unknown; publishVia?: unknown;
  };
  const person = await callerIsPerson(request);
  if (body.runCapUsd !== undefined && !person) return NextResponse.json({ error: "Only a person can change the cost cap, on the Strategy page." }, { status: 403 });
  if (body.maxWaiting !== undefined && !person) return NextResponse.json({ error: "Only a person can change how many moves may wait, on the Strategy page." }, { status: 403 });
  if (body.autoPublishFixes !== undefined && !person) return NextResponse.json({ error: "Only a person can let fixes go out without asking, on the Strategy page." }, { status: 403 });
  if (body.publishVia !== undefined && !person) return NextResponse.json({ error: "Only a person changes how the site publishes, on the Strategy page." }, { status: 403 });
  if (body.autoPublishFixes !== undefined && typeof body.autoPublishFixes !== "boolean") return NextResponse.json({ error: "autoPublishFixes must be true or false." }, { status: 400 });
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
      autoPublishFixes: body.autoPublishFixes as boolean | undefined,
      publishVia: body.publishVia === undefined ? undefined : String(body.publishVia),
    }, person ? "you" : "agent", authenticatedCallerId(request) ?? "");
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ImportError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
