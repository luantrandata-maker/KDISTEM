import { supabase } from './supabase'

// Khung chương trình mới (migration 147): Loại chương trình (stem_tracks) → Học phần (program_modules, dùng chung cho
// nhiều gói, nhiều khối) → Chủ đề (program_topics, mỗi chủ đề thuộc một khối). Nội dung của chủ đề (kế hoạch giảng dạy,
// bài giảng, phiếu học tập, bài kiểm tra, vật tư, kho học liệu): 164; phiên bản chủ đề: 194. Chỉ KDI sửa; mọi người xem.
export type ProgramModule = { id: string; track_code: string; name: string; description: string; sort: number; active: boolean; periods?: number | null; updated_at?: string }
export type ProgramTopic = {
  id: string; module_id: string; grade: number; seq: number; code: string | null; title: string; periods: number
  objectives: string; main_subject: string | null; subjects: string[]; textbook_ref: string; product?: string; /** 206: ảnh sản phẩm (đường dẫn learning-files), ảnh đầu là đại diện */ product_images?: string[]; active: boolean; updated_at?: string
  /** 160: chủ đề thuộc phần nào khi gói dùng học phần này ở nhiều vị trí (1 = HP1, 2 = HP2); trống = dùng chung */
  part?: number | null
  /** 181: nội dung đã ban hành (true) hay đang xây dựng; active = false là Ngừng dùng */
  released?: boolean
  /** 194: phiên bản đang soạn / đang dùng. version > live_version = đang soạn phiên bản mới (nháp ở program_topic_drafts) */
  version?: number; live_version?: number | null
  /** 195: số lần sửa nhỏ của bản đang dùng (chỉ dùng trong hệ thống, không hiện ra giao diện); phiên bản mới chờ áp dụng từ năm học next_year */
  live_minor?: number; next_version?: number | null; next_year?: string | null
  /** 198: pending = chờ duyệt (khoá sửa), returned = bị trả lại */
  review?: 'pending' | 'returned' | null
}
export type MaterialGroup = { id: string; name: string; description: string; sort: number; active: boolean; updated_at?: string }

export const frameErr = (m: string) => (/duyệt/.test(m) ? m.replace(/ \w{5}$/, '') : /schema cache|does not exist|relation .* does not exist/i.test(m) ? 'Hãy chạy migration 147–150 trên Supabase.'
  : /row-level|42501|permission/i.test(m) ? 'Chỉ quản trị nền tảng KDI sửa được khung chương trình.'
  : /23503|foreign key/i.test(m) ? 'Mục này còn dữ liệu bên trong (học phần còn chủ đề) nên chưa xoá được — hãy chuyển sang "Ngừng dùng".'
  : /23505|duplicate/i.test(m) ? 'Tên này đã có.'
  : /Học phần không thuộc/i.test(m) ? 'Học phần không thuộc loại chương trình này.'
  : /check/i.test(m) ? 'Dữ liệu chưa hợp lệ (tên quá dài, số tiết 0–200, thứ tự 1–999).' : m)

export async function loadFrame() {
  const [m, t] = await Promise.all([
    supabase.from('program_modules').select('*').order('track_code').order('sort').order('name'),
    supabase.from('program_topics').select('*').order('grade').order('seq'),
  ])
  const error = m.error ?? t.error
  return { modules: (m.data ?? []) as ProgramModule[], topics: (t.data ?? []) as ProgramTopic[], error: error ? frameErr(error.message + ' ' + (error.code ?? '')) : '' }
}

// Gói STEM theo khung chương trình (148): gói × loại chương trình × khối × vị trí học phần
export type ProgramPackage = {
  id: string; code: string; name: string; description: string; sort: number; active: boolean; updated_at?: string
  /** 202: Đang tạo (chỉ KDI thấy, chưa gán cho trường); Đưa vào dùng thì thành false. Chưa chạy migration thì không có */
  draft?: boolean
  /** 169: thẻ giới thiệu KDI tự soạn; chưa chạy migration thì các trường này không có */
  color?: string | null; card_tagline?: string;
  /** 205: ảnh nền đầu thẻ (null = màu + hoa văn) */
  bg_url?: string | null;
  card_highlights?: string[]; card_footer?: string
}
export type PackageItem = { package_id: string; track_code: string; grade: number; slot: number; module_id: string; note: string
  /** 197: nội dung đã chốt (gói của trường, lịch sử gói) ghi rõ từng chủ đề; gói hiện tại thì không có, lấy theo khung */
  topics?: string[] }

