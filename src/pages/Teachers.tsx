// Giáo viên (chốt 15/12, theo CLAUDE.md): bảng chuẩn, bấm dòng → chi tiết (thông tin + phân công giảng dạy),
// Đang làm ⇄ Ngừng · ✎ · 🗑 trên đầu; thêm / sửa trang riêng; Nhập từ file, Xuất Excel, Đồng bộ K12 cạnh nút thêm.
import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { k12Sync } from '../lib/k12'
import { type Year } from '../lib/year'
import ImportExcel from '../components/ImportExcel'
import { importSummary, downloadXlsx, type Column } from '../lib/sheet'
import { SubjectStrict } from '../components/Pickers'
import { DataTable, type Col } from '../components/DataTable'
import { HeadAction } from '../components/PageFrame'
import { ElView, HeadSave } from '../components/ElView'
import { ActionBar } from '../components/ActionBar'
import { StatusSwitch, onOffSteps } from '../components/StatusSwitch'
import { MoreMenu } from '../components/MoreMenu'
import { usePeople, assignLabel, type PTeacher } from './people/data'
import { AssignForm, AssignTable } from './people/assign'

const COLS: Column[] = [
  { key: 'name', label: 'Họ tên', aliases: ['Họ và tên', 'Tên giáo viên'], required: true, width: 28 },
  { key: 'email', label: 'Email', aliases: ['Thư điện tử'], width: 30 },
  { key: 'subject', label: 'Bộ môn', aliases: ['Môn', 'Môn dạy'] },
  { key: 'grade', label: 'Khối phụ trách', aliases: ['Khối'] },
]
type Form = { id?: string; full_name: string; email: string; subject: string; grade: string }
const EMPTY: Form = { full_name: '', email: '', subject: '', grade: '' }
const pill = (t: PTeacher) => <span className={'pill ' + (t.status === 'active' ? 'good' : 'inactive')}>{t.status === 'active' ? 'Đang làm' : 'Ngừng'}</span>

