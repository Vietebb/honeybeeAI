-- honeybeeAI MVP Schema (Additive-only, strictly isolated hb_* namespace)
-- Zero modifications to any non-hb_* schema objects.

CREATE EXTENSION IF NOT EXISTS vector;

-- 1. Users (lightweight handle sessions & Telegram bridge accounts)
CREATE TABLE IF NOT EXISTS public.hb_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  handle text NOT NULL UNIQUE CHECK (handle ~ '^[a-zA-Z0-9_]{2,24}$'),
  telegram_user_id bigint UNIQUE NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Rooms (seeded with 'main-stage')
CREATE TABLE IF NOT EXISTS public.hb_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{2,48}$'),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 80),
  mode text NOT NULL DEFAULT 'lyric' CHECK (mode IN ('lyric', 'proof')),
  active_driver_id uuid NULL REFERENCES public.hb_users(id) ON DELETE SET NULL,
  active_run_id uuid NULL,
  whiteboard_json jsonb NOT NULL DEFAULT '{"topic":"Main Stage","invariants":[],"lyricMotifs":[],"rollingSummary":"Room ready. Ask an Olivia Rodrigo lyric/lore question or a competitive programming math intuition question.","citations":[]}'::jsonb,
  is_public boolean NOT NULL DEFAULT true,
  created_by uuid NULL REFERENCES public.hb_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.hb_rooms (slug, title, mode, is_public, whiteboard_json)
VALUES (
  'main-stage',
  'Main Stage',
  'lyric',
  true,
  '{"topic":"Main Stage — Olivia Lore & CP Math Intuition","invariants":["Explain mathematical structure and invariants without emitting raw code","Ground Olivia Rodrigo notes in SOUR and GUTS context"],"lyricMotifs":["SOUR","GUTS","bridge tension"],"rollingSummary":"Welcome to honeybeeAI Main Stage. Switch freely between Lyric Mode and Proof Mode, upvote prompts, or redirect mid-stream.","citations":[]}'::jsonb
)
ON CONFLICT (slug) DO NOTHING;

