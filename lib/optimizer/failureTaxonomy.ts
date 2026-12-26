/**
 * Shared failure taxonomy + diagnosis types.
 *
 * Lives in its own module so the LLM diagnoser (diagnoser.ts) and the
 * heuristic classifier (failures.ts) can share these without a circular
 * import (the diagnoser's system prompt embeds the taxonomy at module load).
 */

export const FAILURE_TAXONOMY = [
  "wrong_tool_selected",
  "missing_verification",
  "missing_memory_grounding",
  "poor_planning_or_incomplete_execution",
  "passive_dump_instead_of_recall",
  "failed_to_use_rubric",
  "formatting_or_latex_error",
  "missing_exam_triage",
  "timeout_or_resource_limit",
  "general_failure",
] as const;

export type FailureTaxonomyLabel = (typeof FAILURE_TAXONOMY)[number];

export interface FailureDiagnosis {
  runId: string;
  taskId: string;
  taxonomyLabel: FailureTaxonomyLabel;
  pattern: string;
  evidence: string[];
  confidence: number;
  hypothesis: string;
}

export interface FailurePattern {
  pattern: string;
  taxonomyLabel: FailureTaxonomyLabel;
  count: number;
  taskIds: string[];
  exampleRunIds: string[];
}
