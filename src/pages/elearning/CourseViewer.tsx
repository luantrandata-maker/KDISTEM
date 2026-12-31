import type { ReactNode } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../components/Icon'
import { supabase } from '../../lib/supabase'
import { md } from '../ai'
import { FileViewer, fileKind } from '../../components/FileViewer'
import { courseMeta, dueBadge, embedUrl, errText, LKIND, pathName, groupLessons, type Course, type Lesson, type Material, type Topic } from './common'

// Màn học một khoá của học sinh, kiểu Coursera (chốt 15/12, ảnh mẫu /mnt/project-files/el-coursera/):
//  • Trang khoá học (lesson = null): đầu trang tên khoá + nút Tiếp tục học + ô số; danh sách chủ đề mở ra được, mỗi chủ đề có tiến độ;
//    khoá "Học theo thứ tự" (courses.sequential, 217) thì chủ đề sau khoá tới khi xong các chủ đề trước.
//  • Trang học bài: cột trái các bài (✓ đã học, khoá), giữa nội dung bài + Bài trước / Bài tiếp theo.
//  • Bài xong khi: video YouTube xem đủ 90% (tự đánh dấu); đề luyện có lượt nộp đạt điểm cần đạt (pass_pct, 217);
//    bài khác (và video không đo được: Drive, Vimeo, đường dẫn ngoài) học sinh bấm "Đánh dấu đã học".
// Dùng chung cho học sinh và "Xem như học sinh" của giáo viên / KDI: sửa một chỗ cả hai cùng đổi.

/** Thông tin đề của bài đề luyện: điểm cần đạt, số lượt, lượt đã nộp của học sinh đang xem */
export type ExamInfo = { id: string; title: string; n: number; duration_min: number | null; pass_pct: number; max_attempts: number; tries: number; best: number | null; passed: boolean; left: number | null }

const KICON: Record<Lesson['kind'], string> = { video: 'film', reading: 'book', link: 'link', exam: 'clipboard', file: 'file', library: 'folders' }
const isYt = (l: Lesson) => l.kind === 'video' && !!l.url && /youtu\.?be/.test(l.url) && !!embedUrl(l.url)
const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 0)

/** Đề của các bài đề luyện + lượt đã nộp của người đang xem (học sinh: của em; xem thử: không có lượt) */
export function useExamInfo(lessons: Lesson[], studentId: string | null, key = 0) {
  const ids = useMemo(() => [...new Set(lessons.filter(l => l.kind === 'exam' && l.exam_id).map(l => l.exam_id!))], [lessons])
  const [info, setInfo] = useState<Map<string, ExamInfo>>(new Map())
  useEffect(() => {
    if (!ids.length) { setInfo(new Map()); return }
    Promise.all([supabase.from('practice_exams').select('id, title, mode, question_ids, criteria, duration_min, max_attempts, pass_pct').in('id', ids),
      studentId ? supabase.from('exam_attempts').select('exam_id, correct, total, score, status, essay_status').in('exam_id', ids).eq('student_id', studentId).eq('status', 'submitted') : Promise.resolve({ data: [] })]).then(([e, a]) => {
      const m = new Map<string, ExamInfo>()
      for (const x of (e.data as any[]) ?? []) {
        const tries = ((a.data as any[]) ?? []).filter(t => t.exam_id === x.id)
        const pass = Number(x.pass_pct ?? 0)
        // 272: bài có tự luận tính theo điểm khi đã chấm xong; đang chờ chấm thì chưa tính
        const best = tries.reduce((b: number | null, t) => t.essay_status && t.essay_status !== 'none' ? (t.score == null ? b : Math.max(b ?? 0, Math.round(Number(t.score) * 10)))
          : (t.total ? Math.max(b ?? 0, pct(t.correct ?? 0, t.total)) : b), null)
        const max = Number(x.max_attempts ?? 0)
        m.set(x.id, { id: x.id, title: x.title, n: x.mode === 'random' ? Number(x.criteria?.count ?? 0) : (x.question_ids ?? []).length, duration_min: x.duration_min, pass_pct: pass, max_attempts: max,
          tries: tries.length, best, passed: tries.length > 0 && (best ?? 0) >= pass, left: max > 0 ? Math.max(0, max - tries.length) : null })
      }
      setInfo(m)
    })
  }, [ids.join(','), studentId, key])
  return info
}

