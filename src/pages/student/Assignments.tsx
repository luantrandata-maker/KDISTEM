import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { KIND_LABEL, dueLabel, fmtDM, handoff, Tabs } from '../teacher/common'
import { HeadTabs, PageFrame } from '../../components/PageFrame'
import { ElView } from '../../components/ElView'
import { ColFilter } from '../../components/DataTable'
import { useBackClose } from '../../lib/history'
import { SProps, NoStudent, useMe, type Me } from './common'
import { RubricView, type Rubric } from '../teacher/rubric'
import { SubmitWork } from './SubmitWork'
import { TestWork } from './TestWork'
import { SheetCard, type SheetSource } from './StemTopics'
import { fmtScore, type WorkFile } from '../../lib/workFiles'

export type Assign = {
  id: string; title: string; kind: string; subject: string | null; instructions: string | null; max_score: number; group_mode: boolean
  opens_at: string; due_at: string | null; status: string; topic_id: string | null; teachers: { full_name: string } | null; rubric?: Rubric | null
  /** Phiếu học tập của chủ đề (231): mã phiếu + nội dung chụp lúc giao */
  topic_item_id: string | null; source: SheetSource | null
  /** Bài kiểm tra làm trên máy (234): đề và cách làm đặt lúc giao */
  exam_id?: string | null; duration_min?: number | null; max_attempts?: number | null; show_answers?: string | null
}
export type Sub = { id: string; assignment_id: string; student_id: string | null; group_id: string | null; content: string | null; attachment_url: string | null
  submitted_at: string; status: string; score: number | null; feedback: string | null; rubric_scores?: (number | null)[] | null; files: WorkFile[] | null; resubmitted_at: string | null; redo_from?: string | null }
/** Học sinh còn phải làm: bài đang mở mà chưa nộp, hoặc thầy cô trả lại */
export const needsWork = (a: Assign, s?: Sub) => a.status === 'open' && (!s || s.status === 'returned')

// Bài tập của lớp + bài nộp của học sinh (cá nhân hoặc nhóm)
export function useMyWork(me: Me | null) {
  const [assigns, setAssigns] = useState<Assign[]>([])
  const [subs, setSubs] = useState<Sub[]>([])
  const [loaded, setLoaded] = useState(false)
  async function reload() {
    if (!me) return
    if (!me.class_id) return setLoaded(true)
    const gids = me.groups.map(g => g.id)
    const [a, s] = await Promise.all([
      supabase.from('assignments').select('id, title, kind, subject, instructions, max_score, group_mode, opens_at, due_at, status, topic_id, rubric, topic_item_id, source, exam_id, duration_min, max_attempts, show_answers, teachers(full_name)')
        .eq('class_id', me.class_id).neq('status', 'draft').order('due_at', { ascending: true, nullsFirst: false }),
      supabase.from('submissions').select('id, assignment_id, student_id, group_id, content, attachment_url, submitted_at, status, score, feedback, rubric_scores, files, resubmitted_at, redo_from')
        .or([`student_id.eq.${me.id}`, ...(gids.length ? [`group_id.in.(${gids.join(',')})`] : [])].join(',')),
    ])
    setAssigns((a.data as unknown as Assign[]) ?? []); setSubs((s.data as Sub[]) ?? []); setLoaded(true)
  }
  useEffect(() => { reload() }, [me?.id, me?.groups.length])
  const subOf = (a: Assign) => subs.find(s => s.assignment_id === a.id && (a.group_mode ? me?.groups.some(g => g.id === s.group_id) : s.student_id === me?.id))
  return { assigns, subs, subOf, reload, loaded }
}

const DAY = 86400000
const startOfDay = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime() }
type Bucket = 'now' | 'tomorrow' | 'week' | 'later'
const BUCKET: Record<Bucket, string> = { now: 'Cần làm ngay', tomorrow: 'Ngày mai', week: 'Tuần này', later: 'Sắp tới' }
function bucketOf(due: string | null): Bucket {
  if (!due) return 'later'
  const d = startOfDay(new Date(due)), today = startOfDay(new Date())
  if (d <= today) return 'now'
  if (d === today + DAY) return 'tomorrow'
  if (d <= today + 7 * DAY) return 'week'
  return 'later'
}
type T = 'todo' | 'done' | 'graded'
const kindOf = (a: Assign) => a.kind === 'worksheet' ? 'Phiếu học tập' : KIND_LABEL[a.kind]   // chỗ rộng nên ghi đủ, không "Phiếu HT"
const topicOf = (a: Assign) => a.source?.topic ?? a.subject ?? ''

/** Một bài tập: cả dòng bấm được (dùng ở Bài tập và Tổng quan) */
export function AssignRow({ a, s, onOpen }: { a: Assign; s?: Sub; onOpen: () => void }) {
  const todo = needsWork(a, s), d = dueLabel(a.due_at), late = todo && !!a.due_at && new Date(a.due_at).getTime() < Date.now()
  const [st, tone] = s?.status === 'graded' ? [`${fmtScore(s.score ?? 0)}/${fmtScore(a.max_score)}`, 'good'] : s?.status === 'returned' ? ['Làm lại', 'warn'] : s ? ['Đã nộp', 'info'] : [a.exam_id ? 'Chưa làm' : 'Chưa nộp', late ? 'warn' : '']
  return <button type="button" className="asrow" onClick={onOpen}>
    <span className="asname"><b>{a.title}</b><small>{[kindOf(a), topicOf(a), a.group_mode && 'Bài nhóm'].filter(Boolean).join(' · ')}</small></span>
    <span className={'asdue' + (late ? ' bad' : '')}>{!a.due_at ? 'Không có hạn' : todo && d.tone ? d.text.split(' · ')[0] : `Hạn ${fmtDM(new Date(a.due_at))}`}</span>
    <span className={'pill ' + tone}>{st}</span><span className="asgo" aria-hidden="true">›</span>
  </button>
}

