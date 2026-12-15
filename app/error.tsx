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
    <div className="min-h-screen bg-[#FAF9FB] flex items-center justify-center p-4">
      <div className="brutal-card max-w-lg w-full overflow-hidden">
        <div className="bg-[#2E1434] text-white border-b border-[#4B2354] px-4 py-3 flex items-center gap-2">
          <AlertOctagon className="h-5 w-5 shrink-0 text-[#F2E5F6]" />
          <h1 className="font-display font-semibold text-base tracking-tight">
            Workspace Error Caught
          </h1>
        </div>

        <div className="p-5 bg-white space-y-4">
          <p className="text-sm text-[#141216] leading-relaxed">
            Something unexpected happened, but your study workspace is safe.
          </p>

          <div className="rounded-lg border border-[#E6E2EC] bg-[#FAF9FB] p-3 font-mono text-xs text-[#4B2354] break-words">
            {error.message || "Unexpected runtime error."}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => reset()}
              className="brutal-btn cursor-pointer bg-[#4B2354] hover:bg-[#5C2D67] text-white border-[#4B2354] px-4 py-2 text-xs inline-flex items-center gap-1.5"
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
              className="brutal-btn cursor-pointer bg-white hover:bg-[#FAF9FB] text-[#141216] px-4 py-2 text-xs"
            >
              Reload App
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
