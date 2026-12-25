// Phân hệ 1 — Kế hoạch đào tạo (084, 101). Khuôn Phân phối chương trình: khung phân loại (mặc định chỉ cấp Chương trình, cấu hình thêm cấp),
// tạo kế hoạch ở trang riêng rồi soạn theo mục: 1 Chương trình → 2 Xếp lịch (ngày, giờ, địa điểm) → 3 Lịch đào tạo → 4 Gán trường.
// Sau ban hành: gán trường → trường chọn nhà giáo, Chốt danh sách là ghi danh (242, chốt 21/12: chỉ KDI mở đợt, không còn bước duyệt; KDI vẫn trả lại được).
// TrainingPlansPage: KDI và Sở / Phòng (kế hoạch của đơn vị mình). SchoolTrainingAssigned: trường (kế hoạch được giao).
import { takePlanOpen } from './openTarget'
import { GradeEssays } from '../elearning/essay'
import { useOrgFilter } from '../../components/OrgFilters'
import { HeadAction } from '../../components/PageFrame'
import { DetailHead } from '../../components/DetailHead'
import { ActionBar } from '../../components/ActionBar'
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase, fetchAll } from '../../lib/supabase'
import { mayLeave, useLeaveGuard } from '../../lib/leaveGuard'
import { enrollCheck } from './enrollCheck'
import { loadOutline } from '../../lib/trainingOutline'
import { OrgPick, useAllMode, useOrgName, useProvinceOf } from '../../components/OrgScope'
import { MultiSelect } from '../../components/MultiSelect'
import { SchoolPicker, useRegionFilter } from '../../components/SchoolPicker'
import { norm } from '../../lib/sheet'
import { ElView, HeadSave } from '../../components/ElView'
import { Chip, STATUS as DIST_STATUS } from '../dist/Editor'
// Đợt đào tạo ghi "Đã ban hành" (một chữ Ban hành, 14/12); nhãn chung của phân phối cũ giữ nguyên tới khi soát lại
const STATUS: typeof DIST_STATUS = { ...DIST_STATUS, published: ['Đã ban hành', 'good'] }
import { useCls, type ClsNode } from '../dist/cls'
import { ScheduleStep, PlanSessions, checks, useSchedule } from './PlanSchedule'
import { colorOf } from '../dist/Grid'
import type { Status } from '../dist/sched'
import { PlanProgress } from './Progress'
import { TrainerPick } from './Trainers'
import { PlanResults } from './ResultsWork'
import { PlanCal } from './PlanCal'
import { PlanExams } from './PlanExams'
import { DataTable, type Col, type TreeOut } from '../../components/DataTable'
import { StatCards } from '../../components/StatCards'
import { GroupTree, groupNodes, groupTable, inGroup, useGroupSel } from '../../components/GroupTree'
import { PlanTeachers, modeOf, type RecMode } from './PlanTeachers'
import { StatusSwitch } from '../../components/StatusSwitch'
import ImportExcel from '../../components/ImportExcel'
import { ManualResults } from './ManualResults'
import { READY, byTeacher, needTrain, useTeacherReady } from '../ppct/TeacherReady'
import { currentYear } from '../../lib/schoolPackages'
import { PlanCriteria } from './PlanCriteria'
import { InfoTip } from '../../components/InfoTip'

type Mode = 'online' | 'offline' | 'hybrid'
type Term = 'summer' | 'hk1' | 'hk2' | 'other'
type OrgSt = 'assigned' | 'submitted' | 'approved' | 'returned'
export type TPlan = {
  id: string; org_id: string; plan_code: string | null; name: string; pub_status: Status; status: string; year_name: string | null; term: Term | null
  mode: Mode; provider: string | null; starts_on: string | null; ends_on: string | null; budget: number | null; note: string | null; hours: number | null
  updated_at: string; published_at: string | null; self_register?: boolean; register_until?: string | null; node_id: string | null; max_learners?: number | null
  register_approval?: boolean; closed_at?: string | null; close_note?: string | null; exam_mode?: ExamMode
  record_mode?: RecMode; result_source?: 'system' | 'manual'
}
type Item = { plan_id: string; program_id: string; seq: number; quota: number | null; trainer: string | null; trainer_ids?: string[]; assistant?: string | null; assistant_ids?: string[]; note: string | null; units?: string[] | null
  training_programs: { code: string; title: string; ct_code: string | null } | null }
type POrg = { plan_id: string; org_id: string; quota: number | null; status: OrgSt; note: string | null; submitted_at: string | null; decided_at: string | null; invited_at?: string | null
  record_mode?: RecMode | null; headcount?: number | null; cert_count?: number | null }
type PUnit = { id: string; program_id: string; parent_id: string | null; kind: 'subject' | 'content'; seq: number; title: string; hours: number; mode: 'online' | 'offline' | null }
type Prog = { id: string; code: string; title: string; ct_code: string | null; levels: string[] | null; status: string; version_no: number; family_id: string; hours: number; subjects: (PUnit & { contents: PUnit[] })[] }
type Enr = { plan_id: string; teacher_id: string; source?: string; units?: string[] | null; exempt_units?: string[]; teachers: { full_name: string; subject: string | null; org_id: string } | null }
type Reg = { plan_id: string; teacher_id: string; org_id: string; units: string[] | null; exempt_units: string[]; note: string | null; warnings: string[]
  status: 'pending' | 'waitlist' | 'accepted' | 'rejected' | 'cancelled'; reason: string | null; created_at: string; teachers: { full_name: string; subject: string | null } | null }
export const REG_ST: Record<Reg['status'], [string, string]> = { pending: ['Chờ duyệt', 'warn'], waitlist: ['Danh sách chờ', 'warn'], accepted: ['Đã nhận', 'good'], rejected: ['Không nhận', 'bad'], cancelled: ['Đã huỷ', ''] }
const RSEL = 'plan_id, teacher_id, org_id, units, exempt_units, note, warnings, status, reason, created_at, teachers(full_name, subject)'

const MODE: Record<Mode, string> = { online: 'Trực tuyến', offline: 'Trực tiếp', hybrid: 'Kết hợp' }
const TERM: Record<Term, string> = { summer: 'Dịp hè', hk1: 'Học kỳ I', hk2: 'Học kỳ II', other: 'Khác' }
// 242: 'submitted' không còn xảy ra (máy chủ đổi thẳng thành 'approved'), giữ nhãn cho đủ kiểu
export const ORG_ST: Record<OrgSt, [string, string]> = { assigned: ['Chưa chốt', ''], submitted: ['Đã chốt', 'good'], approved: ['Đã chốt', 'good'], returned: ['Trả lại', 'bad'] }
const SEL = 'id, org_id, plan_code, name, pub_status, status, year_name, term, mode, provider, starts_on, ends_on, budget, note, hours, updated_at, published_at, self_register, register_until, node_id, max_learners, register_approval, closed_at, close_note, exam_mode, record_mode, result_source'
// Cách làm bài kiểm tra của cả khoá (129)
type ExamMode = 'content' | 'self' | 'trainer'
const EXAM_MODE: [ExamMode, string][] = [['content', 'Theo cài đặt từng bài trong chương trình'], ['self', 'Học viên tự làm tất cả các bài'], ['trainer', 'Giảng viên mở đề tất cả các bài']]
const errText = (m: string) => /schema cache|does not exist|column .* of relation/i.test(m) ? 'Hãy chạy migration 084 trên Supabase.'
  : /row-level|42501|permission/i.test(m) ? 'Bạn không có quyền với đợt đào tạo này.' : m
const num = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',')
const day = (d: string | null) => d ? new Date(d + (d.length === 10 ? 'T00:00' : '')).toLocaleDateString('vi-VN') : ''
const money = (n: number | null) => n == null ? '—' : n.toLocaleString('vi-VN') + ' đ'
const span = (p: Pick<TPlan, 'starts_on' | 'ends_on'>) => p.starts_on || p.ends_on ? [day(p.starts_on), day(p.ends_on)].filter(Boolean).join(' – ') : ''
function yearOptions() {
  const d = new Date(), y = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1
  return [y - 1, y, y + 1, y + 2].map(a => `${a}-${a + 1}`)
}
/** Chương trình đào tạo đã ban hành, kèm phiên bản đã thay thế (kế hoạch cũ vẫn dùng): cây Môn → Nội dung, tổng giờ */
function usePrograms() {
  const [list, setList] = useState<Prog[]>([])
  useEffect(() => {
    (async () => {
      const [p, u] = await Promise.all([
        supabase.from('training_programs').select('id, code, title, ct_code, levels, status, version_no, family_id').in('status', ['published', 'superseded']).order('code'),
        loadOutline(),   // 222: tên bài của cả gói đơn vị chưa có
      ])
      const us: PUnit[] = u.data
      setList(((p.data ?? []) as Omit<Prog, 'hours' | 'subjects'>[]).map(x => {
        const subjects = us.filter(v => v.program_id === x.id && v.kind === 'subject').map(sj => ({ ...sj, contents: us.filter(v => v.parent_id === sj.id && v.kind === 'content') }))
        return { ...x, subjects, hours: subjects.reduce((a, sj) => a + sj.contents.reduce((b, c) => b + c.hours, 0), 0) }
      }))
    })()
  }, [])
  return list
}

