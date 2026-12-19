# BrutalStudy

An AI-powered study workspace built with **Next.js 15**, **React 19**, **Tailwind CSS v4**, and the **Vercel AI SDK** — designed for fast doubt solving, visual handwritten-style flashcards, instant quizzes, exam-day survival planning, assignment grading, and multilingual voice tutoring.

---

## Key Features

### 1. Multi-Role AI Study Chat
Switch between specialized study modes right from the workspace header or slash commands:
- **Doubt Solver** (`/doubt`) — clear step-by-step conceptual explanations with LaTeX (`KaTeX`) math rendering.
- **Study Planner** (`/plan`) — builds structured schedules and tasks synced with the Pomodoro timer.
- **Assignment Grader** (`/grade`) — upload handwritten photos, scanned PDFs, or paste text/code; includes handwriting OCR (`/api/grader/ocr`) and detailed rubric-based scorecards.
- **Explainer** (`/explain`) — breaks down hard concepts with analogies and intuition.
- **Jugaad Mode** (`/jugaad`) — 80/20 exam survival cram cards with **Things to Do** and **Things to Avoid** interactive checklists, memory hooks/mnemonics, copyable formula blocks, and one-click Print / PDF.
- **Voice Tutor** (`/voice`) — live multilingual (English / Hindi / Hinglish) voice tutor with barge-in, AudioWorklet 16kHz resampling, Push-to-Talk fallback, and voice-triggered tools (Pomodoro & memory).

### 2. Visual Flashcard Maker (Handwritten Notes Style)
Upload photos of handwritten notes, capture from your camera, paste screenshots (`Ctrl+V`), drop PDFs (rendered client-side via `pdfjs-dist`), or paste text — and generate pastel, handwritten-style revision flashcards inspired by modern study sheets:
- **Decks Grid** — subject tabs (`All`, `Phy`, `Chem`, `Math`, `Other`), stacked paper decks with pastel borders, search, and topic/card counts.
- **Chapter Topics Grid** — filter pills (`All Cards`, `Revise`, `Bookmarks`, `Not Seen`) with live miniaturized card previews.
- **Card Viewer** — brush-script titles (`Caveat`), readable handwritten body font (`Patrick Hand`), numbered pastel sections, washi-taped sticky-note **Examples** boxes, yellow callout highlights, inline `KaTeX` equations, hand-drawn SVG doodle diagrams, and a dashed pink **Remember** checklist.
- Pre-seeded with a sample **Electrostatics** deck; generated decks persist in `localStorage`.

### 3. Interactive Quiz Maker
Create instant multiple-choice quizzes from a topic name, pasted notes, or uploaded handwritten note photos/PDFs:
- Tabbed submission (`Upload a file` with drag-and-drop | `Paste text`), optional subject auto-detection, and title.
- Choose **Customize** (5 / 8 / 10 questions + `easy` / `medium` / `hard`) or **Make the quiz straight away** (auto 5 medium questions).
- Instant right/wrong feedback with explanations, progress bar, final score summary, accuracy badge, full review list, and one-click retry.

### 4. Smart Voice Tutor Routing (OmniRoute-First)
The Voice Tutor strictly respects your gateway preference:
- **If OmniRoute is running/reachable** → all voice endpoints (`/api/voice/session`, `/api/voice/fallback`, `/api/voice/dictate`) route through **OmniRoute** and **bypass your Gemini API key completely**.
- **If and only if no OmniRoute server is present** → the Voice Tutor falls back to your Gemini key (`GOOGLE_GENERATIVE_AI_API_KEY` / `GEMINI_API_KEY`).
- The Voice Tutor header displays a live badge (`OMNIROUTE` or `GEMINI KEY`) showing which provider is active.

### 5. Pomodoro Timer & OpenCode Widget
Built-in right rail with a persistent Pomodoro timer (focus / short break / long break) and optional OpenCode task integration.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| Framework | Next.js 15 (App Router, Turbopack), React 19, TypeScript |
| Styling & Motion | Tailwind CSS v4, `motion/react`, `lucide-react` |
| Math & Markdown | `react-markdown`, `remark-math`, `rehype-katex`, `katex` |
| PDF & OCR | `pdfjs-dist` (client-side rendering & text extraction) |
| AI Orchestration | Vercel AI SDK (`ai`), `@ai-sdk/google`, `@ai-sdk/openai`, `@ai-sdk/anthropic`, `@google/genai` |
| Gateways | OmniRoute (primary when reachable), FCC proxy, direct Gemini / OpenAI / Groq fallbacks |
| State & Storage | Zustand, `localStorage` (visual flashcards), optional Supabase (`pgvector`) + Upstash Redis |

