// Xếp ô chữ và bảng tìm từ cho hoạt động đợt 2 (268, chốt 24/12). Chạy ở trình soạn, kết quả lưu vào nội dung;
// CSDL chỉ kiểm tra (activity_problem) và chấm (activity_grade).

/** Bỏ dấu, viết hoa, chỉ giữ A–Z 0–9 (giống act_word trong CSDL) */
export const actWord = (t: string) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'D').toUpperCase().replace(/[^A-Z0-9]/g, '')
/** Như actWord nhưng giữ một khoảng trắng giữa các tiếng (đoán chữ) */
export const actWordSp = (t: string) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'D').toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/ +/g, ' ').trim()

export type CrossPlace = { i: number; r: number; c: number; d: 'a' | 'd'; n: number }
export type CrossLayout = { rows: number; cols: number; place: CrossPlace[] }

/** Xếp ô chữ: thử nhiều thứ tự, chọn cách xếp được nhiều từ nhất rồi khung nhỏ nhất */
export function layoutCrossword(words: string[], tries = 40): CrossLayout {
  const W = words.map(actWord)
  const idx = W.map((_, i) => i).filter(i => W[i].length >= 2)
  let best: { pl: Omit<CrossPlace, 'n'>[]; area: number } | null = null
  for (let t = 0; t < tries; t++) {
    const order = [...idx].sort((a, b) => W[b].length - W[a].length)
    if (t > 0) for (let k = order.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [order[k], order[j]] = [order[j], order[k]] }
    if (t > 0 && t % 2 === 0) order.sort((a, b) => W[b].length - W[a].length + (Math.random() - .5) * 3)
    const res = tryLayout(order, W)
    const area = bbox(res, W).area
    if (!best || res.length > best.pl.length || (res.length === best.pl.length && area < best.area)) best = { pl: res, area }
    if (best.pl.length === idx.length && t > 12) break
  }
  const pl = best?.pl ?? []
  const b = bbox(pl, W)
  const shifted = pl.map(p => ({ ...p, r: p.r - b.r0, c: p.c - b.c0 }))
  // Đánh số theo ô bắt đầu (trên → dưới, trái → phải); ngang và dọc chung ô thì chung số
  const starts = [...new Set(shifted.map(p => p.r * 1000 + p.c))].sort((a, b) => a - b)
  const place = shifted.map(p => ({ ...p, n: starts.indexOf(p.r * 1000 + p.c) + 1 }))
    .sort((a, b) => a.n - b.n || (a.d === 'a' ? -1 : 1))
  return { rows: b.rows, cols: b.cols, place }
}
function bbox(pl: Omit<CrossPlace, 'n'>[], W: string[]) {
  if (!pl.length) return { r0: 0, c0: 0, rows: 0, cols: 0, area: 0 }
  let r0 = 1e9, c0 = 1e9, r1 = -1e9, c1 = -1e9
  for (const p of pl) {
    const L = W[p.i].length
    r0 = Math.min(r0, p.r); c0 = Math.min(c0, p.c)
    r1 = Math.max(r1, p.d === 'd' ? p.r + L - 1 : p.r); c1 = Math.max(c1, p.d === 'a' ? p.c + L - 1 : p.c)
  }
  const rows = r1 - r0 + 1, cols = c1 - c0 + 1
  return { r0, c0, rows, cols, area: rows * cols + Math.abs(rows - cols) * 2 }
}
function tryLayout(order: number[], W: string[]) {
  const grid = new Map<string, string>()
  const key = (r: number, c: number) => r + ',' + c
  const pl: Omit<CrossPlace, 'n'>[] = []
  const put = (i: number, r: number, c: number, d: 'a' | 'd') => {
    for (let k = 0; k < W[i].length; k++) grid.set(key(d === 'd' ? r + k : r, d === 'd' ? c : c + k), W[i][k])
    pl.push({ i, r, c, d })
  }
  const fits = (w: string, r: number, c: number, d: 'a' | 'd') => {
    const dr = d === 'd' ? 1 : 0, dc = d === 'a' ? 1 : 0
    if (grid.has(key(r - dr, c - dc)) || grid.has(key(r + dr * w.length, c + dc * w.length))) return -1
    let cross = 0
    for (let k = 0; k < w.length; k++) {
      const rr = r + dr * k, cc = c + dc * k, g = grid.get(key(rr, cc))
      if (g) { if (g !== w[k]) return -1; cross++; continue }
      // Ô mới không được nằm sát chữ của từ khác theo hướng vuông góc
      if (grid.has(key(rr + dc, cc + dr)) || grid.has(key(rr - dc, cc - dr))) return -1
    }
    return cross
  }
  for (const i of order) {
    const w = W[i]
    if (!pl.length) { put(i, 0, 0, 'a'); continue }
    let cand: { r: number; c: number; d: 'a' | 'd'; s: number } | null = null
    for (const p of pl) {
      const pw = W[p.i]
      for (let k = 0; k < pw.length; k++) for (let j = 0; j < w.length; j++) {
        if (pw[k] !== w[j]) continue
        const d: 'a' | 'd' = p.d === 'a' ? 'd' : 'a'
        const r = p.d === 'a' ? p.r - j : p.r + k, c = p.d === 'a' ? p.c + k : p.c - j
        const x = fits(w, r, c, d)
        if (x < 1) continue
        const s = x * 10 - bbox([...pl, { i, r, c, d }], W).area / 10 + Math.random()
        if (!cand || s > cand.s) cand = { r, c, d, s }
      }
    }
    if (cand) put(i, cand.r, cand.c, cand.d)
  }
  return pl
}

