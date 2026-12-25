import { NextResponse } from "next/server";
import { authenticatedCallerId } from "@/lib/kylon/app-auth";
import { DriveError } from "@/lib/seo/drive";
import { ImportError, importScan } from "@/lib/seo/server";

/**
 * POST { "scanId": "5fa5458c6473" }: seeds the App from a free SEO audit
 * (kylon.io/use-cases/seo-geo-audit/report/<scanId>). Safe to repeat: the same
 * scan replaces its earlier import.
 */
export async function POST(request: Request) {
  if (!authenticatedCallerId(request)) return NextResponse.json({ error: "Sign in to Kylon first." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { scanId?: unknown } | null;
  const scanId = typeof body?.scanId === "string" ? body.scanId.trim().toLowerCase() : "";
  try {
    return NextResponse.json(await importScan(scanId), { status: 201 });
  } catch (error) {
    if (error instanceof ImportError || error instanceof DriveError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
