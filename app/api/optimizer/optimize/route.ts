import { NextResponse } from "next/server";
import { runAutonomousOptimizationLoop } from "@/lib/optimizer/controller";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      maxIterations?: number;
      maxCandidatesPerIteration?: number;
      heldoutCheck?: boolean;
    };

    const result = runAutonomousOptimizationLoop({
      maxIterations:
        typeof body.maxIterations === "number"
          ? Math.max(1, Math.min(12, Math.floor(body.maxIterations)))
          : 8,
      maxCandidatesPerIteration:
        typeof body.maxCandidatesPerIteration === "number"
          ? Math.max(1, Math.min(5, Math.floor(body.maxCandidatesPerIteration)))
          : 3,
      heldoutCheck: body.heldoutCheck !== false,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Optimization loop failed." },
      { status: 500 }
    );
  }
}
