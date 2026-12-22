// Kế hoạch đào tạo — bước 2 "Xếp lịch" và bước 3 "Xem kết quả" (khuôn Phân phối chương trình).
// Mỗi nội dung đào tạo là một buổi: ngày, giờ học, hình thức, địa điểm / link họp. Xếp tự động theo từng chương trình
// (ngày bắt đầu hoặc nối tiếp chương trình trước, giờ vào học, số giờ mỗi ngày, giờ nghỉ trưa, bỏ thứ Bảy / Chủ nhật) rồi sửa tay từng buổi.
// Hình thức "Kết hợp" của chương trình: mỗi buổi lấy hình thức của nội dung đào tạo (chưa đặt thì Trực tiếp).
// Lưu vào training_sessions (giữ buổi đã chốt điểm danh).
// Điểm danh theo buổi (mặc định): các nội dung cùng ngày, cùng buổi sáng / chiều, cùng hình thức và địa điểm / link được gộp thành
// một buổi (một mã, một lần điểm danh); giờ từng nội dung lưu ở unit_times. Tắt thì mỗi nội dung một buổi như trước.
// Giảng viên từng buổi: chương trình trong kế hoạch có 1 giảng viên thì tự điền vào mọi buổi; có nhiều giảng viên thì chọn cho từng buổi (một buổi được nhiều giảng viên).
// Ngày nghỉ (lịch chuẩn chung + ngày nghỉ của đơn vị): xếp tự động bỏ qua, buổi rơi vào ngày nghỉ được cảnh báo ở bảng, lịch và phần kiểm tra.
import { Fragment, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Chip } from '../dist/Editor'
import { colorOf } from '../dist/Grid'
import { TimeGrid } from '../../components/TimeGrid'
import { useHolidays } from '../../lib/holidays'
import { MultiSelect } from '../../components/MultiSelect'
import { TrainerPick, useTrainers, trainerName } from './Trainers'
import { DataTable, type Col } from '../../components/DataTable'
import type { ReactNode } from 'react'

type Mode = 'online' | 'offline'
export type SUnit = { id: string; title: string; hours: number; mode?: Mode | null }
export type SProg = { id: string; code: string; title: string; ct_code: string | null; subjects: (SUnit & { contents: SUnit[] })[] }
export type SItem = { program_id: string; seq: number; units?: string[] | null; trainer?: string | null; trainer_ids?: string[]; assistant_ids?: string[] }
export type SPlan = { id: string; org_id: string; mode: string; starts_on: string | null; ends_on: string | null }
type Sess = { id: string; unit_id: string | null; unit_ids?: string[] | null; unit_times?: Record<string, [string, string]> | null; title: string; starts_at: string; ends_at: string; mode: Mode; location: string | null; meeting_url: string | null; closed_at: string | null; trainer_ids?: string[] | null }
export type Row = { unit_id: string; program_id: string; subj: string; title: string; hours: number; date: string; from: string; to: string
  mode: Mode; location: string; url: string; sid?: string; locked: boolean; trainers: string[]; started?: boolean }
type CMode = Mode | 'hybrid'
type Cfg = { start: string; time: string; perDay: number; lunch: boolean; lunchFrom: string; lunchTo: string; skipSat: boolean; skipSun: boolean; skipHol: boolean; mode: CMode; location: string; url: string }

