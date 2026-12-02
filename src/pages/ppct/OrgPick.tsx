import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { trackLabel, TRACK_COLOR, type StemTrack } from '../../lib/stemTracks'
import type { ProgramModule, ProgramTopic } from '../../lib/programFrame'
import { gapsOf, layoutGaps, teachIdx, teachWeeks, type PkgTopic, type PlanItem, type RestWeek } from './lib'

// Phân phối theo trường (ảnh v26a, v31a, v33, v34): chọn nội dung từ gói ngay trên màn khối, lịch tự xếp sau khi chọn.
// • Loại chương trình cho trường chọn chủ đề (school_pick_topics): tick từng chủ đề. Loại khác: tick cả học phần (bấm ▸ xem chủ đề).
// • Mỗi loại một hàng riêng: tiết/tuần và "Bắt đầu" riêng. Bắt đầu = một tuần (học cùng lúc với loại khác)
//   hoặc "Sau khi xong KDIx" (học hết loại kia mới học loại này). Số tiết mỗi chủ đề lấy theo gói.
// • Trong một loại, chủ đề sau học tiếp phần tiết còn lại của tuần, nên một tuần có thể có 2 bài.

/** after: mã loại chương trình phải học xong trước (rỗng = bắt đầu từ tuần start). ppt giữ cho bản cũ, không dùng nữa. */
export type LaneCfg = { ppw: number; ppt: number; start: number; after?: string; wk?: Record<string, number> }
/** wkNote: lý do chỉnh tiết của tuần (tuần có ngày nghỉ); tracks[code].wk: số tiết riêng của tuần đó */
export type Layout = { mode: 'parallel' | 'serial'; tracks: Record<string, LaneCfg>; wkNote?: Record<string, string> }
type Cal = { weeks_hk1: number; weeks_hk2: number; rest_weeks: RestWeek[]; periods_per_week: number }

export const itemKey = (x: { slot: number; topic_id: string }) => x.slot + '|' + x.topic_id
export const DEF_LANE: LaneCfg = { ppw: 1, ppt: 0, start: 1 }
export const laneOf = (lay: Layout, code: string): LaneCfg => ({ ...DEF_LANE, ...(lay.tracks[code] ?? {}) })
export function readLayout(v: unknown): Layout {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Layout>
  return { mode: o.mode === 'parallel' ? 'parallel' : 'serial', tracks: o.tracks && typeof o.tracks === 'object' ? o.tracks : {},
    ...(o.wkNote && typeof o.wkNote === 'object' ? { wkNote: o.wkNote } : {}) }
}
/** Số tiết của loại code ở tuần w (đã tính chỉnh riêng từng tuần) */
export const laneCap = (lay: Layout, code: string) => { const c = laneOf(lay, code); const wk = c.wk
  return wk && Object.keys(wk).length ? (w: number) => (wk[w] ?? c.ppw) : undefined }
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
    gapsOf(s, { ...cal, periods_per_week: laneOf(lay, c).ppw }, laneCap(lay, c)).forEach((g, j) => m.set(itemKey(s[j]), g))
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
    const bare = l.map(x => ({ track_code: x.track_code, slot: x.slot, topic_id: x.topic.id, periods: Math.max(1, x.topic.periods || 1) }))
    const r = layoutGaps(bare, { ...cal, periods_per_week: cfg.ppw }, g, laneCap(lay, c))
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

