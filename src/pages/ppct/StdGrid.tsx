import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useStemTracks, trackLabel, TRACK_COLOR, type StemTrack } from '../../lib/stemTracks'
import { loadFrame, loadPackages, type PackageItem, type ProgramPackage, type ProgramTopic } from '../../lib/programFrame'
import { Drawer, FormActions } from '../../components/Drawer'
import { YearSelect } from '../../components/YearSelect'
import { FitScreen } from '../../components/FitScreen'
import { schoolYear } from '../department/Governance'
import { calendarWeeks, createPlan, DEFAULT_REST, LEVELS, loadPlans, PKG_C, pkgTopics, weeksNeeded, type Plan, type PkgTopic, type RestWeek, loadSchoolPlans, type SchoolPlan } from './lib'
import { PlanDetail } from './PlanDetail'
import { PublishForm } from './Publish'
import '../../styles/ppct.css'

// Bản chuẩn theo gói (v254): hàng Khối 1–12 nhóm theo cấp, cột Gói STEM. Mỗi ô là một bản phân phối chuẩn của Gói × Khối
// trong năm học: tên ngắn + trạng thái (● v1 đã phát hành, Nháp). Ô "Chưa có" bấm + để tạo nhanh với giá trị mặc định,
// bấm vào ô để mở form tạo. Tick nhiều ô để tạo nhanh hoặc phát hành cùng lúc. Bấm ô đã có để mở chi tiết.

export type Ctx = { tracks: StemTrack[]; topics: ProgramTopic[]; items: PackageItem[]; packages: ProgramPackage[] }

const SchoolIco = () => <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
  <path d="M3 21h18M5 21V10l7-5 7 5v11M9 21v-5h6v5M12 9v2" /></svg>

export const defaultName = (p: ProgramPackage, g: number) => `${p.name} K${g}`
export const defaultPpw = (periods: number, teach: number) => Math.max(1, Math.ceil(periods / Math.max(1, teach)))

