// Phân hệ 1 — Lịch đào tạo & điểm danh (085). Tab "Lịch đào tạo" của mục Kế hoạch & lịch đào tạo (KDI, Sở / Phòng).
// Xếp lịch tự động từ kế hoạch (mỗi nội dung đào tạo một buổi) hoặc thêm buổi; xem dạng bảng hoặc lịch (tháng / tuần);
// mở buổi để đưa mã điểm danh (QR), nhắc lịch, ghi có mặt / vắng, duyệt xin vắng, chốt điểm danh, xem GV trùng lịch.
import { useOrgFilter } from '../../components/OrgFilters'
import { TimeGrid } from '../../components/TimeGrid'
import { DataTable, type Col } from '../../components/DataTable'
import { groupTable, inGroup, useGroupSel } from '../../components/GroupTree'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { supabase } from '../../lib/supabase'
import { useAllMode, useOrgName } from '../../components/OrgScope'
import { ElView } from '../../components/ElView'
import { ActionBar } from '../../components/ActionBar'
import { TrainerPick } from './Trainers'
import { MultiSelect } from '../../components/MultiSelect'
import { Chip } from '../dist/Editor'
import { useTrainingPrograms } from './Lessons'
import { useHolidays, dayKey, type Holidays } from '../../lib/holidays'
import { detailCount, type Detail } from './Content'
import { SessionExams } from './ExamOpen'
import { StatCards } from '../../components/StatCards'
import { useFillRest, useFitMonth, weeksOf } from '../../lib/fitCal'
import { Icon } from '../../components/Icon'
const LessonPage = lazy(() => import('../library/lesson/LessonPage').then(m => ({ default: m.LessonPage })))
const ContentDetail = lazy(() => import('./Content').then(m => ({ default: m.ContentDetail })))

type Mode = 'online' | 'offline'
type Plan = { id: string; org_id?: string; plan_code: string | null; name: string; mode: string; pub_status: string; year_name?: string | null }
export type Sess = { id: string; plan_id: string; unit_id: string | null; unit_ids?: string[] | null; title: string; starts_at: string; ends_at: string; mode: Mode; location: string | null
  meeting_url: string | null; trainer: string | null; trainer_ids?: string[]; assistant?: string | null; assistant_ids?: string[]; note: string | null; closed_at: string | null; recording_url?: string | null
  checkin_before?: number; checkin_after?: number }
type Att = { session_id: string; teacher_id: string; present: boolean | null; excuse_status: string | null; excuse_reason?: string | null; checked_in_at?: string | null; method?: string | null
  teachers?: { full_name: string; subject: string | null; organizations: { name: string } | null } | null }
type Unit = { id: string; program_id: string; parent_id: string | null; kind: string; seq: number; title: string; hours: number; mode: Mode | null }
type Item = { program_id: string; seq: number; trainer: string | null; trainer_ids?: string[]; units?: string[] | null }
type St = 'upcoming' | 'live' | 'toclose' | 'closed'

const SSEL = 'id, plan_id, unit_id, unit_ids, title, starts_at, ends_at, mode, location, meeting_url, trainer, trainer_ids, assistant, assistant_ids, note, closed_at, recording_url, checkin_before, checkin_after'
const MODE: Record<Mode, string> = { online: 'Trực tuyến', offline: 'Trực tiếp' }
/** Các nội dung của buổi (buổi cũ chỉ có unit_id) */
export const unitsOf = (s: { unit_id: string | null; unit_ids?: string[] | null }) => s.unit_ids?.length ? s.unit_ids : s.unit_id ? [s.unit_id] : []
const ST: Record<St, [string, string]> = { upcoming: ['Sắp diễn ra', ''], live: ['Đang diễn ra', 'bad'], toclose: ['Chờ chốt điểm danh', 'warn'], closed: ['Đã chốt', 'good'] }
const errText = (m: string) => /schema cache|does not exist|column .* of relation/i.test(m) ? 'Hãy chạy migration 085 trên Supabase.'
  : /row-level|42501|permission/i.test(m) ? 'Bạn không có quyền với buổi đào tạo này.' : m
export const sessSt = (s: Pick<Sess, 'starts_at' | 'ends_at' | 'closed_at'>, now = Date.now()): St =>
  s.closed_at ? 'closed' : now < +new Date(s.starts_at) ? 'upcoming' : now <= +new Date(s.ends_at) ? 'live' : 'toclose'
const dd = (d: string) => new Date(d).toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })
const hm = (d: string) => new Date(d).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
// Khung giờ điểm danh (phút trước giờ học / sau khi kết thúc), khớp training_session_open() (migration 120)
const CK_BEFORE = [0, 10, 15, 30, 45, 60, 120, 1440]
const CK_AFTER = [0, 10, 15, 30, 45, 60, 120, 1440, 4320, 10080]
const mins = (m: number) => m % 1440 === 0 ? `${m / 1440} ngày` : m % 60 === 0 ? `${m / 60} giờ` : `${m} phút`
export const ckWindow = (b = 30, a = 30) =>
  `${b ? `từ ${mins(b)} trước giờ học` : 'từ giờ bắt đầu'} ${a ? `đến ${mins(a)} sau khi kết thúc` : 'đến khi kết thúc'}`
const ckPhase = (at: string, s: Pick<Sess, 'starts_at' | 'ends_at'>) =>
  +new Date(at) < +new Date(s.starts_at) ? 'trước giờ' : +new Date(at) <= +new Date(s.ends_at) ? 'trong giờ' : 'sau giờ'
const toLocal = (d: string) => { const x = new Date(d); return new Date(+x - x.getTimezoneOffset() * 60000).toISOString().slice(0, 16) }
const ymd = (d: Date) => new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
const monday = (d: Date) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x }
const num = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',')

/** Tên nội dung và tên chương trình của các nội dung đào tạo (lấy theo lô để URL không quá dài) */
const chunks = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, k) => xs.slice(k * n, k * n + n))

async function unitInfo(ids: string[]) {
  const out = new Map<string, { title: string; program: string }>()
  // Một lượt cho mỗi nhóm 150 nội dung, các nhóm chạy song song; tên chương trình lấy kèm (không cần lượt thứ hai)
  const parts = await Promise.all(chunks(ids, 150).map(c => supabase.from('training_program_units').select('id, title, training_programs(title)').in('id', c)))
  for (const { data } of parts) for (const u of (data ?? []) as unknown as { id: string; title: string; training_programs: { title: string } | null }[])
    out.set(u.id, { title: u.title, program: u.training_programs?.title ?? '' })
  return out
}
/** Chương trình và nội dung của một buổi */
export type SessInfo = { programs: string[]; units: string[] }
const sessInfoOf = (m: Map<string, { title: string; program: string }>) => (s: Sess): SessInfo => {
  const us = unitsOf(s).map(id => m.get(id)).filter(Boolean) as { title: string; program: string }[]
  return { programs: [...new Set(us.map(u => u.program).filter(Boolean))], units: us.map(u => u.title) }
}

/** Nội dung đào tạo của các chương trình trong kế hoạch, theo thứ tự chương trình › môn › nội dung */
async function planContents(planId: string) {
  const { data: it } = await supabase.from('training_plan_items').select('program_id, seq, trainer, trainer_ids, units').eq('plan_id', planId).order('seq')
  const items = (it ?? []) as Item[]
  if (!items.length) return [] as (Unit & { trainer: string | null; trainer_ids: string[] })[]
  const { data: us } = await supabase.from('training_program_units').select('id, program_id, parent_id, kind, seq, title, hours, mode').in('program_id', items.map(i => i.program_id))
  const units = (us ?? []) as Unit[]
  const out: (Unit & { trainer: string | null; trainer_ids: string[] })[] = []
  for (const i of items) {
    const subs = units.filter(u => u.program_id === i.program_id && u.kind === 'subject').sort((a, b) => a.seq - b.seq)
    const pick = i.units ? new Set(i.units) : null   // kế hoạch chọn một phần nội dung (097)
    for (const s of subs) for (const u of units.filter(x => x.parent_id === s.id && (!pick || pick.has(x.id))).sort((a, b) => a.seq - b.seq)) out.push({ ...u, trainer: i.trainer, trainer_ids: i.trainer_ids ?? [] })
  }
  return out
}

