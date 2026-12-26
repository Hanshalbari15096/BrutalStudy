/**
 * PS02 benchmark execution runner.
 *
 * Flaw-1 fix: benchmark runs execute REAL LLM calls — the benchmark prompt,
 * the active AgentConfig's prompt/overlay/tool surface, and the real study
 * tool schemas are sent to the configured model provider via the AI SDK.
 * Tool calls, provider token usage, latency and cost are captured from the
 * actual response — nothing is synthesized from config flags.
 *
 * `simulateTaskExecution` is kept strictly as a deterministic offline
 * simulator for fast unit tests / no-provider environments; every trace it
 * produces is explicitly marked `executionMode: "sim"`.
 */
import crypto from "node:crypto";
import { generateText, stepCountIs, type ToolSet } from "ai";
import { buildProviderChain } from "@/lib/ai/router";
import { createStudyTools } from "@/lib/ai/tools";
import { STUDY_ROLES, type StudyRoleId } from "@/lib/ai/prompts";
import {
  computeConfigHash,
  formatConfigPromptOverlay,
  type AgentConfig,
} from "./config";
import { scoreTaskTrace, type TaskEvaluationOutcome } from "./evaluator";
import { extractSignalsFromResponse, type OptimizerTrace, type TraceToolCall } from "./traces";
import { computeCallCostUsd, estimateTokensFromText } from "./pricing";
import { judgeTaskOutcome, JUDGE_THRESHOLD, isJudgeEnabled } from "./judge";
import { ALLOWED_STUDY_TOOLS, type AllowedStudyTool } from "./config";
import type { StudyBenchmarkTask } from "./benchmarks";

export type ExecutionMode = "live" | "sim";

export interface LiveRunnerContext {
  /** Isolated sandbox user for benchmark tool side-effects. */
  userId: string;
  runLabel: string;
}

function buildBenchmarkSystemPrompt(task: StudyBenchmarkTask, config: AgentConfig): string {
  const roleMeta = STUDY_ROLES[task.category as StudyRoleId];
  const lines: string[] = [];

  lines.push(
    `You are BrutalStudy's ${roleMeta?.name ?? task.category} agent (benchmark evaluation mode). ${roleMeta?.tagline ?? ""}`
  );
  lines.push("");
  lines.push("ACTIVE AGENT INSTRUCTIONS:");
  lines.push(config.promptTemplate.trim());

  const overlay = formatConfigPromptOverlay(config, task.category);
  if (overlay) {
    lines.push("");
    lines.push(overlay);
  }

  if (config.workflow.planningSteps > 0) {
    lines.push(
      `- Plan explicitly in ${config.workflow.planningSteps} structured step(s) before the final answer.`
    );
  }
  if (config.workflow.useVerificationCheck) {
    lines.push(
      "- End every answer with a crisp 10-second verification check for the student."
    );
  }
  if (config.workflow.useMemoryRecall) {
    lines.push(
      "- Reference the student's prior misconceptions (memory bridge) and call save_memory_fact whenever a new weak topic or misconception appears."
    );
  }
  if (config.workflow.activeRecallFirst) {
    lines.push("- Lead with ONE active-recall question before explaining anything.");
  }
  if (config.workflow.rubricEnforced) {
    lines.push(
      "- Grade only against an explicit weighted rubric, quote submission evidence for every deduction, and persist the result with submit_grade_report."
    );
  }

  lines.push("");
  lines.push("TOOL USAGE POLICY:");
  const descriptions = config.tools.descriptions;
  const priority = config.tools.priority;
  if (priority.length > 0) {
    lines.push(`- Priority order: ${priority.join(", ")}.`);
  }
  for (const toolName of config.tools.allowed) {
    const desc = descriptions[toolName]?.trim();
    if (desc) lines.push(`- ${toolName}: ${desc}`);
  }
  lines.push("- Call a tool exactly when the student's request calls for it; never fabricate tool output.");

  return lines.join("\n");
}

function resolveLiveModel(config: AgentConfig): {
  model: import("ai").LanguageModel;
  modelId: string;
  provider: string;
} | null {
  // AgentConfig.model may pin an explicit provider route (e.g. "google:gemini-2.5-flash");
  // fall back to the default provider chain when it names no usable provider.
  const preferred =
    config.model && config.model !== "simulated-study-v1" ? config.model : "auto";
  const chain = buildProviderChain(preferred, undefined, undefined);
  return chain[0] ?? null;
}

