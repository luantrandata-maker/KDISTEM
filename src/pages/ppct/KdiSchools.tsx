import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { loadFrame, loadPackages, type ProgramPackage, type ProgramTopic } from '../../lib/programFrame'
import { YearSelect } from '../../components/YearSelect'
import { Drawer } from '../../components/Drawer'
import { schoolYear } from '../department/Governance'
import { SCHOOL_STATUS, statusOf, totalWeeks } from './lib'
import { currentWeeks, itemKey, lagOf, loadLogs, loadSchoolBundles, loadTaught, schoolSchedule, type LogRow, type SchoolBundle, type Taught } from './school'
import '../../styles/ppct.css'

// KDI xem các trường (v252, v253, v255):
// • Phân phối của trường: mọi trường đang dùng bản phân phối, ghi rõ Theo chuẩn hay Có điều chỉnh (tuần nghỉ riêng, dời tuần). Bấm "Xem chi tiết": so sánh tuần
//   bản chuẩn với trường, lịch sử ai sửa lúc nào, KDI "Khôi phục theo chuẩn".
// • Tiến độ các trường: tỷ lệ tiết giáo viên đã ghi nhận so với kế hoạch tới tuần hiện tại, đang ở tuần nào, chậm bao nhiêu tuần.

type Cls = { id: string; name: string; grade: number; org_id: string }
type Data = { list: SchoolBundle[]; taught: Taught[]; classes: Cls[]; names: Map<string, string>; weeks: Map<string, number>; logs: LogRow[]
  pkgs: ProgramPackage[]; topics: Map<string, ProgramTopic>; error: string }

function useKdiData(year: string) {
  const [d, setD] = useState<Data | null>(null)
  async function load() {
    const [r, f, p] = await Promise.all([loadSchoolBundles(null, year), loadFrame(), loadPackages()])
    const orgs = [...new Set(r.list.map(b => b.sp.org_id))]
    const spIds = r.list.map(b => b.sp.id)
    const [taught, logs, weeks, o, c] = await Promise.all([
      loadTaught(spIds), loadLogs(spIds), currentWeeks(orgs, year),
      orgs.length ? supabase.from('organizations').select('id, name').in('id', orgs) : Promise.resolve({ data: [] }),
      orgs.length ? supabase.from('classes').select('id, name, grade, org_id').in('org_id', orgs) : Promise.resolve({ data: [] }),
    ])
    setD({ list: r.list, taught, logs, weeks, error: r.error, pkgs: p.packages, topics: new Map(f.topics.map(t => [t.id, t])),
      names: new Map(((o.data ?? []) as { id: string; name: string }[]).map(x => [x.id, x.name])), classes: (c.data ?? []) as Cls[] })
  }
  useEffect(() => { setD(null); load() }, [year])
  return { d, reload: load }
}

const short = (n: string) => n.replace(/^Trường\s+/i, '')
const day = (s: string) => new Date(s).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })
const time = (s: string) => new Date(s).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

