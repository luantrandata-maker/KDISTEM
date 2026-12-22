import { useStableTab } from '../lib/stableTab'
// Đầu trang dạng "một khung" (phương án L): đường dẫn nhỏ phía trên; một khung trắng chứa
// tiêu đề, tab mục con, nút thao tác ở hàng đầu và nội dung (thanh công cụ, bảng) bên dưới.
// Khi mở chi tiết (nút ✕ .pdclose ở tiêu đề trang) khung tự trở về dạng thường (xem index.css).
import { Suspense, createContext, useContext, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Tabs } from '../pages/teacher/common'

export function PageFrame({ title, tabs, value, onTab, actions, children }: {
  title?: string; tabs?: string[]; value?: number; onTab?: (i: number) => void; actions?: ReactNode; children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [head, setHead] = useState<{ h1: string; group: string }>({ h1: '', group: '' })
  useLayoutEffect(() => {
    const ph = ref.current?.closest('main')?.querySelector(':scope > .pagehead')
    setHead({ h1: ph?.querySelector(':scope > h1')?.textContent ?? '', group: ph?.getAttribute('data-group') ?? '' })
  }, [])
  const name = head.h1
  const hasTabs = !!tabs && tabs.length > 1
  return <>
    <div className="pfcrumb">
      {title && <span>{name}</span>}
      <h1>{title || name}</h1>
      {/* Không có tab: nút thêm mới / thao tác nằm cùng hàng tiêu đề, khung không cần hàng đầu */}
      {!hasTabs && <div className="pfact">{actions}</div>}
    </div>
    <div className="pframe" ref={ref}>
      <div className="pfhead">
        {hasTabs ? <Tabs value={String(value ?? 0)} onChange={v => onTab?.(Number(v))} items={tabs.map((l, k) => [String(k), l] as [string, string])} />
          : <div className="pftabs" />/* tab riêng của trang (HeadTabs) được đưa vào đây */}
        <div className="pfact">{hasTabs && actions}</div>
      </div>
      <div className="pfbody">{children}</div>
    </div>
  </>
}

/** Các mục con của trang dưới dạng tab trong khung (thay TabbedPages). actionsOn: chỉ hiện nút thao tác ở các tab này. */
export function FramedTabs({ tabs, actions, actionsOn, start, ...props }: { tabs: [string, ComponentType<any>][]; actions?: ReactNode; actionsOn?: string[]; start?: string } & Record<string, any>) {
  const [i, setI] = useState(() => Math.max(0, tabs.findIndex(t => t[0] === start)))   // start: tab mở sẵn
  const stable = useStableTab(tabs)
  const Page = tabs[i] ? stable(tabs[i][0]) : undefined
  const goTab = (label: string) => { const k = tabs.findIndex(t => t[0] === label); if (k >= 0) setI(k) }
  return <PageFrame tabs={tabs.map(t => t[0])} value={i} onTab={setI} actions={!actionsOn || actionsOn.includes(tabs[i]?.[0]) ? actions : undefined}>
    {/* 22/12: tab tải chậm (lazy) chỉ hiện "Đang tải…" trong thân khung, hàng tab giữ nguyên, màn không nhảy */}
    {Page && <Suspense fallback={<p className="sub">Đang tải…</p>}><Page key={i} {...props} name={tabs[i][0]} goTab={goTab} /></Suspense>}
  </PageFrame>
}

/** Chỗ đặt nút thao tác của trang trong khung: trang có tab → hàng tab của khung.
 *  Không có tab: giao diện chuẩn đưa nút vào cuối hàng công cụ của bảng đầu tiên trong khung (.ttheadact, chốt 16/12),
 *  không có bảng (hoặc màn cũ) thì nằm cùng hàng tiêu đề. */
export function actionSlot(main: Element | null | undefined): Element | null {
  if (!main) return null
  const tabbed = main.querySelector(':scope > .pframe > .pfhead > .segmented, :scope > .pframe .headtabs-mark')
  if (tabbed) return main.querySelector(':scope > .pframe > .pfhead > .pfact')
  // bảng chính của trang: bỏ qua bảng nằm trong khung phải, thẻ, tổng quan, chi tiết
  const inTools = main.getAttribute('data-ui') === 'std'
    ? Array.from(main.querySelectorAll(':scope > .pframe > .pfbody .ttheadact')).find(e => !e.closest('.ttpane, .panel, .dash, .pdgrid, .elview, .drawer, dialog')) : null
  return inTools ?? main.querySelector(':scope > .pfcrumb > .pfact')
}

/** Theo dõi chỗ đặt nút (bảng có thể hiện sau khi tải xong, hoặc đổi dạng xem làm bảng dựng lại). */
export function useActionSlot(anchor: { current: Element | null }, on = true) {
  const [box, setBox] = useState<Element | null>(null)
  useLayoutEffect(() => {
    if (!on) return
    const main = anchor.current?.closest('main')
    if (!main) return
    let raf = 0
    const pick = () => { raf = 0; const b = actionSlot(main); setBox(x => x === b ? x : b) }
    pick()
    const mo = new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(pick) })
    mo.observe(main, { childList: true, subtree: true })
    return () => { mo.disconnect(); if (raf) cancelAnimationFrame(raf) }
  }, [on])
  return box
}

/** Chỗ đặt nút thao tác ở cuối hàng tab con (TabbedPages có actsInRow); undefined = không có hàng tab con. */
export const SubActSlot = createContext<Element | null | undefined>(undefined)

/** Nút thao tác chính của màn con (vd "+ Thêm …"): đưa lên hàng tab con nếu có, không thì đầu trang trong khung; không có khung thì hiện tại chỗ. */
export function HeadAction({ children }: { children: ReactNode }) {
  const sub = useContext(SubActSlot)
  const anchor = useRef<HTMLSpanElement>(null)
  const box = useActionSlot(anchor, sub === undefined)
  if (sub !== undefined) return sub ? createPortal(children, sub) : null
  return <><span ref={anchor} hidden />{box ? createPortal(children, box) : children}</>
}

/** Hàng tab riêng của một trang (vd Học liệu, Phân phối chương trình): đưa lên hàng đầu khung, có đường kẻ dưới. */
export function HeadTabs({ children }: { children: ReactNode }) {
  const anchor = useRef<HTMLSpanElement>(null)
  const [box, setBox] = useState<Element | null>(null)
  useLayoutEffect(() => { setBox(anchor.current?.closest('main')?.querySelector(':scope > .pframe > .pfhead > .pftabs') ?? null) }, [])
  return <><span ref={anchor} className="headtabs-mark" hidden />{box ? createPortal(children, box) : children}</>
}
