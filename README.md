<p align="center">
  <img src="public/logos/brutalstudy-lizard-favicon.png" alt="BrutalStudy Logo" width="140" />
</p>

<h1 align="center">BrutalStudy</h1>

<p align="center">
  <strong>Self-Evaluating &amp; Self-Improving AI Study Workspace (PS02)</strong>
</p>

<p align="center">
  <a href="https://nextjs.org/"><img src="https://img.shields.io/badge/Next.js-15-000000?logo=next.js&logoColor=white" alt="Next.js 15" /></a>
  <a href="https://react.dev/"><img src="https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white" alt="React 19" /></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white" alt="TypeScript" /></a>
  <a href="https://tailwindcss.com/"><img src="https://img.shields.io/badge/Tailwind_CSS-v4-4D6943?logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" /></a>
  <a href="#-ps02-self-improvement-engine"><img src="https://img.shields.io/badge/PS02-Self--Improving_Agent-4D6943" alt="PS02 Self-Improving Agent" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-7E9775" alt="MIT License" /></a>
</p>

BrutalStudy is an AI-powered study workspace built around a **closed-loop self-evaluating and self-improving AI agent** (`PS02`). Alongside multi-role doubt solving, handwritten-style visual flashcards, instant quizzes, exam-day survival planning, assignment grading, and multilingual voice tutoring, the agent continuously evaluates its performance, diagnoses recurring failure patterns, proposes bounded configuration improvements, validates them on an unseen held-out split, and promotes or rolls back immutable versions automatically.

---

## ✨ Key Features

- **Autonomous Self-Improving Agent (PS02)** — Closed feedback loop (`Benchmark → Trace → Evaluate → Diagnose → Optimize → Gate → Promote / Rollback`) with immutable SHA-256-hashed `AgentConfig` versions and redacted trace storage
- **Self-Improving Agent Studio** — Tactile botanical dashboard with the **Living Orbit** loop dial, **5-Petal Readiness Compass** radar, **Policy Switchboard**, **Failure Specimen Tray**, **Botanical Version Lineage**, **Horizon Convergence Ribbon**, **Token & Yield Ledger**, and **Dark Studio Trace Waveform**
- **Sunlit Companion HUD Widget** — Collapsible live right-rail widget showing Held-Out score, recurring failure reduction, `PS02 Gate X/5`, and one-click **Run Optimization** / **Rollback**
- **Multi-Role AI Study Chat** — Switch via header or slash commands: **Doubt Solver** (`/doubt`), **Study Planner** (`/plan`), **Revision Coach** (`/revise`), **Assignment Grader** (`/grade`), **Explainer** (`/explain`), **Jugaad Mode** (`/jugaad`), and **Voice Tutor** (`/voice`)
- **Visual Flashcard Maker** — Upload handwritten photos, camera captures, screenshots, or PDFs (`pdfjs-dist`) to generate pastel handwritten-style decks (`Caveat` + `Patrick Hand` + inline `KaTeX` + SVG doodles)
- **Interactive Quiz Maker** — Generate 5 / 8 / 10 MCQ quizzes (`easy` / `medium` / `hard`) from notes, topics, or uploaded photos/PDFs with instant explanations and score review
- **Multilingual Voice Tutor (OmniRoute-First)** — Full-duplex English / Hindi / Hinglish voice tutor with barge-in, 16kHz AudioWorklet resampling, Push-to-Talk fallback, and voice-triggered tools
- **Pomodoro Timer & OpenCode Widget** — Persistent right-rail focus timer synced with study plans and optional OpenCode task integration

---

## 🏗 Architecture

```text
Student Browser (Next.js 15 / React 19 / Tailwind CSS v4)
   │
   ├── Multi-Role Study Chat ───────> /api/chat
   │      ├── Injects active promoted AgentConfig overlay
   │      ├── Streams via OmniRoute → Gemini / OpenAI / Groq / FCC
   │      └── Logs redacted live-chat trace (non-blocking after())
   │
   ├── Studios & Widgets ───────────> Flashcards / Quizzes / OCR / Voice
   │
   └── Self-Improving Agent Studio ─> /api/optimizer/*
          │
          ▼
   ┌──────────────────────────────────────────────────────────────┐
   │          PS02 Closed-Loop Self-Improvement Engine            │
   │                                                              │
   │  Dev Benchmark (12 tasks) ──> Runner ──> Trace Store (JSONL) │
   │         │                                 (tool calls +      │
   │         ▼                                  intermediate out) │
   │  Deterministic Evaluator ──> Failure Analyzer (Taxonomy)     │
   │         │                                                    │
   │         ▼                                                    │
   │  Bounded Candidate Optimizer (prompts, tools, workflow only) │
   │         │                                                    │
   │         ▼                                                    │
   │  Promotion Gate ──> Held-Out Check (6 unseen tasks)          │
   │         │                                                    │
   │         └──> Promote Immutable Version (v001, v002, ...)     │
   │              or Auto-Rollback on Regression                  │
   └──────────────────────────────────────────────────────────────┘
```

