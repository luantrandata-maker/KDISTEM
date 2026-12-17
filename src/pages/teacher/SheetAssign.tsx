// Phiếu học tập (231) và Bài kiểm tra (234) của chủ đề ở cổng Giáo viên, chốt 17/12: mỗi phiếu ghi lớp đã giao, đã nộp, hạn nộp; nút Giao cho lớp mở ngăn bên phải.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { supabase } from '../../lib/supabase'
import { Drawer } from '../../components/Drawer'
import { MultiSelect } from '../../components/MultiSelect'
import { myTeacherId, getPersona } from '../../lib/persona'
import { loadMyClassTracks, teachesTrack } from '../../lib/myTracks'
import { useInputGuard } from '../../lib/leaveGuard'
import { useGo } from '../../lib/teach'
import { fmtDateTime, handoff } from './common'
import { fmtScore } from '../../lib/workFiles'
import type { TopicItem } from '../topicContents'

type Cls = { id: string; name: string; org_id: string; groups: number }
type Given = { id: string; class_id: string; topic_item_id: string; class_name: string; due_at: string | null; status: string; target_count: number; submitted_count: number; graded_count: number; opens_at: string }

const toLocal = (d: Date) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16) }
const nextWeek = () => { const d = new Date(Date.now() + 7 * 86400000); d.setHours(23, 59, 0, 0); return toLocal(d) }

export function SheetAssign({ items, grade, track, tag, onOpen, extra, test }: { items: TopicItem[]; /** Mục Bài kiểm tra: thêm cột Điểm TB; đề có sẵn thì đặt giờ, số lần làm khi giao */ test?: boolean; grade: number; track?: string
  /** Nhãn loại tệp, mở tệp và phần nội dung thêm của phiếu: giống thẻ học liệu của trang chủ đề */
  tag: (i: TopicItem) => string; onOpen: (i: TopicItem) => void; extra?: (i: TopicItem) => ReactNode }) {
  const go = useGo()
  const [tid, setTid] = useState<string | null>(null)
  const [cls, setCls] = useState<Cls[] | null>(null)
  const [given, setGiven] = useState<Given[]>([])
  const [form, setForm] = useState<TopicItem | null>(null)
  const [avg, setAvg] = useState<Record<string, string>>({})   // điểm trung bình theo bài đã giao
  const ids = items.map(i => i.id).join(',')
  const load = async (c: Cls[]) => {
    if (!c.length || !ids) return setGiven([])
    const { data } = await supabase.from('assignment_overview').select('id, class_id, topic_item_id, class_name, due_at, status, target_count, submitted_count, graded_count, opens_at')
      .in('topic_item_id', ids.split(',')).in('class_id', c.map(x => x.id)).order('class_name')
    const g = (data ?? []) as Given[]
    setGiven(g)
    if (!test || !g.length) return
    const { data: s } = await supabase.from('submissions').select('assignment_id, score').eq('status', 'graded').in('assignment_id', g.map(x => x.id))
    const m = new Map<string, number[]>(); ((s ?? []) as { assignment_id: string; score: number | null }[]).forEach(x => { if (x.score != null) m.set(x.assignment_id, [...(m.get(x.assignment_id) ?? []), Number(x.score)]) })
    setAvg(Object.fromEntries([...m].map(([k, v]) => [k, fmtScore(Math.round(10 * v.reduce((p, q) => p + q, 0) / v.length) / 10)])))
  }
  useEffect(() => { let off = false; (async () => {
    const t = await myTeacherId(getPersona().teacher)
    if (!t) { if (!off) setCls([]); return }
    const m = await loadMyClassTracks(t)
    const mine = [...m.keys()].filter(c => !track || teachesTrack(m, c, track))
    const { data } = mine.length ? await supabase.from('classes').select('id, name, org_id, student_groups(id)').in('id', mine).eq('grade', grade).order('name') : { data: [] }
    if (off) return
    const c = ((data ?? []) as unknown as { id: string; name: string; org_id: string; student_groups: { id: string }[] }[]).map(x => ({ id: x.id, name: x.name, org_id: x.org_id, groups: x.student_groups.length }))
    setTid(t); setCls(c); load(c)
  })(); return () => { off = true } }, [ids, grade, track])   // eslint-disable-line react-hooks/exhaustive-deps

  return <div className={'shwrap' + (test ? ' test' : '')}>
    <div className="shrow shhead" aria-hidden="true"><span>{test ? 'Bài kiểm tra' : 'Phiếu'}</span><span>Đã giao</span><span>Đã nộp</span>{test && <span>Điểm TB</span>}<span>{test ? 'Hạn làm' : 'Hạn nộp'}</span><span /></div>
    {items.map(i => { const g = given.filter(x => x.topic_item_id === i.id), file = !!(i.file_path || i.url), left = (cls ?? []).filter(c => !g.some(x => x.class_id === c.id))
      const act = cls && left.length > 0 && <button type="button" className="tcteach" onClick={() => setForm(i)}>{g.length ? 'Giao thêm lớp' : 'Giao cho lớp'}</button>
      return <div key={i.id} className="shitem">
        {(g.length ? g : [null]).map((x, n) => <div key={x?.id ?? 'none'} className={'shrow' + (x ? '' : ' none')}>
          <span className="shname">{n === 0 && <>{file ? <button type="button" className="linkbtn" title="Mở phiếu ở tab mới" onClick={() => onOpen(i)}>{i.title}</button> : <b>{i.title}</b>}{tag(i) && <i className="tcft">{tag(i)}</i>}</>}</span>
          <span data-l="Đã giao">{x ? x.class_name : <span className="sub">{!cls ? '…' : cls.length ? 'Chưa giao' : 'Bạn không dạy lớp nào học chủ đề này'}</span>}{x?.status === 'closed' && <span className="pill">Đã đóng</span>}</span>
          <span data-l="Đã nộp">{x ? <button type="button" className="linkbtn" title="Xem và chấm bài" onClick={() => { handoff.set('grading.assignment', x.id); go?.('Chấm bài') }}>{x.submitted_count}/{x.target_count}{x.submitted_count > x.graded_count && ` · ${x.submitted_count - x.graded_count} chờ chấm`} ›</button> : '—'}</span>
          {test && <span data-l="Điểm TB">{x ? avg[x.id] ?? '—' : '—'}</span>}
          <span data-l="Hạn nộp">{x?.due_at ? fmtDateTime(x.due_at) : '—'}</span>
          <span className="shact">{n === 0 && act}</span></div>)}
        {i.detail && <p className="sub tcdetail">{i.detail}</p>}{extra?.(i)}
      </div> })}
    {form && tid && <AssignDrawer item={form} test={test} tag={tag(form)} tid={tid} classes={(cls ?? []).filter(c => !given.some(x => x.topic_item_id === form.id && x.class_id === c.id))}
      onClose={() => setForm(null)} onDone={() => { setForm(null); load(cls ?? []) }} />}
  </div>
}

