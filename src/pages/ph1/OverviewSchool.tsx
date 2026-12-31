// Tổng quan chương trình của trường (BGH / quản trị trường), chốt 04/12.
// Một trường: gói đang dùng, từng khối (chủ đề, phân phối, tiến độ), việc cần làm, tiến độ theo tuần, theo lớp, chủ đề sắp dạy.
// Dữ liệu dùng chung với Tổng quan KDI (useSchoolStatus, RLS chỉ trả trường của mình) + ph1_progress_classes (188).
import { byTeacher, needTrain, useTeacherReady } from '../ppct/TeacherReady'
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { DataTable } from '../../components/DataTable'
import { MultiSelect } from '../../components/MultiSelect'
import { BarRows, DashCard, Progress, StatTiles, WeekChart, progressTone } from '../../components/Dash'
import { EXPIRE_DAYS, currentYear, daysLeft, kRange, termShort, useYears, yearLabel } from '../../lib/schoolPackages'
import { fmtDay, ORG_STATUS } from '../ppct/org'
import { PPCT_OPEN } from '../ppct/openTarget'
import { BEHIND, SOON_WEEKS, pct, useSchoolStatus, type GradeStatus } from './status'
import { PubPill, pubText } from '../../lib/topicParts'
import { TRACK_COLOR, trackLabel, useStemTracks } from '../../lib/stemTracks'
import { trackName } from '../../lib/stemTracks'
import { TrackName } from '../../components/TrackName'

import { ClassDrawerLoader } from '../ppct/ClassProgress'
import { GradeTopics, byWeek, missRows, weekText, type TopicRow } from './GradeTopics'

type Cls = { plan_id: string; grade: number; class_id: string; class_name: string; week_now: number | null; total: number; planned: number; taught: number; last_at: string | null; last_by: string | null }
const DAY = 86400000
const wk = weekText

