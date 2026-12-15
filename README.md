# Study Agent Blueprint (Neo-Brutalist Hackathon Edition)

A complete, phase-by-phase architectural blueprint and specification kit for building a **low-latency, reliable, scalable, Neo-Brutalist AI Study Agent** hosted on **Vercel**—featuring 7 specialized study roles, chat-wise persistent memory, Pomodoro planning, exam-day **Jugaad Mode**, and a **full-duplex multilingual voice assistant**.

## Hosting on Vercel (Free) & Connecting Models

The Next.js 15 app (`brutalstudy-ai`) runs on Vercel Hobby (free tier) with **zero required environment variables** (built-in in-memory fallbacks handle chats, plans, SM-2 decks, and rate limits when Supabase/Redis are not configured).

Once deployed, you can connect models in any of three ways without redeploying:

1. **API Keys in the Browser (BYOK):** Click **Keys & Proxy → API Keys (Vercel BYOK)** in the app header to enter your own **Google Gemini**, **OpenAI**, or **Groq** API key. Keys stay in your browser's `localStorage` and unlock chat, tools, and (with Gemini) Live Voice.
2. **FCC Multi-Model Proxy (Live Demo Mode):** Keep the Vercel site in **`FCC: STANDBY`** with no keys, then during your demo start FCC locally (`127.0.0.1:8082`), expose it with `cloudflared tunnel --url http://127.0.0.1:8082`, and paste the `https://....trycloudflare.com` URL under **Keys & Proxy → FCC & Proxy**.
3. **Server Environment Variables (Optional):** Set `GOOGLE_GENERATIVE_AI_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY`, or `FCC_BASE_URL` in **Vercel Project Settings → Environment Variables** (see `.env.example`).

## Folder Contents (`spec/`)

| File | Purpose |
| :--- | :--- |
| `POC-MEMO.md` | Pre-build architecture memo, latency budget, full-duplex-on-Vercel solution, and 30-min POC checklist |
| `00-overview.md` | Product vision, feature matrix, tech stack, and hackathon scope boundaries |
| `01-data-and-sync.md` | Postgres + `pgvector` schema (SQL DDL), Pomodoro/SM-2 tables, and optimistic sync strategy |
| `02-agent-and-tools.md` | Production-ready **system prompts for all 7 roles** + Zod/JSON tool schemas |
| `03-memory-and-context.md` | 3-tier chat-wise & cross-chat memory pipeline, token budgets, and async extraction |
| `04-commands-and-skills.md` | Slash commands (`/doubt`, `/plan`, `/pomodoro`, `/revise`, `/grade`, `/explain`, `/jugaad`, `/voice`) & workflows |
| `05-review-video.md` | Hackathon 2–3 min demo video storyboard, live barge-in voice script, and judging checklist |
| `06-ui-design.md` | Neo-Brutalism design tokens, Tailwind config, component wireframes, and voice/Pomodoro UI specs |
| `07-architecture.md` | Vercel Edge/Serverless topology, direct WebRTC full-duplex voice pipeline, fallbacks, and scaling |
| `08-milestones.md` | Build-wise Phase 0 → Phase 6 roadmap with copy-paste prompts for your AI coding agent |

## How to Build Phase-by-Phase with Your AI Coding Agent

Do **not** ask your coding agent to build the entire app in one shot. Follow this loop:

1. **Read `POC-MEMO.md` first** and run the 30-minute POC smoke tests (Vercel deploy + Edge streaming + Voice token).
2. Place this entire folder inside your project repo as `docs/blueprint/` (or `specs/`).
3. Open `08-milestones.md` and start at **Phase 0**.
4. Copy the **Agent Prompt** for the current phase into your coding agent (Cursor, Claude Code, Windsurf, etc.), referencing only the relevant `.md` files for that phase.
5. Verify every **Exit Criterion** in `08-milestones.md` before committing (`git commit`) and moving to the next phase.
