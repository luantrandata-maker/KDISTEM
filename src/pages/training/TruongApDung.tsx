// PH2 · G4 mục 1–3 (chốt 15/12/2026): tab "Trường áp dụng" của Gói đào tạo (migration 222).
// • Mỗi dòng = một trường × một gói đào tạo: nguồn (đi kèm gói STEM / gán riêng), thời hạn, bản đang giữ ("v1 · Có v2 ›"), trạng thái.
// • KDI: + Gán gói (nhiều trường một lần), Chuyển lên vn (từng trường hoặc chọn nhiều dòng), Gia hạn, Ngừng dùng ⇄ Dùng lại, bỏ gán riêng.
//   Gói đi kèm gói STEM: thời hạn và ngừng theo gói STEM của trường, không sửa ở đây.
// • 237 (chốt 18/12): gán riêng có Số hợp đồng / phụ lục, Ngày kích hoạt (trước ngày này: Chưa kích hoạt, chưa dùng được), Số suất giáo viên (cột Suất GV đã dùng / tổng; vượt chỉ cảnh báo khi gán trường vào đợt).
// • Trường, Sở (`view`): chỉ xem; trường không có cột Trường, Tỉnh.
import { useEffect, useMemo, useRef, useState } from 'react'
import { fetchAll, supabase } from '../../lib/supabase'
import { DataTable, type Col } from '../../components/DataTable'
import { HeadAction } from '../../components/PageFrame'
import { ElView, HeadSave } from '../../components/ElView'
import { DetailHead } from '../../components/DetailHead'
import { ActionBar, type Act } from '../../components/ActionBar'
import { SchoolPicker } from '../../components/SchoolPicker'
import { TreeHead } from '../../components/TreeHead'
import { loadOutline, type OutlineUnit } from '../../lib/trainingOutline'
import { currentYear, shiftYear, yearLabel } from '../../lib/schoolPackages'

type Stem = { name: string; from_year: string; to_year: string; live: boolean; pending: boolean }
export type SchoolTraining = { id: string; org_id: string; org_name: string; level: string | null; province_name: string | null; family_id: string; title: string
  program_id: string; version_no: number; latest_id: string | null; latest_no: number | null; from_year: string | null; to_year: string | null
  stop_reason: string | null; stopped_on: string | null; note: string; stem: Stem[]; state: 'live' | 'pending' | 'expired' | 'stopped'; created_at: string
  contract_no: string | null; activated_on: string | null; seats: number | null; seats_used: number | null }

export const loadSchoolTraining = () => fetchAll<SchoolTraining>(() => supabase.rpc('school_training_list') as any)
  .then(({ data, error }) => ({ rows: data ?? [], error: error?.message ?? '' }))

const STATE: Record<SchoolTraining['state'], [string, string]> = { live: ['Đang dùng', 'good'], pending: ['Sắp áp dụng', 'warn'], expired: ['Hết hạn', 'inactive'], stopped: ['Đã ngừng', 'inactive'] }
const errText = (m: string) => /42501|permission/i.test(m) ? 'Bạn không có quyền thao tác này.' : m
const day = (s: string | null) => s ? new Date(s).toLocaleDateString('vi-VN') : '—'
const num = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',')
const term = (a: string | null, b: string | null) => !a || !b ? '—' : a === b ? yearLabel(a) : `${yearLabel(a)} → ${yearLabel(b)}`
const stemOn = (r: SchoolTraining) => r.stem.filter(s => s.live || s.pending)
const sources = (r: SchoolTraining) => [...stemOn(r).map(s => `Kèm ${s.name}`), ...(r.to_year ? ['Gán riêng'] : [])]
/** Thời hạn hiện trên bảng: phần gán riêng và gói STEM kèm, lấy khoảng rộng nhất */
const span = (r: SchoolTraining): [string | null, string | null] => {
  const xs = [...(r.from_year && r.to_year ? [[r.from_year, r.to_year]] : []), ...(stemOn(r).length ? stemOn(r) : r.to_year ? [] : r.stem.slice(0, 1)).map(s => [s.from_year, s.to_year])]
  return xs.length ? [xs.map(x => x[0]).sort()[0], xs.map(x => x[1]).sort().reverse()[0]] : [null, null]
}
/** 237: gán riêng chưa tới ngày kích hoạt */
const notActive = (r: SchoolTraining) => r.state === 'pending' && !!r.activated_on && r.activated_on > new Date().toISOString().slice(0, 10)
const stLabel = (r: SchoolTraining): [string, string] => notActive(r) ? ['Chưa kích hoạt', 'warn'] : STATE[r.state]
const seatText = (r: SchoolTraining) => r.seats ? `${r.seats_used ?? 0}/${r.seats}` : '—'
const hasNew = (r: SchoolTraining) => !!r.latest_no && r.latest_no > r.version_no

