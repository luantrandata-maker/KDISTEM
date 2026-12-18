// Soạn một slide tự do kiểu Google Slides (chốt 18/12): thanh công cụ (hoàn tác, chèn hộp chữ / ảnh / hình / đường, định dạng chữ),
// khung slide kéo thả tự do (FreeCanvas) và cột phải thuộc tính (vị trí, cỡ, lớp, màu…; không chọn gì thì là nền slide).
// Phím tắt: Ctrl+Z / Ctrl+Y hoàn tác / làm lại, Ctrl+C / X / V, Ctrl+D nhân bản, Delete xoá, mũi tên dịch (Shift: dịch xa), Esc bỏ chọn.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Icon } from '../../components/Icon'
import { THEMES, SlideFrame, type Slide } from '../teacher/Lessons'
import { FreeCanvas, newEl, toFree, freeText, uidE, FONTS, FONT_SIZES, SHAPES, type SEl, type ShapeKind, type FontKey } from '../../lib/slideCanvas'

const KIND_NAME: Record<SEl['t'], string> = { text: 'Hộp chữ', image: 'Ảnh', shape: 'Hình', line: 'Đường' }
const r1 = (n: number) => Math.round(n * 10) / 10
const typing = (t: EventTarget | null) => { const el = t as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable) }
/** Bảng tạm dùng chung giữa các slide (chép ở slide này, dán sang slide khác) */
let clip: SEl[] = []

