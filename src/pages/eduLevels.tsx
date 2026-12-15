import { HeadAction } from '../components/PageFrame'
import { DataTable, type Col } from '../components/DataTable'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useEduLevels, type EduLevel, gradeName, fmtGrades, gradeRange } from '../lib/eduLevels'
import { ElView, HeadSave } from '../components/ElView'
import { ActionBar } from '../components/ActionBar'
import { StatusSwitch, onOffSteps } from '../components/StatusSwitch'
import { InfoTip } from '../components/InfoTip'
import { NumMultiSelect } from '../components/MultiSelect'

// Danh mục cấp học & khối (migration 065): KDI thêm / sửa cấp học và khoảng khối áp dụng; chương trình giáo dục,
// môn học và các ô chọn khối ở tất cả màn dùng danh mục này. Đơn vị khác chỉ xem.
const errText = (m: string) => (/schema cache|does not exist/i.test(m) ? 'Hãy chạy migration 065 trên Supabase.'
  : /row-level|42501|permission/i.test(m) ? 'Chỉ quản trị nền tảng KDI sửa được danh mục này.'
  : /23503|foreign key/i.test(m) ? 'Cấp học đang được chương trình dùng — hãy chuyển sang "Ngừng dùng".'
  : /23505|duplicate/i.test(m) ? 'Mã cấp học đã có.'
  : /edu_levels_code_check/i.test(m) ? 'Mã gồm 2–20 ký tự thường không dấu, số hoặc "_", bắt đầu bằng chữ (vd. lien_cap).'
  : /grade_to|edu_levels_check/i.test(m) ? 'Khối đến phải lớn hơn hoặc bằng khối từ (mầm non: Nhà trẻ, Mầm, Chồi, Lá; phổ thông: 1–12).' : m)
const GRADES = [-4, -3, -2, -1, ...Array.from({ length: 12 }, (_, i) => i + 1)]

