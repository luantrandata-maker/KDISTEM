// Cổng giáo viên › Bài giảng đào tạo › Khoá đào tạo của tôi (migration 086)
// Học lần lượt các nội dung của kế hoạch đào tạo: mở bài giảng / tài liệu, làm bài kiểm tra, vào lớp học ảo, nộp sản phẩm.
import { useEffect, useMemo, useRef, useState } from 'react'
import { AttachView, useQAttach } from '../../components/QuestionAttach'
import { StatCards } from '../../components/StatCards'
import { supabase } from '../../lib/supabase'
import { fmtDate, fmtTime } from '../../lib/time'
import { ElView } from '../../components/ElView'
import { openFile } from '../../lib/files'
import { NoTeacher, myTrainingRpc, type TProps } from './common'
import { FeedbackPanel } from '../training/Feedback'
import { DataTable } from '../../components/DataTable'
import { InfoTip } from '../../components/InfoTip'
import { Icon } from '../../components/Icon'
import { EssayInput, essayDone, pts, type EssayAns } from '../elearning/essay'

type Course = { plan_id: string; plan_code: string | null; name: string; org_name: string | null; starts_on: string | null; ends_on: string | null
  programs: string | null; units: number; done: number; need_product: boolean; product_status: string | null }
type Row = Record<string, string>
type USess = { id: string; title: string; starts_at: string; ends_at: string; mode: string; location: string | null; meeting_url: string | null
  recording_url: string | null; closed: boolean; present: boolean | null }
type Unit = { id: string; ord: number; subject: string; title: string; hours: number; mode: string | null
  detail: { body?: { goal?: string; text?: string; reqs?: string[] }; lectures?: Row[]; docs?: Row[] }
  test: null | { kind?: 'bank' | 'link'; count: number; minutes: number | null; attempts: number; pass: number; used: number; wait?: number; open: string | null
    url?: string; due?: string | null; note?: string | null; opened?: string | null }
  seen: string[]; best_score: number | null; done: boolean; unlocked: boolean; sessions: USess[] }
type Product = { url: string | null; note: string | null; status: 'submitted' | 'accepted' | 'returned'; feedback: string | null; submitted_at: string }
type Full = { plan: { id: string; code: string | null; name: string; starts_on: string | null; ends_on: string | null; org_name: string | null }
  programs: { title: string; code: string; pass_attendance: number; pass_score: number | null; need_product: boolean }[]
  units: Unit[]; attendance: { present: number; total: number }; product: Product | null
  result?: { result: 'pending' | 'pass' | 'fail'; reason: string | null; product_score: number | null; comment: string | null } | null
  cert?: { id: string; code: string | null; status: 'pending' | 'issued' } | null }
type Q = { id: string; stem: string; options: string[]; kind: 'single' | 'multi' | 'truefalse' | 'essay'; points?: number; essay_mode?: 'text' | 'file' | 'both'; max_words?: number | null }
// 109: đề cuối khoá và kết quả theo khung đánh giá
type Final = { program_id: string; title: string; count: number; minutes: number | null; pass: number | null; attempts: number; used: number; wait?: number; best: number | null; ready: boolean; open: string | null }
// 129: bài do giảng viên mở đề — đang mở cho mình hay chưa (theo id nội dung / id chương trình của đề cuối khoá)
type Gate = { mode: 'self' | 'trainer'; open: boolean; closes_at: string | null }
type Gates = Record<string, Gate>
function GateNote({ g }: { g: Gate }) {
  return g.open ? <small className="tlok"><b>Giảng viên đã mở đề</b>{g.closes_at ? `, đóng lúc ${fmtTime(g.closes_at)}` : ''}.</small>
    : <small className="sub">Bài này do giảng viên mở đề trong hoặc sau buổi đào tạo. Chờ giảng viên mở đề rồi vào làm.</small>
}
type Metrics = { total: number | null; grade: string; suggest: 'pass' | 'fail'; scores: Record<'att' | 'tests' | 'final' | 'product', number | null>; weights: Record<'att' | 'tests' | 'final' | 'product', number> }
type Finals = { finals: Final[]; metrics: Metrics; frame: { grades?: { label: string; min: number }[] } }
const COMP: [keyof Metrics['scores'], string][] = [['att', 'Chuyên cần'], ['tests', 'Bài test nội dung'], ['final', 'Đề cuối khoá'], ['product', 'Sản phẩm']]

export const PRODUCT_ST: Record<string, [string, string]> = {
  submitted: ['Đã nộp · chờ nhận xét', 'maintenance'], accepted: ['Đã nhận', 'active'], returned: ['Trả lại · cần sửa', 'inactive'],
}
const LECT: Record<string, string> = { slide: 'Slide', video: 'Video', plan: 'Giáo án', other: 'Bài giảng' }
const DOC: Record<string, string> = { doc: 'Tài liệu đọc', guide: 'Hướng dẫn', form: 'Biểu mẫu', ref: 'Tham khảo' }
const OPEN_MS = 15 * 60000
const num = (n: number | null | undefined) => n == null ? '—' : String(n).replace('.', ',')
const pct = (a: number, b: number) => b ? Math.round(a * 100 / b) : 0

