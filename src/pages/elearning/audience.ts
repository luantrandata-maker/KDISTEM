// "Xem như học sinh" (KDI, quản trị trường): tài khoản đang đăng nhập đọc được nhiều khoá học, đề luyện hơn em đó,
// nên lọc lại theo đúng quy tắc học sinh được xem của máy chủ (content_for_me_g, 216 · 223). Học sinh thật: máy chủ đã lọc, không lọc lại.
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAllOrgs } from '../../components/OrgScope'

type Content = { org_id: string; shared: boolean; class_ids: string[] | null; group_ids: string[] | null; student_ids: string[] | null; grade: number | null; grades?: number[] }
type Who = { id: string; org: string; cls: string | null; grade: number | null; groups: string[] }

/** null = đang tải */
export function useAudience(studentId: string): ((c: Content) => boolean) | null {
  const orgs = useAllOrgs()
  const [who, setWho] = useState<Who | 'self' | null>(null)
  useEffect(() => {
    let off = false
    setWho(null)
    ;(async () => {
      const { data: mine } = await supabase.rpc('my_student_id')
      if (mine === studentId) { if (!off) setWho('self'); return }
      const [s, g] = await Promise.all([supabase.from('students').select('id, org_id, class_id, classes(grade)').eq('id', studentId).maybeSingle(),
        supabase.from('student_group_members').select('group_id').eq('student_id', studentId)])
      const x = s.data as unknown as { org_id: string; class_id: string | null; classes: { grade: number | null } | null } | null
      if (!off) setWho(x ? { id: studentId, org: x.org_id, cls: x.class_id, grade: x.classes?.grade ?? null, groups: ((g.data ?? []) as { group_id: string }[]).map(m => m.group_id) } : 'self')
    })()
    return () => { off = true }
  }, [studentId])
  if (who === 'self') return () => true
  if (!who || !orgs) return null
  const by = new Map(orgs.map(o => [o.id, o])), up = new Set<string>()
  for (let p = by.get(who.org)?.parent_id; p && !up.has(p); p = by.get(p)?.parent_id) up.add(p)
  return c => {
    const gs = c.grades?.length ? c.grades : c.grade ? [c.grade] : [], fit = !gs.length || (who.grade != null && gs.includes(who.grade))
    if (c.org_id === who.org) {
      const aimed = (c.class_ids?.length ?? 0) + (c.group_ids?.length ?? 0) + (c.student_ids?.length ?? 0) > 0
      if (aimed ? (!!who.cls && !!c.class_ids?.includes(who.cls)) || !!c.student_ids?.includes(who.id) || !!c.group_ids?.some(i => who.groups.includes(i)) : fit) return true
    }
    // Đơn vị không đọc được tên chỉ có thể là KDI (như useUnitName): khi Xem như, KDI không đọc được dòng đơn vị của chính mình
    const from = by.get(c.org_id)
    return c.shared && fit && (up.has(c.org_id) || !from || !!from.is_platform)
  }
}
