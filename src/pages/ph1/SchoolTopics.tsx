// Chương trình giáo dục của trường › Chủ đề theo khối (chốt 04/12):
// các chủ đề trường được dạy năm học này theo gói đã gán (đã trừ phần không áp dụng), theo khối, loại chương trình, học phần.
// Bấm một chủ đề mở xem nội dung, học liệu (chỉ xem). Chọn chủ đề / xếp tuần làm ở Phân phối chương trình.
import { useEffect, useState } from 'react'
import { DataTable } from '../../components/DataTable'
import { Drawer } from '../../components/Drawer'
import { useGradeTree } from '../../components/GradeTree'
import { loadFrame, loadPackages, type PackageItem, type ProgramModule, type ProgramPackage, type ProgramTopic } from '../../lib/programFrame'
import { currentYear, useYears, yearLabel } from '../../lib/schoolPackages'
import { TRACK_COLOR, trackLabel, useStemTracks } from '../../lib/stemTracks'
import { PART_N, partsOf, useTopicParts } from '../../lib/topicParts'
import { loadSlots, orgTopics, type OrgSlot, type Skip } from '../ppct/org'
import { TopicContents } from '../topicContents'

type Row = { key: string; grade: number; package_id: string; track_code: string; slot: number; topic: ProgramTopic; module: string }

export function SchoolTopics({ orgId }: { orgId: string | null }) {
  const { tracks } = useStemTracks()
  const parts = useTopicParts()
  const [year, setYear] = useState(currentYear())
  const years = useYears(year)
  const [fr, setFr] = useState<{ topics: ProgramTopic[]; modules: ProgramModule[]; packages: ProgramPackage[]; items: PackageItem[] } | null>(null)
  const [sl, setSl] = useState<{ slots: OrgSlot[]; skips: Skip[] }>({ slots: [], skips: [] })
  const [open, setOpen] = useState<ProgramTopic | null>(null)
  useEffect(() => { Promise.all([loadFrame(), loadPackages()]).then(([f, p]) => setFr({ topics: f.topics, modules: f.modules, packages: p.packages, items: p.items })) }, [])
  useEffect(() => { if (orgId) loadSlots(year, orgId).then(r => setSl({ slots: r.slots.filter(s => s.org_id === orgId && !s.stop_reason), skips: r.skips })) }, [year, orgId])

  const rows: Row[] = fr ? sl.slots.flatMap(s => orgTopics(fr.topics, fr.items, s, sl.skips, tracks).map(t => ({
    key: `${s.grade}:${t.track_code}:${t.slot}:${t.topic.id}`, grade: s.grade, package_id: s.package_id, track_code: t.track_code, slot: t.slot, topic: t.topic,
    module: fr.modules.find(m => m.id === t.topic.module_id)?.name ?? '—' }))) : []
  const pkgName = (id: string) => fr?.packages.find(p => p.id === id)?.name ?? '—'
  const tree = useGradeTree('school-topics', rows, r => [r.grade], 'chủ đề')
  const nParts = (r: Row) => parts ? partsOf(parts, r.topic.id) : 0

  if (!orgId) return <p className="sub">Chọn trường để xem chương trình.</p>
  return <>
    <DataTable id="ph1-school-topics" fit rows={rows} rowKey={r => r.key} noun="chủ đề" onRow={r => setOpen(r.topic)} tree={tree.table}
      empty={fr ? `Trường chưa có gói nào còn hiệu lực trong năm học ${yearLabel(year)}.` : 'Đang tải…'}
      left={<select value={year} onChange={e => setYear(e.target.value)} aria-label="Năm học">{years.map(y => <option key={y} value={y}>Năm học {yearLabel(y)}</option>)}</select>}
      cols={[
        { key: 'n', label: 'Chủ đề / Dự án', fixed: true, text: r => r.topic.title, cell: r => <b>{r.topic.title}</b> },
        { key: 'g', label: 'Khối', w: '7%', text: r => 'K' + r.grade, cell: r => 'K' + r.grade },
        { key: 't', label: 'Loại chương trình', w: '16%', text: r => trackLabel(r.track_code), cell: r => <span style={{ color: TRACK_COLOR[r.track_code] }}>{trackLabel(r.track_code)}</span> },
        { key: 'm', label: 'Học phần', w: '18%', text: r => r.module, cell: r => r.module },
        { key: 'p', label: 'Gói', w: '8%', text: r => pkgName(r.package_id), cell: r => pkgName(r.package_id) },
        { key: 'h', label: 'Số tiết', w: '7%', text: r => String(r.topic.periods), cell: r => r.topic.periods },
        { key: 'l', label: 'Học liệu', w: '11%', text: r => String(nParts(r)),
          cell: r => nParts(r) >= PART_N ? <span className="pill good">Đủ {PART_N} phần</span> : <span className="pill warn">{nParts(r)}/{PART_N} phần</span> },
      ]} />
    {open && <Drawer closeOnOutside title={open.title} onClose={() => setOpen(null)}><TopicContents topic={open} admin={false} /></Drawer>}
  </>
}
