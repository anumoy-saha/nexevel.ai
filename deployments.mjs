// netlify/functions/deployments.mjs — manage a user's own deployments.
//   GET  /api/deployments                      -> list this user's apps
//   POST /api/deployments  { id, action }       -> action: disable | enable | delete

import { serviceClient, requireUser, json } from "./_shared/supabase.mjs";

export const config = { path: "/api/deployments" };

export default async (request) => {
  let supabase;
  try { supabase = serviceClient(); } catch (e) { return json({ error: e.message }, 500); }

  const auth = await requireUser(request, supabase);
  if (auth.error) return auth.error;
  const userId = auth.user.id;

  if (request.method === "GET") {
    const { data, error } = await supabase
      .from("deployments")
      .select("id,subdomain,title,status,created_at,updated_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });
    if (error) return json({ error: error.message }, 500);
    return json({ deployments: data });
  }

  if (request.method === "POST") {
    let b;
    try { b = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
    const { id, action } = b;
    if (!id || !["disable", "enable", "delete"].includes(action))
      return json({ error: "id and a valid action are required" }, 400);

    // Ownership check
    const { data: dep } = await supabase
      .from("deployments").select("id,user_id").eq("id", id).maybeSingle();
    if (!dep || dep.user_id !== userId) return json({ error: "Not found" }, 404);

    if (action === "delete") {
      const { error } = await supabase.from("deployments").delete().eq("id", id);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, deleted: id });
    }
    const status = action === "disable" ? "disabled" : "live";
    const { error } = await supabase
      .from("deployments").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) return json({ error: error.message }, 500);
    return json({ ok: true, id, status });
  }

  return json({ error: "Method not allowed" }, 405);
};
