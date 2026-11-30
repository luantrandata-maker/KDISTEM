import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { trackLabel, TRACK_COLOR } from '../../lib/stemTracks'
import { loadFrame, type ProgramTopic } from '../../lib/programFrame'
import { schoolYear } from '../department/Governance'
import { statusOf, totalWeeks } from './lib'
import { currentWeek, itemKey, loadSchoolBundles, loadTaught, schoolSchedule, weekDates, type SchoolBundle, type SItem, type Taught } from './school'
import '../../styles/ppct.css'

// Màn giáo viên (v251, bản đơn giản): lịch dạy STEM theo tuần lấy từ bản phân phối của trường, cho các lớp của giáo viên.
// Giáo viên chỉ xem và bấm "✓ Đã dạy" (bấm lại để bỏ). Số liệu dùng cho màn Tiến độ; ghi nhận gắn với chủ đề nên giữ khi trường dời tuần.

type Cls = { id: string; name: string; grade: number }

export function TeacherPpct({ orgId }: { orgId: string | null }) {
  const year = schoolYear()
  const [list, setList] = useState<SchoolBundle[]>([])
  const [taught, setTaught] = useState<Taught[]>([])
  const [classes, setClasses] = useState<Cls[]>([])
  const [mine, setMine] = useState<Set<string>>(new Set())
  const [onlyMine, setOnlyMine] = useState(true)
  const [topics, setTopics] = useState<Map<string, ProgramTopic>>(new Map())
  const [now, setNow] = useState(1)
  const [start, setStart] = useState<Date | null>(null)
  const [week, setWeek] = useState(1)
  const [msg, setMsg] = useState('')
  const [me, setMe] = useState('')
  const [hidden, setHidden] = useState(0)   // khối có bản chưa ban hành (chưa duyệt): giáo viên chưa thấy
  const [noCal, setNoCal] = useState(false)

  useEffect(() => {
    if (!orgId) return
    loadFrame().then(f => setTopics(new Map(f.topics.map(t => [t.id, t]))))
    supabase.from('classes').select('id, name, grade').eq('org_id', orgId).order('name').then(({ data }) => setClasses((data ?? []) as Cls[]))
    currentWeek(orgId, year).then(w => { setNow(w.week); setWeek(Math.max(1, w.week)); setStart(w.start); setNoCal(w.missing) })
    loadSchoolBundles(orgId, year).then(async r => { const ok = r.list.filter(b => statusOf(b.sp) === 'approved'); setHidden(r.list.length - ok.length); setList(ok); if (r.error) setMsg(r.error); setTaught(await loadTaught(r.list.map(b => b.sp.id))) })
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

  const sched = useMemo(() => new Map(list.map(b => [b.sp.grade, { b, s: schoolSchedule(b) }])), [list])
  const shownCls = classes.filter(c => sched.has(c.grade) && (!onlyMine || mine.has(c.id)))
  const W = Math.max(35, ...[...sched.values()].map(x => totalWeeks(x.s.plan)))
  // Tuần đang xem và hai tuần trước (để ghi nhận bù)
  const rows: { w: number; it: SItem; c: Cls; b: SchoolBundle }[] = []
  for (const c of shownCls) {
    const x = sched.get(c.grade)!
    for (const it of x.s.items) if (it.week_to >= week - 2 && it.week_from <= week) rows.push({ w: it.week_from, it, c, b: x.b })
  }
  rows.sort((a, b) => a.w - b.w || a.it.seq - b.it.seq || a.c.name.localeCompare(b.c.name, 'vi'))
  const isDone = (r: typeof rows[number]) => taught.find(t => t.school_plan_id === r.b.sp.id && t.class_id === r.c.id && itemKey(t) === itemKey(r.it))

  async function toggle(r: typeof rows[number]) {
    setMsg('')
    const done = isDone(r)
    const key = { school_plan_id: r.b.sp.id, class_id: r.c.id, slot: r.it.slot, topic_id: r.it.topic_id }
    const { error } = done
      ? await supabase.from('ppct_taught').delete().match(key)
      : await supabase.from('ppct_taught').insert({ ...key, periods: r.it.periods })
    if (error) return setMsg(/row-level|42501/i.test(error.message) ? 'Bạn không ghi nhận được cho lớp này.' : error.message)
    setTaught(await loadTaught(list.map(b => b.sp.id)))
  }

  if (!orgId) return <p className="sub">Chọn trường để xem lịch dạy.</p>
  const fmt = (s?: string) => { const d = s ? new Date(s) : null; return d && !isNaN(d.getTime()) ? d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }) : 'vừa xong' }
  return <div className="pp">
    <div className="pp-bar">
      <h2 className="pp-h2">Lịch dạy STEM của tôi</h2>
      {me && <span className="pp-pill muted">{onlyMine ? `${shownCls.length} lớp của tôi: ${shownCls.map(c => c.name).join(', ')}` : 'Tất cả lớp'}</span>}
      {mine.size > 0 && <label className="pp-chk"><input type="checkbox" checked={onlyMine} onChange={e => setOnlyMine(e.target.checked)} /> Chỉ lớp của tôi</label>}
      <span className="pp-sp" />
      <button type="button" disabled={week <= 1} onClick={() => setWeek(w => w - 1)}>← Tuần trước</button>
      <button type="button" className="primary" onClick={() => setWeek(Math.max(1, now))}>Tuần {week}{start ? ` · ${weekDates(start, week)}` : ''}</button>
      <button type="button" disabled={week >= W} onClick={() => setWeek(w => w + 1)}>Tuần sau →</button>
    </div>
    <div className="pp-note">Lịch lấy từ bản phân phối của trường. Giáo viên chỉ xem và ghi nhận đã dạy, không sửa lịch. Số liệu "Đã dạy" dùng cho màn Tiến độ, và giữ lại bài đã dạy khi trường dời tuần.</div>
    {msg && <p className="msg err">{msg}</p>}
    {noCal && <p className="msg">Chưa có lịch năm học nên chưa biết tuần hiện tại. Lịch vẫn xem được theo số tuần.</p>}
    {hidden > 0 && <p className="sub">Có {hidden} khối đang chờ nhà trường duyệt bản phân phối, sẽ hiện ở đây khi được ban hành.</p>}
    {!rows.length ? <p className="sub pp-empty">{!list.length ? 'Trường chưa có bản phân phối nào trong năm học này.' : !shownCls.length ? 'Chưa có lớp nào được phân công cho bạn.' : 'Không có chủ đề nào từ tuần ' + Math.max(1, week - 2) + ' đến tuần ' + week + '.'}</p>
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
