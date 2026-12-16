import { NameLink, useRowSel } from '../../components/TableSel'
import { HeadAction } from '../../components/PageFrame'
import { DetailHead } from '../../components/DetailHead'
import { ActionBar, type Act } from '../../components/ActionBar'
import { LessonList, type LessonRow } from './LessonList'
// Giáo án & bài giảng cho Trường (duyệt, theo dõi, mẫu giáo án), Sở / Phòng (giáo án đã ban hành của trường trực thuộc, mẫu dùng chung)
// và KDI (mẫu giáo án dùng chung toàn hệ thống)
import { Suspense, lazy, useEffect, useState } from 'react'
import { DataTable, type Col } from '../../components/DataTable'
import { supabase, fetchAll } from '../../lib/supabase'
import { useAllMode, useOrgName } from '../../components/OrgScope'
import { Tabs } from '../teacher/common'
import { useOrgFilter } from '../../components/OrgFilters'
import { Tiles } from '../department/charts'
import { downloadXlsx } from '../../lib/sheet'
import {
  type LPlan, type LStatus, type NormItem, LSTATUS, LStatusPill, fmtD, errText, PLAN_COLS, useTemplates, useAttachables, totalMinutes,
  PlanDocument, printPlan, TemplatesManager, PLAN_MODE,
} from './common'
import { normPlan, LectureView, PlanOverlay } from './Studio'
import { ACT, type ActKind } from '../teacher/activity'
import { asLesson, lessonStats } from '../../lib/lessonBlocks'
const ActivityDesk = lazy(() => import('../teacher/Activities').then(m => ({ default: m.ActivityDesk })))

type P = { orgId: string | null; go?: (page: string) => void }
const NOUN = PLAN_MODE ? 'giáo án' : 'bài giảng'

function useRights(orgId: string | null) {
  const [r, setR] = useState({ isSchool: false, canWrite: false, ready: false })
  useEffect(() => {
    if (!orgId) return
    supabase.from('organizations').select('type').eq('id', orgId).maybeSingle().then(async ({ data }) => {
      const t = (data as { type: string } | null)?.type ?? null
      if (t !== 'school') return setR({ isSchool: false, canWrite: true, ready: true })
      const [a, p, q] = await Promise.all([supabase.rpc('is_admin'), supabase.rpc('has_perm', { p_module: 'library', p_action: 'edit' }), supabase.rpc('is_platform_admin')])
      setR({ isSchool: true, canWrite: !!a.data || !!p.data || !!q.data, ready: true })
    })
  }, [orgId])
  return r
}

// Xem trước một giáo án (dùng ở các màn quản lý)
export function PlanPreview({ plan, orgId, onClose, extra, acts = [], sub }: { plan: LPlan; orgId: string | null; onClose: () => void; extra?: React.ReactNode; acts?: Act[]; sub?: React.ReactNode }) {
  const templates = useTemplates()
  const att = useAttachables(orgId)
  const [items, setItems] = useState<NormItem[]>([])
  const [overlay, setOverlay] = useState<{ plan: LPlan; kind: 'show' | 'player' } | null>(null)
  const blocks = lessonStats(asLesson(plan.lesson)).blocks
  useEffect(() => {
    if (plan.norm_id) supabase.from('material_norm_items').select('*').eq('norm_id', plan.norm_id).order('seq').then(({ data }) => setItems((data as NormItem[]) ?? []))
  }, [plan.norm_id])
  return (
    <>
      {/* Đầu trang chuẩn (191): ← tiêu đề · trạng thái, thanh nút cùng hàng (Duyệt / Trả lại của trường, xem như học sinh, trình chiếu) */}
      <DetailHead back="Danh sách" onBack={onClose} title={plan.title}
        extra={<><LStatusPill s={plan.status} />{plan.version_no > 0 && <small className="sub"> v{plan.version_no}</small>}</>}
        sub={sub ?? [plan.teachers?.full_name, plan.subject, plan.grades && `Khối ${plan.grades}`].filter(Boolean).join(' · ')}
        actions={<>{extra}<ActionBar items={[...acts,
          !PLAN_MODE && blocks > 0 && { key: 'player', label: 'Xem như học sinh', onClick: () => setOverlay({ plan, kind: 'player' }) },
          !PLAN_MODE && blocks > 0 && { key: 'show', label: 'Trình chiếu', onClick: () => setOverlay({ plan, kind: 'show' }) },
          PLAN_MODE && { key: 'print', label: 'In / lưu PDF', onClick: () => printPlan(plan.title) }]} /></>} />
      <PlanOverlay o={overlay} onClose={() => setOverlay(null)} />
      {PLAN_MODE ? <>{plan.review_note && <p className="sub"><b>Ý kiến duyệt gần nhất:</b> {plan.review_note}</p>}
        <div className="panel"><PlanDocument plan={plan} tpl={templates.find(t => t.id === plan.template_id)} acts={att.acts} libs={att.libs} rubs={att.rubs}
        norm={att.norms.find(n => n.id === plan.norm_id) ?? null} items={items} teacher={plan.teachers?.full_name} /></div></>
        : <LectureView plan={plan} teacher={plan.teachers?.full_name} />}
    </>
  )
}


