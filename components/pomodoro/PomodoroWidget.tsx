"use client";

import {
  CheckSquare,
  Pause,
  Play,
  Settings,
  Square,
  SquarePen,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PomodoroMode } from "@/lib/db/types";
import { haptic } from "@/lib/haptics";
import { useStudyStore } from "@/lib/store/useStudyStore";

const MODE_TABS: Array<{
  mode: PomodoroMode;
  label: string;
  title: string;
  mins: number;
}> = [
  { mode: "focus", label: "Focus", title: "Focus", mins: 25 },
  { mode: "short_break", label: "Short", title: "Short Break", mins: 5 },
  { mode: "long_break", label: "Long", title: "Long Break", mins: 15 },
];

const FOCUS_PRESETS = [15, 25, 45, 50];

function formatMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function buildRemainingSectorPath(
  cx: number,
  cy: number,
  r: number,
  remainingRatio: number
): string {
  if (remainingRatio <= 0.001) return "";
  if (remainingRatio >= 0.999) {
    return `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`;
  }
  const startAngle = -Math.PI / 2;
  const endAngle = startAngle + remainingRatio * Math.PI * 2;
  const x1 = cx + r * Math.cos(startAngle);
  const y1 = cy + r * Math.sin(startAngle);
  const x2 = cx + r * Math.cos(endAngle);
  const y2 = cy + r * Math.sin(endAngle);
  const largeArc = remainingRatio > 0.5 ? 1 : 0;
  return `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
}

function playAlarmBell() {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.65);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.7);
  } catch {
    // ignore audio restrictions
  }
}

interface PomodoroWidgetProps {
  onOpenTodo?: () => void;
}

export function PomodoroWidget({ onOpenTodo }: PomodoroWidgetProps) {
  const {
    pomodoro,
    startPomodoro,
    pausePomodoro,
    resetPomodoro,
    switchPomodoroMode,
    completePomodoro,
  } = useStudyStore();

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [activePanel, setActivePanel] = useState<"none" | "configure" | "log">(
    "none"
  );
  const [completedLog, setCompletedLog] = useState<
    Array<{ id: string; mode: string; minutes: number; at: string }>
  >([]);
  const completedRef = useRef(false);

  useEffect(() => {
    if (!pomodoro.isRunning) {
      completedRef.current = false;
      return;
    }
    setNowMs(Date.now());
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (
        !completedRef.current &&
        pomodoro.targetEndAtMs !== null &&
        current >= pomodoro.targetEndAtMs
      ) {
        completedRef.current = true;
        haptic.success();
        if (soundEnabled) {
          playAlarmBell();
        }
        setCompletedLog((prev) => [
          {
            id: `${current}`,
            mode: pomodoro.mode,
            minutes: pomodoro.durationMinutes,
            at: new Date(current).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            }),
          },
          ...prev.slice(0, 7),
        ]);
        void completePomodoro();
      }
    }, 100);
    return () => window.clearInterval(interval);
  }, [
    completePomodoro,
    pomodoro.durationMinutes,
    pomodoro.isRunning,
    pomodoro.mode,
    pomodoro.targetEndAtMs,
    soundEnabled,
  ]);

  const remainingMs = pomodoro.isRunning
    ? Math.max(0, (pomodoro.targetEndAtMs ?? nowMs) - nowMs)
    : pomodoro.remainingMsWhenPaused;

  const totalMs = Math.max(1, pomodoro.durationMinutes * 60_000);
  const remainingRatio = Math.min(1, Math.max(0, remainingMs / totalMs));

  const size = 240;
  const cx = size / 2;
  const cy = size / 2;
  const ringR = 108;
  const fillR = 104;
  const circumference = 2 * Math.PI * ringR;
  const strokeDashoffset = circumference * (1 - remainingRatio);

  // Moving hand tip sweeps anticlockwise from 12 o'clock as remainingRatio decreases.
  const tipAngle = -Math.PI / 2 + remainingRatio * Math.PI * 2;
  const tipX = cx + ringR * Math.cos(tipAngle);
  const tipY = cy + ringR * Math.sin(tipAngle);

  const sectorPath = buildRemainingSectorPath(cx, cy, fillR, remainingRatio);
  const activeModeMeta =
    MODE_TABS.find((t) => t.mode === pomodoro.mode) ?? MODE_TABS[0];

  return (
    <section
      aria-label="Pomodoro Timer"
      className="brutal-card bg-white px-4 py-4 space-y-4"
    >
      {/* Top Centered Mode Indicator Dots (matches reference) */}
      <div
        className="flex items-center justify-center gap-2"
        role="tablist"
        aria-label="Pomodoro mode"
      >
        {MODE_TABS.map((tab) => {
          const active = pomodoro.mode === tab.mode;
          return (
            <button
              key={tab.mode}
              type="button"
              role="tab"
              aria-selected={active}
              title={`${tab.title} (${tab.mins}m)`}
              onClick={() => {
                haptic.tap();
                switchPomodoroMode(tab.mode, tab.mins);
              }}
              className={`cursor-pointer rounded-full transition-all flex items-center justify-center ${
                active
                  ? "h-4 w-4 border border-[#4D6943] p-[2px]"
                  : "h-2.5 w-2.5 bg-[#DDE5D8] hover:bg-[#B9C8B1]"
              }`}
            >
              {active ? (
                <span className="h-full w-full rounded-full bg-[#4D6943]" />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Big Circular Anticlockwise Alarm Dial */}
      <div className="flex flex-col items-center">
        <div className="relative w-[228px] h-[228px] sm:w-[240px] sm:h-[240px] flex items-center justify-center">
          <svg
            viewBox={`0 0 ${size} ${size}`}
            className="w-full h-full overflow-visible"
            aria-hidden="true"
          >
            {/* Soft dial face & elapsed track */}
            <circle cx={cx} cy={cy} r={fillR} fill="#EDF5E8" />
            <circle
              cx={cx}
              cy={cy}
              r={ringR}
              fill="none"
              stroke="#DBE5D5"
              strokeWidth={5}
            />

            {/* Remaining anticlockwise wedge sweep */}
            {sectorPath ? (
              <path d={sectorPath} fill="#ECF4E7" opacity={0.9} />
            ) : null}

            {/* Anticlockwise depleting ring */}
            {remainingRatio > 0.002 ? (
              <circle
                cx={cx}
                cy={cy}
                r={ringR}
                fill="none"
                stroke="#4A5E42"
                strokeWidth={5}
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                transform={`rotate(-90 ${cx} ${cy})`}
              />
            ) : null}

            {/* Moving anticlockwise alarm marker dot */}
            {remainingRatio > 0.005 && remainingRatio < 0.998 ? (
              <circle
                cx={tipX}
                cy={tipY}
                r={5.5}
                fill="#FFFFFF"
                stroke="#4A5E42"
                strokeWidth={3}
              />
            ) : null}
          </svg>

          {/* Center Readout */}
          <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center pointer-events-none">
            <span className="text-sm font-medium text-[#5A6D54] mb-0.5">
              {activeModeMeta.title}
            </span>
            <div
              data-testid="pomodoro-clock"
              className="text-[44px] leading-none font-bold tracking-tight text-[#4E6448] tabular-nums"
            >
              {formatMs(remainingMs)}
            </div>
            {pomodoro.activeTaskTitle ? (
              <span className="mt-2 max-w-[160px] truncate rounded-full bg-[#F6FAF3]/95 border border-[#DCE5D7] px-2.5 py-0.5 text-[10px] font-medium text-[#6A726A]">
                {pomodoro.activeTaskTitle}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {/* Primary Pill Control Row (Pause/Start + Mute Sound + Reset) */}
      <div className="flex items-center justify-center gap-2.5">
        {pomodoro.isRunning ? (
          <button
            type="button"
            onClick={() => {
              haptic.press();
              pausePomodoro();
            }}
            className="cursor-pointer rounded-full bg-[#4D6943] hover:bg-[#405A37] text-white px-6 py-2.5 text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.97]"
          >
            <Pause className="h-4 w-4" />
            Pause
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              haptic.start();
              void startPomodoro();
            }}
            className="cursor-pointer rounded-full bg-[#4D6943] hover:bg-[#405A37] text-white px-6 py-2.5 text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.97]"
          >
            <Play className="h-4 w-4 fill-current" />
            Start
          </button>
        )}

        <button
          type="button"
          aria-label={soundEnabled ? "Mute alarm sound" : "Enable alarm sound"}
          title={soundEnabled ? "Alarm chime ON" : "Alarm chime muted"}
          onClick={() => {
            haptic.tap();
            setSoundEnabled((s) => !s);
          }}
          className={`h-10 w-10 rounded-full inline-flex items-center justify-center cursor-pointer transition-colors ${
            soundEnabled
              ? "bg-[#F0F6EC] hover:bg-[#E9F2E4] text-[#4A5E42]"
              : "bg-[#F0F6EC] hover:bg-[#E9F2E4] text-[#8B9787]"
          }`}
        >
          {soundEnabled ? (
            <Volume2 className="h-4 w-4" />
          ) : (
            <VolumeX className="h-4 w-4" />
          )}
        </button>

        <button
          type="button"
          aria-label="Reset timer"
          title="Stop & Reset timer"
          onClick={() => {
            haptic.rigid();
            resetPomodoro();
          }}
          className="h-10 w-10 rounded-full bg-[#F0F6EC] hover:bg-[#E9F2E4] text-[#4A5E42] inline-flex items-center justify-center cursor-pointer transition-colors"
        >
          <span className="h-5 w-5 rounded-full border-[1.75px] border-[#4A5E42] inline-flex items-center justify-center">
            <Square className="h-2 w-2 fill-current" />
          </span>
        </button>
      </div>

      {/* Bottom Row: Configure · Log · Todo */}
      <div className="flex items-center justify-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={() => {
            haptic.tap();
            setActivePanel((p) => (p === "configure" ? "none" : "configure"));
          }}
          className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
            activePanel === "configure"
              ? "border-[#4D6943] bg-[#E9F3E4] text-[#4D6943]"
              : "border-[#E0E5DD] bg-white hover:bg-[#F5F9F2] text-[#1B251A]"
          }`}
        >
          <Settings className="h-3.5 w-3.5" />
          Configure
        </button>

        <button
          type="button"
          onClick={() => {
            haptic.tap();
            setActivePanel((p) => (p === "log" ? "none" : "log"));
          }}
          className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
            activePanel === "log"
              ? "border-[#4D6943] bg-[#E9F3E4] text-[#4D6943]"
              : "border-[#E0E5DD] bg-white hover:bg-[#F5F9F2] text-[#1B251A]"
          }`}
        >
          <SquarePen className="h-3.5 w-3.5" />
          Log
        </button>

        <button
          type="button"
          onClick={() => {
            haptic.tap();
            onOpenTodo?.();
          }}
          className="cursor-pointer rounded-lg border border-[#E0E5DD] bg-white hover:bg-[#F5F9F2] text-[#1B251A] px-2.5 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
        >
          <CheckSquare className="h-3.5 w-3.5" />
          Todo
        </button>
      </div>

      {/* Inline Configure Panel */}
      {activePanel === "configure" ? (
        <div className="rounded-xl border border-[#DFE5DA] bg-[#F5F9F2] p-3 space-y-2.5 text-xs">
          <div className="grid grid-cols-3 gap-1">
            {MODE_TABS.map((tab) => (
              <button
                key={tab.mode}
                type="button"
                onClick={() => {
                  haptic.tap();
                  switchPomodoroMode(tab.mode, tab.mins);
                }}
                className={`cursor-pointer rounded-md py-1 text-[11px] font-medium transition-colors ${
                  pomodoro.mode === tab.mode
                    ? "bg-[#1B251A] text-white"
                    : "bg-white border border-[#DFE5DA] text-[#667263] hover:text-[#1B251A]"
                }`}
              >
                {tab.label} ({tab.mins}m)
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] font-medium text-[#667263]">
              Focus length:
            </span>
            <div className="flex items-center gap-1">
              {FOCUS_PRESETS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => {
                    haptic.tap();
                    switchPomodoroMode("focus", mins);
                  }}
                  className={`cursor-pointer rounded-md px-2 py-0.5 font-mono text-[11px] font-medium ${
                    pomodoro.mode === "focus" && pomodoro.durationMinutes === mins
                      ? "bg-[#4D6943] text-white"
                      : "bg-white border border-[#DFE5DA] text-[#1B251A] hover:bg-[#E9F3E4]"
                  }`}
                >
                  {mins}m
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* Inline Log Panel */}
      {activePanel === "log" ? (
        <div className="rounded-xl border border-[#DFE5DA] bg-[#F5F9F2] p-3 space-y-1.5 text-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#1B251A]">
            <span>Completed Sessions</span>
            <span className="font-mono text-[#4D6943]">
              {completedLog.length}
            </span>
          </div>
          {completedLog.length === 0 ? (
            <p className="text-[11px] text-[#667263]">
              Completed timers appear here when a session finishes.
            </p>
          ) : (
            <ul className="space-y-1">
              {completedLog.map((entry) => (
                <li
                  key={entry.id}
                  className="flex items-center justify-between rounded-md bg-white border border-[#DFE5DA] px-2 py-1 text-[11px]"
                >
                  <span className="capitalize font-medium text-[#1B251A]">
                    {entry.mode.replace("_", " ")} · {entry.minutes}m
                  </span>
                  <span className="font-mono text-[10px] text-[#667263]">
                    {entry.at}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
