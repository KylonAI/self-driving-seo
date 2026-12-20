import { body, guarded } from "@/app/api/_shared";
import { DriveError, logActivity } from "@/lib/seo/drive";

/** Agent: log something it did by itself ({ kind, text, detail?, undo? { moveId } }). */
export async function POST(request: Request) {
  return guarded(request, async () => {
    const b = await body<{ kind: string; text: string; detail?: string; undo?: unknown }>(request);
    if (!b.kind || !b.text) throw new DriveError(400, "kind and text are required.");
    await logActivity({ kind: b.kind, text: b.text, detail: b.detail ?? null, undo: b.undo });
  }, 201);
}
