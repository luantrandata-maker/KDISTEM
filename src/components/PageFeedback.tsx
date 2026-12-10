// Góp ý ngay trên trang (migration 203).
//  • Nút "Góp ý (n)" cạnh nút Trợ giúp: bấm để vào chế độ góp ý (viền cam, Esc thoát), bấm vào chỗ muốn góp ý → ghim đánh số + ô nhập → "Gửi góp ý".
//    Trong chế độ góp ý, các ghim đã gửi trên màn này hiện lại; bấm ghim để xem nội dung, trạng thái, KDI trả lời.
//  • Lưu: màn (portal + mục menu), trang con đang mở, chỗ (đường dẫn phần tử + chữ trong phần tử + vị trí bấm), vai trò đang xem.
//  • MyFeedback: tab "Góp ý của tôi" trong khung Trợ giúp. FeedbackAdmin: tab "Góp ý trang thử" của KDI (Vấn đề & phản hồi).
//  • "Mở đúng chỗ": phát sự kiện 'feedback-open' { id } → lớp góp ý mở đúng màn và hiện ghim.
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { RoleKey } from '../lib/nav'
import { DataTable, type Col } from './DataTable'
import { Icon } from './Icon'

export type Feedback = {
  id: string; no: number; org_id: string | null; author: string | null; portal: string; page: string; page_label: string | null
  context: string | null; target: string | null; locator: Loc; body: string; acting_role: string | null
  status: 'new' | 'in_progress' | 'done'; reply: string | null; replied_at: string | null; created_at: string
  org_name?: string | null; author_name?: string | null
}
type Loc = { path?: string; tag?: string; text?: string; rx?: number; ry?: number; vx?: number; vy?: number }

export const FB_STATUS: Record<Feedback['status'], string> = { new: 'Mới', in_progress: 'Đang xử lý', done: 'Đã xong' }
const FB_TONE: Record<Feedback['status'], string> = { new: 'warn', in_progress: 'gyprog', done: 'good' }
export const FbPill = ({ s }: { s: Feedback['status'] }) => <span className={'pill ' + FB_TONE[s]}>{FB_STATUS[s]}</span>
const fmt = (iso: string | null) => iso ? new Date(iso).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'
const errText = (m: string) => /schema cache|does not exist|relation/i.test(m) ? 'Chức năng góp ý cần chạy migration 203_page_feedback.sql.' : m
const where = (f: Pick<Feedback, 'page_label' | 'page' | 'context' | 'target'>) => [f.context, f.target].filter(Boolean).join(' · ')

