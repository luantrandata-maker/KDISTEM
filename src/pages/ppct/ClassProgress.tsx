// Tiến độ dạy theo lớp của trường (chốt 16/12): tab "Tiến độ dạy" ở Phân phối chương trình (Ban giám hiệu, tổ trưởng)
// và ngăn chi tiết một lớp (mở từ tab này hoặc nút › ở Tổng quan › Tiến độ theo lớp).
// Dữ liệu như Lịch dạy STEM của giáo viên: bản phân phối đang dùng của từng khối (lớp áp dụng), ghi nhận "Đã dạy" (ppct_org_taught).
// ← Tuần → xem lại tiến độ tại một tuần trước: kế hoạch tính tới tuần đó, đã dạy chỉ tính lần ghi nhận trước cuối tuần đó.
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { DataTable } from '../../components/DataTable'
import { Drawer } from '../../components/Drawer'
import { Progress } from '../../components/Dash'
import { TrackName } from '../../components/TrackName'
import { teachState } from '../../lib/teachState'
import { loadFrame, type ProgramTopic } from '../../lib/programFrame'
import { schoolYear } from '../department/Governance'
import { TopicContents } from '../topicContents'
import { itemKey, weekDates } from './school'
import { fmtDay, liveHas, loadLivePlans, loadOrgClasses, orgWeek1, type LivePlan } from './org'
import type { PlanItem } from './lib'
import '../../styles/ppct.css'

type Cls = { id: string; name: string; grade: number }
type Taught = { plan_id: string; class_id: string; slot: number; topic_id: string; periods: number; taught_at: string; taught_by: string | null }
export type ProgData = {
  ready: boolean; now: number; start: Date | null; W: number
  classes: Cls[]; plans: Map<number, LivePlan>; taught: Taught[]; topics: Map<string, ProgramTopic>
  names: Map<string, string>; teachers: Map<string, string[]>
}

export function useClassProgress(orgId: string | null | undefined, year = schoolYear()): ProgData {
  const [d, setD] = useState<ProgData>({ ready: false, now: 1, start: null, W: 35, classes: [], plans: new Map(), taught: [], topics: new Map(), names: new Map(), teachers: new Map() })
  useEffect(() => {
    if (!orgId) return
    let off = false
    ;(async () => {
      const [f, cl, w1, lp, ta, te] = await Promise.all([loadFrame(), loadOrgClasses(orgId, year),
        orgWeek1(orgId, year), loadLivePlans(year, orgId),
        supabase.from('teaching_assignments').select('teacher_id, class_id').eq('org_id', orgId),
        supabase.from('teachers').select('id, full_name').eq('org_id', orgId)])
      const ids = lp.list.map(b => b.plan.id)
      const t = ids.length ? await supabase.from('ppct_org_taught').select('plan_id, class_id, slot, topic_id, periods, taught_at, taught_by').in('plan_id', ids) : { data: [] }
      const taught = (t.data ?? []) as Taught[]
      const by = [...new Set(taught.map(x => x.taught_by).filter(Boolean))] as string[]
      const pr = by.length ? await supabase.from('profiles').select('id, full_name').in('id', by) : { data: [] }
      const st = w1 ?? new Date(`${year.slice(0, 4)}-09-05T00:00:00`)
      const tn = new Map(((te.data ?? []) as { id: string; full_name: string }[]).map(x => [x.id, x.full_name]))
      const teachers = new Map<string, string[]>()
      for (const a of (ta.data ?? []) as { teacher_id: string; class_id: string }[]) {
        const n = tn.get(a.teacher_id); if (!n) continue
        const l = teachers.get(a.class_id) ?? []; if (!l.includes(n)) l.push(n); teachers.set(a.class_id, l)
      }
      if (off) return
      setD({ ready: true, now: Math.max(1, Math.floor((Date.now() - st.getTime()) / (7 * 86400000)) + 1), start: st,
        W: Math.max(35, ...lp.list.map(b => b.plan.weeks_hk1 + b.plan.weeks_hk2)),
        classes: cl.filter(c => liveHas(lp.list.find(b => b.plan.grade === c.grade), c)),
        plans: new Map(lp.list.map(b => [b.plan.grade, b])), taught, topics: new Map(f.topics.map(x => [x.id, x])),
        names: new Map(((pr.data ?? []) as { id: string; full_name: string }[]).map(x => [x.id, x.full_name])), teachers })
    })()
    return () => { off = true }
  }, [orgId, year])
  return d
}

