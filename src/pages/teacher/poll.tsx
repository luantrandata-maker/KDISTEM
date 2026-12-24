// Bình chọn / bảng ý tưởng (270, chốt 24/12). Không chấm điểm.
//  • Trong Dạy trên lớp: mỗi câu một trang (mã '<khối>:<câu>'); học sinh gửi qua poll_submit, giáo viên xem trực tiếp qua poll_results (3 giây một lần).
//  • Ngoài tiết (làm thử, tự học): là một phiếu điền bình thường, chỉ ghi nhận đã làm.
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'

export type PollType = 'one' | 'many' | 'scale' | 'ideas' | 'cloud'
export type PollItem = { id: string; type: PollType; q: string; options?: string[]; max?: number; anon?: boolean }
export const POLL_TYPES: [PollType, string][] = [['one', 'Bình chọn một ý'], ['many', 'Bình chọn nhiều ý'], ['scale', 'Thang điểm 1–5'], ['ideas', 'Bảng ý tưởng'], ['cloud', 'Đám mây từ khoá']]
export const pollLabel = (t: string) => POLL_TYPES.find(x => x[0] === t)?.[1] ?? ''
const uid = () => Math.random().toString(36).slice(2, 8)
const NOTE = ['#fef7c3', '#d1fadf', '#dbe7fb', '#fce7f6']
const toggle = (a: number[], i: number) => a.includes(i) ? a.filter(x => x !== i) : [...a, i].sort((x, y) => x - y)

