import assert from "node:assert/strict";
import test from "node:test";
import { checkNewQuestions } from "./questions";

test("keeps clean questions, tidies spaces and drops repeats", () => {
  assert.deepEqual(checkNewQuestions(["  Which CRM  works for a 10 person agency? ", "which crm works for a 10 person agency?", ""]), {
    questions: ["Which CRM works for a 10 person agency?"],
  });
});

test("keeps questions that contain ordinary numbers", () => {
  for (const q of ["Is there a CRM under $1,000 a month in 2027?", "Which tools are ISO 27001 and SOC 2 certified?", "Best CRM for agencies 2026-2027?", "Which plan fits 50 100 200 seats?", "Which tool supports @mentions in Slack?", "最好的CRM？"]) {
    assert.deepEqual(checkNewQuestions([q]), { questions: [q] });
  }
});

test("refuses contact details, empty lists, long lists and odd lengths", () => {
  const bad: unknown[] = [
    ["Can you email jane@example.com the pricing?"],
    ["Does it work with https://example.com/private?"],
    ["Can you call me on +1 (415) 555-0100 about it?"],
    ["Why?"],
    ["x".repeat(201)],
    ["one", "two", "three", "four", "five", "six"].map((n) => `Which tool is number ${n}?`),
    [],
    undefined,
    [42],
  ];
  for (const input of bad) assert.ok("error" in checkNewQuestions(input), JSON.stringify(input));
});
