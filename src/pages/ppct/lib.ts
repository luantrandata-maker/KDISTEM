import { supabase } from '../../lib/supabase'
import { slotTopics, type PackageItem, type ProgramTopic } from '../../lib/programFrame'
import type { StemTrack } from '../../lib/stemTracks'

// Bản phân phối chuẩn theo Gói × Khối (170). Tuần là tuần học thứ n của năm học: HK1 tuần 1…weeks_hk1, HK2 tiếp theo.
// Chủ đề nối tiếp nhau theo thứ tự, mỗi tuần dạy periods_per_week tiết (cộng dồn số tiết), bỏ qua tuần nghỉ chung.

export type RestWeek = { week: number; label: string }
export type Plan = {
  id: string; package_id: string; grade: number; school_year: string; version: number
  status: 'draft' | 'published' | 'superseded'; name: string; weeks_hk1: number; weeks_hk2: number
  periods_per_week: number; rest_weeks: RestWeek[]; note: string; published_at: string | null; updated_at: string
}
export type PlanItem = { seq: number; track_code: string; slot: number; topic_id: string; periods: number; week_from: number; week_to: number }
/** Chủ đề của gói ở một khối, theo thứ tự học phần rồi thứ tự chủ đề */
export type PkgTopic = { track_code: string; slot: number; topic: ProgramTopic }

export const PLAN_COLS = 'id, package_id, grade, school_year, version, status, name, weeks_hk1, weeks_hk2, periods_per_week, rest_weeks, note, published_at, updated_at'
export const DEFAULT_REST: RestWeek[] = [{ week: 9, label: 'Thi giữa HK1' }, { week: 18, label: 'Thi cuối HK1' }]
export const PKG_C = ['#2563eb', '#9333ea', '#ea580c', '#e11d48']
export const LEVELS: [string, number[]][] = [['Tiểu học', [1, 2, 3, 4, 5]], ['THCS', [6, 7, 8, 9]], ['THPT', [10, 11, 12]]]

export const planErr = (m: string) => (/ppct_plan|schema cache/i.test(m) && /exist|cache|find/i.test(m) ? 'Hãy chạy migration 170 trên Supabase.'
  : /row-level|42501|Chỉ quản trị/i.test(m) ? 'Chỉ quản trị nền tảng KDI soạn được bản phân phối chuẩn.'
  : /ppct_plans_one_draft|23505|duplicate/i.test(m) ? 'Gói và khối này đã có bản nháp trong năm học.'
  : m.replace(/^.*?ERROR:\s*/, ''))

export function pkgTopics(topics: ProgramTopic[], items: PackageItem[], pkg: string, grade: number, tracks: StemTrack[]): PkgTopic[] {
  const ord = (c: string) => { const k = tracks.findIndex(t => t.code === c); return k < 0 ? 99 : k }
  return items.filter(i => i.package_id === pkg && i.grade === grade)
    .sort((a, b) => ord(a.track_code) - ord(b.track_code) || a.slot - b.slot)
    .flatMap(i => slotTopics(topics, items, i).map(t => ({ track_code: i.track_code, slot: i.slot, topic: t })))
}

/** Thứ tự tự động: các loại chương trình đan xen đều nhau trong năm (chủ đề thứ i của loại có n chủ đề đứng ở vị trí (i+½)/n) */
export function autoOrder(list: PkgTopic[], tracks: StemTrack[]): PkgTopic[] {
  const ord = (c: string) => { const k = tracks.findIndex(t => t.code === c); return k < 0 ? 99 : k }
  const n = new Map<string, number>(); list.forEach(x => n.set(x.track_code, (n.get(x.track_code) ?? 0) + 1))
  const i = new Map<string, number>()
  return list.map(x => { const k = i.get(x.track_code) ?? 0; i.set(x.track_code, k + 1); return { x, key: (k + 0.5) / n.get(x.track_code)! } })
    .sort((a, b) => a.key - b.key || ord(a.x.track_code) - ord(b.x.track_code)).map(a => a.x)
}

export const totalWeeks = (p: { weeks_hk1: number; weeks_hk2: number }) => p.weeks_hk1 + p.weeks_hk2
export const teachWeeks = (p: { weeks_hk1: number; weeks_hk2: number; rest_weeks: RestWeek[] }) => {
  const rest = new Set(p.rest_weeks.map(r => r.week))
  return Array.from({ length: totalWeeks(p) }, (_, k) => k + 1).filter(w => !rest.has(w))
}