/** Khung "Chọn chương trình từ gói" dạng bảng (ảnh v26a), thu gọn được */
export function PickPanel({ topics, tracks, modules, chosen, lay, cal, onPick, onLay }: {
  topics: PkgTopic[]; tracks: StemTrack[]; modules: ProgramModule[]; chosen: Set<string>; lay: Layout; cal: Cal
  onPick: (keys: string[], on: boolean) => void; onLay: (l: Layout) => void
}) {
  const [open, setOpen] = useState(true)
  const [exp, setExp] = useState<Set<string>>(new Set())
  const used = tracks.filter(t => topics.some(x => x.track_code === t.code))
  const keyT = (x: PkgTopic) => itemKey({ slot: x.slot, topic_id: x.topic.id })
  const per = (x: PkgTopic) => Math.max(1, x.topic.periods || 1)
  const weeks = teachWeeks(cal)
  const setLane = (c: string, v: Partial<LaneCfg>) => onLay({ ...lay, tracks: { ...lay.tracks, [c]: { ...laneOf(lay, c), ...v } } })
  const nSel = (l: PkgTopic[]) => l.filter(x => chosen.has(keyT(x)))
  const sum = used.map(t => { const l = topics.filter(x => x.track_code === t.code)
    if (t.school_pick_topics) return `${nSel(l).length}/${l.length} chủ đề ${trackLabel(t.code)}`
    const slots = [...new Set(l.map(x => x.slot))]
    return `${slots.filter(s => l.filter(x => x.slot === s).every(x => chosen.has(keyT(x)))).length}/${slots.length} học phần ${trackLabel(t.code)}` })
  const total = nSel(topics).reduce((a, x) => a + per(x), 0)
  const box = (on: boolean, some: boolean, keys: string[], label: string) =>
    <input type="checkbox" aria-label={label} checked={on} ref={el => { if (el) el.indeterminate = !on && some }} onChange={e => onPick(keys, e.target.checked)} />
  return <section className="pp-pk">
    <div className="pp-pk-h"><b>Chọn chương trình từ gói</b><span className="sub">{[...sum, `${total} tiết`].join(' · ')}</span>
      <span className="pp-sp" />
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? '▴ Thu gọn' : '▾ Mở rộng'}</button></div>
    {open && <div className="pp-pk-b">{used.map(t => {
      const l = topics.filter(x => x.track_code === t.code)
      const s = nSel(l)
      const cfg = laneOf(lay, t.code)
      const byTopic = !!t.school_pick_topics
      const slots = [...new Set(l.map(x => x.slot))]
      const modName = (sl: number) => modules.find(m => m.id === l.find(x => x.slot === sl)?.topic.module_id)?.name ?? ''
      const nSlot = slots.filter(sl => l.filter(x => x.slot === sl).every(x => chosen.has(keyT(x)))).length
      const others = used.filter(o => o.code !== t.code && !dependsOn(lay, o.code, t.code))
      const row = (k: string, cb: React.ReactNode, name: React.ReactNode, n: number, cls = '', tg?: React.ReactNode) =>
        <div key={k} className={'pp-pk-r ' + cls}>{cb}{tg}<span className="nm">{name}</span><span className="n">{n} tiết</span></div>
      return <fieldset key={t.code} className="pp-pk-t">
        <legend>{chip(t.code)} {t.name} <span className="sub">· chọn theo {byTopic ? 'chủ đề' : 'học phần'}</span></legend>
        <div className="pp-pk-cfg">
          <label>Tiết/tuần <select value={cfg.ppw} aria-label={'Tiết/tuần ' + t.name} onChange={e => setLane(t.code, { ppw: +e.target.value })}>{[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}</select></label>
          <label>Bắt đầu <select value={cfg.after ? 'a:' + cfg.after : String(cfg.start)} aria-label={'Bắt đầu ' + t.name}
            onChange={e => { const v = e.target.value; setLane(t.code, v.startsWith('a:') ? { after: v.slice(2) } : { after: '', start: +v }) }}>
            {weeks.map(w => <option key={w} value={w}>{w <= cal.weeks_hk1 ? 'HK1' : 'HK2'} · Tuần {w}</option>)}
            {others.length > 0 && <optgroup label="Học nối tiếp">{others.map(o => <option key={o.code} value={'a:' + o.code}>Sau khi xong {trackLabel(o.code)}</option>)}</optgroup>}
          </select></label>
        </div>
        <div className="pp-pk-r all">{box(s.length === l.length, s.length > 0, l.map(keyT), 'Chọn tất cả ' + t.name)}<span className="nm">Chọn tất cả</span>
          <span className="n">{byTopic ? `${s.length}/${l.length}` : `${nSlot}/${slots.length}`} · {s.reduce((a, x) => a + per(x), 0)} tiết</span></div>
        <div className="pp-pk-list">
          {byTopic ? l.map(x => row(keyT(x), box(chosen.has(keyT(x)), false, [keyT(x)], x.topic.title), `${x.topic.seq}. ${x.topic.title}`, per(x)))
          : slots.map(sl => { const ls = l.filter(x => x.slot === sl); const k = nSel(ls).length; const ek = t.code + sl; const ex = exp.has(ek)
            const name = t.use_modules === false ? 'Cả khối' : `HP${sl} ${modName(sl)}`
            return <Fragment key={sl}>
              {row('h' + sl, box(k === ls.length, k > 0, ls.map(keyT), name), <>{name} <span className="sub">· {ls.length} chủ đề</span></>, ls.reduce((a, x) => a + per(x), 0), '',
                <button type="button" className="pp-tg" aria-expanded={ex} aria-label={ex ? 'Thu gọn' : 'Xem chủ đề'} onClick={() => { const n = new Set(exp); ex ? n.delete(ek) : n.add(ek); setExp(n) }}>{ex ? '▾' : '▸'}</button>)}
              {ex && ls.map(x => row(keyT(x), null, x.topic.title, per(x), 'i2'))}
            </Fragment> })}
        </div>
      </fieldset> })}</div>}
  </section>
}