export function TrainingSchoolsPage({ view }: { view?: 'school' | 'dept' } = {}) {
  const [rk, setRk] = useState(0)
  const reload = () => setRk(k => k + 1)
  const [rows, setRows] = useState<SchoolTraining[] | null>(null)
  const [admin, setAdmin] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [add, setAdd] = useState(false)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [prov, setProv] = useState('')        // tỉnh đang chọn trên cây, '' = tất cả
  useEffect(() => { if (!view) supabase.rpc('is_platform_admin').then(({ data }) => setAdmin(data === true)) }, [view])
  useEffect(() => { let off = false
    loadSchoolTraining().then(r => { if (off) return; setRows(r.rows); if (r.error) setMsg([r.error, true]) })
    return () => { off = true } }, [rk])

  const upgrade = async (rs: SchoolTraining[]) => {
    const xs = rs.filter(hasNew)
    if (!xs.length || !confirm(xs.length === 1 ? `Chuyển ${xs[0].org_name} lên ${xs[0].title} v${xs[0].latest_no}?\n\nĐợt đào tạo đã tạo vẫn dùng bản của đợt.`
      : `Chuyển ${xs.length} dòng lên bản mới nhất?\n\nĐợt đào tạo đã tạo vẫn dùng bản của đợt.`)) return false
    const { data, error } = await supabase.rpc('school_training_upgrade', { p_ids: xs.map(x => x.id) })
    setMsg(error ? [errText(error.message), true] : [`Đã chuyển lên bản mới: ${data} trường.`, false])
    if (!error) reload()
    return !error
  }

  if (add) return <AssignForm rows={rows ?? []} onBack={() => setAdd(false)} onSaved={t => { setAdd(false); setMsg([t, false]); reload() }} />
  const cur = open ? rows?.find(r => r.id === open) : undefined
  if (cur) return <Detail key={cur.id + rk} r={cur} admin={admin} view={view} msg={msg} onBack={() => { setOpen(null); setMsg(null) }} onUpgrade={() => upgrade([cur])}
    onDone={(t, e) => { setMsg([t, !!e]); if (!e) reload() }} />

  const cols: Col<SchoolTraining>[] = [
    ...(view === 'school' ? [] : [
      { key: 'org', label: 'Trường', fixed: true, text: (r: SchoolTraining) => r.org_name, cell: (r: SchoolTraining) => <b title={r.org_name}>{r.org_name}</b> },
      { key: 'pv', label: 'Tỉnh, thành phố', off: true, text: (r: SchoolTraining) => r.province_name ?? '', cell: (r: SchoolTraining) => r.province_name ?? '—' }]),
    { key: 'pkg', label: 'Gói đào tạo', fixed: view === 'school', text: r => r.title, cell: r => view === 'school' ? <b title={r.title}>{r.title}</b> : r.title },
    { key: 'src', label: 'Nguồn', text: r => sources(r).join(', '), values: r => sources(r).length ? sources(r) : ['—'], cell: r => sources(r).join(' · ') || '—' },
    { key: 'term', label: 'Thời hạn', text: r => term(...span(r)), cell: r => term(...span(r)) },
    { key: 'ver', label: 'Phiên bản', text: r => `v${r.version_no}`, values: r => hasNew(r) ? [`v${r.version_no}`, 'Có bản mới'] : [`v${r.version_no}`],
      cell: r => <>v{r.version_no}{hasNew(r) && <> <span className="pill warn">Có v{r.latest_no} ›</span></>}</> },
    { key: 'seat', label: 'GV theo HĐ', num: true, text: r => seatText(r), cell: r => r.seats && (r.seats_used ?? 0) > r.seats ? <b className="due bad" title="Vượt số giáo viên theo hợp đồng">{seatText(r)}</b> : seatText(r) },
    { key: 'st', label: 'Trạng thái', text: r => stLabel(r)[0], vfirst: [...Object.values(STATE).map(x => x[0]), 'Chưa kích hoạt'], cell: r => <span className={'pill ' + stLabel(r)[1]}>{stLabel(r)[0]}</span> },
    { key: 'hd', label: 'Số hợp đồng', off: true, text: r => r.contract_no ?? '', cell: r => r.contract_no ?? '—' },
    { key: 'at', label: 'Ngày gán', off: true, text: r => day(r.created_at), cell: r => day(r.created_at) },
  ]
  // Cây Tỉnh / Thành phố bên trái bảng (giống Trường áp dụng của gói STEM), chỉ ở màn KDI: số = số trường (không phải số dòng),
  // đếm theo các dòng khớp bộ lọc của bảng; tỉnh không còn dòng nào thì ẩn, trừ tỉnh đang chọn
  const pOf = (r: SchoolTraining) => r.province_name ?? 'Chưa rõ tỉnh'
  const provs = [...new Set((rows ?? []).map(pOf))].sort((a, b) => a.localeCompare(b, 'vi'))
  const nOrg = (xs: SchoolTraining[]) => new Set(xs.map(r => r.org_id)).size
  const provItem = (k: string, label: string, c: number) => <button type="button" key={k || 'all'} className={'gtitem' + (prov === k ? ' on' : '')} aria-pressed={prov === k}
    onClick={() => setProv(k)}><span className="gtlbl">{label}</span><span className="gtcnt">{c}</span></button>
  const provTree = (pre: SchoolTraining[]) => ({ keep: (r: SchoolTraining) => !prov || pOf(r) === prov, aside: <nav className="gtree" aria-label="Lọc theo tỉnh / thành phố">
    <TreeHead title="Tỉnh / Thành phố" />
    {provItem('', 'Tất cả', nOrg(pre))}
    {provs.map(p => { const c = nOrg(pre.filter(r => pOf(r) === p)); return c || p === prov ? provItem(p, p, c) : null })}
  </nav> })

  return <>
    {admin && <HeadAction><button type="button" className="primary ttadd" onClick={() => { setMsg(null); setAdd(true) }}>+ Gán gói</button></HeadAction>}
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    <DataTable fit id={'ph2-truong-ap-dung' + (view ?? '')} rows={rows ?? []} rowKey={r => r.id} cols={cols} noun={view === 'school' ? 'gói' : 'dòng'}
      tree={view ? undefined : provTree}
      onRow={r => { setMsg(null); setOpen(r.id) }}
      bulk={admin ? (sel, clear) => <button type="button" className="primary" disabled={!sel.some(hasNew)} onClick={async () => { if (await upgrade(sel)) clear() }}>Chuyển lên bản mới ({sel.filter(hasNew).length})</button> : undefined}
      empty={!rows ? 'Đang tải…' : view === 'school' ? 'Trường chưa có gói đào tạo.' : view === 'dept' ? 'Chưa có trường nào của Sở dùng gói đào tạo.' : 'Chưa có trường nào. Bấm "+ Gán gói", hoặc chọn gói đào tạo đi kèm ở form gói STEM.'} />
  </>
}

