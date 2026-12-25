import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { supabase } from '../../lib/supabase'
import { pickModeOf, useStemTracks, weekModeOf, TRACK_COLOR } from '../../lib/stemTracks'
import { loadFrame, loadPackages, type PackageItem, type ProgramModule, type ProgramPackage, type ProgramTopic } from '../../lib/programFrame'
import { Drawer, FormActions } from '../../components/Drawer'
import { YearSelect } from '../../components/YearSelect'
import { DataTable, type Col } from '../../components/DataTable'
import { ElView } from '../../components/ElView'
import { ActionBar, type Act } from '../../components/ActionBar'
import { schoolYear } from '../department/Governance'
import { CTGD_OPEN, takePpctOpen } from './openTarget'
import { groupTable, inGroup, useGroupSel } from '../../components/GroupTree'
import { teachIdx, teachWeeks, totalWeeks, type PlanItem } from './lib'
import { arrange, byOrder, capOf, defAt, itemKey, laneBase, LaneList, laneOf, laneTotal, readGaps, readLayout, weekLoad, YearStrip, type Layout, type PickCtx } from './OrgPick'
import {
  clsText, fmtAt, fmtDay, loadOrgClasses, loadOrgPlans, type GradeCls, loadSlots, slotBlock, LOG_NAME, orgCalendar, orgOffDays, orgWeek1, type OffDays, orgErr, orgRpc, orgTopics, ORG_STATUS, saveOrgPlan, slotKey,
  type OrgLog, type OrgPlan, type OrgRest, type OrgSlot, type OrgStatus, type OrgVersion, type Skip, planNew, planSt, isLive } from './org'
import { VersionCompare, VersionView, verOf, type VerSrc } from './OrgVersions'
import { SchoolCalendar } from '../settings/General'
import { Icon } from '../../components/Icon'
import { NeedDrawer, type NeedView } from '../ph1/SchoolNeeds'
import { PENDING_DAYS, SOON_WEEKS, pct, useSchoolStatus, type Prog } from '../ph1/status'
import { useYears } from '../../lib/schoolPackages'
import { Progress } from '../../components/Dash'
import { InfoTip } from '../../components/InfoTip'
import { MultiSelect } from '../../components/MultiSelect'
import { useEscBack } from '../../components/DetailHead'
import { mayLeave, useLeaveGuard } from '../../lib/leaveGuard'
import { useBackClose } from '../../lib/history'
import { dayKey, useHolidays } from '../../lib/holidays'
import { gradeReady, needTrain, READY_HOW, ReadyTip, TeacherReady, useTeacherReady, type GradeReady } from './TeacherReady'
import { PpctBar, ppctText, type GradeSt } from './PpctBar'
import '../../styles/ppct.css'

// Phương án 1 · Phân phối theo trường (thiết kế pa1-moi-*): KDI xem danh sách trường đã gán gói → bấm trường xem từng khối
// → bấm khối xem lịch theo tuần (bố cục như màn gói). Trường tự tạo phân phối từ gói, KDI tạo giúp được.
// Mỗi khối: Tạo từ gói → sửa tuần / tiết / tuần nghỉ → Gửi duyệt → Ban giám hiệu trường Duyệt & ban hành (báo giáo viên) hoặc Trả lại.
// 200: cần duyệt hay không, ai duyệt (BGH · KDI · trường rồi KDI) theo thiết lập ở Quy trình phê duyệt; không cần duyệt thì nút là Ban hành.

type Frame = { topics: ProgramTopic[]; items: PackageItem[]; packages: ProgramPackage[]; modules: ProgramModule[] }
type Data = { slots: OrgSlot[]; skips: Skip[]; plans: OrgPlan[]; names: Map<string, string>; wait?: boolean }   // wait: chưa tải xong lần đầu
/** Các bước của bản phân phối một khối (bị trả lại tính ở bước Đang soạn) */
const stOf = planSt
const Pill = ({ s, children }: { s: OrgStatus | 'none'; children?: React.ReactNode }) =>
  <span className={'pp-pill ' + ORG_STATUS[s][1]} style={{ marginLeft: 0 }}>{children ?? ORG_STATUS[s][0]}</span>
const BackIco = () => <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>

function useFrame() {
  const { tracks } = useStemTracks()
  const [f, setF] = useState<Frame>({ topics: [], items: [], packages: [], modules: [] })
  useEffect(() => { Promise.all([loadFrame(), loadPackages()]).then(([a, b]) => setF({ topics: a.topics, items: b.items, packages: b.packages, modules: a.modules })) }, [])
  return { ...f, tracks }
}

async function loadData(year: string, org: string | null): Promise<Data & { error: string }> {
  const [s, p] = await Promise.all([loadSlots(year, org), loadOrgPlans(year, org)])
  const ids = [...new Set(s.slots.map(x => x.org_id))]
  const o = ids.length ? await supabase.from('organizations').select('id, name').in('id', ids) : { data: [] }
  const names = new Map(((o.data ?? []) as { id: string; name: string }[]).map(x => [x.id, x.name]))
  return { ...s, plans: p.plans, names, error: s.error || p.error }
}

/** Mở màn khối ở chế độ tạo mới (chọn nội dung của gói ngay trên màn khối) */
export const NEW = 'new:'

/** KDI: danh sách trường → trường → khối */
export function OrgPpctKdi({ go }: { go?: (page: string) => void } = {}) {
  const fr = useFrame()
  const [pre] = useState(takePpctOpen)   // mở thẳng trường từ thẻ gói (Chương trình giáo dục › Trường áp dụng)
  // Danh sách: mọi năm học (năm sau, năm nay, năm trước) trong một bảng, cây Năm học › Tỉnh / Thành phố bên trái
  // 184: mọi năm học có dữ liệu (gói theo thời hạn, phân phối) + năm sau
  const years = useYears(pre?.year)
  const [year, setYear] = useState(pre?.year ?? schoolYear())   // năm của trường đang mở
  const [all, setAll] = useState<Record<string, Data>>({})
  const [provOf, setProvOf] = useState<Map<string, string>>(new Map())
  const d: Data = all[year] ?? { slots: [], skips: [], plans: [], names: new Map(), wait: true }
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [org, setOrg] = useState<string | null>(pre?.org ?? null)
  const [open, setOpen] = useState<string | null>(null)
  const [tsel, setTsel] = useGroupSel('ppct-org-kdi')
  // Màn dùng chung cho KDI và Sở / Phòng: chỉ KDI soạn, duyệt; Sở / Phòng chỉ xem (database cũng chặn)
  const [kdi, setKdi] = useState(false)
  const [need, setNeed] = useState<{ org: string; view: NeedView } | null>(null)   // đang xem: chủ đề chưa ban hành học liệu (KDI) / lớp dạy chậm
  useEffect(() => { supabase.rpc('is_platform_admin').then(({ data }) => setKdi(!!data)) }, [])
  const backOrg = useRef<() => void>(() => {})
  useBackClose(!!org, () => backOrg.current())                                 // Back của trình duyệt = nút ←
  useBackClose(!!org && !!open, () => { setOpen(null); reload() })
  const cur = useSchoolStatus(schoolYear())   // 183: chờ duyệt, học liệu chưa ban hành, tiến độ dạy (năm học hiện tại)
  const loadYear = (y: string) => loadData(y, null).then(r => { setAll(a => ({ ...a, [y]: r })); if (r.error) setMsg([r.error, true]) })
  const reload = () => loadYear(year)
  useEffect(() => {
    years.forEach(loadYear)
    // Tỉnh / thành phố của từng trường (theo danh sách trường dùng gói mỗi năm)
    Promise.all(years.map(y => supabase.rpc('school_package_schools', { p_year: y }))).then(rs => {
      const m = new Map<string, string>()
      for (const r of rs) for (const x of (r.data ?? []) as { org_id: string; province_name: string | null }[]) if (x.province_name) m.set(x.org_id, x.province_name)
      setProvOf(m)
    })
  }, [years.join(',')])

  // Mở từ thẻ gói (Chương trình giáo dục › Trường áp dụng): quay lại thì về đúng màn trường đó
  const fromPkg = !!go && !!pre && pre.org === org && pre.year === year
  backOrg.current = fromPkg ? () => { try { sessionStorage.setItem(CTGD_OPEN, JSON.stringify({ org, year })) } catch { /* bỏ qua */ } go!('Chương trình giáo dục') } : () => { setOrg(null); setMsg(null) }
  if (org && open) return <GradeDetail id={open} year={year} fr={fr} d={d} go={go} admin approver={kdi} canEdit={kdi} onBack={() => { setOpen(null); reload() }} onCreated={nid => reload().then(() => setOpen(nid))} />
  if (org) return <SchoolView org={org} year={year} fr={fr} d={d} go={go} admin approver={kdi} canEdit={kdi} backLabel={fromPkg ? 'Chương trình giáo dục' : undefined}
    onBack={() => backOrg.current()}
    onOpen={setOpen} reload={reload} />

  const NOPROV = 'Chưa rõ tỉnh'
  const orgsAll = years.flatMap(y => { const dy = all[y]; if (!dy) return []
    return [...new Set(dy.slots.map(s => s.org_id))].map(o => {
      const slots = dy.slots.filter(s => s.org_id === o)
      const plans = slots.map(s => dy.plans.find(p => slotKey(p) === slotKey(s)))
      const n = (k: OrgStatus | 'none') => plans.filter(p => stOf(p) === k).length
      const wait = plans.filter(p => p?.status === 'pending').length   // chờ duyệt, gồm cả phiên bản mới của khối đã ban hành
      const status: OrgStatus | 'none' = wait ? 'pending' : n('rejected') ? 'rejected' : n('approved') === slots.length ? 'approved' : plans.some(Boolean) ? 'draft' : 'none'
      const last = plans.filter(Boolean).map(p => p!.updated_at).sort().pop() ?? null
      return { o, y, prov: provOf.get(o) ?? NOPROV, name: dy.names.get(o) ?? '(trường)', slots, plans, n, wait, status, last }
    }) })
  const orgs = [...orgsAll].sort((a, b) => b.y.localeCompare(a.y) || (b.wait - a.wait) || a.name.localeCompare(b.name, 'vi'))
  const multiYear = new Set(orgs.filter(r => inGroup(tsel, r.y, r.prov)).map(r => r.y)).size > 1

  const summary = (r: typeof orgs[number]) => {
    const parts = ([['approved', 'ban hành'], ['pending', 'chờ duyệt'], ['rejected', 'bị trả lại'], ['draft', 'đang soạn'], ['none', kdi ? 'chưa tạo' : 'chưa ban hành']] as [OrgStatus | 'none', string][])
      .filter(([k]) => r.n(k)).map(([k, l]) => `${r.n(k)} ${l}`)
    return r.n('approved') === r.slots.length ? 'Đã ban hành đủ' : r.n('none') === r.slots.length ? (kdi ? 'Chưa tạo khối nào' : 'Chưa ban hành khối nào') : parts.join(' · ')
  }
  type R = typeof orgs[number]
  const REST: [OrgStatus | 'none'][] = [['pending'], ['rejected'], ['draft'], ['none']]
  // Khối đã ban hành đang có phiên bản mới (soạn / chờ duyệt / bị trả lại): ghi kèm, không tính là chưa ban hành
  const newer = (r: R) => REST.flatMap(([st]) => { const gs = r.slots.filter((_, k) => planNew(r.plans[k]) === st).map(x => 'K' + x.grade); return gs.length ? [[st, gs.join(', ')] as const] : [] })
  const newPills = (r: R) => newer(r).map(([st, gs]) => <span key={'n' + st} className={'pp-pill ' + ORG_STATUS[st][1]} title="Bản đã ban hành vẫn đang dùng">{ORG_STATUS[st][0]} bản mới: {gs}</span>)
  const stOrg = (r: R) => r.y === schoolYear() ? cur.byOrg.get(r.o) : undefined
  const missText = (r: R) => { const x = stOrg(r); return !x || x.week == null ? '' : !x.gs.some(g => g.status === 'approved') ? 'Chưa ban hành' : x.missing ? `${x.missing} chủ đề` : 'Đã ban hành đủ' }
  const ns = need ? cur.byOrg.get(need.org) : undefined
  const gsOf = (r: R): GradeSt[] => r.slots.map((sl, k) => ({ grade: sl.grade, status: stOf(r.plans[k]) }))
  return <>
    {msg?.[1] && <p className="msg err">{msg[0]}</p>}
    <DataTable<R> key={String(kdi)} id={kdi ? 'ppct-org-kdi' : 'ppct-org-so'} className="ppw" rows={orgs} rowKey={r => r.o + '|' + r.y} noun="trường" onRow={r => { setYear(r.y); setOrg(r.o) }}
      tree={groupTable<R>(r => [r.y, r.prov], { sel: tsel, onSel: setTsel, label: 'Năm học › Tỉnh, thành phố', unit: 'trường', defOpen: schoolYear() }, { desc: true, label1: y => y.replace('-', '–'), sort2: k => k === NOPROV ? '~' : k })}
      empty={years.some(y => !all[y]) ? 'Đang tải…' : orgsAll.length ? 'Không có trường khớp bộ lọc.' : 'Chưa có trường nào được gán gói. Gán gói ở Chương trình giáo dục › Trường áp dụng.'}
      colFilter
      cols={[
        { key: 'name', label: 'Trường', fixed: true, w: '20%', text: r => r.name, cell: r => <button type="button" className="namelink" style={{ fontWeight: 600 }} onClick={() => { setYear(r.y); setOrg(r.o) }}>{r.name}{multiYear && <small className="sub" style={{ fontWeight: 400 }}> · {r.y.replace('-', '–')}</small>}</button> },
        // 22/12: Chưa ban hành ngay sau tên trường (trước đây phải kéo ngang mới thấy)
        // Chưa ban hành (chốt 04/12, thay cột các bước): chỉ hiện khối còn lại theo trạng thái; đủ thì "✓ Đủ"
        { key: 'rest', label: 'Chưa ban hành', w: kdi ? '18%' : '25%', text: r => summary(r),
          values: r => REST.filter(([st]) => r.n(st)).map(([st]) => ORG_STATUS[st][0]).concat(r.n('approved') === r.slots.length ? ['Đủ'] : [], newer(r).map(([st]) => `${ORG_STATUS[st][0]} bản mới`)),
          cell: r => r.n('approved') === r.slots.length ? <span className="dash-issues"><span className="pp-ok">✓ Đủ</span>{newPills(r)}</span>
            : !kdi ? r.slots.filter((_, k) => stOf(r.plans[k]) !== 'approved').map(x => 'K' + x.grade).join(', ')   // Sở / Phòng không đọc được bản nháp nên chỉ ghi khối
            : <span className="dash-issues">{REST.map(([st]) => { const gs = r.slots.filter((_, k) => stOf(r.plans[k]) === st)
              return gs.length ? <span key={st} className={'pp-pill ' + ORG_STATUS[st][1] + (st === 'none' ? ' pp-none' : '')}>{ORG_STATUS[st][0]}: {gs.map(x => 'K' + x.grade).join(', ')}</span> : null })}{newPills(r)}</span> },
        { key: 'pkg', label: 'Gói được gán', w: '9%', text: r => [...new Set(r.slots.map(s => fr.packages.find(p => p.id === s.package_id)?.name ?? '—'))].join(', '),
          cell: r => [...new Set(r.slots.map(s => fr.packages.find(p => p.id === s.package_id)?.name ?? '—'))].join(', ') },
        { key: 'grades', label: 'Khối', w: '8%', text: r => r.slots.map(s => s.grade).join(', '), cell: r => r.slots.map(s => s.grade).join(', ') },
        { key: 'ban', label: 'Ban hành', w: '12%', text: r => ppctText(gsOf(r)), cell: r => <PpctBar grades={gsOf(r)} unit="khối " /> },
        ...(!kdi ? [] : [{ key: 'pend', label: 'Chờ duyệt', num: true, w: '7%', text: (r: R) => String(stOrg(r)?.pendingDays ?? ''),
          cell: (r: R) => { const d = stOrg(r)?.pendingDays; return d == null ? <span className="sub">—</span> : <span className={'pill ' + (d > PENDING_DAYS ? 'warn' : '')}>{d} ngày</span> } },
        // Việc của KDI: bấm số xem chủ đề sắp dạy nào chưa ban hành học liệu (theo trạng thái, không theo số phần). Trường chưa ban hành khối nào thì chưa biết sắp dạy gì
        { key: 'miss', label: `Học liệu chưa ban hành (${SOON_WEEKS} tuần tới)`, w: '13%', text: (r: R) => missText(r),
          cell: (r: R) => { const t = missText(r), m = stOrg(r)?.missing
            return m ? <button type="button" className="pill warn linkpill" title="Xem chủ đề chưa ban hành học liệu" onClick={e => { e.stopPropagation(); setNeed({ org: r.o, view: 'missing' }) }}>{t} ›</button> : t === 'Đã ban hành đủ' ? <span className="pill good">Đã ban hành đủ</span> : <span className="sub">{t || '—'}</span> } }] as Col<R>[]),
        { key: 'prog', label: 'Tiến độ dạy', num: true, w: kdi ? '13%' : '26%', text: r => { const x = stOrg(r); return x?.total ? String(pct(x.taught, x.total)) : '' },
          cell: r => { const x = stOrg(r), bar = <Progress pct={x?.total ? pct(x.taught, x.total) : null} plan={x?.total ? pct(x.planned, x.total) : null} />
            return x?.issues.some(i => i.kind === 'slow') ? <button type="button" className="linkprog" aria-label="Xem tiến độ từng lớp" onClick={e => { e.stopPropagation(); setNeed({ org: r.o, view: 'slow' }) }}>{bar} ›</button> : bar } },
        { key: 'at', label: 'Cập nhật', off: true, w: '8%', text: r => r.last ? fmtDay(r.last) : '', cell: r => r.last ? fmtDay(r.last) : <span className="sub">—</span> },
      ]} />
    {need && ns && <NeedDrawer s={ns} view={need.view} year={schoolYear()} topics={cur.topics} admin={kdi} onClose={() => setNeed(null)} />}
  </>
}

