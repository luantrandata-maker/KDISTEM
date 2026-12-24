// Hình của hoạt động Kéo thả lên hình / Chọn vùng trên hình (266, chốt 24/12).
// Ô, vùng tính theo % của hình (x, y, w, h) để hình co giãn ở mọi cỡ màn hình vẫn đúng chỗ.
// Hình lưu ở kho riêng tư activity-images (đường dẫn "<org>/<tệp>"); hình mẫu có sẵn là đường dẫn tĩnh "/act/…".
import { useEffect, useRef, useState, type ReactNode, type PointerEvent as RPE } from 'react'
import { supabase } from '../../lib/supabase'
import { myOrgId } from '../../lib/org'

export const ACT_IMG_BUCKET = 'activity-images'
export type Box = { x: number; y: number; w: number; h: number; shape?: 'rect' | 'ellipse' }

const signed = new Map<string, Promise<string | null>>()
function signedUrl(path: string) {
  if (!signed.has(path)) signed.set(path, supabase.storage.from(ACT_IMG_BUCKET).createSignedUrl(path, 3600).then(({ data }) => data?.signedUrl ?? null))
  return signed.get(path)!
}
export function useActImage(path: string | null | undefined) {
  const direct = !path ? null : /^(\/|https?:|data:)/.test(path) ? path : null
  const [u, setU] = useState<string | null>(direct)
  useEffect(() => {
    let on = true
    if (!path) setU(null)
    else if (direct) setU(direct)
    else { setU(null); signedUrl(path).then(x => on && setU(x)) }
    return () => { on = false }
  }, [path])
  return u
}

/** Nút tải hình (≤ 10 MB) — trả về đường dẫn trong kho */
export function ImageUpload({ value, onChange, label = 'Tải hình lên' }: { value?: string; onChange: (path: string) => void; label?: string }) {
  const pick = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  async function up(f?: File) {
    if (!f) return
    if (!f.type.startsWith('image/')) return setErr('Chỉ nhận tệp ảnh (PNG, JPG, WebP, GIF, SVG).')
    if (f.size > 10 * 1048576) return setErr('Ảnh lớn hơn 10 MB.')
    setBusy(true); setErr('')
    try {
      const org = await myOrgId()
      const path = `${org}/${crypto.randomUUID()}-${f.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '-').slice(-60)}`
      const { error } = await supabase.storage.from(ACT_IMG_BUCKET).upload(path, f, { contentType: f.type })
      if (error) setErr(/bucket|not found/i.test(error.message) ? 'Hãy chạy migration 266 trên Supabase.' : 'Không tải được ảnh: ' + error.message)
      else onChange(path)
    } catch (e: any) { setErr(e?.message ?? 'Không tải được ảnh') }
    setBusy(false)
  }
  return <span className="aimg-up">
    <button type="button" disabled={busy} onClick={() => pick.current?.click()}>{busy ? 'Đang tải…' : value ? 'Đổi hình' : label}</button>
    <input ref={pick} type="file" accept="image/*" hidden onChange={e => { up(e.target.files?.[0]); e.target.value = '' }} />
    {err && <small className="msg">{err}</small>}
  </span>
}

const clamp = (v: number, a = 0, b = 100) => Math.min(b, Math.max(a, v))
const r1 = (v: number) => Math.round(v * 10) / 10

/** Hình + lớp phủ. Dùng chung cho soạn (vẽ, kéo, đổi cỡ ô) và làm bài (bấm điểm, thả nhãn). */
export function ImageStage({ src, children, onPoint, onDraw, drawShape, className }: {
  src: string | null; children?: ReactNode; className?: string
  /** Bấm vào hình (không trúng ô) — toạ độ % */
  onPoint?: (x: number, y: number) => void
  /** Kéo trên vùng trống để vẽ ô mới */
  onDraw?: (b: Box) => void; drawShape?: 'rect' | 'ellipse'
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<Box | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const pos = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: clamp(100 * (e.clientX - r.left) / r.width), y: clamp(100 * (e.clientY - r.top) / r.height) }
  }
  function down(e: RPE<HTMLDivElement>) {
    if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains('aimg-img')) return
    const p = pos(e)
    if (onDraw) { start.current = p; setDraft({ ...p, w: 0, h: 0, shape: drawShape }); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) }
    else onPoint?.(r1(p.x), r1(p.y))
  }
  function move(e: RPE<HTMLDivElement>) {
    if (!start.current) return
    const p = pos(e), s = start.current
    setDraft({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y), shape: drawShape })
  }
  function up() {
    const d = draft; start.current = null; setDraft(null)
    if (d && d.w > 2 && d.h > 2) onDraw?.({ x: r1(d.x), y: r1(d.y), w: r1(d.w), h: r1(d.h), shape: drawShape })
  }
  if (!src) return <div className="aimg-empty">Chưa có hình</div>
  return <div ref={ref} className={'aimg' + (onDraw ? ' draw' : onPoint ? ' point' : '') + (className ? ' ' + className : '')}
    onPointerDown={down} onPointerMove={move} onPointerUp={up}>
    <img className="aimg-img" src={src} alt="" draggable={false} />
    {children}
    {draft && <span className={'aimg-box draft' + (draft.shape === 'ellipse' ? ' ell' : '')} style={boxStyle(draft)} />}
  </div>
}
export const boxStyle = (b: Box) => ({ left: b.x + '%', top: b.y + '%', width: b.w + '%', height: b.h + '%' })

/** Ô / vùng đang soạn: kéo để dời, kéo góc phải dưới để đổi cỡ */
export function EditBox({ b, on, tone, children, onPick, onChange }: {
  b: Box; on?: boolean; tone?: 'muted'; children?: ReactNode; onPick: () => void; onChange: (b: Box) => void
}) {
  const st = useRef<{ mx: number; my: number; b: Box; mode: 'move' | 'size'; W: number; H: number } | null>(null)
  function down(e: RPE<HTMLElement>, mode: 'move' | 'size') {
    e.stopPropagation(); onPick()
    const host = (e.currentTarget as HTMLElement).closest('.aimg')!.getBoundingClientRect()
    st.current = { mx: e.clientX, my: e.clientY, b, mode, W: host.width, H: host.height }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  function move(e: RPE<HTMLElement>) {
    const s = st.current; if (!s) return
    const dx = 100 * (e.clientX - s.mx) / s.W, dy = 100 * (e.clientY - s.my) / s.H
    if (s.mode === 'move') onChange({ ...s.b, x: r1(clamp(s.b.x + dx, 0, 100 - s.b.w)), y: r1(clamp(s.b.y + dy, 0, 100 - s.b.h)) })
    else onChange({ ...s.b, w: r1(clamp(s.b.w + dx, 3, 100 - s.b.x)), h: r1(clamp(s.b.h + dy, 3, 100 - s.b.y)) })
  }
  const end = (e: RPE<HTMLElement>) => { e.stopPropagation(); st.current = null }
  return <span className={'aimg-box' + (on ? ' on' : '') + (tone ? ' ' + tone : '') + (b.shape === 'ellipse' ? ' ell' : '')} style={boxStyle(b)}
    onPointerDown={e => down(e, 'move')} onPointerMove={move} onPointerUp={end}>
    {children}
    {on && <i className="aimg-size" onPointerDown={e => down(e, 'size')} onPointerMove={move} onPointerUp={end} />}
  </span>
}
