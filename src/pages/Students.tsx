// Học sinh (chốt 15/12, theo CLAUDE.md): bảng chuẩn có cây Khối › Lớp bên trái (thay ô chọn lớp và phân trang),
// khung chia đôi: bấm dòng → chi tiết học sinh ở khung phải (thông tin, trạng thái một lần bấm, Đồng ý & dữ liệu cá nhân), thêm / sửa trong khung phải.
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { myOrgId } from '../lib/org'
import ImportExcel from '../components/ImportExcel'
import { type Year, sameSchoolYear } from '../lib/year'
import StudentPrivacy, { type Consent, ConsentBadge, loadConsents, CONSENT_COLS, importConsents, printConsentForms } from './StudentPrivacy'
import { norm, importSummary, downloadXlsx, type Column } from '../lib/sheet'
import { DataTable, type Col } from '../components/DataTable'
import { HeadAction } from '../components/PageFrame'
import { SplitPane, SplitForm, SpInfo } from '../components/SplitPane'
import { ActionBar } from '../components/ActionBar'
import { StatusSwitch, type StatusStep } from '../components/StatusSwitch'
import { MoreMenu } from '../components/MoreMenu'
import { InfoTip } from '../components/InfoTip'
import { groupTable, useGroupSel } from '../components/GroupTree'

const COLS: Column[] = [
  { key: 'code', label: 'Mã học sinh', aliases: ['Mã HS', 'Ma hoc sinh', 'MSHS'] },
  { key: 'name', label: 'Họ tên', aliases: ['Họ và tên', 'Tên học sinh'], required: true, width: 28 },
  { key: 'cls', label: 'Lớp', aliases: ['Tên lớp'], required: true },
]

type St = { id: string; full_name: string; student_code: string | null; class_id: string | null; status: string; classes: { name: string; grade: number; year_id: string | null } | null }
const STATUS: Record<string, string> = { studying: 'Đang học', transferred: 'Chuyển trường', graduated: 'Đã tốt nghiệp', erased: 'Đã xoá dữ liệu' }
const ERASED = 'erased'   // 039: đã xoá dữ liệu cá nhân
type Cls = { id: string; name: string; grade: number; year_id: string | null }
type Form = { id?: string; full_name: string; student_code: string; class_id: string }
const pillOf = (s: St) => <span className={'pill ' + (s.status === 'studying' ? 'good' : 'inactive')}>{STATUS[s.status] ?? s.status}</span>

