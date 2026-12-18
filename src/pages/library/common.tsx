import { trackLabel } from '../../lib/stemTracks'
import { trackName } from '../../lib/stemTracks'
import { CustomView } from '../../components/CustomFields'
import { codedCatalog, fieldsOf, useSettings } from '../../lib/settings'
import { Icon } from '../../components/Icon'
import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { openFile, fmtSize } from '../../lib/files'
import { SlideView, SlideShow, SlideFormat, SlideAdd, BrandPanel, useSlideImage, withImage, clipImage, KIND as SLIDE_KIND, BLANK_KINDS, newSlide, type Slide, type SlideKind, type KhoAct } from '../teacher/Lessons'
import { PROGRAM_COLOR } from '../teacher/common'
import { FreeStage } from './FreeSlide'
import { isFreeKind, toFree } from '../../lib/slideCanvas'
import { PlanView, planOf } from './PlanEditor'
import { Drawer } from '../../components/Drawer'
// Xem bộ học liệu 5 thẻ (tải khi mở bài học)
const KitView = lazy(() => import('./lesson/LessonPage').then(m => ({ default: m.KitView })))
// Bảng chọn hoạt động từ Kho hoạt động, mở hoạt động trong Kho (tải khi cần)
const ActivityPicker = lazy(() => import('../teacher/ActivityPicker').then(m => ({ default: m.ActivityPicker })))
const KhoOpen = lazy(() => import('../teacher/ActivityPicker').then(m => ({ default: m.KhoOpen })))
import { LessonOutline, LessonPlayer, LessonShow, asLesson, lessonStats } from '../../lib/lessonBlocks'

export type Unit = { title: string; periods?: number; objectives?: string; lesson_ids?: string[] }
export type Item = {
  id: string; owner_org_id: string; kind: 'program' | 'unit' | 'lesson' | 'material'; title: string; summary: string | null
  subject: string | null; grades: string | null; program: string | null; tags: string[]
  topic_id?: string | null  // chủ đề của bài giảng KDI (191)
  content: {
    // Bài giảng (070): tương tác (lesson = các khối) hoặc slide
    mode?: 'interactive' | 'slides'; lesson?: unknown
    slides?: Slide[]; type?: string; url?: string; units?: Unit[]; path?: string; file_name?: string; size?: number; mime?: string
    // Bài học (065): mục tiêu, số tiết và các thành phần đã có trong kho
    objectives?: string | null; periods?: number | null; plan_ids?: string[]; lesson_ids?: string[]; norm_ids?: string[]; material_ids?: string[]
    // Bộ học liệu 4 thẻ (077): các thẻ đã chốt
    checked?: KitCard[]
  }
  scope: 'children' | 'selected' | 'public'; status: 'draft' | 'published' | 'archived'; version: number
  published_at: string | null; change_note: string | null; updated_at: string
  owner_name?: string | null; owner_type?: string | null
  program_id?: string | null; unit_id?: string | null; usage_rights?: Rights; usage_note?: string | null; custom?: Record<string, unknown> | null
  edu_programs?: { title: string; version_no: number } | null; edu_program_units?: { title: string } | null
  /** Bản sửa chưa phát hành của mục đã phát hành (145) */
  pending?: (Partial<Item> & { targets?: string[]; saved_at?: string }) | null
}
// Truy vấn học liệu kèm chương trình / bài; CSDL chưa có 059 thì quay về truy vấn cũ
export async function selectItems(order: 'updated_at' | 'published_at'): Promise<{ data: Item[] | null; error: { message: string } | null }> {
  const q = async (cols: string) => {
    const r = await supabase.from('library_items').select(cols).order(order, { ascending: false, nullsFirst: false })
    return { data: r.data as unknown as Item[] | null, error: r.error }
  }
  const r = await q('*, owner_name, owner_type, edu_programs(title, version_no), edu_program_units(title)')
  return r.error && /relationship|schema cache|column/i.test(r.error.message) ? q('*, owner_name, owner_type') : r
}
export function ProgLine({ i }: { i: Item }) {
  if (!i.edu_programs) return null
  return <small className="sub">Chương trình: {i.edu_programs.title} (v{i.edu_programs.version_no}){i.edu_program_units ? ` › ${i.edu_program_units.title}` : ''}</small>
}
export type Rights = 'view' | 'use' | 'adapt'
export type Version = { id: string; item_id: string; version: number; title: string; change_note: string | null; published_at: string; content: Item['content'] }
export type ProgOpt = { id: string; title: string; version_no: number; status: string; org_id: string
  ct_code?: string | null; grade_from?: number | null; grade_to?: number | null; main_subject?: string | null }
export type UnitOpt = { id: string; program_id: string; parent_id: string | null; unit_type: 'topic' | 'lesson' | 'session'; seq: number; title: string }
export type Copy = { item_id: string; adopted_version: number; lesson_plan_id: string | null; created_at: string; adopted_by: string | null }

