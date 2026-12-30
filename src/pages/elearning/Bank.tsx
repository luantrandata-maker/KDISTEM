import { MoreMenu } from '../../components/MoreMenu'
import { HeadAction } from '../../components/PageFrame'
import { useEffect, useState } from 'react'
import { DataTable, type Col } from '../../components/DataTable'
import { ElView, HeadSave } from '../../components/ElView'
import { TopicPicker, useTopicNames } from '../lessons/LessonList'
import { AttachEdit, AttachView, type QAtt } from '../../components/QuestionAttach'
import { supabase, fetchAll } from '../../lib/supabase'
import { OrgPick, useAllMode, useUnitName } from '../../components/OrgScope'
import { useElSource } from './source'
import { useGradeTree } from '../../components/GradeTree'
import { norm, downloadXlsx, type Column } from '../../lib/sheet'
import ImportExcel from '../../components/ImportExcel'
import AssistantQuiz from './AiQuiz'
import { LEVEL, QKIND, ESSAY_MODE, audFits, useQAud, letter, errText, gradesText, qGrades, type Level, type QKind, type QAud, type Question } from './common'
import { GradeMulti, SubjectPicker, gradeList } from '../../components/Pickers'
import { Icon } from '../../components/Icon'
import { activeGrades, gradeName } from '../../lib/eduLevels'

// Ngân hàng câu hỏi: soạn tay, nhập Excel, tạo bằng Trợ lý AI; duyệt (Nháp → Sẵn sàng), dùng chung cho đơn vị trực thuộc.
export const COLS: Column[] = [
  { key: 'subject', label: 'Môn', required: true }, { key: 'grade', label: 'Khối' }, { key: 'topic', label: 'Chủ đề', width: 24 },
  { key: 'level', label: 'Mức độ', aliases: ['Mức'] }, { key: 'stem', label: 'Câu hỏi', required: true, width: 50 },
  { key: 'a', label: 'A', width: 20 }, { key: 'b', label: 'B', width: 20 }, { key: 'c', label: 'C', width: 20 }, { key: 'd', label: 'D', width: 20 },
  { key: 'e', label: 'E' }, { key: 'f', label: 'F' },
  { key: 'answer', label: 'Đáp án', required: true, aliases: ['Đáp án đúng'] }, { key: 'explain', label: 'Giải thích', width: 40 },
]
const LV_IN: Record<string, Level> = { 'nhan biet': 'nhan_biet', 'thong hieu': 'thong_hieu', 'van dung': 'van_dung', 'van dung cao': 'van_dung_cao', nb: 'nhan_biet', th: 'thong_hieu', vd: 'van_dung', vdc: 'van_dung_cao' }
export type Form = { id?: string; org?: string; audience: QAud; subject: string; grades: number[]; topic: string; program_topic_id?: string | null; level: Level; kind: QKind; stem: string; options: string[]; answer: number[]; explain: string; shared: boolean; status: Question['status']; attachments?: QAtt[]
  points?: number; essay_mode?: Question['essay_mode']; max_words?: number | null; rubric?: string }
export const EMPTY: Form = { audience: 'student', subject: '', grades: [], topic: '', level: 'thong_hieu', kind: 'single', stem: '', options: ['', '', '', ''], answer: [0], explain: '', shared: false, status: 'ready' }

