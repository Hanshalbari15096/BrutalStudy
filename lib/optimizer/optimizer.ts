import {
  computeConfigHash,
  diffConfigs,
  withConfigChanges,
  type AgentConfig,
  type AgentConfigChanges,
  type ConfigDiff,
} from "./config";
import type { FailureDiagnosis, FailurePattern } from "./failures";
import { extractJsonFromLlmText, isOptimizerLlmAvailable, runOptimizerLlmCall } from "./llm";
import { logExperimentEvent } from "./store";

export interface OptimizationCandidate {
  baseVersionId: string | null;
  baseHash: string;
  configHash: string;
  changes: AgentConfigChanges;
  targetPattern: string;
  hypothesis: string;
  expectedBenefit: string;
  expectedCost: string;
  strategyType: CandidateStrategyType;
  diff: ConfigDiff;
  config: AgentConfig;
}

export type CandidateStrategyType =
  | "prompt_edit"
  | "role_addition"
  | "tool_tweak"
  | "workflow_guardrail"
  | "temperature_or_model"
  | "heuristic";

export interface CandidateGenerationResult {
  candidates: OptimizationCandidate[];
  mode: "llm" | "heuristic";
  llmError?: string;
}

function makeCandidate(
  base: AgentConfig,
  baseVersionId: string | null,
  changes: AgentConfigChanges,
  targetPattern: string,
  hypothesis: string,
  expectedBenefit: string,
  expectedCost: string,
  strategyType: CandidateStrategyType
): OptimizationCandidate | null {
  let nextConfig: AgentConfig;
  try {
    nextConfig = withConfigChanges(base, changes);
  } catch {
    return null; // out-of-bounds: never evaluate
  }

  const baseHash = computeConfigHash(base);
  const nextHash = computeConfigHash(nextConfig);
  if (nextHash === baseHash) {
    return null; // no-op candidate: skip
  }

  return {
    baseVersionId,
    baseHash,
    configHash: nextHash,
    changes,
    targetPattern,
    hypothesis,
    expectedBenefit,
    expectedCost,
    strategyType,
    diff: diffConfigs(base, nextConfig),
    config: nextConfig,
  };
}

function appendPromptRule(template: string, rule: string): string {
  if (template.includes(rule)) return template;
  return `${template}\n- ${rule}`;
}

/* ------------------------------------------------------------------ */
/* Heuristic fallback strategies (offline / no-provider mode)          */
/* ------------------------------------------------------------------ */

