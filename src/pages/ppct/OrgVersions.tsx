import { useState } from 'react'
import { trackLabel, TRACK_COLOR, type StemTrack } from '../../lib/stemTracks'
import { DataTable, type Col } from '../../components/DataTable'
import { DetailHead } from '../../components/DetailHead'
import type { PlanItem } from './lib'
import { itemKey, LaneList, readLayout, YearStrip } from './OrgPick'
import { fmtDay, type OrgPlan, type OrgVersion } from './org'

// Phiên bản phân phối theo trường (179, ảnh v36a / v36b): xem phiên bản cũ (chỉ xem) và so sánh hai phiên bản.

/** Một phiên bản để xem / so sánh: ảnh chụp đã ban hành, hoặc bản đang soạn (cur) */
export type VerSrc = { v: number; label: string; meta: Pick<OrgPlan, 'name' | 'weeks_hk1' | 'weeks_hk2' | 'periods_per_week' | 'rest_weeks' | 'note' | 'layout'>; items: PlanItem[] }
export const verOf = (x: OrgVersion): VerSrc => ({ v: x.version, label: `Phiên bản ${x.version}`, meta: x.meta, items: x.items })

const chip = (code: string) => <span className="progchip" style={{ background: TRACK_COLOR[code], color: '#fff' }}>{trackLabel(code)}</span>
const wk = (i?: PlanItem) => !i ? '—' : i.week_from === i.week_to ? `Tuần ${i.week_from}` : `Tuần ${i.week_from}–${i.week_to}`

/** Xem một phiên bản cũ: chỉ xem, cùng dạng Danh sách / Lịch như bản đang soạn */
export function VersionView({ grade, src, live, approvedAt, by, tracks, title, start, onBack, onCompare, onRestore, busy }: {
  start?: Date | null; grade: number; src: VerSrc; live: boolean; approvedAt: string; by: string; tracks: StemTrack[]; title: (i: PlanItem) => string
  onBack: () => void; onCompare: () => void
  /** Dùng lại phiên bản cũ: chép thành phiên bản đang soạn (chỉ có ở bản "Đã thay", khi người xem được sửa phân phối) */
  onRestore?: () => void; busy?: boolean
}) {
  const [view, setView] = useState<'list' | 'cal'>('list')
  const cal = { ...src.meta, rest_weeks: src.meta.rest_weeks ?? [] }
  const lay = readLayout(src.meta.layout)
  const vlay = lay.mode === 'parallel' ? lay : { mode: 'parallel' as const, tracks: Object.fromEntries([...new Set(src.items.map(i => i.track_code))].map(c => [c, { ppw: Math.max(1, Math.min(5, src.meta.periods_per_week)), ppt: 0, start: 1 }])) }
  const items = [...src.items].sort((a, b) => a.seq - b.seq)
  return <div className="pp pp-detail pp-tight">
    <div className="pp-head">
      <DetailHead back="Bản đang soạn" onBack={onBack} />
      <div className="pp-hname"><div className="pp-title"><h2>Khối {grade} · {src.label}</h2>
        <span className={'pp-pill ' + (live ? 'ok' : 'muted')}>{live ? 'Đang dùng' : 'Đã thay'}</span><span className="pp-pill muted">Chỉ xem</span></div>
        <div className="sub pp-hsub">{src.meta.name} · Ban hành {fmtDay(approvedAt)}{by ? ' · ' + by + ' duyệt' : ''}</div></div>
      <span className="pp-sp" />
      <div className="pp-actions">{!live && onRestore && <button type="button" className="primary" disabled={busy} onClick={onRestore}>↺ Dùng lại phiên bản này</button>}
        <button type="button" onClick={onCompare}>So sánh với bản đang soạn</button></div>
    </div>
    <div className="pp-vbar">
      {([['list', '☰ Danh sách'], ['cal', '▦ Lịch']] as ['list' | 'cal', string][]).map(([k, l]) =>
        <button type="button" key={k} className={'pp-v' + (view === k ? ' on' : '')} onClick={() => setView(k)}>{l}</button>)}
    </div>
    {view === 'list' ? <LaneList cal={cal} lay={vlay} items={items} tracks={tracks} title={title} q="" edit={false} start={start} onBlock={() => {}} />
      : <YearStrip cal={cal} lay={vlay} items={items} tracks={tracks} title={title} edit={false} start={start} onBlock={() => {}} />}
  </div>
}

