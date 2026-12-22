// PH2 · G3 (chốt 15/12/2026): tab "Gói đào tạo" như Gói STEM PH1 (programPackages.tsx).
// • Hàng tab trạng thái (Tất cả · Đang dùng · Đang tạo · Ngừng dùng), thẻ gói PkgCard (đầu màu / ảnh nền, dòng ✓ theo mô-đun, "Điểm riêng của gói").
// • Bấm thẻ: chi tiết mở ngay dưới hàng thẻ (hàng thẻ thu gọn). Chi tiết: "Học xong gói này", thông tin gói, bảng nhóm Mô-đun › Bài học (mở / thu gọn).
// • Phiên bản gói chỉ khi đổi cấu trúc (thêm / bỏ / đổi thứ tự mô-đun): sửa cấu trúc gói đang dùng tạo bản đang soạn (training_program_new_version)
//   → dải "Thay đổi chưa ban hành" → Ban hành vn+1 / Huỷ thay đổi. Sửa thông tin gói chỉ Lưu (cho cả họ phiên bản, 220).
// • Chưa chọn gói: bảng So sánh gói (dòng = mô-đun, cột = gói của tab đang chọn).
// PH2 · G4 mục 4: cổng Trường và Sở dùng cùng màn ở chế độ chỉ xem (`view`): chỉ gói Đang dùng, không hàng tab, không nút, không số phiên bản;
//   bài chưa ban hành lần nào: tên mờ + "KDI đang soạn", không mở được. Sở: số trường chỉ tính trường thuộc Sở (RLS).
import { askTrainOrder } from '../approvals/PackageOrders'
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { DataTable, type Col, type TreeOut } from '../../components/DataTable'
import { GroupTree, useGroupSel, type TreeNode } from '../../components/GroupTree'
import { HeadAction } from '../../components/PageFrame'
import { ElView, HeadSave } from '../../components/ElView'
import { ActionBar, type Act } from '../../components/ActionBar'
import { MoreMenu } from '../../components/MoreMenu'
import { MultiSelect } from '../../components/MultiSelect'
import { BgPicker } from '../../components/TechCover'
import { InfoTip } from '../../components/InfoTip'
import { PkgCard } from '../programPackages'
import { RowMenu, type RowAction } from '../../components/ProTools'
import { usePackageSchoolRows } from '../ph1/status'
import { currentYear } from '../../lib/schoolPackages'
import { trackName, useStemTracks } from '../../lib/stemTracks'
import { useEduLevels } from '../../lib/eduLevels'
import { CompetencyCodes } from './Modules'
import { LessonPage, lessonState, type KUnit } from './Kho'
import { ProgramDetail } from './Programs'
import type { ProgramPackage } from '../../lib/programFrame'
import { loadOutline } from '../../lib/trainingOutline'
import { loadSchoolTraining, type SchoolTraining } from './TruongApDung'

type St = 'draft' | 'pending' | 'approved' | 'rejected' | 'published' | 'superseded' | 'archived'
type Pkg = { id: string; family_id: string; code: string | null; title: string; description: string | null; status: St; version_no: number; published_at: string | null
  levels: string[] | null; ct_codes: string[] | null; mode: 'online' | 'offline' | 'hybrid'; audience: string | null; outcomes: string | null; entry_conditions: string | null
  pass_attendance: number; pass_score: number | null; need_product: boolean
  color: string | null; bg_url: string | null; card_tagline: string | null; card_highlights: string[] | null; card_footer: string | null }
/** open: false = gói đơn vị chưa có (222), chỉ xem tên bài */
type U = KUnit & { program_id: string; source_id: string | null; open?: boolean }
type Lib = { id: string; les_version: number; les_dirty: boolean }
type Fam = { fam: string; head: Pkg; pub?: Pkg; draft?: Pkg; state: 'on' | 'draft' | 'off'; vers: Pkg[] }

const SEL = 'id, family_id, code, title, description, status, version_no, published_at, levels, ct_codes, mode, audience, outcomes, entry_conditions, pass_attendance, pass_score, need_product, color, bg_url, card_tagline, card_highlights, card_footer'
const USEL = 'id, program_id, parent_id, kind, seq, title, hours, mode, has_test, note, detail, mod_code, objective, competency_codes, min_req, equipment_type_ids, topic_ids, les_status, les_version, les_published_at, les_dirty, source_id'
const COLORS = ['#13428a', '#0f766e', '#9333ea', '#ea580c', '#e11d48', '#0891b2']
const MODE: Record<string, string> = { online: 'Trực tuyến', offline: 'Trực tiếp', hybrid: 'Trực tiếp + trực tuyến' }
const ST_LABEL = { on: 'Đang dùng', draft: 'Đang tạo', off: 'Ngừng dùng' } as const
const DRAFTY: St[] = ['draft', 'pending', 'approved', 'rejected']
const num = (n: number) => String(Math.round((Number(n) || 0) * 10) / 10).replace('.', ',')
const lines = (s: string | null | undefined) => (s ?? '').split('\n').map(x => x.replace(/^[-•✓\s]+/, '').trim()).filter(Boolean)
const errText = (m: string) => /42501|permission|quyền/i.test(m) ? 'Bạn không có quyền thao tác này.' : m
const day = (s: string | null) => s ? new Date(s).toLocaleDateString('vi-VN') : '—'

type Tab = 'all' | 'on' | 'draft' | 'off'
const TAB_KEY = 'ph2-goi-tab'

