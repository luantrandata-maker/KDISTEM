// Thành phần chung cho các màn Tổng quan (phân hệ 1: KDI, Sở, Ban Giám hiệu, Giáo viên).
// Ô số (StatTiles), thanh phân bố / các bước (BarRows), thanh tiến độ có vạch kế hoạch (Progress), biểu đồ tuần (WeekChart),
// thẻ có tiêu đề + nút ⓘ (DashCard). CSS: index.css › "Tổng quan" (.dash-…), cỡ chữ theo --fz.
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { InfoTip } from './InfoTip'

export type Tone = 'good' | 'warn' | 'bad' | undefined

/** ring: vòng phần trăm bên trái ô số (31/12), pct 0–100, plan = vạch kế hoạch */
export type Tile = { label: string; value: ReactNode; unit?: string; sub?: ReactNode; tone?: Tone; onClick?: () => void; ring?: { pct: number; plan?: number | null } | null }
export function StatTiles({ items }: { items: Tile[] }) {
  return <div className="dash-tiles" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
    {items.map(t => {
      const txt = <><small>{t.label}</small><span className="dash-tv"><b>{t.value}</b>{t.unit && <i>{t.unit}</i>}</span>{t.sub && <em title={typeof t.sub === 'string' ? t.sub : undefined}>{t.sub}</em>}</>
      const body = t.ring ? <><span className="dash-tt">{txt}</span><Ring size={40} pct={t.ring.pct} plan={t.ring.plan} tone={t.tone} /></> : txt
      const cls = 'dash-tile ' + (t.tone ?? '') + (t.ring ? ' hasring' : '')
      return t.onClick
        ? <button type="button" key={t.label} className={cls} onClick={t.onClick}>{body}</button>
        : <div key={t.label} className={cls}>{body}</div>
    })}
  </div>
}

