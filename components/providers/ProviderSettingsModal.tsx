"use client";

import { CheckCircle2, KeyRound, Radio, RefreshCw, ShieldCheck, Trash2, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { FormEvent, useEffect, useState } from "react";
import { haptic } from "@/lib/haptics";
import { MOTION_EASE_OUT } from "@/lib/motion/tokens";
import type { StoredByokApiKeys } from "@/lib/store/useStudyStore";

interface ProviderSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  byokApiKeys: StoredByokApiKeys;
  onSaveApiKeys: (keys: Partial<StoredByokApiKeys>) => Promise<void>;
  fccBaseUrlOverride: string;
  fccAuthTokenOverride: string;
  fccReachable: boolean;
  fccBaseUrl: string;
  fccError: string | null;
  onSaveFccConnection: (baseUrl: string, authToken?: string) => Promise<void>;
  omniBaseUrlOverride: string;
  omniApiKeyOverride: string;
  omniReachable: boolean;
  omniBaseUrl: string;
  omniError: string | null;
  onSaveOmniConnection: (baseUrl: string, apiKey?: string) => Promise<void>;
  isLoadingModels: boolean;
  onRefreshModels: () => Promise<void>;
}

type SettingsTab = "keys" | "proxy";

export function ProviderSettingsModal({
  isOpen,
  onClose,
  byokApiKeys,
  onSaveApiKeys,
  fccBaseUrlOverride,
  fccAuthTokenOverride,
  fccReachable,
  fccBaseUrl,
  fccError,
  onSaveFccConnection,
  omniBaseUrlOverride,
  omniApiKeyOverride,
  omniReachable,
  omniBaseUrl,
  omniError,
  onSaveOmniConnection,
  isLoadingModels,
  onRefreshModels,
}: ProviderSettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>("keys");
  const [googleKey, setGoogleKey] = useState("");
  const [openaiKey, setOpenaiKey] = useState("");
  const [groqKey, setGroqKey] = useState("");
  const [fccUrl, setFccUrl] = useState("");
  const [fccToken, setFccToken] = useState("");
  const [omniUrl, setOmniUrl] = useState("");
  const [omniKey, setOmniKey] = useState("");
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (isOpen) {
      setGoogleKey(byokApiKeys.google);
      setOpenaiKey(byokApiKeys.openai);
      setGroqKey(byokApiKeys.groq);
      setFccUrl(fccBaseUrlOverride);
      setFccToken(fccAuthTokenOverride);
      setOmniUrl(omniBaseUrlOverride);
      setOmniKey(omniApiKeyOverride);
      setSavedNotice(null);
    }
  }, [
    byokApiKeys.google,
    byokApiKeys.groq,
    byokApiKeys.openai,
    fccAuthTokenOverride,
    fccBaseUrlOverride,
    isOpen,
    omniApiKeyOverride,
    omniBaseUrlOverride,
  ]);

  async function handleSaveKeys(e: FormEvent) {
    e.preventDefault();
    haptic.success();
    await onSaveApiKeys({
      google: googleKey,
      openai: openaiKey,
      groq: groqKey,
    });
    setSavedNotice("API keys saved locally in your browser.");
  }

  async function handleClearAllKeys() {
    haptic.tap();
    setGoogleKey("");
    setOpenaiKey("");
    setGroqKey("");
    await onSaveApiKeys({ google: "", openai: "", groq: "" });
    setSavedNotice("Browser API keys cleared.");
  }

  async function handleSaveProxies(e: FormEvent) {
    e.preventDefault();
    haptic.success();
    await onSaveFccConnection(fccUrl, fccToken);
    if (omniUrl.trim() || omniBaseUrlOverride) {
      await onSaveOmniConnection(omniUrl, omniKey);
    }
    setSavedNotice("Proxy settings updated.");
  }

  const configuredKeysCount = [
    byokApiKeys.google,
    byokApiKeys.openai,
    byokApiKeys.groq,
  ].filter((k) => Boolean(k.trim())).length;

  return (
    <AnimatePresence>
      {isOpen ? (
        <motion.div
          key="provider-settings-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: MOTION_EASE_OUT }}
          className="no-print fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <motion.div
            key="provider-settings-card"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 8 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
            className="brutal-card w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden bg-white"
          >
            {/* Header */}
            <div className="border-b border-[#E6E2EC] bg-[#141216] text-white px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[#D8B8E2]" />
                <h2 className="font-display font-semibold text-sm">
                  AI Provider &amp; API Key Settings
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close provider settings"
                onClick={() => {
                  haptic.tap();
                  onClose();
                }}
                className="p-1 text-white/70 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Tabs */}
            <div className="border-b border-[#E6E2EC] bg-[#FAF9FB] px-4 py-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveTab("keys")}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                    activeTab === "keys"
                      ? "bg-[#4B2354] text-white"
                      : "bg-white border border-[#E6E2EC] text-[#6B6671] hover:text-[#141216]"
                  }`}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  API Keys (Vercel BYOK)
                  {configuredKeysCount > 0 ? (
                    <span className="rounded px-1 bg-white/20 text-[10px] font-mono">
                      {configuredKeysCount}
                    </span>
                  ) : null}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("proxy")}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                    activeTab === "proxy"
                      ? "bg-[#4B2354] text-white"
                      : "bg-white border border-[#E6E2EC] text-[#6B6671] hover:text-[#141216]"
                  }`}
                >
                  <Radio className="h-3.5 w-3.5" />
                  FCC &amp; Proxy
                  {fccReachable || omniReachable ? (
                    <span className="h-2 w-2 rounded-full bg-[#34D399]" />
                  ) : null}
                </button>
              </div>

              <button
                type="button"
                onClick={() => void onRefreshModels()}
                disabled={isLoadingModels}
                className="brutal-btn bg-white text-[#141216] px-2.5 py-1 text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3 w-3 ${isLoadingModels ? "animate-spin" : ""}`}
                />
                Refresh Models
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              {savedNotice ? (
                <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] text-[#166534] px-3 py-2 font-mono text-[11px] flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{savedNotice}</span>
                </div>
              ) : null}

              {activeTab === "keys" ? (
                <form onSubmit={(e) => void handleSaveKeys(e)} className="space-y-3.5">
                  <div className="rounded-lg border border-[#E6E2EC] bg-[#FAF9FB] p-3 text-[11px] text-[#6B6671] flex items-start gap-2">
                    <ShieldCheck className="h-4 w-4 text-[#4B2354] shrink-0 mt-0.5" />
                    <div>
                      Use your own API key on the hosted Vercel site without any server config. Keys are saved{" "}
                      <span className="font-semibold text-[#141216]">only in your browser&apos;s localStorage</span>{" "}
                      and sent only with your chat/voice requests.
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="font-mono text-[11px] font-semibold uppercase text-[#141216]">
                        Google Gemini API Key
                      </label>
                      {byokApiKeys.google ? (
                        <span className="font-mono text-[10px] text-[#166534] bg-[#F0FDF4] border border-[#BBF7D0] px-1.5 py-0.5 rounded">
                          Saved
                        </span>
                      ) : null}
                    </div>
                    <input
                      type="password"
                      value={googleKey}
                      onChange={(e) => setGoogleKey(e.target.value)}
                      placeholder="AIza... (unlocks Gemini 2.5 Flash & Live Voice)"
                      autoComplete="off"
                      className="brutal-input w-full px-3 py-2 font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="font-mono text-[11px] font-semibold uppercase text-[#141216]">
                        OpenAI API Key
                      </label>
                      {byokApiKeys.openai ? (
                        <span className="font-mono text-[10px] text-[#166534] bg-[#F0FDF4] border border-[#BBF7D0] px-1.5 py-0.5 rounded">
                          Saved
                        </span>
                      ) : null}
                    </div>
                    <input
                      type="password"
                      value={openaiKey}
                      onChange={(e) => setOpenaiKey(e.target.value)}
                      placeholder="sk-... (unlocks gpt-4o-mini)"
                      autoComplete="off"
                      className="brutal-input w-full px-3 py-2 font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="font-mono text-[11px] font-semibold uppercase text-[#141216]">
                        Groq API Key
                      </label>
                      {byokApiKeys.groq ? (
                        <span className="font-mono text-[10px] text-[#166534] bg-[#F0FDF4] border border-[#BBF7D0] px-1.5 py-0.5 rounded">
                          Saved
                        </span>
                      ) : null}
                    </div>
                    <input
                      type="password"
                      value={groqKey}
                      onChange={(e) => setGroqKey(e.target.value)}
                      placeholder="gsk_... (unlocks Llama 3.3 70B Versatile)"
                      autoComplete="off"
                      className="brutal-input w-full px-3 py-2 font-mono text-xs"
                    />
                  </div>

                  <div className="pt-2 flex items-center justify-between gap-2 border-t border-[#E6E2EC]">
                    <button
                      type="button"
                      onClick={() => void handleClearAllKeys()}
                      className="brutal-btn bg-white text-[#6B6671] hover:text-[#B91C1C] px-3 py-2 text-xs inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Clear Keys
                    </button>
                    <button
                      type="submit"
                      disabled={isLoadingModels}
                      className="brutal-btn bg-[#4B2354] hover:bg-[#5C2D67] text-white border-[#4B2354] px-4 py-2 text-xs cursor-pointer disabled:opacity-50"
                    >
                      Save &amp; Unlock Models
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={(e) => void handleSaveProxies(e)} className="space-y-4">
                  {/* FCC Section */}
                  <div className="rounded-xl border border-[#E6E2EC] bg-[#FAF9FB] p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-display font-semibold text-xs text-[#141216]">
                        FCC (free-claude-code) Multi-Model Proxy
                      </span>
                      <span
                        className={`font-mono text-[10px] font-semibold px-2 py-0.5 rounded border ${
                          fccReachable
                            ? "bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]"
                            : "bg-white text-[#6B6671] border-[#E6E2EC]"
                        }`}
                      >
                        {fccReachable ? "FCC: ON" : "FCC: STANDBY"}
                      </span>
                    </div>

                    <p className="font-mono text-[11px] text-[#6B6671] leading-relaxed">
                      For a live demo from Vercel, expose your local FCC server with{" "}
                      <code className="bg-white border border-[#E6E2EC] px-1 py-0.5 rounded text-[#141216]">
                        cloudflared tunnel --url http://127.0.0.1:8082
                      </code>{" "}
                      and paste the public HTTPS URL below.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="url"
                        value={fccUrl}
                        onChange={(e) => setFccUrl(e.target.value)}
                        placeholder="https://xxx.trycloudflare.com"
                        className="brutal-input sm:col-span-2 px-2.5 py-1.5 font-mono text-xs bg-white"
                      />
                      <input
                        type="text"
                        value={fccToken}
                        onChange={(e) => setFccToken(e.target.value)}
                        placeholder="Token (freecc)"
                        className="brutal-input px-2.5 py-1.5 font-mono text-xs bg-white"
                      />
                    </div>

                    {fccError ? (
                      <p className="font-mono text-[11px] text-[#B91C1C]">
                        {fccError}
                      </p>
                    ) : fccBaseUrl ? (
                      <p className="font-mono text-[10px] text-[#6B6671] truncate">
                        Active target: {fccBaseUrl}
                      </p>
                    ) : null}
                  </div>

                  {/* OmniRoute Section */}
                  <div className="rounded-xl border border-[#E6E2EC] bg-[#FAF9FB] p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-display font-semibold text-xs text-[#141216]">
                        OmniRoute Gateway (Optional)
                      </span>
                      <span
                        className={`font-mono text-[10px] font-semibold px-2 py-0.5 rounded border ${
                          omniReachable
                            ? "bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]"
                            : "bg-white text-[#6B6671] border-[#E6E2EC]"
                        }`}
                      >
                        {omniReachable ? "OMNI: ON" : "OMNI: OFF"}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="url"
                        value={omniUrl}
                        onChange={(e) => setOmniUrl(e.target.value)}
                        placeholder="https://omniroute-tunnel..."
                        className="brutal-input sm:col-span-2 px-2.5 py-1.5 font-mono text-xs bg-white"
                      />
                      <input
                        type="password"
                        value={omniKey}
                        onChange={(e) => setOmniKey(e.target.value)}
                        placeholder="OmniRoute Key"
                        className="brutal-input px-2.5 py-1.5 font-mono text-xs bg-white"
                      />
                    </div>

                    {omniError ? (
                      <p className="font-mono text-[11px] text-[#B91C1C]">
                        {omniError}
                      </p>
                    ) : omniBaseUrl ? (
                      <p className="font-mono text-[10px] text-[#6B6671] truncate">
                        Active target: {omniBaseUrl}
                      </p>
                    ) : null}
                  </div>

                  <div className="pt-2 flex items-center justify-between gap-2 border-t border-[#E6E2EC]">
                    <button
                      type="button"
                      onClick={() => {
                        setFccUrl("");
                        setFccToken("");
                        setOmniUrl("");
                        setOmniKey("");
                        void onSaveFccConnection("", "");
                        void onSaveOmniConnection("", "");
                        setSavedNotice("Proxy overrides cleared.");
                      }}
                      className="brutal-btn bg-white text-[#6B6671] hover:text-[#141216] px-3 py-2 text-xs cursor-pointer"
                    >
                      Reset Proxies
                    </button>
                    <button
                      type="submit"
                      disabled={isLoadingModels}
                      className="brutal-btn bg-[#4B2354] hover:bg-[#5C2D67] text-white border-[#4B2354] px-4 py-2 text-xs cursor-pointer disabled:opacity-50"
                    >
                      Connect &amp; Discover Models
                    </button>
                  </div>
                </form>
              )}
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
