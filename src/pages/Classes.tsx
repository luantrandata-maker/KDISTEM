// Lớp học (chốt 15/12, theo CLAUDE.md): khung chia đôi, bấm dòng → chi tiết lớp ở khung phải (thông tin, GV STEM được phân công, học sinh).
// Loại chương trình của lớp KHÔNG nhập tay nữa: tự theo gói của trường ở khối (khối đã có phân phối ban hành thì chỉ lớp áp dụng);
// cột GV STEM lấy từ Phân công giảng dạy. Ô "Chương trình STEM" cũ (class_programs, CT1–CT5) bỏ khỏi form và file nhập.
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { k12Sync } from '../lib/k12'
import { type Year } from '../lib/year'
import ImportExcel from '../components/ImportExcel'
import { norm, importSummary, downloadXlsx, type Column } from '../lib/sheet'
import { loadRooms, type RoomLite } from '../lib/rooms'
import { trackName } from '../lib/stemTracks'
import { TrackName } from '../components/TrackName'
import { InfoTip } from '../components/InfoTip'
import { DataTable, type Col } from '../components/DataTable'
import { HeadAction } from '../components/PageFrame'
import { SplitPane, SplitForm, SpInfo, SpSection } from '../components/SplitPane'
import { ActionBar } from '../components/ActionBar'
import { MoreMenu } from '../components/MoreMenu'
import { usePeople, assignLabel, classTracks, type PClass } from './people/data'
import { AssignForm, AssignTable } from './people/assign'
import { ViewToggle, useViewMode } from '../components/ViewToggle'

const COLS: Column[] = [
  { key: 'name', label: 'Tên lớp', required: true, aliases: ['Lớp', 'Ten lop'] },
  { key: 'grade', label: 'Khối', aliases: ['Khoi'] },
  { key: 'gvcn', label: 'Giáo viên chủ nhiệm', aliases: ['GVCN', 'Chủ nhiệm'], width: 26 },
  { key: 'room', label: 'Phòng học', aliases: ['Phòng'], width: 16 },
]
// Khối lấy từ tên lớp khi không ghi: "6A1" → 6, "Lớp 10 Toán" → 10
const gradeOf = (name: string) => { const m = name.match(/(\d{1,2})/); const g = m ? Number(m[1]) : NaN; return g >= 1 && g <= 12 ? g : null }
type Form = { id?: string; name: string; grade: string; homeroom_teacher_id: string; room_id: string }
type Stu = { id: string; full_name: string; student_code: string | null; status: string }