/** Thẻ của màn Tổng quan: tiêu đề, chú thích trong nút ⓘ, phần bên phải tiêu đề (vd "Xem tất cả") */
export function DashCard({ id, title, info, right, children, className }: { id?: string; title: string; info?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return <section id={id} className={'panel pdcard dash-card ' + (className ?? '')}>
    <h4>{title}{info && <InfoTip label="" left>{info}</InfoTip>}{right && <span className="dash-r">{right}</span>}</h4>
    {children}
  </section>
}

/** Hàng thanh ngang: mỗi hàng nhiều đoạn màu (phân bố) hoặc một đoạn (các bước); max = giá trị ứng với cả thanh */
export type BarRow = { key: string; label: string; parts: { v: number; color: string; title?: string }[]; right?: ReactNode; note?: ReactNode; onClick?: () => void; on?: boolean
  /** Nút › cuối dòng mở chi tiết (16/12, vd lớp ở Tiến độ theo lớp); bấm thanh vẫn là lọc */
  more?: { label: string; onClick: () => void } }
/** legend: chú thích màu; có onClick thì thành nút lọc (count = số đếm, on = đang chọn, mục khác mờ) */
export type LegendItem = { label: string; color: string; count?: number; on?: boolean; onClick?: () => void }
/** full (31/12): mỗi dòng là thanh 100% dày (chia theo tổng của dòng), số ghi trong từng đoạn — dùng so tỉ lệ giữa các dòng (vd Tình hình học liệu) */
export function BarRows({ rows, max, legend, full }: { rows: BarRow[]; max: number; legend?: LegendItem[]; full?: boolean }) {
  const more = rows.some(r => r.more)
  const light = (c: string) => /^#(cbd5e1|e2e8f0|f1f5f9|eef2f7|fde68a|f59e0b)$/i.test(c)
  return <div className={'dash-bars' + (rows.some(r => r.on) ? ' sel' : '') + (more ? ' more' : '') + (full ? ' full' : '')}>
    {legend && <div className={'dash-legend' + (legend.some(l => l.onClick) ? ' pick' : '') + (legend.some(l => l.on) ? ' sel' : '')}>{legend.map(l => { const x = <><i style={{ background: l.color }} />{l.label}{l.count != null && <b>{l.count}</b>}</>
      return l.onClick ? <button key={l.label} type="button" className={l.on ? 'on' : ''} aria-pressed={!!l.on} onClick={l.onClick}>{x}</button> : <span key={l.label}>{x}</span> })}</div>}
    {rows.map(r => {
      const inner = <>
        <span className="dash-bl" title={r.label}>{r.label}</span>
        <span className="dash-bt">{r.parts.map((p, i) => { const of = full ? r.parts.reduce((a, q) => a + q.v, 0) : max
          return p.v > 0 && <i key={i} title={p.title} className={full && light(p.color) ? 'lt' : undefined} style={{ width: `${(p.v / Math.max(full ? 1e-9 : 1, of)) * 100}%`, background: p.color }}>{full && p.v / Math.max(1, of) >= 0.04 ? p.v : null}</i> })}</span>
        <span className="dash-bv">{r.right}</span>
        <span className="dash-bn">{r.note}</span>
      </>
      const row = r.onClick ? <button type="button" key={r.key} className={'dash-br' + (r.on ? ' on' : '')} aria-pressed={!!r.on} onClick={r.onClick}>{inner}</button> : <div key={r.key} className="dash-br">{inner}</div>
      return more ? <Fragment key={r.key}>{row}{r.more ? <button type="button" className="dash-more" title={r.more.label} aria-label={r.more.label} onClick={r.more.onClick}>›</button> : <span />}</Fragment> : row
    })}
  </div>
}

/** Các bước nối tiếp (vd tiến độ triển khai): số thứ tự hoặc ✓ khi đủ, tên + thanh mảnh, "x/y", số còn thiếu */
export function StepList({ steps, total, unit = '', on, onPick }: { steps: { label: string; n: number }[]; total: number; unit?: string
  on?: number | null; onPick?: (i: number) => void }) {
  return <ol className={'dash-steps' + (on != null ? ' sel' : '')}>
    {steps.map((s, i) => { const full = total > 0 && s.n >= total
      const miss = total - s.n > 0
      return <li key={s.label} className={(full ? 'ok' : s.n ? '' : 'no') + (on === i ? ' on' : '')}>
        <span className="dash-sn" aria-hidden>{full ? '✓' : i + 1}</span>
        <span className="dash-sl">{s.label}<span className="dash-sb"><i style={{ width: `${total ? (s.n / total) * 100 : 0}%` }} /></span></span>
        <b>{s.n}/{total}</b>
        <em>{miss ? (onPick ? <button type="button" className="linkbtn" aria-pressed={on === i} title="Bấm để chỉ xem các trường này"
          onClick={() => onPick(i)}>{total - s.n} {unit}chưa</button> : `${total - s.n} ${unit}chưa`) : ''}</em>
      </li> })}
  </ol>
}

/** Thanh tiến độ: phần đã làm (màu theo mức chậm so với kế hoạch) + vạch kế hoạch; pct, plan theo % */
export const progressTone = (pct: number, plan: number): Tone => pct >= plan ? 'good' : plan - pct <= 8 ? 'warn' : 'bad'
export function Progress({ pct, plan }: { pct: number | null; plan?: number | null }) {
  if (pct == null) return <span className="sub">—</span>
  const tone = plan == null ? 'good' : progressTone(pct, plan)
  return <span className="dash-pg" title={plan == null ? `${pct}%` : `Đã dạy ${pct}% · kế hoạch ${plan}%`}>
    <span className="dash-pgt"><i className={tone} style={{ width: `${Math.min(100, pct)}%` }} />{plan != null && <u style={{ left: `${Math.min(100, plan)}%` }} />}</span>
    {pct}%
  </span>
}

/** Biểu đồ đường theo tuần: đã làm (liền) so với kế hoạch (nét đứt), % cộng dồn.
 *  Có `total`: hiện đủ các tuần của năm học — đã dạy dừng ở tuần hiện tại (`upto`), kế hoạch đi tiếp nét nhạt, tuần chưa tới tô nền nhạt. */
export function WeekChart({ plan, done, upto, total, labels = ['Đã dạy', 'Kế hoạch'], big }: { plan: number[]; done: number[]; upto: number; total?: number; labels?: [string, string]; big?: boolean }) {
  // Vẽ theo đúng bề rộng khung (không phóng to cả hình khi thẻ rộng): đo bề rộng, chiều cao cố định
  const box = useRef<HTMLDivElement>(null)
  const [bw, setBw] = useState(0)
  useLayoutEffect(() => {
    const el = box.current; if (!el) return
    const ro = new ResizeObserver(() => setBw(el.clientWidth)); ro.observe(el); setBw(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  const now = Math.max(1, upto)
  const n = Math.max(2, now, total ?? 0), full = n > now
  // Trục y cố định 0–100% chia mỗi 25% (chốt 08/12); số vượt 100% vẽ sát mép trên, chú thích vẫn ghi số thật
  const top = 100
  const W = Math.max(240, bw || (big ? 520 : 320)), H = big ? 200 : 150, L = 34, B = 18, T = 8, R = 6
  const x = (i: number) => L + (i / (n - 1)) * (W - L - R)
  const y = (v: number) => T + (1 - Math.min(v, top) / top) * (H - T - B)
  const path = (a: number[], from = 0) => a.map((v, i) => `${i ? 'L' : 'M'}${x(i + from).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const ticks = Array.from({ length: top / 25 + 1 }, (_, i) => i * 25)
  // Nhãn tuần: đủ năm thì T1, T5, T10, … và tuần cuối (bỏ nhãn quá sát tuần cuối); không thì đầu, giữa, cuối
  const wk = full ? [1, ...Array.from({ length: Math.floor(n / 5) }, (_, i) => (i + 1) * 5).filter(w => w > 1 && n - w >= 3), n] : [...new Set([1, Math.ceil(n / 2), n])]
  const xn = x(now - 1), d = done.slice(0, now)
  return <div ref={box} className={'dash-chart' + (big ? ' big' : '')}>
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`${labels[0]} so với ${labels[1]} theo tuần`}>
      {full && <rect x={xn} y={T} width={x(n - 1) - xn} height={H - T - B} className="dash-future" />}
      {ticks.map(t => <g key={t}><line x1={L} x2={W - 4} y1={y(t)} y2={y(t)} className="dash-grid" /><text x={L - 4} y={y(t) + 3} textAnchor="end">{t}%</text></g>)}
      {/* Nhãn tuần cuối canh theo mép phải để không bị cắt (điểm cuối sát mép khung) */}
      {wk.map(w => <text key={w} x={x(w - 1)} y={H - 4} textAnchor={w === n ? 'end' : 'middle'}>T{w}</text>)}
      {/* 31/12: vùng dưới đường Đã dạy + phần chậm so với kế hoạch tô đỏ nhạt */}
      {d.length > 1 && <path d={`${path(d)} L${x(d.length - 1).toFixed(1)},${y(0).toFixed(1)} L${x(0).toFixed(1)},${y(0).toFixed(1)} Z`} className="dash-area" />}
      {d.length > 1 && <path d={`${path(plan.slice(0, d.length).map((v, i) => Math.max(v, d[i])))} ${d.map((v, i) => [i, v] as const).reverse().map(([i, v]) => `L${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} Z`} className="dash-gap" />}
      <path d={path(plan.slice(0, now))} className="dash-lplan" />
      {full && <path d={path(plan.slice(now - 1, n), now - 1)} className="dash-lplan fut" />}
      <path d={path(d)} className="dash-ldone" />
      {full && <>
        <line x1={xn} x2={xn} y1={T} y2={H - B} className="dash-now" />
        <circle cx={xn} cy={y(d[now - 1] ?? 0)} r={3.5} className="dash-dot" />
        <text x={xn > W - 110 ? xn - 5 : xn + 5} y={T + 11} textAnchor={xn > W - 110 ? 'end' : 'start'} className="dash-nowt">Tuần này · T{now}</text>
      </>}
    </svg>
    <div className="dash-legend"><span><i className="dash-kdone" />{labels[0]} {d[now - 1] ?? 0}%</span>
      <span><i className="dash-kplan" />{labels[1]}{full ? ` tới T${now}` : ''} {plan[now - 1] ?? 0}%</span>
      {(plan[now - 1] ?? 0) > (d[now - 1] ?? 0) && <span><i className="dash-kgap" />Chậm {(plan[now - 1] ?? 0) - (d[now - 1] ?? 0)}%</span>}
      {full && <span><i className="dash-kfut" />Cả năm học {n} tuần</span>}</div>
  </div>
}


// ── Biểu đồ mới (chốt 31/12): vòng, phễu, bảng nhiệt, cột đứng chồng. Bảng màu gọn 3–4 màu:
// màu chủ đạo (--primary), xanh lục = đạt / đủ, vàng = sắp tới hạn, đỏ = chậm / kẹt, xám = phần còn lại.
export const C_GOOD = '#15803d', C_WARN = '#f59e0b', C_BAD = '#dc2626', C_REST = '#cbd5e1', C_MAIN = '#13428a'
const toneColor = (t: Tone) => t === 'good' ? C_GOOD : t === 'warn' ? C_WARN : t === 'bad' ? C_BAD : C_MAIN
const arcPath = (c: number, r: number, a0: number, a1: number) => {
  const p = (a: number) => `${(c + r * Math.sin(a)).toFixed(2)},${(c - r * Math.cos(a)).toFixed(2)}`
  return `M${p(a0)} A${r},${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${p(a1)}`
}

/** Vòng phần trăm: số ở giữa, vạch đậm = kế hoạch (nếu có); màu theo tone */
export function Ring({ pct, plan, tone, size = 60, label }: { pct: number; plan?: number | null; tone?: Tone; size?: number; label?: string }) {
  const r = size / 2 - 7, c = size / 2, v = Math.max(0, Math.min(100, pct))
  const a = plan == null ? 0 : Math.min(100, plan) / 100 * 2 * Math.PI
  return <svg className="dash-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label ?? `${pct}%`}>
    <circle cx={c} cy={c} r={r} className="dash-ringbg" />
    {v >= 100 ? <circle cx={c} cy={c} r={r} fill="none" stroke={toneColor(tone)} strokeWidth={8} />
      : v > 0 && <path d={arcPath(c, r, 0, v / 100 * 2 * Math.PI)} fill="none" stroke={toneColor(tone)} strokeWidth={8} strokeLinecap="round" />}
    {plan != null && <line x1={c + (r - 7) * Math.sin(a)} y1={c - (r - 7) * Math.cos(a)} x2={c + (r + 7) * Math.sin(a)} y2={c - (r + 7) * Math.cos(a)} className="dash-ringplan" />}
    <text x={c} y={c} dy=".35em" textAnchor="middle" className={'dash-ringt' + (`${pct}`.length > 2 ? ' sm' : '')}>{pct}%</text>
  </svg>
}

/** Vòng tròn phân bố (ít mục, vd gói): bấm phần vòng hoặc dòng chú thích để lọc; mục đang chọn đậm, mục khác mờ */
export type DonutPart = { key: string; label: string; v: number; color: string; on?: boolean; onClick?: () => void }
export function Donut({ parts, center, sub, size = 132 }: { parts: DonutPart[]; center: ReactNode; sub?: string; size?: number }) {
  const t = parts.reduce((a, p) => a + p.v, 0), r = size / 2 - 12, c = size / 2, gap = parts.filter(p => p.v > 0).length > 1 ? 0.025 : 0
  const sel = parts.some(p => p.on)
  let a = 0
  return <div className={'dash-donut' + (sel ? ' sel' : '')}>
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={parts.map(p => `${p.label}: ${p.v}`).join(', ')}>
      <circle cx={c} cy={c} r={r} className="dash-ringbg" style={{ strokeWidth: 18 }} />
      {t > 0 && parts.map(p => { if (!p.v) return null
        const da = p.v / t * 2 * Math.PI, a0 = a; a += da
        const el = da >= 2 * Math.PI - 1e-6 ? <circle cx={c} cy={c} r={r} fill="none" stroke={p.color} strokeWidth={18} /> : <path d={arcPath(c, r, a0 + gap, a0 + da - gap)} fill="none" stroke={p.color} strokeWidth={18} />
        return <g key={p.key} className={'dash-dseg' + (p.on ? ' on' : '') + (p.onClick ? ' pick' : '')} onClick={p.onClick}><title>{`${p.label}: ${p.v}`}</title>{el}</g> })}
      <text x={c} y={c - 2} textAnchor="middle" className="dash-donutc">{center}</text>
      {sub && <text x={c} y={c + 16} textAnchor="middle" className="dash-donuts">{sub}</text>}
    </svg>
    <ul>{parts.map(p => { const x = <><i style={{ background: p.color }} /><span title={p.label}>{p.label}</span><b>{p.v}</b><em>{t ? Math.round(p.v / t * 100) : 0}%</em></>
      return <li key={p.key} className={p.on ? 'on' : ''}>{p.onClick ? <button type="button" aria-pressed={!!p.on} onClick={p.onClick}>{x}</button> : <span className="dash-dl">{x}</span>}</li> })}</ul>
  </div>
}

/** Phễu các bước nối tiếp (thay StepList ở Tiến độ triển khai): rộng = số đã qua bước; bước rơi nhiều nhất tô đỏ.
 *  Bên phải: tên bước, "N trường chưa ›" (onPick lọc các trường chưa qua bước), ✓ khi đủ */
export function Funnel({ steps, total, unit = '', on, onPick }: { steps: { label: string; n: number }[]; total: number; unit?: string
  on?: number | null; onPick?: (i: number) => void }) {
  // Bề ngang không tăng dần (các bước không lồng nhau hẳn, vd Đang dạy > Ban hành đủ khối), tối thiểu 0.2 cho vừa số
  const ws: number[] = []
  steps.forEach((s, i) => ws.push(Math.min(i ? ws[i - 1] : 1, total ? Math.max(0.2, s.n / total) : 0.2)))
  const w = (i: number) => ws[Math.min(i, ws.length - 1)]
  const drops = steps.map((s, i) => (i ? steps[i - 1].n : total) - s.n)
  const worst = Math.max(...drops) > 0 ? drops.indexOf(Math.max(...drops)) : -1
  return <ol className={'dash-funnel' + (on != null ? ' sel' : '')}>
    {steps.map((s, i) => { const full = total > 0 && s.n >= total, miss = total - s.n
      const a = w(i), b = w(i + 1), k = (1 - b / a) * 50
      return <li key={s.label} className={on === i ? 'on' : ''}>
        <span className="dash-fbar"><i style={{ width: `${a * 100}%`, clipPath: `polygon(0 0,100% 0,${100 - k}% 100%,${k}% 100%)`,
          background: i === worst ? C_BAD : C_MAIN, opacity: i === worst ? 0.9 : 1 - i * (0.5 / Math.max(1, steps.length - 1)) }} /><b>{s.n}/{total}</b></span>
        <span className="dash-fl" title={s.label}>{i + 1}. {s.label}</span>
        <em>{full ? <span className="dash-fok">✓ đủ</span> : miss > 0 ? (onPick ? <button type="button" className="linkbtn" aria-pressed={on === i} title="Bấm để chỉ xem các trường này"
          onClick={() => onPick(i)}>{miss} {unit}chưa ›</button> : `${miss} ${unit}chưa`) : ''}</em>
      </li> })}
  </ol>
}

/** Bảng nhiệt hai chiều (vd cấp × gói): ô đậm = nhiều; bấm tên dòng / tên cột / ô để lọc. Cột Tổng = tổng dòng (hoặc rowTotal) */
export type HeatKey = { key: string; label: string; color?: string }
export function HeatGrid({ rows, cols, val, rowTotal, isOn, onRow, onCol, onCell, fmt = String }: { rows: HeatKey[]; cols: HeatKey[]; val: (r: string, c: string) => number
  rowTotal?: (r: string) => number; isOn?: (r: string, c: string) => boolean; onRow?: (r: string) => void; onCol?: (c: string) => void; onCell?: (r: string, c: string) => void; fmt?: (n: number) => string }) {
  const mx = Math.max(1, ...rows.flatMap(r => cols.map(c => val(r.key, c.key))))
  const sel = !!isOn && rows.some(r => cols.some(c => isOn(r.key, c.key)))
  return <div className="dash-heatw"><table className={'dash-heat' + (sel ? ' sel' : '')}>
    <colgroup><col className="dash-hc0" />{cols.map(c => <col key={c.key} />)}<col className="dash-hcz" /></colgroup>
    <thead><tr><th />{cols.map(c => <th key={c.key} title={c.label}>{onCol ? <button type="button" className="linkbtn" onClick={() => onCol(c.key)}>{c.color && <i style={{ background: c.color }} />}{c.label}</button> : <>{c.color && <i style={{ background: c.color }} />}{c.label}</>}</th>)}<th className="dash-ht">Tổng</th></tr></thead>
    <tbody>{rows.map(r => <tr key={r.key}>
      <th scope="row" title={r.label}>{onRow ? <button type="button" className="linkbtn" onClick={() => onRow(r.key)}>{r.label}</button> : r.label}</th>
      {cols.map(c => { const v = val(r.key, c.key), f = v / mx, on = isOn?.(r.key, c.key)
        const st = v ? { background: `rgba(19,66,138,${(0.12 + 0.78 * f).toFixed(2)})`, color: f > 0.5 ? '#fff' : undefined } : undefined
        return <td key={c.key} className={(v ? '' : 'z') + (on ? ' on' : '')}>{onCell && v ? <button type="button" style={st} title={`${r.label} · ${c.label}: ${fmt(v)}`} aria-pressed={!!on} onClick={() => onCell(r.key, c.key)}>{fmt(v)}</button>
          : <span style={st}>{v ? fmt(v) : '·'}</span>}</td> })}
      <td className="dash-ht">{fmt(rowTotal ? rowTotal(r.key) : cols.reduce((a, c) => a + val(r.key, c.key), 0))}</td>
    </tr>)}</tbody>
  </table></div>
}

/** Cột đứng chồng (vd kết quả theo đợt): cột cao = tổng, phần dưới màu xanh lục = đạt, số trên cột = tỉ lệ; bấm cột */
export function StackCols({ cols, legend = ['Đạt', 'Chưa đạt / chưa có kết quả'], onPick }: { cols: { key: string; label: string; sub?: string; a: number; b: number }[]
  legend?: [string, string]; onPick?: (key: string) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [bw, setBw] = useState(0)
  useLayoutEffect(() => {
    const el = box.current; if (!el) return
    const ro = new ResizeObserver(() => setBw(el.clientWidth)); ro.observe(el); setBw(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  const W = Math.max(240, bw || 420), H = 180, L = 30, B = 32, T = 16, R = 4
  const mx = Math.max(1, ...cols.map(c => c.a + c.b)), step = (W - L - R) / Math.max(1, cols.length), cw = Math.min(44, step * 0.56)
  const h = (v: number) => v / mx * (H - T - B), y0 = H - B
  const lab = (s: string) => s.length > Math.max(4, Math.floor(step / 6.5)) ? s.slice(0, Math.max(3, Math.floor(step / 6.5) - 1)) + '…' : s
  return <div ref={box} className="dash-chart dash-cols">
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={cols.map(c => `${c.label}: ${c.a}/${c.a + c.b}`).join(', ')}>
      {[...new Set([0, 0.5, 1].map(f => Math.round(mx * f)))].map(v => v / mx).map(f => <g key={f}><line x1={L} x2={W - R} y1={y0 - f * (H - T - B)} y2={y0 - f * (H - T - B)} className="dash-grid" /><text x={L - 4} y={y0 - f * (H - T - B) + 3} textAnchor="end">{Math.round(mx * f)}</text></g>)}
      {cols.map((c, i) => { const cx = L + (i + 0.5) * step, t = c.a + c.b
        return <g key={c.key} className={onPick ? 'dash-colg pick' : 'dash-colg'} onClick={onPick ? () => onPick(c.key) : undefined}>
          <title>{`${c.label}: ${c.a}/${t} ${legend[0].toLowerCase()}`}</title>
          <rect x={cx - step / 2} y={T} width={step} height={H - T} className="dash-colhit" />
          {c.b > 0 && <rect x={cx - cw / 2} y={y0 - h(t)} width={cw} height={h(c.b)} rx={2} fill={C_REST} />}
          {c.a > 0 && <rect x={cx - cw / 2} y={y0 - h(c.a)} width={cw} height={h(c.a)} rx={2} fill={C_GOOD} />}
          <text x={cx} y={y0 - h(t) - 4} textAnchor="middle" className="dash-colv">{t ? Math.round(c.a / t * 100) : 0}%</text>
          <text x={cx} y={H - 18} textAnchor="middle">{lab(c.label)}</text>
          {c.sub && <text x={cx} y={H - 5} textAnchor="middle">{c.sub}</text>}
        </g> })}
    </svg>
    <div className="dash-legend"><span><i style={{ background: C_GOOD }} />{legend[0]}</span><span><i style={{ background: C_REST }} />{legend[1]}</span><span>số trên cột: tỉ lệ {legend[0].toLowerCase()}</span></div>
  </div>
}

/** Thẻ số có thanh mảnh (31/12, thay vòng ở thẻ gói đào tạo, học liệu đào tạo để màn không quá nhiều vòng).
 *  Đầu thẻ: chấm màu (dot, vd màu gói) + tên + nhãn bên phải (badge). Thân: số phụ bên trái (lead, vd số trường) | "x/y đơn vị" + % + thanh mảnh.
 *  Đặt trong <MeterRow> để các thẻ chia đều hết hàng. */
export function MeterCard({ title, value, of, unit, sub, tone = 'good', dot, badge, lead, on, onClick }: { title: string; value: number; of: number; unit?: string; sub?: ReactNode
  tone?: Tone; dot?: string; badge?: ReactNode; lead?: { value: ReactNode; label: string }; on?: boolean; onClick?: () => void }) {
  const p = of ? Math.min(100, value / of * 100) : 0
  return <button type="button" className={'dash-meter' + (on ? ' on' : '')} aria-pressed={on} onClick={onClick}>
    <span className="dash-mh">{dot && <i style={{ background: dot }} />}<b title={title}>{title}</b>{badge}</span>
    <span className="dash-mbody">
      {lead && <span className="dash-mlead"><strong>{lead.value}</strong><small>{lead.label}</small></span>}
      <span className="dash-mmain">
        <span className="dash-mv">{of ? <><strong>{value.toLocaleString('vi-VN')}/{of.toLocaleString('vi-VN')}</strong><em>{Math.round(p)}%</em></> : <strong>{value.toLocaleString('vi-VN')}</strong>}</span>
        {of > 0 && <span className="dash-mb"><i style={{ width: `${p}%`, background: toneColor(tone) }} /></span>}
        <small>{of ? unit : (unit ?? '')}</small>
      </span>
    </span>
    {sub && <span className="dash-ms">{sub}</span>}
  </button>
}
/** Hàng thẻ MeterCard chia đều chiều ngang (tối đa 4 thẻ một hàng) */
export function MeterRow({ children, count, sel }: { children: ReactNode; count: number; sel?: boolean }) {
  return <div className={'dash-meters' + (sel ? ' sel' : '')} style={{ gridTemplateColumns: `repeat(${Math.max(1, Math.min(4, count))}, minmax(0, 1fr))` }}>{children}</div>
}
