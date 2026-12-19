// Tổng quan phân hệ 2 · Đào tạo & đánh giá năng lực nhà giáo (18/12). Cùng khuôn Tổng quan PH1 (components/Dash):
// hàng lọc (Năm học) → ô số → đợt đang triển khai + giáo viên đạt chuẩn → việc cần làm.
// Số liệu dùng lại các hàm đã có, không tính lại: training_report_ph2 (238: đợt × trường, Đạt, chứng nhận, hài lòng),
// training_plan_orgs (danh sách chờ duyệt / chờ trường chọn GV), teacher_training_state (227: đạt chuẩn của giáo viên đang dạy STEM).
// Phạm vi theo quyền đọc của từng hàm: KDI mọi trường, Sở / Phòng trường trực thuộc, trường trường mình.
// Bấm ô số / dòng việc mở đúng tab xử lý bằng tên trang cũ (PLATFORM_TAB / ORG_TAB trong App.tsx đưa về tab).
import { useEffect, useMemo, useState } from 'react'
import { fetchAll, supabase } from '../../lib/supabase'
import { currentYear, shiftYear } from '../../lib/schoolPackages'
import { MultiSelect } from '../../components/MultiSelect'
import { DataTable } from '../../components/DataTable'
import { BarRows, DashCard, StatTiles } from '../../components/Dash'
import { READY, needTrain, type ReadyRow, type ReadyState } from '../ppct/TeacherReady'

type Scope = 'kdi' | 'dept' | 'school'
type Rep = { plan_id: string; plan_name: string; year_name: string | null; starts_on: string | null; ends_on: string | null; closed: boolean; org_id: string
  enrolled: number; passed: number; failed: number; certs: number; fb_n: number; fb_overall: number | null }
type POrg = { plan_id: string; org_id: string; status: 'assigned' | 'submitted' | 'approved' | 'returned' }
type Task = { key: string; kind: string; title: string; sub: string; due: string; tone: 'bad' | 'warn' | ''; act: string; go: () => void; rank: number }

const GOOD = '#15803d', REST = '#cbd5e1'
const STATE_COLOR: Record<ReadyState, string> = { ok: GOOD, await: '#0f766e', learning: '#1f5bb8', expired: '#b45309', failed: '#c2410c', none: '#be185d', noprog: '#94a3b8' }
const ORDER: ReadyState[] = ['ok', 'await', 'learning', 'expired', 'failed', 'none', 'noprog']
const WORST: ReadyState[] = ['none', 'failed', 'expired', 'noprog', 'learning', 'await', 'ok']   // như byTeacher (TeacherReady)
const pct = (a: number, b: number) => b ? Math.round(a * 100 / b) : 0
const num = (n: number) => n.toLocaleString('vi-VN')
const vn = (s: string | null) => s ? new Date(s + 'T00:00:00').toLocaleDateString('vi-VN') : '—'
const days = (s: string | null) => s ? Math.round((new Date(s + 'T00:00:00').getTime() - new Date(new Date().toDateString()).getTime()) / 864e5) : null

/** Trang đích theo cổng (tên trang cũ, App.tsx đưa về đúng tab) */
const TO: Record<Scope, Record<'plans' | 'people' | 'results' | 'ready' | 'report', string>> = {
  kdi: { plans: 'Kế hoạch & lịch đào tạo', people: 'Giáo viên tham gia đào tạo', results: 'Giám sát & kết quả đào tạo', ready: 'Đáp ứng chương trình', report: 'Báo cáo đào tạo' },
  dept: { plans: 'Kế hoạch đào tạo', people: 'Giám sát đào tạo', results: 'Kết quả & chứng chỉ', ready: 'Đáp ứng chương trình', report: 'Báo cáo đào tạo' },
  school: { plans: 'Kế hoạch đào tạo', people: 'Giáo viên tham gia đào tạo', results: 'Kết quả & chứng chỉ', ready: 'Đáp ứng chương trình', report: 'Báo cáo đào tạo' },
}

