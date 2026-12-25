import type { QAtt } from '../../components/QuestionAttach'
import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import type { QuizItem } from '../ai'

// E-learning & luyện thi (migration 053) — kiểu dữ liệu và hàm dùng chung
export type Level = 'nhan_biet' | 'thong_hieu' | 'van_dung' | 'van_dung_cao'
export type QKind = 'single' | 'multi' | 'truefalse' | 'essay'
/** 263 (chốt 24/12): đối tượng câu hỏi. E-learning dùng student / both, Học liệu đào tạo dùng teacher / both */
export type QAud = 'student' | 'teacher' | 'both'
export const QAUD: Record<QAud, string> = { student: 'Học sinh', teacher: 'Nhà giáo', both: 'Cả hai' }
/** Người dùng đọc / soạn được câu Nhà giáo (KDI, quyền soạn đào tạo) */
export function useQbankTeacher() {
  const [ok, setOk] = useState(false)
  useEffect(() => { supabase.rpc('qbank_teacher_reader').then(({ data }) => setOk(data === true)) }, [])
  return ok
}
/** Bên đang soạn đề (263): App đặt 'teacher' cho các màn phân hệ 2 (đào tạo nhà giáo), còn lại 'student' */
export const QAudCtx = createContext<'student' | 'teacher'>('student')
export const useQAud = () => useContext(QAudCtx)
export const audFits = (a: QAud | undefined, side: 'student' | 'teacher') => (a ?? 'student') === side || a === 'both'
export type Question = { audience?: QAud; id: string; org_id: string; created_by: string | null; subject: string; grade: number | null; grades?: number[]; topic: string | null; level: Level; kind: QKind
  stem: string; options: string[]; answer: number[]; explain: string | null; source: string; shared: boolean; status: 'draft' | 'ready' | 'retired'; created_at: string; attachments?: QAtt[]
  program_topic_id?: string | null
  /** 272: câu tự luận */ points?: number; essay_mode?: keyof typeof ESSAY_MODE; max_words?: number | null; rubric?: string }
export type Exam = { id: string; org_id: string; created_by: string | null; title: string; description: string | null; subject: string | null; grade: number | null; subjects?: string[]; grades?: number[]
  mode: 'fixed' | 'random'; question_ids: string[]; criteria: { count?: number; topics?: string[]; levels?: Partial<Record<Level, number>>; matrix?: { topic: string; level: string; count: number }[] }
  shuffle?: boolean
  duration_min: number | null; max_attempts: number; show_answers: 'after_submit' | 'after_close' | 'never'; class_ids: string[] | null; group_ids: string[] | null; student_ids: string[] | null; shared: boolean
  opens_at: string; closes_at: string | null; status: 'draft' | 'published' | 'closed'; created_at: string
  program_topic_id?: string | null
  /** Điểm cần đạt, % số câu đúng (217); 0 = không đặt */
  pass_pct?: number
  /** Bản nháp mới thay cho đề nào (ban hành bản này thì đề cũ tự đóng) */
  replaces_id?: string | null
  /** Duyệt trước khi ban hành (226): pending = chờ duyệt, returned = bị trả lại */
  review?: 'pending' | 'returned' | null; review_step?: 'school' | 'dept' | 'kdi' | null }
export type Course = { id: string; org_id: string; created_by: string | null; title: string; description: string | null; subject: string | null; grade: number | null; subjects?: string[]; grades?: number[]
  cover_url: string | null; class_ids: string[] | null; group_ids: string[] | null; student_ids: string[] | null; due_at: string | null; shared: boolean
  status: 'draft' | 'published' | 'archived'; created_at: string
  /** Duyệt trước khi ban hành (226) */
  review?: 'pending' | 'returned' | null; review_step?: 'school' | 'dept' | 'kdi' | null
  /** Học theo thứ tự (217): chủ đề sau mở khi xong chủ đề trước */
  sequential?: boolean
  /** Không cho tua video YouTube vượt phần đã xem; tốc độ phát tối đa (null = không giới hạn), 218 */
  no_seek?: boolean
  max_rate?: number | null
  /** Bản nháp mới thay cho khoá nào (ban hành bản này thì khoá cũ tự lưu trữ) */
  replaces_id?: string | null }
export type Lesson = { id: string; course_id: string; position: number; title: string; kind: 'video' | 'reading' | 'link' | 'exam' | 'file' | 'library'; url: string | null; body: string | null
  exam_id: string | null; duration_min: number | null; path: string | null; library_item_id: string | null; topic_id?: string | null
  /** Học sinh được tải tệp về (219); tắt thì chỉ xem trong app */
  allow_download?: boolean }
