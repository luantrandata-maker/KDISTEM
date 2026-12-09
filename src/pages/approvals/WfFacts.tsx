import type { ReactNode } from 'react'

/** Khuôn chung của thẻ ở Quy trình phê duyệt: Cần duyệt · Người duyệt · Khi không duyệt (nhãn trên, giá trị dưới) */
export function WfFacts({ need, who, off, whoTip }: { need: boolean; who: ReactNode; off: ReactNode; whoTip?: string }) {
  return <div className="wfkv">
    <div><span>Cần duyệt</span><b>{need ? 'Có' : 'Không'}</b></div>
    <div><span>Người duyệt</span><b title={whoTip}>{need ? who : '—'}</b></div>
    <div><span>Khi không duyệt</span><b>{off}</b></div>
  </div>
}