// ===== Phân phối của trường =====
export function KdiAdjustments() {
  const [year, setYear] = useState(schoolYear())
  const { d, reload } = useKdiData(year)
  const [q, setQ] = useState('')
  const [g, setG] = useState(0)
  const [kind, setKind] = useState<'' | 'adj' | 'std'>('')
  const [open, setOpen] = useState<string | null>(null)
  const [school, setSchool] = useState<string | null>(null)
  if (!d) return <p className="sub">Đang tải…</p>
  const adj = (b: SchoolBundle) => b.rests.length > 0 || b.moves.length > 0
  const ql = q.trim().toLowerCase()
  // Mỗi trường một dòng: các khối của trường hiện thành ô nhỏ, bấm vào ô để xem chi tiết khối đó
  const bySchool = new Map<string, SchoolBundle[]>()
  for (const b of [...d.list].sort((x, y) => x.sp.grade - y.sp.grade)) bySchool.set(b.sp.org_id, [...(bySchool.get(b.sp.org_id) ?? []), b])
  const rows = [...bySchool.entries()].map(([org, bs]) => ({ org, name: d.names.get(org) ?? '—', bs, nAdj: bs.filter(adj).length }))
    .filter(r => (!kind || (kind === 'adj') === r.nAdj > 0) && (!g || r.bs.some(b => b.sp.grade === g)) && (!ql || r.name.toLowerCase().includes(ql)))
    .sort((x, y) => y.nAdj - x.nAdj || x.name.localeCompare(y.name, 'vi'))
  const nAdjSchools = [...bySchool.values()].filter(bs => bs.some(adj)).length
  const cur = d.list.find(b => b.sp.id === open)
  const home = () => { setOpen(null); setSchool(null) }
  if (cur) {
    return <AdjustDetail key={cur.sp.id} b={cur} d={d} onHome={home} onBack={() => { setSchool(cur.sp.org_id); setOpen(null) }} onReset={async () => { await reload() }} />
  }
  if (school && bySchool.has(school)) return <SchoolView org={school} bs={bySchool.get(school)!} d={d} onBack={home} onOpen={setOpen} />
  const grades = [...new Set(d.list.map(b => b.sp.grade))].sort((a, b) => a - b)
  return <div className="pp">
    <div className="pp-bar">
      <input className="pp-search" placeholder="Tìm trường..." value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm trường" />
      <YearSelect value={year} onChange={setYear} />
      <select value={g} onChange={e => setG(+e.target.value)} aria-label="Khối"><option value={0}>Khối: Tất cả</option>{grades.map(x => <option key={x} value={x}>K{x}</option>)}</select>
      <select value={kind} onChange={e => setKind(e.target.value as '' | 'adj' | 'std')} aria-label="Tình trạng"><option value="">Tất cả trường</option><option value="adj">Có điều chỉnh</option><option value="std">Theo chuẩn</option></select>
      <span className="pp-sp" /><span className="sub">{bySchool.size} trường · {nAdjSchools} có điều chỉnh</span>
    </div>
    {d.error && <p className="msg err">{d.error}</p>}
    <div className="pp-note">Mỗi dòng là một trường. Bấm tên trường để xem các khối, bấm ô khối để mở thẳng lịch khối đó; ô màu cam là khối trường đã thêm tuần nghỉ hoặc dời tuần.</div>
    {!rows.length ? <p className="sub pp-empty">{!d.list.length ? 'Chưa có trường nào dùng bản phân phối trong năm học này.' : kind === 'adj' ? 'Chưa có trường nào điều chỉnh lịch.' : 'Không có trường nào khớp bộ lọc.'}</p> : <table className="table pp-tbl">
      <thead><tr><th>Trường</th><th>Gói</th><th>Các khối · bản đang dùng</th><th>Tình trạng</th><th>Lần sửa gần nhất</th></tr></thead>
      <tbody>{rows.map(r => {
        const ids = new Set(r.bs.map(b => b.sp.id))
        const last = d.logs.find(l => ids.has(l.school_plan_id))
        const pk = [...new Set(r.bs.map(b => d.pkgs.find(p => p.id === b.sp.package_id)?.name ?? ''))].filter(Boolean).join(', ')
        return <tr key={r.org}>
          <td className="pp-nowrap"><button type="button" className="linkbtn pp-school" onClick={() => setSchool(r.org)} title="Xem phân phối các khối của trường"><b>{r.name}</b></button></td>
          <td className="pp-nowrap">{pk || '—'}</td>
          <td><div className="pp-gchips">{r.bs.map(b => {
            const ch = [b.moves.length && `${b.moves.length} chủ đề dời`, b.rests.length && `tuần nghỉ ${b.rests.map(x => x.week).join(', ')}`].filter(Boolean).join(' · ')
            return <button key={b.sp.id} type="button" className={'pp-gchip' + (adj(b) ? ' adj' : '') + (g === b.sp.grade ? ' on' : '')} onClick={() => { setSchool(b.sp.org_id); setOpen(b.sp.id) }}
              title={`${b.plan.name} · v${b.plan.version}${ch ? ' · ' + ch : ' · theo chuẩn'}. Bấm để xem chi tiết`}>K{b.sp.grade} <span>v{b.plan.version}</span>{adj(b) && <i>✎</i>}</button>
          })}</div></td>
          <td className="pp-nowrap">{r.nAdj ? <span className="pp-pill warn">{r.nAdj}/{r.bs.length} khối có điều chỉnh</span> : <span className="pp-pill ok">Theo chuẩn</span>}</td>
          <td className="sub pp-nowrap">{last ? `${last.actor_name || 'Không rõ'}${last.by_kdi ? ' (KDI)' : ''} · ${day(last.created_at)}` : '—'}</td>
        </tr>
      })}</tbody>
    </table>}
  </div>
}

