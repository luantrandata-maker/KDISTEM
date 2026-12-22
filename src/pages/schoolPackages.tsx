import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { TrackChip } from '../components/TrackName'
import { trackName } from '../lib/stemTracks'
import { fetchAll, supabase } from '../lib/supabase'
import { TreeHead } from '../components/TreeHead'
import { useStemTracks, type StemTrack, trackLabel, TRACK_COLOR } from '../lib/stemTracks'
import { gradeName, gradeShort, useEduLevels } from '../lib/eduLevels'
import { loadFrame, loadPackages, slotTopics, type PackageItem, type ProgramModule, type ProgramPackage, type ProgramTopic } from '../lib/programFrame'
import { allGrades, currentYear, fmtDay, gradesOfLevel, kRange, loadSchoolPkgs, spErr, spState, termShort, termState, termText, termYears, TERM_LABEL, todayIso, useYears, yearLabel, type PkgSkip, type SchoolPkgRow } from '../lib/schoolPackages'
import { changeText, contentItems, diffItems, loadContents, versionIdOf } from '../lib/packageContent'
import { lastVersion, loadVersions, vText, type PkgVersion } from '../lib/packageVersions'
import { PkgChanges } from '../components/PkgChanges'
import { PkgLog, RenewForm, useTermEditor, TermFields, termDefault, termErr, termRow } from './ph1/term'
import { ColFilter, DataTable } from '../components/DataTable'
import { ElView, HeadSave } from '../components/ElView'
import { HeadAction } from '../components/PageFrame'
import { PPCT_OPEN, takeCtgdOpen } from './ppct/openTarget'
import { ORG_STATUS, loadOrgPlans, loadSlots, planSt, slotKey } from './ppct/org'
import '../styles/ppct.css'
import { ORDER, PpctBar, ppctText, type GradeSt } from './ppct/PpctBar'
import { ApplyTag } from '../components/ApplyTag'
import { useColResize } from '../components/ColResize'
import { LevelTicks } from '../components/LevelTicks'
import { ActionBar } from '../components/ActionBar'
import { StatusSwitch, type StatusStep } from '../components/StatusSwitch'
import { Drawer, FormActions } from '../components/Drawer'
import { MultiSelect } from '../components/MultiSelect'
import { FitScreen } from '../components/FitScreen'
import { TopicContents } from './topicContents'
import { PartsCell, PubPill, StatusPill, fullCount, useTopicParts } from '../lib/topicParts'
import { SchoolNeeds } from './ph1/SchoolNeeds'
import { pct, teachState, useSchoolStatus } from './ph1/status'
import { Progress, type Tone } from '../components/Dash'

// Trường dùng gói (156, 158): danh sách trường (lọc tỉnh, gói) → chi tiết trường theo khối × loại chương trình → sửa phạm vi áp dụng
// (đủ gói hoặc bỏ tick phần trường không áp dụng). Trường dùng được nhiều gói, mỗi khối một gói; nâng cấp gói từ một ngày, lưu lịch sử. Chỉ KDI gán / sửa; Sở, Phòng, trường xem được trường thuộc mình.

const fmtDM = (s: string) => s.slice(8, 10) + '/' + s.slice(5, 7)
const OFF = { textDecoration: 'line-through', color: 'var(--muted)' }
const tchip = (code: string) => <span className="progchip" style={{ background: TRACK_COLOR[code], color: '#fff' }}>{trackLabel(code)}</span>
const trackHead = (t: StemTrack) => `${trackLabel(t.code)} · ${t.name}`
// Tiêu đề cột loại CT: chip màu + tên; GAP: khe dọc tách các loại CT trong bảng gói của trường
const trackTh = (t: StemTrack) => <><span className="progchip" style={{ background: TRACK_COLOR[t.code], color: '#fff', marginRight: 8 }}>{trackLabel(t.code)}</span>{t.name}</>
const GAP = {}
const keyM = (t: string, g: number, s: number) => `m|${t}|${g}|${s}`
const keyT = (topic: string) => `t|${topic}`

type Ctx = { tracks: StemTrack[]; items: PackageItem[]; modules: ProgramModule[]; topics: ProgramTopic[]; row?: SchoolPkgRow }
/** 197: với bản gán c.row, khối đã gán đọc theo nội dung chốt lúc gán; gói khác hoặc khối mới thêm đọc theo gói hiện tại */
const itemsAt = (c: Ctx, pkg: string, g: number) => (c.row?.package_id === pkg && c.row.grades?.includes(g) && contentItems(c.row.content_id)) || c.items.filter(i => i.package_id === pkg)
type SlotState = { slot: number; module_id: string; on: boolean }
type TopicState = { topic: ProgramTopic; on: boolean }

/** Phần trường áp dụng ở loại t, khối g, theo gói và danh sách phần không áp dụng (skip: tập khoá keyM / keyT) */
function scopeAt(c: Ctx, pkg: string, t: StemTrack, g: number, skip: Set<string>) {
  const slots = itemsAt(c, pkg, g).filter(i => i.track_code === t.code && i.grade === g).sort((a, b) => a.slot - b.slot)
  const ss: SlotState[] = slots.map(i => ({ slot: i.slot, module_id: i.module_id, on: !skip.has(keyM(t.code, g, i.slot)) }))
  const ts: TopicState[] = slots.flatMap(i => slotTopics(c.topics, c.items, i)
    .map(x => ({ topic: x, on: !skip.has(keyM(t.code, g, i.slot)) && !skip.has(keyT(x.id)) })))
  return { slots: ss, topics: ts, mods: t.use_modules !== false }
}
const NO_SKIP = new Set<string>()
const skipSetOf = (row: SchoolPkgRow, skips: PkgSkip[]) => new Set(row.full_package ? [] : skips.filter(s => s.school_package_id === row.sp_id)
  .map(s => s.topic_id ? keyT(s.topic_id) : keyM(s.track_code, s.grade, s.slot ?? 0)))

function Count({ on, all, unit }: { on: number; all: number; unit: string }) {
  if (!all) return <span className="sub">—</span>
  return on === all ? <span>{all} {unit}</span> : <span><b>{on}</b>/{all} {unit}</span>
}

// Màu từng gói theo thứ tự gói, giống thẻ gói ở trang Gói STEM (xanh dương, tím, cam, đỏ)
const PKG_C = ['#2563eb', '#9333ea', '#ea580c', '#e11d48']
type School = { org_id: string; name: string; code: string | null; level: string | null; province_id: string | null; province_name: string | null; sps: SchoolPkgRow[] }

/** Gom các dòng (mỗi bản gán một dòng) thành danh sách trường */
function groupSchools(rows: SchoolPkgRow[]): School[] {
  const m = new Map<string, School>()
  for (const r of rows) {
    let s = m.get(r.org_id)
    if (!s) { s = { org_id: r.org_id, name: r.name, code: r.code, level: r.level, province_id: r.province_id, province_name: r.province_name, sps: [] }; m.set(r.org_id, s) }
    if (r.sp_id) s.sps.push(r)
  }
  return [...m.values()]
}
const byGrade = (a: SchoolPkgRow, b: SchoolPkgRow) => (a.grades?.[0] ?? 0) - (b.grades?.[0] ?? 0)
/** Khối đã có gói (bản gán chưa kết thúc) của trường */
const takenGrades = (s: School | undefined, except?: string) => (s?.sps ?? []).filter(x => x.sp_id !== except && spState(x) !== 'ended').flatMap(x => x.grades ?? [])

