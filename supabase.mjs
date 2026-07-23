// netlify/functions/_shared/supabase.mjs
// Shared helpers for all functions. The leading underscore keeps this folder
// from being treated as an HTTP endpoint by Netlify.

import { createClient } from "@supabase/supabase-js";

export const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json" },
  });

// Service-role client — bypasses RLS for privileged bookkeeping. Server only.
export function serviceClient() {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

// Verify the caller's Supabase access token. Returns { user } or { error: Response }.
export async function requireUser(request, supabase) {
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) return { error: json({ error: "Sign in required." }, 401) };
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) return { error: json({ error: "Invalid or expired session." }, 401) };
  return { user: data.user };
}
