# 07 — Low-Latency, Reliable & Scalable Vercel Architecture

## 1. System Topology

```mermaid
flowchart LR
  U["Student Browser (Next.js + Zustand + AudioWorklet)"] -->|SSE Stream / Tool Calls| V["Vercel App Router (Edge & Serverless)"]
  V -->|Hot Context <15ms| R["Upstash Redis (Cache + Rate Limit)"]
  V -->|SQL + pgvector| DB["Supabase Postgres"]
  V -->|Primary LLM + Fallback| LLM["Gemini 2.5 Flash / Fallback Provider"]
  V -->|Mint Ephemeral Token <60ms| VT["/api/voice/session (Edge)"]
  U <-->|Direct WebRTC / Realtime Audio (Full-Duplex)| RT["Gemini Multimodal Live API / LiveKit Cloud"]
```

## 2. Solving Full-Duplex Multilingual Voice on Vercel

Vercel Serverless and Edge Functions are request-response/streaming HTTP environments—they **cannot** host long-lived bidirectional raw WebSockets. Trying to proxy audio through Vercel adds latency and hits function timeouts.

### The Production Pattern: Ephemeral Token + Direct Browser Realtime Link

1. User clicks **`[ LIVE VOICE ]`**.
2. Browser calls `POST /api/voice/session` on Vercel Edge with `{ chatId, preferredLanguage }`.
3. Vercel Edge loads the student's compact memory summary from Redis, constructs the `voice_duplex` system prompt, mints a **short-lived ephemeral token** (valid 60s, never exposing your master API key), and returns `{ token, endpoint, sessionConfig }`.
4. Browser opens a **direct bidirectional audio stream** to the Realtime Voice endpoint:
   - **Option A (Recommended for Hackathons — Single-Model Lowest Latency):** **Gemini Multimodal Live API** (native audio-in -> audio-out, handles English, Hindi, Hinglish, Marathi, etc. natively without a separate STT -> LLM -> TTS waterfall; ~250–400ms turn-around).
   - **Option B (Modular STT + LLM + TTS):** **LiveKit Cloud** (free hackathon tier, WebRTC with TURN fallback) + **Deepgram Nova-3** (multilingual streaming STT) + **Gemini 2.5 Flash / Groq** + **Cartesia Sonic 2** or **ElevenLabs Flash v2.5** (ultra-low-latency multilingual TTS).

### Client-Side Full-Duplex & Barge-In Mechanics (`lib/voice/duplexEngine.ts`)

1. **Capture:** `navigator.mediaDevices.getUserMedia({ audio: { sampleRate: 16000, channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })` fed into an `AudioWorkletNode` emitting 20ms PCM chunks.
2. **Playback:** Incoming 24kHz PCM audio chunks are scheduled seamlessly on a Web Audio `AudioContext` ring buffer.
3. **Instant Barge-In (< 80ms):**
   - Local energy/VAD detector (or server `interrupted` event) detects the user speaking while `isAssistantSpeaking === true`.
   - Client **immediately stops all queued `AudioBufferSourceNode`s** and clears the playback ring buffer.
   - Sends an `interrupt` frame to the realtime session so generation halts immediately.
4. **Venue Wi-Fi Fallback:** If WebRTC/Realtime handshake fails within 3 seconds, UI automatically offers **Push-to-Talk Mode** (records audio blob -> `/api/voice/fallback` REST STT + LLM + streaming TTS) so your demo never dies on restrictive Wi-Fi.

## 3. Low-Latency Engineering Checklist

- **Regional Co-Location:** Pin Vercel functions (`export const preferredRegion = ['bom1', 'sin1'];` in `route.ts` for India/APAC, or nearest to your hackathon) and create your Supabase & Upstash Redis instances in the **same AWS region** (`ap-south-1` Mumbai).
- **Non-Blocking Memory Writes:** Always use Next.js `after()` to persist messages, compute embeddings, and update rolling summaries *after* the stream starts/finishes.
- **Zero-Waterfall Context Reads:** Fetch Redis hot cache and `pgvector` memories in parallel via `Promise.all()`.
- **Client-Side Optimistic UI:** Update Pomodoro timers, task checkboxes, and user chat bubbles instantaneously in Zustand before server acknowledgement.
- **Prompt Caching / Compact Prompts:** Keep the Global Preamble + Role Prompt concise (`< 700` tokens) to minimize prefill time.

## 4. Reliability, Scaling & Security

| Concern | Implementation |
| :--- | :--- |
| **LLM Outage / Rate Limit** | Wrap `streamText` in `/lib/ai/router.ts`: try `gemini-2.5-flash` with 8s TTFT timeout → automatically fall back to `gpt-4o-mini` or Groq Llama 3.3 70B. |
| **API Abuse / Hackathon Traffic Spike** | Upstash Ratelimit sliding window (`30 req/min` per guest/user IP on `/api/chat`, `5 req/min` on `/api/voice/session`). |
| **Secret Safety** | All provider keys stay strictly in Vercel Environment Variables. Browser only receives short-lived ephemeral voice tokens. |
| **Observability** | Measure `ttft_ms` on `/api/chat` and send via response header `X-TTFT-Ms` so the Neo-Brutalist top bar shows live latency. |

## 5. Required Environment Variables (`.env.local` & Vercel)

```bash
# Primary AI & Voice
GOOGLE_GENERATIVE_AI_API_KEY=
OPENAI_API_KEY=              # Optional fallback LLM

# Database (Supabase)
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# Hot Cache & Rate Limiting (Upstash Redis)
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=

# Optional Modular Voice (Only if using Option B)
LIVEKIT_API_KEY=
LIVEKIT_API_SECRET=
DEEPGRAM_API_KEY=
CARTESIA_API_KEY=
```
