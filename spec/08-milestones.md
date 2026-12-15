# 08 — Build-Wise Implementation Plan (Phase 0 → Phase 6)

**Golden Rule for Your AI Coding Agent:** Execute **one phase at a time**. Do not start the next phase until all Exit Criteria for the current phase pass and are committed to Git.

---

## Phase 0: Pre-Build POC & Repo Bootstrap

**Objective:** Initialize the Next.js 15 + TypeScript + Tailwind v4 repo, install Neo-Brutalist design tokens, deploy a live skeleton to Vercel, and verify streaming latency.

**Files to Create:**
- `app/layout.tsx` (load `Space Grotesk`, `Public Sans`, `JetBrains Mono`)
- `app/globals.css` (Neo-Brutalist utilities from `06-ui-design.md`)
- `app/api/health/route.ts` (Edge health check + region info)
- `app/api/chat/route.ts` (minimal streaming test using Vercel AI SDK)

**Copy-Paste Prompt for Your AI Coding Agent:**
> Read `docs/blueprint/POC-MEMO.md`, `docs/blueprint/00-overview.md`, and `docs/blueprint/06-ui-design.md`. Execute **Phase 0** only: bootstrap a Next.js 15 App Router TypeScript project with Tailwind CSS v4, add the Neo-Brutalist utility classes (`brutal-card`, `brutal-btn`, `brutal-input`, `jugaad-stripes`) and Google Fonts, add `/api/health` and a minimal streaming `/api/chat` route using Vercel AI SDK + Gemini 2.5 Flash. Do NOT build database tables or voice yet.

**Exit Criteria:**
- [ ] `npm run build` passes cleanly with zero TypeScript errors.
- [ ] Live Vercel preview URL loads the Neo-Brutalist shell and streams a test response in `< 600ms`.

---

## Phase 1: Core Neo-Brutalist Workspace & 7-Role Router

**Objective:** Build the 3-pane Neo-Brutalist layout, role switcher bar, slash-command palette, and all 7 system prompts wired into `/api/chat`.

**Files to Create:**
- `lib/ai/prompts.ts` (Global Base Preamble + all 7 role prompts from `02-agent-and-tools.md`)
- `lib/store/useStudyStore.ts` (Zustand store for active chat, active role, messages, latency HUD)
- `components/layout/WorkspaceShell.tsx`
- `components/chat/RoleSwitcher.tsx`, `components/chat/ChatFeed.tsx`, `components/chat/CommandInput.tsx`

**Copy-Paste Prompt for Your AI Coding Agent:**
> Read `docs/blueprint/02-agent-and-tools.md`, `docs/blueprint/04-commands-and-skills.md`, and `docs/blueprint/06-ui-design.md`. Execute **Phase 1** only: build the 3-pane Neo-Brutalist workspace, the 7-role switcher with role-specific accent colors, the `/` slash-command autocomplete menu, and wire all 7 system prompts into `/api/chat`. Include a live monospace `TTFT` badge in the top bar. Keep data in local state for now.

**Exit Criteria:**
- [ ] Switching between all 7 roles updates UI accents and uses the exact corresponding system prompt.
- [ ] Typing `/jugaad`, `/doubt`, `/plan`, `/revise`, `/grade`, `/explain`, `/voice` triggers command autocomplete cleanly.
- [ ] Streaming markdown + math renders crisply in Neo-Brutalist chat bubbles.

---

## Phase 2: Database, Chat-Wise Memory & Doubt Solver / Explainer

**Objective:** Connect Supabase (`Postgres + pgvector`) and Upstash Redis, implement chat-wise persistence, async `after()` memory extraction, and the live **Chat Memory Drawer**.

**Files to Create:**
- `supabase/migrations/001_init.sql` (exact DDL from `01-data-and-sync.md`)
- `lib/db/supabase.ts`, `lib/db/redis.ts`
- `lib/memory/contextAssembler.ts`, `lib/memory/extractor.ts`
- `app/api/chats/route.ts`, `app/api/memory/[id]/route.ts`
- `components/memory/MemoryDrawer.tsx`

**Copy-Paste Prompt for Your AI Coding Agent:**
> Read `docs/blueprint/01-data-and-sync.md` and `docs/blueprint/03-memory-and-context.md`. Execute **Phase 2** only: create the Supabase SQL migration, guest-session cookie helper, Upstash Redis hot-cache reader, parallel context assembler (`pgvector` + Redis), and non-blocking Next.js `after()` memory extractor. Build the right-rail Neo-Brutalist Chat Memory Drawer with one-click fact deletion.

**Exit Criteria:**
- [ ] Creating multiple chats isolates chat-wise memory per thread while sharing global weak topics.
- [ ] Asking a doubt with a misconception populates a live chip in the Memory Drawer within 3 seconds without slowing down chat streaming.
- [ ] Refreshing the page preserves all chats and extracted memory facts.

---

## Phase 3: Study Planner, Live Pomodoro Engine & Revision Coach

**Objective:** Implement tool-controlled Pomodoro timer, persistent study plans/tasks, and SM-2 spaced-repetition flashcards.

**Files to Create:**
- `lib/ai/tools.ts` (Zod schemas for `create_study_plan`, `control_pomodoro_timer`, `schedule_revision_card`, `log_quiz_result`)
- `lib/study/sm2.ts` (SM-2 spaced repetition math)
- `components/pomodoro/PomodoroWidget.tsx` (drift-free `Date.now()` timer persisted in `localStorage`)
- `components/study/StudyPlanCard.tsx`, `components/study/FlashcardDeck.tsx`
- `app/api/pomodoro/route.ts`, `app/api/revision/route.ts`