---

## Getting Started

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables
Copy `.env.example` to `.env.local` and fill in the keys you use:

```bash
cp .env.example .env.local
```

| Variable | Purpose |
| :--- | :--- |
| `OMNIROUTE_API_KEY` (or `omniroute_key`) | Primary multi-model OpenAI-compatible gateway key |
| `OMNIROUTE_BASE_URL` | OmniRoute endpoint (default local: `http://127.0.0.1:20128/v1`) |
| `OMNIROUTE_DEFAULT_MODEL` | Default OmniRoute model (default: `auto`) |
| `GOOGLE_GENERATIVE_AI_API_KEY` / `GEMINI_API_KEY` | Gemini API key (used for OCR, flashcards, quizzes, and Voice Tutor **only when OmniRoute is not present**) |
| `GEMINI_LIVE_MODEL` | Optional override for live voice model (default: `gemini-3.8-live`) |
| `FCC_BASE_URL` / `FCC_AUTH_TOKEN` | Optional `free-claude-code` Anthropic-compatible proxy |
| `OPENAI_API_KEY` / `GROQ_API_KEY` | Optional extra fallback LLM providers |
| `NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | Optional Postgres persistence (falls back to in-memory/local mode if empty) |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Optional Redis hot-cache & rate limiting (falls back to in-memory if empty) |

### 3. Run the development server
```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### 4. Type-check & build
```bash
npx tsc --noEmit
npm run build
npm run start
```

---

## Project Structure

```text
app/
  api/
    chat/                 # Streaming multi-role study chat
    chats/                # Thread CRUD
    flashcards/generate/  # Multimodal handwritten-notes → visual flashcards API
    grader/ocr/           # Vision OCR for handwritten assignments & PDFs
    grades/               # Saved grade reports
    memory/               # Chat & global memory facts
    models/               # Provider & model discovery
    opencode/             # OpenCode integration endpoints
    pomodoro/             # Pomodoro session tracking
    quiz/generate/        # Topic / notes / photo → MCQ quiz API
    revision/             # Revision cards API
    voice/
      session/            # Live voice token (OmniRoute-gated)
      fallback/           # Push-to-Talk voice turn (OmniRoute-gated)
      dictate/            # Audio dictation (OmniRoute-gated)
  globals.css             # Theme tokens, print styles & handwritten font stacks
  layout.tsx              # Root layout & Google Fonts (Inter, JetBrains Mono, Caveat, Patrick Hand)
components/
  chat/                   # Chat feed, command input, markdown & role switcher
  grader/                 # Grader upload modal & scorecard
  jugaad/                 # Exam survival banner & cram card with checklists
  layout/                 # Main workspace shell (sidebar, header, right rail)
  opencode/               # OpenCode task widget
  pomodoro/               # Pomodoro timer widget
  study/
    VisualFlashcardCanvas.tsx  # Handwritten visual flashcard renderer + SVG doodles
    VisualFlashcardStudio.tsx  # Decks grid, topics grid, viewer & note uploader
    QuizStudio.tsx             # Interactive MCQ quiz maker & runner
    StudyPlanCard.tsx          # Generated study plans
  voice/
    VoiceDuplexOverlay.tsx     # Full-duplex & Push-to-Talk voice overlay
lib/
  ai/                     # Prompts, router, tools, OmniRoute & FCC clients
  study/
    visualFlashcard.ts    # Zod schemas, pastel themes, sample deck & storage
  voice/
    duplexEngine.ts       # WebSocket audio engine, jitter buffer & barge-in VAD
public/
  audio/pcm-processor.js  # Continuous-phase 16kHz AudioWorklet resampler
spec/                     # Original architecture & design specs
```

---

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Next.js dev server with Turbopack |
| `npm run build` | Build production bundle |
| `npm run start` | Run production server |
| `npm run lint` | Run Next.js ESLint checks |
| `npx tsc --noEmit` | Run strict TypeScript type check |

---

## License

See [LICENSE](./LICENSE) for details.