type LaneData = { t: StemTrack; l: PlanItem[]; ppw: number; cap?: (w: number) => number; load: Map<number, number>; at: Map<string, { w: number; n: number }[]> }
function lanesOf(cal: Cal, lay: Layout, items: PlanItem[], tracks: StemTrack[]): LaneData[] {
  const rest = new Set(cal.rest_weeks.map(r => r.week))
  return tracks.filter(t => items.some(i => i.track_code === t.code)).map(t => {
    const l = items.filter(i => i.track_code === t.code).sort((a, b) => a.seq - b.seq); const ppw = laneOf(lay, t.code).ppw
    return { t, l, ppw, cap: laneCap(lay, t.code), ...weekLoad(l, ppw, rest, laneCap(lay, t.code)) } })
}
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

/** Chỉnh tiết riêng một tuần: caps theo mã loại (null = đặt lại mặc định), note = lý do */
export type WeekEdit = (w: number, caps: Record<string, number> | null, note: string) => void

/** Danh sách: mỗi tuần một dòng, mỗi loại chương trình một cột (ảnh y8, y10). Chủ đề học nhiều tuần gộp thành một ô.
 *  Đang sửa: bấm ô Tuần để chỉnh số tiết của tuần đó (tuần có ngày nghỉ), bôi đen / kéo ô để dời tuần. */
