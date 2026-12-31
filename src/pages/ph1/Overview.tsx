// Tổng quan phân hệ 1 · Quản trị KDI (183): trường đang dùng gói, phân bố theo gói / cấp, tiến độ triển khai,
// tiến độ dạy theo tuần, trường cần hỗ trợ, bảng theo trường. Bấm trường → Chương trình giáo dục › Trường áp dụng (mở sẵn trường).
// Số liệu tính ở ./status (useSchoolStatus), dùng chung với Trường áp dụng và Phân phối theo trường.
import { ONLY_PH1 } from '../../lib/nav'
import { trackName } from '../../lib/stemTracks'
import { needTrain, type ReadyState } from '../ppct/TeacherReady'
import { askReadyOpen } from '../training/openTarget'
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Drawer } from '../../components/Drawer'
import { RenewForm } from './term'
import { DataTable, type Col } from '../../components/DataTable'
import { MultiSelect } from '../../components/MultiSelect'
import { BarRows, DashCard, Donut, Funnel, HeatGrid, Progress, StatTiles, WeekChart, progressTone } from '../../components/Dash'
import { levelOf, levelsNow, useEduLevels } from '../../lib/eduLevels'
import { currentYear, daysLeft, kRange, loadSchoolPkgs, shiftYear, spState, termShort, termState, useYears, yearLabel, type SchoolPkgRow } from '../../lib/schoolPackages'
import { PpctBar } from '../ppct/PpctBar'
import { ORG_STATUS } from '../ppct/org'
import { CTGD_OPEN, PPCT_OPEN } from '../ppct/openTarget'
import { useMaterials } from './Materials'
import { IssuePills, NeedDrawer, type NeedAct, type NeedView } from './SchoolNeeds'
import { GradeTopics, byWeek, missRows, type TopicRow } from './GradeTopics'
import { BEHIND, CREATE_BEFORE, PENDING_DAYS, SOON_WEEKS, pct, useSchoolStatus, type Issue, type SchoolStatus } from './status'

export function Ph1OverviewKdi({ go }: { go?: (page: string) => void }) { return <Ph1Overview go={go} scope="kdi" /> }
/** Tổng quan Sở / Phòng (chốt 04/12): cùng màn với KDI, dữ liệu chỉ trường thuộc đơn vị (RLS my_org_tree);
 *  không có Gia hạn; một tỉnh thì bỏ ô Tỉnh và thẻ phân bố đi thẳng xuống phường/xã; bấm trường mở xem nhanh. */
export function Ph1OverviewDept({ go }: { go?: (page: string) => void }) { return <Ph1Overview go={go} scope="dept" /> }

