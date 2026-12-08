import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../lib/supabase'
import type { ProgramTopic } from '../lib/programFrame'
import { TOPIC_KINDS } from '../lib/topicParts'
import { currentYear, shiftYear, yearLabel } from '../lib/schoolPackages'

// Phiên bản chủ đề (194–196): số phiên bản chỉ là 1, 2, 3. Sửa nhỏ = cập nhật phiên bản đang dùng (áp dụng ngay, không báo, số không đổi,
// lưu ở Lịch sử sửa; cột minor chỉ dùng trong hệ thống). Đổi nội dung dạy = phiên bản mới (áp dụng ngay hoặc từ năm học sau).
// File này: nhãn phiên bản, liệt kê thay đổi giữa bản đang dùng và bản nháp, khung Ban hành của KDI, dải báo phiên bản chờ áp dụng.

type Item = {
  id: string; kind: string; title: string; detail: string; url: string | null; file_path: string | null; qty: number | null; unit: string | null
  per: string | null; seq?: number; material_group_id?: string | null; exam_id: string | null; content: { steps?: unknown[]; parts?: unknown[]; slides?: unknown[] } | null
}
export type TopicVer = {
  version: number; minor: number; kind: 'major' | 'minor'; apply_mode: 'now' | 'next_year'; effective_year: string | null; applied_at: string | null
  meta: Partial<ProgramTopic>; items: Item[]; note: string; published_at: string; published_by_name: string; changes: Change[]
}
export type Change = { part: string; before: string; after: string }
export const VER_COLS = 'version, minor, kind, apply_mode, effective_year, applied_at, meta, items, note, published_at, published_by_name, changes'

