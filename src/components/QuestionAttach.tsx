// Đính kèm của câu hỏi (264, chốt 24/12): tệp (ảnh, PDF, video, tệp khác ≤ 20 MB) hoặc link (YouTube, H5P, Wordwall…), tối đa 3.
// AttachEdit: phần "Đính kèm của câu hỏi" trong form soạn câu. AttachView: hiện giữa câu hỏi và các đáp án (làm bài, làm thử, xem lại).
// useQAttach: đọc đính kèm của các câu trong đề (question_attachments) vì các hàm tạo đề chỉ trả nội dung câu và phương án.
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { FileViewer } from './FileViewer'

export type QAtt = { type: 'file'; path: string; name: string; size: number; mime: string } | { type: 'link'; url: string; title?: string }
export const Q_BUCKET = 'question-files'
const MAX = 3, MAX_MB = 20
const fsize = (b: number) => b >= 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`
const isImg = (m: string) => m.startsWith('image/')
const kindOf = (a: QAtt) => a.type === 'link' ? (ytId(a.url) ? 'VIDEO' : /h5p/i.test(a.url) ? 'H5P' : 'LINK')
  : isImg(a.mime) ? 'ẢNH' : a.mime === 'application/pdf' ? 'PDF' : a.mime.startsWith('video/') ? 'VIDEO' : 'TỆP'
function ytId(url: string) { const m = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([\w-]{6,})/); return m?.[1] ?? null }
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return u } }

/** Liên kết đã ký của tệp (5 phút), nhớ theo đường dẫn trong phiên */
const signed = new Map<string, Promise<string | null>>()
function signedUrl(path: string) {
  if (!signed.has(path)) signed.set(path, supabase.storage.from(Q_BUCKET).createSignedUrl(path, 3600).then(({ data }) => data?.signedUrl ?? null))
  return signed.get(path)!
}
function useSigned(path: string | null) {
  const [u, setU] = useState<string | null>(null)
  useEffect(() => { let on = true; if (path) signedUrl(path).then(x => on && setU(x)); return () => { on = false } }, [path])
  return u
}

/** Đính kèm của các câu (theo id); câu không có đính kèm thì không có trong Map */
export function useQAttach(ids: string[]) {
  const [m, setM] = useState<Map<string, QAtt[]>>(new Map())
  const key = [...new Set(ids)].sort().join(',')
  useEffect(() => {
    if (!key) return setM(new Map())
    supabase.rpc('question_attachments', { p_ids: key.split(',') }).then(({ data }) =>
      setM(new Map(((data as { id: string; attachments: QAtt[] }[]) ?? []).map(r => [r.id, r.attachments]))))
  }, [key])
  return m
}

/** Nhãn gọn "1 ảnh · 1 video · 1 link" cho bảng (Câu hỏi khó, Nội dung cần ôn) */
export function attachLabel(list: QAtt[] | undefined) {
  if (!list?.length) return ''
  const n = (k: string) => list.filter(a => kindOf(a) === k).length
  return [['ẢNH', 'ảnh'], ['VIDEO', 'video'], ['PDF', 'PDF'], ['H5P', 'H5P'], ['LINK', 'link'], ['TỆP', 'tệp']]
    .filter(([k]) => n(k)).map(([k, l]) => `${n(k)} ${l}`).join(' · ')
}

function ImgAtt({ a }: { a: Extract<QAtt, { type: 'file' }> }) {
  const u = useSigned(a.path)
  return u ? <a href={u} target="_blank" rel="noreferrer" title="Bấm để xem lớn"><img className="qatt-img" src={u} alt={a.name} /></a>
    : <div className="qatt-img qatt-wait">Đang tải ảnh…</div>
}
function FileAtt({ a }: { a: Extract<QAtt, { type: 'file' }> }) {
  const [open, setOpen] = useState(false)
  const u = useSigned(a.path)
  const view = a.mime === 'application/pdf' || a.mime.startsWith('video/')
  return <div className="qatt-box">
    <div className="qatt-chip"><span className={'qatt-tag ' + kindOf(a).toLowerCase()}>{kindOf(a)}</span><span className="qatt-name">{a.name}</span>
      {view && <button type="button" className="linkbtn" onClick={() => setOpen(!open)}>{open ? 'Thu gọn' : 'Xem'}</button>}
      {u && <a href={u} target="_blank" rel="noreferrer" download={a.name}>{view ? 'Mở ↗' : 'Tải về'}</a>}</div>
    {open && u && <div className="qatt-frame"><FileViewer path={a.path} src={u} name={a.name} allowDownload={false} /></div>}
  </div>
}
function LinkAtt({ a }: { a: Extract<QAtt, { type: 'link' }> }) {
  const [open, setOpen] = useState(false)
  const yt = ytId(a.url)
  return <div className="qatt-box">
    <div className="qatt-chip"><span className={'qatt-tag ' + kindOf(a).toLowerCase()}>{kindOf(a)}</span><span className="qatt-name">{a.title || host(a.url)}</span>
      <button type="button" className="linkbtn" onClick={() => setOpen(!open)}>{open ? 'Thu gọn' : 'Xem'}</button>
      <a href={a.url} target="_blank" rel="noreferrer">Mở ↗</a></div>
    {open && <div className="qatt-frame"><iframe src={yt ? `https://www.youtube.com/embed/${yt}` : a.url} title={a.title || 'Nội dung đính kèm'}
      allow="autoplay; fullscreen; encrypted-media" allowFullScreen sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation" /></div>}
  </div>
}

