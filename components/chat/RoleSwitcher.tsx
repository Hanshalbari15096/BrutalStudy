"use client";

import {
  Award,
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  HelpCircle,
  Mic,
  RefreshCw,
  Zap,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { STUDY_ROLE_ORDER, STUDY_ROLES, type StudyRoleId } from "@/lib/ai/prompts";
import { haptic } from "@/lib/haptics";
import { MOTION_EASE_OUT } from "@/lib/motion/tokens";

interface RoleSwitcherProps {
  activeRole: StudyRoleId;
  onSelectRole: (role: StudyRoleId) => void;
  direction?: "up" | "down";
  variant?: "pill" | "header";
}

const ROLE_ICONS: Record<StudyRoleId, typeof HelpCircle> = {
  doubt_solver: HelpCircle,
  study_planner: Calendar,
  revision_coach: RefreshCw,
  assignment_grader: Award,
  explainer: BookOpen,
  jugaad_mode: Zap,
  voice_duplex: Mic,
};

export function RoleSwitcher({
  activeRole,
  onSelectRole,
  direction = "down",
  variant = "pill",
}: RoleSwitcherProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const reduceMotion = useReducedMotion();
  const activeMeta = STUDY_ROLES[activeRole];

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function handlePick(roleId: StudyRoleId) {
    if (roleId === "jugaad_mode") {
      haptic.warning();
    } else {
      haptic.tap();
    }
    onSelectRole(roleId);
    setOpen(false);
  }

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Study mode selector"
        onClick={() => {
          haptic.tap();
          setOpen((prev) => !prev);
        }}
        className={
          variant === "header"
            ? "cursor-pointer rounded-lg px-2 py-1 hover:bg-[#EEF3E9] text-sm font-semibold text-[#1B251A] inline-flex items-center gap-1.5 transition-colors"
            : "cursor-pointer rounded-md bg-[#EDF3E9] hover:bg-[#E4EFDE] text-[#384734] px-2.5 py-1 text-xs font-medium inline-flex items-center gap-1 transition-colors"
        }
      >
        <span className="truncate max-w-[160px]">{activeMeta.name}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 opacity-75 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      <AnimatePresence>
        {open ? (
          <motion.div
            role="listbox"
            aria-label="Study agent modes"
            initial={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, y: direction === "up" ? 6 : -6, scale: 0.98 }
            }
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, y: direction === "up" ? 4 : -4, scale: 0.98 }
            }
            transition={{ duration: 0.14, ease: MOTION_EASE_OUT }}
            className={`absolute left-0 z-40 w-[min(420px,90vw)] rounded-2xl border border-[#DFE6D9] bg-white p-2 shadow-[0_24px_60px_-18px_rgba(25,30,22,0.22),0_2px_8px_rgba(25,30,22,0.06)] ${
              direction === "up" ? "bottom-full mb-2" : "top-full mt-2"
            }`}
          >
            <div className="max-h-[70dvh] overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1">
              {STUDY_ROLE_ORDER.map((roleId, idx) => {
                const role = STUDY_ROLES[roleId];
                const isSelected = activeRole === roleId;
                const Icon = ROLE_ICONS[roleId];

                return (
                  <button
                    key={roleId}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handlePick(roleId)}
                    className={`w-full rounded-xl p-2.5 text-left flex items-start gap-2.5 cursor-pointer border transition-colors ${
                      isSelected
                        ? "bg-[#EFF4EA] border-[#C9D8C0]"
                        : "border-transparent hover:bg-[#F7F9F4]"
                    }`}
                  >
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                        isSelected
                          ? "bg-[#4A6143] text-white"
                          : "bg-[#F2F5EE] text-[#4A6143]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-[#1C221A] truncate">
                          {role.name}
                        </span>
                        {isSelected ? (
                          <Check className="h-3.5 w-3.5 text-[#4A6143] shrink-0" />
                        ) : (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#F4F6F1] border border-[#DAE2D4] text-[#556151] shrink-0">
                            {idx + 1}
                          </span>
                        )}
                      </div>
                      <p className="text-[10.5px] text-[#616C5D] leading-snug mt-0.5">
                        {role.tagline}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
