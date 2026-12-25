import { Icon } from '../../components/Icon'
import { AttachView, useQAttach } from '../../components/QuestionAttach'
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Tabs } from '../teacher/common'
import { PageFrame } from '../../components/PageFrame'
import { md } from '../ai'
import { openFile } from '../../lib/files'
import { courseGrades, courseSubjects, errText, groupLessons, letter, type Course, type Exam, type Lesson, type Topic } from './common'
import { CourseViewer, Due } from './CourseViewer'
import { useAudience } from './audience'
import { EssayAnswerView, EssayGrader, EssayInput, essayDone, isEssay, pts, type EssayAns, type EssayGrade } from './essay'
import { CourseCard } from '../../components/ContentCard'
import { useUnitName } from '../../components/OrgScope'

// Học sinh: E-learning & luyện thi — khoá học, đề luyện (có giờ), lịch sử và xem lại bài.
export type Paper = { attempt: string; deadline: string | null; title: string; questions: PQ[]; answers: Record<string, any> | null }
/** Câu trong đề; câu tự luận (272) có thêm điểm tối đa, cách trả lời, số chữ tối đa */
export type PQ = { id: string; stem: string; options: string[]; kind: string; points?: number; essay_mode?: 'text' | 'file' | 'both'; max_words?: number | null }
export type Result = { attempt: string; exam: string; score: number | null; correct: number | null; total: number | null; late: boolean; revealed: boolean; submitted_at: string | null
  answers: Record<string, any> | null; questions: (PQ & { answer?: number[]; explain?: string | null; rubric?: string })[]
  essay_status?: 'none' | 'pending' | 'graded'; essay_max?: number | null; essay_points?: number | null; essay_grades?: Record<string, EssayGrade> }
const answered = (q: PQ, a: unknown) => isEssay(q) ? essayDone(a) : !!(a as number[] | undefined)?.length
type Hist = { id: string; exam_id: string; score: number | null; correct: number | null; total: number | null; submitted_at: string | null; status: string; essay_status?: string; practice_exams: { title: string } | null }
export const EXAM_KEY = (a: string) => 'exam.answers.' + a

/** Đề đang làm / vừa nộp: điểm cần đạt, số lượt (217) và bài trong khoá (nếu mở từ khoá học) */
type Meta = { examId: string; pass_pct: number; max_attempts: number; tries: number; lesson: Lesson | null }

