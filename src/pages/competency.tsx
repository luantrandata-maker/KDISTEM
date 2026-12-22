import { GroupTree, groupNodes, inGroup, useGroupSel } from '../components/GroupTree'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { DataTable } from '../components/DataTable'
import { norm as normText } from '../lib/sheet'
import { supabase } from '../lib/supabase'
import { useAllMode, useProvinceOf } from '../components/OrgScope'
import { downloadXlsx } from '../lib/sheet'
import { schoolYear } from './department/Governance'
import { ElView } from '../components/ElView'
import { StatCards } from '../components/StatCards'
// Chứng nhận đào tạo của nhà giáo (tải khi mở hồ sơ)
const TeacherCertList = lazy(() => import('./training/Certificates').then(m => ({ default: m.TeacherCertList })))
import { useMultiFilters, MultiFilters, opts, type FilterDef } from '../components/MultiFilters'
import { InfoTip } from '../components/InfoTip'
import { FramedTabs, HeadAction } from '../components/PageFrame'
import { CriteriaForm, PassChip, critMissing, passCount, prefill, useCompCodes, useTrained, type Side } from './training/Criteria'

// Đánh giá năng lực (migration 042): khung năng lực, hồ sơ năng lực HS (từ chấm theo tiêu chí), đánh giá năng lực GV.
export type Comp = { key: string; audience: 'student' | 'teacher'; grp: string; name: string; description: string | null; levels: string[]; sort: number }
let compCache: Comp[] | null = null
const compSubs = new Set<(l: Comp[]) => void>()
function fetchCompetencies() {
  return supabase.from('competencies').select('*').order('sort').then(({ data }) => { compCache = (data as Comp[]) ?? []; compSubs.forEach(f => f(compCache!)) })
}
export function useCompetencies(audience: 'student' | 'teacher') {
  const [list, setList] = useState<Comp[]>(compCache ?? [])
  useEffect(() => {
    compSubs.add(setList)
    if (!compCache) fetchCompetencies()
    return () => { compSubs.delete(setList) }
  }, [])
  return list.filter(c => c.audience === audience)
}
// Gọi sau khi KDI sửa khung năng lực: tải lại và cập nhật tất cả ô chọn năng lực đang mở
export const resetCompetencies = () => { compCache = null; return fetchCompetencies() }
const LV = ['#f6d5d3', '#fbe7c2', '#d7ebdb', '#a9d8b8']   // nền mức 1–4 (luôn kèm số và chữ)
const lvIdx = (v: number) => Math.max(1, Math.min(4, Math.round(v)))
export const LevelChip = ({ v, comp }: { v: number | null; comp?: Comp }) => v == null
  ? <small className="sub">chưa có</small>
  : <span className="lvchip" style={{ background: LV[lvIdx(v) - 1] }} title={comp ? comp.levels[lvIdx(v) - 1] : undefined}>M{v.toFixed(v % 1 ? 1 : 0)}</span>

// ================= Hồ sơ năng lực một học sinh =================
type SC = { competency: string; name: string; grp: string; evidences: number; avg_level: number | null; last_level: number | null; last_at: string | null }
type Ev = { competency: string; level: number; assignment_id: string; title: string; graded_at: string | null }
export function StudentCompetencyProfile({ studentId, title }: { studentId: string; title?: string }) {
  const comps = useCompetencies('student')
  const [rows, setRows] = useState<SC[] | null>(null)
  const [ev, setEv] = useState<Ev[]>([])
  const [err, setErr] = useState('')
  useEffect(() => {
    Promise.all([supabase.rpc('student_competencies', { p_student: studentId }), supabase.rpc('student_competency_evidence', { p_student: studentId })])
      .then(([a, b]) => {
        if (a.error) setErr(/schema cache|does not exist/i.test(a.error.message) ? 'Hãy chạy migration 042 trên Supabase.' : a.error.message)
        setRows((a.data as SC[]) ?? []); setEv((b.data as Ev[]) ?? [])
      })
  }, [studentId])
  if (err) return <p className="msg">{err}</p>
  if (!rows) return <p className="sub">Đang tải…</p>
  const groups = [...new Set(rows.map(r => r.grp))]
  return (
    <div className="compprofile">
      {title && <h3>{title}</h3>}
      {!rows.some(r => r.evidences) && <p className="sub">Chưa có bài nào được chấm theo tiêu chí có gắn năng lực. Năng lực được tổng hợp từ các bài thầy cô chấm theo tiêu chí (rubric).</p>}
      {groups.map(g => (
        <div key={g}>
          <h4>{g}</h4>
          <div className="compcards">
            {rows.filter(r => r.grp === g).map(r => { const c = comps.find(x => x.key === r.competency); return (
              <div key={r.competency} className="compcard" style={{ borderTopColor: r.avg_level != null ? LV[lvIdx(r.avg_level) - 1] : 'var(--line)' }}>
                <div className="bar"><b>{r.name}</b><LevelChip v={r.avg_level} comp={c} /></div>
                <small>{r.avg_level != null && c ? c.levels[lvIdx(r.avg_level) - 1] : c?.description}</small>
                <small className="sub">{r.evidences ? `${r.evidences} lần đánh giá` : 'chưa có bằng chứng'}</small>
              </div>) })}
          </div>
        </div>
      ))}
      {ev.length > 0 && <details><summary>Bằng chứng ({ev.length})</summary>
        <div className="wrap"><table><thead><tr><th>Bài</th><th>Năng lực</th><th>Mức</th><th>Ngày chấm</th></tr></thead>
          <tbody>{ev.slice(0, 200).map((e, i) => <tr key={i}><td>{e.title}</td><td>{comps.find(c => c.key === e.competency)?.name ?? e.competency}</td>
            <td><LevelChip v={e.level} /></td><td>{e.graded_at ? new Date(e.graded_at).toLocaleDateString('vi-VN') : '—'}</td></tr>)}</tbody></table></div></details>}
    </div>
  )
}

// HS: Năng lực của em
export function StudentMyCompetencies({ studentId }: { studentId: string | null }) {
  if (!studentId) return <p className="sub">Tài khoản chưa liên kết hồ sơ học sinh.</p>
  return <StudentCompetencyProfile studentId={studentId} />
}

// ================= Năng lực học sinh theo lớp (GV, quản trị trường) =================
type CC = { student_id: string; full_name: string; student_code: string | null; competency: string; evidences: number; avg_level: number }
export function ClassCompetencies({ teacherId }: { teacherId: string | null }) {
  const comps = useCompetencies('student')
  const [classes, setClasses] = useState<{ id: string; name: string; grade: number | null }[]>([])
  const [grade, setGrade] = useState<number | ''>('')
  const [cls, setCls] = useState('')
  const [rows, setRows] = useState<CC[]>([])
  const [students, setStudents] = useState<{ id: string; full_name: string; student_code: string | null }[]>([])
  const [sel, setSel] = useState<string | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    (teacherId
      ? supabase.from('teaching_assignments').select('classes(id, name, grade)').eq('teacher_id', teacherId).then(({ data }) =>
          [...new Map(((data as any[]) ?? []).filter(r => r.classes).map(r => [r.classes.id, r.classes])).values()])
      : supabase.from('classes').select('id, name, grade').order('name').then(({ data }) => (data as { id: string; name: string; grade: number | null }[]) ?? [])
    ).then(list => { const l = (list as { id: string; name: string; grade: number | null }[]).sort((a, b) => (a.grade ?? 0) - (b.grade ?? 0) || a.name.localeCompare(b.name, 'vi', { numeric: true })); setClasses(l); setGrade(g => g || l[0]?.grade || ''); setCls(c => c || l[0]?.id || '') })
  }, [teacherId])
  useEffect(() => {
    if (!cls) return
    setSel(null)
    Promise.all([supabase.rpc('class_competencies', { p_class: cls }),
      supabase.from('students').select('id, full_name, student_code').eq('class_id', cls).eq('status', 'studying').order('student_code')])
      .then(([a, b]) => { setErr(a.error ? a.error.message : ''); setRows((a.data as CC[]) ?? []); setStudents((b.data as any[]) ?? []) })
  }, [cls])
  const cell = useMemo(() => new Map(rows.map(r => [r.student_id + '|' + r.competency, r])), [rows])
  const used = comps.filter(c => rows.some(r => r.competency === c.key))
  const shownComps = used.length ? used : comps
  const avgOf = (k: string) => { const xs = rows.filter(r => r.competency === k); return xs.length ? xs.reduce((s, r) => s + Number(r.avg_level), 0) / xs.length : null }
  function excel() {
    downloadXlsx(`nang-luc-${classes.find(c => c.id === cls)?.name ?? 'lop'}`, [{ key: 'c', label: 'Mã HS' }, { key: 'n', label: 'Họ tên', width: 26 },
      ...shownComps.map(c => ({ key: c.key, label: c.name, width: 16 }))],
      students.map(s => [s.student_code, s.full_name, ...shownComps.map(c => { const v = cell.get(s.id + '|' + c.key); return v ? Number(v.avg_level) : '' })]), 'Năng lực')
  }
  const cur = students.find(s => s.id === sel)
  const grades = [...new Set(classes.map(c => c.grade).filter((g): g is number => g != null))].sort((a, b) => a - b)
  const inGrade = classes.filter(c => grade === '' || c.grade === grade || c.grade == null)
  return (
    <>
      <div className="bar">
        <span className="tools">
          {grades.length > 0 && <label className="pickfield"><span>Khối</span><select value={grade} onChange={e => { const g = e.target.value ? +e.target.value : ''; setGrade(g); setCls(classes.find(c => !g || c.grade === g)?.id ?? '') }} aria-label="Chọn khối">
            {grades.map(g => <option key={g} value={g}>Khối {g}</option>)}</select></label>}
          <label className="pickfield"><span>Lớp</span><select value={cls} onChange={e => setCls(e.target.value)} aria-label="Chọn lớp">
            {inGrade.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        </span>
        <span style={{ flex: 1 }} /><button onClick={excel} disabled={!students.length}>Xuất Excel</button>
      </div>
      <p className="sub" style={{ margin: '0 0 10px' }}>Mức trung bình M1–M4 từ các bài đã chấm theo tiêu chí có gắn năng lực. Bấm tên học sinh để xem hồ sơ.</p>
      {err && <p className="msg">{err}</p>}
      {!classes.length && <p className="sub">Chưa có lớp.</p>}
      {cur && <div className="panel"><div className="bar"><b>{cur.full_name}</b><button onClick={() => setSel(null)} className="xclose" aria-label="Đóng" title="Đóng">✕</button></div><StudentCompetencyProfile studentId={cur.id} /></div>}
      {cls && <div className="wrap"><table className="compmatrix">
        <thead><tr><th>Học sinh</th>{shownComps.map(c => <th key={c.key} title={c.description ?? ''}>{c.name}</th>)}</tr></thead>
        <tbody>
          <tr className="avgrow"><td><b>Trung bình lớp</b></td>{shownComps.map(c => <td key={c.key}><LevelChip v={avgOf(c.key)} comp={c} /></td>)}</tr>
          {students.map(s => (
            <tr key={s.id}><td><button className="namelink" onClick={() => setSel(s.id)}>{s.full_name}</button> <small>{s.student_code}</small></td>
              {shownComps.map(c => { const v = cell.get(s.id + '|' + c.key); return <td key={c.key}>{v ? <><LevelChip v={Number(v.avg_level)} comp={c} /> <small className="sub">×{v.evidences}</small></> : <small className="sub">—</small>}</td> })}</tr>
          ))}
          {!students.length && <tr><td colSpan={shownComps.length + 1}>Lớp chưa có học sinh.</td></tr>}
        </tbody>
      </table></div>}
      {cls && !rows.length && students.length > 0 && <div className="infotiprow"><InfoTip left up label="Cách đọc bảng">Lớp chưa có bài nào được chấm theo tiêu chí có gắn năng lực. Khi giao bài, chọn mẫu tiêu chí (mỗi tiêu chí gắn một năng lực) rồi chấm theo mức.</InfoTip></div>}
    </>
  )
}

