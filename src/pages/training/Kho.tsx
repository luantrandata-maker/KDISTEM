// PH2 · G2 (chốt 15/12/2026): tab "Mô-đun & bài học" của Chương trình đào tạo — kho dùng chung (migration 218).
// • Danh sách bài học (DataTable fit) + cây Mô-đun bên trái; chọn một mô-đun thì đầu bảng hiện thông tin mô-đun (✎ 🗑).
// • Bấm bài → trang bài kiểu chi tiết chủ đề PH1: Mục lục (✓ / !), Thông tin chung, 5 phần (Bài giảng · Tài liệu · Vật tư · Hoạt động · Bài test), Phiên bản.
// • Phiên bản ở BÀI: Đang soạn (v0) → Ban hành v1; sửa sau ban hành = Đang soạn vn+1 (gói vẫn dùng vn) → Ban hành vn+1 / Huỷ thay đổi.
//   Mô-đun không có phiên bản: sửa là gói đổi ngay. Chỉ KDI vào màn này.
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { DataTable, type Col, type TreeOut } from '../../components/DataTable'
import { GroupTree, useGroupSel, type TreeNode } from '../../components/GroupTree'
import { HeadAction } from '../../components/PageFrame'
import { ElView, HeadSave } from '../../components/ElView'
import { DetailHead } from '../../components/DetailHead'
import { ActionBar, type Act } from '../../components/ActionBar'
import { MultiSelect } from '../../components/MultiSelect'
import { useModuleRefs, type Refs } from './ModuleInfo'
import { LISTS, ListEditor, TestEditor, type Detail, type ListKey } from './Content'

type Mode = 'online' | 'offline' | null
export type KUnit = {
  id: string; parent_id: string | null; kind: 'subject' | 'content'; seq: number; title: string; hours: number; mode: Mode; has_test: boolean; note: string | null
  detail: Detail | null; mod_code: string | null; objective: string | null; competency_codes: string[] | null; min_req: string | null
  equipment_type_ids: string[] | null; topic_ids: string[] | null; les_status: 'draft' | 'published' | null; les_version: number; les_published_at: string | null; les_dirty: boolean
}
type Ver = { id: string; version: number; title: string; hours: number; mode: Mode; has_test: boolean; detail: Detail; pub_note: string | null; published_at: string; published_by: string | null }
type Use = { source_id: string; program_id: string; title: string; status: string; version_no: number }

const SEL = 'id, parent_id, kind, seq, title, hours, mode, has_test, note, detail, mod_code, objective, competency_codes, min_req, equipment_type_ids, topic_ids, les_status, les_version, les_published_at, les_dirty'
const MODE: Record<string, string> = { offline: 'Trực tiếp', online: 'Trực tuyến' }
const num = (n: number) => String(Math.round((Number(n) || 0) * 10) / 10).replace('.', ',')
const day = (s: string | null) => s ? new Date(s).toLocaleDateString('vi-VN') : '—'
const errText = (m: string) => /42501|permission|quyền/i.test(m) ? 'Bạn không có quyền thao tác này.' : m

// 5 phần của bài (bài test tính là có khi đã chọn câu hỏi / có link)
const PARTS: { key: ListKey | 'test'; label: string }[] = [
  { key: 'lectures', label: 'Bài giảng' }, { key: 'docs', label: 'Tài liệu' }, { key: 'mats', label: 'Vật tư' }, { key: 'acts', label: 'Hoạt động' }, { key: 'test', label: 'Bài test' }]
const partN = (d: Detail | null | undefined, k: ListKey | 'test') => k === 'test' ? (d?.test?.kind === 'link' ? (d.test.url ? 1 : 0) : d?.test?.qids?.length ? 1 : 0) : d?.[k]?.length ?? 0
const partsHave = (d: Detail | null | undefined) => PARTS.filter(p => partN(d, p.key) > 0).length

/** Trạng thái bài: [nhãn, lớp pill] */
export function lessonState(u: Pick<KUnit, 'les_version' | 'les_dirty'>): [string, string] {
  if (!u.les_version) return ['Đang soạn', 'warn']
  if (u.les_dirty) return [`Đang soạn v${u.les_version + 1}`, 'warn']
  return [`Đã ban hành v${u.les_version}`, 'good']
}

