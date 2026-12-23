import { CoverPicker, coverStyle } from '../../components/Cover'
import { HeadAction } from '../../components/PageFrame'
import { useHiddenBtn } from '../../components/PageButtons'
import { CustomInputs, customCell } from '../../components/CustomFields'
import { fieldsOf, useSettings } from '../../lib/settings'
import { MultiSelect } from '../../components/MultiSelect'
import { SchoolPicker } from '../../components/SchoolPicker'
import { useStemTracks } from '../../lib/stemTracks'
import { ViewToggle, useViewMode } from '../../components/ViewToggle'
import { Icon } from '../../components/Icon'
import { StatCards } from '../../components/StatCards'
import { lazy, Suspense } from 'react'
import { norm as normText } from '../../lib/sheet'
import { BankList } from './BankList'
import { useEffect, useRef, useState } from 'react'
import { uploadSlideImage } from '../../lib/files'
import { DataTable, type Col } from '../../components/DataTable'
import { useGradeSel, gradeTree } from '../../components/GradeTree'
import { supabase, fetchAll } from '../../lib/supabase'
import { OrgPick, useAllMode, useOrgName, useProvinceOf } from '../../components/OrgScope'
import { useMultiFilters, MultiFilters, opts, type FilterDef } from '../../components/MultiFilters'
import { Tabs } from '../teacher/common'
import type { Slide } from '../teacher/Lessons'
import { uploadLearningFile, fmtSize, MAX_FILE_MB } from '../../lib/files'
import {
  useMatTypes, KindChip, ProgChip, StatusChip, STATUS as LIB_STATUS, ItemDrawer, SlidesEditor, SCOPE, MAT_TYPE, KIND, NEW_KINDS, RIGHTS, RightsChip, ProgLine,
  fmtDate, uid, selectItems, useProgramOptions, useNormOptions, unitTree, progLabel, KIT, kitDone, type KitCard, type Item, type Unit, type Rights,
} from './common'
import { GradeChecks, SubjectPicker, gradeList } from '../../components/Pickers'
import { EMPTY_PLAN, PlanEditor, planFilled, planOf, type PlanContent } from './PlanEditor'
import { Drawer } from '../../components/Drawer'
import { ElView, HeadSave } from '../../components/ElView'
import { TrackSelect } from '../../components/TrackName'
import { EMPTY_NORM, loadUnitNorm, saveUnitNorm, UnitNormEditor, type UnitNorm } from './UnitNorm'
import { LessonEditor, asLesson, emptyLesson, lessonStats, type ILesson } from '../../lib/lessonBlocks'
import { KitImport, type KitApply } from './KitImport'
import { LessonFlow } from './ByProgram'
import { TopicPicker } from '../lessons/LessonList'

type Org = { id: string; name: string; type: string; parent_id: string | null }
type Stat = { item_id: string; schools: number; copies: number; outdated: number }
type LP = { id: string; title: string; subject: string | null; grades: string | null; program: string | null; summary: string | null; slides: Slide[]; lesson: any; teachers: { full_name: string } | null; org_id: string }
type Form = {
  id?: string; kind: Item['kind']; title: string; summary: string; subject: string; grades: string; program: string; tags: string
  scope: Item['scope']; targets: string[]; slides: Slide[]; mtype: string; url: string; units: Unit[]
  src: 'url' | 'file'; file: { path: string; file_name: string; size: number; mime: string } | null
  program_id: string; unit_id: string; topic_id?: string | null; usage_rights: Rights; usage_note: string; custom: Record<string, unknown>
  /** Quản trị hệ thống: đơn vị sở hữu của mục thêm mới */
  org?: string
  // Bài giảng: tương tác (các khối nội dung theo tiến trình) hoặc slide (slide, tệp, đường dẫn)
  lmode: LMode; ilesson: ILesson | null
  // Bài học: mục tiêu, số tiết, giáo án / bài giảng / định mức vật tư / học liệu khác đã có trong kho
  plan: PlanContent
  objectives: string; periods: string; plan_ids: string[]; lesson_ids: string[]; norm_ids: string[]; material_ids: string[]
  checked: KitCard[]
}
type Pick = { id: string; label: string }
type LMode = 'interactive' | 'slides'
const blockCount = (l: ILesson | null) => lessonStats(l).blocks
// Chọn loại bài giảng khi tạo
function LessonModePicker({ value, onChange, locked }: { value: LMode; onChange: (m: LMode) => void; locked?: boolean }) {
  const opts: [LMode, string, string][] = [
    ['interactive', 'Bài giảng tương tác', 'Các khối nội dung theo tiến trình CT1–CT4: văn bản, hình, video, mô phỏng, giáo cụ ảo, câu hỏi, game. Học sinh học trên máy.'],
    ['slides', 'Slide bài giảng', 'Slide trình chiếu soạn tại đây, hoặc tải tệp PowerPoint / PDF, hoặc dán đường dẫn Canva, Google Slides.'],
  ]
  return <div className="lmodes" role="radiogroup" aria-label="Loại bài giảng">
    {opts.map(([k, t, d]) => <label key={k} className={'panel lmode' + (value === k ? ' on' : '')}>
      <input type="radio" name="lmode" checked={value === k} disabled={locked && value !== k} onChange={() => onChange(k)} />
      <b>{t}</b><small className="sub">{d}</small></label>)}
  </div>
}
// Soạn bài giảng tương tác (dùng chung trình soạn của giáo viên)
// Nguồn sao chép: bài giảng tương tác trong kho học liệu và bài giảng tương tác đã xuất bản / mẫu của giáo viên
type SrcMeta = { title: string; summary: string | null; subject: string | null; grades: string | null; program: string | null
  tags?: string[]; program_id?: string | null; unit_id?: string | null }
type Src = { id: string; label: string; lesson: ILesson; meta: SrcMeta }
function InteractiveLesson({ value, ct, onChange, onCopy, sources, skip, title, orgId }: {
  value: ILesson | null; ct: string; onChange: (l: ILesson) => void; onCopy: (l: ILesson, meta: SrcMeta) => void; sources: Src[]; skip?: string; title?: string; orgId?: string | null
}) {
  const pool = sources.filter(x => x.id !== skip)
  function copy(id: string) {
    const src = pool.find(x => x.id === id); if (!src) return
    if (blockCount(value) > 0 && !confirm(`Thay nội dung đang soạn bằng “${src.label}”?`)) return
    onCopy(JSON.parse(JSON.stringify(src.lesson)) as ILesson, src.meta)
  }
  return <>
    <div className="bar small"><b>Bài giảng tương tác</b>
      <select value="" onChange={e => copy(e.target.value)} aria-label="Sao chép từ bài giảng tương tác có sẵn" disabled={!pool.length}>
        <option value="">{pool.length ? 'Sao chép từ bài giảng có sẵn…' : 'Chưa có bài giảng tương tác nào để sao chép'}</option>
        {pool.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}
      </select></div>
    <LessonEditor value={value} ct={ct || 'CT1'} onChange={onChange} title={title} orgId={orgId} />
  </>
}
// Chọn nhiều mục: các mục đã chọn hiện thành thẻ, thêm bằng ô chọn
function ChipPicker({ label, hint, options, value, onChange, missing, extra, lead }: {
  label: string; hint?: string; options: Pick[]; value: string[]; onChange: (v: string[]) => void; missing: string; extra?: React.ReactNode; lead?: React.ReactNode
}) {
  return (
    <div className="libpart" title={hint}>
      <span className="libpartlabel">{label}</span>
      <div className="libpartbody">
        {lead}
        <MultiSelect value={value} onChange={onChange} ariaLabel={label} placeholder={`Chọn ${label.toLowerCase()} có sẵn…`} empty={`Chưa có ${label.toLowerCase()} có sẵn`}
          options={[...options.map(o => [o.id, o.label] as [string, string]), ...value.filter(id => !options.some(o => o.id === id)).map(id => [id, missing] as [string, string])]}
          style={{ flex: '1 1 280px', minWidth: 240 }} />
        {extra}
      </div>
    </div>
  )
}
const EMPTY = (kind: Item['kind']): Form => ({
  kind, title: '', summary: '', subject: '', grades: '', program: '', tags: '', scope: 'children', targets: [],
  slides: [], mtype: 'worksheet', url: '', units: kind === 'program' ? [{ title: 'Học phần 1', periods: 2, objectives: '', lesson_ids: [] }] : [],
  src: 'file', file: null, program_id: '', unit_id: '', usage_rights: 'adapt', usage_note: '', custom: {},
  plan: EMPTY_PLAN, objectives: '', periods: '', plan_ids: [], lesson_ids: [], norm_ids: [], material_ids: [], checked: [],
  lmode: 'interactive', ilesson: null,
})
const MaterialNorms = lazy(() => import('../materialNorms').then(m => ({ default: m.MaterialNorms })))
type T = Item['kind'] | 'plan' | 'norm' | 'bank'
const isPlan = (i: Item) => i.kind === 'material' && i.content.type === 'lesson_plan'
const NOEV = { preventDefault() {} } as React.FormEvent

// Phát hành học liệu: Sở/Phòng/Tỉnh/Bộ, đơn vị cung cấp (KDI Education) hoặc trường soạn và phát hành tới đơn vị trực thuộc
/** Mở thẳng form bài học (từ "Học liệu theo chương trình"): sửa bài học có sẵn hoặc tạo bộ học liệu cho một bài của chương trình */
export type UnitStart = { editId?: string; newKind?: 'lesson'; preset?: { program_id: string; unit_id: string; title: string; periods: number | null; objectives: string | null; program: string | null; grades: string | null } }
export type LibSrc = 'own' | 'shared' | 'units'
/** `sources`: lọc Nguồn — của đơn vị / dùng chung (đơn vị khác phát hành, chỉ xem) / tất cả đơn vị (trang bọc AllOrgs, sửa thẳng).
 *  Gộp "Kho học liệu dùng chung" và "Học liệu các đơn vị" vào Danh mục học liệu; trang cha giữ `src` để đổi khung AllOrgs. */
