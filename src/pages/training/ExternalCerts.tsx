// Phân hệ 2 · Chứng chỉ (22/12: gộp chứng nhận KDI + chứng chỉ ngoài một bảng, tệp minh chứng 250) · Chứng chỉ ngoài (245, chốt 21/12): giáo viên đã học STEM ở đơn vị khác.
// Giáo viên hoặc trường thêm chứng chỉ → trường xác nhận, chọn loại chương trình + cấp học được dạy (hạn trống = không thời hạn)
// → KDI xác nhận nếu bật ở Quy trình phê duyệt. Đã chấp nhận, còn hạn thì tính Đạt chuẩn như chứng nhận của KDI (teacher_training_state).
import { useEffect, useRef, useState } from 'react'
import { CertView } from './Certificates'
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
export type CFile = { path: string; name: string; size: number; mime: string }
type XCert = { id: string; org_id: string; teacher_id: string; title: string; issuer: string; cert_no: string | null; issued_on: string | null; expires_on: string | null
  file_url: string | null; files: CFile[] | null; ct_codes: string[]; levels: string[]; status: St; note: string | null; school_at: string | null; kdi_at: string | null; created_at: string
  teachers: { full_name: string } | null }
/** Chứng nhận do KDI cấp (training_cert_list, 087) — chỉ xem ở đây */
type KCert = { id: string; code: string | null; status: 'pending' | 'issued' | 'revoked'; issued_on: string | null; expires_on: string | null; plan_name: string | null
  teacher_id: string; teacher_name: string; org_name: string | null; program_titles: string | null; hours: number | null }
type Mode = 'teacher' | 'school' | 'kdi'
/** Một dòng của bảng Chứng chỉ (22/12): chứng nhận KDI cấp + chứng chỉ ngoài, cột Nguồn */
type Row = { key: string; src: 'KDI' | 'Ngoài'; teacher: string; org: string; title: string; issuer: string; issued: string | null; exp: string | null; st: [string, string]; x?: XCert; k?: KCert }
const ST: Record<St, [string, string]> = { pending: ['Chờ trường xác nhận', 'warn'], await_kdi: ['Chờ KDI xác nhận', 'warn'], approved: ['Đã chấp nhận', 'good'], rejected: ['Không chấp nhận', 'bad'] }
const today = () => new Date().toISOString().slice(0, 10)
const vn = (d: string | null) => d ? new Date(d).toLocaleDateString('vi-VN') : ''
const expired = (x: XCert) => x.status === 'approved' && !!x.expires_on && x.expires_on < today()
const stOf = (x: XCert): [string, string] => expired(x) ? ['Hết hạn', 'inactive'] : ST[x.status]
const kSt = (k: KCert): [string, string] => k.status === 'revoked' ? ['Đã thu hồi', 'inactive'] : k.status === 'pending' ? ['Chờ cấp', 'warn']
  : k.expires_on && k.expires_on < today() ? ['Hết hạn', 'inactive'] : ['Còn hạn', 'good']
