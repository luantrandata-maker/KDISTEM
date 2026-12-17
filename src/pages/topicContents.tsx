import { Icon } from '../components/Icon'
import React, { Fragment, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTeach } from '../lib/teach'
import { SheetAssign } from './teacher/SheetAssign'
import { supabase } from '../lib/supabase'
import { FILE_BUCKET, MAX_FILE_MB, fileUrl, openFile, uploadLearningFile } from '../lib/files'
import { readKitFile, type KitDraft, type KitStep } from '../lib/kitImport'
import type { MaterialGroup, ProgramModule, ProgramTopic } from '../lib/programFrame'
import { useStemTracks } from '../lib/stemTracks'
import { publishCheck, useTopicReview } from '../lib/topicReview'
import { useInputGuard } from '../lib/leaveGuard'
import { STAGE_LABEL, STAGE_TONE, STATUS_LABEL, TOPIC_KINDS, reloadTopicParts, topicDrafting, topicStatus, type TopicStage } from '../lib/topicParts'
import { fmtDay, yearLabel } from '../lib/schoolPackages'
import { ChangesTable, NextBanner, PublishPanel, VER_COLS, fixText, fmtAt, groupVers, snapLabel, type TopicVer } from './topicVersions'
import { StatusSwitch, type StatusStep } from '../components/StatusSwitch'
import { TopicForm, TopicOverview } from './topicInfo'
import { embedUrl } from './elearning/common'
import { RowMenu } from '../components/ProTools'
import { LessonShow, asLesson } from '../lib/lessonBlocks'

// 6 nội dung của chủ đề (164, 165): mỗi tab là danh sách mục. Bấm vào mục để xem ngay trên trang (Word, PowerPoint, PDF, ảnh,
// link Google Drive / Docs / YouTube). Kế hoạch giảng dạy, bài giảng tách tự động từ file Word / PowerPoint (lấy luôn vật tư,
// phiếu học tập, yêu cầu cần đạt). Bài kiểm tra: tải file, dán link hoặc chọn đề có sẵn. KDI thêm, sửa, xoá; người khác chỉ xem.

export { TOPIC_KINDS }
type Kind = typeof TOPIC_KINDS[number]['key']
const kindLabel = (k: Kind) => TOPIC_KINDS.find(x => x.key === k)!.label
const PER: Record<string, string> = { product: '1 sản phẩm', student: 'Học sinh', group: 'Nhóm', class: 'Lớp' }
// Cột "Cả lớp" ở Vật tư: tạm tính lớp 35 học sinh, nhóm 5 em (1 sản phẩm = 1 nhóm)
const CLASS_N = 35, GROUP_N = 5, MAT_SHOW = 6, STEP_SHOW = 10
const fmtN = (n: number) => Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ',')
const classQty = (i: { qty: number | null; per: string | null }) => i.qty == null || !i.per ? null
  : Number(i.qty) * (i.per === 'student' ? CLASS_N : i.per === 'class' ? 1 : Math.ceil(CLASS_N / GROUP_N))
const ACCEPT: Partial<Record<Kind, string>> = { plan: '.docx,.doc,.pdf', lecture: '.pptx,.ppt,.pdf' }

type TextPart = { title: string; body: string }
type Content = { steps?: KitStep[]; sections?: Record<string, string>; slides?: string[]; parts?: TextPart[]; reusable?: boolean } | null
export type TopicItem = {
  id: string; topic_id: string; kind: Kind; seq: number; title: string; detail: string; url: string | null
  file_path: string | null; file_name: string | null; material_group_id: string | null; qty: number | null; unit: string | null; per: string | null
  exam_id: string | null; content: Content
}
type Draft = Omit<TopicItem, 'id'> & { id?: string }
type Exam = { id: string; title: string; subject: string | null; grade: number | null; mode: string; question_ids: string[]; criteria: { count?: number } | null; duration_min: number | null; status: string }

const errText = (m: string) => (/schema cache|does not exist|column/i.test(m) ? 'Hãy tải lại trang; nếu vẫn lỗi thì chạy migration 164–165 trên Supabase.'
  : /row-level|42501|permission/i.test(m) ? 'Chỉ KDI sửa được nội dung chủ đề.' : m)
const ext = (n: string | null) => (n ?? '').split('.').pop()!.toLowerCase()
const examQs = (e: Exam) => (e.mode === 'fixed' ? e.question_ids.length : e.criteria?.count ?? 0)
const examMeta = (e: Exam) => [examQs(e) ? `${examQs(e)} câu` : '', e.duration_min ? `${e.duration_min} phút` : '', e.status === 'draft' ? 'Nháp' : ''].filter(Boolean).join(' · ')

async function platformOrg() { const { data } = await supabase.rpc('platform_org_id'); return data as string }
async function uploadTopicFile(file: File) {
  if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`Tệp ${(file.size / 1048576).toFixed(0)} MB, lớn hơn ${MAX_FILE_MB} MB: hãy đưa lên Google Drive rồi dán link.`)
  return uploadLearningFile(await platformOrg(), 'program-topics', file)
}

// ----- Khung xem tệp / link ngay trên trang -----
function viewSrc(i: TopicItem, signed: string | null): { src: string; full: string; img?: boolean } | null {
  if (i.file_path && signed) {
    const e = ext(i.file_name ?? i.file_path)
    if (['docx', 'doc', 'pptx', 'ppt', 'xlsx', 'xls'].includes(e)) {
      const u = encodeURIComponent(signed)
      return { src: `https://view.officeapps.live.com/op/embed.aspx?src=${u}`, full: `https://view.officeapps.live.com/op/view.aspx?src=${u}` }
    }
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(e)) return { src: signed, full: signed, img: true }
    if (['pdf', 'mp4', 'webm', 'mp3', 'txt'].includes(e)) return { src: signed, full: signed }
    return null
  }
  if (i.url) {
    const g = i.url.match(/docs\.google\.com\/(document|presentation|spreadsheets|forms)\/d\/([\w-]+)/)
    if (g) return { src: `https://docs.google.com/${g[1]}/d/${g[2]}/${g[1] === 'forms' ? 'viewform?embedded=true' : 'preview'}`, full: i.url }
    const em = embedUrl(i.url)
    if (em) return { src: em, full: i.url }
  }
  return null
}

export function Viewer({ item }: { item: TopicItem }) {
  const [signed, setSigned] = useState<string | null>(null)
  const [ready, setReady] = useState(!item.file_path)
  useEffect(() => { if (item.file_path) fileUrl(item.file_path).then(u => { setSigned(u); setReady(true) }) }, [item.file_path])
  if (!ready) return <p className="sub">Đang mở tệp…</p>
  const v = viewSrc(item, signed)
  if (!v) return <p className="sub">Không xem trước được loại tệp này trên trang. {item.file_path || item.url ? 'Hãy bấm Tải về / Mở link.' : ''}</p>
  return <div style={{ marginTop: 10 }}>
    {v.img ? <img src={v.src} alt={item.title} style={{ maxWidth: '100%', borderRadius: 6, border: '1px solid var(--line)' }} />
      : <iframe title={item.title} src={v.src} allowFullScreen style={{ width: '100%', height: '70vh', minHeight: 380, border: '1px solid var(--line)', borderRadius: 6, background: '#fff' }} />}
    <div style={{ marginTop: 6 }}><a href={v.full} target="_blank" rel="noopener noreferrer">{ext(item.file_name) === 'pptx' || /presentation/.test(item.url ?? '') ? 'Trình chiếu' : 'Toàn màn hình'} ↗</a>
      {item.file_path && /^(docx|doc|pptx|ppt|xlsx|xls)$/.test(ext(item.file_name)) && <span className="sub"> · Tệp Office lớn hơn 10 MB có thể không xem trước được, hãy Tải về.</span>}</div>
  </div>
}

/** Tệp / link bài giảng chiếu trong màn Dạy trên lớp (230): vừa khung, không có dòng link bên dưới */
export function LectureFile({ item }: { item: TopicItem }) {
  const [signed, setSigned] = useState<string | null>(null), [ready, setReady] = useState(!item.file_path)
  useEffect(() => { if (item.file_path) fileUrl(item.file_path).then(u => { setSigned(u); setReady(true) }) }, [item.file_path])
  if (!ready) return <div className="slide empty">Đang mở tệp…</div>
  const v = viewSrc(item, signed)
  if (v) return v.img ? <img className="lvfile" src={v.src} alt={item.title} /> : <iframe className="lvfile" title={item.title} src={v.src} allowFullScreen />
  const href = item.file_path ? signed : item.url
  return <div className="slide title"><h2>{item.title}</h2>{href ? <div className="slidebody"><p>Tệp hoặc link này không chiếu được trong trang.</p><p><a href={href} target="_blank" rel="noopener noreferrer" style={{ color: '#fff' }}>Mở ở tab mới ↗</a></p></div>
    : <div className="slidebody"><p>{item.detail || 'Chưa gắn tệp hoặc link.'}</p></div>}</div>
}

/** Bảng hoạt động: nhóm theo Buổi (có tổng phút), dài quá thì thu gọn */
export function Steps({ steps }: { steps: KitStep[] }) {
  const [all, setAll] = useState(steps.length <= STEP_SHOW)
  const shown = all ? steps : steps.slice(0, STEP_SHOW - 2)
  const sum = (p?: string) => steps.filter(x => (x.phase ?? '') === (p ?? '')).reduce((a, b) => a + (Number(b.minutes) || 0), 0)
  let last: string | undefined = '\u0000'
  return <div className="wrap" style={{ marginTop: 8 }}><table className="slt ttdense tcsteps" style={{ width: '100%' }}>
    <thead><tr><th style={{ width: 44 }}>#</th><th>Hoạt động</th><th style={{ width: 70, textAlign: 'right' }}>Phút</th></tr></thead>
    <tbody>{shown.map((s, k) => { const p = s.phase ?? '', head = p !== last ? (last = p, p) : null
      return <React.Fragment key={k}>
        {head !== null && head && <tr className="tcphase"><td colSpan={3}>{head}{sum(head) ? <span> · {sum(head)} phút</span> : null}</td></tr>}
        <tr><td>{k + 1}</td><td>{s.title}{s.goal && <div className="sub">Mục tiêu: {s.goal}</div>}</td><td style={{ textAlign: 'right' }}>{s.minutes ?? ''}</td></tr>
      </React.Fragment> })}</tbody>
  </table>
  {steps.length > STEP_SHOW && <button type="button" className="linkbtn tcmore" onClick={() => setAll(!all)}>{all ? 'Thu gọn ▴' : `Xem thêm ${steps.length - shown.length} hoạt động ▾`}</button>}</div>
}

