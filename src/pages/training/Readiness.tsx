import { Icon } from '../../components/Icon'
// Đáp ứng chương trình (migration 115): mỗi trường dạy những chương trình STEM nào, GV được phân công có đủ chuẩn không,
// thiếu thì lập kế hoạch đào tạo (tạo kế hoạch nháp với chương trình đào tạo gợi ý, hoặc gán trường vào kế hoạch đang mở).
// 227: lớp, phân công lấy từ gói STEM của trường và Phân công giảng dạy, cùng cách tính với màn Phân phối (teacher_training_state).
// GV đạt chuẩn: có chứng nhận còn hạn của gói đào tạo dạy được loại chương trình đó, đúng cấp học.
// 249 (chốt 22/12): cột Tiêu chí còn thiếu là thông tin năng lực, không tính vào Đạt chuẩn / Kết luận: tiêu chí của mô-đun trong
// các gói đã ban hành dạy được loại chương trình, trừ tiêu chí giáo viên đã đạt (qua đào tạo hoặc nhà trường phê duyệt, teachers_criteria_met).
import { useEffect, useState } from 'react'
import { MultiFilters, useMultiFilters } from '../../components/MultiFilters'
import { useOrgFilters } from '../../components/OrgFilters'
import { supabase } from '../../lib/supabase'
import { Chip } from '../dist/Editor'
import { Drawer } from '../../components/Drawer'
import { StatCards } from '../../components/StatCards'
import { DataTable } from '../../components/DataTable'
import { MultiSelect } from '../../components/MultiSelect'
import { InfoTip } from '../../components/InfoTip'
import { TrackName } from '../../components/TrackName'
import { trackName } from '../../lib/stemTracks'
import { needTrain, READY, type ReadyState } from '../ppct/TeacherReady'
import { takeReadyOpen } from './openTarget'
import { ClassLoadDrawer, useClassLoads } from './ClassLoad'

type T = { id: string; name: string; cert: string | null; comp: boolean; program: string | null; missing: string[] | null; ok: boolean; state: ReadyState; plan: string | null }
type Sug = { id: string; code: string | null; title: string }
type Row = { org_id: string; org_name: string; org_level: string | null; ct_code: string; ct_name: string | null; classes: number; grades: number[]
  edu_programs: string[]; teachers: T[]; assigned: number; qualified: number; suggest: Sug[] }
type Verdict = 'none' | 'short' | 'ok'
/** Số lớp tối đa một GV dạy của dòng (246): trường sửa › KDI mặc định › 6 */
type Per = (r: Row) => number

function schoolYear(off = 0) { const d = new Date(), y = (d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1) + off; return `${y}-${y + 1}` }
const errText = (m: string) => /schema cache|does not exist|Could not find/i.test(m) ? 'Hãy chạy migration 227 trên Supabase để xem mức đáp ứng chương trình.' : m

// Số GV cần: theo số lớp và số lớp tối đa một GV dạy; trường có chương trình mà chưa có lớp thì cần ít nhất 1 GV
function need(r: Row, per: Per) { return r.classes ? Math.max(1, Math.ceil(r.classes / Math.max(1, per(r)))) : 1 }
function verdict(r: Row, per: Per): Verdict { return !r.assigned ? 'none' : r.qualified === r.assigned && r.assigned >= need(r, per) ? 'ok' : 'short' }
const studying = (t: T) => t.state === 'learning' || t.state === 'await'
/** GV cần đào tạo: chưa đạt chuẩn và chưa có tên trong đợt nào */
const toTrainOf = (r: Row) => r.teachers.filter(t => !t.ok && !studying(t))
/** Thiếu: GV cần đào tạo + số GV phải phân công thêm theo số lớp */
const short = (r: Row, per: Per) => toTrainOf(r).length + Math.max(0, need(r, per) - r.assigned)

