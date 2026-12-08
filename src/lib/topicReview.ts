import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// Duyệt học liệu trước khi ban hành (198). Bật / tắt, người duyệt: Quy trình phê duyệt của KDI (approvals/TopicReview.tsx)
export type Person = { id: string; name: string }
/** can: tài khoản này được ban hành (đang tắt duyệt hoặc là người duyệt); can_set: được đổi thiết lập */
export type ReviewInfo = { enabled: boolean; me: string; can: boolean; can_set: boolean; reviewers: Person[]; staff: Person[] }

/** null: đang tải, không phải tài khoản KDI hoặc chưa chạy migration 198 (khi đó coi như đang tắt duyệt) */
export function useTopicReview(on = true) {
  const [info, setInfo] = useState<ReviewInfo | null>(null)
  const reload = () => supabase.rpc('topic_review_info').then(({ data }) => setInfo((data ?? null) as ReviewInfo | null))
  useEffect(() => { if (on) reload() }, [on])
  return { info, reload, can: info?.can ?? true }
}
