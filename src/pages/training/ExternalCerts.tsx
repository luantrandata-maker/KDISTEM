// Phân hệ 2 · Chứng chỉ ngoài (245, chốt 21/12): giáo viên đã học STEM ở đơn vị khác.
// Giáo viên hoặc trường thêm chứng chỉ → trường xác nhận, chọn loại chương trình + cấp học được dạy (hạn trống = không thời hạn)
// → KDI xác nhận nếu bật ở Quy trình phê duyệt. Đã chấp nhận, còn hạn thì tính Đạt chuẩn như chứng nhận của KDI (teacher_training_state).
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { DataTable, type Col } from '../../components/DataTable'
import { SplitForm, SplitPane, SpInfo, SpSection } from '../../components/SplitPane'
import { HeadAction } from '../../components/PageFrame'
import { MultiSelect } from '../../components/MultiSelect'
import { ActionBar } from '../../components/ActionBar'
import { TrackName } from '../../components/TrackName'
import { InfoTip } from '../../components/InfoTip'
import { trackName, useStemTracks } from '../../lib/stemTracks'
import { useEduLevels } from '../../lib/eduLevels'
import { useOrgName } from '../../components/OrgScope'
import { WfEdit, WfFacts, WfHead } from '../approvals/WfFacts'

type St = 'pending' | 'await_kdi' | 'approved' | 'rejected'
type XCert = { id: string; org_id: string; teacher_id: string; title: string; issuer: string; cert_no: string | null; issued_on: string | null; expires_on: string | null
  file_url: string | null; ct_codes: string[]; levels: string[]; status: St; note: string | null; school_at: string | null; kdi_at: string | null; created_at: string
  teachers: { full_name: string } | null }
type Mode = 'teacher' | 'school' | 'kdi'
const ST: Record<St, [string, string]> = { pending: ['Chờ trường xác nhận', 'warn'], await_kdi: ['Chờ KDI xác nhận', 'warn'], approved: ['Đã chấp nhận', 'good'], rejected: ['Không chấp nhận', 'bad'] }
const today = () => new Date().toISOString().slice(0, 10)
const vn = (d: string | null) => d ? new Date(d).toLocaleDateString('vi-VN') : ''
const expired = (x: XCert) => x.status === 'approved' && !!x.expires_on && x.expires_on < today()
const stOf = (x: XCert): [string, string] => expired(x) ? ['Hết hạn', 'inactive'] : ST[x.status]
const SEL = 'id, org_id, teacher_id, title, issuer, cert_no, issued_on, expires_on, file_url, ct_codes, levels, status, note, school_at, kdi_at, created_at, teachers(full_name)'
type Form = { id: string | null; teacher_id: string; title: string; issuer: string; cert_no: string; issued_on: string; expires_on: string; file_url: string }
const blank = (teacher: string): Form => ({ id: null, teacher_id: teacher, title: '', issuer: '', cert_no: '', issued_on: '', expires_on: '', file_url: '' })

