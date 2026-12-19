import {
  spawn,
  type ChildProcess,
  type ChildProcessWithoutNullStreams,
} from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Content,
  LanguageModelV4FinishReason,
  LanguageModelV4FunctionTool,
  LanguageModelV4GenerateResult,
  LanguageModelV4Prompt,
  LanguageModelV4StreamPart,
  LanguageModelV4StreamResult,
  LanguageModelV4Usage,
} from "@ai-sdk/provider";
import type { AvailableModelOption } from "@/lib/ai/fcc";

export interface OpenCodeDiscoveryResult {
  installed: boolean;
  version: string | null;
  binaryPath: string | null;
  serviceUrl: string | null;
  models: AvailableModelOption[];
  totalModels: number;
  error: string | null;
}

export interface OpenCodeJsonEvent {
  type?: string;
  timestamp?: number;
  sessionID?: string;
  error?: unknown;
  part?: {
    id?: string;
    type?: string;
    text?: string;
    tool?: string;
    callID?: string;
    state?: {
      status?: string;
      input?: unknown;
      output?: unknown;
      title?: string;
      error?: string;
    };
    reason?: string;
    cost?: number;
    tokens?: {
      input?: number;
      output?: number;
      reasoning?: number;
      cache?: {
        read?: number;
        write?: number;
      };
    };
  };
}

export interface OpenCodeAgentRunEvent {
  kind: "start" | "step" | "reasoning" | "tool" | "text" | "done" | "error";
  sessionId?: string;
  text?: string;
  delta?: string;
  toolName?: string;
  toolStatus?: string;
  toolTitle?: string;
  tokens?: {
    input?: number;
    output?: number;
    reasoning?: number;
  };
  error?: string;
}

interface CachedDiscovery {
  expiresAt: number;
  value: Omit<OpenCodeDiscoveryResult, "models" | "totalModels"> & {
    allModels: AvailableModelOption[];
  };
}

const DISCOVERY_TTL_MS = 2 * 60_000;
const DISK_CACHE_TTL_MS = 15 * 60_000;
const DISK_CACHE_PATH = path.join(
  os.tmpdir(),
  "brutalstudy-opencode-models-v1.json"
);

type CachedDiscoveryValue = Omit<
  OpenCodeDiscoveryResult,
  "models" | "totalModels"
> & {
  allModels: AvailableModelOption[];
};

let discoveryCache: CachedDiscovery | null = null;
let discoveryInFlight: Promise<CachedDiscoveryValue> | null = null;

function readDiskCache(allowStale = false): CachedDiscoveryValue | null {
  try {
    if (!fs.existsSync(DISK_CACHE_PATH)) return null;
    const raw = fs.readFileSync(DISK_CACHE_PATH, "utf8");
    const parsed = JSON.parse(raw) as {
      savedAt?: number;
      value?: CachedDiscoveryValue;
    };
    if (!parsed.value || !Array.isArray(parsed.value.allModels)) return null;
    if (
      !allowStale &&
      typeof parsed.savedAt === "number" &&
      Date.now() - parsed.savedAt > DISK_CACHE_TTL_MS
    ) {
      return null;
    }
    return parsed.value;
  } catch {
    return null;
  }
}

function writeDiskCache(value: CachedDiscoveryValue) {
  try {
    fs.writeFileSync(
      DISK_CACHE_PATH,
      JSON.stringify({ savedAt: Date.now(), value }),
      "utf8"
    );
  } catch {
    // ignore cache write issues (e.g. strict read-only environments)
  }
}

function candidateOpenCodePaths(): string[] {
  const envBin = process.env.OPENCODE_BIN?.trim();
  const home = os.homedir();
  const candidates: string[] = [];
  if (envBin) candidates.push(envBin);

  if (process.platform === "win32") {
    const appData = process.env.APPDATA || path.join(home, "AppData", "Roaming");
    const localAppData =
      process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
    candidates.push(
      path.join(
        appData,
        "npm",
        "node_modules",
        "@opencode",
        "cli",
        "bin",
        "opencode.exe"
      ),
      path.join(localAppData, "Programs", "opencode", "opencode.exe"),
      path.join(home, ".opencode", "bin", "opencode.exe"),
      path.join(appData, "npm", "opencode.cmd"),
      path.join(home, ".opencode", "bin", "opencode.cmd"),
      "opencode.cmd",
      "opencode"
    );
  } else {
    candidates.push(
      path.join(home, ".opencode", "bin", "opencode"),
      path.join(home, ".local", "bin", "opencode"),
      "/usr/local/bin/opencode",
      "/opt/homebrew/bin/opencode",
      "opencode"
    );
  }
  return candidates;
}

