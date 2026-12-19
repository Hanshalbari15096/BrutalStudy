"use client";

import { Eye, Layers, Plus, Sparkles, Trash2 } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { FormEvent, useState } from "react";
import type { DbRevisionCard } from "@/lib/db/types";
import { haptic } from "@/lib/haptics";
import { MOTION_EASE_OUT } from "@/lib/motion/tokens";
import { SM2_QUALITY_LABELS } from "@/lib/study/sm2";

interface FlashcardDeckProps {
  cards: DbRevisionCard[];
  onCreateCard: (input: {
    topic: string;
    front_question: string;
    back_answer: string;
  }) => Promise<void>;
  onGradeCard: (cardId: string, quality: number) => Promise<void>;
  onDeleteCard: (cardId: string) => Promise<void>;
  onOpenVisualStudio?: () => void;
}

function formatDueBadge(nextReviewAt: string): { text: string; isDue: boolean } {
  const diffMs = new Date(nextReviewAt).getTime() - Date.now();
  if (diffMs <= 0) {
    return { text: "DUE NOW", isDue: true };
  }
  const hours = Math.round(diffMs / 3_600_000);
  if (hours < 24) {
    return { text: `IN ${Math.max(1, hours)}H`, isDue: false };
  }
  const days = Math.round(hours / 24);
  return { text: `IN ${days}D`, isDue: false };
}

