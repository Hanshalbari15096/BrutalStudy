/**
 * PS02 optimizer state storage adapter.
 *
 * Flaw-4 fix: `.optimizer/` local-file state (immutable version snapshots,
 * traces, experiment history) is READ-ONLY on Vercel serverless and `/tmp` is
 * ephemeral across cold starts. All optimizer persistence therefore goes
 * through this adapter:
 *
 *  - `supabase` backend — durable Postgres tables (see
 *    `supabase/migrations/20251226000000_ps02_optimizer_state.sql`), selected
 *    automatically whenever Supabase env vars are configured.
 *  - `file` backend — the original `.optimizer/` filesystem layout, kept
 *    strictly for local development & the `verify-ps02` script.
 *  - `memory` backend — ephemeral last-resort when neither Supabase nor a
 *    writable filesystem exists (serverless without the Supabase store):
 *    the engine works, but state does not survive instance restarts.
 *
 * Force via `OPTIMIZER_STORAGE=supabase|file|memory|auto` (default `auto`:
 * supabase → file (writable FS) → memory).
 */
import fs from "node:fs";
import path from "node:path";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import type { EvalMetrics } from "./evaluator";
import type { OptimizerTrace } from "./traces";

export type StorageBackend = "file" | "supabase" | "memory";

export interface AgentVersion {
  versionId: string;
  parentId: string | null;
  configHash: string;
  config: import("./config").AgentConfig;
  changeDescription: string;
  baseVersionId: string | null;
  devMetrics: EvalMetrics | null;
  heldoutMetrics: EvalMetrics | null;
  promoted: boolean;
  createdAt: string;
}

export type ExperimentEventName =
  | "baseline"
  | "candidate_tested"
  | "candidate_rejected"
  | "promoted"
  | "heldout_rejected"
  | "unseen_regression"
  | "rollback"
  | "auto_rollback"
  | "meta_llm_fallback";

export interface ExperimentEvent {
  event: ExperimentEventName;
  timestamp: string;
  [key: string]: unknown;
}

export interface TraceQueryFilter {
  source?: OptimizerTrace["source"];
  split?: OptimizerTrace["split"];
  configHash?: string;
  versionId?: string;
  /** Return at most this many NEWEST traces, ordered oldest → newest. */
  limit?: number;
}

export interface MetaUsageRecord {
  phase: "execute" | "diagnose" | "propose" | "judge" | "live_chat";
  model: string;
  purpose: string;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  tokensEstimated: boolean;
  createdAt: string;
}

export interface MetaUsageSummary {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  byPhase: Record<string, { calls: number; tokens: number; costUsd: number }>;
}

export interface OptimizerStorage {
  readonly backend: StorageBackend;

  // Immutable version snapshots + current pointer
  listVersions(): Promise<AgentVersion[]>;
  getVersion(versionId: string): Promise<AgentVersion | null>;
  getCurrentVersionId(): Promise<string | null>;
  setCurrentVersionId(versionId: string): Promise<void>;
  /** Persists a NEW immutable version; throws if the versionId already exists. */
  saveVersion(version: AgentVersion): Promise<void>;
  updateVersionMetrics(
    versionId: string,
    patch: { devMetrics?: EvalMetrics; heldoutMetrics?: EvalMetrics }
  ): Promise<AgentVersion | null>;

  // Traces
  appendTrace(trace: OptimizerTrace): Promise<OptimizerTrace>;
  queryTraces(filter: TraceQueryFilter): Promise<OptimizerTrace[]>;
  clearTraces(): Promise<void>;

  // Experiment history ledger
  appendHistoryEvent(event: ExperimentEvent): Promise<void>;
  getHistory(limit: number): Promise<ExperimentEvent[]>;

  // Optimization-overhead (meta LLM) usage ledger
  appendMetaUsage(record: MetaUsageRecord): Promise<void>;
  getMetaUsageSummary(): Promise<MetaUsageSummary>;
}

/* ------------------------------------------------------------------ */
/* File backend (local dev only)                                       */
/* ------------------------------------------------------------------ */

class FileStorage implements OptimizerStorage {
  readonly backend: StorageBackend = "file";

  private dir: string;
  private versionsDir: string;
  private tracesPath: string;
  private historyPath: string;
  private metaPath: string;
  private pointerPath: string;

  constructor() {
    this.dir = path.join(process.cwd(), ".optimizer");
    this.versionsDir = path.join(this.dir, "versions");
    this.tracesPath = path.join(this.dir, "traces.jsonl");
    this.historyPath = path.join(this.dir, "experiment_history.jsonl");
    this.metaPath = path.join(this.dir, "meta_usage.jsonl");
    this.pointerPath = path.join(this.versionsDir, "current.json");
  }

