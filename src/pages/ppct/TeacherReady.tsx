// Giáo viên dạy khối này đã đạt chuẩn chưa (227, chốt 16/12): nối Phân công giảng dạy (phân hệ 1) với đào tạo (phân hệ 2).
// Trạng thái tính ở database (teacher_training_state), dùng chung cột "Giáo viên đạt chuẩn", thẻ trong chi tiết khối,
// Tổng quan và màn Đáp ứng chương trình. Thiếu giáo viên đạt chuẩn chỉ cảnh báo, không chặn ban hành.
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { enrollCheck } from '../training/enrollCheck'
import { levelOf } from '../../lib/eduLevels'
import { ONLY_PH1 } from '../../lib/nav'
import { trackName } from '../../lib/stemTracks'
import { InfoTip } from '../../components/InfoTip'
import { askPlanOpen, askReadyOpen } from '../training/openTarget'

export type ReadyState = 'ok' | 'await' | 'learning' | 'expired' | 'failed' | 'none' | 'noprog'
export type ReadyRow = { org_id: string; class_id: string; class_name: string; grade: number; track_code: string; teacher_id: string; teacher_name: string
  state: ReadyState; program_title: string | null; plan_id: string | null; plan_name: string | null; cert_code: string | null; expires_on: string | null }
/** Nhãn và màu (lớp pp-pill) của từng trạng thái */
export const READY: Record<ReadyState, [string, string]> = { ok: ['Đạt chuẩn', 'ok'], await: ['Chờ cấp chứng nhận', 'info'], learning: ['Đang học', 'info'],
  expired: ['Chứng nhận hết hạn', 'warn'], failed: ['Chưa đạt', 'warn'], none: ['Chưa đào tạo', 'warn'], noprog: ['Chưa có gói đào tạo', 'muted'] }
/** Cần đào tạo (tính là thiếu). Loại chương trình chưa có gói đào tạo thì trường không làm gì được nên không tính */
export const needTrain = (s: ReadyState) => s === 'none' || s === 'failed' || s === 'expired'
const WORST: ReadyState[] = ['none', 'failed', 'expired', 'noprog', 'learning', 'await', 'ok']

/** Trạng thái của mọi giáo viên dạy chương trình STEM ở trường; null = đang tải hoặc không xem được */
export function useTeacherReady(org: string | null | undefined, year: string) {
  const [rows, setRows] = useState<ReadyRow[] | null>(null)
  useEffect(() => {
    let off = false
    setRows(null)
    if (org) supabase.rpc('teacher_training_state', { p_year: year, p_org: org }).then(({ data, error }) => { if (!off) setRows(error ? null : (data ?? []) as ReadyRow[]) })
    return () => { off = true }
  }, [org, year])
  return rows
}

export type ReadyTeacher = { id: string; name: string; state: ReadyState; worst: ReadyRow; rows: ReadyRow[] }
/** Gom theo giáo viên, lấy trạng thái kém nhất; người cần đào tạo lên đầu */
export function byTeacher(rows: ReadyRow[]): ReadyTeacher[] {
  const m = new Map<string, ReadyRow[]>()
  for (const r of rows) m.set(r.teacher_id, [...(m.get(r.teacher_id) ?? []), r])
  return [...m].map(([id, rs]) => { const worst = [...rs].sort((a, b) => WORST.indexOf(a.state) - WORST.indexOf(b.state))[0]
    return { id, name: worst.teacher_name, state: worst.state, worst, rows: rs } })
    .sort((a, b) => WORST.indexOf(a.state) - WORST.indexOf(b.state) || a.name.localeCompare(b.name, 'vi'))
}

