// Báo cáo đào tạo · Phân hệ 2 (chốt 12/12/2026, PR5; RPC training_report_ph2, 213). Màn Tổng quan theo chuẩn PH1 (components/Dash):
// ô số → phân bố (gói, tỉnh, cấp) → tiến độ theo đợt → bảng theo trường. Bấm một thanh bật / tắt bộ lọc, cả màn cùng đổi.
// Gộp hai cách ghi nhận: danh sách (GV có tên, Đạt theo kết quả) và số lượng (số GV, số chứng nhận nhập ở kết quả).
// Phạm vi như Giám sát (088): KDI tất cả trường; Sở / Phòng trường trực thuộc; trường trường mình.
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { downloadXlsx } from '../../lib/sheet'
import { DataTable, type Col } from '../../components/DataTable'
import { MultiSelect } from '../../components/MultiSelect'
import { Drawer } from '../../components/Drawer'
import { Progress, StatTiles } from '../../components/Dash'
import { InfoTip } from '../../components/InfoTip'
import { levelOf, useEduLevels } from '../../lib/eduLevels'
import { currentYear } from '../../lib/schoolPackages'

type Row = { plan_id: string; plan_code: string | null; plan_name: string; year_name: string | null; term: string | null; starts_on: string | null; ends_on: string | null
  closed: boolean; org_id: string; org_name: string; level: string | null; province: string | null; ward: string | null; parent_name: string | null; record_mode: 'list' | 'count'; result_source: string
  pkg_id: string | null; pkg_title: string | null; programs: string | null; quota: number | null; enrolled: number; passed: number; failed: number; certs: number
  att_pct: number | null; hours: number; fb_n: number; fb_overall: number | null; fb_avg: number | null }
/** Báo cáo › Tổng hợp xem theo (19/12): một bảng, gom theo một chiều */
type By = 'org' | 'plan' | 'pkg' | 'prov' | 'par' | 'ward' | 'lv'
const BY: [By, string][] = [['org', 'Trường'], ['plan', 'Đợt'], ['pkg', 'Gói'], ['prov', 'Tỉnh'], ['par', 'Đơn vị quản lý'], ['ward', 'Xã / phường'], ['lv', 'Cấp']]
type Sum = { key: string; label: string; plans: Set<string>; schools: Set<string>; enrolled: number; passed: number; failed: number; certs: number; hours: number; closed: number; rows: Row[]
  fbN: number; fbSum: number }

const COLORS = ['#1f5bb8', '#0f766e', '#9333ea', '#c2410c', '#0f3a76', '#15803d', '#b45309', '#be185d']
const NOPKG = '-'
const pct = (a: number, b: number) => b ? Math.round(a * 100 / b) : 0
const num = (n: number) => n.toLocaleString('vi-VN')
const errText = (m: string) => /schema cache|does not exist|not found/i.test(m) ? 'Hãy chạy migration 238 trên Supabase.' : m
/** Hài lòng chung TB (thang 5) theo số phiếu, null = chưa có phiếu */
const fb = (a: Sum | undefined) => a?.fbN ? Math.round(a.fbSum / a.fbN * 10) / 10 : null
const fbText = (v: number | null) => v == null ? '—' : `${String(v).replace('.', ',')}/5`
const tog = (set: (f: (v: string[]) => string[]) => void, k: string) => set(v => v.includes(k) ? v.filter(x => x !== k) : [...v, k])

function sum(rows: Row[], keyOf: (r: Row) => [string, string]) {
  const m = new Map<string, Sum>()
  for (const r of rows) {
    const [key, label] = keyOf(r)
    let a = m.get(key)
    if (!a) m.set(key, a = { key, label, plans: new Set(), schools: new Set(), enrolled: 0, passed: 0, failed: 0, certs: 0, hours: 0, closed: 0, rows: [], fbN: 0, fbSum: 0 })
    a.plans.add(r.plan_id); a.schools.add(r.org_id); a.enrolled += r.enrolled; a.passed += r.passed; a.failed += r.failed; a.certs += r.certs
    a.hours += Number(r.hours) || 0; a.rows.push(r)
    if (r.fb_n && r.fb_overall != null) { a.fbN += r.fb_n; a.fbSum += Number(r.fb_overall) * r.fb_n }
  }
  m.forEach(a => { a.closed = new Set(a.rows.filter(r => r.closed).map(r => r.plan_id)).size })
  return [...m.values()]
}

