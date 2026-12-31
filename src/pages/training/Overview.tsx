// Tổng quan phân hệ 2 · Đào tạo & đánh giá năng lực nhà giáo (19/12: cùng khuôn Tổng quan PH1, ph1/Overview.tsx).
// Thứ tự như PH1: hàng lọc (Năm học · Cấp · Tỉnh · Trường · Gói) → ô số → ai tham gia (gói, tỉnh › xã / phường, cấp × gói)
// → triển khai tới đâu (các bước của trường) + kết quả theo đợt → học liệu đào tạo (KDI) → việc cần làm (KDI) + trường cần hỗ trợ.
// Bấm thanh / bước / ô số lọc cả màn, mục đang lọc hiện ở hàng lọc để bỏ. Bảng chi tiết, xuất Excel ở Báo cáo đào tạo.
// Nguồn (không tính lại): training_report_ph2 (238: đợt × trường), training_plan_orgs (danh sách gửi / duyệt),
// teacher_training_state (227: đạt chuẩn của GV đang dạy STEM). Phạm vi theo quyền đọc: KDI mọi trường, Sở trường trực thuộc, trường trường mình.
import { useEffect, useMemo, useState } from 'react'
import { fetchAll, supabase } from '../../lib/supabase'
import { currentYear, shiftYear } from '../../lib/schoolPackages'
import { levelOf } from '../../lib/eduLevels'
import { MultiSelect } from '../../components/MultiSelect'
import { DataTable } from '../../components/DataTable'
import { BarRows, DashCard, Funnel, HeatGrid, MeterCard, MeterRow, StackCols, StatTiles } from '../../components/Dash'
import { needTrain, type ReadyRow, type ReadyState } from '../ppct/TeacherReady'
import { loadSchoolTraining, type SchoolTraining } from './TruongApDung'
import { isExpiring, nearFull, orgPacks } from './schoolPacks'

type Scope = 'kdi' | 'dept' | 'school'
type Rep = { plan_id: string; plan_name: string; year_name: string | null; starts_on: string | null; ends_on: string | null; closed: boolean
  org_id: string; org_name: string; level: string | null; province: string | null; ward: string | null; pkg_id: string | null; pkg_title: string | null
  record_mode: 'list' | 'count'; enrolled: number; passed: number; failed: number; certs: number }
type POrg = { plan_id: string; org_id: string; status: 'assigned' | 'submitted' | 'approved' | 'returned' }
type Issue = { kind: 'pick' | 'ready' | 'late' | 'expire' | 'full' | 'over' | 'nopack' | 'newer'; text: string; bad?: boolean }
type School = { org_id: string; name: string; issues: Issue[] }
type Task = { key: string; kind: string; title: string; sub: string; due: string; tone: 'bad' | 'warn' | ''; act: string; go: () => void; rank: number }
type Agg = { k: string; rs: Rep[]; schools: number; gv: number }

// 31/12: màu gói đào tạo gọn 3 tông (chủ đạo, xanh ngọc, vàng), gói thứ 4 trở đi lặp tông nhạt hơn
const COLORS = ['#13428a', '#0f766e', '#f59e0b', '#5b80bd', '#4fa39b', '#fbbf24', '#9fb5da', '#94cdc6']
const NOPKG = '_'
const WORST: ReadyState[] = ['none', 'failed', 'expired', 'noprog', 'learning', 'await', 'ok']   // như byTeacher (TeacherReady)
const pct = (a: number, b: number) => b ? Math.round(a * 100 / b) : 0
const num = (n: number) => n.toLocaleString('vi-VN')
const vn = (s: string | null) => s ? new Date(s + 'T00:00:00').toLocaleDateString('vi-VN') : '—'
const days = (s: string | null) => s ? Math.round((new Date(s + 'T00:00:00').getTime() - new Date(new Date().toDateString()).getTime()) / 864e5) : null
const tog = (set: (f: (x: string[]) => string[]) => void, k: string) => set(x => x.includes(k) ? x.filter(y => y !== k) : [...x, k])

/** Trang đích theo cổng (tên trang cũ, App.tsx đưa về đúng tab) */
type Dest = 'plans' | 'people' | 'results' | 'ready' | 'report' | 'lib' | 'packs' | 'orders'
const TO: Record<Scope, Record<Dest, string>> = {
  kdi: { plans: 'Kế hoạch & lịch đào tạo', people: 'Giáo viên tham gia đào tạo', results: 'Giám sát & kết quả đào tạo', ready: 'Đáp ứng chương trình', report: 'Báo cáo đào tạo', lib: 'Học liệu đào tạo', packs: 'Trường áp dụng đào tạo', orders: 'Đề xuất mua gói' },
  dept: { plans: 'Kế hoạch đào tạo', people: 'Giám sát đào tạo', results: 'Kết quả & chứng chỉ', ready: 'Đáp ứng chương trình', report: 'Báo cáo đào tạo', lib: 'Chương trình đào tạo', packs: 'Trường áp dụng đào tạo', orders: 'Đề xuất mua gói' },
  school: { plans: 'Kế hoạch đào tạo', people: 'Giáo viên tham gia đào tạo', results: 'Kết quả & chứng chỉ', ready: 'Đáp ứng chương trình', report: 'Báo cáo đào tạo', lib: 'Học liệu đào tạo', packs: 'Trường áp dụng đào tạo', orders: 'Đề xuất mua gói' },
}
/** Các bước triển khai đào tạo của một trường trong năm học (StepList, như Tiến độ triển khai PH1) */
// 242 (chốt 21/12): Chốt danh sách là ghi danh, gộp hai bước Gửi / Được duyệt
const STEPS = ['Được giao đợt đào tạo', 'Đã chốt danh sách giáo viên', 'Có giáo viên Đạt', 'GV dạy STEM đạt chuẩn đủ']