// Chủ đề trong khoá học (course_topics, migration 127): khoá → chủ đề → bài học
export type Topic = { id: string; course_id: string; position: number; title: string }
// Nhóm bài theo chủ đề (theo thứ tự chủ đề, rồi thứ tự bài). Bài chưa xếp chủ đề nằm cuối; khoá chưa có chủ đề trả về 1 nhóm không tên.
export function groupLessons(lessons: Lesson[], topics: Topic[]): { topic: Topic | null; lessons: Lesson[] }[] {
  const ts = [...topics].sort((a, b) => a.position - b.position), ids = new Set(ts.map(t => t.id))
  const by = (id: string | null) => lessons.filter(l => (id ? l.topic_id === id : !l.topic_id || !ids.has(l.topic_id))).sort((a, b) => a.position - b.position)
  const rest = by(null)
  return [...ts.map(t => ({ topic: t as Topic | null, lessons: by(t.id) })), ...(rest.length || !ts.length ? [{ topic: null, lessons: rest }] : [])]
}
// Học liệu của bài học dạng "Học liệu" (course_lesson_material, migration 061)
export type Material = { title: string; summary: string | null; type: string | null; url: string | null; path: string | null; file_name: string | null }
export type Attempt = { id: string; exam_id: string; student_id: string; org_id: string; started_at: string; submitted_at: string | null; status: string; correct: number | null; total: number | null; score: number | null; late: boolean }

export const LEVEL: Record<Level, string> = { nhan_biet: 'Nhận biết', thong_hieu: 'Thông hiểu', van_dung: 'Vận dụng', van_dung_cao: 'Vận dụng cao' }
export const QKIND: Record<QKind, string> = { single: 'Một đáp án', multi: 'Nhiều đáp án', truefalse: 'Đúng / sai', essay: 'Tự luận' }
/** 272: cách học sinh trả lời câu tự luận */
export const ESSAY_MODE = { both: 'Gõ chữ và / hoặc tải ảnh, PDF', text: 'Chỉ gõ chữ', file: 'Chỉ tải ảnh, PDF' } as const
export const SHOW: Record<Exam['show_answers'], string> = { after_submit: 'Ngay sau khi nộp', after_close: 'Sau khi đóng đề', never: 'Không hiện' }
// Trạng thái theo chuẩn phân hệ 1 (chốt 15/12): Nháp → Ban hành → Đã ban hành ⇄ Ngừng dùng (đề: closed, khoá: archived)
export const ESTATUS: Record<string, [string, string]> = { draft: ['Nháp', ''], published: ['Đã ban hành', 'active'], closed: ['Ngừng dùng', 'inactive'], archived: ['Ngừng dùng', 'inactive'] }
/** Nhãn trạng thái trong danh sách: bản nháp đang trong lượt duyệt ghi Chờ duyệt / Bị trả lại (226) */
export const elState = (x: { status: string; review?: string | null }): [string, string] =>
  x.status === 'draft' && x.review === 'pending' ? ['Chờ duyệt', 'pending'] : x.status === 'draft' && x.review === 'returned' ? ['Bị trả lại', 'bad'] : ESTATUS[x.status]
export const LKIND: Record<Lesson['kind'], string> = { video: 'Video', reading: 'Bài đọc', link: 'Liên kết', exam: 'Đề luyện', file: 'Tệp', library: 'Học liệu' }
export const letter = (i: number) => String.fromCharCode(65 + i)
export const errText = (m: string, mig = '053') => (/schema cache|does not exist/i.test(m) ? `Hãy chạy migration ${mig} trên Supabase.` : /row-level|42501/i.test(m) ? 'Bạn không có quyền với nội dung này.' : m)

// Mức độ AI trả về (chữ) → mã
export function levelOf(s: string | null | undefined): Level {
  const t = (s ?? '').toLowerCase()
  return t.includes('cao') ? 'van_dung_cao' : t.includes('vận dụng') || t.includes('van dung') ? 'van_dung' : t.includes('nhận biết') || t.includes('nhan biet') ? 'nhan_biet' : 'thong_hieu'
}

// Lưu câu hỏi do Trợ lý AI tạo vào ngân hàng của đơn vị
export async function saveQuizToBank(orgId: string | null, items: QuizItem[], meta: { subject: string; grade: string; topic: string }, audience: QAud = 'student') {
  if (!orgId) throw new Error('Chưa xác định đơn vị')
  const grade = Number(String(meta.grade).replace(/\D/g, '')) || null
  const rows = items.map(it => ({ org_id: orgId, audience, subject: meta.subject.trim() || 'STEM', grade: grade && grade <= 12 ? grade : null, topic: meta.topic.trim().slice(0, 200) || null,
    level: levelOf(it.level), kind: 'single', stem: it.q, options: it.options, answer: [it.answer], explain: it.explain || null, source: 'ai', status: 'draft' }))
  const { error } = await supabase.from('question_bank').insert(rows)
  if (error) throw new Error(errText(error.message))
  return `Đã lưu ${rows.length} câu vào ngân hàng (trạng thái Nháp — duyệt lại rồi chuyển "Sẵn sàng" để đưa vào đề).`
}

