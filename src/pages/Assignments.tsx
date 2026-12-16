// Phân công giảng dạy (chốt 15/12): ma trận, hai cách xem.
// - Theo lớp: mỗi dòng một lớp (nhóm theo khối), mỗi cột một loại chương trình, ô ghi giáo viên phụ trách;
//   ô trống của loại có trong gói có nút "+ Gán giáo viên", loại không có trong gói của khối ghi mờ.
// - Theo giáo viên: mỗi dòng một giáo viên, cột loại chương trình ghi các lớp, Số lớp, Tiết/tuần (theo phân phối đang dùng);
//   giáo viên chưa phân công nằm cuối, nền vàng.
// Bấm dòng mở khung phải (phân công của lớp / giáo viên, xoá trong ⋮); thêm: 1 giáo viên × nhiều lớp × nhiều loại.
// Site xem thử (ONLY_PH1): phân công ghi mã loại chương trình (cột subject); giáo viên chỉ thấy chủ đề của loại được giao (lib/myTracks.ts).
import { useState, type ReactNode } from 'react'
import { type Year } from '../lib/year'
import { DataTable, type Col } from '../components/DataTable'
import { HeadAction } from '../components/PageFrame'
import { SplitPane, SpInfo } from '../components/SplitPane'
import { TrackName } from '../components/TrackName'
import { trackName as trackLabel, useStemTracks } from '../lib/stemTracks'   // tiêu đề cột dạng chữ (Lọc theo cột, Ẩn / hiện cột)
import { useViewMode } from '../components/ViewToggle'
import { usePeople, assignLabel, classTracks, weekPeriods, type PClass, type PTeacher } from './people/data'
import { AssignForm, AssignTable } from './people/assign'

const initial = (n: string) => (n.trim().split(/\s+/).pop() ?? '?').charAt(0).toUpperCase()
const fmt = (n: number) => (Math.round(n * 10) / 10).toLocaleString('vi-VN')
type TRow = PTeacher & { by: Record<string, string[]>; n: number; per: number | null }