-- 3. Prompt Queue Items
CREATE TABLE IF NOT EXISTS public.hb_queue_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.hb_rooms(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.hb_users(id) ON DELETE CASCADE,
  prompt text NOT NULL CHECK (char_length(btrim(prompt)) BETWEEN 1 AND 500),
  mode text NOT NULL CHECK (mode IN ('lyric', 'proof')),
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'telegram')),
  telegram_chat_id bigint NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'redirected', 'failed')),
  upvote_count integer NOT NULL DEFAULT 0 CHECK (upvote_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS hb_queue_items_room_rank_idx
  ON public.hb_queue_items (room_id, status, upvote_count DESC, created_at ASC);

-- 4. Queue Upvotes (1 upvote per user per queued item)
CREATE TABLE IF NOT EXISTS public.hb_queue_upvotes (
  queue_item_id uuid NOT NULL REFERENCES public.hb_queue_items(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.hb_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (queue_item_id, user_id)
);

-- 5. Shared Room Messages & Reasoning Traces
CREATE TABLE IF NOT EXISTS public.hb_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.hb_rooms(id) ON DELETE CASCADE,
  queue_item_id uuid NULL REFERENCES public.hb_queue_items(id) ON DELETE SET NULL,
  author_handle text NOT NULL,
  role text NOT NULL CHECK (role IN ('user', 'assistant', 'redirect')),
  mode text NOT NULL CHECK (mode IN ('lyric', 'proof')),
  thinking_text text NULL,
  answer_text text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('streaming', 'completed', 'redirected', 'error')),
  rag_citations jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS hb_messages_room_created_idx
  ON public.hb_messages (room_id, created_at ASC);

-- 6. Domain Knowledge Chunks (Olivia Rodrigo SOUR/GUTS + CP Math & Beginner YouTube Tutorials)
CREATE TABLE IF NOT EXISTS public.hb_knowledge_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  domain text NOT NULL CHECK (domain IN ('olivia_lyric', 'cp_math')),
  title text NOT NULL,
  topic text NOT NULL,
  content text NOT NULL,
  source_url text NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  embedding vector(384) NULL,
  fts tsvector GENERATED ALWAYS AS (
    to_tsvector('english', coalesce(title, '') || ' ' || coalesce(topic, '') || ' ' || coalesce(content, ''))
  ) STORED,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS hb_knowledge_chunks_domain_idx
  ON public.hb_knowledge_chunks (domain);

CREATE INDEX IF NOT EXISTS hb_knowledge_chunks_fts_idx
  ON public.hb_knowledge_chunks USING GIN (fts);

CREATE INDEX IF NOT EXISTS hb_knowledge_chunks_embedding_hnsw_idx
  ON public.hb_knowledge_chunks USING hnsw (embedding vector_cosine_ops);

-- Triggers & Functions
CREATE OR REPLACE FUNCTION public.hb_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  CREATE TRIGGER hb_rooms_set_updated_at
    BEFORE UPDATE ON public.hb_rooms
    FOR EACH ROW
    EXECUTE FUNCTION public.hb_set_updated_at();
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;

DO $$
BEGIN
  CREATE TRIGGER hb_messages_set_updated_at
    BEFORE UPDATE ON public.hb_messages
    FOR EACH ROW
    EXECUTE FUNCTION public.hb_set_updated_at();
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;

CREATE OR REPLACE FUNCTION public.hb_sync_queue_upvote_count()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.hb_queue_items
    SET upvote_count = upvote_count + 1
    WHERE id = NEW.queue_item_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.hb_queue_items
    SET upvote_count = GREATEST(upvote_count - 1, 0)
    WHERE id = OLD.queue_item_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

DO $$
BEGIN
  CREATE TRIGGER hb_queue_upvotes_sync_count
    AFTER INSERT OR DELETE ON public.hb_queue_upvotes
    FOR EACH ROW
    EXECUTE FUNCTION public.hb_sync_queue_upvote_count();
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;

CREATE OR REPLACE FUNCTION public.hb_toggle_queue_upvote(
  p_queue_item_id uuid,
  p_user_id uuid
)
RETURNS TABLE (upvoted boolean, upvote_count integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted integer;
  v_count integer;
BEGIN
  DELETE FROM public.hb_queue_upvotes
  WHERE queue_item_id = p_queue_item_id
    AND user_id = p_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  IF v_deleted > 0 THEN
    SELECT q.upvote_count INTO v_count
    FROM public.hb_queue_items q
    WHERE q.id = p_queue_item_id;
    RETURN QUERY SELECT false, COALESCE(v_count, 0);
  ELSE
    INSERT INTO public.hb_queue_upvotes (queue_item_id, user_id)
    VALUES (p_queue_item_id, p_user_id)
    ON CONFLICT (queue_item_id, user_id) DO NOTHING;

    SELECT q.upvote_count INTO v_count
    FROM public.hb_queue_items q
    WHERE q.id = p_queue_item_id;
    RETURN QUERY SELECT true, COALESCE(v_count, 0);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.hb_toggle_queue_upvote(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hb_toggle_queue_upvote(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.hb_match_knowledge_chunks(
  p_domain text,
  p_query_text text,
  p_query_embedding vector(384) DEFAULT NULL,
  p_match_count integer DEFAULT 4
)
RETURNS TABLE (
  id uuid,
  domain text,
  title text,
  topic text,
  content text,
  source_url text,
  metadata jsonb,
  similarity double precision
)
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_has_embeddings boolean := false;
  v_tokens text[];
BEGIN
  IF p_query_embedding IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.hb_knowledge_chunks k
      WHERE k.domain = p_domain
        AND k.embedding IS NOT NULL
    ) INTO v_has_embeddings;
  END IF;

  IF v_has_embeddings THEN
    RETURN QUERY
    SELECT
      k.id,
      k.domain,
      k.title,
      k.topic,
      k.content,
      k.source_url,
      k.metadata,
      (1.0 - (k.embedding <=> p_query_embedding))::double precision AS similarity
    FROM public.hb_knowledge_chunks k
    WHERE k.domain = p_domain
      AND k.embedding IS NOT NULL
    ORDER BY k.embedding <=> p_query_embedding ASC
    LIMIT GREATEST(COALESCE(p_match_count, 4), 1);
    RETURN;
  END IF;

  SELECT ARRAY(
    SELECT DISTINCT tok
    FROM unnest(
      string_to_array(
        btrim(regexp_replace(lower(COALESCE(p_query_text, '')), '[^a-z0-9]+', ' ', 'g')),
        ' '
      )
    ) AS tok
    WHERE char_length(tok) >= 2
  ) INTO v_tokens;

  RETURN QUERY
  WITH scored AS (
    SELECT
      k.id,
      k.domain,
      k.title,
      k.topic,
      k.content,
      k.source_url,
      k.metadata,
      (
        COALESCE(ts_rank_cd(k.fts, plainto_tsquery('english', COALESCE(p_query_text, ''))), 0)::double precision * 2.0
        + COALESCE((
          SELECT COUNT(*)::double precision / GREATEST(cardinality(v_tokens), 1)::double precision
          FROM unnest(v_tokens) AS t
          WHERE lower(k.title || ' ' || k.topic || ' ' || k.content) LIKE '%' || t || '%'
        ), 0.0)
      ) AS score
    FROM public.hb_knowledge_chunks k
    WHERE k.domain = p_domain
  )
  SELECT
    s.id,
    s.domain,
    s.title,
    s.topic,
    s.content,
    s.source_url,
    s.metadata,
    LEAST(1.0, GREATEST(0.0, s.score))::double precision AS similarity
  FROM scored s
  ORDER BY s.score DESC, s.title ASC
  LIMIT GREATEST(COALESCE(p_match_count, 4), 1);
END;
$$;

-- Row Level Security (strict isolation)
ALTER TABLE public.hb_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb_queue_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb_queue_upvotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hb_knowledge_chunks ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  CREATE POLICY hb_rooms_public_read
    ON public.hb_rooms
    FOR SELECT
    TO anon, authenticated
    USING (is_public = true);
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;

DO $$
BEGIN
  CREATE POLICY hb_queue_items_public_read
    ON public.hb_queue_items
    FOR SELECT
    TO anon, authenticated
    USING (
      EXISTS (
        SELECT 1 FROM public.hb_rooms r
        WHERE r.id = room_id AND r.is_public = true
      )
    );
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;

DO $$
BEGIN
  CREATE POLICY hb_messages_public_read
    ON public.hb_messages
    FOR SELECT
    TO anon, authenticated
    USING (
      EXISTS (
        SELECT 1 FROM public.hb_rooms r
        WHERE r.id = room_id AND r.is_public = true
      )
    );
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;

DO $$
BEGIN
  CREATE POLICY hb_knowledge_chunks_public_read
    ON public.hb_knowledge_chunks
    FOR SELECT
    TO anon, authenticated
    USING (true);
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;

-- Supabase Realtime Publication
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.hb_rooms;
EXCEPTION WHEN duplicate_object OR undefined_object THEN
  NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.hb_queue_items;
EXCEPTION WHEN duplicate_object OR undefined_object THEN
  NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.hb_messages;
EXCEPTION WHEN duplicate_object OR undefined_object THEN
  NULL;
END $$;
