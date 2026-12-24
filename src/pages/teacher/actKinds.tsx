// Ba loại hoạt động đợt 1 (266, chốt 24/12): Trả lời số / ngắn · Kéo thả lên hình · Chọn vùng trên hình.
// Trình chơi + trình soạn; chấm ở CSDL (activity_grade), giống các loại khác.
import { useEffect, useState } from 'react'
import { Mark, type Grade } from './activity'
import { ImageStage, ImageUpload, EditBox, boxStyle, useActImage, type Box } from './actImage'

type PlayProps = { cls: string; data: any; answers: any; onChange: (a: any) => void; grade?: Grade | null; solution?: any | null; disabled?: boolean }
const setAt = (arr: any[] | null | undefined, i: number, v: any) => { const n = [...(arr ?? [])]; n[i] = v; return n }
const numText = (v: any) => v == null || v === '' ? '' : String(v).replace('.', ',')

// ================= Trả lời số / ngắn =================
export function ShortPlay({ cls, data, answers, onChange, grade, solution, disabled }: PlayProps) {
  const r = grade?.results
  return <ol className={cls}>
    {(data.items ?? []).map((it: any, i: number) => {
      const sol = solution?.items?.[i]
      return <li key={i} className="actq"><div className="actqhead"><b>{it.q}</b><Mark ok={r?.[i]} /></div>
        <div className="actshort">
          <input value={answers?.[i] ?? ''} disabled={disabled} inputMode={it.type === 'number' ? 'decimal' : 'text'} aria-label={`Trả lời câu ${i + 1}`}
            className={r ? (r[i] ? 'ok' : 'bad') : ''} placeholder={it.type === 'number' ? 'Nhập số' : 'Nhập câu trả lời'}
            onChange={e => onChange(setAt(answers, i, e.target.value))} />
          {it.unit && <span>{it.unit}</span>}
          {sol && <small className="actsol">Đáp án: {sol.type === 'number' ? `${numText(sol.answer)}${sol.tol ? ` (± ${numText(sol.tol)})` : ''}${sol.unit ? ' ' + sol.unit : ''}` : (sol.alts ?? [])[0]}</small>}
        </div></li>
    })}
  </ol>
}

/** Ô nhập số: giữ chữ đang gõ (cho phép dấu phẩy), trả về số hoặc null */
function NumInput({ value, onChange, placeholder }: { value: number | null | undefined; onChange: (v: number | null) => void; placeholder?: string }) {
  const [t, setT] = useState(numText(value))
  useEffect(() => { const n = Number(t.replace(',', '.')); if (!(t.trim() && n === value)) setT(numText(value)) }, [value])
  return <input inputMode="decimal" value={t} placeholder={placeholder} onChange={e => {
    setT(e.target.value); const v = e.target.value.trim().replace(/\s/g, '').replace(',', '.')
    onChange(v && /^[-+]?\d*\.?\d+$/.test(v) ? Number(v) : null)
  }} />
}