// Đường dẫn video → bản nhúng (YouTube / Vimeo / Google Drive); khác → null (mở tab mới)
export function embedUrl(url: string | null) {
  if (!url) return null
  const yt = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/)
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}`
  const vm = url.match(/vimeo\.com\/(\d+)/)
  if (vm) return `https://player.vimeo.com/video/${vm[1]}`
  const gd = url.match(/drive\.google\.com\/file\/d\/([\w-]+)/)
  if (gd) return `https://drive.google.com/file/d/${gd[1]}/preview`
  return null
}

// Tên tệp hiển thị từ đường dẫn trong kho (<đơn vị>/<thư mục>/<mã>-<tên>)
export const pathName = (p: string | null) => (p ? p.split('/').pop()!.replace(/^[0-9a-f]{8}-/, '') : '')

// Khoá học: hạn hoàn thành → nhãn (quá hạn khi đã qua hạn mà chưa học hết)
export function dueBadge(due: string | null, finished: boolean): { text: string; tone: '' | 'warn' | 'bad' } | null {
  if (!due) return null
  const ms = +new Date(due) - Date.now(), d = new Date(due).toLocaleDateString('vi-VN')
  if (finished) return { text: 'Hạn ' + d, tone: '' }
  if (ms < 0) return { text: 'Quá hạn ' + d, tone: 'bad' }
  if (ms < 3 * 86400000) return { text: 'Sắp đến hạn ' + d, tone: 'warn' }
  return { text: 'Hạn ' + d, tone: '' }
}

/** Môn / khối của khoá học (119: nhiều môn, nhiều khối; bản cũ chỉ có một) */
export const courseSubjects = (c: Pick<Course, 'subject' | 'subjects'>) => c.subjects?.length ? c.subjects : c.subject?.trim() ? [c.subject.trim()] : []
export const courseGrades = (c: Pick<Course, 'grade' | 'grades'>) => c.grades?.length ? c.grades : c.grade ? [c.grade] : []
export const courseMeta = (c: Course) => [courseSubjects(c).join(', ') || null, courseGrades(c).length ? 'Khối ' + courseGrades(c).join(', ') : null]
/** Khối của câu hỏi (danh sách; dữ liệu cũ chỉ có một khối) */
export const qGrades = (q: Pick<Question, 'grade' | 'grades'>) => q.grades?.length ? q.grades : q.grade ? [q.grade] : []
export const gradesText = (g: number[]) => g.length ? 'Khối ' + g.join(', ') : ''

/** Số phiên bản v1, v2… của đề / khoá học (chốt 14/12): đếm theo chuỗi "thay cho" (replaces_id), bản đầu là v1 */
export function verNo<T extends { id: string; replaces_id?: string | null }>(rows: T[], x: T): number {
  const by = new Map(rows.map(r => [r.id, r])); let n = 1, cur: T | undefined = x; const seen = new Set<string>()
  while (cur?.replaces_id && !seen.has(cur.id)) { seen.add(cur.id); n++; cur = by.get(cur.replaces_id) }
  return n
}

type Ver = { id: string; replaces_id?: string | null; status: string }
/** Bản đang soạn thay cho x (nháp có replaces_id = x) */
export const draftChild = <T extends Ver>(rows: T[], x: T) => rows.find(r => r.replaces_id === x.id && r.status === 'draft')
/** Bản đã ban hành thay cho x (x là bản cũ, chỉ xem) */
export const newerOf = <T extends Ver>(rows: T[], x: T) => rows.find(r => r.replaces_id === x.id && r.status !== 'draft')
/** Danh sách mỗi đề / khoá một dòng (chốt 15/12): bỏ bản cũ đã có bản mới và bản đang soạn thay cho bản khác */
export const latestOnly = <T extends Ver>(rows: T[]) => rows.filter(x => !(x.status === 'draft' && x.replaces_id && rows.some(r => r.id === x.replaces_id)) && !newerOf(rows, x))
/** Mọi phiên bản cùng chuỗi với x, mới nhất trước */
export function versionChain<T extends Ver>(rows: T[], x: T): T[] {
  const by = new Map(rows.map(r => [r.id, r])); let root: T = x; const seen = new Set<string>()
  while (root.replaces_id && by.has(root.replaces_id) && !seen.has(root.id)) { seen.add(root.id); root = by.get(root.replaces_id)! }
  const out: T[] = [root]; const ids = new Set([root.id])
  for (let i = 0; i < out.length; i++) rows.forEach(r => { if (r.replaces_id === out[i].id && !ids.has(r.id)) { ids.add(r.id); out.push(r) } })
  return out.reverse()
}