/** own: màn của trường (chốt 04/12) — mở thẳng trường của mình, chỉ xem, không có danh sách trường */
export function SchoolPackages({ go, own }: { go?: (page: string) => void; own?: boolean } = {}) {
  const { tracks: allTracks } = useStemTracks()
  useEduLevels() // vẽ lại khi danh mục cấp học tải xong (khối Mầm, Chồi, Lá khi bật cấp Mầm non)
  const tracks = allTracks.filter(t => t.active !== false && t.code !== 'DX' && t.code !== 'KDI-SC')
  const [pre] = useState(takeCtgdOpen)   // quay lại từ Phân phối chương trình: mở lại đúng trường
  const [year, setYear] = useState(pre?.year ?? currentYear())
  const [rows, setRows] = useState<SchoolPkgRow[]>([])
  const [skips, setSkips] = useState<PkgSkip[]>([])
  const [packages, setPackages] = useState<ProgramPackage[]>([])
  const [versions, setVersions] = useState<PkgVersion[]>([])   // 209: phiên bản gói
  const [items, setItems] = useState<PackageItem[]>([])
  const [modules, setModules] = useState<ProgramModule[]>([])
  const [topics, setTopics] = useState<ProgramTopic[]>([])
  const [admin, setAdmin] = useState(false)
  const [msg, setMsg] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [prov, setProv] = useState('')
  const [fPkg, setFPkg] = useState<string[]>([])   // lọc Gói chọn nhiều (chốt 18/12, trước là <select> một gói)
  const [openOrg, setOpenOrg] = useState<string | null>(pre?.org ?? null)
  const [edit, setEdit] = useState<string | null>(null)        // bản gán đang sửa phạm vi
  const [assign, setAssign] = useState<string | boolean>(false) // true = gán mới; org_id = thêm gói cho khối khác của trường đó
  const [upgrade, setUpgrade] = useState<string | null>(null)  // bản gán đang nâng cấp
  const [renew, setRenew] = useState<string | null>(null)      // 184: bản gán đang gia hạn
  const [fresh, setFresh] = useState<string | null>(null)      // 197: bản gán đang xem để cập nhật theo gói mới nhất
  const [logKey, setLogKey] = useState(0)
  const [view, setView] = useState<{ t: string; g: number; sl?: number } | null>(null)
  const [openTopic, setOpenTopic] = useState<ProgramTopic | null>(null)
  const [cmp, setCmp] = useState<string[] | null>(null)       // so sánh trường với gói: trường chọn sẵn

  const reloadSchools = (y = year) => loadSchoolPkgs(y).then(r => { setRows(r.rows); setSkips(r.skips); setMsg(r.error); setLoaded(true) })
  useEffect(() => {
    supabase.rpc('is_platform_admin').then(({ data }) => setAdmin(!!data))
    Promise.all([loadPackages(), loadFrame(), loadVersions()]).then(async ([p, f, v]) => {
      await loadContents(p.packages.map(x => lastVersion(v, x.id)?.content_id))
      setPackages(p.packages.filter(x => !x.draft)); setItems(p.items); setModules(f.modules); setTopics(f.topics); setVersions(v); if (p.error || f.error) setMsg(p.error || f.error) })
  }, [])
  useEffect(() => { setLoaded(false); reloadSchools(year) }, [year])
  // Phân phối chương trình của từng trường trong năm học: mỗi khối được gán gói và trạng thái bản phân phối của khối đó
  const [ppct, setPpct] = useState<Map<string, GradeSt[]>>(new Map())
  useEffect(() => {
    Promise.all([loadSlots(year, null), loadOrgPlans(year, null)]).then(([s, p]) => {
      const pl = new Map(p.plans.map(x => [slotKey(x), x]))
      const m = new Map<string, GradeSt[]>()
      for (const x of s.slots) { const y = pl.get(slotKey(x))
        m.set(x.org_id, [...(m.get(x.org_id) ?? []), { grade: x.grade, status: planSt(y), pkg: x.package_id, at: y?.updated_at }]) }
      setPpct(m)
    })
  }, [year, rows])   // gán, nâng cấp, bỏ gán xong thì trạng thái phân phối đổi theo

  const years = useYears(year)
  // 183: trạng thái triển khai từng trường (Tổng quan dùng chung): cần hỗ trợ → tiến độ dạy
  const st = useSchoolStatus(year)
  const stateOf = (org: string): [string, Tone, string] => {
    const x = st.byOrg.get(org)
    if (!x) return ['—', undefined, '']
    const why = x.issues.map(i => i.text).join(' · ')
    if (x.issues.some(i => i.tone === 'bad')) return ['Cần hỗ trợ', 'bad', why]
    if (x.issues.length) return ['Cần chú ý', 'warn', why]
    const [t, tone] = teachState(x); return [t, tone, '']
  }
  const ctx: Ctx = { tracks, items, modules, topics }
  const modName = (id: string) => modules.find(m => m.id === id)?.name ?? '?'
  const pkgName = (id: string | null) => packages.find(p => p.id === id)?.name ?? '—'
  // 197 → 209: bản đã ban hành mới nhất khác gì nội dung trường đang dùng (chỉ các khối trường dùng). Gói chưa có phiên bản thì so với gói hiện tại
  const newer = (r: SchoolPkgRow) => { const own = contentItems(r.content_id)
    if (!own || !topics.length || !items.length) return []
    const gs = r.grades ?? [], lv = lastVersion(versions, r.package_id ?? ''), pub = lv ? contentItems(lv.content_id) : null
    if (lv && !pub) return []
    return diffItems(own.filter(i => gs.includes(i.grade)), (pub ?? items.filter(i => i.package_id === r.package_id)).filter(i => gs.includes(i.grade)),
      (i, all) => slotTopics(topics, all, i), modName, c => tracks.find(t => t.code === c)?.use_modules === false) }
  const verNo = (r: SchoolPkgRow) => versions.find(v => v.id === versionIdOf(r.sp_id))?.no ?? null
  const lastNo = (r: SchoolPkgRow) => lastVersion(versions, r.package_id ?? '')?.no ?? null
  // Màu gói: màu KDI đã chọn cho gói (trang Gói STEM); chưa chọn thì màu tự động theo thứ tự gói, giống trang Gói STEM
  const pkgColor = (id: string | null) => { const k = Math.max(0, packages.findIndex(p => p.id === id)); return packages[k]?.color || PKG_C[k % PKG_C.length] }
  const Pk = ({ id, k }: { id: string | null; k?: string }) => <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', whiteSpace: 'nowrap' }}>
    <span style={{ width: 10, height: 10, borderRadius: 3, flex: 'none', background: pkgColor(id) }} /><b>{pkgName(id)}</b>{k && <span style={{ fontWeight: 400, color: 'var(--muted)' }}>{k}</span>}</span>
  const schools = useMemo(() => groupSchools(rows), [rows])
  const byId = useMemo(() => new Map(rows.filter(r => r.sp_id).map(r => [r.sp_id!, r])), [rows])
  // Bản gán có từ nâng cấp (gói khác gói trước đó): trả về bản trước
  const upgradedFrom = (r: SchoolPkgRow) => { const p = r.prev_id ? byId.get(r.prev_id) : undefined; return p && p.package_id !== r.package_id ? p : undefined }
  const liveOf = (s: School) => s.sps.filter(x => spState(x) === 'live' || !!x.stop_reason).sort(byGrade)   // 184: bản đã ngừng vẫn hiện (Ngừng)
  const nextOf = (s: School) => s.sps.filter(x => spState(x) === 'next').sort(byGrade)
  const used = schools.filter(s => s.sps.some(x => spState(x) !== 'ended' || !!x.stop_reason))   // 184: trường đã ngừng vẫn hiện
  const provs = useMemo(() => [...new Set(used.map(r => r.province_name ?? 'Chưa rõ tỉnh'))].sort(), [rows])

  const summary = (sps: SchoolPkgRow[], t: StemTrack) => {
    let on = 0, all = 0, gOn = 0, gAll = 0
    for (const r of sps) {
      const skip = skipSetOf(r, skips)
      for (const g of r.grades ?? []) {
        const s = scopeAt({ ...ctx, row: r }, r.package_id!, t, g, skip)
        if (s.slots.length) { gAll++; if (s.slots.some(x => x.on)) gOn++ }
        if (s.mods) { all += s.slots.length; on += s.slots.filter(x => x.on).length } else { all += s.topics.length; on += s.topics.filter(x => x.on).length }
      }
    }
    // Loại chỉ có chủ đề mà khung chưa nhập chủ đề (VD CT4): đếm theo khối
    if (t.use_modules === false && !all) return { on: gOn, all: gAll, unit: 'khối' }
    return { on, all, unit: t.use_modules !== false ? 'HP' : 'chủ đề' }
  }

  const cur = openOrg ? schools.find(s => s.org_id === openOrg && s.sps.length) : own ? schools.find(s => s.sps.length) : undefined
  // 184: các năm học có dữ liệu (gói theo thời hạn, phân phối) + năm sau
  const yearSel = <select aria-label="Năm học" value={year} onChange={e => { setYear(e.target.value); setOpenOrg(null); setEdit(null) }}>
    {years.map(y => <option key={y} value={y}>Năm học {yearLabel(y)}</option>)}</select>

  const assignDrawer = assign !== false && <Drawer title={typeof assign === 'string' ? 'Thêm gói' : 'Thêm gói cho trường'} closeOnOutside={false} onClose={() => setAssign(false)}>
    <AssignForm ctx={ctx} modName={modName} year={year} schools={schools} preset={typeof assign === 'string' ? assign : ''} packages={packages.filter(p => p.active)} pkgColor={pkgColor} pkgName={pkgName}
      onCancel={() => setAssign(false)} onSaved={org => { setAssign(false); reloadSchools().then(() => { setOpenOrg(org); setEdit(null) }) }} />
  </Drawer>

  if (cmp) return <ElView back={cur ? cur.name : 'Danh sách trường'} onBack={() => setCmp(null)} title={<>So sánh trường với gói <small className="sub" style={{ fontWeight: 400, fontSize: '0.6em', marginLeft: 6 }}>Năm học {yearLabel(year)}</small></>}>
    <SchoolCompare admin={admin} ctx={ctx} schools={used} skips={skips} packages={packages} preset={cmp} year={year} modName={modName} pkgName={pkgName} pkgColor={pkgColor} liveOf={liveOf} />
  </ElView>

  // Chuyển trạng thái gói của trường một lần bấm (chốt 04/12): Chưa kích hoạt → Kích hoạt; Đang dùng → Ngừng (hỏi lý do); Ngừng → Kích hoạt lại
  const setSp = async (r: SchoolPkgRow, patch: Record<string, unknown>) => {
    const { data, error } = await supabase.from('school_packages').update(patch).eq('id', r.sp_id!).select('id')
    if (error) return error.message + ' ' + (error.code ?? ''); if (!data?.length) return 'row-level'; setLogKey(k => k + 1); reloadSchools()
  }
  const pkgSteps = (r: SchoolPkgRow): StatusStep[] => r.stop_reason
    ? [{ label: 'Kích hoạt lại', run: () => setSp(r, { ends_on: null, stop_reason: null }) }]
    : r.activated_on && r.activated_on > todayIso()
      ? [{ label: 'Kích hoạt', run: () => setSp(r, { activated_on: todayIso() }) }]
      : [{ label: 'Ngừng', tone: 'stop', run: async () => { const why = prompt(`Ngừng ${pkgName(r.package_id)} của ${r.name} từ hôm nay. Lý do ngừng:`)?.trim()
          if (!why) return; return setSp(r, { ends_on: todayIso(), stop_reason: why }) } }]
  if (cur) {
    const live = liveOf(cur), next = nextOf(cur)
    const active = [...live, ...next]
    const grades = [...new Set(live.flatMap(x => x.grades ?? []))].sort((a, b) => a - b)
    const spAt = (g: number) => live.find(x => (x.grades ?? []).includes(g))
    const sub = <>{cur.province_name ?? 'Chưa rõ tỉnh'} · Năm học {yearLabel(year)} · {kRange(grades)} · {live.length > 1 ? `${live.length} gói` : live.length ? (live[0].full_package ? 'Áp dụng đủ gói' : 'Áp dụng một phần') : 'Chưa có gói đang dùng'}</>
    const ed = edit ? byId.get(edit) : undefined
    // ✎ (chốt 04/12): một trang sửa gồm thời hạn, trạng thái, gói, khối, phạm vi; Huỷ · Lưu trên đầu trang
    if (ed) return <PkgEdit key={ed.sp_id} ctx={{ ...ctx, row: ed }} row={ed} skips={skips} packages={packages} modName={modName} back={cur.name} sub={sub} pkgName={pkgName}
      level={cur.level} allowed={levelGrades(cur.level).filter(g => !takenGrades(cur, ed.sp_id!).includes(g))}
      onCancel={() => setEdit(null)} onSaved={() => { setEdit(null); setLogKey(k => k + 1); reloadSchools() }} />
    const vt = view && tracks.find(t => t.code === view.t)
    const vsp = view && spAt(view.g)
    const vs = vt && view && vsp && scopeAt({ ...ctx, row: vsp }, vsp.package_id!, vt, view.g, skipSetOf(vsp, skips))
    async function unassign(r: SchoolPkgRow) {
      if (!cur || !confirm(`Bỏ gán ${pkgName(r.package_id)} (${kRange(r.grades ?? [])}) của ${cur.name} trong năm học ${yearLabel(year)}?`)) return
      const { data, error } = await supabase.from('school_packages').delete().eq('id', r.sp_id!).select('id')
      if (error || !data?.length) return setMsg(spErr(error ? error.message + ' ' + (error.code ?? '') : 'row-level'))
      if (cur.sps.length <= 1) setOpenOrg(null)
      reloadSchools()
    }
    const upSp = upgrade ? byId.get(upgrade) : undefined
    const openPpct = () => { try { sessionStorage.setItem(PPCT_OPEN, JSON.stringify({ org: cur.org_id, year })) } catch { /* bỏ qua */ } go?.('Phân phối chương trình') }
    const ppAt = (g: number) => (ppct.get(cur.org_id) ?? []).find(x => x.grade === g && x.pkg === spAt(g)?.package_id)
    const hist = cur.sps.length > live.length
    // Màn của trường (own): không có đầu trang chi tiết (trường đang xem chính mình); năm học + So sánh một hàng đầu tab
    const body = <>
      {msg && <p className="msg" role="status">{msg}</p>}
      {/* 183: việc cần hỗ trợ của trường (cùng quy tắc với Tổng quan) */}
      {st.byOrg.get(cur.org_id) && <SchoolNeeds s={st.byOrg.get(cur.org_id)!} year={year} topics={st.topics} admin={admin} openPpct={go && openPpct}
        onAssign={admin && live[0]?.sp_id ? () => setEdit(live[0].sp_id) : undefined} />}
      {/* Mỗi gói một thanh ngang hết chiều rộng: thông tin bên trái, nút bên phải */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 8 }}>
        {active.map(r => { const from = upgradedFrom(r); const st = spState(r)
          return <section key={r.sp_id} className="panel" style={{ margin: 0, padding: '10px 14px 10px 18px', borderLeft: `5px solid ${pkgColor(r.package_id)}`, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px 14px' }}>
            <Pk id={r.package_id} k={kRange(r.grades ?? [])} />
            <span className={'pill ' + (st === 'next' ? 'maintenance' : 'active')}>{st === 'next' ? 'Sắp áp dụng' : r.full_package ? 'Đủ gói' : 'Một phần'}</span>
            {/* Bỏ chữ "Từ đầu năm học" (trùng Kích hoạt); chỉ ghi khi bắt đầu giữa năm, nâng cấp, ghi chú */}
            {(r.starts_on || from || r.note) && <small className="sub">{[r.starts_on ? `Từ ${fmtDay(r.starts_on)}` : '', from ? `nâng cấp từ ${pkgName(from.package_id)}` : '', r.note ?? ''].filter(Boolean).join(' · ')}</small>}
            {/* 184: thời hạn, hiệu lực, ngày gán, ngày kích hoạt */}
            {(() => { const ts = termState(r); return <span className="spterm">
              <span className={'pill ' + TERM_LABEL[ts][1]}>{TERM_LABEL[ts][0]}</span>
              <span><small className="sub">Thời hạn</small> {termText(r)} <small className="sub">({termYears(r)} năm)</small></span>
              {r.created_at && <span><small className="sub">Ngày gán</small> {fmtDay(r.created_at.slice(0, 10))}{r.created_by_name ? <small className="sub"> · {r.created_by_name}</small> : null}</span>}
              <span><small className="sub">Kích hoạt</small> {r.activated_on ? fmtDay(r.activated_on) : 'từ đầu'}</span>
              {r.stop_reason && <span><small className="sub">Ngừng từ</small> {fmtDay(r.ends_on)} · {r.stop_reason}</span>}
            </span> })()}
            {/* 3 nút Gia hạn / Thời hạn & trạng thái / Chỉnh sửa gộp lại (chốt 04/12): ✎ mở một trang sửa gồm thời hạn, trạng thái, phạm vi; thùng rác = Bỏ gán */}
            {admin && <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}><ActionBar items={[
              !r.stop_reason && { key: 'renew', label: 'Gia hạn', onClick: () => setRenew(r.sp_id) },
              st === 'live' && { key: 'up', label: 'Nâng cấp', onClick: () => setUpgrade(r.sp_id) },
            ]} /><StatusSwitch steps={pkgSteps(r)} onError={m => setMsg(spErr(m))} /><ActionBar items={[
              { key: 'edit', label: 'Sửa thời hạn, trạng thái, phạm vi', icon: 'pencil', onClick: () => setEdit(r.sp_id) },
              { key: 'del', label: 'Bỏ gán', icon: 'trash', onClick: () => unassign(r) },
            ]} /></div>}
            {/* Màn của trường (chốt 16/12): không lặp dòng Phân phối CT (đã có cột trong bảng + Cần hỗ trợ), chỉ còn nút mở Phân phối ở cuối dòng gói */}
            {own && go && st !== 'next' && <button type="button" className="spppct-go" style={{ marginLeft: 'auto' }} onClick={openPpct}>Phân phối chương trình ›</button>}
            {!own && st !== 'next' && (() => { const gs = (ppct.get(cur.org_id) ?? []).filter(x => x.pkg === r.package_id && (r.grades ?? []).includes(x.grade)).sort((a, b) => a.grade - b.grade)
              if (!gs.length) return null
              const sum = ORDER.map(s => [s, gs.filter(x => x.status === s).map(x => gradeShort(x.grade))] as const).filter(([, l]) => l.length)
                .map(([s, l]) => `${l.join(', ')} ${ORG_STATUS[s][0].toLowerCase()}`).join(' · ')
              const at = gs.map(x => x.at ?? '').sort().pop()
              return <div className="spppct">
                <b>Phân phối CT</b>
                <PpctBar grades={gs} unit="khối " />
                <span className="sub">·</span><span>{sum}</span>
                {at && <span className="sub">· Cập nhật {fmtDM(at)}</span>}
                {go && <button type="button" className="spppct-go" onClick={openPpct}>Xem chi tiết ›</button>}
              </div> })()}
            {admin && !r.stop_reason && (() => { const c = newer(r)
              const ln = lastNo(r), vn = verNo(r)
              return c.length > 0 && <div className="tcverban spnewer"><span>ⓘ {pkgName(r.package_id)} có {ln ? <b>{vText(ln)}</b> : 'bản mới'}{vn ? ` (trường đang dùng ${vText(vn)})` : ''}: {changeText(c)}. Trường vẫn dùng nội dung đang có.</span>
                <button type="button" className="linkbtn" onClick={() => setFresh(r.sp_id)}>{ln ? `Chuyển lên ${vText(ln)}` : 'Cập nhật theo gói mới nhất'}</button></div> })()}
          </section> })}
      </div>
      {grades.length > 0 && (() => {
        // Mỗi loại CT có học phần tách thành cột con HP1, HP2…; ẩn loại CT không có trong gói của trường
        const scopes = new Map(grades.flatMap(g => { const r = spAt(g)!; const skip = skipSetOf(r, skips)
          return tracks.map(t => [t.code + '|' + g, scopeAt({ ...ctx, row: r }, r.package_id!, t, g, skip)] as const) }))
        const sc = (t: StemTrack, g: number) => scopes.get(t.code + '|' + g)!
        const shownT = tracks.filter(t => grades.some(g => sc(t, g).slots.length))
        const nSl = (t: StemTrack) => t.use_modules === false ? 0 : Math.max(0, ...grades.flatMap(g => sc(t, g).slots.map(x => x.slot)))
        const two = shownT.some(t => nSl(t) > 0)
        const rs = two ? 2 : 1
        // Mỗi loại chương trình rộng bằng nhau; loại có học phần chia đều phần đó cho HP1, HP2…
        const fixedPct = (live.length > 1 ? 11 : 5) + 14 + 12
        const gsAt = (g: number) => st.byOrg.get(cur.org_id)?.gs.find(x => x.grade === g)
        const grpPct = (100 - fixedPct) / Math.max(1, shownT.length)
        return <div className="tablewrap">
        <table className="table cmplined" style={{ tableLayout: 'fixed', width: '100%', minWidth: 900 }}>
          <colgroup><col style={{ width: live.length > 1 ? '4%' : '5%' }} />{live.length > 1 && <col style={{ width: '7%' }} />}
            {shownT.flatMap(t => { const n = Math.max(1, nSl(t)); return Array.from({ length: n }, (_, i) => <col key={t.code + i} style={{ width: `${grpPct / n}%` }} />) })}<col style={{ width: '14%' }} /><col style={{ width: '12%' }} /></colgroup>
          <thead><tr><th rowSpan={rs} style={{ width: 70 }}>Khối</th>{live.length > 1 && <th rowSpan={rs} style={{ width: 110 }}>Gói</th>}
            {shownT.map(t => nSl(t) > 0
              ? <th key={t.code} colSpan={nSl(t)} style={{ ...GAP, borderTop: `3px solid ${TRACK_COLOR[t.code]}` }}>{trackTh(t)}</th>
              : <th key={t.code} style={{ ...GAP, borderTop: `3px solid ${TRACK_COLOR[t.code]}` }}>{trackTh(t)}</th>)}
            <th rowSpan={rs} style={GAP}>Phân phối CT</th><th rowSpan={rs}>Tiến độ dạy</th></tr>
            {/* Tên 4 loại chương trình cùng một hàng; loại không chia học phần ghi "Chủ đề" ở hàng dưới */}
            {/* Hàng dưới không chạm mép phải bảng (còn cột Phân phối CT, Tiến độ dạy) nên ô cuối vẫn cần vạch phải; CSS chung bỏ vạch ở :last-child */}
            {two && <tr className="cmpsub">{shownT.flatMap(t => nSl(t) > 0 ? Array.from({ length: nSl(t) }, (_, i) => <th key={t.code + i} style={i ? undefined : GAP}>HP{i + 1}</th>)
              : [<th key={t.code} style={GAP}>Chủ đề/ Dự án</th>])}</tr>}</thead>
          <tbody>{grades.map(g => { const r = spAt(g)!
            return <tr key={g} style={live.length > 1 ? { boxShadow: `inset 3px 0 0 ${pkgColor(r.package_id)}` } : undefined}><td><b>{gradeShort(g)}</b></td>
            {live.length > 1 && <td><Pk id={r.package_id} /></td>}
            {shownT.flatMap(t => {
            const s = sc(t, g)
            const open = () => setView({ t: t.code, g })
            if (!s.mods) {
              if (!s.slots.length) return [<td key={t.code} style={GAP}><span className="sub">—</span></td>]
              const on = s.topics.filter(x => x.on).length
              const allOff = s.slots.every(x => !x.on)
              return [<td key={t.code} style={GAP}><button type="button" className="cellbtn" onClick={open} title="Xem chủ đề">
                {allOff ? <span style={OFF}>Không áp dụng</span> : !s.topics.length ? <span className="sub">Chưa nhập chủ đề</span>
                  : on === s.topics.length ? <>{on}/{s.topics.length} chủ đề</> : <><b>{on}</b>/{s.topics.length} chủ đề</>}</button></td>]
            }
            return Array.from({ length: nSl(t) }, (_, i) => { const x = s.slots.find(y => y.slot === i + 1)
              return <td key={t.code + i} style={i ? undefined : GAP}>{x ? <button type="button" className="cellbtn" style={x.on ? undefined : OFF} onClick={() => setView({ t: t.code, g, sl: x.slot })} title={modName(x.module_id)}>{modName(x.module_id)}</button> : <span className="sub">—</span>}</td> })
          })}
            {(() => { const p = ppAt(g); if (!p) return <td style={GAP}><span className="sub">—</span></td>
              const [lb, cl] = ORG_STATUS[p.status]
              return <td style={GAP} className="spppct-td"><span className={'pp-pill ' + cl}>{lb}</span>{p.at && <span className="sub">{fmtDM(p.at)}</span>}</td> })()}
            {(() => { const x = gsAt(g); return <td><Progress pct={x?.total ? pct(x.taught, x.total) : null} plan={x?.total ? pct(x.planned, x.total) : null} /></td> })()}</tr> })}</tbody>
        </table>
      </div> })()}
      {hist && <>
        <h4 style={{ margin: '16px 0 6px' }}>Lịch sử gói của trường</h4>
        <div className="tablewrap" style={{ maxWidth: 900 }}><table className="table cmplined">
          <thead><tr><th>Gói</th><th>Khối</th><th>Thời gian áp dụng</th><th>Ghi chú</th></tr></thead>
          <tbody>{[...cur.sps].sort((a, b) => (b.starts_on ?? '').localeCompare(a.starts_on ?? '') || byGrade(a, b)).map(r => { const st = spState(r); const from = upgradedFrom(r)
            return <tr key={r.sp_id}><td><span style={st === 'ended' ? { opacity: .6 } : undefined}><Pk id={r.package_id} /></span>{' '}
              {st !== 'ended' && <span className={'pill ' + (st === 'next' ? 'maintenance' : 'active')}>{st === 'next' ? 'Sắp áp dụng' : 'Đang dùng'}</span>}</td>
              <td>{kRange(r.grades ?? [])}</td>
              <td>{st === 'next' ? `Từ ${fmtDay(r.starts_on)}` : <>{r.starts_on ? fmtDay(r.starts_on) : 'Đầu năm học'} – {r.ends_on ? fmtDay(r.ends_on) : 'nay'}</>}</td>
              <td><small>{[from ? `Nâng cấp từ ${pkgName(from.package_id)}` : '', r.note ?? ''].filter(Boolean).join(' · ')}</small></td></tr> })}</tbody>
        </table></div></>}
      {vt && vs && view && <Drawer closeOnOutside onClose={() => { setView(null); setOpenTopic(null) }} onBack={openTopic ? () => setOpenTopic(null) : undefined}
        title={openTopic ? <><TrackChip code={vt.code} /> {openTopic.title}</> : <>{tchip(vt.code)} {view.sl ? <>{modName(vs.slots.find(x => x.slot === view.sl)?.module_id ?? '')} · {gradeName(view.g)} · Học phần {view.sl}</> : <>{vt.name} · {gradeName(view.g)}</>}</>}>
        {openTopic ? <TopicContents topic={openTopic} admin={false} /> : <ScopeView admin={admin} s={vs} sl={view.sl} track={vt.name} modName={modName} onTopic={setOpenTopic} />}
      </Drawer>}
      {/* 184: nhật ký thay đổi gói */}
      <section className="panel pdcard spcard"><h4>Nhật ký thay đổi gói</h4><PkgLog org={cur.org_id} reloadKey={logKey + rows.length} /></section>
      {renew && byId.get(renew) && <Drawer title={<>Gia hạn gói · {cur.name}</>} closeOnOutside={false} onClose={() => setRenew(null)}>
        <RenewForm rows={[{ ...byId.get(renew)!, school: cur.name }]} packages={packages} pkgName={pkgName} onCancel={() => setRenew(null)} onSaved={() => { setRenew(null); setLogKey(k => k + 1); reloadSchools() }} />
      </Drawer>}
      {fresh && byId.get(fresh) && <RefreshDrawer row={byId.get(fresh)!} school={cur.name} pkg={pkgName(byId.get(fresh)!.package_id)} changes={newer(byId.get(fresh)!)} from={verNo(byId.get(fresh)!)} to={lastNo(byId.get(fresh)!)}
        onClose={() => setFresh(null)} onSaved={() => { setFresh(null); setLogKey(k => k + 1); reloadSchools() }} />}
      {upSp && <Drawer title={<>Nâng cấp gói · {cur.name}</>} closeOnOutside={false} onClose={() => setUpgrade(null)}>
        <UpgradeForm row={upSp} ctx={{ ...ctx, row: upSp }} packages={packages.filter(p => p.active && p.id !== upSp.package_id)} pkgName={pkgName} modName={modName}
          onCancel={() => setUpgrade(null)} onSaved={() => { setUpgrade(null); reloadSchools() }} />
      </Drawer>}
      {assignDrawer}
    </>
    if (own) return <div className="elview">
      <div className="dash-flt"><select value={year} onChange={e => setYear(e.target.value)} aria-label="Năm học">{years.map(y => <option key={y} value={y}>Năm học {yearLabel(y)}</option>)}</select>
        {/* chốt 16/12: không ghi lại tỉnh · năm · khối · phạm vi (trùng ô Năm học và thẻ gói) */}
        <button type="button" className="dash-flt-end" onClick={() => setCmp([cur.org_id])}>⇄ So sánh với gói</button></div>
      {body}
    </div>
    return <ElView back="Danh sách trường" onBack={() => { setOpenOrg(null); setView(null) }} title={cur.name} sub={sub}
      actions={<><button type="button" onClick={() => setCmp([cur.org_id])}>⇄ So sánh với gói</button>
        {admin && <button type="button" className="primary" onClick={() => setAssign(cur.org_id)}>+ Thêm gói</button>}</>}>
      {body}
    </ElView>
  }

  // Màn của trường mà năm học đang chọn không có gói (vd năm sau, gói đã hết hạn): vẫn là màn của trường, không rơi về danh sách trường của KDI
  if (own) return <div className="elview">
    <div className="dash-flt"><select value={year} onChange={e => setYear(e.target.value)} aria-label="Năm học">{years.map(y => <option key={y} value={y}>Năm học {yearLabel(y)}</option>)}</select></div>
    <p className="sub">{loaded ? `Trường chưa có gói STEM trong năm học ${yearLabel(year)}. Gói được gán theo thời hạn; khi KDI gia hạn hoặc gán gói cho năm học này, nội dung sẽ hiện ở đây.` : 'Đang tải…'}</p>
  </div>

  // Cây Tỉnh / Thành phố (một lớp) bên trái bảng: bấm để lọc theo tỉnh, số = số trường
  // Đếm theo các trường khớp bộ lọc của bảng (Lọc theo cột, ô tìm); tỉnh không còn trường nào thì ẩn, trừ tỉnh đang chọn
  const pOf = (r: School) => r.province_name ?? 'Chưa rõ tỉnh'
  const provItem = (k: string, label: string, c: number) => <button type="button" key={k || 'all'} className={'gtitem' + (prov === k ? ' on' : '')} aria-pressed={prov === k}
    onClick={() => setProv(k)}><span className="gtlbl">{label}</span><span className="gtcnt">{c}</span></button>
  const provTree = (pre: School[]) => ({ keep: (r: School) => !prov || pOf(r) === prov, aside: <nav className="gtree" aria-label="Lọc theo tỉnh / thành phố">
    <TreeHead title="Tỉnh / Thành phố" />
    {provItem('', 'Tất cả', pre.length)}
    {provs.map(p => { const c = pre.filter(r => pOf(r) === p).length; return c || p === prov ? provItem(p, p, c) : null })}
  </nav> })

  return <>
    {msg && <p className="msg" role="status">{msg}</p>}
    <DataTable id="school-packages-v3" className="spfit" tree={provTree} rows={used.filter(r => !fPkg.length || r.sps.some(x => spState(x) !== 'ended' && fPkg.includes(pkgName(x.package_id))))} rowKey={r => r.org_id} noun="trường" onRow={r => { setOpenOrg(r.org_id); setEdit(null) }}
      empty={loaded ? (used.length ? 'Không có trường nào khớp bộ lọc.' : `Chưa có trường nào được gán gói trong năm học ${yearLabel(year)}.`) : 'Đang tải…'}
      left={<>{yearSel}
        <ColFilter pin label="Gói" value={fPkg} onChange={setFPkg} fewNoSearch
          options={packages.map(p => [p.name, used.filter(r => r.sps.some(x => spState(x) !== 'ended' && x.package_id === p.id)).length] as [string, number])} /></>}
      right={<HeadAction><button type="button" style={{ order: -1 }} onClick={() => setCmp([])}>⇄ So sánh gói trường</button>
        {admin && <button type="button" className="primary" onClick={() => setAssign(true)}>+ Thêm gói cho trường</button>}</HeadAction>}
      cols={[
        { key: 'name', label: 'Trường', fixed: true, w: '26%', text: r => r.name, cell: r => <button type="button" className="namelink" style={{ fontWeight: 600 }} onClick={() => { setOpenOrg(r.org_id); setEdit(null) }}>{r.name}</button> },
        { key: 'prov', label: 'Tỉnh / Thành phố', off: true, text: r => r.province_name ?? '', cell: r => r.province_name ?? <span className="sub">—</span> },
        { key: 'pkg', label: 'Gói', w: '10%', text: r => liveOf(r).map(x => pkgName(x.package_id)).join(', '), cell: r => { const live = liveOf(r)
          return <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 14, rowGap: 2 }}>
            {live.map(x => { const from = upgradedFrom(x); return <span key={x.sp_id} style={{ whiteSpace: 'nowrap' }}><Pk id={x.package_id} k={live.length > 1 ? kRange(x.grades ?? []) : undefined} />
              {from && <small className="sub"> · nâng cấp từ {pkgName(from.package_id)}{x.starts_on ? ` · ${fmtDay(x.starts_on)}` : ''}</small>}</span> })}
            {nextOf(r).map(x => <small key={x.sp_id} className="sub" style={{ flexBasis: '100%' }}>→ {pkgName(x.package_id)} cho {kRange(x.grades ?? [])} từ {fmtDay(x.starts_on)}</small>)}</div> } },
        // 209: phiên bản gói trường đang dùng; có bản mới khác nội dung trường thì nhãn vàng "Có vN ›" mở phần chuyển lên bản mới
        ...(admin ? [{ key: 'ver', label: 'Phiên bản', w: '9%', text: (r: typeof schools[number]) => liveOf(r).map(x => vText(verNo(x)) || '—').join(', '),
          values: (r: typeof schools[number]) => liveOf(r).map(x => newer(x).length ? 'Có bản mới' : 'Mới nhất'),
          cell: (r: typeof schools[number]) => { const l = liveOf(r); if (!l.length) return '—'
            return <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', whiteSpace: 'nowrap' }}>{l.map(x => { const ch = newer(x).length > 0, ln = lastNo(x)
              return <span key={x.sp_id} style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>{vText(verNo(x)) || <span className="sub" title="Gán trước khi gói có phiên bản">—</span>}
                {ch && <button type="button" className="pill warn" style={{ border: 0, cursor: 'pointer' }} onClick={e => { e.stopPropagation(); setOpenOrg(r.org_id); setEdit(null); setFresh(x.sp_id) }}>Có {ln ? vText(ln) : 'bản mới'} ›</button>}</span> })}</span> } }] : []),
        { key: 'grades', label: 'Khối', text: r => kRange(liveOf(r).flatMap(x => x.grades ?? [])), cell: r => kRange(liveOf(r).flatMap(x => x.grades ?? [])) },
        // 22/12: Phạm vi, Thời hạn ẩn mặc định (bật ở nút Cột) để cột Trường đọc được; Phiên bản giữ vì có nhãn "Có vn ›" (209)
        { key: 'scope', label: 'Phạm vi', off: true, text: r => liveOf(r).every(x => x.full_package) ? 'Đủ gói' : 'Một phần', cell: r => liveOf(r).every(x => x.full_package) ? 'Đủ gói' : 'Một phần' },
        // 184: thời hạn và hiệu lực (bản gán đầu tiên; nhiều gói thì rê chuột xem từng gói)
        { key: 'term', label: 'Thời hạn', off: true, text: r => liveOf(r).map(termShort).join(', '), cell: r => { const l = liveOf(r); return l.length ? <span title={l.map(x => `${pkgName(x.package_id)}: ${termText(x)}`).join('\n')}>{termShort(l[0])}</span> : '—' } },
        { key: 'eff', label: 'Hiệu lực', w: '8%', text: r => liveOf(r).map(x => TERM_LABEL[termState(x)][0]).join(', '), values: r => [...new Set(liveOf(r).map(x => TERM_LABEL[termState(x)][0]))],
          cell: r => { const l = liveOf(r); if (!l.length) return '—'; const st = termState(l[0]); return <span className={'pill ' + TERM_LABEL[st][1]}>{TERM_LABEL[st][0]}</span> } },
        // Số chủ đề / học phần từng loại chương trình: ẩn mặc định (chốt 04/12), bật lại ở nút Cột
        ...tracks.map(t => ({ key: 't' + t.code, label: t.name || trackLabel(t.code), off: true, cell: (r: School) => <Count {...summary(liveOf(r), t)} /> })),
        { key: 'ppct', label: 'Phân phối CT', w: '13%', text: r => ppctText(ppct.get(r.org_id) ?? []), cell: r => <PpctBar grades={ppct.get(r.org_id) ?? []} /> },
        // 183: tiến độ dạy (vạch = kế hoạch) và tình trạng triển khai (cùng quy tắc với Tổng quan)
        { key: 'prog', label: 'Tiến độ dạy', num: true, w: '10%', text: r => { const x = st.byOrg.get(r.org_id); return x?.total ? String(pct(x.taught, x.total)) : '' },
          cell: r => { const x = st.byOrg.get(r.org_id); return <Progress pct={x?.total ? pct(x.taught, x.total) : null} plan={x?.total ? pct(x.planned, x.total) : null} /> } },
        { key: 'stt', label: 'Tình trạng', w: '10%', text: r => stateOf(r.org_id)[0], cell: r => { const [t, tone, why] = stateOf(r.org_id)
          return t === '—' ? <span className="sub">—</span> : <span className={'pill ' + (tone ?? '')} title={why}>{t}</span> } },
      ]} />
    {assignDrawer}
  </>
}

