// Phân hệ 2 · Mô-đun của gói đào tạo, gộp vào khung "Mô-đun & nội dung" (chốt 13/12/2026, sửa lặp của PR4).
// • Chọn "Tất cả": ModuleTable — mỗi mô-đun một dòng (nội dung, giờ, tiêu chí năng lực, yêu cầu tối thiểu, liên kết), bấm dòng mở mô-đun.
// • Chọn một mô-đun: ModuleHead — thông tin mô-đun + ✎ (form riêng, Huỷ · Lưu trên đầu), dưới là bảng nội dung của Units.tsx.
// Tiêu chí chỉ ghi mã, rê chuột xem tên. Liên kết = số bộ kit (PH3) · số bài (PH1). Dữ liệu: cột của training_program_units (210).
import { useCompetencies } from '../competency'
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { DataTable } from '../../components/DataTable'
import { ElView, HeadSave } from '../../components/ElView'
import { MultiSelect } from '../../components/MultiSelect'
import { Icon } from '../../components/Icon'
import type { TUnit } from './Units'
import { useStemTracks } from '../../lib/stemTracks'
import { gradeName } from '../../lib/eduLevels'

export type MUnit = TUnit & { competency_codes?: string[]; min_req?: string | null; equipment_type_ids?: string[]; topic_ids?: string[] }
export type Code = { code: string; name: string; seq: number; active: boolean; comp_key: string | null; comp_name: string | null }
export type RefTopic = { id: string; title: string; grade: number; active: boolean; track: string; group: string }
export type Refs = { codes: Code[]; kits: { id: string; name: string }[]; topics: RefTopic[] }
const num = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',')

export function useCompetencyCodes(rk = 0) {
  const [codes, setCodes] = useState<Code[]>([])
  useEffect(() => { supabase.from('training_competency_codes').select('code, name, seq, active, comp_key, competencies(name)').order('seq').order('code')
    // 22/12: nhóm tiêu chí theo năng lực (bỏ ô Nhóm tự gõ)
    .then(({ data }) => setCodes(((data ?? []) as unknown as (Omit<Code, 'comp_name'> & { competencies: { name: string } | null })[]).map(({ competencies, ...c }) => ({ ...c, comp_name: competencies?.name ?? null })))) }, [rk])
  return codes
}
export function useModuleRefs(on: boolean): Refs {
  const codes = useCompetencyCodes()
  const [kits, setKits] = useState<Refs['kits']>([])
  const { byCode } = useStemTracks()
  const [raw, setRaw] = useState<RawTopic[]>([])
  useEffect(() => {
    if (!on) return
    supabase.from('equipment_types').select('id, name').order('name').then(({ data }) => setKits((data as Refs['kits']) ?? []))
    supabase.from('program_topics').select('id, title, grade, seq, active, program_modules(track_code, sort)').then(({ data }) => setRaw((data as unknown as RawTopic[]) ?? []))
  }, [on])
  // 31/12: chủ đề PH1 nhóm theo Loại chương trình › Khối (trước chỉ theo Khối, lẫn chủ đề của mọi loại CT)
  const topics = useMemo(() => raw.map(t => {
    const tc = t.program_modules?.track_code ?? '', tr = byCode[tc]
    return { t, tc, ts: tr?.sort ?? 999, ms: t.program_modules?.sort ?? 0,
      r: { id: t.id, title: t.title, grade: t.grade, active: t.active, track: tr?.name ?? tc, group: `${tr?.name ?? (tc || 'Chưa có loại chương trình')} › ${gradeName(t.grade)}` } }
  }).sort((a, b) => a.ts - b.ts || a.tc.localeCompare(b.tc) || a.t.grade - b.t.grade || a.ms - b.ms || a.t.seq - b.t.seq).map(x => x.r), [raw, byCode])
  return { codes, kits, topics }
}
type RawTopic = { id: string; title: string; grade: number; seq: number; active: boolean; program_modules: { track_code: string; sort: number } | null }
/** Lựa chọn chủ đề PH1 cho ô "Bài của chương trình": bỏ chủ đề ngừng dùng (trừ chủ đề đang chọn) */
export const topicOptions = (topics: RefTopic[], sel: string[]) =>
  topics.filter(t => t.active || sel.includes(t.id)).map(t => ({ value: t.id, label: t.title, group: t.group }))
