"use client";

import type { ComponentPropsWithoutRef } from "react";
import { ExternalLink } from "lucide-react";
import ReactMarkdown, { type Components } from "react-markdown";
import { cn } from "@/lib/utils";
import type { HoneybeeMode } from "./types";

interface MathMarkdownProps {
  content: string;
  mode?: HoneybeeMode;
  variant?: "answer" | "thinking";
  className?: string;
}

export function MathMarkdown({
  content,
  variant = "answer",
  className,
}: MathMarkdownProps) {
  if (!content.trim()) {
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
          className="inline-flex items-center gap-1 text-lyric underline decoration-lyric/70 underline-offset-4 transition-colors hover:text-ink-primary"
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
          className="my-2.5 border-l-2 border-lyric bg-lyric/5 py-1 pl-4 font-serif italic text-ink-primary"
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
      <ReactMarkdown components={components}>{content}</ReactMarkdown>
    </div>
  );
}