// So sánh trường với gói (v104): chọn gói (không bắt buộc) và 1–3 trường. Có gói: cột gói làm chuẩn, ô trường khác gói tô vàng.
// Không chọn gói: so thẳng các trường với nhau. Loại tính theo chủ đề (VD KDI1) bấm ▸ mở danh sách chủ đề; loại có học phần chỉ so tên học phần.
type CmpVal = { kind: 'none' } | { kind: 'mod'; module_id: string; on: boolean } | { kind: 'topics'; on: string[]; all: string[]; slot: boolean; slotOn: boolean }
const sigOf = (v: CmpVal) => v.kind === 'none' ? '' : v.kind === 'mod' ? `${v.module_id}|${v.on}` : v.all.length ? v.on.join(',') : `${v.slot}|${v.slotOn}`
const DIFF = { background: '#fffbeb' }

const COLS_KEY = 'schoolCmpCols'
const COL_DEFAULT = ['track', 'grade', 'pkg', 's0', 's1', 's2']
type ColCfg = { order: string[]; hidden: string[] }
const loadColCfg = (): ColCfg => { try { const v = JSON.parse(localStorage.getItem(COLS_KEY) ?? ''); if (Array.isArray(v?.order) && Array.isArray(v?.hidden)) return v } catch { /* mặc định */ } return { order: [], hidden: [] } }

