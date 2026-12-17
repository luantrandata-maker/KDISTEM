import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { KIND_LABEL, dueLabel, handoff, Tabs } from '../teacher/common'
import { mayLeave } from '../../lib/leaveGuard'
import { SProps, NoStudent, useMe, type Me } from './common'
import { RubricView, type Rubric } from '../teacher/rubric'
import { SubmitWork } from './SubmitWork'
import { SheetCard, type SheetSource } from './StemTopics'
import { fmtScore, type WorkFile } from '../../lib/workFiles'

export type Assign = {
  id: string; title: string; kind: string; subject: string | null; instructions: string | null; max_score: number; group_mode: boolean
  opens_at: string; due_at: string | null; status: string; topic_id: string | null; teachers: { full_name: string } | null; rubric?: Rubric | null
  /** Phiếu học tập của chủ đề (231): mã phiếu + nội dung chụp lúc giao */
  topic_item_id: string | null; source: SheetSource | null
}
export type Sub = { id: string; assignment_id: string; student_id: string | null; group_id: string | null; content: string | null; attachment_url: string | null
  submitted_at: string; status: string; score: number | null; feedback: string | null; rubric_scores?: (number | null)[] | null; files: WorkFile[] | null; resubmitted_at: string | null }
/** Học sinh còn phải làm: bài đang mở mà chưa nộp, hoặc thầy cô trả lại */
export const needsWork = (a: Assign, s?: Sub) => a.status === 'open' && (!s || s.status === 'returned')

// Bài tập của lớp + bài nộp của học sinh (cá nhân hoặc nhóm)
export function useMyWork(me: Me | null) {
  const [assigns, setAssigns] = useState<Assign[]>([])
  const [subs, setSubs] = useState<Sub[]>([])
  async function reload() {
    if (!me?.class_id) return
    const gids = me.groups.map(g => g.id)
    const [a, s] = await Promise.all([
      supabase.from('assignments').select('id, title, kind, subject, instructions, max_score, group_mode, opens_at, due_at, status, topic_id, rubric, topic_item_id, source, teachers(full_name)')
        .eq('class_id', me.class_id).neq('status', 'draft').order('due_at', { ascending: true, nullsFirst: false }),
      supabase.from('submissions').select('id, assignment_id, student_id, group_id, content, attachment_url, submitted_at, status, score, feedback, rubric_scores, files, resubmitted_at')
        .or([`student_id.eq.${me.id}`, ...(gids.length ? [`group_id.in.(${gids.join(',')})`] : [])].join(',')),
    ])
    setAssigns((a.data as unknown as Assign[]) ?? []); setSubs((s.data as Sub[]) ?? [])
  }
  useEffect(() => { reload() }, [me?.id, me?.groups.length])
  const subOf = (a: Assign) => subs.find(s => s.assignment_id === a.id && (a.group_mode ? me?.groups.some(g => g.id === s.group_id) : s.student_id === me?.id))
  return { assigns, subs, subOf, reload }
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
type T = 'todo' | 'done' | 'late'

export function StudentAssignments({ studentId, orgId }: SProps) {
  const me = useMe(studentId)
  const { assigns, subOf, reload } = useMyWork(me)
  const [tab, setTab] = useState<T>('todo')
  const [subject, setSubject] = useState('')
  const [open, setOpen] = useState<string | null>(() => handoff.take('student.assignment'))

  const cur = assigns.find(a => a.id === open)

  if (!studentId) return <NoStudent />
  const now = Date.now()
  const isLate = (a: Assign) => needsWork(a, subOf(a)) && !!a.due_at && new Date(a.due_at).getTime() < now
  const base = assigns.filter(a => !subject || a.subject === subject)
  const lists: Record<T, Assign[]> = {
    todo: base.filter(a => needsWork(a, subOf(a))),
    done: base.filter(a => !!subOf(a) && !needsWork(a, subOf(a))),
    late: base.filter(isLate),
  }

  const subjects = [...new Set(assigns.map(a => a.subject).filter(Boolean))] as string[]
  const shown = lists[tab]
  const grouped = tab === 'todo'
    ? (Object.keys(BUCKET) as Bucket[]).map(b => [b, shown.filter(a => bucketOf(a.due_at) === b)] as const).filter(([, l]) => l.length)
    : [['all', shown] as const]

  return (
    <>
      <div className="bar">
        <Tabs<T> value={tab} onChange={setTab} items={[['todo', 'Cần làm', lists.todo.length], ['done', 'Đã nộp', lists.done.length], ['late', 'Quá hạn', lists.late.length]]} />
        <select value={subject} onChange={e => setSubject(e.target.value)} aria-label="Lọc môn"><option value="">Tất cả môn</option>{subjects.map(s => <option key={s}>{s}</option>)}</select>
      </div>
      {cur && me && (
        <section className="panel workbox">
          <div className="bar"><span><span className={'kind ' + cur.kind}>{KIND_LABEL[cur.kind]}</span> <b>{cur.title}</b></span>
            <button type="button" onClick={() => { if (mayLeave()) setOpen(null) }} className="xclose" aria-label="Đóng" title="Đóng">✕</button></div>
          <small>{[cur.subject, cur.teachers?.full_name, dueLabel(cur.due_at).text, cur.group_mode && me.groups[0] && `Nộp chung ${me.groups[0].name}`].filter(Boolean).join(' · ')}</small>
          {cur.instructions && <div className="answer">{cur.instructions}</div>}
          {cur.source && <SheetCard key={cur.id} s={cur.source} id={cur.topic_item_id!} />}
          {cur.rubric && <RubricView rubric={cur.rubric} levels={subOf(cur)?.status === 'graded' ? subOf(cur)!.rubric_scores : null} />}
          <SubmitWork key={'w' + cur.id} a={cur} sub={subOf(cur)} me={me} orgId={orgId} link onDone={reload} />
        </section>
      )}

      {grouped.map(([b, list]) => (
        <section key={b} className="worksec">
          {tab === 'todo' && <h3 className={b === 'now' ? 'hot' : ''}>{BUCKET[b as Bucket]} <span className="count">{list.length}</span></h3>}
          {list.map(a => {
            const s = subOf(a); const due = dueLabel(a.due_at)
            return (
              <div className="workrow" key={a.id}>
                <div><b>{a.title}</b><br />
                  <small><span className={'kind ' + a.kind}>{KIND_LABEL[a.kind]}</span> {a.subject}{a.group_mode ? ' · Bài nhóm' : ''} · </small>
                  <small className={'due ' + (s ? '' : due.tone)}>{due.text}</small></div>
                {s?.status === 'graded' ? <span className="pill active">{fmtScore(s.score ?? 0)}/{fmtScore(a.max_score)}</span>
                  : s?.status === 'returned' ? <span className="pill warn">Trả lại</span> : s ? <span className="pill maintenance">Đã nộp</span> : null}
                <button className={needsWork(a, s) ? 'primary' : ''} onClick={() => { if (mayLeave()) { setOpen(a.id); window.scrollTo({ top: 0 }) } }}>{s?.status === 'graded' ? 'Xem điểm' : s?.status === 'returned' ? 'Làm lại →' : s ? 'Xem / sửa' : a.status === 'open' ? 'Làm bài →' : 'Xem'}</button>
              </div>
            )
          })}
        </section>
      ))}
      {shown.length === 0 && <p className="sub">{tab === 'todo' ? 'Em đã làm hết bài tập. Giỏi lắm! 🎉' : 'Không có bài nào.'}</p>}
    </>
  )
}
