// Cổng Giáo viên › Đào tạo của tôi › tab "Đợt của tôi" (PH2 · PR D, chốt 13/12/2026).
// Mỗi đợt GV có tên một dòng: gói, thời gian, trạng thái, kết quả. Bấm dòng: giờ và điểm từng mô-đun (training_unit_results, 210), chứng nhận.
// Quyền đọc: RLS của các bảng (GV xem dữ liệu của chính mình qua training_can_view_teacher).
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { DataTable } from '../../components/DataTable'
import { ElView } from '../../components/ElView'
import { CertView } from '../training/Certificates'
import { NoTeacher, type TProps } from './common'

type Plan = { id: string; name: string; plan_code: string | null; year_name: string | null; starts_on: string | null; ends_on: string | null; closed_at: string | null
  training_plan_items: { seq: number; program_id: string; training_programs: { title: string; is_package: boolean | null } | null }[] }
type Row = { plan: Plan; result: 'pass' | 'fail' | 'pending' | null; score: number | null; cert: { id: string; code: string | null; status: string } | null }
type UnitRes = { unit_id: string; hours: number | null; score: number | null; passed: boolean | null }
type Unit = { id: string; title: string; seq: number; program_id: string; kind: string; parent_id: string | null; hours: number | null }

const day = (d: string | null) => d ? new Date(d).toLocaleDateString('vi-VN') : ''
const num = (n: number | null | undefined) => n == null ? '—' : String(Math.round(Number(n) * 10) / 10).replace('.', ',')
const today = () => new Date().toISOString().slice(0, 10)
const stOf = (p: Plan) => p.closed_at ? 'Đã kết thúc' : p.starts_on && p.starts_on > today() ? 'Sắp diễn ra' : 'Đang diễn ra'
const pkgOf = (p: Plan) => { const it = [...p.training_plan_items].sort((a, b) => a.seq - b.seq); return (it.find(i => i.training_programs?.is_package) ?? it[0])?.training_programs?.title ?? '—' }
const RES: Record<string, [string, string]> = { pass: ['Đạt', 'good'], fail: ['Chưa đạt', 'bad'], pending: ['Chờ kết luận', 'warn'] }

export function TeacherTrainingMine({ teacherId }: TProps) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [cert, setCert] = useState<string | null>(null)
  useEffect(() => {
    if (!teacherId) return
    (async () => {
      const e = await supabase.from('training_enrollments')
        .select('plan_id, training_plans(id, name, plan_code, year_name, starts_on, ends_on, closed_at, training_plan_items(seq, program_id, training_programs(title, is_package)))').eq('teacher_id', teacherId)
      if (e.error) { setErr(e.error.message); setRows([]); return }
      const plans = ((e.data ?? []) as unknown as { training_plans: Plan | null }[]).map(x => x.training_plans).filter((p): p is Plan => !!p)
      const ids = plans.map(p => p.id)
      const [r, c] = ids.length ? await Promise.all([
        supabase.from('training_results').select('plan_id, result, total_score, score').eq('teacher_id', teacherId).in('plan_id', ids),
        supabase.from('certificates').select('id, plan_id, code, status').eq('teacher_id', teacherId).in('plan_id', ids),
      ]) : [{ data: [] }, { data: [] }]
      const res = new Map(((r.data ?? []) as { plan_id: string; result: Row['result']; total_score: number | null; score: number | null }[]).map(x => [x.plan_id, x]))
      const cs = new Map(((c.data ?? []) as { id: string; plan_id: string; code: string | null; status: string }[]).filter(x => x.status !== 'revoked').map(x => [x.plan_id, x]))
      setRows(plans.map(p => ({ plan: p, result: res.get(p.id)?.result ?? null, score: res.get(p.id)?.total_score ?? res.get(p.id)?.score ?? null, cert: cs.get(p.id) ?? null }))
        .sort((a, b) => (b.plan.starts_on ?? '').localeCompare(a.plan.starts_on ?? '')))
    })()
  }, [teacherId])
  if (!teacherId) return <NoTeacher />
  if (cert) return <CertView id={cert} back="Đợt của tôi" onBack={() => setCert(null)} />
  const cur = rows?.find(x => x.plan.id === open)
  if (cur) return <MinePlan row={cur} teacherId={teacherId} onBack={() => setOpen(null)} onCert={setCert} />
  return <>
    {err && <p className="msg" role="alert">{err}</p>}
    {!rows ? <p className="sub">Đang tải…</p> : <DataTable<Row> id="teacher-training-mine" fit rows={rows} rowKey={x => x.plan.id} noun="đợt" onRow={x => setOpen(x.plan.id)}
      empty="Bạn chưa có tên trong đợt đào tạo nào. Xem các đợt đang mở ở tab Đăng ký." cols={[
        { key: 'n', label: 'Đợt đào tạo', fixed: true, text: x => `${x.plan.name} ${x.plan.plan_code ?? ''}`, cell: x => <b title={x.plan.plan_code ?? undefined}>{x.plan.name}</b> },
        { key: 'g', label: 'Gói / chương trình', text: x => pkgOf(x.plan), values: x => [pkgOf(x.plan)], cell: x => pkgOf(x.plan) },
        { key: 't', label: 'Thời gian', text: x => x.plan.starts_on ?? '', cell: x => [day(x.plan.starts_on), day(x.plan.ends_on)].filter(Boolean).join(' – ') || '—' },
        { key: 's', label: 'Trạng thái', text: x => stOf(x.plan), cell: x => <span className={'pill ' + (x.plan.closed_at ? 'inactive' : 'good')}>{stOf(x.plan)}</span> },
        { key: 'r', label: 'Kết quả', text: x => x.result ? RES[x.result][0] : 'Chưa có', cell: x => x.result ? <span className={'pill ' + RES[x.result][1]}>{RES[x.result][0]}</span> : '—' },
        { key: 'sc', label: 'Điểm', text: x => String(x.score ?? ''), cell: x => num(x.score) },
        { key: 'c', label: 'Chứng nhận', text: x => x.cert ? 'Có' : 'Chưa có', cell: x => x.cert?.status === 'issued' ? (x.cert.code ?? 'Đã cấp') : x.cert ? 'Chờ cấp' : '—' },
      ]} />}
  </>
}