/** Bộ học liệu 5 thẻ của bài học (077, thẻ 05 từ 081). Đủ 5 thẻ chốt mới phát hành. */
export type KitCard = 'info' | 'content' | 'links' | 'norms' | 'bank'
export const KIT: [KitCard, string, string][] = [
  ['info', '01 Thông tin', 'tên, môn, khối, bài trong chương trình, mục tiêu, số tiết'],
  ['content', '02 Nội dung bài học', 'giáo án, bài giảng'],
  ['links', '03 Link tài liệu', 'tài liệu, video, đường dẫn dùng trong bài'],
  ['norms', '04 Định mức vật tư', 'vật tư, công cụ, thiết bị theo nhóm / học sinh'],
  ['bank', '05 Kho hoạt động', 'trò chơi, trắc nghiệm, phiếu học tập, mô phỏng dùng trong bài'],
]
export const kitDone = (c: { checked?: KitCard[] } | null | undefined) => (c?.checked ?? []).filter(k => KIT.some(x => x[0] === k)).length
export const KIND: Record<Item['kind'], [string, string]> = {
  unit: ['Bài học', '◫'], lesson: ['Bài giảng', '▶'], material: ['Học liệu', '◆'], program: ['Chương trình', '▤'],
}
/** Loại tạo mới ở trang Phát hành học liệu; chương trình soạn ở "Chương trình giáo dục" (mục chương trình cũ vẫn xem / sửa được) */
export const NEW_KINDS: Item['kind'][] = ['unit', 'lesson', 'material']
/** Định mức vật tư gắn vào bài học (059) */
export type NormOpt = { id: string; title: string; version_no: number; status: string; org_id: string; owner_name?: string | null }
export function useNormOptions(orgId: string | null) {
  const [norms, setNorms] = useState<NormOpt[]>([])
  useEffect(() => {
    supabase.from('material_norms').select('id, title, version_no, status, org_id, owner_name').order('title').order('version_no', { ascending: false })
      .then(({ data }) => setNorms(((data ?? []) as NormOpt[]).filter(n => n.status === 'published' || n.org_id === orgId)))
  }, [orgId])
  return norms
}
export const MAT_TYPE: Record<string, string> = {
  lesson_plan: 'Giáo án', worksheet: 'Phiếu học tập', image: 'Hình ảnh', video: 'Video', guide: 'Tài liệu hướng dẫn', document: 'Tài liệu', link: 'Đường dẫn',
}
/** Tên loại học liệu theo Danh mục (Thiết lập chung). */
let matNames: Record<string, string> = {}
export function useMatTypes(): [string, string][] {
  const opts = codedCatalog(useSettings(), 'material_type', Object.fromEntries(Object.entries(MAT_TYPE).filter(([k]) => k !== 'lesson_plan')))
  matNames = Object.fromEntries(opts)
  return opts
}
export const matLabel = (k: string) => matNames[k] || MAT_TYPE[k] || k
export const RIGHTS: Record<Rights, [string, string]> = {
  view: ['Chỉ xem', 'warn'], use: ['Được dùng nguyên bản', ''], adapt: ['Được sao chép, chỉnh sửa', 'good'],
}
export function RightsChip({ r }: { r?: Rights | null }) {
  if (!r) return null
  const [label, tone] = RIGHTS[r]
  return <span className={'gpill ' + tone} title="Quyền sử dụng">{label}</span>
}
// Chương trình giáo dục (058) mà đơn vị thấy + các học phần / bài của chúng, để gắn học liệu, định mức
export function useProgramOptions(orgId: string | null) {
  const [programs, setPrograms] = useState<ProgOpt[]>([])
  const [units, setUnits] = useState<UnitOpt[]>([])
  useEffect(() => {
    supabase.from('edu_programs').select('id, title, version_no, status, org_id, ct_code, grade_from, grade_to, main_subject').in('status', ['published', 'draft', 'superseded']).order('title')
      .then(({ data }) => setPrograms(((data as ProgOpt[]) ?? []).filter(p => p.status === 'published' || (p.status === 'draft' && p.org_id === orgId))))
    supabase.from('edu_program_units').select('id, program_id, parent_id, unit_type, seq, title').in('unit_type', ['topic', 'lesson']).order('seq')
      .then(({ data }) => setUnits((data as UnitOpt[]) ?? []))
  }, [orgId])
  return { programs, units }
}
// Chủ đề → bài của một chương trình theo thứ tự cây, kèm thụt lề.
// only: 'topic' = chỉ học phần (gắn bài học), 'lesson' = chỉ bài, ghi kèm học phần (gắn giáo án, bài giảng, học liệu, định mức).
// keep: giá trị đang chọn vẫn hiện dù không thuộc loại được lọc.
export function unitTree(units: UnitOpt[], programId: string | null | undefined, only?: 'topic' | 'lesson', keep?: string | null): { id: string; label: string }[] {
  if (!programId) return []
  const mine = units.filter(u => u.program_id === programId)
  const out: { id: string; label: string }[] = []
  const walk = (parent: string | null, depth: number, path: string[]) => mine.filter(u => u.parent_id === parent).sort((a, b) => a.seq - b.seq).forEach(u => {
    if (!only) out.push({ id: u.id, label: '\u00a0'.repeat(depth * 4) + (u.unit_type === 'topic' ? '' : '· ') + u.title })
    else if (u.unit_type === only || u.id === keep) out.push({ id: u.id, label: only === 'lesson' && path.length ? `${path.join(' › ')} › ${u.title}` : u.title })
    walk(u.id, depth + 1, u.unit_type === 'topic' ? [...path, u.title] : path)
  })
  walk(null, 0, [])
  return out
}
export const progLabel = (p?: ProgOpt | null) => (p ? `${p.title} (v${p.version_no})` : '')
export const SCOPE: Record<Item['scope'], string> = {
  children: 'Tất cả đơn vị trực thuộc', selected: 'Đơn vị được chọn', public: 'Công khai toàn hệ thống',
}
export const STATUS: Record<Item['status'], [string, string, string]> = {
  draft: ['✎', 'Nháp', ''], published: ['✓', 'Đã phát hành', 'good'], archived: ['−', 'Đã thu hồi', 'warn'],
}
export const fmtDate = (d: string | null) => d ? new Date(d).toLocaleDateString('vi-VN') : '—'
export const uid = () => Math.random().toString(36).slice(2, 9)

