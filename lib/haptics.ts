"use client";

import { WebHaptics } from "web-haptics";

const HAPTICS_STORAGE_KEY = "brutalstudy_haptics_enabled";

let instance: WebHaptics | null = null;

function getHaptics(): WebHaptics | null {
  if (typeof window === "undefined") return null;
  if (!instance) {
    instance = new WebHaptics();
  }
  return instance;
}

export function isHapticsEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const val = window.localStorage.getItem(HAPTICS_STORAGE_KEY);
    return val !== "false";
  } catch {
    return true;
  }
}

export function setHapticsEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(HAPTICS_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // ignore storage errors
  }
}

function fire(preset: string) {
  if (!isHapticsEnabled()) return;
  const h = getHaptics();
  if (!h) return;
  void h.trigger(preset).catch(() => {});
}

export const haptic = {
  /** Subtle 8ms tick for tab/role selection and quick chips */
  tap: () => fire("selection"),
  /** Crisp 15ms tap for buttons, modals, and message send */
  press: () => fire("light"),
  /** Medium 25ms thud for Pomodoro start, Voice call start, or card flip */
  start: () => fire("medium"),
  /** Rigid 10ms snap for delete / clear actions */
  rigid: () => fire("rigid"),
  /** Double pulse for completed Pomodoro, Grade Scorecard, or high recall (3-5) */
  success: () => fire("success"),
  /** Alert pulse for Jugaad emergency mode or voice barge-in interruption */
  warning: () => fire("warning"),
  /** Triple pulse for errors or failed recall (0-2) */
  error: () => fire("error"),
};