/** Menu "Cột": tick để ẩn / hiện, kéo thả ⋮⋮ để đổi thứ tự, Mặc định để trả về như cũ */
function ColMenu({ order, hidden, label, onChange }: { order: string[]; hidden: string[]; label: (k: string) => string; onChange: (c: ColCfg) => void }) {
  const [open, setOpen] = useState(false)
  const [drag, setDrag] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h)
  }, [open])
  const drop = (to: number) => {
    if (drag === null) return
    const o = [...order]; const [m] = o.splice(drag, 1); o.splice(to > drag ? to - 1 : to, 0, m)
    onChange({ order: o, hidden }); setDrag(null); setOver(null)
  }
  const toggle = (k: string) => { const h = hidden.includes(k) ? hidden.filter(x => x !== k) : [...hidden, k]
    if (order.every(x => h.includes(x))) return
    onChange({ order, hidden: h }) }
  return <div ref={box} style={{ position: 'relative' }}>
    <button type="button" className={'colfitbtn' + (open ? ' on' : '')} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(o => !o)} title="Ẩn/hiện cột, kéo để đổi thứ tự" aria-label="Cột hiển thị">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 4h16v16H4zM9.5 4v16M14.5 4v16" /></svg></button>
    {open && <div role="dialog" aria-label="Ẩn hiện và sắp xếp cột" style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 30, width: 280, background: 'var(--surface, #fff)',
      border: '1px solid var(--line)', borderRadius: 10, boxShadow: '0 10px 30px rgba(15,23,42,.15)', padding: '8px 0' }}>
      <small className="sub" style={{ display: 'block', padding: '2px 14px 6px' }}>Tick để hiện · kéo ⋮⋮ để đổi thứ tự</small>
      {order.map((k, i) => <div key={k} draggable onDragStart={e => { setDrag(i); e.dataTransfer.effectAllowed = 'move' }}
        onDragOver={e => { e.preventDefault(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setOver(e.clientY > r.top + r.height / 2 ? i + 1 : i) }}
        onDrop={e => { e.preventDefault(); drop(over ?? i) }} onDragEnd={() => { setDrag(null); setOver(null) }}
        style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 14px', cursor: 'grab', opacity: drag === i ? .4 : 1,
          boxShadow: over === i ? 'inset 0 3px 0 var(--primary, #2563eb)' : over === i + 1 && i === order.length - 1 ? 'inset 0 -3px 0 var(--primary, #2563eb)' : undefined }}>
        <span aria-hidden style={{ color: '#94a3b8', letterSpacing: -2 }}>⋮⋮</span>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, cursor: 'pointer', margin: 0 }}>
          <input type="checkbox" checked={!hidden.includes(k)} onChange={() => toggle(k)} />
          <span style={hidden.includes(k) ? { color: 'var(--muted)' } : undefined}>{label(k)}</span></label></div>)}
      <div style={{ borderTop: '1px solid var(--line)', marginTop: 6, padding: '8px 14px 2px', textAlign: 'right' }}>
        <button type="button" className="linkbtn" style={{ background: 'none', border: 0, padding: 0, color: 'var(--primary, #2563eb)', cursor: 'pointer' }} onClick={() => onChange({ order: [], hidden: [] })}>Mặc định</button></div>
    </div>}
  </div>
}

