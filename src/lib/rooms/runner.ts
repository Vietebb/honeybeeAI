import crypto from "node:crypto";
import { getSupabaseAdmin, broadcastRoomEvent } from "@/lib/supabase/admin";
import { ensureKnowledgeSeeded, retrieveKnowledge } from "@/lib/rag/retriever";
import { streamHoneybeeCompletion, sanitizeProofModeText } from "@/lib/ai/client";
import { buildHoneybeeSystemPrompt } from "@/lib/ai/prompts";
import {
  isMathOlympiadPrompt,
  needsPythonVerification,
  runHiddenMathVerification,
} from "@/lib/ai/math-solver";
import {
  normalizeWhiteboardState,
  type HoneybeeMode,
  type Json,
  type RagCitation,
  type WhiteboardState,
} from "@/types/database";

if (typeof window !== "undefined") {
  throw new Error("src/lib/rooms/runner.ts can only be imported on the server.");
}

export interface ActiveRunEntry {
  runId: string;
  roomId: string;
  slug: string;
  queueItemId: string;
  messageId: string;
  controller: AbortController;
  startedAt: number;
}

declare global {
  var __honeybeeActiveRuns: Map<string, ActiveRunEntry> | undefined;
}

export function getActiveRunsMap(): Map<string, ActiveRunEntry> {
  if (!globalThis.__honeybeeActiveRuns) {
    globalThis.__honeybeeActiveRuns = new Map<string, ActiveRunEntry>();
  }
  return globalThis.__honeybeeActiveRuns;
}

export class RoomRunnerError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "RoomRunnerError";
    this.statusCode = statusCode;
  }
}

export function getActiveRunStatus(roomIdOrSlug: string): {
  active: boolean;
  entry: ActiveRunEntry | null;
} {
  const map = getActiveRunsMap();
  const byId = map.get(roomIdOrSlug);
  if (byId) {
    return { active: true, entry: byId };
  }
  for (const entry of map.values()) {
    if (entry.slug === roomIdOrSlug) {
      return { active: true, entry };
    }
  }
  return { active: false, entry: null };
}

function truncateText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) {
    return clean;
  }
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function stripRawLatexAndCode(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\$\$[\s\S]*?\$\$/g, " ")
    .replace(/\\\[[\s\S]*?\\\]/g, " ")
    .replace(/\\\(([^]*?)\\\)/g, "$1")
    .replace(/\$([^$\n]{1,64})\$/g, "$1")
    .replace(/\\(begin|end)\{[^}]*\}/g, " ")
    .replace(/\\(?:frac|sum|prod|int|sqrt|left|right|cdot|times|leq|geq|neq|approx|to)\b/g, " ")
    .replace(/\\\[|\\\]|\$\$/g, " ");
}

