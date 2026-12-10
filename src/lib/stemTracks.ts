import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// Danh mục loại chương trình (migration 062, 064, 147): 4 loại CT1–CT4 (Bài học STEM, Trải nghiệm STEM cơ bản / nâng cao,
// Nghiên cứu khoa học kĩ thuật) và các loại KDI thêm sau — tên, mô tả, môn học, cấp học, hình thức, đối tượng, thời lượng
// và các thiết lập KDI cấu hình cho trường. KDI sửa ở "Chương trình giáo dục → Gói STEM → Các loại chương trình".
export type StemLevel = 'mamnon' | 'tieuhoc' | 'thcs' | 'thpt' | 'thpt_nghe'
export type EduActivity = '' | 'chinh_khoa' | 'tang_cuong' | 'theo_nhu_cau'
export type ScheduleMode = 'subject' | 'timetable' | 'register'
export type StemTrack = {
  code: string; name: string; title: string; description: string; subjects: string[]; levels: StemLevel[]; sort?: number; active?: boolean; updated_at?: string
  // 147: thông tin chung theo sheet Overview và thiết lập cho trường
  form?: string; edu_activity?: EduActivity; teachers?: string; audience?: string; duration?: string; notes?: string
  school_pick_topics?: boolean; school_arrange_ppct?: boolean; schedule_mode?: ScheduleMode
  // 149: false = không chia học phần, chỉ hiện chủ đề theo khối
  use_modules?: boolean
  // 155: mã hiển thị KDI tự đặt (để trống = dùng mã gốc). Mã gốc CT1… giữ nguyên làm khoá dữ liệu
  label?: string
  // 182: thiết lập cho trường (thay school_pick_topics / school_arrange_ppct, hai cột cũ tự đồng bộ)
  pick_mode?: PickMode; min_per_module?: number | null; min_total?: number | null; order_mode?: OrderMode; week_mode?: WeekMode
  // 205: hình nền thẻ loại: màu (null = theo mã) và ảnh tải lên
  color?: string | null; bg_url?: string | null
}
export type PickMode = 'all' | 'module' | 'topic'
export type OrderMode = 'fixed' | 'in_module' | 'free'
export type WeekMode = 'school' | 'kdi'
export const PICK_MODES: [PickMode, string][] = [['all', 'Học đủ (không bỏ được)'], ['module', 'Chọn cả học phần'], ['topic', 'Chọn chủ đề (trong học phần)']]
export const ORDER_MODES: [OrderMode, string][] = [['fixed', 'Giữ thứ tự của KDI'], ['in_module', 'Trường đổi trong học phần'], ['free', 'Trường đổi tự do (cả học phần)']]
export const WEEK_MODES: [WeekMode, string][] = [['school', 'Trường tự xếp tuần'], ['kdi', 'Theo tuần KDI xếp (trường chỉ xem)']]
/** Thiết lập cho trường của một loại; bản chưa chạy migration 182 thì suy từ hai cột cũ */
export const pickModeOf = (t?: StemTrack): PickMode => t?.pick_mode ?? (t?.school_pick_topics ? 'topic' : 'module')
export const orderModeOf = (t?: StemTrack): OrderMode => t?.order_mode ?? 'fixed'
/** Mô tả ngắn thiết lập cho trường: dùng ở chi tiết loại và danh sách */
export function schoolRules(t: StemTrack) {
  const pm = pickModeOf(t), om = orderModeOf(t)
  const pick = pm === 'all' ? 'Học đủ chủ đề' : pm === 'module' ? 'Trường chọn học phần' : 'Trường chọn chủ đề'
  const min = pm === 'all' ? '' : [pm === 'topic' && t.min_per_module ? `≥ ${t.min_per_module}/học phần` : '', t.min_total ? `≥ ${t.min_total} cả năm` : ''].filter(Boolean).join(', ')
  return { pick: min ? `${pick} (${min})` : pick, order: om === 'fixed' ? 'Giữ thứ tự KDI' : om === 'in_module' ? (t.use_modules === false ? 'Trường đổi thứ tự' : 'Trường đổi thứ tự trong học phần') : 'Trường đổi thứ tự tự do',
    week: weekModeOf(t) === 'school' ? 'Trường tự xếp tuần' : 'Tuần theo KDI' }
}
export const weekModeOf = (t?: StemTrack): WeekMode => t?.week_mode ?? (t?.school_arrange_ppct === false ? 'kdi' : 'school')

