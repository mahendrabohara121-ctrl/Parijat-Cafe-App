import React from "react";
import { X } from "lucide-react";

export const T = {
  dusk: "#14213D", plum: "#6B7280", gold: "#2F6FED", cream: "#F6F8FB", sage: "#1FAA59",
  line: "#E6E9F0", red: "#E5484D", soft: "#F8FAFC",
};

// Money never shows more than 2 decimals
export const money = (n) =>
  "Rs " + Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const fq = (n) => Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 3 });

export const uid = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
      });

// LOCAL date (YYYY-MM-DD). toISOString() uses UTC, which is the wrong day in Nepal before 5:45 AM.
export const localDate = (d = new Date()) => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
};
export const shiftDate = (s, days) => {
  const d = new Date(s + "T12:00:00");
  d.setDate(d.getDate() + days);
  return localDate(d);
};

export const inputStyle = {
  width: "100%", padding: "9px 11px", border: `1px solid ${T.line}`, borderRadius: 8,
  fontSize: 13.5, fontFamily: "inherit", background: "#fff", boxSizing: "border-box",
};
export const thStyle = {
  padding: "11px 14px", fontSize: 11, fontWeight: 600, textTransform: "uppercase",
  letterSpacing: 0.5, color: T.plum, textAlign: "left", background: T.soft, whiteSpace: "nowrap",
};
export const tdStyle = { padding: "11px 14px", fontSize: 13, borderTop: `1px solid ${T.line}`, verticalAlign: "middle" };

export function Pill({ children, tone = "neutral" }) {
  const tones = {
    neutral: ["#F1F5F9", "#334155"], good: ["#DCFCE7", "#15803D"], warn: ["#FEF3C7", "#B45309"],
    bad: ["#FEE2E2", "#B91C1C"], gold: ["#DBEAFE", "#1D4ED8"],
  };
  const [bg, color] = tones[tone] || tones.neutral;
  return <span style={{ background: bg, color, fontSize: 11, fontWeight: 600, padding: "3px 9px", borderRadius: 20, whiteSpace: "nowrap" }}>{children}</span>;
}

export function Card({ children, style }) {
  return <div style={{ background: "#fff", border: `1px solid ${T.line}`, borderRadius: 12, ...style }}>{children}</div>;
}

export function Btn({ children, onClick, variant = "primary", style, disabled, type = "button" }) {
  const base = { padding: "9px 16px", borderRadius: 8, fontSize: 13.5, fontWeight: 600, cursor: disabled ? "not-allowed" : "pointer", border: "none", display: "inline-flex", alignItems: "center", gap: 6, opacity: disabled ? 0.5 : 1, fontFamily: "inherit" };
  const v = {
    primary: { background: T.dusk, color: "#fff" },
    gold: { background: T.gold, color: "#fff" },
    ghost: { background: "#fff", color: T.dusk, border: `1px solid ${T.line}` },
    danger: { background: "#FEE2E2", color: T.red },
  };
  return <button type={type} disabled={disabled} onClick={onClick} style={{ ...base, ...v[variant], ...style }}>{children}</button>;
}

export function Modal({ title, onClose, children, width = 460 }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(20,33,61,0.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "#fff", borderRadius: 14, width, maxWidth: "100%", maxHeight: "88vh", overflowY: "auto", padding: 24 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
          <h3 style={{ fontSize: 17, fontWeight: 700, color: T.dusk, margin: 0 }}>{title}</h3>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", color: T.plum }}><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: T.plum, marginBottom: 6 }}>{label}</label>
      {children}
      {hint && <div style={{ fontSize: 11.5, color: T.plum, opacity: 0.8, marginTop: 4 }}>{hint}</div>}
    </div>
  );
}

export const Empty = ({ text }) => <div style={{ padding: "30px 0", textAlign: "center", color: T.plum, opacity: 0.7, fontSize: 13.5 }}>{text}</div>;

export function Stat({ label, value, color = T.dusk, sub }) {
  return (
    <Card style={{ padding: 16 }}>
      <div style={{ fontSize: 12, color: T.plum }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color, marginTop: 2 }}>{value}</div>
      {sub && <div style={{ fontSize: 11.5, color: T.plum, marginTop: 2 }}>{sub}</div>}
    </Card>
  );
}

// ---- duplicate-name detection (ignores case, spaces, symbols, and catches small typos) ----
export const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const lev = (a, b) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
};
export const isSimilar = (a, b) => {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [sh, lo] = x.length <= y.length ? [x, y] : [y, x];
  if (sh.length >= 4 && lo.includes(sh)) return true;
  return sh.length >= 5 && lev(x, y) <= 2;
};
export const findSimilar = (name, items) => (String(name || "").trim().length >= 3 ? items.filter((i) => isSimilar(name, i.name)) : []);
