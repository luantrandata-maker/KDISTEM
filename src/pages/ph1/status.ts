// Trạng thái triển khai từng trường trong năm học (183), dùng chung cho Tổng quan, Trường áp dụng, Phân phối theo trường:
// gói đang dùng, chủ đề đã gán, lịch năm học, phân phối từng khối, tiến độ dạy, việc cần hỗ trợ.
// Số liệu: school_packages (+ phần không áp dụng), ppct_org_plans (phiên bản đang dùng), curriculum_calendar,
// học liệu 6 phần của chủ đề, ph1_progress / ph1_progress_weeks (từ "Đã dạy" của giáo viên).
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useStemTracks } from '../../lib/stemTracks'
import { loadFrame, loadPackages, type PackageItem, type ProgramPackage, type ProgramModule, type ProgramTopic } from '../../lib/programFrame'
import { loadSchoolPkgs, spState, type SchoolPkgRow } from '../../lib/schoolPackages'
import { partsOf, useTopicParts } from '../../lib/topicParts'
import { deptView, loadOrgPlans, loadSlots, orgTopics, orgWeek1, planSt, slotBlock, slotKey, type OrgPlan, type OrgSlot, type Skip } from '../ppct/org'
import type { GradeSt } from '../ppct/PpctBar'
import type { PkgTopic, PlanItem } from '../ppct/lib'
import { progressTone, type Tone } from '../../components/Dash'

// Ngưỡng "cần hỗ trợ" (chốt 04/12): chờ duyệt quá 5 ngày, dạy chậm hơn kế hoạch trên 8%, chủ đề sắp dạy (4 tuần tới) chưa ban hành học liệu (theo trạng thái, không theo số phần),
// chưa tạo phân phối khi còn 3 tuần nữa vào năm học
export const PENDING_DAYS = 5, BEHIND = 8, SOON_WEEKS = 4, CREATE_BEFORE = 3
const PKG_C = ['#2563eb', '#9333ea', '#ea580c', '#e11d48']
const DAY = 86400000

export type Prog = { plan_id: string; org_id: string; package_id: string; grade: number; classes: number; week_now: number; total: number; planned: number; taught: number }
export type Issue = { kind: 'empty' | 'cal' | 'plan' | 'pending' | 'slow' | 'missing'; tone: 'bad' | 'warn'; text: string }
/** Một khối của trường: gói, số chủ đề đã gán, bản phân phối, tiến độ dạy, chủ đề sắp dạy chưa ban hành học liệu */
export type GradeStatus = { grade: number; package_id: string; topics: number; plan: OrgPlan | null; status: GradeSt['status']; pendingDays: number | null
  total: number; planned: number; taught: number; missing: number
  /** Chủ đề dạy tuần này và tuần sau (theo bản đã ban hành): tổng quan của trường */
  next: { topic_id: string; name: string; week_from: number; week_to: number; parts: number; released: boolean }[]
  /** Chủ đề của khối (theo nội dung gói của trường), chủ đề theo tuần của bản đã ban hành, chủ đề SOON_WEEKS tuần tới chưa ban hành học liệu: ngăn xem nhanh ở tổng quan của trường */
  list: PkgTopic[]; items: PlanItem[]; soon: Set<string> }
export type SchoolStatus = {
  org_id: string; name: string; level: string | null; province: string | null; ward: string | null; pkgs: string[]; grades: number[]
  slots: OrgSlot[]; gs: GradeStatus[]; emptySlots: number; hasCal: boolean; week: number | null
  ppct: GradeSt[]; total: number; planned: number; taught: number; pendingDays: number | null; missing: number; issues: Issue[]
}
export const pct = (a: number, t: number) => t > 0 ? Math.round((a / t) * 100) : 0
/** Tình trạng tiến độ dạy: Chưa dạy (chưa có bản ban hành) / Đúng tiến độ / Chậm nhẹ / Chậm */
export function teachState(x: { total: number; planned: number; taught: number }): [string, Tone] {
  if (!x.total) return ['Chưa dạy', undefined]
  const t = progressTone(pct(x.taught, x.total), pct(x.planned, x.total))
  return [{ good: 'Đúng tiến độ', warn: 'Chậm nhẹ', bad: 'Chậm' }[t!], t]
}