export function TrainingPkgPage({ view, go, noMore }: { view?: 'school' | 'dept'; go?: (page: string) => void; noMore?: boolean } = {}) {
  const ro = !!view   // Trường / Sở chỉ xem. Không dựa vào training_program_can_create: cán bộ quản lý của trường, Sở cũng có quyền đó (131)
  const [rk, setRk] = useState(0)
  const reload = () => setRk(k => k + 1)
  // Gói đang dùng (222): trường = gói của mình (họ gói → bản đang giữ); Sở = các trường của Sở dùng từng gói. null = đang tải
  const [using, setUsing] = useState<SchoolTraining[] | null>(null)
  useEffect(() => { if (ro) loadSchoolTraining().then(r => { setUsing(r.rows.filter(x => x.state === 'live')); if (r.error) setMsg([r.error, true]) }) }, [ro, rk])
  const held = useMemo(() => new Map(view === 'school' ? (using ?? []).map(x => [x.family_id, x.program_id]) : []), [using, view])
  const usedBy = (f: string) => new Set((using ?? []).filter(x => x.family_id === f).map(x => x.org_id)).size
  const [list, setList] = useState<Pkg[] | null>(null)
  const [units, setUnits] = useState<U[]>([])
  const [lib, setLib] = useState<Map<string, Lib>>(new Map())
  const [trained, setTrained] = useState<Map<string, Set<string>>>(new Map())
  const [admin, setAdmin] = useState(false)
  const [tab, setTabS] = useState<Tab>(() => { try { return (localStorage.getItem(TAB_KEY) as Tab) || 'on' } catch { return 'on' } })
  const setTab = (t: Tab) => { setTabS(t); try { localStorage.setItem(TAB_KEY, t) } catch { /* trong phiên */ } }
  const [cur, setCur] = useState<string | null>(null)       // family đang xem
  const [cmpOn, setCmpOn] = useState(false)   // So sánh gói (như gói STEM): bật / tắt, so các gói của tab đang chọn
  const [editF, setEditF] = useState<string | null>(null)   // family đang ở chế độ sửa (từ ⋮ › Sửa)
  const [hist, setHist] = useState<string | null>(null)     // 22/12: family đang mở Lịch sử phiên bản (từ ⋮ của thẻ, như gói STEM)
  // Hiện đủ / thu gọn thẻ khi đang xem một gói (nhớ theo máy, dùng chung với gói STEM)
  const [fullCards, setFullCardsS] = useState(() => { try { return localStorage.getItem('pkg-full-cards') === '1' } catch { return false } })
  const setFullCards = (v: boolean) => { setFullCardsS(v); try { localStorage.setItem('pkg-full-cards', v ? '1' : '0') } catch { /* trong phiên */ } }
  const [form, setForm] = useState<Fam | 'new' | null>(null)
  const [codes, setCodes] = useState(false)
  const [lesson, setLesson] = useState<U | null>(null)
  const [prog, setProg] = useState<string | null>(null)   // trang chương trình đầy đủ (đề cuối khoá, khung đánh giá, chứng nhận)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const stemRows = usePackageSchoolRows(currentYear())
  // Mẫu số: trường đang dùng gói STEM và trường đã có đợt (trường chưa có gói vẫn vào đợt được), nên tỉ lệ không vượt 100%
  const totSchools = new Set([...stemRows.filter(x => x.package_id).map(x => x.org_id), ...[...trained.values()].flatMap(s => [...s])]).size
  useEffect(() => { if (!ro) supabase.rpc('training_program_can_create').then(({ data }) => setAdmin(!!data)) }, [ro])
  useEffect(() => {
    let off = false
    ;(async () => {
      const { data, error } = await supabase.from('training_programs').select(SEL).eq('is_package', true).eq('is_library', false).order('version_no')
      if (off) return
      if (error) { setMsg([error.message, true]); setList([]); return }
      const ps = (data as unknown as Pkg[]) ?? []
      setList(ps)
      if (!ps.length) { setUnits([]); return }
      const [u, it] = await Promise.all([
        // Trường / Sở: dàn bài không có nội dung (222); nội dung bài tải khi mở bài
        ro ? loadOutline(ps.map(p => p.id)) : supabase.from('training_program_units').select(USEL).in('program_id', ps.map(p => p.id)).order('seq'),
        ro ? Promise.resolve({ data: [] }) : supabase.from('training_plan_items').select('program_id, training_plans(training_plan_orgs(org_id))').in('program_id', ps.map(p => p.id)),
      ])
      const us = (u.data as unknown as U[]) ?? []
      const src = [...new Set(us.filter(x => x.kind === 'content' && x.source_id).map(x => x.source_id!))]
      const { data: l } = src.length && !ro ? await supabase.from('training_program_units').select('id, les_version, les_dirty').in('id', src) : { data: [] }
      if (off) return
      setUnits(us); setLib(new Map(((l ?? []) as Lib[]).map(x => [x.id, x])))
      const fam = new Map(ps.map(p => [p.id, p.family_id]))
      const m = new Map<string, Set<string>>()
      ;((it.data ?? []) as unknown as { program_id: string; training_plans: { training_plan_orgs: { org_id: string }[] } | null }[]).forEach(r => {
        const f = fam.get(r.program_id) ?? r.program_id, s = m.get(f) ?? new Set<string>()
        r.training_plans?.training_plan_orgs?.forEach(o => s.add(o.org_id)); m.set(f, s)
      })
      setTrained(m)
    })()
    return () => { off = true }
  }, [rk, ro])

  // Trường / Sở: tải nội dung bài khi mở
  async function openLesson(u: U) {
    if (!ro) return setLesson(u)
    const { data, error } = await supabase.from('training_program_units').select(USEL).eq('id', u.id).maybeSingle()
    if (error || !data) return setMsg([error?.message ?? 'Trường chưa có gói này nên chưa xem được nội dung.', true])
    setMsg(null); setLesson(data as unknown as U)
  }

  const fams = useMemo<Fam[]>(() => {
    const by = new Map<string, Pkg[]>()
    ;(list ?? []).forEach(p => by.set(p.family_id, [...(by.get(p.family_id) ?? []), p]))
    return [...by.entries()].map(([fam, vs]) => {
      vs.sort((a, b) => b.version_no - a.version_no)
      const pub = vs.find(v => v.status === 'published'), draft = vs.find(v => DRAFTY.includes(v.status))
      const state: Fam['state'] = pub ? 'on' : draft && !vs.some(v => v.published_at) ? 'draft' : 'off'
      return { fam, pub, draft, state, vers: vs, head: pub ?? draft ?? vs[0] }
    }).sort((a, b) => a.head.title.localeCompare(b.head.title, 'vi'))
  }, [list])
  const cnt = (t: Tab) => t === 'all' ? fams.length : fams.filter(f => f.state === t).length
  const tabOn: Tab = admin ? (cnt(tab) ? tab : 'all') : 'on'
  const mine = (f: Fam) => view === 'school' ? held.has(f.fam) : view === 'dept' && usedBy(f.fam) > 0
  // Trường / Sở: gói đang dùng lên đầu hàng; gói KDI đã ngừng bán vẫn hiện khi trường còn dùng (như gói STEM)
  const shown = fams.filter(f => tabOn === 'all' || f.state === tabOn || (ro && mine(f))).sort((a, b) => Number(mine(b)) - Number(mine(a)))
  // Bản đang xem của gói: trường xem đúng bản đang giữ; còn lại là bản đang dùng
  const verOf = (f: Fam): Pkg => f.vers.find(v => v.id === held.get(f.fam)) ?? f.pub ?? f.head
  const cmp = ro ? shown.filter(f => f.state === 'on') : shown   // Trường / Sở chỉ so sánh gói Đang dùng
  const color = (f: Fam) => f.head.color || COLORS[Math.max(0, fams.indexOf(f)) % COLORS.length]
  const mods = (p: Pkg | undefined) => p ? units.filter(u => u.program_id === p.id && u.kind === 'subject').sort((a, b) => a.seq - b.seq) : []
  const lessons = (p: Pkg | undefined) => p ? units.filter(u => u.program_id === p.id && u.kind === 'content') : []
  const modKey = (m: U) => m.source_id ?? m.title
  // Mô-đun có ở mọi gói đang hiện = phần chung; còn lại = điểm riêng của gói (như gói STEM)
  const common = useMemo(() => {
    if (shown.length < 2) return new Set<string>()
    const sets = shown.map(f => new Set(mods(verOf(f)).map(modKey)))
    return new Set([...sets[0]].filter(k => sets.every(s => s.has(k))))
  }, [shown, units]) // eslint-disable-line react-hooks/exhaustive-deps

  if (codes) return <CompetencyCodes onBack={() => setCodes(false)} />
  if (form) return <PkgForm f={form === 'new' ? null : form} topicIds={form === 'new' ? [] : [...new Set([form.draft, form.pub, form.head].flatMap(p => mods(p)).flatMap(m => m.topic_ids ?? []))]} defColor={form === 'new' ? COLORS[fams.length % COLORS.length] : color(form)}
    onBack={() => setForm(null)} onSaved={(fam, t) => { setForm(null); setMsg([t, false]); if (fam) { setCur(fam); setTab('all') } reload() }} />
  if (prog) return <ProgramDetail key={prog + ':' + rk} id={prog} admin={admin} back="Gói đào tạo" onBack={() => { setProg(null); reload() }}
    onOpen={id => { setProg(id); reload() }} onMsg={m => { setMsg(m); reload() }} />
  if (lesson) return <LessonPage l={lesson} mod={units.find(u => u.id === lesson.parent_id)} uses={[]} readOnly plain={ro} back="Gói đào tạo"
    onBack={() => setLesson(null)} onChanged={() => {}} onDeleted={() => {}} />

  const curF = fams.find(f => f.fam === cur && shown.includes(f))
  const toCard = (f: Fam): ProgramPackage => ({ id: f.fam, code: f.head.code ?? '', name: f.head.title, description: f.head.description ?? '', sort: 0,
    active: f.state === 'on', draft: f.state === 'draft', color: f.head.color, bg_url: f.head.bg_url, card_tagline: f.head.card_tagline ?? '',
    card_highlights: f.head.card_highlights ?? [], card_footer: f.head.card_footer ?? '' })
  const auto = (f: Fam) => {
    const p = verOf(f), ms = mods(p), ls = lessons(p), hours = ls.reduce((a, l) => a + (Number(l.hours) || 0), 0)
    const row = (m: U, c?: string) => { const n = ls.filter(l => l.parent_id === m.id); return <div key={m.id} className="pkgc-row">
      <span className="pkgtick" style={c ? { background: c, color: '#fff' } : { background: '#cfe3fb', color: '#2f6fd6' }} aria-hidden="true">✓</span>
      <div>{m.title}<small>{n.length} nội dung · {num(n.reduce((a, l) => a + (Number(l.hours) || 0), 0))} giờ</small></div></div> }
    const own = ms.filter(m => !common.has(modKey(m)))
    return <>
      <div className="pkgc-row"><span className="pkgtick" style={{ background: '#cfe3fb', color: '#2f6fd6' }} aria-hidden="true">✓</span><div>{ms.length} mô-đun · {ls.length} nội dung · {num(hours)} giờ · {MODE[p.mode] ?? ''}</div></div>
      {ms.filter(m => common.has(modKey(m))).map(m => row(m))}
      {own.length > 0 && <>{common.size > 0 && <div className="pkgc-sep"><span>Điểm riêng của gói</span></div>}{own.map(m => row(m, common.size ? color(f) : undefined))}</>}
    </>
  }
  const schoolsTxt = (f: Fam) => { const n = trained.get(f.fam)?.size ?? 0
    if (view === 'school') return undefined
    if (view === 'dept') { const k = usedBy(f.fam), tot = new Set([...stemRows.filter(x => x.package_id).map(x => x.org_id), ...(using ?? []).map(x => x.org_id)]).size
      return <><b>{k}<span className="pkgc-tot">/{tot}</span></b> trường của Sở đang dùng{tot ? <span className="pkgc-pct">{Math.round(100 * k / tot)}%</span> : null}</> }
    return f.state === 'draft' ? <span className="pkgc-draftnote">Chưa dùng cho trường</span>
      : <><b>{n}<span className="pkgc-tot">/{totSchools}</span></b> trường đã đào tạo{totSchools ? <span className="pkgc-pct">{Math.round(100 * n / totSchools)}%</span> : null}</> }

  // ⋮ của thẻ gói (như gói STEM): sửa thông tin, lịch sử phiên bản, đề cuối khoá / chứng nhận, ngừng / dùng lại, xoá gói đang tạo
  const setStatusOf = async (id: string, st: St, ok: string) => {
    const { error } = await supabase.rpc('training_program_set_status', { p_program: id, p_status: st })
    setMsg(error ? [errText(error.message), true] : [ok, false]); if (!error) reload()
  }
  const cardMenu = (f: Fam): RowAction[] => [
    // 22/12: một mục Sửa: mở chi tiết ở chế độ sửa (cấu trúc + nút Sửa thông tin gói)
    ...(f.state !== 'off' ? [{ label: 'Sửa gói', onClick: () => startEdit(f) }] : [{ label: 'Sửa gói', onClick: () => setForm(f) }]),
    ...(f.state === 'draft' && f.draft ? [{ label: 'Đưa vào dùng', onClick: () => { if (confirm(`Đưa "${f.head.title}" vào dùng (v1)?`)) setStatusOf(f.draft!.id, 'published', 'Đã đưa gói vào dùng (v1).') } }] : []),
    { label: 'Lịch sử phiên bản', onClick: () => { setCmpOn(false); setCur(f.fam); setHist(h => h === f.fam ? null : f.fam) } },
    { label: 'Đề cuối khoá, khung đánh giá, chứng nhận', onClick: () => setProg((f.draft ?? f.head).id) },
    ...(f.state === 'on' && f.pub ? [{ label: 'Ngừng dùng', danger: true, onClick: () => { if (confirm(`Ngừng dùng "${f.head.title}"? Đợt đã tạo vẫn giữ.`)) setStatusOf(f.pub!.id, 'archived', 'Đã ngừng dùng gói.') } }] : []),
    ...(f.state === 'off' ? [{ label: 'Dùng lại', onClick: () => setStatusOf(f.vers[0].id, 'published', 'Đã dùng lại gói.') }] : []),
    ...(f.state === 'draft' ? [{ label: 'Xoá', danger: true, onClick: () => { if (confirm(`Xoá gói "${f.head.title}"?`)) supabase.from('training_programs').delete().eq('family_id', f.fam).then(({ error }) => { if (error) setMsg([errText(error.message), true]); else { setCur(null); reload() } }) } }] : []),
  ]
  async function startEdit(f: Fam) {
    setCmpOn(false); setCur(f.fam)
    if (f.state === 'on' && !f.draft) {
      const { error } = await supabase.rpc('training_program_new_version', { p_program: f.pub!.id })
      if (error) return setMsg([errText(error.message), true])
      setMsg(['Đang sửa gói: thay đổi chưa ban hành, trường và đợt vẫn dùng bản hiện tại.', false]); reload()
    }
    setEditF(f.fam)
  }
  const cmpBtn = cmp.length > 1 ? <button type="button" className={'pkgcmpbtn' + (cmpOn && !curF ? ' on' : '')} aria-expanded={cmpOn && !curF}
    onClick={() => { if (curF) { setCur(null); setCmpOn(true) } else setCmpOn(!cmpOn) }}>So sánh gói</button> : null
  return <>
    {admin && <HeadAction><span className="tools">
      {cmpBtn}
      <button type="button" className="primary ttadd" onClick={() => setForm('new')}>+ Thêm gói</button>
      {/* noMore: KDI đặt Danh mục năng lực ở ⋮ của mục Chương trình đào tạo (một nút ⋮ trên hàng tab) */}
      {!noMore && <MoreMenu label="⋮"><button type="button" onClick={() => setCodes(true)}>Danh mục năng lực</button></MoreMenu>}</span></HeadAction>}
    {!admin && cmpBtn && <HeadAction>{cmpBtn}</HeadAction>}
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    {!list || (ro && !using) ? <p className="sub">Đang tải…</p> : !(ro ? shown : fams).length ? <p className="sub">Chưa có gói đào tạo.</p> : <>
      {admin && <div className="pkgtabs" role="tablist" aria-label="Trạng thái gói">
        {(['all', 'on', 'draft', 'off'] as Tab[]).filter(k => k === 'all' || cnt(k)).map(k => <button key={k} type="button" role="tab" aria-selected={tabOn === k}
          className={tabOn === k ? 'on' : ''} onClick={() => { setTab(k); setCur(null) }}>{k === 'all' ? 'Tất cả' : ST_LABEL[k]}<span>{cnt(k)}</span></button>)}
      </div>}
      <div className="pkgcardsrow">
        {curF && <button type="button" className="pkgcardtgl" aria-pressed={fullCards} onClick={() => setFullCards(!fullCards)}
          title={fullCards ? 'Thu gọn thẻ gói' : 'Hiện đủ nội dung thẻ gói'} aria-label={fullCards ? 'Thu gọn thẻ gói' : 'Hiện đủ nội dung thẻ gói'}>
          <svg aria-hidden width="14" height="14" viewBox="0 0 14 14"><path d={fullCards ? 'M3 9l4-4 4 4' : 'M3 5l4 4 4-4'} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg></button>}
        <div className={'pkgcards' + (curF && !fullCards ? ' mini' : '')}>
        {shown.map(f => <PkgCard key={f.fam} p={toCard(f)} color={color(f)} auto={auto(f)} selected={f.fam === curF?.fam} schools={schoolsTxt(f)}
          faded={!ro && f.state === 'off'} badge={view === 'school' && mine(f) ? 'Gói của trường' : undefined} dim={ro && !!using && !mine(f)}
          act={view === 'school' && using && !mine(f) && go ? <button type="button" className="linkbtn" onClick={() => { if (f.pub) askTrainOrder(f.pub.id); go('Đề xuất mua gói') }}>Đề xuất mua gói ›</button> : undefined}
          menu={admin ? <RowMenu items={cardMenu(f)} label={f.head.title} /> : undefined}
          onOpen={() => { setCmpOn(false); setCur(f.fam === curF?.fam ? null : f.fam) }} />)}
      </div></div>
      {curF ? <PkgDetail key={curF.fam + ':' + rk} f={curF} shownP={ro ? verOf(curF) : curF.draft ?? curF.head} color={color(curF)} admin={admin} ro={ro} units={units} lib={lib}
          hist={hist === curF.fam} editing={editF === curF.fam} onEditInfo={() => setForm(curF)} onEditDone={() => setEditF(null)} onLesson={openLesson} onChanged={(t, e) => { setMsg([t, !!e]); if (!e) reload() }} />
        : cmpOn && cmp.length > 1 && <PkgCompare fams={cmp} ver={verOf} mods={f => mods(verOf(f))} lessons={f => lessons(verOf(f))} modKey={modKey} />}
    </>}
  </>
}

