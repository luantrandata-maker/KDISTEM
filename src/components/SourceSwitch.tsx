// Công tắc nguồn của danh sách gộp: Của tôi · Kho chung · Tất cả (chốt 16/12).
import { useState } from 'react'
import type { TreeOut } from './DataTable'

/** Khối ghi dạng chữ "6,7,8" hoặc "8 - 9" → các số khối */
export const gradeNums = (s: string | null | undefined) => [...new Set(String(s ?? '').split(/[,;\s–-]+/).map(Number).filter(n => Number.isFinite(n) && n > 0))]

export type Source = 'mine' | 'shared' | 'all'
/** Gộp của mình + kho chung vào một danh sách (16/12): công tắc Của tôi · Kho chung · Tất cả đứng đầu hàng công cụ (mặc định Của tôi), mọi lọc khác là ô lọc cùng hàng. */
export function useSource<T>(isMine: (r: T) => boolean, opt: { init?: Source; mine?: string; shared?: string } = {}) {
  const [src, setSrc] = useState<Source>(opt.init ?? 'mine')
  const inSrc = (r: T, s: Source) => s === 'all' || isMine(r) === (s === 'mine')
  /** Đưa vào `tree` của DataTable; inner = cây riêng của dạng Danh sách (vd cây Khối), đếm theo nguồn đang chọn */
  const tree = (shown: T[], all: T[], inner?: (shown: T[], all: T[]) => TreeOut<T>): TreeOut<T> => { const t = inner?.(shown.filter(r => inSrc(r, src)), all.filter(r => inSrc(r, src)))
    return { aside: t?.aside ?? null, keep: r => inSrc(r, src) && (!t || t.keep(r)),
    lead: <span className="segmented ttsrc" role="group" aria-label="Nguồn">{([['mine', opt.mine ?? 'Của tôi'], ['shared', opt.shared ?? 'Kho chung'], ['all', 'Tất cả']] as const).map(([k, l]) =>
      <button key={k} type="button" className={src === k ? 'on' : ''} aria-pressed={src === k} onClick={() => setSrc(k)}>{l} <i>{shown.filter(r => inSrc(r, k)).length}</i></button>)}</span> } }
  return { src, tree }
}
