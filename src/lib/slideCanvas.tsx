// Slide soạn tự do kiểu Google Slides (chốt 18/12): mỗi slide là một khung 16:9 chứa các thành phần đặt tự do
// (hộp chữ, ảnh, hình, đường). Vị trí, cỡ theo % khung; cỡ chữ theo px ở khung rộng 960 (hiện bằng cqw để co theo mọi cỡ:
// ô thu nhỏ, khung soạn, trình chiếu, màn học sinh). Slide câu hỏi, hoạt động từ Kho, video vẫn theo mẫu (có tương tác riêng).
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Slide } from '../pages/teacher/Lessons'

export type ElKind = 'text' | 'image' | 'shape' | 'line'
export type ShapeKind = 'rect' | 'round' | 'ellipse' | 'tri' | 'arrow' | 'star'
export type SEl = {
  id: string; t: ElKind
  /** Vị trí, cỡ theo % khung slide; xoay theo độ */
  x: number; y: number; w: number; h: number; rot?: number
  // Chữ
  text?: string; fs?: number; bold?: boolean; italic?: boolean; under?: boolean; color?: string
  align?: 'left' | 'center' | 'right'; valign?: 'top' | 'middle' | 'bottom'; font?: FontKey; list?: boolean
  // Ảnh
  src?: string; fit?: 'cover' | 'contain'; radius?: number
  // Hình, đường; fill cũng là nền của hộp chữ
  shape?: ShapeKind; fill?: string; stroke?: string; sw?: number
  /** Khoá: không kéo / đổi cỡ được */
  lock?: boolean
  /** Chữ gợi ý khi hộp chữ trống (chỉ hiện lúc soạn) */
  ph?: string
}
export const FONTS = { sans: ['Mặc định', 'Inter, system-ui, sans-serif'], serif: ['Có chân', 'Georgia, "Times New Roman", serif'],
  round: ['Tròn', '"Nunito", "Segoe UI", system-ui, sans-serif'], mono: ['Máy chữ', 'Consolas, "Courier New", monospace'],
  hand: ['Viết tay', '"Comic Sans MS", "Segoe Print", cursive'] } as const
export type FontKey = keyof typeof FONTS
export const FONT_SIZES = [12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 96]
export const SHAPES: Record<ShapeKind, string> = { rect: 'Chữ nhật', round: 'Chữ nhật bo góc', ellipse: 'Hình tròn / elip', tri: 'Tam giác', arrow: 'Mũi tên', star: 'Ngôi sao' }
export const uidE = () => Math.random().toString(36).slice(2, 9)
const r1 = (n: number) => Math.round(n * 10) / 10

export function newEl(t: ElKind, p: Partial<SEl> = {}): SEl {
  const base = { id: uidE(), t } as SEl
  if (t === 'text') return { ...base, x: 30, y: 38, w: 40, h: 14, text: '', fs: 28, ...p }
  if (t === 'image') return { ...base, x: 30, y: 22, w: 40, h: 56, fit: 'cover', ...p }
  if (t === 'line') return { ...base, x: 30, y: 50, w: 40, h: 0, stroke: '#334155', sw: 3, ...p }
  return { ...base, x: 38, y: 32, w: 24, h: 36, shape: 'rect', fill: '#bfdbfe', stroke: '#1e40af', sw: 0, ...p }
}

// ===== Hình vẽ bằng SVG (co giãn theo khung thành phần) =====
const shapePath = (s: ShapeKind) => s === 'tri' ? 'M50 2 L98 98 L2 98 Z'
  : s === 'arrow' ? 'M2 35 L62 35 L62 8 L98 50 L62 92 L62 65 L2 65 Z'
  : s === 'star' ? 'M50 3 L62 37 L98 38 L69 59 L80 95 L50 74 L20 95 L31 59 L2 38 L38 37 Z' : ''
function ShapeSvg({ e }: { e: SEl }) {
  const sw = e.sw ?? 0, st = sw > 0 ? e.stroke ?? '#1e40af' : undefined
  // Chữ nhật, bo góc, elip vẽ bằng khung CSS (góc bo không bị kéo méo khi đổi tỉ lệ); hình khác bằng SVG
  if (!e.shape || e.shape === 'rect' || e.shape === 'round' || e.shape === 'ellipse')
    return <div className="slel-box" style={{ background: e.fill, border: st ? `${cq(sw)} solid ${st}` : undefined,
      borderRadius: e.shape === 'ellipse' ? '50%' : e.shape === 'round' ? cq(e.radius ?? 18) : undefined }} />
  return <svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" style={{ overflow: 'visible', display: 'block' }} aria-hidden="true">
    <path d={shapePath(e.shape)} fill={e.fill ?? 'none'} stroke={st ?? 'none'} strokeWidth={sw} vectorEffect="non-scaling-stroke" />
  </svg>
}

