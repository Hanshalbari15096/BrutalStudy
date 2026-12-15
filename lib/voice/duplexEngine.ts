"use client";

import { GoogleGenAI, Modality, type LiveServerMessage, type Session } from "@google/genai";

export type DuplexState =
  | "idle"
  | "connecting"
  | "listening"
  | "speaking"
  | "interrupted"
  | "error";

export interface VoiceTranscriptEntry {
  id: string;
  speaker: "user" | "assistant" | "tool";
  text: string;
  timestamp: number;
}

export interface DuplexEngineCallbacks {
  onStateChange: (state: DuplexState) => void;
  onTranscript: (entry: VoiceTranscriptEntry) => void;
  onToolCall: (name: string, args: Record<string, unknown>) => Promise<void> | void;
  onError: (message: string, suggestPtt?: boolean) => void;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToFloat32Pcm(base64: string): Float32Array {
  const binary = atob(base64);
  const byteLen = binary.length;
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i += 1) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

export class VoiceDuplexEngine {
  private callbacks: DuplexEngineCallbacks;
  private session: Session | null = null;
  private micStream: MediaStream | null = null;
  private captureCtx: AudioContext | null = null;
  private playbackCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextPlayTime = 0;
  private isAssistantSpeaking = false;
  private speechFrameStreak = 0;
  private interruptedTimer: number | null = null;
  private state: DuplexState = "idle";
  private isMuted = false;

  constructor(callbacks: DuplexEngineCallbacks) {
    this.callbacks = callbacks;
  }

  private setState(next: DuplexState) {
    this.state = next;
    this.callbacks.onStateChange(next);
  }

  setMuted(muted: boolean) {
    this.isMuted = muted;
  }

  getWaveformLevels(): number[] {
    if (!this.analyser) {
      if (this.isAssistantSpeaking) {
        return [0.45, 0.8, 0.6, 0.9, 0.5];
      }
      return [0.1, 0.1, 0.1, 0.1, 0.1];
    }

    const bins = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(bins);
    const bucketSize = Math.max(1, Math.floor(bins.length / 5));
    const levels: number[] = [];

    for (let i = 0; i < 5; i += 1) {
      let sum = 0;
      const start = i * bucketSize;
      for (let j = 0; j < bucketSize; j += 1) {
        sum += bins[start + j] ?? 0;
      }
      const norm = Math.min(1, Math.max(0.08, sum / (bucketSize * 200)));
      levels.push(this.isAssistantSpeaking ? Math.max(norm, 0.35) : norm);
    }
    return levels;
  }

  /**
   * Immediately halts all queued 24kHz AudioBufferSourceNodes (< 80ms barge-in flush).
   */
  flushPlaybackQueue(triggerFlash = true) {
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore already-stopped nodes
      }
    }
    this.activeSources.clear();
    this.nextPlayTime = 0;
    this.isAssistantSpeaking = false;