const SSEL = 'id, unit_id, unit_ids, unit_times, title, starts_at, ends_at, mode, location, meeting_url, closed_at, trainer_ids'
const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every(x => b.includes(x))
const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const hhmm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`
const mins = (t: string) => { const [h, m] = t.split(':').map(Number); return (h || 0) * 60 + (m || 0) }
const addDays = (d: string, n: number) => { const x = new Date(d + 'T00:00'); x.setDate(x.getDate() + n); return ymd(x) }
const dow = (d: string) => new Date(d + 'T00:00').getDay()
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
export const vnDay = (d: string) => { const x = new Date(d + 'T00:00'); return `${WD[x.getDay()]} ${pad(x.getDate())}/${pad(x.getMonth() + 1)}` }
const num = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',')
const nextMonday = () => { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); return ymd(d) }
const LUNCH_FROM = '11:30', LUNCH_TO = '13:30', DAY_END = 17 * 60 + 30
const MODE: Record<Mode, string> = { online: 'Trực tuyến', offline: 'Trực tiếp' }
const unitsOf = (s: Sess) => s.unit_ids?.length ? s.unit_ids : s.unit_id ? [s.unit_id] : []
/** Buổi sáng (bắt đầu trước 12:00) hoặc chiều */
export const halfOf = (r: Pick<Row, 'from'>) => mins(r.from) < 12 * 60 ? 'am' : 'pm'
const HALF = { am: 'Buổi sáng', pm: 'Buổi chiều' } as const
/** Gom các nội dung đã xếp thành buổi điểm danh: theo buổi thì cùng ngày, cùng sáng / chiều, cùng hình thức và địa điểm / link */
export function groupRows(rows: Row[], merge: boolean) {
  const m = new Map<string, Row[]>()
  for (const r of rows.filter(r => r.date && r.from && r.to).sort((a, b) => (a.date + a.from).localeCompare(b.date + b.from))) {
    // Buổi đã chốt hoặc đã bắt đầu (có thể đã có người điểm danh) giữ nguyên, không gộp
    const k = r.locked || r.started ? 'L' + (r.sid ?? r.unit_id) : merge ? [r.date, halfOf(r), r.mode, r.mode === 'online' ? r.url.trim() : r.location.trim()].join('|') : r.unit_id
    m.set(k, [...(m.get(k) ?? []), r])
  }
  return [...m.values()]
}
const CMODE: Record<CMode, string> = { ...MODE, hybrid: 'Kết hợp' }

/** Nội dung đào tạo của kế hoạch theo thứ tự chương trình › môn › nội dung (chỉ nội dung được chọn) */
function contentsOf(items: SItem[], progs: SProg[]) {
  const out: { p: SProg; it: SItem; subj: string; u: SUnit }[] = []
  for (const it of [...items].sort((a, b) => a.seq - b.seq)) {
    const p = progs.find(x => x.id === it.program_id); if (!p) continue
    const pick = it.units ? new Set(it.units) : null
    for (const sj of p.subjects) for (const u of sj.contents) if (!pick || pick.has(u.id)) out.push({ p, it, subj: sj.title, u })
  }
  return out
}

export function useSchedule(plan: SPlan, items: SItem[], progs: SProg[]) {
  const [sess, setSess] = useState<Sess[] | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [cfg, setCfgs] = useState<Record<string, Cfg>>({})
  const [dirty, setDirty] = useState(false)
  const [merge, setMergeS] = useState(true)
  const setMerge = (v: boolean) => { setMergeS(v); setDirty(true) }
  const [rk, setRk] = useState(0)
  const list = useMemo(() => contentsOf(items, progs), [items, progs])
  const hol = useHolidays(plan.org_id || null)
  const defMode: Mode = plan.mode === 'online' ? 'online' : 'offline'
  const defCMode: CMode = plan.mode === 'online' || plan.mode === 'hybrid' ? plan.mode : 'offline'
  useEffect(() => {
    supabase.from('training_sessions').select(SSEL).eq('plan_id', plan.id).order('starts_at').then(({ data }) => setSess((data as Sess[]) ?? []))
  }, [plan.id, rk])
  // Dòng xếp lịch: lấy từ buổi đã lưu, nội dung chưa có buổi thì để trống
  useEffect(() => {
    if (!sess) return
    setRows(list.map(({ p, it, subj, u }) => {
      const s = sess.find(x => unitsOf(x).includes(u.id))
      const tIds = it.trainer_ids ?? [], saved = s?.trainer_ids ?? []
      // Một giảng viên: tự điền khi buổi chưa có giảng viên; nhiều giảng viên: giữ lựa chọn của buổi
      const trainers = saved.length ? saved : tIds.length === 1 ? [...tIds] : []
      const t = s?.unit_times?.[u.id], a = s ? new Date(t?.[0] ?? s.starts_at) : null, b = s ? new Date(t?.[1] ?? s.ends_at) : null
      return { unit_id: u.id, program_id: p.id, subj, title: u.title, hours: u.hours, date: a ? ymd(a) : '', from: a ? hhmm(a.getHours() * 60 + a.getMinutes()) : '',
        to: b ? hhmm(b.getHours() * 60 + b.getMinutes()) : '', mode: s?.mode ?? u.mode ?? defMode, location: s?.location ?? '', url: s?.meeting_url ?? '', sid: s?.id, locked: !!s?.closed_at, trainers, started: !!s && +new Date(s.starts_at) <= Date.now() }
    }))
    setDirty(false)
  }, [sess, list])
  const cfgOf = (pid: string, k: number): Cfg => cfg[pid] ?? { start: k === 0 ? plan.starts_on || nextMonday() : 'after', time: '08:00', perDay: 4, lunch: true, lunchFrom: LUNCH_FROM, lunchTo: LUNCH_TO, skipSat: true, skipSun: true, skipHol: true, mode: defCMode, location: '', url: '' }
  const setCfg = (pid: string, k: number, v: Partial<Cfg>) => setCfgs(c => ({ ...c, [pid]: { ...cfgOf(pid, k), ...v } }))
  const setRow = (id: string, v: Partial<Row>) => { setRows(rs => rs.map(r => r.unit_id === id ? { ...r, ...v } : r)); setDirty(true) }
  const order = useMemo(() => [...new Set(list.map(x => x.p.id))], [list])

  const unitMode = (id: string): Mode => list.find(x => x.u.id === id)?.u.mode ?? 'offline'
  /** Xếp tự động các chương trình (theo thứ tự); only = chỉ một chương trình */
  function auto(only?: string) {
    let next = [...rows]
    let cursor: { date: string; at: number } | null = null   // điểm kết thúc của chương trình trước
    order.forEach((pid, k) => {
      const c = cfgOf(pid, k)
      const mine = next.filter(r => r.program_id === pid)
      if (only && only !== pid) {
        const done = mine.filter(r => r.date && r.to).sort((a, b) => (a.date + a.to).localeCompare(b.date + b.to)).pop()
        if (done) cursor = { date: done.date, at: mins(done.to) }
        return
      }
      const start0 = mins(c.time)
      let date = c.start !== 'after' ? c.start : cursor ? cursor.date : plan.starts_on || nextMonday()
      let at = c.start === 'after' && cursor ? cursor.at : start0, used = c.start === 'after' && cursor ? Math.max(0, cursor.at - start0) / 60 : 0
      const L0 = mins(c.lunchFrom), L1 = mins(c.lunchTo), lunch = c.lunch && L1 > L0, AFTERNOON = Math.max(0, DAY_END - L1)
      const skipWk = () => { for (let n = 0; n < 400 && ((c.skipSun && dow(date) === 0) || (c.skipSat && dow(date) === 6) || (c.skipHol && hol.holOn(date).length)); n++) date = addDays(date, 1) }
      skipWk()
      for (const r of mine) {
        if (r.locked) continue
        const h = Math.min(Math.max(r.hours || 0, 0.5), 10)
        if (used > 0 && used + h > c.perDay) { date = addDays(date, 1); skipWk(); at = start0; used = 0 }
        let from = at, len = Math.round(h * 60)
        if (lunch && from >= L0 && from < L1) from = L1
        // Buổi vắt qua giờ nghỉ trưa: phần sáng ít và buổi chiều đủ chỗ thì dời sang chiều; còn lại giữ giờ vào học, cộng giờ nghỉ trưa vào giờ kết thúc
        else if (lunch && from < L0 && from + len > L0) {
          if (len <= AFTERNOON && L0 - from < len / 2) from = L1
          else len += L1 - L0
        }
        const to = from + len
        const m: Mode = c.mode === 'hybrid' ? unitMode(r.unit_id) : c.mode
        next = next.map(x => x.unit_id === r.unit_id ? { ...x, date, from: hhmm(from), to: hhmm(to), mode: m,
          location: (m === 'offline' && c.location) || x.location, url: (m === 'online' && c.url) || x.url } : x)
        at = to; used += h
      }
      cursor = { date, at }
    })
    setRows(next); setDirty(true)
  }

  async function save(): Promise<string | null> {
    const at = (d: string, t: string) => new Date(`${d}T${t}`).toISOString()
    for (const r of rows) {
      if (r.locked || !r.date || !r.from || !r.to) continue
      if (mins(r.to) <= mins(r.from)) return `Buổi "${r.title}": giờ kết thúc phải sau giờ bắt đầu.`
      if (r.mode === 'online' && r.url.trim() && !/^https?:\/\//i.test(r.url.trim())) return `Buổi "${r.title}": link họp phải bắt đầu bằng http:// hoặc https://`
    }
    // Buổi chưa chốt có nội dung trong danh sách: dùng lại cho nhóm đầu tiên chứa nội dung của buổi (giữ mã điểm danh), còn thừa thì xoá
    const mineIds = new Set(rows.map(r => r.unit_id))
    const cand = (sess ?? []).filter(x => !x.closed_at && unitsOf(x).some(id => mineIds.has(id)))
    const used = new Set<string>()
    for (const g of groupRows(rows.filter(r => !r.locked), merge)) {
      const r0 = g[0], ids = g.map(r => r.unit_id)
      const from = g.reduce((a, r) => mins(r.from) < mins(a) ? r.from : a, r0.from), to = g.reduce((a, r) => mins(r.to) > mins(a) ? r.to : a, r0.to)
      const trainers = [...new Set(g.flatMap(r => r.trainers))]
      const title = g.length === 1 ? r0.title : `${HALF[halfOf(r0)]} ${vnDay(r0.date)}: ${g.map(r => r.title).join('; ')}`.slice(0, 200)
      const unit_times = g.length > 1 ? Object.fromEntries(g.map(r => [r.unit_id, [at(r.date, r.from), at(r.date, r.to)]])) : null
      const v = { starts_at: at(r0.date, from), ends_at: at(r0.date, to), mode: r0.mode, location: r0.location.trim() || null, meeting_url: r0.url.trim() || null, trainer_ids: trainers, unit_ids: ids, unit_times }
      const s = cand.find(x => !used.has(x.id) && unitsOf(x)[0] === ids[0]) ?? cand.find(x => !used.has(x.id) && unitsOf(x).some(id => ids.includes(id)))
      if (s) {
        used.add(s.id)
        const same = +new Date(s.starts_at) === +new Date(v.starts_at) && +new Date(s.ends_at) === +new Date(v.ends_at) && s.mode === v.mode
          && (s.location ?? null) === v.location && (s.meeting_url ?? null) === v.meeting_url && sameIds(s.trainer_ids ?? [], trainers)
          && unitsOf(s).join() === ids.join() && JSON.stringify(s.unit_times ?? null) === JSON.stringify(unit_times)
        if (same) continue
        const { error } = await supabase.from('training_sessions').update(unitsOf(s).join() === ids.join() ? v : { ...v, title }).eq('id', s.id)
        if (error) return `Buổi "${title}": ${error.message}`
      } else {
        const it = items.find(i => i.program_id === r0.program_id)
        const { error } = await supabase.from('training_sessions').insert({ ...v, org_id: plan.org_id, plan_id: plan.id, title,
          trainer: trainers.length || it?.trainer_ids?.length ? null : it?.trainer ?? null, assistant_ids: it?.assistant_ids ?? [] })
        if (error) return `Buổi "${title}": ${error.message}`
      }
    }
    for (const x of cand.filter(x => !used.has(x.id))) {
      const { error } = await supabase.from('training_sessions').delete().eq('id', x.id)
      if (error) return `Không bỏ được buổi "${x.title}": ${error.message}`
    }
    // Kế hoạch chưa có thời gian thì lấy theo lịch vừa xếp
    const ds = rows.filter(r => r.date).map(r => r.date).sort()
    if (ds.length && (!plan.starts_on || !plan.ends_on))
      await supabase.from('training_plans').update({ starts_on: plan.starts_on ?? ds[0], ends_on: plan.ends_on ?? ds[ds.length - 1] }).eq('id', plan.id)
    setRk(k => k + 1)
    return null
  }
  const reset = () => setRk(k => k + 1)
  const trainersOf = (pid: string) => items.find(i => i.program_id === pid)?.trainer_ids ?? []
  return { loaded: !!sess, rows, order, cfgOf, setCfg, setRow, auto, save, reset, dirty, progs, hol, trainersOf, merge, setMerge }
}
export type Schedule = ReturnType<typeof useSchedule>

