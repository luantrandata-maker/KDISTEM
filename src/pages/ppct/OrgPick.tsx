import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { orderModeOf, pickModeOf, trackLabel, TRACK_COLOR, type StemTrack } from '../../lib/stemTracks'
import type { ProgramModule, ProgramTopic } from '../../lib/programFrame'
import { useColResize } from '../../components/ColResize'
import { gapsOf, layoutGaps, teachIdx, teachWeeks, type PkgTopic, type PlanItem, type RestWeek } from './lib'

// Phân phối theo trường (ảnh v26a, v31a, v33, v34): chọn nội dung từ gói ngay trên màn khối, lịch tự xếp sau khi chọn.
// • Theo thiết lập của loại chương trình (182): pick_mode 'topic' tick từng chủ đề (nhóm theo học phần), 'module' tick cả học phần,
//   'all' học đủ (không bỏ được). order_mode khác 'fixed': kéo ⠿ đổi thứ tự (lưu ở layout.order). week_mode 'kdi': trường không chỉnh tuần.
// • Mỗi loại một hàng riêng: tiết/tuần và "Bắt đầu" riêng. Bắt đầu = một tuần (học cùng lúc với loại khác)
//   hoặc "Sau khi xong KDIx" (học hết loại kia mới học loại này). Số tiết mỗi chủ đề lấy theo gói.
// • Trong một loại, chủ đề sau học tiếp phần tiết còn lại của tuần, nên một tuần có thể có 2 bài.

/** after: mã loại chương trình phải học xong trước (rỗng = bắt đầu từ tuần start). ppt giữ cho bản cũ, không dùng nữa. */
export type LaneCfg = { ppw: number; ppt: number; start: number; after?: string; wk?: Record<string, number>
  /** Cách tuần: chỉ học ở tuần học thứ 1, 3, 5… tính từ tuần bắt đầu (đếm theo tuần học, tuần nghỉ không làm lệch lượt) */
  alt?: boolean }
/** wkNote: lý do chỉnh tiết của tuần (tuần có ngày nghỉ); tracks[code].wk: số tiết riêng của tuần đó.
 *  drop[tuần][chủ đề] = số tiết bỏ luôn khi giảm tiết tuần đó (không dồn sang tuần sau) */
export type Layout = { mode: 'parallel' | 'serial'; tracks: Record<string, LaneCfg>; wkNote?: Record<string, string>; drop?: Record<string, Record<string, number>>
  /** Thứ tự chủ đề trường tự đổi (order_mode của loại): order[mã loại] = khoá chủ đề theo thứ tự mới; không có = thứ tự KDI */
  order?: Record<string, string[]> }
export type Cal = { weeks_hk1: number; weeks_hk2: number; rest_weeks: RestWeek[]; periods_per_week: number }

export const itemKey = (x: { slot: number; topic_id: string }) => x.slot + '|' + x.topic_id
export const DEF_LANE: LaneCfg = { ppw: 1, ppt: 0, start: 1 }
export const laneOf = (lay: Layout, code: string): LaneCfg => ({ ...DEF_LANE, ...(lay.tracks[code] ?? {}) })
export function readLayout(v: unknown): Layout {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Layout>
  return { mode: o.mode === 'parallel' ? 'parallel' : 'serial', tracks: o.tracks && typeof o.tracks === 'object' ? o.tracks : {},
    ...(o.wkNote && typeof o.wkNote === 'object' ? { wkNote: o.wkNote } : {}),
    ...(o.drop && typeof o.drop === 'object' ? { drop: o.drop } : {}),
    ...(o.order && typeof o.order === 'object' ? { order: o.order } : {}) }
}
/** Xếp chủ đề theo thứ tự trường đã đổi (layout.order); chủ đề không có trong danh sách giữ thứ tự KDI, đứng sau */
export function byOrder<T extends { track_code: string; slot: number; topic: { id: string } }>(l: T[], lay: Layout): T[] {
  const o = lay.order; if (!o || !Object.keys(o).length) return l
  const rank = new Map<string, number>(); Object.values(o).forEach(ks => ks.forEach((k, i) => rank.set(k, i)))
  return l.map((x, i) => ({ x, i, r: rank.get(itemKey({ slot: x.slot, topic_id: x.topic.id })) }))
    .sort((a, b) => a.x.track_code !== b.x.track_code || (a.r == null && b.r == null) ? a.i - b.i : (a.r ?? 1e6 + a.i) - (b.r ?? 1e6 + b.i)).map(z => z.x)
}
/** Số tiết của loại code ở tuần w (đã tính chỉnh riêng từng tuần và cách tuần); base = vị trí tuần học bắt đầu lượt */
export const laneCap = (lay: Layout, code: string, cal?: Cal, base?: number) => { const c = laneOf(lay, code); const wk = c.wk ?? {}
  const alt = !!c.alt && !!cal && base != null
  if (!alt && !Object.keys(wk).length) return undefined
  return (w: number) => alt && !onTurn(cal!, base!, w) ? 0 : (wk[w] ?? c.ppw) }
/** Tuần w có tới lượt của loại học cách tuần (bắt đầu ở tuần học thứ base) không */
export const onTurn = (cal: Cal, base: number, w: number) => (((teachIdx(cal, w) - base) % 2) + 2) % 2 === 0
/** Vị trí tuần học bắt đầu của loại code: theo "Bắt đầu", hoặc ngay sau khi xong loại học trước (cùng lượt nếu cả hai cách tuần) */
export function laneBase(lay: Layout, code: string, cal: Cal, items: { track_code: string; week_to: number }[]) {
  const c = laneOf(lay, code)
  if (c.after) { const e = Math.max(0, ...items.filter(i => i.track_code === c.after).map(i => i.week_to))
    if (e) return teachIdx(cal, e) + (c.alt && laneOf(lay, c.after).alt ? 2 : 1) }
  return teachIdx(cal, c.start)
}
/** laneCap của loại code, lượt cách tuần tính theo bản đã xếp */
export const capOf = (lay: Layout, code: string, cal: Cal, items: { track_code: string; week_to: number }[]) => laneCap(lay, code, cal, laneBase(lay, code, cal, items))
/** Số tiết mặc định của tuần w (chưa tính giảm tiết): 0 nếu không tới lượt */
export const defAt = (lay: Layout, code: string, cal: Cal, base: number, w: number) => { const c = laneOf(lay, code); return c.alt && !onTurn(cal, base, w) ? 0 : c.ppw }
/** Tổng tiết bỏ luôn của một chủ đề (giảm tiết tuần có ngày nghỉ, chọn "Bỏ luôn") */
export const dropOf = (lay: Layout, key: string) => Object.values(lay.drop ?? {}).reduce((a, m) => a + (m[key] ?? 0), 0)
/** Tổng tiết/tuần: cộng tiết/tuần của các loại có chủ đề */
export const laneTotal = (lay: Layout, codes: string[]) => codes.reduce((a, c) => a + laneOf(lay, c).ppw, 0)
const ord = (tracks: StemTrack[], c: string) => { const k = tracks.findIndex(t => t.code === c); return k < 0 ? 99 : k }
/** Loại c có (gián tiếp) học sau loại x không: dùng để không cho chọn vòng "A sau B, B sau A" */
const dependsOn = (lay: Layout, c: string, x: string) => { let k = c; for (let n = 0; n < 20; n++) { const a = laneOf(lay, k).after; if (!a) return false; if (a === x) return true; k = a } return false }

/** Số tuần trống trước mỗi chủ đề trong từng loại, đọc ngược từ bản đã xếp */
export function readGaps(items: PlanItem[], cal: Cal, lay: Layout): Map<string, number> {
  const m = new Map<string, number>()
  for (const c of new Set(items.map(i => i.track_code))) {
    const s = items.filter(i => i.track_code === c).sort((a, b) => a.seq - b.seq)
    gapsOf(s, { ...cal, periods_per_week: laneOf(lay, c).ppw }, capOf(lay, c, cal, items)).forEach((g, j) => m.set(itemKey(s[j]), g))
  }
  return m
}