function SchoolCompare({ admin, ctx, schools, skips, packages, preset, modName, pkgName, pkgColor, liveOf, year }: {
  admin: boolean; ctx: Ctx; schools: School[]; skips: PkgSkip[]; packages: ProgramPackage[]; preset: string[]; year: string
  modName: (id: string) => string; pkgName: (id: string | null) => string; pkgColor: (id: string | null) => string; liveOf: (s: School) => SchoolPkgRow[]
}) {
  const rs = useColResize('schoolcmp', true)   // kéo mép tiêu đề đổi độ rộng cột (không có nút Thu gọn)
  const firstPkg = (orgs: string[]) => { const s = schools.find(x => x.org_id === orgs[0]); return s ? liveOf(s)[0]?.package_id ?? '' : '' }
  const [orgs, setOrgs] = useState<string[]>(preset.slice(0, 3))
  const [pkg, setPkg] = useState(() => firstPkg(preset))
  const [only, setOnly] = useState(false)   // mặc định hiện tất cả, tick để chỉ xem điểm khác nhau
  const [tf, setTf] = useState<string[]>([])   // lọc loại CT (rỗng = tất cả)
  const [gf, setGf] = useState<number[]>([])   // lọc Cấp › Khối (rỗng = tất cả)
  const tl = (t: StemTrack) => `${trackLabel(t.code)} · ${t.name}`
  const [colCfg, setColCfg] = useState<ColCfg>(loadColCfg)
  useEffect(() => { try { localStorage.setItem(COLS_KEY, JSON.stringify(colCfg)) } catch { /* bỏ qua */ } }, [colCfg])
  const [open, setOpen] = useState<Record<string, boolean>>({})   // dòng loại tính theo chủ đề đang mở → true = chỉ chủ đề khác nhau
  const sel = orgs.map(o => schools.find(s => s.org_id === o)).filter(Boolean) as School[]
  const usingOf = (s: School) => { const live = liveOf(s); return live.map(x => pkgName(x.package_id) + (live.length > 1 ? ` (${kRange(x.grades ?? [])})` : '')).join(', ') || 'chưa có gói' }
  const pickOrgs = (v: string[]) => { const n = v.slice(0, 3); if (!orgs.length && !pkg) setPkg(firstPkg(n)); setOrgs(n) }
  // Loại tính theo chủ đề lên trước (giống trang So sánh gói)
  // Loại CT theo đúng thứ tự mã: KDI1, KDI2, KDI3, KDI4
  const tracks = [...ctx.tracks].sort((a, b) => a.code.localeCompare(b.code, 'vi', { numeric: true }))
  const spAt = (s: School, g: number) => liveOf(s).find(x => (x.grades ?? []).includes(g))
  const valOf = (sc: ReturnType<typeof scopeAt> | null, t: StemTrack, slot: number): CmpVal => {
    if (!sc || !sc.slots.length) return { kind: 'none' }
    if (t.use_modules === false) return { kind: 'topics', on: sc.topics.filter(x => x.on).map(x => x.topic.id), all: sc.topics.map(x => x.topic.id), slot: true, slotOn: sc.slots.some(x => x.on) }
    const x = sc.slots.find(y => y.slot === slot)
    return x ? { kind: 'mod', module_id: x.module_id, on: x.on } : { kind: 'none' }
  }
  const grades = [...new Set(sel.flatMap(s => liveOf(s).flatMap(x => x.grades ?? [])))].sort((a, b) => a - b)
  type Row = { key: string; g: number; t: StemTrack; slot: number; p: CmpVal | null; ss: (CmpVal | null)[]; pSc: ReturnType<typeof scopeAt> | null; sSc: (ReturnType<typeof scopeAt> | null)[] }
  const rows: Row[] = []
  for (const g of grades) for (const t of tracks) {
    // 197: trường xem thì gói của mình hiện theo nội dung lúc gán; KDI so với gói hiện tại
    const pSc = pkg ? scopeAt(admin ? ctx : { ...ctx, row: sel.map(s => spAt(s, g)).find(r => r?.package_id === pkg) }, pkg, t, g, new Set()) : null
    const sSc = sel.map(s => { const r = spAt(s, g); return r ? scopeAt({ ...ctx, row: r }, r.package_id!, t, g, skipSetOf(r, skips)) : null })
    const all = [pSc, ...sSc]
    const slots = t.use_modules === false ? [0] : [...new Set(all.flatMap(x => x?.slots.map(y => y.slot) ?? []))].sort((a, b) => a - b)
    for (const slot of slots) {
      const p = pkg ? valOf(pSc, t, slot) : null
      const ss = sSc.map((x, i) => spAt(sel[i], g) ? valOf(x, t, slot) : null)
      if (p?.kind === 'none' && ss.every(x => !x || x.kind === 'none')) continue
      if (!pkg && ss.every(x => !x || x.kind === 'none')) continue
      rows.push({ key: `${g}|${t.code}|${slot}`, g, t, slot, p, ss, pSc, sSc })
    }
  }
  // Ô trường khác: có gói thì so với gói, không có gói thì so với các trường còn lại
  const diffAt = (r: Row, i: number) => { const v = r.ss[i]; if (!v) return false
    if (r.p) return sigOf(v) !== sigOf(r.p)
    return r.ss.some((w, j) => j !== i && w && sigOf(w) !== sigOf(v)) }
  const rowDiff = (r: Row) => r.ss.some((_, i) => diffAt(r, i))
  const base = only ? rows.filter(rowDiff) : rows
  const shown = base.filter(r => (!tf.length || tf.includes(r.t.code)) && (!gf.length || gf.includes(r.g)))
  const stat = (i: number) => { const rs = rows.filter(r => r.ss[i]); const d = rs.filter(r => diffAt(r, i)).length; return { n: rs.length, d } }
  const both = rows.filter(r => r.ss.filter(Boolean).length > 1)
  const bothD = both.filter(rowDiff).length
  const pct = (n: number, d: number) => n ? Math.round((n - d) / n * 100) : 100

  const txt = (v: CmpVal | null, sc: ReturnType<typeof scopeAt> | null, t: StemTrack) => {
    if (!v) return <span className="sub">Khối không dùng gói</span>
    if (v.kind === 'none') return <span className="sub">—</span>
    if (v.kind === 'mod') return v.on ? modName(v.module_id) : <span className="sub" title={`${modName(v.module_id)}: trường không áp dụng`}>—</span>
    if (!v.all.length) return v.slotOn ? <span className="sub" title="Khối này chưa có chủ đề trong chương trình">0 chủ đề</span> : <span className="sub" title="Trường không áp dụng">—</span>
    return v.on.length === v.all.length ? `${v.all.length} chủ đề` : `${v.on.length}/${v.all.length} chủ đề`
  }
  // Cột của bảng: thứ tự và ẩn / hiện chỉnh trong menu "Cột", nhớ trên máy. Trường đánh số theo vị trí chọn (s0, s1, s2)
  const present = (k: string) => k === 'pkg' ? !!pkg : k.startsWith('s') && k !== 'slot' && /^s\d$/.test(k) ? Number(k.slice(1)) < sel.length : true
  const order = [...colCfg.order.filter(k => COL_DEFAULT.includes(k)), ...COL_DEFAULT.filter(k => !colCfg.order.includes(k))].filter(present)
  const vis = order.filter(k => !colCfg.hidden.includes(k))
  const colLabel = (k: string) => k === 'track' ? 'Loại CT' : k === 'grade' ? 'Khối - Phần' : k === 'pkg' ? `${pkgName(pkg)} có` : sel[Number(k.slice(1))]?.name ?? k
  const isKey = (k: string) => k === 'track' || k === 'grade'
  // Nhóm dòng theo cột Loại CT hoặc Khối, cột nào đứng trước
  const gk = vis.find(k => k === 'track' || k === 'grade') ?? 'grade'
  const tIdx = (t: StemTrack) => tracks.findIndex(x => x.code === t.code)
  const sorted = gk === 'track' ? [...shown].sort((a, b) => tIdx(a.t) - tIdx(b.t) || a.g - b.g || a.slot - b.slot) : shown
  const gOf = (r: Row) => gk === 'track' ? r.t.code : String(r.g)
  const spanCol = vis.includes(gk) ? gk : ''
  const topical = (r: Row) => r.t.use_modules === false && !!(r.pSc?.topics.length || r.sSc.some(x => x?.topics.length))
  const topicData = (r: Row) => {
    const scs = [...(pkg ? [r.pSc] : []), ...r.sSc]
    const ids: ProgramTopic[] = []; const seen = new Set<string>()
    for (const sc of scs) for (const x of sc?.topics ?? []) if (!seen.has(x.topic.id)) { seen.add(x.topic.id); ids.push(x.topic) }
    const st = (sc: ReturnType<typeof scopeAt> | null, id: string) => { const x = sc?.topics.find(y => y.topic.id === id); return !x ? 0 : x.on ? 1 : 2 }
    const list = ids.map(tp => { const p = pkg ? st(r.pSc, tp.id) : null; const ss = r.sSc.map((sc, i) => r.ss[i] ? st(sc, tp.id) : null)
      const d = ss.map((v, i) => v !== null && (p !== null ? v !== p : ss.some((w, j) => j !== i && w !== null && w !== v)))
      return { tp, p, ss, d } })
    const dl = list.filter(x => x.d.some(Boolean))
    return { n: ids.length, nd: dl.length, list: open[r.key] ? dl : list }
  }
  type Line = { r: Row; kind: 'main' } | { r: Row; kind: 'head'; n: number } | { r: Row; kind: 'topic'; x: ReturnType<typeof topicData>['list'][number]; k: number }
  const lines: Line[] = sorted.flatMap(r => {
    const out: Line[] = [{ r, kind: 'main' }]
    if (topical(r) && open[r.key] !== undefined) { const d = topicData(r); out.push(...d.list.map((x, k) => ({ r, kind: 'topic' as const, x, k }))) }
    return out
  })
  // So sánh: có là ✓, không có (kể cả trường không áp dụng) là —; ô khác gói vẫn tô vàng
  const mark = (v: number | null) => v === 1 ? <ApplyTag on label="" /> : <span className="sub" title={v === 2 ? 'Trường không áp dụng' : undefined}>—</span>
  const chipOf = (t: StemTrack) => <span className="progchip" style={{ background: TRACK_COLOR[t.code], color: '#fff', marginRight: 6 }}>{trackLabel(t.code)}</span>
  const renderLine = (ln: Line, li: number) => {
    const r = ln.r
    const first = li === 0 || gOf(lines[li - 1].r) !== gOf(r)
    const span = first ? lines.slice(li).findIndex(x => gOf(x.r) !== gOf(r)) : 0
    const cols = vis.filter(k => k !== spanCol || first)
    const cells: React.ReactNode[] = []
    const tint = { borderLeft: `4px solid ${TRACK_COLOR[r.t.code]}`, background: TRACK_COLOR[r.t.code] + '14' }
    const spanCell = (k: string) => <td key={k} rowSpan={span < 0 ? lines.length - li : span} style={{ verticalAlign: 'top', ...(k === 'track' ? tint : {}) }}>
      {k === 'track' ? <span className="sctrack">{chipOf(r.t)}<b>{r.t.name}</b></span> : <b>{gradeName(r.g)}</b>}</td>
    if (ln.kind === 'main') {
      const isOpen = topical(r) && open[r.key] !== undefined
      // Phần (học phần / chủ đề) ghép vào ô Khối, hoặc ô Loại CT khi cột Khối đang gộp nhóm hay bị ẩn
      // Loại tính theo chủ đề: nút "Xem N chủ đề" rõ ràng; khi mở thì nút lọc Khác nhau / Tất cả nằm ngay dưới
      const td = topical(r) ? topicData(r) : null; const nT = td?.n ?? 0
      const part = topical(r) ? <><button type="button" className={'cmpxbtn' + (isOpen ? ' on' : '')} aria-expanded={isOpen}
          onClick={() => setOpen(o => { const n = { ...o }; if (isOpen) delete n[r.key]; else n[r.key] = false; return n })}>
          <span className="ar">{isOpen ? '▾' : '▸'}</span>{isOpen ? 'Đóng' : 'Xem'} {nT} chủ đề</button>
        {isOpen && <span className="seg cmpseg" role="group" aria-label="Lọc chủ đề">
          <button type="button" className={open[r.key] ? 'on' : ''} aria-pressed={!!open[r.key]} onClick={() => setOpen(o => ({ ...o, [r.key]: true }))}>Khác nhau <small>({td?.nd})</small></button>
          <button type="button" className={open[r.key] ? '' : 'on'} aria-pressed={!open[r.key]} onClick={() => setOpen(o => ({ ...o, [r.key]: false }))}>Tất cả <small>({nT})</small></button></span>}</>
        : <>{r.t.use_modules === false ? 'Chủ đề/ Dự án' : `Học phần ${r.slot}`}</>
      for (const k of cols) {
        if (k === spanCol) cells.push(spanCell(k))
        else if (k === 'track') cells.push(<td key={k} style={tint}>{chipOf(r.t)}{r.t.name}{spanCol === 'grade' || !vis.includes('grade') ? <> - {part}</> : null}</td>)
        else if (k === 'grade') cells.push(<td key={k} style={topical(r) ? { whiteSpace: 'nowrap' } : undefined}><b>{gradeName(r.g)}</b> - {part}{!vis.includes('track') && <> · {chipOf(r.t)}</>}</td>)
        else if (k === 'pkg') cells.push(<td key={k} className="cmpvl">{pkg ? txt(r.p, r.pSc, r.t) : <span className="sub">—</span>}</td>)
        else { const i = Number(k.slice(1)); const v = r.ss[i]; const d = diffAt(r, i)
          cells.push(<td key={k} className="cmpvl" style={d ? DIFF : undefined}>{/* Giống gói: tên chữ xám; khác gói: chữ đậm trên nền vàng */}<span style={d ? { fontWeight: 600 } : pkg && v ? { color: '#94a3b8' } : undefined}>{txt(v, r.sSc[i], r.t)}</span></td>) }
      }
      return <tr key={r.key}>{cells}{tail}</tr>
    }
    const bgBase = { padding: '4px 12px' }
    if (ln.kind === 'head') {
      // Một ô trải các cột còn lại (tách đôi nếu cột nhóm nằm giữa)
      let run: string[] = []; let firstRun = true
      const flush = (key: string) => { if (!run.length) return; const n = run.length; run = []
        cells.push(<td key={key} colSpan={n} style={{ background: '#fbfcfe', padding: '6px 12px' }}>{firstRun && <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <small className="sub">{ln.n} chủ đề {trackName(r.t.code)} · {gradeName(r.g)}</small>
          <span className="seg" style={{ marginLeft: 'auto' }}>
            <button type="button" className={open[r.key] ? 'on' : ''} onClick={() => setOpen(o => ({ ...o, [r.key]: true }))}>Chỉ chủ đề khác nhau</button>
            <button type="button" className={open[r.key] ? '' : 'on'} onClick={() => setOpen(o => ({ ...o, [r.key]: false }))}>Tất cả {ln.n}</button></span></span>}</td>); firstRun = false }
      for (const k of cols) { if (k === spanCol) { flush('a'); cells.push(spanCell(k)) } else run.push(k) }
      flush('b')
      return <tr key={r.key + 'h'}>{cells}{tail}</tr>
    }
    // Chỉ tô vàng ô trường khác gói; tên chủ đề và cột gói giữ nền thường
    const x = ln.x; const bg = { background: '#fbfcfe', ...bgBase }
    let lab = 0; let titled = false
    const flushLab = (key: string) => { if (!lab) return; cells.push(<td key={key} colSpan={lab} style={bg}>{!titled && <><span className="sub" style={{ display: 'inline-block', width: 26, margin: 0 }}>{ln.k + 1}</span>{x.tp.title}</>}</td>); titled = true; lab = 0 }
    for (const k of cols) {
      if (k === spanCol) { flushLab('l' + k); cells.push(spanCell(k)) }
      else if (isKey(k)) lab++
      else { flushLab('l' + k); const i = k === 'pkg' ? -1 : Number(k.slice(1))
        cells.push(<td key={k} style={i >= 0 && x.d[i] ? { ...bg, ...DIFF } : bg}>{i < 0 ? (pkg ? mark(x.p) : <span className="sub">—</span>) : mark(x.ss[i])}</td>) }
    }
    flushLab('lend')
    return <tr key={r.key + x.tp.id}>{cells}{tail}</tr>
  }
  const schoolOpts = (keep?: string) => schools.filter(x => x.org_id === keep || !orgs.includes(x.org_id))
  const schoolSel = (i: number) => <select className="cmphsel" aria-label={`Trường ${i + 1}`} value={orgs[i]} onChange={e => setOrgs(orgs.map((o, j) => j === i ? e.target.value : o))}>
    {schoolOpts(orgs[i]).map(x => <option key={x.org_id} value={x.org_id}>{x.name}</option>)}</select>
  const addSchool = orgs.length < 3 && schoolOpts().length > 0 ? <select className="cmphadd" aria-label="Thêm trường để so sánh" value="" onChange={e => e.target.value && pickOrgs([...orgs, e.target.value])}>
    <option value="">+ Thêm trường</option>{schoolOpts().map(x => <option key={x.org_id} value={x.org_id}>{x.name} · {usingOf(x)}</option>)}</select> : null
  const addPkg = !pkg ? <select className="cmphadd" aria-label="Chọn gói để so sánh" value="" onChange={e => setPkg(e.target.value)}>
    <option value="">+ Chọn gói</option>{packages.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select> : null
  const adds = <span className="cmphadds">{addPkg}{addSchool}</span>
  // Nút + Thêm trường / + Chọn gói nằm ở một cột riêng hẹp cuối bảng (vừa nút)
  const addCol = !!(addPkg || addSchool)
  const tail = sel.length && addCol ? <td className="cmpaddcol cmpvl" /> : null
  const printCmp = () => { document.body.classList.add('cmpprinting'); window.print(); setTimeout(() => document.body.classList.remove('cmpprinting'), 500) }
  return <div className="cmpcard">
    <div className="lvfilter cmpfilter">
      <div className="lvextra">
        {/* Ô tick đứng đầu, ngay trước Cấp / Khối */}
        <label className="field inline"><input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} /> Chỉ hiện điểm khác nhau</label>
        {grades.length > 1 && <LevelTicks value={gf} onChange={setGf} grades={grades} count={g => base.filter(r => r.g === g).length} />}
      <span className="lvgrp"><span className="lvlab">Loại CT</span><ColFilter pin label={tf.length ? tf.map(trackName).join(', ') : 'Tất cả'} value={tracks.filter(t => tf.includes(t.code)).map(tl)}
        options={tracks.map(t => [tl(t), base.filter(r => r.t.code === t.code).length] as [string, number])}
        onChange={v => setTf(tracks.filter(t => v.includes(tl(t))).map(t => t.code))} /></span>
        <ColMenu order={order} hidden={colCfg.hidden} label={colLabel} onChange={setColCfg} />
        <button type="button" onClick={printCmp}>In / Xuất PDF</button></div>
    </div>
    {<div className="cmpprint">
      <h3 className="printonly">So sánh trường với gói · {pkg ? pkgName(pkg) : 'không chọn gói'} · Năm học {yearLabel(year)}</h3>
      {!pkg && sel.length > 1 && <p className="sub" style={{ margin: '0 0 8px' }}>Các trường giống nhau <b style={{ color: 'var(--text, #0f172a)' }}>{pct(both.length, bothD)}%</b> · {bothD} điểm khác</p>}
      {!pkg && sel.length === 1 && <p className="sub" style={{ margin: '0 0 8px' }}>Chọn gói hoặc thêm trường để so sánh.</p>}
      <FitScreen className="fsbox"><table className="table cmptbl cmplined sctbl" {...rs.tableProps}>
        <thead><tr>{vis.map(k => k === 'pkg'
          ? <th key={k} className="cmpvl"><span className="cmphead">{pkg && <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: pkgColor(pkg), flex: 'none' }} />}
              <select className="cmphsel" aria-label="Gói để so sánh" value={pkg} onChange={e => setPkg(e.target.value)}>
                {packages.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              <button type="button" className="cmphx" title="Bỏ gói, so các trường với nhau" aria-label="Bỏ gói" onClick={() => setPkg('')}>×</button></span></th>
          : /^s\d$/.test(k) ? <th key={k} className="cmpvl"><span className="cmphead">{schoolSel(Number(k.slice(1)))}
              <button type="button" className="cmphx" title="Bỏ trường này" aria-label="Bỏ trường này" onClick={() => setOrgs(orgs.filter((_, j) => j !== Number(k.slice(1))))}>×</button>
</span><small style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 400, flexWrap: 'wrap' }}>Đang dùng {usingOf(sel[Number(k.slice(1))])}
            {pkg && (() => { const { n, d } = stat(Number(k.slice(1))); const p = pct(n, d)
              return <><span>·</span><b title={`${d} điểm khác`}>{p}% giống gói</b><span style={{ width: 56, height: 5, borderRadius: 3, background: '#e2e8f0', overflow: 'hidden', display: 'inline-block' }}><span style={{ display: 'block', width: p + '%', height: 5, background: '#94a3b8' }} /></span></> })()}</small></th>
          : <th key={k} style={{ width: k === 'grade' ? 170 : 130 }}>{colLabel(k)}</th>)}{(!sel.length || addCol) && <th className="cmpaddcol cmpvl"><span className="cmphead">{adds}</span></th>}</tr></thead>
        <tbody>{!sel.length ? <tr><td colSpan={vis.length + 1} className="sub">Chọn trường ngay trên tiêu đề bảng để so sánh{pkg ? ` với ${pkgName(pkg)}` : ''}.</td></tr> : !lines.length ? <tr><td colSpan={vis.length || 1} className="sub">{!pkg && sel.length === 1 ? 'Bấm “+ Chọn gói” hoặc “+ Thêm trường” ở tiêu đề bảng để so sánh.' : only ? (pkg ? 'Các trường giống gói ở mọi khối.' : 'Các trường giống nhau ở mọi khối.') : 'Không có dữ liệu.'}</td></tr>
          : lines.map(renderLine)}</tbody>
      </table></FitScreen>
    </div>}
  </div>
}