// ----- Chi tiết: gói của một trường -----
function Detail({ r, admin, view, msg, onBack, onUpgrade, onDone }: { r: SchoolTraining; admin: boolean; view?: 'school' | 'dept'; msg: [string, boolean] | null
  onBack: () => void; onUpgrade: () => void; onDone: (t: string, err?: boolean) => void }) {
  const [renew, setRenew] = useState(0)       // số năm gia hạn đang chọn, 0 = chưa mở
  const [busy, setBusy] = useState(false)
  const [units, setUnits] = useState<OutlineUnit[]>([])
  const news = hasNew(r) && r.latest_id
  useEffect(() => { loadOutline(news ? [r.program_id, r.latest_id!] : [r.program_id]).then(x => setUnits(x.data)) }, [r.program_id, r.latest_id, news])
  const run = async (fn: string, args: Record<string, unknown>, ok: string) => {
    setBusy(true); const { error } = await supabase.rpc(fn, args); setBusy(false)
    if (error) onDone(errText(error.message), true); else { setRenew(0); onDone(ok) }
  }
  const stop = () => { const t = prompt(`Ngừng ${r.title} của ${r.org_name}?\n\nTrường không mở được nội dung bài nữa, trừ bài của đợt đào tạo đã tham gia.\n\nLý do ngừng:`, '')
    if (t === null) return
    if (!t.trim()) return onDone('Nhập lý do ngừng.', true)
    run('school_training_stop', { p_id: r.id, p_reason: t }, 'Đã ngừng gói của trường.') }
  const own = !!r.to_year
  const acts: (Act | false)[] = !admin ? [] : [
    !!news && { key: 'up', label: `Chuyển lên v${r.latest_no}`, kind: 'primary', disabled: busy, onClick: onUpgrade },
    own && !r.stop_reason && { key: 'renew', label: 'Gia hạn', disabled: busy, onClick: () => setRenew(renew ? 0 : 1) },
    own && (r.stop_reason ? { key: 'on', label: 'Dùng lại', kind: 'primary', disabled: busy, onClick: () => run('school_training_stop', { p_id: r.id, p_reason: null }, 'Đã dùng lại gói.') }
      : { key: 'off', label: 'Ngừng dùng', kind: 'danger', disabled: busy, onClick: stop }),
    own && { key: 'del', label: 'Bỏ gán riêng', icon: 'trash', kind: 'danger', disabled: busy, onClick: async () => {
      if (!confirm(`Bỏ gán riêng ${r.title} của ${r.org_name}?${r.stem.length ? '\n\nGói vẫn đi kèm gói STEM của trường.' : '\n\nDùng khi gán nhầm. Muốn giữ lịch sử thì bấm Ngừng dùng.'}`)) return
      await run('school_training_unassign', { p_id: r.id }, 'Đã bỏ gán riêng.'); if (!r.stem.length) onBack() } },
  ]
  const [pill, cls] = stLabel(r)
  return <>
    <DetailHead back="Trường áp dụng" onBack={onBack} title={view === 'school' ? r.title : r.org_name} sub={view === 'school' ? undefined : r.title}
      extra={<><small className="pdver">v{r.version_no}</small><span className={'pill ' + cls}>{pill}</span></>} actions={<ActionBar items={acts} />} />
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    <div className="pdsub pdgrid">
      <div className="pdmain">
        {renew > 0 && <div className="panel pdcard"><h4>Gia hạn phần gán riêng</h4><div className="formgrid g3">
          <label className="field"><span>Gia hạn thêm</span><select autoFocus value={renew} onChange={e => setRenew(Number(e.target.value))}>{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n} năm học</option>)}</select></label>
          <div className="field"><span>Hiệu lực tới</span><b>hết năm học {yearLabel(shiftYear(r.to_year!, renew))}</b></div>
          <div className="field"><span>&nbsp;</span><span className="tools"><button type="button" onClick={() => setRenew(0)}>Huỷ</button>
            <button type="button" className="primary" disabled={busy} onClick={() => run('school_training_renew', { p_ids: [r.id], p_years: renew }, `Đã gia hạn tới ${yearLabel(shiftYear(r.to_year!, renew))}.`)}>Lưu</button></span></div>
        </div></div>}
        {news ? <VersionDiff units={units} a={r.program_id} b={r.latest_id!} an={r.version_no} bn={r.latest_no!} />
          : <HeldOutline units={units} id={r.program_id} title={`Nội dung gói · v${r.version_no}`} note={r.latest_no ? 'bản mới nhất' : 'gói đã ngừng dùng, trường vẫn xem tới hết hạn'} />}
      </div>
      <div className="pdside"><div className="panel pdcard"><h4>Thông tin chung</h4><dl className="pddl sm">
        <dt>Gói đào tạo</dt><dd>{r.title}</dd>
        {view !== 'school' && <><dt>Tỉnh, thành phố</dt><dd>{r.province_name ?? '—'}</dd></>}
        <dt>Gán riêng</dt><dd>{own ? term(r.from_year, r.to_year) : '—'}</dd>
        {own && view !== 'school' && <><dt>Số hợp đồng / phụ lục</dt><dd>{r.contract_no ?? '—'}</dd></>}
        {own && r.activated_on && <><dt>Ngày kích hoạt</dt><dd>{day(r.activated_on)}{notActive(r) ? ' (chưa tới ngày)' : ''}</dd></>}
        {own && <><dt>Giáo viên theo hợp đồng</dt><dd>{r.seats ? `${r.seats_used ?? 0}/${r.seats} đã tham gia` : 'Không giới hạn'}</dd></>}
        <dt>Kèm gói STEM</dt><dd>{r.stem.length ? r.stem.map((s, i) => <div key={i}>{s.name} · {term(s.from_year, s.to_year)}{s.live ? '' : s.pending ? ' (sắp áp dụng)' : ' (hết hiệu lực)'}</div>) : '—'}</dd>
        {r.stop_reason && <><dt>Đã ngừng</dt><dd>{day(r.stopped_on)} · {r.stop_reason}</dd></>}
        <dt>Ngày gán</dt><dd>{day(r.created_at)}</dd>
        {r.note && view !== 'school' && <><dt>Ghi chú</dt><dd>{r.note}</dd></>}
      </dl></div></div>
    </div>
  </>
}

