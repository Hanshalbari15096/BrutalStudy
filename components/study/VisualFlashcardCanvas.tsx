"use client";

import katex from "katex";
import { Check, Heart, Star } from "lucide-react";
import React, { useMemo } from "react";
import {
  COLOR_THEMES,
  type CardColor,
  type VisualDiagram,
  type VisualFlashcard,
} from "@/lib/study/visualFlashcard";

function renderKatexInline(tex: string, displayMode = false): string {
  try {
    return katex.renderToString(tex, {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return tex;
  }
}

/**
 * Parses lightweight inline formatting used by our handwritten cards:
 * - `$latex$` rendered via KaTeX
 * - `**bold**` bold ink
 * - `*highlight*` pastel/accent underlined or colored key term
 */
function RichHandText({
  text,
  accentColor,
}: {
  text: string;
  accentColor: string;
}) {
  const parts = useMemo(() => {
    const tokens: Array<{ type: "text" | "math" | "bold" | "hl"; value: string }> = [];
    const regex = /(\$[^$]+\$|\*\*[^*]+\*\*|\*[^*]+\*)/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        tokens.push({ type: "text", value: text.slice(lastIndex, match.index) });
      }
      const raw = match[0];
      if (raw.startsWith("$") && raw.endsWith("$")) {
        tokens.push({ type: "math", value: raw.slice(1, -1) });
      } else if (raw.startsWith("**") && raw.endsWith("**")) {
        tokens.push({ type: "bold", value: raw.slice(2, -2) });
      } else if (raw.startsWith("*") && raw.endsWith("*")) {
        tokens.push({ type: "hl", value: raw.slice(1, -1) });
      }
      lastIndex = match.index + raw.length;
    }

    if (lastIndex < text.length) {
      tokens.push({ type: "text", value: text.slice(lastIndex) });
    }
    return tokens;
  }, [text]);

  return (
    <>
      {parts.map((part, idx) => {
        if (part.type === "math") {
          return (
            <span
              key={idx}
              className="inline-block align-middle mx-0.5 text-[0.9em]"
              dangerouslySetInnerHTML={{
                __html: renderKatexInline(part.value, false),
              }}
            />
          );
        }
        if (part.type === "bold") {
          return (
            <strong key={idx} className="font-bold text-[#1A1820]">
              {part.value}
            </strong>
          );
        }
        if (part.type === "hl") {
          return (
            <span
              key={idx}
              className="font-semibold underline decoration-wavy decoration-1 underline-offset-2"
              style={{ color: accentColor }}
            >
              {part.value}
            </span>
          );
        }
        return <React.Fragment key={idx}>{part.value}</React.Fragment>;
      })}
    </>
  );
}

