import { MultiSelect } from '../components/MultiSelect'
import { TrackName } from '../components/TrackName'
import { trackName } from '../lib/stemTracks'
import { HeadAction } from '../components/PageFrame'
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react'
import { DataTable, type Col } from '../components/DataTable'
import { supabase } from '../lib/supabase'
import { OrgPick, useAllMode } from '../components/OrgScope'
import { useStemTracks } from '../lib/stemTracks'
import { useEduLevels } from '../lib/eduLevels'
import { SplitPane, SplitForm, SpInfo } from '../components/SplitPane'
import { ActionBar, type Act } from '../components/ActionBar'
import { StatusSwitch, onOffSteps } from '../components/StatusSwitch'
import { InfoTip } from '../components/InfoTip'
import { Tabs } from './teacher/common'
// Đề kiểm tra của môn (109): dùng màn đề luyện E-learning, lọc theo môn
const SubjectExams = lazy(() => import('./elearning/Manage').then(m => ({ default: m.SubjectExams })))

// Danh mục môn học (MonHoc, migration 064): KDI, Sở, Phòng, trường đều có danh mục riêng; môn "dùng chung" của KDI /
// cấp trên hiện ở đơn vị trực thuộc. Học phần của chương trình giáo dục gắn với môn trong danh mục (edu_unit_subjects).
export type Subject = {
  id: string; org_id: string; code: string | null; name: string; domain: string | null; description: string | null
  levels: string[]; ct_codes: string[]; scope: 'own' | 'children'; active: boolean; sort: number; owner_name?: string | null
}
export type SubjectMode = 'school' | 'authority' | 'platform'
const errText = (m: string) => (/schema cache|does not exist/i.test(m) ? 'Hãy chạy migration 064 trên Supabase.'
  : /row-level|42501/i.test(m) ? 'Bạn không có quyền sửa danh mục môn học của đơn vị.'
  : /23503|foreign key/i.test(m) ? 'Môn đang được học phần của chương trình dùng — hãy chuyển sang "Ngừng dùng".'
  : /23505|duplicate/i.test(m) ? 'Đơn vị đã có môn trùng tên hoặc trùng mã.' : m)

// Dùng chung trong phiên (nhiều ô chọn môn trên một màn chỉ tải một lần); `reload()` sau khi sửa danh mục.
let cache: Subject[] | null = null
let cacheErr = ''
let pending: Promise<void> | null = null
const subs = new Set<() => void>()
function fetchSubjects(force = false): Promise<void> {
  if (cache && !force) return Promise.resolve()
  if (!pending || force) {
    pending = Promise.resolve(supabase.from('subjects').select('*, owner_name').order('sort').order('name')).then(({ data, error }) => {
      cacheErr = error ? errText(error.message) : ''
      cache = (data as Subject[]) ?? []
      pending = null
      subs.forEach(f => f())
    })
  }
  return pending
}

/** Môn học nhìn thấy được (của đơn vị + dùng chung từ KDI / cấp trên), sắp theo thứ tự và tên. */
export function useSubjects() {
  const [, tick] = useState(0)
  useEffect(() => {
    const f = () => tick(n => n + 1)
    subs.add(f)
    fetchSubjects().then(f)
    return () => { subs.delete(f) }
  }, [])
  return { subjects: cache ?? [], loaded: cache !== null, err: cacheErr, reload: () => fetchSubjects(true) }
}