// online: tab Lớp học ảo — chỉ buổi trực tuyến (link họp, bản ghi)
export function TrainingCalendarPage({ orgId, online = false }: { orgId: string; online?: boolean }) {
  const [plans, setPlans] = useState<Plan[] | null>(null)
  const [rows, setRows] = useState<Sess[]>([])
  const [att, setAtt] = useState<Att[]>([])
  // Nội dung và chương trình đào tạo của các buổi (để hiện tên chương trình trên lịch)
  const [uinfo, setUinfo] = useState<Map<string, { title: string; program: string }>>(new Map())
  const [can, setCan] = useState(false)
  const [rk, setRk] = useState(0)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  // Cây năm học → kế hoạch bên trái bảng / lịch (thay ô chọn kế hoạch)
  const [tsel, setTsel] = useGroupSel('training-sched-tree')
  // Dạng Lịch không có cây: lọc kế hoạch bằng ô chọn
  const [cplan, setCplan] = useState<string[]>([])
  // Hình thức: lọc buổi trực tuyến (lớp học ảo) hoặc trực tiếp
  const [onl, setOnl] = useState<Mode[]>(online ? ['online'] : [])
  const [fs, setFs] = useState<St | ''>('')
  const [look, setLook] = useState<'table' | 'cal'>(() => { try { return localStorage.getItem('kdi-tsched-look') === 'cal' ? 'cal' : 'table' } catch { return 'table' } })
  const pickLook = (k: 'table' | 'cal') => { setLook(k); try { localStorage.setItem('kdi-tsched-look', k) } catch { /* bỏ qua */ } }
  const [open, setOpen] = useState<{ kind: 'auto' } | { kind: 'new' } | { kind: 'sess'; id: string } | null>(null)
  const reload = () => setRk(k => k + 1)
  // Quản trị hệ thống: lịch của tất cả đơn vị trong một danh sách, sửa thẳng
  const all = useAllMode(), orgName = useOrgName()
  const ofl = useOrgFilter()
  useEffect(() => { supabase.rpc('training_can_write', { p_org: orgId }).then(({ data }) => setCan(!!data)) }, [orgId])
  useEffect(() => {
    (async () => {
      const pq = supabase.from('training_plans').select('id, org_id, plan_code, name, mode, pub_status, year_name')
      // Trường (13/12, PR E): thêm các đợt được giao cho trường (training_plan_orgs), không chỉ đợt trường tự lập
      const mine = all ? [] : (((await supabase.from('training_plan_orgs').select('plan_id').eq('org_id', orgId)).data ?? []) as { plan_id: string }[]).map(x => x.plan_id)
      const p = await (all ? pq : mine.length ? pq.or(`org_id.eq.${orgId},id.in.(${mine.join(',')})`) : pq.eq('org_id', orgId)).neq('pub_status', 'draft').order('plan_code', { ascending: false })
      if (p.error) { setMsg([errText(p.error.message), true]); setPlans([]); return }
      const ps = (p.data as Plan[]) ?? []
      const s = ps.length ? await supabase.from('training_sessions').select(SSEL).in('plan_id', ps.map(x => x.id)).order('starts_at') : { data: [] }
      const ss = (s.data as Sess[]) ?? []
      // Hiện lịch ngay khi có buổi; điểm danh và tên nội dung / chương trình nạp song song rồi bổ sung sau
      setPlans(ps); setRows(ss)
      const [a, u] = await Promise.all([
        Promise.all(chunks(ss.map(x => x.id), 150).map(c => supabase.from('training_attendance').select('session_id, teacher_id, present, excuse_status').in('session_id', c))),
        unitInfo([...new Set(ss.flatMap(unitsOf))])])
      setAtt(a.flatMap(r => (r.data as Att[]) ?? [])); setUinfo(u)
    })()
  }, [rk, orgId])

  const now = Date.now()
  const pl = (id: string) => plans?.find(p => p.id === id)
  // Ngày nghỉ của đơn vị đang xem (lọc theo đơn vị thì lấy đơn vị đó) — cảnh báo buổi rơi vào ngày nghỉ
  const hol = useHolidays(ofl.one || orgId)
  const holOf = (iso: string) => hol.holName(dayKey(new Date(iso)))
  const yOf = (s: Sess) => pl(s.plan_id)?.year_name ?? ''
  const pre = rows.filter(s => (!onl.length || onl.includes(s.mode)) && ofl.fit(pl(s.plan_id)?.org_id))
  const treeOpts = { desc: true, label1: (y: string) => y, none: 'Chưa có năm học', sort2: (id: string) => pl(id)?.plan_code ?? pl(id)?.name ?? id,
    label2: (id: string) => { const p = pl(id); return p ? <span title={[p.plan_code, p.name].filter(Boolean).join(' · ')}>{p.name}</span> : '—' } }
  // Dạng Bảng: cây năm học › đợt nằm trong DataTable, chạy theo bộ lọc của bảng (CLAUDE.md › 4)
  // Mục đã chọn trên cây không còn buổi nào (đổi bộ lọc) thì coi như Tất cả
  const tcur = tsel === 'all' || pre.some(s => inGroup(tsel, yOf(s), s.plan_id)) ? tsel : 'all'
  const plan = look === 'cal' ? (cplan.length === 1 ? cplan[0] : '') : tcur.startsWith('b:') ? tcur.split('|')[1] : ''
  const base = pre.filter(s => look === 'cal' ? !cplan.length || cplan.includes(s.plan_id) : inGroup(tcur, yOf(s), s.plan_id))
  const shown = base.filter(s => !fs || sessSt(s, now) === fs)
  const n = (k: St) => base.filter(s => sessSt(s, now) === k).length
  const pend = att.filter(a => a.excuse_status === 'pending' && base.some(s => s.id === a.session_id)).length
  const sinfo = sessInfoOf(uinfo)
  const info = (id: string) => { const a = att.filter(x => x.session_id === id); return { total: a.length, present: a.filter(x => x.present).length, pend: a.filter(x => x.excuse_status === 'pending').length } }

  if (open?.kind === 'auto') return <AutoSchedule plans={plans ?? []} initial={plan} onBack={() => setOpen(null)} onDone={m => { setOpen(null); setMsg([m, false]); reload() }} />
  if (open?.kind === 'new') return <SessionForm orgId={orgId} plans={plans ?? []} initial={plan} onBack={() => setOpen(null)} onDone={id => { reload(); setOpen({ kind: 'sess', id }) }} />
  if (open?.kind === 'sess') return <SessionDetail key={open.id} id={open.id} plan={pl(rows.find(s => s.id === open.id)?.plan_id ?? '')} can={can}
    onBack={() => { setOpen(null); reload() }} onMsg={m => { setMsg(m); setOpen(null); reload() }} />

  return <>
    <StatCards active={fs || null} onPick={k => setFs((k ?? '') as St | '')} items={[
      { k: 'upcoming', icon: 'clock', value: plans ? n('upcoming') : '…', label: 'Buổi sắp diễn ra', sub: `${base.length} buổi trong lịch` },
      { k: 'live', icon: 'dot', tone: n('live') ? 'warn' : 'good', value: n('live'), label: 'Đang diễn ra' },
      { k: 'toclose', icon: 'checkCircle', tone: n('toclose') ? 'warn' : 'good', value: n('toclose'), label: 'Chờ chốt điểm danh', sub: `${n('closed')} đã chốt` },
      { icon: 'alert', tone: pend ? 'warn' : 'good', value: pend, label: 'Xin vắng chờ duyệt' },
    ]} />
    {look === 'table' && <div className="distfilter">
      {([['', 'Tất cả', base.length], ...(Object.keys(ST) as St[]).map(k => [k, ST[k][0], n(k)])] as [St | '', string, number][]).map(([s, l, c]) =>
        <button key={l} type="button" className={'distfchip' + (fs === s ? ' on' : '')} aria-pressed={fs === s} onClick={() => setFs(s)}>{l} <b>{c}</b></button>)}
    </div>}
    {look === 'cal' && <div className="bar">
      <div className="tools">
        <MultiSelect value={cplan} onChange={setCplan} options={(plans ?? []).filter(p => ofl.fit(p.org_id)).map(p => [p.id, p.name] as [string, string])} placeholder="Đợt" ariaLabel="Đợt" compact />
        {ofl.node((plans ?? []).map(p => p.org_id), () => { setTsel('all'); setCplan([]) })}
        <MultiSelect value={onl} onChange={v => setOnl(v as Mode[])} options={[['online', 'Trực tuyến (lớp học ảo)'], ['offline', 'Trực tiếp']]} placeholder="Hình thức" ariaLabel="Hình thức" compact />
      </div>
      <div className="tools">
        <span className="segmented viewtoggle" role="group" aria-label="Kiểu xem">{([['table', 'Bảng'], ['cal', 'Lịch']] as const).map(([k, l]) =>
          <button key={k} type="button" className={look === k ? 'on' : ''} aria-pressed={look === k} onClick={() => pickLook(k)}>{l}</button>)}</span>
        {can && <>
        <button type="button" onClick={() => { setMsg(null); setOpen({ kind: 'new' }) }} disabled={!plans?.length}>Thêm buổi</button>
        <button type="button" className="primary" onClick={() => { setMsg(null); setOpen({ kind: 'auto' }) }} disabled={!plans?.length}>Xếp lịch từ đợt</button></>}</div>
    </div>}
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    {!plans ? <p className="sub">Đang tải…</p> : look === 'table' ? <DataTable id="training-sessions" fit noun="buổi" rows={pre.filter(s => !fs || sessSt(s, now) === fs)} rowKey={s => s.id}
      onRow={s => { setMsg(null); setOpen({ kind: 'sess', id: s.id }) }}
      tree={groupTable<Sess>(s => [yOf(s), s.plan_id], { sel: tsel, onSel: setTsel, label: 'Năm học › Đợt', unit: 'buổi học' }, treeOpts)}
      left={<>{ofl.node((plans ?? []).map(p => p.org_id), () => { setTsel('all'); setCplan([]) })}
        <MultiSelect value={onl} onChange={v => setOnl(v as Mode[])} options={[['online', 'Trực tuyến (lớp học ảo)'], ['offline', 'Trực tiếp']]} placeholder="Hình thức" ariaLabel="Hình thức" compact /></>}
      right={<><span className="segmented viewtoggle" role="group" aria-label="Kiểu xem">{([['table', 'Bảng'], ['cal', 'Lịch']] as const).map(([k, l]) =>
          <button key={k} type="button" className={look === k ? 'on' : ''} aria-pressed={look === k} onClick={() => pickLook(k)}>{l}</button>)}</span>
        {can && <>
        <button type="button" onClick={() => { setMsg(null); setOpen({ kind: 'new' }) }} disabled={!plans?.length}>Thêm buổi</button>
        <button type="button" className="primary" onClick={() => { setMsg(null); setOpen({ kind: 'auto' }) }} disabled={!plans?.length}>Xếp lịch từ đợt</button></>}</>}
      empty={rows.length ? 'Không có buổi nào khớp bộ lọc.' : plans.length ? 'Chưa có buổi nào.' : 'Chưa có đợt nào đã ban hành.'}
      cols={[
        { key: 'title', label: 'Buổi đào tạo', fixed: true, text: s => `${s.title} ${pl(s.plan_id)?.plan_code ?? ''} ${pl(s.plan_id)?.name ?? ''}`, cell: s => { const p = pl(s.plan_id)
          return <button type="button" className="namelink" title={[sinfo(s).programs.join('; '), all && orgName(p?.org_id), p?.plan_code, p?.name].filter(Boolean).join(' · ')} onClick={e => { e.stopPropagation(); setMsg(null); setOpen({ kind: 'sess', id: s.id }) }}>{s.title}</button> } },
        { key: 'plan', label: 'Đợt', text: s => pl(s.plan_id)?.name ?? '', cell: s => pl(s.plan_id)?.name ?? '—' },
        { key: 'time', label: 'Thời gian', text: s => dd(s.starts_at), cell: s => <span className={holOf(s.starts_at) ? 'holwarn' : undefined} title={holOf(s.starts_at) ? `Nghỉ: ${holOf(s.starts_at)}` : undefined}>{dd(s.starts_at)} {hm(s.starts_at)}–{hm(s.ends_at)}{holOf(s.starts_at) ? ' ⚠' : ''}</span> },
        { key: 'mode', label: 'Hình thức', text: s => MODE[s.mode], cell: s => s.mode === 'offline' ? <span title={s.location ?? undefined}>{MODE[s.mode]}</span>
          : !s.meeting_url ? <span className="warnline" title="Chưa có link họp">{MODE[s.mode]} ⚠</span> : <span title={s.recording_url ? 'Có bản ghi' : undefined}>{MODE[s.mode]}{s.recording_url ? ' ▶' : ''}</span> },
        { key: 'trainer', label: 'Giảng viên', text: s => s.trainer ?? '', cell: s => s.trainer || '—' },
        { key: 'att', label: 'Điểm danh', cell: s => { const i = info(s.id); return <>{i.total ? `${i.present}/${i.total} có mặt` : '—'}{i.pend > 0 && <> <Chip tone="warn">{i.pend} xin vắng</Chip></>}</> } },
        { key: 'st', label: 'Trạng thái', text: s => ST[sessSt(s, now)][0], cell: s => { const st = sessSt(s, now); return <Chip tone={ST[st][1]}>{ST[st][0]}</Chip> } },
      ] as Col<(typeof shown)[number]>[]} />
     : <SessCal rows={shown} hol={hol} status={{ value: fs, all: base.length, n, onPick: setFs }} info={sinfo} planName={id => { const p = pl(id); return p ? [p.plan_code, p.name].filter(Boolean).join(' · ') : '—' }} label={x => { const p = pl(x.plan_id); return [all && orgName(p?.org_id), MODE[x.mode], x.mode === 'offline' ? x.location : '', (i => i.total ? `${i.present}/${i.total} có mặt` : '')(info(x.id))].filter(Boolean).join(' · ') }}
      onOpen={id => { setMsg(null); setOpen({ kind: 'sess', id }) }} />}
  </>
}

