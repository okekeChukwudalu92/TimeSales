import { useState, useEffect, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { supabase, push, restore, getStatus, subscribe } from "../lib/sync.js";
import { loadDb } from "../lib/localDb.js";

const button = "w-full rounded-xl py-2.5 text-sm font-semibold border border-slate-200";
const input = "w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none";

function download() {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(loadDb())], { type: "application/json" }));
  link.download = `timesales-backup-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

export default function Sync() {
  const status = useSyncExternalStore(subscribe, getStatus);
  const [email, setEmail] = useState(null); // signed-in cloud account
  const [form, setForm] = useState({ email: "", password: "" });
  const [error, setError] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? null));
    const { data } = supabase.auth.onAuthStateChange((_e, session) => setEmail(session?.user.email ?? null));
    return () => data.subscription.unsubscribe();
  }, []);

  const run = async (action) => {
    setError("");
    try {
      await action();
    } catch (err) {
      setError(err.message);
    }
  };

  const connect = (create) =>
    run(async () => {
      const { data, error } = create
        ? await supabase.auth.signUp(form)
        : await supabase.auth.signInWithPassword(form);
      if (error) throw error;
      if (!data.session) throw new Error("Confirm the email we sent you, then sign in.");
      await push();
    });

  return (
    <div className="max-w-md mx-auto px-4 py-6 space-y-3">
      <Link to="/dashboard" className="text-xs font-medium text-blue-600">← Back</Link>
      <h1 className="text-lg font-semibold text-slate-900">Cloud backup</h1>

      {!email ? (
        <>
          <input className={input} type="email" placeholder="Email" value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <input className={input} type="password" placeholder="Password (6+ characters)" value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <button className={`${button} bg-blue-600 text-white`} onClick={() => connect(false)}>Sign in</button>
          <button className={button} onClick={() => connect(true)}>Create backup account</button>
        </>
      ) : (
        <>
          <p className="text-xs text-slate-500">Backing up to {email}</p>
          <p className="text-sm text-slate-700">
            {status.state === "synced" && `Last upload: ${new Date(status.at).toLocaleString()}`}
            {status.state === "pending" && "Offline. Uploads when you're back online."}
            {status.state === "uploading" && "Uploading…"}
            {status.state === "empty" && "Nothing on this phone yet."}
            {status.state === "error" && `Upload failed: ${status.message}`}
            {status.state === "conflict" && "The cloud copy came from another phone or account. Restore it here, or replace it with this phone's data."}
          </p>
          <button className={button} onClick={() => run(push)}>Upload now</button>
          {status.state === "conflict" && (
            <button className={button}
              onClick={() => window.confirm("Overwrite the cloud copy with this phone's data?") && run(() => push({ replace: true }))}>
              Replace cloud copy
            </button>
          )}
          <button className={button}
            onClick={() => window.confirm("Replace everything on this phone with the cloud copy?") && run(restore)}>
            Restore from cloud
          </button>
          <button className={`${button} text-red-600`} onClick={() => run(() => supabase.auth.signOut())}>
            Sign out of backup
          </button>
        </>
      )}

      {error && <p className="text-xs text-red-600">{error}</p>}
      <button className={button} onClick={download}>Download backup file</button>
    </div>
  );
}
