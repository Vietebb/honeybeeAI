-- honeybeeAI v2 Additive Migration: 3-Minute Mic Timer Lease
-- Strictly isolated to public.hb_rooms.

ALTER TABLE public.hb_rooms
  ADD COLUMN IF NOT EXISTS active_driver_expires_at TIMESTAMPTZ;
