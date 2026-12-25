import { Router } from 'express'
import { z } from 'zod'
import { one, query, tx, type Queryable } from '../db.js'
import { isValidDate, todayIST } from '../dates.js'
import { badRequest, conflict, noContent, notFound, ok, parse, parsePatch } from '../http.js'
import { round3 } from '../stock.js'

/** Suppliers, purchase orders, supplier bills and what's owed to them (owner only). */
export const adminPurchasesRouter = Router()

const date = z.string().refine(isValidDate, 'Pick a date')
const paise = z.number().int('Amounts are whole paise').min(0).max(1_000_000_000)
export const PAY_METHODS = ['CASH', 'UPI', 'BANK', 'CARD'] as const

// ---- Suppliers ----

const supplierBody = z.object({
  name: z.string().trim().min(1, 'Give the supplier a name').max(100),
  phone: z.string().trim().max(20).nullable().optional(),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .max(15)
    .refine((v) => v === '' || /^[0-9]{2}[A-Z0-9]{13}$/.test(v), 'A GSTIN has 15 letters and numbers, starting with the state code')
    .nullable()
    .optional(),
  address: z.string().trim().max(300).default(''),
  notes: z.string().trim().max(500).default(''),
  isActive: z.boolean().default(true),
})

const supplierJson = (s: any) => ({
  id: s.id,
  name: s.name,
  phone: s.phone,
  gstin: s.gstin,
  address: s.address,
  notes: s.notes,
  isActive: s.is_active,
  billed: s.billed ?? 0,
  paid: s.paid ?? 0,
  owed: (s.billed ?? 0) - (s.paid ?? 0),
  openOrders: s.open_orders ?? 0,
  lastBill: s.last_bill ?? null,
})

const SUPPLIER_SELECT = `SELECT s.*,
    (SELECT COALESCE(SUM(total), 0) FROM purchases p WHERE p.supplier_id = s.id AND p.status = 'RECEIVED')::bigint AS billed,
    (SELECT COALESCE(SUM(amount), 0) FROM supplier_payments sp WHERE sp.supplier_id = s.id)::bigint AS paid,
    (SELECT COUNT(*) FROM purchases p WHERE p.supplier_id = s.id AND p.status = 'ORDERED')::int AS open_orders,
    (SELECT MAX(bill_date) FROM purchases p WHERE p.supplier_id = s.id AND p.status = 'RECEIVED') AS last_bill
  FROM suppliers s`

adminPurchasesRouter.get('/suppliers', async (_req, res) => {
  ok(res, (await query(`${SUPPLIER_SELECT} ORDER BY s.is_active DESC, lower(s.name)`)).map(supplierJson))
})

async function checkSupplierName(name: string, id?: string) {
  if (await one("SELECT 1 FROM suppliers WHERE lower(name) = lower($1) AND id <> COALESCE($2, '')", [name, id ?? null])) {
    throw conflict('You already have a supplier with this name.', [{ path: 'name', message: 'Name already used' }])
  }
}

adminPurchasesRouter.post('/suppliers', async (req, res) => {
  const b = parse(supplierBody, req.body)
  await checkSupplierName(b.name)
  const row = await one(
    'INSERT INTO suppliers (name, phone, gstin, address, notes, is_active) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
    [b.name, b.phone || null, b.gstin || null, b.address, b.notes, b.isActive],
  )
  ok(res, supplierJson(await one(`${SUPPLIER_SELECT} WHERE s.id = $1`, [row.id])), 201)
})

adminPurchasesRouter.patch('/suppliers/:id', async (req, res) => {
  const cur = await one('SELECT * FROM suppliers WHERE id = $1', [req.params.id])
  if (!cur) throw notFound('Supplier not found')
  const b = parsePatch(supplierBody.partial(), req.body)
  if (b.name) await checkSupplierName(b.name, cur.id)
  await query(
    'UPDATE suppliers SET name = $2, phone = $3, gstin = $4, address = $5, notes = $6, is_active = $7, updated_at = now() WHERE id = $1',
    [
      cur.id,
      b.name ?? cur.name,
      b.phone === undefined ? cur.phone : b.phone || null,
      b.gstin === undefined ? cur.gstin : b.gstin || null,
      b.address ?? cur.address,
      b.notes ?? cur.notes,
      b.isActive ?? cur.is_active,
    ],
  )
  ok(res, supplierJson(await one(`${SUPPLIER_SELECT} WHERE s.id = $1`, [cur.id])))
})