function useKho(rk: number) {
  const [lib, setLib] = useState<string | null | undefined>(undefined)
  const [units, setUnits] = useState<KUnit[]>([])
  const [uses, setUses] = useState<Use[]>([])
  useEffect(() => {
    let off = false
    ;(async () => {
      const { data: id } = await supabase.rpc('training_library_id')
      if (off) return
      setLib((id as string) ?? null)
      if (!id) { setUnits([]); setUses([]); return }
      const { data } = await supabase.from('training_program_units').select(SEL).eq('program_id', id).order('seq')
      const rows = (data as KUnit[]) ?? []
      const mods = rows.filter(r => r.kind === 'subject').map(r => r.id)
      const { data: u } = mods.length ? await supabase.from('training_program_units').select('source_id, program_id, training_programs!inner(title, status, version_no, is_library)')
        .in('source_id', mods).eq('kind', 'subject').eq('training_programs.is_library', false) : { data: [] }
      if (off) return
      setUnits(rows)
      setUses(((u ?? []) as unknown as { source_id: string; program_id: string; training_programs: { title: string; status: string; version_no: number } }[])
        .map(x => ({ source_id: x.source_id, program_id: x.program_id, ...x.training_programs })))
    })()
    return () => { off = true }
  }, [rk])
  return { lib, units, uses }
}

export function TrainingLibraryPage() {
  const [rk, setRk] = useState(0)
  const reload = () => setRk(k => k + 1)
  const { lib, units, uses } = useKho(rk)
  const refs = useModuleRefs(true)
  const [sel, setSel] = useGroupSel('kho-modun')
  const [open, setOpen] = useState<string | null>(null)          // bài đang xem
  const [modForm, setModForm] = useState<KUnit | 'new' | null>(null)
  const [newLesson, setNewLesson] = useState(false)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const mods = useMemo(() => units.filter(u => u.kind === 'subject').sort((a, b) => a.seq - b.seq), [units])
  const lessons = useMemo(() => units.filter(u => u.kind === 'content'), [units])
  const modOf = (id: string | null) => mods.find(m => m.id === id)
  const usesOf = (modId: string) => {
    // Mỗi gói (họ phiên bản) một lần: lấy tên gói
    const m = new Map<string, Use>(); uses.filter(u => u.source_id === modId && u.status !== 'archived').forEach(u => m.set(u.title, u)); return [...m.values()]
  }
  const curMod = sel.startsWith('a:') ? modOf(sel.slice(2)) : undefined

  if (modForm) return <ModuleForm m={modForm === 'new' ? null : modForm} refs={refs} seq={(mods[mods.length - 1]?.seq ?? 0) + 1}
    onBack={() => setModForm(null)} onSaved={(id, t) => { setModForm(null); setMsg([t, false]); if (id) setSel('a:' + id); reload() }} />
  if (newLesson) return <LessonNew mods={mods} lib={lib ?? null} def={curMod?.id} lessons={lessons}
    onBack={() => setNewLesson(false)} onSaved={id => { setNewLesson(false); reload(); setOpen(id) }} />
  const cur = open ? lessons.find(l => l.id === open) : undefined
  if (cur) return <LessonPage key={cur.id} l={cur} mod={modOf(cur.parent_id)} uses={cur.parent_id ? usesOf(cur.parent_id) : []}
    onBack={() => setOpen(null)} onChanged={reload} onDeleted={() => { setOpen(null); reload() }} />

  const cols: Col<KUnit>[] = [
    { key: 'title', label: 'Bài học', fixed: true, text: r => r.title, cell: r => <b title={r.title}>{r.title}</b> },
    { key: 'mod', label: 'Mô-đun', text: r => modOf(r.parent_id)?.title ?? '', cell: r => <span title={modOf(r.parent_id)?.mod_code ?? undefined}>{modOf(r.parent_id)?.title ?? '—'}</span> },
    { key: 'h', label: 'Giờ', num: true, text: r => String(r.hours), cell: r => num(r.hours) },
    { key: 'mode', label: 'Hình thức', text: r => MODE[r.mode ?? ''] ?? '', cell: r => MODE[r.mode ?? ''] ?? '—' },
    { key: 'parts', label: 'Học liệu', text: r => partsHave(r.detail) === PARTS.length ? 'Đủ 5 phần' : 'Chưa đủ 5 phần', vfirst: ['Chưa đủ 5 phần', 'Đủ 5 phần'],
      cell: r => <span title={PARTS.filter(p => !partN(r.detail, p.key)).map(p => 'Chưa có ' + p.label.toLowerCase()).join('\n') || undefined}>{partsHave(r.detail)}/{PARTS.length}</span> },
    { key: 'st', label: 'Trạng thái', text: r => lessonState(r)[0].replace(/ v\d+$/, ''), vfirst: ['Đang soạn', 'Đã ban hành'],
      cell: r => { const [t, c] = lessonState(r); return <span className={'pill ' + c}>{t}</span> } },
    { key: 'pub', label: 'Ban hành', off: true, text: r => day(r.les_published_at), cell: r => day(r.les_published_at) },
  ]
  // Cây mô-đun: theo thứ tự mô-đun, đếm theo các dòng đang khớp ô tìm / lọc cột; mô-đun chưa có bài vẫn hiện (để thêm bài)
  const tree = (shown: KUnit[]): TreeOut<KUnit> => {
    const nodes: TreeNode[] = mods.map(m => ({ key: m.id, label: m.title, count: shown.filter(l => l.parent_id === m.id).length }))
      .filter(n => n.count || sel === 'a:' + n.key || !lessons.some(l => l.parent_id === n.key))
    return { aside: <GroupTree nodes={nodes} total={shown.length} sel={sel} onSel={setSel} label="Mô-đun" unit="bài" />,
      keep: r => sel === 'all' || sel === 'a:' + r.parent_id }
  }
  return <>
    <HeadAction>
      <button type="button" onClick={() => setModForm('new')}>+ Thêm mô-đun</button>
      {mods.length > 0 && <button type="button" className="primary ttadd" onClick={() => setNewLesson(true)}>+ Thêm bài</button>}
    </HeadAction>
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    {curMod && <ModulePanel m={curMod} lessons={lessons.filter(l => l.parent_id === curMod.id)} refs={refs} uses={usesOf(curMod.id)}
      onEdit={() => setModForm(curMod)} onDeleted={t => { setSel('all'); setMsg([t, false]); reload() }} onErr={t => setMsg([t, true])} />}
    <DataTable fit id="kho-bai-hoc" rows={lessons} rowKey={r => r.id} cols={cols} noun="bài" tree={tree}
      onRow={r => setOpen(r.id)} empty={lib === undefined ? 'Đang tải…' : mods.length ? 'Chưa có bài học.' : 'Chưa có mô-đun. Bấm "+ Thêm mô-đun".'} />
  </>
}

