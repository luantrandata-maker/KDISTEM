// Phân hệ 2 · Đợt › Kết quả nhập tay / Excel (chốt 12/12/2026, migration 210–212). Màn tham chiếu: canvas đề xuất, màn 08–09.
// Cây trường bên trái; trường ghi danh sách: bảng giáo viên × mô-đun nhập ngay trong bảng (giờ, điểm, Đạt / Chưa đạt, gợi ý theo
// ngưỡng của gói); trường ghi số lượng: bảng theo mô-đun + số chứng nhận. Tải Excel: xem trước, đánh dấu lỗi, ghi một lần (212).
// Chốt = Kết thúc kế hoạch (khoá nhập). Chứng nhận của giáo viên Đạt cấp theo mẫu như đợt tự tính.
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { DataTable, type Col, type TreeOut } from '../../components/DataTable'
import { GroupTree, inGroup, useGroupSel } from '../../components/GroupTree'
import { StatTiles } from '../../components/Dash'
import { downloadXlsx, mapRows, norm, readRows, type Column } from '../../lib/sheet'
import { modeOf, type PtEnr, type PtOrg, type RecMode } from './PlanTeachers'

type Mod = { unit_id: string; program_id: string; title: string; hours: number; seq: number; item_seq: number }
type UR = { teacher_id: string; unit_id: string; hours: number | null }
type Res = { teacher_id: string; source: string; score: number | null; result: 'pending' | 'pass' | 'fail' }
type Cnt = { org_id: string; unit_id: string; deployed: boolean; teachers: number | null; hours: number | null; passed: number | null }
type Cert = { id: string; teacher_id: string; status: 'pending' | 'issued' | 'revoked'; code: string | null }
type Draft = { h: Record<string, string>; score: string; result: Res['result'] }
type XRow = { line: number; name: string; teacher_id: string | null; units: { unit_id: string; hours: number | null }[]; score: number | null; result: Res['result']; errs: string[] }

const RES_L: Record<Res['result'], string> = { pending: 'Chưa kết luận', pass: 'Đạt', fail: 'Chưa đạt' }
const num = (v: number | null | undefined) => v == null ? '' : String(Math.round(v * 10) / 10).replace('.', ',')
const parse = (s: string) => { const t = s.trim().replace(',', '.'); return t === '' ? null : Number(t) }
const key = (x: string) => norm(x).toLowerCase().replace(/\s+/g, ' ').trim()
const resOf = (s: string): Res['result'] | null => { const k = key(s); return !k ? 'pending' : k === 'dat' ? 'pass' : k === 'chua dat' || k === 'khong dat' ? 'fail' : k === 'chua ket luan' ? 'pending' : null }