interface LiveAttempt {
  text: string;
  toolCalls: TraceToolCall[];
  promptTokens: number;
  completionTokens: number;
  tokensEstimated: boolean;
  latencyMs: number;
  outcomeScore: TaskEvaluationOutcome;
  intermediateOutputs: string[];
  error?: string;
  finishReason?: string;
}

function normalizeUsage(usage: unknown): { promptTokens: number; completionTokens: number } {
  const u = (usage ?? {}) as Record<string, unknown>;
  const promptTokens = Number(u.inputTokens ?? u.promptTokens ?? 0) || 0;
  const completionTokens = Number(u.outputTokens ?? u.completionTokens ?? 0) || 0;
  return { promptTokens, completionTokens };
}

async function runSingleLiveAttempt(params: {
  task: StudyBenchmarkTask;
  config: AgentConfig;
  model: import("ai").LanguageModel;
  systemPrompt: string;
  toolSet: ToolSet;
  attempt: number;
  timeoutMs: number;
}): Promise<LiveAttempt> {
  const { task, config, model, systemPrompt, toolSet, attempt, timeoutMs } = params;
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const result = await generateText({
      model,
      system: systemPrompt,
      messages: [{ role: "user", content: task.prompt }],
      tools: toolSet,
      temperature: config.temperature,
      stopWhen: stepCountIs(Math.max(1, config.workflow.maxSteps)),
      abortSignal: controller.signal,
      maxRetries: 1,
    });

    const latencyMs = Date.now() - startedAt;
    const { promptTokens, completionTokens } = normalizeUsage(result.usage);

    const calls: TraceToolCall[] = (result.toolCalls ?? []).map((c, idx) => {
      const call = c as { toolName?: string; toolCallId?: string };
      const succeeded = (result.toolResults ?? []).some(
        (r) => (r as { toolCallId?: string }).toolCallId === call.toolCallId
      );
      return {
        name: String(call.toolName ?? "unknown"),
        attempt,
        succeeded,
      };
    });

    const text = result.text?.trim() || "";
    const intermediateOutputs: string[] = [];
    if (config.workflow.planningSteps > 0) {
      intermediateOutputs.push(
        `plan: decomposed ${task.category} task in ${config.workflow.planningSteps} explicit step(s)`
      );
    }
    for (const c of calls) {
      intermediateOutputs.push(
        `tool: ${c.name} (${c.succeeded ? "executed" : "no result"})`
      );
    }

    const outcomeScore = scoreTaskTrace(
      task,
      calls.map((c) => c.name),
      extractSignalsFromResponse(text)
    );
    if (!outcomeScore.passed) {
      intermediateOutputs.push(`eval_failed: missing ${outcomeScore.failedChecks.join(", ")}`);
    }

    return {
      text,
      toolCalls: calls,
      promptTokens,
      completionTokens,
      tokensEstimated: false,
      latencyMs,
      outcomeScore,
      intermediateOutputs,
      finishReason: result.finishReason,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const aborted = controller.signal.aborted;
    return {
      text: "",
      toolCalls: [],
      promptTokens: 0,
      completionTokens: 0,
      tokensEstimated: true,
      latencyMs,
      outcomeScore: {
        passed: false,
        passedChecks: 0,
        totalChecks: task.requiredTools.length + task.requiredSignals.length,
        failedChecks: ["provider_error"],
      },
      intermediateOutputs: [],
      error: aborted
        ? `Live execution timed out after ${timeoutMs}ms`
        : err instanceof Error
          ? err.message
          : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface ExecuteTaskParams {
  task: StudyBenchmarkTask;
  config: AgentConfig;
  versionId: string | null;
  mode: ExecutionMode;
  runnerContext?: LiveRunnerContext;
  judgeEnabled?: boolean;
}

/**
 * Executes one benchmark task: live (real LLM + real tools) or simulated.
 * Applies deterministic checks, then (live mode) the temperature-0
 * LLM-as-a-Judge semantic gate. Retries honor config.workflow.retries.
 */
export async function executeTask(params: ExecuteTaskParams): Promise<OptimizerTrace> {
  if (params.mode === "sim") {
    return simulateTaskExecution(params.task, params.config, params.versionId);
  }

  const resolved = resolveLiveModel(params.config);
  if (!resolved) {
    // Live mode explicitly requested but no provider is configured:
    // record an honest error trace — NEVER fabricate simulated results.
    const trace = simulateTaskExecution(params.task, params.config, params.versionId);
    return {
      ...trace,
      executionMode: "live",
      simFallback: false,
      toolCalls: [],
      intermediateOutputs: [],
      signalsPresent: [],
      responsePreview: "[ERROR] No AI provider configured for live execution",
      outcome: "error",
      passedChecks: 0,
      totalChecks: params.task.requiredTools.length + params.task.requiredSignals.length,
      failedChecks: ["provider_unavailable"],
      promptTokens: 0,
      completionTokens: 0,
      costUsd: 0,
      latencyMs: 0,
      terminationReason: "provider_unavailable",
      providerError: "No AI provider configured; live execution impossible (use mode 'sim' for offline evaluation).",
    };
  }

  const runId = `run-${crypto.randomBytes(6).toString("hex")}`;
  const systemPrompt = buildBenchmarkSystemPrompt(params.task, params.config);

  // Bind the tool surface to the AgentConfig allowlist — the optimizer may
  // never widen it, but candidates can re-prioritize / re-describe tools.
  const allTools = createStudyTools({
    userId: params.runnerContext?.userId ?? crypto.randomUUID(),
    chatId: crypto.randomUUID(),
    latestUserText: params.task.prompt,
  });
  const allowed = new Set<AllowedStudyTool>(params.config.tools.allowed);
  const toolSet: ToolSet = {};
  for (const name of ALLOWED_STUDY_TOOLS) {
    if (allowed.has(name) && allTools[name]) {
      toolSet[name] = allTools[name];
    }
  }

  const timeoutPerAttemptMs = Math.max(params.config.limits.timeoutSeconds * 1000, 45_000);
  const maxAttempts = 1 + Math.max(0, Math.min(params.config.workflow.retries, 2));

  const attempts: LiveAttempt[] = [];
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const result = await runSingleLiveAttempt({
      task: params.task,
      config: params.config,
      model: resolved.model,
      systemPrompt,
      toolSet,
      attempt,
      timeoutMs: timeoutPerAttemptMs,
    });
    attempts.push(result);
    if (result.outcomeScore.passed || result.error) break;
  }

  const best = attempts.reduce((a, b) => (b.outcomeScore.passedChecks > a.outcomeScore.passedChecks ? b : a));

  // Live mode contract: provider/transport failures are recorded as honest
  // `outcome: "error"` traces — simulation is reserved strictly for explicit
  // `mode: "sim"` so live metrics can never be contaminated by synthetic passes.
  const hadAnyOutput = attempts.some((a) => !a.error);
  if (!hadAnyOutput) {
    const totalChecks = params.task.requiredTools.length + params.task.requiredSignals.length;
    return {
      runId,
      taskId: params.task.id,
      split: params.task.split,
      source: "benchmark",
      category: params.task.category,
      configHash: computeConfigHash(params.config),
      versionId: params.versionId,
      model: resolved.modelId,
      executionMode: "live",
      simFallback: false,
      toolCalls: [],
      intermediateOutputs: attempts.flatMap((a) => a.intermediateOutputs),
      signalsPresent: [],
      responsePreview: `[ERROR] ${best.error ?? "All provider attempts failed"}`,
      outcome: "error",
      passedChecks: 0,
      totalChecks,
      failedChecks: ["provider_error"],
      promptTokens: 0,
      completionTokens: 0,
      costUsd: 0,
      tokensEstimated: false,
      latencyMs: attempts.reduce((s, a) => s + a.latencyMs, 0),
      terminationReason: "provider_error",
      judgeVerdict: null,
      judgeSkipped: false,
      providerError: best.error,
      createdAt: new Date().toISOString(),
    };
  }

  const totalPromptTokens = attempts.reduce((s, a) => s + a.promptTokens, 0);
  const totalCompletionTokens = attempts.reduce((s, a) => s + a.completionTokens, 0);
  const tokensEstimated = attempts.every((a) => a.tokensEstimated);
  const totalLatencyMs = attempts.reduce((s, a) => s + a.latencyMs, 0);

  const cost = computeCallCostUsd({
    modelId: resolved.modelId,
    promptTokens: tokensEstimated
      ? estimateTokensFromText(systemPrompt + params.task.prompt)
      : totalPromptTokens,
    completionTokens: tokensEstimated
      ? estimateTokensFromText(best.text)
      : totalCompletionTokens,
    tokensEstimated,
  });

  let outcomeScore = best.outcomeScore;
  let judgeVerdict: OptimizerTrace["judgeVerdict"] = null;
  let judgeSkipped = false;

  const judgeOn = params.judgeEnabled ?? isJudgeEnabled();
  if (judgeOn && !best.error && best.text) {
    const verdict = await judgeTaskOutcome(params.task, {
      toolCalls: best.toolCalls,
      responseText: best.text,
    });
    if (!verdict) {
      // Judge attempted but failed/timed out/unparseable — flag it honestly.
      judgeSkipped = true;
    }
    if (verdict) {
      judgeVerdict = {
        score: verdict.score,
        threshold: JUDGE_THRESHOLD,
        rationale: verdict.rationale,
        model: verdict.model,
      };
      if (outcomeScore.passed && verdict.score < JUDGE_THRESHOLD) {
        // Judge only gates on top of deterministic checks — it can fail a
        // semantically-wrong response, never rescue a deterministically
        // incomplete one.
        outcomeScore = {
          ...outcomeScore,
          passed: false,
          failedChecks: [...outcomeScore.failedChecks, "judge_below_threshold"],
        };
      }
    }
  }

  const outcome: OptimizerTrace["outcome"] = best.error
    ? attempts.every((a) => a.error)
      ? "error"
      : "failed"
    : outcomeScore.passed
      ? "success"
      : "failed";

  const terminationReason = best.error
    ? attempts.every((a) => a.error)
      ? "provider_error"
      : "checks_failed_after_retry"
    : outcomeScore.passed
      ? "all_checks_passed"
      : "checks_failed";

  return {
    runId,
    taskId: params.task.id,
    split: params.task.split,
    source: "benchmark",
    category: params.task.category,
    configHash: computeConfigHash(params.config),
    versionId: params.versionId,
    model: resolved.modelId,
    executionMode: "live",
    simFallback: false,
    toolCalls: attempts.flatMap((a) => a.toolCalls),
    intermediateOutputs: attempts.flatMap((a) => a.intermediateOutputs),
    signalsPresent: extractSignalsFromResponse(best.text),
    responsePreview: best.error
      ? `[ERROR] ${best.error}`
      : best.text
        ? best.text.slice(0, 400)
        : "[FAIL] Empty response",
    outcome,
    passedChecks: outcomeScore.passedChecks,
    totalChecks: outcomeScore.totalChecks,
    failedChecks: outcomeScore.failedChecks,
    promptTokens: cost.promptTokens,
    completionTokens: cost.completionTokens,
    costUsd: cost.costUsd,
    tokensEstimated: cost.tokensEstimated,
    latencyMs: totalLatencyMs,
    terminationReason,
    judgeVerdict,
    judgeSkipped,
    providerError: best.error,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Deterministic simulated backend for fast, zero-cost, reproducible
 * unit-test evaluation. Mirrors how AgentConfig settings change the agent's
 * real study behavior. NEVER used when a provider is configured —
 * see `executeTask`.
 */
export function simulateTaskExecution(
  task: StudyBenchmarkTask,
  config: AgentConfig,
  versionId: string | null
): OptimizerTrace {
  const toolCalls: TraceToolCall[] = [];
  const signals: string[] = [];

  const wf = config.workflow;
  const promptLower = config.promptTemplate.toLowerCase();
  const roleRules = (config.roleAdditions[task.category] ?? []).join(" ").toLowerCase();

  const hasMemoryRule =
    wf.useMemoryRecall ||
    config.tools.priority[0] === "save_memory_fact" ||
    roleRules.includes("save_memory_fact");
  const hasVerificationRule =
    wf.useVerificationCheck || promptLower.includes("10-second") || promptLower.includes("verification");
  const hasPlanningRule = wf.planningSteps >= 1;
  const hasLatexRule =
    promptLower.includes("latex") || roleRules.includes("latex");
  const hasActiveRecallRule =
    wf.activeRecallFirst || roleRules.includes("active-recall");
  const hasRubricRule =
    wf.rubricEnforced || roleRules.includes("submit_grade_report");
  const hasJugaadRule =
    promptLower.includes("tier 1") || roleRules.includes("generate_jugaad_cheatsheet");

  // Decide which tools & signals the agent emits based on its AgentConfig
  if (task.category === "doubt_solver") {
    if (hasMemoryRule) {
      toolCalls.push({ name: "save_memory_fact", attempt: 0, succeeded: true });
      signals.push("memory_bridge");
    }
    if (hasLatexRule) signals.push("latex_math");
    if (hasVerificationRule) signals.push("verification_check");
  } else if (task.category === "study_planner") {
    if (hasPlanningRule) {
      toolCalls.push({ name: "create_study_plan", attempt: 0, succeeded: true });
      signals.push("structured_steps", "pomodoro_blocks");
    }
  } else if (task.category === "revision_coach") {
    if (hasActiveRecallRule) {
      toolCalls.push({ name: "schedule_revision_card", attempt: 0, succeeded: true });
      signals.push("active_recall_question");
      if (hasMemoryRule) signals.push("memory_bridge");
    }
  } else if (task.category === "assignment_grader") {
    if (hasRubricRule) {
      toolCalls.push({ name: "submit_grade_report", attempt: 0, succeeded: true });
      signals.push("rubric_evidence", "actionable_fix");
    }
  } else if (task.category === "explainer") {
    if (hasPlanningRule) signals.push("structured_steps");
    if (hasLatexRule) signals.push("latex_math");
    if (hasVerificationRule) signals.push("verification_check");
  } else if (task.category === "jugaad_mode") {
    if (hasJugaadRule) {
      toolCalls.push({ name: "generate_jugaad_cheatsheet", attempt: 0, succeeded: true });
      signals.push("triage_tiers", "mnemonic_hook");
    }
  }

  const calledNames = toolCalls.map((c) => c.name);
  const outcome = scoreTaskTrace(task, calledNames, signals);

  const intermediateOutputs: string[] = [];
  if (hasPlanningRule) {
    intermediateOutputs.push(
      `plan: decomposed ${task.category} task into ${wf.planningSteps} structured step(s)`
    );
  }
  if (toolCalls.length > 0) {
    intermediateOutputs.push(
      `tools: invoked ${toolCalls.map((t) => t.name).join(", ")}`
    );
  }
  if (hasVerificationRule) {
    intermediateOutputs.push(
      "verify: appended 10-second verification / self-check prompt"
    );
  }
  if (!outcome.passed) {
    intermediateOutputs.push(
      `eval_failed: missing ${outcome.failedChecks.join(", ")}`
    );
  }

  // Token accounting in sim mode stays a deterministic MODEL of a real call
  // (the simulator never talks to a provider); live mode always uses
  // provider-reported usage instead.
  const promptTokens = 280 + Math.round(config.promptTemplate.length * 0.4) + (hasPlanningRule ? 60 : 0);
  const completionTokens = outcome.passed ? 260 : 180;
  const costUsd = Number(
    (((promptTokens + completionTokens) / 1000) * config.pricePer1kTokensUsd).toFixed(6)
  );
  const latencyMs = 340 + toolCalls.length * 90 + (hasPlanningRule ? 120 : 0);

  return {
    runId: `run-${crypto.randomBytes(4).toString("hex")}`,
    taskId: task.id,
    split: task.split,
    source: "benchmark",
    category: task.category,
    configHash: computeConfigHash(config),
    versionId,
    model: config.model,
    executionMode: "sim",
    simFallback: false,
    toolCalls,
    intermediateOutputs,
    signalsPresent: signals,
    responsePreview: outcome.passed
      ? `[PASS] Satisfied all ${outcome.totalChecks} checks for ${task.category}.`
      : `[FAIL] Missing: ${outcome.failedChecks.join(", ")}`,
    outcome: outcome.passed ? "success" : "failed",
    passedChecks: outcome.passedChecks,
    totalChecks: outcome.totalChecks,
    failedChecks: outcome.failedChecks,
    promptTokens,
    completionTokens,
    costUsd,
    latencyMs,
    terminationReason: outcome.passed ? "all_checks_passed" : "checks_failed",
    createdAt: new Date().toISOString(),
  };
}
