// Câu tự luận (272, chốt 24/12): học sinh gõ chữ và / hoặc tải ảnh, PDF (tối đa 3 tệp, kho riêng tư essay-files, đường dẫn <lượt làm>/<tệp>);
// giáo viên chấm từng câu theo nấc 0,5 + nhận xét. Bài làm lưu trong exam_attempts.answers[câu] = { text, files }.
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Icon } from '../../components/Icon'
import { prepWorkFile, isPdf, WORK_ACCEPT, type WorkFile } from '../../lib/workFiles'

export type EssayAns = { text?: string; files?: WorkFile[] }
export type EssayQ = { id: string; kind: string; points?: number; essay_mode?: 'text' | 'file' | 'both'; max_words?: number | null }
export type EssayGrade = { pts: number; note?: string }
export const ESSAY_BUCKET = 'essay-files'
export const MAX_ESSAY_FILES = 3
export const isEssay = (q: { kind: string }) => q.kind === 'essay'
export const words = (s?: string) => (s ?? '').trim().split(/\s+/).filter(Boolean).length
export const essayDone = (a: unknown) => { const e = a as EssayAns | undefined; return !!(e && (e.text?.trim() || e.files?.length)) }
export const pts = (n: number | null | undefined) => n == null ? '—' : String(Math.round(n * 10) / 10).replace('.', ',')

/** Ô trả lời câu tự luận khi làm bài */
export function EssayInput({ attempt, q, value, onChange }: { attempt: string; q: EssayQ; value: EssayAns | undefined; onChange: (v: EssayAns) => void }) {
  const v = value ?? {}, mode = q.essay_mode ?? 'both', n = words(v.text), over = !!q.max_words && n > q.max_words
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const pick = useRef<HTMLInputElement>(null)
  async function add(list: FileList | null) {
    if (!list?.length) return
    setErr(''); setBusy(true)
    const out = [...(v.files ?? [])]
    try {
      for (const f of Array.from(list)) {
        if (out.length >= MAX_ESSAY_FILES) { setErr(`Tối đa ${MAX_ESSAY_FILES} tệp.`); break }
        const p = await prepWorkFile(f), path = `${attempt}/${crypto.randomUUID()}.${isPdf({ mime: p.type, name: p.name }) ? 'pdf' : 'jpg'}`
        const { error } = await supabase.storage.from(ESSAY_BUCKET).upload(path, p, { contentType: p.type, upsert: false })
        if (error) throw new Error('Chưa tải được tệp lên. Em kiểm tra mạng rồi thử lại.')
        out.push({ path, name: f.name, size: p.size, mime: p.type })
      }
    } catch (e) { setErr((e as Error).message) }
    setBusy(false); onChange({ ...v, files: out })
  }
  return <div className="essayin">
    {mode !== 'file' && <>
      <textarea rows={8} value={v.text ?? ''} placeholder="Em viết câu trả lời ở đây…" onChange={e => onChange({ ...v, text: e.target.value })} aria-label="Câu trả lời" />
      <small className={over ? 'bad' : ''}>{n}{q.max_words ? `/${q.max_words}` : ''} chữ · tự lưu trên máy</small>
    </>}
    {mode !== 'text' && <div className="essayfiles">
      {(v.files ?? []).map(f => <span key={f.path} className="chip"><Icon n={isPdf(f) ? 'file' : 'image'} size={13} /> {f.name}
        <button type="button" aria-label={'Gỡ ' + f.name} onClick={() => { onChange({ ...v, files: (v.files ?? []).filter(x => x.path !== f.path) }); supabase.storage.from(ESSAY_BUCKET).remove([f.path]).then(() => undefined) }}>✕</button></span>)}
      {(v.files?.length ?? 0) < MAX_ESSAY_FILES && <button type="button" disabled={busy} onClick={() => pick.current?.click()}>{busy ? 'Đang tải…' : '+ Tải ảnh / PDF'}</button>}
      <small>Tối đa {MAX_ESSAY_FILES} tệp</small>
      <input ref={pick} type="file" hidden multiple accept={WORK_ACCEPT} onChange={e => { add(e.target.files); e.target.value = '' }} />
    </div>}
    {err && <p className="msg">{err}</p>}
  </div>
}

/** Đường dẫn ký tạm để mở tệp bài làm */
export function useEssayUrls(files: WorkFile[]) {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const key = files.map(f => f.path).join('|')
  useEffect(() => {
    if (!files.length) return
    supabase.storage.from(ESSAY_BUCKET).createSignedUrls(files.map(f => f.path), 3600).then(({ data }) =>
      setUrls(Object.fromEntries((data ?? []).filter(d => d.signedUrl && d.path).map(d => [d.path!, d.signedUrl as string]))))
  }, [key])
  return urls
}

