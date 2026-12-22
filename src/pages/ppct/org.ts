import { supabase, fetchAll } from '../../lib/supabase'
import type { PackageItem, ProgramPackage, ProgramTopic } from '../../lib/programFrame'
import { contentIds, contentItems, loadContents } from '../../lib/packageContent'
import type { StemTrack } from '../../lib/stemTracks'
import { autoOrder, itemsFrom, pkgTopics, teachWeeks, type PkgTopic, type PlanItem, type RestWeek } from './lib'

// Phương án 1 (176): phân phối chương trình của trường theo Gói × Khối, trường tự tạo từ gói (KDI tạo giúp được),
// gửi duyệt, KDI duyệt thì ban hành và báo giáo viên. Không có bản chuẩn của KDI.

export type OrgStatus = 'draft' | 'pending' | 'approved' | 'rejected'
export type OrgRest = RestWeek & { own?: boolean }
export type OrgPlan = {
  id: string; org_id: string; package_id: string; grade: number; school_year: string; status: OrgStatus; name: string
  weeks_hk1: number; weeks_hk2: number; periods_per_week: number; rest_weeks: OrgRest[]; note: string
  /** 178: cách xếp (song song / nối tiếp) và tiết/tuần, tiết/chủ đề, tuần bắt đầu của từng loại */
  layout?: unknown
  /** 179: số phiên bản đang soạn / đang xem, phiên bản đang dùng (null = chưa ban hành lần nào) */
  version?: number; live_version?: number | null
  submitted_by?: string | null; submitted_at: string | null; reviewed_at: string | null; approved_at: string | null; created_by_kdi: boolean
  /** 200: đường duyệt chốt lúc gửi, bước đang chờ (trống = ban giám hiệu) */
  review_route?: 'school' | 'kdi' | 'school_kdi' | null; review_step?: 'school' | 'kdi' | null
  /** 215: lớp áp dụng của bản đang soạn, null = tất cả lớp của khối */
  class_ids?: string[] | null
  created_at: string; updated_at: string
}
/** 179: ảnh chụp một phiên bản đã ban hành */
export type OrgVersion = {
  version: number; approved_at: string; approved_by_name: string; made_by_name: string; items: PlanItem[]
  meta: Pick<OrgPlan, 'name' | 'weeks_hk1' | 'weeks_hk2' | 'periods_per_week' | 'rest_weeks' | 'note' | 'layout'> & { classes?: string[] | null }
}
export type OrgLog = { id: string; plan_id: string; action: 'create' | 'submit' | 'approve' | 'reject' | 'reopen' | 'approve_step' | 'publish' | 'withdraw'; note: string; by_name: string; by_kdi: boolean; at: string }
/** Một khối trường được gán gói trong năm học */
export type OrgSlot = { org_id: string; package_id: string; grade: number; full_package: boolean; sp_id: string
  /** 184: ngày kích hoạt, ngày ngừng / kết thúc, lý do ngừng */
  activated_on?: string | null; starts_on?: string | null; ends_on?: string | null; stop_reason?: string | null
  /** 197: nội dung gói chốt lúc gán cho trường */
  content_id?: string | null }
export type Skip = { school_package_id: string; track_code: string; grade: number; slot: number | null; topic_id: string | null }

export const ORG_STATUS: Record<OrgStatus | 'none', [string, string]> = {
  none: ['Chưa tạo', 'muted'], draft: ['Đang soạn', 'info'], pending: ['Chờ duyệt', 'warn'], approved: ['Đã ban hành', 'ok'], rejected: ['Bị trả lại', 'bad'],
}
export const LOG_NAME: Record<OrgLog['action'], [string, string]> = {
  create: ['Tạo từ gói', 'info'], submit: ['Gửi duyệt', 'warn'], approve: ['Duyệt & ban hành', 'ok'], reject: ['Trả lại', 'bad'], reopen: ['Mở lại để sửa', 'muted'],
  approve_step: ['Trường duyệt, chuyển KDI', 'warn'], publish: ['Ban hành', 'ok'], withdraw: ['Rút lại', 'muted'],
}

