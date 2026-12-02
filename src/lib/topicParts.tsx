import { useEffect, useState } from 'react'
import { supabase } from './supabase'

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
    const { data, error } = await supabase.from('program_topic_items').select('topic_id,kind').range(from, from + 999)
    if (error) break
    for (const r of (data ?? []) as { topic_id: string; kind: string }[]) {
      const s = m.get(r.topic_id) ?? new Set<string>(); s.add(r.kind); m.set(r.topic_id, s)
    }
    if (!data || data.length < 1000) break
  }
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

/** Số chủ đề đủ 6 phần trong danh sách */
export const fullCount = (m: TopicParts | null, ids: string[]) => ids.filter(id => partsOf(m, id) === PART_N).length
