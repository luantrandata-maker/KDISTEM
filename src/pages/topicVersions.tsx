import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../lib/supabase'
import type { ProgramTopic } from '../lib/programFrame'
import { TOPIC_KINDS } from '../lib/topicParts'
import { currentYear, shiftYear, yearLabel } from '../lib/schoolPackages'

// Phiên bản chủ đề (194, 195): sửa nhỏ 1.1, 1.2 (áp dụng ngay, không báo) và phiên bản mới 2, 3 (áp dụng ngay hoặc từ năm học sau).
// File này: nhãn phiên bản, liệt kê thay đổi giữa bản đang dùng và bản nháp, khung Ban hành của KDI, dải báo phiên bản chờ áp dụng.

type Item = {
  id: string; kind: string; title: string; detail: string; url: string | null; file_path: string | null; qty: number | null; unit: string | null
  per: string | null; exam_id: string | null; content: { steps?: unknown[]; parts?: unknown[]; slides?: unknown[] } | null
}
export type TopicVer = {
  version: number; minor: number; kind: 'major' | 'minor'; apply_mode: 'now' | 'next_year'; effective_year: string | null; applied_at: string | null
  meta: Partial<ProgramTopic>; items: Item[]; note: string; published_at: string; published_by_name: string; changes: Change[]
}
export type Change = { part: string; before: string; after: string }
export const VER_COLS = 'version, minor, kind, apply_mode, effective_year, applied_at, meta, items, note, published_at, published_by_name, changes'

/** "2" hoặc "1.2" */
export const verLabel = (v: number | null | undefined, m?: number | null) => v == null ? '' : m ? `${v}.${m}` : String(v)

const kindLabel = (k: string) => TOPIC_KINDS.find(x => x.key === k)?.label ?? k
const PER: Record<string, string> = { product: 'sản phẩm', student: 'học sinh', group: 'nhóm', class: 'lớp' }
const qtyText = (i: Item) => i.qty == null ? '—' : `${Number(i.qty)} ${i.unit ?? ''}${i.per ? ' / ' + PER[i.per] : ''}`.trim()
const nSteps = (i: Item) => Array.isArray(i.content?.steps) ? i.content!.steps!.length : 0
const short = (s: string | null | undefined, n = 60) => { const x = (s ?? '').replace(/\s+/g, ' ').trim(); return x.length > n ? x.slice(0, n - 1) + '…' : x }

/** Thay đổi của bản nháp so với bản đang dùng, và có được tính là sửa nhỏ không (cùng quy tắc với topic_draft_is_minor ở CSDL) */
export function diffTopic(a: Partial<ProgramTopic>, ai: Item[], b: Partial<ProgramTopic>, bi: Item[]): { changes: Change[]; minor: boolean } {
  const out: Change[] = []
  let minor = true
  const f = (part: string, x: unknown, y: unknown, long?: boolean) => {
    const sx = Array.isArray(x) ? x.join(', ') : String(x ?? ''), sy = Array.isArray(y) ? y.join(', ') : String(y ?? '')
    if (sx.trim() !== sy.trim()) out.push(long ? { part, before: '', after: 'đã sửa' } : { part, before: short(sx) || '—', after: short(sy) || '—' })
  }
  f('Tên', a.title, b.title); f('Mã', a.code, b.code)
  if (Number(a.periods) !== Number(b.periods)) { minor = false; out.push({ part: 'Số tiết', before: String(a.periods ?? '—'), after: String(b.periods ?? '—') }) }
  f('Môn chủ trì', a.main_subject, b.main_subject); f('Môn phối hợp', a.subjects, b.subjects); f('Sản phẩm', a.product, b.product)
  f('Yêu cầu cần đạt', a.objectives, b.objectives, true); f('Bài SGK liên quan', a.textbook_ref, b.textbook_ref, true)
  const byId = new Map(ai.map(i => [i.id, i]))
  for (const k of TOPIC_KINDS.map(x => x.key as string)) {
    for (const y of bi.filter(i => i.kind === k)) {
      const x = byId.get(y.id)
      if (!x) { minor = false; out.push({ part: kindLabel(k), before: '', after: '+ ' + short(y.title) }); continue }
      if (k === 'material' && qtyText(x) !== qtyText(y)) { minor = false; out.push({ part: 'Vật tư: ' + short(y.title, 40), before: qtyText(x), after: qtyText(y) }) }
      if (nSteps(x) !== nSteps(y)) { minor = false; out.push({ part: kindLabel(k), before: `${nSteps(x)} hoạt động`, after: `${nSteps(y)} hoạt động` }) }
      if (x.title.trim() !== y.title.trim()) out.push({ part: kindLabel(k), before: short(x.title), after: short(y.title) })
      else if (x.detail !== y.detail || x.url !== y.url || x.file_path !== y.file_path || x.exam_id !== y.exam_id
        || JSON.stringify({ ...x.content, steps: undefined }) !== JSON.stringify({ ...y.content, steps: undefined })
        || (nSteps(x) === nSteps(y) && JSON.stringify(x.content?.steps ?? []) !== JSON.stringify(y.content?.steps ?? [])))
        out.push({ part: kindLabel(k) + ': ' + short(y.title, 40), before: '', after: 'đã sửa nội dung' })
    }
    const keep = new Set(bi.map(i => i.id))
    for (const x of ai.filter(i => i.kind === k && !keep.has(i.id))) { minor = false; out.push({ part: kindLabel(k), before: short(x.title), after: '(bỏ)' }) }
  }
  return { changes: out, minor }
}

