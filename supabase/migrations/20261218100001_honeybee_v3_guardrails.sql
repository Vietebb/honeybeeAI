-- honeybeeAI v3 Additive Migration: 1200-Char Prompt Limit & Guardrail Policies
-- Strictly isolated to public.hb_* tables.

-- 1. Dynamically drop existing prompt CHECK constraint on public.hb_queue_items and raise limit to 1200 chars
DO $$
DECLARE
  v_conname text;
BEGIN
  FOR v_conname IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'hb_queue_items'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ~* '\bprompt\b'
  LOOP
    EXECUTE format('ALTER TABLE public.hb_queue_items DROP CONSTRAINT IF EXISTS %I', v_conname);
  END LOOP;

  ALTER TABLE public.hb_queue_items
    ADD CONSTRAINT hb_queue_items_prompt_len_check
    CHECK (char_length(btrim(prompt)) BETWEEN 1 AND 1200);
END $$;

-- 2. Create public.hb_guardrail_policies for Supabase-backed prompt moderation policies
CREATE TABLE IF NOT EXISTS public.hb_guardrail_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  policy_type text NOT NULL CHECK (policy_type IN ('allow', 'block_safety', 'block_offtopic')),
  title text NOT NULL,
  description text NOT NULL,
  examples text[] NOT NULL DEFAULT '{}',
  embedding vector(384) NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.hb_guardrail_policies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hb_guardrail_policies FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.hb_guardrail_policies TO service_role;
