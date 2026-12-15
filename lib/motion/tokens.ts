export const MOTION_EASE_OUT = [0.23, 1, 0.32, 1] as const;
export const MOTION_EASE_IN_OUT = [0.77, 0, 0.175, 1] as const;
export const MOTION_EASE_DRAWER = [0.32, 0.72, 0, 1] as const;

export const SPRING_INDICATOR = {
  type: "spring" as const,
  duration: 0.35,
  bounce: 0,
};

export const SPRING_PANEL = {
  type: "spring" as const,
  duration: 0.4,
  bounce: 0,
};