/** Chủ đề trường áp dụng ở một loại CT × khối (hoặc một học phần): cùng kiểu bảng như khi xem từ gói, thêm cột Áp dụng.
 *  KDI xem số phần + trạng thái soạn; trường, Sở chỉ xem học liệu đã ban hành chưa */
function ScopeView({ admin, s, sl, track, modName, onTopic }: { admin: boolean; s: ReturnType<typeof scopeAt>; sl?: number; track: string; modName: (id: string) => string; onTopic: (t: ProgramTopic) => void }) {
  const tag = (on: boolean) => <ApplyTag on={on} />
  const parts = useTopicParts()
  const tbl = (list: TopicState[]) => list.length
    ? <table className="table slt ttdense"><thead><tr><th className="c-no">TT</th><th>Chủ đề/ Dự án</th><th style={{ width: 70 }}>Số tiết</th>{admin && <th style={{ width: 120 }}>Nội dung</th>}<th style={{ width: 120 }}>{admin ? 'Trạng thái' : 'Học liệu'}</th><th>Môn chủ trì</th><th style={{ width: 150 }}>Áp dụng</th></tr></thead>
      <tbody>{list.map(({ topic, on }, k) => <tr key={topic.id} className="clickrow" onClick={() => onTopic(topic)} style={on ? undefined : { background: 'var(--soft, #f8fafc)' }}>
        <td style={on ? undefined : { color: 'var(--muted)' }}>{k + 1}</td>
        <td>{on ? <b>{topic.title}</b> : <span style={{ ...OFF, textDecorationColor: 'var(--danger, #b42318)' }}>{topic.title}</span>}</td>
        <td style={on ? undefined : { color: 'var(--muted)' }}>{topic.periods}</td>{admin && <td><PartsCell m={parts} topicId={topic.id} /></td>}<td>{admin ? <StatusPill t={topic} /> : <PubPill t={topic} />}</td><td style={on ? undefined : { color: 'var(--muted)' }}>{topic.main_subject || <small className="sub">—</small>}</td><td>{tag(on)}</td></tr>)}</tbody></table>
    : null
  const sum = (list: TopicState[]) => { const on = list.filter(x => x.on).length
    return <>{list.length} chủ đề · {list.reduce((x, y) => x + (y.topic.periods || 0), 0)} tiết{list.length ? <> · <b>trường áp dụng {on === list.length ? 'đủ' : `${on}/${list.length}`}</b></> : ''}{admin && list.length && parts ? <> · <b>đủ 6 phần: {fullCount(parts, list.map(x => x.topic.id))}/{list.length} chủ đề</b></> : null}</> }
  if (!s.mods) return s.topics.length
    ? <><p className="sub" style={{ marginTop: 0 }}>{sum(s.topics)} · bấm vào chủ đề để xem nội dung</p>{tbl(s.topics)}</>
    : <p className="sub">Có trong gói, khung chương trình chưa có chủ đề ở khối này.</p>
  const slots = s.slots.filter(x => !sl || x.slot === sl)
  const n1 = sl && slots[0] ? s.topics.filter(y => y.topic.module_id === slots[0].module_id) : []
  return <>{sl && slots[0] && <p className="sub" style={{ marginTop: 0 }}>{track}{n1.length ? <> · {sum(n1)}</> : null} ·{' '}
    {slots[0].on ? <b style={{ color: 'var(--ok, #15803d)' }}>trường áp dụng học phần này</b> : <b style={{ color: 'var(--danger, #b42318)' }}>trường không áp dụng học phần này</b>}</p>}
    {!sl && <p className="sub" style={{ marginTop: 0 }}>{sum(s.topics)} · bấm vào chủ đề để xem nội dung</p>}
    {slots.map(x => { const ts = s.topics.filter(y => y.topic.module_id === x.module_id)
      return <div key={x.slot} style={{ marginBottom: 14 }}>
        {!sl && <h4 className="pnhead" style={{ margin: '4px 0 6px' }}><span style={x.on ? undefined : OFF}>Học phần {x.slot}: {modName(x.module_id)}</span> · {tag(x.on)}</h4>}
        {tbl(ts) ?? <p className="sub" style={{ margin: 0 }}>Học phần chưa có chủ đề ở khối này.</p>}
      </div> })}</>
}

function GradePick({ value, onChange, allowed = allGrades() }: { value: number[]; onChange: (v: number[]) => void; allowed?: number[] }) {
  return <div className="distfilter" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
    {allowed.length > 1 && <button type="button" className={'distfchip' + (allowed.every(g => value.includes(g)) ? ' on' : '')}
      onClick={() => onChange(allowed.every(g => value.includes(g)) ? [] : [...allowed])}>Tất cả</button>}
    {allowed.map(g => <button key={g} type="button" className={'distfchip' + (value.includes(g) ? ' on' : '')} aria-pressed={value.includes(g)}
      onClick={() => onChange(value.includes(g) ? value.filter(x => x !== g) : [...value, g].sort((a, b) => a - b))}>{gradeShort(g)}</button>)}
  </div>
}

type Line = { pkg: string; grades: number[]; full: boolean; skip: Set<string> }

type Pick = { org_id: string; name: string; code: string | null; level: string | null; taken: number[] }
type Prov = { province_id: string | null; province_name: string | null; schools: number }