export function resolveOpenCodeBinary(): string | null {
  for (const candidate of candidateOpenCodePaths()) {
    if (!path.isAbsolute(candidate)) {
      continue;
    }
    try {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // ignore inaccessible candidate
    }
  }
  return process.platform === "win32" ? "opencode.cmd" : "opencode";
}

function spawnOpenCode(
  binaryPath: string,
  args: string[],
  cwd?: string
): ChildProcessWithoutNullStreams {
  const needsCmdWrapper =
    process.platform === "win32" &&
    (binaryPath.toLowerCase().endsWith(".cmd") ||
      binaryPath.toLowerCase().endsWith(".bat") ||
      !path.isAbsolute(binaryPath));

  const command = needsCmdWrapper ? process.env.ComSpec || "cmd.exe" : binaryPath;
  const finalArgs = needsCmdWrapper ? ["/d", "/s", "/c", binaryPath, ...args] : args;

  return spawn(command, finalArgs, {
    cwd: cwd || process.cwd(),
    env: process.env,
    shell: false,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

function runOpenCodeQuickCommand(
  binaryPath: string,
  args: string[],
  timeoutMs = 20_000
): Promise<{ stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    const needsCmdWrapper =
      process.platform === "win32" &&
      (binaryPath.toLowerCase().endsWith(".cmd") ||
        binaryPath.toLowerCase().endsWith(".bat") ||
        !path.isAbsolute(binaryPath));

    const command = needsCmdWrapper
      ? process.env.ComSpec || "cmd.exe"
      : binaryPath;
    const finalArgs = needsCmdWrapper
      ? ["/d", "/s", "/c", binaryPath, ...args]
      : args;

    let child: ChildProcess;
    try {
      child = spawn(command, finalArgs, {
        cwd: process.cwd(),
        env: process.env,
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      reject(err);
      return;
    }

    let stdout = "";
    let stderr = "";
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(
        new Error(`opencode ${args[0] ?? ""} timed out after ${timeoutMs}ms`)
      );
    }, timeoutMs);

    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ stdout, stderr, code });
    });
  });
}

function scoreOpenCodeModel(modelId: string): number {
  const lower = modelId.toLowerCase();
  if (lower === "opencode/deepseek-v4.1-flash-free") return 130;
  if (lower === "opencode/muse-ember-1.1-free") return 128;
  if (lower.includes("deepseek") && lower.endsWith("-free")) return 120;
  if (lower.startsWith("opencode/")) return 110;
  if (lower.includes("deepseek")) return 95;
  if (lower.includes("muse")) return 94;
  if (lower.includes("claude") || lower.includes("sonnet")) return 85;
  if (lower.includes("gemini-3") || lower.includes("gemini-4")) return 82;
  if (lower.includes("gpt-5") || lower.includes("gpt-4o")) return 80;
  if (lower.includes("qwen3")) return 75;
  if (lower.startsWith("ollama/")) return 72;
  if (lower.startsWith("github-copilot/")) return 70;
  return 50;
}

export function formatOpenCodeLabel(modelId: string): string {
  return `OpenCode · ${modelId}`;
}

function formatDiscoveryResult(
  cached: CachedDiscoveryValue,
  query: string
): OpenCodeDiscoveryResult {
  const filtered = query
    ? cached.allModels.filter(
        (m) =>
          m.modelId.toLowerCase().includes(query) ||
          m.label.toLowerCase().includes(query)
      )
    : cached.allModels;

  return {
    installed: cached.installed,
    version: cached.version,
    binaryPath: cached.binaryPath,
    serviceUrl: cached.serviceUrl,
    models: filtered,
    totalModels: cached.allModels.length,
    error: cached.error,
  };
}

