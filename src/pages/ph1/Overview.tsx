// Tổng quan phân hệ 1 · Quản trị KDI (183): trường đang dùng gói, phân bố theo gói / cấp, tiến độ triển khai,
// tiến độ dạy theo tuần, trường cần hỗ trợ, bảng theo trường. Bấm trường → Chương trình giáo dục › Trường áp dụng (mở sẵn trường).
// Số liệu tính ở ./status (useSchoolStatus), dùng chung với Trường áp dụng và Phân phối theo trường.
import { useEffect, useState } from 'react'
import { Drawer } from '../../components/Drawer'
import { RenewForm } from './term'
import { DataTable, type Col } from '../../components/DataTable'
import { MultiSelect } from '../../components/MultiSelect'
import { BarRows, DashCard, Progress, StatTiles, StepList, WeekChart, progressTone } from '../../components/Dash'
import { levelsNow, useEduLevels } from '../../lib/eduLevels'
import { currentYear, daysLeft, kRange, loadSchoolPkgs, shiftYear, spState, termShort, termState, useYears, yearLabel, type SchoolPkgRow } from '../../lib/schoolPackages'
import { PpctBar } from '../ppct/PpctBar'
import { CTGD_OPEN } from '../ppct/openTarget'
import { BEHIND, CREATE_BEFORE, PENDING_DAYS, SOON_WEEKS, pct, teachState, useSchoolStatus, type SchoolStatus } from './status'

