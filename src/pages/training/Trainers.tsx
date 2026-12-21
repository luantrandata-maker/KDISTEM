// Phân hệ 1 — Danh sách giảng viên đào tạo (098). Đơn vị lập kế hoạch (KDI, Sở, Phòng) quản lý; chương trình trong kế hoạch
// và buổi đào tạo chọn nhiều giảng viên từ danh sách này (TrainerPick). Gõ tên chưa có thì thêm nhanh vào danh sách.
import { InfoTip } from '../../components/InfoTip'
import { useOrgFilter } from '../../components/OrgFilters'
import { HeadAction } from '../../components/PageFrame'
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { OrgPick, useAllMode, useOrgName } from '../../components/OrgScope'
import { SplitPane, SplitForm, SpInfo, SpSection } from '../../components/SplitPane'
import { StatusSwitch, onOffSteps } from '../../components/StatusSwitch'
import { ActionBar, type Act } from '../../components/ActionBar'
import { MultiSelect } from '../../components/MultiSelect'
import { Chip } from '../dist/Editor'
import { score } from './Feedback'
import { DataTable, MoreFilters, type Col } from '../../components/DataTable'

export type Trainer = { id: string; org_id: string; full_name: string; title: string | null; workplace: string | null; expertise: string | null
  email: string | null; phone: string | null; note: string | null; active: boolean }
type TRate = { trainer_id: string; responses: number; plans: number; expertise: number; delivery: number; interaction: number; overall: number }
const SEL = 'id, org_id, full_name, title, workplace, expertise, email, phone, note, active'
const errText = (m: string) => /schema cache|does not exist|relation .*trainers/i.test(m) ? 'Hãy chạy migration 098 trên Supabase.'
  : /duplicate|23505|trainers_name/i.test(m) ? 'Đã có giảng viên cùng họ tên và đơn vị công tác.'
  : /row-level|42501|permission/i.test(m) ? 'Bạn không có quyền sửa danh sách giảng viên của đơn vị này.' : m
export const trainerName = (t: Pick<Trainer, 'title' | 'full_name'>) => (t.title ? t.title + ' ' : '') + t.full_name

/** Danh sách giảng viên của một đơn vị (đơn vị lập kế hoạch) */
export function useTrainers(orgId: string | null | undefined, everyOrg = false) {
  const [list, setList] = useState<Trainer[] | null>(null)
  const [rk, setRk] = useState(0)
  useEffect(() => {
    if (!orgId && !everyOrg) { setList([]); return }
    const q = supabase.from('trainers').select(SEL)
    ;(everyOrg ? q : q.eq('org_id', orgId!)).order('full_name').then(({ data }) => setList((data as Trainer[]) ?? []))
  }, [orgId, rk, everyOrg])
  return { list, reload: () => setRk(k => k + 1) }
}

/** Chọn nhiều giảng viên từ danh sách của đơn vị; gõ tên mới rồi Enter để thêm nhanh vào danh sách */
export function TrainerPick({ orgId, value, onChange, disabled, ariaLabel = 'Giảng viên', placeholder = 'Chọn giảng viên…' }: {
  orgId: string; value: string[]; onChange: (ids: string[]) => void | Promise<unknown>; disabled?: boolean; ariaLabel?: string; placeholder?: string
}) {
  const { list, reload } = useTrainers(orgId)
  const [err, setErr] = useState('')
  const options = useMemo(() => (list ?? []).filter(t => t.active || value.includes(t.id))
    .sort((a, b) => (a.workplace ?? '~').localeCompare(b.workplace ?? '~', 'vi') || a.full_name.localeCompare(b.full_name, 'vi'))
    .map(t => ({ value: t.id, label: trainerName(t) + (t.active ? '' : ' (ngừng mời)'), group: t.workplace ?? 'Chưa ghi đơn vị công tác' })), [list, value])
  if (!list) return <small className="sub">Đang tải…</small>
  async function change(v: string[]) {
    setErr('')
    const known = new Set(list!.map(t => t.id))
    const fresh = v.filter(x => !known.has(x))
    let ids = v
    if (fresh.length) {
      const { data, error } = await supabase.from('trainers').insert(fresh.map(n => ({ org_id: orgId, full_name: n }))).select('id, full_name')
      if (error) return setErr(errText(error.message))
      const made = new Map(((data ?? []) as { id: string; full_name: string }[]).map((t, k) => [fresh[k], t.id]))
      ids = v.map(x => made.get(x) ?? x)
      reload()
    }
    await onChange(ids)
  }
  return <>
    <MultiSelect value={value} onChange={change} options={options} disabled={disabled} ariaLabel={ariaLabel} allowCustom customLabel="Thêm giảng viên"
      placeholder={placeholder} empty="Chưa có giảng viên nào: gõ họ tên để thêm" />
    {err && <small className="warnline">{err}</small>}
  </>
}