const cq = (px: number) => `${r1(px / 9.6 * 100) / 100}cqw`
export function textStyle(e: SEl): CSSProperties {
  const va = e.valign ?? (e.t === 'shape' ? 'middle' : 'top')
  return { fontSize: cq(e.fs ?? 28), fontWeight: e.bold ? 700 : 400, fontStyle: e.italic ? 'italic' : undefined, textDecoration: e.under ? 'underline' : undefined,
    color: e.color, textAlign: e.align ?? 'left', fontFamily: e.font ? FONTS[e.font][1] : undefined, background: e.fill,
    justifyContent: va === 'middle' ? 'center' : va === 'bottom' ? 'flex-end' : 'flex-start' }
}
const boxStyle = (e: SEl): CSSProperties => ({ left: e.x + '%', top: e.y + '%', width: e.w + '%', height: e.t === 'line' ? 0 : e.h + '%',
  transform: e.rot ? `rotate(${e.rot}deg)` : undefined })

/** Nội dung một thành phần (không có khung chọn) */
export function ElBody({ e }: { e: SEl }) {
  if (e.t === 'text') {
    const ls = (e.text ?? '').split('\n')
    return <div className="slel-text" style={textStyle(e)}>
      {e.list ? <ul>{ls.map((l, i) => <li key={i}>{l || '\u00a0'}</li>)}</ul> : ls.map((l, i) => <p key={i}>{l || '\u00a0'}</p>)}</div>
  }
  if (e.t === 'image') return e.src ? <img className="slel-img" src={e.src} alt="" draggable={false} style={{ objectFit: e.fit ?? 'cover', borderRadius: e.radius ? cq(e.radius) : undefined }} />
    : <div className="slel-imgph">Ảnh</div>
  if (e.t === 'line') return <div className="slel-line" style={{ borderTop: `${cq(e.sw ?? 3)} solid ${e.stroke ?? '#334155'}` }} />
  return <><ShapeSvg e={e} />{e.text ? <div className="slel-text onshape" style={{ ...textStyle(e), background: undefined }}>
    {e.text.split('\n').map((l, i) => <p key={i}>{l || '\u00a0'}</p>)}</div> : null}</>
}

/** Lớp các thành phần của slide tự do (dùng trong SlideView khi chỉ xem) */
export function FreeEls({ els }: { els: SEl[] }) {
  return <>{els.map(e => <div key={e.id} className={'slel t-' + e.t} style={boxStyle(e)}><ElBody e={e} /></div>)}</>
}

// ===== Soạn trên khung =====
type Drag = { mode: 'move' | 'resize' | 'rotate'; dir?: string; x0: number; y0: number; start: SEl[]; ids: string[] }
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const SNAP = 1

/** Khung soạn tự do: bấm chọn (Shift: chọn thêm), kéo để di chuyển, kéo ô vuông để đổi cỡ, kéo chấm tròn để xoay,
 *  bấm đúp hộp chữ để gõ; đường gióng hồng khi thẳng hàng với mép / giữa slide hoặc thành phần khác. */
