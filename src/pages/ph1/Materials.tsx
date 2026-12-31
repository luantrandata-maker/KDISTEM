import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { BarRows, C_GOOD, C_MAIN, C_REST, C_WARN, DashCard } from '../../components/Dash'
import { DataTable, type Col } from '../../components/DataTable'
import { Drawer } from '../../components/Drawer'
import { TrackName } from '../../components/TrackName'
import type { ProgramModule, ProgramTopic } from '../../lib/programFrame'
import { fmtDay } from '../../lib/schoolPackages'
import { trackName, useStemTracks } from '../../lib/stemTracks'
import { STAGE_LABEL, StatusPill, topicStage, useTopicParts, type TopicStage } from '../../lib/topicParts'
import { useTopicReview } from '../../lib/topicReview'
import { TopicContents } from '../topicContents'

// 31/12: bảng màu chung của Tổng quan (xanh lục, chủ đạo, vàng, xám)
const COLOR: [TopicStage, string][] = [['released', C_GOOD], ['pending', C_MAIN], ['building', C_WARN], ['empty', C_REST]]
type Sent = { topic_id: string; sent_by_name: string; sent_at: string }

/** Tình hình học liệu ở Tổng quan KDI (chốt 08/12): mọi chủ đề đang dùng, theo trạng thái; không theo bộ lọc trường của màn.
 *  Bấm thanh / ô số / nhãn chờ duyệt ra danh sách chủ đề, bấm tiếp mở chủ đề để soạn hoặc duyệt */
