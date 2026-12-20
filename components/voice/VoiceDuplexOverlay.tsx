"use client";

import {
  Check,
  Copy,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  Send,
  Volume2,
  X,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { haptic } from "@/lib/haptics";
import { MOTION_EASE_OUT } from "@/lib/motion/tokens";
import {
  VoiceDuplexEngine,
  type DuplexState,
  type VoiceTranscriptEntry,
} from "@/lib/voice/duplexEngine";

interface VoiceDuplexOverlayProps {
  isOpen: boolean;
  chatId: string;
  preferredLanguage: string;
  onChangeLanguage: (language: string) => void;
  onClose: () => void;
  onSaveNotesToChat?: (notesText: string) => void;
  onVoiceToolCall: (
    name: string,
    args: Record<string, unknown>
  ) => Promise<void> | void;
}

const VOICE_LANGUAGES = [
  { id: "Auto", label: "AUTO (EN/HI)" },
  { id: "English", label: "EN" },
  { id: "Hindi", label: "HI" },
  { id: "Hinglish", label: "HINGLISH" },
];

function mergeTranscriptText(prev: string, incoming: string): string {
  if (!prev) return incoming.trimStart();
  if (!incoming) return prev;
  if (/^[\s.,!?;:)'"\]]/.test(incoming) || /[\s(\["']$/.test(prev)) {
    return `${prev}${incoming}`;
  }
  return `${prev}${incoming}`;
}

const STATE_PILL: Record<
  DuplexState,
  { label: string; badgeClass: string }
> = {
  idle: { label: "Ready", badgeClass: "bg-[#EEF3E9] text-[#667263]" },
  connecting: { label: "Connecting...", badgeClass: "bg-[#E9F3E4] text-[#4D6943]" },
  listening: { label: "Listening", badgeClass: "bg-[#4D6943] text-white" },
  speaking: { label: "Speaking", badgeClass: "bg-[#1B251A] text-white" },
  interrupted: {
    label: "Barge-in interrupted",
    badgeClass: "bg-[#1E291B] text-white animate-pulse",
  },
  error: { label: "Fallback ready", badgeClass: "bg-[#1E291B] text-white" },
};

