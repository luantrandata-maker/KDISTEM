// Tab Phân công của Giáo viên (chốt 15/12, khung chia đôi): mỗi giáo viên một dòng (lớp, loại chương trình, khối, số phân công),
// lọc theo cột (có giá trị "Chưa phân công"), bấm dòng mở phân công của giáo viên ở khung phải; thêm: 1 giáo viên × nhiều lớp × nhiều loại.
// Site xem thử (ONLY_PH1): phân công ghi mã loại chương trình (cột subject); giáo viên chỉ thấy chủ đề của loại được giao (lib/myTracks.ts).
import { useState } from 'react'
import { type Year } from '../lib/year'
import { ONLY_PH1 } from '../lib/nav'
import { DataTable, type Col } from '../components/DataTable'
import { HeadAction } from '../components/PageFrame'
import { SplitPane, SpInfo } from '../components/SplitPane'
import { usePeople, assignLabel, type PTeacher } from './people/data'
import { AssignForm, AssignTable } from './people/assign'

type Row = PTeacher & { cls: string[]; subs: string[]; grades: number[]; n: number }
const NONE = 'Chưa phân công'

export default function Assignments({ year, years = [], orgId }: { year?: Year | null; years?: Year[]; orgId?: string | null }) {
  const p = usePeople(orgId, year, years)
  const [open, setOpen] = useState<string | null>(null)
  const [add, setAdd] = useState<{ teacherId?: string } | null>(null)
  const [msg, setMsg] = useState('')
  const note = msg && <p className="sub" role="status"><b>{msg}</b></p>

  const cur = open ? p.teachers.find(t => t.id === open) : undefined
  const pane = add
    ? <AssignForm p={p} year={year} teacherId={add.teacherId} onDone={m => { setAdd(null); if (m) { setMsg(m); p.reload() } }} />
    : cur ? <SplitPane title={cur.full_name} onClose={() => { setOpen(null); setMsg('') }}
      actions={<button type="button" className="primary" onClick={() => { setMsg(''); setAdd({ teacherId: cur.id }) }}>+ Thêm phân công</button>}>
      <SpInfo items={[['Bộ môn', cur.subject], ['Email', cur.email], ['Khối phụ trách', cur.grade ? `Khối ${cur.grade}` : '']]} />
      <AssignTable p={p} rows={p.assigns.filter(a => a.teacher_id === cur.id)} by="teacher" canEdit onChanged={p.reload} />
    </SplitPane>
    : null

  const cName = new Map(p.classes.map(c => [c.id, c]))
  const rows: Row[] = p.teachers.map(t => {
    const mine = p.assigns.filter(a => a.teacher_id === t.id && cName.has(a.class_id))
    const cls = [...new Set(mine.map(a => cName.get(a.class_id)!.name))].sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }))
    return { ...t, cls, subs: [...new Set(mine.map(a => assignLabel(p, a.subject)))], grades: [...new Set(mine.map(a => cName.get(a.class_id)!.grade))].sort((a, b) => a - b), n: mine.length }
  })
  const cols: Col<Row>[] = [
    { key: 'name', label: 'Giáo viên', fixed: true, text: r => r.full_name + ' ' + (r.email ?? ''), cell: r => <b title={r.email ?? undefined}>{r.full_name}</b> },
    { key: 'cls', label: 'Lớp', values: r => r.cls.length ? r.cls : [NONE], text: r => r.cls.join(', ') || NONE, cell: r => r.cls.join(', ') || <span className="sub">{NONE}</span> },
    { key: 'sub', label: ONLY_PH1 ? 'Loại chương trình' : 'Môn / loại chương trình', values: r => r.subs.length ? r.subs : [NONE], text: r => r.subs.join(', '), cell: r => r.subs.join(', ') || '—' },
    { key: 'g', label: 'Khối', values: r => r.grades.length ? r.grades.map(g => 'Khối ' + g) : [NONE], text: r => r.grades.join(', '), cell: r => r.grades.join(', ') || '—' },
    { key: 'n', label: 'Số phân công', num: true, text: r => String(r.n), cell: r => r.n },
    { key: 'bm', label: 'Bộ môn', off: true, text: r => r.subject ?? '', cell: r => r.subject || '—' },
  ]
  return <>
    <HeadAction><button type="button" className="primary ttadd" disabled={!p.teachers.length || !p.classes.length} onClick={() => { setMsg(''); setAdd({}) }}>+ Thêm phân công</button></HeadAction>
    {note}
    <DataTable fit id="assignments-v2" rows={rows} rowKey={r => r.id} cols={cols} noun="giáo viên" onRow={r => { setMsg(''); setAdd(null); setOpen(r.id) }}
      pane={pane} paneCols={['name', 'cls', 'sub']} selKey={add && !add.teacherId ? null : open}
      empty={!p.loaded ? 'Đang tải…' : !p.teachers.length ? 'Trường chưa có giáo viên. Thêm ở tab Danh sách.' : 'Không có giáo viên phù hợp.'} />
  </>
}
