import { NextResponse } from "next/server";
import { authenticatedCallerId, callerIsPerson } from "@/lib/kylon/app-auth";
import { addQuestions, ImportError } from "@/lib/seo/server";

/**
 * POST { questions: [{ text, kind?: "buyer" | "brand", locale?: "en" }] }: adds questions to track,
 * up to 200 at a time. Questions already tracked are skipped.
 */
export async function POST(request: Request) {
  if (!authenticatedCallerId(request)) return NextResponse.json({ error: "Sign in to Kylon first." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { questions?: unknown };
  try {
    const items = Array.isArray(body.questions) ? (body.questions as { text?: string; kind?: string; locale?: string }[]) : [];
    return NextResponse.json(await addQuestions(items, (await callerIsPerson(request)) ? "you" : "agent"), { status: 201 });
  } catch (error) {
    if (error instanceof ImportError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
