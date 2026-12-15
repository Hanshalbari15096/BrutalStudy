import { NextResponse } from "next/server";

export const runtime = "edge";

export async function GET() {
  const fccConfigured = Boolean(
    process.env.FCC_BASE_URL ||
      process.env.ANTHROPIC_BASE_URL ||
      !process.env.VERCEL
  );
  const googleConfigured = Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY);
  const openaiConfigured = Boolean(process.env.OPENAI_API_KEY);
  const groqConfigured = Boolean(process.env.GROQ_API_KEY);

  return NextResponse.json({
    status: "ok",
    service: "brutalstudy-ai",
    region: process.env.VERCEL_REGION ?? "local",
    runtime: "edge",
    aiConfigured: googleConfigured || openaiConfigured || groqConfigured || fccConfigured,
    fccConfigured,
    providers: {
      google: googleConfigured,
      openai: openaiConfigured,
      groq: groqConfigured,
      fcc: fccConfigured,
    },
    timestamp: new Date().toISOString(),
  });
}
