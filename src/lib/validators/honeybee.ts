import { z } from "zod";

export const HANDLE_REGEX = /^[a-zA-Z0-9_]{2,24}$/;
export const SLUG_REGEX = /^[a-z0-9-]{2,48}$/;

export const HoneybeeModeSchema = z.enum(["lyric"], {
  errorMap: () => ({
    message: "honeybeeAI is music-only (Lyric Mode). Proof Mode has been retired.",
  }),
});

export const SessionLoginSchema = z.object({
  handle: z
    .string()
    .trim()
    .regex(HANDLE_REGEX, "Handle must be 2-24 characters using letters, numbers, or underscores"),
});

export const CreateRoomSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Room title is required")
    .max(80, "Room title must be at most 80 characters"),
  slug: z
    .string()
    .trim()
    .regex(SLUG_REGEX, "Slug must be 2-48 lowercase letters, numbers, or hyphens")
    .optional(),
  mode: HoneybeeModeSchema.default("lyric"),
});

export const SwitchModeSchema = z.object({
  mode: HoneybeeModeSchema,
});

export const EnqueuePromptSchema = z.object({
  prompt: z
    .string()
    .trim()
    .min(1, "Prompt cannot be empty")
    .max(1200, "Prompt must be at most 1200 characters"),
  mode: HoneybeeModeSchema.optional(),
});

export const UpvoteSchema = z.object({
  queueItemId: z.string().uuid("queueItemId must be a valid UUID"),
});

export const RunRoomSchema = z.object({
  queueItemId: z.string().uuid("queueItemId must be a valid UUID").optional(),
});

export const RedirectRunSchema = z.object({
  steer: z
    .string()
    .trim()
    .min(1, "Redirect steer cannot be empty")
    .max(600, "Redirect steer must be at most 600 characters"),
  targetRunId: z.string().uuid("targetRunId must be a valid UUID").optional(),
});

export const HandoffMicSchema = z.object({
  targetHandle: z
    .string()
    .trim()
    .regex(HANDLE_REGEX, "targetHandle must be a valid 2-24 char handle")
    .optional(),
});

const TelegramUserSchema = z
  .object({
    id: z.number().int().positive(),
    is_bot: z.boolean().optional(),
    first_name: z.string().optional(),
    last_name: z.string().optional(),
    username: z.string().optional(),
  })
  .passthrough();

const TelegramChatSchema = z
  .object({
    id: z.number().int(),
    type: z.string().optional(),
    title: z.string().optional(),
    username: z.string().optional(),
  })
  .passthrough();

const TelegramMessageSchema = z
  .object({
    message_id: z.number().int(),
    from: TelegramUserSchema.optional(),
    chat: TelegramChatSchema,
    date: z.number().int().optional(),
    text: z.string().optional(),
  })
  .passthrough();

export const TelegramWebhookSchema = z
  .object({
    update_id: z.number().int(),
    message: TelegramMessageSchema.optional(),
    edited_message: TelegramMessageSchema.optional(),
  })
  .passthrough();

export type TelegramUpdateInput = z.infer<typeof TelegramWebhookSchema>;
