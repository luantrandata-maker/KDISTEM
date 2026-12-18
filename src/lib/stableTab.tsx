import { useRef, type ComponentType } from 'react'

/** Màn của một tab giữ nguyên danh tính giữa các lần vẽ lại.
 *  Trang khai báo tab bằng hàm viết tại chỗ (`side(...)`, `(q) => <X {...q} />`) tạo hàm mới mỗi lần trang vẽ lại;
 *  React coi là màn khác nên gỡ ra gắn lại: mất trạng thái, tải lại dữ liệu (lỗi 18/12: rê chuột menu thu gọn làm bảng nháy "Đang tải…").
 *  Ở đây mỗi tên tab có một màn bọc cố định, bên trong gọi hàm mới nhất của tab đó. */
export function useStableTab(tabs: [string, ComponentType<any>][]) {
  const latest = useRef(tabs); latest.current = tabs
  const cache = useRef(new Map<string, ComponentType<any>>())
  return (label: string | undefined): ComponentType<any> | undefined => {
    if (label === undefined) return undefined
    let C = cache.current.get(label)
    if (!C) {
      C = (props: any) => {
        const P = latest.current.find(t => t[0] === label)?.[1] as any
        if (!P) return null
        // hàm thường (không phải class / memo / lazy): gọi thẳng để kiểu phần tử trả về giữ nguyên
        return typeof P === 'function' && !P.prototype?.isReactComponent ? P(props) : <P {...props} />
      }
      cache.current.set(label, C)
    }
    return C
  }
}
