import { useState, useEffect, useCallback } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { api } from "../lib/api.js";

const naira = (n) => "₦" + Math.round(n).toLocaleString("en-NG");
const select = "rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none min-w-0";
const PERIODS = { today: ["Today", 0], week: ["Last 7 days", 6], month: ["Last 30 days", 29], all: ["All time", null] };

const since = (days) => {
  if (days === null) return 0;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - days);
  return d.getTime();
};

export default function Sales() {
  const { selectedShop, businessId } = useOutletContext();
  const shopId = selectedShop.id !== "all" ? selectedShop.id : null;
  const [sales, setSales] = useState([]);
  const [products, setProducts] = useState([]);
  const [period, setPeriod] = useState("today");
  const [date, setDate] = useState(""); // one specific day
  const [worker, setWorker] = useState("");
  const [channel, setChannel] = useState("");
  const [returning, setReturning] = useState(null); // sale line
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  const refresh = useCallback(() => {
    if (!shopId && !businessId) return;
    const scope = shopId ? `shopId=${shopId}` : `businessId=${businessId}`;
    Promise.all([api.get(`/sales?${scope}`), api.get(`/products?${scope}`)])
      .then(([s, p]) => { setSales(s); setProducts(p); })
      .catch((err) => setError(err.message));
  }, [shopId, businessId]);

  useEffect(() => { refresh(); }, [refresh]);

  const nameOf = (id) => products.find((p) => p.id === id)?.name || "Item";
  const workerNames = [...new Set(sales.map((s) => s.worker_name).filter(Boolean))];
  const from = since(PERIODS[period][1]);
  const shown = sales.filter((s) => (date ? new Date(s.created_at).toLocaleDateString("en-CA") === date : Date.parse(s.created_at) >= from) &&
    (!worker || s.worker_name === worker) && (!channel || s.channel === channel));
  const total = shown.reduce((sum, s) => sum + s.net_amount, 0);

  const openReturn = (line) => { setReturning(line); setQty(""); setReason(""); setError(""); };

  const confirmReturn = async () => {
    try {
      await api.post("/returns/sale", { saleLineId: returning.id, quantityReturned: Number(qty), reason });
      setReturning(null);
      setError("");
      refresh();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-4 py-4 lg:py-8">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-slate-900">Sales</h1>
          <p className="text-xs text-slate-400 truncate">{selectedShop.name}</p>
        </div>
        <Link to="/pos" className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shrink-0">New Sale</Link>
      </div>

      <div className="grid grid-cols-3 gap-2 mb-3">
        <select aria-label="Period" className={select} value={period} onChange={(e) => { setPeriod(e.target.value); setDate(""); }}>
          {Object.entries(PERIODS).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select aria-label="Worker" className={select} value={worker} onChange={(e) => setWorker(e.target.value)}>
          <option value="">All workers</option>
          {workerNames.map((n) => <option key={n}>{n}</option>)}
        </select>
        <select aria-label="Payment" className={select} value={channel} onChange={(e) => setChannel(e.target.value)}>
          <option value="">All payments</option>
          <option value="CASH">Cash</option>
          <option value="BANK">Bank</option>
          <option value="CREDIT">Credit</option>
        </select>
      </div>

      <label className="flex items-center gap-2 mb-3 text-xs text-slate-500">
        Or pick a day
        <input type="date" className={select} value={date} onChange={(e) => setDate(e.target.value)} />
      </label>

      <div className="rounded-2xl bg-slate-900 text-white px-4 py-3 mb-4 flex items-end justify-between">
        <p className="text-xl font-semibold tabular-nums">{naira(total)}</p>
        <p className="text-xs text-slate-300">{shown.length} sale{shown.length === 1 ? "" : "s"}</p>
      </div>

      {error && !returning && <p className="text-xs text-red-600 mb-3">{error}</p>}
      {shown.length === 0 && <p className="text-xs text-slate-400 text-center py-10">No sales here yet.</p>}

      <div className="space-y-2">
        {shown.map((s) => (
          <div key={s.id} className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">{s.worker_name || "No worker"}</p>
                <p className="text-[11px] text-slate-400">
                  {new Date(s.created_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })} · {s.channel.toLowerCase()}
                  {s.customers?.name ? ` · ${s.customers.name}` : ""}
                </p>
              </div>
              <p className="text-sm font-semibold tabular-nums text-slate-900">{naira(s.net_amount)}</p>
            </div>

            <div className="mt-2 border-t border-slate-100 pt-2 space-y-1.5">
              {s.sale_lines.map((line) => (
                <div key={line.id} className="flex items-start justify-between gap-2 text-xs">
                  <div className="min-w-0 text-slate-600">
                    <p>{nameOf(line.product_id)}</p>
                    <p className="text-[11px] text-slate-400">
                      {line.quantity} {line.unit_sold} × {naira(line.unit_price)}
                      {line.returned > 0 && <span className="text-red-600"> · {line.returned} returned</span>}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="tabular-nums text-slate-700">{naira(line.quantity * line.unit_price)}</span>
                    {line.returned < line.quantity && (
                      <button onClick={() => openReturn(line)} className="text-[11px] font-medium text-red-600">Return</button>
                    )}
                  </div>
                </div>
              ))}
              {s.discount_amount > 0 && <p className="text-[11px] text-slate-400">Discount: {naira(s.discount_amount)}</p>}
            </div>
          </div>
        ))}
      </div>

      {returning && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-4 space-y-3">
            <p className="text-sm font-semibold text-slate-900">Return {nameOf(returning.product_id)}</p>
            <input type="number" min="0" value={qty} onChange={(e) => setQty(e.target.value)}
              placeholder={`Quantity, up to ${returning.quantity - returning.returned}`}
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none" />
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional)"
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none" />
            {error && <p className="text-xs text-red-600">{error}</p>}
            <div className="flex gap-2">
              <button onClick={() => setReturning(null)} className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-medium">Cancel</button>
              <button onClick={confirmReturn} disabled={!qty} className="flex-1 rounded-xl bg-red-600 py-2.5 text-sm font-semibold text-white disabled:opacity-40">Confirm Return</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
