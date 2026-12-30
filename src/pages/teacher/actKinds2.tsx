// Bốn loại iGame đợt 2 (268, chốt 24/12): Lật thẻ tìm cặp · Ô chữ · Tìm từ · Đoán chữ.
// Trình chơi + trình soạn; chấm ở CSDL (activity_grade). Chữ trong ô chữ / tìm từ / đoán chữ: không dấu, viết hoa.
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react'
import { Mark, type Grade } from './activity'
import { ImageUpload, useActImage } from './actImage'
import { actWord, actWordSp, layoutCrossword, layoutWordSearch, type CrossLayout, type WsPlace } from './actLayout'

type PlayProps = { cls: string; data: any; answers: any; onChange: (a: any) => void; grade?: Grade | null; solution?: any | null; disabled?: boolean }
const setAt = (arr: any[] | null | undefined, i: number, v: any) => { const n = [...(arr ?? [])]; n[i] = v; return n }
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const TIMES: [number, string][] = [[0, 'Không giới hạn'], [60, '1 phút'], [120, '2 phút'], [180, '3 phút'], [300, '5 phút'], [600, '10 phút']]

/** Đồng hồ đếm ngược; trả về số giây còn lại (null = không giới hạn) */
function useCountdown(seconds: number | null | undefined, run: boolean) {
  const [left, setLeft] = useState<number | null>(seconds ? seconds : null)
  useEffect(() => { setLeft(seconds ? seconds : null) }, [seconds])
  useEffect(() => {
    if (left == null || left <= 0 || !run) return
    const t = setTimeout(() => setLeft(l => (l == null ? l : l - 1)), 1000)
    return () => clearTimeout(t)
  }, [left, run])
  return left
}
/** Thanh tiến độ nhỏ trên đầu màn chơi */
const GmBar = ({ v, n }: { v: number; n: number }) => <span className="gm-bar" role="progressbar" aria-valuenow={v} aria-valuemax={n}><i style={{ width: `${n ? 100 * v / n : 0}%` }} /></span>
const Clock = ({ left }: { left: number | null }) => left == null ? null
  : <span className={'pill ' + (left <= 10 ? 'inactive' : 'maintenance')} role="timer">{left > 0 ? '⏱ ' + mmss(left) : 'Hết giờ'}</span>

// ================= Lật thẻ tìm cặp =================
function CardFace({ c }: { c: any }) {
  const src = useActImage(c.img)
  return c.img ? (src ? <img src={src} alt={c.t ?? ''} /> : <i>…</i>) : <span>{c.t}</span>
}
export function MemoryPlay({ cls, data, answers, onChange, grade, solution, disabled }: PlayProps) {
  const cards: any[] = data.cards ?? []
  const found: number[] = Array.isArray(answers) ? answers : []
  const [open, setOpen] = useState<number[]>([])
  const [flips, setFlips] = useState(0)
  const [peek, setPeek] = useState(!!data.peek)
  useEffect(() => { if (!data.peek) return; const t = setTimeout(() => setPeek(false), data.peek * 1000); return () => clearTimeout(t) }, [data.peek])
  const pairs = cards.length / 2
  const left = useCountdown(data.seconds, !peek && found.length < pairs && !grade)
  const over = disabled || left === 0 || !!grade
  useEffect(() => { if (!found.length) { setFlips(0); setOpen([]) } }, [found.length === 0])
  function flip(i: number) {
    if (over || peek || open.includes(i) || found.includes(cards[i].p) || open.length === 2) return
    const o = [...open, i]; setOpen(o)
    if (o.length === 2) {
      setFlips(f => f + 1)
      const [a, b] = o
      if (cards[a].p === cards[b].p) { onChange([...found, cards[a].p]); setOpen([]) }
      else setTimeout(() => setOpen([]), 900)
    }
  }
  return <div className={cls}>
    <div className="gm-head"><b>Đã tìm {found.length}/{pairs} cặp</b><GmBar v={found.length} n={pairs} /><span className="sub">{flips} lượt lật</span><span className="gm-sp" />
      {peek ? <span className="pill">Ghi nhớ vị trí thẻ…</span> : <Clock left={left} />}</div>
    <div className="gm-cards">
      {cards.map((c, i) => {
        const done = found.includes(c.p), up = peek || done || open.includes(i) || !!solution
        const miss = grade && !done
        return <button type="button" key={i} className={'gm-card' + (up ? ' up' : '') + (done ? ' ok' : '') + (miss && solution ? ' bad' : '')}
          onClick={() => flip(i)} disabled={over && !up} aria-label={up ? (c.t ?? 'Ảnh') : `Thẻ ${i + 1} đang úp`}>
          {up ? <CardFace c={c} /> : <span className="gm-q">?</span>}
          {done && <span className="gm-tick" aria-hidden="true">✓</span>}
          {solution && !done && <small className="gm-pair">{c.p + 1}</small>}
        </button>
      })}
    </div>
    {left === 0 && !grade && <p className="sub">Hết giờ, bấm Kiểm tra để xem điểm.</p>}
  </div>
}