/** Xếp tuần từ các chủ đề đã chọn: mỗi loại một hàng; gaps = tuần trống trước chủ đề (giữ khi dời ◂ ▸). */
export function arrange(sel: PkgTopic[], cal: Cal, lay: Layout, tracks: StemTrack[], gaps: Map<string, number>): PlanItem[] {
  const codes = [...new Set(sel.map(x => x.track_code))].sort((a, b) => ord(tracks, a) - ord(tracks, b))
  const done = new Map<string, number>()   // loại đã xếp → tuần cuối
  const out: (PlanItem & { lane: number })[] = []
  const left = [...codes]
  while (left.length) {
    // Loại học sau loại khác thì xếp sau loại đó (vòng lặp thì bỏ qua "sau khi xong")
    let i = left.findIndex(c => { const a = laneOf(lay, c).after; return !a || !left.includes(a) })
    if (i < 0) i = 0
    const c = left.splice(i, 1)[0]
    const cfg = laneOf(lay, c)
    const l = sel.filter(x => x.track_code === c)
    const after = cfg.after && done.has(cfg.after) ? done.get(cfg.after)! : 0
    const first = after ? teachIdx(cal, after + 1) : teachIdx(cal, cfg.start)
    const g = l.map((x, j) => j === 0 ? first : gaps.get(itemKey({ slot: x.slot, topic_id: x.topic.id })) ?? 0)
    const bare = l.map(x => ({ track_code: x.track_code, slot: x.slot, topic_id: x.topic.id, periods: Math.max(1, (x.topic.periods || 1) - dropOf(lay, itemKey({ slot: x.slot, topic_id: x.topic.id }))) }))
    const r = layoutGaps(bare, { ...cal, periods_per_week: cfg.ppw }, g, capOf(lay, c, cal, out))
    r.forEach((x, j) => out.push({ ...x, lane: j }))
    done.set(c, Math.max(0, ...r.map(x => x.week_to)))
  }
  return out.sort((a, b) => a.week_from - b.week_from || ord(tracks, a.track_code) - ord(tracks, b.track_code) || a.lane - b.lane)
    .map(({ lane: _l, ...x }, i) => ({ ...x, seq: i + 1 }))
}

/** Tiết dạy mỗi tuần của từng chủ đề trong hàng: chủ đề sau học tiếp phần tiết còn lại của tuần */
export function weekLoad(list: PlanItem[], ppw: number, rest: Set<number>, cap?: (w: number) => number) {
  const load = new Map<number, number>()
  const at = new Map<string, { w: number; n: number }[]>()
  let w = 0, used = 0
  for (const i of [...list].sort((a, b) => a.seq - b.seq)) {
    if (i.week_from > w) { w = i.week_from; used = 0 }
    let need = Math.max(1, i.periods); const parts: { w: number; n: number }[] = []
    while (need > 0) {
      const c = cap ? cap(w) : ppw
      if (rest.has(w) || used >= c) { w++; used = 0; if (w > 400) break; continue }
      const take = Math.min(need, c - used); used += take; need -= take
      load.set(w, (load.get(w) ?? 0) + take); parts.push({ w, n: take })
    }
    at.set(itemKey(i), parts)
  }
  return { load, at }
}

const chip = (code: string) => <span className="progchip" style={{ background: TRACK_COLOR[code], color: '#fff' }}>{trackLabel(code)}</span>

/** Chọn nội dung từ gói ngay trên Lịch / Danh sách (ảnh 1–3, chon-ct-tren-lich): mỗi loại trường mua trong gói là một dòng / cột, xổ ra để tick */
export type PickCtx = { topics: PkgTopic[]; modules: ProgramModule[]; chosen: Set<string>; onPick: (keys: string[], on: boolean) => void; onLay: (l: Layout) => void
  /** Thứ tự trường đã đổi (layout.order) và lưu thứ tự mới của một loại (null = về thứ tự KDI) */
  order?: Record<string, string[]>; onOrder?: (code: string, keys: string[] | null) => void
  /** Loại có tuần do KDI xếp (week_mode 'kdi', người sửa không phải KDI): không chỉnh tiết, bắt đầu, dời tuần */
  locked?: Set<string> }
const keyT = (x: PkgTopic) => itemKey({ slot: x.slot, topic_id: x.topic.id })
const perT = (x: PkgTopic) => Math.max(1, x.topic.periods || 1)
/** Nội dung của loại t trong gói theo thiết lập (182): mode 'topic' tick chủ đề, 'module' tick học phần, 'all' học đủ.
 *  byTopic: danh sách phẳng (loại không chia học phần); inMod: tick chủ đề nhóm theo học phần. Thứ tự theo layout.order nếu trường đã đổi. */
function pickOf(t: StemTrack, p: PickCtx) {
  const mode = pickModeOf(t), om = orderModeOf(t)
  const def = p.topics.filter(x => x.track_code === t.code)
  const l = byOrder(def, { mode: 'parallel', tracks: {}, order: p.order?.[t.code] ? { [t.code]: p.order[t.code] } : undefined })
  const flat = t.use_modules === false
  const byTopic = mode !== 'module' && flat
  const inMod = mode !== 'module' && !flat
  const slots = [...new Set(l.map(x => x.slot))]
  const inSlot = (sl: number) => l.filter(x => x.slot === sl)
  const sel = l.filter(x => p.chosen.has(keyT(x)))
  const nSlot = slots.filter(sl => inSlot(sl).every(x => p.chosen.has(keyT(x)))).length
  const modName = (sl: number) => flat ? 'Cả khối' : `HP${sl} ${p.modules.find(m => m.id === inSlot(sl)[0]?.topic.module_id)?.name ?? ''}`.trim()
  const byT = mode !== 'module'
  // Số chủ đề tối thiểu: mỗi học phần đã chọn (min_per_module) và cả năm (min_total)
  const minMod = mode === 'topic' && !flat ? t.min_per_module ?? 0 : 0
  const lowSlot = (sl: number) => { const n = inSlot(sl).filter(x => p.chosen.has(keyT(x))).length; return minMod > 0 && n > 0 && n < Math.min(minMod, inSlot(sl).length) }
  const moved = l.filter((x, i) => def[i] !== x).length
  return { l, mode, all: mode === 'all', byTopic, inMod, slots, inSlot, sel, modName, unit: byT ? 'chủ đề' : 'học phần', minMod, lowSlot,
    minTotal: mode === 'all' ? 0 : t.min_total ?? 0, canOrder: om !== 'fixed' && !!p.onOrder, freeMod: om === 'free' && !flat, moved,
    count: byT ? `${sel.length}/${l.length}` : `${nSlot}/${slots.length}`, periods: sel.reduce((a, x) => a + perT(x), 0) }
}
/** Kéo ⠿ đổi thứ tự: chủ đề kéo trong cùng học phần (loại không chia học phần: cả danh sách); order 'free' kéo được cả học phần */
function useReorder(t: StemTrack, p: PickCtx, k: ReturnType<typeof pickOf>) {
  const [drag, setDrag] = useState<{ key: string; mod: boolean } | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const keys = k.l.map(keyT)
  const slotOf = (key: string) => k.l.find(x => keyT(x) === key)?.slot
  const save = (next: string[]) => { const def = p.topics.filter(x => x.track_code === t.code).map(keyT)
    p.onOrder?.(t.code, next.every((x, i) => x === def[i]) ? null : next) }
  const drop = (target: string, mod: boolean) => {
    const d = drag; setDrag(null); setOver(null); if (!d || d.key === target) return
    if (d.mod) { // kéo cả học phần: target là học phần
      const a = +d.key.slice(1), b = mod ? +target.slice(1) : slotOf(target)!
      if (a === b) return
      const block = keys.filter(x => slotOf(x) === a), rest = keys.filter(x => slotOf(x) !== a)
      const at = rest.findIndex(x => slotOf(x) === b); const after = k.slots.indexOf(a) < k.slots.indexOf(b)
      const pos = after ? rest.length - [...rest].reverse().findIndex(x => slotOf(x) === b) : at
      return save([...rest.slice(0, pos), ...block, ...rest.slice(pos)])
    }
    if (mod || (!k.byTopic && slotOf(d.key) !== slotOf(target))) return
    const from = keys.indexOf(d.key), to = keys.indexOf(target)
    const next = keys.filter(x => x !== d.key); next.splice(to > from ? next.indexOf(target) + 1 : next.indexOf(target), 0, d.key)
    save(next)
  }
  /** Thuộc tính cho một dòng: key chủ đề, hoặc 'h'+slot cho dòng học phần */
  const row = (key: string, mod = false) => {
    if (!k.canOrder || (mod && !k.freeMod)) return { handle: null, props: {} }
    const ok = (d: typeof drag) => !!d && (d.mod ? true : !mod && (k.byTopic || slotOf(d.key) === slotOf(key)))
    return { handle: <span className="pp-hdl" title={mod ? 'Kéo để đổi thứ tự học phần' : 'Kéo để đổi thứ tự'} aria-hidden>⠿</span>,
      props: { draggable: true, 'data-over': over === key && ok(drag) ? '1' : undefined, 'data-drag': drag?.key === key ? '1' : undefined,
        onDragStart: (e: React.DragEvent) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', key); setDrag({ key, mod }) },
        onDragOver: (e: React.DragEvent) => { if (ok(drag)) { e.preventDefault(); if (over !== key) setOver(key) } },
        onDragEnd: () => { setDrag(null); setOver(null) },
        onDrop: (e: React.DragEvent) => { e.preventDefault(); drop(key, mod) } } }
  }
  const def = p.topics.filter(x => x.track_code === t.code).map(keyT)
  const from = (key: string) => { const i = def.indexOf(key), j = keys.indexOf(key); return i !== j && i >= 0 ? i + 1 : 0 }
  return { row, from, reset: () => p.onOrder?.(t.code, null) }
}
const tick = (p: PickCtx, on: boolean, some: boolean, keys: string[], label: string) =>
  <input type="checkbox" aria-label={label} checked={on} ref={el => { if (el) el.indeterminate = !on && some }} onChange={e => p.onPick(keys, e.target.checked)} onClick={e => e.stopPropagation()} />