const Q_KIND: Record<string, string> = { single: 'Một đáp án', multi: 'Nhiều đáp án', truefalse: 'Đúng / Sai' }
const Q_LEVEL: Record<string, string> = { nhan_biet: 'Nhận biết', thong_hieu: 'Thông hiểu', van_dung: 'Vận dụng', van_dung_cao: 'Vận dụng cao' }
export function ExamView({ id }: { id: string }) {
  type Q = { id: string; stem: string; kind: string; level: string }
  const [qs, setQs] = useState<Q[] | null>(null)
  const [e, setE] = useState<Exam | null | undefined>(undefined)
  useEffect(() => {
    supabase.from('practice_exams').select('id,title,subject,grade,mode,question_ids,criteria,duration_min,status').eq('id', id).maybeSingle().then(({ data }) => {
      const x = data as Exam | null; setE(x)
      if (x?.mode === 'fixed' && x.question_ids.length) supabase.from('question_bank').select('id,stem,kind,level').in('id', x.question_ids).then(({ data: q }) =>
        setQs(x.question_ids.map(i => (q ?? []).find((r: { id: string }) => r.id === i)).filter(Boolean) as Q[]))
    })
  }, [id])
  if (e === undefined) return <p className="sub">Đang mở đề…</p>
  if (!e) return <p className="sub">Không mở được đề (đề đã xoá hoặc chưa được chia sẻ cho đơn vị của anh/chị).</p>
  return <div style={{ marginTop: 8 }}>
    <p className="sub" style={{ margin: 0 }}>{[e.subject, e.grade ? 'Khối ' + e.grade : '', examMeta(e), e.mode === 'random' ? 'Rút ngẫu nhiên từ Ngân hàng câu hỏi' : ''].filter(Boolean).join(' · ')}</p>
    {qs && qs.length > 0 && <div className="tcexstat">{Object.entries(Q_LEVEL).map(([k, l]) => { const n = qs.filter(q => q.level === k).length
      return n ? <span key={k}><b>{n}</b> {l.toLowerCase()}</span> : null })}</div>}
    {/* Bảng câu hỏi gọn: hiện khoảng 10 câu, còn lại cuộn trong khung (tiêu đề cột đứng yên) */}
    {qs && <div className="wrap tcexq" style={{ marginTop: 8 }}><table className="slt ttdense" style={{ width: '100%' }}>
      <thead><tr><th style={{ width: 44 }}>#</th><th>Câu hỏi</th><th style={{ width: 120 }}>Loại</th><th style={{ width: 120 }}>Mức độ</th></tr></thead>
      <tbody>{qs.map((q, k) => <tr key={q.id + k}><td>{k + 1}</td><td style={{ whiteSpace: 'normal' }}>{q.stem}</td><td>{Q_KIND[q.kind] ?? q.kind}</td><td>{Q_LEVEL[q.level] ?? q.level}</td></tr>)}</tbody>
    </table></div>}
    {qs && qs.length > 10 && <p className="sub tcexqn">{qs.length} câu · cuộn trong bảng để xem hết</p>}
  </div>
}

/** Mở mục ở tab mới: link mở thẳng; tệp Word / PowerPoint / Excel mở bằng trình xem Office, tệp khác (PDF, ảnh…) mở link tải có hạn */
async function openItem(i: TopicItem) {
  if (!i.file_path) { if (i.url) window.open(i.url, '_blank', 'noopener,noreferrer'); return }
  const w = window.open('', '_blank')   // mở tab ngay khi bấm để trình duyệt không chặn, rồi mới gán địa chỉ
  const u = await fileUrl(i.file_path)
  if (!u || !w) { w?.close(); alert('Không mở được tệp (không có quyền hoặc tệp đã bị xoá).'); return }
  w.opener = null
  w.location.href = OFFICE.includes(ext(i.file_name ?? i.file_path)) ? `https://view.officeapps.live.com/op/view.aspx?src=${encodeURIComponent(u)}` : u
}
const OFFICE = ['docx', 'doc', 'pptx', 'ppt', 'xlsx', 'xls']
const FTAG: Record<string, string> = { docx: 'WORD', doc: 'WORD', pptx: 'POWERPOINT', ppt: 'POWERPOINT', xlsx: 'EXCEL', xls: 'EXCEL', pdf: 'PDF' }

/** Danh sách hoạt động của giáo án (trang chủ đề): nhóm theo Buổi, có số phút từng buổi và tổng; dài quá thì thu gọn */
function StepList({ steps }: { steps: KitStep[] }) {
  const [all, setAll] = useState(steps.length <= STEP_SHOW)
  const shown = all ? steps : steps.slice(0, STEP_SHOW - 2)
  const mins = (x: KitStep[]) => x.reduce((a, b) => a + (Number(b.minutes) || 0), 0)
  const total = mins(steps)
  let last: string | undefined = '\u0000'
  return <div className="tcsl">
    {shown.map((s, k) => { const p = s.phase ?? '', head = p !== last ? (last = p, p) : null, m = mins(steps.filter(x => (x.phase ?? '') === p))
      return <Fragment key={k}>
        {head && <div className="tcslph">{head}{m ? ` · ${m} phút` : ''}</div>}
        <div className="tcslr"><span className="tcslno">{k + 1}</span><span className="tcslt">{s.title}{s.goal && <small>{s.goal}</small>}</span>
          <span className="tcslm">{s.minutes != null && String(s.minutes) !== '' ? `${s.minutes} phút` : ''}</span></div>
      </Fragment> })}
    {steps.length > STEP_SHOW && <button type="button" className="linkbtn tcmore" onClick={() => setAll(!all)}>{all ? 'Thu gọn ▴' : `Xem thêm ${steps.length - shown.length} hoạt động ▾`}</button>}
    {all && total > 0 && <div className="tcslph tcsltot"><span>Tổng</span><span>{total} phút</span></div>}
  </div>
}

// Phiên bản chủ đề (194–196): bảng chính là bản đang dùng; KDI sửa chủ đề đã ban hành thì sửa ở bản nháp, rồi Ban hành thành
// cập nhật phiên bản đang dùng (sửa nhỏ, số không đổi) hoặc phiên bản mới (2, 3; áp dụng ngay hoặc từ năm học sau). Xem topicVersions.tsx
type Review = { sent_by: string | null; sent_by_name: string; sent_at: string; returned_by_name: string; returned_at: string | null; note: string }
const LIVE_ITEMS = 'program_topic_items', DRAFT_ITEMS = 'program_topic_draft_items'

