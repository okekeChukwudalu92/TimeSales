// What this phone holds: the last copy seen on the server, plus the changes
// made here that haven't been uploaded yet.
const key = (uid) => `ledgeros:cache:${uid}`;
export const USER_KEY = "ledgeros:user"; // who is logged in, readable offline

export const cachedUser = () => JSON.parse(localStorage.getItem(USER_KEY) || "null");
export const readCache = (uid) => JSON.parse(localStorage.getItem(key(uid)) || "null");

export function writeCache(uid, cache) {
  try {
    localStorage.setItem(key(uid), JSON.stringify(cache));
  } catch {
    throw new Error("Couldn't save: this phone's storage is full.");
  }
  notify();
}

const listeners = new Set();
let snapshot = "";
export function notify() {
  const user = cachedUser();
  const cache = user && readCache(user.id);
  snapshot = JSON.stringify({
    online: navigator.onLine,
    waiting: cache?.pending.length || 0,
    sales: cache?.pending.filter((o) => o.parts[0] === "sales").length || 0,
    problem: cache?.failed?.[0]?.error || "",
    failed: cache?.failed?.length || 0,
  });
  listeners.forEach((fn) => fn());
}
export const getSnapshot = () => snapshot;
export const subscribe = (fn) => (listeners.add(fn), () => listeners.delete(fn));
