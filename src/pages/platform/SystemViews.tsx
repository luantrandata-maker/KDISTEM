import { Fragment, Suspense, lazy, useEffect, useMemo, useState, type ReactNode } from 'react'
import { trackName } from '../../lib/stemTracks'
import { supabase, fetchAll as fetchAllRows } from '../../lib/supabase'
import { useMultiFilters, MultiFilters, opts, type FilterDef } from '../../components/MultiFilters'
import { downloadXlsx, norm } from '../../lib/sheet'
import { Tabs } from '../teacher/common'
import { StatCards, type Stat as CardStat } from '../../components/StatCards'
import { DataTable, type Col as DCol } from '../../components/DataTable'
import { PageCorner } from '../../components/PageCorner'
import { HeadAction } from '../../components/PageFrame'
import { LessonList } from '../lessons/LessonList'
import type { RowAction } from '../../components/ProTools'
import { useGradeTree } from '../../components/GradeTree'
import { gradeList } from '../../components/Pickers'

// Màn xem toàn hệ thống cho cổng Quản trị nền tảng (KDI): gom dữ liệu của tất cả trường trên một trang,
// lọc theo Sở / tỉnh → trường, có bảng tổng hợp theo trường và danh sách chi tiết. Chỉ đọc
// (trừ phiếu bảo hành: KDI là bên tiếp nhận). Dữ liệu do RLS giới hạn trong cây tổ chức của người xem.

type Org = { id: string; name: string; code: string | null; type: string; parent_id: string | null; is_platform: boolean }
export type Row = Record<string, any> & { id: string; org_id: string }
type Col = { label: string; get: (r: Row) => ReactNode; text?: (r: Row) => string | number | null; wrap?: boolean }
type Stat = { label: string; get: (rows: Row[]) => number | string }
export type Spec = {
  table: string; select: string; order: string; asc?: boolean
  where?: (q: any) => any
  cols: Col[]; stats: Stat[]
  search: (r: Row) => string; searchHint: string
  status?: { get: (r: Row) => string; labels: Record<string, string>; tone?: Record<string, string> }
  noun: string; file: string; empty: string
  detail?: (r: Row, reload: () => void) => ReactNode
  /** Bộ lọc chọn nhiều (27/10): có facets thì Sở / tỉnh và Đơn vị cũng chọn được nhiều */
  facets?: { key: string; label: string; placeholder: string; get: (r: Row) => string | number | null | undefined; name?: (r: Row) => string; sort?: 'label' | 'desc'; hidden?: boolean }[]
  /** Thẻ tổng số riêng (thay cho hàng thẻ mặc định): items tính trên các dòng đã lọc; thẻ có k lọc danh sách theo fit[k].
   *  extra: dữ liệu phụ nạp một lần (vd. hoạt động nào đã được dùng trong bài giảng) */
  cards?: { items: (rows: Row[], extra: any) => CardStat[]; fit: Record<string, (r: Row, extra: any) => boolean>; extra?: () => Promise<any> }
  /** Khối của dòng: có thì danh sách có cây Khối bên trái */
  grades?: (r: Row) => number[]
  /** Dòng nạp thêm từ bảng khác (vd. bài giảng KDI trong kho học liệu), lọc theo đơn vị như dòng chính */
  more?: () => Promise<Row[]>
}
/** Khối lưu dạng chữ ("6, 7", "6–9") hoặc mảng số */
export const rowGrades = (g: unknown): number[] => Array.isArray(g) ? g.map(Number).filter(n => !isNaN(n)) : typeof g === 'string' ? gradeList(g) : typeof g === 'number' ? [g] : []

const PAGE = 1000, CAP = 20000, SHOW = 500
const REGION_TYPES = new Set(['department', 'province'])
const fmtDate = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString('vi-VN') : '')
const fmtTime = (d: string | null | undefined) => (d ? new Date(d).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '')
const maskPhone = (p: string | null | undefined) => (p ? p.replace(/^(\d{3})\d+(\d{3})$/, '$1••••$2') : '')
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) + '%' : '—')
const KEY = 'sysview.scope'

// ---------- Cây tổ chức: Sở / tỉnh của từng đơn vị ----------
export function useOrgs() {
  const [orgs, setOrgs] = useState<Org[]>([])
  useEffect(() => {
    fetchAllRows(() => supabase.from('organizations').select('id, name, code, type, parent_id, is_platform').order('name').order('id'))
      .then(({ data }) => setOrgs((data as Org[]) ?? []))
  }, [])
  return useMemo(() => {
    const byId = new Map(orgs.map(o => [o.id, o]))
    const regionOf = (id: string): Org | null => {
      for (let o = byId.get(id), n = 0; o && n < 10; o = o.parent_id ? byId.get(o.parent_id) : undefined, n++) if (REGION_TYPES.has(o.type)) return o
      return null
    }
    const regions = orgs.filter(o => REGION_TYPES.has(o.type) && !(o.parent_id && byId.get(o.parent_id) && REGION_TYPES.has(byId.get(o.parent_id)!.type)))
    return { orgs, byId, regionOf, regions, schools: orgs.filter(o => o.type === 'school') }
  }, [orgs])
}

async function moreRows(spec: Spec, ids: string[] | null) {
  if (!spec.more) return []
  const rs = await spec.more().catch(() => [] as Row[])
  return ids ? rs.filter(r => ids.includes(r.org_id)) : rs
}
async function fetchAll(spec: Spec, ids: string[] | null) {
  const out: Row[] = []
  for (let from = 0; from < CAP; from += PAGE) {
    let q: any = supabase.from(spec.table).select(spec.select).order(spec.order, { ascending: spec.asc ?? true }).range(from, from + PAGE - 1)
    if (ids) q = ids.length === 1 ? q.eq('org_id', ids[0]) : q.in('org_id', ids)
    if (spec.where) q = spec.where(q)
    const { data, error } = await q
    if (error) throw new Error(/schema cache|does not exist/i.test(error.message) ? 'Chưa có bảng dữ liệu này trên hệ thống.' : error.message)
    out.push(...((data as Row[]) ?? []))
    if (!data || data.length < PAGE) return { rows: [...out, ...await moreRows(spec, ids)], capped: false }
  }
  return { rows: [...out, ...await moreRows(spec, ids)], capped: true }
}