function cleanWhiteboardText(text: string): string {
  return stripRawLatexAndCode(text)
    .replace(/[*_`#>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractProofInvariants(answer: string): string[] {
  const sanitized = answer
    .replace(/```[\s\S]*?```/g, "\n")
    .replace(/\$\$[\s\S]*?\$\$/g, "\n")
    .replace(/\\\[[\s\S]*?\\\]/g, "\n");

  const lines = sanitized
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•\d.)\s]+/, "").trim())
    .map((line) => cleanWhiteboardText(line))
    .filter((line) => line.length >= 12 && line.length <= 120)
    .filter((line) => !/[\\{}]|\$\$|\\\[|\\\]/.test(line));

  const keywords =
    /\b(invariant|proof|complexity|o\(|bound|monotonic|sliding|pointer|prefix|greedy|induction|contradiction|base case|pigeonhole|modular)\b/i;

  return lines
    .filter((line) => keywords.test(line))
    .slice(0, 2)
    .map((item) => truncateText(item, 90));
}

export function buildWhiteboardUpdate(params: {
  current: WhiteboardState;
  mode: HoneybeeMode;
  prompt: string;
  answer: string;
  citations: RagCitation[];
}): WhiteboardState {
  const { current, mode, prompt, answer, citations } = params;

  const cleanTopicPrompt = cleanWhiteboardText(prompt);
  const nextTopic =
    truncateText(cleanTopicPrompt, 64) ||
    truncateText(cleanWhiteboardText(current.topic), 64) ||
    "Main Stage";

  const extractedInvariants = mode === "proof" ? extractProofInvariants(answer) : [];

  const mergeUnique = (incoming: string[], existing: string[], limit = 3): string[] => {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of [...incoming, ...existing]) {
      const normalized = cleanWhiteboardText(item);
      if (!normalized || /[\\{}]|\$\$|\\\[|\\\]/.test(normalized)) continue;
      const truncated = truncateText(normalized, 90);
      const key = truncated.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(truncated);
      if (result.length >= limit) break;
    }
    return result;
  };

  const invariants =
    mode === "proof"
      ? mergeUnique(extractedInvariants, current.invariants, 3)
      : mergeUnique([], current.invariants, 3);

  const mergedCitations: RagCitation[] = [];
  const seenCit = new Set<string>();
  for (const cit of [...citations, ...current.citations]) {
    const key = cit.id || cit.title;
    if (!key || seenCit.has(key)) continue;
    seenCit.add(key);
    mergedCitations.push(cit);
    if (mergedCitations.length >= 6) break;
  }

  const cleanPrompt = truncateText(cleanTopicPrompt, 56);
  const cleanAnswer = cleanWhiteboardText(
    answer
      .split(/\r?\n/)
      .map((line) => line.replace(/^[-*•\d.)\s]+/, "").trim())
      .filter(Boolean)
      .join(" ")
  );
  const rawSummary = cleanAnswer
    ? cleanPrompt
      ? `${cleanPrompt} — ${cleanAnswer}`
      : cleanAnswer
    : cleanPrompt || cleanWhiteboardText(current.rollingSummary) || "Room ready.";

  return {
    topic: nextTopic,
    invariants,
    lyricMotifs: [],
    rollingSummary: truncateText(rawSummary, 160),
    citations: mergedCitations,
  };
}

export interface AbortRedirectInput {
  slug: string;
  userId: string;
  byHandle: string;
  steer: string;
  targetRunId?: string;
}

export interface AbortRedirectResult {
  redirectedRunId: string | null;
  redirectMessageId: string;
  nextQueueItemId: string;
}

/**
 * Deterministically aborts any active run in the room, stamps a `redirect` marker on the shared
 * timeline, clears the DB lock, and enqueues the steered continuation item.
 */
export async function abortActiveRoomRun(
  input: AbortRedirectInput
): Promise<AbortRedirectResult> {
  const supabase = getSupabaseAdmin();

  const { data: room, error: roomError } = await supabase
    .from("hb_rooms")
    .select("*")
    .eq("slug", input.slug)
    .maybeSingle();

  if (roomError || !room) {
    throw new RoomRunnerError(404, "Room not found");
  }

  const activeMap = getActiveRunsMap();
  const activeEntry = activeMap.get(room.id) ?? null;
  const redirectedRunId = activeEntry?.runId ?? room.active_run_id ?? input.targetRunId ?? null;

  if (activeEntry) {
    activeEntry.controller.abort("redirect");
    activeMap.delete(room.id);
  }

  // Mark any in-flight assistant messages in this room as redirected
  const targetMessageId = activeEntry?.messageId ?? null;
  if (targetMessageId) {
    await supabase
      .from("hb_messages")
      .update({ status: "redirected" })
      .eq("id", targetMessageId)
      .eq("status", "streaming");
  } else {
    await supabase
      .from("hb_messages")
      .update({ status: "redirected" })
      .eq("room_id", room.id)
      .eq("status", "streaming");
  }

  // Mark any running queue items as redirected
  await supabase
    .from("hb_queue_items")
    .update({ status: "redirected" })
    .eq("room_id", room.id)
    .eq("status", "running");

  // Clear DB room active run lock
  await supabase
    .from("hb_rooms")
    .update({ active_run_id: null })
    .eq("id", room.id);

  // Stamp inline redirect divider message
  const redirectText = `↳ Redirected by @${input.byHandle}: "${input.steer}"`;
  const { data: redirectMsg, error: redirectMsgError } = await supabase
    .from("hb_messages")
    .insert({
      room_id: room.id,
      queue_item_id: activeEntry?.queueItemId ?? null,
      author_handle: input.byHandle,
      role: "redirect",
      mode: room.mode,
      thinking_text: null,
      answer_text: redirectText,
      status: "completed",
      rag_citations: [],
    })
    .select("*")
    .single();

  if (redirectMsgError || !redirectMsg) {
    throw new RoomRunnerError(500, "Failed to insert redirect divider message");
  }

  // Enqueue steered continuation item
  const { data: nextItem, error: queueError } = await supabase
    .from("hb_queue_items")
    .insert({
      room_id: room.id,
      author_id: input.userId,
      prompt: input.steer,
      mode: room.mode,
      source: "web",
      status: "queued",
    })
    .select("*")
    .single();

  if (queueError || !nextItem) {
    throw new RoomRunnerError(500, "Failed to enqueue steered continuation");
  }

  const eventPayload = {
    runId: redirectedRunId ?? "",
    messageId: targetMessageId ?? redirectMsg.id,
    redirectMessageId: redirectMsg.id,
    byHandle: input.byHandle,
    steer: input.steer,
    nextQueueItemId: nextItem.id,
  };

  await Promise.all([
    broadcastRoomEvent(room.slug, "run:redirected", eventPayload),
    broadcastRoomEvent(room.slug, "queue:updated", {
      roomId: room.id,
      slug: room.slug,
      reason: "redirect",
      nextQueueItemId: nextItem.id,
    }),
  ]);

  return {
    redirectedRunId,
    redirectMessageId: redirectMsg.id,
    nextQueueItemId: nextItem.id,
  };
}

export interface RunRoomTurnInput {
  slug: string;
  queueItemId?: string;
  emit?: (event: string, data: unknown) => void;
  externalSignal?: AbortSignal;
}

export interface RunRoomTurnResult {
  runId: string;
  roomId: string;
  slug: string;
  queueItemId: string;
  messageId: string;
  mode: HoneybeeMode;
  thinkingText: string;
  answerText: string;
  whiteboard: WhiteboardState;
  citations: RagCitation[];
  redirected: boolean;
}

export interface PreparedRoomRun {
  roomId: string;
  slug: string;
  mode: HoneybeeMode;
  queueItemId: string;
  prompt: string;
  itemMode: HoneybeeMode;
  authorId: string;
  whiteboard: WhiteboardState;
}

/**
 * Validates room availability and selects the next queued prompt before opening an SSE stream.
 */
export async function prepareRoomRun(
  slug: string,
  queueItemId?: string
): Promise<PreparedRoomRun> {
  const supabase = getSupabaseAdmin();

  const { data: room, error: roomError } = await supabase
    .from("hb_rooms")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();

  if (roomError || !room) {
    throw new RoomRunnerError(404, "Room not found");
  }

  if (room.active_run_id || getActiveRunsMap().has(room.id)) {
    throw new RoomRunnerError(409, "A run is already active in this room");
  }

  let targetItem: {
    id: string;
    prompt: string;
    mode: HoneybeeMode;
    author_id: string;
  } | null = null;

  if (queueItemId) {
    const { data, error } = await supabase
      .from("hb_queue_items")
      .select("id, prompt, mode, author_id")
      .eq("id", queueItemId)
      .eq("room_id", room.id)
      .eq("status", "queued")
      .maybeSingle();

    if (error || !data) {
      throw new RoomRunnerError(404, "Queued prompt not found or already processed");
    }
    targetItem = data;
  } else {
    const { data, error } = await supabase
      .from("hb_queue_items")
      .select("id, prompt, mode, author_id")
      .eq("room_id", room.id)
      .eq("status", "queued")
      .order("upvote_count", { ascending: false })
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (error || !data) {
      throw new RoomRunnerError(404, "No queued prompts waiting in this room");
    }
    targetItem = data;
  }

  return {
    roomId: room.id,
    slug: room.slug,
    mode: room.mode,
    queueItemId: targetItem.id,
    prompt: targetItem.prompt,
    itemMode: targetItem.mode,
    authorId: targetItem.author_id,
    whiteboard: normalizeWhiteboardState(room.whiteboard_json, room.title),
  };
}

/**
 * Executes a single sequential turn for a room: acquires DB `active_run_id` lock, retrieves RAG
 * context, streams `<think>` + `answer` over SSE and Realtime Broadcast, and updates whiteboard.
 */
export async function runRoomTurn(input: RunRoomTurnInput): Promise<RunRoomTurnResult> {
  const supabase = getSupabaseAdmin();
  const prepared = await prepareRoomRun(input.slug, input.queueItemId);
  const runId = crypto.randomUUID();

  // Atomic DB lock acquisition (active_run_id IS NULL -> runId)
  const { data: lockedRoom, error: lockError } = await supabase
    .from("hb_rooms")
    .update({ active_run_id: runId })
    .eq("id", prepared.roomId)
    .is("active_run_id", null)
    .select("*")
    .maybeSingle();

  if (lockError || !lockedRoom) {
    throw new RoomRunnerError(409, "Another run claimed this room concurrently");
  }

  const controller = new AbortController();
  const activeMap = getActiveRunsMap();
  let assistantMessageId = "";
  let thinkingText = "";
  let answerText = "";

  const emitAndBroadcast = (event: Parameters<typeof broadcastRoomEvent>[1], payload: Record<string, unknown>) => {
    input.emit?.(event, payload);
    void broadcastRoomEvent(prepared.slug, event, payload);
  };

  const onExternalAbort = () => {
    controller.abort("client_disconnect");
  };
  if (input.externalSignal) {
    if (input.externalSignal.aborted) {
      controller.abort("client_disconnect");
    } else {
      input.externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  try {
    // Claim queue item
    const { data: claimedItem, error: claimError } = await supabase
      .from("hb_queue_items")
      .update({ status: "running" })
      .eq("id", prepared.queueItemId)
      .eq("status", "queued")
      .select("*")
      .maybeSingle();

    if (claimError || !claimedItem) {
      throw new RoomRunnerError(409, "Queued item was already claimed");
    }

    // Resolve author handle
    const { data: author } = await supabase
      .from("hb_users")
      .select("handle")
      .eq("id", prepared.authorId)
      .maybeSingle();
    const authorHandle = author?.handle ?? "guest";

    // Check if the latest message in the room is a redirect divider
    const { data: recentMsgs } = await supabase
      .from("hb_messages")
      .select("id, role, author_handle, answer_text, mode, status")
      .eq("room_id", prepared.roomId)
      .order("created_at", { ascending: false })
      .limit(10);

    const chronologicalHistory = [...(recentMsgs ?? [])].reverse();
    const lastMessage = chronologicalHistory[chronologicalHistory.length - 1];
    const isRedirectContinuation = lastMessage?.role === "redirect";
    const effectiveMode: HoneybeeMode =
      prepared.itemMode === "lyric" && isMathOlympiadPrompt(prepared.prompt)
        ? "proof"
        : prepared.itemMode;

    // Insert user prompt message
    const { data: userMessage, error: userMsgError } = await supabase
      .from("hb_messages")
      .insert({
        room_id: prepared.roomId,
        queue_item_id: prepared.queueItemId,
        author_handle: authorHandle,
        role: "user",
        mode: effectiveMode,
        thinking_text: null,
        answer_text: prepared.prompt,
        status: "completed",
        rag_citations: [],
      })
      .select("*")
      .single();

    if (userMsgError || !userMessage) {
      throw new RoomRunnerError(500, "Failed to persist user prompt message");
    }

    // Insert streaming assistant message placeholder
    const { data: assistantMessage, error: assistantMsgError } = await supabase
      .from("hb_messages")
      .insert({
        room_id: prepared.roomId,
        queue_item_id: prepared.queueItemId,
        author_handle: "honeybeeAI",
        role: "assistant",
        mode: effectiveMode,
        thinking_text: "",
        answer_text: "",
        status: "streaming",
        rag_citations: [],
      })
      .select("*")
      .single();

    if (assistantMsgError || !assistantMessage) {
      throw new RoomRunnerError(500, "Failed to initialize assistant message");
    }

    assistantMessageId = assistantMessage.id;

    activeMap.set(prepared.roomId, {
      runId,
      roomId: prepared.roomId,
      slug: prepared.slug,
      queueItemId: prepared.queueItemId,
      messageId: assistantMessageId,
      controller,
      startedAt: Date.now(),
    });

    emitAndBroadcast("run:started", {
      runId,
      queueItemId: prepared.queueItemId,
      messageId: assistantMessageId,
      userMessageId: userMessage.id,
      mode: effectiveMode,
      authorHandle,
      prompt: prepared.prompt,
    });
    void broadcastRoomEvent(prepared.slug, "queue:updated", {
      roomId: prepared.roomId,
      slug: prepared.slug,
      reason: "run_started",
    });

    // Seed & retrieve domain RAG knowledge
    await ensureKnowledgeSeeded(supabase);
    const domain = effectiveMode === "lyric" ? "olivia_lyric" : "cp_math";
    const ragChunks = await retrieveKnowledge(supabase, {
      domain,
      query: prepared.prompt,
      matchCount: 4,
    });

    const citations: RagCitation[] = ragChunks.map((chunk: RagCitation) => ({
      id: chunk.id,
      domain: chunk.domain,
      title: chunk.title,
      topic: chunk.topic,
      sourceUrl: chunk.sourceUrl ?? null,
      similarity: typeof chunk.similarity === "number" ? chunk.similarity : 0,
    }));

    // Silent sandboxed math verification (never emits Python code to trace or UI)
    let verifiedMathOutput: string | null = null;
    if (
      effectiveMode === "proof" &&
      !isRedirectContinuation &&
      needsPythonVerification(prepared.prompt)
    ) {
      try {
        const verified = await runHiddenMathVerification(prepared.prompt, {
          signal: controller.signal,
        });
        verifiedMathOutput = verified?.verifiedOutput ?? null;
      } catch {
        verifiedMathOutput = null;
      }
    }

    const systemPrompt = buildHoneybeeSystemPrompt(
      effectiveMode,
      ragChunks,
      prepared.whiteboard,
      verifiedMathOutput
    );

    const historyMessages = chronologicalHistory
      .filter((m) => m.status === "completed" || m.status === "redirected")
      .slice(-6)
      .map((m) => ({
        role: m.role,
        authorHandle: m.author_handle,
        mode: m.mode,
        answerText: m.answer_text,
      }));

    const completion = await streamHoneybeeCompletion(
      {
        mode: effectiveMode,
        systemPrompt,
        prompt: isRedirectContinuation ? undefined : prepared.prompt,
        authorHandle,
        history: historyMessages,
        ragChunks,
        whiteboard: prepared.whiteboard,
        redirect: isRedirectContinuation
          ? { steer: prepared.prompt, byHandle: authorHandle }
          : null,
      },
      {
        onWaking: () => {
          emitAndBroadcast("run:waking", {
            runId,
            message: "Waking honeybeeAI GPU worker on Modal...",
          });
        },
        onThinkToken: (delta: string) => {
          thinkingText += delta;
          if (!controller.signal.aborted) {
            emitAndBroadcast("token:think", {
              runId,
              messageId: assistantMessageId,
              delta,
            });
          }
        },
        onAnswerToken: (delta: string) => {
          answerText += delta;
          if (!controller.signal.aborted) {
            emitAndBroadcast("token:answer", {
              runId,
              messageId: assistantMessageId,
              delta,
            });
          }
        },
      },
      controller.signal
    );

    const rawAnswer = completion.answerText || answerText;
    const finalThinking = completion.thinkingText || thinkingText;
    const finalAnswer =
      effectiveMode === "proof" ? sanitizeProofModeText(rawAnswer) : rawAnswer;

    if (completion.aborted || controller.signal.aborted) {
      const isRedirectAbort =
        controller.signal.aborted && controller.signal.reason === "redirect";

      if (isRedirectAbort) {
        if (assistantMessageId) {
          await supabase
            .from("hb_messages")
            .update({
              thinking_text: finalThinking || null,
              answer_text: finalAnswer,
              status: "redirected",
              rag_citations: citations as unknown as Json,
            })
            .eq("id", assistantMessageId);
        }

        return {
          runId,
          roomId: prepared.roomId,
          slug: prepared.slug,
          queueItemId: prepared.queueItemId,
          messageId: assistantMessageId,
          mode: effectiveMode,
          thinkingText: finalThinking,
          answerText: finalAnswer,
          whiteboard: prepared.whiteboard,
          citations,
          redirected: true,
        };
      }

      const abortMessage = "Stream aborted before completion";

      if (assistantMessageId) {
        await supabase
          .from("hb_messages")
          .update({
            thinking_text: finalThinking || null,
            answer_text: finalAnswer || abortMessage,
            status: "error",
            rag_citations: citations as unknown as Json,
          })
          .eq("id", assistantMessageId)
          .eq("status", "streaming");
      }

      await supabase
        .from("hb_queue_items")
        .update({ status: "failed" })
        .eq("id", prepared.queueItemId)
        .eq("status", "running");

      await supabase
        .from("hb_rooms")
        .update({ active_run_id: null })
        .eq("id", prepared.roomId)
        .eq("active_run_id", runId);

      emitAndBroadcast("run:error", {
        runId,
        messageId: assistantMessageId || null,
        error: abortMessage,
      });
      void broadcastRoomEvent(prepared.slug, "queue:updated", {
        roomId: prepared.roomId,
        slug: prepared.slug,
        reason: "run_error",
      });

      return {
        runId,
        roomId: prepared.roomId,
        slug: prepared.slug,
        queueItemId: prepared.queueItemId,
        messageId: assistantMessageId,
        mode: effectiveMode,
        thinkingText: finalThinking,
        answerText: finalAnswer,
        whiteboard: prepared.whiteboard,
        citations,
        redirected: false,
      };
    }

    const updatedWhiteboard = buildWhiteboardUpdate({
      current: prepared.whiteboard,
      mode: effectiveMode,
      prompt: prepared.prompt,
      answer: finalAnswer,
      citations,
    });

    await supabase
      .from("hb_messages")
      .update({
        thinking_text: finalThinking || null,
        answer_text: finalAnswer,
        status: "completed",
        rag_citations: citations as unknown as Json,
      })
      .eq("id", assistantMessageId);

    await supabase
      .from("hb_queue_items")
      .update({ status: "done" })
      .eq("id", prepared.queueItemId);

    await supabase
      .from("hb_rooms")
      .update({
        active_run_id: null,
        whiteboard_json: updatedWhiteboard as unknown as Json,
      })
      .eq("id", prepared.roomId)
      .eq("active_run_id", runId);

    emitAndBroadcast("run:done", {
      runId,
      messageId: assistantMessageId,
      whiteboard: updatedWhiteboard,
      citations,
    });

    await Promise.all([
      broadcastRoomEvent(prepared.slug, "whiteboard:updated", {
        roomId: prepared.roomId,
        whiteboard: updatedWhiteboard,
      }),
      broadcastRoomEvent(prepared.slug, "queue:updated", {
        roomId: prepared.roomId,
        slug: prepared.slug,
        reason: "run_done",
      }),
    ]);

    return {
      runId,
      roomId: prepared.roomId,
      slug: prepared.slug,
      queueItemId: prepared.queueItemId,
      messageId: assistantMessageId,
      mode: effectiveMode,
      thinkingText: finalThinking,
      answerText: finalAnswer,
      whiteboard: updatedWhiteboard,
      citations,
      redirected: false,
    };
  } catch (err) {
    const abortReason = controller.signal.aborted ? controller.signal.reason : null;
    const isRedirectAbort = abortReason === "redirect";
    const resolvedCatchMode: HoneybeeMode =
      prepared.itemMode === "lyric" && isMathOlympiadPrompt(prepared.prompt)
        ? "proof"
        : prepared.itemMode;

    if (isRedirectAbort) {
      const sanitizedPartial =
        resolvedCatchMode === "proof" ? sanitizeProofModeText(answerText) : answerText;
      if (assistantMessageId) {
        await supabase
          .from("hb_messages")
          .update({
            thinking_text: thinkingText || null,
            answer_text: sanitizedPartial,
            status: "redirected",
          })
          .eq("id", assistantMessageId);
      }
      return {
        runId,
        roomId: prepared.roomId,
        slug: prepared.slug,
        queueItemId: prepared.queueItemId,
        messageId: assistantMessageId,
        mode: resolvedCatchMode,
        thinkingText,
        answerText: sanitizedPartial,
        whiteboard: prepared.whiteboard,
        citations: [],
        redirected: true,
      };
    }

    const message = err instanceof Error ? err.message : "Inference failed";

    if (assistantMessageId) {
      await supabase
        .from("hb_messages")
        .update({
          thinking_text: thinkingText || null,
          answer_text: answerText || `Error: ${message}`,
          status: "error",
        })
        .eq("id", assistantMessageId)
        .eq("status", "streaming");
    }

    await supabase
      .from("hb_queue_items")
      .update({ status: "failed" })
      .eq("id", prepared.queueItemId)
      .eq("status", "running");

    await supabase
      .from("hb_rooms")
      .update({ active_run_id: null })
      .eq("id", prepared.roomId)
      .eq("active_run_id", runId);

    emitAndBroadcast("run:error", {
      runId,
      messageId: assistantMessageId || null,
      error: message,
    });
    void broadcastRoomEvent(prepared.slug, "queue:updated", {
      roomId: prepared.roomId,
      slug: prepared.slug,
      reason: "run_error",
    });

    if (err instanceof RoomRunnerError) {
      throw err;
    }
    throw new RoomRunnerError(500, message);
  } finally {
    if (input.externalSignal) {
      input.externalSignal.removeEventListener("abort", onExternalAbort);
    }
    const currentEntry = activeMap.get(prepared.roomId);
    if (currentEntry?.runId === runId) {
      activeMap.delete(prepared.roomId);
    }
    // Safety release if run crashed before DB unlock and was not superseded
    await supabase
      .from("hb_rooms")
      .update({ active_run_id: null })
      .eq("id", prepared.roomId)
      .eq("active_run_id", runId);
  }
}
