import React, { useEffect, useMemo, useState } from "react";
import { TrendingUp, TrendingDown, ClipboardList, LayoutGrid, AlertTriangle, Users, Wallet, ShoppingCart, CreditCard, ChefHat, Plus } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";
import { T, Card, Pill, Empty, money, fq, localDate, shiftDate } from "./ui";
import { supabase } from "./supabaseClient";

// The sidebar decides which page is open, so cards "click" the matching sidebar item.
const sidebarItems = () =>
  Array.from(document.querySelectorAll(".parijat-sidebar div")).filter(
    (d) => d.children.length === 1 && d.firstElementChild.tagName.toLowerCase() === "svg"
  );
const goTo = (label) => {
  const el = sidebarItems().find((d) => d.textContent.trim() === label);
  if (el) { el.click(); window.scrollTo({ top: 0 }); }
};

const day = (iso) => (iso ? localDate(new Date(iso)) : "");
const sum = (arr, f) => arr.reduce((s, x) => s + Number(f(x) || 0), 0);
const PAY = { cash: "Cash", fonepay: "FonePay", esewa: "eSewa", khalti: "Khalti", card: "Card", bank: "Bank", credit: "Credit" };

function StatCard({ label, value, sub, subTone, icon: Icon, go, nav }) {
  const clickable = go && nav.has(go);
  const [hover, setHover] = useState(false);
  return (
    <div
      role={clickable ? "button" : undefined} tabIndex={clickable ? 0 : undefined}
      onClick={clickable ? () => goTo(go) : undefined}
      onKeyDown={clickable ? (e) => { if (e.key === "Enter") goTo(go); } : undefined}
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      style={{
        background: "#fff", border: `1px solid ${clickable && hover ? T.gold : T.line}`, borderRadius: 12, padding: 18,
        cursor: clickable ? "pointer" : "default", transition: "all .15s",
        transform: clickable && hover ? "translateY(-2px)" : "none", boxShadow: clickable && hover ? "0 6px 16px rgba(20,33,61,0.08)" : "none",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <div style={{ fontSize: 12, color: T.plum, marginBottom: 6 }}>{label}</div>
          <div style={{ fontSize: 24, fontWeight: 700, color: T.dusk }}>{value}</div>
        </div>
        <div style={{ background: "#EEF4FF", borderRadius: 8, padding: 8 }}><Icon size={16} color={T.gold} /></div>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, fontSize: 11.5 }}>
        <span style={{ color: subTone === "good" ? "#15803D" : subTone === "bad" ? T.red : T.plum }}>{sub || "\u00A0"}</span>
        {clickable && <span style={{ color: T.gold, fontWeight: 600 }}>View →</span>}
      </div>
    </div>
  );
}

