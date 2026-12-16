import { fetchAll, supabase } from './supabase'
import { useEffect, useState } from 'react'
import { contentIds, loadContents } from './packageContent'
import { activeGrades, gradeRange, gradeShort, levelOf } from './eduLevels'

// Trường dùng gói STEM nào (156, 158): trường dùng một hoặc nhiều gói trong năm học, mỗi khối một gói. Trường có thể chỉ áp dụng
// một phần của gói: các phần không áp dụng ghi ở school_package_skips (cả học phần ở một vị trí, hoặc một chủ đề).
// Nâng cấp gói: bản gán cũ kết thúc (ends_on), bản mới bắt đầu từ ngày áp dụng (starts_on, prev_id = bản cũ).
export type SchoolPkgRow = {
  org_id: string; name: string; code: string | null; level: string | null; province_id: string | null; province_name: string | null
  /** 187: xã/phường của trường */
  ward?: string | null
  sp_id: string | null; package_id: string | null; grades: number[] | null; full_package: boolean | null; note: string | null; updated_at: string | null
  starts_on: string | null; ends_on: string | null; prev_id: string | null
  /** 184: thời hạn (năm học bắt đầu … năm học cuối), ngày kích hoạt, lý do ngừng, ngày gán, người gán */
  from_year?: string | null; to_year?: string | null; activated_on?: string | null; stop_reason?: string | null
  created_at?: string | null; created_by_name?: string | null
  /** 197: nội dung gói chốt lúc gán */
  content_id?: string | null
}
export type PkgSkip = { id?: string; school_package_id: string; track_code: string; grade: number; slot: number | null; topic_id: string | null }

export const spErr = (m: string) => (/school_package|schema cache|does not exist|starts_on|ends_on|prev_id/i.test(m) && !/row-level/i.test(m) ? 'Hãy chạy migration 158 trên Supabase.'
  : /row-level|42501|permission|Chỉ quản trị/i.test(m) ? 'Chỉ quản trị nền tảng KDI gán, nâng cấp được gói cho trường.'
  : /Khối đã có gói khác/i.test(m) ? 'Khối đã có gói khác trong năm học này. Mỗi khối chỉ dùng một gói.'
  : /Chỉ gán gói cho trường|Chọn ít nhất một khối|Chọn gói khác|Ngày áp dụng phải sau|đã kết thúc/i.test(m) ? m.replace(/\s*\S*$/, '') + '.'
  : m.replace(/\s+(?:\d{2}|P0|PG)[0-9A-Z]{3}$/, ''))

/** Ngày hôm nay theo giờ máy, dạng 2026-11-19 */
export const todayIso = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) }
/** 2027-01-05 → 05/01/2027 */
export const fmtDay = (d: string | null | undefined) => d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : ''
/** Trạng thái một bản gán theo ngày hôm nay: đang dùng, sắp áp dụng (nâng cấp từ ngày sau), đã kết thúc (lịch sử) */
export function spState(r: Pick<SchoolPkgRow, 'starts_on' | 'ends_on'>, today = todayIso()): 'live' | 'next' | 'ended' {
  if (r.ends_on && r.ends_on < today) return 'ended'
  if (r.starts_on && r.starts_on > today) return 'next'
  return 'live'
}

/** Năm học hiện tại: từ tháng 8 tính sang năm học mới */
export function currentYear(d = new Date()) {
  const y = d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1
  return `${y}-${y + 1}`
}
export const yearLabel = (y: string) => y.replace('-', '–')
export const shiftYear = (y: string, n: number) => { const a = Number(y.slice(0, 4)) + n; return `${a}-${a + 1}` }

/** Khối theo cấp học của trường; trường chưa ghi cấp học (VD liên cấp) chọn được cả 12 khối */
export const LEVEL_GRADES: Record<string, number[]> = {
  tieuhoc: [1, 2, 3, 4, 5], thcs: [6, 7, 8, 9], thpt: [10, 11, 12],
}
/** Khối của các cấp đang dùng (theo Danh mục › Cấp học & khối): 1–12, có Mầm, Chồi, Lá khi bật cấp Mầm non */
export const allGrades = () => activeGrades()
export const gradesOfLevel = (level: string | null | undefined) => {
  if (!level) return allGrades()
  const l = levelOf(level)   // 190: gồm cấp liên cấp (TH–THCS: K1–9…)
  return l ? gradeRange(l.grade_from, l.grade_to) : LEVEL_GRADES[level] ?? []
}

/** K1–K5, K6, K8; mầm non: "Mầm, Chồi, Lá" (ghép: "Lá · K1–K2") */
export function kRange(gs: number[]) {
  const pre = [...gs].filter(g => g < 0).sort((a, b) => a - b).map(gradeShort).join(', ')
  const xs = [...gs].filter(g => g > 0).sort((a, b) => a - b)
  if (!xs.length) return pre || '—'
  const parts: string[] = []; let a = xs[0], b = xs[0]
  for (const g of [...xs.slice(1), NaN]) {
    if (g === b + 1) { b = g; continue }
    parts.push(a === b ? `K${a}` : b === a + 1 ? `K${a}, K${b}` : `K${a}–K${b}`); a = b = g
  }
  return (pre ? pre + ' · ' : '') + parts.join(', ')
}

