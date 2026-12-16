import { useEffect, useState } from 'react'
import { fetchAll, supabase } from './supabase'

// 6 phần nội dung của một chủ đề (bảng program_topic_items, cột kind). Một phần tính là "có" khi có ít nhất một mục.
export const TOPIC_KINDS = [
  { key: 'plan', label: 'Kế hoạch giảng dạy' },
  { key: 'lecture', label: 'Bài giảng' },
  { key: 'worksheet', label: 'Phiếu học tập' },
  { key: 'test', label: 'Bài kiểm tra' },
  { key: 'material', label: 'Vật tư' },
  { key: 'resource', label: 'Kho học liệu' },
] as const
export const PART_N = TOPIC_KINDS.length

export type TopicParts = Map<string, Set<string>>

// Dùng chung một lần tải cho mọi bảng đang mở; tải lại khi gọi reloadTopicParts() (sau khi sửa nội dung chủ đề)
let cache: Promise<TopicParts> | null = null
const subs = new Set<(m: TopicParts) => void>()
async function load(): Promise<TopicParts> {
  const m: TopicParts = new Map()
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('program_topic_items').select('topic_id,kind').order('id').range(from, from + 999)
    if (error) break
    for (const r of (data ?? []) as { topic_id: string; kind: string }[]) {
      const s = m.get(r.topic_id) ?? new Set<string>(); s.add(r.kind); m.set(r.topic_id, s)
    }
    if (!data || data.length < 1000) break
  }
  // Bài giảng tương tác KDI gắn chủ đề (191) cũng tính là có phần Bài giảng
  const { data: li } = await fetchAll(() => supabase.from('library_items').select('topic_id').eq('kind', 'lesson').not('topic_id', 'is', null).order('id'))
  for (const r of (li ?? []) as { topic_id: string }[]) { const s = m.get(r.topic_id) ?? new Set<string>(); s.add('lecture'); m.set(r.topic_id, s) }
  return m
}
export function reloadTopicParts() { cache = load(); cache.then(m => subs.forEach(f => f(m))) }

export function useTopicParts(): TopicParts | null {
  const [m, setM] = useState<TopicParts | null>(null)
  useEffect(() => {
    if (!cache) cache = load()
    let live = true
    cache.then(x => { if (live) setM(x) })
    subs.add(setM)
    return () => { live = false; subs.delete(setM) }
  }, [])
  return m
}

export const partsOf = (m: TopicParts | null, topicId: string) => m?.get(topicId)?.size ?? 0
export const partsText = (m: TopicParts | null, topicId: string) => `${partsOf(m, topicId)}/${PART_N}`

/** Ô "x/6" kèm 6 chấm tròn (theo thứ tự TOPIC_KINDS); rê chuột xem phần nào có, phần nào thiếu */
export function PartsCell({ m, topicId }: { m: TopicParts | null; topicId: string }) {
  if (!m) return <small className="sub">…</small>
  const s = m.get(topicId), n = s?.size ?? 0
  const tip = TOPIC_KINDS.map(k => `${s?.has(k.key) ? '✓' : '—'} ${k.label}`).join('\n')
  return <span className={'tparts' + (n === PART_N ? ' full' : n === 0 ? ' zero' : '')} title={`${n}/${PART_N} phần nội dung\n${tip}`}>
    <b>{n}/{PART_N}</b><span className="tpseg" aria-hidden="true">{TOPIC_KINDS.map(k => <i key={k.key} className={s?.has(k.key) ? 'on' : undefined} />)}</span>
  </span>
}

/** Học liệu với trường, Sở, giáo viên: chỉ theo trạng thái, không hiện số phần (chủ đề đã ban hành có thể chỉ có 2–4 phần) */
export const pubText = (t?: { released?: boolean | null; active?: boolean } | null) => t?.active === false ? 'Ngừng dùng' : t?.released ? 'Đã ban hành' : 'KDI đang soạn'
export function PubPill({ t }: { t?: { released?: boolean | null; active?: boolean } | null }) {
  return <span className={'pill ' + (t?.active === false ? 'inactive' : t?.released ? 'good' : 'warn')}>{pubText(t)}</span>
}