// ===== Kế hoạch của đơn vị (KDI, Sở, Phòng): khung phân loại + danh sách =====
export function TrainingPlansPage({ orgId }: { orgId: string }) {
  const [list, setList] = useState<TPlan[] | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [orgs, setOrgs] = useState<POrg[]>([])
  const [can, setCan] = useState(false)
  const [rk, setRk] = useState(0)
  // Danh sách kế hoạch: xem dạng bảng hoặc dạng lịch (nhớ trên trình duyệt này)
  const [look, setLookS] = useState<'table' | 'cal'>(() => { try { return localStorage.getItem('tplan.look') === 'cal' ? 'cal' : 'table' } catch { return 'table' } })
  const setLook = (v: 'table' | 'cal') => { setLookS(v); try { localStorage.setItem('tplan.look', v) } catch { /* chỉ đổi trong phiên */ } }
  const [open, setOpen] = useState<string | null>(() => takePlanOpen()?.plan ?? null)   // 227: mở thẳng đợt từ Phân phối chương trình
  const [create, setCreate] = useState<{ node: ClsNode | null } | null>(null)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [q, setQ] = useState('')
  const [yr, setYr] = useState<string[]>([])
  // Cây năm học bên trái bảng kế hoạch
  const [ysel, setYsel] = useGroupSel('training-plans-year')
  const cls = useCls('training')
  // Quản trị hệ thống: kế hoạch của tất cả đơn vị trong một danh sách, sửa thẳng
  const all = useAllMode(), orgName = useOrgName()
  // Lọc Tỉnh / Sở, trường: khớp đơn vị lập kế hoạch hoặc trường được giao
  const ofl = useOrgFilter()
  const reload = () => setRk(k => k + 1)
  // 242: chỉ KDI tạo / sửa đợt
  useEffect(() => { supabase.rpc('training_can_open', { p_org: orgId }).then(({ data }) => setCan(!!data)) }, [orgId])
  useEffect(() => {
    (async () => {
      const base = supabase.from('training_plans').select(SEL)
      const p = await (all ? base : base.eq('org_id', orgId)).order('plan_code', { ascending: false })
      if (p.error) { setMsg([errText(p.error.message), true]); setList([]); return }
      const ids = ((p.data ?? []) as TPlan[]).map(x => x.id)
      // Hiện danh sách ngay; chương trình và trường được giao nạp song song rồi bổ sung sau
      setList((p.data as TPlan[]) ?? [])
      const [i, o] = ids.length ? await Promise.all([
        supabase.from('training_plan_items').select('plan_id, program_id, seq, quota, trainer, trainer_ids, assistant, assistant_ids, note, units, training_programs(code, title, ct_code)').in('plan_id', ids),
        supabase.from('training_plan_orgs').select('plan_id, org_id, quota, status, note, submitted_at, decided_at').in('plan_id', ids),
      ]) : [{ data: [] }, { data: [] }]
      setItems((i.data as unknown as Item[]) ?? []); setOrgs((o.data as POrg[]) ?? [])
    })()
  }, [rk, orgId])

  const done = (id: string) => orgs.filter(o => o.plan_id === id && o.status === 'approved').length
  // Theo đơn vị, ô tìm; năm học chỉ lọc ở dạng Lịch (dạng Bảng dùng bộ lọc theo cột)
  const shown = useMemo(() => (list ?? []).filter(p => (look !== 'cal' || !yr.length || yr.includes(p.year_name ?? '')) && ofl.fit([p.org_id, ...orgs.filter(o => o.plan_id === p.id).map(o => o.org_id)])
    && (!q || `${p.plan_code ?? ''} ${p.name} ${p.provider ?? ''}`.toLowerCase().includes(q.toLowerCase()))), [list, orgs, yr, q, ofl, look])

  if (create) return <PlanCreate orgId={orgId} node={create.node} onClose={() => setCreate(null)} onSaved={id => { setCreate(null); reload(); setOpen(id) }} />
  if (open) return <PlanDetail key={open} id={open} can={can} onBack={() => { setOpen(null); reload() }} onMsg={m => { setMsg(m); reload() }} />

  const baseIds = new Set(shown.map(p => p.id))
  const baseOrgs = orgs.filter(o => baseIds.has(o.plan_id))
  const years = [...new Set((list ?? []).map(p => p.year_name).filter(Boolean) as string[])].sort().reverse()
  const crumb = (p: TPlan) => cls.path(p.node_id).map(x => x.name).join(' › ')
  // Tên đơn vị chỉ cần khi danh sách có kế hoạch của nhiều đơn vị
  const multiOrg = all && new Set((list ?? []).map(p => p.org_id)).size > 1
  const planCols: Col<TPlan>[] = [
    { key: 'name', label: 'Đợt đào tạo', fixed: true, values: p => [p.name], text: p => `${p.name} ${p.plan_code ?? ''} ${multiOrg ? orgName(p.org_id) : ''}`,
      cell: p => <button type="button" className="namelink" title={[multiOrg && orgName(p.org_id), p.plan_code, span(p)].filter(Boolean).join(' · ')} onClick={e => { e.stopPropagation(); setMsg(null); setOpen(p.id) }}>{p.name}</button> },
    { key: 'time', label: 'Thời gian', text: p => span(p), cell: p => span(p) || '—' },
    { key: 'cls', label: 'Phân loại', text: crumb, off: true, cell: p => crumb(p) || '—' },
    { key: 'year', label: 'Năm học · đợt', text: p => [p.year_name, p.term && TERM[p.term]].filter(Boolean).join(' · '), cell: p => <span className="nowrap">{[p.year_name, p.term && TERM[p.term]].filter(Boolean).join(' · ') || '—'}</span> },
    { key: 'prog', label: 'Chương trình', values: p => items.filter(i => i.plan_id === p.id).map(i => i.training_programs?.title ?? ''), text: p => items.filter(i => i.plan_id === p.id).map(i => i.training_programs?.title ?? '').join(' '),
      cell: p => { const titles = items.filter(i => i.plan_id === p.id).sort((a, b) => a.seq - b.seq).map(i => i.training_programs?.title ?? '—')
        return <span title={[...titles, p.hours ? `${p.hours} giờ` : ''].filter(Boolean).join('\n')}>{titles.length ? <>{titles[0]}{titles.length > 1 && <small className="tpmore"> +{titles.length - 1}</small>}</> : '—'}</span> } },
    { key: 'orgs', label: 'Trường', text: p => { const os = orgs.filter(o => o.plan_id === p.id); return os.length && done(p.id) === os.length ? 'Đã chốt hết' : 'Còn trường chưa chốt' },
      cell: p => { const os = orgs.filter(o => o.plan_id === p.id), d = done(p.id)
      return <span className="nowrap">{os.length ? <Chip tone={d === os.length ? 'good' : 'warn'}>{d}/{os.length} đã chốt</Chip> : '—'}</span> } },
    { key: 'mode', label: 'Hình thức', off: true, values: p => [MODE[p.mode]], text: p => MODE[p.mode], cell: p => MODE[p.mode] },
    { key: 'provider', label: 'Đơn vị tổ chức', off: true, text: p => p.provider ?? '', cell: p => p.provider || '—' },
    { key: 'hours', label: 'Số giờ', off: true, text: p => String(p.hours ?? ''), cell: p => p.hours ?? '—' },
    { key: 'max', label: 'Số học viên tối đa', off: true, text: p => String(p.max_learners ?? ''), cell: p => p.max_learners ?? '—' },
    { key: 'reg', label: 'Hạn đăng ký', off: true, text: p => p.register_until ?? '', cell: p => p.self_register ? (p.register_until ? new Date(p.register_until).toLocaleDateString('vi-VN') : 'Mở') : 'Không tự đăng ký' },
    { key: 'budget', label: 'Kinh phí', off: true, text: p => String(p.budget ?? ''), cell: p => p.budget != null ? <span className="num">{p.budget.toLocaleString('vi-VN')}</span> : '—' },
    { key: 'st', label: 'Trạng thái', text: p => p.closed_at ? 'Đã kết thúc' : STATUS[p.pub_status][0],
      cell: p => { const st = STATUS[p.pub_status]; return p.closed_at ? <span className="pill inactive">Đã kết thúc</span> : <span className={'pill ' + (st[1] === 'good' ? 'good' : st[1] === 'off' ? 'inactive' : 'warn')}>{st[0]}</span> } },
  ]
  const table = (rows: TPlan[], empty: string, left?: ReactNode, right?: ReactNode, tree?: (shown: TPlan[], all: TPlan[]) => TreeOut<TPlan>) =>
    <DataTable id="training-plans" className="tplist" fit rows={rows} rowKey={p => p.id} cols={planCols} empty={empty} left={left} right={right} tree={tree}
      onRow={p => { setMsg(null); setOpen(p.id) }} noun="đợt" />
  return (
    <>
      {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
      {!list ? <p className="sub">Đang tải…</p>
        : <>
          {(() => {
            const f = ofl.node([...list.map(p => p.org_id), ...orgs.map(o => o.org_id)])
            const left = <>
              <input type="search" className="ttsearch" placeholder="Tìm mã, tên, đơn vị đào tạo…" value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm" />
              {look === 'cal' && <MultiSelect value={yr} onChange={setYr} options={years.map(y => [y, y] as [string, string])} placeholder="Năm học" ariaLabel="Năm học" compact />}
              {f && <details className="morefilt"><summary>Bộ lọc{ofl.active && <b> •</b>}</summary><div className="panel">{f}</div></details>}</>
            const toggle = <span className="segmented viewtoggle" role="group" aria-label="Kiểu xem">{([['table', 'Bảng'], ['cal', 'Lịch']] as const).map(([k, l]) =>
              <button key={k} type="button" className={look === k ? 'on' : ''} aria-pressed={look === k} onClick={() => setLook(k)}>{l}</button>)}</span>
            // 21/12: bỏ nút Khung phân loại khỏi màn đợt (thiết lập ít dùng)
            const add = <>
              {can && <HeadAction><button type="button" className="primary ttadd" onClick={() => { setMsg(null); setCreate({ node: null }) }}>+ Tạo đợt</button></HeadAction>}</>
            return look === 'cal' ? <>
              {/* Một hàng công cụ như hàng công cụ của DataTable (21/12) */}
              <div className="tttools tpcaltools"><div className="ttleft">{left}</div><span className="ttgap" />{toggle}{add}</div>
              <PlanCal plans={shown} label={p => [multiOrg && orgName(p.org_id), p.plan_code].filter(Boolean).join(' · ')} onOpen={id => { setMsg(null); setOpen(id) }} /></>
              : (() => {
                // Cây năm học chạy theo bộ lọc của bảng (CLAUDE.md › 4)
                return table(shown, list.length ? 'Không có đợt nào khớp bộ lọc.' : can ? 'Chưa có đợt đào tạo nào. Bấm "+ Tạo đợt".' : 'Chưa có đợt đào tạo nào.', left, <>{toggle}{add}</>,
                  list.length ? groupTable<TPlan>(p => [p.year_name ?? ''], { sel: ysel, onSel: setYsel, label: 'Năm học', unit: 'đợt' }, { desc: true, label1: y => y, none: 'Chưa có năm học' }) : undefined)
              })()
          })()}
        </>}
    </>
  )
}

// ===== Thông tin kế hoạch =====
const BLANK = { name: '', year_name: '' as string, term: 'summer' as Term | '', mode: 'hybrid' as Mode, provider: '', starts_on: '', ends_on: '', budget: '' as string, note: '', max_learners: '' as string }
type Info = typeof BLANK
const toRow = (f: Info) => ({ name: f.name.trim(), year_name: f.year_name || null, term: f.term || null, mode: f.mode, provider: f.provider.trim() || null,
  starts_on: f.starts_on || null, ends_on: f.ends_on || null, budget: f.budget === '' ? null : Math.max(0, Math.round(Number(f.budget) || 0)), note: f.note.trim() || null,
  max_learners: f.max_learners === '' ? null : Math.max(1, Math.round(Number(f.max_learners) || 1)) })
const badDates = (f: Info) => !!(f.starts_on && f.ends_on && f.ends_on < f.starts_on)

function InfoFields({ f, set }: { f: Info; set: (f: Info) => void }) {
  const years = [...new Set([...yearOptions(), ...(f.year_name ? [f.year_name] : [])])]
  return <div className="formgrid">
    <label className="field" style={{ gridColumn: '1/-1' }}><span>Tên đợt *</span><input required maxLength={200} value={f.name} onChange={e => set({ ...f, name: e.target.value })} placeholder="VD: Đào tạo STEM hè 2027 cho nhà giáo THCS" /></label>
    <label className="field"><span>Năm học *</span><select value={f.year_name} onChange={e => set({ ...f, year_name: e.target.value })}><option value="">— Chọn năm học —</option>
      {years.map(y => <option key={y} value={y}>{y}</option>)}</select></label>
    <label className="field"><span>Thời điểm</span><select value={f.term} onChange={e => set({ ...f, term: e.target.value as Term | '' })}><option value="">— Không chọn —</option>
      {(Object.keys(TERM) as Term[]).map(t => <option key={t} value={t}>{TERM[t]}</option>)}</select></label>
    <label className="field"><span>Hình thức</span><select value={f.mode} onChange={e => set({ ...f, mode: e.target.value as Mode })}>
      {(Object.keys(MODE) as Mode[]).map(m => <option key={m} value={m}>{MODE[m]}</option>)}</select></label>
    <label className="field"><span>Đơn vị đào tạo</span><input maxLength={200} value={f.provider} onChange={e => set({ ...f, provider: e.target.value })} placeholder="VD: KDI Education STEM" /></label>
    <label className="field"><span>Từ ngày</span><input type="date" value={f.starts_on} onChange={e => set({ ...f, starts_on: e.target.value })} /></label>
    <label className="field"><span>Đến ngày</span><input type="date" value={f.ends_on} onChange={e => set({ ...f, ends_on: e.target.value })} /></label>
    <label className="field"><span>Kinh phí dự kiến (đồng)</span><input type="number" min={0} step={100000} value={f.budget} onChange={e => set({ ...f, budget: e.target.value })} /></label>
    <label className="field"><span>Số giáo viên tối đa (cả đợt)</span><input type="number" min={1} value={f.max_learners} onChange={e => set({ ...f, max_learners: e.target.value })} placeholder="Để trống = không giới hạn" /></label>
    <label className="field" style={{ gridColumn: '1/-1' }}><span>Ghi chú</span><textarea rows={2} maxLength={2000} value={f.note} onChange={e => set({ ...f, note: e.target.value })} /></label>
    {badDates(f) && <p className="warnline" style={{ gridColumn: '1/-1' }}>Ngày kết thúc phải sau ngày bắt đầu.</p>}
  </div>
}

/** Mục ở cấp cuối của khung phân loại kế hoạch đào tạo (để chọn / đổi phân loại) */
function useFinalNodes() {
  const cls = useCls('training')
  const last = cls.active[cls.active.length - 1]
  return { cls, finals: last ? cls.nodes.filter(n => n.cls_level_id === last.id).map(n => ({ id: n.id, label: cls.path(n.id).map(x => x.name).join(' › ') })).sort((a, b) => a.label.localeCompare(b.label, 'vi')) : [] }
}

function PlanCreate({ orgId, node, onClose, onSaved }: { orgId: string; node: ClsNode | null; onClose: () => void; onSaved: (id: string) => void }) {
  const [f, setF] = useState<Info>({ ...BLANK, year_name: yearOptions()[1] })
  const [org, setOrg] = useState(orgId)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const missing = [!org && 'Đơn vị lập', !f.name.trim() && 'Tên đợt', !f.year_name && 'Năm học'].filter(Boolean) as string[]
  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (missing.length || badDates(f)) return
    setBusy(true); setErr('')
    const { data, error } = await supabase.from('training_plans').insert({ ...toRow(f), node_id: node?.id ?? null, org_id: org, pub_status: 'draft', status: 'planned' }).select('id').single()
    setBusy(false)
    if (error) return setErr(errText(error.message))
    onSaved((data as { id: string }).id)
  }
  const S = (n: number) => ({ gridColumn: `span ${n}` })
  const years = yearOptions()
  return <ElView back="Đợt đào tạo" onBack={onClose} title="Tạo đợt đào tạo"
    actions={<HeadSave onCancel={onClose} form="plan-new" label={busy ? 'Đang tạo…' : 'Tạo và soạn tiếp'} />}>
    <form id="plan-new" className="pform pfwrap nonav noside" onSubmit={e => { if (busy || missing.length || badDates(f)) { e.preventDefault(); return } save(e) }}>
      <div className="pfmain">
        <section className="panel pfcard">
          <div className="pgrid">
            {/* 21/12: theo chữ "Đợt"; bỏ Phân loại (đã bỏ Khung phân loại); lưới 3 cột */}
            <label className="field" style={S(8)}><span>Tên đợt *</span><input autoFocus required maxLength={200} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="VD: Đào tạo STEM hè 2027 cho nhà giáo THCS" /></label>
            <div style={S(4)}><OrgPick kind="unit" value={org} onChange={setOrg} title="Đơn vị lập" /></div>
            <label className="field" style={S(4)}><span>Năm học *</span><select value={f.year_name} onChange={e => setF({ ...f, year_name: e.target.value })}>{years.map(y => <option key={y} value={y}>{y}</option>)}</select></label>
            <label className="field" style={S(4)}><span>Thời điểm</span><select value={f.term} onChange={e => setF({ ...f, term: e.target.value as Term | '' })}><option value="">— Không chọn —</option>
              {(Object.keys(TERM) as Term[]).map(t => <option key={t} value={t}>{TERM[t]}</option>)}</select></label>
            <label className="field" style={S(4)}><span>Hình thức</span><select value={f.mode} onChange={e => setF({ ...f, mode: e.target.value as Mode })}>
              {(Object.keys(MODE) as Mode[]).map(m => <option key={m} value={m}>{MODE[m]}</option>)}</select></label>
            <label className="field" style={S(4)}><span>Từ ngày</span><input type="date" value={f.starts_on} onChange={e => setF({ ...f, starts_on: e.target.value })} /></label>
            <label className="field" style={S(4)}><span>Đến ngày</span><input type="date" value={f.ends_on} onChange={e => setF({ ...f, ends_on: e.target.value })} /></label>
            <label className="field" style={S(4)}><span>Đơn vị đào tạo</span><input maxLength={200} value={f.provider} onChange={e => setF({ ...f, provider: e.target.value })} placeholder="VD: KDI Education STEM" /></label>
            <label className="field" style={S(4)}><span>Kinh phí dự kiến (đồng)</span><input type="number" min={0} step={100000} value={f.budget} onChange={e => setF({ ...f, budget: e.target.value })} placeholder="Không bắt buộc" /></label>
            <label className="field" style={S(4)}><span>Số giáo viên tối đa</span><input type="number" min={1} value={f.max_learners} onChange={e => setF({ ...f, max_learners: e.target.value })} placeholder="Không giới hạn" /></label>
            <label className="field" style={S(12)}><span>Ghi chú</span><textarea rows={2} maxLength={2000} value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="Mục tiêu, đối tượng…" /></label>
            {badDates(f) && <p className="warnline" style={S(12)}>Ngày kết thúc phải sau ngày bắt đầu.</p>}
            {err && <p className="msg" style={S(12)}>{err}</p>}
          </div>
          {missing.length ? <p className="pfmiss">Còn thiếu: {missing.join(', ')}</p> : null}
        </section>
      </div>
    </form>
  </ElView>
}

