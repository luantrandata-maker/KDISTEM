// Phân hệ 2 · Đánh giá năng lực nhà giáo theo tiêu chí, Đạt / Chưa đạt (249, chốt 22/12, bản 1).
// • Mỗi tiêu chí (A1.1…) chấm Đạt / Chưa đạt; năng lực Đạt khi đạt từ pass_pct % số tiêu chí của nó (competency_settings, mặc định 80).
//   Máy chủ tự tính levels (Đạt = 2, Chưa đạt = 1); năng lực chưa có tiêu chí nào thì chấm thẳng Đạt / Chưa đạt.
// • Cột "Kết quả đào tạo" tự điền từ teacher_criteria_trained (Đạt mô-đun hoặc có chứng nhận của gói).
// • Hai bước: giáo viên tự đánh giá → nhà trường (quản trị trường) phê duyệt; cột nhà trường điền sẵn theo bản tự đánh giá.
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { InfoTip } from '../../components/InfoTip'
import { useCompetencyCodes, type Code } from './ModuleInfo'
import type { Comp } from '../competency'

export type Crit = Record<string, boolean>
export type Trained = Map<string, { source: string; plan: string; on_date: string | null }>

// ---- Thiết lập: ngưỡng Đạt của năng lực ----
let pctCache: number | null = null
const pctSubs = new Set<(n: number) => void>()
const loadPct = () => supabase.from('competency_settings').select('pass_pct').eq('id', 1).maybeSingle()
  .then(({ data }) => { pctCache = (data as { pass_pct: number } | null)?.pass_pct ?? 80; pctSubs.forEach(f => f(pctCache!)) })
export function usePassPct() {
  const [v, setV] = useState<number>(pctCache ?? 80)
  useEffect(() => { pctSubs.add(setV); if (pctCache == null) loadPct(); else setV(pctCache); return () => { pctSubs.delete(setV) } }, [])
  return v
}

/** Tiêu chí đạt qua đào tạo của một giáo viên */
export function useTrained(teacherId: string | null | undefined) {
  const [m, setM] = useState<Trained | null>(null)
  useEffect(() => {
    if (!teacherId) { setM(new Map()); return }
    supabase.rpc('teacher_criteria_trained', { p_teacher: teacherId }).then(({ data }) =>
      setM(new Map(((data ?? []) as { code: string; source: string; plan: string; on_date: string | null }[]).map(r => [r.code, { source: r.source, plan: r.plan, on_date: r.on_date }]))))
  }, [teacherId])
  return m
}

/** Tiêu chí đang dùng của từng năng lực (theo thứ tự) */
export function useCompCodes() {
  const codes = useCompetencyCodes()
  const of = (k: string) => codes.filter(c => c.active && c.comp_key === k)
  return { codes, of }
}

/** Kết quả một năng lực: x/y tiêu chí đạt, Đạt khi đạt từ pct % */
export function compResult(c: Comp, crit: Crit, lv: Record<string, number>, of: (k: string) => Code[], pct: number) {
  const cs = of(c.key)
  if (!cs.length) return lv[c.key] ? { ok: lv[c.key] >= 2, done: 1, n: 1, pass: lv[c.key] >= 2 ? 1 : 0, direct: true } : { ok: null, done: 0, n: 1, pass: 0, direct: true }
  const done = cs.filter(x => x.code in crit).length, pass = cs.filter(x => crit[x.code] === true).length
  return { ok: done ? pass * 100 >= pct * cs.length : null, done, n: cs.length, pass, direct: false }
}
/** Đủ kết quả để nộp / phê duyệt */
export const critMissing = (comps: Comp[], crit: Crit, lv: Record<string, number>, of: (k: string) => Code[]) =>
  comps.reduce((n, c) => { const cs = of(c.key); return n + (cs.length ? cs.filter(x => !(x.code in crit)).length : lv[c.key] ? 0 : 1) }, 0)
/** Số năng lực Đạt / tổng, theo levels máy chủ đã tính */
export const passCount = (comps: Comp[], lv: Record<string, number>) => ({ pass: comps.filter(c => (lv[c.key] ?? 0) >= 2).length, n: comps.length, any: comps.some(c => lv[c.key]) })

export const PassChip = ({ v }: { v: number | boolean | null | undefined }) => v == null || v === 0
  ? <span className="sub">—</span> : (v === true || (typeof v === 'number' && v >= 2)) ? <span className="pill good">Đạt</span> : <span className="pill bad">Chưa đạt</span>

