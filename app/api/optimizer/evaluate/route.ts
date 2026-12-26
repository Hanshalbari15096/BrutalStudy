import { NextResponse } from "next/server";
import { getBenchmarkTasks, type BenchmarkSplit } from "@/lib/optimizer/benchmarks";
import { evaluateConfigOnSplit } from "@/lib/optimizer/controller";
import { analyzeFailures, groupFailurePatterns } from "@/lib/optimizer/failures";
import {
  ensureBaselineVersion,
  updateVersionMetrics,
} from "@/lib/optimizer/store";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      split?: string;
      mode?: "live" | "sim" | "auto";
    };
    const split: BenchmarkSplit =
      body.split === "heldout"
        ? "heldout"
        : body.split === "unseen"
          ? "unseen"
          : "dev";

    const current = await ensureBaselineVersion();
    const result = await evaluateConfigOnSplit({
      split,
      config: current.config,
      versionId: current.versionId,
      persistTraces: true,
      mode: body.mode === "live" || body.mode === "sim" ? body.mode : "auto",
    });

    if (split === "dev") {
      await updateVersionMetrics(current.versionId, { devMetrics: result.metrics });
    } else if (split === "heldout") {
      await updateVersionMetrics(current.versionId, { heldoutMetrics: result.metrics });
    }

    const tasks = getBenchmarkTasks(split);
    const diagnoses = await analyzeFailures(tasks, result.traces);
    const failurePatterns = groupFailurePatterns(diagnoses);

    return NextResponse.json({
      versionId: current.versionId,
      configHash: result.configHash,
      split,
      metrics: result.metrics,
      executionMode: result.executionMode,
      simFallbackCount: result.simFallbackCount,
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
