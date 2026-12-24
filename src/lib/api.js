// Same interface the pages already use (api.get/post/patch). Each business is one
// shared record in Supabase that every member's phone reads and updates. Business rules mirror the old
// Postgres functions and row-level security policies.
import { fill, insert, during, now, newId, readPhoneRecords } from "./localDb.js";
import { cachedUser, readCache, writeCache, notify } from "./offline.js";
import { supabase } from "./supabase.js";

import { TRACK_STOCK } from "./features.js";

const EPS = 1e-9;
const num = (v) => Number(v) || 0;
const money = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
const sum = (rows, f) => rows.reduce((t, r) => t + num(f(r)), 0);
const fail = (msg) => { throw new Error(msg); };
const need = (ok, msg) => ok || fail(msg);
const positive = (v, label) => need(Number(v) > 0, `${label} must be greater than zero`) && Number(v);
const by = (key, dir = 1) => (a, b) => dir * String(a[key]).localeCompare(String(b[key]));
const find = (db, table, id) => db[table].find((r) => r.id === id) || fail("Record not found");

// ---------- permissions ----------
const ADMIN = ["Owner", "Admin"];
const MANAGE = [...ADMIN, "Manager"];
const SELL = [...MANAGE, "Cashier"];
const BOOKS = [...ADMIN, "Accountant"];
const SPEND = [...MANAGE, "Accountant"];
const ANY = [...SELL, "Accountant"];

function roleIn(db, uid, shopId) {
  const shop = db.shops.find((s) => s.id === shopId);
  const mine = db.user_roles.filter((r) => r.user_id === uid && shop &&
    (r.shop_id === shopId || r.business_id === shop.business_id));
  return (mine.find((r) => r.business_id) || mine[0])?.role;
}

function allow(db, uid, shopId, roles = ANY) {
  const role = roleIn(db, uid, shopId);
  need(role, "Not authorized for this shop");
  need(roles.includes(role), "Your role is not allowed to do this");
}

const ownsBusiness = (db, uid, businessId) =>
  db.user_roles.some((r) => r.user_id === uid && r.business_id === businessId);

// shopId or businessId from the query string -> the shop ids in scope
function scope(db, uid, q) {
  if (q.shopId) {
    allow(db, uid, q.shopId);
    return new Set([q.shopId]);
  }
  // staff get the shops they belong to, the owner gets all of them
  const ids = db.shops.filter((s) => s.business_id === q.businessId && roleIn(db, uid, s.id)).map((s) => s.id);
  need(ids.length, "Not authorized for this business");
  return new Set(ids);
}

const inScope = (db, table, ids) => db[table].filter((r) => ids.has(r.shop_id));

// ---------- shops ----------
function addShop(db, businessId, name) {
  let shop_code;
  do shop_code = Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, "X");
  while (db.shops.some((s) => s.shop_code === shop_code));
  return insert(db, "shops", { business_id: businessId, name, shop_code });
}

// ---------- products ----------
function audit(db, uid, action, before, after) {
  const user = find(db, "users", uid);
  insert(db, "audit_logs", {
    shop_id: after.shop_id, user_id: uid, user_name: user.name, user_email: user.email,
    action, entity: "product", entity_id: after.id, before, after: { ...after },
  });
}

// ---------- inventory costing ----------
const unitCost = (lot) => (lot.quantity > 0 ? lot.total_cost / lot.quantity : 0);

function consume(db, product, qty) {
  need(qty > 0, "Quantity must be greater than zero");
  const lots = db.purchase_lots
    .filter((l) => l.product_id === product.id && l.remaining_quantity > 0)
    .sort(by("purchase_date", product.costing_method === "LIFO" ? -1 : 1));
  need(lots.length, "No stock available for this product");
  const average = sum(lots, (l) => unitCost(l) * l.remaining_quantity) / sum(lots, (l) => l.remaining_quantity);
  const used = [];
  let left = qty;
  for (const lot of lots) {
    if (left <= EPS) break;
    const take = Math.min(lot.remaining_quantity, left);
    const each = product.costing_method === "WEIGHTED_AVG" ? average : unitCost(lot);
    lot.remaining_quantity -= take;
    if (lot.remaining_quantity < EPS) lot.remaining_quantity = 0;
    left -= take;
    used.push({ lotId: lot.id, quantity: take, unitCost: each, cost: money(take * each) });
  }
  need(left <= EPS, `Not enough stock: missing ${+left.toFixed(4)} units`);
  return used;
}