export function MemoryEdit({ value, onChange }: { value: any; onChange: (v: any) => void }) {
  const pairs: any[] = value.pairs ?? []
  const set = (i: number, patch: any) => onChange({ ...value, pairs: pairs.map((x, j) => j === i ? { ...x, ...patch } : x) })
  return <div className="acted">
    <small className="sub">3–12 cặp. Mỗi thẻ là chữ hoặc ảnh; học sinh lật hai thẻ một lượt để tìm cặp.</small>
    {pairs.map((p, i) => <div className="addrow gm-pairrow" key={i}>
      <b className="aimg-no">{i + 1}</b>
      <PairSide text={p.a} img={p.a_img} ph="Thẻ A" onChange={(t, img) => set(i, { a: t, a_img: img })} />
      <span aria-hidden="true">⟷</span>
      <PairSide text={p.b} img={p.b_img} ph="Thẻ B" onChange={(t, img) => set(i, { b: t, b_img: img })} />
      <button type="button" className="x" disabled={pairs.length <= 3} aria-label="Xoá cặp" onClick={() => onChange({ ...value, pairs: pairs.filter((_, j) => j !== i) })}>×</button>
    </div>)}
    {pairs.length < 12 && <button type="button" onClick={() => onChange({ ...value, pairs: [...pairs, { a: '', b: '' }] })}>+ Thêm cặp</button>}
    <div className="formgrid g3">
      <label className="field"><span>Giới hạn thời gian</span><select value={value.seconds ?? 0} onChange={e => onChange({ ...value, seconds: Number(e.target.value) || null })}>
        {TIMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label className="field"><span>Hiện hết thẻ lúc bắt đầu</span><select value={value.peek ?? 0} onChange={e => onChange({ ...value, peek: Number(e.target.value) || null })}>
        <option value={0}>Không</option><option value={3}>3 giây</option><option value={5}>5 giây</option></select></label>
    </div>
  </div>
}
function PairSide({ text, img, ph, onChange }: { text?: string; img?: string | null; ph: string; onChange: (t: string | undefined, img: string | null) => void }) {
  const src = useActImage(img)
  return img
    ? <span className="gm-side">{src && <img src={src} alt="" />}<button type="button" className="x" aria-label="Bỏ ảnh" onClick={() => onChange(text, null)}>×</button></span>
    : <span className="gm-side"><input value={text ?? ''} placeholder={ph} onChange={e => onChange(e.target.value, null)} />
      <ImageUpload label="Ảnh" onChange={path => onChange(undefined, path)} /></span>
}

// ================= Ô chữ =================
type Slot = { r: number; c: number; d: 'a' | 'd'; n: number; len: number; clue: string; first?: string }
const cellsOf = (s: Slot) => [...Array(s.len)].map((_, k) => s.d === 'd' ? `${s.r + k},${s.c}` : `${s.r},${s.c + k}`)
export function CrosswordPlay({ cls, data, answers, onChange, grade, solution, disabled }: PlayProps) {
  const slots: Slot[] = data.slots ?? []
  const lock = useMemo(() => { const m = new Map<string, string>(); slots.forEach(s => { if (s.first) m.set(cellsOf(s)[0], s.first) }); return m }, [data])
  const [grid, setGrid] = useState<Record<string, string>>(() => {
    const g: Record<string, string> = {}
    slots.forEach((s, i) => cellsOf(s).forEach((k, j) => { const ch = (answers?.[i] ?? '')[j]; if (ch && ch !== '?') g[k] = ch }))
    lock.forEach((v, k) => { g[k] = v })
    return g
  })
  useEffect(() => { if ((answers ?? []).every((x: any) => !x)) { const g: Record<string, string> = {}; lock.forEach((v, k) => { g[k] = v }); setGrid(g) } }, [JSON.stringify(answers ?? []) === JSON.stringify(slots.map(() => ''))])
  const [cur, setCur] = useState(0)
  const refs = useRef<Record<string, HTMLInputElement | null>>({})
  const owner = useMemo(() => { const m = new Map<string, number[]>(); slots.forEach((s, i) => cellsOf(s).forEach(k => m.set(k, [...(m.get(k) ?? []), i]))); return m }, [data])
  const sol = useMemo(() => {
    if (!solution?.layout) return null
    const m = new Map<string, string>()
    ;(solution.layout.place ?? []).forEach((p: any) => { const w = actWord(solution.words?.[p.i]?.word ?? ''); [...w].forEach((ch, k) => m.set(p.d === 'd' ? `${p.r + k},${p.c}` : `${p.r},${p.c + k}`, ch)) })
    return m
  }, [solution])
  const r = grade?.results
  const write = (g: Record<string, string>) => { setGrid(g); onChange(slots.map(s => cellsOf(s).map(k => g[k] || '?').join(''))) }
  function type(k: string, v: string) {
    if (disabled || lock.has(k)) return
    const ch = actWord(v).slice(-1)
    write({ ...grid, [k]: ch })
    if (ch) { const cs = cellsOf(slots[cur]); const j = cs.indexOf(k); const nx = cs[j + 1]; if (nx) refs.current[nx]?.focus() }
  }
  function key(k: string, e: React.KeyboardEvent) {
    if (e.key === 'Backspace' && !grid[k]) { const cs = cellsOf(slots[cur]); const pv = cs[cs.indexOf(k) - 1]; if (pv) { refs.current[pv]?.focus(); if (!lock.has(pv)) write({ ...grid, [pv]: '' }) } e.preventDefault() }
  }
  function focus(k: string) { const own = owner.get(k) ?? []; if (!own.includes(cur)) setCur(own[0] ?? 0) }
  const curCells = new Set(slots[cur] ? cellsOf(slots[cur]) : [])
  const num = new Map<string, number>(); slots.forEach(s => num.set(cellsOf(s)[0], s.n))
  const good = new Set<string>(), bad = new Set<string>()
  if (r) slots.forEach((s, i) => cellsOf(s).forEach(k => (r[i] ? good : bad).add(k)))
  const clue = (d: 'a' | 'd') => slots.map((s, i) => ({ s, i })).filter(x => x.s.d === d)
  return <div className={cls}>
    <div className="cw-wrap">
      <div className="cw-grid" style={{ gridTemplateColumns: `repeat(${data.cols ?? 1}, 1fr)`, maxWidth: Math.min(560, (data.cols ?? 1) * 40) }}>
        {[...Array((data.rows ?? 0) * (data.cols ?? 0))].map((_, x) => {
          const rr = Math.floor(x / data.cols), cc = x % data.cols, k = `${rr},${cc}`
          if (!owner.has(k)) return <span key={k} />
          return <span key={k} className={'cw-cell' + (curCells.has(k) ? ' cur' : '') + (good.has(k) && !bad.has(k) ? ' ok' : bad.has(k) ? ' bad' : '') + (lock.has(k) ? ' lock' : '')}>
            {num.has(k) && <small>{num.get(k)}</small>}
            <input ref={el => { refs.current[k] = el }} value={grid[k] ?? ''} disabled={disabled} readOnly={lock.has(k)} maxLength={2} aria-label={`Ô ${rr + 1}-${cc + 1}`}
              onFocus={() => focus(k)} onClick={() => { const own = owner.get(k) ?? []; if (own.length > 1 && own.includes(cur)) setCur(own.find(i => i !== cur)!) }}
              onChange={e => type(k, e.target.value)} onKeyDown={e => key(k, e)} />
            {sol && !grid[k] && <em>{sol.get(k)}</em>}
            {sol && grid[k] && sol.get(k) !== grid[k] && <em className="fix">{sol.get(k)}</em>}
          </span>
        })}
      </div>
      <div className="cw-clues">
        {(['a', 'd'] as const).map(d => clue(d).length > 0 && <div key={d}><b>{d === 'a' ? 'Ngang' : 'Dọc'}</b>
          {clue(d).map(({ s, i }) => <p key={i} className={i === cur ? 'on' : ''} onClick={() => { refs.current[cellsOf(s)[0]]?.focus(); setCur(i) }}>
            <b>{s.n}.</b> {s.clue} <small className="sub">({s.len})</small> <Mark ok={r?.[i]} /></p>)}</div>)}
      </div>
    </div>
  </div>
}

export function CrosswordEdit({ value, onChange }: { value: any; onChange: (v: any) => void }) {
  const words: any[] = value.words ?? []
  const lay: CrossLayout | undefined = value.layout
  const relayout = (ws = words) => onChange({ ...value, words: ws, layout: layoutCrossword(ws.map(w => w.word ?? '')) })
  const set = (i: number, patch: any) => onChange({ ...value, words: words.map((x, j) => j === i ? { ...x, ...patch } : x) })
  const placed = new Set((lay?.place ?? []).map(p => p.i))
  const stale = !lay || (lay.place ?? []).some(p => !words[p.i]) || (lay.place ?? []).some(p => {
    const L = actWord(words[p.i]?.word ?? '').length
    return !L
  })
  const cells = useMemo(() => {
    const m = new Map<string, string>()
    ;(lay?.place ?? []).forEach(p => { const w = actWord(words[p.i]?.word ?? ''); [...w].forEach((ch, k) => m.set(p.d === 'd' ? `${p.r + k},${p.c}` : `${p.r},${p.c + k}`, ch)) })
    return m
  }, [lay, words])
  return <div className="acted">
    <small className="sub">Gõ từ có dấu, ô chữ tự bỏ dấu và khoảng trắng. 2–20 từ, mỗi từ 2–15 chữ cái. Sửa từ xong ô chữ tự xếp lại.</small>
    {words.map((w, i) => <div className="addrow" key={i}>
      <input className="cw-word" value={w.word ?? ''} placeholder={`Từ ${i + 1}`} onChange={e => set(i, { word: e.target.value })} onBlur={() => relayout()} />
      <input value={w.clue ?? ''} placeholder="Gợi ý" onChange={e => set(i, { clue: e.target.value })} />
      <small className={'nw ' + (placed.has(i) ? 'sub' : 'msg')}>{actWord(w.word ?? '') || '—'}{!placed.has(i) && actWord(w.word ?? '') ? ' · chưa xếp' : ''}</small>
      <button type="button" className="x" disabled={words.length <= 2} aria-label="Xoá từ" onClick={() => relayout(words.filter((_, j) => j !== i))}>×</button>
    </div>)}
    <div className="tools">
      {words.length < 20 && <button type="button" onClick={() => onChange({ ...value, words: [...words, { word: '', clue: '' }] })}>+ Thêm từ</button>}
      <button type="button" onClick={() => relayout()}>↻ Xếp lại ô chữ</button>
      <small className={placed.size < words.length || stale ? 'msg' : 'sub'}>{lay ? `Đã xếp ${placed.size}/${words.length} từ · ${lay.cols} × ${lay.rows} ô` : 'Chưa xếp'}</small>
    </div>
    <label className="checkline"><input type="checkbox" checked={!!value.first} onChange={e => onChange({ ...value, first: e.target.checked || undefined })} /> Hiện sẵn chữ cái đầu của mỗi từ</label>
    {lay && lay.rows > 0 && <div className="cw-grid mini" style={{ gridTemplateColumns: `repeat(${lay.cols}, 1fr)`, maxWidth: Math.min(480, lay.cols * 26) }}>
      {[...Array(lay.rows * lay.cols)].map((_, x) => { const k = `${Math.floor(x / lay.cols)},${x % lay.cols}`; return cells.has(k) ? <span key={k} className="cw-cell"><b>{cells.get(k)}</b></span> : <span key={k} /> })}
    </div>}
  </div>
}

// ================= Tìm từ =================
const WS_COLORS = 8
const lineCells = (s: number[]) => {
  const [r1, c1, r2, c2] = s, dr = Math.sign(r2 - r1), dc = Math.sign(c2 - c1), n = Math.max(Math.abs(r2 - r1), Math.abs(c2 - c1))
  if (!(dr === 0 || dc === 0 || Math.abs(r2 - r1) === Math.abs(c2 - c1))) return null
  return [...Array(n + 1)].map((_, k) => `${r1 + dr * k},${c1 + dc * k}`)
}
export function WordSearchPlay({ cls, data, answers, onChange, grade, solution, disabled }: PlayProps) {
  const grid: string[] = data.grid ?? []
  const words: { t: string; w: string }[] = data.words ?? []
  const ans: (number[] | null)[] = answers ?? []
  const [drag, setDrag] = useState<number[] | null>(null)
  const [miss, setMiss] = useState(false)
  const nFound = ans.filter(Boolean).length
  const left = useCountdown(data.seconds, nFound < words.length && !grade)
  const over = disabled || left === 0 || !!grade
  const host = useRef<HTMLDivElement>(null)
  const at = (e: { clientX: number; clientY: number }) => {
    const b = host.current!.getBoundingClientRect(), n = grid.length
    return [Math.min(n - 1, Math.max(0, Math.floor((e.clientY - b.top) / b.height * n))), Math.min(n - 1, Math.max(0, Math.floor((e.clientX - b.left) / b.width * n)))]
  }
  function down(e: RPE<HTMLDivElement>) { if (over) return; const p = at(e); setDrag([...p, ...p]); host.current!.setPointerCapture(e.pointerId); setMiss(false) }
  function move(e: RPE<HTMLDivElement>) { if (!drag) return; const p = at(e); if (p[0] !== drag[2] || p[1] !== drag[3]) setDrag([drag[0], drag[1], ...p]) }
  function up() {
    const s = drag; setDrag(null); if (!s) return
    const cs = lineCells(s); if (!cs || cs.length < 2) return
    const txt = cs.map(k => { const [r, c] = k.split(',').map(Number); return grid[r][c] }).join('')
    const i = words.findIndex((w, j) => !ans[j] && (w.w === txt || w.w === [...txt].reverse().join('')))
    if (i >= 0) onChange(setAt(ans, i, s)); else { setMiss(true); setTimeout(() => setMiss(false), 700) }
  }
  // Mỗi từ tìm được một màu riêng (ô thuộc nhiều từ lấy màu từ đầu tiên)
  const foundCells = new Map<string, number>(); ans.forEach((s, j) => s && lineCells(s)?.forEach(k => { if (!foundCells.has(k)) foundCells.set(k, j % WS_COLORS) }))
  const dragCells = new Set(drag ? lineCells(drag) ?? [] : [])
  const solCells = new Set<string>()
  if (solution) (solution.places ?? []).forEach((p: WsPlace) => { if (!ans[p.i]) for (let k = 0; k < p.len; k++) solCells.add(`${p.r + p.dr * k},${p.c + p.dc * k}`) })
  const r = grade?.results
  return <div className={cls}>
    <div className="gm-head"><b>Đã tìm {nFound}/{words.length} từ</b><GmBar v={nFound} n={words.length} /><span className="gm-sp" /><Clock left={left} /></div>
    <div className="ws-wrap">
    <div ref={host} className={'ws-grid' + (miss ? ' miss' : '') + (over ? ' off' : '')} style={{ gridTemplateColumns: `repeat(${grid.length}, 1fr)` }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)}>
      {grid.flatMap((row, rr) => [...row].map((ch, cc) => { const k = `${rr},${cc}`
        return <span key={k} className={(foundCells.has(k) ? 'ok c' + foundCells.get(k) : '') + (dragCells.has(k) ? ' sel' : '') + (solCells.has(k) ? ' sol' : '')}>{ch}</span> }))}
    </div>
    <div className="ws-words">
      <b>Từ cần tìm</b>
      {data.hide && !solution ? <small className="sub">Danh sách từ được giấu, hãy tự tìm.</small>
        : words.map((w, i) => <span key={i} className={'ws-word' + (ans[i] ? ' done c' + (i % WS_COLORS) : r && !r[i] ? ' miss' : '')}>
          <i aria-hidden="true">{ans[i] ? '✓' : ''}</i>{w.t}</span>)}
    </div>
    </div>
    {left === 0 && !grade && <p className="sub">Hết giờ, bấm Kiểm tra để xem điểm.</p>}
  </div>
}

