import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { trackLabel, TRACK_COLOR, type StemTrack } from '../../lib/stemTracks'
import type { ProgramTopic } from '../../lib/programFrame'
import { Drawer, FormActions } from '../../components/Drawer'
import { autoOrder, checkPlan, layout, PLAN_COLS, pkgTopics, planErr, savePlan, totalWeeks, type Plan, type PlanItem, type RestWeek, APPLY_NAME, loadSchoolPlans, type SchoolPlan } from './lib'
import type { Ctx } from './StdGrid'
import { PublishForm, type UsingSchool } from './Publish'
import { YearSelect } from '../../components/YearSelect'

// Chi tiết bản phân phối chuẩn (v249, v247, v248): thanh nút (Lưu nháp / Huỷ bên trái; Rải lại tự động, Phát hành, ⋯ bên phải),
// tên + thẻ trạng thái, dải tóm tắt, 3 tab. Lịch theo tuần có 3 dạng: Danh sách (cả 2 học kỳ, kéo ⋮⋮ để đổi thứ tự, đổi số tiết),
// Lịch (các loại chương trình là hàng, cả năm trên một hàng ngang), Bảng (HK1 và HK2 cạnh nhau). Bản đã phát hành chỉ xem.

type View = 'list' | 'cal'
type Tab = 'weeks' | 'schools' | 'history'
const STATUS: Record<Plan['status'], string> = { draft: 'Nháp', published: 'Đã phát hành', superseded: 'Đã thay thế' }
const metaOf = (p: Plan) => ({ name: p.name, note: p.note, weeks_hk1: p.weeks_hk1, weeks_hk2: p.weeks_hk2, periods_per_week: p.periods_per_week, rest_weeks: p.rest_weeks })
const fmt = (s: string | null) => s ? new Date(s).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }) : ''

