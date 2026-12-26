import { NextResponse } from "next/server";
import {
  BENCHMARK_SPLIT_SIZES,
  DEV_BENCHMARK_TASKS,
} from "@/lib/optimizer/benchmarks";
import { DEFAULT_PROMOTION_GATE } from "@/lib/optimizer/controller";
import { analyzeFailures, groupFailurePatterns } from "@/lib/optimizer/failures";
import { buildPs02Report } from "@/lib/optimizer/report";
import {
  ensureBaselineVersion,
  getExperimentHistory,
  listVersions,
} from "@/lib/optimizer/store";
import { getOptimizerStorage } from "@/lib/optimizer/storage";
import { queryTraces, getRecentTraces } from "@/lib/optimizer/traces";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET() {
  try {
    const current = await ensureBaselineVersion();
    const versions = await listVersions();
    const allTraces = await queryTraces({ limit: 5000 });
    const recentTraces = await getRecentTraces(40);
    const history = await getExperimentHistory(60);

    const currentDevTraces = allTraces
      .filter(
        (t) =>
          t.split === "dev" &&
          t.source === "benchmark" &&
          t.configHash === current.configHash
      )
      .slice(-DEV_BENCHMARK_TASKS.length);

    const diagnoses = await analyzeFailures(DEV_BENCHMARK_TASKS, currentDevTraces, {
      allowLlm: false, // dashboard reads must not spend tokens
    });
    const failurePatterns = groupFailurePatterns(diagnoses);

    const liveTracesCount = allTraces.filter((t) => t.source === "live_chat").length;

    let metaUsage;
    try {
      metaUsage = await getOptimizerStorage().getMetaUsageSummary();
    } catch {
      metaUsage = null;
    }

    return NextResponse.json({
      currentVersion: current,
      versions,
      history,
      recentTraces,
      failurePatterns,
      ps02Report: await buildPs02Report(),
      gate: DEFAULT_PROMOTION_GATE,
      metaUsage,
      stats: {
        totalVersions: versions.length,
        totalTraces: allTraces.length,
        liveTraces: liveTracesCount,
        devBenchmarkSize: BENCHMARK_SPLIT_SIZES.dev,
        heldoutBenchmarkSize: BENCHMARK_SPLIT_SIZES.heldout,
        unseenBenchmarkSize: BENCHMARK_SPLIT_SIZES.unseen,
        storageBackend: getOptimizerStorage().backend,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load optimizer status." },
      { status: 500 }
    );
  }
}