// ================= Đánh giá năng lực nhà giáo =================
type TA = { id: string; org_id: string; teacher_id: string; school_year: string; kind: 'self' | 'manager'; levels: Record<string, number>; criteria?: Record<string, boolean>; comment: string | null; plan: string | null; status: 'draft' | 'submitted'; submitted_at: string | null; round_id?: string | null }
type Evd = Record<string, number>
const EV_LABEL: [string, string][] = [['training_completed', 'Khoá đào tạo hoàn thành'], ['training_present', 'Buổi đào tạo có mặt'], ['certificates', 'Chứng nhận'], ['test_avg', 'Điểm kiểm tra đào tạo TB'],
  ['stem_taught_12m', 'Tiết STEM đã dạy (12 tháng)'], ['lesson_plans', 'Giáo án / bài giảng tự soạn'], ['rubric_assignments', 'Bài giao có chấm theo tiêu chí']]

function Evidence({ teacherId }: { teacherId: string }) {
  const [ev, setEv] = useState<Evd | null>(null)
  useEffect(() => { supabase.rpc('teacher_evidence', { p_teacher: teacherId }).then(({ data }) => setEv(data as Evd)) }, [teacherId])
  if (!ev) return null
  return <div className="evgrid">{EV_LABEL.map(([k, l]) => <div key={k}><b>{k === 'test_avg' ? (ev[k] == null ? '—' : String(ev[k]).replace('.', ',')) : ev[k] ?? 0}</b><small>{l}{k === 'stem_taught_12m' && ev.stem_planned_12m ? ` / ${ev.stem_planned_12m} theo TKB` : ''}</small></div>)}</div>
}

function AssessForm({ comps, value, onChange, disabled }: { comps: Comp[]; value: Record<string, number>; onChange: (v: Record<string, number>) => void; disabled?: boolean }) {
  return (
    <div className="rubricgrid"><table>
      <thead><tr><th>Năng lực</th>{['Mức 1 · Chưa đạt', 'Mức 2 · Đạt', 'Mức 3 · Khá', 'Mức 4 · Tốt'].map(l => <th key={l}>{l}</th>)}</tr></thead>
      <tbody>{comps.map(c => (
        <tr key={c.key}><td><b>{c.name}</b><br /><small>{c.description}</small></td>
          {c.levels.map((d, k) => <td key={k}><button type="button" disabled={disabled} className={'rlevel' + (value[c.key] === k + 1 ? ' on' : '')} aria-pressed={value[c.key] === k + 1}
            onClick={() => onChange({ ...value, [c.key]: k + 1 })}>{d}</button></td>)}</tr>
      ))}</tbody>
    </table></div>
  )
}
// Mức đạt qua đào tạo: chứng nhận đã cấp, còn hiệu lực → mức đích của chương trình ở năng lực đích (088)
type TLv = { competency: string; level: number; program: string; cert_code: string; issued_on: string | null }
function TrainingLevels({ teacherId, comps }: { teacherId: string; comps: Comp[] }) {
  const [rows, setRows] = useState<TLv[] | null>(null)
  useEffect(() => { supabase.rpc('teacher_training_levels', { p_teacher: teacherId }).then(({ data }) => setRows((data as TLv[]) ?? [])) }, [teacherId])
  if (!rows) return null
  if (!rows.length) return <p className="sub" style={{ margin: 0 }}>Chưa có chứng nhận đào tạo nào gắn năng lực. Khi nhà giáo Đạt khoá đào tạo và được cấp chứng nhận, mức đích của chương trình được tính vào hồ sơ.</p>
  return <div className="wrap"><table className="libtable"><thead><tr><th>Năng lực</th><th>Mức đạt</th><th>Chương trình đào tạo</th><th>Chứng nhận</th></tr></thead>
    <tbody>{rows.map((r, i) => { const c = comps.find(x => x.key === r.competency); return <tr key={i}><td>{c?.name ?? r.competency}</td><td><LevelChip v={r.level} comp={c} /></td><td>{r.program}</td>
      <td>{r.cert_code}{r.issued_on && <small className="sub"> · {new Date(r.issued_on).toLocaleDateString('vi-VN')}</small>}</td></tr> })}</tbody></table></div>
}

// ===== Chương trình giáo dục nhà giáo đáp ứng (124): Đạt một khoá đào tạo có chương trình gắn với chương trình giáo dục =====
type EduMetRow = { edu_family: string; code: string | null; title: string; kind: string; ct_code: string | null; level: string; grade_from: number; grade_to: number
  main_subject: string; met_on: string | null; via: { plan: string; program: string; date: string | null; cert: string | null }[]; competencies: Record<string, number> }
const EDU_KIND: Record<string, string> = { subject: 'Môn học', stem: 'STEM', school: 'Nhà trường' }
export function EduProgramsMet({ teacherId, comps }: { teacherId: string; comps: Comp[] }) {
  const [rows, setRows] = useState<EduMetRow[] | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    setRows(null)
    supabase.rpc('teacher_edu_programs', { p_teacher: teacherId }).then(({ data, error }) => {
      if (error) setErr(/schema cache|does not exist|not find/i.test(error.message) ? 'Hãy chạy migration 124 trên Supabase.' : error.message)
      setRows((data as EduMetRow[]) ?? [])
    })
  }, [teacherId])
  if (err) return <p className="msg">{err}</p>
  if (!rows) return <p className="sub">Đang tải…</p>
  if (!rows.length) return <p className="sub" style={{ margin: 0 }}>Chưa đáp ứng chương trình giáo dục nào. Nhà giáo Đạt khoá đào tạo có chương trình đào tạo gắn với chương trình giáo dục thì được tính đáp ứng chương trình đó.</p>
  const compOf = (k: string) => comps.find(c => c.key === k)
  return <div className="wrap"><table className="libtable">
    <thead><tr><th>Chương trình giáo dục</th><th>Khối · môn</th><th>Qua khoá đào tạo</th><th>Năng lực đạt</th><th>Từ ngày</th></tr></thead>
    <tbody>{rows.map(r => <tr key={r.edu_family}>
      <td><b>{r.title}</b>{r.code && <><br /><small className="sub">{r.code}</small></>} <small className="sub">· {EDU_KIND[r.kind] ?? r.kind}{r.ct_code ? ' ' + r.ct_code : ''}</small></td>
      <td><small>Khối {r.grade_from === r.grade_to ? r.grade_from : `${r.grade_from}–${r.grade_to}`} · {r.main_subject}</small></td>
      <td><small>{r.via.map((v, i) => <span key={i}>{v.program} <span className="sub">({v.plan}{v.cert ? ` · ${v.cert}` : ''})</span>{i < r.via.length - 1 ? <br /> : null}</span>)}</small></td>
      <td>{Object.keys(r.competencies).length ? Object.entries(r.competencies).map(([k, lv]) => <span key={k} style={{ display: 'inline-flex', gap: 4, marginRight: 8, alignItems: 'center' }}>
        <small>{compOf(k)?.name ?? k}</small><LevelChip v={lv} comp={compOf(k)} /></span>) : <small className="sub">—</small>}</td>
      <td><small>{r.met_on ? new Date(r.met_on).toLocaleDateString('vi-VN') : ''}</small></td>
    </tr>)}</tbody></table></div>
}

// ===== Lịch sử đào tạo + tiến bộ qua các năm (124) =====
type HProg = { code: string | null; title: string; competencies: string[]; target_level: number | null; competency_levels?: Record<string, number> | null }
/** Mức đích của năng lực c trong chương trình g: mức riêng (142) hoặc mức chung */
const hLv = (g: HProg, c: string) => g.competency_levels?.[c] ?? g.target_level
type Hist = { plan_id: string; plan_code: string | null; plan_name: string; plan_org: string | null; year_name: string | null; term: string | null
  starts_on: string | null; ends_on: string | null; hours: number | null; closed: boolean; programs: HProg[]; sessions: number; present: number; excused: number
  att_pct: number | null; result: 'pending' | 'pass' | 'fail'; total_score: number | null; grade: string | null
  cert_code: string | null; cert_issued_on: string | null; cert_status: string | null; cert_valid: boolean | null }
