"use client";

import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

interface MarkdownContentProps {
  content: string;
  variant?: "dark" | "light";
}

const STYLES = {
  dark: {
    root: "brutal-markdown brutal-markdown-dark text-[15px] text-[#ECECEC] leading-[1.7] space-y-4 break-words",
    h1: "font-display text-xl font-bold tracking-tight text-white mt-5 first:mt-0",
    h2: "font-display text-lg font-bold tracking-tight text-white mt-5 first:mt-0",
    h3: "font-display text-[17px] font-bold tracking-tight text-white mt-5 first:mt-0",
    strong: "font-semibold text-white",
    ul: "list-disc pl-5 space-y-2 marker:text-[#D4D4D4]",
    ol: "list-decimal pl-6 space-y-3 marker:font-medium marker:text-[#ECECEC]",
    blockquote:
      "border-l-2 border-[#7E9775] bg-[#2A2A2A] rounded-r-lg px-3.5 py-2 text-[#DDDDDD]",
    inlineCode:
      "bg-[#2E2E2E] text-[#E8EFE5] border border-[#3F3F3F] rounded px-1.5 py-0.5 font-mono text-xs font-medium",
    pre: "bg-[#151515] text-[#EDEDED] border border-[#333333] rounded-xl p-3.5 overflow-x-auto font-mono text-xs",
    tableWrap: "overflow-x-auto my-2 rounded-lg border border-[#3A3A3A]",
    table: "w-full border-collapse bg-[#1B1B1B] text-xs text-[#ECECEC]",
    thead: "bg-[#2A2A2A] text-white font-semibold",
    th: "border-b border-[#3A3A3A] px-3 py-2 text-left font-semibold",
    td: "border-b border-[#3A3A3A] px-3 py-2 align-top",
    a: "text-[#A9CE9C] underline decoration-[#6E8A64] decoration-1 underline-offset-2 font-medium hover:bg-[#2D3A29]",
    hr: "border-t border-[#3A3A3A] my-4",
  },
  light: {
    root: "brutal-markdown text-sm text-[#1B251A] leading-relaxed space-y-2.5 break-words",
    h1: "font-display text-lg font-bold tracking-tight border-b border-[#DFE5DA] pb-1.5 mt-4 first:mt-0",
    h2: "font-display text-base font-bold tracking-tight mt-3.5 first:mt-0",
    h3: "font-display text-sm font-semibold tracking-tight mt-2.5 first:mt-0",
    strong: "font-semibold",
    ul: "list-disc pl-5 space-y-1",
    ol: "list-decimal pl-5 space-y-1",
    blockquote:
      "border-l-2 border-[#4D6943] bg-[#F2F7EE] rounded-r-lg px-3.5 py-2 text-[#2F3D2B]",
    inlineCode:
      "bg-[#E9F3E4]/70 text-[#4D6943] border border-[#D7E3D1] rounded px-1.5 py-0.5 font-mono text-xs font-medium",
    pre: "bg-[#1B251A] text-[#F5F9F2] border border-[#2F3D2B] rounded-xl p-3.5 overflow-x-auto font-mono text-xs",
    tableWrap: "overflow-x-auto my-2 rounded-lg border border-[#DFE5DA]",
    table: "w-full border-collapse bg-white text-xs",
    thead: "bg-[#EEF3E9] text-[#1B251A] font-semibold",
    th: "border-b border-[#DFE5DA] px-3 py-2 text-left font-semibold",
    td: "border-b border-[#DFE5DA] px-3 py-2 align-top",
    a: "text-[#4D6943] underline decoration-[#7E9775] decoration-1 underline-offset-2 font-medium hover:bg-[#E9F3E4]",
    hr: "border-t border-[#DFE5DA] my-3",
  },
} as const;

export function MarkdownContent({
  content,
  variant = "dark",
}: MarkdownContentProps) {
  const s = STYLES[variant];
  // Normalize LaTeX delimiters so inline & display math always render cleanly in KaTeX
  const normalized = content
    // Convert \[ ... \] display math to $$ ... $$ blocks
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, expr: string) => `\n\n$$\n${expr.trim()}\n$$\n\n`)
    // Convert \( ... \) inline math to $ ... $
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, expr: string) => `$${expr.trim()}$`)
    // Promote any $$ ... $$ (even mid-line after prose) into a standalone display math block
    .replace(/\$\$([\s\S]*?)\$\$/g, (_m, expr: string) => `\n\n$$\n${expr.trim()}\n$$\n\n`)
    // Trim leading/trailing spaces inside single-$ math expressions containing LaTeX/math chars
    .replace(/(?<!\$)\$(?!\$)[ \t]+([^$\n]+?)[ \t]+\$(?!\$)/g, (_m, expr: string) => `$${expr}$`)
    .replace(/\n{3,}/g, "\n\n");

  return (
    <div className={s.root}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false }]]}
        components={{
          h1: ({ children }) => <h1 className={s.h1}>{children}</h1>,
          h2: ({ children }) => <h2 className={s.h2}>{children}</h2>,
          h3: ({ children }) => <h3 className={s.h3}>{children}</h3>,
          p: ({ children }) => <p className="leading-[1.7]">{children}</p>,
          strong: ({ children }) => (
            <strong className={s.strong}>{children}</strong>
          ),
          ul: ({ children }) => <ul className={s.ul}>{children}</ul>,
          ol: ({ children, start }) => (
            <ol start={start} className={s.ol}>
              {children}
            </ol>
          ),
          li: ({ children }) => <li className="pl-1">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className={s.blockquote}>{children}</blockquote>
          ),
          code: ({ className, children, ...props }) => {
            const isBlock = Boolean(className?.includes("language-"));
            if (!isBlock) {
              return (
                <code className={s.inlineCode} {...props}>
                  {children}
                </code>
              );
            }
            return (
              <code className="font-mono text-xs block" {...props}>
                {children}
              </code>
            );
          },
          pre: ({ children }) => <pre className={s.pre}>{children}</pre>,
          table: ({ children }) => (
            <div className={s.tableWrap}>
              <table className={s.table}>{children}</table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className={s.thead}>{children}</thead>
          ),
          th: ({ children }) => <th className={s.th}>{children}</th>,
          td: ({ children }) => <td className={s.td}>{children}</td>,
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className={s.a}
            >
              {children}
            </a>
          ),
          hr: () => <hr className={s.hr} />,
        }}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
}
