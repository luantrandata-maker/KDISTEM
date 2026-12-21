// Báo cáo đào tạo › Theo năng lực (19/12, sau 240 Năng lực › Tiêu chí).
// Mỗi dòng một năng lực của khung nhà giáo (competencies, audience teacher):
//  • Gói đào tạo hướng tới năng lực đó (training_programs.competencies, mức cần đạt competency_levels / target_level)
//  • Đợt, lượt giáo viên, Đạt, tỉ lệ Đạt — từ training_report_ph2 (238) của các đợt có gói đó
//  • Tiêu chí đã ghép (training_competency_codes.comp_key) và số mô-đun có tiêu chí thuộc năng lực
// Phạm vi theo quyền đọc của từng nguồn (KDI mọi trường, Sở trường trực thuộc, trường trường mình). Bấm dòng mở ngăn các đợt / gói.
import { useEffect, useMemo, useState } from 'react'
import { fetchAll, supabase } from '../../lib/supabase'
import { DataTable } from '../../components/DataTable'
import { Drawer } from '../../components/Drawer'
import { InfoTip } from '../../components/InfoTip'
import { useCompetencies, LV_NAME } from '../competency'
import { useCompetencyCodes } from './ModuleInfo'

type Rep = { plan_id: string; plan_name: string; year_name: string | null; org_id: string; enrolled: number; passed: number }
type Prog = { id: string; title: string; competencies: string[] | null; competency_levels: Record<string, number> | null; target_level: number | null }
type Item = { plan_id: string; program_id: string }
type Row = { key: string; name: string; progs: Prog[]; plans: Map<string, { name: string; enrolled: number; passed: number; schools: number }>; enrolled: number; passed: number
  codes: number; mods: number; lv: number[] }
const pct = (a: number, b: number) => b ? Math.round(a * 100 / b) : 0

