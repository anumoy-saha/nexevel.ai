// netlify/functions/deploy.mjs — publish a generated app to a subdomain.
// Auth → validate subdomain → moderate content → enforce plan limit → store.

import { serviceClient, requireUser, json } from "./_shared/supabase.mjs";
import { screenContent } from "./_shared/moderation.mjs";

export const config = { path: "/api/deploy" };

const RESERVED = new Set([
  "www", "app", "api", "admin", "nexevel", "mail", "static", "help",
  "support", "docs", "blog", "status", "dashboard", "account", "cdn", "assets",
]);
const SUB_RE = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;
const HTML_MAX = 2_000_000; // ~2 MB
const LIMITS = { free: 3, pro: 50 }; // live deployments per plan

export default async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let supabase;
  try { supabase = serviceClient(); } catch (e) { return json({ error: e.message }, 500); }

  const auth = await requireUser(request, supabase);
  if (auth.error) return auth.error;
  const userId = auth.user.id;

  let b;
  try { b = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const subdomain = String(b.subdomain || "").toLowerCase().trim();
  const html = String(b.html || "");
  const title = (b.title || "").slice(0, 80);
  const projectId = b.projectId || null;

  // Validate subdomain
  if (!SUB_RE.test(subdomain)) return json({ error: "Use 3–30 letters, numbers, or hyphens." }, 400);
  if (RESERVED.has(subdomain)) return json({ error: "That subdomain is reserved." }, 400);

  // Validate payload
  if (!html || html.length > HTML_MAX) return json({ error: "App is empty or too large." }, 400);
  if (!/<\/html>\s*$/i.test(html.trim())) return json({ error: "Generated app looks incomplete." }, 400);

  // Moderate
  const screen = screenContent(html, title);
  if (!screen.ok) return json({ error: screen.reason }, 422);
  // For AI moderation, uncomment:
  // const ai = await aiScreen(html, title); if (!ai.ok) return json({ error: ai.reason }, 422);

  // Is this subdomain owned by someone else?
  const { data: existing } = await supabase
    .from("deployments").select("id,user_id").eq("subdomain", subdomain).maybeSingle();
  if (existing && existing.user_id !== userId)
    return json({ error: "That subdomain is already taken." }, 409);

  // Enforce plan limit (only when creating a NEW subdomain)
  if (!existing) {
    const { data: profile } = await supabase.from("profiles").select("plan").eq("id", userId).maybeSingle();
    const plan = profile?.plan || "free";
    const { data: count } = await supabase.rpc("count_deployments", { p_user: userId });
    const limit = LIMITS[plan] ?? LIMITS.free;
    if ((count ?? 0) >= limit)
      return json({ error: `You've reached your ${plan} plan limit of ${limit} live apps.` }, 403);
  }

  const row = {
    user_id: userId, subdomain, html, title, project_id: projectId,
    status: "live", updated_at: new Date().toISOString(),
  };
  const { error: wErr } = existing
    ? await supabase.from("deployments").update(row).eq("id", existing.id)
    : await supabase.from("deployments").insert(row);
  if (wErr) return json({ error: "Deploy failed: " + wErr.message }, 500);

  return json({ ok: true, url: `https://${subdomain}.nexevel.com` });
};
