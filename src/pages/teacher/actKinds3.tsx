// Ai là triệu phú (269, chốt 24/12): câu từ dễ đến khó, quyền trợ giúp 50:50 + Đổi câu hỏi, mốc an toàn.
// Đáp án mã hoá nhẹ trong đề để báo đúng / sai ngay (k = 'q' + (đáp án + n·3) mod 4); CSDL chấm lại (activity_grade).
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { supabase } from '../../lib/supabase'
import type { Grade } from './activity'
import { BankPick } from '../../components/QuestionPicker'
import { audFits, type Question } from '../elearning/common'

type PlayProps = { cls: string; data: any; answers: any; onChange: (a: any) => void; grade?: Grade | null; solution?: any | null; disabled?: boolean }
const keyOf = (k: string, n: number) => { try { const v = Number(atob(k).slice(1)); return ((v - n * 3) % 4 + 4) % 4 } catch { return -2 } }
export const milEmpty = () => ({ picks: [], swap: null, used: [] })

export function MillionairePlay({ cls, data, answers, onChange, grade, solution, disabled }: PlayProps) {
  const items: any[] = data.items ?? []
  const n = items.length
  const a = answers && typeof answers === 'object' && !Array.isArray(answers) ? answers : milEmpty()
  const picks: number[] = a.picks ?? []
  const used: string[] = a.used ?? []
  const safe: number[] = (data.safe ?? []).map(Number)
  const qAt = (i: number) => (i === a.swap && data.spare ? { ...data.spare, n: 99 } : { ...items[i], n: i })
  const right = (i: number) => keyOf(qAt(i).k, qAt(i).n)
  const lastWrong = picks.length > 0 && picks[picks.length - 1] !== right(picks.length - 1)
  const over = lastWrong || picks.length >= n || !!a.stop || !!grade || !!disabled
  const cur = Math.min(picks.length, n - 1)
  const q = qAt(over ? Math.max(0, picks.length - 1) : cur)
  const [sel, setSel] = useState<number | null>(null)
  const [hidden, setHidden] = useState<number[]>([])
  useEffect(() => { setSel(null); setHidden([]) }, [picks.length, a.swap])
  const sec = data.seconds ?? 30
  const [left, setLeft] = useState<number>(sec)
  useEffect(() => { setLeft(sec) }, [picks.length, a.swap, sec])
  useEffect(() => {
    if (!sec || over) return
    if (left <= 0) { onChange({ ...a, picks: [...picks, -1] }); return }
    const t = setTimeout(() => setLeft(l => l - 1), 1000); return () => clearTimeout(t)
  }, [left, over, sec])
  const ok = picks.filter((p, i) => p === right(i)).length
  const kept = lastWrong ? Math.max(0, ...safe.filter(s => s + 1 <= ok).map(s => s + 1)) : ok
  const lock = () => { if (sel == null || over) return; onChange({ ...a, picks: [...picks, sel] }) }
  function fifty() {
    if (over || used.includes('5050')) return
    const r = right(cur), wrong = [0, 1, 2, 3].filter(x => x !== r).sort(() => Math.random() - .5).slice(0, 2)
    setHidden(wrong); if (sel != null && wrong.includes(sel)) setSel(null)
    onChange({ ...a, used: [...used, '5050'] })
  }
  const swap = () => { if (over || used.includes('swap') || !data.spare) return; onChange({ ...a, swap: cur, used: [...used, 'swap'] }) }
  const life = data.lifelines ?? ['5050', 'swap']
  const shownIdx = over ? Math.max(0, picks.length - 1) : cur
  const showRight = over || !!solution
  return <div className={cls}>
    <div className="mil">
      <div className="mil-main">
        <div className="gm-head"><b>Câu {shownIdx + 1}/{n}</b><span className="gm-sp" />
          {!!sec && !over && <span className={'mil-timer' + (left <= 5 ? ' low' : '')} role="timer" aria-label={`Còn ${left} giây`}
            style={{ '--p': `${Math.max(0, left) / sec * 360}deg` } as CSSProperties}><span>{left}</span></span>}</div>
        <div className="mil-q">{q.q}</div>
        <div className="mil-opts">
          {(q.options ?? []).map((o: string, k: number) => {
            const picked = over ? picks[shownIdx] === k : sel === k
            const st = showRight && k === right(shownIdx) ? ' ok' : over && picked ? ' bad' : picked ? ' on' : ''
            return <button type="button" key={k} className={'mil-opt' + st} disabled={over || hidden.includes(k)}
              onClick={() => setSel(k)}><b>{'ABCD'[k]}.</b> {hidden.includes(k) ? '—' : o}</button>
          })}
        </div>
        {!over && <div className="tools mil-life">
          {life.includes('5050') && <button type="button" className="chipbtn" disabled={used.includes('5050')} onClick={fifty}>50:50</button>}
          {life.includes('swap') && data.spare && <button type="button" className="chipbtn" disabled={used.includes('swap')} onClick={swap}>↻ Đổi câu hỏi</button>}
          <span className="gm-sp" />
          <button type="button" className="primary" disabled={sel == null} onClick={lock}>Chốt đáp án</button>
          {picks.length > 0 && <button type="button" onClick={() => onChange({ ...a, stop: true })}>Dừng cuộc chơi</button>}
        </div>}
        {over && <p className={'mil-end' + (lastWrong ? ' bad' : ' ok')}>
          {picks.length >= n && !lastWrong ? `Xuất sắc! Em trả lời đúng cả ${n} câu.`
            : lastWrong ? (picks[picks.length - 1] === -1 ? 'Hết giờ. ' : 'Chưa đúng. ') + `Em giữ được ${kept}/${n} câu (mốc an toàn).`
            : `Em dừng cuộc chơi, giữ ${ok}/${n} câu.`}</p>}
      </div>
      <ol className="mil-ladder" reversed>
        {items.map((_, i) => n - 1 - i).map(i => <li key={i} className={(i === shownIdx ? 'cur' : '') + (i < picks.length && picks[i] === right(i) ? ' done' : '') + (safe.includes(i) ? ' safe' : '')}>
          <span>{i + 1}</span>{safe.includes(i) ? <small>Mốc an toàn</small> : <em aria-hidden="true">★</em>}</li>)}
      </ol>
    </div>
  </div>
}