export type WsPlace = { i: number; r: number; c: number; dr: number; dc: number; len: number }
const FILL = 'AAABCDEEGHIIKLMNNOOPQRSTTUUVXY'
/** Giấu từ vào bảng n × n; dirs: 'hv' (ngang, dọc) hoặc 'hvd' (thêm chéo); rev: cho đọc ngược */
export function layoutWordSearch(words: string[], n: number, dirs: string, rev: boolean): { grid: string[]; places: WsPlace[]; missed: number } {
  const W = words.map(actWord)
  let best: { grid: string[]; places: WsPlace[]; missed: number } | null = null
  for (let t = 0; t < 30 && (!best || best.missed); t++) {
    const g: (string | null)[][] = [...Array(n)].map(() => Array(n).fill(null))
    const D: [number, number][] = [[0, 1], [1, 0], ...(dirs.includes('d') ? [[1, 1], [-1, 1]] as [number, number][] : [])]
    const all = rev ? [...D, ...D.map(([a, b]) => [-a, -b] as [number, number])] : D
    const places: WsPlace[] = []
    let missed = 0
    const order = W.map((_, i) => i).sort((a, b) => W[b].length - W[a].length)
    for (const i of order) {
      const w = W[i]
      if (w.length < 2 || w.length > n) { missed++; continue }
      let ok = false
      for (let k = 0; k < 300 && !ok; k++) {
        const [dr, dc] = all[Math.floor(Math.random() * all.length)]
        const r = Math.floor(Math.random() * n), c = Math.floor(Math.random() * n)
        const er = r + dr * (w.length - 1), ec = c + dc * (w.length - 1)
        if (er < 0 || er >= n || ec < 0 || ec >= n) continue
        let fit = true
        for (let j = 0; j < w.length; j++) { const x = g[r + dr * j][c + dc * j]; if (x && x !== w[j]) { fit = false; break } }
        if (!fit) continue
        for (let j = 0; j < w.length; j++) g[r + dr * j][c + dc * j] = w[j]
        places.push({ i, r, c, dr, dc, len: w.length }); ok = true
      }
      if (!ok) missed++
    }
    const grid = g.map(row => row.map(x => x ?? FILL[Math.floor(Math.random() * FILL.length)]).join(''))
    if (!best || missed < best.missed) best = { grid, places: places.sort((a, b) => a.i - b.i), missed }
  }
  return best!
}
