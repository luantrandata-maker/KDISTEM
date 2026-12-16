// Thành phần chung cho các màn Tổng quan (phân hệ 1: KDI, Sở, Ban Giám hiệu, Giáo viên).
// Ô số (StatTiles), thanh phân bố / các bước (BarRows), thanh tiến độ có vạch kế hoạch (Progress), biểu đồ tuần (WeekChart),
// thẻ có tiêu đề + nút ⓘ (DashCard). CSS: index.css › "Tổng quan" (.dash-…), cỡ chữ theo --fz.
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { InfoTip } from './InfoTip'

export type Tone = 'good' | 'warn' | 'bad' | undefined

export type Tile = { label: string; value: ReactNode; unit?: string; sub?: ReactNode; tone?: Tone; onClick?: () => void }
export function StatTiles({ items }: { items: Tile[] }) {
  return <div className="dash-tiles" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
    {items.map(t => {
      const body = <><small>{t.label}</small><span className="dash-tv"><b>{t.value}</b>{t.unit && <i>{t.unit}</i>}</span>{t.sub && <em title={typeof t.sub === 'string' ? t.sub : undefined}>{t.sub}</em>}</>
      return t.onClick
        ? <button type="button" key={t.label} className={'dash-tile ' + (t.tone ?? '')} onClick={t.onClick}>{body}</button>
        : <div key={t.label} className={'dash-tile ' + (t.tone ?? '')}>{body}</div>
    })}
  </div>
}

/** Thẻ của màn Tổng quan: tiêu đề, chú thích trong nút ⓘ, phần bên phải tiêu đề (vd "Xem tất cả") */
export function DashCard({ id, title, info, right, children, className }: { id?: string; title: string; info?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return <section id={id} className={'panel pdcard dash-card ' + (className ?? '')}>
    <h4>{title}{info && <InfoTip label="">{info}</InfoTip>}{right && <span className="dash-r">{right}</span>}</h4>
    {children}
  </section>
}

/** Hàng thanh ngang: mỗi hàng nhiều đoạn màu (phân bố) hoặc một đoạn (các bước); max = giá trị ứng với cả thanh */
export type BarRow = { key: string; label: string; parts: { v: number; color: string; title?: string }[]; right?: ReactNode; note?: ReactNode; onClick?: () => void; on?: boolean
  /** Nút › cuối dòng mở chi tiết (16/12, vd lớp ở Tiến độ theo lớp); bấm thanh vẫn là lọc */
  more?: { label: string; onClick: () => void } }
/** legend: chú thích màu; có onClick thì thành nút lọc (count = số đếm, on = đang chọn, mục khác mờ) */
export type LegendItem = { label: string; color: string; count?: number; on?: boolean; onClick?: () => void }
export function BarRows({ rows, max, legend }: { rows: BarRow[]; max: number; legend?: LegendItem[] }) {
  const more = rows.some(r => r.more)
  return <div className={'dash-bars' + (rows.some(r => r.on) ? ' sel' : '') + (more ? ' more' : '')}>
    {legend && <div className={'dash-legend' + (legend.some(l => l.onClick) ? ' pick' : '') + (legend.some(l => l.on) ? ' sel' : '')}>{legend.map(l => { const x = <><i style={{ background: l.color }} />{l.label}{l.count != null && <b>{l.count}</b>}</>
      return l.onClick ? <button key={l.label} type="button" className={l.on ? 'on' : ''} aria-pressed={!!l.on} onClick={l.onClick}>{x}</button> : <span key={l.label}>{x}</span> })}</div>}
    {rows.map(r => {
      const inner = <>
        <span className="dash-bl" title={r.label}>{r.label}</span>
        <span className="dash-bt">{r.parts.map((p, i) => p.v > 0 && <i key={i} title={p.title} style={{ width: `${(p.v / Math.max(1, max)) * 100}%`, background: p.color }} />)}</span>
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
      {full && <span><i className="dash-kfut" />Cả năm học {n} tuần</span>}</div>
  </div>
}