/** Xếp chủ đề vào tuần: cộng dồn số tiết, mỗi tuần dạy ppw tiết. Quá số tuần thì tuần ghi tiếp sau tuần cuối (báo lỗi khi kiểm tra). */
export function layout<T extends { periods: number }>(list: T[], p: { weeks_hk1: number; weeks_hk2: number; rest_weeks: RestWeek[]; periods_per_week: number }) {
  const weeks = teachWeeks(p)
  const ppw = Math.max(1, p.periods_per_week)
  const wk = (k: number) => weeks[k] ?? (weeks.length ? weeks[weeks.length - 1] : 0) + (k - weeks.length + 1)
  let k = 0, left = ppw
  return list.map((x, i) => {
    const from = wk(k); let need = Math.max(1, x.periods)
    while (need > 0) {
      const take = Math.min(need, left); need -= take; left -= take
      if (need > 0) { k++; left = ppw }
    }
    const to = wk(k)
    if (left === 0) { k++; left = ppw }
    return { ...x, seq: i + 1, week_from: from, week_to: to }
  })
}

/** Số tuần dạy cần để dạy hết số tiết */
export const weeksNeeded = (periods: number, ppw: number) => Math.ceil(periods / Math.max(1, ppw))

export function checkPlan(p: Plan, items: PlanItem[], topics: PkgTopic[]) {
  const have = new Set(items.map(i => i.slot + '|' + i.topic_id))
  const covered = topics.filter(t => have.has(t.slot + '|' + t.topic.id)).length
  const W = totalWeeks(p)
  const lastWeek = items.reduce((a, i) => Math.max(a, i.week_to), 0)
  // Chủ đề sau bắt đầu không sớm hơn tuần cuối của chủ đề trước (cùng tuần được khi tuần đó còn tiết); chủ đề dạy qua tuần nghỉ thì học tiếp sau tuần nghỉ
  const sorted = [...items].sort((a, b) => a.seq - b.seq)
  const backward = sorted.filter((x, i) => i > 0 && x.week_from < sorted[i - 1].week_to).length
  const rest = new Set(p.rest_weeks.map(r => r.week))
  const onRest = items.filter(i => rest.has(i.week_from) || rest.has(i.week_to)).length
  const extra = items.filter(i => !topics.some(t => t.slot === i.slot && t.topic.id === i.topic_id)).length
  const checks: [boolean, string, string][] = [
    [covered === topics.length && extra === 0, 'Đủ chủ đề của gói', `${covered}/${topics.length}`],
    [!backward && !onRest, 'Không trùng tuần', backward + onRest ? `${backward + onRest} chủ đề` : ''],
    [lastWeek <= W, 'Không vượt số tuần học', `${lastWeek}/${W}`],
  ]
  return { checks, ok: checks.every(c => c[0]) && items.length > 0, extra }
}

export async function loadPlans(year: string) {
  const { data, error } = await supabase.from('ppct_plans').select(PLAN_COLS).eq('school_year', year).order('version')
  return { plans: (data ?? []) as Plan[], error: error ? planErr(error.message + ' ' + (error.code ?? '')) : '' }
}

/** Tạo bản nháp v1 (hoặc bản nháp mới nhất) và xếp chủ đề vào tuần theo thứ tự tự động */
export async function createPlan(meta: Omit<Plan, 'id' | 'version' | 'status' | 'published_at' | 'updated_at'>, topics: PkgTopic[], tracks: StemTrack[], fill: boolean) {
  const { data: prev } = await supabase.from('ppct_plans').select('version').eq('package_id', meta.package_id).eq('grade', meta.grade)
    .eq('school_year', meta.school_year).order('version', { ascending: false }).limit(1)
  const version = ((prev?.[0] as { version: number } | undefined)?.version ?? 0) + 1
  const ins = await supabase.from('ppct_plans').insert({ ...meta, version }).select('id').single()
  if (ins.error) return { id: '', error: planErr(ins.error.message + ' ' + (ins.error.code ?? '')) }
  const id = (ins.data as { id: string }).id
  if (fill) {
    const e = await savePlan(id, null, itemsFrom(autoOrder(topics, tracks), meta))
    if (e) return { id, error: e }
  }
  return { id, error: '' }
}

export const itemsFrom = (list: PkgTopic[], p: Parameters<typeof layout>[1]): PlanItem[] =>
  layout(list.map(x => ({ track_code: x.track_code, slot: x.slot, topic_id: x.topic.id, periods: Math.max(1, x.topic.periods || 1) })), p)

export async function savePlan(id: string, meta: Partial<Plan> | null, items: PlanItem[] | null) {
  const { error } = await supabase.rpc('ppct_plan_save', { p_plan: id, p_meta: meta, p_items: items })
  return error ? planErr(error.message + ' ' + (error.code ?? '')) : ''
}