export function FreeStage({ slide, setSlide, begin, undo, redo, canUndo, canRedo, upload, busy, n, total, toolsEnd, aside }: {
  slide: Slide
  /** Thay cả slide đang soạn */
  setSlide: (s: Slide) => void
  /** Ghi một bước Hoàn tác trước khi đổi (key: gộp các lần đổi liên tiếp cùng một ô, vd kéo màu) */
  begin: (key?: string) => void
  undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean
  upload?: (f: File) => Promise<string | null>; busy?: boolean
  n: number; total: number
  /** Nút cuối thanh công cụ (Trình chiếu) */
  toolsEnd?: ReactNode
  /** Phần cuối cột phải khi không chọn thành phần nào (thao tác slide, cả bài) */
  aside: (head: ReactNode) => ReactNode
}) {
  // Slide mẫu cũ hiện ở dạng tự do; chỉ ghi lại khi bắt đầu sửa (useMemo giữ mã thành phần ổn định)
  const fs = useMemo(() => toFree(slide), [slide])
  const els = fs.els ?? []
  const [sel, setSel] = useState<string[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [shapeMenu, setShapeMenu] = useState(false)
  const imgIn = useRef<HTMLInputElement>(null)
  const imgFor = useRef<string | null>(null)
  const put = (next: SEl[], p: Partial<Slide> = {}) => setSlide({ ...fs, ...p, ...freeText(next), els: next })
  const picked = els.filter(e => sel.includes(e.id))
  const one = picked.length === 1 ? picked[0] : undefined
  const upd = (p: Partial<SEl>, key?: string) => { begin(key); put(els.map(e => sel.includes(e.id) ? { ...e, ...p } : e)) }
  const add = (e: SEl) => { begin(); put([...els, e]); setSel([e.id]); if (e.t === 'text') setEditing(e.id) }
  const remove = () => { if (!sel.length) return; begin(); put(els.filter(e => !sel.includes(e.id))); setSel([]); setEditing(null) }
  const paste = (src: SEl[]) => { if (!src.length) return; begin()
    const cp = src.map(e => ({ ...e, id: uidE(), x: r1(Math.min(95, e.x + 2)), y: r1(Math.min(95, e.y + 2)) })); put([...els, ...cp]); setSel(cp.map(e => e.id)) }
  const layer = (d: 'top' | 'up' | 'down' | 'bottom') => { if (!sel.length) return; begin()
    const mine = els.filter(e => sel.includes(e.id)), rest = els.filter(e => !sel.includes(e.id))
    if (d === 'top') return put([...rest, ...mine])
    if (d === 'bottom') return put([...mine, ...rest])
    const a = [...els], idx = a.map((e, i) => sel.includes(e.id) ? i : -1).filter(i => i >= 0)
    for (const i of d === 'up' ? idx.reverse() : idx) { const j = d === 'up' ? i + 1 : i - 1; if (j < 0 || j >= a.length || sel.includes(a[j].id)) continue; [a[i], a[j]] = [a[j], a[i]] }
    put(a)
  }
  // Căn: một thành phần thì theo slide, nhiều thành phần thì theo nhau
  const alignTo = (k: 'l' | 'c' | 'r' | 't' | 'm' | 'b') => { if (!picked.length) return; begin()
    const many = picked.length > 1
    const L = many ? Math.min(...picked.map(e => e.x)) : 0, R = many ? Math.max(...picked.map(e => e.x + e.w)) : 100
    const T = many ? Math.min(...picked.map(e => e.y)) : 0, B = many ? Math.max(...picked.map(e => e.y + e.h)) : 100
    put(els.map(e => !sel.includes(e.id) || e.lock ? e : { ...e,
      ...(k === 'l' ? { x: L } : k === 'c' ? { x: r1((L + R - e.w) / 2) } : k === 'r' ? { x: r1(R - e.w) } : {}),
      ...(k === 't' ? { y: T } : k === 'm' ? { y: r1((T + B - e.h) / 2) } : k === 'b' ? { y: r1(B - e.h) } : {}) }))
  }
  const addImage = async (f: File, replace?: string | null) => {
    if (!upload) return
    const url = await upload(f); if (!url) return
    const im = new Image(); im.src = url
    await new Promise(r => { im.onload = r; im.onerror = r; setTimeout(r, 3000) })
    if (replace) { begin(); put(els.map(e => e.id === replace ? { ...e, src: url } : e)); return }
    // Ảnh mới: giữ tỉ lệ thật, rộng tối đa 50% / cao tối đa 70% slide
    const ar = im.naturalWidth && im.naturalHeight ? im.naturalHeight / im.naturalWidth * 16 / 9 : 0.75
    let w = 50, h = w * ar; if (h > 70) { h = 70; w = h / ar }
    add(newEl('image', { src: url, w: r1(w), h: r1(h), x: r1((100 - w) / 2), y: r1((100 - h) / 2), fit: 'cover' }))
  }

  // Phím tắt (chặn trước Esc của trang chi tiết khi đang chọn thành phần)
  const st = useRef({ els, sel, editing, picked }); st.current = { els, sel, editing, picked }
  const fn = useRef({ undo, redo, remove, paste, upd, begin, put }); fn.current = { undo, redo, remove, paste, upd, begin, put }
  const root = useRef<HTMLDivElement>(null)
  const covered = () => Array.from(document.querySelectorAll('.overlay, [aria-modal="true"]')).some(o => !o.contains(root.current))
  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      // Bỏ qua khi đang gõ hoặc đang mở trình chiếu / hộp chọn phủ trên trình soạn
      if (typing(ev.target) || covered()) return
      const { sel, editing, picked, els } = st.current, f = fn.current, mod = ev.ctrlKey || ev.metaKey, k = ev.key.toLowerCase()
      if (mod && k === 'z') { ev.preventDefault(); ev.shiftKey ? f.redo() : f.undo(); return }
      if (mod && k === 'y') { ev.preventDefault(); f.redo(); return }
      if (mod && k === 'v' && clip.length && !ev.shiftKey) return // để sự kiện paste xử lý (ảnh trong clipboard được ưu tiên)
      if (!sel.length || editing) return
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); setSel([]); return }
      if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); f.remove(); return }
      if (mod && (k === 'c' || k === 'x')) { clip = picked.map(e => ({ ...e })); if (k === 'x') f.remove(); return }
      if (mod && k === 'd') { ev.preventDefault(); clip = picked.map(e => ({ ...e })); f.paste(clip); return }
      if (ev.key === 'Enter' && picked.length === 1 && (picked[0].t === 'text' || picked[0].t === 'shape')) { ev.preventDefault(); setEditing(picked[0].id); return }
      const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key]
      if (mv) { ev.preventDefault(); const s = ev.shiftKey ? 5 : 0.5; f.begin('nudge')
        f.put(els.map(e => sel.includes(e.id) && !e.lock ? { ...e, x: r1(e.x + mv[0] * s), y: r1(e.y + mv[1] * s) } : e)) }
    }
    const pasteEv = (ev: ClipboardEvent) => {
      if (typing(ev.target) || covered()) return
      const file = Array.from(ev.clipboardData?.files ?? []).find(x => x.type.startsWith('image/'))
      if (file) { ev.preventDefault(); ev.stopPropagation(); addImageRef.current(file); return }
      if (clip.length) { ev.preventDefault(); ev.stopPropagation(); fn.current.paste(clip) }
    }
    window.addEventListener('keydown', key, true); window.addEventListener('paste', pasteEv, true)
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('paste', pasteEv, true) }
  }, [])
  const addImageRef = useRef(addImage); addImageRef.current = addImage

  const tx = one && (one.t === 'text' || one.t === 'shape') ? one : picked.find(e => e.t === 'text')
  const fsz = tx?.fs ?? 28
  const stepSize = (d: number) => { const i = FONT_SIZES.findIndex(s => s >= fsz); const j = Math.max(0, Math.min(FONT_SIZES.length - 1, (i < 0 ? FONT_SIZES.length - 1 : i) + d)); upd({ fs: FONT_SIZES[j] }) }
  const [drop, setDrop] = useState(false)
  const tb = (on: boolean) => on ? 'on' : ''

  const head = <b>Slide {n}{one ? ' · ' + KIND_NAME[one.t] : picked.length > 1 ? ` · ${picked.length} thành phần` : ''}</b>
  return <>
    <div className="slform" ref={root}>
      <div className={'sltools slbar' + (tx ? ' fmt' : '')} role="toolbar" aria-label="Công cụ slide">
        <button type="button" disabled={!canUndo} title="Hoàn tác (Ctrl+Z)" aria-label="Hoàn tác" onClick={undo}><Icon n="undo" size={15} /></button>
        <button type="button" disabled={!canRedo} title="Làm lại (Ctrl+Y)" aria-label="Làm lại" onClick={redo}><Icon n="redo" size={15} /></button>
        <i className="slsep" />
        <button type="button" title="Chèn hộp chữ" onClick={() => add(newEl('text', { ph: 'Gõ chữ' }))}><Icon n="textbox" size={15} /><span className="lbl">Hộp chữ</span></button>
        {upload && <button type="button" title="Chèn ảnh từ máy" disabled={busy} onClick={() => { imgFor.current = null; imgIn.current?.click() }}><Icon n="image" size={15} /><span className="lbl">{busy ? 'Đang tải…' : 'Ảnh'}</span></button>}
        <span className="slmenu">
          <button type="button" aria-expanded={shapeMenu} title="Chèn hình" onClick={() => setShapeMenu(!shapeMenu)}><Icon n="shapes" size={15} /><span className="lbl">Hình</span><Icon n="chevDown" size={12} /></button>
          {shapeMenu && <span className="slmenupop" onMouseLeave={() => setShapeMenu(false)}>
            {(Object.keys(SHAPES) as ShapeKind[]).map(k => <button key={k} type="button" onClick={() => { setShapeMenu(false); add(newEl('shape', { shape: k })) }}>
              <span className="slshp"><svg viewBox="0 0 100 100" width="18" height="18"><ShapeIcon k={k} /></svg></span>{SHAPES[k]}</button>)}
          </span>}
        </span>
        <button type="button" title="Chèn đường kẻ" onClick={() => add(newEl('line'))}><Icon n="line" size={15} /><span className="lbl">Đường</span></button>
        {tx && <>
          <i className="slsep" />
          <select value={tx.font ?? 'sans'} aria-label="Phông chữ" onChange={e => upd({ font: e.target.value === 'sans' ? undefined : e.target.value as FontKey })}>
            {(Object.keys(FONTS) as FontKey[]).map(k => <option key={k} value={k}>{FONTS[k][0]}</option>)}</select>
          <span className="slsize">
            <button type="button" aria-label="Giảm cỡ chữ" onClick={() => stepSize(-1)}>−</button>
            <input type="number" min={8} max={200} value={fsz} aria-label="Cỡ chữ" onChange={e => upd({ fs: Math.max(8, Math.min(200, Number(e.target.value) || 8)) }, 'fs')} />
            <button type="button" aria-label="Tăng cỡ chữ" onClick={() => stepSize(1)}>+</button>
          </span>
          <button type="button" className={tb(!!tx.bold)} aria-pressed={!!tx.bold} aria-label="Chữ đậm" onClick={() => upd({ bold: !tx.bold })}><b>B</b></button>
          <button type="button" className={tb(!!tx.italic)} aria-pressed={!!tx.italic} aria-label="Chữ nghiêng" onClick={() => upd({ italic: !tx.italic })}><i>I</i></button>
          <button type="button" className={tb(!!tx.under)} aria-pressed={!!tx.under} aria-label="Gạch chân" onClick={() => upd({ under: !tx.under })}><u>U</u></button>
          <label className="slclr" title="Màu chữ"><span style={{ borderColor: tx.color ?? 'currentColor' }}>A</span>
            <input type="color" value={tx.color ?? '#0f172a'} aria-label="Màu chữ" onChange={e => upd({ color: e.target.value }, 'color')} /></label>
          {(['left', 'center', 'right'] as const).map(a => <button key={a} type="button" className={tb((tx.align ?? 'left') === a)} aria-pressed={(tx.align ?? 'left') === a}
            aria-label={a === 'left' ? 'Căn trái' : a === 'center' ? 'Căn giữa' : 'Căn phải'} onClick={() => upd({ align: a })}><Icon n={a === 'left' ? 'alignL' : a === 'center' ? 'alignC' : 'alignR'} size={15} /></button>)}
          {tx.t === 'text' && <button type="button" className={tb(!!tx.list)} aria-pressed={!!tx.list} aria-label="Gạch đầu dòng" onClick={() => upd({ list: !tx.list })}><Icon n="list" size={15} /></button>}
        </>}
        {toolsEnd && <span className="slbarend">{toolsEnd}</span>}
      </div>
      <input ref={imgIn} type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) addImage(f, imgFor.current) }} />
      <div className={'slstage' + (drop ? ' dragon' : '')}
        onDragOver={e => { if (upload && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrop(true) } }} onDragLeave={() => setDrop(false)}
        onDrop={e => { const f = Array.from(e.dataTransfer.files).find(x => x.type.startsWith('image/')); setDrop(false); if (f) { e.preventDefault(); addImage(f) } }}>
        <FreeCanvas els={els} onChange={next => put(next)} onBegin={() => begin()} sel={sel} setSel={setSel} editing={editing} setEditing={setEditing}
          frame={inner => <SlideFrame slide={fs} n={n} total={total} className="editing">{inner}</SlideFrame>} />
      </div>
      <small className="sub slhint">Bấm để chọn, kéo để di chuyển, bấm đúp để gõ chữ · Shift: chọn nhiều · Alt khi kéo: bỏ gióng · Ctrl+Z hoàn tác{upload ? ' · kéo thả hoặc dán ảnh vào slide' : ''}</small>
    </div>
    <aside className="panel slprops">
      {head}
      {picked.length ? <ElProps els={picked} one={one} upd={upd} layer={layer} alignTo={alignTo} remove={remove} dup={() => paste(picked)}
          swapImage={upload && one?.t === 'image' ? () => { imgFor.current = one.id; imgIn.current?.click() } : undefined} />
        : <>{aside(<SlideBg slide={fs} set={p => { begin('bg'); setSlide({ ...fs, ...p }) }} upload={upload} busy={busy} />)}</>}
    </aside>
  </>
}

