import React, { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2, Download, Package } from "lucide-react";
import * as XLSX from "xlsx";
import { T, Card, Btn, Pill, Modal, Field, Empty, Stat, inputStyle, thStyle, tdStyle, money, fq, uid, norm, isSimilar, findSimilar } from "./ui";
import { useDateFilter, FilterBar } from "./DateFilter";
import { usePacks } from "./packs";
import { supabase } from "./supabaseClient";
import { call } from "./secureData";

const MOVE_LABEL = { sale_cogs: ["Sold", "neutral"], void_reversal: ["Void restored", "good"], purchase: ["Purchase", "good"], waste: ["Waste", "bad"], adjustment: ["Adjustment", "warn"] };
const UNITS = ["pcs", "kg", "g", "L", "ml", "box", "pack"];

export default function InventoryModule({ inventory, setInventory, waste, setWaste, businessDay }) {
  const bizDate = businessDay.date;
  const [tab, setTab] = useState("stock");
  const { packs, ready, savePack } = usePacks();
  const f = useDateFilter(bizDate);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [moveType, setMoveType] = useState("all");

  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({ name: "", unit: "pcs", stock: "", reorder: "", packSize: "", packLabel: "pack" });
  const [wasteOpen, setWasteOpen] = useState(false);
  const [wasteForm, setWasteForm] = useState({ itemId: "", qty: "", reason: "" });
  const [packItem, setPackItem] = useState(null);
  const [packForm, setPackForm] = useState({ size: "", label: "pack" });
  const [cleanOpen, setCleanOpen] = useState(false);
  const lock = useRef(false);

  const q = search.trim().toLowerCase();
  const pk = (i) => packs[i.id] || { size: 1, label: "pack" };
  const state = (i) => (Number(i.stock) <= 0 ? "out" : Number(i.stock) <= Number(i.reorder) ? "low" : "ok");

  const stockRows = useMemo(
    () => inventory.filter((i) => (!q || i.name.toLowerCase().includes(q)) && (status === "all" || (status === "low" ? state(i) !== "ok" : state(i) === "ok")))
      .slice().sort((a, b) => a.name.localeCompare(b.name)),
    [inventory, q, status] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const stockValue = inventory.reduce((s, i) => s + Number(i.stock || 0) * Number(i.avgCost || 0), 0);
  const lowCount = inventory.filter((i) => state(i) !== "ok").length;

  // stock movements are loaded for the selected dates only (keeps the screen fast)
  const [moves, setMoves] = useState([]);
  useEffect(() => {
    if (tab !== "moves") return undefined;
    let off = false;
    (async () => {
      let qy = supabase.from("inventory_movements").select("*").order("created_at", { ascending: false }).limit(2000);
      if (f.range.from) qy = qy.gte("date", f.range.from);
      if (f.range.to) qy = qy.lte("date", f.range.to);
      const { data } = await qy;
      if (!off && data) setMoves(data.map((r) => ({ id: r.id, itemName: r.item_name, unit: r.unit, qty: Number(r.qty), totalCost: Number(r.total_cost || 0), type: r.type, menuItemName: r.menu_item_name, date: r.date, createdAt: r.created_at })));
    })();
    return () => { off = true; };
  }, [tab, f.range.from, f.range.to]);

  const moveRows = useMemo(
    () => moves
      .filter((m) => f.inRange(m.date || m.createdAt))
      .filter((m) => moveType === "all" || m.type === moveType)
      .filter((m) => !q || `${m.itemName} ${m.menuItemName || ""}`.toLowerCase().includes(q))
      .slice().sort((a, b) => String(b.createdAt || b.date).localeCompare(String(a.createdAt || a.date))),
    [moves, f.range.from, f.range.to, moveType, q] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const wasteRows = useMemo(
    () => waste.filter((w) => f.inRange(w.date)).filter((w) => !q || `${w.itemName} ${w.reason}`.toLowerCase().includes(q))
      .slice().reverse().sort((a, b) => String(b.date).localeCompare(String(a.date))),
    [waste, f.range.from, f.range.to, q] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const packText = (i) => {
    const { size, label } = pk(i);
    if (size <= 1 || Number(i.stock) < size) return null;
    const whole = Math.floor(Number(i.stock) / size);
    const rest = Math.round((Number(i.stock) - whole * size) * 1000) / 1000;
    return `${whole} ${label}${rest ? ` + ${fq(rest)} ${i.unit}` : ""}`;
  };

  const dupGroups = useMemo(() => {
    // Names that mix two products ("surya/shikhar", "A + B") are never grouped, so different products stay separate.
    const mixed = (n) => /[\/+&]|\band\b/i.test(String(n));
    const items = inventory.filter((i) => !mixed(i.name)).sort((a, b) => a.name.localeCompare(b.name));
    const used = new Set(); const out = [];
    for (const a of items) {
      if (used.has(a.id)) continue;
      used.add(a.id);
      const g = [a];
      for (let k = 0; k < g.length; k++) for (const b of items) if (!used.has(b.id) && isSimilar(g[k].name, b.name)) { g.push(b); used.add(b.id); }
      if (g.length > 1) out.push(g);
    }
    return out;
  }, [inventory]);

  const setCount = (i) => {
    const v = window.prompt(`Counted stock of "${i.name}" (${i.unit}):`, String(i.stock));
    if (v === null) return;
    const n = Number(v);
    if (v.trim() === "" || !(n >= 0)) return alert("Enter a number, 0 or more.");
    setInventory((prev) => prev.map((x) => (x.id === i.id ? { ...x, stock: n } : x)));
  };
  const adjust = (id, d) => setInventory((prev) => prev.map((i) => (i.id === id ? { ...i, stock: Math.max(0, Number(i.stock) + d) } : i)));
  const removeItem = (i) => {
    if (!window.confirm(`Delete "${i.name}" from inventory? Menu recipes using it will skip it.`)) return;
    setInventory((prev) => prev.filter((x) => x.id !== i.id));
  };

  const addItem = async () => {
    const name = form.name.trim();
    if (!name) return;
    if (inventory.some((i) => norm(i.name) === norm(name))) return alert(`"${name}" already exists. Restock it from Purchase instead of adding a duplicate.`);
    const near = findSimilar(name, inventory);
    if (near.length && !window.confirm(`Similar items already exist:\n${near.slice(0, 5).map((i) => "- " + i.name).join("\n")}\n\nAdd "${name}" anyway?`)) return;
    const size = Number(form.packSize) || 1;
    const item = { id: uid(), name, unit: form.unit, stock: Number(form.stock) || 0, reorder: Number(form.reorder) || 0, avgCost: 0 };
    setInventory((prev) => [...prev, item]);
    setAddOpen(false);
    setForm({ name: "", unit: "pcs", stock: "", reorder: "", packSize: "", packLabel: "pack" });
    if (size > 1) {
      const r = await savePack(item.id, size, form.packLabel.trim() || "pack");
      if (!r.ok) alert("Item added, but the pack size was not saved: " + r.error.message);
    }
  };

  const openPack = (i) => { setPackItem(i); setPackForm({ size: pk(i).size > 1 ? String(pk(i).size) : "", label: pk(i).label }); };
  const submitPack = async () => {
    const size = Number(packForm.size) || 1;
    if (size < 1) return alert("Pack size must be 1 or more.");
    const r = await savePack(packItem.id, size, packForm.label.trim() || "pack");
    if (!r.ok) return alert("Couldn't save: " + r.error.message + "\n\nHave you run the SQL file in Supabase?");
    setPackItem(null);
  };

  const logWaste = () => {
    if (lock.current) return;
    if (businessDay.status !== "open") return alert("Business Day is closed. Open it before logging waste.");
    const item = inventory.find((i) => i.id === wasteForm.itemId);
    const qty = Number(wasteForm.qty);
    if (!item || !(qty > 0)) return alert("Choose an item and a quantity.");
    lock.current = true; setTimeout(() => { lock.current = false; }, 1500);
    setWaste((prev) => [...prev, { id: uid(), itemName: item.name, qty, unit: item.unit, reason: wasteForm.reason.trim() || "Unspecified", date: bizDate }]);
    setInventory((prev) => prev.map((i) => (i.id === item.id ? { ...i, stock: Math.max(0, Number(i.stock) - qty) } : i)));
    setWasteForm({ itemId: "", qty: "", reason: "" });
    setWasteOpen(false);
  };

  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    let name = "inventory";
    if (tab === "stock") {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(stockRows.map((i) => ({ Item: i.name, Stock: Number(i.stock), Unit: i.unit, "Pack size": pk(i).size, "Avg cost (Rs)": Number(Number(i.avgCost || 0).toFixed(2)), "Stock value (Rs)": Number((i.stock * (i.avgCost || 0)).toFixed(2)), "Reorder level": i.reorder, Status: state(i) === "ok" ? "Healthy" : state(i) === "out" ? "Out of stock" : "Reorder" }))), "Stock");
      name = "stock-" + bizDate;
    } else if (tab === "moves") {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(moveRows.map((m) => ({ Date: (m.date || m.createdAt || "").slice(0, 10), Item: m.itemName, Type: (MOVE_LABEL[m.type] || [m.type])[0], Qty: m.qty, Unit: m.unit, "Cost (Rs)": Number(Number(m.totalCost).toFixed(2)), "Menu item": m.menuItemName || "" }))), "Movements");
      name = "movements-" + f.label.replace(/\s/g, "");
    } else {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(wasteRows.map((w) => ({ Date: w.date, Item: w.itemName, Quantity: w.qty, Unit: w.unit, Reason: w.reason }))), "Waste");
      name = "waste-" + f.label.replace(/\s/g, "");
    }
    XLSX.writeFile(wb, `parijat-cafe-${name}.xlsx`);
  };

  const tabBtn = (id, label) => <Btn variant={tab === id ? "gold" : "ghost"} onClick={() => { setTab(id); setSearch(""); }}>{label}</Btn>;

  return (
    <div>
      {!ready && <div style={{ background: "#FEF3C7", color: "#92400E", borderRadius: 8, padding: 10, fontSize: 12.5, marginBottom: 14 }}>Pack sizes are not available yet. Run <strong>supabase_upgrade.sql</strong> in Supabase (SQL Editor) once.</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 14, marginBottom: 16 }}>
        <Stat label="Items" value={inventory.length} />
        <Stat label="Stock value" value={money(stockValue)} />
        <Stat label="Need reorder" value={lowCount} color={lowCount ? T.red : T.sage} />
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
        <div style={{ display: "flex", gap: 8 }}>{tabBtn("stock", "Stock")}{tabBtn("moves", "Stock movements")}{tabBtn("waste", "Waste log")}</div>
        <div style={{ display: "flex", gap: 8 }}>
          {tab === "stock" && dupGroups.length > 0 && <Btn variant="danger" onClick={() => setCleanOpen(true)}>Clean up duplicates ({dupGroups.length})</Btn>}
          <Btn variant="ghost" onClick={exportExcel}><Download size={15} /> Export</Btn>
          {tab === "waste" ? <Btn variant="primary" onClick={() => setWasteOpen(true)}><Plus size={15} /> Log waste</Btn> : <Btn variant="primary" onClick={() => setAddOpen(true)}><Plus size={15} /> Add item</Btn>}
        </div>
      </div>

      {tab === "stock" ? (
        <div style={{ background: "#fff", border: `1px solid ${T.line}`, borderRadius: 12, padding: 14, marginBottom: 16, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input style={{ ...inputStyle, width: 240 }} placeholder="Search item…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select style={{ ...inputStyle, width: 180 }} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">All items</option><option value="low">Needs reorder / empty</option><option value="ok">Healthy only</option>
          </select>
          <span style={{ fontSize: 12, color: T.plum }}>{stockRows.length} of {inventory.length} items</span>
        </div>
      ) : (
        <FilterBar f={f} shown={tab === "moves" ? moveRows.length : wasteRows.length}>
          <input style={{ ...inputStyle, width: 220 }} placeholder="Search item…" value={search} onChange={(e) => setSearch(e.target.value)} />
          {tab === "moves" && <select style={{ ...inputStyle, width: 170 }} value={moveType} onChange={(e) => setMoveType(e.target.value)}>
            <option value="all">All types</option>{Object.entries(MOVE_LABEL).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
          </select>}
        </FilterBar>
      )}

      {tab === "stock" && (
        <Card style={{ overflow: "hidden" }}>
          {stockRows.length === 0 ? <Empty text="No items match." /> : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", minWidth: 780, borderCollapse: "collapse" }}>
                <thead><tr><th style={thStyle}>Item</th><th style={thStyle}>Stock</th><th style={{ ...thStyle, textAlign: "right" }}>Cost / unit</th><th style={{ ...thStyle, textAlign: "right" }}>Value</th><th style={thStyle}>Reorder at</th><th style={thStyle}>Status</th><th style={thStyle}></th></tr></thead>
                <tbody>
                  {stockRows.map((i) => (
                    <tr key={i.id}>
                      <td style={tdStyle}>
                        <div style={{ fontWeight: 600 }}>{i.name}</div>
                        {pk(i).size > 1 && <div style={{ fontSize: 11.5, color: T.plum }}>1 {pk(i).label} = {fq(pk(i).size)} {i.unit}</div>}
                      </td>
                      <td style={tdStyle}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <button onClick={() => adjust(i.id, -1)} style={{ border: `1px solid ${T.line}`, background: "#fff", borderRadius: 5, width: 24, height: 24, cursor: "pointer" }}>–</button>
                          <div style={{ minWidth: 70, textAlign: "center" }}>
                            <strong onClick={() => setCount(i)} title="Click to enter the exact counted stock" style={{ cursor: "pointer", borderBottom: "1px dashed #9CA3AF" }}>{fq(i.stock)}</strong> {i.unit}
                            {packText(i) && <div style={{ fontSize: 11, color: T.plum }}>{packText(i)}</div>}
                          </div>
                          <button onClick={() => adjust(i.id, 1)} style={{ border: "none", background: T.dusk, color: "#fff", borderRadius: 5, width: 24, height: 24, cursor: "pointer" }}>+</button>
                        </div>
                      </td>
                      <td style={{ ...tdStyle, textAlign: "right" }}>{money(i.avgCost)}</td>
                      <td style={{ ...tdStyle, textAlign: "right", fontWeight: 600 }}>{money(Number(i.stock) * Number(i.avgCost || 0))}</td>
                      <td style={tdStyle}>{fq(i.reorder)} {i.unit}</td>
                      <td style={tdStyle}>{state(i) === "ok" ? <Pill tone="good">Healthy</Pill> : state(i) === "out" ? <Pill tone="bad">Out of stock</Pill> : <Pill tone="warn">Reorder</Pill>}</td>
                      <td style={tdStyle}>
                        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "center" }}>
                          {pk(i).size > 1
                            ? <button onClick={() => openPack(i)} title="Change pack size" style={{ background: "#EFF6FF", border: "none", borderRadius: 6, padding: "3px 8px", cursor: "pointer", color: T.gold, fontSize: 11.5, fontWeight: 600 }}>1 {pk(i).label} = {fq(pk(i).size)}</button>
                            : ["pack", "box", "dozen"].includes(i.unit)
                              ? <button onClick={() => openPack(i)} style={{ background: "#FEF3C7", border: "none", borderRadius: 6, padding: "3px 8px", cursor: "pointer", color: "#92400E", fontSize: 11.5, fontWeight: 600 }}>Set pcs per {i.unit}</button>
                              : <button onClick={() => openPack(i)} title="Only for items bought in packs, like cigarettes" style={{ background: "none", border: "none", cursor: "pointer", color: "#9CA3AF", fontSize: 11 }}>set pack</button>}
                          <button onClick={() => removeItem(i)} style={{ background: "none", border: "none", cursor: "pointer", color: T.plum, opacity: 0.6 }}><Trash2 size={14} /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === "moves" && (
        <Card style={{ overflow: "hidden" }}>
          {moveRows.length === 0 ? <Empty text="No stock movements for this filter. Sales deduct stock automatically when a bill is paid." /> : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", minWidth: 680, borderCollapse: "collapse" }}>
                <thead><tr><th style={thStyle}>Date</th><th style={thStyle}>Item</th><th style={thStyle}>Type</th><th style={{ ...thStyle, textAlign: "right" }}>Qty</th><th style={{ ...thStyle, textAlign: "right" }}>Cost</th><th style={thStyle}>Menu item</th></tr></thead>
                <tbody>
                  {moveRows.slice(0, 300).map((m) => {
                    const [label, tone] = MOVE_LABEL[m.type] || [m.type, "neutral"];
                    return (
                      <tr key={m.id}>
                        <td style={{ ...tdStyle, color: T.plum }}>{(m.date || m.createdAt || "").slice(0, 10)}</td>
                        <td style={{ ...tdStyle, fontWeight: 600 }}>{m.itemName}</td>
                        <td style={tdStyle}><Pill tone={tone}>{label}</Pill></td>
                        <td style={{ ...tdStyle, textAlign: "right", color: m.qty < 0 ? T.red : "#15803D", fontWeight: 600 }}>{m.qty > 0 ? "+" : ""}{fq(m.qty)} {m.unit}</td>
                        <td style={{ ...tdStyle, textAlign: "right" }}>{money(Math.abs(m.totalCost))}</td>
                        <td style={{ ...tdStyle, color: T.plum }}>{m.menuItemName || "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === "waste" && (
        <Card style={{ overflow: "hidden" }}>
          {wasteRows.length === 0 ? <Empty text="No waste logged for this filter." /> : (
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr><th style={thStyle}>Date</th><th style={thStyle}>Item</th><th style={{ ...thStyle, textAlign: "right" }}>Qty</th><th style={thStyle}>Reason</th></tr></thead>
              <tbody>{wasteRows.map((w) => (
                <tr key={w.id}><td style={{ ...tdStyle, color: T.plum }}>{w.date}</td><td style={{ ...tdStyle, fontWeight: 600 }}>{w.itemName}</td><td style={{ ...tdStyle, textAlign: "right" }}>{fq(w.qty)} {w.unit}</td><td style={tdStyle}>{w.reason}</td></tr>
              ))}</tbody>
            </table>
          )}
        </Card>
      )}

      {addOpen && (
        <Modal title="Add inventory item" onClose={() => setAddOpen(false)}>
          <Field label="Item name"><input autoFocus style={inputStyle} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          {findSimilar(form.name, inventory).length > 0 && (
            <div style={{ background: "#FEF3C7", color: "#92400E", borderRadius: 8, padding: 10, fontSize: 12.5, marginTop: -4, marginBottom: 14 }}>
              <strong>Already in your list:</strong> {findSimilar(form.name, inventory).slice(0, 4).map((i) => i.name).join(", ")}. Restock it from Purchase instead of adding a duplicate.
            </div>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
            <Field label="Unit"><select style={inputStyle} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></Field>
            <Field label="Current stock"><input type="number" style={inputStyle} value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} /></Field>
            <Field label="Reorder at"><input type="number" style={inputStyle} value={form.reorder} onChange={(e) => setForm({ ...form, reorder: e.target.value })} /></Field>
          </div>
          <div style={{ background: T.cream, borderRadius: 10, padding: 12, marginBottom: 14 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 8 }}>Bought in packs? (optional)</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <Field label={`Units in one pack`}><input type="number" min="1" style={inputStyle} value={form.packSize} onChange={(e) => setForm({ ...form, packSize: e.target.value })} placeholder="e.g. 20" /></Field>
              <Field label="Pack name"><input style={inputStyle} value={form.packLabel} onChange={(e) => setForm({ ...form, packLabel: e.target.value })} placeholder="pack / crate / box" /></Field>
            </div>
          </div>
          <Btn variant="primary" onClick={addItem} style={{ width: "100%", justifyContent: "center" }}>Add item</Btn>
        </Modal>
      )}

      {cleanOpen && (
        <Modal title="Clean up duplicate items" onClose={() => setCleanOpen(false)} width={640}>
          <div style={{ fontSize: 12.5, color: T.plum, marginBottom: 14 }}>
            Items with similar names are grouped. For each group, choose the item to <strong>keep</strong>; the others are added into it (stock added together, cost averaged) and removed. Untick an item if it is really different. Items counted in different units (pack and pcs) must be converted to pcs first.
          </div>
          {dupGroups.map((g) => <DupGroup key={g.map((i) => i.id).join("")} group={g} />)}
        </Modal>
      )}

      {packItem && (
        <Modal title={`Pack size · ${packItem.name}`} onClose={() => setPackItem(null)} width={420}>
          <div style={{ fontSize: 12.5, color: T.plum, marginBottom: 14 }}>Stock is counted in <strong>{packItem.unit}</strong>. When you buy this item in Purchase you enter packs and the pieces are added automatically. Sales deduct from the recipe amount in {packItem.unit}.</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Field label={`${packItem.unit} in one pack`}><input autoFocus type="number" min="1" style={inputStyle} value={packForm.size} onChange={(e) => setPackForm({ ...packForm, size: e.target.value })} placeholder="e.g. 20" /></Field>
            <Field label="Pack name"><input style={inputStyle} value={packForm.label} onChange={(e) => setPackForm({ ...packForm, label: e.target.value })} /></Field>
          </div>
          <Btn variant="primary" onClick={submitPack} style={{ width: "100%", justifyContent: "center" }}>Save</Btn>
        </Modal>
      )}

      {wasteOpen && (
        <Modal title="Log waste" onClose={() => setWasteOpen(false)}>
          <Field label="Item"><select style={inputStyle} value={wasteForm.itemId} onChange={(e) => setWasteForm({ ...wasteForm, itemId: e.target.value })}>
            <option value="">Select item</option>{inventory.slice().sort((a, b) => a.name.localeCompare(b.name)).map((i) => <option key={i.id} value={i.id}>{i.name} ({fq(i.stock)} {i.unit})</option>)}
          </select></Field>
          <Field label="Quantity wasted"><input type="number" style={inputStyle} value={wasteForm.qty} onChange={(e) => setWasteForm({ ...wasteForm, qty: e.target.value })} /></Field>
          <Field label="Reason" hint={`Recorded on business day ${bizDate}`}><input style={inputStyle} value={wasteForm.reason} onChange={(e) => setWasteForm({ ...wasteForm, reason: e.target.value })} placeholder="Spoilage, spillage, over-prep…" /></Field>
          <Btn variant="primary" onClick={logWaste} style={{ width: "100%", justifyContent: "center" }}>Log waste</Btn>
        </Modal>
      )}
    </div>
  );
}


function DupGroup({ group }) {
  const [keep, setKeep] = useState(group.slice().sort((a, b) => Number(b.stock) - Number(a.stock))[0].id);
  const [skip, setSkip] = useState({});
  const [busy, setBusy] = useState(false);
  const keepItem = group.find((i) => i.id === keep);
  const removeIds = group.filter((i) => i.id !== keep && !skip[i.id]).map((i) => i.id);
  const mismatch = group.some((i) => removeIds.includes(i.id) && i.unit !== keepItem.unit);

  const merge = async () => {
    if (!window.confirm(`Merge ${removeIds.length} item(s) into "${keepItem.name}"?\nThis cannot be undone.`)) return;
    setBusy(true);
    const { data, error } = await call("app_merge_inventory_items", { p_keep: keep, p_remove: removeIds });
    setBusy(false);
    if (error) return alert("Couldn't merge: " + error.message + "\n\nHave you run supabase_secure_step1.sql in Supabase?");
    alert(data || "Merged.");
    window.location.reload();
  };
  const packRows = group.filter((i) => ["pack", "box", "dozen"].includes(i.unit));
  const convertAll = async () => {
    const n = Number(window.prompt(`How many pcs are in ONE pack?\nThis converts all ${packRows.length} pack item(s) in this group to pcs.`, "20"));
    if (!(n >= 1)) return;
    setBusy(true);
    for (const i of packRows) {
      const { error } = await call("app_convert_item_to_pieces", { p_id: i.id, p_pack_size: n, p_pack_label: i.unit });
      if (error) { setBusy(false); return alert("Couldn't convert " + i.name + ": " + error.message); }
    }
    alert(`Converted ${packRows.length} item(s) to pcs.`);
    window.location.reload();
  };
  const convert = async (i) => {
    const n = Number(window.prompt(`How many ${"pcs"} are in ONE ${i.unit} of "${i.name}"? (e.g. 20)`));
    if (!(n >= 1)) return;
    const { data, error } = await call("app_convert_item_to_pieces", { p_id: i.id, p_pack_size: n, p_pack_label: i.unit });
    if (error) return alert("Couldn't convert: " + error.message);
    alert(data || "Converted.");
    window.location.reload();
  };

  return (
    <div style={{ border: `1px solid ${T.line}`, borderRadius: 10, marginBottom: 14, overflow: "hidden" }}>
      {group.map((i) => (
        <div key={i.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderTop: `1px solid ${T.line}`, fontSize: 13, opacity: i.id !== keep && skip[i.id] ? 0.45 : 1 }}>
          <input type="radio" name={"keep" + group[0].id} checked={keep === i.id} onChange={() => setKeep(i.id)} title="Keep this one" />
          <div style={{ flex: 1 }}>
            <strong>{i.name}</strong>
            <div style={{ fontSize: 11.5, color: T.plum }}>{fq(i.stock)} {i.unit} · {money(i.avgCost)} per {i.unit}</div>
          </div>
          {["pack", "box", "dozen"].includes(i.unit) && <button onClick={() => convert(i)} style={{ background: "none", border: "none", color: T.gold, cursor: "pointer", fontSize: 12, fontWeight: 600 }}>Convert to pcs</button>}
          {i.id === keep ? <Pill tone="good">Keep</Pill> : (
            <label style={{ fontSize: 12, display: "flex", gap: 4, alignItems: "center", cursor: "pointer" }}>
              <input type="checkbox" checked={!skip[i.id]} onChange={(e) => setSkip({ ...skip, [i.id]: !e.target.checked })} /> merge
            </label>
          )}
        </div>
      ))}
      <div style={{ padding: 10, background: T.soft, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontSize: 12, color: mismatch ? T.red : T.plum }}>{mismatch ? "Units differ. Convert the pack items to pcs first." : `${removeIds.length} item(s) will be added into "${keepItem.name}"`}</span>
        <div style={{ display: "flex", gap: 8 }}>
          {packRows.length > 0 && <Btn variant="gold" onClick={convertAll} disabled={busy}>Convert all {packRows.length} pack items to pcs</Btn>}
          <Btn variant="primary" onClick={merge} disabled={busy || mismatch || removeIds.length === 0}>{busy ? "Working…" : "Merge group"}</Btn>
        </div>
      </div>
    </div>
  );
}