function createSale(db, uid, b) {
  const { shopId, customerId, channel, lines } = b;
  need(shopId && channel && lines?.length, "shopId, channel and at least one line are required");
  allow(db, uid, shopId, SELL);
  need(channel !== "CREDIT" || customerId, "A customer is required for a credit sale");
  const discount = num(b.discountAmount);
  need(discount >= 0, "Discount cannot be negative");

  const worker = b.workerId ? find(db, "workers", b.workerId) : null;
  need(worker ? worker.shop_id === shopId && worker.active : !db.workers.some((w) => w.shop_id === shopId && w.active),
    "Pick the worker for this sale");

  const sale = insert(db, "sales", {
    worker_id: worker?.id || null, worker_name: worker?.name || null,
    shop_id: shopId, customer_id: customerId || null, channel,
    status: b.status || "COMPLETE", discount_amount: discount,
  });
  let amount = 0;
  let cogs = 0;
  const saleLines = lines.map((line) => {
    const product = find(db, "products", line.productId);
    need(product.shop_id === shopId, "Product not found in this shop");
    const quantity = positive(line.quantity, "Quantity");
    const price = num(line.unitPrice);
    need(price >= 0, "Price cannot be negative");
    // conversion_to_base = how many sell units make up ONE base unit, so divide
    let factor = 1;
    if (line.unitSold !== product.base_unit) {
      factor = db.product_units.find((u) => u.product_id === product.id && u.unit_name === line.unitSold)
        ?.conversion_to_base || fail(`Unknown sell unit ${line.unitSold} for this product`);
    }
    const lots_costed = TRACK_STOCK ? consume(db, product, quantity / factor) : [];
    amount += quantity * price;
    cogs += sum(lots_costed, (l) => l.cost);
    return insert(db, "sale_lines", {
      sale_id: sale.id, product_id: product.id, unit_sold: line.unitSold,
      quantity, unit_price: price, lots_costed,
    });
  });
  need(discount <= amount, "Discount cannot be larger than the sale total");
  sale.total_amount = money(amount - discount);
  sale.total_cogs = money(cogs);
  sale.total_profit = money(sale.total_amount - sale.total_cogs);
  if (channel === "CREDIT") {
    insert(db, "customer_debt_entries", {
      shop_id: shopId, customer_id: customerId, type: "CHARGE", amount: sale.total_amount, date: now(),
    });
  }
  return { ...sale, sale_lines: saleLines };
}

function saleReturn(db, uid, b) {
  const line = find(db, "sale_lines", b.saleLineId);
  const sale = find(db, "sales", line.sale_id);
  allow(db, uid, sale.shop_id, SELL);
  const done = sum(db.sale_returns.filter((r) => r.sale_line_id === line.id), (r) => r.quantity_returned);
  const qty = Number(b.quantityReturned);
  need(qty > 0 && qty <= line.quantity - done + EPS,
    `Can only return up to ${line.quantity - done} units (already returned: ${done})`);
  const share = qty / line.quantity;
  const restocked_lots = line.lots_costed.map((used) => {
    const quantityRestocked = used.quantity * share;
    find(db, "purchase_lots", used.lotId).remaining_quantity += quantityRestocked;
    return { lotId: used.lotId, quantityRestocked };
  });
  const paidShare = sale.total_amount / (sale.total_amount + num(sale.discount_amount) || 1);
  const amount = money(line.unit_price * qty * paidShare);
  const row = insert(db, "sale_returns", {
    shop_id: sale.shop_id, sale_line_id: line.id, quantity_returned: qty, amount_returned: amount,
    cogs_returned: money(sum(line.lots_costed, (l) => l.cost) * share),
    restocked_lots, reason: b.reason || null,
  });
  if (sale.channel === "CREDIT" && sale.customer_id) {
    insert(db, "customer_debt_entries", {
      shop_id: sale.shop_id, customer_id: sale.customer_id, type: "PAYMENT", amount, date: now(),
    });
  }
  return { returnId: row.id };
}