export function ProgramReadinessPage({ orgId }: { orgId: string }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [err, setErr] = useState('')
  const [pre] = useState(takeReadyOpen)   // mở từ phân hệ 1 với trường, năm học chọn sẵn
  const [year, setYear] = useState(pre?.year ?? schoolYear())
  const loads = useClassLoads()
  const per: Per = r => loads.max(r.org_id, r.ct_code, r.org_level)
  const [loadOpen, setLoadOpen] = useState(false)
  const [ct, setCt] = useState<string[]>([])
  const mf = useMultiFilters()
  const [view, setView] = useState<'program' | 'school'>('program')
  const [f, setF] = useState<'' | Verdict>('')
  const [open, setOpen] = useState<string | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [plan, setPlan] = useState(false)
  const [can, setCan] = useState(false)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  useEffect(() => {
    setRows(null)
    supabase.rpc('program_readiness', { p_year: year || null }).then(({ data, error }) => { setErr(error ? errText(error.message) : ''); setRows((data as Row[]) ?? []) })
  }, [year])
  // Từ Phân phối / Tổng quan chương trình: lọc sẵn trường, tick sẵn dòng cần bồi dưỡng, mở ngăn lập kế hoạch
  useEffect(() => { if (pre?.orgs.length) mf.set('school', pre.orgs) }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  const [auto, setAuto] = useState(!!pre?.plan)
  useEffect(() => {
    if (!auto || !rows || !can) return
    setAuto(false)
    const k = rows.filter(r => pre!.orgs.includes(r.org_id) && r.teachers.some(t => needTrain(t.state))).map(key)
    if (k.length) { setSel(new Set(k)); setPlan(true) }
  }, [auto, rows, can])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { supabase.rpc('training_can_open', { p_org: orgId }).then(({ data }) => setCan(!!data)) }, [orgId])
  // Tiêu chí cần theo loại chương trình + tiêu chí giáo viên đã đạt
  const [needCodes, setNeedCodes] = useState<Map<string, string[]>>(new Map())
  const [met, setMet] = useState<Map<string, Set<string>>>(new Map())
  useEffect(() => {
    supabase.from('training_programs').select('ct_codes, training_program_units(kind, competency_codes)').eq('is_package', true).eq('status', 'published').then(({ data }) => {
      const m = new Map<string, Set<string>>()
      ;((data ?? []) as unknown as { ct_codes: string[] | null; training_program_units: { kind: string; competency_codes: string[] | null }[] }[]).forEach(g =>
        (g.ct_codes ?? []).forEach(c => { const x = m.get(c) ?? new Set<string>(); g.training_program_units.filter(u => u.kind === 'subject').forEach(u => (u.competency_codes ?? []).forEach(k => x.add(k))); m.set(c, x) }))
      setNeedCodes(new Map([...m].map(([c, x]) => [c, [...x].sort()])))
    })
  }, [])
  useEffect(() => {
    const ids = [...new Set((rows ?? []).flatMap(r => r.teachers.map(t => t.id)))]
    if (!ids.length) return setMet(new Map())
    supabase.rpc('teachers_criteria_met', { p_teachers: ids }).then(({ data }) => {
      const m = new Map<string, Set<string>>(); ((data ?? []) as { teacher_id: string; code: string }[]).forEach(x => m.set(x.teacher_id, (m.get(x.teacher_id) ?? new Set()).add(x.code))); setMet(m)
    })
  }, [rows])
  const lackOf = (r: Row, t: T) => (needCodes.get(r.ct_code) ?? []).filter(c => !met.get(t.id)?.has(c))
  const lackRow = (r: Row) => { const per = r.teachers.map(t => lackOf(r, t)); return { codes: [...new Set(per.flat())].sort(), gv: per.filter(x => x.length).length } }

  const all = rows ?? []
  const key = (r: Row) => r.org_id + '|' + r.ct_code
  const cts = [...new Map(all.map(r => [r.ct_code, r.ct_name ?? r.ct_code])).entries()].sort()
  const of = useOrgFilters(all, mf)
  const scope = all.filter(r => (!ct.length || ct.includes(r.ct_code)) && of.fit(r.org_id))
  const shown = scope.filter(r => !f || verdict(r, per) === f)
  const n = (v: Verdict) => scope.filter(r => verdict(r, per) === v).length
  const toTrain = scope.reduce((t, r) => t + toTrainOf(r).length, 0)
  const multi = of.multi
  // Tổng hợp theo trường: trường dạy bao nhiêu chương trình, đáp ứng mấy, thiếu bao nhiêu GV, cần bồi dưỡng bao nhiêu GV
  const bySchool = [...scope.reduce((m, r) => { const x = m.get(r.org_id) ?? { id: r.org_id, name: r.org_name, rows: [] as Row[] }; x.rows.push(r); return m.set(r.org_id, x) }, new Map<string, { id: string; name: string; rows: Row[] }>()).values()]
    .map(x => { const tids = new Set(x.rows.flatMap(r => toTrainOf(r).map(t => t.id)))
      return { ...x, ok: x.rows.filter(r => verdict(r, per) === 'ok').length, none: x.rows.filter(r => verdict(r, per) === 'none').length,
        lack: x.rows.reduce((t, r) => t + (r.assigned ? short(r, per) : need(r, per)), 0), train: tids.size,
        progs: x.rows.filter(r => verdict(r, per) !== 'ok').map(r => trackName(r.ct_code)) } })
    .sort((a, b) => b.lack - a.lack || a.name.localeCompare(b.name, 'vi'))
  const picked = all.filter(r => sel.has(key(r)))
  const toggle = (r: Row) => setSel(s => { const x = new Set(s); if (x.has(key(r))) x.delete(key(r)); else x.add(key(r)); return x })
  const needsWork = (r: Row) => verdict(r, per) !== 'ok' || toTrainOf(r).length > 0

  const tools = <>
    <MultiSelect single value={year ? [year] : []} onChange={v => setYear(v[0] ?? '')} options={[-1, 0, 1].map(o => [schoolYear(o), `Năm học ${schoolYear(o)}`] as [string, string])} placeholder="Tất cả năm học" ariaLabel="Năm học" compact />
    {cts.length > 1 && <MultiSelect value={ct} onChange={setCt} options={cts.map(([c, l]) => [c, l] as [string, string])} placeholder="Chương trình" ariaLabel="Chương trình" compact />}
    <MultiFilters defs={of.defs} f={mf} />
    {/* 22/12: thiết lập ít dùng thu về nút biểu tượng để hàng công cụ không rớt dòng */}
    <button type="button" className="abtn iconbtn" title="Số lớp tối đa / GV" aria-label="Số lớp tối đa / GV" onClick={() => setLoadOpen(true)}><Icon n="settings" size={16} /></button>
    <InfoTip bare>Mỗi dòng là một chương trình STEM trường đang dạy và nhà giáo được phân công dạy. Nhà giáo đạt chuẩn khi có chứng nhận còn hạn của gói đào tạo dạy được loại chương trình đó, đúng cấp học. Cần = số lớp chia cho số lớp tối đa một nhà giáo dạy (KDI đặt mặc định theo loại chương trình và cấp học, trường sửa được ở nút Số lớp tối đa / GV). Thiếu = số nhà giáo cần đào tạo cộng số phải phân công thêm. Tiêu chí còn thiếu là thông tin năng lực (tiêu chí của mô-đun trong gói đào tạo dạy được loại chương trình mà giáo viên chưa đạt qua đào tạo hoặc chưa được nhà trường phê duyệt Đạt), không tính vào Đạt chuẩn và Kết luận. Bấm ô số phía trên để lọc theo kết luận.
      {can && ' Lập đợt: tick các dòng cần đào tạo rồi bấm Lập đợt đào tạo; chọn tạo đợt mới (nháp) hoặc gán vào đợt đang mở có chương trình cùng loại.'}</InfoTip></>
  const viewSw = <div className="segmented viewtoggle" role="group" aria-label="Xem theo">{([['program', 'Theo chương trình'], ['school', 'Theo trường']] as const).map(([k, l]) =>
    <button key={k} type="button" className={view === k ? 'on' : ''} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}</div>
  return <>
    <StatCards active={f || null} onPick={k => setF((k ?? '') as typeof f)} items={[
      { icon: 'book', value: rows ? scope.length : '…', label: 'Chương trình đang dạy', sub: `${new Set(scope.map(r => r.org_id)).size} trường` },
      { k: 'ok', icon: 'checkCircle', tone: 'good', value: n('ok'), label: 'Đáp ứng', sub: 'Đủ GV đạt chuẩn' },
      { k: 'short', icon: 'alert', tone: n('short') ? 'warn' : 'good', value: n('short'), label: 'Thiếu GV đạt chuẩn', sub: `Thiếu ${scope.reduce((t, r) => t + (r.assigned ? short(r, per) : 0), 0)} GV · ${toTrain} GV cần đào tạo` },
      { k: 'none', icon: 'user', tone: n('none') ? 'warn' : 'good', value: n('none'), label: 'Chưa phân công GV', sub: 'Có lớp / chương trình nhưng chưa có GV dạy' },
    ]} />
    {err && <p className="msg" role="alert">{err}</p>}
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    {/* chuẩn 18/12: bộ lọc + Theo chương trình | Theo trường nằm trên hàng công cụ của bảng; lọc Kết luận bằng ô số phía trên */}
    {view === 'school' && (!rows ? <p className="sub">Đang tải…</p> : <DataTable id="ready-schools" fit left={tools} right={viewSw} rows={bySchool} rowKey={x => x.id} noun="trường" empty="Không có trường nào khớp bộ lọc."
        onRow={x => { mf.set('school', [x.id]); setView('program') }} cols={[
          { key: 'n', label: 'Trường', fixed: true, text: x => x.name, cell: x => <b>{x.name}</b> },
          { key: 'p', label: 'Chương trình đang dạy', text: x => String(x.rows.length), cell: x => x.rows.length },
          { key: 'ok', label: 'Đáp ứng', text: x => String(x.ok), cell: x => <span className={'pill ' + (x.ok === x.rows.length ? 'good' : 'warn')}>{x.ok}/{x.rows.length}</span> },
          { key: 'l', label: 'Thiếu GV đạt chuẩn', text: x => String(x.lack), cell: x => <span title={x.none ? `${x.none} chương trình chưa phân công GV` : undefined}>{x.lack ? <b>{x.lack} GV</b> : '0'}</span> },
          { key: 't', label: 'GV cần đào tạo', text: x => String(x.train), cell: x => x.train ? <b>{x.train} GV</b> : '0' },
          { key: 'pg', label: 'Chương trình chưa đáp ứng', text: x => x.progs.join(', '), values: x => x.progs, cell: x => x.progs.join(', ') || '—' },
        ]} />)}
    {view === 'program' && (!rows ? <p className="sub">Đang tải…</p> : <DataTable<Row> id="ready-programs" fit left={tools} rows={shown} rowKey={key} noun="dòng" onRow={r => setOpen(key(r))}
        empty={all.length ? 'Không có dòng nào khớp bộ lọc.' : 'Chưa có trường nào có lớp học, chương trình STEM hoặc phân công GV theo chương trình.'}
        right={<>{can && sel.size > 0 ? <>
          <span className="sub">Đã chọn <b>{sel.size}</b> dòng · {new Set(picked.flatMap(r => toTrainOf(r).map(t => t.id))).size} GV cần đào tạo</span>
          <button type="button" onClick={() => setSel(new Set())}>Bỏ chọn</button>
          <button type="button" className="primary" onClick={() => { setMsg(null); setPlan(true) }}>Lập đợt đào tạo</button></>
          : can && shown.some(needsWork) && <button type="button" onClick={() => setSel(new Set(shown.filter(needsWork).map(key)))}>Chọn {shown.filter(needsWork).length} dòng cần đào tạo</button>}{viewSw}</>}
        head={can ? { th: null, td: r => needsWork(r) && <input type="checkbox" checked={sel.has(key(r))} onChange={() => toggle(r)} onClick={e => e.stopPropagation()} aria-label={`Chọn ${r.org_name} ${r.ct_code}`} /> } : undefined}
        cols={[
          ...(multi ? [{ key: 'o', label: 'Trường', fixed: true, text: (r: Row) => r.org_name, cell: (r: Row) => <b>{r.org_name}</b> }] : []),
          { key: 'ct', label: 'Chương trình', fixed: !multi, text: r => trackName(r.ct_code), cell: r => <TrackName code={r.ct_code} /> },
          { key: 'c', label: 'Lớp', text: r => String(r.classes), cell: r => <span title={r.grades.length ? `Khối ${r.grades.join(', ')}` : undefined}>{r.classes || '—'}</span> },
          { key: 'a', label: 'GV phân công', text: r => String(r.assigned), cell: r => { const bad = toTrainOf(r).length
            return <span title={bad ? `${bad} cần đào tạo` : undefined} className={bad ? 'warnline' : undefined}>{r.assigned}</span> } },
          { key: 'need', label: 'Cần GV', num: true, text: r => String(need(r, per)), cell: r => <span title={`${r.classes} lớp, tối đa ${per(r)} lớp / GV`}>{need(r, per)}</span> },
          { key: 'q', label: 'Đạt chuẩn', text: r => String(r.qualified), cell: r => <span title={`Cần ít nhất ${need(r, per)} GV theo số lớp`}>{r.qualified}/{r.assigned}</span> },
          { key: 'miss', label: 'Thiếu', num: true, text: r => String(r.assigned ? short(r, per) : need(r, per)), cell: r => { const x = r.assigned ? short(r, per) : need(r, per); return x ? <b>{x}</b> : '0' } },
          { key: 'v', label: 'Kết luận', text: r => ({ ok: 'Đáp ứng', none: 'Chưa phân công GV', short: 'Thiếu GV đạt chuẩn' })[verdict(r, per)], cell: r => { const v = verdict(r, per), bad = toTrainOf(r).length, more = short(r, per) - bad, st = r.teachers.filter(studying).length
            const tip = [bad ? `Đào tạo ${bad} GV đã phân công` : '', v !== 'none' && more ? `phân công thêm ${more} GV theo số lớp` : '', st ? `${st} GV đang học` : ''].filter(Boolean).join(', ') || undefined
            return <span title={tip}>{v === 'ok' ? <Chip tone="good">Đáp ứng</Chip> : v === 'none' ? <Chip tone="bad">Chưa phân công GV</Chip> : <Chip tone="warn">{short(r, per) ? `Thiếu ${short(r, per)} GV đạt chuẩn` : ''}{short(r, per) && st ? ' · ' : ''}{st ? `${st} đang học` : ''}</Chip>}</span> } },
          { key: 'crit', label: 'Tiêu chí còn thiếu', text: r => String(lackRow(r).codes.length), cell: r => { const x = lackRow(r)
            return !r.teachers.length || !needCodes.get(r.ct_code)?.length ? '—' : x.codes.length ? <span title={x.codes.join(', ')}>{x.codes.length} tiêu chí · {x.gv} GV</span> : <span className="sub">Không thiếu</span> } },
        ]} />)}
    {(() => { const r = all.find(x => key(x) === open); return r && <Drawer title={`${r.org_name} · ${trackName(r.ct_code)}`} onClose={() => setOpen(null)}>
      {r.teachers.length ? <ul className="rdteachers">{r.teachers.map(t => <li key={t.id}>
        <span className={'pill ' + ({ ok: 'good', warn: 'warn', info: 'info', muted: '' } as Record<string, string>)[READY[t.state][1]]}>{READY[t.state][0]}</span> <b>{t.name}</b>{' '}
        <small className="sub">{[t.program, t.plan, t.cert && `Chứng nhận ${t.cert}`].filter(Boolean).join(' · ')}</small>
        {(needCodes.get(r.ct_code)?.length ?? 0) > 0 && <div className="sub">Tiêu chí năng lực còn thiếu: {lackOf(r, t).join(', ') || 'không'}</div>}</li>)}</ul>
        : <p className="sub">Chưa phân công nhà giáo dạy chương trình này.</p>}
      <p><b>Chương trình đào tạo gợi ý:</b> {r.suggest.length ? r.suggest.map(s => [s.code, s.title].filter(Boolean).join(' ')).join('; ') : 'chưa có chương trình đào tạo cùng loại đã ban hành'}</p>
    </Drawer> })()}
    {loadOpen && <ClassLoadDrawer orgId={orgId} rows={all} loads={loads} onClose={() => setLoadOpen(false)} />}
    {plan && <PlanFromGaps orgId={orgId} rows={picked} per={per} year={year || schoolYear()} onClose={() => setPlan(false)} onDone={m => { setPlan(false); setSel(new Set()); setMsg(m) }} />}
  </>
}

// Lập kế hoạch đào tạo cho các dòng đã chọn: chỉ tiêu mỗi trường = số GV chưa đạt chuẩn (ít nhất bằng số GV còn thiếu)
type OpenPlan = { id: string; plan_code: string | null; name: string; ends_on: string | null; training_plan_items: { training_programs: { ct_codes: string[] | null } | null }[] }
function PlanFromGaps({ orgId, rows, per, year, onClose, onDone }: { orgId: string; rows: Row[]; per: Per; year: string; onClose: () => void; onDone: (m: [string, boolean]) => void }) {
  const cts = [...new Set(rows.map(r => r.ct_code))].sort()
  const sugs = [...new Map(rows.flatMap(r => r.suggest).map(s => [s.id, s])).values()]
  const [progs, setProgs] = useState<Set<string>>(new Set(sugs.slice(0, 1).map(s => s.id)))
  // Chỉ tiêu: số GV cần đào tạo của trường (GV dạy nhiều loại chương trình tính một lần) + số phải phân công thêm
  const quota = new Map<string, number>()
  for (const o of new Set(rows.map(r => r.org_id))) { const rs = rows.filter(r => r.org_id === o)
    quota.set(o, Math.max(1, new Set(rs.flatMap(r => toTrainOf(r).map(t => t.id))).size + rs.reduce((a, r) => a + (r.assigned ? short(r, per) - toTrainOf(r).length : 0), 0))) }
  const names = new Map(rows.map(r => [r.org_id, r.org_name]))
  const [name, setName] = useState(`Đào tạo GV dạy ${cts.map(trackName).join(', ')} năm học ${year}`)
  const [mode, setMode] = useState<'new' | 'open'>('new')
  const [opens, setOpens] = useState<OpenPlan[]>([])
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    supabase.from('training_plans').select('id, plan_code, name, ends_on, training_plan_items(training_programs(ct_codes))').eq('pub_status', 'published').order('plan_code', { ascending: false })
      .then(({ data }) => setOpens(((data as unknown as OpenPlan[]) ?? []).filter(p => (!p.ends_on || p.ends_on >= new Date().toISOString().slice(0, 10))
        && p.training_plan_items.some(i => (i.training_programs?.ct_codes ?? []).some(c => cts.includes(c))))))
  }, [])
  const note = `Lập từ màn Đáp ứng chương trình (${cts.map(trackName).join(', ')}). Trường cần đào tạo: ` + [...quota.entries()].map(([o, k]) => `${names.get(o)} ${k} GV`).join('; ') + '.'
    + ' GV chưa đạt chuẩn: ' + rows.map(r => `${r.org_name} (${trackName(r.ct_code)}): ${toTrainOf(r).map(t => t.name).join(', ') || '—'}`).join('; ')
  async function create() {
    setBusy(true); setErr('')
    const { data, error } = await supabase.from('training_plans').insert({ org_id: orgId, name: name.trim(), year_name: year, mode: 'hybrid', term: 'summer', pub_status: 'draft', status: 'planned', note: note.slice(0, 2000) }).select('id, plan_code').single()
    if (error) { setBusy(false); return setErr(error.message) }
    const p = data as { id: string; plan_code: string | null }
    const ids = [...progs]
    const r = ids.length ? await supabase.from('training_plan_items').insert(ids.map((id, i) => ({ plan_id: p.id, program_id: id, seq: i + 1 }))) : { error: null }
    setBusy(false)
    onDone(r.error ? [`Đã tạo đợt nháp ${p.plan_code ?? ''} nhưng chưa thêm được chương trình: ${r.error.message}`, true]
      : [`Đã tạo đợt nháp ${p.plan_code ?? ''} "${name.trim()}". Mở Tổ chức đào tạo để xếp lịch, ban hành rồi gán ${quota.size} trường (chỉ tiêu ghi ở phần ghi chú).`, false])
  }
  async function assign() {
    setBusy(true); setErr('')
    const fails: string[] = []
    for (const [o, k] of quota) {
      const { error } = await supabase.rpc('training_plan_assign', { p_plan: target, p_orgs: [o], p_quota: k })
      if (error) fails.push(`${names.get(o)}: ${error.message}`)
    }
    setBusy(false)
    if (fails.length === quota.size) return setErr(fails.join(' · '))
    const pl = opens.find(p => p.id === target)
    onDone([`Đã gán ${quota.size - fails.length} trường vào ${pl?.plan_code ?? ''} "${pl?.name}" với chỉ tiêu bằng số GV cần đào tạo.${fails.length ? ' Không gán được: ' + fails.join(' · ') : ''}`, fails.length > 0])
  }
  const qrows = [...quota.entries()].map(([o, k]) => ({ o, k }))
  return <Drawer title="Lập đợt đào tạo" onClose={onClose} closeOnOutside={false}
    actions={mode === 'new' ? <button type="button" className="primary" disabled={busy || !name.trim()} onClick={create}>{busy ? 'Đang tạo…' : 'Tạo đợt nháp'}</button>
      : <button type="button" className="primary" disabled={busy || !target} onClick={assign}>{busy ? 'Đang gán…' : 'Gán trường với chỉ tiêu đề xuất'}</button>}>
    <div className="formgrid">
      <DataTable id="ready-quota" className="ttwrap" fitCols simple noTools report rows={qrows} rowKey={x => x.o} noun="trường"
        cols={[{ key: 'o', label: 'Trường', fixed: true, cell: x => names.get(x.o) }, { key: 'k', label: 'Chỉ tiêu đề xuất', num: true, cell: x => `${x.k} GV` }]}
        foot={<tfoot><tr className="tttot"><td>Tổng</td><td className="num">{qrows.reduce((a, x) => a + x.k, 0)} GV</td></tr></tfoot>} />
      <div className="segmented" role="group" aria-label="Cách lập">{([['new', 'Tạo đợt mới (nháp)'], ['open', `Gán vào đợt đang mở (${opens.length})`]] as const).map(([k, l]) =>
        <button key={k} type="button" className={mode === k ? 'on' : ''} aria-pressed={mode === k} onClick={() => setMode(k)}>{l}</button>)}</div>
      {mode === 'new' ? <>
        <label className="field"><span>Tên đợt *</span><input maxLength={200} value={name} onChange={e => setName(e.target.value)} /></label>
        <fieldset className="field"><legend className="sub">Chương trình đào tạo (gợi ý cùng loại chương trình)</legend>
          {sugs.length ? sugs.map(s => <label key={s.id} className="field inline"><input type="checkbox" checked={progs.has(s.id)} onChange={() => setProgs(x => { const y = new Set(x); if (y.has(s.id)) y.delete(s.id); else y.add(s.id); return y })} /> {[s.code, s.title].filter(Boolean).join(' · ')}</label>)
            : <small className="sub">Chưa có chương trình đào tạo cùng loại đã ban hành; tạo đợt rồi chọn chương trình sau.</small>}</fieldset>
        {err && <p className="msg">{err}</p>}
      </> : <>
        {opens.length ? <label className="field"><span>Đợt đã ban hành có chương trình cùng loại</span><select value={target} onChange={e => setTarget(e.target.value)}>
          <option value="">— Chọn đợt —</option>{opens.map(p => <option key={p.id} value={p.id}>{[p.plan_code, p.name].filter(Boolean).join(' · ')}</option>)}</select></label>
          : <small className="sub">Không có đợt đang mở có chương trình cùng loại.</small>}
        {err && <p className="msg">{err}</p>}
      </>}
    </div>
  </Drawer>
}