export function ExternalCertsPage({ orgId, teacherId, mode }: { orgId: string | null; teacherId?: string | null; mode: Mode }) {
  const [rows, setRows] = useState<XCert[] | null>(null)
  const [rk, setRk] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [teachers, setTeachers] = useState<{ id: string; full_name: string }[]>([])
  const [can, setCan] = useState(false)
  const [only, setOnly] = useState(mode !== 'teacher')
  const orgName = useOrgName()
  useEffect(() => {
    let q = supabase.from('external_certificates').select(SEL).order('created_at', { ascending: false })
    if (mode === 'teacher') q = q.eq('teacher_id', teacherId ?? '')
    else if (mode === 'school' && orgId) q = q.eq('org_id', orgId)
    q.then(({ data, error }) => { if (error) setMsg([/does not exist|schema cache/i.test(error.message) ? 'Hãy chạy migration 245 trên Supabase.' : error.message, true]); setRows((data as unknown as XCert[]) ?? []) })
  }, [rk, orgId, teacherId, mode])
  useEffect(() => {
    if (mode === 'school' && orgId) {
      supabase.from('teachers').select('id, full_name').eq('org_id', orgId).eq('status', 'active').order('full_name').then(({ data }) => setTeachers(data ?? []))
      supabase.rpc('training_can_write', { p_org: orgId }).then(({ data }) => setCan(!!data))
    } else if (mode === 'kdi') supabase.rpc('ext_cert_kdi_can').then(({ data }) => setCan(!!data))
    else setCan(!!teacherId)
  }, [mode, orgId, teacherId])

  const reload = (m?: [string, boolean]) => { if (m) setMsg(m); setRk(k => k + 1) }
  const waitKey: St = mode === 'kdi' ? 'await_kdi' : 'pending'
  const nWait = (rows ?? []).filter(x => x.status === waitKey).length
  const shown = (rows ?? []).filter(x => mode === 'teacher' || !only || !nWait || x.status === waitKey)
  const cur = rows?.find(x => x.id === open)

  async function save() {
    if (!form) return
    if (!form.teacher_id) return setErr('Chọn giáo viên.')
    if (!form.title.trim() || !form.issuer.trim()) return setErr('Nhập tên chứng chỉ và nơi cấp.')
    const org = mode === 'school' ? orgId : (await supabase.from('teachers').select('org_id').eq('id', form.teacher_id).maybeSingle()).data?.org_id
    const row = { org_id: org, teacher_id: form.teacher_id, title: form.title.trim(), issuer: form.issuer.trim(), cert_no: form.cert_no.trim() || null,
      issued_on: form.issued_on || null, expires_on: form.expires_on || null, file_url: form.file_url.trim() || null }
    const { data, error } = form.id ? await supabase.from('external_certificates').update(row).eq('id', form.id).select('id').single()
      : await supabase.from('external_certificates').insert(row).select('id').single()
    if (error) return setErr(error.message)
    setForm(null); setErr(''); setOpen((data as { id: string }).id)
    reload([form.id ? 'Đã lưu chứng chỉ.' : mode === 'teacher' ? 'Đã thêm chứng chỉ, chờ trường xác nhận.' : 'Đã thêm chứng chỉ. Xác nhận ở khung bên phải.', false])
  }
  async function del(x: XCert) {
    if (!confirm(`Xoá chứng chỉ "${x.title}"?`)) return
    const { error } = await supabase.from('external_certificates').delete().eq('id', x.id)
    if (error) return setMsg([error.message, true])
    setOpen(null); reload(['Đã xoá chứng chỉ.', false])
  }

  const cols: Col<XCert>[] = [
    ...(mode !== 'teacher' ? [{ key: 't', label: 'Giáo viên', fixed: true, text: (x: XCert) => x.teachers?.full_name ?? '', cell: (x: XCert) => <b>{x.teachers?.full_name ?? '—'}</b> }] : []),
    ...(mode === 'kdi' ? [{ key: 'o', label: 'Trường', text: (x: XCert) => orgName(x.org_id), cell: (x: XCert) => orgName(x.org_id) || '—' }] : []),
    { key: 'title', label: 'Chứng chỉ', fixed: mode === 'teacher', text: x => `${x.title} ${x.cert_no ?? ''}`, cell: x => <span title={x.cert_no ?? undefined}>{x.title}</span> },
    { key: 'issuer', label: 'Nơi cấp', text: x => x.issuer, cell: x => x.issuer },
    { key: 'ct', label: 'Được dạy', values: x => x.ct_codes.map(trackName), text: x => x.ct_codes.map(trackName).join(', '),
      cell: x => x.ct_codes.length ? x.ct_codes.map(trackName).join(', ') : '—' },
    { key: 'exp', label: 'Hạn', text: x => x.expires_on ?? '', cell: x => x.status === 'approved' ? (x.expires_on ? vn(x.expires_on) : 'Không thời hạn') : (vn(x.expires_on) || '—') },
    { key: 'st', label: 'Trạng thái', vfirst: [ST[waitKey][0]], text: x => stOf(x)[0], cell: x => <span className={'pill ' + stOf(x)[1]} title={x.note ?? undefined}>{stOf(x)[0]}</span> },
  ]

  const canAdd = can && mode !== 'kdi'
  const pane = form ? <SplitForm title={form.id ? 'Sửa chứng chỉ' : 'Thêm chứng chỉ ngoài'} err={err} onCancel={() => { setForm(null); setErr('') }} onSave={save}>
    {mode === 'school' && <label className="field"><span>Giáo viên *</span>
      <MultiSelect single value={form.teacher_id ? [form.teacher_id] : []} onChange={v => setForm({ ...form, teacher_id: v[0] ?? '' })} options={teachers.map(t => [t.id, t.full_name] as [string, string])} placeholder="Chọn giáo viên" ariaLabel="Giáo viên" /></label>}
    <label className="field s2"><span>Tên chứng chỉ *</span><input maxLength={300} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="VD: Bồi dưỡng giáo viên dạy STEM tiểu học" /></label>
    <label className="field"><span>Nơi cấp *</span><input maxLength={300} value={form.issuer} onChange={e => setForm({ ...form, issuer: e.target.value })} /></label>
    <label className="field"><span>Số chứng chỉ</span><input maxLength={100} value={form.cert_no} onChange={e => setForm({ ...form, cert_no: e.target.value })} /></label>
    <label className="field"><span>Ngày cấp</span><input type="date" value={form.issued_on} onChange={e => setForm({ ...form, issued_on: e.target.value })} /></label>
    <label className="field"><span>Hạn</span><input type="date" value={form.expires_on} onChange={e => setForm({ ...form, expires_on: e.target.value })} /></label>
    <label className="field wide"><span>Link minh chứng (ảnh, PDF)</span><input type="url" maxLength={1000} value={form.file_url} onChange={e => setForm({ ...form, file_url: e.target.value })} placeholder="https://…" /></label>
  </SplitForm>
    : cur ? <CertPane key={cur.id + rk} x={cur} mode={mode} can={can} onClose={() => setOpen(null)} onEdit={() => { setErr(''); setForm({ id: cur.id, teacher_id: cur.teacher_id, title: cur.title, issuer: cur.issuer, cert_no: cur.cert_no ?? '',
        issued_on: cur.issued_on ?? '', expires_on: cur.expires_on ?? '', file_url: cur.file_url ?? '' }) }} onDelete={() => del(cur)} onDone={m => reload(m)} />
    : null

  return <>
    {canAdd && <HeadAction><button type="button" className="primary ttadd" onClick={() => { setOpen(null); setErr(''); setForm(blank(mode === 'teacher' ? teacherId ?? '' : '')) }}>+ Thêm chứng chỉ</button></HeadAction>}
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    <DataTable id={'ext-certs-' + mode} fit rows={shown} rowKey={x => x.id} cols={cols} noun="chứng chỉ" onRow={x => { setForm(null); setMsg(null); setOpen(x.id) }}
      left={<>{mode !== 'teacher' && nWait > 0 && <button type="button" className={'tdd pcquick' + (only ? ' on' : '')} aria-pressed={only} onClick={() => setOnly(!only)}>{ST[waitKey][0]} · {nWait}</button>}
        <InfoTip bare>{mode === 'teacher' ? 'Chứng chỉ STEM do đơn vị khác cấp. Trường xác nhận và chọn loại chương trình anh/chị được dạy; khi được chấp nhận và còn hạn, anh/chị tính là đạt chuẩn như học gói đào tạo của KDI.'
          : mode === 'school' ? 'Giáo viên đã học STEM ở đơn vị khác: trường xác nhận chứng chỉ và chọn loại chương trình, cấp học được dạy. Hạn trống là không thời hạn. Đã chấp nhận, còn hạn thì giáo viên tính là Đạt chuẩn. KDI xác nhận thêm nếu bật ở Quy trình phê duyệt.'
          : 'Chứng chỉ ngoài trường đã xác nhận, chờ KDI xác nhận (bật / tắt ở Quy trình phê duyệt › Chứng chỉ ngoài).'}</InfoTip></>}
      pane={pane} paneCols={mode === 'teacher' ? ['title', 'st'] : ['t', 'title', 'st']} selKey={form ? null : open}
      empty={rows === null ? 'Đang tải…' : mode === 'teacher' ? 'Chưa có chứng chỉ ngoài.' : 'Chưa có chứng chỉ ngoài nào.'} />
  </>
}

