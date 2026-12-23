import { NextResponse } from "next/server";
import { DEV_BENCHMARK_TASKS, HELDOUT_BENCHMARK_TASKS } from "@/lib/optimizer/benchmarks";
import { DEFAULT_PROMOTION_GATE } from "@/lib/optimizer/controller";
import { analyzeFailures, groupFailurePatterns } from "@/lib/optimizer/failures";
import { buildPs02Report } from "@/lib/optimizer/report";
import {
  ensureBaselineVersion,
  getExperimentHistory,
  listVersions,
} from "@/lib/optimizer/store";
import { getRecentTraces, loadAllTraces } from "@/lib/optimizer/traces";

export const runtime = "nodejs";

export async function GET() {
  try {
    const current = ensureBaselineVersion();
    const versions = listVersions();
    const allTraces = loadAllTraces();
    const recentTraces = getRecentTraces(40);
    const history = getExperimentHistory(60);

    const currentDevTraces = allTraces
      .filter(
        (t) =>
          t.split === "dev" &&
          t.source === "benchmark" &&
          t.configHash === current.configHash
      )
      .slice(-DEV_BENCHMARK_TASKS.length);

    const diagnoses = analyzeFailures(DEV_BENCHMARK_TASKS, currentDevTraces);
    const failurePatterns = groupFailurePatterns(diagnoses);

    const liveTracesCount = allTraces.filter((t) => t.source === "live_chat").length;

    return NextResponse.json({
      currentVersion: current,
      versions,
      history,
      recentTraces,
      failurePatterns,
      ps02Report: buildPs02Report(),
      gate: DEFAULT_PROMOTION_GATE,
      stats: {
        totalVersions: versions.length,
        totalTraces: allTraces.length,
        liveTraces: liveTracesCount,
        devBenchmarkSize: DEV_BENCHMARK_TASKS.length,
        heldoutBenchmarkSize: HELDOUT_BENCHMARK_TASKS.length,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load optimizer status." },
      { status: 500 }
    );
  }
}
