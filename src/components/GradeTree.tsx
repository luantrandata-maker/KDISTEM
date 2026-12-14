// Cây nhóm theo Khối (chốt 14/12: bỏ tầng Cấp ở mọi bảng) đặt bên trái bảng (DataTable `aside`): đếm số dòng, bấm một mục để lọc bảng.
// Dòng dạy từ 2 khối trở lên trong cùng một cấp vào "Liên khối"; trải nhiều cấp vào "Liên cấp"; chưa có khối vào "Chưa rõ khối".
// `flat` (09/12): cây chỉ có Khối, không có tầng Cấp; dòng nhiều khối (cùng hoặc khác cấp) vào một mục "Liên khối".
import { useState, type ReactNode } from 'react'
import { useEduLevels, gradeName, type EduLevel } from '../lib/eduLevels'
import { TreeHead } from './TreeHead'
import type { TreeOut } from './DataTable'

const levelOf = (lv: EduLevel[], g: number) => lv.find(l => g >= l.grade_from && g <= l.grade_to)?.code ?? null

/** Nhóm của một dòng: ['lv', khoá]. Khoá: g:6 · multi:thcs · cross · none */
function bucket(lv: EduLevel[], gs: number[], flat?: boolean): [string | null, string] {
  const u = [...new Set(gs)]
  if (!u.length) return [null, 'none']
  if (flat) return [null, u.length === 1 ? 'g:' + u[0] : 'multi']
  const ls = [...new Set(u.map(g => levelOf(lv, g)))]
  if (ls.length > 1 || !ls[0]) return [null, u.length === 1 ? 'none' : 'cross']
  return [ls[0], u.length === 1 ? 'g:' + u[0] : 'multi:' + ls[0]]
}

export type GradeSel = ReturnType<typeof useGradeSel>
/** Trạng thái cây (mục đang chọn, cấp đang mở): gọi ở đầu component, trước các lệnh return sớm */
export function useGradeSel(id: string, flat?: boolean) {
  const { all } = useEduLevels()
  const key = 'gt:' + id
  // Cây chỉ Khối (chốt 14/12): mục đã lưu theo kiểu Cấp › Khối cũ thì đổi sang mục tương ứng
  const norm = (k: string) => k.startsWith('lv:') ? 'all' : k.startsWith('multi:') || k === 'cross' ? 'multi' : k
  const [sel, setSelS] = useState(() => { try { return norm(localStorage.getItem(key) ?? 'all') } catch { return 'all' } })
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const setSel = (k: string) => { setSelS(k); try { localStorage.setItem(key, k) } catch { /* chỉ trong phiên */ } }
  void flat   // mọi cây đều chỉ Khối (chốt 14/12), tham số giữ cho các chỗ gọi cũ
  return { all, sel, setSel, open, setOpen, flat: true }
}

/** Cây nhóm theo khối cho một bảng. `filter` lọc dòng theo mục đang chọn; `tree` đặt vào `aside` của DataTable. */
export function useGradeTree<T>(id: string, rows: T[], gradesOf: (r: T) => number[], unit?: string, flat?: boolean) {
  return gradeTree(useGradeSel(id, flat), rows, gradesOf, unit)
}

/** Dựng cây từ trạng thái `useGradeSel` (dùng khi danh sách dòng chỉ có sau các lệnh return sớm).
 *  `table` đưa vào `tree` của DataTable để cây đếm theo Lọc theo cột / ô tìm của bảng. `base`: toàn bộ dòng (khi `rows` đã lọc). */