export function LaneList({ cal, lay, items, tracks, title, q, edit, start, offs, onBlock, onWeek }: {
  cal: Cal; lay: Layout; items: PlanItem[]; tracks: StemTrack[]; title: (i: PlanItem) => string; q: string; edit: boolean
  start?: Date | null; offs?: Record<number, { days: number; label: string; dates?: Date[] }>; onBlock: BlockMove; onWeek?: WeekEdit
}) {
  const W = cal.weeks_hk1 + cal.weeks_hk2
  const rest = new Map(cal.rest_weeks.map(r => [r.week, r.label]))
  const lanes = lanesOf(cal, lay, items, tracks)
  const last = Math.max(W, ...items.map(i => i.week_to))
  const bk = useBlock(edit, rest, onBlock)
  // Bảng vừa một màn hình: khi cuộn tới thanh công cụ của bảng thì đáy bảng chạm đáy màn hình
  const box = useRef<HTMLDivElement>(null)
  const [boxH, setBoxH] = useState<number>()
  useLayoutEffect(() => {
    const f = () => { const el = box.current; if (!el) return
      const top = (document.querySelector('.top') as HTMLElement | null)?.offsetHeight ?? 0
      const bar = el.closest('.pp')?.querySelector('.pp-vbar')
      const above = bar ? el.getBoundingClientRect().top - bar.getBoundingClientRect().top : 0
      setBoxH(Math.max(320, Math.round(window.innerHeight - top - above - 16))) }
    f(); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f)
  }, [])
  const [pop, setPop] = useState<{ w: number; caps: Record<string, number>; note: string; x: number; y: number } | null>(null)
  const day = (w: number, plus = 0) => start ? fmtD(new Date(start.getTime() + ((w - 1) * 7 + plus) * 864e5)) : ''
  const sumIn = (L: LaneData, a: number, b: number) => [...L.load].filter(([w]) => w >= a && w <= b).reduce((s, [, n]) => s + n, 0)
  const capW = (L: LaneData, w: number) => L.cap ? L.cap(w) : L.ppw
  const cut = (L: LaneData, w: number) => capW(L, w) < L.ppw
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
    return <tr key={'h' + n} className="pp-hk"><td><b>Học kỳ {n}</b> <span className="sub">T{n === 1 ? `1–${cal.weeks_hk1}` : `${cal.weeks_hk1 + 1}–${W}`}</span></td>
      {lanes.map(L => <td key={L.t.code}>{sumIn(L, a, b)} tiết</td>)}<td className="n">{lanes.reduce((s, L) => s + sumIn(L, a, b), 0)}</td></tr> }
  const tot = (n: 0 | 1 | 2) => { const a = n === 2 ? cal.weeks_hk1 + 1 : 1, b = n === 1 ? cal.weeks_hk1 : last
    return <tr key={'t' + n} className={'pp-wt-tot' + (n === 0 ? ' yr' : '')}><td>{n ? `Tổng HK${n}` : 'Cả năm'}</td>{lanes.map(L => <td key={L.t.code}>{sumIn(L, a, b)} tiết</td>)}<td className="n">{lanes.reduce((s, L) => s + sumIn(L, a, b), 0)}</td></tr> }
  const openPop = (w: number) => (e: React.MouseEvent) => {
    if (!edit || !onWeek) return
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    setPop({ w, caps: Object.fromEntries(lanes.map(L => [L.t.code, capW(L, w)])), note: note(w) || (offs?.[w] ? `Nghỉ ${offs[w].label}${offs[w].dates ? ' ' + fmtDays(offs[w].dates!) : ''}` : ''), x: r.right + 4, y: Math.min(r.top, window.innerHeight - 120 - 44 * lanes.length) })
  }
  // Tên chủ đề đang kéo, hiện trên nhãn thả
  const selName = (L: LaneData) => { const s = bk.sel; if (!s) return ''
    const ns = [...new Set(Array.from({ length: s.b - s.a + 1 }, (_, k) => inWeek(L, s.a + k).map(x => title(x.i))).flat())]
    return ns.length ? `${ns[0]}${ns.length > 1 ? ` +${ns.length - 1}` : ''} → ` : '' }
  const rows: React.ReactNode[] = [hk(1)]
  for (let w = 1; w <= last; w++) {
    if (w === cal.weeks_hk1 + 1 && cal.weeks_hk2 > 0) rows.push(hk(2))
    const cells = lanes.map(L => inWeek(L, w))
    if (q && !cells.some(c => c.some(x => title(x.i).toLowerCase().includes(q)))) continue
    const anyCut = lanes.some(L => cut(L, w))
    const off = offs?.[w]
    const wl = <td className={edit && onWeek && !rest.has(w) ? 'pp-wk ed' : 'pp-wk'} onClick={rest.has(w) ? undefined : openPop(w)} title={edit && onWeek && !rest.has(w) ? 'Bấm để chỉnh số tiết của tuần này' : undefined}>
      <b>Tuần {w}</b> <span className="sub">{day(w)}</span>{anyCut ? <span className="pp-wkn" title={note(w) || 'Chưa ghi lý do'}>{note(w) || 'giảm tiết'}</span>
        : off && <span className="pp-wkoff" title={`${off.label}${off.dates ? ' · ' + off.dates.map(d => `${THU[d.getDay()]} ${fmtD(d)}`).join(', ') : ''} · nghỉ ${off.days}/5 ngày học${edit && onWeek ? ' · bấm để giảm tiết tuần này' : ''}`}>nghỉ {off.dates ? fmtDays(off.dates) : `${off.days} ngày`}</span>}</td>
    if (rest.has(w)) { rows.push(<tr key={'r' + w} data-wk={w} className="pp-rest">{wl}<td colSpan={lanes.length + 1}>Nghỉ · {rest.get(w)}</td></tr>); continue }
    rows.push(<tr key={'w' + w} data-wk={w} className={w > W ? 'pp-over' : ''}>{wl}
      {cells.map((c, j) => { const L = lanes[j], code = L.t.code
        const span = runs[j].get(w)
        if (span === 0) return null
        const g = bk.ghost(code, w)
        const k = cut(L, w)
        const pk = bk.picked(code, w)
        const cls = [c.length > 1 && 'two', c.length > 0 && 'pp-b', span && 'pp-span', k && 'pp-cut', pk && 'pk', pk && !bk.picked(code, w - 1) && 'pt', pk && !bk.picked(code, w + 1) && 'pb', pk && bk.d !== 0 && 'src', g && (bk.bad ? 'ghbad' : 'gh'), g && !bk.ghost(code, w - 1) && 'gt', g && !bk.ghost(code, w + 1) && 'gb', edit && 'ed'].filter(Boolean).join(' ')
        const ws = (x: PlanItem) => (L.at.get(itemKey(x)) ?? []).map(p => p.w)
        return <td key={j} rowSpan={span || undefined} className={cls} style={c.length ? tint(code) : undefined}
          onMouseDown={bk.down(code, w, c.length > 0)} onMouseEnter={bk.enter(code, w)}>
          {span ? (() => { const x = c[0].i, s = ws(x); return <div className="pp-wt-l" title={`${title(x)} · ${x.periods} tiết · Tuần ${s[0]}–${s[s.length - 1]}`}>
              <span className="t">{title(x)}</span><i>{x.periods} tiết · T{s[0]}–{s[s.length - 1]}</i></div> })()
            : c.map(x => <div key={itemKey(x.i)} className="pp-wt-l" title={`${title(x.i)} · ${x.i.periods} tiết`}>
              <span className="t">{title(x.i)}{x.parts > 1 && <span className="sub"> ({x.part}/{x.parts})</span>}</span>{(lanes.length > 1 || c.length > 1) && <i>{x.n} tiết</i>}</div>)}
          {k && <div className="pp-cutn">{capW(L, w) ? `Tuần ${w} chỉ ${capW(L, w)} tiết` : `Tuần ${w} không học`}{note(w) ? ` · ${note(w)}` : ''}</div>}
          {pk && !bk.d && !bk.picked(code, w + 1) && <span className="pp-gl">Đang chọn tuần {bk.sel!.a}{bk.sel!.b > bk.sel!.a ? '–' + bk.sel!.b : ''} · kéo để dời</span>}
          {g && !bk.ghost(code, w + 1) && <span className="pp-gl">{selName(L)}{bk.label}</span>}</td> })}
      <td className={'n' + (anyCut ? ' cut' : '')}>{lanes.reduce((a, L) => a + (L.load.get(w) ?? 0), 0) || ''}</td></tr>)
  }
  return <div ref={box} className="tablewrap pp-wtbox" style={{ maxHeight: boxH }}><table className={'table pp-wt' + (bk.dragging && bk.d ? ' drg' : '')}>
    <thead><tr><th className="pp-wkh">Tuần</th>{lanes.map(L => <th key={L.t.code} title={`${L.t.name} · ${L.ppw} tiết/tuần`}>{chip(L.t.code)} {L.t.name} <span className="sub">· {L.ppw} tiết/tuần</span></th>)}<th className="n pp-nh">Tiết</th></tr></thead>
    <tbody>{rows}</tbody>
    <tfoot>{tot(0)}</tfoot></table>
    {pop && onWeek && <>
      <div className="pp-wpop-bg" onMouseDown={() => setPop(null)} />
      <div className="pp-wpop" style={{ left: pop.x, top: Math.max(8, pop.y) }} onKeyDown={e => { if (e.key === 'Escape') setPop(null) }}>
        <div className="h"><b>Tuần {pop.w}{day(pop.w) ? ` · ${day(pop.w)}–${day(pop.w, 4)}` : ''}</b><button type="button" className="x" aria-label="Đóng" onClick={() => setPop(null)}>×</button></div>
        {lanes.map(L => { const v = pop.caps[L.t.code] ?? L.ppw
          return <div key={L.t.code} className="r"><span className="nm">{chip(L.t.code)} {L.t.name}</span><span className="def">mặc định {L.ppw}</span>
            <span className={'pp-step' + (v !== L.ppw ? ' ch' : '')}>
              <button type="button" aria-label="Bớt 1 tiết" disabled={v <= 0} onClick={() => setPop({ ...pop, caps: { ...pop.caps, [L.t.code]: v - 1 } })}>−</button><b>{v}</b>
              <button type="button" aria-label="Thêm 1 tiết" disabled={v >= L.ppw} onClick={() => setPop({ ...pop, caps: { ...pop.caps, [L.t.code]: v + 1 } })}>+</button></span></div> })}
        <label className="lb">Lý do<input value={pop.note} placeholder="VD: Nghỉ 20/11" onChange={e => setPop({ ...pop, note: e.target.value })} autoFocus /></label>
        <div className="ft"><button type="button" onClick={() => { onWeek(pop.w, null, ''); setPop(null) }}>Đặt lại mặc định</button>
          <button type="button" className="primary" onClick={() => { onWeek(pop.w, pop.caps, pop.note.trim()); setPop(null) }}>Áp dụng</button></div>
      </div></>}
  </div>
}