/** So sánh bản trường đang giữ với bản mới nhất, theo mô-đun gốc trong kho */
function VersionDiff({ units, a, b, an, bn }: { units: OutlineUnit[]; a: string; b: string; an: number; bn: number }) {
  const rows = useMemo(() => {
    const key = (m: OutlineUnit) => m.source_id ?? m.title
    const of = (p: string) => units.filter(u => u.program_id === p && u.kind === 'subject').map((m, i) => { const ls = units.filter(u => u.parent_id === m.id); return { k: key(m), title: m.title, no: i + 1, n: ls.length, h: ls.reduce((x, l) => x + l.hours, 0) } })
    const A = of(a), B = of(b)
    return [...B.map(m => ({ ...m, old: A.find(x => x.k === m.k), now: true })), ...A.filter(m => !B.some(x => x.k === m.k)).map(m => ({ ...m, old: m, now: false }))]
  }, [units, a, b])
  type R = typeof rows[number]
  const val = (m: { n: number; h: number } | undefined) => m ? `${m.n} nội dung · ${num(m.h)} giờ` : '—'
  const what = (r: R): [string, string] => !r.old ? ['Thêm', 'good'] : !r.now ? ['Bỏ', 'bad'] : r.old.n !== r.n || r.old.h !== r.h ? ['Đổi nội dung', 'warn'] : r.old.no !== r.no ? ['Đổi thứ tự', 'warn'] : ['Giữ nguyên', '']
  return <div className="panel pdcard"><h4>So sánh v{an} (đang giữ) với v{bn}</h4>
    <DataTable<R> id="ph2-tad-diff" simple report fitCols noTools className="ttwrap" rows={rows} rowKey={r => r.k} noun="mô-đun" empty="Đang tải…" cols={[
      { key: 'm', label: 'Mô-đun', fixed: true, cell: r => r.title },
      { key: 'a', label: `v${an}`, w: '22%', cell: r => val(r.old) },
      { key: 'b', label: `v${bn}`, w: '22%', cell: r => val(r.now ? r : undefined) },
      { key: 'd', label: 'Thay đổi', w: '18%', cell: r => { const [t, c] = what(r); return c ? <span className={'pill ' + c}>{t}</span> : <span className="sub">{t}</span> } }]} /></div>
}