function MinePlan({ row, teacherId, onBack, onCert }: { row: Row; teacherId: string; onBack: () => void; onCert: (id: string) => void }) {
  const p = row.plan
  const [mods, setMods] = useState<(Unit & { res?: UnitRes; total: number })[] | null>(null)
  useEffect(() => {
    (async () => {
      const progs = p.training_plan_items.map(i => i.program_id)
      const [u, r] = await Promise.all([
        progs.length ? supabase.from('training_program_units').select('id, title, seq, program_id, kind, parent_id, hours').in('program_id', progs) : Promise.resolve({ data: [] }),
        supabase.from('training_unit_results').select('unit_id, hours, score, passed').eq('plan_id', p.id).eq('teacher_id', teacherId),
      ])
      const units = (u.data ?? []) as Unit[], res = new Map(((r.data ?? []) as UnitRes[]).map(x => [x.unit_id, x]))
      const seqOf = (pid: string) => p.training_plan_items.find(i => i.program_id === pid)?.seq ?? 0
      setMods(units.filter(x => x.kind === 'subject').sort((a, b) => seqOf(a.program_id) - seqOf(b.program_id) || a.seq - b.seq)
        .map(m => ({ ...m, res: res.get(m.id), total: Number(m.hours) || units.filter(c => c.parent_id === m.id).reduce((a, c) => a + (Number(c.hours) || 0), 0) })))
    })()
  }, [p.id, teacherId])
  return <ElView back="Đợt của tôi" onBack={onBack} title={p.name}
    actions={row.cert?.status === 'issued' ? <button type="button" className="primary" onClick={() => onCert(row.cert!.id)}>Xem / in chứng nhận</button> : undefined}>
    <dl className="tpkv">
      <dt>Gói / chương trình</dt><dd>{pkgOf(p)}</dd>
      <dt>Thời gian</dt><dd>{[day(p.starts_on), day(p.ends_on)].filter(Boolean).join(' – ') || '—'}</dd>
      <dt>Trạng thái</dt><dd>{stOf(p)}</dd>
      <dt>Kết quả</dt><dd>{row.result ? <span className={'pill ' + RES[row.result][1]}>{RES[row.result][0]}</span> : 'Chưa có'}{row.score != null ? ` · ${num(row.score)} điểm` : ''}</dd>
      <dt>Chứng nhận</dt><dd>{row.cert?.status === 'issued' ? row.cert.code ?? 'Đã cấp' : row.cert ? 'Chờ cấp' : 'Chưa có'}</dd>
    </dl>
    {!mods ? <p className="sub">Đang tải…</p> : <DataTable<(typeof mods)[number]> id="teacher-training-mine-mods" fitCols simple noFoot className="ttwrap" rows={mods} rowKey={m => m.id} noun="mô-đun"
      empty="Đợt chưa có mô-đun." cols={[
        { key: 'n', label: 'Mô-đun', fixed: true, w: '40%', text: m => m.title, cell: m => <b>{m.title}</b> },
        { key: 'h', label: 'Giờ đã bồi dưỡng / giờ mô-đun', text: m => String(m.res?.hours ?? ''), cell: m => `${num(m.res?.hours)} / ${num(m.total)}` },
        { key: 's', label: 'Điểm', text: m => String(m.res?.score ?? ''), cell: m => num(m.res?.score) },
        { key: 'r', label: 'Kết quả', text: m => m.res?.passed == null ? 'Chưa có' : m.res.passed ? 'Đạt' : 'Chưa đạt',
          cell: m => m.res?.passed == null ? '—' : <span className={'pill ' + (m.res.passed ? 'good' : 'bad')}>{m.res.passed ? 'Đạt' : 'Chưa đạt'}</span> },
      ]} />}
  </ElView>
}
