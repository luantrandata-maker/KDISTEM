// Giám sát đào tạo (088, 113): một màn duy nhất — bộ lọc, số tổng quan, cảnh báo và một bảng đổi cách xem (trường / phòng / tỉnh / kế hoạch).
// Bấm một trường mở chi tiết: từng kế hoạch, từng GV, và việc cần làm (chọn GV, duyệt / trả lại danh sách).
// KDI / Sở / Phòng thấy các trường trong phạm vi, trường thấy dòng của mình.
// Cảnh báo: trường chưa chọn đủ GV theo chỉ tiêu, GV vắng nhiều, khoá sắp kết thúc mà còn GV chưa đủ điều kiện. Hiệu quả: tỉ lệ năng lực Đạt trước / sau (249).
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { downloadXlsx } from '../../lib/sheet'
import { Chip } from '../dist/Editor'
import { Bar } from './Competency'
import { Drawer } from '../../components/Drawer'
import { useAllOrgs, type ScopeOrg } from '../../components/OrgScope'
import { SchoolPlanWork } from './Plans'
import { FB_CRIT, FeedbackComments, score } from './Feedback'
import { StatCards } from '../../components/StatCards'
import { Tabs } from '../teacher/common'
import { DataTable, type Col } from '../../components/DataTable'
import { MultiSelect } from '../../components/MultiSelect'

type Row = { plan_id: string; plan_code: string | null; plan_name: string; plan_org: string | null; year_name: string | null; starts_on: string | null; ends_on: string | null
  org_id: string; org_name: string; quota: number | null; org_status: string; enrolled: number; sessions: number; sessions_closed: number
  att_pct: number | null; low_att: number; online_done: number; passed: number; failed: number; not_ready: number; certs: number }
const pctOf = (p: number, n: number) => n ? Math.round(p * 100 / n) : null
type Eff = { competency: string; competency_name: string; teachers: number; before_n: number; before_pass: number; after_n: number; after_pass: number }
// Phiếu đánh giá sau khoá (114): theo kế hoạch × trường
type Fb = { plan_id: string; org_id: string; enrolled: number; responses: number; comments: number } & Record<typeof FB_CRIT[number][0], number | null>
type FbAgg = { n: number; enrolled: number; comments: number } & Record<typeof FB_CRIT[number][0], number | null>
function fbAgg(list: (Fb | undefined)[]): FbAgg {
  const xs = list.filter((x): x is Fb => !!x)
  const n = xs.reduce((t, x) => t + x.responses, 0)
  const avg = (k: typeof FB_CRIT[number][0]) => n ? xs.reduce((t, x) => t + Number(x[k] ?? 0) * x.responses, 0) / n : null
  return { n, enrolled: xs.reduce((t, x) => t + x.enrolled, 0), comments: xs.reduce((t, x) => t + x.comments, 0),
    ...Object.fromEntries(FB_CRIT.map(([k]) => [k, avg(k)])) } as FbAgg
}
const chipTone = (n: number | null) => n == null ? '' : n >= 4 ? 'good' : n >= 3 ? 'warn' : 'bad'
function FbCell({ a }: { a: FbAgg }) {
  if (!a.n) return <small className="sub">Chưa có phiếu</small>
  return <><Chip tone={chipTone(a.overall)}>{score(a.overall)}★</Chip><br /><small className="sub">{a.n}/{a.enrolled} phiếu</small></>
}
type Alert = { kind: 'quota' | 'att' | 'ready'; row: Row; text: string }

// 242 (chốt 21/12): trường Chốt danh sách là ghi danh, không còn Chờ duyệt
const ORG_ST: Record<string, [string, string]> = { assigned: ['Chưa chốt DS', 'warn'], submitted: ['Đã chốt DS', 'good'], returned: ['Bị trả lại', 'bad'], approved: ['Đã chốt DS', 'good'] }
const vnDate = (d: string | null) => d ? new Date(d).toLocaleDateString('vi-VN') : '—'
const num = (n: number | null | undefined) => n == null ? '—' : String(n).replace('.', ',')
const pct = (a: number, b: number) => b ? Math.round(a * 100 / b) : 0
const errText = (m: string) => /schema cache|does not exist/i.test(m) ? 'Hãy chạy migration 088 trên Supabase.' : m
const today = () => new Date().toISOString().slice(0, 10)

function alertsOf(r: Row): Alert[] {
  const a: Alert[] = []
  if (r.quota != null && r.enrolled < r.quota && (!r.ends_on || r.ends_on >= today()))
    a.push({ kind: 'quota', row: r, text: `${r.org_name} mới chọn ${r.enrolled}/${r.quota} GV theo chỉ tiêu` })
  if (r.low_att > 0) a.push({ kind: 'att', row: r, text: `${r.org_name}: ${r.low_att} GV vắng nhiều, dưới mức chuyên cần` })
  if (r.not_ready > 0) a.push({ kind: 'ready', row: r, text: `${r.org_name}: khoá kết thúc ${vnDate(r.ends_on)}, ${r.not_ready} GV chưa đủ điều kiện hoàn thành` })
  return a
}
const ALERT_ICON = { quota: '👥', att: '⏱', ready: '⚑' }
const KINDS: [Alert['kind'], string][] = [['quota', 'Chưa đủ GV theo chỉ tiêu'], ['att', 'GV vắng nhiều'], ['ready', 'Sắp kết thúc, GV chưa đủ ĐK']]
const OPEN_KEY = 'training.monitor.alerts'
const SCHOOL_OPEN_KEY = 'training.monitor.schoolAlerts'