/** Tóm tắt một loại: "7/8 chủ đề · 2 tiết · cách tuần · 14 tiết" */
const laneSum = (t: StemTrack, p: PickCtx | undefined, cfg: LaneCfg, periods: number) => {
  const k = p && pickOf(t, p)
  return [k && `${k.count} ${k.unit}`, `${cfg.ppw} tiết${cfg.alt ? ' · cách tuần' : '/tuần'}`, `${k ? k.periods : periods} tiết`].filter(Boolean).join(' · ')
}

/** Tiết · Lặp · Bắt đầu của một loại (chỉ khi đang sửa) */
function LaneCtl({ t, lay, cal, codes, onLay }: { t: StemTrack; lay: Layout; cal: Cal; codes: string[]; onLay: (l: Layout) => void }) {
  const cfg = laneOf(lay, t.code)
  const set = (v: Partial<LaneCfg>) => onLay({ ...lay, tracks: { ...lay.tracks, [t.code]: { ...cfg, ...v } } })
  const others = codes.filter(c => c !== t.code && !dependsOn(lay, c, t.code))
  return <div className="pp-lctl" onClick={e => e.stopPropagation()}>
    <label><select value={cfg.ppw} aria-label={'Số tiết ' + t.name} onChange={e => set({ ppw: +e.target.value })}>{[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}</select> tiết</label>
    <label>Lặp <select className={cfg.alt ? 'alt' : ''} value={cfg.alt ? '2' : '1'} aria-label={'Lặp ' + t.name} onChange={e => set({ alt: e.target.value === '2' })}>
      <option value="1">Mỗi tuần</option><option value="2">Cách tuần</option></select></label>
    <label>Bắt đầu <select value={cfg.after ? 'a:' + cfg.after : String(cfg.start)} aria-label={'Bắt đầu ' + t.name}
      onChange={e => { const v = e.target.value; set(v.startsWith('a:') ? { after: v.slice(2) } : { after: '', start: +v }) }}>
      {teachWeeks(cal).map(w => <option key={w} value={w}>{w <= cal.weeks_hk1 ? 'HK1' : 'HK2'} · Tuần {w}</option>)}
      {others.length > 0 && <optgroup label="Học nối tiếp">{others.map(o => <option key={o} value={'a:' + o}>Sau khi xong {trackLabel(o)}</option>)}</optgroup>}
    </select></label>
  </div>
}

/** Danh sách tick của một loại (bảng xổ ở tiêu đề cột Danh sách). Học đủ: không bỏ tick được. Đổi thứ tự: kéo ⠿. */
function TrackPickList({ t, p, edit, wk }: { t: StemTrack; p: PickCtx; edit: boolean; wk: (keys: string[]) => string }) {
  const [exp, setExp] = useState<Set<number>>(new Set())
  const k = pickOf(t, p)
  const ro = useReorder(t, p, k)
  const can = edit && !k.all
  const tk = (on: boolean, some: boolean, keys: string[], label: string) => edit && (k.all ? <input type="checkbox" checked disabled aria-label={label} title="Học đủ: không bỏ được" /> : tick(p, on, some, keys, label))
  const row = (key: string, cb: React.ReactNode, name: React.ReactNode, n: string, cls = '', tg?: React.ReactNode, mod = false) => {
    const r = edit ? ro.row(key, mod) : { handle: null, props: {} }
    return <div key={key} className={'pp-pk-r ' + cls} {...r.props}>{r.handle}{cb}{tg}<span className="nm">{name}</span><span className="n">{n}</span></div> }
  const w = (keys: string[]) => { const s = wk(keys); return s ? ' · ' + s : '' }
  const mv = (key: string) => { const f = edit && ro.from(key); return f ? <span className="pp-mv" title={`Thứ tự KDI: #${f}`}> · từ #{f}</span> : null }
  const topicRow = (x: PkgTopic, cls = '') => row(keyT(x), tk(p.chosen.has(keyT(x)), false, [keyT(x)], x.topic.title),
    <>{k.byTopic ? `${x.topic.seq}. ` : ''}{x.topic.title}{mv(keyT(x))}</>, `${perT(x)} tiết${w([keyT(x)])}`, (p.chosen.has(keyT(x)) ? '' : 'off ') + cls)
  return <>
    {edit && k.canOrder && k.moved > 0 && <div className="pp-pk-ord"><span>Đã đổi thứ tự {k.moved} chủ đề</span><button type="button" onClick={ro.reset}>Về thứ tự KDI</button></div>}
    {edit && <div className="pp-pk-r all">{tk(k.sel.length === k.l.length && k.l.length > 0, k.sel.length > 0, k.l.map(keyT), 'Chọn tất cả ' + t.name)}<span className="nm">{k.all ? 'Học đủ các chủ đề' : 'Chọn tất cả'}</span><span className="n">{k.count} · {k.periods} tiết</span></div>}
    <div className="pp-pk-list">
      {k.byTopic ? k.l.map(x => topicRow(x))
      : k.slots.map(sl => { const ls = k.inSlot(sl); const n = ls.filter(x => p.chosen.has(keyT(x))).length
        // Chọn chủ đề trong học phần: luôn mở; chọn cả học phần: bấm ▸ xem chủ đề
        const ex = k.inMod || exp.has(sl), low = k.lowSlot(sl)
        return <Fragment key={sl}>
          {row('h' + sl, tk(n === ls.length, n > 0, ls.map(keyT), k.modName(sl)),
            <>{k.modName(sl)} <span className={'sub' + (low ? ' pp-low' : '')}>· {k.inMod ? `${n}/${ls.length}` : ls.length} chủ đề{low ? ` (tối thiểu ${k.minMod})` : ''}</span></>,
            `${ls.reduce((a, x) => a + perT(x), 0)} tiết${w(ls.map(keyT))}`, (n ? '' : 'off ') + 'hp',
            k.inMod ? undefined : <button type="button" className="pp-tg" aria-expanded={ex} aria-label={ex ? 'Thu gọn' : 'Xem chủ đề'} onClick={() => { const s = new Set(exp); ex ? s.delete(sl) : s.add(sl); setExp(s) }}>{ex ? '▾' : '▸'}</button>, true)}
          {ex && ls.map(x => k.inMod ? topicRow(x, 'i2') : row(keyT(x), null, <>{x.topic.title}{mv(keyT(x))}</>, `${perT(x)} tiết`, 'i2'))}
        </Fragment> })}
    </div>
    {can && (k.minMod > 0 || k.minTotal > 0) && <div className="pp-pk-min sub">{[k.minMod ? `Mỗi học phần đã chọn: tối thiểu ${k.minMod} chủ đề` : '', k.minTotal ? `Cả năm: tối thiểu ${k.minTotal} chủ đề` : ''].filter(Boolean).join(' · ')}</div>}
  </>
}

/** Khung nổi gắn với phần tử neo (nút KDI / ô tuần): tính lại vị trí mỗi khi cuộn hoặc đổi cỡ cửa sổ, neo bị cuộn khuất thì đóng.
 *  below: ngay dưới neo (thiếu chỗ thì mở lên trên), danh sách bên trong cuộn cho vừa màn hình. side: bên phải neo, gần mép phải thì sang trái. */
function shown(el: HTMLElement) {
  if (!el.isConnected) return false
  const r = el.getBoundingClientRect()
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY
    if (o === 'auto' || o === 'scroll' || o === 'hidden') { const b = p.getBoundingClientRect(); if (r.bottom <= b.top + 2 || r.top >= b.bottom - 2) return false }
  }
  return r.bottom > 0 && r.top < window.innerHeight
}
function useAnchor(el: HTMLElement, place: 'below' | 'side', w: number, onClose: () => void): React.CSSProperties {
  const calc = (): React.CSSProperties => { const r = el.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight
    if (place === 'below') { const left = Math.max(8, Math.min(r.left, vw - w - 8)), down = vh - r.bottom - 12, up = r.top - 12
      return down < 260 && up > down ? { left, bottom: vh - r.top + 4, maxHeight: up } : { left, top: r.bottom + 4, maxHeight: down } }
    const left = r.right + 6 + w <= vw - 8 ? r.right + 6 : Math.max(8, r.left - 6 - w), top = Math.max(8, Math.min(r.top, vh - 260))
    return { left, top, maxHeight: vh - top - 8 } }
  const [pos, setPos] = useState(calc)
  const close = useRef(onClose); close.current = onClose
  useEffect(() => { let raf = 0
    const f = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (!shown(el)) close.current(); else setPos(calc()) }) }
    window.addEventListener('scroll', f, true); window.addEventListener('resize', f)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('scroll', f, true); window.removeEventListener('resize', f) }
  }, [el])
  return pos
}