function SchoolView({ org, bs, d, onBack, onOpen }: { org: string; bs: SchoolBundle[]; d: Data; onBack: () => void; onOpen: (id: string) => void }) {
  const name = d.names.get(org) ?? ''
  const adj = (b: SchoolBundle) => b.rests.length > 0 || b.moves.length > 0
  const nAdj = bs.filter(adj).length
  const ids = new Set(bs.map(b => b.sp.id))
  const logs = d.logs.filter(l => ids.has(l.school_plan_id))
  const pk = [...new Set(bs.map(b => d.pkgs.find(p => p.id === b.sp.package_id)))].filter(Boolean).map(p => p!.name + (p!.description ? ' · ' + p!.description : '')).join(', ')
  const sch = new Map(bs.map(b => [b.sp.id, schoolSchedule(b)]))
  const per = (id: string) => sch.get(id)!.items.reduce((x, i) => x + i.periods, 0)
  const nTopics = [...sch.values()].reduce((a, s) => a + s.items.length, 0)
  const nPeriods = bs.reduce((a, b) => a + per(b.sp.id), 0)
  return <div className="pp">
    <div className="pp-crumb"><button type="button" className="linkbtn" onClick={onBack}>Phân phối của trường</button> / <b>{short(name)}</b></div>
    <div className="pp-title"><h2>{name}</h2>{pk && <span className="pp-pill info">{pk}</span>}{nAdj ? <span className="pp-pill warn">{nAdj}/{bs.length} khối có điều chỉnh</span> : <span className="pp-pill ok">Theo chuẩn</span>}</div>
    <div className="pp-stats">
      <div><span>Khối đang dùng</span><b>{bs.length}</b></div>
      <div><span>Chủ đề/ Dự án cả năm</span><b>{nTopics}</b><i> · {nPeriods} tiết</i></div>
      <div><span>Khối có điều chỉnh</span><b>{nAdj}</b></div>
      <div><span>Lần sửa gần nhất</span><b className="pp-sm-b">{logs[0] ? `${day(logs[0].created_at)} · ${logs[0].actor_name || 'Không rõ'}` : '—'}</b></div>
    </div>
    <div className="pp-note">Mỗi dòng là một khối của trường. Bấm vào dòng để xem lịch theo tuần và so sánh với bản chuẩn.</div>
    <table className="table pp-tbl pp-rows">
      <thead><tr><th>Khối</th><th>Bản đang dùng</th><th className="pp-num">Chủ đề/ Dự án</th><th className="pp-num">Số tiết</th><th>Tình trạng</th><th>Trường thay đổi</th><th /></tr></thead>
      <tbody>{bs.map(b => {
        const s = sch.get(b.sp.id)!
        const last = d.logs.find(l => l.school_plan_id === b.sp.id)
        const from = s.items[0]?.week_from, to = s.items.length ? Math.max(...s.items.map(i => i.week_to)) : null
        const lagged = s.items.filter(i => i.week_from !== i.std_from).length
        const what = [b.rests.length && `Tuần nghỉ ${b.rests.map(r => r.week).join(', ')}`, b.moves.length && `Dời ${b.moves.length} chủ đề`].filter(Boolean).join(' · ')
        return <tr key={b.sp.id} tabIndex={0} onClick={() => onOpen(b.sp.id)} onKeyDown={e => e.key === 'Enter' && onOpen(b.sp.id)}>
          <td><b className="pp-kk">K{b.sp.grade}</b></td>
          <td className="pp-nowrap">{b.plan.name} <span className="sub">· v{b.plan.version}</span>{from != null && <span className="sub"> · Tuần {from} – {to}</span>}</td>
          <td className="pp-num">{s.items.length}</td>
          <td className="pp-num">{per(b.sp.id)}</td>
          <td>{(() => { const st = SCHOOL_STATUS[statusOf(b.sp)]; return <span className={'pp-pill ' + st[1]}>{st[0]}</span> })()}{' '}
            {adj(b) ? <span className="pp-pill warn">Có điều chỉnh</span> : <span className="pp-pill ok">Theo chuẩn</span>}</td>
          <td>{what ? <>{what} <span className="sub">· {lagged} chủ đề đổi tuần{last ? ` · ${last.actor_name || 'Không rõ'}${last.by_kdi ? ' (KDI)' : ''} ${day(last.created_at)}` : ''}</span></> : <span className="sub">—</span>}</td>
          <td className="pp-nowrap"><span className="linkbtn">Xem lịch ›</span></td>
        </tr>
      })}</tbody>
    </table>
  </div>
}