export function useSchoolStatus(year: string) {
  const { tracks } = useStemTracks()
  const parts = useTopicParts()
  const [msg, setMsg] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [ready, setReady] = useState(false)   // đã tải xong ít nhất một lần: trước đó màn chỉ hiện "Đang tải…", không hiện số 0
  const [pk, setPk] = useState<{ packages: ProgramPackage[]; items: PackageItem[] }>({ packages: [], items: [] })
  const [topics, setTopics] = useState<ProgramTopic[]>([])
  const [modules, setModules] = useState<ProgramModule[]>([])
  const [rows, setRows] = useState<SchoolPkgRow[]>([])
  const [slots, setSlots] = useState<{ slots: OrgSlot[]; skips: Skip[] }>({ slots: [], skips: [] })
  const [plans, setPlans] = useState<OrgPlan[]>([])
  const [live, setLive] = useState<Map<string, PlanItem[]>>(new Map())
  const [prog, setProg] = useState<Prog[]>([])
  const [weeks, setWeeks] = useState<{ week: number; planned: number; taught: number }[]>([])
  const [cal, setCal] = useState<Map<string, Date | null>>(new Map())
  const [rk, setRk] = useState(0)
  // Sở / Phòng: không báo học liệu chưa ban hành (KDI soạn, Sở không xử lý được), không báo chờ duyệt
  const [dept, setDept] = useState(false)
  useEffect(() => { deptView().then(setDept) }, [])

  useEffect(() => { loadPackages().then(r => setPk({ packages: r.packages, items: r.items })); loadFrame().then(f => { setTopics(f.topics); setModules(f.modules) }) }, [])
  useEffect(() => {
    let off = false
    setLoaded(false); setMsg('')
    ;(async () => {
      const [r, s, p, pr, wk] = await Promise.all([loadSchoolPkgs(year), loadSlots(year, null), loadOrgPlans(year, null),
        supabase.rpc('ph1_progress', { p_year: year }), supabase.rpc('ph1_progress_weeks', { p_year: year })])
      if (off) return
      setRows(r.rows); setSlots({ slots: s.slots, skips: s.skips }); setPlans(p.plans)
      setProg((pr.data ?? []) as Prog[]); setWeeks((wk.data ?? []) as { week: number; planned: number; taught: number }[])
      setMsg(r.error || s.error || p.error || (pr.error ? (/ph1_progress/.test(pr.error.message) ? 'Hãy chạy migration 183 trên Supabase để xem tiến độ dạy.' : pr.error.message) : ''))
      // Phiên bản đang dùng của các bản đã ban hành (để biết chủ đề sắp dạy)
      const lp = p.plans.filter(x => x.live_version != null)
      const v = lp.length ? await supabase.from('ppct_org_versions').select('plan_id, version, items').in('plan_id', lp.map(x => x.id)) : { data: [] }
      const vm = new Map<string, PlanItem[]>()
      for (const x of (v.data ?? []) as { plan_id: string; version: number; items: PlanItem[] }[]) if (lp.some(y => y.id === x.plan_id && y.live_version === x.version)) vm.set(x.plan_id, x.items)
      // Lịch năm học từng trường (trường chưa có lịch riêng thì lấy lịch chung KDI)
      const orgs = [...new Set(r.rows.filter(x => x.sp_id).map(x => x.org_id))]
      const cm = new Map(await Promise.all(orgs.map(async o => [o, await orgWeek1(o, year)] as const)))
      if (off) return
      setLive(vm); setCal(cm); setLoaded(true); setReady(true)
    })()
    return () => { off = true }
  }, [year, rk])

  const schools = useMemo<SchoolStatus[]>(() => {
    const today = Date.now()
    const rel = new Set(topics.filter(t => t.released).map(t => t.id)), relOf = (id: string) => rel.has(id)
    const byOrg = new Map<string, SchoolPkgRow[]>()
    for (const r of rows) if (r.sp_id && spState(r) === 'live') byOrg.set(r.org_id, [...(byOrg.get(r.org_id) ?? []), r])
    const planOf = new Map(plans.map(p => [slotKey(p), p]))
    return [...byOrg.values()].map(sps => {
      const r0 = sps[0], org = r0.org_id
      const ss = slots.slots.filter(s => s.org_id === org && !s.stop_reason)   // 184: bản đã ngừng không tính
      const w1 = cal.get(org) ?? null
      const week = w1 ? Math.floor((today - w1.getTime()) / (7 * DAY)) + 1 : null
      const gs: GradeStatus[] = ss.map(s => {
        const p = planOf.get(slotKey(s)) ?? null
        const pr = prog.find(x => x.plan_id === p?.id)
        const status: GradeSt['status'] = planSt(p)
        const pendingDays = p?.status === 'pending' && p.submitted_at ? Math.floor((today - new Date(p.submitted_at).getTime()) / DAY) : null
        // Học liệu theo trạng thái chủ đề: chủ đề đã ban hành có thể chỉ có 2–4 phần, không tính là thiếu
        const soon = new Set<string>()
        if (!dept && p && week != null && topics.length) for (const it of live.get(p.id) ?? [])
          if (it.week_to >= week && it.week_from <= week + SOON_WEEKS - 1 && !relOf(it.topic_id)) soon.add(it.topic_id)
        const next: GradeStatus['next'] = []
        if (p && week != null) for (const it of live.get(p.id) ?? [])
          if (it.week_to >= week && it.week_from <= week + 1) next.push({ topic_id: it.topic_id, name: topics.find(t => t.id === it.topic_id)?.title ?? '—',
            week_from: it.week_from, week_to: it.week_to, parts: parts ? partsOf(parts, it.topic_id) : 0, released: relOf(it.topic_id) })
        const list = orgTopics(topics, pk.items, s, slots.skips, tracks)
        return { grade: s.grade, package_id: s.package_id, topics: list.length, list, items: (p && live.get(p.id)) || [], soon, plan: p, status, pendingDays,
          total: pr?.total ?? 0, planned: pr?.planned ?? 0, taught: pr?.taught ?? 0, missing: soon.size, next }
      })
      const sum = (k: 'total' | 'planned' | 'taught' | 'missing') => gs.reduce((a, g) => a + g[k], 0)
      const total = sum('total'), planned = sum('planned'), taught = sum('taught'), missing = sum('missing')
      const pd = gs.map(g => g.pendingDays).filter((d): d is number => d != null)
      const pendingDays = pd.length ? Math.max(...pd) : null
      const issues: Issue[] = []
      const empty = gs.filter(g => !g.topics).length
      if (empty) issues.push({ kind: 'empty', tone: 'bad', text: `Chưa gán chủ đề ${empty} khối` })
      if (loaded && !w1) issues.push({ kind: 'cal', tone: 'bad', text: 'Chưa có lịch năm học' })
      const none = gs.filter((g, i) => g.status === 'none' && !slotBlock(ss[i])).length   // 184: gói chưa kích hoạt chưa tính
      if (none && w1 && today >= w1.getTime() - CREATE_BEFORE * 7 * DAY) issues.push({ kind: 'plan', tone: today >= w1.getTime() ? 'bad' : 'warn', text: `${dept ? 'Chưa ban hành' : 'Chưa tạo'} phân phối ${none} khối` })
      const late = pd.filter(d => d > PENDING_DAYS)
      if (late.length) issues.push({ kind: 'pending', tone: 'warn', text: `${late.length} khối chờ duyệt ${Math.max(...late)} ngày` })
      if (total && pct(planned - taught, total) > BEHIND) issues.push({ kind: 'slow', tone: 'bad', text: `Dạy chậm ${pct(planned - taught, total)}%` })
      if (missing) issues.push({ kind: 'missing', tone: 'warn', text: `${missing} chủ đề sắp dạy chưa ban hành học liệu` })
      return {
        org_id: org, name: r0.name, level: r0.level, province: r0.province_name, ward: r0.ward ?? null, pkgs: [...new Set(sps.map(x => x.package_id!))],
        grades: sps.flatMap(x => x.grades ?? []), slots: ss, gs, emptySlots: empty, hasCal: !!w1, week,
        ppct: gs.map(g => ({ grade: g.grade, status: g.status, pkg: g.package_id, at: g.plan?.updated_at })),
        total, planned, taught, pendingDays, missing, issues,
      }
    }).sort((a, b) => a.name.localeCompare(b.name, 'vi'))
  }, [rows, slots, plans, prog, topics, pk, tracks, cal, live, parts, loaded, dept])

  const byOrg = useMemo(() => new Map(schools.map(s => [s.org_id, s])), [schools])
  const pkgIdx = (id: string) => Math.max(0, pk.packages.findIndex(p => p.id === id))
  const pkgColor = (id: string) => pk.packages[pkgIdx(id)]?.color || PKG_C[pkgIdx(id) % PKG_C.length]
  const pkgName = (id: string) => pk.packages.find(p => p.id === id)?.name ?? '—'
  return { topics, modules, schools, byOrg, loaded, ready, msg, weeks, packages: pk.packages, pkgColor, pkgName, rows, reload: () => setRk(k => k + 1) }
}

/** Trường đang dùng từng gói trong năm học (gói → các trường), cho số "N trường đang dùng" ở Gói STEM / Loại chương trình */
/** Gói trường đang dùng trong năm học (RLS: KDI mọi trường, Sở trường thuộc Sở, trường chính mình) */
export function usePackageSchoolRows(year: string) {
  const [rows, setRows] = useState<SchoolPkgRow[]>([])
  useEffect(() => { loadSchoolPkgs(year).then(r => setRows(r.rows.filter(s => s.sp_id && s.package_id && spState(s) === 'live'))) }, [year])
  return rows
}
export function usePackageSchools(year: string) {
  const rows = usePackageSchoolRows(year)
  const x = new Map<string, Set<string>>()
  for (const s of rows) x.set(s.package_id!, (x.get(s.package_id!) ?? new Set()).add(s.org_id))
  return x
}
