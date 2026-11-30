import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useStemTracks, TRACK_COLOR } from '../../lib/stemTracks'
import { loadFrame, loadPackages, type PackageItem, type ProgramPackage, type ProgramTopic } from '../../lib/programFrame'
import { Drawer, FormActions } from '../../components/Drawer'
import { YearSelect } from '../../components/YearSelect'
import { schoolYear } from '../department/Governance'
import { autoOrder, checkPlan, layout, totalWeeks, type Plan, type PlanItem, type PkgTopic } from './lib'
import { CalView, ListView } from './PlanDetail'
import {
  createFromPackage, fmtAt, fmtDay, loadOrgPlans, loadSlots, LOG_NAME, orgCalendar, orgErr, orgRpc, orgTopics, ORG_STATUS, saveOrgPlan, slotKey,
  type OrgLog, type OrgPlan, type OrgRest, type OrgSlot, type OrgStatus, type Skip,
} from './org'
import '../../styles/ppct.css'

// Phương án 1 · Phân phối theo trường (thiết kế pa1-moi-*): KDI xem danh sách trường đã gán gói → bấm trường xem từng khối
// → bấm khối xem lịch theo tuần (bố cục như màn gói). Trường tự tạo phân phối từ gói, KDI tạo giúp được.
// Mỗi khối: Tạo từ gói → sửa tuần / tiết / tuần nghỉ → Gửi duyệt → Ban giám hiệu trường Duyệt & ban hành (báo giáo viên) hoặc Trả lại.

type Frame = { topics: ProgramTopic[]; items: PackageItem[]; packages: ProgramPackage[] }
type Data = { slots: OrgSlot[]; skips: Skip[]; plans: OrgPlan[]; names: Map<string, string> }
const stOf = (p?: OrgPlan): OrgStatus | 'none' => p?.status ?? 'none'
const Pill = ({ s, children }: { s: OrgStatus | 'none'; children?: React.ReactNode }) =>
  <span className={'pp-pill ' + ORG_STATUS[s][1]} style={{ marginLeft: 0 }}>{children ?? ORG_STATUS[s][0]}</span>
const BackIco = () => <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>

function useFrame() {
  const { tracks } = useStemTracks()
  const [f, setF] = useState<Frame>({ topics: [], items: [], packages: [] })
  useEffect(() => { Promise.all([loadFrame(), loadPackages()]).then(([a, b]) => setF({ topics: a.topics, items: b.items, packages: b.packages })) }, [])
  return { ...f, tracks }
}

async function loadData(year: string, org: string | null): Promise<Data & { error: string }> {
  const [s, p] = await Promise.all([loadSlots(year, org), loadOrgPlans(year, org)])
  const ids = [...new Set(s.slots.map(x => x.org_id))]
  const o = ids.length ? await supabase.from('organizations').select('id, name').in('id', ids) : { data: [] }
  const names = new Map(((o.data ?? []) as { id: string; name: string }[]).map(x => [x.id, x.name]))
  return { ...s, plans: p.plans, names, error: s.error || p.error }
}

type Cand = { s: OrgSlot; pkg?: ProgramPackage; topics: PkgTopic[] }
/** Khối đã gán gói mà chưa có phân phối (gói có chủ đề ở khối đó) */
function candidates(fr: ReturnType<typeof useFrame>, d: Data, org?: string): Cand[] {
  return d.slots.filter(s => (!org || s.org_id === org) && !d.plans.some(p => slotKey(p) === slotKey(s)))
    .map(s => ({ s, pkg: fr.packages.find(p => p.id === s.package_id), topics: orgTopics(fr.topics, fr.items, s, d.skips, fr.tracks) }))
    .filter(c => c.topics.length)
}
async function createMany(list: Cand[], year: string, fr: ReturnType<typeof useFrame>) {
  let ok = 0, last = '', error = ''
  for (const r of list) {
    const x = await createFromPackage(r.s, year, r.pkg, r.topics, fr.tracks)
    if (x.error) { error = `Khối ${r.s.grade}: ${x.error}`; break }
    ok++; last = x.id
  }
  return { ok, last, error }
}