export function Ph1OverviewKdi({ go }: { go?: (page: string) => void }) {
  useEduLevels()
  const [year, setYear] = useState(currentYear)
  const [fLevel, setFLevel] = useState<string[]>([])
  const [fProv, setFProv] = useState<string[]>([])
  const { schools, loaded, msg, weeks, packages, pkgColor, pkgName, rows, reload } = useSchoolStatus(year)
  const years = useYears(year)
  // 184: gói sắp hết hạn (năm cuối, còn ≤ 60 ngày) và đã hết hạn năm trước mà chưa gia hạn
  const [prev, setPrev] = useState<SchoolPkgRow[]>([])
  const [renewRows, setRenewRows] = useState<SchoolPkgRow[] | null>(null)
  useEffect(() => { if (year !== currentYear()) { setPrev([]); return } loadSchoolPkgs(shiftYear(year, -1)).then(r => setPrev(r.rows)) }, [year, rows])
  const usable = (r: SchoolPkgRow) => !!r.sp_id && !r.stop_reason && spState(r) !== 'ended'
  const expiring = rows.filter(r => usable(r) && termState(r) === 'expiring')
  const expired = prev.filter(r => usable(r) && r.to_year === shiftYear(year, -1)
    && !rows.some(c => c.org_id === r.org_id && c.sp_id && (c.grades ?? []).some(g => (r.grades ?? []).includes(g))))
  const ending = [...expiring, ...expired]
  const levelName = (c: string | null) => (c && levelsNow().find(l => l.code === c)?.name) || 'Chưa ghi cấp'
  type School = SchoolStatus

  const provs = [...new Set(schools.map(s => s.province ?? 'Chưa rõ tỉnh'))].sort((a, b) => a.localeCompare(b, 'vi'))
  const levels = [...new Set(schools.map(s => s.level ?? ''))]
  const shown = schools.filter(s => (!fLevel.length || fLevel.includes(s.level ?? '')) && (!fProv.length || fProv.includes(s.province ?? 'Chưa rõ tỉnh')))

  const open = (org: string) => { try { sessionStorage.setItem(CTGD_OPEN, JSON.stringify({ org, year })) } catch { /* bỏ qua */ } go?.('Chương trình giáo dục') }

  // Số liệu tổng
  const n = shown.length
  const slotsAll = shown.flatMap(s => s.ppct)
  const approved = slotsAll.filter(g => g.status === 'approved').length
  const T = shown.reduce((a, s) => a + s.total, 0), P = shown.reduce((a, s) => a + s.planned, 0), D = shown.reduce((a, s) => a + s.taught, 0)
  const help = shown.filter(s => s.issues.length)
  const helpBad = help.filter(s => s.issues.some(i => i.tone === 'bad')).length
  const pkgsUsed = packages.filter(p => shown.some(s => s.pkgs.includes(p.id)))
  const maxPkg = Math.max(1, ...pkgsUsed.map(p => shown.filter(s => s.pkgs.includes(p.id)).length))
  const lvRows = levels.map(l => ({ l, list: shown.filter(s => (s.level ?? '') === l) })).filter(x => x.list.length)
  const maxLv = Math.max(1, ...lvRows.map(x => x.list.length))
  const steps: [string, number][] = [
    ['Đã gắn gói', n],
    ['Gán chủ đề, học phần', shown.filter(s => !s.emptySlots).length],
    ['Có lịch năm học', shown.filter(s => s.hasCal).length],
    ['Có phân phối', shown.filter(s => s.ppct.some(g => g.status !== 'none')).length],
    ['Ban hành đủ khối', shown.filter(s => s.ppct.length && s.ppct.every(g => g.status === 'approved')).length],
    ['Đang dạy', shown.filter(s => s.taught > 0).length],
  ]
  // Biểu đồ tuần: cộng dồn theo tuần học, so với tổng tiết cả năm của các trường đang xem (cộng chung mọi trường)
  const nowWeek = Math.max(1, ...shown.map(s => s.week ?? 0))
  const scoped = T ? weeks : []
  const cum = (k: 'planned' | 'taught') => { let a = 0; return Array.from({ length: nowWeek }, (_, i) => { a += scoped.find(w => w.week === i + 1)?.[k] ?? 0; return pct(a, T) }) }
  const allSel = !fLevel.length && !fProv.length

  const status = teachState
  const pkgCell = (s: School) => <span className="dash-issues">{s.pkgs.map(id => <span key={id} className="pill" style={{ background: pkgColor(id) + '22', color: pkgColor(id) }}>{pkgName(id)}</span>)}</span>
  const progCell = (s: School) => <Progress pct={s.total ? pct(s.taught, s.total) : null} plan={s.total ? pct(s.planned, s.total) : null} />
  const assignText = (s: School) => s.emptySlots ? `Thiếu ${s.emptySlots}/${s.slots.length} khối` : 'Đủ'
  const base: Col<School>[] = [
    { key: 'name', label: 'Trường', fixed: true, text: s => s.name, cell: s => <b>{s.name}</b> },
    { key: 'prov', label: 'Tỉnh / Thành phố', off: true, text: s => s.province ?? '', cell: s => s.province ?? '—' },
    { key: 'lv', label: 'Cấp', text: s => levelName(s.level), cell: s => levelName(s.level) },
    { key: 'pkg', label: 'Gói', text: s => s.pkgs.map(pkgName).join(', '), values: s => s.pkgs.map(pkgName), cell: pkgCell },
    { key: 'gr', label: 'Khối', off: true, text: s => kRange(s.grades), cell: s => kRange(s.grades) },
    { key: 'asg', label: 'Gán chủ đề', text: assignText, cell: s => <span className={'pill ' + (s.emptySlots ? 'bad' : 'good')}>{assignText(s)}</span> },
    { key: 'pp', label: 'Phân phối', text: s => `${s.ppct.filter(g => g.status === 'approved').length}/${s.ppct.length}`, cell: s => <PpctBar grades={s.ppct} /> },
    { key: 'prog', label: 'Tiến độ dạy', text: s => s.total ? String(pct(s.taught, s.total)) : '', cell: progCell },
  ]
  const helpCols: Col<School>[] = [...base.filter(c => c.key !== 'gr'),
    { key: 'iss', label: 'Cần hỗ trợ', text: s => s.issues.map(i => i.text).join(', '), values: s => s.issues.map(i => i.text.replace(/\d+/g, 'N')),
      cell: s => <span className="dash-issues">{s.issues.map(i => <span key={i.text} className={'pill ' + i.tone}>{i.text}</span>)}</span> }]
  const allCols: Col<School>[] = [...base,
    { key: 'st', label: 'Tình trạng', text: s => status(s)[0], cell: s => { const [t, tone] = status(s); return <span className={'pill ' + (tone ?? '')}>{t}</span> } }]

  return <div className="dash">
    <div className="dash-flt">
      <select aria-label="Năm học" value={year} onChange={e => setYear(e.target.value)}>
        {years.map(y => <option key={y} value={y}>Năm học {yearLabel(y)}</option>)}</select>
      <MultiSelect value={fLevel} onChange={setFLevel} options={levels.map(l => [l, levelName(l || null)] as [string, string])} placeholder="Cấp học" ariaLabel="Cấp học" compact />
      <MultiSelect value={fProv} onChange={setFProv} options={provs.map(p => [p, p] as [string, string])} placeholder="Tỉnh / Thành phố" ariaLabel="Tỉnh / Thành phố" compact />
    </div>
    {msg && <p className="msg err" role="status">{msg}</p>}
    <StatTiles items={[
      { label: 'Trường đang dùng gói', value: loaded ? n : '…', unit: 'trường', sub: pkgsUsed.map(p => `${pkgName(p.id)}: ${shown.filter(s => s.pkgs.includes(p.id)).length}`).join(' · ') },
      { label: 'Đã gắn gói xong', value: `${steps[1][1]}/${n}`, unit: 'trường', sub: 'gói + chủ đề, học phần' },
      { label: 'Phân phối ban hành', value: `${approved}/${slotsAll.length}`, unit: `khối · ${pct(approved, slotsAll.length)}%`, sub: `${steps[4][1]} trường xong cả trường` },
      { label: 'Tiến độ dạy', value: T ? `${pct(D, T)}%` : '—', unit: T ? `/ kế hoạch ${pct(P, T)}%` : '', sub: T ? (D >= P ? 'đúng kế hoạch' : `chậm ${pct(P - D, T)}%`) : 'chưa có bản ban hành', tone: T ? progressTone(pct(D, T), pct(P, T)) : undefined },
      { label: 'Trường cần hỗ trợ', value: help.length, unit: 'trường', sub: helpBad ? `${helpBad} nghiêm trọng` : undefined, tone: help.length ? 'bad' : undefined },
      { label: 'Gói sắp hết hạn', value: new Set(ending.map(r => r.org_id)).size, unit: 'trường', sub: expired.length ? `${new Set(expired.map(r => r.org_id)).size} đã hết hạn` : 'trong 60 ngày tới', tone: ending.length ? 'warn' : undefined },
    ]} />
    {renewRows && <Drawer title={`Gia hạn gói · ${new Set(renewRows.map(r => r.org_id)).size} trường`} closeOnOutside={false} onClose={() => setRenewRows(null)}>
      <RenewForm rows={renewRows} packages={packages} pkgName={id => pkgName(id ?? '')} onCancel={() => setRenewRows(null)} onSaved={() => { setRenewRows(null); reload() }} />
    </Drawer>}
    <div className="dash-row" style={{ gridTemplateColumns: '1fr 1.1fr 1.25fr' }}>
      <DashCard title="Phân bố theo gói" right={`${n} trường`} info="Số trường đang dùng mỗi gói. Trường dùng nhiều gói (mỗi khối một gói) được tính ở từng gói.">
        <BarRows max={maxPkg} rows={pkgsUsed.map(p => { const c = shown.filter(s => s.pkgs.includes(p.id)).length
          return { key: p.id, label: pkgName(p.id), parts: [{ v: c, color: pkgColor(p.id) }], right: `${c} · ${pct(c, n)}%` } })} />
      </DashCard>
      <DashCard title="Phân bố theo cấp × gói" info="Số trường mỗi cấp học, chia màu theo gói. Bấm một cấp để chỉ xem cấp đó.">
        <BarRows max={maxLv} legend={pkgsUsed.map(p => ({ label: pkgName(p.id), color: pkgColor(p.id) }))}
          rows={lvRows.map(x => ({ key: x.l || '-', label: levelName(x.l || null), right: `${x.list.length} trường`, onClick: () => setFLevel([x.l]),
            parts: pkgsUsed.map(p => ({ v: x.list.filter(s => s.pkgs[0] === p.id).length, color: pkgColor(p.id), title: pkgName(p.id) })) }))} />
      </DashCard>
      <DashCard title="Tiến độ triển khai" info="Số trường đã qua từng bước, từ gắn gói tới khi giáo viên bắt đầu ghi nhận đã dạy.">
        <StepList total={n} unit="trường " steps={steps.map(([label, c]) => ({ label, n: c }))} />
      </DashCard>
    </div>
    <div className="dash-row" style={{ gridTemplateColumns: 'minmax(260px, 300px) 1fr' }}>
      <DashCard title="Tiến độ dạy theo tuần" info={`% tiết đã dạy so với tổng tiết cả năm, cộng dồn theo tuần học. Nét đứt: kế hoạch theo phân phối đã ban hành.${allSel ? '' : ' Biểu đồ tính trên mọi trường, chưa theo bộ lọc.'}`}>
        {T ? <WeekChart plan={cum('planned')} done={cum('taught')} upto={nowWeek} /> : <p className="sub">Chưa có bản phân phối nào được ban hành.</p>}
      </DashCard>
      <DashCard title="Trường cần hỗ trợ" right={`${help.length} trường`}
        info={`Tự lọc: chưa gán chủ đề, chưa có lịch năm học, chưa tạo phân phối khi còn ${CREATE_BEFORE} tuần vào năm học, chờ duyệt quá ${PENDING_DAYS} ngày, dạy chậm hơn kế hoạch trên ${BEHIND}%, chủ đề ${SOON_WEEKS} tuần tới thiếu học liệu.`}>
        <DataTable id="ph1-kdi-help" className="ttwrap" fitCols simple noFoot rows={help} rowKey={s => s.org_id} cols={helpCols} noun="trường"
          onRow={s => open(s.org_id)} empty={loaded ? 'Không có trường nào cần hỗ trợ.' : 'Đang tải…'} />
      </DashCard>
    </div>
    {/* 184: gói sắp hết hạn (đặt trên bảng Theo trường, chốt 04/12) */}
    {ending.length > 0 && <DashCard title="Gói sắp hết hạn" right={`${ending.length} gói`} info="Gói ở năm học cuối của thời hạn, còn 60 ngày trở xuống, và gói đã hết hạn năm trước mà chưa gia hạn. Tick chọn rồi bấm Gia hạn.">
      <DataTable<SchoolPkgRow> id="ph1-kdi-ending" className="ttwrap" fitCols simple noFoot rows={ending} rowKey={r => r.sp_id!} noun="gói"
        bulk={(sel, clear) => <button type="button" className="primary" onClick={() => { setRenewRows(sel); clear() }}>Gia hạn ({sel.length})</button>}
        onRow={r => open(r.org_id)}
        cols={[
          { key: 'n', label: 'Trường', fixed: true, text: r => r.name, cell: r => <b>{r.name}</b> },
          { key: 'p', label: 'Gói', text: r => pkgName(r.package_id!), cell: r => <span className="pill" style={{ background: pkgColor(r.package_id!) + '22', color: pkgColor(r.package_id!) }}>{pkgName(r.package_id!)}</span> },
          { key: 'k', label: 'Khối', text: r => kRange(r.grades ?? []), cell: r => kRange(r.grades ?? []) },
          { key: 't', label: 'Thời hạn', text: r => termShort(r), cell: r => termShort(r) },
          { key: 'h', label: 'Hết hạn', text: r => String(daysLeft(r)), cell: r => { const d = daysLeft(r); return <span className={'pill ' + (d < 0 ? 'bad' : 'warn')}>{d < 0 ? 'đã hết hạn' : `còn ${d} ngày`}</span> } },
        ]} />
    </DashCard>}
    <DashCard title="Theo trường" right={`${shown.length} trường`}>
      <DataTable id="ph1-kdi-schools" rows={shown} rowKey={s => s.org_id} cols={allCols} noun="trường" onRow={s => open(s.org_id)}
        empty={loaded ? (schools.length ? 'Không có trường nào khớp bộ lọc.' : `Chưa có trường nào được gán gói trong năm học ${yearLabel(year)}.`) : 'Đang tải…'} />
    </DashCard>
  </div>
}
