// Quote and accept service. Pure orchestration: storage, mail and the clock are
// passed in, so every rule here is testable without Cloudflare.

import { QUOTE_CONFIG as Q } from "./quote-config.mjs";
import {
  newQuoteId, newToken, hashToken, safeEqual, TOKEN_RE, ID_RE, contentFingerprint,
  normalizeQuoteInput, normalizeDeclaration, declarationIsEmpty, declaredItemCount, canonicalJson, sha256Hex, computeTotals, effectiveStatus, torontoToday, addDays, endOfDayToronto, STATUS_LABEL,
} from "./quote-logic.mjs";
import { renderQuotePage, renderNoticePage } from "./quote-render.mjs";
import { followupEmail, quoteSentEmail, acceptedCustomerEmail, ownerAcceptedEmail, ownerMessageEmail, ownerPackingEmail, depositReceiptEmail, ownerDepositEmail } from "./quote-mail.mjs";
import { createDepositSession } from "./quote-pay.mjs";
import { planFollowup, followupSummary, reminderState } from "./quote-followups.mjs";
import { encryptToken, decryptToken } from "./quote-linkcrypt.mjs";
import { buildQuotePdf, pdfToBase64 } from "./quote-pdf.mjs";
import { buildBaseline } from "./quote-baseline.mjs";

const iso = (d) => d.toISOString();
const ok = (json, status = 200) => ({ status, json });
const bad = (message, status = 400, extra = {}) => ({ status, json: { status: "error", message, ...extra } });

function parse(row) {
  return {
    content: JSON.parse(row.content_json),
    totals: JSON.parse(row.totals_json),
    terms: row.terms_json ? JSON.parse(row.terms_json) : null,
  };
}

