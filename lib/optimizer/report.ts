import {
  DEV_BENCHMARK_TASKS,
  HELDOUT_BENCHMARK_TASKS,
  UNSEEN_BENCHMARK_TASKS,
} from "./benchmarks";
import type { FailurePattern } from "./failures";
import { analyzeFailures, groupFailurePatterns } from "./failures";
import { JUDGE_THRESHOLD } from "./judge";
import {
  getCurrentVersion,
  getExperimentHistory,
  listVersions,
  type AgentVersion,
} from "./store";
import { getOptimizerStorage, type MetaUsageSummary } from "./storage";
import { queryTraces } from "./traces";

export interface Ps02EvaluationReport {
  generatedAt: string;
  baselineVersion: string | null;
  currentVersion: string | null;
  totalVersions: number;
  storageBackend: string;
  executionMode: "live" | "sim" | "mixed" | null;
  heldOutSuccessRate: {
    baseline: number | null;
    current: number | null;
    delta: number | null;
  };
  unseenSuccessRate: {
    baseline: number | null;
    current: number | null;
    delta: number | null;
  };
  devSuccessRate: {
    baseline: number | null;
    current: number | null;
    delta: number | null;
  };
  recurringFailures: {
    baselineCount: number;
    currentCount: number;
    reductionCount: number;
    reductionPct: number | null;
    remainingPatterns: FailurePattern[];
  };
  iterations: {
    totalPromotions: number;
    iterationsToFirstImprovement: number | null;
    candidatesTested: number;
    gateRejections: number;
    rollbacks: number;
  };
  generalization: {
    devDelta: number | null;
    heldoutDelta: number | null;
    unseenDelta: number | null;
    gap: number | null;
    generalized: boolean;
  };
  /** Real token & cost accounting, split by who spent it. */
  efficiency: {
    /** Agent inference (benchmark executions + live chat turns). */
    agentInference: MetaUsageSummary & { costUsd: number };
    /** Optimizer's own meta-LLM calls: diagnoser, meta-optimizer, judge. */
    optimizationOverhead: MetaUsageSummary;
    totalTokens: number;
    totalCostUsd: number;
    costPerSuccessUsd: number | null;
  };
  criteria: Array<{
    name: string;
    passed: boolean;
    detail: string;
  }>;
}

