import { useCallback, useEffect, useState } from "react";
import { call, readAll } from "./secureData";

// "1 pack = 20 pcs" lives in inventory_items.pack_size / pack_label (added by the SQL file).
export function usePacks() {
  const [packs, setPacks] = useState({});
  const [ready, setReady] = useState(true);

  const load = useCallback(async () => {
    try {
      const { rows } = await readAll("inventory_items");
      const m = {};
      rows.forEach((r) => { m[r.id] = { size: Number(r.pack_size) || 1, label: r.pack_label || "pack" }; });
      setPacks(m);
      setReady(rows.length === 0 || rows[0].pack_size !== undefined);
    } catch (e) { setReady(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  // A brand-new item may still be saving in the background, so retry for a few seconds.
  const savePack = async (id, size, label) => {
    for (let i = 0; i < 6; i++) {
      const { data, error } = await call("app_save_rows", { p_table: "inventory_items", p_rows: [{ id, pack_size: size, pack_label: label }], p_mode: "update" });
      if (error) return { ok: false, error: new Error(error.message) };
      if (data && data.count > 0) { await load(); return { ok: true }; }
      await new Promise((r) => setTimeout(r, 700));
    }
    return { ok: false, error: new Error("The item was not saved yet. Try again.") };
  };
  return { packs, ready, load, savePack };
}
