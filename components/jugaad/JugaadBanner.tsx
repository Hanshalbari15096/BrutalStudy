"use client";

import { AlertTriangle, Clock } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { haptic } from "@/lib/haptics";
import { MOTION_EASE_OUT } from "@/lib/motion/tokens";

interface JugaadBannerProps {
  examHoursLeft: number | null;
  examDeadlineMs: number | null;
  subjectLabel?: string | null;
  onSetExamHours: (hours: number) => void;
}

const HOUR_PRESETS = [1, 2, 3, 6, 12];

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function JugaadBanner({
  examHoursLeft,
  examDeadlineMs,
  subjectLabel,
  onSetExamHours,
}: JugaadBannerProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (!examDeadlineMs) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [examDeadlineMs]);

  const remainingMs = examDeadlineMs
    ? Math.max(0, examDeadlineMs - nowMs)
    : (examHoursLeft ?? 3) * 3_600_000;

  return (
    <motion.div
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -10 }}
      animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: MOTION_EASE_OUT }}
      className="no-print bg-[#2E1434] text-white border-b border-[#4B2354] px-4 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-[#4B2354] border border-white/15 text-white text-xs font-semibold px-2.5 py-1 inline-flex items-center gap-1.5">
          <AlertTriangle className="h-3.5 w-3.5 text-[#F2E5F6]" />
          Jugaad Emergency Mode · 80/20 Survival
        </span>
        {subjectLabel ? (
          <span className="rounded-md bg-white/10 text-[#F2E5F6] font-mono text-[11px] font-medium px-2 py-1">
            {subjectLabel}
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="rounded-md bg-[#141216] text-[#F2E5F6] border border-white/10 font-mono text-xs font-semibold px-2.5 py-1 inline-flex items-center gap-1.5 tabular-nums">
          <Clock className="h-3.5 w-3.5" />
          Exam in {formatCountdown(remainingMs)}
        </div>
        <div className="hidden sm:flex items-center gap-1 rounded-md bg-white/10 p-0.5">
          {HOUR_PRESETS.map((hr) => (
            <button
              key={hr}
              type="button"
              onClick={() => {
                haptic.tap();
                onSetExamHours(hr);
              }}
              className={`cursor-pointer rounded font-mono text-[10px] font-semibold px-2 py-0.5 transition-colors ${
                examHoursLeft === hr
                  ? "bg-white text-[#2E1434]"
                  : "text-white/80 hover:text-white"
              }`}
            >
              {hr}h
            </button>
          ))}
        </div>
      </div>
    </motion.div>
  );
}
