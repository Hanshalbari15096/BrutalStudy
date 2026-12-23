import { NextResponse } from "next/server";
import { getBenchmarkTasks, type BenchmarkSplit } from "@/lib/optimizer/benchmarks";
import { evaluateConfigOnSplit } from "@/lib/optimizer/controller";
import { analyzeFailures, groupFailurePatterns } from "@/lib/optimizer/failures";
import {
  ensureBaselineVersion,
  updateVersionMetrics,
} from "@/lib/optimizer/store";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      split?: string;
    };
    const split: BenchmarkSplit = body.split === "heldout" ? "heldout" : "dev";

    const current = ensureBaselineVersion();
    const result = evaluateConfigOnSplit({
      split,
      config: current.config,
      versionId: current.versionId,
      persistTraces: true,
    });

    if (split === "dev") {
      updateVersionMetrics(current.versionId, { devMetrics: result.metrics });
    } else {
      updateVersionMetrics(current.versionId, { heldoutMetrics: result.metrics });
    }

    const tasks = getBenchmarkTasks(split);
    const diagnoses = analyzeFailures(tasks, result.traces);
    const failurePatterns = groupFailurePatterns(diagnoses);

    return NextResponse.json({
      versionId: current.versionId,
      configHash: result.configHash,
      split,
      metrics: result.metrics,
      failurePatterns,
      tracesCount: result.traces.length,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Evaluation failed." },
      { status: 500 }
    );
  }
}
