"use client";

import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

interface MarkdownContentProps {
  content: string;
}

export function MarkdownContent({ content }: MarkdownContentProps) {
  return (
    <div className="brutal-markdown text-sm text-[#141216] leading-relaxed space-y-2.5 break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          h1: ({ children }) => (
            <h1 className="font-display text-lg font-bold tracking-tight border-b border-[#E6E2EC] pb-1.5 mt-4 first:mt-0">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="font-display text-base font-bold tracking-tight mt-3.5 first:mt-0">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="font-display text-sm font-semibold tracking-tight mt-2.5 first:mt-0">
              {children}
            </h3>
          ),
          p: ({ children }) => <p className="leading-relaxed">{children}</p>,
          ul: ({ children }) => (
            <ul className="list-disc pl-5 space-y-1">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 space-y-1">{children}</ol>
          ),
          li: ({ children }) => <li className="pl-0.5">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-[#4B2354] bg-[#F6F4F8] rounded-r-lg px-3.5 py-2 text-[#48454D]">
              {children}
            </blockquote>
          ),
          code: ({ className, children, ...props }) => {
            const isBlock = Boolean(className?.includes("language-"));
            if (!isBlock) {
              return (
                <code
                  className="bg-[#F2E5F6]/70 text-[#4B2354] border border-[#E6D6EC] rounded px-1.5 py-0.5 font-mono text-xs font-medium"
                  {...props}
                >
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
          pre: ({ children }) => (
            <pre className="bg-[#141216] text-[#FAF9FB] border border-[#2A2630] rounded-xl p-3.5 overflow-x-auto font-mono text-xs">
              {children}
            </pre>
          ),
          table: ({ children }) => (
            <div className="overflow-x-auto my-2 rounded-lg border border-[#E6E2EC]">
              <table className="w-full border-collapse bg-white text-xs">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-[#F3F1F5] text-[#141216] font-semibold">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className="border-b border-[#E6E2EC] px-3 py-2 text-left font-semibold">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-b border-[#E6E2EC] px-3 py-2 align-top">
              {children}
            </td>
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="text-[#4B2354] underline decoration-[#9B6EA8] decoration-1 underline-offset-2 font-medium hover:bg-[#F2E5F6]"
            >
              {children}
            </a>
          ),
          hr: () => <hr className="border-t border-[#E6E2EC] my-3" />,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