export async function loadSchoolPkgs(year: string) {
  const [r, s] = await Promise.all([
    // Chỉ trường đã có gói trong năm học (159); trường để chọn khi gán gói tải theo tỉnh ở ô Gán gói
    fetchAll<SchoolPkgRow>(() => supabase.rpc('school_package_schools', { p_year: year }) as any),
    // 184: phần không áp dụng của các bản gán còn hiệu lực trong năm học (thời hạn nhiều năm)
    fetchAll<PkgSkip>(() => supabase.from('school_package_skips').select('id, school_package_id, track_code, grade, slot, topic_id, school_packages!inner(school_year, to_year)')
      .lte('school_packages.school_year', year).gte('school_packages.to_year', year).order('id')),
  ])
  const error = r.error ?? s.error
  const rows = (r.data ?? []) as SchoolPkgRow[]
  const cid = await contentIds(rows.map(x => x.sp_id).filter((x): x is string => !!x)); await loadContents([...cid.values()])
  for (const x of rows) x.content_id = cid.get(x.sp_id ?? '') ?? null
  return { rows, skips: (s.data ?? []) as PkgSkip[], error: error ? spErr(error.message + ' ' + ((error as { code?: string }).code ?? '')) : '' }
}

// ===== 184: thời hạn gói =====
/** Ngày cuối năm học (ước tính 31/05 của năm sau) để tính "sắp hết hạn" */
export const yearEnd = (y: string) => `${y.slice(5, 9)}-05-31`
export const EXPIRE_DAYS = 60
const daysTo = (d: string, today = todayIso()) => Math.round((new Date(d + 'T00:00:00').getTime() - new Date(today + 'T00:00:00').getTime()) / 86400000)
/** Hiệu lực của bản gán: Đang dùng / Sắp áp dụng (chưa tới ngày kích hoạt) / Sắp hết hạn (năm cuối, còn ≤ 60 ngày) / Hết hạn / Ngừng */
export type TermState = 'live' | 'pending' | 'expiring' | 'expired' | 'stopped'
export const TERM_LABEL: Record<TermState, [string, string]> = {
  live: ['Đang dùng', 'good'], pending: ['Sắp áp dụng', ''], expiring: ['Sắp hết hạn', 'warn'], expired: ['Hết hạn', 'bad'], stopped: ['Ngừng', 'inactive'],
}
export function termState(r: Pick<SchoolPkgRow, 'stop_reason' | 'activated_on' | 'to_year' | 'from_year'>, today = todayIso()): TermState {
  if (r.stop_reason) return 'stopped'
  if (r.activated_on && r.activated_on > today) return 'pending'
  const to = r.to_year ?? r.from_year ?? '', cur = currentYear(new Date(today + 'T00:00:00'))
  if (to && to < cur) return 'expired'
  if (to === cur && daysTo(yearEnd(to), today) <= EXPIRE_DAYS) return 'expiring'
  return 'live'
}
/** Số ngày còn tới hết hạn (âm = đã hết) */
export const daysLeft = (r: Pick<SchoolPkgRow, 'to_year' | 'from_year'>) => daysTo(yearEnd(r.to_year ?? r.from_year ?? currentYear()))
/** "2026–2027 → 2028–2029" hoặc "2026–2027" */
export const termText = (r: Pick<SchoolPkgRow, 'to_year' | 'from_year'>) => {
  const a = r.from_year ?? '', b = r.to_year ?? a
  return !a ? '—' : a === b ? yearLabel(a) : `${yearLabel(a)} → ${yearLabel(b)}`
}
/** Thời hạn ngắn: "2026–2029 · 3 năm" (năm đầu của năm học bắt đầu – năm cuối của năm học cuối), 1 năm: "2026–2027" */
export const termShort = (r: Pick<SchoolPkgRow, 'to_year' | 'from_year'>) => {
  const a = r.from_year ?? '', b = r.to_year ?? a
  if (!a) return '—'
  const n = Number(b.slice(0, 4)) - Number(a.slice(0, 4)) + 1
  return `${a.slice(0, 4)}–${b.slice(5, 9)}${n > 1 ? ` · ${n} năm` : ''}`
}
/** Số năm học của thời hạn */
export const termYears = (r: Pick<SchoolPkgRow, 'to_year' | 'from_year'>) => r.from_year && r.to_year ? Number(r.to_year.slice(0, 4)) - Number(r.from_year.slice(0, 4)) + 1 : 1

/** Các năm học có dữ liệu (gói theo thời hạn, phân phối) + năm nay + năm sau, mới nhất trước (184) */
let yearsCache: Promise<string[]> | null = null
export function loadYears(): Promise<string[]> {
  const base = [shiftYear(currentYear(), 1), currentYear(), shiftYear(currentYear(), -1)]
  yearsCache ??= Promise.resolve(supabase.rpc('ph1_years')).then(({ data, error }) => {
    const ys = error ? base : [...new Set([...((data ?? []) as string[]), ...base.slice(0, 2)])]
    return ys.sort((a, b) => b.localeCompare(a))
  }, () => base)
  return yearsCache
}
export function useYears(extra?: string) {
  const [ys, setYs] = useState<string[]>(() => [shiftYear(currentYear(), 1), currentYear(), shiftYear(currentYear(), -1)])
  useEffect(() => { loadYears().then(setYs) }, [])
  return extra && !ys.includes(extra) ? [...ys, extra].sort((a, b) => b.localeCompare(a)) : ys
}
