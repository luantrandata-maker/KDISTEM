// Hỏi trước khi rời trang có thay đổi chưa lưu (rà soát phân hệ 1, 16/12/2026), dùng chung cho mọi màn:
//  • Form có HeadSave (Huỷ · Lưu trên đầu trang) tự được bảo vệ khi người dùng đã gõ / chọn gì đó.
//  • Màn tự quản lý thay đổi (phân phối, trang chủ đề, bài giảng) gọi useLeaveGuard(dirty).
// Các đường rời trang đều hỏi qua mayLeave(): menu, nút ←, Esc, đóng ngăn chi tiết, Back của trình duyệt, đóng / tải lại tab.
// Ngăn chi tiết (Drawer) có phạm vi riêng: đóng ngăn chỉ hỏi về form nằm trong ngăn đó, không hỏi về trang phía sau.
import { createContext, useContext, useEffect, useRef } from 'react'

export type LeaveScope = { dirty: Set<{ current: boolean }>; parent: LeaveScope | null }
const root: LeaveScope = { dirty: new Set(), parent: null }
export const LeaveCtx = createContext<LeaveScope>(root)
export const newScope = (parent: LeaveScope): LeaveScope => ({ dirty: new Set(), parent })

const isDirty = (s: LeaveScope) => [...s.dirty].some(x => x.current)
/** true: rời được (không có gì chưa lưu, hoặc người dùng đồng ý bỏ). Đã đồng ý thì các lớp ngoài không hỏi lại */
export function mayLeave(s: LeaveScope = root): boolean {
  if (!isDirty(s)) return true
  if (!confirm('Có thay đổi chưa lưu. Rời đi và bỏ thay đổi?')) return false
  s.dirty.forEach(x => { x.current = false })
  return true
}

/** Đăng ký một chỗ đang có thay đổi chưa lưu; trả về ref để đánh dấu không cần vẽ lại */
export function useLeaveGuard(dirty: boolean) {
  const scope = useContext(LeaveCtx)
  const ref = useRef(dirty)
  ref.current = dirty
  useEffect(() => {
    const at: LeaveScope[] = []
    for (let s: LeaveScope | null = scope; s; s = s.parent) { s.dirty.add(ref); at.push(s) }
    return () => at.forEach(s => s.dirty.delete(ref))
  }, [scope])
}

/** Theo dõi người dùng có gõ / chọn gì trong khung chứa el không (bỏ qua ô tìm, bộ lọc của bảng). self: chỉ trong chính el */
export function useInputGuard(el: { current: HTMLElement | null }, on1 = true, self = false) {
  const scope = useContext(LeaveCtx)
  useEffect(() => {
    const box = self ? el.current : el.current?.closest<HTMLElement>('.splitpane, .drawer, .elview, main')
    if (!box || !on1) return
    const ref = { current: false }
    const on = (e: Event) => { const t = e.target as HTMLElement | null
      if (e.isTrusted && t && !t.closest('.tttools, .ttfpop, .ttpop, .ttfilter, [type=search]')) ref.current = true }
    // Trang chi tiết: tiêu đề có thể nằm ngoài .elview nên nghe ở khung main
    const root1 = box.classList.contains('elview') ? box.closest<HTMLElement>('.drawer, main') ?? box : box
    root1.addEventListener('input', on, true); root1.addEventListener('change', on, true)
    const at: LeaveScope[] = []
    for (let s: LeaveScope | null = scope; s; s = s.parent) { s.dirty.add(ref); at.push(s) }
    return () => { root1.removeEventListener('input', on, true); root1.removeEventListener('change', on, true); at.forEach(s => s.dirty.delete(ref)) }
  }, [scope])   // eslint-disable-line react-hooks/exhaustive-deps
}

if (typeof window !== 'undefined') window.addEventListener('beforeunload', e => { if (isDirty(root)) { e.preventDefault(); e.returnValue = '' } })