export function useMaterials(all: ProgramTopic[], modules: ProgramModule[], on: boolean) {
  const parts = useTopicParts()
  const { tracks } = useStemTracks()
  const { info } = useTopicReview(on)
  const [fresh, setFresh] = useState<Map<string, ProgramTopic>>(new Map())   // chủ đề vừa sửa trong ngăn
  const [view, setView] = useState<string | null>(null)   // 'released' | 'pending' | mã loại chương trình
  const [open, setOpen] = useState<ProgramTopic | null>(null)
  const [pick, setPick] = useState<TopicStage | null>(null)   // bấm nhãn: lọc thẻ theo một trạng thái (chốt 09/12)
  const [sent, setSent] = useState<Map<string, Sent>>(new Map())
  useEffect(() => { if (view === 'pending') supabase.from('topic_reviews').select('topic_id, sent_by_name, sent_at').then(({ data }) => setSent(new Map(((data ?? []) as Sent[]).map(x => [x.topic_id, x])))) }, [view])
  const codeOf = new Map(modules.map(m => [m.id, m.track_code]))
  const code = (t: ProgramTopic) => codeOf.get(t.module_id) ?? ''
  const list = all.map(t => fresh.get(t.id) ?? t).filter(t => t.active && codeOf.has(t.module_id))
  const stage = (t: ProgramTopic) => topicStage(t, parts, true)
  const released = list.filter(t => t.released).length
  const pending = list.filter(t => t.review === 'pending')   // gồm cả thay đổi của chủ đề đã ban hành
  const colors = COLOR.filter(([k]) => k !== 'pending' || info?.enabled || pending.length)
  const rows = tracks.map(x => ({ x, l: list.filter(t => code(t) === x.code) })).filter(r => r.l.length)
  const isStage = (t: ProgramTopic, k: TopicStage) => k === 'pending' ? t.review === 'pending' : stage(t) === k   // Chờ duyệt gồm cả thay đổi của chủ đề đã ban hành
  const shown = view == null ? [] : view === 'pending' ? pending : view === 'released' ? list.filter(t => t.released) : list.filter(t => code(t) === view && (!pick || isStage(t, pick)))
  const title = view === 'pending' ? 'Chờ duyệt' : view === 'released' ? 'Đã ban hành' : trackName(view) + (pick ? ' · ' + STAGE_LABEL[pick].toLowerCase() : '')
  const mixed = view === 'pending' || view === 'released'   // danh sách nhiều loại chương trình
  const cols: Col<ProgramTopic>[] = [
    { key: 'n', label: 'Chủ đề / Dự án', fixed: true, text: t => t.title, cell: t => <b>{t.title}</b> },
    { key: 'g', label: 'Khối', w: '10%', text: t => 'K' + t.grade, cell: t => 'K' + t.grade },
    ...(mixed ? [{ key: 't', label: 'Loại chương trình', w: '26%', text: (t: ProgramTopic) => trackName(code(t)), cell: (t: ProgramTopic) => <TrackName code={code(t)} /> }] : []),
    ...(view === 'pending' ? [{ key: 's', label: 'Gửi duyệt', w: '24%', text: (t: ProgramTopic) => sent.get(t.id)?.sent_by_name ?? '', cell: (t: ProgramTopic) => { const s = sent.get(t.id)
      return s ? `${s.sent_by_name} · ${fmtDay(s.sent_at)}` : '—' } }]
      : [{ key: 'st', label: 'Trạng thái', w: '24%', text: (t: ProgramTopic) => STAGE_LABEL[stage(t)], cell: (t: ProgramTopic) => <StatusPill t={t} ver /> }]),
  ]
  const close = () => { setView(null); setOpen(null) }
  return {
    /** Việc cần làm (Tổng quan KDI): số chủ đề chờ duyệt, bấm mở danh sách chờ duyệt */
    pendingN: pending.length, openPending: () => setView('pending'),
    tile: { label: 'Học liệu đã ban hành', value: `${released}/${list.length}`, ring: list.length ? { pct: Math.round(released / list.length * 100) } : null, tone: 'good' as const, unit: 'chủ đề', onClick: released ? () => setView('released') : undefined, sub: released < list.length ? `${list.length - released} chưa ban hành` : undefined },
    card: <DashCard title="Tình hình học liệu" right={pick ? <span>Đang lọc: <b>{STAGE_LABEL[pick]}</b> · <button type="button" className="linkbtn" onClick={() => setPick(null)}>Bỏ lọc ×</button></span> : `${list.length} chủ đề`}
      info="Mọi chủ đề đang dùng, theo trạng thái, không theo bộ lọc trường của màn. Chưa xây dựng: chưa có nội dung nào. Đang xây dựng: đã có nội dung, chưa ban hành. Bấm một trạng thái để lọc thẻ, bấm lại để bỏ. Bấm một loại chương trình để xem các chủ đề (theo trạng thái đang lọc).">
      <BarRows full={!pick} max={Math.max(1, ...rows.map(r => r.l.length))} legend={colors.map(([k, color]) => ({ label: STAGE_LABEL[k], color, count: list.filter(t => isStage(t, k)).length, on: pick === k, onClick: () => setPick(pick === k ? null : k) }))}
        rows={rows.map(r => ({ key: r.x.code, label: r.x.name, onClick: () => setView(r.x.code), right: pick ? `${r.l.filter(t => isStage(t, pick)).length} ${STAGE_LABEL[pick].toLowerCase()}` : `${r.l.filter(t => t.released).length}/${r.l.length} ban hành`,
          parts: colors.filter(([k]) => !pick || k === pick).map(([k, color]) => { const v = r.l.filter(t => pick ? isStage(t, k) : stage(t) === k).length; return { v, color, title: `${STAGE_LABEL[k]}: ${v}` } }) }))} />
      {pending.length > 0 && <div className="spneed"><b>Cần xử lý</b><button type="button" className="pill warn linkpill" onClick={() => setView('pending')}>{pending.length} chủ đề chờ duyệt ›</button></div>}
    </DashCard>,
    drawer: view != null && <Drawer closeOnOutside={!open} title={open ? open.title : `${title} · ${shown.length} chủ đề`} onClose={close} onBack={open ? () => setOpen(null) : undefined}>
      {open ? <TopicContents topic={open} admin onTopicChanged={t => { if (t) setFresh(m => new Map(m).set(t.id, t)) }} />
        : <DataTable id={'ph1-mat-' + (mixed ? view : 'track')} className="ttwrap" fitCols noFoot rows={shown} rowKey={t => t.id} noun="chủ đề" cols={cols} onRow={setOpen} empty="Không còn chủ đề nào." />}
    </Drawer>,
  }
}
