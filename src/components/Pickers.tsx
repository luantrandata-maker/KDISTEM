import { useEffect, useState } from 'react'
import { myOrgId } from '../lib/org'
import { MultiSelect, NumMultiSelect, type MsOption } from './MultiSelect'
import { useSubjects } from '../pages/subjects'
import { gradeRange, useEduLevels, useOrgGrades, gradeName } from '../lib/eduLevels'

// Ô chọn dùng chung thay cho ô nhập tay: môn học (danh mục môn, 064), cấp học và khối (danh mục cấp học, 065).
// Giá trị cũ không có trong danh mục vẫn hiện thành một lựa chọn để không mất dữ liệu.
const OTHER = '__other__'

// Khối lưu dạng chữ (học liệu, bài giảng): "8,9", "6-9", "Khối 7" → [8, 9] / [6, 7, 8, 9] / [7]
export const gradeList = (g: string) => [...new Set((g.match(/\d+\s*[-–]\s*\d+|\d+/g) ?? []).flatMap(t => {
  const [a, b = a] = t.split(/[-–]/).map(x => Number(x.trim()))
  return Array.from({ length: Math.max(0, Math.min(b, 12) - a + 1) }, (_, i) => a + i)
}))].filter(n => n >= 1 && n <= 12).sort((a, b) => a - b)

/** Tên các môn đang dùng (có thể lọc theo cấp học), thêm gợi ý riêng (vd. môn của loại chương trình). */
export function useSubjectNames(level?: string | null, extra: string[] = []) {
  const { subjects } = useSubjects()
  const names = subjects.filter(s => s.active && (!level || !s.levels.length || s.levels.includes(level))).map(s => s.name)
  return [...new Set([...names, ...extra])]
}

/** Môn trong danh mục chia nhóm: của đơn vị mình trước, rồi môn dùng chung từ KDI / cấp trên. */
export function useSubjectGroups(level?: string | null) {
  const { subjects } = useSubjects()
  const [org, setOrg] = useState<string | null>(null)
  useEffect(() => { myOrgId().then(setOrg).catch(() => setOrg(null)) }, [])
  const act = subjects.filter(s => s.active && (!level || !s.levels.length || s.levels.includes(level)))
  const own = [...new Set(act.filter(s => s.org_id === org).map(s => s.name))]
  const shared = [...new Set(act.filter(s => s.org_id !== org).map(s => s.name))].filter(n => !own.includes(n))
  return { own, shared, names: [...own, ...shared] }
}

/** Chọn môn chỉ trong Danh mục môn học (không nhập tay). Giá trị cũ ngoài danh mục vẫn hiện, ghi "ngoài danh mục". */
export function SubjectStrict({ value, onChange, level, required, disabled, emptyLabel = '— Chọn môn —', ariaLabel = 'Môn', style }: {
  value: string | null | undefined; onChange: (v: string) => void; level?: string | null; required?: boolean; disabled?: boolean
  emptyLabel?: string; ariaLabel?: string; style?: React.CSSProperties
}) {
  const { own, shared, names } = useSubjectGroups(level)
  const v = value ?? ''
  return (
    <select required={required} disabled={disabled} value={v} aria-label={ariaLabel} style={style} onChange={e => onChange(e.target.value)}>
      <option value="">{emptyLabel}</option>
      {v && !names.includes(v) && <option value={v}>{v} (ngoài danh mục)</option>}
      {own.length > 0 && <optgroup label="Danh mục môn học của trường">{own.map(n => <option key={n} value={n}>{n}</option>)}</optgroup>}
      {shared.length > 0 && <optgroup label="Dùng chung từ KDI / Sở">{shared.map(n => <option key={n} value={n}>{n}</option>)}</optgroup>}
    </select>
  )
}