// ---------- Soạn ----------
export function PollEdit({ value, onChange }: { value: any; onChange: (v: any) => void }) {
  const items: PollItem[] = value.items ?? []
  const set = (i: number, p: Partial<PollItem>) => onChange({ ...value, items: items.map((x, j) => j === i ? { ...x, ...p } : x) })
  const move = (i: number, d: number) => { const a = [...items], j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; onChange({ ...value, items: a }) }
  return <div className="acted">
    <small className="sub">Không chấm điểm. Dùng trong Dạy trên lớp: mỗi câu là một trang, học sinh gửi từ máy của mình, màn chiếu cập nhật ngay.</small>
    {items.map((it, i) => <div className="panel" key={it.id}>
      <div className="bar"><b>Câu {i + 1}</b><span className="tools">
        <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Đưa lên">↑</button>
        <button type="button" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label="Đưa xuống">↓</button>
        <button type="button" className="x" disabled={items.length <= 1} aria-label="Xoá câu" onClick={() => onChange({ ...value, items: items.filter((_, j) => j !== i) })}>×</button></span></div>
      <div className="formgrid g3">
        <label className="field"><span>Kiểu câu</span><select value={it.type} onChange={e => {
          const t = e.target.value as PollType
          set(i, { type: t, options: t === 'one' || t === 'many' ? (it.options?.length ? it.options : ['', '']) : undefined, max: t === 'ideas' || t === 'cloud' ? (it.max ?? (t === 'cloud' ? 1 : 3)) : undefined })
        }}>{POLL_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="field s2"><span>Câu hỏi</span><input value={it.q} onChange={e => set(i, { q: e.target.value })} /></label>
        {(it.type === 'one' || it.type === 'many') && <div className="wide poll-edopts">
          {(it.options ?? []).map((o, k) => <span key={k} className="addrow"><b className="aimg-no">{'ABCDEFGH'[k]}</b>
            <input value={o} placeholder={`Lựa chọn ${k + 1}`} onChange={e => set(i, { options: (it.options ?? []).map((x, j) => j === k ? e.target.value : x) })} />
            <button type="button" className="x" aria-label="Xoá lựa chọn" disabled={(it.options ?? []).length <= 2} onClick={() => set(i, { options: (it.options ?? []).filter((_, j) => j !== k) })}>×</button></span>)}
          {(it.options ?? []).length < 8 && <button type="button" onClick={() => set(i, { options: [...(it.options ?? []), ''] })}>+ Thêm lựa chọn</button>}
        </div>}
        {(it.type === 'ideas' || it.type === 'cloud') && <label className="field"><span>Mỗi em gửi tối đa</span><select value={it.max ?? 3} onChange={e => set(i, { max: Number(e.target.value) })}>
          {[1, 2, 3, 5].map(n => <option key={n} value={n}>{n} {it.type === 'cloud' ? 'từ' : 'ý'}</option>)}</select></label>}
        <label className="checkline"><input type="checkbox" checked={it.anon !== false} onChange={e => set(i, { anon: e.target.checked })} /> Ẩn tên người gửi trên màn chiếu</label>
      </div>
    </div>)}
    {items.length < 10 && <button type="button" onClick={() => onChange({ ...value, items: [...items, { id: uid(), type: 'one', q: '', options: ['', ''] }] })}>+ Thêm câu</button>}
  </div>
}

// ---------- Ô trả lời (dùng chung: làm thử và học sinh trong tiết) ----------
export function PollInput({ it, value, onChange, disabled }: { it: PollItem; value: any; onChange: (v: any) => void; disabled?: boolean }) {
  const opts = (it.options ?? []).filter(o => o?.trim())
  if (it.type === 'one') return <div className="voteopts">{opts.map((o, i) => <button type="button" key={i} disabled={disabled} className={value === i ? 'on' : ''} aria-pressed={value === i} onClick={() => onChange(i)}><b>{'ABCDEFGH'[i]}</b> {o}</button>)}</div>
  if (it.type === 'many') return <div className="voteopts">{opts.map((o, i) => { const on = Array.isArray(value) && value.includes(i)
    return <button type="button" key={i} disabled={disabled} className={on ? 'on' : ''} aria-pressed={on} onClick={() => onChange(toggle(Array.isArray(value) ? value : [], i))}><b>{on ? '✓' : 'ABCDEFGH'[i]}</b> {o}</button> })}</div>
  if (it.type === 'scale') return <div className="poll-scale">{[1, 2, 3, 4, 5].map(n => <button type="button" key={n} disabled={disabled} className={value === n ? 'on' : ''} aria-pressed={value === n} onClick={() => onChange(n)}>{n}</button>)}
    <small className="sub">1 = rất không đồng ý · 5 = rất đồng ý</small></div>
  return <IdeaBox it={it} value={Array.isArray(value) ? value : []} onChange={onChange} disabled={disabled} />
}
function IdeaBox({ it, value, onChange, disabled, onSend }: { it: PollItem; value: string[]; onChange: (v: string[]) => void; disabled?: boolean; onSend?: (t: string) => Promise<boolean> }) {
  const [t, setT] = useState('')
  const max = it.max ?? 3, left = max - value.length
  const send = async () => { const v = t.trim(); if (!v || left <= 0) return; if (onSend && !(await onSend(v))) return; onChange([...value, v]); setT('') }
  return <div className="poll-idea">
    <div className="addrow"><input value={t} maxLength={it.type === 'cloud' ? 40 : 200} disabled={disabled || left <= 0} placeholder={it.type === 'cloud' ? 'Một từ hoặc cụm từ ngắn' : 'Nhập ý của em…'}
      onChange={e => setT(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); send() } }} />
      <button type="button" className="primary" disabled={disabled || !t.trim() || left <= 0} onClick={send}>Gửi{left > 0 && max > 1 ? ` (còn ${left})` : ''}</button></div>
    {value.length > 0 && <div className="poll-mine">{value.map((v, i) => <span key={i} className="pill">{v}</span>)}</div>}
  </div>
}

/** Làm thử / tự học: mỗi câu một khối, câu trả lời giữ trong answers */
export function PollPlay({ cls, data, answers, onChange, disabled }: { cls: string; data: any; answers: any; onChange: (a: any) => void; disabled?: boolean }) {
  const items: PollItem[] = data.items ?? []
  const a: any[] = Array.isArray(answers) ? answers : items.map(() => null)
  return <ol className={cls}>{items.map((it, i) => <li key={it.id ?? i} className="actq">
    <div className="actqhead"><b>{it.q}</b><small className="sub">{pollLabel(it.type)}</small></div>
    <PollInput it={it} value={a[i]} disabled={disabled} onChange={v => { const n = [...a]; n[i] = v; onChange(n) }} />
  </li>)}</ol>
}

