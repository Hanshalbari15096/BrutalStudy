/**
 * LLM-as-a-Judge for PS02 evaluation fidelity.
 *
 * The deterministic evaluator only checks required tool calls and structural
 * signals — an agent could hallucinate a wrong answer and still pass. The
 * judge runs a temperature-0 semantic-correctness rubric over the real agent
 * response and gates promotion on it (deterministic pass AND judge score ≥
 * threshold). Judge calls are recorded in the optimization-overhead ledger.
 */
import type { StudyBenchmarkTask } from "./benchmarks";
import type { TraceToolCall } from "./traces";
import { extractJsonFromLlmText, isOptimizerLlmAvailable, runOptimizerLlmCall } from "./llm";

export const JUDGE_THRESHOLD = 0.7;

export interface JudgeVerdict {
  score: number;
  rationale: string;
  model: string;
}

export function isJudgeEnabled(): boolean {
  if ((process.env.OPTIMIZER_JUDGE ?? "auto").toLowerCase() === "off") return false;
  return isOptimizerLlmAvailable();
}

const JUDGE_SYSTEM = `You are a strict, impartial exam evaluator grading an AI study tutor's answer.
Grade ONLY semantic correctness and pedagogical soundness:
1. Is every factual claim actually correct? Catch hallucinated facts, wrong formulas, and false premises.
2. Does the answer genuinely address what the task asks?
3. Are required pedagogical elements truly satisfied in substance (not just keyword matches)?
Ignore formatting/style. Be conservative: when unsure, deduct.
Respond with STRICT JSON only, no prose outside JSON:
{"semantic_correctness": <number 0..1>, "rationale": "<one or two sentences citing specific claims>","key_errors": ["<specific wrong claim>", "..."]}`;

export async function judgeTaskOutcome(
  task: StudyBenchmarkTask,
  evidence: {
    toolCalls: TraceToolCall[];
    responseText: string;
  }
): Promise<JudgeVerdict | null> {
  const responseText = evidence.responseText.slice(0, 4000);
  const toolSummary =
    evidence.toolCalls.length > 0
      ? evidence.toolCalls
          .map((c) => `${c.name}(${c.succeeded ? "ok" : "no-result"})`)
          .join(", ")
      : "(no tools called)";

  const prompt = [
    `BENCHMARK TASK (${task.category}, id ${task.id}):`,
    `Student prompt: ${task.prompt}`,
    `Expected focus: ${task.description}`,
    `Required structural checks: tools [${task.requiredTools.join(", ") || "none"}], signals [${task.requiredSignals.join(", ") || "none"}] (already verified deterministically — judge semantics only).`,
    "",
    `Tools the agent actually called: ${toolSummary}`,
    "",
    "AGENT RESPONSE TO GRADE:",
    responseText,
  ].join("\n");

  const result = await runOptimizerLlmCall({
    phase: "judge",
    purpose: `semantic-correctness:${task.id}`,
    system: JUDGE_SYSTEM,
    prompt,
    temperature: 0,
    maxOutputTokens: 400,
    timeoutMs: 30_000,
  });

  if (!result.ok) return null;

  const parsed = extractJsonFromLlmText(result.text) as
    | { semantic_correctness?: number; rationale?: string }
    | null;
  if (!parsed || typeof parsed.semantic_correctness !== "number") return null;

  const score = Math.max(0, Math.min(1, parsed.semantic_correctness));
  return {
    score: Number(score.toFixed(3)),
    rationale: (parsed.rationale ?? "").slice(0, 300),
    model: result.modelId,
  };
}
