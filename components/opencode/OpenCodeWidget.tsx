"use client";

import {
  Check,
  Copy,
  Cpu,
  Link2,
  Loader2,
  MessageSquarePlus,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Terminal,
  Wrench,
  X,
} from "lucide-react";
import { FormEvent, useMemo, useRef, useState } from "react";
import type { OpenCodeAgentRunEvent } from "@/lib/ai/opencode";
import { haptic } from "@/lib/haptics";
import { useStudyStore } from "@/lib/store/useStudyStore";

interface OpenCodeWidgetProps {
  onSendOutputToChat?: (prompt: string, output: string, modelId: string) => void;
}

function formatShortModelName(modelId: string): string {
  const leaf = modelId.includes("/") ? modelId.split("/").slice(1).join("/") : modelId;
  return leaf
    .replace(/-free$/i, " Free")
    .replace(/^deepseek-/i, "DeepSeek ")
    .replace(/^muse-/i, "Muse ");
}

export function OpenCodeWidget({ onSendOutputToChat }: OpenCodeWidgetProps) {
  const {
    selectedModel,
    opencodeInstalled,
    opencodeVersion,
    opencodeServiceUrl,
    opencodeModels,
    opencodeConnectedIds,
    opencodeSelectedModelId,
    opencodeLoading,
    opencodeError,
    fetchOpenCodeModels,
    connectOpenCodeModel,
    disconnectOpenCodeModel,
    setOpenCodeSelectedModel,
  } = useStudyStore();

  const [pickerOpen, setPickerOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [taskPrompt, setTaskPrompt] = useState("");
  const [taskOutput, setTaskOutput] = useState("");
  const [taskReasoning, setTaskReasoning] = useState("");
  const [taskTools, setTaskTools] = useState<string[]>([]);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [taskSessionId, setTaskSessionId] = useState<string | null>(null);
  const [taskTokens, setTaskTokens] = useState<{
    input?: number;
    output?: number;
  } | null>(null);
  const [isRunningTask, setIsRunningTask] = useState(false);
  const [copiedOutput, setCopiedOutput] = useState(false);
  const [lastTaskPrompt, setLastTaskPrompt] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  const activeChatIsOpenCode =
    opencodeSelectedModelId &&
    selectedModel === `opencode:${opencodeSelectedModelId}`;

  const quickPresets = useMemo(() => {
    const deepseek = opencodeModels.find((m) =>
      m.modelId.toLowerCase().includes("deepseek")
    );
    const muse = opencodeModels.find((m) =>
      m.modelId.toLowerCase().includes("muse")
    );
    return [deepseek, muse].filter(
      (item): item is NonNullable<typeof item> =>
        Boolean(item) && !opencodeConnectedIds.includes(item!.modelId)
    );
  }, [opencodeModels, opencodeConnectedIds]);

  const filteredPickerModels = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = q
      ? opencodeModels.filter((m) => m.modelId.toLowerCase().includes(q))
      : opencodeModels;
    return list.slice(0, 60);
  }, [opencodeModels, searchTerm]);

  async function handleRunAgentTask(e: FormEvent) {
    e.preventDefault();
    const cleanPrompt = taskPrompt.trim();
    const activeModel =
      opencodeSelectedModelId || opencodeModels[0]?.modelId || "";

    if (!cleanPrompt || !activeModel || isRunningTask) return;

    haptic.press();
    setIsRunningTask(true);
    setTaskError(null);
    setTaskOutput("");
    setTaskReasoning("");
    setTaskTools([]);
    setTaskTokens(null);
    setLastTaskPrompt(cleanPrompt);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/opencode/task", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          modelId: activeModel,
          prompt: cleanPrompt,
          sessionId: taskSessionId ?? undefined,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          errPayload.error || `OpenCode task failed (HTTP ${res.status}).`
        );
      }

      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error("Empty response stream from OpenCode runner.");
      }

      const decoder = new TextDecoder();
      let buffer = "";
      let accumulatedText = "";
      let accumulatedReasoning = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let nlIdx = buffer.indexOf("\n");
        while (nlIdx !== -1) {
          const line = buffer.slice(0, nlIdx).trim();
          buffer = buffer.slice(nlIdx + 1);
          nlIdx = buffer.indexOf("\n");

          if (!line) continue;
          let ev: OpenCodeAgentRunEvent;
          try {
            ev = JSON.parse(line) as OpenCodeAgentRunEvent;
          } catch {
            continue;
          }

          if (ev.sessionId) {
            setTaskSessionId(ev.sessionId);
          }
          if (ev.kind === "text" && ev.delta) {
            accumulatedText += ev.delta;
            setTaskOutput(accumulatedText);
          } else if (ev.kind === "reasoning" && ev.delta) {
            accumulatedReasoning += ev.delta;
            setTaskReasoning(accumulatedReasoning);
          } else if (ev.kind === "tool" && ev.toolName) {
            const label = ev.toolTitle
              ? `${ev.toolName}: ${ev.toolTitle}`
              : ev.toolName;
            setTaskTools((prev) =>
              prev.includes(label) ? prev : [...prev.slice(-4), label]
            );
          } else if (ev.kind === "done" && ev.tokens) {
            setTaskTokens({
              input: ev.tokens.input,
              output: ev.tokens.output,
            });
          } else if (ev.kind === "error" && ev.error) {
            setTaskError(ev.error);
          }
        }
      }

      haptic.success();
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        haptic.error();
        setTaskError(
          err instanceof Error ? err.message : "Failed to run OpenCode agent task."
        );
      }
    } finally {
      abortRef.current = null;
      setIsRunningTask(false);
    }
  }

  function handleCancelTask() {
    abortRef.current?.abort();
    setIsRunningTask(false);
  }

  async function handleCopyOutput() {
    if (!taskOutput.trim()) return;
    try {
      await navigator.clipboard.writeText(taskOutput);
      setCopiedOutput(true);
      haptic.tap();
      setTimeout(() => setCopiedOutput(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <section
      aria-label="OpenCode Agent Models"
      className="brutal-card bg-white p-3.5 space-y-3"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="h-6 w-6 rounded-lg bg-[#EEF5E9] text-[#4D6943] inline-flex items-center justify-center shrink-0">
            <Terminal className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <h3 className="font-display font-bold text-xs tracking-tight text-[#1B251A] truncate">
              OpenCode Models
            </h3>
            <p className="font-mono text-[9px] text-[#8D938C] truncate">
              {opencodeServiceUrl
                ? `Daemon ${opencodeServiceUrl.replace(/^https?:\/\//, "")}`
                : "DeepSeek · Muse · Local Agent"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
              opencodeInstalled && opencodeModels.length > 0
                ? "bg-[#EEF5E9] text-[#5E7257]"
                : "bg-[#F2F2F2] text-[#8B908C]"
            }`}
            title={
              opencodeVersion
                ? `Installed OpenCode ${opencodeVersion} (${opencodeModels.length} models)`
                : "OpenCode CLI status"
            }
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                opencodeInstalled && opencodeModels.length > 0
                  ? "bg-[#7E9775]"
                  : "bg-[#A5ADA2]"
              }`}
            />
            {opencodeInstalled
              ? `${opencodeVersion ? opencodeVersion.replace(/^opencode\s+/i, "") : "READY"}`
              : "OFFLINE"}
          </span>

          <button
            type="button"
            aria-label="Refresh OpenCode models"
            onClick={() => {
              haptic.tap();
              void fetchOpenCodeModels({ refresh: true });
            }}
            disabled={opencodeLoading}
            className="rounded-md border border-[#DFE5DA] bg-[#FEFEFE] hover:bg-[#F5F9F2] p-1 text-[#7B857C] hover:text-[#1B251A] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3 w-3 ${opencodeLoading ? "animate-spin" : ""}`}
            />
          </button>
        </div>
      </div>

      {/* Error Notice */}
      {opencodeError ? (
        <div className="rounded-lg border border-[#4D6943]/20 bg-[#E9F3E4]/70 px-2.5 py-1.5 font-mono text-[10px] text-[#4D6943]">
          {opencodeError}
        </div>
      ) : null}

      {/* Connected Models Chips */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wide text-[#5E6A60]">
            Connected ({opencodeConnectedIds.length})
          </span>
          <button
            type="button"
            onClick={() => {
              haptic.tap();
              setPickerOpen((prev) => !prev);
            }}
            className="inline-flex items-center gap-1 rounded-md border border-[#E0E5DD] bg-[#FEFEFE] hover:bg-[#EEF5E9] hover:text-[#4D6943] px-2 py-0.5 font-mono text-[10px] font-medium text-[#3C473C] cursor-pointer transition-colors"
          >
            <Plus className="h-3 w-3" />
            {pickerOpen ? "Close" : `Connect (${opencodeModels.length})`}
          </button>
        </div>

        {opencodeConnectedIds.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#DFE5DA] bg-[#F5F9F2] px-2.5 py-2 text-[11px] text-[#667263]">
            No OpenCode models pinned yet. Click{" "}
            <span className="font-semibold text-[#4D6943]">Connect</span> above to add DeepSeek, Muse, or any local OpenCode model.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {opencodeConnectedIds.map((modelId) => {
              const isSelectedInWidget = opencodeSelectedModelId === modelId;
              const isSelectedInChat = selectedModel === `opencode:${modelId}`;
              return (
                <div
                  key={modelId}
                  className={`group inline-flex items-center gap-1 rounded-lg border pl-2 pr-1 py-1 text-[11px] font-medium transition-colors ${
                    isSelectedInChat
                      ? "border-[#4C6646] bg-[#4C6646] text-[#F5FBF2]"
                      : isSelectedInWidget
                        ? "border-[#7E9775] bg-[#7E9775] text-[#F5FBF2]"
                        : "border-[#DFE5DA] bg-[#E9F3E5] text-[#4B5948] hover:bg-[#E2EEDD]"
                  }`}
                >
                  <button
                    type="button"
                    title={`${modelId} — Click to activate for AI agent tasks`}
                    onClick={() => setOpenCodeSelectedModel(modelId, true)}
                    className="inline-flex items-center gap-1 cursor-pointer text-left"
                  >
                    <Cpu className="h-3 w-3 shrink-0 opacity-80" />
                    <span className="truncate max-w-[140px]">
                      {formatShortModelName(modelId)}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Disconnect ${modelId}`}
                    onClick={() => disconnectOpenCodeModel(modelId)}
                    className={`rounded p-0.5 cursor-pointer opacity-70 hover:opacity-100 ${
                      isSelectedInChat || isSelectedInWidget
                        ? "hover:bg-white/15 text-white"
                        : "hover:bg-black/5 text-[#667263]"
                    }`}
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Quick Preset Pills if not already pinned */}
        {quickPresets.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1 pt-0.5">
            <span className="font-mono text-[9px] text-[#667263]">Quick add:</span>
            {quickPresets.map((preset) => (
              <button
                key={preset.modelId}
                type="button"
                onClick={() => connectOpenCodeModel(preset.modelId, true)}
                className="inline-flex items-center gap-1 rounded border border-[#DFE5DA] bg-white hover:bg-[#E9F3E4] px-1.5 py-0.5 font-mono text-[9px] font-medium text-[#4D6943] cursor-pointer"
              >
                <Plus className="h-2.5 w-2.5" />
                {formatShortModelName(preset.modelId)}
              </button>
            ))}
          </div>
        ) : null}

        {/* Active Chat Routing Strip */}
        {opencodeSelectedModelId ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E1E7DD] bg-[#F6FAF3] px-2.5 py-1.5">
            <div className="min-w-0">
              <div className="font-mono text-[9px] uppercase text-[#7F897F]">
                Agent Chat Route
              </div>
              <div className="font-mono text-[10px] font-semibold text-[#3E483D] truncate">
                {opencodeSelectedModelId}
              </div>
            </div>
            {activeChatIsOpenCode ? (
              <span className="shrink-0 inline-flex items-center gap-1 rounded-md bg-[#E4EFDF] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#4D6943]">
                <Check className="h-3 w-3" />
                Active
              </span>
            ) : (
              <button
                type="button"
                onClick={() =>
                  setOpenCodeSelectedModel(opencodeSelectedModelId, true)
                }
                className="shrink-0 rounded-md bg-[#4D6943] hover:bg-[#405A37] text-white px-2 py-0.5 font-mono text-[10px] font-medium cursor-pointer"
              >
                Use in Chat
              </button>
            )}
          </div>
        ) : null}
      </div>

      {/* Expandable System OpenCode Model Browser */}
      {pickerOpen ? (
        <div className="rounded-xl border border-[#DFE5DA] bg-[#F5F9F2] p-2.5 space-y-2">
          <div className="relative">
            <Search className="h-3 w-3 text-[#667263] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter models (deepseek, muse, claude, qwen...)"
              className="brutal-input w-full bg-white pl-7 pr-2 py-1 text-[11px] font-mono"
            />
          </div>

          <div className="max-h-40 overflow-y-auto space-y-1 pr-0.5">
            {filteredPickerModels.length === 0 ? (
              <p className="py-2 text-center font-mono text-[10px] text-[#667263]">
                {opencodeLoading
                  ? "Discovering system OpenCode models..."
                  : "No matching OpenCode models found."}
              </p>
            ) : (
              filteredPickerModels.map((item) => {
                const connected = opencodeConnectedIds.includes(item.modelId);
                return (
                  <button
                    key={item.modelId}
                    type="button"
                    onClick={() => {
                      connectOpenCodeModel(item.modelId, true);
                      setPickerOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-left font-mono text-[10px] cursor-pointer transition-colors ${
                      connected
                        ? "bg-[#E9F3E4] text-[#4D6943] font-semibold"
                        : "bg-white hover:bg-[#E9F3E4]/50 text-[#1B251A] border border-[#DFE5DA]"
                    }`}
                  >
                    <span className="truncate">{item.modelId}</span>
                    <span className="shrink-0 text-[9px] uppercase">
                      {connected ? "Pinned" : "+ Connect"}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      ) : null}

      {/* Direct OpenCode AI Agent Task Runner */}
      <form
        onSubmit={(e) => void handleRunAgentTask(e)}
        className="pt-2 border-t border-[#E5E9E2] space-y-2"
      >
        <div className="flex items-center justify-between gap-1">
          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-wide text-[#5A655B]">
            <Link2 className="h-3 w-3 text-[#5A655B]" />
            OpenCode Agent Task
          </span>
          {taskSessionId ? (
            <button
              type="button"
              onClick={() => {
                haptic.tap();
                setTaskSessionId(null);
                setTaskOutput("");
                setTaskReasoning("");
                setTaskTools([]);
                setTaskTokens(null);
                setTaskError(null);
              }}
              title={`Reset session ${taskSessionId}`}
              className="inline-flex items-center gap-1 font-mono text-[9px] text-[#4D6943] hover:underline cursor-pointer"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              New Session
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={taskPrompt}
            onChange={(e) => setTaskPrompt(e.target.value)}
            placeholder={
              opencodeSelectedModelId
                ? `Run agent task on ${formatShortModelName(opencodeSelectedModelId)}...`
                : "Connect DeepSeek or Muse above..."
            }
            disabled={!opencodeSelectedModelId || isRunningTask}
            className="brutal-input flex-1 min-w-0 bg-white px-2.5 py-1.5 text-[11px] text-[#364137] placeholder:text-[#A1AAA1]"
          />
          {isRunningTask ? (
            <button
              type="button"
              onClick={handleCancelTask}
              className="shrink-0 brutal-btn cursor-pointer bg-[#1B251A] text-white px-2.5 py-1.5 text-[11px] inline-flex items-center gap-1"
            >
              <Loader2 className="h-3 w-3 animate-spin" />
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!taskPrompt.trim() || !opencodeSelectedModelId}
              className="shrink-0 brutal-btn cursor-pointer bg-[#4D6943] hover:bg-[#405A37] text-[#F5FBF2] border-[#4D6943] px-2.5 py-1.5 text-[11px] inline-flex items-center gap-1 disabled:opacity-60"
            >
              <Play className="h-3 w-3" />
              Run
            </button>
          )}
        </div>

        {taskTools.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {taskTools.map((tool) => (
              <span
                key={tool}
                className="inline-flex items-center gap-1 rounded bg-[#E9F3E4] px-1.5 py-0.5 font-mono text-[9px] text-[#4D6943]"
              >
                <Wrench className="h-2.5 w-2.5" />
                {tool}
              </span>
            ))}
          </div>
        ) : null}

        {taskError ? (
          <div className="rounded-lg border border-[#4D6943]/25 bg-[#E9F3E4] px-2.5 py-1.5 font-mono text-[10px] text-[#4D6943]">
            {taskError}
          </div>
        ) : null}

        {taskOutput || taskReasoning ? (
          <div className="rounded-xl border border-[#DFE5DA] bg-[#F5F9F2] p-2.5 space-y-2">
            {taskReasoning ? (
              <details className="text-[10px] text-[#667263]">
                <summary className="cursor-pointer font-mono uppercase text-[9px] font-semibold">
                  Agent Reasoning
                </summary>
                <p className="mt-1 whitespace-pre-wrap font-mono text-[10px]">
                  {taskReasoning}
                </p>
              </details>
            ) : null}

            {taskOutput ? (
              <div className="max-h-40 overflow-y-auto whitespace-pre-wrap text-[11px] leading-relaxed text-[#1B251A]">
                {taskOutput}
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#DFE5DA]">
              <span className="font-mono text-[9px] text-[#667263] truncate">
                {taskTokens
                  ? `${taskTokens.input ?? 0} in · ${taskTokens.output ?? 0} out`
                  : isRunningTask
                    ? "Streaming from OpenCode..."
                    : "Completed"}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyOutput()}
                  className="inline-flex items-center gap-1 rounded border border-[#DFE5DA] bg-white hover:bg-[#F5F9F2] px-1.5 py-0.5 font-mono text-[9px] text-[#1B251A] cursor-pointer"
                >
                  {copiedOutput ? (
                    <Check className="h-2.5 w-2.5 text-[#4D6943]" />
                  ) : (
                    <Copy className="h-2.5 w-2.5" />
                  )}
                  {copiedOutput ? "Copied" : "Copy"}
                </button>
                {onSendOutputToChat && taskOutput.trim() ? (
                  <button
                    type="button"
                    onClick={() => {
                      haptic.tap();
                      onSendOutputToChat(
                        lastTaskPrompt,
                        taskOutput.trim(),
                        opencodeSelectedModelId
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded bg-[#4D6943] hover:bg-[#405A37] text-white px-2 py-0.5 font-mono text-[9px] font-medium cursor-pointer"
                  >
                    <MessageSquarePlus className="h-2.5 w-2.5" />
                    To Chat
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </form>
    </section>
  );
}