function purchaseReturn(db, uid, b) {
  const lot = find(db, "purchase_lots", b.purchaseLotId);
  allow(db, uid, lot.shop_id, MANAGE);
  const qty = Number(b.quantityReturned);
  need(qty > 0 && qty <= lot.remaining_quantity + EPS,
    `Can only return up to ${lot.remaining_quantity} units currently in stock from this batch`);
  lot.remaining_quantity = Math.max(0, lot.remaining_quantity - qty);
  const row = insert(db, "purchase_returns", {
    shop_id: lot.shop_id, purchase_lot_id: lot.id, quantity_returned: qty,
    amount_returned: money(unitCost(lot) * qty), reason: b.reason || null,
  });
  return { returnId: row.id };
}

// ---------- reports ----------
const between = (value, start, end) => {
  const t = Date.parse(value);
  return t >= start && t <= end;
};

function cashBook(db, ids, start, end) {
  const rows = (table, key = "date") => inScope(db, table, ids).filter((r) => between(r[key], start, end));
  const capital = rows("capital_entries");
  const sales = rows("sales", "created_at").filter((s) => s.status === "COMPLETE");
  const paidIn = rows("customer_debt_entries").filter((e) => e.type === "PAYMENT");
  const lots = rows("purchase_lots", "purchase_date");
  const paidOut = rows("supplier_balance_entries").filter((e) => e.type === "PAYMENT");
  const expenses = rows("expenses");
  const transfers = rows("cash_bank_transfers");
  const account = (channel, inward, outward) => {
    const pick = (list, f = (r) => r.amount) => sum(list.filter((r) => r.channel === channel), f);
    const moved = (direction) => sum(transfers.filter((t) => t.direction === direction), (t) => t.amount);
    const totalIn = money(pick(capital.filter((c) => c.direction === "IN")) +
      pick(sales, (s) => s.total_amount) + pick(paidIn) + moved(inward));
    const totalOut = money(pick(capital.filter((c) => c.direction === "OUT")) +
      pick(lots, (l) => l.total_cost) + pick(paidOut) + pick(expenses) + moved(outward));
    return { in: totalIn, out: totalOut, net: money(totalIn - totalOut) };
  };
  return {
    cash: account("CASH", "BANK_TO_CASH", "CASH_TO_BANK"),
    bank: account("BANK", "CASH_TO_BANK", "BANK_TO_CASH"),
  };
}

function trading(db, ids, start, end) {
  const rows = (table) => inScope(db, table, ids).filter((r) => between(r.created_at, start, end));
  const sales = rows("sales").filter((s) => s.status === "COMPLETE");
  const returns = rows("sale_returns");
  const totalSales = money(sum(sales, (s) => s.total_amount) - sum(returns, (r) => r.amount_returned));
  const totalCOGS = money(sum(sales, (s) => s.total_cogs) - sum(returns, (r) => r.cogs_returned));
  return { totalSales, totalCOGS, grossProfit: money(totalSales - totalCOGS) };
}

// A sale's lines with how much of each came back, and its value after returns
function withReturns(db, sale) {
  let refunded = 0;
  const sale_lines = db.sale_lines.filter((l) => l.sale_id === sale.id).map((line) => {
    const back = db.sale_returns.filter((r) => r.sale_line_id === line.id);
    refunded += sum(back, (r) => r.amount_returned);
    return { ...line, returned: sum(back, (r) => r.quantity_returned) };
  });
  return { sale_lines, net_amount: money(sale.total_amount - refunded) };
}

const balanceOf = (entries) => money(sum(entries, (e) => (e.type === "CHARGE" ? e.amount : -e.amount)));

