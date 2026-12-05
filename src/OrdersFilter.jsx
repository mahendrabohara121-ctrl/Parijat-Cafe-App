import React, { useMemo, useState } from "react";
import { T, Stat, inputStyle, money, localDate } from "./ui";
import { useDateFilter, FilterBar } from "./DateFilter";

const PAY = { cash: "Cash", fonepay: "FonePay", esewa: "eSewa", khalti: "Khalti", card: "Card", bank: "Bank Transfer", credit: "Credit" };
const isOpen = (o) => !["paid", "cancelled"].includes(o.status);
// paid and voided-after-payment bills belong to the day they were paid; everything else to the day it was placed
const orderDay = (o) => localDate(new Date(o.status === "paid" || o.cancelledFromPaid ? o.paidAt || o.createdAt : o.createdAt));

// Wraps the existing Order & KOT screen: it keeps working exactly as before, but only receives the orders that match the filters.
// Open (unpaid) orders are ALWAYS shown, whatever the dates, so a running table can never be hidden.
export function withOrderFilter(Comp) {
  return function OrdersWithFilter(props) {
    const orders = props.orders || [];
    const f = useDateFilter((props.businessDay && props.businessDay.date) || localDate());
    const [search, setSearch] = useState("");
    const [status, setStatus] = useState("all");
    const [pay, setPay] = useState("all");
    const q = search.trim().toLowerCase();

    const filtered = useMemo(
      () => orders.filter((o) => {
        if (!isOpen(o) && !f.inRange(orderDay(o))) return false;
        if (status === "open" ? !isOpen(o) : status !== "all" && o.status !== status) return false;
        if (pay !== "all" && (o.paymentMethod || "cash") !== pay) return false;
        if (q && !`${o.tableName} ${o.customerName || ""} ${(o.items || []).map((i) => i.name).join(" ")} ${String(o.id).slice(0, 6)}`.toLowerCase().includes(q)) return false;
        return true;
      }),
      [orders, f.range.from, f.range.to, status, pay, q] // eslint-disable-line react-hooks/exhaustive-deps
    );

    const paid = filtered.filter((o) => o.status === "paid");
    const net = paid.reduce((s, o) => s + Number(o.total || 0), 0);
    const voided = filtered.filter((o) => o.status === "cancelled" && o.cancelledFromPaid).length;

    return (
      <div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 14, marginBottom: 16 }}>
          <Stat label="Paid bills" value={paid.length} />
          <Stat label="Net sales" value={money(net)} color="#15803D" />
          <Stat label="Average bill" value={money(paid.length ? net / paid.length : 0)} />
          <Stat label="Voided after payment" value={voided} color={voided ? T.red : T.dusk} />
        </div>
        <FilterBar f={f} shown={filtered.length} total={orders.length}>
          <input style={{ ...inputStyle, width: 230 }} placeholder="Search table, customer, item…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select style={{ ...inputStyle, width: 150 }} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">All statuses</option><option value="open">Open (unpaid)</option><option value="paid">Paid</option><option value="cancelled">Cancelled / voided</option>
          </select>
          <select style={{ ...inputStyle, width: 160 }} value={pay} onChange={(e) => setPay(e.target.value)}>
            <option value="all">All payment types</option>{Object.entries(PAY).map(([id, l]) => <option key={id} value={id}>{l}</option>)}
          </select>
          <span style={{ fontSize: 12, color: T.plum, alignSelf: "center" }}>Open orders are always shown.</span>
        </FilterBar>
        <Comp {...props} orders={filtered} />
      </div>
    );
  };
}
