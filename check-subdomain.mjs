// netlify/functions/check-subdomain.mjs
// GET /api/check-subdomain?name=rajmedical -> { available, reason? }

import { serviceClient, json } from "./_shared/supabase.mjs";

export const config = { path: "/api/check-subdomain" };

const RESERVED = new Set([
  "www", "app", "api", "admin", "nexevel", "mail", "static", "help",
  "support", "docs", "blog", "status", "dashboard", "account", "cdn", "assets",
]);
const SUB_RE = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;

export default async (request) => {
  const name = new URL(request.url).searchParams.get("name")?.toLowerCase().trim() || "";
  if (!SUB_RE.test(name)) return json({ available: false, reason: "3–30 letters, numbers, or hyphens." });
  if (RESERVED.has(name)) return json({ available: false, reason: "Reserved." });

  let supabase;
  try { supabase = serviceClient(); } catch (e) { return json({ available: false, reason: e.message }, 500); }

  const { data } = await supabase.from("deployments").select("id").eq("subdomain", name).maybeSingle();
  return json({ available: !data });
};
