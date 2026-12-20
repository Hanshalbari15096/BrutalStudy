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
    <div className="brutal-markdown text-sm text-[#1B251A] leading-relaxed space-y-2.5 break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          h1: ({ children }) => (
            <h1 className="font-display text-lg font-bold tracking-tight border-b border-[#DFE5DA] pb-1.5 mt-4 first:mt-0">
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
            <blockquote className="border-l-2 border-[#4D6943] bg-[#F2F7EE] rounded-r-lg px-3.5 py-2 text-[#2F3D2B]">
              {children}
            </blockquote>
          ),
          code: ({ className, children, ...props }) => {
            const isBlock = Boolean(className?.includes("language-"));
            if (!isBlock) {
              return (
                <code
                  className="bg-[#E9F3E4]/70 text-[#4D6943] border border-[#D7E3D1] rounded px-1.5 py-0.5 font-mono text-xs font-medium"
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
            <pre className="bg-[#1B251A] text-[#F5F9F2] border border-[#2F3D2B] rounded-xl p-3.5 overflow-x-auto font-mono text-xs">
              {children}
            </pre>
          ),
          table: ({ children }) => (
            <div className="overflow-x-auto my-2 rounded-lg border border-[#DFE5DA]">
              <table className="w-full border-collapse bg-white text-xs">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-[#EEF3E9] text-[#1B251A] font-semibold">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className="border-b border-[#DFE5DA] px-3 py-2 text-left font-semibold">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-b border-[#DFE5DA] px-3 py-2 align-top">
              {children}
            </td>
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="text-[#4D6943] underline decoration-[#7E9775] decoration-1 underline-offset-2 font-medium hover:bg-[#E9F3E4]"
            >
              {children}
            </a>
          ),
          hr: () => <hr className="border-t border-[#DFE5DA] my-3" />,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
