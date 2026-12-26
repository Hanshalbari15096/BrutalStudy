import crypto from "node:crypto";
import type { StudyRoleId } from "@/lib/ai/prompts";

/**
 * Tool allowlist for BrutalStudy's self-improving agent.
 * Adding a new tool is a human decision — the optimizer may NEVER add tools.
 */
export const ALLOWED_STUDY_TOOLS = [
  "save_memory_fact",
  "create_study_plan",
  "control_pomodoro_timer",
  "schedule_revision_card",
  "log_quiz_result",
  "submit_grade_report",
  "generate_jugaad_cheatsheet",
] as const;

export type AllowedStudyTool = (typeof ALLOWED_STUDY_TOOLS)[number];

export interface OptimizerLimits {
  maxStepsPerRun: number;
  maxRetries: number;
  maxPlanningSteps: number;
  maxTokensPerRun: number;
  maxCostPerTaskUsd: number;
  timeoutSeconds: number;
}

export const DEFAULT_OPTIMIZER_LIMITS: OptimizerLimits = {
  maxStepsPerRun: 5,
  maxRetries: 3,
  maxPlanningSteps: 3,
  maxTokensPerRun: 20_000,
  maxCostPerTaskUsd: 0.05,
  timeoutSeconds: 15,
};

export interface WorkflowSettings {
  planningSteps: number; // 0 = no explicit planning pass
  maxSteps: number; // attempt budget per run
  retries: number; // extra attempts after a failed verification check
  useVerificationCheck: boolean; // enforce self-check / tool verification before finishing
  useMemoryRecall: boolean; // explicitly consult student memory & weak topics
  activeRecallFirst: boolean; // quiz student before dumping notes in revision mode
  rubricEnforced: boolean; // enforce structured rubric + evidence before grading
}

export interface ToolConfig {
  allowed: AllowedStudyTool[];
  priority: AllowedStudyTool[];
  descriptions: Record<AllowedStudyTool, string>;
}

/**
 * Complete, immutable, versionable description of one BrutalStudy agent version.
 * This is the ONLY object the optimizer is permitted to mutate.
 */
export interface AgentConfig {
  promptTemplate: string;
  roleAdditions: Partial<Record<StudyRoleId, string[]>>;
  tools: ToolConfig;
  workflow: WorkflowSettings;
  model: string;
  temperature: number;
  pricePer1kTokensUsd: number;
  limits: OptimizerLimits;
}

export interface AgentConfigChanges {
  promptTemplate?: string;
  roleAdditions?: Partial<Record<StudyRoleId, string[]>>;
  tools?: Partial<Pick<ToolConfig, "priority" | "descriptions">>;
  workflow?: Partial<WorkflowSettings>;
  model?: string;
  temperature?: number;
}

export interface ConfigDiffEntry<T = unknown> {
  from: T;
  to: T;
}

export type ConfigDiff = Record<string, unknown>;

