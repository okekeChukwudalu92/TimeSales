// One-way backup: the phone is the source of truth, Supabase holds a copy.
// The whole local database is uploaded as one snapshot (one till only).
import { createClient } from "@supabase/supabase-js";
import { loadDb, saveDb, newId, signOut } from "./localDb.js";

// Both values are meant to be public. Row-level security protects the data.
export const supabase = createClient(
  "https://mmaiucnxumezvlxfziiq.supabase.co",
  "sb_publishable_DnTtTOO5bVthW6oZIgYzQw_R2DmDVlM"
);

const META = "ledgeros:sync";
const readMeta = () => JSON.parse(localStorage.getItem(META) || "{}");
const writeMeta = (patch) => {
  const meta = { ...readMeta(), ...patch };
  localStorage.setItem(META, JSON.stringify(meta));
  return meta;
};

let status = { state: "starting" };
const listeners = new Set();
const set = (next) => {
  status = next;
  listeners.forEach((fn) => fn());
};
export const getStatus = () => status;
export const subscribe = (fn) => (listeners.add(fn), () => listeners.delete(fn));

const remoteInfo = async () => {
  const { data, error } = await supabase.from("device_backups").select("device_id, updated_at").maybeSingle();
  if (error) throw error;
  return data;
};

let running = false;
export async function push({ replace = false } = {}) {
  if (running) return;
  running = true;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return set({ state: "signed-out" });

    const meta = readMeta();
    const rev = meta.rev || 0;
    const db = loadDb();
    if (!db.businesses.length) return set({ state: "empty" });
    // Data saved under one cloud account must not slide into another
    if (!replace && meta.owner && meta.owner !== session.user.id) return set({ state: "conflict" });
    if (!replace && meta.owner && meta.syncedRev === rev) return set({ state: "synced", at: meta.serverAt });
    if (!navigator.onLine) return set({ state: "pending" });

    set({ state: "uploading" });
    const deviceId = meta.deviceId || writeMeta({ deviceId: newId() }).deviceId;
    const remote = await remoteInfo();
    // Never overwrite a backup made elsewhere without being told to
    if (!replace && remote && remote.device_id !== deviceId && Date.parse(remote.updated_at) !== Date.parse(meta.serverAt)) {
      return set({ state: "conflict" });
    }
    const updated_at = new Date().toISOString();
    const { error } = await supabase.from("device_backups")
      .upsert({ user_id: session.user.id, device_id: deviceId, data: db, updated_at });
    if (error) throw error;
    writeMeta({ syncedRev: rev, serverAt: updated_at, owner: session.user.id });
    set({ state: "synced", at: updated_at });
    if ((readMeta().rev || 0) !== rev) setTimeout(push, 1000); // saved while uploading
  } catch (err) {
    set({ state: "error", message: err.message });
  } finally {
    running = false;
  }
}

// Replaces this phone's data with the cloud copy, then asks for a fresh login
export async function restore() {
  const { data, error } = await supabase.from("device_backups").select("data, updated_at, user_id").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("There's no cloud backup yet.");
  saveDb(data.data);
  const meta = readMeta();
  writeMeta({ syncedRev: meta.rev, serverAt: data.updated_at, owner: data.user_id });
  signOut();
  window.location.assign("/login");
}

export function startSync() {
  let timer;
  window.addEventListener("ledgeros:saved", () => {
    clearTimeout(timer);
    timer = setTimeout(push, 3000);
  });
  window.addEventListener("online", () => push());
  window.addEventListener("offline", () => push());
  setInterval(push, 60000); // retries after a flaky connection
  navigator.storage?.persist?.(); // ask the browser not to evict the data
  push();
}
