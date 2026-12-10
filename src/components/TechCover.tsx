import { useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { uploadSlideImage } from '../lib/files'
import { coverSvg } from './Cover'

// Hình nền kiểu công nghệ cho đầu thẻ gói STEM và thẻ loại chương trình (chốt 10/12):
// có ảnh tải lên thì dùng ảnh (phủ lớp tối bên trái cho chữ dễ đọc), không thì màu + hoa văn mạch điện.

/** Giá trị background-image của đầu thẻ */
export function techBg(color: string, url?: string | null): string {
  if (url) return `linear-gradient(100deg, rgba(2,6,23,.5), rgba(2,6,23,.12) 60%, rgba(2,6,23,.05)), url("${url.replace(/"/g, '%22')}")`
  const svg = coverSvg(color, 'mach').replace('opacity=".28"', 'opacity=".4"')
  return `linear-gradient(100deg, rgba(2,6,23,.38), rgba(2,6,23,.05) 55%, rgba(255,255,255,.16)), url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}

/** Biểu tượng chip ở góc phải đầu thẻ (chỉ khi dùng màu, ảnh tải lên thì không vẽ) */
export function TechChip() {
  return <svg className="techchip" width="58" height="58" viewBox="0 0 64 64" fill="none" stroke="#fff" strokeWidth="2" aria-hidden="true">
    <rect x="16" y="16" width="32" height="32" rx="4" /><rect x="24" y="24" width="16" height="16" rx="2" />
    {[22, 32, 42].map(v => <g key={v}><path d={`M${v} 16V6M${v} 48v10M16 ${v}H6M48 ${v}h10`} />
      <circle cx={v} cy="5" r="1.6" /><circle cx={v} cy="59" r="1.6" /><circle cx="5" cy={v} r="1.6" /><circle cx="59" cy={v} r="1.6" /></g>)}
  </svg>
}

const SW = ['#0f3a76', '#1f5bb8', '#2563eb', '#0f766e', '#15803d', '#c2410c', '#b91c1c', '#9333ea']
const MAX_MB = 5

/** Ô "Hình nền" trong form: chọn màu (chấm màu + màu tuỳ chọn) và tải ảnh lên (Đổi ảnh · Xoá ảnh).
 *  color null = màu mặc định (defColor). Ảnh lưu ở kho ảnh công khai (146) dưới đơn vị KDI. */
export function BgPicker({ color, defColor, url, onColor, onUrl, preview, swatches = SW }: {
  color: string | null | undefined; defColor: string; url: string | null | undefined
  onColor: (c: string | null) => void; onUrl: (u: string | null) => void
  /** Khung xem trước (đầu thẻ) đặt bên trái; không truyền thì không có */
  preview?: React.ReactNode
  /** Các chấm màu có sẵn (sau chấm màu mặc định) */
  swatches?: string[]
}) {
  const cur = color || defColor
  const sws = [defColor, ...swatches.filter(c => c.toLowerCase() !== defColor.toLowerCase())]
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const inp = useRef<HTMLInputElement>(null)
  async function pick(f: File | undefined) {
    if (!f) return
    setErr('')
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return setErr('Chỉ nhận ảnh JPG, PNG hoặc WEBP.')
    if (f.size > MAX_MB * 1024 * 1024) return setErr(`Ảnh lớn hơn ${MAX_MB} MB.`)
    setBusy(true)
    try {
      const { data } = await supabase.rpc('platform_org_id')
      onUrl(await uploadSlideImage(data as string, f))
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false); if (inp.current) inp.current.value = '' }
  }
  const name = url ? decodeURIComponent(url.split('/').pop() ?? '').replace(/^[0-9a-f-]{36}/, 'hinh-nen') : ''
  return <div className="bgpick">
    {preview}
    <div className="bgpick-opts">
      <div className="bgpick-row"><small>Màu</small>
        <span className="bgpick-sws" role="radiogroup" aria-label="Màu nền">
          {sws.map((c, i) => <button key={c + i} type="button" role="radio" aria-checked={cur.toLowerCase() === c.toLowerCase()} aria-label={i ? 'Màu ' + c : 'Màu mặc định'}
            title={i ? undefined : 'Màu mặc định'} className={'bgpick-sw' + (cur.toLowerCase() === c.toLowerCase() ? ' on' : '')} style={{ background: c }}
            onClick={() => onColor(i ? c : null)} />)}
          <label className={'bgpick-sw custom' + (!sws.some(c => c.toLowerCase() === cur.toLowerCase()) ? ' on' : '')} title="Màu tuỳ chọn">
            <input type="color" value={cur} onChange={e => onColor(e.target.value)} aria-label="Màu tuỳ chọn" /></label>
        </span></div>
      <div className="bgpick-row"><small>Ảnh</small>
        {url ? <span className="bgpick-file" title={name}><i style={{ backgroundImage: `url("${url}")` }} />{name}</span> : null}
        <button type="button" className="bgpick-up" disabled={busy} onClick={() => inp.current?.click()}>{busy ? 'Đang tải…' : url ? 'Đổi ảnh' : '⤒ Tải ảnh lên'}</button>
        {url ? <button type="button" className="linkbtn bgpick-del" onClick={() => onUrl(null)}>Xoá ảnh</button> : <small className="sub">JPG, PNG · tối đa {MAX_MB} MB</small>}
        <input ref={inp} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={e => pick(e.target.files?.[0])} />
      </div>
      {err && <p className="warnline">{err}</p>}
    </div>
  </div>
}