export function ShortEdit({ value, onChange }: { value: any; onChange: (v: any) => void }) {
  const items: any[] = value.items ?? []
  const set = (i: number, patch: any) => onChange({ ...value, items: items.map((x, j) => j === i ? { ...x, ...patch } : x) })
  const move = (i: number, d: number) => { const a = [...items], j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; onChange({ ...value, items: a }) }
  return <div className="acted">
    {items.map((it, i) => <div className="panel" key={i}>
      <div className="bar"><b>Câu {i + 1}</b><span className="tools">
        <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Đưa lên">↑</button>
        <button type="button" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label="Đưa xuống">↓</button>
        <button type="button" className="x" disabled={items.length <= 1} onClick={() => onChange({ ...value, items: items.filter((_, j) => j !== i) })} aria-label="Xoá câu">×</button></span></div>
      <div className="formgrid g3">
        <label className="field wide"><span>Câu hỏi</span><textarea rows={2} value={it.q ?? ''} onChange={e => set(i, { q: e.target.value })} /></label>
        <label className="field"><span>Kiểu trả lời</span>
          <select value={it.type ?? 'text'} onChange={e => set(i, e.target.value === 'number' ? { type: 'number', alts: undefined, fold: undefined } : { type: 'text', answer: undefined, tol: undefined })}>
            <option value="number">Số</option><option value="text">Chữ ngắn</option></select></label>
        {it.type === 'number' ? <>
          <label className="field"><span>Đáp án</span><NumInput value={it.answer} onChange={v => set(i, { answer: v })} placeholder="Vd 22,7" /></label>
          <label className="field"><span>Sai số cho phép (±)</span><NumInput value={it.tol} onChange={v => set(i, { tol: v })} placeholder="0 = phải đúng hẳn" /></label>
          <label className="field"><span>Đơn vị (hiện sau ô trả lời)</span><input value={it.unit ?? ''} onChange={e => set(i, { unit: e.target.value || undefined })} placeholder="Vd mA" /></label>
          {typeof it.answer === 'number' && <small className="sub s2">Học sinh gõ số từ {numText(+(it.answer - (it.tol ?? 0)).toFixed(6))} đến {numText(+(it.answer + (it.tol ?? 0)).toFixed(6))} là đúng (dấu phẩy hoặc chấm đều được).</small>}
        </> : <>
          <label className="field s2"><span>Các cách viết chấp nhận (mỗi cách một dòng)</span>
            <textarea rows={3} value={(it.alts ?? []).join('\n')} onChange={e => set(i, { alts: e.target.value.split('\n') })}
              onBlur={e => set(i, { alts: e.target.value.split('\n').map(x => x.trim()).filter(Boolean) })} /></label>
          <label className="checkline wide"><input type="checkbox" checked={!!it.fold} onChange={e => set(i, { fold: e.target.checked || undefined })} />
            Bỏ qua dấu tiếng Việt (gõ "diot" vẫn đúng với "điốt"). Luôn không phân biệt hoa thường, dấu cách thừa.</label>
        </>}
      </div>
    </div>)}
    {items.length < 50 && <button type="button" onClick={() => onChange({ ...value, items: [...items, { q: '', type: 'number', answer: null, tol: 0 }] })}>+ Thêm câu</button>}
  </div>
}

// ================= Kéo thả lên hình =================
export function LabelImgPlay({ cls, data, answers, onChange, grade, solution, disabled }: PlayProps) {
  const src = useActImage(data.image)
  const [pick, setPick] = useState<string | null>(null)
  const ans: (string | null)[] = answers ?? []
  // Nhãn trùng chữ (hiếm) vẫn tính từng chiếc
  const bank = (data.labels ?? []).filter((l: string, i: number, all: string[]) => {
    const before = all.slice(0, i).filter(x => x === l).length
    return ans.filter(x => x === l).length <= before
  })
  const r = grade?.results
  const drop = (i: number, label: string) => { if (disabled) return; const n = ans.map(x => x === label ? null : x); n[i] = label; onChange(n); setPick(null) }
  return <div className={cls}>
    <ImageStage src={src} className="aimg-play">
      {(data.zones ?? []).map((z: Box, i: number) => {
        const v = ans[i]
        return <span key={i} className={'aimg-box zone' + (v ? ' full' : '') + (pick && !v ? ' ready' : '') + (r ? (r[i] ? ' ok' : ' bad') : '')} style={boxStyle(z)}
          onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); drop(i, e.dataTransfer.getData('text/plain')) }}
          onClick={() => { if (disabled) return; if (pick) drop(i, pick); else if (v) onChange(setAt(ans, i, null)) }}
          role="button" aria-label={v ? `Ô ${i + 1}: ${v} (bấm để gỡ)` : `Ô ${i + 1} trống`}>
          {v ?? <i>{i + 1}</i>}
          {solution && solution.zones?.[i]?.label !== v && <small className="aimg-sol">{solution.zones?.[i]?.label}</small>}
        </span>
      })}
    </ImageStage>
    <div className="aimg-bank" aria-label="Nhãn để kéo">
      {bank.map((l: string, k: number) => <button type="button" key={l + k} draggable={!disabled} disabled={disabled}
        className={'chipbtn' + (pick === l ? ' on' : '')} onDragStart={e => e.dataTransfer.setData('text/plain', l)}
        onClick={() => setPick(pick === l ? null : l)}>{l}</button>)}
      {!bank.length && <small className="sub">Đã đặt hết nhãn. Bấm vào một ô để gỡ nhãn ra.</small>}
    </div>
  </div>
}

