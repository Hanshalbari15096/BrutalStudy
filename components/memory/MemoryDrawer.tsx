"use client";

import { Brain, Globe, MessageSquare, RefreshCw, X } from "lucide-react";
import type { DbMemoryFact, MemoryCategory } from "@/lib/db/types";
import { haptic } from "@/lib/haptics";

interface MemoryDrawerProps {
  chatFacts: DbMemoryFact[];
  globalFacts: DbMemoryFact[];
  storageMode: "supabase" | "local-fallback";
  isLoading: boolean;
  onRefresh: () => void;
  onDeleteFact: (factId: string) => void;
}

const CATEGORY_BADGE: Record<
  MemoryCategory,
  { label: string; badgeClass: string }
> = {
  weak_topic: {
    label: "Weak topic",
    badgeClass: "bg-[#E9F3E4] text-[#4D6943]",
  },
  misconception: {
    label: "Misconception",
    badgeClass: "bg-[#4D6943] text-white",
  },
  mastered_topic: {
    label: "Mastered",
    badgeClass: "bg-[#1B251A] text-white",
  },
  exam_date: {
    label: "Exam date",
    badgeClass: "bg-[#EEF3E9] text-[#1B251A]",
  },
  preference: {
    label: "Preference",
    badgeClass: "bg-[#EEF3E9] text-[#4D6943]",
  },
  goal: {
    label: "Goal",
    badgeClass: "bg-[#1E291B] text-white",
  },
};

function FactChip({
  fact,
  onDelete,
}: {
  fact: DbMemoryFact;
  onDelete: (id: string) => void;
}) {
  const badge = CATEGORY_BADGE[fact.category] ?? CATEGORY_BADGE.weak_topic;

  return (
    <div className="rounded-lg border border-[#DFE5DA] bg-white p-2.5 space-y-1">
      <div className="flex items-center justify-between gap-1.5">
        <span
          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${badge.badgeClass}`}
        >
          {badge.label}
        </span>
        <button
          type="button"
          onClick={() => {
            haptic.rigid();
            onDelete(fact.id);
          }}
          title="Delete memory fact"
          aria-label={`Delete ${fact.topic}`}
          className="rounded p-0.5 text-[#667263] hover:bg-[#E9F3E4] hover:text-[#4D6943] cursor-pointer transition-colors"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
      <div className="text-xs font-semibold text-[#1B251A] leading-snug">
        {fact.topic}
      </div>
      <p className="text-[11px] text-[#667263] leading-snug">
        {fact.fact_text}
      </p>
    </div>
  );
}

export function MemoryDrawer({
  chatFacts,
  globalFacts,
  storageMode,
  isLoading,
  onRefresh,
  onDeleteFact,
}: MemoryDrawerProps) {
  return (
    <section
      aria-label="Chat Memory Drawer"
      className="brutal-card overflow-hidden"
    >
      <div className="border-b border-[#DFE5DA] px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white">
        <span className="text-xs font-semibold text-[#1B251A] flex items-center gap-1.5">
          <Brain className="h-3.5 w-3.5 text-[#4D6943]" strokeWidth={2} />
          Chat Memory
        </span>
        <div className="flex items-center gap-1.5">
          <span className="rounded-md bg-[#E9F3E4] text-[#4D6943] font-mono text-[9px] font-semibold px-1.5 py-0.5 uppercase">
            {storageMode === "supabase" ? "PGVECTOR" : "LOCAL"}
          </span>
          <button
            type="button"
            onClick={() => {
              haptic.tap();
              onRefresh();
            }}
            title="Refresh extracted memories"
            aria-label="Refresh extracted memories"
            className="rounded-md border border-[#DFE5DA] bg-white p-1 text-[#667263] hover:text-[#1B251A] cursor-pointer hover:bg-[#F5F9F2]"
          >
            <RefreshCw
              className={`h-3 w-3 ${isLoading ? "animate-spin" : ""}`}
            />
          </button>
        </div>
      </div>

      <div className="p-3 space-y-3 bg-[#F5F9F2]">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between font-mono text-[10px] font-semibold uppercase text-[#667263]">
            <span className="inline-flex items-center gap-1">
              <MessageSquare className="h-3 w-3" />
              This Chat ({chatFacts.length})
            </span>
            <span>Isolated</span>
          </div>

          {chatFacts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#DAE2D7] bg-white p-2.5 text-[11px] text-[#667263]">
              No chat-specific misconceptions or doubts extracted yet.
            </div>
          ) : (
            <div className="space-y-2">
              {chatFacts.map((fact) => (
                <FactChip key={fact.id} fact={fact} onDelete={onDeleteFact} />
              ))}
            </div>
          )}
        </div>

        <div className="border-t border-[#DFE5DA] pt-2.5 space-y-1.5">
          <div className="flex items-center justify-between font-mono text-[10px] font-semibold uppercase text-[#667263]">
            <span className="inline-flex items-center gap-1">
              <Globe className="h-3 w-3" />
              Global Profile ({globalFacts.length})
            </span>
            <span>Shared</span>
          </div>

          {globalFacts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#DAE2D7] bg-white p-2.5 text-[11px] text-[#667263]">
              Weak topics &amp; exam dates shared across all chats appear here.
            </div>
          ) : (
            <div className="space-y-2">
              {globalFacts.map((fact) => (
                <FactChip key={fact.id} fact={fact} onDelete={onDeleteFact} />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
