import { useState, type DragEvent } from 'react'
import { TRACK_COLOR } from '../../lib/stemTracks'
import type { PlanItem, RestWeek } from './lib'

// Lịch năm dạng thẻ tuần (ảnh v13): mỗi học kỳ một hàng, mỗi tuần một ô; thẻ nền nhạt theo loại, viền trái đậm.
// Thứ tự chủ đề cố định: chỉ kéo thẻ sang tuần khác để dời, các chủ đề sau dời theo.

type P = { weeks_hk1: number; weeks_hk2: number; rest_weeks: RestWeek[]; periods_per_week: number }
type Seg = { k: number; s0: number; s1: number; first: boolean }

export function YearCards({ plan, items, title, edit, moved, canTo, onShift }: {
  plan: P; items: PlanItem[]; title: (i: PlanItem) => string; edit: boolean; moved?: number | null
  canTo: (k: number, week: number) => boolean; onShift: (k: number, week: number) => void
}) {
  const W = plan.weeks_hk1 + plan.weeks_hk2
  const rest = new Map(plan.rest_weeks.map(r => [r.week, r.label]))
  const [drag, setDrag] = useState<number | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const over = items.filter(i => i.week_to > W)
  const ppw = Math.max(1, plan.periods_per_week)
  // Tiết bắt đầu / kết thúc của từng chủ đề, theo cách xếp: chủ đề sau học tiếp phần tiết còn lại của tuần
  const pos: [number, number][] = []
  { let w = 0, used = 0
    items.forEach(i => {
      if (i.week_from > w) { w = i.week_from; used = 0 }
      let need = Math.max(1, i.periods), x0 = -1, x1 = -1, cw = w, cu = used
      while (need > 0) {
        if (rest.has(cw) || cu >= ppw) { cw++; cu = 0; continue }
        if (x0 < 0) x0 = (cw - 1) * ppw + cu
        x1 = (cw - 1) * ppw + cu; cu++; need--
      }
      pos.push([x0, x1]); w = cw; used = cu
    }) }

  const sem = (a: number, b: number, label: string) => {
    const n = b - a + 1
    const learn = Array.from({ length: n }, (_, j) => a + j).filter(w => !rest.has(w))
    const mine = items.filter(i => i.week_from >= a && i.week_from <= b)
    // Mỗi tuần chia thành ô tiết (tiết/tuần): thẻ dài đúng số tiết, hai chủ đề chung một tuần nằm cạnh nhau trên một hàng.
    const segs: Seg[] = []
    items.forEach((i, k) => {
      const [p0, p1] = pos[k]          // vị trí tiết đầu, tiết cuối (tính trên mọi tuần, kể cả tuần nghỉ)
      let s0 = -1
      for (let x = p0; x <= p1 + 1; x++) {
        const w = Math.floor(x / ppw) + 1
        const on = x <= p1 && w >= a && w <= b && !rest.has(w)
        if (on && s0 < 0) s0 = x
        if (!on && s0 >= 0) { segs.push({ k, s0: s0 - (a - 1) * ppw, s1: x - 1 - (a - 1) * ppw, first: false }); s0 = -1 }
      }
      segs.filter(g => g.k === k).forEach((g, j) => { g.first = j === 0 && Math.floor(p0 / ppw) + 1 >= a })
    })
    const wkAt = (e: DragEvent<HTMLDivElement>) => {
      const r = e.currentTarget.getBoundingClientRect()
      return a + Math.min(n - 1, Math.max(0, Math.floor((e.clientX - r.left) / (r.width / n))))
    }
    return <div className="pp-yc-sem">
      <div className="pp-yc-hk"><b>{label}</b><small>tuần {a}–{b} · {learn.length} tuần học</small><span />
        <small>{mine.length} chủ đề · {mine.reduce((s, i) => s + i.periods, 0)} tiết · còn trống {learn.filter(w => !items.some(i => i.week_from <= w && w <= i.week_to)).length} tuần</small></div>
      <div className="pp-yc-grid" style={{ gridTemplateColumns: `repeat(${n * ppw}, minmax(0, 1fr))`, gridTemplateRows: '18px 92px' }}
        onDragOver={e => { if (drag == null) return; e.preventDefault(); setHover(wkAt(e)) }}
        onDragLeave={() => setHover(null)}
        onDrop={e => { if (drag == null) return; e.preventDefault(); const w = wkAt(e); setHover(null); setDrag(null); if (canTo(drag, w)) onShift(drag, w) }}>
        {Array.from({ length: n }, (_, j) => a + j).map(w => <div key={'h' + w} className="pp-yc-wh" style={{ gridColumn: `${(w - a) * ppw + 1} / span ${ppw}`, gridRow: 1 }}>T{w}</div>)}
        {Array.from({ length: n }, (_, j) => a + j).map(w => {
          const ok = drag != null && hover === w && canTo(drag, w)
          const bad = drag != null && hover === w && !ok
          return <div key={'c' + w} className={'pp-yc-cell' + (rest.has(w) ? ' rest' : '') + (ok ? ' drop' : '') + (bad ? ' nodrop' : '')}
            style={{ gridColumn: `${(w - a) * ppw + 1} / span ${ppw}`, gridRow: 2 }}>{rest.has(w) && <span>{rest.get(w)}</span>}</div>
        })}
        {segs.map((sg, j) => { const i = items[sg.k]; const c = TRACK_COLOR[i.track_code] ?? '#64748b'; const t = title(i)
          return <div key={j} className={'pp-yc-card' + (moved === sg.k ? ' sel' : '') + (drag === sg.k ? ' drag' : '') + (i.week_to > W ? ' over' : '')}
            style={{ gridColumn: `${sg.s0 + 1} / ${sg.s1 + 2}`, gridRow: 2, ['--k' as string]: c, ['--bg' as string]: c + '14', ['--bd' as string]: c + '40' }}
            title={`${i.seq}. ${t} · ${i.periods} tiết · tuần ${i.week_from}${i.week_to > i.week_from ? '–' + i.week_to : ''}`}
            draggable={edit} onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; setDrag(sg.k) }} onDragEnd={() => { setDrag(null); setHover(null) }}>
            <span className="pp-yc-t">{sg.first ? t : sg.s1 - sg.s0 + 1 < ppw ? '↳' : '↳ ' + t + ' (tiếp)'}</span>
            {sg.first && <small>{i.periods} tiết</small>}
          </div> })}
      </div>
    </div>
  }

  return <div className="pp-yc">
    {sem(1, plan.weeks_hk1, 'Học kỳ 1')}
    {plan.weeks_hk2 > 0 && sem(plan.weeks_hk1 + 1, W, 'Học kỳ 2')}
    {over.length > 0 && <p className="msg err">{over.length} chủ đề vượt quá tuần {W}: {over.map(i => title(i)).join(', ')}. Kéo các chủ đề phía trước sang trái hoặc giảm tuần trống.</p>}
    <p className="sub">{edit ? 'Kéo thẻ sang tuần khác để dời; các chủ đề phía sau dời theo. Thứ tự chủ đề giữ nguyên, nên không kéo vượt qua chủ đề đứng trước.'
      : 'Rê chuột vào thẻ để xem đủ tên chủ đề. Bấm ✎ để kéo dời tuần.'}</p>
  </div>
}
