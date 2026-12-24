// Stripe helpers: no SDK, just fetch and Web Crypto, so it runs in a Worker.

const enc = new TextEncoder();

// Stripe's form encoding: nested keys as a[b][0][c]=value.
export function formEncode(obj, prefix = "", out = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((x, i) => (typeof x === "object" ? formEncode(x, `${key}[${i}]`, out) : out.push(`${encodeURIComponent(`${key}[${i}]`)}=${encodeURIComponent(x)}`)));
    else if (typeof v === "object") formEncode(v, key, out);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(v)}`);
  }
  return out;
}

export async function createDepositSession({ secretKey, fetchFn = fetch, quoteId, amountCents, email, successUrl, cancelUrl, productName }) {
  const params = {
    mode: "payment",
    payment_method_types: ["card"], // cards, Apple Pay and Google Pay; no buy-now-pay-later for a deposit
    client_reference_id: quoteId,
    customer_email: email || undefined,
    success_url: successUrl,
    cancel_url: cancelUrl,
    line_items: [{ quantity: 1, price_data: { currency: "cad", unit_amount: amountCents, product_data: { name: productName } } }],
    metadata: { quote_id: quoteId, purpose: "deposit" },
    payment_intent_data: { description: `${productName} (${quoteId})`, metadata: { quote_id: quoteId, purpose: "deposit" } },
  };
  let res;
  try {
    res = await fetchFn("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: formEncode(params).join("&"),
    });
  } catch { return { ok: false, reason: "network" }; }
  let j = null;
  try { j = await res.json(); } catch { /* ignore */ }
  if (!res.ok || !j || !j.url) return { ok: false, reason: "stripe_" + res.status, detail: j && j.error ? String(j.error.message).slice(0, 200) : "" };
  return { ok: true, url: j.url, sessionId: j.id };
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
  return [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function sameString(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Returns the parsed event if the signature is valid and fresh, otherwise null.
export async function verifyStripeEvent(payload, header, secret, nowMs = Date.now(), toleranceSec = 300) {
  if (!payload || !header || !secret) return null;
  const parts = header.split(",").map((p) => p.trim().split("="));
  const t = (parts.find((p) => p[0] === "t") || [])[1];
  const sigs = parts.filter((p) => p[0] === "v1").map((p) => p[1]);
  if (!t || !/^\d+$/.test(t) || !sigs.length) return null;
  if (Math.abs(nowMs / 1000 - Number(t)) > toleranceSec) return null;
  const expected = await hmacHex(secret, `${t}.${payload}`);
  if (!sigs.some((s) => sameString(s, expected))) return null;
  try { return JSON.parse(payload); } catch { return null; }
}

// Test helper, also used by the unit tests to sign fake events.
export async function signStripePayload(payload, secret, tSec) {
  return `t=${tSec},v1=${await hmacHex(secret, `${tSec}.${payload}`)}`;
}
