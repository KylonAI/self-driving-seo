import { NextResponse } from "next/server";
import { body, guarded } from "@/app/api/_shared";
import { hasDatabaseConnection } from "@/lib/db";
import { loadAio, saveAioPull } from "@/lib/seo/deep";

export const dynamic = "force-dynamic";

/** The newest check: totals per site, searches where a competitor is cited and the site isn't, and searches that cite the site. */
export async function GET(request: Request) {
  if (!hasDatabaseConnection()) return NextResponse.json({ error: "The App database is not connected." }, { status: 503 });
  return NextResponse.json({ check: await loadAio(Number(new URL(request.url).searchParams.get("limit") ?? 100)) });
}

/** Agent: save the weekly AI Overview citations for the site and up to three competitors. */
export async function POST(request: Request) {
  return guarded(request, async () => saveAioPull(await body(request)), 201);
}