function QEdit({ it, onSet, label }: { it: any; onSet: (p: any) => void; label: string }) {
  return <>
    <label className="field wide"><span>{label}</span><input value={it.q ?? ''} onChange={e => onSet({ q: e.target.value })} /></label>
    <div className="mil-edopts wide">{[0, 1, 2, 3].map(k => <label key={k} className={'checkline' + (it.answer === k ? ' on' : '')}>
      <input type="radio" checked={it.answer === k} onChange={() => onSet({ answer: k })} aria-label={`Đáp án đúng ${'ABCD'[k]}`} />
      <b>{'ABCD'[k]}</b><input value={it.options?.[k] ?? ''} onChange={e => { const o = [...(it.options ?? ['', '', '', ''])]; o[k] = e.target.value; onSet({ options: o }) }} /></label>)}</div>
  </>
}

export function MillionaireEdit({ value, onChange }: { value: any; onChange: (v: any) => void }) {
  const items: any[] = value.items ?? []
  const safe: number[] = value.safe ?? []
  const life: string[] = value.lifelines ?? ['5050', 'swap']
  const set = (i: number, patch: any) => onChange({ ...value, items: items.map((x, j) => j === i ? { ...x, ...patch } : x) })
  const move = (i: number, d: number) => { const a = [...items], j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; onChange({ ...value, items: a }) }
  const [bank, setBank] = useState<Question[] | null>(null)
  const [pick, setPick] = useState(false)
  useEffect(() => {
    if (!pick || bank) return
    supabase.from('question_bank').select('*').eq('kind', 'single').neq('status', 'retired').limit(3000)
      .then(({ data }) => setBank(((data as Question[]) ?? []).filter(b => audFits(b.audience, 'student') && (b.options ?? []).length === 4)))
  }, [pick])
  const byId = useMemo(() => new Map((bank ?? []).map(b => [b.id, b])), [bank])
  const LV: Record<string, number> = { nhan_biet: 0, thong_hieu: 1, van_dung: 2, van_dung_cao: 3 }
  return <div className="acted">
    <small className="sub">5–15 câu, xếp từ dễ đến khó; mỗi câu đủ 4 lựa chọn, chọn ô tròn ở đáp án đúng. Tick "Mốc an toàn" ở câu mà học sinh trả lời đúng thì sai về sau vẫn giữ điểm tới đó.</small>
    {items.map((it, i) => <div className="panel" key={i}>
      <div className="bar"><b>Câu {i + 1}</b>
        <label className="checkline"><input type="checkbox" checked={safe.includes(i)} onChange={e => onChange({ ...value, safe: e.target.checked ? [...safe, i].sort((a, b) => a - b) : safe.filter(x => x !== i) })} /> Mốc an toàn</label>
        <span className="tools">
          <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Đưa lên">↑</button>
          <button type="button" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label="Đưa xuống">↓</button>
          <button type="button" className="x" disabled={items.length <= 5} aria-label="Xoá câu" onClick={() => onChange({ ...value, items: items.filter((_, j) => j !== i), safe: safe.filter(x => x !== i).map(x => x > i ? x - 1 : x) })}>×</button></span></div>
      <div className="formgrid g3"><QEdit it={it} label="Câu hỏi" onSet={p => set(i, p)} /></div>
    </div>)}
    <div className="tools">
      {items.length < 15 && <button type="button" onClick={() => onChange({ ...value, items: [...items, { q: '', options: ['', '', '', ''], answer: 0 }] })}>+ Thêm câu</button>}
      {items.length < 15 && <button type="button" onClick={() => setPick(true)}>Chọn từ ngân hàng câu hỏi</button>}
    </div>
    <div className="panel">
      <div className="bar"><b>Câu dự phòng cho "Đổi câu hỏi"</b>{value.spare
        ? <button type="button" className="x" aria-label="Bỏ câu dự phòng" onClick={() => onChange({ ...value, spare: null })}>×</button>
        : <button type="button" onClick={() => onChange({ ...value, spare: { q: '', options: ['', '', '', ''], answer: 0 } })}>+ Thêm câu dự phòng</button>}</div>
      {value.spare ? <div className="formgrid g3"><QEdit it={value.spare} label="Câu dự phòng" onSet={p => onChange({ ...value, spare: { ...value.spare, ...p } })} /></div>
        : <small className="sub">Chưa có câu dự phòng thì không có quyền Đổi câu hỏi.</small>}
    </div>
    <div className="formgrid g3">
      <label className="field"><span>Thời gian mỗi câu</span><select value={value.seconds ?? 30} onChange={e => onChange({ ...value, seconds: Number(e.target.value) })}>
        {[[0, 'Không giới hạn'], [15, '15 giây'], [30, '30 giây'], [45, '45 giây'], [60, '1 phút'], [120, '2 phút']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label className="checkline"><input type="checkbox" checked={life.includes('5050')} onChange={e => onChange({ ...value, lifelines: e.target.checked ? [...life, '5050'] : life.filter(x => x !== '5050') })} /> Quyền 50:50</label>
      <label className="checkline"><input type="checkbox" checked={life.includes('swap')} onChange={e => onChange({ ...value, lifelines: e.target.checked ? [...life, 'swap'] : life.filter(x => x !== 'swap') })} /> Quyền Đổi câu hỏi</label>
    </div>
    {pick && bank && <BankPick bank={bank} chosen={[]} subjects={[]} grades={[]} topic="" onClose={() => setPick(false)}
      onAdd={ids => {
        const add = ids.map(id => byId.get(id)!).filter(Boolean).sort((x, y) => (LV[x.level] ?? 1) - (LV[y.level] ?? 1))
          .map(b => ({ q: b.stem, options: b.options.slice(0, 4), answer: b.answer?.[0] ?? 0 }))
        onChange({ ...value, items: [...items, ...add].slice(0, 15) }); setPick(false)
      }} />}
  </div>
}