export type Cls = { id: string; name: string }
export type GradeReady = { teachers: ReadyTeacher[]; ok: number; lack: number; learning: number; noprog: number; empty: { track: string; classes: Cls[] }[]; text: string; tone: 'ok' | 'warn' | 'info' | 'muted' }
/** Tóm tắt một khối: chỉ tính lớp áp dụng và loại chương trình có trong gói của khối */
export function gradeReady(rows: ReadyRow[], classes: Cls[], tracks: string[]): GradeReady {
  const on = rows.filter(r => classes.some(c => c.id === r.class_id) && tracks.includes(r.track_code))
  const teachers = byTeacher(on)
  const empty = tracks.map(track => ({ track, classes: classes.filter(c => !on.some(r => r.class_id === c.id && r.track_code === track)) })).filter(e => e.classes.length)
  const n = teachers.length, ok = teachers.filter(t => t.state === 'ok').length, lack = teachers.filter(t => needTrain(t.state)).length
  const learning = teachers.filter(t => t.state === 'learning' || t.state === 'await').length, noprog = teachers.filter(t => t.state === 'noprog').length
  const [text, tone]: [string, GradeReady['tone']] = !n ? ['Chưa phân công', 'warn']
    : lack ? [`${ok}/${n} · ${lack} chưa đạt`, 'warn']
    : empty.length ? [`${ok}/${n} · lớp chưa gán`, 'warn']
    : learning ? [`${ok}/${n} · ${learning} đang học`, 'info']
    : noprog ? [`${ok}/${n} · chưa có gói`, 'muted'] : [`${ok}/${n} đạt chuẩn`, 'ok']
  return { teachers, ok, lack, learning, noprog, empty, text, tone }
}

type OpenPlan = { id: string; name: string; list: boolean; progs: { ct_codes: string[] | null; levels: string[] | null }[] }
const today = () => new Date().toISOString().slice(0, 10)
const fits = (p: OpenPlan, r: ReadyRow) => p.progs.some(g => (g.ct_codes ?? []).includes(r.track_code)
  && (!g.levels?.length || g.levels.some(l => { const v = levelOf(l); return !!v && r.grade >= v.grade_from && r.grade <= v.grade_to })))