const TERM_NAME: Record<string, string> = { summer: 'Dịp hè', hk1: 'Học kỳ I', hk2: 'Học kỳ II', other: 'Khác' }
const RES: Record<Hist['result'], [string, string]> = { pass: ['Đạt', 'ok'], fail: ['Chưa đạt', 'bad'], pending: ['Chưa kết luận', 'mute'] }
const dvn = (d: string | null) => d ? new Date(d).toLocaleDateString('vi-VN') : ''
const num = (v: number | null, d = 1) => v == null ? '—' : String(Math.round(Number(v) * 10 ** d) / 10 ** d).replace('.', ',')
function useTrainingHistory(teacherId: string) {
  const [rows, setRows] = useState<Hist[] | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    setRows(null)
    supabase.rpc('teacher_training_history', { p_teacher: teacherId }).then(({ data, error }) => {
      if (error) setErr(/schema cache|does not exist|not found/i.test(error.message) ? 'Hãy chạy migration 124 trên Supabase.' : error.message)
      setRows((data as Hist[]) ?? [])
    })
  }, [teacherId])
  return [rows, err] as const
}

export function TrainingHistory({ teacherId, comps, name }: { teacherId: string; comps: Comp[]; name?: string }) {
  const [rows, err] = useTrainingHistory(teacherId)
  if (!rows) return <p className="sub">Đang tải…</p>
  if (err) return <p className="msg">{err}</p>
  if (!rows.length) return <div className="panel"><p className="sub" style={{ margin: 0 }}>Chưa tham gia đợt đào tạo nào. Khi được ghi danh vào kế hoạch đào tạo, các đợt sẽ hiện ở đây cùng chuyên cần, kết quả và chứng nhận.</p></div>
  const shown = rows
  const passed = shown.filter(r => r.result === 'pass')
  const hours = passed.reduce((a, r) => a + (r.hours ?? 0), 0)
  const certs = shown.filter(r => r.cert_valid).length
  const compName = (k: string) => comps.find(c => c.key === k)?.name ?? k
  function excel() {
    downloadXlsx(`lich-su-tap-huan${name ? '-' + name : ''}`, [{ key: 'y', label: 'Năm học', width: 12 }, { key: 't', label: 'Đợt', width: 12 }, { key: 'k', label: 'Mã KH', width: 12 },
      { key: 'n', label: 'Kế hoạch', width: 36 }, { key: 'o', label: 'Đơn vị tổ chức', width: 24 }, { key: 'p', label: 'Chương trình', width: 36 }, { key: 'nl', label: 'Năng lực (mức đích)', width: 30 },
      { key: 'd', label: 'Thời gian', width: 22 }, { key: 'h', label: 'Số giờ' }, { key: 'a', label: 'Chuyên cần (%)' }, { key: 'r', label: 'Kết quả' }, { key: 's', label: 'Tổng điểm' },
      { key: 'g', label: 'Xếp loại' }, { key: 'c', label: 'Chứng nhận', width: 18 }, { key: 'ci', label: 'Ngày cấp' }],
      shown.map(r => [r.year_name ?? '', TERM_NAME[r.term ?? 'other'], r.plan_code ?? '', r.plan_name, r.plan_org ?? '', r.programs.map(g => g.title).join('; '),
        [...new Set(r.programs.flatMap(g => g.competencies.map(c => compName(c) + (hLv(g, c) ? ` (M${hLv(g, c)})` : ''))))].join('; '),
        [dvn(r.starts_on), dvn(r.ends_on)].filter(Boolean).join(' – '), r.hours ?? '', r.att_pct ?? '', RES[r.result][0], r.total_score ?? '', r.grade ?? '',
        r.cert_code ?? '', dvn(r.cert_issued_on)]), 'Lịch sử đào tạo')
  }
  // chuẩn 19/12: DataTable (lọc Năm học theo cột, chọn nhiều), Xuất Excel trên hàng công cụ; ô số tính trên mọi đợt
  return <>
    <div className="evgrid histcards">
      <div><b>{shown.length}</b><small>Đợt đào tạo tham gia</small></div>
      <div><b>{passed.length}</b><small>Đạt · {shown.filter(r => r.result === 'fail').length} chưa đạt · {shown.filter(r => r.result === 'pending').length} chưa kết luận</small></div>
      <div><b>{hours.toLocaleString('vi-VN')}</b><small>Giờ đào tạo (các đợt Đạt)</small></div>
      <div><b>{certs}</b><small>Chứng nhận còn hiệu lực</small></div>
    </div>
    <DataTable<Hist> id="lich-su-dao-tao" className="ttwrap" fitCols rows={rows} rowKey={r => r.plan_id} noun="đợt"
      right={<button type="button" onClick={excel}>Xuất Excel</button>}
      cols={[
        { key: 'y', label: 'Năm học', text: r => r.year_name ?? 'Chưa ghi', cell: r => <span title={TERM_NAME[r.term ?? 'other']}>{r.year_name ?? '—'}</span> },
        { key: 'n', label: 'Kế hoạch đào tạo', fixed: true, text: r => `${r.plan_name} ${r.plan_code ?? ''}`, cell: r => <span title={[r.plan_code, r.plan_org, [dvn(r.starts_on), dvn(r.ends_on)].filter(Boolean).join(' – ')].filter(Boolean).join(' · ')}>
          <b>{r.plan_name}</b>{r.closed && <> <span className="pill inactive">Đã kết thúc</span></>}</span> },
        { key: 'p', label: 'Chương trình · năng lực', text: r => r.programs.map(g => g.title).join(' '), cell: r => r.programs.length ? <span title={r.programs.map(g => g.competencies.map(c => compName(c) + (hLv(g, c) ? ` M${hLv(g, c)}` : '')).join(', ')).filter(Boolean).join(' · ')}>{r.programs.map(g => g.title).join(', ')}</span> : '—' },
        { key: 'h', label: 'Số giờ', num: true, text: r => String(r.hours ?? ''), cell: r => r.hours ?? '—' },
        { key: 'a', label: 'Chuyên cần', num: true, text: r => String(r.att_pct ?? ''), cell: r => r.sessions ? <span title={`${r.present}/${r.sessions - r.excused} buổi${r.excused ? ` · ${r.excused} có phép` : ''}`}>{num(r.att_pct)}%</span> : <span className="sub">chưa có buổi</span> },
        { key: 'r', label: 'Kết quả', text: r => RES[r.result][0], cell: r => <span className={'pill ' + (r.result === 'pass' ? 'good' : r.result === 'fail' ? 'bad' : 'warn')}
          title={[r.total_score != null ? num(r.total_score, 2) + ' điểm' : '', r.grade].filter(Boolean).join(' · ') || undefined}>{RES[r.result][0]}</span> },
        { key: 'c', label: 'Chứng nhận', text: r => r.cert_code ?? '', cell: r => r.cert_code ? <span title={dvn(r.cert_issued_on) + (r.cert_status === 'revoked' ? ' · đã thu hồi' : r.cert_valid === false ? ' · hết hiệu lực' : '')}>{r.cert_code}</span> : '—' },
      ]} />
  </>
}

// Tiến bộ: mức năng lực theo năm học (trường đánh giá / tự đánh giá / mức đạt qua đào tạo, cộng dồn) + số đợt, giờ bồi dưỡng
type YearPt = { year: string; self: number | null; mgr: number | null; train: number | null; plans: number; passed: number; hours: number }
const SERIES: { k: 'mgr' | 'self' | 'train'; label: string; cls: string }[] = [
  { k: 'mgr', label: 'Nhà trường đánh giá', cls: 'mgr' }, { k: 'self', label: 'Tự đánh giá', cls: 'self' }, { k: 'train', label: 'Mức đạt qua đào tạo', cls: 'train' }]