export default function Teachers({ orgId, year, years = [] }: { orgId?: string | null; year?: Year | null; years?: Year[] }) {
  const p = usePeople(orgId, year, years)
  const [open, setOpen] = useState<string | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [addFor, setAddFor] = useState<string | null>(null)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const note = msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>

  async function save() {
    if (!form || !p.org) return
    if (!form.full_name.trim()) return setMsg(['Nhập họ tên.', true])
    const body = { full_name: form.full_name.trim(), email: form.email.trim() || null, subject: form.subject || null, grade: form.grade ? Number(form.grade) : null }
    const { data, error } = form.id
      ? await supabase.from('teachers').update(body).eq('id', form.id).select('id')
      : await supabase.from('teachers').insert({ ...body, org_id: p.org }).select('id')
    if (error) return setMsg([error.message, true])
    setForm(null); setMsg(null); if (data?.[0]) setOpen((data[0] as { id: string }).id); p.reload()
  }
  async function remove(t: PTeacher) {
    if (!confirm(`Xoá giáo viên ${t.full_name}? Phân công của giáo viên cũng bị xoá.`)) return
    const { error } = await supabase.from('teachers').delete().eq('id', t.id)
    if (error) return setMsg([error.message, true])
    setOpen(null); setMsg(null); p.reload()
  }
  async function setActive(t: PTeacher, on: boolean) {
    const { error } = await supabase.from('teachers').update({ status: on ? 'active' : 'inactive' }).eq('id', t.id)
    if (error) return error.message
    p.reload()
  }
  async function importRecords(recs: (Record<string, string> & { _line: number })[]) {
    const emails = new Set(p.teachers.map(r => r.email?.toLowerCase()).filter(Boolean))
    const bad: string[] = []
    const list = recs.flatMap(r => {
      const email = r.email.toLowerCase()
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { bad.push(`dòng ${r._line}: email sai`); return [] }
      if (email && emails.has(email)) { bad.push(`dòng ${r._line}: ${email} đã có`); return [] }
      const g = Number(r.grade.replace(/\D/g, ''))
      if (email) emails.add(email)
      return [{ org_id: p.org, full_name: r.name, email: email || null, subject: r.subject || null, grade: g >= 1 && g <= 12 ? g : null }]
    })
    if (list.length) { const { error } = await supabase.from('teachers').insert(list); if (error) return 'Không nhập được: ' + error.message }
    p.reload(); return importSummary(list.length, 'giáo viên', bad)
  }

  if (addFor) return <AssignForm p={p} year={year} teacherId={addFor} back={p.teachers.find(t => t.id === addFor)?.full_name ?? 'Giáo viên'}
    onDone={m => { setAddFor(null); if (m) { setMsg([m, false]); p.reload() } }} />

  if (form) return <ElView back={form.id ? form.full_name : 'Giáo viên'} onBack={() => { setForm(null); setMsg(null) }} title={form.id ? 'Sửa giáo viên' : 'Thêm giáo viên'}
    actions={<HeadSave onCancel={() => { setForm(null); setMsg(null) }} onSave={save} />}>
    {note}
    <section className="panel formgrid g3">
      <label className="field"><span>Họ và tên *</span><input required value={form.full_name} onChange={e => setForm({ ...form, full_name: e.target.value })} /></label>
      <label className="field"><span>Email</span><input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label>
      <label className="field"><span>Bộ môn</span><SubjectStrict ariaLabel="Bộ môn" emptyLabel="— Bộ môn —" value={form.subject} onChange={v => setForm({ ...form, subject: v })} /></label>
      <label className="field"><span>Khối phụ trách</span><input type="number" min={1} max={12} value={form.grade} onChange={e => setForm({ ...form, grade: e.target.value })} /></label>
    </section>
  </ElView>

  const cur = open ? p.teachers.find(t => t.id === open) : undefined
  if (cur) return <ElView back="Giáo viên" onBack={() => { setOpen(null); setMsg(null) }} title={cur.full_name} sub={cur.email ?? undefined}
    actions={<><StatusSwitch {...onOffSteps(cur.status === 'active', `giáo viên ${cur.full_name}`, v => setActive(cur, v), { on: 'Đang làm', off: 'Ngừng', stop: 'Ngừng', back: 'Làm lại' })} onError={m => setMsg([m, true])} />
      <ActionBar items={[{ key: 'edit', label: 'Sửa', icon: 'pencil', onClick: () => { setMsg(null); setForm({ id: cur.id, full_name: cur.full_name, email: cur.email ?? '', subject: cur.subject ?? '', grade: cur.grade ? String(cur.grade) : '' }) } },
        { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: () => remove(cur) }]} /></>}>
    {note}
    <div className="pdgrid">
      <div className="pdmain"><div className="panel pdcard"><div className="bar"><h4>Phân công giảng dạy</h4>
        <button type="button" className="primary ttadd" disabled={!p.classes.length} onClick={() => { setMsg(null); setAddFor(cur.id) }}>+ Thêm phân công</button></div>
        <AssignTable p={p} rows={p.assigns.filter(a => a.teacher_id === cur.id)} by="teacher" canEdit onChanged={p.reload} /></div></div>
      <div className="pdside"><div className="panel pdcard"><h4>Thông tin chung</h4><dl className="pddl sm">
        <dt>Email</dt><dd>{cur.email || '—'}</dd>
        <dt>Bộ môn</dt><dd>{cur.subject || '—'}</dd>
        <dt>Khối phụ trách</dt><dd>{cur.grade ? `Khối ${cur.grade}` : '—'}</dd>
      </dl></div></div>
    </div>
  </ElView>

  const clsOf = (t: PTeacher) => [...new Set(p.assigns.filter(a => a.teacher_id === t.id).map(a => p.classes.find(c => c.id === a.class_id)?.name).filter((x): x is string => !!x))]
  const cols: Col<PTeacher>[] = [
    { key: 'name', label: 'Giáo viên', fixed: true, text: t => t.full_name + ' ' + (t.email ?? ''), cell: t => <b title={t.email ?? undefined}>{t.full_name}</b> },
    { key: 'email', label: 'Email', text: t => t.email ?? '', cell: t => t.email || '—' },
    { key: 'sub', label: 'Bộ môn', text: t => t.subject ?? '', cell: t => t.subject || '—' },
    { key: 'g', label: 'Khối phụ trách', text: t => t.grade ? 'Khối ' + t.grade : '', cell: t => t.grade ? `Khối ${t.grade}` : '—' },
    { key: 'cls', label: 'Lớp phân công', values: t => clsOf(t).length ? clsOf(t) : ['Chưa phân công'], text: t => clsOf(t).join(', '), cell: t => clsOf(t).join(', ') || '—' },
    { key: 'tr', label: 'Loại chương trình', off: true, values: t => [...new Set(p.assigns.filter(a => a.teacher_id === t.id).map(a => assignLabel(p, a.subject)))],
      text: t => [...new Set(p.assigns.filter(a => a.teacher_id === t.id).map(a => assignLabel(p, a.subject)))].join(', '),
      cell: t => [...new Set(p.assigns.filter(a => a.teacher_id === t.id).map(a => assignLabel(p, a.subject)))].join(', ') || '—' },
    { key: 'st', label: 'Trạng thái', text: t => t.status === 'active' ? 'Đang làm' : 'Ngừng', cell: pill },
  ]
  return <>
    <HeadAction>
      <ImportExcel menu label="Nhập từ file" columns={COLS} template="mau-nhap-giao-vien" sample={[['Nguyễn Văn A', 'gv.a@truong.edu.vn', 'Toán', '9']]}
        onRecords={importRecords} onMessage={(m, e) => setMsg([m, !!e])} />
      <MoreMenu><button type="button" onClick={() => downloadXlsx('danh-sach-giao-vien', COLS, p.teachers.map(r => [r.full_name, r.email, r.subject, r.grade]))}>Xuất Excel</button>
        <button type="button" onClick={k12Sync}>Đồng bộ K12</button></MoreMenu>
      <button type="button" className="primary ttadd" onClick={() => { setMsg(null); setForm({ ...EMPTY }) }}>+ Thêm giáo viên</button>
    </HeadAction>
    {note}
    <DataTable fit id="teachers-v2" rows={p.teachers} rowKey={t => t.id} cols={cols} noun="giáo viên" onRow={t => { setMsg(null); setOpen(t.id) }}
      empty={!p.loaded ? 'Đang tải…' : 'Chưa có giáo viên nào.'} />
  </>
}
