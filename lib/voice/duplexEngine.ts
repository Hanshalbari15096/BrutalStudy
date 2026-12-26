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
  isDelta?: boolean;
}

export interface DuplexEngineCallbacks {
  onStateChange: (state: DuplexState) => void;
  onTranscript: (entry: VoiceTranscriptEntry) => void;
  onTurnComplete?: () => void;
  onAssistantAudio?: (pcm24k: Float32Array) => void;
  onToolCall: (name: string, args: Record<string, unknown>) => Promise<void> | void;
  onUseOmniRoute?: (message: string) => void;
  onProviderResolved?: (provider: "omniroute" | "gemini") => void;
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
  private playbackBus: AudioNode | null = null;
  private analyser: AnalyserNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextPlayTime = 0;
  private turnAudioChunks: Float32Array[] = [];
  private isAssistantSpeaking = false;
  private playbackStartedAt = 0;
  private speechFrameStreak = 0;
  private interruptedTimer: number | null = null;
  private handshakeWatchdog: number | null = null;
  private connectionId = 0;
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
    const wasPlaying = this.isAssistantSpeaking || this.activeSources.size > 0;
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // ignore already-stopped nodes
      }
    }
    this.activeSources.clear();
    this.nextPlayTime = 0;
    this.isAssistantSpeaking = false;
    this.playbackStartedAt = 0;

    if (triggerFlash && wasPlaying && this.state !== "idle") {
      if (this.interruptedTimer !== null) {
        window.clearTimeout(this.interruptedTimer);
      }
      this.setState("interrupted");
      this.interruptedTimer = window.setTimeout(() => {
        if (this.state === "interrupted") {
          this.setState("listening");
        }
      }, 500);
    }
  }

  private enqueueOutputAudio(base64Pcm: string) {
    if (!this.playbackCtx) return;
    if (this.playbackCtx.state === "suspended") {
      void this.playbackCtx.resume();
    }

    const float32 = base64ToFloat32Pcm(base64Pcm);
    if (float32.length === 0) return;
    this.turnAudioChunks.push(float32);

    const buffer = this.playbackCtx.createBuffer(1, float32.length, 24000);
    buffer.copyToChannel(new Float32Array(float32), 0);

    const source = this.playbackCtx.createBufferSource();
    source.buffer = buffer;
    // Route through smoothed compressor bus to prevent sudden high/low volume jumps
    source.connect(this.playbackBus ?? this.playbackCtx.destination);

    const now = this.playbackCtx.currentTime;
    // 180ms initial jitter buffer on fresh bursts prevents choppy/glitchy playback over Wi-Fi
    const isFreshBurst = this.nextPlayTime <= now + 0.01;
    const startAt = isFreshBurst ? now + 0.18 : this.nextPlayTime;
    this.nextPlayTime = startAt + buffer.duration;

    if (!this.isAssistantSpeaking) {
      this.playbackStartedAt = performance.now();
    }

    this.activeSources.add(source);
    this.isAssistantSpeaking = true;
    if (this.state !== "interrupted") {
      this.setState("speaking");
    }

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.isAssistantSpeaking = false;
        this.playbackStartedAt = 0;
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
      this.callbacks.onTurnComplete?.();
    }

    const rawInput = content?.inputTranscription?.text;
    if (typeof rawInput === "string" && rawInput.length > 0) {
      this.callbacks.onTranscript({
        id: crypto.randomUUID(),
        speaker: "user",
        text: rawInput,
        timestamp: Date.now(),
        isDelta: true,
      });
    }

    const rawOutput = content?.outputTranscription?.text;
    if (typeof rawOutput === "string" && rawOutput.length > 0) {
      this.callbacks.onTranscript({
        id: crypto.randomUUID(),
        speaker: "assistant",
        text: rawOutput,
        timestamp: Date.now(),
        isDelta: true,
      });
    }

    if (content?.turnComplete) {
      if (this.turnAudioChunks.length > 0) {
        const total = this.turnAudioChunks.reduce((sum, c) => sum + c.length, 0);
        const merged = new Float32Array(total);
        let offset = 0;
        for (const chunk of this.turnAudioChunks) {
          merged.set(chunk, offset);
          offset += chunk.length;
        }
        this.turnAudioChunks = [];
        this.callbacks.onAssistantAudio?.(merged);
      }
      this.callbacks.onTurnComplete?.();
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

  async connect(params: { chatId: string; preferredLanguage: string }) {
    await this.disconnect();
    const myConnId = ++this.connectionId;
    this.setState("connecting");

    try {
      const tokenRes = await fetch("/api/voice/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chatId: params.chatId,
          preferredLanguage: params.preferredLanguage,
          forceGeminiLive: true,
        }),
      });

      if (myConnId !== this.connectionId) return;

      const tokenData = (await tokenRes.json()) as {
        token?: string;
        model?: string;
        apiVersion?: string;
        useOmniRoute?: boolean;
        providerUsed?: "omniroute" | "gemini";
        message?: string;
        error?: string;
      };

      if (tokenData.useOmniRoute) {
        this.callbacks.onProviderResolved?.("omniroute");
        this.callbacks.onUseOmniRoute?.(
          tokenData.message ||
            "OmniRoute is active — Voice Tutor is using OmniRoute instead of your Gemini key."
        );
        await this.disconnect();
        return;
      }

      if (!tokenRes.ok || !tokenData.token) {
        throw new Error(tokenData.error || "Failed to acquire voice session token.");
      }

      this.callbacks.onProviderResolved?.(tokenData.providerUsed ?? "gemini");

      // Initialize capture & playback audio contexts + mic
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: 16000,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          // Disable AGC to stop Chrome/Windows from pumping volume high and low
          autoGainControl: false,
        },
      });

      if (myConnId !== this.connectionId) {
        for (const t of micStream.getTracks()) t.stop();
        return;
      }
      this.micStream = micStream;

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

      // Smooth output dynamics so tutor volume stays even (no sudden high/low swings)
      const compressor = this.playbackCtx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 18;
      compressor.ratio.value = 3;
      compressor.attack.value = 0.01;
      compressor.release.value = 0.18;
      compressor.connect(this.playbackCtx.destination);
      this.playbackBus = compressor;

      if (this.captureCtx.state === "suspended") {
        void this.captureCtx.resume();
      }
      if (this.playbackCtx.state === "suspended") {
        void this.playbackCtx.resume();
      }

      await this.captureCtx.audioWorklet.addModule("/audio/pcm-processor.js");
      if (myConnId !== this.connectionId) return;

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
      this.handshakeWatchdog = window.setTimeout(() => {
        if (!opened && myConnId === this.connectionId) {
          this.callbacks.onError(
            "Live voice connection timed out. Try Push-to-Talk fallback.",
            true
          );
          void this.disconnect();
        }
      }, 12000);

      const session = await ai.live.connect({
        model: tokenData.model || "gemini-3.8-live",
        config: {
          responseModalities: [Modality.AUDIO],
        },
        callbacks: {
          onopen: () => {
            if (myConnId !== this.connectionId) return;
            opened = true;
            if (this.handshakeWatchdog !== null) {
              window.clearTimeout(this.handshakeWatchdog);
              this.handshakeWatchdog = null;
            }
            this.setState("listening");
          },
          onmessage: (message) => {
            if (myConnId !== this.connectionId) return;
            void this.handleServerMessage(message);
          },
          onerror: (err) => {
            if (myConnId !== this.connectionId) return;
            if (this.handshakeWatchdog !== null) {
              window.clearTimeout(this.handshakeWatchdog);
              this.handshakeWatchdog = null;
            }
            this.setState("error");
            this.callbacks.onError(
              err.message || "Realtime voice socket error.",
              true
            );
          },
          onclose: () => {
            if (myConnId !== this.connectionId) return;
            if (this.handshakeWatchdog !== null) {
              window.clearTimeout(this.handshakeWatchdog);
              this.handshakeWatchdog = null;
            }
            if (this.state !== "idle" && this.state !== "error") {
              this.setState("idle");
            }
          },
        },
      });

      if (myConnId !== this.connectionId) {
        try {
          session.close();
        } catch {
          // ignore
        }
        return;
      }
      this.session = session;

      this.workletNode.port.onmessage = (event) => {
        if (this.isMuted || !this.session || myConnId !== this.connectionId) return;
        const { pcmBuffer, rms } = event.data as {
          pcmBuffer: ArrayBuffer;
          rms: number;
        };

        // Client-side barge-in VAD with higher threshold + 250ms startup cooldown
        // so laptop speaker echo or clicks don't self-interrupt the tutor mid-sentence.
        if (
          this.isAssistantSpeaking &&
          performance.now() - this.playbackStartedAt > 250
        ) {
          if (rms > 0.11) {
            this.speechFrameStreak += 1;
            if (this.speechFrameStreak >= 6) {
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
        try {
          this.session.sendRealtimeInput({
            audio: {
              data: base64,
              mimeType: "audio/pcm;rate=16000",
            },
          });
        } catch {
          // ignore send errors while socket is closing
        }
      };
    } catch (err) {
      if (myConnId !== this.connectionId) return;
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
    this.connectionId += 1;

    if (this.handshakeWatchdog !== null) {
      window.clearTimeout(this.handshakeWatchdog);
      this.handshakeWatchdog = null;
    }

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
      this.playbackBus = null;
    }

    this.analyser = null;
    if (!preserveErrorState) {
      this.setState("idle");
    }
  }
}
