// Dữ liệu chung của nhóm Nhân sự & lớp học (chốt 15/12): giáo viên, lớp (năm học đang chọn), phân công, sĩ số,
// loại chương trình theo gói của trường ở từng khối. Luôn lọc theo trường đang mở (tài khoản KDI "Xem như" đọc được mọi trường).
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { myOrgId } from '../../lib/org'
import { type Year, sameSchoolYear } from '../../lib/year'
import { currentYear } from '../../lib/schoolPackages'
import { trackName } from '../../lib/stemTracks'
import { liveHas, loadLivePlans, type LivePlan } from '../ppct/org'
import { teachWeeks } from '../ppct/lib'

export type PTeacher = { id: string; full_name: string; email: string | null; subject: string | null; grade: number | null; status: string }
export type PClass = { id: string; name: string; grade: number; year_id: string | null; homeroom_teacher_id: string | null; room_id: string | null }
export type PAssign = { id: string; teacher_id: string; class_id: string; subject: string; year_id: string | null }

export type People = {
  org: string | null; teachers: PTeacher[]; classes: PClass[]; assigns: PAssign[]; size: Record<string, number>
  /** Loại chương trình trong gói của trường theo khối */
  tracksOf: Map<number, string[]>; trackCodes: Set<string>; plans: LivePlan[]; loaded: boolean; reload: () => void
}

export function usePeople(orgId: string | null | undefined, year: Year | null | undefined, years: Year[]): People {
  const [st, setSt] = useState<Omit<People, 'reload'>>({ org: null, teachers: [], classes: [], assigns: [], size: {}, tracksOf: new Map(), trackCodes: new Set(), plans: [], loaded: false })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let off = false
    ;(async () => {
      const org = orgId ?? await myOrgId()
      const yname = year?.name ?? currentYear()
      const [t, c, a, s, tl, tc, lp] = await Promise.all([
        supabase.from('teachers').select('id, full_name, email, subject, grade, status').eq('org_id', org).order('full_name'),
        supabase.from('classes').select('id, name, grade, year_id, homeroom_teacher_id, room_id').eq('org_id', org).order('name'),
        supabase.from('teaching_assignments').select('id, teacher_id, class_id, subject, year_id').eq('org_id', org),
        supabase.from('students').select('class_id').eq('org_id', org).eq('status', 'studying'),
        supabase.rpc('school_package_topic_list', { p_org: org, p_year: yname }),
        supabase.from('stem_tracks').select('code'),
        loadLivePlans(yname, org),
      ])
      const tracksOf = new Map<number, string[]>()
      for (const x of (tl.data ?? []) as { grade: number; track_code: string }[]) { const l = tracksOf.get(x.grade) ?? []; if (!l.includes(x.track_code)) l.push(x.track_code); tracksOf.set(x.grade, l) }
      const size: Record<string, number> = {}
      for (const x of (s.data ?? []) as { class_id: string | null }[]) if (x.class_id) size[x.class_id] = (size[x.class_id] ?? 0) + 1
      if (off) return
      setSt({
        org, teachers: (t.data ?? []) as PTeacher[],
        classes: ((c.data ?? []) as PClass[]).filter(x => sameSchoolYear(years, x.year_id, year ?? null)),
        assigns: ((a.data ?? []) as PAssign[]).filter(x => sameSchoolYear(years, x.year_id, year ?? null)),
        size, tracksOf, trackCodes: new Set(((tc.data ?? []) as { code: string }[]).map(x => x.code)), plans: lp.list, loaded: true,
      })
    })()
    return () => { off = true }
  }, [orgId, year?.id, tick])   // eslint-disable-line react-hooks/exhaustive-deps
  return { ...st, reload: () => setTick(n => n + 1) }
}

/** Nhãn của một phân công: mã loại chương trình → tên loại; môn (phân công cũ) giữ nguyên */
export const assignLabel = (p: Pick<People, 'trackCodes'>, subject: string) => p.trackCodes.has(subject) ? trackName(subject) : subject

/** Loại chương trình của lớp: theo gói ở khối; khối đã có phân phối ban hành thì chỉ lớp áp dụng (215) */
export function classTracks(p: Pick<People, 'tracksOf' | 'plans'>, c: PClass): string[] {
  const plan = p.plans.find(b => b.plan.grade === c.grade)
  if (plan && !liveHas(plan, c)) return []
  return p.tracksOf.get(c.grade) ?? []
}

/** Thêm phân công cho một giáo viên: mỗi cặp lớp × loại (hoặc môn) một dòng; bỏ cặp khối không có loại đó, bỏ cặp đã có */
export async function addAssigns(p: People, yearId: string | null, teacherId: string, classIds: string[], subjects: string[]) {
  const rows: { org_id: string; year_id: string | null; teacher_id: string; class_id: string; subject: string }[] = []
  let skip = 0
  for (const cid of classIds) {
    const c = p.classes.find(x => x.id === cid); if (!c) continue
    for (const s of subjects) {
      if (p.trackCodes.has(s) && !classTracks(p, c).includes(s)) { skip++; continue }
      if (p.assigns.some(a => a.teacher_id === teacherId && a.class_id === cid && a.subject === s)) { skip++; continue }
      rows.push({ org_id: p.org!, year_id: yearId, teacher_id: teacherId, class_id: cid, subject: s })
    }
  }
  if (rows.length) { const { error } = await supabase.from('teaching_assignments').insert(rows); if (error) return { n: 0, skip, error: error.message } }
  return { n: rows.length, skip, error: '' }
}

/** Số tiết / tuần (trung bình) một lớp học một loại chương trình theo bản phân phối đang dùng; null = khối chưa có phân phối ban hành */
export function weekPeriods(p: Pick<People, 'plans'>, c: PClass, track: string): number | null {
  const b = p.plans.find(x => liveHas(x, c))
  if (!b) return null
  const w = teachWeeks(b.plan).length
  const sum = b.items.filter(i => i.track_code === track).reduce((n, i) => n + (i.periods || 0), 0)
  return w ? sum / w : null
}
