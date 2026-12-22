import { InfoTip } from '../../components/InfoTip'
import { useEffect, useState } from 'react'
import { trackName } from '../../lib/stemTracks'
import { supabase } from '../../lib/supabase'
import { sessionState, STATE_LABEL, fmtDate, fmtTime, type SessionState } from '../../lib/time'
import { NoTeacher, myTrainingRpc, type TProps } from './common'
import { StatCards } from '../../components/StatCards'
import { TrackName } from '../../components/TrackName'
import { DataTable } from '../../components/DataTable'
import { ElView } from '../../components/ElView'

// Cổng giáo viên › Khác › Lịch đào tạo & Bài giảng đào tạo (migration 026; mã điểm danh, xin vắng: 085)

type Sess = {
  id: string; plan_id: string | null; plan_name: string | null; program: string | null; provider: string | null; title: string
  starts_at: string; ends_at: string; mode: string; location: string | null; meeting_url: string | null; present: boolean | null; org_name: string | null
  trainer?: string | null; need_code?: boolean; closed?: boolean; excuse_status?: string | null; excuse_reason?: string | null; recording_url?: string | null
  checkin_from?: string | null; checkin_to?: string | null
}
const MODE: Record<string, string> = { online: 'Trực tuyến', offline: 'Trực tiếp', hybrid: 'Kết hợp' }
const OPEN_MS = 30 * 60000   // mặc định khi chưa có khung giờ riêng (migration 120)

// Khớp training_session_open(): khung điểm danh của từng buổi
const ckFrom = (s: Sess) => s.checkin_from ? new Date(s.checkin_from).getTime() : new Date(s.starts_at).getTime() - OPEN_MS
const ckTo = (s: Sess) => s.checkin_to ? new Date(s.checkin_to).getTime() : new Date(s.ends_at).getTime() + OPEN_MS
const canCheckIn = (s: Sess, now = Date.now()) => now >= ckFrom(s) && now <= ckTo(s)

function Attendance({ s, st }: { s: Sess; st: SessionState }) {
  if (s.present === true) return <span className="pill active">Có mặt</span>
  if (s.excuse_status === 'approved') return <span className="pill maintenance">Vắng có phép</span>
  if (s.present === false) return <span className="pill inactive">Vắng</span>
  if (s.excuse_status === 'pending') return <span className="pill maintenance">Xin vắng · chờ duyệt</span>
  return <span className="pill maintenance">{st === 'done' ? 'Chưa ghi nhận' : 'Chưa điểm danh'}</span>
}