export function FlashcardDeck({
  cards,
  onCreateCard,
  onGradeCard,
  onDeleteCard,
  onOpenVisualStudio,
}: FlashcardDeckProps) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [topic, setTopic] = useState("");
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const reduceMotion = useReducedMotion();

  const nowMs = Date.now();
  const dueCards = cards.filter(
    (c) => new Date(c.next_review_at).getTime() <= nowMs
  );
  const activePool = dueCards.length > 0 ? dueCards : cards;
  const safeIdx = activePool.length > 0 ? selectedIdx % activePool.length : 0;
  const currentCard = activePool[safeIdx] ?? null;

  async function handleAddSubmit(e: FormEvent) {
    e.preventDefault();
    if (!topic.trim() || !front.trim() || !back.trim() || isSaving) return;
    setIsSaving(true);
    await onCreateCard({
      topic: topic.trim(),
      front_question: front.trim(),
      back_answer: back.trim(),
    });
    setTopic("");
    setFront("");
    setBack("");
    setShowAddForm(false);
    setIsSaving(false);
    haptic.success();
  }

  async function handleGrade(quality: number) {
    if (!currentCard) return;
    if (quality < 3) {
      haptic.error();
    } else {
      haptic.success();
    }
    setRevealed(false);
    await onGradeCard(currentCard.id, quality);
    setSelectedIdx(0);
  }

  return (
    <section
      aria-label="SM-2 Revision Flashcard Deck"
      className="brutal-card overflow-hidden"
    >
      <div className="border-b border-[#E6E2EC] px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white">
        <span className="text-xs font-semibold text-[#141216] flex items-center gap-1.5">
          <Layers className="h-3.5 w-3.5 text-[#4B2354]" strokeWidth={2} />
          SM-2 Deck
        </span>
        <div className="flex items-center gap-1.5">
          {onOpenVisualStudio ? (
            <button
              type="button"
              onClick={onOpenVisualStudio}
              title="Make visual flashcards from handwritten notes"
              className="rounded-md bg-[#4B2354] hover:bg-[#5C2D67] text-white px-2 py-0.5 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Sparkles className="h-3 w-3" />
              Visual
            </button>
          ) : null}
          <span className="rounded-md bg-[#F2E5F6] text-[#4B2354] font-mono text-[10px] font-semibold px-1.5 py-0.5 uppercase">
            {dueCards.length} due / {cards.length}
          </span>
          <button
            type="button"
            onClick={() => setShowAddForm(!showAddForm)}
            title="Add flashcard"
            className="rounded-md border border-[#E6E2EC] bg-white p-1 text-[#6B6671] hover:text-[#141216] cursor-pointer hover:bg-[#FAF9FB]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="p-3 space-y-3 bg-[#FAF9FB]">
        {showAddForm ? (
          <form
            onSubmit={handleAddSubmit}
            className="rounded-xl border border-[#E6E2EC] bg-white p-2.5 space-y-2"
          >
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Topic (e.g. DBMS 3NF)"
              className="brutal-input w-full px-2.5 py-1.5 text-xs"
            />
            <textarea
              rows={2}
              value={front}
              onChange={(e) => setFront(e.target.value)}
              placeholder="Front question..."
              className="brutal-input w-full px-2.5 py-1.5 text-xs resize-none"
            />
            <textarea
              rows={2}
              value={back}
              onChange={(e) => setBack(e.target.value)}
              placeholder="Back answer..."
              className="brutal-input w-full px-2.5 py-1.5 text-xs resize-none"
            />
            <button
              type="submit"
              disabled={isSaving || !topic.trim() || !front.trim() || !back.trim()}
              className="brutal-btn cursor-pointer w-full bg-[#4B2354] text-white border-[#4B2354] py-1.5 text-xs disabled:opacity-50"
            >
              {isSaving ? "Saving..." : "Save SM-2 Card"}
            </button>
          </form>
        ) : null}

        {!currentCard ? (
          <div className="rounded-lg border border-dashed border-[#DCD6E6] bg-white p-3 text-xs text-[#6B6671]">
            Switch to <code className="bg-[#F2E5F6] text-[#4B2354] px-1 rounded">/revise</code> or click{" "}
            <strong>+</strong> to generate SM-2 active-recall flashcards.
          </div>
        ) : (
          <div className="rounded-xl border border-[#E6E2EC] bg-white p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-1.5">
              <span className="rounded-md bg-[#F2E5F6] text-[#4B2354] px-2 py-0.5 font-mono text-[10px] font-semibold truncate">
                {currentCard.topic}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                {(() => {
                  const due = formatDueBadge(currentCard.next_review_at);
                  return (
                    <span
                      className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                        due.isDue
                          ? "bg-[#4B2354] text-white"
                          : "bg-[#F3F1F5] text-[#6B6671]"
                      }`}
                    >
                      {due.text}
                    </span>
                  );
                })()}
                <button
                  type="button"
                  aria-label="Delete flashcard"
                  onClick={() => {
                    haptic.rigid();
                    void onDeleteCard(currentCard.id);
                  }}
                  className="rounded p-1 text-[#6B6671] hover:bg-[#F2E5F6] hover:text-[#4B2354] cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>

            <div className="text-xs font-medium text-[#141216] leading-relaxed">
              {currentCard.front_question}
            </div>

            <AnimatePresence mode="popLayout" initial={false}>
              {revealed ? (
                <motion.div
                  key={`revealed-${currentCard.id}`}
                  initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
                  animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
                  exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
                  className="space-y-2.5 border-t border-[#E6E2EC] pt-2.5"
                >
                  <div className="rounded-lg bg-[#FAF9FB] border border-[#E6E2EC] p-2.5 text-xs text-[#141216] leading-relaxed">
                    {currentCard.back_answer}
                  </div>

                  <div>
                    <div className="font-mono text-[10px] font-semibold uppercase text-[#6B6671] mb-1.5">
                      Rate Recall (0–5 SM-2)
                    </div>
                    <div className="grid grid-cols-6 gap-1">
                      {SM2_QUALITY_LABELS.map((item) => (
                        <button
                          key={item.score}
                          type="button"
                          title={item.hint}
                          onClick={() => void handleGrade(item.score)}
                          className={`cursor-pointer rounded-md border py-1 font-mono text-xs font-semibold transition-colors ${
                            item.score < 3
                              ? "border-[#E6E2EC] bg-[#FAF9FB] text-[#6B6671] hover:bg-[#141216] hover:text-white"
                              : "border-[#E6DCEB] bg-[#F2E5F6] text-[#4B2354] hover:bg-[#4B2354] hover:text-white"
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </motion.div>
              ) : (
                <motion.button
                  key={`hidden-${currentCard.id}`}
                  type="button"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14, ease: MOTION_EASE_OUT }}
                  onClick={() => {
                    haptic.start();
                    setRevealed(true);
                  }}
                  className="brutal-btn cursor-pointer w-full bg-[#4B2354] hover:bg-[#5C2D67] text-white border-[#4B2354] py-1.5 text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Show Answer
                </motion.button>
              )}
            </AnimatePresence>

            <div className="flex items-center justify-between font-mono text-[10px] text-[#6B6671] border-t border-[#F0ECF5] pt-2">
              <span>
                EF: {currentCard.easiness_factor.toFixed(2)} · Int:{" "}
                {currentCard.interval_days}d · Reps: {currentCard.repetitions}
              </span>
              {activePool.length > 1 ? (
                <button
                  type="button"
                  onClick={() => {
                    setRevealed(false);
                    setSelectedIdx((prev) => (prev + 1) % activePool.length);
                  }}
                  className="underline font-bold text-ink cursor-pointer"
                >
                  Next ({safeIdx + 1}/{activePool.length})
                </button>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