/** Kiểm tra lịch: chưa xếp, trùng giờ, ngoài thời gian kế hoạch, thiếu địa điểm / link */
export function checks(s: Schedule, plan: SPlan) {
  const out: { level: 'error' | 'warn'; text: string }[] = []
  const none = s.rows.filter(r => !r.date)
  if (none.length) out.push({ level: 'warn', text: `${none.length} nội dung chưa xếp lịch: ${none.slice(0, 4).map(r => r.title).join('; ')}${none.length > 4 ? '…' : ''}` })
  const done = s.rows.filter(r => r.date && r.from && r.to).sort((a, b) => (a.date + a.from).localeCompare(b.date + b.from))
  const bad = done.filter(r => mins(r.to) <= mins(r.from))
  if (bad.length) out.push({ level: 'error', text: `${bad.length} buổi có giờ kết thúc trước giờ bắt đầu: ${bad.map(r => r.title).join('; ')}` })
  for (let i = 1; i < done.length; i++) {
    const a = done[i - 1], b = done[i]
    if (a.date === b.date && mins(b.from) < mins(a.to)) out.push({ level: 'warn', text: `Trùng giờ ngày ${vnDay(a.date)}: “${a.title}” và “${b.title}”` })
  }
  const out_ = done.filter(r => (plan.starts_on && r.date < plan.starts_on) || (plan.ends_on && r.date > plan.ends_on))
  if (out_.length) out.push({ level: 'warn', text: `${out_.length} buổi nằm ngoài thời gian đợt (${plan.starts_on ? vnDay(plan.starts_on) : '…'} – ${plan.ends_on ? vnDay(plan.ends_on) : '…'})` })
  const onHol = done.filter(r => s.hol.holOn(r.date).length)
  if (onHol.length) out.push({ level: 'warn', text: `${onHol.length} buổi rơi vào ngày nghỉ: ${[...new Set(onHol.map(r => `${vnDay(r.date)} (${s.hol.holName(r.date)})`))].slice(0, 4).join('; ')}${onHol.length > 4 ? '…' : ''}` })
  const noLoc = done.filter(r => r.mode === 'offline' && !r.location.trim())
  if (noLoc.length) out.push({ level: 'warn', text: `${noLoc.length} buổi trực tiếp chưa có địa điểm` })
  const noT = done.filter(r => !r.trainers.length && s.trainersOf(r.program_id).length > 1)
  if (noT.length) out.push({ level: 'warn', text: `${noT.length} buổi chưa chọn giảng viên: ${noT.slice(0, 4).map(r => r.title).join('; ')}${noT.length > 4 ? '…' : ''}` })
  const noUrl = done.filter(r => r.mode === 'online' && !r.url.trim())
  if (noUrl.length) out.push({ level: 'warn', text: `${noUrl.length} buổi trực tuyến chưa có link họp` })
  return out
}

const progName = (p: SProg | undefined) => p ? (p.code ? p.code + ' · ' : '') + p.title : '—'

