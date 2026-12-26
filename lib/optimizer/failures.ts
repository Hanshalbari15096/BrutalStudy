import type { StudyBenchmarkTask } from "./benchmarks";
import type { OptimizerTrace } from "./traces";
import { diagnoseFailuresWithLlm } from "./diagnoser";
import {
  FAILURE_TAXONOMY,
  type FailureDiagnosis,
  type FailurePattern,
  type FailureTaxonomyLabel,
} from "./failureTaxonomy";

export { FAILURE_TAXONOMY };
export type { FailureDiagnosis, FailurePattern, FailureTaxonomyLabel };

export function classifyFailure(
  trace: OptimizerTrace,
  task: StudyBenchmarkTask
): FailureDiagnosis | null {
  // Deterministic heuristic classifier — now the OFFLINE FALLBACK path only.
  // The primary path is the LLM diagnoser (see analyzeFailures / diagnoser.ts),
  // which inspects raw failed traces and produces structured root causes over
  // the open taxonomy without hardcoding failedChecks-string mappings.
  if (trace.outcome === "success") return null;

  const base = { runId: trace.runId, taskId: trace.taskId };
  const failed = trace.failedChecks;

  if (trace.outcome === "timeout" || trace.terminationReason === "timeout") {
    return {
      ...base,
      taxonomyLabel: "timeout_or_resource_limit",
      pattern: "timeout",
      evidence: [`terminationReason=${trace.terminationReason}`],
      confidence: 0.9,
      hypothesis: "The run exceeded its latency or step budget.",
    };
  }

  if (failed.some((f) => f === "missing_tool:save_memory_fact" || f === "missing_signal:memory_bridge")) {
    return {
      ...base,
      taxonomyLabel: "missing_memory_grounding",
      pattern: "no_memory_grounding",
      evidence: failed.filter((f) => f.includes("memory")),
      confidence: 0.88,
      hypothesis:
        "The agent resolved the doubt without consulting prior misconceptions or logging new facts via save_memory_fact.",
    };
  }

  if (failed.some((f) => f === "missing_signal:verification_check")) {
    return {
      ...base,
      taxonomyLabel: "missing_verification",
      pattern: "no_verification_check",
      evidence: ["missing 10-second verification / self-check question"],
      confidence: 0.9,
      hypothesis:
        "The agent ended the turn without verifying understanding via a quick micro-check.",
    };
  }

  if (failed.some((f) => f === "missing_tool:create_study_plan" || f === "missing_signal:structured_steps" || f === "missing_signal:pomodoro_blocks")) {
    return {
      ...base,
      taxonomyLabel: "poor_planning_or_incomplete_execution",
      pattern: "missing_planning",
      evidence: failed.filter(
        (f) => f.includes("study_plan") || f.includes("steps") || f.includes("pomodoro")
      ),
      confidence: 0.85,
      hypothesis:
        "The agent skipped explicit multi-step planning or atomic Pomodoro decomposition.",
    };
  }

  if (failed.some((f) => f === "missing_tool:schedule_revision_card" || f === "missing_signal:active_recall_question")) {
    return {
      ...base,
      taxonomyLabel: "passive_dump_instead_of_recall",
      pattern: "passive_revision",
      evidence: failed.filter((f) => f.includes("revision") || f.includes("active_recall")),
      confidence: 0.86,
      hypothesis:
        "In revision mode, the agent dumped explanations instead of testing recall first and scheduling an SM-2 card.",
    };
  }

  if (failed.some((f) => f === "missing_tool:submit_grade_report" || f === "missing_signal:rubric_evidence" || f === "missing_signal:actionable_fix")) {
    return {
      ...base,
      taxonomyLabel: "failed_to_use_rubric",
      pattern: "missing_rubric_report",
      evidence: failed.filter(
        (f) => f.includes("grade") || f.includes("rubric") || f.includes("actionable")
      ),
      confidence: 0.88,
      hypothesis:
        "The grader did not enforce an explicit weighted rubric with quoted evidence or failed to persist submit_grade_report.",
    };
  }

  if (failed.some((f) => f === "missing_tool:generate_jugaad_cheatsheet" || f === "missing_signal:triage_tiers" || f === "missing_signal:mnemonic_hook")) {
    return {
      ...base,
      taxonomyLabel: "missing_exam_triage",
      pattern: "missing_jugaad_triage",
      evidence: failed.filter(
        (f) => f.includes("jugaad") || f.includes("triage") || f.includes("mnemonic")
      ),
      confidence: 0.85,
      hypothesis:
        "Exam-day mode missed Tier 1/Skip triage, mnemonics, or generate_jugaad_cheatsheet.",
    };
  }

  if (failed.some((f) => f === "missing_signal:latex_math")) {
    return {
      ...base,
      taxonomyLabel: "formatting_or_latex_error",
      pattern: "missing_latex_formatting",
      evidence: [`task ${task.id} expected LaTeX math ($...$)`],
      confidence: 0.8,
      hypothesis: "Mathematical formulas were written as plain text instead of LaTeX.",
    };
  }

  return {
    ...base,
    taxonomyLabel: "general_failure",
    pattern: "general_failure",
    evidence: failed.length ? failed : [`passed ${trace.passedChecks}/${trace.totalChecks}`],
    confidence: 0.5,
    hypothesis: "Output missed one or more benchmark checks.",
  };
}

/**
 * Analyzes failed traces and returns structured diagnoses.
 *
 * Flaw-2 fix: LLM diagnoser is the primary path — it inspects raw failed
 * traces (prompt, tool calls, output, failed checks) and returns structured
 * root causes. Falls back to the deterministic heuristic classifier only
 * when no provider is configured, the caller forced sim mode, or the
 * diagnoser call fails.
 */
export async function analyzeFailures(
  tasks: StudyBenchmarkTask[],
  traces: OptimizerTrace[],
  options?: { allowLlm?: boolean }
): Promise<FailureDiagnosis[]> {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const failedTraces = traces.filter((t) => t.outcome !== "success");

  if (failedTraces.length === 0) return [];

  if (options?.allowLlm !== false) {
    try {
      const llmResult = await diagnoseFailuresWithLlm(tasks, failedTraces);
      if (llmResult) return llmResult.diagnoses;
    } catch {
      // fall through to heuristics
    }
  }

  const diagnoses: FailureDiagnosis[] = [];
  for (const trace of traces) {
    const task = byId.get(trace.taskId);
    if (!task) continue;
    const diagnosis = classifyFailure(trace, task);
    if (diagnosis) diagnoses.push(diagnosis);
  }

  return diagnoses;
}

export function groupFailurePatterns(
  diagnoses: FailureDiagnosis[]
): FailurePattern[] {
  const map = new Map<string, { label: FailureTaxonomyLabel; items: FailureDiagnosis[] }>();

  for (const d of diagnoses) {
    const key = `${d.pattern}::${d.taxonomyLabel}`;
    const entry = map.get(key) ?? { label: d.taxonomyLabel, items: [] };
    entry.items.push(d);
    map.set(key, entry);
  }

  const patterns: FailurePattern[] = [];
  for (const [key, { label, items }] of map.entries()) {
    const pattern = key.split("::")[0];
    patterns.push({
      pattern,
      taxonomyLabel: label,
      count: items.length,
      taskIds: Array.from(new Set(items.map((i) => i.taskId))).sort(),
      exampleRunIds: items.slice(0, 3).map((i) => i.runId),
    });
  }

  return patterns.sort((a, b) => b.count - a.count || a.pattern.localeCompare(b.pattern));
}
