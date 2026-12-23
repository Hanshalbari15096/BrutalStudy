import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  computeConfigHash,
  createBaselineAgentConfig,
  withConfigChanges,
} from "../lib/optimizer/config";
import { runAutonomousOptimizationLoop } from "../lib/optimizer/controller";
import { buildPs02Report } from "../lib/optimizer/report";
import {
  ensureBaselineVersion,
  getCurrentVersion,
  listVersions,
  rollbackVersion,
} from "../lib/optimizer/store";
import { loadAllTraces, redactSecrets } from "../lib/optimizer/traces";

const stateDir = path.join(process.cwd(), ".optimizer");
if (fs.existsSync(stateDir)) {
  fs.rmSync(stateDir, { recursive: true, force: true });
}

console.log("=== PS02 Self-Evaluating & Self-Improving Agent Verification ===");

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

// 3. Autonomous optimization loop (dev -> diagnose -> propose -> gate -> held-out -> promote)
const baseline = ensureBaselineVersion();
assert.equal(baseline.versionId, "v001");

const loopResult = runAutonomousOptimizationLoop({
  maxIterations: 8,
  maxCandidatesPerIteration: 3,
  heldoutCheck: true,
});

console.log(
  `[INFO] Loop ran ${loopResult.iterations.length} iteration(s): ${loopResult.startedFromVersion} -> ${loopResult.finalVersion.versionId} (stopped: ${loopResult.stoppedReason})`
);
console.log(
  `[INFO] Tokens: ${loopResult.totalTokensUsed}, Cost: $${loopResult.totalCostUsd.toFixed(6)}`
);

assert.ok(
  loopResult.iterations.length > 0 && loopResult.iterations.length <= 8,
  "Should improve within bounded iterations"
);

// 4. Verify traces contain tool calls & intermediate outputs
const traces = loadAllTraces();
assert.ok(traces.length > 0, "Traces must be recorded");
const withIntermediate = traces.filter(
  (t) => Array.isArray(t.intermediateOutputs) && t.intermediateOutputs.length > 0
);
assert.ok(withIntermediate.length > 0, "Traces must capture intermediate outputs");
console.log(
  `[PASS] 4. Recorded ${traces.length} traces (${withIntermediate.length} with intermediate outputs)`
);

// 5. Verify PS02 Evaluation Report across all 5 evaluation dimensions
const report = buildPs02Report();
console.log("\n--- PS02 Evaluation Report ---");
for (const c of report.criteria) {
  console.log(`  [${c.passed ? "PASS" : "FAIL"}] ${c.name}: ${c.detail}`);
  assert.ok(c.passed, `PS02 criterion failed: ${c.name} (${c.detail})`);
}
assert.ok(
  (report.devSuccessRate.current ?? 0) > (report.devSuccessRate.baseline ?? 0),
  "Dev success rate must improve"
);
assert.ok(
  (report.heldOutSuccessRate.current ?? 0) >
    (report.heldOutSuccessRate.baseline ?? 0),
  "Held-out success rate must improve"
);
assert.ok(
  report.recurringFailures.currentCount < report.recurringFailures.baselineCount,
  "Recurring failures must decrease"
);
console.log(
  `[PASS] 5. Dev: ${Math.round((report.devSuccessRate.baseline ?? 0) * 100)}% -> ${Math.round((report.devSuccessRate.current ?? 0) * 100)}% | Held-out: ${Math.round((report.heldOutSuccessRate.baseline ?? 0) * 100)}% -> ${Math.round((report.heldOutSuccessRate.current ?? 0) * 100)}%`
);

// 6. Verify immutable version history & rollback
const versions = listVersions();
assert.ok(versions.length >= 2, "Must have baseline + promoted version(s)");
const beforeRollback = getCurrentVersion()!;
const rolledBack = rollbackVersion();
assert.equal(getCurrentVersion()?.versionId, rolledBack.versionId);
assert.notEqual(rolledBack.versionId, beforeRollback.versionId);
console.log(
  `[PASS] 6. Rollback verified: ${beforeRollback.versionId} -> ${rolledBack.versionId}`
);

// Clean up test state so the user starts fresh (or leave it? Clean up so app creates fresh v001)
fs.rmSync(stateDir, { recursive: true, force: true });
console.log("\n=== ALL PS02 CHECKS PASSED ===");
