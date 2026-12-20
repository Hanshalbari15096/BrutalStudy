"use client";

import { AlertOctagon, RotateCcw } from "lucide-react";
import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[BrutalStudy Error Boundary]:", error);
  }, [error]);

  return (
    <div className="min-h-screen bg-[#F5F9F2] flex items-center justify-center p-4">
      <div className="brutal-card max-w-lg w-full overflow-hidden">
        <div className="bg-[#1E291B] text-white border-b border-[#4D6943] px-4 py-3 flex items-center gap-2">
          <AlertOctagon className="h-5 w-5 shrink-0 text-[#E9F3E4]" />
          <h1 className="font-display font-semibold text-base tracking-tight">
            Workspace Error Caught
          </h1>
        </div>

        <div className="p-5 bg-white space-y-4">
          <p className="text-sm text-[#1B251A] leading-relaxed">
            Something unexpected happened, but your study workspace is safe.
          </p>

          <div className="rounded-lg border border-[#DFE5DA] bg-[#F5F9F2] p-3 font-mono text-xs text-[#4D6943] break-words">
            {error.message || "Unexpected runtime error."}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => reset()}
              className="brutal-btn cursor-pointer bg-[#4D6943] hover:bg-[#405A37] text-white border-[#4D6943] px-4 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Recover Session
            </button>

            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined") {
                  window.location.href = "/";
                }
              }}
              className="brutal-btn cursor-pointer bg-white hover:bg-[#F5F9F2] text-[#1B251A] px-4 py-2 text-xs"
            >
              Reload App
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
