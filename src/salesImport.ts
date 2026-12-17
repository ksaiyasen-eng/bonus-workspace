// Turns a daily ERP sales export (cutstomer-4/sale/report-YYYY-MM-DD.xlsx) into pending pack-water bills.
// Confirmed by the owner 2026-12-17: the team's pack sales are the bills of one ERP customer account, imported as
// waiting for approval; the owner confirms who delivered before approving. Bills before IMPORT_FROM are paid from
// the owner's own Excel (10 Nov – 15 Dec 2026), so they are left out.
import type { Sale } from './rules.ts'
import type { State } from './store.ts'

export const NANY_CODE = 'V03RET001-5983-0326' // ຕົວແທນຈຳໜ່າຍ Nany Logistic (ນໍ້າແພັກ)
export const IMPORT_FROM = '2026-12-16'
// shortcut: fixed ERP product name -> app product id; other names are skipped and listed. Add a line when a product is added in Settings.
export const ERP_PRODUCT: Record<string, string> = {
  'Vari Purified ນ້ຳຕຸກຢາງ 250 ມລ (ແພັກ)': 'w250',
  'Vari Purified ນ້ຳຕຸກຢາງ 600 ມລ (ແພັກ)': 'w600',
  'Vari Purified ນ້ຳຕຸກຢາງ 2 ລິດ (ແພັກ)': 'w2l',
}
const COL = { date: 'ວັນທີຂາຍ', bill: 'ເລກທີບິນ', code: 'ລະຫັດລູກຄ້າ', price: 'ລາຄາຕໍ່ໜ່ວຍ', qty: 'ຈຳນວນທັງຫມົດ', product: 'ຜະລິດຕະພັນ', by: 'ທີມຂາຍ' }

/** Same bill line, whatever its price or id: a bill typed in by hand or later edited is still found. */
export const lineKey = (x: { billNo: string; productId: string }) => `${x.billNo.trim()}|${x.productId}`
const words = (t: string) => ` ${t.split(/[\s\-,:()]+/).filter(Boolean).join(' ')} `

export interface Picked { sales: Sale[]; already: number; early: number; unknown: string[]; noDriver: number }

/** Returns the new bills in the export, or a Lao message saying why the file cannot be used. */
export function pickBills(rows: string[][], s: State): Picked | { error: string } {
  const head = (rows[0] ?? []).map((h) => h.trim())
  const at = Object.fromEntries(Object.entries(COL).map(([k, name]) => [k, head.indexOf(name)])) as Record<keyof typeof COL, number>
  if (Object.values(at).some((i) => i < 0)) return { error: 'ໄຟລ໌ນີ້ບໍ່ແມ່ນລາຍງານການຂາຍຈາກ ERP (ຫົວຖັນບໍ່ຄົບ)' }

  // an imported bill later edited to another number or product keeps its id: a second row with that id would make every save fail
  const known = new Set([...s.sales.map(lineKey), ...s.sales.map((x) => x.id)])
  const out = new Map<string, Sale>()
  const unknown = new Set<string>()
  let already = 0, early = 0, noDriver = 0
  for (const r of rows.slice(1)) {
    const cell = (k: keyof typeof COL) => (r[at[k]] ?? '').trim()
    if (cell('code') !== NANY_CODE) continue
    const billNo = cell('bill')
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(cell('date')) // day/month/year, as the ERP writes it
    if (!m || +m[1] < 1 || +m[1] > 31 || +m[2] < 1 || +m[2] > 12) return { error: `ບິນ ${billNo || '?'} ມີວັນທີບໍ່ຖືກ (${cell('date')})` }
    const date = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
    if (date < IMPORT_FROM) { early++; continue }
    const qty = Number(cell('qty')), price = Number(cell('price'))
    if (!billNo || !Number.isInteger(qty) || qty < 1 || !(price >= 0)) return { error: `ບິນ ${billNo || '?'} ມີຈຳນວນ ຫຼື ລາຄາບໍ່ຖືກ` }
    const productId = ERP_PRODUCT[cell('product')]
    if (!productId || !s.products.some((p) => p.id === productId && p.cat === 'water')) { unknown.add(cell('product')); continue }
    const key = lineKey({ billNo, productId })
    if (known.has(key) || known.has(`erp:${key}`)) { already++; continue }
    const prev = out.get(key)
    if (prev) { prev.qty += qty; continue } // the same product twice on one bill
    // the driver who recorded the bill is only a suggestion: the owner confirms it before approving.
    // Whole words only, so a short staff name does not match a longer name that contains it.
    const by = words(cell('by'))
    const drivers = s.staff.filter((x) => words(x.name).trim() && by.includes(words(x.name)))
    const transport = drivers.length === 1 ? drivers[0].id : ''
    if (!transport) noDriver++
    // a fixed id: two devices importing the same file save the same rows, and the merge keeps one
    out.set(key, { id: `erp:${key}`, billNo, date, cat: 'water', customerId: '', productId, qty, price, staff: { transport, onsite: '', follow: '', warehouse: '' }, status: 'pending' })
  }
  return { sales: [...out.values()], already, early, unknown: [...unknown], noDriver }
}
