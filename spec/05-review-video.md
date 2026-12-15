# 05 — Hackathon Demo & Review Video Script

This document is your **2.5-minute hackathon demo video & live judging script**. Every scene is timed to prove low latency, Neo-Brutalist craft, chat-wise memory, Jugaad Mode, and true full-duplex multilingual voice.

---

## 1. Demo Storyboard (Target: 2 min 30 sec)

### Scene 1: The Hook & Neo-Brutalist Reveal (0:00 – 0:20)
- **Visual:** Full-screen capture of the live Vercel URL (`https://your-app.vercel.app`). Show the stark Neo-Brutalist workspace, 7 role pills across the top, live latency badge (`TTFT: 280ms`), and Pomodoro widget.
- **Narration:** *"Students don't need another generic chatbox—they need a high-speed study war room. Meet BrutalStudy AI: seven specialized study agents, chat-wise memory, exam-day Jugaad Mode, and a full-duplex multilingual voice tutor—hosted on Vercel with sub-second latency."*

### Scene 2: Memory-Based Doubt Solver + Step-by-Step Explainer (0:20 – 0:50)
- **Action:**
  1. In `/explain`, ask: *"Explain Dijkstra's algorithm step by step."* Show crisp numbered steps + worked example.
  2. Switch to `/doubt` in the same chat: *"Wait, why doesn't it work with negative edge weights?"*
  3. Point to the **Chat Memory Drawer** updating live with `MISCONCEPTION: Negative weights in greedy shortest path`.
  4. Ask a follow-up question later—highlight the agent explicitly referencing the earlier confusion.

### Scene 3: Study Planner + Live Pomodoro Tool Control (0:50 – 1:15)
- **Action:**
  1. Type `/plan OS exam in 2 days, 4 hours/day. Focus on Deadlocks & Paging.`
  2. Show the structured Pomodoro task schedule appearing instantly.
  3. Type *"Start block 1"* -> **Live Pomodoro timer immediately starts counting down `25:00`** via tool call.

### Scene 4: Assignment Grader & Revision Coach (1:15 – 1:40)
- **Action:**
  1. Click `/grade`, paste a short 1-paragraph student answer with a deliberate flaw.
  2. Show the Neo-Brutalist **Grade Scorecard** stamping `72/100`, highlighting the exact missing reasoning, and offering a 1-click **"Turn Weak Spot into Flashcard"** button for `/revise`.

### Scene 5: Exam-Day Jugaad Mode (1:40 – 2:00)
- **Action:**
  1. Hit `/jugaad Operating Systems 3h`.
  2. UI snaps into **Emergency Yellow + Red** high-contrast mode.
  3. Show the generated **80/20 Survival Card**: Tier 1 Must-Do topics, examiner keywords, sticky mnemonics, and the explicit **SKIP LIST**.

### Scene 6: Showstopper — Full-Duplex Multilingual Voice & Barge-In (2:00 – 2:30)
- **Action:**
  1. Click the **`[ LIVE VOICE ]`** button (shows `DUPLEX CONNECTED · WEBRTC`).
  2. Speak in **Hinglish**: *"Yaar, deadlock ke char conditions jaldi se samjha de."*
  3. While the AI is mid-sentence explaining condition #2, **interrupt it live**: *"Ruk ruk, circular wait ka real-life example de!"*
  4. **Highlight for Judges:** Playback stops in `< 100ms`, zero overlap, and the AI immediately pivots to a traffic-jam analogy in Hinglish.
  5. Close with: *"Built on Next.js, Vercel Edge token minting, Supabase pgvector, and direct WebRTC full-duplex audio. Thank you!"*

---

## 2. Live Demo Reliability Checklist (Run 15 Mins Before Judging)

- [ ] **Wear headphones or test mic echo cancellation** so speakers don't self-trigger barge-in.
- [ ] **Keep 1 pre-populated demo chat** with memory chips already visible in case you want to show memory immediately.
- [ ] **Verify Fallback Toggle:** Confirm Push-to-Talk mode works if hackathon Wi-Fi blocks WebRTC UDP.
- [ ] **Pin the Latency HUD:** Keep the monospace `TTFT` / `VOICE RTT` badge visible in the top bar—judges love measurable engineering proof.
- [ ] **Record a 2.5-min clean backup video** (OBS / Loom at 1080p 60fps) before live pitching in case venue internet drops.