/** Các phần học liệu đang có của chủ đề (trường, Sở, giáo viên): chỉ liệt kê phần có, không ghi thiếu */
export function PartChips({ m, topicId }: { m: TopicParts | null; topicId: string }) {
  const have = TOPIC_KINDS.filter(k => m?.get(topicId)?.has(k.key))
  return have.length ? <span className="tpchips">{have.map(k => <span key={k.key}>{k.label}</span>)}</span> : null
}

/** Số chủ đề đủ 6 phần trong danh sách */
export const fullCount = (m: TopicParts | null, ids: string[]) => ids.filter(id => partsOf(m, id) === PART_N).length

// Trạng thái chủ đề 3 mức (181): Ngừng dùng (active = false) · Đã ban hành (released) · Đang xây dựng (còn lại, gồm cả chưa có nội dung)
export type TopicStatus = 'building' | 'released' | 'off'
export const STATUS_LABEL: Record<TopicStatus, string> = { building: 'Đang xây dựng', released: 'Đã ban hành', off: 'Ngừng dùng' }
const STATUS_TONE: Record<TopicStatus, string> = { building: 'warn', released: 'ok', off: 'off' }
export const topicStatus = (t: { active: boolean; released?: boolean | null }): TopicStatus => !t.active ? 'off' : t.released ? 'released' : 'building'
type StageTopic = { id?: string; active: boolean; released?: boolean | null; review?: string | null }
// Trạng thái hiện ra màn hình (198, chốt 08/12): tách Đang xây dựng thành Chưa xây dựng (chưa có nội dung nào) · Đang xây dựng · Chờ duyệt (khi bật duyệt, chỉ KDI thấy)
export type TopicStage = 'empty' | 'pending' | TopicStatus
export const STAGE_LABEL: Record<TopicStage, string> = { ...STATUS_LABEL, empty: 'Chưa xây dựng', pending: 'Chờ duyệt' }
export const STAGE_TONE: Record<TopicStage, string> = { ...STATUS_TONE, empty: 'muted', pending: 'info' }
export const topicStage = (t: StageTopic, m: TopicParts | null, kdi?: boolean): TopicStage => {
  const s = topicStatus(t)
  return s !== 'building' ? s : kdi && t.review === 'pending' ? 'pending' : m && t.id && !partsOf(m, t.id) ? 'empty' : s
}
export const statusText = (t: StageTopic, m: TopicParts | null, kdi?: boolean) => STAGE_LABEL[topicStage(t, m, kdi)]
/** Đang soạn phiên bản mới (194): chủ đề đã ban hành, KDI đang sửa bản nháp Phiên bản `version` */
export const topicDrafting = (t: { live_version?: number | null; version?: number }) => t.live_version != null && (t.version ?? 1) > t.live_version
/** ver: hiện thêm "· đang soạn" / "· chờ duyệt" khi đang soạn phiên bản mới (chỉ dùng ở màn của KDI) */
export function StatusPill({ t, ver }: { t: StageTopic & { active: boolean; released?: boolean | null; live_version?: number | null; version?: number; next_version?: number | null }; ver?: boolean }) {
  const s = topicStage(t, useTopicParts(), ver)
  return <span className={'tstatus ' + STAGE_TONE[s]} title={t.live_version ? `v${t.live_version} đang dùng${t.next_version != null ? `, v${t.next_version} chờ áp dụng năm học sau` : ''}` : undefined}>{STAGE_LABEL[s]}
    {ver && s !== 'off' && topicDrafting(t) && <small> · {t.review === 'pending' ? 'chờ duyệt' : 'đang soạn'}</small>}
    {ver && s !== 'off' && t.next_version != null && <small> · v{t.next_version} chờ</small>}</span>
}
