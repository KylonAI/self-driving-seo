import { body, guarded } from "@/app/api/_shared";
import { createMove, type MoveInput } from "@/lib/seo/drive";

/** Agent: propose a move toward the goal (kind, title, why, evidence, targetQuestions, stage). */
export async function POST(request: Request) {
  return guarded(request, async () => createMove((await body<MoveInput>(request)) as MoveInput, "agent"), 201);
}