// ----- Mô-đun: thông tin ở đầu bảng khi chọn trên cây -----
function codeChips(codes: string[] | null, refs: Refs) {
  return codes?.length ? <span className="mdchips">{codes.map(c => <span key={c} className="pill blue" title={refs.codes.find(x => x.code === c)?.name}>{c}</span>)}</span> : <>—</>
}
function ModulePanel({ m, lessons, refs, uses, onEdit, onDeleted, onErr }: { m: KUnit; lessons: KUnit[]; refs: Refs; uses: Use[]
  onEdit: () => void; onDeleted: (t: string) => void; onErr: (t: string) => void }) {
  const hours = lessons.reduce((a, l) => a + (Number(l.hours) || 0), 0)
  async function del() {
    if (!confirm(`Xoá mô-đun "${m.title}"${lessons.length ? ` và ${lessons.length} bài` : ''}?`)) return
    const { error } = await supabase.from('training_program_units').delete().eq('id', m.id)
    if (error) return onErr(errText(error.message))
    onDeleted(`Đã xoá mô-đun "${m.title}".`)
  }
  const link = [...(m.equipment_type_ids ?? []).map(id => refs.kits.find(k => k.id === id)?.name ?? '…'),
    ...(m.topic_ids ?? []).map(id => { const t = refs.topics.find(x => x.id === id); return t ? `Khối ${t.grade} · ${t.title}` : '…' })]
  return <div className="panel mdhead">
    <div className="mdhead-t"><b title={m.mod_code ?? undefined}>{m.title}</b><small className="sub">{m.mod_code} · {lessons.length} bài · {num(hours)} giờ</small>
      <span style={{ flex: 1 }} />
      <ActionBar items={[{ key: 'e', label: 'Sửa mô-đun', icon: 'pencil', onClick: onEdit },
        !uses.length && { key: 'd', label: 'Xoá mô-đun', icon: 'trash', kind: 'danger', onClick: del }]} /></div>
    <dl className="mdkv">
      <dt>Mục tiêu</dt><dd>{m.objective || '—'}</dd>
      <dt>Tiêu chí năng lực</dt><dd>{codeChips(m.competency_codes, refs)}</dd>
      <dt>Yêu cầu tối thiểu</dt><dd>{m.min_req || '—'}</dd>
      <dt>Liên kết</dt><dd title={link.join('\n') || undefined}>{link.length ? link.join(' · ') : '—'}</dd>
      <dt>Gói đang dùng</dt><dd>{uses.length ? uses.map(u => u.title).join(', ') : '—'}</dd>
    </dl>
  </div>
}