function CertPane({ x, mode, can, onClose, onEdit, onDelete, onDone }: { x: XCert; mode: Mode; can: boolean; onClose: () => void; onEdit: () => void; onDelete: () => void
  onDone: (m: [string, boolean]) => void }) {
  const { codes } = useStemTracks()
  const { levels } = useEduLevels()
  const [ct, setCt] = useState<string[]>(x.ct_codes)
  const [lv, setLv] = useState<string[]>(x.levels)
  const [exp, setExp] = useState(x.expires_on ?? '')
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const schoolCan = mode === 'school' && can
  const ownerEdit = x.status === 'pending' && can && mode !== 'kdi'
  async function call(fn: string, args: Record<string, unknown>, ok: string) {
    setBusy(true); setErr('')
    const { error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error) return setErr(error.message)
    onDone([ok, false])
  }
  const decideSchool = (ok: boolean) => call('ext_cert_school_decide', { p_id: x.id, p_ok: ok, p_ct_codes: ct, p_levels: lv, p_expires: exp || null, p_note: ok ? null : note },
    ok ? `Đã chấp nhận chứng chỉ của ${x.teachers?.full_name ?? 'giáo viên'}.` : 'Đã không chấp nhận chứng chỉ.')
  const decideKdi = (ok: boolean) => call('ext_cert_kdi_decide', { p_id: x.id, p_ok: ok, p_note: ok ? null : note }, ok ? 'KDI đã xác nhận chứng chỉ.' : 'KDI không chấp nhận chứng chỉ.')
  return <SplitPane title={x.title} extra={<span className={'pill ' + stOf(x)[1]}>{stOf(x)[0]}</span>} onClose={onClose}
    actions={<>
      {schoolCan && x.status !== 'pending' && <button type="button" disabled={busy} onClick={() => call('ext_cert_reopen', { p_id: x.id }, 'Đã mở lại chứng chỉ để xác nhận lại.')}>Mở lại</button>}
      {ownerEdit && <ActionBar items={[{ key: 'e', label: 'Sửa', icon: 'pencil', onClick: onEdit }, { key: 'd', label: 'Xoá', icon: 'trash', onClick: onDelete }]} />}
    </>}>
    {err && <p className="msg" role="alert">{err}</p>}
    <SpInfo items={[
      ...(mode !== 'teacher' ? [['Giáo viên', x.teachers?.full_name ?? '—'] as [string, string]] : []),
      ['Nơi cấp', x.issuer], ['Số chứng chỉ', x.cert_no ?? ''], ['Ngày cấp', vn(x.issued_on)],
      ['Hạn', x.status === 'approved' && !x.expires_on ? 'Không thời hạn' : vn(x.expires_on)],
      ['Minh chứng', x.file_url ? <a href={x.file_url} target="_blank" rel="noreferrer">Mở link</a> : ''],
      ['Được dạy', x.ct_codes.length ? <>{x.ct_codes.map(c => <span key={c} style={{ marginRight: 8 }}><TrackName code={c} /></span>)}</> : ''],
      ['Cấp học', x.levels.length ? levels.filter(l => x.levels.includes(l.code)).map(l => l.name).join(', ') : x.ct_codes.length ? 'Mọi cấp' : ''],
      ...(x.note ? [[x.status === 'rejected' ? 'Lý do không chấp nhận' : 'Ghi chú', x.note] as [string, string]] : []),
    ]} />
    {schoolCan && x.status === 'pending' && <SpSection title="Trường xác nhận">
      <div className="formgrid">
        <label className="field"><span>Loại chương trình được dạy *</span><MultiSelect value={ct} onChange={setCt} options={codes.map(c => [c, trackName(c)] as [string, string])} placeholder="Chọn loại chương trình" ariaLabel="Loại chương trình được dạy" show={3} /></label>
        <label className="field"><span>Cấp học</span><MultiSelect value={lv} onChange={setLv} options={levels.map(l => [l.code, l.name] as [string, string])} placeholder="Mọi cấp" ariaLabel="Cấp học" /></label>
        <label className="field"><span>Hạn</span><input type="date" value={exp} onChange={e => setExp(e.target.value)} title="Để trống là không thời hạn" /></label>
      </div>
      {note !== null && <label className="field"><span>Lý do không chấp nhận *</span><textarea rows={2} autoFocus value={note} onChange={e => setNote(e.target.value)} /></label>}
      <div className="tools">{note === null ? <>
        <button type="button" className="primary" disabled={busy || !ct.length} onClick={() => decideSchool(true)}>Chấp nhận</button>
        <button type="button" className="danger" disabled={busy} onClick={() => setNote('')}>Không chấp nhận</button></> : <>
        <button type="button" onClick={() => setNote(null)}>Huỷ</button>
        <button type="button" className="danger" disabled={busy || !note.trim()} onClick={() => decideSchool(false)}>Không chấp nhận</button></>}</div>
    </SpSection>}
    {mode === 'kdi' && can && x.status === 'await_kdi' && <SpSection title="KDI xác nhận">
      {note !== null && <label className="field"><span>Lý do không chấp nhận *</span><textarea rows={2} autoFocus value={note} onChange={e => setNote(e.target.value)} /></label>}
      <div className="tools">{note === null ? <>
        <button type="button" className="primary" disabled={busy} onClick={() => decideKdi(true)}>Xác nhận</button>
        <button type="button" className="danger" disabled={busy} onClick={() => setNote('')}>Không chấp nhận</button></> : <>
        <button type="button" onClick={() => setNote(null)}>Huỷ</button>
        <button type="button" className="danger" disabled={busy || !note.trim()} onClick={() => decideKdi(false)}>Không chấp nhận</button></>}</div>
    </SpSection>}
  </SplitPane>
}