async function runLiveOpenCodeDiscovery(
  binaryPath: string
): Promise<CachedDiscoveryValue> {
  try {
    const versionRes = await runOpenCodeQuickCommand(
      binaryPath,
      ["--version"],
      8000
    ).catch(() => ({ stdout: "", stderr: "", code: 1 }));
    const serviceRes = await runOpenCodeQuickCommand(
      binaryPath,
      ["service", "status"],
      4000
    ).catch(() => ({ stdout: "", stderr: "", code: 1 }));
    const modelsRes = await runOpenCodeQuickCommand(
      binaryPath,
      ["models"],
      25_000
    );

    const versionLine =
      versionRes.stdout.trim().split(/\r?\n/)[0]?.trim() || null;
    const serviceMatch = serviceRes.stdout.match(/https?:\/\/[^\s]+/);
    const serviceUrl = serviceMatch ? serviceMatch[0] : null;

    if (modelsRes.code !== 0 && !modelsRes.stdout.trim()) {
      const combinedErr = (modelsRes.stderr || versionRes.stderr || "").trim();
      return {
        installed: Boolean(versionLine || fs.existsSync(binaryPath)),
        version: versionLine,
        binaryPath,
        serviceUrl,
        allModels: [],
        error:
          combinedErr ||
          "OpenCode CLI failed to list models. Run `opencode auth login` or `opencode models` in terminal.",
      };
    }

    const rawLines = modelsRes.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(
        (line) =>
          Boolean(line) &&
          line.includes("/") &&
          !line.startsWith("PlatformError")
      );

    const uniqueIds = Array.from(new Set(rawLines)).sort((a, b) => {
      const diff = scoreOpenCodeModel(b) - scoreOpenCodeModel(a);
      return diff !== 0 ? diff : a.localeCompare(b);
    });

    const allModels: AvailableModelOption[] = uniqueIds.map((modelId) => ({
      id: `opencode:${modelId}`,
      label: formatOpenCodeLabel(modelId),
      provider: "opencode",
      modelId,
    }));

    const value: CachedDiscoveryValue = {
      installed: true,
      version: versionLine,
      binaryPath,
      serviceUrl,
      allModels,
      error: null,
    };

    if (allModels.length > 0) {
      discoveryCache = {
        expiresAt: Date.now() + DISCOVERY_TTL_MS,
        value,
      };
      writeDiskCache(value);
    }

    return value;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const stale = readDiskCache(true);
    if (stale && stale.allModels.length > 0) {
      return { ...stale, error: null };
    }
    return {
      installed: path.isAbsolute(binaryPath) ? fs.existsSync(binaryPath) : false,
      version: null,
      binaryPath,
      serviceUrl: null,
      allModels: [],
      error: message,
    };
  }
}

export async function discoverOpenCodeModels(opts?: {
  query?: string;
  forceRefresh?: boolean;
  fastOnly?: boolean;
}): Promise<OpenCodeDiscoveryResult> {
  const query = opts?.query?.trim().toLowerCase() ?? "";
  const now = Date.now();

  if (!opts?.forceRefresh) {
    if (discoveryCache && discoveryCache.expiresAt > now) {
      return formatDiscoveryResult(discoveryCache.value, query);
    }
    const disk = readDiskCache(false);
    if (disk && disk.allModels.length > 0) {
      discoveryCache = { expiresAt: now + DISCOVERY_TTL_MS, value: disk };
      return formatDiscoveryResult(disk, query);
    }
  }

  const binaryPath = resolveOpenCodeBinary();
  if (!binaryPath) {
    return {
      installed: false,
      version: null,
      binaryPath: null,
      serviceUrl: null,
      models: [],
      totalModels: 0,
      error: "OpenCode CLI binary was not found on this machine.",
    };
  }

  if (!discoveryInFlight || opts?.forceRefresh) {
    const promise = runLiveOpenCodeDiscovery(binaryPath).finally(() => {
      if (discoveryInFlight === promise) {
        discoveryInFlight = null;
      }
    });
    discoveryInFlight = promise;
  }

  if (opts?.fastOnly) {
    const stale = readDiskCache(true);
    if (stale && stale.allModels.length > 0) {
      return formatDiscoveryResult(stale, query);
    }
    const quick = await Promise.race([
      discoveryInFlight,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
    ]);
    if (quick) {
      return formatDiscoveryResult(quick, query);
    }
    return {
      installed: path.isAbsolute(binaryPath) ? fs.existsSync(binaryPath) : true,
      version: null,
      binaryPath,
      serviceUrl: null,
      models: [],
      totalModels: 0,
      error: null,
    };
  }

  const resolved = await discoveryInFlight;
  return formatDiscoveryResult(resolved, query);
}