export function FreeCanvas({ els, onChange, onBegin, sel, setSel, editing, setEditing, frame, children }: {
  els: SEl[]; onChange: (els: SEl[]) => void
  /** Gọi trước mỗi thay đổi (để lưu một bước Hoàn tác) */
  onBegin: () => void
  sel: string[]; setSel: (ids: string[]) => void; editing: string | null; setEditing: (id: string | null) => void
  /** Lớp khung slide (nền, chủ đề, nhận diện) */
  frame: (inner: ReactNode) => ReactNode; children?: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [guides, setGuides] = useState<{ v: number[]; h: number[] }>({ v: [], h: [] })
  useEffect(() => {
    if (!drag) return
    const rect = box.current!.getBoundingClientRect()
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - drag.x0) / rect.width * 100, dy = (ev.clientY - drag.y0) / rect.height * 100
      const others = drag.start.filter(e => !drag.ids.includes(e.id))
      const vx = [0, 50, 100, ...others.flatMap(o => [o.x, o.x + o.w / 2, o.x + o.w])]
      const hy = [0, 50, 100, ...others.flatMap(o => [o.y, o.y + o.h / 2, o.y + o.h])]
      const gv: number[] = [], gh: number[] = []
      let next: SEl[]
      if (drag.mode === 'move') {
        // Gióng theo thành phần đầu tiên đang kéo
        const p = drag.start.find(e => e.id === drag.ids[0])!
        let ddx = dx, ddy = dy
        if (!ev.altKey) {
          const cx = [p.x + dx, p.x + p.w / 2 + dx, p.x + p.w + dx], cy = [p.y + dy, p.y + p.h / 2 + dy, p.y + p.h + dy]
          let bx = SNAP + 1, by = SNAP + 1
          cx.forEach(c => vx.forEach(v => { const d = v - c; if (Math.abs(d) < Math.abs(bx)) bx = d }))
          cy.forEach(c => hy.forEach(v => { const d = v - c; if (Math.abs(d) < Math.abs(by)) by = d }))
          if (Math.abs(bx) <= SNAP) { ddx += bx; cx.forEach(c => { const v = c + bx; if (vx.some(x => Math.abs(x - v) < 0.05)) gv.push(v) }) }
          if (Math.abs(by) <= SNAP) { ddy += by; cy.forEach(c => { const v = c + by; if (hy.some(y => Math.abs(y - v) < 0.05)) gh.push(v) }) }
        }
        next = drag.start.map(e => drag.ids.includes(e.id) && !e.lock ? { ...e, x: r1(e.x + ddx), y: r1(e.y + ddy) } : e)
      } else if (drag.mode === 'resize') {
        const d = drag.dir!
        // Tính trong hệ toạ độ của thành phần (đã xoay), giữ cạnh đối diện đứng yên trên màn hình
        next = drag.start.map(e => {
          if (e.id !== drag.ids[0]) return e
          const W = rect.width / 100, Hh = rect.height / 100, t = (e.rot ?? 0) * Math.PI / 180, cos = Math.cos(t), sin = Math.sin(t)
          const pdx = dx * W, pdy = dy * Hh, lx = pdx * cos + pdy * sin, ly = -pdx * sin + pdy * cos
          const w0 = e.w * W, h0 = e.h * Hh, minW = 2 * W, minH = e.t === 'line' ? 0 : 2 * Hh
          let w = w0, h = h0
          if (d.includes('e')) w = Math.max(minW, w0 + lx)
          if (d.includes('w')) w = Math.max(minW, w0 - lx)
          if (d.includes('s')) h = Math.max(minH, h0 + ly)
          if (d.includes('n')) h = Math.max(minH, h0 - ly)
          // Ảnh kéo góc giữ tỉ lệ (Shift để kéo tự do)
          if (e.t === 'image' && d.length === 2 && !ev.shiftKey) h = w * h0 / w0
          const cxL = d.includes('e') ? (w - w0) / 2 : d.includes('w') ? -(w - w0) / 2 : 0
          const cyL = d.includes('s') ? (h - h0) / 2 : d.includes('n') ? -(h - h0) / 2 : 0
          const cx = (e.x + e.w / 2) * W + cxL * cos - cyL * sin, cy = (e.y + e.h / 2) * Hh + cxL * sin + cyL * cos
          return { ...e, x: r1((cx - w / 2) / W), y: r1((cy - h / 2) / Hh), w: r1(w / W), h: r1(h / Hh) }
        })
      } else {
        next = drag.start.map(e => {
          if (e.id !== drag.ids[0]) return e
          const cx = rect.left + (e.x + e.w / 2) / 100 * rect.width, cy = rect.top + (e.y + e.h / 2) / 100 * rect.height
          let a = Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180 / Math.PI + 90
          if (!ev.shiftKey) { const s = Math.round(a / 15) * 15; if (Math.abs(s - a) < 4) a = s }
          return { ...e, rot: Math.round(((a % 360) + 360) % 360) || undefined }
        })
      }
      setGuides({ v: gv, h: gh })
      onChange(next)
    }
    const up = () => { setDrag(null); setGuides({ v: [], h: [] }) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
  }, [drag])

  const start = (ev: React.PointerEvent, mode: Drag['mode'], ids: string[], dir?: string) => {
    ev.stopPropagation(); ev.preventDefault()
    onBegin(); setDrag({ mode, dir, x0: ev.clientX, y0: ev.clientY, start: els, ids })
  }
  const down = (ev: React.PointerEvent, e: SEl) => {
    if (editing === e.id) return
    ev.stopPropagation()
    const ids = ev.shiftKey ? (sel.includes(e.id) ? sel.filter(x => x !== e.id) : [...sel, e.id]) : sel.includes(e.id) ? sel : [e.id]
    setSel(ids); if (editing) setEditing(null)
    if (!e.lock && ids.includes(e.id)) start(ev, 'move', [e.id, ...ids.filter(x => x !== e.id)])
  }
  const one = sel.length === 1 ? els.find(e => e.id === sel[0]) : undefined
  const inner = <div className="slcanvas" ref={box} onPointerDown={() => { setSel([]); setEditing(null) }}>
    {els.map(e => {
      const on = sel.includes(e.id)
      return <div key={e.id} className={'slel t-' + e.t + (on ? ' on' : '') + (e.lock ? ' locked' : '')} style={boxStyle(e)}
        onPointerDown={ev => down(ev, e)} onDoubleClick={() => { if (e.t === 'text' || e.t === 'shape') setEditing(e.id) }}>
        {editing === e.id && (e.t === 'text' || e.t === 'shape')
          ? <textarea className="slel-text slel-edit" autoFocus value={e.text ?? ''} style={textStyle(e)} onPointerDown={ev => ev.stopPropagation()}
              onFocus={ev => { onBegin(); const n = ev.target.value.length; ev.target.setSelectionRange(n, n) }} onChange={ev => onChange(els.map(x => x.id === e.id ? { ...x, text: ev.target.value } : x))}
              onKeyDown={ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); setEditing(null) } }} placeholder="Gõ chữ" aria-label="Nội dung hộp chữ" />
          : <><ElBody e={e} />
            {e.t === 'text' && !e.text && <span className="slel-ph" style={textStyle({ ...e, fill: undefined })}>{e.ph || 'Bấm đúp để gõ chữ'}</span>}</>}
        {on && one?.id === e.id && !e.lock && editing !== e.id && <>
          {(e.t === 'line' ? ['w', 'e'] : HANDLES).map(d => <span key={d} className={'slh h-' + d} onPointerDown={ev => start(ev, 'resize', [e.id], d)} />)}
          {e.t !== 'line' && <span className="slrot" title="Kéo để xoay" onPointerDown={ev => start(ev, 'rotate', [e.id])} />}
        </>}
      </div>
    })}
    {guides.v.map((v, i) => <i key={'v' + i} className="slguide v" style={{ left: v + '%' }} />)}
    {guides.h.map((h, i) => <i key={'h' + i} className="slguide h" style={{ top: h + '%' }} />)}
    {children}
  </div>
  return <>{frame(inner)}</>
}