export default function StudentElearning({ studentId, orgId }: { studentId: string | null; orgId?: string | null }) {
  const [tab, setTab] = useState<'course' | 'exam' | 'hist'>('course')
  const [paper, setPaper] = useState<Paper | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [meta, setMeta] = useState<Meta | null>(null)
  const [err, setErr] = useState('')
  // Khoá / bài đang mở giữ ở đây để làm đề xong quay lại đúng bài
  const [open, setOpen] = useState<string | null>(null)
  const [lesson, setLesson] = useState<Lesson | null>(null)
  const [examKey, setExamKey] = useState(0)
  async function start(examId: string, from: Lesson | null = null) {
    setErr(''); setResult(null)
    const [{ data, error }, e, t] = await Promise.all([supabase.rpc('exam_start', { p_exam: examId }),
      supabase.from('practice_exams').select('pass_pct, max_attempts').eq('id', examId).maybeSingle(),
      supabase.from('exam_attempts').select('id', { count: 'exact', head: true }).eq('exam_id', examId).eq('student_id', studentId ?? '').is('assignment_id', null).eq('status', 'submitted')])
    // KDI / quản trị "Xem như học sinh" không phải học sinh thật: máy chủ từ chối làm bài (061), báo rõ thay vì lỗi thô (16/12)
    if (error) return setErr(/Chỉ học sinh/.test(error.message) ? 'Đây là chế độ xem thử: chỉ tài khoản học sinh mới làm được đề luyện.' : errText(error.message))
    setMeta({ examId, pass_pct: Number((e.data as any)?.pass_pct ?? 0), max_attempts: Number((e.data as any)?.max_attempts ?? 0), tries: t.count ?? 0, lesson: from })
    setPaper(data as Paper); window.scrollTo(0, 0)
  }
  async function review(attempt: string) {
    const { data, error } = await supabase.rpc('exam_result', { p_attempt: attempt })
    if (error) return setErr(errText(error.message))
    setPaper(null); setMeta(null); setResult(data as Result); window.scrollTo(0, 0)
  }
  async function submitted(r: Result) {
    setPaper(null); setResult(r); setExamKey(k => k + 1)
    // Bài đề luyện trong khoá: đạt điểm cần đạt thì ghi đã học
    const l = meta?.lesson
    if (l && studentId && r.essay_status !== 'pending' && resPct(r) >= (meta?.pass_pct ?? 0)) await supabase.from('course_progress').upsert({ lesson_id: l.id, student_id: studentId }, { ignoreDuplicates: true })
  }
  // Khung trang chuẩn (chốt 16/12): bỏ tiêu đề to kiểu cũ; danh sách có tab Khoá học · Luyện thi · Bài đã làm trong khung trắng,
  // trang khoá học / làm đề nằm trong khung không có tab (nút ← ở đầu trang khoá học)
  const TABS = ['course', 'exam', 'hist'] as const
  const frame = (body: React.ReactNode, tabs = false) => <PageFrame tabs={tabs ? ['Khoá học', 'Luyện thi', 'Bài đã làm'] : undefined} value={TABS.indexOf(tab)} onTab={i => setTab(TABS[i])}>{body}</PageFrame>
  if (!studentId) return frame(<p className="sub">Trang dành cho tài khoản học sinh.</p>)
  if (paper) return frame(<TakeExam paper={paper} meta={meta} onDone={submitted} onExit={() => setPaper(null)} />)
  if (result) return frame(<ResultView r={result} meta={meta} onBack={() => { setResult(null); setMeta(null) }} onRetry={meta && (!meta.max_attempts || meta.tries + 1 < meta.max_attempts) ? () => start(meta.examId, meta.lesson) : undefined} />)
  return frame(<>
    {err && <p className="msg">{err}</p>}
    {tab === 'course' ? <CourseList studentId={studentId} orgId={orgId} onExam={start} open={open} setOpen={setOpen} lesson={lesson} setLesson={setLesson} examKey={examKey} />
      : tab === 'exam' ? <ExamList studentId={studentId} onStart={id => start(id)} /> : <History studentId={studentId} onReview={review} />}
  </>, !open)
}
const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 0)
/** % của bài: có tự luận thì theo điểm (272), không thì theo số câu đúng */
const resPct = (r: Result) => r.essay_status && r.essay_status !== 'none' ? Math.round(Number(r.score ?? 0) * 10) : pct(r.correct ?? 0, r.total ?? 0)

