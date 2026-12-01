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
