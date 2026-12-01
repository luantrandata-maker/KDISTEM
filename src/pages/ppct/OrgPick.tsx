import { Fragment, useState, type DragEvent } from 'react'
import { trackLabel, TRACK_COLOR, type StemTrack } from '../../lib/stemTracks'
import type { ProgramModule, ProgramTopic } from '../../lib/programFrame'
import { autoOrder, gapsOf, layoutGaps, teachIdx, teachWeeks, type PkgTopic, type PlanItem, type RestWeek } from './lib'

// Phân phối theo trường (ảnh v20–v25): chọn nội dung từ gói ngay trên màn khối, lịch tự xếp sau khi chọn.
// • Loại chương trình cho trường chọn chủ đề (school_pick_topics): tick từng chủ đề. Loại khác: tick cả học phần.
// • Song song: mỗi loại có tiết/tuần, tiết/chủ đề, tuần bắt đầu riêng, các loại học cùng lúc. Nối tiếp: các loại đan xen một mạch.

export type LaneCfg = { ppw: number; ppt: number; start: number }   // ppt 0 = số tiết theo gói
export type Layout = { mode: 'parallel' | 'serial'; tracks: Record<string, LaneCfg> }
type Cal = { weeks_hk1: number; weeks_hk2: number; rest_weeks: RestWeek[]; periods_per_week: number }

export const itemKey = (x: { slot: number; topic_id: string }) => x.slot + '|' + x.topic_id
export const DEF_LANE: LaneCfg = { ppw: 1, ppt: 0, start: 1 }
export const laneOf = (lay: Layout, code: string): LaneCfg => ({ ...DEF_LANE, ...(lay.tracks[code] ?? {}) })
export function readLayout(v: unknown): Layout {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Layout>
  return { mode: o.mode === 'parallel' ? 'parallel' : 'serial', tracks: o.tracks && typeof o.tracks === 'object' ? o.tracks : {} }
}
/** Tổng tiết/tuần của bản song song: cộng tiết/tuần của các loại có chủ đề */
export const laneTotal = (lay: Layout, codes: string[]) => codes.reduce((a, c) => a + laneOf(lay, c).ppw, 0)
const ord = (tracks: StemTrack[], c: string) => { const k = tracks.findIndex(t => t.code === c); return k < 0 ? 99 : k }

/** Số tuần trống trước mỗi chủ đề trong từng hàng (song song) hoặc cả mạch (nối tiếp), đọc ngược từ bản đã xếp */
export function readGaps(items: PlanItem[], cal: Cal, lay: Layout): Map<string, number> {
  const m = new Map<string, number>()
  const put = (list: PlanItem[], ppw: number) => { const s = [...list].sort((a, b) => a.seq - b.seq); gapsOf(s, { ...cal, periods_per_week: ppw }).forEach((g, j) => m.set(itemKey(s[j]), g)) }
  if (lay.mode === 'parallel') for (const c of new Set(items.map(i => i.track_code))) put(items.filter(i => i.track_code === c), laneOf(lay, c).ppw)
  else put(items, cal.periods_per_week)
  return m
}

/** Xếp lại tuần từ các chủ đề đã chọn. keep: số tiết người dùng đã đổi; gaps: tuần trống trước chủ đề (giữ khi kéo dời). */
export function arrange(sel: PkgTopic[], cal: Cal, lay: Layout, tracks: StemTrack[], keep: Map<string, number>, gaps: Map<string, number>): PlanItem[] {
  const per = (x: PkgTopic) => keep.get(itemKey({ slot: x.slot, topic_id: x.topic.id })) ?? (laneOf(lay, x.track_code).ppt || Math.max(1, x.topic.periods || 1))
  const bare = (l: PkgTopic[]) => l.map(x => ({ track_code: x.track_code, slot: x.slot, topic_id: x.topic.id, periods: per(x) }))
  if (lay.mode === 'serial') {
    const l = autoOrder(sel, tracks)
    return layoutGaps(bare(l), cal, l.map(x => gaps.get(itemKey({ slot: x.slot, topic_id: x.topic.id })) ?? 0))
  }
  const out: (PlanItem & { lane: number })[] = []
  for (const c of [...new Set(sel.map(x => x.track_code))]) {
    const cfg = laneOf(lay, c)
    const l = sel.filter(x => x.track_code === c)
    const g = l.map((x, j) => j === 0 ? teachIdx(cal, cfg.start) : gaps.get(itemKey({ slot: x.slot, topic_id: x.topic.id })) ?? 0)
    layoutGaps(bare(l), { ...cal, periods_per_week: cfg.ppw }, g).forEach((x, j) => out.push({ ...x, lane: j }))
  }
  return out.sort((a, b) => a.week_from - b.week_from || ord(tracks, a.track_code) - ord(tracks, b.track_code) || a.lane - b.lane)
    .map(({ lane: _l, ...x }, i) => ({ ...x, seq: i + 1 }))
}

