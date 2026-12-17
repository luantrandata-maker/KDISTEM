// Chủ đề của học sinh theo phân phối đang dùng của lớp (228, chốt 16/12): Tuần này em học · Sắp học · Các tuần trước, hoặc Cả năm.
// Học liệu (Bài giảng, Phiếu học tập) mở từ tuần bắt đầu của chủ đề, database chặn (my_student_topic_ids). Phiếu tải về được, bài giảng chỉ xem.
import { useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../../lib/supabase'
import { TrackName } from '../../components/TrackName'
import { ElView } from '../../components/ElView'
import { Icon } from '../../components/Icon'
import { FileViewer, fileKind } from '../../components/FileViewer'
import { useBackClose } from '../../lib/history'
import { embedUrl } from '../elearning/common'
import { openFile } from '../../lib/files'
import { Viewer, type TopicItem } from '../topicContents'
import { Tabs, dueLabel, fmtDM, handoff } from '../teacher/common'
import { mayLeave } from '../../lib/leaveGuard'
import { useMe } from './common'
import { needsWork, useMyWork, type Assign, type Sub } from './Assignments'
import { SubmitWork } from './SubmitWork'
import { TestWork } from './TestWork'
import { fmtScore } from '../../lib/workFiles'
import { DeckView, deckOf, type SessionContent } from '../../lib/deck'
import '../../styles/teach.css'

export type StemTopic = { topic_id: string; title: string; track_code: string; week_from: number; week_to: number; week_now: number; opens_on: string | null
  is_open: boolean; taught: boolean; teachers: string | null; lectures: number; worksheets: number }
type Kind = 'lecture' | 'worksheet' | 'test'

/** Mục trong danh sách: học liệu của chủ đề, hoặc bài giảng tương tác (232, my_topic_lessons) có sẵn các trang ở `deck` */
type Item = TopicItem & { deck?: SessionContent }

/** null = đang tải */
export function useStemTopics(studentId: string | null) {
  const [rows, setRows] = useState<StemTopic[] | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let off = false
    setRows(null); setErr('')
    if (studentId) supabase.rpc('my_student_topics', { p_student: studentId }).then(({ data, error }) => { if (off) return
      if (error) setErr('Chưa tải được chủ đề. Em tải lại trang giúp nhé.')
      const l = (data ?? []) as StemTopic[], open = new Set(l.filter(x => x.is_open).map(x => x.topic_id))   // chủ đề dạy hai lần: đã mở lần đầu thì mở luôn
      setRows(l.map(x => ({ ...x, is_open: open.has(x.topic_id) }))) })
    return () => { off = true }
  }, [studentId])
  return { rows, err, now: rows?.[0]?.week_now ?? 0 }
}

