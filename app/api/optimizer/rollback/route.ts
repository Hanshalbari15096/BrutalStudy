import { NextResponse } from "next/server";
import { rollbackVersion } from "@/lib/optimizer/store";

export const runtime = "nodejs";

export async function POST() {
  try {
    const target = await rollbackVersion();
    return NextResponse.json({
      rolledBackTo: target.versionId,
      version: target,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Rollback failed." },
      { status: 400 }
    );
  }
}