// ----- Form mô-đun (thêm / sửa): trang riêng, Huỷ · Lưu trên đầu -----
function ModuleForm({ m, refs, seq, onBack, onSaved }: { m: KUnit | null; refs: Refs; seq: number; onBack: () => void; onSaved: (id: string | null, t: string) => void }) {
  const [f, setF] = useState({ title: m?.title ?? '', code: m?.mod_code ?? '', objective: m?.objective ?? '', codes: m?.competency_codes ?? [], min: m?.min_req ?? '',
    kits: m?.equipment_type_ids ?? [], topics: m?.topic_ids ?? [] })
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  async function save() {
    if (!f.title.trim()) return setErr('Nhập tên mô-đun.')
    setBusy(true)
    const row = { title: f.title.trim(), mod_code: f.code.trim() || null, objective: f.objective.trim() || null, competency_codes: f.codes, min_req: f.min.trim() || null,
      equipment_type_ids: f.kits, topic_ids: f.topics }
    let id: string | null = m?.id ?? null, error
    if (m) ({ error } = await supabase.from('training_program_units').update(row).eq('id', m.id))
    else {
      const { data: lib, error: e1 } = await supabase.rpc('training_library_ensure')
      error = e1
      if (!e1) { const r = await supabase.from('training_program_units').insert({ ...row, program_id: lib, kind: 'subject', seq, hours: 0 }).select('id').single(); error = r.error; id = r.data?.id ?? null }
    }
    setBusy(false)
    if (error) return setErr(/mod_code_key|duplicate/i.test(error.message) ? 'Mã mô-đun đã có, chọn mã khác.' : errText(error.message))
    onSaved(id, m ? `Đã lưu mô-đun "${row.title}".` : `Đã thêm mô-đun "${row.title}".`)
  }
  return <ElView back="Mô-đun & bài học" onBack={onBack} title={m ? `Sửa ${m.title}` : 'Thêm mô-đun'} actions={<HeadSave onCancel={onBack} onSave={busy ? undefined : save} />}>
    <section className="panel"><div className="formgrid g3">
      <label className="field s2"><span>Tên mô-đun *</span><input autoFocus maxLength={200} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="VD: Thiết kế và tổ chức bài học STEM" /></label>
      <label className="field"><span>Mã</span><input maxLength={20} value={f.code} onChange={e => setF({ ...f, code: e.target.value })} placeholder="Tự đặt MD-…" /></label>
      <label className="field wide"><span>Mục tiêu</span><textarea rows={2} maxLength={2000} value={f.objective} onChange={e => setF({ ...f, objective: e.target.value })} placeholder="Học xong mô-đun, giáo viên làm được gì" /></label>
      <div className="field s2"><span>Tiêu chí năng lực</span>
        <MultiSelect value={f.codes} onChange={v => setF({ ...f, codes: v })} ariaLabel="Tiêu chí năng lực" placeholder="Chọn từ danh mục năng lực…"
          options={refs.codes.filter(c => c.active || f.codes.includes(c.code)).map(c => ({ value: c.code, label: `${c.code} · ${c.name}`, group: c.grp ?? undefined }))} /></div>
      <label className="field"><span>Yêu cầu tối thiểu</span><input maxLength={1000} value={f.min} onChange={e => setF({ ...f, min: e.target.value })} placeholder="VD: Tham dự ≥ 80%" /></label>
      <div className="field"><span>Bộ kit dùng (PH3)</span>
        <MultiSelect value={f.kits} onChange={v => setF({ ...f, kits: v })} ariaLabel="Bộ kit" placeholder="Chọn bộ kit…" options={refs.kits.map(k => [k.id, k.name] as [string, string])} /></div>
      <div className="field s2"><span>Bài của chương trình (PH1)</span>
        <MultiSelect value={f.topics} onChange={v => setF({ ...f, topics: v })} ariaLabel="Bài của chương trình" placeholder="Chọn chủ đề…"
          options={refs.topics.map(t => ({ value: t.id, label: t.title, group: `Khối ${t.grade}` }))} /></div>
    </div>{err && <p className="warnline">{err}</p>}</section>
  </ElView>
}