/** Lịch: cả năm trên một dải tuần, mỗi loại một hàng, ô là số tiết của tuần (ảnh v33, v34b). Bấm ô xem bài; đang sửa thì dời ◂ ▸ hoặc kéo ô. */
export function YearStrip({ cal, lay, items, tracks, title, edit, start, onBlock }: {
  cal: Cal; lay: Layout; items: PlanItem[]; tracks: StemTrack[]; title: (i: PlanItem) => string; edit: boolean
  start?: Date | null; onBlock: BlockMove
}) {
  const W = cal.weeks_hk1 + cal.weeks_hk2
  const rest = new Map(cal.rest_weeks.map(r => [r.week, r.label]))
  const lanes = lanesOf(cal, lay, items, tracks)
  const n = Math.max(W, ...items.map(i => i.week_to))
  const ws = Array.from({ length: n }, (_, k) => k + 1)
  const [pop, setPop] = useState<{ code: string; w: number } | null>(null)
  const bk = useBlock(edit, rest, onBlock)
  const over = items.filter(i => i.week_to > W)
  const grid = { gridTemplateColumns: `repeat(${n}, minmax(0,1fr))` }
  const day = (w: number, plus = 0) => start ? fmtD(new Date(start.getTime() + ((w - 1) * 7 + plus) * 864e5)) : ''
  const popL = pop && lanes.find(L => L.t.code === pop.code)
  return <div className="pp-ys" onKeyDown={e => { if (e.key === 'Escape') setPop(null) }}>
    <div className="pp-ys-r"><div className="pp-ys-lab" /><div className="pp-ys-g" style={grid}>
      <div className="pp-ys-hk h1" style={{ gridColumn: `1 / span ${cal.weeks_hk1}` }}>Học kỳ 1 · tuần 1–{cal.weeks_hk1}</div>
      {cal.weeks_hk2 > 0 && <div className="pp-ys-hk h2" style={{ gridColumn: `${cal.weeks_hk1 + 1} / span ${n - cal.weeks_hk1}` }}>Học kỳ 2 · tuần {cal.weeks_hk1 + 1}–{W}</div>}
    </div></div>
    <div className="pp-ys-r"><div className="pp-ys-lab"><b>Tuần</b></div><div className="pp-ys-g" style={grid}>
      {ws.map(w => rest.has(w) ? <div key={w} className="pp-ys-w x" title={rest.get(w)}>⚠<br />{w}</div>
        : <div key={w} className={'pp-ys-w' + (w > W ? ' over' : '')} title={day(w) ? `${day(w)}–${day(w, 4)}` : undefined}>{w}</div>)}</div></div>
    {lanes.map(L => <div key={L.t.code} className="pp-ys-r ln">
      <div className="pp-ys-lab">{chip(L.t.code)} <b>{L.t.name}</b><small>{L.ppw} tiết/tuần · {L.l.reduce((a, i) => a + i.periods, 0)} tiết cả năm</small></div>
      <div className="pp-ys-g" style={grid}>
        {ws.map(w => { const c = inWeek(L, w); const t = L.load.get(w) ?? 0
          const isPop = pop?.code === L.t.code && pop.w === w
          const g = bk.ghost(L.t.code, w)
          return <div key={w} role={t ? 'button' : undefined} tabIndex={t ? 0 : undefined}
            className={'pp-ys-c' + (rest.has(w) ? ' x' : '') + (t ? ' on' : '') + (c.length > 1 ? ' two' : '') + (isPop ? ' sel' : '') + (bk.picked(L.t.code, w) ? ' pk' : '') + (g ? (bk.bad ? ' ghbad' : ' gh') : '') + (edit ? ' ed' : '')}
            style={t ? { background: TRACK_COLOR[L.t.code] } : undefined}
            title={t ? c.map(x => `${title(x.i)}${x.parts > 1 ? ` (${x.part}/${x.parts})` : ''} · ${x.n} tiết`).join('\n') : undefined}
            onClick={() => !edit && t && setPop(isPop ? null : { code: L.t.code, w })}
            onKeyDown={e => { if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setPop(isPop ? null : { code: L.t.code, w }) } }}
            onMouseDown={bk.down(L.t.code, w, t > 0)} onMouseEnter={bk.enter(L.t.code, w)}>{t || ''}
            {g && !bk.ghost(L.t.code, w + 1) && <span className="pp-gl">{bk.label}</span>}</div> })}
        {popL && pop && <div className="pp-ys-pop" style={{ left: `min(calc(${(pop.w - 1) / n * 100}% - 8px), calc(100% - 320px))` }} onClick={e => e.stopPropagation()}>
          <div className="h"><b>Tuần {pop.w}{day(pop.w) ? ` · ${day(pop.w)}–${day(pop.w, 4)}` : ''}</b><button type="button" className="x" aria-label="Đóng" onClick={() => setPop(null)}>×</button></div>
          <div>{chip(popL.t.code)} {popL.load.get(pop.w) ?? 0} tiết</div>
          {inWeek(popL, pop.w).map(x => <div key={itemKey(x.i)} className="r"><span>{title(x.i)}{x.parts > 1 ? ` (${x.part}/${x.parts})` : ''} · {x.n} tiết</span>
</div>)}
        </div>}
      </div></div>)}
    <div className="pp-ys-r tot"><div className="pp-ys-lab"><b>Tổng số tiết</b></div><div className="pp-ys-g" style={grid}>
      {ws.map(w => { const s = lanes.reduce((x, L) => x + (L.load.get(w) ?? 0), 0); return <span key={w}>{s || ''}</span> })}</div></div>
    {over.length > 0 && <p className="msg err">{over.length} chủ đề vượt quá tuần {W}: {over.map(i => title(i)).join(', ')}. Bỏ bớt chủ đề, tăng tiết/tuần hoặc bắt đầu sớm hơn.</p>}
  </div>
}

export type { ProgramTopic }
