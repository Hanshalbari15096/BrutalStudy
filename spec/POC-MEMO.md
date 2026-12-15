# Pre-Build Architecture Memo & POC Plan

**Project:** Neo-Brutalist AI Study Agent (Hackathon Build)  
**Target Hosting:** Vercel (Next.js App Router)  
**Primary Constraints:** Sub-second perceived latency, true full-duplex multilingual voice, reliable under live hackathon judging, buildable incrementally in phases.

---

## 1. Executive Decision Summary

Building a multi-role study agent with full-duplex voice on Vercel is completely achievable for a hackathon—**provided we avoid the #1 serverless trap**: attempting to proxy persistent bidirectional audio WebSockets through Vercel Serverless Functions.

### Key Architectural Decisions

1. **Text Chat & Study Tools on Vercel Edge/Node Streaming:** All text roles (Doubt Solver, Study Planner, Revision Coach, Assignment Grader, Step-by-Step Explainer, Jugaad Mode) run via Next.js Route Handlers using the **Vercel AI SDK** (`streamText` + structured tool calls) backed by a low-latency model (`gemini-2.5-flash`, with automatic fallback to `gpt-4o-mini` or Groq-hosted Llama).
2. **True Full-Duplex Multilingual Voice via Direct Client-to-Realtime Connection:** Vercel Edge mints a short-lived ephemeral session token (`/api/voice/session`, ~50ms). The browser connects **directly** over WebRTC / Realtime WebSocket to **Gemini Multimodal Live API** (Option A, fastest to ship) or **LiveKit Cloud + Deepgram Nova-3 + Cartesia Sonic 2** (Option B, modular STT/TTS). This bypasses Vercel function timeouts completely and delivers **250–450ms audio round-trip latency** with native **barge-in** (interrupting the AI mid-sentence).
3. **Non-Blocking Chat-Wise Memory:** Never make the user wait for memory extraction. Stream the AI's reply immediately, then run memory extraction and rolling chat summarization asynchronously inside Next.js `after()` (or a fire-and-forget background job) writing to **Supabase Postgres + `pgvector`** and **Upstash Redis**.
4. **Neo-Brutalist UI as a Speed Advantage:** Neo-Brutalism relies on pure CSS (`3px` black borders, hard offset shadows, high-contrast flat fills, monospace metrics)—zero heavy blur filters, zero complex 3D assets, instant visual distinctiveness for hackathon judges, and crisp readability.

---

## 2. Target Latency Budget

| Interaction | Target Budget | How We Hit It |
| :--- | :--- | :--- |
| Text Chat TTFT (Time to First Token) | **< 450 ms** | Regional Vercel deployment (`bom1` / `sin1`), Redis hot context, `gemini-2.5-flash` streaming |
| Memory Retrieval (Chat-wise + Vector) | **< 120 ms** | Redis for last 12 turns + chat summary; Supabase `pgvector` HNSW index for top-5 student facts |
| Pomodoro / Planner Tool Action | **< 50 ms UI** | Optimistic Zustand state update in browser + async DB sync |
| Full-Duplex Voice Turn-Around | **< 400 ms** | Direct browser WebRTC/Realtime audio stream (16kHz PCM in / 24kHz out) + client-side VAD |
| Voice Barge-In (Interrupt Stop) | **< 80 ms** | Client-side `AudioWorklet` immediately flushes playback queue on speech detection + sends interrupt signal |

---

## 3. 30-Minute Pre-Build POC Checklist

Before writing full UI or database code, validate the three riskiest technical pieces in isolation:

### POC 1: Vercel Edge Streaming + Structured Tool Call (10 mins)
- Deploy a minimal Next.js 15 app to Vercel with `/api/chat` using Vercel AI SDK.
- Verify streaming response TTFT in your target region and confirm a dummy `control_pomodoro_timer` tool call renders on the client.
- **Pass criteria:** Streaming starts in `< 600ms` on live Vercel URL; tool call payload parses cleanly.

### POC 2: Full-Duplex Voice Token & Barge-In Loop (15 mins)
- Build `/api/voice/session` to return an ephemeral token.
- Connect a barebones browser page with `getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })`.
- Speak in English, switch mid-sentence to Hindi/Hinglish, and interrupt the model while it is speaking.
- **Pass criteria:** Audio playback halts immediately (`< 100ms`) when you speak; model responds accurately in the same language without echoing itself.

### POC 3: Chat-Wise Memory Persistence (5 mins)
- Spin up Supabase (free tier) + Upstash Redis (free tier).
- Insert a mock student fact ("Struggles with dynamic programming memoization") and verify retrieval injects into the Doubt Solver system prompt on the next turn.
- **Pass criteria:** Second chat turn explicitly references the saved fact without the user repeating it.

---

## 4. Hackathon Risk Register & Mitigations

| Risk | Likelihood | Mitigation |
| :--- | :--- | :--- |
| Hackathon venue Wi-Fi blocks WebRTC UDP ports | Medium | Enable TURN/TCP fallback (LiveKit/WebRTC) + one-click fallback to Push-to-Talk (Whisper/Deepgram REST + streaming TTS) |
| Primary LLM rate-limit or spike during live demo | Medium | Built-in model fallback wrapper in `/lib/ai/router.ts` (`gemini-2.5-flash` → fallback provider) |
| Acoustic echo triggers false barge-in on laptop speakers | High | Enforce browser AEC (`echoCancellation: true`), tune VAD threshold, and recommend headphones or echo-gated VAD during demo |
| Scope creep trying to build everything at once | High | Follow `08-milestones.md` strictly—ship a working end-to-end vertical slice by Phase 2 |