/** Trường: thẳng vào danh sách khối của trường mình */
/** author (207): Tổ trưởng chuyên môn, hoặc quản trị đang Xem như: soạn, Gửi duyệt; không duyệt */
export function OrgPpctSchool({ orgId, author, go: goPage }: { orgId: string | null; author?: boolean; go?: (page: string) => void }) {
  const go = author ? undefined : goPage   // cổng Giáo viên không có màn Phân công, Đợt đào tạo
  const fr = useFrame()
  const [year, setYear] = useState(schoolYear())
  const [d, setD] = useState<Data>({ slots: [], skips: [], plans: [], names: new Map(), wait: true })
  const [open, setOpen] = useState<string | null>(null)
  const [canEdit, setCanEdit] = useState(false)
  const [approver, setApprover] = useState(false)
  const [err, setErr] = useState('')
  const reload = () => orgId ? loadData(year, orgId).then(r => { setD(r); setErr(r.error) }) : Promise.resolve()
  useBackClose(!!open, () => { setOpen(null); reload() })
  useEffect(() => { setOpen(null); reload() }, [year, orgId])
  useEffect(() => { if (orgId) { supabase.rpc('ppct_org_can', { p_org: orgId }).then(({ data }) => setCanEdit(!!data)); supabase.rpc('ppct_org_can_approve', { p_org: orgId }).then(({ data }) => setApprover(!!data && !author)) } }, [orgId, author])
  if (!orgId) return <p className="sub">Chọn trường để xem phân phối chương trình.</p>
  if (open) return <GradeDetail id={open} year={year} fr={fr} d={d} go={go} admin={false} approver={approver} canEdit={canEdit} onBack={() => { setOpen(null); reload() }} onCreated={nid => reload().then(() => setOpen(nid))} />
  return <>{err && <p className="msg err">{err}</p>}
    <SchoolView org={orgId} year={year} setYear={setYear} fr={fr} d={d} go={go} admin={false} approver={approver} canEdit={canEdit} onOpen={setOpen} reload={reload} /></>
}