function DoodleDiagram({
  diagram,
  color,
}: {
  diagram: VisualDiagram;
  color: CardColor;
}) {
  const theme = COLOR_THEMES[color];
  const labels = diagram.labels ?? [];

  if (!diagram.kind || diagram.kind === "none") return null;

  const renderSvg = () => {
    switch (diagram.kind) {
      case "charge_interaction":
        return (
          <svg viewBox="0 0 132 70" className="w-[126px] h-auto shrink-0">
            {/* + <--> + repel */}
            <circle cx="16" cy="14" r="9" fill="#FFF0F0" stroke="#D9534F" strokeWidth="1.6" />
            <text x="16" y="18" textAnchor="middle" fontSize="13" fontWeight="700" fill="#D9534F">+</text>
            <line x1="31" y1="14" x2="101" y2="14" stroke="#D9534F" strokeWidth="1.4" strokeDasharray="3.5 2.5" />
            <path d="M36 10 L30 14 L36 18" fill="none" stroke="#D9534F" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M96 10 L102 14 L96 18" fill="none" stroke="#D9534F" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="116" cy="14" r="9" fill="#FFF0F0" stroke="#D9534F" strokeWidth="1.6" />
            <text x="116" y="18" textAnchor="middle" fontSize="13" fontWeight="700" fill="#D9534F">+</text>

            {/* - <--> - repel */}
            <circle cx="16" cy="36" r="9" fill="#EFF6FF" stroke="#3B82F6" strokeWidth="1.6" />
            <text x="16" y="40" textAnchor="middle" fontSize="14" fontWeight="700" fill="#3B82F6">−</text>
            <line x1="31" y1="36" x2="101" y2="36" stroke="#3B82F6" strokeWidth="1.4" strokeDasharray="3.5 2.5" />
            <path d="M36 32 L30 36 L36 40" fill="none" stroke="#3B82F6" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M96 32 L102 36 L96 40" fill="none" stroke="#3B82F6" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="116" cy="36" r="9" fill="#EFF6FF" stroke="#3B82F6" strokeWidth="1.6" />
            <text x="116" y="40" textAnchor="middle" fontSize="14" fontWeight="700" fill="#3B82F6">−</text>

            {/* + --> <-- - attract */}
            <circle cx="16" cy="58" r="9" fill="#FFF0F0" stroke="#D9534F" strokeWidth="1.6" />
            <text x="16" y="62" textAnchor="middle" fontSize="13" fontWeight="700" fill="#D9534F">+</text>
            <line x1="31" y1="58" x2="101" y2="58" stroke="#4D9E59" strokeWidth="1.6" />
            <path d="M51 54 L57 58 L51 62" fill="none" stroke="#4D9E59" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M81 54 L75 58 L81 62" fill="none" stroke="#4D9E59" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="116" cy="58" r="9" fill="#EFF6FF" stroke="#3B82F6" strokeWidth="1.6" />
            <text x="116" y="62" textAnchor="middle" fontSize="14" fontWeight="700" fill="#3B82F6">−</text>
          </svg>
        );

      case "induction":
        return (
          <svg viewBox="0 0 132 72" className="w-[126px] h-auto shrink-0">
            {/* Negatively charged rod */}
            <g transform="rotate(-38 26 30)">
              <rect x="6" y="23" width="40" height="12" rx="6" fill="#D9F2D9" stroke="#2D3748" strokeWidth="1.5" />
              <line x1="14" y1="23" x2="10" y2="35" stroke="#5AA869" strokeWidth="1.2" />
              <line x1="22" y1="23" x2="18" y2="35" stroke="#5AA869" strokeWidth="1.2" />
              <line x1="30" y1="23" x2="26" y2="35" stroke="#5AA869" strokeWidth="1.2" />
              <line x1="38" y1="23" x2="34" y2="35" stroke="#5AA869" strokeWidth="1.2" />
            </g>
            <text x="10" y="16" fontSize="11" fontWeight="700" fill="#2D3748">−</text>
            <text x="20" y="12" fontSize="11" fontWeight="700" fill="#2D3748">−</text>
            <text x="32" y="18" fontSize="11" fontWeight="700" fill="#2D3748">−</text>
            {/* Dashed arrow */}
            <line x1="48" y1="28" x2="66" y2="28" stroke="#2D3748" strokeWidth="1.3" strokeDasharray="3 2.5" />
            <path d="M62 24 L67 28 L62 32" fill="none" stroke="#2D3748" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
            {/* Neutral sphere on stand */}
            <circle cx="96" cy="28" r="22" fill="#F8FBFF" stroke="#2D3748" strokeWidth="1.5" />
            <text x="81" y="21" fontSize="11" fontWeight="700" fill="#D9534F">+</text>
            <text x="79" y="32" fontSize="11" fontWeight="700" fill="#D9534F">+</text>
            <text x="82" y="42" fontSize="11" fontWeight="700" fill="#D9534F">+</text>
            <text x="106" y="21" fontSize="12" fontWeight="700" fill="#3B82F6">−</text>
            <text x="108" y="32" fontSize="12" fontWeight="700" fill="#3B82F6">−</text>
            <text x="105" y="42" fontSize="12" fontWeight="700" fill="#3B82F6">−</text>
            <line x1="96" y1="50" x2="96" y2="63" stroke="#2D3748" strokeWidth="1.8" />
            <ellipse cx="96" cy="65" rx="16" ry="4" fill="#DCEBFA" stroke="#2D3748" strokeWidth="1.4" />
          </svg>
        );

      case "field_lines":
        return (
          <svg viewBox="0 0 92 84" className="w-[88px] h-auto shrink-0">
            <circle cx="46" cy="42" r="10" fill="#FFF0F0" stroke="#D9534F" strokeWidth="1.6" />
            <text x="46" y="46" textAnchor="middle" fontSize="13" fontWeight="700" fill="#D9534F">+</text>
            {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
              const rad = (deg * Math.PI) / 180;
              const x1 = 46 + Math.cos(rad) * 14;
              const y1 = 42 + Math.sin(rad) * 14;
              const x2 = 46 + Math.cos(rad) * 34;
              const y2 = 42 + Math.sin(rad) * 34;
              const ax = 46 + Math.cos(rad) * 28;
              const ay = 42 + Math.sin(rad) * 28;
              const perpX = -Math.sin(rad) * 3.2;
              const perpY = Math.cos(rad) * 3.2;
              return (
                <g key={deg}>
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#2D3748" strokeWidth="1.3" strokeLinecap="round" />
                  <path
                    d={`M${ax + perpX} ${ay + perpY} L${x2} ${y2} L${ax - perpX} ${ay - perpY}`}
                    fill="none"
                    stroke="#2D3748"
                    strokeWidth="1.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              );
            })}
          </svg>
        );

      case "flux_area":
        return (
          <svg viewBox="0 0 116 74" className="w-[112px] h-auto shrink-0">
            <line x1="8" y1="18" x2="104" y2="18" stroke="#5B9BD5" strokeWidth="1.4" />
            <line x1="8" y1="31" x2="104" y2="31" stroke="#5B9BD5" strokeWidth="1.4" />
            <line x1="8" y1="44" x2="104" y2="44" stroke="#5B9BD5" strokeWidth="1.4" />
            <line x1="8" y1="57" x2="104" y2="57" stroke="#5B9BD5" strokeWidth="1.4" />
            <ellipse cx="58" cy="37" rx="14" ry="26" fill="#DCEBFA" fillOpacity="0.65" stroke="#2D3748" strokeWidth="1.5" />
            {[18, 31, 44, 57].map((y) => (
              <path key={y} d={`M99 ${y - 3} L105 ${y} L99 ${y + 3}`} fill="none" stroke="#5B9BD5" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            ))}
            <text x="58" y="71" textAnchor="middle" fontSize="9.5" fill="#475569" fontWeight="600">
              {labels[1] || "Area (A)"}
            </text>
          </svg>
        );

      case "conductor_sphere":
        return (
          <svg viewBox="0 0 96 84" className="w-[90px] h-auto shrink-0">
            <circle cx="48" cy="42" r="24" fill="#F1F5F9" stroke="#2D3748" strokeWidth="1.8" />
            <text x="48" y="39" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#1E293B">E = 0</text>
            <text x="48" y="50" textAnchor="middle" fontSize="7" fill="#64748B">inside</text>
            {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
              const rad = (deg * Math.PI) / 180;
              const x1 = 48 + Math.cos(rad) * 24;
              const y1 = 42 + Math.sin(rad) * 24;
              const x2 = 48 + Math.cos(rad) * 37;
              const y2 = 42 + Math.sin(rad) * 37;
              return (
                <line key={deg} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#5B9BD5" strokeWidth="1.3" strokeDasharray="2.5 2" />
              );
            })}
          </svg>
        );

      case "triangle_relation":
        return (
          <svg viewBox="0 0 116 74" className="w-[112px] h-auto shrink-0">
            <polygon points="58,10 16,60 100,60" fill={theme.stickyBg} stroke={theme.border} strokeWidth="1.6" strokeLinejoin="round" />
            <circle cx="58" cy="10" r="6" fill="#FFFFFF" stroke={theme.border} strokeWidth="1.6" />
            <circle cx="16" cy="60" r="6" fill="#FFFFFF" stroke={theme.border} strokeWidth="1.6" />
            <circle cx="100" cy="60" r="6" fill="#FFFFFF" stroke={theme.border} strokeWidth="1.6" />
            <text x="58" y="29" textAnchor="middle" fontSize="8.5" fontWeight="700" fill={theme.pillText}>
              {labels[0] || "A"}
            </text>
            <text x="26" y="71" textAnchor="middle" fontSize="8.5" fontWeight="700" fill={theme.pillText}>
              {labels[1] || "B"}
            </text>
            <text x="90" y="71" textAnchor="middle" fontSize="8.5" fontWeight="700" fill={theme.pillText}>
              {labels[2] || "C"}
            </text>
          </svg>
        );

      case "vector_arrows":
        return (
          <svg viewBox="0 0 116 70" className="w-[110px] h-auto shrink-0">
            <line x1="18" y1="54" x2="18" y2="12" stroke="#64748B" strokeWidth="1.4" />
            <line x1="18" y1="54" x2="100" y2="54" stroke="#64748B" strokeWidth="1.4" />
            <line x1="18" y1="54" x2="86" y2="18" stroke={theme.accentText} strokeWidth="2.2" strokeLinecap="round" />
            <path d="M78 17 L87 18 L82 26" fill="none" stroke={theme.accentText} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <text x="88" y="13" fontSize="9" fontWeight="700" fill={theme.accentText}>{labels[0] || "R"}</text>
            <text x="95" y="65" fontSize="8.5" fill="#475569">{labels[1] || "x"}</text>
            <text x="6" y="16" fontSize="8.5" fill="#475569">{labels[2] || "y"}</text>
          </svg>
        );

      case "axis_graph":
        return (
          <svg viewBox="0 0 116 72" className="w-[112px] h-auto shrink-0">
            <line x1="16" y1="58" x2="16" y2="10" stroke="#334155" strokeWidth="1.5" />
            <line x1="16" y1="58" x2="106" y2="58" stroke="#334155" strokeWidth="1.5" />
            <path d="M18 54 Q40 16, 62 38 T102 18" fill="none" stroke={theme.border} strokeWidth="2.2" strokeLinecap="round" />
            <text x="102" y="68" textAnchor="end" fontSize="8" fill="#475569">{labels[0] || "x"}</text>
            <text x="10" y="16" textAnchor="end" fontSize="8" fill="#475569">{labels[1] || "y"}</text>
          </svg>
        );

      case "flow_steps": {
        const stepLabels = labels.length > 0 ? labels.slice(0, 3) : ["Input", "Process", "Output"];
        return (
          <div className="flex flex-wrap items-center gap-1.5 mt-1">
            {stepLabels.map((lbl, idx) => (
              <React.Fragment key={idx}>
                <span
                  className="px-2 py-0.5 rounded-md border text-[11px] font-semibold leading-tight"
                  style={{
                    backgroundColor: theme.stickyBg,
                    borderColor: theme.stickyBorder,
                    color: theme.pillText,
                  }}
                >
                  {lbl}
                </span>
                {idx < stepLabels.length - 1 ? (
                  <span style={{ color: theme.border }} className="font-bold text-xs">→</span>
                ) : null}
              </React.Fragment>
            ))}
          </div>
        );
      }

      case "compare_pair": {
        const left = labels[0] || "Case A";
        const right = labels[1] || "Case B";
        return (
          <div className="grid grid-cols-2 gap-1.5 mt-1">
            <div
              className="rounded-md border px-2 py-1 text-[11px] font-semibold text-center"
              style={{
                backgroundColor: theme.stickyBg,
                borderColor: theme.stickyBorder,
                color: theme.pillText,
              }}
            >
              {left}
            </div>
            <div
              className="rounded-md border px-2 py-1 text-[11px] font-semibold text-center"
              style={{
                backgroundColor: "#FFF5F8",
                borderColor: "#F0B9CC",
                color: "#8E284C",
              }}
            >
              {right}
            </div>
          </div>
        );
      }

      default:
        return null;
    }
  };

  return (
    <div className="flex flex-col items-center justify-center shrink-0">
      {renderSvg()}
      {diagram.caption ? (
        <span className="mt-0.5 text-[10px] text-[#5C5866] leading-tight text-center max-w-[130px]">
          {diagram.caption}
        </span>
      ) : null}
    </div>
  );
}

