import React, { useMemo, useState } from "react";
import { Download } from "lucide-react";
import * as XLSX from "xlsx";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, PieChart, Pie, Cell } from "recharts";
import { T, Card, Btn, Empty, Stat, inputStyle, thStyle, tdStyle, money, fq, localDate, shiftDate } from "./ui";
import { useDateFilter, FilterBar } from "./DateFilter";

const PAY = { cash: "Cash", fonepay: "FonePay", esewa: "eSewa", khalti: "Khalti", card: "Card", bank: "Bank Transfer", credit: "Credit" };
const COLORS = [T.gold, T.dusk, T.sage, "#B8ADD1", T.red, "#F59E0B"];
const sum = (arr, f) => arr.reduce((s, x) => s + Number(f(x) || 0), 0);
const dayOf = (o) => localDate(new Date(o.paidAt || o.createdAt));
const daysBetween = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 86400000) + 1;

function Panel({ title, children }) {
  return <Card style={{ padding: 18 }}><h3 style={{ fontSize: 14.5, color: T.dusk, margin: "0 0 12px" }}>{title}</h3>{children}</Card>;
}

export default function SalesReportModule({ orders = [], menu = [] }) {
  const f = useDateFilter(localDate(), "week");
  const [pay, setPay] = useState("all");
  const tick = { fontSize: 11, fill: T.plum };

  const paidAll = useMemo(() => orders.filter((o) => o.status === "paid"), [orders]);
  const matches = (o) => pay === "all" || (o.paymentMethod || "cash") === pay;
  const rows = useMemo(() => paidAll.filter((o) => f.inRange(dayOf(o)) && matches(o)), [paidAll, f.range.from, f.range.to, pay]); // eslint-disable-line react-hooks/exhaustive-deps
  const voided = useMemo(() => orders.filter((o) => o.status === "cancelled" && o.cancelledFromPaid && f.inRange(dayOf(o))), [orders, f.range.from, f.range.to]); // eslint-disable-line react-hooks/exhaustive-deps

  const d = useMemo(() => {
    const net = sum(rows, (o) => o.total);
    const gross = sum(rows, (o) => (o.subtotal != null ? o.subtotal : o.total));
    const discount = sum(rows, (o) => o.discount);

    // compare with the previous period of the same length
    let change = null;
    if (f.preset !== "all" && f.range.from && f.range.to) {
      const n = daysBetween(f.range.from, f.range.to);
      const pFrom = shiftDate(f.range.from, -n), pTo = shiftDate(f.range.from, -1);
      const prev = sum(paidAll.filter((o) => { const x = dayOf(o); return x >= pFrom && x <= pTo && matches(o); }), (o) => o.total);
      if (prev > 0) change = Math.round(((net - prev) / prev) * 100);
    }

    // sales over time: by hour for one day, by day normally, by month for very long ranges
    const first = f.range.from || (rows.length ? rows.map(dayOf).sort()[0] : localDate());
    const last = f.range.to || localDate();
    const span = daysBetween(first, last);
    let series = [], seriesTitle = "Sales by day";
    if (span <= 1) {
      const h = {}; rows.forEach((o) => { const x = new Date(o.paidAt || o.createdAt).getHours(); h[x] = (h[x] || 0) + Number(o.total || 0); });
      series = Array.from({ length: 17 }, (_, i) => ({ label: `${i + 6}:00`, total: h[i + 6] || 0 })); seriesTitle = "Sales by hour";
    } else if (span <= 92) {
      const m = {}; rows.forEach((o) => { const x = dayOf(o); m[x] = (m[x] || 0) + Number(o.total || 0); });
      for (let i = 0; i < span; i++) { const x = shiftDate(first, i); series.push({ label: x.slice(5), total: m[x] || 0 }); }
    } else {
      const m = {}; rows.forEach((o) => { const x = dayOf(o).slice(0, 7); m[x] = (m[x] || 0) + Number(o.total || 0); });
      series = Object.keys(m).sort().map((k) => ({ label: k, total: m[k] })); seriesTitle = "Sales by month";
    }

    const hourly = {}; rows.forEach((o) => { const x = new Date(o.paidAt || o.createdAt).getHours(); hourly[x] = (hourly[x] || 0) + Number(o.total || 0); });
    const hourData = Array.from({ length: 17 }, (_, i) => ({ label: `${i + 6}:00`, total: hourly[i + 6] || 0 }));

    const items = {}, cats = {};
    rows.forEach((o) => (o.items || []).forEach((it) => {
      const rev = it.qty * it.price;
      items[it.name] = items[it.name] || { name: it.name, qty: 0, revenue: 0 };
      items[it.name].qty += it.qty; items[it.name].revenue += rev;
      const c = (menu.find((m) => m.id === it.menuId) || {}).category || "Other";
      cats[c] = (cats[c] || 0) + rev;
    }));
    const methods = {}; rows.forEach((o) => { const k = o.paymentMethod || "cash"; methods[k] = (methods[k] || 0) + Number(o.total || 0); });
    return {
      net, gross, discount, change, series, seriesTitle, hourData,
      topItems: Object.values(items).sort((a, b) => b.revenue - a.revenue).slice(0, 10),
      catData: Object.entries(cats).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
      methodData: Object.entries(methods).sort((a, b) => b[1] - a[1]),
    };
  }, [rows, paidAll, menu, f.preset, f.range.from, f.range.to, pay]); // eslint-disable-line react-hooks/exhaustive-deps

  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.map((o) => ({
      Date: dayOf(o), Time: new Date(o.paidAt || o.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), Table: o.tableName, Source: o.source,
      Items: (o.items || []).map((it) => `${it.qty}x ${it.name}`).join(", "), "Payment": PAY[o.paymentMethod] || o.paymentMethod || "",
      "Subtotal (Rs)": o.subtotal != null ? o.subtotal : o.total, "Discount (Rs)": o.discount || 0, "Total (Rs)": o.total,
    }))), "Orders");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.topItems.map((i) => ({ Item: i.name, "Qty sold": i.qty, "Revenue (Rs)": i.revenue }))), "Top items");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.catData.map((c) => ({ Category: c.name, "Revenue (Rs)": c.value }))), "Categories");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.series.map((s) => ({ Period: s.label, "Sales (Rs)": s.total }))), "Over time");
    XLSX.writeFile(wb, `parijat-cafe-sales-${f.preset === "all" ? "all" : f.range.from + (f.range.to !== f.range.from ? "_to_" + f.range.to : "")}.xlsx`);
  };

  return (
    <div>
      <FilterBar f={f} shown={rows.length} total={paidAll.length}>
        <select style={{ ...inputStyle, width: 170 }} value={pay} onChange={(e) => setPay(e.target.value)}>
          <option value="all">All payment types</option>{Object.entries(PAY).map(([id, l]) => <option key={id} value={id}>{l}</option>)}
        </select>
        <div style={{ marginLeft: "auto" }}><Btn variant="ghost" onClick={exportExcel} disabled={!rows.length}><Download size={15} /> Export</Btn></div>
      </FilterBar>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 14, marginBottom: 16 }}>
        <Stat label="Net sales" value={money(d.net)} color="#15803D" sub={d.change == null ? "" : `${d.change >= 0 ? "▲" : "▼"} ${Math.abs(d.change)}% vs previous period`} />
        <Stat label="Bills" value={rows.length} sub={rows.length ? `Average ${money(d.net / rows.length)}` : ""} />
        <Stat label="Discounts given" value={money(d.discount)} sub={d.gross ? `${((d.discount / d.gross) * 100).toFixed(1)}% of ${money(d.gross)}` : ""} />
        <Stat label="Voided after payment" value={voided.length} color={voided.length ? T.red : T.dusk} sub={voided.length ? money(sum(voided, (o) => o.total)) : ""} />
      </div>

      {rows.length === 0 ? <Card style={{ padding: 30 }}><Empty text="No paid sales for this filter." /></Card> : (
        <div style={{ display: "grid", gap: 16 }}>
          <Panel title={d.seriesTitle}>
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={d.series}><CartesianGrid stroke={T.line} vertical={false} /><XAxis dataKey="label" tick={tick} interval="preserveStartEnd" /><YAxis tick={tick} width={50} /><Tooltip formatter={(v) => money(v)} /><Bar dataKey="total" fill={T.gold} radius={[4, 4, 0, 0]} /></BarChart>
            </ResponsiveContainer>
          </Panel>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(340px,1fr))", gap: 16 }}>
            <Panel title="Top selling items">
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={thStyle}>Item</th><th style={{ ...thStyle, textAlign: "right" }}>Sold</th><th style={{ ...thStyle, textAlign: "right" }}>Revenue</th></tr></thead>
                <tbody>{d.topItems.map((i) => <tr key={i.name}><td style={tdStyle}>{i.name}</td><td style={{ ...tdStyle, textAlign: "right" }}>{fq(i.qty)}</td><td style={{ ...tdStyle, textAlign: "right", fontWeight: 600 }}>{money(i.revenue)}</td></tr>)}</tbody>
              </table>
            </Panel>
            <Panel title="Revenue by category">
              <ResponsiveContainer width="100%" height={250}>
                <PieChart><Pie data={d.catData} dataKey="value" nameKey="name" outerRadius={85} label={(e) => e.name}>{d.catData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip formatter={(v) => money(v)} /></PieChart>
              </ResponsiveContainer>
            </Panel>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(340px,1fr))", gap: 16 }}>
            <Panel title="Busiest hours">
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={d.hourData}><CartesianGrid stroke={T.line} vertical={false} /><XAxis dataKey="label" tick={tick} interval={1} /><YAxis tick={tick} width={50} /><Tooltip formatter={(v) => money(v)} /><Bar dataKey="total" fill={T.dusk} radius={[4, 4, 0, 0]} /></BarChart>
              </ResponsiveContainer>
            </Panel>
            <Panel title="How customers paid">
              {d.methodData.map(([m, amt]) => (
                <div key={m} style={{ marginBottom: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 4 }}><span>{PAY[m] || m}</span><strong>{money(amt)}</strong></div>
                  <div style={{ height: 6, background: T.cream, borderRadius: 4 }}><div style={{ height: 6, borderRadius: 4, background: T.gold, width: `${Math.max(3, (amt / d.net) * 100)}%` }} /></div>
                </div>
              ))}
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
