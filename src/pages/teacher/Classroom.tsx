import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { supabase } from '../../lib/supabase'
import { ONLY_PH1 } from '../../lib/nav'
import { TProps, NoTeacher, useMyClasses } from './common'
import { Icon } from '../../components/Icon'
import { DeckView, deckOf, type SessionContent } from '../../lib/deck'
import { TAUGHT_EVENT, useTeach, type TeachStart } from '../../lib/teach'
import { LectureFile, type TopicItem } from '../topicContents'
import { loadLivePlans, loadOrgTaught } from '../ppct/org'
import { itemKey } from '../ppct/school'
import { schoolYear } from '../department/Governance'
import { useEscBack } from '../../components/DetailHead'
import '../../styles/teach.css'

type Session = { id: string; class_id: string; title: string; pin: string; status: string; topic_id: string | null; current_slide: number; started_at: string; classes?: { name: string } | null }
type Student = { id: string; full_name: string }
type Borrow = { id: string; title: string; items: string | null; item_list: { name: string; qty: number }[]; status: string; on_date: string }
type TodayEntry = { id: string; subject: string; kind: string; class_id: string; classes: { name: string } | null; period_configs: { name: string; starts_at: string } | null; stem_rooms: { name: string } | null }

const todayWeekday = () => { const d = new Date().getDay(); return d === 0 ? 0 : d + 1 }
const localDate = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10) }
const SES_COLS = 'id, class_id, title, pin, status, topic_id, current_slide, started_at, classes(name)'
const loadLive = async (teacherId: string) => ((await supabase.from('class_sessions').select(SES_COLS).eq('teacher_id', teacherId).eq('status', 'live').order('started_at', { ascending: false }).limit(1)).data?.[0] ?? null) as unknown as Session | null
/** Link trong mã QR: học sinh quét, đăng nhập (nếu chưa) là vào thẳng tiết học */
export const joinUrl = (pin: string) => `${location.origin}/?pin=${pin}`

// Giáo dục STEM (giáo viên): tiết dạy hôm nay, tiết đang mở, nút Dạy trên lớp
export function TeacherClassroom({ teacherId }: TProps) {
  const teach = useTeach()
  const [today, setToday] = useState<TodayEntry[] | null>(null)
  const [borrows, setBorrows] = useState<Borrow[]>([])
  const [live, setLive] = useState<Session | null>(null)
  useEffect(() => {
    if (!teacherId) return
    supabase.from('timetable_entries').select('id, subject, kind, class_id, classes(name), period_configs(name, starts_at), stem_rooms(name)').eq('teacher_id', teacherId).eq('weekday', todayWeekday())
      .then(({ data }) => setToday(((data as unknown as TodayEntry[]) ?? []).sort((a, b) => (a.period_configs?.starts_at ?? '').localeCompare(b.period_configs?.starts_at ?? ''))))
    supabase.from('borrow_requests').select('id, title, items, item_list, status, on_date').eq('teacher_id', teacherId).eq('on_date', localDate()).in('status', ['approved', 'lent']).then(({ data }) => setBorrows((data as Borrow[]) ?? []))
    const look = () => { loadLive(teacherId).then(setLive) }
    look(); window.addEventListener('kdi-teach-closed', look); return () => window.removeEventListener('kdi-teach-closed', look)
  }, [teacherId])
  if (!teacherId) return <NoTeacher />
  return <div className="twocol">
    <div className="panel">
      <h3>Tiết dạy hôm nay</h3>
      {live && <button className="todo hi" type="button" onClick={() => teach?.({ sessionId: live.id })}><span><b>Đang mở: {live.title}</b><br /><small>{live.classes?.name}</small></span><small>Vào tiết</small></button>}
      {!today ? <small>Đang tải…</small> : today.length === 0 && <small>Hôm nay không có tiết trong thời khoá biểu.</small>}
      {today?.map(t => (
        <button key={t.id} className="todo" type="button" onClick={() => teach?.({ classId: t.class_id })}>
          <span><b>{t.period_configs?.name}</b> · {t.subject}{t.kind === 'stem' && <span className="badge">STEM</span>}<br />
            <small>{t.classes?.name}{t.stem_rooms ? ` · ${t.stem_rooms.name}` : ''}</small></span>
          <small>Dạy trên lớp</small>
        </button>
      ))}
      <div className="tools" style={{ marginTop: 10 }}><button type="button" className="primary" onClick={() => teach?.({})}>Dạy trên lớp</button></div>
    </div>
    {/* Mượn thiết bị thuộc phân hệ 3: site xem thử chỉ phân hệ 1 không có */}
    {!ONLY_PH1 && <div className="panel"><h3>Thiết bị mượn hôm nay</h3><BorrowList items={borrows} /></div>}
  </div>
}

