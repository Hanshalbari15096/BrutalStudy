"use client";

import { useCallback, useEffect, useState } from "react";
import type { Ps02EvaluationReport } from "@/lib/optimizer/report";
import type { AgentVersion } from "@/lib/optimizer/store";

interface OptimizerWidgetData {
  currentVersion: AgentVersion;
  ps02Report?: Ps02EvaluationReport;
  stats: {
    totalVersions: number;
    totalTraces: number;
    liveTraces: number;
  };
}

interface SelfImproveWidgetProps {
  onOpenStudio: () => void;
}

export function SelfImproveWidget({ onOpenStudio }: SelfImproveWidgetProps) {
  const [data, setData] = useState<OptimizerWidgetData | null>(null);
  const [expanded, setExpanded] = useState(true);
  const [busy, setBusy] = useState<"optimize" | "rollback" | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/optimizer/status", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as OptimizerWidgetData;
      setData(json);
    } catch {
      // keep silent in right-rail widget
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  async function handleOptimize() {
    setBusy("optimize");
    setFeedback(null);
    try {
      const res = await fetch("/api/optimizer/optimize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          maxIterations: 8,
          maxCandidatesPerIteration: 3,
          heldoutCheck: true,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setFeedback(err.error ?? "Optimization failed");
        return;
      }
      const json = (await res.json()) as { finalVersion?: AgentVersion };
      setFeedback(`Promoted ${json.finalVersion?.versionId ?? "latest"}`);
      await fetchStatus();
    } catch {
      setFeedback("Optimization error");
    } finally {
      setBusy(null);
    }
  }

  async function handleRollback() {
    setBusy("rollback");
    setFeedback(null);
    try {
      const res = await fetch("/api/optimizer/rollback", { method: "POST" });
      const json = (await res.json().catch(() => ({}))) as {
        rolledBackTo?: string;
        error?: string;
      };
      if (!res.ok) {
        setFeedback(json.error ?? "No prior version");
        return;
      }
      setFeedback(`Restored ${json.rolledBackTo ?? "previous"}`);
      await fetchStatus();
    } catch {
      setFeedback("Rollback error");
    } finally {
      setBusy(null);
    }
  }

  const versionId = data?.currentVersion?.versionId ?? "v001";
  const report = data?.ps02Report;
  const heldOutPct =
    report?.heldOutSuccessRate.current !== null &&
    report?.heldOutSuccessRate.current !== undefined
      ? Math.round(report.heldOutSuccessRate.current * 100)
      : null;

  const baseFails = report?.recurringFailures.baselineCount ?? 0;
  const currFails = report?.recurringFailures.currentCount ?? 0;
  const gapPct =
    report?.generalization.gap !== null &&
    report?.generalization.gap !== undefined
      ? Math.round(Math.abs(report.generalization.gap) * 100)
      : null;
  const costUsd = report?.efficiency.totalCostUsd ?? 0;

  const shortLabels = ["Held-out", "Failures", "Iterations", "Unseen", "Budget"];
  const criteria = report?.criteria ?? [];
  const passedCount = criteria.filter((c) => c.passed).length;
  const totalCount = criteria.length || 5;
  const canRollback = (data?.stats.totalVersions ?? 0) > 1;

  return (
    <div className="rounded-2xl overflow-hidden border border-[#344030] bg-white shadow-[0_12px_28px_-16px_rgba(33,38,30,0.28)]">
      {/* Dark Botanical Jewel Header */}
      <div
        className="px-3.5 py-2.5 flex items-center justify-between gap-2"
        style={{ background: "#21261E", color: "#F5F7F2" }}
      >
        <button
          type="button"
          onClick={onOpenStudio}
          title="Open full Self-Improving Agent Studio"
          className="cursor-pointer flex items-center gap-2 min-w-0 text-left group"
        >
          <span className="h-2 w-2 rounded-full bg-[#98C188] shrink-0 animate-pulse" />
          <span className="font-display font-semibold text-[13px] text-white truncate group-hover:text-[#DCEBD5] transition-colors">
            Agent Studio
          </span>
          <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-[#CFE0C8] shrink-0">
            {versionId}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="cursor-pointer font-mono text-[10px] px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-[#DCE6D6] transition-colors shrink-0"
        >
          {expanded ? "Minimize" : "Open"}
        </button>
      </div>

      {expanded ? (
        <div className="p-4">
          {/* 3-Column High-Impact Telemetry Grid */}
          <div className="grid grid-cols-3 gap-2.5 mb-3.5">
            <div className="min-w-0 rounded-xl bg-[#F4F8F1] border border-[#D4E2CE] px-3 py-2.5 text-center">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#4A6143]">
                Held-Out
              </div>
              <div className="font-serif-studio font-semibold text-[32px] xl:text-[36px] leading-none text-[#1E3519] tabular-nums mt-1">
                {heldOutPct !== null ? `${heldOutPct}%` : "--"}
              </div>
            </div>

            <div className="min-w-0 rounded-xl bg-[#FAFBF7] border border-[#E2E8DC] px-3 py-2.5 text-center">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#5F695B]">
                Failures
              </div>
              <div className="font-serif-studio font-semibold text-[30px] xl:text-[34px] leading-none text-[#1C221A] tabular-nums mt-1">
                {baseFails > 0 ? `${baseFails}→${currFails}` : currFails || "--"}
              </div>
            </div>

            <div className="min-w-0 rounded-xl bg-[#EFF4EA] border border-[#CCD9C2] px-3 py-2.5 text-center">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#3B5135]">
                PS02 Gate
              </div>
              <div className="font-serif-studio font-semibold text-[32px] xl:text-[36px] leading-none text-[#2D4427] tabular-nums mt-1">
                {passedCount}/{totalCount}
              </div>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleOptimize()}
              className="cursor-pointer flex-1 py-1.5 px-3 rounded-full text-[11px] font-semibold bg-[#4A6143] hover:bg-[#3A4E34] text-white transition-colors disabled:opacity-50"
            >
              {busy === "optimize" ? "Optimizing..." : "Run Optimization"}
            </button>
            <button
              type="button"
              disabled={busy !== null || !canRollback}
              onClick={() => void handleRollback()}
              className="cursor-pointer px-3 py-1.5 rounded-full text-[11px] font-medium bg-[#FBF2F2] hover:bg-[#F5E4E4] text-[#8E3B3B] border border-[#E6CACA] transition-colors disabled:opacity-40"
            >
              {busy === "rollback" ? "..." : "Rollback"}
            </button>
          </div>

          {feedback ? (
            <div className="mt-2 font-mono text-[10px] text-[#4A6143] truncate">
              {feedback}
            </div>
          ) : null}

          {/* Hairline 5-Dot PS02 Ledger */}
          <div className="pt-2.5 mt-3 border-t border-[#E7ECE2] flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              {shortLabels.map((label, idx) => {
                const item = criteria[idx];
                const pass = item?.passed ?? false;
                return (
                  <span
                    key={label}
                    title={item ? `${item.name}: ${item.detail}` : label}
                    className={`inline-flex items-center gap-1 text-[10px] ${
                      pass ? "text-[#3B5135]" : "text-[#8E3B3B]"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        pass ? "bg-[#4A6143]" : "bg-[#C45B5B]"
                      }`}
                    />
                    <span>{label}</span>
                  </span>
                );
              })}
            </div>
            <button
              type="button"
              onClick={onOpenStudio}
              className="cursor-pointer font-mono text-[10px] font-medium text-[#4A6143] hover:text-[#21261E] transition-colors"
            >
              Details →
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={onOpenStudio}
          className="cursor-pointer w-full px-3.5 py-2 text-[11px] text-[#525E4E] hover:bg-[#F6F8F3] flex items-center justify-between gap-2 transition-colors"
        >
          <span className="truncate">
            Held-out {heldOutPct !== null ? `${heldOutPct}%` : "--"}
            {gapPct !== null ? ` · Gap ${gapPct}%` : ""} · ${costUsd.toFixed(3)}
          </span>
          <span className="font-mono text-[10px] text-[#4A6143] font-semibold shrink-0">
            {passedCount}/{totalCount}
          </span>
        </button>
      )}
    </div>
  );
}
