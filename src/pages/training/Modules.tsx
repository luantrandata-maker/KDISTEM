// Phân hệ 2 · Gói đào tạo, mô-đun, danh mục năng lực (chốt 12/12/2026, dữ liệu từ migration 210). Màn tham chiếu: canvas, màn 01–03.
// • TrainingPackagesPage: tab "Gói đào tạo" của Chương trình đào tạo (KDI): thẻ gói kiểu công nghệ như Gói STEM, ⋮ › Danh mục năng lực.
// • Mô-đun của gói (tiêu chí năng lực, yêu cầu tối thiểu, bộ kit PH3, bài PH1): ModuleInfo.tsx, trong khung Mô-đun & nội dung (13/12).
// • CompetencyCodes: danh mục năng lực của mô-đun (mã A1.1 + tên), KDI khai báo; mã đang dùng chỉ Ngừng dùng, không xoá được.
//   22/12 (248): đổi mã được cả khi mô-đun đã dùng (hỏi lại, thay ở mọi mô-đun); bỏ ô Nhóm (đã phân nhóm theo Thuộc năng lực).
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { DataTable, type Col, type TreeOut } from '../../components/DataTable'
import { HeadAction } from '../../components/PageFrame'
import { ElView } from '../../components/ElView'
import { SplitPane, SplitForm, SpInfo } from '../../components/SplitPane'
import { StatusSwitch, onOffSteps } from '../../components/StatusSwitch'
import { ActionBar, type Act } from '../../components/ActionBar'
import { MultiSelect } from '../../components/MultiSelect'
import { MoreMenu } from '../../components/MoreMenu'
import ImportExcel from '../../components/ImportExcel'
import { TechChip, techBg } from '../../components/TechCover'
import { usePackageSchoolRows } from '../ph1/status'
import { currentYear } from '../../lib/schoolPackages'
import { ProgramDetail, ProgramForm, type TProgram } from './Programs'
import { useCompetencyCodes, type Code, type MUnit } from './ModuleInfo'
import { PassRule } from './Criteria'
import { useCompetencies } from '../competency'
import { GroupTree, useGroupSel, type TreeNode } from '../../components/GroupTree'

const num = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',')
const COLORS = ['#1f5bb8', '#0f766e', '#9333ea', '#c2410c', '#0f3a76', '#15803d']
const ST: Record<string, [string, string]> = { draft: ['Nháp', 'warn'], pending: ['Chờ duyệt', 'warn'], approved: ['Đã duyệt', 'warn'], rejected: ['Trả lại', 'bad'],
  published: ['Đang dùng', 'good'], superseded: ['Đã thay thế', ''], archived: ['Ngừng dùng', ''] }