// ----- Chi tiết gói -----
type Row = { k: 'm'; u: U; n: number; h: number } | { k: 'l'; u: U; no: number }
function PkgDetail({ f, shownP, color, admin, ro, units, lib, hist, editing, onEditInfo, onEditDone, onLesson, onChanged }: { f: Fam
  /** Bản đang hiện: KDI thấy bản đang soạn (nếu có); trường / Sở thấy bản đang giữ / đang dùng */
  shownP: Pkg; color: string; admin: boolean; ro: boolean; units: U[]; lib: Map<string, Lib>
  /** Lịch sử phiên bản đang mở (bật từ ⋮ của thẻ gói) */
  hist: boolean
  /** Đang sửa (⋮ › Sửa): sửa cấu trúc trên bản đang soạn, nút Sửa thông tin gói, Xong */
  editing: boolean; onEditInfo: () => void; onEditDone: () => void
  onLesson: (u: U) => void; onChanged: (t: string, err?: boolean) => void }) {
  const [shut, setShut] = useState<Set<string>>(new Set())
  const [struct, setStruct] = useState(false)          // đang sửa cấu trúc (trên bản đang soạn)
  const [libMods, setLibMods] = useState<KUnit[]>([])
  const [pick, setPick] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const base = f.pub
  const canOpen = (u: U) => ro ? !!u.les_version && !!u.open : !!u.les_version || admin
  const ms = units.filter(u => u.program_id === shownP.id && u.kind === 'subject').sort((a, b) => a.seq - b.seq)
  const ls = units.filter(u => u.program_id === shownP.id && u.kind === 'content')
  const hours = ls.reduce((a, l) => a + (Number(l.hours) || 0), 0)
  const p = f.head
  const nextV = (f.draft?.version_no ?? (f.vers[0]?.version_no ?? 0) + 1)
  useEffect(() => { if (struct) { supabase.rpc('training_library_id').then(async ({ data: id }) => {
    if (!id) return
    const { data } = await supabase.from('training_program_units').select('id, title, mod_code, seq').eq('program_id', id).eq('kind', 'subject').order('seq')
    setLibMods((data as KUnit[]) ?? []) }) } }, [struct])
  const run = async (q: PromiseLike<{ error: { message: string } | null }>, ok: string) => {
    setBusy(true); const { error } = await q; setBusy(false)
    if (error) { onChanged(errText(error.message), true); return false }
    onChanged(ok); return true
  }
  // Thay đổi cấu trúc so với bản đang dùng (theo mô-đun gốc trong kho)
  const changes = useMemo(() => {
    if (!f.draft || !base) return []
    const a = units.filter(u => u.program_id === base.id && u.kind === 'subject').sort((x, y) => x.seq - y.seq)
    const key = (m: U) => m.source_id ?? m.title, ak = a.map(key), bk = ms.map(key)
    const out = [...ms.filter(m => !ak.includes(key(m))).map(m => `thêm mô-đun "${m.title}"`), ...a.filter(m => !bk.includes(key(m))).map(m => `bỏ mô-đun "${m.title}"`)]
    const same = ak.filter(k => bk.includes(k)), sameB = bk.filter(k => ak.includes(k))
    if (same.join('|') !== sameB.join('|')) out.push('đổi thứ tự mô-đun')
    return out
  }, [f.draft, base, units]) // eslint-disable-line react-hooks/exhaustive-deps
  // ⋮ › Sửa trên thẻ: vào chế độ sửa một lần (gói đang dùng thì tạo bản đang soạn vn+1)
  // bản đang soạn vn+1 do thẻ (⋮ › Sửa gói) tạo trước khi mở; ở đây chỉ bật chế độ sửa
  useEffect(() => { if (editing && !struct && (f.state !== 'on' || f.draft)) setStruct(true) }, [editing, f.draft]) // eslint-disable-line react-hooks/exhaustive-deps
  async function startStruct() {
    if (f.state === 'on' && !f.draft) {
      setBusy(true)
      const { error } = await supabase.rpc('training_program_new_version', { p_program: f.pub!.id })
      setBusy(false)
      if (error) return onChanged(errText(error.message), true)
      onChanged('Đang sửa cấu trúc: gói tạm có thay đổi chưa ban hành, trường và đợt vẫn dùng bản hiện tại.')
    }
    setStruct(true)
  }
  async function addMods() {
    for (const m of pick) { const { error } = await supabase.rpc('training_package_add_module', { p_program: shownP.id, p_module: m }); if (error) return onChanged(errText(error.message), true) }
    setPick([]); onChanged(`Đã thêm ${pick.length} mô-đun.`)
  }
  async function move(m: U, d: -1 | 1) {
    const i = ms.indexOf(m), o = ms[i + d]; if (!o) return
    const t = 900 + i   // đổi chỗ qua số tạm để không trùng thứ tự
    await supabase.from('training_program_units').update({ seq: t }).eq('id', m.id)
    await supabase.from('training_program_units').update({ seq: m.seq }).eq('id', o.id)
    run(supabase.from('training_program_units').update({ seq: o.seq }).eq('id', m.id), 'Đã đổi thứ tự.')
  }
  const del = (m: U) => { if (confirm(`Bỏ mô-đun "${m.title}" khỏi gói?`)) run(supabase.from('training_program_units').delete().eq('id', m.id), `Đã bỏ "${m.title}".`) }
  const setStatus = (id: string, s: St, ok: string) => run(supabase.rpc('training_program_set_status', { p_program: id, p_status: s }), ok)
  const publish = () => { if (!f.draft) return
    if (!confirm(`${f.state === 'draft' ? 'Đưa gói vào dùng' : `Ban hành ${p.title} v${f.draft.version_no}`}?${f.state === 'on' ? '\n\nĐợt tạo mới dùng bản mới; trường đang giữ bản cũ tự chuyển lên ở Trường áp dụng.' : ''}`)) return
    setStruct(false); onEditDone(); setStatus(f.draft.id, 'published', f.state === 'draft' ? 'Đã đưa gói vào dùng (v1).' : `Đã ban hành v${f.draft.version_no}.`) }
  const discard = () => { if (!f.draft || !confirm('Huỷ các thay đổi cấu trúc chưa ban hành?')) return
    setStruct(false); onEditDone(); run(supabase.from('training_programs').delete().eq('id', f.draft.id), 'Đã huỷ thay đổi.') }
  const acts: (Act | false | undefined)[] = !admin ? [] : [
    f.draft && f.state !== 'off' && { key: 'pub', label: f.state === 'draft' ? 'Đưa vào dùng' : `Ban hành v${f.draft.version_no}`, kind: 'primary', disabled: busy || !ms.length, onClick: publish },
    f.draft && f.state === 'on' && { key: 'drop', label: 'Huỷ thay đổi', disabled: busy, onClick: discard },
    f.state === 'off' && { key: 'on', label: 'Dùng lại', kind: 'primary', onClick: () => setStatus(f.vers[0].id, 'published', 'Đã dùng lại gói.') },
    struct && { key: 'info', label: 'Sửa thông tin gói', icon: 'pencil', onClick: onEditInfo },
    struct && { key: 'done', label: 'Xong', onClick: () => { setStruct(false); onEditDone() } },
  ]

  const rows: Row[] = ms.flatMap((m, i) => { const kids = ls.filter(l => l.parent_id === m.id).sort((a, b) => a.seq - b.seq)
    return [{ k: 'm' as const, u: m, n: kids.length, h: kids.reduce((a, l) => a + (Number(l.hours) || 0), 0), i }, ...(shut.has(m.id) ? [] : kids.map((l, j) => ({ k: 'l' as const, u: l, no: j + 1 })))] })
  const lstate = (l: U): [string, string] => { if (!l.les_version) return ['KDI đang soạn', 'warn']; const g = l.source_id ? lib.get(l.source_id) : undefined
    return g?.les_dirty ? [`v${l.les_version} · đang soạn v${l.les_version + 1}`, 'warn'] : lessonState({ les_version: l.les_version, les_dirty: false }) }
  const cols: Col<Row>[] = [
    { key: 'n', label: 'Mô-đun › Nội dung', fixed: true, cell: r => r.k === 'm'
      ? <span className="pgm"><span className="pgcar" aria-hidden>{shut.has(r.u.id) ? '▸' : '▾'}</span><b title={r.u.mod_code ?? undefined}>{r.u.title}</b> <small className="sub">· {r.n} nội dung</small>
          {r.u.objective && <small className="pgobj">{r.u.objective}</small>}</span>
      : ro && !r.u.les_version ? <span className="pgl"><span className="pgoff">Nội dung {r.no} · {r.u.title}</span> <span className="pill warn">KDI đang soạn</span></span>
      : <span className="pgl"><span className="sub">Nội dung {r.no}</span> · {r.u.title}</span> },
    { key: 'mode', label: 'Hình thức', w: '14%', cell: r => r.k === 'l' ? (MODE[r.u.mode ?? ''] ?? '—') : '' },
    ...(admin ? [{ key: 'st', label: 'Trạng thái', w: '20%', cell: (r: Row) => { if (r.k === 'm') return ''; const [t, c] = lstate(r.u); return <span className={'pill ' + c}>{t}</span> } }] : []),
    { key: 'h', label: 'Giờ', num: true, w: '9%', cell: r => num(r.k === 'm' ? r.h : r.u.hours) },
    ...(struct ? [{ key: 'x', label: '', w: '96px', cell: (r: Row) => r.k === 'm' ? <span className="pgact" onClick={e => e.stopPropagation()}>
      <button type="button" aria-label="Lên" disabled={busy || ms[0] === r.u} onClick={() => move(r.u, -1)}>↑</button>
      <button type="button" aria-label="Xuống" disabled={busy || ms[ms.length - 1] === r.u} onClick={() => move(r.u, 1)}>↓</button>
      <button type="button" className="danger" aria-label={'Bỏ ' + r.u.title} disabled={busy} onClick={() => del(r.u)}>×</button></span> : null }] : []),
  ]
  const outs = lines(p.outcomes)
  const locked = ro && ls.length > 0 && !ls.some(l => l.open)   // gói đơn vị chưa có: chỉ xem tên bài
  const compCodes = [...new Set(ms.flatMap(m => m.competency_codes ?? []))]
  const cond = [`chuyên cần ≥ ${p.pass_attendance}%`, p.pass_score != null && `bài kiểm tra ≥ ${num(p.pass_score)}`, p.need_product && 'nộp sản phẩm cuối khoá'].filter(Boolean).join(' · ')
  return <section className="pkgdet" style={{ '--c': color } as React.CSSProperties} aria-label={'Chi tiết ' + p.title}>
    <div className="pkgdet-h">
      <h3>{p.title}</h3>{base && !ro && <small className="pdver">v{base.version_no}</small>}
      <small className="sub pkgdet-sum">{ms.length} mô-đun · {ls.length} nội dung · {num(hours)} giờ</small>
      {locked && <InfoTip>Gói chưa được gán: chỉ xem tên mô-đun và nội dung. Học liệu mở khi có gói hoặc có đợt đào tạo dùng gói này.</InfoTip>}
      <span style={{ flex: 1 }} />
      <span className="pgtools">
        <button type="button" className="linkbtn" onClick={() => setShut(new Set())}>Mở hết</button>
        <button type="button" className="linkbtn" onClick={() => setShut(new Set(ms.map(m => m.id)))}>Thu gọn</button></span>
      {/* 22/12: như gói STEM: ở đây chỉ thao tác phiên bản / cấu trúc; Sửa thông tin, Lịch sử phiên bản, Ngừng dùng, Xoá nằm ở ⋮ của thẻ gói */}
      <ActionBar items={acts} />
    </div>
    {admin && f.draft && f.state === 'on' && <div className="tcverban"><span>ⓘ Thay đổi chưa ban hành{changes.length ? ': ' + changes.join(' · ') : ''}. Trường và đợt vẫn dùng <b>v{base?.version_no}</b> tới khi bấm Ban hành v{nextV}.</span></div>}
    {hist && <div className="panel pgvers">{f.vers.map(v => <div key={v.id} className="tcvrow"><b>v{v.version_no}</b>
      <span className={'tstatus ' + (v.status === 'published' ? 'ok' : DRAFTY.includes(v.status) ? 'warn' : 'off')}>{v.status === 'published' ? 'Đang dùng' : DRAFTY.includes(v.status) ? 'Đang soạn' : v.status === 'archived' ? 'Ngừng dùng' : 'Đã thay thế'}</span>
      <span className="sub">{v.published_at ? 'Ban hành ' + day(v.published_at) : 'Chưa ban hành'} · {units.filter(u => u.program_id === v.id && u.kind === 'subject').length} mô-đun</span><span /></div>)}</div>}
    {/* 22/12: chưa ghi mục tiêu thì không để khung trống; thông tin gói trải cả hàng, 2 cột */}
    <div className={'pgtop' + (outs.length ? '' : ' one')}>
      {outs.length > 0 && <div className="pgout"><h4>Học xong gói này, giáo viên có thể</h4>
        {outs.map((o, i) => <div key={i} className="pkgc-row"><span className="pkgtick" style={{ background: '#cfe3fb', color: '#2f6fd6' }} aria-hidden="true">✓</span><div>{o}</div></div>)}</div>}
      <dl className="pgkv">
        {!outs.length && <><dt>Học xong gói, GV có thể</dt><dd>{admin ? <span className="sub">Chưa ghi (⋮ của thẻ › Sửa)</span> : '—'}</dd></>}
        <dt>Dạy được loại chương trình</dt><dd>{p.ct_codes?.length ? p.ct_codes.map(trackName).join(', ') : admin
          // 22/12: chưa chọn thì chứng nhận của gói không làm giáo viên Đạt chuẩn ở loại nào
          ? <span className="warnline">Chưa chọn: giáo viên học xong gói vẫn chưa Đạt chuẩn</span> : '—'}</dd>
        <dt>Đối tượng</dt><dd>{p.audience || '—'}</dd>
        <dt>Hình thức</dt><dd>{MODE[p.mode] ?? '—'}</dd>
        <dt>Điều kiện tham gia</dt><dd>{p.entry_conditions || '—'}</dd>
        <dt>Điều kiện đạt</dt><dd>{cond}</dd>
        <dt>Tiêu chí năng lực</dt><dd>{compCodes.length ? <span className="mdchips">{compCodes.map(c => <span key={c} className="pill blue">{c}</span>)}</span> : '—'}</dd>
      </dl>
    </div>
    {struct && <div className="pgadd">
      <MultiSelect compact value={pick} onChange={setPick} ariaLabel="Mô-đun từ kho" placeholder="Chọn mô-đun từ kho…"
        options={libMods.filter(m => !ms.some(x => x.source_id === m.id)).map(m => [m.id, `${m.mod_code ? m.mod_code + ' · ' : ''}${m.title}`] as [string, string])} />
      <button type="button" className="primary" disabled={!pick.length || busy} onClick={addMods}>+ Thêm vào gói</button></div>}
    <DataTable<Row> id="pkg-struct" simple report fitCols className="ttwrap" rows={rows} rowKey={r => r.k + r.u.id} cols={cols} noun="dòng" noTools
      rowProps={r => ({ className: r.k === 'm' ? 'pgmrow clickrow' : canOpen(r.u) ? 'clickrow' : 'pgoffrow' })} empty="Gói chưa có mô-đun."
      onRow={r => r.k === 'm' ? setShut(s => { const n = new Set(s); n.has(r.u.id) ? n.delete(r.u.id) : n.add(r.u.id); return n }) : canOpen(r.u) ? onLesson(r.u) : undefined}
      foot={<tfoot><tr className="tttot"><td>Tổng · {ls.length} nội dung</td><td />{admin && <td />}<td className="num">{num(hours)}</td>{struct && <td />}</tr></tfoot>} />
  </section>
}