function SchoolView({ org, year, setYear, fr, d, go, admin, approver, canEdit, onBack, backLabel, onOpen, reload }: {
  org: string; year: string; setYear?: (y: string) => void; fr: ReturnType<typeof useFrame>; d: Data; go?: (page: string) => void; admin: boolean; approver: boolean; canEdit: boolean
  onBack?: () => void; backLabel?: string; onOpen: (id: string) => void; reload: () => Promise<unknown>
}) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [rej, setRej] = useState<OrgPlan | null>(null)
  const [cal, setCal] = useState(false)
  const ready = !d.wait
  const slots = d.slots.filter(s => s.org_id === org)
  const rows = slots.map(s => {
    const plan = d.plans.find(p => slotKey(p) === slotKey(s))
    const topics = orgTopics(fr.topics, fr.items, s, d.skips, fr.tracks)
    return { s, plan, topics, pkg: fr.packages.find(p => p.id === s.package_id), past: '' }
  })
  // 225: nâng cấp gói giữa năm: bản theo gói trước (đã ban hành) vẫn xem được ở cuối bảng, không tính vào số khối, số tiết, tiến độ
  const pastRows: typeof rows = d.plans.filter(p => p.org_id === org && isLive(p) && !slots.some(s => slotKey(s) === slotKey(p))).map(p => ({
    s: { org_id: p.org_id, package_id: p.package_id, grade: p.grade, full_package: true, sp_id: '' }, plan: p, topics: [], pkg: fr.packages.find(x => x.id === p.package_id),
    past: slots.some(s => s.grade === p.grade && !isLive(d.plans.find(x => slotKey(x) === slotKey(s)))) ? 'Đang dạy' : 'Lịch sử' }))
  const n = (k: OrgStatus | 'none') => rows.filter(r => stOf(r.plan) === k).length
  const nNew = rows.filter(r => planNew(r.plan)).length
  const [counts, setCounts] = useState<Map<string, number>>(new Map())
  useEffect(() => {
    Promise.all(rows.filter(r => r.plan).map(r => supabase.rpc('ppct_org_teachers', { p_org: org, p_grade: r.s.grade, p_classes: r.plan!.class_ids ?? null }).then(({ data }) => [r.plan!.id, (data as number) ?? 0] as const)))
      .then(x => setCounts(new Map(x)))
  }, [d.plans, org])
  // Số tiết đã xếp trong từng bản phân phối (để cột Số tiết ghi "đã xếp/cả gói")
  // 183: tiến độ dạy từng khối (tiết đã dạy / tiết theo kế hoạch tới tuần này / cả năm)
  const [prog, setProg] = useState<Map<string, Prog>>(new Map())
  useEffect(() => { supabase.rpc('ph1_progress', { p_year: year }).then(({ data }) => setProg(new Map(((data ?? []) as Prog[]).map(x => [x.plan_id, x])))) }, [year, d.plans])
  const [used, setUsed] = useState<Map<string, number>>(new Map())
  const [usedTr, setUsedTr] = useState<Map<string, string[]>>(new Map())   // loại chương trình đã xếp trong từng bản
  // 215: lớp của trường trong năm học, cột Lớp áp dụng
  const [gc, setGc] = useState<GradeCls[]>([])
  useEffect(() => { loadOrgClasses(org, year).then(setGc) }, [org, year])
  const clsOf = (r: { s: OrgSlot; plan?: OrgPlan }) => { const all = gc.filter(c => c.grade === r.s.grade)
    const sel = r.plan?.class_ids ? all.filter(c => r.plan!.class_ids!.includes(c.id)) : all
    return { all, sel, t: clsText(r.plan?.class_ids ? sel.map(c => c.id) : null, all) } }
  // 227: giáo viên dạy khối này đã đạt chuẩn chưa; bấm nhãn mở danh sách giáo viên
  const ready227 = useTeacherReady(org, year)
  const [who, setWho] = useState<string | null>(null)
  const readyOf = (r: { s: OrgSlot; plan?: OrgPlan; topics: { track_code: string }[]; past: string }): GradeReady | null => {
    if (!ready227 || r.past) return null
    const classes = clsOf(r).sel, tr = (r.plan && usedTr.get(r.plan.id)) || [...new Set(r.topics.map(t => t.track_code))]
    return classes.length && tr.length ? gradeReady(ready227, classes, tr) : null }
  const allOf = (ts: { topic: { periods?: number | null } }[]) => ts.reduce((a, t) => a + Math.max(1, t.topic.periods || 1), 0)
  useEffect(() => {
    const ids = [...rows, ...pastRows].filter(r => r.plan).map(r => r.plan!.id)
    if (!ids.length) return setUsed(new Map())
    supabase.from('ppct_org_plan_items').select('plan_id, periods, track_code').in('plan_id', ids).then(({ data }) => {
      const m = new Map<string, number>(), tr = new Map<string, string[]>()
      for (const x of (data ?? []) as { plan_id: string; periods: number; track_code: string }[]) { m.set(x.plan_id, (m.get(x.plan_id) ?? 0) + (x.periods || 0))
        if (!tr.get(x.plan_id)?.includes(x.track_code)) tr.set(x.plan_id, [...(tr.get(x.plan_id) ?? []), x.track_code]) }
      setUsed(m); setUsedTr(tr)
    })
  }, [d.plans, org])

  async function review(p: OrgPlan, ok: boolean, note = '') {
    setBusy(true)
    const e = await orgRpc('ppct_org_review', { p_plan: p.id, p_ok: ok, p_note: note })
    setBusy(false)
    if (e) return setMsg([e, true])
    setRej(null); await reload()
    setMsg([ok ? `Đã duyệt và ban hành khối ${p.grade}. Giáo viên đã nhận thông báo.` : `Đã trả lại khối ${p.grade} để sửa.`, false])
  }
  const pkgNames = [...new Set(rows.map(r => r.pkg?.name).filter(Boolean))].join(', ')

  type R = typeof rows[number]
  const stat = slots.length ? <> · <b>{n('approved')}/{slots.length}</b> khối đã ban hành{n('pending') ? <> · <b>{n('pending')}</b> chờ duyệt</> : ''}{n('draft') + n('rejected') ? <> · <b>{n('draft') + n('rejected')}</b> đang soạn</> : ''}{nNew ? <> · <b>{nNew}</b> đang có phiên bản mới</> : ''}{n('none') ? <> · <b>{n('none')}</b> {ORG_STATUS.none[0].toLowerCase()}</> : ''}</> : null
  // Dòng Tổng cuối bảng khối (chốt 14/12): số khối, tổng tiết của gói, tổng tiết đã xếp, số khối đã ban hành
  const table = !ready ? <p className="sub pp-empty">Đang tải…</p> : !slots.length && !pastRows.length ? <p className="sub pp-empty">Trường chưa được gán gói STEM trong năm học {year}. Khi KDI gán gói, các khối sẽ hiện ở đây để tạo phân phối.</p>
    : <DataTable<R> id="ppct-org-school" className="ppw" report rows={[...rows, ...pastRows]} rowKey={r => slotKey(r.s)} noun="khối" simple noFoot
      onRow={r => { if (r.plan) onOpen(r.plan.id); else if (!r.past && canEdit && r.topics.length && !slotBlock(r.s)) onOpen(NEW + slotKey(r.s)) }}
      left={setYear && <YearSelect value={year} onChange={setYear} />}
      foot={rows.length > 1 ? (keys: string[]) => {
        const all = rows.reduce((a, r) => a + allOf(r.topics), 0)
        const done = rows.reduce((a, r) => a + (r.plan ? used.get(r.plan.id) ?? 0 : 0), 0)
        const cs = rows.map(clsOf)
        const cell: Record<string, ReactNode> = { g: <b>Tổng · {rows.length} khối</b>, per: <b>{all || '—'}</b>,
          cls: <b>{cs.reduce((a, c) => a + c.sel.length, 0)}/{cs.reduce((a, c) => a + c.all.length, 0)} lớp</b>,
          used: <b className={done >= all ? 'ppok' : 'ppwarn'}>{done}{all > done ? ' · còn ' + (all - done) : ''}</b>,
          st: <span className="sub">{n('approved')}/{rows.length} đã ban hành</span> }
        return <tfoot><tr className="tttot">{keys.map(k => <td key={k}>{cell[k] ?? null}</td>)}</tr></tfoot>
      } : undefined}
      cols={[
        { key: 'g', label: 'Khối', fixed: true, w: '10%', text: r => 'Khối ' + r.s.grade, cell: r => r.past ? <span style={{ whiteSpace: 'nowrap' }}>Khối {r.s.grade}</span> : <b style={{ whiteSpace: 'nowrap' }}>Khối {r.s.grade}</b> },
        // 22/12: Trạng thái ngay sau Khối
        { key: 'st', label: 'Trạng thái', w: '15%', text: r => r.past || (!r.plan && slotBlock(r.s) ? slotBlock(r.s) : ORG_STATUS[stOf(r.plan)][0] + (planNew(r.plan) ? ` · ${ORG_STATUS[planNew(r.plan)!][0]} bản mới` : '')), cell: ({ plan, s: sl, past }) => { const st = stOf(plan)
          if (past) return <span className={'pp-pill ' + (past === 'Đang dạy' ? 'info' : 'muted')} style={{ marginLeft: 0 }} title={past === 'Đang dạy' ? 'Giáo viên dạy theo bản này tới khi bản theo gói mới được ban hành' : undefined}>{past}</span>
          if (!plan && slotBlock(sl)) return <span className="pp-pill muted pp-none" title="Chưa tạo được phân phối">{slotBlock(sl)}</span>
          // Đã ban hành mà đang có phiên bản mới: bản đang dùng trước, bản đang làm sau
          const nw = planNew(plan)
          if (nw) return <><Pill s="approved">Đã ban hành v{plan!.live_version}</Pill> <Pill s={nw}>{nw === 'pending' && plan!.review_step === 'kdi' ? 'Chờ KDI duyệt' : ORG_STATUS[nw][0]} v{plan!.live_version! + 1}</Pill></>
          // Số giáo viên đã nhận thông báo: xem khi rê chuột, nhường chỗ cho cột Giáo viên đạt chuẩn (227)
          return <><span title={plan && counts.has(plan.id) && st === 'approved' ? `${counts.get(plan.id)} giáo viên đã nhận` : undefined}><Pill s={st}>{st === 'pending' && plan?.review_step === 'kdi' ? 'Chờ KDI duyệt' : ORG_STATUS[st][0]}{st === 'approved' && plan?.approved_at ? ' ' + fmtDay(plan.approved_at) : st === 'pending' && plan?.submitted_at ? ' · ' + fmtDay(plan.submitted_at) : ''}</Pill></span></> } },
        { key: 'pkg', label: 'Gói · chương trình trong gói', w: '24%', text: r => r.pkg?.name ?? '', cell: ({ pkg, topics, past }) => {
          if (past) return <>{pkg?.name ?? '—'} <span className="sub">· gói trước khi nâng cấp</span></>
          const tr = fr.tracks.filter(t => topics.some(x => x.track_code === t.code)).map(t => t.name).join(' · ')
          return <span className="pp-cutc" title={tr || undefined}>{pkg?.name ?? '—'} <span className="sub">· {tr || 'Gói không có chủ đề ở khối này'}</span></span> } },
        // 215: Lớp áp dụng: "Tất cả · N lớp" hoặc "x/y lớp · tên lớp"; chưa tạo phân phối thì "—"
        { key: 'cls', label: 'Lớp áp dụng', w: '14%', text: r => r.plan ? clsOf(r).t.short : '', cell: r => { if (!r.plan) return <span className="sub">—</span>
          const { t } = clsOf(r)
          return r.plan.class_ids ? <span title={t.names}><b>{t.short}</b> <span className="sub">· {t.names}</span></span>
            : <span title={t.names}>Tất cả <span className="sub">· {t.short.replace('Tất cả · ', '')}</span></span> } },
        // Tách 2 cột (chốt 11/12): Số tiết của gói · Số tiết đã xếp (xanh đủ, cam còn thiếu, — chưa tạo phân phối)
        { key: 'per', label: 'Số tiết của gói', w: '9%', text: r => String(allOf(r.topics) || ''), cell: ({ topics }) => allOf(topics) || '—' },
        { key: 'used', label: 'Số tiết đã xếp', w: '10%', cell: ({ topics, plan, past }) => {
          if (past && plan) return <span className="sub">{used.get(plan.id) ?? 0}</span>
          const all = allOf(topics); if (!plan || !all) return <span className="sub">—</span>
          const u = used.get(plan.id) ?? 0
          return u >= all ? <b className="ppok">{u} · đủ</b> : <b className="ppwarn">{u} · còn {all - u}</b> } },
        { key: 'gv', label: 'Giáo viên đạt chuẩn', w: '17%', info: READY_HOW, text: r => readyOf(r)?.text ?? '', cell: r => { const g = readyOf(r); if (!g) return <span className="sub">—</span>
          return <button type="button" className={'pp-pill linkpill ' + g.tone} style={{ marginLeft: 0 }} title="Xem giáo viên dạy khối này" onClick={e => { e.stopPropagation(); setWho(slotKey(r.s)) }}>{g.text} ›</button> } },
        { key: 'by', label: 'Người soạn', off: true, w: '9%', text: r => r.plan ? (r.plan.created_by_kdi ? 'KDI' : 'Trường') : '', cell: r => r.plan ? (r.plan.created_by_kdi ? 'KDI' : 'Trường') : <span className="sub">—</span> },
        { key: 'prog', label: 'Tiến độ dạy', w: '10%', text: r => { const x = r.plan && prog.get(r.plan.id); return x && x.total ? String(pct(x.taught, x.total)) : '' },
          cell: r => { const x = r.plan && prog.get(r.plan.id); return <Progress pct={x && x.total ? pct(x.taught, x.total) : null} plan={x && x.total ? pct(x.planned, x.total) : null} /> } },
      ]} />
  const sub = <>{pkgNames || 'Chưa được gán gói'} · Năm học {year}{stat}</>
  const calBtn = <button type="button" className="pp-calbtn" onClick={() => setCal(true)} title="Lịch năm học và ngày nghỉ của trường: tuần học, tuần nghỉ của phân phối lấy theo lịch này"><Icon n="calendar" size={15} /> Lịch năm học</button>
  // Lịch năm học của trường (ảnh y3a, y4a, y4b): tuần nghỉ của phân phối lấy từ đây
  if (cal) return <div className="pp pp-detail"><ElView back={`Phân phối · ${d.names.get(org) ?? 'trường'}`} onBack={() => { setCal(false); reload() }}
    title={<>Lịch năm học · {d.names.get(org) ?? '(trường)'}</>} sub={<>Năm học {year}</>}>
    <SchoolCalendar orgId={org} year={year} /></ElView></div>
  return <div className="pp pp-detail">
    {msg?.[1] && <p className="msg err">{msg[0]}</p>}
    {onBack ? <ElView back={backLabel ?? "Danh sách trường"} onBack={onBack} title={d.names.get(org) ?? '(trường)'} sub={sub} actions={calBtn}>{table}</ElView>
      : <><div className="pp-schoolbar"><p className="sub">{sub}</p>{calBtn}</div>{table}</>}
    {who && (() => { const r = rows.find(x => slotKey(x.s) === who), g = r && readyOf(r)
      return g && <Drawer closeOnOutside title={`Giáo viên dạy khối ${r!.s.grade}`} onClose={() => setWho(null)}><TeacherReady g={g} org={org} year={year} kdi={admin} go={go} /></Drawer> })()}
    {rej && <RejectForm plan={rej} busy={busy} onCancel={() => setRej(null)} onOk={note => review(rej, false, note)} />}
  </div>
}

function RejectForm({ plan, busy, onCancel, onOk }: { plan: OrgPlan; busy: boolean; onCancel: () => void; onOk: (note: string) => void }) {
  const [note, setNote] = useState('')
  return <Drawer title={`Trả lại khối ${plan.grade}`} closeOnOutside={false} onClose={onCancel}>
    <div className="pp-form">
      <FormActions><button type="button" className="primary" disabled={busy || !note.trim()} onClick={() => onOk(note.trim())}>Trả lại</button>
        <button type="button" onClick={onCancel}>Huỷ</button></FormActions>
      <p>Người gửi duyệt nhận thông báo kèm lý do, sửa rồi gửi duyệt lại.</p>
      <label className="field">Lý do trả lại *<textarea rows={4} value={note} onChange={e => setNote(e.target.value)} placeholder="VD: Chủ đề Nghiên cứu 1 cần học liền 5 tuần" /></label>
    </div>
  </Drawer>
}

/** 184: bản phân phối của khối ở năm học trước (ưu tiên cùng gói): phiên bản đang dùng, không có thì bản đang soạn */
async function loadPrev(org: string, grade: number, pkg: string, year: string) {
  const { data } = await supabase.from('ppct_org_plans').select('id, package_id, school_year, layout, live_version, version').eq('org_id', org).eq('grade', grade).order('school_year', { ascending: false })
  const ps = ((data ?? []) as { id: string; package_id: string; school_year: string; layout: unknown; live_version: number | null; version: number }[])
    .filter(p => p.school_year < year)
  const p = ps.find(x => x.package_id === pkg) ?? ps[0]
  if (!p) return null
  if (p.live_version != null) {
    const v = await supabase.from('ppct_org_versions').select('meta, items').eq('plan_id', p.id).eq('version', p.live_version).maybeSingle()
    const x = v.data as { meta: { layout?: unknown }; items: PlanItem[] } | null
    if (x) return { year: p.school_year, label: `v${p.live_version} đã ban hành`, layout: x.meta?.layout ?? p.layout, items: x.items ?? [] }
  }
  const i = await supabase.from('ppct_org_plan_items').select('seq, track_code, slot, topic_id, periods, week_from, week_to').eq('plan_id', p.id).order('seq')
  return { year: p.school_year, label: 'bản đang soạn', layout: p.layout, items: (i.data ?? []) as PlanItem[] }
}

type RedoT = { id: string; title: string }
type Redo = { stopped: RedoT[]; gone: RedoT[]; fresh: RedoT[]; newer: (RedoT & { from: number; to: number; pFrom: number; pTo: number })[] }
/** Thẻ "Cần xếp lại" sau khi chép phân phối năm trước (chốt 09/12/2026) */
function RedoCard({ r, weekOf, goWeek }: { r: Redo; weekOf: (id: string) => number | undefined; goWeek: (w: number) => void }) {
  const n = r.stopped.length + r.gone.length + r.fresh.length + r.newer.length
  const grp = (label: string, note: string, l: RedoT[], pill: (t: RedoT) => [string, string], tail?: (t: RedoT) => React.ReactNode) => l.length > 0 && <>
    <div className="pp-redo-g">{label} <i>· {note}</i></div>
    {l.map(t => <div key={t.id} className="pp-redo-t"><span className={'pp-pill ' + pill(t)[1]}>{pill(t)[0]}</span><span className="t" title={t.title}>{t.title}</span>{tail?.(t)}</div>)}
  </>
  return <section className={'panel pp-redo' + (n ? ' on' : '')}><div className="pp-chk-h"><h4>Cần xếp lại</h4>{n > 0 && <span className="pp-pill warn">{n}</span>}</div>
    {!n && <p className="sub">Không có chủ đề nào cần xếp lại: gói và chủ đề giữ như năm trước.</p>}
    {grp('Ngừng dùng', 'đã bỏ', r.stopped, () => ['Ngừng', 'bad'])}
    {grp('Không còn trong gói', 'đã bỏ', r.gone, () => ['Bỏ', 'muted'])}
    {grp('Chủ đề mới', 'thêm vào cuối', r.fresh, () => ['Mới', 'warn'], t => { const w = weekOf(t.id)
      return w != null && <button type="button" className="linkbtn" onClick={() => goWeek(w)}>Xem Tuần {w}</button> })}
    {grp('Có phiên bản mới', 'chỉ để biết', r.newer, t => ['PB ' + r.newer.find(v => v.id === t.id)!.to, 'info'], t => { const x = r.newer.find(v => v.id === t.id)!
      return <span className="sub" title={`Năm trước dạy v${x.from}`}>{x.pFrom !== x.pTo ? `${x.pFrom} → ${x.pTo} tiết` : `từ PB ${x.from}`}</span> })}
  </section>
}

