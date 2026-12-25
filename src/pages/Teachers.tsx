// Giáo viên (chốt 15/12, theo CLAUDE.md): khung chia đôi, bấm dòng → chi tiết ở khung phải (thông tin + phân công năm học),
// Đang làm ⇄ Ngừng · ✎ · 🗑 trên đầu khung; thêm / sửa cũng trong khung phải; Nhập từ file, Xuất Excel, Đồng bộ K12 cạnh nút thêm.
import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { k12Sync } from '../lib/k12'
import { type Year } from '../lib/year'
import ImportExcel from '../components/ImportExcel'
import { importSummary, downloadXlsx, type Column } from '../lib/sheet'
import { SubjectStrict } from '../components/Pickers'
import { DataTable, type Col } from '../components/DataTable'
import { HeadAction } from '../components/PageFrame'
import { SplitPane, SplitForm, SpInfo, SpSection } from '../components/SplitPane'
import { ActionBar } from '../components/ActionBar'
import { StatusSwitch, onOffSteps } from '../components/StatusSwitch'
import { MoreMenu } from '../components/MoreMenu'
import { usePeople, assignLabel, weekPeriods, type PTeacher } from './people/data'
import { ViewToggle, useViewMode } from '../components/ViewToggle'
import { TrackName } from '../components/TrackName'
import { AssignForm, AssignTable } from './people/assign'

const COLS: Column[] = [
  { key: 'name', label: 'Họ tên', aliases: ['Họ và tên', 'Tên giáo viên'], required: true, width: 28 },
  { key: 'email', label: 'Email', aliases: ['Thư điện tử'], width: 30 },
  { key: 'subject', label: 'Bộ môn', aliases: ['Môn', 'Môn dạy'] },
  { key: 'grade', label: 'Khối phụ trách', aliases: ['Khối'] },
]
type Form = { id?: string; full_name: string; email: string; subject: string; grade: string }
const EMPTY: Form = { full_name: '', email: '', subject: '', grade: '' }
/** Chữ cái đầu của tên (tên gọi là từ cuối) */
const initial = (n: string) => (n.trim().split(/\s+/).pop() ?? '?').charAt(0).toUpperCase()
const pill = (t: PTeacher) => <span className={'pill ' + (t.status === 'active' ? 'good' : 'inactive')}>{t.status === 'active' ? 'Đang làm' : 'Ngừng'}</span>

