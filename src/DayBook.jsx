import React, { useEffect, useMemo, useState } from "react";
import { Printer, Download } from "lucide-react";
import * as XLSX from "xlsx";
import { supabase } from "./supabaseClient";
import { T, Modal, Btn, Empty, Pill, inputStyle, thStyle, tdStyle, localDate } from "./ui";
import { computeLiquidity } from "./App";

const ACC = { cash: "Cash", fonepay: "FonePay", esewa: "eSewa", khalti: "Khalti", card: "Card", bank: "Bank", credit: "Credit" };
const TYPE_NAME = { CR: "Cash receipt", BR: "Bank receipt", CP: "Cash payment", BP: "Bank payment", CV: "Contra", JV: "Journal" };
const OTHER_SOURCES = ["expenses", "purchases", "cash_deposits", "credit_transactions", "account_transfers"];
const KIND = { expenses: "Expense", purchases: "Purchase", cash_deposits: "Bank deposit", account_transfers: "Transfer", credit_transactions: "Credit repayment" };
const KIND_TONE = { Sales: "good", Purchase: "warn", Expense: "bad", Transfer: "gold", "Bank deposit": "gold", "Credit repayment": "good", Payment: "neutral", Other: "neutral" };
const kindOf = (v) => KIND[v.source_table] || (v.vtype === "CV" ? "Transfer" : ["CR", "BR", "JV"].includes(v.vtype) ? "Sales" : ["CP", "BP"].includes(v.vtype) ? "Payment" : "Other");
const num = (n) => Number(n) || 0;
const fmt = (n) => (Math.abs(num(n)) < 0.005 ? "" : num(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const fmtZ = (n) => num(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const r2 = (n) => Math.round(num(n) * 100) / 100;
const dayKey = (v) => String(v || "").slice(0, 10);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// One line per voucher. Columns follow the NexGen day book: Cash Dr/Cr, Bank Dr/Cr, Non-cash Dr/Cr.
export function buildRows({ vouchers, orders, date, transfers, deposits }) {
  const rows = [];
  const push = (r) => rows.push({ cashDr: 0, cashCr: 0, bankDr: 0, bankCr: 0, nonDr: 0, nonCr: 0, pending: false, ...r });
  const active = vouchers.filter((v) => v.status === "active").slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));

  active.forEach((v) => {
    const amt = num(v.amount);
    const base = [v.party, v.description].filter(Boolean).join(" - ") || TYPE_NAME[v.vtype] || v.vtype;
    const m = v.method && ACC[v.method] ? ` (${ACC[v.method]})` : "";
    const row = { voucherNo: v.voucher_no, type: v.vtype, kind: kindOf(v), amount: amt, desc: base + (["BR", "BP"].includes(v.vtype) ? m : "") };
    if (v.vtype === "CR") push({ ...row, cashDr: amt });
    else if (v.vtype === "BR") push({ ...row, bankDr: amt });
    else if (v.vtype === "CP") push({ ...row, cashCr: amt });
    else if (v.vtype === "BP") push({ ...row, bankCr: amt });
    else if (v.vtype === "JV") push({ ...row, nonDr: amt });
    else if (v.vtype === "CV") {
      const t = transfers.find((x) => x.voucherNo === v.voucher_no && x.status !== "void");
      const dep = deposits.find((x) => x.voucherNo === v.voucher_no);
      const from = t ? t.from : dep ? "cash" : null;
      const to = t ? t.to : dep ? "bank" : null;
      if (!from || !to) push({ ...row, desc: "Contra (accounts not found)" });
      else push({
        ...row, desc: `Transfer: ${ACC[from] || from} to ${ACC[to] || to}${t && t.notes ? " - " + t.notes : dep && dep.notes ? " - " + dep.notes : ""}`,
        cashCr: from === "cash" ? amt : 0, bankCr: from !== "cash" ? amt : 0, cashDr: to === "cash" ? amt : 0, bankDr: to !== "cash" ? amt : 0,
      });
    } else push({ ...row });
  });

  // Sales vouchers are created when the day is closed. Until then, show the sales as pending lines so the book is complete.
  const hasSalesVouchers = active.some((v) => !OTHER_SOURCES.includes(v.source_table) && ["CR", "BR", "JV"].includes(v.vtype));
  if (!hasSalesVouchers) {
    const byMethod = {};
    orders.filter((o) => o.status === "paid" && dayKey(o.paidAt || o.createdAt) === date).forEach((o) => {
      const k = o.paymentMethod || "cash";
      byMethod[k] = byMethod[k] || { amount: 0, bills: 0 };
      byMethod[k].amount += num(o.total); byMethod[k].bills += 1;
    });
    Object.entries(byMethod).forEach(([k, x]) => push({
      voucherNo: "Pending", type: k === "cash" ? "CR" : k === "credit" ? "JV" : "BR", kind: "Sales", amount: x.amount, pending: true,
      desc: `Sales - ${ACC[k] || k} (${x.bills} bill${x.bills > 1 ? "s" : ""}) - voucher is issued when the day is closed`,
      cashDr: k === "cash" ? x.amount : 0, bankDr: k !== "cash" && k !== "credit" ? x.amount : 0, nonDr: k === "credit" ? x.amount : 0,
    }));
  }
  return rows.map((r, i) => ({ ...r, sn: i + 1 }));
}

const sumCol = (rows, k) => r2(rows.reduce((s, r) => s + num(r[k]), 0));

function buildHtml(rep) {
  const money = (n) => esc(fmt(n));
  const body = rep.rows.map((r) => `<tr><td>${r.sn}</td><td>${esc(r.voucherNo)}</td><td><b>${esc(r.kind)}</b></td><td>${esc(r.desc)}</td><td class="n">${money(r.cashDr)}</td><td class="n">${money(r.cashCr)}</td><td class="n">${money(r.bankDr)}</td><td class="n">${money(r.bankCr)}</td><td class="n">${money(r.nonDr)}</td><td class="n">${money(r.nonCr)}</td></tr>`).join("");
  const t = rep.totals;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Day Book ${esc(rep.date)}</title><style>
  @page{size:A4 landscape;margin:12mm} body{font-family:Arial,sans-serif;color:#14213D;font-size:11.5px}
  h1{margin:0;font-size:20px;text-align:center} .sub{text-align:center;margin:2px 0 12px;color:#555}
  .top{display:flex;justify-content:space-between;margin-bottom:10px}.bal{border:1px solid #14213D;border-collapse:collapse}.bal td{border:1px solid #14213D;padding:4px 10px}
  table.t{width:100%;border-collapse:collapse} .t th,.t td{border:1px solid #14213D;padding:4px 6px;vertical-align:top} .t th{background:#EEF2F8;font-size:10.5px}
  .n{text-align:right;white-space:nowrap} .tot td{font-weight:700;background:#F6F8FB} .sig{display:flex;justify-content:space-between;margin-top:46px}
  .sig div{width:30%;text-align:center;border-top:1px solid #14213D;padding-top:5px;font-size:11px} .warn{color:#B91C1C;margin-top:8px}
  </style></head><body>
  <h1>Parijat Cafe</h1><div class="sub"><b>Day Book Report</b> &nbsp;|&nbsp; Date: ${esc(rep.date)} &nbsp;|&nbsp; Generated ${esc(new Date().toLocaleString())}</div>
  <div class="top"><table class="bal"><tr><td>Opening Cash Balance</td><td class="n"><b>${esc(fmtZ(rep.open.cash))}</b></td></tr><tr><td>Opening Bank / Digital Balance</td><td class="n"><b>${esc(fmtZ(rep.open.digital))}</b></td></tr></table>
  <table class="bal"><tr><td>Closing Cash Balance</td><td class="n"><b>${esc(fmtZ(rep.close.cash))}</b></td></tr><tr><td>Closing Bank / Digital Balance</td><td class="n"><b>${esc(fmtZ(rep.close.digital))}</b></td></tr></table></div>
  <table class="t"><thead><tr><th>SN</th><th>Voucher No.</th><th>Type</th><th>Description</th><th>Cash Dr</th><th>Cash Cr</th><th>Bank Dr</th><th>Bank Cr</th><th>Non-cash Dr</th><th>Non-cash Cr</th></tr></thead><tbody>${body || '<tr><td colspan="10" style="text-align:center;color:#888">No vouchers for this date</td></tr>'}
  <tr class="tot"><td colspan="4">Total</td><td class="n">${money(t.cashDr)}</td><td class="n">${money(t.cashCr)}</td><td class="n">${money(t.bankDr)}</td><td class="n">${money(t.bankCr)}</td><td class="n">${money(t.nonDr)}</td><td class="n">${money(t.nonCr)}</td></tr></tbody></table>
  <div style="margin-top:8px"><b>Summary:</b> ${rep.kinds.map((k) => esc(k.kind) + " Rs " + esc(fmtZ(k.amount))).join(" &nbsp;|&nbsp; ")}</div>
  ${rep.cashDiff || rep.digitalDiff ? `<div class="warn">Check: the day book and the system balances differ (cash ${esc(fmtZ(rep.cashDiff))}, bank/digital ${esc(fmtZ(rep.digitalDiff))}). Some entries may have no voucher yet.</div>` : ""}
  <div class="sig"><div>Prepared by</div><div>Verified by</div><div>Approved by</div></div>
  <script>window.onload=function(){window.print()}</script></body></html>`;
}

export default function DayBook({ onClose, defaultDate, orders, expenses, purchases, cashDeposits, creditTransactions, transfers, openings }) {
  const [date, setDate] = useState(defaultDate || localDate());
  const [vouchers, setVouchers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let off = false;
    setLoading(true); setError("");
    (async () => {
      const { data, error: e } = await supabase.from("voucher_register").select("*").eq("vdate", date).order("created_at", { ascending: true });
      if (off) return;
      if (e) { setError(e.message); setVouchers([]); } else setVouchers(data || []);
      setLoading(false);
    })();
    return () => { off = true; };
  }, [date]);

  const rep = useMemo(() => {
    const rows = buildRows({ vouchers, orders, date, transfers, deposits: cashDeposits });
    const totals = { cashDr: sumCol(rows, "cashDr"), cashCr: sumCol(rows, "cashCr"), bankDr: sumCol(rows, "bankDr"), bankCr: sumCol(rows, "bankCr"), nonDr: sumCol(rows, "nonDr"), nonCr: sumCol(rows, "nonCr") };
    // balances come from the same engine as the Accounting screen, cut off before / at the end of this date
    const upTo = (arr, f, inclusive) => arr.filter((x) => (inclusive ? dayKey(f(x)) <= date : dayKey(f(x)) < date));
    const engine = (inclusive) => computeLiquidity({
      orders: upTo(orders, (o) => o.paidAt || o.createdAt, inclusive), expenses: upTo(expenses, (e) => e.date, inclusive), purchases: upTo(purchases, (p) => p.date, inclusive),
      creditTransactions: upTo(creditTransactions || [], (c) => c.date, inclusive), cashDeposits: upTo(cashDeposits, (d) => d.date, inclusive), transfers: upTo(transfers, (t) => t.date, inclusive), openings,
    });
    const o = engine(false), c = engine(true);
    const open = { cash: o.cash, digital: o.digital };
    const close = { cash: c.cash, digital: c.digital };
    const cashByBook = r2(open.cash + totals.cashDr - totals.cashCr);
    const digitalByBook = r2(open.digital + totals.bankDr - totals.bankCr);
    const kindMap = {};
    rows.forEach((r) => { kindMap[r.kind] = (kindMap[r.kind] || 0) + num(r.amount); });
    const order = ["Sales", "Credit repayment", "Purchase", "Expense", "Transfer", "Bank deposit", "Payment", "Other"];
    const kinds = Object.keys(kindMap).sort((a, b) => order.indexOf(a) - order.indexOf(b)).map((kind) => ({ kind, amount: r2(kindMap[kind]) }));
    return { date, rows, totals, kinds, open, close, cashByBook, digitalByBook, cashDiff: r2(close.cash - cashByBook), digitalDiff: r2(close.digital - digitalByBook), pending: rows.some((r) => r.pending) };
  }, [vouchers, orders, expenses, purchases, cashDeposits, creditTransactions, transfers, openings, date]);

  const print = () => {
    const w = window.open("", "_blank", "width=1100,height=800");
    if (!w) return alert("Please allow pop-ups to print the day book.");
    w.document.write(buildHtml(rep)); w.document.close();
  };
  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    const sheet = rep.rows.map((r) => ({ SN: r.sn, "Voucher No": r.voucherNo, Type: r.kind, Description: r.desc, "Cash Dr": r.cashDr || "", "Cash Cr": r.cashCr || "", "Bank Dr": r.bankDr || "", "Bank Cr": r.bankCr || "", "Non-cash Dr": r.nonDr || "", "Non-cash Cr": r.nonCr || "" }));
    sheet.push({ Description: "TOTAL", "Cash Dr": rep.totals.cashDr, "Cash Cr": rep.totals.cashCr, "Bank Dr": rep.totals.bankDr, "Bank Cr": rep.totals.bankCr, "Non-cash Dr": rep.totals.nonDr, "Non-cash Cr": rep.totals.nonCr });
    sheet.push({}, { Description: "Opening cash", "Cash Dr": rep.open.cash }, { Description: "Opening bank / digital", "Cash Dr": rep.open.digital }, { Description: "Closing cash", "Cash Dr": rep.close.cash }, { Description: "Closing bank / digital", "Cash Dr": rep.close.digital });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet), "Day Book");
    XLSX.writeFile(wb, `parijat-cafe-daybook-${date}.xlsx`);
  };

  const box = (label, value, strong) => (
    <div style={{ border: `1px solid ${T.line}`, borderRadius: 10, padding: "9px 14px", minWidth: 200, background: strong ? T.cream : "#fff" }}>
      <div style={{ fontSize: 11.5, color: T.plum }}>{label}</div><div style={{ fontSize: 17, fontWeight: 700 }}>Rs {fmtZ(value)}</div>
    </div>
  );
  const numCell = { ...tdStyle, textAlign: "right", whiteSpace: "nowrap" };

  return (
    <Modal title="Day Book" onClose={onClose} width={1180}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 14 }}>
        <input type="date" style={{ ...inputStyle, width: 170 }} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <Btn variant="ghost" onClick={exportExcel} disabled={loading}><Download size={15} /> Export</Btn>
          <Btn variant="primary" onClick={print} disabled={loading}><Printer size={15} /> Print</Btn>
        </div>
      </div>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
        {box("Opening cash", rep.open.cash)}{box("Opening bank / digital", rep.open.digital)}
        {box("Closing cash", rep.close.cash, true)}{box("Closing bank / digital", rep.close.digital, true)}
      </div>

      {error && <div style={{ background: "#FEE2E2", color: "#991B1B", borderRadius: 8, padding: 10, fontSize: 12.5, marginBottom: 12 }}>Couldn't load vouchers: {error}</div>}
      {rep.pending && <div style={{ background: "#EFF6FF", color: "#1E40AF", borderRadius: 8, padding: 10, fontSize: 12.5, marginBottom: 12 }}>This day is not closed yet, so sales are shown as <strong>Pending</strong> lines. Their voucher numbers are issued when you close the day.</div>}

      <div style={{ border: `1px solid ${T.line}`, borderRadius: 10, overflow: "hidden" }}>
        {loading ? <Empty text="Loading…" /> : rep.rows.length === 0 ? <Empty text="No vouchers for this date." /> : (
          <div style={{ overflowX: "auto", maxHeight: "50vh" }}>
            <table style={{ width: "100%", minWidth: 1040, borderCollapse: "collapse" }}>
              <thead><tr>
                <th style={thStyle}>SN</th><th style={thStyle}>Voucher No.</th><th style={thStyle}>Type</th><th style={thStyle}>Description</th>
                {["Cash Dr", "Cash Cr", "Bank Dr", "Bank Cr", "Non-cash Dr", "Non-cash Cr"].map((h) => <th key={h} style={{ ...thStyle, textAlign: "right" }}>{h}</th>)}
              </tr></thead>
              <tbody>
                {rep.rows.map((r) => (
                  <tr key={r.sn} style={{ background: r.pending ? "#FFFBEB" : "transparent" }}>
                    <td style={tdStyle}>{r.sn}</td>
                    <td style={{ ...tdStyle, fontFamily: "monospace", fontSize: 11.5, whiteSpace: "nowrap" }}>{r.pending ? <Pill tone="warn">Pending</Pill> : r.voucherNo}</td>
                    <td style={tdStyle}><Pill tone={KIND_TONE[r.kind] || "neutral"}>{r.kind}</Pill></td>
                    <td style={tdStyle}>{r.desc}</td>
                    <td style={numCell}>{fmt(r.cashDr)}</td><td style={numCell}>{fmt(r.cashCr)}</td><td style={numCell}>{fmt(r.bankDr)}</td><td style={numCell}>{fmt(r.bankCr)}</td><td style={numCell}>{fmt(r.nonDr)}</td><td style={numCell}>{fmt(r.nonCr)}</td>
                  </tr>
                ))}
                <tr style={{ background: T.cream, fontWeight: 700 }}>
                  <td style={tdStyle} colSpan={4}>Total</td>
                  <td style={numCell}>{fmt(rep.totals.cashDr)}</td><td style={numCell}>{fmt(rep.totals.cashCr)}</td><td style={numCell}>{fmt(rep.totals.bankDr)}</td><td style={numCell}>{fmt(rep.totals.bankCr)}</td><td style={numCell}>{fmt(rep.totals.nonDr)}</td><td style={numCell}>{fmt(rep.totals.nonCr)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {!loading && rep.kinds.length > 0 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12, alignItems: "center" }}>
          <span style={{ fontSize: 12, color: T.plum }}>Summary:</span>
          {rep.kinds.map((k) => <Pill key={k.kind} tone={KIND_TONE[k.kind] || "neutral"}>{k.kind}: Rs {fmtZ(k.amount)}</Pill>)}
        </div>
      )}

      {(rep.cashDiff !== 0 || rep.digitalDiff !== 0) && !loading && (
        <div style={{ background: "#FEF3C7", color: "#92400E", borderRadius: 8, padding: 10, fontSize: 12.5, marginTop: 12 }}>
          <strong>Check:</strong> opening balance plus the day book lines gives cash Rs {fmtZ(rep.cashByBook)} and bank/digital Rs {fmtZ(rep.digitalByBook)}, but the system balances are cash Rs {fmtZ(rep.close.cash)} and bank/digital Rs {fmtZ(rep.close.digital)}.
          This usually means an entry on this date has no voucher yet, or a bill was voided after the day was closed.
        </div>
      )}
    </Modal>
  );
}