export default function Assignments({ year, years = [], orgId }: { year?: Year | null; years?: Year[]; orgId?: string | null }) {
  const p = usePeople(orgId, year, years)
  useStemTracks()   // tên loại chương trình ở tiêu đề cột: vẽ lại khi danh mục loại CT tải xong
  const [by, setBy] = useViewMode('assign-by', 'cards', true)   // cards = Theo lớp, list = Theo giáo viên
  const [open, setOpen] = useState<{ k: 'class' | 'teacher'; id: string } | null>(null)
  const [add, setAdd] = useState<{ teacherId?: string; classIds?: string[]; subs?: string[] } | null>(null)
  const [msg, setMsg] = useState('')
  const byClass = by === 'cards'

  // Cột: các loại chương trình trong gói của trường (theo thứ tự khối), thêm môn / loại đã phân công mà gói không còn
  const tracks = [...new Set([...[...p.tracksOf.keys()].sort((a, b) => a - b).flatMap(g => p.tracksOf.get(g) ?? []), ...p.assigns.map(a => a.subject)])]
  const tName = (id: string) => p.teachers.find(t => t.id === id)?.full_name ?? '—'
  const cls = [...p.classes].sort((a, b) => a.grade - b.grade || a.name.localeCompare(b.name, 'vi', { numeric: true }))
  const who = (c: PClass, t: string) => p.assigns.filter(a => a.class_id === c.id && a.subject === t).map(a => a.teacher_id)
  const can = (c: PClass, t: string) => classTracks(p, c).includes(t)

  // Ô số đầu màn: ô đã gán / chưa gán (theo lớp), giáo viên có lớp / chưa (theo giáo viên)
  const cells = cls.flatMap(c => classTracks(p, c).map(t => who(c, t).length > 0))
  const busy = new Set(p.assigns.filter(a => p.classes.some(c => c.id === a.class_id)).map(a => a.teacher_id))
  const free = p.teachers.filter(t => t.status === 'active' && !busy.has(t.id))
  const pairs = p.assigns.filter(a => p.classes.some(c => c.id === a.class_id))
  const perOf = (tid: string) => {
    const l = pairs.filter(a => a.teacher_id === tid).map(a => weekPeriods(p, p.classes.find(c => c.id === a.class_id)!, a.subject))
    return l.some(x => x != null) ? l.reduce<number>((n, x) => n + (x ?? 0), 0) : null
  }
  const pers = [...busy].map(perOf).filter((x): x is number => x != null)
  const stats: { label: string; value: ReactNode; tone?: 'warn' }[] = (byClass
    ? [{ label: 'Ô đã có giáo viên', value: `${cells.filter(Boolean).length}/${cells.length}` },
      { label: 'Ô chưa gán', value: cells.filter(x => !x).length, tone: cells.some(x => !x) ? 'warn' : undefined },
      { label: 'Giáo viên STEM', value: busy.size }]
    : [{ label: 'Giáo viên đã có lớp', value: `${busy.size}/${p.teachers.filter(t => t.status === 'active').length}` },
      { label: 'Giáo viên chưa phân công', value: free.length, tone: free.length ? 'warn' : undefined },
      { label: 'Tiết/tuần trung bình', value: pers.length ? fmt(pers.reduce((a, b) => a + b, 0) / pers.length) : '—' }])
  // Dải số mỏng trên bảng (chốt 16/12), thay ba ô số lớn
  const tiles = <div className="pcstrip">{stats.map(x => <span key={x.label}>{x.label}<b className={x.tone}>{x.value}</b></span>)}</div>

  const gather = (e: React.MouseEvent, a: NonNullable<typeof add>) => { e.stopPropagation(); setMsg(''); setAdd(a) }
  const chip = (id: string) => <span key={id} className="pcwho"><i aria-hidden="true">{initial(tName(id))}</i>{tName(id)}</span>

  // Theo lớp
  const classCols: Col<PClass>[] = [
    { key: 'name', label: 'Lớp', fixed: true, w: '9%', text: c => c.name, cell: c => <b>{c.name}</b> },
    ...tracks.map((t): Col<PClass> => ({
      key: 't:' + t, label: p.trackCodes.has(t) ? trackLabel(t) : assignLabel(p, t), thClass: 'c-trk',
      values: c => { const w = who(c, t); return w.length ? w.map(tName) : can(c, t) ? ['Chưa gán'] : ['Không có trong gói'] },
      text: c => who(c, t).map(tName).join(', '),
      cell: c => { const w = who(c, t)
        return w.length ? <span className="pcwhos">{w.map(chip)}</span>
          : can(c, t) ? <button type="button" className="pcadd" disabled={!p.teachers.length} onClick={e => gather(e, { classIds: [c.id], subs: [t] })}>+ Gán giáo viên</button>
          : <span className="pcna">Không có trong gói</span> },
    })),
  ]
  const gradeRow = (c: PClass, prev: PClass | undefined, span: number) => prev?.grade === c.grade ? null
    : <tr className="grprow"><td colSpan={span}><b>Khối {c.grade}</b> <small className="sub">· {cls.filter(x => x.grade === c.grade).length} lớp</small></td></tr>

  // Theo giáo viên
  const tRows: TRow[] = p.teachers.map(t => {
    const mine = pairs.filter(a => a.teacher_id === t.id)
    const byT: Record<string, string[]> = {}
    for (const a of mine) { const c = p.classes.find(x => x.id === a.class_id); if (c) (byT[a.subject] ??= []).push(c.name) }
    Object.values(byT).forEach(l => l.sort((a, b) => a.localeCompare(b, 'vi', { numeric: true })))
    return { ...t, by: byT, n: new Set(mine.map(a => a.class_id)).size, per: perOf(t.id) }
  }).sort((a, b) => Number(!a.n) - Number(!b.n) || a.full_name.localeCompare(b.full_name, 'vi'))
  const teacherCols: Col<TRow>[] = [
    { key: 'name', label: 'Giáo viên', fixed: true, text: r => r.full_name + ' ' + (r.subject ?? ''),
      cell: r => <span className="pcgv"><i aria-hidden="true">{initial(r.full_name)}</i><span><b>{r.full_name}</b><small>{r.subject || '—'}</small></span></span> },
    ...tracks.map((t): Col<TRow> => ({
      key: 't:' + t, label: p.trackCodes.has(t) ? trackLabel(t) : assignLabel(p, t), thClass: 'c-trk',
      values: r => r.by[t] ?? [], text: r => (r.by[t] ?? []).join(', '),
      // ô trống: "+ Gán" mở form gán lớp cho giáo viên với loại chương trình này (chốt 16/12, giống bảng Theo lớp)
      cell: r => r.by[t]?.length ? <span className="pctags">{r.by[t].map(n => <span key={n} className="pctag">{n}</span>)}</span>
        : <span className="pcset"><button type="button" className="pcadd" disabled={!p.classes.length} onClick={e => gather(e, { teacherId: r.id, subs: [t] })}>+ Gán</button></span>,
    })),
    { key: 'n', label: 'Số lớp', num: true, text: r => String(r.n), cell: r => r.n },
    { key: 'per', label: 'Tiết/tuần', num: true, text: r => r.per == null ? '' : fmt(r.per), cell: r => r.per == null ? '—' : fmt(r.per) },
    { key: 'st', label: 'Phân công', off: true, values: r => [r.n ? 'Đã phân công' : 'Chưa phân công'], text: r => r.n ? 'Đã phân công' : 'Chưa phân công',
      cell: r => r.n ? 'Đã phân công' : 'Chưa phân công' },
  ]

  // Khung phải
  const curC = open?.k === 'class' ? p.classes.find(c => c.id === open.id) : undefined
  const curT = open?.k === 'teacher' ? p.teachers.find(t => t.id === open.id) : undefined
  const close = () => { setOpen(null); setAdd(null); setMsg('') }
  const pane: ReactNode = add
    ? <AssignForm key={JSON.stringify(add)} p={p} year={year} teacherId={add.teacherId} classIds={add.classIds} subs={add.subs} onDone={m => { setAdd(null); if (m) { setMsg(m); p.reload() } }} />
    : curC ? <SplitPane title={curC.name} onClose={close}
      actions={<button type="button" className="primary" disabled={!p.teachers.length} onClick={() => { setMsg(''); setAdd({ classIds: [curC.id] }) }}>+ Thêm phân công</button>}>
      <SpInfo items={[['Khối', String(curC.grade)], ['Sĩ số', String(p.size[curC.id] ?? 0)],
        ['Loại chương trình', classTracks(p, curC).length ? classTracks(p, curC).map((t, i) => <span key={t}>{i > 0 && ', '}<TrackName code={t} /></span>) : '']]} />
      <AssignTable p={p} rows={p.assigns.filter(a => a.class_id === curC.id)} by="class" canEdit onChanged={p.reload} />
    </SplitPane>
    : curT ? <SplitPane title={curT.full_name} onClose={close}
      actions={<button type="button" className="primary" disabled={!p.classes.length} onClick={() => { setMsg(''); setAdd({ teacherId: curT.id }) }}>+ Thêm phân công</button>}>
      <SpInfo items={[['Bộ môn', curT.subject], ['Email', curT.email], ['Tiết/tuần', (() => { const x = perOf(curT.id); return x == null ? '' : fmt(x) })()]]} />
      <AssignTable p={p} rows={p.assigns.filter(a => a.teacher_id === curT.id)} by="teacher" canEdit onChanged={p.reload} />
    </SplitPane>
    : null

  const toggle = <span className="segmented viewtoggle" role="group" aria-label="Cách xem">
    <button type="button" className={byClass ? 'on' : ''} aria-pressed={byClass} onClick={() => { setBy('cards'); close() }}>Theo lớp</button>
    <button type="button" className={!byClass ? 'on' : ''} aria-pressed={!byClass} onClick={() => { setBy('list'); close() }}>Theo giáo viên</button>
  </span>
  const empty = !p.loaded ? 'Đang tải…' : byClass ? 'Chưa có lớp nào trong năm học này.' : 'Trường chưa có giáo viên.'
  return <>
    <HeadAction><button type="button" className="primary ttadd" disabled={!p.teachers.length || !p.classes.length} onClick={() => { setMsg(''); setOpen(null); setAdd({}) }}>+ Thêm phân công</button></HeadAction>
    {msg && <p className="sub" role="status"><b>{msg}</b></p>}
    {byClass
      ? <DataTable key="c" fit report id="assign-matrix-class" rows={cls} rowKey={c => c.id} cols={classCols} noun="lớp" groupRows={gradeRow} right={toggle} band={tiles}
        onRow={c => { setMsg(''); setAdd(null); setOpen({ k: 'class', id: c.id }) }} pane={pane} paneCols={['name', ...tracks.map(t => 't:' + t)]}
        selKey={open?.k === 'class' ? open.id : null} empty={empty} />
      : <DataTable key="t" fit report id="assign-matrix-teacher" rows={tRows} rowKey={r => r.id} cols={teacherCols} noun="giáo viên" right={toggle} band={tiles}
        onRow={r => { setMsg(''); setAdd(null); setOpen({ k: 'teacher', id: r.id }) }} pane={pane} paneCols={['name', 'n', 'per']}
        selKey={open?.k === 'teacher' ? open.id : null} empty={empty} />}
  </>
}