// ===== Lịch đào tạo dạng lịch: tháng / tuần, cùng kiểu với lịch kế hoạch đào tạo =====
const TONE: Record<St, string> = { upcoming: '', live: 'live', toclose: 'draft', closed: 'off' }
export function SessCal({ rows, label, planName, onOpen, hol, info, status }: { rows: Sess[]; label: (s: Sess) => string; planName: (id: string) => string; onOpen: (id: string) => void; hol?: Holidays; info?: (s: Sess) => SessInfo
  /** Chú thích màu kiêm bộ lọc trạng thái: bấm một mục để chỉ xem buổi ở trạng thái đó (thay cho dãy nút lọc phía trên) */
  status?: { value: St | ''; all: number; n: (k: St) => number; onPick: (k: St | '') => void } }) {
  const prog = (s: Sess) => info?.(s).programs.join('; ') ?? ''
  // Nội dung chỉ ghi thêm khi buổi có nhiều nội dung hoặc tên buổi khác tên nội dung
  const conts = (s: Sess) => { const u = info?.(s).units ?? []; return u.length > 1 || (u.length === 1 && u[0] !== s.title) ? u : [] }
  // Thứ tự: giờ · trạng thái › kế hoạch › chương trình › nội dung › hình thức, đơn vị, điểm danh
  const plan = (s: Sess) => planName(s.plan_id)
  const tip = (s: Sess) => { const st = sessSt(s, now), hn = holD(new Date(s.starts_at)), p = prog(s), u = conts(s)
    return [`${hm(s.starts_at)}–${hm(s.ends_at)} · ${ST[st][0]}`, 'Kế hoạch: ' + plan(s), p && 'Chương trình: ' + p, 'Nội dung: ' + (u.length ? u.join('; ') : s.title),
      label(s), hn && '⚠ Ngày nghỉ: ' + hn].filter(Boolean).join('\n') }
  const sub2 = (s: Sess) => [plan(s), prog(s)].filter(Boolean).join(' › ')
  const popRef = useRef<HTMLDivElement>(null)
  const holD = (d: Date) => hol?.holName(dayKey(d)) ?? ''
  const [view, setView] = useState<'week' | 'month' | 'year'>('month')
  // Mở ở tháng hiện tại; tháng này trống thì nhảy tới buổi sắp tới gần nhất (hoặc buổi gần đây nhất)
  const [anchor, setAnchor] = useState(() => {
    const t = new Date(), m0 = new Date(t.getFullYear(), t.getMonth(), 1), m1 = new Date(t.getFullYear(), t.getMonth() + 1, 1)
    if (!rows.length || rows.some(s => +new Date(s.starts_at) >= +m0 && +new Date(s.starts_at) < +m1)) return t
    const next = rows.find(s => +new Date(s.starts_at) >= +m1) ?? rows[rows.length - 1]
    return new Date(next.starts_at)
  })
  const [pick, setPick] = useState<string | null>(null)
  const now = Date.now(), today = new Date()
  const on = (d: Date) => rows.filter(s => sameDay(new Date(s.starts_at), d))
  const shift = (k: number) => { setPick(null); const d = new Date(anchor); if (view === 'year') { d.setDate(1); d.setFullYear(d.getFullYear() + k) } else if (view === 'month') { d.setDate(1); d.setMonth(d.getMonth() + k) } else d.setDate(d.getDate() + 7 * k); setAnchor(d) }
  const wk = monday(anchor), week = Array.from({ length: 7 }, (_, k) => new Date(wk.getFullYear(), wk.getMonth(), wk.getDate() + k))
  const mStart = monday(new Date(anchor.getFullYear(), anchor.getMonth(), 1))
  const nWk = weeksOf(anchor)
  const month = Array.from({ length: nWk * 7 }, (_, k) => new Date(mStart.getFullYear(), mStart.getMonth(), mStart.getDate() + k))
  const days = view === 'week' ? week : month
  // Tháng: vừa một màn hình, số buổi mỗi ô theo chiều cao còn lại
  const fit = useFitMonth(view === 'month', nWk, 22, true), MAX = fit.max
  // Tuần / Năm: khối cuộn bên trong, cao vừa phần còn lại của màn hình (trang không phải cuộn)
  const fill = useFillRest(view !== 'month')
  // Năm: mỗi kế hoạch một hàng, mỗi buổi một vạch trên 12 tháng
  const y = anchor.getFullYear(), y0 = +new Date(y, 0, 1), yLen = +new Date(y + 1, 0, 1) - y0
  const inYear = rows.filter(s => new Date(s.starts_at).getFullYear() === y)
  const byPlan = [...inYear.reduce((m, s) => m.set(s.plan_id, [...(m.get(s.plan_id) ?? []), s]), new Map<string, Sess[]>())]
  const pct = (d: number) => (d - y0) / yLen * 100
  const inView = view === 'year' ? inYear.length : view === 'week' ? week.reduce((n, d) => n + on(d).length, 0) : rows.filter(s => { const d = new Date(s.starts_at); return d.getMonth() === anchor.getMonth() && d.getFullYear() === anchor.getFullYear() }).length
  const vn = (d: Date) => d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })
  const chip = (s: Sess) => { const st = sessSt(s, now), hn = holD(new Date(s.starts_at))
    return <button key={s.id} type="button" className={'tpcalev ' + TONE[st] + (hn ? ' onhol' : '')} title={tip(s)} onClick={() => onOpen(s.id)}>
      <b>{hm(s.starts_at)}</b> {hn ? '⚠ ' : ''}{s.title}<small className="tpcalprog">{sub2(s)}</small></button> }
  // Ô "+N buổi": bảng nổi liệt kê mọi buổi trong ngày, bấm để xem chi tiết. Bấm ra ngoài hoặc Esc để đóng.
  useEffect(() => {
    if (!pick) return
    const out = (e: MouseEvent) => { if (popRef.current && !popRef.current.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('.tpcalmore')) setPick(null) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setPick(null) }
    document.addEventListener('mousedown', out); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', out); document.removeEventListener('keydown', esc) }
  }, [pick])
  const pop = (d: Date, right: boolean) => <div ref={popRef} className={'tpcalpop' + (right ? ' right' : '')} role="dialog" aria-label={`Các buổi ngày ${d.toLocaleDateString('vi-VN')}`}>
    <div className="tpcalpoph"><b>{d.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit' })} · {on(d).length} buổi</b>
      <button type="button" aria-label="Đóng" onClick={() => setPick(null)}>×</button></div>
    <ul>{on(d).map(s => { const st = sessSt(s, now), p = prog(s), u = conts(s)
      return <li key={s.id}><button type="button" className={'tpcalpopev ' + TONE[st]} title={tip(s)} onClick={() => { setPick(null); onOpen(s.id) }}>
        <b>{hm(s.starts_at)}–{hm(s.ends_at)} · {s.title}</b>
        <small><span className="sub">Kế hoạch:</span> {plan(s)}</small>
        {p && <small className="tpcalprog"><span className="sub">Chương trình:</span> {p}</small>}
        {u.length > 0 && <small><span className="sub">Nội dung:</span> {u.join('; ')}</small>}
        <small>{[ST[st][0], label(s)].filter(Boolean).join(' · ')}</small></button></li> })}</ul>
  </div>

  return <section className="panel" style={{ display: 'grid', gap: 10 }}>
    <div className="bar" style={{ margin: 0 }}>
      <div className="tools">
        <button type="button" aria-label="Trước" onClick={() => shift(-1)}>‹</button>
        <b style={{ minWidth: 110, textAlign: 'center' }}>{view === 'year' ? `Năm ${y}` : view === 'month' ? `Tháng ${anchor.getMonth() + 1}/${y}` : `${vn(week[0])} – ${vn(week[6])}/${week[6].getFullYear()}`}</b>
        <button type="button" aria-label="Sau" onClick={() => shift(1)}>›</button>
        <button type="button" onClick={() => { setPick(null); setAnchor(new Date()) }}>Hôm nay</button>
        <div className="segmented" style={{ margin: 0 }}>{([['week', 'Tuần'], ['month', 'Tháng'], ['year', 'Năm']] as const).map(([k, l]) =>
          <button key={k} type="button" className={view === k ? 'on' : ''} aria-pressed={view === k} onClick={() => { setPick(null); setView(k) }}>{l}</button>)}</div>
      </div>
      {status ? <div className="tplegf" role="group" aria-label="Lọc theo trạng thái">
        {([['', 'Tất cả', status.all], ...(Object.keys(ST) as St[]).map(k => [k, ST[k][0], status.n(k)])] as [St | '', string, number][]).map(([k, l, c]) =>
          <button key={l} type="button" className={'tplegb' + (status.value === k ? ' on' : '')} aria-pressed={status.value === k} onClick={() => { setPick(null); status.onPick(k) }}>
            {k !== '' && <i className={TONE[k as St]} />}{l} <b>{c}</b></button>)}
        <small className="sub">· {inView} buổi trong {({ week: 'tuần', month: 'tháng', year: 'năm' })[view]}</small></div>
      : <small className="sub tpcallegend"><i /> Sắp diễn ra <i className="live" /> Đang diễn ra <i className="draft" /> Chờ chốt <i className="off" /> Đã chốt
        · {inView} buổi trong {({ week: 'tuần', month: 'tháng', year: 'năm' })[view]}</small>}
    </div>
    {view !== 'month' ? <div ref={fill.ref} style={fill.style} className="tpfill">{view === 'year' ? <div className="tpgantt">
      <div className="tpganttrow head"><span />
        <div className="tpgantttrack">{Array.from({ length: 12 }, (_, m) => <span key={m}>Th{m + 1}</span>)}</div></div>
      {byPlan.map(([pid, ss]) => <div key={pid} className="tpganttrow">
        <span className="namelink" title={planName(pid)}>{planName(pid)}<small className="sub">{ss.length} buổi</small></span>
        <div className="tpgantttrack">{Array.from({ length: 12 }, (_, m) => <span key={m} />)}
          {today.getFullYear() === y && <i className="now" style={{ left: `${pct(+today)}%` }} aria-hidden="true" />}
          {ss.map(s => <button key={s.id} type="button" className={'tpganttbar tick ' + TONE[sessSt(s, now)]} style={{ left: `${pct(+new Date(s.starts_at))}%` }}
            title={`${s.title}\n${dd(s.starts_at)} ${hm(s.starts_at)}–${hm(s.ends_at)}`} aria-label={`${s.title}, ${dd(s.starts_at)}`} onClick={() => onOpen(s.id)} />)}
        </div>
      </div>)}
      {!byPlan.length && <p className="sub" style={{ margin: 8 }}>Không có buổi nào trong năm {y}.</p>}
    </div> : <TimeGrid days={week} label="Lịch đào tạo theo giờ trong tuần" dayNote={d => holD(d) || undefined}
      events={week.flatMap(on).map(s => ({ id: s.id, start: new Date(s.starts_at), end: new Date(s.ends_at), title: (holD(new Date(s.starts_at)) ? '⚠ ' : '') + s.title, prog: sub2(s), sub: label(s), cls: TONE[sessSt(s, now)],
        tip: tip(s), onClick: () => onOpen(s.id) }))} />}</div>
    : <div ref={view === 'month' ? fit.ref : undefined} style={view === 'month' ? fit.style : undefined} className={'tscal tpcal ' + view + (view === 'month' ? ' gcal' : '') + (view === 'month' && fit.style ? ' fit' : '')}>
      {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(d => <div key={d} className="tscalh">{d}</div>)}
      {days.map((d, di) => { const ss = on(d), k = ymd(d), cut = view === 'month' && ss.length > MAX, hn = holD(d)
        return <div key={k} className={'tscald' + (view === 'month' && d.getMonth() !== anchor.getMonth() ? ' out' : '') + (sameDay(d, today) ? ' today' : '') + (pick === k ? ' pick' : '') + (hn ? ' hol' : '')} title={hn ? 'Ngày nghỉ: ' + hn : undefined}>
          <small>{d.getDate()}{hn && <em className="tscalhol"> · {hn}</em>}</small>
          {(cut ? ss.slice(0, MAX - 1) : ss).map(chip)}
          {cut && <button type="button" className="tpcalmore" aria-expanded={pick === k} onClick={() => setPick(pick === k ? null : k)}>+{ss.length - MAX + 1} buổi</button>}
          {pick === k && pop(d, di % 7 >= 4)}
        </div> })}
    </div>}
    {!rows.length && <p className="sub" style={{ margin: 0 }}>Không có buổi nào khớp bộ lọc.</p>}
  </section>
}