function ExamList({ studentId, onStart }: { studentId: string; onStart: (id: string) => void }) {
  const [all, setAll] = useState<Exam[] | null>(null)
  const forMe = useAudience(studentId)
  const [mine, setMine] = useState<Hist[]>([])
  useEffect(() => {
    supabase.from('practice_exams').select('*').neq('status', 'draft').order('opens_at', { ascending: false }).then(({ data }) => setAll((data as Exam[]) ?? []))
    supabase.from('exam_attempts').select('id, exam_id, score, correct, total, submitted_at, status, essay_status').eq('student_id', studentId).is('assignment_id', null).order('started_at', { ascending: false }).then(({ data }) => setMine((data as Hist[]) ?? []))
  }, [studentId])
  const rows = all && forMe && all.filter(forMe)
  if (!rows) return <p className="sub">Đang tải…</p>
  const now = Date.now()
  return <>
    <MyReview studentId={studentId} exams={rows.filter(x => x.status === 'published' && !(x.closes_at && +new Date(x.closes_at) < now))} onStart={onStart} />
    <div className="examcards">
      {rows.map(x => {
        const tries = mine.filter(m => m.exam_id === x.id && m.status === 'submitted'), doing = mine.find(m => m.exam_id === x.id && m.status === 'in_progress')
        const best = tries.reduce((b, t) => t.score == null ? b : Math.max(b, Number(t.score)), -1), wait = tries.filter(t => t.essay_status === 'pending').length   // 272: bài chờ chấm tự luận chưa có điểm
        const closed = x.status === 'closed' || (x.closes_at && +new Date(x.closes_at) < now)
        const left = x.max_attempts ? x.max_attempts - tries.length : null
        return <section key={x.id} className="panel examcard">
          <b>{x.title}</b>
          <small>{[x.subjects?.length ? x.subjects.join(', ') : x.subject, x.grades?.length ? 'Khối ' + x.grades.join(', ') : x.grade ? 'Khối ' + x.grade : null, x.mode === 'random' ? `${x.criteria.count} câu` : `${x.question_ids.length} câu`, x.duration_min ? `${x.duration_min} phút` : 'Không giới hạn giờ'].filter(Boolean).join(' · ')}</small>
          {x.description && <p className="sub">{x.description}</p>}
          <div className="bar">
            <span>{best >= 0 ? <>Điểm cao nhất: <b>{best}</b> · {tries.length} lượt{wait ? ` · ${wait} chờ chấm` : ''}</> : wait ? <small>Chờ thầy cô chấm tự luận</small> : <small>Chưa làm</small>}{x.closes_at && <><br /><small>Hạn: {new Date(x.closes_at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })}</small></>}</span>
            {closed ? <span className="pill inactive">Đã đóng</span> : left === 0 && !doing ? <span className="pill">Hết lượt</span>
              : <button className="primary" onClick={() => onStart(x.id)}>{doing ? 'Làm tiếp' : tries.length ? 'Làm lại' : 'Bắt đầu'}</button>}
          </div>
        </section>
      })}
      {!rows.length && <p className="sub">Chưa có đề luyện nào dành cho em.</p>}
    </div>
  </>
}

// Chủ đề em cần ôn (elearning_my_review, 061): tỉ lệ đúng theo chủ đề trong các bài đã nộp; gợi ý đề luyện cùng môn / khối / chủ đề
type Review = { subject: string; grade: number | null; topic: string; answers: number; rate: number; last_at: string | null }
function MyReview({ studentId, exams, onStart }: { studentId: string; exams: Exam[]; onStart: (id: string) => void }) {
  const [rows, setRows] = useState<Review[] | null>(null)
  const [all, setAll] = useState(false)
  useEffect(() => { supabase.rpc('elearning_my_review', { p_student: studentId }).then(({ data }) => setRows((data as Review[]) ?? [])) }, [studentId])
  if (!rows?.length) return null
  const weak = rows.filter(r => Number(r.rate) < 70)
  const show = all ? rows : weak.slice(0, 6)
  // Đề phù hợp: cùng môn (và khối nếu có); đề ngẫu nhiên có chọn chủ đề thì phải gồm chủ đề này
  const match = (r: Review) => exams.find(x => x.subject === r.subject && (!x.grade || !r.grade || x.grade === r.grade)
    && (x.mode === 'fixed' || !x.criteria.topics?.length || x.criteria.topics.includes(r.topic)))
  return (
    <section className="panel review">
      <div className="bar"><h3>Chủ đề em cần ôn</h3>{rows.length > weak.slice(0, 6).length && <button className="xbtn" onClick={() => setAll(!all)}>{all ? 'Chỉ chủ đề cần ôn' : `Xem cả ${rows.length} chủ đề`}</button>}</div>
      <p className="sub">Theo các bài em đã nộp: chủ đề có tỉ lệ trả lời đúng dưới 70% nên ôn lại và luyện thêm.</p>
      {!weak.length && !all ? <p className="sub">Em đang làm tốt — tất cả chủ đề đều đúng từ 70% trở lên. Tiếp tục luyện tập nhé!</p>
        : <ul className="reviewlist">{show.map(r => { const ex = match(r)
          return <li key={r.subject + r.grade + r.topic}>
            <div><b>{r.topic}</b><small>{[r.subject, r.grade ? 'Khối ' + r.grade : null, `${r.answers} câu đã làm`].filter(Boolean).join(' · ')}</small></div>
            <span className="ibar"><i style={{ width: r.rate + '%', background: Number(r.rate) < 40 ? 'var(--bad)' : Number(r.rate) < 70 ? '#d98a12' : 'var(--ok)' }} /><b>{r.rate}%</b></span>
            {ex ? <button onClick={() => onStart(ex.id)} title={ex.title}>Luyện tập</button> : <small>Chưa có đề phù hợp</small>}
          </li> })}</ul>}
    </section>
  )
}

