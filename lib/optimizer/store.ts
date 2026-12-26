import {
  computeConfigHash,
  createBaselineAgentConfig,
  formatConfigPromptOverlay,
  type AgentConfig,
} from "./config";
import {
  getOptimizerStorage,
  type AgentVersion,
  type ExperimentEvent,
  type ExperimentEventName,
} from "./storage";
import type { EvalMetrics } from "./evaluator";
import type { StudyRoleId } from "@/lib/ai/prompts";

export type { AgentVersion, ExperimentEvent, ExperimentEventName };

function nextVersionId(versions: AgentVersion[]): string {
  const num = versions.length + 1;
  // Avoid reusing ids of immutable snapshots that already exist.
  const existing = new Set(versions.map((v) => v.versionId));
  let candidate = `v${String(num).padStart(3, "0")}`;
  let n = num;
  while (existing.has(candidate)) {
    n += 1;
    candidate = `v${String(n).padStart(3, "0")}`;
  }
  return candidate;
}

export async function listVersions(): Promise<AgentVersion[]> {
  return getOptimizerStorage().listVersions();
}

export async function getVersion(versionId: string): Promise<AgentVersion | null> {
  return getOptimizerStorage().getVersion(versionId);
}

export async function getCurrentVersionId(): Promise<string | null> {
  return getOptimizerStorage().getCurrentVersionId();
}

export async function getCurrentVersion(): Promise<AgentVersion | null> {
  const vid = await getCurrentVersionId();
  if (!vid) return null;
  return getVersion(vid);
}

export async function logExperimentEvent(event: {
  event: ExperimentEventName;
  [key: string]: unknown;
}): Promise<void> {
  const full: ExperimentEvent = {
    ...event,
    timestamp: new Date().toISOString(),
  };
  await getOptimizerStorage().appendHistoryEvent(full);
}

export async function getExperimentHistory(limit = 60): Promise<ExperimentEvent[]> {
  return getOptimizerStorage().getHistory(limit);
}

export async function ensureBaselineVersion(): Promise<AgentVersion> {
  const existing = await getCurrentVersion();
  if (existing) return existing;

  const storage = getOptimizerStorage();
  const config = createBaselineAgentConfig();
  const version: AgentVersion = {
    versionId: nextVersionId(await storage.listVersions()),
    parentId: null,
    configHash: computeConfigHash(config),
    config,
    changeDescription: "Initial baseline BrutalStudy configuration",
    baseVersionId: null,
    devMetrics: null,
    heldoutMetrics: null,
    promoted: true,
    createdAt: new Date().toISOString(),
  };
  await storage.saveVersion(version);
  await logExperimentEvent({
    event: "baseline",
    version: version.versionId,
    configHash: version.configHash,
    storageBackend: storage.backend,
  });
  return version;
}

export async function promoteVersion(params: {
  config: AgentConfig;
  changeDescription: string;
  devMetrics: EvalMetrics;
  heldoutMetrics: EvalMetrics | null;
}): Promise<AgentVersion> {
  const storage = getOptimizerStorage();
  const parent = await getCurrentVersion();
  const version: AgentVersion = {
    versionId: nextVersionId(await storage.listVersions()),
    parentId: parent?.versionId ?? null,
    configHash: computeConfigHash(params.config),
    config: params.config,
    changeDescription: params.changeDescription,
    baseVersionId: parent?.versionId ?? null,
    devMetrics: params.devMetrics,
    heldoutMetrics: params.heldoutMetrics,
    promoted: true,
    createdAt: new Date().toISOString(),
  };
  await storage.saveVersion(version);
  await logExperimentEvent({
    event: "promoted",
    version: version.versionId,
    parentVersion: parent?.versionId ?? null,
    configHash: version.configHash,
    successRate: params.devMetrics.successRate,
    changeDescription: params.changeDescription,
  });
  return version;
}

export async function rollbackVersion(): Promise<AgentVersion> {
  const storage = getOptimizerStorage();
  const current = await getCurrentVersion();
  if (!current) {
    throw new Error("No current version found to roll back from.");
  }

  let target: AgentVersion | null = null;
  if (current.parentId) {
    target = await getVersion(current.parentId);
  }
  if (!target) {
    const promoted = (await storage.listVersions()).filter(
      (v) => v.promoted && v.versionId !== current.versionId
    );
    target = promoted.length > 0 ? promoted[promoted.length - 1] : null;
  }
  if (!target) {
    throw new Error("No previous known-good version available for rollback.");
  }

  await storage.setCurrentVersionId(target.versionId);
  await logExperimentEvent({
    event: "rollback",
    fromVersion: current.versionId,
    toVersion: target.versionId,
  });
  return target;
}

export async function updateVersionMetrics(
  versionId: string,
  patch: { devMetrics?: EvalMetrics; heldoutMetrics?: EvalMetrics }
): Promise<AgentVersion | null> {
  return getOptimizerStorage().updateVersionMetrics(versionId, patch);
}

/**
 * Helper used by live chat (`app/api/chat/route.ts`) to inject the active
 * promoted AgentConfig's improvements into the system prompt.
 *
 * Degrades gracefully on read-only filesystems (Vercel without Supabase):
 * live chat must never break because the baseline snapshot could not persist.
 */
export async function getActiveOptimizerOverlay(role: StudyRoleId): Promise<{
  versionId: string;
  configHash: string;
  overlayPrompt: string;
}> {
  try {
    const version = await ensureBaselineVersion();
    return {
      versionId: version.versionId,
      configHash: version.configHash,
      overlayPrompt: formatConfigPromptOverlay(version.config, role),
    };
  } catch (err) {
    const config = createBaselineAgentConfig();
    console.warn(
      `[optimizer/store] Active overlay could not persist/read state; serving in-memory baseline: ${
        err instanceof Error ? err.message : String(err)
      }`
    );
    return {
      versionId: "unpersisted-baseline",
      configHash: computeConfigHash(config),
      overlayPrompt: formatConfigPromptOverlay(config, role),
    };
  }
}
