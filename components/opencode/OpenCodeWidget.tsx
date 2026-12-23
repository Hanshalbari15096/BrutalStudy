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
      className="rounded-[20px] bg-white border border-[#E4E9DF] p-4 space-y-3 shadow-[0_1px_2px_rgba(33,38,30,0.03),0_10px_28px_-18px_rgba(33,38,30,0.12)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#ECEFE9]">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="h-8 w-8 rounded-xl bg-[#EFF4EA] border border-[#D4E0CC] text-[#354B2F] font-mono text-xs font-bold inline-flex items-center justify-center shrink-0">
            &gt;_
          </span>
          <div className="min-w-0">
            <h3 className="text-xs font-semibold tracking-tight text-[#1C221A] truncate">
              OpenCode Models
            </h3>
            <p className="flex items-center gap-1.5 font-mono text-[9.5px] text-[#647060] truncate">
              <span
                className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                  opencodeInstalled && opencodeModels.length > 0
                    ? "bg-[#4A6143] breathe-dot"
                    : "bg-[#A5ADA2]"
                }`}
              />
              {opencodeServiceUrl
                ? `Daemon ${opencodeServiceUrl.replace(/^https?:\/\//, "")}`
                : opencodeInstalled
                  ? `v${(opencodeVersion ?? "ready").replace(/^opencode\s+/i, "")}`
                  : "Offline"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              haptic.tap();
              setPickerOpen((prev) => !prev);
            }}
            className="cursor-pointer rounded-full border border-[#DCE4D5] bg-[#FAFBF7] hover:bg-[#EFF4EA] px-2.5 py-1 text-[10.5px] font-medium text-[#2C3629] transition"
          >
            {pickerOpen ? "Close" : `+ Browse ${opencodeModels.length}`}
          </button>

          <button
            type="button"
            aria-label="Refresh OpenCode models"
            onClick={() => {
              haptic.tap();
              void fetchOpenCodeModels({ refresh: true });
            }}
            disabled={opencodeLoading}
            className="rounded-full border border-[#DCE4D5] bg-[#FAFBF7] hover:bg-[#EFF4EA] p-1 text-[#647060] hover:text-[#1C221A] cursor-pointer disabled:opacity-50"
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

      {/* Connected Models Patchbay Rows */}
      <div className="space-y-1.5">
        {opencodeConnectedIds.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#D6E0CF] bg-[#FAFBF7] px-3 py-2.5 text-[11px] text-[#647060]">
            No OpenCode models pinned yet. Click{" "}
            <span className="font-semibold text-[#4A6143]">+ Browse</span> above to add DeepSeek, Muse, or local models.
          </p>
        ) : (
          <div className="divide-y divide-[#F0F3ED]">
            {opencodeConnectedIds.map((modelId) => {
              const isActive =
                opencodeSelectedModelId === modelId ||
                selectedModel === `opencode:${modelId}`;
              const isFree = modelId.toLowerCase().includes("free");
              return (
                <div
                  key={modelId}
                  className="py-1.5 flex items-center justify-between gap-2 group"
                >
                  <button
                    type="button"
                    title={`${modelId} — Click to activate`}
                    onClick={() => setOpenCodeSelectedModel(modelId, true)}
                    className="flex-1 flex items-center gap-2.5 text-left min-w-0 cursor-pointer"
                  >
                    <span
                      className={`h-3.5 w-3.5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                        isActive ? "border-[#4A6143]" : "border-[#CBD5C5]"
                      }`}
                    >
                      {isActive ? (
                        <span className="h-1.5 w-1.5 rounded-full bg-[#4A6143]" />
                      ) : null}
                    </span>
                    <span
                      className={`text-xs truncate ${
                        isActive
                          ? "text-[#1C221A] font-semibold"
                          : "text-[#4F5A4B] font-medium"
                      }`}
                    >
                      {formatShortModelName(modelId)}
                    </span>
                    <span
                      className={`text-[9.5px] px-1.5 py-0.5 rounded-full shrink-0 ${
                        isFree
                          ? "bg-[#EFF4EA] text-[#354B2F]"
                          : "bg-[#F4F6F2] text-[#687364]"
                      }`}
                    >
                      {isFree ? "Free" : "Route"}
                    </span>
                  </button>

                  <button
                    type="button"
                    aria-label={`Disconnect ${modelId}`}
                    onClick={() => disconnectOpenCodeModel(modelId)}
                    className="cursor-pointer rounded p-0.5 text-[#A0AB9B] hover:text-[#8E3B3B] transition-colors shrink-0"
                  >
                    <X className="h-3 w-3" />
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

        <div className="flex items-center gap-1.5 p-1 rounded-full bg-[#F6F8F3] border border-[#DCE4D5]">
          <input
            type="text"
            value={taskPrompt}
            onChange={(e) => setTaskPrompt(e.target.value)}
            placeholder={
              opencodeSelectedModelId
                ? `Run task on ${formatShortModelName(opencodeSelectedModelId)}…`
                : "Connect a model above…"
            }
            disabled={!opencodeSelectedModelId || isRunningTask}
            className="flex-1 min-w-0 bg-transparent px-3 py-1 text-[11px] text-[#1C221A] placeholder:text-[#8E9A8A] outline-none"
          />
          {isRunningTask ? (
            <button
              type="button"
              onClick={handleCancelTask}
              className="shrink-0 cursor-pointer rounded-full bg-[#1B251A] text-white px-3.5 py-1 text-[11px] font-semibold inline-flex items-center gap-1"
            >
              <Loader2 className="h-3 w-3 animate-spin" />
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!taskPrompt.trim() || !opencodeSelectedModelId}
              className="shrink-0 cursor-pointer rounded-full bg-[#21261E] hover:bg-[#33402E] text-white px-3.5 py-1 text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50 transition"
            >
              Run ↵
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
