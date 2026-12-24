// HTTP layer for quotes: routing, auth, headers. Returns a Response, or null when
// the request is not a quote route (so worker.mjs can carry on).

import { d1QuoteStore } from "./quote-store.mjs";
import { makeQuoteService } from "./quote-handler.mjs";
import { makeQuoteMailer } from "./quote-mail.mjs";
import { safeEqual } from "./quote-logic.mjs";
import { verifyStripeEvent } from "./quote-pay.mjs";

const BASE_HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow, noarchive" };

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...BASE_HEADERS } });

async function readJson(request, max = 60000) {
  const text = await request.text();
  if (text.length > max) return null;
  try { return JSON.parse(text); } catch { return null; }
}

function nonceValue() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...b)).replace(/[^A-Za-z0-9]/g, "");
}

function htmlResponse(html, status, nonce) {
  const csp = `default-src 'none'; img-src 'self' data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`;
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": csp, "X-Frame-Options": "DENY", ...BASE_HEADERS } });
}

function pdfResponse(r) {
  if (r.status !== 200) return new Response("This document is not available. Please check your latest email or call us.", { status: r.status, headers: { "Content-Type": "text/plain; charset=utf-8", ...BASE_HEADERS } });
  return new Response(r.bytes, { status: 200, headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${r.filename}"`, ...BASE_HEADERS } });
}

export function serviceFor(env, request) {
  return serviceForOrigin(env, env.PUBLIC_BASE_URL || new URL(request.url).origin);
}

export function serviceForOrigin(env, origin) {
  return makeQuoteService({
    store: d1QuoteStore(env.DB),
    mail: makeQuoteMailer(env),
    baseUrl: origin.replace(/\/$/, ""),
    depositInstructions: env.DEPOSIT_INSTRUCTIONS || "",
    ownerEmail: env.NOTIFY_TO || "buz@gtahmovers.ca",
    stripe: { secretKey: env.STRIPE_SECRET_KEY || "" },
    linkKey: env.ADMIN_TOKEN || env.EXPORT_TOKEN || "",
  });
}

export async function handleQuoteRoutes(request, env, url) {
  const p = url.pathname;
  const isCustomerPage = p === "/quote-accept";
  const isCustomerPdf = p === "/quote-accept/pdf";
  const isCustomerApi = p === "/api/quote/accept" || p === "/api/quote/pay" || p === "/api/quote/message" || p === "/api/quote/packing";
  const isAdminApi = p.startsWith("/api/admin/");
  if (p === "/api/stripe/webhook") return stripeWebhook(request, env);
  if (!isCustomerPage && !isCustomerPdf && !isCustomerApi && !isAdminApi) return null;

  const ctx = { ip: request.headers.get("CF-Connecting-IP"), ua: request.headers.get("User-Agent") };

  if (isCustomerPage) {
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
    const nonce = nonceValue();
    const svc = serviceFor(env, request);
    if (url.searchParams.get("stop") === "1") { const sr = await svc.stopReminders({ id: url.searchParams.get("id"), token: url.searchParams.get("token") }, ctx, nonce); return htmlResponse(sr.html, sr.status, nonce); }
    const r = await svc.viewPage({ id: url.searchParams.get("id"), token: url.searchParams.get("token"), paid: url.searchParams.get("paid") }, ctx, nonce);
    return htmlResponse(r.html, r.status, nonce);
  }

  if (isCustomerPdf) {
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
    const r = await serviceFor(env, request).pdf({ id: url.searchParams.get("id"), token: url.searchParams.get("token") }, ctx);
    return pdfResponse(r);
  }

  if (isCustomerApi) {
    if (request.method !== "POST") return json({ status: "error", message: "Method not allowed" }, 405);
    const body = await readJson(request, p.endsWith("/packing") ? 40000 : 6000);
    if (!body) return json({ status: "error", message: "Bad request" }, 400);
    const svc = serviceFor(env, request);
    const r = p.endsWith("/pay") ? await svc.startPayment(body, ctx) : p.endsWith("/accept") ? await svc.accept(body, ctx) : p.endsWith("/packing") ? await svc.packing(body, ctx) : await svc.message(body, ctx);
    return json(r.json, r.status);
  }

  // Admin: shared secret in the Authorization header. Uses ADMIN_TOKEN if set, otherwise EXPORT_TOKEN.
  const secret = env.ADMIN_TOKEN || env.EXPORT_TOKEN;
  const auth = request.headers.get("Authorization") || "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return json({ status: "error", message: "Unauthorized" }, 401);

  const svc = serviceFor(env, request);
  const parts = p.replace("/api/admin/", "").split("/").filter(Boolean); // ["quotes", id?, action?]
  const m = request.method;
  let r;
  if (parts[0] === "leads" && m === "GET") r = await svc.leads();
  else if (parts[0] === "quotes" && parts.length === 1 && m === "GET") r = await svc.list();
  else if (parts[0] === "quotes" && parts.length === 1 && m === "POST") {
    const body = await readJson(request);
    r = body ? await svc.saveDraft(body) : { status: 400, json: { status: "error", message: "Bad request" } };
  } else if (parts[0] === "quotes" && parts[1] === "preview" && m === "POST") {
    const body = await readJson(request);
    r = body ? svc.previewHtml(body) : { status: 400, json: { status: "error", message: "Bad request" } };
  } else if (parts[0] === "quotes" && parts.length === 3 && m === "GET" && parts[2] === "pdf") return pdfResponse(await svc.adminPdf(parts[1]));
  else if (parts[0] === "quotes" && parts.length === 2 && m === "GET") r = await svc.getAdmin(parts[1]);
  else if (parts[0] === "quotes" && parts.length === 3 && m === "POST" && parts[2] === "send") r = await svc.send(parts[1], ctx);
  else if (parts[0] === "quotes" && parts.length === 3 && m === "POST" && parts[2] === "withdraw") r = await svc.withdraw(parts[1], ctx);
  else if (parts[0] === "quotes" && parts.length === 3 && m === "POST" && parts[2] === "revise") r = await svc.revise(parts[1], ctx);
  else if (parts[0] === "quotes" && parts.length === 3 && m === "POST" && parts[2] === "duplicate") r = await svc.duplicate(parts[1], ctx);
  else if (parts[0] === "quotes" && parts.length === 3 && m === "POST" && parts[2] === "mark-paid") {
    const body = await readJson(request);
    r = await svc.markPaid(parts[1], body || {}, ctx);
  }
  else if (parts[0] === "quotes" && parts.length === 3 && m === "POST" && parts[2] === "followups") {
    const body = await readJson(request);
    r = await svc.setFollowups(parts[1], body && body.action, ctx);
  }
  else if (parts[0] === "quotes" && parts.length === 3 && m === "POST" && parts[2] === "followup-now") r = await svc.followupNow(parts[1]);
  else if (parts[0] === "followups" && parts[1] === "run" && m === "POST") {
    const body = await readJson(request);
    r = await svc.runFollowups({ dry: !(body && body.dry === false) });
  }
  else if (parts[0] === "baseline" && parts.length === 1 && m === "POST") {
    const body = await readJson(request);
    r = body ? svc.baseline(body) : { status: 400, json: { status: "error", message: "Bad request" } };
  }
  else r = { status: 404, json: { status: "not_found" } };
  return json(r.json, r.status);
}

async function stripeWebhook(request, env) {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!env.STRIPE_WEBHOOK_SECRET) return new Response("Not configured", { status: 503 });
  const payload = await request.text();
  if (payload.length > 200000) return new Response("Too large", { status: 413 });
  const evt = await verifyStripeEvent(payload, request.headers.get("Stripe-Signature"), env.STRIPE_WEBHOOK_SECRET);
  if (!evt) return new Response("Bad signature", { status: 400 });
  try {
    const r = await serviceFor(env, request).stripeEvent(evt);
    return new Response(r.note || "ok", { status: r.status });
  } catch {
    return new Response("Error", { status: 500 }); // Stripe retries
  }
}

// Hourly schedule (see wrangler.toml). Never throws: a failed run just tries again next hour.
export async function runScheduledFollowups(env) {
  if (env.FOLLOWUPS_OFF === "1") return { off: true };
  try {
    const svc = serviceForOrigin(env, (env.PUBLIC_BASE_URL || "https://gtahmovers.ca").replace(/\/$/, ""));
    const r = await svc.runFollowups({ dry: false });
    return r.json;
  } catch (e) {
    return { error: String(e && e.message).slice(0, 200) };
  }
}
