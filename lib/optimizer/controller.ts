import crypto from "node:crypto";
import {
  BENCHMARK_SPLIT_SIZES,
  getBenchmarkTasks,
  type BenchmarkSplit,
  type StudyBenchmarkTask,
} from "./benchmarks";
import { computeConfigHash, type AgentConfig } from "./config";
import { computeMetrics, type EvalMetrics } from "./evaluator";
import { analyzeFailures, groupFailurePatterns, type FailurePattern } from "./failures";
import { generateCandidates } from "./optimizer";
import { executeTask, type ExecutionMode } from "./runner";
import { isJudgeEnabled } from "./judge";
import { isOptimizerLlmAvailable } from "./llm";
import {
  ensureBaselineVersion,
  logExperimentEvent,
  promoteVersion,
  updateVersionMetrics,
  type AgentVersion,
} from "./store";
import { getOptimizerStorage, type MetaUsageSummary } from "./storage";
import { appendTrace, type OptimizerTrace } from "./traces";

export interface PromotionGate {
  minSuccessDelta: number;
  maxCategoryRegression: number;
  maxCostPerTaskUsd: number;
  maxMeanLatencyMs: number;
}

// Live LLM execution with tools averages multi-second latencies; the gate is
// calibrated for that reality instead of the old sub-second simulator.
export const DEFAULT_PROMOTION_GATE: PromotionGate = {
  minSuccessDelta: 0.05,
  maxCategoryRegression: 0.1,
  maxCostPerTaskUsd: 0.05,
  maxMeanLatencyMs: 60_000,
};

export function checkPromotionGate(
  gate: PromotionGate,
  baseline: EvalMetrics,
  candidate: EvalMetrics
): { passed: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const delta = candidate.successRate - baseline.successRate;

  if (delta < gate.minSuccessDelta) {
    reasons.push(
      `success delta ${delta >= 0 ? "+" : ""}${(delta * 100).toFixed(1)}% < required +${(gate.minSuccessDelta * 100).toFixed(1)}%`
    );
  }

  for (const [cat, rate] of Object.entries(candidate.byCategory)) {
    const baseRate = baseline.byCategory[cat as keyof typeof baseline.byCategory] ?? 0;
    const drop = baseRate - (rate ?? 0);
    if (drop > gate.maxCategoryRegression) {
      reasons.push(`category '${cat}' regressed by ${(drop * 100).toFixed(1)}%`);
    }
  }

  if (
    candidate.tasksEvaluated > 0 &&
    candidate.totalCostUsd / candidate.tasksEvaluated > gate.maxCostPerTaskUsd
  ) {
    reasons.push("cost per task exceeds limit");
  }

  if (candidate.meanLatencyMs > gate.maxMeanLatencyMs) {
    reasons.push("mean latency exceeds limit");
  }

  return { passed: reasons.length === 0, reasons };
}

export interface EvalResult {
  configHash: string;
  split: BenchmarkSplit;
  metrics: EvalMetrics;
  traces: OptimizerTrace[];
  /** How the evaluation ran end-to-end. */
  executionMode: "live" | "sim" | "mixed";
  simFallbackCount: number;
}

export function resolveExecutionMode(mode?: "live" | "sim" | "auto"): ExecutionMode {
  const requested = mode ?? (process.env.OPTIMIZER_EXECUTION_MODE as ExecutionMode) ?? "auto";
  if (requested === "live") return "live";
  if (requested === "sim") return "sim";
  return isOptimizerLlmAvailable() ? "live" : "sim";
}

export async function evaluateConfigOnSplit(params: {
  split: BenchmarkSplit;
  config: AgentConfig;
  versionId: string | null;
  persistTraces?: boolean;
  mode?: "live" | "sim" | "auto";
}): Promise<EvalResult> {
  const tasks = getBenchmarkTasks(params.split);
  const mode = resolveExecutionMode(params.mode);
  const judgeEnabled = mode === "live" && isJudgeEnabled();
  const traces: OptimizerTrace[] = [];

  // Isolated sandbox identity so benchmark tool side-effects never touch
  // real student data.
  const runnerContext = {
    userId: crypto.randomUUID(),
    runLabel: `${params.split}-${params.versionId ?? "draft"}`,
  };

  for (const task of tasks) {
    const trace = await executeTask({
      task,
      config: params.config,
      versionId: params.versionId,
      mode,
      runnerContext,
      judgeEnabled,
    });
    if (params.persistTraces !== false) {
      await appendTrace(trace);
    }
    traces.push(trace);
  }

  const metrics = computeMetrics(params.split, tasks, traces, { judgeEnabled });
  const executionMode: EvalResult["executionMode"] =
    traces.every((t) => t.executionMode === "live")
      ? "live"
      : traces.every((t) => t.executionMode === "sim")
        ? "sim"
        : "mixed";

  return {
    configHash: computeConfigHash(params.config),
    split: params.split,
    metrics,
    traces,
    executionMode,
    simFallbackCount: traces.filter((t) => t.simFallback).length,
  };
}