// ================= Định vị phần tử =================
const clean = (s: string | null | undefined, n = 80) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const PICK = 'button, a, [role=tab], input, select, textarea, label, th, tr, li, h1, h2, h3, h4, .pill, .pdcard, .panel, section'
/** Khung lớn (cả màn): không tô viền khi rê chuột, nhãn là "vùng trống" */
const BIG = 'main, body, html, .app, .content'
const UI = '.gyui, .helpfab, .helppanel, .helphide, .helptab'
function textOf(el: Element) {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)
    return clean(el.getAttribute('aria-label') || (el as HTMLInputElement).placeholder || el.closest('label')?.textContent || el.name)
  return clean((el as HTMLElement).innerText ?? el.textContent)
}
/** Nhãn dễ đọc cho chỗ góp ý: dòng "…", cột "…", nút "…", khung "…" */
function labelOf(el: Element): string {
  const q = (s: string, n = 60) => `“${clean(s, n)}${clean(s, 200).length > n ? '…' : ''}”`
  const tag = el.tagName.toLowerCase()
  if (el.matches(BIG)) return 'vùng trống trên màn'
  if (tag === 'tr') return 'dòng ' + q(Array.from(el.children).map(c => clean((c as HTMLElement).innerText, 40)).filter(Boolean).slice(0, 3).join(' · '))
  if (tag === 'th') return 'cột ' + q(textOf(el))
  if (tag === 'button' || tag === 'a' || el.getAttribute('role') === 'tab') return 'nút ' + q(el.getAttribute('aria-label') || textOf(el), 40)
  if (tag === 'input' || tag === 'select' || tag === 'textarea') return 'ô ' + q(textOf(el), 40)
  if (/^h[1-4]$/.test(tag)) return 'tiêu đề ' + q(textOf(el))
  if (el.matches('.panel, .pdcard, section')) { const h = el.querySelector('h2, h3, h4, header b, b'); return 'khung ' + q(h ? textOf(h) : textOf(el), 40) }
  return q(textOf(el) || tag)
}
const rootOf = (el: Element) => el.closest('main.main') ?? document.body
function pathOf(el: Element): string {
  const root = rootOf(el), parts: string[] = []
  let x: Element | null = el
  while (x && x !== root) {
    const p: Element | null = x.parentElement; if (!p) break
    const same = Array.from(p.children).filter(c => c.tagName === x!.tagName)
    parts.unshift(`${x.tagName.toLowerCase()}:nth-of-type(${same.indexOf(x) + 1})`)
    x = p
  }
  return (root === document.body ? 'body' : 'main.main') + (parts.length ? ' > ' + parts.join(' > ') : '')
}
/** Tiêu đề trang con đang mở (trang chi tiết, form) để biết góp ý nằm ở đâu trong màn */
const contextNow = () => clean(document.querySelector('main.main :is(.pdtitle h1, .pdtitle h2, .pdtitle b, .pp-head h1, .pp-head h2, .elviewhead h2)')?.textContent, 120) || null
/** So chữ lỏng (30 ký tự đầu): số đếm, trạng thái cuối dòng đổi thì ghim vẫn bám đúng chỗ */
const pageNorm = (s: string) => s.toLowerCase().slice(0, 30)
function findEl(loc: Loc): Element | null {
  if (!loc.path) return null
  let el: Element | null = null
  try { el = document.querySelector(loc.path) } catch { el = null }
  const same = (e: Element | null) => { if (!e) return false; if (!loc.text) return true; const a = pageNorm(textOf(e)), b = pageNorm(loc.text); return a.startsWith(b) || b.startsWith(a) }
  if (same(el)) return el
  if (!loc.text || !loc.tag) return null
  // Bố cục đổi (thêm dòng, đổi thứ tự): tìm phần tử cùng loại có cùng chữ
  const root = loc.path.startsWith('main') ? document.querySelector('main.main') : document.body
  return Array.from(root?.querySelectorAll(loc.tag) ?? []).find(e => !e.closest(UI) && same(e)) ?? null
}

