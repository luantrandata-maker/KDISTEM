// Chấm một bài của một lớp (231, chốt 17/12): danh sách học sinh (nhóm) · ảnh / PDF bài nộp · điểm và nhận xét, trên cùng một màn.
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { ElView } from '../../components/ElView'
import { FileViewer } from '../../components/FileViewer'
import { Icon } from '../../components/Icon'
import { StatusSwitch } from '../../components/StatusSwitch'
import { mayLeave, useLeaveGuard } from '../../lib/leaveGuard'
import { fmtScore, isLate, isPdf, workFileUrls, type WorkFile } from '../../lib/workFiles'
import { fmtDateTime, fmtDM } from './common'
import { ResultPaper, type Result } from '../elearning/Student'
import { RubricGrader, RubricSummary, type Rubric } from './rubric'

type Info = { exam_id: string | null; max_attempts: number | null; id: string; title: string; class_id: string; group_mode: boolean; due_at: string | null; max_score: number; status: string; rubric: Rubric | null; classes: { name: string } | null }
type Sub = { id: string; student_id: string | null; group_id: string | null; content: string | null; attachment_url: string | null; files: WorkFile[] | null
  submitted_at: string; resubmitted_at: string | null; redo_from: string | null; status: string; score: number | null; feedback: string | null; rubric_scores: (number | null)[] | null }
/** Một lượt làm bài kiểm tra trên máy (234) */
type Try = { id: string; student_id: string; status: string; correct: number | null; total: number | null; started_at: string; submitted_at: string | null; late: boolean; essay_status?: string; score?: number | null }
type Who = { id: string; name: string; sub?: string }

function stateOf(s: Sub | undefined, due: string | null): [string, string] {
  if (!s) return ['Chưa nộp', '']
  if (s.status === 'graded') return [fmtScore(s.score ?? 0), 'good']
  if (s.status === 'returned') return ['Đã trả lại', '']
  return isLate(s.submitted_at, due) ? ['Nộp trễ', 'warn'] : ['Chờ chấm', 'info']
}