export function ChangesTable({ changes }: { changes: Change[] }) {
  if (!changes.length) return <p className="sub">Không ghi nhận thay đổi.</p>
  return <div className="wrap"><table className="slt ttdense tcchg">
    <thead><tr><th style={{ width: '30%' }}>Phần</th><th style={{ width: '30%' }}>Trước</th><th>Sau</th></tr></thead>
    <tbody>{changes.map((c, k) => <tr key={k}><td>{c.part}</td><td>{c.before || <span className="sub">—</span>}</td>
      <td className={c.after.startsWith('+') ? 'tcadd' : c.after === '(bỏ)' ? 'tcdel' : 'tcmod'}>{c.after}</td></tr>)}</tbody>
  </table></div>
}

/** Khung Ban hành (KDI, khi đang soạn thay đổi): tự liệt kê thay đổi, chọn sửa nhỏ / phiên bản mới, áp dụng ngay / từ năm học sau, ghi chú */
/** bar: chỗ đặt Huỷ · Ban hành trên đầu trang (thanh nút của ngăn chi tiết); không có thì đặt cuối khung */
export function PublishPanel({ t, bar, onDone, onCancel }: { t: ProgramTopic; bar?: HTMLElement | null; onDone: () => void; onCancel: () => void }) {
  const [d, setD] = useState<{ changes: Change[]; minor: boolean } | null>(null)
  const [kind, setKind] = useState<'minor' | 'major'>('major')
  const [mode, setMode] = useState<'now' | 'next_year'>('now')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    Promise.all([
      supabase.from('program_topic_items').select('*').eq('topic_id', t.id),
      supabase.from('program_topic_drafts').select('*').eq('topic_id', t.id).maybeSingle(),
      supabase.from('program_topic_draft_items').select('*').eq('topic_id', t.id),
    ]).then(([li, dm, di]) => {
      const r = diffTopic(t, (li.data ?? []) as Item[], { ...t, ...(dm.data ?? {}) } as Partial<ProgramTopic>, (di.data ?? []) as Item[])
      setD(r); setKind(r.minor ? 'minor' : 'major')
    })
  }, [t])
  const live = t.live_version ?? 1, next = (t.next_version ?? null)
  const nv = Math.max(live, next ?? 0) + 1, nm = (t.live_minor ?? 0) + 1
  const year = yearLabel(shiftYear(currentYear(), 1))
  async function go() {
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('topic_publish', { p_topic: t.id, p_note: note, p_kind: kind, p_mode: kind === 'minor' ? 'now' : mode, p_changes: d?.changes ?? [] })
    setBusy(false)
    if (error) return setErr(/function|schema cache/i.test(error.message) ? 'Hãy chạy migration 195 trên Supabase.' : error.message)
    onDone()
  }
  const opt = (on: boolean, dis: boolean, title: string, sub: string, pick: () => void) =>
    <label className={'tcopt' + (on ? ' on' : '') + (dis ? ' dis' : '')}><input type="radio" checked={on} disabled={dis} onChange={pick} /><span><b>{title}</b><small>{sub}</small></span></label>
  const acts = <span className="tcbar2"><button type="button" onClick={onCancel} disabled={busy}>Huỷ</button>
    <button type="button" className="primary" disabled={busy || !d || (kind === 'major' && next != null)} onClick={go}>
      {busy ? 'Đang ban hành…' : kind === 'minor' ? `Ban hành Phiên bản ${verLabel(live, nm)}` : `Ban hành Phiên bản ${nv}`}</button></span>
  return <div className="panel tcpub">
    <h3>Ban hành thay đổi của "{t.title}"</h3>
    <div className="tcpubsec"><div className="tcpubl">Thay đổi so với Phiên bản {verLabel(live, t.live_minor)}</div>
      {d ? <ChangesTable changes={d.changes} /> : <p className="sub">Đang so sánh…</p>}</div>
    <div className="tcpubsec"><div className="tcpubl">Loại thay đổi</div>
      {opt(kind === 'minor', !!d && !d.minor, `Sửa nhỏ (Phiên bản ${verLabel(live, nm)})`,
        d && !d.minor ? 'Không dùng được: có đổi số tiết, thêm / bỏ mục, hoạt động hoặc vật tư.' : 'Áp dụng ngay cho mọi trường, không gửi thông báo.', () => setKind('minor'))}
      {opt(kind === 'major', false, `Phiên bản mới (Phiên bản ${nv})`, next != null ? `Đang có Phiên bản ${next} chờ áp dụng: huỷ lịch phiên bản đó trước.` : 'Chọn thời điểm áp dụng bên dưới.', () => setKind('major'))}</div>
    {kind === 'major' && <div className="tcpubsec"><div className="tcpubl">Áp dụng cho trường</div>
      {opt(mode === 'now', false, 'Áp dụng ngay', 'Mọi trường dùng bản mới từ hôm nay. Báo ban giám hiệu và giáo viên dạy khối này.', () => setMode('now'))}
      {opt(mode === 'next_year', false, `Từ năm học ${year}`, 'Năm nay các trường vẫn dạy bản đang dùng. Đầu năm học mới tự chuyển, mỗi trường nhận một thông báo gộp.', () => setMode('next_year'))}</div>}
    <div className="tcpubsec"><div className="tcpubl">Ghi chú (không bắt buộc)</div>
      <textarea rows={2} value={note} maxLength={500} onChange={e => setNote(e.target.value)} placeholder="VD: Bổ sung phiếu quan sát, tăng lên 2 tiết" /></div>
    {err && <p className="warnline">{err}</p>}
    {bar ? createPortal(acts, bar) : <div className="tcpubact">{acts}</div>}
  </div>
}

