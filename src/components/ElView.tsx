import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { DetailHead } from './DetailHead'
import { LeaveCtx, mayLeave, useInputGuard } from '../lib/leaveGuard'

/** Trang riêng (thêm, sửa, xem chi tiết) thay cho mở ngay bên dưới danh sách.
 *  Ở cấp trang: nút "← <back>" và tiêu đề lớn lên hàng tiêu đề trang (như chi tiết Chương trình giáo dục), Esc để quay lại.
 *  Nằm trong khung / ngăn kéo / hộp thoại / một ElView khác: giữ dạng gọn tại chỗ. */
export function ElView({ back, onBack, title, sub, actions, children }: { back?: string; onBack?: () => void; title: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const scope = useContext(LeaveCtx)
  const [top, setTop] = useState<boolean | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    setTop(!!el?.closest('main') && !el.parentElement?.closest('.panel, .drawerwrap, dialog, [role=dialog], .elview, .ttpane'))
  }, [])
  return <div className="elview" ref={ref}>
    {top ? <>
      <DetailHead back={back} onBack={onBack} title={title} sub={sub} actions={actions && <div className="tools">{actions}</div>} />
    </> : top === false && <>
      {onBack && <button type="button" className="ghostbtn" onClick={() => { if (mayLeave(scope)) onBack() }}>← {back}</button>}
      <div className="elviewhead"><div><h2>{title}</h2>{sub && <p className="sub">{sub}</p>}</div>{actions && <div className="tools">{actions}</div>}</div>
    </>}
    {children}
  </div>
}

/** Nút Huỷ · Lưu trên đầu trang sửa (thay cho nút ở cuối form).
 *  Đã gõ gì mà rời trang (menu, ←, Esc, Back) thì tự hỏi trước (leaveGuard).
 *  guard = false: trang tự theo dõi thay đổi bằng useLeaveGuard (vd lưu xong vẫn ở lại form).
 *  form: id của <form> để nút Lưu gửi form đó; hoặc onSave: gọi thẳng hàm lưu. */
export function HeadSave({ onCancel, onSave, form, guard = true, label = 'Lưu' }: { onCancel: () => void; onSave?: () => void; form?: string; guard?: boolean
  /** Chữ nút chính khi bấm là gửi đi ngay, vd 'Gửi lời mời' */ label?: string }) {
  const ref = useRef<HTMLButtonElement>(null)
  useInputGuard(ref, guard)
  return <>
    <button type="button" ref={ref} onClick={onCancel}>Huỷ</button>
    <button type={form ? 'submit' : 'button'} form={form} className="primary" onClick={onSave}>{label}</button>
  </>
}
