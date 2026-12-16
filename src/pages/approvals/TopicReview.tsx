import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { MultiSelect } from '../../components/MultiSelect'
import { useTopicReview } from '../../lib/topicReview'
import { PART_N, TOPIC_KINDS } from '../../lib/topicParts'
import { InfoTip } from '../../components/InfoTip'
import { WfEdit, WfFacts, WfHead } from './WfFacts'

/** Thẻ "Học liệu" ở Quy trình phê duyệt (198, chỉ KDI thấy): bật / tắt duyệt trước khi ban hành, chọn chức vụ được duyệt (199),
 *  điều kiện ban hành: số phần tối thiểu, phần bắt buộc (225; áp dụng cả khi tắt duyệt) */
export function TopicReviewCard() {
  const { info, reload } = useTopicReview()
  const [edit, setEdit] = useState<{ on: boolean; ids: string[]; min: number; req: string[] } | null>(null)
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
    // Điều kiện ban hành lưu trước: bật duyệt xong thì chỉ người duyệt đổi được
    const rule = edit.min !== (info.min_parts ?? 1) || edit.req.join() !== (info.required_parts ?? []).join()
    const r = rule ? (await supabase.rpc('topic_publish_rule_save', { p_min: edit.min, p_required: edit.req })).error : null
    const changed = edit.on !== info.enabled || [...edit.ids].sort().join() !== list.filter(p => p.approve).map(p => p.id).sort().join()
    const error = r ?? (changed ? (await supabase.rpc('topic_review_save', { p_enabled: edit.on, p_positions: edit.ids })).error : null)
    setBusy(false)
    if (error) return setErr(error.message)
    setEdit(null); reload()
  }
  return <section className={'panel wf' + (edit ? ' wfediting' : '')}>
    <WfHead title="Học liệu" source="KDI thiết lập" need={edit ? null : info.enabled}
      actions={edit ? <><button type="button" disabled={busy} onClick={() => { setEdit(null); setErr('') }}>Huỷ</button><button type="button" className="primary" disabled={busy} onClick={save}>Lưu</button></>
        : info.can_set && <WfEdit onClick={() => setEdit({ on: info.enabled, ids: sel.map(p => p.id), min: info.min_parts ?? 1, req: info.required_parts ?? [] })} />} />
    {edit ? <div className="wfrev">
      <label><input type="checkbox" checked={edit.on} onChange={e => setEdit({ ...edit, on: e.target.checked })} /> Duyệt trước khi ban hành</label>
      {edit.on && <div className="wfrevp"><span>Chức vụ duyệt</span><MultiSelect value={edit.ids} onChange={ids => { setErr(''); setEdit({ ...edit, ids }) }} options={list.map(p => [p.id, p.name] as [string, string])}
        placeholder="Chọn chức vụ" ariaLabel="Chức vụ duyệt" show={5} /></div>}
      {edit.on && sel.length > 0 && holders}
      <div className="wfrevp"><span>Tối thiểu để ban hành <InfoTip label="">Áp dụng khi ban hành lần đầu, ban hành phiên bản mới và khi gửi duyệt, kể cả khi tắt duyệt. Chủ đề đã ban hành từ trước không bị ảnh hưởng. Đủ điều kiện mà chưa có cả {PART_N} phần thì hệ thống hỏi lại trước khi ban hành.</InfoTip></span>
        <select className="wfmin" aria-label="Số phần tối thiểu" value={edit.min} onChange={e => setEdit({ ...edit, min: Number(e.target.value) })}>{TOPIC_KINDS.map((_, i) => <option key={i} value={i + 1}>{i + 1}/{PART_N} phần</option>)}</select></div>
      <div className="wfrevp"><span>Phần bắt buộc</span><MultiSelect value={edit.req} onChange={v => setEdit({ ...edit, req: TOPIC_KINDS.map(k => k.key as string).filter(k => v.includes(k)) })}
        options={TOPIC_KINDS.map(k => [k.key, k.label] as [string, string])} placeholder="Không bắt buộc phần nào" ariaLabel="Phần bắt buộc" show={6} /></div>
    </div> : <><WfFacts need={info.enabled} who={sel.map(p => p.name).join(', ') || '—'} off="KDI ban hành thẳng"
      whoTip={sel.map(p => `${p.name}: ${p.holders.map(h => h.name).join(', ') || 'chưa có ai'}`).join('\n')} />
      <div className="wfline">Ban hành khi có ít nhất: <b>{info.min_parts ?? 1}/{PART_N} phần</b>{!!info.required_parts?.length && <> · bắt buộc <b>{TOPIC_KINDS.filter(k => info.required_parts!.includes(k.key)).map(k => k.label).join(', ')}</b></>}</div></>}
    {err && <p className="warnline" role="alert">{err}</p>}
  </section>
}