const HEURISTIC_STRATEGIES: Array<{
  match: string;
  strategyType: CandidateStrategyType;
  build: (base: AgentConfig) => AgentConfigChanges;
  hypothesis: string;
  benefit: string;
  cost: string;
}> = [
  {
    match: "no_memory_grounding",
    strategyType: "workflow_guardrail",
    build: (base) => ({
      workflow: { useMemoryRecall: true, retries: Math.max(base.workflow.retries, 1) },
      tools: {
        priority: [
          "save_memory_fact",
          "create_study_plan",
          "schedule_revision_card",
          "submit_grade_report",
          "generate_jugaad_cheatsheet",
          "log_quiz_result",
          "control_pomodoro_timer",
        ],
        descriptions: {
          ...base.tools.descriptions,
          save_memory_fact:
            "ALWAYS call when detecting a weak topic, recurring misconception, or newly mastered concept.",
        },
      },
      roleAdditions: {
        doubt_solver: [
          "Explicitly bridge the answer to prior misconceptions in memory and call save_memory_fact silently.",
        ],
      },
    }),
    hypothesis:
      "Prioritizing save_memory_fact and enabling memory recall should close recurring misconception gaps.",
    benefit: "Higher pass rate on doubt & revision tasks requiring memory grounding.",
    cost: "Slight extra token cost for memory lookup and tool call.",
  },
  {
    match: "no_verification_check",
    strategyType: "prompt_edit",
    build: (base) => ({
      workflow: { useVerificationCheck: true, retries: Math.max(base.workflow.retries, 1) },
      promptTemplate: appendPromptRule(
        base.promptTemplate,
        "Always end conceptual answers with a crisp 10-second verification check."
      ),
    }),
    hypothesis:
      "Enabling verification checks ensures the agent catches missing checks and confirms student understanding.",
    benefit: "Eliminates missing_signal:verification_check failures across study roles.",
    cost: "Adds ~15-25 completion tokens per turn.",
  },
  {
    match: "missing_planning",
    strategyType: "workflow_guardrail",
    build: () => ({
      workflow: { planningSteps: 2 },
      roleAdditions: {
        study_planner: [
          "Break every syllabus into atomic 1-4 Pomodoro blocks and persist via create_study_plan.",
        ],
        explainer: [
          "Present explanations as clear numbered micro-steps (Step 1, Step 2, ...) starting from a 1-sentence analogy.",
        ],
      },
    }),
    hypothesis:
      "Adding a 2-step explicit planning pass fixes missing structure and Pomodoro decomposition.",
    benefit: "Higher success on multi-step planner and explainer tasks.",
    cost: "Adds ~40-60 tokens per run for planning.",
  },
  {
    match: "passive_revision",
    strategyType: "role_addition",
    build: () => ({
      workflow: { activeRecallFirst: true },
      roleAdditions: {
        revision_coach: [
          "Never dump notes first — ask ONE active-recall question and call schedule_revision_card for weak items.",
        ],
      },
    }),
    hypothesis:
      "Enforcing active-recall-first prevents passive note dumps in revision sessions.",
    benefit: "Passes active recall and SM-2 card scheduling checks.",
    cost: "Negligible token impact.",
  },
  {
    match: "missing_rubric_report",
    strategyType: "workflow_guardrail",
    build: () => ({
      workflow: { rubricEnforced: true },
      roleAdditions: {
        assignment_grader: [
          "Grade against an explicit weighted rubric with quoted evidence, give actionable fixes, and always call submit_grade_report.",
        ],
      },
    }),
    hypothesis:
      "Requiring structured rubric evidence and submit_grade_report stops ungrounded grading responses.",
    benefit: "Passes grading rubric and tool persistence checks.",
    cost: "Slightly longer structured tool call.",
  },
  {
    match: "missing_jugaad_triage",
    strategyType: "role_addition",
    build: (base) => ({
      roleAdditions: {
        jugaad_mode: [
          "Separate topics into Tier 1 (Must-Do) vs Skip, include sticky mnemonics, and call generate_jugaad_cheatsheet.",
        ],
      },
      promptTemplate: appendPromptRule(
        base.promptTemplate,
        "In exam-survival mode, lead with Tier 1 vs Skip triage and a memory mnemonic."
      ),
    }),
    hypothesis:
      "Adding explicit Tier 1/Skip triage and cheatsheet rules fixes missing cram-sheet structure.",
    benefit: "Passes all jugaad_mode triage and tool checks.",
    cost: "Negligible token cost.",
  },
  {
    match: "missing_latex_formatting",
    strategyType: "prompt_edit",
    build: (base) => ({
      promptTemplate: appendPromptRule(
        base.promptTemplate,
        "Write all math, Big-O complexities, and formulas in LaTeX ($...$ inline, $$...$$ display)."
      ),
    }),
    hypothesis:
      "Explicitly instructing LaTeX formatting resolves plain-text math failures.",
    benefit: "Consistent KaTeX-ready equations in doubt_solver and explainer.",
    cost: "Negligible token cost.",
  },
];