// ===== Bước 2: Xếp lịch =====
export function ScheduleStep({ s, plan, edit, onNext }: { s: Schedule; plan: SPlan; edit: boolean; onNext?: () => void }) {
  const [open, setOpen] = useState<Set<string>>(new Set(s.order.slice(0, 1)))
  const names = useTrainerNames(plan.org_id)
  if (!s.loaded) return <p className="sub">Đang tải…</p>
  if (!s.order.length) return <p className="sub">Chọn chương trình đào tạo ở phần 1 trước.</p>
  const nSess = groupRows(s.rows, s.merge).length, nDone = s.rows.filter(r => r.date && r.from && r.to).length
  return <>
    <div className="tpmerge">
      {edit ? <label className="tpcheck"><input type="checkbox" checked={s.merge} onChange={e => s.setMerge(e.target.checked)} /> <b>Điểm danh theo buổi</b></label> : <b>{s.merge ? 'Điểm danh theo buổi' : 'Điểm danh theo từng nội dung'}</b>}
      <small className="sub">{s.merge ? 'Các nội dung cùng ngày, cùng buổi sáng / chiều, cùng hình thức và địa điểm (hoặc link họp) gộp thành một buổi: một mã, nhà giáo điểm danh một lần.' : 'Mỗi nội dung là một buổi, điểm danh riêng.'}
        {nDone > 0 && ` Hiện có ${nDone} nội dung đã xếp → ${nSess} buổi điểm danh.`}</small>
    </div>
    <div className="distcards tpcards">{s.order.map((pid, k) => {
      const p = s.progs.find(x => x.id === pid), c = s.cfgOf(pid, k), tIds = s.trainersOf
      const mine = s.rows.filter(r => r.program_id === pid), done = mine.filter(r => r.date)
      const ds = done.map(r => r.date).sort(), hours = mine.reduce((a, r) => a + r.hours, 0)
      const shut = !open.has(pid)
      const subjs = [...new Set(mine.map(r => r.subj))]
      return <div key={pid} className="distcard" style={{ borderTopColor: colorOf(k) }}>
        <div className="distcardhead"><i style={{ background: colorOf(k) }} />{p?.ct_code && <Chip tone="ct">{p.ct_code}</Chip>}<b>{progName(p)}</b></div>
        <small className="sub">{mine.length} nội dung · {num(hours)} giờ · Giảng viên: {tIds(pid).length ? tIds(pid).map(names.name).join(', ') : 'chưa chọn ở phần 1'}
          {tIds(pid).length > 1 && ' — chọn giảng viên cho từng buổi ở danh sách bên dưới'}</small>
        {edit && tIds(pid).length > 1 && <div className="tools"><button type="button" onClick={() => mine.filter(r => !r.locked).forEach(r => s.setRow(r.unit_id, { trainers: [...tIds(pid)] }))}>Gán tất cả giảng viên cho mọi buổi</button>
          <button type="button" onClick={() => mine.filter(r => !r.locked).forEach(r => s.setRow(r.unit_id, { trainers: [] }))}>Bỏ chọn giảng viên</button></div>}
        {edit && <><div className="distcardrow tpschedcfg">
          <label className="field"><span>Bắt đầu</span><select value={c.start === 'after' ? 'after' : 'date'} onChange={e => s.setCfg(pid, k, { start: e.target.value === 'after' ? 'after' : plan.starts_on || nextMonday() })}>
            <option value="date">Từ ngày…</option>{k > 0 && <option value="after">Nối tiếp chương trình trước</option>}</select></label>
          {c.start !== 'after' && <label className="field"><span>Ngày</span><input type="date" value={c.start} onChange={e => s.setCfg(pid, k, { start: e.target.value })} /></label>}
          <label className="field"><span>Giờ vào học</span><input type="time" value={c.time} onChange={e => s.setCfg(pid, k, { time: e.target.value || '08:00' })} /></label>
          <label className="field narrow"><span>Giờ/ngày</span><input type="number" min={1} max={10} step={0.5} value={c.perDay} onChange={e => s.setCfg(pid, k, { perDay: Math.min(10, Math.max(1, Number(e.target.value) || 1)) })} /></label>
          <label className="field"><span>Hình thức</span><select value={c.mode} onChange={e => s.setCfg(pid, k, { mode: e.target.value as CMode })}>
            {(Object.keys(CMODE) as CMode[]).map(m => <option key={m} value={m}>{CMODE[m]}</option>)}</select></label>
          {c.mode !== 'online' && <label className="field wide"><span>Địa điểm{c.mode === 'hybrid' ? ' (buổi trực tiếp)' : ''}</span><input value={c.location} maxLength={200} placeholder="VD: Hội trường Sở GD&ĐT" onChange={e => s.setCfg(pid, k, { location: e.target.value })} /></label>}
          {c.mode !== 'offline' && <label className="field wide"><span>Link họp{c.mode === 'hybrid' ? ' (buổi trực tuyến)' : ''}</span><input value={c.url} maxLength={500} placeholder="https://meet.google.com/…" onChange={e => s.setCfg(pid, k, { url: e.target.value })} /></label>}
        </div>
        {/* 22/12: nội dung dài hơn Giờ/ngày vẫn xếp trọn một ngày, nên báo để người xếp chia nhỏ hoặc tăng Giờ/ngày */}
        {(() => { const big = mine.filter(r => !r.locked && (r.hours || 0) > c.perDay)
          return big.length > 0 && <small className="warnline">{big.length} nội dung dài hơn {String(c.perDay).replace('.', ',')} giờ/ngày vẫn xếp trọn trong một ngày: {big.slice(0, 3).map(r => `${r.title ?? ''} (${String(r.hours).replace('.', ',')} giờ)`).join(', ')}{big.length > 3 ? '…' : ''}.</small> })()}
        {c.mode === 'hybrid' && <small className="sub">Kết hợp: mỗi buổi lấy hình thức của nội dung đào tạo (chưa đặt thì Trực tiếp). Đổi từng buổi ở danh sách bên dưới.</small>}
        <div className="tools tpschedopts">
          <span className="tpcheck"><label><input type="checkbox" checked={c.lunch} onChange={e => s.setCfg(pid, k, { lunch: e.target.checked })} /> Nghỉ trưa</label>
            <span className="tptime"><input type="time" value={c.lunchFrom} disabled={!c.lunch} aria-label="Nghỉ trưa từ" onChange={e => s.setCfg(pid, k, { lunchFrom: e.target.value || LUNCH_FROM })} />
              <span>–</span><input type="time" value={c.lunchTo} disabled={!c.lunch} aria-label="Nghỉ trưa đến" onChange={e => s.setCfg(pid, k, { lunchTo: e.target.value || LUNCH_TO })} /></span>
            {c.lunch && mins(c.lunchTo) <= mins(c.lunchFrom) && <small className="warnline">Giờ kết thúc phải sau giờ bắt đầu</small>}</span>
          <label className="tpcheck"><input type="checkbox" checked={c.skipSat} onChange={e => s.setCfg(pid, k, { skipSat: e.target.checked })} /> Bỏ qua thứ Bảy</label>
          <label className="tpcheck"><input type="checkbox" checked={c.skipSun} onChange={e => s.setCfg(pid, k, { skipSun: e.target.checked })} /> Bỏ qua Chủ nhật</label>
          <label className="tpcheck"><input type="checkbox" checked={c.skipHol} onChange={e => s.setCfg(pid, k, { skipHol: e.target.checked })} /> Bỏ qua ngày nghỉ lễ</label>
          <button type="button" className="primary" onClick={() => { s.auto(pid); setOpen(o => new Set(o).add(pid)) }}>Xếp tự động</button>
        </div></>}
        <div className={'distresult ' + (done.length === mine.length ? 'good' : done.length ? 'warn' : '')}>
          {done.length ? <>{done.length === mine.length ? '✓' : '⚠'} <b>{ds[0] === ds[ds.length - 1] ? vnDay(ds[0]) : `${vnDay(ds[0])} – ${vnDay(ds[ds.length - 1])}`}</b> · {done.length}/{mine.length} buổi · {new Set(ds).size} ngày</>
            : 'Chưa xếp lịch. Chọn ngày bắt đầu, giờ vào học rồi bấm “Xếp tự động”, hoặc nhập từng buổi.'}
        </div>
        <button type="button" className="linkbtn" aria-expanded={!shut} onClick={() => setOpen(o => { const n = new Set(o); if (shut) n.add(pid); else n.delete(pid); return n })}>
          {shut ? '▸ Xem và sửa từng buổi' : '▾ Thu gọn danh sách buổi'}</button>
        {!shut && <div className="wrap"><table className="libtable tpschedtable">
          <thead><tr><th style={{ width: 36 }}>#</th><th>Nội dung đào tạo</th><th style={{ width: 150 }}>Ngày học</th><th style={{ width: 200 }}>Thời gian</th><th style={{ width: 130 }}>Hình thức</th><th>Địa điểm / link họp</th><th style={{ width: 220 }}>Giảng viên</th>{edit && <th style={{ width: 70 }} aria-label="Thao tác" />}</tr></thead>
          <tbody>{subjs.map(sj => <Fragment key={sj}>
            <tr className="distgsubj"><th colSpan={edit ? 8 : 7}><b>{sj}</b></th></tr>
            {mine.filter(r => r.subj === sj).map((r, j) => {
              const ro = !edit || r.locked, hn = s.hol.holName(r.date)
              return <tr key={r.unit_id}>
                <td>{j + 1}</td>
                <td style={{ whiteSpace: 'normal' }}>{r.title}<br /><small className="sub">{num(r.hours)} giờ{r.locked ? ' · đã chốt điểm danh' : ''}</small></td>
                <td>{ro ? (r.date ? vnDay(r.date) : '—') : <input type="date" value={r.date} aria-label={'Ngày học ' + r.title} onChange={e => s.setRow(r.unit_id, { date: e.target.value })} />}
                  {hn && <><br /><small className="holwarn" title="Buổi rơi vào ngày nghỉ">⚠ Nghỉ: {hn}</small></>}</td>
                <td>{ro ? (r.from ? `${r.from}–${r.to}` : '—') : <span className="tptime">
                  <input type="time" value={r.from} aria-label="Giờ bắt đầu" onChange={e => { const f = e.target.value; s.setRow(r.unit_id, { from: f, to: r.to && mins(r.to) > mins(f) ? r.to : f ? hhmm(mins(f) + Math.round(r.hours * 60)) : '' }) }} />
                  <span>–</span><input type="time" value={r.to} aria-label="Giờ kết thúc" onChange={e => s.setRow(r.unit_id, { to: e.target.value })} /></span>}</td>
                <td>{ro ? MODE[r.mode] : <select value={r.mode} aria-label="Hình thức" onChange={e => s.setRow(r.unit_id, { mode: e.target.value as Mode })}>
                  {(Object.keys(MODE) as Mode[]).map(m => <option key={m} value={m}>{MODE[m]}</option>)}</select>}</td>
                <td>{ro ? (r.mode === 'online' ? r.url : r.location) || '—'
                  : r.mode === 'online' ? <input value={r.url} placeholder="https://…" aria-label="Link họp" onChange={e => s.setRow(r.unit_id, { url: e.target.value })} style={{ width: '100%' }} />
                  : <input value={r.location} placeholder="Địa điểm" aria-label="Địa điểm" onChange={e => s.setRow(r.unit_id, { location: e.target.value })} style={{ width: '100%' }} />}</td>
                <td style={{ whiteSpace: 'normal', minWidth: 200 }}>{ro ? (r.trainers.length ? r.trainers.map(names.name).join(', ') : '—')
                  : tIds(pid).length > 1 ? <MultiSelect value={r.trainers} onChange={v => s.setRow(r.unit_id, { trainers: v })} ariaLabel={'Giảng viên buổi ' + r.title}
                      placeholder="Chọn giảng viên…" options={tIds(pid).map(id => ({ value: id, label: names.name(id) }))} empty="Chưa có giảng viên" />
                  : <TrainerPick orgId={plan.org_id} value={r.trainers} ariaLabel={'Giảng viên buổi ' + r.title} onChange={v => s.setRow(r.unit_id, { trainers: v })} />}</td>
                {edit && <td className="tpact">{!ro && r.date && <button type="button" className="linkbtn" title="Bỏ ngày giờ của buổi này" onClick={() => s.setRow(r.unit_id, { date: '', from: '', to: '' })}>Bỏ lịch</button>}</td>}
              </tr>
            })}
          </Fragment>)}</tbody>
        </table></div>}
      </div>
    })}</div>
    {onNext && <><h4 className="distsec">Chi tiết theo ngày</h4>
    <ScheduleView s={s} />
    <div className="formactions" style={{ textAlign: 'right' }}><button type="button" className="primary" onClick={onNext}>Tiếp tục: Xem kết quả →</button></div></>}
  </>
}

