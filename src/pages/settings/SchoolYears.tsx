// Năm học & ngày nghỉ của trường (chốt 08/12): cùng giao diện Lịch năm học / Ngày nghỉ với KDI (settings/General), thay hai màn cũ
// "Năm học & học kỳ" và "Ngày nghỉ & lễ". Thêm phần riêng của trường: học kỳ hiện tại, sao chép thời khoá biểu, xoá năm học chưa dùng.
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { PageFrame } from '../../components/PageFrame'
import { Drawer } from '../../components/Drawer'
import type { Act } from '../../components/ActionBar'
import { yearLabel, type Year } from '../../lib/year'
import { CalTab, HolTab, curYear, isHK2, nextName } from './General'

type Props = { orgId: string | null; years: Year[]; reloadYears: () => void }
const termName = (y: Year) => isHK2(y.term) ? 'HK II' : y.term

export function SchoolYears({ orgId, years, reloadYears }: Props) {
  const [tab, setTab] = useState(0)
  const [std, setStd] = useState<string | null>(null)
  const [names, setNames] = useState<string[]>([])
  const [name, setName] = useState('')
  const [bump, setBump] = useState(0)
  const [usage, setUsage] = useState<Record<string, { classes: number; tkb: number }>>({})
  const [copy, setCopy] = useState<{ from: string; to: string } | null>(null)
  const [msg, setMsg] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { supabase.rpc('platform_org_id').then(({ data }) => setStd((data as string) ?? null)) }, [])
  useEffect(() => {
    if (!orgId) return
    supabase.rpc('calendar_years', { p_org: orgId }).then(({ data }) => {
      const ns = [...new Set([...((data as { name: string }[]) ?? []).map(x => x.name), curYear()])].sort()
      setNames(ns); setName(y => ns.includes(y) ? y : years.find(x => x.is_current)?.name ?? curYear())
    })
  }, [orgId, bump])   // eslint-disable-line react-hooks/exhaustive-deps
  const loadUsage = async () => {
    const ids = years.map(y => y.id)
    const rows = await Promise.all(ids.map(async id => {
      const [c, t] = await Promise.all((['classes', 'timetable_entries'] as const).map(tb => supabase.from(tb).select('id', { count: 'exact', head: true }).eq('year_id', id)))
      return [id, { classes: c.count ?? 0, tkb: t.count ?? 0 }] as const
    }))
    setUsage(Object.fromEntries(rows))
  }
  useEffect(() => { loadUsage() }, [years.map(y => y.id).join()])   // eslint-disable-line react-hooks/exhaustive-deps

  if (!orgId) return <p className="sub">Chọn trường trước.</p>
  const mine = years.filter(y => y.name === name).sort((a, b) => Number(isHK2(a.term)) - Number(isHK2(b.term)))
  const cur = years.find(y => y.is_current)
  const saved = () => { setBump(b => b + 1); reloadYears() }
  const pick = (n: string) => { setMsg(''); setErr(''); setName(n) }
  function add() {
    // Năm đầu tiên sau năm hiện có của trường mà trường chưa thêm
    const own = new Set(years.map(y => y.name))
    let n = names.find(x => x >= curYear() && !own.has(x)) ?? nextName(names[names.length - 1] ?? curYear())
    if (n === name && !own.has(n)) n = nextName(names[names.length - 1])
    setNames(ns => ns.includes(n) ? ns : [...ns, n]); pick(n)
  }
  async function makeCurrent(y: Year) {
    if (!confirm(`Đặt ${yearLabel(y)} là học kỳ hiện tại của trường?`)) return
    const { error } = await supabase.rpc('set_current_year', { p_year: y.id })
    if (error) return setErr(error.message)
    setErr(''); setMsg(`Đã đặt ${yearLabel(y)} là học kỳ hiện tại.`); reloadYears()
  }
  async function remove() {
    if (!confirm(`Xoá năm học ${name} của trường?`)) return
    const { error } = await supabase.from('academic_years').delete().in('id', mine.map(y => y.id))
    if (error) return setErr('Không xoá được (năm học đang được dùng): ' + error.message)
    setErr(''); setMsg(`Đã xoá năm học ${name}.`); saved()
  }
  async function copyTkb() {
    if (!copy || copy.from === copy.to) return
    setBusy(true); setErr('')
    const fail = (m: string) => { setBusy(false); setErr(m) }
    const { data: src, error: e0 } = await supabase.from('timetable_entries').select('class_id, teacher_id, period_id, weekday, subject, kind, room_id').eq('year_id', copy.from)
    if (e0) return fail(e0.message)
    if (!src?.length) return fail('Học kỳ nguồn chưa có thời khoá biểu.')
    const { count } = await supabase.from('timetable_entries').select('id', { count: 'exact', head: true }).eq('year_id', copy.to)
    if (count && !confirm(`Học kỳ đích đã có ${count} tiết. Xoá và thay bằng ${src.length} tiết từ học kỳ nguồn?`)) return setBusy(false)
    if (count) { const d = await supabase.from('timetable_entries').delete().eq('year_id', copy.to); if (d.error) return fail('Không sao chép được: ' + d.error.message) }
    const { error } = await supabase.from('timetable_entries').insert(src.map(r => ({ ...r, org_id: orgId, year_id: copy.to })))
    if (error) return fail('Không sao chép được: ' + error.message)
    setBusy(false); setMsg(`Đã sao chép ${src.length} tiết sang ${yearLabel(years.find(y => y.id === copy.to))}.`); setCopy(null); loadUsage()
  }
  // Học kỳ kế tiếp: đang ở HK I của năm này thì sang HK II, còn lại đặt học kỳ đầu tiên của năm đang xem
  const nextTerm = cur?.name === name ? mine.find(y => !y.is_current) : mine[0]
  const used = mine.some(y => y.is_current || (usage[y.id]?.classes ?? 1) + (usage[y.id]?.tkb ?? 1) > 0)
  const acts: (Act | false | undefined)[] = [
    nextTerm && { key: 'cur', label: cur?.name === name ? `Chuyển sang ${termName(nextTerm)}` : 'Đặt làm năm học hiện tại', onClick: () => makeCurrent(nextTerm) },
    mine.length > 0 && years.length > 1 && { key: 'tkb', label: 'Sao chép TKB', onClick: () => { const to = nextTerm ?? mine[mine.length - 1]; setErr(''); setCopy({ from: (cur && cur.id !== to.id ? cur : years.find(y => y.id !== to.id)!).id, to: to.id }) } },
  ]
  const sel = (v: string, on: (id: string) => void) => <select value={v} onChange={e => on(e.target.value)}>{years.map(y => <option key={y.id} value={y.id}>{yearLabel(y)} ({usage[y.id]?.tkb ?? 0} tiết)</option>)}</select>
  return <PageFrame tabs={['Lịch năm học', 'Ngày nghỉ']} value={tab} onTab={setTab}
    actions={<div className="segmented yearseg" role="group" aria-label="Năm học">
      {names.map(n => <button type="button" key={n} className={n === name ? 'on' : ''} aria-pressed={n === name} onClick={() => pick(n)}>{n}</button>)}
      <button type="button" title="Thêm năm học" aria-label="Thêm năm học" onClick={add}>+</button></div>}>
    {err && !copy && <p className="warnline" role="alert">{err}</p>}
    {msg && <p className="sub" role="status"><b>{msg}</b></p>}
    {name && tab === 0 && <CalTab key={orgId + name} orgId={orgId} platform={false} std={std} scope={orgId} year={name} onSaved={saved}
      school={{ owned: mine.length > 0, current: cur?.name === name ? termName(cur) : null, acts, onRemove: mine.length > 0 && !used ? remove : undefined }} />}
    {name && tab === 1 && <HolTab key={orgId + name} orgId={orgId} platform={false} scope={orgId} year={name} head />}
    {copy && <Drawer title="Sao chép thời khoá biểu" closeOnOutside={false} onClose={() => setCopy(null)}
      actions={<><button type="button" onClick={() => setCopy(null)} disabled={busy}>Huỷ</button><button type="button" className="primary" onClick={copyTkb} disabled={busy || copy.from === copy.to}>{busy ? 'Đang chép…' : 'Sao chép'}</button></>}>
      {err && <p className="warnline" role="alert">{err}</p>}
      <div className="formgrid g3"><label className="field"><span>Từ học kỳ</span>{sel(copy.from, v => setCopy({ ...copy, from: v }))}</label>
        <label className="field"><span>Sang học kỳ</span>{sel(copy.to, v => setCopy({ ...copy, to: v }))}</label></div>
    </Drawer>}
  </PageFrame>
}
