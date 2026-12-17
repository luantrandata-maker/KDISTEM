// Khung xem tệp ngay trong app (chốt 15/12): PDF (pdf.js), ảnh, video tải lên; Word / PowerPoint / Excel chưa xem được trong app
// (đợt sau: đổi sang PDF ở máy chủ). Thanh công cụ: tên tệp · trang ‹ › · − % + · ⤢ toàn màn hình · Tải về (tắt được theo bài, allowDownload).
// Dùng chung cho mọi nơi mở tệp trong kho learning-files (bài học e-learning, sau này Kho học liệu, minh chứng).
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { fileUrl } from '../lib/files'
import { Icon } from './Icon'
import type { PdfState } from './PdfView'

const PdfView = lazy(() => import('./PdfView'))

export type FileKind = 'pdf' | 'image' | 'video' | 'office' | 'other'
export function fileKind(name: string): FileKind {
  const ext = name.toLowerCase().split('?')[0].split('.').pop() ?? ''
  if (ext === 'pdf') return 'pdf'
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return 'image'
  if (['mp4', 'webm', 'mov', 'm4v'].includes(ext)) return 'video'
  if (['doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'odt', 'odp', 'ods'].includes(ext)) return 'office'
  return 'other'
}

export function FileViewer({ path, src, name, allowDownload, onDone, onPdf }: {
  path: string
  /** Liên kết đã ký sẵn của tệp ở kho khác (vd. bài nộp, 231); không có thì mở từ learning-files */
  src?: string; name: string; allowDownload: boolean
  /** Đã xem hết: PDF tới trang cuối, ảnh khi mở, video xem tới cuối */
  onDone?: () => void
  onPdf?: (s: PdfState) => void
}) {
  const kind = fileKind(name)
  const [url, setUrl] = useState<string | null>(null), [err, setErr] = useState('')
  const [zoom, setZoom] = useState(1), [pdf, setPdf] = useState<PdfState | null>(null), [jump, setJump] = useState<{ n: number } | null>(null)
  const wrap = useRef<HTMLDivElement>(null), sent = useRef(false)
  const done = () => { if (!sent.current) { sent.current = true; onDone?.() } }
  useEffect(() => {
    setUrl(null); setErr(''); setPdf(null); sent.current = false
    if (kind === 'office' || kind === 'other') return
    if (src) { setUrl(src); return }
    fileUrl(path).then(u => (u ? setUrl(u) : setErr('Không mở được tệp (không có quyền hoặc tệp đã bị xoá).')))
  }, [path])
  useEffect(() => { if (kind === 'image' && url) done() }, [url])
  async function download() {
    const w = window.open('', '_blank'), u = await fileUrl(path)
    if (u && w) w.location.href = u + (u.includes('?') ? '&' : '?') + 'download=' + encodeURIComponent(name)
    else { w?.close(); setErr('Không tải được tệp.') }
  }
  const full = () => { const el = wrap.current; if (!el) return; if (document.fullscreenElement) document.exitFullscreen(); else el.requestFullscreen?.() }
  const go = (n: number) => pdf && setJump({ n: Math.min(pdf.pages, Math.max(1, n)) })
  const block = allowDownload ? undefined : (e: React.SyntheticEvent) => e.preventDefault()
  const dl = allowDownload && <button type="button" onClick={download}><Icon n="download" size={15} /> Tải về</button>

  if (kind === 'office' || kind === 'other') return <div className="fv fv-none">
    <Icon n="file" size={28} /><div><b>{name}</b>
      <small>{kind === 'office' ? 'Tệp Word / PowerPoint / Excel chưa xem được ngay trong app.' : 'Loại tệp này không xem được trong app.'}{allowDownload ? ' Tải về để mở.' : ' Thầy cô chưa cho tải về, nhờ thầy cô gửi bản PDF.'}</small></div>
    {dl}</div>

  return <div className="fv" ref={wrap} onContextMenu={block}>
    <div className="fv-bar">
      <span className="fv-name" title={name}><Icon n={kind === 'pdf' ? 'fileText' : kind === 'image' ? 'image' : 'film'} size={15} /> {name}</span>
      {kind === 'pdf' && pdf && <span className="fv-nav">
        <button type="button" className="iconbtn" aria-label="Trang trước" disabled={pdf.page <= 1} onClick={() => go(pdf.page - 1)}><Icon n="chevLeft" size={15} /></button>
        <span>Trang <b>{pdf.page}</b> / {pdf.pages}</span>
        <button type="button" className="iconbtn" aria-label="Trang sau" disabled={pdf.page >= pdf.pages} onClick={() => go(pdf.page + 1)}><Icon n="chevRight" size={15} /></button></span>}
      {kind === 'pdf' && <span className="fv-nav">
        <button type="button" className="iconbtn" aria-label="Thu nhỏ" disabled={zoom <= 0.5} onClick={() => setZoom(z => Math.max(0.5, +(z - 0.25).toFixed(2)))}>−</button>
        <span>{Math.round(zoom * 100)}%</span>
        <button type="button" className="iconbtn" aria-label="Phóng to" disabled={zoom >= 3} onClick={() => setZoom(z => Math.min(3, +(z + 0.25).toFixed(2)))}>+</button></span>}
      <button type="button" className="iconbtn" title="Toàn màn hình" aria-label="Toàn màn hình" onClick={full}><Icon n="expand" size={15} /></button>
      {dl}
    </div>
    {kind === 'pdf' && pdf && <div className="fv-prog"><i style={{ width: Math.round((pdf.far / pdf.pages) * 100) + '%' }} /></div>}
    {err ? <p className="fv-msg msg">{err}</p> : !url ? <p className="fv-msg">Đang mở tệp…</p>
      : kind === 'pdf' ? <Suspense fallback={<p className="fv-msg">Đang mở tệp…</p>}>
          <PdfView url={url} zoom={zoom} jump={jump} onError={setErr} onState={s => { setPdf(s); onPdf?.(s); if (s.pages && s.far >= s.pages) done() }} /></Suspense>
      : kind === 'image' ? <div className="fv-img"><img src={url} alt={name} draggable={allowDownload} /></div>
      : <div className="fv-img"><video src={url} controls controlsList={allowDownload ? undefined : 'nodownload'} onEnded={done} /></div>}
  </div>
}