export function KindChip({ kind }: { kind: Item['kind'] }) {
  const [label, icon] = KIND[kind]
  return <span className={'libkind k-' + kind}><i aria-hidden="true">{icon}</i>{label}</span>
}
export function ProgChip({ p }: { p: string | null }) {
  return p ? <span className="progchip" style={{ background: PROGRAM_COLOR[p], color: '#fff' }} title={trackLabel(p)}>{trackName(p)}</span> : null
}
export function StatusChip({ s }: { s: Item['status'] }) {
  const [icon, label, tone] = STATUS[s]
  return <span className={'gpill ' + tone}><i aria-hidden="true">{icon}</i>{label}</span>
}

// Xem trước nội dung một mục kho
export function ItemPreview({ item, all, canRestore, onRestored, onOpen }: { item: Item; all: Item[]; canRestore?: boolean; onRestored?: () => void; onOpen?: (e: DrawerEntry) => void }) {
  const [i, setI] = useState(0)
  const [play, setPlay] = useState<'player' | 'show' | null>(null)
  const il = item.kind === 'lesson' && item.content.mode === 'interactive' ? asLesson(item.content.lesson) : null
  if (il) {
    const st = lessonStats(il)
    return (
      <div className="libpreview">
        <p><b>Bài giảng tương tác</b> · {st.blocks} khối nội dung · {st.interactive} khối tương tác · khoảng {st.minutes} phút{' '}
          {st.blocks > 0 && <><button type="button" className="linkbtn" onClick={() => setPlay('player')}><Icon n="eye" /> Xem như học sinh</button>{' · '}
            <button type="button" className="linkbtn" onClick={() => setPlay('show')}>▶ Trình chiếu</button></>}</p>
        <LessonOutline lesson={il} ct={item.program} />
        {play === 'player' && <LessonPlayer title={item.title} ct={item.program} lesson={il} onClose={() => setPlay(null)} />}
        {play === 'show' && <LessonShow title={item.title} ct={item.program} lesson={il} onClose={() => setPlay(null)} />}
        <Versions item={item} canRestore={canRestore} onRestored={onRestored} />
      </div>
    )
  }
  if (item.kind === 'lesson') {
    const slides = item.content.slides ?? []
    return (
      <div className="libpreview">
        {(item.content.path || item.content.url) && <p><b>Tệp bài giảng:</b> {item.content.path
          ? <button type="button" className="linkbtn" onClick={() => openFile(item.content.path!)}>{item.content.file_name ?? 'Mở tệp'}{item.content.size ? ` (${fmtSize(item.content.size)})` : ''} ↗</button>
          : <a href={item.content.url} target="_blank" rel="noreferrer">{item.content.url}</a>}</p>}
        {slides.length > 0 && <p><b>{slides.length} slide</b> <button type="button" className="linkbtn" onClick={() => setPlay('show')}>▶ Trình chiếu</button></p>}
        {slides.length > 0 && <SlideView slide={slides[i]} reveal />}
        {play === 'show' && slides.length > 0 && <SlideShow slides={slides} start={i} title={item.title} onClose={() => setPlay(null)} />}
        {slides.length > 1 && (
          <div className="bar small">
            <button type="button" disabled={i === 0} onClick={() => setI(i - 1)}>← Trước</button>
            <small>Slide {i + 1}/{slides.length}</small>
            <button type="button" disabled={i >= slides.length - 1} onClick={() => setI(i + 1)}>Sau →</button>
          </div>
        )}
        <Versions item={item} canRestore={canRestore} onRestored={onRestored} />
      </div>
    )
  }
  if (item.kind === 'material') {
    const plan = item.content.type === 'lesson_plan' ? planOf(item.content as any) : null
    const hasFile = !!(item.content.path || item.content.url)
    return (
      <div className="libpreview">
        {plan && <PlanView plan={plan} />}
        {(!plan || hasFile) && <p><b>{plan ? 'Tệp đính kèm' : MAT_TYPE[item.content.type ?? 'link'] ?? 'Đường dẫn'}:</b> {item.content.path
          ? <button type="button" className="linkbtn" onClick={() => openFile(item.content.path!)}>{item.content.file_name ?? 'Mở tệp'}{item.content.size ? ` (${fmtSize(item.content.size)})` : ''} ↗</button>
          : item.content.url ? <a href={item.content.url} target="_blank" rel="noreferrer">{item.content.url}</a> : <i>chưa có tệp hoặc đường dẫn</i>}</p>}
        {item.usage_rights && <p><b>Quyền sử dụng:</b> <RightsChip r={item.usage_rights} />{item.usage_note ? <small className="sub"> {item.usage_note}</small> : null}</p>}
        <Versions item={item} canRestore={canRestore} onRestored={onRestored} />
      </div>
    )
  }
  if (item.kind === 'unit') return <UnitPreview item={item} all={all} canRestore={canRestore} onRestored={onRestored} onOpen={onOpen} />
  const units = item.content.units ?? []
  return (
    <ol className="libunits">
      {units.map((u, k) => (
        <li key={k}>
          <b>{u.title}</b>{u.periods ? <small> · {u.periods} tiết</small> : null}
          {u.objectives && <p className="sub">{u.objectives}</p>}
          {(u.lesson_ids ?? []).length > 0 && <p className="sub">Bài giảng: {(u.lesson_ids ?? []).map(id => all.find(x => x.id === id)?.title ?? 'bài giảng không còn trong kho').join(' · ')}</p>}
        </li>
      ))}
      {units.length === 0 && <li className="sub">Chưa có chủ đề nào.</li>}
    </ol>
  )
}