adminPurchasesRouter.delete('/suppliers/:id', async (req, res) => {
  const cur = await one('SELECT id FROM suppliers WHERE id = $1', [req.params.id])
  if (!cur) throw notFound('Supplier not found')
  const used = await one('SELECT 1 FROM purchases WHERE supplier_id = $1 UNION ALL SELECT 1 FROM supplier_payments WHERE supplier_id = $1 LIMIT 1', [cur.id])
  if (used) {
    await query('UPDATE suppliers SET is_active = FALSE, updated_at = now() WHERE id = $1', [cur.id])
    return ok(res, { removed: false, switchedOff: true })
  }
  await query('DELETE FROM suppliers WHERE id = $1', [cur.id])
  noContent(res)
})

// ---- Purchase orders and bills ----

const lineBody = z.object({
  itemId: z.string().nullable().optional(),
  description: z.string().trim().max(120).default(''),
  qty: z.number().positive('Enter a quantity').max(1_000_000),
  unit: z.string().trim().max(10).default(''),
  /** Price per unit before GST, in paise. */
  unitPrice: paise,
  gstRate: z.number().min(0).max(40).default(0),
})

const purchaseBody = z.object({
  supplierId: z.string().min(1, 'Choose a supplier'),
  status: z.enum(['ORDERED', 'RECEIVED']),
  orderDate: date.optional(),
  billDate: date.nullable().optional(),
  dueDate: date.nullable().optional(),
  billNo: z.string().trim().max(60).default(''),
  notes: z.string().trim().max(500).default(''),
  lines: z.array(lineBody).min(1, 'Add at least one item').max(100),
})

/** Bills with how much of each is paid: payments for a bill first, then payments on account to the oldest bills. */
async function billsWithPaid(where: string, params: unknown[], db?: Queryable) {
  const bills = await query(
    `SELECT p.*, s.name AS supplier_name, s.phone AS supplier_phone, s.gstin AS supplier_gstin,
            (SELECT COUNT(*) FROM purchase_lines l WHERE l.purchase_id = p.id)::int AS line_count,
            (SELECT string_agg(l.description, ', ' ORDER BY l.sort_order) FROM purchase_lines l WHERE l.purchase_id = p.id) AS summary
       FROM purchases p JOIN suppliers s ON s.id = p.supplier_id ${where}
      ORDER BY COALESCE(p.bill_date, p.order_date) DESC, p.created_at DESC`,
    params,
    db,
  )
  const suppliers = [...new Set(bills.map((b) => b.supplier_id))]
  if (!suppliers.length) return []
  const [allBills, pays] = await Promise.all([
    query("SELECT id, supplier_id, total FROM purchases WHERE status = 'RECEIVED' AND supplier_id = ANY($1) ORDER BY bill_date, created_at", [suppliers], db),
    query('SELECT supplier_id, purchase_id, amount FROM supplier_payments WHERE supplier_id = ANY($1)', [suppliers], db),
  ])
  const paid = new Map<string, number>()
  for (const sup of suppliers) {
    const mine = allBills.filter((b) => b.supplier_id === sup)
    const ids = new Set(mine.map((b) => b.id))
    let onAccount = 0
    for (const p of pays.filter((x) => x.supplier_id === sup)) {
      if (p.purchase_id && ids.has(p.purchase_id)) paid.set(p.purchase_id, (paid.get(p.purchase_id) ?? 0) + p.amount)
      else onAccount += p.amount
    }
    // Overpaid bills pass the extra on; payments on account fill the oldest bills.
    for (const b of mine) {
      const have = paid.get(b.id) ?? 0
      if (have > b.total) {
        onAccount += have - b.total
        paid.set(b.id, b.total)
      }
    }
    for (const b of mine) {
      const room = b.total - (paid.get(b.id) ?? 0)
      const take = Math.min(room, onAccount)
      if (take > 0) {
        paid.set(b.id, (paid.get(b.id) ?? 0) + take)
        onAccount -= take
      }
    }
  }
  const today = todayIST()
  return bills.map((b) => {
    const p = b.status === 'RECEIVED' ? (paid.get(b.id) ?? 0) : 0
    const due = b.status === 'RECEIVED' ? b.total - p : 0
    return {
      id: b.id,
      number: b.number,
      status: b.status,
      supplier: { id: b.supplier_id, name: b.supplier_name, phone: b.supplier_phone, gstin: b.supplier_gstin },
      billNo: b.bill_no,
      orderDate: b.order_date,
      billDate: b.bill_date,
      dueDate: b.due_date,
      subtotal: b.subtotal,
      gstAmount: b.gst_amount,
      total: b.total,
      paid: p,
      due,
      payStatus: b.status !== 'RECEIVED' ? null : due <= 0 ? 'PAID' : p > 0 ? 'PART_PAID' : 'UNPAID',
      overdue: due > 0 && !!b.due_date && b.due_date < today,
      notes: b.notes,
      lineCount: b.line_count,
      summary: b.summary ?? '',
      createdAt: b.created_at,
    }
  })
}