// ================= Lớp góp ý trên trang =================
type Pending = { el: Element; loc: Loc; target: string; context: string | null }
export function FeedbackLayer({ portal, page, pageLabel, acting, go, dock }: {
  portal: RoleKey; page: string; pageLabel: string; acting: string
  /** Mở màn của góp ý; false nếu tài khoản này không có màn đó */
  go: (portal: string, page: string) => boolean
  /** Vị trí nút Trợ giúp: nút thường, đang mở khung, hay đã thu thành thẻ nhỏ */
  dock: 'fab' | 'open' | 'mini'
}) {
  const [mode, setMode] = useState(false)
  const [items, setItems] = useState<Feedback[]>([])
  const [kdi, setKdi] = useState(false)
  const [pending, setPending] = useState<Pending | null>(null)
  const [focus, setFocus] = useState<{ id: string; note?: string; row?: Feedback } | null>(null)
  const [msg, setMsg] = useState('')
  const pins = useRef(new Map<string, HTMLElement>())
  const els = useRef(new Map<string, Element | null>())
  const pop = useRef<HTMLDivElement>(null), hover = useRef<HTMLDivElement>(null), sel = useRef<HTMLDivElement>(null)
  const showPins = mode || !!focus

  useEffect(() => { supabase.rpc('is_platform_admin').then(({ data }) => setKdi(!!data)) }, [])
  // KDI thấy góp ý của mọi người (kèm tên người gửi), người khác chỉ thấy của mình (RLS)
  async function load() {
    const { data, error } = kdi ? await supabase.rpc('page_feedback_list')
      : await supabase.from('page_feedback').select('*').eq('portal', portal).eq('page', page).order('no')
    if (error) { setItems([]); return }
    setItems(((data as Feedback[]) ?? []).filter(f => f.portal === portal && f.page === page).sort((a, b) => a.no - b.no)); els.current.clear()
  }
  useEffect(() => { setPending(null) }, [portal, page])
  useEffect(() => { load(); const f = () => load(); window.addEventListener('feedback-changed', f); return () => window.removeEventListener('feedback-changed', f) }, [portal, page, kdi])

  // Mở đúng chỗ từ Góp ý của tôi / bảng của KDI
  const goRef = useRef(go); goRef.current = go
  useEffect(() => {
    const h = async (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail?.id; if (!id) return
      const { data } = await supabase.from('page_feedback').select('*').eq('id', id).maybeSingle()
      const f = data as Feedback | null; if (!f) return
      setMode(false); setPending(null)
      const here = f.portal === portal && f.page === page
      if (!here && !goRef.current(f.portal, f.page))
        return setFocus({ id, row: f, note: `Màn “${f.page_label ?? f.page}” thuộc giao diện ${f.acting_role ?? f.portal}, tài khoản này không mở được. Dùng “Xem như” để mở đúng màn.` })
      setFocus({ id, row: f })
      els.current.delete(id)
      // Chờ màn mới vẽ xong rồi tìm chỗ góp ý; không thấy thì báo (có thể nằm trong trang con)
      let n = 0
      const tick = () => {
        const el = findEl(f.locator)
        if (el && (!f.context || contextNow() === f.context || !contextNow())) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); return }
        if (++n < 12) return void setTimeout(tick, 250)
        setFocus(x => x?.id === id ? { ...x, note: f.context ? `Chỗ góp ý nằm trong “${f.context}”. Mở trang đó để thấy ghim.` : 'Không thấy chỗ góp ý trên màn này (màn có thể đã đổi).' } : x)
      }
      setTimeout(tick, here ? 0 : 300)
    }
    window.addEventListener('feedback-open', h); return () => window.removeEventListener('feedback-open', h)
  }, [portal, page])

  // Chế độ góp ý: chặn bấm vào trang, tô khung phần tử dưới chuột, bấm thì đặt ghim mới
  useEffect(() => {
    if (!mode) { if (hover.current) hover.current.style.display = 'none'; return }
    const pick = (t: EventTarget | null) => { const e = t as Element | null; if (!e || !(e instanceof Element) || e.closest(UI)) return null; return e.closest(PICK) ?? e }
    const block = (e: Event) => { if ((e.target as Element)?.closest?.(UI)) return; e.preventDefault(); e.stopPropagation() }
    const move = (e: MouseEvent) => {
      const el = pick(e.target), h = hover.current; if (!h) return
      if (!el || el.matches(BIG)) { h.style.display = 'none'; return }
      const r = el.getBoundingClientRect(); Object.assign(h.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' })
    }
    const click = (e: MouseEvent) => {
      const el = pick(e.target); if (!el) return
      e.preventDefault(); e.stopPropagation()
      const r = el.getBoundingClientRect()
      setPending({ el, target: labelOf(el), context: contextNow(), loc: { path: pathOf(el), tag: el.tagName.toLowerCase(), text: textOf(el),
        rx: r.width ? +((e.clientX - r.left) / r.width).toFixed(3) : 0, ry: r.height ? +((e.clientY - r.top) / r.height).toFixed(3) : 0,
        vx: +(e.clientX / innerWidth).toFixed(3), vy: +(e.clientY / innerHeight).toFixed(3) } })
      setFocus(null)
    }
    const ev = ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick', 'contextmenu', 'submit'] as const
    ev.forEach(n => document.addEventListener(n, block, true))
    document.addEventListener('click', click, true); document.addEventListener('mousemove', move, true)
    document.body.classList.add('gymode')
    return () => {
      ev.forEach(n => document.removeEventListener(n, block, true))
      document.removeEventListener('click', click, true); document.removeEventListener('mousemove', move, true)
      document.body.classList.remove('gymode')
    }
  }, [mode])

  // Esc: đóng ô đang mở trước, rồi thoát chế độ góp ý (chặn Esc "quay lại" của trang chi tiết)
  useEffect(() => {
    if (!mode && !focus && !pending) return
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault(); e.stopPropagation()
      if (pending) setPending(null); else if (focus) setFocus(null); else setMode(false)
    }
    document.addEventListener('keydown', k, true); return () => document.removeEventListener('keydown', k, true)
  }, [mode, focus, pending])

  // Ghim bám theo phần tử khi cuộn / đổi cỡ: cập nhật vị trí mỗi khung hình (chỉ khi đang hiện ghim)
  useEffect(() => {
    if (!showPins && !pending) return
    let raf = 0
    const place = (node: HTMLElement | null | undefined, el: Element | null | undefined, loc: Loc) => {
      if (!node) return null
      const r = el?.isConnected ? el.getBoundingClientRect() : null
      if (!r || (!r.width && !r.height)) { node.style.display = 'none'; return null }
      const x = r.left + (loc.rx ?? 0) * r.width, y = r.top + (loc.ry ?? 0) * r.height
      Object.assign(node.style, { display: '', transform: `translate(${Math.round(x)}px, ${Math.round(y)}px)` })
      return { x, y }
    }
    const frame = () => {
      let anchor: { x: number; y: number } | null = null
      items.forEach(f => {
        let el = els.current.get(f.id)
        if (!el?.isConnected) { el = findEl(f.locator); if (el && f.context && contextNow() && contextNow() !== f.context) el = null; els.current.set(f.id, el) }
        const p = place(pins.current.get(f.id), el, f.locator)
        if (focus?.id === f.id) anchor = p
      })
      if (pending) {
        anchor = place(pins.current.get('new'), pending.el, pending.loc)
        const r = pending.el.isConnected ? pending.el.getBoundingClientRect() : null
        if (sel.current) Object.assign(sel.current.style, r ? { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' } : { display: 'none' })
      }
      const box = pop.current
      if (box) {
        const w = box.offsetWidth, h = box.offsetHeight
        const a = anchor as { x: number; y: number } | null
        const x = a ? Math.min(Math.max(8, a.x + 16), innerWidth - w - 8) : (innerWidth - w) / 2
        const y = a ? Math.min(Math.max(8, a.y + 14), innerHeight - h - 8) : Math.max(60, innerHeight / 3 - h / 2)
        box.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`; box.style.visibility = 'visible'
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [showPins, pending, items, focus])

  async function send(body: string) {
    if (!pending) return
    const { error } = await supabase.from('page_feedback').insert({ portal, page, page_label: pageLabel, context: pending.context, target: pending.target,
      locator: pending.loc, body: body.trim(), acting_role: acting })
    if (error) return setMsg(errText(error.message))
    setMsg(''); setPending(null); await load(); window.dispatchEvent(new Event('feedback-changed'))
  }

  const cur = focus ? items.find(f => f.id === focus.id) ?? focus.row : undefined
  const count = items.length
  return <>
    {(mode || pending || focus) && <div className="gyui">
      {mode && <div className="gyframe" aria-hidden="true" />}
      {mode && <div className="gybanner" role="status">Đang góp ý: bấm vào chỗ muốn góp ý trên màn
        <button type="button" onClick={() => { setMode(false); setPending(null) }}>Thoát (Esc)</button></div>}
      <div className="gyhover" ref={hover} />
      {pending && !pending.el.matches(BIG) && <div className="gysel" ref={sel} />}
      {showPins && items.map(f => <button key={f.id} type="button" className={'gypin ' + f.status + (focus?.id === f.id ? ' on' : '')} ref={n => { if (n) pins.current.set(f.id, n); else pins.current.delete(f.id) }}
        onClick={() => { setPending(null); setFocus(focus?.id === f.id ? null : { id: f.id }) }} title={`#${f.no} · ${clean(f.body, 80)}`} aria-label={`Góp ý #${f.no}`}>{f.no}</button>)}
      {pending && <span className="gypin pend" ref={n => { if (n) pins.current.set('new', n); else pins.current.delete('new') }}>+</span>}
      {pending ? <NewBox key={pending.loc.path} boxRef={pop} head={`${pageLabel}${pending.context ? ' › ' + pending.context : ''} · ${pending.target} · đang xem như ${acting}`}
        msg={msg} onCancel={() => { setPending(null); setMsg('') }} onSend={send} />
        : cur && <ViewBox key={cur.id} boxRef={pop} f={cur} note={focus?.note} kdi={kdi} onClose={() => setFocus(null)}
          onChanged={() => { load(); window.dispatchEvent(new Event('feedback-changed')) }} />}
    </div>}
    <button type="button" className={'gyfab gyui ' + dock + (mode ? ' on' : '')} aria-pressed={mode} onClick={e => { e.currentTarget.blur(); setMode(!mode); setPending(null); setFocus(null) }}
      title={mode ? 'Thoát chế độ góp ý (Esc)' : 'Góp ý ngay trên màn này'}>
      <Icon n="pencil" size={14} /><span>Góp ý{count ? ` (${count})` : ''}</span></button>
  </>
}

function NewBox({ boxRef, head, msg, onCancel, onSend }: { boxRef: React.RefObject<HTMLDivElement>; head: string; msg: string; onCancel: () => void; onSend: (b: string) => Promise<void> }) {
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const ta = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { const t = setTimeout(() => ta.current?.focus(), 30); return () => clearTimeout(t) }, [])
  const go = async () => { if (!body.trim() || busy) return; setBusy(true); await onSend(body); setBusy(false) }
  return <div className="gypop" ref={boxRef} role="dialog" aria-label="Góp ý mới">
    <small className="gyhead">Góp ý mới · {head}</small>
    <textarea rows={3} ref={ta} value={body} onChange={e => setBody(e.target.value)} maxLength={4000} placeholder="Nội dung góp ý…" aria-label="Nội dung góp ý"
      onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) go() }} />
    {msg && <p className="msg">{msg}</p>}
    <div className="gyacts"><button type="button" onClick={onCancel}>Huỷ</button><button type="button" className="primary" disabled={!body.trim() || busy} onClick={go}>{busy ? 'Đang gửi…' : 'Gửi góp ý'}</button></div>
  </div>
}