export const topicTip = (t: RefTopic | undefined) => t ? `${t.group} · ${t.title}` : '…'
const hoursOf = (m: MUnit, units: TUnit[]) => Number(m.hours) || units.filter(u => u.parent_id === m.id).reduce((a, u) => a + (Number(u.hours) || 0), 0)
const linkText = (m: MUnit) => { const k = m.equipment_type_ids?.length ?? 0, t = m.topic_ids?.length ?? 0
  return k || t ? [k && `${k} bộ kit`, t && `${t} bài`].filter(Boolean).join(' · ') : '—' }
const linkTip = (m: MUnit, r: Refs) => [...(m.equipment_type_ids ?? []).map(id => 'Bộ kit: ' + (r.kits.find(k => k.id === id)?.name ?? '…')),
  ...(m.topic_ids ?? []).map(id => { const t = r.topics.find(x => x.id === id); return 'Bài PH1: ' + topicTip(t) })].join('\n') || undefined
function Chips({ codes, refs }: { codes?: string[]; refs: Refs }) {
  const comps = useCompetencies('teacher')
  const tip = (c: string) => { const x = refs.codes.find(y => y.code === c); return x ? x.name + (x.comp_key ? `\nNăng lực: ${comps.find(k => k.key === x.comp_key)?.name ?? x.comp_key}` : '\nChưa ghép năng lực') : undefined }
  return codes?.length ? <span className="mdchips">{codes.map(c => <span key={c} className="pill blue" title={tip(c)}>{c}</span>)}</span> : <>—</>
}
/** 240: năng lực (khung nhà giáo) mà các tiêu chí của mô-đun thuộc về, theo thứ tự khung */
export function compsOfCodes(codes: string[] | null | undefined, all: Code[]) {
  return [...new Set((codes ?? []).map(c => all.find(x => x.code === c)?.comp_key).filter(Boolean) as string[])]
}
function CompNames({ codes, refs }: { codes?: string[]; refs: Refs }) {
  const comps = useCompetencies('teacher')
  const ks = compsOfCodes(codes, refs.codes)
  return ks.length ? <span title={ks.map(k => comps.find(c => c.key === k)?.name ?? k).join('\n')}>{comps.filter(c => ks.includes(c.key)).map(c => c.name).join(', ')}</span> : <>—</>
}

export function ModuleTable({ subjs, units, refs, onPick }: { subjs: MUnit[]; units: TUnit[]; refs: Refs; onPick: (id: string) => void }) {
  return <DataTable<MUnit> id="pkg-modules-v2" simple className="slt" rows={subjs} rowKey={m => m.id} noun="mô-đun" onRow={m => onPick(m.id)}
    empty="Chưa có mô-đun." cols={[
      { key: 'n', label: 'Mô-đun', fixed: true, w: '30%', text: m => m.title, cell: m => <b title={m.title}>{m.title}</b> },
      { key: 'c', label: 'Nội dung', text: m => String(units.filter(u => u.parent_id === m.id).length), cell: m => units.filter(u => u.parent_id === m.id).length },
      { key: 'h', label: 'Giờ', text: m => String(hoursOf(m, units)), cell: m => num(hoursOf(m, units)) },
      { key: 'nl', label: 'Năng lực', text: m => compsOfCodes(m.competency_codes, refs.codes).join(' '), values: m => compsOfCodes(m.competency_codes, refs.codes), cell: m => <CompNames codes={m.competency_codes} refs={refs} /> },
      { key: 'k', label: 'Tiêu chí năng lực', text: m => (m.competency_codes ?? []).join(' '), values: m => m.competency_codes ?? [], cell: m => <Chips codes={m.competency_codes} refs={refs} /> },
      { key: 'r', label: 'Yêu cầu tối thiểu', text: m => m.min_req ?? '', cell: m => <span title={m.min_req ?? undefined}>{m.min_req || '—'}</span> },
      { key: 'l', label: 'Liên kết', text: m => linkText(m), cell: m => <span title={linkTip(m, refs)}>{linkText(m)}</span> },
    ]} />
}

