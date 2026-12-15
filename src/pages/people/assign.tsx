// Phân công giảng dạy dùng chung (chốt 15/12): form thêm (1 giáo viên × nhiều lớp × nhiều loại chương trình),
// bảng phân công của một giáo viên / một lớp (xoá trong menu ⋮ của dòng).
import { useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { ONLY_PH1 } from '../../lib/nav'
import { trackName } from '../../lib/stemTracks'
import { ElView, HeadSave } from '../../components/ElView'
import { MultiSelect } from '../../components/MultiSelect'
import { SubjectStrict } from '../../components/Pickers'
import { DataTable } from '../../components/DataTable'
import { type Year } from '../../lib/year'
import { addAssigns, assignLabel, classTracks, type PAssign, type People } from './data'

/** Trang thêm phân công. Site xem thử: chọn loại chương trình (theo gói của khối); site chính: chọn môn */
export function AssignForm({ p, year, teacherId, classIds, back, onDone }: {
  p: People; year?: Year | null; teacherId?: string; classIds?: string[]; back: string; onDone: (msg?: string) => void
}) {
  const [tid, setTid] = useState(teacherId ?? '')
  const [cls, setCls] = useState<string[]>(classIds ?? [])
  const [subs, setSubs] = useState<string[]>([])
  const [err, setErr] = useState('')
  const busy = useRef(false)
  const chosen = p.classes.filter(c => cls.includes(c.id))
  const tracks = [...new Set(chosen.flatMap(c => classTracks(p, c)))]
  async function save() {
    if (busy.current) return
    if (!tid) return setErr('Chọn giáo viên.')
    if (!cls.length) return setErr('Chọn ít nhất một lớp.')
    if (!subs.length) return setErr(ONLY_PH1 ? 'Chọn ít nhất một loại chương trình.' : 'Chọn môn dạy.')
    busy.current = true
    const r = await addAssigns(p, year?.id ?? null, tid, cls, subs)
    busy.current = false
    if (r.error) return setErr(r.error)
    onDone(`Đã thêm ${r.n} phân công${r.skip ? `, bỏ qua ${r.skip} (đã có hoặc khối của lớp không có loại đó)` : ''}.`)
  }
  return <ElView back={back} onBack={() => onDone()} title="Thêm phân công" actions={<HeadSave onCancel={() => onDone()} onSave={save} />}>
    {err && <p className="msg" role="status">{err}</p>}
    <section className="panel formgrid g3">
      <label className="field"><span>Giáo viên *</span><select value={tid} disabled={!!teacherId} onChange={e => setTid(e.target.value)}>
        <option value="">— Chọn giáo viên —</option>{p.teachers.map(t => <option key={t.id} value={t.id}>{t.full_name}</option>)}</select></label>
      <div className="field"><span>Lớp *</span>
        <MultiSelect value={cls} onChange={setCls} options={p.classes.map(c => [c.id, c.name])} placeholder="Chọn lớp…" ariaLabel="Lớp" /></div>
      {ONLY_PH1
        ? <div className="field"><span>Loại chương trình *</span>
          <MultiSelect value={subs.filter(s => tracks.includes(s))} onChange={setSubs} options={tracks.map(t => [t, trackName(t)])}
            placeholder={!cls.length ? 'Chọn lớp trước' : tracks.length ? 'Chọn loại chương trình…' : 'Khối của lớp chưa có trong gói'} ariaLabel="Loại chương trình" /></div>
        : <label className="field"><span>Môn dạy *</span><SubjectStrict required ariaLabel="Môn dạy" emptyLabel="— Môn dạy —" value={subs[0] ?? ''} onChange={v => setSubs(v ? [v] : [])} /></label>}
    </section>
  </ElView>
}

/** Bảng phân công (của một giáo viên hoặc một lớp); xoá ở menu ⋮ */
export function AssignTable({ p, rows, by, canEdit, onChanged }: { p: People; rows: PAssign[]; by: 'teacher' | 'class'; canEdit: boolean; onChanged: () => void }) {
  const cName = (id: string) => p.classes.find(c => c.id === id)?.name ?? '—'
  const cGrade = (id: string) => p.classes.find(c => c.id === id)?.grade
  const tName = (id: string) => p.teachers.find(t => t.id === id)?.full_name ?? '—'
  async function remove(a: PAssign) {
    if (!confirm(`Xoá phân công ${tName(a.teacher_id)} · ${cName(a.class_id)} · ${assignLabel(p, a.subject)}?`)) return
    const { error } = await supabase.from('teaching_assignments').delete().eq('id', a.id)
    if (error) alert(error.message); else onChanged()
  }
  const sorted = [...rows].sort((a, b) => (by === 'teacher' ? cName(a.class_id).localeCompare(cName(b.class_id), 'vi', { numeric: true }) : tName(a.teacher_id).localeCompare(tName(b.teacher_id), 'vi')))
  return <DataTable id={'assign-of-' + by} fitCols simple className="ttwrap" rows={sorted} rowKey={a => a.id} noun="phân công"
    empty="Chưa có phân công."
    cols={[
      ...(by === 'teacher' ? [{ key: 'c', label: 'Lớp', fixed: true, text: (a: PAssign) => cName(a.class_id), cell: (a: PAssign) => <b>{cName(a.class_id)}</b> },
        { key: 'g', label: 'Khối', num: true, text: (a: PAssign) => String(cGrade(a.class_id) ?? ''), cell: (a: PAssign) => cGrade(a.class_id) ?? '—' }]
        : [{ key: 't', label: 'Giáo viên', fixed: true, text: (a: PAssign) => tName(a.teacher_id), cell: (a: PAssign) => <b>{tName(a.teacher_id)}</b> }]),
      { key: 's', label: ONLY_PH1 ? 'Loại chương trình' : 'Môn / loại chương trình', text: a => assignLabel(p, a.subject), cell: a => assignLabel(p, a.subject) },
    ]}
    rowMenu={canEdit ? a => [{ label: 'Xoá phân công', danger: true, onClick: () => remove(a) }] : undefined} />
}
