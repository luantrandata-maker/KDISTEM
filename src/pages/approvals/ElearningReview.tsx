import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { MultiSelect } from '../../components/MultiSelect'
import { WfEdit, WfFacts, WfHead } from './WfFacts'

// Quyền tạo và duyệt khoá học / đề luyện e-learning (226), ở Quy trình phê duyệt, nhóm 1.
type Creators = 'kdi' | 'kdi_dept' | 'all'
type Approver = 'school' | 'school_dept'
type Person = { id: string; name: string }
type Info = {
  system: { creators: Creators; allow_own: boolean; review: boolean; approver: Approver } | null
  own: { can_create: boolean | null; review: boolean | null; approver: Approver | null } | null
  effective: { can_create: boolean; review: boolean; approver: string | null; source: 'own' | 'system' | 'kdi' } | null
  type: string | null; can_system: boolean; can_own: boolean
  kdi: { enabled: boolean; can_set: boolean; me: string; positions: { id: string; name: string; approve: boolean; holders: Person[] }[] } | null
}
export const EL_CREATORS: Record<Creators, string> = { kdi: 'Chỉ KDI', kdi_dept: 'KDI và Sở / Phòng', all: 'Tất cả đơn vị' }
const EL_APPROVER: Record<Approver, string> = { school: 'Ban giám hiệu duyệt', school_dept: 'Ban giám hiệu duyệt rồi Sở / Phòng duyệt' }
const EL_WHO: Record<Approver, string> = { school: 'Ban giám hiệu', school_dept: 'Ban giám hiệu, rồi Sở / Phòng' }

function useElSettings(org: string | null) {
  const [info, setInfo] = useState<Info | null>(null)
  const load = () => supabase.rpc('elearning_settings_get', { p_org: org }).then(({ data, error }) => setInfo(error ? null : (data as Info) ?? null))
  useEffect(() => { load() }, [org])
  return { info, load }
}

/** Thẻ "Khoá học & đề luyện" (226). org = null: mặc định của KDI cho toàn hệ thống (ai được tạo, duyệt bản của trường, cho đơn vị tự đặt);
 *  trường / Sở (quản trị đơn vị) đặt riêng khi KDI cho phép, hoặc Bỏ để theo mặc định. Sở / Phòng chỉ có quyền tạo (bản của Sở không qua duyệt). */
export function ElearningReviewCard({ org }: { org: string | null }) {
  const { info, load } = useElSettings(org)
  const [edit, setEdit] = useState<{ creators: Creators; allow: boolean; create: boolean; review: boolean; approver: Approver } | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  if (!info?.system) return null
  const sys = !org
  if (sys && !info.can_system) return null
  const school = sys || info.type === 'school'
  const s = info.system, e = info.effective
  const cur = sys ? { create: s.creators !== 'kdi', review: s.review, approver: s.approver }
    : { create: !!e?.can_create, review: !!e?.review, approver: (e?.approver ?? 'school') as Approver }
  const can = sys ? info.can_system : info.can_own
  const own = !sys && e?.source === 'own'
  const source = sys ? `KDI đặt mặc định · ${s.allow_own ? 'đơn vị được tự đặt' : 'đơn vị không tự đặt'}` : own ? 'Đơn vị thiết lập'
    : s.allow_own ? 'Theo mặc định của KDI' : 'Theo mặc định của KDI · đơn vị không tự đặt'
  async function run(fn: string, args: Record<string, unknown>) {
    setBusy(true); setErr('')
    const { error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error) return setErr(/function|schema cache/i.test(error.message) ? 'Hãy chạy migration 226 trên Supabase.' : error.message)
    setEdit(null); load()
  }
  const save = () => edit && (sys
    ? run('elearning_settings_save', { p_org: null, p_creators: edit.creators, p_allow: edit.allow, p_review: edit.review, p_approver: edit.approver, p_can_create: null })
    : run('elearning_settings_save', { p_org: org, p_creators: null, p_allow: null, p_review: school ? edit.review : null, p_approver: school ? edit.approver : null, p_can_create: edit.create }))
  const reset = () => confirm('Bỏ thiết lập riêng? Đơn vị dùng lại mặc định của KDI.') && run('elearning_settings_reset', { p_org: org })
  const start = () => setEdit({ creators: s.creators, allow: s.allow_own, create: cur.create, review: cur.review, approver: cur.approver })

  return <section className={'panel wf' + (edit ? ' wfediting' : '')}>
    <WfHead title="Khoá học & đề luyện" source={source} need={edit || !school ? null : cur.review}
      actions={edit ? <><button type="button" disabled={busy} onClick={() => { setEdit(null); setErr('') }}>Huỷ</button><button type="button" className="primary" disabled={busy} onClick={save}>Lưu</button></>
        : can && <>{own && <button type="button" disabled={busy} onClick={reset} title="Bỏ thiết lập riêng, dùng mặc định của KDI">Bỏ</button>}<WfEdit onClick={start} /></>} />
    {edit ? <div className="wfrev">
      {sys ? <div className="wfrevp"><span>Ai được tạo</span>
        <select value={edit.creators} aria-label="Ai được tạo" onChange={ev => setEdit({ ...edit, creators: ev.target.value as Creators })}>
          {(Object.keys(EL_CREATORS) as Creators[]).map(k => <option key={k} value={k}>{EL_CREATORS[k]}</option>)}
        </select></div>
        : <label><input type="checkbox" checked={edit.create} onChange={ev => setEdit({ ...edit, create: ev.target.checked })} /> Đơn vị được tạo khoá học, đề luyện</label>}
      {school && <label><input type="checkbox" checked={edit.review} onChange={ev => setEdit({ ...edit, review: ev.target.checked })} /> Duyệt bản của trường trước khi ban hành</label>}
      {school && edit.review && <div className="wfrevp"><span>Người duyệt</span>
        <select value={edit.approver} aria-label="Người duyệt" onChange={ev => setEdit({ ...edit, approver: ev.target.value as Approver })}>
          {(Object.keys(EL_APPROVER) as Approver[]).map(k => <option key={k} value={k}>{EL_APPROVER[k]}</option>)}
        </select></div>}
      {sys && <label><input type="checkbox" checked={edit.allow} onChange={ev => setEdit({ ...edit, allow: ev.target.checked })} /> Cho trường, Sở tự thiết lập</label>}
      <p className="wfrevn sub">Trong đơn vị, ai được tạo / được duyệt theo dòng "E-learning & luyện thi" ở Vai trò và phân quyền (cột Tạo mới, Duyệt). Bản đang chờ duyệt vẫn đi theo cách duyệt lúc gửi.</p>
    </div> : <>
      <div className="wfline">{sys ? <>Được tạo: <b>{EL_CREATORS[s.creators]}</b></> : <>Đơn vị tạo khoá học, đề luyện: <b>{cur.create ? 'Được' : 'Không, chỉ dùng nội dung của KDI / cấp trên'}</b></>}</div>
      {school && <WfFacts need={cur.review} who={EL_WHO[cur.approver]} off="Người soạn bấm Ban hành" />}
    </>}
    {err && <p className="warnline" role="alert">{err}</p>}
  </section>
}

