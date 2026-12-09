import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

type Approver = 'school' | 'kdi' | 'school_kdi'
type Setting = { enabled: boolean; approver: Approver }
type Info = {
  system: (Setting & { allow_school: boolean }) | null; own: Setting | null
  effective: Setting & { source: 'own' | 'system' | 'default' }; can_system: boolean; can_own: boolean
}
export const PPCT_APPROVER: Record<Approver, string> = { school: 'Ban giám hiệu duyệt', kdi: 'KDI duyệt', school_kdi: 'Trường duyệt rồi KDI duyệt' }
export const ppctReviewText = (s: Setting) => s.enabled ? PPCT_APPROVER[s.approver] : 'Không cần duyệt: người soạn bấm Ban hành'

/** Thẻ "Phân phối chương trình" ở Quy trình phê duyệt (200). KDI đặt mặc định cho toàn hệ thống và cho / không cho trường tự đặt;
 *  trường (quản trị trường) đặt riêng hoặc Bỏ để theo mặc định. org = null: thiết lập của hệ thống. */
export function PpctReviewCard({ org }: { org: string | null }) {
  const [info, setInfo] = useState<Info | null>(null)
  const [edit, setEdit] = useState<(Setting & { allow: boolean }) | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const load = () => supabase.rpc('ppct_review_get', { p_org: org }).then(({ data }) => setInfo((data as Info) ?? null))
  useEffect(() => { load() }, [org])
  if (!info?.effective) return null
  const sys = !org
  if (sys && !info.can_system) return null
  const cur: Setting = sys ? (info.system ?? { enabled: true, approver: 'school' }) : info.effective
  const can = sys ? info.can_system : info.can_own
  const source = sys ? 'Mặc định cho toàn hệ thống' : info.own && info.effective.source === 'own' ? 'Thiết lập riêng của trường'
    : info.system?.allow_school === false ? 'Theo mặc định của KDI (KDI không cho trường tự đặt)' : 'Theo mặc định của KDI'

  async function run(fn: string, args: Record<string, unknown>) {
    setBusy(true); setErr('')
    const { error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error) return setErr(error.message)
    setEdit(null); load()
  }
  const save = () => edit && run('ppct_review_save', { p_org: org, p_enabled: edit.enabled, p_approver: edit.approver, p_allow: edit.allow })
  const reset = () => confirm('Bỏ thiết lập riêng? Phân phối gửi từ bây giờ theo mặc định của KDI.') && run('ppct_review_reset', { p_org: org })

  return <section className="panel wf wfwide">
    <div className="bar">
      <div><h3>Phân phối chương trình</h3><small className="sub">{source}</small></div>
      <div className="actions">{edit ? <><button type="button" disabled={busy} onClick={() => { setEdit(null); setErr('') }}>Huỷ</button><button type="button" className="primary" disabled={busy} onClick={save}>Lưu</button></>
        : can && <><button type="button" onClick={() => setEdit({ ...cur, allow: info.system?.allow_school ?? true })}>{sys || info.own ? 'Sửa' : 'Thiết lập'}</button>
          {!sys && info.own && <button type="button" disabled={busy} onClick={reset}>Bỏ</button>}</>}</div>
    </div>
    {edit ? <div className="wfrev">
      <label><input type="checkbox" checked={edit.enabled} onChange={e => setEdit({ ...edit, enabled: e.target.checked })} /> Duyệt trước khi ban hành</label>
      {edit.enabled && <div className="wfrevp"><span>Người duyệt</span>
        <select value={edit.approver} aria-label="Người duyệt" onChange={e => setEdit({ ...edit, approver: e.target.value as Approver })}>
          {(Object.keys(PPCT_APPROVER) as Approver[]).map(k => <option key={k} value={k}>{PPCT_APPROVER[k]}</option>)}
        </select></div>}
      {sys && <label><input type="checkbox" checked={edit.allow} onChange={e => setEdit({ ...edit, allow: e.target.checked })} /> Cho trường tự thiết lập</label>}
      <p className="wfrevn sub">Bản đang chờ duyệt vẫn đi theo cách duyệt lúc gửi.</p>
    </div> : <p className="wfrevn"><b>{ppctReviewText(cur)}</b>{sys && <span className="sub"> · {info.system?.allow_school === false ? 'Trường không tự đặt được' : 'Trường được tự thiết lập'}</span>}</p>}
    {err && <p className="warnline" role="alert">{err}</p>}
  </section>
}