// ===== Trường =====
export function SchoolLessons({ orgId, go }: P) {
  const rights = useRights(orgId)
  const [tab, setTab] = useState<'plans' | 'tpl' | 'acts'>('plans')
  // Quản trị hệ thống: giáo án của tất cả trường (mẫu giáo án ở tab riêng)
  if (useAllMode()) return <SchoolPlans orgId={orgId} />
  // Bài giảng (191): hai tab ở hàng tab của khung (App: SchoolLessonList, SchoolActsTab)
  if (!PLAN_MODE) return <SchoolLessonList orgId={orgId} />
  return (
    <>
      <Tabs value={tab} onChange={setTab} items={[['plans', 'Giáo án của giáo viên'], ['tpl', 'Mẫu giáo án'], ['acts', 'Kho hoạt động']]} />
      {tab === 'plans' ? <SchoolPlans orgId={orgId} go={go} /> : tab === 'acts' ? rights.ready && <SchoolActivities orgId={orgId} canWrite={rights.canWrite} />
        : rights.ready && <TemplatesManager orgId={orgId} canWrite={rights.canWrite} isSchool />}
    </>
  )
}
export function SchoolActsTab({ orgId }: P) {
  const rights = useRights(orgId)
  return rights.ready ? <SchoolActivities orgId={orgId} canWrite={rights.canWrite} /> : null
}
/** Mở một bài giảng giáo viên (lesson_plans) từ bảng: nạp đủ cột rồi hiện trang xem */
function useOpenPlan() {
  const [open, setOpen] = useState<LPlan | null>(null)
  const pick = async (r: LessonRow) => {
    const { data } = await supabase.from('lesson_plans').select(PLAN_COLS).eq('id', r.id).maybeSingle()
    if (data) setOpen(normPlan(data as LPlan))
  }
  return [open, pick, setOpen] as const
}
// Trường: bài giảng giáo viên theo chủ đề; bài chờ duyệt: Duyệt / Trả lại ở đầu trang xem bài
export function SchoolLessonList({ orgId }: P) {
  const [open, pick, setOpen] = useOpenPlan()
  const [k, setK] = useState(0)
  const [msg, setMsg] = useState('')
  async function decide(p: LPlan, d: 'approve' | 'reject') {
    const note = prompt(d === 'approve' ? 'Ý kiến khi duyệt (không bắt buộc):' : 'Lý do trả lại / góp ý cho giáo viên:', '')
    if (note === null) return
    if (d === 'reject' && !note.trim()) return setMsg('Nhập góp ý khi trả lại bài giảng.')
    const { error } = await supabase.rpc('approval_decide_ref', { p_table: 'lesson_plans', p_ref: p.id, p_decision: d, p_note: note.trim() || null })
    if (error) return setMsg(errText(error.message))
    setMsg(''); setOpen(null); setK(x => x + 1)
  }
  if (open) return <>{msg && <p className="msg">{msg}</p>}
    <PlanPreview plan={open} orgId={orgId} onClose={() => setOpen(null)} acts={open.status === 'pending' ? [
      { key: 'ok', label: 'Duyệt', kind: 'primary', onClick: () => decide(open, 'approve') },
      { key: 'no', label: 'Trả lại', kind: 'danger', onClick: () => decide(open, 'reject') }] : []} /></>
  return <LessonList scope="school" orgId={orgId} reload={k} onOpen={pick} />
}