/** Bảng xổ ở tiêu đề cột (Danh sách): tiết, lặp, bắt đầu và tick chủ đề / học phần */
function PickPop({ t, p, lay, cal, codes, edit, at, wk, onClose }: { t: StemTrack; p: PickCtx; lay: Layout; cal: Cal; codes: string[]; edit: boolean; at: HTMLElement
  wk: (keys: string[]) => string; onClose: () => void }) {
  const k = pickOf(t, p)
  const pos = useAnchor(at, 'below', 400, onClose)
  return <>
    <div className="pp-wpop-bg" onMouseDown={onClose} />
    <div className="pp-wpop pp-dd" style={pos} onKeyDown={e => { if (e.key === 'Escape') onClose() }}>
      <div className="h"><b>{chip(t.code)} {t.name} <span className="sub">· {k.all ? 'học đủ' : `chọn theo ${k.unit}`}</span></b><button type="button" className="x" aria-label="Đóng" onClick={onClose}>×</button></div>
      {edit && (p.locked?.has(t.code) ? <div className="pp-lock sub">Tuần do KDI xếp, trường không chỉnh tiết / bắt đầu.</div> : <LaneCtl t={t} lay={lay} cal={cal} codes={codes} onLay={p.onLay} />)}
      <TrackPickList t={t} p={p} edit={edit} wk={wk} />
      <div className="ft"><span className="sub pp-sp">{k.count} {k.unit} · {k.periods} tiết</span><button type="button" className="primary" onClick={onClose}>Xong</button></div>
    </div></>
}

/** def(w): số tiết mặc định của tuần w (0 = không tới lượt khi học cách tuần) */
type LaneData = { t: StemTrack; l: PlanItem[]; ppw: number; alt: boolean; cap?: (w: number) => number; def: (w: number) => number
  load: Map<number, number>; at: Map<string, { w: number; n: number }[]> }
/** Các loại hiện trên Lịch / Danh sách: loại trường mua trong gói (khi có pick) và loại đã có chủ đề */
function lanesOf(cal: Cal, lay: Layout, items: PlanItem[], tracks: StemTrack[], pick?: PickCtx): LaneData[] {
  const rest = new Set(cal.rest_weeks.map(r => r.week))
  return tracks.filter(t => items.some(i => i.track_code === t.code) || !!pick?.topics.some(x => x.track_code === t.code)).map(t => {
    const l = items.filter(i => i.track_code === t.code).sort((a, b) => a.seq - b.seq); const cfg = laneOf(lay, t.code)
    const base = laneBase(lay, t.code, cal, items); const cap = laneCap(lay, t.code, cal, base)
    return { t, l, ppw: cfg.ppw, alt: !!cfg.alt, cap, def: (w: number) => cfg.alt && !onTurn(cal, base, w) ? 0 : cfg.ppw, ...weekLoad(l, cfg.ppw, rest, cap) } })
}
/** Tuần học của các chủ đề (theo key): "T3" / "T3–5" */
const wkOf = (lanes: LaneData[]) => (keys: string[]) => { const ws = lanes.flatMap(L => L.l.filter(i => keys.includes(itemKey(i))).flatMap(i => (L.at.get(itemKey(i)) ?? []).map(p => p.w)))
  if (!ws.length) return ''; const a = Math.min(...ws), b = Math.max(...ws); return a === b ? `T${a}` : `T${a}–${b}` }
/** Bài của một loại trong tuần w: tên, phần thứ mấy / mấy tuần, số tiết tuần đó */
const inWeek = (L: LaneData, w: number) => L.l.flatMap(i => { const ps = L.at.get(itemKey(i)) ?? []; const k = ps.findIndex(p => p.w === w)
  return k < 0 ? [] : [{ i, part: k + 1, parts: ps.length, n: ps[k].n }] })
