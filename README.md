# Nexevel AI — Backend

The complete backend for Nexevel AI on **Netlify Functions + Supabase**. One
deploy runs everything: the AI generation proxy, user auth/quota, saved
projects, and the one-click `*.nexevel.com` hosting with moderation and limits.

```
Browser (React app on Netlify)
  ├─ /api/anthropic        generate (auth + daily quota + streamed)
  ├─ /api/deploy           publish app to a subdomain (auth + moderation + limits)
  ├─ /api/check-subdomain  availability
  ├─ /api/deployments      list / disable / enable / delete own apps
  └─ Supabase              auth, projects, usage, deployments (RLS)

*.nexevel.com  →  edge function serve-app  →  looks up subdomain  →  serves stored HTML
```

## Files

```
db/schema.sql                              complete database (run once)
netlify.toml                               build + functions + edge config
package.json                               deps (@supabase/supabase-js)
.env.example                               all environment variables
netlify/functions/
  anthropic.mjs                            AI generation proxy (streamed)
  deploy.mjs                               publish to subdomain
  check-subdomain.mjs                      availability check
  deployments.mjs                          manage own deployments
  _shared/supabase.mjs                     service client + auth helper
  _shared/moderation.mjs                   content screening
netlify/edge-functions/
  serve-app.js                             wildcard subdomain server
```

## Endpoints

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/anthropic` | user | Generate. Body `{ model, max_tokens, system, messages }`. Streams SSE. Enforces daily quota. |
| POST | `/api/deploy` | user | Publish. Body `{ subdomain, html, title, projectId }`. Moderates + checks plan limit. Returns `{ url }`. |
| GET | `/api/check-subdomain?name=` | none | `{ available, reason? }` |
| GET | `/api/deployments` | user | List the user's deployments. |
| POST | `/api/deployments` | user | Body `{ id, action }` where action ∈ disable/enable/delete. |

Projects (save/list/load) are read/written directly from the frontend via the
Supabase client — RLS keeps each user to their own rows, so they don't need a
function.

## Setup (in order)

1. **Supabase:** create a project, open SQL Editor, run `db/schema.sql`.
   Enable Email auth (and Google if wanted). Copy the Project URL, `anon` key,
   and `service_role` key.
2. **Repo:** put these files at their paths alongside your frontend. Run
   `npm install @supabase/supabase-js`. Ensure `.env` is gitignored.
3. **Netlify:** import the repo. Add every variable from `.env.example`.
   Only the two `VITE_`-prefixed ones reach the browser; the rest stay server-side.
4. **Wildcard domain:** point `nexevel.com` and `*.nexevel.com` at the site with
   wildcard SSL (simplest via Netlify-managed DNS, which auto-issues the cert).
5. **Supabase → Auth → URL config:** set Site URL + redirect URLs to your domain.
6. Deploy. Test `/api/check-subdomain?name=test`, then a full generate + deploy
   while signed in.

## Frontend hookup

Point the builder's `callClaudeRaw` at `/api/anthropic` with the user's token,
and set `DEMO_DEPLOY = false` so the Deploy button calls `/api/check-subdomain`
and `/api/deploy` for real. See `src/lib/api.js` / `src/lib/deploy.js` from the
earlier bundles for the exact client code.

## Launch checklist

- [ ] `schema.sql` run; RLS on `profiles`, `projects`, `usage_daily`, `deployments`
- [ ] `ANTHROPIC_API_KEY` + `SUPABASE_SERVICE_ROLE_KEY` set on Netlify (never in Git/browser)
- [ ] `SUPABASE_ANON_KEY` set (edge function needs it to read live apps)
- [ ] Wildcard domain live with SSL; a deployed app loads at `x.nexevel.com`
- [ ] Anthropic console: monthly spend cap + low-balance alerts
- [ ] Moderation on in `deploy.mjs` (static checks run by default; enable `aiScreen` for stronger)
- [ ] A "report abuse" contact + your ability to `disable` an app
- [ ] Quota (`DAILY_QUOTA`) and deploy limits (`LIMITS` in deploy.mjs) tuned

## Tuning knobs

- **Daily generation quota:** `DAILY_QUOTA` env var.
- **Deploys per plan:** `LIMITS` in `deploy.mjs` (`free: 3`, `pro: 50`).
- **Allowed models / token cap:** `ALLOWED_MODELS`, `MAX_TOKENS_CAP` in `anthropic.mjs`.
- **Cost:** route Refine/Plan to `claude-haiku-4-5-20251001` and Generate to
  `claude-sonnet-5` from the frontend to cut spend.