function ViewBox({ boxRef, f, note, kdi, onClose, onChanged }: { boxRef: React.RefObject<HTMLDivElement>; f: Feedback; note?: string; kdi: boolean; onClose: () => void; onChanged: () => void }) {
  const [me, setMe] = useState<string | null>(null)
  useEffect(() => { supabase.auth.getUser().then(({ data }) => setMe(data.user?.id ?? null)) }, [])
  const [err, setErr] = useState('')
  const mine = me && f.author === me
  async function del() {
    if (!confirm(`Xoá góp ý #${f.no}?`)) return
    const { error } = await supabase.from('page_feedback').delete().eq('id', f.id)
    if (error) return setErr(errText(error.message))
    onClose(); onChanged()
  }
  return <div className="gypop" ref={boxRef} role="dialog" aria-label={`Góp ý #${f.no}`}>
    <div className="gytop"><b>#{f.no} · {f.page_label ?? f.page}</b><FbPill s={f.status} />
      {mine && f.status === 'new' && <button type="button" className="xbtn" onClick={del} title="Xoá góp ý" aria-label="Xoá góp ý"><Icon n="trash" size={14} /></button>}
      <button type="button" className="xbtn" onClick={onClose} aria-label="Đóng">✕</button></div>
    <small className="gyhead">{[where(f), f.author_name, f.acting_role && 'đang xem như ' + f.acting_role, fmt(f.created_at)].filter(Boolean).join(' · ')}</small>
    {note && <p className="gynote">{note}</p>}
    <p className="gybody">{f.body}</p>
    {kdi ? <KdiReply f={f} onChanged={onChanged} /> : f.reply && <div className="gyreply"><b>KDI trả lời:</b> {f.reply}</div>}
    {err && <p className="msg">{err}</p>}
  </div>
}