function serializePromptForOpenCode(
  prompt: LanguageModelV4Prompt,
  tools?: LanguageModelV4CallOptions["tools"]
): string {
  const sections: string[] = [];

  for (const msg of prompt) {
    if (msg.role === "system") {
      sections.push(`[SYSTEM INSTRUCTIONS]\n${msg.content}`);
    } else if (msg.role === "user") {
      const parts = msg.content
        .map((p) => {
          if (p.type === "text") return p.text;
          if (p.type === "file") return `[Attached file: ${p.filename || p.mediaType}]`;
          return "";
        })
        .filter(Boolean)
        .join("\n");
      if (parts) sections.push(`[STUDENT]\n${parts}`);
    } else if (msg.role === "assistant") {
      const parts = msg.content
        .map((p) => {
          if (p.type === "text") return p.text;
          if (p.type === "tool-call") {
            return `[Tool Call: ${p.toolName} ${JSON.stringify(p.input)}]`;
          }
          return "";
        })
        .filter(Boolean)
        .join("\n");
      if (parts) sections.push(`[ASSISTANT]\n${parts}`);
    } else if (msg.role === "tool") {
      const parts = msg.content
        .map((p) => {
          if (p.type === "tool-result") {
            return `[Tool Result (${p.toolName}): ${JSON.stringify(p.output)}]`;
          }
          return "";
        })
        .filter(Boolean)
        .join("\n");
      if (parts) sections.push(parts);
    }
  }

  const functionTools = (tools ?? []).filter(
    (t): t is LanguageModelV4FunctionTool => t.type === "function"
  );

  if (functionTools.length > 0) {
    const toolGuide = functionTools
      .map(
        (t) =>
          `- ${t.name}: ${t.description ?? ""} | input JSON schema: ${JSON.stringify(t.inputSchema)}`
      )
      .join("\n");

    sections.push(
      [
        "[STUDY AGENT TOOL BRIDGE]",
        "Reply directly to the student in clean Markdown + LaTeX.",
        "If the student explicitly asks you to create a study plan, start/pause the Pomodoro timer, generate flashcards, grade an assignment, or generate a Cram Sheet, you MAY emit a single JSON block fenced as ```study_tool_call on its own lines with exact shape:",
        '```study_tool_call\n{"toolName":"<name>","input":{...}}\n```',
        "Available Study Agent tools:",
        toolGuide,
      ].join("\n")
    );
  }

  sections.push(
    "Respond directly to the latest [STUDENT] message following the [SYSTEM INSTRUCTIONS]. Do not run unrelated shell commands unless explicitly asked."
  );

  return sections.join("\n\n");
}

function extractStudyToolCalls(fullText: string): {
  cleanText: string;
  toolCalls: Array<{ toolName: string; input: string }>;
} {
  const regex = /```study_tool_call\s*([\s\S]*?)```/g;
  const toolCalls: Array<{ toolName: string; input: string }> = [];
  const cleanText = fullText
    .replace(regex, (_, rawJson: string) => {
      try {
        const parsed = JSON.parse(rawJson.trim()) as {
          toolName?: string;
          input?: unknown;
        };
        if (parsed.toolName && parsed.input !== undefined) {
          toolCalls.push({
            toolName: parsed.toolName,
            input: JSON.stringify(parsed.input),
          });
        }
      } catch {
        // ignore malformed block
      }
      return "";
    })
    .trim();

  return { cleanText, toolCalls };
}

