// Follow-up planning. Pure functions: given a quote, its events and the clock,
// decide whether a reminder is due. Nothing here sends mail or touches storage.

export const STEP_HOURS = [24, 72, 168]; // 24 hours, 3 days, 7 days
export const SEND_FROM_HOUR = 8;  // Toronto local time, inclusive
export const SEND_UNTIL_HOUR = 20; // exclusive
export const MIN_GAP_HOURS = 20;
export const MAX_LATE_HOURS = 96;  // a step more than 4 days overdue is dropped, not sent

export function torontoHour(date) {
  const h = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", hour: "2-digit", hour12: false }).format(date);
  return Number(h) % 24;
}
const tDay = (date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);

const parseDetail = (e) => { try { return JSON.parse(e.detail); } catch { return null; } };
const ms = (iso) => Date.parse(iso);
const HOUR = 3600 * 1000;

export function reminderState(events) {
  let state = "active";
  for (const e of events) {
    if (e.kind === "followups_stopped") return "stopped";
    if (e.kind === "followups_paused") state = "paused";
    if (e.kind === "followups_resumed") state = "active";
  }
  return state;
}

export function trackFor(row, paid) {
  if (row.status === "sent" || row.status === "viewed") return "A"; // quote sent, not accepted yet
  if (row.status === "accepted" && !paid) return "B";               // accepted, deposit not received
  return null;
}

export function anchorFor(row, events, track) {
  if (track === "B") return row.accepted_at || null;
  let at = row.sent_at || null;
  for (const e of events) if (e.kind === "sent" && (!at || e.at > at)) at = e.at;
  return at;
}

export function followupKey(track, anchor, hours) { return `${track}:${anchor}:${hours}`; }

function recorded(events, track, anchor) {
  const done = new Set();
  for (const e of events) {
    if (e.kind !== "followup_sent" && e.kind !== "followup_skipped") continue;
    const d = parseDetail(e);
    if (d && d.track === track && d.anchor === anchor) done.add(d.hours);
  }
  return done;
}

// force: admin pressed "send now", so the next unsent step goes out regardless of timing.
export function planFollowup({ row, events, now, force = false }) {
  const paid = events.some((e) => e.kind === "deposit_paid");
  const state = reminderState(events);
  const track = trackFor(row, paid);
  if (!track) return { action: "skip", reason: "not_applicable" };
  if (state !== "active") return { action: "skip", reason: state };
  const anchor = anchorFor(row, events, track);
  if (!anchor) return { action: "skip", reason: "no_anchor" };

  const today = tDay(now);
  if (row.move_date && row.move_date < today) return { action: "skip", reason: "move_passed" };
  if (track === "B" && row.move_date && row.move_date <= today && !force) return { action: "skip", reason: "move_today" };
  if (track === "B" && !(Number(row.deposit_cents) >= 50)) return { action: "skip", reason: "no_deposit" };

  const done = recorded(events, track, anchor);
  const expired = track === "A" && row.valid_until && row.valid_until < today;
  const base = { track, anchor, expired, viewed: !!row.first_viewed_at };

  if (force) {
    const next = STEP_HOURS.find((h) => !done.has(h));
    if (!next) return { action: "skip", reason: "all_sent" };
    return { action: "send", ...base, hours: next, key: followupKey(track, anchor, next), skipKeys: [] };
  }

  const nowMs = now.getTime();
  const due = STEP_HOURS.filter((h) => !done.has(h) && ms(anchor) + h * HOUR <= nowMs);
  if (!due.length) return { action: "skip", reason: "none_due" };
  const top = due[due.length - 1];
  const lower = due.slice(0, -1);
  if (nowMs - (ms(anchor) + top * HOUR) > MAX_LATE_HOURS * HOUR) return { action: "drop", ...base, hours: top, dropKeys: due.map((h) => ({ hours: h, key: followupKey(track, anchor, h) })), reason: "too_late" };
  if (expired && top < STEP_HOURS[STEP_HOURS.length - 1]) return { action: "skip", reason: "expired" };

  const lastSent = events.filter((e) => e.kind === "followup_sent").map((e) => ms(e.at)).sort((a, b) => b - a)[0];
  if (lastSent && nowMs - lastSent < MIN_GAP_HOURS * HOUR) return { action: "skip", reason: "recent_reminder" };
  const hr = torontoHour(now);
  if (hr < SEND_FROM_HOUR || hr >= SEND_UNTIL_HOUR) return { action: "skip", reason: "quiet_hours" };

  return { action: "send", ...base, hours: top, key: followupKey(track, anchor, top), skipKeys: lower.map((h) => ({ hours: h, key: followupKey(track, anchor, h) })) };
}

// For the admin screen: what is the state and what comes next.
export function followupSummary({ row, events, now }) {
  const paid = events.some((e) => e.kind === "deposit_paid");
  const track = trackFor(row, paid);
  const state = reminderState(events);
  if (!track) return { applies: false };
  const anchor = anchorFor(row, events, track);
  const done = anchor ? recorded(events, track, anchor) : new Set();
  const sent = events.filter((e) => e.kind === "followup_sent").map((e) => { const d = parseDetail(e); return d ? { hours: d.hours, at: e.at, track: d.track } : null; }).filter(Boolean);
  const nextH = STEP_HOURS.find((h) => !done.has(h));
  return {
    applies: true, track, state, sent,
    next: anchor && nextH ? { hours: nextH, due_at: new Date(ms(anchor) + nextH * HOUR).toISOString() } : null,
    label: track === "A" ? "quote not accepted yet" : "deposit not received yet",
  };
}