/** Xem lịch đã xếp: theo khung giờ trong tuần (mặc định) hoặc tổng giờ theo ngày */
export function ScheduleView({ s, only, month }: { s: Schedule; only?: string | null; month?: boolean }) {
  const [mode, setMode] = useState<'time' | 'month' | 'day'>('time')
  const [mon, setMon] = useState<string | null>(null)
  const done = s.rows.filter(r => r.date && r.from && r.to && (!only || r.program_id === only))
  const first = done.map(r => r.date).sort()[0]
  const monOf = (d: string) => { const x = new Date(d + 'T00:00'); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return ymd(x) }
  const [wk, setWk] = useState<string | null>(null)
  const cur = wk ?? (first ? monOf(first) : monOf(ymd(new Date())))
  const weeks = [...new Set(done.map(r => monOf(r.date)))].sort()
  const days = Array.from({ length: 7 }, (_, k) => new Date(addDays(cur, k) + 'T00:00'))
  const idx = weeks.indexOf(cur), n = done.filter(r => r.date >= cur && r.date <= addDays(cur, 6)).length
  const c0 = s.order.length ? s.cfgOf(s.order[0], 0) : null
  const shade: [number, number, string] | undefined = c0?.lunch && mins(c0.lunchTo) > mins(c0.lunchFrom) ? [mins(c0.lunchFrom), mins(c0.lunchTo), 'Nghỉ trưa'] : undefined
  const colorFor = (pid: string) => colorOf(Math.max(0, s.order.indexOf(pid)))
  const curM = mon ?? (first ?? ymd(new Date())).slice(0, 7)
  return <div style={{ display: 'grid', gap: 8 }}>
    <div className="bar" style={{ margin: 0 }}>
      <div className="segmented" style={{ margin: 0 }} role="group" aria-label="Kiểu xem lịch">
        {((month ? [['time', 'Tuần'], ['month', 'Tháng'], ['day', 'Tổng giờ theo ngày']] : [['time', 'Theo khung giờ'], ['day', 'Tổng giờ theo ngày']]) as ['time' | 'month' | 'day', string][]).map(([k, l]) =>
          <button key={k} type="button" className={mode === k ? 'on' : ''} aria-pressed={mode === k} onClick={() => setMode(k)}>{l}</button>)}</div>
      {mode === 'month' && <div className="tools">
        <button type="button" aria-label="Tháng trước" onClick={() => setMon(shiftMonth(curM, -1))}>‹</button>
        <b>Tháng {Number(curM.slice(5))}/{curM.slice(0, 4)}</b>
        <button type="button" aria-label="Tháng sau" onClick={() => setMon(shiftMonth(curM, 1))}>›</button>
        <small className="sub">{done.filter(r => r.date.startsWith(curM)).length} nội dung trong tháng</small></div>}
      {mode === 'time' && done.length > 0 && <div className="tools">
        <button type="button" aria-label="Tuần trước" onClick={() => setWk(addDays(cur, -7))}>‹</button>
        <b>{vnDay(cur)} – {vnDay(addDays(cur, 6))}</b>
        <button type="button" aria-label="Tuần sau" onClick={() => setWk(addDays(cur, 7))}>›</button>
        {weeks.length > 1 && <small className="sub">Tuần {idx >= 0 ? idx + 1 : '–'}/{weeks.length} có buổi · {n} buổi</small>}
        {weeks.length > 1 && idx < 0 && <button type="button" onClick={() => setWk(weeks[0])}>Về tuần có buổi</button>}</div>}
    </div>
    {mode === 'day' ? <DayGrid s={s} /> : mode === 'month' ? <MonthGrid s={s} rows={done} month={curM} color={colorFor} /> : !done.length ? <p className="sub">Chưa có buổi nào được xếp.</p>
      : <TimeGrid days={days} shade={shade} label="Lịch đào tạo theo khung giờ" dayNote={d => s.hol.holName(ymd(d)) || undefined}
          events={done.map(r => { const p = s.progs.find(x => x.id === r.program_id)
            return { id: r.unit_id, start: new Date(`${r.date}T${r.from}`), end: new Date(`${r.date}T${r.to}`), title: (s.hol.holOn(r.date).length ? '⚠ ' : '') + r.title, color: colorFor(r.program_id),
              sub: `${p?.code || p?.title || ''} · ${r.subj} · ${MODE[r.mode]}${r.mode === 'offline' && r.location ? ' · ' + r.location : ''}` } })} />}
    {mode !== 'day' && done.length > 0 && <div className="tools" style={{ flexWrap: 'wrap' }}>{s.order.filter(pid => !only || pid === only).map(pid => { const p = s.progs.find(x => x.id === pid)
      return <small key={pid} className="sub" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><i style={{ width: 10, height: 10, borderRadius: 3, background: colorFor(pid), display: 'inline-block' }} />{p?.code || p?.title}</small> })}
      {shade && mode === 'time' && <small className="sub">· vùng gạch chéo là giờ nghỉ trưa</small>}</div>}
  </div>
}