// ===== Chi tiết kế hoạch (khuôn Phân phối): xem (lịch đào tạo, trường & nhà giáo, đề, kết quả) · soạn (1 Chương trình → 2 Xếp lịch → 3 Lịch đào tạo → 4 Gán trường) =====
type Tab = 'sched' | 'exams' | 'reg' | 'results' | 'crit' | 'essay'
export function PlanDetail({ id, can, onBack, onMsg }: { id: string; can: boolean; onBack: () => void; onMsg: (m: [string, boolean]) => void }) {
  const [p, setP] = useState<TPlan | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [orgs, setOrgs] = useState<POrg[]>([])
  const [enr, setEnr] = useState<Enr[]>([])
  const [regs, setRegs] = useState<Reg[]>([])
  const [names, setNames] = useState<Map<string, string>>(new Map())
  const [f, setF] = useState<Info | null>(null)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [assign, setAssign] = useState(false)
  const [adding, setAdding] = useState(false)
  const [editSt, setEditing] = useState<boolean | null>(null)
  const [tab, setTab] = useState<Tab>('sched')
  // 273: Chấm tự luận — tab chỉ hiện khi đợt có bài làm có câu tự luận
  const [essay, setEssay] = useState<{ all: number; wait: number }>({ all: 0, wait: 0 })
  const loadEssay = () => { if (can) supabase.rpc('training_essay_queue', { p_plan: id }).then(({ data }) => {
    const a = ((data as { attempts?: { essay_status: string }[] } | null)?.attempts ?? []); setEssay({ all: a.length, wait: a.filter(x => x.essay_status === 'pending').length }) }) }
  useEffect(loadEssay, [id, can])
  const [busy, setBusy] = useState(false)
  const progs = usePrograms()
  const { cls } = useFinalNodes()
  async function load() {
    const [a, b, c, d, r] = await Promise.all([
      supabase.from('training_plans').select(SEL).eq('id', id).single(),
      supabase.from('training_plan_items').select('plan_id, program_id, seq, quota, trainer, trainer_ids, assistant, assistant_ids, note, units, training_programs(code, title, ct_code)').eq('plan_id', id).order('seq'),
      supabase.from('training_plan_orgs').select('plan_id, org_id, quota, status, note, submitted_at, decided_at, invited_at, record_mode, headcount, cert_count').eq('plan_id', id),
      supabase.from('training_enrollments').select('plan_id, teacher_id, source, units, exempt_units, teachers(full_name, subject, org_id)').eq('plan_id', id),
      supabase.from('training_registrations').select(RSEL).eq('plan_id', id),
    ])
    if (a.error) return setMsg([errText(a.error.message), true])
    const x = a.data as TPlan, os = (c.data as POrg[]) ?? []
    setP(x); setItems((b.data as unknown as Item[]) ?? []); setOrgs(os); setEnr((d.data as unknown as Enr[]) ?? []); setRegs((r.data as unknown as Reg[]) ?? [])
    setF({ name: x.name, year_name: x.year_name ?? '', term: x.term ?? '', mode: x.mode, provider: x.provider ?? '', starts_on: x.starts_on ?? '', ends_on: x.ends_on ?? '',
      budget: x.budget == null ? '' : String(x.budget), note: x.note ?? '', max_learners: x.max_learners == null ? '' : String(x.max_learners) })
    if (os.length) {
      const { data } = await supabase.from('organizations').select('id, name').in('id', os.map(o => o.org_id))
      setNames(new Map(((data ?? []) as { id: string; name: string }[]).map(o => [o.id, o.name])))
    }
  }
  useEffect(() => { load() }, [id])
  const sProgs = useMemo(() => progs.map(g => ({ id: g.id, code: g.code, title: g.title, ct_code: g.ct_code,
    subjects: g.subjects.map(sj => ({ id: sj.id, title: sj.title, hours: sj.hours, contents: sj.contents.map(c => ({ id: c.id, title: c.title, hours: c.hours, mode: c.mode })) })) })), [progs])
  const sched = useSchedule(p ?? { id, org_id: '', mode: 'hybrid', starts_on: null, ends_on: null }, items, sProgs)
  useLeaveGuard(sched.dirty)   // C3 (23/12): lịch chưa lưu hỏi qua mayLeave như mọi màn (menu, ←, Esc, Back)
  if (!p || !f) return <ElView back="Đợt đào tạo" onBack={onBack} title="Đang tải…">{msg && <p className="msg">{msg[0]}</p>}</ElView>

  const edit = can && p.pub_status === 'draft'
  // Bản nháp mở thẳng chế độ soạn; đã ban hành mở chế độ xem, bấm bút để sửa lịch
  const editing = editSt ?? edit
  const editSched = can && p.pub_status !== 'archived'
  // Duyệt / từ chối đăng ký của GV (đơn vị tổ chức): danh sách chờ duyệt và danh sách chờ chỗ
  const reviewReg = async (r: Reg, ok: boolean) => {
    const reason = ok ? null : prompt(`Lý do không duyệt ${r.teachers?.full_name ?? 'nhà giáo'} (nhà giáo sẽ nhận được thông báo):`)
    if (!ok && !reason?.trim()) return
    if (ok) { const c = await enrollCheck(r.plan_id, [r.teacher_id]); if (c.err) return alert(c.err); if (!c.ok) return }
    run(supabase.rpc('training_registration_review', { p_plan: r.plan_id, p_teacher: r.teacher_id, p_accept: ok, p_reason: reason }),
      ok ? `Đã duyệt ${r.teachers?.full_name ?? 'nhà giáo'}. Nhà giáo có tên tham gia và nhận được thông báo.` : 'Đã từ chối và báo cho nhà giáo.')
  }
  const run = async (q: PromiseLike<{ error: { message: string } | null }>, ok?: string) => {
    const { error } = await q
    if (error) setMsg([errText(error.message), true]); else if (ok) setMsg([ok, false])
    await load()
    return !error
  }
  if (adding && p.pub_status === 'published') return <ElView back={p.name} onBack={() => setAdding(false)} title="Thêm giáo viên vào đợt">
    <DirectAdd planId={p.id} enr={enr} onDone={m => { setMsg(m); if (!m[1]) setAdding(false); load() }} />
  </ElView>
  if (assign) return <AssignSchools plan={p} taken={new Set(orgs.map(o => o.org_id))} onBack={() => setAssign(false)}
    onDone={m => { setAssign(false); setMsg([m, false]); load() }} />

  const hoursOf = (i: Item) => { const g = progs.find(x => x.id === i.program_id); if (!g) return 0
    if (!i.units) return g.hours
    const pick = new Set(i.units); return g.subjects.reduce((a, sj) => a + sj.contents.filter(c => pick.has(c.id)).reduce((b, c) => b + c.hours, 0), 0) }
  const totalHours = items.reduce((a, i) => a + hoursOf(i), 0)
  const verOf = (i: Item) => { const g = progs.find(x => x.id === i.program_id); return g ? `v${g.version_no}` : '' }
  const newerOf = (i: Item) => { const g = progs.find(x => x.id === i.program_id)
    return g && g.status !== 'published' ? progs.find(x => x.family_id === g.family_id && x.status === 'published' && x.version_no > g.version_no) : undefined }
  const totalQuota = items.reduce((a, i) => a + (i.quota ?? 0), 0)
  const warn = [!p.year_name && 'chưa chọn năm học', !items.length && 'chưa chọn chương trình đào tạo'].filter(Boolean) as string[]
  const sc = checks(sched, p)
  const scErr = sc.filter(c => c.level === 'error')
  const enrOf = (org: string) => enr.filter(e => e.teachers?.org_id === org)
  const planUnitCount = items.reduce((a, i) => { const g = progs.find(x => x.id === i.program_id); if (!g) return a
    return a + g.subjects.flatMap(sj => sj.contents).filter(c => !i.units || i.units.includes(c.id)).length }, 0)
  // Chuyển chương trình trong kế hoạch sang phiên bản ban hành mới nhất (126)
  const upgrade = async (i: Item) => {
    const n = newerOf(i); if (!n) return
    if (!confirm(`Chuyển "${i.training_programs?.title ?? n.title}" trong đợt sang phiên bản v${n.version_no}?\n\nNội dung đã chọn, buổi đã xếp và nội dung nhà giáo đăng ký được nối sang nội dung cùng tên của v${n.version_no}. Nội dung không còn trong v${n.version_no} sẽ bỏ khỏi lựa chọn; buổi của nội dung đó giữ nguyên nhưng không gắn nội dung.`)) return
    setBusy(true)
    const { data, error } = await supabase.rpc('training_plan_item_upgrade', { p_plan: i.plan_id, p_program: i.program_id })
    setBusy(false)
    if (error) { setMsg([errText(error.message), true]); return }
    const d = data as { version: number; sessions: number; dropped: number }
    setMsg([`Đã chuyển sang v${d.version}.${d.sessions ? ` ${d.sessions} buổi đã xếp được nối nội dung.` : ''}${d.dropped ? ` ${d.dropped} nội dung không còn trong phiên bản mới: kiểm tra lại lịch.` : ''}`, false])
    await load()
  }
  const patchItem = (i: Item, v: Partial<Item>) => run(supabase.from('training_plan_items').update(v).eq('plan_id', i.plan_id).eq('program_id', i.program_id))
  // Chương trình gợi ý theo cấp học của mục phân loại
  const lvl = cls.path(p.node_id).map(n => n.edu_level).find(Boolean) ?? null
  const fits = (g: Prog) => !lvl || !g.levels?.length || g.levels.includes(lvl)
  async function toggleProg(g: Prog, on: boolean) {
    if (on) await run(supabase.from('training_plan_items').insert({ plan_id: p!.id, program_id: g.id, seq: items.reduce((m, i) => Math.max(m, i.seq), 0) + 1 }))
    else if (confirm(`Bỏ chương trình "${g.title}" khỏi đợt? Lịch đã xếp của chương trình này cần xoá ở bước Xếp lịch.`)) await run(supabase.from('training_plan_items').delete().eq('plan_id', p!.id).eq('program_id', g.id))
  }
  async function move(k: number, d: -1 | 1) {
    const a = items[k], b = items[k + d]; if (!b) return
    await supabase.from('training_plan_items').update({ seq: b.seq }).eq('plan_id', a.plan_id).eq('program_id', a.program_id)
    await run(supabase.from('training_plan_items').update({ seq: a.seq }).eq('plan_id', b.plan_id).eq('program_id', b.program_id))
  }
  async function saveSched() {
    setBusy(true)
    const e = await sched.save()
    setBusy(false)
    if (e) return setMsg([e, true])
    setMsg([`Đã lưu lịch đào tạo.`, false]); load()
  }
  async function setStatus(s: Status, ok: string) {
    if (s === 'published' && sched.dirty) await saveSched()
    if (await run(supabase.from('training_plans').update({ pub_status: s }).eq('id', p!.id), ok)) onMsg([ok, false])
  }
  // Kết thúc kế hoạch (118): chốt điểm danh các buổi, đóng đăng ký, báo GV; kết quả và chứng nhận vẫn làm tiếp ở bước 5
  async function closePlan() {
    const note = prompt('Kết thúc đợt đào tạo?\n\nHệ thống chốt điểm danh tất cả buổi (chưa điểm danh = vắng), đóng đăng ký, không ghi danh thêm và báo cho nhà giáo có tên. Kết quả, chứng nhận vẫn làm tiếp ở thẻ Kết quả & chứng nhận. Mở lại được nếu cần.\n\nGhi chú (không bắt buộc):', '')
    if (note === null) return
    const { data, error } = await supabase.rpc('training_plan_close', { p_plan: p!.id, p_note: note.trim() || null })
    if (error) { setMsg([errText(error.message), true]); return }
    const r = data as { enrolled: number; passed: number; failed: number; pending: number }
    setMsg([`Đã kết thúc đợt: ${r.enrolled} nhà giáo · ${r.passed} Đạt · ${r.failed} Chưa đạt · ${r.pending} chưa kết luận. Mở tab Đánh giá và kết quả để kết luận và cấp chứng nhận.`, false])
    setTab('results'); load()
  }
  async function reopenPlan() {
    if (!confirm('Mở lại đợt đã kết thúc? Tự đăng ký vẫn tắt, bật lại ở thẻ Giáo viên tham gia nếu cần.')) return
    run(supabase.rpc('training_plan_reopen', { p_plan: p!.id }), 'Đã mở lại đợt.')
  }
  async function del() {
    if (!confirm(`Xoá bản nháp "${p!.name}"? Lịch đã xếp cũng bị xoá.`)) return
    await supabase.from('training_sessions').delete().eq('plan_id', p!.id)
    const { error } = await supabase.from('training_plans').delete().eq('id', p!.id)
    if (error) return setMsg([errText(error.message), true])
    onMsg(['Đã xoá bản nháp.', false]); onBack()
  }
  const leave = () => { if (mayLeave()) onBack() }
  const review = (o: POrg, ok: boolean) => {
    const note = ok ? null : prompt(`Lý do trả lại danh sách của ${names.get(o.org_id) ?? 'trường'}:`)
    if (!ok && !note?.trim()) return
    run(supabase.rpc('training_plan_review', { p_plan: p!.id, p_org: o.org_id, p_approve: ok, p_note: note }), ok ? 'Đã chốt danh sách.' : 'Đã trả lại danh sách cho trường.')
  }
  const unassign = (o: POrg) => confirm(`Bỏ gán ${names.get(o.org_id) ?? 'trường'}? ${enrOf(o.org_id).length} nhà giáo đã chọn cũng bị bỏ khỏi đợt.`)
    && run(supabase.rpc('training_plan_unassign', { p_plan: p!.id, p_org: o.org_id }), 'Đã bỏ gán trường.')
  const setQuota = (o: POrg, v: string) => run(supabase.rpc('training_plan_assign', { p_plan: p!.id, p_orgs: [o.org_id], p_quota: v === '' ? null : Number(v) }))
  const removeEnr = (e: Enr) => confirm(`Bỏ ${e.teachers?.full_name ?? 'nhà giáo'} khỏi đợt?`)
    && run(supabase.from('training_enrollments').delete().eq('plan_id', e.plan_id).eq('teacher_id', e.teacher_id), `Đã bỏ ${e.teachers?.full_name ?? 'nhà giáo'} khỏi đợt.`)
  const validity = !items.length ? null : scErr.length ? <Chip tone="bad">⊗ {scErr.length} lỗi lịch</Chip> : sc.length ? <Chip tone="warn">⚠ {sc.length} lưu ý</Chip> : <Chip tone="good">✓ Lịch hợp lệ</Chip>

  const examSel = <select value={p.exam_mode ?? 'content'} aria-label="Cách làm bài kiểm tra" onChange={e => run(supabase.from('training_plans').update({ exam_mode: e.target.value }).eq('id', p.id), 'Đã đổi cách làm bài kiểm tra.')}>
    {EXAM_MODE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
  const progCodes = items.map((i, k) => ({ i, k, code: i.training_programs?.code ?? '', title: i.training_programs?.title ?? '—' }))
  const meta = [p.plan_code, p.year_name, p.term && TERM[p.term], span(p)].filter(Boolean).join(' · ')
  const infoDirty = JSON.stringify(toRow(f)) !== JSON.stringify(toRow({ name: p.name, year_name: p.year_name ?? '', term: p.term ?? '', mode: p.mode, provider: p.provider ?? '', starts_on: p.starts_on ?? '',
    ends_on: p.ends_on ?? '', budget: p.budget == null ? '' : String(p.budget), note: p.note ?? '', max_learners: p.max_learners == null ? '' : String(p.max_learners) }))
  const doneEdit = () => { const d = sched.dirty; if (mayLeave()) { if (d) sched.reset(); setEditing(false) } }

  const head = <div className="disthead2">
    <DetailHead back="Đợt đào tạo" onBack={leave} />
    <div className="distttl">
      <div className="distttlrow">
        {editing && edit ? <input className="disttitlein" defaultValue={p.name} maxLength={200} aria-label="Tên đợt" title="Bấm để sửa tên"
          onBlur={e => { const v = e.target.value.trim(); if (v && v !== p.name) run(supabase.from('training_plans').update({ name: v }).eq('id', p.id)); else e.target.value = p.name }} />
          : <h2 className="disttitle">{p.name}</h2>}
        <Chip tone={STATUS[p.pub_status][1]}>{STATUS[p.pub_status][0]}</Chip>
        {p.closed_at && <span className="pill inactive" title={`Đã chốt điểm danh, không nhận đăng ký, ghi danh thêm.${p.close_note ? ' Ghi chú: ' + p.close_note : ''}`}>Đã kết thúc {new Date(p.closed_at).toLocaleDateString('vi-VN')}</span>}
        {validity}
      </div>
      <small className="sub">{meta}{editing && <> · <span className={sched.dirty ? 'distunsaved' : undefined}>{sched.dirty ? 'Lịch chưa lưu' : 'Đã lưu'}</span></>}</small>
    </div>
    <span className="distheadright">
      <ActionBar items={[
        !editing && editSched && { key: 'edit', label: 'Chỉnh sửa', icon: 'pencil', onClick: () => setEditing(true) },
        editing && { key: 'done', label: 'Xong', rank: 1, disabled: busy, onClick: doneEdit },
        editing && editSched && sched.dirty && { key: 'undo', label: 'Huỷ thay đổi', rank: 1, disabled: busy, onClick: sched.reset },
        editing && edit && infoDirty && { key: 'info', label: 'Lưu thông tin', kind: 'primary', rank: 1, disabled: !f.name.trim() || badDates(f) || busy,
          onClick: () => run(supabase.from('training_plans').update(toRow(f)).eq('id', p.id), 'Đã lưu thông tin.') },
        editing && editSched && { key: 'save', label: busy ? 'Đang lưu…' : 'Lưu lịch', kind: sched.dirty ? 'primary' : undefined, rank: 1, disabled: !sched.dirty || busy, onClick: saveSched },
        can && p.pub_status === 'draft' && { key: 'pub', label: 'Ban hành', kind: 'primary', rank: 1, disabled: warn.length > 0 || scErr.length > 0 || busy,
          title: warn.length ? 'Chưa ban hành được: ' + warn.join('; ') : scErr.length ? 'Lịch còn lỗi' : undefined, onClick: () => { if (confirm(`Ban hành ${p.plan_code}? Đợt đã ban hành không xoá được (chỉ Ngừng dùng), trường được gán sẽ thấy đợt.`)) setStatus('published', `Đã ban hành ${p.plan_code}.`) } },
        can && p.pub_status === 'published' && { key: 'assign', label: 'Gán trường', kind: 'primary', onClick: () => setAssign(true) },
        can && p.pub_status === 'published' && !p.closed_at && { key: 'close', label: 'Kết thúc đợt', rank: 4, onClick: closePlan },
        can && !!p.closed_at && { key: 'reopen', label: 'Mở lại đợt', rank: 4, onClick: reopenPlan },
        can && p.pub_status === 'published' && { key: 'arch', label: 'Ngừng dùng', rank: 4, onClick: () => { if (confirm('Ngừng dùng đợt này? Trường đã gán vẫn giữ danh sách.')) setStatus('archived', 'Đã chuyển sang Ngừng dùng.') } },
        can && p.pub_status === 'archived' && { key: 'reuse', label: 'Dùng lại', onClick: () => setStatus('published', 'Đã dùng lại đợt.') },
        can && p.pub_status === 'draft' && { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: del },
      ]} max={editing ? 5 : 2} />
    </span>
  </div>

  /** Dành cho · Chương trình · Tổ chức */
  const forStrip = <div className="distfor">
    {/* 21/12: bỏ dòng "Dành cho" (đã bỏ Khung phân loại); đợt cũ có phân loại vẫn hiện */}
    {cls.path(p.node_id).length > 0 && <div className="distforrow"><span className="distforlab">Dành cho</span>
      <span className="distforpath">{cls.path(p.node_id).map((n, k) => <Fragment key={n.id}>{k > 0 && <span className="sep">›</span>}<b>{n.name}</b></Fragment>)}</span></div>}
    {!editing && <div className="distforrow"><span className="distforlab">Chương trình ({items.length})</span>
      <span className="distforprogs">{progCodes.length ? progCodes.map(({ i, k, code, title }) => <span key={i.program_id} className="distforprog"><i style={{ background: colorOf(k) }} /><b>{code}</b><span>{title}</span>
        <small>{num(hoursOf(i))} giờ{i.quota ? ` · chỉ tiêu ${i.quota} GV` : ''}{i.trainer ? ` · ${i.trainer}` : ''}</small></span>) : <span className="sub">Chưa chọn chương trình</span>}</span></div>}
    {!editing && <div className="distforrow"><span className="distforlab">Tổ chức</span>
      <span className="distforpath tporg"><span>{MODE[p.mode] ?? p.mode}</span><span className="sep">·</span><span>Đơn vị đào tạo <b>{p.provider || '—'}</b></span><span className="sep">·</span>
        <span>Kinh phí {money(p.budget)}</span><span className="sep">·</span><span>Tối đa: {p.max_learners ? `${p.max_learners} nhà giáo` : 'không giới hạn'}</span><span className="sep">·</span>
        <span>Bài kiểm tra: {EXAM_MODE.find(x => x[0] === (p.exam_mode ?? 'content'))?.[1]}</span></span></div>}
    {!editing && p.note && <div className="distforrow"><span className="distforlab">Ghi chú</span><span className="distforpath" style={{ whiteSpace: 'pre-wrap' }}>{p.note}</span></div>}
  </div>

  const schools = p.pub_status === 'draft' ? <p className="sub" style={{ margin: 0 }}>Chưa ban hành đợt.</p> : <div style={{ display: 'grid', gap: 12 }}>
      <SelfRegister p={p} can={can} regs={regs} orgs={orgs} names={names} onSave={(v, ok) => run(supabase.from('training_plans').update(v).eq('id', p.id), ok)}
        onInvite={() => load()} onReview={reviewReg} />
      <Capacity p={p} can={can} enr={enr.length} regs={regs} orgs={orgs} names={names}
        onSave={v => run(supabase.from('training_plans').update({ max_learners: v }).eq('id', p.id), v ? `Đã đặt số lượng tối đa ${v} nhà giáo.` : 'Đã bỏ giới hạn số lượng.')}
        onReview={reviewReg} />
      <PlanTeachers planId={p.id} planMode={p.record_mode} can={can} open={p.pub_status === 'published' && !p.closed_at} orgs={orgs} enr={enr} names={names} units={planUnitCount}
        onReview={review} onUnassign={unassign} onQuota={setQuota} onRemove={removeEnr}
        onMode={async (o, m) => { const { error } = await supabase.rpc('training_plan_org_update', { p_plan: p.id, p_org: o.org_id, p_mode: m })
          if (error) return errText(error.message)
          setMsg([`Đã đổi ${names.get(o.org_id) ?? 'trường'} sang ghi theo ${m === 'count' ? 'số lượng' : 'danh sách'}.`, false]); await load() }}
        onHeadcount={(o, n) => run(supabase.rpc('training_plan_org_update', { p_plan: p.id, p_org: o.org_id, p_headcount: n }), `Đã ghi ${n} giáo viên cho ${names.get(o.org_id) ?? 'trường'}.`)} />
    </div>
  const tabs: [Tab, string][] = [['sched', 'Lịch đào tạo'], ['exams', 'Đề kiểm tra'], ['reg', `Giáo viên tham gia${orgs.length ? ` (${orgs.length} trường)` : ''}`], ['results', 'Đánh giá và kết quả'], ['crit', 'Theo tiêu chí'], ...(essay.all ? [['essay', `Chấm tự luận${essay.wait ? ` (${essay.wait})` : ''}`] as [Tab, string]] : [])]
  const tabBar = <div className="segmented pdtabs tpdtabs" role="tablist">{tabs.map(([k, l]) =>
    <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>

  if (!editing) return <div className="panel distpanel">
    {head}
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    {forStrip}
    {tab === 'sched' ? <PlanSessions s={sched} plan={p} tabs={tabBar} extra={p.pub_status !== 'draft' ? <span><b>{orgs.length}</b> trường · <b>{enr.length}</b>{p.max_learners ? `/${p.max_learners}` : ''} GV</span> : undefined} />
      : <section className="distsec2 tpsessview">
        <h3 className="tptabh">{tabBar}{tab === 'reg' && can && p.pub_status === 'published' && !p.closed_at && <><span className="sp" /><button type="button" className="primary ttadd" onClick={() => setAdding(true)}>+ Thêm giáo viên</button></>}</h3>
        {tab === 'reg' && schools}
        {tab === 'essay' && <GradeEssays plan={p.id} onChange={loadEssay} />}
        {tab === 'exams' && <PlanExams planId={p.id} planOrg={p.org_id} items={items} can={can && !p.closed_at && p.pub_status !== 'archived'} />}
        {tab === 'crit' && (p.pub_status === 'draft' ? <p className="sub" style={{ margin: 0 }}>Chưa ban hành đợt.</p> : <PlanCriteria planId={p.id} enr={enr} names={names} />)}
        {tab === 'results' && (p.pub_status === 'draft' ? <p className="sub" style={{ margin: 0 }}>Chưa ban hành đợt.</p>
          : <>
            <div className="ptbar"><span className="sub">Cách tính kết quả:</span>
              {can && !p.closed_at ? <StatusSwitch now={p.result_source === 'manual' ? 'Nhập tay / Excel' : 'Tự tính'} onError={m => setMsg([errText(m), true])}
                steps={[{ label: p.result_source === 'manual' ? 'Đổi sang Tự tính' : 'Đổi sang Nhập tay',
                  confirm: p.result_source === 'manual' ? 'Đổi sang tự tính kết quả từ điểm danh và bài kiểm tra?' : 'Đổi sang nhập kết quả bằng tay / Excel? Kết quả không tự tính từ điểm danh và bài kiểm tra nữa.',
                  run: async () => { const { error } = await supabase.from('training_plans').update({ result_source: p.result_source === 'manual' ? 'system' : 'manual' }).eq('id', p.id)
                    if (error) return errText(error.message); await load() } }]} />
                : <b>{p.result_source === 'manual' ? 'Nhập tay / Excel' : 'Tự tính'}</b>}</div>
            {p.result_source === 'manual'
              ? <ManualResults planId={p.id} planName={p.name} planMode={p.record_mode} closed={!!p.closed_at} can={can} orgs={orgs} enr={enr} names={names} />
              : <PlanResults plan={p} embedded />}
          </>)}
      </section>}
  </div>

  return <div className="panel distpanel">
    {head}
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    {edit && warn.length > 0 && <p className="warnline">Chưa ban hành được: {warn.join('; ')}.</p>}
    {forStrip}
    <details className="panel tpinfo" open={!p.year_name}>
      <summary><b>Thông tin đợt</b>{infoDirty && <small className="distunsaved"> · chưa lưu</small>}</summary>
      {edit ? <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
          <InfoFields f={f} set={setF} />
          <label className="field"><span>Cách làm bài kiểm tra</span><select value={p.exam_mode ?? 'content'} onChange={e => run(supabase.from('training_plans').update({ exam_mode: e.target.value }).eq('id', p.id), 'Đã đổi cách làm bài kiểm tra.')}>
            {EXAM_MODE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div> : <div className="formgrid" style={{ marginTop: 12 }}><label className="field"><span>Cách làm bài kiểm tra</span>{examSel}</label></div>}
    </details>
    <section className="distsec2 first">
      <h3><i>1</i>Chương trình <small className="sub">{items.length} chương trình · {num(totalHours)} giờ{totalQuota ? ` · chỉ tiêu ${totalQuota} GV` : ''}</small></h3>
      <div className={edit ? "tppick" : ""}>
        {edit && <div>
          <p className="distpickhead"><b>Chương trình đào tạo đã ban hành</b> <span className="sub">{lvl ? `ưu tiên chương trình dùng cho ${cls.path(p.node_id).find(n => n.edu_level)?.name}` : 'tick để thêm vào đợt'}</span></p>
          {[...progs].filter(g => g.status === 'published').sort((a, b) => Number(fits(b)) - Number(fits(a))).map(g => { const on = items.some(i => i.program_id === g.id)
            return <div key={g.id} className={'distprogcard' + (on ? ' on' : '') + (fits(g) ? '' : ' off')}>
              <label className="distproghead"><input type="checkbox" checked={on} onChange={() => toggleProg(g, !on)} />
                <span>{g.ct_code && <Chip tone="ct">{g.ct_code}</Chip>} <b>{g.code} · {g.title}</b><br />
                  <small className="sub">{g.subjects.length} mô-đun · {g.subjects.reduce((a, sj) => a + sj.contents.length, 0)} nội dung · {num(g.hours)} giờ{!fits(g) ? ' · khác cấp học' : ''}</small></span></label>
            </div> })}
          {!progs.some(g => g.status === 'published') && <p className="sub">Chưa có chương trình đào tạo nào được ban hành.</p>}
        </div>}
        <div className="tpitems">
          {/* Chuẩn 18/12: DataTable thay bảng tự viết */}
          <DataTable id="plan-items" simple noTools fitCols className="ttwrap" rows={items} rowKey={i => i.program_id}
            empty={edit ? 'Tick chương trình bên trái để thêm vào đợt.' : 'Đợt chưa gắn chương trình đào tạo.'}
            foot={items.length > 1 ? <tfoot><tr className="tttot"><td /><td>Tổng</td><td className="num">{num(totalHours)}</td><td className="num">{totalQuota || '—'}</td><td /><td />{edit && <td />}</tr></tfoot> : undefined}
            cols={[
              { key: 'k', label: 'STT', num: true, text: i => String(items.indexOf(i) + 1), cell: i => items.indexOf(i) + 1 },
              { key: 'p', label: 'Chương trình', fixed: true, text: i => i.training_programs?.title ?? '', cell: i => <>
                <i className="tpdot" style={{ background: colorOf(items.indexOf(i)) }} /><b>{i.training_programs?.title ?? '—'}</b> <small className="sub">{[i.training_programs?.code, verOf(i), i.training_programs?.ct_code].filter(Boolean).join(' · ')}</small>
                {newerOf(i) && <div className="tpnewer"><small className={p.pub_status === 'draft' ? 'holwarn' : 'sub'}>Có v{newerOf(i)!.version_no}{p.pub_status === 'draft' ? ': chuyển sang bản mới trước khi ban hành' : ''}</small>
                  {can && p.pub_status !== 'archived' && !p.closed_at && <button type="button" className="linkbtn" disabled={busy} onClick={() => upgrade(i)}>Chuyển sang v{newerOf(i)!.version_no}</button>}</div>}
                <UnitPick prog={progs.find(x => x.id === i.program_id)} value={i.units ?? null} edit={edit} onSave={v => patchItem(i, { units: v })} /></> },
              { key: 'h', label: 'Số giờ', num: true, text: i => String(hoursOf(i)), cell: i => num(hoursOf(i)) },
              { key: 'q', label: 'Chỉ tiêu GV', num: true, text: i => String(i.quota ?? ''), cell: i => edit ? <input type="number" min={0} defaultValue={i.quota ?? ''} aria-label="Chỉ tiêu GV" className="numin"
                onBlur={e => { const v = e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))); if (v !== i.quota) patchItem(i, { quota: v }) }} /> : i.quota ?? '—' },
              { key: 't', label: 'Giảng viên', text: i => i.trainer ?? '', cell: i => edit ? <>
                <TrainerPick orgId={p.org_id} value={i.trainer_ids ?? []} ariaLabel={`Giảng viên ${i.training_programs?.title ?? ''}`} onChange={ids => patchItem(i, { trainer_ids: ids, trainer: null })} />
                {!i.trainer_ids?.length && i.trainer && <small className="sub">Đang ghi tay: {i.trainer}</small>}</> : i.trainer || '—' },
              { key: 'a', label: 'Trợ giảng', text: i => i.assistant ?? '', cell: i => edit ? <TrainerPick orgId={p.org_id} value={i.assistant_ids ?? []} ariaLabel={`Trợ giảng ${i.training_programs?.title ?? ''}`} placeholder="Chọn trợ giảng…"
                onChange={ids => patchItem(i, { assistant_ids: ids })} /> : i.assistant || '—' },
              ...(edit ? [{ key: 'mv', label: '', text: () => '', cell: (i: Item) => { const k = items.indexOf(i); return <span className="tools">
                <button type="button" aria-label="Chuyển lên" disabled={!k} onClick={() => move(k, -1)}>↑</button>
                <button type="button" aria-label="Chuyển xuống" disabled={k === items.length - 1} onClick={() => move(k, 1)}>↓</button></span> } }] as Col<Item>[] : []),
            ]} />
        </div>
      </div>
    </section>
    <section className="distsec2">
      <h3><i>2</i>Xếp lịch</h3>
      <ScheduleStep s={sched} plan={p} edit={editSched} />
    </section>
    <PlanSessions s={sched} plan={p} no={3} checks />
    <section className="distsec2">
      <h3><i>4</i>Gán trường & nhà giáo<span className="sp" />{can && p.pub_status === 'published' && <button type="button" className="primary" onClick={() => setAssign(true)}>Gán trường</button>}</h3>
      {p.pub_status !== 'draft' && <p style={{ margin: 0 }}><b>{orgs.length}</b> trường · <b>{enr.length}</b> nhà giáo</p>}
    </section>
  </div>
}

// ===== Đơn vị lập kế hoạch thêm thẳng nhà giáo (104): danh sách của trường tính là đã chốt (242, chốt 21/12);
//      chọn từng người hoặc tải file Excel (khớp theo họ tên); tự ghi danh mình =====
type PoolT = { id: string; full_name: string; subject: string | null; enrolled: boolean }
function DirectAdd({ planId, enr, onDone }: { planId: string; enr: Enr[]; onDone: (m: [string, boolean]) => void }) {
  const [schools, setSchools] = useState<{ org_id: string; name: string; assigned: boolean }[]>([])
  const [org, setOrg] = useState('')
  const [pool, setPool] = useState<PoolT[] | null>(null)
  const [pick, setPick] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [xl, setXl] = useState<[string, boolean] | null>(null)
  const [me, setMe] = useState<string | null>(null)
  useEffect(() => {
    fetchAll(() => supabase.rpc('training_plan_schools', { p_plan: planId })).then(({ data }) => setSchools((data ?? []) as { org_id: string; name: string; assigned: boolean }[]))
  }, [planId])
  useEffect(() => { supabase.rpc('my_teacher_id').then(({ data }) => setMe((data as string | null) ?? null)) }, [planId, enr.length])
  useEffect(() => {
    setPick(new Set())
    if (!org) return setPool(null)
    setPool(null)
    supabase.rpc('training_plan_teacher_pool', { p_plan: planId, p_org: org }).then(({ data }) => setPool((data ?? []) as PoolT[]))
  }, [org, planId, enr.length])
  const meIn = !!me && enr.some(e => e.teacher_id === me)
  const shown = (pool ?? []).filter(t => !q || `${t.full_name} ${t.subject ?? ''}`.toLowerCase().includes(q.toLowerCase()))
  const free = shown.filter(t => !t.enrolled)
  async function add() {
    const c = await enrollCheck(planId, [...pick]); if (c.err) return onDone([c.err, true]); if (!c.ok) return
    setBusy(true)
    const { data, error } = await supabase.rpc('training_plan_add_teachers', { p_plan: planId, p_teachers: [...pick], p_approve: true })
    setBusy(false)
    if (error) return onDone([errText(error.message), true])
    onDone([`Đã ghi danh ${data ?? pick.size} giáo viên.`, false])
  }
  async function addMe() {
    setBusy(true)
    const { error } = await supabase.rpc('training_plan_add_me', { p_plan: planId, p_approve: true })
    setBusy(false)
    onDone(error ? [errText(error.message), true] : ['Đã ghi danh anh/chị vào đợt. Chuyển sang vai trò Nhà giáo để xem lịch, học và quét QR điểm danh.', false])
  }
  return <section className="panel" style={{ display: 'grid', gap: 12 }}>
    <div className="bar" style={{ margin: 0 }}><h3 style={{ margin: 0 }}>Thêm nhà giáo trực tiếp</h3>
      <div className="tools">{meIn ? <Chip tone="good">✓ Bạn đã có tên trong đợt</Chip>
        : <button type="button" disabled={busy} onClick={addMe}>Ghi danh tôi vào khoá này</button>}</div></div>
    <small className="sub">Chọn nhà giáo của bất kỳ trường nào, không cần chờ trường gửi danh sách. Trường chưa được gán sẽ tự được gán.</small>
    <div className="tools" style={{ flexWrap: 'wrap' }}>
      <SchoolPicker single value={org ? [org] : []} onChange={v => setOrg(v[0] ?? '')} style={{ flex: '1 1 520px' }}
        options={schools.map(s => ({ id: s.org_id, name: s.name, note: s.assigned ? 'đã gán' : null }))} />
      {org && <input placeholder="Tìm nhà giáo, môn…" value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm nhà giáo" />}
      {org && free.length > 0 && <button type="button" onClick={() => setPick(pick.size === free.length ? new Set() : new Set(free.map(t => t.id)))}>{pick.size === free.length ? 'Bỏ chọn' : `Chọn cả ${free.length}`}</button>}
    </div>
    {org && (!pool ? <p className="sub">Đang tải…</p> : <div className="reggrid">
      {shown.map(t => <label className="roomrow" key={t.id}><span>{t.full_name}{t.subject && <small className="sub"> · {t.subject}</small>}
        {t.enrolled && <small className="sub" style={{ display: 'block' }}>Đã có tên</small>}</span>
        <input type="checkbox" disabled={t.enrolled} checked={t.enrolled || pick.has(t.id)} aria-label={`Chọn ${t.full_name}`}
          onChange={e => setPick(x => { const n = new Set(x); if (e.target.checked) n.add(t.id); else n.delete(t.id); return n })} /></label>)}
      {!shown.length && <small className="sub">{pool.length ? 'Không có nhà giáo nào khớp.' : 'Trường chưa có nhà giáo.'}</small>}
    </div>)}
    {org && pool && <div className="tools" style={{ flexWrap: 'wrap' }}>
      <ImportExcel label="Tải file Excel" templateLabel="Tải file mẫu" template="mau-giao-vien-dot-dao-tao.xlsx"
        columns={[{ key: 'name', label: 'Họ tên', aliases: ['Họ và tên', 'Giáo viên'], required: true }, { key: 'subject', label: 'Môn' }]}
        sample={[['Nguyễn Văn A', 'Toán']]} onMessage={(m, bad) => setXl([m, !!bad])}
        onRecords={async recs => {
          const key = (x: string) => norm(x).toLowerCase().replace(/\s+/g, ' ').trim()
          const by = new Map<string, PoolT[]>(); pool.forEach(t => by.set(key(t.full_name), [...(by.get(key(t.full_name)) ?? []), t]))
          const got = new Set(pick), miss: string[] = [], dup: string[] = []
          recs.forEach(r => { const hit = (by.get(key(r.name)) ?? []).filter(t => !r.subject || !t.subject || key(t.subject) === key(r.subject))
            if (!hit.length) miss.push(`dòng ${r._line}: ${r.name}`); else if (hit.length > 1) dup.push(`dòng ${r._line}: ${r.name}`); else if (!hit[0].enrolled) got.add(hit[0].id) })
          setPick(got)
          return `Đã chọn ${got.size - pick.size} giáo viên từ file.${miss.length ? ` Không có trong trường: ${miss.join('; ')}.` : ''}${dup.length ? ` Trùng tên, chọn tay: ${dup.join('; ')}.` : ''}`
        }} />
      <span className="sp" />
      <button type="button" className="primary" disabled={busy || !pick.size} onClick={add}>Thêm {pick.size || ''} giáo viên</button>
    </div>}
    {xl && <p className={xl[1] ? 'msg' : 'sub'} role="status">{xl[0]}</p>}
  </section>
}

// ===== Nội dung đào tạo chọn trong kế hoạch (097): toàn bộ hoặc một phần =====
function UnitPick({ prog, value, edit, onSave }: { prog?: Prog; value: string[] | null; edit: boolean; onSave: (v: string[] | null) => Promise<boolean> }) {
  const [open, setOpen] = useState(false)
  const all = prog ? prog.subjects.flatMap(sj => sj.contents.map(c => c.id)) : []
  const [sel, setSel] = useState<Set<string>>(new Set(value ?? all))
  useEffect(() => { setSel(new Set(value ?? all)) }, [value?.join(','), prog?.id])
  if (!prog || !all.length) return null
  const n = value ? value.length : all.length
  const label = !value ? `Toàn bộ ${all.length} nội dung` : `${n}/${all.length} nội dung đã chọn`
  const toggle = (ids: string[], on: boolean) => setSel(o => { const x = new Set(o); ids.forEach(id => on ? x.add(id) : x.delete(id)); return x })
  const dirty = sel.size !== n || (value ? value.some(id => !sel.has(id)) : sel.size !== all.length)
  const save = async () => { if (!sel.size) return; if (await onSave(sel.size === all.length ? null : all.filter(id => sel.has(id)))) setOpen(false) }
  return <div className="tpunits">
    <button type="button" className="linkbtn" aria-expanded={open} onClick={() => setOpen(!open)}>
      {value ? <span className="tpunitpart">{label}</span> : label} {open ? '▴' : '▾'}</button>
    {open && <div className="tpunittree">
      {prog.subjects.map(sj => { const ids = sj.contents.map(c => c.id), k = ids.filter(id => sel.has(id)).length
        return <fieldset key={sj.id} disabled={!edit}>
          <legend><label><input type="checkbox" checked={k === ids.length && k > 0} ref={el => { if (el) el.indeterminate = k > 0 && k < ids.length }}
            onChange={e => toggle(ids, e.target.checked)} /> <b>{sj.title}</b> <small className="sub">{k}/{ids.length} nội dung</small></label></legend>
          {sj.contents.map(c => <label key={c.id} className="tpunit"><input type="checkbox" checked={sel.has(c.id)} onChange={e => toggle([c.id], e.target.checked)} />
            <span>{c.title}</span><small className="sub">{num(c.hours)} giờ</small></label>)}
        </fieldset> })}
      {edit && <div className="tools">
        <button type="button" className="primary" disabled={!sel.size || !dirty} onClick={save}>Lưu nội dung chọn</button>
        <button type="button" disabled={sel.size === all.length} onClick={() => setSel(new Set(all))}>Chọn toàn bộ</button>
        {!sel.size && <small className="warnline">Chọn ít nhất một nội dung.</small>}
        <small className="sub">Xếp lịch, học trực tuyến và kết quả chỉ tính nội dung đã chọn.</small></div>}
    </div>}
  </div>
}

// ===== Nhà giáo tự đăng ký (098): bật / tắt, hạn đăng ký =====
const today = () => { const d = new Date(); return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) }
/** Gửi thông báo mời GV đăng ký (đơn vị lập kế hoạch: tất cả trường được gán; trường: GV của trường) */
async function invite(planId: string, orgId: string | null): Promise<[string, boolean]> {
  const { data, error } = await supabase.rpc('training_register_invite', { p_plan: planId, p_org: orgId })
  if (error) return [errText(error.message), true]
  const n = Number(data) || 0
  return [n ? `Đã gửi thông báo mời đăng ký cho ${n} nhà giáo.` : 'Không còn nhà giáo nào chưa đăng ký để mời.', false]
}
/** Link đăng ký gửi cho GV: mở thẳng màn đăng ký của kế hoạch (chưa đăng nhập thì đăng nhập trước) */
export const regLink = (planId: string) => `${location.origin}${location.pathname}?dk=${planId}`
function CopyLink({ planId }: { planId: string }) {
  const [done, setDone] = useState(false)
  const link = regLink(planId)
  return <span className="reglink">
    <input readOnly value={link} aria-label="Link đăng ký" onFocus={e => e.target.select()} />
    <button type="button" onClick={() => { navigator.clipboard?.writeText(link).then(() => { setDone(true); setTimeout(() => setDone(false), 2000) }, () => undefined) }}>{done ? 'Đã chép' : 'Sao chép link'}</button>
  </span>
}
/** Mời đăng ký: gửi thông báo + link, kèm tình trạng đã gửi / đã xem / đã đăng ký. Ẩn khi kế hoạch chưa mở / đã hết hạn đăng ký */
type IStat = { org_id: string; org_name: string; invited_at: string | null; teachers: number; no_account: number; sent: number; seen: number; registered: number; last_sent: string | null }
const hmd = (d: string) => new Date(d).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
function InviteBar({ p, orgs, org, onDone }: { p: TPlan; orgs: POrg[]; org: string | null; onDone?: () => void }) {
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<[string, boolean, string] | null>(null)
  const [st, setSt] = useState<IStat[] | null>(null)
  const openOrgs = orgs.filter(o => o.status === 'assigned' || o.status === 'returned')
  const loadSt = () => supabase.rpc('training_invite_status', { p_plan: p.id }).then(({ data, error }) => setSt(error ? [] : ((data as IStat[]) ?? []).filter(x => !org || x.org_id === org)))
  useEffect(() => { loadSt() }, [p.id, org])
  if (!p.self_register || p.pub_status !== 'published' || (p.register_until && p.register_until < today())) return null
  async function send() {
    setBusy(true); setRes(null)
    const r = await invite(p.id, org)
    setRes([r[0], r[1], new Date().toISOString()]); await loadSt(); setBusy(false); onDone?.()
  }
  const sum = (k: keyof IStat) => (st ?? []).reduce((a, x) => a + (Number(x[k]) || 0), 0)
  const sent = sum('sent'), last = (st ?? []).map(x => x.last_sent).filter(Boolean).sort().pop()
  return <div className="invitebar">
    <div className="tools" style={{ flexWrap: 'wrap' }}>
      <button type="button" className="primary" disabled={busy || !openOrgs.length} title={openOrgs.length ? undefined : 'Chưa có trường nào đang nhận đăng ký'} onClick={send}>
        {busy ? 'Đang gửi…' : 'Gửi thông báo mời đăng ký'}</button>
      <CopyLink planId={p.id} />
      <InfoTip bare>{`Thông báo đến chuông của nhà giáo ${openOrgs.length > 1 ? `ở ${openOrgs.length} trường đang nhận đăng ký` : 'của trường'} chưa đăng ký; người đã đăng ký hoặc đã có tên không bị làm phiền. Link dán vào Zalo, email: nhà giáo bấm vào, đăng nhập là tới đúng màn đăng ký.`}</InfoTip>
    </div>
    {res && <p className={'invres' + (res[1] ? ' bad' : '')} role="status"><b>{res[1] ? '✕' : '✓'}</b> {res[0]}{!res[1] && ` (${hmd(res[2])})`}</p>}
    {st && sent > 0 && <details className="invstat">
      <summary><b>Đã gửi tới {sent} nhà giáo</b> · {sum('seen')} đã xem thông báo · {sum('registered')} đã đăng ký / có tên{last ? ` · lần gửi gần nhất ${hmd(last)}` : ''}
        <InfoTip bare>{'"Đã nhận": thông báo đã vào chuông của nhà giáo; "Đã xem": nhà giáo đã mở thông báo. GV chưa có tài khoản không nhận được thông báo: gửi link qua Zalo, email.'}</InfoTip></summary>
      <DataTable id="plan-invite" simple noTools fitCols className="ttwrap" rows={st} rowKey={x => x.org_id} cols={[
        { key: 'o', label: 'Trường', fixed: true, text: x => x.org_name, cell: x => <span title={x.invited_at ? `Mời ${hmd(x.invited_at)}` : undefined}>{x.org_name}</span> },
        { key: 't', label: 'GV của trường', num: true, text: x => String(x.teachers), cell: x => x.teachers },
        { key: 's', label: 'Đã nhận thông báo', num: true, text: x => String(x.sent), cell: x => x.sent },
        { key: 'v', label: 'Đã xem', num: true, text: x => String(x.seen), cell: x => <>{x.seen}{x.sent ? <small className="sub"> ({Math.round(x.seen * 100 / x.sent)}%)</small> : null}</> },
        { key: 'r', label: 'Đã đăng ký / có tên', num: true, text: x => String(x.registered), cell: x => x.registered },
        { key: 'n', label: 'Chưa có tài khoản', num: true, text: x => String(x.no_account), cell: x => x.no_account ? <span className="warnline">{x.no_account}</span> : 0 },
      ]} />
    </details>}
  </div>
}

function SelfRegister({ p, can, regs, orgs, names, onSave, onInvite, onReview }: { p: TPlan; can: boolean; regs: Reg[]; orgs: POrg[]; names: Map<string, string>
  onSave: (v: Partial<TPlan>, ok: string) => Promise<boolean>; onInvite: () => void; onReview: (r: Reg, ok: boolean) => void }) {
  const [on, setOn] = useState(!!p.self_register)
  const [until, setUntil] = useState(p.register_until ?? '')
  const [appr, setAppr] = useState(p.register_approval !== false)
  useEffect(() => { setOn(!!p.self_register); setUntil(p.register_until ?? ''); setAppr(p.register_approval !== false) }, [p.self_register, p.register_until, p.register_approval])
  const dirty = on !== !!p.self_register || (until || null) !== (p.register_until ?? null) || appr !== (p.register_approval !== false)
  const closed = p.register_until && p.register_until < today()
  const n = (s: Reg['status']) => regs.filter(r => r.status === s).length
  const pend = regs.filter(r => r.status === 'pending').sort((a, b) => a.created_at.localeCompare(b.created_at))
  if (!can && !p.self_register) return null
  return <section className="panel" style={{ display: 'grid', gap: 10 }}>
    <div className="bar" style={{ margin: 0 }}><h3 style={{ margin: 0 }}>Nhà giáo tự đăng ký <InfoTip bare>{`Nhà giáo đăng ký ở mục Đăng ký đào tạo (hoặc bấm link mời). Hệ thống kiểm tra hạn đăng ký, chương trình tiên quyết, chỉ tiêu của trường và trùng lịch; nội dung đã đạt ở đợt trước được đề xuất miễn. Trường chốt danh sách như thường lệ.${p.pub_status === 'draft' ? ' Nhà giáo chỉ thấy đợt sau khi ban hành và gán trường.' : ''}`}</InfoTip></h3>
      {p.self_register && <small className="sub">{regs.length} lượt đăng ký · {n('pending')} chờ duyệt{n('waitlist') ? ` · ${n('waitlist')} trong danh sách chờ` : ''} · {n('accepted')} đã duyệt · {n('rejected')} không duyệt</small>}</div>
    {can ? <>
      <div className="tools" style={{ flexWrap: 'wrap', alignItems: 'end' }}>
        <label className="tpcheck"><input type="checkbox" checked={on} onChange={e => setOn(e.target.checked)} /> Cho nhà giáo của trường được gán tự đăng ký, chọn nội dung muốn học</label>
        <label className="field" style={{ margin: 0 }}><span>Hạn đăng ký</span><input type="date" value={until} disabled={!on} onChange={e => setUntil(e.target.value)} /></label>
      </div>
      <fieldset className="regappr" disabled={!on}><legend>Khi nhà giáo đăng ký</legend>
        <label><input type="radio" name={'appr' + p.id} checked={appr} onChange={() => setAppr(true)} /> <b>Cần duyệt</b> <small className="sub">— trường hoặc đơn vị tổ chức duyệt rồi nhà giáo mới có tên tham gia; không duyệt thì nhà giáo nhận thông báo kèm lý do</small></label>
        <label><input type="radio" name={'appr' + p.id} checked={!appr} onChange={() => setAppr(false)} /> <b>Không cần duyệt</b> <small className="sub">— còn chỗ là có tên tham gia ngay; hết chỗ thì vào danh sách chờ</small></label>
      </fieldset>
      <div className="tools">
        <button type="button" className="primary" disabled={!dirty || (on && !until)} onClick={() => onSave({ self_register: on, register_until: on ? until || null : p.register_until ?? null, register_approval: appr },
          on ? `Đã mở đăng ký đến ${day(until)} (${appr ? 'cần duyệt' : 'không cần duyệt'}).` : 'Đã tắt tự đăng ký.')}>Lưu</button>
        {on && !until && <small className="warnline">Chọn hạn đăng ký.</small>}
        {dirty && <small className="sub">Lưu trước khi gửi lời mời.</small>}
      </div>
    </> : <p className="sub" style={{ margin: 0 }}>Mở đến hết {day(p.register_until ?? null) || 'khi trường gửi danh sách'} · {p.register_approval !== false ? 'cần duyệt' : 'không cần duyệt'}.</p>}
    {p.self_register && closed && <p className="warnline" style={{ margin: 0 }}>Đã hết hạn đăng ký ({day(p.register_until!)}).</p>}
    {can && !dirty && <InviteBar p={p} orgs={orgs} org={null} onDone={onInvite} />}
    {can && pend.length > 0 && <>
      <h4 style={{ margin: '4px 0 0' }}>Chờ duyệt ({pend.length})</h4>
      <DataTable id="plan-reg-pend" simple noTools fitCols className="ttwrap" rows={pend} rowKey={r => r.teacher_id} cols={[regWho,
        { key: 'o', label: 'Trường', text: r => names.get(r.org_id) ?? '', cell: r => names.get(r.org_id) ?? '…' }, regNote, regAt,
        { key: 'x', label: '', text: () => '', cell: r => <span className="tools"><button type="button" className="primary" onClick={() => onReview(r, true)}>Duyệt</button>
          <button type="button" onClick={() => onReview(r, false)}>Không duyệt</button></span> }]} />
    </>}
  </section>
}

const regWho: Col<Reg> = { key: 'n', label: 'Nhà giáo', fixed: true, text: r => r.teachers?.full_name ?? '', cell: r => <><b>{r.teachers?.full_name ?? '—'}</b>{r.teachers?.subject && <small className="sub"> · {r.teachers.subject}</small>}</> }
const regNote: Col<Reg> = { key: 'w', label: 'Lưu ý', text: r => [r.note, ...r.warnings].filter(Boolean).join(' '), cell: r => !r.note && !r.warnings.length ? '—'
  : <>{r.note && <small>“{r.note}”</small>}{r.warnings.map((w, k) => <small key={k} className="warnline" style={{ display: 'block' }}>{w}</small>)}</> }
const regAt: Col<Reg> = { key: 'at', label: 'Gửi lúc', text: r => r.created_at, cell: r => new Date(r.created_at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) }

// ===== Số lượng tối đa của cả kế hoạch, danh sách chờ (111) =====
function Capacity({ p, can, enr, regs, orgs, names, onSave, onReview }: { p: TPlan; can: boolean; enr: number; regs: Reg[]; orgs: POrg[]; names: Map<string, string>
  onSave: (v: number | null) => void; onReview: (r: Reg, ok: boolean) => void }) {
  const [v, setV] = useState(p.max_learners == null ? '' : String(p.max_learners))
  useEffect(() => { setV(p.max_learners == null ? '' : String(p.max_learners)) }, [p.max_learners])
  const max = p.max_learners ?? null
  const pend = regs.filter(r => r.status === 'pending').length
  const used = enr + pend
  const wait = regs.filter(r => r.status === 'waitlist').sort((a, b) => a.created_at.localeCompare(b.created_at))
  const sumQuota = orgs.every(o => o.quota != null) ? orgs.reduce((a, o) => a + (o.quota ?? 0), 0) : null
  const next = v === '' ? null : Math.max(1, Math.round(Number(v) || 1))
  const pct = max ? Math.min(100, Math.round(used * 100 / max)) : 0
  return <section className="panel" style={{ display: 'grid', gap: 10 }}>
    <div className="bar" style={{ margin: 0 }}><h3 style={{ margin: 0 }}>Số lượng <InfoTip bare>{'Số đã dùng gồm nhà giáo có tên và đăng ký đang chờ duyệt. Khi đủ, nhà giáo được báo "Đợt đã đủ số lượng" và có thể gửi đăng ký chờ; đơn vị lập đợt nhận thông báo lúc đạt 90% và 100%, và khi có chỗ trống mà còn người chờ. Chỉ tiêu từng trường vẫn áp dụng.'}</InfoTip></h3>
      <small className="sub">{max ? `${used}/${max} chỗ đã dùng` : `${used} nhà giáo`} ({enr} có tên{pend ? `, ${pend} chờ duyệt` : ''}){wait.length ? ` · ${wait.length} trong danh sách chờ` : ''}</small></div>
    {max != null && <div className="capbar" role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={used} aria-label="Chỗ đã dùng">
      <i style={{ width: pct + '%' }} className={used >= max ? 'full' : pct >= 90 ? 'near' : ''} /></div>}
    {can ? <div className="tools" style={{ flexWrap: 'wrap', alignItems: 'end' }}>
      <label className="field" style={{ margin: 0 }}><span>Số lượng tối đa (GV, cả đợt)</span>
        <input type="number" min={1} value={v} onChange={e => setV(e.target.value)} placeholder="Không giới hạn" style={{ width: 170 }} /></label>
      <button type="button" className="primary" disabled={next === max} onClick={() => onSave(next)}>Lưu</button>
      {next != null && next < used && <small className="warnline">Thấp hơn số đã dùng ({used}): người đã có tên giữ nguyên, chỉ chặn đăng ký mới.</small>}
    </div> : <p className="sub" style={{ margin: 0 }}>{max ? `Tối đa ${max} nhà giáo cho cả đợt.` : 'Không giới hạn số lượng cho cả đợt.'}</p>}
    {max != null && sumQuota != null && sumQuota > max && <small className="sub">Tổng chỉ tiêu các trường ({sumQuota}) lớn hơn số lượng tối đa ({max}): trường nào đăng ký trước được trước.</small>}
    {wait.length > 0 && <DataTable id="plan-wait" simple noTools fitCols className="ttwrap" rows={wait} rowKey={r => r.teacher_id} cols={[
      { key: 'k', label: 'Thứ tự', num: true, text: r => String(wait.indexOf(r) + 1), cell: r => wait.indexOf(r) + 1 }, regWho,
      { key: 'o', label: 'Trường', text: r => names.get(r.org_id) ?? '', cell: r => names.get(r.org_id) ?? '…' }, regAt,
      ...(can ? [{ key: 'x', label: '', text: () => '', cell: (r: Reg) => <span className="tools"><button type="button" className="primary" disabled={max != null && used >= max} title={max != null && used >= max ? 'Chưa có chỗ trống' : undefined} onClick={() => onReview(r, true)}>Nhận</button>
        <button type="button" onClick={() => onReview(r, false)}>Từ chối</button></span> }] as Col<Reg>[] : [])]} />}
  </section>
}

/** Trường xét đăng ký của nhà giáo: nội dung chọn, đề nghị miễn, cảnh báo trùng lịch; nhận hoặc từ chối kèm lý do */
function SchoolRegs({ regs, unitTitle, total, edit, onReview }: { regs: Reg[]; unitTitle: (id: string) => string; total: number; edit: boolean
  onReview: (r: Reg, ok: boolean) => void }) {
  const [all, setAll] = useState(false)
  if (!regs.length) return null
  const open = (r: Reg) => r.status === 'pending' || r.status === 'waitlist'
  const pend = regs.filter(r => r.status === 'pending')
  const wait = regs.filter(r => r.status === 'waitlist').sort((a, b) => a.created_at.localeCompare(b.created_at))
  const shown = all ? [...regs].sort((a, b) => (open(a) ? 0 : 1) - (open(b) ? 0 : 1) || b.created_at.localeCompare(a.created_at)) : [...pend, ...wait]
  return <section className="panel" style={{ display: 'grid', gap: 12 }}>
    <div className="bar" style={{ margin: 0 }}><h3 style={{ margin: 0 }}>Nhà giáo tự đăng ký <InfoTip bare>{"Duyệt thì nhà giáo có tên trong danh sách (chỉ học nội dung đã chọn) và nhận thông báo; không duyệt thì nhà giáo nhận thông báo kèm lý do. Cần xử lý hết đăng ký chờ duyệt trước khi chốt danh sách. Danh sách chờ: nhà giáo đăng ký khi đã hết chỗ, xếp theo thứ tự gửi; có chỗ trống thì nhận được."}</InfoTip></h3>
      <div className="tools"><small className="sub">{pend.length} chờ duyệt{wait.length ? ` · ${wait.length} danh sách chờ` : ''} · {regs.length} lượt</small>
        {regs.length > pend.length + wait.length && <button type="button" className="linkbtn" onClick={() => setAll(!all)}>{all ? 'Chỉ hiện chờ duyệt' : 'Xem cả đã xử lý'}</button>}</div></div>
    <DataTable id="plan-school-regs" simple noTools fitCols className="ttwrap" rows={shown} rowKey={r => r.teacher_id} cols={[regWho,
      { key: 'u', label: 'Nội dung đăng ký', text: r => '', cell: r => { const learn = r.units ? r.units.filter(u => !r.exempt_units.includes(u)) : null
        return <>{learn ? `${learn.length}/${total} nội dung: ${learn.map(unitTitle).join('; ')}` : `Toàn bộ${r.exempt_units.length ? ` (${total - r.exempt_units.length}/${total} nội dung)` : ` ${total} nội dung`}`}
          {r.exempt_units.length > 0 && <><br /><small className="sub">Đề nghị miễn (đã đạt trước đây): {r.exempt_units.map(unitTitle).join('; ')}</small></>}</> } },
      regNote, regAt,
      { key: 'st', label: 'Trạng thái', text: r => REG_ST[r.status][0], cell: r => <><span className={'pill ' + REG_ST[r.status][1]}>{REG_ST[r.status][0]}{r.status === 'waitlist' ? ` · thứ ${wait.indexOf(r) + 1}` : ''}</span>{r.reason && r.status === 'rejected' && <small className="sub"> {r.reason}</small>}</> },
      ...(edit ? [{ key: 'x', label: '', text: () => '', cell: (r: Reg) => open(r) ? <span className="tools"><button type="button" className="primary" onClick={() => onReview(r, true)}>Duyệt</button>
        <button type="button" onClick={() => onReview(r, false)}>Không duyệt</button></span> : null }] as Col<Reg>[] : [])]} />
  </section>
}

// ===== Gán trường (view riêng) =====
function AssignSchools({ plan, taken, onBack, onDone }: { plan: TPlan; taken: Set<string>; onBack: () => void; onDone: (m: string) => void }) {
  const [schools, setSchools] = useState<{ id: string; name: string; parent: string | null }[] | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  const [quota, setQuota] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    // RLS chỉ trả về trường trong phạm vi quản lý (KDI thấy tất cả trường); RPC gán kiểm tra lại phạm vi
    fetchAll(() => supabase.from('organizations').select('id, name, parent:parent_id(name)').eq('type', 'school').order('name').order('id')).then(({ data }) =>
      setSchools(((data ?? []) as unknown as { id: string; name: string; parent: { name: string } | null }[]).map(o => ({ id: o.id, name: o.name, parent: o.parent?.name ?? null }))))
  }, [])
  // Trường ngoài phạm vi áp dụng của chương trình trong kế hoạch: làm mờ, không chọn được
  const [out, setOut] = useState<Set<string>>(new Set())
  useEffect(() => {
    if (!schools?.length) return
    supabase.rpc('training_plan_out_of_scope', { p_plan: plan.id, p_orgs: schools.map(s => s.id) }).then(({ data }) => setOut(new Set((data as string[] | null) ?? [])))
    supabase.rpc('training_plan_no_package', { p_plan: plan.id, p_orgs: schools.map(s => s.id) }).then(({ data, error }) => setNoPkg(error ? null : new Set((data as string[] | null) ?? [])))
  }, [schools, plan.id])
  // 22/12: mặc định chỉ hiện trường đã có gói đào tạo của đợt (bỏ tick để thấy mọi trường, vẫn hỏi lại khi gán trường chưa có gói)
  const [noPkg, setNoPkg] = useState<Set<string> | null>(null)
  const [onlyPkg, setOnlyPkg] = useState(true)
  const pkgOn = onlyPkg && !!noPkg && (schools?.length ?? 0) > noPkg.size
  const reg = useRegionFilter(schools ?? [])
  const fold = (x: string) => norm(x).toLowerCase(), fq = fold(q.trim())
  const match = reg.shown.filter(s => !taken.has(s.id) && (!pkgOn || !noPkg!.has(s.id)) && (!fq || fold(`${s.name} ${s.parent ?? ''}`).includes(fq)))
  const shown = match.filter(s => !out.has(s.id)), outShown = match.filter(s => out.has(s.id))
  async function save() {
    setBusy(true); setErr('')
    // 222: trường chưa có gói đào tạo của đợt vẫn gán được, chỉ cảnh báo
    const { data: no } = await supabase.rpc('training_plan_no_package', { p_plan: plan.id, p_orgs: [...sel] })
    const miss = ((no as string[] | null) ?? []).map(id => schools?.find(s => s.id === id)?.name ?? id)
    if (miss.length && !confirm(`${miss.length} trường chưa có gói đào tạo của đợt này: ${miss.slice(0, 5).join(', ')}${miss.length > 5 ? '…' : ''}.\n\nGiáo viên của trường vẫn học được nội dung của đợt. Vẫn gán?`)) return setBusy(false)
    // 237: trường đặt số suất giáo viên cho gói: đã dùng + chỉ tiêu đợt vượt suất thì cảnh báo, không chặn
    const q = quota === '' ? null : Math.max(0, Math.round(Number(quota)))
    const { data: over } = await supabase.rpc('training_plan_over_seats', { p_plan: plan.id, p_orgs: [...sel], p_quota: q })
    const ov = ((over as { org_id: string; used: number; seats: number }[] | null) ?? []).map(o => `${schools?.find(s => s.id === o.org_id)?.name ?? o.org_id}: ${o.used}/${o.seats} giáo viên theo hợp đồng`)
    if (ov.length && !confirm(`${ov.length} trường vượt số giáo viên theo hợp đồng của gói${q ? ` (tính cả chỉ tiêu ${q} của đợt)` : ''}:\n${ov.slice(0, 5).join('\n')}${ov.length > 5 ? '\n…' : ''}\n\nVẫn gán?`)) return setBusy(false)
    const { error } = await supabase.rpc('training_plan_assign', { p_plan: plan.id, p_orgs: [...sel], p_quota: q })
    setBusy(false)
    if (error) return setErr(errText(error.message))
    onDone(`Đã gán ${sel.size} trường. Trường sẽ thấy đợt ở mục Tổ chức đào tạo và chọn nhà giáo.`)
  }
  return <ElView back={plan.name} onBack={onBack} title="Gán trường" sub={`${plan.plan_code} · chọn các trường tham gia đợt`}
    actions={<button type="button" className="primary" disabled={!sel.size || busy} onClick={save}>Gán {sel.size || ''} trường</button>}>
    <section className="panel" style={{ display: 'grid', gap: 12 }}>
      <div className="bar" style={{ margin: 0 }}>
        <div className="tools">
          {reg.select}
          <input type="search" placeholder="Tìm trường, đơn vị quản lý…" value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm trường" />
          <input type="number" min={0} value={quota} onChange={e => setQuota(e.target.value)} placeholder="Chỉ tiêu GV mỗi trường" title="Để trống = không giới hạn" style={{ width: 190 }} aria-label="Chỉ tiêu mỗi trường" />
          {noPkg && (schools?.length ?? 0) > noPkg.size && <label className="chk"><input type="checkbox" checked={onlyPkg} onChange={e => setOnlyPkg(e.target.checked)} /> Chỉ trường có gói của đợt</label>}
        </div>
        <div className="tools"><button type="button" onClick={() => setSel(new Set(shown.map(s => s.id)))} disabled={!shown.length}>Chọn tất cả ({shown.length})</button>
          <button type="button" onClick={() => setSel(new Set())} disabled={!sel.size}>Bỏ chọn</button></div>
      </div>
      {err && <p className="msg">{err}</p>}
      {!schools ? <p className="sub">Đang tải…</p> : <div className="reggrid">
        {shown.map(s => <label className="roomrow" key={s.id}><span>{s.name}{s.parent && <><br /><small className="sub">{s.parent}</small></>}</span>
          <input type="checkbox" checked={sel.has(s.id)} onChange={e => { const n = new Set(sel); if (e.target.checked) n.add(s.id); else n.delete(s.id); setSel(n) }} /></label>)}
        {!shown.length && <small className="sub">{schools.length ? 'Không còn trường nào để gán.' : 'Không có trường nào trong phạm vi quản lý.'}</small>}
      </div>}
      {outShown.length > 0 && <details className="outscope"><summary>{outShown.length} trường ngoài phạm vi áp dụng của chương trình đào tạo (không gán được)</summary>
        <div className="reggrid">{outShown.map(s => <label className="roomrow off" key={s.id}><span>{s.name}{s.parent && <><br /><small className="sub">{s.parent}</small></>}</span>
          <input type="checkbox" disabled /></label>)}</div></details>}
    </section>
  </ElView>
}