// Link YouTube → link nhúng để xem ngay trong trang
function embedUrl(u?: string) {
  if (!u) return null
  const m = u.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/)
  return m ? `https://www.youtube.com/embed/${m[1]}` : null
}

export function TeacherTrainingLearn({ teacherId }: TProps) {
  const [rows, setRows] = useState<Course[] | null>(null)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const load = () => myTrainingRpc('training_my_courses', teacherId).then(({ data, error }) => {
    if (error) setErr(error.message); else { setErr(''); setRows((data as Course[]) ?? []) }
  })
  useEffect(() => { if (teacherId) load() }, [teacherId])
  if (!teacherId) return <NoTeacher />
  if (open) return <CourseView planId={open} onBack={() => { setOpen(null); load() }} />
  if (!rows) return err ? <p className="sub" role="alert">{err}</p> : <p className="sub">Đang tải…</p>

  const done = rows.filter(r => r.units > 0 && r.done >= r.units).length
  return <>
    <StatCards items={[
      { icon: 'book', value: rows.length, label: 'Khoá đang tham gia' }, { icon: 'clock', value: rows.length - done, label: 'Đang đào tạo' },
      { icon: 'check', tone: 'good', value: done, label: 'Đã xong nội dung' },
      { icon: 'upload', tone: rows.some(r => r.need_product && r.product_status !== 'accepted') ? 'warn' : '', value: rows.filter(r => r.need_product && r.product_status !== 'accepted').length, label: 'Sản phẩm cần nộp / sửa' },
    ]} />
    {err && <p className="msg" role="alert">{err}</p>}
    <div className="tlcourses">
      {rows.map(r => <div key={r.plan_id} className="panel tlcourse">
        <div><small className="sub">{r.plan_code}{r.org_name ? ` · ${r.org_name}` : ''}</small>
          <h3>{r.name}</h3>
          <small className="sub">{r.programs || 'Chưa có chương trình'}</small><br />
          <small className="sub">{r.starts_on ? fmtDate(r.starts_on) : '?'} – {r.ends_on ? fmtDate(r.ends_on) : '?'}</small></div>
        <div>
          <div className="progress" aria-label={`Tiến độ ${pct(r.done, r.units)}%`}><i style={{ width: `${pct(r.done, r.units)}%` }} /></div>
          <small className="sub">{r.done}/{r.units} nội dung · {pct(r.done, r.units)}%</small>
          {r.need_product && <><br /><small>Sản phẩm: {r.product_status ? PRODUCT_ST[r.product_status][0] : 'Chưa nộp'}</small></>}
        </div>
        <button type="button" className="primary" onClick={() => setOpen(r.plan_id)}>{r.done ? 'Tiếp tục' : 'Bắt đầu'}</button>
      </div>)}
      {!rows.length && <p className="sub">Bạn chưa được ghi danh vào khoá đào tạo nào. Trường chọn giáo viên tham gia ở mục Tổ chức đào tạo.</p>}
    </div>
  </>
}

