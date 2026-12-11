import { supabase } from './supabase'

// "Xem như" của quản trị KDI (chốt 10/12/2026): nhớ vai trò đang thử trong trình duyệt này.
//  • kdi: 'admin' Quản trị viên KDI · 'soan' Chuyên viên học liệu (coi như không phải người duyệt: chỉ Gửi duyệt) · 'duyet' Người duyệt học liệu
//  • school: 'ttcm' xem như Tổ trưởng chuyên môn (207) ở cổng Giáo viên: có tab Phân phối theo khối, coi như không phải người duyệt.
//  • org + person: trường đang xem và giáo viên / học sinh đang mượn (teachers.id / students.id), để màn giáo viên thấy đúng lớp của người đó.
// Chỉ là cách hiển thị cho tài khoản KDI; quyền trên CSDL vẫn là của tài khoản đang đăng nhập.
export type KdiPersona = 'admin' | 'soan' | 'duyet'
export type Persona = { kdi?: KdiPersona; school?: 'ttcm'; org?: string; orgName?: string; teacher?: string; student?: string }
const KEY = 'kdistem.persona'

export function getPersona(): Persona {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Persona } catch { return {} }
}
export function setPersona(p: Persona) {
  try { localStorage.setItem(KEY, JSON.stringify(p)) } catch { /* bỏ qua */ }
}
export function patchPersona(p: Partial<Persona>) { setPersona({ ...getPersona(), ...p }) }

/** Mã giáo viên của người đang xem: giáo viên đang mượn (quản trị xem như giáo viên) hoặc chính tài khoản đăng nhập */
export async function myTeacherId(acting?: string | null): Promise<string | null> {
  if (acting) return acting
  const { data } = await supabase.rpc('my_teacher_id')
  return (data as string | null) ?? null
}