type Item = { it: PlanItem; done: Taught | undefined }
export type ClassRow = { c: Cls; b: LivePlan; items: Item[]; total: number; planned: number; taught: number; late: Item[]; cur: Item[]; next: Item | undefined; last: Taught | undefined; teachers: string[] }
const pctOf = (a: number, t: number) => t ? Math.round((a / t) * 100) : 0

/** Tiến độ của từng lớp tại tuần `at` */
export function classRows(d: ProgData, at: number): ClassRow[] {
  // Hết tuần `at` (thứ Hai tuần 1 + at tuần): ghi nhận sau mốc này chưa tính khi xem lại tuần cũ
  const end = d.start ? d.start.getTime() + at * 7 * 86400000 : Infinity
  return d.classes.map(c => {
    const b = d.plans.get(c.grade)!
    const mine = d.taught.filter(t => t.plan_id === b.plan.id && t.class_id === c.id && new Date(t.taught_at).getTime() < end)
    const items = [...b.items].sort((x, y) => x.week_from - y.week_from || x.seq - y.seq).map(it => ({ it, done: mine.find(t => itemKey(t) === itemKey(it)) }))
    const total = items.reduce((a, x) => a + x.it.periods, 0)
    const planned = items.reduce((a, x) => a + x.it.periods * Math.min(1, Math.max(0, (at - x.it.week_from + 1) / (x.it.week_to - x.it.week_from + 1))), 0)
    const taught = items.reduce((a, x) => a + (x.done ? x.done.periods : 0), 0)
    return { c, b, items, total, planned, taught, late: items.filter(x => !x.done && x.it.week_to < at),
      cur: items.filter(x => x.it.week_from <= at && x.it.week_to >= at), next: items.find(x => x.it.week_from > at),
      last: [...mine].sort((x, y) => y.taught_at.localeCompare(x.taught_at))[0], teachers: d.teachers.get(c.id) ?? [] }
  })
}

const wkText = (it: PlanItem) => it.week_from === it.week_to ? `Tuần ${it.week_from}` : `Tuần ${it.week_from}–${it.week_to}`
const who = (d: ProgData, t: Taught | undefined) => t ? [fmtDay(t.taught_at), t.taught_by ? d.names.get(t.taught_by) : ''].filter(Boolean).join(' · ') : ''

/** "Đang dạy": chủ đề của tuần đang xem (nhiều loại chương trình thì nối bằng dấu phẩy); không có thì chủ đề sắp tới */
function Doing({ d, r, at }: { d: ProgData; r: ClassRow; at: number }) {
  if (r.cur.length) return <>{r.cur.map((x, i) => <span key={itemKey(x.it)}>{i > 0 && ', '}{d.topics.get(x.it.topic_id)?.title ?? '(chủ đề)'}
    {' '}<span className={'pp-pill ' + teachState(!!x.done, x.it.week_from, x.it.week_to, at)[1]}>{x.done ? 'Đã dạy' : x.it.week_to > x.it.week_from ? `tuần ${at - x.it.week_from + 1}/${x.it.week_to - x.it.week_from + 1}` : 'Tuần này'}</span></span>)}</>
  return r.next ? <span className="sub">Sắp tới: {d.topics.get(r.next.it.topic_id)?.title} · tuần {r.next.it.week_from}</span> : <span className="sub">—</span>
}
const doingText = (d: ProgData, r: ClassRow) => r.cur.map(x => d.topics.get(x.it.topic_id)?.title ?? '').join(', ')