export function CourseViewer({ course: c, lessons, topics, done, onMark, examAction, lesson, onLesson, onBack, backLabel = 'Tất cả khoá học', banner, examKey = 0, studentId = null }: {
  course: Course; lessons: Lesson[]; topics: Topic[]; done: Set<string>; onMark: (l: Lesson, on: boolean) => void
  /** Nút cho bài đề luyện: học sinh "Làm đề", xem thử "Làm thử" (không tạo lượt nộp) */
  examAction: (l: Lesson, x: ExamInfo | undefined) => ReactNode
  /** null = trang khoá học; có bài = trang học bài */
  lesson: Lesson | null; onLesson: (l: Lesson | null) => void
  /** Không truyền: không có nút quay lại trong đầu khoá (vd Xem như học sinh dùng đầu trang chi tiết) */
  onBack?: () => void; backLabel?: string; banner?: ReactNode
  /** Đổi số này để tải lại lượt làm đề (sau khi nộp bài) */
  examKey?: number
  /** Học sinh đang học (đọc lượt làm đề của em); null = xem thử */
  studentId?: string | null
}) {
  const groups = groupLessons(lessons, topics)
  const ls = groups.flatMap(g => g.lessons)
  const exams = useExamInfo(lessons, studentId, examKey)
  // Bài đề luyện đã đạt (kể cả làm ngoài khoá) tính là đã học; ghi tiến độ cho giáo viên thấy
  const passed = (l: Lesson) => l.kind === 'exam' && !!l.exam_id && !!exams.get(l.exam_id)?.passed
  const isDone = (l: Lesson) => done.has(l.id) || passed(l)
  useEffect(() => { ls.filter(l => passed(l) && !done.has(l.id)).forEach(l => onMark(l, true)) }, [exams])
  const n = ls.filter(isDone).length
  // Khoá theo thứ tự (chốt 15/12, 218): từng bài mở khi mọi bài trước đã xong (video đủ 90%, đề luyện đạt Điểm cần đạt, bài khác Đã học);
  // chủ đề khoá khi bài đầu của nó còn khoá. Máy chủ kiểm tra cùng thứ tự (course_lesson_unlocked)
  const firstOpen = c.sequential ? ls.findIndex(l => !isDone(l)) : -1
  const locked = (l: Lesson) => firstOpen >= 0 && ls.indexOf(l) > firstOpen
  const lockedAt = (gi: number) => !!groups[gi]?.lessons.length && locked(groups[gi].lessons[0])
  const next = ls.find(l => !isDone(l) && !locked(l))
  const cur = lesson && ls.find(l => l.id === lesson.id)
  const examScores = [...exams.values()].filter(x => x.best !== null)
  const avg = examScores.length ? Math.round(examScores.reduce((t, x) => t + (x.best ?? 0), 0) / examScores.length) : null
  const mins = ls.reduce((t, l) => t + (l.duration_min || 0), 0)

  if (!cur) return (
    <div className="elc">
      {banner}
      <div className="elc-hero">
        <div className="elc-hero-main">
          {onBack && <button type="button" className="linkbtn elc-back" onClick={onBack}>← {backLabel}</button>}
          <small>{courseMeta(c).filter(Boolean).join(' · ')}</small>
          <h2>{c.title}</h2>
          {c.description && <p>{c.description}</p>}
          <div className="elc-cta">
            {next ? <button type="button" className="primary" onClick={() => onLesson(next)}>{n ? 'Tiếp tục học' : 'Bắt đầu học'}: {next.title} ›</button>
              : ls.length ? <span className="pill active">Đã học xong khoá</span> : null}
            <small>{c.sequential ? <><Icon n="lock" size={13} /> Học theo thứ tự</> : 'Học tự do'}{c.due_at && <> · <Due c={c} finished={!!ls.length && n >= ls.length} /></>}</small>
          </div>
        </div>
        <div className="elc-stats">
          <div><b>{groups.filter(g => g.lessons.length).length}</b><small>chủ đề</small></div>
          <div><b>{ls.length}</b><small>bài học</small></div>
          <div><b>{mins >= 60 ? `${Math.floor(mins / 60)} giờ${mins % 60 ? ' ' + (mins % 60) + 'p' : ''}` : mins ? mins + ' phút' : '—'}</b><small>thời lượng</small></div>
          <div><b>{ls.filter(l => l.kind === 'exam').length}</b><small>đề luyện</small></div>
          <div className="elc-prog"><span className="progress"><i style={{ width: pct(n, ls.length) + '%' }} /></span><small><b>{pct(n, ls.length)}%</b> · {n}/{ls.length} bài{avg !== null ? ` · đề luyện TB ${avg}%` : ''}</small></div>
        </div>
      </div>
      {!ls.length && <p className="sub">Khoá học chưa có bài.</p>}
      <div className="elc-outline">
        {groups.map((g, gi) => g.lessons.length > 0 && <TopicBlock key={g.topic?.id ?? 'rest'} gi={gi} title={g.topic ? `Chủ đề ${gi + 1} · ${g.topic.title}` : groups.length > 1 ? 'Bài khác' : 'Nội dung khoá học'}
          lessons={g.lessons} isDone={isDone} locked={lockedAt(gi)} lockedL={locked} next={next} exams={exams} onLesson={onLesson} open={!lockedAt(gi) && g.lessons.some(l => !isDone(l))} />)}
      </div>
    </div>
  )

  const i = ls.indexOf(cur), prev = ls[i - 1], nx = ls[i + 1]
  const ex = cur.kind === 'exam' && cur.exam_id ? exams.get(cur.exam_id) : undefined
  return (
    <div className="elc elc-play">
      {banner}
      <aside className="elc-nav">
        <button type="button" className="linkbtn elc-back" onClick={() => onLesson(null)}>← {c.title}</button>
        <span className="progress"><i style={{ width: pct(n, ls.length) + '%' }} /></span><small>{pct(n, ls.length)}% · {n}/{ls.length} bài</small>
        <ol>{groups.flatMap((g, gi) => g.lessons.length ? [
          ...(g.topic || groups.length > 1 ? [<li key={'t' + gi} className="elc-ntopic">{lockedAt(gi) && <Icon n="lock" size={12} />} {g.topic ? `Chủ đề ${gi + 1} · ${g.topic.title}` : 'Bài khác'}</li>] : []),
          ...g.lessons.map(l => { const lk = locked(l)
            return <li key={l.id}><button type="button" className={cur.id === l.id ? 'on' : ''} disabled={lk} onClick={() => onLesson(l)} title={lk ? 'Học xong các bài trước để mở' : undefined}>
              <Chk done={isDone(l)} cur={cur.id === l.id} lock={lk} />
              <span>{l.title}<small><Icon n={KICON[l.kind]} size={12} /> {LKIND[l.kind]}{l.duration_min ? ` · ${l.duration_min} phút` : ''}</small></span></button></li> })] : [])}</ol>
      </aside>
      <article className="elc-main">
        <button type="button" className="linkbtn elc-back elc-mback" onClick={() => onLesson(null)}>← {c.title}</button>
        {cur.kind === 'video' && (isYt(cur) ? <YtVideo key={cur.id} lesson={cur} done={isDone(cur)} onDone={() => onMark(cur, true)} noSeek={!!c.no_seek} maxRate={c.max_rate ?? null} />
          : embedUrl(cur.url) ? <div className="video"><iframe src={embedUrl(cur.url)!} title={cur.title} allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowFullScreen /></div>
            : <p><a href={cur.url!} target="_blank" rel="noreferrer">Mở video ↗</a></p>)}
        {cur.kind === 'file' && cur.path && <FileViewer key={cur.id} path={cur.path} name={pathName(cur.path)} allowDownload={cur.allow_download !== false} onDone={() => { if (!isDone(cur)) onMark(cur, true) }} />}
        <div className="elc-titlebar">
          <div><h3>{cur.title}</h3><small><Icon n={KICON[cur.kind]} size={12} /> {LKIND[cur.kind]}{cur.duration_min ? ` · ${cur.duration_min} phút` : ''}</small></div>
          <span className="tools">{prev && <button type="button" onClick={() => onLesson(prev)}>‹ Bài trước</button>}
            {nx && locked(nx) && <span className="elc-lockwhy"><Icon n="lock" size={13} /> {lockWhy(cur, isDone(cur), ex)}</span>}
            {nx && <button type="button" className="primary" disabled={locked(nx)} onClick={() => onLesson(nx)}>Bài tiếp theo ›</button>}</span>
        </div>
        <DoneLine l={cur} done={isDone(cur)} ex={ex} onMark={onMark} noSeek={!!c.no_seek} />
        <div className="panel elc-body">
          {cur.kind === 'link' && <p><a className="primary btnlink" href={cur.url!} target="_blank" rel="noreferrer">Mở tài liệu ↗</a></p>}
          {cur.kind === 'exam' && cur.exam_id && <ExamCard x={ex} action={examAction(cur, ex)} />}
          {cur.kind === 'library' && <LibraryLesson lesson={cur} onDone={() => { if (!isDone(cur)) onMark(cur, true) }} />}
          {cur.body ? <div className="mdbody" dangerouslySetInnerHTML={{ __html: md(cur.body) }} /> : cur.kind === 'video' && <p className="sub">Bài chỉ có video.</p>}
        </div>
      </article>
    </div>
  )
}

