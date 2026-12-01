import React, { useMemo, useRef, useState } from "react";
import { Plus, Trash2, Download } from "lucide-react";
import * as XLSX from "xlsx";
import { T, Card, Btn, Pill, Modal, Field, Empty, Stat, inputStyle, thStyle, tdStyle, money, fq, uid, norm, isSimilar, findSimilar } from "./ui";
import { useDateFilter, FilterBar } from "./DateFilter";
import { usePacks } from "./packs";

const CATEGORIES = ["Food Ingredients", "Beverage Ingredients", "Cigarettes & Tobacco", "Packaging", "Cleaning & Hygiene", "Office & Stationery", "Utilities", "Equipment & Smallwares", "Maintenance", "Other"];
const PAY = [["cash", "Cash"], ["fonepay", "FonePay"], ["esewa", "eSewa"], ["khalti", "Khalti"], ["card", "Card"], ["bank", "Bank Transfer"], ["credit", "Credit"]];
const payLabel = (id) => (PAY.find((p) => p[0] === id) || [0, "Cash"])[1];
const typeOf = (p) => p.costType || (p.itemId ? "cogs" : "operating");
const blank = { itemId: "", itemName: "", category: "Food Ingredients", quantity: "", unit: "kg", unitCost: "", supplier: "", notes: "", paymentMethod: "cash", costType: "operating" };

