// Gói đào tạo của trường cho Tổng quan / Báo cáo đào tạo (21/12). Nguồn duy nhất: school_training_list (tab Trường áp dụng, 237),
// không tính lại. Mỗi trường một trạng thái gói (gói đang dùng ưu tiên, rồi sắp áp dụng, hết hạn, đã ngừng);
// "Sắp hết hạn" = đang dùng và hết hạn trong năm học hiện tại; "Chưa có gói" = trường trong phạm vi chưa từng được gán gói.
// Giáo viên theo hợp đồng = số GV tối đa trường được đào tạo (seats); Đã tham gia = số GV khác nhau của trường có tên trong đợt của gói (seats_used).
import { currentYear } from '../../lib/schoolPackages'
import type { SchoolTraining } from './TruongApDung'

export type PackState = 'live' | 'expiring' | 'pending' | 'expired' | 'stopped' | 'none'
export const PACK_STATE: Record<PackState, [string, string]> = {
  live: ['Đang dùng', 'good'], expiring: ['Sắp hết hạn', 'warn'], pending: ['Sắp áp dụng', 'warn'],
  expired: ['Hết hạn', 'inactive'], stopped: ['Đã ngừng', 'inactive'], none: ['Chưa có gói', 'bad'],
}
export type OrgPack = { state: PackState; packs: SchoolTraining[]; live: SchoolTraining[]; seats: number; used: number; unlimited: boolean; newer: boolean }
const RANK: Record<SchoolTraining['state'], number> = { live: 0, pending: 1, expired: 2, stopped: 3 }

export const isExpiring = (p: SchoolTraining) => p.state === 'live' && !!p.to_year && p.to_year <= currentYear()

export function orgPacks(rows: SchoolTraining[]): Map<string, OrgPack> {
  const m = new Map<string, SchoolTraining[]>()
  for (const r of rows) m.set(r.org_id, [...(m.get(r.org_id) ?? []), r])
  const out = new Map<string, OrgPack>()
  for (const [o, ps] of m) {
    const sorted = [...ps].sort((a, b) => RANK[a.state] - RANK[b.state])
    const live = sorted.filter(p => p.state === 'live')
    const top = sorted[0]
    const state: PackState = live.length ? (live.every(isExpiring) ? 'expiring' : 'live') : top.state
    out.set(o, { state, packs: sorted, live, seats: live.reduce((a, p) => a + (p.seats ?? 0), 0), used: live.reduce((a, p) => a + (p.seats ? p.seats_used ?? 0 : 0), 0),
      unlimited: live.some(p => !p.seats), newer: live.some(p => p.latest_no != null && p.latest_no > p.version_no) })
  }
  return out
}
/** Còn dưới 10% (ít nhất 1) số GV theo hợp đồng */
export const nearFull = (p: SchoolTraining) => !!p.seats && p.seats - (p.seats_used ?? 0) <= Math.max(1, Math.ceil(p.seats * 0.1))
export const gvText = (used: number, seats: number) => seats ? `${used.toLocaleString('vi-VN')}/${seats.toLocaleString('vi-VN')}` : '—'