// ===== Trường: đợt được giao, chọn nhà giáo, Chốt danh sách (là ghi danh) =====
type Assigned = POrg & { training_plans: TPlan | null }
export function SchoolTrainingAssigned({ orgId }: { orgId: string }) {
  const [rows, setRows] = useState<Assigned[] | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [enr, setEnr] = useState<{ plan_id: string; teacher_id: string; teachers: { org_id: string } | null }[]>([])
  const [pend, setPend] = useState<{ plan_id: string; org_id: string }[]>([])
  const [open, setOpen] = useState<string | null>(() => { const t = takePlanOpen(); return t ? t.plan + ':' + t.org : null })   // 227: mở thẳng đợt từ Phân phối chương trình
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [rk, setRk] = useState(0)
  // Quản trị hệ thống: kế hoạch giao cho tất cả trường trong một danh sách; mở một dòng để chọn GV, chốt thay trường
  const all = useAllMode(), orgName = useOrgName()
  const provOf = useProvinceOf()
  // Bộ lọc chọn nhiều: năm học, tỉnh, trường, chương trình đào tạo (rỗng = tất cả)
  const [fYear, setFYear] = useState<string[]>([])
  const [fProv, setFProv] = useState<string[]>([])
  const [fOrg, setFOrg] = useState<string[]>([])
  const [fProg, setFProg] = useState<string[]>([])
  const key = (r: { plan_id: string; org_id: string }) => r.plan_id + ':' + r.org_id
  useEffect(() => {
    (async () => {
      const base = supabase.from('training_plan_orgs').select(`plan_id, org_id, quota, status, note, submitted_at, decided_at, record_mode, headcount, training_plans(${SEL})`)
      const a = await (all ? base : base.eq('org_id', orgId))
      if (a.error) { setMsg([errText(a.error.message), true]); setRows([]); return }
      const r = ((a.data ?? []) as unknown as Assigned[]).filter(x => x.training_plans)
      const ids = [...new Set(r.map(x => x.plan_id))]
      const enrQ = supabase.from('training_enrollments').select('plan_id, teacher_id, teachers!inner(org_id)').in('plan_id', ids)
      const regQ = supabase.from('training_registrations').select('plan_id, org_id').in('plan_id', ids).eq('status', 'pending')
      const [i, e, g] = ids.length ? await Promise.all([
        supabase.from('training_plan_items').select('plan_id, program_id, seq, quota, trainer, trainer_ids, assistant, assistant_ids, note, units, training_programs(code, title, ct_code)').in('plan_id', ids),
        all ? enrQ : enrQ.eq('teachers.org_id', orgId),
        all ? regQ : regQ.eq('org_id', orgId),
      ]) : [{ data: [] }, { data: [] }, { data: [] }]
      setRows(r.sort((x, y) => (y.training_plans!.year_name ?? '').localeCompare(x.training_plans!.year_name ?? '') || (x.training_plans!.plan_code ?? '').localeCompare(y.training_plans!.plan_code ?? '')))
      setItems((i.data as unknown as Item[]) ?? []); setEnr((e.data as unknown as typeof enr) ?? []); setPend((g.data as typeof pend) ?? [])
    })()
  }, [rk, orgId])
  const [fs, setFs] = useState<'' | 'todo' | 'sent'>('')
  const cur = open ? rows?.find(r => key(r) === open) : undefined
  if (cur) return <SchoolPlanTeachers row={cur} orgId={cur.org_id} items={items.filter(i => i.plan_id === cur.plan_id)} onBack={() => { setOpen(null); setRk(k => k + 1) }}
    onMsg={m => { setMsg(m); setOpen(null); setRk(k => k + 1) }} />
  const n = (s: OrgSt) => (rows ?? []).filter(r => r.status === s && fitBase(r)).length
  const uniq = (xs: [string, string][]) => [...new Map(xs).entries()].sort((a, b) => a[1].localeCompare(b[1], 'vi'))
  const yearOpts = uniq((rows ?? []).map(r => r.training_plans!.year_name).filter(Boolean).map(y => [y!, y!] as [string, string])).reverse()
  const provOpts = uniq((rows ?? []).map(r => provOf(r.org_id)).filter(Boolean).map(o => [o!.id, o!.name] as [string, string]))
  const orgOpts = uniq((rows ?? []).filter(r => !fProv.length || fProv.includes(provOf(r.org_id)?.id ?? '')).map(r => [r.org_id, orgName(r.org_id)] as [string, string]))
  const progOpts = uniq(items.map(i => [i.program_id, i.training_programs?.title ?? '—'] as [string, string]))
  const fitBase = (r: Assigned) => (!fYear.length || fYear.includes(r.training_plans!.year_name ?? '')) && (!fProv.length || fProv.includes(provOf(r.org_id)?.id ?? ''))
    && (!fOrg.length || fOrg.includes(r.org_id)) && (!fProg.length || items.some(i => i.plan_id === r.plan_id && fProg.includes(i.program_id)))
  const fit = (r: Assigned) => fitBase(r) && (!fs || (fs === 'todo' ? r.status === 'assigned' || r.status === 'returned' : r.status === 'submitted' || r.status === 'approved'))
  const ms = { width: 168, flex: '0 0 168px' }
  return <>
    <StatCards active={fs || null} onPick={k => setFs((k ?? '') as typeof fs)} items={[
      { icon: 'layers', value: rows ? (rows ?? []).filter(fitBase).length : '…', label: 'Đợt được giao' },
      { k: 'todo', icon: 'edit', tone: n('assigned') + n('returned') ? 'warn' : 'good', value: n('assigned') + n('returned'), label: 'Chưa chốt danh sách', sub: `${n('returned')} bị trả lại` },
      { k: 'sent', icon: 'checkCircle', tone: 'good', value: n('approved'), label: 'Đã chốt danh sách' },
    ]} />
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    {!rows ? <p className="sub">Đang tải…</p> : <DataTable<Assigned> id="school-training-assigned" fit noun="đợt" rows={rows.filter(fit)} rowKey={key}
      onRow={r => { setMsg(null); setOpen(key(r)) }}
      empty={!rows.length ? 'Chưa có đợt đào tạo nào được giao cho trường.' : 'Không có đợt nào khớp bộ lọc.'}
      left={<>
        <MultiSelect value={fYear} onChange={setFYear} options={yearOpts} placeholder="Năm học" ariaLabel="Năm học" style={ms} compact />
        {all && <MultiSelect value={fProv} onChange={v => { setFProv(v); setFOrg([]) }} options={provOpts} placeholder="Tỉnh" ariaLabel="Tỉnh" style={ms} compact />}
        {all && <MultiSelect value={fOrg} onChange={setFOrg} options={orgOpts} placeholder="Trường" ariaLabel="Trường" style={ms} compact />}
        <MultiSelect value={fProg} onChange={setFProg} options={progOpts} placeholder="Chương trình" ariaLabel="Chương trình đào tạo" style={ms} compact />
        {(fYear.length + fProv.length + fOrg.length + fProg.length > 0) && <button type="button" className="fclear" onClick={() => { setFYear([]); setFProv([]); setFOrg([]); setFProg([]) }}>Bỏ lọc</button>}</>}
      cols={[
        { key: 'n', label: 'Đợt đào tạo', fixed: true, text: r => `${r.training_plans!.name} ${r.training_plans!.plan_code ?? ''}`,
          cell: r => { const p = r.training_plans!; return <b title={[p.plan_code, span(p), p.provider].filter(Boolean).join(' · ')}>{p.name}</b> } },
        ...(all ? [{ key: 'o', label: 'Trường', text: (r: Assigned) => orgName(r.org_id), cell: (r: Assigned) => orgName(r.org_id) }] : []),
        { key: 'y', label: 'Năm học · đợt', text: r => [r.training_plans!.year_name, r.training_plans!.term && TERM[r.training_plans!.term]].filter(Boolean).join(' · '),
          cell: r => [r.training_plans!.year_name, r.training_plans!.term && TERM[r.training_plans!.term]].filter(Boolean).join(' · ') || '—' },
        { key: 't', label: 'Thời gian', text: r => span(r.training_plans!), cell: r => span(r.training_plans!) || '—' },
        { key: 'g', label: 'Chương trình', text: r => items.filter(i => i.plan_id === r.plan_id).map(i => i.training_programs?.title).join('; '),
          cell: r => { const t = items.filter(i => i.plan_id === r.plan_id).sort((a, b) => a.seq - b.seq).map(i => i.training_programs?.title ?? '—'); return <span title={t.join('\n')}>{t[0] ?? '—'}{t.length > 1 ? ` +${t.length - 1}` : ''}</span> } },
        { key: 'c', label: 'Nhà giáo / chỉ tiêu', text: r => String(modeOf(r, r.training_plans!.record_mode) === 'count' ? r.headcount ?? 0 : enr.filter(e => e.plan_id === r.plan_id && e.teachers?.org_id === r.org_id).length), cell: r => {
          const p = r.training_plans!, c = enr.filter(e => e.plan_id === r.plan_id && e.teachers?.org_id === r.org_id).length, pd = pend.filter(x => x.plan_id === r.plan_id && x.org_id === r.org_id).length
          const n2 = modeOf(r, p.record_mode) === 'count' ? r.headcount ?? 0 : c
          return <span className="nowrap" title={p.self_register && !pd ? `Mở tự đăng ký${p.register_until ? ` đến ${day(p.register_until)}` : ''}` : undefined}>{n2}{r.quota != null && ` / ${r.quota}`} GV{pd > 0 && <> <Chip tone="warn">{pd} chờ duyệt</Chip></>}</span> } },
        { key: 's', label: 'Trạng thái', text: r => ORG_ST[r.status][0], cell: r => <span title={r.status === 'returned' && r.note ? `Lý do: ${r.note}` : undefined}><Chip tone={ORG_ST[r.status][1]}>{ORG_ST[r.status][0]}</Chip></span> },
      ]} />}
  </>
}

