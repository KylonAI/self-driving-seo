/** Each question is asked to four AI apps every Monday, so one move adds only a few. */
export const MAX_NEW_QUESTIONS = 5;

/**
 * Cleans the questions a "question" move wants to track. They often come from a person's
 * own customer calls, so anything that looks like contact details is refused: the App
 * keeps the reworded question, never who asked it. Names can't be detected here; the
 * person reads the exact wording before approving.
 */
export function checkNewQuestions(input: unknown): { questions: string[] } | { error: string } {
  if (!Array.isArray(input) || !input.every((q) => typeof q === "string")) return { error: "targetQuestions must be a list of questions." };
  const seen = new Set<string>();
  const questions = input.map((q) => q.replace(/\s+/g, " ").trim()).filter((q) => q && !seen.has(q.toLowerCase()) && seen.add(q.toLowerCase()));
  if (!questions.length) return { error: "Put the exact questions to track in targetQuestions." };
  if (questions.length > MAX_NEW_QUESTIONS) return { error: `Propose at most ${MAX_NEW_QUESTIONS} questions at a time.` };
  for (const q of questions) {
    if (q.length < 5 || q.length > 200) return { error: "Each question must be 5 to 200 characters." };
    if (/\S@\S|https?:|www\.|\d(?:[\s().-]*\d){9,}/i.test(q)) return { error: "Reword the question without emails, links or phone numbers." };
  }
  return { questions };
}
