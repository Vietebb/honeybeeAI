"use client";

import type { ComponentPropsWithoutRef } from "react";
import { ExternalLink } from "lucide-react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";
import { cn } from "@/lib/utils";
import type { HoneybeeMode } from "./types";

interface MathMarkdownProps {
  content: string;
  mode: HoneybeeMode;
  variant?: "answer" | "thinking";
  className?: string;
}

function countPrecedingBackslashes(text: string, index: number): number {
  let count = 0;
  let cursor = index - 1;
  while (cursor >= 0 && text[cursor] === "\\") {
    count += 1;
    cursor -= 1;
  }
  return count;
}

function findClosingDelimiter(
  text: string,
  fromIndex: number,
  closingChar: ")" | "]"
): number {
  let i = fromIndex;
  while (i < text.length) {
    if (text[i] === "\\" && text[i + 1] === closingChar) {
      if (countPrecedingBackslashes(text, i) % 2 === 0) {
        return i;
      }
    }
    i += 1;
  }
  return -1;
}

/**
 * Converts LaTeX \( ... \) and \[ ... \] delimiters into remark-math compatible
 * $...$ and $$...$$ outside inline backticks and fenced code blocks.
 * Strips leading/trailing whitespace inside $...$ so remark-math parses inline math cleanly.
 */
export function normalizeLatexDelimiters(text: string): string {
  if (!text) return "";

  let out = "";
  let i = 0;

  while (i < text.length) {
    const atLineStart = i === 0 || text[i - 1] === "\n";

    // Preserve fenced code blocks (``` or ~~~) verbatim
    if (atLineStart) {
      const slice = text.slice(i);
      const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(slice);
      if (fenceMatch) {
        const fence = fenceMatch[1];
        const fenceChar = fence[0];
        const fenceLen = fence.length;
        const firstNewline = text.indexOf("\n", i);
        if (firstNewline === -1) {
          out += text.slice(i);
          break;
        }
        const closeRegex = new RegExp(
          `\\n[ \\t]{0,3}${fenceChar}{${fenceLen},}[ \\t]*(?=\\n|$)`
        );
        const rest = text.slice(firstNewline);
        const closeMatch = closeRegex.exec(rest);
        if (closeMatch) {
          const endIdx = firstNewline + closeMatch.index + closeMatch[0].length;
          out += text.slice(i, endIdx);
          i = endIdx;
        } else {
          out += text.slice(i);
          break;
        }
        continue;
      }
    }

    // Preserve inline code spans (`...`) verbatim
    if (text[i] === "`") {
      let tickCount = 0;
      while (text[i + tickCount] === "`") {
        tickCount += 1;
      }
      const marker = "`".repeat(tickCount);
      let searchFrom = i + tickCount;
      let closeIdx = -1;

      while (searchFrom < text.length) {
        const candidate = text.indexOf(marker, searchFrom);
        if (candidate === -1) break;
        const beforeOk = candidate === 0 || text[candidate - 1] !== "`";
        const afterOk =
          candidate + tickCount >= text.length ||
          text[candidate + tickCount] !== "`";
        if (beforeOk && afterOk) {
          closeIdx = candidate;
          break;
        }
        searchFrom = candidate + 1;
      }

      if (closeIdx !== -1) {
        const endIdx = closeIdx + tickCount;
        out += text.slice(i, endIdx);
        i = endIdx;
      } else {
        out += marker;
        i += tickCount;
      }
      continue;
    }

    // Convert display math \[ ... \] -> \n$$\n...\n$$\n
    if (
      text[i] === "\\" &&
      text[i + 1] === "[" &&
      countPrecedingBackslashes(text, i) % 2 === 0
    ) {
      const closeIdx = findClosingDelimiter(text, i + 2, "]");
      if (closeIdx !== -1) {
        const inner = text.slice(i + 2, closeIdx).trim();
        out += inner ? `\n$$\n${inner}\n$$\n` : "";
        i = closeIdx + 2;
        continue;
      }
    }

    // Convert inline math \( ... \) -> $...$ (trimmed inside $!)
    if (
      text[i] === "\\" &&
      text[i + 1] === "(" &&
      countPrecedingBackslashes(text, i) % 2 === 0
    ) {
      const closeIdx = findClosingDelimiter(text, i + 2, ")");
      if (closeIdx !== -1) {
        const inner = text
          .slice(i + 2, closeIdx)
          .trim()
          .replace(/\s*\n\s*/g, " ");
        out += inner ? `$${inner}$` : "";
        i = closeIdx + 2;
        continue;
      }
    }

    out += text[i];
    i += 1;
  }

  return out;
}

/**
 * Strips closed and unclosed fenced code blocks (``` / ~~~) in Proof Mode
 * while preserving inline Big-O backticks such as `O(n)`.
 */