const p2 = (n: number) => String(n).padStart(2, '0')
/** Ngày giờ ban hành theo giờ máy: một ngày có thể sửa nhiều lần */
export const fmtAt = (s: string) => { const d = new Date(s); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}` }
/** Gộp ảnh chụp theo số phiên bản: snaps mới → cũ; last = nội dung mới nhất, first = lúc ban hành phiên bản */
export type VerGroup = { version: number; last: TopicVer; first: TopicVer; snaps: TopicVer[] }
export function groupVers(vers: TopicVer[]): VerGroup[] {
  const by = new Map<number, TopicVer[]>()
  for (const v of vers) by.set(v.version, [...(by.get(v.version) ?? []), v])
  return [...by].sort((a, b) => b[0] - a[0]).map(([version, l]) => {
    const snaps = [...l].sort((a, b) => b.minor - a.minor)
    return { version, snaps, last: snaps[0], first: snaps[snaps.length - 1] }
  })
}
/** "Phiên bản 2"; xem lại một bản trước lần sửa gần nhất thì kèm ngày giờ: "Phiên bản 2 (bản 10/01/2027 09:30)" */
export const snapLabel = (v: TopicVer, vers: TopicVer[]) =>
  `Phiên bản ${v.version}${vers.some(x => x.version === v.version && x.minor > v.minor) ? ` (bản ${fmtAt(v.published_at)})` : ''}`
/** Tên một lần sửa nhỏ: ghi chú, không có thì các phần đã sửa */
export const fixText = (v: TopicVer) => v.note || [...new Set((v.changes ?? []).map(c => c.part))].join(', ') || 'Sửa nhỏ'

const kindLabel = (k: string) => TOPIC_KINDS.find(x => x.key === k)?.label ?? k
const PER: Record<string, string> = { product: 'sản phẩm', student: 'học sinh', group: 'nhóm', class: 'lớp' }
const qtyText = (i: Item) => i.qty == null ? '—' : `${Number(i.qty)} ${i.unit ?? ''}${i.per ? ' / ' + PER[i.per] : ''}`.trim()
const nSteps = (i: Item) => Array.isArray(i.content?.steps) ? i.content!.steps!.length : 0
const short = (s: string | null | undefined, n = 60) => { const x = (s ?? '').replace(/\s+/g, ' ').trim(); return x.length > n ? x.slice(0, n - 1) + '…' : x }

type Diff = { changes: Change[]; minor: boolean; big: boolean }
/** Thay đổi của bản nháp so với bản đang dùng, minor = được cập nhật vào phiên bản đang dùng (cùng quy tắc với topic_draft_is_minor ở CSDL),
 *  big = được nhưng nên là phiên bản mới (thay tệp, sửa Yêu cầu cần đạt): chọn sẵn Tạo phiên bản mới */
export function diffTopic(a: Partial<ProgramTopic>, ai: Item[], b: Partial<ProgramTopic>, bi: Item[]): Diff {
  const out: Change[] = []
  let minor = true
  let big = (a.objectives ?? '').trim() !== (b.objectives ?? '').trim()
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
      if (x.file_path !== y.file_path) big = true
      if (k === 'material' && qtyText(x) !== qtyText(y)) { minor = false; out.push({ part: 'Vật tư: ' + short(y.title, 40), before: qtyText(x), after: qtyText(y) }) }
      if (nSteps(x) !== nSteps(y)) { minor = false; out.push({ part: kindLabel(k), before: `${nSteps(x)} hoạt động`, after: `${nSteps(y)} hoạt động` }) }
      const n0 = out.length
      if (x.title.trim() !== y.title.trim()) out.push({ part: kindLabel(k), before: short(x.title), after: short(y.title) })
      else if (x.detail !== y.detail || x.url !== y.url || x.file_path !== y.file_path || x.exam_id !== y.exam_id
        || JSON.stringify({ ...x.content, steps: undefined }) !== JSON.stringify({ ...y.content, steps: undefined })
        || (nSteps(x) === nSteps(y) && JSON.stringify(x.content?.steps ?? []) !== JSON.stringify(y.content?.steps ?? [])))
        out.push({ part: kindLabel(k) + ': ' + short(y.title, 40), before: '', after: 'đã sửa nội dung' })
      if (out.length === n0 && (x.seq !== y.seq || x.material_group_id !== y.material_group_id))
        out.push({ part: kindLabel(k) + ': ' + short(y.title, 40), before: '', after: x.seq !== y.seq ? 'đổi thứ tự' : 'đổi nhóm vật tư' })
    }
    const keep = new Set(bi.map(i => i.id))
    for (const x of ai.filter(i => i.kind === k && !keep.has(i.id))) { minor = false; out.push({ part: kindLabel(k), before: short(x.title), after: '(bỏ)' }) }
  }
  return { changes: out, minor, big }
}

export function ChangesTable({ changes }: { changes: Change[] }) {
  if (!changes.length) return <p className="sub">Không ghi nhận thay đổi.</p>
  return <div className="wrap"><table className="slt ttdense tcchg">
    <thead><tr><th style={{ width: '30%' }}>Phần</th><th style={{ width: '30%' }}>Trước</th><th>Sau</th></tr></thead>
    <tbody>{changes.map((c, k) => <tr key={k}><td>{c.part}</td><td>{c.before || <span className="sub">—</span>}</td>
      <td className={c.after.startsWith('+') ? 'tcadd' : c.after === '(bỏ)' ? 'tcdel' : 'tcmod'}>{c.after}</td></tr>)}</tbody>
  </table></div>
}

/** Khung Ban hành (KDI, khi đang soạn thay đổi): tự liệt kê thay đổi, chọn cập nhật phiên bản đang dùng / tạo phiên bản mới, áp dụng ngay / từ năm học sau, ghi chú */
/** bar: chỗ đặt Huỷ · Ban hành trên đầu trang (thanh nút của ngăn chi tiết); không có thì đặt cuối khung */
export function PublishPanel({ t, bar, onDone, onCancel }: { t: ProgramTopic; bar?: HTMLElement | null; onDone: () => void; onCancel: () => void }) {
  const [d, setD] = useState<Diff | null>(null)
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
      setD(r); setKind(r.minor && !r.big ? 'minor' : 'major')
    })
  }, [t])
  const live = t.live_version ?? 1, next = (t.next_version ?? null)
  const nv = Math.max(live, next ?? 0) + 1, none = !!d && !d.changes.length
  const year = yearLabel(shiftYear(currentYear(), 1))
  async function go() {
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('topic_publish', { p_topic: t.id, p_note: note, p_kind: kind, p_mode: kind === 'minor' ? 'now' : mode, p_changes: d?.changes ?? [] })
    setBusy(false)
    if (error) return setErr(/function|schema cache/i.test(error.message) ? 'Hãy chạy migration 195–196 trên Supabase.' : error.message)
    onDone()
  }
  const opt = (on: boolean, dis: boolean, title: string, sub: string, pick: () => void) =>
    <label className={'tcopt' + (on ? ' on' : '') + (dis ? ' dis' : '')}><input type="radio" checked={on} disabled={dis} onChange={pick} /><span><b>{title}</b><small>{sub}</small></span></label>
  const acts = <span className="tcbar2"><button type="button" onClick={onCancel} disabled={busy}>Huỷ</button>
    <button type="button" className="primary" disabled={busy || !d || none || (kind === 'major' && next != null)} onClick={go}>
      {busy ? 'Đang ban hành…' : !d || none ? 'Ban hành' : kind === 'minor' ? `Cập nhật Phiên bản ${live}` : `Ban hành Phiên bản ${nv}`}</button></span>
  return <div className="panel tcpub">
    <h3>Ban hành thay đổi của "{t.title}"</h3>
    <div className="tcpubsec"><div className="tcpubl">Thay đổi so với Phiên bản {live}</div>
      {none ? <p className="sub">Chưa có thay đổi nào để ban hành.</p> : d ? <ChangesTable changes={d.changes} /> : <p className="sub">Đang so sánh…</p>}</div>
    {d && !none && <>
    {kind === 'minor' && next != null && <div className="tcverban tcpubwarn"><span>ⓘ <b>Phiên bản {next}</b> đang chờ áp dụng từ năm học {yearLabel(t.next_year ?? '')}. Phần sửa này không tự có ở Phiên bản {next}: sau khi cập nhật, bấm Huỷ lịch để sửa Phiên bản {next} rồi ban hành lại.</span></div>}
    <div className="tcpubsec"><div className="tcpubl">Cách ban hành</div>
      {opt(kind === 'minor', !d.minor, `Cập nhật Phiên bản ${live}`,
        !d.minor ? 'Không dùng được: có đổi số tiết, thêm / bỏ mục, hoạt động hoặc vật tư.' : d.big ? 'Có thay tệp hoặc sửa Yêu cầu cần đạt: chỉ chọn khi là sửa lỗi nhỏ. Áp dụng ngay, không gửi thông báo cho trường.'
          : 'Sửa chính tả, link, mô tả. Áp dụng ngay, không gửi thông báo cho trường.', () => setKind('minor'))}
      {opt(kind === 'major', false, `Tạo Phiên bản ${nv}`, next != null ? `Đang có Phiên bản ${next} chờ áp dụng: huỷ lịch phiên bản đó trước.` : 'Đổi nội dung dạy. Chọn thời điểm áp dụng bên dưới.', () => setKind('major'))}</div>
    {kind === 'major' && <div className="tcpubsec"><div className="tcpubl">Áp dụng cho trường</div>
      {opt(mode === 'now', false, 'Áp dụng ngay', 'Mọi trường dùng bản mới từ hôm nay. Báo ban giám hiệu và giáo viên dạy khối này.', () => setMode('now'))}
      {opt(mode === 'next_year', false, `Từ năm học ${year}`, 'Năm nay các trường vẫn dạy bản đang dùng. Đầu năm học mới tự chuyển, mỗi trường nhận một thông báo gộp.', () => setMode('next_year'))}</div>}
    <div className="tcpubsec"><div className="tcpubl">Ghi chú (không bắt buộc)</div>
      <textarea rows={2} value={note} maxLength={500} onChange={e => setNote(e.target.value)} placeholder="VD: Bổ sung phiếu quan sát, tăng lên 2 tiết" /></div></>}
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
