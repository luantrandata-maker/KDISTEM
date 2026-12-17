// Bài làm của em (231, chốt 17/12): chụp ảnh / chọn tệp rồi nộp, sửa được tới khi thầy cô chấm hoặc đóng bài; chấm xong xem điểm, nhận xét.
// Dùng chung ở màn Chủ đề (phiếu học tập đã giao) và màn Bài tập.
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Icon } from '../../components/Icon'
import { useLeaveGuard } from '../../lib/leaveGuard'
import { MAX_WORK_FILES, WORK_ACCEPT, fmtScore, isLate, isPdf, prepWorkFile, removeWorkFiles, uploadWorkFile, workFileUrls, type WorkFile } from '../../lib/workFiles'
import { fmtDateTime } from '../teacher/common'
import type { Me } from './common'
import type { Assign, Sub } from './Assignments'

type Item = { key: string; url?: string; saved?: WorkFile; file?: File; name: string; pdf: boolean }
const asItem = (f: WorkFile, url?: string): Item => ({ key: f.path, url, saved: f, name: f.name, pdf: isPdf(f) })

/** Các ảnh / PDF của một bài nộp; onRemove có thì hiện nút gỡ, không thì đánh số */
function Thumbs({ items, onRemove }: { items: Item[]; onRemove?: (key: string) => void }) {
  return <div className="wkthumbs">{items.map((f, n) => <div key={f.key} className="wkthumb">
    <a href={f.url} target="_blank" rel="noopener noreferrer" title={f.name} aria-label={`Mở ${f.pdf ? 'tệp' : 'ảnh'} ${n + 1}: ${f.name}`}>
      {f.pdf || !f.url ? <span className="wkpdf"><Icon n="fileText" size={26} /><small>{f.name}</small></span> : <img src={f.url} alt={`Ảnh ${n + 1}`} />}</a>
    {onRemove ? <button type="button" className="wkx" aria-label={`Gỡ ${f.name}`} title="Gỡ" onClick={() => onRemove(f.key)}><Icon n="x" size={14} /></button> : <i className="wkno">{n + 1}</i>}
  </div>)}</div>
}