function ShapeIcon({ k }: { k: ShapeKind }) {
  const c = { fill: 'none', stroke: 'currentColor', strokeWidth: 8 }
  return k === 'ellipse' ? <ellipse cx="50" cy="50" rx="44" ry="34" {...c} /> : k === 'rect' ? <rect x="8" y="18" width="84" height="64" {...c} />
    : k === 'round' ? <rect x="8" y="18" width="84" height="64" rx="16" {...c} /> : k === 'tri' ? <path d="M50 10 L92 88 L8 88 Z" {...c} />
    : k === 'arrow' ? <path d="M8 38 L58 38 L58 16 L92 50 L58 84 L58 62 L8 62 Z" {...c} /> : <path d="M50 6 L62 38 L96 39 L69 59 L80 94 L50 73 L20 94 L31 59 L4 39 L38 38 Z" {...c} />
}

/** Thuộc tính thành phần đang chọn */
function ElProps({ els, one, upd, layer, alignTo, remove, dup, swapImage }: { els: SEl[]; one?: SEl; upd: (p: Partial<SEl>, key?: string) => void
  layer: (d: 'top' | 'up' | 'down' | 'bottom') => void; alignTo: (k: 'l' | 'c' | 'r' | 't' | 'm' | 'b') => void; remove: () => void; dup: () => void; swapImage?: () => void }) {
  const num = (k: 'x' | 'y' | 'w' | 'h' | 'rot', label: string, unit = '%') => <label className="slpk sm"><small>{label}</small>
    <span className="slunit"><input type="number" step={k === 'rot' ? 5 : 0.5} value={one?.[k] ?? 0} disabled={one?.lock} aria-label={label}
      onChange={e => upd({ [k]: k === 'rot' ? ((Number(e.target.value) % 360) + 360) % 360 || undefined : Number(e.target.value) }, 'pos-' + k)} /><i>{unit}</i></span></label>
  const many = els.length > 1
  return <div className="slelprops">
    {one && <div className="slpgrid">{num('x', 'Ngang')}{num('y', 'Dọc')}{num('w', 'Rộng')}{one.t !== 'line' && num('h', 'Cao')}{num('rot', 'Xoay', '°')}</div>}
    <div className="slpk"><small>{many ? 'Căn các thành phần' : 'Căn trên slide'}</small>
      <span className="slbtns">
        <button type="button" onClick={() => alignTo('l')} title="Căn trái">Trái</button><button type="button" onClick={() => alignTo('c')} title="Căn giữa theo chiều ngang">Giữa</button>
        <button type="button" onClick={() => alignTo('r')} title="Căn phải">Phải</button><button type="button" onClick={() => alignTo('t')} title="Căn trên">Trên</button>
        <button type="button" onClick={() => alignTo('m')} title="Căn giữa theo chiều dọc">Giữa dọc</button><button type="button" onClick={() => alignTo('b')} title="Căn dưới">Dưới</button></span></div>
    <div className="slpk"><small>Lớp</small>
      <span className="slbtns">
        <button type="button" onClick={() => layer('top')}>Lên trên cùng</button><button type="button" onClick={() => layer('up')}>Lên một lớp</button>
        <button type="button" onClick={() => layer('down')}>Xuống một lớp</button><button type="button" onClick={() => layer('bottom')}>Xuống dưới cùng</button></span></div>
    {one?.t === 'text' && <>
      <div className="slpk"><small>Nền hộp chữ</small><span className="slbtns">
        <input type="color" value={one.fill ?? '#ffffff'} aria-label="Màu nền hộp chữ" onChange={e => upd({ fill: e.target.value }, 'fill')} />
        {one.fill && <button type="button" className="linkbtn" onClick={() => upd({ fill: undefined })}>Không nền</button>}</span></div>
      <VAlign e={one} upd={upd} />
    </>}
    {one?.t === 'shape' && <>
      <label className="slpk"><small>Loại hình</small><select value={one.shape ?? 'rect'} onChange={e => upd({ shape: e.target.value as ShapeKind })}>
        {(Object.keys(SHAPES) as ShapeKind[]).map(k => <option key={k} value={k}>{SHAPES[k]}</option>)}</select></label>
      <div className="slpk"><small>Màu nền</small><span className="slbtns">
        <input type="color" value={one.fill?.startsWith('#') ? one.fill : '#bfdbfe'} aria-label="Màu nền hình" onChange={e => upd({ fill: e.target.value }, 'fill')} />
        {one.fill && <button type="button" className="linkbtn" onClick={() => upd({ fill: undefined })}>Không nền</button>}</span></div>
      <div className="slpk"><small>Viền</small><span className="slbtns">
        <input type="color" value={one.stroke ?? '#1e40af'} aria-label="Màu viền" onChange={e => upd({ stroke: e.target.value, sw: one.sw || 2 }, 'stroke')} />
        <select value={one.sw ?? 0} aria-label="Độ dày viền" onChange={e => upd({ sw: Number(e.target.value) })}>{[0, 1, 2, 3, 4, 6, 8].map(w => <option key={w} value={w}>{w ? w + ' px' : 'Không viền'}</option>)}</select></span></div>
      <VAlign e={one} upd={upd} />
      <small className="sub">Bấm đúp vào hình để gõ chữ lên hình.</small>
    </>}
    {one?.t === 'line' && <div className="slpk"><small>Đường</small><span className="slbtns">
      <input type="color" value={one.stroke ?? '#334155'} aria-label="Màu đường" onChange={e => upd({ stroke: e.target.value }, 'stroke')} />
      <select value={one.sw ?? 3} aria-label="Độ dày đường" onChange={e => upd({ sw: Number(e.target.value) })}>{[1, 2, 3, 4, 6, 8, 12].map(w => <option key={w} value={w}>{w} px</option>)}</select></span></div>}
    {one?.t === 'image' && <>
      <div className="slpk"><small>Ảnh</small><span className="slbtns">
        {swapImage && <button type="button" onClick={swapImage}>Đổi ảnh</button>}
        <select value={one.fit ?? 'cover'} aria-label="Kiểu ảnh" onChange={e => upd({ fit: e.target.value as SEl['fit'] })}>
          <option value="cover">Phủ kín khung</option><option value="contain">Vừa khung (không cắt)</option></select></span></div>
      <label className="slpk"><small>Bo góc</small><input type="range" min={0} max={60} value={one.radius ?? 0} aria-label="Bo góc ảnh" onChange={e => upd({ radius: Number(e.target.value) || undefined }, 'radius')} /></label>
      <input type="url" className="slurl" value={one.src ?? ''} placeholder="hoặc dán đường dẫn ảnh https://…" aria-label="Đường dẫn ảnh" onChange={e => upd({ src: e.target.value || undefined }, 'src')} />
    </>}
    <div className="slpk"><span className="slbtns">
      {one && <button type="button" className={one.lock ? 'on' : ''} aria-pressed={!!one.lock} onClick={() => upd({ lock: !one.lock || undefined })}><Icon n="lock" size={14} /> {one.lock ? 'Đang khoá' : 'Khoá vị trí'}</button>}
      <button type="button" onClick={dup} title="Ctrl+D"><Icon n="copy" size={14} /> Nhân bản</button>
      <button type="button" onClick={remove} title="Delete" aria-label="Xoá thành phần"><Icon n="trash" size={14} /></button></span></div>
  </div>
}