/** + Thêm phân phối: chọn trường (KDI) và các khối chưa có phân phối, tạo từ gói đã gán */
function AddForm({ cands, names, showSchool, busy, onCancel, onOk }: {
  cands: Cand[]; names: Map<string, string>; showSchool: boolean; busy: boolean; onCancel: () => void; onOk: (list: Cand[]) => void
}) {
  const orgs = [...new Set(cands.map(c => c.s.org_id))].sort((a, b) => (names.get(a) ?? '').localeCompare(names.get(b) ?? '', 'vi'))
  const [org, setOrg] = useState(showSchool ? '' : orgs[0] ?? '')
  const list = cands.filter(c => c.s.org_id === org)
  const [sel, setSel] = useState<Set<string>>(new Set(showSchool ? [] : list.map(c => slotKey(c.s))))
  const pick = (o: string) => { setOrg(o); setSel(new Set(cands.filter(c => c.s.org_id === o).map(c => slotKey(c.s)))) }
  const chosen = list.filter(c => sel.has(slotKey(c.s)))
  return <Drawer title="Thêm phân phối chương trình" closeOnOutside={false} onClose={onCancel}>
    <div className="pp-form">
      <FormActions><button type="button" className="primary" disabled={busy || !chosen.length} onClick={() => onOk(chosen)}>{busy ? 'Đang tạo…' : chosen.length > 1 ? `Tạo ${chosen.length} khối` : 'Tạo'}</button>
        <button type="button" onClick={onCancel}>Huỷ</button></FormActions>
      {!cands.length ? <p className="sub">Mọi khối được gán gói đều đã có phân phối. Muốn thêm khối, hãy gán gói cho khối đó ở Chương trình giáo dục › Trường áp dụng.</p> : <>
        <p className="sub">Phân phối được tạo từ chủ đề của gói đã gán, xếp tự động theo lịch năm học của trường. Sau đó chỉnh tuần, tiết rồi gửi ban giám hiệu duyệt.</p>
        {showSchool && <label className="field">Trường *<select value={org} onChange={e => pick(e.target.value)}>
          <option value="">Chọn trường</option>{orgs.map(o => <option key={o} value={o}>{names.get(o) ?? o}</option>)}</select></label>}
        {org && <div className="field">Khối *
          <div className="pp-addgr">{list.map(c => { const k = slotKey(c.s)
            return <label key={k}><input type="checkbox" checked={sel.has(k)} onChange={() => { const x = new Set(sel); x.has(k) ? x.delete(k) : x.add(k); setSel(x) }} />
              <b>Khối {c.s.grade}</b><span className="sub">{c.pkg?.name ?? 'Gói'} · {c.topics.length} chủ đề · {c.topics.reduce((a, t) => a + Math.max(1, t.topic.periods || 1), 0)} tiết</span></label> })}</div></div>}
      </>}
    </div>
  </Drawer>
}

/** KDI: danh sách trường → trường → khối */
export function OrgPpctKdi() {
  const fr = useFrame()
  const [year, setYear] = useState(schoolYear())
  const [d, setD] = useState<Data>({ slots: [], skips: [], plans: [], names: new Map() })
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [org, setOrg] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [st, setSt] = useState('')
  const [add, setAdd] = useState(false)
  const [busy, setBusy] = useState(false)
  const reload = () => loadData(year, null).then(r => { setD(r); if (r.error) setMsg([r.error, true]) })
  useEffect(() => { setOrg(null); setOpen(null); reload() }, [year])

  if (org && open) return <GradeDetail id={open} fr={fr} d={d} admin approver={false} canEdit onBack={() => { setOpen(null); reload() }} />
  if (org) return <SchoolView org={org} year={year} fr={fr} d={d} admin approver={false} canEdit onBack={() => { setOrg(null); setMsg(null) }}
    onOpen={setOpen} reload={reload} />

  const orgs = [...new Set(d.slots.map(s => s.org_id))].map(o => {
    const slots = d.slots.filter(s => s.org_id === o)
    const plans = slots.map(s => d.plans.find(p => slotKey(p) === slotKey(s)))
    const n = (k: OrgStatus | 'none') => plans.filter(p => stOf(p) === k).length
    const status: OrgStatus | 'none' = n('pending') ? 'pending' : n('rejected') ? 'rejected' : n('approved') === slots.length ? 'approved' : plans.some(Boolean) ? 'draft' : 'none'
    const last = plans.filter(Boolean).map(p => p!.updated_at).sort().pop() ?? null
    return { o, name: d.names.get(o) ?? '(trường)', slots, plans, n, status, last }
  }).filter(r => (!q || r.name.toLowerCase().includes(q.toLowerCase())) && (!st || r.status === st))
    .sort((a, b) => (b.n('pending') - a.n('pending')) || a.name.localeCompare(b.name, 'vi'))

  const summary = (r: typeof orgs[number]) => {
    const parts = ([['approved', 'ban hành'], ['pending', 'chờ duyệt'], ['rejected', 'bị trả lại'], ['draft', 'đang soạn'], ['none', 'chưa tạo']] as [OrgStatus | 'none', string][])
      .filter(([k]) => r.n(k)).map(([k, l]) => `${r.n(k)} ${l}`)
    return r.n('approved') === r.slots.length ? 'Đã ban hành đủ' : r.n('none') === r.slots.length ? 'Chưa tạo khối nào' : parts.join(' · ')
  }
  return <div className="pp">
    <div className="pp-head">
      <div className="pp-hname"><div className="pp-title"><h2>Phân phối chương trình theo trường</h2></div>
        <div className="sub">Mỗi trường được gán gói STEM có phân phối riêng cho từng khối. Trường tự tạo từ gói, hoặc KDI tạo giúp. Ban giám hiệu trường duyệt thì ban hành cho giáo viên.</div></div>
    </div>
    <div className="pp-vbar" style={{ margin: '12px 0' }}>
      <input className="pp-search sm" placeholder="Tìm trường..." value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm trường" />
      <YearSelect value={year} onChange={setYear} />
      <select value={st} onChange={e => setSt(e.target.value)} aria-label="Trạng thái">
        <option value="">Tất cả trạng thái</option>
        {(['pending', 'rejected', 'draft', 'approved', 'none'] as const).map(k => <option key={k} value={k}>{ORG_STATUS[k][0]}</option>)}
      </select>
      <span className="pp-sp" />
      <button type="button" className="primary" onClick={() => setAdd(true)}>+ Thêm phân phối</button>
    </div>
    {msg && <p className={'msg' + (msg[1] ? ' err' : ' ok')}>{msg[0]}</p>}
    {!orgs.length ? <p className="sub pp-empty">{d.slots.length ? 'Không có trường khớp bộ lọc.' : `Chưa có trường nào được gán gói trong năm học ${year}. Gán gói ở Chương trình giáo dục › Trường áp dụng.`}</p>
      : <div className="tablewrap"><table className="table pp-tbl">
        <thead><tr><th>Trường</th><th>Gói được gán</th><th>Khối</th><th>Tiến độ theo khối</th><th>Trạng thái</th><th>Cập nhật</th></tr></thead>
        <tbody>{orgs.map(r => <tr key={r.o} className="pp-orgrow" onClick={() => setOrg(r.o)}>
          <td><button type="button" className="linkbtn" onClick={e => { e.stopPropagation(); setOrg(r.o) }}><b>{r.name}</b></button></td>
          <td>{[...new Set(r.slots.map(s => fr.packages.find(p => p.id === s.package_id)?.name ?? '—'))].join(', ')}</td>
          <td>{r.slots.map(s => s.grade).join(', ')}</td>
          <td><div className="pp-gbar">{r.plans.map((p, k) => <i key={k} className={'s-' + stOf(p)} title={`Khối ${r.slots[k].grade}: ${ORG_STATUS[stOf(p)][0]}`} />)}</div>
            <small className="sub">{summary(r)}</small></td>
          <td><Pill s={r.status}>{ORG_STATUS[r.status][0]}{r.status === 'pending' ? ' ' + r.n('pending') : ''}</Pill></td>
          <td>{r.last ? fmtDay(r.last) : '—'}</td>
        </tr>)}</tbody>
      </table></div>}
    {add && <AddForm cands={candidates(fr, d)} names={d.names} showSchool busy={busy} onCancel={() => setAdd(false)}
      onOk={async list => { setBusy(true); const r = await createMany(list, year, fr); setBusy(false); setAdd(false); await reload()
        if (r.error) return setMsg([r.error, true])
        setOrg(list[0].s.org_id); if (r.ok === 1) setOpen(r.last); else setMsg([`Đã tạo phân phối cho ${r.ok} khối.`, false]) }} />}
  </div>
}

