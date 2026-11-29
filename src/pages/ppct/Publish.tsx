import { useState } from 'react'
import { FormActions } from '../../components/Drawer'
import { APPLY, publishPlans, type ApplyMode, type Plan } from './lib'

// Phát hành bản chuẩn (quy trình v260 bước 3 và nhánh phiên bản mới). Bản v1: trường đã gán gói nhận ngay.
// Phiên bản mới (v2, v3…): trường không tự lên; KDI chọn 1 trong 4 cách áp dụng, cho tất cả hoặc một số trường đang dùng bản cũ.

export type UsingSchool = { org_id: string; name: string; version: number }

export function PublishForm({ plans, schools, onCancel, onDone }: {
  plans: Plan[]; schools?: UsingSchool[]; onCancel: () => void; onDone: (msg: string) => void
}) {
  const [mode, setMode] = useState<ApplyMode>('confirm')
  const [all, setAll] = useState(true)
  const [pick, setPick] = useState<Set<string>>(new Set())
  const [deadline, setDeadline] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const newer = plans.some(p => p.version > 1) || (schools?.length ?? 0) > 0

  async function go() {
    if (newer && !all && !pick.size) return setErr('Chọn ít nhất một trường, hoặc chọn "Tất cả trường đang dùng".')
    setBusy(true); setErr('')
    const r = await publishPlans(plans.map(p => p.id), newer ? mode : 'now', newer && !all ? [...pick] : null, mode === 'confirm' && deadline ? deadline : null)
    setBusy(false)
    if (r.error) return setErr(r.error)
    const how = APPLY.find(a => a[0] === mode)?.[1]
    onDone(`Đã phát hành ${r.n} bản.` + (newer ? ` Trường đang dùng bản cũ: ${how?.toLowerCase()}.` : ' Trường đã gán gói nhận bản này ngay.'))
  }

  return <div className="pp-form">
    <FormActions>
      <button type="button" className="primary" disabled={busy} onClick={go}>Phát hành</button>
      <button type="button" onClick={onCancel}>Huỷ</button>
    </FormActions>
    {err && <p className="msg err">{err}</p>}
    <div className="pp-sum">{plans.length === 1 ? <><b>{plans[0].name}</b> · v{plans[0].version}</> : <><b>{plans.length}</b> bản: {plans.map(p => `${p.name} v${p.version}`).join(', ')}</>}</div>
    {!newer && <p>Bản phát hành sẽ khoá lại, muốn sửa thì tạo phiên bản mới. Các trường đã gán gói sẽ nhận bản này ngay.</p>}
    {newer && <>
      <h4 className="pp-h">Áp dụng cho trường đang dùng bản cũ</h4>
      <p className="sub">Trường không tự lên phiên bản mới. Khi lên, trường giữ tuần nghỉ, tiết đã dạy và chủ đề đã chọn.</p>
      <div className="pp-radios">
        {APPLY.map(([k, l, d]) => <label key={k} className={'pp-radio' + (mode === k ? ' on' : '')}>
          <input type="radio" name="apply" checked={mode === k} onChange={() => setMode(k)} />
          <span><b>{l}</b><span className="sub">{d}</span></span>
        </label>)}
      </div>
      {mode === 'confirm' && <label className="field">Hạn xác nhận (không bắt buộc)
        <input type="date" value={deadline} onChange={e => setDeadline(e.target.value)} /></label>}
      {mode !== 'next_year' && schools && <>
        <h4 className="pp-h">Trường áp dụng</h4>
        <label className="pp-chk"><input type="radio" name="scope" checked={all} onChange={() => setAll(true)} /> Tất cả trường đang dùng ({schools.length})</label>
        <label className="pp-chk"><input type="radio" name="scope" checked={!all} onChange={() => setAll(false)} /> Chọn trường</label>
        {!all && <div className="pp-schools">
          {schools.map(s => <label key={s.org_id} className="pp-chk"><input type="checkbox" checked={pick.has(s.org_id)}
            onChange={() => setPick(x => { const n = new Set(x); n.has(s.org_id) ? n.delete(s.org_id) : n.add(s.org_id); return n })} />
            {s.name} <span className="sub">đang dùng v{s.version}</span></label>)}
          {!schools.length && <p className="sub">Chưa có trường nào dùng bản cũ.</p>}
        </div>}
      </>}
      {mode !== 'next_year' && !schools && <p className="sub">Áp dụng cho tất cả trường đang dùng bản cũ của các bản này.</p>}
    </>}
  </div>
}