### Safety Rules
- The optimizer may edit **only** bounded `AgentConfig` fields (prompt additions, tool priority/descriptions, workflow flags, temperature).
- The evaluator, benchmarks, and `ALLOWED_STUDY_TOOLS` allowlist live outside `AgentConfig` and can never be modified by the optimizer.
- Held-out tasks are used **solely** as a finalist regression gate and are never fed back into candidate generation.
- Every trace is redacted before hitting `.optimizer/traces.jsonl`.

---

## 🧪 PS02 Self-Improvement Verification

Verified end-to-end via `scripts/verify-ps02.ts` and the Python reference suite (`self-improving-agent/`):

| Criterion | Verified Result |
| :--- | :--- |
| Bounded `AgentConfig` safety guards & allowlist | **PASS** (rejects out-of-scope edits, out-of-bounds retries, unallowed tools) |
| Secret redaction in traces | **PASS** |
| Dev benchmark task success | **0% → 100%** (auto-stopped: `all_dev_tasks_passed`) |
| Held-out unseen task success | **0% → 100% (`+100%`)** |
| Recurring failures reduced | **12 → 0 (`-100%`)** |
| Iterations required | **7 promotions** across **16 candidate tests** (8 iterations) |
| Generalization to unseen tasks | **0% dev/held-out delta gap** |
| Traces with intermediate outputs | **252 / 252 recorded** |
| Token consumption & cost tracking | **1,48,822 tokens · $0.2976** across benchmark runs |
| Immutable version rollback | **PASS** (`v008 → v007`) |
| TypeScript strict check (`npx tsc --noEmit`) | **PASS** (exit code `0`) |
| Python reference suite (`pytest`) | **12 passed** (`100%`) |

---

## 📁 Project Structure

```text
.
├── app/
│   ├── api/
│   │   ├── chat/                 # Streaming chat with active AgentConfig injection + live traces
│   │   ├── optimizer/            # PS02 endpoints (status, evaluate, optimize, report, rollback)
│   │   ├── flashcards/generate/  # Handwritten notes → visual flashcards API
│   │   ├── grader/ocr/           # Vision OCR for handwritten assignments & PDFs
│   │   ├── quiz/generate/        # Notes / topic / photo → MCQ quiz API
│   │   ├── voice/                # OmniRoute-first live voice, fallback & dictation
│   │   └── ...                   # chats, grades, health, memory, models, opencode, pomodoro, revision
│   ├── globals.css               # Botanical theme tokens, studio surfaces & print styles
│   └── layout.tsx                # Root layout, frameless logo favicon & Google Fonts
├── components/
│   ├── optimizer/
│   │   ├── SelfImprovementStudio.tsx  # Full tactile PS02 dashboard (Orbit, Compass, Lineage, Waveform)
│   │   └── SelfImproveWidget.tsx      # Compact right-rail Sunlit Companion HUD widget
│   ├── chat/                     # Chat feed, slash command input, KaTeX markdown & role switcher
│   ├── grader/                   # Upload modal & rubric scorecard
│   ├── jugaad/                   # Exam survival banner & printable cram cards
│   ├── layout/                   # WorkspaceShell (dark sidebar, header, right rail)
│   ├── opencode/                 # OpenCode task widget
│   ├── pomodoro/                 # Persistent Pomodoro timer widget
│   ├── study/                    # Visual flashcards, quiz studio & study plans
│   └── voice/                    # Full-duplex & Push-to-Talk voice overlay
├── lib/
│   ├── optimizer/                # Native TypeScript PS02 engine (config, benchmarks, traces,
│   │                             # evaluator, failures, optimizer, store, controller, report)
│   ├── ai/                       # Prompts, multi-provider router, tools, OmniRoute & FCC clients
│   ├── db/                       # Supabase + Redis repositories with in-memory fallback
│   ├── memory/                   # 3-tier context assembler & post-turn fact extractor
│   ├── study/                    # SM-2 spaced repetition & visual flashcard schemas
│   └── voice/                    # WebSocket duplex audio engine & barge-in VAD
├── public/
│   ├── logos/                    # Palette-matched frameless lizard logos & favicon
│   └── audio/pcm-processor.js    # Continuous-phase 16kHz AudioWorklet resampler
├── scripts/
│   └── verify-ps02.ts            # End-to-end PS02 verification suite
├── self-improving-agent/         # Reference Python package (`agent-opt` CLI + 12 pytest tests)
└── spec/                         # Architecture & design specifications
```