export function EduLevelsCatalog() {
  const { all, reload } = useEduLevels()
  const [admin, setAdmin] = useState(false)
  const [used, setUsed] = useState<Record<string, number>>({})
  const [form, setForm] = useState<(EduLevel & { isNew?: boolean }) | null>(null)
  const [openCode, setOpenCode] = useState<string | null>(null)   // 15/12: bấm dòng → chi tiết chỉ xem, ✎ mới thành form
  const [gradePick, setGradePick] = useState<number[] | null>(null)
  useEffect(() => { setGradePick(null) }, [form === null])
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  useEffect(() => {
    supabase.rpc('is_platform_admin').then(({ data }) => setAdmin(!!data))
    supabase.from('edu_programs').select('level').then(({ data }) => {
      const n: Record<string, number> = {}
      for (const r of (data ?? []) as { level: string }[]) n[r.level] = (n[r.level] ?? 0) + 1
      setUsed(n)
    })
  }, [])

  async function save() {
    if (!form) return
    const row = { name: form.name.trim(), grade_from: Number(form.grade_from), grade_to: Number(form.grade_to), sort: Number(form.sort) || 0, active: form.active !== false }
    if (!row.name) return setMsg(['Nhập tên cấp học.', true])
    if (row.grade_to < row.grade_from) return setMsg([errText('grade_to'), true])
    if (gradePick && !gradePick.length) return setMsg(['Chọn ít nhất một khối.', true])
    if (gradePick && gradePick.length !== row.grade_to - row.grade_from + 1) return setMsg(['Khối của một cấp học phải liền nhau (VD: 6, 7, 8, 9).', true])
    const { data, error } = form.isNew
      ? await supabase.from('edu_levels').insert({ ...row, code: form.code.trim().toLowerCase() }).select('code')
      : await supabase.from('edu_levels').update(row).eq('code', form.code).select('code')
    if (error) return setMsg([errText(error.message + ' ' + (error.code ?? '')), true])
    if (!data?.length) return setMsg([errText('row-level'), true])
    setForm(null); setMsg(null); reload()
  }
  async function setActive(l: EduLevel, active: boolean) {
    const { error } = await supabase.from('edu_levels').update({ active }).eq('code', l.code)
    if (error) return errText(error.message)
    reload()
  }
  async function remove(l: EduLevel) {
    if (!confirm(`Xoá cấp học "${l.name}"? Cấp đang có chương trình dùng thì không xoá được, hãy ngừng dùng.`)) return
    const { data, error } = await supabase.from('edu_levels').delete().eq('code', l.code).select('code')
    if (error) return setMsg([errText(error.message + ' ' + (error.code ?? '')), true])
    if (!data?.length) return setMsg([errText('row-level'), true])
    setOpenCode(null); setMsg(null); reload()
  }
  // Chọn khối bằng danh sách tick; cấp học lưu khối nhỏ nhất – lớn nhất nên các khối phải liền nhau
  const gradeVal = gradePick ?? (form ? GRADES.filter(g => g >= form.grade_from && g <= form.grade_to) : [])
  const pickGrades = (gs: number[]) => { setGradePick(gs); if (form && gs.length) setForm({ ...form, grade_from: gs[0], grade_to: gs[gs.length - 1] }) }

  const note = msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>
  if (form) return (
    <ElView back={form.isNew ? 'Cấp học & khối' : form.name} onBack={() => { setForm(null); setMsg(null) }} title={form.isNew ? 'Thêm cấp học' : 'Sửa cấp học'}
      actions={<HeadSave onCancel={() => { setForm(null); setMsg(null) }} onSave={save} />}>
      {note}
      <section className="panel formgrid g3">
        <label className="field"><span>Tên cấp học *</span><input required maxLength={60} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="VD: Liên cấp THCS–THPT" /></label>
        <label className="field"><span>Mã {form.isNew ? '*' : '(không đổi được)'}</span><input required disabled={!form.isNew} maxLength={20} value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} placeholder="VD: lien_cap" /></label>
        <label className="field"><span>Thứ tự</span><input type="number" min={0} value={form.sort ?? 0} onChange={e => setForm({ ...form, sort: Number(e.target.value) })} /></label>
        <div className="field s2"><span>Khối *</span>
          <NumMultiSelect value={gradeVal} onChange={pickGrades} options={GRADES.map(g => ({ value: g, label: gradeName(g) }))} placeholder="Chọn khối…" ariaLabel="Khối" /></div>
      </section>
    </ElView>
  )
  const cur = openCode ? all.find(l => l.code === openCode) : undefined
  const pill = (l: EduLevel) => <span className={'pill ' + (l.active === false ? 'inactive' : 'good')}>{l.active === false ? 'Ngừng dùng' : 'Đang dùng'}</span>
  if (cur) return (
    <ElView back="Cấp học & khối" onBack={() => { setOpenCode(null); setMsg(null) }} title={cur.name}
      actions={admin ? <><StatusSwitch {...onOffSteps(cur.active !== false, `cấp học "${cur.name}"`, v => setActive(cur, v))} onError={m => setMsg([m, true])} />
        <ActionBar items={[{ key: 'edit', label: 'Sửa', icon: 'pencil', onClick: () => { setMsg(null); setForm({ ...cur }) } }, { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: () => remove(cur) }]} /></>
        : pill(cur)}>
      {note}
      <div className="panel pdcard"><dl className="pddl">
        <dt>Mã</dt><dd>{cur.code}</dd>
        <dt>Khối</dt><dd>{fmtGrades(gradeRange(cur.grade_from, cur.grade_to))}</dd>
        <dt>Chương trình đang dùng</dt><dd>{used[cur.code] ?? 0}</dd>
        <dt>Thứ tự</dt><dd>{cur.sort ?? '—'}</dd>
      </dl></div>
    </ElView>
  )
  return (
    <>
      {note}
      {admin && <HeadAction><button type="button" className="primary ttadd" onClick={() => { setMsg(null); setForm({ code: '', name: '', grade_from: 1, grade_to: 5, sort: all.reduce((m, x) => Math.max(m, x.sort ?? 0), 0) + 1, active: true, isNew: true }) }}>+ Thêm cấp học</button></HeadAction>}
      <DataTable fit id="cat-edu-levels-v2" rows={all} rowKey={l => l.code} noun="cấp học" onRow={l => { setMsg(null); setOpenCode(l.code) }} cols={[
        { key: 'name', label: 'Cấp học', fixed: true, text: l => l.name + ' ' + l.code, cell: l => <b title={l.code}>{l.name}</b> },
        { key: 'grades', label: 'Khối', text: l => fmtGrades(gradeRange(l.grade_from, l.grade_to)), cell: l => fmtGrades(gradeRange(l.grade_from, l.grade_to)) },
        { key: 'used', label: 'Chương trình', num: true, text: l => String(used[l.code] ?? 0), cell: l => used[l.code] ?? 0 },
        { key: 'st', label: 'Trạng thái', text: l => l.active === false ? 'Ngừng dùng' : 'Đang dùng', cell: pill },
      ] as Col<(typeof all)[number]>[]}
        empty="Chưa có cấp học nào."
        left={<InfoTip>Ô "Cấp học" và "Khối" khi soạn chương trình, môn học, học liệu lấy từ danh mục này.{admin ? ' Thu hẹp khoảng khối chỉ được khi không có chương trình nào nằm ngoài khoảng mới.' : ' Chỉ quản trị nền tảng KDI sửa được.'}</InfoTip>} />
    </>
  )
}
