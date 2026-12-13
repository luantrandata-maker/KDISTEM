// Phân hệ 2 · Gói đào tạo, mô-đun, danh mục năng lực (chốt 12/12/2026, dữ liệu từ migration 210). Màn tham chiếu: canvas, màn 01–03.
// • TrainingPackagesPage: tab "Gói đào tạo" của Chương trình đào tạo (KDI): thẻ gói kiểu công nghệ như Gói STEM, ⋮ › Danh mục năng lực.
// • ModulePanel: trong chi tiết gói: mô-đun (cấp 1) với tiêu chí năng lực, yêu cầu tối thiểu, bộ kit (PH3), bài của chương trình (PH1).
// • CompetencyCodes: danh mục năng lực của mô-đun (mã A1.1 + tên), KDI khai báo; mã đang dùng chỉ Ngừng dùng, không xoá được.
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { DataTable, type Col } from '../../components/DataTable'
import { HeadAction } from '../../components/PageFrame'
import { ElView, HeadSave } from '../../components/ElView'
import { MultiSelect } from '../../components/MultiSelect'
import { MoreMenu } from '../../components/MoreMenu'
import ImportExcel from '../../components/ImportExcel'
import { TechChip, techBg } from '../../components/TechCover'
import { usePackageSchoolRows } from '../ph1/status'
import { currentYear } from '../../lib/schoolPackages'
import { ProgramDetail, ProgramForm, type TProgram } from './Programs'
import type { TUnit } from './Units'

type MUnit = TUnit & { competency_codes?: string[]; min_req?: string | null; equipment_type_ids?: string[]; topic_ids?: string[] }
type Code = { code: string; name: string; grp: string | null; seq: number; active: boolean }
const num = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',')
const COLORS = ['#1f5bb8', '#0f766e', '#9333ea', '#c2410c', '#0f3a76', '#15803d']
const ST: Record<string, [string, string]> = { draft: ['Nháp', 'warn'], pending: ['Chờ duyệt', 'warn'], approved: ['Đã duyệt', 'warn'], rejected: ['Trả lại', 'bad'],
  published: ['Đang dùng', 'good'], superseded: ['Đã thay thế', ''], archived: ['Ngừng dùng', ''] }

export function useCompetencyCodes(rk = 0) {
  const [codes, setCodes] = useState<Code[]>([])
  useEffect(() => { supabase.from('training_competency_codes').select('code, name, grp, seq, active').order('seq').order('code').then(({ data }) => setCodes((data as Code[]) ?? [])) }, [rk])
  return codes
}
const codeLabel = (c: Code) => `${c.code} · ${c.name}`

