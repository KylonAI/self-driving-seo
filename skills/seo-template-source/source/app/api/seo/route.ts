import { NextResponse } from "next/server";
import { hasDatabaseConnection } from "@/lib/db";
import { loadState } from "@/lib/seo/server";

export const dynamic = "force-dynamic";

/** Everything the App's pages show for its site. */
export async function GET() {
  if (!hasDatabaseConnection()) return NextResponse.json({ error: "The App database is not connected." }, { status: 503 });
  return NextResponse.json(await loadState());
}
