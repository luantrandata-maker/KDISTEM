import { useRef, useState } from 'react'
import { Icon } from './Icon'
import { type Column, readRows, mapRows, downloadXlsx } from '../lib/sheet'

type Rec = Record<string, string> & { _line: number }

// Nút "Nhập Excel" + "Tải file mẫu". Cột được nhận theo tiêu đề (không cần đúng thứ tự), chấp nhận .xlsx và .csv.
// menu: gộp thành một nút "Nhập từ file ▾" (Chọn file Excel… · Tải file mẫu), chốt 15/12
// inMenu: hai mục đặt thẳng trong MoreMenu ⋯ (chốt 25/12: nhập file ít dùng, để hàng công cụ một dòng)
export default function ImportExcel({ label = 'Nhập Excel', templateLabel = 'Tải file mẫu', columns, template, sample = [], onRecords, onMessage, menu, inMenu }: {
  label?: string; templateLabel?: string; columns: Column[]; template: string; sample?: string[][]; menu?: boolean; inMenu?: boolean
  onRecords: (rows: Rec[]) => Promise<string>; onMessage: (msg: string, isError?: boolean) => void
}) {
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLDetailsElement>(null)
  async function pick(file: File) {
    setBusy(true)
    try {
      const { records, missing } = mapRows(await readRows(file), columns)
      if (missing.length) return onMessage(`Không tìm thấy cột: ${missing.join(', ')}. Hãy dùng “Tải file mẫu”.`, true)
      const rows = records.filter(r => columns.some(c => r[c.key]))
      if (!rows.length) return onMessage('File không có dòng dữ liệu nào.', true)
      onMessage(await onRecords(rows))
    } catch (e) {
      onMessage('Không đọc được file: ' + (e instanceof Error ? e.message : String(e)), true)
    } finally { setBusy(false) }
  }
  const input = <input type="file" hidden accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" disabled={busy}
    onChange={e => { const f = e.target.files?.[0]; box.current?.removeAttribute('open'); e.currentTarget.closest('details')?.removeAttribute('open'); if (f) pick(f); e.target.value = '' }} />
  if (inMenu) return <>
    <label className="impitem">{busy ? 'Đang nhập…' : label + '…'}{input}</label>
    <button type="button" onClick={() => downloadXlsx(template, columns, sample)}>{templateLabel}</button>
  </>
  if (menu) return <details ref={box} className="distmore impmenu">
    <summary aria-label={label}><Icon n="upload" size={15} /> {busy ? 'Đang nhập…' : label} ▾</summary>
    <div className="distmenu"><label className="impitem">Chọn file Excel…{input}</label>
      <button type="button" onClick={() => { box.current?.removeAttribute('open'); downloadXlsx(template, columns, sample) }}>{templateLabel}</button></div></details>
  return (
    <>
      <label className={'filebtn' + (busy ? ' busy' : '')}>{busy ? 'Đang nhập…' : label}
        <input type="file" hidden accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" disabled={busy}
          onChange={e => { const f = e.target.files?.[0]; if (f) pick(f); e.target.value = '' }} />
      </label>
      <button type="button" onClick={() => downloadXlsx(template, columns, sample)}>{templateLabel}</button>
    </>
  )
}
