import { useContext, useState } from 'react'
import { ProDefault } from './ProTools'

export type ViewMode = 'cards' | 'list'

/** Kiểu xem Thẻ / Bảng, nhớ theo từng trang trên trình duyệt này. */
export function useViewMode(key: string, initial: ViewMode = 'cards', keep = false) {
  // Phân hệ 1, 2 (bảng dạng mới): mặc định Danh sách; khoá nhớ mới để bỏ lựa chọn "Thẻ" cũ đã lưu.
  // keep: giữ mặc định của trang (vd Giáo viên, Lớp học mặc định Thẻ, chốt 15/12)
  const pro = useContext(ProDefault)
  if (pro && !keep) initial = 'list'
  const k = (pro ? 'kdi-view2-' : 'kdi-view-') + key
  const [v, setV] = useState<ViewMode>(() => {
    try { const s = localStorage.getItem(k); return s === 'cards' || s === 'list' ? s : initial } catch { return initial }
  })
  const set = (x: ViewMode) => { setV(x); try { localStorage.setItem(k, x) } catch { /* trình duyệt chặn lưu: chỉ đổi trong phiên */ } }
  return [v, set] as const
}

/** Công tắc "Thẻ | Bảng" (chốt 16/12: một chữ Bảng cho mọi màn) — đặt cạnh nút hành động chính của trang. */
export function ViewToggle({ value, onChange }: { value: ViewMode; onChange: (v: ViewMode) => void }) {
  return (
    <span className="segmented viewtoggle" role="group" aria-label="Kiểu xem">
      <button type="button" className={value === 'cards' ? 'on' : ''} aria-pressed={value === 'cards'} onClick={() => onChange('cards')}>Thẻ</button>
      <button type="button" className={value === 'list' ? 'on' : ''} aria-pressed={value === 'list'} onClick={() => onChange('list')}>Bảng</button>
    </span>
  )
}