export function SubjectsCatalog({ orgId, mode = 'school' }: { orgId: string | null; mode?: SubjectMode }) {
  const { subjects, loaded, err, reload } = useSubjects()
  const { codes: ctCodes, allCodes } = useStemTracks()
  const { levels: lvList, name: levelName } = useEduLevels()
  const LEVELS = lvList.map(l => [l.code, l.name] as [string, string])
  const [canEdit, setCanEdit] = useState(mode !== 'school')
  const [form, setForm] = useState<Partial<Subject> | null>(null)
  const [view, setView] = useState<Subject | null>(null)
  const [vtab, setVtab] = useState<'info' | 'exam'>('info')
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  useEffect(() => {
    if (mode === 'school') supabase.rpc('has_perm', { p_module: 'curriculum', p_action: 'edit' }).then(({ data }) => setCanEdit(!!data))
  }, [mode])

  // Quản trị hệ thống: môn học của tất cả đơn vị trong một danh sách, sửa thẳng
  const every = useAllMode()
  const own = every ? subjects : subjects.filter(s => s.org_id === orgId)
  const shared = every ? [] : subjects.filter(s => s.org_id !== orgId)

  async function save() {
    if (!form || !orgId) return
    const row = {
      code: form.code?.trim() || null, name: (form.name ?? '').trim(), domain: form.domain?.trim() || null,
      description: form.description?.trim() || null, levels: form.levels ?? [], ct_codes: form.ct_codes ?? [],
      scope: mode === 'school' ? 'own' : form.scope ?? 'children', active: form.active !== false, sort: Number(form.sort) || 0,
    }
    if (!row.name) return setMsg(['Nhập tên môn học.', true])
    const { data, error } = form.id
      ? await supabase.from('subjects').update(row).eq('id', form.id).select('*, owner_name')
      : await supabase.from('subjects').insert({ ...row, org_id: form.org_id || orgId }).select('*, owner_name')
    if (error) return setMsg([errText(error.message + ' ' + (error.code ?? '')), true])
    if (!data?.length) return setMsg([errText('row-level'), true])
    setForm(null); setMsg(null); if (form.id) setView(data[0] as Subject); reload()
  }
  async function setActive(s: Subject, active: boolean) {
    const { error } = await supabase.from('subjects').update({ active }).eq('id', s.id)
    if (error) return errText(error.message)
    setView(v => v && v.id === s.id ? { ...v, active } : v); reload()
  }
  async function remove(s: Subject) {
    if (!confirm(`Xoá môn "${s.name}"? Môn đang được học phần dùng thì không xoá được, hãy ngừng dùng.`)) return
    const { data, error } = await supabase.from('subjects').delete().eq('id', s.id).select('id')
    if (error) return setMsg([errText(error.message + ' ' + (error.code ?? '')), true])
    if (!data?.length) return setMsg([errText('row-level'), true])
    setMsg(null); setView(null); reload()
  }

  const stPill = (s: Subject) => <span className={'pill ' + (s.active ? 'good' : 'inactive')}>{s.active ? 'Đang dùng' : 'Ngừng dùng'}</span>
  const subjCols = (mine: boolean): Col<Subject>[] => [
    { key: 'name', label: 'Môn học', fixed: true, values: s => [s.name], text: s => [s.code, s.name, s.description].join(' '),
      cell: s => <b title={s.code ?? undefined}>{s.name}</b> },
    { key: 'domain', label: 'Lĩnh vực', text: s => s.domain ?? '', cell: s => s.domain ?? '—' },
    { key: 'levels', label: 'Cấp học', values: s => s.levels.length ? s.levels.map(levelName) : ['Tất cả cấp'], text: s => s.levels.map(levelName).join(', ') || 'Tất cả cấp',
      cell: s => s.levels.length ? s.levels.map(levelName).join(', ') : 'Tất cả cấp' },
    { key: 'code', label: 'Mã môn', off: true, text: s => s.code ?? '', cell: s => s.code || '—' },
    { key: 'desc', label: 'Mô tả', off: true, text: s => s.description ?? '', cell: s => s.description || '—' },
    { key: 'ct', label: 'Loại chương trình', values: s => s.ct_codes.map(trackName), text: s => s.ct_codes.map(trackName).join(', '),
      cell: s => s.ct_codes.length ? <span className="nw">{s.ct_codes.map((c, i) => <span key={c}>{i > 0 && ', '}<TrackName code={c} /></span>)}</span> : '—' },
    { key: 'scope', label: mine ? 'Phạm vi' : 'Đơn vị', text: s => mine ? (s.scope === 'children' ? 'Dùng chung cho đơn vị trực thuộc' : 'Chỉ đơn vị mình') + ' ' + (s.owner_name ?? '') : s.owner_name ?? '',
      cell: s => <>{mine ? (s.scope === 'children' ? 'Dùng chung cho đơn vị trực thuộc' : 'Chỉ đơn vị mình') : s.owner_name ?? '—'}
        {mine && every && <small className="sub"> · {s.owner_name ?? '—'}</small>}</> },
    // Trạng thái lọc bằng Lọc theo cột (15/12: bỏ ô "Hiện môn ngừng dùng")
    { key: 'active', label: 'Trạng thái', text: s => s.active ? 'Đang dùng' : 'Ngừng dùng', cell: stPill },
  ]
  const open = (s: Subject) => { setVtab('info'); setMsg(null); setForm(null); setView(s) }
  const table = (rows: Subject[], mine: boolean, empty: ReactNode) => (
    <DataTable fit id={mine ? 'subjects-v3' : 'subjects-shared-v3'} rows={rows} rowKey={s => s.id} cols={subjCols(mine)} empty={empty} noun="môn" onRow={open}
      pane={paneMine === mine ? pane : null} paneCols={['name', 'levels', 'active']} selKey={form && !form.id ? null : view?.id ?? null} />
  )
  const domains = [...new Set(subjects.map(s => s.domain).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, 'vi'))
  const note = msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>

  // Khung chia đôi (chốt 15/12): chi tiết, thêm / sửa ở khung phải của bảng; Huỷ · Lưu trên đầu khung
  const close = () => { setMsg(null); setForm(null); setView(null) }
  const mayEdit = !!view && canEdit && (every || view.org_id === orgId)
  const pane = form ? <SplitForm title={form.id ? 'Sửa môn học' : 'Thêm môn học'} onCancel={() => { setForm(null); setMsg(null) }} onSave={save} err={msg?.[1] ? msg[0] : null}>
      <label className="field s2"><span>Tên môn học *</span><input required autoFocus value={form.name ?? ''} maxLength={120} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="VD: Lập trình và Điều khiển" /></label>
      <label className="field"><span>Mã</span><input value={form.code ?? ''} maxLength={40} onChange={e => setForm({ ...form, code: e.target.value })} placeholder="VD: LTDK" /></label>
      <label className="field"><span>Lĩnh vực kiến thức</span><input list="subject-domains" value={form.domain ?? ''} onChange={e => setForm({ ...form, domain: e.target.value })} placeholder="VD: Công nghệ – Kĩ thuật" /></label>
      <datalist id="subject-domains">{domains.map(d => <option key={d} value={d} />)}</datalist>
      <div className="field s2"><span>Cấp học (để trống = tất cả cấp)</span>
        <MultiSelect value={form.levels ?? []} onChange={v => setForm({ ...form, levels: v })} options={LEVELS} placeholder="Tất cả cấp học" ariaLabel="Cấp học" /></div>
      <div className="field wide"><span>Thuộc loại chương trình</span>
        <MultiSelect value={form.ct_codes ?? []} onChange={v => setForm({ ...form, ct_codes: v })} placeholder="Chọn loại chương trình…" ariaLabel="Loại chương trình"
          options={[...ctCodes, ...(form.ct_codes ?? []).filter(c => !ctCodes.includes(c) && allCodes.includes(c))].map(c => [c, trackName(c)])} /></div>
      {!form.id && <OrgPick kind="any" value={form.org_id ?? orgId ?? ''} onChange={v => setForm({ ...form, org_id: v })} />}
      {mode !== 'school' && <label className="field"><span>Phạm vi</span><select value={form.scope} onChange={e => setForm({ ...form, scope: e.target.value as Subject['scope'] })}>
        <option value="children">Dùng chung cho đơn vị trực thuộc</option><option value="own">Chỉ đơn vị mình</option></select></label>}
      <label className="field"><span>Thứ tự</span><input type="number" min={0} value={form.sort ?? 0} onChange={e => setForm({ ...form, sort: Number(e.target.value) })} /></label>
      <label className="field wide"><span>Mô tả</span><textarea rows={2} value={form.description ?? ''} onChange={e => setForm({ ...form, description: e.target.value })} /></label>
    </SplitForm>
    // Chi tiết: Ngừng dùng ⇄ Dùng lại trước ✎ 🗑 trên đầu khung; Thông tin · Đề kiểm tra là tab trong khung
    : view ? <SplitPane title={view.name} extra={!mayEdit && stPill(view)} onClose={close}
      actions={mayEdit && <><StatusSwitch {...onOffSteps(view.active, `môn "${view.name}"`, v => setActive(view, v))} onError={m => setMsg([m, true])} />
        <ActionBar items={[{ key: 'edit', label: 'Sửa', icon: 'pencil', onClick: () => { setMsg(null); setForm(view) } },
          { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: () => remove(view) }] satisfies Act[]} /></>}>
      <div className="subtabsrow"><Tabs value={vtab} onChange={setVtab} items={[['info', 'Thông tin'], ['exam', 'Đề kiểm tra']]} />
        {vtab === 'exam' && <InfoTip>Đề kiểm tra của môn: rút câu từ Ngân hàng câu hỏi theo ma trận chủ đề × mức độ, đặt số câu, thời gian, số lượt, trộn câu. Đề hiện cùng ở mục E-learning & luyện thi.</InfoTip>}</div>
      {vtab === 'info' ? <SpInfo items={[['Mã môn', view.code], ['Lĩnh vực', view.domain], ['Cấp học', view.levels.length ? view.levels.map(levelName).join(', ') : 'Tất cả cấp'],
        ['Loại chương trình', view.ct_codes.length ? view.ct_codes.map((c, i) => <span key={c}>{i > 0 && ', '}<TrackName code={c} /></span>) : ''],
        ['Phạm vi', view.scope === 'children' ? 'Dùng chung cho đơn vị trực thuộc' : 'Chỉ đơn vị mình'], ['Đơn vị', view.owner_name], ['Mô tả', view.description]]} />
        : <Suspense fallback={<p className="sub">Đang tải…</p>}><SubjectExams orgId={orgId} subject={view.name} /></Suspense>}
    </SplitPane> : null
  // Khung phải nằm cạnh bảng của dòng đang mở (môn của đơn vị / môn dùng chung); thêm mới ở bảng môn của đơn vị
  const paneMine = form ? !form.id || every || form.org_id === orgId : !!view && (every || view.org_id === orgId)

  const add = canEdit && orgId && <HeadAction><button type="button" className="primary ttadd" onClick={() => { setMsg(null); setView(null); setForm({ levels: [], ct_codes: [], scope: mode === 'school' ? 'own' : 'children', active: true, sort: subjects.reduce((m, x) => Math.max(m, x.sort ?? 0), 0) + 1 }) }}>+ Thêm môn học</button></HeadAction>
  return (
    <>
      {(note || err) && !(form && msg?.[1]) && (note || <p className="msg" role="status"><b>{err}</b></p>)}
      {add}
      {!loaded ? <p className="sub">Đang tải…</p> : (
        <>
          {!every && <h3>Của đơn vị ({own.length})</h3>}
          {table(own, true, canEdit ? 'Đơn vị chưa có môn riêng. Bấm "+ Thêm môn học".' : 'Đơn vị chưa có môn riêng.')}
          {!every && <><h3>Dùng chung từ KDI / cấp trên ({shared.length})</h3>
          {table(shared, false, 'Chưa có môn dùng chung.')}</>}
        </>
      )}
    </>
  )
}
