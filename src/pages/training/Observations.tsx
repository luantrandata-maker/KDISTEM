// Phân hệ 2 · Dự giờ (251, chốt 22/12): tab Dự giờ của Đánh giá năng lực nhà giáo (trường, KDI).
// Mỗi buổi một dòng; bảng bên trái, xem / thêm / sửa ở khung phải (khung chia đôi). Kết quả Đạt / Chưa đạt chỉ để tham khảo,
// chưa tính vào Đạt chuẩn. Mức theo tiêu chí năng lực tuỳ chọn. Phiếu dự giờ dùng kho tệp của chứng chỉ (cert-files).
import { useEffect, useMemo, useState } from 'react'
import { supabase, fetchAll } from '../../lib/supabase'
import { DataTable, type Col } from '../../components/DataTable'
import { SplitForm, SplitPane, SpInfo, SpSection } from '../../components/SplitPane'
import { HeadAction } from '../../components/PageFrame'
import { MultiSelect } from '../../components/MultiSelect'
import { ActionBar } from '../../components/ActionBar'
import { InfoTip } from '../../components/InfoTip'
import { useOrgName } from '../../components/OrgScope'
import { CertFiles, openFile, type CFile } from './ExternalCerts'

type Mode = 'school' | 'kdi'
type Obs = { id: string; org_id: string; teacher_id: string; observed_on: string; class_id: string | null; topic: string | null; program_family: string | null
  observers: string | null; result: 'pass' | 'fail' | null; criteria: Record<string, number>; note: string | null; files: CFile[]; teachers: { full_name: string } | null }
type Teacher = { id: string; full_name: string; org_id: string }
type Form = Omit<Obs, 'id' | 'teachers' | 'org_id'> & { id: string | null }
const SEL = 'id, org_id, teacher_id, observed_on, class_id, topic, program_family, observers, result, criteria, note, files, teachers(full_name)'
const LV = ['Mức 1 · Chưa đạt', 'Mức 2 · Đạt', 'Mức 3 · Khá', 'Mức 4 · Tốt']
const today = () => new Date().toISOString().slice(0, 10)
const vn = (d: string | null) => d ? new Date(d + 'T00:00').toLocaleDateString('vi-VN') : ''
const stOf = (o: Obs): [string, string] => o.result === 'pass' ? ['Đạt', 'good'] : o.result === 'fail' ? ['Chưa đạt', 'warn']
  : o.observed_on > today() ? ['Đã lên lịch', 'inactive'] : ['Chưa ghi kết quả', 'inactive']
const blank = (): Form => ({ id: null, teacher_id: '', observed_on: today(), class_id: null, topic: '', program_family: null, observers: '', result: null, criteria: {}, note: '', files: [] })

