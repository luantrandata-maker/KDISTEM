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
import { BarRows, DashCard, Progress, StatTiles } from '../../components/Dash'
import { levelOf, useEduLevels } from '../../lib/eduLevels'

type Row = { plan_id: string; plan_code: string | null; plan_name: string; year_name: string | null; term: string | null; starts_on: string | null; ends_on: string | null
  closed: boolean; org_id: string; org_name: string; level: string | null; province: string | null; ward: string | null; parent_name: string | null; record_mode: 'list' | 'count'; result_source: string
  pkg_id: string | null; pkg_title: string | null; programs: string | null; quota: number | null; enrolled: number; passed: number; failed: number; certs: number
  att_pct: number | null; hours: number; fb_n: number; fb_overall: number | null; fb_avg: number | null }
type Sum = { key: string; label: string; plans: Set<string>; schools: Set<string>; enrolled: number; passed: number; failed: number; certs: number; hours: number; closed: number; rows: Row[]
  fbN: number; fbSum: number }

const COLORS = ['#1f5bb8', '#0f766e', '#9333ea', '#c2410c', '#0f3a76', '#15803d', '#b45309', '#be185d']
const GOOD = '#15803d', REST = '#cbd5e1'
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
  const [year, setYear] = useState<string[]>([])
  const [fPkg, setFPkg] = useState<string[]>([])
  const [fProv, setFProv] = useState<string[]>([])
  const [fWard, setFWard] = useState<string[]>([])
  const [fPar, setFPar] = useState<string[]>([])
  const [area, setArea] = useState<'prov' | 'par' | 'ward' | null>(null)   // null = tự chọn: một tỉnh thì xem theo xã / phường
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
  const years = useMemo(() => [...new Set(all.map(r => r.year_name).filter(Boolean) as string[])].sort().reverse(), [all])
  const inYear = all.filter(r => !year.length || year.includes(r.year_name ?? ''))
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
  const areaOn = area ?? (provs.length <= 1 ? 'ward' : 'prov')
  const byLv = sum(shown, r => [r.level ?? '', lvName(r.level)]).sort((a, b) => (levelOf(a.key)?.sort ?? 99) - (levelOf(b.key)?.sort ?? 99))
  const byPlan = sum(shown, r => [r.plan_id, r.plan_name]).sort((a, b) => (b.rows[0].starts_on ?? '').localeCompare(a.rows[0].starts_on ?? ''))
  const bySchool = sum(shown, r => [r.org_id, r.org_name]).sort((a, b) => a.label.localeCompare(b.label, 'vi'))
  const parts = (pkgOf: (r: Row) => string, list: Row[]) => pkgs.map(([k]) => ({ v: list.filter(r => pkgOf(r) === k).reduce((a, r) => a + r.enrolled, 0), color: pkgColor(k), title: pkgName(k) }))
  const legend = pkgs.filter(([k]) => shown.some(r => pkgKey(r) === k)).map(([k, l]) => ({ label: l, color: pkgColor(k) }))
  const maxOf = (l: Sum[]) => Math.max(1, ...l.map(a => a.enrolled))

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
  const detail = open ? bySchool.find(a => a.key === open) : undefined
  function exportX() {
    downloadXlsx(`bao-cao-dao-tao${year.length === 1 ? '-' + year[0] : ''}`, [
      { key: 'd', label: 'Đợt', width: 34 }, { key: 'y', label: 'Năm học' }, { key: 'g', label: 'Gói', width: 26 }, { key: 't', label: 'Trường', width: 32 },
      { key: 'v', label: 'Tỉnh / Thành phố', width: 20 }, { key: 'pa', label: 'Đơn vị quản lý', width: 24 }, { key: 'w', label: 'Xã / phường', width: 20 }, { key: 'l', label: 'Cấp' }, { key: 'm', label: 'Cách ghi nhận' }, { key: 'e', label: 'Giáo viên' },
      { key: 'p', label: 'Đạt' }, { key: 'f', label: 'Chưa đạt' }, { key: 'r', label: 'Tỉ lệ đạt (%)' }, { key: 'c', label: 'Chứng nhận' }, { key: 'h', label: 'Giờ bồi dưỡng' }, { key: 'fn', label: 'Số phiếu đánh giá' }, { key: 'fo', label: 'Hài lòng chung (/5)' }, { key: 'fa', label: 'TB 6 tiêu chí (/5)' }, { key: 's', label: 'Trạng thái' }],
      shown.map(r => [r.plan_name, r.year_name ?? '', r.pkg_title ?? r.programs ?? '', r.org_name, prov(r), par(r), ward(r), lvName(r.level), r.record_mode === 'count' ? 'Số lượng' : 'Danh sách',
        r.enrolled, r.passed, r.failed, pct(r.passed, r.enrolled), r.certs, Number(r.hours) || 0, r.fb_n, r.fb_overall ?? '', r.fb_avg ?? '', r.closed ? 'Đã kết thúc' : 'Đang triển khai']))
  }
  const filtered = year.length + fPkg.length + fProv.length + fWard.length + fPar.length + fLv.length + fOrg.length + fPlan.length + fSt.length > 0

  return <div className="dash">
    <div className="dash-flt">
      <MultiSelect value={year} onChange={setYear} options={years.map(y => [y, `Năm học ${y}`] as [string, string])} placeholder="Năm học" ariaLabel="Năm học" compact />
      <MultiSelect value={fPkg} onChange={setFPkg} options={pkgs.map(([k, l]) => [k, l] as [string, string])} placeholder="Gói" ariaLabel="Gói" compact />
      {provs.length > 1 && <MultiSelect value={fProv} onChange={setFProv} options={provs.map(p => [p, p] as [string, string])} placeholder="Tỉnh / Thành phố" ariaLabel="Tỉnh / Thành phố" compact />}
      {!oneSchool && <MultiSelect value={fPar} onChange={setFPar} options={[...new Set(inYear.map(par))].sort((x, y) => x.localeCompare(y, 'vi')).map(w => [w, w] as [string, string])} placeholder="Đơn vị quản lý" ariaLabel="Đơn vị quản lý" compact />}
      {!oneSchool && <MultiSelect value={fWard} onChange={setFWard} options={[...new Set(inYear.map(ward))].sort((x, y) => x.localeCompare(y, 'vi')).map(w => [w, w] as [string, string])} placeholder="Xã / phường" ariaLabel="Xã / phường" compact />}
      {!oneSchool && <MultiSelect value={fLv} onChange={setFLv} options={[...new Set(inYear.map(r => r.level ?? ''))].map(l => [l, lvName(l || null)] as [string, string])} placeholder="Cấp học" ariaLabel="Cấp học" compact />}
      {!oneSchool && <MultiSelect value={fOrg} onChange={setFOrg} options={[...new Map(inYear.map(r => [r.org_id, r.org_name])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'vi'))} placeholder="Trường" ariaLabel="Trường" compact />}
      <MultiSelect value={fPlan} onChange={setFPlan} options={[...new Map(inYear.map(r => [r.plan_id, r.plan_name])).entries()]} placeholder="Đợt" ariaLabel="Đợt" compact />
      <MultiSelect value={fSt} onChange={setFSt} options={[['open', 'Đang triển khai'], ['closed', 'Đã kết thúc']]} placeholder="Trạng thái đợt" ariaLabel="Trạng thái đợt" compact />
      {filtered && <button type="button" className="linkbtn" onClick={() => { setYear([]); setFPkg([]); setFProv([]); setFWard([]); setFPar([]); setFLv([]); setFOrg([]); setFPlan([]); setFSt([]) }}>Bỏ lọc</button>}
      <span className="dash-flt-end"><button type="button" onClick={exportX} disabled={!shown.length}>Xuất Excel</button></span>
    </div>
    {!all.length ? <div className="panel"><p className="sub">Chưa có đợt đào tạo nào đã ban hành và gán trường trong phạm vi của bạn.</p></div> : <>
      <StatTiles items={[
        { label: 'Đợt đào tạo', value: tot?.plans.size ?? 0, unit: 'đợt', sub: `${tot?.closed ?? 0} đã kết thúc` },
        { label: 'Trường tham gia', value: tot?.schools.size ?? 0, unit: 'trường' },
        { label: 'Giáo viên tham gia', value: num(tot?.enrolled ?? 0), unit: 'lượt', sub: `${num(tot?.hours ?? 0)} giờ bồi dưỡng` },
        { label: 'Tỉ lệ đạt', value: tot?.enrolled ? `${pct(tot.passed, tot.enrolled)}%` : '—', sub: `${num(tot?.passed ?? 0)} Đạt · ${num(tot?.failed ?? 0)} Chưa đạt`,
          tone: !tot?.enrolled ? undefined : pct(tot.passed, tot.enrolled) >= 80 ? 'good' : pct(tot.passed, tot.enrolled) >= 50 ? 'warn' : 'bad' },
        { label: 'Chứng nhận đã cấp', value: num(tot?.certs ?? 0), unit: 'chứng nhận' },
        { label: 'Hài lòng chung', value: fbText(fb(tot)), sub: tot?.fbN ? `${num(tot.fbN)} phiếu đánh giá sau khoá` : 'Chưa có phiếu đánh giá',
          tone: fb(tot) == null ? undefined : fb(tot)! >= 4 ? 'good' : fb(tot)! >= 3 ? 'warn' : 'bad' },
      ]} />
      <div className="dash-row" style={{ gridTemplateColumns: oneSchool ? '1fr' : '1fr 1fr 1fr' }}>
        <DashCard title="Phân bố theo gói" right={`${num(tot?.enrolled ?? 0)} GV`} info="Số lượt giáo viên tham gia theo gói đào tạo của đợt. Đợt không dùng gói nằm ở Chương trình khác. Bấm một gói để lọc cả màn, bấm lại để bỏ.">
          <BarRows max={maxOf(byPkg)} rows={byPkg.map(a => ({ key: a.key, label: a.label, onClick: () => tog(setFPkg, a.key), on: fPkg.includes(a.key),
            parts: [{ v: a.enrolled, color: pkgColor(a.key) }], right: `${num(a.enrolled)} GV · ${a.schools.size} trường` }))} />
        </DashCard>
        {!oneSchool && <DashCard title={areaOn === 'ward' ? 'Phân bố theo xã / phường' : areaOn === 'par' ? 'Phân bố theo đơn vị quản lý' : 'Phân bố theo tỉnh'} right={<span className="segmented viewtoggle" role="group" aria-label="Xem theo địa bàn">
            {([['prov', 'Tỉnh'], ['par', 'Đơn vị quản lý'], ['ward', 'Xã / phường']] as const).map(([k, l]) => <button key={k} type="button" className={areaOn === k ? 'on' : ''} aria-pressed={areaOn === k} onClick={() => setArea(k)}>{l}</button>)}</span>}
          info="Số lượt giáo viên theo địa bàn của trường, chia màu theo gói; xem theo tỉnh, theo đơn vị quản lý trực tiếp (Sở / Phòng) hoặc theo xã / phường (ghi ở hồ sơ trường). Bấm một dòng để lọc cả màn, bấm lại để bỏ.">
          {areaOn === 'par'
            ? <BarRows max={maxOf(byPar)} legend={legend} rows={byPar.map(a => ({ key: a.key, label: a.label, onClick: () => tog(setFPar, a.key), on: fPar.includes(a.key),
                parts: parts(pkgKey, a.rows), right: `${a.schools.size} trường` }))} />
            : areaOn === 'ward'
            ? <BarRows max={maxOf(byWard)} legend={legend} rows={byWard.map(a => ({ key: a.key, label: a.label, onClick: () => tog(setFWard, a.key), on: fWard.includes(a.key),
                parts: parts(pkgKey, a.rows), right: `${a.schools.size} trường` }))} />
            : <BarRows max={maxOf(byProv)} legend={legend} rows={byProv.map(a => ({ key: a.key, label: a.label, onClick: () => tog(setFProv, a.key), on: fProv.includes(a.key),
                parts: parts(pkgKey, a.rows), right: `${a.schools.size} trường` }))} />}
        </DashCard>}
        {!oneSchool && <DashCard title="Phân bố theo cấp" info="Số lượt giáo viên theo cấp học của trường, chia màu theo gói. Bấm một cấp để lọc cả màn, bấm lại để bỏ.">
          <BarRows max={maxOf(byLv)} legend={legend} rows={byLv.map(a => ({ key: a.key || '-', label: a.label, onClick: () => tog(setFLv, a.key), on: fLv.includes(a.key),
            parts: parts(pkgKey, a.rows), right: `${a.schools.size} trường` }))} />
        </DashCard>}
      </div>
      <DashCard title="Tiến độ theo đợt" right={`${byPlan.length} đợt`} info="Mỗi thanh là số giáo viên của đợt: phần xanh là Đạt. Trường ghi số lượng tính Đạt theo số chứng nhận đã nhập. Bấm một đợt để lọc cả màn, bấm lại để bỏ.">
        <BarRows max={maxOf(byPlan)} legend={[{ label: 'Đạt', color: GOOD }, { label: 'Chưa đạt / chưa có kết quả', color: REST }]}
          rows={byPlan.map(a => ({ key: a.key, label: a.label, onClick: () => tog(setFPlan, a.key), on: fPlan.includes(a.key),
            parts: [{ v: a.passed, color: GOOD, title: 'Đạt' }, { v: Math.max(0, a.enrolled - a.passed), color: REST, title: 'Chưa đạt / chưa có kết quả' }],
            right: `${a.passed}/${a.enrolled} · ${pct(a.passed, a.enrolled)}%`, note: (a.closed ? 'Đã kết thúc' : 'Đang triển khai') + (fb(a) != null ? ` · hài lòng ${fbText(fb(a))}` : '') }))} />
      </DashCard>
      <DashCard title="Theo trường" right={`${bySchool.length} trường`} info="Số liệu của từng trường theo bộ lọc đang chọn. Bấm một dòng để xem các đợt của trường.">
        <DataTable id="tr-report-schools" className="ttwrap" fitCols simple noFoot rows={bySchool} rowKey={a => a.key} cols={sCols} noun="trường"
          onRow={a => setOpen(a.key)} empty="Không có số liệu khớp bộ lọc." />
      </DashCard>
    </>}
    {detail && <Drawer closeOnOutside title={`${detail.label} · ${detail.plans.size} đợt`} onClose={() => setOpen(null)}>
      <DataTable<Row> id="tr-report-school-plans" className="ttwrap" fitCols simple noFoot noTools rows={detail.rows} rowKey={r => r.plan_id} noun="đợt"
        cols={[
          { key: 'd', label: 'Đợt', fixed: true, w: '34%', text: r => r.plan_name, cell: r => <b title={r.programs ?? ''}>{r.plan_name}</b> },
          { key: 'g', label: 'Gói', text: r => pkgName(pkgKey(r)), cell: r => pkgName(pkgKey(r)) },
          { key: 'm', label: 'Ghi nhận', text: r => r.record_mode === 'count' ? 'Số lượng' : 'Danh sách', cell: r => r.record_mode === 'count' ? 'Số lượng' : 'Danh sách' },
          { key: 'e', label: 'GV', text: r => String(r.enrolled), cell: r => r.enrolled },
          { key: 'p', label: 'Đạt', text: r => String(r.passed), cell: r => `${r.passed}/${r.enrolled}` },
          { key: 'c', label: 'Chứng nhận', text: r => String(r.certs), cell: r => r.certs },
          { key: 'fb', label: 'Hài lòng', num: true, text: r => String(r.fb_overall ?? ''), cell: r => r.fb_n ? <span title={`${r.fb_n} phiếu`}>{fbText(Math.round(Number(r.fb_overall) * 10) / 10)}</span> : '—' },
          { key: 's', label: 'Trạng thái', text: r => r.closed ? 'Đã kết thúc' : 'Đang triển khai', cell: r => <span className={'pill ' + (r.closed ? 'inactive' : 'good')}>{r.closed ? 'Đã kết thúc' : 'Đang triển khai'}</span> },
        ]} />
    </Drawer>}
  </div>
}