// ===== Mô-đun trong chi tiết gói =====
export function ModulePanel({ units, edit, onSaved, onMsg }: { units: MUnit[]; edit: boolean; onSaved: () => Promise<void> | void; onMsg: (m: string, err?: boolean) => void }) {
  const codes = useCompetencyCodes()
  const [kits, setKits] = useState<{ id: string; name: string }[]>([])
  const [topics, setTopics] = useState<{ id: string; title: string; grade: number }[]>([])
  const [open, setOpen] = useState<MUnit | null>(null)
  const [f, setF] = useState({ codes: [] as string[], min: '', kits: [] as string[], topics: [] as string[] })
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    supabase.from('equipment_types').select('id, name').order('name').then(({ data }) => setKits((data as { id: string; name: string }[]) ?? []))
    supabase.from('program_topics').select('id, title, grade').order('grade').order('seq').then(({ data }) => setTopics((data as { id: string; title: string; grade: number }[]) ?? []))
  }, [])
  const mods = units.filter(u => u.kind === 'subject').sort((a, b) => a.seq - b.seq)
  const hoursOf = (m: MUnit) => Number(m.hours) || units.filter(u => u.parent_id === m.id).reduce((a, u) => a + (Number(u.hours) || 0), 0)
  const nameOfKit = (id: string) => kits.find(k => k.id === id)?.name ?? '…'
  const nameOfTopic = (id: string) => { const t = topics.find(x => x.id === id); return t ? `Khối ${t.grade} · ${t.title}` : '…' }
  const cols: Col<MUnit>[] = [
    { key: 'name', label: 'Mô-đun', fixed: true, text: m => m.title, cell: m => <span title={`M${mods.indexOf(m) + 1}`}>{m.title}</span> },
    { key: 'h', label: 'Giờ', cell: m => num(hoursOf(m)) },
    { key: 'c', label: 'Tiêu chí năng lực', values: m => m.competency_codes ?? [], text: m => (m.competency_codes ?? []).join(' '),
      cell: m => m.competency_codes?.length ? <span className="mdchips">{m.competency_codes.map(c => <span key={c} className="pill blue" title={codes.find(x => x.code === c)?.name}>{c}</span>)}</span> : '—' },
    { key: 'min', label: 'Yêu cầu tối thiểu', off: true, text: m => m.min_req ?? '', cell: m => m.min_req || '—' },
    { key: 'kit', label: 'Bộ kit (PH3)', text: m => String(m.equipment_type_ids?.length ?? 0), cell: m => m.equipment_type_ids?.length ? <span title={m.equipment_type_ids.map(nameOfKit).join(', ')}>{m.equipment_type_ids.length} bộ kit</span> : '—' },
    { key: 'tp', label: 'Bài PH1', text: m => String(m.topic_ids?.length ?? 0), cell: m => m.topic_ids?.length ? <span title={m.topic_ids.map(nameOfTopic).join('\n')}>{m.topic_ids.length} bài</span> : '—' },
  ]
  const start = (m: MUnit) => { setOpen(m); setF({ codes: m.competency_codes ?? [], min: m.min_req ?? '', kits: m.equipment_type_ids ?? [], topics: m.topic_ids ?? [] }) }
  async function save() {
    if (!open) return
    setBusy(true)
    const { error } = await supabase.from('training_program_units').update({ competency_codes: f.codes, min_req: f.min.trim() || null, equipment_type_ids: f.kits, topic_ids: f.topics }).eq('id', open.id)
    setBusy(false)
    if (error) return onMsg(error.message, true)
    onMsg(`Đã lưu mô-đun "${open.title}".`); setOpen(null); await onSaved()
  }
  if (open) return <div className="panel pdcard">
    <ElView back="Mô-đun của gói" onBack={() => setOpen(null)} title={`M${mods.indexOf(open) + 1} · ${open.title}`} actions={<HeadSave onCancel={() => setOpen(null)} onSave={busy ? undefined : save} />}>
      <div className="formgrid g3">
        <div className="field wide"><span>Tiêu chí năng lực</span>
          <MultiSelect value={f.codes} onChange={v => setF({ ...f, codes: v })} ariaLabel="Tiêu chí năng lực" placeholder="Chọn từ danh mục năng lực…"
            options={codes.filter(c => c.active || f.codes.includes(c.code)).map(c => ({ value: c.code, label: codeLabel(c), group: c.grp ?? undefined }))}
            empty="Danh mục năng lực trống: thêm ở ⋮ › Danh mục năng lực" /></div>
        <label className="field wide"><span>Yêu cầu tối thiểu</span><textarea rows={2} maxLength={1000} value={f.min} onChange={e => setF({ ...f, min: e.target.value })}
          placeholder="VD: tham dự ≥ 80% thời lượng, hoàn thành sản phẩm thực hành" /></label>
        <div className="field s2"><span>Bộ kit dùng (PH3)</span>
          <MultiSelect value={f.kits} onChange={v => setF({ ...f, kits: v })} ariaLabel="Bộ kit" placeholder="Chọn thiết bị, bộ kit…" options={kits.map(k => [k.id, k.name] as [string, string])} /></div>
        <div className="field wide"><span>Bài của chương trình (PH1)</span>
          <MultiSelect value={f.topics} onChange={v => setF({ ...f, topics: v })} ariaLabel="Bài của chương trình" placeholder="Chọn chủ đề…"
            options={topics.map(t => ({ value: t.id, label: t.title, group: `Khối ${t.grade}` }))} /></div>
      </div>
    </ElView>
  </div>
  return <div className="panel pdcard">
    <h4 style={{ margin: 0 }}>Mô-đun của gói</h4>
    <DataTable id="pkg-modules" rows={mods} cols={cols} rowKey={m => m.id} fitCols simple className="ttwrap" noun="mô-đun"
      onRow={edit ? start : undefined} empty="Chưa có mô-đun: thêm ở bảng Mô-đun & nội dung." />
  </div>
}

