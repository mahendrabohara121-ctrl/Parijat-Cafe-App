import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabaseClient";

// "1 pack = 20 pcs" lives in inventory_items.pack_size / pack_label (added by the SQL file).
export function usePacks() {
  const [packs, setPacks] = useState({});
  const [ready, setReady] = useState(true);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("inventory_items").select("id,pack_size,pack_label");
    if (error) { setReady(false); return; }
    const m = {};
    (data || []).forEach((r) => { m[r.id] = { size: Number(r.pack_size) || 1, label: r.pack_label || "pack" }; });
    setPacks(m);
    setReady(true);
  }, []);
  useEffect(() => { load(); }, [load]);

  // A brand-new item may still be saving in the background, so retry for a few seconds.
  const savePack = async (id, size, label) => {
    for (let i = 0; i < 6; i++) {
      const { data, error } = await supabase.from("inventory_items").update({ pack_size: size, pack_label: label }).eq("id", id).select("id");
      if (error) return { ok: false, error };
      if (data && data.length) { await load(); return { ok: true }; }
      await new Promise((r) => setTimeout(r, 700));
    }
    return { ok: false, error: new Error("The item was not saved yet. Try again.") };
  };
  return { packs, ready, load, savePack };
}
