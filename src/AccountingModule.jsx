import React, { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2, Download, Printer, BarChart3 } from "lucide-react";
import * as XLSX from "xlsx";
import { T, Card, Btn, Pill, Modal, Field, Empty, Stat, inputStyle, thStyle, tdStyle, money, uid, localDate, norm } from "./ui";
import { useDateFilter, FilterBar } from "./DateFilter";
import DayBook from "./DayBook";
import Ledger from "./Ledger";
// these already exist inside App.jsx; the last lines of App.jsx export them (see PASTE_AT_END_3.txt)
import { computeLiquidity, LiquidityPanel, fetchAllRows, logAudit, PAYMENT_METHODS } from "./App";

const EXP_CATEGORIES = ["Rent", "Utilities", "Staff Wages", "Maintenance", "Marketing", "Repairs", "Other"];
const payLabel = (id) => (PAYMENT_METHODS.find((p) => p.id === id) || { label: "Cash" }).label;
const costTypeOf = (p) => p.costType || (p.itemId ? "cogs" : "operating");
const sum = (arr, f) => arr.reduce((s, x) => s + Number(f(x) || 0), 0);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export default function AccountingModule({ expenses, setExpenses, orders, purchases, cashDeposits, setCashDeposits, businessDay, creditTransactions, currentUser, inventoryMovements }) {
  const bizDate = businessDay?.date || localDate();
  const canDelete = ["owner", "manager"].includes(currentUser?.role);
  const f = useDateFilter(bizDate);
  const lock = useRef(false);

  const [search, setSearch] = useState("");
  const [cat, setCat] = useState("all");
  const [pay, setPay] = useState("all");
  const [limit, setLimit] = useState(50);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ category: "Rent", description: "", amount: "", paymentMethod: "cash" });
  const [depositModal, setDepositModal] = useState(false);
  const [depositAmount, setDepositAmount] = useState("");
  const [depositNotes, setDepositNotes] = useState("");
  const [detail, setDetail] = useState(null);
  const [pnlModal, setPnlModal] = useState(false);
  const [pnlFrom, setPnlFrom] = useState(bizDate);
  const [pnlTo, setPnlTo] = useState(bizDate);
  const [checkOpen, setCheckOpen] = useState(false);
  const [dayBookOpen, setDayBookOpen] = useState(false);
  const [ledgerOpen, setLedgerOpen] = useState(false);

  // ---- cash & bank (opening balances + money movements) ----
  const [openingRows, setOpeningRows] = useState([]);
  const [transferRows, setTransferRows] = useState([]);
  const [liqSetupError, setLiqSetupError] = useState("");
  const loadLiquidity = async () => {
    try {
      const [ob, tr] = await Promise.all([fetchAllRows("opening_balances", "account"), fetchAllRows("account_transfers", "id")]);
      setOpeningRows(ob.map((r) => ({ account: r.account, amount: Number(r.amount), asOf: r.as_of })));
      setTransferRows(tr.map((r) => ({ id: r.id, from: r.from_account, to: r.to_account, amount: Number(r.amount), date: r.tdate, notes: r.notes, voucherNo: r.voucher_no, status: r.status, createdBy: r.created_by })));
      setLiqSetupError("");
    } catch (e) { setLiqSetupError(e.message || "couldn't load"); }
  };
  useEffect(() => { loadLiquidity(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const liquidity = computeLiquidity({ orders, expenses, purchases, creditTransactions, cashDeposits, transfers: transferRows, openings: openingRows, onDate: bizDate });
  const canMoveMoney = ["owner", "manager"].includes(currentUser?.role);
  const canSetOpening = currentUser?.role === "owner";

  // ---- headline numbers (all time) ----
  const paidOrders = orders.filter((o) => o.status === "paid");
  const revenue = sum(paidOrders, (o) => o.total);
  const totalExpense = sum(expenses, (e) => e.amount);
  const totalPurchaseSpend = sum(purchases, (p) => p.totalCost);
  const cogsMoves = (inventoryMovements || []).filter((m) => m.type === "sale_cogs" || m.type === "void_reversal");
  const consumedIds = new Set(cogsMoves.map((m) => m.itemId));
  const recipeCogs = Math.max(0, -sum(cogsMoves, (m) => m.totalCost));
  const legacyCogs = sum(purchases.filter((p) => costTypeOf(p) === "cogs" && !consumedIds.has(p.itemId)), (p) => p.totalCost);
  const operatingPurchases = sum(purchases.filter((p) => costTypeOf(p) !== "cogs"), (p) => p.totalCost);
  const netProfit = revenue - (recipeCogs + legacyCogs) - totalExpense - operatingPurchases;
  const creditRepayments = (creditTransactions || []).filter((c) => c.type === "repayment");
  const creditOutstanding = (creditTransactions || []).reduce((s, c) => s + (c.type === "sale" ? Number(c.amount || 0) : -Number(c.amount || 0)), 0);

  // ---- expenses list with filters ----
  const q = search.trim().toLowerCase();
  const categories = useMemo(() => Array.from(new Set([...EXP_CATEGORIES, ...expenses.map((e) => e.category)])).filter(Boolean), [expenses]);
  const rows = useMemo(
    () => expenses.slice().reverse()
      .filter((e) => f.inRange(e.date))
      .filter((e) => cat === "all" || e.category === cat)
      .filter((e) => pay === "all" || (e.paymentMethod || "cash") === pay)
      .filter((e) => !q || `${e.category} ${e.description || ""} ${e.voucherNo || ""}`.toLowerCase().includes(q))
      .sort((a, b) => String(b.date).localeCompare(String(a.date))),
    [expenses, f.range.from, f.range.to, cat, pay, q] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const rowsTotal = sum(rows, (e) => e.amount);

  const addExpense = () => {
    if (lock.current) return;
    if (businessDay.status !== "open") return alert("Business Day is closed. Open it before adding an expense.");
    const amount = Number(form.amount);
    if (!(amount > 0)) return alert("Enter the amount.");
    const same = expenses.find((e) => e.date === bizDate && e.category === form.category && Number(e.amount) === amount && (e.description || "").trim().toLowerCase() === form.description.trim().toLowerCase() && (e.paymentMethod || "cash") === form.paymentMethod);
    if (same && !window.confirm(`An identical expense (${form.category}, ${money(amount)}) is already saved for ${bizDate}.\n\nSave it again?`)) return;
    const overlap = purchases.find((p) => p.date === bizDate && Math.abs(Number(p.totalCost) - amount) < 0.01);
    if (overlap && !window.confirm(`A purchase of ${money(overlap.totalCost)} (${overlap.itemName}) was already logged today for the same amount.\n\nIf this is the same payment, saving it here counts the money twice.\n\nSave as an expense anyway?`)) return;
    lock.current = true; setTimeout(() => { lock.current = false; }, 1500);
    setExpenses((prev) => [...prev, { id: uid(), category: form.category, description: form.description.trim(), amount, date: bizDate, paymentMethod: form.paymentMethod }]);
    setForm({ category: "Rent", description: "", amount: "", paymentMethod: "cash" });
    setModal(false);
  };
  const removeExpense = (e) => {
    if (!window.confirm(`Delete this expense: ${e.category} ${money(e.amount)}${e.description ? " (" + e.description + ")" : ""}?`)) return;
    setExpenses((prev) => prev.filter((x) => x.id !== e.id));
  };

  const addDeposit = () => {
    if (lock.current) return;
    if (businessDay.status !== "open") return alert("Business Day is closed. Open it before logging a cash deposit.");
    const amount = Number(depositAmount);
    if (!(amount > 0)) return alert("Enter the amount deposited.");
    lock.current = true; setTimeout(() => { lock.current = false; }, 1500);
    setCashDeposits((prev) => [...prev, { id: uid(), amount, notes: depositNotes, date: bizDate }]);
    logAudit(currentUser?.name, "CASH_DEPOSIT", { amount, notes: depositNotes });
    setDepositAmount(""); setDepositNotes(""); setDepositModal(false);
  };

  // ---- double-entry check ----
  const doubles = useMemo(() => {
    const group = (arr, keyFn) => { const m = {}; arr.forEach((r) => { const k = keyFn(r); (m[k] = m[k] || []).push(r); }); return Object.values(m).filter((g) => g.length > 1); };
    const dupExpenses = group(expenses, (e) => [e.date, e.category, norm(e.description), Number(e.amount), e.paymentMethod || "cash"].join("|"));
    const dupPurchases = group(purchases, (p) => [p.date, norm(p.itemName), Number(p.quantity), Number(p.totalCost), p.paymentMethod || "cash"].join("|"));
    const dupRepayments = group(creditRepayments, (c) => [c.date, c.customerId, Number(c.amount), c.paymentMethod].join("|"));
    const overlaps = [];
    expenses.forEach((e) => purchases.forEach((p) => { if (p.date === e.date && Math.abs(Number(p.totalCost) - Number(e.amount)) < 0.01) overlaps.push({ e, p }); }));
    return { dupExpenses, dupPurchases, dupRepayments, overlaps, count: dupExpenses.length + dupPurchases.length + dupRepayments.length + overlaps.length };
  }, [expenses, purchases, creditRepayments]);

  // ---- exports ----
  const exportExpenses = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.map((e) => ({ Voucher: e.voucherNo || "", Date: e.date, Category: e.category, Description: e.description || "", "Amount (Rs)": e.amount, "Paid Via": payLabel(e.paymentMethod) }))), "Expenses");
    XLSX.writeFile(wb, `parijat-cafe-expenses-${f.preset === "all" ? "all" : f.range.from + (f.range.to !== f.range.from ? "_to_" + f.range.to : "")}.xlsx`);
  };
  const exportToExcel = (scope) => {
    const scoped = (arr, field = "date") => (scope === "today" ? arr.filter((r) => String(r[field] || "").slice(0, 10) === bizDate) : arr);
    const sOrders = scoped(paidOrders, "createdAt"), sExp = scoped(expenses), sPur = scoped(purchases), sMoves = (inventoryMovements || []).filter((m) => (scope === "today" ? String(m.date || m.createdAt || "").slice(0, 10) === bizDate : true));
    const sDep = scoped(cashDeposits), sRep = scoped(creditRepayments);
    const rev = sum(sOrders, (o) => o.total), exp = sum(sExp, (e) => e.amount), pur = sum(sPur, (p) => p.totalCost);
    const cm = sMoves.filter((m) => m.type === "sale_cogs" || m.type === "void_reversal");
    const ids = new Set(cm.map((m) => m.itemId));
    const cogs = Math.max(0, -sum(cm, (m) => m.totalCost)) + sum(sPur.filter((p) => costTypeOf(p) === "cogs" && !ids.has(p.itemId)), (p) => p.totalCost);
    const opPur = sum(sPur.filter((p) => costTypeOf(p) !== "cogs"), (p) => p.totalCost);
    const cashIn = sum(sOrders.filter((o) => o.paymentMethod === "cash"), (o) => o.total) + sum(sRep.filter((c) => c.paymentMethod === "cash"), (c) => c.amount);
    const cashOut = sum(sExp.filter((e) => (e.paymentMethod || "cash") === "cash"), (e) => e.amount) + sum(sPur.filter((p) => (p.paymentMethod || "cash") === "cash"), (p) => p.totalCost);
    const bankIn = sum(sOrders.filter((o) => o.paymentMethod !== "cash" && o.paymentMethod !== "credit"), (o) => o.total) + sum(sRep.filter((c) => c.paymentMethod !== "cash"), (c) => c.amount);
    const bankOut = sum(sExp.filter((e) => (e.paymentMethod || "cash") !== "cash"), (e) => e.amount) + sum(sPur.filter((p) => (p.paymentMethod || "cash") !== "cash"), (p) => p.totalCost);
    const t = scope === "today";
    const summary = [
      { Metric: t ? "Revenue (day)" : "Total Revenue (Rs)", Value: rev }, { Metric: t ? "Expenses (day)" : "Total Expenses (Rs)", Value: exp },
      { Metric: t ? "Purchases (day)" : "Total Purchases (Rs)", Value: pur }, { Metric: t ? "Net (day)" : "Net Profit (Rs)", Value: rev - cogs - exp - opPur },
      { Metric: "Cash Deposited to Bank (Rs)", Value: sum(sDep, (d) => d.amount) }, { Metric: "Cash In (Rs)", Value: cashIn }, { Metric: "Cash Out (Rs)", Value: cashOut },
      { Metric: "Bank In (Rs)", Value: bankIn }, { Metric: "Bank Out (Rs)", Value: bankOut }, { Metric: "Credit Outstanding now (Rs)", Value: creditOutstanding },
    ];
    if (!t) summary.push({ Metric: "Cash in Hand now (Rs)", Value: liquidity.cash }, { Metric: "Bank / Digital now (Rs)", Value: liquidity.digital }, { Metric: "Total Liquid Assets now (Rs)", Value: liquidity.total });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), "Summary");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sExp.map((e) => ({ Voucher: e.voucherNo || "", Date: e.date, Category: e.category, Description: e.description, "Amount (Rs)": e.amount, "Paid Via": payLabel(e.paymentMethod) }))), "Expenses");
    if (sDep.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sDep.map((d) => ({ Voucher: d.voucherNo || "", Date: d.date, "Amount (Rs)": d.amount, Notes: d.notes }))), "Cash Deposits");
    XLSX.writeFile(wb, `parijat-cafe-accounting-${t ? bizDate : "all"}.xlsx`);
  };

  // ---- P&L ----
  const inRange = (value, from, to) => { const d = String(value || "").slice(0, 10); return d >= from && d <= to; };
  const makePnl = () => {
    const sales = paidOrders.filter((o) => inRange(o.paidAt || o.createdAt, pnlFrom, pnlTo));
    const dayExp = expenses.filter((e) => inRange(e.date, pnlFrom, pnlTo));
    const dayPur = purchases.filter((p) => inRange(p.date, pnlFrom, pnlTo));
    const income = sum(sales, (o) => o.total);
    const cm = (inventoryMovements || []).filter((m) => inRange(m.date || m.createdAt, pnlFrom, pnlTo) && (m.type === "sale_cogs" || m.type === "void_reversal"));
    const ids = new Set(cm.map((m) => m.itemId));
    const cogsPurchases = dayPur.filter((p) => costTypeOf(p) === "cogs" && !ids.has(p.itemId));
    const opPurchases = dayPur.filter((p) => costTypeOf(p) !== "cogs");
    const cogs = Math.max(0, -sum(cm, (m) => m.totalCost)) + sum(cogsPurchases, (p) => p.totalCost);
    const operating = sum(dayExp, (e) => e.amount) + sum(opPurchases, (p) => p.totalCost);
    return { dayExp, cogsPurchases, opPurchases, cm, hasRecipeCogs: cm.length > 0, income, cogs, gross: income - cogs, operating, net: income - cogs - operating };
  };
  const printPnl = () => {
    const r = makePnl();
    const list = (arr, name, amount) => (arr.length ? arr.map((x) => `<tr><td>${esc(name(x))}</td><td class="num">${money(amount(x))}</td></tr>`).join("") : `<tr><td colspan="2" class="empty">None</td></tr>`);
    const cogsRows = (r.hasRecipeCogs ? list(r.cm.filter((m) => m.type === "sale_cogs"), (m) => `${m.menuItemName || "Menu item"} - ${m.itemName}`, (m) => Math.abs(Number(m.totalCost || 0))) : "") + (r.cogsPurchases.length ? list(r.cogsPurchases, (p) => `${p.category || "Stock"} - ${p.itemName || "Purchase"}`, (p) => p.totalCost) : "");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Parijat Cafe P&L</title><style>body{font-family:Arial,sans-serif;color:#14213D;max-width:760px;margin:0 auto;padding:30px;font-size:13px}h1{margin:0 0 4px}h2{font-size:15px;border-bottom:2px solid #14213D;padding-bottom:5px;margin-top:24px}table{width:100%;border-collapse:collapse}td{padding:7px 4px;border-bottom:1px solid #e5e7eb}.num{text-align:right}.total{font-weight:700;border-top:2px solid #14213D}.profit{font-size:18px;font-weight:700;padding:14px;background:#f6f8fb;margin-top:20px}.empty{color:#9ca3af;font-style:italic}@media print{body{padding:0}}</style></head><body><h1>Parijat Cafe - Profit &amp; Loss</h1><div>From ${esc(pnlFrom)} to ${esc(pnlTo)}</div><h2>INCOME</h2><table><tr><td>Food &amp; Beverage Sales</td><td class="num">${money(r.income)}</td></tr><tr class="total"><td>Total Income</td><td class="num">${money(r.income)}</td></tr></table><h2>COST OF GOODS SOLD</h2><table>${cogsRows || '<tr><td colspan="2" class="empty">None</td></tr>'}<tr class="total"><td>Total Cost of Goods</td><td class="num">${money(r.cogs)}</td></tr></table><h2>GROSS PROFIT</h2><table><tr class="total"><td>Sales - COGS</td><td class="num">${money(r.gross)}</td></tr></table><h2>OPERATING EXPENSES</h2><table>${list(r.dayExp, (e) => `${e.category}${e.description ? " - " + e.description : ""}`, (e) => e.amount)}${list(r.opPurchases, (p) => `${p.category || "Other"} - ${p.itemName || "Purchase"}`, (p) => p.totalCost)}<tr class="total"><td>Total Operating Expenses</td><td class="num">${money(r.operating)}</td></tr></table><div class="profit">NET ${r.net >= 0 ? "PROFIT" : "LOSS"}: ${money(Math.abs(r.net))}</div><p style="color:#6b7280;font-size:11px;margin-top:24px">Generated ${esc(new Date().toLocaleString())}</p><script>window.onload=function(){window.print()}</script></body></html>`;
    const w = window.open("", "_blank", "width=850,height=900");
    if (!w) return alert("Please allow pop-ups to print the P&L report.");
    w.document.write(html); w.document.close();
  };

  const kpi = (label, value, color, hint, onClick) => (
    <div role="button" tabIndex={0} onClick={onClick} onKeyDown={(e) => { if (e.key === "Enter") onClick(); }} style={{ background: "#fff", border: `1px solid ${T.line}`, borderRadius: 12, padding: 16, cursor: "pointer" }}>
      <div style={{ fontSize: 12, color: T.plum }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color }}>{value}</div>
      <div style={{ fontSize: 11, color: T.gold, marginTop: 5 }}>{hint} →</div>
    </div>
  );

  const detailRows = detail === "revenue" ? paidOrders.map((o) => ({ id: o.id, date: String(o.paidAt || o.createdAt || "").slice(0, 16).replace("T", " "), description: `Order ${String(o.id).slice(0, 8)}`, amount: o.total, meta: payLabel(o.paymentMethod) }))
    : detail === "expenses" ? expenses.map((e) => ({ id: e.id, date: e.date, description: `${e.category}${e.description ? " - " + e.description : ""}`, amount: e.amount, meta: payLabel(e.paymentMethod) }))
    : detail === "purchases" ? purchases.map((p) => ({ id: p.id, date: p.date, description: p.itemName || p.supplier || "Purchase", amount: p.totalCost, meta: payLabel(p.paymentMethod) }))
    : detail === "credit" ? (creditTransactions || []).map((c) => ({ id: c.id, date: c.date, description: c.customerName || "Credit", amount: c.type === "sale" ? Number(c.amount || 0) : -Number(c.amount || 0), meta: c.type }))
    : [];
  const detailTitle = { revenue: "Revenue details", expenses: "Expense details", purchases: "Purchase details", credit: "Credit details" }[detail];

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 14, gap: 8, flexWrap: "wrap" }}>
        <Btn variant="gold" onClick={() => setDayBookOpen(true)}>Day Book</Btn>
        <Btn variant="gold" onClick={() => setLedgerOpen(true)}>Ledger</Btn>
        <Btn variant="ghost" onClick={() => exportToExcel("today")}><Download size={15} /> Export day</Btn>
        <Btn variant="ghost" onClick={() => exportToExcel("all")}><Download size={15} /> Export all</Btn>
        <Btn variant="primary" onClick={() => { setPnlFrom(bizDate); setPnlTo(bizDate); setPnlModal(true); }}><BarChart3 size={15} /> P&amp;L report</Btn>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 14, marginBottom: 20 }}>
        {kpi("Total Revenue", money(revenue), "#15803D", "View sales", () => setDetail("revenue"))}
        {kpi("Total Expenses", money(totalExpense), T.red, "View expenses", () => setDetail("expenses"))}
        {kpi("Total Purchases", money(totalPurchaseSpend), T.red, "View purchases", () => setDetail("purchases"))}
        {kpi("Net Profit", money(Math.abs(netProfit)), netProfit >= 0 ? T.sage : T.red, "Open P&L", () => { setPnlFrom(bizDate); setPnlTo(bizDate); setPnlModal(true); })}
        {kpi("Credit Outstanding", money(creditOutstanding), creditOutstanding > 0 ? T.red : T.dusk, "View credit", () => setDetail("credit"))}
      </div>

      <LiquidityPanel liquidity={liquidity} transfers={transferRows} openingRows={openingRows} canMove={canMoveMoney} canSetOpening={canSetOpening} onDeposit={() => setDepositModal(true)} reload={loadLiquidity} businessDate={bizDate} setupError={liqSetupError} />

      <Card style={{ padding: 14, marginBottom: 16, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", background: doubles.count ? "#FFFBEB" : "#fff" }}>
        <div style={{ fontSize: 13 }}>
          <strong>Double-entry check</strong>
          <span style={{ color: T.plum }}> · {doubles.count ? `${doubles.count} possible double entr${doubles.count > 1 ? "ies" : "y"} found` : "nothing suspicious found"}</span>
        </div>
        <Btn variant="ghost" onClick={() => setCheckOpen(!checkOpen)}>{checkOpen ? "Hide" : "Review"}</Btn>
      </Card>
      {checkOpen && (
        <Card style={{ padding: 16, marginBottom: 16, fontSize: 13 }}>
          {doubles.count === 0 && <div style={{ color: T.plum }}>No identical expenses, purchases or repayments, and no expense that matches a purchase of the same amount on the same day.</div>}
          {doubles.overlaps.length > 0 && <>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>Same amount on the same day as both an expense and a purchase</div>
            <div style={{ fontSize: 12, color: T.plum, marginBottom: 8 }}>If it is one payment, delete the expense (buying stock belongs in Purchase).</div>
            {doubles.overlaps.slice(0, 15).map(({ e, p }) => (
              <div key={e.id + p.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "7px 0", borderTop: `1px solid ${T.line}` }}>
                <span>{e.date} · Expense <strong>{e.category}</strong>{e.description ? ` (${e.description})` : ""} and Purchase <strong>{p.itemName}</strong> · {money(e.amount)}</span>
                {canDelete && <button onClick={() => removeExpense(e)} style={{ background: "none", border: "none", color: T.red, cursor: "pointer", fontWeight: 600, fontSize: 12, whiteSpace: "nowrap" }}>Delete expense</button>}
              </div>
            ))}
          </>}
          {doubles.dupExpenses.length > 0 && <>
            <div style={{ fontWeight: 700, margin: "14px 0 6px" }}>Identical expenses saved more than once</div>
            {doubles.dupExpenses.map((g) => (
              <div key={g[0].id} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "7px 0", borderTop: `1px solid ${T.line}` }}>
                <span>{g[0].date} · {g[0].category} {money(g[0].amount)} · saved {g.length} times</span>
                {canDelete && <button onClick={() => removeExpense(g[g.length - 1])} style={{ background: "none", border: "none", color: T.red, cursor: "pointer", fontWeight: 600, fontSize: 12, whiteSpace: "nowrap" }}>Delete one copy</button>}
              </div>
            ))}
          </>}
          {doubles.dupPurchases.length > 0 && <>
            <div style={{ fontWeight: 700, margin: "14px 0 6px" }}>Identical purchases saved more than once</div>
            <div style={{ fontSize: 12, color: T.plum, marginBottom: 6 }}>Delete the extra copy in the Purchase screen.</div>
            {doubles.dupPurchases.map((g) => <div key={g[0].id} style={{ padding: "7px 0", borderTop: `1px solid ${T.line}` }}>{g[0].date} · {g[0].itemName} · {money(g[0].totalCost)} · saved {g.length} times</div>)}
          </>}
          {doubles.dupRepayments.length > 0 && <>
            <div style={{ fontWeight: 700, margin: "14px 0 6px" }}>Identical credit repayments</div>
            {doubles.dupRepayments.map((g) => <div key={g[0].id} style={{ padding: "7px 0", borderTop: `1px solid ${T.line}` }}>{g[0].date} · {g[0].customerName} · {money(g[0].amount)} · saved {g.length} times (check in Credit Book)</div>)}
          </>}
        </Card>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <h3 style={{ fontSize: 16, color: T.dusk, margin: 0 }}>Expenses</h3>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 14, marginBottom: 14 }}>
        <Stat label="Expenses (filtered)" value={money(rowsTotal)} color={T.red} />
        <Stat label="Entries" value={rows.length} />
      </div>
      <FilterBar f={f} shown={rows.length} total={expenses.length}>
        <input style={{ ...inputStyle, width: 220 }} placeholder="Search category, note, voucher…" value={search} onChange={(e) => { setSearch(e.target.value); setLimit(50); }} />
        <select style={{ ...inputStyle, width: 170 }} value={cat} onChange={(e) => setCat(e.target.value)}><option value="all">All categories</option>{categories.map((c) => <option key={c}>{c}</option>)}</select>
        <select style={{ ...inputStyle, width: 160 }} value={pay} onChange={(e) => setPay(e.target.value)}><option value="all">All payment types</option>{PAYMENT_METHODS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <Btn variant="ghost" onClick={exportExpenses} disabled={!rows.length}><Download size={15} /> Export</Btn>
          <Btn variant="primary" onClick={() => setModal(true)}><Plus size={15} /> Add expense</Btn>
        </div>
      </FilterBar>
      <Card style={{ overflow: "hidden" }}>
        {rows.length === 0 ? <Empty text="No expenses for this filter." /> : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", minWidth: 680, borderCollapse: "collapse" }}>
              <thead><tr><th style={thStyle}>Date</th><th style={thStyle}>Category</th><th style={thStyle}>Description</th><th style={{ ...thStyle, textAlign: "right" }}>Amount</th><th style={thStyle}>Paid via</th><th style={thStyle}>Voucher</th><th style={thStyle}></th></tr></thead>
              <tbody>
                {rows.slice(0, limit).map((e) => (
                  <tr key={e.id}>
                    <td style={{ ...tdStyle, color: T.plum, whiteSpace: "nowrap" }}>{e.date}</td>
                    <td style={tdStyle}><Pill>{e.category}</Pill></td>
                    <td style={tdStyle}>{e.description || "—"}</td>
                    <td style={{ ...tdStyle, textAlign: "right", fontWeight: 700 }}>{money(e.amount)}</td>
                    <td style={tdStyle}>{payLabel(e.paymentMethod)}</td>
                    <td style={{ ...tdStyle, fontFamily: "monospace", fontSize: 11.5 }}>{e.voucherNo || "—"}</td>
                    <td style={tdStyle}>{canDelete && <button title="Delete" onClick={() => removeExpense(e)} style={{ background: "none", border: "none", cursor: "pointer", color: T.plum, opacity: 0.6 }}><Trash2 size={14} /></button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > limit && <div style={{ padding: 12, textAlign: "center", borderTop: `1px solid ${T.line}` }}><Btn variant="ghost" onClick={() => setLimit(limit + 50)}>Show more ({rows.length - limit} left)</Btn></div>}
      </Card>

      {modal && (
        <Modal title="Add expense" onClose={() => setModal(false)}>
          <div style={{ background: "#EFF6FF", color: "#1E40AF", borderRadius: 8, padding: 10, fontSize: 12.5, marginBottom: 14 }}>Buying ingredients, cigarettes, drinks or other stock? Log it under <strong>Purchase</strong>, not here, or the money is counted twice.</div>
          <Field label="Category"><select style={inputStyle} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{EXP_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Description"><input style={inputStyle} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          <Field label="Amount (Rs)"><input type="number" min="0" style={inputStyle} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
          <Field label="Paid via" hint={`Recorded on business day ${bizDate}`}><select style={inputStyle} value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}>{PAYMENT_METHODS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></Field>
          <Btn variant="primary" onClick={addExpense} style={{ width: "100%", justifyContent: "center" }}>Add expense</Btn>
        </Modal>
      )}
      {depositModal && (
        <Modal title="Log cash deposit" onClose={() => setDepositModal(false)}>
          <div style={{ fontSize: 12.5, color: T.plum, marginBottom: 14 }}>Cash you took from the till and deposited in the cafe's bank account. It moves from Physical Cash to Bank. Recorded on {bizDate}.</div>
          <Field label="Amount deposited (Rs)"><input autoFocus type="number" min="0" style={inputStyle} value={depositAmount} onChange={(e) => setDepositAmount(e.target.value)} /></Field>
          <Field label="Notes"><input style={inputStyle} value={depositNotes} onChange={(e) => setDepositNotes(e.target.value)} placeholder="Optional: bank branch, slip number" /></Field>
          <Btn variant="primary" onClick={addDeposit} style={{ width: "100%", justifyContent: "center" }}>Log deposit</Btn>
        </Modal>
      )}
      {detail && (
        <Modal title={detailTitle} onClose={() => setDetail(null)} width={760}>
          <div style={{ maxHeight: "60vh", overflow: "auto" }}>
            {detailRows.length === 0 ? <Empty text="No records found." /> : (
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={thStyle}>Date</th><th style={thStyle}>Description</th><th style={thStyle}>Type / method</th><th style={{ ...thStyle, textAlign: "right" }}>Amount</th></tr></thead>
                <tbody>{detailRows.slice().reverse().slice(0, 300).map((r) => <tr key={r.id}><td style={tdStyle}>{r.date || "—"}</td><td style={tdStyle}>{r.description}</td><td style={tdStyle}>{r.meta}</td><td style={{ ...tdStyle, textAlign: "right", fontWeight: 600, color: r.amount < 0 ? T.red : T.dusk }}>{money(r.amount)}</td></tr>)}</tbody>
              </table>
            )}
          </div>
        </Modal>
      )}
      {ledgerOpen && <Ledger onClose={() => setLedgerOpen(false)} defaultDate={bizDate} orders={orders} expenses={expenses} purchases={purchases} cashDeposits={cashDeposits} creditTransactions={creditTransactions} transfers={transferRows} openings={openingRows} />}
      {dayBookOpen && <DayBook onClose={() => setDayBookOpen(false)} defaultDate={bizDate} orders={orders} expenses={expenses} purchases={purchases} cashDeposits={cashDeposits} creditTransactions={creditTransactions} transfers={transferRows} openings={openingRows} />}
      {pnlModal && (() => {
        const r = makePnl();
        return (
          <Modal title="Profit & Loss report" onClose={() => setPnlModal(false)} width={720}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 14 }}>
              <Field label="From"><input type="date" style={inputStyle} value={pnlFrom} onChange={(e) => setPnlFrom(e.target.value)} /></Field>
              <Field label="To"><input type="date" style={inputStyle} value={pnlTo} onChange={(e) => setPnlTo(e.target.value)} /></Field>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <Card style={{ padding: 14 }}><div style={{ color: T.plum, fontSize: 11 }}>INCOME</div><div style={{ fontSize: 21, fontWeight: 700, color: "#15803D" }}>{money(r.income)}</div><div style={{ fontSize: 12, marginTop: 4 }}>Food &amp; beverage sales</div></Card>
              <Card style={{ padding: 14 }}><div style={{ color: T.plum, fontSize: 11 }}>COST OF GOODS</div><div style={{ fontSize: 21, fontWeight: 700, color: T.red }}>{money(r.cogs)}</div><div style={{ fontSize: 12, marginTop: 4 }}>{r.hasRecipeCogs ? "Ingredients actually used in paid orders" : "Stock purchase cost. Add recipes for exact cost"}</div></Card>
            </div>
            <div style={{ marginTop: 14, padding: 14, background: T.cream, borderRadius: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}><span>Gross profit</span><strong>{money(r.gross)}</strong></div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}><span>Operating expenses</span><strong style={{ color: T.red }}>{money(r.operating)}</strong></div>
              <div style={{ borderTop: `2px solid ${T.dusk}`, paddingTop: 10, display: "flex", justifyContent: "space-between", fontSize: 17 }}><strong>NET {r.net >= 0 ? "PROFIT" : "LOSS"}</strong><strong style={{ color: r.net >= 0 ? "#15803D" : T.red }}>{money(Math.abs(r.net))}</strong></div>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
              <Btn variant="ghost" onClick={printPnl}><Printer size={15} /> Print / save PDF</Btn>
              <Btn variant="primary" onClick={() => setPnlModal(false)}>Close</Btn>
            </div>
          </Modal>
        );
      })()}
    </div>
  );
}
