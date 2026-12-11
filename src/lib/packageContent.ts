import { supabase } from './supabase'
import type { PackageItem, ProgramTopic } from './programFrame'

// Nội dung gói đã chốt (197): gán gói cho trường thì lưu danh sách học phần, chủ đề của trường (school_packages.content_id),
// nên KDI sửa gói không làm đổi trường đã gán. Cùng kho nội dung này dùng cho Lịch sử sửa gói.
// Nội dung không bao giờ sửa nên giữ lại theo mã, chỉ tải những nội dung chưa có.
type ContentItem = Pick<PackageItem, 'track_code' | 'grade' | 'slot' | 'module_id'> & { topics: string[] }
const cache = new Map<string, PackageItem[]>()

export async function loadContents(ids: (string | null | undefined)[]) {
  const need = [...new Set(ids.filter((x): x is string => !!x && !cache.has(x)))]
  for (let i = 0; i < need.length; i += 50) {
    const { data } = await supabase.from('package_contents').select('id, items').in('id', need.slice(i, i + 50))
    for (const c of (data ?? []) as { id: string; items: ContentItem[] }[]) cache.set(c.id, c.items.map(x => ({ ...x, package_id: c.id, note: '' })))
  }
}
/** Học phần, chủ đề của một nội dung đã chốt; chưa tải được (vd chưa chạy migration 197) thì null */
export const contentItems = (id: string | null | undefined) => (id && cache.get(id)) || null

/** content_id của các bản gán (hàm school_package_schools không trả cột này); kèm phiên bản gói trường đang dùng (209) */
const verOf = new Map<string, string>()
export async function contentIds(spIds: string[]) {
  const m = new Map<string, string>()
  for (let i = 0; i < spIds.length; i += 100) {
    const ids = spIds.slice(i, i + 100)
    let r = await supabase.from('school_packages').select('id, content_id, version_id').in('id', ids)
    if (r.error) r = await supabase.from('school_packages').select('id, content_id').in('id', ids) as typeof r   // chưa chạy migration 209
    for (const x of (r.data ?? []) as { id: string; content_id: string | null; version_id?: string | null }[]) {
      if (x.content_id) m.set(x.id, x.content_id)
      if (x.version_id) verOf.set(x.id, x.version_id); else verOf.delete(x.id)
    }
  }
  return m
}
/** Phiên bản gói (program_package_versions.id) của một bản gán, sau contentIds */
export const versionIdOf = (spId: string | null | undefined) => (spId && verOf.get(spId)) || null

export type PkgChange = { kind: 'add' | 'del' | 'mod'; track_code: string; grade: number; before: string; after: string; n: number }
/** So hai nội dung a → b. topicsOf: chủ đề của một vị trí; n = số chủ đề (add / del) */
export function diffItems(a: PackageItem[], b: PackageItem[], topicsOf: (i: PackageItem, all: PackageItem[]) => { id: string; title: string }[], modName: (id: string) => string, flat: (track: string) => boolean): PkgChange[] {
  const key = (i: PackageItem) => `${i.track_code}|${i.grade}|${i.slot}`
  const am = new Map(a.map(i => [key(i), i])), bm = new Map(b.map(i => [key(i), i]))
  const out: PkgChange[] = []
  for (const k of [...new Set([...am.keys(), ...bm.keys()])]) {
    const x = am.get(k), y = bm.get(k), i = (y ?? x)!, base = { track_code: i.track_code, grade: i.grade }
    const xt = x ? topicsOf(x, a) : [], yt = y ? topicsOf(y, b) : []
    const name = (z: PackageItem, n: number) => flat(z.track_code) ? `${n} chủ đề` : `HP${z.slot}: ${modName(z.module_id)}`
    if (x && y && x.module_id === y.module_id) {
      for (const t of yt) if (!xt.some(z => z.id === t.id)) out.push({ ...base, kind: 'add', before: '', after: t.title, n: 1 })
      for (const t of xt) if (!yt.some(z => z.id === t.id)) out.push({ ...base, kind: 'del', before: t.title, after: '', n: 1 })
    } else if (x && y) out.push({ ...base, kind: 'mod', before: name(x, xt.length), after: name(y, yt.length), n: 0 })
    else if (y) out.push({ ...base, kind: 'add', before: '', after: name(y, yt.length), n: yt.length })
    else if (x) out.push({ ...base, kind: 'del', before: name(x, xt.length), after: '', n: xt.length })
  }
  return out.sort((p, q) => p.track_code.localeCompare(q.track_code, 'vi', { numeric: true }) || p.grade - q.grade)
}
/** "thêm 2 chủ đề, bỏ 1 chủ đề, đổi 1 học phần" */
export function changeText(c: PkgChange[]) {
  const sum = (k: PkgChange['kind']) => c.filter(x => x.kind === k).reduce((s, x) => s + x.n, 0)
  const add = sum('add'), del = sum('del'), mod = c.filter(x => x.kind === 'mod').length
  return [add && `thêm ${add} chủ đề`, del && `bỏ ${del} chủ đề`, mod && `đổi ${mod} học phần`].filter(Boolean).join(', ') || 'đổi học phần'
}
/** Chủ đề ghi trong nội dung đã chốt, kể cả chủ đề nay đã ngừng hoặc xoá (để xem lại lịch sử) */
export const savedTopics = (byId: Map<string, ProgramTopic>) => (i: PackageItem) =>
  (i.topics ?? []).map(id => ({ id, title: byId.get(id)?.title ?? 'Chủ đề đã xoá' }))