export function LabelImgEdit({ value, onChange }: { value: any; onChange: (v: any) => void }) {
  const src = useActImage(value.image)
  const zones: any[] = value.zones ?? []
  const [sel, setSel] = useState<number | null>(null)
  const setZ = (i: number, patch: any) => onChange({ ...value, zones: zones.map((z, j) => j === i ? { ...z, ...patch } : z) })
  return <div className="acted">
    <div className="bar"><b>Hình và ô thả</b><span className="tools"><ImageUpload value={value.image} onChange={image => onChange({ ...value, image })} /></span></div>
    <small className="sub">Kéo trên hình để vẽ ô thả; kéo ô để dời, kéo góc phải dưới để đổi cỡ. Mỗi ô nhận một nhãn.</small>
    <ImageStage src={src} drawShape="rect" onDraw={b => { if (zones.length >= 20) return; onChange({ ...value, zones: [...zones, { ...b, shape: undefined, label: '' }] }); setSel(zones.length) }}>
      {zones.map((z, i) => <EditBox key={i} b={z} on={sel === i} onPick={() => setSel(i)} onChange={b => setZ(i, { x: b.x, y: b.y, w: b.w, h: b.h })}>
        <i>{i + 1}</i>{z.label && <em>{z.label}</em>}</EditBox>)}
    </ImageStage>
    {zones.length > 0 && <div className="aimg-rows">
      {zones.map((z, i) => <div key={i} className={'addrow' + (sel === i ? ' on' : '')} onClick={() => setSel(i)}>
        <b className="aimg-no">{i + 1}</b>
        <input value={z.label ?? ''} placeholder="Nhãn đúng của ô" onChange={e => setZ(i, { label: e.target.value })} onFocus={() => setSel(i)} />
        <button type="button" className="x" aria-label="Xoá ô" onClick={e => { e.stopPropagation(); setSel(null); onChange({ ...value, zones: zones.filter((_, j) => j !== i) }) }}>×</button>
      </div>)}
    </div>}
    <label className="field"><span>Nhãn gây nhiễu (không có ô nào, mỗi dòng một nhãn, tối đa 10)</span>
      <textarea rows={2} value={(value.extra ?? []).join('\n')} onChange={e => onChange({ ...value, extra: e.target.value.split('\n') })}
        onBlur={e => onChange({ ...value, extra: e.target.value.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 10) })} /></label>
  </div>
}

// ================= Chọn vùng trên hình =================
export function HotspotPlay({ cls, data, answers, onChange, grade, solution, disabled }: PlayProps) {
  const src = useActImage(data.image)
  const items: any[] = data.items ?? []
  const [i, setI] = useState(0)
  const ans: any[] = answers ?? []
  const r = grade?.results
  const cur = ans[i]
  const regions: Box[] = solution?.items?.[i]?.regions ?? []
  return <div className={cls}>
    <div className="aimg-qs">
      {items.map((_, k) => <button type="button" key={k} className={'chipbtn' + (k === i ? ' on' : '') + (r ? (r[k] ? ' ok' : ' bad') : ans[k] ? ' done' : '')}
        onClick={() => setI(k)} aria-label={`Câu ${k + 1}`}>{k + 1}{r ? (r[k] ? ' ✓' : ' ✗') : ''}</button>)}
    </div>
    <p className="actqhead"><b>Câu {i + 1}/{items.length}. {items[i]?.q}</b><Mark ok={r?.[i]} /></p>
    <ImageStage src={src} className="aimg-play" onPoint={disabled ? undefined : (x, y) => onChange(setAt(ans, i, { x, y }))}>
      {regions.map((b, k) => <span key={k} className={'aimg-box sol' + (b.shape === 'ellipse' ? ' ell' : '')} style={boxStyle(b)} />)}
      {cur && <span className={'aimg-pin' + (r ? (r[i] ? ' ok' : ' bad') : '')} style={{ left: cur.x + '%', top: cur.y + '%' }}>{r ? (r[i] ? '✓' : '✗') : ''}</span>}
    </ImageStage>
    <div className="tools" style={{ marginTop: 8 }}>
      <button type="button" onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0}>← Câu trước</button>
      <button type="button" className={cur && i < items.length - 1 ? 'primary' : ''} onClick={() => setI(Math.min(items.length - 1, i + 1))} disabled={i >= items.length - 1}>Câu tiếp →</button>
      {!cur && !disabled && <small className="sub">Bấm vào hình để chọn vị trí.</small>}
    </div>
  </div>
}