  private ensureDirs(): void {
    fs.mkdirSync(this.versionsDir, { recursive: true });
  }

  private appendJsonl(filePath: string, value: unknown): void {
    this.ensureDirs();
    fs.appendFileSync(filePath, `${JSON.stringify(value)}\n`, "utf-8");
  }

  private readJsonl<T>(filePath: string): T[] {
    if (!fs.existsSync(filePath)) return [];
    const out: T[] = [];
    for (const line of fs.readFileSync(filePath, "utf-8").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        out.push(JSON.parse(trimmed) as T);
      } catch {
        // skip malformed line
      }
    }
    return out;
  }

  async listVersions(): Promise<AgentVersion[]> {
    this.ensureDirs();
    return fs
      .readdirSync(this.versionsDir)
      .filter((f) => /^v\d+\.json$/.test(f))
      .sort()
      .map((file) =>
        JSON.parse(fs.readFileSync(path.join(this.versionsDir, file), "utf-8")) as AgentVersion
      );
  }

  async getVersion(versionId: string): Promise<AgentVersion | null> {
    const filePath = path.join(this.versionsDir, `${versionId}.json`);
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, "utf-8")) as AgentVersion;
  }

  async getCurrentVersionId(): Promise<string | null> {
    if (!fs.existsSync(this.pointerPath)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.pointerPath, "utf-8")) as {
        versionId?: string;
      };
      return parsed.versionId ?? null;
    } catch {
      return null;
    }
  }

  async setCurrentVersionId(versionId: string): Promise<void> {
    this.ensureDirs();
    fs.writeFileSync(
      this.pointerPath,
      JSON.stringify({ versionId }, null, 2),
      "utf-8"
    );
  }

  async saveVersion(version: AgentVersion): Promise<void> {
    this.ensureDirs();
    const filePath = path.join(this.versionsDir, `${version.versionId}.json`);
    if (fs.existsSync(filePath)) {
      throw new Error(`Immutable version ${version.versionId} already exists.`);
    }
    fs.writeFileSync(filePath, JSON.stringify(version, null, 2), "utf-8");
    await this.setCurrentVersionId(version.versionId);
  }

  async updateVersionMetrics(
    versionId: string,
    patch: { devMetrics?: EvalMetrics; heldoutMetrics?: EvalMetrics }
  ): Promise<AgentVersion | null> {
    const version = await this.getVersion(versionId);
    if (!version) return null;
    const updated: AgentVersion = {
      ...version,
      devMetrics: patch.devMetrics ?? version.devMetrics,
      heldoutMetrics: patch.heldoutMetrics ?? version.heldoutMetrics,
    };
    this.ensureDirs();
    fs.writeFileSync(
      path.join(this.versionsDir, `${versionId}.json`),
      JSON.stringify(updated, null, 2),
      "utf-8"
    );
    return updated;
  }

  async appendTrace(trace: OptimizerTrace): Promise<OptimizerTrace> {
    this.appendJsonl(this.tracesPath, trace);
    return trace;
  }

  async queryTraces(filter: TraceQueryFilter): Promise<OptimizerTrace[]> {
    const all = this.readJsonl<OptimizerTrace>(this.tracesPath);
    const matched = all.filter((t) => {
      if (filter.source && t.source !== filter.source) return false;
      if (filter.split && t.split !== filter.split) return false;
      if (filter.configHash && t.configHash !== filter.configHash) return false;
      if (filter.versionId && t.versionId !== filter.versionId) return false;
      return true;
    });
    const limit = filter.limit ?? 5000;
    return matched.slice(-limit);
  }

  async clearTraces(): Promise<void> {
    if (fs.existsSync(this.tracesPath)) fs.unlinkSync(this.tracesPath);
  }

  async appendHistoryEvent(event: ExperimentEvent): Promise<void> {
    this.appendJsonl(this.historyPath, event);
  }

  async getHistory(limit: number): Promise<ExperimentEvent[]> {
    return this.readJsonl<ExperimentEvent>(this.historyPath).slice(-limit).reverse();
  }

  async appendMetaUsage(record: MetaUsageRecord): Promise<void> {
    this.appendJsonl(this.metaPath, record);
  }

  async getMetaUsageSummary(): Promise<MetaUsageSummary> {
    const rows = this.readJsonl<MetaUsageRecord>(this.metaPath);
    return summarizeMetaUsage(rows);
  }
}

/* ------------------------------------------------------------------ */
/* Supabase backend (production / Vercel)                              */
/* ------------------------------------------------------------------ */