function Chk({ done, cur, lock }: { done: boolean; cur?: boolean; lock?: boolean }) {
  return <span className={'elc-chk' + (done ? ' yes' : cur ? ' cur' : '')} aria-label={lock ? 'Chưa mở' : done ? 'Đã học' : 'Chưa học'}>{lock ? <Icon n="lock" size={11} /> : done ? '✓' : ''}</span>
}

/** Bài loại Tệp tự xong khi xem hết trong app (PDF tới trang cuối, ảnh khi mở, video tới cuối) */
const autoFile = (l: Lesson) => l.kind === 'file' && !!l.path && ['pdf', 'image', 'video'].includes(fileKind(pathName(l.path)))

/** Lý do bài tiếp còn khoá, theo bài đang mở */
function lockWhy(l: Lesson, done: boolean, ex: ExamInfo | undefined) {
  if (done) return 'Học xong các bài trước để mở bài tiếp'
  if (l.kind === 'exam') return ex?.pass_pct ? `Cần đạt ${ex.pass_pct}% đề luyện để học tiếp` : 'Nộp đề luyện để học tiếp'
  if (isYt(l)) return 'Xem đủ 90% video để mở bài tiếp'
  if (autoFile(l)) return 'Xem hết tệp để mở bài tiếp'
  return 'Đánh dấu đã học để mở bài tiếp'
}

