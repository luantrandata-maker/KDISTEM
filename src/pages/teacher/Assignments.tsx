import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { TProps, NoTeacher, KIND_LABEL, useMyClasses, dueLabel, fmtDateTime, handoff, Tabs } from './common'
import { type Rubric, RubricField, rubricProblem } from './rubric'
import { DataTable, type Col } from '../../components/DataTable'
import { useBackClose } from '../../lib/history'
import { GradeBoard } from './GradeBoard'
import { removeWorkFiles, type WorkFile } from '../../lib/workFiles'
import '../../styles/ppct.css'
import { Icon } from '../../components/Icon'

type Overview = {
  id: string; class_id: string; class_name: string; topic_id: string | null; title: string; kind: string; subject: string | null
  instructions: string | null; max_score: number; group_mode: boolean; due_at: string | null; status: string
  target_count: number; submitted_count: number; graded_count: number; late_count: number; source: { topic: string | null } | null
}
type Topic = { id: string; class_id: string; title: string }
type Form = {
  id?: string; class_id: string; topic_id: string; title: string; kind: string; subject: string; group_mode: boolean
  due_at: string; max_score: string; instructions: string; status: string; rubric: Rubric | null
}
type TabKey = 'all' | 'open' | 'grading' | 'soon' | 'overdue'

const DAY = 86400000
const toLocalInput = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16)
}
const defaultDue = () => { const d = new Date(Date.now() + 7 * DAY); d.setHours(23, 59, 0, 0); return toLocalInput(d.toISOString()) }

