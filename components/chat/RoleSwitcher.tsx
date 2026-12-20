"use client";

import { Check, ChevronDown } from "lucide-react";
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
            className={`absolute left-0 z-40 w-[min(340px,86vw)] rounded-xl border border-[#DFE5DA] bg-white p-1.5 shadow-[0_14px_38px_rgba(27,37,26,0.14)] ${
              direction === "up" ? "bottom-full mb-2" : "top-full mt-1.5"
            }`}
          >
            <div className="max-h-[70dvh] overflow-y-auto space-y-0.5">
              {STUDY_ROLE_ORDER.map((roleId, idx) => {
                const role = STUDY_ROLES[roleId];
                const isSelected = activeRole === roleId;

                return (
                  <button
                    key={roleId}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handlePick(roleId)}
                    className={`w-full rounded-lg px-3 py-2 text-left flex items-start justify-between gap-3 cursor-pointer transition-colors ${
                      isSelected
                        ? "bg-[#E9F3E4]/70"
                        : "hover:bg-[#F5F9F2]"
                    }`}
                  >
                    <div className="min-w-0">
                      <div
                        className={`text-[13px] leading-snug ${
                          isSelected
                            ? "font-semibold text-[#4D6943]"
                            : "font-medium text-[#1B251A]"
                        }`}
                      >
                        {role.name}
                      </div>
                      <div className="text-[11.5px] text-[#667263] leading-snug mt-0.5 line-clamp-1">
                        {role.tagline}
                      </div>
                    </div>

                    <span className="shrink-0 mt-0.5 text-xs font-mono">
                      {isSelected ? (
                        <Check
                          className="h-4 w-4 text-[#4D6943]"
                          strokeWidth={2.5}
                        />
                      ) : (
                        <span className="text-[#667263]">{idx + 1}</span>
                      )}
                    </span>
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
