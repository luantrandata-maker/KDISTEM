// Kiểm trước khi ghi danh giáo viên vào đợt (261, chốt 23/12; soát luồng L1–L2). Gọi ở mọi chỗ ghi danh, trước khi chèn training_enrollments.
// - Đợt của trường / Sở, trường không có gói đang dùng: CSDL chặn, ở đây báo lỗi luôn (không chèn).
// - Đợt của KDI, trường không có gói: hỏi xác nhận (giữ như 222).
// - Vượt số giáo viên theo hợp đồng (số suất): hỏi xác nhận, không chặn.
import { supabase } from '../../lib/supabase'

type Row = { org_id: string; org_name: string; no_pkg: boolean; blocked: boolean; used: number | null; adding: number; seats: number | null }
const list = (xs: string[]) => xs.slice(0, 5).join('\n') + (xs.length > 5 ? `\n… và ${xs.length - 5} trường khác` : '')

/** ok = được ghi danh; err = lý do không ghi danh (bị chặn); người dùng bấm Huỷ thì ok = false, không có err */
export async function enrollCheck(planId: string, teacherIds: string[]): Promise<{ ok: boolean; err?: string }> {
  if (!teacherIds.length) return { ok: true }
  const { data, error } = await supabase.rpc('training_enroll_check', { p_plan: planId, p_teachers: teacherIds })
  if (error) return { ok: true }          // không kiểm được thì để CSDL quyết (chặn thiếu gói vẫn ở trigger)
  const rows = (data as Row[] | null) ?? []
  const blocked = rows.filter(r => r.blocked)
  if (blocked.length) return { ok: false, err: `Trường chưa có gói đào tạo của đợt, hoặc gói chưa kích hoạt / đã hết hạn: ${blocked.map(r => r.org_name).join(', ')}. Liên hệ KDI để được gán gói.` }
  const noPkg = rows.filter(r => r.no_pkg)
  if (noPkg.length && !confirm(`${noPkg.length} trường chưa có gói đào tạo của đợt này:\n${list(noPkg.map(r => r.org_name))}\n\nGiáo viên vẫn học được nội dung của đợt. Vẫn thêm?`)) return { ok: false }
  const over = rows.filter(r => r.seats != null)
  if (over.length && !confirm(`Vượt số giáo viên theo hợp đồng của gói:\n${list(over.map(r => `${r.org_name}: đã có ${r.used ?? 0}, thêm ${r.adding} → ${(r.used ?? 0) + r.adding}/${r.seats}`))}\n\nVẫn thêm?`)) return { ok: false }
  return { ok: true }
}