export function createBaselineAgentConfig(): AgentConfig {
  return {
    promptTemplate:
      "Answer the student's study question clearly and concisely.",
    roleAdditions: {},
    tools: {
      allowed: [...ALLOWED_STUDY_TOOLS],
      priority: [
        "control_pomodoro_timer",
        "save_memory_fact",
        "create_study_plan",
        "schedule_revision_card",
        "log_quiz_result",
        "submit_grade_report",
        "generate_jugaad_cheatsheet",
      ],
      descriptions: {
        save_memory_fact: "Saves a weak topic, misconception, or goal.",
        create_study_plan: "Creates a study plan with tasks.",
        control_pomodoro_timer: "Controls the Pomodoro timer.",
        schedule_revision_card: "Creates a spaced-repetition flashcard.",
        log_quiz_result: "Logs recall quality for a flashcard.",
        submit_grade_report: "Submits a grade report.",
        generate_jugaad_cheatsheet: "Creates an exam survival cram card.",
      },
    },
    workflow: {
      planningSteps: 0,
      maxSteps: 3,
      retries: 0,
      useVerificationCheck: false,
      useMemoryRecall: false,
      activeRecallFirst: false,
      rubricEnforced: false,
    },
    model: "simulated-study-v1",
    temperature: 0.2,
    pricePer1kTokensUsd: 0.002,
    limits: { ...DEFAULT_OPTIMIZER_LIMITS },
  };
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(",")}}`;
}

export function computeConfigHash(config: AgentConfig): string {
  const payload = stableStringify(config);
  return crypto.createHash("sha256").update(payload).digest("hex").slice(0, 16);
}

export function validateAgentConfig(config: AgentConfig): void {
  const { workflow, tools, limits, temperature } = config;

  if (!config.promptTemplate || !config.promptTemplate.trim()) {
    throw new Error("promptTemplate must be a non-empty string.");
  }
  if (config.promptTemplate.length > 4000) {
    throw new Error(`promptTemplate too long (${config.promptTemplate.length} chars > 4000 cap).`);
  }
  if (workflow.planningSteps < 0 || workflow.planningSteps > limits.maxPlanningSteps) {
    throw new Error(`planningSteps (${workflow.planningSteps}) out of bounds [0, ${limits.maxPlanningSteps}].`);
  }
  if (workflow.maxSteps < 1 || workflow.maxSteps > limits.maxStepsPerRun) {
    throw new Error(`maxSteps (${workflow.maxSteps}) out of bounds [1, ${limits.maxStepsPerRun}].`);
  }
  if (workflow.retries < 0 || workflow.retries > limits.maxRetries) {
    throw new Error(`retries (${workflow.retries}) out of bounds [0, ${limits.maxRetries}].`);
  }
  const allowedSet = new Set<string>(ALLOWED_STUDY_TOOLS);
  for (const t of tools.allowed) {
    if (!allowedSet.has(t)) {
      throw new Error(`Tool outside allowlist: ${t}`);
    }
  }
  if (!tools.priority.length) {
    throw new Error("tool priority must be non-empty.");
  }
  const activeAllowed = new Set<string>(tools.allowed);
  for (const t of tools.priority) {
    if (!activeAllowed.has(t)) {
      throw new Error(`Tool in priority is not allowed: ${t}`);
    }
  }
  if (temperature < 0 || temperature > 2) {
    throw new Error(`temperature (${temperature}) out of bounds [0, 2].`);
  }
}

const VALID_CHANGE_KEYS = new Set([
  "promptTemplate",
  "roleAdditions",
  "tools",
  "workflow",
  "model",
  "temperature",
]);

/**
 * Return a NEW validated AgentConfig with bounded changes applied.
 * Rejects any out-of-scope key or out-of-bounds parameter.
 */
export function withConfigChanges(
  base: AgentConfig,
  changes: AgentConfigChanges
): AgentConfig {
  for (const key of Object.keys(changes)) {
    if (!VALID_CHANGE_KEYS.has(key)) {
      throw new Error(`Change outside the optimizer's scope: ${key}`);
    }
  }

  const next: AgentConfig = structuredClone(base);

  if (changes.promptTemplate !== undefined) {
    next.promptTemplate = changes.promptTemplate;
  }
  if (changes.roleAdditions !== undefined) {
    for (const [role, rules] of Object.entries(changes.roleAdditions)) {
      if (!rules) continue;
      const typedRole = role as StudyRoleId;
      const existing = next.roleAdditions[typedRole] ?? [];
      const merged = Array.from(new Set([...existing, ...rules]));
      next.roleAdditions[typedRole] = merged;
    }
  }
  if (changes.workflow !== undefined) {
    next.workflow = { ...next.workflow, ...changes.workflow };
  }
  if (changes.tools !== undefined) {
    if (changes.tools.priority) {
      next.tools.priority = [...changes.tools.priority];
    }
    if (changes.tools.descriptions) {
      next.tools.descriptions = {
        ...next.tools.descriptions,
        ...changes.tools.descriptions,
      };
    }
  }
  if (changes.model !== undefined) {
    next.model = changes.model;
  }
  if (changes.temperature !== undefined) {
    next.temperature = changes.temperature;
  }

  validateAgentConfig(next);
  return next;
}