export const STEM_LEVELS: [StemLevel, string][] = [['mamnon', 'Mầm non'], ['tieuhoc', 'Tiểu học'], ['thcs', 'THCS'], ['thpt', 'THPT'], ['thpt_nghe', 'THPT Nghề']]
export const STEM_LEVEL_NAME = Object.fromEntries(STEM_LEVELS) as Record<StemLevel, string>
export const EDU_ACTIVITIES: [EduActivity, string][] = [['', 'Chưa chọn'], ['chinh_khoa', 'Chính khóa'], ['tang_cuong', 'Tăng cường'], ['theo_nhu_cau', 'Theo nhu cầu']]
export const EDU_ACTIVITY_NAME = Object.fromEntries(EDU_ACTIVITIES) as Record<EduActivity, string>
export const SCHEDULE_MODES: [ScheduleMode, string][] = [
  ['subject', 'Dạy trong tiết môn học (thay bài SGK)'], ['timetable', 'Xếp vào thời khóa biểu (tiết riêng)'], ['register', 'Học sinh đăng ký, xếp lớp riêng']]
export const SCHEDULE_MODE_NAME = Object.fromEntries(SCHEDULE_MODES) as Record<ScheduleMode, string>

const ALL3: StemLevel[] = ['tieuhoc', 'thcs', 'thpt']
export const DEFAULT_TRACKS: StemTrack[] = [
  { code: 'CT1', name: 'Bài học STEM', title: 'Bài học STEM', description: 'Dạy bài học của một hoặc nhiều môn theo phương thức STEM, xuất phát từ yêu cầu cần đạt của môn và SGK.',
    subjects: ['Toán', 'Tự nhiên và Xã hội', 'Khoa học', 'Khoa học tự nhiên', 'Vật lí', 'Hóa học', 'Sinh học'], levels: ALL3, sort: 1,
    edu_activity: 'chinh_khoa', use_modules: false, school_pick_topics: true, school_arrange_ppct: true, schedule_mode: 'subject' },
  { code: 'CT2', name: 'Trải nghiệm STEM cơ bản', title: 'Trải nghiệm STEM cơ bản', description: 'Chủ đề, dự án trải nghiệm STEM tiếp nối, mở rộng bài học STEM ở mức vận dụng.',
    subjects: [], levels: ALL3, sort: 2, edu_activity: 'tang_cuong', school_pick_topics: false, school_arrange_ppct: true, schedule_mode: 'timetable' },
  { code: 'CT3', name: 'Trải nghiệm STEM nâng cao', title: 'Trải nghiệm STEM nâng cao', description: 'Giáo dục STEM về lập trình, robot, AI, IoT và giáo dục STEM ngoài nhà trường.',
    subjects: [], levels: ALL3, sort: 3, edu_activity: 'theo_nhu_cau', school_pick_topics: false, school_arrange_ppct: true, schedule_mode: 'register' },
  { code: 'CT4', name: 'Nghiên cứu khoa học, kĩ thuật', title: 'Nghiên cứu khoa học, kĩ thuật', description: 'Đề tài, dự án nghiên cứu khoa học của cá nhân hoặc nhóm, có giáo viên / nhà khoa học hướng dẫn.',
    subjects: [], levels: ALL3, sort: 4, edu_activity: 'theo_nhu_cau', use_modules: false, school_pick_topics: false, school_arrange_ppct: true, schedule_mode: 'subject' },
]