type NormView = { id: string; title: string; version_no: number; status?: string; basis?: string; group_size?: number
  material_norm_items?: { id: string; name: string; unit: string | null; qty: number; kind?: string; reusable?: boolean; seq?: number }[] }
const NORM_COLS = 'id, title, version_no, status, basis, group_size, material_norm_items(id, name, unit, qty, kind, reusable, seq)'
function UnitPreview({ item, all, canRestore, onRestored, onOpen }: { item: Item; all: Item[]; canRestore?: boolean; onRestored?: () => void; onOpen?: (e: DrawerEntry) => void }) {
  const c = item.content
  const [norms, setNorms] = useState<NormView[]>([])
  const ids = (c.norm_ids ?? []).join(',')
  useEffect(() => {
    if (!ids) return setNorms([])
    supabase.from('material_norms').select(NORM_COLS).in('id', ids.split(','))
      .then(({ data }) => setNorms((data ?? []) as NormView[]))
  }, [ids])
  // Mỗi thành phần là một dòng bấm được để mở chi tiết của nó
  const group = (label: string, list: string[] | undefined) => (
    <div><b>{label}</b>{(list ?? []).length === 0 ? <small className="sub"> — chưa gắn</small> : (
      <ul className="childlist">{(list ?? []).map(id => {
        const x = all.find(v => v.id === id)
        if (!x) return <li key={id} className="gone">Mục không còn trong kho hoặc chưa được phát hành tới đơn vị</li>
        const sub = [x.kind === 'material' ? MAT_TYPE[x.content.type ?? 'link'] : x.kind === 'lesson' ? (x.content.mode === 'interactive' ? `tương tác · ${lessonStats(asLesson(x.content.lesson)).blocks} khối` : `${(x.content.slides ?? []).length} slide`) : '', x.status === 'draft' ? 'nháp' : `v${x.version}`].filter(Boolean).join(' · ')
        return <li key={id}>{onOpen ? <button type="button" onClick={() => onOpen({ type: 'item', id })}><span>{x.title}</span><small>{sub} ›</small></button> : <span>{x.title}</span>}</li>
      })}</ul>)}</div>)
  // Bài học hiển thị theo 5 thẻ như bài học trong chương trình (Thông tin, Nội dung, Link tài liệu, Định mức vật tư, Kho hoạt động).
  // Thành phần gắn theo cách cũ (giáo án, bài giảng, học liệu, định mức trong kho) hiện thêm ở thẻ tương ứng.
  const hasLinks = [c.plan_ids, c.lesson_ids, c.material_ids].some(l => (l ?? []).length > 0)
  const links = hasLinks ? <div className="libpreview" style={{ marginTop: 12 }}>
    {(c.plan_ids ?? []).length > 0 && group('Giáo án', c.plan_ids)}
    {(c.lesson_ids ?? []).length > 0 && group('Bài giảng', c.lesson_ids)}
    {(c.material_ids ?? []).length > 0 && group('Học liệu khác', c.material_ids)}
  </div> : undefined
  const normList = norms.length ? <div style={{ marginTop: 12 }}><b>Định mức vật tư trong kho</b>
    <ul className="childlist">{norms.map(n => <li key={n.id}>{onOpen
      ? <button type="button" onClick={() => onOpen({ type: 'norm', id: n.id })}><span>{n.title}</span><small>{(n.material_norm_items ?? []).length} vật tư · v{n.version_no} ›</small></button>
      : <span>{n.title} <small className="sub">v{n.version_no}</small></span>}</li>)}</ul></div> : undefined
  const prog = item.edu_programs ? `${item.edu_programs.title} (v${item.edu_programs.version_no})${item.edu_program_units ? ' › ' + item.edu_program_units.title : ''}` : ''
  return (
    <div className="libpreview">
      <Suspense fallback={<p className="sub">Đang tải…</p>}>
        <KitView row={item as never} progLabel={prog} extra={{ links, norms: normList }} />
      </Suspense>
      <Versions item={item} canRestore={canRestore} onRestored={onRestored} />
    </div>
  )
}