function TopicBlock({ gi, title, lessons, isDone, locked, lockedL, next, exams, onLesson, open: open0 }: { gi: number; title: string; lessons: Lesson[]; isDone: (l: Lesson) => boolean; locked: boolean; lockedL: (l: Lesson) => boolean
  next: Lesson | undefined; exams: Map<string, ExamInfo>; onLesson: (l: Lesson) => void; open: boolean }) {
  const [open, setOpen] = useState(open0)
  const k = lessons.filter(isDone).length, all = k === lessons.length
  const cnt = Object.entries(lessons.reduce((m, l) => ({ ...m, [l.kind]: (m[l.kind] ?? 0) + 1 }), {} as Record<string, number>)).map(([kk, v]) => `${v} ${LKIND[kk as Lesson['kind']].toLowerCase()}`)
  const mins = lessons.reduce((t, l) => t + (l.duration_min || 0), 0)
  return <section className={'panel elc-topic' + (locked ? ' locked' : '')}>
    <button type="button" className="elc-thead" onClick={() => setOpen(!open)} aria-expanded={open}>
      <span className={'elc-tno' + (all ? ' yes' : '')}>{locked ? <Icon n="lock" size={13} /> : all ? '✓' : gi + 1}</span>
      <span className="elc-tname"><b>{title}</b><small>{[...cnt, mins ? `${mins} phút` : ''].filter(Boolean).join(' · ')}</small></span>
      <span className="elc-tstate">{locked ? <small>Mở khi xong chủ đề trước</small> : all ? <span className="pill active">Hoàn thành</span> : k ? <><span className="progress"><i style={{ width: pct(k, lessons.length) + '%' }} /></span><small>{k}/{lessons.length} bài</small></> : <small>Chưa học</small>}</span>
      <span className="elc-caret">{open ? '▴' : '▾'}</span>
    </button>
    {open && <ol className="elc-lessons">{lessons.map(l => { const x = l.exam_id ? exams.get(l.exam_id) : undefined
      return <li key={l.id}><button type="button" disabled={lockedL(l)} onClick={() => onLesson(l)} className={next?.id === l.id ? 'next' : ''}>
        <Chk done={isDone(l)} lock={lockedL(l)} /><Icon n={KICON[l.kind]} size={14} />
        <span>{l.title}<small>{LKIND[l.kind]}{l.duration_min ? ` · ${l.duration_min} phút` : ''}{x?.pass_pct ? ` · cần đạt ${x.pass_pct}%` : ''}{x?.best !== null && x?.best !== undefined ? ` · cao nhất ${x.best}%` : ''}</small></span>
        {next?.id === l.id && <span className="pill">Học tiếp</span>}</button></li> })}</ol>}
  </section>
}