export function TrainingProgress({ teacherId, comps }: { teacherId: string; comps: Comp[] }) {
  const [hist, err] = useTrainingHistory(teacherId)
  const [ass, setAss] = useState<TA[] | null>(null)
  const [comp, setComp] = useState('')
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => {
    supabase.from('teacher_assessments').select('*').eq('teacher_id', teacherId).eq('status', 'submitted').order('school_year')
      .then(({ data }) => setAss((data as TA[]) ?? []))
  }, [teacherId])
  const pts = useMemo(() => {
    if (!hist || !ass) return []
    const keys = comp ? [comp] : comps.map(c => c.key)
    const years = [...new Set([...ass.map(a => a.school_year), ...hist.map(h => h.year_name).filter(Boolean) as string[]])].sort()
    const avg = (l: Record<string, number> | undefined) => { if (!l) return null; const v = keys.map(k => l[k]).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null }
    const best: Record<string, number> = {}
    return years.map<YearPt>(y => {
      const hy = hist.filter(h => h.year_name === y)
      for (const h of hy) if (h.result === 'pass' && h.cert_code) for (const g of h.programs) for (const c of g.competencies)
        { const l = hLv(g, c); if (l && (best[c] ?? 0) < l) best[c] = l }
      const tv = keys.map(k => best[k]).filter(x => x != null)
      return { year: y, self: avg(ass.find(a => a.school_year === y && a.kind === 'self')?.levels), mgr: avg(ass.find(a => a.school_year === y && a.kind === 'manager')?.levels),
        train: tv.length ? tv.reduce((a, b) => a + b, 0) / tv.length : null, plans: hy.length, passed: hy.filter(h => h.result === 'pass').length,
        hours: hy.filter(h => h.result === 'pass').reduce((a, h) => a + (h.hours ?? 0), 0) }
    })
  }, [hist, ass, comp, comps])
  if (!hist || !ass) return <p className="sub">Đang tải…</p>
  if (err) return <p className="msg">{err}</p>
  if (!pts.length) return <div className="panel"><p className="sub" style={{ margin: 0 }}>Chưa có dữ liệu: biểu đồ hiện khi có bản đánh giá năng lực đã nộp hoặc đợt đào tạo đã tham gia.</p></div>
  const W = 640, H = 240, L = 34, R = 16, T = 14, B = 30
  const x = (i: number) => pts.length === 1 ? (L + W - R) / 2 : L + i * (W - L - R) / (pts.length - 1)
  const y = (v: number) => T + (4 - v) * (H - T - B) / 3
  const line = (k: YearPt[keyof YearPt] extends never ? never : 'mgr' | 'self' | 'train') => {
    const segs: string[][] = [[]]
    pts.forEach((p, i) => { const v = p[k]; if (v == null) { if (segs[segs.length - 1].length) segs.push([]) } else segs[segs.length - 1].push(`${x(i)},${y(v)}`) })
    return segs.filter(s => s.length > 1).map(s => 'M' + s.join('L'))
  }
  const first = (k: 'mgr' | 'self' | 'train') => pts.find(p => p[k] != null)?.[k] ?? null
  const last = (k: 'mgr' | 'self' | 'train') => [...pts].reverse().find(p => p[k] != null)?.[k] ?? null
  const delta = (k: 'mgr' | 'self' | 'train') => { const a = first(k), b = last(k); return a == null || b == null ? null : b - a }
  const sel = comps.find(c => c.key === comp)
  const hp = hover != null ? pts[hover] : null
  return <>
    <div className="bar">
      <select value={comp} onChange={e => setComp(e.target.value)} aria-label="Năng lực"><option value="">Trung bình các năng lực</option>{comps.map(c => <option key={c.key} value={c.key}>{c.name}</option>)}</select>
    </div>
    <div className="evgrid histcards">
      {SERIES.map(s => { const d = delta(s.k); return <div key={s.k}><b>{last(s.k) == null ? '—' : 'M' + num(last(s.k))}</b>
        <small>{s.label} gần nhất{d != null && pts.filter(p => p[s.k] != null).length > 1 ? ` · ${d > 0 ? 'tăng' : d < 0 ? 'giảm' : 'giữ'} ${d ? num(Math.abs(d)) + ' mức' : 'nguyên'} so với năm đầu` : ''}</small></div> })}
      <div><b>{pts.reduce((a, p) => a + p.hours, 0).toLocaleString('vi-VN')}</b><small>Giờ đào tạo qua {pts.length} năm học</small></div>
    </div>
    <div className="panel progpanel">
      <h4 style={{ marginTop: 0 }}>Mức năng lực qua các năm học{sel ? `: ${sel.name}` : ' (trung bình)'}</h4>
      <div className="progwrap" onMouseLeave={() => setHover(null)}>
        <svg className="planchart progchart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Biểu đồ mức năng lực theo năm học">
          {[1, 2, 3, 4].map(v => <g key={v}><line className="grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text x={L - 6} y={y(v) + 4} textAnchor="end">M{v}</text></g>)}
          {pts.map((p, i) => <text key={p.year} x={x(i)} y={H - 8} textAnchor="middle">{p.year}</text>)}
          {hover != null && <line className="now" x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} />}
          {SERIES.map(s => <g key={s.k} className={'ser ' + s.cls}>{line(s.k).map((d, i) => <path key={i} d={d} />)}
            {pts.map((p, i) => p[s.k] != null && <circle key={i} cx={x(i)} cy={y(p[s.k]!)} r={hover === i ? 6 : 4.5} />)}</g>)}
          {pts.map((p, i) => <rect key={i} className="hit" x={x(i) - (W - L - R) / Math.max(pts.length, 2) / 2} y={0} width={(W - L - R) / Math.max(pts.length, 2)} height={H}
            onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0} aria-label={`Năm học ${p.year}`} />)}
        </svg>
        {hp && <div className="progtip" style={{ left: `${x(hover!) / W * 100}%` }}>
          <b>Năm học {hp.year}</b>
          {SERIES.map(s => <div key={s.k}><i className={'k ' + s.cls} />{s.label}: <b>{hp[s.k] == null ? '—' : 'M' + num(hp[s.k])}</b></div>)}
          <div>{hp.plans} đợt đào tạo · {hp.passed} Đạt · {hp.hours} giờ</div>
        </div>}
      </div>
      <div className="chartlegend proglegend">{SERIES.map(s => <span key={s.k}><i className={'k ' + s.cls} />{s.label}</span>)}</div>
      <p className="sub" style={{ marginBottom: 0 }}>Mức đánh giá lấy từ bản đã nộp của từng năm học. Mức đạt qua đào tạo là mức đích của các chương trình đã Đạt và được cấp chứng nhận, cộng dồn tới năm đó.</p>
    </div>
    <div className="wrap"><table className="libtable">
      <thead><tr><th>Năm học</th><th>Đợt đào tạo</th><th>Đạt</th><th>Giờ đào tạo</th>{SERIES.map(s => <th key={s.k}>{s.label}</th>)}</tr></thead>
      <tbody>{[...pts].reverse().map(p => <tr key={p.year}><td><b>{p.year}</b></td><td>{p.plans}</td><td>{p.passed}</td><td>{p.hours}</td>
        {SERIES.map(s => <td key={s.k}><LevelChip v={p[s.k]} comp={sel} /></td>)}</tr>)}</tbody>
    </table></div>
  </>
}

// Đợt đánh giá của năm học (244, chốt 21/12): mỗi bản đánh giá gắn một đợt; đợt đóng, chưa mở hoặc quá hạn thì khoá
type OpenRound = { id: string; name: string; opens_on: string; due_on: string; target_level: number; note: string | null; status: 'open' | 'closed' }
const todayIso = () => new Date().toISOString().slice(0, 10)
/** Đợt còn nhận bài: đang mở và hôm nay nằm trong thời gian của đợt */
export const roundLive = (r: OpenRound | null | undefined) => !!r && r.status === 'open' && r.opens_on <= todayIso() && todayIso() <= r.due_on
const roundWhy = (r: OpenRound | null | undefined) => !r ? 'Chưa có đợt đánh giá đang mở' : r.status !== 'open' ? 'Đợt đánh giá đã đóng'
  : todayIso() < r.opens_on ? `Đợt mở từ ${new Date(r.opens_on).toLocaleDateString('vi-VN')}` : todayIso() > r.due_on ? 'Đợt đánh giá đã quá hạn' : ''
function useRounds(year: string) {
  const [rows, setRows] = useState<OpenRound[] | null>(null)
  useEffect(() => {
    supabase.from('assessment_rounds').select('id, name, opens_on, due_on, target_level, note, status').eq('school_year', year).order('due_on', { ascending: false })
      .then(({ data }) => setRows((data as OpenRound[]) ?? []))
  }, [year])
  return rows
}
/** Đợt dùng mặc định: đợt đang nhận bài, không có thì đợt mới nhất */
const pickRound = (rs: OpenRound[] | null) => rs ? rs.find(roundLive) ?? rs[0] ?? null : null
// Tên mức năng lực: KDI đổi tên trong Khung năng lực (lib/levels cập nhật tại chỗ)
export const LV_NAME = ['Chưa đạt', 'Đạt', 'Khá', 'Tốt']
export const SLV_NAME = ['Mức 1', 'Mức 2', 'Mức 3', 'Mức 4']
const avgLv = (l: Record<string, number>) => { const v = Object.values(l); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null }

// GV: Hồ sơ năng lực (tự đánh giá + xem đánh giá của quản lý)
/** Hồ sơ năng lực của giáo viên (chuẩn 19/12): 3 tab — Tự đánh giá (Lưu nháp · Nộp ở góc phải hàng tab) · Đánh giá của nhà trường ·
 *  Minh chứng (minh chứng, chứng nhận, mức đạt qua đào tạo, chương trình đáp ứng, lịch sử, tiến bộ). Chú thích vào ⓘ, không dòng mô tả. */
