import { supabase } from '../../lib/supabase'
import { layout, PLAN_COLS, totalWeeks, type Plan, type PlanItem, type RestWeek, type SchoolPlan } from './lib'

// Lịch của trường (171, 172) = bản chuẩn trường đang dùng, bỏ chủ đề "Trường chọn" trường không chọn (lịch dồn lên),
// cộng tuần nghỉ của trường (các chủ đề sau lùi lại), rồi dời tuần từng chủ đề trường đã chọn.

export type Move = { slot: number; topic_id: string; week_from: number }
export type SchoolRest = RestWeek & { school: true }
export type SItem = PlanItem & { base_from: number; moved: boolean }
export type Taught = { school_plan_id: string; class_id: string; slot: number; topic_id: string; periods: number; taught_at: string }
export type SchoolBundle = {
  sp: SchoolPlan; plan: Plan; items: PlanItem[]; skips: Set<string>; rests: RestWeek[]; moves: Move[]
  pending: Plan | null
}
export const itemKey = (x: { slot: number; topic_id: string }) => x.slot + '|' + x.topic_id

// Dời tuần = trường lùi một chủ đề sang tuần sau; các chủ đề sau nó lùi theo (không đổi thứ tự, không chồng nhau).
// natural: tuần chủ đề bắt đầu nếu không dời chính nó; std_from: tuần theo bản chuẩn (chưa có điều chỉnh của trường).
export type SItem2 = SItem & { natural: number; std_from: number }
export function schoolSchedule(b: Pick<SchoolBundle, 'plan' | 'items' | 'skips' | 'rests' | 'moves'>) {
  const rest_weeks = mergeRest(b.plan.rest_weeks, b.rests)
  const p = { ...b.plan, rest_weeks }
  const kept = [...b.items].sort((a, c) => a.seq - c.seq).filter(i => !b.skips.has('t|' + i.topic_id) && !b.skips.has(`m|${i.track_code}|${i.slot}`))
  const std = new Map(layout(kept.map(x => ({ ...x })), b.plan).map(x => [itemKey(x), x.week_from]))
  const mv = new Map(b.moves.map(m => [itemKey(m), m.week_from]))
  const rest = new Set(rest_weeks.map(r => r.week))
  const W = totalWeeks(p)
  const weeks = Array.from({ length: W }, (_, k) => k + 1).filter(w => !rest.has(w))
  const wk = (k: number) => weeks[k] ?? (weeks.length ? weeks[weeks.length - 1] : 0) + (k - weeks.length + 1)
  const ppw = Math.max(1, p.periods_per_week)
  let k = 0, left = ppw
  const items: SItem2[] = kept.map((x, i) => {
    const natural = wk(k)
    const target = mv.get(itemKey(x))
    if (target != null && target > natural) { const j = weeks.indexOf(target); k = j >= 0 ? j : weeks.findIndex(w => w > target); if (k < 0) k = weeks.length; left = ppw }
    const from = wk(k); let need = Math.max(1, x.periods)
    while (need > 0) { const t = Math.min(need, left); need -= t; left -= t; if (need > 0) { k++; left = ppw } }
    const to = wk(k)
    if (left === 0) { k++; left = ppw }
    return { ...x, seq: i + 1, week_from: from, week_to: to, base_from: natural, natural, std_from: std.get(itemKey(x)) ?? from, moved: from !== natural }
  })
  return { plan: p, items, total: kept.length, all: b.items.length }
}

export function mergeRest(std: RestWeek[], school: RestWeek[]) {
  const m = new Map<number, RestWeek>()
  std.forEach(r => m.set(r.week, r)); school.forEach(r => m.set(r.week, r))
  return [...m.values()].sort((a, b) => a.week - b.week)
}

/** Tuần chọn được khi dời chủ đề: từ tuần tự nhiên của nó (sau chủ đề trước) tới 10 tuần học sau, không quá cuối năm */
export function moveRange(it: SItem2, plan: Plan) {
  const rest = new Set(plan.rest_weeks.map(r => r.week))
  const res: number[] = []
  for (let w = it.natural; w <= totalWeeks(plan) && res.length < 11; w++) if (!rest.has(w)) res.push(w)
  if (!res.includes(it.week_from)) res.push(it.week_from)
  return res
}

/** Lịch tuần của năm học: lịch riêng của trường, không có thì lịch chung của KDI (curriculum_calendar, 095). Không còn mặc định 5/9. */
async function calendarStarts(orgId: string, year: string) {
  const { data } = await supabase.rpc('curriculum_calendar', { p_org: orgId, p_year: year })
  return ((data ?? []) as { starts_on: string }[]).map(r => r.starts_on).filter(Boolean).sort()
}
const weekFrom = (starts: string[]) => {
  const today = new Date().toISOString().slice(0, 10)
  return starts.filter(d => d <= today).length
}
/** Tuần học hiện tại (tính cả tuần nghỉ, như số tuần của bản phân phối). missing: chưa có lịch năm học nào, kể cả lịch chung */
export async function currentWeek(orgId: string, year: string) {
  const starts = await calendarStarts(orgId, year)
  if (!starts.length) return { week: 0, start: null as Date | null, missing: true }
  return { week: weekFrom(starts), start: new Date(starts[0] + 'T00:00:00') as Date | null, missing: false }
}
export const weekDates = (start: Date, w: number) => {
  const a = new Date(start.getTime() + (w - 1) * 7 * 86400000)
  // về thứ Hai của tuần
  a.setDate(a.getDate() - ((a.getDay() + 6) % 7))
  const b = new Date(a.getTime() + 4 * 86400000)
  const f = (d: Date) => `${d.getDate()}/${d.getMonth() + 1}`
  return `${f(a)} – ${f(b)}`
}