export function ManualResults({ planId, planName, planMode, closed, can, orgs, enr, names }: {
  planId: string; planName: string; planMode: RecMode | null | undefined; closed: boolean; can: boolean
  orgs: PtOrg[]; enr: PtEnr[]; names: Map<string, string>
}) {
  const [mods, setMods] = useState<Mod[]>([])
  const [contents, setContents] = useState<Map<string, string[]>>(new Map())
  const [ur, setUr] = useState<UR[]>([])
  const [res, setRes] = useState<Res[]>([])
  const [cnt, setCnt] = useState<Cnt[]>([])
  const [certs, setCerts] = useState<Cert[]>([])
  const [rule, setRule] = useState<{ att: number; score: number | null }>({ att: 80, score: null })
  const [draft, setDraft] = useState<Record<string, Draft>>({})
  const [cdraft, setCdraft] = useState<Record<string, Partial<Record<'teachers' | 'hours' | 'passed', string>> & { deployed?: boolean }>>({})
  const [certN, setCertN] = useState<string | null>(null)
  const [xl, setXl] = useState<XRow[] | null>(null)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [busy, setBusy] = useState(false)
  const [sel, setSel] = useGroupSel('mr-org:' + planId)
  const edit = can && !closed
  const nameOf = (id: string) => names.get(id) ?? '…'

  async function load() {
    const [m, u, r, c, ce, it] = await Promise.all([
      supabase.rpc('training_plan_modules', { p_plan: planId }),
      supabase.from('training_unit_results').select('teacher_id, unit_id, hours').eq('plan_id', planId),
      supabase.from('training_results').select('teacher_id, source, score, result').eq('plan_id', planId),
      supabase.from('training_unit_counts').select('org_id, unit_id, deployed, teachers, hours, passed').eq('plan_id', planId),
      supabase.from('certificates').select('id, teacher_id, status, code').eq('plan_id', planId),
      supabase.from('training_plan_items').select('seq, training_programs(pass_attendance, pass_score)').eq('plan_id', planId).order('seq'),
    ])
    const ms = (m.data as Mod[]) ?? []
    setMods(ms); setUr((u.data as UR[]) ?? []); setRes((r.data as Res[]) ?? []); setCnt((c.data as Cnt[]) ?? []); setCerts((ce.data as Cert[]) ?? [])
    const g = ((it.data ?? []) as unknown as { training_programs: { pass_attendance: number; pass_score: number | null } | null }[])[0]?.training_programs
    if (g) setRule({ att: g.pass_attendance ?? 80, score: g.pass_score })
    if (ms.length) {
      const { data } = await supabase.from('training_program_units').select('id, parent_id').in('parent_id', ms.map(x => x.unit_id))
      const mm = new Map<string, string[]>()
      ;((data ?? []) as { id: string; parent_id: string }[]).forEach(x => mm.set(x.parent_id, [...(mm.get(x.parent_id) ?? []), x.id]))
      setContents(mm)
    }
    setDraft({}); setCdraft({}); setCertN(null)
  }
  useEffect(() => { load() }, [planId])

  const mode = (org: string) => modeOf(orgs.find(o => o.org_id === org), planMode)
  const listRows = enr.filter(e => e.teachers && orgs.some(o => o.org_id === e.teachers!.org_id) && mode(e.teachers.org_id) === 'list')
  const cur = sel.startsWith('a:') && orgs.some(o => 'a:' + o.org_id === sel) ? orgs.find(o => 'a:' + o.org_id === sel)! : null
  const exempt = (e: PtEnr, m: Mod) => { const cs = contents.get(m.unit_id) ?? []; return cs.length > 0 && cs.every(c => e.exempt_units?.includes(c)) }
  const hoursOf = (t: string, u: string) => ur.find(x => x.teacher_id === t && x.unit_id === u)?.hours ?? null
  const resOfT = (t: string) => res.find(x => x.teacher_id === t)
  const val = (e: PtEnr) => {
    const d = draft[e.teacher_id], r = resOfT(e.teacher_id)
    const h = (u: string) => d && u in d.h ? parse(d.h[u]) : hoursOf(e.teacher_id, u)
    const score = d ? parse(d.score) : r?.score ?? null
    const result = d ? d.result : r?.result ?? 'pending'
    const own = mods.filter(m => !exempt(e, m))
    const total = own.reduce((a, m) => a + (h(m.unit_id) ?? 0), 0), std = own.reduce((a, m) => a + m.hours, 0)
    const suggest: Res['result'] | null = own.some(m => h(m.unit_id) != null) || score != null
      ? (std && total * 100 / std >= rule.att && (rule.score == null || (score ?? 0) >= rule.score) ? 'pass' : 'fail') : null
    return { h, score, result, total, std, suggest }
  }
  const setD = (e: PtEnr, patch: Partial<Draft>) => setDraft(o => {
    const r = resOfT(e.teacher_id), base: Draft = o[e.teacher_id] ?? { h: {}, score: num(r?.score), result: r?.result ?? 'pending' }
    return { ...o, [e.teacher_id]: { ...base, ...patch, h: { ...base.h, ...(patch.h ?? {}) } } }
  })

  // ===== Ô số =====
  const tiles = useMemo(() => {
    const inSel = (org: string) => !cur || cur.org_id === org
    const lr = listRows.filter(e => inSel(e.teachers!.org_id))
    const cr = cnt.filter(c => inSel(c.org_id) && mode(c.org_id) === 'count')
    const lTeach = lr.length, cTurns = cr.reduce((a, c) => a + (c.teachers ?? 0), 0)
    const lHours = ur.filter(x => lr.some(e => e.teacher_id === x.teacher_id)).reduce((a, x) => a + (x.hours ?? 0), 0)
    const lStd = lr.reduce((a, e) => a + mods.filter(m => !exempt(e, m)).reduce((b, m) => b + m.hours, 0), 0)
    const cHours = cr.reduce((a, c) => a + (c.hours ?? 0), 0), cStd = cr.filter(c => c.deployed).reduce((a, c) => a + (mods.find(m => m.unit_id === c.unit_id)?.hours ?? 0), 0)
    const done = mods.filter(m => ur.some(x => x.unit_id === m.unit_id && lr.some(e => e.teacher_id === x.teacher_id)) || cr.some(c => c.unit_id === m.unit_id && c.deployed)).length
    const lPass = lr.filter(e => resOfT(e.teacher_id)?.result === 'pass').length, cPass = cr.reduce((a, c) => a + (c.passed ?? 0), 0)
    const certL = certs.filter(c => c.status === 'issued' && lr.some(e => e.teacher_id === c.teacher_id)).length
    const certC = orgs.filter(o => inSel(o.org_id) && mode(o.org_id) === 'count').reduce((a, o) => a + (o.cert_count ?? 0), 0)
    const den = lTeach + cTurns, pass = lPass + cPass
    return [
      { label: cTurns ? 'GV tham gia (có lượt)' : 'Giáo viên tham gia', value: den, sub: cTurns ? `${lTeach} GV danh sách · ${cTurns} lượt số lượng` : undefined },
      { label: 'Giờ học thực tế / chuẩn', value: `${num(lHours + cHours)} / ${num(lStd + cStd)}` },
      { label: 'Mô-đun đã triển khai', value: `${done}/${mods.length}` },
      { label: 'Tỷ lệ đạt', value: den ? `${Math.round(pass * 100 / den)}%` : '—', sub: `${pass}/${den}` },
      { label: 'Chứng nhận', value: certL + certC, sub: certs.some(c => c.status === 'pending') ? `${certs.filter(c => c.status === 'pending').length} chờ cấp` : undefined },
    ]
  }, [cur?.org_id, listRows.length, ur, cnt, res, certs, mods, contents, orgs])

  // ===== Cây trường =====
  const tree = (shown: PtEnr[]): TreeOut<PtEnr> => {
    const n = new Map<string, number>(); shown.forEach(e => n.set(e.teachers!.org_id, (n.get(e.teachers!.org_id) ?? 0) + 1))
    const nodes = [...orgs].sort((a, b) => nameOf(a.org_id).localeCompare(nameOf(b.org_id), 'vi')).map(o => ({ key: o.org_id,
      count: mode(o.org_id) === 'count' ? (o.headcount ?? 0) : (n.get(o.org_id) ?? 0),
      label: <>{nameOf(o.org_id)}{mode(o.org_id) === 'count' && <span className="pill warn" style={{ marginLeft: 6 }}>SL</span>}</> }))
    return { aside: <GroupTree nodes={nodes} total={shown.length} sel={cur ? sel : 'all'} onSel={setSel} label="Trường" unit="giáo viên" />,
      keep: e => !cur || inGroup(sel, e.teachers!.org_id) }
  }

  // ===== Bảng giáo viên × mô-đun =====
  const cell = (e: PtEnr, m: Mod) => {
    if (exempt(e, m)) return <span className="pill">Miễn</span>
    const v = val(e).h(m.unit_id)
    if (!edit) return v == null ? '—' : num(v)
    const d = draft[e.teacher_id]
    return <input className="mrnum" inputMode="decimal" aria-label={`Giờ ${m.title} · ${e.teachers?.full_name}`}
      value={d && m.unit_id in d.h ? d.h[m.unit_id] : num(hoursOf(e.teacher_id, m.unit_id))}
      onChange={x => setD(e, { h: { [m.unit_id]: x.target.value } })} />
  }
  const certOf = (t: string) => certs.find(c => c.teacher_id === t && c.status !== 'revoked')
  const cols: Col<PtEnr>[] = [
    { key: 'name', label: 'Giáo viên', fixed: true, text: e => e.teachers?.full_name ?? '', cell: e => e.teachers?.full_name ?? '—' },
    { key: 'org', label: 'Trường', off: !!cur, text: e => nameOf(e.teachers?.org_id ?? ''), cell: e => nameOf(e.teachers?.org_id ?? '') },
    ...mods.map((m, k): Col<PtEnr> => ({ key: 'm' + m.unit_id, label: `M${k + 1} (giờ)`, cell: e => cell(e, m) })),
    { key: 'tot', label: 'Tổng giờ', cell: e => { const v = val(e); return `${num(v.total)}/${num(v.std)}` } },
    { key: 'score', label: 'Điểm', cell: e => edit ? <input className="mrnum" inputMode="decimal" aria-label={`Điểm · ${e.teachers?.full_name}`}
        value={draft[e.teacher_id]?.score ?? num(resOfT(e.teacher_id)?.score)} onChange={x => setD(e, { score: x.target.value })} /> : num(resOfT(e.teacher_id)?.score) || '—' },
    { key: 'res', label: 'Kết quả', text: e => RES_L[val(e).result], vfirst: ['Đạt', 'Chưa đạt', 'Chưa kết luận'], cell: e => { const v = val(e)
      return edit ? <span className="mrres"><select value={v.result} aria-label={`Kết quả · ${e.teachers?.full_name}`} onChange={x => setD(e, { result: x.target.value as Res['result'] })}>
          {(['pending', 'pass', 'fail'] as const).map(k => <option key={k} value={k}>{RES_L[k]}</option>)}</select>
          {v.suggest && v.suggest !== v.result && <button type="button" className="linkbtn" title="Theo ngưỡng của gói" onClick={() => setD(e, { result: v.suggest! })}>gợi ý: {RES_L[v.suggest]}</button>}</span>
        : <span className={'pill ' + (v.result === 'pass' ? 'good' : v.result === 'fail' ? 'bad' : '')}>{RES_L[v.result]}</span> } },
    { key: 'cert', label: 'Chứng nhận', text: e => certOf(e.teacher_id)?.status === 'issued' ? 'Đã cấp' : certOf(e.teacher_id) ? 'Chờ cấp' : 'Chưa có',
      cell: e => { const c = certOf(e.teacher_id); return c?.status === 'issued' ? c.code : c ? <span className="pill warn">Chờ cấp</span> : '—' } },
  ]
  const dirty = Object.keys(draft).length
  async function save() {
    const rows = Object.entries(draft).map(([t, d]) => ({ teacher_id: t, units: Object.entries(d.h).map(([u, v]) => ({ unit_id: u, hours: parse(v) })),
      score: parse(d.score), result: d.result }))
    const bad = rows.find(r => r.units.some(u => u.hours != null && (isNaN(u.hours) || u.hours < 0)) || (r.score != null && (isNaN(r.score) || r.score < 0 || r.score > 10)))
    if (bad) return setMsg([`Kiểm tra lại số của ${enr.find(e => e.teacher_id === bad.teacher_id)?.teachers?.full_name ?? 'giáo viên'}: giờ ≥ 0, điểm từ 0 đến 10.`, true])
    setBusy(true)
    const { data, error } = await supabase.rpc('training_manual_save', { p_plan: planId, p_rows: rows })
    setBusy(false)
    if (error) return setMsg([error.message, true])
    setMsg([`Đã lưu kết quả ${data} giáo viên.`, false]); load()
  }

  // ===== Excel =====
  const xcols = (): Column[] => [{ key: 'name', label: 'Họ tên', required: true }, { key: 'org', label: 'Trường' },
    ...mods.map((m, k) => ({ key: 'u' + k, label: `M${k + 1} ${m.title} (giờ)` })), { key: 'score', label: 'Điểm' }, { key: 'result', label: 'Kết quả (Đạt / Chưa đạt)' }]
  const tplRows = () => listRows.filter(e => !cur || e.teachers!.org_id === cur.org_id).map(e => { const r = resOfT(e.teacher_id)
    return [e.teachers!.full_name, nameOf(e.teachers!.org_id), ...mods.map(m => exempt(e, m) ? 'Miễn' : hoursOf(e.teacher_id, m.unit_id)), r?.score ?? null, r && r.result !== 'pending' ? RES_L[r.result] : ''] })
  async function readXl(f: File) {
    setMsg(null)
    try {
      const { records, missing } = mapRows(await readRows(f), xcols())
      if (missing.length) return setMsg([`File thiếu cột: ${missing.join(', ')}. Hãy dùng "Tải mẫu Excel".`, true])
      const out: XRow[] = records.filter(r => r.name).map(r => {
        const errs: string[] = []
        const hit = listRows.filter(e => key(e.teachers!.full_name) === key(r.name) && (!r.org || key(nameOf(e.teachers!.org_id)) === key(r.org)))
        if (!hit.length) errs.push('không có trong đợt'); else if (hit.length > 1) errs.push('trùng tên, ghi thêm Trường')
        const e = hit.length === 1 ? hit[0] : null
        const units = mods.flatMap((m, k) => { const s = (r['u' + k] ?? '').trim(); if (!s || key(s) === 'mien') return []
          const h = parse(s); if (h == null || isNaN(h) || h < 0) { errs.push(`M${k + 1}: giờ không hợp lệ`); return [] }
          if (h > m.hours) errs.push(`M${k + 1}: ${num(h)} giờ vượt chuẩn ${num(m.hours)}`)
          if (e && exempt(e, m)) errs.push(`M${k + 1}: giáo viên được miễn`)
          return [{ unit_id: m.unit_id, hours: h }] })
        const score = parse(r.score ?? ''); if (score != null && (isNaN(score) || score < 0 || score > 10)) errs.push('điểm phải từ 0 đến 10')
        const result = resOf(r.result ?? ''); if (!result) errs.push('kết quả phải là Đạt / Chưa đạt / để trống')
        return { line: r._line, name: r.name, teacher_id: e?.teacher_id ?? null, units, score, result: result ?? 'pending', errs }
      })
      if (!out.length) return setMsg(['File không có dòng dữ liệu nào.', true])
      setXl(out)
    } catch (e) { setMsg(['Không đọc được file: ' + (e instanceof Error ? e.message : String(e)), true]) }
  }
  async function saveXl() {
    if (!xl || xl.some(r => r.errs.length)) return
    setBusy(true)
    const { data, error } = await supabase.rpc('training_manual_save', { p_plan: planId,
      p_rows: xl.map(r => ({ line: r.line, teacher_id: r.teacher_id, units: r.units, score: r.score, result: r.result })) })
    setBusy(false)
    if (error) return setMsg([error.message, true])
    setXl(null); setMsg([`Đã ghi kết quả ${data} giáo viên từ file.`, false]); load()
  }

  // ===== Chứng nhận =====
  const pend = certs.filter(c => c.status === 'pending')
  async function issue() {
    if (!confirm(`Cấp chứng nhận theo mẫu cho ${pend.length} giáo viên Đạt? Hệ thống tự đánh số; giáo viên xem được ở mục Chứng chỉ của mình.`)) return
    setBusy(true)
    const { data, error } = await supabase.rpc('training_cert_issue', { p_ids: pend.map(c => c.id) })
    setBusy(false)
    if (error) return setMsg([error.message, true])
    setMsg([`Đã cấp ${data} chứng nhận. In theo mẫu ở mục Chứng chỉ.`, false]); load()
  }

  // ===== Trường ghi số lượng =====
  const countView = cur && mode(cur.org_id) === 'count' ? (() => {
    const o = cur!
    const cv = (u: string, f: 'teachers' | 'hours' | 'passed') => cdraft[u]?.[f] ?? num(cnt.find(c => c.org_id === o.org_id && c.unit_id === u)?.[f] ?? null)
    const dep = (u: string) => cdraft[u]?.deployed ?? cnt.find(c => c.org_id === o.org_id && c.unit_id === u)?.deployed ?? false
    const setC = (u: string, p: Partial<Record<'teachers' | 'hours' | 'passed', string>> & { deployed?: boolean }) => setCdraft(x => ({ ...x, [u]: { ...x[u], ...p } }))
    const ccols: Col<Mod>[] = [
      { key: 'm', label: 'Mô-đun', fixed: true, cell: m => `M${mods.indexOf(m) + 1} · ${m.title}` },
      { key: 'std', label: 'Giờ chuẩn', cell: m => num(m.hours) },
      { key: 'dep', label: 'Đã triển khai', cell: m => edit ? <input type="checkbox" checked={dep(m.unit_id)} aria-label={`Đã triển khai ${m.title}`} onChange={x => setC(m.unit_id, { deployed: x.target.checked })} />
        : dep(m.unit_id) ? '✓' : '—' },
      ...(['teachers', 'hours', 'passed'] as const).map((f): Col<Mod> => ({ key: f, label: f === 'teachers' ? 'Số GV tham gia' : f === 'hours' ? 'Giờ thực dạy' : 'Số đạt',
        cell: m => edit ? <input className="mrnum" inputMode="decimal" aria-label={`${f} ${m.title}`} value={cv(m.unit_id, f)} onChange={x => setC(m.unit_id, { [f]: x.target.value })} /> : cv(m.unit_id, f) || '—' })),
    ]
    async function saveCnt() {
      const rows = Object.entries(cdraft).map(([u, d]) => { const c = cnt.find(x => x.org_id === o.org_id && x.unit_id === u)
        const g = (f: 'teachers' | 'hours' | 'passed') => f in d ? parse(d[f] ?? '') : c?.[f] ?? null
        return { unit_id: u, deployed: d.deployed ?? c?.deployed ?? false, teachers: g('teachers'), hours: g('hours'), passed: g('passed') } })
      setBusy(true)
      const { error } = await supabase.rpc('training_count_save', { p_plan: planId, p_org: o.org_id, p_rows: rows, p_cert_count: certN == null || certN === '' ? null : Number(certN) })
      setBusy(false)
      if (error) return setMsg([error.message, true])
      setMsg(['Đã lưu số lượng.', false]); load()
    }
    return <div className="mrcount">
      <DataTable id="mr-count" rows={mods} cols={ccols} rowKey={m => m.unit_id} fitCols simple className="ttwrap" noun="mô-đun"
        right={edit && <button type="button" className="primary" disabled={busy || (!Object.keys(cdraft).length && certN == null)} onClick={saveCnt}>Lưu</button>} />
      <label className="mrcert"><span>Số chứng nhận của trường trong đợt</span>
        {edit ? <input className="mrnum" inputMode="numeric" value={certN ?? (o.cert_count ?? '').toString()} onChange={x => setCertN(x.target.value)} aria-label="Số chứng nhận" /> : <b>{o.cert_count ?? '—'}</b>}</label>
      <p className="sub" style={{ margin: 0 }}>Trường ghi theo số lượng: không có kết quả từng giáo viên; báo cáo đánh dấu "Chỉ số lượng".</p>
    </div>
  })() : null

  if (xl) return <div className="mrwrap">
    <div className="ptbar"><b>Xem trước file · {xl.length} dòng</b>
      {xl.some(r => r.errs.length) ? <span className="pill bad">{xl.filter(r => r.errs.length).length} dòng lỗi: sửa file rồi tải lại</span> : <span className="pill good">Không có lỗi</span>}
      <span className="sp" /><button type="button" onClick={() => setXl(null)}>Huỷ</button>
      <button type="button" className="primary" disabled={busy || xl.some(r => r.errs.length)} onClick={saveXl}>Ghi {xl.length} giáo viên</button></div>
    <DataTable id="mr-xl" rows={xl} rowKey={r => String(r.line)} fit noun="dòng" cols={[
      { key: 'line', label: 'Dòng', cell: r => r.line },
      { key: 'name', label: 'Họ tên', fixed: true, text: r => r.name, cell: r => r.name },
      { key: 'h', label: 'Giờ', cell: r => r.units.map(u => num(u.hours)).join(' · ') || '—' },
      { key: 's', label: 'Điểm', cell: r => num(r.score) || '—' },
      { key: 'r', label: 'Kết quả', cell: r => RES_L[r.result] },
      { key: 'e', label: 'Lỗi', text: r => r.errs.length ? 'Có lỗi' : 'Không', cell: r => r.errs.length ? <span className="warnline">{r.errs.join('; ')}</span> : '✓' },
    ]} />
  </div>

  return <div className="mrwrap">
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    {closed && <p className="sub" style={{ margin: 0 }}>Đợt đã kết thúc: kết quả đã chốt. Mở lại kế hoạch nếu cần sửa.</p>}
    <StatTiles items={tiles} />
    {countView && <>
      <div className="ptbar"><b>{nameOf(cur!.org_id)}</b><span className="pill warn">Số lượng</span></div>
      {countView}
    </>}
    <DataTable id="mr-list" rows={listRows} cols={cols} rowKey={e => e.teacher_id} fit noun="giáo viên" tree={tree}
      empty={countView ? 'Trường ghi theo số lượng: nhập ở bảng mô-đun phía trên.' : orgs.length ? 'Chưa có giáo viên nào theo danh sách.' : 'Chưa gán trường nào.'}
      right={!countView && <span className="tools">
        {edit && <button type="button" onClick={() => downloadXlsx(`ket-qua-${key(planName).replace(/[^a-z0-9]+/g, '-')}.xlsx`, xcols(), tplRows())}>Tải mẫu Excel</button>}
        {edit && <label className="filebtn">Tải lên Excel<input type="file" hidden accept=".xlsx,.csv" onChange={x => { const f = x.target.files?.[0]; if (f) readXl(f); x.target.value = '' }} /></label>}
        {can && pend.length > 0 && <button type="button" disabled={busy} onClick={issue}>Cấp chứng nhận ({pend.length})</button>}
        {edit && <button type="button" className="primary" disabled={busy || !dirty} onClick={save}>{dirty ? `Lưu (${dirty})` : 'Lưu'}</button>}
      </span>} />
  </div>
}
