"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Cpu,
  ExternalLink,
  Music2,
  RefreshCw,
  Sigma,
  Youtube,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { HoneybeeMode, RagCitation, RoomMessage } from "./types";

interface StarterPrompt {
  mode: HoneybeeMode;
  tag: string;
  prompt: string;
}

const STARTER_PROMPTS: StarterPrompt[] = [
  {
    mode: "lyric",
    tag: "SOUR · Bridge Craft",
    prompt:
      "Break down the bridge in 'drivers license' and why the harmonic shift hits so hard.",
  },
  {
    mode: "lyric",
    tag: "GUTS · Storytelling",
    prompt:
      "Compare how Olivia Rodrigo uses hyper-specific imagery in 'vampire' vs 'deja vu'.",
  },
  {
    mode: "proof",
    tag: "LeetCode · Two Pointers",
    prompt:
      "Prove why the greedy two-pointer move in Container With Most Water never misses the optimal pair (no code).",
  },
  {
    mode: "proof",
    tag: "Codeforces · Sliding Window",
    prompt:
      "Explain the invariant behind variable-length sliding window and share a beginner YouTube tutorial.",
  },
];

interface LiveStageProps {
  mode: HoneybeeMode;
  messages: RoomMessage[];
  isHydrating: boolean;
  loadError: string | null;
  wakingMessage: string | null;
  streamError: string | null;
  canRetry: boolean;
  onSelectStarter: (prompt: string, mode: HoneybeeMode) => void;
  onRetryHydrate: () => void;
  onRetryRun: () => void;
  onDismissError: () => void;
}

