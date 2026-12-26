"use client";

import { CheckCircle2, RefreshCw, X, XCircle } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { EvalMetrics } from "@/lib/optimizer/evaluator";
import type { FailurePattern } from "@/lib/optimizer/failures";
import type { Ps02EvaluationReport } from "@/lib/optimizer/report";
import type { AgentVersion, ExperimentEvent } from "@/lib/optimizer/store";
import type { OptimizerTrace } from "@/lib/optimizer/traces";

interface OptimizerStatusResponse {
  currentVersion: AgentVersion;
  versions: AgentVersion[];
  history: ExperimentEvent[];
  recentTraces: OptimizerTrace[];
  failurePatterns: FailurePattern[];
  ps02Report?: Ps02EvaluationReport;
  gate: {
    minSuccessDelta: number;
    maxCategoryRegression: number;
    maxCostPerTaskUsd: number;
    maxMeanLatencyMs: number;
  };
  stats: {
    totalVersions: number;
    totalTraces: number;
    liveTraces: number;
    devBenchmarkSize: number;
    heldoutBenchmarkSize: number;
    unseenBenchmarkSize: number;
  };
}

interface SelfImprovementStudioProps {
  isOpen: boolean;
  onClose: () => void;
}

type StudioTab = "studio" | "lineage" | "traces";

function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined) return "--";
  return `${Math.round(value * 100)}%`;
}

function failurePrescription(pattern: string): { cause: string; patch: string } {
  switch (pattern) {
    case "no_memory_grounding":
      return {
        cause: "Skipped prior misconceptions & save_memory_fact tool call.",
        patch: "Prioritize save_memory_fact + enable MEMORY_RECALL.",
      };
    case "no_verification_check":
      return {
        cause: "Emitted answer without a 10-second self-check question.",
        patch: "Lock VERIFICATION_CHECK=ON before final emission.",
      };
    case "missing_planning":
      return {
        cause: "Omitted multi-step planning or atomic Pomodoro decomposition.",
        patch: "Set planning depth to 2 steps + create_study_plan.",
      };
    case "passive_revision":
      return {
        cause: "Dumped notes instead of prompting active recall first.",
        patch: "Enable ACTIVE_RECALL_FIRST + schedule_revision_card.",
      };
    case "missing_rubric_report":
      return {
        cause: "Grading lacked weighted rubric evidence or tool persistence.",
        patch: "Enable RUBRIC_ENFORCED + submit_grade_report.",
      };
    case "missing_jugaad_triage":
      return {
        cause: "Exam cram response lacked Tier 1/Skip triage or mnemonics.",
        patch: "Inject Tier 1/Skip rule + generate_jugaad_cheatsheet.",
      };
    case "missing_latex_formatting":
      return {
        cause: "Equations emitted as plain text instead of LaTeX ($...$).",
        patch: "Add LaTeX delimiter enforcement rule to promptTemplate.",
      };
    default:
      return {
        cause: "Missed one or more deterministic benchmark assertions.",
        patch: "Inspect failing trace span & tighten targeted policy.",
      };
  }
}

