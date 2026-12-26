import type { StudyRoleId } from "@/lib/ai/prompts";
import type { BenchmarkSplit, StudyBenchmarkTask } from "./benchmarks";
import type { OptimizerTrace } from "./traces";

export interface EvalMetrics {
  split: BenchmarkSplit;
  tasksEvaluated: number;
  tasksPassed: number;
  successRate: number;
  byCategory: Partial<Record<StudyRoleId, number>>;
  totalTokens: number;
  totalCostUsd: number;
  costPerSuccessUsd: number | null;
  meanLatencyMs: number;
  /** LLM-as-a-Judge semantic gate (live mode) — null mean when judge unavailable. */
  judge?: {
    enabled: boolean;
    scoredCount: number;
    meanScore: number | null;
    passRate: number | null;
  };
  /** How the traces were produced. */
  executionMode?: "live" | "sim" | "mixed";
  /** Count of live tasks that degraded to the deterministic simulator. */
  simFallbackCount?: number;
}

export interface TaskEvaluationOutcome {
  passed: boolean;
  passedChecks: number;
  totalChecks: number;
  failedChecks: string[];
}

/**
 * Deterministic check evaluator for BrutalStudy benchmark tasks.
 * Checks required tool calls and required pedagogical/structural signals.
 * Never modifiable by the optimizer.
 */
export function scoreTaskTrace(
  task: StudyBenchmarkTask,
  toolNamesCalled: string[],
  signalsPresent: string[]
): TaskEvaluationOutcome {
  const calledSet = new Set(toolNamesCalled);
  const signalSet = new Set(signalsPresent);
  const failedChecks: string[] = [];

  let totalChecks = 0;
  let passedChecks = 0;

  for (const requiredTool of task.requiredTools) {
    totalChecks += 1;
    if (calledSet.has(requiredTool)) {
      passedChecks += 1;
    } else {
      failedChecks.push(`missing_tool:${requiredTool}`);
    }
  }

  for (const signal of task.requiredSignals) {
    totalChecks += 1;
    if (signalSet.has(signal)) {
      passedChecks += 1;
    } else {
      failedChecks.push(`missing_signal:${signal}`);
    }
  }

  return {
    passed: totalChecks > 0 && failedChecks.length === 0,
    passedChecks,
    totalChecks,
    failedChecks,
  };
}

export function computeMetrics(
  split: BenchmarkSplit,
  tasks: StudyBenchmarkTask[],
  traces: OptimizerTrace[],
  options?: {
    judgeEnabled?: boolean;
  }
): EvalMetrics {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const catScores = new Map<StudyRoleId, boolean[]>();

  let tasksPassed = 0;
  let totalTokens = 0;
  let totalCostUsd = 0;
  let totalLatencyMs = 0;
  let judgeScoredCount = 0;
  let judgeScoreSum = 0;
  let judgePassedCount = 0;
  let liveCount = 0;
  let simCount = 0;
  let simFallbackCount = 0;

  for (const trace of traces) {
    const passed = trace.outcome === "success";
    if (passed) tasksPassed += 1;
    totalTokens += trace.promptTokens + trace.completionTokens;
    totalCostUsd += trace.costUsd;
    totalLatencyMs += trace.latencyMs;

    if (trace.judgeVerdict) {
      judgeScoredCount += 1;
      judgeScoreSum += trace.judgeVerdict.score;
      if (trace.judgeVerdict.score >= trace.judgeVerdict.threshold) judgePassedCount += 1;
    }
    if (trace.executionMode === "live") liveCount += 1;
    else simCount += 1;
    if (trace.simFallback) simFallbackCount += 1;

    const task = byId.get(trace.taskId);
    if (task) {
      const list = catScores.get(task.category) ?? [];
      list.push(passed);
      catScores.set(task.category, list);
    }
  }

  const byCategory: Partial<Record<StudyRoleId, number>> = {};
  for (const [cat, results] of catScores.entries()) {
    byCategory[cat] = Number(
      (results.filter(Boolean).length / results.length).toFixed(4)
    );
  }

  const count = traces.length;
  const judgeEnabled = options?.judgeEnabled ?? false;
  return {
    split,
    tasksEvaluated: count,
    tasksPassed,
    successRate: count > 0 ? Number((tasksPassed / count).toFixed(4)) : 0,
    byCategory,
    totalTokens,
    totalCostUsd: Number(totalCostUsd.toFixed(6)),
    costPerSuccessUsd:
      tasksPassed > 0 ? Number((totalCostUsd / tasksPassed).toFixed(6)) : null,
    meanLatencyMs: count > 0 ? Math.round(totalLatencyMs / count) : 0,
    judge: judgeEnabled
      ? {
          enabled: true,
          scoredCount: judgeScoredCount,
          meanScore: judgeScoredCount > 0 ? Number((judgeScoreSum / judgeScoredCount).toFixed(3)) : null,
          passRate: judgeScoredCount > 0 ? Number((judgePassedCount / judgeScoredCount).toFixed(4)) : null,
        }
      : { enabled: false, scoredCount: 0, meanScore: null, passRate: null },
    executionMode:
      count === 0
        ? undefined
        : liveCount > 0 && simCount === 0
          ? "live"
          : simCount > 0 && liveCount === 0
            ? "sim"
            : "mixed",
    simFallbackCount,
  };
}