export function TeacherTrainingSchedule({ teacherId }: TProps) {
  const [rows, setRows] = useState<Sess[] | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [ok, setOk] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [, tick] = useState(0)

  const load = () => myTrainingRpc('my_training_sessions', teacherId).then(({ data, error }) => {
    if (error) setErr(error.message); else { setErr(''); setRows((data as Sess[]) ?? []) }
  })
  useEffect(() => { if (teacherId) load() }, [teacherId])
  // Cập nhật trạng thái "đang diễn ra" mỗi phút
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 60000); return () => clearInterval(t) }, [])

  // Nhập mã 6 số (hoặc quét QR) do giảng viên đưa ở buổi trực tiếp
  async function checkInCode() {
    setBusy('code'); setOk(''); setErr('')
    const { data, error } = await supabase.rpc('training_check_in_code', { p_code: code.trim() })
    setBusy(null)
    if (error) return setErr(error.message)
    setCode(''); setOk(`Đã điểm danh có mặt: ${data}`); load()
  }
  async function excuse(s: Sess) {
    const reason = prompt(`Lý do xin vắng buổi "${s.title}":`)
    if (!reason?.trim()) return
    setBusy(s.id); setOk(''); setErr('')
    const { error } = await supabase.rpc('training_request_excuse', { p_session: s.id, p_reason: reason.trim() })
    setBusy(null)
    if (error) return setErr(error.message)
    setOk('Đã gửi xin vắng, chờ đơn vị tổ chức duyệt.'); load()
  }

  async function checkIn(s: Sess, openLink: boolean) {
    // Mở cửa sổ trước khi chờ phản hồi để trình duyệt không chặn popup
    // (không dùng tham số 'noopener' vì khi đó window.open luôn trả null; tự cắt opener thay vào đó)
    const win = openLink && s.meeting_url ? window.open(s.meeting_url, '_blank') : null
    if (win) win.opener = null
    setBusy(s.id)
    const { error } = await supabase.rpc('training_check_in', { p_session: s.id })
    setBusy(null)
    if (error) { setErr(error.message); return }
    if (openLink && s.meeting_url && !win) setErr('Trình duyệt đã chặn cửa sổ mới. Bấm lại "Tham gia" hoặc cho phép cửa sổ bật lên.')
    load()
  }

  if (!teacherId) return <NoTeacher />
  if (!rows) return err ? <p className="sub" role="alert">{err}</p> : <p className="sub">Đang tải…</p>

  const st = (s: Sess) => sessionState(s.starts_at, s.ends_at)
  const n = (k: SessionState) => rows.filter(s => st(s) === k).length
  const attended = rows.filter(s => s.present === true).length
  const shown = [...rows]
    .sort((a, b) => {   // đang diễn ra → sắp tới (gần nhất trước) → đã qua (mới nhất trước)
      const order = { live: 0, upcoming: 1, done: 2 } as const
      const d = order[st(a)] - order[st(b)]
      if (d) return d
      const ta = new Date(a.starts_at).getTime(), tb = new Date(b.starts_at).getTime()
      return st(a) === 'done' ? tb - ta : ta - tb
    })

  const cur = rows.find(x => x.id === open)
  if (cur) { const state = st(cur), o = canCheckIn(cur) && !cur.closed
    return <ElView back="Lịch học" onBack={() => setOpen(null)} title={cur.title} actions={<>
      {o && cur.present !== true && !cur.need_code && (cur.meeting_url
        ? <button type="button" className="primary" disabled={busy === cur.id} onClick={() => checkIn(cur, true)}>Tham gia</button>
        : <button type="button" className="primary" disabled={busy === cur.id} onClick={() => checkIn(cur, false)}>Điểm danh</button>)}
      {o && cur.present === true && cur.meeting_url && <a className="filebtn" href={cur.meeting_url} target="_blank" rel="noreferrer">Vào lại phòng họp</a>}
      {cur.recording_url && <a className="filebtn" href={cur.recording_url} target="_blank" rel="noreferrer">▶ Xem bản ghi</a>}
      {state !== 'done' && !cur.closed && cur.present !== true && !cur.excuse_status && <button type="button" disabled={busy === cur.id} onClick={() => excuse(cur)}>Xin vắng</button>}</>}>
      {ok && <p className="sub" role="status"><b>{ok}</b></p>}
      {err && <p className="msg" role="alert">{err}</p>}
      {o && cur.present !== true && cur.need_code && <div className="panel ckbox">
        <b>Nhập mã điểm danh</b>
        <input className="ckcode" inputMode="numeric" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} placeholder="______" aria-label="Mã điểm danh" />
        <button className="primary" disabled={code.length !== 6 || busy === 'code'} onClick={checkInCode}>Điểm danh</button></div>}
      <dl className="tpkv">
        <dt>Đợt</dt><dd>{cur.plan_name ?? '—'}</dd>
        {cur.program && <><dt>Chương trình</dt><dd>{trackName(cur.program)}</dd></>}
        <dt>Thời gian</dt><dd>{fmtDate(cur.starts_at)} {fmtTime(cur.starts_at)}–{fmtTime(cur.ends_at)}</dd>
        <dt>Hình thức</dt><dd>{MODE[cur.mode] ?? cur.mode}{cur.mode !== 'online' && cur.location ? ` · ${cur.location}` : ''}</dd>
        {(cur.org_name || cur.provider) && <><dt>Đơn vị tổ chức</dt><dd>{[cur.org_name, cur.provider].filter(Boolean).join(' · ')}</dd></>}
        {cur.trainer && <><dt>Giảng viên</dt><dd>{cur.trainer}</dd></>}
        <dt>Điểm danh</dt><dd><Attendance s={cur} st={state} />{cur.excuse_reason && cur.excuse_status ? ` · ${cur.excuse_reason}` : ''}</dd>
        <dt>Khung điểm danh</dt><dd>{fmtTime(new Date(ckFrom(cur)).toISOString())} {fmtDate(new Date(ckFrom(cur)).toISOString())} – {fmtTime(new Date(ckTo(cur)).toISOString())} {fmtDate(new Date(ckTo(cur)).toISOString())}</dd>
      </dl>
    </ElView> }

  return (
    <>
      <StatCards items={[
        { icon: 'calendar', value: rows.length, label: 'Tổng buổi' }, { icon: 'clock', value: n('upcoming'), label: 'Sắp diễn ra' },
        { icon: 'play', tone: n('live') ? 'warn' : '', value: n('live'), label: 'Đang diễn ra' }, { icon: 'check', tone: 'good', value: attended, label: 'Đã có mặt' },
      ]} />
      {rows.some(s => s.need_code && canCheckIn(s) && s.present !== true && !s.closed) && <div className="panel ckbox">
        <b>Nhập mã điểm danh</b><small className="sub">Mã 6 số giảng viên đưa trong buổi học trực tiếp</small>
        <input className="ckcode" inputMode="numeric" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} placeholder="______" aria-label="Mã điểm danh"
          onKeyDown={e => { if (e.key === 'Enter' && code.length === 6) checkInCode() }} />
        <button className="primary" disabled={code.length !== 6 || busy === 'code'} onClick={checkInCode}>Điểm danh</button>
      </div>}
      {ok && <p className="sub" role="status"><b>{ok}</b></p>}
      {err && <p className="msg" role="alert">{err}</p>}
      {/* chuẩn 19/12: lọc trạng thái bằng Lọc theo cột (bỏ hàng tab riêng), chú thích vào ⓘ */}
      <DataTable<Sess> id="teacher-training-sessions" fit noun="buổi" rows={shown} rowKey={x => x.id} onRow={x => { setOk(''); setOpen(x.id) }}
        right={<InfoTip bare>Bạn tự điểm danh "có mặt" trong khung giờ điểm danh của buổi (có buổi mở trước giờ học hoặc vẫn mở sau khi kết thúc); buổi trực tiếp cần nhập mã giảng viên đưa. Không dự được thì bấm "Xin vắng" trước khi buổi kết thúc. Ghi nhận vắng hoặc sửa điểm danh do đơn vị tổ chức thực hiện.</InfoTip>}
        empty={rows.length === 0 ? 'Bạn chưa được ghi danh vào buổi đào tạo nào.' : 'Không có buổi phù hợp.'} cols={[
          { key: 'n', label: 'Buổi đào tạo', fixed: true, text: x => `${x.title} ${x.plan_name ?? ''}`, cell: x => <b title={[x.program && trackName(x.program), x.org_name, x.provider].filter(Boolean).join(' · ') || undefined}>{x.title}</b> },
          { key: 'p', label: 'Đợt', text: x => x.plan_name ?? '', cell: x => x.plan_name ?? '—' },
          { key: 't', label: 'Thời gian', text: x => x.starts_at, cell: x => `${fmtDate(x.starts_at)} ${fmtTime(x.starts_at)}–${fmtTime(x.ends_at)}` },
          { key: 'st', label: 'Trạng thái', text: x => STATE_LABEL[st(x)], vfirst: [STATE_LABEL.live, STATE_LABEL.upcoming, STATE_LABEL.done],
            cell: x => <span className={'pill ' + (st(x) === 'live' ? 'warn' : st(x) === 'done' ? 'inactive' : '')}>{STATE_LABEL[st(x)]}</span> },
          { key: 'm', label: 'Hình thức', text: x => MODE[x.mode] ?? x.mode, cell: x => <span title={x.mode !== 'online' ? x.location ?? undefined : undefined}>{MODE[x.mode] ?? x.mode}</span> },
          { key: 'a', label: 'Điểm danh', text: x => x.present === true ? 'Có mặt' : 'Chưa', cell: x => canCheckIn(x) && !x.closed && x.present !== true
            ? <span className="pill warn">Điểm danh ›</span> : <Attendance s={x} st={st(x)} /> },
        ]} />
    </>
  )
}