export function gradeTree<T>(st: GradeSel, rows: T[], gradesOf: (r: T) => number[], unit = 'mục', base?: T[]): { tree: ReactNode; filter: (rs: T[]) => T[]; sel: string; table: (shown: T[], all: T[]) => TreeOut<T> } {
  const { all, sel, setSel, open, setOpen, flat } = st

  const b = (r: T) => bucket(all, gradesOf(r), flat)
  const cnt = new Map<string, number>()
  const add = (k: string) => cnt.set(k, (cnt.get(k) ?? 0) + 1)
  rows.forEach(r => { const [l, k] = b(r); add(k); if (l) add('lv:' + l) })
  const n = (k: string) => cnt.get(k) ?? 0

  const match = (r: T) => {
    if (sel === 'all') return true
    const [l, k] = b(r)
    return sel.startsWith('lv:') ? 'lv:' + l === sel : k === sel
  }
  // Mục đang chọn không còn dòng nào (dữ liệu đổi) thì coi như Tất cả. Khi bảng đang lọc (`base`), mục chọn vẫn giữ dù đếm 0.
  const live = sel === 'all' || (base ? base.some(r => { const [l, k] = b(r); return k === sel || 'lv:' + l === sel }) : n(sel) > 0)
  const filter = (rs: T[]) => live ? rs.filter(match) : rs
  const cur = live ? sel : 'all'

  const lvName = (c: string) => all.find(l => l.code === c)?.name ?? c
  const gPath = (g: number) => { const lc = levelOf(all, g); return (lc ? lvName(lc) + ' › ' : '') + gradeName(g) }
  /** Đường dẫn của một mục, để hiện "đang xem" và chú thích khi rê chuột */
  const pathOf = (k: string): string => k === 'all' ? 'Tất cả' : k.startsWith('lv:') ? lvName(k.slice(3))
    : k.startsWith('g:') ? gPath(Number(k.slice(2)))
    : k === 'multi' ? 'Liên khối' : k.startsWith('multi:') ? lvName(k.slice(6)) + ' › Liên khối' : k === 'cross' ? 'Liên cấp' : 'Chưa rõ khối'
  const item = (k: string, label: ReactNode, cls = '', onPick?: () => void) => {
    const c = k === 'all' ? rows.length : n(k)
    return <button type="button" key={k} className={'gtitem ' + cls + (cur === k ? ' on' : '')} title={`${pathOf(k)}: ${c} ${unit}`}
      aria-pressed={cur === k} onClick={() => { setSel(k); onPick?.() }}><span className="gtlbl">{label}</span><span className="gtcnt">{c}</span></button>
  }

  // Nhánh không còn dòng nào thì ẩn, trừ mục đang chọn
  const has = (k: string) => n(k) > 0 || cur === k
  const table = (shown: T[], allRows: T[]): TreeOut<T> => { const t = gradeTree(st, shown, gradesOf, unit, allRows); return { aside: t.tree, keep: r => t.filter([r]).length > 0 } }
  if (flat) {
    // Chỉ Khối: các khối có dòng (hoặc đang chọn), xếp theo số khối; mầm non (số âm) đứng trước
    const gs = [...new Set([...cnt.keys(), cur].filter(k => k.startsWith('g:')).map(k => Number(k.slice(2))))].sort((a, b) => a - b)
    const tree = <nav className="gtree" aria-label="Nhóm theo khối">
      <TreeHead title="Khối" />
      {item('all', 'Tất cả')}
      {gs.map(g => item('g:' + g, gradeName(g)))}
      {has('multi') && item('multi', 'Liên khối')}
      {has('none') && item('none', 'Chưa rõ khối', 'gtnone')}
    </nav>
    return { tree, filter, sel: cur, table }
  }
  const lvs = all.filter(l => has('lv:' + l.code) || cur.endsWith(':' + l.code) || (cur.startsWith('g:') && levelOf(all, Number(cur.slice(2))) === l.code))
  const tree = <nav className="gtree" aria-label="Nhóm theo khối">
    <TreeHead title="Cấp › Khối" />
    {item('all', 'Tất cả')}
    {lvs.map(l => {
      const k = 'lv:' + l.code
      const inside = cur === k || cur.endsWith(':' + l.code) || (cur.startsWith('g:') && levelOf(all, Number(cur.slice(2))) === l.code)
      const isOpen = open[l.code] ?? inside
      const gs: number[] = []
      for (let g = l.grade_from; g <= l.grade_to; g++) if (g !== 0 && has('g:' + g)) gs.push(g)
      return <div key={l.code} className="gtlv">
        <div className="gtrow">
          <button type="button" className="gtcaret" aria-expanded={isOpen} aria-label={(isOpen ? 'Thu gọn ' : 'Mở ') + l.name}
            onClick={() => setOpen({ ...open, [l.code]: !isOpen })}>{isOpen ? '▾' : '▸'}</button>
          {item(k, l.name, '', () => setOpen({ ...open, [l.code]: true }))}
        </div>
        {isOpen && <div className="gtsub">
          {gs.map(g => item('g:' + g, gradeName(g)))}
          {has('multi:' + l.code) && item('multi:' + l.code, 'Liên khối')}
        </div>}
      </div>
    })}
    {has('cross') && item('cross', 'Liên cấp')}
    {has('none') && item('none', 'Chưa rõ khối', 'gtnone')}
  </nav>
  return { tree, filter, sel: cur, table }
}
