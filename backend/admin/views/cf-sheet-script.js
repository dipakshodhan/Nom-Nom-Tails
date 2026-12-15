// The Apps Script the owner pastes into the community food Google Sheet. Every 5 minutes it pulls
// this month from the app (and last month during the first week) and writes:
//  - the month tab ("December 2026"): item, route, area, contact, package, kg per day, price and
//    delivery for each customer row (matched by the Customer name), adding rows for new customers;
//  - the payment log tab ("Payment Log Dec 2026"): all payments for the month.
// Rows that are only in the sheet are left alone. Formulas (totals, days, food total) are never touched.
export function sheetScript(api, key) {
  return `// Nom Nom Tails: keeps this sheet in step with the app's Community food section.
// Set up once: paste this into Extensions > Apps Script, Save, pick "setup" at the top and press Run.
const API = ${JSON.stringify(api)}
const KEY = ${JSON.stringify(key)}
const TZ = 'Asia/Kolkata'
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function setup() {
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'syncNow').forEach((t) => ScriptApp.deleteTrigger(t))
  ScriptApp.newTrigger('syncNow').timeBased().everyMinutes(5).create()
  syncNow()
}

function syncNow() {
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(30000)) return
  try {
    const now = new Date()
    const month = Utilities.formatDate(now, TZ, 'yyyy-MM')
    syncMonth(month)
    if (Number(Utilities.formatDate(now, TZ, 'd')) <= 7) {
      const [y, m] = month.split('-').map(Number)
      syncMonth(m === 1 ? (y - 1) + '-12' : y + '-' + String(m - 1).padStart(2, '0'))
    }
  } finally {
    lock.releaseLock()
  }
}

function syncMonth(month) {
  const res = UrlFetchApp.fetch(API + '/' + month, { headers: { 'x-sheet-key': KEY }, muteHttpExceptions: true })
  if (res.getResponseCode() !== 200) throw new Error('The app answered ' + res.getResponseCode() + '. Copy the script again from the app (Customers > Google Sheet sync).')
  const d = JSON.parse(res.getContentText()).data
  const ss = SpreadsheetApp.getActiveSpreadsheet()
  writeCalendar(ss, d)
  writePayments(ss, d)
}

const same = (a, b) => String(a).trim() === String(b).trim()
const key = (v) => String(v).trim().toLowerCase()

function writeCalendar(ss, d) {
  const n = d.dates.length
  let sh = ss.getSheetByName(d.title)
  const wanted = d.rows.filter((r) => r.isActive || r.days.some((k) => k > 0))
  if (!sh) {
    if (!wanted.length) return
    sh = newMonthTab(ss, d)
  }
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String)
  const col = (name, fallback) => { const i = head.findIndex((h) => key(h) === key(name)); return i >= 0 ? i + 1 : fallback }
  const C = { total: col('Total (Kgs)', 7 + n), price: col('Price', 8 + n), days: col('Days', 9 + n), food: col('Food Total', 10 + n), delivery: col('Delivery Charges', 11 + n), deliveryTotal: col('Delivery Total', 12 + n) }
  // Data rows run from row 3 to the row before the first blank Customer cell (the totals row).
  const names = sh.getRange(3, 1, Math.max(sh.getLastRow() - 2, 1), 1).getValues().map((r) => r[0])
  let count = names.findIndex((v) => String(v).trim() === '')
  if (count < 0) count = names.length
  const rowOf = new Map()
  names.slice(0, count).forEach((v, i) => rowOf.set(key(v), 3 + i))
  const fresh = wanted.filter((r) => !rowOf.has(key(r.name)))
  if (fresh.length) {
    if (count === 0) { sh.insertRowsBefore(3, fresh.length) } else { sh.insertRowsBefore(3 + count - 1, fresh.length) }
    // New rows go just above the last customer row, inside the totals' SUM ranges.
    const at = count === 0 ? 3 : 3 + count - 1
    const moved = new Map()
    rowOf.forEach((row, name) => moved.set(name, row >= at ? row + fresh.length : row))
    moved.forEach((row, name) => rowOf.set(name, row))
    fresh.forEach((r, i) => rowOf.set(key(r.name), at + i))
    const model = at + fresh.length // any existing row with the formulas
    for (const c of [C.total, C.days, C.food, C.deliveryTotal]) {
      const f = count ? sh.getRange(model, c).getFormulaR1C1() : ''
      const fallback = { [C.total]: '=SUM(RC[-' + n + ']:RC[-1])', [C.days]: '=COUNTIF(RC[-' + (n + 2) + ']:RC[-3],">0")', [C.food]: '=R[0]C[-2]*R[0]C[-3]', [C.deliveryTotal]: '=RC[-1]*RC[-3]' }[c]
      sh.getRange(at, c, fresh.length, 1).setFormulaR1C1(f || fallback)
    }
    count += fresh.length
  }
  const width = 6 + n
  const block = sh.getRange(3, 1, count, width)
  const vals = block.getValues()
  const price = sh.getRange(3, C.price, count, 1).getValues()
  const deliv = sh.getRange(3, C.delivery, count, 1).getValues()
  let changed = false
  for (const r of d.rows) {
    const row = rowOf.get(key(r.name))
    if (!row) continue
    const v = vals[row - 3]
    const put = (i, x) => { if (!same(v[i], x)) { v[i] = x; changed = true } }
    put(0, r.name); put(1, r.area); put(3, r.item); put(4, r.route); put(5, r.package)
    if (r.contact && !same(v[2], r.contact)) put(2, r.contact)
    r.days.forEach((kg, i) => {
      const was = v[6 + i] === '' ? 0 : Number(v[6 + i])
      if (was !== kg) { v[6 + i] = kg === 0 ? '' : kg; changed = true }
    })
    if (Number(price[row - 3][0] || 0) !== r.price) { price[row - 3][0] = r.price; changed = true }
    if (Number(deliv[row - 3][0] || 0) !== r.delivery) { deliv[row - 3][0] = r.delivery; changed = true }
  }
  if (!changed) return
  block.setValues(vals)
  sh.getRange(3, C.price, count, 1).setValues(price)
  sh.getRange(3, C.delivery, count, 1).setValues(deliv)
}

function newMonthTab(ss, d) {
  const n = d.dates.length
  const sh = ss.insertSheet(d.title, 0)
  const days = d.dates.map((x) => Number(x.slice(8)) + '-' + MON[Number(x.slice(5, 7)) - 1])
  const wd = d.dates.map((x) => WD[new Date(x + 'T00:00:00Z').getUTCDay()])
  sh.getRange(1, 1, 1, 12 + n).setValues([['Customer', 'Area', 'Contact', 'Item', 'Route', 'Package', ...days, 'Total (Kgs)', 'Price', 'Days', 'Food Total', 'Delivery Charges', 'Delivery Total']])
  sh.getRange(2, 7, 1, n).setValues([wd])
  sh.getRange(1, 1, 2, 12 + n).setFontWeight('bold')
  sh.setFrozenRows(2)
  sh.setFrozenColumns(2)
  // One placeholder customer row and the totals row, so the sums have a range to grow in.
  sh.getRange(3, 1).setValue('-')
  for (let c = 7; c <= 7 + n; c++) sh.getRange(4, c).setFormulaR1C1('=SUM(R3C:R[-1]C)')
  sh.getRange(4, 10 + n).setFormulaR1C1('=SUM(R3C:R[-1]C)')
  sh.getRange(4, 12 + n).setFormulaR1C1('=SUM(R3C:R[-1]C)')
  sh.getRange(3, 7 + n).setFormulaR1C1('=SUM(RC[-' + n + ']:RC[-1])')
  sh.getRange(3, 9 + n).setFormulaR1C1('=COUNTIF(RC[-' + (n + 2) + ']:RC[-3],">0")')
  sh.getRange(3, 10 + n).setFormulaR1C1('=RC[-2]*RC[-3]')
  sh.getRange(3, 12 + n).setFormulaR1C1('=RC[-1]*RC[-3]')
  sh.getRange(3, 8 + n, 2, 5).setNumberFormat('₹#,##0.00')
  return sh
}

function writePayments(ss, d) {
  const name = 'Payment Log ' + MON[Number(d.month.slice(5)) - 1] + ' ' + d.month.slice(0, 4)
  let sh = ss.getSheetByName(name)
  if (!sh) {
    if (!d.payments.length) return
    sh = ss.insertSheet(name)
    sh.getRange(1, 1, 1, 6).setValues([['Date', 'Customer', 'Amount', 'Payment Method', 'Transaction ID', 'Notes']]).setFontWeight('bold')
    sh.setFrozenRows(1)
  }
  const rows = d.payments.map((p) => {
    const [y, m, day] = p.date.split('-').map(Number)
    return [new Date(y, m - 1, day), p.customer, p.amount, p.method, p.reference, p.notes]
  })
  const last = Math.max(sh.getLastRow() - 1, 0)
  const old = last ? sh.getRange(2, 1, last, 6).getValues() : []
  const tz = Session.getScriptTimeZone()
  const text = (r) => r.map((x) => (x instanceof Date ? Utilities.formatDate(x, tz, 'yyyy-MM-dd') : String(x))).join('|')
  if (old.length === rows.length && old.every((r, i) => text(r) === text(rows[i]))) return
  if (last) sh.getRange(2, 1, last, 6).clearContent()
  if (rows.length) {
    sh.getRange(2, 1, rows.length, 6).setValues(rows)
    sh.getRange(2, 1, rows.length, 1).setNumberFormat('dd-MMM-yyyy')
    sh.getRange(2, 3, rows.length, 1).setNumberFormat('₹#,##0.00')
  }
}
`
}