/** KDI: chuyển trạng thái một bước và trả lời người gửi (chuông báo cho người gửi) */
function KdiReply({ f, onChanged }: { f: Feedback; onChanged: () => void }) {
  const [reply, setReply] = useState(f.reply ?? '')
  const [err, setErr] = useState('')
  async function patch(v: Partial<Feedback>) {
    const { error } = await supabase.from('page_feedback').update(v).eq('id', f.id)
    if (error) setErr(errText(error.message)); else { setErr(''); onChanged() }
  }
  const next: [Feedback['status'], string] | null = f.status === 'new' ? ['in_progress', 'Tiếp nhận'] : f.status === 'in_progress' ? ['done', 'Đã xong'] : ['in_progress', 'Mở lại']
  return <>
    <textarea rows={2} value={reply} onChange={e => setReply(e.target.value)} placeholder="Trả lời người góp ý…" aria-label="Trả lời người góp ý" />
    {err && <p className="msg">{err}</p>}
    <div className="gyacts">
      {next && <button type="button" onClick={() => patch({ status: next[0] })}>{next[1]}</button>}
      <button type="button" className="primary" disabled={reply.trim() === (f.reply ?? '')} onClick={() => patch({ reply: reply.trim() || null })}>Gửi trả lời</button>
    </div>
  </>
}

const openAt = (id: string) => window.dispatchEvent(new CustomEvent('feedback-open', { detail: { id } }))