export function TrainingOverview({ scope, go }: { scope: Scope; go?: (page: string) => void }) {
  const [year, setYear] = useState(currentYear())
  const [rep, setRep] = useState<Rep[] | null>(null)
  const [orgs, setOrgs] = useState<POrg[]>([])
  const [ready, setReady] = useState<ReadyRow[] | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let off = false
    ;(async () => {
      const [r, o] = await Promise.all([
        supabase.rpc('training_report_ph2', { p_year: null }),
        fetchAll<POrg>(() => supabase.from('training_plan_orgs').select('plan_id, org_id, status') as any),
      ])
      if (off) return
      setErr(r.error ? (/does not exist|schema cache/i.test(r.error.message) ? 'Hãy chạy migration 238 trên Supabase.' : r.error.message) : '')
      setRep((r.data ?? []) as Rep[]); setOrgs((o.data ?? []) as POrg[])
    })()
    return () => { off = true }
  }, [])
  useEffect(() => {
    let off = false
    setReady(null)
    supabase.rpc('teacher_training_state', { p_year: year, p_org: null }).then(({ data }) => { if (!off) setReady((data ?? []) as ReadyRow[]) })
    return () => { off = true }
  }, [year])

  // Đợt chưa ghi năm học: lấy theo ngày bắt đầu; chưa có cả ngày thì tính vào mọi năm (không để mất đợt)
  const yearOf = (r: Rep) => r.year_name ?? (r.starts_on ? currentYear(new Date(r.starts_on + 'T00:00:00')) : null)
  const rows = useMemo(() => (rep ?? []).filter(r => { const y = yearOf(r); return y == null || y === year }), [rep, year])
  const planIds = new Set(rows.map(r => r.plan_id))
  const plans = useMemo(() => {
    const m = new Map<string, { id: string; name: string; starts: string | null; ends: string | null; closed: boolean; enrolled: number; passed: number; schools: number }>()
    for (const r of rows) {
      const a = m.get(r.plan_id) ?? { id: r.plan_id, name: r.plan_name, starts: r.starts_on, ends: r.ends_on, closed: r.closed, enrolled: 0, passed: 0, schools: 0 }
      a.enrolled += r.enrolled; a.passed += r.passed; a.schools++; m.set(r.plan_id, a)
    }
    return [...m.values()]
  }, [rows])
  const running = plans.filter(p => !p.closed).sort((a, b) => (a.ends ?? '').localeCompare(b.ends ?? ''))
  const enrolled = rows.reduce((a, r) => a + r.enrolled, 0), passed = rows.reduce((a, r) => a + r.passed, 0)
  const certs = rows.reduce((a, r) => a + r.certs, 0)
  const fbN = rows.reduce((a, r) => a + (r.fb_overall != null ? r.fb_n : 0), 0)
  const fb = fbN ? Math.round(rows.reduce((a, r) => a + (r.fb_overall != null ? Number(r.fb_overall) * r.fb_n : 0), 0) / fbN * 10) / 10 : null
  const yOrgs = orgs.filter(o => planIds.has(o.plan_id))
  const waitApprove = yOrgs.filter(o => o.status === 'submitted').length
  const waitPick = yOrgs.filter(o => o.status === 'assigned' || o.status === 'returned').length
  // Đạt chuẩn: mỗi giáo viên một trạng thái (kém nhất), như màn Đáp ứng chương trình
  const teachers = useMemo(() => {
    const m = new Map<string, ReadyState>()
    for (const r of ready ?? []) { const c = m.get(r.teacher_id); if (!c || WORST.indexOf(r.state) < WORST.indexOf(c)) m.set(r.teacher_id, r.state) }
    return m
  }, [ready])
  const tCount = (s: ReadyState) => [...teachers.values()].filter(x => x === s).length
  const tTotal = teachers.size - tCount('noprog'), tOk = tCount('ok'), tNeed = [...teachers.values()].filter(needTrain).length
  const open = (k: keyof typeof TO['kdi']) => () => go?.(TO[scope][k])

  const tasks: Task[] = []
  if (scope === 'kdi' && waitApprove) tasks.push({ key: 'ap', kind: 'Duyệt', title: `Duyệt danh sách giáo viên của ${waitApprove} trường`, sub: 'Trường đã gửi danh sách / số lượng, chờ KDI duyệt',
    due: 'Cần làm ngay', tone: 'warn', act: 'Duyệt', go: open('people'), rank: 0 })
  if (scope !== 'kdi' && waitPick) tasks.push({ key: 'pk', kind: 'Chọn GV', title: scope === 'school' ? `Chọn giáo viên cho ${waitPick} đợt được giao` : `${waitPick} lượt trường chưa gửi danh sách giáo viên`,
    sub: 'Đợt đã giao nhưng chưa có danh sách gửi duyệt, hoặc bị trả lại', due: 'Trước ngày bắt đầu đợt', tone: 'warn', act: 'Mở', go: open(scope === 'school' ? 'plans' : 'people'), rank: 1 })
  if (scope === 'kdi' && waitPick) tasks.push({ key: 'pk', kind: 'Theo dõi', title: `${waitPick} lượt trường chưa gửi danh sách giáo viên`, sub: 'Đợt đã giao, trường chưa chọn hoặc bị trả lại',
    due: '—', tone: '', act: 'Xem', go: open('people'), rank: 3 })
  const ended = plans.filter(p => !p.closed && p.ends && (days(p.ends) ?? 1) < 0 && p.passed < p.enrolled)
  if (ended.length) tasks.push({ key: 'rs', kind: 'Kết quả', title: `Nhập kết quả ${ended.length} đợt đã hết hạn`, sub: ended.map(p => p.name).join(', '),
    due: `Quá hạn từ ${vn(ended.map(p => p.ends!).sort()[0])}`, tone: 'bad', act: 'Nhập', go: open('results'), rank: 0 })
  const soon = running.filter(p => { const d = days(p.ends); return d != null && d >= 0 && d <= 14 })
  if (soon.length) tasks.push({ key: 'sn', kind: 'Kết thúc', title: `${soon.length} đợt kết thúc trong 2 tuần`, sub: soon.map(p => `${p.name} (${vn(p.ends)})`).join(', '),
    due: vn(soon[0].ends), tone: 'warn', act: 'Xem', go: open('plans'), rank: 2 })
  if (tNeed) tasks.push({ key: 'nd', kind: 'Đạt chuẩn', title: `${tNeed} giáo viên đang dạy STEM chưa đạt chuẩn`, sub: 'Chưa đào tạo, chưa đạt hoặc chứng nhận hết hạn; lập đợt hoặc đăng ký ở Đáp ứng chương trình',
    due: `Năm học ${year.replace('-', '–')}`, tone: 'warn', act: 'Xem', go: open('ready'), rank: 2 })
  tasks.sort((a, b) => a.rank - b.rank)

  if (!rep) return err ? <p className="msg">{err}</p> : <p className="sub">Đang tải…</p>
  return <div className="dash">
    <div className="dash-flt">
      <MultiSelect single value={[year]} onChange={v => setYear(v[0] ?? currentYear())} options={[1, 0, -1].map(o => { const y = shiftYear(currentYear(), o); return [y, `Năm học ${y.replace('-', '–')}`] as [string, string] })}
        placeholder="Năm học" ariaLabel="Năm học" compact />
    </div>
    {err && <p className="msg" role="alert">{err}</p>}
    <StatTiles items={[
      { label: 'Đợt đào tạo', value: plans.length, unit: 'đợt', sub: `${running.length} đang triển khai`, onClick: open('plans') },
      { label: 'Giáo viên tham gia', value: num(enrolled), unit: 'lượt', sub: `${num(passed)} Đạt · ${num(certs)} chứng nhận`, onClick: open('report') },
      { label: 'Tỉ lệ đạt', value: enrolled ? `${pct(passed, enrolled)}%` : '—', tone: !enrolled ? undefined : pct(passed, enrolled) >= 80 ? 'good' : pct(passed, enrolled) >= 50 ? 'warn' : 'bad', onClick: open('results') },
      scope === 'kdi'
        ? { label: 'Chờ duyệt danh sách', value: waitApprove, unit: 'trường', tone: waitApprove ? 'warn' : undefined, onClick: open('people') }
        : { label: 'Chưa gửi danh sách', value: waitPick, unit: scope === 'school' ? 'đợt' : 'lượt trường', tone: waitPick ? 'warn' : undefined, onClick: open(scope === 'school' ? 'plans' : 'people') },
      { label: 'Giáo viên đạt chuẩn', value: ready ? (tTotal ? `${tOk}/${tTotal}` : '—') : '…', sub: tNeed ? `${tNeed} cần đào tạo` : 'giáo viên đang dạy STEM',
        tone: !tTotal ? undefined : tNeed ? 'warn' : 'good', onClick: open('ready') },
      { label: 'Hài lòng chung', value: fb == null ? '—' : `${String(fb).replace('.', ',')}/5`, sub: fbN ? `${num(fbN)} phiếu` : 'Chưa có phiếu', tone: fb == null ? undefined : fb >= 4 ? 'good' : fb >= 3 ? 'warn' : 'bad' },
    ]} />
    <div className="dash-row" style={{ gridTemplateColumns: '1fr 1fr' }}>
      <DashCard title="Đợt đang triển khai" right={`${running.length} đợt`} info="Mỗi thanh là số giáo viên của đợt, phần xanh là Đạt. Đợt sắp kết thúc lên đầu. Bấm một đợt để mở Tổ chức đào tạo.">
        {running.length ? <BarRows max={Math.max(1, ...running.map(p => p.enrolled))} legend={[{ label: 'Đạt', color: GOOD }, { label: 'Chưa có kết quả', color: REST }]}
          rows={running.map(p => ({ key: p.id, label: p.name, onClick: open('plans'),
            parts: [{ v: p.passed, color: GOOD, title: 'Đạt' }, { v: Math.max(0, p.enrolled - p.passed), color: REST, title: 'Chưa có kết quả' }],
            right: `${p.passed}/${p.enrolled}`, note: `${p.schools} trường` + (p.ends ? ` · đến ${vn(p.ends)}` : '') }))} />
          : <p className="sub">Không có đợt đang triển khai trong năm học này.</p>}
      </DashCard>
      <DashCard title="Giáo viên đang dạy STEM" right={ready ? `${teachers.size} giáo viên` : ''} info="Trạng thái đạt chuẩn của giáo viên được phân công dạy chương trình STEM (năm học đang chọn), cùng cách tính với Phân phối và Đáp ứng chương trình. Dạy nhiều loại chương trình thì lấy trạng thái kém nhất. Bấm để mở Đáp ứng chương trình.">
        {!ready ? <p className="sub">Đang tải…</p> : !teachers.size ? <p className="sub">Chưa có phân công giảng dạy STEM trong năm học này.</p>
          : <BarRows max={Math.max(1, ...ORDER.map(tCount))} rows={ORDER.filter(s => tCount(s)).map(s => ({ key: s, label: READY[s][0], onClick: open('ready'),
            parts: [{ v: tCount(s), color: STATE_COLOR[s] }], right: `${tCount(s)} GV` }))} />}
      </DashCard>
    </div>
    <DashCard title="Việc cần làm" right={`${tasks.length} việc`} info="Gom từ số liệu của năm học đang chọn; việc gấp lên đầu. Bấm một dòng để mở đúng chỗ xử lý.">
      <DataTable<Task> id={'ph2-tasks-' + scope} className="ttwrap" fitCols simple noFoot noTools rows={tasks} rowKey={t => t.key} noun="việc" onRow={t => t.go()}
        empty="Không có việc nào cần làm."
        cols={[
          { key: 'k', label: 'Loại việc', w: '12%', text: t => t.kind, cell: t => <span className="pill">{t.kind}</span> },
          { key: 't', label: 'Việc', fixed: true, text: t => t.title, cell: t => <span className="dash-task"><b>{t.title}</b><small title={t.sub}>{t.sub}</small></span> },
          { key: 'd', label: 'Hạn', w: '18%', text: t => t.due, cell: t => <span className={t.tone ? 'dash-due ' + t.tone : 'sub'}>{t.due}</span> },
          { key: 'a', label: '', w: '9%', text: t => t.act, cell: t => <span className="linkbtn">{t.act} ›</span> },
        ]} />
    </DashCard>
  </div>
}