/** Chi tiết một định mức vật tư (mở từ bài học) */
function NormDetail({ id }: { id: string }) {
  const [n, setN] = useState<NormView | null | undefined>(undefined)
  useEffect(() => { supabase.from('material_norms').select(NORM_COLS).eq('id', id).maybeSingle().then(({ data }) => setN(data as NormView | null)) }, [id])
  if (n === undefined) return <p className="sub">Đang tải…</p>
  if (!n) return <p className="sub">Không xem được định mức này.</p>
  const basis = n.basis === 'student' ? '1 học sinh' : n.basis === 'product' ? '1 sản phẩm' : `1 nhóm${n.group_size ? ` (${n.group_size} HS)` : ''}`
  const KINDS: Record<string, string> = { supply: 'Vật tư tiêu hao', tool: 'Công cụ', equipment: 'Thiết bị' }
  return (
    <div>
      <p className="sub">v{n.version_no}{n.status === 'draft' ? ' · nháp' : n.status === 'published' ? ' · đang ban hành' : ''} · tính cho {basis}</p>
      <div className="wrap"><table>
        <thead><tr><th>Vật tư</th><th>Loại</th><th>Số lượng</th><th>Dùng lại</th></tr></thead>
        <tbody>{[...(n.material_norm_items ?? [])].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)).map(x => (
          <tr key={x.id}><td>{x.name}</td><td>{KINDS[x.kind ?? ''] ?? ''}</td><td>{x.qty} {x.unit ?? ''}</td><td>{x.reusable ? '✓' : ''}</td></tr>))}
          {(n.material_norm_items ?? []).length === 0 && <tr><td colSpan={4} className="sub">Chưa có vật tư.</td></tr>}</tbody>
      </table></div>
    </div>
  )
}

export type DrawerEntry = { type: 'item' | 'norm'; id: string }
/** Bảng chi tiết bên phải: thông tin mục + các thành phần con bấm vào để xem tiếp (có nút quay lại). */
export function ItemDrawer({ root, all, onClose, actions, canRestore, onRestored }: {
  root: DrawerEntry; all: Item[]; onClose: () => void; actions?: (i: Item) => React.ReactNode; canRestore?: boolean; onRestored?: () => void
}) {
  const [stack, setStack] = useState<DrawerEntry[]>([root])
  useEffect(() => setStack([root]), [root.type, root.id])
  const cur = stack[stack.length - 1]
  const item = cur.type === 'item' ? all.find(x => x.id === cur.id) : undefined
  const label = (e: DrawerEntry) => e.type === 'norm' ? 'Định mức vật tư' : all.find(x => x.id === e.id)?.title ?? '…'
  const open = (e: DrawerEntry) => setStack(s => [...s, e])
  const title = cur.type === 'norm' ? 'Định mức vật tư' : item?.title ?? 'Không tìm thấy mục'
  const libFields = fieldsOf(useSettings(), 'library')
  return (
    <Drawer title={title} onClose={onClose} actions={item && actions ? actions(item) : undefined} onBack={stack.length > 1 ? () => setStack(s => s.slice(0, -1)) : undefined}
      head={stack.length > 1 && <nav className="drawercrumbs">{stack.slice(0, -1).map((e, k) => (
        <span key={k}><button type="button" onClick={() => setStack(s => s.slice(0, k + 1))}>{label(e)}</button> ›</span>))}<span>{cur.type === 'norm' ? 'Định mức vật tư' : item?.title}</span></nav>}>
      {cur.type === 'norm' ? <NormDetail id={cur.id} /> : !item ? <p className="sub">Mục không còn trong kho hoặc chưa được phát hành tới đơn vị.</p> : <>
        <div className="drawermeta"><KindChip kind={item.kind} /><ProgChip p={item.program} />
          {item.kind === 'material' && <small className="sub">{matLabel(item.content.type ?? 'link')}</small>}
          {item.usage_rights && item.usage_rights !== 'adapt' && <RightsChip r={item.usage_rights} />}</div>
        <p className="sub" style={{ margin: '0 0 4px' }}>{[item.owner_name, item.version > 0 ? `v${item.version}` : 'nháp', item.grades && `Khối ${item.grades}`, item.subject, `cập nhật ${fmtDate(item.updated_at)}`].filter(Boolean).join(' · ')}</p>
        {item.edu_programs && <p style={{ margin: '2px 0' }}><ProgLine i={item} /></p>}
        {item.summary && item.summary.trim() !== item.title.trim() && <p>{item.summary}</p>}
        <CustomView fields={libFields} value={item.custom} />
        <ItemPreview key={item.id} item={item} all={all} canRestore={canRestore} onRestored={onRestored} onOpen={open} />
      </>}
    </Drawer>
  )
}