export default function Teachers({ orgId, year, years = [] }: { orgId?: string | null; year?: Year | null; years?: Year[] }) {
  const p = usePeople(orgId, year, years)
  const [open, setOpen] = useState<string | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [addFor, setAddFor] = useState<string | null>(null)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [mode, setMode] = useViewMode('teachers', 'cards', true)   // chốt 15/12: mặc định Thẻ
  const [freeOnly, setFreeOnly] = useState(false)   // lọc nhanh "Chưa phân công" (chốt 16/12)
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

  const cur = open ? p.teachers.find(t => t.id === open) : undefined
  const close = () => { setOpen(null); setForm(null); setAddFor(null); setMsg(null) }
  const pane = addFor
    ? <AssignForm p={p} year={year} teacherId={addFor} onDone={m => { setAddFor(null); if (m) { setMsg([m, false]); p.reload() } }} />
    : form
    ? <SplitForm title={form.id ? 'Sửa giáo viên' : 'Thêm giáo viên'} onCancel={() => { setForm(null); setMsg(null) }} onSave={save} err={msg?.[1] ? msg[0] : null}>
      <label className="field s2"><span>Họ và tên *</span><input required autoFocus value={form.full_name} onChange={e => setForm({ ...form, full_name: e.target.value })} /></label>
      <label className="field"><span>Email</span><input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label>
      <label className="field"><span>Bộ môn</span><SubjectStrict ariaLabel="Bộ môn" emptyLabel="— Bộ môn —" value={form.subject} onChange={v => setForm({ ...form, subject: v })} /></label>
      <label className="field"><span>Khối phụ trách</span><input type="number" min={1} max={12} value={form.grade} onChange={e => setForm({ ...form, grade: e.target.value })} /></label>
    </SplitForm>
    : cur ? <SplitPane title={cur.full_name} onClose={close}
      actions={<><StatusSwitch {...onOffSteps(cur.status === 'active', `giáo viên ${cur.full_name}`, v => setActive(cur, v), { on: 'Đang làm', off: 'Ngừng', stop: 'Ngừng', back: 'Làm lại' })} onError={m => setMsg([m, true])} />
        <ActionBar items={[{ key: 'edit', label: 'Sửa', icon: 'pencil', onClick: () => { setMsg(null); setForm({ id: cur.id, full_name: cur.full_name, email: cur.email ?? '', subject: cur.subject ?? '', grade: cur.grade ? String(cur.grade) : '' }) } },
          { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: () => remove(cur) }]} /></>}>
      <SpInfo items={[['Email', cur.email], ['Bộ môn', cur.subject], ['Khối phụ trách', cur.grade ? `Khối ${cur.grade}` : '']]} />
      <SpSection title={`Phân công${year ? ' năm học ' + year.name : ''}`}
        action={<button type="button" className="splink" disabled={!p.classes.length} onClick={() => { setMsg(null); setAddFor(cur.id) }}>+ Thêm phân công</button>}>
        <AssignTable p={p} rows={p.assigns.filter(a => a.teacher_id === cur.id)} by="teacher" canEdit onChanged={p.reload} />
      </SpSection>
    </SplitPane>
    : null

  const clsOf = (t: PTeacher) => [...new Set(p.assigns.filter(a => a.teacher_id === t.id).map(a => p.classes.find(c => c.id === a.class_id)?.name).filter((x): x is string => !!x))]
  const nFree = p.teachers.filter(t => !clsOf(t).length).length
  const cols: Col<PTeacher>[] = [
    { key: 'name', w: '26%', label: 'Giáo viên', fixed: true, text: t => t.full_name + ' ' + (t.email ?? ''), cell: t => <b title={t.email ?? undefined}>{t.full_name}</b> },
    { key: 'email', w: '22%', label: 'Email', text: t => t.email ?? '', cell: t => t.email || '—' },
    { key: 'sub', w: '14%', label: 'Bộ môn', text: t => t.subject ?? '', cell: t => t.subject || '—' },
    { key: 'g', w: '12%', label: 'Khối phụ trách', text: t => t.grade ? 'Khối ' + t.grade : '', cell: t => t.grade ? `Khối ${t.grade}` : '—' },
    { key: 'cls', w: '14%', label: 'Lớp phân công', values: t => clsOf(t).length ? clsOf(t) : ['Chưa phân công'], text: t => clsOf(t).join(', '), cell: t => clsOf(t).join(', ') || '—' },
    { key: 'tr', label: 'Loại chương trình', off: true, values: t => [...new Set(p.assigns.filter(a => a.teacher_id === t.id).map(a => assignLabel(p, a.subject)))],
      text: t => [...new Set(p.assigns.filter(a => a.teacher_id === t.id).map(a => assignLabel(p, a.subject)))].join(', '),
      cell: t => [...new Set(p.assigns.filter(a => a.teacher_id === t.id).map(a => assignLabel(p, a.subject)))].join(', ') || '—' },
    { key: 'st', w: '12%', label: 'Trạng thái', text: t => t.status === 'active' ? 'Đang làm' : 'Ngừng', cell: pill },
  ]
  return <>
    <HeadAction>
      <MoreMenu>{/* 25/12: nhập file vào ⋯ để hàng công cụ một dòng */}<ImportExcel inMenu label="Nhập từ file" columns={COLS} template="mau-nhap-giao-vien" sample={[['Nguyễn Văn A', 'gv.a@truong.edu.vn', 'Toán', '9']]}
        onRecords={importRecords} onMessage={(m, e) => setMsg([m, !!e])} /><button type="button" onClick={() => downloadXlsx('danh-sach-giao-vien', COLS, p.teachers.map(r => [r.full_name, r.email, r.subject, r.grade]))}>Xuất Excel</button>
        <button type="button" onClick={k12Sync}>Đồng bộ K12</button></MoreMenu>
      <button type="button" className="primary ttadd" onClick={() => { setMsg(null); setAddFor(null); setForm({ ...EMPTY }) }}>+ Thêm giáo viên</button>
    </HeadAction>
    {!(form && msg?.[1]) && note}
    <DataTable fit id="teachers-v2" rows={freeOnly ? p.teachers.filter(t => !clsOf(t).length) : p.teachers} rowKey={t => t.id} cols={cols} noun="giáo viên" onRow={t => { setMsg(null); setForm(null); setAddFor(null); setOpen(t.id) }}
      pane={pane} paneCols={['name', 'sub', 'cls', 'st']} selKey={form && !form.id ? null : open}
      left={nFree > 0 || freeOnly ? <button type="button" className={'tdd pcquick' + (freeOnly ? ' on' : '')} aria-pressed={freeOnly} onClick={() => setFreeOnly(!freeOnly)}>Chưa phân công · {nFree}</button> : undefined}
      right={<ViewToggle value={mode} onChange={setMode} />} cardFilters={['sub', 'cls', 'st']}
      cards={mode === 'cards' ? shown => <div className="pcards">{shown.map(t => {
        // Thẻ (chốt 16/12): mỗi dòng một loại chương trình giáo viên dạy, bên phải là các lớp dạy loại đó; chân thẻ số lớp · tiết/tuần
        const mine = p.assigns.filter(a => a.teacher_id === t.id && p.classes.some(c => c.id === a.class_id))
        const byT = new Map<string, string[]>()
        for (const a of mine) { const c = p.classes.find(x => x.id === a.class_id)!; byT.set(a.subject, [...(byT.get(a.subject) ?? []), c.name]) }
        const per = mine.map(a => weekPeriods(p, p.classes.find(c => c.id === a.class_id)!, a.subject))
        const sum = per.some(x => x != null) ? per.reduce<number>((n, x) => n + (x ?? 0), 0) : null
        const nCls = new Set(mine.map(a => a.class_id)).size
        const pick = () => { setMsg(null); setForm(null); setAddFor(null); setOpen(t.id) }
        return <div key={t.id} className={'pcard' + (open === t.id ? ' on' : '')} role="button" tabIndex={0} onClick={pick} onKeyDown={e => { if (e.key === 'Enter') pick() }}>
          <div className="pchead"><span className="pcav" aria-hidden="true">{initial(t.full_name)}</span>
            <span className="pcname"><b title={t.full_name}>{t.full_name}</b><small>{t.subject || 'Chưa ghi bộ môn'}</small></span>{pill(t)}</div>
          {byT.size ? <>
            <div className="pcrows">{[...byT].map(([x, l]) => <div key={x} className="pcrow">
              <span className="pcrn">{p.trackCodes.has(x) ? <TrackName code={x} /> : assignLabel(p, x)}</span>
              <b>{l.sort((a, b) => a.localeCompare(b, 'vi', { numeric: true })).join(' · ')}</b></div>)}</div>
            <div className="pcfoot">{nCls} lớp{sum != null && ` · ${sum.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tiết/tuần`}</div>
          </> : <div className="pcnone">Chưa có lớp
            <button type="button" className="pcadd" disabled={!p.classes.length} onClick={e => { e.stopPropagation(); setMsg(null); setForm(null); setOpen(t.id); setAddFor(t.id) }}>+ Gán lớp</button></div>}
        </div>
      })}</div> : undefined}
      empty={!p.loaded ? 'Đang tải…' : 'Chưa có giáo viên nào.'} />
  </>
}