    if (triggerFlash && this.state !== "idle") {
      if (this.interruptedTimer !== null) {
        window.clearTimeout(this.interruptedTimer);
      }
      this.setState("interrupted");
      this.interruptedTimer = window.setTimeout(() => {
        if (this.state === "interrupted") {
          this.setState("listening");
        }
      }, 600);
    }
  }

  private enqueueOutputAudio(base64Pcm: string) {
    if (!this.playbackCtx) return;
    if (this.playbackCtx.state === "suspended") {
      void this.playbackCtx.resume();
    }

    const float32 = base64ToFloat32Pcm(base64Pcm);
    if (float32.length === 0) return;

    const buffer = this.playbackCtx.createBuffer(1, float32.length, 24000);
    buffer.copyToChannel(new Float32Array(float32), 0);

    const source = this.playbackCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.playbackCtx.destination);

    const now = this.playbackCtx.currentTime;
    const startAt = Math.max(now + 0.01, this.nextPlayTime);
    this.nextPlayTime = startAt + buffer.duration;

    this.activeSources.add(source);
    this.isAssistantSpeaking = true;
    if (this.state !== "interrupted") {
      this.setState("speaking");
    }

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.isAssistantSpeaking = false;
        if (this.state === "speaking") {
          this.setState("listening");
        }
      }
    };

    source.start(startAt);
  }

  private async handleServerMessage(msg: LiveServerMessage) {
    const content = msg.serverContent;

    if (content?.interrupted) {
      this.flushPlaybackQueue(true);
    }

    if (content?.inputTranscription?.text?.trim()) {
      this.callbacks.onTranscript({
        id: crypto.randomUUID(),
        speaker: "user",
        text: content.inputTranscription.text.trim(),
        timestamp: Date.now(),
      });
    }

    if (content?.outputTranscription?.text?.trim()) {
      this.callbacks.onTranscript({
        id: crypto.randomUUID(),
        speaker: "assistant",
        text: content.outputTranscription.text.trim(),
        timestamp: Date.now(),
      });
    }

    if (content?.modelTurn?.parts) {
      for (const part of content.modelTurn.parts) {
        if (part.inlineData?.data) {
          this.enqueueOutputAudio(part.inlineData.data);
        }
      }
    }

    if (msg.toolCall?.functionCalls && this.session) {
      for (const call of msg.toolCall.functionCalls) {
        const name = call.name ?? "";
        const args = (call.args ?? {}) as Record<string, unknown>;
        await this.callbacks.onToolCall(name, args);

        this.callbacks.onTranscript({
          id: crypto.randomUUID(),
          speaker: "tool",
          text: `Executed ${name}(${JSON.stringify(args)})`,
          timestamp: Date.now(),
        });

        this.session.sendToolResponse({
          functionResponses: [
            {
              id: call.id,
              name,
              response: { ok: true, status: "Executed on student UI." },
            },
          ],
        });
      }
    }
  }

  async connect(params: {
    chatId: string;
    preferredLanguage: string;
    googleApiKey?: string;
  }) {
    await this.disconnect();
    this.setState("connecting");

    try {
      const tokenRes = await fetch("/api/voice/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chatId: params.chatId,
          preferredLanguage: params.preferredLanguage,
          ...(params.googleApiKey?.trim()
            ? { googleApiKey: params.googleApiKey.trim() }
            : {}),
        }),
      });

      const tokenData = (await tokenRes.json()) as {
        token?: string;
        model?: string;
        apiVersion?: string;
        error?: string;
      };

      if (!tokenRes.ok || !tokenData.token) {
        throw new Error(tokenData.error || "Failed to acquire voice session token.");
      }

      // Initialize capture & playback audio contexts + mic
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: 16000,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      try {
        this.captureCtx = new AudioContext({ sampleRate: 16000 });
      } catch {
        this.captureCtx = new AudioContext();
      }
      try {
        this.playbackCtx = new AudioContext({ sampleRate: 24000 });
      } catch {
        this.playbackCtx = new AudioContext();
      }

      await this.captureCtx.audioWorklet.addModule("/audio/pcm-processor.js");

      const source = this.captureCtx.createMediaStreamSource(this.micStream);
      this.analyser = this.captureCtx.createAnalyser();
      this.analyser.fftSize = 64;
      this.workletNode = new AudioWorkletNode(
        this.captureCtx,
        "pcm-16k-processor"
      );

      // Silent sink keeps AudioWorklet active in Chromium without echoing mic
      const silentGain = this.captureCtx.createGain();
      silentGain.gain.value = 0;

      source.connect(this.analyser);
      source.connect(this.workletNode);
      this.workletNode.connect(silentGain);
      silentGain.connect(this.captureCtx.destination);

      const ai = new GoogleGenAI({
        apiKey: tokenData.token,
        apiVersion: tokenData.apiVersion || "v1alpha",
      });

      let opened = false;
      const handshakeWatchdog = window.setTimeout(() => {
        if (!opened) {
          this.callbacks.onError(
            "Live voice connection timed out (restrictive network). Try Push-to-Talk fallback.",
            true
          );
          void this.disconnect();
        }
      }, 4500);

      this.session = await ai.live.connect({
        model: tokenData.model || "gemini-3.8-live",
        config: {
          responseModalities: [Modality.AUDIO],
        },
        callbacks: {
          onopen: () => {
            opened = true;
            window.clearTimeout(handshakeWatchdog);
            this.setState("listening");
          },
          onmessage: (message) => {
            void this.handleServerMessage(message);
          },
          onerror: (err) => {
            window.clearTimeout(handshakeWatchdog);
            this.setState("error");
            this.callbacks.onError(
              err.message || "Realtime voice socket error.",
              true
            );
          },
          onclose: () => {
            window.clearTimeout(handshakeWatchdog);
            if (this.state !== "idle" && this.state !== "error") {
              this.setState("idle");
            }
          },
        },
      });

      this.workletNode.port.onmessage = (event) => {
        if (this.isMuted || !this.session) return;
        const { pcmBuffer, rms } = event.data as {
          pcmBuffer: ArrayBuffer;
          rms: number;
        };

        // Client-side instant barge-in VAD (< 80ms) while AI is speaking
        if (this.isAssistantSpeaking) {
          if (rms > 0.045) {
            this.speechFrameStreak += 1;
            if (this.speechFrameStreak >= 2) {
              this.speechFrameStreak = 0;
              this.flushPlaybackQueue(true);
            }
          } else {
            this.speechFrameStreak = 0;
          }
        } else {
          this.speechFrameStreak = 0;
        }

        const base64 = arrayBufferToBase64(pcmBuffer);
        this.session.sendRealtimeInput({
          audio: {
            data: base64,
            mimeType: "audio/pcm;rate=16000",
          },
        });
      };
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not start live voice session.";
      this.setState("error");
      this.callbacks.onError(msg, true);
      await this.disconnect(true);
    }
  }

  sendTextTurn(text: string) {
    if (!this.session || !text.trim()) return;
    if (this.isAssistantSpeaking) {
      this.flushPlaybackQueue(true);
    }
    this.session.sendClientContent({
      turns: text.trim(),
      turnComplete: true,
    });
    this.callbacks.onTranscript({
      id: crypto.randomUUID(),
      speaker: "user",
      text: text.trim(),
      timestamp: Date.now(),
    });
  }

  async disconnect(preserveErrorState = false) {
    if (this.interruptedTimer !== null) {
      window.clearTimeout(this.interruptedTimer);
      this.interruptedTimer = null;
    }

    this.flushPlaybackQueue(false);

    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
      this.workletNode = null;
    }

    if (this.session) {
      try {
        this.session.close();
      } catch {
        // ignore close error
      }
      this.session = null;
    }

    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }

    if (this.captureCtx) {
      try {
        await this.captureCtx.close();
      } catch {
        // ignore
      }
      this.captureCtx = null;
    }

    if (this.playbackCtx) {
      try {
        await this.playbackCtx.close();
      } catch {
        // ignore
      }
      this.playbackCtx = null;
    }

    this.analyser = null;
    if (!preserveErrorState) {
      this.setState("idle");
    }
  }
}
