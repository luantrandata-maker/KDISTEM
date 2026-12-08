import { useState } from 'react'
import { DataTable } from '../../components/DataTable'
import { Drawer } from '../../components/Drawer'
import { TrackName } from '../../components/TrackName'
import { PART_N, TOPIC_KINDS, useTopicParts } from '../../lib/topicParts'
import type { GradeStatus } from './status'
import type { ProgramTopic } from '../../lib/programFrame'
import { trackName } from '../../lib/stemTracks'
import { TopicContents } from '../topicContents'

export type TopicRow = { key: string; grade: number; topic: ProgramTopic; track_code: string; week_from: number | null; week_to: number | null }
export const weekText = (r: { week_from: number | null; week_to: number | null }) => r.week_from == null ? '' : r.week_from === r.week_to ? `Tuần ${r.week_from}` : `Tuần ${r.week_from}–${r.week_to}`

/** Chủ đề sắp dạy (SOON_WEEKS tuần tới) của một khối chưa đủ học liệu */
export const missRows = (g: GradeStatus, topics: ProgramTopic[], week: number): TopicRow[] => [...g.soon].flatMap(id => {
  const it = g.items.find(i => i.topic_id === id && i.week_to >= week), topic = topics.find(t => t.id === id)
  return it && topic ? [{ key: g.grade + ':' + id, grade: g.grade, topic, track_code: it.track_code, week_from: it.week_from, week_to: it.week_to }] : [] })
export const byWeek = (a: TopicRow, b: TopicRow) => (a.week_from ?? 0) - (b.week_from ?? 0) || a.grade - b.grade

/** Ngăn xem nhanh ở Tổng quan trường và Phân phối theo trường (admin: KDI bổ sung học liệu ngay trong ngăn): danh sách chủ đề (của một khối, hoặc chủ đề thiếu học liệu), bấm một chủ đề xem nội dung.
 *  one: mở thẳng một chủ đề, không có danh sách */
export function GradeTopics({ title, rows, one, showGrade, missing, admin, actions, onClose }: {
  title: string; rows: TopicRow[]; one?: ProgramTopic; showGrade?: boolean; missing?: boolean; admin?: boolean; actions?: React.ReactNode; onClose: () => void
}) {
  const parts = useTopicParts()
  const [open, setOpen] = useState<ProgramTopic | null>(one ?? null)
  const lack = (id: string) => TOPIC_KINDS.filter(k => !parts?.get(id)?.has(k.key))
  return <Drawer closeOnOutside title={open ? open.title : title} onClose={onClose} onBack={open && !one ? () => setOpen(null) : undefined} actions={open ? undefined : actions}>
    {open ? <TopicContents topic={open} admin={!!admin} />
      : <DataTable id={missing ? 'ph1-ov-missing' : 'ph1-ov-grade'} className="ttwrap" fitCols simple noFoot noTools rows={rows} rowKey={r => r.key} noun="chủ đề" onRow={r => setOpen(r.topic)} empty="Chưa có chủ đề nào."
        cols={[
          ...(showGrade ? [{ key: 'g', label: 'Khối', w: '9%', text: (r: TopicRow) => 'K' + r.grade, cell: (r: TopicRow) => <b>K{r.grade}</b> }] : []),
          { key: 'n', label: 'Chủ đề / Dự án', fixed: true, text: r => r.topic.title, cell: r => <b>{r.topic.title}</b> },
          { key: 't', label: 'Loại chương trình', w: '25%', text: r => trackName(r.track_code), cell: r => <TrackName code={r.track_code} /> },
          { key: 'w', label: 'Tuần', w: '15%', text: r => weekText(r), cell: r => weekText(r) || <span className="sub">—</span> },
          { key: 'p', label: missing ? 'Còn thiếu' : 'Học liệu', w: missing ? '28%' : '17%', text: r => String(PART_N - lack(r.topic.id).length),
            cell: r => { const l = lack(r.topic.id); return missing ? (l.length === PART_N ? 'Cả 6 phần' : l.map(k => k.label).join(', '))
              : l.length ? <span className="pill warn">Thiếu {l.length} phần</span> : <span className="pill good">Đủ {PART_N} phần</span> } },
        ]} />}
  </Drawer>
}
