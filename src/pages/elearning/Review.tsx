import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import type { StatusStep } from '../../components/StatusSwitch'
import { errText } from './common'

// Duyệt khoá học / đề luyện trước khi ban hành (226). Thiết lập ở Quy trình phê duyệt (approvals/ElearningReview.tsx).
export type ElRv = {
  need: boolean; approver: string | null; can_publish: boolean; review: 'pending' | 'returned' | null; step: 'school' | 'dept' | 'kdi' | null
  can_decide: boolean; forward: boolean; can_withdraw: boolean; sent_by: string | null; sent_at: string | null
  forwarded_by: string | null; returned_by: string | null; returned_at: string | null; note: string | null
}
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString('vi-VN') : '')

/** Quyền của tài khoản ở đơn vị: được tạo nội dung mới không. Chưa chạy 226 thì coi như được. */
export function useElCreate(orgId: string | null) {
  const [can, setCan] = useState(true)
  useEffect(() => {
    if (!orgId) return
    supabase.rpc('elearning_settings_get', { p_org: orgId }).then(({ data, error }) => setCan(error ? true : (data as { can_create?: boolean } | null)?.can_create !== false))
  }, [orgId])
  return can
}

/** Bước duyệt của một bản nháp ở đầu trang chi tiết + dải báo gửi duyệt / trả lại. key: đổi khi trạng thái bản đổi để tải lại. */
export function useElReview(kind: 'exam' | 'course', id: string | null, key: string, after: () => unknown) {
  const [info, setInfo] = useState<ElRv | null>(null)
  const [ret, setRet] = useState<string | null>(null)   // đang nhập lý do trả lại
  const [err, setErr] = useState('')
  const load = () => {
    if (!id) return setInfo(null)
    supabase.rpc('elearning_review_info', { p_kind: kind, p_id: id }).then(({ data, error }) => setInfo(error ? null : (data ?? null) as ElRv | null))
  }
  useEffect(() => { setRet(null); setErr(''); load() }, [id, key])
  const rpc = async (fn: string, args: Record<string, unknown> = {}) => {
    const { error } = await supabase.rpc(fn, { p_kind: kind, p_id: id, ...args })
    if (error) return errText(error.message, '226')
    setRet(null); setErr(''); await after(); load()
  }
  /** null: bản không qua duyệt (dùng nút Ban hành như cũ). now trống: giữ nhãn Nháp / Đang soạn thay đổi */
  const steps = (draft: boolean): { now: string; tone: string; steps: StatusStep[] } | null => {
    if (!info || !draft) return null
    if (info.review === 'pending') return {
      now: info.step === 'dept' ? 'Chờ Sở / Phòng duyệt' : 'Chờ duyệt', tone: 'warn',
      steps: info.can_decide ? [{ label: 'Trả lại', tone: 'stop', run: async () => setRet('') },
          { label: info.forward ? 'Duyệt, chuyển Sở / Phòng' : 'Duyệt & ban hành', run: () => rpc('elearning_review_decide', { p_ok: true, p_note: '' }) }]
        : info.can_withdraw ? [{ label: 'Rút lại', tone: 'stop', confirm: 'Rút lại bản đã gửi duyệt? Bản về lại nháp để sửa tiếp.', run: () => rpc('elearning_review_withdraw') }] : [],
    }
    if (info.need && !info.can_publish) return { now: info.review === 'returned' ? 'Bị trả lại' : '', tone: info.review === 'returned' ? 'bad' : 'warn',
      steps: [{ label: info.review === 'returned' ? 'Gửi duyệt lại' : 'Gửi duyệt', run: () => rpc('elearning_review_send') }] }
    return null
  }
  const giveBack = async () => { const e = await rpc('elearning_review_decide', { p_ok: false, p_note: ret ?? '' }); if (e) setErr(e) }
  const banner = !info ? null : info.review === 'pending'
    ? <div className="tcverban tcnext"><span>ⓘ {info.sent_by || 'Người soạn'} gửi duyệt {day(info.sent_at)}
        {info.forwarded_by ? `; ${info.forwarded_by} đã duyệt ở trường, chờ Sở / Phòng duyệt` : ''}. Bản đang chờ duyệt không sửa được.</span>
      {ret != null && <form className="tcret" onSubmit={e => { e.preventDefault(); if (ret.trim()) giveBack() }}>
        <input autoFocus aria-label="Lý do trả lại" placeholder="Lý do trả lại" maxLength={500} value={ret} onChange={e => setRet(e.target.value)} />
        <button type="button" onClick={() => setRet(null)}>Huỷ</button><button className="primary" disabled={!ret.trim()}>Gửi trả lại</button></form>}
      {err && <p className="msg">{err}</p>}</div>
    : info.review === 'returned' && info.note
      ? <div className="tcverban"><span>ⓘ {info.returned_by || 'Người duyệt'} trả lại {day(info.returned_at)}: <b>{info.note}</b></span></div> : null
  return { info, steps, banner }
}
