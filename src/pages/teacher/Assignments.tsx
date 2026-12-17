import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { type TProps, NoTeacher, KIND_LABEL, useMyClassesQ, dueLabel, fmtDM, fmtDateTime, handoff, Tabs, type MyClass } from './common'
import { type Rubric, RubricField, RubricView, rubricProblem } from './rubric'
import { ColFilter, DataTable, type Col } from '../../components/DataTable'
import { HeadAction, HeadTabs, PageFrame } from '../../components/PageFrame'
import { ElView, HeadSave } from '../../components/ElView'
import { ActionBar } from '../../components/ActionBar'
import { StatusSwitch, type StatusStep } from '../../components/StatusSwitch'
import { useBackClose } from '../../lib/history'
import { GradeBoard } from './GradeBoard'
import { SheetCard } from '../student/StemTopics'
import { fmtScore, removeWorkFiles, type WorkFile } from '../../lib/workFiles'
import '../../styles/ppct.css'

type Overview = {
  id: string; class_id: string; class_name: string; topic_id: string | null; title: string; kind: string; subject: string | null
  instructions: string | null; max_score: number; group_mode: boolean; due_at: string | null; status: string; topic_item_id: string | null
  target_count: number; submitted_count: number; graded_count: number; late_count: number; returned_count: number; source: { topic: string | null; questions?: number | null } | null; exam_id: string | null; opens_at: string | null
}
type Topic = { id: string; class_id: string; title: string }
type Form = {
  class_id: string; topic_id: string; title: string; kind: string; subject: string; group_mode: boolean
  due_at: string; max_score: string; instructions: string; rubric: Rubric | null
}
type TabKey = 'all' | 'open' | 'grading' | 'overdue' | 'draft'
type Sub = 'new' | 'edit' | 'grade' | 'groups'

const toLocalInput = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16)
}
const defaultDue = () => { const d = new Date(Date.now() + 7 * 86400000); d.setHours(23, 59, 0, 0); return toLocalInput(d.toISOString()) }
const waiting = (r: Overview) => r.submitted_count - r.graded_count
const ST: Record<string, [string, string, string]> = { open: ['Đang mở', 'good', 'ok'], draft: ['Nháp', 'warn', 'warn'], closed: ['Đã đóng', 'inactive', 'off'] }
const IN_TAB: Record<TabKey, (r: Overview) => boolean> = {
  all: () => true, open: r => r.status === 'open', grading: r => waiting(r) > 0, draft: r => r.status === 'draft',
  overdue: r => r.status === 'open' && !!r.due_at && new Date(r.due_at).getTime() < Date.now(),
}

