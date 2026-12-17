import { useState } from 'react'
import { fmtDate, num } from '../rules.ts'
import { nameOf } from '../store.ts'
import { readXlsx } from '../xlsx.ts'
import { IMPORT_FROM, lineKey, pickBills, type Picked } from '../salesImport.ts'
import { Card, useApp } from '../ui.tsx'

/** Manager only: adds the Nany Logistic pack bills of an ERP sales export as bills waiting for approval. */
export function SaleImport() {
  const { s, set, toast } = useApp()
  const [picked, setPicked] = useState<Picked | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function pick(file?: File) {
    if (!file) return
    setBusy(true); setPicked(null); setErr('')
    try {
      const r = pickBills(await readXlsx(await file.arrayBuffer()), s)
      if ('error' in r) setErr(r.error); else setPicked(r)
    } catch {
      setErr('ອ່ານໄຟລ໌ບໍ່ໄດ້ ເລືອກໄຟລ໌ Excel (.xlsx) ທີ່ດາວໂຫຼດຈາກ ERP')
    } finally {
      setBusy(false)
    }
  }
  function add() {
    if (!picked) return
    // checked again against the data as it is now; a device that imported the same file elsewhere is caught by the fixed ids in the merge
    const fresh = (list: typeof s.sales) => { const have = new Set([...list.map(lineKey), ...list.map((x) => x.id)]); return picked.sales.filter((x) => !have.has(lineKey(x)) && !have.has(x.id)) }
    const count = fresh(s.sales).length
    set((cur) => ({ ...cur, sales: [...cur.sales, ...fresh(cur.sales)] }))
    toast(count ? `ນຳເຂົ້າ ${count} ລາຍການ ລໍຖ້າອະນຸມັດ` : 'ບິນເຫຼົ່ານີ້ມີຢູ່ແລ້ວ ບໍ່ໄດ້ເພີ່ມ')
    setPicked(null)
  }

  return (
    <Card title="ນຳເຂົ້າຈາກໄຟລ໌ຂາຍ ERP">
      <p className="muted" style={{ marginBottom: 12 }}>ເອົາສະເພາະບິນຂອງ Nany Logistic ຕັ້ງແຕ່ {fmtDate(IMPORT_FROM)} ເຂົ້າເປັນ ລໍຖ້າອະນຸມັດ · ນຳເຂົ້າໄຟລ໌ເກົ່າຊ້ຳໄດ້ ບິນທີ່ມີແລ້ວຈະຖືກຂ້າມ</p>
      <label className="btn" style={{ position: 'relative' }} aria-disabled={busy}>
        {busy ? 'ກຳລັງອ່ານ…' : 'ເລືອກໄຟລ໌ report-….xlsx'}
        <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={busy}
          style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', height: '100%' }}
          onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
      </label>
      {err && <p className="warn" role="alert" style={{ marginTop: 12 }}>{err}</p>}
      {picked && (
        <div className="note" style={{ marginTop: 12 }} role="alertdialog" aria-label="ຢືນຢັນການນຳເຂົ້າ">
          {picked.sales.length ? (
            <>
              <p><b>ພົບບິນໃໝ່ {picked.sales.length} ລາຍການ</b></p>
              <ul style={{ margin: '8px 0', paddingLeft: 18 }}>
                {picked.sales.map((x) => (
                  <li key={x.id}>{fmtDate(x.date)} · {x.billNo} · {nameOf(s.products, x.productId)} · {num(x.qty)} ແພັກ · ຂົນສົ່ງ: {x.staff.transport ? nameOf(s.staff, x.staff.transport) : <b>ຍັງບໍ່ໄດ້ເລືອກ</b>}</li>
                ))}
              </ul>
            </>
          ) : <p><b>ບໍ່ມີບິນໃໝ່ໃນໄຟລ໌ນີ້</b></p>}
          {picked.already > 0 && <p>ຂ້າມ {picked.already} ລາຍການ ເພາະມີແລ້ວ</p>}
          {picked.early > 0 && <p>ຂ້າມ {picked.early} ລາຍການ ກ່ອນວັນທີ {fmtDate(IMPORT_FROM)} (ຕິດຕາມໃນ Excel)</p>}
          {picked.noDriver > 0 && <p>{picked.noDriver} ລາຍການ ຫາພະນັກງານຂົນສົ່ງບໍ່ພົບ ເລືອກເອງກ່ອນຮັບຮອງ</p>}
          {picked.unknown.length > 0 && <p className="err">ສິນຄ້າທີ່ບໍ່ມີໃນແອັບ ບໍ່ໄດ້ນຳເຂົ້າ: {picked.unknown.join(', ')}</p>}
          <div className="row" style={{ marginTop: 8 }}>
            {picked.sales.length > 0 && <button className="btn btn-primary" onClick={add}>ນຳເຂົ້າ {picked.sales.length} ລາຍການ</button>}
            <button className="btn" onClick={() => setPicked(null)}>{picked.sales.length ? 'ຍົກເລີກ' : 'ປິດ'}</button>
          </div>
        </div>
      )}
    </Card>
  )
}