export function TrainingOverview({ scope, go }: { scope: Scope; go?: (page: string) => void }) {
  const kdi = scope === 'kdi'
  const [year, setYear] = useState(currentYear())
  const [rep, setRep] = useState<Rep[] | null>(null)
  const [orgs, setOrgs] = useState<POrg[]>([])
  const [packs, setPacks] = useState<SchoolTraining[]>([])
  const [orders, setOrders] = useState(0)
  const [ready, setReady] = useState<ReadyRow[] | null>(null)
  const [lib, setLib] = useState<{ mods: number; lessons: number; pub: number; codes: number; mapped: number } | null>(null)
  const [err, setErr] = useState('')
  const [fLv, setFLv] = useState<string[]>([])
  const [fProv, setFProv] = useState<string[]>([])
  const [fWard, setFWard] = useState<string[]>([])
  const [fOrg, setFOrg] = useState<string[]>([])
  const [fPkg, setFPkg] = useState<string[]>([])
  const [fStep, setFStep] = useState<number | null>(null)
  const [arch, setArch] = useState<Set<string>>(new Set())
  useEffect(() => {
    let off = false
    ;(async () => {
      const [r, o, pk, od, ar] = await Promise.all([
        supabase.rpc('training_report_ph2', { p_year: null }),
        fetchAll<POrg>(() => supabase.from('training_plan_orgs').select('plan_id, org_id, status') as any),
        loadSchoolTraining(),
        kdi ? supabase.from('package_orders').select('id', { count: 'exact', head: true }).eq('kind', 'training').eq('status', 'pending') : Promise.resolve({ count: 0 }),
        // 22/12: đợt Ngừng dùng không tính là đang triển khai (báo cáo vẫn giữ kết quả của đợt)
        supabase.from('training_plans').select('id').eq('pub_status', 'archived'),
      ])
      if (off) return
      setArch(new Set(((ar.data ?? []) as { id: string }[]).map(x => x.id)))
      setPacks(pk.rows); setOrders((od as { count: number | null }).count ?? 0)
      setErr(r.error ? (/does not exist|schema cache/i.test(r.error.message) ? 'Hãy chạy migration 238 trên Supabase.' : r.error.message) : '')
      setRep((r.data ?? []) as Rep[]); setOrgs((o.data ?? []) as POrg[])
    })()
    return () => { off = true }
  }, [])
  useEffect(() => {
    let off = false
    setReady(null)
    supabase.rpc('teacher_training_state', { p_year: year, p_org: null }).then(({ data }) => { if (!off) setReady((data ?? []) as ReadyRow[]) })
    return () => { off = true }
  }, [year])
  // Học liệu đào tạo (KDI): mô-đun, bài học đã ban hành của các gói đang dùng; tiêu chí đã ghép năng lực (240)
  useEffect(() => {
    if (!kdi) return
    let off = false
    ;(async () => {
      const p = await supabase.from('training_programs').select('id').eq('is_package', true).eq('status', 'published')
      const ids = ((p.data ?? []) as { id: string }[]).map(x => x.id)
      const [u, c] = await Promise.all([
        ids.length ? fetchAll(() => supabase.from('training_program_units').select('id, source_id, parent_id, kind, les_version').in('program_id', ids) as any) : { data: [], error: null },
        supabase.from('training_competency_codes').select('comp_key').eq('active', true),
      ])
      if (off) return
      // 22/12: gói giữ bản sao mô-đun / bài của kho (source_id, 220) → đếm theo bản gốc, mô-đun dùng ở 2 gói chỉ tính 1 lần
      const seen = new Set<string>()
      const us = ((u.data ?? []) as { id: string; source_id: string | null; parent_id: string | null; kind: string; les_version: number | null }[])
        .filter(x => { const k = x.source_id ?? x.id; if (seen.has(k)) return false; seen.add(k); return true })
      const cs = (c.data ?? []) as { comp_key: string | null }[]
      const les = us.filter(x => x.parent_id && x.kind === 'content')
      setLib({ mods: us.filter(x => !x.parent_id).length, lessons: les.length, pub: les.filter(x => x.les_version).length, codes: cs.length, mapped: cs.filter(x => x.comp_key).length })
    })()
    return () => { off = true }
  }, [kdi])

  // Đợt chưa ghi năm học: lấy theo ngày bắt đầu; chưa có cả ngày thì tính vào mọi năm (không để mất đợt)
  const yearOf = (r: Rep) => r.year_name ?? (r.starts_on ? currentYear(new Date(r.starts_on + 'T00:00:00')) : null)
  const inYear = useMemo(() => (rep ?? []).filter(r => { const y = yearOf(r); return y == null || y === year }), [rep, year])
  const prov = (r: Rep) => r.province ?? 'Chưa rõ tỉnh'
  const ward = (r: Rep) => r.ward ?? 'Chưa ghi xã / phường'
  const lvName = (c: string | null) => (c && levelOf(c)?.name) || 'Chưa ghi cấp'
  // Gói theo tên gói đào tạo (đợt và gói của trường cùng một danh sách để lọc chung)
  const pkgKey = (r: Rep) => r.pkg_title ?? NOPKG
  const pkgs = useMemo(() => { const m = new Map<string, string>(); inYear.forEach(r => m.set(pkgKey(r), r.pkg_title ?? 'Chương trình khác (không phải gói)')); packs.forEach(p => m.set(p.title, p.title)); return [...m] }, [inYear, packs])
  const pkgName = (k: string) => pkgs.find(p => p[0] === k)?.[1] ?? k
  const pkgColor = (k: string) => k === NOPKG ? '#94a3b8' : COLORS[Math.max(0, pkgs.findIndex(p => p[0] === k)) % COLORS.length]
  const orgName = new Map(inYear.map(r => [r.org_id, r.org_name]))
  const orgOf = new Map(inYear.map(r => [r.org_id, r]))

  // Đạt chuẩn: mỗi GV một trạng thái kém nhất, theo trường
  const tByOrg = useMemo(() => {
    const m = new Map<string, Map<string, ReadyState>>()
    for (const r of ready ?? []) { const t = m.get(r.org_id) ?? new Map<string, ReadyState>(); const c = t.get(r.teacher_id)
      if (!c || WORST.indexOf(r.state) < WORST.indexOf(c)) t.set(r.teacher_id, r.state); m.set(r.org_id, t) }
    return m
  }, [ready])
  const yearPlans = new Set(inYear.map(r => r.plan_id))
  const yOrgs = orgs.filter(o => yearPlans.has(o.plan_id))
  // Bước của từng trường có đợt trong năm. Đợt ghi theo số lượng (cũ, trước 239) tính là đã chốt.
  const stepOf = (org: string) => {
    const os = yOrgs.filter(o => o.org_id === org), rs = inYear.filter(r => r.org_id === org)
    const list = rs.some(r => r.record_mode === 'list')
    const t = tByOrg.get(org), tt = t ? [...t.values()].filter(s => s !== 'noprog') : []
    return [rs.length > 0,
      !list || os.some(o => o.status === 'submitted' || o.status === 'approved') || rs.some(r => r.enrolled > 0),
      rs.some(r => r.passed > 0),
      tt.length > 0 && !tt.some(needTrain)]
  }
  const geo = (r: Rep) => (!fLv.length || fLv.includes(lvName(r.level))) && (!fProv.length || fProv.includes(prov(r))) && (!fWard.length || fWard.includes(ward(r)))
    && (!fOrg.length || fOrg.includes(r.org_id)) && (!fPkg.length || fPkg.includes(pkgKey(r)))
  const shown = inYear.filter(r => geo(r) && (fStep == null || !stepOf(r.org_id)[fStep]))
  const orgSet = new Set(shown.map(r => r.org_id))
  const oneProv = new Set(inYear.map(prov)).size <= 1
  const oneSchool = scope === 'school' || new Set(inYear.map(r => r.org_id)).size <= 1
  const anyGeo = fLv.length + fProv.length + fWard.length + fPkg.length > 0 || fStep != null

  // Đợt
  const plans = useMemo(() => {
    const m = new Map<string, { id: string; name: string; ends: string | null; closed: boolean; enrolled: number; passed: number; schools: number }>()
    for (const r of shown) { const a = m.get(r.plan_id) ?? { id: r.plan_id, name: r.plan_name, ends: r.ends_on, closed: r.closed, enrolled: 0, passed: 0, schools: 0 }
      a.enrolled += r.enrolled; a.passed += r.passed; a.schools++; m.set(r.plan_id, a) }
    return [...m.values()].sort((a, b) => Number(a.closed) - Number(b.closed) || (a.ends ?? '').localeCompare(b.ends ?? ''))
  }, [shown])
  const running = plans.filter(p => !p.closed && !arch.has(p.id))
  const enrolled = shown.reduce((a, r) => a + r.enrolled, 0), passed = shown.reduce((a, r) => a + r.passed, 0)
  // GV đang dạy STEM của các trường đang lọc (đạt chuẩn tính theo phân công dạy, không theo đợt)
  const tAll = [...tByOrg.entries()].filter(([o]) => (!fOrg.length || fOrg.includes(o)) && (!anyGeo || orgSet.has(o)))
    .flatMap(([, t]) => [...t.values()]).filter(s => s !== 'noprog')
  const tOk = tAll.filter(s => s === 'ok').length, tNeed = tAll.filter(needTrain).length

  // Gói đào tạo của trường (21/12): trường trong phạm vi = có đợt trong năm, có gói, hoặc có GV dạy STEM; lọc theo cùng bộ lọc của màn
  const packOk = (p: SchoolTraining) => (!fLv.length || fLv.includes(lvName(p.level))) && (!fProv.length || fProv.includes(p.province_name ?? 'Chưa rõ tỉnh'))
    && (!fWard.length || (!!orgOf.get(p.org_id) && fWard.includes(ward(orgOf.get(p.org_id)!)))) && (!fOrg.length || fOrg.includes(p.org_id)) && (!fPkg.length || fPkg.includes(p.title))
  const pShown = packs.filter(packOk)
  const op = orgPacks(pShown)
  const noPkgFilter = !fPkg.length && fStep == null
  const scopeOrgs = new Set([...orgSet, ...pShown.map(p => p.org_id), ...(noPkgFilter && !fLv.length && !fProv.length && !fWard.length ? [...tByOrg.keys()].filter(o => !fOrg.length || fOrg.includes(o)) : [])])
  const pOrgs = [...scopeOrgs].filter(o => op.get(o)?.live.length)
  const noPack = [...scopeOrgs].filter(o => !op.get(o)?.live.length)
  const liveP = pShown.filter(p => p.state === 'live')
  const seats = liveP.reduce((a, p) => a + (p.seats ?? 0), 0), used = liveP.reduce((a, p) => a + (p.seats ? p.seats_used ?? 0 : 0), 0)
  const expiringOrgs = new Set(liveP.filter(isExpiring).map(p => p.org_id))
  // 261: vượt số GV theo hợp đồng (ghi danh chỉ cảnh báo, không chặn) tách khỏi "Sắp đủ"
  const overP = liveP.filter(p => !!p.seats && (p.seats_used ?? 0) > p.seats), overOrgs = new Set(overP.map(p => p.org_id))
  const fullOrgs = new Set(liveP.filter(p => nearFull(p) && !overOrgs.has(p.org_id)).map(p => p.org_id))
  const newerOrgs = new Set(liveP.filter(p => p.latest_no != null && p.latest_no > p.version_no).map(p => p.org_id))
  const noPackGv = noPack.reduce((a, o) => a + [...(tByOrg.get(o)?.values() ?? [])].filter(x => x === 'noprog').length, 0)
  const noPackTeach = noPack.filter(o => [...(tByOrg.get(o)?.values() ?? [])].some(x => x === 'noprog'))
  const byPack = [...new Set(liveP.map(p => p.title))].map(t => { const ps = liveP.filter(p => p.title === t)
    return { t, live: new Set(ps.filter(p => !isExpiring(p)).map(p => p.org_id)).size, exp: new Set(ps.filter(isExpiring).map(p => p.org_id)).size,
      seats: ps.reduce((a, p) => a + (p.seats ?? 0), 0), used: ps.reduce((a, p) => a + (p.seats ? p.seats_used ?? 0 : 0), 0) } })
    .sort((a, b) => b.live + b.exp - a.live - a.exp)
  // 21/12: ô "Gói đào tạo" của một trường chỉ ở cổng trường hoặc khi lọc đúng một trường; KDI / Sở luôn đếm "Trường có gói" theo mọi trường
  // (trước đây KDI chỉ có một trường có đợt trong năm thì hiện gói của trường đó, lệch với việc "Gia hạn gói cho N trường")
  const packOne = scope === 'school' || scopeOrgs.size <= 1
  const myPack = packOne ? liveP[0] : undefined

  // Trường cần hỗ trợ: chưa gửi danh sách, GV dạy STEM chưa đạt chuẩn, đợt đã hết hạn chưa có kết quả
  const schools: School[] = [...new Set([...orgSet, ...pOrgs, ...noPackTeach, ...[...tByOrg.keys()].filter(o => (!fOrg.length || fOrg.includes(o)) && (!anyGeo || orgSet.has(o)))])].map(o => {
    const iss: Issue[] = []
    const pick = yOrgs.filter(x => x.org_id === o && (x.status === 'assigned' || x.status === 'returned')).length
    if (pick) iss.push({ kind: 'pick', text: `${pick} đợt chưa gửi danh sách` })
    const t = tByOrg.get(o), nd = t ? [...t.values()].filter(needTrain).length : 0
    if (nd) iss.push({ kind: 'ready', text: `${nd} GV chưa đạt chuẩn` })
    const late = new Set(shown.filter(r => r.org_id === o && !r.closed && (days(r.ends_on) ?? 1) < 0 && r.passed + r.failed < r.enrolled).map(r => r.plan_id)).size
    if (late) iss.push({ kind: 'late', text: `${late} đợt quá hạn nhập kết quả`, bad: true })
    if (expiringOrgs.has(o)) iss.push({ kind: 'expire', text: 'Gói hết hạn năm học này' })
    if (overOrgs.has(o)) iss.push({ kind: 'over', text: 'Vượt số GV theo hợp đồng', bad: true })
    if (fullOrgs.has(o)) iss.push({ kind: 'full', text: 'Sắp đủ số GV theo hợp đồng', bad: true })
    if (noPackTeach.includes(o)) iss.push({ kind: 'nopack', text: 'Dạy STEM, chưa có gói đào tạo' })
    if (newerOrgs.has(o)) iss.push({ kind: 'newer', text: 'Có phiên bản gói mới' })
    return { org_id: o, name: orgName.get(o) ?? packs.find(p => p.org_id === o)?.org_name ?? 'Trường chưa có đợt', issues: iss }
  }).filter(s => s.issues.length).sort((a, b) => Number(b.issues.some(i => i.bad)) - Number(a.issues.some(i => i.bad)) || b.issues.length - a.issues.length)
  const open = (k: Dest) => () => go?.(TO[scope][k])
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  // Phân bố
  const sum = (keyOf: (r: Rep) => string): Agg[] => {
    const m = new Map<string, Rep[]>(); for (const r of shown) m.set(keyOf(r), [...(m.get(keyOf(r)) ?? []), r])
    return [...m.entries()].map(([k, rs]) => ({ k, rs, schools: new Set(rs.map(r => r.org_id)).size, gv: rs.reduce((a, r) => a + r.enrolled, 0) }))
      .sort((a, b) => b.gv - a.gv || a.k.localeCompare(b.k, 'vi'))
  }
  const parts = (rs: Rep[]) => pkgs.map(([k]) => ({ v: rs.filter(r => pkgKey(r) === k).reduce((a, r) => a + r.enrolled, 0), color: pkgColor(k), title: pkgName(k) }))
  const legend = pkgs.filter(([k]) => shown.some(r => pkgKey(r) === k)).map(([k, l]) => ({ label: l, color: pkgColor(k) }))
  const drill = oneProv || fProv.length === 1
  const byPkg = sum(pkgKey), byArea = sum(drill ? ward : prov), byLv = sum(r => lvName(r.level))
  const mx = (l: Agg[]) => Math.max(1, ...l.map(a => a.gv))
  // 22/12: tính trên mọi trường có gói đào tạo (không chỉ trường đã có đợt), để bước "Được giao đợt" thấy trường chưa được giao
  const stepOrgs = [...new Set([...inYear.filter(geo).map(r => r.org_id), ...pOrgs])]
  const stepN = STEPS.map((label, i) => ({ label, n: stepOrgs.filter(o => stepOf(o)[i]).length }))

  // Việc cần làm (KDI), như PH1
  const tasks: Task[] = []
  const late = plans.filter(p => !p.closed && (days(p.ends) ?? 1) < 0 && p.passed < p.enrolled)
  const soon = running.filter(p => { const d = days(p.ends); return d != null && d >= 0 && d <= 14 })
  if (late.length) tasks.push({ key: 'rs', kind: 'Kết quả', title: `Nhập kết quả ${late.length} đợt đã hết hạn`, sub: late.map(p => p.name).join(', '),
    due: `Quá hạn từ ${vn(late.map(p => p.ends!).sort()[0])}`, tone: 'bad', act: 'Nhập', go: open('results'), rank: 0 })
  if (soon.length) tasks.push({ key: 'sn', kind: 'Kết thúc', title: `${soon.length} đợt kết thúc trong 2 tuần`, sub: soon.map(p => `${p.name} (${vn(p.ends)})`).join(', '),
    due: vn(soon[0].ends), tone: 'warn', act: 'Xem', go: open('plans'), rank: 2 })
  if (tNeed) tasks.push({ key: 'nd', kind: 'Đạt chuẩn', title: `Lập đợt cho ${tNeed} giáo viên chưa đạt chuẩn`, sub: 'Giáo viên đang dạy STEM chưa đào tạo, chưa đạt hoặc chứng nhận hết hạn',
    due: `Năm học ${year.replace('-', '–')}`, tone: 'warn', act: 'Lập đợt', go: open('ready'), rank: 1 })
  if (lib && lib.lessons > lib.pub) tasks.push({ key: 'lib', kind: 'Học liệu', title: `Ban hành ${lib.lessons - lib.pub} nội dung của gói đang dùng`, sub: `${lib.pub}/${lib.lessons} nội dung đã ban hành`,
    due: '—', tone: '', act: 'Mở', go: open('lib'), rank: 3 })
  if (lib && lib.codes > lib.mapped) tasks.push({ key: 'cd', kind: 'Năng lực', title: `Ghép ${lib.codes - lib.mapped} tiêu chí vào năng lực`, sub: 'Chương trình đào tạo › Khung năng lực › Tiêu chí',
    due: '—', tone: '', act: 'Mở', go: () => go?.('Danh mục năng lực'), rank: 4 })
  if (expiringOrgs.size) tasks.push({ key: 'ex', kind: 'Gia hạn', title: `Gia hạn gói đào tạo cho ${expiringOrgs.size} trường`, sub: 'Gói đang dùng hết hạn trong năm học này',
    due: `Hết năm học ${currentYear().replace('-', '–')}`, tone: 'warn', act: 'Xem', go: open('packs'), rank: 1 })
  if (overOrgs.size) tasks.push({ key: 'ov', kind: 'Vượt số suất', title: `${overOrgs.size} trường vượt số GV theo hợp đồng`,
    sub: overP.map(p => `${p.org_name}: ${p.seats_used}/${p.seats}`).join(', '), due: 'Cần làm ngay', tone: 'bad', act: 'Xem', go: open('packs'), rank: 0 })
  if (fullOrgs.size) tasks.push({ key: 'fu', kind: 'Sắp đủ GV', title: `${fullOrgs.size} trường còn dưới 10% số GV theo hợp đồng`, sub: 'Cần bổ sung hợp đồng nếu trường cử thêm giáo viên',
    due: 'Cần làm ngay', tone: 'bad', act: 'Xem', go: open('packs'), rank: 0 })
  if (noPackTeach.length) tasks.push({ key: 'np', kind: 'Chưa có gói', title: `${noPackTeach.length} trường dạy STEM chưa có gói đào tạo · ${noPackGv} GV`, sub: 'Giáo viên đang dạy STEM chưa có gói đào tạo để đạt chuẩn',
    due: '—', tone: 'warn', act: 'Xem', go: open('ready'), rank: 2 })
  if (orders) tasks.push({ key: 'od', kind: 'Đề xuất', title: `Duyệt ${orders} đề xuất gói đào tạo của trường`, sub: 'Trường / Sở đã gửi đề xuất', due: '—', tone: '', act: 'Mở', go: open('orders'), rank: 2 })
  if (newerOrgs.size) tasks.push({ key: 'nv', kind: 'Phiên bản', title: `${newerOrgs.size} trường có thể chuyển lên phiên bản gói mới`, sub: 'Gói đào tạo đã ban hành bản mới, trường còn dùng bản cũ',
    due: '—', tone: '', act: 'Xem', go: open('packs'), rank: 3 })
  tasks.sort((a, b) => a.rank - b.rank)
  const filtered = fLv.length + fProv.length + fWard.length + fOrg.length + fPkg.length + (fStep != null ? 1 : 0)

  if (!rep) return err ? <p className="msg">{err}</p> : <p className="sub">Đang tải…</p>
  return <div className="dash">
    <div className="dash-flt">
      <select aria-label="Năm học" value={year} onChange={e => setYear(e.target.value)}>
        {[1, 0, -1].map(o => { const y = shiftYear(currentYear(), o); return <option key={y} value={y}>Năm học {y.replace('-', '–')}</option> })}</select>
      <MultiSelect value={fLv} onChange={setFLv} options={[...new Set(inYear.map(r => lvName(r.level)))].map(l => [l, l] as [string, string])} placeholder="Cấp học" ariaLabel="Cấp học" compact />
      {!oneProv && <MultiSelect value={fProv} onChange={v => { setFProv(v); setFWard([]) }} options={[...new Set(inYear.map(prov))].sort((a, b) => a.localeCompare(b, 'vi')).map(p => [p, p] as [string, string])} placeholder="Tỉnh / Thành phố" ariaLabel="Tỉnh / Thành phố" compact />}
      {!oneSchool && <MultiSelect value={fOrg} onChange={setFOrg} options={[...orgName].sort((a, b) => a[1].localeCompare(b[1], 'vi')).map(([k, v]) => [k, v] as [string, string])} placeholder="Trường" ariaLabel="Trường" compact />}
      <MultiSelect value={fPkg} onChange={setFPkg} options={pkgs.map(([k, l]) => [k, l] as [string, string])} placeholder="Gói đào tạo" ariaLabel="Gói đào tạo" compact />
      {fWard.map(w => <span key={w} className="chip">{w}<button type="button" aria-label="Bỏ lọc" onClick={() => tog(setFWard, w)}>×</button></span>)}
      {fStep != null && <span className="chip">Chưa: {STEPS[fStep].toLowerCase()}<button type="button" aria-label="Bỏ lọc" onClick={() => setFStep(null)}>×</button></span>}
      {filtered > 0 && <button type="button" className="linkbtn" onClick={() => { setFLv([]); setFProv([]); setFWard([]); setFOrg([]); setFPkg([]); setFStep(null) }}>Bỏ lọc</button>}
    </div>
    {err && <p className="msg" role="alert">{err}</p>}
    <StatTiles items={[
      packOne
        ? { label: 'Gói đào tạo', value: myPack ? (isExpiring(myPack) ? 'Sắp hết hạn' : 'Đang dùng') : 'Chưa có gói', sub: myPack ? `${myPack.title} · đến ${(myPack.to_year ?? '').replace('-', '–')}` : 'Đề xuất gói đào tạo ›',
            tone: !myPack ? 'bad' : isExpiring(myPack) ? 'warn' : undefined, onClick: open(myPack ? 'packs' : 'orders') }
        : { label: 'Trường có gói đào tạo', value: `${pOrgs.length}/${scopeOrgs.size}`, sub: noPack.length ? `${noPack.length} trường chưa có gói` : 'mọi trường đã có gói',
            tone: noPack.length ? 'warn' : 'good', onClick: open('packs') },
      { label: 'Giáo viên theo hợp đồng', value: seats ? `${num(used)}/${num(seats)}` : num(used), sub: seats ? `đã tham gia · còn ${num(Math.max(0, seats - used))}` : 'đã tham gia · không giới hạn',
        tone: fullOrgs.size ? 'warn' : undefined, onClick: open('packs') },
      { label: 'Đợt đào tạo', value: plans.length, unit: 'đợt', sub: `${running.length} đang triển khai · ${num(enrolled)} lượt GV`, onClick: open('plans') },
      { label: 'Tỉ lệ đạt', ring: enrolled ? { pct: pct(passed, enrolled) } : null, value: enrolled ? `${pct(passed, enrolled)}%` : '—', sub: `${num(passed)} Đạt`, tone: !enrolled ? undefined : pct(passed, enrolled) >= 80 ? 'good' : pct(passed, enrolled) >= 50 ? 'warn' : 'bad', onClick: open('results') },
      { label: 'Giáo viên đạt chuẩn', ring: ready && tAll.length ? { pct: pct(tOk, tAll.length) } : null, value: ready ? (tAll.length ? `${tOk}/${tAll.length}` : '—') : '…', sub: tAll.length ? (tNeed ? `${tNeed} cần đào tạo` : 'đủ chuẩn') : 'GV đang dạy STEM',
        tone: !tAll.length ? undefined : tNeed ? 'warn' : 'good', onClick: open('ready') },
      oneSchool
        ? { label: 'Việc cần xử lý', value: schools.reduce((a, s) => a + s.issues.length, 0), unit: 'việc', tone: schools.length ? 'bad' : undefined, onClick: schools.length ? () => jump('ph2-help') : undefined }
        : { label: 'Gói sắp hết hạn', value: expiringOrgs.size, unit: 'trường', sub: 'hết năm học này', tone: expiringOrgs.size ? 'warn' : undefined, onClick: open('packs') },
    ]} />
    {/* 21/12: Gói đào tạo của trường (tab Trường áp dụng): mỗi gói một dòng — trường đang dùng / sắp hết hạn, GV đã tham gia / GV theo hợp đồng */}
    {!packOne && byPack.length > 0 && <DashCard title="Gói đào tạo của trường" right={`${pOrgs.length} trường · ${byPack.length} gói`}
      info="Gói đào tạo KDI đã gán cho trường (Chương trình đào tạo › Trường áp dụng). Trường: đang dùng (xanh), hết hạn trong năm học này (vàng). Giáo viên theo hợp đồng: số GV đã tham gia đợt của gói / số GV trường được đào tạo theo hợp đồng (hợp đồng không giới hạn không tính). Bấm một gói để lọc cả màn.">
      {/* 31/12: mỗi gói một thẻ, chia đều hàng: số trường | GV đã tham gia / GV theo hợp đồng (thanh mảnh); nhãn sắp hết hạn; bấm thẻ để lọc */}
      <MeterRow count={byPack.length} sel={byPack.some(p => fPkg.includes(p.t))}>
        {byPack.map(p => <MeterCard key={p.t} title={p.t} dot={pkgColor(p.t)} on={fPkg.includes(p.t)} onClick={() => tog(setFPkg, p.t)}
          lead={{ value: p.live + p.exp, label: 'trường' }} badge={p.exp ? <span className="pill warn">{p.exp} sắp hết hạn</span> : undefined}
          value={p.used} of={p.seats} unit={p.seats ? 'GV đã tham gia / theo hợp đồng' : 'GV đã tham gia · không giới hạn'} tone={p.used > p.seats ? 'bad' : 'good'} />)}
      </MeterRow>
    </DashCard>}
    {/* Thứ tự như PH1: ai tham gia (gói, địa bàn, cấp) → triển khai tới đâu → kết quả → học liệu (KDI) → việc cần làm, trường cần hỗ trợ */}
    {!oneSchool && <div className="dash-row" style={{ gridTemplateColumns: '1fr 1fr' }}>
      <DashCard title={drill ? `Phân bố theo xã / phường${fProv.length === 1 ? ' · ' + fProv[0] : ''}` : 'Phân bố theo tỉnh'}
        right={fProv.length === 1 && !oneProv ? <button type="button" className="linkbtn" onClick={() => { setFProv([]); setFWard([]) }}>‹ Tất cả tỉnh</button> : `${orgSet.size} trường`}
        info="Lượt giáo viên theo địa bàn của trường, chia màu theo gói. Bấm một tỉnh để xem theo xã / phường; bấm xã / phường để lọc.">
        <BarRows max={mx(byArea)} legend={legend} rows={byArea.map(a => ({ key: a.k, label: a.k, on: (drill ? fWard : fProv).includes(a.k),
          onClick: () => drill ? tog(setFWard, a.k) : setFProv([a.k]), parts: parts(a.rs), right: `${a.schools} trường` }))} />
      </DashCard>
      <DashCard title="Phân bố theo cấp × gói" right="lượt GV" info="Lượt giáo viên theo cấp học của trường và gói. Ô càng đậm càng nhiều giáo viên. Bấm tên cấp, tên gói hoặc một ô để lọc.">
        {/* 31/12: bảng nhiệt cấp × gói (như PH1) */}
        <HeatGrid rows={byLv.map(a => ({ key: a.k, label: a.k }))} cols={legend.map(l => ({ key: pkgs.find(p => p[1] === l.label)?.[0] ?? l.label, label: l.label, color: l.color }))} fmt={num}
          val={(l, k) => byLv.find(a => a.k === l)?.rs.filter(r => pkgKey(r) === k).reduce((a, r) => a + r.enrolled, 0) ?? 0}
          isOn={(l, k) => fLv.includes(l) && fPkg.includes(k)} onRow={l => tog(setFLv, l)} onCol={k => tog(setFPkg, k)}
          onCell={(l, k) => { const on = fLv.length === 1 && fLv[0] === l && fPkg.length === 1 && fPkg[0] === k; setFLv(on ? [] : [l]); setFPkg(on ? [] : [k]) }} />
      </DashCard>
    </div>}
    <div className="dash-row" style={{ gridTemplateColumns: '1fr 1.4fr' }}>
      <DashCard title="Tiến độ triển khai" info="Số trường đã qua từng bước trong năm học: được giao đợt → gửi danh sách giáo viên → được duyệt → có giáo viên Đạt → giáo viên đang dạy STEM đạt chuẩn đủ. Bấm &quot;N trường chưa&quot; để chỉ xem các trường đó.">
        {stepOrgs.length ? <Funnel total={stepOrgs.length} unit="trường " steps={stepN} on={fStep} onPick={i => setFStep(fStep === i ? null : i)} /> : <p className="sub">Chưa có trường nào được giao đợt trong năm học này.</p>}
      </DashCard>
      <DashCard title="Kết quả theo đợt" right={`${plans.length} đợt`} info="Mỗi cột là một đợt, xếp theo ngày kết thúc (ghi dưới tên đợt). Cột cao = số giáo viên của đợt, phần xanh lục là Đạt, số trên cột là tỉ lệ đạt. Bấm một cột để mở Tổ chức đào tạo.">
        {/* 31/12: cột đứng chồng theo thời gian (ngày kết thúc), phần xanh lục = Đạt, số trên cột = tỉ lệ đạt */}
        {plans.length ? <StackCols onPick={open('plans')} cols={[...plans].sort((a, b) => (a.ends ?? '9').localeCompare(b.ends ?? '9')).map(p => ({ key: p.id, label: p.name,
          sub: p.ends ? p.ends.slice(8, 10) + '/' + p.ends.slice(5, 7) : '', a: p.passed, b: Math.max(0, p.enrolled - p.passed) }))} />
          : <p className="sub">Không có đợt nào trong năm học này.</p>}
      </DashCard>
    </div>
    {kdi && lib && <DashCard title="Tình hình học liệu đào tạo" info="Học liệu của các gói đào tạo đang dùng: nội dung đã ban hành; tiêu chí năng lực đã ghép vào khung năng lực nhà giáo. Bấm để mở chỗ xử lý.">
      {/* 31/12: hai thẻ số có thanh mảnh; phần còn thiếu ghi đỏ, bấm mở chỗ xử lý */}
      <MeterRow count={2}>
        <MeterCard title="Nội dung đã ban hành" value={lib.pub} of={lib.lessons} unit="nội dung" onClick={open('lib')} tone={lib.pub >= lib.lessons ? 'good' : 'warn'}
          sub={<>{lib.mods} mô-đun · {lib.lessons > lib.pub ? <span className="bad">{lib.lessons - lib.pub} chưa ban hành ›</span> : <span className="ok">✓ đủ</span>}</>} />
        <MeterCard title="Tiêu chí đã ghép năng lực" value={lib.mapped} of={lib.codes} unit="tiêu chí" onClick={() => go?.('Chương trình đào tạo')} tone={lib.mapped >= lib.codes ? 'good' : 'warn'}
          sub={lib.codes > lib.mapped ? <span className="bad">{lib.codes - lib.mapped} tiêu chí chưa ghép ›</span> : <span className="ok">✓ đủ</span>} />
      </MeterRow>
    </DashCard>}
    {kdi && <DashCard title="Việc cần làm" right={`${tasks.length} việc`} info="Gom từ số liệu của màn theo bộ lọc; việc gấp lên đầu. Bấm một dòng để mở đúng chỗ xử lý.">
      <DataTable<Task> id="ph2-tasks" className="ttwrap" fitCols simple noFoot noTools rows={tasks} rowKey={t => t.key} noun="việc" onRow={t => t.go()} empty="Không có việc nào cần làm."
        cols={[
          { key: 'k', label: 'Loại việc', w: '12%', text: t => t.kind, cell: t => <span className="pill">{t.kind}</span> },
          { key: 't', label: 'Việc', fixed: true, text: t => t.title, cell: t => <span className="dash-task"><b>{t.title}</b><small title={t.sub}>{t.sub}</small></span> },
          { key: 'd', label: 'Hạn', w: '18%', text: t => t.due, cell: t => <span className={t.tone ? 'dash-due ' + t.tone : 'sub'}>{t.due}</span> },
          { key: 'a', label: '', w: '9%', text: t => t.act, cell: t => <span className="linkbtn">{t.act} ›</span> },
        ]} />
    </DashCard>}
    <DashCard id="ph2-help" title={oneSchool ? 'Việc cần xử lý' : 'Trường cần hỗ trợ'} right={oneSchool ? `${schools.reduce((a, s) => a + s.issues.length, 0)} việc` : `${schools.length} trường`}
      info="Chưa gửi danh sách giáo viên cho đợt được giao, có giáo viên đang dạy STEM chưa đạt chuẩn, có đợt đã hết hạn mà chưa có kết quả, gói hết hạn năm học này, sắp đủ số giáo viên theo hợp đồng, dạy STEM mà chưa có gói đào tạo, hoặc có phiên bản gói mới. Bấm dòng để mở chỗ xử lý.">
      <DataTable<School> id={'ph2-help-' + scope} className="ttwrap" fitCols simple noFoot noTools rows={schools} rowKey={s => s.org_id} noun="trường" empty={oneSchool ? 'Không có việc nào cần xử lý.' : 'Không có trường nào cần hỗ trợ.'}
        onRow={s => { const k = s.issues[0]?.kind; (k === 'ready' || k === 'nopack' ? open('ready') : k === 'late' ? open('results') : k === 'expire' || k === 'full' || k === 'over' || k === 'newer' ? open(scope === 'school' && k !== 'newer' ? 'orders' : 'packs') : open(scope === 'school' ? 'plans' : 'people'))() }}
        cols={[
          ...(oneSchool ? [] : [{ key: 'n', label: 'Trường', fixed: true, text: (s: School) => s.name, cell: (s: School) => <b>{s.name}</b> },
            { key: 'p', label: 'Tỉnh', text: (s: School) => orgOf.get(s.org_id)?.province ?? '', cell: (s: School) => orgOf.get(s.org_id)?.province ?? '—' }]),
          { key: 'i', label: oneSchool ? 'Việc' : 'Cần hỗ trợ', text: s => s.issues.map(i => i.text).join(', '),
            cell: s => <span className="mdchips">{s.issues.map(i => <span key={i.kind} className={'pill ' + (i.bad ? 'bad' : 'warn')}>{i.text} ›</span>)}</span> },
        ]} />
    </DashCard>
  </div>
}
