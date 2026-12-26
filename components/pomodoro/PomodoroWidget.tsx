"use client";

import {
  CheckSquare,
  Pause,
  Play,
  RotateCcw,
  Settings,
  SquarePen,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PomodoroMode } from "@/lib/db/types";
import { haptic } from "@/lib/haptics";
import { useStudyStore } from "@/lib/store/useStudyStore";

const MODE_PRESETS: Array<{
  mode: PomodoroMode;
  label: string;
  title: string;
  mins: number;
}> = [
  { mode: "focus", label: "Focus 25m", title: "Focus", mins: 25 },
  { mode: "focus", label: "Focus 50m", title: "Deep Focus", mins: 50 },
  { mode: "long_break", label: "Break 15m", title: "Break", mins: 15 },
];

const FOCUS_PRESETS = [15, 25, 45, 50];

function formatMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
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
  const elapsedRatio = Math.min(1, Math.max(0, 1 - remainingMs / totalMs));

  const cx = 86;
  const cy = 86;
  const r = 64;
  const circ = 2 * Math.PI * r;
  const dash = elapsedRatio * circ;
  const ticks = Array.from({ length: 24 }, (_, i) => i);

  const subLabel = pomodoro.isRunning
    ? "IN FLOW"
    : pomodoro.activeTaskTitle
      ? pomodoro.activeTaskTitle.slice(0, 18).toUpperCase()
      : pomodoro.mode === "focus"
        ? "READY TO FOCUS"
        : "BREAK TIME";

  return (
    <section
      aria-label="Pomodoro Timer"
      className="rounded-[20px] bg-white border border-[#E4E9DF] px-4 py-4 flex flex-col items-center shadow-[0_1px_2px_rgba(33,38,30,0.03),0_10px_28px_-18px_rgba(33,38,30,0.12)]"
    >
      {/* Preset Segmented Pill */}
      <div
        className="flex items-center p-0.5 rounded-full bg-[#F1F4EC] border border-[#E0E7DA] mb-3.5"
        role="tablist"
        aria-label="Pomodoro mode"
      >
        {MODE_PRESETS.map((preset) => {
          const active =
            pomodoro.mode === preset.mode &&
            pomodoro.durationMinutes === preset.mins;
          return (
            <button
              key={preset.label}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                haptic.tap();
                switchPomodoroMode(preset.mode, preset.mins);
              }}
              className={`cursor-pointer px-2.5 py-1 rounded-full text-[10.5px] font-medium transition ${
                active
                  ? "bg-white text-[#1C221A] shadow-xs"
                  : "text-[#616C5D] hover:text-[#1C221A]"
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {/* Watch-Inspired Radial Chronometer Dial */}
      <div className="relative">
        <svg viewBox="0 0 172 172" className="w-56 h-56 xl:w-64 xl:h-64">
          {ticks.map((i) => {
            const a = ((i * 15 - 90) * Math.PI) / 180;
            const x1 = cx + 76 * Math.cos(a);
            const y1 = cy + 76 * Math.sin(a);
            const innerR = i % 6 === 0 ? 69 : 72;
            const x2 = cx + innerR * Math.cos(a);
            const y2 = cy + innerR * Math.sin(a);
            return (
              <line
                key={i}
                x1={x1.toFixed(1)}
                y1={y1.toFixed(1)}
                x2={x2.toFixed(1)}
                y2={y2.toFixed(1)}
                stroke="#CBD6C3"
                strokeWidth={i % 6 === 0 ? 2 : 1}
                strokeLinecap="round"
              />
            );
          })}
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="#FAFBF7"
            stroke="#E4EBE0"
            strokeWidth={5}
          />
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke="#4A6143"
            strokeWidth={5}
            strokeLinecap="round"
            strokeDasharray={`${dash.toFixed(1)} ${circ.toFixed(1)}`}
            transform={`rotate(-90 ${cx} ${cy})`}
          />
          <text
            data-testid="pomodoro-clock"
            x={cx}
            y={cy + 4}
            textAnchor="middle"
            fontFamily="Newsreader, Georgia, serif"
            fontSize="36"
            fill="#1C221A"
          >
            {formatMs(remainingMs)}
          </text>
          <text
            x={cx}
            y={cy + 22}
            textAnchor="middle"
            fontFamily="JetBrains Mono, monospace"
            fontSize="8.5"
            fill="#4A6143"
          >
            {subLabel}
          </text>
        </svg>
      </div>

      {/* Tactile Pill Controls */}
      <div className="flex items-center gap-2 mt-2.5">
        {pomodoro.isRunning ? (
          <button
            type="button"
            onClick={() => {
              haptic.press();
              pausePomodoro();
            }}
            className="cursor-pointer px-5 py-1.5 rounded-full text-xs font-semibold bg-[#21261E] hover:bg-[#33402E] text-white inline-flex items-center gap-1.5 transition"
          >
            <Pause className="h-3.5 w-3.5" />
            Pause
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              haptic.start();
              void startPomodoro();
            }}
            className="cursor-pointer px-5 py-1.5 rounded-full text-xs font-semibold bg-[#21261E] hover:bg-[#33402E] text-white inline-flex items-center gap-1.5 transition"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            Start Focus
          </button>
        )}

        <button
          type="button"
          aria-label="Reset timer"
          onClick={() => {
            haptic.rigid();
            resetPomodoro();
          }}
          className="cursor-pointer h-8 w-8 rounded-full bg-[#FAFBF7] hover:bg-[#EFF4EA] border border-[#DCE4D5] text-[#4C5848] inline-flex items-center justify-center transition"
          title="Reset"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          aria-label={soundEnabled ? "Mute chime" : "Enable chime"}
          onClick={() => {
            haptic.tap();
            setSoundEnabled((s) => !s);
          }}
          className="cursor-pointer h-8 w-8 rounded-full bg-[#FAFBF7] hover:bg-[#EFF4EA] border border-[#DCE4D5] text-[#4C5848] inline-flex items-center justify-center transition"
          title={soundEnabled ? "Alarm chime ON" : "Alarm chime muted"}
        >
          {soundEnabled ? (
            <Volume2 className="h-3.5 w-3.5" />
          ) : (
            <VolumeX className="h-3.5 w-3.5 text-[#8B9787]" />
          )}
        </button>
      </div>

      {/* Subtle Secondary Row */}
      <div className="flex items-center justify-center gap-1.5 mt-3 pt-2.5 border-t border-[#F0F3ED] w-full">
        <button
          type="button"
          onClick={() => {
            haptic.tap();
            setActivePanel((p) => (p === "configure" ? "none" : "configure"));
          }}
          className={`cursor-pointer rounded-full px-2.5 py-1 text-[10.5px] font-medium inline-flex items-center gap-1 transition ${
            activePanel === "configure"
              ? "bg-[#EFF4EA] text-[#354B2F]"
              : "text-[#616C5D] hover:bg-[#F5F8F2]"
          }`}
        >
          <Settings className="h-3 w-3" />
          Configure
        </button>
        <button
          type="button"
          onClick={() => {
            haptic.tap();
            setActivePanel((p) => (p === "log" ? "none" : "log"));
          }}
          className={`cursor-pointer rounded-full px-2.5 py-1 text-[10.5px] font-medium inline-flex items-center gap-1 transition ${
            activePanel === "log"
              ? "bg-[#EFF4EA] text-[#354B2F]"
              : "text-[#616C5D] hover:bg-[#F5F8F2]"
          }`}
        >
          <SquarePen className="h-3 w-3" />
          Log ({completedLog.length})
        </button>
        <button
          type="button"
          onClick={() => {
            haptic.tap();
            onOpenTodo?.();
          }}
          className="cursor-pointer rounded-full px-2.5 py-1 text-[10.5px] font-medium text-[#616C5D] hover:bg-[#F5F8F2] inline-flex items-center gap-1 transition"
        >
          <CheckSquare className="h-3 w-3" />
          Todo
        </button>
      </div>

      {/* Inline Configure Panel */}
      {activePanel === "configure" ? (
        <div className="w-full mt-2.5 rounded-xl border border-[#E2E9DC] bg-[#FAFBF7] p-2.5 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] font-medium text-[#5F695B]">
              Focus length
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
                  className={`cursor-pointer rounded-full px-2 py-0.5 font-mono text-[10.5px] font-medium ${
                    pomodoro.mode === "focus" && pomodoro.durationMinutes === mins
                      ? "bg-[#4A6143] text-white"
                      : "bg-white border border-[#DCE4D5] text-[#1C221A] hover:bg-[#EFF4EA]"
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
        <div className="w-full mt-2.5 rounded-xl border border-[#E2E9DC] bg-[#FAFBF7] p-2.5 space-y-1.5 text-xs">
          {completedLog.length === 0 ? (
            <p className="text-[11px] text-[#667263] text-center">
              Completed sessions appear here.
            </p>
          ) : (
            <ul className="space-y-1">
              {completedLog.map((entry) => (
                <li
                  key={entry.id}
                  className="flex items-center justify-between rounded-lg bg-white border border-[#E2E9DC] px-2.5 py-1 text-[11px]"
                >
                  <span className="capitalize font-medium text-[#1C221A]">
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