/** Bài làm câu tự luận (xem lại, chấm) */
export function EssayAnswerView({ a }: { a: EssayAns | undefined }) {
  const files = a?.files ?? [], urls = useEssayUrls(files)
  if (!a?.text?.trim() && !files.length) return <p className="sub">Không trả lời.</p>
  return <div className="essayans">
    {a?.text?.trim() && <p className="essaytext">{a.text}</p>}
    {!!files.length && <div className="essayimgs">{files.map(f => isPdf(f)
      ? <a key={f.path} href={urls[f.path]} target="_blank" rel="noreferrer" className="chip"><Icon n="file" size={13} /> {f.name}</a>
      : <a key={f.path} href={urls[f.path]} target="_blank" rel="noreferrer">{urls[f.path] ? <img src={urls[f.path]} alt={f.name} /> : f.name}</a>)}</div>}
  </div>
}

/** Chấm một câu tự luận: hướng dẫn chấm, nút điểm theo nấc 0,5, nhận xét */
export function EssayGrader({ attempt, q, grade, rubric, model, onSaved, next, rpc = 'exam_essay_grade' }: { rpc?: string; attempt: string; q: { id: string; points?: number }; grade?: EssayGrade
  rubric?: string; model?: string | null; onSaved: (r: { essay_status: string; score: number | null; left: number }, g: EssayGrade | null) => void; next?: boolean }) {
  const max = Number(q.points ?? 1)
  const [p, setP] = useState<number | null>(grade?.pts ?? null), [note, setNote] = useState(grade?.note ?? '')
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  useEffect(() => { setP(grade?.pts ?? null); setNote(grade?.note ?? ''); setErr('') }, [attempt, q.id])
  const steps = Array.from({ length: Math.round(max * 2) + 1 }, (_, k) => k / 2)
  async function save() {
    if (p == null) return setErr('Chọn điểm cho câu này.')
    setBusy(true); setErr('')
    const { data, error } = await supabase.rpc(rpc, { p_attempt: attempt, p_question: q.id, p_points: p, p_note: note.trim() })
    setBusy(false)
    if (error) return setErr(error.message)
    onSaved(data as any, { pts: p, note: note.trim() })
  }
  return <div className="essaygrade">
    {rubric && <div className="egrub"><b>Hướng dẫn chấm</b><p>{rubric}</p></div>}
    {model && <details className="egrub"><summary>Đáp án mẫu</summary><p>{model}</p></details>}
    <b>Điểm <small className="sub">(tối đa {pts(max)})</small></b>
    <div className="egpts">{steps.map(v => <button type="button" key={v} className={p === v ? 'on' : ''} aria-pressed={p === v} onClick={() => setP(v)}>{pts(v)}</button>)}</div>
    <label className="field"><span>Nhận xét</span><textarea rows={3} value={note} maxLength={2000} onChange={e => setNote(e.target.value)} placeholder="Người làm bài thấy khi chấm xong cả bài" /></label>
    {err && <p className="msg">{err}</p>}
    <button type="button" className="primary" disabled={busy} onClick={save}>{busy ? 'Đang lưu…' : next ? 'Lưu & sang em tiếp' : grade ? 'Lưu lại' : 'Lưu điểm'}</button>
  </div>
}

type QueueQ = { id: string; stem: string; points: number; rubric: string; explain: string | null; essay_mode: string }
type QueueA = { id: string; student: string; class: string | null; submitted_at: string; essay_status: 'pending' | 'graded'; essay_grades: Record<string, EssayGrade>
  essay_max: number; correct: number; total: number; score: number | null; answers: Record<string, EssayAns> }