/** Trường: thẳng vào danh sách khối của trường mình */
export function OrgPpctSchool({ orgId }: { orgId: string | null }) {
  const fr = useFrame()
  const [year, setYear] = useState(schoolYear())
  const [d, setD] = useState<Data>({ slots: [], skips: [], plans: [], names: new Map() })
  const [open, setOpen] = useState<string | null>(null)
  const [canEdit, setCanEdit] = useState(false)
  const [approver, setApprover] = useState(false)
  const [err, setErr] = useState('')
  const reload = () => orgId ? loadData(year, orgId).then(r => { setD(r); setErr(r.error) }) : Promise.resolve()
  useEffect(() => { setOpen(null); reload() }, [year, orgId])
  useEffect(() => { if (orgId) { supabase.rpc('ppct_org_can', { p_org: orgId }).then(({ data }) => setCanEdit(!!data)); supabase.rpc('ppct_org_can_approve', { p_org: orgId }).then(({ data }) => setApprover(!!data)) } }, [orgId])
  if (!orgId) return <p className="sub">Chọn trường để xem phân phối chương trình.</p>
  if (open) return <GradeDetail id={open} fr={fr} d={d} admin={false} approver={approver} canEdit={canEdit} onBack={() => { setOpen(null); reload() }} />
  return <>{err && <p className="msg err">{err}</p>}
    <SchoolView org={orgId} year={year} setYear={setYear} fr={fr} d={d} admin={false} approver={approver} canEdit={canEdit} onOpen={setOpen} reload={reload} /></>
}