export function GradeBoard({ id, back, onBack }: { id: string; back: string; onBack: () => void }) {
  const [a, setA] = useState<Info | null>(null)
  const [who, setWho] = useState<Who[]>([])
  const [subs, setSubs] = useState<Sub[] | null>(null)
  const [tries, setTries] = useState<Try[]>([])   // bài làm trên máy: các lượt của cả lớp
  const [cur, setCur] = useState<string | null>(null)
  const [f, setF] = useState<{ score: string; feedback: string; levels: (number | null)[] }>({ score: '', feedback: '', levels: [] })
  const [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(''), [err, setErr] = useState('')
  const scoreRef = useRef<HTMLInputElement>(null)
  useLeaveGuard(dirty)

  const loadSubs = async () => {
    const { data, error } = await supabase.from('submissions').select('id, student_id, group_id, content, attachment_url, files, submitted_at, resubmitted_at, redo_from, status, score, feedback, rubric_scores').eq('assignment_id', id)
    if (error) setErr('Chưa tải được bài nộp. Hãy tải lại trang.')
    const t = await supabase.from('exam_attempts').select('id, student_id, status, correct, total, started_at, submitted_at, late, essay_status, score').eq('assignment_id', id).order('started_at')
    setTries((t.data ?? []) as Try[])
    const l = (data ?? []) as Sub[]; setSubs(l); return l
  }
  useEffect(() => { (async () => {
    const { data } = await supabase.from('assignments').select('id, title, class_id, group_mode, due_at, max_score, status, rubric, exam_id, max_attempts, classes(name)').eq('id', id).maybeSingle()
    if (!data) { setErr('Không tìm thấy bài này (có thể đã bị xoá).'); return }
    const x = data as unknown as Info
    const [list, l] = await Promise.all([
      x.group_mode ? supabase.from('student_groups').select('id, name, student_group_members(students(full_name))').eq('class_id', x.class_id)
          .then(({ data: g }) => ((g ?? []) as unknown as { id: string; name: string; student_group_members: { students: { full_name: string } | null }[] }[])
            .sort((p, q) => p.name.localeCompare(q.name, 'vi', { numeric: true })).map(v => ({ id: v.id, name: v.name, sub: v.student_group_members.map(m => m.students?.full_name).filter(Boolean).join(', ') })))
        : supabase.from('students').select('id, full_name, status').eq('class_id', x.class_id).order('student_code')
          .then(({ data: s }) => ((s ?? []) as { id: string; full_name: string; status: string | null }[]).filter(v => (v.status ?? 'studying') === 'studying').map(v => ({ id: v.id, name: v.full_name }))),
      loadSubs(),
    ])
    // Học sinh đã chuyển lớp nhưng có bài nộp thì vẫn hiện
    const miss = l.filter(s => s.student_id && !list.some(w => w.id === s.student_id)).map(s => s.student_id!)
    const more = miss.length ? (((await supabase.from('students').select('id, full_name').in('id', miss)).data ?? []) as { id: string; full_name: string }[]).map(v => ({ id: v.id, name: v.full_name, sub: 'Không còn ở lớp' })) : []
    const all: Who[] = [...list, ...more]
    if (!l.length) { const { data: ov } = await supabase.from('assignment_overview').select('submitted_count').eq('id', id).maybeSingle()
      if ((ov as { submitted_count: number } | null)?.submitted_count) { setErr('Tài khoản này không xem được bài nộp. Chỉ giáo viên của lớp và Ban giám hiệu xem được bài của học sinh.'); return } }
    setWho(all); setA(x)
    const first = all.find(w => l.some(s => ownerOf(s) === w.id && s.status === 'submitted')) ?? all.find(w => l.some(s => ownerOf(s) === w.id)) ?? all[0]
    open(first?.id ?? null, l)
  })() }, [id])   // eslint-disable-line react-hooks/exhaustive-deps

  const ownerOf = (s: Sub) => s.student_id ?? s.group_id
  const subOf = (w: string | null, l = subs) => l?.find(s => ownerOf(s) === w)
  function open(w: string | null, l = subs) {
    const s = subOf(w, l)
    setCur(w); setF({ score: s?.score != null ? fmtScore(s.score) : '', feedback: s?.status === 'submitted' ? '' : s?.feedback ?? '', levels: s?.rubric_scores ?? [] }); setDirty(false); setErr('')
  }
  const pick = (w: string) => { if (w !== cur && mayLeave()) { setMsg(''); open(w) } }
  const s = subOf(cur), me = who.find(w => w.id === cur)
  const n = useMemo(() => ({ done: subs?.filter(x => x.status !== 'returned').length ?? 0, wait: subs?.filter(x => x.status === 'submitted').length ?? 0,
    avg: (g => g.length ? fmtScore(Math.round(10 * g.reduce((p, x) => p + Number(x.score), 0) / g.length) / 10) : '')((subs ?? []).filter(x => x.status === 'graded' && x.score != null)) }), [subs])

  async function patch(body: Record<string, unknown>, note: string, next: boolean) {
    if (!s || busy) return
    setBusy(true); setErr('')
    // Kèm thời điểm nộp: học sinh vừa sửa bài trong lúc đang chấm thì không chấm nhầm bản cũ
    const q = supabase.from('submissions').update(body).eq('id', s.id).eq('submitted_at', s.submitted_at)
    const { data, error } = await (s.resubmitted_at ? q.eq('resubmitted_at', s.resubmitted_at) : q.is('resubmitted_at', null)).select('id')
    if (error || !data?.length) {
      const l = error ? null : await loadSubs(), x = l && subOf(cur, l); setBusy(false)
      return setErr(error?.code === '22023' ? error.message : x && (x.submitted_at !== s.submitted_at || x.resubmitted_at !== s.resubmitted_at) ? 'Học sinh vừa sửa bài nộp. Đã tải bản mới, xem lại rồi lưu điểm.' : 'Không lưu được. Chỉ giáo viên của lớp chấm được bài này.')
    }
    const l = await loadSubs(); setBusy(false); setDirty(false)
    const i = who.findIndex(w => w.id === cur), order = [...who.slice(i + 1), ...who.slice(0, i)]
    const to = next ? order.find(w => l.some(x => ownerOf(x) === w.id && x.status === 'submitted')) : undefined
    setMsg(note + (next && !to && !a?.exam_id ? ' Không còn bài nào chờ chấm.' : ''))
    open(to?.id ?? cur, l); if (to) scoreRef.current?.focus()
  }
  function save() {
    if (!a || !s) return
    const feedback = f.feedback.trim() || null
    if (a.rubric) {
      if (f.levels.length !== a.rubric.criteria.length || f.levels.some(l => !l)) return setErr(`Chọn mức cho đủ ${a.rubric.criteria.length} tiêu chí.`)
      return patch({ rubric_scores: f.levels, feedback }, `Đã chấm ${me?.name}.`, true)
    }
    const v = Number(f.score.trim().replace(',', '.'))
    if (!f.score.trim() || Number.isNaN(v) || v < 0 || v > Number(a.max_score)) return setErr(`Điểm phải từ 0 đến ${fmtScore(a.max_score)}.`)
    patch({ score: v, feedback }, a.exam_id ? `Đã lưu cho ${me?.name}.` : `Đã chấm ${me?.name}.`, !a.exam_id)
  }
  const giveBack = () => {
    if (!f.feedback.trim()) return setErr(a?.exam_id ? 'Ghi nhận xét để học sinh biết vì sao làm lại.' : 'Ghi nhận xét để học sinh biết cần làm lại phần nào.')
    if (s?.status === 'graded' && !confirm(a?.exam_id ? 'Cho học sinh làm lại? Điểm và các lần làm trước không tính nữa.' : 'Bài này đã chấm. Trả lại thì điểm hiện tại bị xoá. Tiếp tục?')) return
    patch({ status: 'returned', feedback: f.feedback.trim() }, a?.exam_id ? `Đã cho ${me?.name} làm lại.` : `Đã trả bài cho ${me?.name}.`, true)
  }
  const setStatus = async (status: string) => {
    const { error } = await supabase.from('assignments').update({ status }).eq('id', id)
    if (error) return 'Không đổi được trạng thái bài.'
    setA(x => x && { ...x, status })
  }
  const edit = (p: Partial<typeof f>) => { setF({ ...f, ...p }); setDirty(true); setErr('') }

  if (!a || !subs) return <ElView back={back} onBack={onBack} title="Chấm bài">{err ? <p className="msg" role="alert">{err}</p> : <p className="sub">Đang tải…</p>}</ElView>
  return <ElView back={back} onBack={onBack} title={`${a.title} · ${a.classes?.name ?? ''}`}
    sub={[`${n.done}/${who.length} đã ${a.exam_id ? 'làm' : 'nộp'}`, !a.exam_id && `${n.wait} chờ chấm`, n.avg && `Điểm trung bình ${n.avg}/${fmtScore(a.max_score)}`, a.due_at && `Hạn ${fmtDM(new Date(a.due_at))}`].filter(Boolean).join(' · ')}
    actions={a.status !== 'draft' && <StatusSwitch now={a.status === 'open' ? 'Đang mở' : 'Đã đóng'} tone={a.status === 'open' ? 'ok' : 'off'} onError={setErr}
      steps={a.status === 'open' ? [{ label: 'Đóng bài', tone: 'stop', confirm: 'Đóng bài? Học sinh không nộp và không sửa bài được nữa.', run: () => setStatus('closed') }] : [{ label: 'Mở lại', run: () => setStatus('open') }]} />}>
    <div className={'gbgrid' + (a.rubric ? ' rub' : '')}>
      <div className="gblist" role="listbox" aria-label={a.group_mode ? 'Nhóm' : 'Học sinh'}>
        {who.map(w => { const [l, tone] = a.exam_id && subOf(w.id)?.status !== 'graded' && tries.some(t => t.student_id === w.id && t.status === 'in_progress') ? ['Đang làm', 'info'] : a.exam_id && tries.some(t => t.student_id === w.id && t.essay_status === 'pending') ? ['Chờ chấm', 'warn'] : a.exam_id && !subOf(w.id) ? ['Chưa làm', ''] : stateOf(subOf(w.id), a.due_at)
          return <button key={w.id} type="button" role="option" aria-selected={w.id === cur} className={w.id === cur ? 'on' : ''} onClick={() => pick(w.id)}>
            <span><b>{w.name}</b>{w.sub && <small className="sub" title={w.sub}>{w.sub}</small>}</span><i className={'pill ' + tone}>{l}</i></button> })}
        {!who.length && <p className="sub">{a.group_mode ? 'Lớp chưa chia nhóm. Chia nhóm ở màn Bài tập.' : 'Lớp chưa có học sinh.'}</p>}
      </div>
      <div className="gbwork">{a.exam_id ? (tries.some(t => t.student_id === cur) ? <Tests key={cur} list={tries.filter(t => t.student_id === cur)} from={s?.redo_from ?? null} onGraded={loadSubs} /> : <div className="gbnone"><p className="sub">{me ? `${me.name} chưa làm bài.` : 'Lớp chưa có học sinh.'}</p></div>)
        : s ? <Work key={s.id + (s.resubmitted_at ?? s.submitted_at)} s={s} due={a.due_at} onStale={loadSubs} />
        : <div className="gbnone"><p className="sub">{me ? `${me.name} chưa nộp bài.` : 'Chưa có bài nộp.'}</p></div>}</div>
      <form className="gbform" onSubmit={e => { e.preventDefault(); save() }}>
        {s && <>
          {a.rubric ? <RubricGrader rubric={a.rubric} max={Number(a.max_score)} levels={f.levels} onChange={levels => edit({ levels })} />
            : <label className="field"><span>Điểm</span><span className="gbscore"><input ref={scoreRef} inputMode="decimal" autoComplete="off" value={f.score} onChange={e => edit({ score: e.target.value })} aria-label={`Điểm trên ${fmtScore(a.max_score)}`} /><small>/ {fmtScore(a.max_score)}</small></span></label>}
          <label className="field"><span>Nhận xét</span><textarea rows={5} maxLength={4000} value={f.feedback} onChange={e => edit({ feedback: e.target.value })} /></label>
          {s.status === 'submitted' && s.feedback && <p className="sub">Nhận xét lần trước: {s.feedback}</p>}
          {s.status === 'returned' && <p className="sub">Đang chờ học sinh làm lại.</p>}
        </>}
        {err && <p className="msg" role="alert">{err}</p>}
        {s && <div className="gbacts"><button type="submit" className="primary" disabled={busy}>{busy ? 'Đang lưu…' : a.exam_id ? 'Lưu' : 'Lưu & bài tiếp theo'}</button>
          {s.status !== 'returned' && <button type="button" disabled={busy || a.status !== 'open'} title={a.status !== 'open' ? 'Mở lại bài trước khi trả cho học sinh' : undefined} onClick={giveBack}>{a.exam_id ? 'Cho làm lại' : 'Trả lại để làm lại'}</button>}</div>}
        {msg && <p className="sub" role="status">{msg}</p>}
      </form>
    </div>
    {a.rubric && <RubricSummary key={subs.filter(x => x.status === 'graded').length} assignmentId={id} />}
  </ElView>
}

/** Bài kiểm tra trên máy (234): các lần làm của một học sinh, câu đúng / sai và đáp án (giáo viên của lớp luôn xem được) */
function Tests({ list, from, onGraded }: { list: Try[]; from: string | null; onGraded?: () => void }) {
  const done = list.filter(t => t.status === 'submitted'), [on, setOn] = useState<string | null>(done.length ? done[done.length - 1].id : null)
  const [r, setR] = useState<Result | null>(null), [err, setErr] = useState('')
  const [tick, setTick] = useState(0)
  useEffect(() => { let off = false; setR(null); setErr('')
    if (on) supabase.rpc('exam_result', { p_attempt: on }).then(({ data, error }) => { if (off) return; if (error) setErr('Không mở được bài làm này.'); else setR(data as Result) })
    return () => { off = true } }, [on, tick])
  const live = list.find(t => t.status === 'in_progress')
  return <>
    <div className="gbtries">{done.map((t, n) => <button key={t.id} type="button" className={t.id === on ? 'on' : ''} aria-pressed={t.id === on} onClick={() => setOn(t.id)}>
      <b>Lần {n + 1}: {t.essay_status === 'pending' ? 'Chờ chấm tự luận' : t.essay_status === 'graded' ? `${t.score}/10 điểm` : `${t.correct}/${t.total} câu đúng`}</b><small className="sub">{[t.submitted_at && fmtDateTime(t.submitted_at), t.late && 'nộp quá giờ', from && t.started_at < from && 'không tính'].filter(Boolean).join(' · ')}</small></button>)}</div>
    {live && <p className="sub">Đang làm, bắt đầu {fmtDateTime(live.started_at)}.</p>}
    {err ? <p className="msg" role="alert">{err}</p> : on && !r ? <p className="sub">Đang tải…</p> : r && <ResultPaper r={r} grade={r.essay_status && r.essay_status !== 'none' ? () => { setTick(t => t + 1); onGraded?.() } : undefined} />}
  </>
}

/** Bài nộp của một học sinh: từng ảnh / PDF (‹ ›, xoay, phóng to), phần ghi thêm và đường dẫn */
function Work({ s, due, onStale }: { s: Sub; due: string | null; onStale: () => void }) {
  const files = s.files ?? []
  const [urls, setUrls] = useState<Record<string, string> | null>(null)
  const [i, setI] = useState(0)
  const [turn, setTurn] = useState<Record<string, number>>({})
  const [big, setBig] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { let off = false; if (files.length) workFileUrls(files).then(u => { if (!off) setUrls(u) }); return () => { off = true } }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  const f = files[i], url = f && urls?.[f.path], pdf = f && isPdf(f), deg = f ? turn[f.path] ?? 0 : 0
  const move = (d: number) => { setI(v => Math.min(files.length - 1, Math.max(0, v + d))); setBig(false) }
  const full = () => { if (document.fullscreenElement) document.exitFullscreen(); else box.current?.requestFullscreen?.() }
  return <>
    <div className="gbinfo"><span className="sub">{s.resubmitted_at ? `Nộp lại ${fmtDateTime(s.resubmitted_at)}` : `Nộp ${fmtDateTime(s.submitted_at)}`}</span>{isLate(s.submitted_at, due) && <span className="pill warn">Nộp trễ</span>}</div>
    {f && <div className="gbview" ref={box}>
      <div className="gbbar"><b>{pdf ? 'Tệp' : 'Ảnh'} {i + 1}/{files.length}</b><span className="gbtools">
        {files.length > 1 && <><button type="button" className="iconbtn" aria-label="Ảnh trước" title="Ảnh trước" disabled={i === 0} onClick={() => move(-1)}><Icon n="chevLeft" size={16} /></button>
          <button type="button" className="iconbtn" aria-label="Ảnh sau" title="Ảnh sau" disabled={i === files.length - 1} onClick={() => move(1)}><Icon n="chevRight" size={16} /></button></>}
        {!pdf && <button type="button" onClick={() => setTurn({ ...turn, [f.path]: (deg + 90) % 360 })}><Icon n="refresh" size={15} /> Xoay</button>}
        {!pdf && <button type="button" className="iconbtn" aria-label="Toàn màn hình" title="Toàn màn hình" onClick={full}><Icon n="expand" size={15} /></button>}</span></div>
      {!urls ? <p className="sub gbload">Đang mở ảnh…</p> : !url ? <div className="gbload"><p className="msg">Không mở được tệp này. Chỉ giáo viên của lớp và Ban giám hiệu xem được; hoặc học sinh vừa sửa bài nộp.</p><button type="button" onClick={onStale}>Tải lại bài nộp</button></div>
        : pdf ? <FileViewer key={f.path} path={f.path} src={url} name={f.name} allowDownload={false} />
        : <div className={'gbimg' + (big ? ' big' : '')}><img key={f.path} src={url} alt={`Ảnh ${i + 1} của bài nộp`} title={big ? 'Bấm để thu nhỏ' : 'Bấm để phóng to'} data-turn={deg || undefined} onClick={() => setBig(v => !v)} /></div>}
    </div>}
    {s.content && <div className="wktext">{s.content}</div>}
    {s.attachment_url && /^https?:\/\//i.test(s.attachment_url) && <a href={s.attachment_url} target="_blank" rel="noopener noreferrer">Mở đường dẫn đã nộp ↗</a>}
    {!f && !s.content && !s.attachment_url && <p className="sub">Bài nộp không có nội dung.</p>}
  </>
}