/** Lưới ngày: mỗi chương trình một vạch, mỗi môn một hàng; số trong ô là giờ học của môn trong ngày */
export function DayGrid({ s }: { s: Schedule }) {
  const done = s.rows.filter(r => r.date)
  if (!done.length) return <p className="sub">Chưa có buổi nào được xếp.</p>
  const ds = done.map(r => r.date).sort()
  const days: string[] = []
  for (let d = ds[0]; d <= ds[ds.length - 1] && days.length < 62; d = addDays(d, 1)) days.push(d)
  const cols = `150px repeat(${days.length}, minmax(34px, 1fr))`
  const hoursOn = (rs: Row[], d: string) => rs.filter(r => r.date === d).reduce((a, r) => a + r.hours, 0)
  const wk = (d: string) => dow(d) === 0 || dow(d) === 6 || s.hol.holOn(d).length ? ' hol' : ''
  return <div className="distgridouter"><div className="distgridwrap">
    <div className="distgrid" role="table" aria-label="Lịch theo ngày">
      <div className="grow weeks" style={{ gridTemplateColumns: cols }}><b className="lab">Ngày</b>{days.map(d => { const hn = s.hol.holName(d)
        return <small key={d} className={'wk' + wk(d) + (hn ? ' holday' : '')} title={vnDay(d) + (hn ? ' · Nghỉ: ' + hn : '')}>{WD[dow(d)]}<br />{d.slice(8)}/{d.slice(5, 7)}</small> })}</div>
      {s.order.map((pid, k) => {
        const p = s.progs.find(x => x.id === pid), mine = done.filter(r => r.program_id === pid), color = colorOf(k)
        const subjs = [...new Set(s.rows.filter(r => r.program_id === pid).map(r => r.subj))]
        return <Fragment key={pid}>
          <div className="grow progrow" style={{ gridTemplateColumns: cols }}><span className="lab prog"><i style={{ background: color }} /><b>{p?.code || p?.title}</b></span>
            <span className="track" style={{ gridColumn: '2 / -1' }} /></div>
          {subjs.map(sj => <div key={sj} className="grow subjrow" style={{ gridTemplateColumns: cols }}><span className="lab subj">{sj}</span>
            {days.map(d => { const h = hoursOn(mine.filter(r => r.subj === sj), d)
              const hn = s.hol.holName(d)
              return h ? <span key={d} className={'cell on' + wk(d) + (hn ? ' holbad' : '')} style={{ background: color }} title={`${sj} · ${vnDay(d)}: ${num(h)} giờ${hn ? ' · ⚠ Ngày nghỉ: ' + hn : ''}`}>{num(h)}</span> : <span key={d} className={'cell' + wk(d)} /> })}</div>)}
        </Fragment>
      })}
      <div className="grow totrow" style={{ gridTemplateColumns: cols }}><b className="lab total">Giờ/ngày</b>
        {days.map(d => { const h = hoursOn(done, d); return <small key={d} className={'tot' + (h > 8 ? ' over' : '')}>{h ? num(h) : ''}</small> })}</div>
    </div></div></div>
}

const shiftMonth = (m: string, n: number) => { const d = new Date(m + '-01T00:00'); d.setMonth(d.getMonth() + n); return ymd(d).slice(0, 7) }

