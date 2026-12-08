import React, { useEffect, useMemo, useState } from "react";
import { Printer, Download } from "lucide-react";
import * as XLSX from "xlsx";
import { supabase } from "./supabaseClient";
import { T, Modal, Btn, Empty, Pill, inputStyle, thStyle, tdStyle, localDate } from "./ui";
import { useDateFilter, FilterBar } from "./DateFilter";

const MONEY = ["cash", "bank", "fonepay", "esewa", "khalti", "card"];
const LABEL = { cash: "Cash", bank: "Bank Account", fonepay: "FonePay", esewa: "eSewa", khalti: "Khalti", card: "Card", credit: "Credit" };
const OTHER_SOURCES = ["expenses", "purchases", "cash_deposits", "credit_transactions", "account_transfers"];
const KIND_TONE = { Sales: "good", Purchase: "warn", Expense: "bad", Transfer: "gold", "Bank deposit": "gold", "Credit repayment": "good", "Credit sale": "bad" };
const num = (n) => Number(n) || 0;
const r2 = (n) => Math.round(num(n) * 100) / 100;
const fmt = (n) => (Math.abs(num(n)) < 0.005 ? "" : num(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const fmtZ = (n) => num(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dayKey = (v) => String(v || "").slice(0, 10);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function ledgerTitle(kind, extra) {
  if (MONEY.includes(kind)) return `${LABEL[kind]} Ledger`;
  if (kind === "sales") return "Sales Ledger";
  if (kind === "expenses") return `Expense Ledger${extra && extra !== "all" ? " - " + extra : ""}`;
  if (kind === "purchases") return `Purchase Ledger${extra && extra !== "all" ? " - " + extra : ""}`;
  return `Customer Ledger${extra ? " - " + extra : ""}`;
}

// Builds every line of one ledger (all dates), then cuts it to the period with an opening balance.
export function buildLedger({ kind, extra, data, from, to }) {
  const { orders, expenses, purchases, cashDeposits, creditTransactions, transfers, openings, salesVouchers } = data;
  const salesVoucher = (d, method) => { const v = salesVouchers.find((x) => x.vdate === d && x.method === method); return v ? v.voucher_no : ""; };
  const lines = [];
  const add = (l) => lines.push({ voucherNo: "", dr: 0, cr: 0, ...l });
  const salesByDayMethod = (filterMethod) => {
    const g = {};
    orders.filter((o) => o.status === "paid" && (!filterMethod || (o.paymentMethod || "cash") === filterMethod)).forEach((o) => {
      const m = o.paymentMethod || "cash", d = dayKey(o.paidAt || o.createdAt), k = d + "|" + m;
      g[k] = g[k] || { d, m, amt: 0, n: 0 }; g[k].amt += num(o.total); g[k].n += 1;
    });
    return Object.values(g);
  };
  let normal = "Dr", isMoney = false, base = 0, asOf = null;

  if (MONEY.includes(kind)) {
    isMoney = true;
    const op = openings.find((o) => o.account === kind);
    if (op) { base = num(op.amount); asOf = op.asOf || null; }
    salesByDayMethod(kind).forEach((x) => add({ date: x.d, voucherNo: salesVoucher(x.d, kind), kind: "Sales", desc: `Daily sales (${x.n} bill${x.n > 1 ? "s" : ""})`, dr: x.amt }));
    creditTransactions.filter((c) => c.type === "repayment" && c.paymentMethod === kind).forEach((c) => add({ date: c.date, voucherNo: c.voucherNo || "", kind: "Credit repayment", desc: `${c.customerName || "Customer"} repayment`, dr: num(c.amount) }));
    expenses.filter((e) => (e.paymentMethod || "cash") === kind).forEach((e) => add({ date: e.date, voucherNo: e.voucherNo || "", kind: "Expense", desc: [e.category, e.description].filter(Boolean).join(" - "), cr: num(e.amount) }));
    purchases.filter((p) => (p.paymentMethod || "cash") === kind).forEach((p) => add({ date: p.date, voucherNo: p.voucherNo || "", kind: "Purchase", desc: p.itemName, cr: num(p.totalCost) }));
    cashDeposits.forEach((d) => {
      if (kind === "cash") add({ date: d.date, voucherNo: d.voucherNo || "", kind: "Bank deposit", desc: "Cash deposited to bank" + (d.notes ? " - " + d.notes : ""), cr: num(d.amount) });
      if (kind === "bank") add({ date: d.date, voucherNo: d.voucherNo || "", kind: "Bank deposit", desc: "Cash deposit" + (d.notes ? " - " + d.notes : ""), dr: num(d.amount) });
    });
    transfers.filter((t) => t.status !== "void").forEach((t) => {
      if (t.from === kind) add({ date: t.date, voucherNo: t.voucherNo || "", kind: "Transfer", desc: `Transfer to ${LABEL[t.to] || t.to}${t.notes ? " - " + t.notes : ""}`, cr: num(t.amount) });
      if (t.to === kind) add({ date: t.date, voucherNo: t.voucherNo || "", kind: "Transfer", desc: `Transfer from ${LABEL[t.from] || t.from}${t.notes ? " - " + t.notes : ""}`, dr: num(t.amount) });
    });
  } else if (kind === "sales") {
    normal = "Cr";
    salesByDayMethod(null).forEach((x) => add({ date: x.d, voucherNo: salesVoucher(x.d, x.m), kind: "Sales", desc: `Daily sales - ${LABEL[x.m] || x.m} (${x.n} bill${x.n > 1 ? "s" : ""})`, cr: x.amt }));
  } else if (kind === "expenses") {
    expenses.filter((e) => !extra || extra === "all" || e.category === extra).forEach((e) => add({ date: e.date, voucherNo: e.voucherNo || "", kind: "Expense", desc: [e.category, e.description].filter(Boolean).join(" - "), dr: num(e.amount) }));
  } else if (kind === "purchases") {
    purchases.filter((p) => !extra || extra === "all" || (p.category || "Other") === extra).forEach((p) => add({ date: p.date, voucherNo: p.voucherNo || "", kind: "Purchase", desc: `${p.itemName} (${p.category || "Other"})`, dr: num(p.totalCost) }));
  } else {
    creditTransactions.filter((c) => c.customerName === extra).forEach((c) => add({
      date: c.date, voucherNo: c.voucherNo || "", kind: c.type === "sale" ? "Credit sale" : "Credit repayment",
      desc: c.type === "sale" ? "Credit sale" + (c.notes ? " - " + c.notes : "") : `Repayment (${LABEL[c.paymentMethod] || c.paymentMethod || ""})`,
      dr: c.type === "sale" ? num(c.amount) : 0, cr: c.type === "sale" ? 0 : num(c.amount),
    }));
  }

  const counted = lines.filter((l) => !isMoney || !asOf || l.date >= asOf);
  const side = (l) => (normal === "Dr" ? num(l.dr) - num(l.cr) : num(l.cr) - num(l.dr));
  const lo = from || "0000-00-00", hi = to || "9999-12-31";
  const opening = r2(base + counted.filter((l) => l.date < lo).reduce((s, l) => s + side(l), 0));
  const within = counted.filter((l) => l.date >= lo && l.date <= hi).sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.voucherNo).localeCompare(String(b.voucherNo)));
  let bal = opening;
  const rows = within.map((l, i) => { bal = r2(bal + side(l)); return { ...l, sn: i + 1, balance: bal }; });
  const totals = { dr: r2(rows.reduce((s, r) => s + num(r.dr), 0)), cr: r2(rows.reduce((s, r) => s + num(r.cr), 0)) };
  return { rows, opening, closing: bal, totals, normal };
}

function buildHtml(rep, title, period) {
  const body = rep.rows.map((r) => `<tr><td>${r.sn}</td><td>${esc(r.date)}</td><td>${esc(r.voucherNo)}</td><td>${esc(r.kind)}</td><td>${esc(r.desc)}</td><td class="n">${esc(fmt(r.dr))}</td><td class="n">${esc(fmt(r.cr))}</td><td class="n">${esc(fmtZ(r.balance))} ${rep.normal}</td></tr>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
  @page{size:A4 landscape;margin:12mm} body{font-family:Arial,sans-serif;color:#14213D;font-size:11.5px}
  h1{margin:0;font-size:20px;text-align:center}.sub{text-align:center;margin:2px 0 12px;color:#555}
  table{width:100%;border-collapse:collapse}th,td{border:1px solid #14213D;padding:4px 6px;vertical-align:top}th{background:#EEF2F8;font-size:10.5px}
  .n{text-align:right;white-space:nowrap}.tot td{font-weight:700;background:#F6F8FB}.sig{display:flex;justify-content:space-between;margin-top:46px}
  .sig div{width:30%;text-align:center;border-top:1px solid #14213D;padding-top:5px;font-size:11px}
  </style></head><body><h1>Parijat Cafe</h1><div class="sub"><b>${esc(title)}</b> &nbsp;|&nbsp; ${esc(period)} &nbsp;|&nbsp; Generated ${esc(new Date().toLocaleString())}</div>
  <table><thead><tr><th>SN</th><th>Date</th><th>Voucher No.</th><th>Type</th><th>Description</th><th>Dr</th><th>Cr</th><th>Balance</th></tr></thead><tbody>
  <tr class="tot"><td colspan="7">Opening balance</td><td class="n">${esc(fmtZ(rep.opening))} ${rep.normal}</td></tr>${body}
  <tr class="tot"><td colspan="5">Total</td><td class="n">${esc(fmtZ(rep.totals.dr))}</td><td class="n">${esc(fmtZ(rep.totals.cr))}</td><td></td></tr>
  <tr class="tot"><td colspan="7">Closing balance</td><td class="n">${esc(fmtZ(rep.closing))} ${rep.normal}</td></tr></tbody></table>
  <div class="sig"><div>Prepared by</div><div>Verified by</div><div>Approved by</div></div><script>window.onload=function(){window.print()}</script></body></html>`;
}

export default function Ledger({ onClose, defaultDate, orders, expenses, purchases, cashDeposits, creditTransactions, transfers, openings }) {
  const f = useDateFilter(defaultDate || localDate(), "month");
  const [kind, setKind] = useState("cash");
  const [extra, setExtra] = useState("all");
  const [salesVouchers, setSalesVouchers] = useState([]);

  const expCats = useMemo(() => Array.from(new Set(expenses.map((e) => e.category).filter(Boolean))).sort(), [expenses]);
  const purCats = useMemo(() => Array.from(new Set(purchases.map((p) => p.category || "Other"))).sort(), [purchases]);
  const customers = useMemo(() => Array.from(new Set((creditTransactions || []).map((c) => c.customerName).filter(Boolean))).sort(), [creditTransactions]);

  const onKind = (k) => { setKind(k); setExtra(k === "customer" ? customers[0] || "" : "all"); };

  // sales voucher numbers (they are issued per day and payment method when a day is closed)
  useEffect(() => {
    if (!MONEY.includes(kind) && kind !== "sales") return undefined;
    let off = false;
    (async () => {
      let q = supabase.from("voucher_register").select("vdate,method,voucher_no,vtype,source_table,status").eq("status", "active").in("vtype", ["CR", "BR", "JV"]).limit(2000);
      if (f.range.from) q = q.gte("vdate", f.range.from);
      if (f.range.to) q = q.lte("vdate", f.range.to);
      const { data } = await q;
      if (!off && data) setSalesVouchers(data.filter((v) => !OTHER_SOURCES.includes(v.source_table)));
    })();
    return () => { off = true; };
  }, [kind, f.range.from, f.range.to]);

  const rep = useMemo(
    () => buildLedger({ kind, extra, from: f.range.from, to: f.range.to, data: { orders, expenses, purchases, cashDeposits, creditTransactions: creditTransactions || [], transfers, openings, salesVouchers } }),
    [kind, extra, f.range.from, f.range.to, orders, expenses, purchases, cashDeposits, creditTransactions, transfers, openings, salesVouchers]
  );
  const title = ledgerTitle(kind, extra);

  const print = () => {
    const w = window.open("", "_blank", "width=1100,height=800");
    if (!w) return alert("Please allow pop-ups to print the ledger.");
    w.document.write(buildHtml(rep, title, f.label)); w.document.close();
  };
  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    const sheet = [{ Description: "Opening balance", Balance: rep.opening }]
      .concat(rep.rows.map((r) => ({ SN: r.sn, Date: r.date, "Voucher No": r.voucherNo, Type: r.kind, Description: r.desc, Dr: r.dr || "", Cr: r.cr || "", Balance: r.balance })))
      .concat([{ Description: "Total", Dr: rep.totals.dr, Cr: rep.totals.cr }, { Description: "Closing balance", Balance: rep.closing }]);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet), "Ledger");
    XLSX.writeFile(wb, `parijat-cafe-ledger-${kind}-${f.range.from || "all"}.xlsx`);
  };

  const numCell = { ...tdStyle, textAlign: "right", whiteSpace: "nowrap" };
  const side = (n) => <span style={{ color: n < 0 ? T.red : T.dusk, fontWeight: 600 }}>{fmtZ(n)} {rep.normal}</span>;

  return (
    <Modal title="Ledger" onClose={onClose} width={1180}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
        <select style={{ ...inputStyle, width: 230 }} value={kind} onChange={(e) => onKind(e.target.value)}>
          <optgroup label="Money accounts">{MONEY.map((m) => <option key={m} value={m}>{LABEL[m]}</option>)}</optgroup>
          <optgroup label="Income and costs"><option value="sales">Sales</option><option value="expenses">Expenses</option><option value="purchases">Purchases</option></optgroup>
          <optgroup label="Customers"><option value="customer">Customer credit</option></optgroup>
        </select>
        {kind === "expenses" && <select style={{ ...inputStyle, width: 200 }} value={extra} onChange={(e) => setExtra(e.target.value)}><option value="all">All categories</option>{expCats.map((c) => <option key={c}>{c}</option>)}</select>}
        {kind === "purchases" && <select style={{ ...inputStyle, width: 200 }} value={extra} onChange={(e) => setExtra(e.target.value)}><option value="all">All categories</option>{purCats.map((c) => <option key={c}>{c}</option>)}</select>}
        {kind === "customer" && <select style={{ ...inputStyle, width: 220 }} value={extra} onChange={(e) => setExtra(e.target.value)}>{customers.length === 0 && <option value="">No credit customers</option>}{customers.map((c) => <option key={c}>{c}</option>)}</select>}
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <Btn variant="ghost" onClick={exportExcel}><Download size={15} /> Export</Btn>
          <Btn variant="primary" onClick={print}><Printer size={15} /> Print</Btn>
        </div>
      </div>
      <FilterBar f={f} shown={rep.rows.length} />

      <div style={{ border: `1px solid ${T.line}`, borderRadius: 10, overflow: "hidden" }}>
        <div style={{ overflowX: "auto", maxHeight: "48vh" }}>
          <table style={{ width: "100%", minWidth: 960, borderCollapse: "collapse" }}>
            <thead><tr>
              <th style={thStyle}>SN</th><th style={thStyle}>Date</th><th style={thStyle}>Voucher No.</th><th style={thStyle}>Type</th><th style={thStyle}>Description</th>
              <th style={{ ...thStyle, textAlign: "right" }}>Dr</th><th style={{ ...thStyle, textAlign: "right" }}>Cr</th><th style={{ ...thStyle, textAlign: "right" }}>Balance</th>
            </tr></thead>
            <tbody>
              <tr style={{ background: T.cream, fontWeight: 700 }}><td style={tdStyle} colSpan={7}>Opening balance</td><td style={numCell}>{side(rep.opening)}</td></tr>
              {rep.rows.length === 0 && <tr><td colSpan={8}><Empty text="No entries in this period." /></td></tr>}
              {rep.rows.map((r) => (
                <tr key={r.sn}>
                  <td style={tdStyle}>{r.sn}</td>
                  <td style={{ ...tdStyle, whiteSpace: "nowrap", color: T.plum }}>{r.date}</td>
                  <td style={{ ...tdStyle, fontFamily: "monospace", fontSize: 11.5, whiteSpace: "nowrap" }}>{r.voucherNo || "—"}</td>
                  <td style={tdStyle}><Pill tone={KIND_TONE[r.kind] || "neutral"}>{r.kind}</Pill></td>
                  <td style={tdStyle}>{r.desc}</td>
                  <td style={numCell}>{fmt(r.dr)}</td><td style={numCell}>{fmt(r.cr)}</td><td style={numCell}>{side(r.balance)}</td>
                </tr>
              ))}
              <tr style={{ background: T.cream, fontWeight: 700 }}><td style={tdStyle} colSpan={5}>Total</td><td style={numCell}>{fmtZ(rep.totals.dr)}</td><td style={numCell}>{fmtZ(rep.totals.cr)}</td><td style={tdStyle}></td></tr>
              <tr style={{ background: T.cream, fontWeight: 700 }}><td style={tdStyle} colSpan={7}>Closing balance</td><td style={numCell}>{side(rep.closing)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
      <div style={{ fontSize: 11.5, color: T.plum, marginTop: 10 }}>
        {MONEY.includes(kind) ? "Dr = money received, Cr = money paid out. The balance matches the Cash & Bank figures in Accounting." : kind === "sales" ? "Cr = sales made. The balance is total sales so far." : kind === "customer" ? "Dr = sold on credit, Cr = paid back. The balance is what the customer still owes." : "Dr = amount spent. The balance is the running total."}
      </div>
    </Modal>
  );
}
