import { useState } from 'react'
import { DataTable } from '../../components/DataTable'
import { Drawer } from '../../components/Drawer'
import { TrackName } from '../../components/TrackName'
import { PartsCell, PubPill, StatusPill, partsOf, pubText, statusText, useTopicParts } from '../../lib/topicParts'
import type { GradeStatus } from './status'
import type { ProgramTopic } from '../../lib/programFrame'
import { trackName } from '../../lib/stemTracks'
import { TopicContents } from '../topicContents'

export type TopicRow = { key: string; grade: number; topic: ProgramTopic; track_code: string; week_from: number | null; week_to: number | null }
export const weekText = (r: { week_from: number | null; week_to: number | null }) => r.week_from == null ? '' : r.week_from === r.week_to ? `Tuần ${r.week_from}` : `Tuần ${r.week_from}–${r.week_to}`

/** Chủ đề sắp dạy (SOON_WEEKS tuần tới) của một khối chưa ban hành học liệu */
export const missRows = (g: GradeStatus, topics: ProgramTopic[], week: number): TopicRow[] => [...g.soon].flatMap(id => {
  const it = g.items.find(i => i.topic_id === id && i.week_to >= week), topic = topics.find(t => t.id === id)
  return it && topic ? [{ key: g.grade + ':' + id, grade: g.grade, topic, track_code: it.track_code, week_from: it.week_from, week_to: it.week_to }] : [] })
export const byWeek = (a: TopicRow, b: TopicRow) => (a.week_from ?? 0) - (b.week_from ?? 0) || a.grade - b.grade

/** Ngăn xem nhanh ở Tổng quan trường và Phân phối theo trường (admin: KDI bổ sung học liệu ngay trong ngăn): danh sách chủ đề (của một khối, hoặc chủ đề chưa ban hành học liệu). Học liệu theo trạng thái; KDI xem thêm số phần đã có, bấm một chủ đề xem nội dung.
 *  one: mở thẳng một chủ đề, không có danh sách */
export function GradeTopics({ title, rows, one, showGrade, missing, admin, actions, onClose }: {
  title: string; rows: TopicRow[]; one?: ProgramTopic; showGrade?: boolean; missing?: boolean; admin?: boolean; actions?: React.ReactNode; onClose: () => void
}) {
  const parts = useTopicParts()
  const [open, setOpen] = useState<ProgramTopic | null>(one ?? null)
  return <Drawer closeOnOutside title={open ? open.title : title} onClose={onClose} onBack={open && !one ? () => setOpen(null) : undefined} actions={open ? undefined : actions}>
    {open ? <TopicContents topic={open} admin={!!admin} />
      : <DataTable id={missing ? 'ph1-ov-missing' : 'ph1-ov-grade'} className="ttwrap" fitCols simple noFoot noTools rows={rows} rowKey={r => r.key} noun="chủ đề" onRow={r => setOpen(r.topic)} empty="Chưa có chủ đề nào."
        cols={[
          ...(showGrade ? [{ key: 'g', label: 'Khối', w: '9%', text: (r: TopicRow) => 'K' + r.grade, cell: (r: TopicRow) => <b>K{r.grade}</b> }] : []),
          { key: 'n', label: 'Chủ đề / Dự án', fixed: true, text: r => r.topic.title, cell: r => <b>{r.topic.title}</b> },
          { key: 't', label: 'Loại chương trình', w: '25%', text: r => trackName(r.track_code), cell: r => <TrackName code={r.track_code} /> },
          { key: 'w', label: 'Tuần', w: '15%', text: r => weekText(r), cell: r => weekText(r) || <span className="sub">—</span> },
          { key: 's', label: 'Học liệu', w: '18%', text: r => admin ? statusText(r.topic, parts, true) : pubText(r.topic),
            cell: r => admin ? <StatusPill t={r.topic} ver /> : <PubPill t={r.topic} /> },
          ...(admin ? [{ key: 'p', label: 'Phần đã có', w: '14%', text: (r: TopicRow) => String(partsOf(parts, r.topic.id)), cell: (r: TopicRow) => <PartsCell m={parts} topicId={r.topic.id} /> }] : []),
        ]} />}
  </Drawer>
}