/** Thẻ "Khoá học & đề luyện của KDI" (226, chỉ KDI thấy): bật / tắt duyệt bản của KDI, chọn chức vụ được duyệt (như Học liệu, 199) */
export function ElearningKdiReviewCard() {
  const { info, load } = useElSettings(null)
  const [edit, setEdit] = useState<{ on: boolean; ids: string[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const k = info?.kdi
  if (!k) return null
  const list = k.positions
  const sel = list.filter(p => edit ? edit.ids.includes(p.id) : p.approve)
  const holders = (ps: typeof list) => ps.map(p => `${p.name}: ${p.holders.map(h => h.name).join(', ') || 'chưa có ai'}`).join(' · ')
  async function save() {
    if (!edit || !k) return
    if (edit.on && !edit.ids.length) return setErr('Chọn ít nhất một chức vụ duyệt.')
    if (edit.on && !sel.some(p => p.holders.length)) return setErr('Chưa có ai giữ chức vụ đã chọn. Gán chức vụ ở Người dùng & vai trò › KDI.')
    if (k.enabled && !edit.on && !confirm('Tắt duyệt khoá học, đề luyện của KDI?\n\nMọi tài khoản KDI ban hành được ngay. Bản đang chờ duyệt trở về nháp.')) return
    if (edit.on && !sel.some(p => p.holders.some(h => h.id === k.me)) && !confirm('Bạn không giữ chức vụ duyệt nào đã chọn.\n\nSau khi lưu, bạn không ban hành khoá học, đề luyện của KDI và không đổi được thiết lập này. Tiếp tục?')) return
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('elearning_kdi_review_save', { p_enabled: edit.on, p_positions: edit.ids })
    setBusy(false)
    if (error) return setErr(error.message)
    setEdit(null); load()
  }
  return <section className={'panel wf' + (edit ? ' wfediting' : '')}>
    <WfHead title="Khoá học & đề luyện của KDI" source="KDI thiết lập" need={edit ? null : k.enabled}
      actions={edit ? <><button type="button" disabled={busy} onClick={() => { setEdit(null); setErr('') }}>Huỷ</button><button type="button" className="primary" disabled={busy} onClick={save}>Lưu</button></>
        : k.can_set && <WfEdit onClick={() => setEdit({ on: k.enabled, ids: sel.map(p => p.id) })} />} />
    {edit ? <div className="wfrev">
      <label><input type="checkbox" checked={edit.on} onChange={e => setEdit({ ...edit, on: e.target.checked })} /> Duyệt trước khi ban hành</label>
      {edit.on && <div className="wfrevp"><span>Chức vụ duyệt</span><MultiSelect value={edit.ids} onChange={ids => { setErr(''); setEdit({ ...edit, ids }) }} options={list.map(p => [p.id, p.name] as [string, string])}
        placeholder="Chọn chức vụ" ariaLabel="Chức vụ duyệt" show={5} /></div>}
      {edit.on && sel.length > 0 && <p className="wfrevn sub">{holders(sel)}</p>}
    </div> : <WfFacts need={k.enabled} who={sel.map(p => p.name).join(', ') || '—'} off="KDI ban hành thẳng" whoTip={holders(sel)} />}
    {err && <p className="warnline" role="alert">{err}</p>}
  </section>
}