export function Ph1OverviewSchool({ go }: { go?: (page: string) => void }) {
  const [year, setYear] = useState(currentYear())
  const years = useYears(year)
  const { schools, loaded, ready, msg, weeks, pkgColor, pkgName, rows, topics } = useSchoolStatus(year)
  const [view, setView] = useState<{ grade: number } | { topic: string } | 'missing' | null>(null)   // ngăn xem chi tiết (chốt 08/12)
  const [cls, setCls] = useState<Cls[]>([])
  useEffect(() => { supabase.rpc('ph1_progress_classes', { p_year: year }).then(({ data, error }) => setCls(error ? [] : (data ?? []) as Cls[])) }, [year])
  // Lọc như Tổng quan KDI (chốt 04/12): bấm khối, lớp, ô số, việc cần làm để lọc cả màn; bấm lại để bỏ
  const [fGrade, setFGrade] = useState<string[]>([])
  const [fClass, setFClass] = useState<string[]>([])
  const [clsOpen, setClsOpen] = useState<string | null>(null)   // ngăn lớp đang dạy tới đâu (nút ›, chốt 16/12)
  const tog = (set: (f: (v: string[]) => string[]) => void, k: string) => set(v => v.includes(k) ? v.filter(x => x !== k) : [...v, k])
  const setOnly = (set: (v: string[]) => void, cur: string[], ks: string[]) => set(cur.length === ks.length && ks.every(k => cur.includes(k)) ? [] : ks)

  const s = schools[0]
  const gsAll = s?.gs ?? []
  const clsOn = cls.filter(c => fClass.includes(c.class_id))
  const gradeOn = (g: number) => (!fGrade.length || fGrade.includes(String(g))) && (!clsOn.length || clsOn.some(c => c.grade === g))
  const gs = gsAll.filter(g => gradeOn(g.grade))
  const clGrade = cls.filter(c => gradeOn(c.grade))          // lớp của các khối đang xem (để bấm chọn)
  const cl = clsOn.length ? clsOn : clGrade                   // lớp đang tính số
  const filtered = fGrade.length + fClass.length > 0
  // Tiết theo loại chương trình (188): tổng tiết cả năm, kế hoạch tới tuần này, đã ghi nhận đã dạy; theo khối / lớp đang lọc
  useStemTracks()
  const [trk, setTrk] = useState<{ track_code: string; total: number; planned: number; taught: number }[]>([])
  useEffect(() => {
    let off = false
    supabase.rpc('ph1_progress_tracks', { p_year: year, p_grades: fGrade.map(Number), p_classes: fClass })
      .then(({ data, error }) => { if (!off) setTrk(error ? [] : (data ?? []) as typeof trk) })
    return () => { off = true }
  }, [year, fGrade.join(), fClass.join()])   // eslint-disable-line react-hooks/exhaustive-deps
  const [wks, setWks] = useState<{ week: number; planned: number; taught: number }[] | null>(null)
  useEffect(() => {
    if (!filtered) return setWks(null)
    let off = false
    supabase.rpc('ph1_progress_weeks', { p_year: year, p_grades: fGrade.map(Number), p_classes: fClass })
      .then(({ data, error }) => { if (!off) setWks(error ? null : (data ?? []) as typeof weeks) })
    return () => { off = true }
  }, [year, filtered, fGrade.join(), fClass.join()])   // eslint-disable-line react-hooks/exhaustive-deps
  const mine = rows.filter(r => r.sp_id && r.org_id === s?.org_id && !r.stop_reason)

  const openPpct = () => { try { if (s) sessionStorage.setItem(PPCT_OPEN, JSON.stringify({ org: s.org_id, year })) } catch { /* bỏ qua */ } go?.('Phân phối chương trình') }
  const sum = (k: 'total' | 'planned' | 'taught') => clsOn.length ? clsOn.reduce((a, c) => a + c[k], 0) : gs.reduce((a, g) => a + g[k], 0)
  const T = sum('total'), P = sum('planned'), D = sum('taught')
  const ban = gs.filter(g => g.status === 'approved').length
  const slow = cl.filter(c => c.total && pct(c.planned - c.taught, c.total) > BEHIND)
  const quiet = cl.filter(c => c.total && c.planned > 0 && (!c.last_at || Date.now() - new Date(c.last_at).getTime() > 14 * DAY))

  // 227: giáo viên dạy các khối, lớp đang xem mà chưa đạt chuẩn
  const tRows = useTeacherReady(s?.org_id, year)
  const lackT = byTeacher((tRows ?? []).filter(r => gradeOn(r.grade) && (!clsOn.length || clsOn.some(c => c.class_id === r.class_id)) && needTrain(r.state)))

  // Việc cần làm: mỗi việc một dòng, có nút đi tới màn làm việc đó
  const todo = useMemo(() => {
    const t: { tone: 'bad' | 'warn'; text: string; act?: [string, () => void]; grades?: number[]; classes?: string[] }[] = []
    const by = (st: GradeStatus['status']) => gs.filter(g => g.status === st).map(g => 'K' + g.grade)
    const gOf = (st: GradeStatus['status']) => gs.filter(g => g.status === st).map(g => g.grade)
    const empty = gs.filter(g => !g.topics).map(g => 'K' + g.grade)
    if (empty.length) t.push({ tone: 'bad', text: `Gán chủ đề, học phần: ${empty.join(', ')}`, act: ['Gán chủ đề', () => go?.('Chương trình giáo dục')], grades: gs.filter(g => !g.topics).map(g => g.grade) })
    if (s && !s.hasCal) t.push({ tone: 'bad', text: 'Thiết lập lịch năm học', act: ['Mở lịch', () => go?.('Năm học & học kỳ')] })
    if (by('none').length) t.push({ tone: 'bad', text: `Tạo phân phối: ${by('none').join(', ')}`, act: ['Tạo phân phối', openPpct], grades: gOf('none') })
    if (by('rejected').length) t.push({ tone: 'bad', text: `Sửa phân phối bị trả lại: ${by('rejected').join(', ')}`, act: ['Mở phân phối', openPpct], grades: gOf('rejected') })
    if (by('draft').length) t.push({ tone: 'warn', text: `Gửi duyệt phân phối đang soạn: ${by('draft').join(', ')}`, act: ['Mở phân phối', openPpct], grades: gOf('draft') })
    if (by('pending').length) t.push({ tone: 'warn', text: `Chờ KDI duyệt: ${by('pending').join(', ')}`, grades: gOf('pending') })
    if (slow.length) t.push({ tone: 'bad', text: `${slow.length} lớp dạy chậm: ${slow.slice(0, 4).map(c => c.class_name).join(', ')}${slow.length > 4 ? '…' : ''}`, classes: slow.map(c => c.class_id) })
    if (quiet.length) t.push({ tone: 'warn', text: `${quiet.length} lớp chưa ghi nhận đã dạy 2 tuần: ${quiet.slice(0, 4).map(c => c.class_name).join(', ')}${quiet.length > 4 ? '…' : ''}`, classes: quiet.map(c => c.class_id) })
    if (lackT.length) t.push({ tone: 'warn', text: `${lackT.length} giáo viên chưa đạt chuẩn: ${lackT.slice(0, 3).map(x => x.name).join(', ')}${lackT.length > 3 ? '…' : ''}`, act: ['Xem', openPpct], grades: [...new Set(lackT.flatMap(x => x.rows.map(r => r.grade)))] })
    const miss = gs.reduce((a, g) => a + g.missing, 0)
    if (miss) t.push({ tone: 'warn', text: `${miss} chủ đề ${SOON_WEEKS} tuần tới chưa ban hành học liệu (KDI đang soạn)`, act: ['Xem chủ đề', () => setView('missing')] })
    return t
  }, [gs.map(g => g.grade + g.status + g.topics + ':' + g.missing).join(), s, slow.length, quiet.length, lackT.length])   // eslint-disable-line react-hooks/exhaustive-deps

  const dim = (g: number) => !filtered ? '' : gradeOn(g) ? 'dash-on' : 'dash-dim'
  const nowWeek = Math.max(1, s?.week ?? 1)
  const W = wks ?? weeks
  // Số tuần của năm học: tuần cuối có tiết trong phân phối đã ban hành (chưa có thì 35)
  const totalWeeks = Math.max(nowWeek, ...W.filter(w => w.planned > 0).map(w => w.week), W.some(w => w.planned > 0) ? 0 : 35)
  const cum = (k: 'planned' | 'taught') => { let a = 0; return Array.from({ length: k === 'planned' ? totalWeeks : nowWeek }, (_, i) => { a += W.find(w => w.week === i + 1)?.[k] ?? 0; return pct(a, T) }) }
  const next = gs.flatMap(g => g.next.map(n => ({ ...n, grade: g.grade, key: g.grade + ':' + n.topic_id })))

  // Ngăn xem chi tiết: chủ đề của một khối, chủ đề sắp dạy chưa ban hành học liệu, hoặc một chủ đề
  const rowsOf = (g: GradeStatus): TopicRow[] => g.list.map(t => { const it = g.items.find(i => i.topic_id === t.topic.id && i.slot === t.slot)
    return { key: `${g.grade}:${t.track_code}:${t.slot}:${t.topic.id}`, grade: g.grade, topic: t.topic, track_code: t.track_code, week_from: it?.week_from ?? null, week_to: it?.week_to ?? null } })
  const vg = view && typeof view === 'object' && 'grade' in view ? gsAll.find(g => g.grade === view.grade) : undefined
  const vt = view && typeof view === 'object' && 'topic' in view ? topics.find(t => t.id === view.topic) : undefined
  const drawer = vg ? <GradeTopics title={`Khối ${vg.grade} · ${pkgName(vg.package_id)} · ${vg.topics} chủ đề`} rows={rowsOf(vg)} onClose={() => setView(null)}
      actions={<button type="button" onClick={openPpct}>{vg.status === 'none' ? 'Tạo phân phối' : 'Mở phân phối'}</button>} />
    : vt ? <GradeTopics title={vt.title} rows={[]} one={vt} onClose={() => setView(null)} />
    : view === 'missing' ? <GradeTopics title={`Chủ đề ${SOON_WEEKS} tuần tới chưa ban hành học liệu`} showGrade missing onClose={() => setView(null)}
        rows={gs.flatMap(g => missRows(g, topics, nowWeek)).sort(byWeek)} /> : null

  const C_DONE = 'var(--primary)', C_DUE = '#f59e0b', C_LEFT = '#e2e8f0'
  const ends = mine.map(r => daysLeft(r)).filter(d => d <= EXPIRE_DAYS)   // chỉ nhắc khi sắp hết hạn

  if (loaded && !s) return <div className="dash"><p className="sub">Trường chưa có gói STEM nào đang dùng trong năm học {yearLabel(year)}.</p></div>
  return <div className="dash">
    <div className="dash-flt">
      <select value={year} onChange={e => setYear(e.target.value)} aria-label="Năm học">{years.map(y => <option key={y} value={y}>Năm học {yearLabel(y)}</option>)}</select>
      <MultiSelect value={fGrade} onChange={setFGrade} options={gsAll.map(g => [String(g.grade), 'Khối ' + g.grade] as [string, string])} placeholder="Khối" ariaLabel="Khối" compact />
      <MultiSelect value={fClass} onChange={setFClass} options={clGrade.map(c => [c.class_id, c.class_name] as [string, string])} placeholder="Lớp" ariaLabel="Lớp" compact />
      {filtered && <button type="button" className="linkbtn" onClick={() => { setFGrade([]); setFClass([]) }}>Bỏ lọc</button>}
    </div>
    {msg && <p className="warnline">{msg}</p>}
    {!ready ? <p className="sub">Đang tải…</p> : <>
    <StatTiles items={[
      { label: 'Gói đang dùng', value: s ? s.pkgs.map(pkgName).join(', ') : '…', unit: s ? kRange(s.grades) : '',
        sub: mine.length ? `${termShort(mine[0])}${ends.length ? ` · còn ${Math.min(...ends)} ngày` : ''}` : undefined },
      { label: 'Đã gán chủ đề', onClick: gs.some(g => !g.topics) ? () => setOnly(setFGrade, fGrade, gs.filter(g => !g.topics).map(g => String(g.grade))) : undefined, value: `${gs.filter(g => g.topics).length}/${gs.length}`, unit: 'khối', tone: gs.some(g => !g.topics) ? 'bad' : undefined },
      { label: 'Phân phối ban hành', onClick: ban < gs.length ? () => setOnly(setFGrade, fGrade, gs.filter(g => g.status !== 'approved').map(g => String(g.grade))) : undefined, value: `${ban}/${gs.length}`, unit: 'khối', tone: ban < gs.length ? 'warn' : 'good',
        sub: ban < gs.length ? `${gs.length - ban} khối chưa ban hành` : 'đủ các khối' },
      { label: 'Tiến độ dạy', ring: T ? { pct: pct(D, T), plan: pct(P, T) } : null, value: T ? `${pct(D, T)}%` : '—', unit: T ? `/ kế hoạch ${pct(P, T)}%` : '', tone: T ? progressTone(pct(D, T), pct(P, T)) : undefined,
        sub: T ? (P > D ? `chậm ${pct(P - D, T)}%` : 'đúng tiến độ') : 'chưa có bản ban hành' },
      { label: 'Lớp dạy chậm', onClick: slow.length ? () => setOnly(setFClass, fClass, slow.map(c => c.class_id)) : undefined, value: cl.length ? `${slow.length}/${cl.length}` : '—', unit: 'lớp', tone: slow.length ? 'bad' : undefined, sub: quiet.length ? `${quiet.length} lớp 2 tuần chưa ghi nhận` : undefined },
      { label: 'Việc cần làm', value: todo.length, unit: 'việc', tone: todo.some(t => t.tone === 'bad') ? 'bad' : todo.length ? 'warn' : 'good' },
    ]} />

    <div className="dash-row" style={{ gridTemplateColumns: '1.35fr 1.15fr 1fr' }}>
      <DashCard title="Theo khối" info="Mỗi khối: gói, số chủ đề đã gán, trạng thái phân phối, tiến độ dạy (vạch đứng: kế hoạch tới tuần này). Bấm một khối để xem các chủ đề của khối; bấm trạng thái phân phối để mở Phân phối chương trình. Lọc cả màn theo khối bằng ô Khối ở trên.">
        <DataTable id="ph1-school-grades" className="ttwrap" fitCols simple noFoot noTools rows={gsAll} rowKey={g => String(g.grade)} noun="khối" onRow={g => setView({ grade: g.grade })}
          cols={[
            { key: 'g', label: 'Khối', fixed: true, w: '9%', text: g => 'K' + g.grade, cell: g => <b className={dim(g.grade)}>K{g.grade}</b> },
            { key: 'p', label: 'Gói', w: '13%', text: g => pkgName(g.package_id), cell: g => <span className="pill" style={{ background: pkgColor(g.package_id) + '22', color: pkgColor(g.package_id) }}>{pkgName(g.package_id)}</span> },
            { key: 't', label: 'Chủ đề', w: '15%', text: g => String(g.topics), cell: g => g.topics ? `${g.topics} chủ đề` : <span className="pill bad">Chưa gán</span> },
            { key: 's', label: 'Phân phối', w: '22%', text: g => ORG_STATUS[g.status][0], cell: g => <button type="button" className={'pp-pill linkpill ' + ORG_STATUS[g.status][1]} title="Mở Phân phối chương trình" onClick={e => { e.stopPropagation(); openPpct() }}>{ORG_STATUS[g.status][0]}{g.pendingDays != null ? ` · ${g.pendingDays} ngày` : ''} ›</button> },
            { key: 'd', label: 'Tiến độ dạy', text: g => g.total ? String(pct(g.taught, g.total)) : '', cell: g => <Progress pct={g.total ? pct(g.taught, g.total) : null} plan={g.total ? pct(g.planned, g.total) : null} /> },
          ]} />
      </DashCard>
      <DashCard title="Số tiết theo loại chương trình" right={trk.length ? `${trk.reduce((a, t) => a + t.taught, 0)}/${trk.reduce((a, t) => a + t.total, 0)} tiết` : undefined}
        info="Số tiết của từng loại chương trình theo phân phối đã ban hành, cộng mọi lớp của các khối đang xem: cả năm, theo kế hoạch tới tuần này, đã ghi nhận đã dạy (đỏ kèm số tiết chậm khi dạy chậm hơn kế hoạch).">
        {trk.length ? <DataTable id="ph1-school-tracks" className="ttwrap" fitCols simple noFoot noTools rows={trk} rowKey={t => t.track_code} noun="loại"
          cols={[
            { key: 'c', label: 'Loại CT', fixed: true, text: t => trackName(t.track_code), cell: t => <TrackName code={t.track_code} /> },
            { key: 'y', label: 'Cả năm', w: '18%', text: t => String(t.total), cell: t => t.total },
            { key: 'p', label: `Tới T${nowWeek}`, w: '20%', text: t => String(t.planned), cell: t => t.planned },
            { key: 'd', label: 'Đã dạy', w: '24%', text: t => String(t.taught),
              cell: t => t.planned > t.taught ? <b className="dash-bad" title={`Chậm ${t.planned - t.taught} tiết so với kế hoạch`}>{t.taught} (−{t.planned - t.taught})</b> : <b>{t.taught}</b> },
          ]} />
          : <p className="sub">Chưa có bản phân phối nào được ban hành.</p>}
      </DashCard>
      <DashCard title="Việc cần làm" right={`${todo.length} việc`} info="Việc trường cần làm để triển khai đủ chương trình, việc đỏ làm trước. Bấm nút để mở đúng màn.">
        {todo.length ? <ul className="dash-todo">{todo.map(t => <li key={t.text} className={t.tone}>
          <span className={t.grades?.length || t.classes?.length ? 'dash-pick' : ''} title={t.grades?.length || t.classes?.length ? 'Bấm để lọc theo khối / lớp này' : undefined}
            onClick={() => { if (t.classes?.length) { setFGrade([]); setOnly(setFClass, fClass, t.classes) } else if (t.grades?.length) { setFClass([]); setOnly(setFGrade, fGrade, t.grades.map(String)) } }}>{t.text}</span>{t.act && <button type="button" onClick={t.act[1]}>{t.act[0]}</button>}</li>)}</ul>
          : <p className="sub">Không có việc cần làm. Các khối đã sẵn sàng.</p>}
      </DashCard>
    </div>

    <div className="dash-row" style={{ gridTemplateColumns: '1.2fr 1fr' }}>
      <DashCard title="Tiến độ dạy theo tuần" info="% tiết đã dạy so với tổng tiết cả năm của các khối đang xem, cộng dồn theo tuần học. Nét đứt: kế hoạch theo phân phối đã ban hành.">
        {T ? <WeekChart big plan={cum('planned')} done={cum('taught')} upto={nowWeek} total={totalWeeks} /> : <p className="sub">Chưa có bản phân phối nào được ban hành.</p>}
      </DashCard>
      <DashCard title="Tiến độ theo lớp" right={clGrade.length ? `${clGrade.length} lớp` : undefined}
        info="Mỗi lớp: xanh là tiết đã ghi nhận đã dạy, cam là tiết theo kế hoạch tới tuần này mà chưa dạy, xám là phần còn lại của năm. Lớp chậm nhất lên đầu. Bấm một lớp để lọc cả màn, bấm lại để bỏ; nút › xem lớp đang dạy tới chủ đề nào.">
        {clGrade.length ? <BarRows max={Math.max(1, ...clGrade.map(c => c.total))}
          legend={[{ label: 'Đã dạy', color: C_DONE }, { label: 'Chậm so với kế hoạch', color: C_DUE }, { label: 'Còn lại', color: C_LEFT }]}
          rows={[...clGrade].sort((a, b) => (b.planned - b.taught) / (b.total || 1) - (a.planned - a.taught) / (a.total || 1) || a.class_name.localeCompare(b.class_name, 'vi')).map(c => ({
            key: c.class_id, label: c.class_name, onClick: () => tog(setFClass, c.class_id), on: fClass.includes(c.class_id),
            more: s ? { label: `Xem lớp ${c.class_name} đang dạy tới đâu`, onClick: () => setClsOpen(c.class_id) } : undefined,
            right: <span className={c.total && pct(c.planned - c.taught, c.total) > BEHIND ? 'dash-bad' : ''}>{pct(c.taught, c.total)}%</span>,
            note: c.last_by ? `${c.last_by} · ${fmtDay(c.last_at)}` : 'chưa ghi nhận',
            parts: [{ v: Math.min(c.taught, c.total), color: C_DONE, title: 'Đã dạy' }, { v: Math.max(0, c.planned - c.taught), color: C_DUE, title: 'Chậm so với kế hoạch' },
              { v: Math.max(0, c.total - Math.max(c.planned, c.taught)), color: C_LEFT, title: 'Còn lại' }] }))} />
          : <p className="sub">Chưa có lớp nào thuộc khối đã ban hành phân phối.</p>}
      </DashCard>
    </div>

    <DashCard title={`Sắp dạy · tuần ${nowWeek}–${nowWeek + 1}`} right={`${next.length} chủ đề`} info={`Chủ đề theo phân phối đã ban hành dạy trong tuần này và tuần sau.`}>
    <DataTable id="ph1-school-next" className="ttwrap" fitCols simple noFoot noTools rows={next} rowKey={n => n.key} noun="chủ đề" onRow={n => setView({ topic: n.topic_id })} empty="Chưa có chủ đề nào trong 2 tuần tới."
      cols={[
        { key: 'g', label: 'Khối', fixed: true, w: '9%', text: n => 'K' + n.grade, cell: n => <b>K{n.grade}</b> },
        { key: 'n', label: 'Chủ đề / Dự án', w: '50%', text: n => n.name, cell: n => n.name },
        { key: 'w', label: 'Tuần', w: '14%', text: n => wk(n), cell: n => wk(n) },
        { key: 'p', label: 'Học liệu', w: '18%', text: n => pubText(n), cell: n => <PubPill t={n} /> },
      ]} />
    </DashCard>
    {drawer}
    {clsOpen && s && <ClassDrawerLoader orgId={s.org_id} classId={clsOpen} onClose={() => setClsOpen(null)} />}
    </>}
  </div>
}
