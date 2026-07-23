// netlify/edge-functions/serve-app.js
// Runs on every request. For a tenant subdomain (rajmedical.nexevel.com) it
// serves that user's live app; for the main domain it passes through to the app.

const RESERVED = new Set(["www", "app", "api", "admin", "nexevel", "mail", "static", "cdn", "assets"]);

export default async (request, context) => {
  const host = (request.headers.get("host") || "").toLowerCase().split(":")[0];
  const parts = host.split(".");
  // tenant when host looks like <sub>.nexevel.com (3+ labels, 2nd is "nexevel")
  const isTenant = parts.length >= 3 && parts[parts.length - 2] === "nexevel";
  const sub = isTenant ? parts[0] : null;

  if (!sub || RESERVED.has(sub)) return context.next(); // main site / dashboard

  const SUPABASE_URL = Netlify.env.get("SUPABASE_URL");
  const ANON = Netlify.env.get("SUPABASE_ANON_KEY");

  try {
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/deployments?subdomain=eq.${encodeURIComponent(sub)}&status=eq.live&select=html`,
      { headers: { apikey: ANON, authorization: `Bearer ${ANON}` } }
    );
    const rows = await r.json();
    if (!Array.isArray(rows) || rows.length === 0)
      return new Response(page(`No app at ${sub}.nexevel.com`, "This subdomain isn't live yet."), { status: 404, headers: H });
    return new Response(rows[0].html, { status: 200, headers: H });
  } catch {
    return new Response(page("Temporarily unavailable", "Please try again in a moment."), { status: 502, headers: H });
  }
};

export const config = { path: "/*" };

const H = {
  "content-type": "text/html; charset=utf-8",
  "x-frame-options": "SAMEORIGIN",
  "referrer-policy": "no-referrer",
};

function page(title, msg) {
  return `<!doctype html><meta charset="utf-8"><title>${title}</title>
<style>body{font:16px system-ui;display:grid;place-items:center;height:100vh;margin:0;background:#08060f;color:#ece9f6}a{color:#a78bfa}</style>
<div style="text-align:center"><h1 style="font-size:20px">${title}</h1><p>${msg}</p>
<p><a href="https://nexevel.com">Build one on Nexevel AI →</a></p></div>`;
}