function report(db, uid, name, q) {
  const ids = scope(db, uid, q);
  const start = Date.parse(q.start || "1900-01-01T00:00:00Z");
  const end = Date.parse(q.end || q.asOf || now());
  if (name === "cash-book") return cashBook(db, ids, start, end);
  if (name === "trading-account") return trading(db, ids, start, end);
  if (name === "profit-and-loss") {
    const { grossProfit } = trading(db, ids, start, end);
    const totalExpenses = money(sum(inScope(db, "expenses", ids).filter((e) => between(e.date, start, end)), (e) => e.amount));
    return { grossProfit, totalExpenses, netProfit: money(grossProfit - totalExpenses) };
  }
  if (name === "balance-sheet") {
    const upTo = (table, key = "date") => inScope(db, table, ids).filter((r) => Date.parse(r[key]) <= end);
    const book = cashBook(db, ids, -Infinity, end);
    const cash = book.cash.net;
    const bank = book.bank.net;
    const inventoryValue = money(sum(upTo("purchase_lots", "purchase_date"), (l) => unitCost(l) * l.remaining_quantity));
    const customerDebtOwed = balanceOf(upTo("customer_debt_entries"));
    const supplierBalanceOwed = balanceOf(upTo("supplier_balance_entries"));
    const assets = money(cash + bank + inventoryValue + customerDebtOwed);
    return {
      cash, bank, inventoryValue, customerDebtOwed, supplierBalanceOwed,
      assets, liabilities: supplierBalanceOwed, equity: money(assets - supplierBalanceOwed),
    };
  }
  if (name === "inventory-aging") {
    const lots = inScope(db, "purchase_lots", ids).filter((l) => l.remaining_quantity > 0);
    return db.products.map((p) => {
      const mine = lots.filter((l) => l.product_id === p.id).sort(by("purchase_date"));
      return mine.length && {
        product_id: p.id, product_name: p.name, oldest_lot_date: mine[0].purchase_date,
        days_old: Math.floor((Date.now() - Date.parse(mine[0].purchase_date)) / 86400000),
        remaining_quantity: sum(mine, (l) => l.remaining_quantity),
      };
    }).filter(Boolean).sort(by("oldest_lot_date"));
  }
  return fail("Unknown report");
}

const invoiceView = (inv) => ({
  ...inv,
  effectiveStatus: inv.status === "PAID" ? "paid"
    : new Date(inv.due_date) < new Date(new Date().toDateString()) ? "overdue" : "pending",
});