// Mở thẳng danh sách GV của một trường trong một kế hoạch (từ màn Giám sát)
export function SchoolPlanWork({ planId, orgId, onBack }: { planId: string; orgId: string; onBack: (m?: [string, boolean]) => void }) {
  const [row, setRow] = useState<Assigned | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [err, setErr] = useState('')
  useEffect(() => {
    (async () => {
      const [a, i] = await Promise.all([
        supabase.from('training_plan_orgs').select(`plan_id, org_id, quota, status, note, submitted_at, decided_at, invited_at, record_mode, headcount, training_plans(${SEL})`).eq('plan_id', planId).eq('org_id', orgId).maybeSingle(),
        supabase.from('training_plan_items').select('plan_id, program_id, seq, quota, trainer, trainer_ids, assistant, assistant_ids, note, units, training_programs(code, title, ct_code)').eq('plan_id', planId),
      ])
      if (a.error || !a.data || !(a.data as unknown as Assigned).training_plans) return setErr(a.error ? errText(a.error.message) : 'Không tìm thấy đợt được giao cho trường này.')
      setRow(a.data as unknown as Assigned); setItems((i.data as unknown as Item[]) ?? [])
    })()
  }, [planId, orgId])
  if (err) return <><DetailHead back="Giám sát" onBack={() => onBack()} /><p className="msg">{err}</p></>
  if (!row) return <p className="sub">Đang tải…</p>
  return <SchoolPlanTeachers row={row} orgId={orgId} items={items} backLabel="Giám sát" onBack={() => onBack()} onMsg={m => onBack(m)} />
}

