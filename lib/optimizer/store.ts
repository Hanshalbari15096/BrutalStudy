import fs from "node:fs";
import path from "node:path";
import type { StudyRoleId } from "@/lib/ai/prompts";
import {
  computeConfigHash,
  createBaselineAgentConfig,
  formatConfigPromptOverlay,
  type AgentConfig,
} from "./config";
import type { EvalMetrics } from "./evaluator";
import { getOptimizerStateDir } from "./traces";

export interface AgentVersion {
  versionId: string;
  parentId: string | null;
  configHash: string;
  config: AgentConfig;
  changeDescription: string;
  baseVersionId: string | null;
  devMetrics: EvalMetrics | null;
  heldoutMetrics: EvalMetrics | null;
  promoted: boolean;
  createdAt: string;
}

export interface ExperimentEvent {
  event:
    | "baseline"
    | "candidate_tested"
    | "promoted"
    | "heldout_rejected"
    | "rollback";
  timestamp: string;
  [key: string]: unknown;
}

function getVersionsDir(): string {
  return path.join(getOptimizerStateDir(), "versions");
}

function getPointerPath(): string {
  return path.join(getVersionsDir(), "current.json");
}

function getHistoryPath(): string {
  return path.join(getOptimizerStateDir(), "experiment_history.jsonl");
}

function ensureDirs(): void {
  fs.mkdirSync(getVersionsDir(), { recursive: true });
}

export function listVersions(): AgentVersion[] {
  ensureDirs();
  const dir = getVersionsDir();
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^v\d+\.json$/.test(f))
    .sort();
  return files.map((file) => {
    const raw = fs.readFileSync(path.join(dir, file), "utf-8");
    return JSON.parse(raw) as AgentVersion;
  });
}

export function getVersion(versionId: string): AgentVersion | null {
  const filePath = path.join(getVersionsDir(), `${versionId}.json`);
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, "utf-8")) as AgentVersion;
}

export function getCurrentVersionId(): string | null {
  const pointer = getPointerPath();
  if (!fs.existsSync(pointer)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(pointer, "utf-8")) as {
      versionId?: string;
    };
    return parsed.versionId ?? null;
  } catch {
    return null;
  }
}

export function getCurrentVersion(): AgentVersion | null {
  const vid = getCurrentVersionId();
  if (!vid) return null;
  return getVersion(vid);
}

function nextVersionId(): string {
  const existing = listVersions();
  const num = existing.length + 1;
  return `v${String(num).padStart(3, "0")}`;
}

function saveVersion(version: AgentVersion): AgentVersion {
  ensureDirs();
  const filePath = path.join(getVersionsDir(), `${version.versionId}.json`);
  if (fs.existsSync(filePath)) {
    throw new Error(`Immutable version ${version.versionId} already exists.`);
  }
  fs.writeFileSync(filePath, JSON.stringify(version, null, 2), "utf-8");
  fs.writeFileSync(
    getPointerPath(),
    JSON.stringify({ versionId: version.versionId }, null, 2),
    "utf-8"
  );
  return version;
}

export function logExperimentEvent(
  event: {
    event: ExperimentEvent["event"];
    [key: string]: unknown;
  }
): void {
  ensureDirs();
  const full: ExperimentEvent = {
    ...event,
    timestamp: new Date().toISOString(),
  };
  fs.appendFileSync(getHistoryPath(), `${JSON.stringify(full)}\n`, "utf-8");
}

export function getExperimentHistory(limit = 60): ExperimentEvent[] {
  const historyPath = getHistoryPath();
  if (!fs.existsSync(historyPath)) return [];
  const raw = fs.readFileSync(historyPath, "utf-8");
  const events: ExperimentEvent[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      events.push(JSON.parse(trimmed) as ExperimentEvent);
    } catch {
      // skip malformed line
    }
  }
  return events.slice(-limit).reverse();
}

export function ensureBaselineVersion(): AgentVersion {
  const existing = getCurrentVersion();
  if (existing) return existing;

  const config = createBaselineAgentConfig();
  const version: AgentVersion = {
    versionId: nextVersionId(),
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
  saveVersion(version);
  logExperimentEvent({
    event: "baseline",
    version: version.versionId,
    configHash: version.configHash,
  });
  return version;
}

export function promoteVersion(params: {
  config: AgentConfig;
  changeDescription: string;
  devMetrics: EvalMetrics;
  heldoutMetrics: EvalMetrics | null;
}): AgentVersion {
  const parent = getCurrentVersion();
  const version: AgentVersion = {
    versionId: nextVersionId(),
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
  saveVersion(version);
  logExperimentEvent({
    event: "promoted",
    version: version.versionId,
    parentVersion: parent?.versionId ?? null,
    configHash: version.configHash,
    successRate: params.devMetrics.successRate,
    changeDescription: params.changeDescription,
  });
  return version;
}

export function rollbackVersion(): AgentVersion {
  const current = getCurrentVersion();
  if (!current) {
    throw new Error("No current version found to roll back from.");
  }

  let target: AgentVersion | null = null;
  if (current.parentId) {
    target = getVersion(current.parentId);
  }
  if (!target) {
    const promoted = listVersions().filter(
      (v) => v.promoted && v.versionId !== current.versionId
    );
    target = promoted.length > 0 ? promoted[promoted.length - 1] : null;
  }
  if (!target) {
    throw new Error("No previous known-good version available for rollback.");
  }

  fs.writeFileSync(
    getPointerPath(),
    JSON.stringify({ versionId: target.versionId }, null, 2),
    "utf-8"
  );
  logExperimentEvent({
    event: "rollback",
    fromVersion: current.versionId,
    toVersion: target.versionId,
  });
  return target;
}

export function updateVersionMetrics(
  versionId: string,
  patch: { devMetrics?: EvalMetrics; heldoutMetrics?: EvalMetrics }
): AgentVersion | null {
  const version = getVersion(versionId);
  if (!version) return null;
  const updated: AgentVersion = {
    ...version,
    devMetrics: patch.devMetrics ?? version.devMetrics,
    heldoutMetrics: patch.heldoutMetrics ?? version.heldoutMetrics,
  };
  fs.writeFileSync(
    path.join(getVersionsDir(), `${versionId}.json`),
    JSON.stringify(updated, null, 2),
    "utf-8"
  );
  return updated;
}

/**
 * Helper used by live chat (`app/api/chat/route.ts`) to inject the active
 * promoted AgentConfig's improvements into the system prompt.
 */
export function getActiveOptimizerOverlay(role: StudyRoleId): {
  versionId: string;
  configHash: string;
  overlayPrompt: string;
} {
  const version = ensureBaselineVersion();
  return {
    versionId: version.versionId,
    configHash: version.configHash,
    overlayPrompt: formatConfigPromptOverlay(version.config, role),
  };
}
