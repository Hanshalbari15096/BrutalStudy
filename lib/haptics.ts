"use client";

export function isHapticsEnabled(): boolean {
  return false;
}

export function setHapticsEnabled(_enabled: boolean): void {
  // Haptics removed per workspace preference
}

export const haptic = {
  tap: () => {},
  press: () => {},
  start: () => {},
  rigid: () => {},
  success: () => {},
  warning: () => {},
  error: () => {},
};
