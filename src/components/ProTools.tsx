// Công cụ của bảng dạng mới (DataTable `pro`): ngăn kéo "Bộ lọc" có ghim, menu thao tác dòng ⋮, khung nổi dùng chung.
import { Fragment, createContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** Bật dạng bảng mới mặc định cho mọi DataTable bên trong (App đặt cho phân hệ 1, 2). */
export const ProDefault = createContext(false)

/** Khung nổi gắn dưới một nút; đóng khi bấm ra ngoài hoặc Esc. */
export function Pop({ anchor, onClose, children, width, align = 'left', className }: {
  anchor: HTMLElement | null; onClose: () => void; children: ReactNode; width?: number; align?: 'left' | 'right'; className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  useLayoutEffect(() => {
    if (!anchor || !box.current) return
    const r = anchor.getBoundingClientRect(), w = box.current.offsetWidth, h = box.current.offsetHeight
    let left = align === 'right' ? r.right - w : r.left
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8))
    let top = r.bottom + 6
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6)
    setPos({ top, left })
  }, [anchor, align])
  useEffect(() => {
    const close = (e: Event) => { const t = e.target as Node; if (!box.current?.contains(t) && !anchor?.contains(t)) onClose() }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc); window.addEventListener('resize', onClose)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); window.removeEventListener('resize', onClose) }
  }, [anchor, onClose])
  return createPortal(<div ref={box} className={'tpop' + (className ? ' ' + className : '')} role="dialog"
    style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width }}>{children}</div>, document.body)
}

/** group: tên nhóm; mục đầu của một nhóm mới có vạch kẻ + tiêu đề nhỏ phía trên (vd DANH MỤC), tên mục không cần lặp tiền tố */
export type RowAction = { label: string; onClick: () => void; danger?: boolean; group?: string }

/** Nút ⋮ cuối dòng: mở danh sách thao tác của riêng dòng đó. */
export function RowMenu({ items, label }: { items: RowAction[]; label: string }) {
  const btn = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  if (!items.length) return null
  return <>
    <button type="button" ref={btn} className="trowmenu" aria-label={'Thao tác: ' + label} aria-expanded={open} onClick={() => setOpen(!open)}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="5" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="12" cy="19" r="1.6" /></svg>
    </button>
    {open && <Pop anchor={btn.current} onClose={() => setOpen(false)} align="right" className="tmenu">
      {items.map((a, k) => <Fragment key={a.label}>
        {a.group && a.group !== items[k - 1]?.group && <>{k > 0 && <hr />}<div className="tmgrp">{a.group}</div></>}
        <button type="button" className={a.danger ? 'danger' : undefined} onClick={() => { setOpen(false); a.onClick() }}>{a.label}</button></Fragment>)}
    </Pop>}
  </>
}

export type FilterKind = 'text' | 'num' | 'date' | 'few'
export type Rng = [string, string]
export type FilterDef = { key: string; label: string; options: [string, number][]; kind?: FilterKind; lo?: string; hi?: string }

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** yyyy-mm-dd → dd/mm/yyyy */
export const fmtD = (s: string) => { const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : s }
/** Chọn nhanh khoảng ngày; năm học tính từ 1/9 */
export function datePresets(): [string, Rng][] {
  const t = new Date(), y = t.getFullYear(), m = t.getMonth(), d7 = new Date(t); d7.setDate(t.getDate() - 6)
  const sy = m >= 8 ? y : y - 1
  return [['Hôm nay', [iso(t), iso(t)]], ['7 ngày qua', [iso(d7), iso(t)]], ['Tháng này', [iso(new Date(y, m, 1)), iso(new Date(y, m + 1, 0))]],
    ['Năm học này', [`${sy}-09-01`, `${sy + 1}-08-31`]]]
}
/** Chữ ngắn của một khoảng: "a – b", "≥ a", "≤ b" */
export const rngText = ([a, b]: Rng, date?: boolean) => { const f = (x: string) => date ? fmtD(x) : x
  return a.trim() && b.trim() ? (a === b ? f(a) : `${f(a)} – ${f(b)}`) : a.trim() ? `≥ ${f(a)}` : `≤ ${f(b)}` }
export const rngOn = ([a, b]: Rng) => a.trim() !== '' || b.trim() !== ''