// ----- So sánh gói (khi chưa chọn gói) -----
function PkgCompare({ fams, ver, mods, lessons, modKey }: { fams: Fam[]; ver: (f: Fam) => Pkg; mods: (f: Fam) => U[]; lessons: (f: Fam) => U[]; modKey: (m: U) => string }) {
  // 22/12: chỉ nội dung trường / Sở cần để chọn gói (không phiên bản, mã tiêu chí, số trường); "Chỉ hiện điểm khác nhau" như gói STEM
  const [diff, setDiff] = useState(false)
  type R = { k: string; title: string; sec?: boolean; v: (f: Fam) => React.ReactNode; t: (f: Fam) => string }
  const cond = (p: Pkg) => [`chuyên cần ≥ ${p.pass_attendance}%`, p.pass_score != null && `bài kiểm tra ≥ ${num(p.pass_score)}`, p.need_product && 'nộp sản phẩm'].filter(Boolean).join(' · ')
  const info: R[] = [
    { k: 'ct', title: 'Dạy được loại chương trình', t: f => (ver(f).ct_codes ?? []).join(','), v: f => (ver(f).ct_codes ?? []).map(trackName).join(', ') || '—' },
    { k: 'mode', title: 'Hình thức', t: f => ver(f).mode ?? '', v: f => MODE[ver(f).mode ?? ''] ?? '—' },
    { k: 'cond', title: 'Điều kiện đạt', t: f => cond(ver(f)), v: f => cond(ver(f)) },
  ]
  const hoursOf = (f: Fam, k: string) => { const m = mods(f).find(x => modKey(x) === k); return m ? lessons(f).filter(l => l.parent_id === m.id).reduce((a, l) => a + (Number(l.hours) || 0), 0) : null }
  const keys: { k: string; title: string }[] = []
  fams.forEach(f => mods(f).forEach(m => { if (!keys.some(x => x.k === modKey(m))) keys.push({ k: modKey(m), title: m.title }) }))
  const modRows: R[] = keys.map(x => ({ k: 'm:' + x.k, title: x.title, t: f => String(hoursOf(f, x.k)),
    v: f => { const h = hoursOf(f, x.k); return h == null ? <span className="sub">—</span> : <span className="pgyes">✓ <small>{num(h)} giờ</small></span> } }))
  const same = (r: R) => new Set(fams.map(r.t)).size <= 1
  const pick = (rs: R[]) => diff ? rs.filter(r => !same(r)) : rs
  const rows: R[] = [...pick(info), ...(pick(modRows).length ? [{ k: 'sec', title: 'Mô-đun', sec: true, t: () => '', v: () => null } as R, ...pick(modRows)] : [])]
  const label = (f: Fam) => f.head.title + (f.state === 'on' ? '' : ` (${ST_LABEL[f.state]})`)
  const cols: Col<R>[] = [
    { key: 'n', label: '', fixed: true, w: '28%', cell: r => r.sec ? <b className="pgsec">{r.title}</b> : r.title },
    ...fams.map(f => ({ key: f.fam, label: label(f), cell: (r: R) => r.sec ? '' : r.v(f) })),
  ]
  const tot = (f: Fam) => `${mods(f).length} mô-đun · ${lessons(f).length} nội dung · ${num(lessons(f).reduce((a, l) => a + (Number(l.hours) || 0), 0))} giờ`
  return <section className="pkgdet" style={{ '--c': 'var(--primary)' } as React.CSSProperties} aria-label="So sánh gói">
    <div className="pkgdet-h"><h3>So sánh gói</h3><span style={{ flex: 1 }} />
      <label className="pkgcmpdiff"><input type="checkbox" checked={diff} onChange={e => setDiff(e.target.checked)} /> Chỉ hiện điểm khác nhau</label></div>
    <DataTable<R> id="pkg-cmp" simple report fitCols className="ttwrap" rows={rows} rowKey={r => r.k} cols={cols} noTools noun="dòng"
      rowProps={r => r.sec ? { className: 'pgmrow' } : {}} empty="Các gói giống nhau."
      foot={<tfoot><tr className="tttot"><td>Tổng</td>{fams.map(f => <td key={f.fam}>{tot(f)}</td>)}</tr></tfoot>} />
  </section>
}