function SchoolPlanTeachers({ row, orgId, items, onBack, onMsg, backLabel = 'Đợt được giao' }: { row: Assigned; orgId: string; items: Item[]; onBack: () => void; onMsg: (m: [string, boolean]) => void; backLabel?: string }) {
  const p = row.training_plans!
  const progs = usePrograms()
  const [teachers, setTeachers] = useState<{ id: string; full_name: string; subject: string | null }[] | null>(null)
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [self, setSelf] = useState<Map<string, Pick<Enr, 'units' | 'exempt_units'>>>(new Map())
  const [regs, setRegs] = useState<Reg[]>([])
  const [q, setQ] = useState('')
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [busy, setBusy] = useState(false)
  // Cách ghi nhận của trường (210–211): danh sách hoặc số lượng; số lượng thì chỉ nhập số giáo viên rồi chốt
  const [mode, setMode] = useState<RecMode>(modeOf(row, p.record_mode))
  const [hc, setHc] = useState<number | null>(row.headcount ?? null)
  async function changeMode(m: RecMode) {
    const { error } = await supabase.rpc('training_plan_org_update', { p_plan: row.plan_id, p_org: orgId, p_mode: m })
    if (error) return errText(error.message)
    setMode(m); setMsg([m === 'count' ? 'Đã chuyển sang ghi theo số lượng: nhập số giáo viên rồi chốt.' : 'Đã chuyển sang ghi theo danh sách: chọn giáo viên rồi Chốt danh sách.', false])
  }
  async function saveHc(v: number) {
    setMsg(null)
    const { error } = await supabase.rpc('training_plan_org_update', { p_plan: row.plan_id, p_org: orgId, p_headcount: v })
    if (error) return setMsg([errText(error.message), true])
    setHc(v); setMsg([`Đã ghi ${v} giáo viên tham gia.`, false])
  }
  // GV đang thiếu năng lực mà kế hoạch bồi dưỡng (từ đánh giá năng lực, 088)
  const [hint, setHint] = useState<Map<string, string[]>>(new Map())
  useEffect(() => {
    supabase.rpc('training_plan_gap_hint', { p_plan: row.plan_id }).then(({ data }) =>
      setHint(new Map(((data ?? []) as { teacher_id: string; competencies: string[] }[]).map(h => [h.teacher_id, h.competencies]))))
  }, [row.plan_id])
  async function load() {
    const [t, e, r] = await Promise.all([
      supabase.from('teachers').select('id, full_name, subject').eq('org_id', orgId).order('full_name'),
      supabase.from('training_enrollments').select('teacher_id, source, units, exempt_units, teachers!inner(org_id)').eq('plan_id', row.plan_id).eq('teachers.org_id', orgId),
      supabase.from('training_registrations').select(RSEL).eq('plan_id', row.plan_id).eq('org_id', orgId),
    ])
    setTeachers((t.data as { id: string; full_name: string; subject: string | null }[]) ?? [])
    const es = (e.data ?? []) as unknown as Enr[]
    setChosen(new Set(es.map(x => x.teacher_id)))
    setSelf(new Map(es.filter(x => x.source === 'self' || x.units || x.exempt_units?.length).map(x => [x.teacher_id, x])))
    setRegs((r.data as unknown as Reg[]) ?? [])
  }
  useEffect(() => { load() }, [row.plan_id])
  // 22/12: đánh dấu giáo viên đang dạy STEM (theo phân công) và trạng thái đạt chuẩn; STEM chưa đạt chuẩn lên đầu
  const ready = useTeacherReady(orgId, p.year_name || currentYear())
  const stem = useMemo(() => new Map(byTeacher(ready ?? []).map(t => [t.id, t.state])), [ready])
  // 22/12: đợt đã có buổi diễn ra thì báo: giáo viên thêm bây giờ có tên ở các buổi đó (buổi đã chốt ghi Vắng)
  const [past, setPast] = useState(0)
  useEffect(() => { supabase.from('training_sessions').select('id', { count: 'exact', head: true }).eq('plan_id', row.plan_id).lt('starts_at', new Date().toISOString())
    .then(({ count }) => setPast(count ?? 0)) }, [row.plan_id])
  const edit = row.status === 'assigned' || row.status === 'returned'
  const over = row.quota != null && chosen.size > row.quota
  async function toggle(id: string, on: boolean) {
    setMsg(null)
    if (on) { const c = await enrollCheck(row.plan_id, [id]); if (c.err) return setMsg([c.err, true]); if (!c.ok) return }
    const { error } = on ? await supabase.from('training_enrollments').insert({ org_id: orgId, plan_id: row.plan_id, teacher_id: id })
      : await supabase.from('training_enrollments').delete().eq('plan_id', row.plan_id).eq('teacher_id', id)
    if (error) setMsg([errText(error.message), true])
    load()
  }
  const hinted = (teachers ?? []).filter(t => hint.has(t.id) && !chosen.has(t.id))
  async function pickHinted() {
    const room = row.quota != null ? Math.max(0, row.quota - chosen.size) : hinted.length
    const add = hinted.slice(0, room)
    if (!add.length) return setMsg(['Đã đủ chỉ tiêu, không thêm được nhà giáo.', true])
    const c = await enrollCheck(row.plan_id, add.map(t => t.id)); if (c.err) return setMsg([c.err, true]); if (!c.ok) return
    setBusy(true); setMsg(null)
    const { error } = await supabase.from('training_enrollments').insert(add.map(t => ({ org_id: orgId, plan_id: row.plan_id, teacher_id: t.id })))
    setBusy(false)
    setMsg(error ? [errText(error.message), true] : [`Đã thêm ${add.length} nhà giáo được gợi ý${add.length < hinted.length ? ` (còn ${hinted.length - add.length} người vượt chỉ tiêu)` : ''}.`, false])
    load()
  }
  async function submit() {
    setBusy(true)
    const { error } = await supabase.rpc('training_plan_submit', { p_plan: row.plan_id, p_org: orgId })
    setBusy(false)
    if (error) return setMsg([errText(error.message), true])
    onMsg([mode === 'count' ? `Đã chốt ${hc} giáo viên tham gia.` : `Đã chốt danh sách, ${chosen.size} nhà giáo được ghi danh.`, false])
  }
  const rank = (id: string) => { const st = stem.get(id); return st == null ? 2 : needTrain(st) ? 0 : 1 }
  const shown = (teachers ?? []).filter(t => !q || `${t.full_name} ${t.subject ?? ''}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => rank(a.id) - rank(b.id))
  // Tên nội dung để hiện đăng ký của GV
  const planUnits = [...items].sort((a, b) => a.seq - b.seq).flatMap(i => { const g = progs.find(x => x.id === i.program_id)
    return g ? g.subjects.flatMap(sj => sj.contents).filter(c => !i.units || i.units.includes(c.id)) : [] })
  const unitTitle = (id: string) => planUnits.find(u => u.id === id)?.title ?? '…'
  async function review(r: Reg, ok: boolean) {
    const reason = ok ? null : prompt(`Lý do không duyệt ${r.teachers?.full_name ?? 'nhà giáo'} (nhà giáo sẽ nhận được thông báo):`)
    if (!ok && !reason?.trim()) return
    setMsg(null)
    if (ok) { const c = await enrollCheck(r.plan_id, [r.teacher_id]); if (c.err) return setMsg([c.err, true]); if (!c.ok) return }
    const { error } = await supabase.rpc('training_registration_review', { p_plan: r.plan_id, p_teacher: r.teacher_id, p_accept: ok, p_reason: reason })
    setMsg(error ? [errText(error.message), true] : [ok ? `Đã nhận ${r.teachers?.full_name}. Nhà giáo đã có tên trong danh sách.` : 'Đã từ chối và báo cho nhà giáo.', false])
    load()
  }
  const pendN = regs.filter(r => r.status === 'pending').length
  const isCount = mode === 'count'
  const hcOver = isCount && row.quota != null && (hc ?? 0) > row.quota
  return <ElView back={backLabel} onBack={onBack} title={p.name}
    sub={<>{p.plan_code} · <Chip tone={ORG_ST[row.status][1]}>{ORG_ST[row.status][0]}</Chip> · {isCount ? `${hc ?? 0}${row.quota != null ? ` / ${row.quota}` : ''} giáo viên (số lượng)` : <>{chosen.size}{row.quota != null && ` / ${row.quota}`} nhà giáo</>}</>}
    actions={edit && (isCount
      ? <button type="button" className="primary" disabled={busy || !hc || hcOver} onClick={submit}>Chốt số lượng</button>
      : <button type="button" className="primary" disabled={busy || !chosen.size || over || pendN > 0} title={pendN ? 'Xử lý hết đăng ký của nhà giáo trước' : undefined} onClick={submit}>Chốt danh sách</button>)}>
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    {row.status === 'returned' && row.note && <p className="warnline">Bị trả lại: {row.note}</p>}
    {!isCount && over && <p className="warnline">Đã chọn {chosen.size} nhà giáo, vượt chỉ tiêu {row.quota}.</p>}
    {hcOver && <p className="warnline">Số giáo viên {hc} vượt chỉ tiêu {row.quota}.</p>}
    {edit && !isCount && past > 0 && <p className="warnline">Đợt đã có {past} buổi diễn ra: nhà giáo thêm bây giờ vẫn có tên ở các buổi đó (buổi đã chốt điểm danh ghi Vắng).</p>}
    {edit && pendN > 0 && <p className="warnline">Còn {pendN} đăng ký của nhà giáo chờ duyệt: duyệt hoặc không duyệt trước khi chốt danh sách.</p>}
    <section className="panel" style={{ display: 'grid', gap: 12 }}>
      <h3 style={{ margin: 0 }}>Thông tin đợt</h3>
      <dl className="tpkv">
        <dt>Năm học · đợt</dt><dd>{[p.year_name, p.term && TERM[p.term]].filter(Boolean).join(' · ') || '—'}</dd>
        <dt>Thời gian</dt><dd>{span(p) || '—'}</dd>
        <dt>Hình thức</dt><dd>{MODE[p.mode] ?? p.mode}{p.provider ? ` · ${p.provider}` : ''}</dd>
        {p.self_register && <><dt>Tự đăng ký</dt><dd>Nhà giáo tự đăng ký ở mục Đăng ký đào tạo{p.register_until ? `, hạn ${day(p.register_until)}` : ''} · {p.register_approval !== false ? 'cần duyệt' : 'không cần duyệt (đăng ký là có tên)'}</dd></>}
        <dt>Chương trình</dt><dd>{items.length ? <ol style={{ margin: 0, paddingLeft: 18 }}>{[...items].sort((a, b) => a.seq - b.seq).map(i => <li key={i.program_id}>{i.training_programs?.title}{i.trainer && <small className="sub"> · GV: {i.trainer}</small>}{i.assistant && <small className="sub"> · Trợ giảng: {i.assistant}</small>}
          <UnitPick prog={progs.find(x => x.id === i.program_id)} value={i.units ?? null} edit={false} onSave={async () => false} /></li>)}</ol> : '—'}</dd>
        {p.note && <><dt>Ghi chú</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{p.note}</dd></>}
      </dl>
    </section>
    {edit && p.self_register && p.pub_status === 'published' && (!p.register_until || p.register_until >= today()) && <section className="panel" style={{ display: 'grid', gap: 10 }}>
      <h3 style={{ margin: 0 }}>Mời nhà giáo của trường đăng ký</h3>
      <InviteBar p={p} orgs={[row]} org={orgId} onDone={() => load()} />
    </section>}
    {isCount && <section className="panel ptmode">
      <h3 style={{ margin: 0 }}>Cách ghi nhận giáo viên</h3>
      {/* 239 (chốt 19/12): chỉ còn ghi theo danh sách; bản đang ghi số lượng đổi về danh sách được */}
      {edit && isCount ? <StatusSwitch now={isCount ? 'Số lượng' : 'Danh sách'} onError={m => setMsg([m, true])} steps={[{ label: isCount ? 'Đổi sang Danh sách' : 'Đổi sang Số lượng', run: () => changeMode(isCount ? 'list' : 'count'),
        confirm: isCount ? 'Đổi sang ghi theo danh sách? Trường chọn từng giáo viên rồi Chốt danh sách.' : 'Đổi sang ghi theo số lượng? Chỉ nhập số giáo viên tham gia, không cần danh sách; kết quả ghi theo mô-đun. Giáo viên đã chọn vẫn giữ nhưng không dùng.' }]} />
        : <span>{isCount ? 'Số lượng' : 'Danh sách'}</span>}
      {isCount && <label className="ptcount"><span>Số giáo viên tham gia</span>
        {edit ? <input type="number" min={1} defaultValue={hc ?? ''} key={'hc' + hc} aria-label="Số giáo viên tham gia" className="ptnum"
          onBlur={e => { const v = e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))); if (v != null && v !== hc) saveHc(v) }} />
          : <b>{hc ?? '—'}</b>}</label>}
    </section>}
    {!isCount && <SchoolRegs regs={regs} unitTitle={unitTitle} total={planUnits.length} edit={edit} onReview={review} />}
    {!isCount && <section className="panel" style={{ display: 'grid', gap: 12 }}>
      <div className="bar" style={{ margin: 0 }}><h3 style={{ margin: 0 }}>Nhà giáo tham gia</h3>
        <div className="tools"><input placeholder="Tìm nhà giáo, môn…" value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm nhà giáo" />
          <small className="sub">Đã chọn {chosen.size}{row.quota != null && ` / ${row.quota}`}</small>
          {edit && hinted.length > 0 && <button type="button" disabled={busy} onClick={pickHinted}>Chọn {hinted.length} GV được gợi ý</button>}</div></div>
      {hint.size > 0 && <p className="sub" style={{ margin: 0 }}>Gợi ý dựa trên đánh giá năng lực: nhà giáo có nhãn <span className="gaptag">thiếu …</span> đang dưới mức Đạt ở năng lực mà đợt này đào tạo.</p>}
      {!teachers ? <p className="sub">Đang tải…</p> : <div className="reggrid">
        {shown.map(t => <label className="roomrow" key={t.id}><span>{t.full_name}{t.subject && <small className="sub"> · {t.subject}</small>}
          {stem.has(t.id) && <Chip tone={stem.get(t.id) === 'ok' ? 'good' : needTrain(stem.get(t.id)!) ? 'warn' : ''}>Dạy STEM · {READY[stem.get(t.id)!][0]}</Chip>}
          {hint.has(t.id) && <span className="gaptag" title={hint.get(t.id)!.join(', ')}>thiếu {hint.get(t.id)!.join(', ')}</span>}
          {self.has(t.id) && chosen.has(t.id) && <small className="sub" style={{ display: 'block' }}>Tự đăng ký · {self.get(t.id)!.units ? `học ${self.get(t.id)!.units!.filter(u => !self.get(t.id)!.exempt_units?.includes(u)).length}/${planUnits.length} nội dung`
            : `học ${planUnits.length - (self.get(t.id)!.exempt_units?.length ?? 0)}/${planUnits.length} nội dung`}{self.get(t.id)!.exempt_units?.length ? `, miễn ${self.get(t.id)!.exempt_units!.length}` : ''}</small>}</span>
          <input type="checkbox" disabled={!edit} checked={chosen.has(t.id)} onChange={e => toggle(t.id, e.target.checked)} aria-label={`Chọn ${t.full_name}`} /></label>)}
        {!shown.length && <small className="sub">{teachers.length ? 'Không có nhà giáo nào khớp.' : 'Trường chưa có nhà giáo.'}</small>}
      </div>}
    </section>}
    {!isCount && chosen.size > 0 && <PlanProgress planId={row.plan_id} manage={false} />}
  </ElView>
}