// ===== Màn Dạy trên lớp (230, chốt 16/12): phủ cả cửa sổ, ← quay lại đúng màn đang mở bên dưới =====
type Opt = { key: string; label: string; group: string }
export function TeachPage({ start, teacherId, orgId, onClose }: { start: TeachStart; teacherId: string | null; orgId: string | null; onClose: () => void }) {
  const classes = useMyClasses(teacherId)
  const [live, setLive] = useState<Session | null>(null)
  const [other, setOther] = useState<Session | null>(null)   // tiết khác đang mở
  const [ready, setReady] = useState(false)
  const [opts, setOpts] = useState<Opt[] | null>(null)
  const [topic, setTopic] = useState<{ id: string; title: string; grade: number } | null>(null)
  const [pick, setPick] = useState({ cls: start.classId ?? '', lec: '' })
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const close = () => { window.dispatchEvent(new Event('kdi-teach-closed')); onClose() }
  useEscBack(close)

  useEffect(() => {
    if (!teacherId) return setReady(true)
    ;(async () => {
      const cur = start.sessionId ? ((await supabase.from('class_sessions').select(SES_COLS).eq('id', start.sessionId).maybeSingle()).data as unknown as Session | null) : await loadLive(teacherId)
      if (start.sessionId && cur?.status === 'live') setLive(cur); else if (cur?.status === 'live') setOther(cur)
      setReady(true)
    })()
  }, [teacherId, start.sessionId])
  useEffect(() => { (async () => {
    if (!teacherId) return
    const L: Opt[] = []
    let tid = start.topicId ?? null
    const plans = supabase.from('lesson_plans').select('id, title, status, teacher_id, topic_id, is_template').is('draft_of', null)
    if (start.planId) {
      const { data } = await supabase.from('lesson_plans').select('id, title, topic_id').eq('id', start.planId).maybeSingle()
      if (data) { L.push({ key: 'plan:' + data.id, label: data.title, group: 'Bài giảng' }); tid = tid ?? data.topic_id }
    } else if (tid) {
      const [lib, it, mine] = await Promise.all([
        supabase.from('library_items').select('id, title').eq('kind', 'lesson').eq('status', 'published').eq('topic_id', tid).order('title'),
        supabase.from('program_topic_items').select('id, title, file_name').eq('kind', 'lecture').eq('topic_id', tid).order('seq'),
        plans.eq('topic_id', tid).or(`teacher_id.eq.${teacherId},status.eq.published`).order('updated_at', { ascending: false })])
      for (const x of (lib.data ?? [])) L.push({ key: 'library:' + x.id, label: x.title, group: 'Bài giảng tương tác của chủ đề' })
      for (const x of (it.data ?? []) as any[]) L.push({ key: 'item:' + x.id, label: x.title + (x.file_name ? ` (${x.file_name.split('.').pop()})` : ''), group: 'Tệp, link của chủ đề' })
      for (const x of (mine.data ?? []) as any[]) L.push({ key: 'plan:' + x.id, label: x.title, group: x.teacher_id === teacherId ? 'Bài của tôi' : 'Bài của đồng nghiệp' })
    } else {
      const { data } = await plans.or(`teacher_id.eq.${teacherId},is_template.eq.true,status.eq.published`).order('updated_at', { ascending: false })
      for (const x of (data ?? []) as any[]) L.push({ key: 'plan:' + x.id, label: x.title, group: x.teacher_id === teacherId ? 'Bài của tôi' : 'Kho chung' })
      L.sort((a, b) => Number(b.group === 'Bài của tôi') - Number(a.group === 'Bài của tôi'))
    }
    if (tid) supabase.from('program_topics').select('id, title, grade').eq('id', tid).maybeSingle().then(({ data }) => setTopic(data as typeof topic))
    setOpts(L)
    const want = start.libraryId ? 'library:' + start.libraryId : start.itemId ? 'item:' + start.itemId : ''
    setPick(v => ({ ...v, lec: L.some(o => o.key === want) ? want : start.planId || tid ? L[0]?.key ?? '' : '' }))
  })() }, [teacherId, start.topicId, start.planId])   // eslint-disable-line react-hooks/exhaustive-deps

  // Dạy theo chủ đề: chỉ các lớp cùng khối với chủ đề
  const list = topic && classes.some(c => c.grade === topic.grade) ? classes.filter(c => c.grade === topic.grade) : classes
  const cls = list.some(c => c.id === pick.cls) ? pick.cls : list[0]?.id ?? ''
  async function open(e: React.FormEvent) {
    e.preventDefault()
    if (other && other.class_id === cls && !confirm(`Lớp ${other.classes?.name ?? ''} đang có tiết "${other.title}". Mở tiết mới thì tiết đó kết thúc. Tiếp tục?`)) return
    const [k, id] = pick.lec.split(':')
    setBusy(true); setErr('')
    const { data, error } = await supabase.rpc('start_class_lesson', { p_class: cls, p_title: '', p_plan: k === 'plan' ? id : null, p_library: k === 'library' ? id : null,
      p_item: k === 'item' ? id : null, p_topic: topic?.id ?? start.topicId ?? null, p_teacher: teacherId })
    setBusy(false)
    if (error) return setErr(/function|schema cache/i.test(error.message) ? 'Máy chủ chưa cập nhật (migration 230). Hãy thử lại sau ít phút.' : error.message)
    setLive({ ...(data as Session), classes: { name: classes.find(c => c.id === cls)?.name ?? '' } })
  }
  const groups = [...new Set((opts ?? []).map(o => o.group))]
  return <div className="teachwrap" data-teach>
    {!teacherId ? <><TeachHead title="Dạy trên lớp" onBack={close} /><NoTeacher /></>
      : live ? <LiveClass session={live} orgId={orgId} teacherId={teacherId} onBack={close} />
      : <><TeachHead title="Dạy trên lớp" sub={topic?.title} onBack={close} />
        <form className="panel lvstart" onSubmit={open}>
          {other && <div className="lvother"><span>Đang mở: <b>{other.title}</b> · {other.classes?.name}</span><button type="button" onClick={() => setLive(other)}>Vào tiết</button></div>}
          <label className="field"><span>Lớp *</span>
            <select required value={cls} onChange={e => setPick({ ...pick, cls: e.target.value })}>{list.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label className="field"><span>Bài giảng</span>
            <select value={pick.lec} onChange={e => setPick({ ...pick, lec: e.target.value })} disabled={!opts}>
              {groups.map(g => <optgroup key={g} label={g}>{opts!.filter(o => o.group === g).map(o => <option key={o.key} value={o.key}>{o.label}</option>)}</optgroup>)}
              <option value="">{opts ? 'Không dùng bài giảng (chỉ mở lớp)' : 'Đang tải…'}</option>
            </select></label>
          {ready && !classes.length && <p className="sub">Chưa được phân công lớp nào nên chưa mở lớp được.</p>}
          {err && <p className="msg">{err}</p>}
          <div className="tools"><button className="primary" type="submit" disabled={busy || !cls || !opts}>Mở lớp</button></div>
        </form></>}
  </div>
}

function TeachHead({ title, sub, onBack, children }: { title: string; sub?: string; onBack: () => void; children?: React.ReactNode }) {
  return <div className="lvhead"><button type="button" className="pdicon" onClick={onBack} title="Quay lại (Esc)" aria-label="Quay lại"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg></button>
    <h1 title={title}>{title}</h1>{sub && <span className="sub">{sub}</span>}<span className="lvacts">{children}</span></div>
}

function BorrowList({ items }: { items: Borrow[] }) {
  if (!items.length) return <small>Không có thiết bị mượn được duyệt cho hôm nay. Gửi phiếu ở mục Đặt phòng STEM → Mượn thiết bị.</small>
  return (
    <>{items.map(b => (
      <div className="roomrow" key={b.id}>
        <span><b>{b.title}</b><br /><small>{b.item_list?.length ? b.item_list.map(x => `${x.name} × ${x.qty}`).join(', ') : b.items}</small></span>
        <span className={'pill ' + (b.status === 'lent' ? 'active' : 'maintenance')}>{b.status === 'lent' ? 'Đã nhận' : 'Đã duyệt'}</span>
      </div>
    ))}</>
  )
}

type Tool = '' | 'random' | 'timer' | 'board' | 'notes' | 'assign' | 'devices' | 'joined'
const TOOLS: [Tool, string, string][] = [['random', 'Gọi ngẫu nhiên', 'wheel'], ['timer', 'Hẹn giờ', 'clock'], ['board', 'Bảng trắng', 'pencil'], ['assign', 'Giao bài', 'clipboard'], ['notes', 'Ghi chú', 'fileText'], ['devices', 'Thiết bị', 'wrench']]
type Mark = { plan_id: string; class_id: string; slot: number; topic_id: string; periods: number; weeks: number }

function LiveClass({ session, orgId, teacherId, onBack }: { session: Session; orgId: string | null; teacherId: string; onBack: () => void }) {
  const className = session.classes?.name ?? '', lop = /^lớp\b/i.test(className) ? className : 'lớp ' + className
  const [content, setContent] = useState<SessionContent | null>(null)
  const [i, setI] = useState(session.current_slide ?? 0)
  const [joined, setJoined] = useState<Student[]>([])
  const [roster, setRoster] = useState<Student[]>([])
  const [borrows, setBorrows] = useState<Borrow[]>([])
  const [tool, setTool] = useState<Tool>('')
  const [reveal, setReveal] = useState(false)
  const [qr, setQr] = useState(''), [showQr, setShowQr] = useState(false)
  const [msg, setMsg] = useState('')
  const [ask, setAsk] = useState<Mark | null | undefined>(undefined)   // undefined: chưa hỏi; null: kết thúc không ghi được Đã dạy
  const [full, setFull] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const pages = deckOf(content)
  const page = pages[i], cur = page?.slide

  useEffect(() => { supabase.rpc('class_session_content', { p_session: session.id }).then(({ data, error }) => { if (error) setMsg(error.message); setContent((data ?? { kind: 'none', title: session.title }) as SessionContent) }) }, [session.id])
  useEffect(() => { QRCode.toDataURL(joinUrl(session.pin), { margin: 1, width: 480, errorCorrectionLevel: 'M' }).then(setQr) }, [session.pin])
  useEffect(() => { supabase.from('borrow_requests').select('id, title, items, item_list, status, on_date').eq('teacher_id', teacherId).eq('on_date', localDate()).in('status', ['approved', 'lent']).then(({ data }) => setBorrows((data as Borrow[]) ?? [])) }, [teacherId])
  useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f) }, [])
  // Học sinh đã vào lớp (làm mới mỗi 5 giây)
  useEffect(() => {
    supabase.from('students').select('id, full_name').eq('class_id', session.class_id).order('student_code').then(({ data }) => setRoster(data ?? []))
    const tick = () => supabase.from('class_session_attendance').select('students(id, full_name)').eq('session_id', session.id)
      .then(({ data }) => setJoined(((data as any[]) ?? []).map(x => x.students).filter(Boolean)))
    tick(); const h = setInterval(tick, 5000); return () => clearInterval(h)
  }, [session.id])

  async function goto(n: number) {
    const j = Math.max(0, Math.min(pages.length - 1, n)); setI(j); setReveal(false)
    const { error } = await supabase.from('class_sessions').update({ current_slide: j }).eq('id', session.id)
    if (error) setMsg('Máy học sinh chưa chuyển trang theo: ' + error.message)
  }
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select, .dkbody') || !pages.length) return
      if (e.key === 'ArrowRight' || e.key === 'PageDown') goto(i + 1)
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') goto(i - 1)
    }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [i, pages.length])

  // Kết thúc tiết: chủ đề có trong phân phối đang dùng của lớp, đã tới tuần, chưa ghi và được quyền ghi thì hỏi luôn Đã dạy
  async function askEnd() {
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
    let m: Mark | null = null
    if (session.topic_id && orgId) {
      const { list } = await loadLivePlans(schoolYear(), orgId)
      const hit = list.flatMap(b => b.items.filter(it => it.topic_id === session.topic_id).map(it => ({ b, it })))
      const done = await loadOrgTaught([...new Set(hit.map(h => h.b.plan.id))])
      for (const { b, it } of hit) {
        if (done.some(t => t.plan_id === b.plan.id && t.class_id === session.class_id && itemKey(t) === itemKey(it))) continue
        const { data } = await supabase.rpc('ppct_org_mark_ok', { p_plan: b.plan.id, p_class: session.class_id, p_slot: it.slot, p_topic: it.topic_id, p_insert: true })
        if (data === true) { m = { plan_id: b.plan.id, class_id: session.class_id, slot: it.slot, topic_id: it.topic_id, periods: it.periods, weeks: it.week_to - it.week_from + 1 }; break }
      }
    }
    setAsk(m)
  }
  async function end(mark: boolean) {
    if (mark && ask) {
      const { weeks: _, ...row } = ask
      const { error } = await supabase.from('ppct_org_taught').insert(row)
      if (error) { setAsk(undefined); return setMsg('Chưa ghi nhận được Đã dạy: ' + error.message) }
      window.dispatchEvent(new Event(TAUGHT_EVENT))
    }
    const { error } = await supabase.rpc('end_class_session', { p_session: session.id })
    if (error) { setAsk(undefined); return setMsg(error.message) }
    onBack()
  }
  const fullscreen = () => { const el = stage.current; if (!el) return; document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen?.() }
  const pin = <b className="lvpin">{session.pin.slice(0, 3)} {session.pin.slice(3)}</b>
  const side = cur?.kind === 'question' || (tool && tool !== 'board')

  return <>
    <TeachHead title={session.title} sub={`${className} · bắt đầu ${new Date(session.started_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`} onBack={onBack}>
      <button type="button" className="lvcode" onClick={() => setShowQr(true)} title="Hiện mã to và mã QR cho học sinh"><span>Mã vào lớp</span>{pin}</button>
      <button type="button" className={tool === 'joined' ? 'on' : ''} onClick={() => setTool(tool === 'joined' ? '' : 'joined')}><Icon n="users" /> {joined.length}/{roster.length} đã vào</button>
      <button type="button" onClick={askEnd}>Kết thúc tiết</button>
    </TeachHead>
    {msg && <p className="msg">{msg}</p>}
    <div className={'lvstage' + (side ? ' hasside' : '')} ref={stage}>
      <div className="lvmain">
        {!content ? <div className="slide empty">Đang tải bài giảng…</div>
          : content.kind === 'item' && content.item ? <LectureFile item={content.item as TopicItem} />
          : pages.length ? <DeckView page={page} reveal={reveal} n={i + 1} total={pages.length} />
          : <div className="slide title"><span className="slidekind">Lớp học STEM</span><h2>{session.title}</h2></div>}
        {tool === 'board' && <Whiteboard onClose={() => setTool('')} />}
      </div>
      {side && <aside className="lvside">
        {cur?.kind === 'question' && <VoteTally sessionId={session.id} slide={cur} reveal={reveal} joined={joined.length} />}
        {tool && tool !== 'board' && <div className="lvtool"><div className="lvtoolh"><b>{tool === 'joined' ? `Đã vào lớp (${joined.length}/${roster.length})` : TOOLS.find(t => t[0] === tool)?.[1]}</b>
            <button type="button" className="x" aria-label="Đóng" onClick={() => setTool('')}>×</button></div>
          {tool === 'random' && <RandomCall pool={joined.length ? joined : roster} fromJoined={joined.length > 0} />}
          {tool === 'timer' && <Timer preset={cur?.kind === 'task' ? cur.minutes : page?.block?.minutes} />}
          {tool === 'notes' && <Notes sessionId={session.id} />}
          {tool === 'devices' && <BorrowList items={borrows} />}
          {tool === 'assign' && <QuickAssign classId={session.class_id} orgId={orgId} teacherId={teacherId} suggestion={cur?.kind === 'task' ? cur.title : session.title} onDone={m => { setMsg(m); setTool('') }} />}
          {tool === 'joined' && <div className="lvroster">{roster.map(s => { const on = joined.some(x => x.id === s.id); return <span key={s.id} className={on ? 'on' : ''}>{on ? '✓ ' : ''}{s.full_name}</span> })}{!roster.length && <small className="sub">Lớp chưa có học sinh.</small>}</div>}
        </div>}
      </aside>}
      <div className="lvbar" role="toolbar" aria-label="Công cụ lớp học">
        <span className="lvtools">{TOOLS.map(([k, l, ic]) => <button type="button" key={k} className={tool === k ? 'on' : ''} aria-pressed={tool === k} title={l} onClick={() => setTool(tool === k ? '' : k)}><Icon n={ic} /> <span>{l}</span></button>)}</span>
        {pages.length > 0 && <span className="lvnav">
          <button type="button" onClick={() => goto(i - 1)} disabled={i === 0} aria-label="Trang trước">‹</button><b>{i + 1}/{pages.length}</b>
          <button type="button" onClick={() => goto(i + 1)} disabled={i >= pages.length - 1} aria-label="Trang sau">›</button>
          {cur?.kind === 'question' && <button type="button" onClick={() => setReveal(!reveal)}>{reveal ? 'Ẩn đáp án' : 'Hiện đáp án'}</button>}</span>}
        <span className="lvend">{full && <button type="button" className="lvcode" onClick={() => setShowQr(true)}><span>Mã</span>{pin}</button>}
          <button type="button" onClick={fullscreen}><Icon n="expand" /> {full ? 'Thu nhỏ' : 'Toàn màn hình'}</button></span>
      </div>
      {showQr && <div className="lvqr" role="dialog" aria-label="Mã vào lớp" onClick={() => setShowQr(false)}><div>
        {qr && <img src={qr} alt={'Mã QR vào lớp ' + session.pin} />}<p>{pin}</p><p>Quét mã QR, hoặc mở ứng dụng › Giáo dục STEM › nhập 6 số</p><p className="sub">{joined.length}/{roster.length} đã vào · bấm để đóng</p></div></div>}
    </div>
    {ask !== undefined && <div className="lvask" role="dialog" aria-label="Kết thúc tiết"><div className="panel">
      <h3>Kết thúc tiết học {lop}?</h3>
      <p>{ask ? <>Ghi nhận <b>Đã dạy</b> chủ đề này cho {lop}?{ask.weeks > 1 && ` Chủ đề dạy trong ${ask.weeks} tuần: còn tiết thì chọn Chưa.`}</> : 'Học sinh không vào được bằng mã này nữa.'}</p>
      <div className="tools"><button type="button" onClick={() => setAsk(undefined)}>Huỷ</button><span style={{ flex: 1 }} />
        {ask ? <><button type="button" onClick={() => end(false)}>Chưa, chỉ kết thúc</button><button type="button" className="primary" onClick={() => end(true)}>Đã dạy xong</button></>
          : <button type="button" className="primary" onClick={() => end(false)}>Kết thúc</button>}</div></div></div>}
  </>
}