function SchoolPlans({ orgId, go }: P) {
  const templates = useTemplates()
  const [rows, setRows] = useState<LPlan[]>([])
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<LPlan | null>(null)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [reviewRequired, setReviewRequired] = useState<boolean | null>(null)
  const every = useAllMode(), orgName = useOrgName()
  const ofl = useOrgFilter()
  async function load() {
    const base = supabase.from('lesson_plans').select(PLAN_COLS)
    const { data, error } = await (every ? base : base.eq('org_id', orgId ?? '')).order('updated_at', { ascending: false })
    if (error) setMsg([errText(error.message), true])
    // Bản nháp sửa bài đã ban hành (076): chỉ hiện khi đang gửi duyệt / đã có kết quả duyệt, ghi rõ là bản nháp
    setRows(((data as LPlan[]) ?? []).filter(p => !p.draft_of || !['draft', 'editing'].includes(p.status))
      .map(p => normPlan(p.draft_of ? { ...p, title: p.title + ' (bản nháp sửa)' } : p)))
  }
  useEffect(() => { load() }, [orgId])
  useEffect(() => { if (orgId && !every) supabase.rpc('lesson_review_required', { p_org: orgId }).then(({ data }) => setReviewRequired(!!data)) }, [orgId])

  const plans = rows.filter(r => !r.is_template && ofl.fit(r.org_id))
  // Trạng thái, giáo viên: lọc bằng "Lọc theo cột"
  const shown = plans.filter(p => (!q || p.title.toLowerCase().includes(q.toLowerCase())))
  const n = (ss: LStatus[]) => plans.filter(p => ss.includes(p.status)).length

  async function decide(p: LPlan, d: 'approve' | 'reject') {
    const note = prompt(d === 'approve' ? 'Ý kiến khi duyệt (không bắt buộc):' : 'Lý do trả lại / góp ý cho giáo viên:', '')
    if (note === null) return
    if (d === 'reject' && !note.trim()) return setMsg(['Nhập góp ý khi trả lại bài giảng.', true])
    const { error } = await supabase.rpc('approval_decide_ref', { p_table: 'lesson_plans', p_ref: p.id, p_decision: d, p_note: note.trim() || null })
    if (error) return setMsg([errText(error.message), true])
    setMsg([d === 'approve' ? `Đã duyệt “${p.title}”. Giáo viên có thể ban hành.` : `Đã trả lại “${p.title}” cho giáo viên.`, false]); setOpen(null); load()
  }
  function exportX() {
    downloadXlsx(PLAN_MODE ? 'Giao-an' : 'Bai-giang', [
      { key: 't', label: PLAN_MODE ? 'Giáo án' : 'Bài giảng', width: 36 }, { key: 'gv', label: 'Giáo viên', width: 22 }, { key: 'm', label: 'Môn' }, { key: 'k', label: 'Khối' },
      { key: 'tpl', label: 'Mẫu', width: 24 }, { key: 'b', label: 'Số bước' }, { key: 'ph', label: 'Phút' }, { key: 'tt', label: 'Trạng thái' },
      { key: 'v', label: 'Phiên bản' }, { key: 'u', label: 'Cập nhật' },
    ], shown.map(p => [p.title, p.teachers?.full_name ?? '', p.subject ?? '', p.grades ?? '', templates.find(t => t.id === p.template_id)?.name ?? '',
      p.steps.length, totalMinutes(p.steps), LSTATUS[p.status]?.[0] ?? p.status, p.version_no, fmtD(p.updated_at)]))
  }

  const psel = useRowSel(shown)
  if (open) return <PlanPreview plan={open} orgId={orgId} onClose={() => setOpen(null)} extra={open.status === 'pending' && <>
    <button className="primary" onClick={() => decide(open, 'approve')}>Duyệt</button> <button className="danger" onClick={() => decide(open, 'reject')}>Trả lại</button></>} />
  return (
    <>
      <Tiles items={[
        { label: PLAN_MODE ? 'Giáo án' : 'Bài giảng', value: plans.length, sub: `${new Set(plans.map(p => p.teacher_id)).size} giáo viên soạn` },
        { label: 'Chờ duyệt', value: n(['pending']), tone: n(['pending']) ? 'warn' : undefined },
        { label: 'Đang soạn', value: n(['draft', 'editing']) },
        { label: 'Đã ban hành', value: n(['published']), sub: `${rows.filter(r => r.is_template).length} bài mẫu của trường` },
        { label: 'Bị trả lại', value: n(['rejected']) },
      ]} />
      <p className="sub">{reviewRequired === null ? '' : reviewRequired
        ? `Trường đang bật quy trình duyệt ${NOUN}: giáo viên gửi duyệt, tổ trưởng / BGH duyệt rồi giáo viên mới ban hành.`
        : `Trường chưa bật quy trình duyệt ${NOUN}: giáo viên tự ban hành. Bật trong Quy trình phê duyệt (loại “Giáo án”) nếu cần duyệt.`}
        {go && <> <button className="linkbtn" onClick={() => go('Quy trình phê duyệt')}>Quy trình phê duyệt</button></>}</p>
      {msg && <p className={msg[1] ? 'msg' : 'sub'}><b>{msg[0]}</b></p>}
      <DataTable id={PLAN_MODE ? 'school-plans' : 'school-lessons'} rows={shown} rowKey={p => p.id} empty={<small className="sub">Không có {NOUN} nào.</small>}
        head={{ th: <span className="sronly">Chọn</span>, td: p => <input type="checkbox" checked={psel.is(p)} onChange={() => psel.toggle(p)} aria-label={'Chọn ' + p.title} /> }}
        cols={[
          { key: 'title', label: PLAN_MODE ? 'Giáo án' : 'Bài giảng', fixed: true, values: p => [p.title], text: p => [p.title, p.subject, p.grades].join(' '),
            cell: p => <><NameLink onClick={() => setOpen(p)}>{p.title}</NameLink><br /><small className="sub">{[p.subject, p.grades && `Khối ${p.grades}`, p.periods && `${p.periods} tiết`].filter(Boolean).join(' · ')}</small></> },
          { key: 'subj', label: 'Môn', off: true, text: p => p.subject ?? '', cell: p => p.subject ?? '—' },
          { key: 'teacher', label: 'Giáo viên', text: p => p.teachers?.full_name ?? '', cell: p => <>{p.teachers?.full_name ?? '—'}{every && <><br /><small className="sub">{orgName(p.org_id)}</small></>}</> },
          ...(PLAN_MODE ? [{ key: 'tpl', label: 'Mẫu', text: (p: typeof shown[number]) => templates.find(t => t.id === p.template_id)?.name ?? 'Không theo mẫu', cell: (p: typeof shown[number]) => <small>{templates.find(t => t.id === p.template_id)?.name ?? 'Không theo mẫu'}</small> }] : []),
          { key: 'body', label: PLAN_MODE ? 'Tiến trình' : 'Nội dung', cell: p => <small>{PLAN_MODE ? `${p.steps.length} bước · ${totalMinutes(p.steps)} phút · ${p.slides.length} slide`
            : `${lessonStats(asLesson(p.lesson)).blocks} khối · ${p.slides.length} slide`}</small> },
          { key: 'st', label: 'Trạng thái', text: p => LSTATUS[p.status]?.[0] ?? p.status, cell: p => <><LStatusPill s={p.status} />{p.version_no > 0 && <small> v{p.version_no}</small>}</> },
          { key: 'upd', label: 'Cập nhật', cell: p => <small>{fmtD(p.updated_at)}</small> },
        ] as Col<typeof shown[number]>[]}
        left={<>
          <input placeholder={`Tìm ${NOUN}…`} value={q} onChange={e => setQ(e.target.value)} aria-label={`Tìm ${NOUN}`} />
          {ofl.node(rows.map(r => r.org_id))}
        </>}
        right={<>
          <button type="button" onClick={exportX} disabled={!shown.length}>Xuất Excel</button>
          <button type="button" className="primary ttadd" disabled={psel.cur?.status !== 'pending'} title={psel.cur ? undefined : 'Tick một dòng để duyệt'} onClick={() => psel.cur && decide(psel.cur, 'approve')}>Duyệt</button>
          <button type="button" className="danger" disabled={psel.cur?.status !== 'pending'} onClick={() => psel.cur && decide(psel.cur, 'reject')}>Trả lại</button>
        </>} />
    </>
  )
}