function AssignForm({ ctx, modName, year, schools, preset, packages, pkgColor, pkgName, onCancel, onSaved }: {
  ctx: Ctx; modName: (id: string) => string
  year: string; schools: School[]; preset: string; packages: ProgramPackage[]; pkgColor: (id: string | null) => string; pkgName: (id: string | null) => string
  onCancel: () => void; onSaved: (org: string) => void
}) {
  const NOPROV = '__none'
  const pre = schools.find(s => s.org_id === preset)
  const preSchool: Pick | undefined = pre && { org_id: pre.org_id, name: pre.name, code: pre.code, level: pre.level, taken: takenGrades(pre) }
  // Chọn tỉnh / thành trước (danh sách tỉnh nhỏ), rồi mới tải trường của tỉnh đó
  const [provs, setProvs] = useState<Prov[] | null>(null)
  const [prov, setProv] = useState('')
  const [list, setList] = useState<Pick[] | null>(null)
  const [q, setQ] = useState('')
  const [org, setOrg] = useState(preset)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (preset) return
    supabase.rpc('school_package_provinces', { p_year: year }).then(({ data, error }) => {
      if (error) setErr(spErr(error.message + ' ' + (error.code ?? '')))
      setProvs((data ?? []) as Prov[])
    })
  }, [year, preset])
  useEffect(() => {
    setList(null)
    if (!prov) return
    let live = true
    fetchAll<Pick>(() => supabase.rpc('school_package_pick', { p_year: year, p_province: prov === NOPROV ? null : prov }) as any).then(({ data, error }) => {
      if (!live) return
      if (error) setErr(spErr(error.message))
      setList((data ?? []) as Pick[])
    })
    return () => { live = false }
  }, [prov, year])
  const picked = preSchool ?? list?.find(x => x.org_id === org)
  // Chỉ khối thuộc cấp học của trường (chốt 04/12); trường chưa ghi cấp thì mọi khối, kèm nhắc kiểm tra
  const free = (s: Pick | undefined) => levelGrades(s?.level ?? null).filter(g => !(s?.taken ?? []).includes(g))
  // Gợi ý khối theo cấp học của trường, bỏ khối đã có gói (vẫn chọn thêm / bỏ bớt được)
  const suggest = (s: Pick | undefined) => s?.level ? gradesOfLevel(s.level).filter(g => free(s).includes(g)) : []
  const [lines, setLines] = useState<Line[]>(() => [{ pkg: packages[0]?.id ?? '', grades: suggest(preSchool), full: true, skip: new Set() }])
  const [term, setTerm] = useState(() => termDefault(year))   // 184: thời hạn, trạng thái kích hoạt
  const nq = q.trim().toLowerCase()
  const shown = useMemo(() => (list ?? []).filter(r => !nq || (r.name + ' ' + (r.code ?? '')).toLowerCase().includes(nq)), [list, nq])
  const has = (pre?.sps ?? []).filter(x => spState(x) !== 'ended').sort(byGrade)
  const pickOrg = (id: string) => { setOrg(id); setQ(list?.find(x => x.org_id === id)?.name ?? ''); setLines([{ pkg: packages[0]?.id ?? '', grades: suggest(list?.find(x => x.org_id === id)), full: true, skip: new Set() }]) }
  const hint = !picked ? '' : picked.level === 'mamnon' ? ' · trường mầm non, gói chưa có khối mầm non' : picked.level ? ' · chỉ chọn được khối thuộc cấp học của trường' : ' · trường chưa ghi cấp học, kiểm tra kỹ khối'
  const setLine = (i: number, v: Partial<Line>) => setLines(ls => ls.map((l, k) => k === i ? { ...l, ...v } : l))
  // Khối chọn được ở một dòng: chưa có gói, chưa chọn ở dòng khác
  const allowedAt = (i: number) => free(picked).filter(g => !lines.some((l, k) => k !== i && l.grades.includes(g)))
  const left = free(picked).filter(g => !lines.some(l => l.grades.includes(g)))
  const total = (provs ?? []).reduce((x, p) => x + p.schools, 0)
  async function save() {
    if (!org) return setErr('Chọn trường.')
    const ls = lines.filter(l => l.grades.length)
    if (!ls.length) return setErr('Chọn ít nhất một khối.')
    if (ls.some(l => !l.pkg)) return setErr('Chọn gói.')
    if (termErr(term)) return setErr(termErr(term))
    setBusy(true); setErr('')
    // Gán gói và phạm vi trong một lần lưu: thêm từng dòng gói, rồi ghi phần không áp dụng (nếu chọn một phần)
    for (const l of ls) {
      const { data, error } = await supabase.from('school_packages').insert({ org_id: org, package_id: l.pkg, ...termRow(term), grades: l.grades, full_package: l.full }).select('id').single()
      if (error) { setBusy(false); return setErr(spErr(error.message + ' ' + (error.code ?? ''))) }
      const out = skipRowsOf(ctx, l.pkg, l.grades, l.full, l.skip, (data as { id: string }).id)
      if (out.length) {
        const i = await supabase.from('school_package_skips').insert(out)
        if (i.error) { setBusy(false); return setErr(spErr(i.error.message + ' ' + (i.error.code ?? ''))) }
      }
    }
    setBusy(false)
    onSaved(org)
  }
  return <div style={{ display: 'grid', gap: 12 }}>
    {!preset && <label className="field"><span>Tỉnh / thành {provs ? `(${total.toLocaleString('vi-VN')} trường còn khối chưa có gói năm học ${yearLabel(year)})` : ''}</span>
      <select value={prov} disabled={!provs} onChange={e => { setProv(e.target.value); setOrg(''); setQ(''); setLines([{ pkg: packages[0]?.id ?? '', grades: [], full: true, skip: new Set() }]) }} aria-label="Chọn tỉnh / thành">
        <option value="">{provs ? '— Chọn tỉnh / thành —' : 'Đang tải…'}</option>
        {(provs ?? []).map(p => <option key={p.province_id ?? NOPROV} value={p.province_id ?? NOPROV}>{p.province_name ?? 'Chưa thuộc tỉnh nào'} ({p.schools.toLocaleString('vi-VN')} trường)</option>)}</select></label>}
    {preset ? <div className="field"><span>Trường</span><b>{pre?.name}</b></div>
      : prov && <label className="field"><span>Trường</span>
      {/* Chọn xong: ô tìm hiện tên trường đã chọn, danh sách thu lại; gõ lại để đổi trường */}
      <input placeholder="Tìm theo tên trường…" className={picked ? 'pickedin' : undefined} value={q} onChange={e => { setQ(e.target.value); if (org) setOrg('') }} />
      {picked && <small className="sub">✓ Đã chọn trường. Gõ vào ô trên để đổi trường khác.</small>}
      {!list ? <small className="sub">Đang tải danh sách trường…</small> : !picked && <>
      <select size={8} value={org} onChange={e => pickOrg(e.target.value)} aria-label="Chọn trường">
        {shown.slice(0, 300).map(r => <option key={r.org_id} value={r.org_id}>{r.name}{r.taken.length ? ` · đã có gói ${kRange(r.taken)}` : ''}</option>)}</select>
      {shown.length > 300 && <small className="sub">Đang hiện 300 / {shown.length.toLocaleString('vi-VN')} trường, gõ tên để tìm.</small>}</>}</label>}
    {has.length > 0 && <div className="field"><span>Đã có</span><div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
      {has.map(x => <span key={x.sp_id}><b style={{ color: pkgColor(x.package_id) }}>■</b> {pkgName(x.package_id)} <span className="sub">{kRange(x.grades ?? [])}</span></span>)}</div></div>}
    {picked && <>
      {lines.map((l, i) => <section key={i} className="panel" style={{ margin: 0, padding: 10, borderLeft: `4px solid ${pkgColor(l.pkg)}` }}>
        <div className="bar" style={{ margin: '0 0 8px', gap: 8 }}>
          <label className="field" style={{ margin: 0, minWidth: 200 }}><select aria-label="Gói" value={l.pkg} onChange={e => setLine(i, { pkg: e.target.value })}>
            {packages.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          {i === 0 && <small className="sub">Khối áp dụng{hint}</small>}
          {lines.length > 1 && <button type="button" className="x" style={{ marginLeft: 'auto' }} title="Bỏ dòng này" onClick={() => setLines(ls => ls.filter((_, k) => k !== i))}>✕</button>}</div>
        {allowedAt(i).length ? <GradePick value={l.grades} onChange={v => setLine(i, { grades: v })} allowed={allowedAt(i)} /> : <small className="sub">Các khối đều đã có gói.</small>}
        {l.pkg && l.grades.length > 0 && <ScopePicker ctx={ctx} pkg={l.pkg} grades={l.grades} full={l.full} setFull={v => setLine(i, { full: v })} modName={modName}
          skip={l.skip} setSkip={u => setLines(ls => ls.map((x, k) => k === i ? { ...x, skip: typeof u === 'function' ? u(x.skip) : u } : x))} />}
      </section>)}
      {left.length > 0 && lines.every(l => l.grades.length) && <button type="button" style={{ justifySelf: 'start' }}
        onClick={() => setLines(ls => [...ls, { pkg: packages.find(p => !ls.some(l => l.pkg === p.id))?.id ?? packages[0]?.id ?? '', grades: [], full: true, skip: new Set<string>() }])}>+ Thêm gói cho khối khác</button>}
      <TermFields value={term} onChange={setTerm} />
    </>}
    <small className="sub">Mỗi khối dùng một gói. Chọn "Áp dụng đủ gói" hoặc "Chọn một phần" rồi bỏ tick phần trường không áp dụng, tất cả lưu một lần.</small>
    {err && <p className="warnline">{err}</p>}
    <FormActions><button className="primary" onClick={save} disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</button><button onClick={onCancel} disabled={busy}>Huỷ</button></FormActions>
  </div>
}

function UpgradeForm({ row, ctx, packages, pkgName, modName, onCancel, onSaved }: {
  row: SchoolPkgRow; ctx: Ctx; packages: ProgramPackage[]; pkgName: (id: string | null) => string; modName: (id: string) => string; onCancel: () => void; onSaved: () => void
}) {
  const [pkg, setPkg] = useState(packages[0]?.id ?? '')
  const [grades, setGrades] = useState<number[]>(row.grades ?? [])
  const [from, setFrom] = useState(todayIso())
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  // Học phần / chủ đề thay đổi giữa gói cũ và gói mới ở các khối nâng cấp
  const diff = ctx.tracks.map(t => {
    const at = (p: string) => grades.flatMap(g => itemsAt(ctx, p, g).filter(i => i.track_code === t.code && i.grade === g))
    if (t.use_modules === false) {
      const n = (p: string) => at(p).reduce((x, i) => x + slotTopics(ctx.topics, ctx.items, i).length, 0)
      const a = n(row.package_id!), b = n(pkg)
      return { t, add: [] as string[], del: [] as string[], text: a === b ? '' : `${a} → ${b} chủ đề` }
    }
    const a = new Set(at(row.package_id!).map(i => i.module_id)), b = new Set(at(pkg).map(i => i.module_id))
    return { t, add: [...b].filter(x => !a.has(x)).map(modName), del: [...a].filter(x => !b.has(x)).map(modName), text: '' }
  })
  const changed = diff.filter(d => d.add.length || d.del.length || d.text)
  const same = diff.filter(d => !(d.add.length || d.del.length || d.text)).map(d => trackName(d.t.code))
  const prevDay = (d: string) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10) }
  async function save() {
    if (!pkg) return setErr('Chọn gói mới.')
    if (!grades.length) return setErr('Chọn ít nhất một khối.')
    if (!from) return setErr('Chọn ngày áp dụng.')
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('school_package_upgrade', { p_sp: row.sp_id, p_package: pkg, p_grades: grades, p_from: from, p_note: note.trim() })
    setBusy(false)
    if (error) return setErr(spErr(error.message + ' ' + (error.code ?? '')))
    onSaved()
  }
  if (!packages.length) return <p className="sub">Chưa có gói khác đang dùng để nâng cấp.</p>
  return <div style={{ display: 'grid', gap: 12 }}>
    <div className="field"><span>Gói đang dùng</span><b>{pkgName(row.package_id)} · {kRange(row.grades ?? [])} · {row.starts_on ? `từ ${fmtDay(row.starts_on)}` : 'từ đầu năm học'}</b></div>
    <label className="field"><span>Nâng cấp lên</span><select value={pkg} onChange={e => setPkg(e.target.value)}>
      {packages.map(p => <option key={p.id} value={p.id}>{p.name}{p.description ? ` · ${p.description}` : ''}</option>)}</select></label>
    {(row.grades ?? []).length > 1 && <div className="field"><span>Khối nâng cấp <small className="sub">· khối bỏ chọn giữ {pkgName(row.package_id)}</small></span>
      <GradePick value={grades} onChange={setGrades} allowed={row.grades ?? []} /></div>}
    <label className="field"><span>Áp dụng từ ngày</span><input type="date" value={from} min={row.starts_on ?? undefined} onChange={e => setFrom(e.target.value)} /></label>
    <section className="panel" style={{ margin: 0, padding: 10, background: 'var(--soft)' }}>
      <b>Thay đổi khi nâng cấp</b>
      <ul style={{ margin: '6px 0 0', paddingLeft: 18, display: 'grid', gap: 2 }}>
        {changed.map(d => <li key={d.t.code}><small>{trackName(d.t.code)}: {d.text}
          {d.add.length > 0 && <>thêm <b>{d.add.join(', ')}</b></>}{d.add.length > 0 && d.del.length > 0 && '; '}{d.del.length > 0 && <>bỏ <b>{d.del.join(', ')}</b></>}</small></li>)}
        {same.length > 0 && <li><small>{same.join(', ')} không đổi</small></li>}
        {from && <li><small>{pkgName(row.package_id)} kết thúc ngày {fmtDay(prevDay(from))} và được lưu vào lịch sử gói của trường</small></li>}
      </ul></section>
    <label className="field"><span>Ghi chú</span><input type="text" value={note} onChange={e => setNote(e.target.value)} placeholder="VD: theo phụ lục hợp đồng số…" /></label>
    {err && <p className="warnline">{err}</p>}
    <FormActions><button className="primary" onClick={save} disabled={busy}>{busy ? 'Đang lưu…' : 'Nâng cấp'}</button><button onClick={onCancel} disabled={busy}>Huỷ</button></FormActions>
  </div>
}

