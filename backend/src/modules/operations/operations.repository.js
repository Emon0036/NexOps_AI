/** Parameterized tenant repository for Phase 05. */

export async function findProduct(db, businessId, id) {
  const [rows] = await db.execute('SELECT * FROM products WHERE business_id=? AND id=?', [
    businessId,
    id,
  ]);
  return rows[0] ?? null;
}
export async function insertProduct(db, businessId, input) {
  const [r] = await db.execute(
    `INSERT INTO products
    (business_id,name,sku,category,description,price,cost,stock_qty,low_stock_at,status)
    VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [
      businessId,
      input.name,
      input.sku,
      input.category ?? null,
      input.description ?? null,
      input.price,
      input.cost ?? null,
      input.stockQty ?? 0,
      input.lowStockAt ?? 5,
      input.status ?? 'active',
    ],
  );
  return String(r.insertId);
}
export async function updateProduct(db, businessId, id, input) {
  const map = {
    name: 'name',
    sku: 'sku',
    category: 'category',
    description: 'description',
    price: 'price',
    cost: 'cost',
    stockQty: 'stock_qty',
    lowStockAt: 'low_stock_at',
    status: 'status',
  };
  const fields = Object.keys(input).filter((k) => Object.hasOwn(map, k));
  if (!fields.length) return;
  await db.execute(
    `UPDATE products SET ${fields.map((k) => `${map[k]}=?`).join(',')} WHERE business_id=? AND id=?`,
    [...fields.map((k) => input[k]), businessId, id],
  );
}
export async function listProducts(db, businessId, { search, status, page = 1, pageSize = 20 }) {
  const clauses = ['business_id=?'];
  const params = [businessId];
  if (status && ['active', 'draft', 'archived'].includes(status)) {
    clauses.push('status=?');
    params.push(status);
  }
  if (search) {
    clauses.push('(name LIKE ? OR sku LIKE ? OR category LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  const where = clauses.join(' AND ');
  const [[count]] = await db.execute(`SELECT COUNT(*) count FROM products WHERE ${where}`, params);
  const [rows] = await db.execute(
    `SELECT * FROM products WHERE ${where} ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { items: rows, total: Number(count.count), page, pageSize };
}

export async function findCustomer(db, businessId, id) {
  const [rows] = await db.execute('SELECT * FROM customers WHERE business_id=? AND id=?', [
    businessId,
    id,
  ]);
  return rows[0] ?? null;
}
export async function insertCustomer(db, businessId, input) {
  const [r] = await db.execute(
    `INSERT INTO customers
    (business_id,name,phone,email,city,area,notes,status) VALUES (?,?,?,?,?,?,?,?)`,
    [
      businessId,
      input.name,
      input.phone ?? null,
      input.email ?? null,
      input.city ?? null,
      input.area ?? null,
      input.notes ?? null,
      input.status ?? 'new',
    ],
  );
  return String(r.insertId);
}
export async function updateCustomer(db, businessId, id, input) {
  const map = {
    name: 'name',
    phone: 'phone',
    email: 'email',
    city: 'city',
    area: 'area',
    notes: 'notes',
    status: 'status',
  };
  const fields = Object.keys(input).filter((k) => Object.hasOwn(map, k));
  if (!fields.length) return;
  await db.execute(
    `UPDATE customers SET ${fields.map((k) => `${map[k]}=?`).join(',')} WHERE business_id=? AND id=?`,
    [...fields.map((k) => input[k]), businessId, id],
  );
}
export async function listCustomers(db, businessId, { search, status, page = 1, pageSize = 20 }) {
  const clauses = ['business_id=?'];
  const params = [businessId];
  if (status) {
    clauses.push('status=?');
    params.push(status);
  }
  if (search) {
    clauses.push('(name LIKE ? OR phone LIKE ? OR email LIKE ? OR city LIKE ? OR area LIKE ?)');
    params.push(...Array(5).fill(`%${search}%`));
  }
  const where = clauses.join(' AND ');
  const [[count]] = await db.execute(`SELECT COUNT(*) count FROM customers WHERE ${where}`, params);
  const [rows] = await db.execute(
    `SELECT * FROM customers WHERE ${where} ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { items: rows, total: Number(count.count), page, pageSize };
}

export async function lockCustomer(conn, businessId, id) {
  const [rows] = await conn.execute(
    'SELECT id FROM customers WHERE business_id=? AND id=? FOR UPDATE',
    [businessId, id],
  );
  return rows[0] ?? null;
}
export async function lockProduct(conn, businessId, id) {
  const [rows] = await conn.execute(
    "SELECT * FROM products WHERE business_id=? AND id=? AND status<> 'archived' FOR UPDATE",
    [businessId, id],
  );
  return rows[0] ?? null;
}
export async function adjustProductStock(conn, businessId, id, qty) {
  await conn.execute('UPDATE products SET stock_qty=stock_qty+? WHERE business_id=? AND id=?', [
    qty,
    businessId,
    id,
  ]);
}
export async function insertMovement(
  conn,
  { businessId, productId, deltaQty, reason, actorUserId, orderId = null },
) {
  await conn.execute(
    `INSERT INTO inventory_movements
 (business_id,product_id,delta_qty,reason,actor_user_id,order_id) VALUES (?,?,?,?,?,?)`,
    [businessId, productId, deltaQty, reason, actorUserId, orderId],
  );
}
export async function listInventory(db, businessId, { search, page = 1, pageSize = 100 }) {
  const clauses = ['business_id=?', "status<> 'archived'"];
  const params = [businessId];
  if (search) {
    clauses.push('(name LIKE ? OR sku LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }
  const where = clauses.join(' AND ');
  const [[count]] = await db.execute(`SELECT COUNT(*) count FROM products WHERE ${where}`, params);
  const [rows] = await db.execute(
    `SELECT * FROM products WHERE ${where} ORDER BY stock_qty ASC,name ASC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { items: rows, total: Number(count.count), page, pageSize };
}

export async function findOrderByRequest(conn, businessId, requestKey) {
  if (!requestKey) return null;
  const [rows] = await conn.execute('SELECT * FROM orders WHERE business_id=? AND request_key=?', [
    businessId,
    requestKey,
  ]);
  return rows[0] ?? null;
}
export async function insertOrder(
  conn,
  {
    businessId,
    customerId,
    orderNumber,
    status = 'pending',
    paymentStatus = 'pending',
    paymentMethod = 'COD',
    subtotal,
    discount,
    deliveryFee,
    total,
    requestKey,
  },
) {
  const [r] = await conn.execute(
    `INSERT INTO orders
   (business_id,customer_id,order_number,status,payment_status,payment_method,subtotal,discount,delivery_fee,total,currency,request_key)
   VALUES (?,?,?,?,?,?,?,?,?,?, 'BDT', ?)`,
    [
      businessId,
      customerId,
      orderNumber,
      status,
      paymentStatus,
      paymentMethod,
      subtotal,
      discount,
      deliveryFee,
      total,
      requestKey ?? null,
    ],
  );
  return String(r.insertId);
}
export async function insertOrderItem(
  conn,
  { businessId, orderId, productId, productName, quantity, unitPrice, lineTotal },
) {
  await conn.execute(
    `INSERT INTO order_items
 (business_id,order_id,product_id,product_name,quantity,unit_price,line_total) VALUES (?,?,?,?,?,?,?)`,
    [businessId, orderId, productId, productName, quantity, unitPrice, lineTotal],
  );
}
export async function findOrder(db, businessId, id) {
  const [rows] = await db.execute('SELECT * FROM orders WHERE business_id=? AND id=?', [
    businessId,
    id,
  ]);
  return rows[0] ?? null;
}
export async function lockOrder(conn, businessId, id) {
  const [rows] = await conn.execute(
    'SELECT * FROM orders WHERE business_id=? AND id=? FOR UPDATE',
    [businessId, id],
  );
  return rows[0] ?? null;
}
export async function listOrderItems(db, businessId, orderId) {
  const [rows] = await db.execute(
    'SELECT * FROM order_items WHERE business_id=? AND order_id=? ORDER BY id',
    [businessId, orderId],
  );
  return rows;
}
export async function listOrders(db, businessId, { search, status, page = 1, pageSize = 20 }) {
  const clauses = ['o.business_id=?'];
  const params = [businessId];
  if (status) {
    clauses.push('o.status=?');
    params.push(status);
  }
  if (search) {
    clauses.push('(o.order_number LIKE ? OR c.name LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }
  const where = clauses.join(' AND ');
  const [[count]] = await db.execute(
    `SELECT COUNT(*) count FROM orders o JOIN customers c ON c.business_id=o.business_id AND c.id=o.customer_id WHERE ${where}`,
    params,
  );
  const [rows] = await db.execute(
    `SELECT o.*,c.name AS customer_name FROM orders o JOIN customers c ON c.business_id=o.business_id AND c.id=o.customer_id
    WHERE ${where} ORDER BY o.created_at DESC,o.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { items: rows, total: Number(count.count), page, pageSize };
}
export async function updateOrderStatus(conn, businessId, id, status) {
  await conn.execute('UPDATE orders SET status=? WHERE business_id=? AND id=?', [
    status,
    businessId,
    id,
  ]);
}
export async function updatePaymentStatus(conn, businessId, id, status) {
  await conn.execute('UPDATE orders SET payment_status=? WHERE business_id=? AND id=?', [
    status,
    businessId,
    id,
  ]);
}

export async function insertExpense(db, businessId, input) {
  const [r] = await db.execute(
    `INSERT INTO expenses
 (business_id,amount,category,expense_date,note) VALUES (?,?,?,?,?)`,
    [businessId, input.amount, input.category, input.expenseDate, input.note ?? null],
  );
  return String(r.insertId);
}
export async function findExpense(db, businessId, id) {
  const [rows] = await db.execute('SELECT * FROM expenses WHERE business_id=? AND id=?', [
    businessId,
    id,
  ]);
  return rows[0] ?? null;
}
export async function updateExpense(db, businessId, id, input) {
  const map = { amount: 'amount', category: 'category', expenseDate: 'expense_date', note: 'note' };
  const fields = Object.keys(input).filter((k) => Object.hasOwn(map, k));
  if (!fields.length) return;
  await db.execute(
    `UPDATE expenses SET ${fields.map((k) => `${map[k]}=?`).join(',')} WHERE business_id=? AND id=?`,
    [...fields.map((k) => input[k]), businessId, id],
  );
}
export async function deleteExpense(db, businessId, id) {
  const [r] = await db.execute('DELETE FROM expenses WHERE business_id=? AND id=?', [
    businessId,
    id,
  ]);
  return r.affectedRows > 0;
}
export async function listExpenses(db, businessId, { search, page = 1, pageSize = 20 }) {
  const clauses = ['business_id=?'];
  const params = [businessId];
  if (search) {
    clauses.push('(category LIKE ? OR note LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }
  const where = clauses.join(' AND ');
  const [[count]] = await db.execute(`SELECT COUNT(*) count FROM expenses WHERE ${where}`, params);
  const [rows] = await db.execute(
    `SELECT * FROM expenses WHERE ${where} ORDER BY expense_date DESC,id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { items: rows, total: Number(count.count), page, pageSize };
}

export const MAX_INVENTORY_ALERTS = 100;

/** Active products at or below their own low-stock level; out of stock first. */
export async function inventoryAlerts(db, businessId) {
  const [rows] = await db.execute(
    `SELECT id, name, sku, stock_qty, low_stock_at FROM products
      WHERE business_id=? AND status='active' AND stock_qty<=low_stock_at
      ORDER BY stock_qty ASC, name ASC, id ASC LIMIT ?`,
    [businessId, String(MAX_INVENTORY_ALERTS)],
  );
  const [[counts]] = await db.execute(
    `SELECT COALESCE(SUM(stock_qty=0),0) AS out_of_stock,
            COALESCE(SUM(stock_qty>0 AND stock_qty<=low_stock_at),0) AS low_stock
       FROM products WHERE business_id=? AND status='active'`,
    [businessId],
  );
  return { rows, outOfStock: Number(counts.out_of_stock), lowStock: Number(counts.low_stock) };
}
