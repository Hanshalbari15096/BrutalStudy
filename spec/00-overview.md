# 00 — Project Overview

## 1. Product Vision

**BrutalStudy AI** is a fast, distraction-free, Neo-Brutalist AI study workspace designed to take a student from "I don't understand this at all" to "I'm ready for the exam." Instead of a generic chatbot, the platform provides **7 purpose-built study roles** unified by **chat-wise persistent memory**, a live **Pomodoro execution engine**, an exam-day **Jugaad Mode**, and a **full-duplex multilingual voice tutor**.

## 2. Core Capabilities & Agent Roles

| # | Role / Feature | Primary Job | Key Output |
| :--- | :--- | :--- | :--- |
| 1 | **Doubt Solver** | Chat-wise, memory-aware Q&A that remembers prior doubts and weak spots | Direct answers grounded in the student's history |
| 2 | **Study Planner + Pomodoro** | Converts syllabi/deadlines into realistic blocks & controls the live Pomodoro timer | Structured study schedule + active timer sessions |
| 3 | **Revision Coach** | Active recall, rapid-fire quizzes, and SM-2 spaced repetition | Flashcards, quiz scores, and due review queues |
| 4 | **Assignment Grader** | Evaluates essays, code, or problem answers against a rubric | Criterion scores, strengths, fixes, and rewrite tips |
| 5 | **Step-by-Step Explainer** | First-principles teaching with checkpoints so students never get lost | Scaffolded micro-steps + quick check-in questions |
| 6 | **Jugaad Mode** | Exam-day emergency high-yield survival engine (80/20 Pareto learning) | 1-page cram sheets, mnemonics, mark-fetching keywords |
| 7 | **Multilingual Full-Duplex Voice** | Real-time hands-free voice tutor with STT + TTS and mid-sentence barge-in | Natural spoken dialogue in English, Hindi, Hinglish, Marathi, etc. |

## 3. Recommended Hackathon Tech Stack

| Layer | Technology | Why |
| :--- | :--- | :--- |
| **Framework & Hosting** | Next.js 15 (App Router) + TypeScript on **Vercel** | Zero-config edge/serverless deploy, streaming SSE, `after()` background tasks |
| **Styling & Design** | Tailwind CSS v4 + Neo-Brutalist design tokens | Fast to build, bold hackathon visual identity, zero CSS bloat |
| **AI Orchestration** | Vercel AI SDK (`ai`, `@ai-sdk/google`, `@ai-sdk/openai`) | Unified streaming, Zod tool calling, clean provider fallback |
| **Primary LLM** | Gemini 2.5 Flash (fallback: GPT-4o-mini / Groq Llama) | Ultra-low TTFT, large context window, strong multilingual & coding ability |
| **Full-Duplex Voice** | Gemini Multimodal Live API (or LiveKit + Deepgram Nova-3 + Cartesia Sonic 2) | True bidirectional audio + barge-in without Vercel WebSocket limits |
| **Database & Vectors** | Supabase (PostgreSQL + `pgvector`) | Single DB for relational chats, Pomodoro logs, SM-2 cards, and semantic memory |
| **Hot Cache & Rate Limit** | Upstash Redis (HTTP/REST) | Edge-compatible sub-10ms reads for active chat memory & API protection |
| **Client State** | Zustand (with `persist` middleware) | Instant optimistic UI for Pomodoro timer, active mode, and voice status |

## 4. Hackathon Scope Boundaries

### In Scope (MVP for Judging)
- All 7 agent roles with distinct system prompts and mode-specific Neo-Brutalist UI accents.
- Chat-wise memory (remembers context within a chat + extracts key weak topics to student memory).
- Interactive Pomodoro timer controllable both manually and by the Study Planner agent via tool calls.
- Assignment Grader accepting pasted text or uploaded `.txt`/`.md`/PDF text with structured rubric scoring.
- Jugaad Mode generating structured survival sheets based on subject + hours left before exam.
- Full-duplex multilingual voice mode with live waveform, language badge, and working barge-in.
- Deployed live on Vercel with a visible latency indicator badge for judges.

### Out of Scope (Post-Hackathon)
- Full LMS integrations (Canvas/Moodle OAuth).
- Multi-user real-time collaborative study rooms.
- Native mobile apps (responsive mobile web covers phone usage).
- Payment/billing subscriptions.
