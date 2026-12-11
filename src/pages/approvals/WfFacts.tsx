import type { ReactNode } from 'react'
import { Icon } from '../../components/Icon'

/** Đầu thẻ ở Quy trình phê duyệt (chốt 11/12, thẻ gọn): tên + nguồn thiết lập · nhãn Cần duyệt / Không duyệt · nút ✎ */
export function WfHead({ title, source, need, actions }: { title: string; source: ReactNode; need?: boolean | null; actions?: ReactNode }) {
  return <div className="bar wfhead">
    <div className="wft"><h3>{title}</h3><small className="sub">{source}</small></div>
    {need != null && <span className={'wfneed' + (need ? ' on' : '')}>{need ? 'Cần duyệt' : 'Không duyệt'}</span>}
    {actions && <div className="actions">{actions}</div>}
  </div>
}

/** Nút sửa dạng bút chì (không dùng chữ "Sửa") */
export const WfEdit = ({ onClick }: { onClick: () => void }) =>
  <button type="button" className="iconbtn" title="Sửa" aria-label="Sửa" onClick={onClick}><Icon n="pencil" /></button>

/** Một dòng dưới đầu thẻ: có duyệt thì ghi người duyệt, không duyệt thì ghi cách xử lý */
export function WfFacts({ need, who, off, whoTip }: { need: boolean; who: ReactNode; off: ReactNode; whoTip?: string }) {
  return <div className="wfline">{need ? <>Người duyệt: <b title={whoTip}>{who}</b></> : <>Khi không duyệt: <b>{off}</b></>}</div>
}
