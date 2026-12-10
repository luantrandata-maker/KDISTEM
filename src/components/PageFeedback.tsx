// Góp ý ngay trên trang (migration 203, 204).
//  • Hai loại: "Góp ý giao diện, từ ngữ" (kind 'ui': gắn chỗ trên màn; bấm trúng chữ thì có Sửa chữ: chữ hiện tại → sửa thành)
//    và "Góp ý khác" (kind 'other': góp ý chung, tiêu đề + nội dung + tối đa 3 ảnh).
//  • Người cùng đơn vị thấy góp ý của nhau (ghim của người khác mờ hơn), KDI thấy tất cả.
//  • Nút "Góp ý (n)" cạnh nút Trợ giúp: bấm để vào chế độ góp ý (viền cam, Esc thoát), bấm vào chỗ muốn góp ý → ghim đánh số + ô nhập → "Gửi góp ý".
//    Trong chế độ góp ý, các ghim đã gửi trên màn này hiện lại; bấm ghim để xem nội dung, trạng thái, KDI trả lời.
//  • Lưu: màn (portal + mục menu), trang con đang mở, chỗ (đường dẫn phần tử + chữ trong phần tử + vị trí bấm), vai trò đang xem.
//  • FeedbackList: tab "Góp ý" trong khung Trợ giúp (Tất cả / 2 loại, lọc người, trạng thái, màn). FeedbackAdmin: tab "Góp ý trang thử" của KDI (Vấn đề & phản hồi).
//  • "Mở đúng chỗ": phát sự kiện 'feedback-open' { id } → lớp góp ý mở đúng màn và hiện ghim.
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { RoleKey } from '../lib/nav'
import { DataTable, type Col } from './DataTable'
import { Icon } from './Icon'
import { MultiSelect } from './MultiSelect'
import { downloadXlsx } from '../lib/sheet'