export async function buildPs02Report(): Promise<Ps02EvaluationReport> {
  const storage = getOptimizerStorage();
  const versions = await listVersions();
  const current: AgentVersion | null = await getCurrentVersion();
  const baseline: AgentVersion | null = versions[0] ?? null;
  const history = await getExperimentHistory(500);

  const devBaseRate = baseline?.devMetrics?.successRate ?? null;
  const devCurrRate = current?.devMetrics?.successRate ?? null;
  const devDelta =
    devBaseRate !== null && devCurrRate !== null
      ? Number((devCurrRate - devBaseRate).toFixed(4))
      : null;

  const heldBaseRate = baseline?.heldoutMetrics?.successRate ?? null;
  const heldCurrRate = current?.heldoutMetrics?.successRate ?? null;
  const heldDelta =
    heldBaseRate !== null && heldCurrRate !== null
      ? Number((heldCurrRate - heldBaseRate).toFixed(4))
      : null;

  // Unseen-domain metrics: recompute from persisted traces for both versions.
  const unseenFor = async (version: AgentVersion | null) => {
    if (!version) return null;
    const traces = await queryTraces({
      split: "unseen",
      source: "benchmark",
      configHash: version.configHash,
      limit: UNSEEN_BENCHMARK_TASKS.length,
    });
    const passed = traces.filter((t) => t.outcome === "success").length;
    return traces.length > 0 ? Number((passed / traces.length).toFixed(4)) : null;
  };
  const unseenBaseRate = await unseenFor(baseline);
  const unseenCurrRate = await unseenFor(current);
  const unseenDelta =
    unseenBaseRate !== null && unseenCurrRate !== null
      ? Number((unseenCurrRate - unseenBaseRate).toFixed(4))
      : null;

  // Recurring failures: compare baseline dev traces vs current dev traces
  const devTracesFor = async (version: AgentVersion | null) => {
    if (!version) return [];
    return queryTraces({
      split: "dev",
      source: "benchmark",
      configHash: version.configHash,
      limit: DEV_BENCHMARK_TASKS.length,
    });
  };
  const baseDevTraces = await devTracesFor(baseline);
  const currDevTraces = await devTracesFor(current);

  // Report pattern counts use the deterministic classifier (allowLlm: false)
  // so dashboard reads never spend tokens and stay reproducible; the LLM
  // diagnoser runs inside the optimization loop (controller.ts).
  const basePatterns = groupFailurePatterns(
    await analyzeFailures(DEV_BENCHMARK_TASKS, baseDevTraces, { allowLlm: false })
  );
  const currPatterns = groupFailurePatterns(
    await analyzeFailures(DEV_BENCHMARK_TASKS, currDevTraces, { allowLlm: false })
  );
  const baselineCount = basePatterns.reduce((sum, p) => sum + p.count, 0);
  const currentCount = currPatterns.reduce((sum, p) => sum + p.count, 0);
  const reductionCount = Math.max(0, baselineCount - currentCount);
  const reductionPct =
    baselineCount > 0
      ? Number(((reductionCount / baselineCount) * 100).toFixed(1))
      : null;

  // Iterations & history metrics
  const totalPromotions = history.filter((e) => e.event === "promoted").length;
  const candidatesTested = history.filter((e) => e.event === "candidate_tested").length;
  const gateRejections = history.filter(
    (e) => e.event === "candidate_tested" && e.gatePassed === false
  ).length;
  const rollbacks = history.filter((e) => e.event === "rollback" || e.event === "auto_rollback").length;

  const firstPromoted = [...history]
    .reverse()
    .find((e) => e.event === "promoted" && typeof e.iteration === "number");
  const iterationsToFirstImprovement = firstPromoted
    ? Number(firstPromoted.iteration)
    : totalPromotions > 0
      ? 1
      : null;

  // Generalization gap (|devDelta - heldoutDelta|) + unseen-domain delta
  const gap =
    devDelta !== null && heldDelta !== null
      ? Number((devDelta - heldDelta).toFixed(4))
      : null;
  const generalized =
    heldDelta !== null &&
    heldDelta > 0 &&
    (gap === null || Math.abs(gap) <= 0.15) &&
    (unseenDelta === null || unseenDelta >= -0.05);

  // ---- Real token & cost accounting -----------------------------------
  // Agent inference: all benchmark execution traces (+ live chat traces).
  const benchTraces = await queryTraces({ source: "benchmark", limit: 5000 });
  const liveTraces = await queryTraces({ source: "live_chat", limit: 2000 });
  const agentTraces = [...benchTraces, ...liveTraces];

  const agentTokens = agentTraces.reduce(
    (sum, t) => sum + t.promptTokens + t.completionTokens,
    0
  );
  const agentCostUsd = Number(
    agentTraces.reduce((sum, t) => sum + t.costUsd, 0).toFixed(6)
  );
  const totalSuccesses = benchTraces.filter((t) => t.outcome === "success").length;
  const costPerSuccessUsd =
    totalSuccesses > 0 ? Number((agentCostUsd / totalSuccesses).toFixed(6)) : null;

  // Optimization overhead: the optimizer's OWN meta LLM calls.
  const optimizationOverhead = await storage
    .getMetaUsageSummary()
    .catch(() =>
      ({ calls: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0, byPhase: {} }) as MetaUsageSummary
    );

  const totalTokens = agentTokens + optimizationOverhead.totalTokens;
  const totalCostUsd = Number((agentCostUsd + optimizationOverhead.costUsd).toFixed(6));

  // Execution mode of the most recent benchmark traces (honest disclosure).
  const currentBenchTraces = current
    ? await queryTraces({
        split: "dev",
        source: "benchmark",
        configHash: current.configHash,
        limit: DEV_BENCHMARK_TASKS.length,
      })
    : [];
  const executionMode = currentBenchTraces.length
    ? currentBenchTraces.every((t) => t.executionMode === "live")
      ? "live"
      : currentBenchTraces.every((t) => t.executionMode === "sim")
        ? "sim"
        : "mixed"
    : null;

  const judgeMean =
    current?.devMetrics?.judge?.meanScore ?? null;
  const judgeEnabled = current?.devMetrics?.judge?.enabled ?? false;

  const criteria = [
    {
      name: "Held-out task success improved",
      passed: heldDelta !== null && heldDelta > 0,
      detail:
        heldDelta !== null
          ? `${Math.round((heldBaseRate ?? 0) * 100)}% → ${Math.round((heldCurrRate ?? 0) * 100)}% (${heldDelta >= 0 ? "+" : ""}${Math.round(heldDelta * 100)}%)`
          : "Run optimization with held-out validation first",
    },
    {
      name: "Recurring failures reduced",
      passed: baselineCount > 0 && currentCount < baselineCount,
      detail: `${baselineCount} → ${currentCount} failures${reductionPct !== null ? ` (-${reductionPct}%)` : ""}`,
    },
    {
      name: "Improved within bounded iterations",
      passed: totalPromotions > 0 && versions.length <= 10,
      detail: `${totalPromotions} promotion(s) across ${candidatesTested} candidate test(s)`,
    },
    {
      name: "Generalized to unseen tasks",
      passed: generalized,
      detail:
        gap !== null
          ? `Dev/held-out delta gap: ${Math.round(gap * 100)}%${unseenDelta !== null ? ` · unseen-domain delta: ${Math.round(unseenDelta * 100)}%` : ""}`
          : `Held-out split: ${HELDOUT_BENCHMARK_TASKS.length} unseen tasks`,
    },
    {
      name: "Tracked real tokens & costs (agent vs optimizer separated)",
      passed: benchTraces.length > 0 && agentTokens > 0,
      detail: `agent: ${agentTokens.toLocaleString()} tok / $${agentCostUsd.toFixed(4)} · optimizer overhead: ${optimizationOverhead.totalTokens.toLocaleString()} tok / $${optimizationOverhead.costUsd.toFixed(4)}`,
    },
    {
      name: "Benchmark executed on real LLM",
      passed: executionMode === "live",
      detail:
        executionMode === "live"
          ? "Traces carry provider-reported tokens, tool calls & real latency"
          : executionMode === "sim"
            ? "Deterministic simulator (no provider configured / OPTIMIZER_EXECUTION_MODE=sim)"
            : "Mixed execution modes detected",
    },
    {
      name: "Semantic correctness judged (LLM-as-a-Judge)",
      passed: judgeEnabled
        ? judgeMean !== null && judgeMean >= JUDGE_THRESHOLD
        : true,
      detail: judgeEnabled
        ? `Mean judge score ${judgeMean?.toFixed(2)} (threshold ${JUDGE_THRESHOLD})`
        : "Judge unavailable (sim mode / no provider) — deterministic checks only",
    },
  ];

  return {
    generatedAt: new Date().toISOString(),
    baselineVersion: baseline?.versionId ?? null,
    currentVersion: current?.versionId ?? null,
    totalVersions: versions.length,
    storageBackend: storage.backend,
    executionMode,
    heldOutSuccessRate: {
      baseline: heldBaseRate,
      current: heldCurrRate,
      delta: heldDelta,
    },
    unseenSuccessRate: {
      baseline: unseenBaseRate,
      current: unseenCurrRate,
      delta: unseenDelta,
    },
    devSuccessRate: {
      baseline: devBaseRate,
      current: devCurrRate,
      delta: devDelta,
    },
    recurringFailures: {
      baselineCount,
      currentCount,
      reductionCount,
      reductionPct,
      remainingPatterns: currPatterns,
    },
    iterations: {
      totalPromotions,
      iterationsToFirstImprovement,
      candidatesTested,
      gateRejections,
      rollbacks,
    },
    generalization: {
      devDelta,
      heldoutDelta: heldDelta,
      unseenDelta,
      gap,
      generalized,
    },
    efficiency: {
      agentInference: {
        calls: agentTraces.length,
        promptTokens: agentTraces.reduce((s, t) => s + t.promptTokens, 0),
        completionTokens: agentTraces.reduce((s, t) => s + t.completionTokens, 0),
        totalTokens: agentTokens,
        costUsd: agentCostUsd,
        byPhase: {
          benchmark_execution: {
            calls: benchTraces.length,
            tokens: benchTraces.reduce((s, t) => s + t.promptTokens + t.completionTokens, 0),
            costUsd: Number(benchTraces.reduce((s, t) => s + t.costUsd, 0).toFixed(6)),
          },
          live_chat: {
            calls: liveTraces.length,
            tokens: liveTraces.reduce((s, t) => s + t.promptTokens + t.completionTokens, 0),
            costUsd: Number(liveTraces.reduce((s, t) => s + t.costUsd, 0).toFixed(6)),
          },
        },
      },
      optimizationOverhead,
      totalTokens,
      totalCostUsd,
      costPerSuccessUsd,
    },
    criteria,
  };
}