export function PlanDetail({ id, ctx, admin, onBack, onOpen }: { id: string; ctx: Ctx; admin: boolean; onBack: () => void; onOpen: (id: string) => void }) {
  const [plan, setPlan] = useState<Plan | null>(null)
  const [items, setItems] = useState<PlanItem[]>([])
  const [versions, setVersions] = useState<Plan[]>([])
  const [dirty, setDirty] = useState(false)
  const [view, setView] = useState<View>('list')
  const [tab, setTab] = useState<Tab>('weeks')
  const [q, setQ] = useState('')
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [busy, setBusy] = useState(false)
  const [more, setMore] = useState(false)
  const [delAsk, setDelAsk] = useState(false)
  const [editMeta, setEditMeta] = useState(false)
  const [drag, setDrag] = useState<number | null>(null)
  const [schools, setSchools] = useState<(SchoolPlan & { name: string })[]>([])
  const [pubOpen, setPubOpen] = useState(false)
  const [copyOpen, setCopyOpen] = useState(false)
  const [copyYear, setCopyYear] = useState('')

  async function load() {
    const [p, i] = await Promise.all([
      supabase.from('ppct_plans').select(PLAN_COLS).eq('id', id).single(),
      supabase.from('ppct_plan_items').select('seq, track_code, slot, topic_id, periods, week_from, week_to').eq('plan_id', id).order('seq'),
    ])
    const err = p.error ?? i.error
    if (err) setMsg([planErr(err.message), true])
    const pl = p.data as Plan | null
    setPlan(pl); setItems((i.data ?? []) as PlanItem[]); setDirty(false)
    if (pl) {
      const v = await supabase.from('ppct_plans').select(PLAN_COLS).eq('package_id', pl.package_id).eq('grade', pl.grade).eq('school_year', pl.school_year).order('version', { ascending: false })
      setVersions((v.data ?? []) as Plan[])
      const sp = await loadSchoolPlans(pl.school_year, { package_id: pl.package_id, grade: pl.grade })
      const o = sp.length ? await supabase.from('organizations').select('id, name').in('id', [...new Set(sp.map(x => x.org_id))]) : { data: [] }
      const nm = new Map(((o.data ?? []) as { id: string; name: string }[]).map(x => [x.id, x.name]))
      setSchools(sp.map(x => ({ ...x, name: nm.get(x.org_id) ?? '(trường)' })).sort((a, b) => a.name.localeCompare(b.name, 'vi')))
    }
  }
  useEffect(() => { setMsg(null); load() }, [id])

  const pkg = ctx.packages.find(p => p.id === plan?.package_id)
  const topics = useMemo(() => plan ? pkgTopics(ctx.topics, ctx.items, plan.package_id, plan.grade, ctx.tracks) : [], [plan, ctx])
  const topicById = useMemo(() => new Map(ctx.topics.map(t => [t.id, t])), [ctx.topics])
  if (!plan) return <div className="pp"><button type="button" className="linkbtn" onClick={onBack}>‹ Phân phối theo gói</button>{msg && <p className="msg err">{msg[0]}</p>}</div>

  const edit = admin && plan.status === 'draft'
  const sorted = [...items].sort((a, b) => a.seq - b.seq)
  const chk = checkPlan(plan, items, topics)
  const W = totalWeeks(plan)
  const total = items.reduce((a, i) => a + i.periods, 0)
  const restOf = new Map(plan.rest_weeks.map(r => [r.week, r.label]))
  const relayout = (list: PlanItem[], p: Plan = plan) => layout(list.map(x => ({ track_code: x.track_code, slot: x.slot, topic_id: x.topic_id, periods: x.periods })), p)
  const change = (list: PlanItem[]) => { setItems(list); setDirty(true); setMsg(null) }
  const usedTracks = ctx.tracks.filter(t => items.some(i => i.track_code === t.code))
  const title = (i: PlanItem) => topicById.get(i.topic_id)?.title ?? '(chủ đề đã xoá)'

  function refill() {
    const per = new Map(items.map(i => [i.slot + '|' + i.topic_id, i.periods]))
    change(layout(autoOrder(topics, ctx.tracks).map(x => ({ track_code: x.track_code, slot: x.slot, topic_id: x.topic.id,
      periods: per.get(x.slot + '|' + x.topic.id) ?? Math.max(1, x.topic.periods || 1) })), plan!))
  }
  async function save() {
    setBusy(true)
    const e = await savePlan(plan!.id, metaOf(plan!), items)
    setBusy(false)
    if (e) return setMsg([e, true])
    await load(); setMsg(['Đã lưu bản nháp.', false])
  }
  async function publish() {
    if (!chk.ok) return setMsg(['Bản chưa hợp lệ, xem mục Kiểm tra trước khi phát hành.', true])
    setBusy(true)
    if (dirty) { const e = await savePlan(plan!.id, metaOf(plan!), items); if (e) { setBusy(false); return setMsg([e, true]) } }
    setBusy(false)
    if (dirty) await load()
    setPubOpen(true)
  }
  async function newVersion() {
    setBusy(true)
    const { data, error } = await supabase.rpc('ppct_plan_new_version', { p_plan: plan!.id })
    setBusy(false)
    if (error) return setMsg([planErr(error.message), true])
    onOpen(data as string)
  }
  async function copyTo() {
    if (!copyYear) return
    setBusy(true)
    const { data, error } = await supabase.rpc('ppct_plan_copy_year', { p_plan: plan!.id, p_year: copyYear })
    setBusy(false)
    if (error) return setMsg([planErr(error.message), true])
    setCopyOpen(false); onOpen(data as string)
  }
  async function del() {
    setBusy(true)
    const { error } = await supabase.from('ppct_plans').delete().eq('id', plan!.id).eq('status', 'draft')
    setBusy(false)
    if (error) return setMsg([planErr(error.message), true])
    onBack()
  }
  function drop(to: number) {
    if (drag == null || drag === to) return setDrag(null)
    const list = [...sorted]; const [x] = list.splice(drag, 1); list.splice(to, 0, x)
    setDrag(null); change(relayout(list))
  }

  // Lịch: dời các chủ đề đã chọn tới tuần `to` (chèn trước chủ đề đầu tiên bắt đầu từ tuần đó), hoặc đổi chỗ với chủ đề ngay trước / sau
  function moveSel(keys: Set<string>, to: number | 'up' | 'down') {
    const isK = (x: PlanItem) => keys.has(x.slot + '|' + x.topic_id)
    const pick = sorted.filter(isK), rest = sorted.filter(x => !isK(x))
    let at: number
    if (to === 'up') { const first = sorted.findIndex(isK); at = Math.max(0, rest.indexOf(sorted.slice(0, first).filter(x => !isK(x)).pop()!)) ; if (first <= 0) return }
    else if (to === 'down') { const lastK = sorted.length - 1 - [...sorted].reverse().findIndex(isK); const nx = sorted.slice(lastK + 1).find(x => !isK(x)); if (!nx) return; at = rest.indexOf(nx) + 1 }
    else { at = rest.findIndex(x => x.week_from >= to); if (at < 0) at = rest.length }
    const list = [...rest.slice(0, at), ...pick, ...rest.slice(at)]
    if (list.every((x, k) => x === sorted[k])) return
    change(relayout(list))
  }
  const usingThis = schools.filter(x => x.plan_id === plan.id).length
  const pendingThis = schools.filter(x => x.pending_plan_id === plan.id).length
  const verOf = (id: string | null) => versions.find(v => v.id === id)?.version
  const usingOld: UsingSchool[] = schools.filter(x => x.plan_id !== plan.id).map(x => ({ org_id: x.org_id, name: x.name, version: verOf(x.plan_id) ?? 0 }))
  const tags = <>
    <span className="pp-pill info">Chuẩn KDI</span>
    <span className={'pp-pill ' + (plan.status === 'published' ? 'ok' : plan.status === 'draft' ? 'warn' : 'muted')}>{STATUS[plan.status]} · v{plan.version}</span>
    {items.length > 0 && (chk.ok ? <span className="pp-pill ok">✓ Hợp lệ</span> : <span className="pp-pill bad">Chưa hợp lệ</span>)}
  </>

  return (
    <div className="pp pp-detail">
      <div className="pp-head">
        <button type="button" className="pdicon pp-back" onClick={onBack} title="Quay lại: Phân phối theo gói" aria-label="Quay lại: Phân phối theo gói">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg></button>
        <div className="pp-hname">
          <div className="pp-title"><h2>{plan.name}</h2>{tags}</div>
          <div className="sub pp-hsub">{pkg?.name ?? '—'} · Khối {plan.grade} · Năm học {plan.school_year} · <span className={dirty ? 'pp-unsaved' : undefined}>{dirty ? 'Có thay đổi chưa lưu' : 'Đã lưu lúc ' + fmt(plan.updated_at)}</span></div>
        </div>
        <span className="pp-sp" />
        <div className="pp-actions">
          {edit && <><button type="button" className="ghost" disabled={busy || !dirty} onClick={load}>Huỷ</button>
            <button type="button" className={dirty ? 'primary' : undefined} disabled={busy || !dirty} onClick={save}>Lưu nháp</button>
            <span className="pp-vsep" /></>}
          {edit && <button type="button" disabled={busy} onClick={refill}>Rải lại tự động</button>}
          {admin && plan.status !== 'draft' && <button type="button" disabled={busy} onClick={newVersion}>{versions.some(v => v.status === 'draft') ? 'Mở bản nháp mới' : 'Tạo phiên bản mới'}</button>}
          {edit && <button type="button" className="primary" disabled={busy} onClick={publish}>Phát hành</button>}
          {admin && <span className="pp-more">
            <button type="button" aria-label="Thêm thao tác" onClick={() => { setMore(m => !m); setDelAsk(false) }}>⋯</button>
            {more && <div className="pp-menu">
              {edit && <button type="button" onClick={() => { setMore(false); setEditMeta(true) }}>Sửa thông tin, tuần nghỉ</button>}
              <button type="button" onClick={() => { setMore(false); setCopyOpen(true) }}>Nhân bản sang năm học khác</button>
              {!edit ? null : !delAsk ? <button type="button" className="bad" onClick={() => setDelAsk(true)}>Xoá bản nháp</button>
                : <div className="pp-ask">Xoá bản nháp này? <button type="button" className="bad" onClick={del}>Xoá</button><button type="button" onClick={() => setDelAsk(false)}>Không</button></div>}
            </div>}
          </span>}
        </div>
      </div>
      {msg && <p className={'msg' + (msg[1] ? ' err' : ' ok')}>{msg[0]}</p>}
      <div className="pp-strip">
        <div><span>Gói</span><b>{pkg?.name ?? '—'}</b></div>
        <div><span>Khối</span><b>K{plan.grade}</b></div>
        <div><span>Năm học</span><b>{plan.school_year}</b></div>
        <div><span>Tuần học</span><b>{W}</b><i> · nghỉ {plan.rest_weeks.length}</i></div>
        <div><span>Chủ đề/ Dự án</span><b>{items.length}</b></div>
        <div><span>Tổng tiết</span><b>{total}</b><i> · {plan.periods_per_week} tiết/tuần</i></div>
        <div><span>Trường dùng</span><b>{usingThis}</b><i> · {plan.status === 'draft' ? 'chưa phát hành' : pendingThis ? `${pendingThis} trường chờ lên` : `cả chuỗi ${schools.length}`}</i></div>
      </div>
      <div className="pp-tabs" role="tablist">
        {([['weeks', 'Lịch theo tuần'], ['schools', `Trường đang dùng (${schools.length})`], ['history', 'Lịch sử phiên bản']] as [Tab, string][]).map(([k, l]) =>
          <button type="button" role="tab" key={k} aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>

      {tab === 'schools' && (!schools.length
        ? <p className="sub pp-empty">Chưa có trường nào dùng gói và khối này trong năm học. Khi KDI gán gói cho trường, hệ thống tự tạo bản phân phối của trường theo bản chuẩn đã phát hành mới nhất và hiện ở đây.</p>
        : <table className="table pp-tbl">
          <thead><tr><th>Trường</th><th>Đang dùng</th><th>Phiên bản mới chờ áp dụng</th><th>Cập nhật</th></tr></thead>
          <tbody>{schools.map(x => <tr key={x.id}>
            <td>{x.name}</td>
            <td><b>v{verOf(x.plan_id) ?? '?'}</b>{x.plan_id === plan.id && <span className="pp-pill info">bản đang xem</span>}</td>
            <td>{x.pending_plan_id ? <>v{verOf(x.pending_plan_id) ?? '?'} · {x.pending_mode === 'next_term' ? 'từ học kỳ sau' : 'chờ trường xác nhận'}{x.pending_deadline && ` · hạn ${new Date(x.pending_deadline).toLocaleDateString('vi-VN')}`}</> : <span className="sub">—</span>}</td>
            <td>{fmt(x.updated_at)}</td>
          </tr>)}</tbody>
        </table>)}
      {tab === 'history' && <table className="table pp-tbl">
        <thead><tr><th>Phiên bản</th><th>Trạng thái</th><th>Phát hành lúc</th><th>Cách áp dụng</th><th>Trường dùng</th><th>Sửa lần cuối</th><th /></tr></thead>
        <tbody>{versions.map(v => <tr key={v.id} className={v.id === plan.id ? 'pp-cur' : ''}>
          <td><b>v{v.version}</b></td><td>{STATUS[v.status]}</td><td>{fmt(v.published_at) || '—'}</td>
          <td>{v.apply_mode && v.version > 1 ? APPLY_NAME[v.apply_mode] + (v.apply_orgs?.length ? ` · ${v.apply_orgs.length} trường` : '') : '—'}</td>
          <td>{schools.filter(x => x.plan_id === v.id).length}</td><td>{fmt(v.updated_at)}</td>
          <td>{v.id === plan.id ? <span className="sub">Đang xem</span> : <button type="button" className="linkbtn" onClick={() => onOpen(v.id)}>Xem ›</button>}</td>
        </tr>)}</tbody>
      </table>}

      {tab === 'weeks' && <div className="pp-body">
        <div className="pp-main">
          <div className="pp-vbar">
            {([['list', '☰ Danh sách'], ['cal', '▦ Lịch']] as [View, string][]).map(([k, l]) =>
              <button type="button" key={k} className={'pp-v' + (view === k ? ' on' : '')} onClick={() => setView(k)}>{l}</button>)}
            {view === 'list' && <input className="pp-search sm" placeholder="Tìm chủ đề..." value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm chủ đề" />}
            <span className="pp-sp" />
            {usedTracks.map(t => <span key={t.code} className="pp-lg"><i style={{ background: TRACK_COLOR[t.code] }} />{t.name}</span>)}
          </div>
          {!items.length && <p className="sub pp-empty">Bản chưa có chủ đề nào.{edit && ' Bấm "Rải lại tự động" để xếp chủ đề của gói vào tuần.'}</p>}
          {items.length > 0 && view === 'list' && <ListView plan={plan} items={sorted} restOf={restOf} title={title} q={q.trim().toLowerCase()} edit={edit} tracks={ctx.tracks}
            drag={drag} setDrag={setDrag} drop={drop} topicById={topicById}
            setPeriods={(k, n) => change(relayout(sorted.map((x, j) => j === k ? { ...x, periods: n } : x)))} />}
          {items.length > 0 && view === 'cal' && <CalView plan={plan} items={sorted} restOf={restOf} title={title} tracks={usedTracks} edit={edit} onMove={moveSel} />}
        </div>
        <aside className="pp-side">
          <section className="panel"><h4>Kiểm tra trước khi phát hành</h4>
            {chk.checks.map(([ok, l, v]) => <div key={l} className={'pp-chkrow' + (ok ? '' : ' bad')}><span>{ok ? '✓' : '✗'} {l}</span><b>{v}</b></div>)}
            {chk.extra > 0 && <p className="sub">{chk.extra} chủ đề không còn trong gói. Bấm "Rải lại tự động" để cập nhật theo gói.</p>}
          </section>
          <section className="panel"><h4>Phân bổ theo loại</h4>
            <div className="pp-mix">{usedTracks.map(t => <i key={t.code} style={{ background: TRACK_COLOR[t.code], flex: items.filter(i => i.track_code === t.code).reduce((a, i) => a + i.periods, 0) }} />)}</div>
            {usedTracks.map(t => { const l = items.filter(i => i.track_code === t.code)
              return <div key={t.code} className="pp-chkrow"><span>{t.name}</span><b>{l.length} chủ đề · {l.reduce((a, i) => a + i.periods, 0)} tiết</b></div> })}
          </section>
          {edit && <section className="panel"><h4>Cách sửa</h4><ul className="pp-help">
            <li>Danh sách: kéo ⋮⋮ để đổi thứ tự chủ đề, các tuần tự xếp lại.</li>
            <li>Lịch: bấm chọn một hay nhiều ô (Shift, Ctrl), cầm kéo sang tuần khác.</li>
            <li>Đổi số tiết của một chủ đề ở cột Số tiết.</li>
            <li>"Rải lại tự động" xếp lại toàn bộ theo gói.</li>
            <li>Chủ đề loại "Trường chọn": trường không chọn thì tự bỏ, lịch dồn lên.</li>
          </ul></section>}
          <section className="panel"><h4>Ghi chú</h4>
            {edit ? <textarea rows={3} value={plan.note} placeholder="Mục tiêu, lưu ý cho trường..." onChange={e => { setPlan({ ...plan, note: e.target.value }); setDirty(true) }} />
              : <p className="sub">{plan.note || 'Chưa có ghi chú'}</p>}
          </section>
        </aside>
      </div>}
      {pubOpen && <Drawer title={`Phát hành ${plan.name} · v${plan.version}`} closeOnOutside={false} onClose={() => setPubOpen(false)}>
        <PublishForm plans={[plan]} schools={versions.some(v => v.id !== plan.id && v.status !== 'draft') ? usingOld : undefined}
          onCancel={() => setPubOpen(false)} onDone={m => { setPubOpen(false); load().then(() => setMsg([m, false])) }} />
      </Drawer>}
      {copyOpen && <Drawer title="Nhân bản sang năm học khác" closeOnOutside={false} onClose={() => setCopyOpen(false)}>
        <div className="pp-form">
          <FormActions><button type="button" className="primary" disabled={busy || !copyYear || copyYear === plan.school_year} onClick={copyTo}>Nhân bản</button>
            <button type="button" onClick={() => setCopyOpen(false)}>Huỷ</button></FormActions>
          <p>Chép <b>{plan.name} v{plan.version}</b> thành bản nháp của năm học khác (dùng khi phát hành "Từ năm học sau").</p>
          <label className="field">Năm học<YearSelect value={copyYear} onChange={setCopyYear} emptyLabel="Chọn năm học" /></label>
        </div>
      </Drawer>}
      {editMeta && <Drawer title="Sửa thông tin bản phân phối" closeOnOutside={false} onClose={() => setEditMeta(false)}>
        <MetaForm plan={plan} onCancel={() => setEditMeta(false)} onDone={p => { setPlan(p); change(relayout(sorted, p)); setEditMeta(false) }} />
      </Drawer>}
    </div>
  )
}

type VP = { plan: Plan; items: PlanItem[]; restOf: Map<number, string>; title: (i: PlanItem) => string }
const isPick = (tracks: StemTrack[], code: string) => !!(tracks.find(t => t.code === code) as (StemTrack & { school_pick_topics?: boolean }) | undefined)?.school_pick_topics
const chip = (code: string) => <span className="progchip" style={{ background: TRACK_COLOR[code], color: '#fff' }}>{trackLabel(code)}</span>
const wkLabel = (i: PlanItem) => i.week_from === i.week_to ? `Tuần ${i.week_from}` : `Tuần ${i.week_from}–${i.week_to}`

function ListView({ plan, items, restOf, title, q, edit, tracks, drag, setDrag, drop, setPeriods, topicById }: VP & {
  q: string; edit: boolean; tracks: StemTrack[]; drag: number | null; setDrag: (k: number | null) => void; drop: (k: number) => void
  setPeriods: (k: number, n: number) => void; topicById: Map<string, ProgramTopic>
}) {
  const W = totalWeeks(plan)
  const covered = new Set<number>(); items.forEach(i => { for (let w = i.week_from; w <= i.week_to; w++) covered.add(w) })
  const startAt = new Map<number, number[]>(); items.forEach((i, k) => startAt.set(i.week_from, [...(startAt.get(i.week_from) ?? []), k]))
  const last = Math.max(W, ...items.map(i => i.week_to))
  const hk = (n: 1 | 2) => { const l = items.filter(i => n === 1 ? i.week_from <= plan.weeks_hk1 : i.week_from > plan.weeks_hk1)
    return <tr className="pp-hk"><td colSpan={7}><b>Học kỳ {n} · tuần {n === 1 ? `1–${plan.weeks_hk1}` : `${plan.weeks_hk1 + 1}–${W}`}</b> <span>· {l.length} chủ đề · {l.reduce((a, i) => a + i.periods, 0)} tiết</span></td></tr> }
  const rows: React.ReactNode[] = [<Fragment key="h1">{hk(1)}</Fragment>]
  for (let w = 1; w <= last; w++) {
    if (w === plan.weeks_hk1 + 1) rows.push(<Fragment key="h2">{hk(2)}</Fragment>)
    if (restOf.has(w)) { rows.push(<tr key={'r' + w} className="pp-rest"><td /><td>Tuần {w}</td><td colSpan={5}>⛔ Tuần nghỉ chung · {restOf.get(w)}</td></tr>); continue }
    const ks = startAt.get(w) ?? []
    if (!ks.length && !covered.has(w)) { if (!q) rows.push(<tr key={'e' + w} className="pp-gap"><td /><td>Tuần {w}</td><td /><td colSpan={4} className="sub">Trống</td></tr>); continue }
    for (const k of ks) {
      const i = items[k]; const t = title(i)
      if (q && !t.toLowerCase().includes(q)) continue
      rows.push(<tr key={i.slot + i.topic_id} className={(drag === k ? 'pp-drag ' : '') + (w > W ? 'pp-over' : '')} draggable={edit}
        onDragStart={() => setDrag(k)} onDragOver={e => e.preventDefault()} onDrop={() => drop(k)} onDragEnd={() => setDrag(null)}>
        <td className="pp-hdl">{edit ? '⋮⋮' : ''}</td>
        <td><b>{wkLabel(i)}</b></td><td>{i.seq}</td><td>{t}</td>
        <td>{chip(i.track_code)}{isPick(tracks, i.track_code) && <span className="pp-pill warn">Trường chọn</span>}</td>
        <td>{edit ? <select value={i.periods} aria-label="Số tiết" onChange={e => setPeriods(k, +e.target.value)}>
          {[...new Set([1, 2, 3, 4, 5, 6, 8, 10, 12, i.periods, topicById.get(i.topic_id)?.periods ?? 1])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{n}</option>)}
        </select> : i.periods}</td>
        <td className="sub">{w > W ? 'Vượt số tuần' : ''}</td>
      </tr>)
    }
  }
  return <div className="tablewrap"><table className="table pp-list">
    <thead><tr><th style={{ width: 28 }} /><th style={{ width: 110 }}>Tuần</th><th style={{ width: 40 }}>#</th><th>Chủ đề/ Dự án</th><th style={{ width: 200 }}>Loại</th><th style={{ width: 80 }}>Số tiết</th><th style={{ width: 100 }} /></tr></thead>
    <tbody>{rows}</tbody></table></div>
}

const keyOf = (i: PlanItem) => i.slot + '|' + i.topic_id
/** Lịch theo tuần (v293): mỗi ô ghi số thứ tự + số tiết (chủ đề dài ghi thêm tên), chú thích số bên dưới.
 *  Bản nháp: bấm chọn (Shift: chọn liền nhau, Ctrl: chọn thêm), kéo khối đã chọn thả vào tuần khác hoặc Lùi / Tiến; các chủ đề sau tự dồn. */
function CalView({ plan, items, restOf, title, tracks, edit, onMove }: VP & { tracks: StemTrack[]; edit?: boolean; onMove?: (keys: Set<string>, to: number | 'up' | 'down') => void }) {
  const W = Math.max(totalWeeks(plan), ...items.map(i => i.week_to))
  const cols = `150px repeat(${W}, minmax(22px, 1fr))`
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [anchor, setAnchor] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const grid = useRef<HTMLDivElement>(null)
  const ids = new Set(items.map(keyOf))
  const picked = new Set([...sel].filter(k => ids.has(k)))
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setSel(new Set()) }
    document.addEventListener('keydown', esc); return () => document.removeEventListener('keydown', esc)
  }, [])
  const click = (i: PlanItem, e: React.MouseEvent) => {
    if (!edit) return
    const k = keyOf(i), n = items.indexOf(i)
    if (e.shiftKey && anchor != null) { const [a, b] = [Math.min(anchor, n), Math.max(anchor, n)]; setSel(new Set([...picked, ...items.slice(a, b + 1).map(keyOf)])); return }
    setAnchor(n)
    if (e.ctrlKey || e.metaKey) { const x = new Set(picked); x.has(k) ? x.delete(k) : x.add(k); setSel(x); return }
    setSel(picked.size === 1 && picked.has(k) ? new Set() : new Set([k]))
  }
  // Tuần dưới con trỏ khi kéo: theo các ô số tuần ở đầu lịch
  const weekAt = (x: number) => { const ws = grid.current?.querySelectorAll<HTMLElement>('.pp-cal-w') ?? []
    for (let k = 0; k < ws.length; k++) { const r = ws[k].getBoundingClientRect(); if (x >= r.left - 1 && x <= r.right + 1) return k + 1 } return null }
  const nums = items.filter(i => picked.has(keyOf(i))).map(i => i.seq)
  return <>
    {edit && picked.size > 0 && <div className="pp-calsel">
      <b title={`Số ${nums.join(', ')}`}>Đã chọn {picked.size} chủ đề</b><small className="sub">Kéo sang tuần khác hoặc</small>
      <button type="button" title="Đổi chỗ với chủ đề ngay trước" onClick={() => onMove?.(picked, 'up')}>← Lùi lên trước</button>
      <button type="button" title="Đổi chỗ với chủ đề ngay sau" onClick={() => onMove?.(picked, 'down')}>Tiến ra sau →</button>
      <span className="pp-sp" /><button type="button" className="linkbtn" onClick={() => setSel(new Set())}>Bỏ chọn</button></div>}
    {edit && !picked.size && <p className="sub pp-calhint">Bấm một ô để chọn (Shift + bấm: chọn liền nhau, Ctrl + bấm: chọn thêm), rồi cầm kéo sang tuần khác.</p>}
    <div ref={grid} className="pp-cal" style={{ gridTemplateColumns: cols }}
      onDragOver={e => { if (!edit) return; e.preventDefault(); const w = weekAt(e.clientX); if (w !== over) setOver(w) }}
      onDragLeave={e => { if (!grid.current?.contains(e.relatedTarget as Node)) setOver(null) }}
      onDrop={e => { e.preventDefault(); const w = weekAt(e.clientX); setOver(null); if (w && picked.size) onMove?.(picked, w) }}>
      <div className="pp-cal-h" />
      <div className="pp-cal-hk" style={{ gridColumn: `2 / ${plan.weeks_hk1 + 2}` }}>Học kỳ 1</div>
      <div className="pp-cal-hk two" style={{ gridColumn: `${plan.weeks_hk1 + 2} / ${W + 2}` }}>Học kỳ 2</div>
      <div className="pp-cal-h" style={{ gridRow: 2 }} />
      {Array.from({ length: W }, (_, k) => <div key={k} className={'pp-cal-w' + (restOf.has(k + 1) ? ' rest' : '') + (over === k + 1 ? ' over' : '')} title={restOf.get(k + 1)}>{k + 1}</div>)}
      {over != null && <div className="pp-cal-drop" style={{ gridRow: `3 / ${tracks.length + 3}`, gridColumn: over + 1 }}><span>Thả vào tuần {over}</span></div>}
      {tracks.map((t, r) => <Fragment key={t.code}>
        <div className="pp-cal-t" style={{ gridRow: r + 3 }}>{chip(t.code)}<span>{t.name}</span></div>
        {[...restOf.keys()].filter(w => w <= W).map(w => <div key={'r' + w} className="pp-cal-rest" style={{ gridRow: r + 3, gridColumn: w + 1 }} />)}
        {items.filter(i => i.track_code === t.code).map(i => { const k = keyOf(i), span = i.week_to - i.week_from + 1
          return <div key={k} className={'pp-cal-b' + (picked.has(k) ? ' on' : '') + (edit ? ' mv' : '')} title={`${i.seq}. ${title(i)} · ${wkLabel(i)} · ${i.periods} tiết`}
            draggable={edit} onClick={e => click(i, e)}
            onDragStart={e => { if (!picked.has(k)) { setSel(new Set([k])); setAnchor(items.indexOf(i)) } e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', k) }}
            onDragEnd={() => setOver(null)}
            style={{ gridRow: r + 3, gridColumn: `${i.week_from + 1} / ${i.week_to + 2}`, background: TRACK_COLOR[t.code] }}>
            <b>{i.seq}{span >= 3 ? ' · ' + title(i) : ''}</b><small>{i.periods} tiết</small></div> })}
      </Fragment>)}
    </div>
    <h4 className="pp-calkh">Chú thích số trên lịch</h4>
    <ul className="pp-calkey">{items.map(i => <li key={keyOf(i)} className={picked.has(keyOf(i)) ? 'on' : undefined}>
      <b style={{ background: TRACK_COLOR[i.track_code] }}>{i.seq}</b><span>{title(i)}</span><small>{wkLabel(i)}</small></li>)}</ul>
  </>
}
function MetaForm({ plan, onCancel, onDone }: { plan: Plan; onCancel: () => void; onDone: (p: Plan) => void }) {
  const [p, setP] = useState(plan)
  const [w, setW] = useState('')
  const [l, setL] = useState('')
  const [err, setErr] = useState('')
  const num = (v: string, lo: number, hi: number) => Math.max(lo, Math.min(hi, +v || lo))
  function add() {
    const n = Number(w)
    if (!n || n < 1 || n > totalWeeks(p)) return setErr(`Tuần nghỉ phải từ 1 đến ${totalWeeks(p)}.`)
    setErr(''); setP({ ...p, rest_weeks: [...p.rest_weeks.filter(r => r.week !== n), { week: n, label: l.trim() || 'Nghỉ' } as RestWeek].sort((a, b) => a.week - b.week) }); setW(''); setL('')
  }
  return <div className="pp-form">
    <FormActions>
      <button type="button" className="primary" onClick={() => p.name.trim() ? onDone({ ...p, name: p.name.trim(), rest_weeks: p.rest_weeks.filter(r => r.week <= totalWeeks(p)) }) : setErr('Nhập tên bản.')}>Áp dụng và xếp lại tuần</button>
      <button type="button" onClick={onCancel}>Huỷ</button>
    </FormActions>
    {err && <p className="msg err">{err}</p>}
    <p className="sub">Thay đổi áp dụng vào bản nháp; bấm Lưu nháp để lưu.</p>
    <div className="pp-f2">
      <label className="field">Tên bản *<input value={p.name} maxLength={120} onChange={e => setP({ ...p, name: e.target.value })} /></label>
      <label className="field">Số tiết mỗi tuần<select value={p.periods_per_week} onChange={e => setP({ ...p, periods_per_week: +e.target.value })}>{[1, 2, 3, 4, 5, 6].map(n => <option key={n}>{n}</option>)}</select></label>
      <label className="field">Số tuần học kỳ 1<input type="number" value={p.weeks_hk1} onChange={e => setP({ ...p, weeks_hk1: num(e.target.value, 1, 30) })} /></label>
      <label className="field">Số tuần học kỳ 2<input type="number" value={p.weeks_hk2} onChange={e => setP({ ...p, weeks_hk2: num(e.target.value, 1, 30) })} /></label>
    </div>
    <div className="field">Tuần nghỉ chung
      <div className="pp-chips">{p.rest_weeks.map(r => <span key={r.week} className="pp-chip">Tuần {r.week} · {r.label}
        <button type="button" aria-label={`Bỏ tuần ${r.week}`} onClick={() => setP({ ...p, rest_weeks: p.rest_weeks.filter(x => x.week !== r.week) })}>×</button></span>)}</div>
      <div className="pp-addrest">
        <input type="number" placeholder="Tuần" value={w} onChange={e => setW(e.target.value)} aria-label="Tuần nghỉ" />
        <input placeholder="Lý do (VD Thi HK1)" value={l} onChange={e => setL(e.target.value)} aria-label="Lý do nghỉ" />
        <button type="button" className="linkbtn" onClick={add}>+ Thêm</button>
      </div>
    </div>
  </div>
}