// ----- Thêm bài -----
function LessonNew({ mods, lib, def, lessons, onBack, onSaved }: { mods: KUnit[]; lib: string | null; def?: string; lessons: KUnit[]; onBack: () => void; onSaved: (id: string) => void }) {
  const [f, setF] = useState({ title: '', mod: def ?? mods[0]?.id ?? '', hours: 2, mode: 'offline' as Mode, test: false })
  const [err, setErr] = useState('')
  async function save() {
    if (!f.title.trim()) return setErr('Nhập tên bài.')
    if (!f.mod || !lib) return setErr('Chọn mô-đun.')
    const seq = Math.max(0, ...lessons.filter(l => l.parent_id === f.mod).map(l => l.seq)) + 1
    const { data, error } = await supabase.from('training_program_units').insert({ program_id: lib, parent_id: f.mod, kind: 'content', seq, title: f.title.trim(),
      hours: f.hours, mode: f.mode, has_test: f.test, detail: {} }).select('id').single()
    if (error) return setErr(errText(error.message))
    onSaved(data.id)
  }
  return <ElView back="Mô-đun & bài học" onBack={onBack} title="Thêm bài học" actions={<HeadSave onCancel={onBack} onSave={save} />}>
    <section className="panel"><div className="formgrid g3">
      <label className="field s2"><span>Tên bài *</span><input autoFocus maxLength={200} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="VD: Thiết kế bài học STEM theo quy trình" /></label>
      <label className="field"><span>Mô-đun *</span><select value={f.mod} onChange={e => setF({ ...f, mod: e.target.value })}>{mods.map(m => <option key={m.id} value={m.id}>{m.title}</option>)}</select></label>
      <label className="field"><span>Số giờ</span><input type="number" min={0} max={500} step={0.5} value={f.hours} onChange={e => setF({ ...f, hours: Number(e.target.value) })} /></label>
      <label className="field"><span>Hình thức</span><select value={f.mode ?? ''} onChange={e => setF({ ...f, mode: (e.target.value || null) as Mode })}>
        <option value="offline">Trực tiếp</option><option value="online">Trực tuyến</option></select></label>
      <label className="field"><span>Bài test</span><select value={f.test ? 'y' : 'n'} onChange={e => setF({ ...f, test: e.target.value === 'y' })}>
        <option value="n">Không có</option><option value="y">Có bài test</option></select></label>
    </div>{err && <p className="warnline">{err}</p>}</section>
  </ElView>
}