/** 197: cập nhật nội dung gói của trường theo gói hiện tại, xem phần thay đổi rồi mới lưu */
function RefreshDrawer({ row, school, pkg, changes, from, to, onClose, onSaved }: { row: SchoolPkgRow; school: string; pkg: string; changes: ReturnType<typeof diffItems>; from?: number | null; to?: number | null; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  async function save() {
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('school_package_refresh', { p_sp: row.sp_id })
    setBusy(false)
    if (error) return setErr(spErr(error.message + ' ' + (error.code ?? '')))
    onSaved()
  }
  const tv = to ? vText(to) : ''
  return <Drawer title={tv ? `${pkg} · ${school} · ${from ? vText(from) : 'bản đang dùng'} → ${tv}` : `Cập nhật ${pkg} · ${school}`} closeOnOutside={false} onClose={onClose}
    actions={<><button type="button" onClick={onClose} disabled={busy}>Để sau</button><button type="button" className="primary" onClick={save} disabled={busy}>{busy ? 'Đang lưu…' : tv ? `Chuyển lên ${tv}` : 'Cập nhật'}</button></>}>
    {err && <p className="warnline" role="alert">{err}</p>}
    <PkgChanges rows={changes} before={from ? `Trường đang có (${vText(from)})` : 'Trường đang có'} after={tv || 'Gói mới nhất'} />
    <p className="sub">Phân phối chương trình đã ban hành của trường giữ nguyên cho tới khi trường sửa.</p>
  </Drawer>
}

/** Dòng "phần không áp dụng" cần lưu cho một gói ở các khối đã chọn (đủ gói thì không có dòng nào) */
function skipRowsOf(ctx: Ctx, pkg: string, grades: number[], full: boolean, skip: Set<string>, spId: string): PkgSkip[] {
  const rowsOut: PkgSkip[] = []
  if (!full) for (const t of ctx.tracks) for (const gg of grades) {
    const s = scopeAt(ctx, pkg, t, gg, skip)
    for (const x of s.slots) if (!x.on) rowsOut.push({ school_package_id: spId, track_code: t.code, grade: gg, slot: x.slot, topic_id: null })
    if (!s.mods) for (const x of s.topics) if (skip.has(keyT(x.topic.id)) && s.slots.find(y => y.module_id === x.topic.module_id)?.on)
      rowsOut.push({ school_package_id: spId, track_code: t.code, grade: gg, slot: null, topic_id: x.topic.id })
  }
  return rowsOut
}

/** Khối chọn được theo cấp học của trường (chốt 04/12): trường chưa ghi cấp thì mọi khối */
function levelGrades(level: string | null) { const g = level ? gradesOfLevel(level) : []; return g.length ? g : allGrades() }

/** Trang sửa một bản gán: thời hạn & trạng thái + gói, khối, phạm vi áp dụng; một lần Lưu */
function PkgEdit({ ctx, row, skips, packages, modName, allowed, level, back, sub, pkgName, onCancel, onSaved }: {
  ctx: Ctx; row: SchoolPkgRow; skips: PkgSkip[]; packages: ProgramPackage[]; modName: (id: string) => string; allowed: number[]; level: string | null
  back: string; sub: React.ReactNode; pkgName: (id: string | null) => string; onCancel: () => void; onSaved: () => void
}) {
  const term = useTermEditor(row)
  const [pkg, setPkg] = useState(row.package_id!)
  const [grades, setGrades] = useState<number[]>(row.grades ?? [])
  const [full, setFull] = useState(!!row.full_package)
  const [skip, setSkip] = useState<Set<string>>(() => skipSetOf({ ...row, full_package: false }, skips))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    if (busy) return
    if (!grades.length) return setErr('Chọn ít nhất một khối.')
    if (term.check()) return setErr(term.check())
    setBusy(true); setErr('')
    const { error } = await supabase.from('school_packages').update({ ...term.patch(), package_id: pkg, grades, full_package: full }).eq('id', row.sp_id!)
    if (error) { setBusy(false); return setErr(spErr(error.message + ' ' + (error.code ?? ''))) }
    // Lưu lại danh sách phần không áp dụng: chỉ giữ khoá còn đúng với gói, khối đang chọn
    const rowsOut = skipRowsOf(ctx, pkg, grades, full, skip, row.sp_id!)
    const d = await supabase.from('school_package_skips').delete().eq('school_package_id', row.sp_id!)
    if (d.error) { setBusy(false); return setErr(spErr(d.error.message + ' ' + (d.error.code ?? ''))) }
    if (rowsOut.length) {
      const i = await supabase.from('school_package_skips').insert(rowsOut)
      if (i.error) { setBusy(false); return setErr(spErr(i.error.message + ' ' + (i.error.code ?? ''))) }
    }
    // 184: ghi nhật ký đổi phạm vi (bỏ / thêm chủ đề, học phần); lỗi (chưa chạy 184) thì bỏ qua
    if (rowsOut.length !== (skips.filter(k => k.school_package_id === row.sp_id).length)) await supabase.rpc('school_package_note', { p_sp: row.sp_id, p_action: 'scope', p_detail: full ? 'Áp dụng đủ gói' : `Phạm vi áp dụng: bỏ ${rowsOut.length} học phần / chủ đề` })
    setBusy(false); onSaved()
  }

  return <ElView back={back} onBack={onCancel} title={<>Sửa gói · {back} · {pkgName(row.package_id)}</>} sub={sub} actions={<HeadSave onCancel={onCancel} onSave={save} />}>
    {err && <p className="warnline">{err}</p>}
    <section className="panel" style={{ padding: 14, margin: 0 }}>
      <div className="formgrid g3">
        {term.fields}
        <label className="field"><span>Gói</span><select value={pkg} onChange={e => setPkg(e.target.value)}>
          {packages.filter(p => p.active || p.id === row.package_id).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <div className="field s2"><span>Khối áp dụng{!level && <small className="sub"> · trường chưa ghi cấp học, kiểm tra kỹ khối</small>}</span><GradePick value={grades} allowed={allowed} onChange={setGrades} /></div>
      </div>
      <ScopePicker ctx={ctx} pkg={pkg} grades={grades} full={full} setFull={setFull} skip={skip} setSkip={setSkip} modName={modName} />
    </section>
  </ElView>
}

/** Phạm vi áp dụng của một gói ở các khối đã chọn: đủ gói, hoặc bỏ tick học phần / chủ đề trường không áp dụng.
 *  Dùng chung cho form Gán gói (chọn ngay khi gán) và Sửa phạm vi. */
function ScopePicker({ ctx, pkg, grades, full, setFull, skip, setSkip, modName }: {
  ctx: Ctx; pkg: string; grades: number[]; full: boolean; setFull: (v: boolean) => void
  skip: Set<string>; setSkip: React.Dispatch<React.SetStateAction<Set<string>>>; modName: (id: string) => string
}) {
  const [g0, setG] = useState(0)   // 0 = tất cả khối
  const g = grades.includes(g0) ? g0 : 0
  const [exp, setExp] = useState<Set<string>>(new Set())   // khối đang mở danh sách chủ đề: `${loại}|${khối}`
  const eff = full ? NO_SKIP : skip   // Áp dụng đủ gói: hiện như tick hết
  const flip = (keys: string[], on: boolean) => setSkip(s => { const n = new Set(s); for (const k of keys) { if (on) n.delete(k); else n.add(k) } return n })
  // Khoá của mọi mục (học phần / chủ đề) ở loại t, khối gg — dùng cho ô "chọn cả khối"
  const keysAt = (t: StemTrack, gg: number) => { const s = scopeAt(ctx, pkg, t, gg, skip); return s.mods ? s.slots.map(x => keyM(t.code, gg, x.slot)) : [...s.slots.map(x => keyM(t.code, gg, x.slot)), ...s.topics.map(x => keyT(x.topic.id))] }
  // Chưa có chủ đề (VD CT4): tick theo cả khối (vị trí học phần)
  const onAt = (t: StemTrack, gg: number) => { const s = scopeAt(ctx, pkg, t, gg, eff); return s.mods || !s.topics.length ? [s.slots.filter(x => x.on).length, s.slots.length] : [s.topics.filter(x => x.on).length, s.topics.length] }
  const gs = g ? [g] : grades
  // Bật một chủ đề khi cả khối đang bị bỏ (bỏ theo vị trí): chuyển sang bỏ từng chủ đề, chỉ bật chủ đề này
  const topicOn = (t: StemTrack, gg: number, id: string, v: boolean) => setSkip(cur => {
    const n = new Set(cur)
    if (!v) { n.add(keyT(id)); return n }
    const s = scopeAt(ctx, pkg, t, gg, cur)
    for (const y of s.slots) if (n.has(keyM(t.code, gg, y.slot))) {
      n.delete(keyM(t.code, gg, y.slot))
      for (const x of s.topics) if (x.topic.module_id === y.module_id) n.add(keyT(x.topic.id))
    }
    n.delete(keyT(id)); return n
  })
  const box = (checked: boolean, onChange: (v: boolean) => void, label: React.ReactNode, bold = false, indent = 0, disabled = false) =>
    <label className="field inline" style={{ marginLeft: indent, fontWeight: bold ? 600 : undefined, alignItems: 'flex-start' }}>
      <input type="checkbox" style={{ flexShrink: 0 }} checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} /> <span>{label}</span></label>
  const name = useId()

  return <>
    <div style={{ display: 'flex', gap: 18, margin: '12px 0' }}>
      <label className="field inline"><input type="radio" name={name} checked={full} onChange={() => setFull(true)} /> Áp dụng đủ gói</label>
      <label className="field inline"><input type="radio" name={name} checked={!full} onChange={() => setFull(false)} /> Chọn một phần (bỏ tick phần trường không áp dụng)</label>
    </div>
    {full && grades.length > 0 && <p className="scopelock">🔒 Đang áp dụng đủ gói nên tất cả được chọn sẵn. Bấm số chủ đề để xem; muốn bỏ bớt, chọn "Chọn một phần".</p>}
    <>
      <div className="distfilter scopegrades" style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        <span className="lvlab">Xem khối</span>
        <button type="button" className={'distfchip' + (g === 0 ? ' on' : '')} aria-pressed={g === 0} onClick={() => setG(0)}>Tất cả khối</button>
        {grades.map(x => <button key={x} type="button" className={'distfchip' + (x === g ? ' on' : '')} aria-pressed={x === g} onClick={() => setG(x)}>{gradeShort(x)}</button>)}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
        {ctx.tracks.map(t => {
          const tot = gs.reduce((a, gg) => { const [o, n] = onAt(t, gg); return [a[0] + o, a[1] + n] }, [0, 0])
          const allKeys = gs.flatMap(gg => keysAt(t, gg))
          const unit = t.use_modules !== false ? 'Học phần' : gs.some(gg => scopeAt(ctx, pkg, t, gg, skip).topics.length) ? 'Chủ đề/ Dự án' : 'Khối'
          return <fieldset key={t.code} className="panel" style={{ margin: 0, padding: 10, minWidth: 0 }}>
            <legend>{tchip(t.code)} {t.name}</legend>
            {box(!!tot[1] && tot[0] === tot[1], v => flip(allKeys, v), <>{g ? unit : 'Chọn tất cả khối'} ({tot[0]}/{tot[1]})</>, true, 0, full || !tot[1])}
            {gs.map(gg => {
              const s = scopeAt(ctx, pkg, t, gg, eff)
              const [o, n] = onAt(t, gg)
              const ek = `${t.code}|${gg}`, isOpen = exp.has(ek)
              const tog = () => setExp(cur => { const x = new Set(cur); if (x.has(ek)) x.delete(ek); else x.add(ek); return x })
              const cnt = !s.mods && s.topics.length > 0
              const head = !g && <div style={{ display: 'flex', alignItems: 'center', gap: 6, minHeight: 28 }}>
                {box(!!n && o === n, v => flip(keysAt(t, gg), v), <><b style={{ display: 'inline-block', minWidth: '2.4em' }}>{gradeShort(gg)}</b>{(!s.slots.length || (!s.mods && !s.topics.length)) && <> <small className="sub">
                  {!s.slots.length ? 'không có trong gói' : 'chưa có chủ đề, tick theo cả khối'}</small></>}</>, false, 18, full || !n)}
                {cnt && <button type="button" className={'scopecnt' + (isOpen ? ' on' : '')} aria-expanded={isOpen} onClick={tog}
                  title={isOpen ? 'Đóng danh sách chủ đề' : full ? 'Xem chủ đề' : 'Chọn từng chủ đề'}>{o}/{n} chủ đề {isOpen ? '▴' : '▾'}</button>}</div>
              const ind = g ? 18 : 40
              const tlist = s.topics.map(x => <div key={x.topic.id}>{box(x.on, v => topicOn(t, gg, x.topic.id, v),
                <>{x.topic.seq}. {x.topic.title}</>, false, g ? ind : 0, full)}</div>)
              const list = s.mods
                ? s.slots.map(x => <div key={x.slot}>{box(x.on, v => flip([keyM(t.code, gg, x.slot)], v), <>HP{x.slot} {modName(x.module_id)}</>, false, ind, full)}</div>)
                : g ? tlist
                : isOpen && cnt ? <div className="scopepop"><div className="scopepoph"><span>Chủ đề {gradeShort(gg)} · {full ? 'chỉ xem' : 'tick là áp dụng'}</span>
                  {!full && <button type="button" className="linkbtn" onClick={() => flip(keysAt(t, gg), o !== n)}>{o === n ? 'Bỏ hết' : 'Chọn hết'}</button>}</div>{tlist}</div> : null
              return <div key={gg}>{head}{list}
                {g > 0 && !s.mods && !s.topics.length && (s.slots.length
                  ? box(o === n, v => flip(keysAt(t, gg), v), <>Cả khối <small className="sub">chưa có chủ đề trong khung</small></>, false, 18, full)
                  : <p className="sub" style={{ margin: '4px 0 0 18px' }}>Gói không có ở khối này</p>)}</div>
            })}
          </fieldset>
        })}
      </div>
      {!full && <small className="sub" style={{ display: 'block', marginTop: 8 }}>Bấm vào số chủ đề (VD "8/16 chủ đề") để tick từng chủ đề.</small>}
    </>
  </>
}
