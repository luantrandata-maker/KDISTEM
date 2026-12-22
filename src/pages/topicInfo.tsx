import React, { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { StemTrack } from '../lib/stemTracks'
import { gradeName, useEduLevels } from '../lib/eduLevels'
import { frameErr, type ProgramModule, type ProgramTopic } from '../lib/programFrame'
import { SubjectMulti, SubjectPicker } from '../components/Pickers'
import { FormActions } from '../components/Drawer'
import { useInputGuard } from '../lib/leaveGuard'
import { STATUS_LABEL, topicDrafting, topicStatus, type TopicStatus } from '../lib/topicParts'
import { MAX_PRODUCT_IMAGES, ProductGallery, ProductImagesEdit } from '../components/ProductImages'

// Thông tin chung của một chủ đề (v71): phần xem (thẻ Học phần → Khối → Số tiết → Thứ tự bài → Mã, môn, sản phẩm, yêu cầu cần đạt)
// và form sửa. Dùng ở Khung chương trình (thêm / sửa chủ đề) và đầu trang chi tiết chủ đề (bấm ✎ để sửa tại chỗ).

export type TopicDraft = Omit<ProgramTopic, 'id'> & { id?: string; /** Loại CT đã chọn trong form (khi chưa có học phần) */ track_code?: string }

export function TopicOverview({ t, module, textbook }: { t: ProgramTopic; module?: string; textbook?: boolean }) {
  const req = (t.objectives ?? '').split(/\n+/).map(x => x.replace(/^\s*[-–•*+]\s*/, '').trim()).filter(Boolean)
  const none = <span className="tcnone">Chưa nhập</span>
  return <div className="tcov">
    <div className="tctags">
      {module && <span>Học phần <b>{module}</b>{t.part ? ` · HP${t.part}` : ''}</span>}
      <span><b>{gradeName(t.grade)}</b></span><span><b>{t.periods}</b> tiết</span><span>Thứ tự bài <b>{t.seq}</b></span>
      {t.code && <span>Mã <b>{t.code}</b></span>}</div>
    <div className="tccards">
      <div><small>Môn chủ trì</small><b>{t.main_subject || none}</b></div>
      <div><small>Môn phối hợp</small>{t.subjects.length ? <span>{t.subjects.map(x => <i key={x} className="tcpill">{x}</i>)}</span> : none}</div>
      <div><small>Sản phẩm</small>{t.product ? <b style={{ whiteSpace: 'pre-line' }}>{t.product}</b> : !t.product_images?.length && none}<ProductGallery paths={t.product_images} /></div>
      <TeacherNeeds topicId={t.id} />
    </div>
    <div className="tcreq"><small>Yêu cầu cần đạt{req.length ? ` (${req.length})` : ''}</small>
      {req.length ? <ul>{req.map((x, k) => <li key={k}>{x}</li>)}</ul> : <div>{none}</div>}</div>
    {textbook && t.textbook_ref && <div className="tcreq"><small>Bài SGK liên quan</small><p style={{ whiteSpace: 'pre-line' }}>{t.textbook_ref}</p></div>}
  </div>
}

/** Giáo viên cần (249, chốt 22/12): tiêu chí năng lực của các mô-đun đào tạo đã nối với chủ đề này (training_program_units.topic_ids).
 *  Chưa có mô-đun nào nối thì ẩn ô. */
function TeacherNeeds({ topicId }: { topicId: string }) {
  const [m, setM] = useState<{ title: string; mod_code: string | null; competency_codes: string[] | null }[]>([])
  useEffect(() => {
    // Gói giữ bản sao mô-đun của kho (220): bỏ trùng theo mã mô-đun
    supabase.from('training_program_units').select('title, mod_code, competency_codes').eq('kind', 'subject').contains('topic_ids', [topicId])
      .then(({ data }) => setM([...new Map(((data ?? []) as typeof m).map(x => [x.mod_code ?? x.title, x])).values()]))
  }, [topicId])
  if (!m.length) return null
  const codes = [...new Set(m.flatMap(x => x.competency_codes ?? []))].sort()
  return <div><small>Giáo viên cần</small><span>{codes.length ? codes.map(c => <i key={c} className="tcpill">{c}</i>) : null}
    <span className="sub"> Mô-đun {m.map(x => x.mod_code ?? x.title).join(', ')}</span></span></div>
}

/** Phần thông tin chung đi theo phiên bản (194); học phần, khối, thứ tự, phần, trạng thái là cấu trúc khung, sửa thẳng */
const contentOf = (t: TopicDraft) => ({ code: t.code ?? null, title: t.title, periods: Number(t.periods) || 0, objectives: t.objectives ?? '', product: t.product ?? '',
  main_subject: t.main_subject ?? null, subjects: [...(t.subjects ?? [])], textbook_ref: t.textbook_ref ?? '' })

export function TopicForm({ t, track, modules, nextSeq, onCancel, onSaved, saveRef, bare, onNewModule, trackPick }: {
  t: TopicDraft; track?: StemTrack; modules?: ProgramModule[]; nextSeq?: (mod: string, g: number) => number; onCancel: () => void
  /** next = bấm "Lưu và thêm 6 nội dung": id là chủ đề vừa tạo, nơi gọi mở chi tiết chủ đề để soạn tiếp 6 nội dung */
  onSaved: (next?: boolean, id?: string) => void
  /** Chọn "+ Học phần mới…": mở form học phần, giữ bản nháp chủ đề đang nhập */
  onNewModule?: (draft: TopicDraft) => void
  /** Ô Loại CT đầu form: có onChange thì chọn được (thêm mới), không thì chỉ hiển thị. Chưa chọn loại thì các ô khác khoá */
  trackPick?: { tracks: StemTrack[]; value: string; onChange?: (code: string, draft: TopicDraft) => void }
  /** Trang chủ đề: nút Lưu nằm trên đầu ngăn, gọi lưu qua ref này; bare = không vẽ hàng nút Lưu / Huỷ trong form */
  saveRef?: React.MutableRefObject<(() => void) | null>; bare?: boolean
}) {
  const [f, setFS] = useState<TopicDraft>({ ...t, subjects: [...t.subjects] })
  // 194: chủ đề đã ban hành thì thông tin chung sửa vào bản nháp phiên bản mới; đang soạn dở thì form mở nội dung bản nháp
  const live = t.id ? t.live_version ?? null : null
  const [base, setBase] = useState(() => contentOf(t))
  useEffect(() => {
    if (!t.id || !topicDrafting(t)) return
    supabase.from('program_topic_drafts').select('*').eq('topic_id', t.id).maybeSingle().then(({ data }) => {
      if (!data) return
      const d = data as Partial<ProgramTopic>, c = contentOf({ ...t, ...d } as TopicDraft)
      setBase(c); setFS(x => ({ ...x, ...c }))
    })
  }, [t.id, t.version])   // eslint-disable-line react-hooks/exhaustive-deps -- cùng chủ đề tải lại thì giữ phần đang gõ
  const box = useRef<HTMLElement>(null)
  useInputGuard(box, true, true)
  const [seqTouched, setSeqTouched] = useState(false)
  // Thêm mới: đổi học phần / khối thì thứ tự bài tự lấy bài tiếp theo (trừ khi đã gõ tay)
  const setF = (x: TopicDraft) => setFS(!f.id && nextSeq && !seqTouched && (x.module_id !== f.module_id || x.grade !== f.grade) ? { ...x, seq: nextSeq(x.module_id, x.grade) } : x)
  const { grades } = useEduLevels()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const gradeList = useMemo(() => [...new Set([...grades, f.grade])].sort((a, b) => a - b), [grades, f.grade])
  async function save(next?: boolean) {
    if (trackPick && !trackPick.value) return setErr('Chọn loại CT.')
    if (!f.module_id) return setErr('Chọn học phần.')
    if (!f.title.trim()) return setErr('Nhập tên chủ đề/ dự án.')
    setBusy(true); setErr('')
    const frame = { module_id: f.module_id, grade: f.grade, seq: Number(f.seq) || 1, active: f.active, released: !!f.released, part: track?.use_modules === false ? null : (f.part ?? null) }
    const content = contentOf(f)
    if (f.id && live != null) {
      // Đã ban hành: học phần, khối, thứ tự, phần, trạng thái sửa thẳng; tên, số tiết, mục tiêu… vào Phiên bản mới (đang soạn)
      if (JSON.stringify(content) !== JSON.stringify(base)) {
        if (!topicDrafting(t) && !confirm(`Lưu vào bản đang soạn?\n\nTrường và giáo viên vẫn dùng bản đang dùng cho tới khi KDI bấm Ban hành.`)) return setBusy(false)
        const o = await supabase.rpc('topic_draft_open', { p_topic: f.id })
        const w = o.error ?? (await supabase.from('program_topic_drafts').update(content).eq('topic_id', f.id)).error
        if (w) { setBusy(false); return setErr(frameErr(w.message + ' ' + (w.code ?? ''))) }
      }
    }
    const row = f.id && live != null ? frame : { ...frame, ...content }
    const { data, error } = f.id ? await supabase.from('program_topics').update(row).eq('id', f.id).select('id')
      : await supabase.from('program_topics').insert(row).select('id')
    setBusy(false)
    if (error) return setErr(frameErr(error.message + ' ' + (error.code ?? '')))
    if (!data?.length) return setErr(frameErr('row-level'))
    onSaved(next, data[0].id)
  }
  if (saveRef) saveRef.current = () => { if (!busy) save() }
  const lock = !!trackPick && !trackPick.value
  const modSel = modules && <label className="field"><span>Học phần *</span><select value={f.module_id} onChange={e => e.target.value === '__new' ? onNewModule?.(f) : setF({ ...f, module_id: e.target.value })}>
    {!f.module_id && <option value="">— Chọn học phần —</option>}
    {modules.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}{onNewModule && <option value="__new">+ Học phần mới…</option>}</select></label>
  // Lưới tối đa 3 cột (CLAUDE.md mục 5). Chưa chọn Loại CT thì khoá các ô khác (fieldset display:contents để vẫn nằm chung lưới)
  return <section className="panel" ref={box}>
    <div className="formgrid g3">
      {/* Thứ tự ô (người dùng chốt): Loại CT, Khối, Học phần / Chủ đề, Mã / Thứ tự, Số tiết, Trạng thái / Môn chủ trì, Phối hợp / Sản phẩm, Phần / SGK / Mục tiêu */}
      {trackPick && <label className={'field' + (modules ? '' : ' s2')}><span>Loại CT *</span><select value={trackPick.value} disabled={!trackPick.onChange} onChange={e => trackPick.onChange?.(e.target.value, f)}>
        {!trackPick.value && <option value="">— Chọn loại chương trình —</option>}
        {trackPick.tracks.map(x => <option key={x.code} value={x.code}>{x.code} · {x.name}</option>)}</select></label>}
      <fieldset className="fgc" disabled={lock}>
        <label className="field"><span>Khối *</span><select value={f.grade} onChange={e => setF({ ...f, grade: Number(e.target.value) })}>
          {gradeList.map(g => <option key={g} value={g}>{gradeName(g)}</option>)}</select></label>
        {modSel}
        <label className="field s2"><span>Tên chủ đề/ dự án *</span><input value={f.title} maxLength={200} placeholder="VD: Mô hình cối xay gió" onChange={e => setF({ ...f, title: e.target.value })} /></label>
        <label className="field"><span>Mã chủ đề/ dự án</span><input value={f.code ?? ''} maxLength={40} placeholder="VD: G1-01" onChange={e => setF({ ...f, code: e.target.value })} /></label>
        <label className="field"><span>Thứ tự bài</span><input type="number" min={1} max={999} value={f.seq} onChange={e => { setSeqTouched(true); setF({ ...f, seq: Number(e.target.value) }) }} /></label>
        <label className="field"><span>Số tiết</span><input type="number" min={0} max={200} value={f.periods} onChange={e => setF({ ...f, periods: Number(e.target.value) })} /></label>
        <label className="field"><span>Trạng thái</span><select value={topicStatus(f)} onChange={e => { const v = e.target.value as TopicStatus; setF({ ...f, active: v !== 'off', released: v === 'released' ? true : v === 'building' ? false : !!f.released }) }}>
          {((live != null ? ['released', 'off'] : ['building', 'released', 'off']) as TopicStatus[]).filter(k => live != null || k !== 'released' || f.released)   /* ban hành lần đầu bằng nút Ban hành, có kiểm tra số phần */.map(k => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}</select></label>
        <label className="field"><span>Môn chủ trì</span><SubjectPicker value={f.main_subject} onChange={v => setF({ ...f, main_subject: v || null })} emptyLabel="— Không —" /></label>
        <div className="field s2"><span>Môn phối hợp</span>
          <SubjectMulti value={f.subjects} onChange={v => setF({ ...f, subjects: v })} exclude={f.main_subject ? [f.main_subject] : []} ariaLabel="Môn phối hợp" /></div>
        <label className={'field ' + (track?.use_modules !== false ? 's2' : 'wide')}><span>Sản phẩm</span><input value={f.product ?? ''} maxLength={300} placeholder="VD: Mô hình ngôi nhà mơ ước bằng bìa giấy" onChange={e => setF({ ...f, product: e.target.value })} /></label>
        {/* 206: ảnh sản phẩm, lưu ngay (không cần ban hành lại); chủ đề mới thì lưu trước rồi thêm ảnh */}
        <div className="field wide"><span>Ảnh sản phẩm <small className="sub" style={{ fontWeight: 400 }}>(tối đa {MAX_PRODUCT_IMAGES} ảnh, ảnh đầu là ảnh đại diện, kéo để đổi thứ tự)</small></span>
          {f.id ? <ProductImagesEdit topicId={f.id} paths={f.product_images} onChange={v => setFS(x => ({ ...x, product_images: v }))} />
            : <small className="sub">Lưu chủ đề rồi thêm ảnh sản phẩm.</small>}</div>
        {track?.use_modules !== false && <label className="field"><span>Phần</span><select value={f.part ?? ''} onChange={e => setF({ ...f, part: e.target.value ? Number(e.target.value) : null })}>
          <option value="">Dùng chung (cả HP1 và HP2)</option><option value="1">Học phần 1 (HP1)</option><option value="2">Học phần 2 (HP2)</option></select></label>}
        {track?.schedule_mode === 'subject' && <label className="field wide"><span>Bài SGK liên quan / được thay</span>
          <input value={f.textbook_ref} onChange={e => setF({ ...f, textbook_ref: e.target.value })} placeholder="VD: Toán 1 – Bài 12: Hình vuông, hình tròn" /></label>}
        <label className="field wide"><span>Mục tiêu, yêu cầu cần đạt</span><textarea rows={5} value={f.objectives} onChange={e => setF({ ...f, objectives: e.target.value })} /></label>
      </fieldset>
    </div>
    {err && <p className="warnline">{err}</p>}
    {/* Huỷ · Lưu: lên đầu ngăn chi tiết (FormActions), không có hàng nút cuối form */}
    {!bare && <FormActions>
      <button onClick={onCancel} disabled={busy}>Huỷ</button>
      {!f.id && <button onClick={() => save(true)} disabled={busy || lock} title="Lưu chủ đề rồi mở chủ đề để thêm 6 nội dung: kế hoạch giảng dạy, bài giảng, phiếu học tập, kiểm tra, vật tư, kho học liệu">Lưu và thêm 6 nội dung</button>}
      <button className="primary" onClick={() => save()} disabled={busy || lock}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
    </FormActions>}
  </section>
}