/** Chọn một môn theo tên. Có lựa chọn "Môn khác…" để nhập tay khi danh mục chưa có. */
export function SubjectPicker({ value, onChange, level, extra, exclude = [], disabled, required, emptyLabel = '— Chọn môn —', style, ariaLabel = 'Môn', addOnly }: {
  value: string | null | undefined; onChange: (v: string) => void; level?: string | null; extra?: string[]; exclude?: string[]
  disabled?: boolean; required?: boolean; emptyLabel?: string; style?: React.CSSProperties; ariaLabel?: string; addOnly?: boolean
}) {
  const names = useSubjectNames(level, extra).filter(n => !exclude.includes(n))
  const v = value ?? ''
  const [free, setFree] = useState(false)
  const [draft, setDraft] = useState('')
  // addOnly: ô "thêm môn" của SubjectMulti — chỉ gửi tên khi nhập xong (Enter / rời ô)
  const commit = () => { if (draft.trim()) onChange(draft.trim()); setDraft(''); setFree(false) }
  if (free) return (
    <span style={{ display: 'flex', gap: 4, ...style }}>
      {addOnly
        ? <input autoFocus value={draft} onChange={e => setDraft(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit() } }}
            placeholder="Nhập tên môn rồi Enter" aria-label={ariaLabel} style={{ flex: 1, minWidth: 0 }} />
        : <input autoFocus required={required} disabled={disabled} value={v} onChange={e => onChange(e.target.value)} placeholder="Nhập tên môn" aria-label={ariaLabel} style={{ flex: 1, minWidth: 0 }} />}
      <button type="button" className="x" title="Chọn từ danh mục" onClick={() => setFree(false)}>≡</button>
    </span>
  )
  const opts = v && !names.includes(v) ? [v, ...names] : names
  return (
    <select required={required} disabled={disabled} value={v} aria-label={ariaLabel} style={style}
      onChange={e => (e.target.value === OTHER ? (setFree(true), !addOnly && onChange('')) : onChange(e.target.value))}>
      <option value="">{emptyLabel}</option>
      {opts.map(n => <option key={n} value={n}>{n}</option>)}
      <option value={OTHER}>Môn khác (nhập tay)…</option>
    </select>
  )
}

/** Chọn nhiều môn: ô chọn gọn có ô tick, gõ để tìm; gõ tên môn ngoài danh mục rồi Enter để thêm. */
export function SubjectMulti({ value, onChange, level, extra, disabled, exclude = [], primary, placeholder = 'Chọn môn…', ariaLabel = 'Môn' }: {
  value: string[]; onChange: (v: string[]) => void; level?: string | null; extra?: string[]; disabled?: boolean; exclude?: string[]; primary?: string; placeholder?: string; ariaLabel?: string
}) {
  const names = useSubjectNames(level, extra).filter(n => !exclude.includes(n))
  return <MultiSelect value={value} onChange={onChange} options={names.map(n => [n, n])} disabled={disabled} primary={primary} allowCustom customLabel="Thêm môn"
    placeholder={placeholder} ariaLabel={ariaLabel} empty="Danh mục chưa có môn phù hợp." />
}

/** Chọn nhiều giá trị bằng ô chọn gọn có ô tick. Thứ tự tick là thứ tự lưu; mục tick đầu tiên là giá trị chính. */
export function CheckGrid({ value, onChange, options, disabled, primary, empty = '—', ariaLabel, placeholder }: {
  value: string[]; onChange: (v: string[]) => void; options: MsOption[]; disabled?: boolean; primary?: string; empty?: string; ariaLabel?: string; placeholder?: string
}) {
  return <MultiSelect value={value} onChange={onChange} options={options} disabled={disabled} primary={primary} empty={empty} ariaLabel={ariaLabel} placeholder={placeholder} />
}
/** Giữ tên cũ: ChipMulti nay là ô chọn nhiều gọn */
export function ChipMulti({ value, onChange, options, disabled, ariaLabel, firstHint, placeholder }: {
  value: string[]; onChange: (v: string[]) => void; options: [string, string][]; disabled?: boolean; addLabel?: string; ariaLabel?: string; firstHint?: string; placeholder?: string
}) {
  return <MultiSelect value={value} onChange={onChange} options={options} disabled={disabled} ariaLabel={ariaLabel} primary={firstHint ? 'chính' : undefined}
    placeholder={placeholder ?? (ariaLabel ? `Chọn ${ariaLabel.toLowerCase()}…` : 'Chọn…')} />
}

