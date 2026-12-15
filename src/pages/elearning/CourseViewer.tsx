import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { Icon } from '../../components/Icon'
import { supabase } from '../../lib/supabase'
import { md } from '../ai'
import { openFile } from '../../lib/files'
import { dueBadge, embedUrl, errText, LKIND, pathName, groupLessons, type Course, type Lesson, type Material, type Topic } from './common'

// Màn học một khoá của học sinh (danh sách bài bên trái, nội dung bài bên phải). Dùng chung cho học sinh và
// "Xem như học sinh" của giáo viên / KDI (chốt 15/12): bản xem thử giống hệt học sinh thấy, sửa một chỗ cả hai cùng đổi.
export function CourseViewer({ course: c, lessons, topics, done, onMark, examAction, lesson, onLesson, onBack, backLabel = 'Tất cả khoá học', banner }: {
  course: Course; lessons: Lesson[]; topics: Topic[]; done: Set<string>; onMark: (l: Lesson, on: boolean) => void
  /** Nút cho bài đề luyện: học sinh "Làm đề luyện", xem thử "Làm thử" (không tạo lượt nộp) */
  examAction: (l: Lesson) => ReactNode
  lesson: Lesson | null; onLesson: (l: Lesson) => void; onBack: () => void; backLabel?: string; banner?: ReactNode
}) {
  const groups = groupLessons(lessons, topics)
  const ls = groups.flatMap(g => g.lessons), n = ls.filter(l => done.has(l.id)).length
  const cur = (lesson && ls.find(l => l.id === lesson.id)) ?? ls.find(l => !done.has(l.id)) ?? ls[0]
  return (
    <div className="courseview">
      {banner}
      <div className="bar"><div><b>{c.title}</b><br /><small>Đã học {n}/{ls.length} bài</small> <Due c={c} finished={!!ls.length && n >= ls.length} /></div><button onClick={onBack}>{backLabel}</button></div>
      <div className="progress"><i style={{ width: (ls.length ? (100 * n) / ls.length : 0) + '%' }} /></div>
      {!ls.length && <p className="sub">Khoá học chưa có bài.</p>}
      <div className="coursebody">
        <ol className="lessonnav">{groups.flatMap((g, gi) => [
          ...(g.topic || groups.length > 1 ? [<li key={'t' + gi} className="lntopic">{g.topic ? `Chủ đề ${gi + 1}: ${g.topic.title}` : 'Bài khác'}</li>] : []),
          ...g.lessons.map(l => <li key={l.id}><button className={cur?.id === l.id ? 'on' : ''} onClick={() => onLesson(l)}>
          <span className={'chk' + (done.has(l.id) ? ' yes' : '')} aria-label={done.has(l.id) ? 'Đã học' : 'Chưa học'}>{done.has(l.id) ? '✓' : ''}</span>
          <span>{l.title}<small>{LKIND[l.kind]}{l.duration_min ? ` · ${l.duration_min} phút` : ''}</small></span></button></li>)])}</ol>
        {cur && <article className="panel lessonbody">
          <h3>{cur.title}</h3>
          {cur.kind === 'video' && (embedUrl(cur.url) ? <div className="video"><iframe src={embedUrl(cur.url)!} title={cur.title} allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowFullScreen /></div>
            : <p><a href={cur.url!} target="_blank" rel="noreferrer">Mở video ↗</a></p>)}
          {cur.kind === 'link' && <p><a className="primary btnlink" href={cur.url!} target="_blank" rel="noreferrer">Mở tài liệu ↗</a></p>}
          {cur.kind === 'exam' && cur.exam_id && <p>{examAction(cur)}</p>}
          {cur.kind === 'file' && cur.path && <p><button className="primary" onClick={() => openFile(cur.path!)}>Mở tệp: {pathName(cur.path)}</button></p>}
          {cur.kind === 'library' && <LibraryLesson lesson={cur} />}
          {cur.body && <div className="mdbody" dangerouslySetInnerHTML={{ __html: md(cur.body) }} />}
          <div className="formactions"><label className="field inline"><input type="checkbox" checked={done.has(cur.id)} onChange={e => onMark(cur, e.target.checked)} /> Em đã học xong bài này</label>
            {ls[ls.indexOf(cur) + 1] && <button onClick={() => onLesson(ls[ls.indexOf(cur) + 1])}>Bài tiếp →</button>}</div>
        </article>}
      </div>
    </div>
  )
}

export function Due({ c, finished }: { c: Course; finished: boolean }) {
  const d = dueBadge(c.due_at, finished)
  if (!d) return null
  return <span className={'gpill ' + (d.tone || (finished ? 'good' : ''))} title={'Hạn hoàn thành: ' + new Date(c.due_at!).toLocaleString('vi-VN')}>{d.tone === 'bad' ? <><Icon n="alert" size={12} /> </> : ''}{d.text}</span>
}

// Bài học dạng "Học liệu": lấy đường dẫn / tệp từ Kho học liệu qua course_lesson_material
function LibraryLesson({ lesson }: { lesson: Lesson }) {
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
    {emb && <div className="video"><iframe src={emb} title={m.title} allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowFullScreen /></div>}
    <p className="tools">
      {m.path && <button className="primary" onClick={() => openFile(m.path!)}>Mở tệp{m.file_name ? ': ' + m.file_name : ''}</button>}
      {m.url && !emb && <a className="primary btnlink" href={m.url} target="_blank" rel="noreferrer">Mở học liệu ↗</a>}
    </p>
    {!m.path && !m.url && <p className="sub">Học liệu chưa có tệp hay đường dẫn để mở.</p>}
  </div>
}