// Kết quả biểu quyết của học sinh cho slide câu hỏi đang chiếu (làm mới mỗi 3 giây)
function VoteTally({ sessionId, slide, reveal, joined }: { sessionId: string; slide: { id: string; options?: string[]; answer?: number }; reveal: boolean; joined: number }) {
  const [tally, setTally] = useState<Record<number, number>>({})
  useEffect(() => {
    const tick = () => supabase.rpc('session_tally', { p_session: sessionId, p_slide: slide.id })
      .then(({ data }) => setTally(Object.fromEntries(((data as { answer: number; n: number }[]) ?? []).map(x => [x.answer, Number(x.n)]))))
    tick(); const h = setInterval(tick, 3000); return () => clearInterval(h)
  }, [sessionId, slide.id])
  const total = Object.values(tally).reduce((a, b) => a + b, 0)
  return (
    <div className="lvvote">
      <b>Biểu quyết: {total}/{joined} học sinh đã trả lời</b>
      <div className="bars" style={{ marginTop: 8 }}>
        {(slide.options ?? []).map((o, i) => {
          const n = tally[i] ?? 0; const pct = total ? Math.round(100 * n / total) : 0
          return (
            <div className="barrow" key={i}>
              <span><b>{String.fromCharCode(65 + i)}</b> {o}</span>
              <div className="track"><div className={'fill ' + (reveal && slide.answer === i ? 'g' : 'o')} style={{ width: pct + '%', background: reveal || slide.answer === undefined ? undefined : 'var(--accent)' }} /></div>
              <span>{n}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function RandomCall({ pool, fromJoined }: { pool: Student[]; fromJoined: boolean }) {
  const [picked, setPicked] = useState<Student | null>(null)
  const [called, setCalled] = useState<string[]>([])
  const [rolling, setRolling] = useState(false)
  function roll() {
    const left = pool.filter(s => !called.includes(s.id)); const src = left.length ? left : pool
    if (!src.length) return
    setRolling(true); let n = 0
    const h = setInterval(() => {
      setPicked(src[Math.floor(Math.random() * src.length)]); n++
      if (n > 12) { clearInterval(h); const final = src[Math.floor(Math.random() * src.length)]; setPicked(final); setCalled(c => left.length ? [...c, final.id] : [final.id]); setRolling(false) }
    }, 70)
  }
  return (
    <div className="toolpanel">
      <div className="bigname" aria-live="polite">{picked?.full_name ?? '—'}</div>
      <div className="tools"><button className="primary" onClick={roll} disabled={rolling || !pool.length}>Gọi ngẫu nhiên</button>
        <small>{fromJoined ? 'Trong số học sinh đã vào lớp' : 'Trong danh sách lớp'} · không lặp lại đến khi gọi hết ({called.length}/{pool.length})</small></div>
    </div>
  )
}

function Timer({ preset }: { preset?: number }) {
  const [total, setTotal] = useState((preset ?? 5) * 60)
  const [left, setLeft] = useState(total)
  const [run, setRun] = useState(false)
  useEffect(() => { if (!run) return; const h = setInterval(() => setLeft(l => { if (l <= 1) { setRun(false); return 0 } return l - 1 }), 1000); return () => clearInterval(h) }, [run])
  const set = (m: number) => { setTotal(m * 60); setLeft(m * 60); setRun(false) }
  const mm = String(Math.floor(left / 60)).padStart(2, '0'), ss = String(left % 60).padStart(2, '0')
  return (
    <div className="toolpanel">
      <div className={'bigname timer' + (left === 0 ? ' done' : left <= 30 ? ' warn' : '')} aria-live="polite">{mm}:{ss}</div>
      <div className="tools">
        {[1, 3, 5, 10, 15].map(m => <button key={m} className={total === m * 60 ? 'on' : ''} onClick={() => set(m)}>{m} phút</button>)}
        <button className="primary" onClick={() => setRun(!run)} disabled={left === 0}>{run ? 'Tạm dừng' : 'Bắt đầu'}</button>
        <button onClick={() => { setLeft(total); setRun(false) }}>Đặt lại</button>
      </div>
    </div>
  )
}

function Notes({ sessionId }: { sessionId: string }) {
  const key = 'notes.' + sessionId
  const [text, setText] = useState(() => { try { return localStorage.getItem(key) ?? '' } catch { return '' } })
  useEffect(() => { try { localStorage.setItem(key, text) } catch { /* bỏ qua */ } }, [text])
  return (
    <div className="toolpanel">
      <textarea rows={4} value={text} onChange={e => setText(e.target.value)} placeholder="Ghi chú riêng cho tiết này (lưu trên máy này)…" aria-label="Ghi chú tiết học" style={{ width: '100%' }} />
    </div>
  )
}

function QuickAssign({ classId, orgId, teacherId, suggestion, onDone }: { classId: string; orgId: string | null; teacherId: string; suggestion: string; onDone: (msg: string) => void }) {
  const end = () => { const d = new Date(); d.setHours(23, 59, 0, 0); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16) }
  const [f, setF] = useState({ title: suggestion, kind: 'worksheet', due: end(), group_mode: false })
  const [err, setErr] = useState('')
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('assignments').insert({
      org_id: orgId, teacher_id: teacherId, class_id: classId, title: f.title.trim(), kind: f.kind, group_mode: f.group_mode,
      due_at: f.due ? new Date(f.due).toISOString() : null, status: 'open',
    })
    if (error) return setErr(error.message)
    onDone(`Đã giao “${f.title}” cho cả lớp.`)
  }
  return (
    <form className="formgrid toolpanel" onSubmit={submit}>
      <label className="field" style={{ gridColumn: '1 / -1' }}><span>Đề bài</span><input required value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></label>
      <label className="field"><span>Loại</span><select value={f.kind} onChange={e => setF({ ...f, kind: e.target.value })}>
        <option value="worksheet">Phiếu học tập</option><option value="product">Sản phẩm</option><option value="quiz">Kiểm tra</option><option value="report">Báo cáo</option></select></label>
      <label className="field"><span>Hạn nộp</span><input type="datetime-local" value={f.due} onChange={e => setF({ ...f, due: e.target.value })} /></label>
      <label className="field"><span>Hình thức</span><span><input type="checkbox" checked={f.group_mode} onChange={e => setF({ ...f, group_mode: e.target.checked })} /> Nộp theo nhóm</span></label>
      <div className="formactions"><button className="primary" type="submit">Giao bài</button></div>
      {err && <p className="msg">{err}</p>}
    </form>
  )
}

// Bảng trắng phủ lên slide: bút, tẩy, xoá hết
function Whiteboard({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [color, setColor] = useState('#d64545')
  const [erase, setErase] = useState(false)
  const drawing = useRef(false)
  useEffect(() => {
    const c = ref.current; if (!c) return
    const fit = () => { const r = c.getBoundingClientRect(); const img = c.toDataURL(); c.width = r.width; c.height = r.height; const im = new Image(); im.onload = () => c.getContext('2d')?.drawImage(im, 0, 0); im.src = img }
    fit(); window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit)
  }, [])
  const pos = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  const down = (e: React.PointerEvent) => {
    const ctx = ref.current?.getContext('2d'); if (!ctx) return
    drawing.current = true; ref.current!.setPointerCapture(e.pointerId)
    const [x, y] = pos(e); ctx.beginPath(); ctx.moveTo(x, y)
    ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over'
    ctx.strokeStyle = color; ctx.lineWidth = erase ? 28 : 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'
  }
  const move = (e: React.PointerEvent) => { if (!drawing.current) return; const ctx = ref.current?.getContext('2d'); const [x, y] = pos(e); ctx?.lineTo(x, y); ctx?.stroke() }
  const clear = () => { const c = ref.current; c?.getContext('2d')?.clearRect(0, 0, c.width, c.height) }
  return (
    <div className="board">
      <canvas ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={() => { drawing.current = false }} aria-label="Bảng trắng" />
      <div className="boardtools">
        {['#d64545', '#1c63bb', '#2c965d', '#141f32'].map(c => <button key={c} className={'swatch' + (!erase && color === c ? ' on' : '')} style={{ background: c }} onClick={() => { setColor(c); setErase(false) }} aria-label={'Bút màu ' + c} />)}
        <button className={erase ? 'on' : ''} onClick={() => setErase(!erase)}>Tẩy</button>
        <button onClick={clear}>Xoá hết</button>
        <button onClick={onClose}>Đóng bảng</button>
      </div>
    </div>
  )
}