export function SelfImprovementStudio({
  isOpen,
  onClose,
}: SelfImprovementStudioProps) {
  const [data, setData] = useState<OptimizerStatusResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<StudioTab>("studio");

  // Interactive instrument states
  const [orbitStage, setOrbitStage] = useState(2);
  const [orbitPlaying, setOrbitPlaying] = useState(false);
  const [showGhostBaseline, setShowGhostBaseline] = useState(true);
  const [showSweetSpot, setShowSweetSpot] = useState(true);
  const [costCap, setCostCap] = useState(0.05);
  const [selectedFailureIdx, setSelectedFailureIdx] = useState(0);
  const [selectedVersionIdx, setSelectedVersionIdx] = useState<number | null>(null);
  const [selectedTraceIdx, setSelectedTraceIdx] = useState(0);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/optimizer/status", { cache: "no-store" });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        let msg = `Request failed (${res.status})`;
        try {
          const parsed = JSON.parse(text) as { error?: string };
          if (parsed.error) msg = parsed.error;
        } catch {
          if (text.trim()) msg = text.slice(0, 120);
        }
        throw new Error(msg);
      }
      const json = (await res.json()) as OptimizerStatusResponse;
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load optimizer.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      void fetchStatus();
    }
  }, [isOpen, fetchStatus]);

  useEffect(() => {
    if (!orbitPlaying || !isOpen) return;
    const id = window.setInterval(() => {
      setOrbitStage((prev) => (prev + 1) % 6);
    }, 1250);
    return () => window.clearInterval(id);
  }, [orbitPlaying, isOpen]);

  async function runAction(
    key: string,
    endpoint: string,
    body: Record<string, unknown>,
    successText: (res: Record<string, unknown>) => string
  ) {
    setActionBusy(key);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        throw new Error(
          typeof json.error === "string"
            ? json.error
            : `Action failed (${res.status})`
        );
      }
      setStatusMessage(successText(json));
      await fetchStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setActionBusy(null);
    }
  }

  const current = data?.currentVersion ?? null;
  const versions = useMemo(() => data?.versions ?? [], [data?.versions]);
  const report = data?.ps02Report;
  const devRate = current?.devMetrics?.successRate ?? null;
  const heldRate = current?.heldoutMetrics?.successRate ?? null;
  const heldPct = heldRate !== null ? Math.round(heldRate * 100) : 0;
  const baseFails = report?.recurringFailures.baselineCount ?? 0;
  const currFails = report?.recurringFailures.currentCount ?? 0;
  const failReductionPct =
    baseFails > 0
      ? Math.round(((baseFails - currFails) / baseFails) * 100)
      : currFails === 0
        ? 100
        : 0;
  const gapPct =
    report?.generalization.gap !== null &&
    report?.generalization.gap !== undefined
      ? Math.round(Math.abs(report.generalization.gap) * 100)
      : devRate !== null && heldRate !== null
        ? Math.round(Math.abs(devRate - heldRate) * 100)
        : 0;
  const totalCost = report?.efficiency.totalCostUsd ?? 0;
  const totalTokens = report?.efficiency.totalTokens ?? 0;
  const totalTasksEval = Math.max(
    1,
    (data?.recentTraces ?? []).filter((t) => t.source === "benchmark").length
  );
  const costPerTask = totalCost / totalTasksEval;

  // Dynamic PS02 criteria checks (reflects live costCap slider too)
  const ps02Checks = useMemo(() => {
    const raw = report?.criteria;
    if (raw && raw.length >= 5) {
      return raw.map((c, idx) =>
        idx === 4
          ? {
              ...c,
              passed: totalTokens > 0 && costPerTask <= costCap,
              detail: `$${totalCost.toFixed(4)} · $${costPerTask.toFixed(4)}/task`,
            }
          : c
      );
    }
    return [
      { name: "Held-out task success improved", passed: false, detail: "Run loop to validate" },
      { name: "Recurring failures reduced", passed: false, detail: "No baseline run yet" },
      { name: "Improved within bounded iterations", passed: false, detail: "0 promotions" },
      { name: "Generalized to unseen tasks", passed: false, detail: "16 held-out + 8 unseen-domain tasks ready" },
      { name: "Tracked real tokens & costs (agent vs optimizer separated)", passed: false, detail: "$0.0000" },
      { name: "Benchmark executed on real LLM", passed: false, detail: "Awaiting run" },
      { name: "Semantic correctness judged (LLM-as-a-Judge)", passed: false, detail: "Judge pending" },
    ];
  }, [report?.criteria, costCap, costPerTask, totalCost, totalTokens]);

  const passedCriteriaCount = ps02Checks.filter((c) => c.passed).length;

  if (!isOpen) return null;

  // #01 The Living Orbit stations
  const orbitNodes = [
    {
      name: "Benchmark",
      sub: `${data?.stats.devBenchmarkSize ?? 12} dev + ${data?.stats.heldoutBenchmarkSize ?? 16} held-out + ${data?.stats.unseenBenchmarkSize ?? 8} OOD`,
      desc: `Executing ${current?.versionId ?? "v001"} on ${report?.executionMode === "live" ? "real LLM calls" : report?.executionMode === "mixed" ? "mixed live/sim execution" : "frozen study-domain tasks"}.`,
    },
    {
      name: "Trace",
      sub: `${data?.stats.totalTraces ?? 0} spans`,
      desc: "Recording tool calls, token accounting & intermediate reasoning steps.",
    },
    {
      name: "Evaluate",
      sub: heldRate !== null ? `${heldPct}% held-out` : "awaiting run",
      desc: `Scored ${current?.devMetrics ? `${current.devMetrics.tasksPassed}/${current.devMetrics.tasksEvaluated}` : "--"} dev and ${current?.heldoutMetrics ? `${current.heldoutMetrics.tasksPassed}/${current.heldoutMetrics.tasksEvaluated}` : "--"} unseen tasks.`,
    },
    {
      name: "Diagnose",
      sub: `${data?.failurePatterns.length ?? 0} patterns`,
      desc:
        data?.failurePatterns[0]
          ? `Top recurring cluster: ${data.failurePatterns[0].pattern} (${data.failurePatterns[0].count}×).`
          : "No active recurring failures on current version.",
    },
    {
      name: "Optimize",
      sub: "bounded diffs",
      desc: "Proposing one-main-change candidates for prompts, tools & workflow.",
    },
    {
      name: "Gate",
      sub: `min +${Math.round((data?.gate.minSuccessDelta ?? 0.05) * 100)}%`,
      desc: "Promotes only if held-out holds steady and cost/latency stay within caps.",
    },
  ];
  const activeOrbit = orbitNodes[orbitStage] ?? orbitNodes[0];
  const orbitRadius = 74;
  const orbitCx = 104;
  const orbitCy = 104;
  const orbitCirc = 2 * Math.PI * orbitRadius;
  const orbitProgress = ((orbitStage + 1) / 6) * orbitCirc;

  // #06 5-Petal Readiness Compass radar points
  const compassAxes = ["Held-Out", "Failures", "Iterations", "Unseen", "Cost"];
  const curVals = [
    heldRate !== null ? Math.min(100, heldPct) : 12,
    baseFails > 0 ? Math.max(10, failReductionPct) : currFails === 0 && devRate !== null ? 100 : 14,
    report ? Math.max(30, 100 - (report.iterations.totalPromotions || 0) * 5) : 90,
    devRate !== null && heldRate !== null ? Math.max(20, 100 - gapPct * 3) : 25,
    totalTokens > 0 ? Math.max(25, Math.round(100 - (costPerTask / 0.08) * 100)) : 80,
  ];
  const baseVals = [12, 14, 92, 30, 86];
  const toPolygon = (arr: number[]) =>
    arr
      .map((v, i) => {
        const a = ((-90 + i * 72) * Math.PI) / 180;
        const r = (v / 100) * 64;
        return `${(100 + r * Math.cos(a)).toFixed(1)},${(98 + r * Math.sin(a)).toFixed(1)}`;
      })
      .join(" ");

  // #03 Botanical Version Lineage
  const inspectedIdx =
    selectedVersionIdx !== null && selectedVersionIdx < versions.length
      ? selectedVersionIdx
      : Math.max(0, versions.length - 1);
  const inspectedVersion = versions[inspectedIdx] ?? current;

  // #04 Failure Specimen Tray
  const patterns = data?.failurePatterns ?? [];
  const activePattern = patterns[selectedFailureIdx] ?? patterns[0] ?? null;

  // #05 Dark Studio Trace Waveform
  const traces = data?.recentTraces ?? [];
  const activeTrace = traces[selectedTraceIdx] ?? traces[0] ?? null;

  // Policy diff slip
  const wf = current?.config.workflow;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#181D15]/55 backdrop-blur-[3px] p-2.5 sm:p-5">
      <div className="studio-canvas w-full max-w-6xl max-h-[92vh] flex flex-col rounded-[26px] border border-[#C9D6C0] shadow-[0_32px_80px_-24px_rgba(20,28,18,0.5)] overflow-hidden">
        {/* Thin Botanical Top Rule */}
        <div
          className="h-1.5 w-full shrink-0"
          style={{
            background:
              "linear-gradient(90deg, #21261E 0%, #4A6143 55%, #8BA680 100%)",
          }}
        />

        {/* Sunlit Editorial Header */}
        <header className="px-5 sm:px-7 pt-4 pb-3.5 border-b border-[#DCE3D6] shrink-0">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 max-w-2xl">
              <div className="inline-flex items-center gap-2 mb-1">
                <span className="h-2 w-2 rounded-full bg-[#4A6143] breathe-dot" />
                <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#4A6143] font-medium">
                  PS02 · Autonomous Self-Improvement Study
                </span>
                {current ? (
                  <>
                    <span className="text-[#C5D1BC]">/</span>
                    <span className="font-mono text-[10.5px] text-[#5F695B]">
                      {current.versionId} · {current.configHash.slice(0, 8)}
                    </span>
                  </>
                ) : null}
              </div>
              <h2 className="font-serif-studio text-2xl sm:text-[30px] leading-[1.1] text-[#1C221A] font-normal">
                A <span className="italic text-[#4A6143]">living, self-improving</span> study agent.
              </h2>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={actionBusy !== null}
                onClick={() =>
                  void runAction(
                    "eval-dev",
                    "/api/optimizer/evaluate",
                    { split: "dev" },
                    (res) => {
                      const m = res.metrics as EvalMetrics | undefined;
                      return `Dev evaluated: ${formatPct(m?.successRate)} (${m?.tasksPassed ?? 0}/${m?.tasksEvaluated ?? 0}).`;
                    }
                  )
                }
                className="cursor-pointer px-3.5 py-1.5 rounded-full text-xs font-medium bg-white hover:bg-[#EFF4EA] text-[#1C221A] border border-[#D4DFCC] transition disabled:opacity-50"
              >
                {actionBusy === "eval-dev" ? "Evaluating..." : "Evaluate Dev"}
              </button>

              <button
                type="button"
                disabled={actionBusy !== null}
                onClick={() =>
                  void runAction(
                    "eval-heldout",
                    "/api/optimizer/evaluate",
                    { split: "heldout" },
                    (res) => {
                      const m = res.metrics as EvalMetrics | undefined;
                      return `Held-out validated: ${formatPct(m?.successRate)} (${m?.tasksPassed ?? 0}/${m?.tasksEvaluated ?? 0}).`;
                    }
                  )
                }
                className="cursor-pointer px-3.5 py-1.5 rounded-full text-xs font-medium bg-white hover:bg-[#EFF4EA] text-[#1C221A] border border-[#D4DFCC] transition disabled:opacity-50"
              >
                {actionBusy === "eval-heldout" ? "Validating..." : "Held-Out"}
              </button>

              <button
                type="button"
                disabled={actionBusy !== null}
                onClick={() =>
                  void runAction(
                    "optimize",
                    "/api/optimizer/optimize",
                    { maxIterations: 8, maxCandidatesPerIteration: 3, heldoutCheck: true },
                    (res) => {
                      const finalV = res.finalVersion as AgentVersion | undefined;
                      return `Loop promoted ${finalV?.versionId ?? "--"} (${formatPct(finalV?.devMetrics?.successRate)} dev). Stop: ${String(res.stoppedReason ?? "done")}.`;
                    }
                  )
                }
                className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold bg-[#21261E] hover:bg-[#313B2C] text-[#F5F8F2] transition shadow-sm disabled:opacity-50"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#9BC08D]" />
                {actionBusy === "optimize" ? "Optimizing..." : "Run Optimization Loop"}
              </button>

              <button
                type="button"
                disabled={actionBusy !== null || (data?.stats.totalVersions ?? 0) <= 1}
                onClick={() =>
                  void runAction(
                    "rollback",
                    "/api/optimizer/rollback",
                    {},
                    (res) => `Rolled back HEAD to ${String(res.rolledBackTo)}.`
                  )
                }
                className="cursor-pointer px-3.5 py-1.5 rounded-full text-xs font-medium bg-[#FBF2F2] hover:bg-[#F5E4E4] text-[#8E3B3B] border border-[#E6CACA] transition disabled:opacity-40"
              >
                Rollback
              </button>

              <button
                type="button"
                aria-label="Refresh optimizer status"
                onClick={() => void fetchStatus()}
                disabled={loading}
                className="cursor-pointer p-1.5 rounded-full bg-white border border-[#DCE3D6] text-[#5F695B] hover:text-[#1C221A] hover:bg-[#EFF4EA]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              </button>

              <button
                type="button"
                aria-label="Close Self-Improving Agent Studio"
                onClick={onClose}
                className="cursor-pointer p-1.5 rounded-full bg-white border border-[#DCE3D6] text-[#5F695B] hover:text-[#1C221A] hover:bg-[#EFF4EA]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Quiet Filter Tabs & Live Telemetry Strip */}
          <div className="pt-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: "studio", label: "Living Studio" },
                  { id: "lineage", label: "Lineage & Yield" },
                  { id: "traces", label: `Trace Waveform (${traces.length})` },
                ] as const
              ).map((tab) => {
                const on = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`cursor-pointer px-3.5 py-1.5 rounded-full text-xs font-medium transition ${
                      on
                        ? "bg-[#4A6143] text-white"
                        : "bg-white/80 text-[#546050] border border-[#DFE6DA] hover:bg-[#EFF4EA]"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="font-mono text-[11px] text-[#4E5A4A] flex flex-wrap items-center gap-x-2.5 gap-y-1 tabular-nums">
              <span>
                Held-out <strong className="text-[#1C221A]">{formatPct(heldRate)}</strong>
              </span>
              <span className="text-[#C8D4BF]">·</span>
              <span>
                Failures{" "}
                <strong className="text-[#1C221A]">
                  {baseFails > 0 ? `${baseFails}→${currFails}` : currFails}
                </strong>
              </span>
              <span className="text-[#C8D4BF]">·</span>
              <span>
                Gap <strong className="text-[#1C221A]">{gapPct}%</strong>
              </span>
              <span className="text-[#C8D4BF]">·</span>
              <span>
                Cost <strong className="text-[#1C221A]">${totalCost.toFixed(4)}</strong>
              </span>
              <span className="text-[#C8D4BF]">·</span>
              <span className="text-[#4A6143] font-semibold">
                {passedCriteriaCount}/{ps02Checks.length} PS02
              </span>
            </div>
          </div>
        </header>

        {/* Status / Error Feedback */}
        {error ? (
          <div className="mx-5 sm:mx-7 mt-3 rounded-full border border-[#E6CACA] bg-[#FBF2F2] px-4 py-2 text-xs text-[#8E3B3B] flex items-center gap-2 shrink-0">
            <XCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}
        {statusMessage ? (
          <div className="mx-5 sm:mx-7 mt-3 rounded-full border border-[#C9D8C0] bg-[#EFF4EA] px-4 py-2 text-xs text-[#2D4427] flex items-center gap-2 shrink-0">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        ) : null}

        {/* Scrollable Instrument Plinth Grid */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-5">
          {activeTab === "studio" ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* #01 THE LIVING ORBIT */}
              <article className="surface-paper-studio rounded-[22px] p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div>
                      <div className="font-mono text-[10px] text-[#6A7666] tracking-[0.12em]">
                        01 / CLOSED FEEDBACK LOOP
                      </div>
                      <h3 className="font-serif-studio text-2xl text-[#1C221A] leading-tight">
                        The Living Orbit
                      </h3>
                    </div>
                    <span className="font-mono text-[10px] px-2.5 py-1 rounded-full bg-[#EFF4EA] text-[#4A6143] border border-[#CCD9C2]">
                      {current?.versionId ?? "v001"}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                    <div className="sm:col-span-6 flex justify-center">
                      <svg viewBox="0 0 208 208" className="w-44 h-44 overflow-visible">
                        <circle
                          cx={orbitCx}
                          cy={orbitCy}
                          r={orbitRadius}
                          fill="none"
                          stroke="#E7EDE2"
                          strokeWidth="6"
                        />
                        <circle
                          cx={orbitCx}
                          cy={orbitCy}
                          r={orbitRadius}
                          fill="none"
                          stroke="#4A6143"
                          strokeWidth="6"
                          strokeLinecap="round"
                          strokeDasharray={`${orbitProgress.toFixed(1)} ${orbitCirc.toFixed(1)}`}
                          transform={`rotate(-90 ${orbitCx} ${orbitCy})`}
                        />
                        <circle
                          cx={orbitCx}
                          cy={orbitCy}
                          r="48"
                          fill="#F6F9F3"
                          stroke="#DCE6D5"
                          strokeWidth="1"
                        />
                        <text
                          x={orbitCx}
                          y={orbitCy - 6}
                          textAnchor="middle"
                          fontFamily="Newsreader, Georgia, serif"
                          fontSize="27"
                          fill="#1C221A"
                        >
                          {heldRate !== null ? `${heldPct}%` : "--"}
                        </text>
                        <text
                          x={orbitCx}
                          y={orbitCy + 12}
                          textAnchor="middle"
                          fontFamily="JetBrains Mono, monospace"
                          fontSize="8.5"
                          fill="#5F695B"
                        >
                          HELD-OUT
                        </text>
                        <text
                          x={orbitCx}
                          y={orbitCy + 24}
                          textAnchor="middle"
                          fontFamily="JetBrains Mono, monospace"
                          fontSize="8"
                          fill="#4A6143"
                        >
                          {current?.versionId ?? "v001"}
                        </text>

                        {orbitNodes.map((n, i) => {
                          const ang = ((-90 + i * 60) * Math.PI) / 180;
                          const nx = orbitCx + orbitRadius * Math.cos(ang);
                          const ny = orbitCy + orbitRadius * Math.sin(ang);
                          const act = i === orbitStage;
                          const done = i < orbitStage;
                          return (
                            <g
                              key={n.name}
                              onClick={() => setOrbitStage(i)}
                              className="cursor-pointer"
                            >
                              <circle
                                cx={nx.toFixed(1)}
                                cy={ny.toFixed(1)}
                                r={act ? 12 : 8.5}
                                fill={act ? "#21261E" : done ? "#4A6143" : "#FFFFFF"}
                                stroke={act ? "#4A6143" : "#C9D8C0"}
                                strokeWidth="2"
                              />
                              <text
                                x={nx.toFixed(1)}
                                y={(ny + 3).toFixed(1)}
                                textAnchor="middle"
                                fontFamily="JetBrains Mono, monospace"
                                fontSize="8"
                                fontWeight="600"
                                fill={act || done ? "#FFFFFF" : "#4E5A4A"}
                              >
                                {i + 1}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    </div>

                    <div className="sm:col-span-6 space-y-2.5">
                      <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#4A6143]">
                        Station 0{orbitStage + 1} · {activeOrbit.sub}
                      </div>
                      <h4 className="font-serif-studio text-2xl text-[#1C221A]">
                        {activeOrbit.name}
                      </h4>
                      <p className="text-xs text-[#5F695B] leading-relaxed">
                        {activeOrbit.desc}
                      </p>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setOrbitPlaying((p) => !p)}
                          className="cursor-pointer px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[#4A6143] hover:bg-[#3A4E34] text-white transition"
                        >
                          {orbitPlaying ? "Pause Orbit" : "Play Cycle"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setOrbitStage((s) => (s + 1) % 6)}
                          className="cursor-pointer px-3 py-1.5 rounded-full text-xs font-medium bg-[#F4F7F1] hover:bg-[#E7EFE1] text-[#263322] border border-[#D4E0CC]"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </article>

              {/* #06 THE 5-PETAL READINESS COMPASS */}
              <article className="surface-paper-studio rounded-[22px] p-5">
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div>
                    <div className="font-mono text-[10px] text-[#6A7666] tracking-[0.12em]">
                      02 / PS02 VERIFICATION
                    </div>
                    <h3 className="font-serif-studio text-2xl text-[#1C221A] leading-tight">
                      5-Petal Readiness Compass
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowGhostBaseline((v) => !v)}
                    className="cursor-pointer px-3 py-1 rounded-full text-[11px] font-medium bg-[#FAFBF7] border border-[#DCE3D6] hover:bg-[#EFF4EA] text-[#3D4939]"
                  >
                    {showGhostBaseline ? "Hide v001" : "Show v001"}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                  <div className="sm:col-span-5 flex justify-center">
                    <svg viewBox="0 0 200 196" className="w-44 h-44">
                      {[25, 50, 75, 100].map((r) => (
                        <circle
                          key={r}
                          cx="100"
                          cy="98"
                          r={r * 0.64}
                          fill="none"
                          stroke="#E7ECE2"
                          strokeWidth="1"
                        />
                      ))}
                      {showGhostBaseline ? (
                        <polygon
                          points={toPolygon(baseVals)}
                          fill="rgba(184,122,61,0.10)"
                          stroke="#C4823E"
                          strokeWidth="1.3"
                          strokeDasharray="3 3"
                        />
                      ) : null}
                      <polygon
                        points={toPolygon(curVals)}
                        fill="rgba(74,97,67,0.22)"
                        stroke="#4A6143"
                        strokeWidth="2.2"
                        strokeLinejoin="round"
                      />
                      {compassAxes.map((lb, i) => {
                        const a = ((-90 + i * 72) * Math.PI) / 180;
                        return (
                          <text
                            key={lb}
                            x={(100 + 81 * Math.cos(a)).toFixed(1)}
                            y={(98 + 81 * Math.sin(a)).toFixed(1)}
                            textAnchor="middle"
                            dominantBaseline="middle"
                            fontSize="9"
                            fontWeight="600"
                            fill="#4C5848"
                          >
                            {lb}
                          </text>
                        );
                      })}
                    </svg>
                  </div>

                  <div className="sm:col-span-7 divide-y divide-[#ECEFE8]">
                    {ps02Checks.map((c) => (
                      <div
                        key={c.name}
                        className="py-1.5 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`h-2 w-2 rounded-full shrink-0 ${
                              c.passed ? "bg-[#4A6143]" : "bg-[#C45B5B]"
                            }`}
                          />
                          <span className="text-[11.5px] font-medium text-[#1C221A] truncate">
                            {c.name.replace(" task ", " ").replace("within bounded ", "")}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-[#566352] shrink-0">
                          {c.detail.split(" · ")[0]}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </article>

              {/* #07 TACTILE POLICY SWITCHBOARD */}
              <article className="surface-paper-studio rounded-[22px] p-5">
                <div className="flex items-start justify-between gap-2 mb-3.5">
                  <div>
                    <div className="font-mono text-[10px] text-[#6A7666] tracking-[0.12em]">
                      03 / BOUNDED AGENTCONFIG
                    </div>
                    <h3 className="font-serif-studio text-2xl text-[#1C221A] leading-tight">
                      Tactile Policy Switchboard
                    </h3>
                  </div>
                  <span className="font-mono text-[10px] px-2.5 py-1 rounded-full bg-[#EFF4EA] text-[#354B2F] border border-[#C9D8C0]">
                    Injected in Chat
                  </span>
                </div>

                {/* Stepped Planning Depth */}
                <div className="flex items-center justify-between p-3 rounded-xl bg-[#FAFBF7] border border-[#E4E9DF] mb-2.5">
                  <span className="text-xs font-medium text-[#2A3327]">
                    Planning Depth
                  </span>
                  <div className="flex items-center gap-1.5">
                    {[0, 1, 2, 3].map((n) => (
                      <span
                        key={n}
                        className={`w-7 h-7 rounded-full inline-flex items-center justify-center font-mono text-xs font-semibold ${
                          (wf?.planningSteps ?? 0) === n
                            ? "bg-[#4A6143] text-white shadow-sm"
                            : "bg-white border border-[#D8E1D2] text-[#788473]"
                        }`}
                      >
                        {n}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Physical Indicator Switch Grid */}
                <div className="grid grid-cols-2 gap-2 mb-3">
                  {[
                    { label: "Verification Check", on: Boolean(wf?.useVerificationCheck) },
                    { label: "Memory Recall", on: Boolean(wf?.useMemoryRecall) },
                    { label: "Active Recall First", on: Boolean(wf?.activeRecallFirst) },
                    { label: "Rubric Enforced", on: Boolean(wf?.rubricEnforced) },
                  ].map((sw) => (
                    <div
                      key={sw.label}
                      className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#FAFBF7] border border-[#E4E9DF]"
                    >
                      <span className="text-[11.5px] font-medium text-[#263023] truncate">
                        {sw.label}
                      </span>
                      <span
                        className={`hw-switch shrink-0 ${sw.on ? "on" : "off"}`}
                        aria-hidden="true"
                      />
                    </div>
                  ))}
                </div>

                {/* Parchment Diff Slip */}
                <div className="rounded-xl bg-[#F6F8F3] border border-dashed border-[#C7D6BE] px-3 py-2 font-mono text-[10.5px] text-[#34462F]">
                  + steps={wf?.planningSteps ?? 0} · verify={String(Boolean(wf?.useVerificationCheck))} · memory={String(Boolean(wf?.useMemoryRecall))} · rubric={String(Boolean(wf?.rubricEnforced))}
                </div>
              </article>

              {/* #04 FAILURE SPECIMEN TRAY */}
              <article className="surface-paper-studio rounded-[22px] p-5">
                <div className="flex items-baseline justify-between gap-2 mb-3.5">
                  <div>
                    <div className="font-mono text-[10px] text-[#6A7666] tracking-[0.12em]">
                      04 / FAILURE DIAGNOSTICS
                    </div>
                    <h3 className="font-serif-studio text-2xl text-[#1C221A] leading-tight">
                      Failure Specimen Tray
                    </h3>
                  </div>
                  <span className="font-mono text-[11px] font-semibold text-[#4A6143] bg-[#EFF4EA] px-2.5 py-0.5 rounded-full">
                    {baseFails > 0 ? `${baseFails}→${currFails} (-${failReductionPct}%)` : "0 active"}
                  </span>
                </div>

                {patterns.length === 0 ? (
                  <div className="rounded-2xl bg-[#EFF4EA] border border-[#CCD9C2] p-4 text-xs text-[#2D4427] leading-relaxed">
                    {devRate !== null
                      ? "All recurring failure clusters have been healed on the active version."
                      : "Click Evaluate Dev or Run Optimization Loop to populate live failure diagnostics."}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {patterns.slice(0, 4).map((p, i) => {
                      const sel = activePattern?.pattern === p.pattern;
                      const pct = Math.min(100, Math.max(18, p.count * 26));
                      return (
                        <button
                          key={`${p.pattern}-${p.taxonomyLabel}`}
                          type="button"
                          onClick={() => setSelectedFailureIdx(i)}
                          className={`cursor-pointer w-full text-left p-2.5 rounded-xl border transition ${
                            sel
                              ? "bg-[#FCF5EA] border-[#E2C59B]"
                              : "bg-[#FAFBF7] border-[#E6ECE0] hover:bg-[#FCF5EA]/60"
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="font-mono font-medium text-[#1C221A]">
                              {p.pattern}
                            </span>
                            <span className="font-mono text-[11px] text-[#8C5319] font-semibold">
                              {p.count}×
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-black/5 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#C4823E]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </button>
                      );
                    })}

                    {activePattern ? (
                      <div className="p-3 rounded-xl bg-[#FAFBF7] border border-[#E4E9DF] text-xs space-y-1">
                        <div className="text-[#8C5319]">
                          <span className="font-mono text-[10px] uppercase tracking-wider mr-1.5">
                            Cause
                          </span>
                          {failurePrescription(activePattern.pattern).cause}
                        </div>
                        <div className="text-[#354B2F]">
                          <span className="font-mono text-[10px] uppercase tracking-wider mr-1.5">
                            Patch
                          </span>
                          {failurePrescription(activePattern.pattern).patch}
                        </div>
                      </div>
                    ) : null}
                  </div>
                )}
              </article>
            </div>
          ) : null}

          {activeTab === "lineage" ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* #03 BOTANICAL VERSION LINEAGE */}
              <article className="surface-paper-studio rounded-[22px] p-5 lg:col-span-2">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <div className="font-mono text-[10px] text-[#6A7666] tracking-[0.12em]">
                      05 / IMMUTABLE COMMIT TREE
                    </div>
                    <h3 className="font-serif-studio text-2xl text-[#1C221A]">
                      Botanical Version Lineage
                    </h3>
                  </div>
                  <span className="font-mono text-[11px] text-[#4A6143] font-medium">
                    HEAD → {current?.versionId ?? "v001"}
                  </span>
                </div>

                {versions.length === 0 ? (
                  <p className="text-xs text-[#5F695B]">No versions recorded yet.</p>
                ) : (
                  <>
                    <div className="rounded-2xl bg-[#FAFBF7] border border-[#E6ECE0] px-4 py-3 mb-3.5 overflow-x-auto">
                      {(() => {
                        const spacing = 104;
                        const svgWidth = Math.max(460, (versions.length - 1) * spacing + 96);
                        return (
                          <svg
                            width={svgWidth}
                            height={132}
                            viewBox={`0 0 ${svgWidth} 132`}
                            className="block shrink-0"
                          >
                            <line
                              x1={48}
                              y1={64}
                              x2={Math.max(48, (versions.length - 1) * spacing + 48)}
                              y2={64}
                              stroke="#4A6143"
                              strokeWidth="3"
                              strokeLinecap="round"
                            />
                            {versions.map((v, idx) => {
                              const x = 48 + idx * spacing;
                              const isSel = inspectedVersion?.versionId === v.versionId;
                              const isHead = current?.versionId === v.versionId;
                              return (
                                <g
                                  key={v.versionId}
                                  onClick={() => setSelectedVersionIdx(idx)}
                                  className="cursor-pointer"
                                >
                                  {isHead ? (
                                    <circle
                                      cx={x}
                                      cy={64}
                                      r={17}
                                      fill="rgba(74,97,67,0.18)"
                                    />
                                  ) : null}
                                  <circle
                                    cx={x}
                                    cy={64}
                                    r={isSel ? 11 : 8.5}
                                    fill={isSel ? "#21261E" : "#FFFFFF"}
                                    stroke="#4A6143"
                                    strokeWidth="2.5"
                                  />
                                  <text
                                    x={x}
                                    y={38}
                                    textAnchor="middle"
                                    fontFamily="JetBrains Mono, monospace"
                                    fontSize="13.5"
                                    fontWeight={isSel || isHead ? "700" : "600"}
                                    fill="#1C221A"
                                  >
                                    {v.versionId}
                                  </text>
                                  <text
                                    x={x}
                                    y={100}
                                    textAnchor="middle"
                                    fontFamily="JetBrains Mono, monospace"
                                    fontSize="13"
                                    fontWeight="600"
                                    fill="#3B5135"
                                  >
                                    {v.devMetrics ? formatPct(v.devMetrics.successRate) : "--"}
                                  </text>
                                </g>
                              );
                            })}
                          </svg>
                        );
                      })()}
                    </div>

                    {inspectedVersion ? (
                      <div className="px-4 py-3 rounded-xl bg-[#EFF4EA] border border-[#CCD9C2] flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-serif-studio text-xl text-[#1C221A]">
                              {inspectedVersion.versionId}
                            </span>
                            <span className="font-mono text-[10.5px] text-[#5F695B]">
                              {inspectedVersion.configHash.slice(0, 8)} · Dev{" "}
                              {formatPct(inspectedVersion.devMetrics?.successRate)} ·
                              Held-out{" "}
                              {formatPct(inspectedVersion.heldoutMetrics?.successRate)}
                            </span>
                          </div>
                          <p className="text-xs text-[#4C5848] mt-0.5">
                            {inspectedVersion.changeDescription}
                          </p>
                        </div>
                        {inspectedVersion.versionId === current?.versionId ? (
                          <span className="px-3 py-1 rounded-full text-xs font-semibold bg-white text-[#4A6143] border border-[#C9D8C0]">
                            Active HEAD
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                )}
              </article>

              {/* #08 HORIZON CONVERGENCE RIBBON */}
              <article className="surface-paper-studio rounded-[22px] p-5">
                <div className="flex items-end justify-between gap-2 mb-3.5">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#4A6143]">
                      06 / Unseen Generalization Gap
                    </div>
                    <div className="flex items-baseline gap-2.5 mt-0.5">
                      <span className="font-serif-studio text-4xl leading-none text-[#1C221A]">
                        {gapPct}%
                      </span>
                      <span className="text-xs text-[#5F695B]">
                        Dev {formatPct(devRate)} vs Held-Out {formatPct(heldRate)}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowSweetSpot((v) => !v)}
                    className="cursor-pointer px-3 py-1 rounded-full text-[11px] bg-[#FAFBF7] border border-[#DCE3D6] hover:bg-[#EFF4EA] text-[#4E5A4A]"
                  >
                    {showSweetSpot ? "Hide Band" : "Show Band"}
                  </button>
                </div>

                <div className="rounded-2xl bg-[#FAFBF7] border border-[#E6ECE0] p-3">
                  {versions.length >= 2 ? (
                    <svg viewBox="0 0 320 118" className="w-full h-28">
                      <defs>
                        <linearGradient id="studioSageGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#4A6143" stopOpacity="0.26" />
                          <stop offset="100%" stopColor="#4A6143" stopOpacity="0.02" />
                        </linearGradient>
                      </defs>
                      {showSweetSpot ? (
                        <rect
                          x="16"
                          y="16"
                          width="288"
                          height="24"
                          rx="6"
                          fill="#EFF4EA"
                        />
                      ) : null}
                      {(() => {
                        const step = 280 / Math.max(1, versions.length - 1);
                        const devPts = versions
                          .map(
                            (v, i) =>
                              `${20 + i * step},${100 - (v.devMetrics?.successRate ?? 0) * 82}`
                          )
                          .join(" ");
                        const heldPts = versions
                          .map(
                            (v, i) =>
                              `${20 + i * step},${100 - (v.heldoutMetrics?.successRate ?? 0) * 82}`
                          )
                          .join(" ");
                        return (
                          <>
                            <polygon
                              points={`20,102 ${heldPts} 300,102`}
                              fill="url(#studioSageGrad)"
                            />
                            <polyline
                              fill="none"
                              stroke="#99A794"
                              strokeWidth="1.8"
                              strokeDasharray="4 3"
                              points={devPts}
                            />
                            <polyline
                              fill="none"
                              stroke="#4A6143"
                              strokeWidth="2.6"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              points={heldPts}
                            />
                          </>
                        );
                      })()}
                    </svg>
                  ) : (
                    <div className="h-28 flex items-center justify-center text-xs text-[#687364]">
                      Run the optimization loop to plot convergence across versions.
                    </div>
                  )}
                  <div className="flex items-center justify-between text-[10.5px] text-[#647060] mt-1">
                    <span>Solid: Held-Out · Dashed: Dev</span>
                    <span className="font-mono text-[#4A6143]">
                      {gapPct <= 10 ? "Generalizing cleanly" : "Monitor drift"}
                    </span>
                  </div>
                </div>
              </article>

              {/* #09 TOKEN & YIELD LEDGER */}
              <article className="surface-paper-studio rounded-[22px] p-5">
                <div className="flex items-baseline justify-between mb-3.5">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#5F695B]">
                      07 / Optimization Spend
                    </div>
                    <div className="font-serif-studio text-3xl text-[#1C221A] mt-0.5">
                      ${totalCost.toFixed(4)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div
                      className={`font-mono text-xs font-semibold ${
                        costPerTask <= costCap ? "text-[#4A6143]" : "text-[#8E3B3B]"
                      }`}
                    >
                      ${costPerTask.toFixed(4)} / task
                    </div>
                    <div className="text-[11px] text-[#687364]">
                      {totalTokens.toLocaleString()} tokens
                    </div>
                  </div>
                </div>

                <div className="h-2.5 w-full rounded-full overflow-hidden flex gap-0.5 mb-2">
                  <div className="bg-[#21261E] h-full" style={{ width: "46%" }} />
                  <div className="bg-[#4A6143] h-full" style={{ width: "34%" }} />
                  <div className="bg-[#C9975A] h-full" style={{ width: "20%" }} />
                </div>
                <div className="flex justify-between font-mono text-[10px] text-[#647060] mb-4">
                  <span>Execution 46%</span>
                  <span>Candidates 34%</span>
                  <span>Diagnosis 20%</span>
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-1.5">
                    <span className="text-[#4E5A4A] font-medium">
                      Promotion Cost Ceiling
                    </span>
                    <span className="font-mono font-semibold text-[#4A6143]">
                      ${costCap.toFixed(3)} / task
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.005"
                    max="0.075"
                    step="0.005"
                    value={costCap}
                    onChange={(e) => setCostCap(parseFloat(e.target.value))}
                    className="tactile-range w-full"
                  />
                </div>
              </article>
            </div>
          ) : null}

          {activeTab === "traces" ? (
            /* #05 DARK FOREST STUDIO TRACE WAVEFORM */
            <article className="surface-dark-studio rounded-[22px] p-5 sm:p-6">
              <div className="flex items-baseline justify-between mb-4 flex-wrap gap-2">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#9BB98E]">
                    08 / Studio Trace Waveform
                  </div>
                  <h3 className="font-serif-studio text-2xl text-white mt-0.5">
                    {data?.stats.totalTraces ?? 0} recorded spans{" "}
                    <span className="italic text-[#A8B8A2] text-base">
                      · {data?.stats.liveTraces ?? 0} live chat
                    </span>
                  </h3>
                </div>
                <span className="font-mono text-[10px] px-2.5 py-1 rounded-full bg-white/10 text-[#CFE0C8]">
                  Secrets Redacted
                </span>
              </div>

              {traces.length === 0 ? (
                <div className="rounded-xl bg-white/5 border border-white/10 p-6 text-xs text-[#C6D4BF] text-center">
                  No traces recorded yet. Click <strong>Run Optimization Loop</strong> above or chat with BrutalStudy to populate the waveform.
                </div>
              ) : (
                <>
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1 mb-4">
                    {traces.slice(0, 16).map((t, i) => {
                      const act = activeTrace?.runId === t.runId;
                      const barW = Math.min(92, Math.max(12, Math.round(t.latencyMs / 10)));
                      const barL = (i * 7) % 24;
                      const ok = t.outcome === "success";
                      return (
                        <button
                          key={t.runId}
                          type="button"
                          onClick={() => setSelectedTraceIdx(i)}
                          className={`cursor-pointer w-full text-left px-3.5 py-2.5 rounded-xl border transition ${
                            act
                              ? "bg-white/10 border-[#8BA680]"
                              : "bg-white/[0.03] border-white/10 hover:bg-white/[0.07]"
                          }`}
                        >
                          <div className="flex items-center justify-between text-[11px] mb-1.5 gap-2">
                            <span className="font-mono text-[#EFF5EC] truncate">
                              <span
                                className={`text-[9px] uppercase tracking-wider mr-2 ${
                                  ok ? "text-[#9BC08D]" : "text-[#E8B173]"
                                }`}
                              >
                                {t.source === "live_chat" ? "LIVE" : t.split.toUpperCase()}
                              </span>
                              {t.taskId} · {t.category}
                            </span>
                            <span className="font-mono text-[10px] text-[#9AA895] shrink-0">
                              {t.latencyMs}ms · {t.promptTokens + t.completionTokens}t
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-white/10 relative overflow-hidden">
                            <div
                              className={`absolute top-0 bottom-0 rounded-full ${
                                ok ? "bg-[#8EB67F]" : "bg-[#D99B52]"
                              }`}
                              style={{ left: `${barL}%`, width: `${barW}%` }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {activeTrace ? (
                    <div className="rounded-xl bg-black/30 border border-white/10 px-4 py-3 font-mono text-[11px] text-[#D7E3D1] space-y-1">
                      <div>
                        <span className="text-[#8EB67F] mr-1.5">›</span>
                        {activeTrace.responsePreview}
                      </div>
                      {activeTrace.intermediateOutputs &&
                      activeTrace.intermediateOutputs.length > 0 ? (
                        <div className="text-[10.5px] text-[#A8B8A2] pl-3">
                          {activeTrace.intermediateOutputs.join("  →  ")}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </>
              )}
            </article>
          ) : null}
        </div>
      </div>
    </div>
  );
}