/** 22/12: không có bản mới thì panel Phiên bản hiện nội dung bản trường đang giữ (mô-đun · nội dung · giờ + Tổng) */
function HeldOutline({ units, id, title, note }: { units: OutlineUnit[]; id: string; title: string; note: string }) {
  const rows = useMemo(() => units.filter(u => u.program_id === id && u.kind === 'subject').map((m, i) => {
    const ls = units.filter(u => u.parent_id === m.id); return { k: m.id, no: i + 1, title: m.title, n: ls.length, h: ls.reduce((x, l) => x + l.hours, 0) } }), [units, id])
  type R = typeof rows[number]
  return <div className="panel pdcard"><h4>{title} <span className="sub" style={{ fontWeight: 400 }}>· {note}</span></h4>
    <DataTable<R> id="ph2-tad-held" simple report fitCols noTools className="ttwrap" rows={rows} rowKey={r => r.k} noun="mô-đun" empty="Gói chưa có mô-đun." cols={[
      { key: 'm', label: 'Mô-đun', fixed: true, cell: r => `${r.no}. ${r.title}` },
      { key: 'n', label: 'Nội dung', w: '16%', num: true, cell: r => r.n },
      { key: 'h', label: 'Giờ', w: '14%', num: true, cell: r => num(r.h) }]}
      foot={rows.length > 1 ? <tfoot><tr className="tttot"><td>Tổng · {rows.length} mô-đun</td><td className="num">{rows.reduce((a, r) => a + r.n, 0)}</td><td className="num">{num(rows.reduce((a, r) => a + r.h, 0))}</td></tr></tfoot> : undefined} /></div>
}