function SchoolView({ org, year, setYear, fr, d, admin, approver, canEdit, onBack, onOpen, reload }: {
  org: string; year: string; setYear?: (y: string) => void; fr: ReturnType<typeof useFrame>; d: Data; admin: boolean; approver: boolean; canEdit: boolean
  onBack?: () => void; onOpen: (id: string) => void; reload: () => Promise<unknown>
}) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [rej, setRej] = useState<OrgPlan | null>(null)
  const slots = d.slots.filter(s => s.org_id === org)
  const rows = slots.map(s => {
    const plan = d.plans.find(p => slotKey(p) === slotKey(s))
    const topics = orgTopics(fr.topics, fr.items, s, d.skips, fr.tracks)
    return { s, plan, topics, pkg: fr.packages.find(p => p.id === s.package_id) }
  })
  const n = (k: OrgStatus | 'none') => rows.filter(r => stOf(r.plan) === k).length
  const [counts, setCounts] = useState<Map<string, number>>(new Map())
  useEffect(() => {
    Promise.all(rows.filter(r => r.plan).map(r => supabase.rpc('ppct_org_teachers', { p_org: org, p_grade: r.s.grade }).then(({ data }) => [r.plan!.id, (data as number) ?? 0] as const)))
      .then(x => setCounts(new Map(x)))
  }, [d.plans, org])

  const [add, setAdd] = useState(false)
  async function create(list: Cand[]) {
    setBusy(true); setMsg(null)
    const { ok, last, error } = await createMany(list, year, fr)
    setBusy(false); setAdd(false); await reload()
    if (error) return setMsg([error, true])
    if (ok === 1 && list.length === 1) onOpen(last)
    else if (ok) setMsg([`Đã tạo phân phối cho ${ok} khối từ gói. Bấm "Mở để soạn" để chỉnh tuần, tiết rồi gửi duyệt.`, false])
  }
  async function review(p: OrgPlan, ok: boolean, note = '') {
    setBusy(true)
    const e = await orgRpc('ppct_org_review', { p_plan: p.id, p_ok: ok, p_note: note })
    setBusy(false)
    if (e) return setMsg([e, true])
    setRej(null); await reload()
    setMsg([ok ? `Đã duyệt và ban hành khối ${p.grade}. Giáo viên đã nhận thông báo.` : `Đã trả lại khối ${p.grade} để sửa.`, false])
  }
  const pkgNames = [...new Set(rows.map(r => r.pkg?.name).filter(Boolean))].join(', ')

  return <div className="pp pp-detail">
    <div className="pp-head">
      {onBack && <button type="button" className="pdicon pp-back" onClick={onBack} title="Quay lại danh sách trường" aria-label="Quay lại danh sách trường"><BackIco /></button>}
      <div className="pp-hname">
        <div className="pp-title"><h2>{admin ? d.names.get(org) ?? '(trường)' : 'Phân phối chương trình của trường'}</h2></div>
        <div className="sub pp-hsub">{pkgNames || 'Chưa được gán gói'} · Năm học {year} · Tuần học theo lịch năm học của trường</div>
      </div>
      <span className="pp-sp" />
      <div className="pp-actions">
        {setYear && <YearSelect value={year} onChange={setYear} />}
        {canEdit && slots.length > 0 && <button type="button" className="primary" disabled={busy} onClick={() => setAdd(true)}>+ Thêm phân phối</button>}
      </div>
    </div>
    {msg && <p className={'msg' + (msg[1] ? ' err' : ' ok')}>{msg[0]}</p>}
    {!slots.length ? <p className="sub pp-empty">Trường chưa được gán gói STEM trong năm học {year}. Khi KDI gán gói, các khối sẽ hiện ở đây để tạo phân phối.</p> : <>
      <div className="pp-strip pp-strip4">
        <div><span>Đã ban hành</span><b>{n('approved')} / {slots.length}</b><i> khối</i></div>
        <div><span>Chờ duyệt</span><b>{n('pending')}</b><i> khối</i></div>
        <div><span>Đang soạn · bị trả lại</span><b>{n('draft') + n('rejected')}</b><i> khối</i></div>
        <div><span>Chưa tạo</span><b>{n('none')}</b><i> khối</i></div>
      </div>
      <div className="tablewrap" style={{ marginTop: 12 }}><table className="table pp-tbl">
        <thead><tr><th>Khối</th><th>Gói · chương trình trong gói</th><th style={{ whiteSpace: 'nowrap' }}>Số tiết</th><th>Người soạn</th><th>Trạng thái</th><th style={{ textAlign: 'right' }}>Thao tác</th></tr></thead>
        <tbody>{rows.map(({ s, plan, topics, pkg }) => {
          const tr = fr.tracks.filter(t => topics.some(x => x.track_code === t.code)).map(t => t.name).join(' · ')
          const per = topics.reduce((a, t) => a + Math.max(1, t.topic.periods || 1), 0)
          const st = stOf(plan)
          return <tr key={slotKey(s)}>
            <td style={{ whiteSpace: 'nowrap' }}><b>Khối {s.grade}</b></td>
            <td>{pkg?.name ?? '—'}<div className="sub">{tr || 'Gói không có chủ đề ở khối này'}</div></td>
            <td>{per || '—'}</td>
            <td style={{ whiteSpace: 'nowrap' }}>{plan ? (plan.created_by_kdi ? 'KDI (tạo giúp)' : 'Trường') : '—'}</td>
            <td><Pill s={st}>{ORG_STATUS[st][0]}{st === 'approved' && plan?.approved_at ? ' ' + fmtDay(plan.approved_at) : st === 'pending' && plan?.submitted_at ? ' · ' + fmtDay(plan.submitted_at) : ''}</Pill>
              {plan && counts.has(plan.id) && st === 'approved' && <div className="sub" style={{ whiteSpace: 'nowrap' }}>{counts.get(plan.id)} giáo viên đã nhận thông báo</div>}</td>
            <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
              {!plan ? (canEdit && topics.length ? <button type="button" className="primary" disabled={busy} onClick={() => create([{ s, topics, pkg }])}>Tạo từ gói</button> : <span className="sub">—</span>)
                : <>
                  {approver && st === 'pending' && <><button type="button" disabled={busy} onClick={() => setRej(plan)}>Trả lại</button>{' '}
                    <button type="button" className="primary" disabled={busy} onClick={() => review(plan, true)}>Duyệt &amp; ban hành</button>{' '}</>}
                  <button type="button" onClick={() => onOpen(plan.id)}>{canEdit && (st === 'draft' || st === 'rejected') ? 'Mở để soạn' : 'Xem'}</button>
                </>}
            </td>
          </tr>
        })}</tbody>
      </table></div>
      <p className="sub" style={{ marginTop: 10 }}>Quy trình mỗi khối: Tạo từ gói → chỉnh tuần, tiết, tuần nghỉ → Gửi duyệt → Ban giám hiệu Duyệt &amp; ban hành (giáo viên nhận thông báo) hoặc Trả lại để sửa.</p>
    </>}
    {rej && <RejectForm plan={rej} busy={busy} onCancel={() => setRej(null)} onOk={note => review(rej, false, note)} />}
    {add && <AddForm cands={candidates(fr, d, org)} names={d.names} showSchool={false} busy={busy} onCancel={() => setAdd(false)} onOk={create} />}
  </div>
}