export function ObservationsPage({ orgId, mode }: { orgId: string | null; mode: Mode }) {
  const [rows, setRows] = useState<Obs[] | null>(null)
  const [rk, setRk] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [teachers, setTeachers] = useState<Teacher[]>([])
  const [classes, setClasses] = useState<{ id: string; name: string; org_id: string }[]>([])
  const [pkgs, setPkgs] = useState<{ family_id: string; title: string }[]>([])
  const [codes, setCodes] = useState<{ code: string; name: string }[]>([])
  const [can, setCan] = useState(false)
  const orgName = useOrgName()
  useEffect(() => {
    let q = supabase.from('teacher_observations').select(SEL).order('observed_on', { ascending: false })
    if (mode === 'school' && orgId) q = q.eq('org_id', orgId)
    q.then(({ data, error }) => { if (error) setMsg([/does not exist|schema cache/i.test(error.message) ? 'Hãy chạy migration 251 trên Supabase.' : error.message, true]); setRows((data as unknown as Obs[]) ?? []) })
  }, [rk, orgId, mode])
  useEffect(() => {
    const tq = () => { let q = supabase.from('teachers').select('id, full_name, org_id').eq('status', 'active').order('full_name').order('id'); if (mode === 'school' && orgId) q = q.eq('org_id', orgId); return q }
    fetchAll<Teacher>(tq).then(({ data }) => setTeachers(data ?? []))
    if (mode === 'school' && orgId) supabase.from('classes').select('id, name, org_id').eq('org_id', orgId).order('name').then(({ data }) => setClasses(data ?? []))
    supabase.from('training_programs').select('family_id, title').eq('is_package', true).eq('is_library', false).eq('status', 'published').order('title').then(({ data }) => setPkgs(data ?? []))
    supabase.from('training_competency_codes').select('code, name').eq('active', true).order('seq').order('code').then(({ data }) => setCodes(data ?? []))
    supabase.rpc('training_can_write', { p_org: orgId ?? '00000000-0000-0000-0000-000000000000' }).then(({ data }) => setCan(!!data || mode === 'kdi'))
  }, [mode, orgId])
  // KDI: lớp theo trường của giáo viên đang chọn
  const tOrg = teachers.find(t => t.id === form?.teacher_id)?.org_id
  useEffect(() => {
    if (mode === 'kdi' && tOrg) supabase.from('classes').select('id, name, org_id').eq('org_id', tOrg).order('name').then(({ data }) => setClasses(data ?? []))
  }, [mode, tOrg])
  const className = useMemo(() => new Map(classes.map(c => [c.id, c.name])), [classes])
  const pkgName = useMemo(() => new Map(pkgs.map(p => [p.family_id, p.title])), [pkgs])
  const reload = (m?: [string, boolean]) => { if (m) setMsg(m); setRk(k => k + 1) }
  const cur = rows?.find(o => o.id === open)

  async function save() {
    if (!form) return
    if (!form.teacher_id) return setErr('Chọn giáo viên.')
    if (!form.observed_on) return setErr('Chọn ngày dự.')
    const org = teachers.find(t => t.id === form.teacher_id)?.org_id ?? orgId
    const row = { org_id: org, teacher_id: form.teacher_id, observed_on: form.observed_on, class_id: form.class_id || null, topic: form.topic?.trim() || null,
      program_family: form.program_family || null, observers: form.observers?.trim() || null, result: form.result, criteria: form.criteria, note: form.note?.trim() || null, files: form.files }
    const { data, error } = form.id ? await supabase.from('teacher_observations').update(row).eq('id', form.id).select('id').single()
      : await supabase.from('teacher_observations').insert(row).select('id').single()
    if (error) return setErr(error.message)
    setForm(null); setErr(''); setOpen((data as { id: string }).id); reload([form.id ? 'Đã lưu buổi dự giờ.' : 'Đã thêm buổi dự giờ.', false])
  }
  async function del(o: Obs) {
    if (!confirm(`Xoá buổi dự giờ của ${o.teachers?.full_name ?? 'giáo viên'} ngày ${vn(o.observed_on)}?`)) return
    const { error } = await supabase.from('teacher_observations').delete().eq('id', o.id)
    if (error) return setMsg([error.message, true])
    if (o.files.length) await supabase.storage.from('cert-files').remove(o.files.map(f => f.path))
    setOpen(null); reload(['Đã xoá buổi dự giờ.', false])
  }
  const edit = (o: Obs) => { setErr(''); setForm({ id: o.id, teacher_id: o.teacher_id, observed_on: o.observed_on, class_id: o.class_id, topic: o.topic ?? '', program_family: o.program_family,
    observers: o.observers ?? '', result: o.result, criteria: { ...o.criteria }, note: o.note ?? '', files: o.files ?? [] }) }

  const cols: Col<Obs>[] = [
    { key: 't', label: 'Giáo viên', fixed: true, text: o => o.teachers?.full_name ?? '', cell: o => <b>{o.teachers?.full_name ?? '—'}</b> },
    ...(mode === 'kdi' ? [{ key: 'o', label: 'Trường', text: (o: Obs) => orgName(o.org_id), cell: (o: Obs) => orgName(o.org_id) || '—' }] : []),
    { key: 'd', label: 'Ngày dự', text: o => o.observed_on, cell: o => vn(o.observed_on) },
    { key: 'c', label: 'Lớp', text: o => className.get(o.class_id ?? '') ?? '', cell: o => className.get(o.class_id ?? '') ?? '—' },
    { key: 'tp', label: 'Chủ đề / bài dạy', text: o => o.topic ?? '', cell: o => o.topic || '—' },
    { key: 'by', label: 'Người dự giờ', text: o => o.observers ?? '', cell: o => o.observers || '—' },
    { key: 'r', label: 'Kết quả', vfirst: ['Đạt', 'Chưa đạt'], text: o => stOf(o)[0], cell: o => <span className={'pill ' + stOf(o)[1]}>{stOf(o)[0]}</span> },
  ]

  const f = form
  const pane = f ? <SplitForm title={f.id ? 'Sửa buổi dự giờ' : 'Thêm buổi dự giờ'} err={err} onCancel={() => { setForm(null); setErr('') }} onSave={save}>
    <label className="field"><span>Giáo viên *</span>
      <MultiSelect single value={f.teacher_id ? [f.teacher_id] : []} onChange={v => setForm({ ...f, teacher_id: v[0] ?? '', class_id: mode === 'kdi' ? null : f.class_id, files: v[0] === f.teacher_id ? f.files : [] })}
        options={teachers.map(t => [t.id, mode === 'kdi' ? `${t.full_name} · ${orgName(t.org_id)}` : t.full_name] as [string, string])} placeholder="Chọn giáo viên" ariaLabel="Giáo viên" /></label>
    <label className="field"><span>Gói đào tạo đã học</span><select value={f.program_family ?? ''} onChange={e => setForm({ ...f, program_family: e.target.value || null })}>
      <option value="">—</option>{pkgs.map(p => <option key={p.family_id} value={p.family_id}>{p.title}</option>)}</select></label>
    <label className="field"><span>Ngày dự *</span><input type="date" value={f.observed_on} onChange={e => setForm({ ...f, observed_on: e.target.value })} /></label>
    <label className="field"><span>Lớp</span><select value={f.class_id ?? ''} onChange={e => setForm({ ...f, class_id: e.target.value || null })} disabled={!classes.length}>
      <option value="">—</option>{classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    <label className="field s2"><span>Chủ đề / bài dạy</span><input maxLength={300} value={f.topic ?? ''} onChange={e => setForm({ ...f, topic: e.target.value })} placeholder="VD: Chủ đề STEM 3 · Xe chạy bằng sức gió" /></label>
    <label className="field s2"><span>Người dự giờ</span><input maxLength={300} value={f.observers ?? ''} onChange={e => setForm({ ...f, observers: e.target.value })} placeholder="VD: Phạm Hoà (Tổ trưởng), Ngô Quang (KDI)" /></label>
    <label className="field"><span>Kết quả</span><select value={f.result ?? ''} onChange={e => setForm({ ...f, result: (e.target.value || null) as Obs['result'] })}>
      <option value="">Chưa ghi</option><option value="pass">Đạt</option><option value="fail">Chưa đạt</option></select></label>
    {codes.length > 0 && <div className="field wide"><span>Đánh giá theo tiêu chí (tuỳ chọn)</span>
      <div className="obscrit">{codes.map(c => <label key={c.code}><span title={c.name}>{c.code} {c.name}</span>
        <select value={f.criteria[c.code] ?? ''} onChange={e => { const v = Number(e.target.value); const cr = { ...f.criteria }; if (v) cr[c.code] = v; else delete cr[c.code]; setForm({ ...f, criteria: cr }) }}>
          <option value="">—</option>{LV.map((l, i) => <option key={l} value={i + 1}>{l}</option>)}</select></label>)}</div></div>}
    <label className="field wide"><span>Nhận xét</span><textarea rows={3} maxLength={2000} value={f.note ?? ''} onChange={e => setForm({ ...f, note: e.target.value })} /></label>
    <CertFiles label="Phiếu dự giờ" files={f.files} teacherId={f.teacher_id} onChange={files => setForm(x => x && { ...x, files })} />
  </SplitForm>
    : cur ? <SplitPane title={`${cur.teachers?.full_name ?? 'Giáo viên'} · ${vn(cur.observed_on)}`} extra={<span className={'pill ' + stOf(cur)[1]}>{stOf(cur)[0]}</span>} onClose={() => setOpen(null)}
        actions={can ? <ActionBar items={[{ key: 'e', label: 'Sửa', icon: 'pencil', onClick: () => edit(cur) }, { key: 'd', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: () => del(cur) }]} /> : null}>
        <SpInfo items={[
          ...(mode === 'kdi' ? [['Trường', orgName(cur.org_id)] as [string, string]] : []),
          ['Lớp', className.get(cur.class_id ?? '') ?? ''], ['Chủ đề / bài dạy', cur.topic ?? ''], ['Gói đào tạo đã học', pkgName.get(cur.program_family ?? '') ?? ''],
          ['Người dự giờ', cur.observers ?? ''],
          ['Phiếu dự giờ', cur.files.length ? <span className="certlinks">{cur.files.map(x => <button key={x.path} type="button" className="linkbtn" onClick={() => openFile(x)}>{x.name}</button>)}</span> : ''],
        ]} />
        {Object.keys(cur.criteria).length > 0 && <SpSection title="Đánh giá theo tiêu chí">
          <DataTable<[string, number]> id="obs-crit" simple report fitCols noTools className="ttwrap" rows={Object.entries(cur.criteria)} rowKey={r => r[0]} noun="tiêu chí" cols={[
            { key: 'c', label: 'Tiêu chí', fixed: true, cell: r => `${r[0]} ${codes.find(c => c.code === r[0])?.name ?? ''}` },
            { key: 'l', label: 'Mức', w: '30%', cell: r => LV[r[1] - 1] ?? r[1] }]} />
        </SpSection>}
        {cur.note && <SpSection title="Nhận xét"><p className="obsnote">{cur.note}</p></SpSection>}
      </SplitPane>
    : null

  return <>
    {can && <HeadAction><button type="button" className="primary ttadd" onClick={() => { setOpen(null); setErr(''); setForm(blank()) }}>+ Thêm buổi dự giờ</button></HeadAction>}
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    <DataTable id={'du-gio-' + mode} fit rows={rows ?? []} rowKey={o => o.id} cols={cols} noun="buổi dự giờ" onRow={o => { setForm(null); setMsg(null); setOpen(o.id) }}
      left={<InfoTip bare>Ghi lại các buổi dự giờ giáo viên dạy STEM trên lớp: kết quả Đạt / Chưa đạt, mức theo tiêu chí năng lực (tuỳ chọn), nhận xét, phiếu dự giờ. Kết quả để tham khảo, chưa tính vào Đạt chuẩn.</InfoTip>}
      pane={pane} paneCols={['t', 'd', 'r']} selKey={form ? null : open}
      empty={rows === null ? 'Đang tải…' : 'Chưa có buổi dự giờ nào.'} />
  </>
}
