// Bộ đọc PDF trong app (pdf.js, bản legacy để chạy cả trình duyệt cũ / điện thoại). Tải lười qua FileViewer.
// Các trang xếp dọc, chỉ vẽ trang đang ở gần khung nhìn; báo trang đang xem và trang xa nhất đã xem.
import { useEffect, useRef, useState } from 'react'
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl

export type PdfState = { page: number; pages: number; far: number }

export default function PdfView({ url, zoom, jump, onState, onError }: { url: string; zoom: number; jump: { n: number } | null
  onState: (s: PdfState) => void; onError: (m: string) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [sizes, setSizes] = useState<{ w: number; h: number }[]>([])
  const [width, setWidth] = useState(0)
  const drawn = useRef(new Map<number, number>())
  const st = useRef<PdfState>({ page: 1, pages: 0, far: 1 })
  useEffect(() => {
    let off = false
    const task = getDocument({ url })
    task.promise.then(async d => {
      if (off) return
      const s: { w: number; h: number }[] = []
      for (let i = 1; i <= d.numPages; i++) { const v = (await d.getPage(i)).getViewport({ scale: 1 }); s.push({ w: v.width, h: v.height }) }
      if (off) return
      setSizes(s); setDoc(d); st.current = { page: 1, pages: d.numPages, far: 1 }; onState({ ...st.current })
    }).catch(() => { if (!off) onError('Không mở được tệp PDF.') })
    return () => { off = true; task.destroy() }
  }, [url])
  // Bề rộng khung: trang vừa khít chiều ngang (tối đa 900px) × zoom
  useEffect(() => {
    const el = box.current; if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth)); ro.observe(el); setWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  const pw = Math.max(200, Math.min(900, width - 24)) * zoom
  // Vẽ trang khi gần khung nhìn; theo dõi cuộn để biết trang đang xem / xa nhất (cuộn hết = trang cuối)
  useEffect(() => {
    const el = box.current; if (!doc || !el) return
    drawn.current.clear()
    const io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) draw(Number((e.target as HTMLElement).dataset.page), e.target.querySelector('canvas')!) },
      { root: el, rootMargin: '600px 0px' })
    el.querySelectorAll('[data-page]').forEach(p => io.observe(p))
    let raf = 0
    const track = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => {
      const mid = el.scrollTop + el.clientHeight / 2
      const pages = Array.from(el.querySelectorAll<HTMLElement>('[data-page]'))
      const cur = pages.find(p => p.offsetTop <= mid && p.offsetTop + p.offsetHeight >= mid) ?? pages[pages.length - 1]
      const bottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 4
      const now = bottom ? st.current.pages : Number(cur?.dataset.page ?? 1)
      if (now !== st.current.page || now > st.current.far) { st.current = { ...st.current, page: now, far: Math.max(st.current.far, now) }; onState({ ...st.current }) }
    }) }
    el.addEventListener('scroll', track, { passive: true }); track()
    return () => { io.disconnect(); el.removeEventListener('scroll', track); cancelAnimationFrame(raf) }
  }, [doc, pw])
  async function draw(n: number, c: HTMLCanvasElement) {
    if (!doc || drawn.current.get(n) === pw) return
    drawn.current.set(n, pw)
    const page = await doc.getPage(n), base = page.getViewport({ scale: 1 })
    const dpr = Math.min(2, window.devicePixelRatio || 1), v = page.getViewport({ scale: (pw / base.width) * dpr })
    c.width = v.width; c.height = v.height
    await page.render({ canvas: c, viewport: v }).promise.catch(() => drawn.current.delete(n))
  }
  // Nhảy tới trang (nút ‹ ›)
  useEffect(() => {
    if (!jump || !box.current) return
    const p = box.current.querySelector<HTMLElement>(`[data-page="${jump.n}"]`); if (p) box.current.scrollTo({ top: p.offsetTop - 8, behavior: 'smooth' })
  }, [jump])
  return <div className="fv-pages" ref={box}>
    {!doc && <p className="fv-msg">Đang mở tệp…</p>}
    {doc && sizes.map((s, i) => <div key={i} className="fv-page" data-page={i + 1} style={{ width: pw, height: (pw * s.h) / s.w }}><canvas /></div>)}
  </div>
}
