import { Fragment, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { teachState } from '../../lib/teachState'
import { trackLabel, TRACK_COLOR } from '../../lib/stemTracks'
import { trackName } from '../../lib/stemTracks'
import { TrackName } from '../../components/TrackName'
import { loadFrame, type ProgramTopic } from '../../lib/programFrame'
import { schoolYear } from '../department/Governance'
import { itemKey, weekDates } from './school'
import { fmtDay, liveHas, loadLivePlans, loadOrgTaught, orgWeek1, type LivePlan, type OrgTaught } from './org'
import type { PlanItem } from './lib'
import { InfoTip } from '../../components/InfoTip'
import { ColFilter, DataTable } from '../../components/DataTable'
import { Drawer } from '../../components/Drawer'
import { PubPill } from '../../lib/topicParts'
import { TopicContents } from '../topicContents'
import { TAUGHT_EVENT, useTeach } from '../../lib/teach'
import '../../styles/ppct.css'
import { myTeacherId } from '../../lib/persona'
import { useViewMode, ViewToggle } from '../../components/ViewToggle'
import { loadMyClassTracks, teachesTrack, type ClassTracks } from '../../lib/myTracks'

// Màn giáo viên (v251, bản đơn giản): lịch dạy STEM theo tuần lấy từ bản phân phối của trường, cho các lớp của giáo viên.
// Giáo viên chỉ xem và bấm "Ghi nhận đã dạy" (bấm Bỏ để huỷ). Số liệu dùng cho màn Tiến độ; ghi nhận gắn với chủ đề nên giữ khi trường dời tuần.
// 183: đọc phân phối theo trường (ppct_org_plans, phiên bản đang dùng) và ghi vào ppct_org_taught (trước là bản kiểu cũ, ppct_taught).

type Cls = { id: string; name: string; grade: number }
/** Mở màn này ở chế độ chỉ xem các chủ đề trễ (từ Tổng quan giáo viên) */
export const PPCT_LATE = 'ppct.late'
const takeLate = () => { try { return sessionStorage.getItem(PPCT_LATE) === '1' } catch { return false } }

export function TeacherPpct({ orgId, teacherId }: { orgId: string | null; teacherId?: string | null }) {
  const year = schoolYear()
  const [list, setList] = useState<LivePlan[]>([])
  const [ready, setReady] = useState(false)
  const [taught, setTaught] = useState<OrgTaught[]>([])
  const [classes, setClasses] = useState<Cls[]>([])
  const [mine, setMine] = useState<ClassTracks>(new Map())   // lớp của tôi → loại chương trình được giao (null = cả lớp)
  // Lớp đang xem (chốt 16/12, thay ô "Chỉ lớp của tôi"): chọn nhiều; null = mặc định lớp được phân công (không có thì tất cả)
  const [clsPick, setClsPick] = useState<string[] | null>(null)
  const [topics, setTopics] = useState<Map<string, ProgramTopic>>(new Map())
  const [now, setNow] = useState(1)
  const [start, setStart] = useState<Date | null>(null)
  const [week, setWeek] = useState(1)
  // Tuần này | Cả năm, Thẻ | Bảng (chốt 16/12): giáo viên xem được cả năm phân phối; ← → ở Cả năm thì cuộn tới tuần đó
  const [span, setSpan] = useState<'week' | 'year'>(() => { try { return localStorage.getItem('kdi-ppct-span') === 'year' ? 'year' : 'week' } catch { return 'week' } })
  const pickSpan = (v: 'week' | 'year') => { setSpan(v); try { localStorage.setItem('kdi-ppct-span', v) } catch { /* bỏ qua */ } }
  const [view, setView] = useViewMode('teacher-ppct', 'list')
  const [msg, setMsg] = useState('')
  const [canAll, setCanAll] = useState(false)   // 224: người soạn phân phối của trường (BGH, tổ trưởng), KDI ghi nhận được mọi lớp
  const [open, setOpen] = useState<ProgramTopic | null>(null)
  // Trễ kế hoạch: xem mọi chủ đề đã qua tuần cuối mà chưa ghi nhận (Tuần chỉ hiện tuần đang chọn, chốt 16/12), tick nhiều dòng ghi nhận một lần
  const [late, setLate] = useState(takeLate)
  const [pick, setPick] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const teach = useTeach()
  // Kết thúc tiết ở màn Dạy trên lớp có ghi Đã dạy (230): tải lại
  useEffect(() => { const f = () => { loadOrgTaught(list.map(b => b.plan.id)).then(setTaught) }; window.addEventListener(TAUGHT_EVENT, f); return () => window.removeEventListener(TAUGHT_EVENT, f) }, [list])
  useEffect(() => { try { sessionStorage.removeItem(PPCT_LATE) } catch { /* bỏ qua */ } }, [])

  useEffect(() => {
    if (!orgId) return
    loadFrame().then(f => setTopics(new Map(f.topics.map(t => [t.id, t]))))
    supabase.from('classes').select('id, name, grade').eq('org_id', orgId).order('name').then(({ data }) => setClasses((data ?? []) as Cls[]))
    orgWeek1(orgId, year).then(d => {
      const st = d ?? new Date(`${year.slice(0, 4)}-09-05T00:00:00`)
      const w = Math.floor((Date.now() - st.getTime()) / (7 * 86400000)) + 1
      setNow(w); setWeek(Math.max(1, w)); setStart(st)
    })
    loadLivePlans(year, orgId).then(async r => { setList(r.list); if (r.error) setMsg(r.error); setTaught(await loadOrgTaught(r.list.map(b => b.plan.id))); setReady(true) })
    supabase.rpc('ppct_org_can', { p_org: orgId }).then(({ data }) => setCanAll(data === true))
    myTeacherId(teacherId).then(async tid => {
      if (!tid) return
      const m = await loadMyClassTracks(tid)
      setMine(m)
    })
  }, [orgId, teacherId])

  // Mỗi khối một bản (trường dùng nhiều gói thì khối nào theo gói đó)
  const sched = useMemo(() => new Map(list.map(b => [b.plan.grade, b])), [list])
  const liveCls = classes.filter(c => liveHas(sched.get(c.grade), c))   // 215: chỉ lớp áp dụng
  const sel = clsPick ?? (mine.size ? [...mine.keys()] : [])
  const shownCls = liveCls.filter(c => !sel.length || sel.includes(c.id))
  const W = Math.max(35, ...list.map(b => b.plan.weeks_hk1 + b.plan.weeks_hk2))
  // Tuần đang xem và hai tuần trước (để ghi nhận bù)
  type Row = { w: number; it: PlanItem; c: Cls; b: LivePlan }
  const all: Row[] = []
  for (const c of shownCls) {
    const b = sched.get(c.grade)!
    for (const it of b.items) if (!mine.has(c.id) || teachesTrack(mine, c.id, it.track_code)) all.push({ w: it.week_from, it, c, b })
  }
  all.sort((a, b) => a.w - b.w || a.it.seq - b.it.seq || a.it.topic_id.localeCompare(b.it.topic_id) || a.c.name.localeCompare(b.c.name, 'vi', { numeric: true }))
  // Giáo viên chỉ ghi nhận Đã dạy cho lớp và loại chương trình mình được phân công; chưa có phân công thì chỉ người soạn phân phối của trường
  // hoặc KDI ghi nhận được (224, CSDL chặn theo cùng quy tắc: ppct_org_can_teach)
  const mayMark = (r: Row) => mine.size ? teachesTrack(mine, r.c.id, r.it.track_code) : canAll
  const isDone = (r: Row) => taught.find(t => t.plan_id === r.b.plan.id && t.class_id === r.c.id && itemKey(t) === itemKey(r.it))
  const lateRows = all.filter(r => r.it.week_to < now && !isDone(r))
  const rows = late ? lateRows : span === 'year' ? all : all.filter(r => r.it.week_to >= week && r.it.week_from <= week)
  const keyOf = (r: Row) => r.c.id + itemKey(r.it)
  const picked = late ? lateRows.filter(r => pick.has(keyOf(r)) && mayMark(r)) : []
  const errOf = (m: string) => /row-level|42501/i.test(m) ? 'Bạn không ghi nhận được cho lớp này: lớp hoặc loại chương trình chưa phân công cho bạn, hoặc chủ đề chưa tới tuần dạy.' : /ppct_org_taught/.test(m) ? 'Hãy chạy migration 183 trên Supabase.' : m
  async function markPicked() {
    if (!picked.length || !confirm(`Ghi nhận đã dạy ${picked.length} chủ đề (${picked.reduce((a, r) => a + r.it.periods, 0)} tiết)?`)) return
    setMsg(''); setBusy(true)
    const { error } = await supabase.from('ppct_org_taught').insert(picked.map(r => ({ plan_id: r.b.plan.id, class_id: r.c.id, slot: r.it.slot, topic_id: r.it.topic_id, periods: r.it.periods })))
    setBusy(false)
    if (error) return setMsg(errOf(error.message))
    setPick(new Set()); setTaught(await loadOrgTaught(list.map(b => b.plan.id)))
  }

  async function toggle(r: Row) {
    setMsg('')
    const done = isDone(r)
    const key = { plan_id: r.b.plan.id, class_id: r.c.id, slot: r.it.slot, topic_id: r.it.topic_id }
    const { error } = done
      ? await supabase.from('ppct_org_taught').delete().match(key)
      : await supabase.from('ppct_org_taught').insert({ ...key, periods: r.it.periods })
    if (error) return setMsg(errOf(error.message))
    setTaught(await loadOrgTaught(list.map(b => b.plan.id)))
  }

  const fmt = (s?: string) => fmtDay(s ?? null) || 'vừa xong'
  // Giao diện chuẩn (chốt 04/12): một hàng công cụ (lớp của tôi, chọn tuần), bảng DataTable, bấm dòng mở chủ đề xem / tải học liệu
  type R = Row
  const wk = (r: R) => r.it.week_from === r.it.week_to ? `Tuần ${r.it.week_from}` : `Tuần ${r.it.week_from}–${r.it.week_to}`
  const stateOf = (r: R): [string, string] => teachState(!!isDone(r), r.it.week_from, r.it.week_to, now)
  const hk = (r: R) => r.it.week_from <= r.b.plan.weeks_hk1 ? 1 : 2
  const hkHead = (n: number, shown: R[]) => { const l = shown.filter(x => hk(x) === n); return `Học kỳ ${n === 1 ? 'I' : 'II'} · ${new Set(l.map(x => x.it.topic_id)).size} chủ đề · ${l.reduce((a, x) => a + x.it.periods, 0)} tiết` }
  const isNow = (r: R) => r.it.week_from <= now && r.it.week_to >= now
  // Cả năm: ← → nhảy tới tuần trước / sau, cuộn tới dòng / thẻ của tuần đó
  const goWeek = (w: number) => { setWeek(w); if (span === 'year') requestAnimationFrame(() => {
    const el = Array.from(document.querySelectorAll<HTMLElement>('[data-ppw]')).find(e => { const [a, b] = (e.dataset.ppw ?? '').split('-').map(Number); return a <= w && b >= w }) ??
      Array.from(document.querySelectorAll<HTMLElement>('[data-ppw]')).find(e => Number((e.dataset.ppw ?? '').split('-')[0]) >= w)
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }) }
  useEffect(() => { if (span === 'year' && ready) goWeek(week) }, [span, ready, view])   // vào Cả năm: tự cuộn tới tuần đang dạy
  // Dạy trên lớp (230): lớp được phân công, chủ đề đã ban hành, chưa ghi nhận
  const teachBtn = (r: R) => { const t = topics.get(r.it.topic_id)
    return teach && t?.released && !isDone(r) && r.it.week_from <= now && mine.size > 0 && mayMark(r) && <button type="button" className="pp-sm" title="Mở lớp và chiếu bài giảng của chủ đề"
      onClick={e => { e.stopPropagation(); teach({ topicId: t.id, topicTitle: t.title, classId: r.c.id }) }}>Dạy</button> }
  const markBtn = (r: R, short = false) => { const d = isDone(r)
    return d ? <span className="sub">{fmt(d.taught_at)} · {d.periods} tiết {mayMark(r) && <button type="button" className="linkbtn" onClick={e => { e.stopPropagation(); toggle(r) }}>Bỏ</button>}</span>
      : r.it.week_from > now ? <span className="sub">{short ? 'Chưa tới tuần' : 'Chưa tới tuần dạy'}</span>
      : mayMark(r) ? <>{teachBtn(r)} <button type="button" className="pp-sm" title="Ghi nhận lớp đã dạy xong chủ đề này" onClick={e => { e.stopPropagation(); toggle(r) }}>Ghi nhận</button></> : <span className="sub">—</span> }
  // Thẻ (chốt 16/12): các lớp học chung một chủ đề (cùng tuần, cùng loại chương trình) gộp vào một thẻ, mỗi lớp một dòng
  const grpKey = (r: R) => `${r.it.topic_id}|${r.it.track_code}|${r.it.week_from}|${r.it.week_to}`
  const canMarkNow = (r: R) => !isDone(r) && r.it.week_from <= now && mayMark(r)
  async function markMany(l: R[]) {
    if (!confirm(`Ghi nhận đã dạy chủ đề này cho ${l.length} lớp (${l.map(r => r.c.name).join(', ')})?`)) return
    setMsg(''); setBusy(true)
    const { error } = await supabase.from('ppct_org_taught').insert(l.map(r => ({ plan_id: r.b.plan.id, class_id: r.c.id, slot: r.it.slot, topic_id: r.it.topic_id, periods: r.it.periods })))
    setBusy(false)
    if (error) return setMsg(errOf(error.message))
    setTaught(await loadOrgTaught(list.map(b => b.plan.id)))
  }
  const card = (l: R[]) => { const r = l[0], t = topics.get(r.it.topic_id), todo = l.filter(canMarkNow)
    return <section key={grpKey(r)} data-ppw={`${r.it.week_from}-${r.it.week_to}`} className={'panel pp-tcard clickrow' + (isNow(r) ? ' now' : '')} role="button" tabIndex={0}
      onClick={() => t && setOpen(t)} onKeyDown={e => { if (e.key === 'Enter' && t) setOpen(t) }}>
      <small className="sub">{wk(r)} · {r.it.periods} tiết{isNow(r) && <b className="pp-now"> · Tuần này</b>}</small>
      <div className="pp-tnrow"><b className="pp-tname" title={t?.title}>{t?.title ?? '(chủ đề)'}</b>{t && !t.released && <PubPill t={t} />}</div>
      <span className="sub"><TrackName code={r.it.track_code} /></span>
      <div className="pp-tcls">{l.map(x => <div key={x.c.id} className="pp-tcl"><b>{x.c.name}</b>
        <span className={'pp-pill ' + stateOf(x)[1]}>{stateOf(x)[0]}</span><span className="pp-tact">{markBtn(x, true)}</span></div>)}
        {todo.length > 1 && <div className="pp-tcl"><span className="pp-tact"><button type="button" className="pp-sm" disabled={busy}
          onClick={e => { e.stopPropagation(); markMany(todo) }}>Ghi nhận cả {todo.length} lớp</button></span></div>}</div>
    </section> }
  const groups = (l: R[]) => { const m = new Map<string, R[]>(); for (const r of l) { const k = grpKey(r); m.set(k, [...(m.get(k) ?? []), r]) } return [...m.values()] }
  const cards = (shown: R[]) => <div className="pp-tcards">{[1, 2].map(n => { const l = shown.filter(r => hk(r) === n); return l.length > 0 && <Fragment key={n}>
    {span === 'year' && !late && <div className="pp-hk">{hkHead(n, shown)}</div>}<div className="pp-tgrid">{groups(l).map(card)}</div></Fragment> })}</div>
  // Hook (useEffect cuộn tới tuần) phải gọi trước lệnh return này
  if (!orgId) return <p className="sub">Chọn trường để xem lịch dạy.</p>
  return <>
    {msg && <p className="msg err">{msg}</p>}
    <DataTable id="teacher-ppct" fit rows={rows} rowKey={keyOf} noun="lượt dạy"
      onRow={r => { const t = topics.get(r.it.topic_id); if (t) setOpen(t) }}
      left={<>
        {liveCls.length > 1 && <ColFilter pin label="Lớp" value={liveCls.filter(c => sel.includes(c.id)).map(c => c.name)}
          onChange={v => setClsPick(liveCls.filter(c => v.includes(c.name)).map(c => c.id))}
          options={liveCls.map(c => [c.name, sched.get(c.grade)!.items.filter(it => !mine.has(c.id) || teachesTrack(mine, c.id, it.track_code)).length] as [string, number])} />}
        {(late || lateRows.length > 0) && <button type="button" className={'pp-late' + (late ? ' on' : '')} aria-pressed={late} onClick={() => { setLate(v => !v); setPick(new Set()) }}>Trễ kế hoạch ({lateRows.length})</button>}
        {picked.length > 0 && <button type="button" className="primary" disabled={busy} onClick={markPicked}>Ghi nhận {picked.length} chủ đề</button>}
        <InfoTip bare label="Cách dùng">Lịch lấy từ bản phân phối đã ban hành của trường: các chủ đề của tuần đang chọn (← → xem tuần khác); nút Trễ kế hoạch hiện mọi chủ đề đã qua mà chưa ghi nhận để ghi nhận bù, tick nhiều dòng để ghi nhận một lần. Bấm một dòng để xem và tải học liệu của chủ đề. Bấm "Ghi nhận" sau khi dạy xong; số liệu dùng cho tiến độ dạy của trường.</InfoTip>
      </>}
      right={<>{!late && <><span className="segmented viewtoggle" role="group" aria-label="Phạm vi">
          <button type="button" className={span === 'week' ? 'on' : ''} aria-pressed={span === 'week'} onClick={() => pickSpan('week')}>Tuần</button>
          <button type="button" className={span === 'year' ? 'on' : ''} aria-pressed={span === 'year'} onClick={() => pickSpan('year')}>Cả năm</button></span>
        <div className="seg" role="group" aria-label="Tuần">
        <button type="button" disabled={week <= 1} onClick={() => goWeek(week - 1)}>←</button>
        <button type="button" className={week === now ? 'on' : ''} title={(start ? weekDates(start, week) : '') + (week === now ? '' : ' · bấm để về tuần này')} onClick={() => goWeek(Math.max(1, now))}>Tuần {week}</button>
        <button type="button" disabled={week >= W} onClick={() => goWeek(week + 1)}>→</button></div></>}
        <ViewToggle value={view} onChange={setView} /></>}
      cards={view === 'cards' ? cards : undefined} cardFilters={[]} slim
      // Danh sách (chốt 16/12): lớp học chung chủ đề ghi Tuần, Chủ đề, Loại CT, Tiết một lần
      merge={{ key: grpKey, cols: ['w', 't', 'k', 'p'] }}
      rowProps={r => ({ 'data-ppw': `${r.it.week_from}-${r.it.week_to}`, 'data-now': isNow(r) && span === 'year' ? '1' : undefined } as never)}
      groupRows={span === 'year' && !late ? (r, prev, n, shown) => prev && hk(prev) === hk(r) ? null : <tr className="grprow"><td colSpan={n}><b>{hkHead(hk(r), shown)}</b></td></tr> : undefined}
      empty={!ready ? 'Đang tải…' : late && list.length ? 'Không có chủ đề nào trễ kế hoạch.' : !list.length ? 'Trường chưa có bản phân phối nào được ban hành trong năm học này.' : !shownCls.length ? 'Chưa có lớp nào được phân công cho bạn.' : `Không có chủ đề nào trong tuần ${week}.`}
      cols={[
        ...(late ? [{ key: 'x', label: 'Chọn', w: '5%', cell: (r: R) => mayMark(r) && <input type="checkbox" checked={pick.has(keyOf(r))} aria-label={`Chọn ${topics.get(r.it.topic_id)?.title ?? 'chủ đề'} lớp ${r.c.name}`}
          onClick={e => e.stopPropagation()} onChange={() => setPick(s => { const n = new Set(s); if (!n.delete(keyOf(r))) n.add(keyOf(r)); return n })} /> }] : []),
        { key: 'w', label: 'Tuần', w: '9%', text: wk, cell: r => <b>{wk(r)}</b> },
        { key: 't', label: 'Chủ đề / Dự án', fixed: true, w: '36%', text: r => topics.get(r.it.topic_id)?.title ?? '', cell: r => { const t = topics.get(r.it.topic_id); return <><b>{t?.title ?? '(chủ đề)'}</b>{t && !t.released && <> <PubPill t={t} /></>}</> } },
        { key: 'k', label: 'Loại CT', w: '14%', text: r => trackName(r.it.track_code), cell: r => <TrackName code={r.it.track_code} /> },
        { key: 'p', label: 'Tiết', w: '5%', text: r => String(r.it.periods), cell: r => r.it.periods },
        { key: 'c', label: 'Lớp', w: '7%', text: r => r.c.name, cell: r => r.c.name },
        { key: 's', label: 'Trạng thái', w: '12%', text: r => stateOf(r)[0], cell: r => <span className={'pp-pill ' + stateOf(r)[1]}>{stateOf(r)[0]}</span> },
        { key: 'g', label: 'Ghi nhận', w: '17%', text: r => isDone(r) ? 'Đã dạy' : '', cell: markBtn },
      ]} />
    {open && <Drawer closeOnOutside title={open.title} onClose={() => setOpen(null)}><TopicContents topic={open} admin={false} /></Drawer>}
  </>
}

/** Tổng quan giáo viên › STEM tuần này (chốt 05/12): các bài STEM của lớp mình trong tuần này và 2 tuần trước,
 *  đã ghi nhận đã dạy hay chưa, học liệu đã ban hành chưa. Đọc giống Lịch dạy STEM của tôi (bản phân phối đã ban hành). */
export function useStemWeek(orgId: string | null, teacherId?: string | null) {
  const year = schoolYear()
  const [st, setSt] = useState<{ rows: { topic: string; topic_id: string; released: boolean; cls: string; week_from: number; week_to: number; done: boolean }[]; now: number; ready: boolean }>({ rows: [], now: 0, ready: false })
  useEffect(() => {
    if (!orgId) return
    let off = false
    ;(async () => {
      const [f, cl, w1, lp, tid] = await Promise.all([loadFrame(), supabase.from('classes').select('id, name, grade').eq('org_id', orgId),
        orgWeek1(orgId, year), loadLivePlans(year, orgId), myTeacherId(teacherId)])
      const t = tid
      const mine: ClassTracks = t ? await loadMyClassTracks(t) : new Map()
      const st0 = w1 ?? new Date(`${year.slice(0, 4)}-09-05T00:00:00`)
      const now = Math.floor((Date.now() - st0.getTime()) / (7 * 86400000)) + 1
      const taught = await loadOrgTaught(lp.list.map(x => x.plan.id))
      const sched = new Map(lp.list.map(x => [x.plan.grade, x]))
      const names = new Map(f.topics.map(x => [x.id, x.title])), rel = new Set(f.topics.filter(x => x.released).map(x => x.id))
      const rows: { topic: string; topic_id: string; released: boolean; cls: string; week_from: number; week_to: number; done: boolean }[] = []
      for (const c of ((cl.data ?? []) as Cls[]).filter(c => liveHas(sched.get(c.grade), c) && (!mine.size || mine.has(c.id)))) {
        const pl = sched.get(c.grade)!
        for (const it of pl.items) if (it.week_to >= now - 2 && it.week_from <= now && (!mine.size || teachesTrack(mine, c.id, it.track_code)))
          rows.push({ topic: names.get(it.topic_id) ?? '(chủ đề)', topic_id: it.topic_id, released: rel.has(it.topic_id), cls: c.name, week_from: it.week_from, week_to: it.week_to,
            done: taught.some(x => x.plan_id === pl.plan.id && x.class_id === c.id && itemKey(x) === itemKey(it)) })
      }
      rows.sort((x, y) => x.week_from - y.week_from || x.cls.localeCompare(y.cls, 'vi'))
      if (!off) setSt({ rows, now, ready: true })
    })()
    return () => { off = true }
  }, [orgId, teacherId])   // eslint-disable-line react-hooks/exhaustive-deps
  return st
}