// Lịch sử phiên bản phát hành (059); chủ học liệu khôi phục được bản cũ vào bản đang soạn
export function Versions({ item, canRestore, onRestored }: { item: Item; canRestore?: boolean; onRestored?: () => void }) {
  const [rows, setRows] = useState<Version[] | null>(null)
  const [msg, setMsg] = useState('')
  useEffect(() => {
    supabase.from('library_item_versions').select('id, item_id, version, title, change_note, published_at, content').eq('item_id', item.id)
      .order('version', { ascending: false }).then(({ data }) => setRows((data as Version[]) ?? []))
  }, [item.id, item.version])
  if (!rows || rows.length === 0) return null
  async function restore(v: Version) {
    if (!confirm(`Khôi phục nội dung v${v.version} vào bản đang soạn? Cần phát hành lại để thành phiên bản mới.`)) return
    const { error } = await supabase.rpc('library_restore_version', { p_item: item.id, p_version: v.version })
    if (error) return setMsg(error.message)
    setMsg(`Đã khôi phục v${v.version} thành bản nháp.`); onRestored?.()
  }
  return (
    <div className="libversions">
      <b>Phiên bản</b>
      <table><tbody>{rows.map(v => (
        <tr key={v.id}><td>v{v.version}{v.version === item.version ? <small className="sub"> (hiện tại)</small> : null}</td><td>{fmtDate(v.published_at)}</td>
          <td><small>{v.change_note ?? ''}</small></td>
          <td>{v.content?.path && <button type="button" className="linkbtn" onClick={() => openFile(v.content.path!)}>Mở tệp</button>}
            {canRestore && v.version !== item.version && <button type="button" onClick={() => restore(v)}>Khôi phục</button>}</td></tr>
      ))}</tbody></table>
      {msg && <p className="sub">{msg}</p>}
    </div>
  )
}