export interface IterationReport {
  iteration: number;
  baseVersion: string;
  baselineSuccess: number;
  candidatesTested: number;
  promotedVersion: string | null;
  promotedSuccess: number | null;
  targetPattern: string | null;
  stopReason: string | null;
}

export interface LoopRunResult {
  startedFromVersion: string;
  finalVersion: AgentVersion;
  iterations: IterationReport[];
  /** Agent-side totals across ALL benchmark executions (dev + held-out + unseen). */
  totalTokensUsed: number;
  totalCostUsd: number;
  /** Optimizer's own meta-LLM spend (diagnose/propose/judge) during this loop run. */
  optimizationOverhead: { totalTokens: number; costUsd: number };
  /** Agent + optimization overhead combined. */
  grandTotalCostUsd: number;
  stoppedReason: string;
  mode: ExecutionMode;
  judgeEnabled: boolean;
  failureMode: "llm_diagnoser" | "heuristic_fallback" | "none_needed";
  candidateMode: "llm" | "heuristic" | "none";
  splits: typeof BENCHMARK_SPLIT_SIZES;
}

function emptyMetaSummary(): MetaUsageSummary {
  return { calls: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0, byPhase: {} };
}

async function snapshotMetaUsage(): Promise<MetaUsageSummary> {
  try {
    return await getOptimizerStorage().getMetaUsageSummary();
  } catch {
    return emptyMetaSummary();
  }
}

