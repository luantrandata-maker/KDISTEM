// Phân hệ 2 · Đợt đào tạo › Theo tiêu chí (249, chốt 22/12, bản 1): giáo viên × tiêu chí của các mô-đun trong đợt.
// Tiêu chí ✓ khi giáo viên Đạt mô-đun có tiêu chí đó (training_unit_results.passed) hoặc đã có chứng nhận của đợt
// (cùng quy tắc với teacher_criteria_trained). Dòng Tổng đếm số giáo viên đạt từng tiêu chí.
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { DataTable, type Col } from '../../components/DataTable'
import { InfoTip } from '../../components/InfoTip'
import { useCompetencyCodes } from './ModuleInfo'
import type { PtEnr } from './PlanTeachers'

type Mod = { unit_id: string; title: string }
export function PlanCriteria({ planId, enr, names }: { planId: string; enr: PtEnr[]; names: Map<string, string> }) {
  const all = useCompetencyCodes()
  const [mods, setMods] = useState<(Mod & { codes: string[] })[] | null>(null)
  const [passed, setPassed] = useState<{ teacher_id: string; unit_id: string }[]>([])
  const [certs, setCerts] = useState<Set<string>>(new Set())
  useEffect(() => {
    (async () => {
      const [m, u, c] = await Promise.all([
        supabase.rpc('training_plan_modules', { p_plan: planId }),
        supabase.from('training_unit_results').select('teacher_id, unit_id').eq('plan_id', planId).eq('passed', true),
        supabase.from('certificates').select('teacher_id').eq('plan_id', planId).eq('status', 'issued').is('revoked_at', null),
      ])
      const ms = (m.data as Mod[]) ?? []
      const { data: us } = ms.length ? await supabase.from('training_program_units').select('id, competency_codes').in('id', ms.map(x => x.unit_id)) : { data: [] }
      const cm = new Map(((us ?? []) as { id: string; competency_codes: string[] | null }[]).map(x => [x.id, x.competency_codes ?? []]))
      setMods(ms.map(x => ({ ...x, codes: cm.get(x.unit_id) ?? [] })))
      setPassed((u.data as { teacher_id: string; unit_id: string }[]) ?? [])
      setCerts(new Set(((c.data ?? []) as { teacher_id: string }[]).map(x => x.teacher_id)))
    })()
  }, [planId])

  // Tiêu chí của đợt, theo thứ tự trong khung năng lực
  const codes = useMemo(() => {
    const inPlan = new Set((mods ?? []).flatMap(m => m.codes))
    const known = all.filter(c => inPlan.has(c.code)).map(c => ({ code: c.code, name: c.name }))
    return [...known, ...[...inPlan].filter(c => !known.some(k => k.code === c)).map(c => ({ code: c, name: c }))]
  }, [mods, all])
  type Row = { id: string; name: string; school: string; got: Set<string> }
  const rows: Row[] = useMemo(() => enr.filter(e => e.teachers).map(e => {
    const got = new Set<string>(certs.has(e.teacher_id) ? (mods ?? []).flatMap(m => m.codes)
      : passed.filter(p => p.teacher_id === e.teacher_id).flatMap(p => mods?.find(m => m.unit_id === p.unit_id)?.codes ?? []))
    return { id: e.teacher_id, name: e.teachers!.full_name, school: names.get(e.teachers!.org_id) ?? '—', got }
  }), [enr, mods, passed, certs, names])

  if (!mods) return <p className="sub">Đang tải…</p>
  if (!codes.length) return <p className="sub">Các mô-đun của đợt chưa gắn tiêu chí năng lực.</p>
  const cols: Col<Row>[] = [
    { key: 'name', label: 'Giáo viên', fixed: true, text: r => r.name, cell: r => r.name },
    { key: 'school', label: 'Trường', text: r => r.school, cell: r => r.school },
    { key: 'n', label: 'Đạt', num: true, text: r => String(r.got.size), cell: r => `${codes.filter(c => r.got.has(c.code)).length}/${codes.length}` },
    ...codes.map(c => ({ key: 'c_' + c.code, label: c.code, cell: (r: Row) => r.got.has(c.code) ? '✓' : '—' }) as Col<Row>),
  ]
  return <DataTable id="plan-criteria" fit report noun="giáo viên" rows={rows} rowKey={r => r.id} cols={cols}
    left={<InfoTip bare>Tiêu chí ✓ khi giáo viên Đạt mô-đun có tiêu chí đó, hoặc đã được cấp chứng nhận của đợt. Kết quả này tự điền vào cột "Kết quả đào tạo" của phiếu đánh giá năng lực.</InfoTip>}
    foot={keys => <tfoot><tr className="tttot">{keys.map(k => <td key={k}>{k === 'name' ? 'Tổng' : k === 'n' ? '' : k.startsWith('c_') ? rows.filter(r => r.got.has(k.slice(2))).length : ''}</td>)}</tr></tfoot>} />
}