/** Tiết dạy mỗi tuần của từng chủ đề trong hàng: chủ đề sau học tiếp phần tiết còn lại của tuần */
export function weekLoad(list: PlanItem[], ppw: number, rest: Set<number>) {
  const load = new Map<number, number>()
  const at = new Map<string, { w: number; n: number }[]>()
  let w = 0, used = 0
  for (const i of [...list].sort((a, b) => a.seq - b.seq)) {
    if (i.week_from > w) { w = i.week_from; used = 0 }
    let need = Math.max(1, i.periods); const parts: { w: number; n: number }[] = []
    while (need > 0) {
      if (rest.has(w) || used >= ppw) { w++; used = 0; continue }
      const take = Math.min(need, ppw - used); used += take; need -= take
      load.set(w, (load.get(w) ?? 0) + take); parts.push({ w, n: take })
    }
    at.set(itemKey(i), parts)
  }
  return { load, at }
}

/** Khung "Chọn chương trình từ gói" dưới Ghi chú, thu gọn được */
export function PickPanel({ topics, tracks, modules, chosen, lay, cal, onPick, onLay }: {
  topics: PkgTopic[]; tracks: StemTrack[]; modules: ProgramModule[]; chosen: Set<string>; lay: Layout; cal: Cal
  onPick: (keys: string[], on: boolean) => void; onLay: (l: Layout) => void
}) {
  const [open, setOpen] = useState(true)
  const used = tracks.filter(t => topics.some(x => x.track_code === t.code))
  const keyT = (x: PkgTopic) => itemKey({ slot: x.slot, topic_id: x.topic.id })
  const weeks = teachWeeks(cal)
  const setLane = (c: string, v: Partial<LaneCfg>) => onLay({ ...lay, tracks: { ...lay.tracks, [c]: { ...laneOf(lay, c), ...v } } })
  const sum = used.map(t => { const l = topics.filter(x => x.track_code === t.code)
    if (t.school_pick_topics) return `${l.filter(x => chosen.has(keyT(x))).length}/${l.length} chủ đề ${trackLabel(t.code)}`
    const slots = [...new Set(l.map(x => x.slot))]
    return `${slots.filter(s => l.filter(x => x.slot === s).every(x => chosen.has(keyT(x)))).length}/${slots.length} học phần ${trackLabel(t.code)}` }).join(' · ')
  const box = (on: boolean, some: boolean, label: React.ReactNode, keys: string[], cls = 'pp-pk-i') =>
    <label className={cls}><input type="checkbox" checked={on} ref={el => { if (el) el.indeterminate = !on && some }} onChange={e => onPick(keys, e.target.checked)} /><span>{label}</span></label>
  return <section className="pp-pk">
    <div className="pp-pk-h"><b>Chọn chương trình từ gói</b><span className="sub">{sum}</span>
      <span className="pp-seg2">{([['parallel', 'Song song'], ['serial', 'Nối tiếp']] as const).map(([k, l]) =>
        <button key={k} type="button" className={lay.mode === k ? 'on' : ''} aria-pressed={lay.mode === k} onClick={() => onLay({ ...lay, mode: k })}>{l}</button>)}</span>
      <span className="pp-sp" />
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? '▴ Thu gọn' : '▾ Mở rộng'}</button></div>
    {open && <div className="pp-pk-b">{used.map(t => {
      const l = topics.filter(x => x.track_code === t.code)
      const n = l.filter(x => chosen.has(keyT(x))).length
      const cfg = laneOf(lay, t.code)
      const byTopic = !!t.school_pick_topics
      const slots = [...new Set(l.map(x => x.slot))]
      const modName = (s: number) => modules.find(m => m.id === l.find(x => x.slot === s)?.topic.module_id)?.name ?? ''
      const nSlot = slots.filter(s => l.filter(x => x.slot === s).every(x => chosen.has(keyT(x)))).length
      return <fieldset key={t.code} className="pp-pk-t">
        <legend><span className="progchip" style={{ background: TRACK_COLOR[t.code], color: '#fff' }}>{trackLabel(t.code)}</span> {t.name} <span className="sub">· chọn theo {byTopic ? 'chủ đề' : 'học phần'}</span></legend>
        <div className="pp-pk-cfg">
          {lay.mode === 'parallel' && <label>Tiết/tuần <select value={cfg.ppw} onChange={e => setLane(t.code, { ppw: +e.target.value })}>{[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}</select></label>}
          <label>Tiết/chủ đề <select value={cfg.ppt} onChange={e => setLane(t.code, { ppt: +e.target.value })}>
            <option value={0}>Theo gói</option>{[1, 2, 3, 4, 5, 6].map(v => <option key={v} value={v}>{v}</option>)}</select></label>
          {lay.mode === 'parallel' && <label>Bắt đầu <select value={cfg.start} onChange={e => setLane(t.code, { start: +e.target.value })}>
            {weeks.map(w => <option key={w} value={w}>{w <= cal.weeks_hk1 ? 'HK1' : 'HK2'} · Tuần {w}</option>)}</select></label>}
        </div>
        {box(n === l.length, n > 0, <b>Chọn tất cả ({byTopic ? n : nSlot}/{byTopic ? l.length : slots.length})</b>, l.map(keyT), 'pp-pk-i all')}
        {byTopic ? l.map(x => <Fragment key={keyT(x)}>{box(chosen.has(keyT(x)), false, <>{x.topic.seq}. {x.topic.title}</>, [keyT(x)])}</Fragment>)
          : slots.map(s => { const ls = l.filter(x => x.slot === s); const k = ls.filter(x => chosen.has(keyT(x))).length
            return <Fragment key={s}>{box(k === ls.length, k > 0, <>{t.use_modules === false ? 'Cả khối' : `HP${s} ${modName(s)}`} <span className="sub">· {ls.length} chủ đề</span></>, ls.map(keyT))}</Fragment> })}
      </fieldset> })}</div>}
  </section>
}