function RejectForm({ plan, busy, onCancel, onOk }: { plan: OrgPlan; busy: boolean; onCancel: () => void; onOk: (note: string) => void }) {
  const [note, setNote] = useState('')
  return <Drawer title={`Trả lại khối ${plan.grade}`} closeOnOutside={false} onClose={onCancel}>
    <div className="pp-form">
      <FormActions><button type="button" className="primary" disabled={busy || !note.trim()} onClick={() => onOk(note.trim())}>Trả lại</button>
        <button type="button" onClick={onCancel}>Huỷ</button></FormActions>
      <p>Người gửi duyệt nhận thông báo kèm lý do, sửa rồi gửi duyệt lại.</p>
      <label className="field">Lý do trả lại *<textarea rows={4} value={note} onChange={e => setNote(e.target.value)} placeholder="VD: Chủ đề Nghiên cứu 1 cần học liền 5 tuần" /></label>
    </div>
  </Drawer>
}

/** Chi tiết khối: bố cục như màn gói, Lịch sử duyệt ở cột phải */
function GradeDetail({ id, fr, d, admin, approver, canEdit, onBack }: { id: string; fr: ReturnType<typeof useFrame>; d: Data; admin: boolean; approver: boolean; canEdit: boolean; onBack: () => void }) {
  const [plan, setPlan] = useState<OrgPlan | null>(null)
  const [items, setItems] = useState<PlanItem[]>([])
  const [log, setLog] = useState<OrgLog[]>([])
  const [teachers, setTeachers] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [editing, setEditing] = useState(false)
  const [view, setView] = useState<'list' | 'cal'>('list')
  const [q, setQ] = useState('')
  const [drag, setDrag] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [rej, setRej] = useState(false)
  const [rw, setRw] = useState<{ week: number; label: string }>({ week: 0, label: '' })

  async function load() {
    const [p, i, l] = await Promise.all([
      supabase.from('ppct_org_plans').select('*').eq('id', id).single(),
      supabase.from('ppct_org_plan_items').select('seq, track_code, slot, topic_id, periods, week_from, week_to').eq('plan_id', id).order('seq'),
      supabase.from('ppct_org_plan_log').select('*').eq('plan_id', id).order('at', { ascending: false }),
    ])
    if (p.error) setMsg([orgErr(p.error.message), true])
    const pl = p.data as OrgPlan | null
    setPlan(pl); setItems((i.data ?? []) as PlanItem[]); setLog((l.data ?? []) as OrgLog[]); setDirty(false)
    if (pl) supabase.rpc('ppct_org_teachers', { p_org: pl.org_id, p_grade: pl.grade }).then(({ data }) => setTeachers((data as number) ?? 0))
  }
  useEffect(() => { load() }, [id])

  const slot = plan ? d.slots.find(s => slotKey(s) === slotKey(plan)) : undefined
  const topics = useMemo(() => slot ? orgTopics(fr.topics, fr.items, slot, d.skips, fr.tracks) : [], [slot, fr, d.skips])
  const topicById = useMemo(() => new Map(fr.topics.map(t => [t.id, t])), [fr.topics])
  if (!plan) return <div className="pp"><button type="button" className="linkbtn" onClick={onBack}>‹ Quay lại</button>{msg && <p className="msg err">{msg[0]}</p>}</div>

  const P = plan as unknown as Plan
  const st = plan.status
  const mayEdit = canEdit && st !== 'pending'
  const edit = mayEdit && editing
  const sorted = [...items].sort((a, b) => a.seq - b.seq)
  const chk = checkPlan(P, items, topics)
  const need = topics.reduce((a, t) => a + Math.max(1, t.topic.periods || 1), 0)
  const total = items.reduce((a, i) => a + i.periods, 0)
  const checks: [boolean, string, string][] = [...chk.checks, [total >= need, 'Đủ số tiết của gói', `${total}/${need}`]]
  const valid = chk.ok && total >= need
  const W = totalWeeks(plan)
  const restOf = new Map(plan.rest_weeks.map(r => [r.week, r.label]))
  const own = new Set(plan.rest_weeks.filter(r => r.own).map(r => r.week))
  const usedTracks = fr.tracks.filter(t => items.some(i => i.track_code === t.code))
  const title = (i: PlanItem) => topicById.get(i.topic_id)?.title ?? '(chủ đề đã xoá)'
  const relayout = (list: PlanItem[], p: OrgPlan = plan) => layout(list.map(x => ({ track_code: x.track_code, slot: x.slot, topic_id: x.topic_id, periods: x.periods })), p)
  const change = (list: PlanItem[]) => { setItems(list); setDirty(true); setMsg(null) }
  const setRests = (rests: OrgRest[]) => { const np = { ...plan, rest_weeks: rests.sort((a, b) => a.week - b.week) }; setPlan(np); change(relayout(sorted, np)) }
  const schoolName = d.names.get(plan.org_id) ?? '(trường)'
  const pkg = fr.packages.find(p => p.id === plan.package_id)
  const lastSubmit = log.find(l => l.action === 'submit')

  async function startEdit() {
    if (st === 'approved' && !confirm('Bản đã ban hành. Sửa thì bản về Nháp và phải gửi ban giám hiệu duyệt lại. Tiếp tục?')) return
    setEditing(true); setMsg(null)
    // Tuần học theo lịch năm học của trường; giữ tuần nghỉ trường tự đánh dấu
    const c = await orgCalendar(plan!.org_id, plan!.school_year)
    if (!c) return
    const ownR = plan!.rest_weeks.filter(r => r.own && r.week <= c.weeks_hk1 + c.weeks_hk2 && !c.rest_weeks.some(x => x.week === r.week))
    const rests = [...c.rest_weeks, ...ownR].sort((a, b) => a.week - b.week)
    if (c.weeks_hk1 === plan!.weeks_hk1 && c.weeks_hk2 === plan!.weeks_hk2 && JSON.stringify(rests) === JSON.stringify(plan!.rest_weeks)) return
    const np = { ...plan!, ...c, rest_weeks: rests }; setPlan(np); change(relayout(sorted, np))
  }
  async function cancelEdit() { if (dirty) await load(); setEditing(false); setMsg(null) }
  async function saveEdit() {
    if (dirty) {
      setBusy(true)
      const r = await saveOrgPlan(plan!.id, { name: plan!.name, note: plan!.note, weeks_hk1: plan!.weeks_hk1, weeks_hk2: plan!.weeks_hk2, periods_per_week: plan!.periods_per_week, rest_weeks: plan!.rest_weeks }, items)
      setBusy(false)
      if (r.error) return setMsg([r.error, true])
      await load(); setMsg([st === 'approved' ? 'Đã lưu. Bản về Nháp, gửi duyệt lại để ban hành.' : 'Đã lưu bản nháp.', false])
    }
    setEditing(false)
  }
  function refill() {
    const per = new Map(items.map(i => [i.slot + '|' + i.topic_id, i.periods]))
    change(layout(autoOrder(topics, fr.tracks).map(x => ({ track_code: x.track_code, slot: x.slot, topic_id: x.topic.id,
      periods: per.get(x.slot + '|' + x.topic.id) ?? Math.max(1, x.topic.periods || 1) })), plan!))
  }
  async function act(fn: 'ppct_org_submit' | 'ppct_org_review' | 'ppct_org_delete', args: Record<string, unknown>, ok: string) {
    setBusy(true)
    const e = await orgRpc(fn, args)
    setBusy(false)
    if (e) return setMsg([e, true])
    if (fn === 'ppct_org_delete') return onBack()
    setRej(false); await load(); setMsg([ok, false])
  }
  function drop(to: number) {
    if (drag == null || drag === to) return setDrag(null)
    const list = [...sorted]; const [x] = list.splice(drag, 1); list.splice(to, 0, x)
    setDrag(null); change(relayout(list))
  }
  function moveSel(keys: Set<string>, to: number | 'up' | 'down') {
    const isK = (x: PlanItem) => keys.has(x.slot + '|' + x.topic_id)
    const pick = sorted.filter(isK), rest = sorted.filter(x => !isK(x))
    let at: number
    if (to === 'up') { const first = sorted.findIndex(isK); if (first <= 0) return; at = Math.max(0, rest.indexOf(sorted.slice(0, first).filter(x => !isK(x)).pop()!)) }
    else if (to === 'down') { const lastK = sorted.length - 1 - [...sorted].reverse().findIndex(isK); const nx = sorted.slice(lastK + 1).find(x => !isK(x)); if (!nx) return; at = rest.indexOf(nx) + 1 }
    else { at = rest.findIndex(x => x.week_from >= to); if (at < 0) at = rest.length }
    change(relayout([...rest.slice(0, at), ...pick, ...rest.slice(at)]))
  }
  function addRest() {
    if (!rw.week || restOf.has(rw.week)) return
    setRests([...plan!.rest_weeks, { week: rw.week, label: rw.label.trim() || 'Nghỉ', own: true }]); setRw({ week: 0, label: '' })
  }

  return <div className="pp pp-detail">
    <div className="pp-head">
      <button type="button" className="pdicon pp-back" onClick={onBack} title="Quay lại" aria-label="Quay lại"><BackIco /></button>
      <div className="pp-hname">
        <div className="pp-title"><h2>Khối {plan.grade}{admin ? ' · ' + schoolName : ''}</h2>
          <span className="pp-pill info">Từ {pkg?.name ?? 'gói'}</span>
          <span className={'pp-pill ' + ORG_STATUS[st][1]}>{ORG_STATUS[st][0]}</span>
          {items.length > 0 && (valid ? <span className="pp-pill ok">✓ Hợp lệ</span> : <span className="pp-pill bad">Chưa hợp lệ</span>)}</div>
        <div className="sub pp-hsub">{plan.name} · Năm học {plan.school_year} · {dirty ? <span className="pp-unsaved">Có thay đổi chưa lưu</span>
          : st === 'pending' && lastSubmit ? `${lastSubmit.by_name || 'Trường'} gửi duyệt lúc ${fmtAt(lastSubmit.at)}`
          : st === 'approved' ? `Ban hành lúc ${fmtAt(plan.approved_at)}` : `Lưu lúc ${fmtAt(plan.updated_at)}`}</div>
      </div>
      <span className="pp-sp" />
      <div className="pp-actions">
        {edit ? <>
          <button type="button" disabled={busy} onClick={refill}>Rải lại tự động</button>
          <span className="pp-vsep" />
          <button type="button" disabled={busy} onClick={cancelEdit}>Huỷ</button>
          <button type="button" className="primary" disabled={busy} onClick={saveEdit}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
        </> : <>
          {approver && st === 'pending' && <>
            <button type="button" disabled={busy} onClick={() => setRej(true)}>Trả lại</button>
            <button type="button" className="primary" disabled={busy || !valid} title={valid ? undefined : 'Bản chưa hợp lệ'}
              onClick={() => act('ppct_org_review', { p_plan: plan.id, p_ok: true, p_note: '' }, `Đã duyệt và ban hành. ${teachers} giáo viên nhận thông báo.`)}>Duyệt &amp; ban hành</button></>}
          {mayEdit && (st === 'draft' || st === 'rejected') && <button type="button" className="primary" disabled={busy || !valid}
            title={valid ? undefined : 'Bản chưa hợp lệ, xem mục Kiểm tra'}
            onClick={() => act('ppct_org_submit', { p_plan: plan.id, p_note: '' }, 'Đã gửi ban giám hiệu duyệt.')}>Gửi duyệt</button>}
          {mayEdit && <button type="button" className="pp-ic" disabled={busy} onClick={startEdit} title="Chỉnh sửa" aria-label="Chỉnh sửa">
            <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13 7l4 4" /></svg></button>}
          {mayEdit && st !== 'approved' && <button type="button" className="pp-ic bad" disabled={busy} title="Xoá bản này" aria-label="Xoá bản này"
            onClick={() => confirm(`Xoá phân phối khối ${plan.grade}? Có thể tạo lại từ gói.`) && act('ppct_org_delete', { p_plan: plan.id }, '')}>
            <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /></svg></button>}
        </>}
      </div>
    </div>
    {msg && <p className={'msg' + (msg[1] ? ' err' : ' ok')}>{msg[0]}</p>}
    {st === 'pending' && !approver && <p className="msg">Bản đang chờ ban giám hiệu duyệt nên chỉ xem được. Duyệt thì giáo viên nhận thông báo; trả lại thì sửa và gửi lại.</p>}
    {st === 'rejected' && !edit && log[0]?.action === 'reject' && <p className="msg err">Ban giám hiệu trả lại: {log[0].note}</p>}
    {edit ? <div className="pp-mform">
      <label className="w2"><span>Tên bản phân phối *</span><input value={plan.name} maxLength={120} onChange={e => { setPlan({ ...plan, name: e.target.value }); setDirty(true) }} /></label>
      <label><span>Số tiết/tuần *</span><select value={plan.periods_per_week} onChange={e => { const np = { ...plan, periods_per_week: Number(e.target.value) }; setPlan(np); change(relayout(sorted, np)) }}>
        {[...new Set([1, 2, 3, 4, 5, 6, plan.periods_per_week])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{n}</option>)}</select></label>
      <label><span>Tuần học</span><input readOnly className="ro" value={`${W} tuần · nghỉ ${plan.rest_weeks.length} tuần`} /><small>Theo lịch năm học của trường</small></label>
      <label className="w4"><span>Ghi chú (ban giám hiệu xem khi duyệt)</span><textarea rows={2} value={plan.note} placeholder="VD: Tuần 3 trường tổ chức Hội thao" onChange={e => { setPlan({ ...plan, note: e.target.value }); setDirty(true) }} /></label>
    </div>
    : <div className="pp-strip pp-strip5">
      <div><span>Tuần học</span><b>{W}</b><i> · nghỉ {plan.rest_weeks.length}</i></div>
      <div><span>Chủ đề/ Dự án</span><b>{items.length}</b></div>
      <div><span>Tổng tiết</span><b>{total}</b><i> · {plan.periods_per_week} tiết/tuần</i></div>
      <div><span>Chủ đề của gói đã xếp</span><b>{checks[0][2]}</b><i> · {checks[0][0] ? 'đủ' : 'chưa đủ'}</i></div>
      <div><span>Giáo viên nhận thông báo</span><b>{teachers}</b><i> · dạy khối {plan.grade}</i></div>
    </div>}

    <div className="pp-body" style={{ marginTop: 12 }}>
      <div className="pp-main">
        <div className="pp-vbar">
          {([['list', '☰ Danh sách'], ['cal', '▦ Lịch']] as ['list' | 'cal', string][]).map(([k, l]) =>
            <button type="button" key={k} className={'pp-v' + (view === k ? ' on' : '')} onClick={() => setView(k)}>{l}</button>)}
          {view === 'list' && <input className="pp-search sm" placeholder="Tìm chủ đề..." value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm chủ đề" />}
          <span className="pp-sp" />
          {usedTracks.map(t => <span key={t.code} className="pp-lg"><i style={{ background: TRACK_COLOR[t.code] }} />{t.name}</span>)}
        </div>
        {!items.length && <p className="sub pp-empty">Bản chưa có chủ đề nào.{mayEdit && ' Bấm ✎ rồi "Rải lại tự động" để xếp chủ đề của gói vào tuần.'}</p>}
        {items.length > 0 && view === 'list' && <ListView plan={P} items={sorted} restOf={restOf} ownRest={own} title={title} q={q.trim().toLowerCase()} edit={edit} tracks={fr.tracks}
          drag={drag} setDrag={setDrag} drop={drop} topicById={topicById}
          setPeriods={(k, n) => change(relayout(sorted.map((x, j) => j === k ? { ...x, periods: n } : x)))} />}
        {items.length > 0 && view === 'cal' && <CalView plan={P} items={sorted} restOf={restOf} title={title} tracks={usedTracks} edit={edit} onMove={moveSel} />}
      </div>
      <aside className="pp-side">
        <section className="panel"><h4>Kiểm tra trước khi {approver && st === 'pending' ? 'duyệt' : 'gửi duyệt'}</h4>
          {checks.map(([ok, l, v]) => <div key={l} className={'pp-chkrow' + (ok ? ' ok' : ' bad')}><span>{ok ? '✓' : '✗'} {l}</span><b>{v}</b></div>)}
          {chk.extra > 0 && <p className="sub">{chk.extra} chủ đề không còn trong gói. Bấm ✎ rồi "Rải lại tự động" để cập nhật theo gói.</p>}
        </section>
        <section className="panel"><h4>Phân bổ theo loại</h4>
          <div className="pp-mix">{usedTracks.map(t => <i key={t.code} style={{ background: TRACK_COLOR[t.code], flex: items.filter(i => i.track_code === t.code).reduce((a, i) => a + i.periods, 0) }} />)}</div>
          {usedTracks.map(t => { const l = items.filter(i => i.track_code === t.code)
            return <div key={t.code} className="pp-chkrow"><span>{t.name}</span><b>{l.length} chủ đề · {l.reduce((a, i) => a + i.periods, 0)} tiết</b></div> })}
        </section>
        {edit && <section className="panel"><h4>Tuần nghỉ của trường</h4>
          {plan.rest_weeks.filter(r => r.own).map(r => <div key={r.week} className="pp-chkrow"><span>Tuần {r.week} · {r.label}</span>
            <button type="button" className="linkbtn" onClick={() => setRests(plan.rest_weeks.filter(x => x.week !== r.week))}>Bỏ</button></div>)}
          <div className="pp-restadd">
            <select value={rw.week} onChange={e => setRw({ ...rw, week: +e.target.value })} aria-label="Tuần nghỉ">
              <option value={0}>Tuần…</option>
              {Array.from({ length: W }, (_, k) => k + 1).filter(w => !restOf.has(w)).map(w => <option key={w} value={w}>Tuần {w}</option>)}</select>
            <input value={rw.label} placeholder="Lý do, VD Hội thao" onChange={e => setRw({ ...rw, label: e.target.value })} />
            <button type="button" disabled={!rw.week} onClick={addRest}>⛔ Đánh dấu</button>
          </div>
          <p className="sub">Tuần nghỉ chung (thi, Tết) lấy từ lịch năm học. Đánh dấu thêm tuần nghỉ thì các chủ đề sau tự lùi.</p>
        </section>}
        {edit && <section className="panel"><h4>Cách sửa</h4><ul className="pp-help">
          <li>Danh sách: kéo ⋮⋮ để đổi thứ tự chủ đề, các tuần tự xếp lại.</li>
          <li>Lịch: bấm chọn ô, kéo sang tuần khác.</li>
          <li>Đổi số tiết ở cột Số tiết, đổi số tiết/tuần ở trên.</li>
          <li>"Rải lại tự động" xếp lại toàn bộ theo gói.</li>
        </ul></section>}
        {!edit && <section className="panel"><h4>Ghi chú của trường</h4><p className="sub">{plan.note || 'Chưa có ghi chú'}</p></section>}
        <section className="panel"><h4>Lịch sử duyệt</h4>
          {!log.length ? <p className="sub">Chưa có.</p> : <div className="pp-log">{log.map(l => <div key={l.id}>
            <span className={'pp-pill ' + LOG_NAME[l.action][1]} style={{ marginLeft: 0 }}>{LOG_NAME[l.action][0]}</span> {l.by_name || '—'}{l.by_kdi ? ' (KDI)' : ''} · {fmtAt(l.at)}
            {l.note && <div className="sub">{l.note}</div>}</div>)}</div>}
        </section>
      </aside>
    </div>
    {rej && <RejectForm plan={plan} busy={busy} onCancel={() => setRej(false)} onOk={note => act('ppct_org_review', { p_plan: plan.id, p_ok: false, p_note: note }, 'Đã trả lại để sửa.')} />}
  </div>
}