async function purchaseDetail(id: string) {
  const [bill] = await billsWithPaid('WHERE p.id = $1', [id])
  if (!bill) throw notFound('Purchase not found')
  const [lines, payments] = await Promise.all([
    query(
      `SELECT l.*, i.name AS item_name, i.unit AS item_unit FROM purchase_lines l LEFT JOIN stock_items i ON i.id = l.stock_item_id
        WHERE l.purchase_id = $1 ORDER BY l.sort_order`,
      [id],
    ),
    query('SELECT * FROM supplier_payments WHERE purchase_id = $1 ORDER BY paid_on', [id]),
  ])
  return {
    ...bill,
    lines: lines.map((l) => ({
      id: l.id,
      itemId: l.stock_item_id,
      item: l.item_name,
      description: l.description,
      qty: Number(l.qty),
      unit: l.unit,
      unitPrice: l.unit_price,
      gstRate: Number(l.gst_rate),
      amount: l.amount,
      gstAmount: l.gst_amount,
    })),
    payments: payments.map(paymentJson),
  }
}

adminPurchasesRouter.get('/purchases', async (req, res) => {
  const where: string[] = []
  const params: unknown[] = []
  if (typeof req.query.status === 'string' && ['ORDERED', 'RECEIVED', 'CANCELLED'].includes(req.query.status)) {
    params.push(req.query.status)
    where.push(`p.status = $${params.length}`)
  }
  if (typeof req.query.supplierId === 'string') {
    params.push(req.query.supplierId)
    where.push(`p.supplier_id = $${params.length}`)
  }
  if (typeof req.query.from === 'string' && isValidDate(req.query.from)) {
    params.push(req.query.from)
    where.push(`COALESCE(p.bill_date, p.order_date) >= $${params.length}`)
  }
  if (typeof req.query.to === 'string' && isValidDate(req.query.to)) {
    params.push(req.query.to)
    where.push(`COALESCE(p.bill_date, p.order_date) <= $${params.length}`)
  }
  const list = await billsWithPaid(where.length ? `WHERE ${where.join(' AND ')}` : '', params)
  ok(res, list.slice(0, 300))
})

adminPurchasesRouter.get('/purchases/:id', async (req, res) => ok(res, await purchaseDetail(req.params.id)))