function CourseView({ planId, onBack }: { planId: string; onBack: () => void }) {
  const [c, setC] = useState<Full | null>(null)
  const [err, setErr] = useState('')
  const [sel, setSel] = useState<string | null>(null)
  const [testing, setTesting] = useState<Unit | null>(null)
  const [fin, setFin] = useState<Finals | null>(null)
  const [finalRun, setFinalRun] = useState<Final | null>(null)
  const [gates, setGates] = useState<Gates>({})
  const loadGates = () => supabase.rpc('training_exam_gates', { p_plan: planId }).then(({ data, error }) => { if (!error) setGates((data ?? {}) as Gates) })
  const load = () => {
    loadGates()
    // Đề cuối khoá + kết quả theo khung (109); CSDL chưa có thì bỏ qua
    supabase.rpc('training_course_finals', { p_plan: planId }).then(({ data, error }) => setFin(error ? null : data as Finals))
    return supabase.rpc('training_course', { p_plan: planId }).then(({ data, error }) => {
      if (error) return setErr(error.message)
      const f = data as Full
      setErr(''); setC(f)
      // Mặc định mở nội dung đầu tiên chưa xong
      setSel(s => s ?? (f.units.find(u => !u.done && u.unlocked) ?? f.units[0])?.id ?? null)
    })
  }
  useEffect(() => { load() }, [planId])
  // Có bài do giảng viên mở đề: kiểm tra lại mỗi 15 giây để nút Làm bài hiện ngay khi giảng viên mở
  const hasLed = Object.values(gates).some(g => g.mode === 'trainer')
  useEffect(() => {
    if (!hasLed || testing || finalRun) return
    const t = setInterval(loadGates, 15000)
    return () => clearInterval(t)
  }, [hasLed, testing, finalRun, planId])
  if (!c) return <ElView back="Khoá đào tạo của tôi" onBack={onBack} title="Khoá đào tạo">{err ? <p className="sub" role="alert">{err}</p> : <p className="sub">Đang tải…</p>}</ElView>
  if (testing) return <TestRun back={testing.title} title={`Bài kiểm tra: ${testing.title}`}
    sub={testing.test ? `${testing.test.count} câu · điểm đạt ${num(testing.test.pass)}/10` : undefined}
    start={() => supabase.rpc('training_test_start', { p_plan: planId, p_unit: testing.id })}
    send={(a, ans) => supabase.rpc('training_test_submit', { p_attempt: a, p_answers: ans })} onBack={() => { setTesting(null); load() }} />
  if (finalRun) return <TestRun back={c.plan.name} title={finalRun.title}
    sub={`${finalRun.count} câu${finalRun.pass != null ? ` · điểm đạt ${num(finalRun.pass)}/10` : ''}`}
    start={() => supabase.rpc('training_final_start', { p_plan: planId, p_program: finalRun.program_id })}
    send={(a, ans) => supabase.rpc('training_final_submit', { p_attempt: a, p_answers: ans })} onBack={() => { setFinalRun(null); load() }} />

  const u = c.units.find(x => x.id === sel) ?? null
  const done = c.units.filter(x => x.done).length
  const needProduct = c.programs.some(p => p.need_product)
  const passAtt = Math.max(0, ...c.programs.map(p => p.pass_attendance))
  const subjects = [...new Set(c.units.map(x => x.subject))]
  return <ElView back="Khoá đào tạo của tôi" onBack={onBack} title={c.plan.name}
    sub={[c.plan.code, c.plan.org_name, c.programs.map(p => p.title).join(' · ')].filter(Boolean).join(' · ')}>
    <StatCards items={[
      { icon: 'book', tone: done === c.units.length && done ? 'good' : '', value: `${done}/${c.units.length}`, label: 'Nội dung đã xong', sub: `${pct(done, c.units.length)}%` },
      { icon: 'calendar', value: c.attendance.total ? `${pct(c.attendance.present, c.attendance.total)}%` : '—', label: 'Chuyên cần', sub: `${c.attendance.present}/${c.attendance.total} buổi · cần ${passAtt}%` },
      { icon: 'clipboard', value: `${c.units.filter(x => x.test && (x.best_score ?? -1) >= x.test.pass).length}/${c.units.filter(x => x.test).length}`, label: 'Bài kiểm tra đạt', sub: 'Theo điểm cao nhất' },
      { icon: 'package', tone: c.product?.status === 'accepted' ? 'good' : c.product?.status === 'returned' ? 'warn' : '', value: !needProduct ? 'Không yêu cầu' : c.product ? PRODUCT_ST[c.product.status][0] : 'Chưa nộp', label: 'Sản phẩm cuối khoá' },
    ]} />
    {c.result && c.result.result !== 'pending' && <p className={c.result.result === 'pass' ? 'sub tlok tlres' : 'warnline tlres'} role="status">
      <b>Kết quả: {c.result.result === 'pass' ? 'Đạt' : 'Chưa đạt'}</b>{c.result.reason ? ` · ${c.result.reason}` : ''}
      {c.result.result === 'pass' && (c.cert?.status === 'issued' ? ` · Đã có chứng nhận ${c.cert.code}, xem ở tab Chứng nhận của Đào tạo của tôi.` : ' · Chứng nhận đang chờ duyệt cấp.')}</p>}
    {c.result?.comment && <p className="sub">Nhận xét của giảng viên: {c.result.comment}{c.result.product_score != null ? ` · điểm sản phẩm ${num(c.result.product_score)}` : ''}</p>}
    {err && <p className="msg" role="alert">{err}</p>}
    <div className="tlgrid">
      <nav className="panel tlnav" aria-label="Nội dung đào tạo">
        {subjects.map(s => <div key={s}><small className="sub"><b>{s}</b></small>
          {c.units.filter(x => x.subject === s).map(x => <button key={x.id} type="button" className={`tlunit${x.id === sel ? ' on' : ''}${x.unlocked ? '' : ' locked'}`}
            onClick={() => setSel(x.id)} aria-current={x.id === sel}>
            <span aria-hidden>{x.done ? '✓' : x.unlocked ? x.ord : '🔒'}</span><span>{x.title}<br /><small className="sub">{num(x.hours)} giờ{x.test ? ' · có bài kiểm tra' : ''}</small></span>
          </button>)}</div>)}
        {!c.units.length && <small className="sub">Chương trình chưa có nội dung.</small>}
      </nav>
      <div className="tlstack tlcol">
        {u && <UnitPanel key={u.id} planId={planId} u={u} gate={gates[u.id]} onChange={load} onTest={() => setTesting(u)} onErr={setErr} />}
        {needProduct && <ProductPanel planId={planId} p={c.product} allDone={done === c.units.length} onChange={load} />}
        {fin?.finals.map(f => <section key={f.program_id} className="panel tltest">
          <div><b>📝 {f.title}</b><br /><small className="sub">{f.count} câu{f.minutes ? ` · ${f.minutes} phút` : ' · không giới hạn thời gian'}
            {f.pass != null ? ` · điểm đạt ${num(f.pass)}/10` : ''}{f.attempts ? ` · đã làm ${f.used}/${f.attempts} lượt` : f.used ? ` · đã làm ${f.used} lượt` : ''}</small><br />
            <small>Điểm cao nhất: <b>{num(f.best)}</b>{f.best != null && f.pass != null && (f.best >= f.pass ? ' · Đạt' : ' · Chưa đạt')}{f.wait ? <> · <span className="pill warn">{f.wait} bài chờ chấm tự luận</span></> : null}</small>
            {gates[f.program_id]?.mode === 'trainer' && <><br /><GateNote g={gates[f.program_id]} /></>}</div>
          {gates[f.program_id]?.mode === 'trainer' && !gates[f.program_id].open ? null
            : !f.ready && gates[f.program_id]?.mode !== 'trainer' ? <small className="sub">Hoàn thành tất cả nội dung của chương trình để làm đề cuối khoá.</small>
            : f.attempts && f.used >= f.attempts && !f.open ? <small className="sub">Đã hết lượt làm bài.</small>
            : <button type="button" className="primary" onClick={() => setFinalRun(f)}>{f.open ? 'Làm tiếp' : f.used ? 'Làm lại' : 'Làm bài'}</button>}
        </section>)}
        {fin?.metrics && <section className="panel pdcard tlstack">
          <div className="bar flat"><b>Kết quả theo khung đánh giá</b>
            <span className={`pill ${fin.metrics.suggest === 'pass' ? 'good' : 'warn'}`}>{fin.metrics.grade}</span></div>
          <small className="sub">Tổng điểm hiện tại <b>{num(fin.metrics.total)}</b>/10 · tạm tính, đơn vị tổ chức kết luận cuối cùng.</small>
          <DataTable id="gv-ketqua-khung" className="ttwrap" fitCols simple noTools report rows={COMP.filter(([k]) => fin.metrics.weights[k] > 0)} rowKey={x => x[0]} noun="thành phần"
            cols={[{ key: 'l', label: 'Thành phần', fixed: true, cell: x => x[1] }, { key: 's', label: 'Điểm', num: true, cell: x => num(fin.metrics.scores[x[0]]) },
              { key: 'w', label: 'Trọng số', num: true, cell: x => fin.metrics.weights[x[0]] }]} />
          {!!fin.frame.grades?.length && <small className="sub">Xếp loại: {[...fin.frame.grades].sort((a, b) => b.min - a.min).map(g => `${g.label} ≥ ${num(g.min)}`).join(' · ')}</small>}
        </section>}
        <FeedbackPanel planId={planId} />
      </div>
    </div>
  </ElView>
}

