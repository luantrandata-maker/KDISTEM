import { TRACK_COLOR, trackName, useStemTracks } from '../lib/stemTracks'

/** Ô "Loại CT" của bảng (chốt 08/12): chấm màu + tên loại chương trình, không hiện mã (KDI1…). Lọc theo cột dùng `trackName(code)`. */
export function TrackName({ code }: { code: string | null | undefined }) {
  useStemTracks()   // vẽ lại khi danh mục loại chương trình tải xong
  if (!code) return <span className="sub">—</span>
  return <span className="nw" title={trackName(code)}><span className="progdot" style={{ background: TRACK_COLOR[code] }} />{trackName(code)}</span>
}