// Làm đề từng câu (chốt 15/12): câu hỏi ở giữa, bảng số câu bên phải (đã trả lời / đang xem / đánh dấu xem lại), Nộp bài ở bảng số câu
export function TakeExam({ paper, meta, onDone, onExit }: { paper: Paper; meta: Meta | null; onDone: (r: Result) => void; onExit: () => void }) {
  const att = useQAttach(paper.questions.map(q => q.id))
  const [ans, setAns] = useState<Record<string, any>>(() => {
    try { return JSON.parse(localStorage.getItem(EXAM_KEY(paper.attempt)) ?? 'null') ?? paper.answers ?? {} } catch { return paper.answers ?? {} }
  })
  const [left, setLeft] = useState<number | null>(paper.deadline ? +new Date(paper.deadline) - Date.now() : null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [i, setI] = useState(0)
  const [flag, setFlag] = useState<Set<string>>(new Set())
  const sent = useRef(false)
  useEffect(() => { try { localStorage.setItem(EXAM_KEY(paper.attempt), JSON.stringify(ans)) } catch { /* bỏ qua */ } }, [ans])
  async function submit(auto = false) {
    if (sent.current) return
    if (!auto && paper.questions.some(q => !answered(q, ans[q.id])) && !confirm('Còn câu chưa trả lời. Nộp bài?')) return
    sent.current = true; setBusy(true)
    const { data, error } = await supabase.rpc('exam_submit', { p_attempt: paper.attempt, p_answers: ans })
    setBusy(false)
    if (error) { sent.current = false; return setErr(/Failed to fetch|network/i.test(error.message) ? 'Mất mạng — bài làm vẫn lưu trên máy, bấm Nộp bài lại khi có mạng.' : errText(error.message)) }
    try { localStorage.removeItem(EXAM_KEY(paper.attempt)) } catch { /* bỏ qua */ }
    onDone(data as Result)
  }
  useEffect(() => {
    if (!paper.deadline) return
    const t = setInterval(() => { const l = +new Date(paper.deadline!) - Date.now(); setLeft(l); if (l <= 0) { clearInterval(t); submit(true) } }, 1000)
    return () => clearInterval(t)
  }, [])
  const qs = paper.questions, q = qs[i]
  const done = qs.filter(x => answered(x, ans[x.id])).length
  const mmss = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
  const tries = meta ? (meta.max_attempts ? `Lượt ${meta.tries + 1}/${meta.max_attempts}` : `Lượt ${meta.tries + 1}`) : ''
  return (
    <div className="elx">
      <div className="elx-head">
        <div><b>{paper.title}</b><small>{[`${qs.length} câu`, meta?.pass_pct ? `cần đạt ${meta.pass_pct}%` : '', tries].filter(Boolean).join(' · ')}</small></div>
        {left !== null && <span className={'timer' + (left < 60000 ? ' hot' : '')} role="timer" aria-live="off"><Icon n="clock" /> {mmss(left)}</span>}
        <button type="button" onClick={onExit} title="Bài làm lưu trên máy, vào lại làm tiếp được">Tạm rời</button>
      </div>
      {err && <p className="msg">{err}</p>}
      <div className="elx-grid">
        {q && <section className="panel elx-q">
          <small className="elx-no">Câu {i + 1}/{qs.length}{q.kind === 'multi' ? ' · chọn tất cả đáp án đúng' : isEssay(q) ? ` · Tự luận · ${pts(q.points ?? 1)} điểm · thầy cô chấm` : ''}</small>
          <p className="stem">{q.stem}</p>
          <AttachView list={att.get(q.id)} />
          {isEssay(q) ? <EssayInput attempt={paper.attempt} q={q} value={ans[q.id] as EssayAns | undefined} onChange={v => setAns(a => ({ ...a, [q.id]: v }))} />
          : <div className="choices">{q.options.map((o, k) => {
            const on = ans[q.id]?.includes(k)
            return <label key={k} className={on ? 'on' : ''}>
              <input type={q.kind === 'multi' ? 'checkbox' : 'radio'} name={q.id} checked={!!on} onChange={() => setAns(a => ({ ...a, [q.id]: q.kind === 'multi' ? (on ? (a[q.id] as number[]).filter(x => x !== k) : [...(a[q.id] ?? []), k]) : [k] }))} />
              <b>{letter(k)}</b><span>{o}</span></label>
          })}</div>}
          <div className="elx-foot">
            <button type="button" disabled={!i} onClick={() => setI(i - 1)}>‹ Câu trước</button>
            <button type="button" className={'linkbtn' + (flag.has(q.id) ? ' on' : '')} onClick={() => setFlag(f => { const n = new Set(f); if (n.has(q.id)) n.delete(q.id); else n.add(q.id); return n })}><Icon n="flag" size={13} /> {flag.has(q.id) ? 'Bỏ đánh dấu' : 'Đánh dấu xem lại'}</button>
            {i < qs.length - 1 ? <button type="button" className="primary" onClick={() => setI(i + 1)}>Câu tiếp ›</button> : <button type="button" className="primary" onClick={() => submit()} disabled={busy}>{busy ? 'Đang nộp…' : 'Nộp bài'}</button>}
          </div>
        </section>}
        <aside className="panel elx-side">
          <b>Câu hỏi</b>
          <div className="elx-nums">{qs.map((x, k) => <button type="button" key={x.id} onClick={() => setI(k)} aria-label={'Câu ' + (k + 1)}
            className={(k === i ? 'cur ' : '') + (flag.has(x.id) ? 'flag ' : answered(x, ans[x.id]) ? 'ans' : '')}>{k + 1}{isEssay(x) && <i className="tl">TL</i>}</button>)}</div>
          <small>{done}/{qs.length} đã trả lời{flag.size ? ` · ${flag.size} đánh dấu xem lại` : ''}</small>
          <button type="button" className="primary" onClick={() => submit()} disabled={busy}>{busy ? 'Đang nộp…' : 'Nộp bài'}</button>
        </aside>
      </div>
    </div>
  )
}

/** Từng câu của bài đã nộp: phương án đã chọn, đúng / sai và đáp án khi được xem */
/** grade: giáo viên chấm câu tự luận ngay trên bài (bài kiểm tra chủ đề, 272) */
export function ResultPaper({ r, grade }: { r: Result; grade?: () => void }) {
  const att = useQAttach(r.questions.map(q => q.id))
  return <ol className="paper">{r.questions.map(q => {
    if (isEssay(q)) { const g = r.essay_grades?.[q.id]
      return <li key={q.id} className="qessay">
        <p className="stem"><span className="pill">{g ? `${pts(g.pts)}/${pts(q.points ?? 1)} điểm` : r.essay_status === 'pending' ? 'Chờ chấm' : `Tự luận · ${pts(q.points ?? 1)} điểm`}</span> {q.stem}</p>
        <AttachView list={att.get(q.id)} />
        {grade ? <div className="egq"><EssayAnswerView a={r.answers?.[q.id] as EssayAns | undefined} />
          <EssayGrader attempt={r.attempt} q={q} grade={g} rubric={q.rubric} model={q.explain} onSaved={grade} /></div>
        : <EssayAnswerView a={r.answers?.[q.id] as EssayAns | undefined} />}
        {!grade && g?.note && <p className="sub"><Icon n="pencil" /> Nhận xét: {g.note}</p>}
        {r.revealed && q.explain && <p className="sub"><Icon n="bulb" /> Đáp án mẫu: {q.explain}</p>}
      </li> }
    const mine: number[] = r.answers?.[q.id] ?? [], right = q.answer ?? []
    const ok = r.revealed && mine.length === right.length && mine.every(x => right.includes(x))
    return <li key={q.id} className={r.revealed ? (ok ? 'qok' : 'qbad') : ''}>
      <p className="stem">{r.revealed && <span className={'pill ' + (ok ? 'active' : 'inactive')}>{ok ? 'Đúng' : 'Chưa đúng'}</span>} {q.stem}</p>
      <AttachView list={att.get(q.id)} />
      <div className="choices">{q.options.map((o, k) => <label key={k} className={(mine.includes(k) ? 'on ' : '') + (r.revealed && right.includes(k) ? 'right' : '')}>
        <input type={q.kind === 'multi' ? 'checkbox' : 'radio'} checked={mine.includes(k)} readOnly disabled /><b>{letter(k)}</b><span>{o}</span></label>)}</div>
      {r.revealed && q.explain && <p className="sub"><Icon n="bulb" /> {q.explain}</p>}
    </li>
  })}</ol>
}

export function ResultView({ r, meta, onBack, onRetry }: { r: Result; meta: Meta | null; onBack: () => void; onRetry?: () => void }) {
  const p = resPct(r), need = meta?.pass_pct ?? 0, ok = p >= need
  const left = meta?.max_attempts ? meta.max_attempts - meta.tries - 1 : null
  return (
    <div className="takeexam">
      <div className="examhead"><div><b>{r.exam}</b><small>{r.submitted_at ? 'Nộp lúc ' + new Date(r.submitted_at).toLocaleString('vi-VN') : ''}{r.late ? ' · quá giờ' : ''}</small></div>
        {r.essay_status === 'pending' ? <span className="bigscore pending">Chờ chấm</span> : <span className="bigscore">{r.score ?? '—'}<small>/10</small></span>}<button onClick={onBack}>{meta?.lesson ? 'Quay lại khoá học' : 'Quay lại'}</button></div>
      {meta && r.essay_status !== 'pending' && <div className={'panel elx-result ' + (ok ? 'ok' : 'bad')}>
        <span className="elx-ring">{p}%</span>
        <div><b>{need ? (ok ? 'Đạt' : 'Chưa đạt') : 'Đã nộp'}: {r.essay_status === 'graded' ? `${r.score}/10 điểm` : `đúng ${r.correct}/${r.total} câu`}</b>
          <small>{need ? `Cần đạt ${need}%. ` : ''}{ok ? (meta.lesson ? 'Bài này đã tính là học xong.' : '') : left === 0 ? 'Em đã hết lượt làm, nhờ thầy cô mở thêm.' : left !== null ? `Em còn ${left} lượt.` : 'Em làm lại được.'}</small></div>
        <span className="tools">{onRetry && !ok && <button type="button" onClick={onRetry}>Làm lại</button>}{meta.lesson && <button type="button" className="primary" onClick={onBack}>Học tiếp ›</button>}</span>
      </div>}
      <p>{r.essay_status && r.essay_status !== 'none'
        ? <>{r.total ? <>Trắc nghiệm đúng <b>{r.correct}</b>/{r.total} câu · </> : null}{r.essay_status === 'pending'
          ? <>Chờ thầy cô chấm {r.questions.filter(q => isEssay(q) && !r.essay_grades?.[q.id]).length || r.questions.filter(isEssay).length} câu tự luận, chấm xong em có điểm và được báo.</>
          : <>Tự luận <b>{pts(r.essay_points)}</b>/{pts(r.essay_max)} điểm.</>}</>
        : <>Đúng <b>{r.correct}</b>/{r.total} câu.</>}{!r.revealed && ' Thầy cô chưa cho xem đáp án của bài này.'}</p>
      <ResultPaper r={r} />
    </div>
  )
}

function History({ studentId, onReview }: { studentId: string; onReview: (a: string) => void }) {
  const [rows, setRows] = useState<Hist[] | null>(null)
  useEffect(() => { supabase.from('exam_attempts').select('id, exam_id, score, correct, total, submitted_at, status, essay_status, practice_exams(title)').eq('student_id', studentId).is('assignment_id', null).eq('status', 'submitted').order('submitted_at', { ascending: false }).then(({ data }) => setRows((data as any[]) ?? [])) }, [studentId])
  if (!rows) return <p className="sub">Đang tải…</p>
  return <div className="wrap"><table className="systable"><thead><tr><th>Đề</th><th className="num">Điểm</th><th>Nộp lúc</th><th /></tr></thead><tbody>
    {rows.map(h => <tr key={h.id}><td>{h.practice_exams?.title}</td><td className="num">{h.essay_status === 'pending' ? <span className="pill warn">Chờ chấm</span> : <><b>{h.score}</b> <small>({h.correct}/{h.total})</small></>}</td><td>{h.submitted_at && new Date(h.submitted_at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })}</td>
      <td><button data-rowopen onClick={() => onReview(h.id)}>Xem lại</button></td></tr>)}
    {!rows.length && <tr><td colSpan={4}>Em chưa làm đề nào.</td></tr>}
  </tbody></table></div>
}