function Ph1Overview({ go, scope }: { go?: (page: string) => void; scope: 'kdi' | 'dept' }) {
  const kdi = scope === 'kdi'
  const [quick, setQuick] = useState<string | null>(null)   // Sở: trường đang xem nhanh
  const [need, setNeed] = useState<{ org: string; view: NeedView } | null>(null)   // bấm nhãn cần hỗ trợ: lớp dạy chậm / chủ đề chưa ban hành học liệu
  const [todo, setTodo] = useState<1 | 4 | null>(null)   // bấm ô số: trường chưa gắn gói xong (bước 1) / chưa ban hành đủ (bước 4)
  const [task, setTask] = useState<{ kind: Issue['kind']; title: string; list: SchoolStatus[] } | null>(null)   // Việc cần làm: các trường của một việc
  const [soon, setSoon] = useState(false)   // Việc cần làm: chủ đề sắp dạy chưa ban hành học liệu
  useEduLevels()
  const [year, setYear] = useState(currentYear)
  const [fLevel, setFLevel] = useState<string[]>([])
  // 190 (chốt 05/12): trường liên cấp tách theo khối đang dùng gói; có thể xem theo loại trường (liên cấp là một nhóm)
  const [lvMode, setLvMode] = useState<'cap' | 'loai'>('cap')
  const [fProv, setFProv] = useState<string[]>([])
  const [fOrg, setFOrg] = useState<string[]>([])   // lọc theo trường (chọn nhiều)
  const [fPkg, setFPkg] = useState<string[]>([])   // lọc theo gói (bấm thanh ở Phân bố theo gói)
  const [fWard, setFWard] = useState<string[]>([])   // phường/xã (chỉ khi đang xem một tỉnh, bấm ở thẻ phân bố)
  useEffect(() => { setFWard([]) }, [fProv.join('|')])
  const [fStep, setFStep] = useState<number | null>(null)   // bấm "N trường chưa" ở Tiến độ triển khai: chỉ xem các trường chưa qua bước đó
  // Biểu đồ tương tác (chốt 04/12): bấm một thanh (tỉnh / gói / cấp) bật / tắt bộ lọc đó, mọi biểu đồ và bảng cùng đổi
  const tog = (set: (f: (v: string[]) => string[]) => void, v: string) => set(a => a.includes(v) ? a.filter(x => x !== v) : [...a, v])
  const { topics, modules, schools, byOrg, loaded, ready, msg, weeks, packages, pkgColor, pkgName, rows, reload } = useSchoolStatus(year)
  const [train, setTrain] = useState<{ org_id: string; org_name: string; ct_code: string; teachers: { id: string; state: ReadyState }[] }[]>([])
  useEffect(() => { if (!kdi || ONLY_PH1) return
    let off = false
    supabase.rpc('program_readiness', { p_year: year }).then(({ data, error }) => { if (!off) setTrain(error ? [] : (data ?? []) as typeof train) })
    return () => { off = true } }, [kdi, year])
  const mat = useMaterials(topics, modules, kdi)
  const years = useYears(year)
  // 184: gói sắp hết hạn (năm cuối, còn ≤ 60 ngày) và đã hết hạn năm trước mà chưa gia hạn
  const [prev, setPrev] = useState<SchoolPkgRow[]>([])
  const [renewRows, setRenewRows] = useState<SchoolPkgRow[] | null>(null)
  useEffect(() => { if (year !== currentYear()) { setPrev([]); return } loadSchoolPkgs(shiftYear(year, -1)).then(r => setPrev(r.rows)) }, [year, rows])
  const usable = (r: SchoolPkgRow) => !!r.sp_id && !r.stop_reason && spState(r) !== 'ended'
  const expiring = rows.filter(r => usable(r) && termState(r) === 'expiring')
  const expired = prev.filter(r => usable(r) && r.to_year === shiftYear(year, -1)
    && !rows.some(c => c.org_id === r.org_id && c.sp_id && (c.grades ?? []).some(g => (r.grades ?? []).includes(g))))
  const endingAll = [...expiring, ...expired]
  const levelName = (c: string | null) => (c && levelOf(c)?.name) || 'Chưa ghi cấp'
  /** Cấp của một trường theo khối đang dùng gói (trường liên cấp K1–9 dùng gói K6–9 → THCS); chưa có khối thì theo cấp đã ghi */
  const capOf = (lv: string | null, gs: number[] | null | undefined) => {
    const base = levelsNow(), g = gs ?? []
    const hit = base.filter(l => g.some(x => x >= l.grade_from && x <= l.grade_to)).map(l => l.code)
    return hit.length ? hit : [lv ?? '']
  }
  type School = SchoolStatus

  const provs = [...new Set(schools.map(s => s.province ?? 'Chưa rõ tỉnh'))].sort((a, b) => a.localeCompare(b, 'vi'))
  const levels = lvMode === 'cap' ? [...new Set(schools.flatMap(s => capOf(s.level, s.grades)))] : [...new Set(schools.map(s => s.level ?? ''))]
  const inLP = (lv: string | null, pv: string | null, gs?: number[] | null) => (!fLevel.length || fLevel.includes(lv ?? '') || capOf(lv, gs).some(c => fLevel.includes(c))) && (!fProv.length || fProv.includes(pv ?? 'Chưa rõ tỉnh'))
  const orgOpts = schools.filter(s => inLP(s.level, s.province, s.grades))
  const pre = orgOpts.filter(s => (!fOrg.length || fOrg.includes(s.org_id)) && (!fPkg.length || s.pkgs.some(p => fPkg.includes(p))))
  const stepOk: ((s: SchoolStatus) => boolean)[] = [
    () => true,
    s => !s.emptySlots,
    s => s.hasCal,
    s => s.ppct.some(g => g.status !== 'none'),
    s => !!s.ppct.length && s.ppct.every(g => g.status === 'approved'),
    s => s.taught > 0,
  ]
  const preStep = fStep == null ? pre : pre.filter(s => !stepOk[fStep](s))
  // Drill down (chốt 04/12): chọn đúng một tỉnh thì thẻ Phân bố theo tỉnh chuyển sang phường/xã của tỉnh đó; bấm phường/xã để lọc cả màn
  const NOWARD = 'Chưa có thông tin'
  const wOf = (w: string | null | undefined) => w || NOWARD
  const oneProv = provs.length === 1 ? provs[0] : null   // Sở một tỉnh: không cần ô Tỉnh, xem thẳng theo phường/xã
  const drill = fProv.length === 1 ? fProv[0] : oneProv
  const wardOn = drill ? fWard : []
  const shown = wardOn.length ? preStep.filter(s => wardOn.includes(wOf(s.ward))) : preStep
  const ending = endingAll.filter(r => inLP(r.level, r.province_name, r.grades) && (!wardOn.length || wardOn.includes(wOf(r.ward))) && (!fOrg.length || fOrg.includes(r.org_id)) && (!fPkg.length || fPkg.includes(r.package_id ?? '')))
  // Biểu đồ tuần: có lọc thì chỉ tính các trường đang xem (185)
  const filtered = fLevel.length + fProv.length + fOrg.length + fPkg.length + wardOn.length > 0 || fStep != null
  const orgKey = filtered ? shown.map(s => s.org_id).sort().join(',') : ''
  const [wkSel, setWkSel] = useState<{ key: string; rows: { week: number; planned: number; taught: number }[] } | null>(null)
  useEffect(() => {
    if (!orgKey) { setWkSel(null); return }
    supabase.rpc('ph1_progress_weeks', { p_year: year, p_orgs: orgKey.split(',') }).then(({ data, error }) => setWkSel(error ? null : { key: orgKey, rows: (data ?? []) as { week: number; planned: number; taught: number }[] }))
  }, [year, orgKey])

  // Bỏ bảng Theo trường (trùng Trường áp dụng, chốt 04/12): bấm ô "Trường đang dùng gói" mở danh sách Trường áp dụng của năm học
  const openAll = () => { if (!kdi) return; try { sessionStorage.setItem(CTGD_OPEN, JSON.stringify({ org: '', year })) } catch { /* bỏ qua */ } go?.('Chương trình giáo dục') }
  const open = (org: string) => { if (!kdi) return setQuick(org); try { sessionStorage.setItem(CTGD_OPEN, JSON.stringify({ org, year })) } catch { /* bỏ qua */ } go?.('Chương trình giáo dục') }
  // Nhãn cần hỗ trợ (chốt 08/12): dạy chậm, chưa ban hành học liệu mở ngăn chi tiết; KDI bấm phân phối / lịch thì tới Phân phối của trường. Sở chỉ xem
  const actOf = (org: string): NeedAct => {
    const ppct = () => { try { sessionStorage.setItem(PPCT_OPEN, JSON.stringify({ org, year })) } catch { /* bỏ qua */ } go?.('Phân phối chương trình') }
    return { slow: () => setNeed({ org, view: 'slow' }), ...(kdi ? { missing: () => setNeed({ org, view: 'missing' }), empty: () => open(org), cal: ppct, plan: ppct, pending: ppct } : {}) }
  }
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  // Số liệu tổng
  const n = shown.length
  // Phân bố theo tỉnh (chốt 04/12): chỉ trường đang dùng gói, chia màu theo gói như Phân bố theo cấp
  const provRows = (drill
    ? [...new Set(preStep.map(s => wOf(s.ward)))].map(pv => ({ pv, list: preStep.filter(s => wOf(s.ward) === pv) }))
    : [...new Set(shown.map(s => s.province ?? 'Chưa rõ tỉnh'))].map(pv => ({ pv, list: shown.filter(s => (s.province ?? 'Chưa rõ tỉnh') === pv) })))
    .sort((a, b) => Number(a.pv === NOWARD) - Number(b.pv === NOWARD) || b.list.length - a.list.length || a.pv.localeCompare(b.pv, 'vi'))
  const maxProv = Math.max(1, ...provRows.map(r => r.list.length))
  const slotsAll = shown.flatMap(s => s.ppct)
  const approved = slotsAll.filter(g => g.status === 'approved').length
  const T = shown.reduce((a, s) => a + s.total, 0), P = shown.reduce((a, s) => a + s.planned, 0), D = shown.reduce((a, s) => a + s.taught, 0)
  // Trạng thái phân phối của từng trường (chốt 08/12): hoàn thành (ban hành đủ khối, là số chính) · đang soạn (đã có bản, chưa đủ) · chưa soạn
  const ppSt = (s: SchoolStatus) => !s.ppct.length || s.ppct.every(g => g.status === 'none') ? 'none' : s.ppct.every(g => g.status === 'approved') ? 'full' : 'work'
  const ppCnt = (k: string) => shown.filter(s => ppSt(s) === k).length
  const ppSub = !n ? undefined : ppCnt('full') === n ? 'tất cả đã hoàn thành'
    : ([['work', kdi ? 'đang soạn' : 'ban hành một phần'], ['none', kdi ? 'chưa soạn' : 'chưa ban hành']] as const).map(([k, l]) => [ppCnt(k), l] as const)
      .filter(([c]) => c).map(([c, l]) => `${c} ${l}`).join(' · ')
  const help = shown.filter(s => s.issues.length)
  const helpBad = help.filter(s => s.issues.some(i => i.tone === 'bad')).length
  const pkgsUsed = packages.filter(p => shown.some(s => s.pkgs.includes(p.id)))
  const lvRows = levels.map(l => ({ l, list: shown.filter(s => lvMode === 'cap' ? capOf(s.level, s.grades).includes(l) : (s.level ?? '') === l) })).filter(x => x.list.length)
    .sort((a, b) => (levelOf(a.l)?.sort ?? 99) - (levelOf(b.l)?.sort ?? 99))
  const steps: [string, number][] = [
    ['Đã gắn gói', n],
    ['Gán chủ đề, học phần', shown.filter(s => !s.emptySlots).length],
    ['Có lịch năm học', shown.filter(s => s.hasCal).length],
    [kdi ? 'Có phân phối' : 'Có khối ban hành', shown.filter(s => s.ppct.some(g => g.status !== 'none')).length],
    ['Ban hành đủ khối', shown.filter(s => s.ppct.length && s.ppct.every(g => g.status === 'approved')).length],
    ['Đang dạy', shown.filter(s => s.taught > 0).length],
  ]
  const stepN = steps.map(([label], i) => ({ label, n: pre.filter(stepOk[i]).length }))
  // Biểu đồ tuần: cộng dồn theo tuần học, so với tổng tiết cả năm của các trường đang xem (cộng chung mọi trường)
  const nowWeek = Math.max(1, ...shown.map(s => s.week ?? 0))
  const scoped = !T ? [] : orgKey ? (wkSel?.key === orgKey ? wkSel.rows : []) : weeks
  // Số tuần của năm học: tuần cuối có tiết trong phân phối đã ban hành (chưa có thì 35)
  const totalWeeks = Math.max(nowWeek, ...scoped.filter(w => w.planned > 0).map(w => w.week), scoped.some(w => w.planned > 0) ? 0 : 35)
  const cum = (k: 'planned' | 'taught') => { let a = 0; return Array.from({ length: k === 'planned' ? totalWeeks : nowWeek }, (_, i) => { a += scoped.find(w => w.week === i + 1)?.[k] ?? 0; return pct(a, T) }) }

  const pkgCell = (s: School) => <span className="dash-issues">{s.pkgs.map(id => <span key={id} className="pill" style={{ background: pkgColor(id) + '22', color: pkgColor(id) }}>{pkgName(id)}</span>)}</span>
  const progCell = (s: School) => <Progress pct={s.total ? pct(s.taught, s.total) : null} plan={s.total ? pct(s.planned, s.total) : null} />
  const assignText = (s: School) => s.emptySlots ? `Thiếu ${s.emptySlots}/${s.slots.length} khối` : 'Đủ'
  const base: Col<School>[] = [
    { key: 'name', label: 'Trường', fixed: true, text: s => s.name, cell: s => <b>{s.name}</b> },
    { key: 'prov', label: 'Tỉnh / Thành phố', off: true, text: s => s.province ?? '', cell: s => s.province ?? '—' },
    { key: 'lv', label: 'Cấp', text: s => levelName(s.level), cell: s => levelName(s.level) },
    { key: 'pkg', label: 'Gói', text: s => s.pkgs.map(pkgName).join(', '), values: s => s.pkgs.map(pkgName), cell: pkgCell },
    { key: 'gr', label: 'Khối', off: true, text: s => kRange(s.grades), cell: s => kRange(s.grades) },
    { key: 'asg', label: 'Gán chủ đề', text: assignText, cell: s => <span className={'pill ' + (s.emptySlots ? 'bad' : 'good')}>{assignText(s)}</span> },
    { key: 'pp', label: 'Phân phối', text: s => `${s.ppct.filter(g => g.status === 'approved').length}/${s.ppct.length}`, cell: s => <PpctBar grades={s.ppct} /> },
    { key: 'prog', label: 'Tiến độ dạy', text: s => s.total ? String(pct(s.taught, s.total)) : '', cell: progCell },
  ]
  const helpCols: Col<School>[] = [...base.filter(c => c.key !== 'gr'),
    { key: 'iss', label: 'Cần hỗ trợ', text: s => s.issues.map(i => i.text).join(', '), values: s => s.issues.map(i => i.text.replace(/\d+/g, 'N')),
      cell: s => <IssuePills s={s} act={actOf(s.org_id)} /> }]
  const todoRows = todo == null ? [] : shown.filter(s => !stepOk[todo](s))

  // Việc cần làm của KDI (chốt 14/12): gom theo loại việc từ số liệu của màn (theo bộ lọc), việc gấp lên đầu; bấm dòng mở đúng chỗ xử lý.
  // Một trường thì mở thẳng, nhiều trường thì mở ngăn danh sách trường rồi bấm từng trường.
  // Chủ đề sắp dạy chưa ban hành học liệu ở các trường: mỗi chủ đề một dòng, giữ lần dạy sớm nhất (số tuần nữa thì dạy)
  const soonMap = new Map<string, { r: TopicRow; k: number }>()
  for (const s of shown) for (const g of s.gs) for (const r of missRows(g, topics, s.week ?? 1)) {
    const k = Math.max(0, (r.week_from ?? 1) - (s.week ?? 1)), cur = soonMap.get(r.topic.id)
    if (!cur || k < cur.k) soonMap.set(r.topic.id, { r: { ...r, key: r.topic.id }, k })
  }
  const soonRows = [...soonMap.values()].sort((a, b) => a.k - b.k || byWeek(a.r, b.r)).map(x => x.r)
  const firstWeek = Math.min(...[...soonMap.values()].map(x => x.k))
  const soonOrgs = shown.filter(s => s.missing).length
  type Task = { key: string; kind: string; title: string; sub: string; due: string; tone: 'bad' | 'warn' | ''; act: string; go: () => void; rank: number }
  const tasks: Task[] = []
  if (kdi && soonRows.length) tasks.push({ key: 'mat', kind: 'Học liệu', title: `Soạn học liệu ${soonRows.length} chủ đề dạy trong ${SOON_WEEKS} tuần tới`,
    sub: `${soonOrgs} trường · ${soonRows.slice(0, 3).map(r => r.topic.title).join(', ')}${soonRows.length > 3 ? '…' : ''}`,
    due: firstWeek <= 0 ? 'Đang dạy' : firstWeek === 1 ? 'Tuần sau' : `Còn ${firstWeek} tuần`, tone: firstWeek <= 1 ? 'bad' : 'warn', act: 'Soạn', go: () => setSoon(true), rank: firstWeek <= 0 ? 0 : 2 })
  if (kdi && mat.pendingN) tasks.push({ key: 'rev', kind: 'Duyệt', title: `Duyệt ${mat.pendingN} chủ đề đã gửi duyệt`, sub: 'Học liệu chờ ban hành', due: '—', tone: '', act: 'Duyệt', go: mat.openPending, rank: 3 })
  const KINDS: [Issue['kind'], string, (c: number) => string, string][] = [
    ['empty', 'Gói', c => `Gán chủ đề cho ${c} trường`, 'Gán'],
    ['cal', 'Hỗ trợ trường', c => `Nhắc ${c} trường tạo lịch năm học`, 'Xem'],
    ['plan', 'Hỗ trợ trường', c => `Nhắc ${c} trường tạo phân phối`, 'Xem'],
    ['pending', 'Hỗ trợ trường', c => `Nhắc ${c} trường duyệt phân phối`, 'Xem'],
    ['slow', 'Hỗ trợ trường', c => `Hỗ trợ ${c} trường dạy chậm kế hoạch`, 'Xem'],
  ]
  for (const [k, kind, title, act] of KINDS) {
    const list = shown.filter(s => s.issues.some(i => i.kind === k))
    if (!list.length) continue
    const iss = list.flatMap(s => s.issues.filter(i => i.kind === k))
    const bad = iss.some(i => i.tone === 'bad')
    const due = k === 'plan' ? (bad ? 'Đã vào năm học' : 'Trước năm học') : k === 'pending' ? `Chờ ${Math.max(...list.map(s => s.pendingDays ?? 0))} ngày` : k === 'slow' ? 'Tuần này' : 'Trước năm học'
    tasks.push({ key: k, kind, title: title(list.length), sub: list.slice(0, 3).map(s => `${s.name} (${s.issues.find(i => i.kind === k)!.text.toLowerCase()})`).join(' · ') + (list.length > 3 ? '…' : ''),
      due, tone: bad ? 'bad' : 'warn', act, rank: bad ? 1 : 4,
      go: () => list.length === 1 ? actOf(list[0].org_id)[k]?.() : setTask({ kind: k, title: title(list.length), list }) })
  }
  // 227: giáo viên chưa đạt chuẩn ở các trường đang xem; loại chương trình đang dạy mà chưa gói đào tạo nào khai báo dạy được
  if (kdi && !ONLY_PH1) {
    const on = train.filter(r => shown.some(s => s.org_id === r.org_id))
    const by = new Map<string, { name: string; ids: Set<string> }>()
    on.forEach(r => r.teachers.filter(t => needTrain(t.state)).forEach(t => { const x = by.get(r.org_id) ?? { name: r.org_name, ids: new Set<string>() }; x.ids.add(t.id); by.set(r.org_id, x) }))
    const l = [...by].sort((a, b) => b[1].ids.size - a[1].ids.size), n = l.reduce((a, x) => a + x[1].ids.size, 0)
    if (n) tasks.push({ key: 'train', kind: 'Đào tạo', title: `Mở đợt đào tạo cho ${n} giáo viên chưa đạt chuẩn`, sub: l.slice(0, 3).map(([, x]) => `${x.name} (${x.ids.size} GV)`).join(' · ') + (l.length > 3 ? '…' : ''),
      due: 'Đang dạy', tone: 'warn', act: 'Lập đợt', rank: 4, go: () => { askReadyOpen({ orgs: l.map(x => x[0]), year, plan: true }); go?.('Đáp ứng chương trình') } })
    const no = [...new Set(on.filter(r => r.teachers.some(t => t.state === 'noprog')).map(r => trackName(r.ct_code)))]
    if (no.length) tasks.push({ key: 'noprog', kind: 'Đào tạo', title: `Chọn gói đào tạo cho ${no.length} loại chương trình`, sub: `${no.join(', ')}: chưa có gói nào ghi dạy được`, due: '—', tone: '', act: 'Mở gói', rank: 5, go: () => go?.('Chương trình đào tạo') })
  }
  if (kdi && ending.length) { const d = Math.min(...ending.map(daysLeft)), orgs = new Set(ending.map(r => r.org_id)).size
    tasks.push({ key: 'renew', kind: 'Gói', title: `Gia hạn gói cho ${orgs} trường`, sub: [...new Set(ending.map(r => r.name))].slice(0, 3).join(' · ') + (orgs > 3 ? '…' : ''),
      due: d < 0 ? 'Đã hết hạn' : `Còn ${d} ngày`, tone: d < 0 ? 'bad' : 'warn', act: 'Gia hạn', go: () => setRenewRows(ending), rank: d < 0 ? 1 : 5 }) }
  tasks.sort((a, b) => a.rank - b.rank)

  return <div className="dash">
    <div className="dash-flt">
      <select aria-label="Năm học" value={year} onChange={e => setYear(e.target.value)}>
        {years.map(y => <option key={y} value={y}>Năm học {yearLabel(y)}</option>)}</select>
      <MultiSelect value={fLevel} onChange={setFLevel} options={levels.map(l => [l, levelName(l || null)] as [string, string])} placeholder="Cấp học" ariaLabel="Cấp học" compact />
      {!oneProv && <MultiSelect value={fProv} onChange={setFProv} options={provs.map(p => [p, p] as [string, string])} placeholder="Tỉnh / Thành phố" ariaLabel="Tỉnh / Thành phố" compact />}
      <MultiSelect value={fOrg.filter(id => orgOpts.some(s => s.org_id === id))} onChange={setFOrg} options={orgOpts.map(s => [s.org_id, s.name] as [string, string])} placeholder="Trường" ariaLabel="Trường" compact />
      <MultiSelect value={fPkg} onChange={setFPkg} options={packages.filter(p => schools.some(s => s.pkgs.includes(p.id))).map(p => [p.id, pkgName(p.id)] as [string, string])} placeholder="Gói" ariaLabel="Gói" compact />
      {fStep != null && <span className="chip">Chưa: {steps[fStep][0].toLowerCase()}<button type="button" aria-label="Bỏ lọc" onClick={() => setFStep(null)}>×</button></span>}
    </div>
    {msg && <p className="msg err" role="status">{msg}</p>}
    {!ready ? <p className="sub">Đang tải…</p> : <>
    <StatTiles items={[
      { label: 'Trường đang dùng gói', value: loaded ? n : '…', unit: 'trường', onClick: kdi ? openAll : undefined,
        sub: pkgsUsed.map(p => `${pkgName(p.id)}: ${shown.filter(s => s.pkgs.includes(p.id)).length}`).join(' · ') },
      { label: 'Đã gắn gói xong', onClick: steps[1][1] < n ? () => setTodo(1) : undefined, value: `${steps[1][1]}/${n}`, unit: 'trường', sub: 'gói + chủ đề, học phần' },
      // Đếm theo trường như các ô khác (chốt 08/12); dòng phụ là các trường còn lại: đang soạn / chưa soạn
      { label: 'Phân phối hoàn thành', onClick: steps[4][1] < n ? () => setTodo(4) : undefined, value: `${steps[4][1]}/${n}`, unit: 'trường',
        sub: ppSub },
      { label: 'Tiến độ dạy', ring: T ? { pct: pct(D, T), plan: pct(P, T) } : null, value: T ? `${pct(D, T)}%` : '—', unit: T ? `/ kế hoạch ${pct(P, T)}%` : '', sub: T ? (D >= P ? 'đúng kế hoạch' : `chậm ${pct(P - D, T)}%`) : 'chưa có bản ban hành', tone: T ? progressTone(pct(D, T), pct(P, T)) : undefined },
      { label: 'Trường cần hỗ trợ', onClick: help.length ? () => jump('ph1-help') : undefined, value: help.length, unit: 'trường', sub: helpBad ? `${helpBad} nghiêm trọng` : undefined, tone: help.length ? 'bad' : undefined },
      { label: 'Gói sắp hết hạn', onClick: ending.length ? () => jump('ph1-ending') : undefined, value: new Set(ending.map(r => r.org_id)).size, unit: 'trường', sub: ending.some(r => daysLeft(r) < 0) ? `${new Set(ending.filter(r => daysLeft(r) < 0).map(r => r.org_id)).size} đã hết hạn` : 'trong 60 ngày tới', tone: ending.length ? 'warn' : undefined },
      ...(kdi ? [mat.tile] : []),
    ]} />
    {kdi && mat.drawer}
    {todo != null && <Drawer closeOnOutside title={`${todo === 1 ? 'Chưa gắn gói xong' : 'Chưa ban hành đủ phân phối'} · ${todoRows.length} trường`} onClose={() => setTodo(null)}>
      <DataTable id={'ph1-todo-' + todo} className="ttwrap" fitCols simple noFoot noTools rows={todoRows} rowKey={s => s.org_id} noun="trường" empty="Không còn trường nào."
        cols={base.filter(c => ['name', 'pkg', todo === 1 ? 'asg' : 'pp'].includes(c.key))} onRow={s => { setTodo(null); open(s.org_id) }} />
    </Drawer>}
    {task && <Drawer closeOnOutside title={`${task.title}`} onClose={() => setTask(null)}>
      <DataTable id={'ph1-task-' + task.kind} className="ttwrap" fitCols simple noFoot noTools rows={task.list} rowKey={s => s.org_id} noun="trường" empty="Không còn trường nào."
        cols={[...base.filter(c => ['name', 'pkg'].includes(c.key)), { key: 'iss', label: 'Việc', text: s => s.issues.filter(i => i.kind === task.kind).map(i => i.text).join(', '),
          cell: s => <IssuePills s={{ ...s, issues: s.issues.filter(i => i.kind === task.kind) }} act={actOf(s.org_id)} /> }]}
        onRow={s => { const k = task.kind; setTask(null); actOf(s.org_id)[k]?.() }} />
    </Drawer>}
    {soon && <GradeTopics title={`Học liệu chưa ban hành · ${SOON_WEEKS} tuần tới · ${soonRows.length} chủ đề`} showGrade missing admin rows={soonRows} onClose={() => setSoon(false)} />}
    {need && byOrg.get(need.org) && <NeedDrawer s={byOrg.get(need.org)!} view={need.view} year={year} topics={topics} admin={kdi}
      onBack={quick ? () => setNeed(null) : undefined} onClose={() => { setNeed(null); setQuick(null) }} />}
    {quick && !need && byOrg.get(quick) && <Drawer title={byOrg.get(quick)!.name} onClose={() => setQuick(null)}><SchoolQuick s={byOrg.get(quick)!} act={actOf(quick)} pkgName={pkgName} pkgColor={pkgColor} levelName={levelName} /></Drawer>}
    {renewRows && <Drawer title={`Gia hạn gói · ${new Set(renewRows.map(r => r.org_id)).size} trường`} closeOnOutside={false} onClose={() => setRenewRows(null)}>
      <RenewForm rows={renewRows} packages={packages} pkgName={id => pkgName(id ?? '')} onCancel={() => setRenewRows(null)} onSaved={() => { setRenewRows(null); reload() }} />
    </Drawer>}
    {/* Thứ tự chốt 04/12: ai dùng (tỉnh, gói, cấp) → triển khai tới đâu → dạy tới đâu → học liệu (KDI) → việc cần làm (hỗ trợ, gia hạn) */}
    <div className="dash-row" style={{ gridTemplateColumns: '1fr 1.2fr 1.2fr' }}>
      <DashCard title="Phân bố theo gói" right={`${n} trường`} info="Số trường đang dùng mỗi gói. Trường dùng nhiều gói (mỗi khối một gói) được tính ở từng gói. Bấm một gói để lọc cả màn, bấm lại để bỏ.">
        {/* 31/12: vòng tròn (ít gói, xem tỉ lệ); bấm phần vòng / dòng chú thích để lọc */}
        <Donut center={n} sub="trường" parts={pkgsUsed.map(p => ({ key: p.id, label: pkgName(p.id), v: shown.filter(s => s.pkgs.includes(p.id)).length, color: pkgColor(p.id),
          onClick: () => tog(setFPkg, p.id), on: fPkg.includes(p.id) }))} />
      </DashCard>
      {drill ? <DashCard title={`Phân bố theo phường/xã · ${drill}`} right={oneProv ? `${n} trường` : <button type="button" className="linkbtn" onClick={() => setFProv([])}>‹ Tất cả tỉnh</button>}
        info="Số trường đang dùng gói ở mỗi phường/xã của tỉnh đang xem, chia màu theo gói. Bấm một phường/xã để lọc cả màn, bấm lại để bỏ. Bấm ‹ Tất cả tỉnh để quay lại.">
        <BarRows max={maxProv} legend={pkgsUsed.map(p => ({ label: pkgName(p.id), color: pkgColor(p.id) }))}
          rows={provRows.map(r => ({ key: r.pv, label: r.pv, right: `${r.list.length} trường`, onClick: () => tog(setFWard, r.pv), on: fWard.includes(r.pv),
            parts: pkgsUsed.map(p => ({ v: r.list.filter(s => s.pkgs[0] === p.id).length, color: pkgColor(p.id), title: pkgName(p.id) })) }))} />
      </DashCard>
      : <DashCard title="Phân bố theo tỉnh" right={`${n} trường`} info="Số trường đang dùng gói ở mỗi tỉnh, chia màu theo gói. Bấm một tỉnh để xem theo phường/xã và lọc cả màn.">
        <BarRows max={maxProv} legend={pkgsUsed.map(p => ({ label: pkgName(p.id), color: pkgColor(p.id) }))}
          rows={provRows.map(r => ({ key: r.pv, label: r.pv, right: `${r.list.length} trường`, onClick: () => tog(setFProv, r.pv), on: fProv.includes(r.pv),
            parts: pkgsUsed.map(p => ({ v: r.list.filter(s => s.pkgs[0] === p.id).length, color: pkgColor(p.id), title: pkgName(p.id) })) }))} />
      </DashCard>}
      <DashCard title="Phân bố theo cấp × gói" info="Theo cấp: trường liên cấp được tính vào từng cấp theo khối đang dùng gói (một trường có thể nằm ở 2 cấp). Theo loại trường: mỗi trường một dòng theo cấp đã ghi, trường liên cấp là nhóm riêng. Ô càng đậm càng nhiều trường. Bấm tên cấp, tên gói hoặc một ô để lọc cả màn, bấm lại để bỏ."
        right={<span className="seg dash-seg" role="group" aria-label="Xem theo">{([['cap', 'Theo cấp'], ['loai', 'Theo loại trường']] as const).map(([k, l]) =>
          <button key={k} type="button" className={lvMode === k ? 'on' : ''} onClick={() => { setLvMode(k); setFLevel([]) }}>{l}</button>)}</span>}>
        {/* 31/12: bảng nhiệt cấp × gói; bấm tên cấp / tên gói / ô để lọc */}
        <HeatGrid rows={lvRows.map(x => ({ key: x.l, label: levelName(x.l || null) }))} cols={pkgsUsed.map(p => ({ key: p.id, label: pkgName(p.id), color: pkgColor(p.id) }))}
          val={(l, p) => lvRows.find(x => x.l === l)?.list.filter(s => s.pkgs[0] === p).length ?? 0} rowTotal={l => lvRows.find(x => x.l === l)?.list.length ?? 0}
          isOn={(l, p) => fLevel.includes(l) && fPkg.includes(p)} onRow={l => tog(setFLevel, l)} onCol={p => tog(setFPkg, p)}
          onCell={(l, p) => { const on = fLevel.length === 1 && fLevel[0] === l && fPkg.length === 1 && fPkg[0] === p; setFLevel(on ? [] : [l]); setFPkg(on ? [] : [p]) }} />
      </DashCard>
    </div>
    <div className="dash-row" style={{ gridTemplateColumns: '1fr 1.5fr' }}>
      <DashCard title="Tiến độ triển khai" info="Số trường đã qua từng bước, từ gắn gói tới khi giáo viên bắt đầu ghi nhận đã dạy. Bấm &quot;N trường chưa&quot; để chỉ xem các trường đó.">
        <Funnel total={pre.length} unit="trường " steps={stepN} on={fStep} onPick={i => setFStep(fStep === i ? null : i)} />
      </DashCard>
      <DashCard title="Tiến độ dạy theo tuần" info={`% tiết đã dạy so với tổng tiết cả năm, cộng dồn theo tuần học. Nét đứt: kế hoạch theo phân phối đã ban hành.${filtered ? ' Chỉ tính các trường đang lọc.' : ''}`}>
        {T ? <WeekChart big plan={cum('planned')} done={cum('taught')} upto={nowWeek} total={totalWeeks} /> : <p className="sub">Chưa có bản phân phối nào được ban hành.</p>}
      </DashCard>
    </div>
    {kdi && mat.card}
    {kdi && <DashCard id="ph1-tasks" title="Việc cần làm" right={`${tasks.length} việc`}
      info="Gom từ số liệu của màn (theo bộ lọc đang chọn): học liệu chủ đề sắp dạy chưa ban hành, chủ đề chờ duyệt, trường cần hỗ trợ theo từng loại, gói sắp hết hạn. Việc gấp lên đầu. Bấm một dòng để mở đúng chỗ xử lý.">
      <DataTable<Task> id="ph1-kdi-tasks" className="ttwrap" fitCols simple noFoot noTools rows={tasks} rowKey={t => t.key} noun="việc" onRow={t => t.go()}
        empty={loaded ? 'Không có việc nào cần làm.' : 'Đang tải…'}
        cols={[
          { key: 'k', label: 'Loại việc', w: '12%', text: t => t.kind, cell: t => <span className="pill">{t.kind}</span> },
          { key: 't', label: 'Việc', fixed: true, text: t => t.title, cell: t => <span className="dash-task"><b>{t.title}</b><small title={t.sub}>{t.sub}</small></span> },
          { key: 'd', label: 'Hạn', w: '14%', text: t => t.due, cell: t => <span className={t.tone ? 'dash-due ' + t.tone : 'sub'}>{t.due}</span> },
          { key: 'a', label: '', w: '9%', text: t => t.act, cell: t => <span className="linkbtn">{t.act} ›</span> },
        ]} />
    </DashCard>}
    <DashCard id="ph1-help" title="Trường cần hỗ trợ" right={`${help.length} trường`}
        info={`Tự lọc: chưa gán chủ đề, chưa có lịch năm học, ${kdi ? 'chưa tạo' : 'chưa ban hành'} phân phối khi còn ${CREATE_BEFORE} tuần vào năm học, ${kdi ? `chờ duyệt quá ${PENDING_DAYS} ngày, ` : ''}dạy chậm hơn kế hoạch trên ${BEHIND}%${kdi ? `, chủ đề ${SOON_WEEKS} tuần tới chưa ban hành học liệu` : ''}.`}>
        <DataTable id="ph1-kdi-help" className="ttwrap" fitCols simple noFoot rows={help} rowKey={s => s.org_id} cols={helpCols} noun="trường"
          onRow={s => open(s.org_id)} empty={loaded ? 'Không có trường nào cần hỗ trợ.' : 'Đang tải…'} />
      </DashCard>
    {ending.length > 0 && <DashCard id="ph1-ending" title="Gói sắp hết hạn" right={`${ending.length} gói`} info={'Gói ở năm học cuối của thời hạn, còn 60 ngày trở xuống, và gói đã hết hạn năm trước mà chưa gia hạn.' + (kdi ? ' Tick chọn rồi bấm Gia hạn.' : '')}>
      <DataTable<SchoolPkgRow> id="ph1-kdi-ending" className="ttwrap" fitCols simple noFoot rows={ending} rowKey={r => r.sp_id!} noun="gói"
        bulk={!kdi ? undefined : (sel, clear) => <button type="button" className="primary" onClick={() => { setRenewRows(sel); clear() }}>Gia hạn ({sel.length})</button>}
        onRow={r => open(r.org_id)}
        cols={[
          { key: 'n', label: 'Trường', fixed: true, w: '34%', text: r => r.name, cell: r => <b>{r.name}</b> },
          { key: 'p', label: 'Gói', text: r => pkgName(r.package_id!), cell: r => <span className="pill" style={{ background: pkgColor(r.package_id!) + '22', color: pkgColor(r.package_id!) }}>{pkgName(r.package_id!)}</span> },
          { key: 'k', label: 'Khối', text: r => kRange(r.grades ?? []), cell: r => kRange(r.grades ?? []) },
          { key: 't', label: 'Thời hạn', text: r => termShort(r), cell: r => termShort(r) },
          { key: 'h', label: 'Hết hạn', text: r => String(daysLeft(r)), cell: r => { const d = daysLeft(r); return <span className={'pill ' + (d < 0 ? 'bad' : 'warn')}>{d < 0 ? 'đã hết hạn' : `còn ${d} ngày`}</span> } },
        ]} />
    </DashCard>}
    </>}
  </div>
}