Runtime state under `.optimizer/` (traces, immutable version JSONs, experiment history) is intentionally excluded from Git.

---

## 🚀 Quick Start

### Prerequisites
- Node.js 20+ and npm
- Optional: Python 3.11+ (only if running the `self-improving-agent/` CLI reference package)
- Optional: OmniRoute (`http://127.0.0.1:20128/v1`) or a Gemini / OpenAI / Groq API key

### 1. Clone & Install
```bash
git clone https://github.com/Hanshalbari15096/BrutalStudy.git
cd BrutalStudy
npm install
```

### 2. Configure Environment
```bash
cp .env.example .env.local
```

| Variable | Purpose |
| :--- | :--- |
| `OMNIROUTE_API_KEY` | Primary OpenAI-compatible multi-model gateway key |
| `OMNIROUTE_BASE_URL` | OmniRoute endpoint (default: `http://127.0.0.1:20128/v1`) |
| `OMNIROUTE_DEFAULT_MODEL` | Default OmniRoute model (default: `auto`) |
| `GOOGLE_GENERATIVE_AI_API_KEY` / `GEMINI_API_KEY` | Used for OCR, flashcards, quizzes, and Voice Tutor fallback when OmniRoute is offline |
| `FCC_BASE_URL` / `FCC_AUTH_TOKEN` | Optional `free-claude-code` proxy |
| `OPENAI_API_KEY` / `GROQ_API_KEY` | Optional extra LLM fallbacks |
| `NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | Optional Postgres persistence (in-memory fallback if empty) |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Optional Redis cache & rate limiting (in-memory fallback if empty) |

### 3. Run Locally
```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Click **Self-Improve** in the left sidebar or use the **Agent Studio** widget in the right rail to run the optimization loop live.

### 4. Run Python Reference Package (Optional)
```bash
cd self-improving-agent
pip install -e ".[dev]"
pytest -q
```

---

## 🔌 API Endpoints

### PS02 Self-Improving Agent
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/optimizer/status` | Active version, version list, failure patterns, history, traces & PS02 report |
| `POST` | `/api/optimizer/evaluate` | Evaluate active version on `dev` or `heldout` benchmark split |
| `POST` | `/api/optimizer/optimize` | Run the autonomous closed-loop optimizer with promotion gate & held-out check |
| `GET` | `/api/optimizer/report` | Generate the 5-metric PS02 evaluation report |
| `POST` | `/api/optimizer/rollback` | Revert active pointer to the previous known-good version |

### Core Study Workspace
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/chat` | Streaming multi-role study chat with live `AgentConfig` overlay & trace logging |
| `POST` | `/api/flashcards/generate` | Generate visual handwritten-style flashcard decks |
| `POST` | `/api/quiz/generate` | Generate MCQ quizzes from topics, text, images, or PDFs |
| `POST` | `/api/grader/ocr` | Vision OCR for handwritten assignments |
| `GET/POST` | `/api/memory`, `/api/grades`, `/api/revision`, `/api/pomodoro` | Persistence & tool endpoints |
| `POST` | `/api/voice/session`, `/api/voice/fallback`, `/api/voice/dictate` | OmniRoute-first voice tutor endpoints |

---

## 🛠 Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Next.js 15 dev server with Turbopack |
| `npm run build` | Build production bundle |
| `npm run start` | Run production server |
| `npm run lint` | Run ESLint checks |
| `npx tsc --noEmit` | Run strict TypeScript type check |

---

## 🔒 Security and Privacy

- Never commit `.env`, `.env.local`, or API keys.
- All benchmark and live-chat traces pass through `redactSecrets()` before being appended to `.optimizer/traces.jsonl`.
- Runtime optimization state (`.optimizer/`) is gitignored by default.

---

## 📄 License

See [LICENSE](./LICENSE) for details.

---

<p align="center">
  <strong>BrutalStudy — A living, self-improving AI study workspace built with measurable safety.</strong>
</p>