const pill = (code: string) => <span className="progchip" style={{ background: TRACK_COLOR[code], color: '#fff' }}>{trackLabel(code)}</span>

/** Danh sách song song: mỗi tuần một dòng, mỗi loại một cột (ảnh v22) */
export function LaneList({ cal, lay, items, tracks, title, modOf, q, edit, setPeriods }: {
  cal: Cal; lay: Layout; items: PlanItem[]; tracks: StemTrack[]; title: (i: PlanItem) => string; modOf: (i: PlanItem) => string; q: string; edit: boolean
  setPeriods: (key: string, n: number) => void
}) {
  const W = cal.weeks_hk1 + cal.weeks_hk2
  const rest = new Map(cal.rest_weeks.map(r => [r.week, r.label]))
  const used = tracks.filter(t => items.some(i => i.track_code === t.code))
  const lanes = used.map(t => { const l = items.filter(i => i.track_code === t.code); return { t, l, ...weekLoad(l, laneOf(lay, t.code).ppw, new Set(rest.keys())) } })
  const last = Math.max(W, ...items.map(i => i.week_to))
  const hk = (n: 1 | 2) => { const l = items.filter(i => n === 1 ? i.week_from <= cal.weeks_hk1 : i.week_from > cal.weeks_hk1)
    return <tr className="pp-hk"><td colSpan={used.length + 2}><b>Học kỳ {n} · tuần {n === 1 ? `1–${cal.weeks_hk1}` : `${cal.weeks_hk1 + 1}–${W}`}</b> <span>· {l.length} chủ đề · {l.reduce((a, i) => a + i.periods, 0)} tiết</span></td></tr> }
  const rows: React.ReactNode[] = [<Fragment key="h1">{hk(1)}</Fragment>]
  let empty = 0
  const flush = (w: number) => { if (empty) rows.push(<tr key={'e' + w} className="pp-gap"><td>Tuần {w - empty}{empty > 1 ? `–${w - 1}` : ''}</td><td colSpan={used.length + 1} className="sub">Trống {empty} tuần</td></tr>); empty = 0 }
  for (let w = 1; w <= last; w++) {
    if (w === cal.weeks_hk1 + 1) { flush(w); rows.push(<Fragment key="h2">{hk(2)}</Fragment>) }
    if (rest.has(w)) { flush(w); rows.push(<tr key={'r' + w} className="pp-rest"><td>Tuần {w}</td><td colSpan={used.length + 1}>⛔ {rest.get(w)}</td></tr>); continue }
    const cells = lanes.map(L => L.l.filter(i => L.at.get(itemKey(i))?.some(p => p.w === w)))
    if (!cells.some(c => c.length)) { if (!q) empty++; continue }
    if (q && !cells.some(c => c.some(i => title(i).toLowerCase().includes(q)))) continue
    flush(w)
    rows.push(<tr key={'w' + w} className={w > W ? 'pp-over' : ''}><td><b>Tuần {w}</b></td>
      {cells.map((c, j) => <td key={j}>{c.map(i => { const first = i.week_from === w || L0(lanes[j].at.get(itemKey(i)))?.w === w
        const c0 = TRACK_COLOR[i.track_code]
        return <div key={itemKey(i)} className="pp-ln-c" style={{ background: c0 + '14' }} title={`${modOf(i)} ${title(i)} · ${i.periods} tiết`}>
          {modOf(i) && <small>{modOf(i)}</small>}<span>{first ? title(i) : '↳ ' + title(i) + ' (tiếp)'}</span>
          {first && (edit ? <select value={i.periods} aria-label="Số tiết" onChange={e => setPeriods(itemKey(i), +e.target.value)}>
            {[...new Set([1, 2, 3, 4, 5, 6, 8, i.periods])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{n} tiết</option>)}</select> : <em style={{ color: c0 }}>{i.periods} tiết</em>)}
        </div> })}</td>)}
      <td>{lanes.reduce((a, L) => a + (L.load.get(w) ?? 0), 0)}</td></tr>)
  }
  flush(last + 1)
  return <div className="tablewrap"><table className="table pp-list pp-lanes">
    <thead><tr><th style={{ width: 120 }}>Tuần</th>{used.map(t => <th key={t.code}>{pill(t.code)} {t.name} <span className="sub">· {laneOf(lay, t.code).ppw} tiết/tuần</span></th>)}<th style={{ width: 50 }}>Tiết</th></tr></thead>
    <tbody>{rows}</tbody></table></div>
}
const L0 = <T,>(a: T[] | undefined) => a?.[0]