// Sales per worker, net of returns. Removed workers are hidden but keep their history.
function workerStats(db, ids) {
  const today = new Date().toDateString();
  const value = (s) => withReturns(db, s).net_amount;
  return inScope(db, "workers", ids).filter((w) => w.active).map((w) => {
    const sales = db.sales.filter((s) => s.worker_id === w.id);
    const todays = sales.filter((s) => new Date(s.created_at).toDateString() === today);
    return {
      ...w, count: sales.length, total: money(sum(sales, value)),
      todayCount: todays.length, todayTotal: money(sum(todays, value)),
    };
  }).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

// Simple "list by shop" and "create" resources
const RESOURCES = {
  capital: { table: "capital_entries", write: BOOKS, sort: by("date", -1),
    make: (b) => (need(b.direction && b.channel, "direction and channel are required"),
      { direction: b.direction, amount: positive(b.amount, "Amount"), channel: b.channel, note: b.note, date: b.date || now() }) },
  transfers: { table: "cash_bank_transfers", write: BOOKS, sort: by("date", -1),
    make: (b) => (need(b.direction, "direction is required"),
      { direction: b.direction, amount: positive(b.amount, "Amount"), note: b.note, date: b.date || now() }) },
  expenses: { table: "expenses", write: SPEND, sort: by("date", -1),
    make: (b) => (need(b.category && b.channel, "category and channel are required"),
      { category: b.category, amount: positive(b.amount, "Amount"), channel: b.channel, date: b.date || now() }) },
  customers: { table: "customers", write: SELL, sort: by("name"),
    make: (b) => (need(b.name, "name is required"), { name: b.name, phone: b.phone }) },
  suppliers: { table: "suppliers", write: SPEND, sort: by("name"),
    make: (b) => (need(b.name, "name is required"), { name: b.name, phone: b.phone }) },
};

const LEDGERS = {
  "customers/debt": { table: "customer_debt_entries", key: "customer_id", parent: "customers", write: ANY },
  "suppliers/balance": { table: "supplier_balance_entries", key: "supplier_id", parent: "suppliers", write: SPEND },
};

// ---------- router ----------
function handle(db, uid, method, parts, q, b) {
  const [root, id, sub] = parts;
  const get = method === "GET";

  if (root === "reports") return report(db, uid, parts.at(-1), q);

  if (root === "businesses") {
    if (get) return db.businesses.filter((x) => ownsBusiness(db, uid, x.id));
    if (method === "POST") {
      need(b.businessName && b.shopName, "businessName and shopName are required");
      const business = insert(db, "businesses", { name: b.businessName, owner_id: uid, currency: "NGN" });
      const shop = addShop(db, business.id, b.shopName);
      insert(db, "user_roles", { user_id: uid, business_id: business.id, shop_id: null, role: "Owner" });
      return { business_id: business.id, shop_id: shop.id, shop_code: shop.shop_code };
    }
    const business = find(db, "businesses", id);
    need(business.owner_id === uid, "Only the owner can change this business");
    return Object.assign(business, { currency: b.currency });
  }

  if (root === "shops") {
    if (id === "join") {
      const shop = db.shops.find((s) => s.shop_code === String(b.shopCode).toUpperCase()) || fail("Invalid shop code");
      if (!db.user_roles.some((r) => r.user_id === uid && r.shop_id === shop.id)) {
        insert(db, "user_roles", { user_id: uid, business_id: null, shop_id: shop.id, role: "Cashier" });
      }
      return { shopId: shop.id };
    }
    if (sub === "members") {
      allow(db, uid, id);
      return db.user_roles.filter((r) => r.shop_id === id).map((r) => {
        const u = find(db, "users", r.user_id);
        return { id: r.id, role: r.role, user_id: u.id, profiles: { name: u.name, email: u.email } };
      });
    }
    if (get) return db.shops.filter((s) => roleIn(db, uid, s.id)).sort(by("created_at"));
    need(b.name && ownsBusiness(db, uid, b.businessId), "Not authorized for this business");
    const shop = addShop(db, b.businessId, b.name);
    return { shop_id: shop.id, shop_code: shop.shop_code };
  }

  if (root === "products") {
    if (get && sub === "audit-log") {
      allow(db, uid, find(db, "products", id).shop_id);
      return db.audit_logs.filter((a) => a.entity_id === id).reverse();
    }
    if (get) {
      return inScope(db, "products", scope(db, uid, q)).sort(by("created_at", -1)).map((p) => ({
        ...p,
        product_units: db.product_units.filter((u) => u.product_id === p.id),
        purchase_lots: db.purchase_lots.filter((l) => l.product_id === p.id),
      }));
    }
    if (method === "POST") {
      need(b.shopId && b.name && b.baseUnit, "shopId, name and baseUnit are required");
      allow(db, uid, b.shopId, MANAGE);
      const product = insert(db, "products", {
        shop_id: b.shopId, name: b.name, base_unit: b.baseUnit,
        costing_method: b.costingMethod || "FIFO", default_price: b.defaultPrice || null,
      });
      for (const u of b.sellUnits || []) {
        insert(db, "product_units", {
          product_id: product.id, unit_name: u.name,
          conversion_to_base: positive(u.conversionToBase, "Unit conversion"),
        });
      }
      audit(db, uid, "INSERT", null, product);
      return product;
    }
    const product = find(db, "products", id);
    allow(db, uid, product.shop_id, MANAGE);
    const before = { ...product };
    const fields = { name: "name", baseUnit: "base_unit", costingMethod: "costing_method", defaultPrice: "default_price" };
    for (const [from, to] of Object.entries(fields)) if (b[from] !== undefined) product[to] = b[from];
    audit(db, uid, "UPDATE", before, product);
    return product;
  }

  if (root === "purchase-lots") {
    need(b.shopId && b.productId, "shopId and productId are required");
    allow(db, uid, b.shopId, MANAGE);
    need(find(db, "products", b.productId).shop_id === b.shopId, "Product not found in this shop");
    const quantity = positive(b.quantity, "Quantity");
    return insert(db, "purchase_lots", {
      shop_id: b.shopId, product_id: b.productId, quantity, remaining_quantity: quantity,
      total_cost: 0, channel: null, purchase_date: b.purchaseDate || now(),
    });
  }

  if (root === "sales") {
    if (!get) return createSale(db, uid, b);
    return inScope(db, "sales", scope(db, uid, q)).sort(by("created_at", -1)).map((s) => ({
      ...s,
      ...withReturns(db, s),
      customers: db.customers.find((c) => c.id === s.customer_id) || null,
    }));
  }

  if (root === "workers") {
    if (get) return workerStats(db, scope(db, uid, q));
    if (sub === "remove") {
      const worker = find(db, "workers", id);
      allow(db, uid, worker.shop_id, MANAGE);
      return Object.assign(worker, { active: false });
    }
    need(b.shopId && b.name?.trim(), "Enter the worker's name");
    allow(db, uid, b.shopId, MANAGE);
    return insert(db, "workers", { shop_id: b.shopId, name: b.name.trim(), active: true });
  }

  if (root === "returns") return id === "sale" ? saleReturn(db, uid, b) : purchaseReturn(db, uid, b);

  if (root === "invoices") {
    if (sub === "pay") {
      const invoice = find(db, "invoices", id);
      allow(db, uid, invoice.shop_id);
      return invoiceView(Object.assign(invoice, { status: "PAID", paid_at: now() }));
    }
    if (get) return inScope(db, "invoices", scope(db, uid, q)).sort(by("due_date")).map(invoiceView);
    need(b.shopId && b.customerName && b.dueDate, "shopId, customerName and dueDate are required");
    allow(db, uid, b.shopId);
    return invoiceView(insert(db, "invoices", {
      shop_id: b.shopId, customer_id: b.customerId || null, customer_name: b.customerName,
      amount: positive(b.amount, "Amount"), due_date: b.dueDate, status: "PENDING",
    }));
  }

  const ledger = LEDGERS[`${root}/${sub}`];
  if (ledger) {
    const { shop_id } = find(db, ledger.parent, id);
    allow(db, uid, shop_id, get ? ANY : ledger.write);
    if (!get) {
      need(b.type, "type is required");
      return insert(db, ledger.table, {
        shop_id, [ledger.key]: id, type: b.type, amount: positive(b.amount, "Amount"),
        channel: b.channel, date: b.date || now(),
      });
    }
    const entries = db[ledger.table].filter((e) => e[ledger.key] === id).sort(by("date"));
    return { entries, balanceOwed: balanceOf(entries) };
  }

  const resource = RESOURCES[root];
  if (resource) {
    if (get) return inScope(db, resource.table, scope(db, uid, q)).sort(resource.sort);
    need(b.shopId, "shopId is required");
    allow(db, uid, b.shopId, resource.write);
    return insert(db, resource.table, { shop_id: b.shopId, ...resource.make(b) });
  }

  return fail(`Unknown request: ${method} /${parts.join("/")}`);
}

async function currentUser() {
  // the saved user first: asking the server can hang on a weak network
  const user = cachedUser() ?? (await supabase.auth.getSession()).data.session?.user; // offline, the login may not refresh
  need(user, "Please log in again.");
  return user;
}

async function rpc(name, args) {
  const { error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
}

async function fetchStore() {
  need(navigator.onLine, "You're offline.");
  const { data, error } = await supabase.from("stores").select("id, data, version")
    .abortSignal(AbortSignal.timeout(8000)).maybeSingle();
  if (error) throw new Error("Couldn't reach the server. Check your internet.");
  return data;
}

async function saveStore(store, db) {
  const { data, error } = await supabase.from("stores")
    .update({ data: db, version: store.version + 1, updated_at: now() })
    .eq("id", store.id).eq("version", store.version).select("version")
    .abortSignal(AbortSignal.timeout(15000));
  if (error) throw new Error("Couldn't save. Check your internet and try again.");
  return data.length > 0;
}

function withUser(data, user) {
  const db = fill(data);
  if (!db.users.some((u) => u.id === user.id)) {
    db.users.push({ id: user.id, email: user.email, name: user.user_metadata?.name || user.email });
  }
  return db;
}

// Applies one change to a copy, so a change that fails leaves nothing behind
function apply(db, user, change) {
  const next = structuredClone(db);
  const result = during(change, () => handle(next, user.id, change.method, change.parts, change.query, change.body));
  return { db: next, result };
}

// Server copy (if reachable, else the one on this phone) plus waiting changes
async function view(user) {
  const refresh = fetchStore().then((store) => {
    const cache = readCache(user.id);
    if (cache && (store?.version ?? 0) < (cache.version ?? 0)) return; // a late, older reply
    writeCache(user.id, { pending: [], failed: [], ...cache, base: store?.data ?? null, version: store?.version });
  });
  // With a copy on the phone, don't keep the person waiting on a weak network
  if (readCache(user.id)) {
    await Promise.race([refresh.catch(() => {}), new Promise((done) => setTimeout(done, 2500))]);
  } else await refresh;
  const { base, pending } = readCache(user.id);
  let db = withUser(structuredClone(base) ?? {}, user);
  for (const change of pending) {
    if (landed(db, change)) continue; // never show a sale twice
    try { db = apply(db, user, change).db; } catch { /* reported when uploading */ }
  }
  return db;
}

// Already on the server? (the upload worked but the reply got lost)
const landed = (db, change) => change.ids.length > 0 &&
  Object.values(db).some((rows) => rows.some((r) => r.id === change.ids[0]));

let uploading = false;
export async function upload() {
  const user = cachedUser();
  if (uploading || !user || !navigator.onLine || !readCache(user.id)?.pending.length) return notify();
  uploading = true;
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return;
    const store = await fetchStore();
    if (!store) return;
    const { pending } = readCache(user.id);
    let db = withUser(structuredClone(store.data), user);
    const failed = [];
    for (const change of pending) {
      if (landed(db, change)) continue;
      try { db = apply(db, user, change).db; }
      catch (err) { failed.push({ ...change, error: err.message }); }
    }
    if (!(await saveStore(store, db))) return; // someone saved first: next round
    const sent = new Set(pending.map((c) => c.key));
    const cache = readCache(user.id); // may have grown while uploading
    writeCache(user.id, {
      base: db,
      version: store.version + 1,
      pending: cache.pending.filter((c) => !sent.has(c.key)),
      failed: [...(cache.failed || []), ...failed],
    });
  } catch {
    notify(); // no connection: everything stays queued
  } finally {
    uploading = false;
  }
}

export function startUploading() {
  window.addEventListener("online", upload);
  window.addEventListener("offline", notify);
  setInterval(upload, 20000);
  navigator.storage?.persist?.();
  upload();
}

// Selling and record-keeping happen on the phone first. Setting up a business,
// adding shops and joining one need the server.
async function request(method, path, body = {}) {
  const user = await currentUser();
  const url = new URL(path, "http://local");
  const parts = url.pathname.split("/").filter(Boolean);
  const change = {
    method, parts, body, query: Object.fromEntries(url.searchParams),
    key: newId(), at: now(), ids: [],
  };

  if (method === "GET") {
    return structuredClone(handle(await view(user), user.id, method, parts, change.query, body));
  }

  if (parts[0] === "businesses" || parts[0] === "shops") {
    if (parts.join("/") === "shops/join") await rpc("join_store", { p_code: String(body.shopCode) });
    const store = await fetchStore();
    const { db, result } = apply(withUser(store?.data ?? {}, user), user, change);
    if (store) need(await saveStore(store, db), "Someone else just saved. Try again.");
    else {
      need(parts[0] === "businesses", "Set up your business first.");
      await rpc("create_store", { p_data: db });
    }
    return structuredClone(result);
  }

  const db = await view(user);
  const { result } = apply(db, user, change); // throws before anything is queued
  const cache = readCache(user.id);
  writeCache(user.id, { ...cache, pending: [...cache.pending, change] });
  upload();
  return structuredClone(result);
}

// One-time move of the records saved on this phone into the shared database
export async function uploadPhoneRecords() {
  const user = await currentUser();
  const old = readPhoneRecords();
  need(old, "There are no records on this phone.");
  need(!(await fetchStore()), "This account already has records online.");
  const ownerId = old.businesses[0].owner_id;
  const db = JSON.parse(JSON.stringify(old).replaceAll(ownerId, user.id));
  db.users = db.users.map(({ password_hash, ...u }) => (u.id === user.id ? { ...u, email: user.email } : u));
  await rpc("create_store", { p_data: db });
}

export const api = {
  get: (path) => request("GET", path),
  post: (path, body) => request("POST", path, body),
  patch: (path, body) => request("PATCH", path, body),
};
