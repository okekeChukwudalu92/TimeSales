import { useState, useEffect } from "react";
import { api } from "../lib/api.js";

const naira = (n) => "₦" + Math.round(n).toLocaleString("en-NG");
const arrow = "rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-30";

// One worker's sales, one day at a time
export default function WorkerDay({ worker, onBack }) {
  const [daysBack, setDaysBack] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const scope = `shopId=${worker.shop_id}`;
    Promise.all([api.get(`/sales?${scope}`), api.get(`/products?${scope}`)])
      .then(([sales, products]) => setData({ sales, products }))
      .catch((err) => setError(err.message));
  }, [worker.shop_id]);

  const day = new Date();
  day.setDate(day.getDate() - daysBack);
  const sales = (data?.sales || []).filter(
    (s) => s.worker_id === worker.id && new Date(s.created_at).toDateString() === day.toDateString());
  const nameOf = (id) => data.products.find((p) => p.id === id)?.name || "Item";

  // what was sold, added up per product, less returns
  const items = {};
  for (const line of sales.flatMap((s) => s.sale_lines)) {
    const qty = line.quantity - line.returned;
    if (qty <= 0) continue;
    const key = `${line.product_id}|${line.unit_sold}`;
    items[key] ||= { key, name: nameOf(line.product_id), unit: line.unit_sold, qty: 0 };
    items[key].qty += qty;
  }

  const label = daysBack === 0 ? "Today" : daysBack === 1 ? "Yesterday"
    : day.toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" });

  return (
    <div className="max-w-2xl mx-auto px-4 py-4 lg:py-8 space-y-3">
      <button onClick={onBack} className="text-xs font-medium text-blue-600">← All workers</button>
      <h1 className="text-lg font-semibold text-slate-900">{worker.name}</h1>

      <div className="flex items-center justify-between gap-2">
        <button aria-label="Previous day" className={arrow} onClick={() => setDaysBack(daysBack + 1)}>←</button>
        <p className="text-sm font-semibold text-slate-700">{label}</p>
        <button aria-label="Next day" className={arrow} disabled={daysBack === 0} onClick={() => setDaysBack(daysBack - 1)}>→</button>
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}
      {!data ? <p className="text-xs text-slate-400 text-center py-8">Loading…</p> : (
        <>
          <div className="rounded-2xl bg-slate-900 text-white px-4 py-3 flex items-end justify-between">
            <p className="text-xl font-semibold tabular-nums">{naira(sales.reduce((sum, s) => sum + s.net_amount, 0))}</p>
            <p className="text-xs text-slate-300">{sales.length} sale{sales.length === 1 ? "" : "s"}</p>
          </div>

          {sales.length === 0 && <p className="text-xs text-slate-400 text-center py-8">No sales on this day.</p>}

          {Object.values(items).length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-sm font-semibold text-slate-900 mb-1">Items sold</p>
              {Object.values(items).map((item) => (
                <div key={item.key} className="flex justify-between gap-3 py-1 text-xs text-slate-700">
                  <span className="min-w-0 truncate">{item.name}</span>
                  <span className="shrink-0 font-semibold">{item.qty} {item.unit}</span>
                </div>
              ))}
            </div>
          )}

          {sales.map((s) => (
            <div key={s.id} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 flex justify-between gap-3">
              <div className="min-w-0 text-xs text-slate-600">
                <p className="text-[11px] text-slate-400">
                  {new Date(s.created_at).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })} · {s.channel.toLowerCase()}
                </p>
                {s.sale_lines.map((l) => (
                  <p key={l.id}>{l.quantity} {l.unit_sold} {nameOf(l.product_id)}{l.returned > 0 ? ` (${l.returned} returned)` : ""}</p>
                ))}
              </div>
              <p className="text-sm font-semibold tabular-nums text-slate-900 shrink-0">{naira(s.net_amount)}</p>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