export default function PurchaseModule({ purchases, setPurchases, inventory, setInventory, businessDay }) {
  const bizDate = businessDay.date;
  const f = useDateFilter(bizDate);
  const { packs } = usePacks();
  const [cat, setCat] = useState("all");
  const [pay, setPay] = useState("all");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(50);
  const [modal, setModal] = useState(false);
  const [mode, setMode] = useState("existing");
  const [form, setForm] = useState(blank);
  const [itemQuery, setItemQuery] = useState("");
  const lock = useRef(false); // blocks double-click double entries

  const q = search.trim().toLowerCase();
  const rows = useMemo(
    () =>
      purchases
        .slice().reverse()
        .filter((p) => f.inRange(p.date))
        .filter((p) => cat === "all" || (p.category || "Other") === cat)
        .filter((p) => pay === "all" || (p.paymentMethod || "cash") === pay)
        .filter((p) => !q || `${p.itemName} ${p.supplier || ""} ${p.voucherNo || ""}`.toLowerCase().includes(q))
        .sort((a, b) => String(b.date).localeCompare(String(a.date))),
    [purchases, f.range.from, f.range.to, cat, pay, q] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const sum = (arr) => arr.reduce((s, p) => s + Number(p.totalCost || 0), 0);
  const total = sum(rows);
  const stockTotal = sum(rows.filter((p) => typeOf(p) === "cogs"));

  // pack handling: buying "1 pack" of a 20-piece item adds 20 pcs to stock
  const item = mode === "existing" ? inventory.find((i) => i.id === form.itemId) : null;
  const pk = item ? packs[item.id] || { size: 1, label: "pack" } : { size: 1, label: "pack" };
  const isPack = pk.size > 1;
  const enteredQty = Number(form.quantity) || 0;
  const enteredCost = Number(form.unitCost) || 0;
  const baseQty = enteredQty * (isPack ? pk.size : 1);
  const baseCost = enteredCost / (isPack ? pk.size : 1);
  const totalCost = enteredQty * enteredCost;

  const openNew = () => { setForm(blank); setItemQuery(""); setMode("existing"); setModal(true); };
  const pick = (id) => {
    const it = inventory.find((i) => i.id === id);
    setForm((s) => ({ ...s, itemId: id, itemName: it ? it.name : "", unit: it ? it.unit : s.unit }));
    setItemQuery("");
  };
  const matches = itemQuery.trim()
    ? inventory.filter((i) => norm(i.name).includes(norm(itemQuery)) || isSimilar(itemQuery, i.name)).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 8)
    : [];
  const similarItems = mode === "new" ? findSimilar(form.itemName, inventory) : [];
  const exactItem = similarItems.find((i) => norm(i.name) === norm(form.itemName));

  const save = () => {
    if (lock.current) return;
    if (businessDay.status !== "open") return alert("Business Day is closed. Open it before logging a purchase.");
    if (mode === "existing" && !form.itemId) return alert("Select the inventory item you are restocking.");
    if (mode === "new" && !form.itemName.trim()) return alert("Enter the item name.");
    if (enteredQty <= 0 || enteredCost < 0 || form.unitCost === "") return alert("Enter a quantity and a cost.");

    const name = mode === "existing" ? item.name : form.itemName.trim();
    const addToStock = mode === "existing" || form.costType === "cogs";
    if (mode === "new" && addToStock && inventory.some((i) => norm(i.name) === norm(name)))
      return alert(`"${name}" already exists in Inventory. Use "Restock existing item" so you don't create a duplicate.`);

    const entry = {
      id: uid(),
      itemId: mode === "existing" ? item.id : null,
      itemName: name,
      category: form.category,
      quantity: baseQty,
      unit: mode === "existing" ? item.unit : form.unit,
      unitCost: baseCost,
      totalCost,
      supplier: form.supplier.trim(),
      notes: (isPack ? `${fq(enteredQty)} ${pk.label} x ${fq(pk.size)} ${item.unit}. ` : "") + form.notes.trim(),
      date: bizDate,
      paymentMethod: form.paymentMethod,
      costType: addToStock ? "cogs" : "operating",
    };

    const dup = purchases.find((p) => p.date === entry.date && p.itemName.trim().toLowerCase() === name.toLowerCase() && Math.abs(Number(p.quantity) - entry.quantity) < 1e-6 && Math.abs(Number(p.totalCost) - entry.totalCost) < 0.01 && (p.paymentMethod || "cash") === entry.paymentMethod);
    if (dup && !window.confirm(`An identical purchase of ${name} (${money(entry.totalCost)}) is already saved for ${entry.date}.\n\nSave it again?`)) return;

    lock.current = true;
    setTimeout(() => { lock.current = false; }, 1500);

    let newItem = null;
    if (mode === "new" && addToStock) { newItem = { id: uid(), name, unit: entry.unit, stock: entry.quantity, reorder: 0, avgCost: entry.unitCost }; entry.itemId = newItem.id; }
    setPurchases((prev) => [...prev, entry]);

    if (mode === "existing") {
      setInventory((prev) => prev.map((i) => {
        if (i.id !== entry.itemId) return i;
        const oldStock = Number(i.stock || 0), oldAvg = Number(i.avgCost || 0);
        const newStock = oldStock + entry.quantity;
        const base = oldAvg > 0 ? oldAvg : entry.unitCost;
        const avg = newStock > 0 ? (Math.max(0, oldStock) * base + entry.quantity * entry.unitCost) / newStock : entry.unitCost;
        return { ...i, stock: newStock, avgCost: avg };
      }));
    } else if (newItem) {
      setInventory((prev) => [...prev, newItem]);
    }
    setModal(false);
  };

  const remove = (p) => {
    if (!window.confirm(`Delete this purchase of ${p.itemName} (${money(p.totalCost)})?\n\nNote: deleting a purchase does not change inventory stock.`)) return;
    setPurchases((prev) => prev.filter((x) => x.id !== p.id));
  };

  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    const sheet = rows.map((p) => ({
      Voucher: p.voucherNo || "", Date: p.date, Category: p.category || "Other", Item: p.itemName, Quantity: p.quantity, Unit: p.unit,
      "Per Unit (Rs)": Number(Number(p.unitCost).toFixed(2)), "Total (Rs)": p.totalCost,
      Accounting: typeOf(p) === "cogs" ? "Stock / COGS" : "Operating", "Paid Via": payLabel(p.paymentMethod), Supplier: p.supplier || "", Notes: p.notes || "",
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet), "Purchases");
    XLSX.writeFile(wb, `parijat-cafe-purchases-${f.preset === "all" ? "all" : f.range.from + (f.range.to !== f.range.from ? "_to_" + f.range.to : "")}.xlsx`);
  };

  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 14, marginBottom: 16 }}>
        <Stat label="Total spend (filtered)" value={money(total)} />
        <Stat label="Stock / COGS purchases" value={money(stockTotal)} color={T.sage} />
        <Stat label="Operating purchases" value={money(total - stockTotal)} color={T.gold} />
        <Stat label="Entries" value={rows.length} />
      </div>

      <FilterBar f={f} shown={rows.length} total={purchases.length}>
        <input style={{ ...inputStyle, width: 220 }} placeholder="Search item, supplier, voucher…" value={search} onChange={(e) => { setSearch(e.target.value); setLimit(50); }} />
        <select style={{ ...inputStyle, width: 190 }} value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="all">All categories</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </select>
        <select style={{ ...inputStyle, width: 160 }} value={pay} onChange={(e) => setPay(e.target.value)}>
          <option value="all">All payment types</option>{PAY.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
        </select>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <Btn variant="ghost" onClick={exportExcel} disabled={!rows.length}><Download size={15} /> Export</Btn>
          <Btn variant="primary" onClick={openNew}><Plus size={15} /> Log Purchase</Btn>
        </div>
      </FilterBar>

      <Card style={{ overflow: "hidden" }}>
        {rows.length === 0 ? <Empty text="No purchases for this filter." /> : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", minWidth: 820, borderCollapse: "collapse" }}>
              <thead><tr>
                <th style={thStyle}>Date</th><th style={thStyle}>Item</th>
                <th style={{ ...thStyle, textAlign: "right" }}>Qty</th><th style={{ ...thStyle, textAlign: "right" }}>Per unit</th><th style={{ ...thStyle, textAlign: "right" }}>Total</th>
                <th style={thStyle}>Type</th><th style={thStyle}>Paid via</th><th style={thStyle}>Voucher</th><th style={thStyle}></th>
              </tr></thead>
              <tbody>
                {rows.slice(0, limit).map((p) => (
                  <tr key={p.id}>
                    <td style={{ ...tdStyle, color: T.plum, whiteSpace: "nowrap" }}>{p.date}</td>
                    <td style={tdStyle}>
                      <div style={{ fontWeight: 600 }}>{p.itemName}</div>
                      <div style={{ fontSize: 11.5, color: T.plum }}>{p.category || "Other"}{p.supplier ? ` · ${p.supplier}` : ""}</div>
                    </td>
                    <td style={{ ...tdStyle, textAlign: "right", whiteSpace: "nowrap" }}>{fq(p.quantity)} {p.unit}</td>
                    <td style={{ ...tdStyle, textAlign: "right" }}>{money(p.unitCost)}</td>
                    <td style={{ ...tdStyle, textAlign: "right", fontWeight: 700 }}>{money(p.totalCost)}</td>
                    <td style={tdStyle}><Pill tone={typeOf(p) === "cogs" ? "good" : "warn"}>{typeOf(p) === "cogs" ? "Stock" : "Operating"}</Pill></td>
                    <td style={tdStyle}>{payLabel(p.paymentMethod)}</td>
                    <td style={{ ...tdStyle, fontFamily: "monospace", fontSize: 11.5 }}>{p.voucherNo || "—"}</td>
                    <td style={tdStyle}><button title="Delete" onClick={() => remove(p)} style={{ background: "none", border: "none", cursor: "pointer", color: T.plum, opacity: 0.6 }}><Trash2 size={14} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > limit && <div style={{ padding: 12, textAlign: "center", borderTop: `1px solid ${T.line}` }}><Btn variant="ghost" onClick={() => setLimit(limit + 50)}>Show more ({rows.length - limit} left)</Btn></div>}
      </Card>

      {modal && (
        <Modal title="Log a Purchase" onClose={() => setModal(false)} width={500}>
          <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
            <Btn variant={mode === "existing" ? "gold" : "ghost"} onClick={() => { setMode("existing"); setForm((s) => ({ ...s, itemName: "", costType: "operating" })); }} style={{ flex: 1, justifyContent: "center" }}>Restock existing item</Btn>
            <Btn variant={mode === "new" ? "gold" : "ghost"} onClick={() => { setMode("new"); setForm((s) => ({ ...s, itemId: "", itemName: "" })); }} style={{ flex: 1, justifyContent: "center" }}>New / one-off item</Btn>
          </div>
          <Field label="Category"><select style={inputStyle} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
          {mode === "existing" ? (
            <Field label="Inventory item">
              {item ? (
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: T.cream, border: `1px solid ${T.line}`, borderRadius: 8, padding: "9px 12px" }}>
                  <div><strong>{item.name}</strong> <span style={{ color: T.plum, fontSize: 12.5 }}>· now {fq(item.stock)} {item.unit}</span></div>
                  <button onClick={() => { setForm((x) => ({ ...x, itemId: "", itemName: "" })); setItemQuery(""); }} style={{ background: "none", border: "none", color: T.gold, fontWeight: 600, cursor: "pointer", fontSize: 12.5 }}>Change</button>
                </div>
              ) : (
                <>
                  <input autoFocus style={inputStyle} value={itemQuery} onChange={(e) => setItemQuery(e.target.value)} placeholder={`Type to search ${inventory.length} items…`} />
                  {matches.length > 0 && (
                    <div style={{ border: `1px solid ${T.line}`, borderRadius: 8, marginTop: 6, overflow: "hidden" }}>
                      {matches.map((i) => (
                        <div key={i.id} onClick={() => pick(i.id)} style={{ padding: "9px 12px", cursor: "pointer", display: "flex", justifyContent: "space-between", borderTop: `1px solid ${T.line}`, fontSize: 13 }}>
                          <span style={{ fontWeight: 600 }}>{i.name}</span><span style={{ color: T.plum }}>{fq(i.stock)} {i.unit}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {itemQuery.trim() && matches.length === 0 && <div style={{ fontSize: 12, color: T.plum, marginTop: 6 }}>No item found. Use "New / one-off item" above to add it.</div>}
                </>
              )}
            </Field>
          ) : (
            <>
              <Field label="Item name"><input style={inputStyle} value={form.itemName} onChange={(e) => setForm({ ...form, itemName: e.target.value })} placeholder="e.g. Disposable cups" /></Field>
              {similarItems.length > 0 && (
                <div style={{ background: exactItem ? "#FEE2E2" : "#FEF3C7", color: exactItem ? "#991B1B" : "#92400E", borderRadius: 8, padding: 10, fontSize: 12.5, marginTop: -4, marginBottom: 14 }}>
                  <strong>{exactItem ? "Already in your item list." : "Similar items already exist:"}</strong> restock one of them instead of creating a duplicate.
                  {similarItems.slice(0, 4).map((i) => (
                    <div key={i.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6 }}>
                      <span>{i.name} · {fq(i.stock)} {i.unit}</span>
                      <button onClick={() => { setMode("existing"); setForm((x) => ({ ...x, itemId: i.id, itemName: i.name, unit: i.unit, costType: "operating" })); setItemQuery(""); }} style={{ background: "#fff", border: "1px solid currentColor", color: "inherit", borderRadius: 6, padding: "3px 10px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>Restock this</button>
                    </div>
                  ))}
                </div>
              )}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <Field label="Unit"><select style={inputStyle} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>{["kg", "g", "L", "ml", "pcs", "box", "pack", "dozen"].map((u) => <option key={u}>{u}</option>)}</select></Field>
                <Field label="Accounting"><select style={inputStyle} value={form.costType} onChange={(e) => setForm({ ...form, costType: e.target.value })}><option value="operating">Operating (no stock)</option><option value="cogs">Stock (add to inventory)</option></select></Field>
              </div>
            </>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label={isPack ? `Quantity (${pk.label}s)` : `Quantity${item ? ` (${item.unit})` : ""}`}><input type="number" min="0" step="any" style={inputStyle} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} /></Field>
            <Field label={isPack ? `Cost per ${pk.label} (Rs)` : "Cost per unit (Rs)"}><input type="number" min="0" step="any" style={inputStyle} value={form.unitCost} onChange={(e) => setForm({ ...form, unitCost: e.target.value })} /></Field>
          </div>
          {isPack && enteredQty > 0 && (
            <div style={{ background: "#ECFDF5", border: "1px solid #BBF7D0", borderRadius: 8, padding: 10, fontSize: 12.5, color: "#166534", marginBottom: 14 }}>
              {fq(enteredQty)} {pk.label} × {fq(pk.size)} = <strong>{fq(baseQty)} {item.unit}</strong> added to stock · cost {money(baseCost)} per {item.unit}
            </div>
          )}
          {item && !isPack && <div style={{ fontSize: 11.5, color: T.plum, marginTop: -6, marginBottom: 14 }}>Tip: if this item is bought in packs (e.g. cigarettes), set "Pack size" in Inventory so stock counts in pieces.</div>}
          <Field label="Paid via"><select style={inputStyle} value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}>{PAY.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select></Field>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="Supplier"><input style={inputStyle} value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} placeholder="Optional" /></Field>
            <Field label="Notes"><input style={inputStyle} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Optional" /></Field>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <span style={{ fontSize: 13, color: T.plum }}>Total cost · dated {bizDate}</span><strong style={{ fontSize: 17 }}>{money(totalCost)}</strong>
          </div>
          <Btn variant="primary" onClick={save} style={{ width: "100%", justifyContent: "center" }}>Save Purchase</Btn>
        </Modal>
      )}
    </div>
  );
}