// ===== Danh mục năng lực =====
export function CompetencyCodes({ onBack }: { onBack: () => void }) {
  const [rk, setRk] = useState(0)
  const codes = useCompetencyCodes(rk)
  const [used, setUsed] = useState<Map<string, number>>(new Map())
  const [form, setForm] = useState<{ old: string | null; code: string; name: string; grp: string; seq: string } | null>(null)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [admin, setAdmin] = useState(false)
  useEffect(() => { supabase.rpc('is_platform_admin').then(({ data }) => setAdmin(!!data)) }, [])
  useEffect(() => {
    supabase.from('training_program_units').select('competency_codes').eq('kind', 'subject').then(({ data }) => {
      const m = new Map<string, number>(); ((data ?? []) as { competency_codes: string[] }[]).forEach(u => (u.competency_codes ?? []).forEach(c => m.set(c, (m.get(c) ?? 0) + 1))); setUsed(m)
    })
  }, [rk])
  const run = async (q: PromiseLike<{ error: { message: string } | null }>, ok: string) => {
    const { error } = await q
    if (error) { setMsg([error.message, true]); return false }
    setMsg([ok, false]); setRk(k => k + 1); return true
  }
  async function save() {
    if (!form) return
    const row = { code: form.code.trim().toUpperCase(), name: form.name.trim(), grp: form.grp.trim() || null, seq: Number(form.seq) || 0 }
    if (!/^[A-Z][0-9]+(\.[0-9]+)*$/.test(row.code)) return setMsg(['Mã dạng chữ in hoa rồi số, ví dụ A1.1', true])
    if (!row.name) return setMsg(['Nhập tên tiêu chí', true])
    const ok = await run(form.old ? supabase.from('training_competency_codes').update({ ...row, updated_at: new Date().toISOString() }).eq('code', form.old)
      : supabase.from('training_competency_codes').insert(row), `Đã lưu ${row.code}.`)
    if (ok) setForm(null)
  }
  if (form) return <ElView back="Danh mục năng lực" onBack={() => setForm(null)} title={form.old ? `Sửa ${form.old}` : 'Thêm năng lực'} actions={<HeadSave onCancel={() => setForm(null)} onSave={save} />}>
    {msg && msg[1] && <p className="msg" role="status"><b>{msg[0]}</b></p>}
    <div className="formgrid g3">
      <label className="field"><span>Mã *</span><input value={form.code} disabled={!!form.old && (used.get(form.old) ?? 0) > 0} maxLength={20} placeholder="A1.1" onChange={e => setForm({ ...form, code: e.target.value })} /></label>
      <label className="field s2"><span>Tên tiêu chí *</span><input value={form.name} maxLength={300} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
      <label className="field s2"><span>Nhóm</span><input value={form.grp} maxLength={120} placeholder="A · Kiến thức STEM" onChange={e => setForm({ ...form, grp: e.target.value })} /></label>
      <label className="field"><span>Thứ tự</span><input type="number" value={form.seq} onChange={e => setForm({ ...form, seq: e.target.value })} /></label>
    </div>
  </ElView>
  const cols: Col<Code>[] = [
    { key: 'code', label: 'Mã', fixed: true, text: c => c.code, cell: c => <b>{c.code}</b> },
    { key: 'name', label: 'Tên tiêu chí', fixed: true, text: c => c.name, cell: c => c.name },
    { key: 'grp', label: 'Nhóm', text: c => c.grp ?? '', cell: c => c.grp || '—' },
    { key: 'used', label: 'Mô-đun', text: c => String(used.get(c.code) ?? 0), cell: c => used.get(c.code) ?? '—' },
    { key: 'st', label: 'Trạng thái', text: c => c.active ? 'Đang dùng' : 'Ngừng dùng', cell: c => <span className={'pill ' + (c.active ? 'good' : 'inactive')}>{c.active ? 'Đang dùng' : 'Ngừng dùng'}</span> },
  ]
  return <ElView back="Gói đào tạo" onBack={onBack} title="Danh mục năng lực">
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    <DataTable id="competency-codes" rows={codes} cols={cols} rowKey={c => c.code} fit noun="năng lực"
      onRow={admin ? c => setForm({ old: c.code, code: c.code, name: c.name, grp: c.grp ?? '', seq: String(c.seq) }) : undefined}
      rowMenu={admin ? c => [
        c.active ? { label: 'Ngừng dùng', danger: true, onClick: () => { if (confirm(`Ngừng dùng ${c.code}? Mô-đun đang gắn mã này vẫn giữ, mã không còn trong danh sách chọn.`)) run(supabase.from('training_competency_codes').update({ active: false }).eq('code', c.code), `Đã ngừng dùng ${c.code}.`) } }
          : { label: 'Dùng lại', onClick: () => run(supabase.from('training_competency_codes').update({ active: true }).eq('code', c.code), `Đã dùng lại ${c.code}.`) },
        { label: 'Xoá', danger: true, onClick: () => { if (confirm(`Xoá ${c.code}?`)) run(supabase.from('training_competency_codes').delete().eq('code', c.code), `Đã xoá ${c.code}.`) } },
      ] : undefined}
      right={admin && <span className="tools">
        <ImportExcel label="Nhập từ Excel" template="danh-muc-nang-luc.xlsx" columns={[{ key: 'code', label: 'Mã', required: true }, { key: 'name', label: 'Tên tiêu chí', required: true }, { key: 'grp', label: 'Nhóm' }]}
          sample={[['A1.1', '[Tên tiêu chí]', 'A · [Tên nhóm]']]} onMessage={(m, bad) => setMsg([m, !!bad])}
          onRecords={async recs => {
            const rows = recs.map((r, i) => ({ code: r.code.trim().toUpperCase(), name: r.name.trim(), grp: r.grp?.trim() || null, seq: i + 1 }))
            const bad = rows.filter(r => !/^[A-Z][0-9]+(\.[0-9]+)*$/.test(r.code) || !r.name)
            if (bad.length) return `Mã không hợp lệ: ${bad.map(r => r.code || '(trống)').join(', ')}. Không nhập dòng nào.`
            const { error } = await supabase.from('training_competency_codes').upsert(rows, { onConflict: 'code' })
            if (error) return 'Không nhập được: ' + error.message
            setRk(k => k + 1); return `Đã nhập ${rows.length} năng lực.`
          }} />
        <HeadAction><button type="button" className="primary ttadd" onClick={() => { setMsg(null); setForm({ old: null, code: '', name: '', grp: '', seq: String(codes.length + 1) }) }}>+ Thêm năng lực</button></HeadAction>
      </span>} />
  </ElView>
}