// ===== Sở / Phòng =====
export function DeptLessons({ orgId }: P) {
  const rights = useRights(orgId)
  const [tab, setTab] = useState<'plans' | 'tpl'>('plans')
  const [open, pick, setOpen] = useOpenPlan()
  // Sở / Phòng (191): chỉ xem bài giảng đã ban hành của trường trực thuộc, theo chủ đề
  if (!PLAN_MODE) return open ? <PlanPreview plan={open} orgId={orgId} onClose={() => setOpen(null)} /> : <LessonList scope="dept" orgId={orgId} onOpen={pick} />
  return (
    <>
      <Tabs value={tab} onChange={setTab} items={[['plans', 'Giáo án đã ban hành'], ['tpl', 'Mẫu giáo án dùng chung']]} />
      {tab === 'plans' ? <PublishedPlans orgId={orgId} /> : rights.ready && <TemplatesManager orgId={orgId} canWrite={rights.canWrite} isSchool={false} />}
    </>
  )
}

function PublishedPlans({ orgId }: P) {
  const templates = useTemplates()
  const [rows, setRows] = useState<LPlan[]>([])
  const [orgs, setOrgs] = useState<Map<string, string>>(new Map())
  const [school, setSchool] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<LPlan | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    supabase.from('lesson_plans').select(PLAN_COLS).eq('status', 'published').neq('org_id', orgId ?? '').order('published_at', { ascending: false, nullsFirst: false }).limit(1000)
      .then(({ data, error }) => { if (error) setErr(errText(error.message)); setRows(((data as LPlan[]) ?? []).map(normPlan)) })
    fetchAll(() => supabase.from('organizations').select('id, name').eq('type', 'school').order('id')).then(({ data }) => setOrgs(new Map(((data as { id: string; name: string }[]) ?? []).map(o => [o.id, o.name]))))
  }, [orgId])
  const schools = [...new Set(rows.map(r => r.org_id))].map(id => [id, orgs.get(id) ?? '—'] as const).sort((a, b) => a[1].localeCompare(b[1]))
  const shown = rows.filter(r => (!school || r.org_id === school) && (!q || r.title.toLowerCase().includes(q.toLowerCase())))
  const byTpl = (id: string | null) => templates.find(t => t.id === id)?.name
  if (open) return <PlanPreview plan={open} orgId={orgId} onClose={() => setOpen(null)} />
  return (
    <>
      <Tiles items={[
        { label: PLAN_MODE ? 'Giáo án đã ban hành' : 'Bài giảng đã ban hành', value: rows.length },
        { label: `Trường có ${NOUN}`, value: schools.length },
        ...(PLAN_MODE ? [{ label: 'Theo mẫu dùng chung', value: rows.filter(r => r.template_id && byTpl(r.template_id)).length },
          { label: 'Có gắn định mức vật tư', value: rows.filter(r => r.norm_id).length }]
          : [{ label: 'Có bài giảng tương tác', value: rows.filter(r => lessonStats(asLesson(r.lesson)).blocks > 0).length }]),
      ]} />
      <p className="sub">Chỉ xem {NOUN} giáo viên các trường trực thuộc đã ban hành (bản nháp và bài chờ duyệt thuộc quyền của trường).</p>
      {err && <p className="msg">{err}</p>}
      <div className="tools" style={{ marginBottom: 12 }}>
        <input className="search" style={{ margin: 0 }} placeholder={`Tìm ${NOUN}…`} value={q} onChange={e => setQ(e.target.value)} aria-label={`Tìm ${NOUN}`} />
        <select value={school} onChange={e => setSchool(e.target.value)} aria-label="Lọc trường"><option value="">Tất cả trường</option>{schools.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      </div>
      <div className="wrap"><table>
        <thead><tr><th>{PLAN_MODE ? 'Giáo án' : 'Bài giảng'}</th><th>Trường</th><th>Giáo viên</th>{PLAN_MODE && <th>Mẫu</th>}<th>{PLAN_MODE ? 'Tiến trình' : 'Nội dung'}</th><th>Ban hành</th></tr></thead>
        <tbody>{shown.map(p => (
          <tr key={p.id}>
            <td><NameLink onClick={() => setOpen(p)}>{p.title}</NameLink><br /><small className="sub">{[p.subject, p.grades && `Khối ${p.grades}`].filter(Boolean).join(' · ')}</small></td>
            <td>{orgs.get(p.org_id) ?? '—'}</td><td>{p.teachers?.full_name ?? '—'}</td>
            {PLAN_MODE && <td><small>{byTpl(p.template_id) ?? '—'}</small></td>}
            <td><small>{PLAN_MODE ? `${p.steps.length} bước · ${totalMinutes(p.steps)} phút` : `${lessonStats(asLesson(p.lesson)).blocks} khối · ${p.slides.length} slide`}</small></td>
            <td><small>v{p.version_no} · {fmtD(p.published_at)}</small></td>
          </tr>
        ))}</tbody>
      </table></div>
      {shown.length === 0 && <p className="sub">Chưa có {NOUN} nào được ban hành.</p>}
    </>
  )
}

