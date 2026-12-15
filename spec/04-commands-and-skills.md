# 04 — Slash Commands & Agent Skills

## 1. Slash Commands (Instant Mode Switching)

Typing `/` in the chat input opens a Neo-Brutalist command palette with keyboard navigation (`↑` / `↓` / `Enter`). Selecting a command switches the active role and optionally pre-fills structured parameters.

| Command | Target Role | Syntax & Example | Effect |
| :--- | :--- | :--- | :--- |
| `/doubt` | `doubt_solver` | `/doubt Why does QuickSort degrade to O(n²)?` | Switches to memory-aware Doubt Solver |
| `/plan` | `study_planner` | `/plan OS exam in 5 days, 3 hrs/day` | Generates Pomodoro-sized schedule & saves tasks |
| `/pomodoro` | `study_planner` | `/pomodoro 25/5 Binary Trees` or `/pomodoro 50/10` | Immediately starts/configures the live Pomodoro widget |
| `/revise` | `revision_coach` | `/revise DBMS Normalization` | Launches a 5-question active-recall sprint + SM-2 cards |
| `/grade` | `assignment_grader` | `/grade` (opens rubric + submission modal) | Runs rubric-based grading & renders Scorecard UI |
| `/explain` | `explainer` | `/explain Backpropagation` | Starts first-principles step-by-step walkthrough |
| `/jugaad` | `jugaad_mode` | `/jugaad Computer Networks 4h` | Activates Emergency Exam-Day Mode (red/yellow theme shift) + Cram Card |
| `/voice` | `voice_duplex` | `/voice hinglish` or `/voice en` | Launches Full-Duplex Multilingual Voice overlay |
| `/memory` | *(UI action)* | `/memory` | Toggles the Chat-Wise Memory Inspector drawer |

## 2. Composable Agent Skills (Multi-Step Workflows)

Skills are deterministic server/client pipelines triggered by role tools or UI actions:

### Skill A: Syllabus-to-Pomodoro Execution Pipeline
1. Student pastes syllabus topics + exam date via `/plan`.
2. `study_planner` breaks topics into 1–4 Pomodoro tasks and calls `create_study_plan`.
3. Tasks populate the Neo-Brutalist Task Queue next to the Pomodoro Timer.
4. Clicking **"START BLOCK 1"** (or saying "start now" in chat/voice) triggers `control_pomodoro_timer(action="start")` and locks the active task banner onto the chat header.

### Skill B: Weak-Topic Auto-Escalation Loop
1. In `doubt_solver`, the background memory extractor flags a `misconception` or `weak_topic`.
2. A subtle Neo-Brutalist action pill appears under the message: **`[ + ADD TO REVISION DECK ]`**.
3. Clicking it (or switching to `/revise`) auto-generates 2–3 SM-2 flashcards targeting that exact misconception and schedules them in `revision_cards`.

### Skill C: Exam-Eve Jugaad Panic Protocol
1. Student triggers `/jugaad <subject> <hours_left>` (and optionally pastes syllabus/PYQ text).
2. UI shifts border/header accent to **Emergency Yellow + Alert Red** with a live countdown badge.
3. `jugaad_mode` emits a `generate_jugaad_cheatsheet` tool call rendering:
   - **Tier 1 Must-Do Cards** (with copyable formulas, examiner keywords, and sticky mnemonics)
   - **Skip List** (explicit permission to ignore low-ROI chapters)
   - **1-Click Print / Export PDF** button (`window.print()` with clean `@media print` CSS).

### Skill D: Rubric-Aware Assignment Grading Flow
1. Student triggers `/grade`, pastes their essay/code/answers (or uploads `.txt`/`.md`/PDF extracted client-side), and optionally pastes a rubric.
2. `assignment_grader` calls `submit_grade_report`.
3. UI renders a bold Neo-Brutalist **Grade Scorecard** (Big Score Stamp like `84 / 100`, horizontal progress bars per criterion, green `STRENGTHS` box, magenta `FIX THESE NEXT` box).

### Skill E: Full-Duplex Voice Command Bridge
1. While in `/voice`, the student can speak naturally in English, Hindi, Hinglish, Marathi, etc.
2. Voice tool calls bridge directly into the same client Zustand store—so saying *"Bhai, 25 minute ka Pomodoro chalu kar de OS deadlocks ke liye"* starts the live Neo-Brutalist Pomodoro timer on screen in real time while the AI confirms verbally.