// ================= Trợ giúp › Góp ý của tôi =================
export function MyFeedback({ focus, onOpen }: { focus: string | null; onOpen: () => void }) {
  const [rows, setRows] = useState<Feedback[] | null>(null)
  const [err, setErr] = useState('')
  async function load() {
    const { data: u } = await supabase.auth.getUser(); const uid = u.user?.id
    if (!uid) return setRows([])
    const { data, error } = await supabase.from('page_feedback').select('*').eq('author', uid).order('created_at', { ascending: false }).limit(100)
    if (error) { setErr(errText(error.message)); return setRows([]) }
    setRows((data as Feedback[]) ?? [])
    // Đã xem phản hồi của KDI → tắt số trên chuông và trên tab
    const n = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('kind', 'feedback').eq('page', 'Góp ý của tôi').is('read_at', null).select('id')
    if (n.data?.length) window.dispatchEvent(new Event('notifications-changed'))
  }
  useEffect(() => { load(); const f = () => load(); window.addEventListener('feedback-changed', f); return () => window.removeEventListener('feedback-changed', f) }, [])
  const box = useRef<HTMLUListElement>(null)
  useEffect(() => { if (focus && rows) box.current?.querySelector(`[data-id="${focus}"]`)?.scrollIntoView({ block: 'nearest' }) }, [focus, rows])
  if (!rows) return <p className="sub">Đang tải…</p>
  return <div className="helptickets">
    {err && <p className="msg">{err}</p>}
    {!rows.length ? <p className="sub">Bạn chưa gửi góp ý nào. Bấm nút <b>Góp ý</b> cạnh nút Trợ giúp, rồi bấm vào chỗ muốn góp ý trên màn.</p>
      : <ul className="gylist" ref={box}>{rows.map(f => <li key={f.id} data-id={f.id} className={focus === f.id ? 'on' : ''}>
        <div className="gytop"><b>#{f.no} · {f.page_label ?? f.page}</b><FbPill s={f.status} /></div>
        <small>{[where(f), fmt(f.created_at)].filter(Boolean).join(' · ')}</small>
        <p>{f.body}</p>
        {f.reply && <div className="gyreply"><b>KDI trả lời:</b> {f.reply}</div>}
        <button type="button" className="linkish" onClick={() => { onOpen(); openAt(f.id) }}>Mở đúng chỗ ›</button>
      </li>)}</ul>}
  </div>
}

// ================= Vận hành KDI › Vấn đề & phản hồi › Góp ý trang thử =================
export function FeedbackAdmin() {
  const [rows, setRows] = useState<Feedback[]>([])
  const [err, setErr] = useState('')
  const load = () => supabase.rpc('page_feedback_list').then(({ data, error }) => error ? setErr(errText(error.message)) : (setErr(''), setRows((data as Feedback[]) ?? [])))
  useEffect(() => { load(); const f = () => load(); window.addEventListener('feedback-changed', f); return () => window.removeEventListener('feedback-changed', f) }, [])
  const cols: Col<Feedback>[] = [
    { key: 'no', label: '#', text: r => String(r.no), cell: r => r.no },
    { key: 'page', label: 'Màn', text: r => r.page_label ?? r.page, cell: r => r.page_label ?? r.page },
    { key: 'where', label: 'Chỗ góp ý', text: r => where(r) || '—', cell: r => where(r) || '—' },
    { key: 'body', label: 'Nội dung', fixed: true, text: r => r.body, cell: r => <span title={r.body}>{r.body}</span> },
    { key: 'author', label: 'Người gửi', text: r => r.author_name ?? '—', cell: r => r.author_name ?? '—' },
    { key: 'org', label: 'Đơn vị', text: r => r.org_name ?? '—', cell: r => r.org_name ?? '—' },
    { key: 'role', label: 'Vai trò khi gửi', text: r => r.acting_role ?? '—', cell: r => r.acting_role ?? '—' },
    { key: 'at', label: 'Lúc', text: r => new Date(r.created_at).toLocaleDateString('vi-VN'), cell: r => fmt(r.created_at) },
    { key: 'st', label: 'Trạng thái', text: r => FB_STATUS[r.status], cell: r => <FbPill s={r.status} /> },
    { key: 'reply', label: 'KDI trả lời', off: true, text: r => r.reply ?? '', cell: r => r.reply || '—' },
  ]
  return <>
    {err && <p className="msg">{err}</p>}
    <DataTable fit id="kdi-gop-y-trang-thu" rows={rows} rowKey={r => r.id} cols={cols} noun="góp ý" onRow={r => openAt(r.id)} empty="Chưa có góp ý nào." />
  </>
}