/** Ngăn chi tiết một lớp: đang dạy, số liệu, các chủ đề theo tuần (trạng thái, ngày và người ghi nhận); bấm chủ đề xem học liệu */
export function ClassDrawer({ d, classId, at, onClose }: { d: ProgData; classId: string; at: number; onClose: () => void }) {
  const [open, setOpen] = useState<ProgramTopic | null>(null)
  const r = useMemo(() => classRows(d, at).find(x => x.c.id === classId), [d, at, classId])
  if (!r) return <Drawer title="Lớp" onClose={onClose}><p className="sub">{d.ready ? 'Lớp chưa có bản phân phối đang dùng.' : 'Đang tải…'}</p></Drawer>
  const doneN = r.items.filter(x => x.done).length
  return <Drawer closeOnOutside title={open ? open.title : `Lớp ${r.c.name}`} onClose={onClose} onBack={open ? () => setOpen(null) : undefined}>
    {open ? <TopicContents topic={open} admin={false} /> : <div className="cp-dr">
      <p className="sub">Khối {r.c.grade}{r.teachers.length > 0 && ` · GV: ${r.teachers.join(', ')}`}{at !== d.now && ` · xem tại tuần ${at}`}</p>
      {r.cur.length > 0 ? r.cur.map(x => { const t = d.topics.get(x.it.topic_id)
        return <div key={itemKey(x.it)} className="cp-now"><small className="sub">{x.done ? 'Đã dạy' : 'Đang dạy'} · tuần {at}</small>
          <b>{t?.title ?? '(chủ đề)'}{x.it.week_to > x.it.week_from && ` · tuần ${at - x.it.week_from + 1}/${x.it.week_to - x.it.week_from + 1}`}</b>
          <span className="sub"><TrackName code={x.it.track_code} /> · {x.it.periods} tiết</span></div> })
        : <div className="cp-now"><small className="sub">Tuần {at}</small><b>Không có chủ đề trong tuần này</b>
          {r.next && <span className="sub">Sắp tới: {d.topics.get(r.next.it.topic_id)?.title} · tuần {r.next.it.week_from}</span>}</div>}
      <div className="cp-st"><span>Đã dạy <b>{doneN}/{r.items.length}</b> chủ đề · <b>{pctOf(r.taught, r.total)}%</b> tiết</span>
        <span>Kế hoạch tới tuần này <b>{pctOf(r.planned, r.total)}%</b></span>
        {r.late.length > 0 && <span className="cp-bad">Trễ <b>{r.late.length}</b></span>}</div>
      <DataTable id="class-progress-topics" className="ttwrap" fitCols simple noFoot noTools rows={r.items} rowKey={x => itemKey(x.it)} noun="chủ đề"
        onRow={x => { const t = d.topics.get(x.it.topic_id); if (t) setOpen(t) }}
        rowProps={x => ({ 'data-now': x.it.week_from <= at && x.it.week_to >= at ? '1' : undefined } as never)}
        cols={[
          { key: 'w', label: 'Tuần', w: '16%', text: x => wkText(x.it), cell: x => wkText(x.it) },
          { key: 't', label: 'Chủ đề / Dự án', fixed: true, text: x => d.topics.get(x.it.topic_id)?.title ?? '', cell: x => <b>{d.topics.get(x.it.topic_id)?.title ?? '(chủ đề)'}</b> },
          { key: 's', label: 'Trạng thái', w: '24%', text: x => teachState(!!x.done, x.it.week_from, x.it.week_to, at)[0],
            cell: x => { const [l, c] = teachState(!!x.done, x.it.week_from, x.it.week_to, at); return <span className={'pp-pill ' + c}>{l}</span> } },
          { key: 'g', label: 'Ghi nhận', w: '26%', text: x => who(d, x.done), cell: x => x.done ? <span className="sub">{who(d, x.done)}</span> : <span className="sub">—</span> },
        ]} />
    </div>}
  </Drawer>
}