// ===== Trang danh sách giảng viên =====
const BLANK = { full_name: '', title: '', workplace: '', expertise: '', email: '', phone: '', note: '' }
type Form = typeof BLANK
const toRow = (f: Form) => ({ full_name: f.full_name.trim(), title: f.title.trim() || null, workplace: f.workplace.trim() || null, expertise: f.expertise.trim() || null,
  email: f.email.trim() || null, phone: f.phone.trim() || null, note: f.note.trim() || null })

export function TrainersPage({ orgId }: { orgId: string }) {
  // Quản trị hệ thống: giảng viên của tất cả đơn vị trong một danh sách, sửa thẳng
  // 21/12: khung chia đôi (CLAUDE.md §5): bấm dòng mở khung phải (xem, Ngừng mời ⇄ Mời lại, ✎ 🗑), thêm / sửa ở khung phải
  const every = useAllMode(), orgName = useOrgName()
  const ofl = useOrgFilter()
  const { list, reload } = useTrainers(orgId, !!every)
  const [can, setCan] = useState(false)
  const [use, setUse] = useState<Map<string, number>>(new Map())
  const [open, setOpen] = useState<string | null>(null)
  const [form, setForm] = useState<(Form & { id?: string; org: string }) | null>(null)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [q, setQ] = useState('')
  const [fs, setFs] = useState<string[]>([])
  // Điểm nhà giáo chấm giảng viên sau khoá (114)
  const [rate, setRate] = useState<Map<string, TRate>>(new Map())
  useEffect(() => { supabase.rpc('trainer_feedback_stats', { p_year: null }).then(({ data, error }) => { if (!error) setRate(new Map(((data as TRate[]) ?? []).map(r => [r.trainer_id, r]))) }) }, [orgId])
  useEffect(() => { supabase.rpc('training_can_write', { p_org: orgId }).then(({ data }) => setCan(!!data)) }, [orgId])
  // Số chương trình trong đợt + buổi đào tạo đã phân công mỗi giảng viên
  useEffect(() => {
    (async () => {
      const [i, s] = await Promise.all([
        every ? supabase.from('training_plan_items').select('trainer_ids') : supabase.from('training_plan_items').select('trainer_ids, training_plans!inner(org_id)').eq('training_plans.org_id', orgId),
        every ? supabase.from('training_sessions').select('trainer_ids') : supabase.from('training_sessions').select('trainer_ids').eq('org_id', orgId),
      ])
      const m = new Map<string, number>()
      for (const r of [...(i.data ?? []), ...(s.data ?? [])] as { trainer_ids: string[] | null }[]) for (const id of r.trainer_ids ?? []) m.set(id, (m.get(id) ?? 0) + 1)
      setUse(m)
    })()
  }, [orgId, list])

  const all = list ?? []
  const stOf = (t: Trainer) => t.active ? 'active' : 'off'
  // Đang mời lên trước
  const shown = all.filter(t => (!fs.length || fs.includes(stOf(t))) && ofl.fit(t.org_id)
    && (!q || `${t.full_name} ${t.title ?? ''} ${t.workplace ?? ''} ${t.expertise ?? ''}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => Number(b.active) - Number(a.active))
  async function setActive(t: Trainer, v: boolean) {
    const { error } = await supabase.from('trainers').update({ active: v }).eq('id', t.id)
    if (error) return errText(error.message)
    setMsg([v ? `Đã mời lại ${t.full_name}.` : `Đã chuyển ${t.full_name} sang Ngừng mời.`, false]); reload()
  }
  async function del(t: Trainer) {
    if (use.get(t.id)) return setMsg(['Giảng viên đã được phân công nên không xoá được; chuyển sang Ngừng mời để ẩn khỏi ô chọn.', true])
    if (!confirm(`Xoá giảng viên "${t.full_name}"?`)) return
    const { error } = await supabase.from('trainers').delete().eq('id', t.id)
    if (error) return setMsg([errText(error.message), true])
    setOpen(null); setMsg(['Đã xoá giảng viên.', false]); reload()
  }
  async function save() {
    if (!form) return
    if (!form.full_name.trim()) return setMsg(['Nhập họ tên giảng viên.', true])
    if (!form.org) return setMsg(['Chọn danh sách giảng viên của đơn vị nào.', true])
    const { data, error } = form.id ? await supabase.from('trainers').update(toRow(form)).eq('id', form.id).select('id').single()
      : await supabase.from('trainers').insert({ ...toRow(form), org_id: form.org }).select('id').single()
    if (error) return setMsg([errText(error.message), true])
    setMsg([form.id ? 'Đã lưu giảng viên. Tên ở đợt và lịch đã cập nhật theo.' : `Đã thêm giảng viên ${form.full_name.trim()}.`, false])
    setForm(null); setOpen((data as { id: string }).id); reload()
  }
  const setF = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => form && setForm({ ...form, [k]: e.target.value })
  const cur = open ? all.find(t => t.id === open) : undefined
  const stPill = (t: Trainer) => <Chip tone={t.active ? 'good' : ''}>{t.active ? 'Đang mời' : 'Ngừng mời'}</Chip>
  const close = () => { setOpen(null); setForm(null); setMsg(null) }
  const pane = form
    ? <SplitForm title={form.id ? `Sửa ${form.full_name || 'giảng viên'}` : 'Thêm giảng viên'} onCancel={() => { setForm(null); setMsg(null) }} onSave={save} err={msg?.[1] ? msg[0] : null}>
      {!form.id && <div className="wide"><OrgPick kind="unit" value={form.org} onChange={v => setForm({ ...form, org: v })} title="Thuộc danh sách giảng viên của" /></div>}
      <label className="field wide"><span>Họ tên *</span><input required autoFocus maxLength={120} value={form.full_name} onChange={setF('full_name')} placeholder="VD: Nguyễn Văn An" /></label>
      <label className="field"><span>Học hàm, học vị</span><input maxLength={40} value={form.title} onChange={setF('title')} placeholder="VD: TS., ThS." list="trainer-titles" />
        <datalist id="trainer-titles">{['GS.TS.', 'PGS.TS.', 'TS.', 'ThS.', 'CN.'].map(x => <option key={x} value={x} />)}</datalist></label>
      <label className="field s2"><span>Chuyên môn</span><input maxLength={300} value={form.expertise} onChange={setF('expertise')} placeholder="VD: Giáo dục STEM, Robotics" /></label>
      <label className="field wide"><span>Đơn vị công tác</span><input maxLength={200} value={form.workplace} onChange={setF('workplace')} placeholder="VD: Trường ĐHSP Hà Nội" /></label>
      <label className="field"><span>Điện thoại</span><input maxLength={30} value={form.phone} onChange={setF('phone')} /></label>
      <label className="field s2"><span>Email</span><input type="email" maxLength={200} value={form.email} onChange={setF('email')} /></label>
      <label className="field wide"><span>Ghi chú</span><textarea rows={2} maxLength={500} value={form.note} onChange={setF('note')} /></label>
    </SplitForm>
    : cur ? <SplitPane key={cur.id} title={trainerName(cur)} extra={!can && stPill(cur)} onClose={close}
      actions={can && <><StatusSwitch {...onOffSteps(cur.active, `giảng viên ${cur.full_name}`, v => setActive(cur, v), { on: 'Đang mời', off: 'Ngừng mời', stop: 'Ngừng mời', back: 'Mời lại' })} onError={m => setMsg([m, true])} />
        <ActionBar items={[{ key: 'edit', label: 'Sửa', icon: 'pencil', onClick: () => { setMsg(null); setForm({ id: cur.id, org: cur.org_id, full_name: cur.full_name, title: cur.title ?? '', workplace: cur.workplace ?? '', expertise: cur.expertise ?? '', email: cur.email ?? '', phone: cur.phone ?? '', note: cur.note ?? '' }) } },
          { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: () => del(cur) }] satisfies Act[]} /></>}>
      <SpInfo items={[...(every ? [['Thuộc danh sách', orgName(cur.org_id)] as [string, string]] : []), ['Học hàm, học vị', cur.title ?? ''], ['Đơn vị công tác', cur.workplace ?? ''],
        ['Chuyên môn', cur.expertise ?? ''], ['Điện thoại', cur.phone ?? ''], ['Email', cur.email ?? ''], ['Ghi chú', cur.note ?? '']]} />
      <SpSection title="Phân công"><p className="sub" style={{ margin: 0 }}>{use.get(cur.id) ? `${use.get(cur.id)} chương trình trong đợt / buổi đào tạo` : 'Chưa được phân công.'}</p></SpSection>
      <SpSection title="Đánh giá của giáo viên">{(r => r ? <p style={{ margin: 0 }}><Chip tone={r.overall >= 4 ? 'good' : r.overall >= 3 ? 'warn' : 'bad'}>{score(r.overall)}★</Chip> {r.responses} phiếu · {r.plans} khoá
        <br /><small className="sub">Chuyên môn {score(r.expertise)} · Truyền đạt {score(r.delivery)} · Tương tác {score(r.interaction)}</small></p>
        : <p className="sub" style={{ margin: 0 }}>Chưa có phiếu đánh giá.</p>)(rate.get(cur.id))}</SpSection>
    </SplitPane> : null
  return <>
    {can && <HeadAction><button type="button" className="primary ttadd" onClick={() => { setMsg(null); setOpen(null); setForm({ ...BLANK, org: orgId }) }}>+ Thêm giảng viên</button></HeadAction>}
    {msg && !(form && msg[1]) && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    {!list ? <p className="sub">Đang tải…</p> : <DataTable id="training-trainers" fit noun="giảng viên" onRow={t => { setMsg(null); setForm(null); setOpen(t.id) }} rows={shown} rowKey={t => t.id}
      pane={pane} paneCols={['name', 'work', 'st']} selKey={form ? form.id ?? null : open} cols={[
      { key: 'name', label: 'Giảng viên', fixed: true, values: t => [trainerName(t)], text: t => `${trainerName(t)} ${t.note ?? ''}`,
        cell: t => <b title={[every && 'Danh sách của ' + orgName(t.org_id), t.note].filter(Boolean).join(' · ') || undefined}>{trainerName(t)}</b> },
      { key: 'work', label: 'Đơn vị công tác', text: t => t.workplace ?? '', cell: t => t.workplace || '—' },
      { key: 'exp', label: 'Chuyên môn', text: t => t.expertise ?? '', cell: t => t.expertise || '—' },
      { key: 'title', label: 'Học hàm · chức danh', off: true, text: t => t.title ?? '', cell: t => t.title || '—' },
      { key: 'email', label: 'Email', off: true, text: t => t.email ?? '', cell: t => t.email || '—' },
      { key: 'phone', label: 'Điện thoại', off: true, text: t => t.phone ?? '', cell: t => t.phone || '—' },
      { key: 'contact', label: 'Liên hệ', values: t => [t.phone ?? '', t.email ?? ''], text: t => [t.phone, t.email].filter(Boolean).join(' '), cell: t => [t.phone, t.email].filter(Boolean).join(' · ') || '—' },
      { key: 'use', label: 'Phân công', num: true, text: t => String(use.get(t.id) ?? 0), cell: t => use.get(t.id) || '—' },
      { key: 'rate', label: 'Đánh giá của GV', cell: t => (r => r ? <span title={`${r.responses} phiếu · ${r.plans} khoá`}><Chip tone={r.overall >= 4 ? 'good' : r.overall >= 3 ? 'warn' : 'bad'}>{score(r.overall)}★</Chip> {r.responses} phiếu</span> : '—')(rate.get(t.id)) },
      { key: 'st', label: 'Trạng thái', text: t => t.active ? 'Đang mời' : 'Ngừng mời', cell: stPill },
    ] as Col<Trainer>[]}
      empty={all.length ? 'Không có giảng viên nào khớp.' : 'Chưa có giảng viên nào.'}
      left={<span className="tschedf"><input type="search" className="ttsearch" placeholder="Tìm họ tên, đơn vị công tác, chuyên môn…" value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm giảng viên" />
        <MultiSelect value={fs} onChange={setFs} options={[['active', `Đang mời (${all.filter(t => t.active).length})`], ['off', `Ngừng mời (${all.filter(t => !t.active).length})`]]} placeholder="Trạng thái" ariaLabel="Trạng thái" compact />
        <MoreFilters active={ofl.active}>{ofl.node(all.map(t => t.org_id))}</MoreFilters>
        <InfoTip bare>Danh sách giảng viên dùng chung cho tất cả đợt và buổi đào tạo của đơn vị. Ở đợt và lịch, ô Giảng viên chọn được nhiều người từ danh sách này; gõ họ tên chưa có thì thêm nhanh. Giảng viên đã phân công không xoá được, chuyển sang "Ngừng mời" để ẩn khỏi ô chọn.</InfoTip></span>} />}
  </>
}