export function SubmitWork({ a, sub, me, orgId, link, onDone }: { a: Assign; sub?: Sub; me: Me; orgId: string | null; onDone: () => Promise<void> | void
  /** Có ô dán đường dẫn (màn Bài tập: video, tệp lớn trên Drive) */
  link?: boolean }) {
  const graded = sub?.status === 'graded', returned = sub?.status === 'returned', open = a.status === 'open'
  const group = a.group_mode ? me.groups[0] : undefined
  const [editing, setEditing] = useState(false)
  const [items, setItems] = useState<Item[]>([])
  const [text, setText] = useState(''), [url, setUrl] = useState('')
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(''), [err, setErr] = useState('')
  const cam = useRef<HTMLInputElement>(null), pick = useRef<HTMLInputElement>(null)
  const [touch] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(pointer:coarse)').matches)
  useLeaveGuard(dirty)
  const local = useRef<string[]>([])   // ảnh mới chọn (blob:) thu hồi khi rời màn
  useEffect(() => () => local.current.forEach(u => URL.revokeObjectURL(u)), [])
  // Tải lại sau khi nộp / đổi bài: về đúng nội dung đã nộp
  useEffect(() => {
    let off = false
    const fs = sub?.files ?? []
    setItems(fs.map(f => asItem(f))); setText(sub?.content ?? ''); setUrl(sub?.attachment_url ?? ''); setDirty(false); setEditing(false); setErr('')
    if (fs.length) workFileUrls(fs).then(m => { if (!off) setItems(l => l.map(x => x.saved ? { ...x, url: m[x.key] } : x)) })
    return () => { off = true }
  }, [a.id, sub?.id, sub?.status, sub?.submitted_at, sub?.resubmitted_at])

  async function add(list: FileList | null) {
    if (!list?.length) return
    setErr('')
    const got = Array.from(list), room = MAX_WORK_FILES - items.length, bad: string[] = [], ok: Item[] = []
    setBusy('Đang đọc ảnh…')
    for (const f of got.slice(0, Math.max(0, room))) try {
      const p = await prepWorkFile(f), u = URL.createObjectURL(p); local.current.push(u)
      ok.push({ key: crypto.randomUUID(), url: u, file: p, name: p.name, pdf: isPdf({ mime: p.type, name: p.name }) })
    } catch (e) { bad.push((e as Error).message) }
    if (got.length > room) bad.push(`Mỗi bài nộp tối đa ${MAX_WORK_FILES} tệp.`)
    setBusy(''); setErr(bad.join(' ')); if (ok.length) { setItems(l => [...l, ...ok]); setDirty(true) }
  }

  async function submit() {
    if (busy) return
    if (!items.length && !text.trim() && !url.trim()) return setErr('Em chụp ảnh bài làm hoặc chọn tệp trước khi nộp.')
    if (url.trim() && !/^https?:\/\//i.test(url.trim())) return setErr('Đường dẫn phải bắt đầu bằng http:// hoặc https://')
    if (a.group_mode && !group) return setErr('Em chưa thuộc nhóm nào. Em báo thầy cô chia nhóm nhé.')
    const owner = group?.id ?? me.id, fresh = items.filter(i => i.file), up: WorkFile[] = []
    setErr('')
    try {
      const files: WorkFile[] = []
      for (const i of items) {
        if (i.saved) { files.push(i.saved); continue }
        setBusy(`Đang tải ${up.length + 1}/${fresh.length}…`)
        const w = await uploadWorkFile(`${orgId}/${a.id}/${owner}`, i.file!); up.push(w); files.push(w)
      }
      setBusy('Đang nộp…')
      const body = { files, content: text.trim() || null, attachment_url: url.trim() || null }
      const { data, error } = sub ? await supabase.from('submissions').update(body).eq('id', sub.id).select('id')
        : await supabase.from('submissions').insert({ ...body, org_id: orgId, assignment_id: a.id, ...(group ? { group_id: group.id } : { student_id: me.id }) }).select('id')
      if (error || !data?.length) {
        if (error?.code === '23505') { await removeWorkFiles(up.map(f => f.path)); up.length = 0; setBusy(''); setDirty(false); await onDone(); return setErr('Bạn cùng nhóm vừa nộp bài này. Bài nhóm đã nộp ở ngay dưới đây.') }
        throw new Error(!error ? 'Thầy cô vừa chấm bài này nên em không sửa được nữa.' : error.code === '22023' ? error.message : error.code === '42501' ? 'Chỉ tài khoản học sinh của lớp nộp được bài, và bài phải đang mở.' : 'Chưa nộp được bài. Em kiểm tra mạng rồi thử lại.')
      }
      const gone = (sub?.files ?? []).filter(f => !files.some(x => x.path === f.path)).map(f => f.path)
      await removeWorkFiles(gone)
      setDirty(false); await onDone(); setEditing(false)
    } catch (e) { await removeWorkFiles(up.map(f => f.path)); setErr((e as Error).message) }
    setBusy('')
  }
  const cancel = () => { setItems((sub?.files ?? []).map(f => items.find(i => i.key === f.path) ?? asItem(f))); setText(sub?.content ?? ''); setUrl(sub?.attachment_url ?? ''); setDirty(false); setEditing(false); setErr('')
    const miss = (sub?.files ?? []).filter(f => !items.some(i => i.key === f.path)); if (miss.length) workFileUrls(miss).then(m => setItems(l => l.map(x => m[x.key] ? { ...x, url: m[x.key] } : x))) }

  const shown = <>{items.length > 0 && <Thumbs items={items} />}{sub?.content && <div className="wktext">{sub.content}</div>}
    {sub?.attachment_url && <a href={sub.attachment_url} target="_blank" rel="noopener noreferrer">Mở đường dẫn đã nộp ↗</a>}</>
  const count = [items.filter(i => !i.pdf).length && `${items.filter(i => !i.pdf).length} ảnh`, items.filter(i => i.pdf).length && `${items.filter(i => i.pdf).length} PDF`].filter(Boolean).join(', ')
  const at = sub && fmtDateTime(sub.resubmitted_at ?? sub.submitted_at)
  const lateTag = sub && isLate(sub.submitted_at, a.due_at) && <span className="pill warn">Nộp trễ</span>

  if (graded) return <section className="wkbox">
    <div className="wkhead"><h4>Kết quả</h4>{lateTag}<span className="pill good">Đã chấm</span></div>
    <div className="wkscore">{fmtScore(sub!.score ?? 0)}<small>/{fmtScore(a.max_score)}</small></div>
    <b>Nhận xét</b><p className="stdetail wkfb">{sub!.feedback || 'Thầy cô không ghi nhận xét.'}</p>
    <small className="sub">Bài em nộp {at}</small>{shown}
  </section>
  if (sub && !returned && !editing) return <section className="wkbox">
    <div className="wkhead"><h4>{group ? `Bài làm của ${group.name}` : 'Bài làm của em'}</h4>{lateTag}<span className="pill info">Đã nộp</span></div>
    <small className="sub">{[at, count].filter(Boolean).join(' · ')}</small>{shown}
    {err && <p className="msg" role="alert">{err}</p>}
    {open ? <div><button type="button" onClick={() => setEditing(true)}>Sửa bài nộp</button></div> : <small className="sub">Thầy cô đã đóng bài này.</small>}
  </section>
  if (!open) return <section className="wkbox"><div className="wkhead"><h4>Bài làm của em</h4>{returned && <span className="pill warn">Trả lại</span>}</div>
    {returned && sub?.feedback && <p className="stdetail wkfb">{sub.feedback}</p>}<p className="sub">Thầy cô đã đóng bài này nên em không nộp được nữa.</p>{shown}</section>
  return <section className="wkbox">
    <div className="wkhead"><h4>{group ? `Bài làm của ${group.name}` : 'Bài làm của em'}</h4>{returned && <span className="pill warn">Thầy cô trả lại để làm lại</span>}</div>
    {returned && sub?.feedback && <p className="stdetail wkfb">{sub.feedback}</p>}
    {items.length > 0 && <Thumbs items={items} onRemove={busy ? undefined : k => { setItems(l => l.filter(x => x.key !== k)); setDirty(true) }} />}
    <div className="wkadd">
      {touch && <button type="button" disabled={!!busy} onClick={() => cam.current?.click()}><Icon n="camera" size={16} /> Chụp ảnh</button>}
      <button type="button" disabled={!!busy} onClick={() => pick.current?.click()}><Icon n="paperclip" size={16} /> Chọn tệp</button>
      <small className="sub">Ảnh hoặc PDF, tối đa {MAX_WORK_FILES} tệp</small></div>
    <input ref={cam} type="file" hidden accept="image/*" capture="environment" aria-label="Chụp ảnh bài làm" onChange={e => { add(e.target.files); e.target.value = '' }} />
    <input ref={pick} type="file" hidden multiple accept={WORK_ACCEPT} aria-label="Chọn ảnh hoặc PDF" onChange={e => { add(e.target.files); e.target.value = '' }} />
    <textarea rows={3} value={text} maxLength={10000} aria-label="Ghi thêm cho thầy cô" placeholder="Ghi thêm cho thầy cô (nếu cần)" onChange={e => { setText(e.target.value); setDirty(true) }} />
    {link && <input type="url" value={url} aria-label="Đường dẫn" placeholder="Dán đường dẫn video hoặc tệp lớn (nếu có)" onChange={e => { setUrl(e.target.value); setDirty(true) }} />}
    {err && <p className="msg" role="alert">{err}</p>}
    <button type="button" className="primary wkgo" disabled={!!busy} onClick={submit}>{busy || (returned ? 'Nộp lại' : sub ? 'Lưu bài nộp' : 'Nộp bài')}</button>
    {editing && !busy && <button type="button" className="wkgo" onClick={cancel}>Huỷ</button>}
  </section>
}
