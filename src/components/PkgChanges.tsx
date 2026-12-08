import type { PkgChange } from '../lib/packageContent'
import { gradeName } from '../lib/eduLevels'
import { TrackName } from './TrackName'

/** Bảng thay đổi nội dung gói: Lịch sử sửa gói và Cập nhật trường theo gói mới nhất (197) */
export function PkgChanges({ rows, before = 'Trước', after = 'Sau' }: { rows: PkgChange[]; before?: string; after?: string }) {
  return <div className="wrap"><table className="slt ttdense tcchg">
    <thead><tr><th style={{ width: '30%' }}>Loại chương trình</th><th style={{ width: '12%' }}>Khối</th><th style={{ width: '29%' }}>{before}</th><th>{after}</th></tr></thead>
    <tbody>{rows.map((c, k) => <tr key={k}><td><TrackName code={c.track_code} /></td><td>{gradeName(c.grade)}</td><td>{c.before || <span className="sub">—</span>}</td>
      <td className={c.kind === 'add' ? 'tcadd' : c.kind === 'del' ? 'tcdel' : 'tcmod'}>{c.kind === 'add' ? '+ ' + c.after : c.kind === 'del' ? '(bỏ)' : c.after}</td></tr>)}</tbody>
  </table></div>
}
