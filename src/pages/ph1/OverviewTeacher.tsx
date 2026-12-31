// Tổng quan chương trình của giáo viên (chốt 11/12): lớp mình dạy, tuần này dạy gì, việc cần làm, tiến độ theo lớp / theo tuần.
// Dùng cho Giáo viên và Tổ trưởng chuyên môn (cùng cổng Giáo viên). Cùng thành phần, cách lọc như Tổng quan trường (CLAUDE.md 6b).
// Số liệu như Lịch dạy STEM của tôi: bản phân phối đã ban hành của trường (ppct_org_plans), lớp được phân công
// (thời khoá biểu STEM / phân công giảng dạy), ghi nhận "Đã dạy" (ppct_org_taught). Kế hoạch tới tuần này tính như ph1_progress_classes (188).
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { DataTable } from '../../components/DataTable'
import { MultiSelect } from '../../components/MultiSelect'
import { DashCard, Progress, StatTiles, WeekChart, progressTone } from '../../components/Dash'
import { currentYear, useYears, yearLabel } from '../../lib/schoolPackages'
import { loadFrame, type ProgramTopic } from '../../lib/programFrame'
import { PartChips, PubPill, pubText, useTopicParts } from '../../lib/topicParts'
import { myTeacherId } from '../../lib/persona'
import { loadMyClassTracks, teachesTrack, type ClassTracks } from '../../lib/myTracks'
import { liveHas, loadLivePlans, loadOrgTaught, orgWeek1, type LivePlan, type OrgTaught } from '../ppct/org'
import { itemKey } from '../ppct/school'
import { PPCT_LATE } from '../ppct/TeacherPpct'
import type { PlanItem } from '../ppct/lib'
import { SOON_WEEKS, pct } from './status'
import { GradeTopics, byWeek, weekText, type TopicRow } from './GradeTopics'

type Cls = { id: string; name: string; grade: number }
type Data = { classes: Cls[]; assigned: boolean; mine: ClassTracks; plans: LivePlan[]; taught: OrgTaught[]; topics: Map<string, ProgramTopic>; start: Date | null; msg: string }
const WEEK = 7 * 86400000
const span = (it: PlanItem) => Math.max(1, it.week_to - it.week_from + 1)
/** Phần tiết của một mục phân phối tính tới tuần w (mục kéo dài nhiều tuần chia đều) */
const dueBy = (it: PlanItem, w: number) => it.periods * Math.min(1, Math.max(0, (w - it.week_from + 1) / span(it)))
const num = (n: number) => Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ',')