export function VoiceDuplexOverlay({
  isOpen,
  chatId,
  preferredLanguage,
  onChangeLanguage,
  onClose,
  onSaveNotesToChat,
  onVoiceToolCall,
}: VoiceDuplexOverlayProps) {
  const [duplexState, setDuplexState] = useState<DuplexState>("idle");
  const [isPushToTalk, setIsPushToTalk] = useState(false);
  const [isRecordingPtt, setIsRecordingPtt] = useState(false);
  const [isProcessingPtt, setIsProcessingPtt] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<VoiceTranscriptEntry[]>([]);
  const [bars, setBars] = useState<number[]>([0.15, 0.2, 0.15, 0.2, 0.15]);
  const [quickText, setQuickText] = useState("");
  const [copiedNotes, setCopiedNotes] = useState(false);
  const [activeProvider, setActiveProvider] = useState<"omniroute" | "gemini" | null>(null);
  const [providerNote, setProviderNote] = useState<string | null>(null);

  const engineRef = useRef<VoiceDuplexEngine | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const pttChunksRef = useRef<Blob[]>([]);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const autoStartedOpenRef = useRef(false);
  const streamingSpeakerRef = useRef<"user" | "assistant" | null>(null);
  const onVoiceToolCallRef = useRef(onVoiceToolCall);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    onVoiceToolCallRef.current = onVoiceToolCall;
  }, [onVoiceToolCall]);

  const appendTranscript = useCallback((entry: VoiceTranscriptEntry) => {
    setTranscript((prev) => {
      if (entry.isDelta && (entry.speaker === "assistant" || entry.speaker === "user")) {
        const last = prev[prev.length - 1];
        if (
          last &&
          last.speaker === entry.speaker &&
          streamingSpeakerRef.current === entry.speaker
        ) {
          const updated: VoiceTranscriptEntry = {
            ...last,
            text: mergeTranscriptText(last.text, entry.text),
            timestamp: entry.timestamp,
          };
          return [...prev.slice(0, -1), updated];
        }
        streamingSpeakerRef.current = entry.speaker;
        const cleanStart = entry.text.trimStart();
        if (!cleanStart) return prev;
        return [...prev.slice(-40), { ...entry, text: cleanStart }];
      }

      if (!entry.isDelta && entry.speaker === "assistant") {
        // If two consecutive non-delta tutor notes arrive without an intervening user turn, keep them in one flowing note
        const last = prev[prev.length - 1];
        if (last && last.speaker === "assistant") {
          return [
            ...prev.slice(0, -1),
            {
              ...last,
              text: `${last.text.trimEnd()}\n${entry.text.trim()}`,
              timestamp: entry.timestamp,
            },
          ];
        }
      }

      streamingSpeakerRef.current = null;
      return [...prev.slice(-40), entry];
    });
  }, []);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [transcript]);

  // Animate 5-bar Neo-Brutalist waveform
  useEffect(() => {
    if (!isOpen) return;
    const rafTimer = window.setInterval(() => {
      if (engineRef.current && !isPushToTalk && duplexState !== "idle") {
        setBars(engineRef.current.getWaveformLevels());
      } else if (isRecordingPtt) {
        setBars([
          0.3 + Math.random() * 0.6,
          0.4 + Math.random() * 0.55,
          0.5 + Math.random() * 0.45,
          0.4 + Math.random() * 0.55,
          0.3 + Math.random() * 0.6,
        ]);
      } else {
        setBars([0.12, 0.16, 0.12, 0.16, 0.12]);
      }
    }, 65);
    return () => window.clearInterval(rafTimer);
  }, [duplexState, isOpen, isPushToTalk, isRecordingPtt]);

  const startLiveSession = useCallback(
    async (langOverride?: string) => {
      haptic.start();
      setErrorMsg(null);
      setProviderNote(null);
      setIsPushToTalk(false);

      if (!engineRef.current) {
        engineRef.current = new VoiceDuplexEngine({
          onStateChange: (next) => {
            if (next === "interrupted") {
              haptic.warning();
            }
            setDuplexState(next);
          },
          onTranscript: appendTranscript,
          onTurnComplete: () => {
            streamingSpeakerRef.current = null;
          },
          onToolCall: (name, args) => onVoiceToolCallRef.current(name, args),
          onProviderResolved: (prov) => {
            setActiveProvider(prov);
          },
          onUseOmniRoute: (msg) => {
            setActiveProvider("omniroute");
            setProviderNote(msg);
            setIsPushToTalk(true);
            setErrorMsg(null);
          },
          onError: (msg, suggestPtt) => {
            haptic.error();
            setErrorMsg(msg);
            if (suggestPtt) {
              setIsPushToTalk(true);
            }
          },
        });
      }

      await engineRef.current.connect({
        chatId,
        preferredLanguage: langOverride ?? preferredLanguage,
      });
    },
    [appendTranscript, chatId, preferredLanguage]
  );

  // Auto-enable mic & Voice Tutor session whenever the overlay opens
  useEffect(() => {
    if (isOpen) {
      if (!autoStartedOpenRef.current) {
        autoStartedOpenRef.current = true;
        void startLiveSession();
      }
      return;
    }

    autoStartedOpenRef.current = false;
    if (engineRef.current) {
      void engineRef.current.disconnect();
      engineRef.current = null;
      setDuplexState("idle");
    }
  }, [isOpen, startLiveSession]);

  async function stopLiveSession() {
    if (engineRef.current) {
      await engineRef.current.disconnect();
    }
    setDuplexState("idle");
  }

  function handleLanguageSwitch(lang: string) {
    haptic.tap();
    onChangeLanguage(lang);
    if (!isPushToTalk && duplexState !== "idle") {
      void startLiveSession(lang);
    }
  }

  async function submitPttPayload(formData: FormData) {
    setIsProcessingPtt(true);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/voice/fallback", {
        method: "POST",
        body: formData,
      });
      const data = (await res.json()) as {
        replyText?: string;
        providerUsed?: "omniroute" | "gemini";
        toolResults?: Array<{
          toolName: string;
          output: Record<string, unknown>;
        }>;
        error?: string;
      };

      if (data.providerUsed) {
        setActiveProvider(data.providerUsed);
      }

      if (!res.ok) {
        throw new Error(data.error || "Push-to-Talk request failed.");
      }

      if (Array.isArray(data.toolResults)) {
        for (const tr of data.toolResults) {
          await onVoiceToolCall(tr.toolName, tr.output);
          appendTranscript({
            id: crypto.randomUUID(),
            speaker: "tool",
            text: `Executed ${tr.toolName}`,
            timestamp: Date.now(),
          });
        }
      }

      if (data.replyText) {
        appendTranscript({
          id: crypto.randomUUID(),
          speaker: "assistant",
          text: data.replyText,
          timestamp: Date.now(),
        });

        if (typeof window !== "undefined" && "speechSynthesis" in window) {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(data.replyText);
          if (preferredLanguage === "Hindi" || preferredLanguage === "Hinglish") {
            utterance.lang = "hi-IN";
          } else {
            utterance.lang = "en-IN";
          }
          window.speechSynthesis.speak(utterance);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Voice fallback failed.");
    } finally {
      setIsProcessingPtt(false);
    }
  }

  async function startPttRecording() {
    if (isRecordingPtt || isProcessingPtt) return;
    setErrorMsg(null);
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const recorder = new MediaRecorder(stream);
      pttChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) pttChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        for (const t of stream.getTracks()) t.stop();
        const blob = new Blob(pttChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        if (blob.size < 1000) {
          setErrorMsg("Recording too short. Click once to start speaking, then click again to send.");
          return;
        }
        appendTranscript({
          id: crypto.randomUUID(),
          speaker: "user",
          text: "[Voice Audio Clip]",
          timestamp: Date.now(),
        });

        const fd = new FormData();
        fd.append("audio", blob, "voice.webm");
        fd.append("chatId", chatId);
        fd.append("preferredLanguage", preferredLanguage);
        void submitPttPayload(fd);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingPtt(true);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Microphone access denied."
      );
    }
  }

  function stopPttRecording() {
    if (!mediaRecorderRef.current || !isRecordingPtt) return;
    mediaRecorderRef.current.stop();
    setIsRecordingPtt(false);
  }

  function handleQuickTextSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = quickText.trim();
    if (!trimmed) return;
    setQuickText("");

    if (!isPushToTalk && engineRef.current && duplexState !== "idle") {
      engineRef.current.sendTextTurn(trimmed);
    } else {
      appendTranscript({
        id: crypto.randomUUID(),
        speaker: "user",
        text: trimmed,
        timestamp: Date.now(),
      });
      const fd = new FormData();
      fd.append("text", trimmed);
      fd.append("chatId", chatId);
      fd.append("preferredLanguage", preferredLanguage);
      void submitPttPayload(fd);
    }
  }

  const stateBadge = isPushToTalk
    ? { label: isRecordingPtt ? "RECORDING..." : "PUSH-TO-TALK", badgeClass: "bg-accent-doubt text-ink" }
    : STATE_PILL[duplexState];

  return (
    <AnimatePresence>
      {isOpen ? (
        <motion.div
          key="voice-overlay-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Full-Duplex Multilingual Voice Tutor"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
          className="no-print fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <motion.div
            initial={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.98, y: 8 }
            }
            animate={
              reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }
            }
            exit={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.99, y: -4 }
            }
            transition={{ duration: 0.24, ease: MOTION_EASE_OUT }}
            className="brutal-card w-full max-w-xl flex flex-col overflow-hidden max-h-[90dvh]"
          >
        <div className="border-b border-[#DFE5DA] bg-white px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Radio className="h-4 w-4 shrink-0 text-[#4D6943]" />
            <div className="min-w-0">
              <h2 className="font-display font-bold text-sm tracking-tight text-[#1B251A] truncate">
                Full-Duplex Voice Tutor
              </h2>
              <p className="font-mono text-[10px] text-[#667263] truncate">
                Direct Realtime WebSocket · Instant Barge-In · Voice Tools
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeProvider ? (
              <span
                title={
                  activeProvider === "omniroute"
                    ? "OmniRoute detected — Gemini API key is bypassed"
                    : "No OmniRoute detected — using Gemini API key fallback"
                }
                className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                  activeProvider === "omniroute"
                    ? "bg-[#E9F3E4] text-[#4D6943]"
                    : "bg-[#ECFDF5] text-[#047857]"
                }`}
              >
                {activeProvider === "omniroute" ? "OmniRoute" : "Gemini Key"}
              </span>
            ) : null}
            <span
              className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${stateBadge.badgeClass}`}
            >
              {stateBadge.label}
            </span>
            <button
              type="button"
              aria-label="Close voice overlay"
              onClick={() => {
                void stopLiveSession();
                onClose();
              }}
              className="rounded-lg border border-[#DFE5DA] bg-white p-1.5 text-[#667263] hover:text-[#1B251A] hover:bg-[#F5F9F2] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="border-b border-[#DFE5DA] bg-[#F5F9F2] px-4 py-2 flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-semibold uppercase text-[#667263]">
            Language Mode
          </span>
          <div className="flex flex-wrap gap-1">
            {VOICE_LANGUAGES.map((lang) => {
              const active = preferredLanguage === lang.id;
              return (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => handleLanguageSwitch(lang.id)}
                  className={`cursor-pointer rounded-md border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase transition-colors ${
                    active
                      ? "border-[#4D6943] bg-[#4D6943] text-white"
                      : "border-[#DFE5DA] bg-white text-[#667263] hover:text-[#1B251A]"
                  }`}
                >
                  {lang.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-5 bg-[#F5F9F2] border-b border-[#DFE5DA] flex flex-col items-center gap-4">
          <div
            aria-label="Audio waveform visualizer"
            className="h-24 w-full max-w-xs rounded-2xl border border-[#DFE5DA] bg-white px-6 py-4 flex items-end justify-center gap-3"
          >
            {bars.map((height, idx) => (
              <div
                key={idx}
                className={`w-5 h-full rounded-full origin-bottom transition-transform duration-75 ease-out ${
                  duplexState === "interrupted"
                    ? "bg-[#1E291B]"
                    : duplexState === "speaking"
                      ? "bg-[#1B251A]"
                      : "bg-[#4D6943]"
                }`}
                style={{ transform: `scaleY(${Math.max(0.12, height)})` }}
              />
            ))}
          </div>

          {!isPushToTalk ? (
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {duplexState === "idle" || duplexState === "error" ? (
                <button
                  type="button"
                  onClick={() => void startLiveSession()}
                  className="brutal-btn cursor-pointer bg-[#4D6943] hover:bg-[#405A37] text-white border-[#4D6943] px-5 py-2.5 text-xs inline-flex items-center gap-2"
                >
                  <Mic className="h-4 w-4" />
                  Start Live Voice
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !isMuted;
                      setIsMuted(next);
                      engineRef.current?.setMuted(next);
                    }}
                    className={`brutal-btn cursor-pointer px-3.5 py-2 text-xs inline-flex items-center gap-1.5 ${
                      isMuted ? "bg-[#E9F3E4] text-[#4D6943]" : "bg-white text-[#1B251A]"
                    }`}
                  >
                    {isMuted ? (
                      <>
                        <MicOff className="h-4 w-4" /> Unmute
                      </>
                    ) : (
                      <>
                        <Mic className="h-4 w-4" /> Mute Mic
                      </>
                    )}
                  </button>

                  {duplexState === "speaking" ? (
                    <button
                      type="button"
                      onClick={() => {
                        haptic.warning();
                        engineRef.current?.flushPlaybackQueue(true);
                      }}
                      className="brutal-btn cursor-pointer bg-[#E9F3E4] text-[#4D6943] border-[#D3E0CE] px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
                    >
                      <Volume2 className="h-4 w-4" />
                      Barge-In Stop
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => {
                      haptic.rigid();
                      void stopLiveSession();
                    }}
                    className="brutal-btn cursor-pointer bg-[#1B251A] hover:bg-[#2F3D2B] text-white border-[#1B251A] px-4 py-2 text-xs inline-flex items-center gap-1.5"
                  >
                    <PhoneOff className="h-4 w-4" />
                    End Call
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                aria-pressed={isRecordingPtt}
                onClick={() => {
                  if (isRecordingPtt) {
                    stopPttRecording();
                  } else {
                    void startPttRecording();
                  }
                }}
                disabled={isProcessingPtt}
                className={`brutal-btn cursor-pointer px-5 py-2.5 text-xs inline-flex items-center gap-2 ${
                  isRecordingPtt
                    ? "bg-[#4D6943] text-white border-[#4D6943]"
                    : "bg-[#E9F3E4] text-[#4D6943] border-[#D3E0CE]"
                }`}
              >
                <Mic className="h-4 w-4" />
                {isProcessingPtt
                  ? "Processing Audio..."
                  : isRecordingPtt
                    ? "Stop & Send"
                    : "Click to Speak"}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              const nextPtt = !isPushToTalk;
              if (nextPtt) {
                void stopLiveSession();
              }
              setIsPushToTalk(nextPtt);
              setErrorMsg(null);
            }}
            className="rounded-lg border border-[#DFE5DA] bg-white hover:bg-[#EEF3E9] text-[#667263] hover:text-[#1B251A] px-3 py-1 font-mono text-[10px] font-medium cursor-pointer"
          >
            {isPushToTalk
              ? "Switch to Full-Duplex Live"
              : "Switch to Push-to-Talk"}
          </button>

          {providerNote ? (
            <div className="w-full rounded-lg border border-[#D3E0CE] bg-[#E9F3E4] text-[#4D6943] px-3 py-2 font-mono text-[11px]">
              {providerNote}
            </div>
          ) : null}

          {errorMsg ? (
            <div className="w-full rounded-lg border border-[#4D6943] bg-[#1E291B] text-white px-3 py-2 font-mono text-[11px]">
              {errorMsg}
            </div>
          ) : null}
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 bg-white min-h-[160px] max-h-[250px] space-y-2.5">
          {transcript.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#DAE2D7] bg-[#F5F9F2] p-3 text-xs text-[#667263]">
              Speak naturally in English, Hindi, or Hinglish—or say{" "}
              <strong className="text-[#1B251A]">&ldquo;Start a 25-minute Pomodoro&rdquo;</strong> to trigger the live timer.
            </div>
          ) : (
            <div className="rounded-xl border border-[#DFE5DA] bg-[#F5F9F2] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#DFE5DA]">
                <span className="font-mono text-[10px] font-semibold uppercase text-[#4D6943]">
                  Tutor Notes · Live Flow
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const flowText = transcript
                        .map((item) =>
                          item.speaker === "assistant"
                            ? item.text
                            : item.speaker === "user"
                              ? `You: ${item.text}`
                              : `[${item.text}]`
                        )
                        .join("\n\n");
                      void navigator.clipboard?.writeText(flowText).then(() => {
                        haptic.tap();
                        setCopiedNotes(true);
                        window.setTimeout(() => setCopiedNotes(false), 1500);
                      });
                    }}
                    className="rounded-md border border-[#DFE5DA] bg-white hover:bg-[#EEF3E9] px-2 py-0.5 font-mono text-[10px] font-medium text-[#667263] hover:text-[#1B251A] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedNotes ? (
                      <>
                        <Check className="h-3 w-3 text-[#166534]" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Copy
                      </>
                    )}
                  </button>
                  {onSaveNotesToChat ? (
                    <button
                      type="button"
                      onClick={() => {
                        const tutorOnly = transcript
                          .filter((item) => item.speaker === "assistant")
                          .map((item) => item.text.trim())
                          .filter(Boolean)
                          .join("\n\n");
                        if (!tutorOnly) return;
                        haptic.success();
                        onSaveNotesToChat(tutorOnly);
                        void stopLiveSession();
                        onClose();
                      }}
                      className="rounded-md border border-[#D3E0CE] bg-[#E9F3E4] hover:bg-[#E2EFDC] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#4D6943] cursor-pointer"
                    >
                      Save to Chat
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="space-y-2 text-[13px] leading-relaxed text-[#1B251A]">
                {transcript.map((item) => {
                  if (item.speaker === "user") {
                    return (
                      <div
                        key={item.id}
                        className="text-xs text-[#667263] italic border-l-2 border-[#D3E0CE] pl-2.5 py-0.5"
                      >
                        <span className="font-mono text-[10px] not-italic font-semibold uppercase text-[#4D6943] mr-1.5">
                          You:
                        </span>
                        {item.text}
                      </div>
                    );
                  }
                  if (item.speaker === "tool") {
                    return (
                      <div
                        key={item.id}
                        className="inline-flex items-center rounded-md border border-[#D3E0CE] bg-[#E9F3E4] px-2 py-0.5 font-mono text-[10px] font-medium text-[#4D6943]"
                      >
                        {item.text}
                      </div>
                    );
                  }
                  return (
                    <p key={item.id} className="whitespace-pre-wrap text-[#1B251A]">
                      {item.text}
                    </p>
                  );
                })}
              </div>
            </div>
          )}
          <div ref={transcriptEndRef} />
        </div>

        <form
          onSubmit={handleQuickTextSubmit}
          className="border-t border-[#DFE5DA] bg-[#F5F9F2] p-2.5 flex items-center gap-2"
        >
          <input
            type="text"
            value={quickText}
            onChange={(e) => setQuickText(e.target.value)}
            placeholder="Or type a quick voice prompt (e.g. Start a 25-minute Pomodoro)..."
            className="brutal-input flex-1 px-3 py-1.5 text-xs"
          />
          <button
            type="submit"
            disabled={!quickText.trim() || isProcessingPtt}
            className="brutal-btn cursor-pointer bg-[#4D6943] hover:bg-[#405A37] text-white border-[#4D6943] px-3 py-1.5 text-xs inline-flex items-center gap-1 disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </form>
      </motion.div>
    </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
