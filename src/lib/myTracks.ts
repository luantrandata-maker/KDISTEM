import { supabase } from './supabase'

/** Lớp của giáo viên và loại chương trình được giao ở từng lớp (chốt 15/12).
 *  Phân công giảng dạy ghi mã loại chương trình (cột subject = mã trong stem_tracks) → giáo viên chỉ dạy các loại đó ở lớp.
 *  Phân công ghi môn (cũ, site chính), hoặc lịch STEM ở Thời khoá biểu → cả lớp (null = mọi loại). */
export type ClassTracks = Map<string, Set<string> | null>

export async function loadMyClassTracks(teacherId: string): Promise<ClassTracks> {
  const [a, b, t] = await Promise.all([
    supabase.from('timetable_entries').select('class_id').eq('teacher_id', teacherId).eq('kind', 'stem'),
    supabase.from('teaching_assignments').select('class_id, subject').eq('teacher_id', teacherId),
    supabase.from('stem_tracks').select('code'),
  ])
  const codes = new Set(((t.data ?? []) as { code: string }[]).map(x => x.code))
  const m: ClassTracks = new Map()
  for (const x of (a.data ?? []) as { class_id: string }[]) m.set(x.class_id, null)
  for (const x of (b.data ?? []) as { class_id: string; subject: string }[]) {
    if (!codes.has(x.subject)) { m.set(x.class_id, null); continue }
    if (m.get(x.class_id) === null) continue
    const s = m.get(x.class_id) ?? new Set<string>()
    s.add(x.subject); m.set(x.class_id, s)
  }
  return m
}

/** Giáo viên dạy chủ đề thuộc loại `track` ở lớp `classId` không */
export const teachesTrack = (m: ClassTracks, classId: string, track: string) => {
  if (!m.has(classId)) return false
  const s = m.get(classId)
  return !s || s.has(track)
}