type Lesson = { id: string; title: string; grades: string | null; subject: string | null; author: string | null; created_on: string
  blocks: number; materials: number; videos: number; docs: number; plan_id: string; plan_name: string; program: string | null }

export function TeacherTrainingLessons({ teacherId }: TProps) {
  const [rows, setRows] = useState<Lesson[] | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!teacherId) return
    myTrainingRpc('my_training_lessons', teacherId).then(({ data, error }) => { if (error) setErr(error.message); else setRows((data as Lesson[]) ?? []) })
  }, [teacherId])
  if (!teacherId) return <NoTeacher />
  if (!rows) return err ? <p className="sub" role="alert">{err}</p> : <p className="sub">Đang tải…</p>

  // chuẩn 19/12: DataTable (tìm, Lọc theo cột Khoá đào tạo chọn nhiều), không <select> một giá trị
  return <>
    {err && <p className="msg" role="alert">{err}</p>}
    <DataTable<Lesson> fit id="gv-baigiang-truong" rows={rows} rowKey={l => l.id + l.plan_id} noun="bài giảng"
      empty="Chưa có bài giảng đào tạo nào được xuất bản cho các khoá bạn tham gia."
      cols={[
        { key: 't', label: 'Bài giảng', fixed: true, text: l => `${l.title} ${l.subject ?? ''}`, cell: l => <b title={[l.grades, l.subject].filter(Boolean).join(' · ') || undefined}>{l.title}</b> },
        { key: 'p', label: 'Khoá đào tạo', text: l => l.plan_name, cell: l => l.plan_name },
        { key: 'ct', label: 'Loại chương trình', text: l => trackName(l.program ?? ''), cell: l => l.program ? <TrackName code={l.program} /> : '—' },
        { key: 'c', label: 'Nội dung', text: l => String(l.blocks), cell: l => <span title={`Video ${l.videos} · Tài liệu ${l.docs}`}>{l.blocks} khối · {l.materials} học liệu</span> },
        { key: 'a', label: 'Tác giả', text: l => l.author ?? '', cell: l => <span title={fmtDate(l.created_on)}>{l.author ?? '—'}</span> },
      ]} />
  </>
}