export default function Classes({ orgId, year, years = [] }: { orgId?: string | null; year?: Year | null; years?: Year[] }) {
  const p = usePeople(orgId, year, years)
  const [rooms, setRooms] = useState<RoomLite[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [addFor, setAddFor] = useState<string | null>(null)
  const [stus, setStus] = useState<Stu[]>([])
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [mode, setMode] = useViewMode('classes', 'cards', true)   // chốt 15/12: mặc định Thẻ, nhóm theo khối
  useEffect(() => { loadRooms('classroom').then(setRooms) }, [])
  useEffect(() => {
    if (!open) return
    supabase.from('students').select('id, full_name, student_code, status').eq('class_id', open).order('full_name').then(({ data }) => setStus((data ?? []) as Stu[]))
  }, [open])
  const note = msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>
  const tName = (id: string | null) => p.teachers.find(t => t.id === id)?.full_name ?? ''
  const short = (n: string) => n.split(/\s+/).slice(-2).join(' ')   // tên gọn trong thẻ lớp (rê chuột xem đủ)
  const roomOf = (c: PClass) => rooms.find(r => r.id === c.room_id)?.name ?? ''
  const stemOf = (c: PClass) => p.assigns.filter(a => a.class_id === c.id).map(a => `${tName(a.teacher_id)} · ${assignLabel(p, a.subject)}`)

  async function save() {
    if (!form || !p.org) return
    const grade = Number(form.grade)
    if (!form.name.trim()) return setMsg(['Nhập tên lớp.', true])
    if (!(grade >= 1 && grade <= 12)) return setMsg(['Khối từ 1 đến 12.', true])
    const body: Record<string, unknown> = { name: form.name.trim(), grade, homeroom_teacher_id: form.homeroom_teacher_id || null }
    if (rooms.length) body.room_id = form.room_id || null
    const { data, error } = form.id
      ? await supabase.from('classes').update(body).eq('id', form.id).select('id')
      : await supabase.from('classes').insert({ ...body, org_id: p.org, year_id: year?.id ?? null }).select('id')
    if (error) return setMsg([error.message, true])
    setForm(null); setMsg(null); if (data?.[0]) setOpen((data[0] as { id: string }).id); p.reload()
  }
  async function remove(c: PClass) {
    if (!confirm(`Xoá ${c.name}? Phân công và thời khoá biểu của lớp cũng bị xoá.`)) return
    const { error } = await supabase.from('classes').delete().eq('id', c.id)
    if (error) return setMsg([error.message, true])
    setOpen(null); setMsg(null); p.reload()
  }

  // Nhập lớp từ Excel: lớp mới tạo trong năm học đang chọn; lớp đã có (cùng tên) cập nhật GVCN / khối / phòng nếu có ghi
  async function importRecords(recs: (Record<string, string> & { _line: number })[]) {
    const byName = new Map(p.classes.map(r => [norm(r.name), r]))
    const tByName = new Map<string, string | null>()
    p.teachers.forEach(t => { const k = norm(t.full_name); tByName.set(k, tByName.has(k) ? null : t.id) })   // trùng tên → không tự gán
    const tByEmail = new Map(p.teachers.filter(t => t.email).map(t => [t.email!.toLowerCase(), t.id]))
    const bad: string[] = []; const warn: string[] = []; let created = 0, updated = 0; const seen = new Set<string>()
    for (const r of recs) {
      const name = r.name.trim(); const k = norm(name)
      if (!name) { bad.push(`dòng ${r._line}: thiếu tên lớp`); continue }
      if (seen.has(k)) { bad.push(`dòng ${r._line}: lớp ${name} lặp lại`); continue }
      seen.add(k)
      const grade = r.grade ? Number(r.grade) : gradeOf(name)
      if (!grade || grade < 1 || grade > 12) { bad.push(`dòng ${r._line}: không rõ khối của ${name}`); continue }
      let hid: string | null | undefined
      if (r.gvcn.trim()) {
        hid = r.gvcn.includes('@') ? tByEmail.get(r.gvcn.trim().toLowerCase()) : tByName.get(norm(r.gvcn))
        if (!hid) { warn.push(`${name}: không tìm thấy (hoặc trùng tên) GVCN "${r.gvcn}"`); hid = undefined }
      }
      const roomId = r.room?.trim() ? rooms.find(x => norm(x.name) === norm(r.room) || norm(x.code ?? '') === norm(r.room))?.id : undefined
      if (r.room?.trim() && !roomId) warn.push(`${name}: không có phòng học "${r.room}"`)
      const old = byName.get(k)
      if (old) {
        const body: Record<string, unknown> = {}
        if (hid) body.homeroom_teacher_id = hid
        if (r.grade) body.grade = grade
        if (roomId) body.room_id = roomId
        if (Object.keys(body).length) { const { error } = await supabase.from('classes').update(body).eq('id', old.id); if (error) { bad.push(`dòng ${r._line}: ${error.message}`); continue } updated++ }
      } else {
        const { error } = await supabase.from('classes').insert({ org_id: p.org, year_id: year?.id ?? null, name, grade, homeroom_teacher_id: hid ?? null, ...(roomId ? { room_id: roomId } : {}) })
        if (error) { bad.push(`dòng ${r._line}: ${error.message}`); continue }
        created++
      }
    }
    p.reload()
    return importSummary(created, 'lớp mới', bad) + (updated ? ` Cập nhật ${updated} lớp đã có.` : '')
      + (warn.length ? ` Chưa gán: ${warn.slice(0, 4).join('; ')}${warn.length > 4 ? '…' : ''}.` : '')
  }

  const cur = open ? p.classes.find(c => c.id === open) : undefined
  const tr = cur ? classTracks(p, cur) : []
  const close = () => { setOpen(null); setForm(null); setAddFor(null); setMsg(null) }
  const pane = addFor
    ? <AssignForm p={p} year={year} classIds={[addFor]} onDone={m => { setAddFor(null); if (m) { setMsg([m, false]); p.reload() } }} />
    : form
    ? <SplitForm title={form.id ? 'Sửa lớp' : 'Thêm lớp'} onCancel={() => { setForm(null); setMsg(null) }} onSave={save} err={msg?.[1] ? msg[0] : null}>
      <label className="field"><span>Tên lớp *</span><input required autoFocus value={form.name} placeholder="VD: 6A1" onChange={e => setForm({ ...form, name: e.target.value, grade: form.grade || String(gradeOf(e.target.value) ?? '') })} /></label>
      <label className="field"><span>Khối *</span><input type="number" min={1} max={12} value={form.grade} onChange={e => setForm({ ...form, grade: e.target.value })} /></label>
      <label className="field"><span>Giáo viên chủ nhiệm</span><select value={form.homeroom_teacher_id} onChange={e => setForm({ ...form, homeroom_teacher_id: e.target.value })}>
        <option value="">—</option>{p.teachers.map(t => <option key={t.id} value={t.id}>{t.full_name}</option>)}</select></label>
      {rooms.length > 0 && <label className="field"><span>Phòng học</span><select value={form.room_id} onChange={e => setForm({ ...form, room_id: e.target.value })}>
        <option value="">—</option>{rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>}
    </SplitForm>
    : cur ? <SplitPane title={cur.name} onClose={close}
      actions={<ActionBar items={[{ key: 'edit', label: 'Sửa', icon: 'pencil', onClick: () => { setMsg(null); setForm({ id: cur.id, name: cur.name, grade: String(cur.grade), homeroom_teacher_id: cur.homeroom_teacher_id ?? '', room_id: cur.room_id ?? '' }) } },
        { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: () => remove(cur) }]} />}>
      <SpInfo items={[['Khối', String(cur.grade)], ['Sĩ số', String(p.size[cur.id] ?? 0)], ['GVCN', tName(cur.homeroom_teacher_id)], ['Phòng học', roomOf(cur)],
        ['Loại chương trình', tr.length ? tr.map((t, i) => <span key={t}>{i > 0 && ', '}<TrackName code={t} /></span>) : '']]} />
      <SpSection title="Giáo viên STEM được phân công"
        action={<button type="button" className="splink" disabled={!p.teachers.length} onClick={() => { setMsg(null); setAddFor(cur.id) }}>+ Thêm phân công</button>}>
        <AssignTable p={p} rows={p.assigns.filter(a => a.class_id === cur.id)} by="class" canEdit onChanged={p.reload} />
      </SpSection>
      <SpSection title={`Học sinh (${stus.length})`}>
        <DataTable id="class-students" fitCols simple className="ttwrap" rows={stus} rowKey={s => s.id} noun="học sinh" empty="Lớp chưa có học sinh."
          cols={[{ key: 'n', label: 'Họ tên', fixed: true, text: s => s.full_name, cell: s => <b>{s.full_name}</b> },
            { key: 'c', label: 'Mã học sinh', text: s => s.student_code ?? '', cell: s => s.student_code || '—' }]} />
      </SpSection>
    </SplitPane>
    : null

  const cols: Col<PClass>[] = [
    { key: 'name', w: '9%', label: 'Lớp', fixed: true, text: c => c.name, cell: c => <b>{c.name}</b> },
    { key: 'g', w: '7%', label: 'Khối', num: true, values: c => ['Khối ' + c.grade], text: c => String(c.grade), cell: c => c.grade },
    { key: 'n', w: '8%', label: 'Sĩ số', num: true, text: c => String(p.size[c.id] ?? 0), cell: c => p.size[c.id] ?? 0 },
    { key: 'room', w: '11%', label: 'Phòng học', text: roomOf, cell: c => roomOf(c) || '—' },
    { key: 'gvcn', w: '17%', label: 'GVCN', text: c => tName(c.homeroom_teacher_id), cell: c => tName(c.homeroom_teacher_id) || '—' },
    { key: 'ct', w: '24%', label: 'Loại chương trình', values: c => classTracks(p, c).map(trackName), text: c => classTracks(p, c).map(trackName).join(', '),
      cell: c => { const tr = classTracks(p, c); return tr.length ? <span className="nw">{tr.map((t, i) => <span key={t}>{i > 0 && ', '}<TrackName code={t} /></span>)}</span> : '—' } },
    { key: 'gv', w: '24%', label: 'GV STEM', values: c => stemOf(c).length ? [...new Set(p.assigns.filter(a => a.class_id === c.id).map(a => tName(a.teacher_id)))] : ['Chưa phân công'],
      text: c => stemOf(c).join(', '), cell: c => stemOf(c).join(', ') || '—' },
  ]
  return <>
    <HeadAction>
      <MoreMenu>{/* 25/12: nhập file vào ⋯ để hàng công cụ một dòng */}<ImportExcel inMenu label="Nhập từ file" columns={COLS} template="mau-nhap-lop" sample={[['6A1', '6', p.teachers[0]?.full_name ?? 'Nguyễn Thị Lan', 'Phòng 101'], ['6A2', '', '', '']]}
        onRecords={importRecords} onMessage={(m, e) => setMsg([m, !!e])} /><button type="button" disabled={!p.classes.length} onClick={() => downloadXlsx('danh-sach-lop', [...COLS, { key: 'n', label: 'Sĩ số' }, { key: 'ct', label: 'Loại chương trình' }, { key: 'gv', label: 'GV STEM' }],
        p.classes.map(c => [c.name, c.grade, tName(c.homeroom_teacher_id), roomOf(c), p.size[c.id] ?? 0, classTracks(p, c).map(trackName).join(', '), stemOf(c).join('; ')]))}>Xuất Excel</button>
        <button type="button" onClick={k12Sync}>Đồng bộ K12</button></MoreMenu>
      <button type="button" className="primary ttadd" onClick={() => { setMsg(null); setAddFor(null); setForm({ name: '', grade: '', homeroom_teacher_id: '', room_id: '' }) }}>+ Thêm lớp</button>
    </HeadAction>
    {!(form && msg?.[1]) && note}
    <DataTable fit id="classes-v2" rows={p.classes} rowKey={c => c.id} cols={cols} noun="lớp" onRow={c => { setMsg(null); setForm(null); setAddFor(null); setOpen(c.id) }}
      pane={pane} paneCols={['name', 'n', 'gvcn', 'gv']} selKey={form && !form.id ? null : open}
      right={<ViewToggle value={mode} onChange={setMode} />} cardFilters={['g', 'ct', 'gv']}
      // Thẻ (chốt 16/12, kiểu B): lưới đều, tên khối là một dòng mảnh; mỗi dòng trong thẻ là một loại chương trình + giáo viên dạy, ô trống "+ Gán"
      cards={mode === 'cards' ? shown => [...new Set(shown.map(c => c.grade))].sort((a, b) => a - b).map(g => {
        const list = shown.filter(c => c.grade === g)
        return <section key={g} className="pcsec"><h3>Khối {g} <small>{list.length} lớp · {list.reduce((n, c) => n + (p.size[c.id] ?? 0), 0)} học sinh</small></h3>
          <div className="pcards pcgrid">{list.map(c => {
            const tr = classTracks(p, c), cn = tName(c.homeroom_teacher_id)
            const pick = () => { setMsg(null); setForm(null); setAddFor(null); setOpen(c.id) }
            return <div key={c.id} className={'pcard' + (open === c.id ? ' on' : '')} role="button" tabIndex={0} onClick={pick} onKeyDown={e => { if (e.key === 'Enter') pick() }}>
              <div className="pchead"><span className="pcbig">{c.name}</span><small className="sub">{p.size[c.id] ?? 0} học sinh</small></div>
              {cn && <div className="pccn">GVCN <span>{cn}</span></div>}
              {tr.length ? <div className="pcrows">{tr.map(t => { const gv = [...new Set(p.assigns.filter(a => a.class_id === c.id && a.subject === t).map(a => tName(a.teacher_id)))]
                return <div key={t} className="pcrow"><span className="pcrn"><TrackName code={t} /></span>
                  {gv.length ? <b title={gv.join(', ')}>{gv.map(short).join(', ')}</b>
                    : <span className="pcset"><button type="button" className="pcadd" disabled={!p.teachers.length} onClick={e => { e.stopPropagation(); setMsg(null); setForm(null); setOpen(c.id); setAddFor(c.id) }}>+ Gán</button></span>}</div> })}</div>
                : <div className="pcnone">Khối chưa có trong gói</div>}
            </div>
          })}</div></section>
      }) : undefined}
      left={year && <InfoTip bare left>Lớp thêm mới thuộc năm học {year.name}. Nhập từ file: lớp đã có (trùng tên) chỉ cập nhật GVCN, khối, phòng nếu file có ghi. Loại chương trình tự theo gói của trường ở khối của lớp; GV STEM lấy từ Phân công giảng dạy.</InfoTip>}
      empty={!p.loaded ? 'Đang tải…' : 'Chưa có lớp nào trong năm học này.'} />
  </>
}