/** Kiểm tra form câu hỏi, trả về bản ghi để lưu hoặc câu báo lỗi */
export function formBody(form: Form) {
  // 272: câu tự luận không có lựa chọn / đáp án; điểm tối đa, cách trả lời, hướng dẫn chấm
  if (form.kind === 'essay') {
    const pts = Number(form.points ?? 1)
    if (!(pts >= 0.5 && pts <= 10) || pts * 2 !== Math.round(pts * 2)) return 'Điểm tối đa 0,5 – 10, theo nấc 0,5.'
    return { audience: form.audience, subject: form.subject.trim(), grades: form.grades, topic: form.topic.trim() || null, program_topic_id: form.program_topic_id ?? null, level: form.level, kind: form.kind,
      stem: form.stem.trim(), options: [], answer: [], explain: form.explain.trim() || null, shared: form.shared, status: form.status, attachments: form.attachments ?? [],
      points: pts, essay_mode: form.essay_mode ?? 'both', max_words: form.max_words || null, rubric: (form.rubric ?? '').trim() }
  }
  const options = form.kind === 'truefalse' ? ['Đúng', 'Sai'] : form.options.map(o => o.trim()).filter(Boolean)
  if (options.length < 2) return 'Cần ít nhất 2 lựa chọn.'
  const answer = form.answer.filter(i => i < options.length)
  if (!answer.length) return 'Chọn đáp án đúng.'
  return { audience: form.audience, subject: form.subject.trim(), grades: form.grades, topic: form.topic.trim() || null, program_topic_id: form.program_topic_id ?? null, level: form.level, kind: form.kind,
    stem: form.stem.trim(), options, answer: form.kind === 'multi' ? answer : [answer[0]], explain: form.explain.trim() || null, shared: form.shared, status: form.status, attachments: form.attachments ?? [] }
}
/** Dòng Excel (theo COLS) → bản ghi ngân hàng câu hỏi; bad: các dòng bỏ qua */
export function toBankRows(recs: (Record<string, string> & { _line: number })[], orgId: string | null, audience: QAud = 'student') {
  const bad: string[] = []
  const ins = recs.flatMap(r => {
      const opts = [r.a, r.b, r.c, r.d, r.e, r.f].map(x => (x ?? '').trim()).filter(Boolean)
      const ans = [...(r.answer ?? '').toUpperCase().replace(/[^A-F]/g, '')].map(c => c.charCodeAt(0) - 65)
      const tf = opts.length === 0 && /^(Đ|ĐÚNG|S|SAI|DUNG)$/i.test((r.answer ?? '').trim())
      if (!tf && (opts.length < 2 || !ans.length || ans.some(i => i >= opts.length))) { bad.push(`dòng ${r._line}: thiếu lựa chọn hoặc đáp án`); return [] }
      return [{ org_id: orgId, audience, subject: r.subject.trim(), grades: gradeList(r.grade ?? ''), topic: r.topic?.trim() || null,
        level: LV_IN[norm((r.level ?? '').toLowerCase().trim())] ?? 'thong_hieu', kind: tf ? 'truefalse' : ans.length > 1 ? 'multi' : 'single',
        stem: r.stem.trim(), options: tf ? ['Đúng', 'Sai'] : opts, answer: tf ? [/^S/i.test(r.answer.trim()) ? 1 : 0] : [...new Set(ans)],
        explain: r.explain?.trim() || null, source: 'import', status: 'ready' }]
    })
  return { ins, bad }
}
export const SAMPLE = [['Khoa học tự nhiên', '7', 'Mạch điện', 'Nhận biết', 'Đơn vị đo cường độ dòng điện là gì?', 'Vôn', 'Ampe', 'Ôm', 'Oát', '', '', 'B', 'Cường độ dòng điện đo bằng ampe (A).'],
  ['Công nghệ', '8', 'An toàn điện', 'Thông hiểu', 'Chọn các việc làm an toàn khi sửa điện', 'Ngắt cầu dao', 'Dùng tay ướt', 'Đi dép cao su', 'Chạm dây trần', '', '', 'AC', '']]