/** Lịch tháng: mỗi ô một ngày, mỗi nội dung đã xếp một dòng (giờ · tên), màu theo chương trình */
function MonthGrid({ s, rows, month, color }: { s: Schedule; rows: Row[]; month: string; color: (pid: string) => string }) {
  const m0 = new Date(month + '-01T00:00'), start = new Date(m0); start.setDate(1 - ((m0.getDay() + 6) % 7))
  const days = Array.from({ length: 42 }, (_, k) => { const d = new Date(start); d.setDate(start.getDate() + k); return ymd(d) })
  const today = ymd(new Date())
  return <div className="tscal tpcal month tpmcal gcal" role="table" aria-label={`Lịch đào tạo tháng ${month}`}>
    {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(d => <div key={d} className="tscalh">{d}</div>)}
    {days.map(d => { const hn = s.hol.holName(d), on = rows.filter(r => r.date === d).sort((a, b) => a.from.localeCompare(b.from))
      return <div key={d} className={'tscald' + (d.slice(0, 7) !== month ? ' out' : '') + (d === today ? ' today' : '') + (hn ? ' hol' : '')} title={hn ? 'Ngày nghỉ: ' + hn : undefined}>
        <small>{Number(d.slice(8))}{hn && <em className="tscalhol"> · {hn}</em>}</small>
        {on.map(r => { const p = s.progs.find(x => x.id === r.program_id)
          return <span key={r.unit_id} className="tpcalev" style={{ ['--c' as string]: color(r.program_id) }} title={`${r.from}–${r.to} · ${r.title}\n${p?.code ?? ''} · ${r.subj} · ${MODE[r.mode]}`}>
            <b>{r.from}</b> {r.title}<small className="tpcalprog">{p?.code} · {MODE[r.mode]}</small></span> })}
      </div> })}
  </div>
}