function Panel({ title, action, onAction, children }) {
  return (
    <Card style={{ padding: 18 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <h3 style={{ fontSize: 14.5, color: T.dusk, margin: 0 }}>{title}</h3>
        {action && <button onClick={onAction} style={{ background: "none", border: "none", color: T.gold, fontWeight: 600, fontSize: 12, cursor: "pointer" }}>{action} →</button>}
      </div>
      {children}
    </Card>
  );
}

export default function OverviewModule({ orders = [], tables = [], inventory = [], expenses = [], customers = [], businessDate }) {
  const refDate = businessDate || localDate();
  const [nav, setNav] = useState(new Set());
  const [extra, setExtra] = useState({ purchasesToday: 0, credit: 0 });

  useEffect(() => {
    const t = setTimeout(() => setNav(new Set(sidebarItems().map((d) => d.textContent.trim()))), 60);
    return () => clearTimeout(t);
  }, []);

  // two small numbers that App does not pass in: today's purchases and money owed on credit
  useEffect(() => {
    let off = false;
    const load = async () => {
      try {
        const [p, c] = await Promise.all([
          supabase.from("purchases").select("total_cost").eq("date", refDate),
          supabase.from("credit_transactions").select("type,amount"),
        ]);
        if (off) return;
        setExtra({
          purchasesToday: p.data ? sum(p.data, (r) => r.total_cost) : 0,
          credit: c.data ? c.data.reduce((s, r) => s + (r.type === "sale" ? Number(r.amount) : -Number(r.amount)), 0) : 0,
        });
      } catch (e) { /* keep the old numbers */ }
    };
    load();
    const timer = setInterval(load, 60000);
    return () => { off = true; clearInterval(timer); };
  }, [refDate]);

  const d = useMemo(() => {
    const paid = orders.filter((o) => o.status === "paid");
    const paidOn = (date) => paid.filter((o) => day(o.paidAt || o.createdAt) === date);
    const today = paidOn(refDate);
    const yesterday = paidOn(shiftDate(refDate, -1));
    const sales = sum(today, (o) => o.total);
    const ySales = sum(yesterday, (o) => o.total);
    const change = ySales > 0 ? Math.round(((sales - ySales) / ySales) * 100) : null;

    const byMethod = {};
    today.forEach((o) => { const k = o.paymentMethod || "cash"; byMethod[k] = (byMethod[k] || 0) + Number(o.total || 0); });
    const methods = Object.entries(byMethod).sort((a, b) => b[1] - a[1]);

    const hourly = {};
    today.forEach((o) => { const h = new Date(o.paidAt || o.createdAt).getHours(); hourly[h] = (hourly[h] || 0) + Number(o.total || 0); });
    const hs = Object.keys(hourly).map(Number);
    const lo = Math.min(7, ...(hs.length ? hs : [7])), hi = Math.max(21, ...(hs.length ? hs : [21]));
    const hourData = Array.from({ length: hi - lo + 1 }, (_, i) => ({ h: `${lo + i}:00`, total: hourly[lo + i] || 0 }));

    const week = Array.from({ length: 7 }, (_, i) => {
      const date = shiftDate(refDate, i - 6);
      return { date: date.slice(5), total: sum(paidOn(date), (o) => o.total) };
    });
    const weekOrders = [];
    for (let i = 0; i < 7; i++) weekOrders.push(...paidOn(shiftDate(refDate, -i)));
    const itemMap = {};
    weekOrders.forEach((o) => o.items.forEach((it) => { itemMap[it.name] = (itemMap[it.name] || 0) + it.qty; }));
    const topItems = Object.entries(itemMap).sort((a, b) => b[1] - a[1]).slice(0, 6);

    const active = orders.filter((o) => !["paid", "cancelled"].includes(o.status));
    const late = active.filter((o) => Date.now() - new Date(o.createdAt).getTime() > 45 * 60000);
    const voided = orders.filter((o) => o.status === "cancelled" && o.cancelledFromPaid && day(o.paidAt || o.createdAt) === refDate);
    const discounts = sum(today, (o) => o.discount);

    const low = inventory.filter((i) => Number(i.stock) <= Number(i.reorder)).sort((a, b) => Number(a.stock) - Number(b.stock));
    const negative = inventory.filter((i) => Number(i.stock) < 0);
    const exp = sum(expenses.filter((e) => e.date === refDate), (e) => e.amount);
    return { today, sales, ySales, change, methods, hourData, week, topItems, active, late, voided, discounts, low, negative, exp };
  }, [orders, inventory, expenses, refDate]);

  const occupied = tables.filter((t) => t.status === "occupied").length;
  const bills = d.today.length;
  const moneyOut = d.exp + extra.purchasesToday;

  const alerts = [];
  if (d.late.length) alerts.push({ tone: "warn", text: `${d.late.length} order${d.late.length > 1 ? "s" : ""} open for more than 45 minutes`, go: "Order & KOT" });
  if (d.voided.length) alerts.push({ tone: "bad", text: `${d.voided.length} bill${d.voided.length > 1 ? "s" : ""} voided after payment today (${money(sum(d.voided, (o) => o.total))})`, go: "Order & KOT" });
  if (d.negative.length) alerts.push({ tone: "bad", text: `${d.negative.length} item${d.negative.length > 1 ? "s have" : " has"} negative stock: check counts`, go: "Inventory & Waste" });
  if (d.low.length) alerts.push({ tone: "warn", text: `${d.low.length} item${d.low.length > 1 ? "s" : ""} need reordering`, go: "Inventory & Waste" });
  if (d.discounts > 0) alerts.push({ tone: "neutral", text: `Discounts given today: ${money(d.discounts)}`, go: "Order & KOT" });
  if (extra.credit > 0) alerts.push({ tone: "neutral", text: `Customers owe you ${money(extra.credit)} on credit`, go: "Credit Book" });

  const toneFor = { placed: "warn", preparing: "gold", ready: "good", served: "neutral", paid: "good", cancelled: "bad" };
  const recent = orders.slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 6);
  const chartTick = { fontSize: 11, fill: T.plum };

  const quick = [["New Order", "Order & KOT", Plus], ["Kitchen", "Kitchen Display", ChefHat], ["Log Purchase", "Purchase", ShoppingCart], ["Add Expense", "Accounting", Wallet]];

  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
        {quick.filter(([, label]) => nav.has(label)).map(([text, label, Icon]) => (
          <button key={text} onClick={() => goTo(label)} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 8, border: `1px solid ${T.line}`, background: "#fff", color: T.dusk, fontWeight: 600, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>
            <Icon size={14} color={T.gold} /> {text}
          </button>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 14, marginBottom: 18 }}>
        <StatCard nav={nav} go="Sales Report" icon={TrendingUp} label="Today's Sales" value={money(d.sales)}
          sub={d.change == null ? `${bills} bill${bills !== 1 ? "s" : ""}` : `${d.change >= 0 ? "▲" : "▼"} ${Math.abs(d.change)}% vs yesterday`} subTone={d.change == null ? "" : d.change >= 0 ? "good" : "bad"} />
        <StatCard nav={nav} go="Sales Report" icon={ClipboardList} label="Bills Today" value={bills} sub={bills ? `Average ${money(d.sales / bills)}` : "No bills yet"} />
        <StatCard nav={nav} go="Order & KOT" icon={ClipboardList} label="Active Orders" value={d.active.length} sub={d.late.length ? `${d.late.length} waiting too long` : "All on time"} subTone={d.late.length ? "bad" : "good"} />
        <StatCard nav={nav} go="Table & Space" icon={LayoutGrid} label="Tables Occupied" value={`${occupied}/${tables.length}`} sub={tables.length ? `${tables.length - occupied} free` : ""} />
        <StatCard nav={nav} go="Accounting" icon={TrendingDown} label="Money Out Today" value={money(moneyOut)} sub={`Expenses ${money(d.exp)} · Purchases ${money(extra.purchasesToday)}`} />
        <StatCard nav={nav} go="Accounting" icon={Wallet} label="Sales − Money Out" value={money(d.sales - moneyOut)} sub="Before cost of ingredients" subTone={d.sales - moneyOut >= 0 ? "good" : "bad"} />
        <StatCard nav={nav} go="Inventory & Waste" icon={AlertTriangle} label="Low Stock Items" value={d.low.length} sub={d.low.length ? "Tap to see which" : "Stock looks healthy"} subTone={d.low.length ? "bad" : "good"} />
        <StatCard nav={nav} go="Credit Book" icon={CreditCard} label="Credit Outstanding" value={money(extra.credit)} sub={extra.credit > 0 ? "Owed by customers" : "Nothing owed"} />
        <StatCard nav={nav} go="CRM" icon={Users} label="Customers" value={customers.length} />
      </div>

      {alerts.length > 0 && (
        <Panel title="Needs your attention">
          <div style={{ display: "grid", gap: 8 }}>
            {alerts.map((a, i) => (
              <div key={i} onClick={nav.has(a.go) ? () => goTo(a.go) : undefined} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "9px 12px", borderRadius: 8, background: a.tone === "bad" ? "#FEF2F2" : a.tone === "warn" ? "#FFFBEB" : T.cream, cursor: nav.has(a.go) ? "pointer" : "default", fontSize: 13 }}>
                <span style={{ color: a.tone === "bad" ? "#991B1B" : a.tone === "warn" ? "#92400E" : T.dusk }}>{a.text}</span>
                {nav.has(a.go) && <span style={{ color: T.gold, fontWeight: 600, fontSize: 12, whiteSpace: "nowrap" }}>Open →</span>}
              </div>
            ))}
          </div>
        </Panel>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16, margin: "16px 0" }}>
        <Panel title="Sales by hour (today)">
          {d.sales === 0 ? <Empty text="No sales yet today." /> : (
            <ResponsiveContainer width="100%" height={210}>
              <BarChart data={d.hourData}><CartesianGrid stroke={T.line} vertical={false} /><XAxis dataKey="h" tick={chartTick} interval={1} /><YAxis tick={chartTick} width={44} /><Tooltip formatter={(v) => money(v)} /><Bar dataKey="total" fill={T.gold} radius={[4, 4, 0, 0]} /></BarChart>
            </ResponsiveContainer>
          )}
        </Panel>
        <Panel title="Last 7 days" action="Full report" onAction={() => goTo("Sales Report")}>
          <ResponsiveContainer width="100%" height={210}>
            <BarChart data={d.week}><CartesianGrid stroke={T.line} vertical={false} /><XAxis dataKey="date" tick={chartTick} /><YAxis tick={chartTick} width={44} /><Tooltip formatter={(v) => money(v)} /><Bar dataKey="total" fill={T.dusk} radius={[4, 4, 0, 0]} /></BarChart>
          </ResponsiveContainer>
        </Panel>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16, marginBottom: 16 }}>
        <Panel title="How customers paid today">
          {d.methods.length === 0 ? <Empty text="No payments yet." /> : d.methods.map(([m, amt]) => (
            <div key={m} style={{ marginBottom: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 4 }}><span>{PAY[m] || m}</span><strong>{money(amt)}</strong></div>
              <div style={{ height: 6, background: T.cream, borderRadius: 4 }}><div style={{ height: 6, borderRadius: 4, background: T.gold, width: `${Math.max(3, (amt / d.sales) * 100)}%` }} /></div>
            </div>
          ))}
        </Panel>
        <Panel title="Best sellers (7 days)">
          {d.topItems.length === 0 ? <Empty text="No sales in the last 7 days." /> : d.topItems.map(([name, qty], i) => (
            <div key={name} style={{ display: "flex", justifyContent: "space-between", padding: "7px 0", borderTop: i ? `1px solid ${T.line}` : "none", fontSize: 13 }}><span>{i + 1}. {name}</span><strong>{qty} sold</strong></div>
          ))}
        </Panel>
        <Panel title="Running low" action="Inventory" onAction={() => goTo("Inventory & Waste")}>
          {d.low.length === 0 ? <Empty text="Nothing is running low." /> : d.low.slice(0, 6).map((i, k) => (
            <div key={i.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "7px 0", borderTop: k ? `1px solid ${T.line}` : "none", fontSize: 13 }}>
              <span>{i.name}</span>{Number(i.stock) <= 0 ? <Pill tone="bad">Out of stock</Pill> : <span style={{ color: T.red, fontWeight: 600 }}>{fq(i.stock)} {i.unit}</span>}
            </div>
          ))}
        </Panel>
      </div>

      <Panel title="Recent orders" action="All orders" onAction={() => goTo("Order & KOT")}>
        {recent.length === 0 ? <Empty text="No orders yet. Start from Order & KOT." /> : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead><tr style={{ textAlign: "left", color: T.plum, fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5 }}><th style={{ padding: "6px 8px" }}>Order</th><th>Table</th><th>Items</th><th>Time</th><th style={{ textAlign: "right" }}>Total</th><th style={{ textAlign: "right", paddingRight: 8 }}>Status</th></tr></thead>
              <tbody>
                {recent.map((o) => (
                  <tr key={o.id} onClick={() => goTo("Order & KOT")} style={{ borderTop: `1px solid ${T.line}`, cursor: nav.has("Order & KOT") ? "pointer" : "default" }}>
                    <td style={{ padding: "9px 8px", fontFamily: "monospace" }}>#{o.id.slice(0, 5)}</td>
                    <td>{o.tableName}</td>
                    <td>{o.items.reduce((s, i) => s + i.qty, 0)}</td>
                    <td style={{ color: T.plum }}>{new Date(o.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td>
                    <td style={{ textAlign: "right", fontWeight: 600 }}>{money(o.total)}</td>
                    <td style={{ textAlign: "right", paddingRight: 8 }}><Pill tone={toneFor[o.status]}>{o.status}</Pill></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