export function HotspotEdit({ value, onChange }: { value: any; onChange: (v: any) => void }) {
  const src = useActImage(value.image)
  const items: any[] = value.items ?? []
  const [q, setQ] = useState(0)
  const [sel, setSel] = useState<number | null>(null)
  const [shape, setShape] = useState<'rect' | 'ellipse'>('rect')
  const setItem = (i: number, patch: any) => onChange({ ...value, items: items.map((x, j) => j === i ? { ...x, ...patch } : x) })
  const regs: Box[] = items[q]?.regions ?? []
  const setReg = (k: number, b: Box) => setItem(q, { regions: regs.map((x, j) => j === k ? { ...x, ...b } : x) })
  return <div className="acted">
    <div className="bar"><b>Hình</b><span className="tools">
      <span className="seg"><button type="button" className={shape === 'rect' ? 'on' : ''} onClick={() => setShape('rect')}>Vẽ vùng ▭</button>
        <button type="button" className={shape === 'ellipse' ? 'on' : ''} onClick={() => setShape('ellipse')}>Vẽ vùng ◯</button></span>
      {sel != null && regs[sel] && <button type="button" onClick={() => { setItem(q, { regions: regs.filter((_, j) => j !== sel) }); setSel(null) }}>Xoá vùng</button>}
      <ImageUpload value={value.image} onChange={image => onChange({ ...value, image })} /></span></div>
    <small className="sub">Chọn một câu ở bảng dưới, rồi kéo trên hình để vẽ vùng đúng của câu đó (tối đa 5 vùng). Vùng của câu khác hiện mờ. Học sinh không thấy vùng.</small>
    <ImageStage src={src} drawShape={shape} onDraw={b => { if (!items[q] || regs.length >= 5) return; setItem(q, { regions: [...regs, b] }); setSel(regs.length) }}>
      {items.map((it, k) => k === q ? null : (it.regions ?? []).map((b: Box, j: number) =>
        <span key={k + '-' + j} className={'aimg-box muted' + (b.shape === 'ellipse' ? ' ell' : '')} style={boxStyle(b)} onClick={() => { setQ(k); setSel(j) }}><i>{k + 1}</i></span>))}
      {regs.map((b, j) => <EditBox key={'c' + j} b={b} on={sel === j} onPick={() => setSel(j)} onChange={x => setReg(j, x)}><i>{q + 1}</i></EditBox>)}
    </ImageStage>
    <div className="aimg-rows">
      {items.map((it, k) => <div key={k} className={'addrow' + (k === q ? ' on' : '')} onClick={() => { if (k !== q) { setQ(k); setSel(null) } }}>
        <b className="aimg-no">{k + 1}</b>
        <input value={it.q ?? ''} placeholder="Yêu cầu, vd: Bấm vào công tắc" onChange={e => setItem(k, { q: e.target.value })} onFocus={() => { if (k !== q) { setQ(k); setSel(null) } }} />
        <small className={'nw ' + ((it.regions ?? []).length ? 'sub' : 'msg')}>{(it.regions ?? []).length ? `${it.regions.length} vùng đúng` : 'Chưa có vùng'}</small>
        <button type="button" className="x" disabled={items.length <= 1} aria-label="Xoá câu" onClick={e => {
          e.stopPropagation(); onChange({ ...value, items: items.filter((_, j) => j !== k) }); setQ(Math.max(0, Math.min(q, items.length - 2))); setSel(null)
        }}>×</button>
      </div>)}
    </div>
    {items.length < 20 && <button type="button" onClick={() => { onChange({ ...value, items: [...items, { q: '', regions: [] }] }); setQ(items.length); setSel(null) }}>+ Thêm câu</button>}
  </div>
}
