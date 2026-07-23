// netlify/functions/_shared/moderation.mjs
// Lightweight, synchronous checks that run before any app is published to a
// public subdomain. This is a first line of defense, not a complete solution —
// pair it with a report path, per-user limits, and manual review at scale.

const BANNED_TERMS = [
  // credential / financial phishing
  "verify your account", "confirm your password", "update your billing",
  "social security number", "one time password", "seed phrase", "private key",
  // obvious scams / abuse
  "double your bitcoin", "free gift card", "you have won", "wire transfer",
  // adult / illegal — keep this list maintained
  "porn", "onlyfans", "counterfeit",
];

export function screenContent(html = "", title = "") {
  const hay = `${title}\n${html}`.toLowerCase();

  for (const term of BANNED_TERMS) {
    if (hay.includes(term)) {
      return { ok: false, reason: "Content appears to violate our acceptable-use policy." };
    }
  }

  // Block forms that POST to an external domain (classic credential harvesting).
  const externalForm = /<form[^>]+action\s*=\s*["']https?:\/\//i.test(html);
  if (externalForm) {
    return { ok: false, reason: "Apps may not submit form data to external sites." };
  }

  // Block obvious external exfiltration via fetch/XHR to arbitrary hosts is hard
  // to catch statically; flag the most blatant pattern.
  const passwordField = /type\s*=\s*["']password["']/i.test(html);
  const externalFetch = /fetch\s*\(\s*["']https?:\/\//i.test(html);
  if (passwordField && externalFetch) {
    return { ok: false, reason: "Apps collecting passwords may not call external servers." };
  }

  return { ok: true };
}

// Optional stronger check: ask the model to classify the app. Wire this in if
// you want AI moderation (adds one API call + latency per deploy).
export async function aiScreen(html, title) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { ok: true }; // skip if not configured
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 10,
        system:
          "You are a content safety classifier for a website builder. Reply with " +
          "exactly ALLOW or BLOCK. BLOCK if the app is phishing, a scam, adult " +
          "content, hate, or clearly illegal. Otherwise ALLOW.",
        messages: [{ role: "user", content: `Title: ${title}\n\n${html.slice(0, 6000)}` }],
      }),
    });
    const data = await r.json();
    const verdict = (data.content?.[0]?.text || "").toUpperCase();
    if (verdict.includes("BLOCK")) return { ok: false, reason: "Flagged by content review." };
    return { ok: true };
  } catch {
    return { ok: true }; // fail open on classifier error; static checks still ran
  }
}