/** Xem nhanh một trường (Sở / Phòng): thông tin chung, việc cần hỗ trợ, từng khối: gói, chủ đề đã gán, phân phối, tiến độ dạy */
function SchoolQuick({ s, act, pkgName, pkgColor, levelName }: { s: SchoolStatus; act: NeedAct; pkgName: (id: string) => string; pkgColor: (id: string) => string; levelName: (c: string | null) => string }) {
  return <div className="dash" style={{ gap: 8 }}>
    <dl className="dash-kv">
      <div><dt>Tỉnh / Thành phố</dt><dd>{s.province ?? '—'}</dd></div><div><dt>Phường/xã</dt><dd>{s.ward ?? '—'}</dd></div>
      <div><dt>Cấp học</dt><dd>{levelName(s.level)}</dd></div><div><dt>Khối</dt><dd>{kRange(s.grades)}</dd></div>
      <div><dt>Tiến độ dạy</dt><dd><Progress pct={s.total ? pct(s.taught, s.total) : null} plan={s.total ? pct(s.planned, s.total) : null} /></dd></div>
    </dl>
    {s.issues.length > 0 && <div className="spneed"><b>Cần hỗ trợ</b><IssuePills s={s} act={act} /></div>}
    <DataTable id="ph1-quick-grades" className="ttwrap" fitCols simple noFoot noTools rows={s.gs} rowKey={g => String(g.grade)} noun="khối"
      cols={[
        { key: 'g', label: 'Khối', fixed: true, w: '10%', text: g => 'K' + g.grade, cell: g => <b>K{g.grade}</b> },
        { key: 'p', label: 'Gói', w: '16%', text: g => pkgName(g.package_id), cell: g => <span className="pill" style={{ background: pkgColor(g.package_id) + '22', color: pkgColor(g.package_id) }}>{pkgName(g.package_id)}</span> },
        { key: 't', label: 'Chủ đề đã gán', w: '18%', text: g => String(g.topics), cell: g => g.topics ? `${g.topics} chủ đề` : <span className="pill bad">Chưa gán</span> },
        { key: 's', label: 'Phân phối', w: '22%', text: g => ORG_STATUS[g.status][0], cell: g => <span className={'pp-pill ' + ORG_STATUS[g.status][1]}>{ORG_STATUS[g.status][0]}</span> },
        { key: 'd', label: 'Tiến độ dạy', text: g => g.total ? String(pct(g.taught, g.total)) : '', cell: g => <Progress pct={g.total ? pct(g.taught, g.total) : null} plan={g.total ? pct(g.planned, g.total) : null} /> },
      ]} />
  </div>
}
