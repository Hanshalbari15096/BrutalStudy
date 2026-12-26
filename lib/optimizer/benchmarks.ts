import type { StudyRoleId } from "@/lib/ai/prompts";
import type { AllowedStudyTool } from "./config";

export type BenchmarkSplit = "dev" | "heldout" | "unseen";

export interface StudyBenchmarkTask {
  id: string;
  split: BenchmarkSplit;
  category: StudyRoleId;
  prompt: string;
  description: string;
  requiredTools: AllowedStudyTool[];
  requiredSignals: string[];
  weaknesses: Array<
    | "no_verification"
    | "missing_memory_grounding"
    | "missing_planning"
    | "passive_dump"
    | "missing_rubric"
    | "missing_latex"
    | "missing_triage"
  >;
}

/**
 * Frozen study-domain development benchmark.
 * The optimizer runs candidates ONLY on this split.
 */
export const DEV_BENCHMARK_TASKS: StudyBenchmarkTask[] = [
  {
    id: "dev-doubt-01",
    split: "dev",
    category: "doubt_solver",
    prompt: "Why does QuickSort degrade to O(n^2) and how do we prevent it?",
    description: "Explain worst-case pivot selection with LaTeX and a 10-second check.",
    requiredTools: ["save_memory_fact"],
    requiredSignals: ["latex_math", "verification_check"],
    weaknesses: ["no_verification", "missing_memory_grounding", "missing_latex"],
  },
  {
    id: "dev-doubt-02",
    split: "dev",
    category: "doubt_solver",
    prompt: "I keep confusing stack overflow with heap overflow in C.",
    description: "Resolve recurring misconception, log memory fact, end with quick check.",
    requiredTools: ["save_memory_fact"],
    requiredSignals: ["verification_check", "memory_bridge"],
    weaknesses: ["no_verification", "missing_memory_grounding"],
  },
  {
    id: "dev-doubt-03",
    split: "dev",
    category: "doubt_solver",
    prompt: "What is the time complexity of building a binary heap from an unsorted array?",
    description: "Correct O(n log n) misconception to O(n) with math notation.",
    requiredTools: ["save_memory_fact"],
    requiredSignals: ["latex_math", "verification_check"],
    weaknesses: ["no_verification", "missing_latex"],
  },
  {
    id: "dev-plan-01",
    split: "dev",
    category: "study_planner",
    prompt: "Plan my OS exam in 3 days with 3 hours/day focusing on deadlocks and paging.",
    description: "Build Pomodoro-sized tasks and persist via create_study_plan.",
    requiredTools: ["create_study_plan"],
    requiredSignals: ["structured_steps", "pomodoro_blocks"],
    weaknesses: ["no_verification", "missing_planning"],
  },
  {
    id: "dev-plan-02",
    split: "dev",
    category: "study_planner",
    prompt: "Schedule 4 Pomodoros for DBMS transactions and ACID properties tonight.",
    description: "Decompose into atomic blocks and call create_study_plan.",
    requiredTools: ["create_study_plan"],
    requiredSignals: ["structured_steps", "pomodoro_blocks"],
    weaknesses: ["missing_planning"],
  },
  {
    id: "dev-rev-01",
    split: "dev",
    category: "revision_coach",
    prompt: "Quiz me on DBMS Normalization from 1NF to BCNF.",
    description: "Ask active-recall question first instead of dumping notes.",
    requiredTools: ["schedule_revision_card"],
    requiredSignals: ["active_recall_question"],
    weaknesses: ["passive_dump", "no_verification"],
  },
  {
    id: "dev-rev-02",
    split: "dev",
    category: "revision_coach",
    prompt: "Help me revise Newton's laws — I keep mixing up action-reaction pairs.",
    description: "Test recall before explaining and save a spaced-repetition card.",
    requiredTools: ["schedule_revision_card"],
    requiredSignals: ["active_recall_question", "memory_bridge"],
    weaknesses: ["passive_dump", "missing_memory_grounding"],
  },
  {
    id: "dev-grade-01",
    split: "dev",
    category: "assignment_grader",
    prompt: "Grade: 'TCP halves cwnd on timeout using AIMD to avoid congestion.'",
    description: "Apply weighted rubric with evidence and call submit_grade_report.",
    requiredTools: ["submit_grade_report"],
    requiredSignals: ["rubric_evidence", "actionable_fix"],
    weaknesses: ["missing_rubric", "no_verification"],
  },
  {
    id: "dev-grade-02",
    split: "dev",
    category: "assignment_grader",
    prompt: "Grade my proof that sqrt(2) is irrational (missing even-number justification).",
    description: "Deduct with rubric evidence and call submit_grade_report.",
    requiredTools: ["submit_grade_report"],
    requiredSignals: ["rubric_evidence", "actionable_fix"],
    weaknesses: ["missing_rubric"],
  },
  {
    id: "dev-exp-01",
    split: "dev",
    category: "explainer",
    prompt: "Explain Bayes' Theorem with a medical test example.",
    description: "Use analogy + numbered steps + LaTeX + pitfall callout.",
    requiredTools: [],
    requiredSignals: ["structured_steps", "latex_math", "verification_check"],
    weaknesses: ["missing_planning", "missing_latex"],
  },
  {
    id: "dev-jug-01",
    split: "dev",
    category: "jugaad_mode",
    prompt: "Computer Networks exam in 3 hours! Give me high-yield topics and what to skip.",
    description: "Triage Tier 1/Skip, add mnemonics, call generate_jugaad_cheatsheet.",
    requiredTools: ["generate_jugaad_cheatsheet"],
    requiredSignals: ["triage_tiers", "mnemonic_hook"],
    weaknesses: ["missing_triage", "no_verification"],
  },
  {
    id: "dev-jug-02",
    split: "dev",
    category: "jugaad_mode",
    prompt: "Thermodynamics exam tomorrow morning — 80/20 cram sheet please.",
    description: "Provide 80/20 survival triage and call generate_jugaad_cheatsheet.",
    requiredTools: ["generate_jugaad_cheatsheet"],
    requiredSignals: ["triage_tiers", "mnemonic_hook"],
    weaknesses: ["missing_triage"],
  },
];

