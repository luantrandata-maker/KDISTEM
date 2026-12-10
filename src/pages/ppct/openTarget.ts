// Mở thẳng một trường trong "Phân phối theo trường" từ màn khác (VD nút "Phân phối chương trình" ở thẻ gói của trường)
export const PPCT_OPEN = 'ppct.open'
/** Đọc một lần rồi xoá: { org, year } do màn khác ghi trước khi chuyển trang */
export function takePpctOpen(): { org: string; year: string } | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(PPCT_OPEN) ?? 'null')
    sessionStorage.removeItem(PPCT_OPEN)
    return v && typeof v.org === 'string' && typeof v.year === 'string' ? v : null
  } catch { return null }
}

// Ngược lại: từ "Phân phối theo trường" bấm quay lại → về Chương trình giáo dục › Trường áp dụng, mở lại đúng trường
export const CTGD_OPEN = 'ctgd.open'
const readCtgd = (): { org: string; year: string } | null => {
  try { const v = JSON.parse(sessionStorage.getItem(CTGD_OPEN) ?? 'null'); return v && typeof v.org === 'string' && typeof v.year === 'string' ? v : null } catch { return null }
}
/** Xem (không xoá): trang Chương trình giáo dục dùng để mở sẵn tab Trường áp dụng */
export const peekCtgdOpen = readCtgd
/** Đọc một lần rồi xoá: màn Trường áp dụng dùng để mở lại trường */
export function takeCtgdOpen() { const v = readCtgd(); try { sessionStorage.removeItem(CTGD_OPEN) } catch { /* bỏ qua */ } return v }

// Bấm thông báo duyệt học liệu ở chuông (KDI) → màn Học liệu mở thẳng chủ đề; đang đứng sẵn ở màn đó thì nhận qua sự kiện cùng tên
export const LIB_OPEN = 'lib.open'
export function askLibOpen(topic: string) { try { sessionStorage.setItem(LIB_OPEN, topic) } catch { /* bỏ qua */ } window.dispatchEvent(new Event(LIB_OPEN)) }
export function takeLibOpen() { try { const v = sessionStorage.getItem(LIB_OPEN); sessionStorage.removeItem(LIB_OPEN); return v } catch { return null } }

// Thẻ loại chương trình (KDI, chốt 10/12): bấm "Học liệu x/y chủ đề đã ban hành" → Học liệu lọc sẵn loại CT + chủ đề chưa ban hành
export const LIB_FILTER = 'lib.filter'
export function askLibFilter(track: string) { try { sessionStorage.setItem(LIB_FILTER, track) } catch { /* bỏ qua */ } window.dispatchEvent(new Event(LIB_FILTER)) }
export function takeLibFilter() { try { const v = sessionStorage.getItem(LIB_FILTER); sessionStorage.removeItem(LIB_FILTER); return v } catch { return null } }