export async function runAutonomousOptimizationLoop(options?: {
  maxIterations?: number;
  maxCandidatesPerIteration?: number;
  heldoutCheck?: boolean;
  unseenCheck?: boolean;
  heldoutRegressionLimit?: number;
  mode?: "live" | "sim" | "auto";
}): Promise<LoopRunResult> {
  const maxIterations = options?.maxIterations ?? 8;
  const maxCandidatesPerIteration = options?.maxCandidatesPerIteration ?? 3;
  const heldoutCheck = options?.heldoutCheck ?? true;
  const unseenCheck = options?.unseenCheck ?? true;
  const heldoutRegressionLimit = options?.heldoutRegressionLimit ?? 0.1;
  const mode = resolveExecutionMode(options?.mode);
  const metaUsageStart = await snapshotMetaUsage();

  let current = await ensureBaselineVersion();
  const startedFromVersion = current.versionId;

  let currentEval = await evaluateConfigOnSplit({
    split: "dev",
    config: current.config,
    versionId: current.versionId,
    persistTraces: true,
    mode,
  });
  await updateVersionMetrics(current.versionId, { devMetrics: currentEval.metrics });

  let heldoutBaselineMetrics: EvalMetrics | null = null;
  let unseenBaselineMetrics: EvalMetrics | null = null;
  const iterations: IterationReport[] = [];
  let totalTokensUsed = currentEval.metrics.totalTokens;
  let totalCostUsd = currentEval.metrics.totalCostUsd;
  let stoppedReason = "max_iterations_reached";
  let failureMode: LoopRunResult["failureMode"] = "none_needed";
  let candidateMode: LoopRunResult["candidateMode"] = "none";

  for (let i = 1; i <= maxIterations; i += 1) {
    const devTasks = getBenchmarkTasks("dev");
    const diagnoses = await analyzeFailures(devTasks, currentEval.traces, {
      allowLlm: mode === "live",
    });
    const patterns: FailurePattern[] = groupFailurePatterns(diagnoses);

    if (patterns.length === 0) {
      stoppedReason = "all_dev_tasks_passed";
      iterations.push({
        iteration: i,
        baseVersion: current.versionId,
        baselineSuccess: currentEval.metrics.successRate,
        candidatesTested: 0,
        promotedVersion: null,
        promotedSuccess: null,
        targetPattern: null,
        stopReason: stoppedReason,
      });
      break;
    }

    failureMode =
      mode === "live" && isOptimizerLlmAvailable() ? "llm_diagnoser" : "heuristic_fallback";

    const generation = await generateCandidates(
      current.config,
      current.versionId,
      patterns,
      diagnoses,
      maxCandidatesPerIteration,
      { allowLlm: mode === "live" }
    );
    const candidates = generation.candidates;
    candidateMode = generation.mode;

    if (candidates.length === 0) {
      stoppedReason = "no_valid_candidates";
      iterations.push({
        iteration: i,
        baseVersion: current.versionId,
        baselineSuccess: currentEval.metrics.successRate,
        candidatesTested: 0,
        promotedVersion: null,
        promotedSuccess: null,
        targetPattern: patterns[0]?.pattern ?? null,
        stopReason: stoppedReason,
      });
      break;
    }

    let best: { candidate: (typeof candidates)[number]; evalResult: EvalResult } | null = null;
    let tested = 0;

    for (const candidate of candidates) {
      const result = await evaluateConfigOnSplit({
        split: "dev",
        config: candidate.config,
        versionId: current.versionId,
        persistTraces: true,
        mode,
      });
      tested += 1;
      totalTokensUsed += result.metrics.totalTokens;
      totalCostUsd += result.metrics.totalCostUsd;

      const gate = checkPromotionGate(
        DEFAULT_PROMOTION_GATE,
        currentEval.metrics,
        result.metrics
      );

      await logExperimentEvent({
        event: "candidate_tested",
        iteration: i,
        baseVersion: current.versionId,
        candidateHash: candidate.configHash,
        targetPattern: candidate.targetPattern,
        strategyType: candidate.strategyType,
        successRate: result.metrics.successRate,
        gatePassed: gate.passed,
        gateReasons: gate.reasons,
        hypothesis: candidate.hypothesis,
        mode: generation.mode,
      });

      if (!gate.passed) {
        await logExperimentEvent({
          event: "candidate_rejected",
          iteration: i,
          candidateHash: candidate.configHash,
          targetPattern: candidate.targetPattern,
          gateReasons: gate.reasons,
        }).catch(() => undefined);
      }

      if (
        gate.passed &&
        (!best ||
          result.metrics.successRate > best.evalResult.metrics.successRate ||
          (result.metrics.successRate === best.evalResult.metrics.successRate &&
            result.metrics.totalCostUsd < best.evalResult.metrics.totalCostUsd))
      ) {
        best = { candidate, evalResult: result };
      }
    }

    if (!best) {
      stoppedReason = "no_candidate_passed_gate";
      iterations.push({
        iteration: i,
        baseVersion: current.versionId,
        baselineSuccess: currentEval.metrics.successRate,
        candidatesTested: tested,
        promotedVersion: null,
        promotedSuccess: null,
        targetPattern: patterns[0]?.pattern ?? null,
        stopReason: stoppedReason,
      });
      break;
    }

    let heldoutMetrics: EvalMetrics | null = null;
    if (heldoutCheck) {
      if (!heldoutBaselineMetrics) {
        const hb = await evaluateConfigOnSplit({
          split: "heldout",
          config: current.config,
          versionId: current.versionId,
          persistTraces: true,
          mode,
        });
        heldoutBaselineMetrics = hb.metrics;
        totalTokensUsed += hb.metrics.totalTokens;
        totalCostUsd += hb.metrics.totalCostUsd;
        await updateVersionMetrics(current.versionId, { heldoutMetrics: hb.metrics });
      }
      const hc = await evaluateConfigOnSplit({
        split: "heldout",
        config: best.candidate.config,
        versionId: current.versionId,
        persistTraces: true,
        mode,
      });
      heldoutMetrics = hc.metrics;
      totalTokensUsed += hc.metrics.totalTokens;
      totalCostUsd += hc.metrics.totalCostUsd;

      if (
        heldoutMetrics.successRate + heldoutRegressionLimit <
        heldoutBaselineMetrics.successRate
      ) {
        await logExperimentEvent({
          event: "heldout_rejected",
          iteration: i,
          candidateHash: best.candidate.configHash,
          heldoutSuccess: heldoutMetrics.successRate,
          baselineHeldout: heldoutBaselineMetrics.successRate,
        });
        stoppedReason = "heldout_regression";
        iterations.push({
          iteration: i,
          baseVersion: current.versionId,
          baselineSuccess: currentEval.metrics.successRate,
          candidatesTested: tested,
          promotedVersion: null,
          promotedSuccess: null,
          targetPattern: best.candidate.targetPattern,
          stopReason: stoppedReason,
        });
        break;
      }
    }

    let unseenMetrics: EvalMetrics | null = null;
    if (unseenCheck) {
      if (!unseenBaselineMetrics) {
        const ub = await evaluateConfigOnSplit({
          split: "unseen",
          config: current.config,
          versionId: current.versionId,
          persistTraces: true,
          mode,
        });
        unseenBaselineMetrics = ub.metrics;
        totalTokensUsed += ub.metrics.totalTokens;
        totalCostUsd += ub.metrics.totalCostUsd;
      }
      const uc = await evaluateConfigOnSplit({
        split: "unseen",
        config: best.candidate.config,
        versionId: current.versionId,
        persistTraces: true,
        mode,
      });
      unseenMetrics = uc.metrics;
      totalTokensUsed += uc.metrics.totalTokens;
      totalCostUsd += uc.metrics.totalCostUsd;

      // Unseen-domain regression BLOCKS promotion (same contract as held-out):
      // a candidate that only wins by overfitting dev patterns must not ship.
      if (
        uc.metrics.successRate + heldoutRegressionLimit <
        unseenBaselineMetrics.successRate
      ) {
        await logExperimentEvent({
          event: "unseen_regression",
          iteration: i,
          candidateHash: best.candidate.configHash,
          unseenSuccess: uc.metrics.successRate,
          baselineUnseen: unseenBaselineMetrics.successRate,
        }).catch(() => undefined);
        stoppedReason = "unseen_regression";
        iterations.push({
          iteration: i,
          baseVersion: current.versionId,
          baselineSuccess: currentEval.metrics.successRate,
          candidatesTested: tested,
          promotedVersion: null,
          promotedSuccess: null,
          targetPattern: best.candidate.targetPattern,
          stopReason: stoppedReason,
        });
        break;
      }
    }

    const prevSuccess = currentEval.metrics.successRate;
    const promoted = await promoteVersion({
      config: best.candidate.config,
      changeDescription: `Fix ${best.candidate.targetPattern}: ${best.candidate.hypothesis}`,
      devMetrics: best.evalResult.metrics,
      heldoutMetrics,
    });

    iterations.push({
      iteration: i,
      baseVersion: current.versionId,
      baselineSuccess: prevSuccess,
      candidatesTested: tested,
      promotedVersion: promoted.versionId,
      promotedSuccess: best.evalResult.metrics.successRate,
      targetPattern: best.candidate.targetPattern,
      stopReason: null,
    });

    current = promoted;
    currentEval = best.evalResult;
    if (heldoutMetrics) {
      heldoutBaselineMetrics = heldoutMetrics;
    }
    if (unseenMetrics) {
      unseenBaselineMetrics = unseenMetrics;
    }
  }

  // Optimization-overhead spend during THIS loop run (diagnose/propose/judge),
  // from the meta-usage ledger delta — agent cost above is separate.
  const metaUsageEnd = await snapshotMetaUsage();
  const optimizationOverhead = {
    totalTokens: Math.max(0, metaUsageEnd.totalTokens - metaUsageStart.totalTokens),
    costUsd: Number(
      Math.max(0, metaUsageEnd.costUsd - metaUsageStart.costUsd).toFixed(6)
    ),
  };

  return {
    startedFromVersion,
    finalVersion: current,
    iterations,
    totalTokensUsed,
    totalCostUsd: Number(totalCostUsd.toFixed(6)),
    optimizationOverhead,
    grandTotalCostUsd: Number((totalCostUsd + optimizationOverhead.costUsd).toFixed(6)),
    stoppedReason,
    mode,
    judgeEnabled: mode === "live" && isJudgeEnabled(),
    failureMode,
    candidateMode,
    splits: BENCHMARK_SPLIT_SIZES,
  };
}