export function TeacherAssignments({ teacherId, orgId, go }: TProps) {
  const classes = useMyClasses(teacherId)
  const [rows, setRows] = useState<Overview[]>([])
  const [topics, setTopics] = useState<Topic[]>([])
  const [groups, setGroups] = useState<Record<string, number>>({})
  const [tab, setTab] = useState<TabKey>('all')
  const [cls, setCls] = useState('')
  const [kind, setKind] = useState('')
  const [q, setQ] = useState('')
  const [form, setForm] = useState<Form | null>(null)
  const [grouping, setGrouping] = useState<{ class_id: string; n: number } | null>(null)
  const [err, setErr] = useState('')

  async function load() {
    if (!teacherId) return
    const ids = classes.map(c => c.id)
    const [a, t, g] = await Promise.all([
      supabase.from('assignment_overview').select('*').eq('teacher_id', teacherId).order('due_at', { ascending: true, nullsFirst: false }),
      ids.length ? supabase.from('class_topics').select('id, class_id, title').in('class_id', ids).order('starts_on') : Promise.resolve({ data: [] }),
      ids.length ? supabase.from('student_groups').select('class_id').in('class_id', ids) : Promise.resolve({ data: [] }),
    ])
    setRows((a.data as Overview[]) ?? []); setTopics((t.data as Topic[]) ?? [])
    const gm: Record<string, number> = {}; ((g.data as { class_id: string }[]) ?? []).forEach(x => { gm[x.class_id] = (gm[x.class_id] ?? 0) + 1 }); setGroups(gm)
  }
  useEffect(() => { load() }, [teacherId, classes.length])

  const now = Date.now()
  const is = {
    open: (r: Overview) => r.status === 'open',
    grading: (r: Overview) => r.submitted_count > r.graded_count,
    soon: (r: Overview) => r.status === 'open' && !!r.due_at && new Date(r.due_at).getTime() > now && new Date(r.due_at).getTime() - now <= 3 * DAY,
    overdue: (r: Overview) => r.status === 'open' && !!r.due_at && new Date(r.due_at).getTime() < now,
  }
  const base = rows.filter(r => (!cls || r.class_id === cls) && (!kind || r.kind === kind) && (!q || r.title.toLowerCase().includes(q.toLowerCase())))
  const shown = tab === 'all' ? base : base.filter(is[tab])
  const pendingGrade = rows.reduce((s, r) => s + (r.submitted_count - r.graded_count), 0)

  function openForm(r?: Overview) {
    setErr('')
    setForm(r ? {
      id: r.id, class_id: r.class_id, topic_id: r.topic_id ?? '', title: r.title, kind: r.kind, subject: r.subject ?? '', group_mode: r.group_mode,
      due_at: toLocalInput(r.due_at), max_score: String(r.max_score), instructions: r.instructions ?? '', status: r.status, rubric: null,
    } : {
      class_id: cls || classes[0]?.id || '', topic_id: '', title: '', kind: 'worksheet', subject: classes.find(c => c.id === (cls || classes[0]?.id))?.subjects[0] ?? '',
      group_mode: false, due_at: defaultDue(), max_score: '10', instructions: '', status: 'open', rubric: null,
    })
    // Tiêu chí của bài đã giao (không có trong view assignment_overview)
    if (r) supabase.from('assignments').select('rubric').eq('id', r.id).single().then(({ data }) => {
      const rb = (data as { rubric: Rubric | null } | null)?.rubric
      if (rb) setForm(f => f && f.id === r.id ? { ...f, rubric: rb } : f)
    })
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!form || !orgId) return
    const body = {
      class_id: form.class_id, topic_id: form.topic_id || null, title: form.title.trim(), kind: form.kind, subject: form.subject.trim() || null,
      group_mode: form.group_mode, due_at: form.due_at ? new Date(form.due_at).toISOString() : null,
      max_score: Number(form.max_score) || 10, instructions: form.instructions.trim() || null, status: form.status,
      rubric: form.rubric ? { title: form.rubric.title.trim() || 'Tiêu chí', criteria: form.rubric.criteria.map(c => ({ ...c, name: c.name.trim(), points: Number(c.points) })) } : null,
    }
    if (form.rubric) { const p = rubricProblem(form.rubric); if (p) return setErr(p) }
    const { error } = form.id
      ? await supabase.from('assignments').update(body).eq('id', form.id)
      : await supabase.from('assignments').insert({ ...body, org_id: orgId, teacher_id: teacherId })
    if (error) return setErr('Không lưu được: ' + error.message)
    if (form.group_mode && !groups[form.class_id]) setGrouping({ class_id: form.class_id, n: 4 })
    setForm(null); load()
  }

  async function setStatus(r: Overview, status: string) {
    const { error } = await supabase.from('assignments').update({ status }).eq('id', r.id)
    if (error) setErr(error.message); load()
  }
  async function remove(r: Overview) {
    if (!confirm(`Xoá đề “${r.title}”?${r.submitted_count ? `\n${r.submitted_count} bài nộp cũng sẽ bị xoá.` : ''}`)) return
    // Gỡ ảnh / tệp đã nộp trước: xoá bài rồi thì không còn quyền mở thư mục đó
    const { data: fs } = await supabase.from('submissions').select('files').eq('assignment_id', r.id)
    await removeWorkFiles(((fs ?? []) as { files: WorkFile[] | null }[]).flatMap(x => (x.files ?? []).map(f => f.path)))
    const { error } = await supabase.from('assignments').delete().eq('id', r.id)
    if (error) setErr(error.message); load()
  }

  // Chia lớp thành n nhóm theo thứ tự mã học sinh (xoá nhóm cũ của lớp)
  async function makeGroups() {
    if (!grouping || !orgId) return
    const { class_id, n } = grouping
    const { data: st } = await supabase.from('students').select('id').eq('class_id', class_id).order('student_code')
    if (!st?.length) return setErr('Lớp chưa có học sinh.')
    // Chia lại xoá nhóm cũ, kéo theo bài đã nộp của nhóm: hỏi trước, gỡ luôn tệp
    const { data: old } = await supabase.from('submissions').select('files, student_groups!inner(class_id)').eq('student_groups.class_id', class_id)
    if (old?.length && !confirm(`Lớp đang có ${old.length} bài nộp theo nhóm. Chia lại nhóm sẽ xoá các bài đó và điểm đã chấm. Tiếp tục?`)) return
    await removeWorkFiles(((old ?? []) as unknown as { files: WorkFile[] | null }[]).flatMap(x => (x.files ?? []).map(f => f.path)))
    await supabase.from('student_groups').delete().eq('class_id', class_id)
    const { data: gs, error } = await supabase.from('student_groups')
      .insert(Array.from({ length: n }, (_, i) => ({ org_id: orgId, class_id, name: `Nhóm ${i + 1}` }))).select('id, name')
    if (error || !gs) return setErr('Không tạo được nhóm: ' + (error?.message ?? ''))
    const ordered = [...gs].sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }))
    const r2 = await supabase.from('student_group_members').insert(st.map((s, i) => ({ org_id: orgId, group_id: ordered[i % n].id, student_id: s.id })))
    if (r2.error) return setErr(r2.error.message)
    setGrouping(null); load()
  }

  if (!teacherId) return <NoTeacher />
  const formTopics = topics.filter(t => t.class_id === form?.class_id)
  return (
    <>
      <div className="bar">
        <Tabs<TabKey> value={tab} onChange={setTab} items={[
          ['all', 'Tất cả', base.length], ['open', 'Đề đang mở', base.filter(is.open).length], ['grading', 'Bài chờ chấm', base.filter(is.grading).length],
          ['soon', 'Sắp hết hạn (≤ 3 ngày)', base.filter(is.soon).length], ['overdue', 'Quá hạn', base.filter(is.overdue).length],
        ]} />
        <span className="tools">
          <button onClick={() => setGrouping({ class_id: cls || classes[0]?.id || '', n: 4 })} disabled={!classes.length}>Chia nhóm</button>
          <button className="primary" onClick={() => openForm()} disabled={!classes.length}>+ Tạo đề</button>
        </span>
      </div>
      <div className="tools" style={{ marginBottom: 12 }}>
        <input className="search" style={{ margin: 0 }} placeholder="Tìm đề bài…" value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm đề bài" />
        <select value={cls} onChange={e => setCls(e.target.value)} aria-label="Lọc lớp"><option value="">Tất cả lớp</option>{classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select value={kind} onChange={e => setKind(e.target.value)} aria-label="Lọc loại"><option value="">Tất cả loại</option>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {pendingGrade > 0 && <button onClick={() => go?.('Chấm bài')}>{pendingGrade} bài chờ chấm →</button>}
      </div>
      {err && <p className="msg">{err}</p>}
      {classes.length === 0 && <p className="sub">Bạn chưa được phân công lớp nào nên chưa thể giao bài.</p>}

      {grouping && (
        <div className="panel formgrid">
          <label className="field"><span>Lớp</span>
            <select value={grouping.class_id} onChange={e => setGrouping({ ...grouping, class_id: e.target.value })}>{classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label className="field"><span>Số nhóm</span>
            <input type="number" min={2} max={12} value={grouping.n} onChange={e => setGrouping({ ...grouping, n: Math.max(2, Math.min(12, Number(e.target.value) || 2)) })} /></label>
          <p className="sub" style={{ alignSelf: 'end', margin: 0 }}>
            {groups[grouping.class_id] ? `Lớp đang có ${groups[grouping.class_id]} nhóm — chia lại sẽ thay nhóm cũ.` : 'Lớp chưa có nhóm. Bài nộp theo nhóm cần chia nhóm trước.'}
          </p>
          <div className="formactions"><button className="primary" onClick={makeGroups}>Chia nhóm</button> <button onClick={() => setGrouping(null)}>Huỷ</button></div>
        </div>
      )}

      {form && (
        <form className="panel formgrid" onSubmit={save}>
          <label className="field" style={{ gridColumn: '1 / -1' }}><span>Đề bài *</span>
            <input required maxLength={200} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="VD: Phiếu học tập: Đo nhiệt độ nước" /></label>
          <label className="field"><span>Lớp *</span>
            <select required value={form.class_id} onChange={e => setForm({ ...form, class_id: e.target.value, topic_id: '' })}>{classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label className="field"><span>Loại</span>
            <select value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value, group_mode: e.target.value === 'product' ? true : form.group_mode })}>
              {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="field"><span>Môn</span>
            <input value={form.subject} onChange={e => setForm({ ...form, subject: e.target.value })} list="subjects" /></label>
          <datalist id="subjects">{[...new Set(classes.flatMap(c => c.subjects))].map(s => <option key={s} value={s} />)}</datalist>
          <label className="field"><span>Chủ đề STEM</span>
            <select value={form.topic_id} onChange={e => setForm({ ...form, topic_id: e.target.value })}>
              <option value="">Không gắn chủ đề</option>{formTopics.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select></label>
          <label className="field"><span>Hạn nộp</span>
            <input type="datetime-local" value={form.due_at} onChange={e => setForm({ ...form, due_at: e.target.value })} /></label>
          <label className="field"><span>Thang điểm</span>
            <input type="number" min={1} max={100} step="0.5" value={form.max_score} onChange={e => setForm({ ...form, max_score: e.target.value })} /></label>
          <label className="field"><span>Hình thức nộp</span>
            <span><input type="checkbox" checked={form.group_mode} onChange={e => setForm({ ...form, group_mode: e.target.checked })} /> Nộp theo nhóm
              {form.group_mode && !groups[form.class_id] && <small> · lớp chưa chia nhóm</small>}</span></label>
          <label className="field"><span>Trạng thái</span>
            <select value={form.status} onChange={e => setForm({ ...form, status: e.target.value })}>
              <option value="open">Giao ngay</option><option value="draft">Lưu nháp (học sinh chưa thấy)</option><option value="closed">Đã đóng</option></select></label>
          <RubricField value={form.rubric} onChange={r => setForm(f => f && { ...f, rubric: r })} orgId={orgId ?? null} />
          <label className="field" style={{ gridColumn: '1 / -1' }}><span>Hướng dẫn</span>
            <textarea rows={3} value={form.instructions} onChange={e => setForm({ ...form, instructions: e.target.value })} placeholder="Yêu cầu, tiêu chí chấm, tài liệu đính kèm (đường dẫn)…" /></label>
          <div className="formactions"><button className="primary" type="submit">{form.id ? 'Lưu' : 'Giao bài'}</button> <button type="button" onClick={() => setForm(null)}>Huỷ</button></div>
        </form>
      )}

      <div className="wrap">
        <table>
          <thead><tr><th>Đề bài</th><th>Lớp</th><th>Hạn nộp</th><th>Đã nộp</th><th>Đã chấm</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
          <tbody>
            {shown.map(r => {
              const due = dueLabel(r.due_at)
              const waiting = r.submitted_count - r.graded_count
              return (
                <tr key={r.id}>
                  <td><b>{r.title}</b> <span className={'kind ' + r.kind}>{KIND_LABEL[r.kind]}</span>
                    {(r.source || r.group_mode) && <><br /><small>{[r.source?.topic, r.group_mode && 'Nộp theo nhóm'].filter(Boolean).join(' · ')}</small></>}</td>
                  <td className="nowrap">{r.class_name}</td>
                  <td className={'due ' + (r.status === 'open' ? due.tone : '')}>{due.text}</td>
                  <td>{r.submitted_count}/{r.target_count}{r.late_count > 0 && <><br /><small className="due bad">{r.late_count} trễ</small></>}</td>
                  <td>{r.graded_count}/{r.submitted_count}</td>
                  <td><span className={'pill ' + (r.status === 'open' ? 'active' : r.status === 'draft' ? 'maintenance' : '')}>
                    {{ open: 'Đang mở', draft: 'Nháp', closed: 'Đã đóng' }[r.status]}</span></td>
                  <td className="rowactions">
                    {r.submitted_count > 0 && (
                      <button className={waiting ? 'primary' : ''} onClick={() => { handoff.set('grading.assignment', r.id); go?.('Chấm bài') }}>
                        {waiting ? `Chấm bài (${waiting})` : 'Xem kết quả'}</button>
                    )}
                    <button aria-label="Sửa" title="Sửa" className="abtn iconbtn" onClick={() => openForm(r)}><Icon n="pencil" size={17} /></button>
                    {r.status === 'open' ? <button onClick={() => setStatus(r, 'closed')}>Đóng</button>
                      : <button onClick={() => setStatus(r, 'open')}>{r.status === 'draft' ? 'Giao' : 'Mở lại'}</button>}
                    <button className="x" onClick={() => remove(r)} aria-label={`Xoá ${r.title}`}>×</button>
                  </td>
                </tr>
              )
            })}
            {shown.length === 0 && <tr><td colSpan={7}>Không có đề nào{tab !== 'all' ? ' trong mục này' : ''}.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}

type GRow = { id: string; title: string; class_name: string; kind: string; group_mode: boolean; due_at: string | null; status: string; target_count: number
  submitted_count: number; graded_count: number; late_count: number; returned_count: number; source: { topic: string | null } | null }
const waitOf = (r: GRow) => r.submitted_count - r.graded_count
const ST_LABEL: Record<string, string> = { open: 'Đang mở', closed: 'Đã đóng' }

// Chấm bài (231, chốt 17/12): mỗi dòng một bài của một lớp, bài còn chờ chấm lên đầu; bấm dòng mở màn chấm (GradeBoard)
export function TeacherGrading({ teacherId }: TProps) {
  const [rows, setRows] = useState<GRow[] | null>(null)
  const [open, setOpen] = useState<string | null>(() => handoff.take('grading.assignment'))
  const [only, setOnly] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!teacherId || open) return
    supabase.from('assignment_overview').select('id, title, class_name, kind, group_mode, due_at, status, target_count, submitted_count, graded_count, late_count, returned_count, source')
      .eq('teacher_id', teacherId).neq('status', 'draft').order('due_at', { ascending: false, nullsFirst: false })
      .then(({ data, error }) => { if (error) setErr('Chưa tải được danh sách. Hãy tải lại trang.'); setRows(((data ?? []) as GRow[]).sort((a, b) => Number(waitOf(b) > 0) - Number(waitOf(a) > 0))) })
  }, [teacherId, open])
  useBackClose(!!open, () => setOpen(null))
  if (!teacherId) return <NoTeacher />
  if (open) return <GradeBoard key={open} id={open} back="Chấm bài" onBack={() => setOpen(null)} />
  if (err) return <p className="msg" role="alert">{err}</p>
  if (!rows) return <p className="sub">Đang tải…</p>
  const wait = rows.filter(r => waitOf(r) > 0)
  const cols: Col<GRow>[] = [
    { key: 'title', label: 'Bài', fixed: true, text: r => r.title, cell: r => r.title },
    { key: 'cls', label: 'Lớp', text: r => r.class_name, cell: r => r.class_name },
    { key: 'wait', label: 'Chờ chấm', num: true, text: r => waitOf(r) ? 'Còn bài chờ chấm' : 'Đã chấm hết', cell: r => waitOf(r) ? <b>{waitOf(r)}</b> : '—' },
    { key: 'sub', label: 'Đã nộp', num: true, cell: r => `${r.submitted_count}/${r.target_count}` },
    { key: 'topic', label: 'Chủ đề', text: r => r.source?.topic ?? '—', cell: r => r.source?.topic ?? '—' },
    { key: 'kind', label: 'Loại', text: r => KIND_LABEL[r.kind], cell: r => KIND_LABEL[r.kind] + (r.group_mode ? ' · nhóm' : '') },
    { key: 'late', label: 'Nộp trễ', num: true, text: r => r.late_count ? 'Có nộp trễ' : 'Không', cell: r => r.late_count || '—' },
    { key: 'due', label: 'Hạn nộp', text: r => r.due_at ? dueLabel(r.due_at).text : 'Không hạn', cell: r => r.due_at ? fmtDateTime(r.due_at) : '—' },
    { key: 'st', label: 'Trạng thái', text: r => ST_LABEL[r.status], cell: r => <span className={'pill ' + (r.status === 'open' ? 'good' : '')}>{ST_LABEL[r.status]}</span> },
  ]
  return <DataTable fit id="teacher-grading" rows={only ? wait : rows} rowKey={r => r.id} cols={cols} noun="bài" onRow={r => setOpen(r.id)} empty={only ? 'Không còn bài nào chờ chấm.' : 'Chưa giao bài nào. Giao phiếu học tập ở Học liệu › chủ đề, hoặc tạo bài ở màn Bài tập.'}
    left={(only || wait.length > 0) && <button type="button" className={'pp-late' + (only ? ' on' : '')} aria-pressed={only} onClick={() => setOnly(v => !v)}>Còn bài chờ chấm ({wait.length})</button>} />
}