// ===== Tab Gói đào tạo =====
export function TrainingPackagesPage({ go }: { go?: (page: string) => void } = {}) {
  const [list, setList] = useState<TProgram[] | null>(null)
  const [units, setUnits] = useState<MUnit[]>([])
  const [schools, setSchools] = useState<Map<string, Set<string>>>(new Map())
  const [admin, setAdmin] = useState(false)
  const [view, setView] = useState<{ kind: 'new' } | { kind: 'open'; id: string } | { kind: 'codes' } | null>(null)
  const [rk, setRk] = useState(0)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  // Tổng = trường đang dùng gói STEM năm học hiện tại (chốt 13/12, như thẻ Gói STEM)
  const stemRows = usePackageSchoolRows(currentYear())
  const totSchools = new Set(stemRows.filter(x => x.package_id).map(x => x.org_id)).size
  useEffect(() => { supabase.rpc('training_program_can_create').then(({ data }) => setAdmin(!!data)) }, [])
  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.from('training_programs').select('*').eq('is_package', true).order('code')
      if (error) { setMsg([error.message, true]); setList([]); return }
      const ps = (data as unknown as TProgram[]) ?? []
      setList(ps)
      if (!ps.length) return
      const [u, it] = await Promise.all([
        supabase.from('training_program_units').select('id, program_id, kind, hours, parent_id, competency_codes').in('program_id', ps.map(p => p.id)),
        supabase.from('training_plan_items').select('program_id, training_plans(training_plan_orgs(org_id))').in('program_id', ps.map(p => p.id)),
      ])
      setUnits((u.data as unknown as MUnit[]) ?? [])
      // Trường đã đào tạo theo họ gói: trường có ít nhất một đợt dùng gói (mọi phiên bản)
      const fam = new Map(ps.map(p => [p.id, p.family_id ?? p.id]))
      const m = new Map<string, Set<string>>()
      ;((it.data ?? []) as unknown as { program_id: string; training_plans: { training_plan_orgs: { org_id: string }[] } | null }[]).forEach(r => {
        const f = fam.get(r.program_id) ?? r.program_id, s = m.get(f) ?? new Set<string>()
        r.training_plans?.training_plan_orgs?.forEach(o => s.add(o.org_id)); m.set(f, s)
      })
      setSchools(m)
    })()
  }, [rk])
  // Mỗi họ gói một thẻ: bản đang dùng, chưa có thì bản mới nhất
  const cards = useMemo(() => {
    const by = new Map<string, TProgram[]>()
    ;(list ?? []).forEach(p => { const f = p.family_id ?? p.id; by.set(f, [...(by.get(f) ?? []), p]) })
    return [...by.entries()].map(([f, vs]) => ({ fam: f, p: vs.find(v => v.status === 'published') ?? [...vs].sort((a, b) => b.version_no - a.version_no)[0] }))
      .sort((a, b) => a.p.title.localeCompare(b.p.title, 'vi'))
  }, [list])

  if (view?.kind === 'codes') return <CompetencyCodes onBack={() => setView(null)} />
  if (view?.kind === 'new') return <ProgramForm admin={admin} pkg back="Gói đào tạo" onBack={() => setView(null)} onSaved={id => { setRk(k => k + 1); setView({ kind: 'open', id }) }} />
  if (view?.kind === 'open') return <ProgramDetail key={view.id + ':' + rk} id={view.id} admin={admin} go={go} back="Gói đào tạo" onBack={() => { setView(null); setRk(k => k + 1) }}
    onOpen={id => { setRk(k => k + 1); setView({ kind: 'open', id }) }} onMsg={m => { setMsg(m); setRk(k => k + 1) }} />

  return <>
    {admin && <HeadAction><span className="tools">
      <button type="button" className="primary ttadd" onClick={() => setView({ kind: 'new' })}>+ Thêm gói</button>
      <MoreMenu label="⋮"><button type="button" onClick={() => setView({ kind: 'codes' })}>Danh mục năng lực</button></MoreMenu></span></HeadAction>}
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    {!list ? <p className="sub">Đang tải…</p> : !cards.length ? <p className="sub">Chưa có gói đào tạo. {admin ? 'Bấm "+ Thêm gói", hoặc mở một chương trình ở tab Tất cả chương trình và tick "Là gói đào tạo".' : ''}</p>
      : <div className="tpkgs">{cards.map(({ fam, p }, k) => {
        const mods = units.filter(u => u.program_id === p.id && u.kind === 'subject')
        const hours = units.filter(u => u.program_id === p.id && u.kind === 'content').reduce((a, u) => a + (Number(u.hours) || 0), 0)
        const comp = new Set(mods.flatMap(m => m.competency_codes ?? [])).size
        const n = schools.get(fam)?.size ?? 0, color = COLORS[k % COLORS.length], st = ST[p.status] ?? [p.status, '']
        return <div key={fam} className={'pkgc' + (p.status === 'draft' ? ' draft' : '')} role="button" tabIndex={0} style={{ '--c': color } as React.CSSProperties}
          onClick={() => setView({ kind: 'open', id: p.id })} onKeyDown={e => { if (e.key === 'Enter') setView({ kind: 'open', id: p.id }) }}>
          <div className="pkgc-head" style={{ backgroundColor: color, backgroundImage: techBg(color, null) }}>
            <TechChip />
            <div className="bar" style={{ margin: 0, gap: 6 }}><b className="pkgc-name">{p.title}</b>
              <span style={{ marginLeft: 'auto' }} className={'pill pkgc-st ' + (p.status === 'published' ? 'on' : 'off')}>{st[0]}</span></div>
            <small className="pkgc-desc" title={p.description ?? ''}>{p.description || 'Chưa có mô tả.'}</small>
          </div>
          <i className="pkgc-line" aria-hidden="true" />
          <div className="pkgc-body">
            <div className="pkgc-row">✓<div>{mods.length} mô-đun · {num(hours)} giờ</div></div>
            <div className="pkgc-row">✓<div>{comp} tiêu chí năng lực</div></div>
            <div className="pkgc-cnt">Trường đã đào tạo <b>{n}<span className="pkgc-tot">/{totSchools}</span></b>{totSchools ? <span className="pkgc-pct">{Math.round(100 * n / totSchools)}%</span> : null}</div>
            <div className="pkgc-foot"><b>v{p.version_no}</b><span className="pkgc-more">Xem chi tiết ›</span></div>
          </div>
        </div>
      })}</div>}
  </>
}