/** Đính kèm hiện giữa câu hỏi và đáp án; không có gì thì không hiện */
export function AttachView({ list }: { list?: QAtt[] | null }) {
  if (!list?.length) return null
  const imgs = list.filter((a): a is Extract<QAtt, { type: 'file' }> => a.type === 'file' && isImg(a.mime))
  const rest = list.filter(a => !(a.type === 'file' && isImg(a.mime)))
  return <div className="qatt">
    {imgs.map(a => <ImgAtt key={a.path} a={a} />)}
    {rest.length > 0 && <div className="qatt-row">{rest.map((a, i) => a.type === 'file' ? <FileAtt key={a.path} a={a} /> : <LinkAtt key={a.url + i} a={a} />)}</div>}
  </div>
}

/** Phần "Đính kèm của câu hỏi" trong form soạn câu; tệp tải lên ngay khi chọn (đơn vị soạn = org) */
export function AttachEdit({ value, org, onChange }: { value: QAtt[]; org: string | null | undefined; onChange: (v: QAtt[]) => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [link, setLink] = useState<{ url: string; title: string } | null>(null)
  const pick = useRef<HTMLInputElement>(null)
  const list = value ?? []
  async function add(files: FileList | null) {
    if (!files?.length) return
    if (!org) return setErr('Chọn đơn vị soạn trước khi tải tệp.')
    const out = [...list]; setErr(''); setBusy(true)
    for (const f of Array.from(files)) {
      if (out.length >= MAX) { setErr(`Tối đa ${MAX} đính kèm.`); break }
      if (f.size > MAX_MB * 1048576) { setErr(`"${f.name}" lớn hơn ${MAX_MB} MB.`); continue }
      const path = `${org}/${crypto.randomUUID()}-${f.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '-').slice(-80)}`
      const { error } = await supabase.storage.from(Q_BUCKET).upload(path, f, { contentType: f.type || 'application/octet-stream' })
      if (error) { setErr(/bucket|not found/i.test(error.message) ? 'Hãy chạy migration 264 trên Supabase.' : `Không tải được "${f.name}": ${error.message}`); continue }
      out.push({ type: 'file', path, name: f.name, size: f.size, mime: f.type || 'application/octet-stream' })
    }
    setBusy(false); onChange(out)
  }
  function addLink() {
    if (!link) return
    const url = link.url.trim()
    if (!/^https:\/\/\S+$/i.test(url)) return setErr('Link phải bắt đầu bằng https://')
    setErr(''); onChange([...list, { type: 'link', url, title: link.title.trim() || undefined }]); setLink(null)
  }
  const move = (i: number, d: number) => { const x = [...list]; const j = i + d; if (j < 0 || j >= x.length) return; [x[i], x[j]] = [x[j], x[i]]; onChange(x) }
  const full = list.length >= MAX
  return <div className="field wide"><span>Đính kèm của câu hỏi (không bắt buộc)</span>
    <input ref={pick} type="file" hidden multiple aria-label="Chọn tệp đính kèm" onChange={e => { add(e.target.files); e.target.value = '' }} />
    <div className="qatt-edit">
      {list.map((a, i) => <div key={a.type === 'file' ? a.path : a.url + i} className="qatt-chip">
        <span className={'qatt-tag ' + kindOf(a).toLowerCase()}>{kindOf(a)}</span>
        <span className="qatt-name" title={a.type === 'file' ? a.name : a.url}>{a.type === 'file' ? a.name : a.title || a.url}</span>
        <small className="sub">{a.type === 'file' ? fsize(a.size) : host(a.url)}</small>
        <span className="qatt-acts">
          <button type="button" aria-label="Đưa lên" disabled={!i} onClick={() => move(i, -1)}>↑</button>
          <button type="button" aria-label="Đưa xuống" disabled={i === list.length - 1} onClick={() => move(i, 1)}>↓</button>
          <button type="button" aria-label="Bỏ đính kèm" onClick={() => onChange(list.filter((_, k) => k !== i))}>✕</button></span>
      </div>)}
      {link && <div className="qatt-linkrow">
        <input type="url" autoFocus placeholder="https://… (YouTube, H5P, Wordwall, PhET…)" value={link.url} onChange={e => setLink({ ...link, url: e.target.value })}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addLink() } }} aria-label="Link đính kèm" />
        <input placeholder="Tên hiển thị (tuỳ chọn)" maxLength={120} value={link.title} onChange={e => setLink({ ...link, title: e.target.value })} aria-label="Tên link" />
        <button type="button" className="primary" onClick={addLink}>Thêm</button><button type="button" onClick={() => setLink(null)}>Huỷ</button></div>}
      {!link && <div className="qatt-btns">
        <button type="button" disabled={full || busy} onClick={() => pick.current?.click()}>{busy ? 'Đang tải…' : '+ Tải tệp'}</button>
        <button type="button" disabled={full} onClick={() => setLink({ url: '', title: '' })}>+ Dán link</button>
        <small className="sub">{full ? `Đã đủ ${MAX} đính kèm` : `Ảnh, PDF, video, tệp khác (≤ ${MAX_MB} MB) hoặc link YouTube, H5P… · tối đa ${MAX}`}</small></div>}
    </div>
    {err && <p className="warnline" role="alert">{err}</p>}
  </div>
}