export type Feedback = {
  id: string; no: number; kind: 'ui' | 'other'; title: string | null; old_text: string | null; new_text: string | null; reason: string | null; images: string[] | null; org_id: string | null; author: string | null; portal: string; page: string; page_label: string | null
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
export const FB_KIND: Record<Feedback['kind'], string> = { ui: 'Giao diện, từ ngữ', other: 'Góp ý khác' }
/** Tiêu đề một góp ý: góp ý khác dùng tiêu đề người gửi đặt, góp ý giao diện dùng tên màn */
const headOf = (f: Feedback) => f.kind === 'other' ? f.title || 'Góp ý khác' : f.page_label ?? f.page
/** Nội dung: sửa chữ hiện ~~cũ~~ → mới (kèm lý do nếu có), còn lại là nội dung góp ý */
export function FbBody({ f }: { f: Feedback }) {
  if (f.old_text != null) return <div className="gybody"><del className="gydel">{f.old_text}</del> → <ins className="gyins">{f.new_text || '(bỏ chữ này)'}</ins>
    {f.reason && <small className="gyreason">Lý do: {f.reason}</small>}</div>
  return <p className="gybody">{f.body}</p>
}
const textOfFb = (f: Feedback) => f.old_text != null ? `${f.old_text} → ${f.new_text ?? ''}${f.reason ? ' · ' + f.reason : ''}` : f.body
const loadFeed = async () => {
  const { data, error } = await supabase.rpc('page_feedback_feed')
  return { rows: ((data as Feedback[]) ?? []).map(f => ({ ...f, kind: f.kind ?? 'ui' })), error: error ? errText(error.message) : '' }
}
let meId: string | null | undefined
const useMe = () => {
  const [me, setMe] = useState<string | null>(meId ?? null)
  useEffect(() => { if (meId === undefined) supabase.auth.getUser().then(({ data }) => { meId = data.user?.id ?? null; setMe(meId) }) }, [])
  return me
}

// ================= Ảnh góp ý (bucket "feedback-images", 204) =================
const IMG_BUCKET = 'feedback-images'
export function FbImages({ paths }: { paths: string[] | null }) {
  const [urls, setUrls] = useState<string[]>([])
  useEffect(() => {
    if (!paths?.length) return
    supabase.storage.from(IMG_BUCKET).createSignedUrls(paths, 3600).then(({ data }) => setUrls((data ?? []).map(d => d.signedUrl).filter(Boolean) as string[]))
  }, [paths?.join('|')])
  if (!paths?.length) return null
  return <div className="gythumbs">{urls.map((u, i) => <a key={i} href={u} target="_blank" rel="noreferrer"><img src={u} alt={`Ảnh ${i + 1}`} /></a>)}</div>
}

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
type Pending = { el: Element; loc: Loc; target: string; context: string | null; oldText: string | null }
/** Chữ của phần tử nhỏ nhất dưới chuột (để Sửa chữ): có chữ trực tiếp, không quá dài */
function leafText(t: Element | null): string | null {
  let e: Element | null = t
  while (e && !e.matches(BIG)) {
    const own = Array.from(e.childNodes).some(n => n.nodeType === 3 && (n.textContent ?? '').trim())
    if (own || e.matches('input, textarea')) {
      const s = e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement ? (e.value || e.placeholder) : clean((e as HTMLElement).innerText, 300)
      return s && s.length <= 200 ? s.trim() : null
    }
    e = e.parentElement
  }
  return null
}
export function FeedbackLayer({ portal, page, pageLabel, acting, go, dock }: {
  portal: RoleKey; page: string; pageLabel: string; acting: string
  /** Mở màn của góp ý; false nếu tài khoản này không có màn đó */
  go: (portal: string, page: string) => boolean
  /** Vị trí nút Trợ giúp: nút thường, đang mở khung, hay đã thu thành thẻ nhỏ */
  dock: 'fab' | 'open' | 'mini'
}) {
  const [mode, setMode] = useState(false)
  const [menu, setMenu] = useState(false)
  const [other, setOther] = useState(false)
  const me = useMe()
  const [items, setItems] = useState<Feedback[]>([])
  const [kdi, setKdi] = useState(false)
  const [pending, setPending] = useState<Pending | null>(null)
  const [focus, setFocus] = useState<{ id: string; note?: string; row?: Feedback } | null>(null)
  const [msg, setMsg] = useState('')
  // Khung Góp ý (bấm nút Góp ý): hai nút gửi + danh sách góp ý; bấm ra ngoài thì tự ẩn
  const [dial, setDial] = useState(false)
  const [add, setAdd] = useState(false)
  useEffect(() => { if (!menu) setAdd(false) }, [menu])
  const [listFocus, setListFocus] = useState<string | null>(null)
  const [unread, setUnread] = useState(0)
  const panel = useRef<HTMLDivElement>(null)
  const pins = useRef(new Map<string, HTMLElement>())
  const els = useRef(new Map<string, Element | null>())
  const pop = useRef<HTMLDivElement>(null), hover = useRef<HTMLDivElement>(null), sel = useRef<HTMLDivElement>(null)
  const showPins = mode || !!focus

  useEffect(() => { supabase.rpc('is_platform_admin').then(({ data }) => setKdi(!!data)) }, [])
  // Góp ý giao diện trên màn này: của mình, của người cùng đơn vị; KDI thấy tất cả (page_feedback_feed, 204)
  async function load() {
    const { rows } = await loadFeed()
    setItems(rows.filter(f => f.kind === 'ui' && f.portal === portal && f.page === page).sort((a, b) => a.no - b.no)); els.current.clear()
  }
  useEffect(() => { setPending(null) }, [portal, page])
  // KDI trả lời / đổi trạng thái góp ý của tôi → số trên nút Góp ý
  useEffect(() => {
    const f = () => supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('kind', 'feedback').eq('page', 'Góp ý của tôi').is('read_at', null).then(r => setUnread(r.count ?? 0))
    f(); const h = setInterval(f, 30000); window.addEventListener('notifications-changed', f)
    return () => { clearInterval(h); window.removeEventListener('notifications-changed', f) }
  }, [])
  // Bấm thông báo ở chuông → mở khung Góp ý tại đúng góp ý
  useEffect(() => {
    const h = (e: Event) => { setMode(false); setDial(false); setPending(null); setFocus(null); setListFocus((e as CustomEvent<{ id: string | null }>).detail?.id ?? null); setMenu(true) }
    window.addEventListener('feedback-panel', h); return () => window.removeEventListener('feedback-panel', h)
  }, [])
  // Bấm ra ngoài khung / các nút đã bung (trừ nút Góp ý và danh sách chọn của bộ lọc) → ẩn
  useEffect(() => {
    if (!menu && !dial) return
    const h = (e: PointerEvent) => { const t = e.target as Element | null; if (!t?.closest?.('.gypanel, .gydial, .gyfab, .mselpop')) { setMenu(false); setDial(false) } }
    document.addEventListener('pointerdown', h, true); return () => document.removeEventListener('pointerdown', h, true)
  }, [menu, dial])
  useEffect(() => { load(); const f = () => load(); window.addEventListener('feedback-changed', f); return () => window.removeEventListener('feedback-changed', f) }, [portal, page, kdi])

  // Mở đúng chỗ từ Góp ý của tôi / bảng của KDI
  const goRef = useRef(go); goRef.current = go
  useEffect(() => {
    const h = async (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail?.id; if (!id) return
      const f = (await loadFeed()).rows.find(x => x.id === id); if (!f) return
      setMode(false); setPending(null); setMenu(false)
      // Góp ý khác không gắn chỗ: mở màn đã gửi (nếu được) và hiện ô góp ý giữa màn
      if (f.kind === 'other') { if (!(f.portal === portal && f.page === page)) goRef.current(f.portal, f.page); return setFocus({ id, row: f }) }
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
      setPending({ el, oldText: leafText(e.target as Element), target: labelOf(el), context: contextNow(), loc: { path: pathOf(el), tag: el.tagName.toLowerCase(), text: textOf(el),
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
    if (!mode && !focus && !pending && !menu && !dial) return
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault(); e.stopPropagation()
      if (dial) setDial(false); else if (menu) setMenu(false); else if (pending) setPending(null); else if (focus) setFocus(null); else setMode(false)
    }
    document.addEventListener('keydown', k, true); return () => document.removeEventListener('keydown', k, true)
  }, [mode, focus, pending, menu, dial])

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

  async function send(v: { body: string; old_text?: string; new_text?: string; reason?: string }) {
    if (!pending) return
    const { error } = await supabase.from('page_feedback').insert({ kind: 'ui', portal, page, page_label: pageLabel, context: pending.context, target: pending.target,
      locator: pending.loc, acting_role: acting, ...v })
    if (error) return setMsg(errText(error.message))
    setMsg(''); setPending(null); await load(); window.dispatchEvent(new Event('feedback-changed'))
  }

  const cur = focus ? items.find(f => f.id === focus.id) ?? focus.row : undefined
  const count = items.length
  return <>
    {(mode || pending || focus) && <div className="gyui">
      {mode && <div className="gyframe" aria-hidden="true" />}
      {mode && <div className="gybanner" role="status">Đang góp ý: bấm vào chỗ hoặc chữ muốn góp ý · nút và menu tạm không hoạt động
        <button type="button" onClick={() => { setMode(false); setPending(null) }}>Thoát (Esc)</button></div>}
      <div className="gyhover" ref={hover} />
      {pending && !pending.el.matches(BIG) && <div className="gysel" ref={sel} />}
      {showPins && items.map(f => <button key={f.id} type="button" className={'gypin ' + f.status + (focus?.id === f.id ? ' on' : '') + (me && f.author !== me ? ' others' : '')} ref={n => { if (n) pins.current.set(f.id, n); else pins.current.delete(f.id) }}
        onClick={() => { setPending(null); setFocus(focus?.id === f.id ? null : { id: f.id }) }} title={`#${f.no} · ${clean(textOfFb(f), 80)}${f.author_name ? ' · ' + f.author_name : ''}`} aria-label={`Góp ý #${f.no}`}>{f.no}</button>)}
      {pending && <span className="gypin pend" ref={n => { if (n) pins.current.set('new', n); else pins.current.delete('new') }}>+</span>}
      {pending ? <NewBox key={pending.loc.path} boxRef={pop} head={`${pageLabel}${pending.context ? ' › ' + pending.context : ''} · ${pending.target} · đang xem như ${acting}`}
        oldText={pending.oldText} msg={msg} onCancel={() => { setPending(null); setMsg('') }} onSend={send} />
        : cur && <ViewBox key={cur.id} boxRef={pop} f={cur} note={focus?.note} kdi={kdi} onClose={() => setFocus(null)}
          onChanged={() => { load(); window.dispatchEvent(new Event('feedback-changed')) }} />}
    </div>}
    {menu && <div className={'gypanel gyui ' + dock} ref={panel} role="dialog" aria-label="Góp ý">
      <header><b>Góp ý</b>
        <button type="button" className="gyaddo" aria-expanded={add} onClick={() => setAdd(!add)}>+ Thêm góp ý</button>
        <button type="button" className="xbtn" onClick={() => setMenu(false)} aria-label="Đóng">✕</button>
        {add && <div className="gyaddmenu" role="menu">
          <button type="button" role="menuitem" onClick={() => { setMenu(false); setMode(true) }}><Icon n="pencil" size={14} /><span><b>Chọn để góp ý</b><small>Bấm vào chỗ trên màn để góp ý hoặc sửa chữ</small></span></button>
          <button type="button" role="menuitem" onClick={() => { setMenu(false); setOther(true) }}><Icon n="image" size={14} /><span><b>Góp ý khác</b><small>Góp ý chung, kèm ảnh</small></span></button>
        </div>}</header>
      <div className="gypbody"><FeedbackList focus={listFocus} onOpen={() => setMenu(false)} page={page} /></div>
    </div>}
    {other && <OtherBox head={`${pageLabel}${contextNow() ? ' › ' + contextNow() : ''}`} onClose={() => setOther(false)}
      onSend={async v => {
        const { error } = await supabase.from('page_feedback').insert({ kind: 'other', portal, page, page_label: pageLabel, context: contextNow(), acting_role: acting, ...v })
        if (error) return errText(error.message)
        setOther(false); window.dispatchEvent(new Event('feedback-changed')); return ''
      }} />}
    {/* Bấm nút Góp ý: bung 3 nút (chọn chỗ để góp ý · góp ý khác · xem góp ý); bấm ra ngoài thì thu lại */}
    {dial && <div className={'gydial gyui ' + dock} role="menu">
      <button type="button" role="menuitem" className="go" onClick={() => { setDial(false); setMode(true) }} title="Bấm vào chỗ trên màn để góp ý hoặc sửa chữ"><Icon n="pencil" size={15} />Chọn để góp ý</button>
      <button type="button" role="menuitem" onClick={() => { setDial(false); setOther(true) }} title="Góp ý chung, kèm ảnh">+ Góp ý khác</button>
      <button type="button" role="menuitem" className="see" onClick={() => { setDial(false); setListFocus(null); setMenu(true) }}><Icon n="inbox" size={15} />Xem góp ý
        {unread > 0 && <span className="fabcount" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}</button>
    </div>}
    <button type="button" className={'gyfab gyui ' + dock + (mode || dial || menu ? ' on' : '')} aria-pressed={mode} aria-expanded={dial} onClick={e => {
      e.currentTarget.blur(); setPending(null); setFocus(null); setMenu(false)
      if (mode) setMode(false); else setDial(!dial)
    }} title={mode ? 'Thoát chế độ góp ý (Esc)' : 'Góp ý, xem góp ý'}>
      {!mode && !dial && !menu && unread > 0 && <span className="fabcount" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}
      <Icon n="pencil" size={14} /><span>{mode ? 'Thoát góp ý' : 'Góp ý'}{!mode && count ? ` (${count})` : ''}</span></button>
  </>
}

/** Ô góp ý mới tại chỗ (một form): bấm trúng chữ thì có "Chữ hiện tại → Sửa thành" (không bắt buộc), luôn có ô Góp ý.
 *  Đổi chữ → góp ý sửa chữ (ô Góp ý thành lý do); không đổi chữ → góp ý thường. */
function NewBox({ boxRef, head, oldText, msg, onCancel, onSend }: { boxRef: React.RefObject<HTMLDivElement>; head: string; oldText: string | null; msg: string; onCancel: () => void
  onSend: (v: { body: string; old_text?: string; new_text?: string; reason?: string }) => Promise<void> }) {
  const [body, setBody] = useState('')
  const [to, setTo] = useState(oldText ?? '')
  const [busy, setBusy] = useState(false)
  const ta = useRef<HTMLTextAreaElement>(null), toRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { const t = setTimeout(() => { if (oldText) { toRef.current?.focus(); toRef.current?.select() } else ta.current?.focus() }, 30); return () => clearTimeout(t) }, [])
  const fix = !!oldText && to.trim() !== oldText.trim()
  const ok = fix || !!body.trim()
  const go = async () => {
    if (!ok || busy) return; setBusy(true)
    await onSend(fix ? { old_text: oldText!.trim(), new_text: to.trim(), reason: body.trim() || undefined,
      body: `Sửa “${oldText!.trim()}” thành “${to.trim()}”${body.trim() ? '. ' + body.trim() : ''}` } : { body: body.trim() })
    setBusy(false)
  }
  const key = (e: React.KeyboardEvent) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) go() }
  return <div className="gypop" ref={boxRef} role="dialog" aria-label="Góp ý mới">
    <small className="gyhead">Góp ý mới · {head}</small>
    {oldText && <>
      <div className="gylbl"><span>Chữ hiện tại</span><div className="gyold">{oldText}</div></div>
      <label className="gylbl"><span>Sửa thành <small className="sub">(không bắt buộc)</small></span><textarea rows={1} ref={toRef} value={to} onChange={e => setTo(e.target.value)} maxLength={500} onKeyDown={key} /></label>
    </>}
    <label className="gylbl"><span>{oldText ? 'Góp ý / lý do' : 'Góp ý'}</span>
      <textarea rows={oldText ? 2 : 3} ref={ta} value={body} onChange={e => setBody(e.target.value)} maxLength={4000} placeholder="Nội dung góp ý…" onKeyDown={key} /></label>
    {msg && <p className="msg">{msg}</p>}
    <div className="gyacts"><button type="button" onClick={onCancel}>Huỷ</button><button type="button" className="primary" disabled={!ok || busy} onClick={go}>{busy ? 'Đang gửi…' : 'Gửi góp ý'}</button></div>
  </div>
}

/** Góp ý khác: hộp thoại giữa màn, tiêu đề + nội dung + tối đa 3 ảnh (chọn tệp hoặc dán Ctrl V) */
function OtherBox({ head, onClose, onSend }: { head: string; onClose: () => void; onSend: (v: { title: string; body: string; images: string[] }) => Promise<string> }) {
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const previews = files.map(f => URL.createObjectURL(f))
  useEffect(() => () => previews.forEach(u => URL.revokeObjectURL(u)), [files])
  const add = (list: File[]) => {
    const imgs = list.filter(f => f.type.startsWith('image/'))
    const big = imgs.find(f => f.size > 3 * 1024 * 1024)
    if (big) setErr(`Ảnh “${big.name}” lớn hơn 3 MB.`); else setErr('')
    setFiles(x => [...x, ...imgs.filter(f => f.size <= 3 * 1024 * 1024)].slice(0, 3))
  }
  useEffect(() => {
    const paste = (e: ClipboardEvent) => { const f = Array.from(e.clipboardData?.files ?? []); if (f.length) { e.preventDefault(); add(f) } }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() } }
    document.addEventListener('paste', paste); document.addEventListener('keydown', esc, true)
    return () => { document.removeEventListener('paste', paste); document.removeEventListener('keydown', esc, true) }
  }, [])
  async function go() {
    if (!title.trim() || !body.trim() || busy) return
    setBusy(true); setErr('')
    const uid = meId ?? (await supabase.auth.getUser()).data.user?.id
    const paths: string[] = []
    for (const f of files) {
      const ext = (f.name.split('.').pop() || f.type.split('/')[1] || 'png').toLowerCase().replace(/[^a-z0-9]/g, '')
      const path = `${uid}/${crypto.randomUUID()}.${ext}`
      const { error } = await supabase.storage.from(IMG_BUCKET).upload(path, f, { contentType: f.type })
      if (error) { setBusy(false); return setErr(/bucket|not found/i.test(error.message) ? 'Kho ảnh góp ý chưa sẵn sàng (migration 204).' : error.message) }
      paths.push(path)
    }
    const e = await onSend({ title: title.trim(), body: body.trim(), images: paths })
    setBusy(false); if (e) setErr(e)
  }
  return <div className="gyshade" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className="gydlg" role="dialog" aria-label="Góp ý khác">
      <b className="gydlgh">Góp ý khác</b>
      <small className="gyhead">Góp ý về chức năng, giao diện, quy trình… Màn đang xem được ghi kèm: {head}</small>
      <label className="gylbl"><span>Tiêu đề *</span><input autoFocus value={title} onChange={e => setTitle(e.target.value)} maxLength={200} placeholder="VD: Nên có nút in lịch theo tuần" /></label>
      <label className="gylbl"><span>Nội dung *</span><textarea rows={4} value={body} onChange={e => setBody(e.target.value)} maxLength={4000} placeholder="Mô tả vấn đề và đề xuất…" /></label>
      <div className="gylbl"><span>Hình ảnh (tối đa 3 ảnh, mỗi ảnh ≤ 3 MB, dán Ctrl V được)</span>
        <div className="gythumbs">
          {previews.map((u, i) => <span key={u} className="gythumb"><img src={u} alt={`Ảnh ${i + 1}`} />
            <button type="button" aria-label="Bỏ ảnh" onClick={() => setFiles(files.filter((_, k) => k !== i))}>✕</button></span>)}
          {files.length < 3 && <label className="gyaddimg" title="Thêm ảnh">+<input type="file" accept="image/*" multiple hidden onChange={e => { add(Array.from(e.target.files ?? [])); e.target.value = '' }} /></label>}
        </div></div>
      {err && <p className="msg">{err}</p>}
      <div className="gyacts"><button type="button" onClick={onClose}>Huỷ</button>
        <button type="button" className="primary" disabled={!title.trim() || !body.trim() || busy} onClick={go}>{busy ? 'Đang gửi…' : 'Gửi góp ý'}</button></div>
    </div>
  </div>
}

