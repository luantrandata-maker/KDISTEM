import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { myOrgId } from '../lib/org'
import { type Year, sameSchoolYear } from '../lib/year'
import { SubjectStrict, useSubjectGroups } from '../components/Pickers'
import { MultiSelect } from '../components/MultiSelect'
import { ONLY_PH1 } from '../lib/nav'
import { currentYear } from '../lib/schoolPackages'
import { trackName, useStemTracks } from '../lib/stemTracks'

type Teacher = { id: string; full_name: string; subject: string | null }
type Cls = { id: string; name: string; year_id: string | null; grade: number | null }
type Assign = { id: string; year_id: string | null; subject: string; teacher_id: string; class_id: string; classes: { name: string } | null }
const COLORS = [['#fff1e0', '#b45309'], ['#e6f1fd', '#1c63bb'], ['#e3f5ea', '#23824f'], ['#f1e8fb', '#7a3fc4'], ['#fde8ea', '#c0324a'], ['#e3f4f8', '#0f7490']]
const colorOf = (s: string) => COLORS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length]

// Chỉ đọc giáo viên, lớp, phân công của trường đang mở (15/12): tài khoản KDI "Xem như" trường có quyền đọc mọi trường nên phải lọc theo orgId
export default function Assignments({ year, years = [], orgId }: { year?: Year | null; years?: Year[]; orgId?: string | null }) {
  const [teachers, setTeachers] = useState<Teacher[]>([])
  const [classes, setClasses] = useState<Cls[]>([])
  const [rows, setRows] = useState<Assign[]>([])
  const [form, setForm] = useState<{ teacher_id: string; class_id: string; subject: string } | null>(null)
  const [err, setErr] = useState('')
  const [fSubject, setFSubject] = useState<string[]>([]); const [fClass, setFClass] = useState('')

  // Môn dạy chọn trong Danh mục môn học (không gõ tay) để tên môn thống nhất; môn cũ gõ tay vẫn hiện, ghi "ngoài danh mục".
  const { names: catalog } = useSubjectGroups()
  const inCat = (s?: string | null) => (s && catalog.includes(s) ? s : '')
  // Site xem thử chỉ phân hệ 1 (chốt 15/12): phân phối chương trình không có môn, nên phân công chọn Loại chương trình
  // (các loại trong gói của trường ở khối của lớp), lưu mã loại vào cột subject. Giáo viên chỉ thấy, chỉ ghi nhận Đã dạy
  // chủ đề thuộc loại được giao (lib/myTracks.ts: Lịch dạy STEM, Tổng quan giáo viên, Học liệu).
  useStemTracks()
  const [tracksOf, setTracksOf] = useState<Map<number, string[]>>(new Map())
  const label = (s: string) => (ONLY_PH1 ? trackName(s) : s)
  const firstTrack = (classId: string) => tracksOf.get(classes.find(c => c.id === classId)?.grade ?? -1)?.[0] ?? ''
  const pick = (teacherId: string, classId: string) => (ONLY_PH1 ? firstTrack(classId) : inCat(teachers.find(t => t.id === teacherId)?.subject))

  const [onlyMissing, setOnlyMissing] = useState(false)
  async function load() {
    const org = orgId ?? await myOrgId()
    const [t, c, a] = await Promise.all([
      supabase.from('teachers').select('id, full_name, subject').eq('org_id', org).order('full_name'),
      supabase.from('classes').select('id, name, year_id, grade').eq('org_id', org).order('name'),
      supabase.from('teaching_assignments').select('id, year_id, subject, teacher_id, class_id, classes(name)').eq('org_id', org),
    ])
    setTeachers((t.data as Teacher[]) ?? []); setClasses(((c.data as Cls[]) ?? []).filter(x => sameSchoolYear(years, x.year_id, year ?? null)))
    setRows(((a.data as unknown as Assign[]) ?? []).filter(x => sameSchoolYear(years, x.year_id, year ?? null)))
    if (ONLY_PH1) {
      const { data: ts } = await supabase.rpc('school_package_topic_list', { p_org: org, p_year: year?.name ?? currentYear() })
      const m = new Map<number, string[]>()
      for (const x of (ts ?? []) as { grade: number; track_code: string }[]) { const l = m.get(x.grade) ?? []; if (!l.includes(x.track_code)) l.push(x.track_code); m.set(x.grade, l) }
      setTracksOf(m)
    }
  }
  useEffect(() => { load() }, [orgId])

  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (!form) return
    const { error } = await supabase.from('teaching_assignments').insert({
      org_id: await myOrgId(), year_id: year?.id ?? null, ...form,
    })
    if (error) return setErr(error.message.includes('duplicate') ? 'Phân công này đã tồn tại.' : error.message)
    setForm(null); setErr(''); load()
  }
  async function remove(id: string) {
    await supabase.from('teaching_assignments').delete().eq('id', id)
    load()
  }

  const fRows = rows.filter(r => (!fSubject.length || fSubject.includes(r.subject)) && (!fClass || r.class_id === fClass))
  const subjects = [...new Set(rows.map(r => r.subject))]
  const byTeacher = (id: string) => fRows.filter(r => r.teacher_id === id)
  const missing = teachers.filter(t => rows.filter(r => r.teacher_id === t.id).length === 0)
  // Không lọc: hiện mọi giáo viên (cả người chưa phân công); có lọc Môn / Lớp: chỉ người có phân công khớp
  const visible = onlyMissing ? missing : teachers.filter(t => (!fSubject.length && !fClass) || byTeacher(t.id).length > 0)

  return (
    <>
      <div className="bar">
        <div className="tools"><MultiSelect value={fSubject} onChange={setFSubject} options={subjects.map(x => [x, label(x)])} placeholder={ONLY_PH1 ? 'Loại chương trình' : 'Môn'} ariaLabel={ONLY_PH1 ? 'Loại chương trình' : 'Môn'} /><select value={fClass} onChange={e => setFClass(e.target.value)} aria-label="Lớp"><option value="">Tất cả lớp</option>{classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <button className="primary" onClick={() => setForm({ teacher_id: teachers[0]?.id ?? '', class_id: classes[0]?.id ?? '', subject: pick(teachers[0]?.id ?? '', classes[0]?.id ?? '') })}>Thêm phân công</button>
      </div>
      {missing.length > 0 && (
        <div className="panel warnbox">{missing.length} giáo viên chưa được phân công <button type="button" className="linkbtn" onClick={() => setOnlyMissing(!onlyMissing)}>{onlyMissing ? 'Xem tất cả giáo viên' : 'Xem danh sách ›'}</button></div>
      )}
      {form && (
        <form className="panel formgrid" onSubmit={add}>
          <select value={form.teacher_id} onChange={e => setForm({ ...form, teacher_id: e.target.value, subject: ONLY_PH1 ? form.subject : pick(e.target.value, form.class_id) })}>
            {teachers.map(t => <option key={t.id} value={t.id}>{t.full_name}</option>)}
          </select>
          <select value={form.class_id} onChange={e => setForm({ ...form, class_id: e.target.value, subject: ONLY_PH1 ? firstTrack(e.target.value) : form.subject })}>
            {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {ONLY_PH1
            ? <select required aria-label="Loại chương trình" value={form.subject} onChange={e => setForm({ ...form, subject: e.target.value })}>
                <option value="">{tracksOf.get(classes.find(c => c.id === form.class_id)?.grade ?? -1)?.length ? '— Loại chương trình —' : '— Khối của lớp chưa có trong gói —'}</option>
                {(tracksOf.get(classes.find(c => c.id === form.class_id)?.grade ?? -1) ?? []).map(t => <option key={t} value={t}>{trackName(t)}</option>)}
              </select>
            : <SubjectStrict required ariaLabel="Môn dạy" emptyLabel="— Môn dạy —" value={form.subject} onChange={v => setForm({ ...form, subject: v })} />}
          <div><button className="primary" type="submit">Lưu</button> <button type="button" onClick={() => setForm(null)}>Huỷ</button></div>
          {err && <p className="msg">{err}</p>}
        </form>
      )}
      <table>
        <thead><tr><th>Giáo viên</th><th>Phân công giảng dạy</th></tr></thead>
        <tbody>
          {visible.map(t => (
            <tr key={t.id}>
              <td><b>{t.full_name}</b><br /><small>{byTeacher(t.id).length} phân công</small></td>
              <td>
                {byTeacher(t.id).map(a => (
                  <span className="chip" key={a.id} style={{ background: colorOf(a.subject)[0], color: colorOf(a.subject)[1] }}>{label(a.subject)} · {a.classes?.name}{!ONLY_PH1 && catalog.length > 0 && !catalog.includes(a.subject) && <small title="Môn gõ tay trước đây, không có trong Danh mục môn học"> · ngoài danh mục</small>}
                    <button className="x" onClick={() => remove(a.id)} aria-label={`Xoá phân công ${a.classes?.name}`}>×</button></span>
                ))}
                {byTeacher(t.id).length === 0 && <small>Chưa phân công</small>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="sub" style={{ marginTop: 10 }}>{visible.length} giáo viên · {fRows.length} phân công {subjects.map(x => ` · ${label(x)} ${fRows.filter(r => r.subject === x).length}`).join('')}</p>
    </>
  )
}