/** Chọn cấp học từ danh mục (cấp đã ngừng dùng chỉ hiện khi đang được chọn). */
export function LevelPicker({ value, onChange, disabled, emptyLabel, ariaLabel = 'Cấp học' }: {
  value: string | null | undefined; onChange: (v: string) => void; disabled?: boolean; emptyLabel?: string; ariaLabel?: string
}) {
  const { levels, all } = useEduLevels()
  const opts = value && !levels.some(l => l.code === value) ? [...levels, all.find(l => l.code === value) ?? { code: value, name: value }] : levels
  return (
    <select disabled={disabled} value={value ?? ''} onChange={e => onChange(e.target.value)} aria-label={ariaLabel}>
      {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
      {opts.map(l => <option key={l.code} value={l.code}>{l.name}</option>)}
    </select>
  )
}

/** Chọn một khối; `from`/`to` hoặc `level` giới hạn danh sách. */
export function GradePicker({ value, onChange, from, to, level, disabled, emptyLabel, ariaLabel = 'Khối', style }: {
  value: number | null | undefined; onChange: (v: number | null) => void; from?: number; to?: number; level?: string | null
  disabled?: boolean; emptyLabel?: string; ariaLabel?: string; style?: React.CSSProperties
}) {
  const { byCode, grades } = useEduLevels()
  const lv = level ? byCode[level] : undefined
  let list = from && to ? gradeRange(from, to) : lv ? gradeRange(lv.grade_from, lv.grade_to) : grades.length ? grades : gradeRange(1, 12)
  if (value && !list.includes(value)) list = [...list, value].sort((a, b) => a - b)
  return (
    <select disabled={disabled} value={value ?? ''} onChange={e => onChange(e.target.value ? Number(e.target.value) : null)} aria-label={ariaLabel} style={style}>
      {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
      {list.map(g => <option key={g} value={g}>Khối {g}</option>)}
    </select>
  )
}

/** Chọn nhiều khối, nhóm theo cấp học (ô chọn gọn có ô tick). */
export function GradeChecks({ value, onChange, disabled, from, to, placeholder = 'Chọn khối…', ariaLabel = 'Khối', org }: {
  value: number[]; onChange: (v: number[]) => void; disabled?: boolean; inline?: boolean; from?: number; to?: number; placeholder?: string; ariaLabel?: string
  /** Đơn vị soạn nội dung: là trường thì chỉ hiện khối của trường (useOrgGrades); khối đã chọn trước đó vẫn hiện */
  org?: string | null
}) {
  const { levels } = useEduLevels(), own = useOrgGrades(org)
  const shown = new Set<number>()
  const opts = levels.flatMap(l => gradeRange(l.grade_from, l.grade_to).filter(g => !shown.has(g) && (shown.add(g), true)).map(g => ({ value: g, label: gradeName(g), group: l.name })))
  const list0 = (from && to ? opts.filter(o => o.value >= from && o.value <= to) : opts.length ? opts : gradeRange(1, 12).map(g => ({ value: g, label: `Khối ${g}` })))
  const list = own ? list0.filter(o => own.includes(o.value) || value.includes(o.value)) : list0
  return <NumMultiSelect value={value} onChange={onChange} options={list} disabled={disabled} placeholder={placeholder} ariaLabel={ariaLabel} />
}

/** Chọn nhiều khối (ô tick). Để trống = tất cả khối. */
export function GradeMulti({ value, onChange, disabled, placeholder = 'Tất cả khối', ariaLabel = 'Khối', compact, org }: {
  value: number[]; onChange: (v: number[]) => void; disabled?: boolean; placeholder?: string; ariaLabel?: string; compact?: boolean
  /** Như GradeChecks: trường chỉ thấy khối của trường */
  org?: string | null
}) {
  const { grades } = useEduLevels(), own = useOrgGrades(org)
  const list = [...new Set([...(own ?? (grades.length ? grades : gradeRange(1, 12))), ...value])].sort((a, b) => a - b)
  return <NumMultiSelect value={value} onChange={onChange} options={list.map(g => ({ value: g, label: gradeName(g) }))} disabled={disabled}
    placeholder={placeholder} ariaLabel={ariaLabel} compact={compact} empty="Chưa có khối" />
}
