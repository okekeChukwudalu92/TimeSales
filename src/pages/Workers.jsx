import { useState, useEffect, useCallback } from "react";
import { useOutletContext } from "react-router-dom";
import { api } from "../lib/api.js";

const naira = (n) => "₦" + Math.round(n).toLocaleString("en-NG");

export default function Workers() {
  const { selectedShop, businessId } = useOutletContext();
  const shopId = selectedShop.id !== "all" ? selectedShop.id : null;
  const [workers, setWorkers] = useState([]);
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  const refresh = useCallback(() => {
    if (!shopId && !businessId) return;
    api.get(shopId ? `/workers?shopId=${shopId}` : `/workers?businessId=${businessId}`)
      .then(setWorkers)
      .catch((err) => setError(err.message));
  }, [shopId, businessId]);

  useEffect(() => { refresh(); }, [refresh]);

  const run = async (action) => {
    setError("");
    try {
      await action();
      refresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const add = (e) => {
    e.preventDefault();
    run(async () => {
      await api.post("/workers", { shopId, name });
      setName("");
    });
  };

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 lg:py-8">
      <h1 className="text-lg font-semibold text-slate-900">Workers</h1>
      <p className="text-xs text-slate-400 mb-4">{selectedShop.name}</p>

      {shopId ? (
        <form onSubmit={add} className="flex gap-2 mb-4">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Worker's name"
            className="flex-1 min-w-0 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none" />
          <button className="rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white">Add</button>
        </form>
      ) : (
        <p className="text-xs text-slate-400 mb-4">Select a shop to add a worker.</p>
      )}

      {error && <p className="text-xs text-red-600 mb-3">{error}</p>}
      {workers.length === 0 && <p className="text-xs text-slate-400 text-center py-10">No workers yet.</p>}

      <div className="space-y-2">
        {workers.map((w) => (
          <div key={w.id} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 truncate">{w.name}</p>
              <p className="text-xs text-slate-400">Today: {naira(w.todayTotal)} · {w.todayCount} sale{w.todayCount === 1 ? "" : "s"}</p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-sm font-semibold tabular-nums text-slate-900">{naira(w.total)}</p>
              <p className="text-xs text-slate-400">{w.count} all time</p>
              <button onClick={() => window.confirm(`Remove ${w.name}?`) && run(() => api.post(`/workers/${w.id}/remove`))}
                className="text-[11px] font-medium text-red-600">Remove</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
