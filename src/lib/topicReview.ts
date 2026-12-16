import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { getPersona } from './persona'
import { PART_N, TOPIC_KINDS } from './topicParts'

// Duyệt học liệu trước khi ban hành (198), theo chức vụ KDI (199). Bật / tắt, chức vụ duyệt: Quy trình phê duyệt của KDI (approvals/TopicReview.tsx)
export type Person = { id: string; name: string }
/** Chức vụ KDI và người đang giữ; approve: được duyệt học liệu */
export type Position = { id: string; name: string; approve: boolean; holders: Person[] }
/** can: tài khoản này được ban hành (đang tắt duyệt hoặc là người duyệt); can_set: được đổi thiết lập */
/** min_parts, required_parts (225): điều kiện ban hành, số phần tối thiểu và phần bắt buộc */
export type ReviewInfo = { min_parts?: number; required_parts?: string[]; enabled: boolean; me: string; can: boolean; can_set: boolean; reviewers: Person[]; staff: Person[]; positions?: Position[] }

/** null: đang tải, không phải tài khoản KDI hoặc chưa chạy migration 198 (khi đó coi như đang tắt duyệt) */
export function useTopicReview(on = true) {
  const [info, setInfo] = useState<ReviewInfo | null>(null)
  const reload = () => supabase.rpc('topic_review_info').then(({ data }) => setInfo((data ?? null) as ReviewInfo | null))
  useEffect(() => { if (on) reload() }, [on])
  // Xem như Chuyên viên học liệu: đang bật duyệt thì không ban hành thẳng, chỉ Gửi duyệt
  const soan = getPersona().kdi === 'soan' && !!info?.enabled
  return { info, reload, can: soan ? false : info?.can ?? true }
}

/** Kiểm tra trước khi ban hành / gửi duyệt (225, máy chủ kiểm tra lại). stop: chưa đủ điều kiện; ask: đủ điều kiện nhưng chưa đủ 6 phần, cần hỏi lại */
export function publishCheck(info: ReviewInfo | null, have: Set<string>): { stop?: string; ask?: string } {
  const min = info?.min_parts ?? 1, n = TOPIC_KINDS.filter(k => have.has(k.key)).length
  const names = (l: readonly { label: string }[]) => l.map(k => k.label).join(', ')
  const need = TOPIC_KINDS.filter(k => info?.required_parts?.includes(k.key) && !have.has(k.key))
  if (n < min) return { stop: `Chủ đề mới có ${n}/${PART_N} phần học liệu, cần ít nhất ${min} phần để ban hành.` }
  if (need.length) return { stop: `Chưa có phần bắt buộc để ban hành: ${names(need)}.` }
  return n < PART_N ? { ask: `Chủ đề mới có ${n}/${PART_N} phần học liệu.\n\nChưa có: ${names(TOPIC_KINDS.filter(k => !have.has(k.key)))}.` } : {}
}