// Soạn slide gọn cho bài giảng trong kho (cùng định dạng với trình soạn bài giảng của giáo viên): sửa trực tiếp trên slide
export function SlidesEditor({ slides, onChange, orgId, title, lesson, grades }: { slides: Slide[]; onChange: (s: Slide[]) => void; orgId?: string | null; title?: string
  /** Tên bài học (để đưa hoạt động cùng bài lên trước trong bảng chọn) và khối */
  lesson?: (string | null | undefined)[]; grades?: string | null }) {
  const [selRaw, setSel] = useState(0)
  const sel = Math.max(0, Math.min(selRaw, slides.length - 1))
  const [show, setShow] = useState(false)
  // Bảng chọn hoạt động: 'add' chèn slide mới sau slide đang chọn, 'swap' đổi hoạt động của slide đang chọn
  const [picker, setPicker] = useState<'add' | 'swap' | null>(null)
  const [kho, setKho] = useState<string | null>(null)
  const [actMsg, setActMsg] = useState('')
  const [brand, setBrand] = useState(false)
  const img = useSlideImage(orgId)
  const cur = slides[sel]
  // Hoàn tác / làm lại cho cả bài (chốt 18/12): mỗi bước là bản chụp danh sách slide; key gộp các lần đổi liên tiếp cùng một ô
  const latest = useRef(slides); latest.current = slides
  const H = useRef({ u: [] as Slide[][], r: [] as Slide[][], key: '', t: 0 })
  const [, bump] = useState(0)
  const begin = (key?: string) => { const h = H.current, now = Date.now()
    if (key && key === h.key && now - h.t < 1200) { h.t = now; return }
    h.key = key ?? ''; h.t = now; h.u.push(latest.current); if (h.u.length > 80) h.u.shift(); h.r = []; bump(x => x + 1) }
  const step = (from: Slide[][], to: Slide[][]) => { const p = from.pop(); if (!p) return; to.push(latest.current); H.current.key = ''; onChange(p); bump(x => x + 1) }
  const undo = () => step(H.current.u, H.current.r), redo = () => step(H.current.r, H.current.u)
  const change = (next: Slide[]) => { begin(); onChange(next) }
  const set = (p: Partial<Slide>) => { begin('set:' + Object.keys(p).join()); onChange(slides.map((s, k) => k === sel ? { ...s, ...p } : s)) }
  const replace = (next: Slide) => onChange(latest.current.map(s => s.id === next.id ? next : s))
  // Thêm slide (mẫu hoặc trống) ngay sau slide đang chọn, mang theo bộ nhận diện của bài; bìa / nội dung / nhiệm vụ thành slide tự do
  const add = (s: Omit<Slide, 'id'>) => {
    const at = slides.length ? sel + 1 : 0
    const ns = { ...s, id: uid(), ...(cur?.brand ? { brand: cur.brand } : {}) } as Slide
    change([...slides.slice(0, at), toFree(ns), ...slides.slice(at)]); setSel(at)
  }
  const putImage = async (f: File) => { const id = cur?.id; const url = await img.upload(f); if (!url || !id) return
    change(latest.current.map(s => s.id === id ? { ...s, ...withImage(s, url) } : s)) }
  const canImg = !!orgId
  const isAct = cur?.kind === 'activity'
  const free = !!cur && isFreeKind(cur.kind)
  const pickAct = (a: KhoAct) => {
    if (picker === 'swap' && cur) set({ act: a, title: a.title })
    else add({ kind: 'activity', title: a.title, act: a })
    setPicker(null); setActMsg('')
  }
  // Lấy bản mới nhất trong Kho cho slide hoạt động đang chọn
  const refresh = async () => {
    if (!cur?.act) return
    const id = cur.id, a = await (await import('../teacher/ActivityPicker')).fetchAct(cur.act.id)
    if (!a) return setActMsg('Không tìm thấy hoạt động trong Kho (đã xoá hoặc không có quyền xem). Slide vẫn dùng bản đã chèn.')
    change(latest.current.map(s => s.id === id ? { ...s, act: a, title: s.title === s.act?.title ? a.title : s.title } : s))
    setActMsg(a.updated_at && a.updated_at === cur.act.updated_at ? 'Slide đang dùng bản mới nhất trong Kho.' : 'Đã cập nhật theo bản mới nhất trong Kho.')
  }
  // Đổi loại slide: giữa bìa / nội dung / nhiệm vụ thì giữ nguyên thành phần; sang câu hỏi, video thì về slide theo mẫu
  const changeKind = (k: SlideKind) => {
    if (!cur) return
    if (isFreeKind(k) && cur.els) return set({ kind: k, ...(k === 'task' ? { minutes: cur.minutes ?? 10 } : {}) })
    const { id, kind: _k, title, body, options: _o, answer: _a, url: _u, minutes: _m, els: _e, ...style } = cur
    const ns = { ...newSlide(k), ...style, id, title, body }
    begin(); replace(isFreeKind(k) ? toFree(ns) : ns)
  }
  // Kéo thả hình thu nhỏ để đổi thứ tự (chốt 18/12)
  const [drag, setDrag] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const moveTo = (to: number) => { if (drag === null) return
    const s = [...slides]; const [x] = s.splice(drag, 1); const j = drag < to ? to - 1 : to; s.splice(j, 0, x); change(s); setSel(j); setDrag(null); setOver(null) }
  const swap = (d: -1 | 1) => { const j = sel + d; if (j < 0 || j >= slides.length) return; const s = [...slides]; [s[sel], s[j]] = [s[j], s[sel]]; change(s); setSel(j) }
  const dup = () => { if (!cur) return; change([...slides.slice(0, sel + 1), { ...JSON.parse(JSON.stringify(cur)), id: uid() }, ...slides.slice(sel + 1)]); setSel(sel + 1) }
  const del = () => { if (!cur || !confirm(`Xoá slide ${sel + 1}?`)) return; change(slides.filter((_, k) => k !== sel)); setSel(Math.max(0, sel - 1)) }
  const showBtn = <button type="button" className="primary" onClick={() => setShow(true)}><Icon n="play" size={13} /> Trình chiếu</button>
  // Phần chung cuối cột phải: thao tác với slide, nhận diện cả bài
  const slideOps = <div className="slpk"><small>Slide</small><span className="slbtns">
    <button type="button" disabled={sel === 0} aria-label="Đưa slide lên" title="Đưa lên" onClick={() => swap(-1)}>↑</button>
    <button type="button" disabled={sel >= slides.length - 1} aria-label="Đưa slide xuống" title="Đưa xuống" onClick={() => swap(1)}>↓</button>
    <button type="button" title="Nhân bản slide" onClick={dup}><Icon n="copy" size={14} /> Nhân bản</button>
    <button type="button" title="Xoá slide" aria-label="Xoá slide" onClick={del}><Icon n="trash" size={14} /></button></span></div>
  const deckPart = <>
    <div className="slpall"><small>Cả bài</small>
      <button type="button" className={brand ? 'on' : ''} aria-pressed={brand} onClick={() => setBrand(!brand)}>Nhận diện (logo, màu, chân trang) {brand ? '▴' : '▾'}</button></div>
    {brand && <BrandPanel slides={slides} deckTitle={title} onChange={change} upload={canImg ? img.upload : undefined} busy={img.busy} />}
  </>
  const kindPick = cur && !isAct && <label className="slpk"><small>Loại slide</small><select value={cur.kind} aria-label="Loại slide" onChange={e => changeKind(e.target.value as SlideKind)}>
    {BLANK_KINDS.map(k => <option key={k} value={k}>{SLIDE_KIND[k]}</option>)}</select></label>
  const minutes = cur?.kind === 'task' && <label className="slpk"><small>Thời gian (phút)</small><input type="number" min={1} value={cur.minutes ?? 10} onChange={e => { begin('min'); onChange(slides.map((s, k) => k === sel ? { ...s, minutes: Number(e.target.value) } : s)) }} /></label>
  return (
    <div className="sleditor s3" onPaste={canImg && !free ? e => { const f = clipImage(e); if (f && cur) { e.preventDefault(); putImage(f) } } : undefined}>
      {/* Cột trái: hình thu nhỏ thật của slide, kéo thả đổi thứ tự */}
      <ol className="slthumbs">
        {slides.map((s, k) => (
          <li key={s.id} className={(drag === k ? 'dragging' : '') + (over === k ? ' over' : '')} draggable
            onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(k)); setDrag(k) }} onDragEnd={() => { setDrag(null); setOver(null) }}
            onDragOver={e => { if (drag !== null) { e.preventDefault(); setOver(k) } }} onDrop={e => { e.preventDefault(); moveTo(k) }}>
            <button type="button" className={k === sel ? 'on' : ''} onClick={() => setSel(k)} aria-label={`Slide ${k + 1}: ${s.title || 'Chưa có tiêu đề'}`}>
            <small className="slno">{k + 1}</small><div className="slmini" aria-hidden><SlideView slide={s} n={k + 1} total={slides.length} thumb /></div></button></li>
        ))}
        <li className={over === slides.length ? 'over' : ''} onDragOver={e => { if (drag !== null) { e.preventDefault(); setOver(slides.length) } }} onDrop={e => { e.preventDefault(); moveTo(slides.length) }}>
          <SlideAdd onAdd={add} onAct={() => setPicker('add')} /></li>
      </ol>
      {cur && free ? <FreeStage key={cur.id} slide={cur} setSlide={replace} begin={begin} undo={undo} redo={redo} canUndo={H.current.u.length > 0} canRedo={H.current.r.length > 0}
          upload={canImg ? img.upload : undefined} busy={img.busy} n={sel + 1} total={slides.length} toolsEnd={showBtn}
          aside={bg => <>{kindPick}{minutes}{bg}
            <button type="button" className="linkbtn slapall" onClick={() => change(slides.map(x => ({ ...x, theme: cur.theme, bg: cur.bg })))}>Áp dụng nền này cho mọi slide</button>
            {slideOps}{deckPart}</>} />
      : cur ? <>
        <div className="slform">
          <div className="sltools slbar">
            <button type="button" disabled={!H.current.u.length} title="Hoàn tác (Ctrl+Z)" aria-label="Hoàn tác" onClick={undo}><Icon n="undo" size={15} /></button>
            <button type="button" disabled={!H.current.r.length} title="Làm lại (Ctrl+Y)" aria-label="Làm lại" onClick={redo}><Icon n="redo" size={15} /></button>
            <span className="slbarend">{showBtn}</span>
          </div>
          {img.err && <p className="err" role="alert">{img.err} <button type="button" className="linkbtn" onClick={img.clear}>Đóng</button></p>}
          <SlideView slide={cur} reveal onEdit={set} onImage={canImg ? putImage : undefined} imgBusy={img.busy} n={sel + 1} total={slides.length} />
          <small className="sub slhint">Slide {sel + 1}/{slides.length} · {isAct ? 'học sinh làm hoạt động ngay trên slide khi trình chiếu' : `bấm chữ trên slide để sửa${canImg ? ' · kéo thả hoặc dán (Ctrl+V) ảnh vào slide' : ''}`}</small>
        </div>
        {/* Cột phải: định dạng của slide đang chọn, nhận diện cả bài */}
        <aside className="panel slprops">
          <b>Slide {sel + 1} · {SLIDE_KIND[cur.kind]}</b>
          {isAct ? <div className="khoref">
            <span>Lấy từ Kho hoạt động{cur.act?.label ? ' · ' + cur.act.label : ''}.</span>
            <button type="button" onClick={() => setPicker('swap')}>Đổi hoạt động</button>
            {cur.act && <button type="button" onClick={() => setKho(cur.act!.id)}>Mở trong Kho</button>}
            {cur.act && <button type="button" onClick={refresh} title="Lấy bản mới nhất của hoạt động trong Kho"><Icon n="refresh" size={14} /> Cập nhật theo Kho</button>}
            {actMsg && <p className="sub" role="status">{actMsg}</p>}
          </div> : <>
            {kindPick}
            <SlideFormat slide={cur} onEdit={set} onAll={p => change(slides.map(x => ({ ...x, ...p })))} onImage={canImg ? putImage : undefined} imgBusy={img.busy} />
          </>}
          {slideOps}{deckPart}
        </aside>
      </> : <div className="slform"><p className="sub">Chưa có slide. Bấm “+ Thêm slide” ở cột bên trái để chọn mẫu.</p></div>}
      {free && img.err && <p className="err slerr" role="alert">{img.err} <button type="button" className="linkbtn" onClick={img.clear}>Đóng</button></p>}
      {show && <SlideShow slides={slides} start={sel} title={title} onClose={() => setShow(false)} />}
      {picker && <Suspense fallback={null}><ActivityPicker lesson={lesson ?? [title]} grades={grades} current={picker === 'swap' ? cur?.act?.id : undefined}
        action={picker === 'swap' ? `Đổi hoạt động slide ${sel + 1}` : slides.length ? `Chèn vào sau slide ${sel + 1}` : 'Chèn slide hoạt động'} onPick={pickAct} onClose={() => setPicker(null)} /></Suspense>}
      {kho && <Suspense fallback={null}><KhoOpen id={kho} orgId={orgId ?? null} onClose={() => { setKho(null); refresh() }} /></Suspense>}
    </div>
  )
}

