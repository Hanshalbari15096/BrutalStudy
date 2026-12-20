"use client";

import { Award, CheckCircle2, Layers, Wrench } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import type { GradeCriterion } from "@/lib/db/types";
import { haptic } from "@/lib/haptics";
import { MOTION_EASE_OUT } from "@/lib/motion/tokens";

export interface GradeScorecardData {
  title: string;
  total_score: number;
  max_score: number;
  criteria: GradeCriterion[];
  strengths: string[];
  improvements: string[];
}

interface GradeScorecardProps {
  report: GradeScorecardData;
  compact?: boolean;
  onTurnWeakSpotIntoCard?: (input: {
    topic: string;
    front_question: string;
    back_answer: string;
  }) => Promise<void> | void;
}

export function GradeScorecard({
  report,
  compact = false,
  onTurnWeakSpotIntoCard,
}: GradeScorecardProps) {
  const [savedCard, setSavedCard] = useState(false);
  const safeMax = Math.max(1, report.max_score || 100);
  const pct = Math.min(
    100,
    Math.max(0, Math.round((report.total_score / safeMax) * 100))
  );

  const stampBg =
    pct >= 80
      ? "bg-[#E9F3E4] text-[#4D6943]"
      : pct >= 60
        ? "bg-[#EEF3E9] text-[#1B251A]"
        : "bg-[#1B251A] text-white";

  return (
    <div className="brutal-card overflow-hidden">
      <div className="border-b border-[#DFE5DA] px-4 py-3 flex flex-wrap items-center justify-between gap-2 bg-white">
        <div className="min-w-0">
          <div className="font-mono text-[10px] font-semibold uppercase text-[#4D6943] flex items-center gap-1.5">
            <Award className="h-3.5 w-3.5" />
            Rubric Grade Scorecard
          </div>
          <h3 className="font-display font-bold text-sm tracking-tight text-[#1B251A] truncate mt-0.5">
            {report.title}
          </h3>
        </div>

        <div
          className={`rounded-lg px-3 py-1 font-mono font-bold text-sm shrink-0 ${stampBg}`}
        >
          {report.total_score} / {safeMax}{" "}
          <span className="text-xs font-medium">({pct}%)</span>
        </div>
      </div>

      <div className="p-3.5 space-y-3.5 bg-[#F5F9F2]">
        <div className="space-y-2">
          <div className="font-mono text-[10px] font-semibold uppercase text-[#667263]">
            Criterion Breakdown
          </div>
          {report.criteria.map((item, idx) => {
            const cMax = Math.max(1, item.max || 1);
            const cPct = Math.min(
              100,
              Math.max(0, Math.round((item.score / cMax) * 100))
            );
            return (
              <div
                key={`${item.criterion}-${idx}`}
                className="rounded-xl border border-[#DFE5DA] bg-white p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 font-mono text-xs font-semibold text-[#1B251A]">
                  <span>{item.criterion}</span>
                  <span className="text-[#4D6943]">
                    {item.score} / {cMax}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#EEF3E9] overflow-hidden">
                  <motion.div
                    className="h-full w-full bg-[#4D6943] origin-left rounded-full"
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: cPct / 100 }}
                    transition={{
                      duration: 0.45,
                      delay: Math.min(idx * 0.05, 0.2),
                      ease: MOTION_EASE_OUT,
                    }}
                  />
                </div>
                {!compact && item.feedback ? (
                  <p className="text-xs text-[#667263] leading-snug">
                    {item.feedback}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className={`grid gap-2.5 ${compact ? "grid-cols-1" : "md:grid-cols-2"}`}>
          <div className="rounded-xl border border-[#D9E5D3] bg-[#E9F3E4]/45 p-3 space-y-1.5">
            <div className="font-mono text-[10px] font-semibold uppercase text-[#4D6943] flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Strengths
            </div>
            <ul className="list-disc pl-4 space-y-1 text-xs text-[#1B251A]">
              {report.strengths.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-[#DFE5DA] bg-white p-3 space-y-1.5">
            <div className="font-mono text-[10px] font-semibold uppercase text-[#1B251A] flex items-center gap-1">
              <Wrench className="h-3.5 w-3.5 text-[#4D6943]" />
              Fix These Next
            </div>
            <ul className="list-disc pl-4 space-y-1 text-xs text-[#2F3D2B]">
              {report.improvements.map((imp, i) => (
                <li key={i}>{imp}</li>
              ))}
            </ul>
          </div>
        </div>

        {onTurnWeakSpotIntoCard && report.improvements.length > 0 ? (
          <button
            type="button"
            disabled={savedCard}
            onClick={async () => {
              const weakSpot = report.improvements[0];
              await onTurnWeakSpotIntoCard({
                topic: report.title,
                front_question: `How do you fix this weak spot in "${report.title}"?`,
                back_answer: weakSpot,
              });
              haptic.success();
              setSavedCard(true);
            }}
            className="brutal-btn cursor-pointer w-full bg-[#4D6943] hover:bg-[#405A37] text-white border-[#4D6943] py-2 px-3 text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
          >
            <Layers className="h-3.5 w-3.5" />
            {savedCard
              ? "Added Weak Spot to SM-2 Deck"
              : "Turn Weak Spot into Flashcard"}
          </button>
        ) : null}
      </div>
    </div>
  );
}
