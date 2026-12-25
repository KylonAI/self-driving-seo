import { NextResponse } from "next/server";
import { authenticatedCallerId, callerIsPerson } from "@/lib/kylon/app-auth";
import { addQuestions, ImportError, setTracked } from "@/lib/seo/server";

/**
 * POST { questions: [{ text, kind?: "buyer" | "brand", locale?: "en" }] }: adds questions to track,
 * up to 200 at a time. Texts already there are skipped. A person's questions are tracked at once;
 * an agent's wait for a person to track them (unless the "add a question" rule was learned).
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

/** A person: PATCH { ids: [...], tracked: true | false } tracks or stops tracking questions. */
export async function PATCH(request: Request) {
  if (!authenticatedCallerId(request)) return NextResponse.json({ error: "Sign in to Kylon first." }, { status: 401 });
  if (!(await callerIsPerson(request))) return NextResponse.json({ error: "Only a person chooses which questions are asked each week." }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as { ids?: unknown; tracked?: unknown };
  try {
    return NextResponse.json(await setTracked(Array.isArray(body.ids) ? (body.ids as string[]) : [], body.tracked !== false));
  } catch (error) {
    if (error instanceof ImportError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
