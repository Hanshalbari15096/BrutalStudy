export interface Sm2Input {
  quality: number; // 0 to 5
  repetitions: number;
  intervalDays: number;
  easinessFactor: number;
  now?: Date;
}

export interface Sm2Result {
  quality: number;
  repetitions: number;
  intervalDays: number;
  easinessFactor: number;
  nextReviewAt: string;
}

export const SM2_QUALITY_LABELS: Array<{
  score: 0 | 1 | 2 | 3 | 4 | 5;
  label: string;
  hint: string;
}> = [
  { score: 0, label: "0", hint: "Blackout" },
  { score: 1, label: "1", hint: "Wrong" },
  { score: 2, label: "2", hint: "Hard Miss" },
  { score: 3, label: "3", hint: "Hard Pass" },
  { score: 4, label: "4", hint: "Good" },
  { score: 5, label: "5", hint: "Easy" },
];

export function calculateSm2(input: Sm2Input): Sm2Result {
  const q = Math.max(0, Math.min(5, Math.round(input.quality)));
  const now = input.now ?? new Date();

  const prevEf = Number.isFinite(input.easinessFactor)
    ? input.easinessFactor
    : 2.5;
  const prevReps = Math.max(0, Math.floor(input.repetitions));
  const prevInterval = Math.max(1, Math.floor(input.intervalDays));

  const rawEf = prevEf + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  const easinessFactor = Number(Math.max(1.3, rawEf).toFixed(2));

  let repetitions: number;
  let intervalDays: number;

  if (q < 3) {
    repetitions = 0;
    intervalDays = 1;
  } else {
    if (prevReps === 0) {
      intervalDays = 1;
    } else if (prevReps === 1) {
      intervalDays = 6;
    } else {
      intervalDays = Math.max(1, Math.round(prevInterval * easinessFactor));
    }
    repetitions = prevReps + 1;
  }

  const nextReviewAt = new Date(
    now.getTime() + intervalDays * 24 * 60 * 60 * 1000
  ).toISOString();

  return {
    quality: q,
    repetitions,
    intervalDays,
    easinessFactor,
    nextReviewAt,
  };
}