// Màn Bài tập (chốt 17/12): tab Cần làm · Đã nộp · Đã chấm; bài quá hạn nằm đầu Cần làm, chữ đỏ, không tách tab để khỏi đếm hai lần
export function StudentAssignments({ studentId, orgId }: SProps) {
  const me = useMe(studentId)
  const { assigns, subOf, reload, loaded } = useMyWork(me)
  const [tab, setTab] = useState<T>('todo')
  const [q, setQ] = useState(''), [kind, setKind] = useState<string[]>([]), [topic, setTopic] = useState<string[]>([])
  const [open, setOpen] = useState<string | null>(() => handoff.take('student.assignment'))
  useBackClose(!!open, () => setOpen(null))
  if (!studentId) return <PageFrame><NoStudent /></PageFrame>
  if (!loaded || !me) return <PageFrame><p className="sub">Đang tải…</p></PageFrame>

  const cur = assigns.find(a => a.id === open)
  if (cur) return <PageFrame><ElView back="Bài tập" onBack={() => setOpen(null)} title={cur.title}
    sub={[kindOf(cur), topicOf(cur), cur.teachers?.full_name, needsWork(cur, subOf(cur)) ? dueLabel(cur.due_at).text : cur.due_at && `Hạn ${fmtDM(new Date(cur.due_at))}`, cur.group_mode && me.groups[0] && `Nộp chung ${me.groups[0].name}`].filter(Boolean).join(' · ')}>
    <div className="asview">
      {cur.instructions && <div className="answer">{cur.instructions}</div>}
      {cur.source && !cur.exam_id && <SheetCard key={cur.id} s={cur.source} id={cur.topic_item_id!} />}
      {cur.rubric && <RubricView rubric={cur.rubric} levels={subOf(cur)?.status === 'graded' ? subOf(cur)!.rubric_scores : null} />}
      {cur.exam_id ? <TestWork key={'t' + cur.id} a={cur} sub={subOf(cur)} me={me} onDone={reload} />
        : <SubmitWork key={'w' + cur.id} a={cur} sub={subOf(cur)} me={me} orgId={orgId} link onDone={reload} />}
    </div>
  </ElView></PageFrame>

  const inTab = (a: Assign, t: T) => { const x = subOf(a); return t === 'todo' ? needsWork(a, x) : !!x && !needsWork(a, x) && (x.status === 'graded') === (t === 'graded') }
  const n = (t: T) => assigns.filter(a => inTab(a, t)).length
  const base = assigns.filter(a => inTab(a, tab))
  const opts = (f: (a: Assign) => string, keep: string[]): [string, number][] => { const m = new Map<string, number>(keep.map(k => [k, 0])); base.forEach(a => { const v = f(a); if (v) m.set(v, (m.get(v) ?? 0) + 1) }); return [...m].sort((x, y) => x[0].localeCompare(y[0], 'vi')) }
  const kinds = opts(kindOf, kind), topics = opts(topicOf, topic)
  const text = q.trim().toLowerCase()
  const shown = base.filter(a => (!kind.length || kind.includes(kindOf(a))) && (!topic.length || topic.includes(topicOf(a))) && (!text || `${a.title} ${topicOf(a)}`.toLowerCase().includes(text)))
  // Bài thầy cô trả lại luôn nằm ở Cần làm ngay
  const bucket = (a: Assign): Bucket => subOf(a)?.status === 'returned' ? 'now' : bucketOf(a.due_at)
  const grouped = tab === 'todo' ? (Object.keys(BUCKET) as Bucket[]).map(b => [b, shown.filter(a => bucket(a) === b)] as const).filter(([, l]) => l.length) : [['all', shown] as const]

  return <PageFrame>
    <HeadTabs><Tabs<T> value={tab} onChange={setTab} items={[['todo', 'Cần làm', n('todo')], ['done', 'Đã nộp', n('done')], ['graded', 'Đã chấm', n('graded')]]} /></HeadTabs>
    {base.length > 0 && <div className="sttools">
      <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm bài tập" aria-label="Tìm bài tập" />
      {kinds.length > 1 && <ColFilter pin label="Loại bài" options={kinds} value={kind} onChange={setKind} />}
      {topics.length > 1 && <ColFilter pin label="Chủ đề" options={topics} value={topic} onChange={setTopic} />}
    </div>}
    {grouped.map(([b, list]) => <section key={b} className="aslist">
      {tab === 'todo' && <h3 className={'sthead' + (b === 'now' ? ' hot' : '')}>{BUCKET[b as Bucket]}</h3>}
      {list.map(a => <AssignRow key={a.id} a={a} s={subOf(a)} onOpen={() => { setOpen(a.id); window.scrollTo({ top: 0 }) }} />)}
    </section>)}
    {shown.length === 0 && <p className="asempty">{!assigns.length ? 'Thầy cô chưa giao bài tập nào.' : base.length ? 'Không có bài nào khớp bộ lọc.' : tab === 'todo' ? 'Em không còn bài nào cần làm.' : tab === 'done' ? 'Không có bài nào đang chờ chấm.' : 'Chưa có bài nào được chấm.'}</p>}
  </PageFrame>
}
