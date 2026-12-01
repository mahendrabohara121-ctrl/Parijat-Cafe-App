import React, { useMemo, useState } from "react";
import { T, inputStyle, shiftDate } from "./ui";

const PRESETS = [["today", "Today"], ["yesterday", "Yesterday"], ["week", "Last 7 days"], ["month", "This month"], ["all", "All time"], ["custom", "Custom"]];

// Default view = the business day currently selected at the top. Everything else is one click away.
export function useDateFilter(baseDate, initial = "today") {
  const [preset, setPreset] = useState(initial);
  const [cFrom, setCFrom] = useState(baseDate);
  const [cTo, setCTo] = useState(baseDate);

  const range = useMemo(() => {
    if (preset === "today") return { from: baseDate, to: baseDate };
    if (preset === "yesterday") { const y = shiftDate(baseDate, -1); return { from: y, to: y }; }
    if (preset === "week") return { from: shiftDate(baseDate, -6), to: baseDate };
    if (preset === "month") return { from: baseDate.slice(0, 8) + "01", to: baseDate };
    if (preset === "all") return { from: "", to: "" };
    const a = cFrom || cTo, b = cTo || cFrom;
    return a <= b ? { from: a, to: b } : { from: b, to: a };
  }, [preset, baseDate, cFrom, cTo]);

  const inRange = (value) => {
    const s = String(value || "").slice(0, 10);
    return (!range.from || s >= range.from) && (!range.to || s <= range.to);
  };
  const label = preset === "all" ? "All dates" : range.from === range.to ? range.from : `${range.from} to ${range.to}`;
  return { preset, setPreset, range, inRange, label, cFrom, cTo, setCFrom, setCTo };
}

export function FilterBar({ f, children, shown, total }) {
  const chip = (active) => ({
    padding: "6px 13px", borderRadius: 20, fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
    border: `1px solid ${active ? T.dusk : T.line}`, background: active ? T.dusk : "#fff", color: active ? "#fff" : T.dusk,
  });
  return (
    <div style={{ background: "#fff", border: `1px solid ${T.line}`, borderRadius: 12, padding: 14, marginBottom: 16 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        {PRESETS.map(([id, name]) => <button key={id} style={chip(f.preset === id)} onClick={() => f.setPreset(id)}>{name}</button>)}
        {f.preset === "custom" && (
          <div style={{ display: "flex", gap: 6, alignItems: "center", marginLeft: 6 }}>
            <input type="date" style={{ ...inputStyle, width: 150 }} value={f.cFrom} onChange={(e) => f.setCFrom(e.target.value)} />
            <span style={{ fontSize: 12, color: T.plum }}>to</span>
            <input type="date" style={{ ...inputStyle, width: 150 }} value={f.cTo} onChange={(e) => f.setCTo(e.target.value)} />
          </div>
        )}
      </div>
      {children && <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>{children}</div>}
      <div style={{ fontSize: 12, color: T.plum, marginTop: 10 }}>
        Showing <strong>{f.label}</strong>{shown != null ? ` · ${shown}${total != null ? ` of ${total}` : ""} entries` : ""}
      </div>
    </div>
  );
}