const fmtD = (d: Date) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`
const THU = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
/** Ngày nghỉ gọn: 01/01 · 01–02/09 · 30/04–01/05; không liền nhau thì nối bằng ", " */
function fmtDays(ds: Date[]) {
  const runs: Date[][] = []
  ds.forEach(d => { const r = runs[runs.length - 1]; if (r && d.getTime() - r[r.length - 1].getTime() <= 864e5 * 1.5) r.push(d); else runs.push([d]) })
  return runs.map(r => { const a = r[0], b = r[r.length - 1]
    if (r.length === 1) return fmtD(a)
    return a.getMonth() === b.getMonth() ? `${String(a.getDate()).padStart(2, '0')}–${fmtD(b)}` : `${fmtD(a)}–${fmtD(b)}` }).join(', ')
}

/** Dời khối: các bài có phần nằm trong tuần a–b của loại code dời d tuần (tuần lịch) */
export type BlockMove = (code: string, a: number, b: number, d: number) => void
type Sel = { code: string; a: number; b: number }
/** Bôi đen các ô liền nhau trong một hàng / cột rồi kéo cả khối (ảnh v35). Chỉ khi đang sửa. */
function useBlock(edit: boolean, rest: Map<number, string>, onBlock: BlockMove) {
  const [sel, setSel] = useState<Sel | null>(null)
  const [hov, setHov] = useState<number | null>(null)
  const st = useRef<{ mode: 'sel' | 'drag' | null; anchor: number; from: number }>({ mode: null, anchor: 0, from: 0 })
  const cur = useRef({ sel, hov }); cur.current = { sel, hov }
  useEffect(() => {
    const up = () => {
      const { mode, from } = st.current; const { sel: s, hov: h } = cur.current
      st.current.mode = null
      if (mode === 'drag' && s && h != null && h !== from) {
        const d = h - from
        if (!rest.has(s.a + d)) onBlock(s.code, s.a, s.b, d)
        setSel(null)
      }
      setHov(null)
    }
    window.addEventListener('mouseup', up); return () => window.removeEventListener('mouseup', up)
  }, [rest, onBlock])
  useEffect(() => { if (!edit) setSel(null) }, [edit])
  const d = st.current.mode === 'drag' && sel && hov != null ? hov - st.current.from : 0
  return {
    sel, d, dragging: st.current.mode === 'drag',
    picked: (code: string, w: number) => !!sel && sel.code === code && w >= sel.a && w <= sel.b,
    ghost: (code: string, w: number) => d !== 0 && !!sel && sel.code === code && w >= sel.a + d && w <= sel.b + d,
    bad: d !== 0 && !!sel && rest.has(sel.a + d),
    label: sel && d ? `tuần ${sel.a + d}${sel.b > sel.a ? '–' + (sel.b + d) : ''} (dời ${Math.abs(d)} tuần ${d > 0 ? 'sau' : 'trước'})` : '',
    down: (code: string, w: number, has: boolean) => (e: React.MouseEvent) => {
      if (!edit || e.button !== 0) return
      e.preventDefault()
      if (sel && sel.code === code && w >= sel.a && w <= sel.b) { st.current = { mode: 'drag', anchor: w, from: w }; setHov(w); return }
      if (!has) { setSel(null); return }
      st.current = { mode: 'sel', anchor: w, from: w }; setSel({ code, a: w, b: w })
    },
    enter: (code: string, w: number) => () => {
      const m = st.current.mode
      if (m === 'sel' && sel?.code === code) setSel({ code, a: Math.min(st.current.anchor, w), b: Math.max(st.current.anchor, w) })
      if (m === 'drag' && sel?.code === code) setHov(w)
    },
    clear: () => setSel(null),
  }
}

/** Chỉnh tiết riêng một tuần: caps theo mã loại (null = đặt lại mặc định), note = lý do, drop = bỏ luôn tiết thiếu (không dồn sang tuần sau) */
export type WeekEdit = (w: number, caps: Record<string, number> | null, note: string, drop?: boolean) => void
type Offs = Record<number, { days: number; label: string; dates?: Date[] }>
const offText = (o?: Offs[number]) => o ? `Nghỉ ${o.label}${o.dates ? ' ' + fmtDays(o.dates) : ''}` : ''

/** Bảng chỉnh tiết của một tuần (tuần có ngày nghỉ), dùng chung cho Lịch và Danh sách (ảnh 9–11) */
function WeekPop({ w, lanes, lay, range, off, at, locked, onWeek, onClose }: { w: number; lanes: LaneData[]; lay: Layout; range: string; off?: Offs[number]
  at: HTMLElement; locked?: Set<string>; onWeek: WeekEdit; onClose: () => void }) {
  const capW = (L: LaneData) => L.cap ? L.cap(w) : L.ppw
  const [caps, setCaps] = useState<Record<string, number>>(() => Object.fromEntries(lanes.map(L => [L.t.code, capW(L)])))
  const [note, setNote] = useState(lay.wkNote?.[w] ?? offText(off))
  const [drop, setDrop] = useState(!!lay.drop?.[w])
  // Chỉ các loại đang học quanh tuần w (từ tuần đầu tới tuần cuối có tiết, hoặc đã giảm tiết tuần này)
  const act = lanes.filter(L => { const ks = [...L.load.keys()]; return (ks.length > 0 && w >= Math.min(...ks) && w <= Math.max(...ks) + 1) || capW(L) < L.def(w) })
  const shown = act.length ? act : lanes
  const cut = shown.some(L => (caps[L.t.code] ?? L.def(w)) < L.def(w))
  const pos = useAnchor(at, 'side', 380, onClose)
  return <>
    <div className="pp-wpop-bg" onMouseDown={onClose} />
    <div className="pp-wpop pp-wk-pop" style={pos} onKeyDown={e => { if (e.key === 'Escape') onClose() }}>
      <div className="h"><b>Tuần {w}{range ? ` · ${range}` : ''}</b><button type="button" className="x" aria-label="Đóng" onClick={onClose}>×</button></div>
      {off && <div className="pp-wpop-off">● {offText(off)} · nghỉ {off.days}/5 ngày học</div>}
      {shown.map(L => { const d = L.def(w), v = caps[L.t.code] ?? d
        return <div key={L.t.code} className="r"><span className="nm">{chip(L.t.code)} {L.t.name}</span>
          {locked?.has(L.t.code) ? <span className="def">{d === 0 ? 'không tới lượt' : `${v} tiết`} · KDI xếp</span> : d === 0 ? <span className="def">không tới lượt (cách tuần)</span> : <><span className="def">mặc định {d}</span>
          <span className={'pp-stp' + (v !== d ? ' ch' : '')}>
            <button type="button" aria-label="Bớt 1 tiết" disabled={v <= 0} onClick={() => setCaps({ ...caps, [L.t.code]: v - 1 })}>−</button><b>{v}</b>
            <button type="button" aria-label="Thêm 1 tiết" disabled={v >= d} onClick={() => setCaps({ ...caps, [L.t.code]: v + 1 })}>+</button></span></>}</div> })}
      <label className="lb">Lý do<input value={note} placeholder="VD: Nghỉ 20/11" onChange={e => setNote(e.target.value)} autoFocus /></label>
      {cut && <div className="pp-wpop-rad">
        <label><input type="radio" name="pp-drop" checked={!drop} onChange={() => setDrop(false)} /><span><b>Dồn tiết thiếu sang tuần sau</b><small>Chủ đề đang học học tiếp ở tuần sau, các chủ đề sau lùi lại.</small></span></label>
        <label><input type="radio" name="pp-drop" checked={drop} onChange={() => setDrop(true)} /><span><b>Bỏ luôn tiết thiếu</b><small>Chủ đề của tuần này học ít tiết hơn, lịch các chủ đề sau giữ nguyên.</small></span></label>
      </div>}
      <div className="ft"><button type="button" onClick={() => { onWeek(w, null, ''); onClose() }}>Đặt lại mặc định</button><span className="pp-sp" />
        <button type="button" className="primary" onClick={() => { onWeek(w, caps, note.trim(), drop); onClose() }}>Áp dụng</button></div>
    </div></>
}

type Dnd = { handle: React.ReactNode; props: Record<string, unknown> }
type SubRow = (L: LaneData, key: string, cb: React.ReactNode, name: string, per: number, keys: string[], on: boolean, cls?: string, tg?: React.ReactNode, dnd?: Dnd) => React.ReactNode
/** Lịch: các dòng chủ đề / học phần của một loại khi xổ ra (tick theo thiết lập, kéo ⠿ đổi thứ tự) */
function StripPick({ L, p, edit, sub, openSl, tog }: { L: LaneData; p: PickCtx; edit: boolean; sub: SubRow; openSl: Set<string>; tog: (k: string) => void }) {
  const k = pickOf(L.t, p)
  const ro = useReorder(L.t, p, k)
  const tk = (on: boolean, some: boolean, keys: string[], label: string) => edit && (k.all ? <input type="checkbox" checked disabled aria-label={label} title="Học đủ: không bỏ được" /> : tick(p, on, some, keys, label))
  const dnd = (key: string, mod = false) => edit ? ro.row(key, mod) : undefined
  const tRow = (x: PkgTopic, cls = '') => sub(L, keyT(x), tk(p.chosen.has(keyT(x)), false, [keyT(x)], x.topic.title), (k.byTopic ? `${x.topic.seq}. ` : '') + x.topic.title + (edit && ro.from(keyT(x)) ? ` · từ #${ro.from(keyT(x))}` : ''),
    perT(x), [keyT(x)], p.chosen.has(keyT(x)), cls, undefined, dnd(keyT(x)))
  return <>
    {edit && k.canOrder && k.moved > 0 && <div className="pp-ys-r srow"><div className="pp-ys-lab pp-pk-ord"><span>Đã đổi thứ tự {k.moved} chủ đề</span><button type="button" onClick={ro.reset}>Về thứ tự KDI</button></div><div /></div>}
    {k.byTopic ? k.l.map(x => tRow(x))
    : k.slots.map(sl => { const ls = k.inSlot(sl), keys = ls.map(keyT), c = ls.filter(x => p.chosen.has(keyT(x))).length, ok = L.t.code + sl, ex = k.inMod || openSl.has(ok), low = k.lowSlot(sl)
      return <Fragment key={sl}>
        {sub(L, 'h' + sl, tk(c === ls.length, c > 0, keys, k.modName(sl)), `${k.modName(sl)} · ${k.inMod ? `${c}/${ls.length}` : ls.length} chủ đề${low ? ` (tối thiểu ${k.minMod})` : ''}`, ls.reduce((a, x) => a + perT(x), 0), keys, c > 0, 'hp ' + (low ? 'low ' : '') + (ex ? 'nobar' : ''),
          k.inMod ? undefined : <button type="button" className="pp-tg" aria-expanded={ex} aria-label={ex ? 'Thu gọn' : 'Xem chủ đề'} onClick={() => tog(ok)}>{ex ? '▾' : '▸'}</button>, dnd('h' + sl, true))}
        {ex && ls.map(x => k.inMod ? tRow(x, 'i2') : sub(L, keyT(x), null, x.topic.title, perT(x), [keyT(x)], p.chosen.has(keyT(x)), 'i2'))}
      </Fragment> })}
  </>
}

/** Danh sách: mỗi tuần một dòng, mỗi loại chương trình một cột (ảnh y8, y10). Chủ đề học nhiều tuần gộp thành một ô.
 *  Đang sửa: bấm ô Tuần để chỉnh số tiết của tuần đó (tuần có ngày nghỉ), bôi đen / kéo ô để dời tuần. */