/** Dòng trạng thái xong bài dưới tiêu đề: tự tính (video YouTube, đề luyện) hoặc nút Đánh dấu đã học */
function DoneLine({ l, done, ex, onMark, noSeek }: { l: Lesson; done: boolean; ex: ExamInfo | undefined; onMark: (l: Lesson, on: boolean) => void; noSeek?: boolean }) {
  if (l.kind === 'exam') return <p className="elc-done">{done ? <><span className="elc-chk yes">✓</span> Đã đạt đề luyện</> : <>Xong bài khi {ex?.pass_pct ? `đạt từ ${ex.pass_pct}% số câu đúng` : 'nộp bài'}</>}</p>
  if (autoFile(l)) return <p className="elc-done">{done ? <><span className="elc-chk yes">✓</span> Đã học</> : 'Tự đánh dấu đã học khi em xem hết tệp (PDF: tới trang cuối)'}</p>
  if (isYt(l)) return <p className="elc-done">{done ? <><span className="elc-chk yes">✓</span> Đã học</> : 'Tự đánh dấu đã học khi em xem đủ 90% video' + (noSeek ? ' · không tua vượt phần đã xem' : '')}</p>
  return <p className="elc-done"><label className="elc-mark"><input type="checkbox" checked={done} onChange={e => onMark(l, e.target.checked)} /> Đánh dấu đã học</label></p>
}

function ExamCard({ x, action }: { x: ExamInfo | undefined; action: ReactNode }) {
  if (!x) return <p className="sub">Đang tải đề…</p>
  return <div className="elc-exam">
    <dl>
      <div><dt>Số câu</dt><dd>{x.n || '—'}</dd></div>
      <div><dt>Thời gian</dt><dd>{x.duration_min ? x.duration_min + ' phút' : 'Không giới hạn'}</dd></div>
      <div><dt>Cần đạt</dt><dd>{x.pass_pct ? x.pass_pct + '%' : 'Không đặt'}</dd></div>
      <div><dt>Lượt làm</dt><dd>{x.max_attempts ? `${x.tries}/${x.max_attempts}` : `${x.tries} · không giới hạn`}</dd></div>
      <div><dt>Cao nhất</dt><dd className={x.best === null ? '' : x.passed ? 'ok' : 'late'}>{x.best === null ? '—' : x.best + '%' + (x.pass_pct ? (x.passed ? ' · Đạt' : ' · Chưa đạt') : '')}</dd></div>
    </dl>
    {!!x.max_attempts && x.left === 0 && !x.passed && <p className="elc-lockwhy"><Icon n="lock" size={13} /> Em đã hết lượt làm{x.pass_pct ? ' mà chưa đạt' : ''}. Nhờ thầy cô mở thêm lượt.</p>}
    <div className="tools">{action}</div>
  </div>
}

/** Video YouTube có đo thời gian xem (IFrame API qua postMessage): cộng dồn giây đã xem thật (không tính tua), đủ 90% thì tự đánh dấu.
 *  Khoá "Không cho tua" (218): tua vượt chỗ xem xa nhất thì quay về đó (tua lùi được; chỗ xa nhất nhớ theo máy); tốc độ quá max_rate thì hạ về max_rate. */
