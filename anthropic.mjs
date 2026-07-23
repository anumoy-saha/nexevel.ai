// netlify/functions/anthropic.mjs — the AI generation proxy.
// Auth + per-user daily quota, then streams Anthropic's response. The API key
// never leaves the server.

import { serviceClient, requireUser, json } from "./_shared/supabase.mjs";

export const config = { path: "/api/anthropic" };

const ALLOWED_MODELS = new Set([
  "claude-sonnet-5",
  "claude-opus-4-8",
  "claude-haiku-4-5-20251001",
]);
const MAX_TOKENS_CAP = 8000;

export default async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const { ANTHROPIC_API_KEY, DAILY_QUOTA = "20" } = process.env;
  if (!ANTHROPIC_API_KEY) return json({ error: "Server missing ANTHROPIC_API_KEY" }, 500);

  let supabase;
  try { supabase = serviceClient(); } catch (e) { return json({ error: e.message }, 500); }

  const auth = await requireUser(request, supabase);
  if (auth.error) return auth.error;

  let p;
  try { p = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const model = ALLOWED_MODELS.has(p.model) ? p.model : "claude-sonnet-5";
  const max_tokens = Math.min(Math.max(Number(p.max_tokens) || 4000, 1), MAX_TOKENS_CAP);
  const messages = Array.isArray(p.messages) ? p.messages : [];
  if (!messages.length) return json({ error: "messages[] required" }, 400);

  // Quota — atomic count-and-check before spending tokens.
  const { data: usage, error: qErr } = await supabase.rpc("increment_usage", {
    p_user: auth.user.id,
    p_limit: Number(DAILY_QUOTA),
  });
  if (qErr) return json({ error: "Quota check failed: " + qErr.message }, 500);
  if (!usage.allowed)
    return json({ error: `Daily limit reached (${usage.used}/${usage.limit}). Try again tomorrow or upgrade.` }, 429);

  const body = { model, max_tokens, messages, stream: true };
  if (typeof p.system === "string" && p.system) body.system = p.system;

  const upstream = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify(body),
  }).catch((e) => ({ ok: false, _err: String(e) }));

  if (!upstream.ok || !upstream.body) {
    if (upstream._err) return json({ error: "Upstream unreachable: " + upstream._err }, 502);
    const text = await upstream.text().catch(() => "");
    return json({ error: text.slice(0, 300) || "Upstream error" }, upstream.status || 502);
  }

  return new Response(upstream.body, {
    status: 200,
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    },
  });
};
