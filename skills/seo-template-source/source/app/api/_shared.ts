import { NextResponse } from "next/server";
import { authenticatedCallerId } from "@/lib/kylon/app-auth";
import { DriveError } from "@/lib/seo/drive";

/** Runs a write for a signed-in caller; DriveError becomes its status with a readable message. */
export async function guarded(request: Request, run: (callerId: string) => Promise<unknown>, okStatus = 200) {
  const caller = authenticatedCallerId(request);
  if (!caller) return NextResponse.json({ error: "Sign in to Kylon first." }, { status: 401 });
  try {
    const result = await run(caller);
    return NextResponse.json(result ?? { ok: true }, { status: okStatus });
  } catch (error) {
    if (error instanceof DriveError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}

export async function body<T>(request: Request): Promise<Partial<T>> {
  return ((await request.json().catch(() => ({}))) ?? {}) as Partial<T>;
}