type Row = { key: string; track: string; name: string; a?: PlanItem; b?: PlanItem; kind: 'add' | 'del' | 'move' | 'same' }
const KIND: Record<Row['kind'], [string, string]> = { add: ['Thêm', 'ok'], del: ['Bỏ', 'bad'], move: ['Dời tuần', 'info'], same: ['Giữ nguyên', 'muted'] }

/** So sánh hai phiên bản: đếm bài thêm / bỏ / dời tuần, bảng chỉ liệt kê bài có thay đổi */
export function VersionCompare({ grade, list, a0, b0, tracks, title, onBack }: {
  grade: number; list: VerSrc[]; a0: number; b0: number; tracks: StemTrack[]; title: (i: PlanItem) => string; onBack: () => void
}) {
  const [a, setA] = useState(a0)
  const [b, setB] = useState(b0)
  const [all, setAll] = useState(false)
  const A = list.find(x => x.v === a) ?? list[0], B = list.find(x => x.v === b) ?? list[0]
  const ma = new Map(A.items.map(i => [itemKey(i), i])), mb = new Map(B.items.map(i => [itemKey(i), i]))
  const ord = (c: string) => { const k = tracks.findIndex(t => t.code === c); return k < 0 ? 99 : k }
  const rows: Row[] = [...new Set([...ma.keys(), ...mb.keys()])].map(k => {
    const x = ma.get(k), y = mb.get(k); const i = (y ?? x)!
    const kind: Row['kind'] = !x ? 'add' : !y ? 'del' : x.week_from !== y.week_from || x.week_to !== y.week_to ? 'move' : 'same'
    return { key: k, track: i.track_code, name: title(i), a: x, b: y, kind }
  }).sort((p, q) => ord(p.track) - ord(q.track) || ((p.b ?? p.a)!.week_from - (q.b ?? q.a)!.week_from))
  const n = (k: Row['kind']) => rows.filter(r => r.kind === k).length
  const shown = all ? rows : rows.filter(r => r.kind !== 'same')
  const sel = (v: number, set: (n: number) => void, label: string) => <select value={v} aria-label={label} onChange={e => set(+e.target.value)}>
    {list.map(x => <option key={x.v} value={x.v}>{x.label}</option>)}</select>
  const cols: Col<Row>[] = [
    { key: 't', label: 'Loại', text: r => trackLabel(r.track), cell: r => chip(r.track) },
    { key: 'n', label: 'Chủ đề', fixed: true, text: r => r.name, cell: r => r.kind === 'del' ? <s className="sub">{r.name}</s> : r.name },
    { key: 'a', label: A.label, text: r => wk(r.a), cell: r => wk(r.a) },
    { key: 'b', label: B.label, text: r => wk(r.b), cell: r => r.kind === 'same' ? <span className="sub">{wk(r.b)}</span> : <b className="pp-cmp-b">{wk(r.b)}</b> },
    { key: 'k', label: 'Thay đổi', text: r => KIND[r.kind][0], cell: r => {
      const d = r.kind === 'move' && r.a && r.b ? r.b.week_from - r.a.week_from : 0
      return <span className={'pp-pill ' + KIND[r.kind][1]} style={{ marginLeft: 0 }}>{d ? `Dời ${Math.abs(d)} tuần ${d > 0 ? 'sau' : 'trước'}` : KIND[r.kind][0]}</span> } },
  ]
  return <div className="pp pp-detail pp-tight">
    <div className="pp-head">
      <DetailHead back="Bản đang soạn" onBack={onBack} />
      <div className="pp-hname"><div className="pp-title"><h2>So sánh phiên bản · Khối {grade}</h2></div></div>
      <span className="pp-sp" />
      <div className="pp-actions pp-cmp-sel">{sel(a, setA, 'Phiên bản cũ')}<span>với</span>{sel(b, setB, 'Phiên bản mới')}</div>
    </div>
    <div className="pp-cmp-sum">
      <div><b>{n('add')}</b> bài thêm</div><div><b>{n('del')}</b> bài bỏ</div><div><b>{n('move')}</b> bài dời tuần</div><div><b>{n('same')}</b> bài giữ nguyên</div>
      <span className="pp-sp" />
      <label className="pp-cmp-all"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} /> Hiện cả bài giữ nguyên</label>
    </div>
    <DataTable<Row> id="ppct-org-cmp" rows={shown} rowKey={r => r.key} cols={cols} noun="bài" simple noFoot
      empty={a === b ? 'Chọn hai phiên bản khác nhau để so sánh.' : 'Hai phiên bản giống nhau.'} />
  </div>
}
