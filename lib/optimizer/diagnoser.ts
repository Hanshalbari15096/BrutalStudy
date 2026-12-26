/**
 * LLM failure diagnoser (Flaw-2 fix, step 1 of the two-step loop).
 *
 * Replaces the old static `failedChecks`-string → fixed-hypothesis mapping as
 * the PRIMARY diagnosis path: a diagnoser LLM inspects the raw failed traces
 * (student prompt, tool calls, model output, failed checks, latency) and
 * produces structured root causes over the open taxonomy. The heuristic
 * `classifyFailure` rules remain as an explicit, logged fallback for
 * no-provider/offline environments so tests stay deterministic.
 */
import type { StudyBenchmarkTask } from "./benchmarks";
import { classifyFailure } from "./failureTaxonomy";
import {
  FAILURE_TAXONOMY,
  type FailureDiagnosis,
  type FailureTaxonomyLabel,
} from "./failureTaxonomy";
import type { OptimizerTrace } from "./traces";
import { extractJsonFromLlmText, isOptimizerLlmAvailable, runOptimizerLlmCall } from "./llm";

const MAX_TRACES_PER_DIAGNOSIS_CALL = 10;
const RESPONSE_PREVIEW_CHARS = 700;

const DIAGNOSER_SYSTEM = `You are the root-cause diagnoser for an AI study-tutor agent optimization loop.
You receive RAW failed execution traces (the student prompt, the tools the agent called, its actual response, and which deterministic checks failed).
Diagnose the REAL root cause of each failure — do not copy the failed-check names as the cause; explain WHY the agent failed (e.g. ignored an instruction, misread the task, hallucinated, called a tool with wrong arguments, skipped a required step, wrong tool choice).
Assign every failure:
- taxonomyLabel: EXACTLY one of [${FAILURE_TAXONOMY.join(", ")}]
- pattern: a short snake_case root-cause key (2-4 words) shared by failures with the same underlying cause
- evidence: 1-3 SHORT strings quoting the trace
- confidence: 0..1
- hypothesis: 1-2 sentences proposing what change to the agent's prompt/tools/workflow would fix it
Respond with STRICT JSON only:
[{"runId":"...","taskId":"...","taxonomyLabel":"...","pattern":"...","evidence":["..."],"confidence":0.9,"hypothesis":"..."}]`;

function buildDiagnosisPrompt(
  tasks: StudyBenchmarkTask[],
  failedTraces: OptimizerTrace[]
): string {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const sections = failedTraces
    .slice(0, MAX_TRACES_PER_DIAGNOSIS_CALL)
    .map((trace) => {
      const task = byId.get(trace.taskId);
      return [
        `TRACE runId=${trace.runId} taskId=${trace.taskId} category=${trace.category} outcome=${trace.outcome} termination=${trace.terminationReason}`,
        `  student_prompt: ${task?.prompt ?? trace.taskId}`,
        `  expected: ${task?.description ?? ""}`,
        `  required_checks: tools=[${task?.requiredTools.join(", ") ?? ""}] signals=[${task?.requiredSignals.join(", ") ?? ""}]`,
        `  tools_called: ${trace.toolCalls.map((c) => `${c.name}(${c.succeeded ? "ok" : "no-result"})`).join(", ") || "none"}`,
        `  failed_checks: ${trace.failedChecks.join(", ") || "none"}`,
        `  agent_response: ${trace.responsePreview.slice(0, RESPONSE_PREVIEW_CHARS).replace(/\s+/g, " ")}`,
        `  latency_ms: ${trace.latencyMs} model: ${trace.model}`,
      ].join("\n");
    });

  return [
    "Diagnose the root cause of each failed trace below.",
    "",
    ...sections,
    "",
    'Return the STRICT JSON array now (one entry per trace, runId/taskId preserved exactly).',
  ].join("\n");
}

function isTaxonomyLabel(value: unknown): value is FailureTaxonomyLabel {
  return (
    typeof value === "string" &&
    (FAILURE_TAXONOMY as readonly string[]).includes(value)
  );
}

function snakeCase(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48) || "general_failure"
  );
}

export async function diagnoseFailuresWithLlm(
  tasks: StudyBenchmarkTask[],
  failedTraces: OptimizerTrace[]
): Promise<{ diagnoses: FailureDiagnosis[]; usedLlm: boolean } | null> {
  if (failedTraces.length === 0) return { diagnoses: [], usedLlm: false };
  if (!isOptimizerLlmAvailable()) return null;

  const prompt = buildDiagnosisPrompt(tasks, failedTraces);
  const result = await runOptimizerLlmCall({
    phase: "diagnose",
    purpose: `root-cause:${failedTraces.length}-traces`,
    system: DIAGNOSER_SYSTEM,
    prompt,
    temperature: 0.1,
    maxOutputTokens: 2500,
    timeoutMs: 60_000,
  });

  if (!result.ok) return null;

  const parsed = extractJsonFromLlmText(result.text);
  if (!Array.isArray(parsed)) return null;

  const byId = new Map(tasks.map((t) => [t.id, t]));
  const traceIds = new Set(failedTraces.map((t) => t.runId));
  const diagnoses: FailureDiagnosis[] = [];

  for (const item of parsed as Array<Record<string, unknown>>) {
    const runId = String(item.runId ?? "");
    if (!traceIds.has(runId)) continue;

    const trace = failedTraces.find((t) => t.runId === runId)!;

    diagnoses.push({
      runId,
      taskId: String(item.taskId ?? trace.taskId),
      taxonomyLabel: isTaxonomyLabel(item.taxonomyLabel)
        ? item.taxonomyLabel
        : "general_failure",
      pattern: snakeCase(String(item.pattern ?? "general_failure")),
      evidence: Array.isArray(item.evidence)
        ? item.evidence.slice(0, 3).map((e) => String(e).slice(0, 160))
        : trace.failedChecks.slice(0, 2),
      confidence:
        typeof item.confidence === "number"
          ? Math.max(0, Math.min(1, item.confidence))
          : 0.7,
      hypothesis: String(item.hypothesis ?? "").slice(0, 400) ||
        `Trace ${runId} failed checks: ${trace.failedChecks.join(", ")}`,
    });
  }

  // Any trace the LLM skipped gets the heuristic fallback so coverage is total.
  const covered = new Set(diagnoses.map((d) => d.runId));
  for (const trace of failedTraces) {
    if (covered.has(trace.runId)) continue;
    const task = byId.get(trace.taskId);
    if (!task) continue; // unknown task — cannot classify without benchmark context
    const fallback = classifyFailure(trace, task);
    if (fallback) diagnoses.push(fallback);
  }

  return { diagnoses, usedLlm: true };
}