// Gộp các dòng kế hoạch × trường thành một dòng mỗi trường
type School = { org_id: string; org_name: string; rows: Row[]; enrolled: number; quota: number; att: number | null; low_att: number; passed: number; certs: number; alerts: Alert[] }
function bySchool(rows: Row[]): School[] {
  const m = new Map<string, Row[]>()
  rows.forEach(r => m.set(r.org_id, [...(m.get(r.org_id) ?? []), r]))
  return [...m.values()].map(rs => {
    const enrolled = rs.reduce((s, r) => s + r.enrolled, 0)
    const withAtt = rs.filter(r => r.att_pct != null && r.enrolled)
    const attN = withAtt.reduce((s, r) => s + r.enrolled, 0)
    return { org_id: rs[0].org_id, org_name: rs[0].org_name, rows: rs, enrolled, quota: rs.reduce((s, r) => s + (r.quota ?? r.enrolled), 0),
      att: attN ? Math.round(withAtt.reduce((s, r) => s + Number(r.att_pct) * r.enrolled, 0) / attN) : null,
      low_att: rs.reduce((s, r) => s + r.low_att, 0), passed: rs.reduce((s, r) => s + r.passed, 0), certs: rs.reduce((s, r) => s + r.certs, 0), alerts: rs.flatMap(alertsOf) }
  }).sort((a, b) => b.alerts.length - a.alerts.length || a.org_name.localeCompare(b.org_name, 'vi'))
}
function AlertCounts({ alerts }: { alerts: Alert[] }) {
  if (!alerts.length) return <small className="tlok">Không có</small>
  return <span className="monkindmini">{KINDS.map(([k]) => { const n = alerts.filter(a => a.kind === k).length
    return n ? <span key={k} className={k} title={KINDS.find(x => x[0] === k)?.[1]}>{ALERT_ICON[k]} {n}</span> : null })}</span>
}

type View = 'school' | 'unit' | 'province' | 'plan'
const VIEWS: [View, string][] = [['school', 'Trường'], ['unit', 'Phòng / đơn vị quản lý'], ['province', 'Tỉnh'], ['plan', 'Đợt']]
type St = '' | 'todo' | 'submitted' | 'approved'
const ST_OPTS: [St, string][] = [['', 'Tất cả trạng thái danh sách'], ['todo', 'Chưa chốt / bị trả lại'], ['approved', 'Đã chốt danh sách']]
function ancestors(orgs: ScopeOrg[] | null) {
  const byId = new Map((orgs ?? []).map(o => [o.id, o]))
  return (id: string) => {
    let unit: ScopeOrg | null = null, prov: ScopeOrg | null = null
    const start = byId.get(id)
    for (let o = start?.parent_id ? byId.get(start.parent_id) : undefined, k = 0; o && k < 20; o = o.parent_id ? byId.get(o.parent_id) : undefined, k++) {
      if (o.type === 'province') { prov = o; break }
      if (!unit && o.type !== 'school' && !o.is_platform) unit = o
    }
    return { unit, prov }
  }
}
const uniq = (xs: [string, string][]) => [...new Map(xs).entries()].sort((a, b) => a[1].localeCompare(b[1], 'vi'))