function emptyUsage(): LanguageModelV4Usage {
  return {
    inputTokens: {
      total: undefined,
      noCache: undefined,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: undefined,
      text: undefined,
      reasoning: undefined,
    },
  };
}

export async function* streamOpenCodeAgentTask(params: {
  modelId: string;
  prompt: string;
  sessionId?: string;
  agent?: string;
  cwd?: string;
  signal?: AbortSignal;
}): AsyncGenerator<OpenCodeAgentRunEvent> {
  const binaryPath = resolveOpenCodeBinary();
  if (!binaryPath) {
    yield {
      kind: "error",
      error: "OpenCode CLI is not installed or could not be located on PATH.",
    };
    return;
  }

  const cleanModel = params.modelId.trim();
  if (!cleanModel) {
    yield { kind: "error", error: "No OpenCode model ID provided." };
    return;
  }

  const args = ["run", "--format", "json", "--auto", "-m", cleanModel];
  if (params.sessionId?.trim()) {
    args.push("-s", params.sessionId.trim());
  }
  if (params.agent?.trim()) {
    args.push("--agent", params.agent.trim());
  }

  const child = spawnOpenCode(binaryPath, args, params.cwd);
  let aborted = false;
  const onAbort = () => {
    aborted = true;
    child.kill();
  };
  if (params.signal) {
    if (params.signal.aborted) {
      onAbort();
      return;
    }
    params.signal.addEventListener("abort", onAbort, { once: true });
  }

  const queue: Array<OpenCodeAgentRunEvent | { __eof: true }> = [];
  let notify: (() => void) | null = null;
  const push = (item: OpenCodeAgentRunEvent | { __eof: true }) => {
    queue.push(item);
    if (notify) {
      const fn = notify;
      notify = null;
      fn();
    }
  };

  let stdoutBuffer = "";
  let stderrBuffer = "";
  let activeSessionId = params.sessionId;
  const seenTextByPart = new Map<string, string>();
  const seenReasoningByPart = new Map<string, string>();

  yield { kind: "start", sessionId: activeSessionId };

  child.stdin.write(params.prompt);
  child.stdin.end();

  const processLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) return;

    let ev: OpenCodeJsonEvent;
    try {
      ev = JSON.parse(trimmed) as OpenCodeJsonEvent;
    } catch {
      return;
    }

    if (ev.sessionID) {
      activeSessionId = ev.sessionID;
    }

    if (ev.type === "error") {
      const msg =
        typeof ev.error === "string"
          ? ev.error
          : JSON.stringify(ev.error ?? "OpenCode execution error");
      push({ kind: "error", sessionId: activeSessionId, error: msg });
      return;
    }

    if (ev.type === "step_start") {
      push({ kind: "step", sessionId: activeSessionId });
      return;
    }

    if (ev.type === "text" && ev.part?.text !== undefined) {
      const partId = ev.part.id || "default-text";
      const prev = seenTextByPart.get(partId) ?? "";
      const full = ev.part.text;
      const delta = full.startsWith(prev) ? full.slice(prev.length) : full;
      seenTextByPart.set(partId, full);
      if (delta) {
        push({
          kind: "text",
          sessionId: activeSessionId,
          text: full,
          delta,
        });
      }
      return;
    }

    if (ev.type === "reasoning" && ev.part?.text !== undefined) {
      const partId = ev.part.id || "default-reasoning";
      const prev = seenReasoningByPart.get(partId) ?? "";
      const full = ev.part.text;
      const delta = full.startsWith(prev) ? full.slice(prev.length) : full;
      seenReasoningByPart.set(partId, full);
      if (delta) {
        push({
          kind: "reasoning",
          sessionId: activeSessionId,
          text: full,
          delta,
        });
      }
      return;
    }

    if (ev.type === "tool_use" && ev.part) {
      push({
        kind: "tool",
        sessionId: activeSessionId,
        toolName: ev.part.tool || "tool",
        toolStatus: ev.part.state?.status || "running",
        toolTitle: ev.part.state?.title,
      });
      return;
    }

    if (ev.type === "step_finish") {
      if (ev.part?.reason === "stop") {
        push({
          kind: "done",
          sessionId: activeSessionId,
          tokens: ev.part.tokens
            ? {
                input: ev.part.tokens.input,
                output: ev.part.tokens.output,
                reasoning: ev.part.tokens.reasoning,
              }
            : undefined,
        });
      }
    }
  };

  child.stdout.on("data", (chunk: Buffer) => {
    stdoutBuffer += chunk.toString("utf8");
    let nlIdx = stdoutBuffer.indexOf("\n");
    while (nlIdx !== -1) {
      const line = stdoutBuffer.slice(0, nlIdx);
      stdoutBuffer = stdoutBuffer.slice(nlIdx + 1);
      processLine(line);
      nlIdx = stdoutBuffer.indexOf("\n");
    }
  });

  child.stderr.on("data", (chunk: Buffer) => {
    stderrBuffer += chunk.toString("utf8");
  });

  child.on("error", (err) => {
    push({ kind: "error", error: err.message });
    push({ __eof: true });
  });

  child.on("close", (code) => {
    if (stdoutBuffer.trim()) {
      processLine(stdoutBuffer);
      stdoutBuffer = "";
    }
    if (!aborted && code !== 0 && seenTextByPart.size === 0) {
      push({
        kind: "error",
        sessionId: activeSessionId,
        error:
          stderrBuffer.trim() ||
          `OpenCode exited with code ${code ?? "unknown"}.`,
      });
    }
    push({ __eof: true });
  });

  try {
    while (true) {
      if (queue.length === 0) {
        await new Promise<void>((resolve) => {
          notify = resolve;
        });
      }
      const next = queue.shift();
      if (!next) continue;
      if ("__eof" in next) break;
      yield next;
    }
  } finally {
    params.signal?.removeEventListener("abort", onAbort);
    if (!child.killed) {
      child.kill();
    }
  }
}