// ----- Form gói (thêm / sửa thông tin): trang riêng, Huỷ · Lưu trên đầu -----
function PkgForm({ f, topicIds, defColor, onBack, onSaved }: { f: Fam | null; topicIds: string[]; defColor: string; onBack: () => void; onSaved: (fam: string | null, t: string) => void }) {
  const h = f?.head
  const { levels } = useEduLevels()
  // 227: loại chương trình giáo viên dạy được sau khi đạt gói; gợi ý từ chủ đề phân hệ 1 gắn trong mô-đun, KDI xác nhận
  const { tracks } = useStemTracks()
  const [sug, setSug] = useState<string[]>([])
  useEffect(() => {
    if (topicIds.length) supabase.from('program_topics').select('program_modules(track_code)').in('id', topicIds)
      .then(({ data }) => setSug([...new Set(((data ?? []) as unknown as { program_modules: { track_code: string } | null }[]).flatMap(t => t.program_modules ? [t.program_modules.track_code] : []))].sort()))
  }, [topicIds.join()])   // eslint-disable-line react-hooks/exhaustive-deps
  const [x, setX] = useState({ title: h?.title ?? '', code: h?.code ?? '', levels: h?.levels ?? [], cts: h?.ct_codes ?? [], mode: h?.mode ?? 'hybrid', audience: h?.audience ?? '',
    description: h?.description ?? '', outcomes: h?.outcomes ?? '', entry: h?.entry_conditions ?? '', att: h?.pass_attendance ?? 80, score: h?.pass_score ?? null as number | null,
    product: h?.need_product ?? false, color: h?.color ?? null as string | null, bg: h?.bg_url ?? null as string | null, tagline: h?.card_tagline ?? '',
    hl: (h?.card_highlights ?? []).join('\n'), footer: h?.card_footer ?? '' })
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  async function save() {
    if (!x.title.trim()) return setErr('Nhập tên gói.')
    setBusy(true)
    const row = { title: x.title.trim(), code: x.code.trim() || null, levels: x.levels, ct_codes: x.cts, mode: x.mode, audience: x.audience.trim() || null, description: x.description.trim() || null,
      outcomes: x.outcomes.trim() || null, entry_conditions: x.entry.trim() || null, pass_attendance: x.att, pass_score: x.score, need_product: x.product,
      color: x.color, bg_url: x.bg, card_tagline: x.tagline.trim() || null, card_highlights: x.hl.split('\n').map(s => s.trim()).filter(Boolean), card_footer: x.footer.trim() || null }
    let fam = f?.fam ?? null, error
    if (f) ({ error } = await supabase.from('training_programs').update(row).eq('family_id', f.fam))
    else { const r = await supabase.from('training_programs').insert({ ...row, is_package: true }).select('family_id').single(); error = r.error; fam = r.data?.family_id ?? null }
    setBusy(false)
    if (error) return setErr(errText(error.message))
    onSaved(fam, f ? `Đã lưu "${row.title}".` : `Đã thêm gói "${row.title}". Bấm "Sửa cấu trúc" để chọn mô-đun.`)
  }
  return <ElView back="Gói đào tạo" onBack={onBack} title={f ? `Sửa ${h!.title}` : 'Thêm gói đào tạo'} actions={<HeadSave onCancel={onBack} onSave={busy ? undefined : save} />}>
    <div className="pdgrid">
      <div className="pdmain"><section className="panel"><div className="formgrid g3">
        <label className="field s2"><span>Tên gói *</span><input autoFocus maxLength={200} value={x.title} onChange={e => setX({ ...x, title: e.target.value })} placeholder="VD: Gói STEM cơ bản" /></label>
        <label className="field"><span>Mã</span><input maxLength={40} value={x.code} onChange={e => setX({ ...x, code: e.target.value })} placeholder="Tự đặt nếu để trống" /></label>
        <div className="field fstart"><span>Cấp học</span><MultiSelect value={x.levels} onChange={v => setX({ ...x, levels: v })} ariaLabel="Cấp học" placeholder="Mọi cấp học"
          options={levels.map(l => [l.code, l.name] as [string, string])} /></div>
        <div className="field s2"><span>Dạy được loại chương trình</span><MultiSelect value={x.cts} onChange={v => setX({ ...x, cts: v })} ariaLabel="Dạy được loại chương trình" placeholder="Chưa chọn"
          options={tracks.filter(t => t.active !== false || x.cts.includes(t.code)).map(t => [t.code, t.name] as [string, string])} />
          {!x.cts.length && <small className="warnline">Chưa chọn thì chứng nhận của gói không tính Đạt chuẩn cho loại chương trình nào.</small>}
          {sug.some(c => !x.cts.includes(c)) && <small className="sub">Gợi ý từ mô-đun: {sug.filter(c => !x.cts.includes(c)).map(trackName).join(', ')} <button type="button" className="linkbtn" onClick={() => setX({ ...x, cts: [...new Set([...x.cts, ...sug])] })}>+ Thêm</button></small>}</div>
        <label className="field"><span>Hình thức</span><select value={x.mode} onChange={e => setX({ ...x, mode: e.target.value as Pkg['mode'] })}>
          {Object.entries(MODE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="field"><span>Đối tượng</span><input maxLength={200} value={x.audience} onChange={e => setX({ ...x, audience: e.target.value })} placeholder="VD: Giáo viên mới dạy STEM" /></label>
        <label className="field wide"><span>Mô tả ngắn (hiện trên thẻ)</span><input maxLength={300} value={x.description} onChange={e => setX({ ...x, description: e.target.value })} /></label>
        <label className="field wide"><span>Học xong gói này, giáo viên có thể (mỗi dòng một ý)</span><textarea rows={4} maxLength={4000} value={x.outcomes} onChange={e => setX({ ...x, outcomes: e.target.value })}
          placeholder={'Tự thiết kế một kế hoạch bài dạy STEM\nTổ chức lớp học STEM theo nhóm'} /></label>
        <label className="field wide"><span>Điều kiện tham gia</span><input maxLength={2000} value={x.entry} onChange={e => setX({ ...x, entry: e.target.value })} /></label>
        <label className="field"><span>Chuyên cần tối thiểu (%)</span><input type="number" min={0} max={100} value={x.att} onChange={e => setX({ ...x, att: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} /></label>
        <label className="field"><span>Điểm test tối thiểu (thang 10)</span><input type="number" min={0} max={10} step={0.5} value={x.score ?? ''} placeholder="Trống = không xét"
          onChange={e => setX({ ...x, score: e.target.value === '' ? null : Math.max(0, Math.min(10, Number(e.target.value))) })} /></label>
        <label className="field"><span>Sản phẩm cuối khoá</span><select value={x.product ? 'y' : 'n'} onChange={e => setX({ ...x, product: e.target.value === 'y' })}>
          <option value="n">Không bắt buộc</option><option value="y">Bắt buộc nộp</option></select></label>
      </div>{err && <p className="warnline">{err}</p>}</section></div>
      <div className="pdside"><div className="panel pdcard"><h4>Thẻ gói</h4>
        <div className="field"><span>Hình nền</span><BgPicker color={x.color} defColor={defColor} url={x.bg} onColor={c => setX({ ...x, color: c })} onUrl={u => setX({ ...x, bg: u })} /></div>
        <label className="field"><span>Câu giới thiệu</span><input maxLength={300} value={x.tagline} onChange={e => setX({ ...x, tagline: e.target.value })} placeholder="VD: Dành cho trường mới triển khai STEM" /></label>
        <label className="field"><span>Dòng nổi bật (mỗi dòng một ý; để trống thì thẻ tự ghi theo mô-đun)</span><textarea rows={3} value={x.hl} onChange={e => setX({ ...x, hl: e.target.value })} /></label>
        <label className="field"><span>Dòng cuối thẻ (giá, ghi chú…)</span><input maxLength={200} value={x.footer} onChange={e => setX({ ...x, footer: e.target.value })} placeholder="VD: Liên hệ báo giá" /></label>
      </div></div>
    </div>
  </ElView>
}

/** Học liệu đào tạo của trường (chốt 18/12): một tab Bài học, chỉ xem — các bài của gói đào tạo trường đang dùng (bản trường giữ).
 *  Cây Gói › Mô-đun như màn Bài học của KDI; bài KDI chưa ban hành: tên mờ + "KDI đang soạn", không mở được. Không hiện x/5, trạng thái soạn. */
export function SchoolTrainingLessons() {
  const [using, setUsing] = useState<SchoolTraining[] | null>(null)
  const [units, setUnits] = useState<U[] | null>(null)
  const [msg, setMsg] = useState('')
  const [lesson, setLesson] = useState<U | null>(null)
  const [sel, setSel] = useGroupSel('truong-hoclieu-dt')
  useEffect(() => {
    let off = false
    ;(async () => {
      const r = await loadSchoolTraining()
      const live = r.rows.filter(x => x.state === 'live')
      const o = await loadOutline([...new Set(live.map(x => x.program_id))])
      if (off) return
      setUsing(live); setUnits(o.data as unknown as U[]); setMsg(r.error || o.error)
    })()
    return () => { off = true }
  }, [])
  const pkgOf = useMemo(() => new Map((using ?? []).map(x => [x.program_id, x.title])), [using])
  const all = units ?? []
  const modOf = (id: string | null) => all.find(u => u.id === id)
  const rows = all.filter(u => u.kind === 'content')
  async function open(u: U) {
    if (!u.les_version) return
    const { data, error } = await supabase.from('training_program_units').select(USEL).eq('id', u.id).maybeSingle()
    if (error || !data) return setMsg(error?.message ?? 'Chưa xem được nội dung.')
    setMsg(''); setLesson(data as unknown as U)
  }
  if (lesson) return <LessonPage l={lesson} mod={modOf(lesson.parent_id)} uses={[]} readOnly plain back="Nội dung"
    onBack={() => setLesson(null)} onChanged={() => {}} onDeleted={() => {}} />
  const cols: Col<U>[] = [
    { key: 'title', label: 'Nội dung', fixed: true, text: r => r.title, cell: r => r.les_version ? <b title={r.title}>{r.title}</b>
      : <span className="pgl"><span className="pgoff">{r.title}</span> <span className="pill warn">KDI đang soạn</span></span> },
    { key: 'mod', label: 'Mô-đun', text: r => modOf(r.parent_id)?.title ?? '', cell: r => <span title={modOf(r.parent_id)?.title}>{modOf(r.parent_id)?.title ?? '—'}</span> },
    { key: 'pkg', label: 'Gói đào tạo', text: r => pkgOf.get(r.program_id) ?? '', cell: r => pkgOf.get(r.program_id) ?? '—' },
    { key: 'mode', label: 'Hình thức', text: r => MODE[r.mode ?? ''] ?? '', cell: r => MODE[r.mode ?? ''] ?? '—' },
    { key: 'h', label: 'Giờ', num: true, text: r => String(r.hours), cell: r => num(r.hours) },
  ]
  const tree = (shown: U[]): TreeOut<U> => {
    const pk = new Map<string, Map<string, number>>()
    for (const l of shown) { const m = pk.get(l.program_id) ?? new Map<string, number>(); m.set(l.parent_id ?? '', (m.get(l.parent_id ?? '') ?? 0) + 1); pk.set(l.program_id, m) }
    const nodes: TreeNode[] = [...pk.entries()].map(([p, m]) => ({ key: p, label: pkgOf.get(p) ?? 'Gói', count: [...m.values()].reduce((a, b) => a + b, 0),
      kids: [...m.entries()].sort((a, b) => (modOf(a[0])?.seq ?? 0) - (modOf(b[0])?.seq ?? 0)).map(([id, n]) => ({ key: id, label: modOf(id)?.title ?? '—', count: n })) }))
    return { aside: <GroupTree nodes={nodes} total={shown.length} sel={sel} onSel={setSel} label="Gói › Mô-đun" unit="nội dung" />,
      keep: r => sel === 'all' || (sel.startsWith('a:') ? r.program_id === sel.slice(2) : sel.slice(sel.indexOf('|') + 1) === r.parent_id) }
  }
  return <>
    {msg && <p className="msg" role="alert">{msg}</p>}
    <DataTable fit id="truong-hoclieu-dt" rows={rows} rowKey={r => r.id} cols={cols} noun="nội dung" tree={tree} onRow={r => open(r)}
      empty={units === null ? 'Đang tải…' : using?.length ? 'Gói đào tạo chưa có nội dung.' : 'Trường chưa có gói đào tạo đang dùng.'} />
  </>
}
