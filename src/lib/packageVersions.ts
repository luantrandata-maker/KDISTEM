import { supabase } from './supabase'

/** Phiên bản đã phát hành của gói STEM v1, v2… (209). Trường đang dùng bản nào: school_packages.version_id */
export type PkgVersion = { id: string; package_id: string; no: number; content_id: string; note: string; at: string; by_name: string }

/** Mọi phiên bản (KDI thấy hết; trường, Sở chỉ thấy bản mình dùng), mới nhất trước. Chưa chạy migration 209 thì rỗng */
export async function loadVersions(): Promise<PkgVersion[]> {
  const { data, error } = await supabase.from('program_package_versions').select('id, package_id, no, content_id, note, at, by_name').order('no', { ascending: false })
  return error ? [] : (data ?? []) as PkgVersion[]
}
export const lastVersion = (l: PkgVersion[], pkg: string) => l.find(v => v.package_id === pkg) ?? null
export const vText = (n?: number | null) => n ? 'v' + n : ''
export const pubErr = (m: string) => /package_publish|program_package_versions|schema cache/i.test(m) ? 'Hãy chạy migration 209 trên Supabase.' : m
