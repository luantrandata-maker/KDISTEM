import { fetchAll, supabase } from './supabase'

// Dàn bài mô-đun › bài của gói / chương trình đào tạo (222): tên, giờ, hình thức, KHÔNG có nội dung bài.
// Gói KDI mà đơn vị chưa có thì không đọc được training_program_units, nên mọi danh sách, ô chọn bài lấy tên từ đây.
// open = đọc được nội dung bài; les_version phía trường / Sở chỉ là 0 (KDI đang soạn) hoặc 1 (đã ban hành).
export type OutlineUnit = { id: string; program_id: string; parent_id: string | null; kind: 'subject' | 'content'; seq: number; title: string; hours: number
  mode: 'online' | 'offline' | null; has_test: boolean; objective: string | null; competency_codes: string[] | null; les_version: number; source_id: string | null; open: boolean }

/** programs để trống = mọi chương trình tài khoản thấy được. Trả về theo thứ tự seq */
export async function loadOutline(programs?: string[]): Promise<{ data: OutlineUnit[]; error: string }> {
  if (programs && !programs.length) return { data: [], error: '' }
  const { data, error } = await fetchAll<OutlineUnit>(() => supabase.rpc('training_units_outline', { p_programs: programs ?? null }).order('id') as any)
  return { data: (data ?? []).map(u => ({ ...u, hours: Number(u.hours) || 0 })).sort((a, b) => a.seq - b.seq), error: error?.message ?? '' }
}

/** Bỏ bản cũ của gói / chương trình đã có bản mới đang dùng (16/12), để mỗi gói một dòng. `held` = bản trường đang giữ thì vẫn hiện */
export function currentVersions<P extends { id: string; status: string; family_id?: string | null }>(progs: P[], held: Set<string> = new Set()): P[] {
  const on = new Set(progs.filter(p => p.status === 'published' && p.family_id).map(p => p.family_id))
  return progs.filter(p => p.status !== 'superseded' || held.has(p.id) || !on.has(p.family_id ?? null))
}
/** Bản gói đào tạo đơn vị này đang giữ (KDI không giữ gói nên trống) */
export async function heldVersions(orgId: string | null | undefined): Promise<Set<string>> {
  if (!orgId) return new Set()
  const { data } = await fetchAll<{ org_id: string; program_id: string | null; state: string }>(() => supabase.rpc('school_training_list') as any)
  return new Set((data ?? []).filter(x => x.org_id === orgId && x.state === 'live' && x.program_id).map(x => x.program_id!))
}