/** Lịch đào tạo của kế hoạch (khuôn Bản phối của Phân phối): dải tóm tắt, cột trái lọc theo chương trình, xem dạng Bảng hoặc Lịch (Tuần / Tháng) */
export function PlanSessions({ s, plan, no, checks: withChecks, extra, tabs }: { s: Schedule; plan: SPlan; no?: number; checks?: boolean; extra?: ReactNode; tabs?: ReactNode }) {
  const [view, setViewS] = useState<'table' | 'cal'>(() => { try { return localStorage.getItem('tplan.sview') === 'cal' ? 'cal' : 'table' } catch { return 'table' } })
  const setView = (v: 'table' | 'cal') => { setViewS(v); try { localStorage.setItem('tplan.sview', v) } catch { /* chỉ đổi trong phiên */ } }
  const [sel, setSel] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const names = useTrainerNames(plan.org_id)
  // tabs: dãy thẻ của trang chi tiết thay cho tiêu đề, nút Bảng / Lịch nằm bên phải
  const head = (sum?: ReactNode) => <h3 className={tabs ? 'tptabh' : undefined}>{tabs ?? <>{no != null && <i>{no}</i>}Lịch đào tạo{sum}</>}<span className="sp" />
    <div className="segmented distseg" role="group" aria-label="Kiểu xem">
      <button type="button" className={view === 'table' ? 'on' : ''} aria-pressed={view === 'table'} onClick={() => setView('table')}>Bảng</button>
      <button type="button" className={view === 'cal' ? 'on' : ''} aria-pressed={view === 'cal'} onClick={() => setView('cal')}>Lịch</button></div></h3>
  if (!s.loaded) return <section className="distsec2">{head()}<p className="sub">Đang tải…</p></section>
  const list = checks(s, plan), errors = list.filter(c => c.level === 'error')
  const done = s.rows.filter(r => r.date && r.from).sort((a, b) => (a.date + a.from).localeCompare(b.date + b.from))
  const ds = done.map(r => r.date)
  const hours = s.rows.reduce((a, r) => a + r.hours, 0)
  const tone = !s.order.length ? '' : errors.length ? 'bad' : list.length ? 'warn' : 'good'
  const st = errors.length ? `⊗ ${errors.length} lỗi lịch, chưa ban hành được` : list.length ? `⚠ ${list.length} lưu ý` : '✓ Lịch hợp lệ'
  const pIdx = (pid: string) => s.order.indexOf(pid)
  const code = (pid: string) => { const p = s.progs.find(x => x.id === pid); return p?.code || p?.title || '' }
  const inSel = sel ? done.filter(r => r.program_id === sel) : done
  const qq = q.trim().toLowerCase()
  const shown = qq ? inSel.filter(r => `${r.title} ${r.subj} ${r.location}`.toLowerCase().includes(qq)) : inSel
  const nav = (key: string | null, label: ReactNode, rs: Row[]) => { const all = key ? s.rows.filter(r => r.program_id === key) : s.rows, h = all.reduce((a, r) => a + r.hours, 0)
    return <div key={key ?? '*'} className={'slnavrow' + (sel === key ? ' on' : '')}><button type="button" className={'slnavi' + (sel === key ? ' on' : '')} onClick={() => setSel(key)}>
      <span className="slnm">{label}</span><span className="slcnt">{rs.length}/{all.length} nội dung · {num(h)} giờ</span></button></div> }
  const cols: Col<Row>[] = [
    { key: 'no', label: '#', thClass: 'c-no', fixed: true, cell: r => <span className="sub">{inSel.indexOf(r) + 1}</span> },
    ...(!sel ? [{ key: 'prog', label: 'Chương trình', text: (r: Row) => code(r.program_id), cell: (r: Row) => <span className="nowrap"><i className="distdot" style={{ background: colorOf(pIdx(r.program_id)) }} />{code(r.program_id)}</span> }] : []),
    { key: 'date', label: 'Ngày', text: r => r.date, cell: r => <span className="nowrap">{vnDay(r.date)}/{r.date.slice(0, 4)}{s.hol.holName(r.date) && <><br /><small className="holwarn">⚠ Nghỉ: {s.hol.holName(r.date)}</small></>}</span> },
    { key: 'time', label: 'Giờ', text: r => r.from, cell: r => <span className="nowrap">{r.from}–{r.to}</span> },
    { key: 'title', label: 'Nội dung', fixed: true, text: r => r.title, cell: r => <>{r.title}<br /><small className="sub">{r.subj} · {num(r.hours)} giờ{r.locked ? ' · đã chốt điểm danh' : ''}</small></> },
    { key: 'mode', label: 'Hình thức', text: r => MODE[r.mode], cell: r => MODE[r.mode] },
    { key: 'place', label: 'Địa điểm / link họp', text: r => (r.mode === 'online' ? r.url : r.location) || '', cell: r => (r.mode === 'online' ? r.url : r.location) || <small className="warnline">Chưa có</small> },
    { key: 'trainer', label: 'Giảng viên', text: r => r.trainers.map(names.name).join(', '), cell: r => r.trainers.length ? r.trainers.map(names.name).join(', ') : <small className="sub">—</small> },
  ]
  return <section className={'distsec2' + (no == null ? ' tpsessview' : '')}>
    {head()}
    <div className={'distsumbar ' + tone}>
      <div className="distsumrow">
        {s.order.length > 0 && <b className="distsumst">{st}</b>}
        <span><b>{s.order.length}</b> chương trình · {s.rows.length} nội dung</span>
        <span><b>{done.length}</b>/{s.rows.length} nội dung đã xếp</span>
        <span><b>{groupRows(s.rows, s.merge).length}</b> buổi điểm danh</span>
        <span><b>{num(hours)}</b> giờ</span>
        {ds.length > 0 && <span>{ds[0] === ds[ds.length - 1] ? vnDay(ds[0]) + '/' + ds[0].slice(0, 4) : `${vnDay(ds[0])} – ${vnDay(ds[ds.length - 1])}/${ds[ds.length - 1].slice(0, 4)}`}</span>}
        {extra}
        {s.dirty && <span className="over">Có thay đổi chưa lưu</span>}
      </div>
      {withChecks && list.length > 0 && <ul>{list.map((c, k) => <li key={k} className={c.level}>{c.level === 'error' ? '⊗' : '⚠'} {c.text}</li>)}</ul>}
    </div>
    {!s.order.length ? <p className="sub" style={{ margin: 0 }}>Đợt chưa có chương trình đào tạo.</p> : <div className="slwrap distslwrap">
      <nav className="slnav" aria-label="Chương trình">
        {nav(null, 'Tất cả', done)}
        {s.order.map((pid, k) => nav(pid, <><i className="distdot" style={{ background: colorOf(k) }} />{code(pid)}</>, done.filter(r => r.program_id === pid)))}
      </nav>
      <div className="slmain">
        {view === 'cal' ? <ScheduleView s={s} only={sel} month />
          : <DataTable id="tplan-sessions" simple rows={shown} rowKey={r => r.unit_id} className="slt disttbl" cols={cols}
            left={<input placeholder="Tìm nội dung, địa điểm…" value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm nội dung" />}
            empty={<small className="sub">{inSel.length ? 'Không có nội dung nào khớp ô tìm.' : 'Chưa có nội dung nào được xếp lịch.'}</small>} />}
      </div>
    </div>}
  </section>
}

// ===== Bước 3: Xem kết quả =====
export function ResultStep({ s, plan }: { s: Schedule; plan: SPlan }) {
  const [view, setView] = useState<'table' | 'cal'>('table')
  const names = useTrainerNames(plan.org_id)
  if (!s.loaded) return <p className="sub">Đang tải…</p>
  const done = s.rows.filter(r => r.date && r.from).sort((a, b) => (a.date + a.from).localeCompare(b.date + b.from))
  const days = [...new Set(done.map(r => r.date))]
  const list = checks(s, plan)
  const errors = list.filter(c => c.level === 'error')
  const pIdx = (pid: string) => s.order.indexOf(pid)
  return <>
    <div className="diststats">
      <div><b>{s.order.length}</b><small>chương trình</small></div>
      <div><b>{done.length}/{s.rows.length}</b><small>nội dung đã xếp</small></div>
      <div><b>{groupRows(s.rows, s.merge).length}</b><small>buổi điểm danh</small></div>
      <div><b>{days.length}</b><small>ngày học{days.length ? ` · ${vnDay(days[0])} – ${vnDay(days[days.length - 1])}` : ''}</small></div>
      <div><b>{num(done.reduce((a, r) => a + r.hours, 0))}</b><small>giờ đào tạo</small></div>
    </div>
    <div className={'distchecks ' + (errors.length ? 'bad' : list.length ? 'warn' : 'good')}>
      <b>{errors.length ? 'Có lỗi cần sửa' : list.length ? 'Lưu ý' : 'Lịch hợp lệ'}</b>
      {list.length > 0 && <ul>{list.map((c, k) => <li key={k} className={c.level}>{c.level === 'error' ? '⊗' : '⚠'} {c.text}</li>)}</ul>}
    </div>
    <div className="distviewbar"><div className="segmented distseg" role="group" aria-label="Kiểu xem">
      <button type="button" className={view === 'table' ? 'on' : ''} aria-pressed={view === 'table'} onClick={() => setView('table')}>Bảng</button>
      <button type="button" className={view === 'cal' ? 'on' : ''} aria-pressed={view === 'cal'} onClick={() => setView('cal')}>Lịch</button></div>
      {s.dirty && <Chip tone="warn">Có thay đổi chưa lưu</Chip>}</div>
    {view === 'cal' ? <ScheduleView s={s} /> : <div className="wrap"><table className="libtable disttable">
      <thead><tr><th style={{ width: 130 }}>Thời gian</th><th>Nội dung đào tạo</th><th>Chương trình · môn</th><th style={{ width: 110 }}>Hình thức</th><th>Địa điểm / link họp</th><th>Giảng viên</th></tr></thead>
      <tbody>{days.map(d => <Fragment key={d}>
        <tr className="distgprog"><th colSpan={6}><b>{vnDay(d)}</b>/{d.slice(0, 4)} {s.hol.holName(d) && <Chip tone="bad">⚠ Ngày nghỉ: {s.hol.holName(d)}</Chip>} <small className="sub">{done.filter(r => r.date === d).length} nội dung · {groupRows(done.filter(r => r.date === d), s.merge).length} buổi điểm danh · {num(done.filter(r => r.date === d).reduce((a, r) => a + r.hours, 0))} giờ</small></th></tr>
        {done.filter(r => r.date === d).map(r => <tr key={r.unit_id}>
          <td>{r.from}–{r.to}{s.merge && <><br /><small className="sub">{HALF[halfOf(r)]}</small></>}</td>
          <td style={{ whiteSpace: 'normal' }}><i className="tpdot" style={{ background: colorOf(pIdx(r.program_id)) }} />{r.title}</td>
          <td style={{ whiteSpace: 'normal' }}><small>{s.progs.find(p => p.id === r.program_id)?.code} · {r.subj}</small></td>
          <td>{MODE[r.mode]}</td>
          <td style={{ whiteSpace: 'normal' }}>{(r.mode === 'online' ? r.url : r.location) || <small className="warnline">Chưa có</small>}</td>
          <td style={{ whiteSpace: 'normal' }}>{r.trainers.length ? r.trainers.map(names.name).join(', ') : <small className="sub">—</small>}</td>
        </tr>)}
      </Fragment>)}
        {!days.length && <tr><td colSpan={6}><small className="sub">Chưa có buổi nào. Xếp lịch ở phần 2.</small></td></tr>}</tbody>
    </table></div>}
  </>
}

/** Tên giảng viên theo id (danh sách giảng viên của đơn vị lập kế hoạch) */
function useTrainerNames(orgId: string) {
  const { list } = useTrainers(orgId || null)
  const m = useMemo(() => new Map((list ?? []).map(t => [t.id, trainerName(t)])), [list])
  return { name: (id: string) => m.get(id) ?? 'Giảng viên' }
}