// ===== Chuyển slide theo mẫu (bìa, nội dung, nhiệm vụ) sang slide tự do, giữ chữ, ảnh, chủ đề, nhận diện =====
const SZ = { s: 0.85, m: 1, l: 1.2, xl: 1.45 }
const GRID_FILLS = ['#fef3c7', '#dbeafe', '#dcfce7', '#fce7f3', '#ede9fe', '#ffedd5']
/** Loại slide soạn tự do được (câu hỏi, video / hình, hoạt động vẫn theo mẫu) */
export const isFreeKind = (k: Slide['kind']) => k === 'title' || k === 'content' || k === 'task'
export function toFree(s: Slide): Slide {
  if (s.els || !isFreeKind(s.kind)) return s
  const lay = s.layout ?? 'text', z = SZ[s.size ?? 'm']
  const top = s.brand?.bar && s.kind !== 'title' ? 11 : 7, bottom = s.brand?.num ? 90 : 93
  const cover = s.kind === 'title' || lay === 'center'
  const img = s.image && s.fit !== 'bg' ? s.image : undefined
  const side = !!img && !cover && lay !== 'two'
  const split = s.split ?? 46, iw = side ? r1(90 * split / 100 - 1.5) : 0, tw = side ? r1(90 - iw - 3) : 90
  const tx = side && lay === 'img-left' ? r1(5 + iw + 3) : 5
  const align = s.align ?? (cover ? 'center' : 'left')
  const base: Partial<SEl> = { color: s.color, align }
  const els: SEl[] = []
  const lines = (t?: string) => (t ?? '').split('\n').map(x => x.trim()).filter(Boolean)
  if (cover) {
    els.push(newEl('text', { ...base, x: 8, y: 30, w: 84, h: 20, text: s.title, fs: Math.round((s.kind === 'title' ? 52 : 46) * z), bold: true, valign: 'bottom', ph: 'Bấm đúp để thêm tiêu đề' }))
    els.push(newEl('text', { ...base, x: 12, y: 53, w: 76, h: 22, text: s.body ?? '', fs: Math.round(24 * z), bold: s.bold, italic: s.italic, list: s.bullets, ph: 'Bấm đúp để thêm phụ đề' }))
    if (img) els.unshift(newEl('image', { x: 0, y: 0, w: 100, h: 100, src: img, fit: 'cover' }))
  } else {
    const by = top + 16, bh = bottom - by
    els.push(newEl('text', { ...base, x: tx, y: top, w: tw, h: 13, text: s.title, fs: Math.round(38 * z), bold: true, valign: 'middle', ph: 'Bấm đúp để thêm tiêu đề' }))
    const body = (x: number, w: number, t: string | undefined) => {
      const ls = lines(t), deco = s.deco && lay !== 'two' ? s.deco : undefined
      if (!deco || !ls.length) return els.push(newEl('text', { ...base, x, y: by, w, h: bh, text: t ?? '', fs: Math.round(24 * z), bold: s.bold, italic: s.italic, list: s.bullets,
        valign: s.valign, ph: 'Bấm đúp để thêm nội dung' }))
      const fs = Math.round(20 * z), g = 2
      if (deco === 'cards') { const h = Math.min(13, (bh - g * (ls.length - 1)) / ls.length)
        ls.forEach((l, i) => els.push(newEl('shape', { x, y: r1(by + i * (h + g)), w, h: r1(h), shape: 'round', fill: 'rgba(127,127,127,.14)', sw: 0, text: `${i + 1}.  ${l}`, fs, color: s.color, valign: 'middle' }))) }
      else if (deco === 'steps') { const w1 = (w - g * (ls.length - 1)) / ls.length
        ls.forEach((l, i) => els.push(newEl('shape', { x: r1(x + i * (w1 + g)), y: by, w: r1(w1), h: Math.min(32, bh), shape: 'round', fill: 'rgba(127,127,127,.14)', sw: 0, text: `${i + 1}\n${l}`, fs, color: s.color, valign: 'top' }))) }
      else { const rows = Math.ceil(ls.length / 3), w1 = (w - g * 2) / 3, h = Math.min(16, (bh - g * (rows - 1)) / rows)
        ls.forEach((l, i) => els.push(newEl('shape', { x: r1(x + (i % 3) * (w1 + g)), y: r1(by + Math.floor(i / 3) * (h + g)), w: r1(w1), h: r1(h), shape: 'round', fill: GRID_FILLS[i % 6], sw: 0, text: l, fs, bold: true, color: '#0f172a', align: 'center', valign: 'middle' }))) }
    }
    if (lay === 'two') { body(5, 43.5, s.body); body(51.5, 43.5, s.body2) } else body(tx, tw, s.body)
    if (side) els.push(newEl('image', { x: lay === 'img-left' ? 5 : r1(95 - iw), y: top, w: iw, h: r1(bottom - top), src: img, fit: s.fit === 'contain' ? 'contain' : 'cover', radius: 8 }))
  }
  const { layout: _l, order: _o, valign: _v, split: _s, deco: _d, size: _z, bold: _b, italic: _i, align: _a, bullets: _u, body2: _2, ...rest } = s
  return { ...rest, image: s.fit === 'bg' ? s.image : undefined, fit: s.fit === 'bg' ? 'bg' : undefined, els }
}
/** Tiêu đề / nội dung chữ của slide tự do (để danh sách slide, tìm kiếm, bản cũ vẫn có chữ) */
export function freeText(els: SEl[]) {
  const t = els.filter(e => e.text?.trim()).sort((a, b) => a.y - b.y || a.x - b.x).map(e => e.text!.trim())
  return { title: t[0]?.split('\n')[0] ?? '', body: t.slice(1).join('\n') }
}