/** work: được mở danh sách GV để chọn / gửi (KDI, trường). manage: được duyệt / trả lại danh sách (KDI). */
export function TrainingMonitorHub({ work = false, manage = false }: { work?: boolean; manage?: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [eff, setEff] = useState<Eff[]>([])
  const [err, setErr] = useState('')
  const [rk, setRk] = useState(0)
  const [years, setYears] = useState<string[]>([])
  const [provs, setProvs] = useState<string[]>([])
  const [units, setUnits] = useState<string[]>([])
  const [sts, setSts] = useState<St[]>([])
  // Năm học đơn lẻ cho phần chi tiết trường (một năm đang lọc thì dùng năm đó)
  const year = years.length === 1 ? years[0] : ''
  const [f, setF] = useState<'all' | 'alert' | 'running' | 'done'>('all')
  const [q, setQ] = useState('')
  const [view, setView] = useState<View>('school')
  // Ba khối số liệu tách thành tab con để trang không phải cuộn dài
  const [sec, setSec] = useState<'track' | 'fb' | 'eff'>('track')
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(OPEN_KEY) !== '0' } catch { return true } })
  const [kind, setKind] = useState<'' | Alert['kind']>('')
  const [school, setSchool] = useState<string | null>(null)
  const [doing, setDoing] = useState<{ plan: string; org: string } | null>(null)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [fb, setFb] = useState<Map<string, Fb>>(new Map())
  const [fbPlan, setFbPlan] = useState<string | null>(null)
  const toggle = (v: boolean) => { setOpen(v); try { localStorage.setItem(OPEN_KEY, v ? '1' : '0') } catch { /* bỏ qua */ } }
  const orgs = useAllOrgs()
  const anc = useMemo(() => ancestors(orgs), [orgs])
  useEffect(() => {
    supabase.rpc('training_monitor', { p_year: null }).then(({ data, error }) => { if (error) setErr(errText(error.message)); setRows((data as Row[]) ?? []) })
  }, [rk])
  useEffect(() => {
    supabase.rpc('training_feedback_stats', { p_year: null }).then(({ data, error }) => { if (!error) setFb(new Map(((data as Fb[]) ?? []).map(x => [x.plan_id + '|' + x.org_id, x]))) })
  }, [rk])
  useEffect(() => { supabase.rpc('training_competency_effect').then(({ data }) => setEff((data as Eff[]) ?? [])) }, [])

  if (doing) return <SchoolPlanWork planId={doing.plan} orgId={doing.org} onBack={m => { setDoing(null); if (m) setMsg(m); setRk(k => k + 1) }} />

  const all = rows ?? []
  const yearOpts = uniq(all.map(r => r.year_name).filter((y): y is string => !!y).map(y => [y, `Năm học ${y}`] as [string, string])).reverse()
  const provOpts = uniq(all.map(r => anc(r.org_id).prov).filter((o): o is ScopeOrg => !!o).map(o => [o.id, o.name] as [string, string]))
  const unitOpts = uniq(all.filter(r => !provs.length || provs.includes(anc(r.org_id).prov?.id ?? '')).map(r => anc(r.org_id).unit).filter((o): o is ScopeOrg => !!o).map(o => [o.id, o.name] as [string, string]))
  const running = (r: Row) => (!r.starts_on || r.starts_on <= today()) && (!r.ends_on || r.ends_on >= today())
  const stOk = (r: Row) => !sts.length || sts.some(st => st === 'todo' ? r.org_status === 'assigned' || r.org_status === 'returned' : r.org_status === st)
  // Phạm vi: tất cả bộ lọc trừ nhóm nhanh (cảnh báo / đang diễn ra / đã kết thúc)
  const scope = all.filter(r => (!years.length || years.includes(r.year_name ?? '')) && (!provs.length || provs.includes(anc(r.org_id).prov?.id ?? ''))
    && (!units.length || units.includes(anc(r.org_id).unit?.id ?? '')) && stOk(r)
    && (!q || `${r.plan_code ?? ''} ${r.plan_name} ${r.org_name}`.toLowerCase().includes(q.toLowerCase())))
  const alerts = scope.flatMap(alertsOf)
  const hasAlert = new Set(alerts.map(a => a.row.plan_id + '|' + a.row.org_id))
  const shown = scope.filter(r => f === 'all' || (f === 'alert' ? hasAlert.has(r.plan_id + '|' + r.org_id) : f === 'running' ? running(r) : !!r.ends_on && r.ends_on < today()))
  const schools = bySchool(shown)
  const kindAlerts = alerts.filter(a => !kind || a.kind === kind)
  const sum = (k: keyof Row) => shown.reduce((t, r) => t + (Number(r[k]) || 0), 0)
  const quota = shown.reduce((t, r) => t + (r.quota ?? r.enrolled), 0)
  const attRows = shown.filter(r => r.att_pct != null && r.enrolled)
  const attN = attRows.reduce((t, r) => t + r.enrolled, 0)
  const attAvg = attN ? Math.round(attRows.reduce((t, r) => t + Number(r.att_pct) * r.enrolled, 0) / attN) : null
  const full = schools.filter(s => s.enrolled >= s.quota).length
  const nSt = (...xs: string[]) => shown.filter(r => xs.includes(r.org_status)).length
  const multi = new Set(all.map(r => r.org_id)).size > 1
  const fbOf = (rs: Row[]) => fbAgg(rs.map(r => fb.get(r.plan_id + '|' + r.org_id)))
  const fbAll = fbOf(shown)
  const fbPlans = [...new Map(shown.map(r => [r.plan_id, r])).values()].map(r => ({ r, a: fbOf(shown.filter(x => x.plan_id === r.plan_id)) }))
    .filter(x => x.a.enrolled > 0).sort((a, b) => b.a.n - a.a.n || a.r.plan_name.localeCompare(b.r.plan_name, 'vi'))
  const sel = school ? bySchool(all.filter(r => r.org_id === school && (!years.length || years.includes(r.year_name ?? ''))))[0] : null

  // Gộp theo phòng / tỉnh
  const groups = (by: 'unit' | 'province') => {
    const m = new Map<string, { key: string; name: string; list: School[] }>()
    schools.forEach(s => { const o = by === 'unit' ? anc(s.org_id).unit : anc(s.org_id).prov
      const k = o?.id ?? '-', g = m.get(k) ?? { key: k, name: o?.name ?? (by === 'unit' ? 'Chưa gắn đơn vị quản lý' : 'Chưa gắn tỉnh'), list: [] }; g.list.push(s); m.set(k, g) })
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'vi'))
  }
  const agg = (l: School[]) => { const e = l.reduce((t, s) => t + s.enrolled, 0), qq = l.reduce((t, s) => t + s.quota, 0), p = l.reduce((t, s) => t + s.passed, 0)
    const w = l.filter(s => s.att != null), wn = w.reduce((t, s) => t + s.enrolled, 0)
    return { e, qq, p, att: wn ? Math.round(w.reduce((t, s) => t + (s.att ?? 0) * s.enrolled, 0) / wn) : null, c: l.reduce((t, s) => t + s.certs, 0), al: l.flatMap(s => s.alerts) } }
  const pickGroup = (k: string) => { if (view === 'unit') setUnits(k === '-' ? [] : [k]); else { setProvs(k === '-' ? [] : [k]); setUnits([]) } setView('school') }

  async function review(r: Row, ok: boolean) {
    const note = ok ? null : prompt(`Lý do trả lại danh sách của ${r.org_name}:`)
    if (!ok && !note?.trim()) return
    const { error } = await supabase.rpc('training_plan_review', { p_plan: r.plan_id, p_org: r.org_id, p_approve: ok, p_note: note })
    setMsg(error ? [error.message, true] : [ok ? `Đã chốt danh sách của ${r.org_name}.` : `Đã trả lại danh sách cho ${r.org_name}.`, false])
    setRk(k => k + 1)
  }
  function excel() {
    downloadXlsx(`giam-sat-tap-huan${year ? '-' + year : ''}`, [{ key: 'c', label: 'Mã đợt' }, { key: 'p', label: 'Đợt', width: 34 }, { key: 'u', label: 'Đơn vị lập', width: 22 },
      { key: 'y', label: 'Năm học' }, { key: 's', label: 'Bắt đầu' }, { key: 'e', label: 'Kết thúc' }, { key: 'o', label: 'Trường', width: 28 }, { key: 'ph', label: 'Phòng / đơn vị quản lý', width: 24 },
      { key: 'tn', label: 'Tỉnh', width: 16 }, { key: 'st', label: 'Danh sách' }, { key: 'q', label: 'Chỉ tiêu' }, { key: 'n', label: 'Đã chọn GV' }, { key: 'ss', label: 'Buổi đã chốt / tổng' },
      { key: 'a', label: 'Chuyên cần %' }, { key: 'la', label: 'GV vắng nhiều' }, { key: 'on', label: 'Hoàn thành học trực tuyến' }, { key: 'ps', label: 'Đạt' }, { key: 'fl', label: 'Chưa đạt' },
      { key: 'cr', label: 'Chứng nhận' }, { key: 'w', label: 'Cảnh báo', width: 50 }],
      shown.map(r => [r.plan_code, r.plan_name, r.plan_org, r.year_name, vnDate(r.starts_on), vnDate(r.ends_on), r.org_name, anc(r.org_id).unit?.name ?? '', anc(r.org_id).prov?.name ?? '',
        ORG_ST[r.org_status]?.[0] ?? r.org_status, r.quota ?? '', r.enrolled, `${r.sessions_closed}/${r.sessions}`, r.att_pct ?? '', r.low_att, r.online_done, r.passed, r.failed, r.certs,
        alertsOf(r).map(a => a.text).join('; ')]), 'Giám sát')
  }
  const filtered = !!(years.length || provs.length || units.length || sts.length || q || f !== 'all')
  const listCell = (s: School) => { const todo = s.rows.filter(r => r.org_status === 'assigned' || r.org_status === 'returned').length
    return todo ? <span className="pill warn">{todo} chưa chốt</span> : <span className="tlok">Đã chốt</span> }
  const fbText = (a: FbAgg) => a.n ? `${score(a.overall)}★ · ${a.n}/${a.enrolled} phiếu` : 'Chưa có phiếu'
  const schoolCols: Col<School>[] = [
    { key: 'n', label: 'Trường', fixed: true, text: s => s.org_name, cell: s => <b title={[anc(s.org_id).unit?.name, anc(s.org_id).prov?.name].filter(Boolean).join(' · ')}>{s.org_name}</b> },
    { key: 'p', label: 'Đợt', text: s => String(s.rows.length), cell: s => s.rows.length },
    { key: 'q', label: 'GV / chỉ tiêu', text: s => String(pct(s.enrolled, s.quota)), cell: s => <span className="nowrap"><Bar v={pct(s.enrolled, s.quota)} warnBelow={100} /> {s.enrolled}/{s.quota}</span> },
    { key: 'l', label: 'Danh sách GV', text: s => s.rows.some(r => r.org_status === 'assigned' || r.org_status === 'returned') ? 'Chưa chốt' : 'Đã chốt', cell: listCell },
    { key: 'a', label: 'Chuyên cần', text: s => String(s.att ?? ''), cell: s => <span title={s.low_att ? `${s.low_att} GV vắng nhiều` : undefined} className={s.low_att ? 'warnline' : undefined}>{s.att == null ? '—' : `${s.att}%`}</span> },
    { key: 'ps', label: 'Đạt', text: s => String(s.passed), cell: s => `${s.passed} (${pct(s.passed, s.enrolled)}%)` },
    { key: 'c', label: 'Chứng nhận', text: s => String(s.certs), cell: s => s.certs },
    { key: 'fb', label: 'Hài lòng', text: s => fbText(fbOf(s.rows)), cell: s => fbText(fbOf(s.rows)) },
    { key: 'w', label: 'Cảnh báo', text: s => String(s.alerts.length), cell: s => <AlertCounts alerts={s.alerts} /> },
  ]
  type G = { key: string; name: string; list: School[] }
  const groupCols: Col<G>[] = [
    { key: 'n', label: view === 'unit' ? 'Phòng / đơn vị quản lý' : 'Tỉnh', fixed: true, text: g => g.name, cell: g => <b>{g.name}</b> },
    { key: 's', label: 'Trường', text: g => String(g.list.length), cell: g => `${g.list.length} (${g.list.filter(x => x.enrolled >= x.quota).length} đủ chỉ tiêu)` },
    { key: 'q', label: 'GV / chỉ tiêu', text: g => String(agg(g.list).e), cell: g => { const a = agg(g.list); return <span className="nowrap"><Bar v={pct(a.e, a.qq)} warnBelow={100} /> {a.e}/{a.qq}</span> } },
    { key: 'a', label: 'Chuyên cần', text: g => String(agg(g.list).att ?? ''), cell: g => { const a = agg(g.list); return a.att == null ? '—' : `${a.att}%` } },
    { key: 'ps', label: 'Đạt', text: g => String(agg(g.list).p), cell: g => { const a = agg(g.list); return `${a.p} (${pct(a.p, a.e)}%)` } },
    { key: 'c', label: 'Chứng nhận', text: g => String(agg(g.list).c), cell: g => agg(g.list).c },
    { key: 'fb', label: 'Hài lòng', text: g => fbText(fbOf(g.list.flatMap(x => x.rows))), cell: g => fbText(fbOf(g.list.flatMap(x => x.rows))) },
    { key: 'w', label: 'Cảnh báo', text: g => String(agg(g.list).al.length), cell: g => <AlertCounts alerts={agg(g.list).al} /> },
  ]
  const rowCols: Col<Row>[] = [
    { key: 'p', label: 'Đợt', fixed: true, text: r => `${r.plan_name} ${r.plan_code ?? ''}`, cell: r => <b title={`${r.plan_code ?? ''} · ${r.plan_org ?? ''} · ${vnDate(r.starts_on)} – ${vnDate(r.ends_on)}`}>{r.plan_name}</b> },
    { key: 'o', label: 'Trường', text: r => r.org_name, cell: r => r.org_name },
    { key: 'st', label: 'Danh sách', text: r => ORG_ST[r.org_status]?.[0] ?? r.org_status, cell: r => <span className={'pill ' + (ORG_ST[r.org_status]?.[1] === 'good' ? 'good' : ORG_ST[r.org_status]?.[1] === 'bad' ? 'bad' : 'warn')}>{ORG_ST[r.org_status]?.[0] ?? r.org_status}</span> },
    { key: 'q', label: 'GV / chỉ tiêu', text: r => String(r.enrolled), cell: r => r.quota != null ? <span className="nowrap"><Bar v={pct(r.enrolled, r.quota)} warnBelow={100} /> {r.enrolled}/{r.quota}</span> : r.enrolled },
    { key: 'ss', label: 'Buổi đã chốt', text: r => String(r.sessions_closed), cell: r => `${r.sessions_closed}/${r.sessions}` },
    { key: 'a', label: 'Chuyên cần', text: r => String(r.att_pct ?? ''), cell: r => <span title={r.low_att ? `${r.low_att} GV vắng nhiều` : undefined} className={r.low_att ? 'warnline' : undefined}>{r.att_pct == null ? '—' : `${num(r.att_pct)}%`}</span> },
    { key: 'on', label: 'Học trực tuyến', off: true, text: r => String(r.online_done), cell: r => `${r.online_done}/${r.enrolled}` },
    { key: 'kq', label: 'Kết quả', text: r => String(r.passed), cell: r => <span title={r.not_ready ? `${r.not_ready} GV chưa đủ ĐK, sắp kết thúc` : undefined}>{r.passed} Đạt{r.failed > 0 ? ` · ${r.failed} chưa đạt` : ''}</span> },
    { key: 'c', label: 'Chứng nhận', text: r => String(r.certs), cell: r => r.certs },
    { key: 'fb', label: 'Hài lòng', text: r => fbText(fbOf([r])), cell: r => fbText(fbOf([r])) },
  ]
  const viewSeg = multi ? <div className="segmented viewtoggle" role="group" aria-label="Xem theo">{VIEWS.map(([k, l]) =>
    <button key={k} type="button" className={view === k ? 'on' : ''} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}</div> : undefined
  const empty = all.length ? 'Không có số liệu khớp bộ lọc.' : 'Chưa có đợt đào tạo đã ban hành được giao cho trường.'

  return <>
    <StatCards active={sts.length === 1 && sts[0] === 'todo' ? 'todo' : null} onPick={k => setSts(k ? [k as St] : [])} items={[
      { icon: 'clipboard', value: rows ? new Set(shown.map(r => r.plan_id)).size : '…', label: 'Đợt đang theo dõi', sub: `${shown.length} lượt giao · ${schools.length} trường` },
      { icon: 'users', tone: pct(sum('enrolled'), quota) >= 90 ? 'good' : 'warn', value: `${sum('enrolled')}${quota ? `/${quota}` : ''}`, label: 'GV đã chọn / chỉ tiêu', sub: `${full}/${schools.length} trường đủ chỉ tiêu` },
      { k: 'todo', icon: 'edit', tone: nSt('assigned', 'returned') ? 'warn' : 'good', value: nSt('assigned', 'returned'), label: `Lượt chưa chốt danh sách · ${nSt('returned')} bị trả lại`, sub: `${nSt('approved', 'submitted')} đã chốt` },
      { icon: 'checkCircle', tone: 'good', value: sum('passed'), label: `GV Đạt · ${pct(sum('passed'), sum('enrolled'))}% · ${sum('certs')} chứng nhận`, sub: `Chuyên cần ${attAvg == null ? '—' : `${attAvg}%`} · ${sum('low_att')} GV vắng nhiều` },
    ]} />
    {err && <p className="msg" role="alert">{err}</p>}
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    <section className="panel" style={{ display: 'grid', gap: 10, marginTop: 14 }}>
      <div className="distfilter">
        <input placeholder="Tìm đợt, trường…" value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm đợt, trường" />
        <MultiSelect value={years} onChange={setYears} options={yearOpts} placeholder="Năm học" ariaLabel="Năm học" compact />
        {provOpts.length > 1 && <MultiSelect value={provs} onChange={v => { setProvs(v); setUnits([]) }} options={provOpts} placeholder="Tỉnh" ariaLabel="Tỉnh" compact />}
        {unitOpts.length > 1 && <MultiSelect value={units} onChange={setUnits} options={unitOpts} placeholder="Phòng / đơn vị" ariaLabel="Phòng / đơn vị quản lý" compact />}
        <MultiSelect value={sts} onChange={v => setSts(v as St[])} options={ST_OPTS.filter(([v]) => v) as [string, string][]} placeholder="Trạng thái danh sách" ariaLabel="Trạng thái danh sách" compact />
        {filtered && <button type="button" className="fclear" onClick={() => { setYears([]); setProvs([]); setUnits([]); setSts([]); setQ(''); setF('all') }}>Bỏ lọc</button>}
        <span className="sp" />
        <button type="button" onClick={excel} disabled={!shown.length}>Xuất Excel</button>
      </div>
    </section>
    <div style={{ marginTop: 14 }}><Tabs value={sec} onChange={setSec} items={[['track', 'Theo dõi tiến độ'], ['fb', 'Mức hài lòng', fbAll.n], ['eff', 'Năng lực Đạt trước / sau', eff.length]]} /></div>
    {sec === 'track' && alerts.length > 0 && <section className="panel monalerts" style={{ marginTop: 14 }}>
      <div className="monhead">
        <h3 style={{ margin: 0 }}>Cảnh báo ({alerts.length})</h3>
        <div className="monkinds" role="group" aria-label="Lọc theo loại cảnh báo">{KINDS.map(([k, l]) => { const n = alerts.filter(a => a.kind === k).length
          return <button key={k} type="button" className={`monkind ${k}${kind === k ? ' on' : ''}`} aria-pressed={kind === k} disabled={!n}
            onClick={() => { setKind(kind === k ? '' : k); toggle(true) }}><span aria-hidden="true">{ALERT_ICON[k]}</span><b>{n}</b>{l}</button> })}</div>
        <button type="button" className="linkbtn" aria-expanded={open} onClick={() => toggle(!open)}>{open ? 'Thu gọn ▴' : 'Mở rộng ▾'}</button>
      </div>
      {open && <><ul>{kindAlerts.slice(0, 12).map((a, i) => <li key={i} className={a.kind}><button type="button" onClick={() => setSchool(a.row.org_id)} title="Xem chi tiết trường">
        <span aria-hidden="true">{ALERT_ICON[a.kind]}</span><span title={`${a.row.plan_code ?? ''} · ${a.row.plan_name}`}>{a.text}</span></button></li>)}</ul>
      {kindAlerts.length > 12 && <button type="button" className="linkbtn" onClick={() => { setF('alert'); setView('plan') }}>Xem cả {kindAlerts.length} cảnh báo trong bảng</button>}</>}
    </section>}
    {sec === 'track' && <section className="panel" style={{ display: 'grid', gap: 10, marginTop: 14 }}>
      {!rows ? <p className="sub">Đang tải…</p> : multi && view === 'school'
        ? <DataTable id="mon-schools" fit rows={schools} rowKey={x => x.org_id} cols={schoolCols} noun="trường" empty={empty} onRow={x => setSchool(x.org_id)} left={viewSeg} />
        : multi && (view === 'unit' || view === 'province')
          ? <DataTable<G> id={'mon-' + view} fit rows={groups(view)} rowKey={g => g.key} cols={groupCols} noun={view === 'unit' ? 'đơn vị' : 'tỉnh'} empty={empty} onRow={g => pickGroup(g.key)} left={viewSeg} />
          : <DataTable id="mon-plans" fit rows={shown} rowKey={r => r.plan_id + r.org_id} cols={rowCols} noun="lượt giao" empty={empty} onRow={r => setSchool(r.org_id)} left={viewSeg} />}
    </section>}
    {sec === 'fb' && <section className="panel" style={{ display: 'grid', gap: 10, marginTop: 14 }} aria-label="Mức hài lòng sau đào tạo">
      <DataTable<{ r: Row; a: FbAgg }> id="mon-fb" fit rows={fbPlans} rowKey={x => x.r.plan_id} noun="đợt" empty="Chưa có phiếu: nhà giáo gửi phiếu ở trang khoá học khi khoá kết thúc."
        onRow={x => setFbPlan(fbPlan === x.r.plan_id ? null : x.r.plan_id)}
        left={fbAll.n ? <span>Trung bình chung <b>{score(fbAll.overall)}★</b> · {fbAll.n}/{fbAll.enrolled} GV đã gửi phiếu ({pct(fbAll.n, fbAll.enrolled)}%) · {fbAll.comments} góp ý</span> : undefined}
        cols={[
          { key: 'p', label: 'Đợt', fixed: true, text: x => x.r.plan_name, cell: x => <b title={`${x.r.plan_code ?? ''} · ${vnDate(x.r.starts_on)} – ${vnDate(x.r.ends_on)}`}>{x.r.plan_name}</b> },
          { key: 'n', label: 'Phiếu', text: x => String(x.a.n), cell: x => `${x.a.n}/${x.a.enrolled} (${pct(x.a.n, x.a.enrolled)}%)` },
          ...FB_CRIT.map(([k, l]) => ({ key: k, label: l, text: (x: { r: Row; a: FbAgg }) => String(x.a[k] ?? ''), cell: (x: { r: Row; a: FbAgg }) => x.a.n ? <Chip tone={chipTone(x.a[k])}>{score(x.a[k])}</Chip> : '—' })),
          { key: 'cm', label: 'Góp ý', text: x => String(x.a.comments), cell: x => x.a.comments ? `${x.a.comments} góp ý ›` : '—' },
        ]} />
      {fbPlan && <section className="panel" style={{ display: 'grid', gap: 8 }}><b>Góp ý · {fbPlans.find(x => x.r.plan_id === fbPlan)?.r.plan_name}</b><FeedbackComments planId={fbPlan} showOrg /></section>}
    </section>}
    {sec === 'eff' && <section className="panel" style={{ display: 'grid', gap: 10, marginTop: 14 }}>
      <DataTable<Eff> id="mon-eff" fitCols simple className="ttwrap" rows={eff} rowKey={e => e.competency} noun="năng lực" empty="Chưa có nhà giáo Đạt khoá đào tạo có năng lực đích." cols={[
        { key: 'n', label: 'Năng lực', fixed: true, w: '40%', text: e => e.competency_name, cell: e => e.competency_name },
        { key: 't', label: 'Số GV', text: e => String(e.teachers), cell: e => e.teachers },
        { key: 'b', label: 'Đạt trước', text: e => String(pctOf(e.before_pass, e.before_n) ?? ''), cell: e => e.before_n ? `${e.before_pass}/${e.before_n} · ${pctOf(e.before_pass, e.before_n)}%` : '—' },
        { key: 'a', label: 'Đạt sau', text: e => String(pctOf(e.after_pass, e.after_n) ?? ''), cell: e => e.after_n ? `${e.after_pass}/${e.after_n} · ${pctOf(e.after_pass, e.after_n)}%` : '—' },
        { key: 'd', label: 'Thay đổi', text: e => '', cell: e => { const b = pctOf(e.before_pass, e.before_n), a = pctOf(e.after_pass, e.after_n); const d = b != null && a != null ? a - b : null
          return d == null ? '—' : <Chip tone={d > 0 ? 'good' : d < 0 ? 'bad' : ''}>{d > 0 ? '+' : ''}{d} điểm %</Chip> } },
      ]} />
    </section>}
    {sel && <SchoolDetail s={sel} year={year} fb={fb} onClose={() => setSchool(null)} work={work} manage={manage}
      onWork={r => { setSchool(null); setDoing({ plan: r.plan_id, org: r.org_id }) }} onReview={review} />}
  </>
}