// ===== KDI: mẫu giáo án dùng chung =====
// Sở / Phòng › Kho hoạt động (chốt 16/12): hoạt động đã ban hành của các trường trực thuộc, chỉ xem; cột Trường để lọc
type DeptAct = { id: string; org_id: string; kind: ActKind; title: string; subject: string | null; grades: string | null; updated_at: string; teachers: { full_name: string } | null }
export function DeptActivities({ orgId }: P) {
  const [rows, setRows] = useState<DeptAct[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const orgName = useOrgName()
  useEffect(() => { fetchAll(() => supabase.from('activities').select('id, org_id, kind, title, subject, grades, updated_at, teachers(full_name)')
    .eq('status', 'published').eq('domain', 'school').neq('org_id', orgId ?? '').order('updated_at', { ascending: false }).order('id'))
    .then(({ data }) => setRows((data ?? []) as unknown as DeptAct[])) }, [orgId])
  if (open) return <Suspense fallback={<p className="sub">Đang tải…</p>}><ActivityDesk orgId={orgId} start={{ mode: 'open', id: open }} onClose={() => setOpen(null)} /></Suspense>
  const cols: Col<DeptAct>[] = [
    { key: 't', label: 'Hoạt động', fixed: true, text: a => a.title, cell: a => <b>{a.title}</b> },
    { key: 'k', label: 'Loại', text: a => ACT[a.kind]?.label ?? a.kind, cell: a => ACT[a.kind]?.label ?? a.kind },
    { key: 'g', label: 'Khối', values: a => (a.grades ?? '').split(',').filter(Boolean).map(g => 'Khối ' + g.trim()), text: a => a.grades ? 'Khối ' + a.grades : '', cell: a => a.grades ? 'Khối ' + a.grades : '—' },
    { key: 's', label: 'Môn', text: a => a.subject ?? '', cell: a => a.subject ?? '—' },
    { key: 'tc', label: 'Giáo viên', text: a => a.teachers?.full_name ?? '', cell: a => a.teachers?.full_name ?? '—' },
    { key: 'o', label: 'Trường', text: a => orgName(a.org_id) ?? '', cell: a => orgName(a.org_id) || '—' },
    { key: 'u', label: 'Cập nhật', cell: a => fmtD(a.updated_at) },
  ]
  return <DataTable fit id="dept-activities" rows={rows ?? []} rowKey={a => a.id} cols={cols} noun="hoạt động" onRow={a => setOpen(a.id)}
    empty={<span className="sub">{rows ? 'Các trường chưa ban hành hoạt động nào.' : 'Đang tải…'}</span>} />
}

export function PlatformLessonTemplates({ orgId }: P) {
  return <TemplatesManager orgId={orgId} canWrite isSchool={false} />
}

// ===== Trường: Kho hoạt động (bài mẫu của trường và hoạt động giáo viên soạn) =====
type ActRow = { id: string; kind: ActKind; title: string; subject: string | null; grades: string | null; status: string; is_template: boolean
  updated_at: string; teacher_id: string | null; teachers: { full_name: string } | null }
function SchoolActivities({ orgId, canWrite }: { orgId: string | null; canWrite: boolean }) {
  const [rows, setRows] = useState<ActRow[]>([])
  const [desk, setDesk] = useState<{ mode: 'new' } | { mode: 'open'; id: string } | null>(null)
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('')
  const [err, setErr] = useState('')
  async function load() {
    const { data, error } = await supabase.from('activities').select('id, kind, title, subject, grades, status, is_template, updated_at, teacher_id, teachers(full_name)')
      .eq('org_id', orgId ?? '').eq('domain', 'school').order('updated_at', { ascending: false })
    if (error) setErr(errText(error.message))
    setRows((data as unknown as ActRow[]) ?? [])
  }
  useEffect(() => { if (orgId) load() }, [orgId])
  if (desk) return <Suspense fallback={<p className="sub">Đang tải…</p>}><ActivityDesk orgId={orgId} start={desk} onClose={() => { setDesk(null); load() }} /></Suspense>
  const shown = rows.filter(r => (!kind || r.kind === kind) && (!q || `${r.title} ${r.subject ?? ''} ${r.teachers?.full_name ?? ''}`.toLowerCase().includes(q.toLowerCase())))
  const kinds = [...new Set(rows.map(r => r.kind))]
  return (
    <>
      <Tiles items={[
        { label: 'Hoạt động', value: rows.length, sub: `${new Set(rows.map(r => r.teacher_id).filter(Boolean)).size} giáo viên soạn` },
        { label: 'Đã ban hành', value: rows.filter(r => r.status === 'published').length },
        { label: 'Bài mẫu của trường', value: rows.filter(r => r.is_template).length },
      ]} />
      {err && <p className="msg">{err}</p>}
      <div className="tools" style={{ marginBottom: 12 }}>
        <input className="search" style={{ margin: 0 }} placeholder="Tìm hoạt động…" value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm hoạt động" />
        <select value={kind} onChange={e => setKind(e.target.value)} aria-label="Lọc loại"><option value="">Tất cả loại</option>{kinds.map(k => <option key={k} value={k}>{ACT[k]?.label ?? k}</option>)}</select>
        {canWrite && <HeadAction><button className="primary ttadd" onClick={() => setDesk({ mode: 'new' })}>+ Thêm hoạt động mẫu</button></HeadAction>}
      </div>
      <div className="wrap"><table>
        <thead><tr><th>Hoạt động</th><th>Loại</th><th>Giáo viên</th><th>Môn · khối</th><th>Trạng thái</th><th>Cập nhật</th></tr></thead>
        <tbody>{shown.map(a => (
          <tr key={a.id}>
            <td><NameLink onClick={() => setDesk({ mode: 'open', id: a.id })}>{a.title}</NameLink>{a.is_template && <> <span className="pill">Mẫu</span></>}</td>
            <td>{ACT[a.kind]?.label ?? a.kind}</td>
            <td>{a.teachers?.full_name ?? <small>Trường</small>}</td>
            <td><small>{[a.subject, a.grades && `Khối ${a.grades}`].filter(Boolean).join(' · ')}</small></td>
            <td><span className={'pill ' + (a.status === 'published' ? 'active' : '')}>{a.status === 'published' ? 'Đã ban hành' : 'Nháp'}</span></td>
            <td><small>{fmtD(a.updated_at)}</small></td>
          </tr>
        ))}</tbody>
      </table></div>
      {shown.length === 0 && <p className="sub">Chưa có hoạt động nào.</p>}
      <p className="sub tablenote">Hoạt động tương tác (trắc nghiệm, nối cặp, sắp xếp…) giáo viên thêm vào bài giảng. Bài mẫu của trường do quản trị trường soạn, giáo viên dùng lại được.</p>
    </>
  )
}
