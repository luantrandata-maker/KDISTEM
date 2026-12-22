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
import { loadSchoolTraining, type SchoolTraining } from './TruongApDung'
import { isExpiring, orgPacks, PACK_STATE, type PackState } from './schoolPacks'
import { yearLabel } from '../../lib/schoolPackages'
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
// 22/12: dòng Tổng hiện cả khi trường có gói mà chưa có đợt (tot rỗng) → không được lỗi trắng trang
const num = (n: number | null | undefined) => (n ?? 0).toLocaleString('vi-VN')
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
  const [fPS, setFPS] = useState<string[]>([])
  const [packs, setPacks] = useState<SchoolTraining[]>([])
  const [orgMeta, setOrgMeta] = useState<Map<string, { ward: string | null; par: string | null }>>(new Map())
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => {
    supabase.rpc('training_report_ph2', { p_year: null }).then(({ data, error }) => {
      if (error) { setErr(errText(error.message)); setRows([]) } else setRows((data as Row[]) ?? [])
    })
    // 21/12: gói đào tạo của trường (tab Trường áp dụng); địa bàn của trường có gói mà chưa có đợt lấy từ organizations
    loadSchoolTraining().then(async r => {
      setPacks(r.rows)
      const ids = [...new Set(r.rows.map(p => p.org_id))]
      if (!ids.length) return
      const { data } = await supabase.from('organizations').select('id, ward, parent:organizations!parent_id(name)').in('id', ids)
      setOrgMeta(new Map(((data ?? []) as unknown as { id: string; ward: string | null; parent: { name: string } | null }[]).map(o => [o.id, { ward: o.ward?.trim() || null, par: o.parent?.name ?? null }])))
    })
  }, [])
  const all = rows ?? []
  const yearOf = (r: Row) => r.year_name ?? (r.starts_on ? currentYear(new Date(r.starts_on + 'T00:00:00')) : null)
  const years = useMemo(() => [...new Set([currentYear(), ...all.map(r => yearOf(r)).filter(Boolean) as string[]])].sort().reverse(), [all])
  const inYear = all.filter(r => { const y = yearOf(r); return !year.length || y == null || year.includes(y) })
  // Gói theo tên gói đào tạo: đợt và gói của trường lọc / gom chung một danh sách
  const pkgKey = (r: Row) => r.pkg_title ?? NOPKG
  const pkgs = useMemo(() => {
    const m = new Map<string, string>(); all.forEach(r => m.set(pkgKey(r), r.pkg_title ?? 'Chương trình khác (không phải gói)')); packs.forEach(p => m.set(p.title, p.title))
    return [...m.entries()].sort((a, b) => (a[0] === NOPKG ? 1 : 0) - (b[0] === NOPKG ? 1 : 0) || a[1].localeCompare(b[1], 'vi'))
  }, [all, packs])
  const pkgColor = (k: string) => k === NOPKG ? '#94a3b8' : COLORS[Math.max(0, pkgs.findIndex(p => p[0] === k)) % COLORS.length]
  const pkgName = (k: string) => pkgs.find(p => p[0] === k)?.[1] ?? '—'
  const prov = (r: Row) => r.province ?? 'Chưa rõ tỉnh'
  const ward = (r: Row) => r.ward ?? 'Chưa ghi xã / phường'
  const par = (r: Row) => r.parent_name ?? 'Không có đơn vị quản lý'
  const lvName = (c: string | null) => (c && levelOf(c)?.name) || 'Chưa ghi cấp'
  const stOf = (r: Row) => r.closed ? 'closed' : 'open'
  const provs = [...new Set(inYear.map(prov))].sort((a, b) => a.localeCompare(b, 'vi'))
  const oneSchool = new Set([...all.map(r => r.org_id), ...packs.map(p => p.org_id)]).size <= 1
  // Gói của trường theo bộ lọc Gói (tên); trạng thái gói mỗi trường (schoolPacks)
  const op = orgPacks(packs.filter(p => !fPkg.length || fPkg.includes(p.title)))
  const psOf = (o: string): PackState => op.get(o)?.state ?? 'none'
  const rowOf = new Map(all.map(r => [r.org_id, r]))
  const packOf = new Map(packs.map(p => [p.org_id, p]))
  // Lọc cả màn: năm học + mọi bộ lọc (thanh phân bố bật / tắt cùng bộ lọc này)
  const shown = inYear.filter(r => (!fPkg.length || fPkg.includes(pkgKey(r))) && (!fProv.length || fProv.includes(prov(r))) && (!fWard.length || fWard.includes(ward(r))) && (!fPar.length || fPar.includes(par(r))) && (!fLv.length || fLv.includes(r.level ?? ''))
    && (!fOrg.length || fOrg.includes(r.org_id)) && (!fPlan.length || fPlan.includes(r.plan_id)) && (!fSt.length || fSt.includes(stOf(r))) && (!fPS.length || fPS.includes(psOf(r.org_id))))
  const tot = sum(shown, () => ['all', ''])[0]
  const byPkg = sum(shown, r => [pkgKey(r), pkgName(pkgKey(r))]).sort((a, b) => b.enrolled - a.enrolled)
  const byProv = sum(shown, r => [prov(r), prov(r)]).sort((a, b) => b.schools.size - a.schools.size || a.label.localeCompare(b.label, 'vi'))
  const byWard = sum(shown, r => [ward(r), ward(r)]).sort((a, b) => b.schools.size - a.schools.size || a.label.localeCompare(b.label, 'vi'))
  const byPar = sum(shown, r => [par(r), par(r)]).sort((a, b) => b.schools.size - a.schools.size || a.label.localeCompare(b.label, 'vi'))
  const byLv = sum(shown, r => [r.level ?? '', lvName(r.level)]).sort((a, b) => (levelOf(a.key)?.sort ?? 99) - (levelOf(b.key)?.sort ?? 99))
  const byPlan = sum(shown, r => [r.plan_id, r.plan_name]).sort((a, b) => (b.rows[0].starts_on ?? '').localeCompare(a.rows[0].starts_on ?? ''))
  // Trường có gói nhưng chưa có đợt trong năm / bộ lọc vẫn hiện (dòng trống số đợt), trừ khi đang lọc theo đợt
  const empty = (key: string, label: string): Sum => ({ key, label, plans: new Set(), schools: new Set(), enrolled: 0, passed: 0, failed: 0, certs: 0, hours: 0, closed: 0, rows: [], fbN: 0, fbSum: 0 })
  const packOnly = !fPlan.length && !fSt.length ? packs.filter(p => {
    const r = rowOf.get(p.org_id)
    return (!fPkg.length || fPkg.includes(p.title)) && (!fProv.length || fProv.includes(p.province_name ?? 'Chưa rõ tỉnh')) && (!fLv.length || fLv.includes(p.level ?? ''))
      && (!fWard.length || fWard.includes(r ? ward(r) : orgMeta.get(p.org_id)?.ward ?? 'Chưa ghi xã / phường')) && (!fPar.length || fPar.includes(r ? par(r) : orgMeta.get(p.org_id)?.par ?? 'Không có đơn vị quản lý')) && (!fOrg.length || fOrg.includes(p.org_id)) && (!fPS.length || fPS.includes(psOf(p.org_id)))
  }) : []
  const bySchool = [...sum(shown, r => [r.org_id, r.org_name]), ...[...new Map(packOnly.map(p => [p.org_id, p.org_name])).entries()].filter(([o]) => !shown.some(r => r.org_id === o)).map(([o, n]) => empty(o, n))]
    .sort((a, b) => a.label.localeCompare(b.label, 'vi'))
  const scopeOrgs = new Set(bySchool.map(a => a.key))
  const liveIn = (o: string) => op.get(o)?.live ?? []
  const packSum = (orgs: string[]) => { const ps = orgs.flatMap(liveIn); return { seats: ps.reduce((a, p) => a + (p.seats ?? 0), 0), used: ps.reduce((a, p) => a + (p.seats ? p.seats_used ?? 0 : 0), 0) } }
  const totPack = packSum([...scopeOrgs])
  const withPack = [...scopeOrgs].filter(o => liveIn(o).length).length
  for (const t of new Set(packOnly.filter(p => p.state === 'live').map(p => p.title))) if (!byPkg.some(a => a.key === t)) byPkg.push(empty(t, t))
  const pkgLive = (t: string) => [...scopeOrgs].flatMap(o => liveIn(o).filter(p => p.title === t))

  if (!rows) return err ? <p className="msg">{err}</p> : <p className="sub">Đang tải…</p>
  const rate = (a: Sum) => <Progress pct={a.enrolled ? pct(a.passed, a.enrolled) : null} />
  const mRow = (a: Sum) => a.rows[0] ?? rowOf.get(a.key)
  const mProv = (a: Sum) => mRow(a) ? prov(mRow(a)!) : packOf.get(a.key)?.province_name ?? 'Chưa rõ tỉnh'
  const mPar = (a: Sum) => mRow(a) ? par(mRow(a)!) : orgMeta.get(a.key)?.par ?? 'Không có đơn vị quản lý'
  const mWard = (a: Sum) => mRow(a) ? ward(mRow(a)!) : orgMeta.get(a.key)?.ward ?? 'Chưa ghi xã / phường'
  const mLv = (a: Sum) => mRow(a)?.level ?? packOf.get(a.key)?.level ?? null
  // Gói của dòng trường: gói đang dùng (Trường áp dụng) + gói của các đợt đã tham gia
  const gOf = (a: Sum) => [...new Set([...liveIn(a.key).map(p => p.title), ...a.rows.map(pkgKey)])]
  const sCols: Col<Sum>[] = [
    { key: 'n', label: 'Trường', fixed: true, w: '30%', text: a => a.label, cell: a => <b>{a.label}</b> },
    { key: 'pv', label: 'Tỉnh / Thành phố', off: provs.length <= 1, text: a => mProv(a), cell: a => mProv(a) },
    { key: 'pa', label: 'Đơn vị quản lý', text: a => mPar(a), cell: a => mPar(a) },
    { key: 'wd', label: 'Xã / phường', text: a => mWard(a), cell: a => mWard(a) },
    { key: 'lv', label: 'Cấp', text: a => lvName(mLv(a)), cell: a => lvName(mLv(a)) },
    { key: 'pk', label: 'Gói', text: a => gOf(a).map(pkgName).join(', '), values: a => gOf(a).map(pkgName),
      cell: a => <span className="dash-issues">{gOf(a).map(k => <span key={k} className="pill" style={{ background: pkgColor(k) + '22', color: pkgColor(k) }}>{pkgName(k)}</span>)}</span> },
    // 21/12: gói đào tạo của trường (tab Trường áp dụng)
    { key: 'gs', label: 'Trạng thái gói', text: a => PACK_STATE[psOf(a.key)][0], vfirst: Object.values(PACK_STATE).map(x => x[0]),
      cell: a => <span className={'pill ' + PACK_STATE[psOf(a.key)][1]}>{PACK_STATE[psOf(a.key)][0]}</span> },
    { key: 'th', label: 'Thời hạn', text: a => liveIn(a.key).map(p => p.to_year ?? '').join(' '), cell: a => liveIn(a.key).length ? liveIn(a.key).map(p => `đến ${yearLabel(p.to_year ?? '')}`).join(', ') : '—' },
    { key: 'hd', label: 'Hợp đồng', off: true, text: a => liveIn(a.key).map(p => p.contract_no ?? '').join(' '), cell: a => liveIn(a.key).map(p => p.contract_no).filter(Boolean).join(', ') || '—' },
    { key: 'gv', label: 'GV theo HĐ', num: true, text: a => String(packSum([a.key]).seats), cell: a => { const k = packSum([a.key]); return liveIn(a.key).length ? (k.seats ? num(k.seats) : 'Không giới hạn') : '—' } },
    { key: 'dt', label: 'Đã tham gia', num: true, text: a => String(packSum([a.key]).used), cell: a => { const k = packSum([a.key]); return k.seats ? <span title="Số giáo viên khác nhau của trường đã có tên trong đợt của gói">{num(k.used)} · còn {num(Math.max(0, k.seats - k.used))}</span> : '—' } },
    { key: 'vb', label: 'Phiên bản', text: a => liveIn(a.key).map(p => 'v' + p.version_no).join(' '), cell: a => liveIn(a.key).length ? <>{liveIn(a.key).map(p => <span key={p.id}>v{p.version_no}{p.latest_no != null && p.latest_no > p.version_no && <> · <span className="sub" title="Gói đã ban hành bản mới; chuyển ở Chương trình đào tạo › Trường áp dụng">có v{p.latest_no}</span></>} </span>)}</> : '—' },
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
      { key: 'p', label: 'Đạt' }, { key: 'f', label: 'Chưa đạt' }, { key: 'r', label: 'Tỉ lệ đạt (%)' }, { key: 'c', label: 'Chứng nhận' }, { key: 'h', label: 'Giờ đào tạo' }, { key: 'fn', label: 'Số phiếu đánh giá' }, { key: 'fo', label: 'Hài lòng chung (/5)' }, { key: 'fa', label: 'TB 6 tiêu chí (/5)' }, { key: 's', label: 'Trạng thái' }],
      shown.map(r => [r.plan_name, r.year_name ?? '', r.pkg_title ?? r.programs ?? '', r.org_name, prov(r), par(r), ward(r), lvName(r.level), r.record_mode === 'count' ? 'Số lượng' : 'Danh sách',
        r.enrolled, r.passed, r.failed, pct(r.passed, r.enrolled), r.certs, Number(r.hours) || 0, r.fb_n, r.fb_overall ?? '', r.fb_avg ?? '', r.closed ? 'Đã kết thúc' : 'Đang triển khai']))
  }
  const filtered = year.length + fPS.length + fPkg.length + fProv.length + fWard.length + fPar.length + fLv.length + fOrg.length + fPlan.length + fSt.length > 0
  // 19/12: hàng lọc một dòng — Trường, Đợt tìm ở ô tìm / Xem theo của bảng (fOrg, fPlan còn dùng khi mở từ nơi khác)

  // 19/12: Báo cáo = bảng số liệu để tra cứu, so sánh, xuất Excel; biểu đồ phân bố, tiến độ ở Tổng quan đào tạo (không lặp)
  const groups: Record<By, Sum[]> = { org: bySchool, plan: byPlan, pkg: byPkg, prov: byProv, par: byPar, ward: byWard, lv: byLv }
  const byOn: By = oneSchool && (by === 'org' || by === 'prov' || by === 'par' || by === 'ward' || by === 'lv') ? 'plan' : by
  const gRows = groups[byOn]
  const gCols: Col<Sum>[] = byOn === 'org' ? sCols : [
    { key: 'n', label: BY.find(x => x[0] === byOn)![1], fixed: true, w: '30%', text: a => a.label, cell: a => <b>{a.label || 'Chưa ghi'}</b> },
    ...(byOn === 'plan' ? [{ key: 'st', label: 'Trạng thái', text: (a: Sum) => a.closed ? 'Đã kết thúc' : 'Đang triển khai',
      cell: (a: Sum) => <span className={'pill ' + (a.closed ? 'inactive' : 'good')}>{a.closed ? 'Đã kết thúc' : 'Đang triển khai'}</span> }] : []),
    ...(oneSchool ? [] : [{ key: 's', label: byOn === 'pkg' ? 'Trường có đợt' : 'Trường', num: true, text: (a: Sum) => String(a.schools.size), cell: (a: Sum) => a.schools.size }]),
    ...(byOn === 'pkg' ? [
      { key: 'tr', label: 'Trường đang dùng', num: true, text: (a: Sum) => String(new Set(pkgLive(a.key).map(p => p.org_id)).size), cell: (a: Sum) => new Set(pkgLive(a.key).map(p => p.org_id)).size || '—' },
      { key: 'sx', label: 'Sắp hết hạn', num: true, text: (a: Sum) => String(new Set(pkgLive(a.key).filter(isExpiring).map(p => p.org_id)).size), cell: (a: Sum) => new Set(pkgLive(a.key).filter(isExpiring).map(p => p.org_id)).size || '—' },
      { key: 'gv', label: 'GV theo HĐ', num: true, text: (a: Sum) => String(pkgLive(a.key).reduce((x, p) => x + (p.seats ?? 0), 0)), cell: (a: Sum) => num(pkgLive(a.key).reduce((x, p) => x + (p.seats ?? 0), 0)) || '—' },
      { key: 'dt', label: 'Đã tham gia', num: true, text: (a: Sum) => String(pkgLive(a.key).reduce((x, p) => x + (p.seats ? p.seats_used ?? 0 : 0), 0)), cell: (a: Sum) => { const ps = pkgLive(a.key), se = ps.reduce((x, p) => x + (p.seats ?? 0), 0), u = ps.reduce((x, p) => x + (p.seats ? p.seats_used ?? 0 : 0), 0); return se ? `${num(u)} · còn ${num(Math.max(0, se - u))}` : '—' } },
    ] : []),
    ...(byOn === 'plan' ? [] : [{ key: 'd', label: 'Đợt', num: true, text: (a: Sum) => String(a.plans.size), cell: (a: Sum) => a.plans.size }]),
    { key: 'e', label: 'Giáo viên', num: true, text: a => String(a.enrolled), cell: a => num(a.enrolled) },
    { key: 'p', label: 'Đạt', num: true, text: a => String(a.passed), cell: a => num(a.passed) },
    { key: 'f', label: 'Chưa đạt', num: true, text: a => String(a.failed), cell: a => num(a.failed) },
    { key: 'r', label: 'Tỉ lệ đạt', text: a => String(pct(a.passed, a.enrolled)), cell: rate },
    { key: 'c', label: 'Chứng nhận', num: true, text: a => String(a.certs), cell: a => num(a.certs) },
    { key: 'h', label: 'Giờ đào tạo', num: true, text: a => String(a.hours), cell: a => num(a.hours) },
    { key: 'fb', label: 'Hài lòng', num: true, text: a => String(fb(a) ?? ''), cell: a => <span title={a.fbN ? `${a.fbN} phiếu đánh giá sau khoá` : 'Chưa có phiếu'}>{fbText(fb(a))}</span> },
  ]
  const totRow = (tot || gRows.length > 0) && <tfoot><tr className="tttot"><td>Tổng ({gRows.length})</td>{gCols.filter(c => !c.off).slice(1).map(c => <td key={c.key} className={c.num ? 'num' : ''}>{
    c.key === 'gv' ? num(totPack.seats) : c.key === 'dt' ? (totPack.seats ? `${num(totPack.used)} · còn ${num(Math.max(0, totPack.seats - totPack.used))}` : '') : c.key === 'tr' ? withPack : c.key === 'sx' ? [...scopeOrgs].filter(o => liveIn(o).some(isExpiring)).length : c.key === 'n' ? '' : c.key === 's' ? (tot?.schools.size ?? 0) && tot!.schools.size : c.key === 'd' ? tot?.plans.size : c.key === 'e' ? num(tot?.enrolled) : c.key === 'p' ? num(tot?.passed) : c.key === 'f' ? num(tot?.failed)
      : c.key === 'r' ? `${pct(tot?.passed, tot?.enrolled)}%` : c.key === 'c' ? num(tot?.certs) : c.key === 'h' ? num(tot?.hours) : c.key === 'fb' ? fbText(fb(tot)) : ''}</td>)}</tr></tfoot>

  return <>
    <div className="dash-flt rptflt">
      <MultiSelect value={year} onChange={setYear} options={years.map(y => [y, `Năm học ${y}`] as [string, string])} placeholder="Năm học" ariaLabel="Năm học" compact />
      <MultiSelect value={fPkg} onChange={setFPkg} options={pkgs.map(([k, l]) => [k, l] as [string, string])} placeholder="Gói" ariaLabel="Gói" compact />
      {provs.length > 1 && <MultiSelect value={fProv} onChange={setFProv} options={provs.map(p => [p, p] as [string, string])} placeholder="Tỉnh / Thành phố" ariaLabel="Tỉnh / Thành phố" compact />}
      {!oneSchool && <MultiSelect value={fPar} onChange={setFPar} options={[...new Set(inYear.map(par))].sort((x, y) => x.localeCompare(y, 'vi')).map(w => [w, w] as [string, string])} placeholder="Đơn vị quản lý" ariaLabel="Đơn vị quản lý" compact />}
      {!oneSchool && <MultiSelect value={fWard} onChange={setFWard} options={[...new Set(inYear.map(ward))].sort((x, y) => x.localeCompare(y, 'vi')).map(w => [w, w] as [string, string])} placeholder="Xã / phường" ariaLabel="Xã / phường" compact />}
      {!oneSchool && <MultiSelect value={fLv} onChange={setFLv} options={[...new Set(inYear.map(r => r.level ?? ''))].map(l => [l, lvName(l || null)] as [string, string])} placeholder="Cấp học" ariaLabel="Cấp học" compact />}
      <MultiSelect value={fPS} onChange={setFPS} options={(Object.keys(PACK_STATE) as PackState[]).map(k => [k, PACK_STATE[k][0]] as [string, string])} placeholder="Trạng thái gói" ariaLabel="Trạng thái gói" compact />
      <MultiSelect value={fSt} onChange={setFSt} options={[['open', 'Đang triển khai'], ['closed', 'Đã kết thúc']]} placeholder="Trạng thái đợt" ariaLabel="Trạng thái đợt" compact />
      {filtered && <button type="button" className="linkbtn" onClick={() => { setYear([]); setFPS([]); setFPkg([]); setFProv([]); setFWard([]); setFPar([]); setFLv([]); setFOrg([]); setFPlan([]); setFSt([]) }}>Bỏ lọc</button>}
      <span className="dash-flt-end"><InfoTip bare>Số liệu đào tạo theo bộ lọc, gom theo nút đang chọn (Trường, Đợt, Gói…). Một đợt có nhiều trường được tính ở từng trường. Bấm một dòng để xem các đợt × trường của dòng đó. Biểu đồ phân bố, tiến độ ở Tổng quan đào tạo.</InfoTip>
        <button type="button" onClick={exportX} disabled={!shown.length}>Xuất Excel</button></span>
    </div>
    {/* 19/12: số tổng của báo cáo theo bộ lọc (cùng năm học mặc định với Tổng quan nên cùng số); bảng chi tiết bên dưới */}
    {all.length > 0 && <div className="rpttiles"><StatTiles items={[
      ...(oneSchool ? [] : [{ label: 'Trường có gói đào tạo', value: `${withPack}/${scopeOrgs.size}`, sub: scopeOrgs.size - withPack ? `${scopeOrgs.size - withPack} trường chưa có gói` : 'mọi trường đã có gói' }]),
      { label: 'GV theo hợp đồng', value: totPack.seats ? `${num(totPack.used)}/${num(totPack.seats)}` : '—', sub: totPack.seats ? `đã tham gia · còn ${num(Math.max(0, totPack.seats - totPack.used))}` : 'Hợp đồng không giới hạn số GV' },
      { label: 'Đợt đào tạo', value: tot?.plans.size ?? 0, unit: 'đợt', sub: `${tot?.closed ?? 0} đã kết thúc` },
      { label: 'Giáo viên tham gia', value: num(tot?.enrolled ?? 0), unit: 'lượt', sub: `${num(tot?.hours ?? 0)} giờ đào tạo` },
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
