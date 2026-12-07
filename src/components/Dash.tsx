// Thành phần chung cho các màn Tổng quan (phân hệ 1: KDI, Sở, Ban Giám hiệu, Giáo viên).
// Ô số (StatTiles), thanh phân bố / các bước (BarRows), thanh tiến độ có vạch kế hoạch (Progress), biểu đồ tuần (WeekChart),
// thẻ có tiêu đề + nút ⓘ (DashCard). CSS: index.css › "Tổng quan" (.dash-…), cỡ chữ theo --fz.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { InfoTip } from './InfoTip'

export type Tone = 'good' | 'warn' | 'bad' | undefined

export type Tile = { label: string; value: ReactNode; unit?: string; sub?: ReactNode; tone?: Tone; onClick?: () => void }
export function StatTiles({ items }: { items: Tile[] }) {
  return <div className="dash-tiles" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
    {items.map(t => {
      const body = <><small>{t.label}</small><span className="dash-tv"><b>{t.value}</b>{t.unit && <i>{t.unit}</i>}</span>{t.sub && <em>{t.sub}</em>}</>
      return t.onClick
        ? <button type="button" key={t.label} className={'dash-tile ' + (t.tone ?? '')} onClick={t.onClick}>{body}</button>
        : <div key={t.label} className={'dash-tile ' + (t.tone ?? '')}>{body}</div>
    })}
  </div>
}

/** Thẻ của màn Tổng quan: tiêu đề, chú thích trong nút ⓘ, phần bên phải tiêu đề (vd "Xem tất cả") */
export function DashCard({ title, info, right, children, className }: { title: string; info?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={'panel pdcard dash-card ' + (className ?? '')}>
    <h4>{title}{info && <InfoTip label="">{info}</InfoTip>}{right && <span className="dash-r">{right}</span>}</h4>
    {children}
  </section>
}

/** Hàng thanh ngang: mỗi hàng nhiều đoạn màu (phân bố) hoặc một đoạn (các bước); max = giá trị ứng với cả thanh */
export type BarRow = { key: string; label: string; parts: { v: number; color: string; title?: string }[]; right?: ReactNode; note?: ReactNode; onClick?: () => void; on?: boolean }
export function BarRows({ rows, max, legend }: { rows: BarRow[]; max: number; legend?: { label: string; color: string }[] }) {
  return <div className={'dash-bars' + (rows.some(r => r.on) ? ' sel' : '')}>
    {legend && <div className="dash-legend">{legend.map(l => <span key={l.label}><i style={{ background: l.color }} />{l.label}</span>)}</div>}
    {rows.map(r => {
      const inner = <>
        <span className="dash-bl" title={r.label}>{r.label}</span>
        <span className="dash-bt">{r.parts.map((p, i) => p.v > 0 && <i key={i} title={p.title} style={{ width: `${(p.v / Math.max(1, max)) * 100}%`, background: p.color }} />)}</span>
        <span className="dash-bv">{r.right}</span>
        <span className="dash-bn">{r.note}</span>
      </>
      return r.onClick ? <button type="button" key={r.key} className={'dash-br' + (r.on ? ' on' : '')} aria-pressed={!!r.on} onClick={r.onClick}>{inner}</button> : <div key={r.key} className="dash-br">{inner}</div>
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

/** Biểu đồ đường theo tuần: đã làm (liền) so với kế hoạch (nét đứt), % cộng dồn; dừng ở tuần hiện tại */
export function WeekChart({ plan, done, upto, labels = ['Đã dạy', 'Kế hoạch'], big }: { plan: number[]; done: number[]; upto: number; labels?: [string, string]; big?: boolean }) {
  // Vẽ theo đúng bề rộng khung (không phóng to cả hình khi thẻ rộng): đo bề rộng, chiều cao cố định
  const box = useRef<HTMLDivElement>(null)
  const [bw, setBw] = useState(0)
  useLayoutEffect(() => {
    const el = box.current; if (!el) return
    const ro = new ResizeObserver(() => setBw(el.clientWidth)); ro.observe(el); setBw(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  const n = Math.max(2, upto)
  const top = Math.max(10, Math.ceil(Math.max(...plan.slice(0, n), ...done.slice(0, n), 0) / 10) * 10)
  const W = Math.max(240, bw || (big ? 520 : 320)), H = big ? 200 : 150, L = 34, B = 18, T = 8
  const x = (i: number) => L + (i / (n - 1)) * (W - L - 6)
  const y = (v: number) => T + (1 - v / top) * (H - T - B)
  const path = (a: number[]) => a.slice(0, n).map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const ticks = [0, top / 2, top]
  return <div ref={box} className={'dash-chart' + (big ? ' big' : '')}>
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`${labels[0]} so với ${labels[1]} theo tuần`}>
      {ticks.map(t => <g key={t}><line x1={L} x2={W - 4} y1={y(t)} y2={y(t)} className="dash-grid" /><text x={L - 4} y={y(t) + 3} textAnchor="end">{t}%</text></g>)}
      {/* Nhãn tuần cuối canh theo mép phải để không bị cắt (điểm cuối sát mép khung) */}
      {[...new Set([1, Math.ceil(n / 2), n])].map(w => <text key={w} x={x(w - 1)} y={H - 4} textAnchor={w === n ? 'end' : 'middle'}>T{w}</text>)}
      <path d={path(plan)} className="dash-lplan" />
      <path d={path(done)} className="dash-ldone" />
    </svg>
    <div className="dash-legend"><span><i className="dash-kdone" />{labels[0]} {done[n - 1] ?? 0}%</span><span><i className="dash-kplan" />{labels[1]} {plan[n - 1] ?? 0}%</span></div>
  </div>
}
