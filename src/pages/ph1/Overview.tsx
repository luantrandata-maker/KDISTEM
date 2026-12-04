// Tổng quan phân hệ 1 · Quản trị KDI (183): trường đang dùng gói, phân bố theo gói / cấp, tiến độ triển khai,
// tiến độ dạy theo tuần, trường cần hỗ trợ, bảng theo trường. Bấm trường → Chương trình giáo dục › Trường áp dụng (mở sẵn trường).
// Số liệu: gán gói (school_packages), chủ đề trường áp dụng, phân phối theo trường (ppct_org_plans, phiên bản đang dùng),
// lịch năm học (curriculum_calendar), học liệu 6 phần của chủ đề, tiến độ dạy (ph1_progress, ph1_progress_weeks, từ "Đã dạy" của giáo viên).
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { DataTable, type Col } from '../../components/DataTable'
import { MultiSelect } from '../../components/MultiSelect'
import { BarRows, DashCard, Progress, StatTiles, WeekChart, progressTone, type Tone } from '../../components/Dash'
import { useStemTracks } from '../../lib/stemTracks'
import { levelsNow, useEduLevels } from '../../lib/eduLevels'
import { loadFrame, loadPackages, type PackageItem, type ProgramPackage, type ProgramTopic } from '../../lib/programFrame'
import { currentYear, kRange, loadSchoolPkgs, shiftYear, spState, yearLabel, type SchoolPkgRow } from '../../lib/schoolPackages'
import { partsOf, PART_N, useTopicParts } from '../../lib/topicParts'
import { loadOrgPlans, loadSlots, orgTopics, orgWeek1, slotKey, type OrgPlan, type OrgSlot, type Skip } from '../ppct/org'
import { PpctBar, type GradeSt } from '../ppct/PpctBar'
import { CTGD_OPEN } from '../ppct/openTarget'
import type { PlanItem } from '../ppct/lib'

// Ngưỡng "cần hỗ trợ" (chốt 04/12): chờ duyệt quá 5 ngày, dạy chậm hơn kế hoạch trên 8%, chủ đề sắp dạy (4 tuần tới) thiếu học liệu,
// chưa tạo phân phối khi còn 3 tuần nữa vào năm học
const PENDING_DAYS = 5, BEHIND = 8, SOON_WEEKS = 4, CREATE_BEFORE = 3
const PKG_C = ['#2563eb', '#9333ea', '#ea580c', '#e11d48']
const DAY = 86400000

type Prog = { plan_id: string; org_id: string; package_id: string; grade: number; classes: number; week_now: number; total: number; planned: number; taught: number }
type Issue = { tone: 'bad' | 'warn'; text: string }
type School = {
  org_id: string; name: string; level: string | null; province: string | null; pkgs: string[]; grades: number[]
  slots: OrgSlot[]; assigned: number; emptySlots: number; hasCal: boolean; week: number | null
  ppct: GradeSt[]; total: number; planned: number; taught: number; issues: Issue[]
}
const pct = (a: number, t: number) => t > 0 ? Math.round((a / t) * 100) : 0

