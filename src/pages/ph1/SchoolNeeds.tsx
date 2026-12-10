import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { DataTable } from '../../components/DataTable'
import { Drawer } from '../../components/Drawer'
import { Progress } from '../../components/Dash'
import type { ProgramTopic } from '../../lib/programFrame'
import { GradeTopics, byWeek, missRows } from './GradeTopics'
import { SOON_WEEKS, pct, type Issue, type SchoolStatus } from './status'

type Cls = { plan_id: string; grade: number; class_id: string; class_name: string; total: number; planned: number; taught: number; last_at: string | null; last_by: string | null }

export type NeedView = 'slow' | 'missing'
export type NeedAct = Partial<Record<Issue['kind'], () => void>>

/** Các nhãn cần hỗ trợ của một trường: mục có trong act thì bấm được (không mở dòng của bảng chứa nó) */
export function IssuePills({ s, act }: { s: SchoolStatus; act: NeedAct }) {
  return <span className="dash-issues">{s.issues.map(i => { const f = act[i.kind]
    return f ? <button key={i.text} type="button" className={'pill linkpill ' + i.tone} onClick={e => { e.stopPropagation(); f() }}>{i.text} ›</button>
      : <span key={i.text} className={'pill ' + i.tone}>{i.text}</span> })}</span>
}

/** Ngăn chi tiết của một mục: tiến độ dạy từng lớp hoặc chủ đề sắp dạy chưa ban hành học liệu */
export function NeedDrawer({ s, view, year, topics, admin, onClose, onBack }: { s: SchoolStatus; view: NeedView; year: string; topics: ProgramTopic[]; admin: boolean; onClose: () => void; onBack?: () => void }) {
  return view === 'slow' ? <SlowClasses s={s} year={year} onClose={onClose} onBack={onBack} />
    : <GradeTopics title={`${s.name} · học liệu chưa ban hành ${SOON_WEEKS} tuần tới`} showGrade missing admin={admin} rows={s.gs.flatMap(g => missRows(g, topics, s.week ?? 1)).sort(byWeek)} onClose={onClose} />
}

/** Dải "Cần hỗ trợ" ở trang một trường (chốt 08/12): bấm từng mục để xem chi tiết hoặc tới đúng màn xử lý.
 *  Phân phối, lịch năm học → Phân phối của trường; chưa gán chủ đề → sửa gói; dạy chậm → tiến độ từng lớp; chưa ban hành học liệu → chủ đề chưa ban hành */
export function SchoolNeeds({ s, year, topics, admin, openPpct, onAssign }: { s: SchoolStatus; year: string; topics: ProgramTopic[]; admin: boolean; openPpct?: () => void; onAssign?: () => void }) {
  const [view, setView] = useState<NeedView | null>(null)
  if (!s.issues.length) return null
  return <div className="spneed"><b>Cần hỗ trợ</b>
    <IssuePills s={s} act={{ empty: onAssign, cal: openPpct, plan: openPpct, pending: openPpct, slow: () => setView('slow'), missing: () => setView('missing') }} />
    {view && <NeedDrawer s={s} view={view} year={year} topics={topics} admin={admin} onClose={() => setView(null)} />}
  </div>
}

/** Tiến độ dạy từng lớp của các khối đã ban hành, lớp chậm nhất lên đầu */
function SlowClasses({ s, year, onClose, onBack }: { s: SchoolStatus; year: string; onClose: () => void; onBack?: () => void }) {
  const [rows, setRows] = useState<Cls[] | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    const ids = new Set(s.gs.map(g => g.plan?.id))
    supabase.rpc('ph1_progress_classes', { p_year: year }).then(({ data, error }) => { if (error) setErr(error.message)
      setRows(((data ?? []) as Cls[]).filter(c => ids.has(c.plan_id)).sort((a, b) => pct(b.planned - b.taught, b.total) - pct(a.planned - a.taught, a.total) || a.class_name.localeCompare(b.class_name, 'vi', { numeric: true }))) })
  }, [s.org_id, year])   // eslint-disable-line react-hooks/exhaustive-deps
  const late = (c: Cls) => Math.max(0, c.planned - c.taught)
  const gs = s.gs.filter(g => g.total).map(g => 'K' + g.grade).join(', ')
  return <Drawer closeOnOutside title={`${s.name} · tiến độ dạy${s.week ? ` tới tuần ${s.week}` : ''}`} onClose={onClose} onBack={onBack}>
    {err && <p className="warnline" role="alert">{err}</p>}
    <DataTable id="ph1-slow-classes" className="ttwrap" fitCols simple noFoot noTools rows={rows ?? []} rowKey={c => c.plan_id + c.class_id} noun="lớp"
      empty={rows ? `Chưa có lớp nào ở khối đã ban hành (${gs}) nên chưa ghi nhận được tiết dạy.` : 'Đang tải…'}
      cols={[
        { key: 'c', label: 'Lớp', fixed: true, w: '13%', text: c => c.class_name, cell: c => <b>{c.class_name}</b> },
        { key: 'd', label: 'Đã dạy', w: '13%', text: c => String(c.taught), cell: c => `${c.taught} tiết` },
        { key: 'p', label: 'Kế hoạch', w: '15%', text: c => String(c.planned), cell: c => `${c.planned}/${c.total} tiết` },
        { key: 'l', label: 'Chậm', w: '13%', text: c => String(late(c)), cell: c => late(c) ? <b className="dash-bad">{late(c)} tiết</b> : <span className="pill good">Đúng</span> },
        { key: 'g', label: 'Tiến độ', w: '22%', text: c => String(pct(c.taught, c.total)), cell: c => <Progress pct={c.total ? pct(c.taught, c.total) : null} plan={c.total ? pct(c.planned, c.total) : null} /> },
        { key: 'a', label: 'Ghi nhận gần nhất', text: c => c.last_at ?? '', cell: c => c.last_at ? `${new Date(c.last_at).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}${c.last_by ? ' · ' + c.last_by : ''}` : <span className="sub">Chưa ghi nhận</span> },
      ]} />
  </Drawer>
}