// ===== Xếp lịch tự động =====
function AutoSchedule({ plans, initial, onBack, onDone }: { plans: Plan[]; initial: string; onBack: () => void; onDone: (m: string) => void }) {
  const [plan, setPlan] = useState(initial || plans.find(p => p.pub_status === 'published')?.id || '')
  const [start, setStart] = useState(() => { const d = new Date(); d.setDate(d.getDate() + 7); return ymd(d) })
  const [time, setTime] = useState('08:00')
  const [perDay, setPerDay] = useState(4)
  const [skip, setSkip] = useState(true)
  const [units, setUnits] = useState<(Unit & { trainer: string | null; trainer_ids: string[] })[] | null>(null)
  const [done, setDone] = useState<Set<string>>(new Set())
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!plan) return
    setUnits(null)
    Promise.all([planContents(plan), supabase.from('training_sessions').select('unit_id, unit_ids').eq('plan_id', plan)]).then(([u, s]) => {
      setUnits(u); setDone(new Set(((s.data ?? []) as { unit_id: string | null; unit_ids?: string[] | null }[]).flatMap(unitsOf)))
    })
  }, [plan])
  const todo = (units ?? []).filter(u => !done.has(u.id))
  const hol = useHolidays(plans.find(x => x.id === plan)?.org_id)
  // Xem trước giống cách hàm trong CSDL xếp: gom theo số giờ mỗi ngày, bỏ qua thứ Bảy, Chủ nhật nếu chọn
  const preview = useMemo(() => {
    const out: { u: Unit; day: Date; from: string; to: string }[] = []
    if (!start) return out
    let d = new Date(start + 'T00:00'), used = 0
    const [hh, mm] = time.split(':').map(Number)
    const fmt = (h: number) => { const t = hh * 60 + mm + Math.round(h * 60); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}` }
    for (const u of todo) {
      const h = Math.min(Math.max(Number(u.hours) || 0, 0.5), 12)
      if (used > 0 && used + h > perDay) { d = new Date(d); d.setDate(d.getDate() + 1); used = 0 }
      while (skip && (d.getDay() === 0 || d.getDay() === 6)) { d = new Date(d); d.setDate(d.getDate() + 1) }
      out.push({ u, day: d, from: fmt(used), to: fmt(used + h) }); used += h
    }
    return out
  }, [todo.length, units, start, time, perDay, skip])
  async function go() {
    setBusy(true); setErr('')
    const { data, error } = await supabase.rpc('training_plan_schedule', { p_plan: plan, p_start: start, p_time: time, p_hours_per_day: perDay, p_skip_weekend: skip })
    setBusy(false)
    if (error) return setErr(errText(error.message))
    onDone(`Đã xếp ${data} buổi đào tạo. Mở từng buổi để thêm địa điểm, link họp và gửi nhắc lịch.`)
  }
  const p = plans.find(x => x.id === plan)
  const onHol = preview.filter(x => hol.holName(dayKey(x.day)))
  return <ElView back="Lịch đào tạo" onBack={onBack} title="Xếp lịch từ kế hoạch" sub="Mỗi nội dung đào tạo thành một buổi, theo thứ tự chương trình › môn › nội dung. Nội dung đã có buổi thì bỏ qua."
    actions={<button type="button" className="primary" disabled={busy || !todo.length || !start} onClick={go}>Xếp {todo.length || ''} buổi</button>}>
    <section className="panel" style={{ display: 'grid', gap: 12 }}>
      <div className="formgrid">
        <label className="field" style={{ gridColumn: '1/-1' }}><span>Kế hoạch đào tạo</span><select value={plan} onChange={e => setPlan(e.target.value)}>
          {plans.filter(x => x.pub_status === 'published').map(x => <option key={x.id} value={x.id}>{x.plan_code} · {x.name}</option>)}</select></label>
        <label className="field"><span>Ngày bắt đầu</span><input type="date" value={start} onChange={e => setStart(e.target.value)} /></label>
        <label className="field"><span>Giờ bắt đầu mỗi ngày</span><input type="time" value={time} onChange={e => setTime(e.target.value)} /></label>
        <label className="field"><span>Số giờ tối đa mỗi ngày</span><input type="number" min={1} max={12} step={0.5} value={perDay} onChange={e => setPerDay(Math.min(12, Math.max(1, Number(e.target.value) || 1)))} /></label>
        <label className="field"><span>Ngày nghỉ</span><select value={skip ? 'y' : 'n'} onChange={e => setSkip(e.target.value === 'y')}><option value="y">Bỏ qua thứ Bảy, Chủ nhật</option><option value="n">Xếp cả cuối tuần</option></select></label>
      </div>
      {err && <p className="msg">{err}</p>}
    </section>
    <section className="panel" style={{ display: 'grid', gap: 12 }}>
      {onHol.length > 0 && <p className="warnline" style={{ margin: 0 }}>⚠ {onHol.length} buổi rơi vào ngày nghỉ: {[...new Set(onHol.map(x => `${x.day.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })} (${hol.holName(dayKey(x.day))})`))].join('; ')}. Đổi ngày bắt đầu hoặc sửa ngày từng buổi sau khi xếp.</p>}
      <div className="bar" style={{ margin: 0 }}><h3 style={{ margin: 0 }}>Xem trước</h3><small className="sub">{p?.plan_code} · {todo.length} buổi mới · {done.size} nội dung đã có buổi</small></div>
      {!units ? <p className="sub">Đang tải…</p> : <DataTable id="sched-preview" simple noTools fitCols className="ttwrap" rows={preview} rowKey={x => x.u.id}
        empty={units.length ? 'Tất cả nội dung đã có buổi.' : 'Kế hoạch chưa có nội dung đào tạo (kế hoạch cũ hoặc chưa chọn chương trình). Dùng "Thêm buổi".'}
        cols={[
          { key: 'k', label: '#', num: true, text: x => String(preview.indexOf(x) + 1), cell: x => preview.indexOf(x) + 1 },
          { key: 'u', label: 'Nội dung đào tạo', fixed: true, text: x => x.u.title, cell: x => <>{x.u.title} <small className="sub">· {num(Number(x.u.hours))} giờ</small></> },
          { key: 'd', label: 'Ngày', text: x => dayKey(x.day), cell: x => <>{x.day.toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit' })}{hol.holName(dayKey(x.day)) && <small className="holwarn"> · Nghỉ: {hol.holName(dayKey(x.day))}</small>}</> },
          { key: 'h', label: 'Giờ', text: x => x.from, cell: x => `${x.from}–${x.to}` },
          { key: 'm', label: 'Hình thức', text: x => x.u.mode ?? '', cell: x => x.u.mode ? MODE[x.u.mode] : p?.mode === 'online' ? 'Trực tuyến' : 'Trực tiếp' },
          { key: 't', label: 'Giảng viên', text: x => (x.u as Unit & { trainer: string | null }).trainer ?? '', cell: x => (x.u as Unit & { trainer: string | null }).trainer || '—' },
        ]} />}
    </section>
  </ElView>
}

// ===== Thông tin buổi (thêm / sửa) =====
type Info = { plan_id: string; unit_ids: string[]; title: string; starts_at: string; ends_at: string; mode: Mode; location: string; meeting_url: string; trainer: string; trainer_ids: string[]; assistant_ids: string[]; note: string; recording_url: string; checkin_before: number; checkin_after: number }
const fromSess = (s: Sess): Info => ({ plan_id: s.plan_id, unit_ids: unitsOf(s), title: s.title, starts_at: toLocal(s.starts_at), ends_at: toLocal(s.ends_at), mode: s.mode,
  location: s.location ?? '', meeting_url: s.meeting_url ?? '', trainer: s.trainer ?? '', trainer_ids: s.trainer_ids ?? [], assistant_ids: s.assistant_ids ?? [], note: s.note ?? '', recording_url: s.recording_url ?? '', checkin_before: s.checkin_before ?? 30, checkin_after: s.checkin_after ?? 30 })
const toRow = (f: Info) => ({ plan_id: f.plan_id, unit_ids: f.unit_ids, title: f.title.trim(), starts_at: new Date(f.starts_at).toISOString(), ends_at: new Date(f.ends_at).toISOString(),
  mode: f.mode, location: f.location.trim() || null, meeting_url: f.meeting_url.trim() || null, trainer_ids: f.trainer_ids, trainer: f.trainer_ids.length ? null : f.trainer.trim() || null, assistant_ids: f.assistant_ids, note: f.note.trim() || null, recording_url: f.recording_url.trim() || null,
  checkin_before: f.checkin_before, checkin_after: f.checkin_after })
const badInfo = (f: Info) => !f.plan_id || !f.title.trim() || !f.starts_at || !f.ends_at ? 'Nhập kế hoạch, tên buổi, giờ bắt đầu và kết thúc.'
  : f.ends_at <= f.starts_at ? 'Giờ kết thúc phải sau giờ bắt đầu.' : f.meeting_url.trim() && !/^https?:\/\//i.test(f.meeting_url.trim()) ? 'Link họp phải bắt đầu bằng http:// hoặc https://'
  : f.recording_url.trim() && !/^https?:\/\//i.test(f.recording_url.trim()) ? 'Link bản ghi phải bắt đầu bằng http:// hoặc https://' : ''

function InfoFields({ f, set, plans, lockPlan }: { f: Info; set: (f: Info) => void; plans: Plan[]; lockPlan?: boolean }) {
  const [units, setUnits] = useState<(Unit & { trainer: string | null; trainer_ids: string[] })[]>([])
  useEffect(() => { if (f.plan_id) planContents(f.plan_id).then(setUnits); else setUnits([]) }, [f.plan_id])
  const orgOf = plans.find(p => p.id === f.plan_id)?.org_id
  const hol = useHolidays(orgOf)
  const hn = f.starts_at ? hol.holName(f.starts_at.slice(0, 10)) : ''
  return <div className="formgrid">
    <label className="field" style={{ gridColumn: '1/-1' }}><span>Kế hoạch đào tạo *</span><select value={f.plan_id} disabled={lockPlan} onChange={e => set({ ...f, plan_id: e.target.value, unit_ids: [] })}>
      <option value="">— Chọn kế hoạch —</option>{plans.filter(p => p.pub_status === 'published' || p.id === f.plan_id).map(p => <option key={p.id} value={p.id}>{p.plan_code} · {p.name}</option>)}</select></label>
    <div className="field" style={{ gridColumn: '1/-1' }}><span>Nội dung đào tạo của buổi (chọn được nhiều nội dung, điểm danh chung một lần)</span>
      <MultiSelect value={f.unit_ids} ariaLabel="Nội dung đào tạo của buổi" placeholder={f.plan_id ? 'Chọn nội dung…' : 'Chọn kế hoạch trước'} disabled={!f.plan_id}
        empty="Kế hoạch chưa có nội dung đào tạo" options={units.map(u => ({ value: u.id, label: `${u.title} (${num(Number(u.hours))} giờ)` }))}
        onChange={ids => {
          const pick = units.filter(u => ids.includes(u.id)), first = pick[0]
          const auto = (xs: string[]) => units.filter(u => xs.includes(u.id)).map(u => u.title).join('; ').slice(0, 200)
          const title = !f.title.trim() || f.title === auto(f.unit_ids) ? auto(ids) : f.title
          set({ ...f, unit_ids: ids, title, mode: first?.mode ?? f.mode, ...(f.trainer_ids.length || f.trainer || !first ? {} : { trainer_ids: first.trainer_ids ?? [], trainer: first.trainer_ids?.length ? '' : first.trainer ?? '' }) })
        }} />
      {f.unit_ids.length > 1 && <small className="sub">{f.unit_ids.length} nội dung · {num(units.filter(u => f.unit_ids.includes(u.id)).reduce((a, u) => a + Number(u.hours || 0), 0))} giờ. Nhà giáo học ít nhất một nội dung của buổi thì có tên trong danh sách điểm danh.</small>}</div>
    <label className="field" style={{ gridColumn: '1/-1' }}><span>Tên buổi *</span><input maxLength={200} value={f.title} onChange={e => set({ ...f, title: e.target.value })} /></label>
    <label className="field"><span>Bắt đầu *</span><input type="datetime-local" value={f.starts_at} onChange={e => set({ ...f, starts_at: e.target.value })} /></label>
    <label className="field"><span>Kết thúc *</span><input type="datetime-local" value={f.ends_at} onChange={e => set({ ...f, ends_at: e.target.value })} /></label>
    <label className="field"><span>Hình thức</span><select value={f.mode} onChange={e => set({ ...f, mode: e.target.value as Mode })}><option value="offline">Trực tiếp</option><option value="online">Trực tuyến</option></select></label>
    {hn && <p className="warnline" style={{ gridColumn: '1/-1', margin: 0 }}>⚠ Ngày học rơi vào ngày nghỉ: {hn}. Kiểm tra lại ngày nếu không cố ý xếp buổi vào ngày này.</p>}
    <div className="field" style={{ gridColumn: '1/-1' }}><span>Giảng viên (chọn được nhiều người)</span>
      {orgOf ? <TrainerPick orgId={orgOf} value={f.trainer_ids} onChange={ids => set({ ...f, trainer_ids: ids, trainer: '' })} /> : <small className="sub">Chọn kế hoạch trước.</small>}
      {!f.trainer_ids.length && f.trainer && <small className="sub">Đang ghi tay: {f.trainer}</small>}</div>
    <div className="field" style={{ gridColumn: '1/-1' }}><span>Trợ giảng</span>
      {orgOf ? <TrainerPick orgId={orgOf} value={f.assistant_ids} ariaLabel="Trợ giảng" placeholder="Chọn trợ giảng…" onChange={ids => set({ ...f, assistant_ids: ids })} /> : <small className="sub">Chọn kế hoạch trước.</small>}</div>
    <div className="field" style={{ gridColumn: '1/-1' }}><span>Khung giờ điểm danh</span>
      <div className="tools" style={{ flexWrap: 'wrap' }}>
        <select aria-label="Mở điểm danh" value={f.checkin_before} onChange={e => set({ ...f, checkin_before: Number(e.target.value) })}>
          {CK_BEFORE.map(m => <option key={m} value={m}>Mở {m ? `${mins(m)} trước giờ học` : 'đúng giờ bắt đầu'}</option>)}</select>
        <select aria-label="Đóng điểm danh" value={f.checkin_after} onChange={e => set({ ...f, checkin_after: Number(e.target.value) })}>
          {CK_AFTER.map(m => <option key={m} value={m}>Đóng {m ? `${mins(m)} sau khi kết thúc` : 'khi buổi học kết thúc'}</option>)}</select></div>
      <small className="sub">Nhà giáo tự điểm danh được trước, trong và sau giờ học trong khung này, cho tới khi chốt điểm danh. Danh sách ghi rõ ai điểm danh trước giờ, trong giờ hay sau giờ.</small></div>
    {f.mode === 'offline' ? <label className="field" style={{ gridColumn: '1/-1' }}><span>Địa điểm</span><input maxLength={300} value={f.location} onChange={e => set({ ...f, location: e.target.value })} placeholder="VD: Phòng STEM, THCS Phố Hiến" /></label>
      : <label className="field" style={{ gridColumn: '1/-1' }}><span>Link phòng họp</span><input type="url" maxLength={500} value={f.meeting_url} onChange={e => set({ ...f, meeting_url: e.target.value })} placeholder="https://meet…" /></label>}
    {f.mode === 'online' && <label className="field" style={{ gridColumn: '1/-1' }}><span>Link bản ghi (sau buổi học)</span><input type="url" maxLength={1000} value={f.recording_url} onChange={e => set({ ...f, recording_url: e.target.value })} placeholder="https://… (video ghi lại buổi học)" /></label>}
    <label className="field" style={{ gridColumn: '1/-1' }}><span>Ghi chú</span><textarea rows={2} maxLength={1000} value={f.note} onChange={e => set({ ...f, note: e.target.value })} /></label>
  </div>
}

function SessionForm({ orgId, plans, initial, onBack, onDone }: { orgId: string; plans: Plan[]; initial: string; onBack: () => void; onDone: (id: string) => void }) {
  const d = new Date(); d.setDate(d.getDate() + 7); d.setHours(8, 0, 0, 0)
  const e = new Date(d); e.setHours(11)
  const [f, setF] = useState<Info>({ plan_id: initial && plans.some(p => p.id === initial && p.pub_status === 'published') ? initial : '', unit_ids: [], title: '', starts_at: toLocal(d.toISOString()), ends_at: toLocal(e.toISOString()),
    mode: 'offline', location: '', meeting_url: '', trainer: '', trainer_ids: [], assistant_ids: [], note: '', recording_url: '', checkin_before: 30, checkin_after: 30 })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function save() {
    const b = badInfo(f); if (b) return setErr(b)
    setBusy(true); setErr('')
    const { data, error } = await supabase.from('training_sessions').insert({ ...toRow(f), org_id: plans.find(p => p.id === f.plan_id)?.org_id ?? orgId }).select('id').single()
    setBusy(false)
    if (error) return setErr(errText(error.message))
    onDone((data as { id: string }).id)
  }
  return <ElView back="Lịch đào tạo" onBack={onBack} title="Thêm buổi đào tạo" sub="Nhà giáo đã ghi danh vào kế hoạch tự có tên trong danh sách điểm danh của buổi."
    actions={<button type="button" className="primary" disabled={busy} onClick={save}>Lưu buổi</button>}>
    <section className="panel" style={{ display: 'grid', gap: 12 }}>
      <InfoFields f={f} set={setF} plans={plans} />
      {err && <p className="msg">{err}</p>}
    </section>
  </ElView>
}

// ===== Chi tiết buổi: mã điểm danh, thông tin, danh sách điểm danh =====
// ===== Nội dung đào tạo của buổi: chương trình, môn › nội dung, chi tiết nội dung và bài giảng xem ngay tại đây =====
type CUnit = { id: string; program_id: string; parent_id: string | null; title: string; hours: number; mode: Mode | null; has_test: boolean; detail: Detail | null }
type CProg = { id: string; code: string | null; title: string; version_no: number; status: string; builder: string | null; pass_score: number | null }
type CLesson = { id: string; org_id: string; title: string; status: string; author: string | null; updated_at: string }
const LST: Record<string, [string, string]> = { draft: ['Nháp', 'warn'], published: ['Đã ban hành', 'good'], inactive: ['Ngừng dùng', 'off'] }
function SessionContent({ unitId, can, onOpen, label = 'Nội dung đào tạo' }: { unitId: string | null; label?: string; can: boolean; onOpen: (v: { lesson: string; org: string } | { detail: CUnit; crumb: string }) => void }) {
  const [d, setD] = useState<{ u: CUnit; subj: string | null; prog: CProg | null; lessons: CLesson[] } | null | 'none'>(null)
  useEffect(() => {
    if (!unitId) { setD('none'); return }
    (async () => {
      const { data: u } = await supabase.from('training_program_units').select('id, program_id, parent_id, title, hours, mode, has_test, detail').eq('id', unitId).maybeSingle()
      if (!u) return setD('none')
      const cu = u as CUnit
      const [sj, pg, ls] = await Promise.all([
        cu.parent_id ? supabase.from('training_program_units').select('title').eq('id', cu.parent_id).maybeSingle() : Promise.resolve({ data: null }),
        supabase.from('training_programs').select('id, code, title, version_no, status, builder, pass_score').eq('id', cu.program_id).maybeSingle(),
        supabase.from('training_lessons').select('id, org_id, title, status, author, updated_at').eq('unit_id', unitId).order('updated_at', { ascending: false }),
      ])
      setD({ u: cu, subj: (sj.data as { title: string } | null)?.title ?? null, prog: (pg.data as CProg | null) ?? null,
        lessons: ((ls.data as CLesson[]) ?? []).filter(l => can || l.status === 'published') })
    })()
  }, [unitId])
  return <section className="panel sesscontent" style={{ display: 'grid', gap: 10 }}>
    <h3 style={{ margin: 0 }}>{label}</h3>
    {d === null ? <p className="sub" style={{ margin: 0 }}>Đang tải…</p>
      : d === 'none' ? <p className="sub" style={{ margin: 0 }}>Buổi chưa gắn nội dung trong chương trình đào tạo.{can ? ' Bấm Sửa ở Thông tin buổi để chọn nội dung.' : ''}</p>
      : <>
        <dl className="tpkv">
          <dt>Chương trình</dt><dd>{d.prog ? <><b>{[d.prog.code, d.prog.title].filter(Boolean).join(' · ')}</b> <small className="sub">v{d.prog.version_no}{d.prog.builder ? ` · XD: ${d.prog.builder}` : ''}</small></> : '—'}</dd>
          <dt>Nội dung</dt><dd>{d.subj ? `${d.subj} › ` : ''}<b>{d.u.title}</b></dd>
          <dt>Thời lượng</dt><dd>{String(Number(d.u.hours)).replace('.', ',')} giờ{d.u.mode ? ` · ${MODE[d.u.mode]}` : ''}{d.u.has_test ? ' · có bài test' : ''}</dd>
        </dl>
        <div className="tools" style={{ flexWrap: 'wrap' }}>
          <button type="button" onClick={() => onOpen({ detail: d.u, crumb: [d.prog?.title, d.subj].filter(Boolean).join(' › ') })}>
            Xem chi tiết nội dung{detailCount(d.u.detail) ? ` (${detailCount(d.u.detail)})` : ''}</button>
        </div>
        <div>
          <b style={{ fontSize: 'calc(14px * var(--fz,1))' }}>Bài giảng ({d.lessons.length})</b>
          {d.lessons.length ? <ul className="sesslessons">{d.lessons.map(l => <li key={l.id}>
            <span>{l.title}{l.author && <small className="sub"> · {l.author}</small>} {can && <Chip tone={LST[l.status]?.[1]}>{LST[l.status]?.[0] ?? l.status}</Chip>}</span>
            <button type="button" className="primary" onClick={() => onOpen({ lesson: l.id, org: l.org_id })}>Xem bài giảng</button></li>)}</ul>
            : <p className="sub" style={{ margin: '4px 0 0' }}>Nội dung này chưa có bài giảng{can ? ' đã soạn. Soạn ở Học liệu đào tạo › Bài giảng, chọn đúng chương trình và nội dung.' : ' đã ban hành.'}</p>}
        </div>
      </>}
  </section>
}

export function SessionDetail({ id, plan, can, onBack, onMsg }: { id: string; plan: Plan | undefined; can: boolean; onBack: () => void; onMsg: (m: [string, boolean]) => void }) {
  const [s, setS] = useState<Sess | null>(null)
  const [rows, setRows] = useState<Att[]>([])
  const [code, setCode] = useState<string | null>(null)
  const [qr, setQr] = useState('')
  const [conf, setConf] = useState<Map<string, string[]>>(new Map())
  const [f, setF] = useState<Info | null>(null)
  const [edit, setEdit] = useState(false)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [plans, setPlans] = useState<Plan[]>([])
  const [show, setShow] = useState(false)
  const [view, setView] = useState<{ lesson: string; org: string } | { detail: CUnit; crumb: string } | null>(null)
  const tp = useTrainingPrograms()
  async function load() {
    const [a, b, c] = await Promise.all([
      supabase.from('training_sessions').select(SSEL).eq('id', id).single(),
      supabase.from('training_attendance').select('session_id, teacher_id, present, excuse_status, excuse_reason, checked_in_at, method, teachers(full_name, subject, organizations(name))').eq('session_id', id),
      supabase.from('training_session_codes').select('code').eq('session_id', id).maybeSingle(),
    ])
    if (a.error || !a.data) return setMsg([errText(a.error?.message ?? 'Không tìm thấy buổi đào tạo.'), true])
    const x = a.data as Sess
    setS(x); setF(fromSess(x)); setRows((b.data as unknown as Att[]) ?? [])
    const k = (c.data as { code: string } | null)?.code ?? null
    setCode(k); setQr(k ? await QRCode.toDataURL(checkinUrl(k), { margin: 1, width: 480, errorCorrectionLevel: 'M' }) : '')
    const { data: cf } = await supabase.rpc('training_plan_conflicts', { p_plan: x.plan_id })
    const m = new Map<string, string[]>()
    for (const r of ((cf ?? []) as { session_id: string; teacher_id: string; detail: string }[]).filter(r => r.session_id === id)) m.set(r.teacher_id, [...(m.get(r.teacher_id) ?? []), r.detail])
    setConf(m)
    if (plan) setPlans([plan])
  }
  useEffect(() => { load() }, [id])
  if (!s || !f) return <ElView back="Lịch đào tạo" onBack={onBack} title="Đang tải…">{msg && <p className="msg">{msg[0]}</p>}</ElView>
  if (view) return <Suspense fallback={<p className="sub">Đang tải…</p>}>{'lesson' in view
    ? <LessonPage key={view.lesson} orgId={view.org} id={view.lesson} store="training" unitOf={tp.unitOf} programs={tp.progs} subjectsOf={tp.subjectsOf} code=""
        backLabel={`← Buổi ${s.title}`} onBack={() => setView(null)} onChanged={() => undefined} />
    : <ContentDetail backLabel={`Buổi ${s.title}`} title={view.detail.title} crumb={view.crumb} hours={Number(view.detail.hours)} detail={view.detail.detail ?? {}} editable={false} hasTest={view.detail.has_test}
        notice={<span className="sub">Xem từ buổi {s.title}. Sửa nội dung ở Chương trình đào tạo.</span>} onBack={() => setView(null)} onSave={async () => false} />}</Suspense>

  const st = sessSt(s), closed = !!s.closed_at
  const run = async (q: PromiseLike<{ data?: unknown; error: { message: string } | null }>, ok?: string | ((d: unknown) => string)) => {
    const { data, error } = await q
    if (error) setMsg([errText(error.message), true]); else if (ok) setMsg([typeof ok === 'string' ? ok : ok(data), false])
    await load()
    return !error
  }
  async function saveInfo() {
    const b = badInfo(f!); if (b) return setMsg([b, true])
    if (await run(supabase.from('training_sessions').update(toRow(f!)).eq('id', id), 'Đã lưu thông tin buổi.')) setEdit(false)
  }
  async function del() {
    if (!confirm(`Xoá buổi "${s!.title}"? Điểm danh của buổi cũng bị xoá.`)) return
    const { error } = await supabase.from('training_sessions').delete().eq('id', id)
    if (error) return setMsg([errText(error.message), true])
    onMsg(['Đã xoá buổi đào tạo.', false])
  }
  const mark = (a: Att, v: string) => run(supabase.rpc('training_attendance_mark', { p_session: id, p_teacher: a.teacher_id, p_present: v === '' ? null : v === '1' }))
  const review = (a: Att, ok: boolean) => run(supabase.rpc('training_excuse_review', { p_session: id, p_teacher: a.teacher_id, p_approve: ok }), ok ? 'Đã duyệt xin vắng.' : 'Đã từ chối xin vắng.')
  const sorted = [...rows].sort((a, b) => (a.excuse_status === 'pending' ? 0 : 1) - (b.excuse_status === 'pending' ? 0 : 1) || (a.teachers?.full_name ?? '').localeCompare(b.teachers?.full_name ?? '', 'vi'))
  const present = rows.filter(a => a.present).length, absent = rows.filter(a => a.present === false).length, pend = rows.filter(a => a.excuse_status === 'pending').length
  const how = (a: Att) => a.method === 'code' ? 'nhập mã' : a.method === 'self' ? 'tự điểm danh' : a.method === 'manual' ? 'quản lý ghi' : ''

  return <ElView back="Lịch đào tạo" onBack={onBack} title={s.title}
    sub={<>{plan?.plan_code} · {dd(s.starts_at)} {hm(s.starts_at)}–{hm(s.ends_at)} · {MODE[s.mode]} · <Chip tone={ST[st][1]}>{ST[st][0]}</Chip></>}
    actions={can && <>
      {!closed && st !== 'upcoming' && <button type="button" className="primary" onClick={() => confirm(`Chốt điểm danh? ${rows.filter(a => a.present == null).length} nhà giáo chưa ghi sẽ tính vắng.`)
        && run(supabase.rpc('training_session_close', { p_session: id, p_close: true }), 'Đã chốt điểm danh.')}>Chốt điểm danh</button>}
      {closed && <button type="button" onClick={() => run(supabase.rpc('training_session_close', { p_session: id, p_close: false }), 'Đã mở lại điểm danh.')}>Mở lại điểm danh</button>}
      {!closed && st !== 'toclose' && <button type="button" onClick={() => run(supabase.rpc('training_session_remind', { p_session: id }), d => Number(d) ? `Đã gửi nhắc lịch cho ${d} nhà giáo.` : 'Vừa gửi nhắc lịch, hoặc chưa nhà giáo nào có tài khoản.')}>Gửi nhắc lịch</button>}
      <ActionBar items={[{ key: 'del', label: 'Xoá buổi', icon: 'trash', kind: 'danger', onClick: del }]} />
    </>}>
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    {conf.size > 0 && <p className="warnline">{conf.size} nhà giáo bị trùng lịch (xem cột Ghi chú).</p>}

    <div className="tsgrid">
      {can && s.mode === 'offline' && code && <section className="panel tscode">
        <h3 style={{ margin: 0 }}>Mã điểm danh</h3>
        <b className="tscodenum">{code}</b>
        {qr && <img src={qr} alt={`QR mã điểm danh ${code}`} width={150} height={150} />}
        <button type="button" className="primary" onClick={() => setShow(true)}>Trình chiếu QR điểm danh</button>
        <small className="sub">Chiếu QR lên màn hình: nhà giáo mở camera điện thoại quét mã, đăng nhập (nếu chưa) là điểm danh xong, không cần gọi tên. Hoặc nhập mã 6 số ở Lịch đào tạo. Mở {ckWindow(s.checkin_before, s.checkin_after)}.</small>
      </section>}
      {show && code && <CheckinShow id={id} title={s.title} when={`${dd(s.starts_at)} ${hm(s.starts_at)}–${hm(s.ends_at)}`} code={code} qr={qr} onClose={() => { setShow(false); load() }} />}
      <section className="panel" style={{ display: 'grid', gap: 12 }}>
        <div className="bar" style={{ margin: 0 }}><h3 style={{ margin: 0 }}>Thông tin buổi</h3>{can && !edit && <button aria-label="Sửa" title="Sửa" className="abtn iconbtn" type="button" onClick={() => setEdit(true)}><Icon n="pencil" size={17} /></button>}</div>
        {edit ? <>
          <InfoFields f={f} set={setF} plans={plans} lockPlan />
          <div className="formactions"><button type="button" className="primary" onClick={saveInfo}>Lưu</button> <button type="button" onClick={() => { setF(fromSess(s)); setEdit(false) }}>Huỷ</button></div>
        </> : <dl className="tpkv">
          <dt>Kế hoạch</dt><dd>{plan ? `${plan.plan_code} · ${plan.name}` : '—'}</dd>
          <dt>Thời gian</dt><dd>{dd(s.starts_at)}, {hm(s.starts_at)}–{hm(s.ends_at)}</dd>
          <dt>Điểm danh</dt><dd>Mở {ckWindow(s.checkin_before, s.checkin_after)}</dd>
          <dt>{s.mode === 'online' ? 'Link họp' : 'Địa điểm'}</dt><dd>{s.mode === 'online' ? (s.meeting_url ? <a href={s.meeting_url} target="_blank" rel="noreferrer">Mở phòng họp ↗</a> : <span className="warnline">Chưa có link họp</span>) : s.location || '—'}</dd>
          {s.mode === 'online' && <><dt>Bản ghi</dt><dd>{s.recording_url ? <a href={s.recording_url} target="_blank" rel="noreferrer">Xem bản ghi ↗</a> : <small className="sub">Chưa có</small>}
            {can && st !== 'upcoming' && <> <button type="button" className="linkbtn" onClick={() => {
              const u = prompt('Link bản ghi buổi học (https://…):', s.recording_url ?? '')
              if (u === null) return
              if (u.trim() && !/^https?:\/\//i.test(u.trim())) return setMsg(['Link bản ghi phải bắt đầu bằng http:// hoặc https://', true])
              run(supabase.from('training_sessions').update({ recording_url: u.trim() || null }).eq('id', id), u.trim() ? 'Đã gắn bản ghi, nhà giáo xem lại được.' : 'Đã bỏ bản ghi.')
            }}>{s.recording_url ? 'Đổi' : 'Gắn bản ghi'}</button></>}</dd></>}
          <dt>Giảng viên</dt><dd>{s.trainer || '—'}</dd>
          {s.assistant && <><dt>Trợ giảng</dt><dd>{s.assistant}</dd></>}
          {s.note && <><dt>Ghi chú</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{s.note}</dd></>}
        </dl>}
      </section>
    </div>
    {unitsOf(s).length > 1 ? unitsOf(s).map((id, k, a) => <SessionContent key={id} unitId={id} label={`Nội dung đào tạo ${k + 1}/${a.length}`} can={can} onOpen={setView} />)
      : <SessionContent unitId={unitsOf(s)[0] ?? null} can={can} onOpen={setView} />}
    {can && <SessionExams planId={s.plan_id} sessionId={id} offline={s.mode === 'offline'} />}

    <section className="panel" style={{ display: 'grid', gap: 12 }}>
      <div className="bar" style={{ margin: 0 }}><h3 style={{ margin: 0 }}>Điểm danh</h3>
        <small className="sub">{rows.length} nhà giáo · {present} có mặt · {absent} vắng{pend ? ` · ${pend} xin vắng chờ duyệt` : ''}{closed ? ' · đã chốt' : ''}</small></div>
      <DataTable id="sess-att" simple noTools fitCols className="ttwrap" rows={sorted} rowKey={a => a.teacher_id}
        empty="Chưa có nhà giáo. Nhà giáo được trường chọn trong kế hoạch sẽ tự có tên ở đây." cols={[
        { key: 'n', label: 'Nhà giáo', fixed: true, text: a => a.teachers?.full_name ?? '', cell: a => <><b>{a.teachers?.full_name ?? '—'}</b>{a.teachers?.subject && <small className="sub"> · {a.teachers.subject}</small>}</> },
        { key: 'o', label: 'Trường', text: a => a.teachers?.organizations?.name ?? '', cell: a => a.teachers?.organizations?.name ?? '—' },
        { key: 'p', label: 'Điểm danh', text: a => a.present == null ? 'Chưa ghi' : a.present ? 'Có mặt' : 'Vắng', cell: a => <>
          {can && !closed ? <select value={a.present == null ? '' : a.present ? '1' : '0'} aria-label={`Điểm danh ${a.teachers?.full_name ?? ''}`} onChange={e => mark(a, e.target.value)}>
            <option value="">Chưa ghi</option><option value="1">Có mặt</option><option value="0">Vắng</option></select>
            : a.present == null ? '—' : a.present ? <Chip tone="good">Có mặt</Chip> : <Chip tone={a.excuse_status === 'approved' ? 'warn' : 'bad'}>{a.excuse_status === 'approved' ? 'Vắng có phép' : 'Vắng'}</Chip>}
          {a.checked_in_at && <small className="sub"> {hm(a.checked_in_at)} · {ckPhase(a.checked_in_at, s)}{how(a) ? ` · ${how(a)}` : ''}</small>}</> },
        { key: 'x', label: 'Xin vắng', text: a => a.excuse_status ?? '', cell: a => a.excuse_status ? <>{a.excuse_status === 'pending' ? <Chip tone="warn">Chờ duyệt</Chip> : a.excuse_status === 'approved' ? <Chip tone="good">Đã duyệt</Chip> : <Chip tone="bad">Từ chối</Chip>}
            {a.excuse_reason && <small className="sub"> {a.excuse_reason}</small>}
            {can && a.excuse_status === 'pending' && <span className="tools"><button type="button" className="primary" onClick={() => review(a, true)}>Duyệt</button><button type="button" onClick={() => review(a, false)}>Từ chối</button></span>}</> : '—' },
        { key: 'c', label: 'Ghi chú', text: a => (conf.get(a.teacher_id) ?? []).join(' '), cell: a => conf.get(a.teacher_id)?.map((c, k) => <small key={k} className="warnline" style={{ display: 'block' }}>{c}</small>) ?? '—' },
      ]} />
    </section>
  </ElView>
}

export const checkinUrl = (code: string) => `${location.origin}/?dd=${code}`
/** Trình chiếu QR điểm danh toàn màn hình, số nhà giáo đã điểm danh cập nhật mỗi 5 giây */
function CheckinShow({ id, title, when, code, qr, onClose }: { id: string; title: string; when: string; code: string; qr: string; onClose: () => void }) {
  const [rows, setRows] = useState<{ present: boolean | null; checked_in_at: string | null; teachers: { full_name: string } | null }[]>([])
  useEffect(() => {
    const get = () => supabase.from('training_attendance').select('present, checked_in_at, teachers(full_name)').eq('session_id', id)
      .then(({ data }) => setRows((data as unknown as typeof rows) ?? []))
    get(); const t = setInterval(get, 5000)
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => { clearInterval(t); window.removeEventListener('keydown', esc) }
  }, [id])
  const on = rows.filter(r => r.present)
  const last = [...on].filter(r => r.checked_in_at).sort((a, b) => b.checked_in_at!.localeCompare(a.checked_in_at!)).slice(0, 6)
  return <div className="ckshow" role="dialog" aria-modal="true" aria-label="Trình chiếu QR điểm danh">
    <button type="button" className="ckclose" onClick={onClose}>Đóng (Esc)</button>
    <div className="ckqr"><img src={qr} alt={`QR điểm danh, mã ${code}`} /></div>
    <div className="ckside">
      <small className="sub">{when}</small>
      <h2>{title}</h2>
      <p><b>Quét mã QR bằng camera điện thoại để điểm danh</b><br /><span className="sub">Hoặc vào Lịch đào tạo › nhập mã</span></p>
      <b className="ckcode">{code}</b>
      <div className="ckcount"><b>{on.length}</b>/{rows.length}<small>nhà giáo đã điểm danh</small></div>
      {last.length > 0 && <ul className="cklast">{last.map((r, i) => <li key={i}>✓ {r.teachers?.full_name} <small className="sub">{hm(r.checked_in_at!)}</small></li>)}</ul>}
    </div>
  </div>
}