**Copy-Paste Prompt for Your AI Coding Agent:**
> Read `docs/blueprint/02-agent-and-tools.md` (tools & roles 2–3) and `docs/blueprint/04-commands-and-skills.md`. Execute **Phase 3** only: build the drift-free Neo-Brutalist Pomodoro widget, wire `create_study_plan` and `control_pomodoro_timer` tool calls so the Study Planner agent can create tasks and start/pause the timer directly, and build the SM-2 Revision Coach flashcard deck with due-date scheduling.

**Exit Criteria:**
- [ ] Saying *"Plan my OS exam and start a 25-minute Pomodoro on Deadlocks"* creates tasks AND starts the live countdown timer automatically.
- [ ] Refreshing the browser mid-Pomodoro keeps the exact remaining time intact.
- [ ] Revision Coach creates flashcards and updates `next_review_at` when graded 0–5.

---

## Phase 4: Assignment Grader & Exam-Day Jugaad Mode

**Objective:** Build the rubric-based Assignment Grader modal/scorecard and the high-contrast Exam-Day Jugaad Mode survival sheet generator.

**Files to Create:**
- `components/grader/GraderModal.tsx` (paste text or upload `.txt`/`.md`/PDF client-side text extraction + optional rubric)
- `components/grader/GradeScorecard.tsx` (Neo-Brutalist score stamp + criterion bars + strengths/fixes)
- `components/jugaad/JugaadBanner.tsx` (hazard-stripe emergency header + exam countdown)
- `components/jugaad/JugaadCramCard.tsx` (Tier 1 Must-Do, keywords, mnemonics, Skip List, 1-click Print/PDF)

**Copy-Paste Prompt for Your AI Coding Agent:**
> Read `docs/blueprint/02-agent-and-tools.md` (roles 4 & 6), `docs/blueprint/04-commands-and-skills.md`, and `docs/blueprint/06-ui-design.md`. Execute **Phase 4** only: implement the Assignment Grader upload/paste flow wired to `submit_grade_report` with a Neo-Brutalist Grade Scorecard, and implement Jugaad Mode with the hazard-stripe banner, `generate_jugaad_cheatsheet` structured Cram Card, and clean `@media print` CSS for 1-click PDF export.

**Exit Criteria:**
- [ ] Submitting an assignment renders a complete rubric scorecard saved to `assignment_grades`.
- [ ] Triggering `/jugaad <subject> 3h` shifts the UI into Emergency Jugaad theme and renders a printable survival sheet with Tier 1 items, mnemonics, and Skip List.

---

## Phase 5: Full-Duplex Multilingual Voice Assistant

**Objective:** Ship true low-latency, full-duplex multilingual STT + TTS with mid-sentence barge-in and voice-triggered tools on Vercel.

**Files to Create:**
- `app/api/voice/session/route.ts` (Vercel Edge ephemeral token minter with student memory injected)
- `public/audio/pcm-processor.js` (`AudioWorkletProcessor` for 16kHz mic capture)
- `lib/voice/duplexEngine.ts` (WebRTC/Realtime connection, 24kHz playback ring buffer, `< 80ms` barge-in flush)
- `components/voice/VoiceDuplexOverlay.tsx` (5-bar Neo-Brutalist waveform, `LISTENING` / `SPEAKING` / `INTERRUPTED` pills, language switcher, live transcript)
- `app/api/voice/fallback/route.ts` (Push-to-Talk REST fallback for restrictive Wi-Fi)

**Copy-Paste Prompt for Your AI Coding Agent:**
> Read `docs/blueprint/07-architecture.md` (Section 2) and `docs/blueprint/02-agent-and-tools.md` (role 7). Execute **Phase 5** only: create the Vercel Edge `/api/voice/session` ephemeral token endpoint, implement the browser `AudioWorklet` + `duplexEngine.ts` full-duplex audio pipeline with instant client-side barge-in playback flush, build the Neo-Brutalist `VoiceDuplexOverlay` with live waveform and language selector (English/Hindi/Hinglish/Marathi/Auto), and add a Push-to-Talk fallback toggle.

**Exit Criteria:**
- [ ] Speaking in English and switching to Hindi/Hinglish mid-session works seamlessly with `< 500ms` perceived latency.
- [ ] Speaking while the AI is talking stops AI audio within `< 100ms` and pivots immediately to the new question.
- [ ] Saying *"Start a 25-minute Pomodoro"* over voice starts the on-screen Pomodoro timer.

---

## Phase 6: Hardening, Fallbacks & Hackathon Launch

**Objective:** Add production reliability, model fallback routing, Upstash rate limiting, mobile responsiveness, and rehearse the demo video.

**Files to Create/Update:**
- `lib/ai/router.ts` (primary `gemini-2.5-flash` -> automatic fallback provider on timeout/5xx)
- `lib/rateLimit.ts` (Upstash sliding-window limiter)
- `app/error.tsx` (Neo-Brutalist friendly error boundary)
- `vercel.json` (region pinning to nearest region, e.g. `bom1`)

**Copy-Paste Prompt for Your AI Coding Agent:**
> Read `docs/blueprint/07-architecture.md` (Sections 3–4) and `docs/blueprint/05-review-video.md`. Execute **Phase 6** only: add automatic LLM provider fallback in `lib/ai/router.ts`, add Upstash rate limiting on `/api/chat` and `/api/voice/session`, verify mobile responsive drawers, pin Vercel regions in `vercel.json`, and run a full production build check.

**Exit Criteria:**
- [ ] Simulating a primary API failure seamlessly falls back without crashing the UI.
- [ ] Full 2.5-minute demo script in `05-review-video.md` runs end-to-end on the live Vercel production URL with zero console errors.