export type PackageSkip = { package_id: string; topic_id: string }
/** Chủ đề gói không đưa vào (168), khoá `${gói}|${chủ đề}`; loadPackages nạp lại, slotTopics tự bỏ các chủ đề này */
let pkgSkips = new Set<string>()
export const pkgSkipKey = (pkg: string, topic: string) => pkg + '|' + topic

/** 235: chủ đề dùng chung (không ghi phần) KDI đưa vào vị trí học phần nào, khi học phần nằm ở nhiều vị trí của cùng loại × khối */
export type PackageTopicSlot = { package_id: string; track_code: string; grade: number; topic_id: string; slot: number }
/** Khoá `${loại}|${khối}|${chủ đề}` → vị trí; theo gói */
export type SlotPlace = Map<string, number>
export const placeKey = (track: string, grade: number, topic: string) => `${track}|${grade}|${topic}`
let pkgSlots = new Map<string, SlotPlace>()

export async function loadPackages() {
  const [p, i, s, sl] = await Promise.all([
    supabase.from('program_packages').select('*').order('sort').order('code'),
    supabase.from('program_package_items').select('package_id, track_code, grade, slot, module_id, note'),
    supabase.from('program_package_topic_skips').select('package_id, topic_id'),
    supabase.from('program_package_topic_slots').select('package_id, track_code, grade, topic_id, slot'),
  ])
  // Chưa chạy migration 168 thì coi như gói không bỏ chủ đề nào
  const skips = (s.error ? [] : s.data ?? []) as PackageSkip[]
  pkgSkips = new Set(skips.map(x => pkgSkipKey(x.package_id, x.topic_id)))
  // Chưa chạy migration 235: không có vị trí chủ đề dùng chung
  const slots = (sl.error ? [] : sl.data ?? []) as PackageTopicSlot[]
  pkgSlots = new Map()
  for (const x of slots) { if (!pkgSlots.has(x.package_id)) pkgSlots.set(x.package_id, new Map()); pkgSlots.get(x.package_id)!.set(placeKey(x.track_code, x.grade, x.topic_id), x.slot) }
  const error = p.error ?? i.error
  return { packages: (p.data ?? []) as ProgramPackage[], items: (i.data ?? []) as PackageItem[], skips, slots, error: error ? frameErr(error.message + ' ' + (error.code ?? '')) : '' }
}

/** Chủ đề của một vị trí học phần trong gói (160, 235). Học phần dùng ở nhiều vị trí của cùng khối (VD Gói 1T: HP1 và HP2 đều là Sáng chế)
 *  thì vị trí thứ k lấy chủ đề ghi phần k; chủ đề không ghi phần (dùng chung) chỉ vào vị trí KDI đã chọn (mặc định không có trong gói).
 *  Học phần chỉ ở một vị trí: chủ đề dùng chung tự vào. Khối chưa chia phần thì lấy hết. place: vị trí đang soạn (form), mặc định lấy của gói */
export function slotTopics(topics: ProgramTopic[], items: PackageItem[], it: PackageItem | undefined, place?: SlotPlace): ProgramTopic[] {
  if (!it) return []
  if (it.topics) return topics.filter(t => t.active && it.topics!.includes(t.id)).sort((a, b) => a.seq - b.seq)
  const all = topics.filter(t => t.module_id === it.module_id && t.grade === it.grade && t.active && !pkgSkips.has(pkgSkipKey(it.package_id, t.id))).sort((a, b) => a.seq - b.seq)
  if (!all.some(t => t.part)) return all
  const same = items.filter(i => i.package_id === it.package_id && i.track_code === it.track_code && i.grade === it.grade && i.module_id === it.module_id)
  const k = same.filter(i => i.slot <= it.slot).length || 1
  const pl = place ?? pkgSlots.get(it.package_id)
  return all.filter(t => t.part ? t.part === k : same.length < 2 || pl?.get(placeKey(it.track_code, it.grade, t.id)) === it.slot)
}
/** Chủ đề dùng chung cần chọn vị trí: học phần ở từ hai vị trí, khối đã chia phần, chủ đề không ghi phần (235) */
export function sharedTopics(topics: ProgramTopic[], items: PackageItem[], it: PackageItem | undefined): ProgramTopic[] {
  if (!it || it.topics) return []
  const all = topics.filter(t => t.module_id === it.module_id && t.grade === it.grade && t.active)
  if (!all.some(t => t.part)) return []
  const n = items.filter(i => i.package_id === it.package_id && i.track_code === it.track_code && i.grade === it.grade && i.module_id === it.module_id).length
  return n < 2 ? [] : all.filter(t => !t.part).sort((a, b) => a.seq - b.seq)
}