export default function Students({ orgId, year, years = [] }: { orgId?: string | null; year?: Year | null; years?: Year[] }) {
  const [org, setOrg] = useState<string | null>(null)
  const [rows, setRows] = useState<St[]>([])
  const [classes, setClasses] = useState<Cls[]>([])
  const [loaded, setLoaded] = useState(false)
  const [form, setForm] = useState<Form | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [privacy, setPrivacy] = useState(false)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [consents, setConsents] = useState<Record<string, Consent>>({})
  const [school, setSchool] = useState('')
  const [sel, setSel] = useGroupSel('students')

  async function load() {
    const o = orgId ?? await myOrgId(); setOrg(o)
    const [s, c, n] = await Promise.all([
      supabase.from('students').select('id, full_name, student_code, class_id, status, classes(name, grade, year_id)').eq('org_id', o).order('full_name'),
      supabase.from('classes').select('id, name, grade, year_id').eq('org_id', o).order('name'),
      supabase.from('organizations').select('name').eq('id', o).maybeSingle(),
    ])
    setRows((s.data as unknown as St[]) ?? []); setClasses((c.data as Cls[]) ?? []); setSchool((n.data as { name: string } | null)?.name ?? '')
    setConsents(await loadConsents()); setLoaded(true)
  }
  useEffect(() => { load() }, [orgId])   // eslint-disable-line react-hooks/exhaustive-deps

  const yClasses = classes.filter(c => sameSchoolYear(years, c.year_id, year ?? null))
  // Học sinh của lớp thuộc năm học đang chọn; học sinh chưa xếp lớp vẫn hiện (nhánh "Chưa xếp lớp")
  const all = rows.filter(r => !r.classes || sameSchoolYear(years, r.classes.year_id, year ?? null))
  const note = msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>

  async function save() {
    if (!form || !org) return
    if (!form.full_name.trim()) return setMsg(['Nhập họ tên.', true])
    const body = { full_name: form.full_name.trim(), student_code: form.student_code.trim() || null, class_id: form.class_id || null }
    const { data, error } = form.id
      ? await supabase.from('students').update(body).eq('id', form.id).select('id')
      : await supabase.from('students').insert({ ...body, org_id: org }).select('id')
    if (error) return setMsg([error.message, true])
    setForm(null); setMsg(null); if (data?.[0]) setOpen((data[0] as { id: string }).id); load()
  }
  async function remove(s: St) {
    if (!confirm(`Xoá học sinh ${s.full_name}?`)) return
    const { error } = await supabase.from('students').delete().eq('id', s.id)
    if (error) return setMsg([error.message, true])
    setOpen(null); load()
  }
  async function setStatus(s: St, status: string) {
    const { error } = await supabase.from('students').update({ status }).eq('id', s.id)
    if (error) return error.message
    load()
  }
  async function importRecords(recs: (Record<string, string> & { _line: number })[]) {
    // Lớp của năm học đang chọn được ưu tiên khi trùng tên với lớp năm cũ
    const short = (n: string) => norm(n.replace(/^lớp\s*/i, ''))
    const ordered = [...classes.filter(c => !sameSchoolYear(years, c.year_id, year ?? null)), ...yClasses]
    const byName = new Map(ordered.map(c => [short(c.name), c.id]))
    const byCode = new Map(rows.filter(r => r.student_code).map(r => [r.student_code!, r]))
    const bad: string[] = []; const newCls: string[] = []; let moved = 0
    // Lớp chưa có: tạo trong năm học đang chọn (khối lấy từ tên lớp, vd 6A1 → 6)
    for (const r of recs) {
      const k = short(r.cls ?? '')
      if (!k || byName.has(k)) continue
      const m = r.cls.match(/(\d{1,2})/); const grade = m ? Number(m[1]) : NaN
      if (!(grade >= 1 && grade <= 12)) continue
      const { data, error } = await supabase.from('classes').insert({ org_id: org, year_id: year?.id ?? null, name: r.cls.trim(), grade }).select('id').single()
      if (!error && data) { byName.set(k, data.id); newCls.push(r.cls.trim()) }
    }
    const seen = new Set<string>()
    const list: { org_id: string | null; student_code: string | null; full_name: string; class_id: string }[] = []
    for (const r of recs) {
      const cid = byName.get(short(r.cls ?? ''))
      if (!r.name) { bad.push(`dòng ${r._line}: thiếu họ tên`); continue }
      if (!cid) { bad.push(`dòng ${r._line}: không có lớp "${r.cls}" (không rõ khối để tạo)`); continue }
      if (r.code && seen.has(r.code)) { bad.push(`dòng ${r._line}: mã ${r.code} lặp lại trong file`); continue }
      if (r.code) seen.add(r.code)
      const old = r.code ? byCode.get(r.code) : undefined
      if (old) {   // HS đã có (cùng mã): cập nhật họ tên, lớp — dùng khi lên lớp đầu năm
        if (old.class_id !== cid || old.full_name !== r.name) {
          const { error } = await supabase.from('students').update({ full_name: r.name, class_id: cid }).eq('id', old.id)
          if (error) bad.push(`dòng ${r._line}: ${error.message}`); else moved++
        }
        continue
      }
      list.push({ org_id: org, student_code: r.code || null, full_name: r.name, class_id: cid })
    }
    if (list.length) { const { error } = await supabase.from('students').insert(list); if (error) return 'Không nhập được: ' + error.message }
    load()
    return importSummary(list.length, 'học sinh mới', bad) + (moved ? ` Cập nhật lớp/họ tên ${moved} học sinh đã có.` : '')
      + (newCls.length ? ` Đã tạo ${newCls.length} lớp mới: ${newCls.slice(0, 6).join(', ')}${newCls.length > 6 ? '…' : ''}.` : '')
  }

  const cur = open ? rows.find(r => r.id === open) : undefined
  // Trạng thái một lần bấm: Đang học → Chuyển trường / Tốt nghiệp; trạng thái khác → Học lại
  const steps: StatusStep[] = !cur || cur.status === ERASED ? [] : cur.status === 'studying'
    ? [{ label: 'Chuyển trường', tone: 'stop', confirm: `Ghi ${cur.full_name} chuyển trường?`, run: () => setStatus(cur, 'transferred') },
      { label: 'Tốt nghiệp', tone: 'stop', confirm: `Ghi ${cur.full_name} đã tốt nghiệp?`, run: () => setStatus(cur, 'graduated') }]
    : [{ label: 'Học lại', run: () => setStatus(cur, 'studying') }]
  const pane = form
    ? <SplitForm title={form.id ? 'Sửa học sinh' : 'Thêm học sinh'} onCancel={() => { setForm(null); setMsg(null) }} onSave={save} err={msg?.[1] ? msg[0] : null}>
      <label className="field"><span>Họ và tên *</span><input required autoFocus value={form.full_name} onChange={e => setForm({ ...form, full_name: e.target.value })} /></label>
      <label className="field"><span>Mã học sinh</span><input value={form.student_code} onChange={e => setForm({ ...form, student_code: e.target.value })} /></label>
      <label className="field"><span>Lớp</span><select value={form.class_id} onChange={e => setForm({ ...form, class_id: e.target.value })}>
        <option value="">— Chưa xếp lớp —</option>{yClasses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    </SplitForm>
    : cur ? <SplitPane title={cur.full_name} onClose={() => { setOpen(null); setPrivacy(false); setMsg(null) }}
      actions={<><StatusSwitch now={STATUS[cur.status] ?? cur.status} tone={cur.status === 'studying' ? 'ok' : 'off'} steps={steps} onError={m => setMsg([m, true])} />
        <ActionBar items={[cur.status !== ERASED && { key: 'priv', label: 'Đồng ý & dữ liệu', onClick: () => setPrivacy(true) },
          { key: 'edit', label: 'Sửa', icon: 'pencil', onClick: () => { setMsg(null); setForm({ id: cur.id, full_name: cur.full_name, student_code: cur.student_code ?? '', class_id: cur.class_id ?? '' }) } },
          { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: () => remove(cur) }]} /></>}>
      <SpInfo items={[['Mã học sinh', cur.student_code], ['Lớp', cur.classes?.name ?? 'Chưa xếp lớp'], ['Khối', cur.classes ? String(cur.classes.grade) : ''],
        ['Đồng ý của cha mẹ', cur.status === ERASED ? '' : <ConsentBadge c={consents[cur.id]} />]]} />
      {privacy && <StudentPrivacy s={cur} consent={consents[cur.id]} canErase onClose={() => setPrivacy(false)} onChanged={load} />}
    </SplitPane>
    : null

  const active = all.filter(r => r.status === 'studying')
  // Ít cột: chia bề ngang theo tỉ lệ (w), không để cột Học sinh ăn hết chỗ trống (CLAUDE.md §3)
  const cols: Col<St>[] = [
    { key: 'name', label: 'Học sinh', fixed: true, w: '34%', text: s => s.full_name + ' ' + (s.student_code ?? ''), cell: s => <b title={s.student_code ?? undefined}>{s.full_name}</b> },
    { key: 'code', label: 'Mã học sinh', w: '14%', text: s => s.student_code ?? '', cell: s => s.student_code || '—' },
    // đã chọn một lớp trên cây thì cột Lớp thừa: ẩn (chốt 16/12)
    ...(String(sel).startsWith('b:') ? [] : [{ key: 'cls', label: 'Lớp', w: '12%', text: s => s.classes?.name ?? '', cell: s => s.classes?.name ?? '—' } as Col<St>]),
    { key: 'st', label: 'Trạng thái', w: '18%', text: s => STATUS[s.status] ?? s.status, cell: pillOf },
    { key: 'cs', label: 'Đồng ý PH', w: '18%', text: s => consents[s.id] ? 'Đã có' : 'Chưa có', cell: s => s.status === ERASED ? '—' : <ConsentBadge c={consents[s.id]} /> },
  ]
  const tree = groupTable<St>(s => [s.classes ? String(s.classes.grade) : '', s.classes?.name], { sel, onSel: setSel, label: 'Khối › Lớp', unit: 'học sinh' },
    { label1: k => 'Khối ' + k, none: 'Chưa xếp lớp', sort2: k => k })
  return <>
    <HeadAction>
      <MoreMenu>{/* 25/12: nhập file vào ⋯ để hàng công cụ một dòng */}<ImportExcel inMenu label="Nhập từ file" columns={COLS} template="mau-nhap-hoc-sinh" sample={[['HS6A001', 'Nguyễn Minh Anh', yClasses[0]?.name ?? '6A1']]}
        onRecords={importRecords} onMessage={(m, e) => setMsg([m, !!e])} /><ImportExcel inMenu label="Nhập đồng ý PH" templateLabel="Mẫu đồng ý PH" columns={CONSENT_COLS} template="mau-dong-y-phu-huynh"
        sample={active.filter(r => !consents[r.id]).map(r => [r.student_code ?? '', r.full_name, '', 'Mẹ', '', '', 'Giấy có chữ ký'])}
        onRecords={async recs => { const m = await importConsents(recs, rows, consents); load(); return m }} onMessage={(m, e) => setMsg([m, !!e])} />
        <button type="button" disabled={!all.length} onClick={() => downloadXlsx('danh-sach-hoc-sinh', [...COLS, { key: 'st', label: 'Trạng thái' }], all.map(r => [r.student_code, r.full_name, r.classes?.name, STATUS[r.status] ?? r.status]))}>Xuất Excel</button>
        <button type="button" disabled={!active.length} onClick={() => { if (!printConsentForms(school, active)) setMsg(['Trình duyệt chặn cửa sổ in — cho phép cửa sổ bật lên.', true]) }}>In giấy đồng ý</button>
      </MoreMenu>
      <button type="button" className="primary ttadd" onClick={() => { setMsg(null); setForm({ full_name: '', student_code: '', class_id: yClasses[0]?.id ?? '' }) }}>+ Thêm học sinh</button>
    </HeadAction>
    {!(form && msg?.[1]) && note}
    <DataTable fit id="students-v2" rows={all} rowKey={s => s.id} cols={cols} noun="học sinh" tree={tree} onRow={s => { setMsg(null); setForm(null); setPrivacy(false); setOpen(s.id) }}
      pane={pane} paneCols={['name', 'cls', 'st']} selKey={form && !form.id ? null : open}
      left={<InfoTip bare left>Đồng ý của cha mẹ: {active.filter(r => consents[r.id]).length}/{active.length} học sinh đang học đã có. Bấm ⋯ › In giấy đồng ý để phát cho phụ huynh ký; thu lại thì Nhập đồng ý PH (file mẫu có sẵn học sinh chưa có đồng ý).</InfoTip>}
      empty={!loaded ? 'Đang tải…' : 'Không có học sinh phù hợp.'} />
  </>
}