type TCP = { teacherId: string | null; orgId: string | null }
export function TeacherCompetencyProfile(p: TCP) {
  return <FramedTabs {...p} tabs={[['Tự đánh giá', TcSelf], ['Nhà trường phê duyệt', TcManager], ['Minh chứng', TcEvidence]]} />
}
function TcSelf({ teacherId, orgId }: TCP) {
  const comps = useCompetencies('teacher')
  const year = schoolYear()
  const [mine, setMine] = useState<Partial<TA> | null>(null)
  const rounds = useRounds(year)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const trained = useTrained(teacherId)
  const { of } = useCompCodes()
  async function load() {
    if (!teacherId) return
    const { data } = await supabase.from('teacher_assessments').select('*').eq('teacher_id', teacherId).eq('school_year', year).eq('kind', 'self')
    setMine(((data as TA[]) ?? [])[0] ?? { levels: {}, criteria: {}, comment: '', status: 'draft' })
  }
  useEffect(() => { load() }, [teacherId])
  // 249: tiêu chí đạt qua đào tạo điền sẵn Đạt ở bản nháp
  useEffect(() => { if (mine && trained && mine.status !== 'submitted') { const f = prefill(mine as Side, trained); if (Object.keys(f.criteria).length !== Object.keys(mine.criteria ?? {}).length) setMine({ ...mine, ...f }) } }, [trained, mine?.id])   // eslint-disable-line react-hooks/exhaustive-deps
  if (!teacherId) return <p className="sub">Tài khoản chưa liên kết hồ sơ nhà giáo.</p>
  if (!mine || !rounds) return <p className="sub">Đang tải…</p>
  const round = (mine.round_id && rounds.find(r => r.id === mine.round_id)) || pickRound(rounds)
  const live = roundLive(round)
  const locked = mine.status === 'submitted' || !live
  async function save(submit: boolean) {
    if (!round || !live) return setMsg([roundWhy(round), true])
    const miss = critMissing(comps, mine!.criteria ?? {}, mine!.levels ?? {}, of)
    if (submit && miss) return setMsg([`Còn ${miss} tiêu chí chưa chấm Đạt / Chưa đạt.`, true])
    if (submit && !confirm('Nộp bản tự đánh giá? Sau khi nộp, muốn sửa phải nhờ nhà trường mở lại.')) return
    const row = { org_id: orgId, teacher_id: teacherId, school_year: year, kind: 'self', round_id: round.id, levels: mine!.levels ?? {}, criteria: mine!.criteria ?? {}, comment: mine!.comment || null, status: submit ? 'submitted' : 'draft' }
    const { error } = mine!.id ? await supabase.from('teacher_assessments').update(row).eq('id', mine!.id) : await supabase.from('teacher_assessments').insert(row)
    if (error) return setMsg([error.message, true])
    setMsg([submit ? 'Đã nộp bản tự đánh giá.' : 'Đã lưu nháp.', false]); load()
  }
  return <div className="tcbody tlstack">
    <HeadAction><InfoTip bare>Năm học {year}. Chấm Đạt / Chưa đạt từng tiêu chí của {comps.length} năng lực; năng lực Đạt khi đủ số tiêu chí đạt. Tiêu chí đã đạt qua đào tạo được điền sẵn. Sau khi nộp, nhà trường phê duyệt hoặc điều chỉnh. Kết quả để tham khảo khi lập kế hoạch đào tạo, không thay cho chứng nhận đào tạo.</InfoTip>
      {mine.status === 'submitted' ? <span className="pill good">Đã nộp</span> : live && <><button type="button" onClick={() => save(false)}>Lưu nháp</button> <button type="button" className="primary" onClick={() => save(true)}>Nộp</button></>}</HeadAction>
    {round ? <div className={'panel roundbanner' + (!live && mine.status !== 'submitted' ? ' late' : '')}>
      <b>{round.name}</b>
      <span>Từ {new Date(round.opens_on).toLocaleDateString('vi-VN')} đến {new Date(round.due_on).toLocaleDateString('vi-VN')}
        {mine.status === 'submitted' ? ' · đã nộp' : !live ? ` · ${roundWhy(round).toLowerCase()}, không nộp được nữa` : ''}</span>
      {round.note && <small className="sub">{round.note}</small>}
    </div> : <p className="sub">Chưa có đợt đánh giá nào trong năm học {year}.</p>}
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role={msg[1] ? 'alert' : 'status'}><b>{msg[0]}</b></p>}
    <section className="panel pdcard tlstack">
      <CriteriaForm comps={comps} trained={trained} self={{ criteria: mine.criteria ?? {}, levels: mine.levels ?? {} }} edit={locked ? undefined : 'self'} onChange={v => setMine({ ...mine, ...v })} />
      <label className="field"><span>Tự nhận xét, nhu cầu đào tạo</span>
        <textarea rows={3} disabled={locked} value={mine.comment ?? ''} onChange={e => setMine({ ...mine, comment: e.target.value })} /></label>
    </section>
  </div>
}
function TcManager({ teacherId }: TCP) {
  const comps = useCompetencies('teacher')
  const year = schoolYear()
  const [mgr, setMgr] = useState<TA | null | undefined>(undefined)
  const trained = useTrained(teacherId)
  useEffect(() => {
    if (!teacherId) return
    supabase.from('teacher_assessments').select('*').eq('teacher_id', teacherId).eq('school_year', year).eq('kind', 'manager').eq('status', 'submitted').order('submitted_at', { ascending: false }).limit(1)
      .then(({ data }) => setMgr(((data as TA[]) ?? [])[0] ?? null))
  }, [teacherId])
  if (!teacherId) return <p className="sub">Tài khoản chưa liên kết hồ sơ nhà giáo.</p>
  if (mgr === undefined) return <p className="sub">Đang tải…</p>
  return <div className="tcbody">{mgr ? <section className="panel pdcard tlstack">
    <CriteriaForm comps={comps} trained={trained} mgr={{ criteria: mgr.criteria ?? {}, levels: mgr.levels }} />
    {mgr.comment && <p><b>Nhận xét:</b> {mgr.comment}</p>}{mgr.plan && <p><b>Kế hoạch đào tạo:</b> {mgr.plan}</p>}
  </section> : <p className="sub">Nhà trường chưa phê duyệt năm học {year}.</p>}</div>
}
function TcEvidence({ teacherId }: TCP) {
  const comps = useCompetencies('teacher')
  if (!teacherId) return <p className="sub">Tài khoản chưa liên kết hồ sơ nhà giáo.</p>
  return <div className="tcbody pdgrid">
    <div className="tlstack">
      <section className="panel pdcard"><h4>Minh chứng</h4><Evidence teacherId={teacherId} /></section>
      <section className="panel pdcard"><h4>Mức đạt qua đào tạo</h4><TrainingLevels teacherId={teacherId} comps={comps} /></section>
      <section className="panel pdcard"><h4>Lịch sử đào tạo</h4><TrainingHistory teacherId={teacherId} comps={comps} /></section>
      <section className="panel pdcard"><h4>Tiến bộ qua các năm</h4><TrainingProgress teacherId={teacherId} comps={comps} /></section>
    </div>
    <div className="tlstack">
      <section className="panel pdcard"><h4>Chứng nhận đào tạo</h4><Suspense fallback={<p className="sub">Đang tải…</p>}><TeacherCertList teacherId={teacherId} /></Suspense></section>
      <section className="panel pdcard"><h4>Chương trình giáo dục đáp ứng</h4><EduProgramsMet teacherId={teacherId} comps={comps} /></section>
    </div>
  </div>
}