export function makeQuoteService({ store, mail, now = () => new Date(), rnd, baseUrl, depositInstructions = "", ownerEmail = Q.business.email, stripe = {}, linkKey = "" }) {
  const payEnabled = !!stripe.secretKey;
  const adminUrl = `${baseUrl}/admin/quotes.html`;

  async function event(quote_id, kind, ctx = {}, detail = null) {
    try { await store.addEvent({ quote_id, at: iso(now()), kind, ip: ctx.ip, ua: ctx.ua && ctx.ua.slice(0, 200), detail }); } catch { /* never block the main action */ }
  }

  async function freshId() {
    for (let i = 0; i < 5; i++) {
      const id = newQuoteId(rnd);
      if (!(await store.get(id))) return id;
    }
    throw new Error("could not allocate a quote id");
  }

  // ---------- admin ----------
  async function saveDraft(raw) {
    const n = normalizeQuoteInput(raw, { now: now() });
    if (!n.ok) return bad("Please fix the highlighted problems.", 400, { errors: n.errors });
    const t = iso(now());
    const fields = {
      lead_id: n.content.lead_id, customer_name: n.content.customer.name, customer_email: n.content.customer.email, customer_phone: n.content.customer.phone || null,
      move_date: n.content.move.date, valid_until: n.content.valid_until,
      content_json: JSON.stringify(n.content), totals_json: JSON.stringify(n.totals),
      total_cents: n.totals.headline_cents, deposit_cents: n.totals.deposit_cents, updated_at: t,
    };
    if (raw && raw.id) {
      if (!ID_RE.test(raw.id)) return bad("Unknown quote.", 404);
      const row = await store.get(raw.id);
      if (!row) return bad("Unknown quote.", 404);
      if (row.status !== "draft") return bad("Only drafts can be edited. Use Revise to make a new version.", 409);
      await store.update(raw.id, fields);
      return ok({ status: "ok", id: raw.id, totals: n.totals });
    }
    const id = await freshId();
    await store.insert({ id, version: 1, status: "draft", created_at: t, ...fields });
    await event(id, "created");
    return ok({ status: "ok", id, totals: n.totals }, 201);
  }

  function previewHtml(raw) {
    const n = normalizeQuoteInput(raw, { now: now() });
    if (!n.ok) return bad("Please fix the highlighted problems.", 400, { errors: n.errors });
    const html = renderQuotePage({ id: (raw && raw.id) || "qt_preview", version: 1, status: "sent", content: n.content, totals: n.totals, terms: Q.terms, today: torontoToday(now()), preview: true });
    return ok({ status: "ok", html, totals: n.totals });
  }

  async function send(id, ctx = {}) {
    if (!ID_RE.test(id || "")) return bad("Unknown quote.", 404);
    const row = await store.get(id);
    if (!row) return bad("Unknown quote.", 404);
    if (!["draft", "sent", "viewed"].includes(row.status)) return bad(`A ${row.status} quote cannot be sent. Use Revise to make a new version.`, 409);
    const today = torontoToday(now());
    if (row.valid_until < today) return bad("This quote's valid-until date has passed. Use Revise to make a new version with a new date.", 409);

    const token = newToken(rnd);
    const fields = { token_hash: await hashToken(token), updated_at: iso(now()) };
    let { content, totals, terms } = parse(row);
    if (row.status === "draft") {
      const n = normalizeQuoteInput(content, { now: now() });
      if (!n.ok) return bad("Please fix the problems before sending.", 400, { errors: n.errors });
      content = n.content; totals = n.totals;
      terms = { version: Q.terms.version, acceptanceText: Q.terms.acceptanceText, points: Q.terms.points.map((p) => ({ title: p.title, body: p.body.replace("{refundHours}", String(Q.deposit.refundableUntilHours)) })) };
      Object.assign(fields, {
        status: "sent", sent_at: iso(now()), content_json: JSON.stringify(content), totals_json: JSON.stringify(totals), terms_json: JSON.stringify(terms),
        content_hash: await contentFingerprint({ content, totals, terms }), total_cents: totals.headline_cents, deposit_cents: totals.deposit_cents,
      });
      if (row.parent_id) {
        const parent = await store.get(row.parent_id);
        if (parent && ["sent", "viewed"].includes(parent.status)) {
          await store.update(parent.id, { status: "superseded", superseded_by: id, updated_at: iso(now()) });
          await event(parent.id, "superseded", ctx, id);
        }
      }
    }
    const link = `${baseUrl}/quote-accept?id=${id}&token=${token}`;
    const email = quoteSentEmail({ content, totals, id, link, version: row.version });
    const res = await mail({ to: content.customer.email, bcc: ownerEmail, replyTo: ownerEmail, ...email });
    fields.email_status = res.ok ? "sent" : "failed:" + res.reason;
    await store.update(id, fields);
    await event(id, res.ok ? "sent" : "email_failed", ctx, row.status === "draft" ? "first send" : "resend with new link");
    const sealed = await encryptToken(token, linkKey);
    if (sealed) await event(id, "link_token", ctx, sealed);
    return ok({ status: "ok", id, link, emailed: !!res.ok, email_reason: res.ok ? null : res.reason });
  }

  async function withdraw(id, ctx = {}) {
    const row = ID_RE.test(id || "") ? await store.get(id) : null;
    if (!row) return bad("Unknown quote.", 404);
    if (!["draft", "sent", "viewed"].includes(row.status)) return bad(`A ${row.status} quote cannot be withdrawn.`, 409);
    await store.update(id, { status: "withdrawn", withdrawn_at: iso(now()), updated_at: iso(now()) });
    await event(id, "withdrawn", ctx);
    return ok({ status: "ok" });
  }

  async function revise(id, ctx = {}) {
    const row = ID_RE.test(id || "") ? await store.get(id) : null;
    if (!row) return bad("Unknown quote.", 404);
    if (row.status === "draft") return bad("This is already a draft. Edit it directly.", 409);
    if (row.status === "accepted") return bad("An accepted quote cannot be revised here. Agree any change with the customer and create a new quote.", 409);
    if (row.superseded_by) return bad("This quote was already replaced by a newer version.", 409);
    const { content } = parse(row);
    content.valid_until = addDays(torontoToday(now()), Q.defaultValidDays);
    const n = normalizeQuoteInput(content, { now: now() });
    const newId = await freshId();
    const t = iso(now());
    const c = n.ok ? n.content : content;
    const totals = n.ok ? n.totals : computeTotals(content.pricing, content.move.date, content.deposit_pct);
    await store.insert({
      id: newId, version: row.version + 1, parent_id: row.id, status: "draft", lead_id: row.lead_id,
      customer_name: c.customer.name, customer_email: c.customer.email, customer_phone: c.customer.phone || null,
      move_date: c.move.date, valid_until: c.valid_until, content_json: JSON.stringify(c), totals_json: JSON.stringify(totals),
      total_cents: totals.headline_cents, deposit_cents: totals.deposit_cents, created_at: t, updated_at: t,
    });
    await event(row.id, "revised", ctx, newId);
    await event(newId, "created", ctx, "revision of " + row.id);
    return ok({ status: "ok", id: newId }, 201);
  }

  async function getAdmin(id) {
    const row = ID_RE.test(id || "") ? await store.get(id) : null;
    if (!row) return bad("Unknown quote.", 404);
    const { content, totals } = parse(row);
    const status = effectiveStatus(row, now());
    return ok({
      status: "ok", id, version: row.version, parent_id: row.parent_id, superseded_by: row.superseded_by, quote_status: status, status_label: STATUS_LABEL[status],
      content, totals, sent_at: row.sent_at, first_viewed_at: row.first_viewed_at, view_count: row.view_count, accepted_at: row.accepted_at,
      accepted_name: row.accepted_name, email_status: row.email_status, declaration: await latestDeclaration(id), payment: await paymentFor(id), followups: followupSummary({ row, events: await store.events(id), now: now() }), planned_items: content.inventory ? content.inventory.reduce((n, r) => n + r.items.reduce((m, i) => m + (typeof i === "string" ? 1 : i.qty || 1), 0), 0) : 0, events: (await store.events(id)).filter((e) => e.kind !== "link_token"),
    });
  }

  async function list() {
    const rows = await store.list(150);
    let paid = new Map();
    try { for (const e of await store.paidEvents()) paid.set(e.quote_id, e); } catch { /* none */ }
    return ok({ status: "ok", quotes: rows.map((r) => ({ ...r, deposit_paid_at: paid.has(r.id) ? paid.get(r.id).at : null, quote_status: effectiveStatus(r, now()), status_label: STATUS_LABEL[effectiveStatus(r, now())] })) });
  }

  async function leads() {
    return ok({ status: "ok", leads: await store.recentLeads(40) });
  }

  // ---------- customer ----------
  async function latestDeclaration(id) {
    try {
      const evs = await store.events(id);
      for (let i = evs.length - 1; i >= 0; i--) {
        if (evs[i].kind === "packing_declared") return { ...normalizeDeclaration(JSON.parse(evs[i].detail)), declared_at: evs[i].at };
      }
    } catch { /* no declaration */ }
    return null;
  }

  function pdfFor(row, declaration) {
    const { content, totals, terms } = parse(row);
    const accepted = row.status === "accepted" ? { name: row.accepted_name, at: row.accepted_at, ip: row.accepted_ip, hash: row.accepted_hash, terms_version: row.accepted_terms_version } : null;
    return buildQuotePdf({ id: row.id, version: row.version, content, totals, terms, accepted, declaration });
  }

  async function checkToken(id, token, ctx) {
    const since = iso(new Date(now().getTime() - 3600 * 1000));
    if (ctx.ip && (await store.countEvents({ kind: "bad_token", ip: ctx.ip, since })) >= 30) return { tooMany: true };
    const idOk = ID_RE.test(id || "");
    const tokOk = TOKEN_RE.test(token || "");
    const row = idOk && tokOk ? await store.get(id) : null;
    const probe = await hashToken(tokOk ? token : "x".repeat(32)); // same work whether or not the quote exists
    if (!row || !row.token_hash || row.status === "draft" || !safeEqual(probe, row.token_hash)) {
      await event(idOk ? id : null, "bad_token", ctx);
      return { invalid: true };
    }
    return { row };
  }

  // ---------- deposit payment ----------
  async function paymentFor(id) {
    try {
      const evs = await store.events(id);
      for (const e of evs) if (e.kind === "deposit_paid") { try { return { ...JSON.parse(e.detail), paid_at: e.at }; } catch { return { paid_at: e.at } } }
    } catch { /* none */ }
    return null;
  }

  async function recordPayment(row, payment, ctx = {}, key) {
    const detail = JSON.stringify(payment);
    const fresh = key ? await store.addEventOnce({ quote_id: row.id, at: iso(now()), kind: "deposit_paid", detail }, key) : (await store.addEvent({ quote_id: row.id, at: iso(now()), kind: "deposit_paid", ip: ctx.ip, detail }), true);
    if (!fresh) return false; // already recorded (duplicate webhook)
    const { content, totals } = parse(row);
    if (content.customer.email) {
      const r = await mail({ to: content.customer.email, replyTo: ownerEmail, ...depositReceiptEmail({ content, totals, id: row.id, payment }) });
      if (!r.ok) await event(row.id, "email_failed", ctx, "deposit receipt: " + r.reason);
    }
    const o = await mail({ to: ownerEmail, replyTo: content.customer.email, ...ownerDepositEmail({ content, totals, id: row.id, payment, adminUrl }) });
    if (!o.ok) await event(row.id, "email_failed", ctx, "owner deposit: " + o.reason);
    return true;
  }

  async function startPayment({ id, token }, ctx = {}) {
    if (!payEnabled) return bad("Card payment is not switched on yet. Please pay by Interac e-Transfer or call us.", 503);
    const c = await checkToken(id, token, ctx);
    if (c.tooMany) return bad("Too many attempts. Please call us.", 429);
    if (c.invalid) return bad("This link is not valid. Please check your latest email or call us.", 404);
    const row = c.row;
    if (row.status !== "accepted") return bad("Please accept the quote first.", 409);
    if (await paymentFor(row.id)) return ok({ status: "ok", already_paid: true });
    const cents = Number(row.deposit_cents) || 0;
    if (cents < 50) return bad("There is no deposit to pay on this quote. Please call us.", 409);
    const since = iso(new Date(now().getTime() - 3600 * 1000));
    if (ctx.ip && (await store.countEvents({ kind: "pay_started", ip: ctx.ip, since })) >= 10) return bad("Too many attempts. Please call us.", 429);
    const { content } = parse(row);
    const page = `${baseUrl}/quote-accept?id=${row.id}&token=${token}`;
    const r = await createDepositSession({
      secretKey: stripe.secretKey, fetchFn: stripe.fetchFn, quoteId: row.id, amountCents: cents, email: content.customer.email,
      successUrl: page + "&paid=1", cancelUrl: page + "&paid=0", productName: `Moving deposit, ${content.move.from.city} to ${content.move.to.city} on ${content.move.date}`,
    });
    if (!r.ok) { await event(row.id, "pay_failed", ctx, `${r.reason} ${r.detail || ""}`.trim()); return bad("We could not open the payment page. Please try again, pay by Interac e-Transfer, or call us.", 502); }
    await event(row.id, "pay_started", ctx, r.sessionId);
    return ok({ status: "ok", url: r.url });
  }

  // Verified Stripe event in, quick result out. Returns {status} for the HTTP layer.
  async function stripeEvent(evt) {
    if (!evt || typeof evt.type !== "string") return { status: 400 };
    const okTypes = ["checkout.session.completed", "checkout.session.async_payment_succeeded"];
    if (!okTypes.includes(evt.type)) return { status: 200, note: "ignored" };
    const s = evt.data && evt.data.object;
    if (!s || s.payment_status !== "paid") return { status: 200, note: "not_paid_yet" };
    const qid = (s.metadata && s.metadata.quote_id) || s.client_reference_id;
    const row = ID_RE.test(qid || "") ? await store.get(qid) : null;
    if (!row) return { status: 200, note: "unknown_quote" };
    const amount = Number(s.amount_total) || 0;
    const payment = {
      method: "stripe", session_id: s.id, payment_intent: s.payment_intent || null, amount_cents: amount, currency: String(s.currency || "").toLowerCase(),
      deposit_cents: row.deposit_cents, amount_ok: amount === row.deposit_cents && String(s.currency).toLowerCase() === "cad",
    };
    const fresh = await recordPayment(row, payment, {}, `"session_id":"${s.id}"`);
    return { status: 200, note: fresh ? "recorded" : "duplicate" };
  }

  // Admin: record an Interac e-Transfer (or cash) deposit by hand.
  async function markPaid(id, { reference, amount_dollars } = {}, ctx = {}) {
    const row = ID_RE.test(id || "") ? await store.get(id) : null;
    if (!row) return bad("Unknown quote.", 404);
    if (row.status !== "accepted") return bad("Only an accepted quote can have a deposit recorded.", 409);
    if (await paymentFor(row.id)) return bad("A deposit is already recorded for this quote.", 409);
    let cents = row.deposit_cents;
    if (amount_dollars !== undefined && amount_dollars !== null && amount_dollars !== "") {
      const n = Math.round(Number(amount_dollars) * 100);
      if (!Number.isFinite(n) || n < 100 || n > 10_000_000) return bad("Enter the amount received in dollars.", 400);
      cents = n;
    }
    const payment = { method: "interac", amount_cents: cents, currency: "cad", deposit_cents: row.deposit_cents, amount_ok: cents === row.deposit_cents, reference: str(reference, 80), recorded_by: "admin" };
    await recordPayment(row, payment, ctx);
    return ok({ status: "ok" });
  }
  const str = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");

  // ---------- follow-up reminders ----------
  async function linkFor(row, events) {
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i].kind !== "link_token") continue;
      const token = await decryptToken(events[i].detail, linkKey);
      if (token && (await hashToken(token)) === row.token_hash) return `${baseUrl}/quote-accept?id=${row.id}&token=${token}`;
      return null; // newest sealed token does not match: the link was replaced
    }
    return null;
  }

  async function deliverFollowup(row, events, plan) {
    const { content, totals } = parse(row);
    const link = await linkFor(row, events);
    const email = followupEmail({
      track: plan.track, hours: plan.hours, content, totals, id: row.id, link, stopLink: link ? link + "&stop=1" : null,
      viewed: plan.viewed, expired: plan.expired, payEnabled, depositInstructions,
    });
    return mail({ to: content.customer.email, bcc: ownerEmail, replyTo: ownerEmail, ...email });
  }

  async function claimAndSend(row, events, plan) {
    const detail = JSON.stringify({ track: plan.track, anchor: plan.anchor, hours: plan.hours });
    const fresh = await store.addEventOnce({ quote_id: row.id, at: iso(now()), kind: "followup_sent", detail }, `"anchor":"${plan.anchor}","hours":${plan.hours}`);
    if (!fresh) return { sent: false, reason: "already_claimed" };
    const r = await deliverFollowup(row, events, plan);
    if (!r.ok) {
      await store.deleteEventByKey(row.id, "followup_sent", `"anchor":"${plan.anchor}","hours":${plan.hours}`);
      await event(row.id, "followup_failed", {}, `${plan.track}${plan.hours}h ${r.reason}`);
      return { sent: false, reason: "email_" + r.reason };
    }
    for (const k of plan.skipKeys || []) {
      await store.addEventOnce({ quote_id: row.id, at: iso(now()), kind: "followup_skipped", detail: JSON.stringify({ track: plan.track, anchor: plan.anchor, hours: k.hours }) }, `"anchor":"${plan.anchor}","hours":${k.hours}`);
    }
    return { sent: true };
  }

  // Called by the hourly schedule, and by the admin "check now" button (dry = report only).
  async function runFollowups({ dry = false } = {}) {
    const report = { checked: 0, sent: 0, would_send: 0, items: [] };
    const rows = await store.followupCandidates(torontoToday(now()));
    for (const row of rows) {
      report.checked++;
      const events = await store.events(row.id);
      if (linkKey && !events.some((e) => e.kind === "link_token")) { report.items.push({ id: row.id, name: row.customer_name, action: "skip", reason: "sent_before_reminders_existed" }); continue; }
      const plan = planFollowup({ row, events, now: now() });
      if (plan.action === "drop") {
        if (!dry) for (const k of plan.dropKeys) await store.addEventOnce({ quote_id: row.id, at: iso(now()), kind: "followup_skipped", detail: JSON.stringify({ track: plan.track, anchor: plan.anchor, hours: k.hours, why: "too_late" }) }, `"anchor":"${plan.anchor}","hours":${k.hours}`);
        continue;
      }
      if (plan.action !== "send") { if (plan.reason !== "none_due" && plan.reason !== "not_applicable") report.items.push({ id: row.id, name: row.customer_name, action: "skip", reason: plan.reason }); continue; }
      if (dry) { report.would_send++; report.items.push({ id: row.id, name: row.customer_name, action: "would_send", track: plan.track, hours: plan.hours }); continue; }
      const r = await claimAndSend(row, events, plan);
      if (r.sent) report.sent++;
      report.items.push({ id: row.id, name: row.customer_name, action: r.sent ? "sent" : "failed", track: plan.track, hours: plan.hours, reason: r.reason });
    }
    return ok({ status: "ok", ...report });
  }

  // Admin pressed "Send next reminder now".
  async function followupNow(id) {
    const row = ID_RE.test(id || "") ? await store.get(id) : null;
    if (!row) return bad("Unknown quote.", 404);
    const events = await store.events(id);
    const state = reminderState(events);
    if (state === "stopped") return bad("The customer asked to stop reminders for this quote.", 409);
    const plan = planFollowup({ row, events, now: now(), force: true });
    if (plan.action !== "send") return bad(plan.reason === "all_sent" ? "All three reminders were already sent." : "No reminder applies to this quote right now.", 409);
    const r = await claimAndSend(row, events, plan);
    if (!r.sent) return bad("The reminder email did not go out (" + r.reason + ").", 502);
    return ok({ status: "ok", track: plan.track, hours: plan.hours });
  }

  async function setFollowups(id, action, ctx = {}) {
    const row = ID_RE.test(id || "") ? await store.get(id) : null;
    if (!row) return bad("Unknown quote.", 404);
    if (action !== "pause" && action !== "resume") return bad("Unknown action.", 400);
    if (reminderState(await store.events(id)) === "stopped") return bad("The customer asked to stop reminders for this quote.", 409);
    await event(id, action === "pause" ? "followups_paused" : "followups_resumed", ctx);
    return ok({ status: "ok" });
  }

  // Customer clicked "stop reminders" in an email.
  async function stopReminders({ id, token }, ctx = {}, nonce = "") {
    const c = await checkToken(id, token, ctx);
    if (c.tooMany) return { status: 429, html: renderNoticePage({ heading: "Too many attempts", body: "Please wait a little while and try again, or call us.", nonce }) };
    if (c.invalid) return { status: 404, html: renderNoticePage({ heading: "We could not open this link", body: "Please check your latest email, or call us and we will help.", nonce }) };
    if (reminderState(await store.events(c.row.id)) !== "stopped") await event(c.row.id, "followups_stopped", ctx);
    return { status: 200, html: renderNoticePage({ heading: "Reminders stopped", body: `We will not send more reminders about this quote. Your quote is still available at your link, and you can reach us any time at ${Q.business.phones.join(" or ")}.`, nonce }) };
  }

  async function viewPage({ id, token, paid }, ctx = {}, nonce = "") {
    const c = await checkToken(id, token, ctx);
    if (c.tooMany) return { status: 429, html: renderNoticePage({ heading: "Too many attempts", body: "Please wait a little while and try again, or call us.", nonce }) };
    if (c.invalid) return { status: 404, html: renderNoticePage({ heading: "We could not open this quote", body: "The link may be incomplete, or it may have been replaced by a newer email from us. Please check your latest email, or call us and we will help.", nonce }) };
    const row = c.row;
    const status = effectiveStatus(row, now());
    if (status === "sent" || status === "viewed") {
      const recent = row.last_viewed_at && now().getTime() - Date.parse(row.last_viewed_at) < 5 * 60 * 1000;
      await store.markViewed(row.id, iso(now()), !row.first_viewed_at);
      if (!recent) await event(row.id, "viewed", ctx);
    }
    const { content, totals, terms } = parse(row);
    const declaration = await latestDeclaration(row.id);
    const html = renderQuotePage({
      id: row.id, version: row.version, status: status === "sent" ? "viewed" : status, content, totals, terms, today: torontoToday(now()),
      acceptedName: row.accepted_name, acceptedAt: row.accepted_at, depositInstructions, declaration,
      payment: status === "accepted" ? await paymentFor(row.id) : null, payEnabled, paidReturn: paid === "1" ? "1" : paid === "0" ? "0" : "",
      pdfUrl: `/quote-accept/pdf?id=${row.id}&token=${token}`,
    }, { nonce });
    return { status: 200, html };
  }

  async function accept({ id, token, name, agree, inventory_confirmed }, ctx = {}) {
    const c = await checkToken(id, token, ctx);
    if (c.tooMany) return bad("Too many attempts. Please call us.", 429);
    if (c.invalid) return bad("This link is not valid. Please check your latest email or call us.", 404);
    const row = c.row;
    if (row.status === "accepted") return ok({ status: "ok", already: true });
    const eff = effectiveStatus(row, now());
    if (eff === "expired") return bad("This quote has expired. Please call us and we will refresh it.", 409);
    if (eff !== "sent" && eff !== "viewed") return bad("This quote can no longer be accepted online. Please call us.", 409);
    const typed = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
    if (typed.length < 3 || typed.length > 120 || !typed.includes(" ")) return bad("Please type your full name, first and last.", 400);
    if (agree !== true) return bad("Please confirm you have read the quote and terms.", 400);

    const { content, totals, terms } = parse(row);
    const declaredNow = await latestDeclaration(row.id);
    if (content.require_inventory === true) {
      if (declaredItemCount(declaredNow) < 1) return bad("Please list your items by room in the Inventory section before accepting.", 400, { field: "inventory" });
      if (inventory_confirmed !== true) return bad("Please tick the box to confirm your inventory is complete.", 400, { field: "inventory" });
    }
    const hash = await contentFingerprint({ content, totals, terms });
    if (row.content_hash && hash !== row.content_hash) {
      await event(row.id, "integrity_error", ctx);
      return bad("We could not verify this quote. Please call us.", 409);
    }
    const at = iso(now());
    const done = await store.accept(row.id, { at, name: typed, ip: ctx.ip || null, ua: ctx.ua ? ctx.ua.slice(0, 200) : null, terms_version: terms ? terms.version : Q.terms.version, hash });
    if (!done) return ok({ status: "ok", already: true });
    await event(row.id, "accepted", ctx, typed);
    if (declaredNow) await event(row.id, "inventory_snapshot", ctx, JSON.stringify({ declaration: declaredNow, confirmed: inventory_confirmed === true, sha256: await sha256Hex(canonicalJson({ ...declaredNow, declared_at: undefined })) }));

    const link = `${baseUrl}/quote-accept?id=${row.id}&token=${token}`;
    const declaration = declaredNow;
    let attachments;
    try {
      const fresh = { ...row, status: "accepted", accepted_name: typed, accepted_at: at, accepted_ip: ctx.ip || null, accepted_hash: hash, accepted_terms_version: terms ? terms.version : Q.terms.version };
      attachments = [{ filename: `GTAH-Movers-Quote-${row.id}.pdf`, content: pdfToBase64(pdfFor(fresh, declaration)) }];
    } catch (e) { await event(row.id, "pdf_failed", ctx, String(e && e.message).slice(0, 200)); }
    const cust = await mail({ to: content.customer.email, replyTo: ownerEmail, attachments, ...acceptedCustomerEmail({ content, totals, id: row.id, link, acceptedName: typed, acceptedAt: at, depositInstructions }) });
    const own = await mail({ to: ownerEmail, replyTo: content.customer.email, attachments, ...ownerAcceptedEmail({ content, totals, id: row.id, acceptedName: typed, acceptedAt: at, ip: ctx.ip, adminUrl, declaration }) });
    if (!cust.ok || !own.ok) await event(row.id, "email_failed", ctx, `customer:${cust.ok ? "ok" : cust.reason} owner:${own.ok ? "ok" : own.reason}`);
    return ok({ status: "ok" });
  }

  async function message({ id, token, message: msg }, ctx = {}) {
    const c = await checkToken(id, token, ctx);
    if (c.tooMany) return bad("Too many attempts. Please call us.", 429);
    if (c.invalid) return bad("This link is not valid. Please check your latest email or call us.", 404);
    const text = typeof msg === "string" ? msg.trim() : "";
    if (text.length < 3) return bad("Please type your message.", 400);
    if (text.length > 1500) return bad("Please keep the message under 1,500 characters, or call us.", 400);
    const since = iso(new Date(now().getTime() - 3600 * 1000));
    if (ctx.ip && (await store.countEvents({ kind: "message", ip: ctx.ip, since })) >= 8) return bad("Too many messages. Please call us.", 429);
    const { content } = parse(c.row);
    await event(c.row.id, "message", ctx, text);
    const res = await mail({ to: ownerEmail, replyTo: content.customer.email, ...ownerMessageEmail({ content, id: c.row.id, message: text, adminUrl }) });
    if (!res.ok) await event(c.row.id, "email_failed", ctx, "owner message: " + res.reason);
    return ok({ status: "ok" });
  }

  async function packing({ id, token, boxes, items_text, note, rooms, valuables_text }, ctx = {}) {
    const c = await checkToken(id, token, ctx);
    if (c.tooMany) return bad("Too many attempts. Please call us.", 429);
    if (c.invalid) return bad("This link is not valid. Please check your latest email or call us.", 404);
    const row = c.row;
    if (row.status === "withdrawn" || row.status === "superseded") return bad("This quote can no longer be changed online. Please call us.", 409);
    const since = iso(new Date(now().getTime() - 3600 * 1000));
    if (ctx.ip && (await store.countEvents({ kind: "packing_declared", ip: ctx.ip, since })) >= 20) return bad("Too many updates. Please call us.", 429);
    const declaration = normalizeDeclaration({ boxes, items_text, note, rooms, valuables_text });
    await event(row.id, "packing_declared", ctx, JSON.stringify(declaration));
    if (row.status === "accepted" && !declarationIsEmpty(declaration)) {
      const { content } = parse(row);
      const res = await mail({ to: ownerEmail, replyTo: content.customer.email, ...ownerPackingEmail({ content, id: row.id, declaration, adminUrl }) });
      if (!res.ok) await event(row.id, "email_failed", ctx, "owner packing: " + res.reason);
    }
    return ok({ status: "ok", declaration });
  }

  async function pdf({ id, token }, ctx = {}) {
    const c = await checkToken(id, token, ctx);
    if (c.tooMany) return { status: 429 };
    if (c.invalid) return { status: 404 };
    const eff = row_status(c.row);
    if (!["sent", "viewed", "accepted"].includes(eff)) return { status: 409 };
    return { status: 200, bytes: pdfFor(c.row, await latestDeclaration(c.row.id)), filename: `GTAH-Movers-Quote-${c.row.id}.pdf` };
  }
  const row_status = (row) => (row.status === "accepted" ? "accepted" : effectiveStatus(row, now()));

  async function adminPdf(id) {
    const row = ID_RE.test(id || "") ? await store.get(id) : null;
    if (!row) return { status: 404 };
    return { status: 200, bytes: pdfFor(row, await latestDeclaration(row.id)), filename: `GTAH-Movers-Quote-${row.id}.pdf` };
  }

  // ---------- baseline and duplicate (admin) ----------
  function baseline(body) {
    const b = buildBaseline((body && body.inputs) || {}, { basis: body && body.basis });
    if (b.status !== "ok") return bad(b.message || "No instant baseline for these inputs. Price this one by hand.", 422, { reason: b.reason || b.status });
    return ok({ status: "ok", baseline: b });
  }

  async function duplicate(id, ctx = {}) {
    const row = ID_RE.test(id || "") ? await store.get(id) : null;
    if (!row) return bad("Unknown quote.", 404);
    const { content } = parse(row);
    content.valid_until = addDays(torontoToday(now()), Q.defaultValidDays);
    delete content.lead_id; content.lead_id = row.lead_id || null;
    const n = normalizeQuoteInput({ ...content, valid_until: content.valid_until }, { now: now() });
    const c = n.ok ? n.content : content;
    const totals = n.ok ? n.totals : computeTotals(content.pricing, content.move.date, content.deposit_pct);
    const newId = await freshId(); const t = iso(now());
    await store.insert({
      id: newId, version: 1, parent_id: row.id, status: "draft", lead_id: row.lead_id,
      customer_name: c.customer.name, customer_email: c.customer.email, customer_phone: c.customer.phone || null,
      move_date: c.move.date, valid_until: c.valid_until, content_json: JSON.stringify(c), totals_json: JSON.stringify(totals),
      total_cents: totals.headline_cents, deposit_cents: totals.deposit_cents, created_at: t, updated_at: t,
    });
    await event(row.id, "duplicated", ctx, newId);
    await event(newId, "created", ctx, "new quote based on " + row.id);
    return ok({ status: "ok", id: newId }, 201);
  }

  return { runFollowups, followupNow, setFollowups, stopReminders, startPayment, stripeEvent, markPaid, payEnabled, saveDraft, previewHtml, send, withdraw, revise, getAdmin, list, leads, viewPage, accept, message, packing, pdf, adminPdf, baseline, duplicate };
}
