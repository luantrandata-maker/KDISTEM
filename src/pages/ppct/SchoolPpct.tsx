import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useStemTracks, trackLabel, TRACK_COLOR } from '../../lib/stemTracks'
import { loadFrame, loadPackages, type ProgramPackage, type ProgramTopic } from '../../lib/programFrame'
import { YearSelect } from '../../components/YearSelect'
import { schoolYear } from '../department/Governance'
import { SCHOOL_STATUS, statusOf, totalWeeks, type RestWeek } from './lib'
import { currentWeek, itemKey, lagOf, loadSchoolBundles, loadTaught, moveRange, schoolSchedule, type Move, type SchoolBundle, type Taught } from './school'
import '../../styles/ppct.css'

// Màn trường (v250, v242): danh sách bản phân phối theo khối của năm học, tiến độ đã dạy, điều chỉnh.
// Bấm Xem: lịch theo tuần của khối. Ban giám hiệu / tổ STEM chỉ được đánh dấu tuần nghỉ (các chủ đề sau lùi lại)
// và dời một chủ đề trong khoảng giữa chủ đề trước và sau; không thêm bớt, không đổi thứ tự. Có "Khôi phục theo chuẩn KDI".

type Cls = { id: string; name: string; grade: number }

export function SchoolPpct({ orgId }: { orgId: string | null }) {
  const [year, setYear] = useState(schoolYear())
  const [list, setList] = useState<SchoolBundle[]>([])
  const [taught, setTaught] = useState<Taught[]>([])
  const [classes, setClasses] = useState<Cls[]>([])
  const [pkgs, setPkgs] = useState<ProgramPackage[]>([])
  const [topics, setTopics] = useState<Map<string, ProgramTopic>>(new Map())
  const [now, setNow] = useState(0)
  const [canEdit, setCanEdit] = useState(false)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [noCal, setNoCal] = useState(false)

  async function load() {
    if (!orgId) return
    const r = await loadSchoolBundles(orgId, year)
    setList(r.list); if (r.error) setMsg([r.error, true])
    setTaught(await loadTaught(r.list.map(b => b.sp.id)))
    setLoaded(true)
    if (r.list[0]) supabase.rpc('ppct_school_can_edit', { p_school_plan: r.list[0].sp.id }).then(({ data }) => setCanEdit(!!data))
  }
  useEffect(() => {
    if (!orgId) return
    Promise.all([loadFrame(), loadPackages()]).then(([f, p]) => { setTopics(new Map(f.topics.map(t => [t.id, t]))); setPkgs(p.packages) })
    supabase.from('classes').select('id, name, grade').eq('org_id', orgId).order('name').then(({ data }) => setClasses((data ?? []) as Cls[]))
  }, [orgId])
  useEffect(() => { setOpen(null); setMsg(null); load(); if (orgId) currentWeek(orgId, year).then(w => { setNow(w.week); setNoCal(w.missing) }) }, [orgId, year])

  const rows = useMemo(() => list.map(b => {
    const s = schoolSchedule(b)
    const cls = classes.filter(c => c.grade === b.sp.grade)
    const t = taught.filter(x => x.school_plan_id === b.sp.id)
    const doneTopics = cls.length ? Math.round(cls.reduce((a, c) => a + new Set(t.filter(x => x.class_id === c.id).map(itemKey)).size, 0) / cls.length) : 0
    return { b, s, cls, doneTopics, lag: lagOf(s.items, t, cls.map(c => c.id), now) }
  }), [list, classes, taught, now])

  if (!orgId) return <p className="sub">Chọn trường để xem phân phối chương trình.</p>
  const cur = list.find(b => b.sp.id === open)
  if (cur) return <SchoolDetail b={cur} topics={topics} canEdit={canEdit} now={now} pkg={pkgs.find(p => p.id === cur.sp.package_id)}
    onBack={() => setOpen(null)} onSaved={async m => { await load(); setMsg([m, false]) }} />

  const W = Math.max(35, ...rows.map(r => totalWeeks(r.s.plan)))
  const pkgNames = [...new Set(list.map(b => pkgs.find(p => p.id === b.sp.package_id)?.name).filter(Boolean))].join(', ')
  async function accept(id: string) {
    const { error } = await supabase.rpc('ppct_school_accept', { p_school_plan: id })
    if (error) return setMsg([error.message, true])
    await load(); setMsg(['Đã lên phiên bản mới. Tuần nghỉ và tiết đã dạy được giữ nguyên.', false])
  }

  return <div className="pp">
    <div className="pp-bar"><h2 className="pp-h2">Phân phối chương trình năm học</h2><YearSelect value={year} onChange={setYear} /></div>
    {msg && <p className={'msg' + (msg[1] ? ' err' : ' ok')}>{msg[0]}</p>}
    {noCal && <p className="msg err">Chưa có lịch năm học {year}, cả lịch riêng của trường lẫn lịch chung của KDI. Chưa tính được tuần hiện tại và tiến độ.</p>}
    {list.some(b => statusOf(b.sp) !== 'approved') && <p className="msg">Có {list.filter(b => statusOf(b.sp) !== 'approved').length} khối chưa ban hành. Mở từng khối, điều chỉnh nếu cần rồi bấm <b>Gửi duyệt</b>. Giáo viên chỉ thấy lịch dạy khi bản đã được duyệt.</p>}
    <div className="pp-note">Trường dùng <b>{pkgNames || 'gói STEM'}</b>. Bản phân phối do KDI phát hành, tự áp dụng cho mọi lớp của khối. Trường chỉ được dời tuần, không thêm bớt hay đổi thứ tự chủ đề. Điều chỉnh xong (hoặc giữ nguyên) thì gửi duyệt; duyệt xong bản được ban hành và giáo viên nhận thông báo.</div>
    <div className="pp-stats">
      <div><span>Khối đang học</span><b>{list.length}</b></div>
      <div><span>Lớp áp dụng</span><b>{rows.reduce((a, r) => a + r.cls.length, 0)}</b></div>
      <div><span>Tuần hiện tại</span><b>{Math.max(0, Math.min(now, W))}</b><i> / {W}</i></div>
      <div><span>Khối chậm tiến độ</span><b className={rows.some(r => r.lag) ? 'bad' : ''}>{rows.filter(r => r.lag).length}</b></div>
    </div>
    {loaded && !list.length && !msg && <p className="sub pp-empty">Trường chưa có bản phân phối nào trong năm học này. Khi KDI gán gói STEM và phát hành bản chuẩn của khối, bản của trường tự có ở đây.</p>}
    {list.length > 0 && <table className="table pp-tbl">
      <thead><tr><th>Khối</th><th>Bản phân phối</th><th>Gói</th><th>Phiên bản</th><th>Trạng thái</th><th>Lớp</th><th style={{ width: 240 }}>Đã dạy</th><th>Tiến độ</th><th>Điều chỉnh</th><th /></tr></thead>
      <tbody>{rows.map(({ b, s, cls, doneTopics, lag }) => {
        const pick = s.total < s.all
        const nMove = b.moves.length
        return <tr key={b.sp.id}>
          <td><b>K{b.sp.grade}</b></td>
          <td><button type="button" className="linkbtn pp-big" onClick={() => setOpen(b.sp.id)}>{b.plan.name}</button>
            <div className="sub">{pick ? `Trường chọn ${s.total}/${s.all} chủ đề · lịch đã dồn lên` : `${s.total} chủ đề`}</div></td>
          <td>{pkgs.find(p => p.id === b.sp.package_id)?.name ?? '—'}</td>
          <td><span className="pp-pill info">v{b.plan.version}</span>
            {b.pending && <div className="pp-pend"><span className="pp-pill ok">v{b.pending.version} mới</span>
              {b.sp.pending_mode === 'confirm' ? (canEdit ? <button type="button" className="linkbtn" onClick={() => accept(b.sp.id)}>Lên v{b.pending.version}</button> : <span className="sub">chờ xác nhận</span>)
                : <span className="sub">từ học kỳ sau</span>}
              {b.sp.pending_deadline && <span className="sub"> · hạn {new Date(b.sp.pending_deadline).toLocaleDateString('vi-VN')}</span>}</div>}</td>
          <td>{(() => { const st = SCHOOL_STATUS[statusOf(b.sp)]; return <span className={'pp-pill ' + st[1]}>{st[0]}</span> })()}</td>
          <td>{cls.length} lớp</td>
          <td><div className="pp-prog"><i style={{ width: `${s.total ? Math.min(100, doneTopics / s.total * 100) : 0}%` }} /></div>
            <span className="sub">{doneTopics}/{s.total} chủ đề · tuần {Math.max(0, Math.min(now, totalWeeks(s.plan)))}/{totalWeeks(s.plan)}</span></td>
          <td>{!cls.length ? <span className="sub">Chưa có lớp</span> : lag ? <span className={'pp-pill ' + (lag > 1 ? 'bad' : 'warn')}>Chậm {lag} tuần</span> : <span className="pp-pill ok">Đúng tiến độ</span>}</td>
          <td>{nMove || b.rests.length ? <span className="pp-pill warn">{[nMove && `Đã dời ${nMove} chủ đề`, b.rests.length && `nghỉ ${b.rests.length} tuần`].filter(Boolean).join(' · ')}</span> : <span className="sub">Theo chuẩn</span>}</td>
          <td><button type="button" className="linkbtn" onClick={() => setOpen(b.sp.id)}>Xem ›</button></td>
        </tr>
      })}</tbody>
    </table>}
    {list.some(b => b.pending) && <p className="sub">Khi lên phiên bản mới, các tuần nghỉ trường đã đánh dấu và tiết đã dạy được giữ nguyên; chủ đề đã dời tuần trở về theo chuẩn.</p>}
  </div>
}

