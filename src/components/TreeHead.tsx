import { createContext, useContext, type ReactNode } from 'react'

/** Hàm ẩn khung cây (do khung bảng SideSplit cấp): có thì nút « nằm ngay trên dòng tiêu đề cây */
export const TreeHide = createContext<(() => void) | null>(null)

/** Dòng tiêu đề cây nhóm (vd. "Cấp › Khối"), luôn ghim ở đầu cây khi cuộn. Không có nút ⓘ chú thích. */
export function TreeHead({ title }: { title: ReactNode }) {
  const hide = useContext(TreeHide)
  return <div className="gthead">
    <div className="gtheadrow"><span title={typeof title === 'string' ? title : undefined}>{title}</span>
      {hide && <button type="button" className="ttsidebtn gthide" onClick={hide} title="Ẩn cây nhóm" aria-label="Ẩn cây nhóm">«</button>}</div>
  </div>
}
