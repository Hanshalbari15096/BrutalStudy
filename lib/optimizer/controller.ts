import crypto from "node:crypto";
import { getBenchmarkTasks, type BenchmarkSplit, type StudyBenchmarkTask } from "./benchmarks";
import { computeConfigHash, type AgentConfig } from "./config";
import { computeMetrics, scoreTaskTrace, type EvalMetrics } from "./evaluator";
import { analyzeFailures, groupFailurePatterns } from "./failures";
import { generateCandidates } from "./optimizer";
import {
  ensureBaselineVersion,
  logExperimentEvent,
  promoteVersion,
  updateVersionMetrics,
  type AgentVersion,
} from "./store";
import { appendTrace, type OptimizerTrace, type TraceToolCall } from "./traces";

export interface PromotionGate {
  minSuccessDelta: number;
  maxCategoryRegression: number;
  maxCostPerTaskUsd: number;
  maxMeanLatencyMs: number;
}

export const DEFAULT_PROMOTION_GATE: PromotionGate = {
  minSuccessDelta: 0.05,
  maxCategoryRegression: 0.1,
  maxCostPerTaskUsd: 0.05,
  maxMeanLatencyMs: 15_000,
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

/**
 * Deterministic simulated backend for fast, zero-cost, reproducible evaluation.
 * Mirrors how `AgentConfig` settings change the agent's real study behavior.
 */
function simulateTaskExecution(
  task: StudyBenchmarkTask,
  config: AgentConfig,
  versionId: string | null
): OptimizerTrace {
  const toolCalls: TraceToolCall[] = [];
  const signals: string[] = [];

  const wf = config.workflow;
  const promptLower = config.promptTemplate.toLowerCase();
  const roleRules = (config.roleAdditions[task.category] ?? []).join(" ").toLowerCase();

  const hasMemoryRule =
    wf.useMemoryRecall ||
    config.tools.priority[0] === "save_memory_fact" ||
    roleRules.includes("save_memory_fact");
  const hasVerificationRule =
    wf.useVerificationCheck || promptLower.includes("10-second") || promptLower.includes("verification");
  const hasPlanningRule = wf.planningSteps >= 1;
  const hasLatexRule =
    promptLower.includes("latex") || roleRules.includes("latex");
  const hasActiveRecallRule =
    wf.activeRecallFirst || roleRules.includes("active-recall");
  const hasRubricRule =
    wf.rubricEnforced || roleRules.includes("submit_grade_report");
  const hasJugaadRule =
    promptLower.includes("tier 1") || roleRules.includes("generate_jugaad_cheatsheet");

  // Decide which tools & signals the agent emits based on its AgentConfig
  if (task.category === "doubt_solver") {
    if (hasMemoryRule) {
      toolCalls.push({ name: "save_memory_fact", attempt: 0, succeeded: true });
      signals.push("memory_bridge");
    }
    if (hasLatexRule) signals.push("latex_math");
    if (hasVerificationRule) signals.push("verification_check");
  } else if (task.category === "study_planner") {
    if (hasPlanningRule) {
      toolCalls.push({ name: "create_study_plan", attempt: 0, succeeded: true });
      signals.push("structured_steps", "pomodoro_blocks");
    }
  } else if (task.category === "revision_coach") {
    if (hasActiveRecallRule) {
      toolCalls.push({ name: "schedule_revision_card", attempt: 0, succeeded: true });
      signals.push("active_recall_question");
      if (hasMemoryRule) signals.push("memory_bridge");
    }
  } else if (task.category === "assignment_grader") {
    if (hasRubricRule) {
      toolCalls.push({ name: "submit_grade_report", attempt: 0, succeeded: true });
      signals.push("rubric_evidence", "actionable_fix");
    }
  } else if (task.category === "explainer") {
    if (hasPlanningRule) signals.push("structured_steps");
    if (hasLatexRule) signals.push("latex_math");
    if (hasVerificationRule) signals.push("verification_check");
  } else if (task.category === "jugaad_mode") {
    if (hasJugaadRule) {
      toolCalls.push({ name: "generate_jugaad_cheatsheet", attempt: 0, succeeded: true });
      signals.push("triage_tiers", "mnemonic_hook");
    }
  }

  const calledNames = toolCalls.map((c) => c.name);
  const outcome = scoreTaskTrace(task, calledNames, signals);

  const intermediateOutputs: string[] = [];
  if (hasPlanningRule) {
    intermediateOutputs.push(
      `plan: decomposed ${task.category} task into ${wf.planningSteps} structured step(s)`
    );
  }
  if (toolCalls.length > 0) {
    intermediateOutputs.push(
      `tools: invoked ${toolCalls.map((t) => t.name).join(", ")}`
    );
  }
  if (hasVerificationRule) {
    intermediateOutputs.push(
      "verify: appended 10-second verification / self-check prompt"
    );
  }
  if (!outcome.passed) {
    intermediateOutputs.push(
      `eval_failed: missing ${outcome.failedChecks.join(", ")}`
    );
  }

  const promptTokens = 280 + Math.round(config.promptTemplate.length * 0.4) + (hasPlanningRule ? 60 : 0);
  const completionTokens = outcome.passed ? 260 : 180;
  const costUsd = Number(
    (((promptTokens + completionTokens) / 1000) * config.pricePer1kTokensUsd).toFixed(6)
  );
  const latencyMs = 340 + toolCalls.length * 90 + (hasPlanningRule ? 120 : 0);

  return {
    runId: `run-${crypto.randomBytes(4).toString("hex")}`,
    taskId: task.id,
    split: task.split,
    source: "benchmark",
    category: task.category,
    configHash: computeConfigHash(config),
    versionId,
    model: config.model,
    toolCalls,
    intermediateOutputs,
    signalsPresent: signals,
    responsePreview: outcome.passed
      ? `[PASS] Satisfied all ${outcome.totalChecks} checks for ${task.category}.`
      : `[FAIL] Missing: ${outcome.failedChecks.join(", ")}`,
    outcome: outcome.passed ? "success" : "failed",
    passedChecks: outcome.passedChecks,
    totalChecks: outcome.totalChecks,
    failedChecks: outcome.failedChecks,
    promptTokens,
    completionTokens,
    costUsd,
    latencyMs,
    terminationReason: outcome.passed ? "all_checks_passed" : "checks_failed",
    createdAt: new Date().toISOString(),
  };
}

export interface EvalResult {
  configHash: string;
  split: BenchmarkSplit;
  metrics: EvalMetrics;
  traces: OptimizerTrace[];
}

export function evaluateConfigOnSplit(params: {
  split: BenchmarkSplit;
  config: AgentConfig;
  versionId: string | null;
  persistTraces?: boolean;
}): EvalResult {
  const tasks = getBenchmarkTasks(params.split);
  const traces: OptimizerTrace[] = [];

  for (const task of tasks) {
    const trace = simulateTaskExecution(task, params.config, params.versionId);
    if (params.persistTraces !== false) {
      appendTrace(trace);
    }
    traces.push(trace);
  }

  return {
    configHash: computeConfigHash(params.config),
    split: params.split,
    metrics: computeMetrics(params.split, tasks, traces),
    traces,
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
  totalTokensUsed: number;
  totalCostUsd: number;
  stoppedReason: string;
}

export function runAutonomousOptimizationLoop(options?: {
  maxIterations?: number;
  maxCandidatesPerIteration?: number;
  heldoutCheck?: boolean;
  heldoutRegressionLimit?: number;
}): LoopRunResult {
  const maxIterations = options?.maxIterations ?? 8;
  const maxCandidatesPerIteration = options?.maxCandidatesPerIteration ?? 3;
  const heldoutCheck = options?.heldoutCheck ?? true;
  const heldoutRegressionLimit = options?.heldoutRegressionLimit ?? 0.1;

  let current = ensureBaselineVersion();
  const startedFromVersion = current.versionId;

  let currentEval = evaluateConfigOnSplit({
    split: "dev",
    config: current.config,
    versionId: current.versionId,
    persistTraces: true,
  });
  updateVersionMetrics(current.versionId, { devMetrics: currentEval.metrics });

  let heldoutBaselineMetrics: EvalMetrics | null = null;
  const iterations: IterationReport[] = [];
  let totalTokensUsed = currentEval.metrics.totalTokens;
  let totalCostUsd = currentEval.metrics.totalCostUsd;
  let stoppedReason = "max_iterations_reached";

  for (let i = 1; i <= maxIterations; i += 1) {
    const devTasks = getBenchmarkTasks("dev");
    const diagnoses = analyzeFailures(devTasks, currentEval.traces);
    const patterns = groupFailurePatterns(diagnoses);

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

    const candidates = generateCandidates(
      current.config,
      current.versionId,
      patterns,
      maxCandidatesPerIteration
    );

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
      const result = evaluateConfigOnSplit({
        split: "dev",
        config: candidate.config,
        versionId: current.versionId,
        persistTraces: true,
      });
      tested += 1;
      totalTokensUsed += result.metrics.totalTokens;
      totalCostUsd += result.metrics.totalCostUsd;

      const gate = checkPromotionGate(
        DEFAULT_PROMOTION_GATE,
        currentEval.metrics,
        result.metrics
      );

      logExperimentEvent({
        event: "candidate_tested",
        iteration: i,
        baseVersion: current.versionId,
        candidateHash: candidate.configHash,
        targetPattern: candidate.targetPattern,
        successRate: result.metrics.successRate,
        gatePassed: gate.passed,
        gateReasons: gate.reasons,
        hypothesis: candidate.hypothesis,
      });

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
        const hb = evaluateConfigOnSplit({
          split: "heldout",
          config: current.config,
          versionId: current.versionId,
          persistTraces: true,
        });
        heldoutBaselineMetrics = hb.metrics;
        updateVersionMetrics(current.versionId, { heldoutMetrics: hb.metrics });
      }
      const hc = evaluateConfigOnSplit({
        split: "heldout",
        config: best.candidate.config,
        versionId: current.versionId,
        persistTraces: true,
      });
      heldoutMetrics = hc.metrics;

      if (
        heldoutMetrics.successRate + heldoutRegressionLimit <
        heldoutBaselineMetrics.successRate
      ) {
        logExperimentEvent({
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

    const prevSuccess = currentEval.metrics.successRate;
    const promoted = promoteVersion({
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
  }

  return {
    startedFromVersion,
    finalVersion: current,
    iterations,
    totalTokensUsed,
    totalCostUsd: Number(totalCostUsd.toFixed(6)),
    stoppedReason,
  };
}