const SEL = 'id, org_id, teacher_id, title, issuer, cert_no, issued_on, expires_on, file_url, files, ct_codes, levels, status, note, school_at, kdi_at, created_at, teachers(full_name)'
type Form = { id: string | null; teacher_id: string; title: string; issuer: string; cert_no: string; issued_on: string; expires_on: string; file_url: string; files: CFile[] }
const blank = (teacher: string): Form => ({ id: null, teacher_id: teacher, title: '', issuer: '', cert_no: '', issued_on: '', expires_on: '', file_url: '', files: [] })
const BUCKET = 'cert-files', MAX_FILES = 5, MAX_MB = 10
const fsize = (b: number) => b >= 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`
export async function openFile(f: CFile) {
  const w = window.open('', '_blank')
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(f.path, 300)
  if (error || !data) { w?.close(); alert('Không mở được tệp: ' + (error?.message ?? '')); return }
  if (w) w.location.href = data.signedUrl; else window.open(data.signedUrl, '_blank')
}
/** Tệp minh chứng (250): ảnh / PDF, tối đa 5 tệp, mỗi tệp 10 MB; tải lên ngay khi chọn */
export function CertFiles({ files, teacherId, onChange, label }: { files: CFile[]; teacherId: string; onChange: (f: CFile[]) => void; label?: string }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const pick = useRef<HTMLInputElement>(null)
  async function add(list: FileList | null) {
    if (!list?.length) return
    if (!teacherId) return setErr('Chọn giáo viên trước khi tải tệp.')
    const out = [...files]; setErr(''); setBusy(true)
    for (const f of Array.from(list)) {
      if (out.length >= MAX_FILES) { setErr(`Tối đa ${MAX_FILES} tệp.`); break }
      if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.type)) { setErr(`"${f.name}": chỉ nhận ảnh (JPG, PNG, WEBP) hoặc PDF.`); continue }
      if (f.size > MAX_MB * 1048576) { setErr(`"${f.name}" lớn hơn ${MAX_MB} MB.`); continue }
      const path = `${teacherId}/${crypto.randomUUID()}-${f.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '-').slice(-80)}`
      const { error } = await supabase.storage.from(BUCKET).upload(path, f, { contentType: f.type })
      if (error) { setErr(`Không tải được "${f.name}": ${error.message}`); continue }
      out.push({ path, name: f.name, size: f.size, mime: f.type })
    }
    setBusy(false); onChange(out)
  }
  return <div className="field wide"><span>{label ?? "Tệp minh chứng"} (ảnh, PDF · tối đa {MAX_FILES} tệp, mỗi tệp {MAX_MB} MB)</span>
    <input ref={pick} type="file" hidden multiple accept="image/jpeg,image/png,image/webp,application/pdf" aria-label="Chọn tệp minh chứng" onChange={e => { add(e.target.files); e.target.value = '' }} />
    <div className="certfiles">
      {files.map(f => <div key={f.path} className="certfile"><b className={f.mime === 'application/pdf' ? 'pdf' : ''}>{f.mime === 'application/pdf' ? 'PDF' : 'Ảnh'}</b>
        <button type="button" className="linkbtn" onClick={() => openFile(f)} title="Mở tệp">{f.name}</button><small className="sub">{fsize(f.size)}</small>
        <button type="button" className="certfilex" aria-label={`Bỏ tệp ${f.name}`} onClick={() => onChange(files.filter(x => x.path !== f.path))}>✕</button></div>)}
      {files.length < MAX_FILES && <div className="certdrop" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); add(e.dataTransfer.files) }}>
        <button type="button" disabled={busy} onClick={() => pick.current?.click()}>{busy ? 'Đang tải…' : 'Chọn tệp…'}</button><span className="sub">hoặc kéo thả tệp vào đây</span></div>}
    </div>
    {err && <p className="warnline" role="alert">{err}</p>}
  </div>
}

/** Chứng chỉ (chốt 22/12): một bảng gồm chứng nhận KDI cấp (chỉ xem) và chứng chỉ ngoài (thêm, xác nhận).
 *  Trường, KDI: tab Chứng chỉ của Đánh giá năng lực nhà giáo; giáo viên: tab Chứng chỉ của Đào tạo của tôi. */
export function ExternalCertsPage({ orgId, teacherId, mode }: { orgId: string | null; teacherId?: string | null; mode: Mode }) {
  const [rows, setRows] = useState<XCert[] | null>(null)
  const [kdi, setKdi] = useState<KCert[] | null>(null)
  const [rk, setRk] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const [view, setView] = useState<string | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [teachers, setTeachers] = useState<{ id: string; full_name: string }[]>([])
  const [can, setCan] = useState(false)
  const [only, setOnly] = useState(mode !== 'teacher')
  const orgName = useOrgName()
  useEffect(() => {
    // 28/12: tài khoản cổng Giáo viên chưa có hồ sơ giáo viên (vd Tổ trưởng chưa được thêm ở Giáo viên): không gọi với mã rỗng
    if (mode === 'teacher' && !teacherId) { setRows([]); return }
    let q = supabase.from('external_certificates').select(SEL).order('created_at', { ascending: false })
    if (mode === 'teacher') q = q.eq('teacher_id', teacherId)
    else if (mode === 'school' && orgId) q = q.eq('org_id', orgId)
    q.then(({ data, error }) => { if (error) setMsg([/does not exist|schema cache/i.test(error.message) ? 'Hãy chạy migration 245, 250 trên Supabase.' : error.message, true]); setRows((data as unknown as XCert[]) ?? []) })
    supabase.rpc('training_cert_list', { p_mine: mode === 'teacher' }).then(({ data }) => setKdi((data as KCert[]) ?? []))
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
  const all: Row[] | null = rows && kdi ? [
    ...rows.map(x => ({ key: 'x:' + x.id, src: 'Ngoài' as const, teacher: x.teachers?.full_name ?? '', org: orgName(x.org_id), title: x.title, issuer: x.issuer, issued: x.issued_on,
      exp: x.status === 'approved' && !x.expires_on ? 'Không thời hạn' : vn(x.expires_on), st: stOf(x), x })),
    ...kdi.filter(k => mode !== 'school' || !orgId || teachers.some(t => t.id === k.teacher_id))
      .map(k => ({ key: 'k:' + k.id, src: 'KDI' as const, teacher: k.teacher_name, org: k.org_name ?? '', title: k.program_titles || k.plan_name || 'Chứng nhận đào tạo', issuer: 'KDI Education',
        issued: k.issued_on, exp: k.expires_on ? vn(k.expires_on) : 'Không thời hạn', st: kSt(k), k })),
  ] : null
  const shown = (all ?? []).filter(r => mode === 'teacher' || !only || !nWait || r.x?.status === waitKey)
  const cur = all?.find(r => r.key === open)

  async function save() {
    if (!form) return
    if (!form.teacher_id) return setErr('Chọn giáo viên.')
    if (!form.title.trim() || !form.issuer.trim()) return setErr('Nhập tên chứng chỉ và nơi cấp.')
    const org = mode === 'school' ? orgId : (await supabase.from('teachers').select('org_id').eq('id', form.teacher_id).maybeSingle()).data?.org_id
    const row = { org_id: org, teacher_id: form.teacher_id, title: form.title.trim(), issuer: form.issuer.trim(), cert_no: form.cert_no.trim() || null,
      issued_on: form.issued_on || null, expires_on: form.expires_on || null, file_url: form.file_url.trim() || null, files: form.files }
    const { data, error } = form.id ? await supabase.from('external_certificates').update(row).eq('id', form.id).select('id').single()
      : await supabase.from('external_certificates').insert(row).select('id').single()
    if (error) return setErr(error.message)
    setForm(null); setErr(''); setOpen('x:' + (data as { id: string }).id)
    reload([form.id ? 'Đã lưu chứng chỉ.' : mode === 'teacher' ? 'Đã thêm chứng chỉ, chờ trường xác nhận.' : 'Đã thêm chứng chỉ. Xác nhận ở khung bên phải.', false])
  }
  async function del(x: XCert) {
    if (!confirm(`Xoá chứng chỉ "${x.title}"?`)) return
    const { error } = await supabase.from('external_certificates').delete().eq('id', x.id)
    if (error) return setMsg([error.message, true])
    const paths = (x.files ?? []).map(f => f.path)
    if (paths.length) await supabase.storage.from(BUCKET).remove(paths)
    setOpen(null); reload(['Đã xoá chứng chỉ.', false])
  }

  if (view) return <CertView id={view} back="Chứng nhận" onBack={() => setView(null)} />
  const cols: Col<Row>[] = [
    ...(mode !== 'teacher' ? [{ key: 't', label: 'Giáo viên', fixed: true, text: (r: Row) => r.teacher, cell: (r: Row) => <b>{r.teacher || '—'}</b> }] : []),
    ...(mode === 'kdi' ? [{ key: 'o', label: 'Trường', text: (r: Row) => r.org, cell: (r: Row) => r.org || '—' }] : []),
    { key: 'title', label: 'Tên', fixed: mode === 'teacher', text: r => `${r.title} ${r.x?.cert_no ?? r.k?.code ?? ''}`, cell: r => <span title={r.x?.cert_no ?? r.k?.code ?? undefined}>{r.title}</span> },
    { key: 'src', label: 'Nguồn', text: r => r.src, cell: r => <span className={'pill certsrc' + (r.src === 'KDI' ? ' kdi' : '')}>{r.src}</span> },
    { key: 'issuer', label: 'Nơi cấp', text: r => r.issuer, cell: r => r.issuer },
    { key: 'ct', label: 'Được dạy', off: true, values: r => (r.x?.ct_codes ?? []).map(trackName), text: r => (r.x?.ct_codes ?? []).map(trackName).join(', '),
      cell: r => r.x?.ct_codes.length ? r.x.ct_codes.map(trackName).join(', ') : '—' },
    { key: 'iss', label: 'Ngày cấp', text: r => r.issued ?? '', cell: r => vn(r.issued) || '—' },
    { key: 'exp', label: 'Hạn', text: r => r.exp ?? '', cell: r => r.exp || '—' },
    { key: 'st', label: 'Trạng thái', vfirst: [ST[waitKey][0]], text: r => r.st[0], cell: r => <span className={'pill ' + r.st[1]} title={r.x?.note ?? undefined}>{r.st[0]}</span> },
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
    <CertFiles files={form.files} teacherId={form.teacher_id} onChange={files => setForm(f => f && { ...f, files })} />
    <label className="field wide"><span>Hoặc link minh chứng</span><input type="url" maxLength={1000} value={form.file_url} onChange={e => setForm({ ...form, file_url: e.target.value })} placeholder="https://… (không bắt buộc)" /></label>
  </SplitForm>
    : cur?.x ? <CertPane key={cur.key + rk} x={cur.x} mode={mode} can={can} onClose={() => setOpen(null)} onEdit={() => { const x = cur.x!; setErr(''); setForm({ id: x.id, teacher_id: x.teacher_id, title: x.title, issuer: x.issuer, cert_no: x.cert_no ?? '',
        issued_on: x.issued_on ?? '', expires_on: x.expires_on ?? '', file_url: x.file_url ?? '', files: x.files ?? [] }) }} onDelete={() => del(cur.x!)} onDone={m => reload(m)} />
    : cur?.k ? <SplitPane title={cur.title} extra={<span className={'pill ' + cur.st[1]}>{cur.st[0]}</span>} onClose={() => setOpen(null)}
        actions={cur.k.status === 'issued' ? <button type="button" className="primary" onClick={() => setView(cur.k!.id)}>Xem / In</button> : null}>
        <SpInfo items={[
          ...(mode !== 'teacher' ? [['Giáo viên', cur.teacher] as [string, string]] : []), ['Nguồn', 'KDI cấp sau đợt đào tạo'],
          ['Đợt đào tạo', cur.k.plan_name ?? ''], ['Mã', cur.k.code ?? ''], ['Giờ đào tạo', cur.k.hours ? String(cur.k.hours).replace('.', ',') : ''],
          ['Ngày cấp', vn(cur.k.issued_on)], ['Hạn', cur.exp ?? ''],
        ]} />
      </SplitPane>
    : null

  return <>
    {canAdd && <HeadAction><button type="button" className="primary ttadd" onClick={() => { setOpen(null); setErr(''); setForm(blank(mode === 'teacher' ? teacherId ?? '' : '')) }}>+ Thêm chứng chỉ ngoài</button></HeadAction>}
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    <DataTable id={'certs-' + mode} fit rows={shown} rowKey={r => r.key} cols={cols} noun="mục" onRow={r => { setForm(null); setMsg(null); setOpen(r.key) }}
      left={<>{mode !== 'teacher' && nWait > 0 && <button type="button" className={'tdd pcquick' + (only ? ' on' : '')} aria-pressed={only} onClick={() => setOnly(!only)}>{ST[waitKey][0]} · {nWait}</button>}
        <InfoTip bare>{mode === 'teacher' ? 'Chứng nhận KDI cấp sau đợt đào tạo và chứng chỉ STEM do đơn vị khác cấp. Chứng chỉ ngoài cần trường xác nhận và chọn loại chương trình anh/chị được dạy; khi được chấp nhận và còn hạn, anh/chị tính là đạt chuẩn như học gói đào tạo của KDI.'
          : mode === 'school' ? 'Chứng nhận KDI cấp (chỉ xem; cấp, thu hồi ở Tổ chức đào tạo › Đánh giá và kết quả) và chứng chỉ ngoài: giáo viên đã học STEM ở đơn vị khác, trường xác nhận và chọn loại chương trình, cấp học được dạy. Hạn trống là không thời hạn. Đã chấp nhận, còn hạn thì giáo viên tính là Đạt chuẩn. KDI xác nhận thêm nếu bật ở Quy trình phê duyệt.'
          : 'Chứng nhận KDI cấp và chứng chỉ ngoài của mọi trường. Chứng chỉ ngoài trường đã xác nhận chờ KDI xác nhận khi bật ở Quy trình phê duyệt › Chứng chỉ ngoài.'}</InfoTip></>}
      pane={pane} paneCols={mode === 'teacher' ? ['title', 'src', 'st'] : ['t', 'title', 'st']} selKey={form ? null : open}
      empty={all === null ? 'Đang tải…' : 'Chưa có chứng nhận, chứng chỉ nào.'} />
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
      ['Minh chứng', (x.files?.length || x.file_url) ? <span className="certlinks">{(x.files ?? []).map(f => <button key={f.path} type="button" className="linkbtn" onClick={() => openFile(f)}>{f.name}</button>)}
        {x.file_url && <a href={x.file_url} target="_blank" rel="noreferrer">Mở link</a>}</span> : ''],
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
