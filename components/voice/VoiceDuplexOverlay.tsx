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
  const [playingEntryId, setPlayingEntryId] = useState<string | null>(null);
  const [playbackSpeed, setPlaybackSpeed] = useState<1 | 1.25 | 1.5>(1);
  const wasMutedBeforeReplayRef = useRef(false);
  const audioClipsRef = useRef<Map<string, Float32Array>>(new Map());
  const lastAssistantEntryIdRef = useRef<string | null>(null);
  const replayAudioCtxRef = useRef<AudioContext | null>(null);
  const replaySourceRef = useRef<AudioBufferSourceNode | null>(null);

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
        if (entry.speaker === "assistant") {
          lastAssistantEntryIdRef.current = entry.id;
        }
        return [...prev.slice(-40), { ...entry, text: cleanStart }];
      }

      if (!entry.isDelta && entry.speaker === "assistant") {
        // If two consecutive non-delta tutor notes arrive without an intervening user turn, keep them in one flowing note
        const last = prev[prev.length - 1];
        if (last && last.speaker === "assistant") {
          lastAssistantEntryIdRef.current = last.id;
          return [
            ...prev.slice(0, -1),
            {
              ...last,
              text: `${last.text.trimEnd()}\n${entry.text.trim()}`,
              timestamp: entry.timestamp,
            },
          ];
        }
        lastAssistantEntryIdRef.current = entry.id;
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
          onAssistantAudio: (pcm24k) => {
            const targetId = lastAssistantEntryIdRef.current;
            if (targetId) {
              audioClipsRef.current.set(targetId, pcm24k);
            }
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
            className="w-full max-w-lg flex flex-col overflow-hidden max-h-[90dvh] rounded-[24px] border border-[#DCE4D5] bg-white shadow-[0_28px_72px_-20px_rgba(25,30,22,0.34)]"
          >
        {/* Serene Modal Header */}
        <div className="px-5 py-3.5 border-b border-[#EAEFE6] bg-[#FAFBF7] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                duplexState === "listening" || duplexState === "speaking" || isRecordingPtt
                  ? "bg-[#4A6143] breathe-dot"
                  : duplexState === "interrupted"
                    ? "bg-[#C9975A] breathe-dot"
                    : "bg-[#B9C6B2]"
              }`}
            />
            <span className="font-serif-studio text-lg text-[#1C221A] truncate">
              Voice Tutor
            </span>
            {activeProvider ? (
              <span
                title={
                  activeProvider === "omniroute"
                    ? "OmniRoute detected — Gemini API key is bypassed"
                    : "No OmniRoute detected — using Gemini API key fallback"
                }
                className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-[#EFF4EA] text-[#3C5236] border border-[#CFDDC6] shrink-0"
              >
                {activeProvider === "omniroute" ? "OmniRoute" : "3.8 Live"}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Duplex Live vs PTT Segmented Pill */}
            <div className="flex items-center p-0.5 rounded-full bg-[#EEF2EA] border border-[#DCE4D5]">
              <button
                type="button"
                onClick={() => {
                  if (isPushToTalk) {
                    setIsPushToTalk(false);
                    setErrorMsg(null);
                    void startLiveSession();
                  }
                }}
                className={`cursor-pointer px-2.5 py-1 rounded-full text-[10.5px] font-medium transition ${
                  !isPushToTalk
                    ? "bg-white text-[#1C221A] shadow-xs"
                    : "text-[#5F695B] hover:text-[#1C221A]"
                }`}
              >
                Live
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!isPushToTalk) {
                    void stopLiveSession();
                    setIsPushToTalk(true);
                    setErrorMsg(null);
                  }
                }}
                className={`cursor-pointer px-2.5 py-1 rounded-full text-[10.5px] font-medium transition ${
                  isPushToTalk
                    ? "bg-white text-[#1C221A] shadow-xs"
                    : "text-[#5F695B] hover:text-[#1C221A]"
                }`}
              >
                PTT
              </button>
            </div>

            <button
              type="button"
              aria-label="Close voice overlay"
              onClick={() => {
                void stopLiveSession();
                onClose();
              }}
              className="rounded-full border border-[#DCE4D5] bg-white p-1.5 text-[#647060] hover:text-[#1C221A] hover:bg-[#EFF4EA] cursor-pointer transition"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Language Switch Row */}
        <div className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-[#F0F3ED] bg-white">
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#6A7666]">
            Language
          </span>
          <div className="flex flex-wrap items-center gap-1">
            {VOICE_LANGUAGES.map((lang) => {
              const active = preferredLanguage === lang.id;
              return (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => handleLanguageSwitch(lang.id)}
                  className={`cursor-pointer px-2.5 py-1 rounded-full text-[10.5px] font-medium transition ${
                    active
                      ? "bg-[#21261E] text-white"
                      : "text-[#596455] hover:bg-[#EFF4EA]"
                  }`}
                >
                  {lang.id === "Auto"
                    ? "Auto EN/HI"
                    : lang.id === "Hinglish"
                      ? "Hinglish"
                      : lang.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Centerpiece Acoustic Orb Chamber */}
        <div className="px-5 py-6 flex flex-col items-center justify-center text-center bg-gradient-to-b from-white to-[#F7F9F4] border-b border-[#EAEFE6]">
          <button
            type="button"
            aria-label={
              isPushToTalk
                ? isRecordingPtt
                  ? "Stop and send voice recording"
                  : "Start push-to-talk recording"
                : duplexState === "idle" || duplexState === "error"
                  ? "Start live voice session"
                  : "End live voice session"
            }
            disabled={isProcessingPtt}
            onClick={() => {
              if (isPushToTalk) {
                if (isRecordingPtt) stopPttRecording();
                else void startPttRecording();
              } else if (duplexState === "idle" || duplexState === "error") {
                void startLiveSession();
              } else {
                haptic.rigid();
                void stopLiveSession();
              }
            }}
            className="relative w-28 h-28 flex items-center justify-center cursor-pointer group disabled:opacity-60"
          >
            {duplexState === "listening" ||
            duplexState === "speaking" ||
            isRecordingPtt ? (
              <>
                <span className="absolute inset-0 rounded-full bg-[#4A6143]/20 orb-ripple" />
                <span className="absolute inset-0 rounded-full bg-[#6C8C62]/20 orb-ripple-delay" />
              </>
            ) : null}
            <span
              className="relative w-24 h-24 rounded-full flex items-center justify-center transition-transform duration-300 group-hover:scale-105 shadow-[0_14px_30px_-10px_rgba(33,38,30,0.45)]"
              style={{
                background:
                  duplexState === "listening" || isRecordingPtt
                    ? "radial-gradient(circle at 32% 30%, #6B8B61 0%, #2D4227 100%)"
                    : duplexState === "speaking"
                      ? "radial-gradient(circle at 32% 30%, #C9975A 0%, #4A6143 100%)"
                      : "radial-gradient(circle at 32% 30%, #4A6143 0%, #21261E 100%)",
              }}
            >
              {/* Live 5-bar harmonic equalizer inside orb */}
              <span className="flex items-center gap-1 h-11">
                {bars.map((height, idx) => (
                  <span
                    key={idx}
                    className={`w-1 rounded-full transition-all duration-75 ${
                      idx === 2 ? "bg-white" : "bg-[#EBF3E6]"
                    }`}
                    style={{
                      height: `${Math.round(
                        Math.max(
                          10,
                          Math.min(44, (0.28 + height * 0.72) * (idx === 2 ? 44 : idx === 1 || idx === 3 ? 34 : 22))
                        )
                      )}px`,
                    }}
                  />
                ))}
              </span>
            </span>
          </button>

          <div className="font-serif-studio text-xl text-[#1C221A] mt-3.5">
            {isProcessingPtt
              ? "Processing audio…"
              : isRecordingPtt
                ? "Recording — tap orb to send"
                : isPushToTalk
                  ? "Tap the orb to speak"
                  : duplexState === "listening"
                    ? "Listening with instant barge-in…"
                    : duplexState === "speaking"
                      ? "Tutor speaking…"
                      : duplexState === "connecting"
                        ? "Connecting voice stream…"
                        : duplexState === "interrupted"
                          ? "Interrupted — listening…"
                          : "Tap the orb to begin speaking"}
          </div>

          <p className="text-xs text-[#5F695B] mt-1 max-w-xs">
            {stateBadge.label} · {preferredLanguage === "Auto" ? "English, Hindi, or Hinglish" : preferredLanguage}
          </p>

          {/* Compact Contextual Action Controls */}
          <div className="flex flex-wrap items-center justify-center gap-2 mt-3.5">
            {!isPushToTalk && duplexState !== "idle" && duplexState !== "error" ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const next = !isMuted;
                    setIsMuted(next);
                    engineRef.current?.setMuted(next);
                  }}
                  className={`cursor-pointer rounded-full border px-3 py-1 text-[11px] font-medium inline-flex items-center gap-1.5 transition ${
                    isMuted
                      ? "bg-[#EFF4EA] border-[#C9D8C0] text-[#3C5236]"
                      : "bg-white border-[#DCE4D5] text-[#1C221A] hover:bg-[#FAFBF7]"
                  }`}
                >
                  {isMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                  {isMuted ? "Unmute" : "Mute"}
                </button>

                {duplexState === "speaking" ? (
                  <button
                    type="button"
                    onClick={() => {
                      haptic.warning();
                      engineRef.current?.flushPlaybackQueue(true);
                    }}
                    className="cursor-pointer rounded-full border border-[#E8D2B2] bg-[#FCF5EA] text-[#8C5319] px-3 py-1 text-[11px] font-medium inline-flex items-center gap-1.5"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    Barge-In Stop
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => {
                    haptic.rigid();
                    void stopLiveSession();
                  }}
                  className="cursor-pointer rounded-full bg-[#21261E] hover:bg-[#33402E] text-white px-3.5 py-1 text-[11px] font-semibold inline-flex items-center gap-1.5"
                >
                  <PhoneOff className="h-3.5 w-3.5" />
                  End Call
                </button>
              </>
            ) : isPushToTalk ? (
              <button
                type="button"
                aria-pressed={isRecordingPtt}
                disabled={isProcessingPtt}
                onClick={() => {
                  if (isRecordingPtt) stopPttRecording();
                  else void startPttRecording();
                }}
                className={`cursor-pointer rounded-full px-4 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1.5 transition ${
                  isRecordingPtt
                    ? "bg-[#4A6143] text-white"
                    : "bg-[#21261E] hover:bg-[#33402E] text-white"
                }`}
              >
                <Mic className="h-3.5 w-3.5" />
                {isProcessingPtt
                  ? "Processing…"
                  : isRecordingPtt
                    ? "Stop & Send"
                    : "Click to Speak"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startLiveSession()}
                className="cursor-pointer rounded-full bg-[#4A6143] hover:bg-[#3A4E34] text-white px-4 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1.5 transition"
              >
                <Radio className="h-3.5 w-3.5" />
                Start Live Voice
              </button>
            )}
          </div>

          {errorMsg ? (
            <div className="w-full mt-3 rounded-xl border border-[#E6CACA] bg-[#FBF2F2] text-[#8E3B3B] px-3 py-2 text-[11px] text-left">
              {errorMsg}
            </div>
          ) : null}
        </div>

        {/* Live Transcript / Notes */}
        <div className="flex-1 overflow-y-auto px-5 py-3.5 bg-white min-h-[120px] max-h-[210px] space-y-2">
          {transcript.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D6E0CF] bg-[#FAFBF7] p-3 text-xs text-[#647060] text-center">
              Speak naturally in English, Hindi, or Hinglish—or say{" "}
              <strong className="text-[#1C221A]">&ldquo;Start a 25-minute Pomodoro&rdquo;</strong> to trigger the live timer.
            </div>
          ) : (
            <div className="rounded-xl border border-[#E2E9DC] bg-[#FAFBF7] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#E7ECE2]">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] font-semibold uppercase text-[#4A6143]">
                    Voice Session · Live Flow
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setPlaybackSpeed((prev) =>
                        prev === 1 ? 1.25 : prev === 1.25 ? 1.5 : 1
                      )
                    }
                    className="cursor-pointer font-mono text-[10px] px-2 py-0.5 rounded-full bg-white border border-[#D8E1D2] hover:bg-[#EFF4EA] text-[#2B3A26]"
                  >
                    Speed {playbackSpeed}×
                  </button>
                </div>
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
                    className="rounded-full border border-[#DCE4D5] bg-white hover:bg-[#EFF4EA] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[#546050] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedNotes ? (
                      <>
                        <Check className="h-3 w-3 text-[#4A6143]" /> Copied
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
                      className="rounded-full border border-[#C9D8C0] bg-[#EFF4EA] hover:bg-[#E2ECDC] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#3C5236] cursor-pointer"
                    >
                      Save to Chat
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="space-y-3">
                {transcript.map((item) => {
                  if (item.speaker === "user") {
                    return (
                      <div key={item.id} className="flex justify-end">
                        <div className="max-w-[86%] rounded-2xl rounded-br-sm px-3.5 py-2 bg-[#21261E] text-[#F4F7F1] shadow-xs">
                          <div className="font-mono text-[9px] uppercase tracking-wider text-[#9BB98E] mb-0.5">
                            You · {preferredLanguage}
                          </div>
                          <p className="text-[12.5px] leading-snug italic text-[#EFF5EC]">
                            &ldquo;{item.text}&rdquo;
                          </p>
                        </div>
                      </div>
                    );
                  }
                  if (item.speaker === "tool") {
                    return (
                      <div
                        key={item.id}
                        className="inline-flex items-center rounded-full border border-[#CFDDC6] bg-[#EFF4EA] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[#3C5236]"
                      >
                        {item.text}
                      </div>
                    );
                  }
                  const isPlaying = playingEntryId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="max-w-[94%] rounded-2xl rounded-tl-sm bg-white border border-[#E2E8DC] p-3.5 shadow-xs space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const resumeLiveMic = () => {
                              replaySourceRef.current = null;
                              setPlayingEntryId(null);
                              if (!wasMutedBeforeReplayRef.current) {
                                setIsMuted(false);
                                engineRef.current?.setMuted(false);
                              }
                            };

                            if (isPlaying) {
                              if (replaySourceRef.current) {
                                try {
                                  replaySourceRef.current.stop();
                                } catch {
                                  // ignore
                                }
                              }
                              if (typeof window !== "undefined" && "speechSynthesis" in window) {
                                window.speechSynthesis.cancel();
                              }
                              resumeLiveMic();
                              return;
                            }

                            // Pause live mic while replay speaks so the live tutor doesn't hear itself
                            if (!playingEntryId) {
                              wasMutedBeforeReplayRef.current = isMuted;
                            }
                            setIsMuted(true);
                            engineRef.current?.setMuted(true);
                            engineRef.current?.flushPlaybackQueue(false);
                            if (replaySourceRef.current) {
                              try {
                                replaySourceRef.current.stop();
                              } catch {
                                // ignore
                              }
                            }
                            if (typeof window !== "undefined" && "speechSynthesis" in window) {
                              window.speechSynthesis.cancel();
                            }

                            // Prefer exact captured Gemini 3.8 Live 24kHz audio clip
                            const exactPcm = audioClipsRef.current.get(item.id);
                            if (exactPcm && exactPcm.length > 0 && typeof window !== "undefined") {
                              const AudioCtx =
                                window.AudioContext ||
                                (window as unknown as { webkitAudioContext?: typeof AudioContext })
                                  .webkitAudioContext;
                              if (AudioCtx) {
                                if (!replayAudioCtxRef.current || replayAudioCtxRef.current.state === "closed") {
                                  replayAudioCtxRef.current = new AudioCtx({ sampleRate: 24000 });
                                }
                                const ctx = replayAudioCtxRef.current;
                                if (ctx.state === "suspended") void ctx.resume();
                                const buf = ctx.createBuffer(1, exactPcm.length, 24000);
                                buf.copyToChannel(new Float32Array(exactPcm), 0);
                                const src = ctx.createBufferSource();
                                src.buffer = buf;
                                src.playbackRate.value = playbackSpeed;
                                src.connect(ctx.destination);
                                src.onended = () => resumeLiveMic();
                                replaySourceRef.current = src;
                                setPlayingEntryId(item.id);
                                src.start();
                                return;
                              }
                            }

                            // Fallback to browser TTS only when no live audio buffer exists (e.g. text-only turn)
                            if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
                            const utter = new SpeechSynthesisUtterance(item.text);
                            utter.rate = playbackSpeed;
                            utter.lang =
                              preferredLanguage === "Hindi" || preferredLanguage === "Hinglish"
                                ? "hi-IN"
                                : "en-IN";
                            utter.onend = () => resumeLiveMic();
                            utter.onerror = () => resumeLiveMic();
                            setPlayingEntryId(item.id);
                            window.speechSynthesis.speak(utter);
                          }}
                          className={`cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10.5px] font-medium transition ${
                            isPlaying
                              ? "bg-[#4A6143] text-white"
                              : "bg-[#EFF4EA] text-[#2F4628] hover:bg-[#E1EBD8]"
                          }`}
                        >
                          <span>{isPlaying ? "❚❚" : "▶"}</span>
                          <span className="font-mono">
                            {isPlaying ? "Playing…" : `Replay ${playbackSpeed}×`}
                          </span>
                        </button>
                        <span className="font-mono text-[9.5px] text-[#7E897A]">
                          Voice Tutor
                        </span>
                      </div>
                      <p className="font-serif-studio text-[16px] leading-[1.45] whitespace-pre-wrap text-[#1C221A]">
                        {item.text}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <div ref={transcriptEndRef} />
        </div>

        {/* Subtle Bottom Composer Dock */}
        <form
          onSubmit={handleQuickTextSubmit}
          className="border-t border-[#EAEFE6] bg-white px-4 py-3 flex items-center gap-2"
        >
          <input
            type="text"
            value={quickText}
            onChange={(e) => setQuickText(e.target.value)}
            placeholder="Or type a prompt (e.g. Start 25m Pomodoro)…"
            className="flex-1 text-xs bg-[#F6F8F3] border border-[#E2E8DC] rounded-full px-4 py-2 outline-none focus:border-[#4A6143] text-[#1C221A] placeholder:text-[#8E9A8A]"
          />
          <button
            type="submit"
            disabled={!quickText.trim() || isProcessingPtt}
            className="cursor-pointer px-4 py-2 rounded-full text-xs font-semibold bg-[#4A6143] hover:bg-[#3A4E34] text-white inline-flex items-center gap-1 disabled:opacity-40 transition"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </form>

        {/* Quiet Provider Footer */}
        <div className="px-5 py-1.5 bg-[#FAFBF7] border-t border-[#F0F3ED] text-[10px] text-[#687364] flex items-center justify-between gap-2">
          <span className="truncate">
            {providerNote ||
              (activeProvider === "omniroute"
                ? "Routed via OmniRoute (Gemini key bypassed)"
                : activeProvider === "gemini"
                  ? "Routed via Gemini 3.8 Live WebSocket"
                  : "Voice Tutor ready — Gemini 3.8 Live default")}
          </span>
          <span className="font-mono uppercase shrink-0">
            {preferredLanguage} · {isPushToTalk ? "PTT" : "LIVE"}
          </span>
        </div>
      </motion.div>
    </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