/** Chi tiết khối: bố cục như màn gói, Lịch sử duyệt ở cột phải */
function GradeDetail({ id, year, fr, d, go, admin, approver, canEdit, onBack, onCreated }: {
  id: string; year: string; fr: ReturnType<typeof useFrame>; d: Data; go?: (page: string) => void; admin: boolean; approver: boolean; canEdit: boolean; onBack: () => void; onCreated: (id: string) => void
}) {
  const isNew = id.startsWith(NEW)
  const [plan, setPlan] = useState<OrgPlan | null>(null)
  const [lay, setLay] = useState<Layout>({ mode: 'parallel', tracks: {} })
  const [week1, setWeek1] = useState<Date | null>(null)
  const [offs, setOffs] = useState<OffDays>({})
  const [items, setItems] = useState<PlanItem[]>([])
  const [log, setLog] = useState<OrgLog[]>([])
  const [vers, setVers] = useState<OrgVersion[]>([])
  // 194–195: tên chủ đề đúng lúc phiên bản phân phối được ban hành (ảnh chụp lưu topic_version, topic_minor)
  const [hist, setHist] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    const ids = [...new Set(vers.flatMap(v => (v.items as (PlanItem & { topic_version?: number })[]).filter(i => i.topic_version != null).map(i => i.topic_id)))]
    if (!ids.length) { setHist(new Map()); return }
    supabase.from('program_topic_versions').select('topic_id, version, minor, meta').in('topic_id', ids).then(({ data }) =>
      setHist(new Map(((data ?? []) as { topic_id: string; version: number; minor: number; meta: { title?: string } }[])
        .filter(x => x.meta?.title).map(x => [`${x.topic_id}|${x.version}|${x.minor}`, x.meta.title!]))))
  }, [vers])
  const [sub, setSub] = useState<null | { k: 'view'; v: number } | { k: 'cmp'; a: number; b: number }>(null)
  const [teachers, setTeachers] = useState(0)
  const tRows = useTeacherReady(id.startsWith(NEW) ? id.slice(NEW.length).split('|')[0] : d.plans.find(p => p.id === id)?.org_id, year)
  const [gcls, setGcls] = useState<GradeCls[]>([])   // 215: lớp của khối trong năm học
  const [dirty, setDirty] = useState(false)
  const [editing, setEditing] = useState(false)
  // Mở ra luôn ở Lịch (nút Lịch đứng trước Danh sách)
  const [view, setView] = useState<'list' | 'cal'>('cal')
  const [q, setQ] = useState('')
  const [okOpen, setOkOpen] = useState(false)   // thẻ Kiểm tra: mục đạt gộp "✓ n mục đạt", bấm mới xổ (chốt 24/12)
  const [ckOpen, setCkOpen] = useState<number | null>(null)   // mục Kiểm tra đang mở lời giải thích
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [rej, setRej] = useState(false)
  // Trường chưa có lịch riêng thì curriculum_calendar tự lấy lịch chung của KDI; chỉ chặn khi cả hai đều chưa có năm học này
  const [noCal, setNoCal] = useState(false)
  // 200: thiết lập duyệt của trường (đang tắt thì Gửi duyệt thành Ban hành) và việc người đang xem làm được với bản chờ duyệt
  const [needReview, setNeedReview] = useState(true)
  const [mode, setMode] = useState<'publish' | 'forward' | null>(null)
  useEffect(() => { if (plan?.org_id) supabase.rpc('ppct_review_get', { p_org: plan.org_id }).then(({ data }) => setNeedReview((data as { effective?: { enabled: boolean } } | null)?.effective?.enabled ?? true)) }, [plan?.org_id])
  useEffect(() => { if (isNew || plan?.status !== 'pending' || !approver) { setMode(null); return }
    supabase.rpc('ppct_org_review_mode', { p_plan: plan.id }).then(({ data }) => setMode((data as 'publish' | 'forward' | null) ?? null)) }, [plan?.id, plan?.status, plan?.review_step, approver])
  // 184: bản phân phối năm học trước của cùng khối (phiên bản đang dùng, hoặc bản đang soạn) để "Lấy từ năm trước"
  const [prevSrc, setPrevSrc] = useState<{ year: string; label: string; layout: unknown; items: PlanItem[] } | null>(null)
  // Sau khi chép từ năm trước: chủ đề cần trường xếp lại (thẻ "Cần xếp lại" ở cột phải)
  const [redo, setRedo] = useState<Redo | null>(null)
  useLeaveGuard(dirty)   // rời trang khi chưa lưu thì hỏi
  const goBack = () => { if (mayLeave()) onBack() }
  useEscBack(goBack, !sub && !rej)
  const [me, setMe] = useState('')
  useEffect(() => { supabase.auth.getSession().then(({ data }) => setMe(data.session?.user.id ?? '')) }, [])
  const [start0, setStart0] = useState(1)   // bản mới: tuần bắt đầu theo ngày áp dụng của gói

  async function load() {
    if (isNew) {
      const s = d.slots.find(x => slotKey(x) === id.slice(NEW.length))
      if (!s) return setMsg(['Không tìm thấy khối được gán gói.', true])
      const c0 = await orgCalendar(s.org_id, year); setNoCal(!c0)
      const cal = c0 ?? { weeks_hk1: 18, weeks_hk2: 17, rest_weeks: [] }
      // Gói áp dụng giữa năm (gán mới hoặc nâng cấp): xếp từ tuần gói bắt đầu, không xếp vào các tuần đã qua
      const w1 = await orgWeek1(s.org_id, year), from = [s.activated_on, s.starts_on].filter(Boolean).sort().pop()
      const w = w1 && from ? Math.floor((new Date(from + 'T00:00:00').getTime() - w1.getTime()) / (7 * 864e5)) + 1 : 1
      setStart0(w > 1 && w <= cal.weeks_hk1 + cal.weeks_hk2 ? w : 1)
      const pkg = fr.packages.find(x => x.id === s.package_id)
      setPlan({ id: '', org_id: s.org_id, package_id: s.package_id, grade: s.grade, school_year: year, status: 'draft', name: `${pkg?.name ?? 'Gói'} K${s.grade}`,
        ...cal, periods_per_week: 1, note: '', submitted_at: null, reviewed_at: null, approved_at: null, created_by_kdi: admin, created_at: '', updated_at: '' })
      setLay({ mode: 'parallel', tracks: {} }); setItems([]); setLog([]); setDirty(false); setEditing(true); setNeedAll(true); setRedo(null)
      loadPrev(s.org_id, s.grade, s.package_id, year).then(setPrevSrc)
      return
    }
    supabase.from('ppct_org_versions').select('version, meta, items, approved_at, approved_by_name, made_by_name').eq('plan_id', id).order('version', { ascending: false })
      .then(({ data }) => setVers((data ?? []) as OrgVersion[]))
    const [p, i, l] = await Promise.all([
      supabase.from('ppct_org_plans').select('*').eq('id', id).single(),
      supabase.from('ppct_org_plan_items').select('seq, track_code, slot, topic_id, periods, week_from, week_to').eq('plan_id', id).order('seq'),
      supabase.from('ppct_org_plan_log').select('*').eq('plan_id', id).order('at', { ascending: false }),
    ])
    if (p.error) setMsg([orgErr(p.error.message), true])
    const pl = p.data as OrgPlan | null
    const its = (i.data ?? []) as PlanItem[]
    setPlan(pl); setItems(its); setLog((l.data ?? []) as OrgLog[]); setDirty(false)
    setLay(readLayout(pl?.layout)); setEditing(false)
  }
  useEffect(() => { load() }, [id, d.slots.length, fr.packages.length])
  const orgOf = plan?.org_id ?? ''
  useEffect(() => { if (orgOf) { orgWeek1(orgOf, year).then(setWeek1); orgOffDays(orgOf, year).then(setOffs) } }, [orgOf, year])
  const gradeOf = plan?.grade
  // Số giáo viên nhận thông báo: được phân công ở lớp áp dụng (225)
  const clsKey = plan?.class_ids?.join(',') ?? ''
  useEffect(() => { if (orgOf && gradeOf != null) supabase.rpc('ppct_org_teachers', { p_org: orgOf, p_grade: gradeOf, p_classes: clsKey ? clsKey.split(',') : null }).then(({ data }) => setTeachers((data as number) ?? 0)) }, [orgOf, gradeOf, clsKey])
  useEffect(() => { if (orgOf && gradeOf != null) loadOrgClasses(orgOf, year).then(l => setGcls(l.filter(c => c.grade === gradeOf))) }, [orgOf, gradeOf, year])
  // Ngày nghỉ cụ thể (thứ Hai–Sáu) của từng tuần có ngày nghỉ lẻ, lấy từ ngày nghỉ hiệu lực của trường
  const hol = useHolidays(orgOf || null)
  const offDays = useMemo(() => {
    if (!week1) return offs
    return Object.fromEntries(Object.entries(offs).map(([w, o]) => {
      const dates = Array.from({ length: 5 }, (_, k) => new Date(week1.getTime() + ((+w - 1) * 7 + k) * 864e5)).filter(d => hol.holOn(dayKey(d)).length > 0)
      return [w, { ...o, dates: dates.length ? dates : undefined }]
    }))
  }, [offs, week1, hol])

  const slot = plan ? d.slots.find(s => slotKey(s) === slotKey(plan)) : undefined
  const topics = useMemo(() => slot ? orgTopics(fr.topics, fr.items, slot, d.skips, fr.tracks) : [], [slot, fr, d.skips])
  const topicById = useMemo(() => new Map(fr.topics.map(t => [t.id, t])), [fr.topics])
  // Bản mới: tick sẵn mọi nội dung trường mua trong gói, trường bỏ tick phần không dạy
  const pickAll = useRef<(() => void) | null>(null)
  const [needAll, setNeedAll] = useState(false)
  useEffect(() => { if (needAll && topics.length && plan && pickAll.current) { setNeedAll(false); pickAll.current() } }, [needAll, topics, plan])
  if (!plan) return <div className="pp"><button type="button" className="linkbtn" onClick={onBack}>‹ Quay lại</button>{!msg && <p className="sub">Đang tải…</p>}{msg && <p className="msg err">{msg[0]}</p>}</div>

  const st = plan.status
  // 225: bản theo gói trước khi nâng cấp: chỉ xem (lịch sử)
  const past = !isNew && !slot
  const mayEdit = canEdit && st !== 'pending' && !past
  const edit = mayEdit && editing
  // Tuần do KDI xếp (week_mode 'kdi'): chỉ KDI (admin) chỉnh tuần, trường chỉ chọn nội dung
  const locked = new Set(admin ? [] : fr.tracks.filter(t => weekModeOf(t) === 'kdi').map(t => t.code))
  const sorted = [...items].sort((a, b) => a.seq - b.seq)
  const usedCodes = (l: PlanItem[]) => [...new Set(l.map(i => i.track_code))]
  // Bản cũ xếp nối tiếp (trước 01/12): xem như mỗi loại một hàng; sửa thì chuyển sang cách xếp mới
  const toPar = (l: Layout): Layout => l.mode === 'parallel' ? l
    : { mode: 'parallel', tracks: Object.fromEntries(usedCodes(items).map(c => [c, { ppw: Math.max(1, Math.min(5, plan!.periods_per_week)), ppt: 0, start: 1 }])) }
  const vlay = toPar(lay)
  // Trường chọn một phần nội dung của gói: kiểm tra các chủ đề đã chọn thuộc gói, không đòi đủ cả gói
  const extra = items.filter(i => !topics.some(t => t.slot === i.slot && t.topic.id === i.topic_id)).length
  const restSet = new Set(plan.rest_weeks.map(r => r.week))
  // Thứ tự chỉ xét trong từng loại
  const lanesOf = usedCodes(sorted).map(c => sorted.filter(i => i.track_code === c))
  const backward = lanesOf.reduce((a, l) => a + l.filter((x, k) => k > 0 && x.week_from < l[k - 1].week_to).length, 0)
  const onRest = items.filter(i => restSet.has(i.week_from) || restSet.has(i.week_to)).length
  const lastWeek = items.reduce((a, i) => Math.max(a, i.week_to), 0)
  // 215: lớp áp dụng (null = tất cả lớp của khối); bỏ lớp không còn trong khối
  const selCls = plan?.class_ids ? (gcls.length ? plan.class_ids.filter(x => gcls.some(c => c.id === x)) : plan.class_ids) : null
  const offCls = selCls ? gcls.filter(c => !selCls.includes(c.id)) : []
  // Tiết từng tuần của mọi loại (đã tính tuần nghỉ, tiết/tuần từng loại)
  const loadByLane = lanesOf.map(l => ({ code: l[0].track_code, load: weekLoad(l, laneOf(vlay, l[0].track_code).ppw, restSet, capOf(vlay, l[0].track_code, plan, items)).load }))
  const weekSum = new Map<number, number>()
  for (const L of loadByLane) L.load.forEach((n, w) => weekSum.set(w, (weekSum.get(w) ?? 0) + n))
  const peak = Math.max(0, ...weekSum.values())
  const peakWeek = [...weekSum].find(([, n]) => n === peak)?.[0]
  const total = items.reduce((a, i) => a + i.periods, 0)
  const W0 = totalWeeks(plan)
  // Tổng theo học kỳ: tuần học (trừ tuần nghỉ), chủ đề (theo tuần bắt đầu), tiết (theo tiết thực dạy từng tuần)
  const hkSum = (a: number, b: number) => ({
    weeks: Math.max(0, b - a + 1) - plan.rest_weeks.filter(r => r.week >= a && r.week <= b).length,
    topics: items.filter(i => i.week_from >= a && i.week_from <= b).length,
    periods: [...weekSum].filter(([w]) => w >= a && w <= b).reduce((x, [, n]) => x + n, 0) })
  const hk1 = hkSum(1, plan.weeks_hk1), hk2 = hkSum(plan.weeks_hk1 + 1, Math.max(W0, lastWeek))
  type Chk = { lv: 'ok' | 'er' | 'wn'; label: string; val?: string; note?: string; week?: number }
  const nm = (l: PlanItem[]) => l.slice(0, 3).map(i => topicById.get(i.topic_id)?.title ?? '(chủ đề đã xoá)').join(', ') + (l.length > 3 ? ` và ${l.length - 3} chủ đề khác` : '')
  const backL = lanesOf.flatMap(l => l.filter((x, k) => k > 0 && x.week_from < l[k - 1].week_to))
  const restL = items.filter(i => restSet.has(i.week_from) || restSet.has(i.week_to))
  const overL = items.filter(i => i.week_to > W0)
  // Tuần trống giữa học kỳ: một loại không có tiết ở tuần học nằm giữa chủ đề đầu và cuối của loại đó
  const gaps = loadByLane.flatMap(L => { const ws = [...L.load.keys()]; if (!ws.length) return []
    const a = Math.min(...ws), b = Math.max(...ws), out: number[] = []
    const cap = capOf(vlay, L.code, plan, items)
    for (let w = a; w <= b; w++) if (!restSet.has(w) && !L.load.get(w) && (cap ? cap(w) : 1) > 0) out.push(w)
    return out.length ? [{ code: L.code, ws: out }] : [] })
  const trName = (c: string) => fr.tracks.find(t => t.code === c)?.name ?? c
  const span = (ws: number[]) => ws.length > 1 ? `Tuần ${ws[0]}–${ws[ws.length - 1]}` : `Tuần ${ws[0]}`
  const chosen = new Set(items.map(itemKey))
  // Chưa có lịch năm học; chủ đề đã xếp chưa ban hành học liệu (theo trạng thái chủ đề, không theo số phần): chỉ cảnh báo
  function readyChecks(): Chk[] {
    const out: Chk[] = []
    if (isNew && noCal) out.push({ lv: 'er', label: 'Chưa có lịch năm học', val: year, note: 'Cả trường và lịch chung KDI đều chưa có năm học này. Thiết lập ở Quản trị › Năm học & học kỳ rồi mới tạo phân phối.' })
    const first = new Map<string, number>(); items.forEach(i => first.set(i.topic_id, Math.min(first.get(i.topic_id) ?? 1e9, i.week_from)))
    const ids = [...first.keys()].sort((a, b) => first.get(a)! - first.get(b)!)
    const noDoc = ids.filter(id => topicById.get(id) && !topicById.get(id)!.released)
    const names = (l: string[]) => l.slice(0, 3).map(id => topicById.get(id)?.title ?? '').join(', ') + (l.length > 3 ? ` và ${l.length - 3} chủ đề khác` : '')
    if (noDoc.length) out.push({ lv: 'wn', label: 'Chủ đề chưa ban hành học liệu', val: `${noDoc.length} chủ đề`, note: `Sớm nhất tuần ${first.get(noDoc[0])}: ${names(noDoc)}. KDI đang soạn; học liệu có khi KDI ban hành.`, week: first.get(noDoc[0]) })
    return out
  }
  // Thiết lập của loại chương trình (182): học đủ, tối thiểu mỗi học phần, tối thiểu cả năm
  function ruleChecks(): Chk[] {
    const out: Chk[] = []
    for (const t of fr.tracks) {
      const ls = topics.filter(x => x.track_code === t.code); if (!ls.length) continue
      const on = ls.filter(x => chosen.has(itemKey({ slot: x.slot, topic_id: x.topic.id })))
      const mode = pickModeOf(t)
      if (mode === 'all' && on.length < ls.length) out.push({ lv: 'er', label: `${t.name}: phải học đủ`, val: `${on.length}/${ls.length}`, note: edit ? 'Tick lại các chủ đề còn thiếu.' : 'Bấm ✎ để tick đủ.' })
      if (mode === 'topic' && t.use_modules !== false && t.min_per_module) {
        const low = [...new Set(ls.map(x => x.slot))].filter(sl => { const a = ls.filter(x => x.slot === sl), n = a.filter(x => on.includes(x)).length; return n > 0 && n < Math.min(t.min_per_module!, a.length) })
        if (low.length) out.push({ lv: 'er', label: `${t.name}: thiếu chủ đề trong học phần`, val: `${low.length} học phần`, note: `Mỗi học phần đã chọn cần ít nhất ${t.min_per_module} chủ đề (HP${low.join(', HP')}).` })
      }
      if (mode !== 'all' && t.min_total && on.length < Math.min(t.min_total, ls.length)) out.push({ lv: 'er', label: `${t.name}: chưa đủ số chủ đề`, val: `${on.length}/${t.min_total}`, note: `Cả năm cần ít nhất ${t.min_total} chủ đề.` })
    }
    return out
  }
  const clsChk: Chk = !gcls.length ? { lv: 'wn', label: 'Khối chưa có lớp trong năm học', val: '0 lớp', note: 'Thêm lớp ở Lớp học để giáo viên ghi nhận đã dạy.' }
    : selCls && !selCls.length ? { lv: 'er', label: 'Chưa chọn lớp áp dụng', val: `0/${gcls.length}`, note: edit ? 'Chọn ít nhất một lớp.' : 'Bấm ✎ để chọn lớp.' }
    : { lv: 'ok', label: 'Lớp áp dụng', val: clsText(selCls, gcls).short, note: offCls.length ? 'Không học STEM: ' + offCls.map(c => c.name).join(', ') : undefined }
  // Chủ đề xếp vào tuần đã qua (bản chưa ban hành lần nào) sẽ tính là trễ kế hoạch ngay khi ban hành; một chủ đề có ở nhiều học phần thì dạy lặp
  function planChecks(): Chk[] {
    const out: Chk[] = []
    const now = week1 && plan!.school_year === schoolYear() ? Math.floor((Date.now() - week1.getTime()) / (7 * 864e5)) + 1 : 0
    const gone = plan!.live_version == null ? sorted.filter(i => i.week_to < now) : []
    if (gone.length) out.push({ lv: 'wn', label: 'Xếp vào tuần đã qua', val: `${gone.length} chủ đề`, note: `Hiện là Tuần ${now}. Ban hành thì các chủ đề này tính là trễ kế hoạch tới khi giáo viên ghi nhận đã dạy. Nếu chưa dạy, đổi ô Bắt đầu của loại chương trình.`, week: gone[0].week_from })
    const twice = sorted.filter((i, k) => sorted.findIndex(x => x.topic_id === i.topic_id) < k)
    if (twice.length) out.push({ lv: 'wn', label: 'Chủ đề xếp 2 lần', val: `${twice.length} chủ đề`, note: `${nm(twice)} có ở nhiều học phần nên dạy lặp lại. Bỏ tick một lần nếu không cần.`, week: twice[0].week_from })
    return out
  }
  // 227: giáo viên của các lớp áp dụng, theo loại chương trình đã xếp
  const tReady = !past && tRows && gcls.length && items.length ? gradeReady(tRows, gcls.filter(c => !selCls || selCls.includes(c.id)), usedCodes(items)) : null
  const checks: Chk[] = items.length === 0 ? [{ lv: 'er', label: 'Chưa chọn chủ đề nào', val: '0' }, clsChk] : [
    clsChk,
    extra ? { lv: 'er', label: `${extra} chủ đề không còn trong gói`, val: `${items.length - extra}/${items.length}`, note: nm(items.filter(i => !topics.some(t => t.slot === i.slot && t.topic.id === i.topic_id))) + (edit ? '. Bỏ tick các chủ đề này.' : '. Bấm ✎ để bỏ.') }
      : { lv: 'ok', label: isNew ? 'Đã chọn ít nhất 1 mục' : 'Chủ đề đã chọn thuộc gói', val: `${items.length}/${items.length}` },
    backL.length ? { lv: 'er', label: 'Trùng tuần', val: `Tuần ${backL[0].week_from}`, note: `${nm(backL)} bắt đầu trước khi chủ đề trước cùng loại kết thúc.`, week: backL[0].week_from }
      : { lv: 'ok', label: 'Không trùng tuần' },
    restL.length ? { lv: 'er', label: 'Xếp vào tuần nghỉ', val: `${restL.length} chủ đề`, note: `${nm(restL)} rơi vào tuần nghỉ.`, week: restSet.has(restL[0].week_from) ? restL[0].week_from : restL[0].week_to }
      : { lv: 'ok', label: 'Không xếp vào tuần nghỉ' },
    overL.length ? { lv: 'er', label: 'Vượt số tuần học', val: `${lastWeek}/${W0}`, note: `${nm(overL)} kết thúc sau Tuần ${W0}. Bỏ bớt chủ đề, tăng tiết/tuần hoặc bắt đầu sớm hơn.`, week: overL[0].week_to }
      : { lv: 'ok', label: 'Không vượt số tuần học', val: `${lastWeek}/${W0}` },
    { lv: 'ok', label: 'Tuần nhiều nhất', val: `${peak} tiết`, week: peakWeek },
    ...gaps.map((g): Chk => ({ lv: 'wn', label: 'Tuần trống giữa học kỳ', val: `${g.ws.length} tuần`, note: `${trName(g.code)} chưa có chủ đề ở ${g.ws.length > 3 ? span(g.ws) : g.ws.map(w => 'Tuần ' + w).join(', ')}.`, week: g.ws[0] })),
    ...(() => { const ws = [...new Set(usedCodes(items).flatMap(c => Object.keys(laneOf(vlay, c).wk ?? {}).map(Number)))].sort((a, b) => a - b)
      const no = ws.filter(w => !vlay.wkNote?.[w])
      return no.length ? [{ lv: 'wn', label: 'Tuần giảm tiết chưa ghi lý do', val: no.length > 1 ? `${no.length} tuần` : `Tuần ${no[0]}`, note: no.length > 1 ? no.map(w => 'Tuần ' + w).join(', ') + '.' : undefined, week: no[0] } as Chk] : [] })(),
    ...planChecks(),
    ...ruleChecks(),
    ...readyChecks(),
    ...(tReady?.lack ? [{ lv: 'wn', label: 'Giáo viên chưa đạt chuẩn', val: `${tReady.lack} GV`, note: tReady.teachers.filter(t => needTrain(t.state)).map(t => t.name).join(', ') + '. Vẫn ban hành được.' } as Chk] : []),
    ...(hk1.periods && hk2.periods && Math.max(hk1.periods, hk2.periods) >= 2 * Math.min(hk1.periods, hk2.periods)
      ? [{ lv: 'wn', label: 'Lệch học kỳ', val: `HK1 ${hk1.periods} · HK2 ${hk2.periods}`, note: `${hk1.periods > hk2.periods ? 'HK1' : 'HK2'} nhiều gấp đôi ${hk1.periods > hk2.periods ? 'HK2' : 'HK1'} trở lên.` } as Chk] : []),
  ]
  const nErr = checks.filter(c => c.lv === 'er').length, nWarn = checks.filter(c => c.lv === 'wn').length, nOk = checks.length - nErr - nWarn
  const valid = nErr === 0
  const goWeek = (w: number) => { setView('list'); setQ('')
    setTimeout(() => { const tr = document.querySelector<HTMLElement>(`.pp-wtbox tr[data-wk="${w}"]`); if (!tr) return
      tr.scrollIntoView({ block: 'center', behavior: 'smooth' }); tr.classList.add('pp-flash'); setTimeout(() => tr.classList.remove('pp-flash'), 1600) }, 50) }
  const W = W0
  const restOf = new Map(plan.rest_weeks.map(r => [r.week, r.label]))
  const usedTracks = fr.tracks.filter(t => items.some(i => i.track_code === t.code))
  const title = (i: PlanItem) => topicById.get(i.topic_id)?.title ?? '(chủ đề đã xoá)'
  /** Xem lại phiên bản phân phối cũ: tên chủ đề theo phiên bản chủ đề lúc ban hành, không có thì tên hiện tại */
  const histTitle = (i: PlanItem) => { const x = i as PlanItem & { topic_version?: number; topic_minor?: number }
    return (x.topic_version != null && hist.get(`${x.topic_id}|${x.topic_version}|${x.topic_minor ?? 0}`)) || title(i) }
  // 179: phiên bản. live = phiên bản giáo viên đang dạy; drafting = đang soạn phiên bản mới sau bản đã ban hành
  const live = plan.live_version ?? null
  const ver = plan.version ?? 1
  const drafting = live != null && ver > live
  const liveV = vers.find(v => v.version === live)
  const curSrc: VerSrc = { v: ver, label: `v${ver}${drafting || live == null ? ' · đang soạn' : ''}`, meta: plan, items }
  const verList: VerSrc[] = [...(drafting || live == null ? [curSrc] : []), ...vers.map(verOf)]
  /** Xếp lại toàn bộ từ các chủ đề đã chọn (số tiết theo gói), giữ tuần trống đã dời */
  function re(o: { p?: OrgPlan; l?: Layout; sel?: Set<string>; gaps?: Map<string, number> }) {
    const p0 = o.p ?? plan!, sel = o.sel ?? chosen
    const conv = (o.l ?? lay).mode !== 'parallel'
    const l = toPar(o.l ?? lay)
    const list = arrange(byOrder(topics.filter(t => sel.has(itemKey({ slot: t.slot, topic_id: t.topic.id }))), l), p0, l, fr.tracks, o.gaps ?? (conv ? new Map() : readGaps(items, plan!, l)))
    setPlan({ ...p0, periods_per_week: Math.max(1, Math.min(20, laneTotal(l, usedCodes(list)))) }); setLay(l); change(list)
  }
  /** Cách xếp mặc định của bản mới: bắt đầu từ tuần gói áp dụng; loại nào nhiều tiết hơn số tuần còn lại thì tăng tiết/tuần (tối đa 5) cho vừa năm */
  function freshLay(): Layout {
    const left = Math.max(1, teachWeeks(plan!).filter(w => w >= start0).length)
    return { mode: 'parallel', tracks: Object.fromEntries([...new Set(topics.map(t => t.track_code))].map(c => {
      const per = topics.filter(t => t.track_code === c).reduce((a, t) => a + Math.max(1, t.topic.periods || 1), 0)
      return [c, { ppw: Math.max(1, Math.min(5, Math.ceil(per / left))), ppt: 0, start: start0 }] })) }
  }
  const fresh = () => { re({ sel: new Set(topics.map(t => itemKey({ slot: t.slot, topic_id: t.topic.id }))), l: freshLay(), gaps: new Map() }); setDirty(false) }
  pickAll.current = fresh   // xếp sẵn, người dùng chưa sửa gì nên chưa tính là thay đổi
  // Loại học đủ (pick_mode 'all'): không bỏ tick được
  const mustKeep = new Set(topics.filter(t => pickModeOf(fr.tracks.find(x => x.code === t.track_code)) === 'all').map(t => itemKey({ slot: t.slot, topic_id: t.topic.id })))
  function pick(keys: string[], on: boolean) { const sel = new Set(chosen); keys.forEach(k => on ? sel.add(k) : !mustKeep.has(k) && sel.delete(k)); re({ sel }) }
  /** Đổi thứ tự chủ đề của một loại (kéo ⠿); null = về thứ tự KDI. Bỏ các tuần trống đã dời của loại đó */
  function setOrder(code: string, keys: string[] | null) {
    const order = { ...(vlay.order ?? {}) }; if (keys) order[code] = keys; else delete order[code]
    const g = readGaps(items, plan!, vlay); items.filter(i => i.track_code === code).forEach(i => g.delete(itemKey(i)))
    re({ l: { ...vlay, order }, gaps: g })
  }
  /** Đổi tiết/tuần hoặc Bắt đầu: đổi tiết/tuần thì bỏ các tuần trống đã dời của loại đó */
  function setLayout(l: Layout) {
    // Loại có tuần do KDI xếp: giữ nguyên tiết/tuần, lặp, bắt đầu
    if (locked.size) l = { ...l, tracks: Object.fromEntries(Object.entries(l.tracks).map(([c, v]) => [c, locked.has(c) ? laneOf(vlay, c) : v])) }
    const g = readGaps(items, plan!, vlay)
    for (const c of Object.keys(l.tracks)) if (laneOf(l, c).ppw !== laneOf(vlay, c).ppw || !!laneOf(l, c).alt !== !!laneOf(vlay, c).alt) items.filter(i => i.track_code === c).forEach(i => g.delete(itemKey(i)))
    re({ l, gaps: g })
  }
  /** Chỉnh số tiết riêng của tuần w (tuần có ngày nghỉ); caps null = đặt lại mặc định.
   *  drop = false: tiết thiếu dồn sang tuần sau, các chủ đề sau tự lùi. drop = true: chủ đề của tuần đó bỏ luôn số tiết thiếu, lịch sau giữ nguyên. */
  function setWeek(w: number, caps: Record<string, number> | null, note: string, drop = false) {
    const tracks = { ...vlay.tracks }
    const dw: Record<string, number> = {}
    for (const c of usedCodes(items)) {
      if (locked.has(c)) continue
      const cfg = laneOf(vlay, c); const wk = { ...(cfg.wk ?? {}) }
      const def = defAt(vlay, c, plan!, laneBase(vlay, c, plan!, items), w)
      const v = caps?.[c]
      if (v == null || v >= def) delete wk[w]; else wk[w] = Math.max(0, v)
      tracks[c] = { ...cfg, wk }
      if (drop && v != null && v < def) {
        // Bỏ tiết của các chủ đề đang học tuần w (mỗi chủ đề giữ ít nhất 1 tiết)
        let left = def - v
        const lane = sorted.filter(i => i.track_code === c)
        const at = weekLoad(lane, cfg.ppw, restSet, capOf({ ...vlay, drop: { ...vlay.drop, [w]: {} } }, c, plan!, items)).at
        for (const i of [...lane].reverse()) {
          const here = (at.get(itemKey(i)) ?? []).find(p => p.w === w)
          const had = vlay.drop?.[w]?.[itemKey(i)] ?? 0
          const take = here ? Math.min(left, here.n + had, i.periods + had - 1) : 0
          if (take > 0) { dw[itemKey(i)] = take; left -= take }
          if (left <= 0) break
        }
      }
    }
    const wkNote = { ...(vlay.wkNote ?? {}) }
    const cut = Object.values(tracks).some(t => t.wk?.[w] != null)
    if (cut && note) wkNote[w] = note; else delete wkNote[w]
    const dropAll = { ...(vlay.drop ?? {}) }; delete dropAll[w]
    if (Object.keys(dw).length) dropAll[w] = dw
    re({ l: { ...vlay, tracks, wkNote, drop: dropAll }, gaps: readGaps(items, plan!, vlay) })
  }
  /** Dời khối bôi đen (tuần a–b của một loại) d tuần: chỉ các bài trong khối dời, bài sau giữ tuần nếu còn chỗ, chồng thì tự lùi */
  function moveBlock(code: string, a: number, b: number, d: number) {
    if (locked.has(code)) return setMsg([`Tuần của ${fr.tracks.find(t => t.code === code)?.name ?? code} do KDI xếp, trường không dời được.`, true])
    const lane = sorted.filter(i => i.track_code === code)
    const at = weekLoad(lane, laneOf(vlay, code).ppw, restSet, capOf(vlay, code, plan!, items)).at
    const idx = lane.map((i, k) => ({ i, k })).filter(x => (at.get(itemKey(x.i)) ?? []).some(p => p.w >= a && p.w <= b)).map(x => x.k)
    if (!idx.length) return
    const f = Math.min(...idx), e = Math.max(...idx)
    const dt = teachIdx(plan!, a + d) - teachIdx(plan!, a)
    if (!dt) return
    const g = readGaps(items, plan!, vlay)
    const key = (k: number) => itemKey(lane[k])
    let l2 = vlay
    if (f === 0) {
      const ni = teachIdx(plan!, lane[0].week_from) + dt
      if (ni < 0) return setMsg(['Không dời được trước tuần học đầu tiên.', true])
      const nw = teachWeeks(plan!)[ni] ?? lane[0].week_from + d
      l2 = { ...vlay, tracks: { ...vlay.tracks, [code]: { ...laneOf(vlay, code), start: nw, after: '' } } }
    } else {
      const ng = (g.get(key(f)) ?? 0) + dt
      if (ng < 0) return setMsg(['Không dời được chồng lên bài đứng trước trong cùng loại chương trình.', true])
      g.set(key(f), ng)
    }
    if (e + 1 < lane.length) g.set(key(e + 1), Math.max(0, (g.get(key(e + 1)) ?? 0) - dt))
    re({ l: l2, gaps: g })
  }
  const change = (list: PlanItem[]) => { setItems(list); setDirty(true); setMsg(null) }
  // Chọn nội dung ngay trên Lịch / Danh sách: mỗi loại trường mua trong gói là một dòng / cột
  const pickCtx: PickCtx | undefined = topics.length ? { topics, modules: fr.modules, chosen, onPick: pick, onLay: setLayout, order: vlay.order, onOrder: setOrder, locked } : undefined
  const showViews = items.length > 0 || (!!pickCtx && edit)
  // Tiết/tuần theo lịch đã xếp (không cộng tiết/tuần cài đặt của các loại, dễ hiểu lầm là tuần nào cũng học đủ):
  // khoảng tiết thực của các tuần có học; ⓘ ghi từng loại học mấy tiết, từ tuần nào tới tuần nào, tuần nào nhiều nhất
  const span2 = (ws: number[]) => { const r: [number, number][] = []; ws.forEach(w => { const l = r[r.length - 1]; if (l && w === l[1] + 1) l[1] = w; else r.push([w, w]) })
    return r.map(([a, b]) => a === b ? `T${a}` : `T${a}–${b}`).join(', ') }
  const ppw = (() => {
    const ws = [...weekSum].filter(([w, n]) => n > 0 && !restSet.has(w)).sort((x, y) => x[0] - y[0])
    if (!ws.length) return { text: '—', tip: null as React.ReactNode }
    const a = Math.min(...ws.map(x => x[1])), b = Math.max(...ws.map(x => x[1]))
    const lanes = loadByLane.map(L => { const k = [...L.load.keys()].filter(w => (L.load.get(w) ?? 0) > 0).sort((x, y) => x - y); const c = laneOf(vlay, L.code)
      return { code: L.code, line: `${fr.tracks.find(t => t.code === L.code)?.name ?? L.code}: ${c.ppw} tiết/${c.alt ? '2 tuần' : 'tuần'} · T${k[0]}–${k[k.length - 1]}` } })
    const top = ws.filter(x => x[1] === b).map(x => x[0])
    return { text: a === b ? `${a} tiết` : `${a}–${b} tiết`,
      tip: <><b>{a === b ? `Tuần nào cũng ${a} tiết` : `Tuần ít nhất ${a}, nhiều nhất ${b} tiết`}</b>
        {lanes.map(l => <div key={l.code}>{l.line}</div>)}
        {a !== b && <div className="sub">{b} tiết ở {span2(top)}</div>}</> }
  })()
  const schoolName = d.names.get(plan.org_id) ?? '(trường)'
  const pkg = fr.packages.find(p => p.id === plan.package_id)
  const lastSubmit = log.find(l => l.action === 'submit')
  const atKdi = st === 'pending' && plan.review_step === 'kdi'
  const canReview = st === 'pending' && !!mode && !past

  async function startEdit() {
    if (st === 'approved' && !confirm(`Sửa sẽ tạo v${ver + 1} (đang soạn). Giáo viên vẫn dạy theo v${ver} cho tới khi bản mới được duyệt. Tiếp tục?`)) return
    setEditing(true); setMsg(null)
    // Tuần học và tuần nghỉ lấy theo Lịch năm học của trường (nút "Lịch năm học" ở danh sách khối)
    const c = await orgCalendar(plan!.org_id, plan!.school_year)
    if (!c) return
    const rests = [...c.rest_weeks].sort((a, b) => a.week - b.week)
    if (c.weeks_hk1 === plan!.weeks_hk1 && c.weeks_hk2 === plan!.weeks_hk2 && JSON.stringify(rests) === JSON.stringify(plan!.rest_weeks)) return
    re({ p: { ...plan!, ...c, rest_weeks: rests } })
  }
  async function cancelEdit() { if (dirty) await load(); setEditing(false); setMsg(null) }
  /** 184: chép thứ tự chủ đề và cách xếp từ năm trước; tuần xếp lại theo lịch năm nay. Chủ đề lấy theo phiên bản đang dùng (phân phối chỉ lưu mã chủ đề).
   *  Chủ đề ngừng dùng / không còn trong gói thì bỏ, chủ đề mới thêm theo thứ tự KDI; cả hai hiện ở thẻ "Cần xếp lại" (09/12). */
  function fromPrev() {
    if (!prevSrc) return
    const now = new Set(topics.map(t => itemKey({ slot: t.slot, topic_id: t.topic.id })))
    const had = new Set(prevSrc.items.map(itemKey))
    const fresh = topics.filter(t => !prevSrc.items.some(i => i.topic_id === t.topic.id))
    const sel = new Set([...[...had].filter(k => now.has(k)), ...fresh.map(t => itemKey({ slot: t.slot, topic_id: t.topic.id }))])
    const l0 = toPar(readLayout(prevSrc.layout))
    const order = Object.fromEntries(Object.entries(l0.order ?? {}).map(([c, ks]) => [c, ks.filter(k => now.has(k))]))
    re({ sel, l: { ...l0, order, tracks: Object.fromEntries(Object.entries(l0.tracks).map(([c, v]) => [c, { ...v, start: Math.max(start0, v.start ?? 1) }])) }, gaps: new Map() })
    const nowIds = new Set(topics.map(t => t.topic.id))
    const dropped = [...new Map(prevSrc.items.filter(i => !nowIds.has(i.topic_id)).map(i => [i.topic_id, i])).values()]
    const stopped = dropped.filter(i => !topicById.get(i.topic_id)?.active)
    const gone = dropped.filter(i => topicById.get(i.topic_id)?.active)
    const newer = prevSrc.items.flatMap(i => { const t = topicById.get(i.topic_id), x = i as PlanItem & { topic_version?: number }
      return t && nowIds.has(t.id) && x.topic_version != null && t.live_version != null && t.live_version > x.topic_version
        ? [{ id: t.id, title: t.title, from: x.topic_version, to: t.live_version, pFrom: i.periods, pTo: Math.max(1, t.periods || 1) }] : [] })
    const name = (id: string) => topicById.get(id)?.title ?? '(chủ đề đã xoá)'
    setRedo({ stopped: stopped.map(i => ({ id: i.topic_id, title: name(i.topic_id) })), gone: gone.map(i => ({ id: i.topic_id, title: name(i.topic_id) })),
      fresh: fresh.map(t => ({ id: t.topic.id, title: t.topic.title })), newer })
    const n = stopped.length + gone.length + fresh.length + newer.length
    setMsg([`Đã chép ${[...had].filter(k => now.has(k)).length} chủ đề và cách xếp từ năm ${prevSrc.year.replace('-', '–')} (${prevSrc.label}). Tuần đã xếp lại theo lịch năm nay.${n ? ' Xem mục Cần xếp lại.' : ''}`, false])
  }
  /** Bỏ bản chép: quay về màn tạo mới (tick sẵn mọi chủ đề của gói, xếp tự động) */
  function dropPrev() {
    setRedo(null); setMsg(null)
    fresh(); setMsg(null)
  }
  async function createNew() {
    if (noCal) return setMsg([`Chưa có lịch năm học ${year} (cả lịch trường và lịch chung KDI). Thiết lập ở Quản trị › Năm học & học kỳ rồi tạo phân phối.`, true])
    setBusy(true)
    const meta = { name: plan!.name, note: plan!.note, weeks_hk1: plan!.weeks_hk1, weeks_hk2: plan!.weeks_hk2, periods_per_week: plan!.periods_per_week, rest_weeks: plan!.rest_weeks, layout: vlay, classes: selCls }
    const { data, error } = await supabase.rpc('ppct_org_create', { p_org: plan!.org_id, p_package: plan!.package_id, p_grade: plan!.grade, p_year: plan!.school_year, p_meta: meta, p_items: items })
    setBusy(false)
    if (error) return setMsg([orgErr(error.message + ' ' + (error.code ?? '')), true])
    setDirty(false); onCreated(data as string)
  }
  async function saveEdit() {
    if (dirty) {
      setBusy(true)
      const r = await saveOrgPlan(plan!.id, { name: plan!.name, note: plan!.note, weeks_hk1: plan!.weeks_hk1, weeks_hk2: plan!.weeks_hk2, periods_per_week: plan!.periods_per_week, rest_weeks: plan!.rest_weeks, layout: vlay, classes: selCls }, items, plan!.updated_at)
      setBusy(false)
      if (r.error) return setMsg([r.error, true])
      // 247: còn lỗi (vượt số tuần) vẫn lưu nháp được, gửi duyệt / ban hành mới chặn
      await load(); setMsg([(st === 'approved' ? `Đã lưu v${ver + 1}. Gửi duyệt để thay v${ver}.` : 'Đã lưu bản nháp.')
        + (nErr ? ` Còn ${nErr} lỗi, sửa xong mới ${needReview ? 'gửi duyệt' : 'ban hành'} được.` : ''), false])
    }
    setEditing(false)
  }
  /** Dùng lại phiên bản cũ k: chép nội dung (chủ đề, tuần, tiết/tuần, tuần nghỉ) thành phiên bản đang soạn, giáo viên vẫn dạy bản đang dùng tới khi duyệt */
  async function restore(k: number) {
    const v = vers.find(x => x.version === k); if (!v) return
    const nv = drafting || live == null ? ver : live + 1
    if (!confirm(`Dùng lại v${k}?\n\nNội dung v${k} được chép thành v${nv} (đang soạn).`
      + (live != null ? `\n• Giáo viên vẫn dạy theo v${live} cho tới khi v${nv} được gửi duyệt và ban hành.` : '')
      + `\n• Các phiên bản cũ giữ nguyên trong lịch sử.` + (drafting ? `\n• v${ver} đang soạn sẽ bị thay bằng nội dung v${k}.` : ''))) return
    setBusy(true)
    const m = v.meta
    const r = await saveOrgPlan(plan!.id, { name: m.name, note: m.note, weeks_hk1: m.weeks_hk1, weeks_hk2: m.weeks_hk2, periods_per_week: m.periods_per_week, rest_weeks: m.rest_weeks ?? [], layout: m.layout, classes: Array.isArray(m.classes) ? m.classes : null }, v.items, plan!.updated_at)
    setBusy(false)
    if (r.error) return setMsg([r.error, true])
    setSub(null); await load()
    setMsg([`Đã chép v${k} thành v${nv} (đang soạn). Sửa nếu cần rồi Gửi duyệt.`, false])
  }
  async function act(fn: 'ppct_org_submit' | 'ppct_org_review' | 'ppct_org_delete' | 'ppct_org_withdraw', args: Record<string, unknown>, ok: string) {
    setBusy(true)
    const e = await orgRpc(fn, args)
    setBusy(false)
    if (e) return setMsg([e, true])
    if (fn === 'ppct_org_delete' && !drafting) return onBack()
    setRej(false); await load(); setMsg([ok, false])
  }


  if (sub?.k === 'view') { const v = vers.find(x => x.version === sub.v)
    if (v) return <VersionView grade={plan.grade} src={verOf(v)} live={v.version === live} approvedAt={v.approved_at} by={v.approved_by_name} tracks={fr.tracks} title={histTitle} start={week1}
      onBack={() => setSub(null)} onCompare={() => setSub({ k: 'cmp', a: v.version, b: verList[0].v })}
      busy={busy} onRestore={mayEdit && v.version !== live ? () => restore(v.version) : undefined} /> }
  if (sub?.k === 'cmp' && verList.length) return <VersionCompare grade={plan.grade} list={verList} a0={sub.a} b0={sub.b} tracks={fr.tracks} title={title} onBack={() => setSub(null)} />

  return <div className="pp pp-detail pp-tight">
    <div className="pp-head">
      <button type="button" className="pdicon pp-back" onClick={goBack} title="Quay lại (Esc)" aria-label="Quay lại"><BackIco /></button>
      <div className="pp-hname">
        <div className="pp-title"><h2>Khối {plan.grade}{admin ? ' · ' + schoolName : ''}</h2>
          {isNew ? <span className="pp-pill muted">Tạo mới</span> : <span className={'pp-pill ' + ORG_STATUS[st][1]}>{live != null ? `v${ver} · ` : ''}{ORG_STATUS[st][0]}</span>}
          {past && <span className="pp-pill muted">Gói trước · chỉ xem</span>}
          {!past && items.length > 0 && !valid && <span className="pp-pill bad">Chưa hợp lệ</span>}</div>
        <div className="sub pp-hsub" title={pkg?.name ? 'Từ ' + pkg.name : undefined}>{plan.name} · Năm học {plan.school_year}{isNew ? ' · Chọn chủ đề hoặc học phần của gói, lịch tự xếp' : <> · {dirty ? <span className="pp-unsaved">Có thay đổi chưa lưu</span>
          : st === 'pending' && lastSubmit ? `${lastSubmit.by_name || 'Trường'} gửi duyệt lúc ${fmtAt(lastSubmit.at)}${atKdi ? ' · trường đã duyệt, chờ KDI duyệt' : ''}`
          : st === 'rejected' && log[0]?.action === 'reject' ? <span className="pp-unsaved">Bị trả lại: {log[0].note}</span>
          : st === 'approved' ? `Ban hành lúc ${fmtAt(plan.approved_at)}` : `Lưu lúc ${fmtAt(plan.updated_at)}`}</>}</div>
      </div>
      <span className="pp-sp" />
      <div className="pp-actions">
        {isNew ? <>
          <button type="button" disabled={busy} onClick={goBack}>Huỷ</button>
          {prevSrc && (redo ? <button type="button" disabled={busy} onClick={dropPrev} title="Bỏ phần đã chép, quay về chủ đề của gói xếp tự động">Bỏ bản chép</button>
            : <button type="button" disabled={busy} onClick={fromPrev} title={`Chép thứ tự chủ đề, cách xếp của khối ${plan.grade} năm ${prevSrc.year.replace('-', '–')} (${prevSrc.label})`}>Chép từ năm {prevSrc.year.replace('-', '–')}</button>)}
          <button type="button" className="primary" disabled={busy || !items.length || noCal} title={noCal ? 'Chưa có lịch năm học (trường và KDI)' : items.length ? undefined : 'Chọn ít nhất một chủ đề hoặc học phần'} onClick={createNew}>{busy ? 'Đang tạo…' : 'Tạo phân phối'}</button>
        </> : edit ? <>
          <button type="button" disabled={busy} onClick={cancelEdit}>Huỷ</button>
          <button type="button" className="primary" disabled={busy} onClick={saveEdit}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
        </> : <>
          <ActionBar items={[
            canReview && { key: 'rej', label: 'Trả lại', disabled: busy, onClick: () => setRej(true) },
            canReview && { key: 'ok', label: mode === 'forward' ? 'Duyệt, chuyển KDI' : 'Duyệt & ban hành', kind: 'primary', disabled: busy || !valid, title: valid ? undefined : 'Bản chưa hợp lệ',
              onClick: () => act('ppct_org_review', { p_plan: plan.id, p_ok: true, p_note: '' }, mode === 'forward' ? 'Đã duyệt, chuyển KDI duyệt.' : `Đã duyệt và ban hành. ${teachers} giáo viên nhận thông báo.`) },
            st === 'pending' && canEdit && plan.submitted_by === me && { key: 'wd', label: 'Rút lại', disabled: busy, title: 'Rút bản đang chờ duyệt về để sửa tiếp',
              onClick: () => { if (confirm(`Rút lại bản gửi duyệt khối ${plan.grade}? Bản trở về Đang soạn để sửa, sau đó gửi duyệt lại.`)) act('ppct_org_withdraw', { p_plan: plan.id }, 'Đã rút lại, bản trở về Đang soạn.') } },
            mayEdit && (st === 'draft' || st === 'rejected') && { key: 'sub', label: needReview ? 'Gửi duyệt' : 'Ban hành', kind: 'primary', disabled: busy || !valid, title: valid ? undefined : 'Bản chưa hợp lệ, xem mục Kiểm tra',
              onClick: () => (needReview || confirm(`Ban hành phân phối khối ${plan.grade}? Giáo viên của khối nhận thông báo.`))
                && act('ppct_org_submit', { p_plan: plan.id, p_note: '' }, needReview ? 'Đã gửi duyệt.' : `Đã ban hành. ${teachers} giáo viên nhận thông báo.`) },
            mayEdit && { key: 'edit', label: 'Sửa', icon: 'pencil', disabled: busy, onClick: startEdit },
            mayEdit && st !== 'approved' && { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', disabled: busy,
              title: drafting ? `Bỏ v${ver}, quay về v${live}` : undefined,
              onClick: () => { if (confirm(drafting ? `Bỏ v${ver} đang soạn, quay về v${live} đang dùng?` : `Xoá phân phối khối ${plan.grade}? Có thể tạo lại từ gói.`)) act('ppct_org_delete', { p_plan: plan.id }, drafting ? `Đã quay về v${live}.` : '') } },
          ] as (Act | false)[]} />
        </>}
      </div>
    </div>
    {msg?.[1] && <p className="msg err">{msg[0]}</p>}
    {msg && !msg[1] && <p className="msg ok">{msg[0]}</p>}
    {isNew && noCal && <div className="pp-verban pp-nocal">⚠ Chưa có <b>lịch năm học {year}</b>: trường chưa có lịch riêng và lịch chung KDI cũng chưa có năm học này, nên chưa tạo được phân phối.{!admin && <> <button type="button" className="linkbtn" onClick={() => window.dispatchEvent(new CustomEvent('go-page', { detail: 'Năm học & học kỳ' }))}>Thiết lập năm học ›</button></>}</div>}
    {drafting && <div className="pp-verban">ⓘ Giáo viên đang dạy theo <b>v{live}</b>{liveV ? ` (ban hành ${fmtDay(liveV.approved_at)})` : ''}. v{ver} chỉ thay thế khi được duyệt.
      {liveV && <button type="button" className="linkbtn" onClick={() => setSub({ k: 'cmp', a: live!, b: ver })}>So sánh với v{live}</button>}</div>}
    {/* Đang sửa: form chỉ có ô điền được (Tên · Lớp áp dụng · Ghi chú); Tiết/tuần, Tuần học tự tính nên nằm ở dải số liệu (chốt 14/12) */}
    {edit && <div className="pp-mform pp-mrow">
      <label><span>Tên bản phân phối *</span><input value={plan.name} maxLength={120} onChange={e => { setPlan({ ...plan, name: e.target.value }); setDirty(true) }} /></label>
      <ClassPick grade={plan.grade} all={gcls} sel={selCls} onChange={v => { setPlan({ ...plan, class_ids: v }); setDirty(true) }} />
      <label><span>Ghi chú</span><textarea className="pp-note1" rows={1} value={plan.note} title={plan.note || undefined} placeholder="VD: Tuần 3 trường tổ chức Hội thao" onChange={e => { setPlan({ ...plan, note: e.target.value }); setDirty(true) }} /></label>
    </div>}
    <div className={'pp-strip ' + (edit ? 'pp-strip5' : 'pp-strip6')}>
      <div title={`Dạy đến tuần ${lastWeek} trên ${W} tuần học theo lịch năm học` + (plan.rest_weeks.length ? ` · nghỉ ${plan.rest_weeks.length} tuần` : '')}><span>Tuần học</span><b>{lastWeek}/{W}</b><i> tuần{plan.rest_weeks.length ? ` · nghỉ ${plan.rest_weeks.length}` : ''}</i></div>
      <div><span>Chủ đề/ Dự án</span><b>{items.length}</b></div>
      <div><span>Tổng tiết{ppw.tip && <InfoTip label="" left>{ppw.tip}</InfoTip>}</span><b>{total}</b><i> · {ppw.text}/tuần</i></div>
      <div><span>Chủ đề đã chọn từ gói</span><b className={topics.length && items.length >= topics.length ? 'ok' : undefined}>{items.length}/{topics.length}</b><i> · {total} tiết</i></div>
      {!edit && <div title={clsText(selCls, gcls).names || undefined}><span>Lớp áp dụng</span>{selCls ? <><b>{selCls.length}/{gcls.length}</b><i> lớp · {clsText(selCls, gcls).names}</i></>
        : <><b>Tất cả</b><i> · </i><i className={gcls.length ? undefined : 'wn'}>{gcls.length} lớp</i></>}</div>}
      <div><span>Giáo viên nhận thông báo</span><b className={teachers ? undefined : 'wn'}>{teachers}</b><i> · dạy khối {plan.grade}</i></div>
    </div>

    <div className="pp-vbar">
      {([['cal', '▦ Lịch'], ['list', '☰ Danh sách']] as ['list' | 'cal', string][]).map(([k, l]) =>
        <button type="button" key={k} className={'pp-v' + (view === k ? ' on' : '')} onClick={() => setView(k)}>{l}</button>)}
      {view === 'list' && <input className="pp-search sm" placeholder="Tìm chủ đề..." value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm chủ đề" />}
      <span className="pp-sp" />
      {view === 'cal' && usedTracks.map(t => <span key={t.code} className="pp-lg"><i style={{ background: TRACK_COLOR[t.code] }} />{t.name}</span>)}
    </div>
    {/* Danh sách: các thẻ ở cột phải, cuộn theo trang (chốt 25/12); Lịch: thẻ bên dưới, 3 cột đều, thẻ Phiên bản & lịch sử trải 2 cột */}
    <div className={'pp-body' + (showViews ? ' pp-body-full' : '') + (showViews && view === 'list' ? ' pp-body-side' : '')}>
      <div className="pp-main">
        {!showViews && <p className="sub pp-empty">{topics.length ? 'Bản chưa có chủ đề nào.' : 'Gói chưa có chủ đề cho khối này.'}</p>}
        {showViews && view === 'list' && <LaneList cal={plan} lay={vlay} items={sorted} tracks={fr.tracks} title={title} q={q.trim().toLowerCase()} edit={edit} start={week1} offs={offDays} onBlock={moveBlock} onWeek={setWeek} pick={pickCtx} />}
        {showViews && view === 'cal' && <YearStrip cal={plan} lay={vlay} items={sorted} tracks={fr.tracks} title={title} edit={edit} start={week1} onBlock={moveBlock} pick={pickCtx} offs={offDays} onWeek={setWeek} />}
      </div>
      <aside className="pp-side pp-side3">
        {isNew && redo && <RedoCard r={redo} weekOf={id => sorted.find(i => i.topic_id === id)?.week_from} goWeek={goWeek} />}
        {!past && <section className="panel pp-checks"><div className="pp-chk-h"><h4>Kiểm tra trước khi {canReview ? 'duyệt' : needReview ? 'gửi duyệt' : 'ban hành'}</h4>
          {nErr > 0 && <span className="pp-pill bad">{nErr} lỗi</span>}{nWarn > 0 && <span className="pp-pill warn">{nWarn} cảnh báo</span>}</div>
          {/* Gọn (chốt 25/12): mỗi mục một dòng, bấm › mở lời giải thích + Xem Tuần */}
          {checks.map((c, k) => ({ c, k })).filter(({ c }) => c.lv !== 'ok' || okOpen).map(({ c, k }) => { const more = !!(c.note || (c.week && c.lv !== 'ok')), op = ckOpen === k
            return <div key={k} className={'pp-ck ' + c.lv + (op ? ' op' : '')}><span className="i">{c.lv === 'ok' ? '✓' : '!'}</span>
            <div className="pp-ckt"><b title={c.label}>{c.label}</b>{op && <div>{c.note}{c.week && c.lv !== 'ok' ? <> <button type="button" className="linkbtn" onClick={() => goWeek(c.week!)}>Xem Tuần {c.week}</button></> : null}</div>}</div>
            {c.val && <span className="v">{c.val}</span>}
            {more && <button type="button" className="pp-ckmore" aria-expanded={op} aria-label={op ? 'Thu gọn' : 'Xem chi tiết'} onClick={() => setCkOpen(op ? null : k)}>{op ? '▴' : '›'}</button>}</div> })}
          {nOk > 0 && <button type="button" className="pp-ckok" aria-expanded={okOpen} onClick={() => setOkOpen(!okOpen)}>
            <span className="i">✓</span>{okOpen ? 'Thu gọn mục đạt' : `${nOk} mục đạt`}<span className="v">{okOpen ? '▴' : '▾'}</span></button>}
        </section>}
        <section className="panel"><h4>Phân bổ theo loại</h4>
          <div className="pp-mix">{usedTracks.map(t => <i key={t.code} style={{ background: TRACK_COLOR[t.code], flex: items.filter(i => i.track_code === t.code).reduce((a, i) => a + i.periods, 0) }} />)}</div>
          {/* Bảng nhỏ (chốt 24/12): mỗi loại một dòng, tiết theo HK1 · HK2 · Cả năm; dòng Tổng ghi số tuần, chủ đề */}
          {items.length > 0 && <table className="pp-mixt"><thead><tr><th /><th>HK1</th>{plan.weeks_hk2 > 0 && <th>HK2</th>}<th>Cả năm</th></tr></thead>
            <tbody>{usedTracks.map(t => { const L = loadByLane.find(x => x.code === t.code), l = items.filter(i => i.track_code === t.code)
              const inHk = (a: number, b: number) => L ? [...L.load].filter(([w]) => w >= a && w <= b).reduce((x, [, n]) => x + n, 0) : 0
              const a1 = inHk(1, plan.weeks_hk1), a2 = inHk(plan.weeks_hk1 + 1, 999)
              return <tr key={t.code} title={`${t.name} · ${l.length} chủ đề`}><td><i style={{ background: TRACK_COLOR[t.code] }} />{t.name}</td><td>{a1}</td>{plan.weeks_hk2 > 0 && <td>{a2}</td>}<td><b>{a1 + a2}</b></td></tr> })}</tbody>
            <tfoot><tr title={`Học kỳ 1: ${hk1.weeks} tuần · ${hk1.topics} chủ đề${plan.weeks_hk2 > 0 ? ` · Học kỳ 2: ${hk2.weeks} tuần · ${hk2.topics} chủ đề` : ''}`}><td>Tổng tiết</td><td>{hk1.periods}</td>{plan.weeks_hk2 > 0 && <td>{hk2.periods}</td>}<td><b>{hk1.periods + hk2.periods}</b></td></tr></tfoot></table>}
          {items.length > 0 && <p className="sub pp-mixn">Cả năm {hk1.weeks + hk2.weeks} tuần · {items.length} chủ đề</p>}
        </section>
        {tReady && !edit && <section className="panel"><div className="pp-chk-h"><h4>Giáo viên dạy khối này</h4><span className={'pp-pill ' + tReady.tone}>{tReady.text}</span><ReadyTip /></div>
          <TeacherReady g={tReady} org={plan.org_id} year={plan.school_year} kdi={admin} go={go} /></section>}
        {!edit && <section className="panel"><h4>Ghi chú của trường</h4><p className="sub">{plan.note || 'Chưa có ghi chú'}</p></section>}
        {/* Phiên bản & lịch sử duyệt gộp một thẻ (chốt 25/12): các bản trước, rồi các lần gửi / duyệt */}
        {!isNew && <section className="panel pp-hist pp-vers"><h4>Phiên bản &amp; lịch sử duyệt</h4>
          {(drafting || live == null) && <div className="pp-vrow"><b>v{ver}</b><span className={'pp-pill ' + ORG_STATUS[st][1]}>{ORG_STATUS[st][0]}</span>
            <span className="sub">Lưu {fmtDay(plan.updated_at)}</span></div>}
          {vers.map(v => <div key={v.version} className="pp-vrow"><b>v{v.version}</b>
            <span className={'pp-pill ' + (v.version === live ? 'ok' : 'muted')}>{v.version === live ? 'Đang dùng' : 'Đã thay'}</span>
            <span className="sub">Ban hành {fmtDay(v.approved_at)}{v.approved_by_name ? ' · ' + v.approved_by_name : ''}</span>
            <button type="button" className="linkbtn" onClick={() => setSub({ k: 'view', v: v.version })}>Xem</button>
            {verList.length > 1 && <button type="button" className="linkbtn" onClick={() => setSub({ k: 'cmp', a: v.version, b: verList[0].v === v.version ? (verList[1]?.v ?? v.version) : verList[0].v })}>So sánh</button>}</div>)}
          {!log.length ? (vers.length || drafting ? null : <p className="sub">Chưa có.</p>) : <div className="pp-log">{log.map(l => <div key={l.id}>
            <span className={'pp-pill ' + LOG_NAME[l.action][1]} style={{ marginLeft: 0 }}>{LOG_NAME[l.action][0]}</span> {l.by_name || '—'}{l.by_kdi ? ' (KDI)' : ''} · {fmtAt(l.at)}
            {l.note && <div className="sub">{l.note}</div>}</div>)}</div>}
        </section>}
      </aside>
    </div>
    {rej && <RejectForm plan={plan} busy={busy} onCancel={() => setRej(false)} onOk={note => act('ppct_org_review', { p_plan: plan.id, p_ok: false, p_note: note }, 'Đã trả lại để sửa.')} />}
  </div>
}

/** 215: Lớp áp dụng của bản phân phối khối, cùng hàng với các ô khác (chốt 14/12): không chọn lớp nào = Tất cả lớp của khối
 *  (lớp thêm sau tự vào); chọn lớp thì chỉ các lớp đó. */
function ClassPick({ grade, all, sel, onChange }: { grade: number; all: GradeCls[]; sel: string[] | null; onChange: (v: string[] | null) => void }) {
  return <div className="pp-cls"><span>Lớp áp dụng *<InfoTip label="" left>Để trống là <b>Tất cả lớp khối {grade}</b>: lớp mới thêm vào khối sau này tự được áp dụng.
    Chọn lớp thì chỉ các lớp đã chọn học theo phân phối này; lớp khác không hiện ở lịch dạy, tiến độ.</InfoTip></span>
    <MultiSelect value={sel ?? []} onChange={v => onChange(v.length ? v : null)} options={all.map(c => [c.id, c.name])} compact show={3}
      placeholder={all.length ? `Tất cả lớp khối ${grade} (${all.length})` : 'Khối chưa có lớp'} empty="Khối chưa có lớp trong năm học" ariaLabel="Lớp áp dụng" /></div>
}