export function TrainingCompetencyReport() {
  const comps = useCompetencies('teacher')
  const codes = useCompetencyCodes()
  const [rep, setRep] = useState<Rep[] | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [progs, setProgs] = useState<Prog[]>([])
  const [mods, setMods] = useState<{ competency_codes: string[] | null }[]>([])
  const [err, setErr] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => {
    let off = false
    ;(async () => {
      const r = await supabase.rpc('training_report_ph2', { p_year: null })
      const reps = (r.data ?? []) as Rep[], pids = [...new Set(reps.map(x => x.plan_id))]
      const it = pids.length ? await fetchAll<Item>(() => supabase.from('training_plan_items').select('plan_id, program_id').in('plan_id', pids) as any) : { data: [] as Item[], error: null }
      const prIds = [...new Set(((it.data ?? []) as Item[]).map(x => x.program_id))]
      const [pr, mu] = await Promise.all([
        prIds.length ? supabase.from('training_programs').select('id, title, competencies, competency_levels, target_level').in('id', prIds) : { data: [], error: null },
        fetchAll(() => supabase.from('training_program_units').select('competency_codes').not('competency_codes', 'is', null) as any),
      ])
      if (off) return
      setErr(r.error ? (/does not exist|schema cache/i.test(r.error.message) ? 'Hãy chạy migration 238 trên Supabase.' : r.error.message) : '')
      setRep(reps); setItems((it.data ?? []) as Item[]); setProgs((pr.data ?? []) as Prog[]); setMods((mu.data ?? []) as { competency_codes: string[] | null }[])
    })()
    return () => { off = true }
  }, [])

  const rows = useMemo<Row[]>(() => {
    const byPlan = new Map<string, Rep[]>()
    for (const r of rep ?? []) byPlan.set(r.plan_id, [...(byPlan.get(r.plan_id) ?? []), r])
    return comps.map(c => {
      const ps = progs.filter(p => (p.competencies ?? []).includes(c.key))
      const planIds = new Set(items.filter(i => ps.some(p => p.id === i.program_id)).map(i => i.plan_id))
      const plans = new Map<string, { name: string; enrolled: number; passed: number; schools: number }>()
      for (const id of planIds) { const rs = byPlan.get(id) ?? []; if (!rs.length) continue
        plans.set(id, { name: rs[0].plan_name, enrolled: rs.reduce((a, x) => a + x.enrolled, 0), passed: rs.reduce((a, x) => a + x.passed, 0), schools: rs.length }) }
      const cc = codes.filter(x => x.comp_key === c.key).map(x => x.code)
      return { key: c.key, name: c.name, progs: ps, plans, enrolled: [...plans.values()].reduce((a, x) => a + x.enrolled, 0), passed: [...plans.values()].reduce((a, x) => a + x.passed, 0),
        codes: cc.length, mods: mods.filter(m => (m.competency_codes ?? []).some(k => cc.includes(k))).length,
        lv: [...new Set(ps.map(p => p.competency_levels?.[c.key] ?? p.target_level ?? 0).filter(Boolean))].sort() }
    })
  }, [comps, codes, rep, items, progs, mods])
  const unmapped = codes.filter(c => c.active && !c.comp_key).length
  const cur = rows.find(r => r.key === open)

  return <>
    {err && <p className="msg" role="alert">{err}</p>}
    <DataTable<Row> id="bc-nang-luc" className="ttwrap" fitCols report rows={rows} rowKey={r => r.key} noun="năng lực" onRow={r => setOpen(r.key)}
      empty={rep === null ? 'Đang tải…' : 'Chưa có khung năng lực nhà giáo.'}
      right={<>{unmapped > 0 && <span className="pill warn" title="Ghép ở Đánh giá năng lực nhà giáo › Khung năng lực › Tiêu chí">{unmapped} tiêu chí chưa ghép</span>}
        <InfoTip bare>Mỗi dòng một năng lực của khung nhà giáo. Gói đào tạo, mức cần đạt lấy từ Năng lực đích của gói; đợt, giáo viên, Đạt lấy từ các đợt có gói đó (một đợt có gói hướng tới nhiều năng lực thì tính ở mỗi năng lực). Tiêu chí, mô-đun lấy theo tiêu chí đã ghép ở Khung năng lực. Bấm một dòng để xem các đợt.</InfoTip></>}
      cols={[
        { key: 'n', label: 'Năng lực', fixed: true, text: r => r.name, cell: r => <b>{r.name}</b> },
        { key: 'p', label: 'Gói đào tạo', num: true, text: r => String(r.progs.length), cell: r => r.progs.length || '—' },
        { key: 'l', label: 'Mức cần đạt', text: r => r.lv.join(' '), cell: r => r.lv.length ? r.lv.map(l => `${l} · ${LV_NAME[l - 1]}`).join(', ') : '—' },
        { key: 'd', label: 'Đợt', num: true, text: r => String(r.plans.size), cell: r => r.plans.size || '—' },
        { key: 'e', label: 'Lượt GV', num: true, text: r => String(r.enrolled), cell: r => r.enrolled || '—' },
        { key: 'ok', label: 'Đạt', num: true, text: r => String(r.passed), cell: r => r.enrolled ? r.passed : '—' },
        { key: 'pc', label: 'Tỉ lệ đạt', num: true, text: r => String(pct(r.passed, r.enrolled)), cell: r => r.enrolled ? `${pct(r.passed, r.enrolled)}%` : '—' },
        { key: 'c', label: 'Tiêu chí', num: true, text: r => String(r.codes), cell: r => r.codes || '—' },
        { key: 'm', label: 'Mô-đun', num: true, text: r => String(r.mods), cell: r => r.mods || '—' },
      ]}
      foot={<tfoot><tr className="tttot"><td title="Một gói / đợt hướng tới nhiều năng lực chỉ đếm một lần">Tổng (không trùng)</td><td className="num">{new Set(rows.flatMap(r => r.progs.map(p => p.id))).size}</td><td /><td className="num">{new Set(rows.flatMap(r => [...r.plans.keys()])).size}</td>
        <td /><td /><td /><td className="num">{codes.filter(c => c.comp_key).length}</td><td /></tr></tfoot>} />
    {cur && <Drawer title={cur.name} onClose={() => setOpen(null)}>
      <h4>Gói đào tạo hướng tới</h4>
      {cur.progs.length ? <ul className="tllist">{cur.progs.map(p => <li key={p.id}>{p.title} · mức {p.competency_levels?.[cur.key] ?? p.target_level ?? '—'}</li>)}</ul> : <p className="sub">Chưa có gói nào chọn năng lực này làm năng lực đích.</p>}
      <h4>Các đợt</h4>
      <DataTable id="bc-nang-luc-dot" className="ttwrap" fitCols simple noTools rows={[...cur.plans.entries()]} rowKey={x => x[0]} noun="đợt" empty="Chưa có đợt nào."
        cols={[{ key: 'n', label: 'Đợt', fixed: true, cell: x => x[1].name }, { key: 's', label: 'Trường', num: true, cell: x => x[1].schools },
          { key: 'e', label: 'Lượt GV', num: true, cell: x => x[1].enrolled }, { key: 'ok', label: 'Đạt', num: true, cell: x => `${x[1].passed} · ${pct(x[1].passed, x[1].enrolled)}%` }]} />
    </Drawer>}
  </>
}