const keyOf = (t: StemTopic) => `${t.topic_id}|${t.week_from}|${t.track_code}`
const weeks = (t: StemTopic) => t.week_from === t.week_to ? `Tuần ${t.week_from}` : `Tuần ${t.week_from}–${t.week_to}`
const dm = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`
export const isNow = (t: StemTopic, w = t.week_now) => t.week_from <= w && t.week_to >= w
function state(t: StemTopic): [string, string] {
  if (t.taught) return ['Đã học', 'good']
  if (t.week_from > t.week_now) return ['Sắp học', '']
  if (t.week_to < t.week_now) return ['Đã qua', '']
  const n = t.week_to - t.week_from + 1
  return [n > 1 ? `Đang học · tuần ${t.week_now - t.week_from + 1}/${n}` : 'Đang học', 'info']
}

/** Mở một chủ đề ở màn Chủ đề từ Tổng quan */
export const askStemTopic = (t: StemTopic, kind?: Kind) => handoff.set('student.stemtopic', JSON.stringify([keyOf(t), kind ?? null]))
const takeStemTopic = (): [string, Kind | null] | null => { try { return JSON.parse(handoff.take('student.stemtopic') ?? 'null') } catch { return null } }

export function StemTopicCard({ t, onOpen }: { t: StemTopic; onOpen: (kind?: Kind) => void }) {
  const [label, tone] = state(t)
  const go = t.is_open ? () => onOpen() : undefined
  const part = (k: Kind, name: string, n: number) => n > 0 && <button type="button" className="linkbtn" onClick={e => { e.stopPropagation(); onOpen(k) }}>{name} ({n})</button>
  return <section className={'stcard' + (isNow(t) && !t.taught ? ' now' : '') + (t.is_open ? ' clickrow' : ' wait')} role={go ? 'button' : undefined} tabIndex={go ? 0 : undefined}
    onClick={go} onKeyDown={e => { if (go && e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go() } }}>
    <div className="strow"><TrackName code={t.track_code} /><span className={'pill ' + tone}>{label}</span></div>
    <b className="sttitle" title={t.title}>{t.title}</b>
    <span className="sub">{weeks(t)}{t.teachers && ` · ${t.teachers}`}</span>
    <div className="stfoot">{!t.is_open ? <span className="sub">{t.opens_on ? `Mở từ ${dm(t.opens_on)}` : 'Chưa mở'}</span>
      : t.lectures + t.worksheets ? <>{part('lecture', 'Bài giảng', t.lectures)}{part('worksheet', 'Phiếu học tập', t.worksheets)}</> : <span className="sub">Chưa có học liệu</span>}</div>
  </section>
}

export function StemTopics({ studentId, orgId }: { studentId: string; orgId: string | null }) {
  const { rows, err, now } = useStemTopics(studentId)
  const [pre] = useState(takeStemTopic)
  const [open, setOpen] = useState<{ key: string; kind?: Kind } | null>(pre ? { key: pre[0], kind: pre[1] ?? undefined } : null)
  const [span, setSpan] = useState<'now' | 'year'>('now')
  const [off, setOff] = useState(0)   // ← →: lệch bao nhiêu tuần so với tuần này
  const [q, setQ] = useState('')
  useBackClose(!!open, () => setOpen(null))
  if (err) return <p className="msg" role="alert">{err}</p>
  if (!rows) return <p className="sub">Đang tải…</p>
  const cur = open && rows.find(t => keyOf(t) === open.key && t.is_open)
  if (cur) return <StemTopicDetail key={open!.key} t={cur} studentId={studentId} orgId={orgId} start={open!.kind} onBack={() => setOpen(null)} />
  if (!rows.length) return <p className="sub">Lớp em chưa có chủ đề STEM trong năm học này.</p>

  const w = now + off, last = Math.max(...rows.map(t => t.week_to))
  const find = q.trim().toLowerCase()
  const grid = (title: string, l: StemTopic[], empty?: string): ReactNode => (l.length > 0 || empty) && <>
    <h3 className="sthead">{title}</h3>
    {l.length ? <div className="stgrid">{l.map(t => <StemTopicCard key={keyOf(t)} t={t} onOpen={kind => setOpen({ key: keyOf(t), kind })} />)}</div> : <p className="sub">{empty}</p>}</>
  return <>
    <div className="sttools">
      <input type="search" placeholder="Tìm chủ đề…" aria-label="Tìm chủ đề" value={q} onChange={e => setQ(e.target.value)} />
      <span className="segmented" role="group" aria-label="Khoảng thời gian">{([['now', 'Đang học'], ['year', 'Cả năm']] as const).map(([k, l]) =>
        <button key={k} type="button" className={span === k ? 'on' : ''} aria-pressed={span === k} onClick={() => setSpan(k)}>{l}</button>)}</span>
      {span === 'now' && !find && now > 0 && <span className="stweek">
        <button type="button" className="iconbtn" aria-label="Tuần trước" disabled={w <= 1} onClick={() => setOff(off - 1)}><Icon n="chevLeft" size={16} /></button>
        <b>Tuần {w}</b>
        <button type="button" className="iconbtn" aria-label="Tuần sau" disabled={w >= last} onClick={() => setOff(off + 1)}><Icon n="chevRight" size={16} /></button>
        {off !== 0 && <button type="button" className="linkbtn" onClick={() => setOff(0)}>Về tuần này</button>}</span>}
    </div>
    {find ? grid('Kết quả tìm', rows.filter(t => t.title.toLowerCase().includes(find)), 'Không có chủ đề nào khớp.')
      : span === 'year' ? grid(`Cả năm · ${rows.length} chủ đề`, rows)
      : <>{grid(off ? `Tuần ${w}` : 'Tuần này em học', rows.filter(t => isNow(t, w)), off ? 'Tuần này không có chủ đề STEM.' : 'Tuần này lớp em không có chủ đề STEM.')}
        {grid('Sắp học', rows.filter(t => t.week_from > w).slice(0, 3))}
        {grid('Các tuần trước', rows.filter(t => t.week_to < w).sort((a, b) => b.week_to - a.week_to).slice(0, 3))}</>}
  </>
}

const tagOf = (i: Item) => { if (i.deck) return 'Bài tương tác'
  if (i.exam_id) return 'Làm trên máy'
  if (!i.file_path) return i.url ? (embedUrl(i.url) ? 'Video' : 'Liên kết') : 'Bài đọc'
  const k = fileKind(i.file_name ?? i.file_path); return k === 'pdf' ? 'PDF' : k === 'image' ? 'Hình ảnh' : k === 'video' ? 'Video' : /\.pptx?$/i.test(i.file_name ?? i.file_path) ? 'PowerPoint' : /\.docx?$/i.test(i.file_name ?? i.file_path) ? 'Word' : 'Tệp' }

/** Nhãn bài giao của một phiếu trong danh sách: hạn nộp, Đã nộp, điểm */
function workTag(a?: Assign, s?: Sub): [string, string] | null {
  if (!a) return null
  if (s?.status === 'graded') return [`${fmtScore(s.score ?? 0)}/${fmtScore(a.max_score)}`, 'good']
  if (s?.status === 'returned') return ['Làm lại', 'warn']
  if (s) return ['Đã nộp', 'info']
  return a.status === 'open' ? [a.exam_id ? 'Cần làm' : 'Cần nộp', 'warn'] : ['Đã đóng', '']
}

function StemTopicDetail({ t, studentId, orgId, start, onBack }: { t: StemTopic; studentId: string; orgId: string | null; start?: Kind; onBack: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null)
  const [err, setErr] = useState('')
  const [kind, setKind] = useState<Kind>(start ?? (t.lectures || !t.worksheets ? 'lecture' : 'worksheet'))
  const [sel, setSel] = useState<string | null>(null)   // null: màn rộng xem mục đầu, điện thoại xem danh sách
  useEffect(() => { let off = false
    Promise.all([supabase.from('program_topic_items').select('*').eq('topic_id', t.topic_id).in('kind', ['lecture', 'worksheet']).order('seq'),
      supabase.rpc('my_topic_lessons', { p_topic: t.topic_id, p_student: studentId })]).then(([a, b]) => { if (off) return
      if (a.error || b.error) setErr('Chưa tải được học liệu. Em tải lại trang giúp nhé.')
      // Bài giảng tương tác đứng trước tệp / link, như mục Bài giảng của giáo viên
      const decks = ((b.data ?? []) as { id: string; title: string; program: string | null; slides: any; lesson: unknown }[])
        .map(x => ({ id: x.id, kind: 'lecture', title: x.title, deck: { kind: 'library', title: x.title, program: x.program, slides: x.slides, lesson: x.lesson } }) as unknown as Item)
      setItems([...decks, ...((a.data ?? []) as Item[])]) })
    return () => { off = true } }, [t.topic_id, studentId])
  const me = useMe(studentId), work = useMyWork(me)
  // Bài kiểm tra (234): chỉ thấy khi thầy cô đã giao, lấy từ bài được giao chứ không từ học liệu
  const tests = work.assigns.filter(a => a.source?.kind === 'test' && a.source.topic_id === t.topic_id)
  const list: Item[] = kind === 'test' ? tests.map(a => ({ ...a.source, id: a.topic_item_id, kind: 'test', title: a.title, exam_id: a.exam_id }) as unknown as Item) : (items ?? []).filter(i => i.kind === kind)
  const cur = list.find(i => i.id === sel) ?? list[0]
  // Phiếu thầy cô đã giao cho lớp (231): xem theo bản lúc giao, nộp bài ngay tại đây
  const given = cur && cur.kind !== 'lecture' ? work.assigns.find(a => a.topic_item_id === cur.id) : undefined
  const pick = (id: string | null) => { if (mayLeave()) setSel(id) }
  const [label, tone] = state(t)
  return <ElView back="Chủ đề" onBack={onBack} title={<>{t.title} <span className={'pill ' + tone}>{label}</span></>} sub={<><TrackName code={t.track_code} /> · {weeks(t)}{t.teachers && ` · ${t.teachers}`}</>}>
    <section className="panel">
      <Tabs<Kind> value={kind} onChange={k => { if (mayLeave()) { setKind(k); setSel(null) } }} items={[['lecture', 'Bài giảng', items ? items.filter(i => i.kind === 'lecture').length : t.lectures], ['worksheet', 'Phiếu học tập', items ? items.filter(i => i.kind === 'worksheet').length : t.worksheets],
        ...(tests.length || kind === 'test' ? [['test', 'Bài kiểm tra', tests.length] as [Kind, string, number]] : [])]} />
      {err ? <p className="msg" role="alert">{err}</p> : !items ? <p className="sub">Đang tải…</p>
        : !cur ? <p className="sub">{kind === 'lecture' ? 'Chủ đề chưa có bài giảng.' : kind === 'test' ? 'Thầy cô chưa giao bài kiểm tra.' : 'Chủ đề chưa có phiếu học tập.'}</p>
        : <div className={'stview' + (sel ? ' picked' : '')}>
          <div className="stlist" role="list">{list.map(i => { const a = i.kind !== 'lecture' ? work.assigns.find(x => x.topic_item_id === i.id) : undefined, tag = workTag(a, a && work.subOf(a)); return <button key={i.id} type="button" role="listitem" className={'stitem' + (i === cur ? ' on' : '')} aria-current={i === cur} onClick={() => pick(i.id)}>
            <Icon n={i.deck ? 'layers' : tagOf(i) === 'Video' ? 'film' : tagOf(i) === 'Hình ảnh' ? 'image' : 'fileText'} size={18} /><span><b>{i.title}</b><small className="sub">{tagOf(i)}{a?.due_at && ` · Hạn ${fmtDM(new Date(a.due_at))}`}</small></span>{tag && <span className={'pill ' + tag[1]}>{tag[0]}</span>}</button> })}</div>
          <div className="stbody"><button type="button" className="ghostbtn stback" onClick={() => pick(null)}>← Danh sách</button>
            {given?.exam_id && me ? <>{given.instructions && <div className="answer">{given.instructions}</div>}<TestWork key={'t' + cur.id} a={given} sub={work.subOf(given)} me={me} onDone={work.reload} /></>
              : given?.source && me ? <><SheetCard key={cur.id} s={given.source} id={cur.id} due={given.due_at} note={given.instructions} done={!needsWork(given, work.subOf(given))} /><SubmitWork key={'w' + cur.id} a={given} sub={work.subOf(given)} me={me} orgId={orgId} onDone={work.reload} /></>
              : cur.deck ? <LessonDeck key={cur.id} c={cur.deck} /> : <ItemView key={cur.id} i={cur} />}</div>
        </div>}
    </section>
  </ElView>
}

/** Bài giảng tương tác: xem từng trang, ← → chuyển trang. Câu hỏi hiện phương án, không kèm đáp án (trả lời ở lớp) */
function LessonDeck({ c }: { c: SessionContent }) {
  const [n, setN] = useState(0)
  const pages = deckOf(c), i = Math.min(n, pages.length - 1)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable], .draglist')) return
      if (e.key === 'ArrowRight') setN(x => Math.min(pages.length - 1, x + 1)); else if (e.key === 'ArrowLeft') setN(x => Math.max(0, x - 1)) }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [pages.length])
  if (!pages.length) return <p className="sub">Bài giảng này chưa có nội dung.</p>
  return <div className="stdeck">
    <DeckView key={pages[i].id} page={pages[i]} n={i + 1} total={pages.length} />
    <div className="stdecknav">
      <button type="button" disabled={i === 0} onClick={() => setN(i - 1)}><Icon n="chevLeft" size={16} /> Trang trước</button>
      <span className="sub" aria-live="polite">{i + 1}/{pages.length}</span>
      <button type="button" className="primary" disabled={i === pages.length - 1} onClick={() => setN(i + 1)}>Trang sau <Icon n="chevRight" size={16} /></button>
    </div>
  </div>
}

/** Nội dung một mục: PDF, ảnh, video mở trong trang; Word / PowerPoint xem qua Office Online như màn của giáo viên; liên kết nhúng được thì nhúng */
function ItemView({ i, dl = i.kind === 'worksheet' }: { i: TopicItem; dl?: boolean }) {
  const name = i.file_name ?? i.file_path ?? ''
  const office = !!i.file_path && fileKind(name) === 'office'
  return <div className="stitemview">
    {i.file_path && !office && <FileViewer path={i.file_path} name={name} allowDownload={dl} />}
    {office && <>{dl && <button type="button" onClick={() => openFile(i.file_path!)}><Icon n="download" size={15} /> Tải về</button>}<Viewer item={i} /></>}
    {!i.file_path && i.url && (embedUrl(i.url) || /docs\.google\.com/.test(i.url) ? <Viewer item={i} />
      : <a className="filebtn" href={i.url} target="_blank" rel="noopener noreferrer">Mở liên kết ↗</a>)}
    {i.detail && <p className="stdetail">{i.detail}</p>}
    {i.content?.parts?.map((x, k) => <section key={k}>{x.title && <h4>{x.title}</h4>}<p className="stdetail">{x.body}</p></section>)}
    {!i.file_path && !i.url && !i.detail && !i.content?.parts?.length && <p className="sub">Mục này chưa có nội dung.</p>}
  </div>
}

/** Nội dung phiếu chụp lúc giao (assignments.source, 231) */
export type SheetSource = Pick<TopicItem, 'title' | 'detail' | 'url' | 'file_path' | 'file_name' | 'content'> & { topic_id: string; topic: string | null; kind?: 'worksheet' | 'test'; questions?: number | null }

/** Thẻ phiếu đã giao: Xem mở nội dung ngay dưới thẻ, Tải về để in */
export function SheetCard({ s, id, due, note, done }: { s: SheetSource; id: string; due?: string | null; note?: string | null; done?: boolean }) {
  const [open, setOpen] = useState(false)
  const i = { ...s, id, kind: 'worksheet', seq: 1, material_group_id: null, qty: null, unit: null, per: null, exam_id: null } as TopicItem
  const d = done && due ? { text: `Hạn ${fmtDM(new Date(due))}`, tone: '' } : dueLabel(due ?? null)
  return <section className="wkbox wksheet">
    <div className="wkhead"><span className="wkft">{tagOf(i)}</span><h4>{s.title}</h4></div>
    {note && <p className="stdetail">{note}</p>}
    <div className="wkadd"><button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)}>{open ? 'Thu gọn' : 'Xem'}</button>
      {s.file_path && <button type="button" onClick={() => openFile(s.file_path!)}><Icon n="download" size={15} /> Tải về</button>}
      {due && <span className={'sub due ' + d.tone}>{d.text}{d.tone === 'bad' && ' · vẫn nộp được'}</span>}</div>
    {open && <ItemView i={i} dl={false} />}
  </section>
}
