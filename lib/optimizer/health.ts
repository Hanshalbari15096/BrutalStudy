/**
 * Online health guard — closes the optimization loop over LIVE traffic.
 *
 * After each live chat turn, recent live traces for the currently promoted
 * version are checked for degradation spikes (failure rate, provider errors,
 * latency). If the promoted version is unhealthy, `current` is auto-reverted
 * to its parent (known-good) version and an `auto_rollback` event is logged.
 */
import { DEFAULT_PROMOTION_GATE } from "./controller";
import { getCurrentVersion, logExperimentEvent, rollbackVersion, type AgentVersion } from "./store";
import { queryTraces } from "./traces";

export interface HealthCheckResult {
  triggered: boolean;
  reason?: string;
  rolledBackTo?: string;
  samples: number;
  failureRate: number;
  errorRate: number;
  meanLatencyMs: number;
}

export const HEALTH_GUARD_MIN_SAMPLES = 4;
export const HEALTH_FAILURE_RATE_THRESHOLD = 0.75;
export const HEALTH_ERROR_RATE_THRESHOLD = 0.5;
export const HEALTH_LATENCY_MULTIPLE = 2;

export async function checkLiveHealthAndAutoRollback(): Promise<HealthCheckResult | null> {
  const current = await getCurrentVersion();
  if (!current) return null;

  const traces = await queryTraces({
    source: "live_chat",
    configHash: current.configHash,
    limit: 12,
  });

  if (traces.length < HEALTH_GUARD_MIN_SAMPLES) {
    return null;
  }

  const failed = traces.filter((t) => t.outcome === "failed").length;
  const errored = traces.filter(
    (t) => t.outcome === "error" || t.outcome === "timeout"
  ).length;
  const totalLatency = traces.reduce((s, t) => s + t.latencyMs, 0);

  const failureRate = failed / traces.length;
  const errorRate = errored / traces.length;
  const meanLatencyMs = Math.round(totalLatency / traces.length);

  const latencyCeiling =
    HEALTH_LATENCY_MULTIPLE * DEFAULT_PROMOTION_GATE.maxMeanLatencyMs;

  let triggerReason: string | null = null;
  if (errorRate > HEALTH_ERROR_RATE_THRESHOLD) {
    triggerReason = `provider error rate ${(errorRate * 100).toFixed(0)}% > ${HEALTH_ERROR_RATE_THRESHOLD * 100}% across ${traces.length} live turns`;
  } else if (failureRate > HEALTH_FAILURE_RATE_THRESHOLD) {
    triggerReason = `live failure rate ${(failureRate * 100).toFixed(0)}% > ${HEALTH_FAILURE_RATE_THRESHOLD * 100}% across ${traces.length} live turns`;
  } else if (meanLatencyMs > latencyCeiling) {
    triggerReason = `live mean latency ${meanLatencyMs}ms > ${latencyCeiling}ms ceiling`;
  }

  if (!triggerReason) {
    return {
      triggered: false,
      samples: traces.length,
      failureRate,
      errorRate,
      meanLatencyMs,
    };
  }

  const rolledBackTo = await performAutoRollback(current, triggerReason, {
    failureRate,
    errorRate,
    meanLatencyMs,
    samples: traces.length,
  });

  return {
    triggered: Boolean(rolledBackTo),
    reason: triggerReason,
    rolledBackTo: rolledBackTo?.versionId,
    samples: traces.length,
    failureRate,
    errorRate,
    meanLatencyMs,
  };
}

async function performAutoRollback(
  current: AgentVersion,
  reason: string,
  stats: { failureRate: number; errorRate: number; meanLatencyMs: number; samples: number }
): Promise<AgentVersion | null> {
  try {
    const target = await rollbackVersion();
    await logExperimentEvent({
      event: "auto_rollback",
      fromVersion: current.versionId,
      toVersion: target.versionId,
      reason,
      stats,
    });
    return target;
  } catch {
    // No parent / known-good version available — keep serving current.
    return null;
  }
}