/** Nút Đạt / Chưa đạt */
function PassToggle({ v, onChange, disabled, label }: { v: boolean | undefined; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return <span className="passseg" role="group" aria-label={label}>
    <button type="button" className={v === true ? 'on' : ''} aria-pressed={v === true} disabled={disabled} onClick={() => onChange(true)}>Đạt</button>
    <button type="button" className={v === false ? 'on bad' : ''} aria-pressed={v === false} disabled={disabled} onClick={() => onChange(false)}>Chưa đạt</button>
  </span>
}

export type Side = { criteria: Crit; levels: Record<string, number> }
/** Phiếu đánh giá theo tiêu chí. self / mgr: bản tự đánh giá, bản nhà trường (undefined = không hiện cột). edit: cột đang sửa. */
export function CriteriaForm({ comps, trained, self, mgr, edit, onChange }: { comps: Comp[]; trained: Trained | null; self?: Side | null; mgr?: Side | null
  edit?: 'self' | 'mgr'; onChange?: (v: Side) => void }) {
  const { of } = useCompCodes()
  const pct = usePassPct()
  const cols: ['self' | 'mgr', string, Side | null | undefined][] = ([['self', 'Giáo viên tự đánh giá', self], ['mgr', 'Nhà trường đánh giá', mgr]] as ['self' | 'mgr', string, Side | null | undefined][])
    .filter(x => x[2] !== undefined)
  const head = (c: Comp, s: Side | null | undefined) => { if (!s) return <span className="sub">—</span>
    const r = compResult(c, s.criteria, s.levels, of, pct)
    return r.direct ? null : <>{r.done ? `${r.pass}/${r.n}` : `0/${r.n}`} · {r.ok == null ? <span className="sub">chưa chấm</span> : <PassChip v={r.ok} />}</> }
  const set = (s: Side, code: string, v: boolean) => onChange?.({ ...s, criteria: { ...s.criteria, [code]: v } })
  const setLv = (s: Side, k: string, v: boolean) => onChange?.({ ...s, levels: { ...s.levels, [k]: v ? 2 : 1 } })
  const cell = (k: 'self' | 'mgr', s: Side | null | undefined, code: string, name: string) => {
    if (!s) return <span className="sub">—</span>
    const v = s.criteria[code]
    if (edit === k) return <>{<PassToggle v={v} label={name} onChange={x => set(s, code, x)} />}
      {k === 'mgr' && self && code in self.criteria && self.criteria[code] !== v && v !== undefined && <small className="sub"> Đã điều chỉnh</small>}</>
    return v === undefined ? <span className="sub">—</span> : <PassChip v={v} />
  }
  return <div className="wrap"><table className="libtable critform">
    <thead><tr><th>Mã</th><th>Tiêu chí</th><th>Kết quả đào tạo</th>{cols.map(([k, l]) => <th key={k}>{l}</th>)}</tr></thead>
    <tbody>{comps.map(c => { const cs = of(c.key)
      return [<tr key={c.key} className="critgrp"><td colSpan={3}><b>{c.name}</b>{c.description && <InfoTip label="">{c.description}</InfoTip>}</td>
        {cols.map(([k, , s]) => <td key={k}>{cs.length ? head(c, s)
          : !s ? <span className="sub">—</span> : edit === k ? <PassToggle v={s.levels[c.key] ? s.levels[c.key] >= 2 : undefined} label={c.name} onChange={x => setLv(s, c.key, x)} />
          : <PassChip v={s.levels[c.key] ?? null} />}</td>)}</tr>,
        ...cs.map(x => { const t = trained?.get(x.code)
          return <tr key={x.code}><td><b>{x.code}</b></td><td>{x.name}</td>
            <td>{t ? <span className="pill good" title={`${t.source} · ${t.plan}`}>Đạt · {t.plan}</span> : <span className="sub">—</span>}</td>
            {cols.map(([k, , s]) => <td key={k}>{cell(k, s, x.code, `${x.code} ${x.name}`)}</td>)}</tr> })]
    })}</tbody>
  </table></div>
}

/** Bản đầu của phiếu: tiêu chí đạt qua đào tạo điền sẵn Đạt; bản nhà trường điền theo bản tự đánh giá */
export function prefill(base: Side | null | undefined, trained: Trained | null, from?: Side | null): Side {
  const criteria: Crit = { ...(from?.criteria ?? {}), ...(base?.criteria ?? {}) }
  trained?.forEach((_, code) => { if (!(code in criteria)) criteria[code] = true })
  return { criteria, levels: { ...(from?.levels ?? {}), ...(base?.levels ?? {}) } }
}

/** Khung năng lực › Tiêu chí: nút "Cách tính năng lực" (KDI sửa ngưỡng Đạt) */
export function PassRule({ admin }: { admin: boolean }) {
  const pct = usePassPct()
  const [open, setOpen] = useState(false)
  const [v, setV] = useState(String(pct))
  const [err, setErr] = useState('')
  useEffect(() => { setV(String(pct)) }, [pct, open])
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true)
  }, [open])
  async function save() {
    const n = Math.round(Number(v))
    if (!(n >= 1 && n <= 100)) return setErr('Nhập số từ 1 đến 100.')
    const { error } = await supabase.from('competency_settings').update({ pass_pct: n, updated_at: new Date().toISOString() }).eq('id', 1)
    if (error) return setErr(error.message)
    setErr(''); await loadPct(); setOpen(false)
  }
  return <span className="lvpopwrap"><button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>Năng lực Đạt khi đạt từ {pct}% tiêu chí</button>
    {open && <div className="lvpop" role="dialog" aria-label="Cách tính năng lực">
      <div className="lvpophead"><b>Cách tính năng lực</b><InfoTip label="">Mỗi tiêu chí chấm Đạt / Chưa đạt. Năng lực Đạt khi số tiêu chí đạt bằng hoặc vượt ngưỡng này. Ví dụ ngưỡng 80%, năng lực có 5 tiêu chí: đạt 4 là Đạt, đạt 3 là Chưa đạt. Đổi ngưỡng chỉ áp dụng cho các lần lưu sau.</InfoTip>
        {admin && <span className="actions"><button type="button" onClick={() => setOpen(false)}>Huỷ</button><button type="button" className="primary" disabled={v === String(pct)} onClick={save}>Lưu</button></span>}</div>
      <label className="field"><span>Năng lực Đạt khi đạt từ (% số tiêu chí)</span>
        <input type="number" min={1} max={100} value={v} disabled={!admin} onChange={e => setV(e.target.value)} style={{ width: 120 }} /></label>
      {err && <p className="msg" role="alert" style={{ margin: 0 }}>{err}</p>}
    </div>}
  </span>
}
