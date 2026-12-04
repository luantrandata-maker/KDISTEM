// Chuyển trạng thái một lần bấm (chốt 04/12): nhãn trạng thái hiện tại + nút bước tiếp theo, đặt trước nút ✎.
// Nút đưa lên trạng thái tốt hơn (Ban hành, Dùng lại, Kích hoạt) màu xanh; nút ngừng / ẩn viền thường chữ đỏ và hỏi xác nhận.
import { useState } from 'react'

export type StatusStep = { label: string; tone?: 'stop'; confirm?: string; run: () => Promise<string | void> }

export function StatusSwitch({ now, tone, steps, onError }: { now?: string; tone?: string; steps: StatusStep[]; onError?: (m: string) => void }) {
  const [busy, setBusy] = useState(false)
  async function go(s: StatusStep) {
    if (busy || (s.confirm && !confirm(s.confirm))) return
    setBusy(true)
    const err = await s.run().catch(e => String(e?.message ?? e))
    setBusy(false)
    if (err) { if (onError) onError(err); else alert(err) }
  }
  return <span className="stswitch">
    {now && <span className={'tstatus ' + (tone ?? '')}>{now}</span>}
    {steps.map(s => <button key={s.label} type="button" disabled={busy} className={s.tone === 'stop' ? 'abtn stswstop' : 'primary'} onClick={() => go(s)}>{s.label}</button>)}
  </span>
}

/** Hai trạng thái Đang dùng ↔ Ngừng dùng (hoặc nhãn khác): trả về props cho StatusSwitch */
export function onOffSteps(on: boolean, what: string, set: (v: boolean) => Promise<string | void>,
  l: { on: string; off: string; stop: string; back: string } = { on: 'Đang dùng', off: 'Ngừng dùng', stop: 'Ngừng dùng', back: 'Dùng lại' }) {
  return { now: on ? l.on : l.off, tone: on ? 'ok' : 'off',
    steps: [on ? { label: l.stop, tone: 'stop' as const, confirm: `${l.stop} ${what}?`, run: () => set(false) } : { label: l.back, run: () => set(true) }] }
}
