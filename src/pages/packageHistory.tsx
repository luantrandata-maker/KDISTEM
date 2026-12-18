import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Drawer } from '../components/Drawer'
import { PkgChanges } from '../components/PkgChanges'
import { TrackName } from '../components/TrackName'
import { gradeName } from '../lib/eduLevels'
import { changeText, contentItems, diffItems, loadContents, savedTopics, type PkgChange } from '../lib/packageContent'
import { frameErr, type PackageItem, type ProgramModule, type ProgramPackage, type ProgramTopic } from '../lib/programFrame'
import type { StemTrack } from '../lib/stemTracks'
import { fmtAt } from './topicVersions'
import { vText, type PkgVersion } from '../lib/packageVersions'

type Row = { id: string; content_id: string; source: 'first' | 'edit' | 'frame'; at: string; by_name: string }

export const pkgSaveErr = (m: string, code?: string) => /p_slots|topic_slots/i.test(m) ? 'Hãy chạy migration 235 trên Supabase.'
  : /package_content_save|package_history|schema cache/i.test(m) ? 'Hãy chạy migration 197 trên Supabase.'
  : /foreign key|23503/i.test(m + (code ?? '')) ? 'Có học phần không còn trong Khung chương trình.' : frameErr(m + ' ' + (code ?? ''))

/** Đưa nội dung gói về một nội dung đã chốt (Dùng lại ở nhật ký, Huỷ thay đổi chưa ban hành 209) */
export async function restoreContent(pkgId: string, its: PackageItem[], topics: ProgramTopic[]) {
  // Chủ đề đang có ở khung, cùng học phần và khối, mà nội dung đó không có thì bỏ khỏi gói
  const skips = topics.filter(t => { const at = its.filter(i => i.module_id === t.module_id && i.grade === t.grade); return at.length > 0 && !at.some(i => i.topics?.includes(t.id)) }).map(t => t.id)
  // 235: chủ đề dùng chung đang nằm ở vị trí nào thì giữ vị trí đó (máy chủ chỉ dùng khi học phần ở nhiều vị trí)
  const tp = new Map(topics.map(t => [t.id, t]))
  const slots = its.flatMap(i => (i.topics ?? []).filter(id => { const t = tp.get(id); return !!t && !t.part }).map(topic_id => ({ track_code: i.track_code, grade: i.grade, topic_id, slot: i.slot })))
  return supabase.rpc('package_content_save', { p_package: pkgId, p_items: its.map(({ track_code, grade, slot, module_id }) => ({ track_code, grade, slot, module_id })), p_skips: skips, p_slots: slots })
}

/** Tóm tắt một lần sửa: "Khối 1: thêm 2 chủ đề · Khối 3: HP1: Sáng chế → HP1: Robot"; đổi nhiều khối thì ghi tổng */
function sumOf(c: PkgChange[]) {
  const gs = [...new Set(c.map(x => x.grade))].sort((a, b) => a - b)
  if (gs.length > 3) return `${gs.length} khối: ${changeText(c)}`
  return gs.map(g => { const l = c.filter(x => x.grade === g)
    return `${gradeName(g)}: ${l.length === 1 && l[0].kind === 'mod' ? `${l[0].before} → ${l[0].after}` : changeText(l)}` }).join(' · ')
}

