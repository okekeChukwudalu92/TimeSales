// The shape of a business's records, plus access to what was saved on this
// phone before the app went online.
const TABLES = [
  "users", "businesses", "shops", "user_roles", "products", "product_units", "purchase_lots",
  "sales", "sale_lines", "sale_returns", "purchase_returns", "capital_entries",
  "cash_bank_transfers", "expenses", "customers", "customer_debt_entries", "suppliers",
  "supplier_balance_entries", "invoices", "audit_logs", "workers",
];

export function fill(db = {}) {
  for (const t of TABLES) db[t] ||= [];
  return db;
}

// Read only. The old copy is never changed, so it stays as a backup.
export function readPhoneRecords() {
  const raw = localStorage.getItem("ledgeros:db");
  const db = raw ? fill(JSON.parse(raw)) : null;
  return db?.businesses.length ? db : null;
}

export const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function insert(db, table, row) {
  const full = { id: newId(), created_at: new Date().toISOString(), ...row };
  db[table].push(full);
  return full;
}