/** Thẻ "Chứng chỉ ngoài" ở Quy trình phê duyệt (chỉ KDI): bật / tắt bước KDI xác nhận sau trường (mặc định tắt) */
/** Thẻ "Chứng chỉ ngoài" ở Quy trình phê duyệt (245, chỉ KDI thấy): bật / tắt bước KDI xác nhận sau khi trường xác nhận */
export function ExternalCertCard() {
  const [on, setOn] = useState<boolean | null>(null)
  const [can, setCan] = useState(false)
  const [edit, setEdit] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const load = () => supabase.from('external_cert_settings').select('kdi_confirm').eq('id', 1).maybeSingle().then(({ data }) => setOn(!!(data as { kdi_confirm: boolean } | null)?.kdi_confirm))
  useEffect(() => { load(); supabase.rpc('ext_cert_kdi_can').then(({ data }) => setCan(!!data)) }, [])
  if (on === null) return null
  async function save() {
    if (edit === null) return
    if (on && !edit && !confirm('Tắt bước KDI xác nhận?\n\nChứng chỉ đang chờ KDI xác nhận sẽ được chấp nhận luôn.')) return
    setBusy(true)
    const { error } = await supabase.rpc('ext_cert_setting_save', { p_on: edit })
    setBusy(false)
    if (error) return setErr(error.message)
    setEdit(null); setErr(''); load()
  }
  return <section className={'panel wf' + (edit !== null ? ' wfediting' : '')}>
    <WfHead title="Chứng chỉ ngoài" source="KDI thiết lập" need={edit !== null ? null : on}
      actions={edit !== null ? <><button type="button" disabled={busy} onClick={() => { setEdit(null); setErr('') }}>Huỷ</button><button type="button" className="primary" disabled={busy} onClick={save}>Lưu</button></>
        : can && <WfEdit onClick={() => setEdit(on)} />} />
    {edit !== null ? <div className="wfrev">
      <label><input type="checkbox" checked={edit} onChange={e => setEdit(e.target.checked)} /> KDI xác nhận sau khi trường xác nhận</label>
    </div> : <WfFacts need={on} who="Trường, rồi KDI" off="Trường xác nhận là được dạy" />}
    {err && <p className="warnline" role="alert">{err}</p>}
  </section>
}
