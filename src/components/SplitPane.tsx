// Khung chia đôi (chốt 15/12, CLAUDE.md §5): danh mục / màn ít nội dung mở chi tiết và form ở khung bên phải của bảng
// (DataTable `pane`), danh sách vẫn nằm bên trái. Bấm ✕ hoặc Esc để đóng. Màn nhiều nội dung vẫn dùng trang riêng (ElView).
import { useContext, type ReactNode } from 'react'
import { useEscBack } from './DetailHead'
import { HeadSave } from './ElView'
import { LeaveCtx, mayLeave } from '../lib/leaveGuard'

/** Nội dung khung phải: tiêu đề (kèm nhãn trạng thái ở `extra`), nút thao tác (✎ 🗑, Huỷ · Lưu) và nút ✕ đóng trên cùng một hàng đứng yên. */
export function SplitPane({ title, extra, actions, onClose: close0, children }: {
  title: ReactNode; extra?: ReactNode; actions?: ReactNode; onClose: () => void; children?: ReactNode
}) {
  const scope = useContext(LeaveCtx)
  const onClose = () => { if (mayLeave(scope)) close0() }
  useEscBack(onClose)
  return <section className="splitpane" aria-label={typeof title === 'string' ? title : undefined}>
    <div className="sphead">
      <h2 title={typeof title === 'string' ? title : undefined}>{title}</h2>{extra}
      <div className="spacts">{actions}</div>
      <button type="button" className="spx" onClick={onClose} title="Đóng (Esc)" aria-label="Đóng (Esc)">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
    </div>
    <div className="spbody">{children}</div>
  </section>
}

/** Form trong khung phải: Huỷ · Lưu trên đầu khung (không có nút ở cuối form) */
export function SplitForm({ title, onCancel, onSave, err, saveLabel, children }: { title: ReactNode; onCancel: () => void; onSave: () => void; err?: string | null; saveLabel?: string; children: ReactNode }) {
  return <SplitPane title={title} onClose={onCancel} actions={<HeadSave onCancel={onCancel} onSave={onSave} label={saveLabel} />}>
    {err && <p className="msg" role="status">{err}</p>}
    <form className="formgrid g3" onSubmit={e => { e.preventDefault(); onSave() }}>{children}<button type="submit" hidden /></form>
  </SplitPane>
}

/** Thông tin chung: nhãn + giá trị xếp lưới 3 cột, không đóng khung từng ô */
export function SpInfo({ items }: { items: [string, ReactNode][] }) {
  return <dl className="spinfo">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v === '' || v == null ? '—' : v}</dd></div>)}</dl>
}

/** Tiêu đề một phần trong khung phải, nút thêm (chữ link) ở cuối hàng */
export function SpSection({ title, action, children }: { title: ReactNode; action?: ReactNode; children: ReactNode }) {
  return <div className="spsec"><div className="spsechead"><h3>{title}</h3>{action}</div>{children}</div>
}