export function diffConfigs(base: AgentConfig, candidate: AgentConfig): ConfigDiff {
  const diff: ConfigDiff = {};

  if (base.promptTemplate !== candidate.promptTemplate) {
    diff.promptTemplate = {
      from: base.promptTemplate,
      to: candidate.promptTemplate,
    };
  }
  if (base.model !== candidate.model) {
    diff.model = { from: base.model, to: candidate.model };
  }
  if (base.temperature !== candidate.temperature) {
    diff.temperature = { from: base.temperature, to: candidate.temperature };
  }

  const wfChanges: Record<string, ConfigDiffEntry> = {};
  for (const key of Object.keys(base.workflow) as Array<keyof WorkflowSettings>) {
    if (base.workflow[key] !== candidate.workflow[key]) {
      wfChanges[key] = { from: base.workflow[key], to: candidate.workflow[key] };
    }
  }
  if (Object.keys(wfChanges).length > 0) {
    diff.workflow = wfChanges;
  }

  const roleChanges: Record<string, ConfigDiffEntry> = {};
  const allRoles = new Set([
    ...Object.keys(base.roleAdditions),
    ...Object.keys(candidate.roleAdditions),
  ]) as Set<StudyRoleId>;
  for (const role of allRoles) {
    const b = base.roleAdditions[role] ?? [];
    const c = candidate.roleAdditions[role] ?? [];
    if (JSON.stringify(b) !== JSON.stringify(c)) {
      roleChanges[role] = { from: b, to: c };
    }
  }
  if (Object.keys(roleChanges).length > 0) {
    diff.roleAdditions = roleChanges;
  }

  if (JSON.stringify(base.tools.priority) !== JSON.stringify(candidate.tools.priority)) {
    diff.toolPriority = {
      from: base.tools.priority,
      to: candidate.tools.priority,
    };
  }

  const descChanges: Record<string, ConfigDiffEntry> = {};
  for (const tool of ALLOWED_STUDY_TOOLS) {
    if (base.tools.descriptions[tool] !== candidate.tools.descriptions[tool]) {
      descChanges[tool] = {
        from: base.tools.descriptions[tool],
        to: candidate.tools.descriptions[tool],
      };
    }
  }
  if (Object.keys(descChanges).length > 0) {
    diff.toolDescriptions = descChanges;
  }

  return diff;
}

/**
 * Formats the active promoted AgentConfig additions as a prompt overlay
 * injected into live BrutalStudy chat turns.
 */
export function formatConfigPromptOverlay(
  config: AgentConfig,
  role: StudyRoleId
): string {
  const lines: string[] = [];

  if (config.workflow.useVerificationCheck) {
    lines.push(
      "- Before finishing, verify your reasoning, formulas, and include a concise self-check or 10-second verification question."
    );
  }
  if (config.workflow.useMemoryRecall) {
    lines.push(
      "- Actively reference prior weak spots/misconceptions from memory and call `save_memory_fact` whenever a new misconception or mastered topic appears."
    );
  }
  if (config.workflow.planningSteps > 0) {
    lines.push(
      `- Plan explicitly in ${config.workflow.planningSteps} structured step(s) before giving the final answer.`
    );
  }
  if (config.workflow.activeRecallFirst && role === "revision_coach") {
    lines.push(
      "- Ask an active-recall question FIRST before revealing explanations or notes."
    );
  }
  if (config.workflow.rubricEnforced && role === "assignment_grader") {
    lines.push(
      "- Always grade against an explicit weighted rubric, quote submission evidence for deductions, and call `submit_grade_report`."
    );
  }

  const roleRules = config.roleAdditions[role] ?? [];
  for (const rule of roleRules) {
    lines.push(`- ${rule}`);
  }

  if (config.promptTemplate.trim().includes("\n- ")) {
    const templateBullets = config.promptTemplate
      .split("\n")
      .slice(1)
      .map((l) => l.trim())
      .filter((l) => l.startsWith("- "));
    for (const b of templateBullets) {
      if (!lines.includes(b)) lines.push(b);
    }
  }

  if (lines.length === 0) return "";
  return `SELF-IMPROVED OPTIMIZER POLICIES (ACTIVE):\n${lines.join("\n")}`;
}
