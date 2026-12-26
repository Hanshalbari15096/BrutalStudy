/**
 * PS02 Self-Evaluating & Self-Improving Agent — end-to-end verification.
 *
 * Runs the full closed loop deterministically in `sim` mode (no LLM provider
 * needed), and additionally exercises the live runner's graceful degradation.
 * Set OPTIMIZER_LIVE=1 with a configured provider to verify real LLM
 * execution end-to-end.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  computeConfigHash,
  createBaselineAgentConfig,
  withConfigChanges,
} from "../lib/optimizer/config";
import { getBenchmarkTasks } from "../lib/optimizer/benchmarks";
import { runAutonomousOptimizationLoop } from "../lib/optimizer/controller";
import { checkLiveHealthAndAutoRollback } from "../lib/optimizer/health";
import { buildPs02Report } from "../lib/optimizer/report";
import { computeCallCostUsd } from "../lib/optimizer/pricing";
import {
  ensureBaselineVersion,
  getCurrentVersion,
  getExperimentHistory,
  listVersions,
  rollbackVersion,
} from "../lib/optimizer/store";
import { executeTask, simulateTaskExecution } from "../lib/optimizer/runner";
import { appendTrace, queryTraces, redactSecrets } from "../lib/optimizer/traces";
import { getOptimizerStorage, resetOptimizerStorageForTests } from "../lib/optimizer/storage";

async function main(): Promise<void> {
  const LIVE = process.env.OPTIMIZER_LIVE === "1";
  const MODE = LIVE ? "live" : "sim";

  const stateDir = path.join(process.cwd(), ".optimizer");
  if (fs.existsSync(stateDir)) {
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
  resetOptimizerStorageForTests();

  console.log("=== PS02 Self-Evaluating & Self-Improving Agent Verification ===");
  console.log(`[INFO] Execution mode: ${MODE}`);

  // 1. Bounded mutation & safety guardrails
  const base = createBaselineAgentConfig();
  assert.throws(
    () => withConfigChanges(base, { evaluator: "hack" } as never),
    "Must reject edits outside AgentConfig scope"
  );
  assert.throws(
    () => withConfigChanges(base, { workflow: { retries: 99 } }),
    "Must reject out-of-bounds workflow parameters"
  );
  assert.throws(
    () =>
      withConfigChanges(base, {
        tools: { priority: ["arbitrary_shell_exec" as never] },
      }),
    "Must reject tools outside allowlist"
  );
  assert.throws(
    () => withConfigChanges(base, { promptTemplate: "x".repeat(4001) }),
    "Must reject oversized prompt templates"
  );
  const validHash = computeConfigHash(base);
  assert.equal(validHash.length, 16);
  console.log("[PASS] 1. Bounded AgentConfig safety guards & allowlist enforced");

  // 2. Secret redaction in traces
  const redacted = redactSecrets({
    prompt: "api_key=sk-1234567890 secret=my-pass",
    apiKey: "should-be-redacted",
  });
  assert.equal(redacted.apiKey, "<redacted>");
  assert.ok(!redacted.prompt.includes("sk-1234567890"));
  console.log("[PASS] 2. Trace secret redaction verified");

  // 3. Storage adapter backend selection (file fallback without Supabase)
  const storage = getOptimizerStorage();
  assert.ok(["file", "supabase"].includes(storage.backend));
  console.log(`[PASS] 3. Storage adapter active backend: ${storage.backend}`);

  // 4. Real-cost accounting: pricing map produces non-zero USD for known models
  const cost = computeCallCostUsd({ modelId: "gemini-2.5-flash", promptTokens: 1000, completionTokens: 500 });
  assert.ok(cost.costUsd > 0, "Known-model cost must be > 0");
  assert.equal(cost.pricing.inputUsdPer1M, 0.3);
  console.log(
    `[PASS] 4. Real cost accounting: 1000 in + 500 out on gemini-2.5-flash = $${cost.costUsd.toFixed(6)}`
  );

  // 5. Benchmark splits: expanded held-out + unseen-domain split
  const heldoutTasks = getBenchmarkTasks("heldout");
  const unseenTasks = getBenchmarkTasks("unseen");
  assert.ok(heldoutTasks.length >= 15, `Held-out must have >= 15 tasks, has ${heldoutTasks.length}`);
  assert.ok(unseenTasks.length >= 8, `Unseen split must have >= 8 tasks, has ${unseenTasks.length}`);
  console.log(
    `[PASS] 5. Benchmarks: ${getBenchmarkTasks("dev").length} dev / ${heldoutTasks.length} held-out / ${unseenTasks.length} unseen-domain`
  );

// 6. Live-mode contract: provider failures produce honest ERROR traces —
// simulation is reserved strictly for explicit mode:"sim".
if (!LIVE) {
  const liveTask = getBenchmarkTasks("dev")[0];
  const errored = await executeTask({
    task: liveTask,
    config: base,
    versionId: null,
    mode: "live",
  });
  assert.equal(errored.executionMode, "live");
  assert.equal(errored.outcome, "error");
  assert.equal(errored.simFallback, false);
  assert.ok(errored.providerError, "Error trace must disclose why");
  assert.ok(
    errored.failedChecks.includes("provider_error") ||
      errored.failedChecks.includes("provider_unavailable"),
    "Error trace must mark the provider failure"
  );
  assert.equal(errored.promptTokens, 0, "Failed live runs must not fabricate tokens");

  const simTrace = await executeTask({
    task: liveTask,
    config: base,
    versionId: null,
    mode: "sim",
  });
  assert.equal(simTrace.executionMode, "sim");
  assert.ok(simTrace.promptTokens > 0 && simTrace.costUsd >= 0);
  console.log(
    "[PASS] 6. Live provider failures recorded as error traces; sim reserved for explicit sim mode"
  );
}

  // 7. Autonomous optimization loop (dev -> diagnose -> propose -> gate -> held-out -> promote)
  const baseline = await ensureBaselineVersion();
  assert.equal(baseline.versionId, "v001");

  const loopResult = await runAutonomousOptimizationLoop({
    maxIterations: 8,
    maxCandidatesPerIteration: 3,
    heldoutCheck: true,
    unseenCheck: true,
    mode: MODE as "live" | "sim",
  });

  console.log(
    `[INFO] Loop ran ${loopResult.iterations.length} iteration(s): ${loopResult.startedFromVersion} -> ${loopResult.finalVersion.versionId} (stopped: ${loopResult.stoppedReason}, mode: ${loopResult.mode})`
  );
  console.log(
    `[INFO] Agent tokens: ${loopResult.totalTokensUsed}, agent cost: $${loopResult.totalCostUsd.toFixed(6)}`
  );

  assert.ok(
    loopResult.iterations.length > 0 && loopResult.iterations.length <= 8,
    "Should improve within bounded iterations"
  );
  assert.ok(loopResult.splits.unseen >= 8, "Loop must report split sizes incl. unseen");

  // 8. Verify traces contain tool calls, intermediate outputs & token/cost fields
  const traces = await queryTraces({ limit: 5000 });
  assert.ok(traces.length > 0, "Traces must be recorded");
  const withIntermediate = traces.filter(
    (t) => Array.isArray(t.intermediateOutputs) && t.intermediateOutputs.length > 0
  );
  assert.ok(withIntermediate.length > 0, "Traces must capture intermediate outputs");
  const withTokens = traces.filter((t) => t.promptTokens > 0);
  assert.ok(withTokens.length > 0, "Traces must record token usage");
  console.log(
    `[PASS] 8. Recorded ${traces.length} traces (${withIntermediate.length} with intermediate outputs, ${withTokens.length} with token accounting)`
  );

  // 9. Verify PS02 Evaluation Report across evaluation dimensions
  const report = await buildPs02Report();
  console.log("\n--- PS02 Evaluation Report ---");
  for (const c of report.criteria) {
    console.log(`  [${c.passed ? "PASS" : "FAIL"}] ${c.name}: ${c.detail}`);
  }
  // In sim mode the "real LLM execution" criterion honestly reports sim; every
  // other criterion must pass. In live mode all must pass.
  for (const c of report.criteria) {
    if (!LIVE && c.name === "Benchmark executed on real LLM") {
      assert.equal(report.executionMode, "sim");
      continue;
    }
    assert.ok(c.passed, `PS02 criterion failed: ${c.name} (${c.detail})`);
  }
  assert.ok(
    (report.devSuccessRate.current ?? 0) > (report.devSuccessRate.baseline ?? 0),
    "Dev success rate must improve"
  );
  assert.ok(
    (report.heldOutSuccessRate.current ?? 0) > (report.heldOutSuccessRate.baseline ?? 0),
    "Held-out success rate must improve"
  );
  assert.ok(
    report.recurringFailures.currentCount < report.recurringFailures.baselineCount,
    "Recurring failures must decrease"
  );
  assert.ok(
    report.efficiency.agentInference.totalTokens > 0,
    "Agent inference token accounting must be non-empty"
  );
  assert.ok(
    typeof report.efficiency.optimizationOverhead.costUsd === "number",
    "Optimization overhead ledger must be reported"
  );
  assert.ok(report.unseenSuccessRate !== undefined, "Report must include unseen-domain rates");
  console.log(
    `[PASS] 9. Dev: ${Math.round((report.devSuccessRate.baseline ?? 0) * 100)}% -> ${Math.round((report.devSuccessRate.current ?? 0) * 100)}% | Held-out: ${Math.round((report.heldOutSuccessRate.baseline ?? 0) * 100)}% -> ${Math.round((report.heldOutSuccessRate.current ?? 0) * 100)}% | Agent cost $${report.efficiency.agentInference.costUsd.toFixed(4)} vs optimizer overhead $${report.efficiency.optimizationOverhead.costUsd.toFixed(4)}`
  );

  // 10. Online health guard: synthetic live-traffic degradation triggers auto-rollback
  const currentBeforeGuard = (await getCurrentVersion())!;
  const syntheticLive = Array.from({ length: 5 }, (_, i) => ({
    runId: `live-guard-${i}`,
    taskId: `guard-chat-${i}`,
    split: "live" as const,
    source: "live_chat" as const,
    category: "doubt_solver",
    configHash: currentBeforeGuard.configHash,
    versionId: currentBeforeGuard.versionId,
    model: "simulated-study-v1",
    toolCalls: [],
    signalsPresent: [],
    responsePreview: "[FAIL] simulated degraded turn",
    outcome: "failed" as const,
    passedChecks: 0,
    totalChecks: 2,
    failedChecks: ["no_pedagogical_signals"],
    promptTokens: 100,
    completionTokens: 40,
    costUsd: 0.0001,
    latencyMs: 900,
    terminationReason: "completed",
    createdAt: new Date().toISOString(),
  }));
  for (const t of syntheticLive) {
    await appendTrace(t);
  }
  const guardResult = await checkLiveHealthAndAutoRollback();
  assert.ok(guardResult?.triggered, "Health guard must trigger on 100% live failure rate");
  assert.ok(guardResult.rolledBackTo, "Health guard must roll back to parent version");
  assert.notEqual(guardResult.rolledBackTo, currentBeforeGuard.versionId);
  const history = await getExperimentHistory(20);
  assert.ok(
    history.some((e) => e.event === "auto_rollback"),
    "auto_rollback event must be logged"
  );
  console.log(
    `[PASS] 10. Online health guard auto-rollback: ${currentBeforeGuard.versionId} -> ${guardResult.rolledBackTo} (${guardResult.reason})`
  );

  // 11. Verify immutable version history & manual rollback still works
  const versions = await listVersions();
  assert.ok(versions.length >= 2, "Must have baseline + promoted version(s)");
  const beforeRollback = (await getCurrentVersion())!;
  const rolledBack = await rollbackVersion();
  assert.equal((await getCurrentVersion())?.versionId, rolledBack.versionId);
  assert.notEqual(rolledBack.versionId, beforeRollback.versionId);
  console.log(
    `[PASS] 11. Rollback verified: ${beforeRollback.versionId} -> ${rolledBack.versionId}`
  );

  // Clean up test state so the user starts fresh (or leave it? Clean up so app creates fresh v001)
  fs.rmSync(stateDir, { recursive: true, force: true });
  console.log("\n=== ALL PS02 CHECKS PASSED ===");

}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