// Bài tập của giáo viên theo giao diện chuẩn (17/12): danh sách → bấm dòng xem bài (tình hình nộp, nút Chấm bài) → ✎ sửa ở trang riêng
export function TeacherAssignments({ teacherId, orgId }: TProps) {
  const [classes, clsReady] = useMyClassesQ(teacherId)
  const [rows, setRows] = useState<Overview[] | null>(null)
  const [topics, setTopics] = useState<Topic[]>([])
  const [groups, setGroups] = useState<Record<string, number>>({})
  const [tab, setTab] = useState<TabKey>('all')
  const [cls, setCls] = useState<string[]>([])
  const [kind, setKind] = useState<string[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [sub, setSub] = useState<Sub | null>(null)
  const [groupCls, setGroupCls] = useState('')
  const [err, setErr] = useState('')
  useBackClose(!!open, () => setOpen(null))
  useBackClose(!!sub, () => setSub(null))

  async function load() {
    if (!teacherId || !clsReady) return
    const ids = classes.map(c => c.id)
    const [a, t, g] = await Promise.all([
      supabase.from('assignment_overview').select('*').eq('teacher_id', teacherId).order('due_at', { ascending: true, nullsFirst: false }),
      ids.length ? supabase.from('class_topics').select('id, class_id, title').in('class_id', ids).order('starts_on') : Promise.resolve({ data: [] }),
      ids.length ? supabase.from('student_groups').select('class_id').in('class_id', ids) : Promise.resolve({ data: [] }),
    ])
    if (a.error) setErr('Chưa tải được danh sách. Hãy tải lại trang.')
    setRows((a.data as Overview[]) ?? []); setTopics((t.data as Topic[]) ?? [])
    const gm: Record<string, number> = {}; ((g.data as { class_id: string }[]) ?? []).forEach(x => { gm[x.class_id] = (gm[x.class_id] ?? 0) + 1 }); setGroups(gm)
  }
  useEffect(() => { if (!sub) load() }, [teacherId, clsReady, sub])   // eslint-disable-line react-hooks/exhaustive-deps -- đóng màn con (chấm, sửa, chia nhóm, kể cả bằng nút Back) thì tải lại số liệu

  if (!teacherId) return <PageFrame><NoTeacher /></PageFrame>
  if (!rows) return <PageFrame><p className="sub">Đang tải…</p></PageFrame>
  const cur = rows.find(r => r.id === open)
  const toGroups = (c: string) => { setGroupCls(c); setSub('groups') }

  if (sub === 'groups') return <PageFrame><GroupForm classes={classes} start={groupCls} orgId={orgId} onClose={() => setSub(null)} onDone={() => setSub(null)} /></PageFrame>
  if (sub === 'new' || (sub === 'edit' && cur)) return <PageFrame><AssignForm key={cur?.id ?? 'new'} r={sub === 'edit' ? cur : undefined} classes={classes} topics={topics} groups={groups} teacherId={teacherId} orgId={orgId}
    firstClass={cls.length === 1 ? classes.find(c => c.name === cls[0])?.id : undefined} onClose={() => setSub(null)}
    onDone={noGroup => { if (noGroup) toGroups(noGroup); else setSub(null) }} /></PageFrame>
  if (sub === 'grade' && cur) return <PageFrame><GradeBoard key={cur.id} id={cur.id} back={cur.title} onBack={() => setSub(null)} /></PageFrame>
  if (cur) return <PageFrame><Detail r={cur} noGroups={cur.group_mode && !groups[cur.class_id]} onBack={() => setOpen(null)} onEdit={() => setSub('edit')} onGrade={() => setSub('grade')}
    onGroups={classes.some(c => c.id === cur.class_id) ? () => toGroups(cur.class_id) : undefined} onChanged={load} onDeleted={() => { setOpen(null); load() }} /></PageFrame>

  const n = (t: TabKey) => rows.filter(IN_TAB[t]).length
  const inTab = rows.filter(IN_TAB[tab])
  const opts = (f: (r: Overview) => string, keep: string[]): [string, number][] => { const m = new Map<string, number>(keep.map(k => [k, 0])); inTab.forEach(r => m.set(f(r), (m.get(f(r)) ?? 0) + 1)); return [...m].sort((x, y) => x[0].localeCompare(y[0], 'vi', { numeric: true })) }
  const kindOf = (r: Overview) => KIND_LABEL[r.kind] ?? r.kind
  const clsOpts = opts(r => r.class_name, cls), kindOpts = opts(kindOf, kind)
  const shown = inTab.filter(r => (!cls.length || cls.includes(r.class_name)) && (!kind.length || kind.includes(kindOf(r))))
  const cols: Col<Overview>[] = [
    { key: 'title', label: 'Bài', fixed: true, text: r => r.title, cell: r => <b>{r.title}</b> },
    { key: 'cls', label: 'Lớp', text: r => r.class_name, cell: r => r.class_name },
    { key: 'topic', label: 'Chủ đề', text: r => topicOf(r) || '—', cell: r => topicOf(r) || '—' },
    { key: 'kind', label: 'Loại bài', text: kindOf, cell: r => kindOf(r) + (r.group_mode ? ' · nhóm' : '') },
    { key: 'due', label: 'Hạn nộp', text: r => dueText(r), cell: r => <span className={'due ' + (r.status === 'open' ? dueLabel(r.due_at).tone : '')} title={r.due_at ? fmtDateTime(r.due_at) : undefined}>{dueText(r)}</span> },
    { key: 'sub', label: 'Đã nộp', num: true, cell: r => r.status === 'draft' ? '—' : `${r.submitted_count}/${r.target_count}` },
    { key: 'wait', label: 'Chờ chấm', num: true, text: r => waiting(r) ? 'Còn bài chờ chấm' : 'Không', cell: r => waiting(r) ? <b>{waiting(r)}</b> : '—' },
    { key: 'late', label: 'Nộp trễ', num: true, text: r => r.late_count ? 'Có nộp trễ' : 'Không', cell: r => r.late_count || '—' },
    { key: 'st', label: 'Trạng thái', text: r => ST[r.status][0], cell: r => <span className={'pill ' + ST[r.status][1]}>{ST[r.status][0]}</span> },
  ]
  function topicOf(r: Overview) { return r.source?.topic ?? topics.find(t => t.id === r.topic_id)?.title ?? '' }

  const tabs: [TabKey, string, number][] = [['all', 'Tất cả', rows.length], ['open', 'Đang mở', n('open')], ['grading', 'Chờ chấm', n('grading')], ['overdue', 'Quá hạn', n('overdue')]]
  if (n('draft') || tab === 'draft') tabs.push(['draft', 'Nháp', n('draft')])
  return <PageFrame>
    <HeadTabs><Tabs<TabKey> value={tab} onChange={setTab} items={tabs} /></HeadTabs>
    {classes.length > 0 && <HeadAction><button type="button" onClick={() => toGroups(classes[0].id)}>Chia nhóm</button>
      <button type="button" className="primary ttadd" onClick={() => setSub('new')}>+ Tạo bài</button></HeadAction>}
    {err && <p className="msg" role="alert">{err}</p>}
    <DataTable fit tidy id="teacher-assignments" rows={shown} rowKey={r => r.id} cols={cols} noun="bài tập" onRow={r => setOpen(r.id)}
      left={<>{(clsOpts.length > 1 || cls.length > 0) && <ColFilter pin fewNoSearch label="Lớp" options={clsOpts} value={cls} onChange={setCls} />}
        {(kindOpts.length > 1 || kind.length > 0) && <ColFilter pin fewNoSearch label="Loại bài" options={kindOpts} value={kind} onChange={setKind} />}</>}
      empty={!classes.length && !rows.length ? 'Bạn chưa được phân công lớp nào nên chưa thể giao bài.' : !rows.length ? 'Chưa giao bài nào. Bấm + Tạo bài, hoặc giao phiếu học tập, bài kiểm tra ở Học liệu › chủ đề.'
        : inTab.length ? 'Không có bài nào khớp bộ lọc.' : 'Không có bài nào trong mục này.'} />
  </PageFrame>
}

/** Gọn trong bảng: "Quá hạn 3 ngày" / "Hôm nay 23:59" / "23/12" */
const dueText = (r: Overview) => !r.due_at ? 'Không hạn' : r.status !== 'open' || !dueLabel(r.due_at).tone ? fmtDM(new Date(r.due_at))
  : dueLabel(r.due_at).text.split(' · ')[0].replace(/^Hạn (.)/, (_, c: string) => c.toUpperCase())

/** Xem một bài đã giao: hướng dẫn, phiếu, tiêu chí bên trái; thông tin và tình hình nộp bên phải */
function Detail({ r, noGroups, onBack, onEdit, onGrade, onGroups, onChanged, onDeleted }: { r: Overview; noGroups: boolean
  onBack: () => void; onEdit: () => void; onGrade: () => void; onGroups?: () => void; onChanged: () => void; onDeleted: () => void }) {
  const [more, setMore] = useState<{ rubric: Rubric | null; duration_min: number | null; max_attempts: number | null } | null>(null)
  const rubric = more?.rubric
  const [err, setErr] = useState('')
  // Tiêu chí, cách làm trên máy (234) không có trong view assignment_overview
  useEffect(() => { let off = false; supabase.from('assignments').select('rubric, duration_min, max_attempts').eq('id', r.id).maybeSingle().then(({ data }) => { if (!off) setMore(data as typeof more) }); return () => { off = true } }, [r.id])
  const setStatus = async (status: string) => {
    const { data, error } = await supabase.from('assignments').update({ status }).eq('id', r.id).select('id')
    if (error || !data?.length) return 'Không đổi được trạng thái bài.'
    onChanged()
  }
  async function remove() {
    if (!confirm(`Xoá bài “${r.title}”?${r.submitted_count + r.returned_count ? `\n${r.submitted_count + r.returned_count} bài nộp cũng sẽ bị xoá.` : ''}`)) return
    // Gỡ ảnh / tệp đã nộp trước: xoá bài rồi thì không còn quyền mở thư mục đó
    const { data: fs } = await supabase.from('submissions').select('files').eq('assignment_id', r.id)
    await removeWorkFiles(((fs ?? []) as { files: WorkFile[] | null }[]).flatMap(x => (x.files ?? []).map(f => f.path)))
    const { data, error } = await supabase.from('assignments').delete().eq('id', r.id).select('id')
    if (error || !data?.length) return setErr('Không xoá được bài này.')
    onDeleted()
  }
  const step: StatusStep = r.status === 'open' ? { label: 'Đóng bài', tone: 'stop', confirm: 'Đóng bài? Học sinh không nộp và không sửa bài được nữa.', run: () => setStatus('closed') }
    : { label: r.status === 'draft' ? 'Giao bài' : 'Mở lại', run: () => setStatus('open') }
  const w = waiting(r), any = r.submitted_count + r.returned_count > 0
  return <ElView back="Bài tập" onBack={onBack} title={`${r.title} · ${r.class_name}`}
    actions={<>{any && <button type="button" className={w ? 'primary' : ''} onClick={onGrade}>{w ? `Chấm bài (${w})` : 'Xem bài nộp'}</button>}
      <StatusSwitch now={ST[r.status][0]} tone={ST[r.status][2]} steps={[step]} onError={setErr} />
      <ActionBar items={[{ key: 'edit', label: 'Sửa', icon: 'pencil', onClick: onEdit }, { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: remove }]} /></>}>
    {err && <p className="msg" role="alert">{err}</p>}
    {noGroups && <p className="warnline">{r.class_name} chưa chia nhóm nên học sinh chưa nộp được bài này. {onGroups && <button type="button" className="linkbtn" onClick={onGroups}>Chia nhóm</button>}</p>}
    <div className="pdsub pdgrid">
      <div className="pdmain">
        <div className="panel pdcard"><h4>Hướng dẫn</h4>{r.instructions ? <div className="wktext">{r.instructions}</div> : <small className="sub">—</small>}</div>
        {r.source && !r.exam_id && <div className="panel pdcard"><SheetCard s={r.source as never} id={r.topic_item_id!} /></div>}
        {rubric && <div className="panel pdcard"><RubricView rubric={rubric} /></div>}
      </div>
      <div className="pdside">
        {r.status !== 'draft' && <div className="panel pdcard"><h4>Tình hình nộp</h4>
          <dl className="pddl sm"><dt>Đã nộp</dt><dd><b>{r.submitted_count}/{r.target_count}</b>{r.group_mode && ' nhóm'}</dd>
            <dt>Chờ chấm</dt><dd>{w || '—'}</dd><dt>Đã chấm</dt><dd>{r.graded_count || '—'}</dd>
            <dt>Nộp trễ</dt><dd>{r.late_count || '—'}</dd><dt>Trả lại làm lại</dt><dd>{r.returned_count || '—'}</dd></dl></div>}
        <div className="panel pdcard"><h4>Thông tin chung</h4>
          <dl className="pddl sm"><dt>Lớp</dt><dd>{r.class_name}</dd><dt>Loại bài</dt><dd>{KIND_LABEL[r.kind] ?? r.kind}</dd>
            {r.source?.topic && <><dt>Chủ đề</dt><dd>{r.source.topic}</dd></>}{r.subject && <><dt>Môn</dt><dd>{r.subject}</dd></>}
            {r.opens_at && new Date(r.opens_at).getTime() > Date.now() && <><dt>Mở lúc</dt><dd>{fmtDateTime(r.opens_at)}</dd></>}
            <dt>{r.exam_id ? 'Hạn làm' : 'Hạn nộp'}</dt><dd>{r.due_at ? fmtDateTime(r.due_at) : 'Không hạn'}{r.status === 'open' && dueLabel(r.due_at).tone === 'bad' && <span className="due bad"> · {dueText(r).toLowerCase()}</span>}</dd>
            {r.exam_id ? <><dt>Cách làm</dt><dd>{['Làm trên máy', r.source?.questions && `${r.source.questions} câu`].filter(Boolean).join(' · ')}</dd>
              {more && <><dt>Thời gian làm</dt><dd>{more.duration_min ? `${more.duration_min} phút` : 'Không giới hạn'}</dd><dt>Số lần làm</dt><dd>{more.max_attempts || 'Không giới hạn'}</dd></>}</>
              : <><dt>Hình thức nộp</dt><dd>{r.group_mode ? 'Theo nhóm' : 'Cá nhân'}</dd></>}<dt>Thang điểm</dt><dd>{fmtScore(r.max_score)}</dd></dl></div>
      </div>
    </div>
  </ElView>
}

/** Tạo / sửa bài: đã có bài nộp thì khoá Lớp, Hình thức nộp; đã chấm thì khoá Thang điểm, Tiêu chí (đổi là lệch điểm đã chấm) */
function AssignForm({ r, classes, topics, groups, teacherId, orgId, firstClass, onClose, onDone }: { r?: Overview; classes: MyClass[]; topics: Topic[]; groups: Record<string, number>; teacherId: string; orgId: string | null
  firstClass?: string; onClose: () => void; onDone: (classNeedsGroups?: string) => void }) {
  const c0 = firstClass ?? classes[0]?.id ?? ''
  const [f, setF] = useState<Form>(() => r ? {
    class_id: r.class_id, topic_id: r.topic_id ?? '', title: r.title, kind: r.kind, subject: r.subject ?? '', group_mode: r.group_mode,
    due_at: toLocalInput(r.due_at), max_score: String(r.max_score), instructions: r.instructions ?? '', rubric: null,
  } : { class_id: c0, topic_id: '', title: '', kind: 'worksheet', subject: classes.find(c => c.id === c0)?.subjects[0] ?? '', group_mode: false, due_at: defaultDue(), max_score: '10', instructions: '', rubric: null })
  const [ready, setReady] = useState(!r)   // sửa: chờ đọc tiêu chí, nếu không lưu sớm sẽ xoá mất tiêu chí
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const status = useRef(r?.status ?? 'open')
  useEffect(() => { if (r) supabase.from('assignments').select('rubric').eq('id', r.id).maybeSingle().then(({ data, error }) => {
    if (error || !data) return setErr('Chưa tải được bài. Quay lại rồi mở lại.')
    setF(x => ({ ...x, rubric: (data as { rubric: Rubric | null }).rubric })); setReady(true) }) }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  const set = (p: Partial<Form>) => { setF(x => ({ ...x, ...p })); setErr('') }
  const hasWork = !!r && r.submitted_count + r.returned_count > 0, graded = !!r && r.graded_count > 0
  const lockCls = hasWork || !!r?.source, whyWork = 'Đã có học sinh nộp bài nên không đổi được'
  const clsList = classes.some(c => c.id === f.class_id) || !r ? classes : [...classes, { id: r.class_id, name: r.class_name, grade: 0, subjects: [] }]
  const tps = topics.filter(t => t.class_id === f.class_id)

  async function save() {
    if (busy || !ready || !orgId) return
    const max = Number(f.max_score.replace(',', '.')), due = f.due_at ? new Date(f.due_at) : null
    if (!f.title.trim()) return setErr('Nhập tên bài.')
    if (!f.class_id) return setErr('Chọn lớp.')
    if (!(max > 0 && max <= 100)) return setErr('Thang điểm phải lớn hơn 0 và không quá 100.')
    if (status.current === 'open' && due && due.getTime() < Date.now() && f.due_at !== toLocalInput(r?.due_at ?? null)) return setErr('Hạn nộp phải sau thời điểm hiện tại.')
    const p = f.rubric && rubricProblem(f.rubric); if (p) return setErr(p)
    const body = {
      class_id: f.class_id, topic_id: f.topic_id || null, title: f.title.trim(), kind: f.kind, subject: f.subject.trim() || null, group_mode: f.group_mode,
      due_at: due ? due.toISOString() : null, max_score: max, instructions: f.instructions.trim() || null, status: status.current,
      rubric: f.rubric ? { title: f.rubric.title.trim() || 'Tiêu chí', criteria: f.rubric.criteria.map(c => ({ ...c, name: c.name.trim(), points: Number(c.points) })) } : null,
    }
    setBusy(true)
    const q = r ? supabase.from('assignments').update(body).eq('id', r.id) : supabase.from('assignments').insert({ ...body, org_id: orgId, teacher_id: teacherId })
    const { data, error } = await q.select('id'); setBusy(false)
    if (error || !data?.length) return setErr('Không lưu được. Chỉ giáo viên được phân công lớp này giao và sửa được bài.')
    onDone(f.group_mode && !groups[f.class_id] ? f.class_id : undefined)
  }
  return <ElView back={r ? r.title : 'Bài tập'} onBack={onClose} title={r ? 'Sửa bài' : 'Tạo bài'}
    actions={<>{!r && <button type="button" disabled={busy} title="Học sinh chưa thấy bài này" onClick={() => { status.current = 'draft'; save() }}>Lưu nháp</button>}
      <HeadSave onCancel={onClose} label={r ? 'Lưu' : 'Giao bài'} onSave={() => { status.current = r?.status ?? 'open'; save() }} /></>}>
    <section className="panel">
      {err && <p className="msg" role="alert">{err}</p>}
      <div className="formgrid g3 asform">
        <label className="field s2"><span>Tên bài *</span><input maxLength={200} value={f.title} onChange={e => set({ title: e.target.value })} /></label>
        <label className="field"><span>Loại bài</span><select value={f.kind} disabled={!!r?.source} onChange={e => set({ kind: e.target.value, ...(e.target.value === 'product' && !hasWork ? { group_mode: true } : {}) })}>
          {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="field"><span>Lớp *</span><select value={f.class_id} disabled={lockCls} title={hasWork ? whyWork : r?.source ? 'Bài lấy từ học liệu giao riêng cho từng lớp; giao lớp khác ở Học liệu' : undefined} onChange={e => set({ class_id: e.target.value, topic_id: '' })}>
          {clsList.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="field"><span>{r?.exam_id ? 'Hạn làm' : 'Hạn nộp'}</span><input type="datetime-local" value={f.due_at} onChange={e => set({ due_at: e.target.value })} /></label>
        <label className="field"><span>Thang điểm</span><input inputMode="decimal" value={f.max_score} disabled={graded} title={graded ? 'Đã có bài chấm điểm nên không đổi được' : undefined} onChange={e => set({ max_score: e.target.value })} /></label>
        {!r?.exam_id && <div className="field"><span>Hình thức nộp</span><span className="segmented" role="group" aria-label="Hình thức nộp" title={hasWork ? whyWork : undefined}>{([[false, 'Cá nhân'], [true, 'Theo nhóm']] as const).map(([v, l]) =>
          <button key={l} type="button" disabled={hasWork} className={f.group_mode === v ? 'on' : ''} aria-pressed={f.group_mode === v} onClick={() => set({ group_mode: v })}>{l}</button>)}</span>
          {f.group_mode && !groups[f.class_id] && <small className="sub">Lớp chưa chia nhóm. Lưu xong sẽ mở phần Chia nhóm.</small>}</div>}
        <label className="field"><span>Môn</span><input value={f.subject} onChange={e => set({ subject: e.target.value })} list="as-subjects" /></label>
        <datalist id="as-subjects">{[...new Set(classes.flatMap(c => c.subjects))].map(s => <option key={s} value={s} />)}</datalist>
        {!r?.source && (tps.length > 0 || f.topic_id) && <label className="field"><span>Chủ đề</span><select value={f.topic_id} onChange={e => set({ topic_id: e.target.value })}>
          <option value="">Không gắn chủ đề</option>{tps.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select></label>}
        <label className="field wide"><span>Hướng dẫn</span><textarea rows={4} value={f.instructions} onChange={e => set({ instructions: e.target.value })} /></label>
        {!ready ? <p className="sub wide">Đang tải…</p> : graded ? f.rubric && <div className="wide"><RubricView rubric={f.rubric} /></div> : !r?.exam_id && <RubricField value={f.rubric} onChange={rb => set({ rubric: rb })} orgId={orgId} />}
      </div>
    </section>
  </ElView>
}

type Grp = { id: string; name: string; student_group_members: { students: { full_name: string } | null }[] }
/** Chia lớp thành n nhóm theo thứ tự mã học sinh (thay nhóm cũ của lớp) */
function GroupForm({ classes, start, orgId, onClose, onDone }: { classes: MyClass[]; start: string; orgId: string | null; onClose: () => void; onDone: () => void }) {
  const [cls, setCls] = useState(start), [n, setN] = useState('4')
  const [now, setNow] = useState<Grp[] | null>(null)
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { let off = false; setNow(null); supabase.from('student_groups').select('id, name, student_group_members(students(full_name))').eq('class_id', cls)
    .then(({ data }) => { if (!off) setNow(((data ?? []) as unknown as Grp[]).sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }))) }); return () => { off = true } }, [cls])
  async function save() {
    const k = Number(n)
    if (busy || !orgId || !now) return
    if (!Number.isInteger(k) || k < 2 || k > 12) return setErr('Số nhóm từ 2 đến 12.')
    setErr('')
    const { data: st } = await supabase.from('students').select('id, status').eq('class_id', cls).order('student_code')
    const studying = ((st ?? []) as { id: string; status: string | null }[]).filter(s => (s.status ?? 'studying') === 'studying')
    if (!studying.length) return setErr('Lớp chưa có học sinh.')
    if (studying.length < k) return setErr(`Lớp có ${studying.length} học sinh, không chia được ${k} nhóm.`)
    // Chia lại xoá nhóm cũ, kéo theo bài đã nộp của nhóm: hỏi trước, gỡ luôn tệp
    const { data: old } = await supabase.from('submissions').select('files, student_groups!inner(class_id)').eq('student_groups.class_id', cls)
    if (old?.length ? !confirm(`Lớp đang có ${old.length} bài nộp theo nhóm. Chia lại nhóm sẽ xoá các bài đó và điểm đã chấm. Tiếp tục?`) : now.length > 0 && !confirm('Thay các nhóm hiện có bằng nhóm mới?')) return
    setBusy(true)
    await removeWorkFiles(((old ?? []) as unknown as { files: WorkFile[] | null }[]).flatMap(x => (x.files ?? []).map(f => f.path)))
    const d = await supabase.from('student_groups').delete().eq('class_id', cls)
    const { data: gs, error } = d.error ? { data: null, error: d.error } : await supabase.from('student_groups').insert(Array.from({ length: k }, (_, i) => ({ org_id: orgId, class_id: cls, name: `Nhóm ${i + 1}` }))).select('id, name')
    if (error || !gs) { setBusy(false); return setErr('Không chia được nhóm. Chỉ giáo viên được phân công lớp này chia được.') }
    const ordered = [...gs].sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }))
    const r2 = await supabase.from('student_group_members').insert(studying.map((s, i) => ({ org_id: orgId, group_id: ordered[i % k].id, student_id: s.id })))
    setBusy(false)
    if (r2.error) return setErr('Đã tạo nhóm nhưng chưa xếp được học sinh. Bấm Chia nhóm lần nữa.')
    onDone()
  }
  return <ElView back="Bài tập" onBack={onClose} title="Chia nhóm" actions={<HeadSave onCancel={onClose} onSave={save} label={now?.length ? 'Chia lại nhóm' : 'Chia nhóm'} />}>
    <section className="panel">
      {err && <p className="msg" role="alert">{err}</p>}
      <div className="formgrid g3">
        <label className="field"><span>Lớp</span><select value={cls} onChange={e => { setCls(e.target.value); setErr('') }}>{classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="field"><span>Số nhóm</span><input type="number" min={2} max={12} value={n} onChange={e => { setN(e.target.value); setErr('') }} /></label>
      </div>
    </section>
    {now && now.length > 0 ? <div className="asgroups">{now.map(g => <div key={g.id} className="panel pdcard"><h4>{g.name} · {g.student_group_members.length} học sinh</h4>
      <ul>{g.student_group_members.map((m, i) => <li key={i}>{m.students?.full_name}</li>)}</ul></div>)}</div>
      : <p className="sub">{now ? 'Lớp chưa chia nhóm. Học sinh được xếp lần lượt vào các nhóm theo mã học sinh.' : 'Đang tải…'}</p>}
  </ElView>
}