export const orgErr = (m: string) => (/ppct_org|schema cache/i.test(m) && /exist|cache|find|function/i.test(m) ? 'Hãy chạy migration 176 trên Supabase.'
  : /row-level|42501/i.test(m) ? 'Bạn không có quyền với phân phối của trường này.'
  : /23505|duplicate/i.test(m) ? 'Khối này đã có bản phân phối trong năm học.'
  : m.replace(/^.*?ERROR:\s*/, '').replace(/\s+(?:\d{2}|P0|PG)[0-9A-Z]{3}$/, ''))   // bỏ mã lỗi ở cuối câu

const p2 = (n: number) => String(n).padStart(2, '0')
/** Ngày ghi 16/12 (toLocaleDateString vi-VN ra 16-12 trên trình duyệt mới) */
export const fmtDay = (s: string | null) => { const d = s ? new Date(s) : null; return d && !isNaN(d.getTime()) ? `${p2(d.getDate())}/${p2(d.getMonth() + 1)}` : '' }
export const fmtAt = (s: string | null) => { const d = s ? new Date(s) : null; return d && !isNaN(d.getTime()) ? `${p2(d.getHours())}:${p2(d.getMinutes())} ${fmtDay(s)}` : '' }

/** Chủ đề trường học ở khối theo gói, bỏ phần trường không áp dụng (không dùng trọn gói) */
export function orgTopics(topics: ProgramTopic[], items: PackageItem[], s: OrgSlot, skips: Skip[], tracks: StemTrack[]): PkgTopic[] {
  // 197: theo nội dung chốt lúc gán, không theo gói hiện tại
  const own = contentItems(s.content_id)
  const all = own ? pkgTopics(topics, own, s.content_id!, s.grade, tracks) : pkgTopics(topics, items, s.package_id, s.grade, tracks)
  if (s.full_package) return all
  const sk = skips.filter(k => k.school_package_id === s.sp_id && k.grade === s.grade)
  return all.filter(t => !sk.some(k => k.topic_id ? k.topic_id === t.topic.id : k.track_code === t.track_code && k.slot === t.slot))
}

/** Lịch năm học của trường (curriculum_calendar tự lấy lịch chung của KDI khi trường chưa có lịch riêng) */
export async function orgCalendar(org: string, year: string): Promise<{ weeks_hk1: number; weeks_hk2: number; rest_weeks: OrgRest[] } | null> {
  const rows = await calRows(org, year)
  if (!rows.length) return null
  return {
    weeks_hk1: rows.filter(r => r.term === 1).length,
    weeks_hk2: rows.filter(r => r.term !== 1).length,
    rest_weeks: rows.map((r, i) => ({ r, i })).filter(x => x.r.week == null).map(x => ({ week: x.i + 1, label: x.r.holiday || 'Nghỉ' })),
  }
}