// Quản trị trường: Đánh giá năng lực GV (danh sách → trang riêng của từng người). Quản trị nền tảng / Sở: chỉ xem.
type TRow = { id: string; full_name: string; org_id: string; email?: string | null; subject?: string | null; grade?: number | null; organizations?: { name: string; parent_id?: string | null } | null }
export function SchoolTeacherAssessments({ orgId, readOnly, profile }: { orgId: string | null; readOnly?: boolean; profile?: boolean }) {
  const comps = useCompetencies('teacher')
  const year = schoolYear()
  const rounds = useRounds(year)
  const [teachers, setTeachers] = useState<TRow[]>([])
  const [list, setList] = useState<TA[]>([])
  // Lọc chọn nhiều: đơn vị quản lý, trường, nhà giáo, môn, tình trạng đánh giá
  const mf = useMultiFilters(), provOf = useProvinceOf()
  const [tq, setTq] = useState('')
  const [sel, setSel] = useState<string | null>(null)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [canEdit, setCanEdit] = useState(false)
  const [certs, setCerts] = useState<Map<string, number>>(new Map())
  const [card, setCard] = useState<string | null>(null)
  // Cây Tỉnh / Sở → Trường bên trái bảng Hồ sơ năng lực
  const [osel, setOsel] = useGroupSel('hs-nang-luc-org')
  // Quản trị hệ thống: GV của tất cả trường trong một danh sách, đánh giá thay trường
  const all = useAllMode()
  async function load() {
    const [t, a, adm, c] = await Promise.all([
      supabase.from('teachers').select('id, full_name, org_id, email, subject, grade, organizations(name, parent_id)').eq('status', 'active').order('full_name'),
      supabase.from('teacher_assessments').select('*').eq('school_year', year),
      supabase.rpc('is_admin'),
      profile ? supabase.from('certificates').select('teacher_id').eq('status', 'issued').is('revoked_at', null) : Promise.resolve({ data: [] }),
    ])
    const cm = new Map<string, number>(); for (const x of (c.data ?? []) as { teacher_id: string }[]) cm.set(x.teacher_id, (cm.get(x.teacher_id) ?? 0) + 1); setCerts(cm)
    const ts = ((t.data as any[]) ?? []).filter(x => !orgId || x.org_id === orgId) as TRow[]
    setTeachers(ts); setList((a.data as TA[]) ?? []); setCanEdit(!readOnly && (!!adm.data || !!all))
  }
  useEffect(() => { load() }, [orgId])
  const of = (id: string, k: 'self' | 'manager') => list.find(x => x.teacher_id === id && x.kind === k)
  function excel() {
    downloadXlsx(`danh-gia-nang-luc-gv-${year}`, [{ key: 'n', label: 'Nhà giáo', width: 26 }, { key: 'o', label: 'Trường', width: 28 }, ...comps.flatMap(c => [{ key: c.key + 's', label: c.name + ' (tự ĐG)', width: 14 }, { key: c.key + 'm', label: c.name + ' (trường)', width: 14 }]),
      { key: 'cm', label: 'Nhận xét của trường', width: 40 }, { key: 'pl', label: 'Kế hoạch đào tạo', width: 40 }],
      teachers.filter(t => fit(t)).map(t => { const s = of(t.id, 'self'), m = of(t.id, 'manager'); return [t.full_name, t.organizations?.name ?? '', ...comps.flatMap(c => [s?.levels[c.key] ?? '', m?.status === 'submitted' ? m.levels[c.key] ?? '' : '']), m?.comment ?? '', m?.plan ?? ''] }), 'Năng lực GV')
  }
  const cur = teachers.find(t => t.id === sel)
  if (cur) return <TeacherAssessDetail t={cur} year={year} comps={comps} self={of(cur.id, 'self')} mgr={of(cur.id, 'manager')} canEdit={canEdit} rounds={rounds ?? []}
    initialTab={profile ? 'profile' : 'assess'} back={profile ? 'Hồ sơ năng lực' : 'Đánh giá năng lực nhà giáo'} onBack={() => setSel(null)} onChanged={load} />
  const stOf = (t: TRow) => { const s = of(t.id, 'self'), m = of(t.id, 'manager')
    return m?.status === 'submitted' ? 'mgr' : s?.status === 'submitted' ? 'self' : s || m ? 'draft' : 'none' }
  // Mỗi bộ lọc chỉ gợi ý giá trị khớp với các bộ lọc khác (bỏ qua chính nó)
  const fit = (t: TRow, skip?: string) => (skip === 'unit' || mf.has('unit', provOf(t.org_id)?.id)) && (skip === 'school' || mf.has('school', t.org_id))
    && (skip === 'teacher' || mf.has('teacher', t.id)) && (skip === 'subj' || mf.has('subj', t.subject)) && (skip === 'st' || mf.has('st', stOf(t)))
  const filterDefs: FilterDef[] = [
    { key: 'unit', label: 'Tỉnh / Sở', placeholder: 'Tất cả Tỉnh / Sở', options: opts(teachers.filter(t => fit(t, 'unit')).map(t => { const p = provOf(t.org_id); return [p?.id, p?.name] })), hidden: !!orgId },
    { key: 'school', label: 'Trường', placeholder: 'Tất cả trường', options: opts(teachers.filter(t => fit(t, 'school')).map(t => [t.org_id, t.organizations?.name])), hidden: !!orgId },
    { key: 'teacher', label: 'Nhà giáo', placeholder: 'Tất cả nhà giáo', hidden: true, options: opts(teachers.filter(t => fit(t, 'teacher')).map(t => [t.id, orgId ? t.full_name : `${t.full_name} · ${t.organizations?.name ?? ''}`])) },
    { key: 'subj', label: 'Môn', placeholder: 'Tất cả môn', hidden: true, options: opts(teachers.filter(t => fit(t, 'subj')).map(t => [t.subject, t.subject])) },
    { key: 'st', label: 'Tình trạng đánh giá', placeholder: 'Tất cả tình trạng', hidden: true, options: [['mgr', 'Đã phê duyệt'], ['self', 'Chờ phê duyệt'], ['draft', 'Đang làm nháp'], ['none', 'Chưa đánh giá']] },
  ]
  const tql = normText(tq.trim()).toLowerCase()
  const matched0 = teachers.filter(t => fit(t) && (!tql || normText([t.full_name, t.email, t.organizations?.name, t.subject].join(' ')).toLowerCase().includes(tql)))
  // Cây Tỉnh / Sở → Trường (chỉ khi xem nhiều trường): đếm theo các bộ lọc khác, bấm để lọc tiếp
  const useTree = profile && !orgId
  const onodes = useTree ? groupNodes(matched0, t => [provOf(t.org_id)?.id ?? '', t.org_id], { none: 'Khác',
    // 22/12: cây hẹp, bỏ chữ "Tỉnh / Thành phố", "Trường" ở đầu tên (tiêu đề cây đã ghi)
    label1: k => (provOf(matched0.find(t => provOf(t.org_id)?.id === k)?.org_id ?? '')?.name ?? k).replace(/^(Tỉnh|Thành phố)\s+/, ''),
    label2: k => (matched0.find(t => t.org_id === k)?.organizations?.name ?? '…').replace(/^Trường\s+/, ''), sort2: k => matched0.find(t => t.org_id === k)?.organizations?.name ?? k }) : []
  const ocur = osel === 'all' || onodes.some(n => 'a:' + n.key === osel || n.kids?.some(c => `b:${n.key}|${c.key}` === osel)) ? osel : 'all'
  const matched = useTree ? matched0.filter(t => inGroup(ocur, provOf(t.org_id)?.id ?? '', t.org_id)) : matched0
  // Thẻ tổng số: tính trên nhà giáo khớp bộ lọc; bấm thẻ để lọc thêm danh sách, bấm lại để bỏ
  const lvOf = (t: TRow) => { const s = of(t.id, 'self'), m = of(t.id, 'manager'); return m?.status === 'submitted' ? m.levels : s?.status === 'submitted' ? s.levels : null }
  const REQ = 2
  const meets = (t: TRow) => { const lv = lvOf(t); return !!lv && comps.length > 0 && comps.every(c => (lv[c.key] ?? 0) >= REQ) }
  const sub = (t: TRow, k: 'self' | 'manager') => of(t.id, k)?.status === 'submitted'
  const cardFit: Record<string, (t: TRow) => boolean> = {
    assessed: t => !!lvOf(t), cert: t => (certs.get(t.id) ?? 0) > 0, meets,
    self: t => sub(t, 'self'), mgr: t => sub(t, 'manager'), wait: t => sub(t, 'self') && !sub(t, 'manager'),
  }
  const shownAll = card && cardFit[card] ? matched.filter(cardFit[card]) : matched
  const CAP = 2000   // 22/12: bảng vẽ hết tới 2000 dòng; nhiều hơn thì lọc để thu hẹp
  const shownT = shownAll.slice(0, CAP)
  const nOf = (k: string) => matched.filter(cardFit[k]).length
  const ids = new Set(matched.map(t => t.id))
  const cards = profile ? <StatCards active={card} onPick={setCard} items={[
    { icon: 'users', value: matched.length, label: 'Nhà giáo', sub: matched.length < teachers.length ? `Trong ${teachers.length} nhà giáo` : `Năm học ${year}` },
    { k: 'assessed', icon: 'clipboard', tone: nOf('assessed') ? 'good' : '', value: nOf('assessed'), label: 'Đã có đánh giá', sub: `${matched.length - nOf('assessed')} chưa có` },
    { k: 'cert', icon: 'award', value: nOf('cert'), label: 'Có chứng nhận', sub: `${matched.reduce((n, t) => n + (certs.get(t.id) ?? 0), 0)} chứng nhận đào tạo` },
    { k: 'meets', icon: 'target', tone: nOf('meets') ? 'good' : '', value: nOf('meets'), label: 'Đạt tất cả năng lực', sub: 'Theo kết quả đánh giá năm học' },
    { k: 'wait', icon: 'hourglass', tone: nOf('wait') ? 'warn' : 'good', value: nOf('wait'), label: 'Chờ phê duyệt', sub: 'Đã tự đánh giá, nhà trường chưa phê duyệt' },
  ]} /> : <StatCards active={card} onPick={setCard} items={[
    { icon: 'layers', value: list.filter(a => ids.has(a.teacher_id)).length, label: 'Số bản đánh giá', sub: `Năm học ${year} · ${matched.length} nhà giáo` },
    { k: 'self', icon: 'user', value: nOf('self'), label: 'Tự đánh giá', sub: 'Nhà giáo đã nộp' },
    { k: 'mgr', icon: 'school', tone: nOf('mgr') ? 'good' : '', value: nOf('mgr'), label: 'Đã phê duyệt', sub: 'Nhà trường đã phê duyệt' },
    { k: 'wait', icon: 'hourglass', tone: nOf('wait') ? 'warn' : 'good', value: nOf('wait'), label: 'Chờ phê duyệt', sub: 'Đã tự đánh giá, nhà trường chưa phê duyệt' },
  ]} />
  // Bộ lọc bên trái, Xuất Excel bên phải trên cùng một hàng (bỏ dòng tiêu đề mô tả)
  const filterBar = <div className="bar" style={{ margin: 0, alignItems: 'flex-start' }}>
    <div className="tools" style={{ flexWrap: 'wrap', flex: 1 }}><input style={{ width: 220 }} placeholder="Tìm tên, email, trường, môn…" value={tq} onChange={e => setTq(e.target.value)} aria-label="Tìm nhà giáo" /><MultiFilters defs={filterDefs} f={mf} count={`${shownAll.length}/${teachers.length} GV${shownAll.length > CAP ? ` · hiện ${CAP} đầu` : ''}`} />
      <button type="button" style={{ marginLeft: 'auto' }} onClick={excel} disabled={!teachers.length}>Xuất Excel</button></div>
  </div>
  // 249: tick nhiều giáo viên đã nộp tự đánh giá → Phê duyệt theo kết quả tự đánh giá một lần
  const canBulk = canEdit && !!orgId
  async function approveMany(rs: TRow[], clear: () => void) {
    const ok = rs.filter(t => sub(t, 'self') && !sub(t, 'manager'))
    if (!ok.length) return setMsg(['Chọn giáo viên đã nộp tự đánh giá và chưa được phê duyệt.', true])
    if (!confirm(`Phê duyệt kết quả của ${ok.length} giáo viên theo bản tự đánh giá?`)) return
    let n = 0; const bad: string[] = []
    for (const t of ok) {
      const s = of(t.id, 'self')!, m = of(t.id, 'manager')
      const { data } = await supabase.rpc('teacher_criteria_trained', { p_teacher: t.id })
      const criteria = { ...(s.criteria ?? {}) }; for (const r of (data ?? []) as { code: string }[]) if (!(r.code in criteria)) criteria[r.code] = true
      const row = { org_id: t.org_id, teacher_id: t.id, school_year: year, kind: 'manager', round_id: s.round_id ?? null, levels: s.levels ?? {}, criteria, comment: m?.comment ?? null, plan: m?.plan ?? null, status: 'submitted' }
      const { error } = m ? await supabase.from('teacher_assessments').update(row).eq('id', m.id) : await supabase.from('teacher_assessments').insert(row)
      if (error) bad.push(`${t.full_name}: ${error.message}`); else n++
    }
    setMsg([bad.length ? `Đã phê duyệt ${n} giáo viên. Chưa phê duyệt được: ${bad.join('; ')}` : `Đã phê duyệt ${n} giáo viên.`, bad.length > 0]); clear(); await load()
  }
  // Hồ sơ năng lực: bảng dạng mới (phân hệ 2) — bấm dòng mở hồ sơ, bộ lọc nhiều lựa chọn của trang nằm trên thanh công cụ bảng
  if (profile) return <>{cards}{msg && <p className={msg[1] ? 'msg' : 'sub'}><b>{msg[0]}</b></p>}
    <DataTable id="hs-nang-luc" noun="nhà giáo" rows={shownT} rowKey={t => t.id} onRow={t => { setMsg(null); setSel(t.id) }} className={canBulk ? 'ttpick' : undefined}
      bulk={canBulk ? (rs, clear) => <button type="button" className="primary" onClick={() => approveMany(rs, clear)}>Phê duyệt theo kết quả tự đánh giá</button> : undefined}
      aside={useTree && matched0.length ? <GroupTree nodes={onodes} total={matched0.length} sel={ocur} onSel={setOsel} label="Tỉnh, thành phố › Trường" /> : undefined}
      left={<><input style={{ width: 240 }} placeholder="Tìm tên, email, trường, môn…" value={tq} onChange={e => setTq(e.target.value)} aria-label="Tìm nhà giáo" />
        <MultiFilters defs={filterDefs} f={mf} count={`${shownAll.length}/${teachers.length} GV${shownAll.length > CAP ? ` · hiện ${CAP} đầu` : ''}`} /></>}
      right={<button type="button" onClick={excel} disabled={!teachers.length}>Xuất Excel</button>}
      empty={<small className="sub">{teachers.length ? 'Không có nhà giáo nào khớp.' : 'Chưa có nhà giáo.'}</small>}
      cols={[
        { key: 'name', label: 'Nhà giáo', fixed: true, text: t => t.full_name,
          cell: t => <><button title={t.email ?? undefined} type="button" className="namelink" onClick={() => { setMsg(null); setSel(t.id) }}>{t.full_name}</button>{canEdit && sub(t, 'self') && !sub(t, 'manager') && <> <span className="plbadge warn">Chờ phê duyệt</span></>}</> },
        // 22/12: mỗi dòng một hàng, email thành cột riêng (ẩn sẵn, bật ở Cột)
        { key: 'email', label: 'Email', off: true, text: (t: TRow) => t.email ?? '', cell: (t: TRow) => t.email || '—' },
        ...(!orgId ? [{ key: 'org', label: 'Trường', text: (t: TRow) => t.organizations?.name ?? '', cell: (t: TRow) => t.organizations?.name ?? '—' }] : []),
        { key: 'subj', label: 'Môn', text: t => t.subject ?? '', cell: t => t.subject || '—' },
        { key: 'grade', label: 'Khối', text: t => t.grade ? String(t.grade) : '', cell: t => t.grade || '—' },
        // 249: kết quả Đạt / Chưa đạt theo năng lực (tính từ tiêu chí); ưu tiên bản nhà trường đã phê duyệt
        { key: 'lv', label: `Kết quả (${year})`, text: t => { const lv = lvOf(t); return lv ? String(passCount(comps, lv).pass) : '' }, cell: t => { const m = of(t.id, 'manager'); const lv = lvOf(t)
          if (!lv) return <span className="sub">Chưa đánh giá</span>; const x = passCount(comps, lv)
          return <>{x.pass}/{x.n} năng lực Đạt <small className="sub">{m?.status === 'submitted' ? '· đã phê duyệt' : '· tự đánh giá'}</small></> } },
        ...comps.map(c => ({ key: 'c-' + c.key, label: c.name, cell: (t: TRow) => <PassChip v={lvOf(t)?.[c.key] ?? null} /> })),
        { key: 'cert', label: 'Chứng nhận', text: t => String(certs.get(t.id) ?? 0), cell: t => certs.get(t.id) ?? <small className="sub">0</small> },
      ]} />
  </>
  return (
    <>
      {cards}
      {msg && <p className={msg[1] ? 'msg' : 'sub'}><b>{msg[0]}</b></p>}
      <section className="panel" style={{ display: 'grid', gap: 12, marginTop: 14 }}>
        {filterBar}
        <div className="wrap"><table className="libtable">
          <thead><tr><th>Nhà giáo</th>{!orgId && <th>Trường</th>}<th>Tự đánh giá</th><th>Trường đánh giá</th>{comps.map(c => <th key={c.key} title={c.description ?? ''}>{c.name}</th>)}<th /></tr></thead>
          <tbody>{shownT.map(t => { const s = of(t.id, 'self'), m = of(t.id, 'manager'); const lv = m?.status === 'submitted' ? m.levels : s?.levels ?? {}
            const todo = canEdit && s?.status === 'submitted' && m?.status !== 'submitted'
            return (
            <tr key={t.id}><td><button type="button" className="namelink" onClick={() => { setMsg(null); setSel(t.id) }}>{t.full_name}</button></td>{!orgId && <td>{t.organizations?.name ?? '—'}</td>}
              <td>{s ? (s.status === 'submitted' ? <><LevelChip v={avgLv(s.levels)} /> <small>đã nộp</small></> : <small>nháp</small>) : <small className="sub">chưa</small>}</td>
              <td>{m?.status === 'submitted' ? <LevelChip v={avgLv(m.levels)} /> : m ? <small>nháp</small> : <small className="sub">chưa</small>}</td>
              {comps.map(c => <td key={c.key}><LevelChip v={lv[c.key] ?? null} comp={c} /></td>)}
              <td><button type="button" data-rowopen className={todo ? 'primary' : ''} onClick={() => { setMsg(null); setSel(t.id) }}>{todo ? 'Đánh giá' : 'Xem'}</button></td></tr>) })}
            {!shownT.length && <tr><td colSpan={comps.length + 5}>{teachers.length ? 'Không có nhà giáo nào khớp.' : 'Chưa có nhà giáo.'}</td></tr>}</tbody>
        </table></div>
        <p className="sub covhint" style={{ margin: 0 }}>Cột năng lực hiện mức trường đánh giá (nếu đã có), nếu chưa thì hiện mức GV tự đánh giá. Bấm tên nhà giáo để xem và đánh giá.</p>
      </section>
    </>
  )
}

