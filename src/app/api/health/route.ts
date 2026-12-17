import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { checkInferenceHealth } from "@/lib/ai/client";

export const dynamic = "force-dynamic";

export async function GET() {
  let supabaseStatus: { ok: boolean; error: string | null } = { ok: false, error: null };

  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("hb_rooms").select("id").limit(1);
    if (error) {
      supabaseStatus = { ok: false, error: error.message };
    } else {
      supabaseStatus = { ok: true, error: null };
    }
  } catch (err) {
    supabaseStatus = {
      ok: false,
      error: err instanceof Error ? err.message : "Supabase health check failed",
    };
  }

  let inferenceStatus: {
    ok: boolean;
    provider: string;
    model: string;
    error: string | null;
  };
  try {
    inferenceStatus = await checkInferenceHealth();
  } catch (err) {
    inferenceStatus = {
      ok: false,
      provider: "unknown",
      model: process.env.INFERENCE_MODEL || "honeybee-qwen-3b",
      error: err instanceof Error ? err.message : "Inference health check failed",
    };
  }

  const ok = supabaseStatus.ok && inferenceStatus.ok;
  return NextResponse.json(
    {
      ok,
      supabase: supabaseStatus,
      inference: inferenceStatus,
      timestamp: new Date().toISOString(),
    },
    { status: ok ? 200 : 503 }
  );
}