export function LibraryManage({ orgId, only, start, onDone, onChanged, sources, src: srcProp, onSrc }: { orgId: string | null; only?: T; start?: UnitStart; onDone?: () => void; onChanged?: () => void
  sources?: boolean; src?: LibSrc; onSrc?: (s: LibSrc) => void }) {
  const hid = useHiddenBtn()
  const libFields = fieldsOf(useSettings(), 'library')
  const MAT_OPTS = useMatTypes()
  const { codes: PROGRAMS } = useStemTracks()
  const [upBusy, setUpBusy] = useState(false)   // ảnh bìa tải lên (260)
  const [items, setItems] = useState<Item[]>([])
  const [visible, setVisible] = useState<Item[]>([])
  const [stats, setStats] = useState<Map<string, Stat>>(new Map())
  const [targets, setTargets] = useState<Map<string, string[]>>(new Map())
  const [orgs, setOrgs] = useState<Org[]>([])
  const [me, setMe] = useState<Org | null>(null)
  const [loaded, setLoaded] = useState(false)
  // Quản trị hệ thống: học liệu của tất cả đơn vị trong một danh sách, sửa thẳng; thêm mới chọn đơn vị trong form
  const every = useAllMode()
  const mineOf = (owner?: string | null) => owner === orgId || !!every
  const [lessons, setLessons] = useState<LP[]>([])
  const [form, setForm] = useState<Form | null>(null)
  const [tab, setTab] = useState<T>(only ?? 'unit')
  // Lọc chọn nhiều (27/10): tỉnh, đơn vị (màn tất cả đơn vị), chương trình, môn, khối, loại, trạng thái
  const mf = useMultiFilters(), provOf = useProvinceOf(), orgName = useOrgName()
  const [q, setQ] = useState('')
  const [card, setCard] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [view, setView] = useViewMode('hoc-lieu', 'list')
  const [srcOwn, setSrcOwn] = useState<LibSrc>('own')
  const srcMode = srcProp ?? srcOwn, setSrcMode = onSrc ?? setSrcOwn
  const gsel = useGradeSel('library')
  const [msg, setMsg] = useState(''); const [info, setInfo] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const { programs, units } = useProgramOptions(orgId)
  const norms = useNormOptions(orgId)
  const [norm, setNorm] = useState<UnitNorm>(EMPTY_NORM)
  // Giáo án / bài giảng soạn ngay trong bài học (lưu thành mục kho riêng, gắn vào bài, phát hành cùng bài)
  const [normOpen, setNormOpen] = useState(false)
  // Giáo án / bài giảng / học liệu soạn ngay trong bài học
  const [sub, setSub] = useState<null | { kind: 'plan' | 'lesson' | 'material'; mtype: string; title: string; slides: Slide[]; src: 'file' | 'url'; url: string; plan: PlanContent
    lmode?: LMode; ilesson?: ILesson | null
    file: { path: string; file_name: string; size: number; mime: string } | null }>(null)
  const [subBusy, setSubBusy] = useState(false)
  // Người soạn đã tự bấm chốt / bỏ chốt trong lần sửa này (khi đó không tự bỏ chốt thẻ định mức)
  const [ckTouched, setCkTouched] = useState(false)
  // Khung "Tạo bộ học liệu" (tự soạn / tách giáo án / file mẫu): null = mặc định (mở khi bài học mới, chưa có gì)
  const [kitShow, setKitShow] = useState<boolean | null>(null)
  const started = useRef(false)
  // Bài học (bộ học liệu 5 thẻ): thêm / sửa theo luồng mới như "Tạo giáo án" ở Học liệu theo chương trình
  const [flow, setFlow] = useState<{ id?: string } | null>(null)
  // Bài giảng: tab 1 Thông tin, tab 2 Nội dung (tương tác hoặc slide)
  const [ltab, setLtab] = useState<'info' | 'content' | 'slides'>('info')

  // Đơn vị đang làm việc nạp riêng, nhanh: "Thêm bài giảng" mở form ngay, không chờ nạp cả kho học liệu và cây đơn vị
  useEffect(() => {
    if (!orgId) return
    supabase.from('organizations').select('id, name, type, parent_id').eq('id', orgId).maybeSingle()
      .then(({ data }) => { if (data) setMe(m => m ?? (data as Org)) })
  }, [orgId])
  async function load() {
    if (!orgId) { setLoaded(true); return }
    const [i, s, t, o, l] = await Promise.all([
      selectItems('updated_at'),
      supabase.rpc('library_stats'),
      supabase.from('library_targets').select('item_id, org_id'),
      fetchAll(() => supabase.from('organizations').select('id, name, type, parent_id').order('name').order('id')),
      supabase.from('lesson_plans').select('id, title, subject, grades, program, summary, slides, lesson, org_id, teachers(full_name)').or('status.eq.published,is_template.eq.true').order('updated_at', { ascending: false }).limit(200),
    ])
    if (i.error) return setErr(/schema cache|does not exist|owner_name/i.test(i.error.message) ? 'Hãy chạy migration 023_shared_library.sql trên Supabase.' : i.error.message)
    const all = (i.data as Item[]) ?? []
    setItems(every ? all : all.filter(x => x.owner_org_id === orgId)); setVisible(all)
    setStats(new Map(((s.data as Stat[]) ?? []).map(x => [x.item_id, x])))
    const tm = new Map<string, string[]>(); ((t.data as { item_id: string; org_id: string }[]) ?? []).forEach(x => tm.set(x.item_id, [...(tm.get(x.item_id) ?? []), x.org_id])); setTargets(tm)
    const os = (o.data as Org[]) ?? []; setOrgs(os); setMe(os.find(x => x.id === orgId) ?? null)
    setLessons((l.data as unknown as LP[]) ?? [])
    setLoaded(true)
  }
  useEffect(() => { load().catch(e => setErr('Không nạp được kho học liệu: ' + ((e as Error)?.message ?? e))) }, [orgId])
  useEffect(() => {
    if (!start || started.current) return
    if (start.editId) {
      // Sửa bài: chờ nạp xong kho (nơi nhận, nguồn sao chép) để không lưu thiếu đơn vị nhận.
      // Bài của đơn vị khác (mở từ danh sách toàn hệ thống) nằm ở "visible", không ở "items";
      // vẫn không thấy thì đọc thẳng theo id, không có thì báo thay vì "Đang tải…" mãi
      if (!loaded) return
      started.current = true
      const i = items.find(x => x.id === start.editId) ?? visible.find(x => x.id === start.editId)
      if (i) return edit(i)
      supabase.from('library_items').select('*, owner_name, owner_type').eq('id', start.editId).maybeSingle().then(({ data, error }) => {
        if (data) edit(data as Item)
        else setErr(error ? 'Không mở được bài giảng: ' + error.message : 'Không mở được bài giảng: không tìm thấy hoặc anh/chị không có quyền xem bài này.')
      })
      return
    }
    if (!me) return
    started.current = true
    if (start.newKind) { setLtab('info'); setMsg(''); setInfo(''); setSub(null); setForm(EMPTY(start.newKind)) }
    else if (start.preset) {
      const p = start.preset
      setMsg(''); setInfo(''); setNorm(EMPTY_NORM); setSub(null); setNormOpen(false); setCkTouched(false); setKitShow(null)
      setForm({ ...EMPTY('unit'), title: p.title, program_id: p.program_id, unit_id: p.unit_id, program: p.program ?? '', grades: p.grades ?? '',
        periods: p.periods ? String(p.periods) : '', objectives: p.objectives ?? '' })
    }
  }, [me, items, visible, loaded])
  const close = () => { setForm(null); if (start) onDone?.() }
  if (err) return start && !form ? <Drawer wide title="Không mở được" onClose={close}><p className="msg">{err}</p></Drawer> : <p className="msg">{err}</p>
  // Mở thẳng form (từ danh sách Bài giảng): khung form hiện ngay với dòng chờ, không đẩy danh sách bên dưới
  if (start && !form) return only === 'lesson' ? <p className="sub">Đang mở bài giảng…</p> : <Drawer wide title={start.editId ? 'Đang mở bài giảng…' : 'Thêm bài giảng'} onClose={close}><p className="sub">Đang tải…</p></Drawer>
  if (!me) return <p className="sub">Đang tải…</p>
  if (flow && orgId) return <LessonFlow key={flow.id ?? 'new'} orgId={orgId} openId={flow.id} onClose={() => { setFlow(null); load() }} onChanged={() => { load(); onChanged?.() }} />

  // Đơn vị cấp dưới (để chọn đơn vị nhận)
  const below: Org[] = []
  const walk = (id: string, depth: number) => orgs.filter(o => o.parent_id === id).forEach(o => { below.push({ ...o, name: '\u00a0'.repeat(depth * 3) + o.name }); walk(o.id, depth + 1) })
  // Đơn vị sở hữu mục đang soạn (Quản trị hệ thống: đơn vị của mục, hoặc đơn vị chọn khi thêm mới)
  const wOrg = (every ? (form?.id ? visible.find(x => x.id === form.id)?.owner_org_id : form?.org) : null) || orgId!
  const owner = orgs.find(o => o.id === wOrg) ?? me
  walk(owner.id, 0)
  const canPublic = owner.type === 'provider'
  const usable = (x: Item) => x.status === 'published' || mineOf(x.owner_org_id)
  const lessonPool = visible.filter(x => x.kind === 'lesson' && usable(x))
  const src = (x: { owner_name?: string | null; owner_org_id?: string; org_id?: string }) => ((x.owner_org_id ?? x.org_id) === orgId ? '' : ` · ${x.owner_name ?? ''}`)
  const pick = (list: Item[]): Pick[] => list.map(x => ({ id: x.id, label: x.title + (x.status === 'draft' ? ' (nháp)' : '') + src(x) }))
  const planPool = pick(visible.filter(x => x.kind === 'material' && x.content.type === 'lesson_plan' && usable(x)))
  const matPool = pick(visible.filter(x => x.kind === 'material' && x.content.type !== 'lesson_plan' && usable(x)))
  const iSources: Src[] = [
    ...visible.filter(x => x.kind === 'lesson' && x.content.mode === 'interactive' && usable(x))
      .map(x => ({ id: x.id, label: 'Kho: ' + x.title + src(x), lesson: asLesson(x.content.lesson),
        meta: { title: x.title, summary: x.summary, subject: x.subject, grades: x.grades, program: x.program, tags: x.tags, program_id: x.program_id, unit_id: x.unit_id } as SrcMeta }))
      .filter((x): x is Src => blockCount(x.lesson) > 0),
    ...lessons.map(l => ({ id: l.id, label: 'Giáo viên: ' + l.title + (l.teachers ? ` — ${l.teachers.full_name}` : ''), lesson: asLesson(l.lesson),
      meta: { title: l.title.replace(/^Mẫu:\s*/, ''), summary: l.summary, subject: l.subject, grades: l.grades, program: l.program } }))
      .filter((x): x is Src => blockCount(x.lesson) > 0),
  ]
  const normPool: Pick[] = norms.map(n => ({ id: n.id, label: `${n.title} v${n.version_no}${n.status !== 'published' ? ' (nháp)' : ''}${src(n)}` }))

  /** `draft`: lấy bản sửa chưa phát hành (145) nếu có, để sửa tiếp.
   *  Khai báo function (được hoist): edit() gọi từ effect mở thẳng bài lúc màn đang ở nhánh "Đang tải…" phía trên */
  function formOf(live: Item, draft = false): Form { const i: Item = draft && live.pending ? { ...live, ...live.pending, content: live.pending.content ?? live.content } : live; return {
      id: i.id, kind: i.kind, title: i.title, summary: i.summary ?? '', subject: i.subject ?? '', grades: i.grades ?? '', program: i.program ?? '',
      tags: (i.tags ?? []).join(', '), scope: i.scope, targets: (draft && live.pending?.targets) || (targets.get(i.id) ?? []), slides: i.content.slides ?? [], mtype: i.content.type ?? 'video',
      url: i.content.url ?? '', units: i.content.units ?? [],
      src: i.content.path ? 'file' : 'url',
      file: i.content.path ? { path: i.content.path, file_name: i.content.file_name ?? 'tệp', size: i.content.size ?? 0, mime: i.content.mime ?? '' } : null,
      program_id: i.program_id ?? '', unit_id: i.unit_id ?? '', topic_id: i.topic_id ?? null, usage_rights: i.usage_rights ?? 'adapt', usage_note: i.usage_note ?? '', custom: i.custom ?? {},
      plan: planOf(i.content as any), objectives: i.content.objectives ?? '', periods: i.content.periods ? String(i.content.periods) : '',
      plan_ids: i.content.plan_ids ?? [], lesson_ids: i.content.lesson_ids ?? [], norm_ids: i.content.norm_ids ?? [], material_ids: i.content.material_ids ?? [],
      checked: i.content.checked ?? [],
      lmode: i.content.mode === 'interactive' ? 'interactive' : 'slides', ilesson: asLesson(i.content.lesson),
  } }
  function edit(i: Item) {
    setMsg(''); setInfo('')
    if (i.kind === 'unit' && !start) { setOpen(null); return setFlow({ id: i.id }) }
    setLtab('info')
    setForm(formOf(i, true))
    if (i.pending && i.status === 'published') setInfo(`Đang sửa tiếp bản sửa chưa phát hành${i.pending.saved_at ? ` (lưu lúc ${new Date(i.pending.saved_at).toLocaleString('vi-VN')})` : ''}. Trường vẫn nhận bản đang phát hành.`)
    setNorm(EMPTY_NORM); setSub(null); setNormOpen(false); setCkTouched(false); setKitShow(false)
    // Vật tư của bài học: định mức gắn với bài (không hiện lại trong ô "định mức có sẵn")
    if (i.kind === 'unit' && orgId) loadUnitNorm(i.id, orgId).then(n => {
      setNorm(n)
      if (n.id) setForm(f => f && f.id === i.id ? { ...f, norm_ids: f.norm_ids.filter(x => x !== n.id) } : f)
    })
  }
  /** Bỏ bản sửa chưa phát hành (145), giữ nguyên bản đang phát hành */
  async function discardPending(i: Item) {
    if (!confirm(`Bỏ bản sửa của “${i.title}”? Bản đang phát hành giữ nguyên.`)) return
    setBusy(true)
    const { error } = await supabase.from('library_items').update({ pending: null }).eq('id', i.id)
    setBusy(false)
    if (error) return setMsg(error.message)
    setInfo(`Đã bỏ bản sửa của “${i.title}”.`); close(); load()
  }
  /** Thêm bài giảng: sao chép toàn bộ một bài giảng đã có (thông tin + nội dung) thành bài mới để chỉnh sửa */
  function copyLessonItem(id: string) {
    const i = visible.find(x => x.id === id); if (!i || !form) return
    const own = mineOf(i.owner_org_id)
    setForm({ ...formOf(i), id: undefined, title: `${i.title} (bản sao)`, scope: form.scope, targets: form.targets,
      program_id: own ? i.program_id ?? '' : '', unit_id: own ? i.unit_id ?? '' : '' })
    setMsg(''); setInfo(`Đã chép nội dung “${i.title}”. Sửa thông tin, nội dung rồi lưu thành bài giảng mới; bài gốc không đổi.`)
  }
  // Sao chép bài giảng tương tác: lấy các khối, điền các ô còn trống như sao chép slide
  function copyInteractive(ilesson: ILesson, m: SrcMeta) {
    if (!form) return
    const keepProg = !!form.program_id
    setForm({ ...form, ilesson, title: form.title || m.title, summary: form.summary || (m.summary ?? ''), subject: form.subject || (m.subject ?? ''),
      grades: form.grades || (m.grades ?? ''), program: form.program || (m.program ?? ''), tags: form.tags || (m.tags ?? []).join(', '),
      program_id: keepProg ? form.program_id : (m.program_id ?? ''), unit_id: keepProg ? form.unit_id : (m.unit_id ?? '') })
  }
  function importLesson(id: string) {
    const l = lessons.find(x => x.id === id); if (!l || !form) return
    setForm({ ...form, title: form.title || l.title.replace(/^Mẫu:\s*/, ''), subject: form.subject || (l.subject ?? ''), grades: form.grades || (l.grades ?? ''),
      program: form.program || (l.program ?? ''), summary: form.summary || (l.summary ?? ''), slides: l.slides.map(s => ({ ...s, id: uid() })) })
  }
  async function save(e: React.FormEvent, publish: boolean) {
    e.preventDefault(); if (!form || !orgId) return
    if (!form.title.trim()) { setLtab('info'); return setMsg('Nhập tên.') }
    if (form.scope === 'selected' && form.targets.length === 0) { setLtab('info'); return setMsg('Chọn ít nhất một đơn vị nhận.') }
    const isP = form.kind === 'material' && form.mtype === 'lesson_plan'
    const att = form.src === 'file' ? (form.file ? { url: '', ...form.file } : { url: '' }) : { url: form.url.trim() }
    if (isP && publish && !planFilled(form.plan) && !form.file && !form.url.trim()) return setMsg('Soạn nội dung giáo án hoặc đính kèm tệp trước khi phát hành.')
    if (!isP && form.kind === 'material' && form.src === 'file' && !form.file && publish) return setMsg('Chọn tệp học liệu để tải lên.')
    const lessonAtt = form.src === 'file' ? (form.file ? { url: '', ...form.file } : {}) : (form.url.trim() ? { url: form.url.trim() } : {})
    // Bài giảng KDI có cả Slide và Bài giảng tương tác như giáo viên (chốt 18/12); mode = 'interactive' khi đã có khối (đọc trước khi dạy / học sinh)
    const hasSlides = form.slides.some(x => x.kind !== 'title' || (x.title ?? '').trim() || (x.body ?? '').trim())
    if (form.kind === 'lesson' && publish && !blockCount(form.ilesson) && !hasSlides && !lessonAtt.url && !('path' in lessonAtt)) return setMsg('Bài giảng chưa có nội dung: soạn slide, khối tương tác hoặc đính kèm tệp.')
    if (form.kind === 'unit' && publish && kitDone(form) < KIT.length) return setMsg('Chốt đủ 5 thẻ của bộ học liệu trước khi phát hành (thẻ nào chưa chốt đang hiện “Cần kiểm tra”).')
    const content = form.kind === 'lesson'
      ? { mode: blockCount(form.ilesson) > 0 ? 'interactive' : 'slides', lesson: form.ilesson ?? {}, slides: form.slides, ...lessonAtt }
      : form.kind === 'unit'
      ? { objectives: form.objectives.trim() || null, periods: Number(form.periods) || null, plan_ids: form.plan_ids, lesson_ids: form.lesson_ids, norm_ids: form.norm_ids, material_ids: form.material_ids,
          checked: norm.dirty && !ckTouched ? form.checked.filter(k => k !== 'norms') : form.checked }
      : isP ? { type: 'lesson_plan', ...att, ...form.plan }
      : form.kind === 'material'
      ? (form.src === 'file' && form.file ? { type: form.mtype, url: '', ...form.file } : { type: form.mtype, url: form.url.trim() })
      : { units: form.units }
    const row = {
      program_id: form.program_id || null, unit_id: form.program_id && form.unit_id ? form.unit_id : null,
      ...(form.kind === 'lesson' ? { topic_id: form.topic_id ?? null } : {}),
      usage_rights: form.usage_rights, usage_note: form.usage_note.trim() || null,
      owner_org_id: wOrg, kind: form.kind, title: form.title.trim(), summary: form.summary.trim() || null, subject: form.subject.trim() || null,
      grades: form.grades.trim() || null, program: form.program || null, tags: form.tags.split(',').map(t => t.trim()).filter(Boolean),
      scope: form.scope, content,
      ...(libFields.length || Object.keys(form.custom ?? {}).length ? { custom: form.custom ?? {} } : {}),
    }
    // Mục đã phát hành (145): "Lưu bản sửa" chỉ ghi vào pending, không đổi bản trường đang nhận
    const live = form.id ? items.find(x => x.id === form.id) : undefined
    const draftOnly = !!live && live.status === 'published' && (form.kind === 'lesson' || form.kind === 'material')
    if (draftOnly && !publish) {
      const { owner_org_id: _o, kind: _k, ...rest } = row
      setBusy(true)
      const u = await supabase.from('library_items').update({ pending: { ...rest, targets: form.scope === 'selected' ? form.targets : [], saved_at: new Date().toISOString() } }).eq('id', form.id!)
      setBusy(false)
      if (u.error) return setMsg(/pending/.test(u.error.message) ? 'CSDL chưa có cột lưu bản sửa: cần chạy migration 145_library_pending_edit.sql.' : u.error.message)
      setInfo(`Đã lưu bản sửa “${row.title}”. Trường vẫn nhận bản đang phát hành cho tới khi bấm “Phát hành bản mới”.`)
      close(); return load()
    }
    if (live?.pending) Object.assign(row, { pending: null })
    setBusy(true)
    const res = form.id ? await supabase.from('library_items').update(row).eq('id', form.id).select('id').single()
      : await supabase.from('library_items').insert(row).select('id').single()
    if (res.error) { setBusy(false); return setMsg(res.error.message) }
    const id = (res.data as { id: string }).id
    await supabase.from('library_targets').delete().eq('item_id', id)
    if (form.scope === 'selected') {
      const t = await supabase.from('library_targets').insert(form.targets.map(org_id => ({ item_id: id, org_id })))
      if (t.error) { setBusy(false); return setMsg(t.error.message) }
    }
    if (form.kind === 'unit') {
      const g = gradeList(form.grades)
      const r = await saveUnitNorm(norm, { itemId: id, orgId, title: row.title, subject: row.subject, grade: g.length === 1 ? g[0] : null, publish })
      const norm_ids = [...(r.id ? [r.id] : []), ...form.norm_ids.filter(x => x !== r.id && x !== norm.id)]
      const u = await supabase.from('library_items').update({ content: { ...content, norm_ids } }).eq('id', id)
      if (r.error || u.error) { setBusy(false); setMsg('Đã lưu bài học nhưng chưa lưu được vật tư: ' + (r.error ?? u.error?.message)); setForm({ ...form, id }); return load() }
      if (publish) {
        const e = await publishParts([...form.plan_ids, ...form.lesson_ids, ...form.material_ids])
        if (e) { setBusy(false); setMsg('Chưa phát hành được thành phần của bài: ' + e); setForm({ ...form, id }); return load() }
      }
    }
    if (publish) {
      const was = items.find(x => x.id === id)
      const note = was && was.version > 0 ? prompt('Ghi chú cho bản cập nhật (trường đã dùng sẽ thấy):', '') : null
      const p = await supabase.rpc('library_publish', { p_item: id, p_note: note })
      if (p.error) { setBusy(false); setMsg(p.error.message); setForm({ ...form, id }); return load() }
      setInfo(`Đã phát hành “${row.title}” (v${p.data}).`)
    } else setInfo('Đã lưu nháp.')
    setBusy(false); close(); load()
  }
  async function pickSubFile(f: File) {
    if (!sub || !orgId) return
    setSubBusy(true); setMsg('')
    try {
      const up = await uploadLearningFile(orgId, 'hoc-lieu', f)
      setSub(cur => cur && { ...cur, file: { path: up.path, file_name: up.name, size: up.size, mime: up.mime }, title: cur.title || up.name.replace(/\.[^.]+$/, '') })
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)) }
    setSubBusy(false)
  }
  async function saveSub() {
    if (!sub || !form || !orgId) return
    const title = sub.title.trim() || `${sub.kind === 'plan' ? 'Giáo án' : sub.kind === 'lesson' ? 'Bài giảng' : MAT_TYPE[sub.mtype] ?? 'Học liệu'}: ${form.title.trim() || 'bài học'}`
    if (sub.kind === 'plan' && !planFilled(sub.plan) && !sub.file && !sub.url.trim()) return setMsg('Soạn nội dung giáo án hoặc đính kèm tệp.')
    if (sub.kind === 'lesson' && sub.lmode === 'interactive' && !blockCount(sub.ilesson ?? null)) return setMsg('Thêm ít nhất một khối nội dung cho bài giảng tương tác.')
    if (sub.kind === 'material' && !(sub.src === 'file' ? sub.file : sub.url.trim())) return setMsg(sub.src === 'file' ? 'Chọn tệp học liệu để tải lên.' : 'Nhập đường dẫn học liệu.')
    setSubBusy(true)
    const row = {
      owner_org_id: wOrg, kind: sub.kind === 'lesson' ? 'lesson' : 'material', title, subject: form.subject.trim() || null, grades: form.grades.trim() || null,
      program: form.program || null, program_id: form.program_id || null, unit_id: form.program_id && form.unit_id ? form.unit_id : null,
      usage_rights: form.usage_rights, scope: form.scope, tags: [] as string[],
      content: sub.kind === 'lesson' && sub.lmode === 'interactive' ? { mode: 'interactive', lesson: sub.ilesson ?? {} }
        : sub.kind === 'lesson' ? { mode: 'slides', slides: sub.slides, ...(sub.src === 'file' ? (sub.file ? { url: '', ...sub.file } : {}) : (sub.url.trim() ? { url: sub.url.trim() } : {})) }
        : sub.kind === 'material' ? { type: sub.mtype, ...(sub.src === 'file' && sub.file ? { url: '', ...sub.file } : { url: sub.url.trim() }) }
        : { type: 'lesson_plan', ...(sub.src === 'file' && sub.file ? { url: '', ...sub.file } : { url: sub.url.trim() }), ...sub.plan },
    }
    const r = await supabase.from('library_items').insert(row).select('*, owner_name, owner_type').single()
    if (r.error) { setSubBusy(false); return setMsg(r.error.message) }
    const it = r.data as Item
    if (form.scope === 'selected' && form.targets.length) await supabase.from('library_targets').insert(form.targets.map(org_id => ({ item_id: it.id, org_id })))
    setVisible(v => [it, ...v]); setItems(v => [it, ...v])
    const key = sub.kind === 'plan' ? 'plan_ids' : sub.kind === 'lesson' ? 'lesson_ids' : 'material_ids'
    setForm(f => f && { ...f, [key]: [...f[key], it.id] })
    setSub(null); setSubBusy(false)
  }
  // Áp dụng bản nháp đọc từ file (giáo án Word, bài giảng PowerPoint, file mẫu Excel) vào form bài học.
  // Giáo án / bài giảng / học liệu được tạo thành mục kho riêng (bản nháp) và gắn vào bài; vật tư thêm vào bảng vật tư của bài.
  const applyKit: KitApply = async (d, cards, file) => {
    if (!form || !orgId) return 'Chưa sẵn sàng.'
    const f = { ...form }
    const title = (cards.includes('info') && d.info.title) || f.title.trim() || 'bài học'
    if (cards.includes('info')) {
      if (d.info.title) f.title = d.info.title
      if (d.info.subject) f.subject = d.info.subject
      if (d.info.grades) f.grades = d.info.grades
      if (d.info.periods) f.periods = String(d.info.periods)
      if (d.info.objectives) f.objectives = d.info.objectives
      if (d.info.summary) f.summary = d.info.summary
    }
    const base = {
      owner_org_id: wOrg, subject: f.subject.trim() || null, grades: f.grades.trim() || null, program: f.program || null,
      program_id: f.program_id || null, unit_id: f.program_id && f.unit_id ? f.unit_id : null, usage_rights: f.usage_rights, scope: f.scope, tags: [] as string[],
    }
    const created: Item[] = []
    let bigFile = ''
    const insert = async (row: Record<string, unknown>) => {
      const r = await supabase.from('library_items').insert({ ...base, ...row }).select('*, owner_name, owner_type').single()
      if (r.error) throw new Error(r.error.message)
      const it = r.data as Item
      if (f.scope === 'selected' && f.targets.length) await supabase.from('library_targets').insert(f.targets.map(org_id => ({ item_id: it.id, org_id })))
      created.push(it); return it.id
    }
    try {
      if (cards.includes('content')) {
        let att = {}
        if (file && file.size <= MAX_FILE_MB * 1024 * 1024) { const up = await uploadLearningFile(orgId, 'hoc-lieu', file); att = { url: '', path: up.path, file_name: up.name, size: up.size, mime: up.mime } }
        else if (file) bigFile = file.name
        if (d.slides) {
          const slides: Slide[] = d.slides.map((x, i) => ({ id: uid(), kind: i === 0 ? 'title' : 'content', title: x.title, body: x.body }))
          f.lesson_ids = [...f.lesson_ids, await insert({ kind: 'lesson', title: `Bài giảng: ${title}`, content: { mode: 'slides', slides, ...att } })]
        } else if (d.plan) {
          const plan: PlanContent = { template_id: null, doc: d.plan.sections, periods: Number(f.periods) || d.info.periods || null,
            steps: d.plan.steps.map(x => ({ id: uid(), ...x })) }
          f.plan_ids = [...f.plan_ids, await insert({ kind: 'material', title: `Giáo án: ${title}`, content: { type: 'lesson_plan', ...att, ...plan } })]
        }
      }
      if (cards.includes('links')) for (const l of d.links)
        f.material_ids = [...f.material_ids, await insert({ kind: 'material', title: l.title, content: { type: l.type, url: l.url } })]
    } catch (e) {
      if (created.length) { setVisible(v => [...created, ...v]); setItems(v => [...created, ...v]) }
      setForm({ ...f, checked: f.checked.filter(k => !cards.includes(k)) })
      return 'Chưa áp dụng xong: ' + (e instanceof Error ? e.message : String(e)) + (created.length ? ` (đã thêm ${created.length} mục vào bài).` : '')
    }
    if (created.length) { setVisible(v => [...created, ...v]); setItems(v => [...created, ...v]) }
    if (cards.includes('norms') && d.norms.rows.length) {
      // Vật tư trùng tên trong danh mục thì gắn với danh mục (tên, đơn vị, loại theo danh mục)
      const { data } = await supabase.from('material_catalog').select('id, name, unit, kind, reusable').eq('active', true)
      const cat = (data ?? []) as { id: string; name: string; unit: string; kind: 'supply' | 'tool' | 'equipment'; reusable: boolean }[]
      const rows = [...norm.rows]
      for (const r of d.norms.rows) {
        const c = cat.find(x => normText(x.name) === normText(r.name))
        const row = c ? { catalog_id: c.id, name: c.name, unit: c.unit, kind: c.kind, reusable: c.reusable } : { catalog_id: null, name: r.name, unit: r.unit, kind: r.kind, reusable: r.reusable }
        const same = rows.findIndex(x => normText(x.name) === normText(row.name))
        if (same >= 0) rows[same] = { ...rows[same], qty: String(r.qty) }
        else rows.push({ key: uid(), ...row, qty: String(r.qty) })
      }
      setNorm({ ...norm, rows, basis: d.norms.basis ?? norm.basis, group_size: d.norms.group_size ?? norm.group_size, dirty: true })
    }
    setCkTouched(true)
    setForm({ ...f, checked: f.checked.filter(k => !cards.includes(k)) })
    setInfo(`Đã áp dụng ${cards.length} thẻ từ file. Rà lại từng thẻ rồi bấm “Chốt thẻ”; mục mới tạo đang là bản nháp, phát hành cùng bài.`
      + (bigFile ? ` Tệp gốc “${bigFile}” lớn hơn ${MAX_FILE_MB} MB nên chưa đính kèm: hãy thêm đường dẫn Drive ở thẻ 03.` : ''))
    return null
  }
  // Phát hành bài học kéo theo giáo án, bài giảng, học liệu của đơn vị đang là bản nháp
  async function publishParts(ids: string[]) {
    for (const x of visible.filter(v => ids.includes(v.id) && mineOf(v.owner_org_id) && v.status === 'draft')) {
      const p = await supabase.rpc('library_publish', { p_item: x.id, p_note: null })
      if (p.error) return `“${x.title}”: ${p.error.message}`
    }
    return null
  }
  async function publish(i: Item) {
    const note = i.version > 0 ? prompt('Ghi chú cho bản cập nhật (trường đã dùng sẽ thấy):', '') : null
    if (note === null && i.version > 0) return
    if (i.kind === 'unit' && kitDone(i.content) < KIT.length) return setMsg(`“${i.title}”: chốt đủ ${KIT.length} thẻ của bộ học liệu trước khi phát hành (đang chốt ${kitDone(i.content)}/${KIT.length}).`)
    // Bài học: ban hành luôn định mức vật tư đang soạn của bài
    if (i.kind === 'unit' && orgId) {
      const r = await saveUnitNorm(await loadUnitNorm(i.id, orgId), { itemId: i.id, orgId, title: i.title, subject: i.subject, grade: null, publish: true })
      if (r.error) return setMsg('Chưa ban hành được vật tư của bài: ' + r.error)
      const e = await publishParts([...(i.content.plan_ids ?? []), ...(i.content.lesson_ids ?? []), ...(i.content.material_ids ?? [])])
      if (e) return setMsg('Chưa phát hành được thành phần của bài: ' + e)
    }
    const { data, error } = await supabase.rpc('library_publish', { p_item: i.id, p_note: note })
    if (error) setMsg(error.message); else { setMsg(''); setInfo(`Đã phát hành “${i.title}” (v${data}).`); load() }
  }
  async function unpublish(i: Item) {
    if (!confirm(`Thu hồi “${i.title}”? Đơn vị nhận không thấy mục này nữa; bản các trường đã dùng vẫn giữ nguyên.`)) return
    const { error } = await supabase.rpc('library_unpublish', { p_item: i.id })
    if (error) setMsg(error.message); else { setInfo('Đã thu hồi.'); load() }
  }
  async function remove(i: Item) {
    if (!confirm(`Xoá “${i.title}”?`)) return
    const { error } = await supabase.from('library_items').delete().eq('id', i.id)
    if (error) setMsg(error.message); else { setInfo('Đã xoá.'); load() }
  }

  async function pickFile(f: File) {
    if (!form || !orgId) return
    setUploading(true); setMsg('')
    try {
      const up = await uploadLearningFile(orgId, 'hoc-lieu', f)
      setForm(cur => cur && { ...cur, file: { path: up.path, file_name: up.name, size: up.size, mime: up.mime }, title: cur.title || up.name.replace(/\.[^.]+$/, '') })
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)) }
    setUploading(false)
  }

  // Nguồn: của đơn vị (sửa được) · dùng chung (đơn vị khác phát hành, chỉ xem) · tất cả
  const sharedItems = sources && !every ? visible.filter(x => x.owner_org_id !== orgId && x.status === 'published') : []
  const pool = srcMode === 'shared' ? sharedItems : items
  const ofTab = pool.filter(i => tab === 'plan' ? isPlan(i) : tab === 'material' ? i.kind === 'material' && !isPlan(i) : i.kind === tab)
  const subjects = [...new Set(ofTab.map(i => i.subject).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, 'vi'))
  const fitI = (i: Item, skip?: string) => (skip === 'prov' || mf.has('prov', provOf(i.owner_org_id)?.id)) && (skip === 'org' || mf.has('org', i.owner_org_id))
    && mf.has('prog', i.program) && mf.has('subj', i.subject)
    && (tab !== 'material' || mf.has('type', i.content.type ?? 'link')) && mf.has('status', i.status)
  const provs = opts(ofTab.map(i => { const p = provOf(i.owner_org_id); return [p?.id, p?.name] }))
  const filterDefs: FilterDef[] = [
    { key: 'prov', label: 'Tỉnh', placeholder: 'Tất cả tỉnh', options: provs, hidden: !every || provs.length < 2 },
    { key: 'org', label: 'Đơn vị', placeholder: 'Tất cả đơn vị', options: opts(ofTab.filter(i => fitI(i, 'org')).map(i => [i.owner_org_id, orgName(i.owner_org_id)])), hidden: !every },
    { key: 'prog', label: 'Chương trình giáo dục', placeholder: 'Tất cả chương trình', options: opts(ofTab.map(i => [i.program, i.program])), hidden: true },
    { key: 'subj', label: 'Môn', placeholder: 'Tất cả môn', options: subjects.map(x => [x, x] as [string, string]), hidden: true },
    { key: 'type', label: 'Loại học liệu', placeholder: 'Tất cả loại', options: MAT_OPTS as [string, string][], hidden: tab !== 'material' },
    { key: 'status', label: 'Trạng thái', placeholder: 'Tất cả trạng thái', options: [['published', 'Đã phát hành'], ['draft', 'Nháp'], ['archived', 'Đã thu hồi']], hidden: true },
  ]
  const base = ofTab.filter(i => fitI(i)
    && (!q || normText([i.title, i.summary, i.subject, ...i.tags].join(' ')).includes(normText(q))))
  // Thẻ tổng số (Bài giảng KDI): tính theo bộ lọc và ô tìm; bấm thẻ để lọc danh sách
  const kids = (id: string): string[] => orgs.filter(o => o.parent_id === id).flatMap(o => [o.id, ...kids(o.id)])
  const reachOf = (i: Item): string[] => i.status !== 'published' ? [] : i.scope === 'public' ? orgs.filter(o => o.id !== i.owner_org_id).map(o => o.id)
    : i.scope === 'selected' ? targets.get(i.id) ?? [] : kids(i.owner_org_id)
  const cardFit = (i: Item) => !card || (card === 'reach' ? reachOf(i).length > 0 : card === 'used' ? (stats.get(i.id)?.schools ?? 0) > 0 : !i.program_id)
  const gt = gradeTree(gsel, base.filter(cardFit), i => gradeList(i.grades ?? ''), 'học liệu')
  const shown = gt.filter(base.filter(cardFit))
  // Giáo án không còn tab riêng (giáo án đi theo bài học); "Học liệu" đổi thành "Tài liệu"
  const kindTabs: T[] = ['unit', 'lesson', 'material', 'norm', 'bank']
  const tabLabel = (t: T) => t === 'bank' ? 'Kho hoạt động' : t === 'norm' ? 'Định mức vật tư' : t === 'plan' ? 'Giáo án' : t === 'material' ? 'Tài liệu' : KIND[t][0]
  const addNew = (t: T) => {
    if (t === 'unit' && !start) { setMsg(''); setInfo(''); return setFlow({}) }
    setLtab('info')
    setMsg(''); setInfo(''); setNorm(EMPTY_NORM); setSub(null); setNormOpen(false); setCkTouched(false); setKitShow(null)
    setForm(t === 'plan' ? { ...EMPTY('material'), mtype: 'lesson_plan' } : EMPTY(t as Item['kind']))
  }
  const setUnit = (k: number, p: Partial<Unit>) => form && setForm({ ...form, units: form.units.map((u, j) => j === k ? { ...u, ...p } : u) })

  // Tóm tắt nội dung / thành phần của một mục cho cột trong danh sách
  const partsOf = (i: Item) => {
    const c = i.content
    if (i.kind === 'unit') {
      const n = (a: string[] | undefined, l: string) => (a ?? []).length ? `${(a ?? []).length} ${l}` : ''
      return [`${kitDone(c)}/${KIT.length} thẻ đã chốt`, c.periods ? `${c.periods} tiết` : '', n(c.plan_ids, 'giáo án'), n(c.lesson_ids, 'bài giảng'), n(c.norm_ids, 'định mức'), n(c.material_ids, 'học liệu')].filter(Boolean).join(' · ') || '—'
    }
    if (i.kind === 'lesson' && c.mode === 'interactive') return `Tương tác · ${blockCount(asLesson(c.lesson))} khối`
    if (i.kind === 'lesson') return [`${(c.slides ?? []).length} slide`, c.file_name ? 'có tệp' : c.url ? 'có đường dẫn' : ''].filter(Boolean).join(' · ')
    if (isPlan(i)) { const p = planOf(c as any); return [p.periods && `${p.periods} tiết`, p.steps.length && `${p.steps.length} bước`, c.file_name ? 'có tệp' : c.url ? 'có đường dẫn' : ''].filter(Boolean).join(' · ') || 'chưa có nội dung' }
    return [MAT_TYPE[c.type ?? 'link'], c.file_name ?? (c.url ? 'đường dẫn' : 'chưa có tệp')].filter(Boolean).join(' · ')
  }
  const libLeft = <>
    <input placeholder="Tìm tên, mô tả, từ khoá…" value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm" />
    {sources && <select value={srcMode} onChange={e => setSrcMode(e.target.value as LibSrc)} aria-label="Nguồn">
      <option value="own">Nguồn: Của đơn vị</option><option value="shared">Nguồn: Dùng chung</option><option value="units">Nguồn: Tất cả đơn vị</option></select>}
    <MultiFilters defs={filterDefs} f={mf} count={`${shown.length}/${ofTab.length}`} />
  </>
  const libRight = <>
    <ViewToggle value={view} onChange={setView} />
    {!hid('add') && <HeadAction><button type="button" className="primary ttadd" onClick={() => addNew(tab)}>+ Thêm {tabLabel(tab).toLowerCase()}</button></HeadAction>}
  </>
  const libEmpty = ofTab.length ? 'Không có mục nào khớp bộ lọc.' : `Chưa có ${tabLabel(tab).toLowerCase()} nào. Bấm “Thêm ${tabLabel(tab).toLowerCase()}” để bắt đầu.`
  const libCols: Col<Item>[] = [
    { key: 'title', label: tabLabel(tab), fixed: true, values: i => [i.title], text: i => [i.title, every ? i.owner_name : '', i.subject, i.grades].join(' '),
      cell: i => <><b>{i.title}</b>
        <div className="sub" style={{ fontSize: 'calc(12px * var(--fz,1))' }}>{[every && i.owner_name, i.subject, i.grades && `Khối ${i.grades}`].filter(Boolean).join(' · ') || '—'}{i.program ? <> <ProgChip p={i.program} /></> : null}{i.usage_rights && i.usage_rights !== 'adapt' && <> <RightsChip r={i.usage_rights} /></>}</div></> },
    ...(srcMode === 'shared' ? [{ key: 'src', label: 'Nguồn', text: (i: Item) => i.owner_org_id === orgId ? 'Của đơn vị' : i.owner_name ?? '', cell: (i: Item) => i.owner_org_id === orgId ? 'Của đơn vị' : <>{i.owner_name ?? '—'}<div className="sub" style={{ fontSize: 'calc(12px * var(--fz,1))' }}>Dùng chung · chỉ xem</div></> }] : []),
    { key: 'prog', label: 'Chương trình', values: i => [i.edu_programs?.title ?? ''], text: i => [i.edu_programs?.title, i.edu_program_units?.title].join(' '),
      cell: i => i.edu_programs ? <>{i.edu_programs.title} <small className="sub">v{i.edu_programs.version_no}</small>{i.edu_program_units && <div className="sub" style={{ fontSize: 'calc(12px * var(--fz,1))' }}>{i.edu_program_units.title}</div>}</> : <small className="sub">—</small> },
    { key: 'subj', label: 'Môn học', values: i => [i.subject || '—'], text: i => i.subject ?? '', cell: i => i.subject || <small className="sub">—</small> },
    { key: 'grades', label: 'Khối', off: true, values: i => gradeList(i.grades ?? '').map(g => `Khối ${g}`), text: i => i.grades ?? '', cell: i => i.grades ? `Khối ${i.grades}` : <small className="sub">—</small> },
    { key: 'ptype', label: 'Loại chương trình', off: true, values: i => [i.program || '—'], text: i => i.program ?? '', cell: i => i.program ? <ProgChip p={i.program} /> : <small className="sub">—</small> },
    ...(every ? [{ key: 'owner', label: 'Đơn vị sở hữu', off: true, values: (i: Item) => [i.owner_name ?? '—'], text: (i: Item) => i.owner_name ?? '', cell: (i: Item) => i.owner_name ?? '—' }] : []),
    { key: 'parts', label: tab === 'unit' ? 'Thành phần' : 'Nội dung', text: i => String(partsOf(i) ?? ''), cell: i => <small>{partsOf(i)}</small> },
    { key: 'scope', label: 'Phát hành tới', off: true, values: i => [SCOPE[i.scope] ?? ''], text: i => SCOPE[i.scope] ?? '',
      cell: i => <>{SCOPE[i.scope]}{i.scope === 'selected' && <div className="sub" style={{ fontSize: 'calc(12px * var(--fz,1))' }}>{(targets.get(i.id) ?? []).map(id => orgs.find(o => o.id === id)?.name).filter(Boolean).join(', ')}</div>}</> },
    { key: 'st', label: 'Trạng thái', values: i => [LIB_STATUS[i.status]?.[1] ?? i.status], text: i => LIB_STATUS[i.status]?.[1] ?? i.status, cell: i => <><StatusChip s={i.status} />{i.version > 0 && <small className="sub"> v{i.version}</small>}</> },
    { key: 'used', label: 'Trường đã dùng', text: i => { const s = stats.get(i.id); return s ? `${s.schools} trường` : 'Chưa có' },
      cell: i => { const s = stats.get(i.id); return s ? <>{s.schools} trường{s.outdated ? <div className="sub" style={{ fontSize: 'calc(12px * var(--fz,1))' }}>{s.outdated} bản dùng phiên bản cũ</div> : null}</> : <small className="sub">Chưa có</small> } },
    ...libFields.filter(f => f.column).map(f => ({ key: 'c_' + f.key, label: f.label, cell: (i: Item) => customCell(f, i.custom?.[f.key]) })),
    { key: 'tags', label: 'Từ khoá', off: true, text: i => i.tags.join(', '), cell: i => i.tags.length ? <small>{i.tags.join(', ')}</small> : <small className="sub">—</small> },
    { key: 'rights', label: 'Quyền sử dụng', off: true, values: i => [RIGHTS[i.usage_rights ?? 'adapt']?.[0] ?? ''], text: i => RIGHTS[i.usage_rights ?? 'adapt']?.[0] ?? '', cell: i => <small>{RIGHTS[i.usage_rights ?? 'adapt']?.[0] ?? '—'}</small> },
    { key: 'upd', label: 'Cập nhật', text: i => fmtDate(i.updated_at), cell: i => <small>{fmtDate(i.updated_at)}</small> },
  ]
  return (
    <>
      {!only && <div style={{ marginBottom: 10 }}>
        <Tabs items={kindTabs.map(k => [k, tabLabel(k), k === 'norm' ? undefined : k === 'bank' ? pool.filter(i => i.kind === 'unit').reduce((n, i) => n + (((i.content as any)?.kit?.bank ?? []) as { title?: string }[]).filter(b => b.title?.trim()).length, 0) : pool.filter(i => k === 'plan' ? isPlan(i) : k === 'material' ? i.kind === 'material' && !isPlan(i) : i.kind === k).length] as [T, string, number?])}
          value={tab} onChange={t => { setTab(t); setOpen(null); mf.set('type', []) }} />
      </div>}
      {tab === 'bank' ? <BankList items={pool} onOpen={id => setFlow({ id })} note="Hoạt động gom từ thẻ 05 “Kho hoạt động” của các bài học. Bấm một dòng để mở bài học." />
      : tab === 'norm' ? <Suspense fallback={<p className="sub">Đang tải…</p>}><MaterialNorms orgId={orgId} /></Suspense> : <>
      {!start && only === 'lesson' && (() => {
        const pub = base.filter(i => i.status === 'published').length
        const reach = new Set(base.flatMap(reachOf)).size
        const usedN = base.filter(i => (stats.get(i.id)?.schools ?? 0) > 0)
        const noProg = base.filter(i => !i.program_id).length
        return <StatCards active={card} onPick={setCard} items={[
          { icon: 'book', value: base.length, label: 'Bài giảng', sub: `${pub} đã phát hành · ${base.length - pub} nháp` },
          { k: 'reach', icon: 'send', value: reach, label: 'Phát hành tới đơn vị', sub: `${base.filter(i => reachOf(i).length).length} bài đã phát hành tới đơn vị` },
          { k: 'used', icon: 'school', tone: usedN.length ? 'good' : '', value: usedN.reduce((n, i) => n + (stats.get(i.id)?.schools ?? 0), 0), label: 'Trường đã dùng', sub: `Lượt trường · ${usedN.length} bài được dùng` },
          { k: 'noprog', icon: 'alert', tone: noProg ? 'warn' : 'good', value: noProg, label: 'Bài chưa gắn chương trình', sub: 'Chưa gắn chương trình giáo dục' },
        ]} />
      })()}
      {msg && !form && <p className="msg">{msg}</p>}
      {info && <p className="sub"><b>{info}</b></p>}

      {form && (() => {
        // Mục đã phát hành: lưu thành bản sửa (chưa phát hành) hoặc phát hành bản mới (145)
        const live = form.id ? items.find(x => x.id === form.id) : undefined
        const pub = live?.status === 'published' && (form.kind === 'lesson' || form.kind === 'material')
        const title = `${form.id ? 'Sửa' : 'Thêm'} ${form.kind === 'material' && form.mtype === 'lesson_plan' ? 'giáo án' : form.kind === 'material' ? 'tài liệu' : KIND[form.kind][0].toLowerCase()}${form.id && form.title ? `: ${form.title}` : ''}`
        // Bài giảng (08/12): trang riêng, Huỷ · Lưu trên đầu trang; phát hành ở trang chi tiết (nút Phát hành)
        const L = form.kind === 'lesson'
        const pubFields = <>
            <div className={L ? 'formgrid' : 'formgrid libgrid4'} style={L ? { gridTemplateColumns: 'minmax(0,1fr)' } : undefined}>
              <label className="field"><span>Phát hành tới</span>
                <select value={form.scope} onChange={e => setForm({ ...form, scope: e.target.value as Item['scope'] })}>
                  {me.type !== 'provider' && <option value="children">{SCOPE.children}</option>}
                  <option value="selected">{SCOPE.selected}</option>
                  {canPublic && <option value="public">{SCOPE.public}</option>}
                </select></label>
              <label className="field"><span>Quyền sử dụng</span>
                <select value={form.usage_rights} onChange={e => setForm({ ...form, usage_rights: e.target.value as Rights })} aria-label="Quyền sử dụng">
                  {(Object.keys(RIGHTS) as Rights[]).map(r => <option key={r} value={r}>{RIGHTS[r][0]}</option>)}</select></label>
              <label className="field" style={L ? undefined : { gridColumn: 'span 2' }}><span>Ghi chú quyền sử dụng</span><input value={form.usage_note} onChange={e => setForm({ ...form, usage_note: e.target.value })} placeholder="VD: chỉ dùng trong năm học 2026–2027, ghi nguồn KDI" /></label>
            </div>
            {form.scope === 'selected' && (
              <fieldset className="libtargets wide"><legend>Đơn vị nhận (gồm cả đơn vị trực thuộc của đơn vị được chọn)</legend>
                <SchoolPicker value={form.targets} onChange={v => setForm({ ...form, targets: v })} options={below}
                  placeholder="Gõ để tìm, chọn đơn vị nhận…" ariaLabel="Đơn vị nhận" empty="Đơn vị chưa có cấp dưới." />
              </fieldset>
            )}
        </>
        const body = <form className={L && ltab === 'info' ? 'libform' : 'panel libform'} onSubmit={e => save(e, false)}>
          {msg && <p className="msg">{msg}</p>}
          {form.kind === 'lesson' && info && <p className="sub"><b>{info}</b></p>}
          {form.kind === 'unit' && (() => {
            const fresh = !form.id && !form.plan_ids.length && !form.lesson_ids.length && !form.material_ids.length && !norm.rows.length
            return (kitShow ?? fresh)
              ? <KitImport title={form.title} fresh={fresh} onApply={applyKit} onClose={() => setKitShow(false)} />
              : <div className="bar small">{info ? <span className="sub"><b>{info}</b></span> : <span className="sub">Có sẵn giáo án Word, bài giảng PowerPoint hoặc file mẫu Excel?</span>}
                  {!hid('import') && <button type="button" className="libpartnew" onClick={() => setKitShow(true)}>Nhập từ file…</button>}</div>
          })()}
          {form.kind === 'lesson' && <div className="libsteps"><Tabs items={[['info', 'Thông tin'], ['slides', 'Slide', form.slides.length], ['content', 'Bài giảng tương tác', blockCount(form.ilesson)]] as ['info' | 'content' | 'slides', string, number?][]}
            value={ltab} onChange={setLtab} /></div>}
          {(form.kind !== 'lesson' || ltab === 'info') && <>
          {L ? <div className="pdgrid" style={{ marginTop: 0 }}>
            <div className="pdmain"><div className="panel pdcard">
              {every && !form.id && <div className="formgrid"><OrgPick kind="any" value={form.org ?? orgId ?? ''} onChange={v => setForm({ ...form, org: v, targets: [] })} title="Đơn vị sở hữu" /></div>}
              {/* Chọn chủ đề: Loại chương trình, Khối, Môn tự lấy theo chủ đề (môn chính); vẫn sửa được */}
              <div className="formgrid g3">
                <label className="field s2"><span>Tên bài giảng *</span><input required value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /></label>
                <label className="field"><span>Loại chương trình</span><TrackSelect value={form.program} onChange={v => setForm({ ...form, program: v })} /></label>
                <label className="field s2"><span>Chủ đề</span>
                  <TopicPicker value={form.topic_id ?? null} grades={gradeList(form.grades).map(Number)}
                    onChange={(id, tr, g, subs) => setForm({ ...form, topic_id: id, ...(tr ? { program: tr } : {}), ...(g && !form.grades ? { grades: String(g) } : {}), ...(subs?.length ? { subject: subs[0] } : {}) })} /></label>
                <div className="field"><span>Khối</span><GradeChecks value={gradeList(form.grades)} onChange={g => setForm({ ...form, grades: g.join(',') })} /></div>
                <label className="field"><span>Môn</span><SubjectPicker value={form.subject} onChange={v => setForm({ ...form, subject: v })} emptyLabel="— Không chọn —" /></label>
                <label className="field s2"><span>Từ khoá</span><input value={form.tags} onChange={e => setForm({ ...form, tags: e.target.value })} placeholder="robot, cảm biến" /></label>
                <label className="field wide"><span>Mô tả ngắn</span><textarea rows={3} value={form.summary} onChange={e => setForm({ ...form, summary: e.target.value })} /></label>
                {/* Ảnh bìa (chốt 18/12): ở tab Thông tin như bài giáo viên soạn; trường "dùng" bài giảng nhận cả ảnh bìa */}
                <div className="field wide"><span>Ảnh bìa</span>
                  <CoverPicker value={form.ilesson?.cover} program={form.program} image={form.ilesson?.cover_url ?? null} busy={upBusy} onImage={async f => {
                    const base = form.ilesson ?? emptyLesson(form.program || 'CT1')
                    if (!f) return setForm({ ...form, ilesson: { ...base, cover_url: null } })
                    if (!orgId) return
                    setUpBusy(true)
                    try { const url = await uploadSlideImage(orgId, f); setForm(fm => fm && { ...fm, ilesson: { ...(fm.ilesson ?? base), cover_url: url } }) } catch (e) { alert((e as Error).message) } finally { setUpBusy(false) }
                  }} onChange={cover => setForm({ ...form, ilesson: { ...(form.ilesson ?? emptyLesson(form.program || 'CT1')), cover } })} /></div>
                <CustomInputs fields={libFields} value={form.custom ?? {}} onChange={v => setForm({ ...form, custom: v })} />
              </div></div></div>
            <div className="pdside"><div className="panel pdcard"><h4>Phát hành &amp; quyền sử dụng</h4>{pubFields}</div></div>
          </div> : <>
          {every && !form.id && <div className="formgrid"><OrgPick kind="any" value={form.org ?? orgId ?? ''} onChange={v => setForm({ ...form, org: v, targets: [] })} title="Đơn vị sở hữu" /></div>}
          {/* ① Gắn với bài trong chương trình trước: Môn, Khối, Loại chương trình tự lấy theo chương trình */}
          <div className="formgrid libgrid4 libsec">
            {form.kind !== 'lesson' && <>
            <label className="field" style={{ gridColumn: 'span 2' }}><span>Chương trình giáo dục</span>
              <select value={form.program_id} onChange={e => {
                const p = programs.find(x => x.id === e.target.value)
                const g = p?.grade_from && p.grade_to && p.grade_to - p.grade_from < 4
                  ? Array.from({ length: p.grade_to - p.grade_from + 1 }, (_, k) => String(p.grade_from! + k)).join(',') : null
                setForm({ ...form, program_id: e.target.value, unit_id: '',
                  ...(p ? { subject: p.main_subject || form.subject, program: p.ct_code && PROGRAMS.includes(p.ct_code) ? p.ct_code : form.program, grades: g ?? form.grades } : {}) })
              }} aria-label="Chương trình giáo dục">
                <option value="">— không gắn —</option>{programs.map(p => <option key={p.id} value={p.id}>{progLabel(p)}{p.status === 'draft' ? ' · nháp' : ''}</option>)}</select></label>
            <label className="field" style={{ gridColumn: 'span 2' }}><span>Bài</span>
              <select value={form.unit_id} disabled={!form.program_id} onChange={e => setForm({ ...form, unit_id: e.target.value })} aria-label="Bài">
                <option value="">{form.program_id ? '— chọn bài —' : 'Chọn chương trình trước'}</option>{unitTree(units, form.program_id, 'lesson', form.unit_id).map(u => <option key={u.id} value={u.id}>{u.label}</option>)}</select></label>
            {form.program_id && <small className="sub" style={{ gridColumn: '1 / -1', marginTop: -4 }}>Môn, khối, loại chương trình đã lấy theo chương trình; sửa bên dưới nếu cần.</small>}</>}
            <label className="field" style={{ gridColumn: '1 / -1' }}><span>Tên *</span><input required value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /></label>
            <label className="field" style={{ gridColumn: '1 / -1' }}><span>Mô tả ngắn</span><textarea rows={2} value={form.summary} onChange={e => setForm({ ...form, summary: e.target.value })} /></label>
            <label className="field"><span>Môn</span><SubjectPicker value={form.subject} onChange={v => setForm({ ...form, subject: v })} emptyLabel="— Không chọn —" /></label>
            <label className="field"><span>Loại chương trình</span><select value={form.program} onChange={e => setForm({ ...form, program: e.target.value })}><option value="">—</option>{PROGRAMS.map(p => <option key={p}>{p}</option>)}</select></label>
            <label className="field" style={{ gridColumn: 'span 2' }}><span>Từ khoá</span><input value={form.tags} onChange={e => setForm({ ...form, tags: e.target.value })} placeholder="robot, cảm biến" /></label>
            <div className="field" style={{ gridColumn: '1 / -1' }}><span>Khối</span><GradeChecks inline value={gradeList(form.grades)} onChange={g => setForm({ ...form, grades: g.join(',') })} /></div>
            <CustomInputs fields={libFields} value={form.custom ?? {}} onChange={v => setForm({ ...form, custom: v })} />
          </div>
          {/* Phát hành & quyền sử dụng: thu gọn, dòng tóm tắt cho biết đang chọn gì */}
          {form.kind !== 'lesson' && <details className="libpub" open={form.scope === 'selected' && !form.targets.length}>
            <summary><b>Phát hành &amp; quyền sử dụng</b> <small className="sub">· {SCOPE[form.scope]}{form.scope === 'selected' ? ` (${form.targets.length} đơn vị)` : ''} · {RIGHTS[form.usage_rights]?.[0]}</small></summary>
            {pubFields}
          </details>}
          </>}
          </>}

          {form.kind === 'unit' && (
            <div className="formgrid libgrid4">
              <div className="kitbar" role="group" aria-label="Bộ học liệu 5 thẻ">
                {KIT.map(([k, l, d]) => {
                  const on = form.checked.includes(k)
                  const has = k === 'info' ? [form.periods && `${form.periods} tiết`, form.objectives.trim() && 'có mục tiêu', form.unit_id && 'đã gắn bài'].filter(Boolean).join(' · ') || 'chưa gắn bài'
                    : k === 'content' ? `${form.plan_ids.length} giáo án · ${form.lesson_ids.length} bài giảng`
                    : k === 'links' ? `${form.material_ids.length} học liệu`
                    : `${norm.rows.length} vật tư${form.norm_ids.length ? ` · ${form.norm_ids.length} định mức có sẵn` : ''}`
                  return <div key={k} className={'kitcard' + (on ? ' on' : '')}>
                    <b>{l}</b><small className="sub">{d}</small><small>{has}</small>
                    <div className="kitfoot"><span className={'gpill ' + (on ? 'good' : 'warn')}><i aria-hidden="true">{on ? '✓' : '!'}</i>{on ? 'Đã chốt' : 'Cần kiểm tra'}</span>
                      <button type="button" className="linkbtn" onClick={() => { setCkTouched(true); setForm({ ...form, checked: on ? form.checked.filter(x => x !== k) : [...form.checked, k] }) }}>{on ? 'Bỏ chốt' : 'Chốt thẻ'}</button></div>
                  </div>
                })}
                <small className="sub kitnote">Đủ 5 thẻ chốt mới phát hành được. Sửa một thẻ đã chốt thì thẻ đó tự về “Cần kiểm tra”.</small>
              </div>
              <label className="field" style={{ gridColumn: 'span 3' }}><span>Mục tiêu bài học</span><textarea rows={2} value={form.objectives} onChange={e => setForm({ ...form, objectives: e.target.value })} /></label>
              <label className="field"><span>Số tiết</span><input type="number" min={0} max={999} value={form.periods} onChange={e => setForm({ ...form, periods: e.target.value })} /></label>
              <h4 className="libparthead">Thành phần của bài</h4>
              <ChipPicker label="Giáo án" hint="soạn giáo án mới cho bài hoặc chọn giáo án có sẵn" options={planPool} value={form.plan_ids} onChange={v => setForm({ ...form, plan_ids: v })} missing="giáo án không còn trong kho"
                extra={sub?.kind !== 'plan' && <button type="button" className="libpartnew" onClick={() => setSub({ kind: 'plan', mtype: '', title: '', slides: [], src: 'file', url: '', file: null, plan: EMPTY_PLAN })}>+ Soạn giáo án mới</button>} />
              {sub?.kind === 'plan' && (
                <div className="panel formgrid" style={{ gridColumn: '1 / -1', margin: 0 }}>
                  <label className="field" style={{ gridColumn: 'span 2' }}><span>Tên giáo án</span><input value={sub.title} onChange={e => setSub({ ...sub, title: e.target.value })} placeholder={`Giáo án: ${form.title || 'tên bài học'}`} /></label>
                  <div style={{ gridColumn: '1 / -1' }}><PlanEditor value={sub.plan} onChange={plan => setSub({ ...sub, plan })} /></div>
                  <div className="field"><span>Tệp đính kèm (không bắt buộc)</span><div className="tools">
                    <label><input type="radio" checked={sub.src === 'file'} onChange={() => setSub({ ...sub, src: 'file' })} /> Tải tệp lên</label>
                    <label><input type="radio" checked={sub.src === 'url'} onChange={() => setSub({ ...sub, src: 'url' })} /> Đường dẫn</label></div></div>
                  {sub.src === 'url'
                    ? <label className="field" style={{ gridColumn: 'span 2' }}><span>Đường dẫn</span><input value={sub.url} onChange={e => setSub({ ...sub, url: e.target.value })} placeholder="https://…" /></label>
                    : <div className="field" style={{ gridColumn: 'span 2' }}><span>Tệp (tối đa {MAX_FILE_MB} MB)</span><div className="tools">
                        {sub.file && <span className="chip">{sub.file.file_name} · {fmtSize(sub.file.size)}</span>}
                        <label className={'filebtn' + (subBusy ? ' busy' : '')}>{subBusy ? 'Đang tải lên…' : sub.file ? 'Thay tệp' : 'Chọn tệp'}
                          <input type="file" hidden disabled={subBusy} onChange={e => { const f = e.target.files?.[0]; if (f) pickSubFile(f); e.target.value = '' }} /></label></div></div>}
                  <div className="formactions"><button type="button" className="primary" disabled={subBusy} onClick={saveSub}>Thêm vào bài</button> <button type="button" onClick={() => setSub(null)}>Huỷ</button></div>
                </div>
              )}
              <ChipPicker label="Bài giảng" hint="soạn bài giảng mới cho bài hoặc chọn bài giảng có sẵn" options={pick(lessonPool)} value={form.lesson_ids} onChange={v => setForm({ ...form, lesson_ids: v })} missing="bài giảng không còn trong kho"
                extra={sub?.kind !== 'lesson' && <button type="button" className="libpartnew" onClick={() => setSub({ kind: 'lesson', mtype: '', title: '', slides: [{ id: uid(), kind: 'title', title: form.title, body: '' }], src: 'file', url: '', file: null, plan: EMPTY_PLAN, lmode: 'interactive', ilesson: null })}>+ Soạn bài giảng mới</button>} />
              {sub?.kind === 'lesson' && (
                <div className="panel" style={{ gridColumn: '1 / -1', margin: 0 }}>
                  <label className="field"><span>Tên bài giảng</span><input value={sub.title} onChange={e => setSub({ ...sub, title: e.target.value })} placeholder={`Bài giảng: ${form.title || 'tên bài học'}`} /></label>
                  <LessonModePicker value={sub.lmode ?? 'slides'} onChange={lmode => setSub({ ...sub, lmode })} />
                  {sub.lmode === 'interactive' ? <InteractiveLesson value={sub.ilesson ?? null} ct={form.program} onChange={ilesson => setSub({ ...sub, ilesson })} onCopy={(ilesson, m) => setSub({ ...sub, ilesson, title: sub.title || m.title })} sources={iSources} title={form.title} orgId={orgId} /> : <>
                  <div className="bar small"><b>Slide bài giảng</b>
                    <select value="" onChange={e => { const l = lessons.find(x => x.id === e.target.value); if (l) setSub({ ...sub, title: sub.title || l.title.replace(/^Mẫu:\s*/, ''), slides: l.slides.map(s => ({ ...s, id: uid() })) }) }} aria-label="Sao chép từ bài giảng có sẵn">
                      <option value="">Sao chép từ bài giảng có sẵn…</option>
                      {lessons.map(l => <option key={l.id} value={l.id}>{l.title}{l.teachers ? ` — ${l.teachers.full_name}` : ''}</option>)}
                    </select></div>
                  <SlidesEditor slides={sub.slides} onChange={slides => setSub({ ...sub, slides })} orgId={orgId} title={sub.title || form.title} lesson={[form.title, sub.title]} grades={form.grades} />
                  <div className="formgrid" style={{ marginTop: 8 }}>
                    <div className="field"><span>Tệp / đường dẫn bài giảng (không bắt buộc)</span><div className="tools">
                      <label><input type="radio" checked={sub.src === 'file'} onChange={() => setSub({ ...sub, src: 'file' })} /> Tải tệp lên</label>
                      <label><input type="radio" checked={sub.src === 'url'} onChange={() => setSub({ ...sub, src: 'url' })} /> Đường dẫn</label></div></div>
                    {sub.src === 'url'
                      ? <label className="field" style={{ gridColumn: 'span 2' }}><span>Đường dẫn</span><input value={sub.url} onChange={e => setSub({ ...sub, url: e.target.value })} placeholder="https://…" /></label>
                      : <div className="field" style={{ gridColumn: 'span 2' }}><span>Tệp (tối đa {MAX_FILE_MB} MB)</span><div className="tools">
                          {sub.file && <span className="chip">{sub.file.file_name} · {fmtSize(sub.file.size)}</span>}
                          <label className={'filebtn' + (subBusy ? ' busy' : '')}>{subBusy ? 'Đang tải lên…' : sub.file ? 'Thay tệp' : 'Chọn tệp'}
                            <input type="file" hidden disabled={subBusy} onChange={e => { const f = e.target.files?.[0]; if (f) pickSubFile(f); e.target.value = '' }} /></label></div></div>}
                  </div></>}
                  <div className="formactions"><button type="button" className="primary" disabled={subBusy} onClick={saveSub}>Thêm vào bài</button> <button type="button" onClick={() => setSub(null)}>Huỷ</button></div>
                </div>
              )}
              <ChipPicker label="Định mức vật tư" hint="nhập vật tư mới cho bài hoặc chọn định mức có sẵn" options={normPool.filter(o => o.id !== norm.id)} value={form.norm_ids} onChange={v => setForm({ ...form, norm_ids: v })} missing="định mức không còn"
                lead={!normOpen && norm.rows.length > 0 && <span className="chip">Vật tư của bài: {norm.rows.length} vật tư{norm.status === 'published' ? '' : ' (nháp)'}
                  <button aria-label="Sửa" title="Sửa" type="button" className="abtn iconbtn" onClick={() => setNormOpen(true)}><Icon n="pencil" size={17} /></button>
                  <button type="button" className="x" aria-label="Bỏ vật tư của bài" onClick={() => setNorm({ ...norm, rows: [], dirty: true })}>×</button></span>}
                extra={!normOpen && <button type="button" className="libpartnew" onClick={() => setNormOpen(true)}>{norm.rows.length ? 'Sửa vật tư của bài' : '+ Nhập vật tư mới'}</button>} />
              {normOpen && (
                <div className="panel formgrid" style={{ gridColumn: '1 / -1', margin: 0 }}>
                  <UnitNormEditor value={norm} onChange={setNorm} />
                  <div className="formactions"><button type="button" className="primary" onClick={() => setNormOpen(false)}>Xong</button>
                    {' '}<small className="sub">Vật tư được lưu khi lưu bài học.</small></div>
                </div>
              )}
              <ChipPicker label="Học liệu khác" hint="phiếu học tập, video, tài liệu… soạn mới cho bài hoặc chọn học liệu có sẵn" options={matPool} value={form.material_ids} onChange={v => setForm({ ...form, material_ids: v })} missing="học liệu không còn trong kho"
                extra={sub?.kind !== 'material' && <button type="button" className="libpartnew" onClick={() => setSub({ kind: 'material', mtype: 'worksheet', title: '', slides: [], src: 'file', url: '', file: null, plan: EMPTY_PLAN })}>+ Thêm học liệu mới</button>} />
              {sub?.kind === 'material' && (
                <div className="panel formgrid" style={{ gridColumn: '1 / -1', margin: 0 }}>
                  <label className="field" style={{ gridColumn: 'span 2' }}><span>Tên học liệu</span><input value={sub.title} onChange={e => setSub({ ...sub, title: e.target.value })} placeholder={`${MAT_TYPE[sub.mtype] ?? 'Học liệu'}: ${form.title || 'tên bài học'}`} /></label>
                  <label className="field"><span>Loại học liệu</span><select value={sub.mtype} onChange={e => setSub({ ...sub, mtype: e.target.value })} aria-label="Loại học liệu mới">{MAT_OPTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                  <div className="field"><span>Nguồn</span><div className="tools">
                    <label><input type="radio" checked={sub.src === 'file'} onChange={() => setSub({ ...sub, src: 'file' })} /> Tải tệp lên</label>
                    <label><input type="radio" checked={sub.src === 'url'} onChange={() => setSub({ ...sub, src: 'url' })} /> Đường dẫn</label></div></div>
                  {sub.src === 'url'
                    ? <label className="field" style={{ gridColumn: 'span 3' }}><span>Đường dẫn *</span><input value={sub.url} onChange={e => setSub({ ...sub, url: e.target.value })} placeholder="https://…" /></label>
                    : <div className="field" style={{ gridColumn: 'span 3' }}><span>Tệp * (tối đa {MAX_FILE_MB} MB)</span><div className="tools">
                        {sub.file && <span className="chip">{sub.file.file_name} · {fmtSize(sub.file.size)}</span>}
                        <label className={'filebtn' + (subBusy ? ' busy' : '')}>{subBusy ? 'Đang tải lên…' : sub.file ? 'Thay tệp' : 'Chọn tệp'}
                          <input type="file" hidden disabled={subBusy} onChange={e => { const f = e.target.files?.[0]; if (f) pickSubFile(f); e.target.value = '' }} /></label></div></div>}
                  <div className="formactions"><button type="button" className="primary" disabled={subBusy} onClick={saveSub}>Thêm vào bài</button> <button type="button" onClick={() => setSub(null)}>Huỷ</button></div>
                </div>
              )}
              <p className="sub" style={{ gridColumn: '1 / -1', margin: 0 }}>Giáo án, bài giảng, vật tư và học liệu soạn ở đây đi theo bài học: dùng cùng môn, khối, nơi phát hành và được phát hành cùng bài. Vật tư của bài được lưu thành định mức vật tư, ban hành cùng bài học. Trường bấm “Dùng bài học” sẽ có bản riêng của tất cả bài giảng được gắn.</p>
            </div>
          )}
          {/* Bài giảng (chốt 18/12): có cả Bài giảng tương tác và Slide như giáo viên, mỗi loại một tab; ảnh bìa ở tab Thông tin */}
          {form.kind === 'lesson' && ltab === 'content' && <InteractiveLesson value={form.ilesson} ct={form.program} onChange={ilesson => setForm({ ...form, ilesson })} onCopy={copyInteractive} sources={iSources} skip={form.id} title={form.title} orgId={orgId} />}
          {form.kind === 'lesson' && ltab === 'slides' && (
            <>
              <div className="bar small"><b>Slide bài giảng</b>
                <select value="" onChange={e => importLesson(e.target.value)} aria-label="Sao chép từ bài giảng có sẵn">
                  <option value="">Sao chép từ bài giảng có sẵn…</option>
                  {lessons.map(l => <option key={l.id} value={l.id}>{l.title}{l.teachers ? ` — ${l.teachers.full_name}` : ''}</option>)}
                </select></div>
              <div className="formgrid" style={{ margin: '4px 0 8px' }}>
                <div className="field"><span>Kèm tệp hoặc đường dẫn (không bắt buộc)</span><div className="tools">
                  <label><input type="radio" checked={form.src === 'file'} onChange={() => setForm({ ...form, src: 'file' })} /> Tải tệp lên</label>
                  <label><input type="radio" checked={form.src === 'url'} onChange={() => setForm({ ...form, src: 'url' })} /> Đường dẫn</label></div></div>
                {form.src === 'url'
                  ? <label className="field" style={{ gridColumn: 'span 2' }}><span>Đường dẫn</span><input value={form.url} onChange={e => setForm({ ...form, url: e.target.value })} placeholder="https://… (Canva, Google Slides, YouTube…)" /></label>
                  : <div className="field" style={{ gridColumn: 'span 2' }}><span>Tệp (tối đa {MAX_FILE_MB} MB, VD: PowerPoint, PDF)</span><div className="tools">
                      {form.file && <span className="chip">{form.file.file_name} · {fmtSize(form.file.size)}<button type="button" className="x" aria-label="Bỏ tệp" onClick={() => setForm({ ...form, file: null })}>×</button></span>}
                      <label className={'filebtn' + (uploading ? ' busy' : '')}>{uploading ? 'Đang tải lên…' : form.file ? 'Thay tệp' : 'Chọn tệp'}
                        <input type="file" hidden disabled={uploading} onChange={e => { const f = e.target.files?.[0]; if (f) pickFile(f); e.target.value = '' }} /></label></div></div>}
              </div>
              <SlidesEditor slides={form.slides} onChange={slides => setForm({ ...form, slides })} orgId={orgId} title={form.title} lesson={[form.title]} grades={form.grades} />
            </>
          )}
          {form.kind === 'material' && form.mtype === 'lesson_plan' && <PlanEditor value={form.plan} onChange={plan => setForm({ ...form, plan })} />}
          {form.kind === 'material' && (
            <div className="formgrid">
              {form.mtype !== 'lesson_plan' && <label className="field"><span>Loại học liệu</span><select value={form.mtype} onChange={e => setForm({ ...form, mtype: e.target.value })} aria-label="Loại học liệu">{MAT_OPTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
              <div className="field"><span>{form.mtype === 'lesson_plan' ? 'Tệp đính kèm (không bắt buộc)' : 'Nguồn'}</span><div className="tools">
                <label><input type="radio" checked={form.src === 'file'} onChange={() => setForm({ ...form, src: 'file' })} /> Tải tệp lên</label>
                <label><input type="radio" checked={form.src === 'url'} onChange={() => setForm({ ...form, src: 'url' })} /> Đường dẫn</label></div></div>
              {form.src === 'url'
                ? <label className="field" style={{ gridColumn: 'span 2' }}><span>Đường dẫn{form.mtype === 'lesson_plan' ? '' : ' *'}</span><input value={form.url} onChange={e => setForm({ ...form, url: e.target.value })} placeholder="https://…" /></label>
                : <div className="field" style={{ gridColumn: 'span 2' }}><span>Tệp (tối đa {MAX_FILE_MB} MB)</span><div className="tools">
                    {form.file && <span className="chip">{form.file.file_name} · {fmtSize(form.file.size)}</span>}
                    <label className={'filebtn' + (uploading ? ' busy' : '')}>{uploading ? 'Đang tải lên…' : form.file ? 'Thay tệp' : 'Chọn tệp'}
                      <input type="file" hidden disabled={uploading} onChange={e => { const f = e.target.files?.[0]; if (f) pickFile(f); e.target.value = '' }} /></label>
                  </div></div>}
            </div>
          )}
          {form.kind === 'program' && (
            <div className="libunitedit">
              <b>Các học phần</b>
              {form.units.map((u, k) => (
                <div className="unitrow" key={k}>
                  <b className="no">{k + 1}</b>
                  <input value={u.title} onChange={e => setUnit(k, { title: e.target.value })} placeholder="Tên học phần" aria-label={`Tên học phần ${k + 1}`} />
                  <input type="number" min={0} value={u.periods ?? 0} onChange={e => setUnit(k, { periods: Number(e.target.value) })} aria-label="Số tiết" title="Số tiết" />
                  <input value={u.objectives ?? ''} onChange={e => setUnit(k, { objectives: e.target.value })} placeholder="Mục tiêu" aria-label="Mục tiêu" />
                  <select value="" onChange={e => e.target.value && setUnit(k, { lesson_ids: [...(u.lesson_ids ?? []), e.target.value] })} aria-label="Gắn bài giảng">
                    <option value="">+ Gắn bài giảng trong kho…</option>
                    {lessonPool.filter(x => !(u.lesson_ids ?? []).includes(x.id)).map(x => <option key={x.id} value={x.id}>{x.title} · {x.owner_name}</option>)}
                  </select>
                  <button type="button" onClick={() => setForm({ ...form, units: form.units.filter((_, j) => j !== k) })} aria-label="Xoá học phần">×</button>
                  {(u.lesson_ids ?? []).length > 0 && <div className="unitlessons">{(u.lesson_ids ?? []).map(id => (
                    <span className="chip" key={id}>{visible.find(x => x.id === id)?.title ?? 'bài giảng'}<button type="button" className="x" aria-label="Bỏ bài giảng" onClick={() => setUnit(k, { lesson_ids: (u.lesson_ids ?? []).filter(x => x !== id) })}>×</button></span>))}</div>}
                </div>
              ))}
              <button type="button" className="linkbtn" onClick={() => setForm({ ...form, units: [...form.units, { title: `Học phần ${form.units.length + 1}`, periods: 2, objectives: '', lesson_ids: [] }] })}>+ Thêm chủ đề</button>
            </div>
          )}
        </form>
        return L
          ? <ElView back={start ? 'Danh sách' : 'Bài giảng'} onBack={close} title={title}
              actions={<>
                {!form.id && lessonPool.length > 0 && <select className="hdsel" value="" onChange={e => e.target.value && copyLessonItem(e.target.value)} aria-label="Chép từ bài giảng có sẵn" title="Chép cả thông tin và nội dung, sửa tiếp rồi lưu thành bài mới">
                  <option value="">Chép từ bài giảng có sẵn…</option>
                  {lessonPool.map(x => <option key={x.id} value={x.id}>{x.title}{x.status === 'draft' ? ' (nháp)' : ''}{src(x)}</option>)}</select>}
                {pub && live?.pending && <button type="button" disabled={busy || uploading} onClick={() => discardPending(live)}>Bỏ bản sửa</button>}
                <HeadSave onCancel={close} onSave={() => { if (!busy && !uploading) save(NOEV, false) }} /></>}>{body}</ElView>
          : <Drawer wide closeOnOutside={false} onClose={close} title={title}
              actions={<>
                <button type="button" className="primary" disabled={busy || uploading} onClick={() => save(NOEV, true)}>{pub ? 'Phát hành bản mới' : 'Lưu & phát hành'}</button>
                <button type="button" disabled={busy || uploading} onClick={() => save(NOEV, false)} title={pub ? 'Lưu thay đổi mà chưa phát hành; trường vẫn nhận bản đang phát hành' : undefined}>{pub ? 'Lưu bản sửa' : 'Lưu nháp'}</button>
                {pub && live?.pending && <button type="button" disabled={busy || uploading} onClick={() => discardPending(live)}>Bỏ bản sửa</button>}</>}>{body}</Drawer>
      })()}
      {open && !form && !start && <ItemDrawer root={{ type: 'item', id: open }} all={visible} onClose={() => setOpen(null)} canRestore onRestored={load}
        actions={i => !mineOf(i.owner_org_id) ? <small className="sub">Mục của {i.owner_name ?? 'đơn vị khác'}: chỉ xem.</small> : <>
          <button aria-label="Sửa" title="Sửa" type="button" className="abtn iconbtn" onClick={() => edit(i)}><Icon n="pencil" size={17} /></button>
          <button type="button" onClick={() => publish(i)}>{i.status === 'published' ? 'Phát hành bản cập nhật' : 'Phát hành'}</button>
          {i.status === 'published' && <button type="button" onClick={() => unpublish(i)}>Thu hồi</button>}
          {i.status !== 'published' && !stats.get(i.id) && <button aria-label="Xoá" title="Xoá" type="button" className="abtn abdanger iconbtn" onClick={() => { remove(i); setOpen(null) }}><Icon n="trash" size={17} /></button>}
        </>} />}

      {start ? null : view === 'cards' ? <><div className="tttools"><div className="ttleft">{libLeft}</div>{libRight}</div>{shown.length === 0 ? <p className="sub">{libEmpty}</p> : (
        <div className={'tilegrid ' + (tab === 'lesson' ? 'wide' : 'sq')}>
          {shown.map((i, n) => {
            const s = stats.get(i.id)
            const img = i.content?.type === 'image' && i.content.url ? i.content.url : null
            const cover = i.kind === 'lesson' ? coverStyle({ lesson: i.content?.lesson as { cover?: string } | null, program: i.program }) : undefined
            return (
              <button key={i.id} type="button" className={'tile' + (open === i.id ? ' on' : '')} onClick={() => setOpen(i.id)}>
                <div className={'tileart art' + (n % 6)} style={img ? { backgroundImage: `url("${img}")` } : cover}>
                  <ProgChip p={i.program} />
                  <span className="tilestatus"><StatusChip s={i.status} /></span>
                  {!img && !cover && <span aria-hidden="true"><Icon n={tileIcon(i, tab)} size={40} /></span>}
                </div>
                <div className="tilebody">
                  <b>{i.title}</b>
                  <small>{[every && i.owner_name, i.subject, i.grades && `Khối ${i.grades}`].filter(Boolean).join(' · ') || '—'}</small>
                  <div className="tilemeta">{i.version > 0 && <span>v{i.version}</span>}<span>{s ? `${s.schools} trường dùng` : 'Chưa có trường dùng'}</span><span>{fmtDate(i.updated_at)}</span></div>
                </div>
              </button>
            )
          })}
        </div>
      )}</> : <DataTable key={tab} id={'library-' + tab} rows={base.filter(cardFit)} rowKey={i => i.id} cols={libCols} left={libLeft} right={libRight} tree={ofTab.length ? gt.table : undefined}
        empty={<small className="sub">{libEmpty}</small>} onRow={i => setOpen(i.id)} />}
      </>}
      {!start && <p className="sub tablenote">Học liệu phát hành tới {me.type === 'provider' ? 'các đơn vị bạn chọn hoặc công khai toàn hệ thống' : `các đơn vị trực thuộc ${me.name}`}. Trường “dùng” sẽ có bản riêng để chỉnh sửa; khi bạn phát hành bản cập nhật, trường được báo nhưng bản của họ không bị ghi đè.</p>}
    </>
  )
}

// Biểu tượng ở thẻ học liệu khi chưa có ảnh
function tileIcon(i: Item, tab: string) {
  if (tab === 'plan') return 'clipboard'
  if (i.kind === 'unit') return 'book'
  if (i.kind === 'lesson') return 'monitor'
  return ({ image: 'image', video: 'film', link: 'link', worksheet: 'fileText', guide: 'book', lesson_plan: 'clipboard' } as Record<string, string>)[i.content?.type ?? ''] ?? 'file'
}