/** Dải báo phiên bản mới chờ áp dụng (trường và KDI đều thấy), có nút Xem thay đổi */
export function NextBanner({ t, admin, onUnschedule }: { t: ProgramTopic; admin: boolean; onUnschedule?: () => void }) {
  const [v, setV] = useState<TopicVer | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    setV(null); setOpen(false)
    if (t.next_version != null) supabase.from('program_topic_versions').select(VER_COLS).eq('topic_id', t.id).eq('version', t.next_version).eq('minor', 0).maybeSingle()
      .then(({ data }) => setV((data ?? null) as TopicVer | null))
  }, [t.id, t.next_version])
  if (t.next_version == null) return null
  const n = v?.changes?.length ?? 0
  return <div className="tcverban tcnext">
    <span>ⓘ Có <b>Phiên bản {t.next_version}</b>, áp dụng từ năm học {yearLabel(t.next_year ?? '')}{n ? `: ${v!.changes.slice(0, 3).map(c => c.part.toLowerCase()).join(', ')}${n > 3 ? '…' : ''}` : ''}.</span>
    {n > 0 && <button type="button" className="linkbtn" onClick={() => setOpen(!open)}>{open ? 'Ẩn thay đổi' : 'Xem thay đổi'}</button>}
    {admin && onUnschedule && <button type="button" className="linkbtn" onClick={onUnschedule}>Huỷ lịch</button>}
    {open && v && <div className="tcnextchg">{v.note && <p className="sub">Ghi chú KDI: {v.note}</p>}<ChangesTable changes={v.changes} /></div>}
  </div>
}