function UnitPanel({ planId, u, gate, onChange, onTest, onErr }: { planId: string; u: Unit; gate?: Gate; onChange: () => void; onTest: () => void; onErr: (s: string) => void }) {
  const [busy, setBusy] = useState('')
  const [play, setPlay] = useState<string | null>(null)
  const items: [string, Row, 'l' | 'd'][] = [...(u.detail.lectures ?? []).map((r, i) => [`l${i}`, r, 'l'] as [string, Row, 'l']),
    ...(u.detail.docs ?? []).map((r, i) => [`d${i}`, r, 'd'] as [string, Row, 'd'])]
  const seenAll = items.every(([k]) => u.seen.includes(k))
  // Giảng viên mở đề: không cần mở hết bài giảng trước (đã học trên lớp); chưa mở đề thì chờ
  const led = gate?.mode === 'trainer', wait = led && !gate!.open, ready = seenAll || led
  const body = u.detail.body ?? {}

  async function mark(key: string) {
    if (u.seen.includes(key)) return
    const { error } = await supabase.rpc('training_learn_mark', { p_plan: planId, p_unit: u.id, p_key: key })
    if (error) onErr(error.message); else { onErr(''); onChange() }
  }
  function openItem(key: string, r: Row) {
    const emb = embedUrl(r.url)
    if (emb) setPlay(play === key ? null : key)
    else if (r.url) { const w = window.open(r.url, '_blank'); if (w) w.opener = null }
    else if (r.file) openFile(r.file)
    mark(key)
  }
  async function openLink() {
    // Mở tab trước để trình duyệt không chặn cửa sổ bật lên, rồi mới chuyển tới link
    const w = window.open('', '_blank')
    setBusy('test')
    const { data, error } = await supabase.rpc('training_test_link_open', { p_plan: planId, p_unit: u.id })
    setBusy('')
    if (error || !data) { w?.close(); onErr(error?.message ?? 'Không mở được bài kiểm tra'); return }
    if (w) { w.opener = null; w.location.href = String(data) } else window.open(String(data), '_blank', 'noopener')
    onErr(''); onChange()
  }
  async function join(s: USess) {
    const w = s.meeting_url ? window.open(s.meeting_url, '_blank') : null
    if (w) w.opener = null
    setBusy(s.id)
    const { error } = await supabase.rpc('training_check_in', { p_session: s.id })
    setBusy('')
    if (error) onErr(error.message); else { onErr(''); onChange() }
  }

  if (!u.unlocked) return <section className="panel"><h3><Icon n="lock" /> {u.title}</h3>
    <p className="sub">Nội dung này mở khi bạn hoàn thành các nội dung đứng trước (mở hết bài giảng, tài liệu và đạt bài kiểm tra nếu có).</p></section>

  const now = Date.now()
  return <section className="panel pdcard tlstack">
    <div className="bar flat"><div><small className="sub">{u.subject} · Nội dung {u.ord}</small><h3>{u.title}</h3></div>
      {u.done ? <span className="pill active">Đã hoàn thành</span> : <span className="pill maintenance">Đang đào tạo</span>}</div>
    {(body.goal || body.text || body.reqs?.length) && <dl className="tpkv">
      {body.goal && <><dt>Mục tiêu</dt><dd className="prewrap">{body.goal}</dd></>}
      {body.text && <><dt>Nội dung</dt><dd className="prewrap">{body.text}</dd></>}
      {!!body.reqs?.length && <><dt>Yêu cầu cần đạt</dt><dd><ul className="tllist">{body.reqs.map((r, i) => <li key={i}>{r}</li>)}</ul></dd></>}
    </dl>}

    {!!items.length && <div>
      <b>Bài giảng & tài liệu</b> <small className="sub">({items.filter(([k]) => u.seen.includes(k)).length}/{items.length} đã mở)</small>
      <ul className="tlitems">{items.map(([k, r, t]) => <li key={k}>
        <span aria-hidden className={u.seen.includes(k) ? 'tlok' : 'tlnot'}>{u.seen.includes(k) ? '✓' : '○'}</span>
        <span className="tlname"><b>{r.title || (t === 'l' ? 'Bài giảng' : 'Tài liệu')}</b><br />
          <small className="sub">{t === 'l' ? LECT[r.kind] ?? 'Bài giảng' : DOC[r.kind] ?? 'Tài liệu'}{r.minutes ? ` · ${r.minutes} phút` : ''}{r.note ? ` · ${r.note}` : ''}</small>
          {play === k && embedUrl(r.url) && <div className="tlvideo"><iframe src={embedUrl(r.url)!} title={r.title || 'Video'} allowFullScreen /></div>}</span>
        <button type="button" onClick={() => openItem(k, r)} disabled={!r.url && !r.file && u.seen.includes(k)}>
          {embedUrl(r.url) ? (play === k ? 'Thu gọn' : 'Xem') : r.url ? 'Mở ↗' : r.file ? 'Mở tệp' : 'Đánh dấu đã đọc'}</button>
      </li>)}</ul>
    </div>}

    {!!u.sessions.length && <div><b>Buổi đào tạo / lớp trực tuyến</b>
      <ul className="tlitems">{u.sessions.map(s => {
        const live = now >= new Date(s.starts_at).getTime() - OPEN_MS && now <= new Date(s.ends_at).getTime() + OPEN_MS && !s.closed
        return <li key={s.id}>
          <span aria-hidden className={s.present ? 'tlok' : 'tlnot'}>{s.present ? '✓' : s.mode === 'online' ? '🎥' : '🏫'}</span>
          <span><b>{fmtDate(s.starts_at)} · {fmtTime(s.starts_at)}–{fmtTime(s.ends_at)}</b><br />
            <small className="sub">{s.mode === 'online' ? 'Trực tuyến' : `Trực tiếp${s.location ? ` · ${s.location}` : ''}`}
              {s.present === true ? ' · Có mặt' : s.present === false ? ' · Vắng' : ''}</small></span>
          <span className="tools">
            {live && s.mode === 'online' && s.present !== true && <button type="button" className="primary" disabled={busy === s.id} onClick={() => join(s)}>{s.meeting_url ? 'Tham gia' : 'Điểm danh'}</button>}
            {live && s.mode === 'online' && s.present === true && s.meeting_url && <a className="filebtn" href={s.meeting_url} target="_blank" rel="noreferrer">Vào lại phòng họp</a>}
            {live && s.mode !== 'online' && <small className="sub">Điểm danh bằng mã ở mục Lịch đào tạo</small>}
            {s.recording_url && <a className="filebtn" href={s.recording_url} target="_blank" rel="noreferrer">▶ Xem bản ghi</a>}
          </span>
        </li>
      })}</ul></div>}

    {u.test?.kind === 'link' && <div className="tltest">
      <div><b>Bài kiểm tra (làm qua link)</b><br /><small className="sub">Điểm đạt {num(u.test.pass)}/10{u.test.due ? ` · hạn ${fmtDate(u.test.due)}` : ''}{u.test.opened ? ' · đã mở bài' : ''}</small>
        {u.test.note && <><br /><small>{u.test.note}</small></>}<br />
        <small>Điểm: <b>{u.best_score == null ? 'chờ người tổ chức nhập' : num(u.best_score)}</b>{u.best_score != null && (u.best_score >= u.test.pass ? ' · Đạt' : ' · Chưa đạt')}</small>
        {led && <><br /><GateNote g={gate!} /></>}</div>
      {wait ? null : !ready ? <small className="sub">Mở hết bài giảng và tài liệu để làm bài.</small>
        : <button type="button" className="primary" disabled={busy === 'test'} onClick={openLink}>{u.test.opened ? 'Mở lại bài ↗' : 'Làm bài ↗'}</button>}
    </div>}
    {u.test && u.test.kind !== 'link' && <div className="tltest">
      <div><b>Bài kiểm tra</b><br /><small className="sub">{u.test.count} câu{u.test.minutes ? ` · ${u.test.minutes} phút` : ' · không giới hạn thời gian'} · điểm đạt {num(u.test.pass)}/10
        {u.test.attempts ? ` · đã làm ${u.test.used}/${u.test.attempts} lượt` : u.test.used ? ` · đã làm ${u.test.used} lượt` : ''}</small><br />
        <small>Điểm cao nhất: <b>{num(u.best_score)}</b>{u.best_score != null && (u.best_score >= u.test.pass ? ' · Đạt' : ' · Chưa đạt')}{u.test.wait ? <> · <span className="pill warn">{u.test.wait} bài chờ chấm tự luận</span></> : null}</small>
        {led && <><br /><GateNote g={gate!} /></>}</div>
      {wait ? null : !ready ? <small className="sub">Mở hết bài giảng và tài liệu để làm bài.</small>
        : u.test.attempts && u.test.used >= u.test.attempts && !u.test.open ? <small className="sub">Đã hết lượt làm bài.</small>
        : <button type="button" className="primary" onClick={onTest}>{u.test.open ? 'Làm tiếp' : u.test.used ? 'Làm lại' : 'Làm bài'}</button>}
    </div>}
    {!items.length && !u.test && !u.sessions.length && !body.text && <p className="sub">Nội dung này học ở buổi đào tạo, không có phần trực tuyến.</p>}
  </section>
}