const TA_ST = (a: TA | undefined, mgr?: boolean): [string, string] => !a ? [mgr ? 'Chờ phê duyệt' : 'Chưa nộp', 'off'] : a.status === 'submitted' ? [mgr ? 'Đã phê duyệt' : 'Đã nộp', 'good'] : ['Nháp', 'warn']
const StChip = ({ v }: { v: [string, string] }) => <span className={`plbadge ${v[1] === 'good' ? 'ok' : v[1] === 'warn' ? 'warn' : 'mute'}`}>{v[0]}</span>

/** Trang riêng của một nhà giáo: xem đánh giá; bấm "Đánh giá" / "Sửa đánh giá" để chỉnh (giống các trang phân hệ 2). */
type DTab = 'profile' | 'assess' | 'evidence' | 'training'
function TeacherAssessDetail({ t, year, comps, self, mgr, canEdit: canEdit0, rounds, initialTab = 'assess', back, onBack, onChanged }: { t: TRow; year: string; comps: Comp[]; self?: TA; mgr?: TA; canEdit: boolean
  rounds: OpenRound[]; initialTab?: DTab; back: string; onBack: () => void; onChanged: () => Promise<void> }) {
  // 244: bản đánh giá theo đợt; đợt đóng / quá hạn thì chỉ xem
  const rid = mgr?.round_id ?? self?.round_id
  const round = (rid && rounds.find(r => r.id === rid)) || pickRound(rounds)
  const canEdit = canEdit0 && roundLive(round)
  const [tab, setTab] = useState<DTab>(initialTab)
  const [form, setForm] = useState<Partial<TA> | null>(null)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [hk, setHk] = useState(0)
  const trained = useTrained(t.id)
  const { of } = useCompCodes()
  const side = (a?: TA): Side | null => a ? { criteria: a.criteria ?? {}, levels: a.levels ?? {} } : null
  // 249: bản nhà trường điền sẵn theo bản tự đánh giá (+ tiêu chí đạt qua đào tạo); chỉ sửa chỗ khác
  const startEdit = () => { setMsg(null); setTab('assess'); const f = prefill(side(mgr), trained, side(self))
    setForm(mgr ? { ...mgr, ...f } : { ...f, comment: '', plan: '', status: 'draft' }) }
  async function save(submit: boolean, src?: Partial<TA>) {
    const fm = src ?? form
    if (!fm) return
    const miss = critMissing(comps, fm.criteria ?? {}, fm.levels ?? {}, of)
    if (submit && miss) return setMsg([`Còn ${miss} tiêu chí chưa chấm Đạt / Chưa đạt.`, true])
    if (!round) return setMsg([roundWhy(round), true])
    const row = { org_id: t.org_id, teacher_id: t.id, school_year: year, kind: 'manager', round_id: round.id, levels: fm.levels ?? {}, criteria: fm.criteria ?? {}, comment: fm.comment?.trim() || null, plan: fm.plan?.trim() || null, status: submit ? 'submitted' : 'draft' }
    const { error } = mgr ? await supabase.from('teacher_assessments').update(row).eq('id', mgr.id) : await supabase.from('teacher_assessments').insert(row)
    if (error) return setMsg([/row-level/i.test(error.message) ? 'Chỉ Ban giám hiệu / quản trị của trường phê duyệt được.' : error.message, true])
    setForm(null); setMsg([submit ? 'Đã phê duyệt.' : 'Đã lưu nháp.', false]); setHk(k => k + 1); await onChanged()
  }
  /** Phê duyệt theo kết quả tự đánh giá: một lần bấm */
  async function approveSelf() {
    if (!self || !confirm(`Phê duyệt kết quả của ${t.full_name} theo bản tự đánh giá?`)) return
    await save(true, { ...prefill(null, trained, side(self)), comment: mgr?.comment ?? '', plan: mgr?.plan ?? '' })
  }
  async function reopen() {
    if (!self || !confirm('Mở lại bản tự đánh giá để nhà giáo sửa?')) return
    const { error } = await supabase.from('teacher_assessments').update({ status: 'draft' }).eq('id', self.id)
    if (error) return setMsg([error.message, true]); setMsg(['Đã mở lại để nhà giáo sửa bản tự đánh giá.', false]); await onChanged()
  }
  const editing = !!form
  const res = (a?: TA) => { if (a?.status !== 'submitted') return null; const r = passCount(comps, a.levels); return `${r.pass}/${r.n} năng lực Đạt` }
  return <ElView back={back} onBack={onBack} title={t.full_name}
    sub={<>{t.organizations?.name ?? '—'} · {round ? round.name : `năm học ${year}`}{canEdit0 && round && !roundLive(round) ? ` (${roundWhy(round).toLowerCase()})` : ''} · tự đánh giá <StChip v={TA_ST(self)} /> · nhà trường <StChip v={TA_ST(mgr, true)} /></>}
    actions={canEdit && (editing ? <><button type="button" onClick={() => { setForm(null); setMsg(null) }}>Huỷ</button> <button type="button" onClick={() => save(false)}>Lưu nháp</button> <button type="button" className="primary" onClick={() => save(true)}>Phê duyệt</button></>
      : <>{self?.status === 'submitted' && <button type="button" onClick={reopen}>Mở lại cho giáo viên sửa</button>}
        {self?.status === 'submitted' && mgr?.status !== 'submitted' && <button type="button" onClick={approveSelf}>Phê duyệt theo kết quả tự đánh giá</button>}
        <button type="button" className="primary" onClick={startEdit}>{mgr ? 'Điều chỉnh' : 'Nhà trường đánh giá'}</button></>)}>
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    <div className="segmented" style={{ marginBottom: 12 }}>
      {([['profile', 'Hồ sơ năng lực'], ['assess', 'Đánh giá năm học'], ['evidence', 'Minh chứng'], ['training', 'Đào tạo & tiến bộ']] as const).map(([k, l]) =>
        <button key={k} type="button" className={tab === k ? 'on' : ''} disabled={editing && k !== 'assess'} onClick={() => setTab(k)}>{l}</button>)}
    </div>
    {tab === 'assess' && <>
      <section className="panel" style={{ display: 'grid', gap: 12 }}>
        <div className="bar" style={{ margin: 0 }}><h3 style={{ margin: 0 }}>Phiếu đánh giá</h3>
          {res(mgr) ? <span>Kết quả phê duyệt: <b>{res(mgr)}</b></span> : res(self) && <span>Kết quả tự đánh giá: <b>{res(self)}</b></span>}</div>
        <CriteriaForm comps={comps} trained={trained} self={side(self)} mgr={editing ? { criteria: form!.criteria ?? {}, levels: form!.levels ?? {} } : side(mgr)}
          edit={editing ? 'mgr' : undefined} onChange={v => setForm({ ...form!, ...v })} />
        {editing ? <div className="formgrid">
          <label className="field"><span>Nhận xét của nhà trường</span><textarea rows={3} value={form!.comment ?? ''} onChange={e => setForm({ ...form!, comment: e.target.value })} /></label>
          <label className="field"><span>Kế hoạch đào tạo</span><textarea rows={3} value={form!.plan ?? ''} onChange={e => setForm({ ...form!, plan: e.target.value })} placeholder="VD: tham gia khoá Thiết kế bài học STEM HK2; dự giờ tiết mẫu…" /></label>
        </div> : <dl className="tpkv"><dt>Giáo viên tự nhận xét</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{self?.comment || '—'}</dd>
          <dt>Nhận xét của nhà trường</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{mgr?.comment || '—'}</dd><dt>Kế hoạch đào tạo</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{mgr?.plan || '—'}</dd></dl>}
      </section>
      <AssessHistory ids={[self?.id, mgr?.id].filter(Boolean) as string[]} comps={comps} k={hk} />
    </>}
    {tab === 'profile' && <TeacherProfile t={t} year={year} comps={comps} self={self} mgr={mgr} />}
    {tab === 'evidence' && <section className="panel"><h3 style={{ marginTop: 0 }}>Minh chứng</h3><Evidence teacherId={t.id} /></section>}
    {tab === 'training' && <div style={{ display: 'grid', gap: 14 }}>
      <section className="panel"><h3 style={{ marginTop: 0 }}>Chứng nhận đào tạo</h3><Suspense fallback={<p className="sub">Đang tải…</p>}><TeacherCertList teacherId={t.id} /></Suspense></section>
      <section className="panel"><h3 style={{ marginTop: 0 }}>Mức đạt qua đào tạo</h3><TrainingLevels teacherId={t.id} comps={comps} /></section>
      <section className="panel"><h3 style={{ marginTop: 0 }}>Chương trình giáo dục đáp ứng</h3><EduProgramsMet teacherId={t.id} comps={comps} /></section>
      <section className="panel"><h3 style={{ marginTop: 0 }}>Lịch sử đào tạo</h3><TrainingHistory teacherId={t.id} comps={comps} name={t.full_name} /></section>
      <section className="panel"><h3 style={{ marginTop: 0 }}>Tiến bộ qua các năm</h3><TrainingProgress teacherId={t.id} comps={comps} /></section>
    </div>}
  </ElView>
}

