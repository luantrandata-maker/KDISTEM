import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { FILE_BUCKET, shrinkImage, uploadLearningFile } from '../lib/files'

// Ảnh sản phẩm của chủ đề (206, chốt 10/12): tối đa 6 ảnh, ảnh đầu là ảnh đại diện.
// Ảnh nằm ở kho riêng tư learning-files, mở bằng liên kết có hạn; quyền xem như nội dung chủ đề.
// KDI thêm / xoá / kéo đổi thứ tự ngay trong form chủ đề, lưu ngay (không cần ban hành lại).

export const MAX_PRODUCT_IMAGES = 6
const MAX_MB = 5

/** Liên kết xem ảnh (1 giờ) theo đường dẫn */
function useSigned(paths: string[]) {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const key = paths.join('|')
  useEffect(() => {
    const need = paths.filter(p => !urls[p])
    if (!need.length) return
    let live = true
    supabase.storage.from(FILE_BUCKET).createSignedUrls(need, 3600).then(({ data }) => {
      if (!live || !data) return
      setUrls(u => { const n = { ...u }; data.forEach(d => { if (d.path && d.signedUrl) n[d.path] = d.signedUrl }); return n })
    })
    return () => { live = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return urls
}

/** Xem ảnh lớn: ← → chuyển ảnh, Esc đóng */
function Lightbox({ urls, at, onClose }: { urls: string[]; at: number; onClose: () => void }) {
  const [i, setI] = useState(at)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose() }
      if (e.key === 'ArrowRight') setI(x => (x + 1) % urls.length)
      if (e.key === 'ArrowLeft') setI(x => (x - 1 + urls.length) % urls.length)
    }
    window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true)
  }, [urls.length, onClose])
  return <div className="pimg-lb" role="dialog" aria-label="Ảnh sản phẩm" onClick={onClose}>
    <img src={urls[i]} alt={`Ảnh sản phẩm ${i + 1}`} onClick={e => e.stopPropagation()} />
    {urls.length > 1 && <>
      <button type="button" className="pimg-nav prev" aria-label="Ảnh trước" onClick={e => { e.stopPropagation(); setI((i - 1 + urls.length) % urls.length) }}>‹</button>
      <button type="button" className="pimg-nav next" aria-label="Ảnh sau" onClick={e => { e.stopPropagation(); setI((i + 1) % urls.length) }}>›</button>
      <span className="pimg-count">{i + 1}/{urls.length}</span></>}
    <button type="button" className="pimg-x" aria-label="Đóng" onClick={onClose}>✕</button>
  </div>
}

/** Phần xem: các ảnh nhỏ, bấm xem lớn */
export function ProductGallery({ paths }: { paths?: string[] | null }) {
  const list = paths ?? []
  const urls = useSigned(list)
  const [open, setOpen] = useState<number | null>(null)
  if (!list.length) return null
  const ready = list.map(p => urls[p]).filter(Boolean)
  return <>
    <span className="pimg-gal">{list.map((p, k) => <button key={p} type="button" className="pimg-th" aria-label={`Xem ảnh sản phẩm ${k + 1}`}
      style={urls[p] ? { backgroundImage: `url("${urls[p]}")` } : undefined} onClick={() => urls[p] && setOpen(ready.indexOf(urls[p]))} />)}</span>
    {open != null && <Lightbox urls={ready} at={open} onClose={() => setOpen(null)} />}
  </>
}

/** Phần sửa trong form chủ đề: thêm (bấm hoặc kéo thả), xoá, kéo đổi thứ tự; lưu ngay vào chủ đề */
export function ProductImagesEdit({ topicId, paths, onChange }: { topicId: string; paths?: string[] | null; onChange: (p: string[]) => void }) {
  const list = paths ?? []
  const urls = useSigned(list)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [drag, setDrag] = useState<number | null>(null)
  const [over, setOver] = useState(false)
  const inp = useRef<HTMLInputElement>(null)
  async function save(next: string[]) {
    const { error } = await supabase.from('program_topics').update({ product_images: next }).eq('id', topicId)
    if (error) { setErr(/product_images/.test(error.message) ? 'Hãy chạy migration 206 trên Supabase để lưu ảnh sản phẩm.' : error.message); return false }
    onChange(next); return true
  }
  async function add(files: File[]) {
    setErr('')
    const room = MAX_PRODUCT_IMAGES - list.length
    if (room <= 0) return setErr(`Tối đa ${MAX_PRODUCT_IMAGES} ảnh.`)
    const ok = files.filter(f => /^image\/(png|jpeg|webp)$/.test(f.type))
    if (ok.length < files.length) setErr('Chỉ nhận ảnh JPG, PNG hoặc WEBP.')
    if (!ok.length) return
    setBusy(true)
    try {
      const { data: org } = await supabase.rpc('platform_org_id')
      const added: string[] = []
      for (const f of ok.slice(0, room)) {
        const blob = await shrinkImage(f)
        if (blob.size > MAX_MB * 1024 * 1024) { setErr(`Ảnh ${f.name} lớn hơn ${MAX_MB} MB.`); continue }
        const file = new File([blob], f.name.replace(/\.\w+$/, '') + (blob.type === 'image/png' ? '.png' : blob.type === 'image/webp' ? '.webp' : '.jpg'), { type: blob.type || f.type })
        added.push((await uploadLearningFile(org as string, 'topic-products', file)).path)
      }
      if (ok.length > room) setErr(`Tối đa ${MAX_PRODUCT_IMAGES} ảnh: đã thêm ${room} ảnh đầu.`)
      if (added.length) await save([...list, ...added])
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false); if (inp.current) inp.current.value = '' }
  }
  async function remove(k: number) {
    const p = list[k]
    if (await save(list.filter((_, i) => i !== k))) supabase.storage.from(FILE_BUCKET).remove([p]).then(() => undefined)
  }
  const move = (from: number, to: number) => { const n = [...list]; const [x] = n.splice(from, 1); n.splice(to, 0, x); return n }
  return <div className="pimg-edit">
    <div className="pimg-grid">
      {list.map((p, k) => <div key={p} className={'pimg-cell' + (k === 0 ? ' main' : '') + (drag === k ? ' drag' : '')} draggable
        style={urls[p] ? { backgroundImage: `url("${urls[p]}")` } : undefined} title="Kéo để đổi thứ tự"
        onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; setDrag(k) }}
        onDragOver={e => { if (drag !== null) e.preventDefault() }}
        onDrop={e => { e.preventDefault(); if (drag !== null && drag !== k) save(move(drag, k)); setDrag(null) }}
        onDragEnd={() => setDrag(null)}>
        {k === 0 && <span className="pimg-main">Đại diện</span>}
        <button type="button" className="pimg-del" aria-label={`Xoá ảnh ${k + 1}`} onClick={() => remove(k)}>✕</button>
      </div>)}
      {list.length < MAX_PRODUCT_IMAGES && <button type="button" className={'pimg-add' + (over ? ' over' : '')} disabled={busy} onClick={() => inp.current?.click()}
        onDragOver={e => { if (drag === null && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }}
        onDragLeave={() => setOver(false)}
        onDrop={e => { if (drag !== null) return; e.preventDefault(); setOver(false); add(Array.from(e.dataTransfer.files)) }}>
        {busy ? 'Đang tải…' : <><b>+</b><span>Thêm ảnh</span><small>hoặc kéo thả vào đây</small></>}</button>}
      <input ref={inp} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={e => add(Array.from(e.target.files ?? []))} />
    </div>
    {err && <p className="warnline">{err}</p>}
  </div>
}