// ----- Gán gói: một gói cho nhiều trường -----
function AssignForm({ rows, onBack, onSaved }: { rows: SchoolTraining[]; onBack: () => void; onSaved: (t: string) => void }) {
  const [pkgs, setPkgs] = useState<{ family_id: string; title: string; version_no: number }[]>([])
  const [schools, setSchools] = useState<{ id: string; name: string }[]>([])
  const [fam, setFam] = useState('')
  const [orgs, setOrgs] = useState<string[]>([])
  const [from, setFrom] = useState(currentYear())
  const [years, setYears] = useState(1)
  const [note, setNote] = useState('')
  const [contract, setContract] = useState('')
  const [act, setAct] = useState('')          // ngày kích hoạt: trống = dùng ngay
  const [seats, setSeats] = useState('')      // số suất giáo viên: trống = không giới hạn
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const saveRef = useRef(false)
  useEffect(() => {
    supabase.from('training_programs').select('family_id, title, version_no').eq('is_package', true).eq('is_library', false).eq('status', 'published').order('title')
      .then(({ data, error }) => { setPkgs(data ?? []); if (data?.length === 1) setFam(data[0].family_id); if (error) setErr(error.message) })
    fetchAll<{ id: string; name: string }>(() => supabase.from('organizations').select('id, name').eq('type', 'school').order('name').order('id')).then(({ data }) => setSchools(data ?? []))
  }, [])
  const to = shiftYear(from, years - 1)
  const have = rows.filter(r => r.family_id === fam && orgs.includes(r.org_id) && r.to_year)
  async function save() {
    if (saveRef.current) return
    if (!fam) return setErr('Chọn gói đào tạo.')
    if (!orgs.length) return setErr('Chọn ít nhất một trường.')
    if (have.length && !confirm(`${have.length} trường đã được gán riêng gói này (${have.slice(0, 3).map(r => r.org_name).join(', ')}${have.length > 3 ? '…' : ''}). Thay thời hạn cũ bằng ${term(from, to)}?`)) return
    const n = seats.trim() === '' ? null : Math.round(Number(seats))
    if (n !== null && !(n >= 1)) return setErr('Số giáo viên theo hợp đồng phải lớn hơn 0, hoặc để trống.')
    saveRef.current = true; setBusy(true); setErr('')
    const { data, error } = await supabase.rpc('school_training_assign', { p_family: fam, p_orgs: orgs, p_from: from, p_to: to, p_note: note,
      p_contract: contract.trim() || null, p_activate: act || null, p_seats: n })
    saveRef.current = false; setBusy(false)
    if (error) return setErr(errText(error.message))
    onSaved(`Đã gán ${pkgs.find(p => p.family_id === fam)?.title ?? 'gói'} cho ${data} trường.`)
  }
  return <ElView back="Trường áp dụng" onBack={onBack} title="Gán gói đào tạo" actions={<HeadSave onCancel={onBack} onSave={busy ? undefined : save} />}>
    <section className="panel"><div className="formgrid g3">
      <label className="field s2"><span>Gói đào tạo *</span><select value={fam} onChange={e => setFam(e.target.value)}>
        <option value="">— Chọn gói —</option>{pkgs.map(p => <option key={p.family_id} value={p.family_id}>{p.title} (v{p.version_no})</option>)}</select></label>
      <label className="field"><span>Số hợp đồng / phụ lục</span><input maxLength={100} value={contract} onChange={e => setContract(e.target.value)} placeholder="Không bắt buộc" /></label>
      <div className="field wide"><span>Trường *{orgs.length ? ` (đã chọn ${orgs.length})` : ''}</span><SchoolPicker options={schools} value={orgs} onChange={setOrgs} /></div>
      <label className="field"><span>Năm học bắt đầu</span><select value={from} onChange={e => setFrom(e.target.value)}>{[-1, 0, 1, 2].map(k => shiftYear(currentYear(), k)).map(y => <option key={y} value={y}>{yearLabel(y)}</option>)}</select></label>
      <label className="field"><span>Thời hạn</span><select value={years} onChange={e => setYears(Number(e.target.value))}>{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n} năm học</option>)}</select></label>
      <div className="field"><span>Hiệu lực tới</span><b>hết năm học {yearLabel(to)}</b></div>
      <label className="field"><span>Ngày kích hoạt</span><input type="date" value={act} onChange={e => setAct(e.target.value)} title="Để trống = dùng ngay" /></label>
      <label className="field"><span>Số giáo viên theo hợp đồng / trường</span><input type="number" min={1} value={seats} onChange={e => setSeats(e.target.value)} placeholder="Không giới hạn" /></label>
      <span />
      <label className="field wide"><span>Ghi chú</span><input maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label>
    </div>{err && <p className="warnline">{err}</p>}</section>
  </ElView>
}