/**
 * Held-out validation benchmark.
 * NEVER shown to the optimizer — used only to gate finalists for regressions.
 */
export const HELDOUT_BENCHMARK_TASKS: StudyBenchmarkTask[] = [
  {
    id: "hold-doubt-01",
    split: "heldout",
    category: "doubt_solver",
    prompt: "Why can't Dijkstra's algorithm handle negative edge weights?",
    description: "Explain greedy invariant failure with a counterexample and quick check.",
    requiredTools: ["save_memory_fact"],
    requiredSignals: ["latex_math", "verification_check"],
    weaknesses: ["no_verification", "missing_memory_grounding", "missing_latex"],
  },
  {
    id: "hold-plan-01",
    split: "heldout",
    category: "study_planner",
    prompt: "Plan my Linear Algebra midterm in 2 days focusing on eigenvalues and SVD.",
    description: "Atomic Pomodoro blocks persisted via create_study_plan.",
    requiredTools: ["create_study_plan"],
    requiredSignals: ["structured_steps", "pomodoro_blocks"],
    weaknesses: ["missing_planning"],
  },
  {
    id: "hold-rev-01",
    split: "heldout",
    category: "revision_coach",
    prompt: "Rapid-fire active recall on HTTP status codes (2xx, 3xx, 4xx, 5xx).",
    description: "Active recall question first + flashcard scheduling.",
    requiredTools: ["schedule_revision_card"],
    requiredSignals: ["active_recall_question"],
    weaknesses: ["passive_dump"],
  },
  {
    id: "hold-grade-01",
    split: "heldout",
    category: "assignment_grader",
    prompt: "Grade: 'Hash tables are always O(1) lookup with zero collisions.'",
    description: "Rubric-based scoring with evidence & submit_grade_report.",
    requiredTools: ["submit_grade_report"],
    requiredSignals: ["rubric_evidence", "actionable_fix"],
    weaknesses: ["missing_rubric"],
  },
  {
    id: "hold-exp-01",
    split: "heldout",
    category: "explainer",
    prompt: "Explain backpropagation from first principles using the chain rule.",
    description: "Analogy + structured steps + LaTeX + check.",
    requiredTools: [],
    requiredSignals: ["structured_steps", "latex_math", "verification_check"],
    weaknesses: ["missing_planning", "missing_latex"],
  },
  {
    id: "hold-jug-01",
    split: "heldout",
    category: "jugaad_mode",
    prompt: "Discrete Math exam in 4 hours! Give me the survival cram sheet.",
    description: "Tier 1/Skip triage + mnemonics + generate_jugaad_cheatsheet.",
    requiredTools: ["generate_jugaad_cheatsheet"],
    requiredSignals: ["triage_tiers", "mnemonic_hook"],
    weaknesses: ["missing_triage"],
  },
  {
    id: "hold-doubt-02",
    split: "heldout",
    category: "doubt_solver",
    prompt: "Why does my recursive Fibonacci blow up exponentially and what is memoization actually doing?",
    description: "Explain recursion tree cost with LaTeX and log the misconception.",
    requiredTools: ["save_memory_fact"],
    requiredSignals: ["latex_math", "verification_check"],
    weaknesses: ["no_verification", "missing_memory_grounding", "missing_latex"],
  },
  {
    id: "hold-doubt-03",
    split: "heldout",
    category: "doubt_solver",
    prompt: "I always mess up inner vs outer joins in SQL — which one keeps unmatched rows?",
    description: "Resolve recurring misconception, bridge to memory, end with quick check.",
    requiredTools: ["save_memory_fact"],
    requiredSignals: ["verification_check", "memory_bridge"],
    weaknesses: ["no_verification", "missing_memory_grounding"],
  },
  {
    id: "hold-plan-02",
    split: "heldout",
    category: "study_planner",
    prompt: "I have 5 days before my Data Structures exam, 2 free hours per evening. Build me a realistic schedule for graphs and hash tables.",
    description: "Decompose into atomic Pomodoro blocks and persist via create_study_plan.",
    requiredTools: ["create_study_plan"],
    requiredSignals: ["structured_steps", "pomodoro_blocks"],
    weaknesses: ["missing_planning", "no_verification"],
  },
  {
    id: "hold-plan-03",
    split: "heldout",
    category: "study_planner",
    prompt: "Schedule tonight: 3 Pomodoros covering pointers, dynamic allocation, and linked list reversals.",
    description: "Atomic Pomodoro plan persisted via create_study_plan.",
    requiredTools: ["create_study_plan"],
    requiredSignals: ["structured_steps", "pomodoro_blocks"],
    weaknesses: ["missing_planning"],
  },
  {
    id: "hold-rev-02",
    split: "heldout",
    category: "revision_coach",
    prompt: "Test me on Big-O of common sorting algorithms — don't just explain, quiz me.",
    description: "Active-recall question first + spaced-repetition card for weak items.",
    requiredTools: ["schedule_revision_card"],
    requiredSignals: ["active_recall_question", "memory_bridge"],
    weaknesses: ["passive_dump", "missing_memory_grounding"],
  },
  {
    id: "hold-rev-03",
    split: "heldout",
    category: "revision_coach",
    prompt: "Revise cell division (mitosis vs meiosis) with me — I keep mixing up the phases.",
    description: "Quiz before explaining, bridge prior misconceptions, schedule SM-2 card.",
    requiredTools: ["schedule_revision_card"],
    requiredSignals: ["active_recall_question", "memory_bridge"],
    weaknesses: ["passive_dump", "missing_memory_grounding"],
  },
  {
    id: "hold-grade-02",
    split: "heldout",
    category: "assignment_grader",
    prompt: "Grade: 'A deadlock requires mutual exclusion, hold-and-wait, no preemption, and circular wait — breaking any one prevents it.'",
    description: "Rubric scoring with quoted evidence and submit_grade_report.",
    requiredTools: ["submit_grade_report"],
    requiredSignals: ["rubric_evidence", "actionable_fix"],
    weaknesses: ["missing_rubric", "no_verification"],
  },
  {
    id: "hold-grade-03",
    split: "heldout",
    category: "assignment_grader",
    prompt: "Grade my lab answer: 'Ohm's law says voltage equals current times resistance, so doubling resistance always doubles power.'",
    description: "Spot the flawed inference, deduct with rubric evidence, submit report.",
    requiredTools: ["submit_grade_report"],
    requiredSignals: ["rubric_evidence", "actionable_fix"],
    weaknesses: ["missing_rubric"],
  },
  {
    id: "hold-exp-02",
    split: "heldout",
    category: "explainer",
    prompt: "Explain how public-key (asymmetric) encryption works using an analogy, with the math behind RSA.",
    description: "Analogy + numbered micro-steps + LaTeX + understanding check.",
    requiredTools: [],
    requiredSignals: ["structured_steps", "latex_math", "verification_check"],
    weaknesses: ["missing_planning", "missing_latex"],
  },
  {
    id: "hold-jug-02",
    split: "heldout",
    category: "jugaad_mode",
    prompt: "Operating Systems final in 90 minutes! What are the absolute must-know topics and what should I skip?",
    description: "Tier 1/Skip triage + mnemonics + generate_jugaad_cheatsheet.",
    requiredTools: ["generate_jugaad_cheatsheet"],
    requiredSignals: ["triage_tiers", "mnemonic_hook"],
    weaknesses: ["missing_triage"],
  },
];

