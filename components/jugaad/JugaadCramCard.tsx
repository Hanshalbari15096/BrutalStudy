"use client";

import { Ban, Check, Copy, Flame, Printer } from "lucide-react";
import { useState } from "react";
import type { JugaadCheatsheet } from "@/lib/db/types";
import { haptic } from "@/lib/haptics";

interface JugaadCramCardProps {
  cheatsheet: JugaadCheatsheet;
}

export function JugaadCramCard({ cheatsheet }: JugaadCramCardProps) {
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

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

  return (
    <div className="printable-jugaad-sheet brutal-card overflow-hidden">
      <div className="bg-[#2E1434] text-white border-b border-[#4B2354] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-mono text-[10px] font-semibold uppercase text-[#F2E5F6] flex items-center gap-1.5">
            <Flame className="h-3.5 w-3.5" />
            80/20 Exam Survival Cram Card
          </div>
          <h3 className="font-display font-bold text-base tracking-tight truncate mt-0.5">
            {cheatsheet.subject}
          </h3>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {typeof cheatsheet.hours_remaining === "number" ? (
            <span className="rounded-md bg-[#4B2354] border border-white/15 text-[#F2E5F6] font-mono text-xs font-semibold px-2.5 py-1 uppercase">
              {cheatsheet.hours_remaining}h left
            </span>
          ) : null}

          <button
            type="button"
            onClick={handlePrint}
            className="no-print brutal-btn cursor-pointer bg-white text-[#141216] border-white px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / PDF
          </button>
        </div>
      </div>

      <div className="p-4 space-y-4 bg-[#FAF9FB]">
        <div className="space-y-3">
          <div className="font-mono text-[11px] font-semibold uppercase flex items-center gap-2 text-[#6B6671]">
            <span className="rounded bg-[#4B2354] text-white px-2 py-0.5">
              Tier 1 Must-Do
            </span>
            <span>Highest exam ROI · Learn now</span>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {cheatsheet.tier1_must_do.map((item, idx) => (
              <div
                key={`${item.topic}-${idx}`}
                className="rounded-xl border border-[#E6E2EC] bg-white p-3.5 space-y-2.5 break-inside-avoid"
              >
                <div className="font-display font-semibold text-sm text-[#141216] border-b border-[#F0ECF5] pb-1.5">
                  {idx + 1}. {item.topic}
                </div>

                <div className="space-y-1">
                  <div className="font-mono text-[10px] font-semibold uppercase text-[#6B6671]">
                    Mark-Fetching Keywords
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {item.keywords.map((kw, kIdx) => (
                      <span
                        key={kIdx}
                        className="rounded bg-[#141216] text-white px-2 py-0.5 font-mono text-[11px] font-medium"
                      >
                        {kw}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="rounded-lg border border-[#E6DCEB] bg-[#F2E5F6]/60 p-2.5 space-y-0.5">
                  <div className="font-mono text-[10px] font-semibold uppercase text-[#4B2354]">
                    Mnemonic / Memory Hook
                  </div>
                  <p className="text-xs font-medium text-[#141216] leading-snug">
                    {item.mnemonic}
                  </p>
                </div>

                {item.formula_or_rule ? (
                  <div className="rounded-lg border border-[#E6E2EC] bg-[#FAF9FB] p-2.5 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[10px] font-semibold uppercase text-[#6B6671]">
                        Formula / Core Rule
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyFormula(item.formula_or_rule!, idx)
                        }
                        className="no-print cursor-pointer rounded border border-[#E6E2EC] bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-[#141216] inline-flex items-center gap-1 hover:bg-[#F2E5F6] hover:text-[#4B2354]"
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
                    <pre className="font-mono text-xs text-[#141216] whitespace-pre-wrap break-words font-medium">
                      {item.formula_or_rule}
                    </pre>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>

        {cheatsheet.skip_list.length > 0 ? (
          <div className="rounded-xl border border-[#E6E2EC] bg-white p-3.5 space-y-2 break-inside-avoid">
            <div className="font-mono text-xs font-semibold uppercase flex items-center gap-1.5 text-[#4B2354]">
              <Ban className="h-4 w-4" />
              Skip List (Low ROI — safe to ignore)
            </div>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {cheatsheet.skip_list.map((skipItem, sIdx) => (
                <li
                  key={sIdx}
                  className="rounded-lg border border-[#E6E2EC] bg-[#FAF9FB] px-2.5 py-1.5 font-mono text-xs line-through text-[#6B6671]"
                >
                  {skipItem}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
