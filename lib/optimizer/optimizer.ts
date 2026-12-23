import {
  computeConfigHash,
  diffConfigs,
  withConfigChanges,
  type AgentConfig,
  type AgentConfigChanges,
  type ConfigDiff,
} from "./config";
import type { FailurePattern } from "./failures";

export interface OptimizationCandidate {
  baseVersionId: string | null;
  baseHash: string;
  configHash: string;
  changes: AgentConfigChanges;
  targetPattern: string;
  hypothesis: string;
  expectedBenefit: string;
  expectedCost: string;
  diff: ConfigDiff;
  config: AgentConfig;
}

function makeCandidate(
  base: AgentConfig,
  baseVersionId: string | null,
  changes: AgentConfigChanges,
  targetPattern: string,
  hypothesis: string,
  expectedBenefit: string,
  expectedCost: string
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
    diff: diffConfigs(base, nextConfig),
    config: nextConfig,
  };
}

function appendPromptRule(template: string, rule: string): string {
  if (template.includes(rule)) return template;
  return `${template}\n- ${rule}`;
}

/**
 * Generates bounded, one-main-change-at-a-time candidates targeting the
 * highest-frequency recurring failure patterns.
 */
export function generateCandidates(
  base: AgentConfig,
  baseVersionId: string | null,
  patterns: FailurePattern[],
  maxCandidates = 3
): OptimizationCandidate[] {
  const candidates: OptimizationCandidate[] = [];
  const seen = new Set<string>();

  const tryAdd = (
    changes: AgentConfigChanges,
    pattern: string,
    hypothesis: string,
    benefit: string,
    cost: string
  ) => {
    const key = JSON.stringify(changes);
    if (seen.has(key) || candidates.length >= maxCandidates) return;
    const cand = makeCandidate(base, baseVersionId, changes, pattern, hypothesis, benefit, cost);
    if (cand) {
      candidates.push(cand);
      seen.add(key);
    }
  };

  for (const p of patterns) {
    switch (p.pattern) {
      case "no_memory_grounding":
        tryAdd(
          {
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
          },
          p.pattern,
          "Prioritizing save_memory_fact and enabling memory recall should close recurring misconception gaps.",
          "Higher pass rate on doubt & revision tasks requiring memory grounding.",
          "Slight extra token cost for memory lookup and tool call."
        );
        break;

      case "no_verification_check":
        tryAdd(
          {
            workflow: {
              useVerificationCheck: true,
              retries: Math.max(base.workflow.retries, 1),
            },
            promptTemplate: appendPromptRule(
              base.promptTemplate,
              "Always end conceptual answers with a crisp 10-second verification check."
            ),
          },
          p.pattern,
          "Enabling verification checks ensures the agent catches missing checks and confirms student understanding.",
          "Eliminates missing_signal:verification_check failures across study roles.",
          "Adds ~15-25 completion tokens per turn."
        );
        break;

      case "missing_planning":
        tryAdd(
          {
            workflow: { planningSteps: 2 },
            roleAdditions: {
              study_planner: [
                "Break every syllabus into atomic 1-4 Pomodoro blocks and persist via create_study_plan.",
              ],
              explainer: [
                "Present explanations as clear numbered micro-steps (Step 1, Step 2, ...) starting from a 1-sentence analogy.",
              ],
            },
          },
          p.pattern,
          "Adding a 2-step explicit planning pass fixes missing structure and Pomodoro decomposition.",
          "Higher success on multi-step planner and explainer tasks.",
          "Adds ~40-60 tokens per run for planning."
        );
        break;

      case "passive_revision":
        tryAdd(
          {
            workflow: { activeRecallFirst: true },
            roleAdditions: {
              revision_coach: [
                "Never dump notes first — ask ONE active-recall question and call schedule_revision_card for weak items.",
              ],
            },
          },
          p.pattern,
          "Enforcing active-recall-first prevents passive note dumps in revision sessions.",
          "Passes active recall and SM-2 card scheduling checks.",
          "Negligible token impact."
        );
        break;

      case "missing_rubric_report":
        tryAdd(
          {
            workflow: { rubricEnforced: true },
            roleAdditions: {
              assignment_grader: [
                "Grade against an explicit weighted rubric with quoted evidence, give actionable fixes, and always call submit_grade_report.",
              ],
            },
          },
          p.pattern,
          "Requiring structured rubric evidence and submit_grade_report stops ungrounded grading responses.",
          "Passes grading rubric and tool persistence checks.",
          "Slightly longer structured tool call."
        );
        break;

      case "missing_jugaad_triage":
        tryAdd(
          {
            roleAdditions: {
              jugaad_mode: [
                "Separate topics into Tier 1 (Must-Do) vs Skip, include sticky mnemonics, and call generate_jugaad_cheatsheet.",
              ],
            },
            promptTemplate: appendPromptRule(
              base.promptTemplate,
              "In exam-survival mode, lead with Tier 1 vs Skip triage and a memory mnemonic."
            ),
          },
          p.pattern,
          "Adding explicit Tier 1/Skip triage and cheatsheet rules fixes missing cram-sheet structure.",
          "Passes all jugaad_mode triage and tool checks.",
          "Negligible token cost."
        );
        break;

      case "missing_latex_formatting":
        tryAdd(
          {
            promptTemplate: appendPromptRule(
              base.promptTemplate,
              "Write all math, Big-O complexities, and formulas in LaTeX ($...$ inline, $$...$$ display)."
            ),
          },
          p.pattern,
          "Explicitly instructing LaTeX formatting resolves plain-text math failures.",
          "Consistent KaTeX-ready equations in doubt_solver and explainer.",
          "Negligible token cost."
        );
        break;

      default:
        // No safe bounded rule for general_failure / timeout
        break;
    }
  }

  return candidates.slice(0, maxCandidates);
}
