import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Icon } from '../../components/Icon'
import { MultiSelect } from '../../components/MultiSelect'
import { useTopicReview, type Person } from '../../lib/topicReview'

/** Người dùng & vai trò › KDI (199): chức vụ của từng tài khoản KDI và danh mục chức vụ. Chức vụ nào được duyệt học liệu: Quy trình phê duyệt */
export function KdiPositions({ q }: { q: string }) {
  const { info, reload } = useTopicReview()
  const [edit, setEdit] = useState<{ user: string; ids: string[] } | null>(null)
  const [pos, setPos] = useState<{ id: string | null; name: string } | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  if (!info) return <p className="sub">Đang tải…</p>
  const list = info.positions ?? []
  const of = (u: string) => list.filter(p => p.holders.some(h => h.id === u))
  const staff = info.staff.filter(u => !q.trim() || u.name.toLowerCase().includes(q.trim().toLowerCase()))
  async function run(fn: string, args: object) {
    setBusy(true); setErr('')
    const { error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error) return setErr(error.message)
    setEdit(null); setPos(null); reload()
  }
  const saveUser = (u: Person) => {
    if (!edit) return
    if (u.id === info.me && info.enabled && info.can && !list.some(p => p.approve && edit.ids.includes(p.id))
      && !confirm('Bạn sẽ không còn giữ chức vụ duyệt, không ban hành được học liệu. Tiếp tục?')) return
    run('kdi_user_positions_set', { p_user: u.id, p_positions: edit.ids })
  }
  const posForm = pos && <form className="kpform" onSubmit={e => { e.preventDefault(); run('kdi_position_save', { p_id: pos.id, p_name: pos.name }) }}>
    <input autoFocus aria-label="Tên chức vụ" placeholder="VD: Trưởng phòng Học liệu" maxLength={80} value={pos.name} onChange={e => setPos({ ...pos, name: e.target.value })} />
    <button type="button" onClick={() => setPos(null)}>Huỷ</button><button className="primary" disabled={busy || !pos.name.trim()}>Lưu</button></form>
  return <>
    {err && <p className="warnline" role="alert">{err}</p>}
    <div className="wrap"><table>
      <thead><tr><th>Tài khoản KDI</th><th>Chức vụ</th><th>Duyệt học liệu</th><th /></tr></thead>
      <tbody>{staff.map(u => { const ed = edit?.user === u.id ? edit : null, ps = of(u.id)
        return <tr key={u.id}>
          <td><b>{u.name}</b>{u.id === info.me && <small className="sub"> (bạn)</small>}</td>
          <td className="kpcell">{ed ? <MultiSelect value={ed.ids} onChange={ids => setEdit({ ...ed, ids })} options={list.map(p => [p.id, p.name] as [string, string])} placeholder="Chọn chức vụ" ariaLabel="Chức vụ" show={5} />
            : ps.length ? ps.map(p => <span key={p.id} className="chip">{p.name}</span>) : <span className="sub">—</span>}</td>
          <td>{ps.some(p => p.approve) ? '✓' : '—'}</td>
          <td className="kpact">{ed ? <><button type="button" onClick={() => { setEdit(null); setErr('') }}>Huỷ</button><button type="button" className="primary" disabled={busy} onClick={() => saveUser(u)}>Lưu</button></>
            : <button type="button" className="iconbtn" aria-label={`Sửa chức vụ của ${u.name}`} onClick={() => setEdit({ user: u.id, ids: ps.map(p => p.id) })}><Icon n="pencil" size={16} /></button>}</td>
        </tr> })}
        {!staff.length && <tr><td colSpan={4}>Không có tài khoản phù hợp.</td></tr>}</tbody>
    </table></div>
    <div className="bar kpbar"><h3>Danh mục chức vụ</h3>{!pos && <button type="button" className="primary" onClick={() => { setErr(''); setPos({ id: null, name: '' }) }}>+ Thêm chức vụ</button>}</div>
    {pos && !pos.id && posForm}
    <div className="wrap"><table>
      <thead><tr><th>Chức vụ</th><th>Đang giữ</th><th>Duyệt học liệu</th><th /></tr></thead>
      <tbody>{list.map(p => <tr key={p.id}>
        <td>{pos?.id === p.id ? posForm : <b>{p.name}</b>}</td>
        <td>{p.holders.map(h => h.name).join(', ') || <span className="sub">Chưa có ai</span>}</td>
        <td>{p.approve ? '✓' : '—'}</td>
        <td className="kpact">{pos?.id !== p.id && <><button type="button" className="iconbtn" aria-label={`Đổi tên ${p.name}`} onClick={() => { setErr(''); setPos({ id: p.id, name: p.name }) }}><Icon n="pencil" size={16} /></button>
          <button type="button" className="iconbtn" aria-label={`Xoá ${p.name}`} onClick={() => confirm(`Xoá chức vụ "${p.name}"?${p.holders.length ? `\n\n${p.holders.length} người đang giữ sẽ được gỡ.` : ''}`) && run('kdi_position_delete', { p_id: p.id })}><Icon n="trash" size={16} /></button></>}</td>
      </tr>)}
        {!list.length && <tr><td colSpan={4}>Chưa có chức vụ.</td></tr>}</tbody>
    </table></div>
  </>
}