function generateHeuristicCandidates(
  base: AgentConfig,
  baseVersionId: string | null,
  patterns: FailurePattern[],
  maxCandidates: number
): OptimizationCandidate[] {
  const candidates: OptimizationCandidate[] = [];
  const seen = new Set<string>();

  for (const p of patterns) {
    const strategy = HEURISTIC_STRATEGIES.find((s) => s.match === p.pattern);
    if (!strategy) continue; // no safe bounded rule for general_failure / timeout
    if (candidates.length >= maxCandidates) break;

    const key = JSON.stringify(strategy.build(base));
    if (seen.has(key)) continue;
    const cand = makeCandidate(
      base,
      baseVersionId,
      strategy.build(base),
      p.pattern,
      strategy.hypothesis,
      strategy.benefit,
      strategy.cost,
      strategy.strategyType
    );
    if (cand) {
      candidates.push(cand);
      seen.add(key);
    }
  }

  return candidates.slice(0, maxCandidates);
}

/* ------------------------------------------------------------------ */
/* LLM meta-optimizer (primary path)                                   */
/* ------------------------------------------------------------------ */

const META_OPTIMIZER_SYSTEM = `You are the meta-optimizer of a self-improving AI study-tutor (PS02).
You receive: (a) the agent's CURRENT AgentConfig, and (b) structured failure diagnoses from real benchmark runs.
Propose up to N DISTINCT candidate strategies to fix the highest-impact failure patterns.

HARD RULES:
1. You may ONLY change these AgentConfig fields: promptTemplate (string), roleAdditions (map of role -> string[] rules), tools.priority (array of tool names from the allowlist), tools.descriptions (map of tool name -> string), workflow.planningSteps (0-3), workflow.maxSteps (1-5), workflow.retries (0-3), workflow.useVerificationCheck / useMemoryRecall / activeRecallFirst / rubricEnforced (booleans), temperature (0-2). The evaluator, benchmarks, and tool ALLOWLIST are immutable — never propose new tools.
2. Propose DIVERSE strategies: cover at least two different surfaces (e.g. one prompt/few-shot edit + one tool description/priority tweak + one workflow guardrail). Never propose near-duplicates.
3. Each candidate must target a diagnosed failure pattern and include a concrete hypothesis.
4. Keep promptTemplate edits surgical: reuse the existing template text and append or minimally rewrite; never discard existing working rules.

Respond with STRICT JSON only:
[{"strategyType":"prompt_edit|role_addition|tool_tweak|workflow_guardrail|temperature_or_model","targetPattern":"<pattern key>","changes":{...AgentConfigChanges...},"hypothesis":"...","expectedBenefit":"...","expectedCost":"..."}]`;

function buildMetaOptimizerPrompt(params: {
  base: AgentConfig;
  patterns: FailurePattern[];
  diagnoses: FailureDiagnosis[];
  maxCandidates: number;
}): string {
  const { base, patterns, diagnoses, maxCandidates } = params;

  const compactConfig = {
    promptTemplate: base.promptTemplate,
    roleAdditions: base.roleAdditions,
    tools: {
      allowed: base.tools.allowed,
      priority: base.tools.priority,
      descriptions: base.tools.descriptions,
    },
    workflow: base.workflow,
    temperature: base.temperature,
  };

  const examplesByPattern = new Map<string, FailureDiagnosis[]>();
  for (const d of diagnoses) {
    const list = examplesByPattern.get(d.pattern) ?? [];
    if (list.length < 2) list.push(d);
    examplesByPattern.set(d.pattern, list);
  }

  const patternSections = patterns
    .slice(0, 5)
    .map((p) => {
      const examples = examplesByPattern.get(p.pattern) ?? [];
      const exampleLines = examples
        .map(
          (d) =>
            `    - [${d.taxonomyLabel}] evidence: ${d.evidence.join(" | ")} → hypothesis: ${d.hypothesis}`
        )
        .join("\n");
      return `  pattern=${p.pattern} taxonomy=${p.taxonomyLabel} count=${p.count} tasks=[${p.taskIds.join(", ")}]\n${exampleLines}`;
    })
    .join("\n");

  return [
    `CURRENT AGENT CONFIG:`,
    JSON.stringify(compactConfig),
    "",
    `FAILURE PATTERNS (from real failed traces):`,
    patternSections || "  (none)",
    "",
    `Propose ${maxCandidates} DISTINCT candidate strategies (diverse surfaces) targeting the patterns above. Return the STRICT JSON array now.`,
  ].join("\n");
}