/** Tab Tiến độ dạy (Phân phối chương trình của trường): mỗi dòng một lớp, bấm dòng mở ngăn chi tiết lớp */
export function SchoolProgress({ orgId }: { orgId: string | null }) {
  const d = useClassProgress(orgId)
  const [week, setWeek] = useState<number | null>(null)
  const at = Math.min(d.W, Math.max(1, week ?? d.now))
  const [lateOnly, setLateOnly] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const all = useMemo(() => classRows(d, at), [d, at])
  const lateN = all.filter(r => r.late.length).length
  const rows = lateOnly ? all.filter(r => r.late.length) : all
  const T = all.reduce((a, r) => a + r.total, 0), P = all.reduce((a, r) => a + r.planned, 0), D = all.reduce((a, r) => a + r.taught, 0)
  if (!orgId) return <p className="sub">Chọn trường để xem tiến độ dạy.</p>
  return <>
    <DataTable id="school-class-progress" fit rows={rows} rowKey={r => r.c.id} noun="lớp" onRow={r => setOpen(r.c.id)}
      left={(lateOnly || lateN > 0) && <button type="button" className={'pp-late' + (lateOnly ? ' on' : '')} aria-pressed={lateOnly} onClick={() => setLateOnly(v => !v)}>Chỉ lớp trễ ({lateN})</button>}
      right={<div className="seg" role="group" aria-label="Tuần">
        <button type="button" disabled={at <= 1} onClick={() => setWeek(at - 1)}>←</button>
        <button type="button" className={at === d.now ? 'on' : ''} title={(d.start ? weekDates(d.start, at) : '') + (at === d.now ? '' : ' · bấm để về tuần này')} onClick={() => setWeek(null)}>Tuần {at}</button>
        <button type="button" disabled={at >= d.W} onClick={() => setWeek(at + 1)}>→</button></div>}
      // Dải số liệu dùng chung kiểu .pcstrip (như Phân công): cách mép khung 12px, nền nhạt
      band={T > 0 && <div className="pcstrip"><span>Đã dạy<b>{pctOf(D, T)}%</b> tiết</span><span>Kế hoạch tới tuần này<b>{pctOf(P, T)}%</b></span>
        <span>Đúng tiến độ<b>{all.length - lateN}/{all.length}</b> lớp</span>
        {lateN > 0 && <span>Trễ<b className="warn">{lateN} lớp</b> · {all.reduce((a, r) => a + r.late.length, 0)} chủ đề</span>}</div>}
      empty={!d.ready ? 'Đang tải…' : 'Trường chưa có bản phân phối nào được ban hành trong năm học này.'}
      cols={[
        { key: 'c', label: 'Lớp', fixed: true, w: '8%', text: r => r.c.name, cell: r => <b>{r.c.name}</b> },
        { key: 'k', label: 'Khối', w: '6%', text: r => String(r.c.grade), cell: r => r.c.grade },
        { key: 'd', label: 'Đang dạy', w: '28%', text: r => doingText(d, r), cell: r => <Doing d={d} r={r} at={at} /> },
        { key: 'p', label: 'Tiến độ dạy', w: '16%', text: r => String(pctOf(r.taught, r.total)), cell: r => <Progress pct={r.total ? pctOf(r.taught, r.total) : null} plan={r.total ? pctOf(r.planned, r.total) : null} /> },
        { key: 'l', label: 'Trễ', w: '9%', text: r => r.late.length ? `${r.late.length} chủ đề` : '', cell: r => r.late.length ? <span className="pp-pill bad">{r.late.length} chủ đề</span> : <span className="sub">—</span> },
        { key: 'g', label: 'Ghi nhận gần nhất', w: '17%', text: r => who(d, r.last), cell: r => r.last ? <span className="sub">{who(d, r.last)}</span> : <span className="sub">Chưa ghi nhận</span> },
        { key: 't', label: 'Giáo viên', w: '16%', text: r => r.teachers.join(', '), values: r => r.teachers, cell: r => r.teachers.join(', ') || <span className="sub">—</span> },
      ]} />
    {open && <ClassDrawer d={d} classId={open} at={at} onClose={() => setOpen(null)} />}
  </>
}

/** Mở ngăn lớp từ màn khác (Tổng quan trường): tự tải dữ liệu, xem tại tuần hiện tại */
export function ClassDrawerLoader({ orgId, classId, onClose }: { orgId: string; classId: string; onClose: () => void }) {
  const d = useClassProgress(orgId)
  return <ClassDrawer d={d} classId={classId} at={d.now} onClose={onClose} />
}
