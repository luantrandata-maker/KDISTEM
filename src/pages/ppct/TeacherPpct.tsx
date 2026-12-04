import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { trackLabel, TRACK_COLOR } from '../../lib/stemTracks'
import { loadFrame, type ProgramTopic } from '../../lib/programFrame'
import { schoolYear } from '../department/Governance'
import { itemKey, weekDates } from './school'
import { loadLivePlans, loadOrgTaught, orgWeek1, type LivePlan, type OrgTaught } from './org'
import type { PlanItem } from './lib'
import { InfoTip } from '../../components/InfoTip'
import '../../styles/ppct.css'

// Màn giáo viên (v251, bản đơn giản): lịch dạy STEM theo tuần lấy từ bản phân phối của trường, cho các lớp của giáo viên.
// Giáo viên chỉ xem và bấm "✓ Đã dạy" (bấm lại để bỏ). Số liệu dùng cho màn Tiến độ; ghi nhận gắn với chủ đề nên giữ khi trường dời tuần.
// 183: đọc phân phối theo trường (ppct_org_plans, phiên bản đang dùng) và ghi vào ppct_org_taught (trước là bản kiểu cũ, ppct_taught).

type Cls = { id: string; name: string; grade: number }

export function TeacherPpct({ orgId }: { orgId: string | null }) {
  const year = schoolYear()
  const [list, setList] = useState<LivePlan[]>([])
  const [taught, setTaught] = useState<OrgTaught[]>([])
  const [classes, setClasses] = useState<Cls[]>([])
  const [mine, setMine] = useState<Set<string>>(new Set())
  const [onlyMine, setOnlyMine] = useState(true)
  const [topics, setTopics] = useState<Map<string, ProgramTopic>>(new Map())
  const [now, setNow] = useState(1)
  const [start, setStart] = useState<Date | null>(null)
  const [week, setWeek] = useState(1)
  const [msg, setMsg] = useState('')
  const [me, setMe] = useState('')

  useEffect(() => {
    if (!orgId) return
    loadFrame().then(f => setTopics(new Map(f.topics.map(t => [t.id, t]))))
    supabase.from('classes').select('id, name, grade').eq('org_id', orgId).order('name').then(({ data }) => setClasses((data ?? []) as Cls[]))
    orgWeek1(orgId, year).then(d => {
      const st = d ?? new Date(`${year.slice(0, 4)}-09-05T00:00:00`)
      const w = Math.floor((Date.now() - st.getTime()) / (7 * 86400000)) + 1
      setNow(w); setWeek(Math.max(1, w)); setStart(st)
    })
    loadLivePlans(year, orgId).then(async r => { setList(r.list); if (r.error) setMsg(r.error); setTaught(await loadOrgTaught(r.list.map(b => b.plan.id))) })
    supabase.rpc('my_teacher_id').then(async ({ data }) => {
      const tid = data as string | null
      if (!tid) { setOnlyMine(false); return }
      setMe(tid)
      const [a, b] = await Promise.all([
        supabase.from('timetable_entries').select('class_id').eq('teacher_id', tid).eq('kind', 'stem'),
        supabase.from('teaching_assignments').select('class_id').eq('teacher_id', tid),
      ])
      const ids = new Set([...(a.data ?? []), ...(b.data ?? [])].map((x: { class_id: string }) => x.class_id))
      setMine(ids); if (!ids.size) setOnlyMine(false)
    })
  }, [orgId])

  // Mỗi khối một bản (trường dùng nhiều gói thì khối nào theo gói đó)
  const sched = useMemo(() => new Map(list.map(b => [b.plan.grade, b])), [list])
  const shownCls = classes.filter(c => sched.has(c.grade) && (!onlyMine || mine.has(c.id)))
  const W = Math.max(35, ...list.map(b => b.plan.weeks_hk1 + b.plan.weeks_hk2))
  // Tuần đang xem và hai tuần trước (để ghi nhận bù)
  const rows: { w: number; it: PlanItem; c: Cls; b: LivePlan }[] = []
  for (const c of shownCls) {
    const b = sched.get(c.grade)!
    for (const it of b.items) if (it.week_to >= week - 2 && it.week_from <= week) rows.push({ w: it.week_from, it, c, b })
  }
  rows.sort((a, b) => a.w - b.w || a.it.seq - b.it.seq || a.c.name.localeCompare(b.c.name, 'vi'))
  const isDone = (r: typeof rows[number]) => taught.find(t => t.plan_id === r.b.plan.id && t.class_id === r.c.id && itemKey(t) === itemKey(r.it))

  async function toggle(r: typeof rows[number]) {
    setMsg('')
    const done = isDone(r)
    const key = { plan_id: r.b.plan.id, class_id: r.c.id, slot: r.it.slot, topic_id: r.it.topic_id }
    const { error } = done
      ? await supabase.from('ppct_org_taught').delete().match(key)
      : await supabase.from('ppct_org_taught').insert({ ...key, periods: r.it.periods })
    if (error) return setMsg(/row-level|42501/i.test(error.message) ? 'Bạn không ghi nhận được cho lớp này.' : /ppct_org_taught/.test(error.message) ? 'Hãy chạy migration 183 trên Supabase.' : error.message)
    setTaught(await loadOrgTaught(list.map(b => b.plan.id)))
  }

  if (!orgId) return <p className="sub">Chọn trường để xem lịch dạy.</p>
  const fmt = (s?: string) => { const d = s ? new Date(s) : null; return d && !isNaN(d.getTime()) ? d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }) : 'vừa xong' }
  return <div className="pp">
    <div className="pp-bar">
      <h2 className="pp-h2">Lịch dạy STEM của tôi</h2>
      {me && <span className="pp-pill muted">{onlyMine ? `${shownCls.length} lớp của tôi: ${shownCls.map(c => c.name).join(', ')}` : 'Tất cả lớp'}</span>}
      {mine.size > 0 && <label className="pp-chk"><input type="checkbox" checked={onlyMine} onChange={e => setOnlyMine(e.target.checked)} /> Chỉ lớp của tôi</label>}
      <InfoTip label="Cách dùng">Lịch lấy từ bản phân phối đã ban hành của trường. Giáo viên chỉ xem và ghi nhận đã dạy, không sửa lịch. Số liệu "Đã dạy" dùng cho tiến độ dạy, và giữ lại bài đã dạy khi trường dời tuần.</InfoTip>
      <span className="pp-sp" />
      <button type="button" disabled={week <= 1} onClick={() => setWeek(w => w - 1)}>← Tuần trước</button>
      <button type="button" className="primary" onClick={() => setWeek(Math.max(1, now))}>Tuần {week}{start ? ` · ${weekDates(start, week)}` : ''}</button>
      <button type="button" disabled={week >= W} onClick={() => setWeek(w => w + 1)}>Tuần sau →</button>
    </div>
    {msg && <p className="msg err">{msg}</p>}
    {!rows.length ? <p className="sub pp-empty">{!list.length ? 'Trường chưa có bản phân phối nào được ban hành trong năm học này.' : !shownCls.length ? 'Chưa có lớp nào được phân công cho bạn.' : 'Không có chủ đề nào từ tuần ' + Math.max(1, week - 2) + ' đến tuần ' + week + '.'}</p>
      : <table className="table pp-tbl">
        <thead><tr><th>Tuần</th><th>Chủ đề/ Dự án</th><th>Loại</th><th>Lớp</th><th>Trạng thái</th><th>Ghi nhận</th></tr></thead>
        <tbody>{rows.map(r => {
          const d = isDone(r)
          const state = d ? <span className="pp-pill ok">Đã dạy</span> : r.it.week_to < now ? <span className="pp-pill warn">Chưa ghi nhận</span>
            : r.it.week_from <= now ? <span className="pp-pill info">Tuần này</span> : <span className="pp-pill muted">Sắp tới</span>
          return <tr key={r.c.id + itemKey(r.it)}>
            <td><b>{r.it.week_from === r.it.week_to ? `Tuần ${r.it.week_from}` : `Tuần ${r.it.week_from}–${r.it.week_to}`}</b></td>
            <td><b>{topics.get(r.it.topic_id)?.title ?? '(chủ đề)'}</b><div className="sub">{r.b.plan.name} · {r.it.periods} tiết</div></td>
            <td><span className="progchip" style={{ background: TRACK_COLOR[r.it.track_code], color: '#fff' }}>{trackLabel(r.it.track_code)}</span></td>
            <td>{r.c.name}</td>
            <td>{state}</td>
            <td>{d ? <span className="sub">Ghi nhận {fmt(d.taught_at)} · {d.periods} tiết <button type="button" className="linkbtn" onClick={() => toggle(r)}>Bỏ</button></span>
              : <button type="button" className="primary pp-sm" onClick={() => toggle(r)}>✓ Đã dạy</button>}</td>
          </tr>
        })}</tbody>
      </table>}
  </div>
}