type CalRow = { week: number | null; term: number; holiday: string | null; starts_on?: string | null; off_days?: number | null }
/** Tuần học có ngày nghỉ lẻ (chưa đủ 5 ngày nên vẫn là tuần học): số ngày nghỉ + tên ngày nghỉ, theo số tuần học */
export type OffDays = Record<number, { days: number; label: string }>
export async function orgOffDays(org: string, year: string): Promise<OffDays> {
  const rows = await calRows(org, year)
  return Object.fromEntries(rows.map((r, i) => ({ r, w: i + 1 })).filter(x => x.r.week != null && (x.r.off_days ?? 0) > 0)
    .map(x => [x.w, { days: x.r.off_days!, label: x.r.holiday || 'Ngày nghỉ' }]))
}
async function calRows(org: string, year: string): Promise<CalRow[]> {
  const { data } = await supabase.rpc('curriculum_calendar', { p_org: org, p_year: year })
  return (data as CalRow[]) ?? []
}
/** Ngày thứ Hai của tuần 1 trong lịch năm học của trường (để ghi ngày cạnh số tuần) */
export async function orgWeek1(org: string, year: string): Promise<Date | null> {
  const r = (await calRows(org, year))[0]
  if (!r?.starts_on) return null
  const d = new Date(r.starts_on + 'T00:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d
}

/** 258: thứ Hai tuần 1 của nhiều trường trong một lần gọi; chưa chạy migration 258 thì gọi từng trường như cũ */
export async function orgWeek1Many(orgs: string[], year: string): Promise<Map<string, Date | null>> {
  const out = new Map<string, Date | null>(orgs.map(o => [o, null]))
  if (!orgs.length) return out
  const { data, error } = await supabase.rpc('curriculum_week1_many', { p_orgs: orgs, p_year: year })
  if (error) { await Promise.all(orgs.map(async o => out.set(o, await orgWeek1(o, year)))); return out }
  for (const r of (data ?? []) as { org_id: string; starts_on: string }[]) out.set(r.org_id, new Date(r.starts_on + 'T00:00:00'))
  return out
}

/** Khối trường được gán gói (bản gán chưa kết thúc) và phần trường không áp dụng */
export async function loadSlots(year: string, org: string | null) {
  // 184: gói còn hiệu lực trong năm học (năm nằm trong thời hạn); bản đã ngừng vẫn lấy (hiện "Ngừng", không tạo mới được)
  let q = supabase.from('school_packages').select('id, org_id, package_id, grades, full_package, activated_on, starts_on, ends_on, stop_reason, school_package_skips(track_code, grade, slot, topic_id)')
    .lte('school_year', year).gte('to_year', year).or('ends_on.is.null,stop_reason.not.is.null')
  if (org) q = q.eq('org_id', org)
  const { data, error } = await q
  type Row = { id: string; org_id: string; package_id: string; grades: number[] | null; full_package: boolean; activated_on?: string | null; starts_on?: string | null; ends_on?: string | null; stop_reason?: string | null
    school_package_skips: Omit<Skip, 'school_package_id'>[] | null }
  const rows = (data ?? []) as Row[]
  const cid = await contentIds(rows.map(r => r.id)); await loadContents([...cid.values()])
  const slots: OrgSlot[] = rows.flatMap(r => (r.grades ?? []).map(g => ({ org_id: r.org_id, package_id: r.package_id, grade: g, full_package: r.full_package, sp_id: r.id,
    activated_on: r.activated_on ?? null, starts_on: r.starts_on ?? null, ends_on: r.ends_on ?? null, stop_reason: r.stop_reason ?? null, content_id: cid.get(r.id) ?? null })))
  const skips: Skip[] = rows.flatMap(r => (r.school_package_skips ?? []).map(k => ({ ...k, school_package_id: r.id })))
  return { slots: slots.sort((a, b) => a.grade - b.grade), skips, error: error ? error.message : '' }
}

/** Đang xem với vai trò Sở / Phòng (đổi vai trò thì trang tải lại nên hỏi một lần mỗi lần tải trang) */
let deptQ: Promise<boolean> | null = null
export const deptView = () => deptQ ??= Promise.all([supabase.rpc('is_authority'), supabase.rpc('is_platform_admin')]).then(([a, k]) => a.data === true && k.data !== true)

export async function loadOrgPlans(year: string, org: string | null) {
  // Sở / Phòng chỉ đọc được bản đã ban hành (chốt 08/12): khối không có bản thì trường có thể đang soạn hoặc chờ duyệt, nên ghi "Chưa ban hành"
  // thay "Chưa tạo"; khối đang soạn phiên bản mới thì bản đã ban hành vẫn đang dùng
  const dept = await deptView()
  if (dept) ORG_STATUS.none = ['Chưa ban hành', 'muted']
  let q = supabase.from('ppct_org_plans').select('*').eq('school_year', year)
  if (org) q = q.eq('org_id', org)
  const { data, error } = await q
  const all = (data ?? []) as OrgPlan[]
  const plans = dept ? all.map(p => p.live_version != null ? { ...p, status: 'approved' as const } : p) : all
  return { plans, error: error ? orgErr(error.message + ' ' + (error.code ?? '')) : '' }
}

/** Trạng thái để đếm và hiện chính: khối đã có bản ban hành thì vẫn là Đã ban hành khi trường đang soạn phiên bản mới (16/12) */
export const planSt = (p?: OrgPlan | null): OrgStatus | 'none' => !p ? 'none' : p.live_version != null ? 'approved' : p.status
/** Phiên bản mới đang làm trên khối đã ban hành: Đang soạn / Chờ duyệt / Bị trả lại; null = không có */
export const planNew = (p?: OrgPlan | null): OrgStatus | null => p && p.live_version != null && p.status !== 'approved' ? p.status : null

export const slotKey = (x: { org_id: string; package_id: string; grade: number }) => `${x.org_id}|${x.package_id}|${x.grade}`

export const defaultPpw = (periods: number, teach: number) => Math.max(1, Math.ceil(periods / Math.max(1, teach)))

/** Tạo từ gói: tuần học và tuần nghỉ theo lịch năm học của trường, chủ đề xếp tự động (các loại chương trình đan xen đều) */
export async function createFromPackage(s: OrgSlot, year: string, pkg: ProgramPackage | undefined, topics: PkgTopic[], tracks: StemTrack[]) {
  if (!topics.length) return { id: '', error: `Gói không có chủ đề nào ở khối ${s.grade}.` }
  const cal = (await orgCalendar(s.org_id, year)) ?? { weeks_hk1: 18, weeks_hk2: 17, rest_weeks: [] }
  const periods = topics.reduce((a, t) => a + Math.max(1, t.topic.periods || 1), 0)
  const meta = { ...cal, periods_per_week: defaultPpw(periods, teachWeeks(cal).length), name: `${pkg?.name ?? 'Gói'} K${s.grade}`, note: '' }
  const items = itemsFrom(autoOrder(topics, tracks), meta)
  const { data, error } = await supabase.rpc('ppct_org_create', { p_org: s.org_id, p_package: s.package_id, p_grade: s.grade, p_year: year, p_meta: meta, p_items: items })
  return { id: (data as string) ?? '', error: error ? orgErr(error.message + ' ' + (error.code ?? '')) : '' }
}

export async function saveOrgPlan(id: string, meta: Partial<OrgPlan> & { classes: string[] | null }, items: PlanItem[],
  /** updated_at của bản lúc mở ra sửa: người khác vừa lưu trước thì máy chủ báo, không ghi đè (225) */
  seen?: string) {
  const { data, error } = await supabase.rpc('ppct_org_save', { p_plan: id, p_meta: meta, p_items: items, p_seen: seen || null })
  return { status: data as OrgStatus | null, error: error ? orgErr(error.message + ' ' + (error.code ?? '')) : '' }
}
export async function orgRpc(fn: 'ppct_org_submit' | 'ppct_org_review' | 'ppct_org_delete' | 'ppct_org_withdraw', args: Record<string, unknown>) {
  const { error } = await supabase.rpc(fn, args)
  return error ? orgErr(error.message + ' ' + (error.code ?? '')) : ''
}

/** 183: bản phân phối đang dùng của trường (đã ban hành ít nhất một lần) và chủ đề của phiên bản đang dùng */
/** 215: classes = lớp áp dụng của phiên bản đang dùng, null = tất cả lớp của khối */
export type LivePlan = { plan: OrgPlan; items: PlanItem[]; classes: string[] | null }
/** 215: lớp có học theo bản phân phối đang dùng không (đúng khối và nằm trong lớp áp dụng) */
export const liveHas = (b: LivePlan | undefined, c: { id: string; grade: number }) =>
  !!b && b.plan.grade === c.grade && (!b.classes || b.classes.includes(c.id))
/** 225: mã các bản phân phối đang dùng (mỗi trường × khối một bản, theo gói còn hiệu lực). Nâng cấp gói giữa năm: bản theo gói cũ chỉ còn ở
 *  lịch sử khi bản theo gói mới đã ban hành. null = chưa đọc được (chưa chạy migration), khi đó không lọc */
export async function currentIds(year: string, org: string | null = null): Promise<Set<string> | null> {
  const { data, error } = await supabase.rpc('ppct_org_current_ids', { p_year: year, p_org: org })
  return error ? null : new Set((data ?? []) as string[])
}
export const isLive = (p?: { live_version?: number | null } | null) => p?.live_version != null
export async function loadLivePlans(year: string, org: string): Promise<{ list: LivePlan[]; error: string }> {
  const [{ data, error }, on] = await Promise.all([supabase.from('ppct_org_plans').select('*').eq('school_year', year).eq('org_id', org).not('live_version', 'is', null), currentIds(year, org)])
  const plans = ((data ?? []) as OrgPlan[]).filter(p => !on || on.has(p.id))
  if (error || !plans.length) return { list: [], error: error ? orgErr(error.message + ' ' + (error.code ?? '')) : '' }
  const v = await supabase.from('ppct_org_versions').select('plan_id, version, items, meta').in('plan_id', plans.map(p => p.id))
  const rows = (v.data ?? []) as { plan_id: string; version: number; items: PlanItem[]; meta: OrgVersion['meta'] | null }[]
  return {
    list: plans.map(p => { const r = rows.find(r => r.plan_id === p.id && r.version === p.live_version)
      return { plan: p, items: r?.items ?? [], classes: Array.isArray(r?.meta?.classes) ? r!.meta!.classes! : null } }).sort((a, b) => a.plan.grade - b.plan.grade),
    error: v.error ? orgErr(v.error.message) : '',
  }
}
/** 215: lớp của khối trong năm học (lớp không gắn năm học tính cho mọi năm), sắp theo tên */
export type GradeCls = { id: string; name: string; grade: number }
export async function loadOrgClasses(org: string, year: string): Promise<GradeCls[]> {
  const { data } = await supabase.from('classes').select('id, name, grade, year_id, academic_years(name)').eq('org_id', org).order('name')
  return ((data ?? []) as unknown as (GradeCls & { year_id: string | null; academic_years: { name: string } | null })[])
    .filter(c => !c.year_id || c.academic_years?.name === year).map(({ id, name, grade }) => ({ id, name, grade }))
}
/** 215: ghi lớp áp dụng gọn: "Tất cả · 5 lớp" / "3/5 lớp" */
export function clsText(sel: string[] | null | undefined, all: GradeCls[]): { short: string; names: string } {
  if (!sel) return { short: `Tất cả · ${all.length} lớp`, names: all.map(c => c.name).join(', ') }
  const on = all.filter(c => sel.includes(c.id))
  return { short: `${on.length}/${all.length} lớp`, names: on.map(c => c.name).join(', ') }
}
/** 183: giáo viên ghi nhận đã dạy chủ đề cho lớp (theo bản phân phối của trường) */
export type OrgTaught = { plan_id: string; class_id: string; slot: number; topic_id: string; periods: number; taught_at: string }
export async function loadOrgTaught(planIds: string[]): Promise<OrgTaught[]> {
  if (!planIds.length) return []
  const { data } = await fetchAll(() => supabase.from('ppct_org_taught').select('plan_id, class_id, slot, topic_id, periods, taught_at').in('plan_id', planIds).order('plan_id').order('class_id').order('slot').order('topic_id'))
  return (data ?? []) as OrgTaught[]
}

/** 184: khối có tạo phân phối được không (gói đã kích hoạt, chưa ngừng); trả lý do nếu không */
export function slotBlock(s: Pick<OrgSlot, 'activated_on' | 'ends_on' | 'stop_reason'> | undefined, today = new Date().toISOString().slice(0, 10)): string {
  if (!s) return ''
  if (s.stop_reason && s.ends_on && s.ends_on <= today) return `Gói đã ngừng từ ${s.ends_on.slice(8, 10)}/${s.ends_on.slice(5, 7)}/${s.ends_on.slice(0, 4)}`
  if (s.activated_on && s.activated_on > today) return `Sắp áp dụng · kích hoạt ${s.activated_on.slice(8, 10)}/${s.activated_on.slice(5, 7)}/${s.activated_on.slice(0, 4)}`
  return ''
}