type GRow = { id: string; title: string; class_name: string; kind: string; group_mode: boolean; due_at: string | null; status: string; target_count: number
  submitted_count: number; graded_count: number; late_count: number; returned_count: number; source: { topic: string | null } | null }
const waitOf = (r: GRow) => r.submitted_count - r.graded_count
const ST_LABEL: Record<string, string> = { open: 'Đang mở', closed: 'Đã đóng' }

// Chấm bài (231, chốt 17/12): mỗi dòng một bài của một lớp, bài còn chờ chấm lên đầu; bấm dòng mở màn chấm (GradeBoard)
export function TeacherGrading({ teacherId }: TProps) {
  const [rows, setRows] = useState<GRow[] | null>(null)
  const [open, setOpen] = useState<string | null>(() => handoff.take('grading.assignment'))
  const [only, setOnly] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!teacherId || open) return
    supabase.from('assignment_overview').select('id, title, class_name, kind, group_mode, due_at, status, target_count, submitted_count, graded_count, late_count, returned_count, source')
      .eq('teacher_id', teacherId).neq('status', 'draft').order('due_at', { ascending: false, nullsFirst: false })
      .then(({ data, error }) => { if (error) setErr('Chưa tải được danh sách. Hãy tải lại trang.'); setRows(((data ?? []) as GRow[]).sort((a, b) => Number(waitOf(b) > 0) - Number(waitOf(a) > 0))) })
  }, [teacherId, open])
  useBackClose(!!open, () => setOpen(null))
  if (!teacherId) return <NoTeacher />
  if (open) return <GradeBoard key={open} id={open} back="Chấm bài" onBack={() => setOpen(null)} />
  if (err) return <p className="msg" role="alert">{err}</p>
  if (!rows) return <p className="sub">Đang tải…</p>
  const wait = rows.filter(r => waitOf(r) > 0)
  const cols: Col<GRow>[] = [
    { key: 'title', label: 'Bài', fixed: true, text: r => r.title, cell: r => r.title },
    { key: 'cls', label: 'Lớp', text: r => r.class_name, cell: r => r.class_name },
    { key: 'wait', label: 'Chờ chấm', num: true, text: r => waitOf(r) ? 'Còn bài chờ chấm' : 'Đã chấm hết', cell: r => waitOf(r) ? <b>{waitOf(r)}</b> : '—' },
    { key: 'sub', label: 'Đã nộp', num: true, cell: r => `${r.submitted_count}/${r.target_count}` },
    { key: 'topic', label: 'Chủ đề', text: r => r.source?.topic ?? '—', cell: r => r.source?.topic ?? '—' },
    { key: 'kind', label: 'Loại', text: r => KIND_LABEL[r.kind], cell: r => KIND_LABEL[r.kind] + (r.group_mode ? ' · nhóm' : '') },
    { key: 'late', label: 'Nộp trễ', num: true, text: r => r.late_count ? 'Có nộp trễ' : 'Không', cell: r => r.late_count || '—' },
    { key: 'due', label: 'Hạn nộp', text: r => r.due_at ? dueLabel(r.due_at).text : 'Không hạn', cell: r => r.due_at ? fmtDateTime(r.due_at) : '—' },
    { key: 'st', label: 'Trạng thái', text: r => ST_LABEL[r.status], cell: r => <span className={'pill ' + (r.status === 'open' ? 'good' : '')}>{ST_LABEL[r.status]}</span> },
  ]
  return <DataTable fit tidy id="teacher-grading" rows={only ? wait : rows} rowKey={r => r.id} cols={cols} noun="bài" onRow={r => setOpen(r.id)} empty={only ? 'Không còn bài nào chờ chấm.' : 'Chưa giao bài nào. Giao phiếu học tập ở Học liệu › chủ đề, hoặc tạo bài ở màn Bài tập.'}
    left={(only || wait.length > 0) && <button type="button" className={'pp-late' + (only ? ' on' : '')} aria-pressed={only} onClick={() => setOnly(v => !v)}>Còn bài chờ chấm ({wait.length})</button>} />
}