/** Bản của trường trong năm học kèm bản chuẩn, chủ đề, phần trường không chọn, tuần nghỉ và dời tuần */
export async function loadSchoolBundles(orgId: string | null, year: string): Promise<{ list: SchoolBundle[]; error: string }> {
  await supabase.rpc('ppct_school_apply_due', { p_org: orgId })
  let sq = supabase.from('ppct_school_plans').select('*').eq('school_year', year)
  if (orgId) sq = sq.eq('org_id', orgId)
  const s = await sq.order('grade')
  if (s.error) return { list: [], error: /ppct_school|schema cache/i.test(s.error.message) ? 'Hãy chạy migration 171–172 trên Supabase.' : s.error.message }
  const sps = (s.data ?? []) as SchoolPlan[]
  if (!sps.length) return { list: [], error: '' }
  const planIds = [...new Set(sps.flatMap(x => [x.plan_id, x.pending_plan_id].filter(Boolean) as string[]))]
  const spIds = sps.map(x => x.id)
  const [p, it, sk, r, m] = await Promise.all([
    supabase.from('ppct_plans').select(PLAN_COLS).in('id', planIds),
    supabase.from('ppct_plan_items').select('plan_id, seq, track_code, slot, topic_id, periods, week_from, week_to').in('plan_id', [...new Set(sps.map(x => x.plan_id))]),
    supabase.from('school_packages').select('id, org_id, package_id, full_package, school_package_skips(track_code, grade, slot, topic_id)').in('org_id', [...new Set(sps.map(x => x.org_id))]).eq('school_year', year).is('ends_on', null),
    supabase.from('ppct_school_rest').select('school_plan_id, week, label').in('school_plan_id', spIds),
    supabase.from('ppct_school_moves').select('school_plan_id, slot, topic_id, week_from').in('school_plan_id', spIds),
  ])
  const plans = new Map(((p.data ?? []) as Plan[]).map(x => [x.id, x]))
  const items = (it.data ?? []) as (PlanItem & { plan_id: string })[]
  type Sk = { track_code: string; grade: number; slot: number | null; topic_id: string | null }
  const pkgs = (sk.data ?? []) as { org_id: string; package_id: string; full_package: boolean; school_package_skips: Sk[] }[]
  const rests = (r.data ?? []) as { school_plan_id: string; week: number; label: string }[]
  const moves = (m.data ?? []) as (Move & { school_plan_id: string })[]
  const list = sps.filter(x => plans.has(x.plan_id)).map(x => {
    const pk = pkgs.find(k => k.package_id === x.package_id && k.org_id === x.org_id)
    const skips = new Set<string>()
    if (pk && !pk.full_package) for (const k of pk.school_package_skips ?? []) {
      if (k.grade !== x.grade) continue
      if (k.topic_id) skips.add('t|' + k.topic_id); else if (k.slot != null) skips.add(`m|${k.track_code}|${k.slot}`)
    }
    return {
      sp: x, plan: plans.get(x.plan_id)!, items: items.filter(i => i.plan_id === x.plan_id), skips,
      rests: rests.filter(z => z.school_plan_id === x.id).map(z => ({ week: z.week, label: z.label })),
      moves: moves.filter(z => z.school_plan_id === x.id), pending: x.pending_plan_id ? plans.get(x.pending_plan_id) ?? null : null,
    }
  })
  return { list, error: '' }
}

export async function loadTaught(spIds: string[]) {
  if (!spIds.length) return [] as Taught[]
  const { data } = await supabase.from('ppct_taught').select('school_plan_id, class_id, slot, topic_id, periods, taught_at').in('school_plan_id', spIds)
  return (data ?? []) as Taught[]
}

/** Khối chậm bao nhiêu tuần: lớp chậm nhất, tính từ tuần cuối của chủ đề đầu tiên lớp chưa dạy */
export function lagOf(items: SItem[], taught: Taught[], classIds: string[], now: number) {
  let lag = 0
  for (const c of classIds) {
    const done = new Set(taught.filter(t => t.class_id === c).map(itemKey))
    const first = items.find(i => !done.has(itemKey(i)))
    if (first && first.week_to < now) lag = Math.max(lag, now - first.week_to)
  }
  return lag
}

/** Tuần hiện tại của nhiều trường một lần. Trường chưa có lịch (cả lịch chung) thì không có trong kết quả: không tính chậm tiến độ */
export async function currentWeeks(orgIds: string[], year: string) {
  const m = new Map<string, number>()
  const res = await Promise.all(orgIds.map(o => calendarStarts(o, year)))
  orgIds.forEach((o, i) => { if (res[i].length) m.set(o, weekFrom(res[i])) })
  return m
}
export type LogRow = { id: number; school_plan_id: string; actor_name: string; by_kdi: boolean; action: string; created_at: string }
export async function loadLogs(spIds: string[]) {
  if (!spIds.length) return [] as LogRow[]
  const { data } = await supabase.from('ppct_school_log').select('id, school_plan_id, actor_name, by_kdi, action, created_at').in('school_plan_id', spIds).order('created_at', { ascending: false })
  return (data ?? []) as LogRow[]
}