// Khoá học của em (chốt 15/12): thẻ "Học tiếp" ở đầu (bài chưa học của khoá học gần nhất), các khoá dạng thẻ có tiến độ
function CourseList({ studentId, orgId, onExam, open, setOpen, lesson, setLesson, examKey }: { studentId: string; orgId?: string | null; onExam: (id: string, from: Lesson | null) => void
  open: string | null; setOpen: (id: string | null) => void; lesson: Lesson | null; setLesson: (l: Lesson | null) => void; examKey: number }) {
  const [all, setCourses] = useState<Course[] | null>(null)
  const forMe = useAudience(studentId), unitName = useUnitName()
  const [lessons, setLessons] = useState<Lesson[]>([])
  const [topics, setTopics] = useState<Topic[]>([])
  const [done, setDone] = useState<Map<string, string>>(new Map())
  const [st, setSt] = useState<'doing' | 'done' | 'new'>('doing')
  async function load() {
    const [c, l, p, t] = await Promise.all([supabase.from('courses').select('*').eq('status', 'published').order('created_at', { ascending: false }),
      supabase.from('course_lessons').select('*').order('position'), supabase.from('course_progress').select('lesson_id, done_at').eq('student_id', studentId),
      supabase.from('course_topics').select('*').order('position')])
    setCourses((c.data as Course[]) ?? []); setLessons((l.data as Lesson[]) ?? []); setTopics((t.data as Topic[]) ?? [])
    setDone(new Map(((p.data as any[]) ?? []).map(x => [x.lesson_id, x.done_at])))
  }
  useEffect(() => { load() }, [examKey, studentId])
  async function mark(l: Lesson, on: boolean) {
    if (on) { if (done.has(l.id)) return; setDone(d => new Map(d).set(l.id, new Date().toISOString())); await supabase.from('course_progress').upsert({ lesson_id: l.id, student_id: studentId }, { ignoreDuplicates: true }) }
    else { setDone(d => { const n = new Map(d); n.delete(l.id); return n }); await supabase.from('course_progress').delete().eq('lesson_id', l.id).eq('student_id', studentId) }
  }
  const courses = all && forMe && all.filter(forMe)
  if (!courses) return <p className="sub">Đang tải…</p>
  const doneSet = new Set(done.keys())
  const c = courses.find(x => x.id === open)
  if (c) {
    return <CourseViewer course={c} lessons={lessons.filter(l => l.course_id === c.id)} topics={topics.filter(t => t.course_id === c.id)} done={doneSet} studentId={studentId} examKey={examKey}
      onMark={mark} examAction={(l, x) => x && x.left === 0 && !x.passed ? <span className="pill">Hết lượt làm</span>
        : <button className="primary" onClick={() => onExam(l.exam_id!, l)}>{x?.tries ? 'Làm lại' : 'Làm đề'}</button>}
      lesson={lesson} onLesson={l => { setLesson(l); window.scrollTo(0, 0) }} onBack={() => { setOpen(null); setLesson(null) }} />
  }
  const info = courses.map(x => { const ls = lessons.filter(l => l.course_id === x.id), n = ls.filter(l => doneSet.has(l.id)).length
    const last = ls.reduce((m, l) => (done.get(l.id) ?? '') > m ? done.get(l.id)! : m, '')
    return { c: x, ls, n, last, state: ls.length && n >= ls.length ? 'done' : n ? 'doing' : 'new' } })
  // Học tiếp: khoá có bài học gần nhất mà chưa xong; bài tiếp theo là bài đầu tiên chưa học
  const go = info.filter(x => x.state === 'doing').sort((a, b) => b.last.localeCompare(a.last))[0]
  const goL = go && groupLessons(go.ls, topics.filter(t => t.course_id === go.c.id)).flatMap(g => g.lessons).find(l => !doneSet.has(l.id))
  const cnt = (k: string) => info.filter(x => x.state === k).length
  const tab = cnt(st) ? st : (['doing', 'new', 'done'] as const).find(k => cnt(k)) ?? 'doing'
  return (
    <div className="elhome">
      {go && goL && <button type="button" className="panel elgo" onClick={() => { setOpen(go.c.id); setLesson(goL) }}>
        <span className="elgo-ic"><Icon n={goL.kind === 'video' ? 'film' : goL.kind === 'exam' ? 'clipboard' : 'book'} size={28} /></span>
        <span className="elgo-txt"><small>Học tiếp</small><b>{go.c.title} · {goL.title}</b>
          <span className="elgo-bar"><span className="progress"><i style={{ width: pct(go.n, go.ls.length) + '%' }} /></span><small>{pct(go.n, go.ls.length)}% khoá học</small></span></span>
        <span className="primary btnlink">Tiếp tục ›</span>
      </button>}
      {courses.length > 0 && <Tabs value={tab} onChange={setSt} items={[['doing', 'Đang học', cnt('doing')], ['new', 'Được giao, chưa bắt đầu', cnt('new')], ['done', 'Đã hoàn thành', cnt('done')]]} />}
      <div className="coursegrid">
        {info.filter(x => x.state === tab).map(({ c: x, ls, n }) => <CourseCard key={x.id} title={x.title} cover={x.cover_url} subjects={courseSubjects(x)} grades={courseGrades(x)} lessons={ls.length}
          unit={unitName(x.org_id)} mine={x.org_id === orgId} onOpen={() => setOpen(x.id)} foot={<span className="elfoot">
            <span className="progress"><i style={{ width: pct(n, ls.length) + '%' }} /></span>
            <small>{n ? `${pct(n, ls.length)}% · ${n}/${ls.length} bài` : 'Chưa bắt đầu'} <Due c={x} finished={!!ls.length && n >= ls.length} /></small></span>} />)}
        {!courses.length && <p className="sub">Chưa có khoá học nào dành cho em.</p>}
      </div>
    </div>
  )
}