/** Writes a purchase's lines (replacing old ones) and, once received, its stock. */
async function saveLines(c: Queryable, purchaseId: string, b: z.infer<typeof purchaseBody>, userId: string) {
  await c.query('DELETE FROM purchase_lines WHERE purchase_id = $1', [purchaseId]) // its stock moves go with it
  const itemIds = [...new Set(b.lines.map((l) => l.itemId).filter(Boolean))] as string[]
  const items = itemIds.length ? (await c.query('SELECT id, name, unit FROM stock_items WHERE id = ANY($1)', [itemIds])).rows : []
  if (items.length !== itemIds.length) throw badRequest('One of the stock items no longer exists. Reload and try again.')
  let subtotal = 0
  let gst = 0
  for (const [i, l] of b.lines.entries()) {
    const item = items.find((x) => x.id === l.itemId)
    const description = l.description || item?.name
    if (!description) throw badRequest('Each line needs a stock item or a description.', [{ path: `lines.${i}.description`, message: 'Describe the item' }])
    const q = round3(l.qty)
    const amount = Math.round(q * l.unitPrice)
    const lineGst = Math.round((amount * l.gstRate) / 100)
    subtotal += amount
    gst += lineGst
    const line = (
      await c.query(
        `INSERT INTO purchase_lines (purchase_id, stock_item_id, description, qty, unit, unit_price, gst_rate, amount, gst_amount, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [purchaseId, item?.id ?? null, description, q, item?.unit ?? l.unit, l.unitPrice, l.gstRate, amount, lineGst, i],
      )
    ).rows[0]
    if (b.status === 'RECEIVED' && item) {
      await c.query(
        `INSERT INTO stock_moves (stock_item_id, moved_on, kind, qty, unit_cost, purchase_line_id, note, created_by)
         VALUES ($1, $2, 'PURCHASE', $3, $4, $5, $6, $7)`,
        [item.id, b.billDate, q, l.unitPrice, line.id, '', userId],
      )
      await c.query('UPDATE stock_items SET last_price = $2, gst_rate = $3, supplier_id = COALESCE(supplier_id, $4), updated_at = now() WHERE id = $1', [
        item.id,
        l.unitPrice,
        l.gstRate,
        b.supplierId,
      ])
    }
  }
  await c.query('UPDATE purchases SET subtotal = $2, gst_amount = $3, total = $4, updated_at = now() WHERE id = $1', [purchaseId, subtotal, gst, subtotal + gst])
}

function checkDates(b: z.infer<typeof purchaseBody>) {
  if (b.status === 'RECEIVED' && !b.billDate) b.billDate = todayIST()
  if (b.status === 'ORDERED') b.billDate = null
}

adminPurchasesRouter.post('/purchases', async (req, res) => {
  const b = parse(purchaseBody, req.body)
  checkDates(b)
  const sup = await one('SELECT id FROM suppliers WHERE id = $1', [b.supplierId])
  if (!sup) throw badRequest('Choose a supplier', [{ path: 'supplierId', message: 'Choose a supplier' }])
  const id = await tx(async (c) => {
    const row = (
      await c.query(
        `INSERT INTO purchases (supplier_id, status, bill_no, order_date, bill_date, due_date, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [b.supplierId, b.status, b.billNo, b.orderDate ?? b.billDate ?? todayIST(), b.billDate ?? null, b.dueDate ?? null, b.notes, req.user!.id],
      )
    ).rows[0]
    await saveLines(c, row.id, b, req.user!.id)
    return row.id as string
  })
  ok(res, await purchaseDetail(id), 201)
})

/** Edits an order or bill. Marking an order RECEIVED (with the real quantities and prices) adds it to stock. */
adminPurchasesRouter.put('/purchases/:id', async (req, res) => {
  const cur = await one('SELECT * FROM purchases WHERE id = $1', [req.params.id])
  if (!cur) throw notFound('Purchase not found')
  if (cur.status === 'CANCELLED') throw badRequest('This order was cancelled.')
  const b = parse(purchaseBody, req.body)
  checkDates(b)
  if (cur.status === 'RECEIVED' && b.status === 'ORDERED') throw badRequest('A received bill can’t go back to being an order. Delete it instead.')
  if (b.supplierId !== cur.supplier_id && (await one('SELECT 1 FROM supplier_payments WHERE purchase_id = $1', [cur.id]))) {
    throw badRequest('This bill has payments, so its supplier can’t change.')
  }
  await tx(async (c) => {
    await c.query(
      `UPDATE purchases SET supplier_id = $2, status = $3, bill_no = $4, order_date = $5, bill_date = $6, due_date = $7, notes = $8, updated_at = now() WHERE id = $1`,
      [cur.id, b.supplierId, b.status, b.billNo, b.orderDate ?? cur.order_date, b.billDate ?? null, b.dueDate ?? null, b.notes],
    )
    await saveLines(c, cur.id, b, req.user!.id)
  })
  ok(res, await purchaseDetail(cur.id))
})

/** Deletes a bill or order (and the stock it added). Bills with payments must have them removed first. */
adminPurchasesRouter.delete('/purchases/:id', async (req, res) => {
  const cur = await one('SELECT id, status FROM purchases WHERE id = $1', [req.params.id])
  if (!cur) throw notFound('Purchase not found')
  if (await one('SELECT 1 FROM supplier_payments WHERE purchase_id = $1', [cur.id])) {
    throw badRequest('This bill has payments recorded against it. Delete those payments first.')
  }
  await query('DELETE FROM purchases WHERE id = $1', [cur.id])
  noContent(res)
})

adminPurchasesRouter.post('/purchases/:id/cancel', async (req, res) => {
  const cur = await one('SELECT id, status FROM purchases WHERE id = $1', [req.params.id])
  if (!cur) throw notFound('Purchase not found')
  if (cur.status !== 'ORDERED') throw badRequest('Only an order that hasn’t arrived can be cancelled.')
  await query("UPDATE purchases SET status = 'CANCELLED', updated_at = now() WHERE id = $1", [cur.id])
  ok(res, await purchaseDetail(cur.id))
})

// ---- Payments to suppliers ----