export function ModuleHead({ mod, idx, refs, editable, onSaved, onMsg }: { mod: MUnit; idx: number; refs: Refs; editable: boolean
  onSaved: () => Promise<void> | void; onMsg: (m: string, err?: boolean) => void }) {
  const [f, setF] = useState<{ codes: string[]; min: string; kits: string[]; topics: string[] } | null>(null)
  const [busy, setBusy] = useState(false)
  async function save() {
    if (!f) return
    setBusy(true)
    const { error } = await supabase.from('training_program_units').update({ competency_codes: f.codes, min_req: f.min.trim() || null, equipment_type_ids: f.kits, topic_ids: f.topics }).eq('id', mod.id)
    setBusy(false)
    if (error) return onMsg(error.message, true)
    setF(null); onMsg(`Đã lưu mô-đun "${mod.title}".`); await onSaved()
  }
  if (f) return <ElView back={mod.title} onBack={() => setF(null)} title={`Sửa M${idx} · ${mod.title}`} actions={<HeadSave onCancel={() => setF(null)} onSave={busy ? undefined : save} />}>
    <div className="formgrid g3">
      <div className="field wide"><span>Tiêu chí năng lực</span>
        <MultiSelect value={f.codes} onChange={v => setF({ ...f, codes: v })} ariaLabel="Tiêu chí năng lực" placeholder="Chọn từ danh mục năng lực…"
          options={refs.codes.filter(c => c.active || f.codes.includes(c.code)).map(c => ({ value: c.code, label: `${c.code} · ${c.name}`, group: c.comp_name ?? 'Chưa ghép năng lực' }))} /></div>
      <label className="field wide"><span>Yêu cầu tối thiểu</span><textarea rows={2} maxLength={1000} value={f.min} onChange={e => setF({ ...f, min: e.target.value })}
        placeholder="Tham dự ≥ 80% thời lượng, hoàn thành sản phẩm thực hành" /></label>
      <div className="field s2"><span>Bộ kit dùng (PH3)</span>
        <MultiSelect value={f.kits} onChange={v => setF({ ...f, kits: v })} ariaLabel="Bộ kit" placeholder="Chọn thiết bị, bộ kit…" options={refs.kits.map(k => [k.id, k.name] as [string, string])} /></div>
      <div className="field wide"><span>Bài của chương trình (PH1)</span>
        <MultiSelect value={f.topics} onChange={v => setF({ ...f, topics: v })} ariaLabel="Bài của chương trình" placeholder="Chọn chủ đề…"
          options={topicOptions(refs.topics, f.topics)} /></div>
    </div>
  </ElView>
  return <div className="mdhead">
    <div className="mdhead-t"><b>M{idx} · {mod.title}</b>
      {editable && <button type="button" className="abtn iconbtn" aria-label={`Sửa mô-đun ${mod.title}`} title="Sửa mô-đun"
        onClick={() => setF({ codes: mod.competency_codes ?? [], min: mod.min_req ?? '', kits: mod.equipment_type_ids ?? [], topics: mod.topic_ids ?? [] })}><Icon n="pencil" size={17} /></button>}</div>
    <dl className="mdkv">
      <dt>Tiêu chí năng lực</dt><dd><Chips codes={mod.competency_codes} refs={refs} /></dd>
      <dt>Yêu cầu tối thiểu</dt><dd>{mod.min_req || '—'}</dd>
      <dt>Liên kết</dt><dd title={linkTip(mod, refs)}>{linkText(mod)}</dd>
    </dl>
  </div>
}
