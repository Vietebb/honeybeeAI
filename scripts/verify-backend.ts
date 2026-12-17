import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

process.env.HONEYBEE_SESSION_SECRET ||= "verify-backend-session-secret-0123456789abcdef";
process.env.TELEGRAM_WEBHOOK_SECRET ||= "verify-backend-telegram-secret-0123456789abcdef";

async function main() {
  const root = process.cwd();

  // 1. Verify SQL migration invariants
  const migrationPath = path.join(
    root,
    "supabase",
    "migrations",
    "20261217100001_honeybee_schema.sql"
  );
  assert.ok(fs.existsSync(migrationPath), "Missing migration SQL file");
  const sql = fs.readFileSync(migrationPath, "utf8");

  assert.match(sql, /CREATE EXTENSION IF NOT EXISTS vector;/i);
  for (const table of [
    "hb_users",
    "hb_rooms",
    "hb_queue_items",
    "hb_queue_upvotes",
    "hb_messages",
    "hb_knowledge_chunks",
  ]) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`, "i"));
    assert.match(
      sql,
      new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY;`, "i")
    );
  }
  assert.match(sql, /'main-stage'/);
  assert.match(sql, /hb_toggle_queue_upvote/);
  assert.match(sql, /hb_sync_queue_upvote_count/);
  assert.match(sql, /hb_match_knowledge_chunks/);
  assert.match(sql, /ALTER PUBLICATION supabase_realtime ADD TABLE public\.hb_rooms/i);
  assert.doesNotMatch(sql, /\bDROP\b|\bTRUNCATE\b/i, "Migration must be additive-only");
  assert.doesNotMatch(sql, /\bauth\.users\b/i, "Migration must never touch auth.users");

  const v3MigrationPath = path.join(
    root,
    "supabase",
    "migrations",
    "20261218100001_honeybee_v3_guardrails.sql"
  );
  assert.ok(fs.existsSync(v3MigrationPath), "Missing v3 guardrails migration SQL file");
  const v3Sql = fs.readFileSync(v3MigrationPath, "utf8");
  assert.match(v3Sql, /hb_queue_items_prompt_len_check/i);
  assert.match(v3Sql, /BETWEEN 1 AND 1200/i);
  assert.match(v3Sql, /CREATE TABLE IF NOT EXISTS public\.hb_guardrail_policies\b/i);
  assert.match(v3Sql, /ALTER TABLE public\.hb_guardrail_policies ENABLE ROW LEVEL SECURITY;/i);
  assert.doesNotMatch(v3Sql, /\bauth\.users\b|\bbubble\b/i, "v3 migration must never touch auth.users or bubble");

  // 2. Verify all 11 API route files exist & dynamic routes await Promise params
  const expectedRoutes = [
    "src/app/api/health/route.ts",
    "src/app/api/auth/session/route.ts",
    "src/app/api/rooms/route.ts",
    "src/app/api/rooms/[slug]/route.ts",
    "src/app/api/rooms/[slug]/mode/route.ts",
    "src/app/api/rooms/[slug]/queue/route.ts",
    "src/app/api/rooms/[slug]/upvote/route.ts",
    "src/app/api/rooms/[slug]/run/route.ts",
    "src/app/api/rooms/[slug]/redirect/route.ts",
    "src/app/api/rooms/[slug]/handoff/route.ts",
    "src/app/api/telegram/webhook/route.ts",
  ];
  for (const rel of expectedRoutes) {
    const full = path.join(root, rel);
    assert.ok(fs.existsSync(full), `Missing API route: ${rel}`);
    if (rel.includes("[slug]")) {
      const content = fs.readFileSync(full, "utf8");
      assert.match(content, /params:\s*Promise<\{\s*slug:\s*string\s*\}>/);
      assert.match(content, /await context\.params/);
    }
  }

  // 3. Verify Session HMAC & timingSafeEqual
  const { signSessionToken, verifySessionToken } = await import("../src/lib/auth/session");
  const user = {
    id: "11111111-1111-4111-8111-111111111111",
    handle: "honeybee_fan",
    createdAt: "2026-12-17T00:00:00.000Z",
  };
  const token = signSessionToken(user);
  assert.deepEqual(verifySessionToken(token), user);
  assert.equal(verifySessionToken(`${token}x`), null);

  // 4. Verify Zod validators
  const { EnqueuePromptSchema, RedirectRunSchema, SessionLoginSchema } = await import(
    "../src/lib/validators/honeybee"
  );
  assert.equal(SessionLoginSchema.safeParse({ handle: "olivia_99" }).success, true);
  assert.equal(SessionLoginSchema.safeParse({ handle: "x" }).success, false);
  assert.equal(EnqueuePromptSchema.safeParse({ prompt: "   " }).success, false);
  assert.equal(EnqueuePromptSchema.safeParse({ prompt: "a".repeat(1200) }).success, true);
  assert.equal(EnqueuePromptSchema.safeParse({ prompt: "a".repeat(1201) }).success, false);
  assert.equal(
    EnqueuePromptSchema.safeParse({ prompt: "Explain two pointers invariant", mode: "proof" }).success,
    true
  );
  assert.equal(RedirectRunSchema.safeParse({ steer: "s".repeat(600) }).success, true);
  assert.equal(RedirectRunSchema.safeParse({ steer: "s".repeat(601) }).success, false);

  // 5. Verify Telegram secret & parser
  const { verifyTelegramSecret, parseTelegramCommand } = await import(
    "../src/lib/telegram/bot"
  );
  assert.equal(verifyTelegramSecret(process.env.TELEGRAM_WEBHOOK_SECRET), true);
  assert.equal(verifyTelegramSecret("wrong-secret"), false);
  assert.deepEqual(parseTelegramCommand("/mode proof"), {
    type: "mode",
    mode: "proof",
    rawArg: "proof",
  });
  assert.deepEqual(parseTelegramCommand("/ask Why does GUTS bridge hit so hard?"), {
    type: "ask",
    prompt: "Why does GUTS bridge hit so hard?",
  });

  console.log("verify-backend: all backend invariants passed.");
}

main().catch((err) => {
  console.error("verify-backend failed:", err);
  process.exit(1);
});