/** Nhật ký thay đổi gói (197, chỉ KDI): hệ thống tự ghi mỗi lần nội dung gói đổi; xem nội dung gói ở lần đó, dùng lại. Trường đã gán không đổi theo. */
export function PackageHistory({ pkg, tracks, modules, topics, versions = [], onClose, onRestored }: {
  pkg: ProgramPackage; tracks: StemTrack[]; modules: ProgramModule[]; topics: ProgramTopic[]; versions?: PkgVersion[]; onClose: () => void; onRestored: () => void
}) {
  // 209: phiên bản đã ban hành + số trường đang dùng mỗi bản
  const vers = versions.filter(v => v.package_id === pkg.id)
  const [use, setUse] = useState<Map<string, number>>(new Map())
  useEffect(() => { supabase.from('school_packages').select('version_id').eq('package_id', pkg.id).is('stop_reason', null).then(({ data }) => {
    const m = new Map<string, number>(); for (const r of (data ?? []) as { version_id: string | null }[]) if (r.version_id) m.set(r.version_id, (m.get(r.version_id) ?? 0) + 1); setUse(m) }) }, [pkg.id])
  const [rows, setRows] = useState<Row[] | null>(null)
  const [open, setOpen] = useState<Row | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const load = async () => {
    const s = await supabase.rpc('package_history_sync', { p_package: pkg.id })
    const { data, error } = s.error ? s : await supabase.from('program_package_history').select('id, content_id, source, at, by_name').eq('package_id', pkg.id).order('at', { ascending: false }).limit(200)
    if (error) { setErr(pkgSaveErr(error.message, error.code)); return setRows([]) }
    const l = (data ?? []) as Row[]
    await loadContents(l.map(x => x.content_id)); setRows(l)
  }
  useEffect(() => { load() }, [pkg.id])
  const byId = useMemo(() => new Map(topics.map(t => [t.id, t])), [topics])
  const modName = (id: string) => modules.find(m => m.id === id)?.name ?? 'Học phần đã xoá'
  const flat = (c: string) => tracks.find(t => t.code === c)?.use_modules === false
  const itemsOf = (r: Row) => contentItems(r.content_id) ?? []
  const diffs = useMemo(() => (rows ?? []).map((r, k) => rows![k + 1] ? diffItems(itemsOf(rows![k + 1]), itemsOf(r), savedTopics(byId), modName, flat) : []), [rows, byId, modules, tracks])

  async function restore(r: Row) {
    if (!confirm(`Dùng lại nội dung ${pkg.name} ngày ${fmtAt(r.at)}?\n\nNội dung này thành thay đổi chưa ban hành; trường đã gán không đổi. Nội dung hiện tại vẫn còn trong nhật ký.`)) return
    setBusy(true); setErr('')
    const { error } = await restoreContent(pkg.id, itemsOf(r), topics)
    setBusy(false)
    if (error) return setErr(pkgSaveErr(error.message, error.code))
    setOpen(null); onRestored(); load()
  }
  const k = open ? rows!.findIndex(r => r.id === open.id) : -1
  const acts = (r: Row, n: number) => n === 0 ? <span className="sub">Hiện tại</span> : <button type="button" className="linkbtn" disabled={busy} onClick={() => restore(r)}>Dùng lại</button>
  const order = (i: PackageItem) => tracks.findIndex(t => t.code === i.track_code)
  return <Drawer closeOnOutside title={open ? `${pkg.name} · ${fmtAt(open.at)}` : `Lịch sử phiên bản · ${pkg.name}`} onClose={onClose} onBack={open ? () => setOpen(null) : undefined}
    actions={open && k > 0 ? <button type="button" disabled={busy} onClick={() => restore(open)}>Dùng lại</button> : undefined}>
    {err && <p className="warnline" role="alert">{err}</p>}
    {!rows ? <p className="sub">Đang tải…</p> : open ? <>
      {diffs[k].length > 0 && <><h4 className="pnhead">Thay đổi</h4><PkgChanges rows={diffs[k]} /></>}
      <h4 className="pnhead">Nội dung gói</h4>
      <div className="wrap"><table className="slt ttdense tcchg"><thead><tr><th style={{ width: '28%' }}>Loại chương trình</th><th style={{ width: '12%' }}>Khối</th><th style={{ width: '20%' }}>Học phần</th><th>Chủ đề / Dự án</th></tr></thead>
        <tbody>{[...itemsOf(open)].sort((a, b) => order(a) - order(b) || a.grade - b.grade || a.slot - b.slot).map(i => { const l = savedTopics(byId)(i).sort((a, b) => (byId.get(a.id)?.seq ?? 999) - (byId.get(b.id)?.seq ?? 999))
          return <tr key={`${i.track_code}|${i.grade}|${i.slot}`}><td><TrackName code={i.track_code} /></td><td>{gradeName(i.grade)}</td><td>{flat(i.track_code) ? <span className="sub">—</span> : `HP${i.slot}: ${modName(i.module_id)}`}</td>
            <td><b>{l.length}</b>{l.length > 0 && <span className="sub"> · {l.map(t => t.title).join(', ')}</span>}</td></tr> })}</tbody></table></div>
    </> : <>{vers.length > 0 && <><h4 className="pnhead">Phiên bản đã ban hành</h4>
      <div className="wrap"><table className="slt ttdense tcchg pkghist"><thead><tr><th>Bản</th><th>Ban hành</th><th>Người ban hành</th><th>Ghi chú</th><th>Trường đang dùng</th></tr></thead>
        <tbody>{vers.map((v, n) => <tr key={v.id}><td style={{ whiteSpace: 'nowrap' }}><b>{vText(v.no)}</b>{n === 0 && <span className="pill good" style={{ marginLeft: 6 }}>Mới nhất</span>}</td>
          <td style={{ whiteSpace: 'nowrap' }}>{fmtAt(v.at)}</td><td>{v.by_name || <span className="sub">—</span>}</td><td>{v.note || <span className="sub">—</span>}</td><td>{use.get(v.id) ?? 0}</td></tr>)}</tbody></table></div>
      <h4 className="pnhead">Các lần lưu</h4></>}
      <div className="wrap"><table className="slt ttdense tcchg pkghist"><thead><tr><th>Ngày</th><th>Người sửa</th><th>Thay đổi</th><th /></tr></thead>
      <tbody>{rows.map((r, n) => <tr key={r.id}><td style={{ whiteSpace: 'nowrap' }}>{fmtAt(r.at)}</td><td>{r.by_name || (r.source === 'frame' ? 'Khung chương trình' : <span className="sub">—</span>)}</td>
        <td>{n === rows.length - 1 ? 'Nội dung ban đầu' : sumOf(diffs[n])}</td>
        <td><span className="tcvacts"><button type="button" className="linkbtn" onClick={() => setOpen(r)}>Xem</button>{acts(r, n)}</span></td></tr>)}</tbody></table></div></>}
  </Drawer>
}
