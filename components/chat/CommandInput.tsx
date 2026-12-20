"use client";

import {
  ArrowUp,
  AudioLines,
  Captions,
  Loader2,
  Mic,
  MicOff,
  Plus,
  Square,
  X,
} from "lucide-react";
import {
  FormEvent,
  KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { RoleSwitcher } from "@/components/chat/RoleSwitcher";
import {
  SLASH_COMMANDS,
  STUDY_ROLES,
  type SlashCommandDef,
  type StudyRoleId,
} from "@/lib/ai/prompts";
import { haptic } from "@/lib/haptics";

interface BrowserSpeechRecognitionAlternative {
  transcript: string;
}

interface BrowserSpeechRecognitionResult {
  isFinal: boolean;
  length: number;
  [index: number]: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionEvent {
  results: {
    length: number;
    [index: number]: BrowserSpeechRecognitionResult;
  };
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function mapDictationLang(preferredLanguage: string): string {
  switch (preferredLanguage) {
    case "Hindi":
      return "hi-IN";
    case "Hinglish":
    case "English":
    default:
      return "en-IN";
  }
}

function appendDictatedSegment(base: string, addition: string): string {
  const cleanAdd = addition.trim();
  if (!cleanAdd) return base;
  const trimmedBase = base.trimEnd();
  return trimmedBase ? `${trimmedBase} ${cleanAdd}` : cleanAdd;
}

interface CommandInputProps {
  activeRole: StudyRoleId;
  preferredLanguage: string;
  activeModelShort?: string;
  draftRequest?: { seq: number; text: string } | null;
  centered?: boolean;
  isBusy: boolean;
  onSelectRole: (role: StudyRoleId) => void;
  onToggleMemory: () => void;
  onOpenGraderModal: () => void;
  onOpenVoiceOverlay: (langHint?: string) => void;
  onActivateJugaad: (hours: number, subject?: string | null) => void;
  onSubmitPrompt: (prompt: string, roleOverride?: StudyRoleId) => void;
  onStop: () => void;
}

function parseVoiceLangHint(raw: string): string | undefined {
  const token = raw.trim().toLowerCase();
  if (!token) return undefined;
  if (token === "en" || token === "english") return "English";
  if (token === "hi" || token === "hindi") return "Hindi";
  if (token === "hinglish") return "Hinglish";
  if (token === "auto") return "Auto";
  return undefined;
}

export function CommandInput({
  activeRole,
  preferredLanguage,
  activeModelShort,
  draftRequest,
  centered = false,
  isBusy,
  onSelectRole,
  onToggleMemory,
  onOpenGraderModal,
  onOpenVoiceOverlay,
  onActivateJugaad,
  onSubmitPrompt,
  onStop,
}: CommandInputProps) {
  const [input, setInput] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [dismissedMenu, setDismissedMenu] = useState(false);
  const [dictatingMode, setDictatingMode] = useState<
    "idle" | "speech" | "recording" | "transcribing"
  >("idle");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [dictateError, setDictateError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const baseInputRef = useRef<string>("");
  const finalizedTextRef = useRef<string>("");
  const lastDraftSeqRef = useRef<number>(0);

  useEffect(() => {
    if (draftRequest && draftRequest.seq > lastDraftSeqRef.current) {
      lastDraftSeqRef.current = draftRequest.seq;
      setInput(draftRequest.text);
      setDismissedMenu(true);
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          const len = draftRequest.text.length;
          el.setSelectionRange(len, len);
        }
      });
    }
  }, [draftRequest]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore cleanup error
      }
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== "inactive"
      ) {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore cleanup error
        }
      }
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  function stopMediaTracks() {
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;
  }

  async function startMediaRecorderFallback() {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      haptic.error();
      setDictateError(
        "Microphone dictation is not supported in this browser."
      );
      setDictatingMode("idle");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : MediaRecorder.isTypeSupported("audio/mp4")
            ? "audio/mp4"
            : "";

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        stopMediaTracks();
        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        audioChunksRef.current = [];

        if (blob.size < 256) {
          setDictatingMode("idle");
          return;
        }

        setDictatingMode("transcribing");
        try {
          const ext = blob.type.includes("mp4") ? "mp4" : "webm";
          const formData = new FormData();
          formData.append("audio", blob, `dictation.${ext}`);
          formData.append("preferredLanguage", preferredLanguage);

          const res = await fetch("/api/voice/dictate", {
            method: "POST",
            body: formData,
          });
          const data = (await res.json()) as { text?: string; error?: string };
          if (!res.ok) {
            throw new Error(data.error || "Transcription failed");
          }

          if (data.text) {
            setInput((prev) => appendDictatedSegment(prev, data.text ?? ""));
            haptic.success();
          }
          textareaRef.current?.focus();
        } catch (err) {
          haptic.error();
          setDictateError(
            err instanceof Error
              ? err.message
              : "Could not transcribe dictated audio."
          );
        } finally {
          setDictatingMode("idle");
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setDictatingMode("recording");
    } catch (err) {
      stopMediaTracks();
      haptic.error();
      setDictateError(
        err instanceof Error
          ? err.message
          : "Microphone access was denied or unavailable."
      );
      setDictatingMode("idle");
    }
  }

  function stopDictation() {
    setInterimTranscript("");
    if (dictatingMode === "speech" && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        setDictatingMode("idle");
      }
      return;
    }

    if (
      dictatingMode === "recording" &&
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      mediaRecorderRef.current.stop();
    }
  }

  function toggleDictation() {
    if (dictatingMode === "transcribing") return;

    if (dictatingMode !== "idle") {
      haptic.tap();
      stopDictation();
      return;
    }

    setDictateError(null);
    setInterimTranscript("");
    haptic.start();

    const SpeechCtor = getSpeechRecognitionConstructor();
    if (!SpeechCtor) {
      void startMediaRecorderFallback();
      return;
    }

    try {
      const recognition = new SpeechCtor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = mapDictationLang(preferredLanguage);

      baseInputRef.current = input;
      finalizedTextRef.current = "";

      recognition.onresult = (event) => {
        let finalChunk = "";
        let interimChunk = "";
        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const transcript = result?.[0]?.transcript ?? "";
          if (!transcript) continue;
          if (result.isFinal) {
            finalChunk += `${transcript} `;
          } else {
            interimChunk += transcript;
          }
        }
        finalizedTextRef.current = finalChunk.trim();
        setInterimTranscript(interimChunk.trim());
        setInput(
          appendDictatedSegment(baseInputRef.current, finalizedTextRef.current)
        );
      };

      recognition.onerror = (event) => {
        const code = event?.error ?? "unknown";
        if (code === "aborted") {
          setDictatingMode("idle");
          return;
        }
        if (code === "not-allowed" || code === "audio-capture") {
          recognitionRef.current = null;
          setInterimTranscript("");
          setDictatingMode("idle");
          haptic.error();
          setDictateError(
            "Microphone permission denied. Allow mic access in browser settings."
          );
          return;
        }
        // Fallback to MediaRecorder -> /api/voice/dictate when browser Speech service is offline/unsupported
        recognitionRef.current = null;
        setInterimTranscript("");
        void startMediaRecorderFallback();
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        setInterimTranscript("");
        setDictatingMode((curr) => (curr === "speech" ? "idle" : curr));
        textareaRef.current?.focus();
      };

      recognitionRef.current = recognition;
      setDictatingMode("speech");
      recognition.start();
    } catch {
      void startMediaRecorderFallback();
    }
  }

  const slashQuery = useMemo(() => {
    if (!input.startsWith("/")) return null;
    if (/\s/.test(input)) return null;
    return input.toLowerCase();
  }, [input]);

  const filteredCommands = useMemo(() => {
    if (slashQuery === null) return [];
    return SLASH_COMMANDS.filter((item) =>
      item.command.toLowerCase().startsWith(slashQuery)
    );
  }, [slashQuery]);

  const isMenuOpen =
    !dismissedMenu && slashQuery !== null && filteredCommands.length > 0;

  useEffect(() => {
    setSelectedIndex(0);
    setDismissedMenu(false);
  }, [slashQuery]);

  function applyCommand(cmd: SlashCommandDef) {
    if (cmd.action === "toggle_memory") {
      onToggleMemory();
      setInput("");
      setDismissedMenu(true);
      textareaRef.current?.focus();
      return;
    }

    if (cmd.targetRole) {
      onSelectRole(cmd.targetRole);
    }

    if (cmd.command === "/grade") {
      haptic.press();
      onOpenGraderModal();
      setInput("");
      setDismissedMenu(true);
      return;
    }

    if (cmd.command === "/voice") {
      haptic.start();
      onOpenVoiceOverlay();
      setInput("");
      setDismissedMenu(true);
      return;
    }

    haptic.tap();
    setInput(`${cmd.command} `);
    setDismissedMenu(true);
    textareaRef.current?.focus();
  }

  function submitCurrentInput() {
    if (dictatingMode === "speech" || dictatingMode === "recording") {
      stopDictation();
    }
    const trimmed = input.trim();
    if (!trimmed || isBusy) return;
    haptic.press();

    const match = trimmed.match(/^(\/[a-z]+)(?:\s+([\s\S]*))?$/i);
    if (match) {
      const cmdName = match[1].toLowerCase();
      const rest = (match[2] ?? "").trim();
      const matchedCmd = SLASH_COMMANDS.find((c) => c.command === cmdName);

      if (matchedCmd) {
        if (matchedCmd.action === "toggle_memory") {
          onToggleMemory();
          setInput("");
          return;
        }

        if (matchedCmd.targetRole) {
          onSelectRole(matchedCmd.targetRole);
          if (!rest) {
            if (matchedCmd.command === "/grade") {
              onOpenGraderModal();
              setInput("");
              setDismissedMenu(true);
              return;
            }
            if (matchedCmd.command === "/voice") {
              onOpenVoiceOverlay();
              setInput("");
              setDismissedMenu(true);
              return;
            }
            setInput(`${matchedCmd.command} `);
            setDismissedMenu(true);
            return;
          }

          if (matchedCmd.command === "/voice") {
            const langHint = parseVoiceLangHint(rest);
            onOpenVoiceOverlay(langHint);
            setInput("");
            setDismissedMenu(true);
            return;
          }

          if (matchedCmd.command === "/jugaad") {
            const hrsMatch = rest.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/i);
            const parsedHours = hrsMatch ? parseFloat(hrsMatch[1]) : 3;
            const subjectGuess = rest
              .replace(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/i, "")
              .trim();
            onActivateJugaad(
              parsedHours,
              subjectGuess || rest
            );
          }

          const finalPrompt =
            matchedCmd.command === "/pomodoro"
              ? `Start a Pomodoro session: ${rest}`
              : matchedCmd.command === "/jugaad"
                ? `${rest} — Generate a complete Jugaad survival pack and call generate_jugaad_cheatsheet.`
                : rest;
          setInput("");
          onSubmitPrompt(finalPrompt, matchedCmd.targetRole);
          return;
        }
      }
    }

    setInput("");
    onSubmitPrompt(trimmed);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (isMenuOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % filteredCommands.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex(
          (prev) => (prev - 1 + filteredCommands.length) % filteredCommands.length
        );
        return;
      }
      if (e.key === "Tab") {
        e.preventDefault();
        const chosen = filteredCommands[selectedIndex];
        if (chosen) applyCommand(chosen);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setDismissedMenu(true);
        return;
      }
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        const chosen = filteredCommands[selectedIndex];
        if (chosen) applyCommand(chosen);
        return;
      }
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitCurrentInput();
    }
  }

  function handleFormSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    submitCurrentInput();
  }

  const roleMeta = STUDY_ROLES[activeRole];

  return (
    <div
      className={`no-print relative ${
        centered
          ? "w-full max-w-2xl mx-auto px-4 pb-2"
          : "w-full bg-canvas/95 backdrop-blur-sm border-t border-[#DFE5DA] px-3 md:px-6 py-3"
      }`}
    >
      <div className={`${centered ? "w-full" : "max-w-3xl mx-auto"} relative`}>
        {/* Slash-Command Autocomplete Menu */}
        {isMenuOpen ? (
          <div
            role="listbox"
            aria-label="Slash commands"
            className="absolute left-0 right-0 bottom-full mb-2 z-30 rounded-xl border border-[#DFE5DA] bg-white shadow-[0_12px_32px_rgba(27,37,26,0.12)] max-h-72 overflow-y-auto"
          >
            <div className="border-b border-[#DFE5DA] bg-[#F5F9F2] text-[#667263] px-3 py-1.5 flex items-center justify-between font-mono text-[11px] font-medium">
              <span>Slash Commands</span>
              <span>↑↓ Navigate · Enter select · Esc close</span>
            </div>
            <div className="divide-y divide-[#EEF3E9]">
              {filteredCommands.map((cmd, index) => {
                const isSelected = index === selectedIndex;
                return (
                  <button
                    key={cmd.command}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setSelectedIndex(index)}
                    onClick={() => applyCommand(cmd)}
                    className={`w-full px-3 py-2 text-left flex flex-wrap items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isSelected ? "bg-[#E9F3E4]" : "bg-white hover:bg-[#F5F9F2]"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="rounded-md bg-[#E9F3E4] text-[#4D6943] px-2 py-0.5 font-mono text-xs font-semibold">
                        {cmd.command}
                      </span>
                      <span className="text-xs font-semibold text-[#1B251A] truncate">
                        {cmd.description}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-[#667263] truncate">
                      {cmd.syntax}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {dictatingMode !== "idle" ? (
          <div
            className={`mb-2 rounded-lg border px-3 py-1.5 font-mono text-[11px] font-medium flex items-center justify-between gap-2 ${
              dictatingMode === "transcribing"
                ? "bg-[#E9F3E4] border-[#D3E0CE] text-[#4D6943]"
                : "bg-[#4D6943] border-[#4D6943] text-white"
            }`}
          >
            <span className="truncate">
              {dictatingMode === "transcribing"
                ? "Transcribing voice to text..."
                : dictatingMode === "recording"
                  ? `● Recording (${preferredLanguage}) — tap Stop to transcribe`
                  : `● Listening (${preferredLanguage}) — ${interimTranscript || "Speak now..."}`}
            </span>
            {dictatingMode !== "transcribing" ? (
              <button
                type="button"
                onClick={() => {
                  haptic.tap();
                  stopDictation();
                }}
                className="rounded border border-white/30 bg-white text-[#1B251A] px-2 py-0.5 text-[10px] font-semibold shrink-0 cursor-pointer"
              >
                Stop
              </button>
            ) : null}
          </div>
        ) : null}

        {dictateError ? (
          <div className="mb-2 rounded-lg border border-[#D7E3D1] bg-[#E9F3E4] text-[#4D6943] px-3 py-1.5 text-xs font-medium flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 truncate">
              <MicOff className="h-3.5 w-3.5 shrink-0" />
              {dictateError}
            </span>
            <button
              type="button"
              aria-label="Dismiss dictation error"
              onClick={() => setDictateError(null)}
              className="cursor-pointer p-0.5 rounded hover:bg-white/60"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}

        <form
          onSubmit={handleFormSubmit}
          className="rounded-2xl border border-[#DFE5DA] bg-white shadow-[0_2px_14px_rgba(27,37,26,0.06)] focus-within:border-[#4D6943] focus-within:shadow-[0_4px_20px_rgba(77,105,67,0.10)] transition-all p-3 space-y-2.5"
        >
          <textarea
            ref={textareaRef}
            rows={centered ? 3 : 2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={`How can ${roleMeta.name} help you today?`}
            className="w-full bg-transparent text-sm text-[#1B251A] placeholder:text-[#8D988E] font-normal resize-none focus:outline-none leading-relaxed"
          />

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setInput("/");
                  setDismissedMenu(false);
                  textareaRef.current?.focus();
                }}
                title="Open slash commands"
                className="h-7 w-7 rounded-lg border border-transparent hover:border-[#DFE5DA] hover:bg-[#F5F9F2] text-[#768175] hover:text-[#1B251A] inline-flex items-center justify-center cursor-pointer transition-colors shrink-0"
              >
                <Plus className="h-4 w-4" />
              </button>

              <RoleSwitcher
                activeRole={activeRole}
                onSelectRole={onSelectRole}
                direction="up"
                variant="pill"
              />

              {activeModelShort ? (
                <span className="hidden sm:inline-block text-[11px] font-medium text-[#637064] truncate max-w-[160px] px-1">
                  {activeModelShort}
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={toggleDictation}
                disabled={dictatingMode === "transcribing"}
                aria-pressed={dictatingMode === "speech" || dictatingMode === "recording"}
                title={
                  dictatingMode === "speech" || dictatingMode === "recording"
                    ? "Stop dictation"
                    : `Dictate text into ${roleMeta.name} (${preferredLanguage})`
                }
                className={`h-8 rounded-lg px-2.5 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-50 ${
                  dictatingMode === "speech" || dictatingMode === "recording"
                    ? "bg-[#4D6943] text-white animate-pulse"
                    : dictatingMode === "transcribing"
                      ? "bg-[#E9F3E4] text-[#4D6943]"
                      : "text-[#667263] hover:text-[#1B251A] hover:bg-[#EEF3E9]"
                }`}
              >
                {dictatingMode === "transcribing" ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span className="hidden sm:inline">Working</span>
                  </>
                ) : dictatingMode === "speech" || dictatingMode === "recording" ? (
                  <>
                    <Square className="h-3 w-3 fill-current" />
                    <span>Stop</span>
                  </>
                ) : (
                  <>
                    <Captions className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Dictate</span>
                  </>
                )}
              </button>

              <button
                type="button"
                aria-label="Turn on mic for Voice Tutor mode"
                onClick={() => {
                  haptic.start();
                  onOpenVoiceOverlay();
                }}
                title="Turn on mic · Directly enable Voice Tutor mode"
                className={`h-8 rounded-lg px-2 text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  activeRole === "voice_duplex"
                    ? "bg-[#4D6943] text-white"
                    : "text-[#667263] hover:text-[#4D6943] hover:bg-[#E9F3E4]"
                }`}
              >
                <Mic className="h-3.5 w-3.5" />
                <AudioLines className="h-3.5 w-3.5 hidden sm:inline" />
              </button>

              {isBusy ? (
                <button
                  type="button"
                  onClick={onStop}
                  aria-label="Stop response"
                  className="h-8 px-3 rounded-lg bg-[#1B251A] hover:bg-[#2F3D2B] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="submit"
                  aria-label="Send message"
                  disabled={!input.trim()}
                  className="h-8 w-8 rounded-lg bg-[#4D6943] hover:bg-[#405A37] text-white inline-flex items-center justify-center cursor-pointer transition-colors disabled:opacity-[0.68] disabled:cursor-not-allowed"
                >
                  <ArrowUp className="h-4 w-4" strokeWidth={2.5} />
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