// 244: lịch sử thay đổi của bản tự đánh giá và bản trường xác nhận
type ALog = { id: number; assessment_id: string; kind: 'self' | 'manager'; levels: Record<string, number>; status: string; comment: string | null; changed_at: string; profiles: { full_name: string | null } | null }
function AssessHistory({ ids, comps, k }: { ids: string[]; comps: Comp[]; k: number }) {
  const [rows, setRows] = useState<ALog[] | null>(null)
  useEffect(() => {
    if (!ids.length) { setRows([]); return }
    supabase.from('teacher_assessment_log').select('id, assessment_id, kind, levels, status, comment, changed_at, profiles:changed_by(full_name)').in('assessment_id', ids).order('changed_at', { ascending: false })
      .then(({ data }) => setRows((data as unknown as ALog[]) ?? []))
  }, [ids.join(), k])   // eslint-disable-line react-hooks/exhaustive-deps
  return <section className="panel" style={{ display: 'grid', gap: 12, marginTop: 14 }}>
    <h3 style={{ margin: 0 }}>Lịch sử thay đổi</h3>
    {!rows ? <p className="sub">Đang tải…</p> : <DataTable id="assess-log" simple fitCols noTools className="ttwrap" rows={rows} rowKey={r => String(r.id)} noun="lần lưu"
      empty="Chưa có lần lưu nào." cols={[
        { key: 'at', label: 'Lúc', text: r => r.changed_at, cell: r => new Date(r.changed_at).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) },
        { key: 'who', label: 'Người lưu', text: r => r.profiles?.full_name ?? '', cell: r => r.profiles?.full_name ?? '—' },
        { key: 'k', label: 'Bản', text: r => r.kind === 'self' ? 'Tự đánh giá' : 'Nhà trường', cell: r => r.kind === 'self' ? 'Tự đánh giá' : 'Nhà trường' },
        { key: 'st', label: 'Trạng thái', text: r => r.status, cell: r => r.status === 'submitted' ? (r.kind === 'self' ? 'Đã nộp' : 'Đã phê duyệt') : 'Nháp' },
        { key: 'res', label: 'Kết quả', cell: r => { const x = passCount(comps, r.levels); return x.any ? `${x.pass}/${x.n} năng lực Đạt` : '—' } },
        ...comps.map(c => ({ key: 'c-' + c.key, label: c.name, cell: (r: ALog) => <PassChip v={r.levels[c.key] ?? null} /> })),
      ]} />}
  </section>
}

// ===== Hồ sơ năng lực nhà giáo: thông tin, năng lực hiện tại, chứng nhận, chương trình giáo dục đáp ứng =====
type Cert = { id: string; code: string; issued_on: string | null; expires_on: string | null; status: string; revoked_at: string | null; hours: number | null; program_titles: string[] | null; grade: string | null }
function TeacherProfile({ t, year, comps, self, mgr }: { t: TRow; year: string; comps: Comp[]; self?: TA; mgr?: TA }) {
  const [certs, setCerts] = useState<Cert[] | null>(null)
  const [tl, setTl] = useState<TLv[]>([])
  useEffect(() => {
    supabase.from('certificates').select('id, code, issued_on, expires_on, status, revoked_at, hours, program_titles, grade').eq('teacher_id', t.id).order('issued_on', { ascending: false })
      .then(({ data }) => setCerts((data as Cert[]) ?? []))
    supabase.rpc('teacher_training_levels', { p_teacher: t.id }).then(({ data }) => setTl((data as TLv[]) ?? []))
  }, [t.id])
  const sub = (a?: TA) => a?.status === 'submitted' ? a.levels : {}
  const today = new Date().toISOString().slice(0, 10)
  const certSt = (c: Cert): [string, string] => c.revoked_at || c.status === 'revoked' ? ['Đã thu hồi', 'bad'] : c.expires_on && c.expires_on < today ? ['Hết hiệu lực', 'mute'] : ['Còn hiệu lực', 'ok']
  return <div style={{ display: 'grid', gap: 14 }}>
    <section className="panel">
      <h3 style={{ marginTop: 0 }}>Thông tin nhà giáo</h3>
      <dl className="tpkv">
        <dt>Họ tên</dt><dd>{t.full_name}</dd>
        <dt>Trường</dt><dd>{t.organizations?.name ?? '—'}</dd>
        <dt>Môn · khối</dt><dd>{[t.subject, t.grade && `khối ${t.grade}`].filter(Boolean).join(' · ') || '—'}</dd>
        <dt>Email</dt><dd>{t.email || '—'}</dd>
        <dt>Chứng nhận còn hiệu lực</dt><dd>{certs ? certs.filter(c => certSt(c)[1] === 'ok').length : '…'}</dd>
      </dl>
    </section>
    <section className="panel">
      <h3 style={{ marginTop: 0 }}>Năng lực <small className="sub">· năm học {year}</small></h3>
      <div className="wrap"><table className="libtable">
        <thead><tr><th>Năng lực</th><th>Tự đánh giá</th><th>Trường đánh giá</th><th>Đạt qua đào tạo</th></tr></thead>
        <tbody>{comps.map(c => { const tr = tl.filter(x => x.competency === c.key).sort((a, b) => b.level - a.level)[0]
          return <tr key={c.key}><td><b>{c.name}</b>{c.description && <><br /><small className="sub">{c.description}</small></>}</td>
            <td><LevelChip v={sub(self)[c.key] ?? null} comp={c} /></td><td><LevelChip v={sub(mgr)[c.key] ?? null} comp={c} /></td>
            <td>{tr ? <><LevelChip v={tr.level} comp={c} /> <small className="sub">{tr.program}</small></> : <small className="sub">—</small>}</td></tr> })}</tbody>
      </table></div>
      {mgr?.status === 'submitted' && (mgr.comment || mgr.plan) && <dl className="tpkv" style={{ marginTop: 10 }}>
        {mgr.comment && <><dt>Nhận xét của trường</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{mgr.comment}</dd></>}
        {mgr.plan && <><dt>Kế hoạch đào tạo</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{mgr.plan}</dd></>}</dl>}
    </section>
    <section className="panel">
      <h3 style={{ marginTop: 0 }}>Chứng nhận đào tạo</h3>
      {/* Cùng bảng với tab Đào tạo & tiến bộ: lấy tên kế hoạch, chương trình, số giờ theo kế hoạch đào tạo */}
      <Suspense fallback={<p className="sub">Đang tải…</p>}><TeacherCertList teacherId={t.id} /></Suspense>
    </section>
    <section className="panel"><h3 style={{ marginTop: 0 }}>Chương trình giáo dục đáp ứng</h3><EduProgramsMet teacherId={t.id} comps={comps} /></section>
  </div>
}
