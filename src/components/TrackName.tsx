import { TRACK_COLOR, trackLabel, trackName, useStemTracks } from '../lib/stemTracks'

/** Ô "Loại CT" của bảng (chốt 08/12): chấm màu + tên loại chương trình, không hiện mã (KDI1…). Lọc theo cột dùng `trackName(code)`. */
export function TrackName({ code }: { code: string | null | undefined }) {
  useStemTracks()   // vẽ lại khi danh mục loại chương trình tải xong
  if (!code) return <span className="sub">—</span>
  return <span className="nw" title={trackName(code)}><span className="progdot" style={{ background: TRACK_COLOR[code] }} />{trackName(code)}</span>
}

/** Nhãn màu loại chương trình đặt cạnh tên chủ đề / tiêu đề (chốt 10/12): hiện tên loại, mã chỉ hiện khi rê chuột. */
export function TrackChip({ code, className = '' }: { code: string | null | undefined; className?: string }) {
  useStemTracks()
  if (!code) return null
  return <span className={'progchip ' + className} style={{ background: TRACK_COLOR[code], color: '#fff' }} title={trackLabel(code)}>{trackName(code)}</span>
}

/** Ô chọn loại chương trình trong form: hiện tên loại (không hiện mã), chấm màu của loại đang chọn bên trái */
export function TrackSelect({ value, onChange, disabled, empty = '—' }: { value: string | null | undefined; onChange: (code: string) => void; disabled?: boolean; empty?: string }) {
  const { tracks } = useStemTracks()
  const v = value ?? ''
  const list = tracks.filter(t => t.active !== false || t.code === v)
  return <span className="trackselect">
    {v && <span className="progdot" style={{ background: TRACK_COLOR[v] }} aria-hidden="true" />}
    <select value={v} disabled={disabled} aria-label="Loại chương trình" onChange={e => onChange(e.target.value)}>
      <option value="">{empty}</option>
      {list.map(t => <option key={t.code} value={t.code}>{trackName(t.code)}</option>)}
      {v && !list.some(t => t.code === v) && <option value={v}>{trackName(v)}</option>}
    </select></span>
}