// aud (263, chốt 24/12): E-learning mở bên Học sinh, Học liệu đào tạo mở bên Nhà giáo; mỗi bên chỉ thấy câu của mình + câu Cả hai
export default function QuestionBank({ orgId, aud: aud0 }: { orgId: string | null; aud?: 'student' | 'teacher' }) {
  const ctxAud = useQAud(), aud = aud0 ?? ctxAud
  const [rows, setRows] = useState<Question[]>([])
  const [orgType, setOrgType] = useState('school')
  const [platform, setPlatform] = useState(false)
  const [me, setMe] = useState<string | null>(null)
  const [f, setF] = useState({ q: '', subject: '', grade: '', level: '', status: '' })
  const [form, setForm] = useState<Form | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [ai, setAi] = useState(false)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  // 23/12: lọc nhanh câu chưa có chủ đề + gán chủ đề cho nhiều câu một lần
  const [noTopic, setNoTopic] = useState(false)
  const [assign, setAssign] = useState<string | null | undefined>(undefined)

  async function load() {
    const [q, o, u] = await Promise.all([fetchAll(() => supabase.from('question_bank').select('*').order('created_at', { ascending: false }).order('id')),
      fetchAll(() => supabase.from('organizations').select('id, type, is_platform').order('id')), supabase.auth.getUser()])
    if (q.error) setMsg([errText(q.error.message), true])
    setRows((q.data as Question[]) ?? []); setMe(u.data.user?.id ?? null)
    const os = (o.data as any[]) ?? []; setOrgType(os.find(x => x.id === orgId)?.type ?? 'school'); setPlatform(!!os.find(x => x.id === orgId)?.is_platform)
  }
  useEffect(() => { load() }, [orgId])

  const subjects = [...new Set(rows.map(r => r.subject))].sort((a, b) => a.localeCompare(b, 'vi'))
  const needle = norm(f.q.trim().toLowerCase())
  // Lọc Môn / Khối / Mức độ / Trạng thái / Chủ đề bằng Lọc theo cột (192); ô tìm theo nội dung câu hỏi
  const list = rows.filter(r => audFits(r.audience, aud) && (!needle || norm(`${r.stem} ${r.topic ?? ''}`.toLowerCase()).includes(needle)))
  // Quản trị hệ thống: câu hỏi của tất cả đơn vị, sửa thẳng; thêm mới chọn đơn vị trong form
  const every = useAllMode()
  const mine = (r: Question) => r.org_id === orgId || !!every
  const topicName = useTopicNames()
  // Đơn vị soạn và cách tạo tách hai cột (22/12, trước gộp một cột "Nguồn"); công tắc nguồn như Khoá học, Đề luyện
  const unitName = useUnitName()
  const how = (r: Question) => r.source === 'ai' ? 'Trợ lý AI' : r.source === 'import' ? 'Nhập Excel' : 'Soạn tay'
  const { tree } = useElSource<Question>(orgId, orgType === 'school', platform || !!every)
  const tname = (r: Question) => r.program_topic_id ? topicName(r.program_topic_id) : r.topic ?? ''
  const nNoTopic = list.filter(r => !tname(r)).length
  const shownList = noTopic ? list.filter(r => !tname(r)) : list
  // Cây Khối bên trái như Khoá học, Đề luyện (30/12): đếm theo nguồn đang chọn, câu nhiều khối hiện ở từng khối
  const gt = useGradeTree('question-bank', shownList, qGrades, 'câu hỏi')
  async function assignTopic(ids: string[], topic: string) {
    const { data, error } = await supabase.from('question_bank').update({ program_topic_id: topic }).in('id', ids).select('id')
    if (error) return setMsg([errText(error.message), true])
    const n = data?.length ?? 0
    setMsg([n < ids.length ? `Đã gán chủ đề cho ${n}/${ids.length} câu (câu của đơn vị khác không sửa được).` : `Đã gán chủ đề cho ${n} câu.`, n < ids.length])
    setAssign(undefined); setSel(new Set()); load()
  }

  async function save(e: React.FormEvent) {
    e.preventDefault(); if (!form) return
    const body = formBody(form)
    if (typeof body === 'string') return setMsg([body, true])
    const { error } = form.id ? await supabase.from('question_bank').update(body).eq('id', form.id) : await supabase.from('question_bank').insert({ ...body, org_id: form.org || orgId })
    if (error) return setMsg([errText(error.message), true])
    setMsg([form.id ? 'Đã cập nhật câu hỏi.' : 'Đã thêm câu hỏi.', false]); setForm(null); load()
  }
  async function setStatus(ids: string[], status: Question['status']) {
    const { error } = await supabase.from('question_bank').update({ status }).in('id', ids)
    setMsg(error ? [errText(error.message), true] : [`Đã chuyển ${ids.length} câu sang "${status === 'ready' ? 'Sẵn sàng' : status === 'retired' ? 'Ngừng dùng' : 'Nháp'}".`, false]); load()
  }
  async function remove(r: Question) {
    if (!confirm('Xoá câu hỏi này? Đề cố định đang dùng câu này sẽ bỏ qua nó.')) return false
    const { error } = await supabase.from('question_bank').delete().eq('id', r.id)
    if (error) { setMsg([errText(error.message), true]); return false }
    load(); return true
  }
  // Xoá nhiều câu đã chọn (chỉ câu do mình tạo)
  async function removeMany(ids: string[]) {
    if (!confirm(`Xoá ${ids.length} câu hỏi đã chọn? Đề cố định đang dùng các câu này sẽ bỏ qua chúng.`)) return
    const { error } = await supabase.from('question_bank').delete().in('id', ids)
    setMsg(error ? [errText(error.message), true] : [`Đã xoá ${ids.length} câu.`, false]); setSel(new Set()); load()
  }
  async function importRecords(recs: (Record<string, string> & { _line: number })[]) {
    const { ins, bad } = toBankRows(recs, orgId, aud)
    if (ins.length) { const { error } = await supabase.from('question_bank').insert(ins); if (error) return 'Lỗi: ' + errText(error.message) }
    load()
    return `Đã nhập ${ins.length} câu.` + (bad.length ? ` Bỏ qua ${bad.length}: ${bad.slice(0, 5).join('; ')}${bad.length > 5 ? '…' : ''}` : '')
  }
  function exportExcel() {
    downloadXlsx('ngan-hang-cau-hoi', COLS, list.map(r => [r.subject, qGrades(r).join(', '), r.topic, LEVEL[r.level], r.stem, ...Array.from({ length: 6 }, (_, i) => r.options[i] ?? ''),
      r.kind === 'truefalse' ? (r.answer[0] === 0 ? 'Đúng' : 'Sai') : r.answer.map(letter).join(''), r.explain]))
  }

  const drafts = list.filter(r => r.status === 'draft' && mine(r))
  // Tick chọn nhiều câu (chỉ câu của đơn vị mình); ô ở tiêu đề chọn / bỏ chọn tất cả câu đang hiện
  const canPick = shownList.slice(0, 300).filter(mine)
  const picked = rows.filter(r => sel.has(r.id) && mine(r))
  const allOn = canPick.length > 0 && canPick.every(r => sel.has(r.id))
  const toggle = (id: string) => setSel(x => { const y = new Set(x); if (y.has(id)) y.delete(id); else y.add(id); return y })
  const toForm = (r: Question): Form => ({ attachments: r.attachments ?? [], id: r.id, audience: r.audience ?? 'student', subject: r.subject, grades: qGrades(r), topic: r.topic ?? '', program_topic_id: r.program_topic_id ?? null, level: r.level, kind: r.kind, stem: r.stem,
    options: [...r.options, ...Array(Math.max(0, 4 - r.options.length)).fill('')], answer: r.kind === 'essay' ? [0] : r.answer, explain: r.explain ?? '', shared: r.shared, status: r.status,
    points: r.points ?? 1, essay_mode: r.essay_mode ?? 'both', max_words: r.max_words ?? null, rubric: r.rubric ?? '' })
  const note = msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>
  const cur = rows.find(r => r.id === open)
  if (form) return (
    <ElView back={cur ? 'Chi tiết câu hỏi' : 'Ngân hàng câu hỏi'} onBack={() => setForm(null)} title={form.id ? 'Sửa câu hỏi' : 'Thêm câu hỏi'}
      actions={<HeadSave onCancel={() => setForm(null)} form="qform" />}>
      {note}<QuestionForm side={aud} org={form.org || cur?.org_id || orgId} subjects={subjects} form={form} setForm={setForm} onSubmit={save} canShare={every ? every.find(o => o.id === (form.org || cur?.org_id))?.type !== 'school' : orgType !== 'school'} />
    </ElView>)
  if (cur) return (
    <ElView back="Ngân hàng câu hỏi" onBack={() => setOpen(null)} title="Chi tiết câu hỏi"
      sub={<>{cur.subject}{qGrades(cur).length ? ` · ${gradesText(qGrades(cur))}` : ''}{cur.topic ? ` · ${cur.topic}` : ''} · {LEVEL[cur.level]} · {QKIND[cur.kind]} · <span className={'pill ' + (cur.status === 'ready' ? 'active' : cur.status === 'draft' ? 'maintenance' : 'inactive')}>{cur.status === 'ready' ? 'Sẵn sàng' : cur.status === 'draft' ? 'Nháp' : 'Ngừng dùng'}</span></>}
      actions={mine(cur) && <>
        <button aria-label="Sửa" title="Sửa" className="abtn iconbtn" onClick={() => setForm(toForm(cur))}><Icon n="pencil" size={17} /></button>
        {cur.status !== 'ready' && <button className="primary" onClick={() => setStatus([cur.id], 'ready')}>Sẵn sàng</button>}
        {cur.status !== 'retired' && <button className="danger" onClick={() => { if (confirm('Ngừng dùng câu hỏi này? Đề mới sẽ không rút câu này nữa.')) setStatus([cur.id], 'retired') }}>Ngừng dùng</button>}
        {cur.created_by === me && <button aria-label="Xoá" title="Xoá" className="abtn abdanger iconbtn" onClick={async () => { if (await remove(cur)) setOpen(null) }}><Icon n="trash" size={17} /></button>}
      </>}>
      {note}
      <section className="panel">
        <p style={{ whiteSpace: 'pre-wrap', marginTop: 0 }}><b>{cur.stem}</b></p>
        <AttachView list={cur.attachments} />
        {cur.kind === 'essay' ? <>
          <p className="sub">Tự luận · {String(cur.points ?? 1).replace('.', ',')} điểm · {ESSAY_MODE[cur.essay_mode ?? 'both']}{cur.max_words ? ` · tối đa ${cur.max_words} chữ` : ''}</p>
          {cur.rubric && <p className="sub" style={{ whiteSpace: 'pre-wrap' }}>Hướng dẫn chấm: {cur.rubric}</p>}
          {cur.explain && <p className="sub" style={{ whiteSpace: 'pre-wrap' }}>Đáp án mẫu: {cur.explain}</p>}
        </> : <>
        <ol className="qopts" type="A">{cur.options.map((o, i) => <li key={i} className={cur.answer.includes(i) ? 'right' : ''}>{o}</li>)}</ol>
        <p className="sub">Đáp án đúng: <b>{cur.kind === 'truefalse' ? (cur.answer[0] === 0 ? 'Đúng' : 'Sai') : cur.answer.map(letter).join(', ')}</b></p>
        {cur.explain && <p className="sub">Giải thích: {cur.explain}</p>}</>}
        <p className="sub"><small>Đơn vị soạn: {unitName(cur.org_id) || '—'} · Cách tạo: {how(cur)}{cur.shared ? ' · dùng chung' : ''}</small></p>
      </section>
    </ElView>)
  return (
    <>
      {note}
      {ai && <div className="panel"><AssistantQuiz orgId={orgId} aud={aud} onSaved={load} /></div>}
      {/* Một dòng: bộ lọc bên trái; thao tác với câu đang chọn và các nút thêm / nhập / xuất bên phải */}
      {(() => { const ids = picked.map(r => r.id), del = picked.filter(r => r.created_by === me).map(r => r.id); return (
        <DataTable fit id="question-bank" rows={shownList.slice(0, 300)} tree={(a, b) => tree(a, b, gt.table)} rowKey={r => r.id} onRow={r => { setOpen(r.id); setMsg(null) }}
          empty={<small className="sub">Chưa có câu hỏi. Thêm tay, nhập Excel theo file mẫu, hoặc tạo bằng Trợ lý AI.</small>}
          head={{ th: <input type="checkbox" checked={allOn} disabled={!canPick.length} aria-label="Chọn tất cả câu đang hiện"
            onChange={() => setSel(x => { const y = new Set(x); canPick.forEach(r => allOn ? y.delete(r.id) : y.add(r.id)); return y })} />,
            td: r => <span onClick={e => e.stopPropagation()}>{mine(r) && <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label="Chọn câu hỏi" />}</span> }}
          cols={[
            { key: 'stem', label: 'Câu hỏi', fixed: true, text: r => r.stem, cell: r => <b title={r.stem}>{r.stem}</b> },
            { key: 'topic', label: aud === 'teacher' ? 'Nội dung đào tạo' : 'Chủ đề', values: r => [tname(r) || (aud === 'teacher' ? 'Chưa ghi nội dung' : 'Chưa có chủ đề')], text: r => tname(r), cell: r => tname(r) ? <span className="nw">{tname(r)}</span> : '—' },
            { key: 'subj', label: 'Môn', values: r => [r.subject], text: r => r.subject, cell: r => r.subject },
            { key: 'grade', label: 'Khối', values: r => qGrades(r).map(g => 'Khối ' + g), text: r => qGrades(r).join(', '), cell: r => qGrades(r).join(', ') || '—' },
            { key: 'level', label: 'Mức độ', values: r => [LEVEL[r.level]], text: r => LEVEL[r.level], cell: r => LEVEL[r.level] },
            { key: 'kind', label: 'Loại', text: r => QKIND[r.kind], cell: r => QKIND[r.kind] },
            { key: 'unit', label: 'Đơn vị soạn', values: r => [unitName(r.org_id) || '—'], text: r => unitName(r.org_id), cell: r => <span className="elunit" title={unitName(r.org_id)}>{unitName(r.org_id) || '—'}</span> },
            { key: 'how', label: 'Cách tạo', values: r => [how(r)], text: r => how(r) + (r.shared ? ' · dùng chung' : ''), cell: r => <small className="nw">{how(r)}{r.shared ? ' · dùng chung' : ''}</small> },
            { key: 'st', label: 'Trạng thái', values: r => [r.status === 'ready' ? 'Sẵn sàng' : r.status === 'draft' ? 'Nháp' : 'Ngừng dùng'], text: r => r.status === 'ready' ? 'Sẵn sàng' : r.status === 'draft' ? 'Nháp' : 'Ngừng dùng',
              cell: r => <span className={'pill ' + (r.status === 'ready' ? 'active' : r.status === 'draft' ? 'maintenance' : 'inactive')}>{r.status === 'ready' ? 'Sẵn sàng' : r.status === 'draft' ? 'Nháp' : 'Ngừng dùng'}</span> },
          ] as Col<typeof list[number]>[]}
          left={<><input type="search" placeholder="Tìm câu hỏi, chủ đề…" value={f.q} onChange={e => setF({ ...f, q: e.target.value })} aria-label="Tìm câu hỏi" />
            {aud === 'student' && (nNoTopic > 0 || noTopic) && <button type="button" className={'tdd pcquick' + (noTopic ? ' on' : '')} aria-pressed={noTopic} onClick={() => setNoTopic(!noTopic)}>Chưa có chủ đề · {nNoTopic}</button>}</>}
          right={<>
          {ids.length > 0 && <>
            {aud === 'teacher' ? null : assign === undefined ? <button type="button" onClick={() => setAssign(null)}>Gán chủ đề ({ids.length})</button>
              : <span className="elassign"><TopicPicker value={assign} onChange={id => setAssign(id)} />
                <button type="button" className="primary" disabled={!assign} onClick={() => assign && assignTopic(ids, assign)}>Gán</button>
                <button type="button" onClick={() => setAssign(undefined)}>Huỷ</button></span>}
            <button disabled={picked.every(r => r.status === 'ready')} onClick={() => { setStatus(ids, 'ready'); setSel(new Set()) }}>Duyệt ({ids.length})</button>
            <button disabled={picked.every(r => r.status === 'retired')} onClick={() => { setStatus(ids, 'retired'); setSel(new Set()) }}>Ngừng dùng</button>
            <button className="danger" disabled={!del.length} title={del.length < ids.length ? 'Chỉ xoá được câu do mình tạo' : `Xoá ${ids.length} câu đã chọn`} onClick={() => removeMany(del)}>Xoá ({del.length})</button></>}
          <HeadAction><button type="button" className="primary ttadd" onClick={() => { setForm({ ...EMPTY, audience: aud, shared: !every && orgType !== 'school' }); setAi(false) }}>+ Thêm câu hỏi</button></HeadAction>
          <MoreMenu label="Thêm ▾">
            <button onClick={() => { setAi(!ai); setForm(null) }}>{ai ? 'Đóng Trợ lý AI' : 'Tạo bằng Trợ lý AI'}</button>
            {drafts.length > 0 && <button onClick={() => setStatus(drafts.map(d => d.id), 'ready')}>Duyệt {drafts.length} câu nháp đang lọc</button>}
            <ImportExcel columns={COLS} template="mau-ngan-hang-cau-hoi" onRecords={importRecords} onMessage={(m, bad) => setMsg([m, !!bad])}
              sample={[['Khoa học tự nhiên', '7', 'Mạch điện', 'Nhận biết', 'Đơn vị đo cường độ dòng điện là gì?', 'Vôn', 'Ampe', 'Ôm', 'Oát', '', '', 'B', 'Cường độ dòng điện đo bằng ampe (A).'],
                ['Công nghệ', '8', 'An toàn điện', 'Thông hiểu', 'Chọn các việc làm an toàn khi sửa điện', 'Ngắt cầu dao', 'Dùng tay ướt', 'Đi dép cao su', 'Chạm dây trần', '', '', 'AC', '']]} />
            <button onClick={exportExcel} disabled={!list.length}>Xuất Excel</button>
          </MoreMenu></>} />) })()}
      {shownList.length > 300 && <p className="sub">Hiện 300/{shownList.length} câu — lọc để thu hẹp.</p>}
    </>
  )
}

