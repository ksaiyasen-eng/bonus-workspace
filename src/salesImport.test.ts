import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import { readXlsx } from './xlsx.ts'
import { pickBills, NANY_CODE } from './salesImport.ts'
import { emptyState } from './store.ts'

const HEAD = ['ລຳດັບ', 'ວັນທີຂາຍ', 'ເລກທີບິນ', 'ລະຫັດລູກຄ້າ', 'ລາຄາຕໍ່ໜ່ວຍ', 'ຈຳນວນທັງຫມົດ', 'ຜະລິດຕະພັນ', 'ທີມຂາຍ']
const P2L = 'Vari Purified ນ້ຳຕຸກຢາງ 2 ລິດ (ແພັກ)'
const row = (date: string, bill: string, code: string, price: string, qty: string, product = P2L, by = 'ບັນທຶກໂດຍ ທ້າວ ກາ - ໂຊເຟີ') => ['1', date, bill, code, price, qty, product, by]
function state() {
  const s = emptyState()
  s.staff = [{ id: 'k', name: 'ກາ' }, { id: 'b', name: 'ບີ' }]
  return s
}

test('takes only the Nany Logistic account, from 16 Dec, as pending bills with the recording driver suggested', () => {
  const r = pickBills([HEAD,
    row('16/12/2026, 10:44', 'ORD-1', NANY_CODE, '51000', '10'),
    row('16/12/2026, 10:45', 'ORD-2', 'OTHER-CODE', '51000', '3'),
    row('15/12/2026, 09:00', 'ORD-0', NANY_CODE, '51000', '4'),
    row('17/12/2026, 08:00', 'ORD-3', NANY_CODE, '41000', '2', 'Vari pH8+ ນ້ຳຕຸກຢາງ 500 ມລ (ແພັກ)'),
  ], state())
  assert.ok(!('error' in r))
  assert.equal(r.sales.length, 1)
  assert.deepEqual(r.sales[0], { id: 'erp:ORD-1|w2l', billNo: 'ORD-1', date: '2026-12-16', cat: 'water', customerId: '', productId: 'w2l', qty: 10, price: 51000, staff: { transport: 'k', onsite: '', follow: '', warehouse: '' }, status: 'pending' })
  assert.equal(r.early, 1)
  assert.deepEqual(r.unknown, ['Vari pH8+ ນ້ຳຕຸກຢາງ 500 ມລ (ແພັກ)'])
})

test('importing the same file twice adds nothing; the same product twice on one bill is summed', () => {
  const s = state()
  const rows = [HEAD, row('16/12/2026, 10:44', 'ORD-1', NANY_CODE, '51000', '10'), row('16/12/2026, 10:44', 'ORD-1', NANY_CODE, '51000', '2')]
  const first = pickBills(rows, s)
  assert.ok(!('error' in first))
  assert.equal(first.sales[0].qty, 12)
  s.sales = first.sales
  const again = pickBills(rows, s)
  assert.ok(!('error' in again))
  assert.equal(again.sales.length, 0)
  assert.equal(again.already, 2)
})

test('a bill already in the app is skipped even after its price was edited', () => {
  const s = state()
  s.sales = [{ id: 'typed', billNo: 'ORD-1', date: '2026-12-16', cat: 'water', customerId: '', productId: 'w2l', qty: 10, price: 52000, staff: { transport: 'k', onsite: '', follow: '', warehouse: '' }, status: 'pending' }]
  const r = pickBills([HEAD, row('16/12/2026, 10:44', 'ORD-1', NANY_CODE, '51000', '10')], s)
  assert.ok(!('error' in r))
  assert.equal(r.sales.length, 0)
  assert.equal(r.already, 1)
})

test('an imported bill edited to another product is not imported again under the same id', () => {
  const s = state()
  const rows = [HEAD, row('16/12/2026, 10:44', 'ORD-1', NANY_CODE, '51000', '10')]
  const first = pickBills(rows, s)
  assert.ok(!('error' in first))
  s.sales = first.sales.map((x) => ({ ...x, productId: 'w600' }))
  const again = pickBills(rows, s)
  assert.ok(!('error' in again))
  assert.equal(again.sales.length, 0)
})