// ---------- Trong Dạy trên lớp ----------
type Res = { students: number; answers: { id: string; value: any; likes: number; liked: boolean; mine: boolean; name?: string | null }[] }
function useResults(sessionId: string, page: string, anon: boolean, on = true) {
  const [r, setR] = useState<Res | null>(null)
  useEffect(() => {
    if (!on) return
    let stop = false
    const tick = () => supabase.rpc('poll_results', { p_session: sessionId, p_page: page, p_anon: anon }).then(({ data }) => { if (!stop) setR(data as Res | null) })
    tick(); const h = setInterval(tick, 3000); return () => { stop = true; clearInterval(h) }
  }, [sessionId, page, anon, on])
  return [r, setR] as const
}
function Bars({ it, r }: { it: PollItem; r: Res }) {
  const n = it.type === 'scale' ? 5 : (it.options ?? []).length
  const cnt = [...Array(n)].map(() => 0)
  for (const a of r.answers) {
    if (it.type === 'many' && Array.isArray(a.value)) a.value.forEach((k: number) => { if (k < n) cnt[k]++ })
    else if (typeof a.value === 'number') { const k = it.type === 'scale' ? a.value - 1 : a.value; if (k >= 0 && k < n) cnt[k]++ }
  }
  const tot = Math.max(1, it.type === 'many' ? r.students : r.answers.length), top = Math.max(...cnt)
  const avg = it.type === 'scale' && r.answers.length ? (r.answers.reduce((s, a) => s + Number(a.value), 0) / r.answers.length).toFixed(1).replace('.', ',') : null
  return <div className="poll-bars">
    {avg && <p className="poll-avg">Trung bình <b>{avg}</b>/5</p>}
    {cnt.map((c, k) => <div key={k} className="poll-bar"><span>{it.type === 'scale' ? k + 1 : <><b>{'ABCDEFGH'[k]}</b> {it.options?.[k]}</>}</span>
      <i><em className={c === top && c > 0 ? 'top' : ''} style={{ width: Math.round(100 * c / tot) + '%' }} /></i><b>{Math.round(100 * c / tot)}%</b><small>{c}</small></div>)}
  </div>
}
function Notes({ r, onLike, teacher, anon }: { r: Res; onLike?: (id: string) => void; teacher?: boolean; anon?: boolean }) {
  const list = [...r.answers].sort((a, b) => b.likes - a.likes)
  return <div className="poll-notes">{list.map((a, k) => <div key={a.id} className="poll-note" style={{ background: NOTE[k % 4] }}>
    <span>{String(a.value)}</span>
    <small>{teacher && !anon && a.name ? a.name + ' · ' : ''}{onLike && !a.mine ? <button type="button" className={'poll-like' + (a.liked ? ' on' : '')} onClick={() => onLike(a.id)} aria-pressed={a.liked}>♥ {a.likes}</button> : <>♥ {a.likes}</>}</small></div>)}
    {!list.length && <p className="sub">Chưa có ý nào.</p>}</div>
}
function Cloud({ r }: { r: Res }) {
  const words = useMemo(() => {
    const m = new Map<string, { t: string; n: number }>()
    for (const a of r.answers) { const t = String(a.value).trim(), k = t.toLowerCase(); const x = m.get(k); if (x) x.n++; else m.set(k, { t, n: 1 }) }
    return [...m.values()].sort((a, b) => b.n - a.n).slice(0, 60)
  }, [r])
  const top = words[0]?.n ?? 1
  return <div className="poll-cloud">{words.map((w, i) => <span key={w.t} style={{ fontSize: `calc(${14 + 26 * w.n / top}px * var(--fz,1))`, opacity: .6 + .4 * w.n / top }} className={i % 3 === 0 ? 'c1' : i % 3 === 1 ? 'c2' : ''}>{w.t}</span>)}
    {!words.length && <p className="sub">Chưa có từ nào.</p>}</div>
}

export function PollResults({ it, r, teacher, onLike }: { it: PollItem; r: Res; teacher?: boolean; onLike?: (id: string) => void }) {
  if (it.type === 'ideas') return <Notes r={r} teacher={teacher} anon={it.anon !== false} onLike={onLike} />
  if (it.type === 'cloud') return <Cloud r={r} />
  return <Bars it={it} r={r} />
}

