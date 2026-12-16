import { useEffect, useRef, useState } from 'react'
import type { Year } from '../lib/year'

// Nút chọn năm học / học kỳ trên thanh trên cùng (chốt 10/12, thay ô ở menu trái).
// mode 'year': màn theo cả năm học (Lớp học, Học sinh, Phân công) → chỉ chọn năm học.
// mode 'term': màn theo từng học kỳ (Thời khoá biểu, Lịch dạy, Lịch học) → chọn năm học · học kỳ.
// Màn khác (phân hệ 1…) không hiện nút này: App không vẽ khi yearMode trả null.
export function TermChip({ mode, years, year, onSelect, onManage }: {
  mode: 'year' | 'term'; years: Year[]; year: Year | null; onSelect: (id: string) => void; onManage?: () => void
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    document.addEventListener('mousedown', out); window.addEventListener('keydown', esc, true)
    return () => { document.removeEventListener('mousedown', out); window.removeEventListener('keydown', esc, true) }
  }, [open])
  const cur = years.find(y => y.is_current) ?? null
  const names = [...new Set(years.map(y => y.name))]
  // Chọn một năm học: giữ học kỳ hiện tại nếu thuộc năm đó, không thì học kỳ cùng tên đang xem, không thì học kỳ đầu của năm
  const pickName = (n: string) => {
    const ys = years.filter(y => y.name === n)
    const y = ys.find(x => x.is_current) ?? ys.find(x => x.term === year?.term) ?? ys[0]
    if (y) onSelect(y.id)
  }
  const label = !year ? 'Chưa có năm học' : mode === 'year' ? year.name : `${year.name} · ${year.term}`
  const off = mode === 'year' ? !!year && !!cur && year.name !== cur.name : !!year && !year.is_current
  return <div className="termchip" ref={box}>
    <button type="button" className={'termchip-btn' + (off ? ' off' : '') + (open ? ' on' : '')} aria-haspopup="listbox" aria-expanded={open}
      title={off ? (mode === 'year' ? 'Đang xem năm học không phải hiện tại' : 'Đang xem học kỳ không phải hiện tại') : undefined}
      onClick={() => setOpen(!open)}>
      <small>{mode === 'year' ? 'Năm học' : 'Học kỳ'}</small><b>{mode === 'term' && year ? <><span className="termyear">{year.name} · </span>{year.term}</> : label}</b>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
    {open && <div className="termchip-menu" role="listbox" aria-label={mode === 'year' ? 'Chọn năm học' : 'Chọn học kỳ'}>
      {!years.length && <span className="termchip-empty">Chưa có năm học</span>}
      {mode === 'year' ? names.map(n => <button key={n} type="button" role="option" aria-selected={year?.name === n} className={year?.name === n ? 'sel' : ''}
          onClick={() => { pickName(n); setOpen(false) }}>{n}{cur?.name === n && <small> (hiện tại)</small>}</button>)
        : years.map(y => <button key={y.id} type="button" role="option" aria-selected={year?.id === y.id} className={year?.id === y.id ? 'sel' : ''}
          onClick={() => { onSelect(y.id); setOpen(false) }}>{y.name} · {y.term}{y.is_current && <small> (hiện tại)</small>}</button>)}
      {onManage && <><i className="termchip-sep" /><button type="button" className="termchip-manage" onClick={() => { setOpen(false); onManage() }}>Quản lý năm học…</button></>}
    </div>}
  </div>
}
