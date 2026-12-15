# 06 — Neo-Brutalist UI Design System

## 1. Visual Philosophy

**Neo-Brutalism** gives the app an unforgettable hackathon identity while keeping rendering blazing fast (pure CSS, zero backdrop-blur lag, zero heavy gradients):
- **Thick Ink Borders:** `3px solid #000000` on every card, button, input, and badge.
- **Hard Offset Shadows:** `4px 4px 0px #000000` (cards) and `3px 3px 0px #000000` (buttons). Zero blur radius.
- **Tactile Press Physics:** On `:active` or click, buttons translate down-right (`translate-x-[3px] translate-y-[3px]`) and drop their shadow (`shadow-none`).
- **Sharp Geometry:** `rounded-none` (`0px`) or minimal `rounded-[2px]` everywhere.
- **High-Contrast Color Coding:** Each of the 7 study roles has a bold, unmistakable signature accent color.

## 2. Color Tokens

| Token | Hex | Usage |
| :--- | :--- | :--- |
| `bg-canvas` | `#FFFDF7` | Warm off-white paper workspace background |
| `bg-grid` | `#F3EFE0` | Subtle dot/grid background for chat canvas |
| `ink` | `#000000` | Primary text, borders, hard shadows |
| `accent-doubt` | `#FFE500` | **Doubt Solver** — Electric Yellow |
| `accent-planner` | `#00E5FF` | **Study Planner & Pomodoro** — Cyber Cyan |
| `accent-revision` | `#A3FF00` | **Revision Coach** — Acid Lime |
| `accent-grader` | `#FF4D8D` | **Assignment Grader** — Hot Magenta |
| `accent-explainer` | `#B388FF` | **Step-by-Step Explainer** — Electric Violet |
| `accent-jugaad` | `#FF3B30` | **Jugaad Mode** — Emergency Red (paired with `#FFE500` warning stripes) |
| `accent-voice` | `#FF9100` | **Full-Duplex Voice** — Signal Orange |

## 3. Typography

Load via `next/font/google` (zero layout shift):
- **Display / Headings / Mode Pills:** `Space Grotesk` (700/800, uppercase tracking-tight)
- **Body / Chat Messages:** `Public Sans` or `Inter` (500/600, crisp readability for long explanations)
- **Data / Timers / Scores / Latency HUD / Code:** `JetBrains Mono` (700)

## 4. Layout Structure (Desktop 3-Pane + Mobile Drawer)

```text
+-------------------------------------------------------------------------+
| [BRUTALSTUDY]  | [DOUBT][PLAN][REVISE][GRADE][EXPLAIN][JUGAAD] | [VOICE]|
|                |                                      | TTFT: 290ms     |
+----------------+--------------------------------------+-----------------+
| LEFT RAIL      | MAIN CHAT & TOOL CANVAS              | RIGHT RAIL      |
| (240px)        |                                      | (300px)         |
|                | +----------------------------------+ | +-------------+ |
| [+ NEW CHAT]   | | Active Role Banner               | | | POMODORO    | |
|                | +----------------------------------+ | |   24:59     | |
| Chat Threads:  |                                      | | [START][RST]| |
| - OS Deadlocks | [USER BUBBLE - White, 3px border]    | +-------------+ |
| - Calc Exam    |                                      |                 |
| - DSA DP Prep  | [AI BUBBLE - Role Accent Left Bar]   | +-------------+ |
|                | [Rendered Tool Card: Plan / Grade /  | | CHAT MEMORY | |
|                |  Jugaad Cram Sheet / Flashcard]      | | [WEAK: DP]  | |
|                |                                      | | [EXAM: 2d]  | |
|                | +----------------------------------+ | +-------------+ |
|                | | / Type a doubt or command... [>] | |                 |
|                | +----------------------------------+ |                 |
+----------------+--------------------------------------+-----------------+
```

## 5. Key Signature Components

### A. Pomodoro Widget (Always Accessible)
- Chunky `JetBrains Mono` clock (`25:00`) inside a `#00E5FF` header box.
- Mode tabs: `FOCUS` | `SHORT` | `LONG`.
- Shows linked task title when triggered by `/plan` or voice.
- Hard-bordered progress bar (`h-4 border-2 border-black bg-white` with solid black fill).

### B. Jugaad Mode Theme Shift
- Activating `/jugaad` adds a top hazard-stripe banner (`repeating-linear-gradient(45deg, #FFE500, #FFE500 10px, #000 10px, #000 20px)` with a bold black-on-red badge: `JUGAAD EMERGENCY MODE · 80/20 SURVIVAL`).
- Cram Sheets render as structured print-ready cards with black-boxed `KEYWORDS`, yellow `MNEMONIC`, and crossed-out `SKIP LIST`.

### C. Full-Duplex Voice Overlay
- Modal/drawer with pure black border, live **5-bar brutalist audio waveform visualizer** (driven by Web Audio `AnalyserNode`), and explicit duplex state pills:
  - `LISTENING` (Acid Lime `#A3FF00`)
  - `SPEAKING` (Signal Orange `#FF9100`)
  - `BARGE-IN INTERRUPTED` (Electric Yellow `#FFE500` flash for 600ms)
- Language pill (`AUTO / EN / HI / HINGLISH / MR`) + live scrolling transcript underneath + emergency **`[SWITCH TO PUSH-TO-TALK]`** fallback toggle.

## 6. Ready-to-Paste Tailwind CSS Utilities (`app/globals.css`)

```css
@import "tailwindcss";

@layer utilities {
  .brutal-card {
    background-color: #ffffff;
    border: 3px solid #000000;
    box-shadow: 5px 5px 0px 0px #000000;
  }

  .brutal-btn {
    border: 3px solid #000000;
    box-shadow: 3px 3px 0px 0px #000000;
    font-weight: 800;
    text-transform: uppercase;
    transition: transform 75ms ease, box-shadow 75ms ease;
  }

  .brutal-btn:hover {
    transform: translate(-1px, -1px);
    box-shadow: 4px 4px 0px 0px #000000;
  }

  .brutal-btn:active {
    transform: translate(3px, 3px);
    box-shadow: 0px 0px 0px 0px #000000;
  }

  .brutal-input {
    border: 3px solid #000000;
    background-color: #ffffff;
    box-shadow: 3px 3px 0px 0px #000000;
  }

  .brutal-input:focus {
    outline: none;
    background-color: #fffdf0;
  }

  .jugaad-stripes {
    background: repeating-linear-gradient(
      -45deg,
      #ffe500,
      #ffe500 12px,
      #000000 12px,
      #000000 24px
    );
  }
}
```