test('a short staff name does not match a longer name that contains it', () => {
  const s = state()
  s.staff = [{ id: 'kaew', name: 'ແກ້ວ' }]
  const r = pickBills([HEAD, row('16/12/2026, 1:00', 'ORD-8', NANY_CODE, '51000', '1', P2L, 'ບັນທຶກໂດຍ ແກ້ວມະນີ')], s)
  assert.ok(!('error' in r))
  assert.equal(r.sales[0].staff.transport, '')
  const ok = pickBills([HEAD, row('16/12/2026, 1:00', 'ORD-8', NANY_CODE, '51000', '1', P2L, 'ບັນທຶກໂດຍ ທ້າວ ແກ້ວ - ໂຊເຟີ')], s)
  assert.ok(!('error' in ok))
  assert.equal(ok.sales[0].staff.transport, 'kaew')
})

test('a broken row before 16 Dec does not block the file; a month above 12 is refused', () => {
  const early = pickBills([HEAD, row('10/12/2026', 'ORD-0', NANY_CODE, 'x', '1.5'), row('16/12/2026', 'ORD-1', NANY_CODE, '51000', '1')], state())
  assert.ok(!('error' in early))
  assert.equal(early.sales.length, 1)
  assert.ok('error' in pickBills([HEAD, row('12/16/2026', 'ORD-1', NANY_CODE, '51000', '1')], state()))
})

test('a recorder matching no staff, or two, leaves the delivery person empty', () => {
  const r = pickBills([HEAD, row('16/12/2026, 1:00', 'ORD-9', NANY_CODE, '51000', '1', P2L, 'ບັນທຶກໂດຍ ກາ ແລະ ບີ')], state())
  assert.ok(!('error' in r))
  assert.equal(r.sales[0].staff.transport, '')
  assert.equal(r.noDriver, 1)
})

test('wrong file or broken row gives a message instead of bills', () => {
  assert.ok('error' in pickBills([['a', 'b']], state()))
  assert.ok('error' in pickBills([HEAD, row('16/12/2026', 'ORD-1', NANY_CODE, '51000', '1.5')], state()))
})

// a minimal .xlsx: one deflated sheet and one stored shared-strings file
function zip(files: Record<string, { data: string; deflate: boolean }>): ArrayBuffer {
  const parts: Buffer[] = [], central: Buffer[] = []
  let off = 0
  for (const [name, f] of Object.entries(files)) {
    const nm = Buffer.from(name), raw = Buffer.from(f.data), body = f.deflate ? deflateRawSync(raw) : raw
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(f.deflate ? 8 : 0, 8)
    local.writeUInt32LE(body.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nm.length, 26)
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(f.deflate ? 8 : 0, 10)
    c.writeUInt32LE(body.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42)
    parts.push(local, nm, body); central.push(c, nm); off += 30 + nm.length + body.length
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16)
  const all = Buffer.concat([...parts, cd, end])
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length)
}

test('reads an .xlsx: shared strings, numbers, inline text, empty and skipped cells, escaped characters', async () => {
  const buf = zip({
    'xl/sharedStrings.xml': { data: '<sst><si><t>ເລກທີບິນ</t></si><si><r><t>A &amp; </t></r><r><t/></r><r><t xml:space="preserve">B</t></r><rPh><t>yomi</t></rPh></si><si/><si><t>Z</t></si></sst>', deflate: false },
    'xl/worksheets/sheet1.xml': { data: '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2"><v>51000</v></c><c r="B2"/><c r="C2" t="inlineStr"><is><t>x&lt;y</t></is></c></row><row r="3"/><row r="4"><c r="A4" t="s"><v>3</v></c><c r="B4" t="s"><v>2</v></c></row></sheetData></worksheet>', deflate: true },
  })
  assert.deepEqual(await readXlsx(buf), [['ເລກທີບິນ', '', 'A & B'], ['51000', '', 'x<y'], [], ['Z', '']])
  await assert.rejects(readXlsx(new TextEncoder().encode('not a zip').buffer as ArrayBuffer), /not-xlsx/)
})