function paymentJson(p: any) {
  return {
    id: p.id,
    supplierId: p.supplier_id,
    supplier: p.supplier_name ?? undefined,
    purchaseId: p.purchase_id,
    purchaseNumber: p.purchase_number ?? undefined,
    amount: p.amount,
    paidOn: p.paid_on,
    method: p.method,
    reference: p.reference,
    note: p.note,
    createdAt: p.created_at,
  }
}

adminPurchasesRouter.get('/supplier-payments', async (req, res) => {
  const params: unknown[] = []
  let where = ''
  if (typeof req.query.supplierId === 'string') {
    params.push(req.query.supplierId)
    where = 'WHERE sp.supplier_id = $1'
  }
  const rows = await query(
    `SELECT sp.*, s.name AS supplier_name, p.number AS purchase_number FROM supplier_payments sp
       JOIN suppliers s ON s.id = sp.supplier_id LEFT JOIN purchases p ON p.id = sp.purchase_id
       ${where} ORDER BY sp.paid_on DESC, sp.created_at DESC LIMIT 300`,
    params,
  )
  ok(res, rows.map(paymentJson))
})

adminPurchasesRouter.post('/supplier-payments', async (req, res) => {
  const b = parse(
    z.object({
      supplierId: z.string().min(1, 'Choose a supplier'),
      purchaseId: z.string().nullable().optional(),
      amount: paise.refine((v) => v > 0, 'Enter the amount paid'),
      paidOn: date.optional(),
      method: z.enum(PAY_METHODS),
      reference: z.string().trim().max(100).default(''),
      note: z.string().trim().max(300).default(''),
    }),
    req.body,
  )
  // Locks the bill, so two payments saved at the same moment can't both pass the amount check.
  const row = await tx(async (db) => {
    if (!(await one('SELECT 1 FROM suppliers WHERE id = $1', [b.supplierId], db))) throw notFound('Supplier not found')
    if (b.purchaseId) {
      const bill = await one(
        `SELECT p.supplier_id, p.status, p.total, COALESCE((SELECT SUM(sp.amount) FROM supplier_payments sp WHERE sp.purchase_id = p.id), 0)::bigint AS paid
           FROM purchases p WHERE p.id = $1 FOR UPDATE`,
        [b.purchaseId],
        db,
      )
      if (!bill || bill.supplier_id !== b.supplierId) throw badRequest('That bill belongs to a different supplier.')
      if (bill.status !== 'RECEIVED') throw badRequest('Record the bill as received before paying it. To pay in advance, pay on account.')
      // A typo (an extra zero) would put money in the books that never left: a bill is paid at most in full.
      const due = Math.max(0, Number(bill.total) - Number(bill.paid))
      if (b.amount > due) {
        throw badRequest(
          due === 0 ? 'This bill is already paid in full. To pay in advance, pay on account.' : `Only ₹${(due / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })} is still due on this bill. To pay more in advance, pay on account.`,
          [{ path: 'amount', message: 'More than the bill' }],
        )
      }
    }
    return one(
      `INSERT INTO supplier_payments (supplier_id, purchase_id, amount, paid_on, method, reference, note, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [b.supplierId, b.purchaseId || null, b.amount, b.paidOn ?? todayIST(), b.method, b.reference, b.note, req.user!.id],
      db,
    )
  })
  ok(res, paymentJson(row), 201)
})

adminPurchasesRouter.delete('/supplier-payments/:id', async (req, res) => {
  const r = await query('DELETE FROM supplier_payments WHERE id = $1 RETURNING id', [req.params.id])
  if (!r.length) throw notFound('Payment not found')
  noContent(res)
})

// ---- What's owed ----

adminPurchasesRouter.get('/payables', async (_req, res) => {
  const [suppliers, unpaid] = await Promise.all([
    query(`${SUPPLIER_SELECT} WHERE s.is_active OR EXISTS (SELECT 1 FROM purchases p WHERE p.supplier_id = s.id) ORDER BY lower(s.name)`),
    billsWithPaid("WHERE p.status = 'RECEIVED'", []),
  ])
  const open = unpaid.filter((b) => b.due > 0).sort((a, b) => String(a.dueDate ?? a.billDate).localeCompare(String(b.dueDate ?? b.billDate)))
  const list = suppliers.map(supplierJson)
  ok(res, {
    totalOwed: list.reduce((n, s) => n + Math.max(0, s.owed), 0),
    overdue: open.filter((b) => b.overdue).reduce((n, b) => n + b.due, 0),
    suppliers: list.filter((s) => s.owed !== 0),
    bills: open,
  })
})