function VAlign({ e, upd }: { e: SEl; upd: (p: Partial<SEl>) => void }) {
  return <div className="slpk"><small>Chữ theo chiều dọc</small><span className="slbtns">
    {(['top', 'middle', 'bottom'] as const).map(v => <button key={v} type="button" className={(e.valign ?? (e.t === 'shape' ? 'middle' : 'top')) === v ? 'on' : ''}
      onClick={() => upd({ valign: v })}>{v === 'top' ? 'Trên' : v === 'middle' ? 'Giữa' : 'Dưới'}</button>)}</span></div>
}

/** Nền của slide (khi không chọn thành phần nào): chủ đề màu, màu nền, ảnh nền */
function SlideBg({ slide, set, upload, busy }: { slide: Slide; set: (p: Partial<Slide>) => void; upload?: (f: File) => Promise<string | null>; busy?: boolean }) {
  const bgImg = slide.fit === 'bg' && slide.image
  return <div className="slpk"><small>Nền slide</small>
    <span className="slbtns slthemes">
      <button type="button" className={'slsw auto' + (!slide.theme && !slide.bg && !bgImg ? ' on' : '')} title="Mặc định" aria-label="Nền mặc định" onClick={() => set({ theme: undefined, bg: undefined, image: undefined, fit: undefined })}>A</button>
      {Object.entries(THEMES).map(([k, t]) => <button key={k} type="button" className={'slsw' + (slide.theme === k && !slide.bg ? ' on' : '')} title={t[0]} aria-label={'Chủ đề ' + t[0]}
        style={{ background: t[1], color: t[2] }} onClick={() => set({ theme: k, bg: undefined })}>A</button>)}
    </span>
    <span className="slbtns">
      <label className="slcolor">Màu nền <input type="color" value={slide.bg?.startsWith('#') ? slide.bg : '#ffffff'} aria-label="Màu nền" onChange={e => set({ bg: e.target.value })} /></label>
      {upload && <label className={'filebtn' + (busy ? ' busy' : '')}>{busy ? 'Đang tải…' : bgImg ? 'Đổi ảnh nền' : 'Ảnh nền'}
        <input type="file" accept="image/*" hidden disabled={busy} onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { const u = await upload(f); if (u) set({ image: u, fit: 'bg' }) } }} /></label>}
      {bgImg && <button type="button" className="linkbtn" onClick={() => set({ image: undefined, fit: undefined })}>Bỏ ảnh nền</button>}
    </span>
  </div>
}
