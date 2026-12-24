import { useState, useEffect } from "react";
import { useOutletContext } from "react-router-dom";
import { api } from "../lib/api.js";

const naira = (n) => "₦" + Math.round(n).toLocaleString("en-NG");
const PERIODS = { 1: "Today", 7: "7 days", 30: "30 days" };
const card = "rounded-2xl border border-slate-200 bg-white p-4";

// midnight, n days before today
const dayStart = (n) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - n);
  return d;
};
const totalOf = (list) => list.reduce((sum, s) => sum + s.net_amount, 0);

export default function Analysis() {
  const { selectedShop, businessId } = useOutletContext();
  const shopId = selectedShop.id !== "all" ? selectedShop.id : null;
  const [days, setDays] = useState(7);
  const [data, setData] = useState({ sales: [], products: [] });
  const [error, setError] = useState("");

  useEffect(() => {
    if (!shopId && !businessId) return;
    const scope = shopId ? `shopId=${shopId}` : `businessId=${businessId}`;
    Promise.all([api.get(`/sales?${scope}`), api.get(`/products?${scope}`)])
      .then(([sales, products]) => setData({ sales, products }))
      .catch((err) => setError(err.message));
  }, [shopId, businessId]);

  const between = (from, to) => data.sales.filter((s) => {
    const t = Date.parse(s.created_at);
    return t >= from && (!to || t < to);
  });
  const current = between(dayStart(days - 1));
  const previous = between(dayStart(days * 2 - 1), dayStart(days - 1));
  const total = totalOf(current);
  const before = totalOf(previous);
  const change = before ? Math.round(((total - before) / before) * 100) : null;

  const daily = Array.from({ length: days }, (_, i) => {
    const date = dayStart(days - 1 - i);
    return { date, total: totalOf(between(date, dayStart(days - 2 - i))) };
  });
  const peak = Math.max(1, ...daily.map((d) => d.total));

  const workers = {};
  const products = {};
  for (const s of current) {
    const name = s.worker_name || "No worker";
    workers[name] ||= { name, total: 0, count: 0 };
    workers[name].total += s.net_amount;
    workers[name].count += 1;
    // spread any discount across the lines
    const paid = s.total_amount / (s.total_amount + s.discount_amount || 1);
    for (const line of s.sale_lines) {
      const qty = line.quantity - line.returned;
      if (qty <= 0) continue;
      const key = `${line.product_id}|${line.unit_sold}`;
      products[key] ||= {
        key, unit: line.unit_sold, qty: 0, total: 0,
        name: data.products.find((p) => p.id === line.product_id)?.name || "Item",
      };
      products[key].qty += qty;
      products[key].total += qty * line.unit_price * paid;
    }
  }
  const ranked = (group) => Object.values(group).sort((a, b) => b.total - a.total);

  const list = (title, rows, detail) => (
    <div className={card}>
      <p className="text-sm font-semibold text-slate-900 mb-2">{title}</p>
      {rows.length === 0 && <p className="text-xs text-slate-400">No sales in this period.</p>}
      {rows.map((r, i) => (
        <div key={r.key || r.name} className="flex items-center justify-between gap-3 py-1.5 text-xs">
          <p className="min-w-0 truncate text-slate-700">{i + 1}. {r.name} <span className="text-slate-400">· {detail(r)}</span></p>
          <p className="font-semibold tabular-nums text-slate-900 shrink-0">{naira(r.total)}</p>
        </div>
      ))}
    </div>
  );

  return (
    <div className="max-w-2xl mx-auto px-4 py-4 lg:py-8 space-y-3">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">Analysis</h1>
        <p className="text-xs text-slate-400">{selectedShop.name}</p>
      </div>

      <div className="flex gap-2">
        {Object.entries(PERIODS).map(([n, label]) => (
          <button key={n} onClick={() => setDays(Number(n))}
            className={`flex-1 rounded-xl py-2 text-xs font-semibold border ${days === Number(n) ? "bg-blue-600 border-blue-600 text-white" : "bg-white border-slate-200 text-slate-600"}`}>
            {label}
          </button>
        ))}
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}

      <div className="rounded-2xl bg-slate-900 text-white p-4">
        <p className="text-2xl font-semibold tabular-nums">{naira(total)}</p>
        <p className="text-xs text-slate-300">{current.length} sale{current.length === 1 ? "" : "s"}</p>
        <p className="text-xs text-slate-400 mt-1">
          {change === null ? "No earlier sales to compare" : `${change >= 0 ? "Up" : "Down"} ${Math.abs(change)}%`}
          {change !== null && (days === 1 ? " on all of yesterday" : ` on the previous ${days} days`)}
        </p>
      </div>

      {days > 1 && (
        <div className={card}>
          <p className="text-sm font-semibold text-slate-900 mb-3">Sales per day</p>
          <div className="flex items-end gap-0.5 h-32">
            {daily.map((d) => (
              <div key={d.date.getTime()} title={`${d.date.toLocaleDateString("en-NG")}: ${naira(d.total)}`}
                className="flex-1 rounded-t bg-blue-600" style={{ height: `${(Math.max(0, d.total) / peak) * 100}%` }} />
            ))}
          </div>
          <div className="flex justify-between mt-1 text-[11px] text-slate-400">
            <span>{daily[0].date.toLocaleDateString("en-NG", { day: "numeric", month: "short" })}</span>
            <span>Best day: {naira(peak === 1 ? 0 : peak)}</span>
            <span>Today</span>
          </div>
        </div>
      )}

      {list("Worker ranking", ranked(workers), (w) => `${w.count} sale${w.count === 1 ? "" : "s"}`)}
      {list("Best-selling products", ranked(products).slice(0, 10), (p) => `${p.qty} ${p.unit}`)}
    </div>
  );
}
