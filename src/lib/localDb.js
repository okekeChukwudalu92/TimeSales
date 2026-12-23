// Everything lives in this browser's localStorage. No server, no sync.
const DB_KEY = "ledgeros:db";
const SESSION_KEY = "ledgeros:session";

const TABLES = [
  "users", "businesses", "shops", "user_roles", "products", "product_units", "purchase_lots",
  "sales", "sale_lines", "sale_returns", "purchase_returns", "capital_entries",
  "cash_bank_transfers", "expenses", "customers", "customer_debt_entries", "suppliers",
  "supplier_balance_entries", "invoices", "audit_logs", "workers",
];

export function loadDb() {
  const raw = localStorage.getItem(DB_KEY);
  // A corrupt value throws here on purpose, so it is never silently overwritten.
  const db = raw ? JSON.parse(raw) : {};
  for (const t of TABLES) db[t] ||= [];
  return db;
}

export function saveDb(db) {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
    // count saves so the backup knows there is something new (see sync.js)
    const meta = JSON.parse(localStorage.getItem("ledgeros:sync") || "{}");
    localStorage.setItem("ledgeros:sync", JSON.stringify({ ...meta, rev: (meta.rev || 0) + 1 }));
    globalThis.dispatchEvent?.(new Event("ledgeros:saved"));
  } catch {
    throw new Error("Couldn't save: browser storage is full or blocked.");
  }
}

export const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function insert(db, table, row) {
  const full = { id: newId(), created_at: new Date().toISOString(), ...row };
  db[table].push(full);
  return full;
}

// Keeps passwords out of plain text. This is NOT real security: anyone with
// access to the browser can read or edit the data.
async function hash(text) {
  if (globalThis.crypto?.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  // crypto.subtle is unavailable over plain http on a LAN address
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return `fnv:${h >>> 0}`;
}

const toSession = (u) => ({ user: { id: u.id, email: u.email, user_metadata: { name: u.name } } });

export function getSession() {
  const id = localStorage.getItem(SESSION_KEY);
  const user = id && loadDb().users.find((u) => u.id === id);
  return user ? toSession(user) : null;
}

export async function signUp(email, password, name) {
  const clean = email.trim().toLowerCase();
  const password_hash = await hash(password);
  const db = loadDb();
  if (db.users.some((u) => u.email === clean)) throw new Error("An account with this email already exists.");
  const user = insert(db, "users", { email: clean, name, password_hash });
  saveDb(db);
  localStorage.setItem(SESSION_KEY, user.id);
  return toSession(user);
}

export async function signIn(email, password) {
  const password_hash = await hash(password);
  const user = loadDb().users.find((u) => u.email === email.trim().toLowerCase());
  if (!user || user.password_hash !== password_hash) throw new Error("Invalid login credentials");
  localStorage.setItem(SESSION_KEY, user.id);
  return toSession(user);
}

export const signOut = () => localStorage.removeItem(SESSION_KEY);
