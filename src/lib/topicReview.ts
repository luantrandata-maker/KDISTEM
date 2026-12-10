import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { getPersona } from './persona'

// Duyệt học liệu trước khi ban hành (198), theo chức vụ KDI (199). Bật / tắt, chức vụ duyệt: Quy trình phê duyệt của KDI (approvals/TopicReview.tsx)
export type Person = { id: string; name: string }
/** Chức vụ KDI và người đang giữ; approve: được duyệt học liệu */
export type Position = { id: string; name: string; approve: boolean; holders: Person[] }
/** can: tài khoản này được ban hành (đang tắt duyệt hoặc là người duyệt); can_set: được đổi thiết lập */
export type ReviewInfo = { enabled: boolean; me: string; can: boolean; can_set: boolean; reviewers: Person[]; staff: Person[]; positions?: Position[] }

/** null: đang tải, không phải tài khoản KDI hoặc chưa chạy migration 198 (khi đó coi như đang tắt duyệt) */
export function useTopicReview(on = true) {
  const [info, setInfo] = useState<ReviewInfo | null>(null)
  const reload = () => supabase.rpc('topic_review_info').then(({ data }) => setInfo((data ?? null) as ReviewInfo | null))
  useEffect(() => { if (on) reload() }, [on])
  // Xem như Chuyên viên học liệu: đang bật duyệt thì không ban hành thẳng, chỉ Gửi duyệt
  const soan = getPersona().kdi === 'soan' && !!info?.enabled
  return { info, reload, can: soan ? false : info?.can ?? true }
}