function renderInlineSegments(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)]+\))/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-ink-primary">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[0.85em] text-ink-primary"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/.exec(part);
    if (linkMatch) {
      return (
        <a
          key={idx}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 underline decoration-proof/70 underline-offset-4 hover:text-proof"
        >
          <span>{linkMatch[1]}</span>
          <ExternalLink className="h-3 w-3" />
        </a>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function stripProofCodeBlocks(text: string): string {
  return text.replace(/```[\s\S]*?```/g, "").trim();
}

function FormattedAnswerBody({
  text,
  mode,
}: {
  text: string;
  mode: HoneybeeMode;
}) {
  const cleaned = mode === "proof" ? stripProofCodeBlocks(text) : text;
  const blocks = cleaned.split(/\n{2,}/).filter((b) => b.trim().length > 0);

  if (blocks.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3 text-[15px] leading-relaxed text-ink-primary">
      {blocks.map((block, bIdx) => {
        const lines = block.split("\n");
        const isQuote = lines.every((line) => line.trim().startsWith(">"));
        if (isQuote) {
          const quoteBody = lines
            .map((l) => l.replace(/^\s*>\s?/, ""))
            .join(" ");
          return (
            <blockquote
              key={bIdx}
              className={cn(
                "border-l-2 pl-4 py-1",
                mode === "proof"
                  ? "border-proof bg-proof/5 text-ink-primary"
                  : "border-lyric bg-lyric/5 font-serif italic text-ink-primary"
              )}
            >
              {renderInlineSegments(quoteBody)}
            </blockquote>
          );
        }

        const isBulletList = lines.every((line) =>
          /^\s*[-*•]\s+/.test(line)
        );
        if (isBulletList) {
          return (
            <ul key={bIdx} className="space-y-1.5 pl-4">
              {lines.map((line, lIdx) => (
                <li
                  key={lIdx}
                  className="list-disc text-ink-primary/95 marker:text-ink-secondary"
                >
                  {renderInlineSegments(line.replace(/^\s*[-*•]\s+/, ""))}
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={bIdx} className="whitespace-pre-wrap break-words">
            {renderInlineSegments(block)}
          </p>
        );
      })}
    </div>
  );
}

function ThinkingTape({
  thinkingText,
  isStreaming,
  mode,
}: {
  thinkingText: string;
  isStreaming: boolean;
  mode: HoneybeeMode;
}) {
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null);
  const isExpanded = userExpanded ?? isStreaming;

  if (!thinkingText && !isStreaming) return null;

  return (
    <div
      className={cn(
        "mb-3 rounded-md border border-hairline bg-surface",
        mode === "proof" ? "border-l-2 border-l-proof" : "border-l-2 border-l-lyric"
      )}
    >
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={() => setUserExpanded((prev) => !(prev ?? isStreaming))}
        className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2 text-left font-mono text-xs text-ink-secondary transition-colors hover:text-ink-primary"
      >
        <span className="flex items-center gap-2">
          {isExpanded ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          <span className="uppercase tracking-wider">Thinking Trace</span>
          {isStreaming && (
            <span className="inline-block h-1.5 w-1.5 animate-studio-pulse rounded-full bg-lyric" />
          )}
        </span>
        <span className="tabular-nums text-[11px] text-ink-muted">
          {thinkingText.length} chars
        </span>
      </button>

      {isExpanded && (
        <div className="border-t border-hairline px-3 py-2.5 font-mono text-xs leading-relaxed text-ink-secondary whitespace-pre-wrap break-words">
          {thinkingText || (isStreaming ? "Opening reasoning tape..." : "")}
        </div>
      )}
    </div>
  );
}

function CitationStrip({ citations }: { citations: RagCitation[] }) {
  if (!citations || citations.length === 0) return null;

  return (
    <div className="mt-4 border-t border-hairline pt-3">
      <p className="mb-2 font-mono text-[11px] uppercase tracking-wider text-ink-muted">
        Grounded References
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {citations.map((cit) => {
          const isYouTube =
            cit.sourceUrl?.includes("youtube.com") ||
            cit.sourceUrl?.includes("youtu.be");
          const isProof = cit.domain === "cp_math";
          if (cit.sourceUrl) {
            return (
              <a
                key={cit.id}
                href={cit.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[44px] items-start justify-between gap-2 rounded-md border border-hairline bg-elevated px-3 py-2 text-xs transition-colors duration-150 hover:border-proof/70"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 font-medium text-ink-primary break-words">
                    {isYouTube ? (
                      <Youtube className="h-3.5 w-3.5 shrink-0 text-proof" />
                    ) : isProof ? (
                      <Sigma className="h-3.5 w-3.5 shrink-0 text-proof" />
                    ) : (
                      <Music2 className="h-3.5 w-3.5 shrink-0 text-lyric" />
                    )}
                    <span>{cit.title}</span>
                  </span>
                  <span className="mt-0.5 block font-mono text-[10px] text-ink-secondary">
                    {isYouTube ? "Beginner YouTube Tutorial · " : ""}
                    {cit.topic}
                  </span>
                </span>
                <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted" />
              </a>
            );
          }

          return (
            <div
              key={cit.id}
              className="rounded-md border border-hairline bg-elevated px-3 py-2 text-xs"
            >
              <p className="font-medium text-ink-primary break-words">
                {cit.title}
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-ink-secondary">
                {cit.topic}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function LiveStage({
  mode,
  messages,
  isHydrating,
  loadError,
  wakingMessage,
  streamError,
  canRetry,
  onSelectStarter,
  onRetryHydrate,
  onRetryRun,
  onDismissError,
}: LiveStageProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const prevMessageCountRef = useRef(messages.length);

  const lastMessage = messages[messages.length - 1];
  const lastMessageProgress = lastMessage
    ? `${lastMessage.id}:${lastMessage.status}:${lastMessage.thinkingText?.length ?? 0}:${lastMessage.answerText.length}`
    : "empty";

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const messageAdded = messages.length > prevMessageCountRef.current;
    prevMessageCountRef.current = messages.length;

    if (messageAdded || wakingMessage) {
      isNearBottomRef.current = true;
    }

    if (isNearBottomRef.current) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages.length, wakingMessage, lastMessageProgress]);

  return (
    <main
      id="main-stage"
      aria-label="Live Thinking and Answer Stage"
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-hairline bg-surface"
    >
      {/* GPU Waking Banner */}
      {wakingMessage && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-3 border-b border-lyric/30 bg-lyric/10 px-4 py-3 text-xs text-lyric"
        >
          <Cpu className="h-4 w-4 shrink-0 animate-studio-pulse" />
          <div className="min-w-0 flex-1">
            <p className="font-mono font-semibold">{wakingMessage}</p>
            <p className="mt-0.5 text-ink-secondary">
              Scale-to-zero container is spinning up; tokens stream automatically once warm.
            </p>
          </div>
        </div>
      )}

      {/* Load or Stream Error Banner */}
      {(loadError || streamError) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-danger/40 bg-danger/10 px-4 py-3 text-xs text-danger"
        >
          <div className="flex min-w-0 flex-1 items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="break-words text-ink-primary">
              {loadError ?? streamError}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadError ? onRetryHydrate : onRetryRun}
              disabled={!loadError && !canRetry}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-danger/50 bg-elevated px-3 text-xs font-semibold text-ink-primary hover:border-danger disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5 text-danger" />
              <span>Retry</span>
            </button>
            {!loadError && (
              <button
                type="button"
                onClick={onDismissError}
                className="min-h-[44px] rounded-md px-2.5 text-xs text-ink-secondary hover:text-ink-primary"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}

      {/* Scrollable Stage Body */}
      <div
        ref={scrollContainerRef}
        onScroll={() => {
          const el = scrollContainerRef.current;
          if (!el) return;
          const distanceFromBottom =
            el.scrollHeight - el.scrollTop - el.clientHeight;
          isNearBottomRef.current = distanceFromBottom < 120;
        }}
        className="studio-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6"
      >
        {isHydrating ? (
          <div className="space-y-4" aria-label="Loading room">
            <div className="h-6 w-48 animate-pulse rounded bg-elevated" />
            <div className="h-24 w-full animate-pulse rounded-md bg-elevated" />
            <div className="h-32 w-full animate-pulse rounded-md bg-elevated" />
          </div>
        ) : messages.length === 0 ? (
          <div className="mx-auto flex max-w-2xl flex-col justify-center py-4 sm:py-8">
            <span
              className={cn(
                "mb-3 inline-flex w-fit items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider",
                mode === "proof"
                  ? "border-proof/40 bg-proof/10 text-proof"
                  : "border-lyric/40 bg-lyric/10 text-lyric"
              )}
            >
              {mode === "proof"
                ? "Proof Mode · Zero-Code Math Intuition"
                : "Lyric Mode · SOUR & GUTS Studio Notes"}
            </span>
            <h2 className="font-serif text-2xl font-medium tracking-tight text-ink-primary sm:text-3xl">
              The tape is rolling. Queue a prompt to watch honeybeeAI think live.
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
              Every spectator sees the live{" "}
              <span className="font-mono text-xs text-ink-primary">
                &lt;think&gt;
              </span>{" "}
              reasoning stream, pinned whiteboard memory, and mid-stream redirects together.
            </p>

            {/* Empty State Starter Prompt Chips */}
            <div className="mt-6">
              <p className="mb-2.5 font-mono text-[11px] uppercase tracking-wider text-ink-muted">
                Starter Prompts
              </p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {STARTER_PROMPTS.map((item) => (
                  <button
                    key={item.prompt}
                    type="button"
                    onClick={() => onSelectStarter(item.prompt, item.mode)}
                    className="flex min-h-[60px] flex-col items-start justify-between gap-2 rounded-md border border-hairline bg-elevated p-3 text-left transition-colors duration-150 hover:border-border-strong"
                  >
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider",
                        item.mode === "proof"
                          ? "bg-proof/15 text-proof"
                          : "bg-lyric/15 text-lyric"
                      )}
                    >
                      {item.tag}
                    </span>
                    <span className="text-xs leading-relaxed text-ink-primary">
                      {item.prompt}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {messages.map((msg) => {
              if (msg.role === "redirect") {
                return (
                  <div
                    key={msg.id}
                    className="flex items-center gap-3 py-1"
                    role="separator"
                  >
                    <div className="h-px flex-1 bg-lyric/30" />
                    <span className="rounded-md border border-lyric/40 bg-lyric/10 px-3 py-1 font-mono text-xs text-lyric break-words">
                      {msg.answerText}
                    </span>
                    <div className="h-px flex-1 bg-lyric/30" />
                  </div>
                );
              }

              if (msg.role === "user") {
                return (
                  <article
                    key={msg.id}
                    className="border-b border-hairline pb-4"
                  >
                    <div className="mb-1.5 flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-ink-primary">
                        @{msg.authorHandle}
                      </span>
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 font-mono text-[10px] uppercase",
                          msg.mode === "proof"
                            ? "bg-proof/15 text-proof"
                            : "bg-lyric/15 text-lyric"
                        )}
                      >
                        {msg.mode === "proof" ? "Proof" : "Lyric"}
                      </span>
                    </div>
                    <p className="font-serif text-lg font-medium leading-snug text-ink-primary break-words">
                      {msg.answerText}
                    </p>
                  </article>
                );
              }

              const isStreamingMsg = msg.status === "streaming";

              return (
                <article
                  key={msg.id}
                  className="border-b border-hairline pb-6 last:border-b-0"
                >
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "font-serif text-sm font-semibold",
                          msg.mode === "proof" ? "text-proof" : "text-lyric"
                        )}
                      >
                        honeybeeAI
                      </span>
                      <span className="font-mono text-[11px] uppercase text-ink-muted">
                        {msg.mode === "proof" ? "Proof Mode" : "Lyric Mode"}
                      </span>
                    </div>
                    {msg.status === "redirected" && (
                      <span className="font-mono text-[11px] text-lyric">
                        pivoted mid-stream
                      </span>
                    )}
                    {isStreamingMsg && (
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-lyric">
                        <span className="h-1.5 w-1.5 animate-studio-pulse rounded-full bg-lyric" />
                        streaming
                      </span>
                    )}
                  </div>

                  <ThinkingTape
                    thinkingText={msg.thinkingText ?? ""}
                    isStreaming={isStreamingMsg && !msg.answerText}
                    mode={msg.mode}
                  />

                  {wakingMessage && isStreamingMsg && !msg.thinkingText && !msg.answerText ? (
                    <div className="space-y-2 py-2" aria-hidden="true">
                      <div className="h-4 w-3/4 animate-pulse rounded bg-elevated" />
                      <div className="h-4 w-1/2 animate-pulse rounded bg-elevated" />
                    </div>
                  ) : (
                    <FormattedAnswerBody
                      text={msg.answerText}
                      mode={msg.mode}
                    />
                  )}

                  {isStreamingMsg && (
                    <span
                      aria-hidden="true"
                      className="ml-0.5 inline-block h-4 w-1.5 animate-studio-pulse bg-lyric align-middle"
                    />
                  )}

                  <CitationStrip citations={msg.ragCitations} />
                </article>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}