type Rpc = PromiseLike<{ data: unknown; error: { message: string } | null }>
type Review = { id: string; stem: string; options: string[]; answer: number[]; chosen: number[]; ok: boolean; explain: string | null }
/** Làm một đề: phát đề, đếm giờ, nộp; review (đề luyện 110) thì hiện đáp án từng câu sau khi nộp */
export function TestRun({ back, title, sub, start, send, onBack, doneLabel = 'Quay lại nội dung' }: { back: string; title: string; sub?: string; start: () => Rpc; send: (attempt: string, ans: Record<string, any>) => Rpc; onBack: () => void; doneLabel?: string }) {
  const [paper, setPaper] = useState<{ attempt: string; deadline: string | null; questions: Q[] } | null>(null)
  const [ans, setAns] = useState<Record<string, any>>({})
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<{ correct: number; total: number; score: number | null; pass: number | null; passed: boolean; review?: Review[] | null; essay_status?: string } | null>(null)
  const att = useQAttach([...(paper?.questions ?? []).map(q => q.id), ...(res?.review ?? []).map(q => q.id)])   // đính kèm của câu (264)
  const [left, setLeft] = useState<number | null>(null)
  const sent = useRef(false)

  useEffect(() => {
    start().then(({ data, error }) => {
      if (error) return setErr(error.message)
      const p = data as NonNullable<typeof paper>; setPaper(p)
      // 273: bài có câu tự luận thì tự lưu trên máy, mở lại làm tiếp
      try { const v = localStorage.getItem('tlans:' + p.attempt); if (v) setAns(JSON.parse(v)) } catch { /* bỏ qua */ }
    })
  }, [])
  useEffect(() => { if (paper && !res && paper.questions.some(q => q.kind === 'essay')) try { localStorage.setItem('tlans:' + paper.attempt, JSON.stringify(ans)) } catch { /* bỏ qua */ } }, [ans])
  async function submit() {
    if (!paper || sent.current) return
    sent.current = true; setBusy(true)
    const { data, error } = await send(paper.attempt, ans)
    setBusy(false)
    if (error) { sent.current = false; return setErr(error.message) }
    setRes(data as typeof res)
    try { localStorage.removeItem('tlans:' + paper.attempt) } catch { /* bỏ qua */ }
  }
  // Đồng hồ đếm ngược; hết giờ thì tự nộp
  useEffect(() => {
    if (!paper?.deadline || res) return
    const tick = () => {
      const s = Math.max(0, Math.round((new Date(paper.deadline!).getTime() - Date.now()) / 1000))
      setLeft(s)
      if (s === 0) submit()
    }
    tick(); const t = setInterval(tick, 1000); return () => clearInterval(t)
  }, [paper, res])

  const answered = useMemo(() => paper?.questions.filter(q => q.kind === 'essay' ? essayDone(ans[q.id]) : ans[q.id]?.length).length ?? 0, [paper, ans])
  const pick = (q: Q, i: number) => setAns(a => {
    if (q.kind !== 'multi') return { ...a, [q.id]: [i] }
    const cur: number[] = a[q.id] ?? []
    return { ...a, [q.id]: cur.includes(i) ? cur.filter(x => x !== i) : [...cur, i].sort() }
  })

  return <ElView back={back} onBack={() => { if (res || !paper || confirm('Thoát khi chưa nộp? Lượt làm vẫn giữ, bạn có thể làm tiếp.')) onBack() }}
    title={title} sub={sub}
    actions={paper && !res && <>{left != null && <span className={`pill ${left < 60 ? 'inactive' : 'maintenance'}`} role="timer">⏱ {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>}
      <button type="button" className="primary" disabled={busy} onClick={() => { if (answered === paper.questions.length || confirm(`Còn ${paper.questions.length - answered} câu chưa làm. Nộp bài?`)) submit() }}>{busy ? 'Đang nộp…' : 'Nộp bài'}</button></>}>
    {err && <p className="msg" role="alert">{err}</p>}
    {res?.essay_status === 'pending' && <section className="panel pdcard tlscore">
      <span className="pill maintenance">Chờ chấm</span>
      <b className="tlbig">Đã nộp</b>
      <span className="sub">{res.total ? `Trắc nghiệm đúng ${res.correct}/${res.total} câu · ` : ''}Đơn vị tổ chức chấm câu tự luận, chấm xong bạn có điểm và được báo.</span>
      <button type="button" className="primary" onClick={onBack}>{doneLabel}</button>
    </section>}
    {res && res.essay_status !== 'pending' && <section className="panel pdcard tlscore">
      <span className={`pill ${res.passed ? 'active' : 'inactive'}`}>{res.passed ? 'Đạt' : 'Chưa đạt'}</span>
      <b className="tlbig">{num(res.score)}/10</b>
      <span className="sub">Đúng {res.correct}/{res.total} câu{res.pass != null ? ` · điểm đạt ${num(res.pass)}` : ''}</span>
      <button type="button" className="primary" onClick={onBack}>{doneLabel}</button>
    </section>}
    {res?.review && res.review.length > 0 && <>
      <h3>Xem lại bài làm</h3>
      {res.review.map((q, n) => <fieldset key={q.id} className="panel tlq">
        <legend><b>Câu {n + 1}.</b> <span className={`pill ${q.ok ? 'active' : 'inactive'}`}>{q.ok ? 'Đúng' : 'Sai'}</span></legend>
        <p className="prewrap tlstem">{q.stem}</p>
        <AttachView list={att.get(q.id)} />
        {q.options.map((o, i) => <div key={i} className={`tlopt${q.answer.includes(i) ? ' on' : ''}`}>
          <span>{String.fromCharCode(65 + i)}. {o}{q.answer.includes(i) ? ' ✓ đáp án' : ''}{q.chosen.map(Number).includes(i) && !q.answer.includes(i) ? ' ✗ bạn chọn' : ''}</span></div>)}
        {q.explain && <p className="sub prewrap tlexp"><b>Lời giải:</b> {q.explain}</p>}
      </fieldset>)}
    </>}
    {res ? null
      : !paper ? (!err && <p className="sub">Đang phát đề…</p>)
      : <>
        <p className="sub">Đã làm {answered}/{paper.questions.length} câu.{paper.deadline ? ' Hết giờ hệ thống tự nộp bài.' : ''}</p>
        {paper.questions.map((q, n) => <fieldset key={q.id} className="panel tlq">
          <legend><b>Câu {n + 1}.</b> {q.kind === 'multi' && <small className="sub">(chọn nhiều đáp án)</small>}{q.kind === 'essay' && <small className="sub">Tự luận · {pts(q.points ?? 1)} điểm · đơn vị tổ chức chấm</small>}</legend>
          <p className="prewrap tlstem">{q.stem}</p>
          <AttachView list={att.get(q.id)} />
          {q.kind === 'essay' && <EssayInput attempt={paper.attempt} q={q} value={ans[q.id] as EssayAns | undefined} onChange={v => setAns(a => ({ ...a, [q.id]: v }))} />}
          {q.kind !== 'essay' && q.options.map((o, i) => <label key={i} className={`tlopt${ans[q.id]?.includes(i) ? ' on' : ''}`}>
            <input type={q.kind === 'multi' ? 'checkbox' : 'radio'} name={q.id} checked={!!ans[q.id]?.includes(i)} onChange={() => pick(q, i)} />
            <span>{String.fromCharCode(65 + i)}. {o}</span></label>)}
        </fieldset>)}
      </>}
  </ElView>
}

function ProductPanel({ planId, p, allDone, onChange }: { planId: string; p: Product | null; allDone: boolean; onChange: () => void }) {
  const [url, setUrl] = useState(p?.url ?? '')
  const [note, setNote] = useState(p?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [edit, setEdit] = useState(!p)
  async function send() {
    setBusy(true); setMsg('')
    const { error } = await supabase.rpc('training_product_submit', { p_plan: planId, p_url: url, p_note: note })
    setBusy(false)
    if (error) return setMsg(error.message)
    setEdit(false); setMsg('Đã nộp sản phẩm.'); onChange()
  }
  return <section className="panel pdcard tlstack">
    <div className="bar flat"><b>Sản phẩm cuối khoá</b>{p && <span className={`pill ${PRODUCT_ST[p.status][1]}`}>{PRODUCT_ST[p.status][0]}</span>}</div>
    {!allDone && !p && <small className="sub">Nên nộp sau khi hoàn thành các nội dung. Bạn vẫn nộp trước được.</small>}
    {p?.feedback && <p><small className="sub">Nhận xét của đơn vị tổ chức:</small><br />{p.feedback}</p>}
    {p && !edit && <dl className="tpkv">
      <dt>Link</dt><dd>{p.url ? <a href={p.url} target="_blank" rel="noreferrer">{p.url}</a> : '—'}</dd>
      <dt>Mô tả</dt><dd className="prewrap">{p.note || '—'}</dd>
      <dt>Nộp lúc</dt><dd>{fmtDate(p.submitted_at)} {fmtTime(p.submitted_at)}</dd>
    </dl>}
    {edit ? <>
      <label className="field"><span>Link sản phẩm (Drive, video, ảnh…)</span><input type="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://…" /></label>
      <label className="field"><span>Mô tả ngắn</span><textarea rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder="Sản phẩm là gì, áp dụng ở lớp nào…" /></label>
      <div className="tools"><button type="button" className="primary" disabled={busy || (!url.trim() && !note.trim())} onClick={send}>{busy ? 'Đang nộp…' : p ? 'Nộp lại' : 'Nộp sản phẩm'}</button>
        {p && <button type="button" onClick={() => setEdit(false)}>Huỷ</button>}</div>
    </> : p?.status !== 'accepted' && <div><button type="button" onClick={() => setEdit(true)}>{p?.status === 'returned' ? 'Sửa và nộp lại' : 'Sửa bài nộp'}</button></div>}
    {msg && <small role="status">{msg}</small>}
  </section>
}

// ===== Luyện tập (110): đề tự luyện của các chương trình giáo viên đang học, không tính điểm đào tạo =====
type PExam = { id: string; title: string; subject: string; grade: number | null; program: string; program_code: string; note: string | null
  count: number; minutes: number | null; attempts: number; pass: number | null; show_answers: boolean; used: number; best: number | null; last: number | null; open: string | null }
export function TeacherTrainingPractice({ teacherId }: TProps) {
  const [rows, setRows] = useState<PExam[] | null>(null)
  const [err, setErr] = useState('')
  const [run, setRun] = useState<PExam | null>(null)
  const load = () => supabase.rpc('training_practice_mine').then(({ data, error }) => {
    if (error) setErr(error.message); else { setErr(''); setRows((data as PExam[]) ?? []) }
  })
  useEffect(() => { if (teacherId) load() }, [teacherId])
  if (!teacherId) return <NoTeacher />
  if (run) return <TestRun back="Luyện tập" title={run.title} sub={`${run.program_code} · ${run.program} · ${run.count} câu`} doneLabel="Quay lại danh sách đề"
    start={() => supabase.rpc('training_practice_start', { p_exam: run.id })} send={(a, ans) => supabase.rpc('training_practice_submit', { p_attempt: a, p_answers: ans })}
    onBack={() => { setRun(null); load() }} />
  if (!rows) return err ? <p className="sub" role="alert">{err}</p> : <p className="sub">Đang tải…</p>
  // chuẩn 19/12: DataTable, bấm dòng để làm đề (hết lượt thì không mở); chú thích vào ⓘ
  return <>
    {err && <p className="msg" role="alert">{err}</p>}
    <DataTable<PExam> fit id="gv-luyentap" rows={rows} rowKey={x => x.id} noun="đề"
      onRow={x => { if (!(x.attempts && x.attempts - x.used <= 0 && !x.open)) setRun(x) }}
      right={<InfoTip bare>Đề tự luyện của các chương trình đào tạo bạn đang tham gia. Điểm luyện tập không tính vào kết quả đào tạo. Bấm một dòng để làm đề.</InfoTip>}
      empty="Chưa có đề luyện nào cho các chương trình bạn đang tham gia."
      cols={[
        { key: 't', label: 'Đề luyện', fixed: true, text: x => x.title, cell: x => <b title={x.note ?? undefined}>{x.title}</b> },
        { key: 's', label: 'Môn', text: x => x.subject + (x.grade ? ` · khối ${x.grade}` : ''), cell: x => x.subject + (x.grade ? ` · khối ${x.grade}` : '') },
        { key: 'p', label: 'Chương trình', text: x => x.program, cell: x => <span title={x.program_code}>{x.program}</span> },
        { key: 'c', label: 'Cách làm', text: x => `${x.count} câu`, cell: x => `${x.count} câu · ${x.minutes ? `${x.minutes} phút` : 'không giới hạn giờ'}${x.show_answers ? ' · xem đáp án' : ''}` },
        { key: 'u', label: 'Đã làm', num: true, text: x => String(x.used), cell: x => `${x.used}${x.attempts ? `/${x.attempts}` : ''}` },
        { key: 'b', label: 'Điểm cao nhất', num: true, text: x => String(x.best ?? ''), cell: x => x.best != null ? <span className={`pill ${x.pass == null || x.best >= x.pass ? 'good' : 'warn'}`}>{num(x.best)}</span> : '—' },
        { key: 'a', label: '', text: () => '', cell: x => x.attempts && x.attempts - x.used <= 0 && !x.open ? <span className="sub">Hết lượt</span>
          : <span className="linkbtn">{x.open ? 'Làm tiếp' : x.used ? 'Luyện lại' : 'Bắt đầu'} ›</span> },
      ]} />
  </>
}
