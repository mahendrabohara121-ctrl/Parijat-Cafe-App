import { supabase } from "./supabaseClient";

// Talks to the database ONLY through login-checked functions (app_read_table, app_save_rows, app_delete_rows).
const TOKEN_KEY = "parijat_session_token";
export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY) || null; } catch (e) { return null; } };

export async function call(fn, args = {}) {
  const token = getToken();
  if (!token) return { data: null, error: { message: "no_session" }, noSession: true };
  const res = await supabase.rpc(fn, { ...args, p_token: token });
  if (res.error && /session_expired/.test(res.error.message || "")) {
    try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ }
    window.dispatchEvent(new Event("parijat-expired"));
    return { ...res, noSession: true };
  }
  if (res.error && /password_change_required/.test(res.error.message || "")) {
    window.__parijatMustChange = true;
    return { ...res, noSession: true };
  }
  return res;
}

export async function readAll(table) {
  const PAGE = 1000;
  const all = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error, noSession } = await call("app_read_table", { p_table: table, p_offset: offset, p_limit: PAGE });
    if (noSession) return { rows: [], noSession: true };
    if (error) throw new Error(`Couldn't load ${table}: ${error.message}`);
    const rows = data || [];
    all.push(...rows);
    if (rows.length < PAGE) break;
  }
  return { rows: all };
}

export async function saveRows(table, rows, mode = "upsert") {
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await call("app_save_rows", { p_table: table, p_rows: rows.slice(i, i + 200), p_mode: mode });
    if (error) return { ok: false, error: new Error(error.message) };
  }
  return { ok: true };
}

export async function deleteRows(table, ids) {
  for (let i = 0; i < ids.length; i += 200) {
    const { error } = await call("app_delete_rows", { p_table: table, p_ids: ids.slice(i, i + 200) });
    if (error) return { ok: false, error: new Error(error.message) };
  }
  return { ok: true };
}

// Replacements for the old direct-to-database functions inside App.jsx.
export function makeSecure({ TABLE_MAP, syncQueues }) {
  const fetchTable = async (key) => {
    const { table, fromDb } = TABLE_MAP[key];
    const { rows: raw, noSession } = await readAll(table);
    if (noSession) window.__parijatNeedsReload = true;
    const rows = raw.map(fromDb);
    const sortKey = rows[0] && "createdAt" in rows[0] ? "createdAt" : (rows[0] && "date" in rows[0] ? "date" : null);
    if (sortKey) rows.sort((a, b) => new Date(a[sortKey]) - new Date(b[sortKey]));
    return rows;
  };

  // Saves only the rows that really changed, one table at a time, in order.
  const syncTable = async (key, oldArr, newArr) => {
    const { table, toDb } = TABLE_MAP[key];
    const run = async () => {
      try {
        if (!getToken()) return { ok: true }; // nothing to save without a login (e.g. demo seed rows)
        const before = new Map(oldArr.map((r) => [r.id, JSON.stringify(toDb(r))]));
        const changed = newArr.filter((r) => before.get(r.id) !== JSON.stringify(toDb(r))).map(toDb);
        const keep = new Set(newArr.map((r) => r.id));
        const gone = oldArr.filter((r) => !keep.has(r.id)).map((r) => r.id);
        if (changed.length) { const r = await saveRows(table, changed); if (!r.ok) return r; }
        if (gone.length) { const r = await deleteRows(table, gone); if (!r.ok) return r; }
        return { ok: true };
      } catch (e) { return { ok: false, error: e }; }
    };
    const previous = syncQueues[key] || Promise.resolve();
    const current = previous.catch(() => {}).then(run);
    syncQueues[key] = current;
    current.finally(() => { if (syncQueues[key] === current) delete syncQueues[key]; });
    return current;
  };

  const fetchBusinessDays = async () => {
    try {
      const { rows, noSession } = await readAll("business_days");
      if (noSession) window.__parijatNeedsReload = true;
      const map = {};
      rows.forEach((r) => {
        map[r.date] = {
          date: r.date, status: r.status, openingCash: Number(r.opening_cash || 0), actualClosingCash: Number(r.actual_closing_cash || 0),
          openedAt: r.opened_at, closedAt: r.closed_at, openedBy: r.opened_by, closedBy: r.closed_by,
          closeNotes: r.close_notes || "", closeSummary: r.close_summary || null, audit: r.audit || [],
        };
      });
      return map;
    } catch (e) { console.error("fetch business_days failed", e); return {}; }
  };

  const saveBusinessDay = async (day) => {
    const row = {
      date: day.date, status: day.status, opening_cash: day.openingCash, actual_closing_cash: day.actualClosingCash,
      opened_at: day.openedAt, closed_at: day.closedAt, opened_by: day.openedBy, closed_by: day.closedBy,
      close_notes: day.closeNotes || "", close_summary: day.closeSummary || null, audit: day.audit || [],
    };
    const r = await saveRows("business_days", [row]);
    if (!r.ok) console.error("save business_day failed", r.error);
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  };

  return { fetchTable, syncTable, fetchBusinessDays, saveBusinessDay, getToken, saveRows };
}