const STRATEGY_TYPES: CandidateStrategyType[] = [
  "prompt_edit",
  "role_addition",
  "tool_tweak",
  "workflow_guardrail",
  "temperature_or_model",
];

export async function generateCandidates(
  base: AgentConfig,
  baseVersionId: string | null,
  patterns: FailurePattern[],
  diagnoses: FailureDiagnosis[],
  maxCandidates = 3,
  options?: { allowLlm?: boolean }
): Promise<CandidateGenerationResult> {
  if (patterns.length === 0) {
    return { candidates: [], mode: "heuristic" };
  }

  // LLM meta-optimizer is the primary path; heuristics are the logged fallback.
  if (options?.allowLlm !== false && isOptimizerLlmAvailable()) {
    const result = await runOptimizerLlmCall({
      phase: "propose",
      purpose: `candidates:${patterns.length}-patterns`,
      system: META_OPTIMIZER_SYSTEM,
      prompt: buildMetaOptimizerPrompt({ base, patterns, diagnoses, maxCandidates }),
      temperature: 0.4,
      maxOutputTokens: 2200,
      timeoutMs: 60_000,
    });

    if (result.ok) {
      const parsed = extractJsonFromLlmText(result.text);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const items = parsed as Array<Record<string, unknown>>;
        const candidates: OptimizationCandidate[] = [];
        const seenHashes = new Set<string>();
        const seenSurfaces = new Set<string>();

        const buildFromItem = (
          item: Record<string, unknown>
        ): OptimizationCandidate | null => {
          const changes = item.changes as AgentConfigChanges | undefined;
          if (!changes || typeof changes !== "object") return null;

          const strategyType = STRATEGY_TYPES.includes(
            String(item.strategyType ?? "") as CandidateStrategyType
          )
            ? (String(item.strategyType) as CandidateStrategyType)
            : "prompt_edit";

          const cand = makeCandidate(
            base,
            baseVersionId,
            changes,
            String(item.targetPattern ?? patterns[0].pattern),
            String(item.hypothesis ?? "LLM-proposed strategy"),
            String(item.expectedBenefit ?? "Higher benchmark success rate."),
            String(item.expectedCost ?? "Slight token cost increase."),
            strategyType
          );
          if (!cand) return null; // rejected by bounded validation
          return cand;
        };

        // Pass 1: prefer ONE candidate per distinct strategy surface so the
        // evaluated set covers prompt edits, tool tweaks, guardrails, etc.
        for (const item of items) {
          if (candidates.length >= maxCandidates) break;
          const cand = buildFromItem(item);
          if (!cand || seenHashes.has(cand.configHash)) continue;
          if (seenSurfaces.has(cand.strategyType)) continue;
          seenSurfaces.add(cand.strategyType);
          seenHashes.add(cand.configHash);
          candidates.push(cand);
        }

        // Pass 2: fill any remaining slots with the best leftover proposals.
        for (const item of items) {
          if (candidates.length >= maxCandidates) break;
          const cand = buildFromItem(item);
          if (!cand || seenHashes.has(cand.configHash)) continue;
          seenHashes.add(cand.configHash);
          candidates.push(cand);
        }

        if (candidates.length > 0) {
          return { candidates, mode: "llm" };
        }
      }
    }

    await logExperimentEvent({
      event: "meta_llm_fallback",
      phase: "propose",
      reason: result.error ?? "unparseable_meta_optimizer_output",
    }).catch(() => undefined);
  }

  return {
    candidates: generateHeuristicCandidates(base, baseVersionId, patterns, maxCandidates),
    mode: "heuristic",
  };
}
