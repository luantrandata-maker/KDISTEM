// Tiến độ phân phối chương trình của một trường: thanh một màu (phần khối đã ban hành) + "x/y ban hành".
// Rê chuột xem từng khối đang ở trạng thái nào. Dùng chung ở Phân phối chương trình (KDI) và Chương trình giáo dục › Trường áp dụng.
import { ORG_STATUS, type OrgStatus } from './org'

export type GradeSt = { grade: number; status: OrgStatus | 'none'; pkg?: string; at?: string }
export const ORDER: (OrgStatus | 'none')[] = ['approved', 'pending', 'rejected', 'draft', 'none']

/** Chữ để lọc / sắp xếp: "1/4 ban hành", "Chưa có" */
export const ppctText = (gs: GradeSt[]) => !gs.length ? '' : gs.every(g => g.status === 'none') ? 'Chưa có' : `${gs.filter(g => g.status === 'approved').length}/${gs.length} ban hành`

/** Chú thích khi rê chuột: "Đã ban hành: Khối 6 · Đang soạn: Khối 7 · Chưa tạo: Khối 8, 9" */
export const ppctTitle = (gs: GradeSt[]) => ORDER.map(s => [s, gs.filter(g => g.status === s).map(g => g.grade)] as const)
  .filter(([, l]) => l.length).map(([s, l]) => `${ORG_STATUS[s][0]}: Khối ${l.join(', ')}`).join(' · ')

export function PpctBar({ grades, unit = '' }: { grades: GradeSt[]; unit?: string }) {
  if (!grades.length) return <span className="sub">—</span>
  const total = grades.length, done = grades.filter(g => g.status === 'approved').length
  const none = grades.every(g => g.status === 'none')
  return <span className="ppbar" title={ppctTitle(grades)}>
    <span className="ppbar-t" aria-hidden><i style={{ width: `${(done / total) * 100}%` }} /></span>
    {none ? <span className="sub">Chưa có</span> : <span><b>{done}</b>/{total} {unit}ban hành</span>}
  </span>
}