export function Ph1OverviewTeacher({ orgId, teacherId, go }: { orgId: string | null; teacherId?: string | null; go?: (page: string) => void }) {
  const [year, setYear] = useState(currentYear())
  const years = useYears(year)
  const parts = useTopicParts()
  const [d, setD] = useState<Data | null>(null)
  const [fGrade, setFGrade] = useState<string[]>([])
  const [fClass, setFClass] = useState<string[]>([])
  const [view, setView] = useState<ProgramTopic | 'missing' | null>(null)

  useEffect(() => {
    if (!orgId) return
    let off = false
    setD(null)
    ;(async () => {
      const [f, cl, w1, lp, tid] = await Promise.all([loadFrame(), supabase.from('classes').select('id, name, grade').eq('org_id', orgId).order('name'),
        orgWeek1(orgId, year), loadLivePlans(year, orgId), myTeacherId(teacherId)])
      const mine: ClassTracks = tid ? await loadMyClassTracks(tid) : new Map()
      const taught = await loadOrgTaught(lp.list.map(x => x.plan.id))
      const all = (cl.data ?? []) as Cls[]
      // Chưa được phân công lớp nào (vd KDI xem như giáo viên chưa có lịch): xem các lớp của trường, như Lịch dạy STEM của tôi
      const classes = mine.size ? all.filter(c => mine.has(c.id)) : all
      if (!off) setD({ classes, assigned: mine.size > 0, mine, plans: lp.list, taught, topics: new Map(f.topics.map(t => [t.id, t])), start: w1, msg: lp.error })
    })()
    return () => { off = true }
  }, [orgId, teacherId, year])

  const start = d?.start ?? new Date(`${year.slice(0, 4)}-09-05T00:00:00`)
  const now = Math.max(1, Math.floor((Date.now() - start.getTime()) / WEEK) + 1)
  const plan = useMemo(() => new Map((d?.plans ?? []).map(b => [b.plan.grade, b])), [d])
  const myCls = (d?.classes ?? []).filter(c => liveHas(plan.get(c.grade), c))         // lớp áp dụng của phân phối đã ban hành (215)
  const grades = [...new Set(myCls.map(c => c.grade))].sort((a, b) => a - b)
  const clGrade = myCls.filter(c => !fGrade.length || fGrade.includes(String(c.grade)))
  const cl = clGrade.filter(c => !fClass.length || fClass.includes(c.id))
  const filtered = fGrade.length + fClass.length > 0
  const tog = (id: string) => setFClass(v => v.includes(id) ? v.filter(x => x !== id) : [...v, id])

  // Mỗi lớp: các mục phân phối của khối (chỉ loại chương trình được phân công, chốt 15/12), đã ghi nhận hay chưa
  const rowsOf = (c: Cls) => { const b = plan.get(c.grade)!
    return b.items.filter(it => !d!.assigned || teachesTrack(d!.mine, c.id, it.track_code)).map(it => ({ c, it, b, done: d!.taught.find(t => t.plan_id === b.plan.id && t.class_id === c.id && itemKey(t) === itemKey(it)) })) }
  const all = cl.flatMap(rowsOf)
  const prog = cl.map(c => { const r = rowsOf(c)
    const total = r.reduce((a, x) => a + x.it.periods, 0), planned = Math.round(r.reduce((a, x) => a + dueBy(x.it, now), 0))
    const taught = r.reduce((a, x) => a + (x.done?.periods ?? 0), 0)   // chỉ chủ đề thuộc loại được giao
    return { c, total, planned, taught } })
  const T = prog.reduce((a, p) => a + p.total, 0), P = prog.reduce((a, p) => a + p.planned, 0), D = prog.reduce((a, p) => a + p.taught, 0)
  const toneOf = (p: typeof prog[number]) => p.total ? progressTone(pct(p.taught, p.total), pct(p.planned, p.total)) : undefined

  const week = all.filter(x => x.it.week_from <= now && x.it.week_to >= now).sort((a, b) => a.c.name.localeCompare(b.c.name, 'vi') || a.it.seq - b.it.seq)
  const weekPeriods = week.reduce((a, x) => a + x.it.periods / span(x.it), 0)
  const unmarked = all.filter(x => !x.done && x.it.week_to < now)
  const unWeeks = [...new Set(unmarked.map(x => x.it.week_to))].sort((a, b) => a - b)
  const unText = unWeeks.length ? (unWeeks.length === 1 ? `tuần T${unWeeks[0]}` : `tuần T${unWeeks[0]}–T${unWeeks[unWeeks.length - 1]}`) : ''
  // Chủ đề SOON_WEEKS tuần tới chưa ban hành học liệu (theo trạng thái, không theo số phần)
  const soon = new Map<string, TopicRow>()
  for (const x of all) { const t = d!.topics.get(x.it.topic_id)
    if (t && !t.released && x.it.week_to >= now && x.it.week_from <= now + SOON_WEEKS - 1 && !soon.has(t.id))
      soon.set(t.id, { key: t.id, grade: x.c.grade, topic: t, track_code: x.it.track_code, week_from: x.it.week_from, week_to: x.it.week_to }) }
  const miss = [...soon.values()].sort(byWeek)
  const slow = prog.filter(p => toneOf(p) === 'bad')

  const openPpct = () => go?.('Phân phối chương trình')
  // Mở Lịch dạy ở chế độ Trễ kế hoạch: đủ mọi chủ đề chưa ghi nhận, kể cả quá 2 tuần
  const openLate = () => { try { sessionStorage.setItem(PPCT_LATE, '1') } catch { /* bỏ qua */ } openPpct() }
  const todo: { tone: 'bad' | 'warn'; text: string; act: [string, () => void, boolean?] }[] = []
  if (unmarked.length) todo.push({ tone: 'bad', act: ['Ghi nhận', openLate, true],
    text: `Ghi nhận đã dạy ${unText}: ${[...new Set(unmarked.map(x => x.c.name))].join(', ')}` })
  for (const p of slow) todo.push({ tone: 'bad', act: ['Xem phân phối', openPpct], text: `${/^lớp/i.test(p.c.name) ? '' : 'Lớp '}${p.c.name} chậm ${p.planned - p.taught} tiết so với kế hoạch` })
  if (miss.length) todo.push({ tone: 'warn', act: ['Xem chủ đề', () => setView(miss.length === 1 ? miss[0].topic : 'missing')],
    text: miss.length === 1 ? `Chủ đề ${weekText(miss[0])} chưa ban hành học liệu (KDI đang soạn)` : `${miss.length} chủ đề ${SOON_WEEKS} tuần tới chưa ban hành học liệu (KDI đang soạn)` })

  // Biểu đồ tuần: kế hoạch chia đều các tuần của mục, đã dạy theo tuần ghi nhận; % so với tổng tiết cả năm của các lớp đang xem
  const totalWeeks = Math.max(now, ...all.map(x => x.it.week_to), all.length ? 0 : 35)
  const planW = new Array(totalWeeks + 1).fill(0), doneW = new Array(totalWeeks + 1).fill(0)
  for (const x of all) for (let w = x.it.week_from; w <= x.it.week_to && w <= totalWeeks; w++) planW[w] += x.it.periods / span(x.it)
  const ids = new Set(cl.map(c => c.id))
  for (const t of d?.taught ?? []) if (ids.has(t.class_id) && t.taught_at) {
    const w = Math.min(totalWeeks, Math.max(1, Math.floor((new Date(t.taught_at).getTime() - start.getTime()) / WEEK) + 1)); doneW[w] += t.periods }
  const cum = (a: number[], n: number) => { let s = 0; return Array.from({ length: n }, (_, i) => { s += a[i + 1]; return pct(s, T) }) }

  const drawer = view === 'missing' ? <GradeTopics title={`Chủ đề ${SOON_WEEKS} tuần tới chưa ban hành học liệu`} showGrade missing rows={miss} onClose={() => setView(null)} />
    : view ? <GradeTopics title={view.title} rows={[]} one={view} onClose={() => setView(null)} /> : null

  if (!orgId) return <div className="dash"><p className="sub">Chưa có trường để xem.</p></div>
  if (!d) return <div className="dash"><p className="sub">Đang tải…</p></div>
  type W = typeof week[number]
  const topicOf = (x: W) => d.topics.get(x.it.topic_id)
  return <div className="dash">
    <div className="dash-flt">
      <select value={year} onChange={e => setYear(e.target.value)} aria-label="Năm học">{years.map(y => <option key={y} value={y}>Năm học {yearLabel(y)}</option>)}</select>
      <MultiSelect value={fClass} onChange={setFClass} options={clGrade.map(c => [c.id, c.name] as [string, string])} placeholder="Lớp" ariaLabel="Lớp" compact />
      <MultiSelect value={fGrade} onChange={v => { setFGrade(v); setFClass(c => c.filter(id => !v.length || v.includes(String(myCls.find(x => x.id === id)?.grade)))) }}
        options={grades.map(g => [String(g), 'Khối ' + g] as [string, string])} placeholder="Khối" ariaLabel="Khối" compact />
      {filtered && <button type="button" className="linkbtn" onClick={() => { setFGrade([]); setFClass([]) }}>Bỏ lọc</button>}
    </div>
    {d.msg && <p className="warnline">{d.msg}</p>}
    {!d.plans.length ? <p className="sub">Trường chưa có bản phân phối nào được ban hành trong năm học {yearLabel(year)}.</p>
      : !myCls.length ? <p className="sub">Chưa có lớp nào được phân công cho bạn trong các khối đã ban hành phân phối.</p> : <>
    <StatTiles items={[
      { label: 'Lớp tôi dạy', value: cl.length, unit: 'lớp', sub: d.assigned ? cl.map(c => c.name).join(', ') : 'chưa được phân công · lớp cả trường' },
      { label: `Tuần này · T${now}`, value: num(Math.round(weekPeriods * 10) / 10), unit: 'tiết', sub: `${new Set(week.map(x => x.it.topic_id)).size} chủ đề` },
      { label: 'Tiến độ dạy', ring: T ? { pct: pct(D, T), plan: pct(P, T) } : null, value: T ? `${pct(D, T)}%` : '—', unit: T ? `/ kế hoạch ${pct(P, T)}%` : '', tone: T ? progressTone(pct(D, T), pct(P, T)) : undefined,
        sub: T ? (P > D ? `chậm ${pct(P - D, T)}%` : 'đúng tiến độ') : undefined },
      { label: 'Trễ kế hoạch', value: unmarked.reduce((a, x) => a + x.it.periods, 0), unit: 'tiết', tone: unmarked.length ? 'bad' : 'good',
        sub: unmarked.length ? `${unText} ›` : 'đã ghi nhận đủ', onClick: unmarked.length ? openLate : undefined },
      { label: 'Học liệu sắp dạy', value: miss.length, unit: 'chủ đề', tone: miss.length ? 'warn' : undefined,
        sub: miss.length ? 'KDI đang soạn ›' : 'đã ban hành đủ', onClick: miss.length ? () => setView(miss.length === 1 ? miss[0].topic : 'missing') : undefined },
    ]} />

    <div className="dash-row" style={{ gridTemplateColumns: '1.35fr 1fr' }}>
      <DashCard title={`Tuần này dạy gì · T${now}`} info="Chủ đề theo phân phối đã ban hành của trường dạy trong tuần này, cho các lớp của bạn. Học liệu: các phần đã có của chủ đề, hoặc KDI đang soạn. Bấm một dòng hoặc nút để mở học liệu.">
        <DataTable id="ph1-teacher-week" className="ttwrap" fitCols simple noFoot noTools rows={week} rowKey={x => x.c.id + itemKey(x.it)} noun="chủ đề"
          onRow={x => { const t = topicOf(x); if (t) setView(t) }} empty="Tuần này không có chủ đề nào."
          cols={[
            { key: 'c', label: 'Lớp', fixed: true, w: '10%', text: x => x.c.name, cell: x => <b>{x.c.name}</b> },
            { key: 'p', label: 'Tiết', w: '8%', text: x => num(x.it.periods / span(x.it)), cell: x => num(Math.round(x.it.periods / span(x.it) * 10) / 10) },
            { key: 't', label: 'Chủ đề', w: '42%', text: x => topicOf(x)?.title ?? '', cell: x => topicOf(x)?.title ?? '(chủ đề)' },
            { key: 'h', label: 'Học liệu', w: '24%', text: x => pubText(topicOf(x)),
              cell: x => topicOf(x)?.released ? (PartChips({ m: parts, topicId: x.it.topic_id }) ?? <PubPill t={topicOf(x)} />) : <PubPill t={topicOf(x)} /> },
            { key: 'o', label: '', w: '16%', text: () => '', cell: x => <button type="button" className="pp-sm" onClick={e => { e.stopPropagation(); const t = topicOf(x); if (t) setView(t) }}>
              {topicOf(x)?.released ? 'Mở học liệu' : 'Xem'}</button> },
          ]} />
      </DashCard>
      <div className="dash-col">
        <DashCard title="Việc cần làm" right={`${todo.length} việc`} info="Việc cần làm với các lớp của bạn, việc đỏ làm trước. Bấm nút để mở đúng màn.">
          {todo.length ? <ul className="dash-todo">{todo.map(t => <li key={t.text} className={t.tone}><span>{t.text}</span>
            <button type="button" className={t.act[2] ? 'primary' : ''} onClick={t.act[1]}>{t.act[0]}</button></li>)}</ul>
            : <p className="sub">Không có việc cần làm. Các lớp đã ghi nhận đủ và đúng tiến độ.</p>}
        </DashCard>
        <DashCard title="Tiến độ theo lớp" info="Mỗi lớp: % tiết đã ghi nhận đã dạy so với tổng tiết cả năm. Vạch đậm: kế hoạch tới tuần này. Bấm một lớp để lọc cả màn, bấm lại để bỏ.">
          <DataTable id="ph1-teacher-classes" className="ttwrap" fitCols simple noFoot noTools rows={prog} rowKey={p => p.c.id} noun="lớp" onRow={p => tog(p.c.id)}
            cols={[
              { key: 'c', label: 'Lớp', fixed: true, w: '16%', text: p => p.c.name, cell: p => <b className={fClass.length ? (fClass.includes(p.c.id) ? 'dash-on' : 'dash-dim') : ''}>{p.c.name}</b> },
              { key: 'd', label: 'Tiến độ dạy', text: p => String(pct(p.taught, p.total)), cell: p => <Progress pct={p.total ? pct(p.taught, p.total) : null} plan={p.total ? pct(p.planned, p.total) : null} /> },
              { key: 's', label: 'Tình trạng', w: '28%', text: p => p.planned > p.taught ? `Chậm ${p.planned - p.taught} tiết` : 'Đúng tiến độ',
                cell: p => p.planned > p.taught ? <span className={'pill ' + (toneOf(p) === 'bad' ? 'bad' : 'warn')}>Chậm {p.planned - p.taught} tiết</span> : <span className="pill good">Đúng tiến độ</span> },
            ]} />
        </DashCard>
      </div>
    </div>

    <DashCard title="Tiến độ dạy theo tuần" info="% tiết đã ghi nhận đã dạy so với tổng tiết cả năm của các lớp đang xem, cộng dồn theo tuần học. Nét đứt: kế hoạch theo phân phối đã ban hành.">
      {T ? <WeekChart big plan={cum(planW, totalWeeks)} done={cum(doneW, now)} upto={now} total={totalWeeks} /> : <p className="sub">Chưa có tiết nào trong phân phối.</p>}
    </DashCard>
    </>}
    {drawer}
  </div>
}