/** Ô Từ – Đến (số hoặc ngày, ngày có chọn nhanh) và khoảng giá trị đang có trong bảng */
export function RangeBox({ label, date, value, onChange, lo, hi, autoFocus }: { label: string; date?: boolean; value: Rng; onChange: (v: Rng) => void; lo?: string; hi?: string; autoFocus?: boolean }) {
  const [a, b] = value
  return <div className="trng">
    {date && <div className="trngpre">{datePresets().map(([l, v]) => { const on = v[0] === a && v[1] === b
      return <button key={l} type="button" className={on ? 'on' : undefined} aria-pressed={on} onClick={() => onChange(on ? ['', ''] : v)}>{l}</button> })}</div>}
    <div className="ttrngin"><input autoFocus={autoFocus} type={date ? 'date' : 'number'} placeholder="Từ" value={a} onChange={e => onChange([e.target.value, b])} aria-label={`${label} từ`} />
      <span>–</span><input type={date ? 'date' : 'number'} placeholder="Đến" value={b} onChange={e => onChange([a, e.target.value])} aria-label={`${label} đến`} /></div>
    {lo != null && hi != null && <small className="sub">Trong bảng: {date ? `${fmtD(lo)} – ${fmtD(hi)}` : `nhỏ nhất ${lo} · lớn nhất ${hi}`}</small>}
  </div>
}

const foldD = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase()

/** Ngăn kéo "Bộ lọc" bên phải: mỗi cột một nhóm theo kiểu dữ liệu (chữ: ô tìm + tick; số, ngày: Từ – Đến; ít giá trị: tick);
 *  nút Ghim đưa bộ lọc ra thanh lọc trên bảng. */
export function FilterDrawer({ defs, value, rng, pins, onPin, onApply, onClose }: {
  defs: FilterDef[]; value: Record<string, string[]>; rng: Record<string, Rng>; pins: string[]
  onPin: (key: string) => void; onApply: (v: Record<string, string[]>, r: Record<string, Rng>) => void; onClose: () => void
}) {
  const [tmp, setTmp] = useState<Record<string, string[]>>(() => ({ ...value }))
  const [tr, setTr] = useState<Record<string, Rng>>(() => ({ ...rng }))
  const isRng = (d: FilterDef) => d.kind === 'num' || d.kind === 'date'
  const cnt = (d: FilterDef) => isRng(d) ? (tr[d.key] && rngOn(tr[d.key]) ? 1 : 0) : (tmp[d.key] ?? []).length
  const [open, setOpen] = useState<Record<string, boolean>>(() => Object.fromEntries(defs.map(d => [d.key, isRng(d) ? !!rng[d.key] && rngOn(rng[d.key]) : (value[d.key] ?? []).length > 0])))
  const [q, setQ] = useState('')
  const [gq, setGq] = useState<Record<string, string>>({})
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', esc); return () => document.removeEventListener('keydown', esc)
  }, [onClose])
  const shown = q.trim() ? defs.filter(d => foldD(d.label + ' ' + (isRng(d) ? '' : d.options.map(o => o[0]).join(' '))).includes(foldD(q.trim()))) : defs
  const flip = (k: string, o: string) => setTmp(t => { const cur = t[k] ?? []; return { ...t, [k]: cur.includes(o) ? cur.filter(x => x !== o) : [...cur, o] } })
  const opts = (d: FilterDef) => {
    const s = (gq[d.key] ?? '').trim()
    return s ? d.options.filter(([o]) => foldD(o).includes(foldD(s))) : d.options
  }
  return createPortal(<>
    <div className="tscrim" onClick={onClose} />
    <aside className="tdrawer" role="dialog" aria-label="Bộ lọc">
      <header><b>Bộ lọc</b><button type="button" className="tx" onClick={onClose} aria-label="Đóng">×</button></header>
      <div className="tdbody">
        <input type="search" className="tdsearch" placeholder="Tìm bộ lọc" value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm bộ lọc" />
        <p className="tdhint">Bấm <b>Ghim</b> ở cuối dòng để bộ lọc đó hiện sẵn trên thanh lọc, lần sau lọc nhanh không cần mở bảng này.</p>
        {shown.map(d => {
          const n = cnt(d), isOpen = open[d.key] || !!q.trim(), pinned = pins.includes(d.key)
          const list = isRng(d) ? [] : opts(d), sq = (gq[d.key] ?? '').trim(), sel = tmp[d.key] ?? []
          return <div key={d.key} className={'tdsec' + (isOpen ? ' open' : '')}>
            <div className="tdh">
              <button type="button" className="tdt" aria-expanded={isOpen} onClick={() => setOpen(o => ({ ...o, [d.key]: !isOpen }))}>
                {d.label}{n > 0 && <span className="tdn">{isRng(d) ? rngText(tr[d.key], d.kind === 'date') : n}</span>}<span className="tdcar" aria-hidden="true">›</span></button>
              <button type="button" className="tdpin" aria-pressed={pinned} onClick={() => onPin(d.key)} title={`Hiện bộ lọc ${d.label} ngay trên thanh lọc của bảng`}>
                <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M9 3h6l-1 6 3 3v2H7v-2l3-3z" /><path d="M12 14v7" /></svg>{pinned ? 'Đã ghim' : 'Ghim'}</button>
            </div>
            {isOpen && (isRng(d)
              ? <div className="tdopts tdrng"><RangeBox label={d.label} date={d.kind === 'date'} value={tr[d.key] ?? ['', '']} onChange={v => setTr(t => ({ ...t, [d.key]: v }))} lo={d.lo} hi={d.hi} /></div>
              : <div className="tdopts">
                {d.kind === 'text' && <input type="search" className="tdgq" placeholder={`Tìm ${d.label.toLowerCase()}`} value={gq[d.key] ?? ''} onChange={e => setGq(g => ({ ...g, [d.key]: e.target.value }))} aria-label={`Tìm trong ${d.label}`} />}
                {list.slice(0, 200).map(([o, c]) => <label key={o}>
                  <input type="checkbox" checked={sel.includes(o)} onChange={() => flip(d.key, o)} /><span>{o}</span><small>{c}</small></label>)}
                {list.length > 200 && <small className="sub">Còn {list.length - 200} giá trị, gõ để tìm.</small>}
                {!d.options.length ? <small className="sub">Không có giá trị.</small> : !list.length && <small className="sub">Không có giá trị nào khớp.</small>}
                {d.kind === 'text' && <div className="tdacts">
                  <button type="button" disabled={!list.length} onClick={() => setTmp(t => ({ ...t, [d.key]: [...new Set([...sel, ...list.map(([o]) => o)])] }))}>{sq ? 'Chọn các mục tìm thấy' : 'Chọn tất cả'}</button>
                  <span aria-hidden="true">·</span>
                  <button type="button" disabled={!sel.length} onClick={() => setTmp(t => ({ ...t, [d.key]: [] }))}>Bỏ chọn</button></div>}
              </div>)}
          </div>
        })}
        {!shown.length && <p className="sub">Không có bộ lọc nào khớp.</p>}
      </div>
      <footer><button type="button" onClick={() => { setTmp({}); setTr({}) }}>Xoá hết bộ lọc</button><button type="button" className="primary" onClick={() => onApply(tmp, tr)}>Lọc</button></footer>
    </aside>
  </>, document.body)
}