// Chi tiết một trường: số tổng quan, cảnh báo, từng kế hoạch được giao kèm việc cần làm, từng nhà giáo
function SchoolDetail({ s, year, fb, onClose, work, manage, onWork, onReview }: { s: School; year: string; fb: Map<string, Fb>; onClose: () => void; work: boolean; manage: boolean
  onWork: (r: Row) => void; onReview: (r: Row, ok: boolean) => void }) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(SCHOOL_OPEN_KEY) !== '0' } catch { return true } })
  const toggle = (v: boolean) => { setOpen(v); try { localStorage.setItem(SCHOOL_OPEN_KEY, v ? '1' : '0') } catch { /* bỏ qua */ } }
  const [cm, setCm] = useState<string | null>(null)
  const fbOf = (r: Row) => fbAgg([fb.get(r.plan_id + '|' + r.org_id)])
  return <Drawer title={`${s.org_name} · ${s.rows.length} đợt`} onClose={onClose}>
    <StatCards items={[
      { icon: 'users', value: `${s.enrolled}/${s.quota}`, label: 'GV đã chọn / chỉ tiêu' },
      { icon: 'calendar', tone: s.low_att ? 'warn' : '', value: s.att == null ? '—' : `${s.att}%`, label: 'Chuyên cần', sub: `${s.low_att} GV vắng nhiều` },
      { icon: 'checkCircle', tone: 'good', value: s.passed, label: `GV Đạt · ${pct(s.passed, s.enrolled)}%` },
      { icon: 'award', tone: 'good', value: s.certs, label: 'Chứng nhận đã cấp' },
    ]} />
    {s.alerts.length > 0 && <section className="monalerts" style={{ marginTop: 14 }}>
      <div className="monhead"><h3 style={{ margin: 0 }}>Cảnh báo ({s.alerts.length})</h3><AlertCounts alerts={s.alerts} />
        <button type="button" className="linkbtn" aria-expanded={open} onClick={() => toggle(!open)}>{open ? 'Thu gọn ▴' : 'Mở rộng ▾'}</button></div>
      {open && <ul>{s.alerts.map((a, i) => <li key={i} className={a.kind}><span aria-hidden="true">{ALERT_ICON[a.kind]}</span>
        <span title={`${a.row.plan_code ?? ''} · ${a.row.plan_name}`}>{a.text}</span></li>)}</ul>}
    </section>}
    <h3 style={{ margin: '16px 0 8px' }}>Theo từng đợt</h3>
    <DataTable<Row> id="mon-school-plans" fitCols simple noFoot className="ttwrap" rows={s.rows} rowKey={r => r.plan_id} noun="đợt"
      onRow={work ? onWork : undefined}
      rowMenu={r => { const todo = r.org_status === 'assigned' || r.org_status === 'returned'
        return [
          work && { label: todo ? 'Chọn nhà giáo' : 'Danh sách nhà giáo', onClick: () => onWork(r) },
          manage && (r.org_status === 'submitted' || r.org_status === 'approved') && { label: 'Trả lại danh sách', danger: true, onClick: () => onReview(r, false) },
          fbOf(r).comments > 0 && { label: cm === r.plan_id ? 'Ẩn góp ý' : `Xem ${fbOf(r).comments} góp ý`, onClick: () => setCm(cm === r.plan_id ? null : r.plan_id) },
        ].filter(Boolean) as { label: string; danger?: boolean; onClick: () => void }[] }}
      cols={[
        { key: 'p', label: 'Đợt', fixed: true, w: '34%', text: r => r.plan_name, cell: r => <b title={`${r.plan_code ?? ''} · ${vnDate(r.starts_on)} – ${vnDate(r.ends_on)} · Buổi đã chốt ${r.sessions_closed}/${r.sessions} · Học trực tuyến ${r.online_done}/${r.enrolled}`}>{r.plan_name}</b> },
        { key: 'st', label: 'Danh sách', text: r => ORG_ST[r.org_status]?.[0] ?? r.org_status, cell: r => <span className={'pill ' + (ORG_ST[r.org_status]?.[1] === 'good' ? 'good' : ORG_ST[r.org_status]?.[1] === 'bad' ? 'bad' : 'warn')}>{ORG_ST[r.org_status]?.[0] ?? r.org_status}</span> },
        { key: 'q', label: 'GV / chỉ tiêu', text: r => String(r.enrolled), cell: r => r.quota != null ? `${r.enrolled}/${r.quota}` : r.enrolled },
        { key: 'a', label: 'Chuyên cần', text: r => String(r.att_pct ?? ''), cell: r => <span className={r.low_att ? 'warnline' : undefined} title={r.low_att ? `${r.low_att} GV vắng nhiều` : undefined}>{r.att_pct == null ? '—' : `${num(r.att_pct)}%`}</span> },
        { key: 'k', label: 'Kết quả', text: r => String(r.passed), cell: r => `${r.passed} Đạt${r.failed ? ` · ${r.failed} chưa đạt` : ''}` },
        { key: 'c', label: 'Chứng nhận', text: r => String(r.certs), cell: r => r.certs },
        { key: 'fb', label: 'Hài lòng', text: r => '', cell: r => { const a = fbOf(r); return a.n ? `${score(a.overall)}★ · ${a.n}/${a.enrolled}` : '—' } },
      ]} />
    {cm && <section className="panel" style={{ marginTop: 10, display: 'grid', gap: 8 }}>
      <b>Góp ý của nhà giáo · {s.rows.find(r => r.plan_id === cm)?.plan_name}</b>
      <FeedbackComments planId={cm} orgId={s.org_id} /></section>}
    <SchoolTeachers orgId={s.org_id} year={year} />
  </Drawer>
}