/** Phát hành một mục kho học liệu từ trang chi tiết (08/12): bản nháp → phát hành; đã phát hành mà có bản sửa (145) → áp bản sửa rồi
 *  phát hành phiên bản mới. Trả lỗi (chuỗi) hoặc undefined; '' = người dùng huỷ ở ô ghi chú. */
export async function publishLibItem(item: Item): Promise<string | undefined> {
  const note = item.version > 0 ? prompt('Ghi chú cho bản cập nhật (trường đã dùng sẽ thấy):', '') : null
  if (note === null && item.version > 0) return ''
  if (item.status === 'published' && item.pending) {
    const { targets, saved_at: _s, ...rest } = item.pending
    const u = await supabase.from('library_items').update({ ...rest, pending: null }).eq('id', item.id).select('id')
    if (u.error) return u.error.message
    if (!u.data?.length) return 'Chưa phát hành được: tài khoản không có quyền sửa bài này.'
    await supabase.from('library_targets').delete().eq('item_id', item.id)
    if ((rest.scope ?? item.scope) === 'selected' && targets?.length) {
      const t = await supabase.from('library_targets').insert(targets.map(org_id => ({ item_id: item.id, org_id })))
      if (t.error) return t.error.message
    }
  }
  const p = await supabase.rpc('library_publish', { p_item: item.id, p_note: note })
  return p.error?.message
}
