import type { ReactNode } from 'react'

/** Nút nhỏ "ⓘ Hướng dẫn": rê chuột hoặc bấm (Tab) để xem nội dung, thay cho các dòng hướng dẫn / cách tính / ghi chú dài. */
/** bare: chỉ hiện nút ⓘ (vd trên hàng công cụ bảng), chữ label thành tên cho trình đọc màn hình */
export function InfoTip({ label = 'Hướng dẫn', children, left, up, bare }: { label?: string; children: ReactNode; left?: boolean; up?: boolean; bare?: boolean }) {
  return <span className={'infotip infotipx' + (left ? ' l' : '') + (up ? ' up' : '') + (bare ? ' bare' : '')} tabIndex={0} role="button" aria-label={label} title={bare ? label : undefined}>
    ⓘ{!bare && ' ' + label}<span className="infotippop" role="tooltip">{children}</span>
  </span>
}
