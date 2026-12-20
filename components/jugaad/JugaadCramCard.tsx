"use client";

import {
  Ban,
  Check,
  CheckSquare,
  Copy,
  Flame,
  Printer,
  Square,
} from "lucide-react";
import { useState } from "react";
import type { JugaadCheatsheet } from "@/lib/db/types";
import { haptic } from "@/lib/haptics";

interface JugaadCramCardProps {
  cheatsheet: JugaadCheatsheet;
}

export function JugaadCramCard({ cheatsheet }: JugaadCramCardProps) {
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [checkedTodo, setCheckedTodo] = useState<Record<number, boolean>>({});
  const [checkedAvoid, setCheckedAvoid] = useState<Record<number, boolean>>({});

  function handleCopyFormula(text: string, idx: number) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      haptic.press();
      void navigator.clipboard.writeText(text);
      setCopiedIndex(idx);
      window.setTimeout(() => setCopiedIndex(null), 1500);
    }
  }

  function handlePrint() {
    haptic.press();
    if (typeof window !== "undefined") {
      window.print();
    }
  }

  function toggleTodo(idx: number) {
    haptic.tap();
    setCheckedTodo((prev) => ({ ...prev, [idx]: !prev[idx] }));
  }

  function toggleAvoid(idx: number) {
    haptic.tap();
    setCheckedAvoid((prev) => ({ ...prev, [idx]: !prev[idx] }));
  }

  const todoDoneCount = Object.values(checkedTodo).filter(Boolean).length;
  const avoidDoneCount = Object.values(checkedAvoid).filter(Boolean).length;

  return (
    <div className="printable-jugaad-sheet brutal-card overflow-hidden">
      <div className="bg-[#1E291B] text-white border-b border-[#4D6943] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-mono text-[10px] font-semibold uppercase text-[#E9F3E4] flex items-center gap-1.5">
            <Flame className="h-3.5 w-3.5" />
            80/20 Exam Survival Cram Card
          </div>
          <h3 className="font-display font-bold text-base tracking-tight truncate mt-0.5">
            {cheatsheet.subject}
          </h3>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {typeof cheatsheet.hours_remaining === "number" ? (
            <span className="rounded-md bg-[#4D6943] border border-white/15 text-[#E9F3E4] font-mono text-xs font-semibold px-2.5 py-1 uppercase">
              {cheatsheet.hours_remaining}h left
            </span>
          ) : null}

          <button
            type="button"
            onClick={handlePrint}
            className="no-print brutal-btn cursor-pointer bg-white text-[#1B251A] border-white px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / PDF
          </button>
        </div>
      </div>

      <div className="p-4 space-y-4 bg-[#F5F9F2]">
        {/* Interactive Checklist: Things to Do & Things to Avoid */}
        <div className="grid gap-3 md:grid-cols-2 break-inside-avoid">
          {/* Things to Do */}
          <div className="rounded-xl border border-[#D9E5D3] bg-white p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="font-mono text-[11px] font-semibold uppercase flex items-center gap-1.5 text-[#047857]">
                <CheckSquare className="h-3.5 w-3.5" />
                Things to Do
              </div>
              <span className="font-mono text-[10px] font-semibold text-[#667263]">
                {todoDoneCount}/{cheatsheet.tier1_must_do.length}
              </span>
            </div>

            <ul className="space-y-1.5">
              {cheatsheet.tier1_must_do.map((item, idx) => {
                const done = Boolean(checkedTodo[idx]);
                return (
                  <li key={`todo-${idx}`}>
                    <button
                      type="button"
                      onClick={() => toggleTodo(idx)}
                      className={`w-full text-left rounded-lg border px-2.5 py-1.5 text-xs flex items-start gap-2 cursor-pointer transition-colors ${
                        done
                          ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]"
                          : "border-[#DFE5DA] bg-[#F5F9F2] text-[#1B251A] hover:border-[#4D6943]/30"
                      }`}
                    >
                      {done ? (
                        <CheckSquare className="h-3.5 w-3.5 text-[#059669] shrink-0 mt-0.5" />
                      ) : (
                        <Square className="h-3.5 w-3.5 text-[#7E9775] shrink-0 mt-0.5" />
                      )}
                      <span className={done ? "line-through opacity-80" : "font-medium"}>
                        {item.topic}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Things to Avoid */}
          <div className="rounded-xl border border-[#DFE5DA] bg-white p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="font-mono text-[11px] font-semibold uppercase flex items-center gap-1.5 text-[#B91C1C]">
                <Ban className="h-3.5 w-3.5" />
                Things to Avoid
              </div>
              {cheatsheet.skip_list.length > 0 ? (
                <span className="font-mono text-[10px] font-semibold text-[#667263]">
                  {avoidDoneCount}/{cheatsheet.skip_list.length}
                </span>
              ) : null}
            </div>

            {cheatsheet.skip_list.length > 0 ? (
              <ul className="space-y-1.5">
                {cheatsheet.skip_list.map((skipItem, sIdx) => {
                  const checked = Boolean(checkedAvoid[sIdx]);
                  return (
                    <li key={`avoid-${sIdx}`}>
                      <button
                        type="button"
                        onClick={() => toggleAvoid(sIdx)}
                        className={`w-full text-left rounded-lg border px-2.5 py-1.5 text-xs flex items-start gap-2 cursor-pointer transition-colors ${
                          checked
                            ? "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]"
                            : "border-[#DFE5DA] bg-[#F5F9F2] text-[#667263] hover:border-[#DC2626]/30"
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="h-3.5 w-3.5 text-[#DC2626] shrink-0 mt-0.5" />
                        ) : (
                          <Square className="h-3.5 w-3.5 text-[#ACB4B2] shrink-0 mt-0.5" />
                        )}
                        <span className={checked ? "line-through opacity-80" : "font-medium"}>
                          {skipItem}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-xs text-[#667263]">
                No low-ROI topics flagged to skip for this subject.
              </p>
            )}
          </div>
        </div>

        {/* Tier 1 Must-Do Cards (Keywords removed) */}
        <div className="space-y-3">
          <div className="font-mono text-[11px] font-semibold uppercase flex items-center gap-2 text-[#667263]">
            <span className="rounded bg-[#4D6943] text-white px-2 py-0.5">
              Tier 1 Must-Do
            </span>
            <span>Highest exam ROI · Learn now</span>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {cheatsheet.tier1_must_do.map((item, idx) => (
              <div
                key={`${item.topic}-${idx}`}
                className="rounded-xl border border-[#DFE5DA] bg-white p-3.5 space-y-2.5 break-inside-avoid"
              >
                <div className="font-display font-semibold text-sm text-[#1B251A] border-b border-[#EEF3E9] pb-1.5">
                  {idx + 1}. {item.topic}
                </div>

                <div className="rounded-lg border border-[#D9E5D3] bg-[#E9F3E4]/60 p-2.5 space-y-0.5">
                  <div className="font-mono text-[10px] font-semibold uppercase text-[#4D6943]">
                    Mnemonic / Memory Hook
                  </div>
                  <p className="text-xs font-medium text-[#1B251A] leading-snug">
                    {item.mnemonic}
                  </p>
                </div>

                {item.formula_or_rule ? (
                  <div className="rounded-lg border border-[#DFE5DA] bg-[#F5F9F2] p-2.5 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[10px] font-semibold uppercase text-[#667263]">
                        Formula / Core Rule
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyFormula(item.formula_or_rule!, idx)
                        }
                        className="no-print cursor-pointer rounded border border-[#DFE5DA] bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-[#1B251A] inline-flex items-center gap-1 hover:bg-[#E9F3E4] hover:text-[#4D6943]"
                      >
                        {copiedIndex === idx ? (
                          <>
                            <Check className="h-3 w-3" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" /> Copy
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="font-mono text-xs text-[#1B251A] whitespace-pre-wrap break-words font-medium">
                      {item.formula_or_rule}
                    </pre>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