export function StdGrid() {
  const { tracks } = useStemTracks()
  const [ctx, setCtx] = useState<Omit<Ctx, 'tracks'>>({ topics: [], items: [], packages: [] })
  const [year, setYear] = useState(schoolYear())
  const [q, setQ] = useState('')
  const [lvl, setLvl] = useState('')
  const [plans, setPlans] = useState<Plan[]>([])
  const [admin, setAdmin] = useState(false)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [form, setForm] = useState<{ pkg: string; grade: number } | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [sps, setSps] = useState<SchoolPlan[]>([])
  const [pub, setPub] = useState<Plan[] | null>(null)

  useEffect(() => {
    supabase.rpc('is_platform_admin').then(({ data }) => setAdmin(!!data))
    Promise.all([loadFrame(), loadPackages()]).then(([f, p]) => {
      setCtx({ topics: f.topics, items: p.items, packages: p.packages.filter(x => x.active) })
      if (f.error || p.error) setMsg([f.error || p.error, true])
    })
  }, [])
  const reload = () => Promise.all([loadPlans(year), loadSchoolPlans(year)]).then(([r, s]) => { setPlans(r.plans); setSps(s); if (r.error) setMsg([r.error, true]) })
  useEffect(() => { reload(); setSel(new Set()) }, [year])

  const full: Ctx = { ...ctx, tracks }
  const topicsOf = (pkg: string, g: number) => pkgTopics(ctx.topics, ctx.items, pkg, g, tracks)
  const series = useMemo(() => {
    const m = new Map<string, { pub?: Plan; draft?: Plan }>()
    for (const p of plans) {
      const k = p.package_id + '|' + p.grade; const s = m.get(k) ?? {}
      if (p.status === 'draft') s.draft = p
      else if (p.status === 'published') s.pub = p
      m.set(k, s)
    }
    return m
  }, [plans])
  const hasContent = (pkg: string, g: number) => ctx.items.some(i => i.package_id === pkg && i.grade === g)
  const pkgColor = (k: number) => ctx.packages[k]?.color || PKG_C[k % PKG_C.length]

  async function quick(cells: [string, number][]) {
    setBusy(true); setMsg(null)
    let n = 0
    for (const [pkg, g] of cells) {
      const p = ctx.packages.find(x => x.id === pkg); if (!p) continue
      const tp = topicsOf(pkg, g)
      const total = tp.reduce((a, x) => a + (x.topic.periods || 1), 0)
      // Tuần học, tuần nghỉ lấy từ Lịch năm học (174); chưa có lịch thì dùng mặc định
      const cal = await calendarWeeks(year)
      const wk = cal ?? { weeks_hk1: 18, weeks_hk2: 17, rest_weeks: DEFAULT_REST }
      const meta = { package_id: pkg, grade: g, school_year: year, name: defaultName(p, g), ...wk,
        periods_per_week: defaultPpw(total, wk.weeks_hk1 + wk.weeks_hk2 - wk.rest_weeks.length), note: '' }
      const r = await createPlan(meta, tp, tracks, true)
      if (r.error) { setMsg([`${meta.name}: ${r.error}`, true]); break }
      n++
    }
    await reload(); setSel(new Set()); setBusy(false)
    if (n) setMsg([`Đã tạo ${n} bản nháp và xếp chủ đề vào tuần.`, false])
  }
  const publish = (ids: string[]) => { setMsg(null); setPub(plans.filter(p => ids.includes(p.id))) }
  const nSchools = (pkg: string, g: number) => sps.filter(x => x.package_id === pkg && x.grade === g).length

  if (open) return <PlanDetail id={open} ctx={full} admin={admin} onBack={() => { setOpen(null); reload() }} onOpen={setOpen} />

  const ql = q.trim().toLowerCase()
  const selCells = [...sel].map(k => { const [p, g] = k.split('|'); return [p, Number(g)] as [string, number] })
  const toCreate = selCells.filter(([p, g]) => !series.get(p + '|' + g)?.draft && !series.get(p + '|' + g)?.pub)
  const toPublish = selCells.map(([p, g]) => series.get(p + '|' + g)?.draft?.id).filter(Boolean) as string[]
  const tog = (k: string) => setSel(s => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n })
  const fp = form && ctx.packages.find(p => p.id === form.pkg)

  return (
    <div className="pp">
      <div className="pp-bar">
        <input className="pp-search" placeholder="Tìm tên bản..." value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm tên bản" />
        <YearSelect value={year} onChange={setYear} />
        <select value={lvl} onChange={e => setLvl(e.target.value)} aria-label="Cấp">
          <option value="">Cấp: Tất cả</option>{LEVELS.map(([l]) => <option key={l} value={l}>{l}</option>)}
        </select>
      </div>
      {msg && <p className={'msg' + (msg[1] ? ' err' : ' ok')}>{msg[0]}</p>}
      {sel.size > 0 && <div className="pp-selbar">
        <b>Đã chọn {sel.size} ô</b>
        {toCreate.length > 0 && <button type="button" className="primary" disabled={busy} onClick={() => quick(toCreate)}>+ Tạo nhanh {toCreate.length} bản</button>}
        {toPublish.length > 0 && <button type="button" className="primary" disabled={busy} onClick={() => publish(toPublish)}>Phát hành {toPublish.length} bản nháp</button>}
        <button type="button" onClick={() => setSel(new Set())}>Bỏ chọn</button>
      </div>}
      <FitScreen className="pp-gridwrap">
        <table className="pp-grid">
          <thead><tr>
            <th className="pp-k">Khối</th>
            {ctx.packages.map((p, k) => <th key={p.id} style={{ borderTopColor: pkgColor(k), background: `linear-gradient(${pkgColor(k)}12, ${pkgColor(k)}12), #fff` }}>{p.name}{p.description && <span className="pp-desc"> · {p.description}</span>}</th>)}
          </tr></thead>
          {LEVELS.filter(([l]) => !lvl || l === lvl).map(([l, grades]) => {
            const n = grades.reduce((a, g) => a + ctx.packages.filter(p => series.get(p.id + '|' + g)?.pub || series.get(p.id + '|' + g)?.draft).length, 0)
            return <tbody key={l}>
              <tr className="pp-lv"><td colSpan={ctx.packages.length + 1}><b>{l}</b> <span className="sub">{grades.length} khối · {n} bản</span></td></tr>
              {grades.map(g => <tr key={g}>
                <td className="pp-k"><b>K{g}</b></td>
                {ctx.packages.map((p, k) => {
                  const key = p.id + '|' + g; const s = series.get(key) ?? {}
                  const bg = pkgColor(k) + '0d'
                  if (!hasContent(p.id, g)) return <td key={p.id} style={{ background: bg }}><div className="pp-cell none" title="Gói không có nội dung ở khối này">—</div></td>
                  const shown = s.pub ?? s.draft
                  if (ql && !(shown?.name ?? '').toLowerCase().includes(ql)) return <td key={p.id} style={{ background: bg }} />
                  if (!shown) return <td key={p.id} style={{ background: bg }}>
                    <div className="pp-cell empty" role="button" tabIndex={0} onClick={() => admin && setForm({ pkg: p.id, grade: g })}
                      onKeyDown={e => e.key === 'Enter' && admin && setForm({ pkg: p.id, grade: g })}>
                      {admin && <input type="checkbox" checked={sel.has(key)} onClick={e => e.stopPropagation()} onChange={() => tog(key)} aria-label={`Chọn ${p.name} K${g}`} />}
                      <span>Chưa có</span>
                      {admin && <button type="button" className="pp-plus" title="Tạo nhanh với giá trị mặc định" disabled={busy}
                        onClick={e => { e.stopPropagation(); quick([[p.id, g]]) }}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg></button>}
                    </div></td>
                  return <td key={p.id} style={{ background: bg }}>
                    <div className="pp-cell" role="button" tabIndex={0} onClick={() => setOpen((s.draft ?? s.pub)!.id)} onKeyDown={e => e.key === 'Enter' && setOpen((s.draft ?? s.pub)!.id)}>
                      {admin && s.draft && <input type="checkbox" checked={sel.has(key)} onClick={e => e.stopPropagation()} onChange={() => tog(key)} aria-label={`Chọn ${shown.name}`} />}
                      <span className="pp-name">{shown.name}</span>
                      {s.pub && <span className="pp-st"><i className="pp-dot" />v{s.pub.version}<span className="pp-sch" title="Số trường đang dùng"> · <SchoolIco /> {nSchools(p.id, g)}</span></span>}
                      {s.draft && <span className="pp-draft">Nháp{s.pub ? ` v${s.draft.version}` : ''}</span>}
                    </div></td>
                })}
              </tr>)}
            </tbody>
          })}
        </table>
      </FitScreen>
      <p className="pp-legend sub"><i className="pp-dot" /> Đã phát hành · v1 · <SchoolIco /> số trường đang dùng <span className="pp-draft">Nháp</span></p>
      {pub && <Drawer title="Phát hành bản phân phối chuẩn" closeOnOutside={false} onClose={() => setPub(null)}>
        <PublishForm plans={pub} onCancel={() => setPub(null)} onDone={m => { setPub(null); setSel(new Set()); reload().then(() => setMsg([m, false])) }} />
      </Drawer>}
      {form && fp && <Drawer title="Tạo bản phân phối chuẩn" closeOnOutside={false} onClose={() => setForm(null)}>
        <CreateForm pkg={fp} grade={form.grade} year={year} topics={topicsOf(fp.id, form.grade)} tracks={tracks}
          onCancel={() => setForm(null)} onSaved={id => { setForm(null); reload(); setOpen(id) }} />
      </Drawer>}
    </div>
  )
}