/** Lịch song song: mỗi học kỳ một khung, mỗi loại một hàng, tuần là cột (ảnh v25). Kéo thẻ để dời, chỉ các thẻ sau trong cùng hàng dời theo. */
export function YearLanes({ cal, lay, items, tracks, title, modOf, edit, onShift }: {
  cal: Cal; lay: Layout; items: PlanItem[]; tracks: StemTrack[]; title: (i: PlanItem) => string; modOf: (i: PlanItem) => string; edit: boolean
  onShift: (code: string, key: string, week: number) => void
}) {
  const W = cal.weeks_hk1 + cal.weeks_hk2
  const rest = new Map(cal.rest_weeks.map(r => [r.week, r.label]))
  const used = tracks.filter(t => items.some(i => i.track_code === t.code))
  const lanes = used.map(t => { const l = items.filter(i => i.track_code === t.code).sort((a, b) => a.seq - b.seq); const ppw = laneOf(lay, t.code).ppw
    return { t, l, ppw, ...weekLoad(l, ppw, new Set(rest.keys())) } })
  const [drag, setDrag] = useState<{ code: string; key: string } | null>(null)
  const [hover, setHover] = useState<{ code: string; w: number } | null>(null)
  const over = items.filter(i => i.week_to > W)
  const sem = (a: number, b: number, label: string) => {
    const n = b - a + 1
    const ws = Array.from({ length: n }, (_, j) => a + j)
    const mine = items.filter(i => i.week_from >= a && i.week_from <= b)
    const wkAt = (e: DragEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); return a + Math.min(n - 1, Math.max(0, Math.floor((e.clientX - r.left) / (r.width / n)))) }
    return <div className="pp-yc-sem">
      <div className="pp-yc-hk"><b>{label}</b><small>tuần {a}–{b} · {ws.filter(w => !rest.has(w)).length} tuần học</small><span />
        <small>{mine.length} chủ đề · {mine.reduce((s, i) => s + i.periods, 0)} tiết · tuần nhiều nhất {Math.max(0, ...ws.map(w => lanes.reduce((x, L) => x + (L.load.get(w) ?? 0), 0)))} tiết</small></div>
      <div className="pp-yl">
        <div className="pp-yl-row"><div className="pp-yl-lab" /><div className="pp-yl-g" style={{ gridTemplateColumns: `repeat(${n}, minmax(0,1fr))` }}>
          {ws.map(w => <div key={w} className="pp-yc-wh">T{w}</div>)}</div></div>
        {lanes.map(L => <div key={L.t.code} className="pp-yl-row">
          <div className="pp-yl-lab"><b style={{ color: TRACK_COLOR[L.t.code] }}>{trackLabel(L.t.code)}</b><small>{L.t.name}<br />{L.ppw} tiết/tuần</small></div>
          <div className="pp-yl-g" style={{ gridTemplateColumns: `repeat(${n * L.ppw}, minmax(0,1fr))` }}
            onDragOver={e => { if (!drag || drag.code !== L.t.code) return; e.preventDefault(); setHover({ code: L.t.code, w: wkAt(e) }) }}
            onDragLeave={() => setHover(null)}
            onDrop={e => { if (!drag || drag.code !== L.t.code) return; e.preventDefault(); const w = wkAt(e); setHover(null); setDrag(null); if (!rest.has(w)) onShift(L.t.code, drag.key, w) }}>
            {ws.map(w => <div key={'c' + w} className={'pp-yc-cell' + (rest.has(w) ? ' rest' : '') + (hover?.code === L.t.code && hover.w === w ? (rest.has(w) ? ' nodrop' : ' drop') : '')}
              style={{ gridColumn: `${(w - a) * L.ppw + 1} / span ${L.ppw}`, gridRow: 1 }} />)}
            {L.l.flatMap(i => {
              // Mỗi đoạn liền nhau trong học kỳ này: tuần liên tiếp, tính cả phần tiết lẻ đầu / cuối tuần
              const parts = (L.at.get(itemKey(i)) ?? []).filter(p => p.w >= a && p.w <= b)
              if (!parts.length) return []
              const c = TRACK_COLOR[i.track_code] ?? '#64748b'; const t = title(i); const m = modOf(i)
              const all = L.at.get(itemKey(i)) ?? []
              const segs: { p: typeof parts }[] = []
              parts.forEach(p => { const s = segs[segs.length - 1]; if (s && p.w === s.p[s.p.length - 1].w + 1 && !rest.has(p.w - 1)) s.p.push(p); else segs.push({ p: [p] }) })
              // Vị trí tiết trong tuần: dồn theo các chủ đề đứng trước trong cùng tuần
              const off = (w: number) => L.l.filter(x => x.seq < i.seq).reduce((s, x) => s + ((L.at.get(itemKey(x)) ?? []).find(p => p.w === w)?.n ?? 0), 0)
              return segs.map((sg, j) => { const p0 = sg.p[0], p1 = sg.p[sg.p.length - 1]
                const c0 = (p0.w - a) * L.ppw + off(p0.w) + 1, c1 = (p1.w - a) * L.ppw + off(p1.w) + p1.n + 1
                const first = p0.w === all[0]?.w
                return <div key={itemKey(i) + j} className={'pp-yc-card' + (m ? ' hm' : '') + (drag?.key === itemKey(i) ? ' drag' : '') + (i.week_to > W ? ' over' : '')}
                  style={{ gridColumn: `${c0} / ${c1}`, gridRow: 1, ['--k' as string]: c, ['--bg' as string]: c + '14', ['--bd' as string]: c + '40' }}
                  title={`${m ? m + ' · ' : ''}${t} · ${i.periods} tiết · tuần ${i.week_from}${i.week_to > i.week_from ? '–' + i.week_to : ''}`}
                  draggable={edit} onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; setDrag({ code: L.t.code, key: itemKey(i) }) }} onDragEnd={() => { setDrag(null); setHover(null) }}>
                  {m && first && <em className="pp-yl-m">{m}</em>}
                  <span className="pp-yc-t">{first ? t : '↳ ' + t}</span>
                  {first && <small>{i.periods} tiết</small>}
                </div> })
            })}
          </div></div>)}
        <div className="pp-yl-row pp-yl-tot"><div className="pp-yl-lab">Tiết/tuần</div><div className="pp-yl-g" style={{ gridTemplateColumns: `repeat(${n}, minmax(0,1fr))` }}>
          {ws.map(w => { const s = lanes.reduce((x, L) => x + (L.load.get(w) ?? 0), 0); return <span key={w}>{rest.has(w) ? 'nghỉ' : s || ''}</span> })}</div></div>
      </div>
    </div>
  }
  return <div className="pp-yc">
    {sem(1, cal.weeks_hk1, 'Học kỳ 1')}
    {cal.weeks_hk2 > 0 && sem(cal.weeks_hk1 + 1, W, 'Học kỳ 2')}
    {over.length > 0 && <p className="msg err">{over.length} chủ đề vượt quá tuần {W}: {over.map(i => title(i)).join(', ')}. Giảm số chủ đề, tăng tiết/tuần hoặc đặt tuần bắt đầu sớm hơn.</p>}
    <p className="sub">{edit ? 'Kéo thẻ sang tuần khác trong cùng hàng để dời; các thẻ sau trong hàng đó tự lùi theo. Hàng của loại khác không bị ảnh hưởng.'
      : 'Rê chuột vào thẻ để xem đủ tên chủ đề. Bấm ✎ để kéo dời tuần.'}</p>
  </div>
}

export type { ProgramTopic }