export function createOpenCodeLanguageModel(
  modelId: string
): LanguageModelV4 | null {
  const cleanModelId = modelId.trim();
  if (!cleanModelId) return null;

  return {
    specificationVersion: "v4",
    provider: "opencode",
    modelId: cleanModelId,
    supportedUrls: {},

    async doGenerate(
      options: LanguageModelV4CallOptions
    ): Promise<LanguageModelV4GenerateResult> {
      const promptText = serializePromptForOpenCode(
        options.prompt,
        options.tools
      );
      let fullText = "";
      let reasoningText = "";
      let usage = emptyUsage();

      for await (const ev of streamOpenCodeAgentTask({
        modelId: cleanModelId,
        prompt: promptText,
        signal: options.abortSignal,
      })) {
        if (ev.kind === "error") {
          throw new Error(ev.error || "OpenCode generation failed.");
        }
        if (ev.kind === "text" && ev.delta) {
          fullText += ev.delta;
        }
        if (ev.kind === "reasoning" && ev.delta) {
          reasoningText += ev.delta;
        }
        if (ev.kind === "done" && ev.tokens) {
          usage = {
            inputTokens: {
              total: ev.tokens.input,
              noCache: ev.tokens.input,
              cacheRead: undefined,
              cacheWrite: undefined,
            },
            outputTokens: {
              total: ev.tokens.output,
              text: ev.tokens.output,
              reasoning: ev.tokens.reasoning,
            },
          };
        }
      }

      const { cleanText, toolCalls } = extractStudyToolCalls(fullText);
      const content: LanguageModelV4Content[] = [];

      if (reasoningText.trim()) {
        content.push({ type: "reasoning", text: reasoningText.trim() });
      }
      if (cleanText) {
        content.push({ type: "text", text: cleanText });
      }
      for (let i = 0; i < toolCalls.length; i += 1) {
        content.push({
          type: "tool-call",
          toolCallId: `opencode_call_${Date.now()}_${i}`,
          toolName: toolCalls[i].toolName,
          input: toolCalls[i].input,
        });
      }

      const finishReason: LanguageModelV4FinishReason = {
        unified: toolCalls.length > 0 ? "tool-calls" : "stop",
        raw: toolCalls.length > 0 ? "tool_calls" : "stop",
      };

      return {
        content,
        finishReason,
        usage,
        warnings: [],
      };
    },

    async doStream(
      options: LanguageModelV4CallOptions
    ): Promise<LanguageModelV4StreamResult> {
      const promptText = serializePromptForOpenCode(
        options.prompt,
        options.tools
      );
      const hasTools = Boolean(options.tools && options.tools.length > 0);
      const abortController = new AbortController();

      if (options.abortSignal) {
        options.abortSignal.addEventListener(
          "abort",
          () => abortController.abort(),
          { once: true }
        );
      }

      const stream = new ReadableStream<LanguageModelV4StreamPart>({
        async start(controller) {
          controller.enqueue({ type: "stream-start", warnings: [] });
          const textId = `opencode-txt-${Date.now()}`;
          const reasoningId = `opencode-rsn-${Date.now()}`;
          let startedText = false;
          let startedReasoning = false;
          let rawAccumulated = "";
          let bufferingToolBlock = false;
          let usage = emptyUsage();
          let emittedToolCalls = 0;

          try {
            for await (const ev of streamOpenCodeAgentTask({
              modelId: cleanModelId,
              prompt: promptText,
              signal: abortController.signal,
            })) {
              if (ev.kind === "error") {
                throw new Error(ev.error || "OpenCode stream failed.");
              }
              if (ev.kind === "reasoning" && ev.delta) {
                if (!startedReasoning) {
                  startedReasoning = true;
                  controller.enqueue({
                    type: "reasoning-start",
                    id: reasoningId,
                  });
                }
                controller.enqueue({
                  type: "reasoning-delta",
                  id: reasoningId,
                  delta: ev.delta,
                });
              }
              if (ev.kind === "text" && ev.delta) {
                rawAccumulated += ev.delta;
                if (hasTools && rawAccumulated.includes("```study_tool_call")) {
                  bufferingToolBlock = true;
                } else if (!bufferingToolBlock) {
                  if (!startedText) {
                    startedText = true;
                    controller.enqueue({ type: "text-start", id: textId });
                  }
                  controller.enqueue({
                    type: "text-delta",
                    id: textId,
                    delta: ev.delta,
                  });
                }
              }
              if (ev.kind === "done" && ev.tokens) {
                usage = {
                  inputTokens: {
                    total: ev.tokens.input,
                    noCache: ev.tokens.input,
                    cacheRead: undefined,
                    cacheWrite: undefined,
                  },
                  outputTokens: {
                    total: ev.tokens.output,
                    text: ev.tokens.output,
                    reasoning: ev.tokens.reasoning,
                  },
                };
              }
            }

            if (bufferingToolBlock) {
              const { cleanText, toolCalls } =
                extractStudyToolCalls(rawAccumulated);
              if (cleanText && !startedText) {
                startedText = true;
                controller.enqueue({ type: "text-start", id: textId });
                controller.enqueue({
                  type: "text-delta",
                  id: textId,
                  delta: cleanText,
                });
              }
              for (let i = 0; i < toolCalls.length; i += 1) {
                emittedToolCalls += 1;
                const callId = `opencode_call_${Date.now()}_${i}`;
                controller.enqueue({
                  type: "tool-call",
                  toolCallId: callId,
                  toolName: toolCalls[i].toolName,
                  input: toolCalls[i].input,
                });
              }
            }

            if (startedReasoning) {
              controller.enqueue({ type: "reasoning-end", id: reasoningId });
            }
            if (startedText) {
              controller.enqueue({ type: "text-end", id: textId });
            }

            controller.enqueue({
              type: "finish",
              usage,
              finishReason: {
                unified: emittedToolCalls > 0 ? "tool-calls" : "stop",
                raw: emittedToolCalls > 0 ? "tool_calls" : "stop",
              },
            });
            controller.close();
          } catch (err) {
            controller.enqueue({ type: "error", error: err });
            controller.close();
          }
        },
        cancel() {
          abortController.abort();
        },
      });

      return { stream };
    },
  };
}
