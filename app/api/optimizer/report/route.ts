import { NextResponse } from "next/server";
import { buildPs02Report } from "@/lib/optimizer/report";
import { ensureBaselineVersion } from "@/lib/optimizer/store";

export const runtime = "nodejs";

export async function GET() {
  try {
    await ensureBaselineVersion();
    const report = await buildPs02Report();
    return NextResponse.json(report);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to build PS02 report." },
      { status: 500 }
    );
  }
}
