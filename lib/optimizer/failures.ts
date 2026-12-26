import type { StudyBenchmarkTask } from "./benchmarks";
import type { OptimizerTrace } from "./traces";
import { diagnoseFailuresWithLlm } from "./diagnoser";
import { classifyFailure } from "./failureTaxonomy";
import {
  FAILURE_TAXONOMY,
  type FailureDiagnosis,
  type FailurePattern,
  type FailureTaxonomyLabel,
} from "./failureTaxonomy";

export { FAILURE_TAXONOMY };
export type { FailureDiagnosis, FailurePattern, FailureTaxonomyLabel };

// classifyFailure moved to failureTaxonomy.ts (breaks the diagnoser.ts <-> failures.ts
// import cycle); re-exported here for backward compatibility.
export { classifyFailure } from "./failureTaxonomy";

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