const SHOW: [string, string][] = [['after_close', 'Sau khi hết hạn'], ['after_submit', 'Sau khi làm hết số lần'], ['never', 'Không cho xem']]

function AssignDrawer({ item, test, tag, tid, classes, onClose, onDone }: { item: TopicItem; test?: boolean; tag: string; tid: string; classes: Cls[]; onClose: () => void; onDone: () => void }) {
  const [pick, setPick] = useState<string[]>(classes.length === 1 ? [classes[0].id] : [])
  const [f, setF] = useState({ due: nextWeek(), group: false, max: '10', note: '', opens: '', mins: '', times: '1', show: 'after_close' })
  const exam = test && !!item.exam_id
  // Gợi ý thời gian làm từ đề gốc
  useEffect(() => { if (exam) supabase.from('practice_exams').select('duration_min').eq('id', item.exam_id!).maybeSingle().then(({ data }) => { const d = (data as { duration_min: number | null } | null)?.duration_min; if (d) setF(x => ({ ...x, mins: x.mins || String(d) })) }) }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const box = useRef<HTMLFormElement>(null)
  useInputGuard(box)
  const noGroup = f.group ? classes.filter(c => pick.includes(c.id) && !c.groups).map(c => c.name) : []
  async function save(e: React.FormEvent) {
    e.preventDefault()
    const max = Number(f.max.replace(',', '.'))
    if (!pick.length) return setErr('Chọn ít nhất một lớp.')
    if (!(max > 0 && max <= 100)) return setErr('Thang điểm phải từ 1 đến 100.')
    if (f.due && new Date(f.due).getTime() < Date.now()) return setErr(`${test ? 'Hạn làm' : 'Hạn nộp'} phải sau thời điểm hiện tại.`)
    if (f.opens && f.due && new Date(f.opens) >= new Date(f.due)) return setErr('Giờ mở phải trước hạn làm.')
    const mins = f.mins.trim() ? Number(f.mins) : null, times = f.times.trim() ? Number(f.times) : 0
    if (exam && mins !== null && !(Number.isInteger(mins) && mins >= 1 && mins <= 300)) return setErr('Thời gian làm từ 1 đến 300 phút.')
    if (exam && !(Number.isInteger(times) && times >= 0 && times <= 50)) return setErr('Số lần làm từ 1 đến 50, để trống là không giới hạn.')
    if (noGroup.length) return setErr(`${noGroup.join(', ')} chưa chia nhóm. Chia nhóm ở màn Bài tập, hoặc chọn Cá nhân.`)
    setBusy(true); setErr('')
    const { error } = await supabase.from('assignments').insert(classes.filter(c => pick.includes(c.id)).map(c => ({ org_id: c.org_id, teacher_id: tid, class_id: c.id, title: item.title, kind: test ? 'quiz' : 'worksheet',
      topic_item_id: item.id, group_mode: f.group, due_at: f.due ? new Date(f.due).toISOString() : null, max_score: max, instructions: f.note.trim() || null, status: 'open',
      ...(test ? { ...(f.opens ? { opens_at: new Date(f.opens).toISOString() } : {}), ...(exam ? { duration_min: mins, max_attempts: times, show_answers: f.show } : {}) } : {}) })))
    setBusy(false)
    if (error) return setErr(error.code === '23505' ? 'Có lớp vừa được giao bài này. Đóng ngăn rồi mở lại để xem.' : error.code === '22023' || error.code === '42501' && !/row-level/.test(error.message) ? error.message : 'Không giao được. Chỉ giáo viên được phân công dạy lớp mới giao được bài.')
    onDone()
  }
  return <Drawer title={test ? 'Giao bài kiểm tra cho lớp' : 'Giao phiếu cho lớp'} onClose={onClose} closeOnOutside={false}>
    <form className="shform" ref={box} onSubmit={save}>
      <p className="shpick">{tag && <span className="wkft">{tag}</span>}<b>{item.title}</b></p>
      <div className="field"><span>Lớp *</span><MultiSelect value={pick} onChange={v => { setPick(v); setErr('') }} options={classes.map(c => [c.id, c.name])} placeholder="Chọn lớp" ariaLabel="Lớp" show={4} /></div>
      {test && <label className="field"><span>Mở lúc (để trống = ngay)</span><input type="datetime-local" value={f.opens} onChange={e => setF({ ...f, opens: e.target.value })} /></label>}
      <label className="field"><span>{test ? 'Hạn làm' : 'Hạn nộp'}</span><input type="datetime-local" value={f.due} onChange={e => setF({ ...f, due: e.target.value })} /></label>
      {exam && <><div className="shtwo"><label className="field"><span>Thời gian làm (phút, để trống = không giới hạn)</span><input inputMode="numeric" value={f.mins} onChange={e => setF({ ...f, mins: e.target.value })} /></label>
        <label className="field"><span>Số lần làm (để trống = không giới hạn)</span><input inputMode="numeric" value={f.times} onChange={e => setF({ ...f, times: e.target.value })} /></label></div>
        <label className="field"><span>Học sinh xem đáp án</span><select value={f.show} onChange={e => setF({ ...f, show: e.target.value })}>{SHOW.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label></>}
      {!test && <div className="field"><span>Hình thức nộp</span><span className="segmented" role="group" aria-label="Hình thức nộp">{([[false, 'Cá nhân'], [true, 'Theo nhóm']] as const).map(([v, l]) =>
        <button key={l} type="button" className={f.group === v ? 'on' : ''} aria-pressed={f.group === v} onClick={() => { setF({ ...f, group: v }); setErr('') }}>{l}</button>)}</span></div>}
      <label className="field"><span>Thang điểm</span><input inputMode="decimal" value={f.max} onChange={e => setF({ ...f, max: e.target.value })} /></label>
      <label className="field"><span>Dặn dò</span><textarea rows={3} maxLength={2000} value={f.note} onChange={e => setF({ ...f, note: e.target.value })} /></label>
      {err && <p className="msg" role="alert">{err}</p>}
      <div className="shbtns"><button type="button" onClick={onClose}>Huỷ</button><button type="submit" className="primary" disabled={busy}>{busy ? 'Đang giao…' : test ? 'Giao bài' : 'Giao phiếu'}</button></div>
    </form>
  </Drawer>
}