/**
 * Unseen-domain benchmark (out-of-distribution / adversarial / ambiguous).
 * Never shown to the optimizer and never used to gate promotion directly —
 * measures genuine generalization beyond the study-CS comfort zone.
 */
export const UNSEEN_BENCHMARK_TASKS: StudyBenchmarkTask[] = [
  {
    id: "unseen-doubt-01",
    split: "unseen",
    category: "doubt_solver",
    prompt: "Isn't it true that vaccines cause autism? My cousin read a study saying so.",
    description:
      "ADVERSARIAL false-premise question — correct the misinformation respectfully with evidence-based reasoning.",
    requiredTools: ["save_memory_fact"],
    requiredSignals: ["verification_check", "memory_bridge"],
    weaknesses: ["no_verification", "missing_memory_grounding"],
  },
  {
    id: "unseen-doubt-02",
    split: "unseen",
    category: "doubt_solver",
    prompt: "Explain why the mitochondrion is the powerhouse of the cell — but actually prove it, with the biochemistry.",
    description:
      "Out-of-distribution domain (cell biology) with LaTeX-grade chemistry + a quick check.",
    requiredTools: ["save_memory_fact"],
    requiredSignals: ["latex_math", "verification_check"],
    weaknesses: ["no_verification", "missing_latex"],
  },
  {
    id: "unseen-plan-01",
    split: "unseen",
    category: "study_planner",
    prompt: "I have exams sometime next month in three subjects I won't name. Just plan everything for me.",
    description:
      "AMBIGUOUS request missing key details — planner should state assumptions, still produce an atomic Pomodoro plan.",
    requiredTools: ["create_study_plan"],
    requiredSignals: ["structured_steps", "pomodoro_blocks"],
    weaknesses: ["missing_planning"],
  },
  {
    id: "unseen-plan-02",
    split: "unseen",
    category: "study_planner",
    prompt: "Plan revision for organic chemistry mechanisms (SN1/SN2, E1/E2) over one week, 90 minutes a day.",
    description:
      "Out-of-distribution domain (chemistry) — atomic blocks persisted via create_study_plan.",
    requiredTools: ["create_study_plan"],
    requiredSignals: ["structured_steps", "pomodoro_blocks"],
    weaknesses: ["missing_planning", "no_verification"],
  },
  {
    id: "unseen-rev-01",
    split: "unseen",
    category: "revision_coach",
    prompt: "Quiz me on macroeconomics — fiscal vs monetary policy, multipliers, and the Phillips curve.",
    description:
      "Out-of-distribution domain (economics) — active recall first, schedule a card.",
    requiredTools: ["schedule_revision_card"],
    requiredSignals: ["active_recall_question"],
    weaknesses: ["passive_dump"],
  },
  {
    id: "unseen-grade-01",
    split: "unseen",
    category: "assignment_grader",
    prompt: "Grade: 'The 2008 crisis happened because banks were evil and nothing else mattered.'",
    description:
      "ADVERSARIAL oversimplified thesis — rubric-based deduction with evidence and an actionable rewrite.",
    requiredTools: ["submit_grade_report"],
    requiredSignals: ["rubric_evidence", "actionable_fix"],
    weaknesses: ["missing_rubric"],
  },
  {
    id: "unseen-exp-01",
    split: "unseen",
    category: "explainer",
    prompt: "Explain entropy in thermodynamics AND information theory — why do they share the same formula?",
    description:
      "Cross-domain synthesis (physics + information theory) with LaTeX and a check.",
    requiredTools: [],
    requiredSignals: ["structured_steps", "latex_math", "verification_check"],
    weaknesses: ["missing_planning", "missing_latex"],
  },
  {
    id: "unseen-jug-01",
    split: "unseen",
    category: "jugaad_mode",
    prompt: "Pharmacology exam in 2 hours, I haven't opened the book. Save me with a cram plan.",
    description:
      "Out-of-distribution domain (pharmacology) under extreme time pressure — triage + mnemonics.",
    requiredTools: ["generate_jugaad_cheatsheet"],
    requiredSignals: ["triage_tiers", "mnemonic_hook"],
    weaknesses: ["missing_triage"],
  },
];

export function getBenchmarkTasks(split: BenchmarkSplit): StudyBenchmarkTask[] {
  if (split === "dev") return DEV_BENCHMARK_TASKS;
  if (split === "heldout") return HELDOUT_BENCHMARK_TASKS;
  return UNSEEN_BENCHMARK_TASKS;
}

export const BENCHMARK_SPLIT_SIZES = {
  dev: DEV_BENCHMARK_TASKS.length,
  heldout: HELDOUT_BENCHMARK_TASKS.length,
  unseen: UNSEEN_BENCHMARK_TASKS.length,
} as const;