function ViewBox({ boxRef, f, note, kdi, onClose, onChanged }: { boxRef: React.RefObject<HTMLDivElement>; f: Feedback; note?: string; kdi: boolean; onClose: () => void; onChanged: () => void }) {
  const me = useMe()
  const [err, setErr] = useState('')
  const mine = me && f.author === me
  async function del() {
    if (!confirm(`Xoá góp ý #${f.no}?`)) return
    const { error } = await supabase.from('page_feedback').delete().eq('id', f.id)
    if (error) return setErr(errText(error.message))
    onClose(); onChanged()
  }
  return <div className="gypop" ref={boxRef} role="dialog" aria-label={`Góp ý #${f.no}`}>
    <div className="gytop"><b>#{f.no} · {headOf(f)}</b><FbPill s={f.status} />
      {mine && f.status === 'new' && <button type="button" className="xbtn" onClick={del} title="Xoá góp ý" aria-label="Xoá góp ý"><Icon n="trash" size={14} /></button>}
      <button type="button" className="xbtn" onClick={onClose} aria-label="Đóng">✕</button></div>
    <small className="gyhead">{[f.kind === 'other' ? 'Góp ý khác · ' + (f.page_label ?? f.page) : where(f), f.author_name, f.acting_role && 'đang xem như ' + f.acting_role, fmt(f.created_at)].filter(Boolean).join(' · ')}</small>
    {note && <p className="gynote">{note}</p>}
    <FbBody f={f} /><FbImages paths={f.images} />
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

// ================= Xuất Excel =================
/** Xuất danh sách góp ý ra .xlsx (đủ cột: loại, màn, chỗ, sửa chữ, nội dung, người gửi, trạng thái, KDI trả lời) */
export function exportFeedback(rows: Feedback[], file = 'Gop-y') {
  const t = (iso: string | null) => iso ? new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : ''
  return downloadXlsx(file, [
    { key: 'no', label: '#', width: 6 }, { key: 'kind', label: 'Loại', width: 18 }, { key: 'page', label: 'Màn', width: 26 }, { key: 'ctx', label: 'Trang con', width: 26 },
    { key: 'where', label: 'Chỗ góp ý', width: 34 }, { key: 'title', label: 'Tiêu đề', width: 28 }, { key: 'old', label: 'Chữ hiện tại', width: 26 }, { key: 'new', label: 'Sửa thành', width: 26 },
    { key: 'body', label: 'Nội dung / lý do', width: 50 }, { key: 'img', label: 'Số ảnh', width: 8 }, { key: 'who', label: 'Người gửi', width: 20 }, { key: 'org', label: 'Đơn vị', width: 26 },
    { key: 'role', label: 'Vai trò khi gửi', width: 26 }, { key: 'at', label: 'Lúc gửi', width: 16 }, { key: 'st', label: 'Trạng thái', width: 12 },
    { key: 'reply', label: 'KDI trả lời', width: 40 }, { key: 'rat', label: 'Lúc trả lời', width: 16 },
  ], rows.map(f => [f.no, f.kind === 'ui' && f.old_text != null ? 'Sửa chữ' : FB_KIND[f.kind], f.page_label ?? f.page, f.context ?? '', f.kind === 'other' ? '' : f.target ?? '',
    f.title ?? '', f.old_text ?? '', f.new_text ?? '', f.old_text != null ? f.reason ?? '' : f.body, f.images?.length ?? 0, f.author_name ?? '', f.org_name ?? '',
    f.acting_role ?? '', t(f.created_at), FB_STATUS[f.status], f.reply ?? '', t(f.replied_at)]), 'Góp ý')
}

// ================= Khung Góp ý: danh sách =================
type Kind = 'all' | Feedback['kind']
/** Khung Góp ý (bấm nút Góp ý): Tất cả / Giao diện, từ ngữ / Góp ý khác; lọc Của tôi / Của mọi người, trạng thái, màn này */
export function FeedbackList({ focus, onOpen, page }: { focus: string | null; onOpen: () => void; page: string }) {
  const me = useMe()
  const [rows, setRows] = useState<Feedback[] | null>(null)
  const [err, setErr] = useState('')
  const [kind, setKind] = useState<Kind>('all')
  const [who, setWho] = useState<'all' | 'mine'>('mine')
  const [st, setSt] = useState<string[]>([])
  const [here, setHere] = useState(false)
  async function load() {
    const r = await loadFeed(); setErr(r.error); setRows(r.rows)
    // Đã xem phản hồi của KDI → tắt số trên chuông và trên tab
    const n = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('kind', 'feedback').eq('page', 'Góp ý của tôi').is('read_at', null).select('id')
    if (n.data?.length) window.dispatchEvent(new Event('notifications-changed'))
  }
  useEffect(() => { load(); const f = () => load(); window.addEventListener('feedback-changed', f); return () => window.removeEventListener('feedback-changed', f) }, [])
  // Mở từ chuông: hiện đủ để thấy góp ý đó
  useEffect(() => { if (focus) { setKind('all'); setWho('mine'); setSt([]); setHere(false) } }, [focus])
  const box = useRef<HTMLUListElement>(null)
  useEffect(() => { if (focus && rows) box.current?.querySelector(`[data-id="${focus}"]`)?.scrollIntoView({ block: 'nearest' }) }, [focus, rows])
  if (!rows) return <p className="sub">Đang tải…</p>
  const base = rows.filter(f => (who === 'all' || f.author === me) && (!st.length || st.includes(f.status)) && (!here || f.page === page))
  const n = (k: Kind) => base.filter(f => k === 'all' || f.kind === k).length
  const shown = base.filter(f => kind === 'all' || f.kind === kind)
  return <div className="helptickets gyfeed">
    {err && <p className="msg">{err}</p>}
    <div className="gychips" role="tablist">{(['all', 'ui', 'other'] as Kind[]).map(k =>
      <button key={k} type="button" role="tab" aria-selected={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{k === 'all' ? 'Tất cả góp ý' : FB_KIND[k]} ({n(k)})</button>)}</div>
    <div className="gyfilters">
      <div className="gyseg"><button type="button" className={who === 'mine' ? 'on' : ''} onClick={() => setWho('mine')}>Của tôi</button><button type="button" className={who === 'all' ? 'on' : ''} onClick={() => setWho('all')}>Của mọi người</button></div>
      <MultiSelect compact value={st} onChange={setSt} options={Object.entries(FB_STATUS)} placeholder="Mọi trạng thái" ariaLabel="Lọc trạng thái" />
      <label className="gyhere"><input type="checkbox" checked={here} onChange={e => setHere(e.target.checked)} /> Màn này</label>
      {shown.length > 0 && <button type="button" className="linkish gyexport" onClick={() => exportFeedback(shown)} title="Xuất các góp ý đang hiện ra Excel">Xuất Excel</button>}
    </div>
    {!shown.length ? <p className="sub">{rows.length ? 'Không có góp ý nào theo bộ lọc này.' : 'Chưa có góp ý nào.'}</p>
      : <ul className="gylist" ref={box}>{shown.map(f => <li key={f.id} data-id={f.id} className={focus === f.id ? 'on' : ''}>
        <div className="gytop"><b>#{f.no} · {headOf(f)}</b><FbPill s={f.status} /></div>
        <small>{[f.kind === 'other' ? 'Góp ý khác · ' + (f.page_label ?? f.page) : where(f), f.author === me ? 'Bạn' : f.author_name, fmt(f.created_at)].filter(Boolean).join(' · ')}</small>
        <FbBody f={f} /><FbImages paths={f.images} />
        {f.reply && <div className="gyreply"><b>KDI trả lời:</b> {f.reply}</div>}
        {f.kind === 'ui' && <button type="button" className="linkish" onClick={() => { onOpen(); openAt(f.id) }}>Mở đúng chỗ ›</button>}
      </li>)}</ul>}
  </div>
}

// ================= Vận hành KDI › Vấn đề & phản hồi › Góp ý trang thử =================
export function FeedbackAdmin() {
  const [rows, setRows] = useState<Feedback[]>([])
  const [err, setErr] = useState('')
  const load = () => loadFeed().then(r => { setErr(r.error); setRows(r.rows) })
  useEffect(() => { load(); const f = () => load(); window.addEventListener('feedback-changed', f); return () => window.removeEventListener('feedback-changed', f) }, [])
  const cols: Col<Feedback>[] = [
    { key: 'no', label: '#', text: r => String(r.no), cell: r => r.no },
    { key: 'kind', label: 'Loại', text: r => r.kind === 'ui' && r.old_text != null ? 'Sửa chữ' : FB_KIND[r.kind], cell: r => r.kind === 'ui' && r.old_text != null ? 'Sửa chữ' : FB_KIND[r.kind] },
    { key: 'page', label: 'Màn', text: r => r.page_label ?? r.page, cell: r => r.page_label ?? r.page },
    { key: 'where', label: 'Chỗ góp ý', text: r => r.kind === 'other' ? '' : where(r), cell: r => r.kind === 'other' ? '—' : where(r) || '—' },
    { key: 'body', label: 'Nội dung', fixed: true, text: r => (r.title ? r.title + ' · ' : '') + textOfFb(r), cell: r => r.old_text != null
      ? <span title={textOfFb(r)}><del className="gydel">{r.old_text}</del> → <ins className="gyins">{r.new_text}</ins></span>
      : <span title={r.body}>{r.title && <b>{r.title} · </b>}{r.body}</span> },
    { key: 'img', label: 'Ảnh', off: true, text: r => String(r.images?.length ?? 0), cell: r => r.images?.length ? r.images.length : '—' },
    { key: 'author', label: 'Người gửi', text: r => r.author_name ?? '—', cell: r => r.author_name ?? '—' },
    { key: 'org', label: 'Đơn vị', text: r => r.org_name ?? '—', cell: r => r.org_name ?? '—' },
    { key: 'role', label: 'Vai trò khi gửi', text: r => r.acting_role ?? '—', cell: r => r.acting_role ?? '—' },
    { key: 'at', label: 'Lúc', text: r => new Date(r.created_at).toLocaleDateString('vi-VN'), cell: r => fmt(r.created_at) },
    { key: 'st', label: 'Trạng thái', text: r => FB_STATUS[r.status], cell: r => <FbPill s={r.status} /> },
    { key: 'reply', label: 'KDI trả lời', off: true, text: r => r.reply ?? '', cell: r => r.reply || '—' },
  ]
  return <>
    {err && <p className="msg">{err}</p>}
    <DataTable fit id="kdi-gop-y-trang-thu" rows={rows} rowKey={r => r.id} cols={cols} noun="góp ý" onRow={r => openAt(r.id)} empty="Chưa có góp ý nào."
      right={<button type="button" disabled={!rows.length} onClick={() => exportFeedback(rows, 'Gop-y-trang-thu')}>Xuất Excel</button>} />
  </>
}
