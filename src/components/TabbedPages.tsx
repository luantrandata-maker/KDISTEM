import { useState, type ComponentType } from 'react'
import { Tabs } from '../pages/teacher/common'
import { SubActSlot } from './PageFrame'
import { useStableTab } from '../lib/stableTab'

// Một mục menu gộp nhiều màn có sẵn thành các tab (vd: "Học liệu" = Phát hành + Kho dùng chung)
// actsInRow: nút "+ Thêm …" (HeadAction) của màn con nằm cuối hàng tab con, thay vì hàng tab trên cùng.
/** start: tab mở sẵn (theo tên) */
export function TabbedPages({ tabs, actsInRow, start, ...props }: { tabs: [string, ComponentType<any>][]; actsInRow?: boolean; start?: string } & Record<string, any>) {
  const [i, setI] = useState(() => String(Math.max(0, tabs.findIndex(t => t[0] === start))))
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  const stable = useStableTab(tabs)
  const Page = tabs[Number(i)] ? stable(tabs[Number(i)][0]) : undefined
  // Màn con chuyển sang tab khác theo tên tab (vd. bước "Môn học" của thanh quy trình)
  const goTab = (label: string) => { const k = tabs.findIndex(t => t[0] === label); if (k >= 0) setI(String(k)) }
  const tabRow = <Tabs value={i} onChange={setI} items={tabs.map(([label], k) => [String(k), label] as [string, string])} />
  const page = Page && <Page key={i} {...props} name={tabs[Number(i)][0]} goTab={goTab} />
  if (!actsInRow) return <>{tabRow}{page}</>
  return (
    <>
      <div className="subtabsrow">{tabRow}<div className="subact" ref={setSlot} /></div>
      <SubActSlot.Provider value={slot}>{page}</SubActSlot.Provider>
    </>
  )
}