export function LaneList({ cal, lay, items, tracks, title, q, edit, start, offs, onBlock, onWeek, pick }: {
  cal: Cal; lay: Layout; items: PlanItem[]; tracks: StemTrack[]; title: (i: PlanItem) => string; q: string; edit: boolean
  start?: Date | null; offs?: Offs; onBlock: BlockMove; onWeek?: WeekEdit; pick?: PickCtx
}) {
  const W = cal.weeks_hk1 + cal.weeks_hk2
  const rest = new Map(cal.rest_weeks.map(r => [r.week, r.label]))
  const lanes = lanesOf(cal, lay, items, tracks, pick)
  const [dd, setDd] = useState<{ code: string; at: HTMLElement } | null>(null)
  const last = Math.max(W, ...items.map(i => i.week_to))
  const bk = useBlock(edit, rest, onBlock)
  // Bảng vừa một màn hình: khi cuộn tới thanh công cụ của bảng thì đáy bảng chạm đáy màn hình
  const box = useRef<HTMLDivElement>(null)
  const rs = useColResize('ppct-list', true)   // kéo mép tiêu đề đổi độ rộng cột (chốt 14/12), bấm đúp mép để về mặc định
  const [boxH, setBoxH] = useState<number>()
  // Bảng vừa khít màn hình (chốt 24/12): cao bằng phần còn lại từ đầu bảng tới đáy cửa sổ, trừ phần nằm dưới bảng (lề khung),
  // nên cả trang không phải cuộn, đầu trang không che tiêu đề cột; cuộn trong bảng. Đo lại khi đổi cỡ cửa sổ / nội dung phía trên đổi.
  useLayoutEffect(() => {
    let raf = 0
    const f = () => { const el = box.current; if (!el) return
      const top = el.getBoundingClientRect().top + window.scrollY
      // Phần nằm dưới bảng: lề dưới, viền, padding của các khung bọc ngoài + các khối đứng sau (không tính chiều cao cột phải)
      let below = 0
      for (let n: HTMLElement | null = el.closest('.pp-body'); n && n !== document.body; n = n.parentElement) {
        below += parseFloat(getComputedStyle(n).marginBottom) || 0
        for (let x = n.nextElementSibling; x; x = x.nextElementSibling) below += (x as HTMLElement).offsetHeight
        const p = n.parentElement; if (p) { const cs = getComputedStyle(p); below += (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderBottomWidth) || 0) } }
      const h = Math.max(320, Math.floor(window.innerHeight - top - below))
      setBoxH(o => o === h ? o : h)
      // Cột phải cạnh bảng cao bằng bảng, cuộn riêng: thẻ Phân bổ, Ghi chú, Lịch sử luôn thấy cạnh bảng
      ;(el.closest('.pp-body') as HTMLElement | null)?.style.setProperty('--pp-boxh', h + 'px') }
    const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(f) }
    f(); window.addEventListener('resize', later)
    const pp = box.current?.closest('.pp'), ro = new ResizeObserver(later)
    pp?.querySelectorAll(':scope>*:not(.pp-body)').forEach(x => ro.observe(x))
    return () => { window.removeEventListener('resize', later); ro.disconnect(); cancelAnimationFrame(raf) }
  }, [])
  const [pop, setPop] = useState<{ w: number; at: HTMLElement } | null>(null)
  const day = (w: number, plus = 0) => start ? fmtD(new Date(start.getTime() + ((w - 1) * 7 + plus) * 864e5)) : ''
  const sumIn = (L: LaneData, a: number, b: number) => [...L.load].filter(([w]) => w >= a && w <= b).reduce((s, [, n]) => s + n, 0)
  const capW = (L: LaneData, w: number) => L.cap ? L.cap(w) : L.ppw
  const cut = (L: LaneData, w: number) => capW(L, w) < L.def(w)
  const inSpan = (L: LaneData, w: number) => { const ks = [...L.load.keys()]; return ks.length > 0 && w >= Math.min(...ks) && w <= Math.max(...ks) }
  const note = (w: number) => lay.wkNote?.[w] ?? ''
  const tint = (code: string) => ({ background: `color-mix(in srgb, ${TRACK_COLOR[code]} 9%, #fff)`, boxShadow: `inset 3px 0 0 ${TRACK_COLOR[code]}` })
  // Ô gộp: tuần liền nhau cùng một chủ đề (không qua tuần nghỉ, không qua đầu HK2, không khi đang sửa / tìm)
  const runs = lanes.map(L => {
    const m = new Map<number, number>()   // tuần bắt đầu ô → số dòng; tuần nằm trong ô gộp → 0
    if (edit || q) return m
    let w = 1
    while (w <= last) {
      const c = inWeek(L, w)
      if (rest.has(w) || c.length !== 1 || cut(L, w)) { w++; continue }
      const k = itemKey(c[0].i); let e = w
      while (e + 1 <= last && e + 1 !== cal.weeks_hk1 + 1 && !rest.has(e + 1) && !cut(L, e + 1)) {
        const n = inWeek(L, e + 1); if (n.length !== 1 || itemKey(n[0].i) !== k) break; e++ }
      if (e > w) { m.set(w, e - w + 1); for (let x = w + 1; x <= e; x++) m.set(x, 0) }
      w = e + 1
    }
    return m
  })
  const hk = (n: 1 | 2) => { const a = n === 2 ? cal.weeks_hk1 + 1 : 1, b = n === 1 ? cal.weeks_hk1 : last
    return <tr key={'h' + n} className="pp-hk"><td title={'Học kỳ ' + n}><b>HK{n}</b> <span className="sub">T{n === 1 ? `1–${cal.weeks_hk1}` : `${cal.weeks_hk1 + 1}–${W}`}</span></td>
      {lanes.map(L => <td key={L.t.code}>{sumIn(L, a, b)} tiết</td>)}<td className="n">{lanes.reduce((s, L) => s + sumIn(L, a, b), 0)}</td></tr> }
  const tot = (n: 0 | 1 | 2) => { const a = n === 2 ? cal.weeks_hk1 + 1 : 1, b = n === 1 ? cal.weeks_hk1 : last
    return <tr key={'t' + n} className={'pp-wt-tot' + (n === 0 ? ' yr' : '')}><td>{n ? `Tổng HK${n}` : 'Cả năm'}</td>{lanes.map(L => <td key={L.t.code}>{sumIn(L, a, b)} tiết</td>)}<td className="n">{lanes.reduce((s, L) => s + sumIn(L, a, b), 0)}</td></tr> }
  const openPop = (w: number) => (e: React.MouseEvent) => {
    if (!edit || !onWeek) return
    setPop({ w, at: e.currentTarget as HTMLElement })
  }
  // Tên chủ đề đang kéo, hiện trên nhãn thả
  const selName = (L: LaneData) => { const s = bk.sel; if (!s) return ''
    const ns = [...new Set(Array.from({ length: s.b - s.a + 1 }, (_, k) => inWeek(L, s.a + k).map(x => title(x.i))).flat())]
    return ns.length ? `${ns[0]}${ns.length > 1 ? ` +${ns.length - 1}` : ''} → ` : '' }
  // Cột Tiết (chốt 24/12): tuần có số tiết thường gặp nhất chữ xám, tuần nhiều tiết hơn in đậm
  const base = (() => { const f = new Map<number, number>()
    for (let w = 1; w <= last; w++) { const n = lanes.reduce((a, L) => a + (L.load.get(w) ?? 0), 0); if (n) f.set(n, (f.get(n) ?? 0) + 1) }
    return [...f].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0 })()
  const rows: React.ReactNode[] = [hk(1)]
  for (let w = 1; w <= last; w++) {
    if (w === cal.weeks_hk1 + 1 && cal.weeks_hk2 > 0) rows.push(hk(2))
    const cells = lanes.map(L => inWeek(L, w))
    if (q && !cells.some(c => c.some(x => title(x.i).toLowerCase().includes(q)))) continue
    const anyCut = lanes.some(L => cut(L, w))
    const off = offs?.[w]
    // Cột Tuần gọn (chốt 14/12): một dòng "T1 31/08" + nhãn cam "nghỉ 01–02/09" (rê chuột xem tên ngày lễ)
    const wl = <td className={'pp-wk' + (edit && onWeek && !rest.has(w) ? ' ed' : '') + (!rest.has(w) && (off || anyCut) ? ' off' : '')} onClick={rest.has(w) ? undefined : openPop(w)} title={edit && onWeek && !rest.has(w) ? 'Bấm để chỉnh số tiết của tuần này' : undefined}>
      <b title={'Tuần ' + w}>T{w}</b> <span className="sub">{day(w)}</span>{anyCut ? <span className="pp-wkn" title={note(w) || 'Chưa ghi lý do'}>{note(w) || 'giảm tiết'}</span>
        : off && <span className="pp-wkoff" title={`${off.label}${off.dates ? ' · ' + off.dates.map(d => `${THU[d.getDay()]} ${fmtD(d)}`).join(', ') : ''} · nghỉ ${off.days}/5 ngày học${edit && onWeek ? ' · bấm để giảm tiết tuần này' : ''}`}>nghỉ {off.dates ? fmtDays(off.dates) : `${off.days} ngày`}</span>}</td>
    if (rest.has(w)) { rows.push(<tr key={'r' + w} data-wk={w} className="pp-rest">{wl}<td colSpan={lanes.length + 1}>Nghỉ · {rest.get(w)}</td></tr>); continue }
    rows.push(<tr key={'w' + w} data-wk={w} className={[w > W && 'pp-over', pop?.w === w && 'pp-wcur'].filter(Boolean).join(' ')}>{wl}
      {cells.map((c, j) => { const L = lanes[j], code = L.t.code
        const span = runs[j].get(w)
        if (span === 0) return null
        const g = bk.ghost(code, w)
        const k = cut(L, w)
        const pk = bk.picked(code, w)
        const cls = [c.length > 1 && 'two', c.length > 0 && 'pp-b', !c.length && !g && 'pp-e', span && 'pp-span', k && 'pp-cut', pk && 'pk', pk && !bk.picked(code, w - 1) && 'pt', pk && !bk.picked(code, w + 1) && 'pb', pk && bk.d !== 0 && 'src', g && (bk.bad ? 'ghbad' : 'gh'), g && !bk.ghost(code, w - 1) && 'gt', g && !bk.ghost(code, w + 1) && 'gb', edit && 'ed'].filter(Boolean).join(' ')
        const ws = (x: PlanItem) => (L.at.get(itemKey(x)) ?? []).map(p => p.w)
        if (!c.length && L.alt && L.def(w) === 0 && !g && inSpan(L, w)) return <td key={j} className="pp-noturn">không học</td>
        return <td key={j} rowSpan={span || undefined} className={cls} style={c.length ? tint(code) : undefined}
          onMouseDown={bk.down(code, w, c.length > 0)} onMouseEnter={bk.enter(code, w)}>
          {span ? (() => { const x = c[0].i, s = ws(x); return <div className="pp-wt-l" title={`${title(x)} · ${x.periods} tiết · Tuần ${s[0]}–${s[s.length - 1]}`}>
              <span className="t">{title(x)}</span><i>{x.periods} tiết · T{s[0]}–{s[s.length - 1]}</i></div> })()
            : c.map(x => <div key={itemKey(x.i)} className="pp-wt-l" title={`${title(x.i)} · ${x.i.periods} tiết`}>
              <span className="t">{title(x.i)}{x.parts > 1 && <span className="sub"> ({x.part}/{x.parts})</span>}</span>{(c.length > 1 || x.n !== L.def(w)) && <i>{x.n} tiết</i>}</div>)}
          {k && <div className="pp-cutn">{capW(L, w) ? `Tuần ${w} chỉ ${capW(L, w)} tiết` : `Tuần ${w} không học`}{note(w) ? ` · ${note(w)}` : ''}</div>}
          {pk && !bk.d && !bk.picked(code, w + 1) && <span className="pp-gl">Đang chọn tuần {bk.sel!.a}{bk.sel!.b > bk.sel!.a ? '–' + bk.sel!.b : ''} · kéo để dời</span>}
          {g && !bk.ghost(code, w + 1) && <span className="pp-gl">{selName(L)}{bk.label}</span>}</td> })}
      {(() => { const n = lanes.reduce((a, L) => a + (L.load.get(w) ?? 0), 0)
        return <td className={'n' + (anyCut ? ' cut' : '') + (n > base ? ' hi' : '')}>{n || ''}</td> })()}</tr>)
  }
  return <div ref={box} className="tablewrap pp-wtbox" style={{ maxHeight: boxH }}><table {...rs.tableProps} className={'table pp-wt' + (bk.dragging && bk.d ? ' drg' : '')}>
    <thead><tr><th className="pp-wkh">Tuần</th>{lanes.map(L => { const k = pick && pickOf(L.t, pick)
      // Tiêu đề cột (chốt 24/12): vạch màu loại CT ở trên thay chú thích màu; tên đủ, dòng phụ: mã · tiết/tuần · số đã chọn / có trong gói
      const meta = <>{trackLabel(L.t.code)} · {L.ppw} tiết{L.alt ? ' · cách tuần' : '/tuần'}</>
      return <th key={L.t.code} className="pp-lth" style={{ ['--tc' as string]: TRACK_COLOR[L.t.code] }} title={`${L.t.name} · ${L.ppw} tiết${L.alt ? ' · cách tuần' : '/tuần'}`}>{pick ? <button type="button" className={'pp-thb pp-thb2' + (dd?.code === L.t.code ? ' on' : '')}
        onClick={e => setDd(dd?.code === L.t.code ? null : { code: L.t.code, at: e.currentTarget })}>
        <span className="nm">{L.t.name}</span>
        <span className="pp-thb-s">{meta} · <b className={k!.sel.length ? "" : "none"}>{k!.count}</b> ▾</span></button>
        : <><span className="nm">{L.t.name}</span><span className="pp-thb-s">{meta}</span></>}</th> })}<th className="n pp-nh">Tiết</th></tr></thead>
    <tbody>{rows}</tbody>
    <tfoot>{tot(0)}</tfoot></table>
    {pop && onWeek && <WeekPop w={pop.w} lanes={lanes} lay={lay} range={day(pop.w) ? `${day(pop.w)}–${day(pop.w, 4)}` : ''} off={offs?.[pop.w]} at={pop.at} locked={pick?.locked} onWeek={onWeek} onClose={() => setPop(null)} />}
    {dd && pick && (() => { const t = lanes.find(L => L.t.code === dd.code)?.t; return t && <PickPop t={t} p={pick} lay={lay} cal={cal} codes={lanes.map(L => L.t.code)} edit={edit} at={dd.at} wk={wkOf(lanes)} onClose={() => setDd(null)} /> })()}
  </div>
}