function CreateForm({ pkg, grade, year: y0, topics, tracks, onCancel, onSaved }: {
  pkg: ProgramPackage; grade: number; year: string; topics: PkgTopic[]; tracks: StemTrack[]; onCancel: () => void; onSaved: (id: string) => void
}) {
  const total = topics.reduce((a, x) => a + (x.topic.periods || 1), 0)
  const [name, setName] = useState(defaultName(pkg, grade))
  const [year, setYear] = useState(y0)
  const [h1, setH1] = useState(18)
  const [h2, setH2] = useState(17)
  const [rest, setRest] = useState<RestWeek[]>(DEFAULT_REST)
  // Tuần học và tuần nghỉ lấy từ Lịch năm học (Thiết lập chung); chỉ nhập tay khi năm học chưa có lịch
  const [cal, setCal] = useState<'loading' | 'ok' | 'none'>('loading')
  useEffect(() => {
    let live = true; setCal('loading')
    calendarWeeks(year).then(c => { if (!live) return; if (c) { setH1(c.weeks_hk1); setH2(c.weeks_hk2); setRest(c.rest_weeks); setCal('ok') } else setCal('none') })
    return () => { live = false }
  }, [year])
  const fromCal = cal === 'ok'
  const [ppw, setPpw] = useState(defaultPpw(total, 35 - DEFAULT_REST.length))
  const [fill, setFill] = useState(true)
  const [note, setNote] = useState('')
  const [addW, setAddW] = useState('')
  const [addL, setAddL] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const teach = h1 + h2 - rest.filter(r => r.week <= h1 + h2).length
  const need = weeksNeeded(total, ppw)
  const byTrack = tracks.map(t => ({ t, list: topics.filter(x => x.track_code === t.code) })).filter(x => x.list.length)

  async function save() {
    if (!name.trim()) return setErr('Nhập tên bản.')
    setBusy(true); setErr('')
    const r = await createPlan({ package_id: pkg.id, grade, school_year: year, name: name.trim(), weeks_hk1: h1, weeks_hk2: h2,
      periods_per_week: ppw, rest_weeks: [...rest].sort((a, b) => a.week - b.week), note }, topics, tracks, fill)
    setBusy(false)
    if (r.error && !r.id) return setErr(r.error)
    onSaved(r.id)
  }
  function addRest() {
    const w = Number(addW)
    if (!w || w < 1 || w > h1 + h2) return setErr(`Tuần nghỉ phải từ 1 đến ${h1 + h2}.`)
    setErr(''); setRest(r => [...r.filter(x => x.week !== w), { week: w, label: addL.trim() || 'Nghỉ' }].sort((a, b) => a.week - b.week)); setAddW(''); setAddL('')
  }

  return (
    <div className="pp-form">
      <FormActions>
        <button type="button" className="primary" disabled={busy} onClick={save}>{fill ? 'Lưu và rải tự động' : 'Lưu'}</button>
        <button type="button" onClick={onCancel}>Huỷ</button>
      </FormActions>
      {err && <p className="msg err">{err}</p>}
      <div className="pp-f2">
        <label className="field">Gói STEM *<input value={pkg.name} disabled /><span className="sub">Lấy theo cột đã bấm</span></label>
        <label className="field">Khối *<input value={`K${grade}`} disabled /><span className="sub">Lấy theo hàng đã bấm</span></label>
        <label className="field">Tên bản *<input value={name} maxLength={120} onChange={e => setName(e.target.value)} /><span className="sub">Tự đặt, sửa được</span></label>
        <label className="field">Năm học *<YearSelect value={year} onChange={setYear} /></label>
        <label className="field">Số tuần học kỳ 1<input type="number" min={1} max={30} value={h1} disabled={fromCal} onChange={e => setH1(Math.max(1, Math.min(30, +e.target.value || 1)))} /></label>
        <label className="field">Số tuần học kỳ 2<input type="number" min={1} max={30} value={h2} disabled={fromCal} onChange={e => setH2(Math.max(1, Math.min(30, +e.target.value || 1)))} /></label>
        <label className="field">Số tiết mỗi tuần
          <select value={ppw} onChange={e => setPpw(+e.target.value)}>{[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{n}</option>)}</select>
          <span className="sub">Mặc định theo số tiết của gói</span></label>
        <div className="field">Tuần nghỉ chung
          <span className="sub">{cal === 'loading' ? 'Đang lấy Lịch năm học…' : fromCal ? `Lấy từ Lịch năm học ${year} (Thiết lập chung), sửa ở đó` : `Năm học ${year} chưa có Lịch năm học, đang nhập tay`}</span>
          <div className="pp-chips">
            {rest.map(r => <span key={r.week} className="pp-chip">Tuần {r.week} · {r.label}{!fromCal && <button type="button" aria-label={`Bỏ tuần ${r.week}`} onClick={() => setRest(x => x.filter(y => y.week !== r.week))}>×</button>}</span>)}
          </div>
          {!fromCal && <div className="pp-addrest">
            <input type="number" placeholder="Tuần" value={addW} onChange={e => setAddW(e.target.value)} aria-label="Tuần nghỉ" />
            <input placeholder="Lý do (VD Thi HK1)" value={addL} onChange={e => setAddL(e.target.value)} aria-label="Lý do nghỉ" />
            <button type="button" className="linkbtn" onClick={addRest}>+ Thêm</button>
          </div>}
        </div>
      </div>
      <h4 className="pp-h">Nội dung lấy từ gói <span className="sub">· không chọn tay, sửa ở Gói STEM</span></h4>
      <table className="table pp-tbl">
        <thead><tr><th>Loại chương trình</th><th>Chủ đề/ Dự án</th><th>Tiết</th><th>Phạm vi</th></tr></thead>
        <tbody>
          {byTrack.map(({ t, list }) => <tr key={t.code}>
            <td><span className="progchip" style={{ background: TRACK_COLOR[t.code], color: '#fff' }}>{trackLabel(t.code)}</span>{t.name}</td>
            <td>{list.length}</td><td>{list.reduce((a, x) => a + (x.topic.periods || 1), 0)}</td>
            <td>{(t as StemTrack & { school_pick_topics?: boolean }).school_pick_topics ? <span className="pp-pill warn">Trường chọn chủ đề</span> : <span className="pp-pill info">Bắt buộc</span>}</td>
          </tr>)}
          {!byTrack.length && <tr><td colSpan={4} className="sub">Gói chưa có chủ đề nào ở khối này.</td></tr>}
        </tbody>
      </table>
      <div className="pp-sum">
        Tổng <b>{topics.length}</b> chủ đề · <b>{total}</b> tiết · Cần <b>{need}</b> tuần · có <b>{teach}</b> tuần học
        {need <= teach ? <span className="pp-ok">✓ Đủ tuần{teach - need > 0 ? ` · dư ${teach - need} tuần cuối năm` : ''}</span> : <span className="pp-bad">Thiếu {need - teach} tuần, hãy tăng số tiết mỗi tuần</span>}
      </div>
      <label className="pp-chk"><input type="checkbox" checked={fill} onChange={e => setFill(e.target.checked)} /> Rải đều chủ đề vào các tuần ngay sau khi lưu</label>
      <label className="field">Ghi chú<textarea rows={3} placeholder="Mục tiêu, lưu ý cho trường..." value={note} onChange={e => setNote(e.target.value)} /></label>
    </div>
  )
}