function AdjustDetail({ b, d, onHome, onBack, onReset }: { b: SchoolBundle; d: Data; onHome: () => void; onBack: () => void; onReset: () => Promise<void> }) {
  const [onlyDiff, setOnlyDiff] = useState(false)
  const [ask, setAsk] = useState(false)
  const [err, setErr] = useState('')
  const s = schoolSchedule(b)
  const logs = d.logs.filter(l => l.school_plan_id === b.sp.id)
  const name = d.names.get(b.sp.org_id) ?? ''
  const nCls = d.classes.filter(c => c.org_id === b.sp.org_id && c.grade === b.sp.grade).length
  const changed = s.items.filter(i => i.week_from !== i.std_from)
  const schoolRest = new Map(b.rests.map(r => [r.week, r.label]))
  async function reset() {
    const { error } = await supabase.rpc('ppct_school_save', { p_school_plan: b.sp.id, p_rest: [], p_moves: [] })
    if (error) return setErr(error.message)
    setAsk(false); await onReset()
  }
  // Dòng: chủ đề theo thứ tự, chèn tuần nghỉ riêng của trường vào đúng chỗ
  const rows: React.ReactNode[] = []
  const restWeeks = [...schoolRest.keys()].sort((a, c) => a - c)
  let ri = 0
  for (const i of s.items) {
    while (ri < restWeeks.length && restWeeks[ri] < i.week_from) {
      const w = restWeeks[ri++]
      rows.push(<tr key={'r' + w} className="pp-rest"><td>⛔ Tuần nghỉ · {schoolRest.get(w)}</td><td>—</td><td><b>Tuần {w}</b></td><td><span className="pp-pill warn">Trường thêm tuần nghỉ</span></td></tr>)
    }
    const diff = i.week_from !== i.std_from
    if (onlyDiff && !diff) continue
    rows.push(<tr key={itemKey(i)} className={diff ? 'pp-moved' : ''}>
      <td>{d.topics.get(i.topic_id)?.title ?? '(chủ đề)'}</td><td>Tuần {i.std_from}</td><td><b>Tuần {i.week_from}</b></td>
      <td>{diff && <span className="pp-pill warn">{i.moved ? 'Dời' : 'Lùi theo'}</span>}</td>
    </tr>)
  }
  return <div className="pp">
    <div className="pp-crumb"><button type="button" className="linkbtn" onClick={onHome}>Phân phối của trường</button> / <button type="button" className="linkbtn" onClick={onBack}>{short(name)}</button> / <b>K{b.sp.grade}</b></div>
    <div className="pp-actions">
      <button type="button" onClick={onBack}>← Các khối của trường</button><span className="pp-sp" />
      {!(b.rests.length || b.moves.length) ? null : !ask ? <button type="button" onClick={() => setAsk(true)}>↻ Khôi phục theo chuẩn</button>
        : <span className="pp-ask">Bỏ hết tuần nghỉ và dời tuần của trường? <button type="button" className="primary" onClick={reset}>Khôi phục</button><button type="button" onClick={() => setAsk(false)}>Không</button></span>}
    </div>
    {err && <p className="msg err">{err}</p>}
    <div className="pp-title"><h2>{short(name)} · {b.plan.name}</h2>{b.rests.length || b.moves.length ? <span className="pp-pill warn">Có điều chỉnh</span> : <span className="pp-pill ok">Theo chuẩn</span>}<span className="pp-pill info">Gốc: bản chuẩn v{b.plan.version}</span></div>
    <div className="pp-stats">
      <div><span>Chủ đề trường dời</span><b>{b.moves.length}</b><i> · {changed.length} chủ đề đổi tuần</i></div>
      <div><span>Tuần nghỉ trường thêm</span><b>{b.rests.length}</b></div>
      <div><span>Lớp áp dụng</span><b>{nCls}</b></div>
      <div><span>Lần sửa gần nhất</span><b className="pp-sm-b">{logs[0] ? `${day(logs[0].created_at)} · ${logs[0].actor_name || 'Không rõ'}` : '—'}</b></div>
    </div>
    <div className="pp-body">
      <div className="pp-main">
        <div className="pp-vbar"><b>So sánh với bản chuẩn</b><span className="pp-sp" />
          <button type="button" className={'pp-v' + (onlyDiff ? ' on' : '')} onClick={() => setOnlyDiff(x => !x)}>Chỉ hiện dòng thay đổi</button></div>
        <table className="table pp-tbl"><thead><tr><th>Chủ đề/ Dự án</th><th>Bản chuẩn</th><th>Trường</th><th /></tr></thead><tbody>{rows}</tbody></table>
        <p className="sub">Nội dung và thứ tự chủ đề giữ nguyên, chỉ khác tuần. "Lùi theo": chủ đề lùi vì tuần nghỉ hoặc chủ đề trước bị dời.</p>
      </div>
      <aside className="pp-side"><section className="panel"><h4>Lịch sử thay đổi</h4>
        {!logs.length && <p className="sub">Chưa có ghi nhận.</p>}
        {logs.map(l => <div key={l.id} className="pp-log"><b>{l.actor_name || 'Không rõ'}{l.by_kdi ? ' (KDI)' : ''}</b> · <span className="sub">{time(l.created_at)}</span><div className="sub">{l.action}</div></div>)}
      </section></aside>
    </div>
  </div>
}