function SchoolDetail({ b, topics, canEdit, now, pkg, onBack, onSaved }: {
  b: SchoolBundle; topics: Map<string, ProgramTopic>; canEdit: boolean; now: number; pkg?: ProgramPackage; onBack: () => void; onSaved: (m: string) => Promise<void>
}) {
  const { tracks } = useStemTracks()
  const [rests, setRests] = useState<RestWeek[]>(b.rests)
  const [moves, setMoves] = useState<Move[]>(b.moves)
  const [hk, setHk] = useState<1 | 2>(now > b.plan.weeks_hk1 ? 2 : 1)
  const [addRest, setAddRest] = useState(false)
  const [rw, setRw] = useState('')
  const [rl, setRl] = useState('')
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [busy, setBusy] = useState(false)
  const st = statusOf(b.sp)
  const ed = canEdit && st !== 'pending'   // đang chờ duyệt thì không sửa
  const dirty = JSON.stringify(rests) !== JSON.stringify(b.rests) || JSON.stringify(moves) !== JSON.stringify(b.moves)
  const s = schoolSchedule({ ...b, rests, moves })
  const W = totalWeeks(s.plan)
  const restOf = new Map(s.plan.rest_weeks.map(r => [r.week, r]))
  const schoolRest = new Set(rests.map(r => r.week))
  const title = (id: string) => topics.get(id)?.title ?? '(chủ đề)'
  const pick = (code: string) => !!(tracks.find(t => t.code === code) as { school_pick_topics?: boolean } | undefined)?.school_pick_topics

  function setMove(k: number, w: number) {
    const it = s.items[k]
    setMoves(m => { const rest = m.filter(x => itemKey(x) !== itemKey(it)); return w === it.natural ? rest : [...rest, { slot: it.slot, topic_id: it.topic_id, week_from: w }] })
  }
  function markRest() {
    const w = Number(rw)
    if (!w || w < 1 || w > W) return setErr(`Tuần nghỉ phải từ 1 đến ${W}.`)
    if (restOf.has(w)) return setErr(`Tuần ${w} đã là tuần nghỉ.`)
    setErr(''); setRests(r => [...r, { week: w, label: rl.trim() || 'Nghỉ' }].sort((a, c) => a.week - c.week)); setRw(''); setRl(''); setAddRest(false)
  }
  async function save() {
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('ppct_school_save', { p_school_plan: b.sp.id, p_rest: rests, p_moves: moves })
    setBusy(false)
    if (error) return setErr(error.message)
    const m1 = st === 'approved' ? 'Đã lưu. Bản về nháp, bấm Gửi duyệt để ban hành lại.' : 'Đã lưu điều chỉnh của trường. Bấm Gửi duyệt khi xong.'
    setOk(m1); await onSaved(st === 'approved' ? 'Đã lưu. Bản về nháp, bấm Gửi duyệt để ban hành lại.' : 'Đã lưu điều chỉnh của trường. Bấm Gửi duyệt khi xong.')
  }
  async function submit() {
    setBusy(true); setErr('')
    const { data, error } = await supabase.rpc('ppct_school_submit', { p_school_plan: b.sp.id })
    setBusy(false)
    if (error) return setErr(/ppct_school_submit|schema cache/i.test(error.message) ? 'Hãy chạy migration 174 trên Supabase.' : error.message)
    setOk(data === 'approved' ? 'Đã gửi duyệt và được duyệt ngay (loại hồ sơ này đang tạm tắt duyệt). Bản đã ban hành, giáo viên đã nhận thông báo.'
      : 'Đã gửi duyệt. Bản sẽ ban hành khi được duyệt trong Hộp phê duyệt.')
    await onSaved(data === 'approved' ? 'Đã gửi duyệt và được duyệt ngay (loại hồ sơ này đang tạm tắt duyệt). Bản đã ban hành, giáo viên đã nhận thông báo.'
      : 'Đã gửi duyệt. Bản sẽ ban hành khi được duyệt trong Hộp phê duyệt.')
  }
  const reset = () => { setRests([]); setMoves([]) }

  const from = hk === 1 ? 1 : b.plan.weeks_hk1 + 1
  const to = hk === 1 ? b.plan.weeks_hk1 : W
  const rows: React.ReactNode[] = []
  const byStart = new Map<number, number[]>(); s.items.forEach((i, k) => byStart.set(i.week_from, [...(byStart.get(i.week_from) ?? []), k]))
  for (let w = from; w <= Math.max(to, hk === 2 ? Math.max(0, ...s.items.map(i => i.week_to)) : 0); w++) {
    const r = restOf.get(w)
    if (r) {
      rows.push(<tr key={'r' + w} className="pp-rest"><td>Tuần {w}</td><td /><td colSpan={2}>⛔ Tuần nghỉ · {r.label}{schoolRest.has(w) && <span className="sub"> · trường đánh dấu, các chủ đề sau lùi 1 tuần</span>}</td>
        <td>{ed && schoolRest.has(w) && <button type="button" className="linkbtn" onClick={() => setRests(x => x.filter(y => y.week !== w))}>Bỏ tuần nghỉ</button>}</td></tr>)
      continue
    }
    for (const k of byStart.get(w) ?? []) {
      const i = s.items[k]; const range = moveRange(i, s.plan)
      const shifted = i.week_from !== i.std_from
      rows.push(<tr key={itemKey(i)} className={shifted ? 'pp-moved' : ''}>
        <td><b>{i.week_from === i.week_to ? `Tuần ${i.week_from}` : `Tuần ${i.week_from}–${i.week_to}`}</b>
          {shifted && <s className="sub"> Tuần {i.std_from}</s>}</td>
        <td>{k + 1}</td>
        <td>{title(i.topic_id)} <span className="progchip" style={{ background: TRACK_COLOR[i.track_code], color: '#fff', marginLeft: 6 }}>{trackLabel(i.track_code)}</span>
          {pick(i.track_code) && <span className="pp-pill warn">Trường chọn</span>}</td>
        <td>{i.periods}</td>
        <td>{ed ? <select value={i.week_from} aria-label="Đổi tuần" title="Lùi chủ đề sang tuần sau, các chủ đề sau lùi theo" onChange={e => setMove(k, +e.target.value)}>
          {range.map(x => <option key={x} value={x}>Tuần {x}{x === i.natural && i.moved ? ' (bỏ dời)' : ''}</option>)}
        </select> : null}</td>
      </tr>)
    }
  }

  return <div className="pp">
    <div className="pp-crumb"><button type="button" className="linkbtn" onClick={onBack}>Phân phối chương trình</button> / <b>{b.plan.name}</b></div>
    {canEdit && <div className="pp-actions">
      {dirty ? <>
        <button type="button" disabled={busy} onClick={() => { setRests(b.rests); setMoves(b.moves) }}>Huỷ</button>
        <button type="button" className="primary" disabled={busy} onClick={save}>Lưu</button>
      </> : (st === 'draft' || st === 'rejected') && <button type="button" className="primary" disabled={busy} onClick={submit}
        title="Không điều chỉnh gì thì gửi luôn bản theo chuẩn KDI">Gửi duyệt</button>}
      {st === 'pending' && <span className="sub">Đang chờ duyệt, chưa sửa được. Rút hồ sơ trong Hộp phê duyệt nếu cần sửa.</span>}
      <span className="pp-sp" />
      {ed && <button type="button" className="linkbtn" disabled={!rests.length && !moves.length} onClick={reset}>↻ Khôi phục theo chuẩn KDI</button>}
    </div>}
    {canEdit && dirty && st === 'approved' && <p className="msg">Bản này đã ban hành. Lưu thay đổi thì bản về nháp và cần gửi duyệt lại; giáo viên tạm không thấy lịch cho tới khi được duyệt.</p>}
    <div className="pp-title"><h2>{b.plan.name}</h2><span className="pp-pill info">Chuẩn KDI · v{b.plan.version}</span><span className={'pp-pill ' + SCHOOL_STATUS[st][1]}>{SCHOOL_STATUS[st][0]}</span>
      {(moves.length > 0 || rests.length > 0) && <span className="pp-pill warn">{[moves.length && `Trường đã dời ${moves.length} chủ đề`, rests.length && `nghỉ ${rests.length} tuần`].filter(Boolean).join(' · ')}</span>}
      <span className="pp-sp" />
      {ed && <button type="button" onClick={() => setAddRest(a => !a)}>⛔ Đánh dấu tuần nghỉ</button>}
    </div>
    {addRest && <div className="pp-addrest pp-box">
      <input type="number" placeholder="Tuần" value={rw} onChange={e => setRw(e.target.value)} aria-label="Tuần nghỉ" />
      <input placeholder="Lý do (thi, lễ...)" value={rl} onChange={e => setRl(e.target.value)} aria-label="Lý do nghỉ" />
      <button type="button" className="primary" onClick={markRest}>Đánh dấu</button><button type="button" onClick={() => setAddRest(false)}>Huỷ</button>
    </div>}
    {err && <p className="msg err">{err}</p>}
    {ok && <p className="msg ok">{ok}</p>}
    {s.items.some(i => i.week_to > W) && <p className="msg err">Lịch đã vượt tuần {W} cuối năm. Bỏ bớt tuần nghỉ hoặc dời tuần để kịp dạy hết chủ đề.</p>}
    <div className="pp-note"><b>Trường chỉ được đánh dấu tuần nghỉ hoặc dời tuần.</b> Dời một chủ đề sang tuần sau thì các chủ đề sau lùi theo. Không thêm, bớt hay đổi thứ tự chủ đề. Muốn đổi nội dung thì liên hệ KDI.
      {pkg && <> Gói: <b>{pkg.name}</b>.</>}{s.total < s.all && <> Trường chọn {s.total}/{s.all} chủ đề, lịch đã dồn lên.</>}</div>
    <div className="pp-vbar">
      <button type="button" className={'pp-v' + (hk === 1 ? ' on' : '')} onClick={() => setHk(1)}>Học kỳ 1</button>
      <button type="button" className={'pp-v' + (hk === 2 ? ' on' : '')} onClick={() => setHk(2)}>Học kỳ 2</button>
    </div>
    <div className="tablewrap"><table className="table pp-list">
      <thead><tr><th style={{ width: 170 }}>Tuần</th><th style={{ width: 40 }}>#</th><th>Chủ đề/ Dự án</th><th style={{ width: 70 }}>Số tiết</th><th style={{ width: 190 }}>{ed ? 'Đổi tuần' : ''}</th></tr></thead>
      <tbody>{rows}</tbody>
    </table></div>
  </div>
}
