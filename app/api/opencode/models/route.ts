import { NextResponse } from "next/server";
import { discoverOpenCodeModels } from "@/lib/ai/opencode";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const query = url.searchParams.get("q") ?? undefined;
  const forceRefresh = url.searchParams.get("refresh") === "1";

  const result = await discoverOpenCodeModels({
    query,
    forceRefresh,
  });

  return NextResponse.json(result);
}