/** Danh sách giáo viên dạy khối, kèm việc làm tiếp: trường Đăng ký đợt / Đề nghị KDI mở đợt, KDI lập đợt */
export function TeacherReady({ g, org, year, kdi, go }: { g: GradeReady; org: string; year: string; kdi: boolean; go?: (page: string) => void }) {
  const [plans, setPlans] = useState<OpenPlan[]>([])
  const [can, setCan] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const act = !!go && !ONLY_PH1   // site xem thử chỉ có phân hệ 1: không có màn đào tạo để mở
  useEffect(() => {
    if (!act) return
    supabase.rpc('training_can_write', { p_org: org }).then(({ data }) => setCan(!!data))
    if (!kdi) supabase.from('training_plan_orgs').select('status, record_mode, training_plans(id, name, pub_status, closed_at, ends_on, record_mode, training_plan_items(training_programs(ct_codes, levels)))')
      .eq('org_id', org).in('status', ['assigned', 'returned']).then(({ data }) => {
        type Raw = { record_mode: string | null; training_plans: { id: string; name: string; pub_status: string; closed_at: string | null; ends_on: string | null; record_mode: string | null
          training_plan_items: { training_programs: OpenPlan['progs'][number] | null }[] } | null }
        setPlans(((data ?? []) as unknown as Raw[]).flatMap(x => { const p = x.training_plans
          return p && p.pub_status === 'published' && !p.closed_at && (!p.ends_on || p.ends_on >= today())
            ? [{ id: p.id, name: p.name, list: (x.record_mode ?? p.record_mode) !== 'count', progs: p.training_plan_items.flatMap(i => i.training_programs ? [i.training_programs] : []) }] : [] }))
      })
  }, [org, kdi, act])
  const lack = g.teachers.filter(t => needTrain(t.state))
  // Một giáo viên có thể thiếu ở nhiều loại chương trình: đăng ký được đợt của loại nào thì hiện nút, loại chưa có đợt thì đề nghị KDI
  const planFor = (t: ReadyTeacher) => plans.find(p => t.rows.some(r => needTrain(r.state) && fits(p, r)))
  const noPlan = lack.some(t => t.rows.some(r => needTrain(r.state) && !plans.some(p => fits(p, r))))
  const openPlan = (id: string) => { askPlanOpen({ plan: id, org }); go?.(kdi ? 'Kế hoạch & lịch đào tạo' : 'Kế hoạch đào tạo') }
  // Đăng ký: đưa mọi giáo viên còn thiếu hợp với đợt vào danh sách rồi mở đợt để trường Chốt danh sách (242)
  async function join(p: OpenPlan) {
    const ts = lack.filter(t => planFor(t)?.id === p.id)
    if (p.list) {
      if (!confirm(`Thêm ${ts.map(t => t.name).join(', ')} vào danh sách đợt "${p.name}"? Màn đợt sẽ mở để kiểm tra rồi Chốt danh sách.`)) return
      const c = await enrollCheck(p.id, ts.map(t => t.id)); if (c.err) return setMsg([c.err, true]); if (!c.ok) return
      setBusy(true); setMsg(null)
      const { error } = await supabase.from('training_enrollments').upsert(ts.map(t => ({ org_id: org, plan_id: p.id, teacher_id: t.id })), { onConflict: 'plan_id,teacher_id', ignoreDuplicates: true })
      setBusy(false)
      if (error) return setMsg([error.message, true])
    }
    openPlan(p.id)
  }
  async function ask() {
    if (!confirm(`Gửi KDI đề nghị mở đợt đào tạo? KDI nhận danh sách mọi giáo viên chưa đạt chuẩn của trường trong năm học ${year}.`)) return
    setBusy(true); setMsg(null)
    const { data, error } = await supabase.rpc('training_need_request', { p_org: org, p_year: year })
    setBusy(false)
    setMsg(error ? [error.message, true] : [`Đã gửi KDI danh sách ${data} giáo viên cần đào tạo.`, false])
  }
  return <div className="pp-tr">
    {g.teachers.map(t => { const p = !kdi && can && needTrain(t.state) ? planFor(t) : undefined
      const tip = [t.worst.program_title, t.worst.plan_name, t.worst.cert_code && `Chứng nhận ${t.worst.cert_code}`, t.worst.expires_on && `Hạn ${new Date(t.worst.expires_on).toLocaleDateString('vi-VN')}`].filter(Boolean).join(' · ')
      const tracks = [...new Set(t.rows.map(r => r.track_code))]
      return <div key={t.id} className="pp-trr">
        <b>{t.name}</b><span className={'pp-pill ' + READY[t.state][1]} title={tip || undefined}>{READY[t.state][0]}</span>
        <span className="sub">{tracks.map(c => { const rs = t.rows.filter(r => r.track_code === c), st = byTeacher(rs)[0].state   // loại có trạng thái khác nhãn chung thì ghi kèm
          return `${trackName(c)}: ${rs.map(r => r.class_name).join(', ')}${st !== t.state ? ` (${READY[st][0].toLowerCase()})` : ''}` }).join(' · ')}</span>
        {act && (t.state === 'learning' || t.state === 'await') && t.worst.plan_id && <button type="button" className="linkbtn" onClick={() => openPlan(t.worst.plan_id!)}>Xem đợt ›</button>}
        {p && <button type="button" className="linkbtn" disabled={busy} title={p.name} onClick={() => join(p)}>Đăng ký đợt ›</button>}
      </div> })}
    {g.empty.map(e => <div key={e.track} className="pp-trr"><b>Chưa phân công</b><span className="pp-pill warn">{e.classes.length} lớp</span>
      <span className="sub">{trackName(e.track)}: {e.classes.map(c => c.name).join(', ')}</span>
      {!kdi && go && <button type="button" className="linkbtn" onClick={() => go('Phân công giảng dạy')}>Phân công ›</button>}</div>)}
    {act && can && kdi && lack.length > 0 && <button type="button" className="linkbtn pp-trlink" onClick={() => { askReadyOpen({ orgs: [org], year, plan: true }); go?.('Đáp ứng chương trình') }}>Lập đợt đào tạo cho {lack.length} giáo viên ›</button>}
    {act && can && !kdi && noPlan && <button type="button" className="linkbtn pp-trlink" disabled={busy} onClick={ask}>Đề nghị KDI mở đợt ›</button>}
    {msg && <p className={msg[1] ? 'warnline' : 'sub'} role="status">{msg[0]}</p>}
  </div>
}

/** Cách tính, dùng ở ⓘ của cột và của thẻ */
export const READY_HOW = 'Số giáo viên đạt chuẩn trên số giáo viên được phân công dạy các lớp áp dụng của khối. Đạt chuẩn: có chứng nhận còn hạn của gói đào tạo dạy được loại chương trình đó, đúng cấp học. Một chứng nhận dùng cho cả cấp học; dạy nhiều loại chương trình thì phải đạt ở mọi loại. Chưa đạt chuẩn chỉ cảnh báo, không chặn ban hành.'
export const ReadyTip = () => <InfoTip label="">{READY_HOW}</InfoTip>