function YtVideo({ lesson, done, onDone, noSeek, maxRate }: { lesson: Lesson; done: boolean; onDone: () => void; noSeek?: boolean; maxRate?: number | null }) {
  const ref = useRef<HTMLIFrameElement>(null)
  const key = 'el-far:' + lesson.id
  const st = useRef({ last: -1, seen: 0, dur: 0, sent: done, far: Number(localStorage.getItem(key)) || 0 })
  const [seen, setSeen] = useState(0), [warn, setWarn] = useState('')
  useEffect(() => {
    const cmd = (func: string, args: unknown[]) => ref.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*')
    let t: number | undefined
    const say = (m: string) => { setWarn(m); clearTimeout(t); t = window.setTimeout(() => setWarn(''), 2500) }
    const on = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow || !/^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin)) return
      let d: any; try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data } catch { return }
      const info = d?.info; if (d?.event !== 'infoDelivery' || !info) return
      const s = st.current
      if (info.duration) s.dur = info.duration
      if (maxRate && typeof info.playbackRate === 'number' && info.playbackRate > maxRate) { cmd('setPlaybackRate', [maxRate]); say(`Tốc độ tối đa ${String(maxRate).replace('.', ',')}x`) }
      if (typeof info.currentTime === 'number') {
        const now = info.currentTime, dt = now - s.last
        if (noSeek && !s.sent && now > s.far + 3) { cmd('seekTo', [s.far, true]); s.last = s.far; say('Không tua quá phần đã xem'); return }
        if (s.last >= 0 && dt > 0 && dt <= 2.5) { s.seen += dt; if (now > s.far) { s.far = now; localStorage.setItem(key, String(Math.floor(now))) } }
        s.last = now
        if (s.dur) { const r = Math.min(1, s.seen / s.dur); setSeen(Math.round(r * 100)); if (r >= 0.9 && !s.sent) { s.sent = true; onDone() } }
      }
    }
    window.addEventListener('message', on)
    return () => { window.removeEventListener('message', on); clearTimeout(t) }
  }, [])
  const listen = () => ref.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: lesson.id, channel: 'widget' }), '*')
  return <div className="elc-video">
    <div className="video"><iframe ref={ref} onLoad={listen} src={embedUrl(lesson.url)! + '?enablejsapi=1&rel=0&origin=' + encodeURIComponent(location.origin)} title={lesson.title}
      allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
      {warn && <span className="elc-vwarn" role="status">{warn}</span>}</div>
    {!done && seen > 0 && <small className="elc-seen">Đã xem {seen}%{noSeek ? ' · không tua được' : ''}{maxRate ? ` · tốc độ tối đa ${String(maxRate).replace('.', ',')}x` : ''}</small>}
  </div>
}

export function Due({ c, finished }: { c: Course; finished: boolean }) {
  const d = dueBadge(c.due_at, finished)
  if (!d) return null
  return <span className={'gpill ' + (d.tone || (finished ? 'good' : ''))} title={'Hạn hoàn thành: ' + new Date(c.due_at!).toLocaleString('vi-VN')}>{d.tone === 'bad' ? <><Icon n="alert" size={12} /> </> : ''}{d.text}</span>
}

// Bài học dạng "Học liệu": lấy đường dẫn / tệp từ Kho học liệu qua course_lesson_material
function LibraryLesson({ lesson, onDone }: { lesson: Lesson; onDone: () => void }) {
  const [m, setM] = useState<Material | null | undefined>(undefined)
  const [err, setErr] = useState('')
  useEffect(() => {
    setM(undefined); setErr('')
    supabase.rpc('course_lesson_material', { p_lesson: lesson.id }).then(({ data, error }) => { if (error) setErr(errText(error.message, '061')); setM((data as Material) ?? null) })
  }, [lesson.id])
  if (m === undefined && !err) return <p className="sub">Đang tải học liệu…</p>
  if (!m) return <p className="msg">{err || 'Học liệu này không còn được chia sẻ — báo thầy cô.'}</p>
  const emb = embedUrl(m.url)
  return <div className="libless">
    {(m.title !== lesson.title || m.summary) && <p>{m.title !== lesson.title && <b>{m.title}</b>}{m.summary && <><br /><small>{m.summary}</small></>}</p>}
    {m.path && <FileViewer path={m.path} name={m.file_name || pathName(m.path)} allowDownload={lesson.allow_download !== false} onDone={onDone} />}
    {emb && <div className="video"><iframe src={emb} title={m.title} allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowFullScreen /></div>}
    <p className="tools">
      {m.url && !emb && <a className="primary btnlink" href={m.url} target="_blank" rel="noreferrer">Mở học liệu ↗</a>}
    </p>
    {!m.path && !m.url && <p className="sub">Học liệu chưa có tệp hay đường dẫn để mở.</p>}
  </div>
}