/** Lịch: cả năm trên một dải tuần, mỗi loại một hàng, ô là số tiết của tuần (ảnh v33, v34b). Bấm ô xem bài; đang sửa thì kéo ô để dời.
 *  Có pick: mỗi loại trường mua trong gói là một hàng, bấm ▸ xổ ra từng chủ đề / học phần (tick để chọn, thanh tuần cho thấy học tuần nào).
 *  Đang sửa: bấm số tuần để chỉnh tiết tuần đó (tuần có ngày nghỉ). */
export function YearStrip({ cal, lay, items, tracks, title, edit, start, onBlock, pick, offs, onWeek }: {
  cal: Cal; lay: Layout; items: PlanItem[]; tracks: StemTrack[]; title: (i: PlanItem) => string; edit: boolean
  start?: Date | null; onBlock: BlockMove; pick?: PickCtx; offs?: Offs; onWeek?: WeekEdit
}) {
  const W = cal.weeks_hk1 + cal.weeks_hk2
  const rest = new Map(cal.rest_weeks.map(r => [r.week, r.label]))
  const lanes = lanesOf(cal, lay, items, tracks, pick)
  const n = Math.max(W, ...items.map(i => i.week_to))
  const ws = Array.from({ length: n }, (_, k) => k + 1)
  const [pop, setPop] = useState<{ code: string; w: number } | null>(null)
  const [wpop, setWpop] = useState<{ w: number; at: HTMLElement } | null>(null)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [openSl, setOpenSl] = useState<Set<string>>(new Set())
  const bk = useBlock(edit, rest, onBlock)
  const over = items.filter(i => i.week_to > W)
  const grid = { gridTemplateColumns: `repeat(${n}, minmax(0,1fr))` }
  const day = (w: number, plus = 0) => start ? fmtD(new Date(start.getTime() + ((w - 1) * 7 + plus) * 864e5)) : ''
  const popL = pop && lanes.find(L => L.t.code === pop.code)
  const capW = (L: LaneData, w: number) => L.cap ? L.cap(w) : L.ppw
  const cut = (L: LaneData, w: number) => !rest.has(w) && capW(L, w) < L.def(w)
  const canWeek = edit && !!onWeek
  const tog = (s: Set<string>, set: (s: Set<string>) => void, k: string) => { const x = new Set(s); x.has(k) ? x.delete(k) : x.add(k); set(x) }
  /** Thanh tuần của một nhóm chủ đề: số tiết từng tuần */
  const segs = (L: LaneData, keys: string[]) => { const m = new Map<number, number>()
    L.l.filter(i => keys.includes(itemKey(i))).forEach(i => (L.at.get(itemKey(i)) ?? []).forEach(p => m.set(p.w, (m.get(p.w) ?? 0) + p.n)))
    return <div className="pp-ys-g" style={grid}>
      {[...rest.keys()].filter(w => w <= n).map(w => <div key={'x' + w} className="pp-ys-s x" style={{ gridColumn: w }} />)}
      {[...m].map(([w, k]) => <div key={w} className={'pp-ys-s' + (cut(L, w) ? ' cut' : '')} style={{ gridColumn: w, color: TRACK_COLOR[L.t.code],
        background: `color-mix(in srgb, ${TRACK_COLOR[L.t.code]} 22%, #fff)`, boxShadow: `inset 3px 0 0 ${TRACK_COLOR[L.t.code]}` }} title={`Tuần ${w} · ${k} tiết`}>{k}</div>)}
    </div> }
  /** Số tiết thực của nhóm chủ đề (đã trừ tiết bỏ luôn); chưa chọn thì theo gói */
  const perK = (L: LaneData, keys: string[], per: number) => { const its = L.l.filter(i => keys.includes(itemKey(i))); return its.length ? its.reduce((a, i) => a + i.periods, 0) : per }
  const sub: SubRow = (L, key, cb, name, per, keys, on, cls = '', tg, dnd) =>
    <div key={key} className={'pp-ys-r srow ' + cls + (on ? '' : ' off')} {...(dnd?.props ?? {})}>
      <div className="pp-ys-lab pp-ys-sl">{dnd?.handle}{cb}{tg}<span className="nm" title={name}>{name}</span><span className="n">{perK(L, keys, per)} tiết</span></div>
      {on ? segs(L, keys) : <div />}</div>
  const expand = (L: LaneData) => pick ? <StripPick key={'x' + L.t.code} L={L} p={pick} edit={edit} sub={sub} openSl={openSl} tog={k => tog(openSl, setOpenSl, k)} /> : null
  return <div className={'pp-ys' + (pick ? ' pk' : '')} onKeyDown={e => { if (e.key === 'Escape') setPop(null) }}>
    <div className="pp-ys-r"><div className="pp-ys-lab" /><div className="pp-ys-g" style={grid}>
      <div className="pp-ys-hk h1" style={{ gridColumn: `1 / span ${cal.weeks_hk1}` }}>Học kỳ 1 · tuần 1–{cal.weeks_hk1}</div>
      {cal.weeks_hk2 > 0 && <div className="pp-ys-hk h2" style={{ gridColumn: `${cal.weeks_hk1 + 1} / span ${n - cal.weeks_hk1}` }}>Học kỳ 2 · tuần {cal.weeks_hk1 + 1}–{W}</div>}
    </div></div>
    <div className="pp-ys-body">
    {/* Tuần nghỉ: một dải liền từ hàng Tuần xuống hàng Tổng số tiết */}
    {rest.size > 0 && <div className="pp-ys-r pp-ys-ov" aria-hidden><div /><div className="pp-ys-g" style={grid}>
      {[...rest.keys()].filter(w => w <= n).map(w => <div key={w} style={{ gridColumn: w }} />)}</div></div>}
    {/* Tuần đang chỉnh: viền xanh cả cột */}
    {wpop && <div className="pp-ys-r pp-ys-ov pp-ys-cur" aria-hidden><div /><div className="pp-ys-g" style={grid}><div style={{ gridColumn: wpop.w }} /></div></div>}
    <div className="pp-ys-r"><div className="pp-ys-lab"><b>Tuần</b></div><div className="pp-ys-g" style={grid}>
      {ws.map(w => { if (rest.has(w)) return <div key={w} className="pp-ys-w x" title={rest.get(w)}>Nghỉ<br />{w}</div>
        const o = offs?.[w], anyCut = lanes.some(L => cut(L, w))
        const tip = [day(w) ? `${day(w)}–${day(w, 4)}` : '', offText(o), lay.wkNote?.[w] ?? '', canWeek ? 'Bấm để chỉnh số tiết tuần này' : ''].filter(Boolean).join(' · ')
        return <div key={w} className={'pp-ys-w' + (w > W ? ' over' : '') + (o || anyCut ? ' off' : '') + (canWeek ? ' ed' : '') + (wpop?.w === w ? ' cur' : '')} title={tip || undefined}
          role={canWeek ? 'button' : undefined} tabIndex={canWeek ? 0 : undefined}
          onClick={canWeek ? e => setWpop(wpop?.w === w ? null : { w, at: e.currentTarget }) : undefined}>{w}</div> })}</div></div>
    {lanes.map(L => { const ex = open.has(L.t.code), canEx = !!pick
      return <Fragment key={L.t.code}><div className={'pp-ys-r ln' + (ex ? ' open' : '')}>
      <div className="pp-ys-lab">
        <div className="pp-ys-ln">{canEx && <button type="button" className="pp-tg" aria-expanded={ex} aria-label={ex ? 'Thu gọn' : 'Xổ ra chọn'} onClick={() => tog(open, setOpen, L.t.code)}>{ex ? '▾' : '▸'}</button>}
          {chip(L.t.code)} <b title={L.t.name}>{L.t.name}</b>{L.alt && <span className="pp-alt">Cách tuần</span>}</div>
        {ex && edit && pick ? <>{pick.locked?.has(L.t.code) ? <div className="pp-lock sub">Tuần do KDI xếp</div> : <LaneCtl t={L.t} lay={lay} cal={cal} codes={lanes.map(x => x.t.code)} onLay={pick.onLay} />}
          {(() => { const k = pickOf(L.t, pick); return <label className="pp-ys-all">{k.all ? <input type="checkbox" checked disabled aria-label={'Học đủ ' + L.t.name} /> : tick(pick, k.sel.length === k.l.length && k.l.length > 0, k.sel.length > 0, k.l.map(keyT), 'Chọn tất cả ' + L.t.name)}
            {k.all ? 'Học đủ' : 'Chọn tất cả'} <b>{k.count}</b> <span className="sub">· {k.periods} tiết</span></label> })()}</>
          : <small>{laneSum(L.t, pick, laneOf(lay, L.t.code), L.l.reduce((a, i) => a + i.periods, 0))}</small>}
      </div>
      <div className="pp-ys-g" style={grid}>
        {ws.map(w => { const c = inWeek(L, w); const t = L.load.get(w) ?? 0
          const isPop = pop?.code === L.t.code && pop.w === w
          const g = bk.ghost(L.t.code, w)
          return <div key={w} role={t ? 'button' : undefined} tabIndex={t ? 0 : undefined}
            className={'pp-ys-c' + (rest.has(w) ? ' x' : '') + (t ? ' on' : '') + (c.length > 1 ? ' two' : '') + (t && cut(L, w) ? ' cut' : '') + (isPop ? ' sel' : '') + (bk.picked(L.t.code, w) ? ' pk' : '') + (g ? (bk.bad ? ' ghbad' : ' gh') : '') + (edit ? ' ed' : '')}
            style={t ? { background: TRACK_COLOR[L.t.code] } : undefined}
            title={t ? c.map(x => `${title(x.i)}${x.parts > 1 ? ` (${x.part}/${x.parts})` : ''} · ${x.n} tiết`).join('\n') + (cut(L, w) ? `\nGiảm còn ${capW(L, w)}/${L.def(w)} tiết${lay.wkNote?.[w] ? ' · ' + lay.wkNote[w] : ''}` : '') : undefined}
            onClick={() => !edit && t && setPop(isPop ? null : { code: L.t.code, w })}
            onKeyDown={e => { if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setPop(isPop ? null : { code: L.t.code, w }) } }}
            onMouseDown={bk.down(L.t.code, w, t > 0)} onMouseEnter={bk.enter(L.t.code, w)}>{t || ''}
            {t > 0 && cut(L, w) && <span className="pp-ys-cutb">−{L.def(w) - capW(L, w)}</span>}
            {g && !bk.ghost(L.t.code, w + 1) && <span className="pp-gl">{bk.label}</span>}</div> })}
        {popL && pop && <div className="pp-ys-pop" style={{ left: `min(calc(${(pop.w - 1) / n * 100}% - 8px), calc(100% - 320px))` }} onClick={e => e.stopPropagation()}>
          <div className="h"><b>Tuần {pop.w}{day(pop.w) ? ` · ${day(pop.w)}–${day(pop.w, 4)}` : ''}</b><button type="button" className="x" aria-label="Đóng" onClick={() => setPop(null)}>×</button></div>
          <div>{chip(popL.t.code)} {popL.load.get(pop.w) ?? 0} tiết{cut(popL, pop.w) ? ` (giảm từ ${popL.def(pop.w)}${lay.wkNote?.[pop.w] ? ' · ' + lay.wkNote[pop.w] : ''})` : ''}</div>
          {inWeek(popL, pop.w).map(x => <div key={itemKey(x.i)} className="r"><span>{title(x.i)}{x.parts > 1 ? ` (${x.part}/${x.parts})` : ''} · {x.n} tiết</span>
</div>)}
        </div>}
      </div></div>
      {ex && expand(L)}</Fragment> })}
    <div className="pp-ys-r tot"><div className="pp-ys-lab"><b>Tổng số tiết</b></div><div className="pp-ys-g" style={grid}>
      {ws.map(w => { const s = lanes.reduce((x, L) => x + (L.load.get(w) ?? 0), 0); return <span key={w}>{rest.has(w) ? '—' : s || ''}</span> })}</div></div>
    </div>
    {over.length > 0 && <p className="msg err">{over.length} chủ đề vượt quá tuần {W}: {over.map(i => title(i)).join(', ')}. Bỏ bớt chủ đề, tăng tiết/tuần hoặc bắt đầu sớm hơn.</p>}
    {wpop && onWeek && <WeekPop w={wpop.w} lanes={lanes} lay={lay} range={day(wpop.w) ? `${day(wpop.w)}–${day(wpop.w, 4)}` : ''} off={offs?.[wpop.w]} at={wpop.at} locked={pick?.locked} onWeek={onWeek} onClose={() => setWpop(null)} />}
  </div>
}

export type { ProgramTopic }