// ----- Trang bài học (kiểu chi tiết chủ đề PH1) -----
type Draft = { title: string; hours: number; mode: Mode; has_test: boolean; detail: Detail }
export function LessonPage({ l, mod, uses, onBack, onChanged, onDeleted, readOnly, plain, back = 'Mô-đun & bài học' }: { l: KUnit; mod?: KUnit; uses: Use[]; onBack: () => void; onChanged: () => void; onDeleted: () => void
  /** Xem bài trong gói (bản đã ban hành gói đang giữ): không nút, không phiên bản */
  readOnly?: boolean
  /** Trường / Sở (G4 mục 4): không hiện số phiên bản bài, chỉ các phần đang có (không có nhãn thiếu) */
  plain?: boolean; back?: string }) {
  const [vers, setVers] = useState<Ver[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [snap, setSnap] = useState<Ver | null>(null)
  const [ed, setEd] = useState<Draft | null>(null)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [busy, setBusy] = useState(false)
  const [cur, setCur] = useState('ov')
  const refs = useRef<Record<string, HTMLElement | null>>({})
  useEffect(() => {
    if (readOnly) return
    supabase.from('training_lesson_versions').select('id, version, title, hours, mode, has_test, detail, pub_note, published_at, published_by').eq('lesson_id', l.id).order('version', { ascending: false })
      .then(async ({ data }) => {
        const v = (data as Ver[]) ?? []; setVers(v)
        const ids = [...new Set(v.map(x => x.published_by).filter(Boolean))] as string[]
        if (ids.length) { const { data: p } = await supabase.from('profiles').select('id, full_name').in('id', ids); setNames(Object.fromEntries(((p ?? []) as { id: string; full_name: string }[]).map(x => [x.id, x.full_name]))) }
      })
  }, [l.id, l.les_version])
  const view: Draft = ed ?? (snap ? { title: snap.title, hours: snap.hours, mode: snap.mode, has_test: snap.has_test, detail: snap.detail ?? {} }
    : { title: l.title, hours: l.hours, mode: l.mode, has_test: l.has_test, detail: l.detail ?? {} })
  const d = view.detail, body = d.body ?? {}
  const parts = plain ? PARTS.filter(p => partN(d, p.key) > 0) : PARTS
  const [stTxt, stCls] = lessonState(l)
  const canPub = !l.les_version || l.les_dirty
  const goto = (k: string) => { setCur(k); refs.current[k]?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const setD = (x: Detail) => ed && setEd({ ...ed, detail: x })
  const run = async (p: PromiseLike<{ error: { message: string } | null }>, ok: string) => {
    setBusy(true); const { error } = await p; setBusy(false)
    if (error) { setMsg([errText(error.message), true]); return false }
    setMsg([ok, false]); onChanged(); return true
  }
  async function save() {
    if (!ed) return
    if (!ed.title.trim()) return setMsg(['Nhập tên bài.', true])
    const clean: Detail = { ...ed.detail, body: { ...ed.detail.body, reqs: (ed.detail.body?.reqs ?? []).map(s => s.trim()).filter(Boolean) },
      ...Object.fromEntries((Object.keys(LISTS) as ListKey[]).map(k => [k, (ed.detail[k] ?? []).filter(r => Object.values(r).some(v => String(v ?? '').trim()))])) }
    if (await run(supabase.from('training_program_units').update({ title: ed.title.trim(), hours: ed.hours, mode: ed.mode, has_test: ed.has_test, detail: clean }).eq('id', l.id),
      l.les_version ? `Đã lưu. Bài đang soạn v${l.les_version + 1}, gói vẫn dùng v${l.les_version} tới khi Ban hành.` : 'Đã lưu.')) setEd(null)
  }
  async function publish() {
    const nv = l.les_version + 1
    const note = prompt(`Ban hành ${l.title} v${nv}?\n\nCác gói đào tạo dùng mô-đun "${mod?.title ?? ''}" nhận ngay bản v${nv}.\n\nGhi chú ban hành (không bắt buộc):`, '')
    if (note === null) return
    run(supabase.rpc('training_unit_publish', { p_lesson: l.id, p_note: note }), `Đã ban hành v${nv}.`)
  }
  const acts: (Act | false)[] = ed || readOnly ? [] : [
    canPub && { key: 'pub', label: `Ban hành v${l.les_version + 1}`, kind: 'primary', disabled: busy, onClick: publish },
    { key: 'edit', label: 'Sửa bài', icon: 'pencil', onClick: () => { setSnap(null); setEd({ title: l.title, hours: l.hours, mode: l.mode, has_test: l.has_test, detail: JSON.parse(JSON.stringify(l.detail ?? {})) }) } },
    !l.les_version && { key: 'del', label: 'Xoá bài', icon: 'trash', kind: 'danger', onClick: async () => {
      if (!confirm(`Xoá bài "${l.title}"?`)) return
      const { error } = await supabase.from('training_program_units').delete().eq('id', l.id)
      if (error) setMsg([errText(error.message), true]); else onDeleted() } },
    l.les_dirty && { key: 'drop', label: `Huỷ thay đổi, quay về v${l.les_version}`, icon: 'trash', kind: 'danger', onClick: () => {
      if (confirm(`Bỏ các thay đổi đang soạn, quay về v${l.les_version}?`)) run(supabase.rpc('training_unit_discard', { p_lesson: l.id }), `Đã quay về v${l.les_version}.`) } },
  ]
  const live = vers.find(v => v.version === l.les_version)
  const listSec = (k: ListKey) => ed ? <ListEditor cols={LISTS[k].cols} rows={d[k] ?? []} edit empty={LISTS[k].empty} onChange={r => setD({ ...d, [k]: r })} />
    : d[k]?.length ? <ListEditor cols={LISTS[k].cols} rows={d[k] ?? []} edit={false} empty="" onChange={() => {}} /> : <p className="tcempty">Chưa có {LISTS[k].tab.toLowerCase()}.</p>
  return <>
    <DetailHead back={back} onBack={() => { if (!ed || confirm('Bỏ các thay đổi chưa lưu?')) onBack() }}
      title={ed ? `Sửa ${l.title}` : l.title} sub={mod ? `${mod.title}${mod.mod_code ? ' · ' + mod.mod_code : ''}` : undefined}
      extra={plain && l.les_version ? undefined : readOnly ? (l.les_version ? <small className="pdver">v{l.les_version}</small> : <span className="pill warn">KDI đang soạn</span>) : !ed && <span className={'pill ' + stCls}>{stTxt}</span>}
      actions={ed ? <HeadSave onCancel={() => setEd(null)} onSave={busy ? undefined : save} /> : <ActionBar items={acts} />} />
    <div className="tconewrap">
      {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
      {readOnly ? null : snap ? <div className="tcverban"><span>ⓘ Đang xem <b>v{snap.version}</b> (ban hành {day(snap.published_at)}{snap.published_by && names[snap.published_by] ? ' · ' + names[snap.published_by] : ''}).</span>
          {snap.version !== l.les_version || l.les_dirty ? <button type="button" className="linkbtn" onClick={() => { run(supabase.rpc('training_unit_restore', { p_lesson: l.id, p_version: snap.version }), `Đã chép v${snap.version} vào bản đang soạn.`); setSnap(null) }}>Dùng lại phiên bản này</button> : null}
          <button type="button" className="linkbtn" onClick={() => setSnap(null)}>Quay lại bản hiện tại</button></div>
        : l.les_dirty ? <div className="tcverban"><span>ⓘ Các gói đang dùng <b>v{l.les_version}</b>{live ? ` (ban hành ${day(live.published_at)})` : ''}. Thay đổi đang soạn chỉ áp dụng khi bấm Ban hành.</span>
          {live && <button type="button" className="linkbtn" onClick={() => setSnap(live)}>Xem v{l.les_version}</button>}</div>
        : !l.les_version ? <div className="tcverban"><span>ⓘ Bài chưa ban hành: gói đào tạo hiện "KDI đang soạn", giáo viên chưa học được.</span></div> : null}
      <div className="tcone">
        <nav className="tctoc" aria-label="Mục lục bài"><div className="tctocin">
          <p className="tctoch">Mục lục</p>
          <button type="button" className={cur === 'ov' ? 'on' : ''} onClick={() => goto('ov')}><span className="tcst ov" aria-hidden>i</span>Thông tin chung</button>
          {parts.map(p => { const n = partN(d, p.key); return <button key={p.key} type="button" className={cur === p.key ? 'on' : ''} onClick={() => goto(p.key)}>
            <span className={'tcst ' + (n ? 'y' : 'n')} aria-hidden>{n ? '✓' : '!'}</span>{p.label}<i>{p.key === 'test' ? (n ? '✓' : '–') : n || '–'}</i></button> })}
          {vers.length > 0 && <button type="button" className={cur === 'ver' ? 'on' : ''} onClick={() => goto('ver')}><span className="tcst ov" aria-hidden>v</span>Phiên bản<i>{vers.length}</i></button>}
        </div></nav>
        <div className="tcsecs">
          <section className="tcsec tcbox" ref={el => { refs.current.ov = el }}>
            <div className="tcsech"><span className="tcno ov">i</span><h3>Thông tin chung</h3>{ed && <><span style={{ flex: 1 }} /><small className="tcediting">Đang chỉnh sửa</small></>}</div>
            {ed ? <div className="formgrid g3">
              <label className="field s2"><span>Tên bài *</span><input maxLength={200} value={ed.title} onChange={e => setEd({ ...ed, title: e.target.value })} /></label>
              <label className="field"><span>Số giờ</span><input type="number" min={0} max={500} step={0.5} value={ed.hours} onChange={e => setEd({ ...ed, hours: Number(e.target.value) })} /></label>
              <label className="field"><span>Hình thức</span><select value={ed.mode ?? ''} onChange={e => setEd({ ...ed, mode: (e.target.value || null) as Mode })}>
                <option value="">—</option><option value="offline">Trực tiếp</option><option value="online">Trực tuyến</option></select></label>
              <label className="field"><span>Bài test</span><select value={ed.has_test ? 'y' : 'n'} onChange={e => setEd({ ...ed, has_test: e.target.value === 'y' })}>
                <option value="n">Không có</option><option value="y">Có bài test</option></select></label>
              <label className="field wide"><span>Mục tiêu</span><textarea rows={2} value={body.goal ?? ''} onChange={e => setD({ ...d, body: { ...body, goal: e.target.value } })} placeholder="Học xong bài, giáo viên làm được gì" /></label>
              <label className="field wide"><span>Nội dung chính</span><textarea rows={4} value={body.text ?? ''} onChange={e => setD({ ...d, body: { ...body, text: e.target.value } })} /></label>
              <label className="field wide"><span>Yêu cầu cần đạt (mỗi dòng một yêu cầu)</span><textarea rows={3} value={(body.reqs ?? []).join('\n')} onChange={e => setD({ ...d, body: { ...body, reqs: e.target.value.split('\n') } })} /></label>
            </div> : <dl className="tpkv">
              <dt>Thứ tự</dt><dd>Bài {l.seq} của mô-đun</dd>
              <dt>Số giờ</dt><dd>{num(view.hours)} giờ</dd>
              <dt>Hình thức</dt><dd>{MODE[view.mode ?? ''] ?? '—'}</dd>
              <dt>Mục tiêu</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{body.goal || '—'}</dd>
              <dt>Nội dung chính</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{body.text || '—'}</dd>
              <dt>Yêu cầu cần đạt</dt><dd>{body.reqs?.length ? <ul style={{ margin: 0, paddingLeft: 18 }}>{body.reqs.map((r, i) => <li key={i}>{r}</li>)}</ul> : '—'}</dd>
              {!readOnly && <><dt>Gói đang dùng</dt><dd>{uses.length ? uses.map(u => u.title).join(', ') : '—'}</dd></>}
            </dl>}
          </section>
          <div className="tcbox tcsix">
            <p className="tcsixh">Nội dung đào tạo</p>
            {!parts.length && <p className="tcempty">Bài chưa có học liệu.</p>}
            {parts.map((p, i) => <section key={p.key} className="tcsec" ref={el => { refs.current[p.key] = el }}>
              <div className="tcsech"><span className="tcno">{i + 1}</span><h3>{p.label}</h3>
                <small className={partN(d, p.key) ? 'sub' : 'tcnone'}>{p.key === 'test' ? (view.has_test ? (partN(d, 'test') ? (d.test?.kind === 'link' ? 'Làm qua link' : `${d.test?.qids?.length ?? 0} câu`) : 'Chưa có đề') : 'Bài không có test')
                  : partN(d, p.key) ? `${partN(d, p.key)} mục` : 'Chưa có'}</small></div>
              {p.key === 'test' ? (view.has_test || d.test?.qids?.length || d.test?.url
                ? <TestEditor topic={view.title} t={d.test ?? {}} edit={!!ed} passScore={null} hasTest={view.has_test} onChange={t => setD({ ...d, test: t })} />
                : <p className="tcempty">Bài không có test.{ed ? ' Chọn "Có bài test" ở Thông tin chung.' : ''}</p>)
                : listSec(p.key)}
            </section>)}
          </div>
          {vers.length > 0 && <section className="tcsec tcbox tcvers" ref={el => { refs.current.ver = el }}>
            <div className="tcsech"><span className="tcno ov">v</span><h3>Phiên bản</h3></div>
            {l.les_dirty && <div className="tcvrow"><b>Đang soạn</b><span className="tstatus warn">Chưa ban hành</span><span className="sub">v{l.les_version + 1}</span><span /></div>}
            {vers.map(v => <div key={v.id} className={'tcvrow' + (snap?.id === v.id ? ' on' : '')}>
              <b>v{v.version}</b>
              {v.version === l.les_version ? <span className="tstatus ok">Đang dùng</span> : <span className="tstatus off">Đã thay thế</span>}
              <span className="sub">Ban hành {day(v.published_at)}{v.published_by && names[v.published_by] ? ' · ' + names[v.published_by] : ''}{v.pub_note ? ' · ' + v.pub_note : ''}</span>
              <span className="tcvacts">{snap?.id === v.id ? <small className="sub">Đang xem</small>
                : <button type="button" className="linkbtn" onClick={() => { setEd(null); setSnap(v); goto('ov') }}>Xem</button>}</span>
            </div>)}
          </section>}
        </div>
      </div>
    </div>
  </>
}

/** Ô nhỏ cho trang khác: biểu tượng trạng thái bài (dùng ở G3) */
export const LessonStatePill = ({ u }: { u: Pick<KUnit, 'les_version' | 'les_dirty'> }) => { const [t, c] = lessonState(u); return <span className={'pill ' + c}>{t}</span> }