const VERSIONS_TABLE = "optimizer_versions";
const POINTER_TABLE = "optimizer_state_pointer";
const TRACES_TABLE = "optimizer_traces";
const HISTORY_TABLE = "optimizer_experiment_history";
const META_TABLE = "optimizer_meta_usage";

class SupabaseStorage implements OptimizerStorage {
  readonly backend: StorageBackend = "supabase";

  private client = () => {
    const client = getSupabaseAdmin();
    if (!client) {
      throw new Error(
        "Supabase is not configured — set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY."
      );
    }
    return client;
  };

  async listVersions(): Promise<AgentVersion[]> {
    const { data, error } = await this.client()
      .from(VERSIONS_TABLE)
      .select("*")
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []).map(rowToVersion);
  }

  async getVersion(versionId: string): Promise<AgentVersion | null> {
    const { data, error } = await this.client()
      .from(VERSIONS_TABLE)
      .select("*")
      .eq("version_id", versionId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? rowToVersion(data) : null;
  }

  async getCurrentVersionId(): Promise<string | null> {
    const { data, error } = await this.client()
      .from(POINTER_TABLE)
      .select("version_id")
      .eq("id", 1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data?.version_id ?? null;
  }

  async setCurrentVersionId(versionId: string): Promise<void> {
    const { error } = await this.client()
      .from(POINTER_TABLE)
      .upsert({ id: 1, version_id: versionId, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
  }

  async saveVersion(version: AgentVersion): Promise<void> {
    const row = {
      version_id: version.versionId,
      parent_id: version.parentId,
      config_hash: version.configHash,
      config: version.config,
      change_description: version.changeDescription,
      base_version_id: version.baseVersionId,
      dev_metrics: version.devMetrics,
      heldout_metrics: version.heldoutMetrics,
      promoted: version.promoted,
      created_at: version.createdAt,
    };
    const { error } = await this.client().from(VERSIONS_TABLE).insert(row);
    if (error) {
      if (error.code === "23505" || error.message.includes("duplicate key")) {
        throw new Error(`Immutable version ${version.versionId} already exists.`);
      }
      throw new Error(error.message);
    }
    await this.setCurrentVersionId(version.versionId);
  }

  async updateVersionMetrics(
    versionId: string,
    patch: { devMetrics?: EvalMetrics; heldoutMetrics?: EvalMetrics }
  ): Promise<AgentVersion | null> {
    const version = await this.getVersion(versionId);
    if (!version) return null;
    const updated: AgentVersion = {
      ...version,
      devMetrics: patch.devMetrics ?? version.devMetrics,
      heldoutMetrics: patch.heldoutMetrics ?? version.heldoutMetrics,
    };
    const { error } = await this.client()
      .from(VERSIONS_TABLE)
      .update({
        dev_metrics: updated.devMetrics,
        heldout_metrics: updated.heldoutMetrics,
      })
      .eq("version_id", versionId);
    if (error) throw new Error(error.message);
    return updated;
  }

  async appendTrace(trace: OptimizerTrace): Promise<OptimizerTrace> {
    const { error } = await this.client().from(TRACES_TABLE).insert({
      run_id: trace.runId,
      task_id: trace.taskId,
      split: trace.split,
      source: trace.source,
      category: trace.category,
      config_hash: trace.configHash,
      version_id: trace.versionId,
      outcome: trace.outcome,
      trace,
    });
    if (error) throw new Error(error.message);
    return trace;
  }

  async queryTraces(filter: TraceQueryFilter): Promise<OptimizerTrace[]> {
    let query = this.client()
      .from(TRACES_TABLE)
      .select("trace")
      .order("created_at", { ascending: true });
    if (filter.source) query = query.eq("source", filter.source);
    if (filter.split) query = query.eq("split", filter.split);
    if (filter.configHash) query = query.eq("config_hash", filter.configHash);
    if (filter.versionId) query = query.eq("version_id", filter.versionId);
    const limit = Math.min(filter.limit ?? 5000, 10000);
    query = query.limit(limit);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => row.trace as OptimizerTrace);
  }

  async clearTraces(): Promise<void> {
    const { error } = await this.client().from(TRACES_TABLE).delete().neq("id", 0);
    if (error) throw new Error(error.message);
  }

  async appendHistoryEvent(event: ExperimentEvent): Promise<void> {
    const { error } = await this.client().from(HISTORY_TABLE).insert({
      event_name: event.event,
      payload: event,
    });
    if (error) throw new Error(error.message);
  }

  async getHistory(limit: number): Promise<ExperimentEvent[]> {
    const { data, error } = await this.client()
      .from(HISTORY_TABLE)
      .select("payload")
      .order("created_at", { ascending: false })
      .limit(Math.min(limit, 1000));
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => row.payload as ExperimentEvent);
  }

  async appendMetaUsage(record: MetaUsageRecord): Promise<void> {
    const { error } = await this.client().from(META_TABLE).insert({
      phase: record.phase,
      model: record.model,
      purpose: record.purpose,
      prompt_tokens: record.promptTokens,
      completion_tokens: record.completionTokens,
      cost_usd: record.costUsd,
      tokens_estimated: record.tokensEstimated,
      created_at: record.createdAt,
    });
    if (error) throw new Error(error.message);
  }

  async getMetaUsageSummary(): Promise<MetaUsageSummary> {
    const { data, error } = await this.client()
      .from(META_TABLE)
      .select("phase, prompt_tokens, completion_tokens, cost_usd")
      .order("created_at", { ascending: true })
      .limit(10000);
    if (error) throw new Error(error.message);
    const rows: MetaUsageRecord[] = (data ?? []).map((row) => ({
      phase: (row.phase ?? "execute") as MetaUsageRecord["phase"],
      model: "",
      purpose: "",
      promptTokens: Number(row.prompt_tokens ?? 0),
      completionTokens: Number(row.completion_tokens ?? 0),
      costUsd: Number(row.cost_usd ?? 0),
      tokensEstimated: false,
      createdAt: "",
    }));
    return summarizeMetaUsage(rows);
  }
}

function rowToVersion(row: Record<string, unknown>): AgentVersion {
  return {
    versionId: String(row.version_id),
    parentId: (row.parent_id as string | null) ?? null,
    configHash: String(row.config_hash),
    config: row.config as AgentVersion["config"],
    changeDescription: String(row.change_description ?? ""),
    baseVersionId: (row.base_version_id as string | null) ?? null,
    devMetrics: (row.dev_metrics as AgentVersion["devMetrics"]) ?? null,
    heldoutMetrics: (row.heldout_metrics as AgentVersion["heldoutMetrics"]) ?? null,
    promoted: Boolean(row.promoted),
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

export function summarizeMetaUsage(rows: MetaUsageRecord[]): MetaUsageSummary {
  const summary: MetaUsageSummary = {
    calls: rows.length,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    costUsd: 0,
    byPhase: {},
  };
  for (const row of rows) {
    const tokens = row.promptTokens + row.completionTokens;
    summary.promptTokens += row.promptTokens;
    summary.completionTokens += row.completionTokens;
    summary.totalTokens += tokens;
    summary.costUsd += row.costUsd;
    const phase = summary.byPhase[row.phase] ?? { calls: 0, tokens: 0, costUsd: 0 };
    phase.calls += 1;
    phase.tokens += tokens;
    phase.costUsd += row.costUsd;
    summary.byPhase[row.phase] = phase;
  }
  summary.costUsd = Number(summary.costUsd.toFixed(8));
  return summary;
}

/* ------------------------------------------------------------------ */
/* Memory backend (last-resort, ephemeral)                             */
/* ------------------------------------------------------------------ */

/**
 * In-memory fallback used when neither Supabase nor a writable filesystem is
 * available (e.g. Vercel serverless after the marketplace store was removed).
 * State lives for the lifetime of a single lambda instance — the PS02 engine
 * works, but versions/traces/history are NOT durable until Supabase is
 * reconnected. Always reported honestly as `storageBackend: "memory"`.
 */
interface MemoryOptimizerState {
  versions: Map<string, AgentVersion>;
  pointer: string | null;
  traces: OptimizerTrace[];
  history: ExperimentEvent[];
  metaUsage: MetaUsageRecord[];
}

const globalForOptimizerMemory = globalThis as typeof globalThis & {
  __brutalStudyOptimizerMemory?: MemoryOptimizerState;
};

function getMemoryState(): MemoryOptimizerState {
  if (!globalForOptimizerMemory.__brutalStudyOptimizerMemory) {
    globalForOptimizerMemory.__brutalStudyOptimizerMemory = {
      versions: new Map(),
      pointer: null,
      traces: [],
      history: [],
      metaUsage: [],
    };
  }
  return globalForOptimizerMemory.__brutalStudyOptimizerMemory;
}

class MemoryStorage implements OptimizerStorage {
  readonly backend: StorageBackend = "memory";

  async listVersions(): Promise<AgentVersion[]> {
    const state = getMemoryState();
    return [...state.versions.values()].sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt) || a.versionId.localeCompare(b.versionId)
    );
  }

  async getVersion(versionId: string): Promise<AgentVersion | null> {
    return getMemoryState().versions.get(versionId) ?? null;
  }

  async getCurrentVersionId(): Promise<string | null> {
    return getMemoryState().pointer;
  }

  async setCurrentVersionId(versionId: string): Promise<void> {
    getMemoryState().pointer = versionId;
  }

  async saveVersion(version: AgentVersion): Promise<void> {
    const state = getMemoryState();
    if (state.versions.has(version.versionId)) {
      throw new Error(`Immutable version ${version.versionId} already exists.`);
    }
    state.versions.set(version.versionId, version);
    state.pointer = version.versionId;
  }

  async updateVersionMetrics(
    versionId: string,
    patch: { devMetrics?: EvalMetrics; heldoutMetrics?: EvalMetrics }
  ): Promise<AgentVersion | null> {
    const version = await this.getVersion(versionId);
    if (!version) return null;
    const updated: AgentVersion = {
      ...version,
      devMetrics: patch.devMetrics ?? version.devMetrics,
      heldoutMetrics: patch.heldoutMetrics ?? version.heldoutMetrics,
    };
    getMemoryState().versions.set(versionId, updated);
    return updated;
  }

  async appendTrace(trace: OptimizerTrace): Promise<OptimizerTrace> {
    const state = getMemoryState();
    state.traces.push(trace);
    if (state.traces.length > 20_000) state.traces.splice(0, state.traces.length - 20_000);
    return trace;
  }

  async queryTraces(filter: TraceQueryFilter): Promise<OptimizerTrace[]> {
    const matched = getMemoryState().traces.filter((t) => {
      if (filter.source && t.source !== filter.source) return false;
      if (filter.split && t.split !== filter.split) return false;
      if (filter.configHash && t.configHash !== filter.configHash) return false;
      if (filter.versionId && t.versionId !== filter.versionId) return false;
      return true;
    });
    return matched.slice(-(filter.limit ?? 5000));
  }

  async clearTraces(): Promise<void> {
    getMemoryState().traces = [];
  }

  async appendHistoryEvent(event: ExperimentEvent): Promise<void> {
    const state = getMemoryState();
    state.history.push(event);
    if (state.history.length > 5000) state.history.splice(0, state.history.length - 5000);
  }

  async getHistory(limit: number): Promise<ExperimentEvent[]> {
    return getMemoryState().history.slice(-limit).reverse();
  }

  async appendMetaUsage(record: MetaUsageRecord): Promise<void> {
    const state = getMemoryState();
    state.metaUsage.push(record);
    if (state.metaUsage.length > 5000) state.metaUsage.splice(0, state.metaUsage.length - 5000);
  }

  async getMetaUsageSummary(): Promise<MetaUsageSummary> {
    return summarizeMetaUsage(getMemoryState().metaUsage);
  }
}

/* ------------------------------------------------------------------ */
/* Backend selection                                                   */
/* ------------------------------------------------------------------ */

let cachedStorage: OptimizerStorage | null = null;

function isDirectoryWritable(dir: string): boolean {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.write-probe-${process.pid}-${Date.now()}`);
    fs.writeFileSync(probe, "probe", "utf-8");
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

export function getOptimizerStorage(): OptimizerStorage {
  if (cachedStorage) return cachedStorage;

  const mode = (process.env.OPTIMIZER_STORAGE ?? "auto").toLowerCase();
  const supabase = getSupabaseAdmin();

  if (mode === "supabase") {
    cachedStorage = new SupabaseStorage();
  } else if (mode === "memory") {
    cachedStorage = new MemoryStorage();
  } else if (mode === "file") {
    cachedStorage = new FileStorage();
  } else if (supabase) {
    // auto + Supabase configured → durable Postgres backend.
    cachedStorage = new SupabaseStorage();
  } else if (
    isDirectoryWritable(path.join(process.cwd(), ".optimizer"))
  ) {
    // auto, no Supabase, writable FS (local dev) → .optimizer/ files.
    cachedStorage = new FileStorage();
  } else {
    // auto, no Supabase, read-only FS (Vercel serverless) → ephemeral memory.
    console.warn(
      "[optimizer/storage] No Supabase and read-only filesystem — using ephemeral in-memory backend. Versions/traces/history will NOT survive instance restarts; set NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY for durable state."
    );
    cachedStorage = new MemoryStorage();
  }

  return cachedStorage;
}

/** Test-only: forget the cached adapter so the next call re-selects. */
export function resetOptimizerStorageForTests(): void {
  cachedStorage = null;
}