/** buttons: hiện Huỷ · Lưu cuối form (khi form nằm trong ngăn trượt, không có đầu trang để đặt HeadSave) */
export function QuestionForm({ form, setForm, onSubmit, canShare, subjects = [], buttons, org, side = 'student' }: { side?: 'student' | 'teacher'; org?: string | null; form: Form; setForm: (f: Form | null) => void; onSubmit: (e: React.FormEvent) => void; canShare: boolean; subjects?: string[]; buttons?: boolean }) {
  const set = (p: Partial<Form>) => setForm({ ...form, ...p })
  const opts = form.kind === 'truefalse' ? ['Đúng', 'Sai'] : form.options
  const toggle = (i: number) => set({ answer: form.kind === 'multi' ? (form.answer.includes(i) ? form.answer.filter(x => x !== i) : [...form.answer, i]) : [i] })
  return (
    <form id="qform" className="panel formgrid g3" onSubmit={onSubmit}>
      {!form.id && <OrgPick kind="any" value={form.org ?? ''} onChange={org => set({ org, shared: false })} />}
      <label className="field"><span>Môn *</span><SubjectPicker required value={form.subject} onChange={v => set({ subject: v })} extra={subjects} /></label>
      <div className="field"><span>Khối (chọn được nhiều)</span><GradeMulti org={org} value={form.grades} onChange={v => set({ grades: v })} /></div>
      {/* 267 (chốt 24/12): không chọn Đối tượng; câu tạo ở bên nào thuộc bên đó. E-learning: Chủ đề STEM; Học liệu đào tạo: Nội dung đào tạo */}
      {side === 'student' && <label className="field"><span>Chủ đề</span><TopicPicker value={form.program_topic_id ?? null} grades={form.grades}
        onChange={(id, _tr, g) => set({ program_topic_id: id, ...(g && !form.grades.length ? { grades: [g] } : {}) })} /></label>}
      {side === 'teacher' && <label className="field"><span>Nội dung đào tạo</span><input value={form.topic} maxLength={200} onChange={e => set({ topic: e.target.value })} placeholder="Tên nội dung / mô-đun" /></label>}
      <label className="field"><span>Mức độ</span><select value={form.level} onChange={e => set({ level: e.target.value as Level })}>{Object.entries(LEVEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="field"><span>Loại câu</span><select value={form.kind} onChange={e => set({ kind: e.target.value as QKind, answer: [0] })}>{Object.entries(QKIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="field"><span>Trạng thái</span><select value={form.status} onChange={e => set({ status: e.target.value as Form['status'] })}><option value="ready">Sẵn sàng</option><option value="draft">Nháp</option><option value="retired">Ngừng dùng</option></select></label>
      <label className="field wide"><span>Câu hỏi *</span><textarea required rows={3} value={form.stem} onChange={e => set({ stem: e.target.value })} /></label>
      <AttachEdit value={form.attachments ?? []} org={form.org || org} onChange={v => set({ attachments: v })} />
      {form.kind === 'essay' ? <div className="wide essaybox">
        <b>Câu tự luận · {side === 'teacher' ? 'đơn vị tổ chức' : 'giáo viên'} chấm</b>
        <div className="formgrid g3">
          <label className="field"><span>Điểm tối đa</span><input type="number" min={0.5} max={10} step={0.5} value={form.points ?? 1} onChange={e => set({ points: Number(e.target.value) })} /></label>
          <label className="field"><span>Học sinh trả lời bằng</span><select value={form.essay_mode ?? 'both'} onChange={e => set({ essay_mode: e.target.value as Form['essay_mode'] })}>
            {Object.entries(ESSAY_MODE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="field"><span>Số chữ tối đa</span><input type="number" min={10} max={5000} value={form.max_words ?? ''} placeholder="Không giới hạn" onChange={e => set({ max_words: e.target.value ? Number(e.target.value) : null })} /></label>
          <label className="field wide"><span>Hướng dẫn chấm (chỉ giáo viên thấy)</span><textarea rows={3} value={form.rubric ?? ''} maxLength={4000} onChange={e => set({ rubric: e.target.value })} placeholder="Ý chính và điểm của từng ý" /></label>
        </div>
        <small className="sub">Câu tự luận chỉ vào đề chọn câu cố định (đề bốc ngẫu nhiên / theo ma trận, đề luyện đào tạo bỏ qua câu tự luận).</small>
      </div> : <div className="field wide"><span>Lựa chọn — đánh dấu {form.kind === 'multi' ? 'các' : ''} đáp án đúng</span>
        <div className="optedit">{opts.map((o, i) => <label key={i}>
          <input type={form.kind === 'multi' ? 'checkbox' : 'radio'} name="ans" checked={form.answer.includes(i)} onChange={() => toggle(i)} aria-label={'Đáp án ' + letter(i)} />
          <b>{letter(i)}</b>
          <input value={o} disabled={form.kind === 'truefalse'} onChange={e => { const x = [...form.options]; x[i] = e.target.value; set({ options: x }) }} aria-label={'Lựa chọn ' + letter(i)} />
        </label>)}</div>
        {form.kind !== 'truefalse' && form.options.length < 8 && <button type="button" className="xbtn" onClick={() => set({ options: [...form.options, ''] })}>+ Thêm lựa chọn</button>}
      </div>}
      <label className="field wide"><span>{form.kind === 'essay' ? 'Đáp án mẫu' : 'Giải thích'} (hiện cho {side === 'student' ? 'học sinh' : 'người làm'} khi xem đáp án)</span><textarea rows={2} value={form.explain} onChange={e => set({ explain: e.target.value })} /></label>
      {buttons && <div className="actions wide"><button type="button" onClick={() => setForm(null)}>Huỷ</button><button className="primary">Lưu</button></div>}
      {canShare && <label className="field inline wide"><input type="checkbox" checked={form.shared} onChange={e => set({ shared: e.target.checked })} /> Dùng chung cho các đơn vị trực thuộc</label>}
    </form>
  )
}