interface VisualFlashcardCanvasProps {
  card: VisualFlashcard;
  compact?: boolean;
  className?: string;
}

export function VisualFlashcardCanvas({
  card,
  compact = false,
  className = "",
}: VisualFlashcardCanvasProps) {
  const mainTheme = COLOR_THEMES[card.accentColor] ?? COLOR_THEMES.blue;

  if (compact) {
    // Miniaturized faithful preview for the stacked "All Topics" grid
    return (
      <div
        className={`relative w-full aspect-[3/3.65] overflow-hidden bg-white select-none pointer-events-none ${className}`}
      >
        <div className="origin-top-left scale-[0.44] w-[227%] p-3">
          <VisualFlashcardInner card={card} mainTheme={mainTheme} />
        </div>
      </div>
    );
  }

  return (
    <div
      className={`rounded-2xl bg-white border border-[#EAE6F0] shadow-[0_6px_24px_rgba(30,20,45,0.06)] p-4 sm:p-5 ${className}`}
    >
      <VisualFlashcardInner card={card} mainTheme={mainTheme} />
    </div>
  );
}

function VisualFlashcardInner({
  card,
  mainTheme,
}: {
  card: VisualFlashcard;
  mainTheme: (typeof COLOR_THEMES)[CardColor];
}) {
  return (
    <div className="font-[family-name:var(--font-hand-body)] text-[#23202A] space-y-3">
      {/* Brush-Script Title Header with Spark Doodles & Wavy Underline */}
      <div className="relative flex flex-col items-center justify-center pt-1 pb-1">
        <div className="flex items-center justify-center gap-2.5 max-w-full">
          {/* Left sparks */}
          <svg viewBox="0 0 18 28" className="w-4 h-6 shrink-0" style={{ color: mainTheme.waveStroke }}>
            <line x1="15" y1="6" x2="6" y2="2" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            <line x1="14" y1="14" x2="2" y2="14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            <line x1="15" y1="22" x2="6" y2="26" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>

          <h2 className="font-[family-name:var(--font-hand-title)] text-[44px] sm:text-[48px] font-bold leading-none text-[#1C2A44] text-center tracking-tight">
            {card.title}
          </h2>

          {/* Right sparks */}
          <svg viewBox="0 0 18 28" className="w-4 h-6 shrink-0" style={{ color: mainTheme.waveStroke }}>
            <line x1="3" y1="6" x2="12" y2="2" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            <line x1="4" y1="14" x2="16" y2="14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            <line x1="3" y1="22" x2="12" y2="26" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </div>

        {/* Wavy underline */}
        <svg viewBox="0 0 160 10" className="w-36 h-2.5 mt-0.5" style={{ color: mainTheme.waveStroke }}>
          <path
            d="M4 5 Q14 1, 24 5 T44 5 T64 5 T84 5 T104 5 T124 5 T144 5 T156 5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>

        {card.subtitle ? (
          <p className="text-sm text-[#64606E] mt-0.5">{card.subtitle}</p>
        ) : null}
      </div>

      {/* Numbered Pastel-Bordered Sections */}
      <div className="space-y-3">
        {card.sections.map((section) => {
          const secTheme = COLOR_THEMES[section.color] ?? COLOR_THEMES.blue;
          const hasSideSticky = Boolean(section.examples && section.examples.items.length > 0);
          const hasSideDiagram = Boolean(
            section.diagram &&
              section.diagram.kind !== "none" &&
              section.diagram.kind !== "flow_steps" &&
              section.diagram.kind !== "compare_pair"
          );
          const hasBottomDiagram = Boolean(
            section.diagram &&
              (section.diagram.kind === "flow_steps" || section.diagram.kind === "compare_pair")
          );

          return (
            <div
              key={`${card.id}-sec-${section.number}`}
              className="relative rounded-2xl px-3.5 pt-4 pb-3 bg-white"
              style={{ border: `1.5px solid ${secTheme.border}` }}
            >
              {/* Pastel Numbered Pill Header */}
              <div
                className="absolute -top-3.5 left-3 px-3 py-0.5 rounded-full text-[18px] font-bold leading-tight shadow-[0_1px_0_rgba(0,0,0,0.03)]"
                style={{
                  backgroundColor: secTheme.pillBg,
                  color: secTheme.pillText,
                }}
              >
                {section.number}. {section.title}
              </div>

              <div
                className={`flex gap-3 ${
                  hasSideSticky || hasSideDiagram
                    ? "flex-col sm:flex-row sm:items-center sm:justify-between"
                    : "flex-col"
                }`}
              >
                {/* Text Column */}
                <div className="flex-1 min-w-0 space-y-1.5">
                  {section.bullets.length > 0 ? (
                    <ul className="space-y-1.5 text-[18.5px] leading-[1.35]">
                      {section.bullets.map((bullet, bIdx) => (
                        <li key={bIdx} className="flex items-start gap-2">
                          <span className="mt-2.5 h-1.5 w-1.5 rounded-full bg-[#3A3544] shrink-0" />
                          <span>
                            <RichHandText text={bullet} accentColor={secTheme.accentText} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  {section.formula ? (
                    <div
                      className="inline-block rounded-lg px-3.5 py-1.5 my-1 border text-[17px]"
                      style={{
                        backgroundColor: secTheme.stickyBg,
                        borderColor: secTheme.stickyBorder,
                      }}
                    >
                      <span
                        dangerouslySetInnerHTML={{
                          __html: renderKatexInline(section.formula, false),
                        }}
                      />
                    </div>
                  ) : null}

                  {section.formulaNote ? (
                    <p className="text-[15px] text-[#5B5665] leading-snug">
                      {section.formulaNote}
                    </p>
                  ) : null}

                  {section.callout ? (
                    <div className="mt-1.5 inline-block rounded-md bg-[#FFF4C2] px-3 py-1.5 text-[17px] leading-snug text-[#2D2A1F] border border-[#F5E08A]">
                      <RichHandText text={section.callout} accentColor={secTheme.accentText} />
                    </div>
                  ) : null}

                  {hasBottomDiagram && section.diagram ? (
                    <div className="pt-1">
                      <DoodleDiagram diagram={section.diagram} color={section.color} />
                    </div>
                  ) : null}
                </div>

                {/* Right Side: Taped Sticky-Note Examples Box OR Doodle Diagram */}
                {hasSideSticky && section.examples ? (
                  <div
                    className="relative sm:w-[44%] max-w-[190px] self-center sm:self-auto rounded-lg px-3 py-2 shrink-0 rotate-[0.6deg]"
                    style={{
                      backgroundColor: secTheme.stickyBg,
                      border: `1.2px solid ${secTheme.stickyBorder}`,
                      boxShadow: "0 2px 6px rgba(0,0,0,0.04)",
                    }}
                  >
                    {/* Washi tape on top */}
                    <div
                      className="absolute -top-2 left-1/2 -translate-x-1/2 w-10 h-3 rounded-[2px] -rotate-2 opacity-85"
                      style={{ backgroundColor: secTheme.tapeBg }}
                    />
                    <div className="text-[17px] font-bold underline underline-offset-2 mb-0.5 text-[#1E1B24]">
                      {section.examples.title || "Examples"}
                    </div>
                    <ul className="space-y-0.5 text-[16.5px] leading-snug text-[#2D2A36]">
                      {section.examples.items.map((item, eIdx) => (
                        <li key={eIdx} className="flex items-start gap-1">
                          <span>•</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : hasSideDiagram && section.diagram ? (
                  <DoodleDiagram diagram={section.diagram} color={section.color} />
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom Pink Dashed "Remember" Box */}
      {card.rememberBox && card.rememberBox.points.length > 0 ? (
        <div className="relative pt-2">
          <div className="rounded-2xl border-[1.6px] border-dashed border-[#E39BB2] bg-[#FFF8FA] pl-28 pr-4 py-3 min-h-[76px] flex flex-col justify-center">
            {/* Tilted Pink Remember Pill */}
            <div className="absolute left-1 top-4 -rotate-[12deg] bg-[#FCE0EA] text-[#9E2A55] font-[family-name:var(--font-hand-title)] text-[25px] font-bold px-3 py-0.5 rounded-full shadow-sm border border-[#F3C2D3]">
              {card.rememberBox.title || "Remember"}
            </div>

            <ul className="space-y-1 text-[17.5px] leading-snug text-[#27232E]">
              {card.rememberBox.points.map((pt, pIdx) => (
                <li key={pIdx} className="flex items-start gap-1.5">
                  <Check className="h-4 w-4 text-[#C94B78] shrink-0 mt-1" strokeWidth={2.6} />
                  <span>
                    <RichHandText text={pt} accentColor="#BE185D" />
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {/* Cute Star & Heart Doodles */}
          <Star className="h-4 w-4 text-[#C5A21B] fill-[#FCE477] absolute -bottom-1 left-7 rotate-12" />
          <Heart className="h-4 w-4 text-[#D95C8A] fill-[#F9BBD0] absolute -bottom-1 right-2 -rotate-12" />
        </div>
      ) : null}
    </div>
  );
}