export function TopicContents({ topic, admin, onTopicChanged, module }: { topic: ProgramTopic; admin: boolean; onTopicChanged?: (t?: ProgramTopic) => void
  /** Học phần của chủ đề (trang gọi đã có thì truyền vào, không thì tự tải) */
  module?: ProgramModule }) {
  const topicId = topic.id
  const teach = useTeach()   // chỉ có ở cổng Giáo viên: nút Dạy trên lớp ở mục Bài giảng (230)
  const teachBtn = (s: { libraryId?: string; itemId?: string }) => teach && !admin && <button type="button" className="tcteach" onClick={e => { e.stopPropagation(); teach({ topicId, topicTitle: topic.title, ...s }) }}>Dạy trên lớp</button>
  // Thông tin chung: bấm ✎ để sửa ngay tại chỗ; lưu xong tải lại chủ đề để phần xem cập nhật (kể cả trang gọi không tải lại)
  const [t, setT] = useState(topic)
  // Trang gọi tải lại danh sách (cùng chủ đề) thì giữ nguyên chế độ sửa; chỉ đổi sang chủ đề khác mới về chế độ xem
  useEffect(() => { setT(topic) }, [topic])
  useEffect(() => { setInfoEdit(false) }, [topicId])
  const [mod, setMod] = useState<ProgramModule | undefined>(module)
  useEffect(() => {
    if (module) { setMod(module); return }
    supabase.from('program_modules').select('*').eq('id', topic.module_id).maybeSingle().then(({ data }) => setMod((data ?? undefined) as ProgramModule | undefined))
  }, [module, topic.module_id])
  const { byCode } = useStemTracks()
  const track = mod ? byCode[mod.track_code] : undefined
  // Chế độ xem / chỉnh sửa (v72): mặc định chỉ xem; KDI bấm "Chỉnh sửa" trên đầu ngăn thì Thông tin chung thành form và 6 mục hiện ＋ ⋮.
  // Lưu / Huỷ trên đầu ngăn dùng cho Thông tin chung; thêm, sửa, xoá trong 6 mục lưu ngay từng lần.
  const [infoEdit, setInfoEdit] = useState(false)
  const saveRef = useRef<(() => void) | null>(null)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  useEffect(() => { setSlot(wrapRef.current?.closest('.drawer')?.querySelector<HTMLElement>('.drawerslot') ?? null) }, [])
  const refetch = async () => {
    const { data } = await supabase.from('program_topics').select('*').eq('id', topicId).maybeSingle()
    if (data) { setT(data as ProgramTopic); onTopicChanged?.(data as ProgramTopic) }
  }
  const infoSaved = () => { setInfoEdit(false); setEdit(null); setAsk(false); refetch() }
  // Phiên bản: drafting = KDI đang soạn phiên bản mới; dmeta = thông tin chung của bản nháp; snap = đang xem lại một phiên bản cũ
  const drafting = admin && topicDrafting(t)
  const live = t.live_version ?? null, liveMinor = t.live_minor ?? 0
  const [pub, setPub] = useState(false)            // khung Ban hành đang mở
  const [chg, setChg] = useState<string | null>(null)   // phiên bản đang mở bảng thay đổi ('c2') hoặc lịch sử sửa ('h2')
  const tbl = drafting ? DRAFT_ITEMS : LIVE_ITEMS
  const [dmeta, setDmeta] = useState<Partial<ProgramTopic> | null>(null)
  const [vers, setVers] = useState<TopicVer[]>([])
  const [snap, setSnap] = useState<TopicVer | null>(null)
  useEffect(() => {
    setDmeta(null)
    if (drafting) supabase.from('program_topic_drafts').select('*').eq('topic_id', topicId).maybeSingle().then(({ data }) => setDmeta((data ?? null) as Partial<ProgramTopic> | null))
  }, [topicId, drafting, t.version, t.updated_at])
  useEffect(() => {
    setSnap(null)
    if (admin && live != null) supabase.from('program_topic_versions').select(VER_COLS).eq('topic_id', topicId)
      .order('version', { ascending: false }).order('minor', { ascending: false }).then(({ data }) => setVers((data ?? []) as unknown as TopicVer[]))
    else setVers([])
  }, [topicId, admin, live, liveMinor, t.next_version])
  const [items, setItems] = useState<TopicItem[]>([])
  const [groups, setGroups] = useState<MaterialGroup[]>([])
  const [kind, setKind] = useState<Kind>('plan')
  const [edit, setEdit] = useState<Draft | null>(null)
  // Bấm "+ Thêm" khi tab đã có nội dung (kế hoạch, bài giảng, phiếu): hỏi sửa bản đang có hay thêm bản mới
  const [ask, setAsk] = useState(false)
  const [editMode, setEditMode] = useState<Mode | undefined>()
  // Sửa một bản đã có hoạt động / các phần (vd. giáo án tách từ Word): mở thẳng bảng Nhập trực tiếp để sửa nội dung
  const editItem = (i: TopicItem, m?: Mode) => { setAsk(false); setEditMode(m ?? (MANUAL.includes(i.kind) && (i.content?.steps?.length || i.content?.parts?.length) ? 'manual' : undefined)); setEdit(i) }
  const [openId, setOpenId] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [more, setMore] = useState<Record<string, boolean>>({})
  const [cur, setCur] = useState('ov')
  const wrapRef = useRef<HTMLDivElement>(null)
  const secRefs = useRef<Record<string, HTMLElement | null>>({})
  const lock = useRef(0)   // vừa bấm mục lục: giữ mục được bấm, không để cuộn mượt đổi màu giữa chừng
  // Mục lục tô mục đang xem: mục cuối cùng có đầu đã cuộn qua mép trên khung cuộn (ngăn bên phải hoặc cả trang)
  useEffect(() => {
    const root = wrapRef.current?.closest('.drawerbody') as HTMLElement | null
    const target: HTMLElement | Window = root ?? window
    const on = () => {
      if (Date.now() < lock.current) return
      const top = (root?.getBoundingClientRect().top ?? 0) + 90
      let c = 'ov'
      for (const [k, el] of Object.entries(secRefs.current)) if (el && el.getBoundingClientRect().top <= top) c = k
      const end = root ? root.scrollTop + root.clientHeight >= root.scrollHeight - 4 : window.innerHeight + window.scrollY >= document.body.scrollHeight - 4
      setCur(end ? (secRefs.current.ver ? 'ver' : 'resource') : c)
    }
    target.addEventListener('scroll', on, { passive: true }); on()
    return () => target.removeEventListener('scroll', on)
  }, [importing])
  // Duyệt trước khi ban hành (198): người soạn Gửi duyệt / Rút lại; người duyệt Trả lại (kèm lý do) / Duyệt & ban hành. Chờ duyệt thì khoá sửa
  const { info: rvInfo, can } = useTopicReview(admin)
  const waiting = admin && t.active && t.review === 'pending'
  const [rv, setRv] = useState<Review | null>(null)
  const [ret, setRet] = useState<string | null>(null)   // đang nhập lý do trả lại
  useEffect(() => { setRv(null); setRet(null)
    if (admin && t.review) supabase.from('topic_reviews').select('*').eq('topic_id', topicId).maybeSingle().then(({ data }) => setRv((data ?? null) as Review | null)) }, [topicId, admin, t.review, t.updated_at])
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const reload = () => supabase.from(tbl).select('*').eq('topic_id', topicId).order('seq')
    .then(({ data, error }) => { setItems((data ?? []) as TopicItem[]); setMsg(error ? errText(error.message) : '') })
  useEffect(() => { setEdit(null); setAsk(false); setImporting(false); setOpenId(null); reload() }, [topicId, tbl])
  // Bài giảng tương tác KDI gắn chủ đề này (191): hiện chung mục Bài giảng, cạnh file PowerPoint
  type TLesson = { id: string; title: string; status: string; program: string | null; content: any }
  const [ilessons, setIlessons] = useState<TLesson[]>([])
  const [showIl, setShowIl] = useState<TLesson | null>(null)   // 16/12: bấm bài giảng tương tác thì mở trình chiếu (trước đây chỉ là chữ, không mở được)
  useEffect(() => { supabase.from('library_items').select('id, title, status, program, content').eq('kind', 'lesson').eq('topic_id', topicId)
    .then(({ data }) => setIlessons(((data ?? []) as TLesson[]).filter(x => admin || x.status === 'published'))) }, [topicId, admin])
  useEffect(() => { supabase.from('material_groups').select('*').eq('active', true).order('sort').then(({ data }) => setGroups((data ?? []) as MaterialGroup[])) }, [])

  const gName = (id: string | null) => groups.find(g => g.id === id)?.name ?? ''
  const nextSeq = (k: Kind) => items.filter(i => i.kind === k).reduce((s, i) => Math.max(s, i.seq), 0) + 1
  const blank = (kind: Kind): Draft => ({ topic_id: topicId, kind, seq: nextSeq(kind), title: '', detail: '', url: null, file_path: null, file_name: null,
    material_group_id: null, qty: null, unit: null, per: kind === 'material' ? 'product' : null, exam_id: null, content: null })
  const planFile = items.find(i => i.kind === 'plan' && i.file_path && /^docx$/.test(ext(i.file_name)))

  async function del(i: TopicItem) {
    if (!confirm(`Xoá "${i.title}"?`)) return
    const { error } = await supabase.from(tbl).delete().eq('id', i.id)
    if (error) return setMsg(errText(error.message)); reload(); reloadTopicParts()
  }
  async function refetchMaterials() {
    if (!planFile?.file_path) return
    setBusy(true); setMsg('')
    try {
      const { data, error } = await supabase.storage.from(FILE_BUCKET).download(planFile.file_path)
      if (error || !data) throw new Error('Không tải được file giáo án.')
      const d = await readKitFile(new File([data], planFile.file_name ?? 'giao-an.docx'))
      if (!d.norms.rows.length) throw new Error('Không tìm thấy vật tư trong file giáo án.')
      const old = items.filter(i => i.kind === 'material')
      if (!confirm(`Thay ${old.length} dòng vật tư hiện có bằng ${d.norms.rows.length} dòng lấy từ "${planFile.file_name}"?`)) { setBusy(false); return }
      if (old.length) { const r = await supabase.from(tbl).delete().in('id', old.map(i => i.id)); if (r.error) throw new Error(errText(r.error.message)) }
      const r = await supabase.from(tbl).insert(materialRows(d, topicId, 1)); if (r.error) throw new Error(errText(r.error.message))
      reload(); reloadTopicParts()
    } catch (e) { setMsg((e as Error).message) }
    setBusy(false)
  }

  // Nội dung đang hiện: phiên bản cũ đang xem lại > bản nháp (KDI) > bản đang dùng
  const tv: ProgramTopic = snap ? { ...t, ...snap.meta } : drafting && dmeta ? { ...t, ...dmeta, id: t.id } : t
  const shown = snap ? snap.items as unknown as TopicItem[] : items
  // Trường, Sở chưa đọc được nội dung chủ đề KDI chưa ban hành (224)
  if (!admin && !t.released) return <div className="pkgnocontent"><b>{t.title}</b><span className="sub">K{t.grade} · {t.periods} tiết</span>
    <p className="tcverban"><span>Học liệu sẽ có khi KDI ban hành.</span></p></div>
  if (importing) return <div style={{ marginTop: 16 }}>
    <TopicImport topic={tv} items={items} tbl={tbl} toDraft={drafting} onClose={() => setImporting(false)} onDone={k => { setImporting(false); setKind(k); reload(); reloadTopicParts(); onTopicChanged?.() }} />
  </div>

  // Một trang cuộn (v71): khung Thông tin chung ở đầu, bên dưới một khung "Nội dung dạy học" gồm 6 mục liền nhau. Cột trái là mục lục
  // đứng yên, bấm để nhảy tới mục, cuộn tới đâu tô xanh tới đó. Thẻ tệp / link bấm vào là mở tab mới, không mở sẵn trong trang.
  // Mỗi mục chỉ có nút ＋ (thêm) và ⋮ (tách từ Word / PowerPoint, lấy lại vật tư…); người không phải KDI không thấy nút nào.
  const ofKind = (k: Kind) => shown.filter(i => i.kind === k)
  const goto = (id: string) => { lock.current = Date.now() + 900; setCur(id); secRefs.current[id]?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const addTo = (k: Kind) => { setKind(k); setEditMode(undefined); setOpenId(null); if (MANUAL.includes(k) && ofKind(k).length) { setEdit(null); setAsk(true) } else { setAsk(false); setEdit(blank(k)) } }
  const startImport = () => { setEdit(null); setAsk(false); setImporting(true) }
  const extra = (k: Kind) => [
    // Tách từ file chỉ dùng lần đầu: mục đã có nội dung thì ẩn (sửa tiếp bằng ⋮ Sửa trên thẻ)
    ...(k === 'plan' && !ofKind('plan').length ? [{ label: 'Tách từ giáo án Word', onClick: startImport }] : []),
    ...(k === 'lecture' && !ofKind('lecture').length ? [{ label: 'Tách từ bài giảng PowerPoint', onClick: startImport }] : []),
    ...(k === 'material' && planFile ? [{ label: 'Lấy lại vật tư từ giáo án', onClick: refetchMaterials }] : []),
  ]
  const summary = (k: Kind): string => {
    const l = ofKind(k)
    if (k === 'material' && busy) return 'Đang đọc giáo án…'
    if (k === 'lecture' && ilessons.length) return [l.length && `${l.length} tệp`, `${ilessons.length} bài tương tác`].filter(Boolean).join(' · ')
    if (!l.length) return 'Chưa có'
    if (k === 'material') return `${l.length} loại · cả lớp tính theo lớp ${CLASS_N} học sinh, nhóm ${GROUP_N} em`
    if (k === 'plan' && l.length === 1) { const st = l[0].content?.steps ?? []; const m = st.reduce((x, y) => x + (Number(y.minutes) || 0), 0)
      return [l[0].title, st.length ? `${st.length} hoạt động` : '', m ? `${m} phút` : ''].filter(Boolean).join(' · ') }
    if (l.length === 1) return l[0].title
    return `${l.length} bản`
  }
  const fileTag = (i: TopicItem) => i.exam_id ? 'LÀM TRÊN MÁY' : i.file_path ? FTAG[ext(i.file_name ?? i.file_path)] ?? ext(i.file_name ?? i.file_path).toUpperCase() : i.url ? 'LINK' : ''
  const partList = (i: TopicItem) => !!i.content?.parts?.length && <div style={{ display: 'grid', gap: 10, marginTop: 6 }}>{i.content.parts.map((x, k) => <section key={k}>
    {x.title && <h4 style={{ margin: '0 0 4px' }}>{x.title}</h4>}<p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{x.body}</p></section>)}</div>
  const itemCard = (i: TopicItem) => {
    const file = !!(i.file_path || i.url)
    const icon = i.exam_id ? '📝' : i.file_path ? ({ docx: '📄', doc: '📄', pptx: '📊', ppt: '📊', pdf: '📕' } as Record<string, string>)[ext(i.file_name)] ?? '📎' : i.url ? '🔗' : '📋'
    const tag = fileTag(i)
    const meta = [i.exam_id ? 'Đề có sẵn' : '', i.file_name, !i.file_name && i.url ? i.url.replace(/^https?:\/\//, '') : '', i.content?.slides?.length ? `${i.content.slides.length} slide` : '', i.content?.parts?.length ? `${i.content.parts.length} phần` : ''].filter(Boolean).join(' · ')
      || (!file && !i.detail && !i.content?.steps?.length && i.kind !== 'material' ? 'Chưa gắn tệp hoặc link' : '')   // 16/12: mục chỉ có tên thì báo rõ, không để người xem tưởng bấm được
    const menu = !ed ? [] : [...(i.file_path ? [{ label: 'Tải về', onClick: () => openFile(i.file_path!) }] : []),
      ...(ed ? [{ label: 'Sửa', onClick: () => { setKind(i.kind); editItem(i) } }, { label: 'Xoá', danger: true, onClick: () => del(i) }] : [])]
    const plan = i.kind === 'plan' && !!i.content?.steps?.length
    const card = <div className={'tccard' + (file ? ' go' : '')} role={file ? 'link' : undefined} tabIndex={file ? 0 : undefined}
      title={file ? (i.url && !i.file_path ? 'Mở link ở tab mới' : 'Mở tệp ở tab mới') : undefined}
      onClick={() => file && openItem(i)} onKeyDown={e => { if (file && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openItem(i) } }}>
      <span className="tcic" aria-hidden>{icon}</span>
      <span className="tcmain"><b>{i.title}{tag && <i className="tcft">{tag}</i>}</b>{meta && <small className="sub">{meta}</small>}</span>
      {i.kind === 'lecture' && teachBtn({ itemId: i.id })}
      {file && <span className="tcgo" aria-hidden>↗</span>}
      {menu.length > 0 && <span className="tccm" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}><RowMenu label={i.title} items={menu} /></span>}
    </div>
    return <div key={i.id} className="tcitem">
      {plan ? <>{i.detail && <p className="tcdetail">{i.detail}</p>}<StepList steps={i.content!.steps!} />{(file || menu.length > 0) && card}</>
        : <>{card}{i.detail && <p className="sub tcdetail">{i.detail}</p>}</>}
      {i.exam_id && <ExamView id={i.exam_id} />}
      {!plan && !!i.content?.steps?.length && <StepList steps={i.content.steps} />}
      {partList(i)}
      {!!i.content?.slides?.length && !i.file_path && <ol className="sub" style={{ paddingLeft: 20 }}>{i.content.slides.map((s, k) => <li key={k}>{s}</li>)}</ol>}
    </div>
  }
  const materialTable = (l: TopicItem[]) => {
    const all = !!more.material || l.length <= MAT_SHOW, shown = all ? l : l.slice(0, MAT_SHOW)
    return <>
      <div className="wrap"><table className="slt ttdense" style={{ width: '100%' }}>
        <thead><tr><th>Vật tư</th><th>Nhóm vật tư</th><th>Định mức</th><th>Tính theo</th><th style={{ textAlign: 'right' }} title={`Lớp ${CLASS_N} học sinh, nhóm ${GROUP_N} em`}>Cả lớp</th>{ed && <th />}</tr></thead>
        <tbody>{shown.map(i => { const c = classQty(i); return <tr key={i.id}>
          <td><b>{i.title}</b>{i.content?.reusable && <span className="sub"> · dùng lại</span>}{i.detail && <div className="sub">{i.detail}</div>}</td>
          <td>{gName(i.material_group_id)}</td>
          <td>{i.qty != null ? `${Number(i.qty)} ${i.unit ?? ''}` : ''}</td>
          <td>{i.per ? <span className="tcper">{PER[i.per]}</span> : ''}</td>
          <td style={{ textAlign: 'right' }}>{c != null ? <b>{fmtN(c)} {i.unit ?? ''}</b> : <span className="sub">—</span>}</td>
          {ed && <td className="c-menu"><RowMenu label={i.title} items={[{ label: 'Sửa', onClick: () => { setKind('material'); editItem(i) } }, { label: 'Xoá', danger: true, onClick: () => del(i) }]} /></td>}
        </tr> })}</tbody>
      </table></div>
      {l.length > MAT_SHOW && <button type="button" className="linkbtn tcmore" onClick={() => setMore(m => ({ ...m, material: !all }))}>{all ? 'Thu gọn ▴' : `Xem thêm ${l.length - MAT_SHOW} loại ▾`}</button>}
    </>
  }

  // Chuyển trạng thái một lần bấm (chốt 04/12): Đang xây dựng → Ban hành; Đã ban hành → Ngừng dùng (hỏi); Ngừng dùng → Dùng lại
  const setStatus = async (patch: Partial<ProgramTopic>) => {
    // .select(): RLS chặn thì không báo lỗi mà chỉ không sửa dòng nào → báo rõ thay vì giả như đã đổi
    const { data, error } = await supabase.from('program_topics').update(patch).eq('id', topicId).select('id')
    if (error) return error.message
    if (!data?.length) return 'Chưa đổi được trạng thái: tài khoản không có quyền sửa chủ đề này.'
    // Tải lại chủ đề (194: Dùng lại chủ đề chưa ban hành lần nào thì trigger lưu Phiên bản 1); màn ngoài cập nhật dòng trong bảng
    setT(x => ({ ...x, ...patch })); await refetch()
  }
  // Ban hành (194): lần đầu → Phiên bản 1; đang soạn phiên bản mới → bản nháp thay bản đang dùng, bản cũ lưu vào lịch sử
  const rpc = async (fn: string, args: Record<string, unknown>, after?: () => void) => {
    const { error } = await supabase.rpc(fn, args)
    if (error) return /function|schema cache/i.test(error.message) ? 'Hãy chạy migration 194–198 trên Supabase.' : errText(error.message)
    stopEdit(); await refetch(); reloadTopicParts(); after?.()
  }
  // Điều kiện ban hành (225): KDI đặt ở Quy trình phê duyệt › Học liệu; đủ điều kiện mà chưa đủ 6 phần thì hỏi lại
  const ready = (what: string): string | boolean => {
    const have = new Set<string>(items.map(i => i.kind)); if (ilessons.some(x => x.status === 'published')) have.add('lecture')
    const c = publishCheck(rvInfo, have)
    if (c.stop) return c.stop + (drafting || !admin ? '' : ' Bấm ✎ để thêm.')
    return !c.ask || confirm(`${c.ask}\n\n${what}?`)
  }
  const ifReady = (what: string, run: () => Promise<string | void>) => async () => { const r = ready(what); return typeof r === 'string' ? r : r ? run() : undefined }
  const publish = () => rpc('topic_publish', { p_topic: topicId, p_note: '' })
  const published = async () => { setPub(false); stopEdit(); await refetch(); reloadTopicParts() }
  const ts = topicStatus(t)
  // Ngừng dùng: báo trước có bao nhiêu trường đang xếp chủ đề trong phân phối năm nay (225); ban giám hiệu các trường đó nhận thông báo
  const stopUse = async () => {
    const { data: n } = await supabase.rpc('topic_used_orgs', { p_topic: topicId })
    if (!confirm(`Ngừng dùng "${t.title}"?\n\nChủ đề ẩn khỏi gói và học liệu cho trường; bật lại bằng "Dùng lại".`
      + (n ? `\n\n${n} trường đang có chủ đề này trong phân phối chương trình. Ban giám hiệu các trường đó sẽ nhận thông báo để thay chủ đề.` : ''))) return
    return setStatus({ active: false })
  }
  const openPub = async () => { stopEdit(); setSnap(null); setPub(true); goto('ov') }
  const send: StatusStep = { label: 'Gửi duyệt', run: ifReady('Vẫn gửi duyệt', () => rpc('topic_review_send', { p_topic: topicId })) }
  const giveBack = async () => { const e = await rpc('topic_review_return', { p_topic: topicId, p_note: ret ?? '' }); if (e) setMsg(e) }
  const stSteps: StatusStep[] = waiting ? (pub ? [] : can ? [{ label: 'Trả lại', tone: 'stop', run: async () => setRet(ret ?? '') }, { label: 'Duyệt & ban hành', run: ifReady('Vẫn ban hành', drafting ? openPub : publish) }]
      : rv && rv.sent_by === rvInfo?.me ? [{ label: 'Rút lại', tone: 'stop', run: () => rpc('topic_review_withdraw', { p_topic: topicId }) }] : [])
    : !can && (ts === 'building' || (ts === 'released' && drafting)) ? [send]
    : ts === 'building' ? [{ label: 'Ban hành', run: ifReady('Vẫn ban hành', publish) }]
    : ts === 'released' && drafting ? (pub ? [] : [{ label: 'Ban hành', run: ifReady('Vẫn ban hành', openPub) }])
    : ts === 'released' ? [{ label: 'Ngừng dùng', tone: 'stop', run: stopUse }]
    : [{ label: 'Dùng lại', run: () => setStatus({ active: true, released: live != null }) }]
  const stage: TopicStage = waiting ? 'pending' : ts === 'building' && !items.length && !ilessons.length ? 'empty' : ts
  const stNow = waiting ? STAGE_LABEL.pending : drafting ? 'Đang soạn thay đổi' : ts === 'released' && live != null ? `v${live} · ${STATUS_LABEL.released}` : STAGE_LABEL[stage]
  const stSwitch = <StatusSwitch now={stNow} tone={drafting && !waiting ? 'warn' : STAGE_TONE[stage]} steps={stSteps} onError={setMsg} />
  const ed = admin && infoEdit && !snap && !waiting
  function stopEdit() { setInfoEdit(false); setEdit(null); setAsk(false); refetch() }   // 206: ảnh sản phẩm lưu ngay trong form, nạp lại để phần xem có ảnh mới
  // Sửa chủ đề đã ban hành: hỏi một lần rồi mở bản nháp Phiên bản n+1; trường vẫn dùng phiên bản đang dùng
  async function startEdit() {
    setSnap(null); setPub(false); setMsg('')
    if (live != null && !drafting) {
      if (!confirm(`Phần sửa được lưu ở bản đang soạn.\n\nTrường và giáo viên vẫn dùng v${live} cho tới khi bấm Ban hành. Tiếp tục?`)) return
      const err = await rpc('topic_draft_open', { p_topic: topicId })
      if (err) return setMsg(err)
    }
    setInfoEdit(true)
  }
  const dropDraft = async () => {
    if (!confirm(`Bỏ các thay đổi đang soạn, quay về v${live} đang dùng?`)) return
    setPub(false); const err = await rpc('topic_draft_drop', { p_topic: topicId }); if (err) setMsg(err)
  }
  const unschedule = async () => {
    if (!confirm(`Huỷ lịch áp dụng v${t.next_version}?\n\nNội dung v${t.next_version} về lại bản đang soạn để sửa tiếp; các trường vẫn dùng v${live}.`)) return
    const err = await rpc('topic_unschedule', { p_topic: topicId }); if (err) setMsg(err)
  }
  const restore = async (v: TopicVer) => {
    const l = snapLabel(v, vers)
    if (!confirm(`Dùng lại ${l}?\n\nNội dung ${l} được chép vào bản đang soạn${drafting ? ', thay phần đang soạn' : ''}.`
      + `\nTrường vẫn dùng v${live} cho tới khi bấm Ban hành.`)) return
    const err = await rpc('topic_version_restore', { p_topic: topicId, p_version: v.version, p_minor: v.minor }, () => setSnap(null)); if (err) setMsg(err)
  }
  const bar = admin && !(pub && drafting) ? <span className="tcbar2">{ed ? <>
      <button type="button" onClick={stopEdit}>Huỷ</button>
      <button type="button" className="primary" onClick={() => { if (edit) return setMsg(`Đang nhập dở một mục ở ${TOPIC_KINDS.find(k => k.key === edit.kind)?.label ?? 'nội dung'}. Lưu hoặc huỷ mục đó trước.`); saveRef.current?.() }}>Lưu</button></>
    : <>{stSwitch}{!waiting && <button type="button" aria-label="Chỉnh sửa" title="Chỉnh sửa" className="abtn iconbtn" onClick={startEdit}><Icon n="pencil" size={17} /></button>}
      {drafting && !waiting && <button type="button" aria-label="Bỏ các thay đổi đang soạn" title={`Bỏ các thay đổi đang soạn, quay về v${live}`} className="abtn iconbtn" onClick={dropDraft}><Icon n="trash" size={17} /></button>}</>}</span> : null
  const liveV = vers.find(v => v.version === live && v.minor === liveMinor)
  const vkey = (v: TopicVer) => v.version + '.' + v.minor
  const verGroups = groupVers(vers)
  const isSnap = (v: TopicVer) => !!snap && vkey(snap) === vkey(v)

  return <div className="tconewrap" ref={wrapRef}>
    {bar && (slot ? createPortal(bar, slot) : <div className="tcbarin">{bar}</div>)}
    <div className="tcone">
      <nav className="tctoc" aria-label="Mục lục chủ đề"><div className="tctocin">
        <p className="tctoch">Mục lục</p>
        <button type="button" className={cur === 'ov' ? 'on' : ''} onClick={() => goto('ov')}><span className="tcst ov" aria-hidden>i</span>Thông tin chung</button>
        {TOPIC_KINDS.map(k => { const n = ofKind(k.key).length + (k.key === 'lecture' ? ilessons.length : 0)
          return <button key={k.key} type="button" className={cur === k.key ? 'on' : ''} onClick={() => goto(k.key)}>
            <span className={'tcst ' + (n ? 'y' : 'n')} aria-hidden>{n ? '✓' : '!'}</span>{k.label}<i>{n || '–'}</i></button> })}
        {vers.length > 0 && <button type="button" className={cur === 'ver' ? 'on' : ''} onClick={() => goto('ver')}><span className="tcst ov" aria-hidden>v</span>Phiên bản<i>{verGroups.length}</i></button>}
      </div></nav>
      <div className="tcsecs">
        {pub && drafting ? <PublishPanel t={t} bar={slot} onDone={published} onCancel={() => setPub(false)} />
          : snap ? <div className="tcverban"><span>ⓘ Đang xem <b>{snapLabel(snap, vers)}</b> (ban hành {fmtDay(snap.published_at)}{snap.published_by_name ? ' · ' + snap.published_by_name : ''}){liveV && isSnap(liveV) ? ', phiên bản đang dùng' : ''}.</span>
            {!(liveV && isSnap(liveV)) && <button type="button" className="linkbtn" onClick={() => restore(snap)}>Dùng lại phiên bản này</button>}
            <button type="button" className="linkbtn" onClick={() => setSnap(null)}>Quay lại {drafting ? 'bản đang soạn' : 'bản hiện tại'}</button></div>
          : drafting ? <div className="tcverban"><span>ⓘ Trường và giáo viên đang dùng <b>v{live}</b>{liveV ? ` (ban hành ${fmtDay(liveV.published_at)})` : ''}. Thay đổi đang soạn chỉ áp dụng khi bấm Ban hành.</span>
            {liveV && <button type="button" className="linkbtn" onClick={() => setSnap(liveV)}>Xem v{live}</button>}</div> : null}
        {!pub && waiting && rv && <div className="tcverban tcnext"><span>ⓘ {rv.sent_by_name || 'KDI'} gửi duyệt {fmtDay(rv.sent_at)}{can ? '' : `, chờ ${rvInfo?.reviewers.map(p => p.name).join(' hoặc ') || 'người duyệt'} duyệt`}.</span>
          {can && ret != null && <form className="tcret" onSubmit={e => { e.preventDefault(); if (ret.trim()) giveBack() }}><input autoFocus aria-label="Lý do trả lại" placeholder="Lý do trả lại" maxLength={500} value={ret} onChange={e => setRet(e.target.value)} />
            <button type="button" onClick={() => setRet(null)}>Huỷ</button><button className="primary" disabled={!ret.trim()}>Gửi trả lại</button></form>}</div>}
        {!pub && admin && t.active && t.review === 'returned' && rv && <div className="tcverban"><span>ⓘ {rv.returned_by_name || 'Người duyệt'} trả lại {rv.returned_at ? fmtDay(rv.returned_at) : ''}: <b>{rv.note}</b></span></div>}
        {!pub && !snap && <NextBanner t={t} admin={admin} onUnschedule={admin ? unschedule : undefined} />}
        <section className="tcsec tcbox" data-sec="ov" ref={el => { secRefs.current.ov = el }}>
          <div className="tcsech"><span className="tcno ov">i</span><h3>Thông tin chung</h3><span style={{ flex: 1 }} />
            {ed && <small className="tcediting">Đang chỉnh sửa</small>}</div>
          {ed ? <TopicForm key={t.id + ':' + (t.version ?? 1)} t={t} track={track} bare saveRef={saveRef} onCancel={() => { setInfoEdit(false); refetch() }} onSaved={infoSaved} />
            : <TopicOverview t={tv} module={mod && track?.use_modules !== false ? mod.name : undefined} textbook={track?.schedule_mode === 'subject'} />}
          {msg && <p className="msg">{msg}</p>}
        </section>
        <div className="tcbox tcsix">
          <p className="tcsixh">Nội dung dạy học</p>
          {TOPIC_KINDS.map((k, n) => { const l = ofKind(k.key), here = kind === k.key, x = extra(k.key)
            return <section key={k.key} className="tcsec" data-sec={k.key} ref={el => { secRefs.current[k.key] = el }}>
              <div className="tcsech"><span className="tcno">{n + 1}</span><h3>{k.label}</h3><small className={l.length || (k.key === 'lecture' && ilessons.length) ? 'sub' : 'tcnone'} title={summary(k.key)}>{summary(k.key)}</small>
                {ed && <button type="button" className="tcib pl" title={'Thêm ' + k.label.toLowerCase()} aria-label={'Thêm ' + k.label.toLowerCase()} onClick={() => addTo(k.key)}>＋</button>}
                {ed && x.length > 0 && <span className="tcsm"><RowMenu label={k.label} items={x} /></span>}</div>
              {here && ask && !edit && <div className="tcask" role="alertdialog" aria-label="Đã có nội dung">
                <p>ⓘ Chủ đề này đã có <b>{l.length} {k.label.toLowerCase()}</b>{l.length === 1 ? <>: <b>{l[0].title}</b>{l[0].content?.steps?.length ? ` (${l[0].content.steps.length} hoạt động)` : ''}</> : ''}.<br />
                  Sửa {l.length === 1 ? 'bản đó' : 'một bản đang có'} hay thêm một bản khác?</p>
                <div className="tcaskbtns">
                  {l.length === 1 && <button type="button" className="primary" onClick={() => editItem(l[0], 'manual')}>✎ Sửa bản đang có</button>}
                  <button type="button" onClick={() => { setAsk(false); setEdit(blank(k.key)) }}>+ Vẫn thêm bản mới</button>
                  <button type="button" className="ghost" onClick={() => setAsk(false)}>Huỷ</button>
                </div>
                {l.length > 1 && <div className="tcaskpick">{l.map(i => <button key={i.id} type="button" onClick={() => editItem(i, 'manual')}>✎ Sửa “{i.title}”</button>)}</div>}
              </div>}
              {here && edit ? <ItemForm d={edit} tbl={tbl} startMode={editMode} groups={groups} topic={tv} onCancel={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); reloadTopicParts() }} />
                : k.key === 'lecture' && ilessons.length ? <div className={ask && here ? 'tcdim' : undefined}>{l.map(itemCard)}{ilessons.map(x => { const il = x.content?.mode === 'interactive' ? asLesson(x.content.lesson) : null
                    return <div key={x.id} className="tcitem">
                    <div className={'tccard' + (il ? ' go' : '')} role={il ? 'button' : undefined} tabIndex={il ? 0 : undefined} title={il ? 'Mở trình chiếu' : undefined}
                      onClick={() => il && setShowIl(x)} onKeyDown={e => { if (il && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setShowIl(x) } }}>
                      <span className="tcic" aria-hidden><Icon n="monitor" /></span>
                      <span className="tcmain"><b>{x.title}<i className="tcft">TƯƠNG TÁC</i></b><small className="sub">Bài giảng tương tác KDI{x.status !== 'published' ? ' · chưa ban hành' : ''}</small></span>
                      {x.status === 'published' && teachBtn({ libraryId: x.id })}
                      {il && <span className="tcgo" aria-hidden>▶</span>}</div></div> })}
                  {showIl && <LessonShow title={showIl.title} ct={showIl.program} lesson={asLesson(showIl.content?.lesson)!} onClose={() => setShowIl(null)} />}</div>
                : !l.length ? <p className="tcempty">Chưa có {k.label.toLowerCase()}.{ed ? ' Bấm ＋ để thêm.' : ''}{k.key === 'plan' && ed ? ' Có sẵn giáo án Word thì bấm ⋮ → Tách từ giáo án Word để tự lấy hoạt động, vật tư, link học liệu.' : ''}{k.key === 'material' && ed && !planFile ? ' Hoặc tách giáo án Word ở mục Kế hoạch giảng dạy để lấy vật tư tự động.' : ''}</p>
                : k.key === 'material' ? materialTable(l)
                : (k.key === 'worksheet' || k.key === 'test') && teach && !admin ? <SheetAssign test={k.key === 'test'} items={l} grade={t.grade} track={mod?.track_code} tag={fileTag} onOpen={openItem} extra={i => <>{partList(i)}{i.exam_id && <details className="shexam"><summary>Xem câu hỏi</summary><ExamView id={i.exam_id} /></details>}</>} />
                : <div className={ask && here ? 'tcdim' : undefined}>{l.map(itemCard)}</div>}
            </section> })}
        </div>
        {vers.length > 0 && <section className="tcsec tcbox tcvers" data-sec="ver" ref={el => { secRefs.current.ver = el }}>
          <div className="tcsech"><span className="tcno ov">v</span><h3>Phiên bản</h3></div>
          {drafting && <div className="tcvrow"><b>Đang soạn</b><span className="tstatus warn">Chưa ban hành</span><span className="sub">{[dmeta?.updated_at ? 'sửa ' + fmtDay(dmeta.updated_at) : '', dmeta?.title && liveV && dmeta.title !== liveV.meta.title ? `Tên cũ: ${liveV.meta.title}` : ''].filter(Boolean).join(' · ')}</span><span /></div>}
          {verGroups.map((g, k) => { const v = g.last, wait = !v.applied_at, isLive = g.version === live, fixes = g.snaps.length - 1
            const prev = verGroups[k + 1]?.last.meta.title, open = chg === 'c' + g.version, hist = chg === 'h' + g.version, cs = g.first.changes ?? []
            const view = (x: TopicVer) => isSnap(x) ? <small className="sub">Đang xem</small>
              : <button type="button" className="linkbtn" onClick={() => { stopEdit(); setPub(false); setSnap(x); goto('ov') }}>Xem</button>
            // Tên đổi so với phiên bản trước: ghi "Tên cũ"
            return <Fragment key={g.version}><div className={'tcvrow' + (isSnap(v) ? ' on' : '')}>
            <b>v{g.version}</b>
            {wait ? <span className="tstatus info">Từ {yearLabel(v.effective_year ?? '')}</span>
              : isLive ? <span className="tstatus ok">Đang dùng</span> : <span className="tstatus off">Đã thay thế</span>}
            <span className="sub" title={g.first.note || undefined}>{wait ? 'Chờ áp dụng · ' : ''}Ban hành {fmtDay(g.first.published_at)}{g.first.published_by_name ? ' · ' + g.first.published_by_name : ''}{fixes ? ` · Sửa gần nhất ${fmtDay(v.published_at)}` : ''}{prev && prev !== v.meta.title ? ` · Tên cũ: ${prev}` : ''}{g.first.note ? ' · ' + g.first.note : ''}</span>
            <span className="tcvacts">
              {cs.length > 0 && <button type="button" className="linkbtn" onClick={() => setChg(open ? null : 'c' + g.version)}>{open ? 'Ẩn thay đổi' : `${cs.length} thay đổi`}</button>}
              {fixes > 0 && <button type="button" className="linkbtn" onClick={() => setChg(hist ? null : 'h' + g.version)}>{hist ? 'Ẩn lịch sử sửa' : `Lịch sử sửa (${fixes})`}</button>}
              {view(v)}
              {wait ? <button type="button" className="linkbtn" onClick={unschedule}>Huỷ lịch</button>
                : !isLive && <button type="button" className="linkbtn" onClick={() => restore(v)}>Dùng lại</button>}</span>
          </div>{open && <div className="tcvchg"><ChangesTable changes={cs} /></div>}
          {hist && <div className="tcvhist">{g.snaps.map((x, n) => <div key={x.minor} className={isSnap(x) ? 'on' : undefined}>
            <span>{fmtAt(x.published_at)}</span><span className="tcvht" title={x.changes?.map(c => `${c.part}: ${c.before || '—'} → ${c.after}`).join('\n') || undefined}>{x === g.first ? `Ban hành v${g.version}` : fixText(x)}{x.published_by_name ? <span className="sub"> · {x.published_by_name}</span> : null}</span>
            <span className="tcvacts">{n > 0 && <>{view(x)}<button type="button" className="linkbtn" onClick={() => restore(x)}>Dùng lại</button></>}</span></div>)}</div>}</Fragment> })}
        </section>}
      </div>
    </div>
  </div>
}

