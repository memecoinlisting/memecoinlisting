import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});
function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aa = encoder.encode(a), bb = encoder.encode(b);
  let diff = aa.length ^ bb.length;
  const n = Math.max(aa.length, bb.length);
  for (let i = 0; i < n; i++) diff |= (aa[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const expected = Deno.env.get("ADMIN_ACCESS_PASSWORD") ?? "";
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!expected || !url || !serviceKey) return json({ error: "Admin backend is not configured" }, 503);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }
  const supplied = typeof body.password === "string" ? body.password : "";
  if (!constantTimeEqual(supplied, expected)) return json({ error: "Invalid admin password" }, 401);

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  if (body.action === "list_pending") {
    const [{ data: pending, error: pendingError }, { count, error: countError }] = await Promise.all([
      db.from("coin_submissions").select("id,created_at,data,txid,asset").eq("status", "pending").order("created_at", { ascending: true }),
      db.from("coin_submissions").select("id", { count: "exact", head: true }).eq("status", "approved"),
    ]);
    if (pendingError || countError) return json({ error: "Could not load submissions" }, 500);
    return json({ pending: pending ?? [], approvedCount: count ?? 0 });
  }
  if (body.action === "moderate") {
    const id = typeof body.id === "string" ? body.id : "";
    const decision = body.decision;
    if (!id || (decision !== "approve" && decision !== "reject")) return json({ error: "Invalid moderation request" }, 400);
    const { data, error } = await db.from("coin_submissions").update({
      status: decision === "approve" ? "approved" : "rejected",
      approved_at: decision === "approve" ? new Date().toISOString() : null,
    }).eq("id", id).eq("status", "pending").select("id").maybeSingle();
    if (error) return json({ error: "Could not update this submission" }, 500);
    if (!data) return json({ error: "Submission not found or already reviewed" }, 404);
    return json({ success: true });
  }
  return json({ error: "Unknown action" }, 400);
});