// ===== Tiến độ các trường =====
export function KdiProgress() {
  const [year, setYear] = useState(schoolYear())
  const { d } = useKdiData(year)
  const [q, setQ] = useState('')
  const [pk, setPk] = useState('')
  const [st, setSt] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const rows = useMemo(() => {
    if (!d) return []
    const orgs = [...new Set(d.list.map(b => b.sp.org_id))]
    return orgs.map(o => {
      const now = d.weeks.get(o) ?? 0
      const khoi = d.list.filter(b => b.sp.org_id === o).map(b => {
        const s = schoolSchedule(b)
        const cls = d.classes.filter(c => c.org_id === o && c.grade === b.sp.grade)
        const t = d.taught.filter(x => x.school_plan_id === b.sp.id)
        const plan = s.items.filter(i => i.week_from <= now)
        // Kế hoạch tới tuần hiện tại: chủ đề đã bắt đầu, tính đủ số tiết khi chủ đề đã xong, chủ đề đang dạy tính phần đã qua
        const planned = cls.length * plan.reduce((a, i) => a + (i.week_to <= now ? i.periods : Math.ceil(i.periods / 2)), 0)
        const done = t.filter(x => cls.some(c => c.id === x.class_id)).reduce((a, x) => a + (x.periods || 0), 0)
        const lastW = Math.max(0, ...t.map(x => s.items.find(i => itemKey(i) === itemKey(x))?.week_to ?? 0))
        return { b, s, cls, planned, done, lastW, lag: lagOf(s.items, t, cls.map(c => c.id), now), moved: b.moves.length, any: t.length > 0 }
      })
      const planned = khoi.reduce((a, k) => a + k.planned, 0); const done = khoi.reduce((a, k) => a + k.done, 0)
      const any = khoi.some(k => k.any)
      const lag = Math.max(0, ...khoi.map(k => k.lag))
      return { o, name: d.names.get(o) ?? '—', now, khoi, pct: planned ? Math.min(100, Math.round(done / planned * 100)) : 0, any, lag,
        lastW: Math.max(0, ...khoi.map(k => k.lastW)), moved: khoi.reduce((a, k) => a + k.moved, 0),
        pkgs: [...new Set(khoi.map(k => d.pkgs.find(p => p.id === k.b.sp.package_id)?.name).filter(Boolean))] as string[],
        nCls: khoi.reduce((a, k) => a + k.cls.length, 0), state: !any ? 'none' : lag ? 'late' : 'ok' }
    }).sort((a, b) => a.name.localeCompare(b.name, 'vi'))
  }, [d])
  if (!d) return <p className="sub">Đang tải…</p>
  const shown = rows.filter(r => (!q.trim() || r.name.toLowerCase().includes(q.trim().toLowerCase())) && (!pk || r.pkgs.includes(pk)) && (!st || r.state === st))
  const cur = rows.find(r => r.o === open)
  const nowAll = rows.length ? Math.max(...rows.map(r => r.now)) : 0
  const color = (r: typeof rows[number]) => r.state === 'none' ? '#cbd5e1' : r.lag > 1 ? '#e11d48' : r.lag ? '#e0a83a' : '#16a34a'
  return <div className="pp">
    <div className="pp-bar">
      <input className="pp-search" placeholder="Tìm trường..." value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm trường" />
      <YearSelect value={year} onChange={setYear} />
      <select value={pk} onChange={e => setPk(e.target.value)} aria-label="Gói"><option value="">Gói: Tất cả</option>{[...new Set(rows.flatMap(r => r.pkgs))].map(p => <option key={p}>{p}</option>)}</select>
      <select value={st} onChange={e => setSt(e.target.value)} aria-label="Tiến độ"><option value="">Tiến độ: Tất cả</option><option value="ok">Đúng tiến độ</option><option value="late">Chậm tiến độ</option><option value="none">Chưa ghi nhận</option></select>
      <span className="pp-sp" /><span className="sub">Tuần hiện tại: <b>{nowAll}</b></span>
    </div>
    {d.error && <p className="msg err">{d.error}</p>}
    <div className="pp-stats">
      <div><span>Trường đang dùng</span><b>{rows.length}</b></div>
      <div><span>Đúng tiến độ</span><b className="ok">{rows.filter(r => r.state === 'ok').length}</b></div>
      <div><span>Chậm tiến độ</span><b className="bad">{rows.filter(r => r.state === 'late').length}</b></div>
      <div><span>Chưa ghi nhận</span><b>{rows.filter(r => r.state === 'none').length}</b></div>
    </div>
    {!shown.length ? <p className="sub pp-empty">Chưa có trường nào.</p> : <table className="table pp-tbl">
      <thead><tr><th>Trường</th><th>Gói</th><th>Phạm vi</th><th style={{ width: 230 }}>Đã dạy so với kế hoạch</th><th>Đang ở</th><th>Tiến độ</th><th>Đã dời tuần</th><th /></tr></thead>
      <tbody>{shown.map(r => <tr key={r.o}>
        <td><b>{short(r.name)}</b></td><td>{r.pkgs.join(', ')}</td><td>{r.khoi.length} khối · {r.nCls} lớp</td>
        <td><div className="pp-pctrow"><div className="pp-prog"><i style={{ width: r.pct + '%', background: color(r) }} /></div><span>{r.pct}%</span></div></td>
        <td>{r.any ? `Tuần ${r.lastW}` : 'Chưa ghi nhận'}</td>
        <td>{r.state === 'none' ? <span className="pp-pill muted">Chưa bắt đầu</span> : r.lag ? <span className={'pp-pill ' + (r.lag > 1 ? 'bad' : 'warn')}>Chậm {r.lag} tuần</span> : <span className="pp-pill ok">Đúng tiến độ</span>}</td>
        <td>{r.moved ? `${r.moved} chủ đề` : '—'}</td>
        <td><button type="button" className="linkbtn" onClick={() => setOpen(r.o)}>Xem ›</button></td>
      </tr>)}</tbody>
    </table>}
    <p className="sub">Bấm "Xem" để mở chi tiết từng khối của trường. Tỷ lệ = số tiết giáo viên đã ghi nhận / số tiết kế hoạch đến tuần hiện tại.</p>
    {cur && <Drawer title={short(cur.name)} onClose={() => setOpen(null)}>
      <table className="table pp-tbl"><thead><tr><th>Khối</th><th>Bản</th><th>Lớp</th><th>Đã dạy / kế hoạch (tiết)</th><th>Tiến độ</th></tr></thead>
        <tbody>{cur.khoi.map(k => <tr key={k.b.sp.id}>
          <td>K{k.b.sp.grade}</td><td>{k.b.plan.name} · v{k.b.plan.version}</td><td>{k.cls.map(c => c.name).join(', ') || '—'}</td>
          <td>{k.done} / {k.planned} · tuần {cur.now}/{totalWeeks(k.s.plan)}</td>
          <td>{!k.any ? <span className="pp-pill muted">Chưa bắt đầu</span> : k.lag ? <span className="pp-pill warn">Chậm {k.lag} tuần</span> : <span className="pp-pill ok">Đúng tiến độ</span>}</td>
        </tr>)}</tbody></table>
    </Drawer>}
  </div>
}