export function WordSearchEdit({ value, onChange }: { value: any; onChange: (v: any) => void }) {
  const words: string[] = value.words ?? []
  const n = value.size ?? 10
  const re = (patch: any = {}) => {
    const v = { ...value, ...patch }
    const ws = (v.words ?? []).map((x: string) => String(x).trim()).filter(Boolean)
    const g = layoutWordSearch(ws, v.size ?? 10, v.dirs ?? 'hvd', !!v.rev)
    onChange({ ...v, words: ws, grid: g.grid, places: g.places })
  }
  const placed = new Set((value.places ?? []).map((p: WsPlace) => p.i))
  const long = words.filter(w => actWord(w).length > n)
  const hl = new Set<string>(); (value.places ?? []).forEach((p: WsPlace) => { for (let k = 0; k < p.len; k++) hl.add(`${p.r + p.dr * k},${p.c + p.dc * k}`) })
  return <div className="acted">
    <label className="field"><span>Các từ cần tìm (mỗi dòng một từ, 2–15 từ; bảng không có dấu tiếng Việt)</span>
      <textarea rows={5} value={words.join('\n')} onChange={e => onChange({ ...value, words: e.target.value.split('\n') })} onBlur={() => re()} /></label>
    <div className="formgrid g3">
      <label className="field"><span>Cỡ bảng</span><select value={n} onChange={e => re({ size: Number(e.target.value) })}>
        {[8, 9, 10, 11, 12, 13, 14, 15].map(x => <option key={x} value={x}>{x} × {x}</option>)}</select></label>
      <label className="field"><span>Hướng giấu từ</span><select value={value.dirs ?? 'hvd'} onChange={e => re({ dirs: e.target.value })}>
        <option value="hv">Ngang, dọc</option><option value="hvd">Ngang, dọc, chéo</option></select></label>
      <label className="field"><span>Giới hạn thời gian</span><select value={value.seconds ?? 0} onChange={e => onChange({ ...value, seconds: Number(e.target.value) || null })}>
        {TIMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label className="checkline"><input type="checkbox" checked={!!value.rev} onChange={e => re({ rev: e.target.checked || undefined })} /> Cho phép từ viết ngược</label>
      <label className="checkline"><input type="checkbox" checked={!!value.hide} onChange={e => onChange({ ...value, hide: e.target.checked || undefined })} /> Giấu danh sách từ (khó hơn)</label>
    </div>
    <div className="tools"><button type="button" onClick={() => re()}>↻ Xếp lại bảng</button>
      <small className={placed.size < words.filter(Boolean).length ? 'msg' : 'sub'}>Đã giấu {placed.size}/{words.filter(Boolean).length} từ{long.length ? ` · dài hơn bảng: ${long.join(', ')}` : ''}</small></div>
    {(value.grid ?? []).length > 0 && <div className="ws-grid mini" style={{ gridTemplateColumns: `repeat(${value.grid.length}, 1fr)` }}>
      {(value.grid as string[]).flatMap((row, rr) => [...row].map((ch, cc) => <span key={rr + ',' + cc} className={hl.has(`${rr},${cc}`) ? 'ok' : ''}>{ch}</span>))}
    </div>}
  </div>
}

// ================= Đoán chữ =================
export const hangDecode = (w: string) => { try { return [...atob(w ?? '')].reverse().join('') } catch { return '' } }
/** Chữ đã mở sẵn khi bắt đầu: chữ số + (tuỳ chọn) chữ cái đầu */
export const hangStart = (p: any) => (p.items ?? []).map((it: any) => {
  const w = hangDecode(it.w)
  return [...new Set([...(p.first && w ? [w[0]] : []), ...[...w].filter(ch => /[0-9]/.test(ch))])].join('')
})
const KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
export function HangmanPlay({ cls, data, answers, onChange, grade, solution, disabled }: PlayProps) {
  const items: any[] = data.items ?? []
  const max = data.max ?? 6
  const [i, setI] = useState(0)
  const ans: string[] = answers ?? []
  const word = hangDecode(items[i]?.w)
  const g = ans[i] ?? ''
  const letters = new Set([...word].filter(ch => ch !== ' '))
  const wrong = [...g].filter(ch => !letters.has(ch)).length
  const solved = [...letters].every(ch => g.includes(ch))
  const lost = wrong > max
  const r = grade?.results
  const done = (k: number) => { const w = hangDecode(items[k]?.w), gg = ans[k] ?? '', L = new Set([...w].filter(c => c !== ' '))
    return [...L].every(c => gg.includes(c)) || [...gg].filter(c => !L.has(c)).length > max }
  const lock = disabled || solved || lost || !!grade
  function guess(ch: string) { if (lock || g.includes(ch)) return; onChange(setAt(ans, i, g + ch)) }
  useEffect(() => {
    if (lock) return
    const k = (e: KeyboardEvent) => { const ch = e.key.toUpperCase(); if (/^[A-Z]$/.test(ch) && !(e.target as HTMLElement)?.closest?.('input,textarea')) guess(ch) }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  })
  const show = solved || lost || !!solution
  return <div className={cls}>
    <div className="aimg-qs">{items.map((_, k) => <button type="button" key={k} className={'chipbtn' + (k === i ? ' on' : '') + (r ? (r[k] ? ' ok' : ' bad') : done(k) ? ' done' : '')}
      onClick={() => setI(k)}>{k + 1}{r ? (r[k] ? ' ✓' : ' ✗') : ''}</button>)}</div>
    <div className="gm-head"><b>Từ {i + 1}/{items.length}</b><span className="gm-sp" /><span className="hm-lives" title="Số lần còn được đoán sai">Còn đoán sai
      {[...Array(max)].map((_, k) => <i key={k} className={k < max - wrong ? 'on' : ''} aria-hidden="true">♥</i>)}
      <b className={max - wrong <= 1 ? 'msg' : ''}>{Math.max(0, max - wrong)}/{max}</b></span></div>
    <p className="hm-clue"><b>Gợi ý</b> {items[i]?.clue}</p>
    <div className="hm-word">{[...word].map((ch, k) => ch === ' ' ? <span key={k} className="sp" />
      : <span key={k} className={!g.includes(ch) && show ? 'miss' : ''}>{g.includes(ch) || show ? ch : ''}</span>)}</div>
    {solved && <p className="hm-msg ok">Chính xác!</p>}
    {lost && <p className="hm-msg bad">Hết lượt đoán sai.</p>}
    <div className="hm-keys">{KEYS.map(k => <button type="button" key={k} disabled={lock || g.includes(k)}
      className={g.includes(k) ? (letters.has(k) ? 'ok' : 'bad') : ''} onClick={() => guess(k)}>{k}</button>)}</div>
    <div className="tools" style={{ justifyContent: 'center', marginTop: 8 }}>
      {i < items.length - 1 && <button type="button" className={solved || lost ? 'primary' : ''} onClick={() => setI(i + 1)}>{solved || lost ? 'Từ tiếp →' : 'Bỏ qua từ này'}</button>}
    </div>
  </div>
}

export function HangmanEdit({ value, onChange }: { value: any; onChange: (v: any) => void }) {
  const items: any[] = value.items ?? []
  const set = (i: number, patch: any) => onChange({ ...value, items: items.map((x, j) => j === i ? { ...x, ...patch } : x) })
  return <div className="acted">
    <small className="sub">Học sinh đoán chữ cái không dấu; từ nhiều tiếng thì hiện sẵn ô cách. 1–20 từ khoá.</small>
    {items.map((it, i) => <div className="addrow" key={i}>
      <input className="cw-word" value={it.word ?? ''} placeholder={`Từ khoá ${i + 1}`} onChange={e => set(i, { word: e.target.value })} />
      <input value={it.clue ?? ''} placeholder="Gợi ý" onChange={e => set(i, { clue: e.target.value })} />
      <small className="nw sub">{actWordSp(it.word ?? '') || '—'}</small>
      <button type="button" className="x" disabled={items.length <= 1} aria-label="Xoá từ khoá" onClick={() => onChange({ ...value, items: items.filter((_, j) => j !== i) })}>×</button>
    </div>)}
    {items.length < 20 && <button type="button" onClick={() => onChange({ ...value, items: [...items, { word: '', clue: '' }] })}>+ Thêm từ</button>}
    <div className="formgrid g3">
      <label className="field"><span>Số lần đoán sai tối đa</span><select value={value.max ?? 6} onChange={e => onChange({ ...value, max: Number(e.target.value) })}>
        {[3, 4, 5, 6, 7, 8, 10].map(x => <option key={x} value={x}>{x}</option>)}</select></label>
      <label className="checkline"><input type="checkbox" checked={!!value.first} onChange={e => onChange({ ...value, first: e.target.checked || undefined })} /> Mở sẵn chữ cái đầu</label>
    </div>
  </div>
}
