import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { DeckView, deckOf, type SessionContent } from '../../lib/deck'
import { PollAnswer } from '../teacher/poll'
import '../../styles/teach.css'
import { PageFrame } from '../../components/PageFrame'
import { SProps, NoStudent, useMe } from './common'

type Session = { id: string; title: string; status: string; current_slide: number; poll_state?: Record<string, { locked?: boolean }>; started_at: string; teachers: { full_name: string } | null }

// Vào lớp học của học sinh (menu "Vào lớp học", mã trang Giáo dục STEM): nhập PIN → xem slide thầy cô đang chiếu → trả lời câu hỏi (biểu quyết)
export function StudentClassroom({ studentId, orgId }: SProps) {
  const me = useMe(studentId)
  const [pin, setPin] = useState('')
  const [sid, setSid] = useState<string | null>(() => { try { return sessionStorage.getItem('stem.session') } catch { return null } })
  const [s, setS] = useState<Session | null>(null)
  const [content, setContent] = useState<SessionContent | null>(null)
  const [mine, setMine] = useState<Record<string, number>>({})
  const [liveTitle, setLiveTitle] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const got = useRef<string | null>(null)
  // "Xem như học sinh": tài khoản đang đăng nhập không phải em này → chỉ xem thử, không ghi có mặt và câu trả lời
  const [peek, setPeek] = useState<boolean | null>(null)
  useEffect(() => { if (studentId) supabase.rpc('my_student_id').then(({ data, error }) => setPeek(!error && data !== studentId)) }, [studentId])

  useEffect(() => {
    if (!me?.class_id || sid) return
    supabase.from('class_sessions').select('title').eq('class_id', me.class_id).eq('status', 'live').limit(1).then(({ data }) => setLiveTitle(data?.[0]?.title ?? null))
  }, [me?.class_id, sid])

  // Theo dõi phiên: slide hiện tại, trạng thái (làm mới mỗi 3 giây)
  useEffect(() => {
    if (!sid) return
    let stop = false
    const tick = async () => {
      const { data } = await supabase.from('class_sessions').select('*, teachers(full_name)').eq('id', sid).maybeSingle()
      if (stop) return
      const cur = data as unknown as Session | null
      setS(cur)
      if (cur?.status === 'live' && got.current !== cur.id) {
        const c = await supabase.rpc('class_session_content', { p_session: cur.id })
        if (stop || c.error) return
        got.current = cur.id; setContent(c.data as SessionContent)
        const r = await supabase.from('session_responses').select('slide_id, answer').eq('session_id', sid)
        setMine(Object.fromEntries(((r.data as { slide_id: string; answer: number }[]) ?? []).map(x => [x.slide_id, x.answer])))
      }
    }
    tick(); const h = setInterval(tick, 3000)
    return () => { stop = true; clearInterval(h) }
  }, [sid])

  async function join(e: React.FormEvent | null, pin: string) {
    e?.preventDefault()
    setBusy(true); setErr('')
    const { data, error } = peek
      ? await supabase.from('class_sessions').select('id').eq('pin', pin).eq('class_id', me?.class_id ?? '').eq('status', 'live').maybeSingle().then(r => ({ data: r.data?.id ?? null, error: r.error }))
      : await supabase.rpc('join_class_session', { p_pin: pin.replace(/\D/g, '') })
    setBusy(false)
    if (error) return setErr(error.message)
    if (!data) return setErr('Mã không đúng, dành cho lớp khác hoặc tiết học đã kết thúc')
    try { sessionStorage.setItem('stem.session', data as string) } catch { /* bỏ qua */ }
    setSid(data as string); setPin('')
  }
  // Quét QR trên màn chiếu (?pin=…): vào lớp luôn
  useEffect(() => {
    const p = new URLSearchParams(location.search).get('pin')
    if (!p || !me || peek === null) return
    history.replaceState(history.state, '', location.pathname)
    if (/^\d{6}$/.test(p)) { leave(); setPin(p); join(null, p) }
  }, [me, peek])   // eslint-disable-line react-hooks/exhaustive-deps
  function leave() {
    try { sessionStorage.removeItem('stem.session') } catch { /* bỏ qua */ }
    setSid(null); setS(null); setContent(null); got.current = null; setMine({})
  }
  async function vote(slideId: string, answer: number) {
    if (!me || !sid) return
    const prev = mine[slideId]; setMine({ ...mine, [slideId]: answer })
    if (peek) return
    const { error } = await supabase.from('session_responses').upsert({ org_id: orgId, session_id: sid, slide_id: slideId, student_id: me.id, answer, answered_at: new Date().toISOString() })
    if (error) { setErr('Chưa gửi được câu trả lời: ' + error.message); setMine({ ...mine, [slideId]: prev }) }
  }

  if (!studentId) return <PageFrame><NoStudent /></PageFrame>
  if (!sid || !s) {
    return (
      <PageFrame><div className="pinjoin">
        <div className="panel">
          <h2>Nhập mã vào lớp</h2>
          <p className="sub">Mã 6 số trên màn chiếu, hoặc quét mã QR</p>
          <form onSubmit={e => join(e, pin)} className="pinform">
            {/* Một ô nhập thật phủ lên sáu ô hiển thị: gõ, dán, bàn phím số và mã tự điền đều chạy như ô thường */}
            <label className="codebox"><span aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <i key={i} className={i === Math.min(pin.length, 5) ? 'cur' : ''}>{pin[i] ?? ''}</i>)}</span>
            <input value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code"
              aria-label="Mã vào lớp, 6 số" autoFocus /></label>
            <button className="primary" type="submit" disabled={pin.length !== 6 || busy}>{busy ? 'Đang vào…' : 'Vào lớp'}</button>
          </form>
          {err && <p className="msg" role="alert">{err}</p>}
          {liveTitle && <p className="pinlive"><span className="pill good">Đang có tiết</span> <b>{liveTitle}</b> <span className="sub">· {/^lớp /i.test(me?.class_name ?? '') ? '' : 'Lớp '}{me?.class_name}</span></p>}
        </div>
      </div></PageFrame>
    )
  }

  const pages = deckOf(content), page = pages[s.current_slide], slide = page?.slide
  const ended = s.status !== 'live'
  return (
    <PageFrame><div className="studentlive">
      <div className="bar">
        <span><b>{s.title}</b> <small>· {s.teachers?.full_name}</small></span>
        <span className="tools">{peek && <span className="pill warn">Xem thử: không ghi có mặt và câu trả lời</span>}{ended ? <span className="pill inactive">Tiết học đã kết thúc</span> : <span className="pill active">● Đang học</span>}
          <button onClick={leave}>Rời lớp</button></span>
      </div>
      {ended ? (
        <div className="panel"><h3>Tiết học đã kết thúc</h3><p className="sub">Cảm ơn em đã tham gia. Bài tập (nếu có) sẽ hiện ở mục Bài tập.</p></div>
      ) : pages.length ? (
        <>
          {!page?.poll && <DeckView page={page} hideOptions n={s.current_slide + 1} total={pages.length} />}
          {page?.poll && <PollAnswer key={page.id} sessionId={s.id} page={page.id} it={page.poll} locked={!!s.poll_state?.[page.id]?.locked} peek={!!peek} />}
          {slide?.kind === 'question' && (
            <div className="panel votebox">
              <b>Chọn câu trả lời của em</b>
              <div className="voteopts">
                {(slide.options ?? []).map((o, i) => (
                  <button key={i} className={mine[slide.id] === i ? 'on' : ''} onClick={() => vote(slide.id, i)} aria-pressed={mine[slide.id] === i}>
                    <b>{String.fromCharCode(65 + i)}</b> {o}
                  </button>
                ))}
              </div>
              <small>{mine[slide.id] !== undefined ? 'Đã gửi — em có thể đổi đáp án đến khi thầy cô chuyển slide.' : 'Chưa trả lời.'}</small>
            </div>
          )}
          <p className="sub">Trang {s.current_slide + 1}/{pages.length} · màn hình tự chuyển theo thầy cô</p>
        </>
      ) : (
        <div className="panel"><h3>Em đã vào lớp</h3><p className="sub">Hãy theo dõi màn chiếu của thầy cô.</p></div>
      )}
      {err && <p className="msg">{err}</p>}
    </div></PageFrame>
  )
}