// ----- Thêm / sửa một mục -----
type Mode = 'file' | 'link' | 'exam' | 'manual'
// Nhập trực tiếp: kế hoạch giảng dạy điền bảng hoạt động (cùng kiểu với giáo án tách từ Word); bài giảng, phiếu học tập điền các phần văn bản
const MANUAL: Kind[] = ['plan', 'lecture', 'worksheet']
function ItemForm({ d, tbl, startMode, groups, topic, onCancel, onSaved }: { d: Draft; tbl: string; startMode?: Mode; groups: MaterialGroup[]; topic: ProgramTopic; onCancel: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Draft>(d)
  const [mode, setMode] = useState<Mode>(startMode ?? (d.exam_id ? 'exam' : d.url && !d.file_path ? 'link' : !d.file_path && MANUAL.includes(d.kind) && (d.id ? true : false) ? 'manual' : 'file'))
  const [steps, setSteps] = useState<KitStep[]>(() => d.content?.steps?.length ? d.content.steps : [{ phase: '', title: '', goal: '' }])
  const [parts, setParts] = useState<TextPart[]>(() => d.content?.parts?.length ? d.content.parts : [{ title: '', body: '' }])
  const [exams, setExams] = useState<Exam[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const set = (p: Partial<Draft>) => setF(x => ({ ...x, ...p }))
  const mat = f.kind === 'material', test = f.kind === 'test'
  const box = useRef<HTMLDivElement>(null)
  useInputGuard(box, true, true)   // đang nhập mục mà rời trang thì hỏi
  useEffect(() => {
    if (test) supabase.from('practice_exams').select('id,title,subject,grade,mode,question_ids,criteria,duration_min,status').order('created_at', { ascending: false }).limit(300)
      .then(({ data }) => setExams((data ?? []) as Exam[]))
  }, [test])

  async function upload(file: File | undefined) {
    if (!file) return
    setBusy(true); setMsg('')
    try { const r = await uploadTopicFile(file); set({ file_path: r.path, file_name: r.name, title: f.title || file.name.replace(/\.[^.]+$/, '') }) }
    catch (e) { setMsg((e as Error).message) }
    setBusy(false)
  }
  async function save() {
    if (!f.title.trim()) return setMsg('Nhập tên.')
    if (mat && f.qty != null && !(f.qty >= 0)) return setMsg('Số lượng phải từ 0 trở lên.')
    const manual = mode === 'manual'
    const st = steps.map(x => ({ ...x, title: x.title.trim(), phase: x.phase?.trim() || undefined, goal: x.goal?.trim() || undefined })).filter(x => x.title)
    const pt = parts.map(x => ({ title: x.title.trim(), body: x.body.trim() })).filter(x => x.title || x.body)
    if (manual && (f.kind === 'plan' ? !st.length : !pt.length)) return setMsg(f.kind === 'plan' ? 'Nhập ít nhất một hoạt động.' : 'Nhập ít nhất một phần nội dung.')
    const content = !manual ? f.content : f.kind === 'plan' ? { ...(f.content ?? {}), steps: st } : { ...(f.content ?? {}), parts: pt }
    const row = { ...f, content, url: mode === 'link' ? f.url : null, file_path: mode === 'file' || manual ? f.file_path : null, file_name: mode === 'file' || manual ? f.file_name : null, exam_id: mode === 'exam' ? f.exam_id : null }
    if (!mat && mode === 'exam' && !row.exam_id) return setMsg('Chọn một đề.')
    if (!mat && mode === 'link' && row.url && !/^https?:\/\//i.test(row.url.trim())) return setMsg('Link phải bắt đầu bằng http:// hoặc https://')
    setBusy(true)
    const { id, ...rest } = row
    const { error } = id ? await supabase.from(tbl).update(rest).eq('id', id) : await supabase.from(tbl).insert(rest)
    setBusy(false)
    if (error) return setMsg(errText(error.message)); onSaved()
  }
  const qn = q.trim().toLowerCase()
  const shown = exams.filter(e => !qn || [e.title, e.subject, e.grade ? 'khối ' + e.grade : ''].join(' ').toLowerCase().includes(qn))
    .sort((a, b) => Number(b.grade === topic.grade) - Number(a.grade === topic.grade)).slice(0, 30)

  return <div className="panel" ref={box}>
    <div className="formgrid">
      {!mat && <div className="field" style={{ gridColumn: '1 / -1' }}><span>Cách thêm</span>
        <div className="seg">{([['file', 'Tải file lên'], ['link', 'Dán link'], ...(test ? [['exam', 'Chọn từ đề có sẵn']] : []), ...(MANUAL.includes(f.kind) ? [['manual', 'Nhập trực tiếp']] : [])] as [Mode, string][]).map(([k, l]) =>
          <button key={k} type="button" className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>)}</div></div>}
      {!mat && mode === 'exam' && <div className="field" style={{ gridColumn: '1 / -1' }}><span>Tìm đề (E-learning & luyện thi → Đề luyện)</span>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Tên đề, môn, khối…" />
        <div style={{ maxHeight: 240, overflow: 'auto', border: '1px solid var(--line)', borderRadius: 6 }}>
          {shown.map(e => <label key={e.id} style={{ display: 'flex', gap: 8, padding: '6px 10px', borderBottom: '1px solid var(--line)', color: 'var(--text)', cursor: 'pointer' }}>
            <input type="radio" checked={f.exam_id === e.id} onChange={() => set({ exam_id: e.id, title: f.title || e.title })} />
            <span><b>{e.title}</b><br /><small className="sub">{[e.subject, e.grade ? 'Khối ' + e.grade : '', examMeta(e)].filter(Boolean).join(' · ')}</small></span></label>)}
          {!shown.length && <p className="sub" style={{ padding: 10, margin: 0 }}>Không có đề phù hợp.</p>}
        </div>
        <small className="sub">Chưa có đề? Tạo ở E-learning & luyện thi → Đề luyện (chia sẻ cho trường), rồi quay lại chọn.</small></div>}
      <label className="field" style={{ gridColumn: '1 / -1' }}><span>Tên *</span><input value={f.title} maxLength={200} onChange={e => set({ title: e.target.value })} placeholder={mat ? 'Ví dụ: Giấy màu A4' : 'Ví dụ: Giáo án Chong chóng giấy'} /></label>
      {mat ? <>
        <label className="field"><span>Nhóm vật tư</span><select value={f.material_group_id ?? ''} onChange={e => set({ material_group_id: e.target.value || null })}>
          <option value="">—</option>{groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
        <label className="field"><span>Số lượng</span><input type="number" min={0} step="any" value={f.qty ?? ''} onChange={e => set({ qty: e.target.value === '' ? null : Number(e.target.value) })} /></label>
        <label className="field"><span>Đơn vị</span><input value={f.unit ?? ''} onChange={e => set({ unit: e.target.value })} placeholder="tờ, cái, bộ…" /></label>
        <label className="field"><span>Tính theo</span><select value={f.per ?? ''} onChange={e => set({ per: e.target.value || null })}>
          <option value="">—</option>{Object.entries(PER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </> : mode === 'link' ? <label className="field" style={{ gridColumn: '1 / -1' }}><span>Đường link (Google Drive, Docs, Slides, YouTube… xem được ngay trên trang)</span>
        <input value={f.url ?? ''} onChange={e => set({ url: e.target.value })} placeholder="https://…" /></label>
        : mode === 'file' ? <label className="field" style={{ gridColumn: '1 / -1' }}><span>Tệp{f.file_name ? ' · ' + f.file_name : ''} (tối đa {MAX_FILE_MB} MB)</span>
          <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="file" accept={ACCEPT[f.kind]} disabled={busy} onChange={e => upload(e.target.files?.[0])} />
            {busy && <span className="sub">Đang tải lên…</span>}
            {f.file_name && <button type="button" onClick={() => set({ file_path: null, file_name: null })}>Bỏ tệp</button>}</span></label>
        : mode === 'manual' && f.kind === 'plan' ? <StepsEditor steps={steps} onChange={setSteps} />
        : mode === 'manual' ? <PartsEditor parts={parts} onChange={setParts} /> : null}
      <label className="field" style={{ gridColumn: '1 / -1' }}><span>{mat ? 'Ghi chú' : 'Mô tả'}</span><textarea rows={mat ? 2 : 4} value={f.detail} maxLength={4000} onChange={e => set({ detail: e.target.value })} /></label>
    </div>
    {msg && <p className="msg">{msg}</p>}
    <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
      <button className="primary" disabled={busy} onClick={save}>Lưu</button>
      <button onClick={onCancel}>Huỷ</button>
    </div>
  </div>
}

// ----- Tách giáo án Word / bài giảng PowerPoint -----
const BASIS: Record<string, string> = { product: 'product', group: 'group', student: 'student' }
function materialRows(d: KitDraft, topicId: string, seq0: number) {
  return d.norms.rows.map((r, k) => ({ topic_id: topicId, kind: 'material', seq: seq0 + k, title: r.name.slice(0, 200), detail: '', qty: r.qty, unit: r.unit || null,
    per: BASIS[d.norms.basis ?? 'product'] ?? 'product', content: { reusable: r.reusable, type: r.kind } }))
}
const linkKind = (l: { title: string; type: string }): Kind => (/kiểm tra|kiem tra|quiz|test/i.test(l.title) ? 'test'
  : /bài giảng|bai giang|slide/i.test(l.title) ? 'lecture' : l.type === 'worksheet' || /phiếu/i.test(l.title) ? 'worksheet' : 'resource')
type Part = 'plan' | 'lecture' | 'material' | 'links' | 'objectives'

function TopicImport({ topic, items, tbl, toDraft, onClose, onDone }: { topic: ProgramTopic; items: TopicItem[]; tbl: string; toDraft: boolean; onClose: () => void; onDone: (k: Kind) => void }) {
  const [draft, setDraft] = useState<{ d: KitDraft; file: File } | null>(null)
  const [parts, setParts] = useState<Part[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function read(file: File) {
    setErr(''); setBusy(true)
    try {
      const d = await readKitFile(file)
      const p: Part[] = []
      if (d.source === 'docx' && d.plan) p.push('plan')
      if (d.source === 'pptx') p.push('lecture')
      if (d.norms.rows.length) p.push('material')
      if (d.links.length) p.push('links')
      if (d.info.objectives && !topic.objectives?.trim()) p.push('objectives')
      if (!p.length) setErr(['Không đọc được nội dung nào từ file này.', ...d.warnings].join(' '))
      else { setDraft({ d, file }); setParts(p) }
    } catch (e) { setErr((e as Error).message) }
    setBusy(false)
  }
  const big = (draft?.file.size ?? 0) > MAX_FILE_MB * 1024 * 1024
  async function apply() {
    if (!draft) return
    const { d, file } = draft
    setBusy(true); setErr('')
    try {
      let up: { path: string; name: string } | null = null
      if ((parts.includes('plan') || parts.includes('lecture')) && !big) up = await uploadTopicFile(file)
      const seq = (k: Kind) => items.filter(i => i.kind === k).reduce((s, i) => Math.max(s, i.seq), 0) + 1
      const name = d.info.title || topic.title
      const rows: Record<string, unknown>[] = []
      if (parts.includes('plan')) rows.push({ topic_id: topic.id, kind: 'plan', seq: seq('plan'), title: `Giáo án ${name}`.slice(0, 200), detail: d.info.summary ?? '',
        file_path: up?.path ?? null, file_name: up?.name ?? null, content: { steps: d.plan?.steps ?? [], sections: d.plan?.sections ?? {} } })
      if (parts.includes('lecture')) rows.push({ topic_id: topic.id, kind: 'lecture', seq: seq('lecture'), title: `Bài giảng ${name}`.slice(0, 200), detail: '',
        file_path: up?.path ?? null, file_name: up?.name ?? null, content: { slides: (d.slides ?? []).map(s => s.title || '(không tiêu đề)') } })
      if (parts.includes('links')) {
        const n: Partial<Record<Kind, number>> = {}
        for (const l of d.links) { const k = linkKind(l); n[k] = (n[k] ?? seq(k)); rows.push({ topic_id: topic.id, kind: k, seq: n[k]!++, title: l.title.slice(0, 200), detail: '', url: l.url }) }
      }
      if (parts.includes('material')) rows.push(...materialRows(d, topic.id, seq('material')))
      if (rows.length) { const r = await supabase.from(tbl).insert(rows); if (r.error) throw new Error(errText(r.error.message)) }
      if (parts.includes('objectives') && d.info.objectives) {
        const r = toDraft ? await supabase.from('program_topic_drafts').update({ objectives: d.info.objectives }).eq('topic_id', topic.id)
          : await supabase.from('program_topics').update({ objectives: d.info.objectives }).eq('id', topic.id)
        if (r.error) throw new Error(errText(r.error.message))
      }
      onDone(parts.includes('plan') ? 'plan' : parts.includes('lecture') ? 'lecture' : parts.includes('material') ? 'material' : 'worksheet')
    } catch (e) { setErr((e as Error).message) }
    setBusy(false)
  }
  const tick = (p: Part, label: React.ReactNode, body?: React.ReactNode) => <div className="panel" style={{ marginBottom: 10 }}>
    <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--text)' }}>
      <input type="checkbox" checked={parts.includes(p)} onChange={e => setParts(e.target.checked ? [...parts, p] : parts.filter(x => x !== p))} />{label}</label>
    {parts.includes(p) && body}
  </div>

  if (!draft) return <div className="panel">
    <b>Tách từ giáo án Word / bài giảng PowerPoint</b>
    <p className="sub">Giáo án .docx được tách thành kế hoạch giảng dạy (các hoạt động dạy học), vật tư, link phiếu học tập / học liệu và yêu cầu cần đạt.
      Bài giảng .pptx thành bài giảng (danh sách slide). Tệp gốc tối đa {MAX_FILE_MB} MB được đính kèm để xem ngay trên trang. Anh/chị xem trước rồi mới thêm.</p>
    <label className={'filebtn primary' + (busy ? ' busy' : '')}>{busy ? 'Đang đọc file…' : 'Chọn file .docx / .pptx'}
      <input type="file" hidden accept=".docx,.pptx" disabled={busy} onChange={e => { const f = e.target.files?.[0]; if (f) read(f); e.target.value = '' }} /></label>
    {' '}<button onClick={onClose}>Huỷ</button>
    {err && <p className="msg">{err}</p>}
  </div>

  const { d, file } = draft
  const byKind = d.links.map(l => ({ ...l, k: linkKind(l) }))
  return <div>
    <div className="panel" style={{ marginBottom: 10 }}><b>Xem trước: {file.name}</b>
      <div className="sub">Chọn phần muốn thêm vào chủ đề. Mục đã có giữ nguyên, phần tách được thêm vào sau.</div></div>
    {d.source === 'docx' && d.plan && tick('plan', <><b>Kế hoạch giảng dạy</b><span className="sub">· 1 giáo án, {d.plan.steps.length} hoạt động</span></>,
      d.plan.steps.length > 0 && <Steps steps={d.plan.steps} />)}
    {d.source === 'pptx' && tick('lecture', <><b>Bài giảng</b><span className="sub">· {d.slides?.length ?? 0} slide</span></>,
      <ol className="sub" style={{ paddingLeft: 20, maxHeight: 200, overflow: 'auto' }}>{(d.slides ?? []).map((s, k) => <li key={k}>{s.title || '(không tiêu đề)'}</li>)}</ol>)}
    {d.norms.rows.length > 0 && tick('material', <><b>Vật tư</b><span className="sub">· {d.norms.rows.length} loại, tính theo {PER[d.norms.basis ?? 'product'] ?? '1 sản phẩm'}</span></>,
      <table className="slt ttdense" style={{ width: '100%', marginTop: 8 }}><thead><tr><th>Vật tư</th><th>Số lượng</th></tr></thead>
        <tbody>{d.norms.rows.map((r, k) => <tr key={k}><td>{r.name}{r.reusable && <span className="sub"> · dùng lại</span>}</td><td>{r.qty} {r.unit}</td></tr>)}</tbody></table>)}
    {d.links.length > 0 && tick('links', <><b>Link học liệu</b><span className="sub">· {d.links.length} link</span></>,
      <ul style={{ margin: '8px 0 0', paddingLeft: 20 }}>{byKind.map((l, k) => <li key={k}>{l.title} <span className="sub">→ {kindLabel(l.k)} · {l.url.replace(/^https?:\/\//, '').slice(0, 50)}…</span></li>)}</ul>)}
    {d.info.objectives && !topic.objectives?.trim() && tick('objectives', <><b>Yêu cầu cần đạt của chủ đề</b><span className="sub">· đang trống</span></>,
      <p className="sub" style={{ whiteSpace: 'pre-wrap', margin: '8px 0 0' }}>{d.info.objectives}</p>)}
    {big && (parts.includes('plan') || parts.includes('lecture')) && <p className="warnline">Tệp {(file.size / 1048576).toFixed(0)} MB, lớn hơn {MAX_FILE_MB} MB nên không đính kèm được. Phần tách vẫn thêm bình thường; hãy đưa tệp lên Google Drive rồi dán link vào mục sau.</p>}
    {d.warnings.map((w, k) => <p key={k} className="warnline">{w}</p>)}
    {err && <p className="msg">{err}</p>}
    <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
      <button className="primary" disabled={busy || !parts.length} onClick={apply}>{busy ? 'Đang thêm…' : 'Thêm vào chủ đề'}</button>
      <button disabled={busy} onClick={() => { setDraft(null); setErr('') }}>Chọn file khác</button>
      <button disabled={busy} onClick={onClose}>Huỷ</button>
    </div>
  </div>
}

// ----- Nhập trực tiếp -----
function StepsEditor({ steps, onChange }: { steps: KitStep[]; onChange: (v: KitStep[]) => void }) {
  const up = (k: number, p: Partial<KitStep>) => onChange(steps.map((x, i) => i === k ? { ...x, ...p } : x))
  const total = steps.reduce((a, x) => a + (Number(x.minutes) || 0), 0)
  return <div className="field" style={{ gridColumn: '1 / -1' }}><span>Các hoạt động</span>
    <div className="wrap"><table className="slt ttdense mfedit" style={{ width: '100%' }}>
      <thead><tr><th style={{ width: 36 }}>#</th><th style={{ width: '18%' }}>Giai đoạn</th><th>Hoạt động *</th><th style={{ width: '28%' }}>Mục tiêu</th><th style={{ width: 80 }}>Phút</th><th style={{ width: 36 }} /></tr></thead>
      <tbody>{steps.map((x, k) => <tr key={k}><td className="sub">{k + 1}</td>
        <td><input value={x.phase ?? ''} maxLength={80} onChange={e => up(k, { phase: e.target.value })} placeholder="Khởi động…" /></td>
        <td><input value={x.title} maxLength={300} onChange={e => up(k, { title: e.target.value })} placeholder="Học sinh làm gì" /></td>
        <td><input value={x.goal ?? ''} maxLength={300} onChange={e => up(k, { goal: e.target.value })} /></td>
        <td><input type="number" min={0} value={x.minutes ?? ''} onChange={e => up(k, { minutes: e.target.value === '' ? undefined : Number(e.target.value) })} /></td>
        <td><button type="button" className="linkbtn" aria-label="Xoá hoạt động" onClick={() => onChange(steps.filter((_, i) => i !== k))}>×</button></td></tr>)}</tbody>
    </table></div>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <button type="button" className="linkbtn" onClick={() => onChange([...steps, { phase: '', title: '', goal: '' }])}>+ Thêm hoạt động</button>
      {total > 0 && <small className="sub">Tổng {total} phút</small>}</div>
  </div>
}
function PartsEditor({ parts, onChange }: { parts: TextPart[]; onChange: (v: TextPart[]) => void }) {
  const up = (k: number, p: Partial<TextPart>) => onChange(parts.map((x, i) => i === k ? { ...x, ...p } : x))
  return <div className="field" style={{ gridColumn: '1 / -1' }}><span>Nội dung (từng phần có tiêu đề)</span>
    <div style={{ display: 'grid', gap: 10 }}>{parts.map((x, k) => <div key={k} style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 10, display: 'grid', gap: 6 }}>
      <div style={{ display: 'flex', gap: 8 }}><input style={{ flex: 1 }} value={x.title} maxLength={200} onChange={e => up(k, { title: e.target.value })} placeholder={`Phần ${k + 1}: tiêu đề`} />
        <button type="button" className="linkbtn" aria-label="Xoá phần" onClick={() => onChange(parts.filter((_, i) => i !== k))}>×</button></div>
      <textarea rows={4} value={x.body} maxLength={8000} onChange={e => up(k, { body: e.target.value })} placeholder="Nội dung" /></div>)}</div>
    <div><button type="button" className="linkbtn" onClick={() => onChange([...parts, { title: '', body: '' }])}>+ Thêm phần</button></div>
  </div>
}