// onOpen: bấm một dòng để mở chi tiết (thay cho dòng mở rộng `detail`); actions: nút thêm ở thanh công cụ; reloadKey đổi → tải lại
// listFirst: mở sẵn kiểu Danh sách, cột Đơn vị đứng cuối (kho bài giảng / hoạt động: tên bài là chính)
export function SystemList({ spec, onOpen, actions, reloadKey = 0, listFirst, rowMenu }: { spec: Spec; onOpen?: (r: Row) => void; actions?: ReactNode; reloadKey?: number; listFirst?: boolean
  /** Nút ⋮ cuối dòng */
  rowMenu?: (r: Row) => RowAction[] }) {
  const { byId, regionOf, regions, orgs } = useOrgs()
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as { region?: string; org?: string } } catch { return {} } })()
  const [region0, setRegion] = useState(saved.region ?? '')
  const [org0, setOrg] = useState(saved.org ?? '')
  // Chế độ chọn nhiều (spec.facets): tỉnh, đơn vị và các thuộc tính dữ liệu
  const mf = useMultiFilters(), multi = !!spec.facets
  const regionsSel = multi ? mf.get('prov') : region0 ? [region0] : []
  const orgsSel = multi ? mf.get('org') : org0 ? [org0] : []
  const region = regionsSel.length === 1 ? regionsSel[0] : '', org = orgsSel.length === 1 ? orgsSel[0] : ''
  const [q, setQ] = useState('')
  const [st, setSt] = useState('all')
  const [view, setView] = useState<'sum' | 'list'>(saved.org || listFirst ? 'list' : 'sum')
  const [rows, setRows] = useState<Row[]>([])
  const [capped, setCapped] = useState(false)
  const [busy, setBusy] = useState(true)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const [card, setCard] = useState<string | null>(null)
  const [extra, setExtra] = useState<any>(null)
  useEffect(() => { spec.cards?.extra?.().then(setExtra).catch(() => setExtra(null)) }, [spec, tick, reloadKey])

  useEffect(() => { if (!multi) try { localStorage.setItem(KEY, JSON.stringify({ region: region0, org: org0 })) } catch { /* bỏ qua */ } }, [region0, org0])

  // Đơn vị trong phạm vi lọc (trường, và cả Sở/Phòng nếu dữ liệu thuộc cấp đó)
  // Có nút thêm (kho của KDI): cho chọn cả đơn vị KDI để xem riêng bài KDI soạn
  const inRegion = useMemo(() => orgs.filter(o => ((actions || listFirst) && !regionsSel.length ? true : !o.is_platform) && (!regionsSel.length || regionsSel.includes(regionOf(o.id)?.id ?? ''))), [orgs, regionsSel.join(), regionOf, !!actions, !!listFirst])
  const schoolsInRegion0 = inRegion.filter(o => o.type === 'school')
  const schoolsInRegion = schoolsInRegion0

  useEffect(() => {
    if (!orgs.length) return
    const ids = orgsSel.length ? orgsSel : regionsSel.length && inRegion.length <= 150 ? inRegion.map(o => o.id) : null
    setBusy(true); setErr('')
    fetchAll(spec, ids).then(r => {
      const keep = regionsSel.length && !ids ? r.rows.filter(x => regionsSel.includes(regionOf(x.org_id)?.id ?? '')) : r.rows
      setRows(keep); setCapped(r.capped)
    }).catch(e => { setErr(e.message); setRows([]) }).finally(() => setBusy(false))
  }, [orgs.length, regionsSel.join(), orgsSel.join(), tick, reloadKey])

  const reload = () => setTick(t => t + 1)
  const nameOf = (id: string) => byId.get(id)?.name ?? '—'
  const needle = norm(q.trim().toLowerCase())
  // Số trên thẻ và trên nút trạng thái chạy theo bộ lọc, ô tìm (thẻ đang chọn lọc thêm danh sách)
  const fitted = rows.filter(r => (spec.facets ?? []).every(fc => mf.has(fc.key, fc.get(r))) && (!needle || norm((spec.search(r) + ' ' + nameOf(r.org_id)).toLowerCase()).includes(needle)))
  const base = fitted.filter(r => st === 'all' || spec.status?.get(r) === st)
  const cardFit = card ? spec.cards?.fit[card] : undefined
  const shown0 = cardFit ? base.filter(r => cardFit(r, extra)) : base
  // Cây Khối (spec.grades, 09/12 bỏ tầng Cấp) lọc thêm danh sách chi tiết; trong bảng cây chạy theo Lọc theo cột / ô tìm (tree)
  const gt = useGradeTree('sys-' + spec.file, shown0, spec.grades ?? (() => []), undefined, true)
  const shown = spec.grades ? gt.filter(shown0) : shown0
  const groups = [...shown.reduce((m, r) => m.set(r.org_id, [...(m.get(r.org_id) ?? []), r]), new Map<string, Row[]>())]
    .sort((a, b) => b[1].length - a[1].length || nameOf(a[0]).localeCompare(nameOf(b[0]), 'vi'))
  const empty = schoolsInRegion.filter(s => !groups.some(([id]) => id === s.id))
  const count = (k: string) => fitted.filter(r => spec.status?.get(r) === k).length
  const regionName = (id: string) => regionOf(id)?.name ?? ''

  async function excel() {
    const cols = [{ key: 'org', label: 'Đơn vị', width: 30 }, { key: 'region', label: 'Sở / tỉnh', width: 24 },
      ...spec.cols.map((c, i) => ({ key: 'c' + i, label: c.label, width: 22 }))]
    await downloadXlsx(spec.file + '.xlsx', cols, shown.map(r => [nameOf(r.org_id), regionName(r.org_id),
      ...spec.cols.map(c => { const v = c.text ? c.text(r) : c.get(r); return typeof v === 'string' || typeof v === 'number' ? v : null })]))
  }
  const pickOrg = (id: string) => { if (multi) mf.set('org', id ? [id] : []); else setOrg(id); setView(id ? 'list' : 'sum'); setOpen(null) }
  const facetDefs: FilterDef[] = multi ? [
    { key: 'prov', label: 'Sở / tỉnh', placeholder: 'Toàn hệ thống', options: regions.map(r => [r.id, r.name] as [string, string]), onPick: () => mf.set('org', []) },
    { key: 'org', label: 'Đơn vị', placeholder: `Tất cả đơn vị (${schoolsInRegion.length} trường)`, options: inRegion.map(o => [o.id, (o.type === 'school' ? '' : '◆ ') + o.name + (o.is_platform ? ' (KDI)' : '')] as [string, string]),
      onPick: v => setView(v.length === 1 ? 'list' : 'sum') },
    ...spec.facets!.map(fc => ({ key: fc.key, label: fc.label, placeholder: fc.placeholder, hidden: fc.hidden, options: opts(rows.map(r => [fc.get(r), fc.name ? fc.name(r) : String(fc.get(r) ?? '')]), fc.sort ?? 'label') })),
  ] : []
  // Bảng mới (15/11): một dòng công cụ. Sở / tỉnh, đơn vị, trạng thái lọc bằng ô tìm và lọc cột của bảng;
  // bấm tên đơn vị để xem riêng đơn vị đó (chip để quay lại). Chỉ khi dữ liệu quá nhiều mới hiện ô chọn Sở / tỉnh.
  const orgCol = { key: 'org', label: 'Đơn vị', text: (r: Row) => nameOf(r.org_id), cell: (r: Row) => <small>{nameOf(r.org_id)}</small> }
  const tLeft = multi ? <MultiFilters defs={facetDefs} f={mf} /> : org ? <button type="button" className="chipbtn on" onClick={() => pickOrg('')} title="Bỏ chọn, xem tất cả đơn vị">{nameOf(org)} ✕</button>
    : capped || region0 ? <select value={region0} onChange={e => { setRegion(e.target.value); pickOrg('') }} aria-label="Chọn Sở hoặc tỉnh">
      <option value="">Toàn hệ thống</option>
      {regions.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
    </select> : undefined
  const xl = <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
  const tRight = <span className="sysright">
    {!org && <span className="segmented viewtoggle" role="group" aria-label="Kiểu xem">{([['sum', 'Theo đơn vị'], ['list', 'Danh sách']] as const).map(([k, l]) =>
      <button key={k} type="button" className={view === k ? 'on' : ''} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}</span>}
    {!listFirst && <button type="button" className="tsq" onClick={excel} disabled={!shown.length} title="Xuất Excel" aria-label="Xuất Excel">{xl}</button>}
    {actions}
  </span>

  return (
    <>
      {spec.cards ? <StatCards active={card} onPick={setCard} items={busy ? spec.cards.items([], extra).map(c => ({ ...c, value: '…', sub: undefined })) : spec.cards.items(base, extra)} />
        : <StatCards items={[
          { icon: 'layers', value: busy ? '…' : shown.length.toLocaleString('vi-VN'), label: spec.noun,
            sub: org || busy ? undefined : `${groups.filter(([id]) => !byId.get(id)?.is_platform).length}/${schoolsInRegion.length} trường có dữ liệu` },
          ...spec.stats.slice(0, 3).map(x => { const v = busy ? '…' : x.get(shown); return { icon: 'chart', value: typeof v === 'number' ? v.toLocaleString('vi-VN') : v, label: x.label } }),
        ]} />}

      {spec.detail && <div className="bar sysbar">
        {multi ? <span className="tools">{spec.status && <>
        <button className={'chipbtn' + (st === 'all' ? ' on' : '')} onClick={() => setSt('all')}>Tất cả ({fitted.length})</button>
        {Object.entries(spec.status.labels).map(([k, l]) => count(k) > 0 && <button key={k} className={'chipbtn' + (st === k ? ' on' : '')} onClick={() => setSt(k)}>{l} ({count(k)})</button>)}
          <span className="tooldiv" aria-hidden="true" /></>}
          <MultiFilters defs={facetDefs} f={mf} />
          <input className="search" style={{ margin: 0, minWidth: 200 }} type="search" placeholder={spec.searchHint} value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm kiếm" /></span>
        : <span className="tools">
{spec.status && <>
        <button className={'chipbtn' + (st === 'all' ? ' on' : '')} onClick={() => setSt('all')}>Tất cả ({fitted.length})</button>
        {Object.entries(spec.status.labels).map(([k, l]) => count(k) > 0 && <button key={k} className={'chipbtn' + (st === k ? ' on' : '')} onClick={() => setSt(k)}>{l} ({count(k)})</button>)}
          <span className="tooldiv" aria-hidden="true" /></>}
          <label className="pickfield"><span>Sở / tỉnh</span>
            <select value={region0} onChange={e => { setRegion(e.target.value); pickOrg('') }} aria-label="Chọn Sở hoặc tỉnh">
              <option value="">Toàn hệ thống</option>
              {regions.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select></label>
          <label className="pickfield"><span>Đơn vị</span>
            <select value={org0} onChange={e => pickOrg(e.target.value)} aria-label="Chọn trường hoặc đơn vị">
              <option value="">Tất cả ({schoolsInRegion.length} trường)</option>
              {inRegion.map(o => <option key={o.id} value={o.id}>{o.type === 'school' ? '' : '◆ '}{o.name}{o.is_platform ? ' (KDI)' : ''}</option>)}
            </select></label>
          <input className="search" style={{ margin: 0, minWidth: 220 }} type="search" placeholder={spec.searchHint} value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm kiếm" />
        </span>}
        <span className="tools">
          {!org && <span className="segmented viewtoggle" role="group" aria-label="Kiểu xem">{([['sum', 'Theo đơn vị'], ['list', 'Danh sách']] as const).map(([k, l]) =>
            <button key={k} type="button" className={view === k ? 'on' : ''} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}</span>}
          <button onClick={excel} disabled={!shown.length}>Xuất Excel</button>
          {actions}
        </span>
      </div>}


      {err && <p className="msg">{err}</p>}
      {capped && <p className="msg">Đang hiện {CAP.toLocaleString('vi-VN')} dòng đầu. Chọn Sở / tỉnh hoặc trường để xem đủ.</p>}
      {busy && spec.detail && <p className="sub">Đang tải…</p>}

      {!spec.detail && !org && view === 'sum' && <DataTable id={'sys-sum-' + spec.file} rowKey={r => r.id} left={tLeft} right={tRight}
        rows={busy ? [] : [...groups.map(([id, list]) => ({ id, list })), ...empty.map(o => ({ id: o.id, list: null as Row[] | null }))]}
        empty={busy ? 'Đang tải…' : spec.empty} cols={[
          { key: 'org', label: 'Đơn vị', fixed: true, text: r => nameOf(r.id), cell: r => <button className="namelink" onClick={() => pickOrg(r.id)}>{nameOf(r.id)}</button> },
          { key: 'region', label: 'Sở / tỉnh', text: r => regionName(r.id), cell: r => <small>{regionName(r.id)}</small> },
          { key: 'n', label: spec.noun, cell: r => r.list ? <b>{r.list.length.toLocaleString('vi-VN')}</b> : '0' },
          ...spec.stats.map(st => ({ key: 's_' + st.label, label: st.label, cell: (r: { id: string; list: Row[] | null }) => { if (!r.list) return '—'; const v = st.get(r.list); return typeof v === 'number' ? v.toLocaleString('vi-VN') : v } })),
        ] as DCol<{ id: string; list: Row[] | null }>[]} />}

      {(org || view === 'list') && !spec.detail && <DataTable id={'sys-' + spec.file} rows={busy ? [] : spec.grades ? shown0 : shown.slice(0, SHOW)} rowKey={r => r.id} onRow={onOpen} rowMenu={rowMenu} left={tLeft} right={tRight}
        tree={spec.grades && shown0.length ? gt.table : undefined} empty={busy ? 'Đang tải…' : rows.length ? 'Không có dòng phù hợp bộ lọc.' : spec.empty}
        cols={[...(!org && !listFirst ? [orgCol] : []),
          ...spec.cols.map((c, i) => {
            // Cột chỉ có nội dung dựng sẵn (không phải chữ) thì không có ô lọc
            const plain = !!c.text || (shown0.length > 0 && ['string', 'number'].includes(typeof c.get(shown0[0])))
            return { key: 'c_' + c.label, label: c.label, fixed: i === 0, cell: c.get,
              text: plain ? (r: Row) => { const v = c.text ? c.text(r) : c.get(r); return typeof v === 'string' || typeof v === 'number' ? String(v) : '' } : undefined }
          }), ...(!org && listFirst ? [orgCol] : [])] as DCol<Row>[]} />}
      {!busy && (org || view === 'list') && !spec.detail && !spec.grades && shown.length > SHOW && <p className="sub">Hiện {SHOW}/{shown.length.toLocaleString('vi-VN')} dòng. Xuất Excel để có đủ, hoặc lọc thêm.</p>}
      {!busy && (org || view === 'list') && spec.detail && <>
        <div className="wrap"><table className="systable">
          <thead><tr>{!org && <th>Đơn vị</th>}{spec.cols.map(c => <th key={c.label}>{c.label}</th>)}</tr></thead>
          <tbody>
            {shown.slice(0, SHOW).map(r => <Fragment key={r.id}>
              <tr className={spec.detail || onOpen ? 'clickrow' : ''} title={onOpen ? 'Bấm để xem chi tiết' : undefined}
                onClick={onOpen ? () => onOpen(r) : spec.detail ? () => setOpen(open === r.id ? null : r.id) : undefined}>
                {!org && <td><small>{nameOf(r.org_id)}</small></td>}
                {spec.cols.map(c => <td key={c.label} style={c.wrap ? { whiteSpace: 'normal', maxWidth: 320 } : undefined}>{c.get(r)}</td>)}
              </tr>
              {open === r.id && spec.detail && <tr><td colSpan={spec.cols.length + (org ? 0 : 1)}>{spec.detail(r, reload)}</td></tr>}
            </Fragment>)}
            {!shown.length && <tr><td colSpan={spec.cols.length + (org ? 0 : 1)}>{rows.length ? 'Không có dòng phù hợp bộ lọc.' : spec.empty}</td></tr>}
          </tbody>
        </table></div>
        {shown.length > SHOW && <p className="sub">Hiện {SHOW}/{shown.length.toLocaleString('vi-VN')} dòng. Xuất Excel để có đủ, hoặc lọc thêm.</p>}
      </>}
    </>
  )
}

// ---------- Định nghĩa từng màn ----------
const pill = (label: string, tone = '') => <span className={'pill ' + tone}>{label}</span>
const stPill = (labels: Record<string, string>, tone: Record<string, string>) => (s: string) => pill(labels[s] ?? s, tone[s] ?? '')

const W_ST: Record<string, string> = { draft: 'Nháp', new: 'Mới', accepted: 'Đã tiếp nhận', waiting_parts: 'Chờ phụ kiện', processing: 'Đang xử lý', resolved: 'Đã xử lý', rejected: 'Từ chối', closed: 'Đóng' }
const W_TONE: Record<string, string> = { new: 'maintenance', accepted: 'maintenance', waiting_parts: 'maintenance', processing: 'maintenance', resolved: 'active', rejected: 'inactive', closed: '' }
const W_OPEN = ['new', 'accepted', 'waiting_parts', 'processing']

function WarrantyDetail({ r, reload }: { r: Row; reload: () => void }) {
  const [msg, setMsg] = useState('')
  async function patch(v: Record<string, unknown>) {
    const { error } = await supabase.from('warranty_tickets').update(v).eq('id', r.id)
    if (error) setMsg(error.message); else { setMsg(''); reload() }
  }
  return <div className="formgrid">
    <label className="field"><span>Trạng thái</span><select value={r.status} onChange={e => patch({ status: e.target.value })}>{Object.entries(W_ST).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
    <label className="field"><span>KDI tiếp nhận</span><select value={r.provider_status ?? 'pending'} onChange={e => patch({ provider_status: e.target.value })}><option value="pending">Chờ tiếp nhận</option><option value="accepted">Đã tiếp nhận</option></select></label>
    <label className="field"><span>Kỹ thuật viên phụ trách</span><input defaultValue={r.technician ?? ''} onBlur={e => e.target.value !== (r.technician ?? '') && patch({ technician: e.target.value || null })} /></label>
    {msg && <p className="msg">{msg}</p>}
  </div>
}

export const WARRANTY: Spec = {
  table: 'warranty_tickets', order: 'created_at', asc: false,
  select: 'id, org_id, code, description, status, created_at, provider_status, technician, equipment_units(serial, equipment_types(name))',
  where: q => q.neq('status', 'draft'),
  cols: [
    { label: 'Mã phiếu', get: r => <b>{r.code}</b>, text: r => r.code },
    { label: 'Thiết bị', get: r => <>{r.equipment_units?.equipment_types?.name}<br /><small>{r.equipment_units?.serial}</small></>, text: r => `${r.equipment_units?.equipment_types?.name ?? ''} ${r.equipment_units?.serial ?? ''}`.trim() },
    { label: 'Mô tả sự cố', get: r => r.description, wrap: true },
    { label: 'KDI tiếp nhận', get: r => pill(r.provider_status === 'accepted' ? 'Đã tiếp nhận' : 'Chờ tiếp nhận', r.provider_status === 'accepted' ? 'active' : 'maintenance'), text: r => (r.provider_status === 'accepted' ? 'Đã tiếp nhận' : 'Chờ tiếp nhận') },
    { label: 'KTV', get: r => r.technician ?? <small>Chưa phân công</small>, text: r => r.technician },
    { label: 'Ngày báo', get: r => fmtDate(r.created_at) },
    { label: 'Trạng thái', get: r => stPill(W_ST, W_TONE)(r.status), text: r => W_ST[r.status] },
  ],
  stats: [
    { label: 'Chờ KDI tiếp nhận', get: rs => rs.filter(r => r.provider_status !== 'accepted' && W_OPEN.includes(r.status)).length },
    { label: 'Chưa xử lý xong', get: rs => rs.filter(r => W_OPEN.includes(r.status)).length },
    { label: 'Đã xử lý', get: rs => rs.filter(r => r.status === 'resolved' || r.status === 'closed').length },
  ],
  status: { get: r => r.status, labels: W_ST }, search: r => `${r.code} ${r.description} ${r.equipment_units?.serial ?? ''} ${r.technician ?? ''}`,
  searchHint: 'Mã phiếu, sự cố, serial, KTV…', noun: 'Phiếu bảo hành', file: 'bao-hanh-toan-he-thong', empty: 'Chưa có phiếu bảo hành nào.',
  detail: (r, reload) => <WarrantyDetail r={r} reload={reload} />,
}

export const BUILDINGS: Spec = {
  table: 'buildings', order: 'name', select: 'id, org_id, name, note, floors(id, name)',
  cols: [
    { label: 'Tòa nhà', get: r => <b>{r.name}</b>, text: r => r.name },
    { label: 'Số tầng', get: r => r.floors?.length ?? 0 },
    { label: 'Các tầng', get: r => (r.floors ?? []).map((f: any) => f.name).join(', '), wrap: true },
    { label: 'Ghi chú', get: r => r.note ?? '', wrap: true },
  ],
  stats: [{ label: 'Tầng', get: rs => rs.reduce((s, r) => s + (r.floors?.length ?? 0), 0) }],
  search: r => `${r.name} ${r.note ?? ''}`, searchHint: 'Tên tòa nhà…', noun: 'Tòa nhà', file: 'toa-nha-toan-he-thong', empty: 'Chưa có trường nào khai báo tòa nhà.',
}
const SESSION: Record<string, string> = { morning: 'Sáng', afternoon: 'Chiều', evening: 'Tối' }
export const PERIODS: Spec = {
  table: 'period_configs', order: 'starts_at', select: 'id, org_id, name, session, starts_at, ends_at',
  cols: [
    { label: 'Tiết', get: r => <b>{r.name}</b>, text: r => r.name },
    { label: 'Buổi', get: r => SESSION[r.session] ?? r.session ?? '' },
    { label: 'Bắt đầu', get: r => (r.starts_at ?? '').slice(0, 5) },
    { label: 'Kết thúc', get: r => (r.ends_at ?? '').slice(0, 5) },
  ],
  stats: [{ label: 'Tiết buổi sáng', get: rs => rs.filter(r => r.session === 'morning').length }, { label: 'Tiết buổi chiều', get: rs => rs.filter(r => r.session === 'afternoon').length }],
  search: r => r.name, searchHint: 'Tên tiết…', noun: 'Tiết học', file: 'tiet-hoc-toan-he-thong', empty: 'Chưa có trường nào cấu hình tiết học.',
}

export const TEACHERS: Spec = {
  table: 'teachers', order: 'full_name', select: 'id, org_id, full_name, email, subject, grade, status, profile_id',
  cols: [
    { label: 'Họ tên', get: r => <b>{r.full_name}</b>, text: r => r.full_name },
    { label: 'Email', get: r => r.email ?? '' },
    { label: 'Bộ môn', get: r => r.subject ?? '' },
    { label: 'Khối', get: r => r.grade ?? '' },
    { label: 'Tài khoản', get: r => pill(r.profile_id ? 'Đã kích hoạt' : 'Chưa có', r.profile_id ? 'active' : ''), text: r => (r.profile_id ? 'Đã kích hoạt' : 'Chưa có') },
    { label: 'Trạng thái', get: r => pill(r.status === 'active' ? 'Đang dạy' : 'Ngừng', r.status === 'active' ? 'active' : 'inactive'), text: r => (r.status === 'active' ? 'Đang dạy' : 'Ngừng') },
  ],
  stats: [
    { label: 'Đang dạy', get: rs => rs.filter(r => r.status === 'active').length },
    { label: 'Đã có tài khoản', get: rs => pct(rs.filter(r => r.profile_id).length, rs.length) },
  ],
  status: { get: r => r.status, labels: { active: 'Đang dạy', inactive: 'Ngừng' } },
  search: r => `${r.full_name} ${r.email ?? ''} ${r.subject ?? ''}`, searchHint: 'Tên, email, bộ môn…', noun: 'Giáo viên', file: 'giao-vien-toan-he-thong', empty: 'Chưa có giáo viên.',
}

export const TEACHING: Spec = {
  table: 'teaching_assignments', order: 'subject',
  select: 'id, org_id, subject, teacher_id, class_id, teachers(full_name), classes(name, grade), academic_years(name, term)',
  cols: [
    { label: 'Giáo viên', get: r => <b>{r.teachers?.full_name}</b>, text: r => r.teachers?.full_name },
    { label: 'Môn', get: r => r.subject ?? '' },
    { label: 'Lớp', get: r => r.classes?.name ?? '' },
    { label: 'Năm học', get: r => (r.academic_years ? `${r.academic_years.name} · ${r.academic_years.term}` : '') },
  ],
  stats: [
    { label: 'Giáo viên được phân công', get: rs => new Set(rs.map(r => r.teacher_id)).size },
    { label: 'Lớp có phân công', get: rs => new Set(rs.map(r => r.class_id)).size },
  ],
  search: r => `${r.teachers?.full_name ?? ''} ${r.subject ?? ''} ${r.classes?.name ?? ''}`, searchHint: 'Giáo viên, môn, lớp…', noun: 'Phân công', file: 'phan-cong-toan-he-thong', empty: 'Chưa có phân công giảng dạy.',
}

const S_ST: Record<string, string> = { studying: 'Đang học', transferred: 'Chuyển trường', graduated: 'Đã tốt nghiệp' }
export const STUDENTS: Spec = {
  table: 'students', order: 'full_name', select: 'id, org_id, full_name, student_code, status, profile_id, classes(name, grade)',
  cols: [
    { label: 'Mã HS', get: r => r.student_code ?? '' },
    { label: 'Họ tên', get: r => <b>{r.full_name}</b>, text: r => r.full_name },
    { label: 'Lớp', get: r => r.classes?.name ?? '' },
    { label: 'Tài khoản', get: r => pill(r.profile_id ? 'Đã có' : 'Chưa có', r.profile_id ? 'active' : ''), text: r => (r.profile_id ? 'Đã có' : 'Chưa có') },
    { label: 'Trạng thái', get: r => stPill(S_ST, { studying: 'active', transferred: 'maintenance', graduated: '' })(r.status), text: r => S_ST[r.status] ?? r.status },
  ],
  stats: [
    { label: 'Đang học', get: rs => rs.filter(r => r.status === 'studying').length },
    { label: 'Đã có tài khoản', get: rs => pct(rs.filter(r => r.profile_id).length, rs.length) },
  ],
  status: { get: r => r.status, labels: S_ST },
  search: r => `${r.full_name} ${r.student_code ?? ''} ${r.classes?.name ?? ''}`, searchHint: 'Tên, mã học sinh, lớp…', noun: 'Học sinh', file: 'hoc-sinh-toan-he-thong', empty: 'Chưa có học sinh.',
}

export const GUARDIANS: Spec = {
  table: 'guardians', order: 'created_at', asc: false,
  select: 'id, org_id, full_name, relation, phone, profile_id, receive_alerts, students(full_name, student_code, classes(name))',
  cols: [
    { label: 'Phụ huynh', get: r => <b>{r.full_name}</b>, text: r => r.full_name },
    { label: 'Quan hệ', get: r => r.relation ?? '' },
    { label: 'Điện thoại', get: r => maskPhone(r.phone) },
    { label: 'Học sinh', get: r => <>{r.students?.full_name}<br /><small>{r.students?.classes?.name}</small></>, text: r => r.students?.full_name },
    { label: 'Cổng phụ huynh', get: r => pill(r.profile_id ? 'Đã kích hoạt' : 'Chưa', r.profile_id ? 'active' : ''), text: r => (r.profile_id ? 'Đã kích hoạt' : 'Chưa') },
    { label: 'Nhận cảnh báo', get: r => (r.receive_alerts ? 'Có' : 'Tắt') },
  ],
  stats: [
    { label: 'Đã kích hoạt cổng PH', get: rs => pct(rs.filter(r => r.profile_id).length, rs.length) },
    { label: 'Nhận cảnh báo vắng', get: rs => rs.filter(r => r.receive_alerts).length },
    { label: 'Học sinh có PH', get: rs => new Set(rs.map(r => r.students?.student_code ?? r.id)).size },
  ],
  search: r => `${r.full_name} ${r.students?.full_name ?? ''} ${r.students?.student_code ?? ''}`, searchHint: 'Tên phụ huynh, học sinh…', noun: 'Phụ huynh', file: 'phu-huynh-toan-he-thong', empty: 'Chưa có phụ huynh nào được khai báo.',
}

const AP_ST: Record<string, string> = { draft: 'Nháp', pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Từ chối' }
const AP_TONE: Record<string, string> = { pending: 'maintenance', approved: 'active', rejected: 'inactive' }
export const EDUPLAN: Spec = {
  table: 'education_plans', order: 'grade', select: 'id, org_id, subject, grade, stem_periods, status, teachers(full_name)',
  cols: [
    { label: 'Giáo viên', get: r => <b>{r.teachers?.full_name}</b>, text: r => r.teachers?.full_name },
    { label: 'Môn', get: r => r.subject ?? '' },
    { label: 'Khối', get: r => r.grade ?? '' },
    { label: 'Tiết STEM', get: r => r.stem_periods ?? 0 },
    { label: 'Trạng thái', get: r => stPill(AP_ST, AP_TONE)(r.status), text: r => AP_ST[r.status] },
  ],
  stats: [
    { label: 'Tổng tiết STEM', get: rs => rs.reduce((s, r) => s + (r.stem_periods ?? 0), 0) },
    { label: 'Chờ duyệt', get: rs => rs.filter(r => r.status === 'pending').length },
    { label: 'Đã duyệt', get: rs => pct(rs.filter(r => r.status === 'approved').length, rs.length) },
  ],
  status: { get: r => r.status, labels: AP_ST },
  search: r => `${r.teachers?.full_name ?? ''} ${r.subject ?? ''}`, searchHint: 'Giáo viên, môn…', noun: 'Kế hoạch', file: 'ke-hoach-giao-duc-toan-he-thong', empty: 'Chưa có kế hoạch giáo dục.',
}

const R_ST: Record<string, string> = { pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Từ chối' }
export const REGISTRATIONS: Spec = {
  table: 'stem_registrations', order: 'on_date', asc: false,
  select: 'id, org_id, on_date, topic, program, status, created_at, teachers(full_name), classes(name), stem_rooms(name), period_configs(name)',
  cols: [
    { label: 'Ngày dạy', get: r => <><b>{fmtDate(r.on_date)}</b><br /><small>{r.period_configs?.name}</small></>, text: r => fmtDate(r.on_date) },
    { label: 'Giáo viên', get: r => r.teachers?.full_name ?? '' },
    { label: 'Lớp', get: r => r.classes?.name ?? '' },
    { label: 'Chủ đề', get: r => <>{r.topic}{r.program && <><br /><small>{trackName(r.program)}</small></>}</>, text: r => r.topic, wrap: true },
    { label: 'Phòng', get: r => r.stem_rooms?.name ?? '' },
    { label: 'Trạng thái', get: r => stPill(R_ST, AP_TONE)(r.status), text: r => R_ST[r.status] },
  ],
  stats: [
    { label: 'Chờ duyệt', get: rs => rs.filter(r => r.status === 'pending').length },
    { label: 'Chờ quá 3 ngày', get: rs => rs.filter(r => r.status === 'pending' && Date.now() - +new Date(r.created_at) > 3 * 864e5).length },
    { label: 'Tỉ lệ duyệt', get: rs => pct(rs.filter(r => r.status === 'approved').length, rs.filter(r => r.status !== 'pending').length) },
  ],
  status: { get: r => r.status, labels: R_ST },
  search: r => `${r.topic ?? ''} ${r.teachers?.full_name ?? ''} ${r.classes?.name ?? ''}`, searchHint: 'Chủ đề, giáo viên, lớp…', noun: 'Đăng ký', file: 'dang-ky-day-stem-toan-he-thong', empty: 'Chưa có đăng ký dạy STEM.',
}

const H_ST: Record<string, string> = { draft: 'Nháp', open: 'Đang mở', closed: 'Đã đóng' }
export const HOMEWORK: Spec = {
  table: 'assignment_overview', order: 'created_at', asc: false,
  select: 'id, org_id, title, kind, subject, class_name, due_at, status, target_count, submitted_count, graded_count, late_count',
  cols: [
    { label: 'Bài tập', get: r => <b>{r.title}</b>, text: r => r.title, wrap: true },
    { label: 'Lớp', get: r => r.class_name ?? '' },
    { label: 'Môn', get: r => r.subject ?? '' },
    { label: 'Hạn nộp', get: r => fmtTime(r.due_at) },
    { label: 'Đã nộp', get: r => `${r.submitted_count ?? 0}/${r.target_count ?? 0}` },
    { label: 'Đã chấm', get: r => `${r.graded_count ?? 0}/${r.submitted_count ?? 0}` },
    { label: 'Trạng thái', get: r => stPill(H_ST, { open: 'active', closed: '' })(r.status), text: r => H_ST[r.status] },
  ],
  stats: [
    { label: 'Tỉ lệ nộp', get: rs => pct(rs.reduce((s, r) => s + Number(r.submitted_count ?? 0), 0), rs.reduce((s, r) => s + Number(r.target_count ?? 0), 0)) },
    { label: 'Tỉ lệ đã chấm', get: rs => pct(rs.reduce((s, r) => s + Number(r.graded_count ?? 0), 0), rs.reduce((s, r) => s + Number(r.submitted_count ?? 0), 0)) },
    { label: 'Bài nộp chờ chấm', get: rs => rs.reduce((s, r) => s + Math.max(0, Number(r.submitted_count ?? 0) - Number(r.graded_count ?? 0)), 0) },
  ],
  status: { get: r => r.status, labels: H_ST },
  search: r => `${r.title} ${r.class_name ?? ''} ${r.subject ?? ''}`, searchHint: 'Tên bài, lớp, môn…', noun: 'Bài tập', file: 'bai-tap-toan-he-thong', empty: 'Chưa có bài tập.',
}

export const CURRICULUM: Spec = {
  table: 'curriculum_books', order: 'grade', select: 'id, org_id, grade, subject, title, total_periods, year_name, program_id, edu_programs(title)',
  facets: [
    { key: 'year', label: 'Năm học', placeholder: 'Tất cả năm học', get: r => r.year_name, sort: 'desc' },
    { key: 'prog', label: 'Chương trình', placeholder: 'Tất cả chương trình', get: r => r.program_id, name: r => r.edu_programs?.title ?? 'Chương trình khác', hidden: true },
    { key: 'subj', label: 'Môn', placeholder: 'Tất cả môn', get: r => r.subject, hidden: true },
    { key: 'grade', label: 'Khối', placeholder: 'Tất cả khối', get: r => r.grade, name: r => `Khối ${r.grade}`, hidden: true },
  ],
  cols: [
    { label: 'Năm học', get: r => r.year_name ?? '' },
    { label: 'Khối', get: r => r.grade ?? '' },
    { label: 'Môn', get: r => r.subject ?? '' },
    { label: 'Sách / tài liệu', get: r => <b>{r.title}</b>, text: r => r.title, wrap: true },
    { label: 'Số tiết', get: r => r.total_periods ?? 0 },
  ],
  stats: [{ label: 'Tổng số tiết', get: rs => rs.reduce((s, r) => s + (r.total_periods ?? 0), 0) }, { label: 'Môn', get: rs => new Set(rs.map(r => r.subject)).size }],
  search: r => `${r.title} ${r.subject ?? ''}`, searchHint: 'Tên sách, môn…', noun: 'Đầu sách', file: 'phan-phoi-chuong-trinh-toan-he-thong', empty: 'Chưa có phân phối chương trình.',
}

const L_ST: Record<string, string> = { draft: 'Nháp', editing: 'Đang soạn', published: 'Đã xuất bản', archived: 'Đã thu hồi', pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Bị trả lại' }
export const LESSONS: Spec = {
  table: 'lesson_plans', order: 'updated_at', asc: false,
  select: 'id, org_id, title, subject, grades, program, status, is_template, from_package, updated_at, teachers(full_name)',
  grades: r => rowGrades(r.grades),
  cols: [
    { label: 'Bài giảng', get: r => <><b>{r.title}</b>{r.is_template && <> {pill('Mẫu')}</>}</>, text: r => r.title, wrap: true },
    { label: 'Môn · khối', get: r => [r.subject, r.grades].filter(Boolean).join(' · ') },
    { label: 'Chương trình', get: r => r.program ?? '' },
    { label: 'Giáo viên', get: r => r.teachers?.full_name ?? <small>—</small>, text: r => r.teachers?.full_name },
    { label: 'Trạng thái', get: r => stPill(L_ST, { published: 'active', approved: 'active', editing: 'maintenance', pending: 'maintenance', rejected: 'inactive' })(r.status), text: r => L_ST[r.status] },
    { label: 'Cập nhật', get: r => fmtDate(r.updated_at) },
  ],
  stats: [
    { label: 'Đã xuất bản', get: rs => rs.filter(r => r.status === 'published').length },
    { label: 'Từ gói STEM', get: rs => rs.filter(r => r.from_package).length },
    { label: 'Giáo viên soạn', get: rs => new Set(rs.map(r => r.teachers?.full_name).filter(Boolean)).size },
  ],
  status: { get: r => r.status, labels: L_ST },
  search: r => `${r.title} ${r.subject ?? ''} ${r.teachers?.full_name ?? ''}`, searchHint: 'Tên bài, môn, giáo viên…', noun: 'Bài giảng', file: 'bai-giang-toan-he-thong', empty: 'Chưa có bài giảng.',
}
const A_KIND: Record<string, string> = { quiz: 'Trắc nghiệm', truefalse: 'Đúng / sai', match: 'Nối cặp', order: 'Sắp xếp', fill: 'Điền khuyết', group: 'Phân nhóm', flashcard: 'Thẻ ghi nhớ', worksheet: 'Phiếu học tập',
  // Cùng nhãn với ACT (teacher/activity.tsx): trò chơi và mô phỏng thêm sau, trước đây hiện mã thô "race", "sim"
  race: 'Đường đua tri thức', wheel: 'Vòng quay may mắn', teams: 'Chia đội thi đấu', timer: 'Đồng hồ thử thách', sim: 'Mô phỏng 2D / giáo cụ ảo' }
const usedIn = (r: Row): string => /(?:^|\n)Bài học:\s*(.+)\s*$/m.exec(r.instructions ?? '')?.[1]?.trim() ?? ''
export const ACTIVITIES: Spec = {
  table: 'activities', order: 'updated_at', asc: false,
  select: 'id, org_id, kind, title, instructions, subject, grades, status, is_template, updated_at, teachers(full_name)',
  where: q => q.eq('domain', 'school'), grades: r => rowGrades(r.grades),
  cols: [
    { label: 'Hoạt động', get: r => <><b>{r.title}</b>{r.is_template && <> {pill('Mẫu')}</>}</>, text: r => r.title, wrap: true },
    { label: 'Loại', get: r => A_KIND[r.kind] ?? r.kind },
    // Hoạt động tạo từ bộ học liệu ghi dòng "Bài học: …" trong hướng dẫn
    { label: 'Dùng ở bài', get: r => usedIn(r) || <small>—</small>, text: r => usedIn(r), wrap: true },
    { label: 'Giáo viên', get: r => r.teachers?.full_name ?? <small>—</small>, text: r => r.teachers?.full_name },
    { label: 'Môn · khối', get: r => [r.subject, r.grades].filter(Boolean).join(' · ') },
    { label: 'Trạng thái', get: r => stPill({ draft: 'Nháp', published: 'Đã xuất bản' }, { published: 'active' })(r.status), text: r => (r.status === 'published' ? 'Đã xuất bản' : 'Nháp') },
    { label: 'Cập nhật', get: r => fmtDate(r.updated_at) },
  ],
  stats: [
    { label: 'Đã xuất bản', get: rs => rs.filter(r => r.status === 'published').length },
    { label: 'Trắc nghiệm', get: rs => rs.filter(r => r.kind === 'quiz').length },
  ],
  status: { get: r => r.kind, labels: A_KIND },
  search: r => `${r.title} ${r.subject ?? ''} ${r.teachers?.full_name ?? ''}`, searchHint: 'Tên hoạt động, môn, giáo viên…', noun: 'Hoạt động', file: 'kho-hoat-dong-toan-he-thong', empty: 'Chưa có hoạt động.',
  // Thẻ tổng số: "được dùng" = hoạt động gắn vào bước của bài giảng hoặc thẻ 05 của bài học
  cards: {
    extra: usedActivities,
    items: (rs, used: Set<string> | null) => {
      const pub = rs.filter(r => r.status === 'published').length, u = used ? rs.filter(r => used.has(r.id)).length : null
      return [
        { icon: 'layers', value: rs.length, label: 'Hoạt động', sub: `${rs.filter(r => r.is_template).length} bản mẫu · ${rs.length - pub} nháp` },
        { k: 'published', icon: 'checkCircle', tone: pub ? 'good' : '', value: pub, label: 'Đã phát hành' },
        { k: 'used', icon: 'book', tone: u ? 'good' : '', value: u ?? '…', label: 'Được dùng trong bài giảng', sub: u == null ? undefined : `${rs.length - u} hoạt động chưa được dùng` },
      ]
    },
    fit: { published: r => r.status === 'published', used: (r, used: Set<string> | null) => !!used?.has(r.id) },
  },
}
async function usedActivities(): Promise<Set<string>> {
  const [l, k] = await Promise.all([
    supabase.from('lesson_plans').select('steps').not('steps', 'is', null).limit(5000),
    supabase.from('library_items').select('bank:content->kit->bank').eq('kind', 'unit').limit(5000),
  ])
  const ids = new Set<string>()
  ;((l.data ?? []) as { steps: { activity_id?: string | null }[] | null }[]).forEach(p => (Array.isArray(p.steps) ? p.steps : []).forEach(x => x?.activity_id && ids.add(x.activity_id)))
  ;((k.data ?? []) as { bank: { activity_id?: string | null }[] | null }[]).forEach(p => (Array.isArray(p.bank) ? p.bank : []).forEach(x => x?.activity_id && ids.add(x.activity_id)))
  return ids
}
async function usedTemplates(): Promise<Map<string, number>> {
  const { data } = await supabase.from('lesson_plans').select('source_id').not('source_id', 'is', null).limit(20000)
  const m = new Map<string, number>(); ((data ?? []) as { source_id: string }[]).forEach(x => m.set(x.source_id, (m.get(x.source_id) ?? 0) + 1))
  return m
}

const TL_ST: Record<string, string> = { published: 'Đang dùng', draft: 'Nháp', inactive: 'Ngừng dùng' }
export const TRAINING_LESSONS: Spec = {
  table: 'training_lessons', order: 'created_on', asc: false,
  select: 'id, org_id, title, subject, grades, author, status, created_on, videos, docs, training_plans(name)',
  cols: [
    { label: 'Bài giảng đào tạo', get: r => <b>{r.title}</b>, text: r => r.title, wrap: true },
    { label: 'Kế hoạch', get: r => r.training_plans?.name ?? '' },
    { label: 'Môn · khối', get: r => [r.subject, r.grades].filter(Boolean).join(' · ') },
    { label: 'Tác giả', get: r => r.author ?? '' },
    { label: 'Video / tài liệu', get: r => `${r.videos ?? 0} / ${r.docs ?? 0}` },
    { label: 'Ngày tạo', get: r => fmtDate(r.created_on) },
    { label: 'Trạng thái', get: r => stPill(TL_ST, { published: 'active', inactive: 'inactive' })(r.status), text: r => TL_ST[r.status] },
  ],
  stats: [{ label: 'Đang dùng', get: rs => rs.filter(r => r.status === 'published').length }, { label: 'Video', get: rs => rs.reduce((s, r) => s + (r.videos ?? 0), 0) }],
  status: { get: r => r.status, labels: TL_ST },
  search: r => `${r.title} ${r.author ?? ''} ${r.training_plans?.name ?? ''}`, searchHint: 'Tên bài, tác giả, kế hoạch…', noun: 'Bài giảng', file: 'bai-giang-tap-huan-toan-he-thong', empty: 'Chưa có bài giảng đào tạo.',
}
export const VIRTUAL: Spec = {
  table: 'training_sessions', order: 'starts_at', asc: false, where: q => q.eq('mode', 'online'),
  select: 'id, org_id, title, starts_at, ends_at, location, meeting_url, training_plans(name, provider)',
  cols: [
    { label: 'Buổi học ảo', get: r => <b>{r.title}</b>, text: r => r.title, wrap: true },
    { label: 'Kế hoạch', get: r => r.training_plans?.name ?? '' },
    { label: 'Bắt đầu', get: r => fmtTime(r.starts_at) },
    { label: 'Kết thúc', get: r => fmtTime(r.ends_at) },
    { label: 'Liên kết', get: r => (r.meeting_url ? <a href={r.meeting_url} target="_blank" rel="noreferrer">Mở phòng</a> : <small>Chưa có</small>), text: r => r.meeting_url },
    { label: 'Tình trạng', get: r => (new Date(r.starts_at) > new Date() ? pill('Sắp diễn ra', 'maintenance') : pill('Đã diễn ra')), text: r => (new Date(r.starts_at) > new Date() ? 'Sắp diễn ra' : 'Đã diễn ra') },
  ],
  stats: [
    { label: 'Sắp diễn ra', get: rs => rs.filter(r => new Date(r.starts_at) > new Date()).length },
    { label: 'Chưa có liên kết', get: rs => rs.filter(r => !r.meeting_url).length },
  ],
  search: r => `${r.title} ${r.training_plans?.name ?? ''}`, searchHint: 'Tên buổi, kế hoạch…', noun: 'Buổi học ảo', file: 'lop-hoc-ao-toan-he-thong', empty: 'Chưa có buổi đào tạo trực tuyến.',
}

export const CERTIFICATES: Spec = {
  table: 'certificates', order: 'issued_on', asc: false,
  select: 'id, org_id, code, issued_on, teacher_id, teachers(full_name, subject), training_plans(name)',
  cols: [
    { label: 'Số chứng chỉ', get: r => <b>{r.code}</b>, text: r => r.code },
    { label: 'Giáo viên', get: r => <>{r.teachers?.full_name}<br /><small>{r.teachers?.subject}</small></>, text: r => r.teachers?.full_name },
    { label: 'Khoá đào tạo', get: r => r.training_plans?.name ?? '', wrap: true },
    { label: 'Ngày cấp', get: r => fmtDate(r.issued_on) },
  ],
  stats: [
    { label: 'Giáo viên được cấp', get: rs => new Set(rs.map(r => r.teacher_id)).size },
    { label: 'Cấp trong 30 ngày', get: rs => rs.filter(r => r.issued_on && Date.now() - +new Date(r.issued_on) < 30 * 864e5).length },
  ],
  search: r => `${r.code} ${r.teachers?.full_name ?? ''} ${r.training_plans?.name ?? ''}`, searchHint: 'Số chứng chỉ, giáo viên, khoá…', noun: 'Chứng chỉ', file: 'chung-chi-tap-huan-toan-he-thong', empty: 'Chưa cấp chứng chỉ nào.',
}

// ---------- Trang cho từng mục menu ----------
const one = (spec: Spec) => () => <SystemList key={spec.table} spec={spec} />
function TwoTabs({ tabs }: { tabs: [string, Spec][] }) {
  const [i, setI] = useState('0')
  const spec = tabs[Number(i)][1]
  return <><Tabs value={i} onChange={setI} items={tabs.map(([l], k) => [String(k), l] as [string, string])} /><SystemList key={spec.table} spec={spec} /></>
}

export const SysWarranty = one(WARRANTY)
export const SysBuildings = () => <TwoTabs tabs={[['Tòa nhà & tầng', BUILDINGS], ['Tiết học', PERIODS]]} />
export const SysTeachers = one(TEACHERS)
export const SysTeaching = one(TEACHING)
export const SysStudents = one(STUDENTS)
export const SysGuardians = one(GUARDIANS)
export const SysEduPlan = one(EDUPLAN)
export const SysRegistrations = one(REGISTRATIONS)
export const SysHomework = one(HOMEWORK)
export const SysCurriculum = one(CURRICULUM)
// Kho hoạt động / bài giảng (094): KDI thêm bài của mình; bấm một dòng để xem chi tiết (chơi thử, giáo án đầy đủ)
const ActivityDesk = lazy(() => import('../teacher/Activities').then(m => ({ default: m.ActivityDesk })))
const LessonDesk = lazy(() => import('../lessons/Studio').then(m => ({ default: m.LessonDesk })))
type DeskStart = { mode: 'new' } | { mode: 'open'; id: string } | { mode: 'edit'; id: string }
function BankList({ spec, orgId, add, desk: Desk, onPick, onAdd, menu }: {
  spec: Spec; orgId?: string | null; add: string
  desk: (p: { start: DeskStart; onClose: () => void }) => ReactNode
  /** Trả true nếu đã tự mở dòng (vd. bài giảng KDI) */
  onPick?: (r: Row) => boolean; onAdd?: () => void
  /** Thao tác ở nút ⋮ cuối dòng; `open` mở trang xem / sửa của dòng */
  menu?: (r: Row, open: (s: DeskStart) => void) => RowAction[]
}) {
  const [d, setD] = useState<DeskStart | null>(null)
  const [k, setK] = useState(0)
  return <>
    {d && <Suspense fallback={<p className="sub">Đang tải…</p>}>{Desk({ start: d, onClose: () => { setD(null); setK(x => x + 1) } })}</Suspense>}
    {/* Nút thêm ở hàng tab (góc phải khung), như các trang khác */}
    {orgId && !d && <PageCorner><button type="button" className="primary" onClick={() => (onAdd ? onAdd() : setD({ mode: 'new' }))}>{add}</button></PageCorner>}
    {/* Giữ danh sách (bộ lọc, ô tìm) khi mở chi tiết */}
    <div hidden={!!d}>
      <SystemList spec={spec} reloadKey={k} listFirst onOpen={r => { if (!onPick?.(r)) setD({ mode: 'open', id: r.id }) }} rowMenu={menu && (r => menu(r, setD))} />
    </div>
  </>
}
export const SysActivities = ({ orgId }: { orgId?: string | null }) => <BankList spec={ACTIVITIES} orgId={orgId} add="+ Thêm hoạt động"
  menu={(r, open) => [{ label: 'Xem / chơi thử', onClick: () => open({ mode: 'open', id: r.id }) },
    ...(r.org_id === orgId ? [{ label: 'Sửa', onClick: () => open({ mode: 'edit', id: r.id }) }] : [])]}
  desk={({ start, onClose }) => <ActivityDesk orgId={orgId ?? null} start={start.mode === 'edit' ? { mode: 'open', id: start.id, edit: true } : start} onClose={onClose} />} />
export const SysSchoolLessons = ({ orgId }: { orgId?: string | null }) => <BankList spec={LESSONS} orgId={orgId} add="+ Thêm bài giảng"
  desk={({ start, onClose }) => <LessonDesk orgId={orgId ?? null} start={start.mode === 'open' ? { mode: 'view', id: start.id } : start} onClose={onClose} />} />
// Một danh sách bài giảng (15/11): bài giảng KDI (kho học liệu) + bài giảng giáo viên các trường soạn, như Kho hoạt động
const LibraryManage = lazy(() => import('../library/Manage').then(m => ({ default: m.LibraryManage })))
const LessonDetail = lazy(() => import('../library/LessonDetail').then(m => ({ default: m.LessonDetail })))
/** Chương trình · bài của một bài giảng: chưa gắn bài thì nhắc */
const progUnit = (r: Row) => {
  const u = r.edu_program_units?.title
  return u ? <>{r.program ? <small>{trackName(r.program)} · </small> : null}{u}</> : <>{r.program ? <small>{trackName(r.program)} </small> : null}{pill('Chưa gắn bài', 'maintenance')}</>
}
const ALL_LESSONS: Spec = {
  ...LESSONS,
  // Bài Mẫu ở tab "Mẫu bài giảng"; bản nháp sửa (076) là bản phụ của bài gốc, không hiện thành dòng riêng
  select: 'id, org_id, title, subject, grades, program, status, is_template, from_package, updated_at, library_item_id, unit_id, edu_program_units(title), teachers(full_name)',
  where: q => q.eq('is_template', false).is('draft_of', null),
  cols: [
    { label: 'Bài giảng', get: r => <><b>{r.title}</b>{r.library_item_id && <><br /><small>Bản riêng từ bài giảng KDI</small></>}</>, text: r => r.title, wrap: true },
    LESSONS.cols[1],
    { label: 'Chương trình · bài', get: progUnit, text: r => [r.program, r.edu_program_units?.title ?? 'Chưa gắn bài'].filter(Boolean).join(' · '), wrap: true },
    // Gộp "Giáo viên" và "Nguồn": bài KDI soạn ghi KDI, bài trường ghi tên giáo viên
    { label: 'Người soạn', get: r => r.lib ? pill('KDI', 'active') : r.teachers?.full_name ?? <small>—</small>, text: r => (r.lib ? 'KDI' : r.teachers?.full_name ?? '') },
    ...LESSONS.cols.slice(4),
  ],
  stats: [
    { label: 'Bài giảng KDI', get: rs => rs.filter(r => r.lib).length },
    { label: 'Đã xuất bản', get: rs => rs.filter(r => r.status === 'published').length },
    { label: 'Giáo viên soạn', get: rs => new Set(rs.map(r => r.teachers?.full_name).filter(Boolean)).size },
    { label: 'Chưa gắn bài', get: rs => rs.filter(r => !r.unit_id).length },
  ],
  more: async () => {
    const cols = 'id, owner_org_id, title, subject, grades, program, status, updated_at, unit_id'
    // CSDL chưa có edu_program_units (064) thì nạp không kèm tên bài
    let r = await supabase.from('library_items').select(cols + ', edu_program_units(title)').eq('kind', 'lesson').order('updated_at', { ascending: false }).limit(5000)
    if (r.error) r = await supabase.from('library_items').select(cols).eq('kind', 'lesson').order('updated_at', { ascending: false }).limit(5000) as typeof r
    return ((r.data ?? []) as any[]).map(x => ({ ...x, org_id: x.owner_org_id, lib: true, teachers: null }) as Row)
  },
  search: r => `${r.title} ${r.subject ?? ''} ${r.lib ? 'KDI' : r.teachers?.full_name ?? ''} ${r.edu_program_units?.title ?? ''}`, searchHint: 'Tên bài, môn, người soạn, bài trong chương trình…',
  file: 'bai-giang', empty: 'Chưa có bài giảng.',
}
export function SysLessons({ orgId }: { orgId?: string | null }) {
  // Một bảng bài giảng theo chủ đề (191): bài KDI mở trang chi tiết (slide, thông tin, phiên bản), ✎ mở trình soạn của kho học liệu;
  // bài giáo viên mở trang xem bài giảng
  const [lib, setLib] = useState<null | { editId?: string }>(null)
  const [view, setView] = useState<string | null>(null)
  const [desk, setDesk] = useState<string | null>(null)
  const [k, setK] = useState(0)
  const done = () => { setLib(null); setK(x => x + 1) }
  return <>
    {lib && <Suspense fallback={null}><LibraryManage orgId={orgId ?? null} only="lesson" start={lib.editId ? { editId: lib.editId } : { newKind: 'lesson' }} onDone={done} onChanged={() => setK(x => x + 1)} /></Suspense>}
    {view && !lib && <Suspense fallback={<p className="sub">Đang mở bài giảng…</p>}>
      <LessonDetail key={view + k} id={view} orgId={orgId ?? null} onBack={() => setView(null)} onEdit={id => { setView(id); setLib({ editId: id }) }} /></Suspense>}
    {desk && <Suspense fallback={<p className="sub">Đang mở bài giảng…</p>}>
      <LessonDesk orgId={orgId ?? null} start={{ mode: 'view', id: desk }} onClose={() => { setDesk(null); setK(x => x + 1) }} /></Suspense>}
    {orgId && !view && !desk && !lib && <HeadAction><button type="button" className="primary ttadd" onClick={() => setLib({})}>+ Thêm bài giảng</button></HeadAction>}
    <div hidden={!!view || !!desk || !!lib}><LessonList scope="kdi" orgId={orgId ?? null} reload={k} onOpen={r => r.src === 'lib' ? setView(r.id) : setDesk(r.id)} /></div>
  </>
}
// Mẫu bài giảng: bài giảng soạn sẵn (is_template) — giáo viên bấm "Dùng mẫu này" để có bản của mình rồi sửa tiếp
const LESSON_TEMPLATES: Spec = { ...LESSONS, where: q => q.eq('is_template', true).is('draft_of', null),
  cols: LESSONS.cols.filter(c => c.label !== 'Giáo viên'),
  stats: [{ label: 'Đã xuất bản', get: rs => rs.filter(r => r.status === 'published').length }, { label: 'Môn', get: rs => new Set(rs.map(r => r.subject).filter(Boolean)).size }],
  // Thẻ tổng số: "đang dùng" = mẫu đã có giáo viên bấm "Dùng mẫu này" (bài tạo từ mẫu)
  cards: {
    extra: usedTemplates,
    items: (rs, used: Map<string, number> | null) => {
      const u = used ? rs.filter(r => used.has(r.id)) : null
      return [
        { icon: 'layers', value: rs.length, label: 'Số mẫu', sub: `${rs.filter(r => r.status === 'published').length} đã xuất bản · ${new Set(rs.map(r => r.subject).filter(Boolean)).size} môn` },
        { k: 'used', icon: 'users', tone: u?.length ? 'good' : '', value: u ? u.length : '…', label: 'Mẫu đang dùng',
          sub: u ? `${u.reduce((n, r) => n + (used!.get(r.id) ?? 0), 0)} bài giảng tạo từ mẫu` : undefined },
      ]
    },
    fit: { used: (r, used: Map<string, number> | null) => !!used?.has(r.id) },
  },
  noun: 'Mẫu bài giảng', file: 'mau-bai-giang', empty: 'Chưa có mẫu bài giảng. Bấm "+ Thêm mẫu bài giảng".' }
export const SysLessonTemplates = ({ orgId }: { orgId?: string | null }) => <BankList spec={LESSON_TEMPLATES} orgId={orgId} add="+ Thêm mẫu bài giảng"
  desk={({ start, onClose }) => <LessonDesk orgId={orgId ?? null} start={start.mode === 'open' ? { mode: 'view', id: start.id } : start} onClose={onClose} />} />
// Kho hoạt động của Đào tạo đào tạo (116): cùng kiểu hoạt động, cách soạn và chơi thử như Kho hoạt động của Chương trình & học liệu
const TRAINING_ACTIVITIES: Spec = { ...ACTIVITIES, cards: undefined, where: q => q.eq('domain', 'training'),
  cols: ACTIVITIES.cols.map(c => c.label === 'Giáo viên' ? { ...c, label: 'Người soạn', get: (r: Row) => r.teachers?.full_name ?? <small>KDI</small> } : c),
  search: r => `${r.title} ${r.subject ?? ''}`, searchHint: 'Tên hoạt động, môn…', file: 'kho-hoat-dong-tap-huan', empty: 'Chưa có hoạt động đào tạo. Bấm "+ Thêm hoạt động".' }
export const SysTrainingActivities = ({ orgId }: { orgId?: string | null }) => <BankList spec={TRAINING_ACTIVITIES} orgId={orgId} add="+ Thêm hoạt động"
  menu={(r, open) => [{ label: 'Xem / chơi thử', onClick: () => open({ mode: 'open', id: r.id }) },
    ...(r.org_id === orgId ? [{ label: 'Sửa', onClick: () => open({ mode: 'edit', id: r.id }) }] : [])]}
  desk={({ start, onClose }) => <ActivityDesk orgId={orgId ?? null} start={start.mode === 'edit' ? { mode: 'open', id: start.id, edit: true } : start} onClose={onClose} domain="training" />} />
export const SysTrainingLessons = () => <TwoTabs tabs={[['Bài giảng đào tạo', TRAINING_LESSONS], ['Lớp học ảo', VIRTUAL]]} />
export const SysCertificates = one(CERTIFICATES)