export function TrainingReportPage() {
  useEduLevels()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [err, setErr] = useState('')
  // 19/12: mặc định năm học hiện tại, như Tổng quan đào tạo (hai màn cùng số khi cùng bộ lọc)
  const [year, setYear] = useState<string[]>([currentYear()])
  const [by, setBy] = useState<By>('org')
  const [fPkg, setFPkg] = useState<string[]>([])
  const [fProv, setFProv] = useState<string[]>([])
  const [fWard, setFWard] = useState<string[]>([])
  const [fPar, setFPar] = useState<string[]>([])
  const [fLv, setFLv] = useState<string[]>([])
  const [fOrg, setFOrg] = useState<string[]>([])
  const [fPlan, setFPlan] = useState<string[]>([])
  const [fSt, setFSt] = useState<string[]>([])
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => {
    supabase.rpc('training_report_ph2', { p_year: null }).then(({ data, error }) => {
      if (error) { setErr(errText(error.message)); setRows([]) } else setRows((data as Row[]) ?? [])
    })
  }, [])
  const all = rows ?? []
  const yearOf = (r: Row) => r.year_name ?? (r.starts_on ? currentYear(new Date(r.starts_on + 'T00:00:00')) : null)
  const years = useMemo(() => [...new Set([currentYear(), ...all.map(r => yearOf(r)).filter(Boolean) as string[]])].sort().reverse(), [all])
  const inYear = all.filter(r => { const y = yearOf(r); return !year.length || y == null || year.includes(y) })
  const pkgKey = (r: Row) => r.pkg_id ?? NOPKG
  const pkgs = useMemo(() => {
    const m = new Map<string, string>(); all.forEach(r => m.set(pkgKey(r), r.pkg_title ?? 'Chương trình khác (không phải gói)'))
    return [...m.entries()].sort((a, b) => (a[0] === NOPKG ? 1 : 0) - (b[0] === NOPKG ? 1 : 0) || a[1].localeCompare(b[1], 'vi'))
  }, [all])
  const pkgColor = (k: string) => k === NOPKG ? '#94a3b8' : COLORS[Math.max(0, pkgs.findIndex(p => p[0] === k)) % COLORS.length]
  const pkgName = (k: string) => pkgs.find(p => p[0] === k)?.[1] ?? '—'
  const prov = (r: Row) => r.province ?? 'Chưa rõ tỉnh'
  const ward = (r: Row) => r.ward ?? 'Chưa ghi xã / phường'
  const par = (r: Row) => r.parent_name ?? 'Không có đơn vị quản lý'
  const lvName = (c: string | null) => (c && levelOf(c)?.name) || 'Chưa ghi cấp'
  const stOf = (r: Row) => r.closed ? 'closed' : 'open'
  const provs = [...new Set(inYear.map(prov))].sort((a, b) => a.localeCompare(b, 'vi'))
  const oneSchool = new Set(all.map(r => r.org_id)).size <= 1
  // Lọc cả màn: năm học + mọi bộ lọc (thanh phân bố bật / tắt cùng bộ lọc này)
  const shown = inYear.filter(r => (!fPkg.length || fPkg.includes(pkgKey(r))) && (!fProv.length || fProv.includes(prov(r))) && (!fWard.length || fWard.includes(ward(r))) && (!fPar.length || fPar.includes(par(r))) && (!fLv.length || fLv.includes(r.level ?? ''))
    && (!fOrg.length || fOrg.includes(r.org_id)) && (!fPlan.length || fPlan.includes(r.plan_id)) && (!fSt.length || fSt.includes(stOf(r))))
  const tot = sum(shown, () => ['all', ''])[0]
  const byPkg = sum(shown, r => [pkgKey(r), pkgName(pkgKey(r))]).sort((a, b) => b.enrolled - a.enrolled)
  const byProv = sum(shown, r => [prov(r), prov(r)]).sort((a, b) => b.schools.size - a.schools.size || a.label.localeCompare(b.label, 'vi'))
  const byWard = sum(shown, r => [ward(r), ward(r)]).sort((a, b) => b.schools.size - a.schools.size || a.label.localeCompare(b.label, 'vi'))
  const byPar = sum(shown, r => [par(r), par(r)]).sort((a, b) => b.schools.size - a.schools.size || a.label.localeCompare(b.label, 'vi'))
  const byLv = sum(shown, r => [r.level ?? '', lvName(r.level)]).sort((a, b) => (levelOf(a.key)?.sort ?? 99) - (levelOf(b.key)?.sort ?? 99))
  const byPlan = sum(shown, r => [r.plan_id, r.plan_name]).sort((a, b) => (b.rows[0].starts_on ?? '').localeCompare(a.rows[0].starts_on ?? ''))
  const bySchool = sum(shown, r => [r.org_id, r.org_name]).sort((a, b) => a.label.localeCompare(b.label, 'vi'))

  if (!rows) return err ? <p className="msg">{err}</p> : <p className="sub">Đang tải…</p>
  const rate = (a: Sum) => <Progress pct={a.enrolled ? pct(a.passed, a.enrolled) : null} />
  const sCols: Col<Sum>[] = [
    { key: 'n', label: 'Trường', fixed: true, w: '30%', text: a => a.label, cell: a => <b>{a.label}</b> },
    { key: 'pv', label: 'Tỉnh / Thành phố', off: provs.length <= 1, text: a => prov(a.rows[0]), cell: a => prov(a.rows[0]) },
    { key: 'pa', label: 'Đơn vị quản lý', text: a => par(a.rows[0]), cell: a => par(a.rows[0]) },
    { key: 'wd', label: 'Xã / phường', text: a => ward(a.rows[0]), cell: a => ward(a.rows[0]) },
    { key: 'lv', label: 'Cấp', text: a => lvName(a.rows[0].level), cell: a => lvName(a.rows[0].level) },
    { key: 'pk', label: 'Gói', text: a => [...new Set(a.rows.map(r => pkgName(pkgKey(r))))].join(', '), values: a => [...new Set(a.rows.map(r => pkgName(pkgKey(r))))],
      cell: a => <span className="dash-issues">{[...new Set(a.rows.map(pkgKey))].map(k => <span key={k} className="pill" style={{ background: pkgColor(k) + '22', color: pkgColor(k) }}>{pkgName(k)}</span>)}</span> },
    { key: 'd', label: 'Đợt', text: a => String(a.plans.size), cell: a => a.plans.size },
    { key: 'e', label: 'Giáo viên', text: a => String(a.enrolled), cell: a => a.enrolled },
    { key: 'p', label: 'Đạt', text: a => String(a.passed), cell: a => a.passed },
    { key: 'r', label: 'Tỉ lệ đạt', text: a => String(pct(a.passed, a.enrolled)), cell: rate },
    { key: 'c', label: 'Chứng nhận', text: a => String(a.certs), cell: a => a.certs },
    { key: 'fb', label: 'Hài lòng', num: true, text: a => String(fb(a) ?? ''), cell: a => <span title={a.fbN ? `${a.fbN} phiếu đánh giá sau khoá` : 'Chưa có phiếu'}>{fbText(fb(a))}</span> },
    { key: 'm', label: 'Cách ghi nhận', off: true, text: a => [...new Set(a.rows.map(r => r.record_mode === 'count' ? 'Số lượng' : 'Danh sách'))].join(', '),
      values: a => [...new Set(a.rows.map(r => r.record_mode === 'count' ? 'Số lượng' : 'Danh sách'))], cell: a => [...new Set(a.rows.map(r => r.record_mode === 'count' ? 'Số lượng' : 'Danh sách'))].join(', ') },
  ]
  const detail = open ? (({ org: bySchool, plan: byPlan, pkg: byPkg, prov: byProv, par: byPar, ward: byWard, lv: byLv } as Record<string, Sum[]>)[open.split(':')[0]] ?? []).find(a => a.key === open.slice(open.indexOf(':') + 1)) : undefined
  function exportX() {
    downloadXlsx(`bao-cao-dao-tao${year.length === 1 ? '-' + year[0] : ''}`, [
      { key: 'd', label: 'Đợt', width: 34 }, { key: 'y', label: 'Năm học' }, { key: 'g', label: 'Gói', width: 26 }, { key: 't', label: 'Trường', width: 32 },
      { key: 'v', label: 'Tỉnh / Thành phố', width: 20 }, { key: 'pa', label: 'Đơn vị quản lý', width: 24 }, { key: 'w', label: 'Xã / phường', width: 20 }, { key: 'l', label: 'Cấp' }, { key: 'm', label: 'Cách ghi nhận' }, { key: 'e', label: 'Giáo viên' },
      { key: 'p', label: 'Đạt' }, { key: 'f', label: 'Chưa đạt' }, { key: 'r', label: 'Tỉ lệ đạt (%)' }, { key: 'c', label: 'Chứng nhận' }, { key: 'h', label: 'Giờ bồi dưỡng' }, { key: 'fn', label: 'Số phiếu đánh giá' }, { key: 'fo', label: 'Hài lòng chung (/5)' }, { key: 'fa', label: 'TB 6 tiêu chí (/5)' }, { key: 's', label: 'Trạng thái' }],
      shown.map(r => [r.plan_name, r.year_name ?? '', r.pkg_title ?? r.programs ?? '', r.org_name, prov(r), par(r), ward(r), lvName(r.level), r.record_mode === 'count' ? 'Số lượng' : 'Danh sách',
        r.enrolled, r.passed, r.failed, pct(r.passed, r.enrolled), r.certs, Number(r.hours) || 0, r.fb_n, r.fb_overall ?? '', r.fb_avg ?? '', r.closed ? 'Đã kết thúc' : 'Đang triển khai']))
  }
  const filtered = year.length + fPkg.length + fProv.length + fWard.length + fPar.length + fLv.length + fOrg.length + fPlan.length + fSt.length > 0
  // 19/12: hàng lọc một dòng — Trường, Đợt tìm ở ô tìm / Xem theo của bảng (fOrg, fPlan còn dùng khi mở từ nơi khác)

  // 19/12: Báo cáo = bảng số liệu để tra cứu, so sánh, xuất Excel; biểu đồ phân bố, tiến độ ở Tổng quan đào tạo (không lặp)
  const groups: Record<By, Sum[]> = { org: bySchool, plan: byPlan, pkg: byPkg, prov: byProv, par: byPar, ward: byWard, lv: byLv }
  const byOn: By = oneSchool && (by === 'org' || by === 'prov' || by === 'par' || by === 'ward' || by === 'lv') ? 'plan' : by
  const gRows = groups[byOn]
  const gCols: Col<Sum>[] = byOn === 'org' ? sCols : [
    { key: 'n', label: BY.find(x => x[0] === byOn)![1], fixed: true, w: '30%', text: a => a.label, cell: a => <b>{a.label || 'Chưa ghi'}</b> },
    ...(byOn === 'plan' ? [{ key: 'st', label: 'Trạng thái', text: (a: Sum) => a.closed ? 'Đã kết thúc' : 'Đang triển khai',
      cell: (a: Sum) => <span className={'pill ' + (a.closed ? 'inactive' : 'good')}>{a.closed ? 'Đã kết thúc' : 'Đang triển khai'}</span> }] : []),
    ...(oneSchool ? [] : [{ key: 's', label: 'Trường', num: true, text: (a: Sum) => String(a.schools.size), cell: (a: Sum) => a.schools.size }]),
    ...(byOn === 'plan' ? [] : [{ key: 'd', label: 'Đợt', num: true, text: (a: Sum) => String(a.plans.size), cell: (a: Sum) => a.plans.size }]),
    { key: 'e', label: 'Giáo viên', num: true, text: a => String(a.enrolled), cell: a => num(a.enrolled) },
    { key: 'p', label: 'Đạt', num: true, text: a => String(a.passed), cell: a => num(a.passed) },
    { key: 'f', label: 'Chưa đạt', num: true, text: a => String(a.failed), cell: a => num(a.failed) },
    { key: 'r', label: 'Tỉ lệ đạt', text: a => String(pct(a.passed, a.enrolled)), cell: rate },
    { key: 'c', label: 'Chứng nhận', num: true, text: a => String(a.certs), cell: a => num(a.certs) },
    { key: 'h', label: 'Giờ bồi dưỡng', num: true, text: a => String(a.hours), cell: a => num(a.hours) },
    { key: 'fb', label: 'Hài lòng', num: true, text: a => String(fb(a) ?? ''), cell: a => <span title={a.fbN ? `${a.fbN} phiếu đánh giá sau khoá` : 'Chưa có phiếu'}>{fbText(fb(a))}</span> },
  ]
  const totRow = tot && <tfoot><tr className="tttot"><td>Tổng ({gRows.length})</td>{gCols.filter(c => !c.off).slice(1).map(c => <td key={c.key} className={c.num ? 'num' : ''}>{
    c.key === 's' ? tot.schools.size : c.key === 'd' ? tot.plans.size : c.key === 'e' ? num(tot.enrolled) : c.key === 'p' ? num(tot.passed) : c.key === 'f' ? num(tot.failed)
      : c.key === 'r' ? `${pct(tot.passed, tot.enrolled)}%` : c.key === 'c' ? num(tot.certs) : c.key === 'h' ? num(tot.hours) : c.key === 'fb' ? fbText(fb(tot)) : ''}</td>)}</tr></tfoot>

  return <>
    <div className="dash-flt rptflt">
      <MultiSelect value={year} onChange={setYear} options={years.map(y => [y, `Năm học ${y}`] as [string, string])} placeholder="Năm học" ariaLabel="Năm học" compact />
      <MultiSelect value={fPkg} onChange={setFPkg} options={pkgs.map(([k, l]) => [k, l] as [string, string])} placeholder="Gói" ariaLabel="Gói" compact />
      {provs.length > 1 && <MultiSelect value={fProv} onChange={setFProv} options={provs.map(p => [p, p] as [string, string])} placeholder="Tỉnh / Thành phố" ariaLabel="Tỉnh / Thành phố" compact />}
      {!oneSchool && <MultiSelect value={fPar} onChange={setFPar} options={[...new Set(inYear.map(par))].sort((x, y) => x.localeCompare(y, 'vi')).map(w => [w, w] as [string, string])} placeholder="Đơn vị quản lý" ariaLabel="Đơn vị quản lý" compact />}
      {!oneSchool && <MultiSelect value={fWard} onChange={setFWard} options={[...new Set(inYear.map(ward))].sort((x, y) => x.localeCompare(y, 'vi')).map(w => [w, w] as [string, string])} placeholder="Xã / phường" ariaLabel="Xã / phường" compact />}
      {!oneSchool && <MultiSelect value={fLv} onChange={setFLv} options={[...new Set(inYear.map(r => r.level ?? ''))].map(l => [l, lvName(l || null)] as [string, string])} placeholder="Cấp học" ariaLabel="Cấp học" compact />}
      <MultiSelect value={fSt} onChange={setFSt} options={[['open', 'Đang triển khai'], ['closed', 'Đã kết thúc']]} placeholder="Trạng thái đợt" ariaLabel="Trạng thái đợt" compact />
      {filtered && <button type="button" className="linkbtn" onClick={() => { setYear([]); setFPkg([]); setFProv([]); setFWard([]); setFPar([]); setFLv([]); setFOrg([]); setFPlan([]); setFSt([]) }}>Bỏ lọc</button>}
      <span className="dash-flt-end"><InfoTip bare>Số liệu đào tạo theo bộ lọc, gom theo nút đang chọn (Trường, Đợt, Gói…). Một đợt có nhiều trường được tính ở từng trường. Bấm một dòng để xem các đợt × trường của dòng đó. Biểu đồ phân bố, tiến độ ở Tổng quan đào tạo.</InfoTip>
        <button type="button" onClick={exportX} disabled={!shown.length}>Xuất Excel</button></span>
    </div>
    {/* 19/12: số tổng của báo cáo theo bộ lọc (cùng năm học mặc định với Tổng quan nên cùng số); bảng chi tiết bên dưới */}
    {all.length > 0 && <div className="rpttiles"><StatTiles items={[
      { label: 'Đợt đào tạo', value: tot?.plans.size ?? 0, unit: 'đợt', sub: `${tot?.closed ?? 0} đã kết thúc` },
      ...(oneSchool ? [] : [{ label: 'Trường tham gia', value: tot?.schools.size ?? 0, unit: 'trường' }]),
      { label: 'Giáo viên tham gia', value: num(tot?.enrolled ?? 0), unit: 'lượt', sub: `${num(tot?.hours ?? 0)} giờ bồi dưỡng` },
      { label: 'Tỉ lệ đạt', value: tot?.enrolled ? `${pct(tot.passed, tot.enrolled)}%` : '—', sub: `${num(tot?.passed ?? 0)} Đạt · ${num(tot?.failed ?? 0)} Chưa đạt`,
        tone: !tot?.enrolled ? undefined : pct(tot.passed, tot.enrolled) >= 80 ? 'good' : pct(tot.passed, tot.enrolled) >= 50 ? 'warn' : 'bad' },
      { label: 'Chứng nhận đã cấp', value: num(tot?.certs ?? 0), unit: 'chứng nhận' },
      { label: 'Hài lòng chung', value: fbText(fb(tot)), sub: tot?.fbN ? `${num(tot.fbN)} phiếu đánh giá sau khoá` : 'Chưa có phiếu đánh giá',
        tone: fb(tot) == null ? undefined : fb(tot)! >= 4 ? 'good' : fb(tot)! >= 3 ? 'warn' : 'bad' },
    ]} /></div>}
    {!all.length ? <p className="sub rptempty">Chưa có đợt đào tạo nào đã ban hành và gán trường trong phạm vi của bạn.</p>
      : <DataTable<Sum> id={'tr-report-' + byOn} fit rows={gRows} rowKey={a => a.key} cols={gCols} noun={BY.find(x => x[0] === byOn)![1].toLowerCase()} foot={totRow}
        onRow={a => setOpen(byOn + ':' + a.key)} empty="Không có số liệu khớp bộ lọc."
        left={<label className="rptby"><span>Xem theo</span><select aria-label="Xem theo" value={byOn} onChange={e => setBy(e.target.value as By)}>
          {BY.filter(([k]) => !oneSchool || k === 'plan' || k === 'pkg').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>} />}
    {detail && <Drawer closeOnOutside title={`${detail.label || 'Chưa ghi'} · ${detail.plans.size} đợt · ${detail.schools.size} trường`} onClose={() => setOpen(null)}>
      <DataTable<Row> id="tr-report-detail" className="ttwrap" fitCols simple noFoot noTools rows={detail.rows} rowKey={r => r.plan_id + r.org_id} noun="dòng"
        cols={[
          { key: 'd', label: 'Đợt', fixed: true, w: '30%', text: r => r.plan_name, cell: r => <b title={r.programs ?? ''}>{r.plan_name}</b> },
          ...(oneSchool ? [] : [{ key: 't', label: 'Trường', text: (r: Row) => r.org_name, cell: (r: Row) => r.org_name }]),
          { key: 'g', label: 'Gói', text: r => pkgName(pkgKey(r)), cell: r => pkgName(pkgKey(r)) },
          { key: 'm', label: 'Ghi nhận', text: r => r.record_mode === 'count' ? 'Số lượng' : 'Danh sách', cell: r => r.record_mode === 'count' ? 'Số lượng' : 'Danh sách' },
          { key: 'e', label: 'GV', text: r => String(r.enrolled), cell: r => r.enrolled },
          { key: 'p', label: 'Đạt', text: r => String(r.passed), cell: r => `${r.passed}/${r.enrolled}` },
          { key: 'c', label: 'Chứng nhận', text: r => String(r.certs), cell: r => r.certs },
          { key: 'fb', label: 'Hài lòng', num: true, text: r => String(r.fb_overall ?? ''), cell: r => r.fb_n ? <span title={`${r.fb_n} phiếu`}>{fbText(Math.round(Number(r.fb_overall) * 10) / 10)}</span> : '—' },
          { key: 's', label: 'Trạng thái', text: r => r.closed ? 'Đã kết thúc' : 'Đang triển khai', cell: r => <span className={'pill ' + (r.closed ? 'inactive' : 'good')}>{r.closed ? 'Đã kết thúc' : 'Đang triển khai'}</span> },
        ]} />
    </Drawer>}
  </>
}