export function stripProofCodeBlocks(text: string): string {
  if (!text) return "";
  return text
    .replace(/```[\s\S]*?(?:```|$)/g, "")
    .replace(/~~~[\s\S]*?(?:~~~|$)/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function MathMarkdown({
  content,
  mode,
  variant = "answer",
  className,
}: MathMarkdownProps) {
  const cleaned = mode === "proof" ? stripProofCodeBlocks(content) : content;
  const normalized = normalizeLatexDelimiters(cleaned);

  if (!normalized.trim()) {
    return null;
  }

  const isThinking = variant === "thinking";

  const components: Components = {
    a({ href, children, ...props }: ComponentPropsWithoutRef<"a">) {
      return (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(
            "inline-flex items-center gap-1 underline underline-offset-4 transition-colors",
            mode === "proof"
              ? "decoration-proof/70 text-proof hover:text-ink-primary"
              : "decoration-lyric/70 text-lyric hover:text-ink-primary"
          )}
          {...props}
        >
          <span>{children}</span>
          <ExternalLink className="inline h-3 w-3 shrink-0" aria-hidden="true" />
        </a>
      );
    },
    blockquote({ children, ...props }: ComponentPropsWithoutRef<"blockquote">) {
      return (
        <blockquote
          className={cn(
            "my-2.5 border-l-2 py-1 pl-4",
            mode === "proof"
              ? "border-proof bg-proof/5 text-ink-primary"
              : "border-lyric bg-lyric/5 font-serif italic text-ink-primary"
          )}
          {...props}
        >
          {children}
        </blockquote>
      );
    },
    ul({ children, ...props }: ComponentPropsWithoutRef<"ul">) {
      return (
        <ul className="my-2 list-disc space-y-1.5 pl-5" {...props}>
          {children}
        </ul>
      );
    },
    ol({ children, ...props }: ComponentPropsWithoutRef<"ol">) {
      return (
        <ol className="my-2 list-decimal space-y-1.5 pl-5" {...props}>
          {children}
        </ol>
      );
    },
    li({ children, ...props }: ComponentPropsWithoutRef<"li">) {
      return (
        <li
          className={cn(
            "leading-relaxed marker:text-ink-secondary",
            isThinking ? "text-ink-secondary" : "text-ink-primary/95"
          )}
          {...props}
        >
          {children}
        </li>
      );
    },
    p({ children, ...props }: ComponentPropsWithoutRef<"p">) {
      return (
        <p className="my-2 break-words leading-relaxed first:mt-0 last:mb-0" {...props}>
          {children}
        </p>
      );
    },
    h1({ children, ...props }: ComponentPropsWithoutRef<"h1">) {
      return (
        <h1
          className="mt-4 mb-2 font-serif text-xl font-semibold text-ink-primary first:mt-0"
          {...props}
        >
          {children}
        </h1>
      );
    },
    h2({ children, ...props }: ComponentPropsWithoutRef<"h2">) {
      return (
        <h2
          className="mt-3.5 mb-1.5 font-serif text-lg font-semibold text-ink-primary first:mt-0"
          {...props}
        >
          {children}
        </h2>
      );
    },
    h3({ children, ...props }: ComponentPropsWithoutRef<"h3">) {
      return (
        <h3
          className="mt-3 mb-1 font-serif text-base font-semibold text-ink-primary first:mt-0"
          {...props}
        >
          {children}
        </h3>
      );
    },
    strong({ children, ...props }: ComponentPropsWithoutRef<"strong">) {
      return (
        <strong className="font-semibold text-ink-primary" {...props}>
          {children}
        </strong>
      );
    },
    pre({ children, ...props }: ComponentPropsWithoutRef<"pre">) {
      return (
        <pre
          className="my-2.5 max-w-full overflow-x-auto rounded-md border border-hairline bg-elevated p-3 font-mono text-xs text-ink-primary"
          {...props}
        >
          {children}
        </pre>
      );
    },
    code({
      className: codeClassName,
      children,
      ...props
    }: ComponentPropsWithoutRef<"code">) {
      const isBlock = Boolean(codeClassName?.includes("language-"));
      if (isBlock) {
        return (
          <code className={cn("font-mono text-xs", codeClassName)} {...props}>
            {children}
          </code>
        );
      }
      return (
        <code
          className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[0.85em] text-ink-primary"
          {...props}
        >
          {children}
        </code>
      );
    },
    table({ children, ...props }: ComponentPropsWithoutRef<"table">) {
      return (
        <div className="my-2.5 max-w-full overflow-x-auto">
          <table
            className="w-full border-collapse border border-hairline text-left text-xs"
            {...props}
          >
            {children}
          </table>
        </div>
      );
    },
    th({ children, ...props }: ComponentPropsWithoutRef<"th">) {
      return (
        <th
          className="border border-hairline bg-elevated px-2.5 py-1.5 font-mono font-semibold text-ink-primary"
          {...props}
        >
          {children}
        </th>
      );
    },
    td({ children, ...props }: ComponentPropsWithoutRef<"td">) {
      return (
        <td
          className="border border-hairline px-2.5 py-1.5 text-ink-secondary"
          {...props}
        >
          {children}
        </td>
      );
    },
  };

  return (
    <div
      className={cn(
        "min-w-0 max-w-full break-words",
        isThinking
          ? "font-mono text-xs leading-relaxed text-ink-secondary"
          : "text-[15px] leading-relaxed text-ink-primary",
        className
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false }]]}
        components={components}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
}