export function Ph1OverviewKdi({ go }: { go?: (page: string) => void }) {
  const { tracks } = useStemTracks()
  useEduLevels()
  const parts = useTopicParts()
  const [year, setYear] = useState(currentYear)
  const [fLevel, setFLevel] = useState<string[]>([])
  const [fProv, setFProv] = useState<string[]>([])
  const [msg, setMsg] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [pk, setPk] = useState<{ packages: ProgramPackage[]; items: PackageItem[] }>({ packages: [], items: [] })
  const [topics, setTopics] = useState<ProgramTopic[]>([])
  const [rows, setRows] = useState<SchoolPkgRow[]>([])
  const [slots, setSlots] = useState<{ slots: OrgSlot[]; skips: Skip[] }>({ slots: [], skips: [] })
  const [plans, setPlans] = useState<OrgPlan[]>([])
  const [live, setLive] = useState<Map<string, PlanItem[]>>(new Map())
  const [prog, setProg] = useState<Prog[]>([])
  const [weeks, setWeeks] = useState<{ week: number; planned: number; taught: number }[]>([])
  const [cal, setCal] = useState<Map<string, Date | null>>(new Map())

  useEffect(() => { loadPackages().then(r => setPk({ packages: r.packages, items: r.items })); loadFrame().then(f => setTopics(f.topics)) }, [])
  useEffect(() => {
    let off = false
    setLoaded(false); setMsg('')
    ;(async () => {
      const [r, s, p, pr, wk] = await Promise.all([loadSchoolPkgs(year), loadSlots(year, null), loadOrgPlans(year, null),
        supabase.rpc('ph1_progress', { p_year: year }), supabase.rpc('ph1_progress_weeks', { p_year: year })])
      if (off) return
      setRows(r.rows); setSlots({ slots: s.slots, skips: s.skips }); setPlans(p.plans)
      setProg((pr.data ?? []) as Prog[]); setWeeks((wk.data ?? []) as { week: number; planned: number; taught: number }[])
      const err = r.error || s.error || p.error || (pr.error ? (/ph1_progress/.test(pr.error.message) ? 'Hãy chạy migration 183 trên Supabase để xem tiến độ dạy.' : pr.error.message) : '')
      setMsg(err)
      // Phiên bản đang dùng của các bản đã ban hành (để biết chủ đề sắp dạy)
      const lp = p.plans.filter(x => x.live_version != null)
      const v = lp.length ? await supabase.from('ppct_org_versions').select('plan_id, version, items').in('plan_id', lp.map(x => x.id)) : { data: [] }
      const vm = new Map<string, PlanItem[]>()
      for (const x of (v.data ?? []) as { plan_id: string; version: number; items: PlanItem[] }[]) if (lp.some(y => y.id === x.plan_id && y.live_version === x.version)) vm.set(x.plan_id, x.items)
      // Lịch năm học từng trường (trường chưa có lịch riêng thì lấy lịch chung KDI)
      const orgs = [...new Set(r.rows.filter(x => x.sp_id).map(x => x.org_id))]
      const cm = new Map(await Promise.all(orgs.map(async o => [o, await orgWeek1(o, year)] as const)))
      if (off) return
      setLive(vm); setCal(cm); setLoaded(true)
    })()
    return () => { off = true }
  }, [year])

  const pkgIdx = (id: string) => Math.max(0, pk.packages.findIndex(p => p.id === id))
  const pkgColor = (id: string) => pk.packages[pkgIdx(id)]?.color || PKG_C[pkgIdx(id) % PKG_C.length]
  const pkgName = (id: string) => pk.packages.find(p => p.id === id)?.name ?? '—'
  const levelName = (c: string | null) => (c && levelsNow().find(l => l.code === c)?.name) || 'Chưa ghi cấp'

  const schools = useMemo<School[]>(() => {
    const today = Date.now()
    const byOrg = new Map<string, SchoolPkgRow[]>()
    for (const r of rows) if (r.sp_id && spState(r) === 'live') byOrg.set(r.org_id, [...(byOrg.get(r.org_id) ?? []), r])
    const planOf = new Map(plans.map(p => [slotKey(p), p]))
    return [...byOrg.values()].map(sps => {
      const r0 = sps[0], org = r0.org_id
      const ss = slots.slots.filter(s => s.org_id === org)
      const counts = ss.map(s => orgTopics(topics, pk.items, s, slots.skips, tracks).length)
      const w1 = cal.get(org) ?? null
      const week = w1 ? Math.floor((today - w1.getTime()) / (7 * DAY)) + 1 : null
      const ppct: GradeSt[] = ss.map(s => { const p = planOf.get(slotKey(s)); return { grade: s.grade, status: p ? (p.live_version != null && p.status !== 'approved' ? 'approved' : p.status) : 'none', pkg: s.package_id, at: p?.updated_at } })
      const pr = prog.filter(x => x.org_id === org)
      const total = pr.reduce((a, x) => a + x.total, 0), planned = pr.reduce((a, x) => a + x.planned, 0), taught = pr.reduce((a, x) => a + x.taught, 0)
      const issues: Issue[] = []
      const empty = counts.filter(c => c === 0).length
      if (empty) issues.push({ tone: 'bad', text: `Chưa gán chủ đề ${empty} khối` })
      if (loaded && !w1) issues.push({ tone: 'bad', text: 'Chưa có lịch năm học' })
      const none = ppct.filter(g => g.status === 'none').length
      if (none && w1 && today >= w1.getTime() - CREATE_BEFORE * 7 * DAY) issues.push({ tone: today >= w1.getTime() ? 'bad' : 'warn', text: `Chưa tạo phân phối ${none} khối` })
      const pend = plans.filter(p => p.org_id === org && p.status === 'pending' && p.submitted_at).map(p => Math.floor((today - new Date(p.submitted_at!).getTime()) / DAY))
      const late = pend.filter(d => d > PENDING_DAYS)
      if (late.length) issues.push({ tone: 'warn', text: `${late.length} khối chờ duyệt ${Math.max(...late)} ngày` })
      if (total && pct(planned - taught, total) > BEHIND) issues.push({ tone: 'bad', text: `Dạy chậm ${pct(planned - taught, total)}%` })
      if (week != null && parts) {
        const soon = new Set<string>()
        for (const p of plans.filter(x => x.org_id === org)) for (const it of live.get(p.id) ?? [])
          if (it.week_to >= week && it.week_from <= week + SOON_WEEKS - 1 && partsOf(parts, it.topic_id) < PART_N) soon.add(it.topic_id)
        if (soon.size) issues.push({ tone: 'warn', text: `Thiếu học liệu ${soon.size} chủ đề sắp dạy` })
      }
      return {
        org_id: org, name: r0.name, level: r0.level, province: r0.province_name, pkgs: [...new Set(sps.map(x => x.package_id!))],
        grades: sps.flatMap(x => x.grades ?? []), slots: ss, assigned: counts.filter(c => c > 0).length, emptySlots: empty,
        hasCal: !!w1, week, ppct, total, planned, taught, issues,
      }
    }).sort((a, b) => a.name.localeCompare(b.name, 'vi'))
  }, [rows, slots, plans, prog, topics, pk, tracks, cal, live, parts, loaded])

  const provs = [...new Set(schools.map(s => s.province ?? 'Chưa rõ tỉnh'))].sort((a, b) => a.localeCompare(b, 'vi'))
  const levels = [...new Set(schools.map(s => s.level ?? ''))]
  const shown = schools.filter(s => (!fLevel.length || fLevel.includes(s.level ?? '')) && (!fProv.length || fProv.includes(s.province ?? 'Chưa rõ tỉnh')))

  const open = (org: string) => { try { sessionStorage.setItem(CTGD_OPEN, JSON.stringify({ org, year })) } catch { /* bỏ qua */ } go?.('Chương trình giáo dục') }

  // Số liệu tổng
  const n = shown.length
  const slotsAll = shown.flatMap(s => s.ppct)
  const approved = slotsAll.filter(g => g.status === 'approved').length
  const T = shown.reduce((a, s) => a + s.total, 0), P = shown.reduce((a, s) => a + s.planned, 0), D = shown.reduce((a, s) => a + s.taught, 0)
  const help = shown.filter(s => s.issues.length)
  const helpBad = help.filter(s => s.issues.some(i => i.tone === 'bad')).length
  const pkgsUsed = pk.packages.filter(p => shown.some(s => s.pkgs.includes(p.id)))
  const maxPkg = Math.max(1, ...pkgsUsed.map(p => shown.filter(s => s.pkgs.includes(p.id)).length))
  const lvRows = levels.map(l => ({ l, list: shown.filter(s => (s.level ?? '') === l) })).filter(x => x.list.length)
  const maxLv = Math.max(1, ...lvRows.map(x => x.list.length))
  const steps: [string, number][] = [
    ['Đã gắn gói', n],
    ['Gán chủ đề, học phần', shown.filter(s => !s.emptySlots).length],
    ['Có lịch năm học', shown.filter(s => s.hasCal).length],
    ['Có phân phối', shown.filter(s => s.ppct.some(g => g.status !== 'none')).length],
    ['Ban hành đủ khối', shown.filter(s => s.ppct.length && s.ppct.every(g => g.status === 'approved')).length],
    ['Đang dạy', shown.filter(s => s.taught > 0).length],
  ]
  // Biểu đồ tuần: cộng dồn theo tuần học, so với tổng tiết cả năm của các trường đang xem (cộng chung mọi trường)
  const nowWeek = Math.max(1, ...shown.map(s => s.week ?? 0))
  const scoped = T ? weeks : []
  const cum = (k: 'planned' | 'taught') => { let a = 0; return Array.from({ length: nowWeek }, (_, i) => { a += scoped.find(w => w.week === i + 1)?.[k] ?? 0; return pct(a, T) }) }
  const allSel = !fLevel.length && !fProv.length

  const status = (s: School): [string, Tone] => !s.total ? ['Chưa dạy', undefined] : [({ good: 'Đúng tiến độ', warn: 'Chậm nhẹ', bad: 'Chậm' } as const)[progressTone(pct(s.taught, s.total), pct(s.planned, s.total))!], progressTone(pct(s.taught, s.total), pct(s.planned, s.total))]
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
      cell: s => <span className="dash-issues">{s.issues.map(i => <span key={i.text} className={'pill ' + i.tone}>{i.text}</span>)}</span> }]
  const allCols: Col<School>[] = [...base,
    { key: 'st', label: 'Tình trạng', text: s => status(s)[0], cell: s => { const [t, tone] = status(s); return <span className={'pill ' + (tone ?? '')}>{t}</span> } }]

  return <div className="dash">
    <div className="dash-flt">
      <select aria-label="Năm học" value={year} onChange={e => setYear(e.target.value)}>
        {[-1, 0, 1].map(k => shiftYear(currentYear(), k)).map(y => <option key={y} value={y}>Năm học {yearLabel(y)}</option>)}</select>
      <MultiSelect value={fLevel} onChange={setFLevel} options={levels.map(l => [l, levelName(l || null)] as [string, string])} placeholder="Cấp học" ariaLabel="Cấp học" compact />
      <MultiSelect value={fProv} onChange={setFProv} options={provs.map(p => [p, p] as [string, string])} placeholder="Tỉnh / Thành phố" ariaLabel="Tỉnh / Thành phố" compact />
    </div>
    {msg && <p className="msg err" role="status">{msg}</p>}
    <StatTiles items={[
      { label: 'Trường đang dùng gói', value: loaded ? n : '…', unit: 'trường', sub: pkgsUsed.map(p => `${pkgName(p.id)}: ${shown.filter(s => s.pkgs.includes(p.id)).length}`).join(' · ') },
      { label: 'Đã gắn gói xong', value: `${steps[1][1]}/${n}`, unit: 'trường', sub: 'gói + chủ đề, học phần' },
      { label: 'Phân phối ban hành', value: `${approved}/${slotsAll.length}`, unit: `khối · ${pct(approved, slotsAll.length)}%`, sub: `${steps[4][1]} trường xong cả trường` },
      { label: 'Tiến độ dạy', value: T ? `${pct(D, T)}%` : '—', unit: T ? `/ kế hoạch ${pct(P, T)}%` : '', sub: T ? (D >= P ? 'đúng kế hoạch' : `chậm ${pct(P - D, T)}%`) : 'chưa có bản ban hành', tone: T ? progressTone(pct(D, T), pct(P, T)) : undefined },
      { label: 'Trường cần hỗ trợ', value: help.length, unit: 'trường', sub: helpBad ? `${helpBad} nghiêm trọng` : undefined, tone: help.length ? 'bad' : undefined },
    ]} />
    <div className="dash-row" style={{ gridTemplateColumns: '1fr 1.1fr 1.25fr' }}>
      <DashCard title="Phân bố theo gói" right={`${n} trường`} info="Số trường đang dùng mỗi gói. Trường dùng nhiều gói (mỗi khối một gói) được tính ở từng gói.">
        <BarRows max={maxPkg} rows={pkgsUsed.map(p => { const c = shown.filter(s => s.pkgs.includes(p.id)).length
          return { key: p.id, label: pkgName(p.id), parts: [{ v: c, color: pkgColor(p.id) }], right: `${c} · ${pct(c, n)}%` } })} />
      </DashCard>
      <DashCard title="Phân bố theo cấp × gói" info="Số trường mỗi cấp học, chia màu theo gói. Bấm một cấp để chỉ xem cấp đó.">
        <BarRows max={maxLv} legend={pkgsUsed.map(p => ({ label: pkgName(p.id), color: pkgColor(p.id) }))}
          rows={lvRows.map(x => ({ key: x.l || '-', label: levelName(x.l || null), right: `${x.list.length} trường`, onClick: () => setFLevel([x.l]),
            parts: pkgsUsed.map(p => ({ v: x.list.filter(s => s.pkgs[0] === p.id).length, color: pkgColor(p.id), title: pkgName(p.id) })) }))} />
      </DashCard>
      <DashCard title="Tiến độ triển khai" info="Số trường đã qua từng bước, từ gắn gói tới khi giáo viên bắt đầu ghi nhận đã dạy.">
        <BarRows max={Math.max(1, n)} rows={steps.map(([l, c], i) => ({ key: l, label: l, parts: [{ v: c, color: 'var(--primary)' }], right: c,
          note: i && i < 4 && n - c ? `${n - c} chưa` : undefined }))} />
      </DashCard>
    </div>
    <div className="dash-row" style={{ gridTemplateColumns: 'minmax(260px, 300px) 1fr' }}>
      <DashCard title="Tiến độ dạy theo tuần" info={`% tiết đã dạy so với tổng tiết cả năm, cộng dồn theo tuần học. Nét đứt: kế hoạch theo phân phối đã ban hành.${allSel ? '' : ' Biểu đồ tính trên mọi trường, chưa theo bộ lọc.'}`}>
        {T ? <WeekChart plan={cum('planned')} done={cum('taught')} upto={nowWeek} /> : <p className="sub">Chưa có bản phân phối nào được ban hành.</p>}
      </DashCard>
      <DashCard title="Trường cần hỗ trợ" right={`${help.length} trường`}
        info={`Tự lọc: chưa gán chủ đề, chưa có lịch năm học, chưa tạo phân phối khi còn ${CREATE_BEFORE} tuần vào năm học, chờ duyệt quá ${PENDING_DAYS} ngày, dạy chậm hơn kế hoạch trên ${BEHIND}%, chủ đề ${SOON_WEEKS} tuần tới thiếu học liệu.`}>
        <DataTable id="ph1-kdi-help" className="ttwrap" fitCols simple noFoot rows={help} rowKey={s => s.org_id} cols={helpCols} noun="trường"
          onRow={s => open(s.org_id)} empty={loaded ? 'Không có trường nào cần hỗ trợ.' : 'Đang tải…'} />
      </DashCard>
    </div>
    <DashCard title="Theo trường" right={`${shown.length} trường`}>
      <DataTable id="ph1-kdi-schools" rows={shown} rowKey={s => s.org_id} cols={allCols} noun="trường" onRow={s => open(s.org_id)}
        empty={loaded ? (schools.length ? 'Không có trường nào khớp bộ lọc.' : `Chưa có trường nào được gán gói trong năm học ${yearLabel(year)}.`) : 'Đang tải…'} />
    </DashCard>
  </div>
}
