// D1 storage for quotes. The handlers only know this small interface, so tests
// can swap in an in-memory version.

const COLS = ["id","version","parent_id","superseded_by","lead_id","status","token_hash","customer_name","customer_email","customer_phone","move_date","valid_until","content_json","totals_json","terms_json","content_hash","total_cents","deposit_cents","created_at","updated_at","sent_at","first_viewed_at","last_viewed_at","view_count","accepted_at","accepted_name","accepted_ip","accepted_ua","accepted_terms_version","accepted_hash","withdrawn_at","email_status"];

export function d1QuoteStore(db) {
  return {
    async insert(row) {
      const cols = Object.keys(row);
      await db.prepare(`INSERT INTO quotes (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`).bind(...cols.map((c) => row[c] ?? null)).run();
    },
    async get(id) {
      return (await db.prepare("SELECT * FROM quotes WHERE id = ?").bind(id).first()) || null;
    },
    async update(id, fields) {
      const cols = Object.keys(fields);
      const res = await db.prepare(`UPDATE quotes SET ${cols.map((c) => c + " = ?").join(", ")} WHERE id = ?`).bind(...cols.map((c) => fields[c] ?? null), id).run();
      return res.meta.changes;
    },
    // Atomic: only moves an open quote to accepted, once.
    async accept(id, f) {
      const res = await db
        .prepare("UPDATE quotes SET status='accepted', accepted_at=?1, accepted_name=?2, accepted_ip=?3, accepted_ua=?4, accepted_terms_version=?5, accepted_hash=?6, updated_at=?1 WHERE id=?7 AND status IN ('sent','viewed')")
        .bind(f.at, f.name, f.ip, f.ua, f.terms_version, f.hash, id).run();
      return res.meta.changes === 1;
    },
    async markViewed(id, at, firstView) {
      await db.prepare(`UPDATE quotes SET last_viewed_at=?1, view_count=view_count+1${firstView ? ", first_viewed_at=?1, status=CASE WHEN status='sent' THEN 'viewed' ELSE status END" : ""} WHERE id=?2`).bind(at, id).run();
    },
    async list(limit = 100) {
      const { results } = await db.prepare("SELECT id,version,status,lead_id,customer_name,customer_email,move_date,valid_until,total_cents,deposit_cents,created_at,sent_at,first_viewed_at,view_count,accepted_at,email_status FROM quotes ORDER BY created_at DESC LIMIT ?").bind(limit).all();
      return results;
    },
    async addEvent(e) {
      await db.prepare("INSERT INTO quote_events (quote_id, at, kind, ip, ua, detail) VALUES (?,?,?,?,?,?)").bind(e.quote_id ?? null, e.at, e.kind, e.ip ?? null, e.ua ?? null, e.detail ?? null).run();
    },
    // Inserts only if no event of this kind already carries the key text (atomic, so duplicate webhooks cannot double-record).
    async addEventOnce(e, key) {
      const res = await db.prepare("INSERT INTO quote_events (quote_id, at, kind, ip, ua, detail) SELECT ?1, ?2, ?3, NULL, NULL, ?4 WHERE NOT EXISTS (SELECT 1 FROM quote_events WHERE kind = ?3 AND quote_id = ?1 AND instr(detail, ?5) > 0)").bind(e.quote_id, e.at, e.kind, e.detail ?? null, key).run();
      return res.meta.changes === 1;
    },
    async paidEvents() {
      const { results } = await db.prepare("SELECT quote_id, at, detail FROM quote_events WHERE kind = 'deposit_paid' ORDER BY id").all();
      return results;
    },
    async followupCandidates(today) {
      const { results } = await db.prepare("SELECT * FROM quotes WHERE status IN ('sent','viewed','accepted') AND move_date >= ?1 ORDER BY created_at DESC LIMIT 300").bind(today).all();
      return results;
    },
    async deleteEventByKey(quoteId, kind, key) {
      await db.prepare("DELETE FROM quote_events WHERE quote_id = ?1 AND kind = ?2 AND instr(detail, ?3) > 0").bind(quoteId, kind, key).run();
    },
    async events(quoteId) {
      const { results } = await db.prepare("SELECT at, kind, ip, detail FROM quote_events WHERE quote_id = ? ORDER BY id").bind(quoteId).all();
      return results;
    },
    async countEvents({ kind, ip, since }) {
      const row = await db.prepare("SELECT COUNT(*) AS n FROM quote_events WHERE kind = ? AND ip = ? AND at >= ?").bind(kind, ip, since).first();
      return row ? row.n : 0;
    },
    async recentLeads(limit = 40) {
      const { results } = await db.prepare("SELECT id, created_at, first_name, last_name, phone, email, moving_from, moving_to, preferred_date, service_type, notes, estimate_low, estimate_high, estimate_job_type, estimate_distance_km, estimate_inputs FROM leads ORDER BY id DESC LIMIT ?").bind(limit).all();
      return results;
    },
    async getLead(id) {
      return (await db.prepare("SELECT * FROM leads WHERE id = ?").bind(id).first()) || null;
    },
  };
}
export const QUOTE_COLUMNS = COLS;
