import { NextResponse } from "next/server";
import { runAutonomousOptimizationLoop } from "@/lib/optimizer/controller";

export const runtime = "nodejs";
// Live LLM execution takes minutes; on Vercel this maps to the max allowed
// for the plan (hobby caps at 60s — use sim mode there for full loops).
export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      maxIterations?: number;
      maxCandidatesPerIteration?: number;
      heldoutCheck?: boolean;
      unseenCheck?: boolean;
      mode?: "live" | "sim" | "auto";
    };

    const result = await runAutonomousOptimizationLoop({
      maxIterations:
        typeof body.maxIterations === "number"
          ? Math.max(1, Math.min(12, Math.floor(body.maxIterations)))
          : 8,
      maxCandidatesPerIteration:
        typeof body.maxCandidatesPerIteration === "number"
          ? Math.max(1, Math.min(5, Math.floor(body.maxCandidatesPerIteration)))
          : 3,
      heldoutCheck: body.heldoutCheck !== false,
      unseenCheck: body.unseenCheck !== false,
      mode: body.mode === "live" || body.mode === "sim" ? body.mode : "auto",
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Optimization loop failed." },
      { status: 500 }
    );
  }
}