/** Bảng chiếm phần còn lại của màn hình: chỉ dòng trong bảng cuộn, tiêu đề trang và thanh lọc đứng yên. */
/** Trang có đúng một bảng dạng mới nằm thẳng trong khung trang (xem index.css) */
// Bảng chính nằm trong khung trang (có thể bọc thêm lớp ngoài, vd. cây + bảng của Khung chương trình, Học liệu)
const FLAT = ':has(>.pframe>.pfbody .ttpro):not(:has(.pdclose))'
export function useFillHeight(on: boolean, reserve = 64) {
  const ref = useRef<HTMLDivElement>(null)
  const [h, setH] = useState<number | null>(null)
  const fit = useRef(() => {})
  fit.current = () => {
    const el = ref.current; if (!on || !el) return
    if (window.innerWidth < 900) return setH(null)
    const top = el.getBoundingClientRect().top + window.scrollY
    // Trang dạng một khung (xem index.css): đo đúng phần nằm dưới bảng (chân bảng, viền khung, lề dưới của trang)
    // để khung chạm sát lề dưới, khoảng trống dưới bằng khoảng trống trên
    let flat = false
    try { flat = !!el.closest('main')?.matches(FLAT) } catch { /* trình duyệt cũ */ }
    // Chỉ kéo bảng cao kín màn hình khi nó là danh sách chính duy nhất của trang (không phải bảng con trong trang chi tiết)
    if (!flat || (el.closest('main')?.querySelectorAll('.ttpro').length ?? 0) > 1) return setH(null)
    let below = reserve
    if (flat) {
      const main = el.closest('main') as HTMLElement, frame = main.querySelector(':scope > .pframe') as HTMLElement | null
      if (frame) below = frame.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom + parseFloat(getComputedStyle(main).paddingBottom || '0')
    }
    setH(Math.max(320, Math.round(window.innerHeight - top - below)))
  }
  // Đo lại sau mỗi lần vẽ (thanh chọn, dòng bộ lọc hiện / ẩn làm bảng dịch xuống)
  useLayoutEffect(() => fit.current())
  useEffect(() => {
    if (!on) return
    const f = () => fit.current()
    window.addEventListener('resize', f)
    return () => window.removeEventListener('resize', f)
  }, [on])
  return { ref, h }
}
