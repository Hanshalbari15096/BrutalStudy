import { DEV_BENCHMARK_TASKS, HELDOUT_BENCHMARK_TASKS } from "./benchmarks";
import type { FailurePattern } from "./failures";
import { analyzeFailures, groupFailurePatterns } from "./failures";
import {
  getCurrentVersion,
  getExperimentHistory,
  listVersions,
  type AgentVersion,
} from "./store";
import { loadAllTraces } from "./traces";

export interface Ps02EvaluationReport {
  generatedAt: string;
  baselineVersion: string | null;
  currentVersion: string | null;
  totalVersions: number;
  heldOutSuccessRate: {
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
    gap: number | null;
    generalized: boolean;
  };
  efficiency: {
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

export function buildPs02Report(): Ps02EvaluationReport {
  const versions = listVersions();
  const current: AgentVersion | null = getCurrentVersion();
  const baseline: AgentVersion | null = versions[0] ?? null;
  const allTraces = loadAllTraces();
  const history = getExperimentHistory(500);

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

  // Recurring failures: compare baseline dev traces vs current dev traces
  const baseDevTraces = baseline
    ? allTraces
        .filter(
          (t) =>
            t.split === "dev" &&
            t.source === "benchmark" &&
            t.configHash === baseline.configHash
        )
        .slice(-DEV_BENCHMARK_TASKS.length)
    : [];
  const currDevTraces = current
    ? allTraces
        .filter(
          (t) =>
            t.split === "dev" &&
            t.source === "benchmark" &&
            t.configHash === current.configHash
        )
        .slice(-DEV_BENCHMARK_TASKS.length)
    : [];

  const basePatterns = groupFailurePatterns(
    analyzeFailures(DEV_BENCHMARK_TASKS, baseDevTraces)
  );
  const currPatterns = groupFailurePatterns(
    analyzeFailures(DEV_BENCHMARK_TASKS, currDevTraces)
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
  const rollbacks = history.filter((e) => e.event === "rollback").length;

  const firstPromoted = [...history]
    .reverse()
    .find((e) => e.event === "promoted" && typeof e.iteration === "number");
  const iterationsToFirstImprovement = firstPromoted
    ? Number(firstPromoted.iteration)
    : totalPromotions > 0
      ? 1
      : null;

  // Generalization gap (|devDelta - heldoutDelta|)
  const gap =
    devDelta !== null && heldDelta !== null
      ? Number((devDelta - heldDelta).toFixed(4))
      : null;
  const generalized =
    heldDelta !== null && heldDelta > 0 && (gap === null || Math.abs(gap) <= 0.15);

  // Token & cost totals across benchmark optimization runs
  const benchTraces = allTraces.filter((t) => t.source === "benchmark");
  const totalTokens = benchTraces.reduce(
    (sum, t) => sum + t.promptTokens + t.completionTokens,
    0
  );
  const totalCostUsd = Number(
    benchTraces.reduce((sum, t) => sum + t.costUsd, 0).toFixed(6)
  );
  const totalSuccesses = benchTraces.filter((t) => t.outcome === "success").length;
  const costPerSuccessUsd =
    totalSuccesses > 0 ? Number((totalCostUsd / totalSuccesses).toFixed(6)) : null;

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
          ? `Dev/held-out delta gap: ${Math.round(gap * 100)}%`
          : `Held-out split: ${HELDOUT_BENCHMARK_TASKS.length} unseen tasks`,
    },
    {
      name: "Tracked tokens & optimization cost",
      passed: benchTraces.length > 0,
      detail: `${totalTokens.toLocaleString()} tokens · $${totalCostUsd.toFixed(4)}`,
    },
  ];

  return {
    generatedAt: new Date().toISOString(),
    baselineVersion: baseline?.versionId ?? null,
    currentVersion: current?.versionId ?? null,
    totalVersions: versions.length,
    heldOutSuccessRate: {
      baseline: heldBaseRate,
      current: heldCurrRate,
      delta: heldDelta,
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
      gap,
      generalized,
    },
    efficiency: {
      totalTokens,
      totalCostUsd,
      costPerSuccessUsd,
    },
    criteria,
  };
}