// Từng nhà giáo của trường: chuyên cần, bài học, bài kiểm tra, sản phẩm, kết quả, chứng nhận (113)
type Metrics = { sessions: number; present: number; excused: number; att_pct: number | null; att_req: number; units: number; done: number
  tests: number; tests_passed: number; need_product: boolean; product_status: string | null
  ok_att: boolean; ok_tests: boolean; ok_units: boolean; ok_product: boolean; suggest: 'pass' | 'fail' }
type TRow = { plan_id: string; plan_code: string | null; plan_name: string; teacher_id: string; teacher_name: string; metrics: Metrics; result: string | null; cert: boolean }
const PROD: Record<string, string> = { submitted: 'đã nộp, chờ duyệt', accepted: 'đã duyệt', returned: 'bị trả lại' }
const missing = (m: Metrics) => [!m.ok_att && 'chuyên cần', !m.ok_units && 'nội dung', !m.ok_tests && 'bài kiểm tra', !m.ok_product && 'sản phẩm'].filter(Boolean).join(', ')
function SchoolTeachers({ orgId, year }: { orgId: string; year: string }) {
  const [rows, setRows] = useState<TRow[] | null>(null)
  const [err, setErr] = useState('')
  const [f, setF] = useState<'all' | 'att' | 'ready' | 'pass'>('all')
  useEffect(() => {
    supabase.rpc('training_monitor_teachers', { p_org: orgId, p_year: year || null }).then(({ data, error }) => {
      if (error) setErr(/schema cache|does not exist|Could not find/i.test(error.message) ? 'Hãy chạy migration 113 trên Supabase để xem từng nhà giáo.' : error.message)
      setRows((data as TRow[]) ?? [])
    })
  }, [orgId, year])
  const lowAtt = (r: TRow) => !r.metrics.ok_att
  const notReady = (r: TRow) => r.result !== 'pass' && r.metrics.suggest !== 'pass'
  const shown = (rows ?? []).filter(r => f === 'all' || (f === 'att' ? lowAtt(r) : f === 'ready' ? notReady(r) : r.result === 'pass'))
  const n = (k: 'att' | 'ready' | 'pass') => (rows ?? []).filter(r => k === 'att' ? lowAtt(r) : k === 'ready' ? notReady(r) : r.result === 'pass').length
  return <>
    <h3 style={{ margin: '16px 0 8px' }}>Từng nhà giáo{rows ? ` (${new Set(rows.map(r => r.teacher_id)).size})` : ''}</h3>
    {err && <p className="msg" role="alert">{err}</p>}
    {rows && rows.length > 0 && <div className="distfilter" style={{ marginBottom: 8 }}>{([['all', 'Tất cả', rows.length], ['att', 'Vắng nhiều', n('att')], ['ready', 'Chưa đủ điều kiện', n('ready')], ['pass', 'Đã Đạt', n('pass')]] as const)
      .map(([k, l, c]) => <button key={k} type="button" className={`distfchip${f === k ? ' on' : ''}`} onClick={() => setF(k)}>{l} ({c})</button>)}</div>}
    {!rows ? <p className="sub">Đang tải…</p> : <DataTable<TRow> id="mon-teachers" fitCols simple noFoot className="ttwrap" rows={shown} rowKey={r => r.plan_id + r.teacher_id} noun="nhà giáo"
      empty={rows.length ? 'Không có nhà giáo nào khớp.' : 'Trường chưa có nhà giáo ghi danh.'} cols={[
        { key: 'n', label: 'Nhà giáo', fixed: true, w: '30%', text: r => r.teacher_name, cell: r => <b title={`${r.plan_code ?? ''} · ${r.plan_name}`}>{r.teacher_name}</b> },
        { key: 'a', label: 'Chuyên cần', text: r => String(r.metrics.att_pct ?? ''), cell: r => { const m = r.metrics
          return <span className={m.ok_att ? undefined : 'warnline'} title={`${m.present}/${m.sessions - m.excused} buổi · cần ${m.att_req}%`}>{m.att_pct == null ? '—' : `${num(m.att_pct)}%`}</span> } },
        { key: 'u', label: 'Nội dung', text: r => String(r.metrics.done), cell: r => <span className={r.metrics.ok_units ? undefined : 'warnline'}>{r.metrics.done}/{r.metrics.units}</span> },
        { key: 't', label: 'Kiểm tra', text: r => String(r.metrics.tests_passed), cell: r => { const m = r.metrics
          return <span className={m.ok_tests ? undefined : 'warnline'} title={m.need_product ? `Sản phẩm: ${m.product_status ? PROD[m.product_status] ?? m.product_status : 'chưa nộp'}` : undefined}>{m.tests ? `${m.tests_passed}/${m.tests}` : '—'}</span> } },
        { key: 'k', label: 'Kết quả', text: r => r.result ?? r.metrics.suggest, cell: r => { const m = r.metrics
          return r.result === 'pass' ? <span className="pill good">Đạt{r.cert ? ' · có chứng nhận' : ''}</span> : r.result === 'fail' ? <span className="pill bad">Chưa đạt</span>
            : m.suggest === 'pass' ? <span className="pill good">Đủ điều kiện</span> : <span className="warnline" title={`Thiếu: ${missing(m)}`}>Thiếu: {missing(m)}</span> } },
      ]} />}
  </>
}