// ===== Danh mục năng lực =====
/** embedded (chốt 21/12): tab Tiêu chí của Khung năng lực (một màn với Năng lực), không có nút ← */
export function CompetencyCodes({ onBack, embedded }: { onBack?: () => void; embedded?: boolean }) {
  const [rk, setRk] = useState(0)
  const codes = useCompetencyCodes(rk)
  const [used, setUsed] = useState<Map<string, number>>(new Map())
  const [form, setForm] = useState<{ old: string | null; code: string; name: string; seq: string; comp: string } | null>(null)
  const [viewCode, setViewCode] = useState<string | null>(null)   // 22/12: tiêu chí ít thông tin mở ở khung phải (khung chia đôi), không mở trang riêng
  const comps = useCompetencies('teacher')
  const compName = (k: string | null) => k ? comps.find(c => c.key === k)?.name ?? k : 'Chưa ghép năng lực'
  const [sel, setSel] = useGroupSel('competency-codes-tree')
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
    const row = { code: form.code.trim().toUpperCase(), name: form.name.trim(), seq: Number(form.seq) || 0, comp_key: form.comp || null }
    if (!/^[A-Z][0-9]+(\.[0-9]+)*$/.test(row.code)) return setMsg(['Mã dạng chữ in hoa rồi số, ví dụ A1.1', true])
    if (!row.name) return setMsg(['Nhập tên tiêu chí', true])
    if (form.old && row.code !== form.old) {
      if (codes.some(c => c.code === row.code)) return setMsg([`Mã ${row.code} đã có tiêu chí khác dùng`, true])
      const n = used.get(form.old) ?? 0
      if (n > 0 && !confirm(`${form.old} đang dùng ở ${n} mô-đun. Đổi thành ${row.code} ở cả ${n} mô-đun?`)) return
      // 248: đổi mã ở danh mục và mọi mô-đun trong một lần
      const { error } = await supabase.rpc('training_competency_code_rename', { p_old: form.old, p_new: row.code })
      if (error) return setMsg([error.message, true])
    }
    const ok = await run(form.old ? supabase.from('training_competency_codes').update({ ...row, updated_at: new Date().toISOString() }).eq('code', row.code)
      : supabase.from('training_competency_codes').insert(row), `Đã lưu ${row.code}.`)
    if (ok) { setForm(null); setViewCode(row.code) }
  }
  const cols: Col<Code>[] = [
    { key: 'code', label: 'Mã', fixed: true, text: c => c.code, cell: c => <b>{c.code}</b> },
    { key: 'name', label: 'Tên tiêu chí', fixed: true, text: c => c.name, cell: c => c.name },
    { key: 'comp', label: 'Năng lực', text: c => compName(c.comp_key), cell: c => c.comp_key ? compName(c.comp_key) : <span className="pill warn">Chưa ghép</span> },
    { key: 'used', label: 'Mô-đun', text: c => String(used.get(c.code) ?? 0), cell: c => used.get(c.code) ?? '—' },
    { key: 'st', label: 'Trạng thái', text: c => c.active ? 'Đang dùng' : 'Ngừng dùng', cell: c => <span className={'pill ' + (c.active ? 'good' : 'inactive')}>{c.active ? 'Đang dùng' : 'Ngừng dùng'}</span> },
  ]
  const tree = (shown: Code[]): TreeOut<Code> => {
    const n = (k: string | null) => shown.filter(c => c.comp_key === k).length
    const nodes: TreeNode[] = [...comps.map(c => ({ key: c.key, label: c.name, count: n(c.key) })), { key: 'none', label: 'Chưa ghép năng lực', count: n(null) }]
      .filter(x => x.count > 0 || sel === 'a:' + x.key)   // nhánh 0 dòng ẩn, mục đang chọn vẫn giữ
    return { aside: <GroupTree nodes={nodes} total={shown.length} sel={sel} onSel={setSel} label="Năng lực" unit="tiêu chí" />,
      keep: c => sel === 'all' || (sel === 'a:none' ? !c.comp_key : sel === 'a:' + c.comp_key) }
  }
  const unmapped = codes.filter(c => c.active && !c.comp_key).length
  const view = viewCode ? codes.find(c => c.code === viewCode) ?? null : null
  const toForm = (c: Code) => { setMsg(null); setForm({ old: c.code, code: c.code, name: c.name, seq: String(c.seq), comp: c.comp_key ?? '' }) }
  const setActive = async (c: Code, v: boolean) => { await run(supabase.from('training_competency_codes').update({ active: v }).eq('code', c.code), v ? `Đã dùng lại ${c.code}.` : `Đã ngừng dùng ${c.code}.`) }
  const remove = async (c: Code) => { if (confirm(`Xoá ${c.code}?`) && await run(supabase.from('training_competency_codes').delete().eq('code', c.code), `Đã xoá ${c.code}.`)) setViewCode(null) }
  const pane = form ? <SplitForm title={form.old ? `Sửa ${form.old}` : 'Thêm tiêu chí'} onCancel={() => { setForm(null); setMsg(null) }} onSave={save} err={msg?.[1] ? msg[0] : null}>
      <label className="field"><span>Mã *</span><input value={form.code} maxLength={20} placeholder="A1.1" onChange={e => setForm({ ...form, code: e.target.value })} /></label>
      <label className="field s2"><span>Tên tiêu chí *</span><input value={form.name} maxLength={300} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
      <label className="field"><span>Thuộc năng lực</span><select value={form.comp} onChange={e => setForm({ ...form, comp: e.target.value })}>
        <option value="">Chưa ghép</option>{comps.map(c => <option key={c.key} value={c.key}>{c.name}</option>)}</select></label>
      <label className="field"><span>Thứ tự</span><input type="number" value={form.seq} onChange={e => setForm({ ...form, seq: e.target.value })} /></label>
    </SplitForm>
    : view ? <SplitPane title={`${view.code} · ${view.name}`} extra={!admin && <span className={'pill ' + (view.active ? 'good' : 'inactive')}>{view.active ? 'Đang dùng' : 'Ngừng dùng'}</span>} onClose={() => setViewCode(null)}
      actions={admin && <><StatusSwitch {...onOffSteps(view.active, `tiêu chí ${view.code}`, v => setActive(view, v))} onError={m => setMsg([m, true])} />
        <ActionBar items={[{ key: 'edit', label: 'Sửa', icon: 'pencil', onClick: () => toForm(view) },
          { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: () => remove(view) }] satisfies Act[]} /></>}>
      <SpInfo items={[['Mã', view.code], ['Tên tiêu chí', view.name], ['Thuộc năng lực', view.comp_key ? compName(view.comp_key) : <span className="pill warn">Chưa ghép</span>],
        ['Thứ tự', String(view.seq)], ['Mô-đun đang gắn', String(used.get(view.code) ?? 0)]]} />
    </SplitPane> : null
  const addBtn = admin ? <button type="button" className="primary ttadd" onClick={() => { setMsg(null); setViewCode(null); setForm({ old: null, code: '', name: '', seq: String(codes.length + 1), comp: sel.startsWith('a:') && sel !== 'a:none' ? sel.slice(2) : '' }) }}>+ Thêm tiêu chí</button> : undefined
  const body = <>
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    {/* 240 (chốt 19/12): Năng lực › Tiêu chí — cây 5 năng lực của khung nhà giáo + Chưa ghép; mỗi tiêu chí thuộc một năng lực */}
    {/* 22/12: tick nhiều tiêu chí rồi ghép một lần vào năng lực (ghép nốt các mã "Chưa ghép") */}
    <DataTable id="competency-codes" rows={codes} cols={cols} rowKey={c => c.code} fit noun="tiêu chí" tree={tree} className={admin ? 'ttpick' : undefined}
      bulk={admin ? (rs, clear) => <BulkComp n={rs.length} comps={comps} onPick={async k => {
        const ok = await run(supabase.from('training_competency_codes').update({ comp_key: k || null, updated_at: new Date().toISOString() }).in('code', rs.map(r => r.code)),
          k ? `Đã ghép ${rs.length} tiêu chí vào năng lực "${compName(k)}".` : `Đã bỏ ghép ${rs.length} tiêu chí.`)
        if (ok) clear()
      }} /> : undefined}
      onRow={c => { setForm(null); setMsg(null); setViewCode(c.code) }}
      pane={pane} paneCols={['code', 'name', 'st']} selKey={form && !form.old ? null : form?.old ?? viewCode}
      // 249: cách tính năng lực (ngưỡng Đạt) cạnh Nhập từ Excel; KDI sửa, người khác chỉ xem
      right={<span className="tools"><PassRule admin={admin} />
        {admin && <ImportExcel label="Nhập từ Excel" template="danh-muc-nang-luc.xlsx" columns={[{ key: 'code', label: 'Mã', required: true }, { key: 'name', label: 'Tên tiêu chí', required: true }, { key: 'comp', label: 'Năng lực' }]}
          sample={[['A1.1', '[Tên tiêu chí]', comps[0]?.name ?? '[Tên năng lực]']]} onMessage={(m, bad) => setMsg([m, !!bad])}
          onRecords={async recs => {
            // Cột Năng lực: tên hoặc mã năng lực của khung nhà giáo; trống = chưa ghép
            const findComp = (v?: string) => { const t = (v ?? '').trim().toLowerCase(); return !t ? null : comps.find(c => c.key === t || c.name.toLowerCase() === t)?.key ?? undefined }
            const rows = recs.map((r, i) => ({ code: r.code.trim().toUpperCase(), name: r.name.trim(), seq: i + 1, comp_key: findComp(r.comp) }))
            const bad = rows.filter(r => !/^[A-Z][0-9]+(\.[0-9]+)*$/.test(r.code) || !r.name)
            if (bad.length) return `Mã không hợp lệ: ${bad.map(r => r.code || '(trống)').join(', ')}. Không nhập dòng nào.`
            const noComp = rows.filter(r => r.comp_key === undefined)
            if (noComp.length) return `Không tìm thấy năng lực ở dòng: ${noComp.map(r => r.code).join(', ')}. Ghi đúng tên năng lực của khung nhà giáo hoặc để trống. Không nhập dòng nào.`
            const { error } = await supabase.from('training_competency_codes').upsert(rows, { onConflict: 'code' })
            if (error) return 'Không nhập được: ' + error.message
            setRk(k => k + 1); return `Đã nhập ${rows.length} tiêu chí.`
          }} />}
      </span>} />
  </>
  if (embedded) return <>{addBtn && <HeadAction>{addBtn}</HeadAction>}{body}</>
  return <ElView back="Gói đào tạo" onBack={onBack ?? (() => {})} title={<>Danh mục năng lực {unmapped > 0 && <span className="pill warn">{unmapped} tiêu chí chưa ghép năng lực</span>}</>}
    actions={addBtn}>{body}</ElView>
}

/** Thanh thao tác khi tick nhiều tiêu chí: chọn năng lực rồi Ghép */
function BulkComp({ comps, onPick }: { n?: number; comps: { key: string; name: string }[]; onPick: (k: string) => void }) {
  const [k, setK] = useState(comps[0]?.key ?? '')
  return <span className="tools">
    <span className="sub">Ghép vào</span>
    <select value={k} onChange={e => setK(e.target.value)} aria-label="Năng lực">{comps.map(c => <option key={c.key} value={c.key}>{c.name}</option>)}<option value="">Chưa ghép (bỏ ghép)</option></select>
    <button type="button" className="primary" onClick={() => onPick(k)}>Ghép</button>
  </span>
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
</span></HeadAction>}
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
