import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { MultiSelect } from '../../components/MultiSelect'
import { useTopicReview } from '../../lib/topicReview'
import { WfFacts } from './WfFacts'

/** Thẻ "Học liệu" ở Quy trình phê duyệt (198, chỉ KDI thấy): bật / tắt duyệt trước khi ban hành, chọn chức vụ được duyệt (199) */
export function TopicReviewCard() {
  const { info, reload } = useTopicReview()
  const [edit, setEdit] = useState<{ on: boolean; ids: string[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  if (!info) return null
  const list = info.positions ?? []
  const sel = list.filter(p => edit ? edit.ids.includes(p.id) : p.approve)
  const holders = <p className="wfrevn sub">{sel.map(p => `${p.name}: ${p.holders.map(h => h.name).join(', ') || 'chưa có ai'}`).join(' · ')}</p>
  async function save() {
    if (!edit || !info) return
    if (edit.on && !edit.ids.length) return setErr('Chọn ít nhất một chức vụ duyệt.')
    if (edit.on && !sel.some(p => p.holders.length)) return setErr('Chưa có ai giữ chức vụ đã chọn. Gán chức vụ ở Người dùng & vai trò › KDI.')
    if (info.enabled && !edit.on && !confirm('Tắt duyệt học liệu?\n\nMọi tài khoản KDI ban hành được ngay. Chủ đề đang chờ duyệt trở về đang soạn.')) return
    if (edit.on && !sel.some(p => p.holders.some(h => h.id === info.me)) && !confirm('Bạn không giữ chức vụ duyệt nào đã chọn.\n\nSau khi lưu, bạn không ban hành học liệu và không đổi được thiết lập này. Tiếp tục?')) return
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('topic_review_save', { p_enabled: edit.on, p_positions: edit.ids })
    setBusy(false)
    if (error) return setErr(error.message)
    setEdit(null); reload()
  }
  return <section className="panel wf wfwide">
    <div className="bar">
      <div><h3>Học liệu</h3><small className="sub">KDI thiết lập</small></div>
      <div className="actions">{edit ? <><button type="button" disabled={busy} onClick={() => { setEdit(null); setErr('') }}>Huỷ</button><button type="button" className="primary" disabled={busy} onClick={save}>Lưu</button></>
        : info.can_set && <button type="button" onClick={() => setEdit({ on: info.enabled, ids: sel.map(p => p.id) })}>Sửa</button>}</div>
    </div>
    {edit ? <div className="wfrev">
      <label><input type="checkbox" checked={edit.on} onChange={e => setEdit({ ...edit, on: e.target.checked })} /> Duyệt trước khi ban hành</label>
      {edit.on && <div className="wfrevp"><span>Chức vụ duyệt</span><MultiSelect value={edit.ids} onChange={ids => { setErr(''); setEdit({ ...edit, ids }) }} options={list.map(p => [p.id, p.name] as [string, string])}
        placeholder="Chọn chức vụ" ariaLabel="Chức vụ duyệt" show={5} /></div>}
      {edit.on && sel.length > 0 && holders}
    </div> : <WfFacts need={info.enabled} who={sel.map(p => p.name).join(', ') || '—'} off="KDI ban hành thẳng"
      whoTip={sel.map(p => `${p.name}: ${p.holders.map(h => h.name).join(', ') || 'chưa có ai'}`).join('\n')} />}
    {err && <p className="warnline" role="alert">{err}</p>}
  </section>
}