/** Màn Chấm tự luận: danh sách người làm · bài làm · chấm. exam = một đề E-learning; plan = các bài kiểm tra đào tạo của một đợt (273) */
export function GradeEssays({ exam, plan, onChange }: { exam?: string; plan?: string; onChange?: () => void }) {
  const rpc = plan ? 'training_essay_grade' : 'exam_essay_grade'
  const [d, setD] = useState<{ questions: QueueQ[]; attempts: QueueA[] } | null>(null), [err, setErr] = useState('')
  const [cur, setCur] = useState<string | null>(null), [only, setOnly] = useState(true)
  async function load(keep?: string | null) {
    const { data, error } = plan ? await supabase.rpc('training_essay_queue', { p_plan: plan }) : await supabase.rpc('exam_essay_queue', { p_exam: exam })
    if (error) return setErr(error.message)
    const v = data as { questions: QueueQ[]; attempts: QueueA[] }; setD(v)
    setCur(c => keep !== undefined ? keep : c ?? v.attempts.find(a => a.essay_status === 'pending')?.id ?? v.attempts[0]?.id ?? null)
  }
  useEffect(() => { load() }, [exam, plan])
  if (err) return <p className="msg">{err}</p>
  if (!d) return <p className="sub">Đang tải…</p>
  const list = d.attempts.filter(a => !only || a.essay_status === 'pending' || a.id === cur), a = d.attempts.find(x => x.id === cur)
  const wait = d.attempts.filter(x => x.essay_status === 'pending').length
  const qs = a ? d.questions.filter(q => q.id in (a.answers ?? {})) : []
  return <div className="egwrap">
    <aside className="panel eglist">
      <div className="egbar"><b>Bài làm · {wait} chờ chấm</b>
        <label className="field inline"><input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} /> Chỉ bài chờ chấm</label></div>
      {list.map(x => <button type="button" key={x.id} className={x.id === cur ? 'on' : ''} onClick={() => setCur(x.id)}>
        <span><b>{x.student}</b><small>{[x.class, new Date(x.submitted_at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })].filter(Boolean).join(' · ')}</small></span>
        <span className={'pill ' + (x.essay_status === 'graded' ? 'active' : 'warn')}>{x.essay_status === 'graded' ? `${pts(x.score)}/10` : 'Chờ chấm'}</span></button>)}
      {!list.length && <p className="sub">{d.attempts.length ? 'Đã chấm hết.' : 'Chưa có bài nộp có câu tự luận.'}</p>}
    </aside>
    {a ? <section className="egwork">
      <div className="panel eghead"><b>{a.student}</b><small>{a.total ? `Trắc nghiệm đúng ${a.correct}/${a.total} câu · ` : ''}Tự luận {Object.keys(a.essay_grades).length}/{qs.length} câu đã chấm{a.essay_status === 'graded' ? ` · Điểm ${pts(a.score)}/10` : ''}</small></div>
      {qs.map((q, k) => <div key={q.id} className="panel egq">
        <div><small className="sub">Câu tự luận {k + 1} · {pts(q.points)} điểm</small><p className="stem">{q.stem}</p><EssayAnswerView a={a.answers[q.id]} /></div>
        <EssayGrader rpc={rpc} attempt={a.id} q={q} grade={a.essay_grades[q.id]} rubric={q.rubric} model={q.explain}
          next={qs.filter(x => !a.essay_grades[x.id] && x.id !== q.id).length === 0 && wait > 1}
          onSaved={r => { const nxt = r.left === 0 ? d.attempts.find(x => x.essay_status === 'pending' && x.id !== a.id)?.id ?? a.id : a.id; load(nxt); onChange?.() }} />
      </div>)}
    </section> : <div />}
  </div>
}

export type EssayQueue = { questions: QueueQ[]; attempts: (QueueA & { kind?: 'test' | 'final'; teacher_id?: string; unit_id?: string | null; program_id?: string | null; org?: string | null })[] }
/** Chấm một bài làm ngay tại chỗ (Đánh giá và kết quả › Điểm bài kiểm tra, 274): ← về bảng, Bài trước / Bài sau giữa các bài chờ chấm */
export function GradeOne({ data, id, onBack, onSaved }: { data: EssayQueue; id: string; onBack: () => void; onSaved: (next: string | null) => void }) {
  const a = data.attempts.find(x => x.id === id)
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onBack() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onBack])
  if (!a) return <p className="sub">Không tìm thấy bài làm. <button type="button" onClick={onBack}>Quay lại</button></p>
  const wait = data.attempts.filter(x => x.essay_status === 'pending' || x.id === id), k = wait.findIndex(x => x.id === id)
  const qs = data.questions.filter(q => q.id in (a.answers ?? {})), done = qs.filter(q => a.essay_grades[q.id]).length
  return <div className="egone">
    <div className="egonehead">
      <button type="button" className="pdicon" title="Quay lại bảng điểm (Esc)" aria-label="Quay lại bảng điểm" onClick={onBack}><Icon n="chevLeft" size={16} /></button>
      <div><b>{a.student} · {a.class}</b>
        <small className="sub">{[a.org, `nộp ${new Date(a.submitted_at).toLocaleString('vi-VN', { timeStyle: 'short', dateStyle: 'short' })}`, a.total ? `Trắc nghiệm đúng ${a.correct}/${a.total} câu` : '', `Tự luận ${done}/${qs.length} câu đã chấm`].filter(Boolean).join(' · ')}</small></div>
      <span className="sp" />
      <span className={'pill ' + (a.essay_status === 'graded' ? 'active' : 'warn')}>{a.essay_status === 'graded' ? `${pts(a.score)}/10 điểm` : 'Chờ chấm'}</span>
      <button type="button" disabled={k <= 0} onClick={() => onSaved(wait[k - 1].id)}>‹ Bài trước</button>
      <button type="button" disabled={k < 0 || k >= wait.length - 1} onClick={() => onSaved(wait[k + 1].id)}>Bài sau ›</button>
    </div>
    {qs.map((q, n) => <div key={q.id} className="egq egbox">
      <div><small className="sub">Câu tự luận {qs.length > 1 ? n + 1 : ''} · {pts(q.points)} điểm</small><p className="stem">{q.stem}</p><EssayAnswerView a={a.answers[q.id]} /></div>
      <EssayGrader rpc="training_essay_grade" attempt={a.id} q={q} grade={a.essay_grades[q.id]} rubric={q.rubric} model={q.explain}
        next={wait.length > 1 && qs.filter(x => !a.essay_grades[x.id] && x.id !== q.id).length === 0}
        onSaved={r => onSaved(r.left === 0 ? (wait.find(x => x.id !== a.id && x.essay_status === 'pending')?.id ?? null) : a.id)} />
    </div>)}
  </div>
}
