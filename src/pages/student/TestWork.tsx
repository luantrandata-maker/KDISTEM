// Bài kiểm tra làm trên máy thầy cô đã giao (234, chốt 17/12): điều kiện làm bài, nút Bắt đầu, điểm và xem lại bài. Dùng ở Chủ đề và Bài tập.
// Máy chủ giữ giờ, số lượt, chấm điểm và ghi bài nộp; bài đang làm lưu tạm trên máy (như Luyện thi).
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useBackClose } from '../../lib/history'
import { fmtScore } from '../../lib/workFiles'
import { fmtDateTime } from '../teacher/common'
import { errText } from '../elearning/common'
import { EXAM_KEY, ResultView, TakeExam, type Paper, type Result } from '../elearning/Student'
import type { Me } from './common'
import type { Assign, Sub } from './Assignments'

type Try = { id: string; status: string; essay_status?: string; score: number | null; correct: number | null; total: number | null; started_at: string; submitted_at: string | null; deadline: string | null }

export function TestWork({ a, sub, me, onDone }: { a: Assign; sub?: Sub; me: Me; onDone: () => Promise<void> | void }) {
  const [tries, setTries] = useState<Try[] | null>(null)
  const [paper, setPaper] = useState<Paper | null>(null), [result, setResult] = useState<Result | null>(null)
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const load = async () => {
    const { data, error } = await supabase.from('exam_attempts').select('id, status, essay_status, score, correct, total, started_at, submitted_at, deadline').eq('assignment_id', a.id).eq('student_id', me.id).order('started_at')
    if (error) setErr('Chưa tải được các lần làm. Em tải lại trang giúp nhé.')
    setTries((data ?? []) as Try[])
  }
  useEffect(() => { load() }, [a.id, me.id])   // eslint-disable-line react-hooks/exhaustive-deps
  useBackClose(!!(paper || result), () => { setPaper(null); setResult(null); load() })   // ở đây, không ở Overlay: lớp phủ gắn vào là mở ngay
  if (paper || result) return <Overlay>
    {paper ? <TakeExam paper={paper} meta={null} onExit={() => { setPaper(null); load() }} onDone={async r => { setPaper(null); setResult(r); await Promise.all([load(), onDone()]) }} />
      : <ResultView r={result!} meta={null} onBack={() => setResult(null)} />}
  </Overlay>
  if (!tries) return <p className="sub">{err || 'Đang tải…'}</p>

  const back = sub?.status === 'returned', redo = sub?.redo_from ? +new Date(sub.redo_from) : 0
  const cur = tries.filter(t => +new Date(t.started_at) >= redo), done = cur.filter(t => t.status === 'submitted'), old = tries.length - cur.length
  const doing = cur.find(t => t.status === 'in_progress'), live = doing && (!doing.deadline || +new Date(doing.deadline) > Date.now())
  const max = a.max_attempts ?? 1, left = max ? max - done.length - (doing && !live ? 1 : 0) : null
  const over = !!a.due_at && +new Date(a.due_at) < Date.now() && !(redo && redo > +new Date(a.due_at)), closed = a.status !== 'open'
  const can = !closed && (live || (!over && (left === null || left > 0)))

  async function start() {
    if (busy) return
    if (!live && a.duration_min && !confirm(`Bắt đầu làm bài? Em có ${a.duration_min} phút, đồng hồ chạy ngay khi mở đề.`)) return
    setBusy(true); setErr('')
    // Lượt trước hết giờ mà chưa nộp (mất mạng, tắt máy): nộp phần đã lưu trên máy rồi mới mở lượt mới
    if (doing && !live) await flush(doing)
    const { data, error } = await supabase.rpc('assignment_exam_start', { p_assignment: a.id })
    setBusy(false)
    if (error) { setErr(/Chỉ học sinh/.test(error.message) ? 'Đây là chế độ xem thử: chỉ tài khoản học sinh mới làm được bài.' : errText(error.message)); load(); return }
    setPaper(data as Paper)
  }
  async function flush(t: Try) {
    let saved: unknown = null
    try { saved = JSON.parse(localStorage.getItem(EXAM_KEY(t.id)) ?? 'null') } catch { /* không có bài lưu trên máy */ }
    await supabase.rpc('exam_submit', { p_attempt: t.id, p_answers: saved ?? {} })
  }
  async function sendLate() {
    setBusy(true); await flush(doing!); await Promise.all([load(), onDone()]); setBusy(false)
  }
  async function review(id: string) {
    const { data, error } = await supabase.rpc('exam_result', { p_attempt: id })
    if (error) return setErr(errText(error.message))
    setResult(data as Result)
  }

  const facts = [a.source?.questions && `${a.source.questions} câu`, a.duration_min ? `${a.duration_min} phút` : 'Không giới hạn giờ', max ? `làm ${max} lần` : 'làm nhiều lần'].filter(Boolean).join(' · ')
  return <section className="wkbox">
    <div className="wkhead"><h4>{sub?.status === 'graded' ? 'Kết quả của em' : 'Làm bài trên máy'}</h4>{sub?.status === 'graded' && sub.score != null && <b className="wkscore">{fmtScore(sub.score)}/{fmtScore(a.max_score)}</b>}</div>
    <p className="sub">{facts}</p>
    {back && <p className="warnline">Thầy cô cho em làm lại{old > 0 ? ', các lần làm trước không tính' : ''}.</p>}
    {sub?.feedback && <p><b>Nhận xét:</b> {sub.feedback}</p>}
    {done.length > 0 && <div className="twtries">{done.map((t, n) => <div key={t.id}><span>Lần {n + 1}</span><b>{t.essay_status === 'pending' ? 'Chờ chấm tự luận' : t.essay_status === 'graded' ? `${fmtScore(t.score ?? 0)}/10 điểm` : `${t.correct}/${t.total} câu đúng`}</b><span className="sub">{t.submitted_at && fmtDateTime(t.submitted_at)}</span>
      <button type="button" className="linkbtn" onClick={() => review(t.id)}>Xem bài làm</button></div>)}</div>}
    {err && <p className="msg" role="alert">{err}</p>}
    {doing && !live && !can && <div className="wkadd"><span className="sub">Hết giờ mà em chưa bấm nộp.</span><button type="button" className="primary" disabled={busy} onClick={sendLate}>{busy ? 'Đang nộp…' : 'Nộp phần đã làm'}</button></div>}
    {can ? <div className="wkadd"><button type="button" className="primary" disabled={busy} onClick={start}>{busy ? 'Đang mở…' : live ? 'Làm tiếp' : done.length ? 'Làm lại' : 'Bắt đầu làm'}</button>
      {left !== null && max > 1 && !live && <span className="sub">Còn {left} lần</span>}</div>
      : <p className="sub">{closed ? 'Thầy cô đã đóng bài này.' : over ? (done.length ? 'Đã hết hạn làm bài.' : 'Đã hết hạn làm bài. Em báo thầy cô nếu chưa kịp làm.') : 'Em đã làm hết số lần.'}</p>}
  </section>
}

/** Phủ cả cửa sổ khi làm bài / xem lại. Back của trình duyệt chỉ đóng lớp này (bài đang làm vẫn lưu trên máy); Esc không có tác dụng (role=dialog) */
function Overlay({ children }: { children: React.ReactNode }) {
  return <div className="testwrap" role="dialog" aria-modal="true" aria-label="Bài kiểm tra">{children}</div>
}