let cache: StemTrack[] | null = null
let pending: Promise<StemTrack[]> | null = null
const subs = new Set<(t: StemTrack[]) => void>()

function fetchTracks(force = false): Promise<StemTrack[]> {
  if (cache && !force) return Promise.resolve(cache)
  if (!pending || force) {
    pending = Promise.resolve(supabase.from('stem_tracks').select('*').order('sort').order('code')).then(({ data, error }) => {
      cache = !error && data?.length ? (data as StemTrack[]) : DEFAULT_TRACKS
      pending = null
      subs.forEach(f => f(cache!))
      return cache
    })
  }
  return pending
}

// Màu của từng loại: CT1–CT4 giữ màu cũ (CT5 cũ để màu cho dữ liệu chưa chuyển), loại thêm sau lấy màu theo mã (ổn định giữa các lần mở)
const BASE_COLOR: Record<string, string> = { CT1: '#64748b', CT2: '#2e95f2', CT3: '#7c3aed', CT4: '#dc2626', CT5: '#16a34a' }
const EXTRA_COLOR = ['#0f766e', '#b45309', '#be185d', '#4338ca', '#15803d', '#a21caf', '#0369a1', '#9a3412']
/** Màu mặc định theo mã (chưa tính màu KDI chọn) */
export function defTrackColor(code: string): string {
  if (BASE_COLOR[code]) return BASE_COLOR[code]
  let h = 0
  for (const c of code) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return EXTRA_COLOR[h % EXTRA_COLOR.length]
}
export function trackColor(code: string): string {
  // 205: KDI chọn màu cho loại ở form (Hình nền); chưa chọn thì màu mặc định theo mã
  const own = (cache ?? []).find(t => t.code === code)?.color
  if (own) return own
  if (BASE_COLOR[code]) return BASE_COLOR[code]
  let h = 0
  for (const c of code) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return EXTRA_COLOR[h % EXTRA_COLOR.length]
}
/** Bảng màu tra theo mã, có màu cho cả mã chưa biết: PROGRAM_COLOR[code] */
export const TRACK_COLOR: Record<string, string> = new Proxy(BASE_COLOR, { get: (_t, k) => (typeof k === 'string' ? trackColor(k) : undefined) })

/** Mã hiển thị của loại chương trình: KDI đặt ở Gói STEM → Các loại chương trình; chưa đặt thì dùng mã gốc. */
export function trackLabel(code: string | null | undefined): string {
  if (!code) return ''
  return (cache ?? DEFAULT_TRACKS).find(t => t.code === code)?.label?.trim() || code
}

/** Tên loại chương trình (vd "Bài học STEM") cho cột "Loại CT" của bảng; chưa tải danh mục thì dùng mã. */
export function trackName(code: string | null | undefined): string {
  if (!code) return ''
  return (cache ?? DEFAULT_TRACKS).find(t => t.code === code)?.name?.trim() || trackLabel(code)
}

/** Danh mục loại chương trình dùng chung trong phiên; `reload()` sau khi sửa để tất cả màn cập nhật.
 *  `codes`: mã các loại đang dùng (để chọn khi soạn mới); `allCodes`: gồm cả loại đã ngừng dùng (để lọc dữ liệu cũ). */
export function useStemTracks() {
  const [tracks, setTracks] = useState<StemTrack[]>(cache ?? DEFAULT_TRACKS)
  useEffect(() => {
    subs.add(setTracks)
    fetchTracks().then(setTracks)
    return () => { subs.delete(setTracks) }
  }, [])
  const byCode = Object.fromEntries(tracks.map(t => [t.code, t])) as Record<string, StemTrack | undefined>
  const allCodes = tracks.map(t => t.code)
  const codes = tracks.filter(t => t.active !== false).map(t => t.code)
  return { tracks, byCode, codes, allCodes, reload: () => fetchTracks(true) }
}
