"use client";

import { Check, ChevronDown, Search } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { haptic } from "@/lib/haptics";
import { MOTION_EASE_OUT } from "@/lib/motion/tokens";

export interface ModelOptionItem {
  id: string;
  label: string;
  provider: string;
  modelId: string;
}

interface ModelPaletteProps {
  selectedModel: string;
  availableModels: ModelOptionItem[];
  onSelectModel: (id: string) => void;
  title?: string;
}

const PROVIDER_ORDER = ["omniroute", "google", "openai", "groq", "fcc", "opencode", "auto"];

function providerHeading(provider: string): string {
  switch (provider.toLowerCase()) {
    case "omniroute":
      return "OmniRoute";
    case "google":
      return "Google";
    case "openai":
      return "OpenAI";
    case "groq":
      return "Groq";
    case "fcc":
      return "FCC Proxy";
    case "opencode":
      return "OpenCode";
    default:
      return provider.toUpperCase();
  }
}

function modelTag(modelId: string): { label: string; free: boolean } {
  const lower = modelId.toLowerCase();
  if (lower.includes("free") || lower.includes("auto")) {
    return { label: lower.includes("fast") ? "Fast" : lower.includes("code") ? "Code" : lower.includes("reason") ? "Deep" : "Free", free: true };
  }
  if (lower.includes("lite")) return { label: "Lite", free: false };
  if (lower.includes("flash")) return { label: "Fast", free: false };
  if (lower.includes("opus") || lower.includes("reason")) return { label: "Deep", free: false };
  if (lower.includes("sonnet")) return { label: "Balanced", free: false };
  return { label: "Model", free: false };
}

export function ModelPalette({
  selectedModel,
  availableModels,
  onSelectModel,
  title,
}: ModelPaletteProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    window.setTimeout(() => inputRef.current?.focus(), 30);

    function onPointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const activeItem = availableModels.find((m) => m.id === selectedModel);
  const displayProvider = activeItem
    ? providerHeading(activeItem.provider)
    : selectedModel.startsWith("omniroute:")
      ? "OmniRoute"
      : selectedModel.startsWith("opencode:")
        ? "OpenCode"
        : selectedModel.startsWith("fcc:")
          ? "FCC"
          : "Auto";
  const displayName = activeItem
    ? activeItem.modelId || activeItem.label
    : selectedModel.replace(/^(omniroute|opencode|fcc|google|openai|groq):/i, "");

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = availableModels.filter(
      (m) =>
        !q ||
        m.modelId.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q) ||
        m.label.toLowerCase().includes(q)
    );
    const map = new Map<string, ModelOptionItem[]>();
    for (const item of list) {
      const key = item.provider.toLowerCase();
      const bucket = map.get(key) ?? [];
      bucket.push(item);
      map.set(key, bucket);
    }
    return Array.from(map.entries()).sort((a, b) => {
      const ia = PROVIDER_ORDER.indexOf(a[0]);
      const ib = PROVIDER_ORDER.indexOf(b[0]);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }, [availableModels, query]);

  return (
    <div ref={containerRef} className="relative hidden md:block">
      <button
        type="button"
        title={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          haptic.tap();
          setOpen((v) => !v);
        }}
        className="cursor-pointer inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white border border-[#D4DFCC] hover:border-[#4A6143] text-xs text-[#1C221A] shadow-[0_1px_2px_rgba(33,38,30,0.04)] transition-colors max-w-[230px]"
      >
        <span className="h-2 w-2 rounded-full bg-[#4A6143] shrink-0" />
        <span className="text-[#687364] font-normal shrink-0">{displayProvider}</span>
        <span className="font-mono text-[11px] font-semibold truncate">{displayName}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-[#7E897A] shrink-0 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      <AnimatePresence>
        {open ? (
          <motion.div
            role="listbox"
            aria-label="Available AI models"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.14, ease: MOTION_EASE_OUT }}
            className="absolute right-0 top-full mt-2 z-50 w-[300px] rounded-2xl bg-white border border-[#DCE4D5] overflow-hidden shadow-[0_24px_60px_-18px_rgba(25,30,22,0.22),0_2px_8px_rgba(25,30,22,0.06)]"
          >
            <div className="px-3.5 py-2.5 border-b border-[#EEF2EA] flex items-center gap-2">
              <Search className="h-3.5 w-3.5 text-[#7A8676] shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter models (free, fast, gemini...)"
                className="flex-1 text-xs outline-none bg-transparent text-[#1C221A] placeholder:text-[#96A191]"
              />
            </div>

            <div className="max-h-72 overflow-y-auto p-2 space-y-2">
              {grouped.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#6A7666]">
                  No models match &ldquo;{query}&rdquo;.
                </div>
              ) : (
                grouped.map(([provider, rows]) => (
                  <div key={provider}>
                    <div className="px-2.5 py-1 font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#7A8676]">
                      {providerHeading(provider)}
                    </div>
                    <div className="space-y-0.5">
                      {rows.map((r) => {
                        const act = r.id === selectedModel;
                        const tag = modelTag(r.modelId || r.label);
                        return (
                          <button
                            key={r.id}
                            type="button"
                            role="option"
                            aria-selected={act}
                            onClick={() => {
                              haptic.tap();
                              onSelectModel(r.id);
                              setOpen(false);
                              setQuery("");
                            }}
                            className={`cursor-pointer w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left transition-colors ${
                              act
                                ? "bg-[#EFF4EA] text-[#1C221A]"
                                : "hover:bg-[#F7F9F4] text-[#353E32]"
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                                  act ? "bg-[#4A6143]" : "bg-transparent"
                                }`}
                              />
                              <span
                                className={`font-mono text-[11px] truncate ${
                                  act ? "font-semibold" : ""
                                }`}
                              >
                                {r.modelId || r.label}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span
                                className={`text-[9.5px] px-1.5 py-0.5 rounded-full ${
                                  tag.free
                                    ? "bg-[#E5EFE0] text-[#2F4A28]"
                                    : "bg-[#F3F5F1] text-[#5F695B]"
                                }`}
                              >
                                {tag.label}
                              </span>
                              {act ? (
                                <Check className="h-3.5 w-3.5 text-[#4A6143]" />
                              ) : null}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