/** Màn chiếu của giáo viên cho một trang bình chọn */
export function PollBoard({ sessionId, page, it, joined, state, onState }: {
  sessionId: string; page: string; it: PollItem; joined: number; state: { locked?: boolean; hide?: boolean }; onState: (s: { locked?: boolean; hide?: boolean }) => void
}) {
  const [r] = useResults(sessionId, page, it.anon !== false)
  function csv() {
    if (!r) return
    const rows = [['Câu hỏi', it.q], [], ['Câu trả lời', 'Tim', ...(it.anon === false ? ['Học sinh'] : [])],
      ...r.answers.map(a => [it.type === 'one' ? it.options?.[a.value] ?? '' : it.type === 'many' ? (a.value as number[]).map(k => it.options?.[k]).join('; ') : String(a.value), String(a.likes), ...(it.anon === false ? [a.name ?? ''] : [])])]
    const blob = new Blob(['\ufeff' + rows.map(x => x.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' })
    const u = URL.createObjectURL(blob), el = document.createElement('a'); el.href = u; el.download = 'ket-qua-binh-chon.csv'; el.click(); URL.revokeObjectURL(u)
  }
  return <div className="slide poll-board">
    <span className="slidekind">{pollLabel(it.type)}</span>
    <div className="poll-head"><h2>{it.q}</h2><span className="pill active">{r?.students ?? 0}/{joined} em đã gửi</span></div>
    {state.hide ? <p className="poll-hidden">Kết quả đang ẩn</p> : r ? <PollResults it={it} r={r} teacher /> : <p className="sub">Đang tải…</p>}
    <div className="tools poll-ctl">
      <button type="button" onClick={() => onState({ ...state, hide: !state.hide })}>{state.hide ? 'Hiện kết quả' : 'Ẩn kết quả'}</button>
      <button type="button" className={state.locked ? 'on' : ''} onClick={() => onState({ ...state, locked: !state.locked })}>{state.locked ? 'Mở lại gửi' : 'Khoá gửi'}</button>
      <span className="gm-sp" /><button type="button" onClick={csv} disabled={!r?.answers.length}>Tải kết quả</button>
    </div>
  </div>
}

/** Màn học sinh cho một trang bình chọn */
export function PollAnswer({ sessionId, page, it, locked, peek }: { sessionId: string; page: string; it: PollItem; locked?: boolean; peek?: boolean }) {
  const [mine, setMine] = useState<{ id: string; value: any }[] | null>(null)
  const [err, setErr] = useState('')
  const [pick, setPick] = useState<any>(it.type === 'many' ? [] : null)
  useEffect(() => {
    setMine(null); setErr(''); setPick(it.type === 'many' ? [] : null)
    if (peek) { setMine([]); return }
    supabase.rpc('poll_mine', { p_session: sessionId, p_page: page }).then(({ data }) => {
      const m = (data as { id: string; value: any }[]) ?? []; setMine(m)
      if (m.length && ['one', 'many', 'scale'].includes(it.type)) setPick(m[0].value)
    })
  }, [sessionId, page])
  const ideas = it.type === 'ideas' || it.type === 'cloud'
  const [r, setR] = useResults(sessionId, page, true, it.type === 'ideas' && !peek)
  async function send(v: any) {
    setErr('')
    if (peek) { setMine(m => [...(m ?? []), { id: uid(), value: v }]); return true }
    const { data, error } = await supabase.rpc('poll_submit', { p_session: sessionId, p_page: page, p_type: it.type, p_value: v, p_max: it.max ?? 3 })
    if (error) { setErr(error.message); return false }
    setMine(data as any); return true
  }
  async function like(id: string) {
    const { data } = await supabase.rpc('poll_like', { p_answer: id })
    setR(x => x && { ...x, answers: x.answers.map(a => a.id === id ? { ...a, liked: !!data, likes: a.likes + (data ? 1 : -1) } : a) })
  }
  const sent = (mine ?? []).length > 0
  return <div className="panel votebox">
    <b>{it.q}</b>
    {locked && <p className="pill inactive">Thầy cô đã khoá gửi</p>}
    {ideas
      ? <IdeaBox it={it} value={(mine ?? []).map(m => String(m.value))} onChange={() => {}} disabled={locked || mine === null} onSend={send} />
      : <>
        <PollInput it={it} value={pick} disabled={locked || mine === null} onChange={v => { setPick(v); if (it.type !== 'many') send(v) }} />
        {it.type === 'many' && <div className="tools"><button type="button" className="primary" disabled={locked || !pick?.length} onClick={() => send(pick)}>{sent ? 'Gửi lại' : 'Gửi'}</button></div>}
        <small>{sent ? 'Đã gửi — em có thể đổi đến khi thầy cô khoá gửi.' : 'Chưa gửi.'}</small>
      </>}
    {err && <p className="msg">{err}</p>}
    {it.type === 'ideas' && r && r.answers.length > 0 && <><small className="sub">Ý của cả lớp · thả tim ý em thích</small><PollResults it={it} r={r} onLike={like} /></>}
  </div>
}
