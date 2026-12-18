import React, { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { TrackChip, TrackSelect } from '../components/TrackName'
import { StatusSwitch, onOffSteps } from '../components/StatusSwitch'
import { InfoTip } from '../components/InfoTip'
import { supabase } from '../lib/supabase'
import { useStemTracks, type StemTrack, trackLabel } from '../lib/stemTracks'
import { trackName } from '../lib/stemTracks'
import { TrackName } from '../components/TrackName'
import { fmtGrades, gradeName, gradeShort } from '../lib/eduLevels'
import { frameErr, loadFrame, loadPackages, type MaterialGroup, type PackageItem, type ProgramModule, type ProgramPackage, type ProgramTopic } from '../lib/programFrame'
import { PROGRAM_COLOR } from './teacher/common'
import { DataTable, SideSplit, type Col } from '../components/DataTable'
import { GroupTree, inGroup, useGroupSel } from '../components/GroupTree'
import { TreeHead } from '../components/TreeHead'
import { HeadAction } from '../components/PageFrame'
import { DetailHead } from '../components/DetailHead'
import { ElView, HeadSave } from '../components/ElView'
import { SplitPane, SpInfo } from '../components/SplitPane'
import { ActionBar, type Act } from '../components/ActionBar'
import { Chip } from './dist/Editor'
import { OneLine } from '../components/LongCell'
import { FitScreen } from '../components/FitScreen'
import { Drawer } from '../components/Drawer'
import { TopicContents } from './topicContents'
import { TopicForm, type TopicDraft } from './topicInfo'
import { Pop, type RowAction } from '../components/ProTools'
import { Icon } from '../components/Icon'
import { PartsCell, StatusPill, fullCount, partsText, statusText, useTopicParts } from '../lib/topicParts'

// Khung chương trình (147): KDI chọn loại chương trình → danh sách học phần → chủ đề theo từng khối.
// Học phần dùng chung giữa các gói và các khối (CT1, CT4 có một học phần "CHUNG"); mỗi chủ đề thuộc một khối, có thứ tự cố định
// (trường không đổi được thứ tự). Xem theo khối: toàn bộ chủ đề của một khối, theo thứ tự học phần → chủ đề, kèm tổng số tiết.

const chip = (code: string) => <span className="progchip" style={{ background: PROGRAM_COLOR[code], color: '#fff' }}>{trackLabel(code)}</span>
const pill = (on: boolean) => <Chip tone={on ? 'good' : ''}>{on ? 'Đang dùng' : 'Ngừng dùng'}</Chip>
const sum = (ts: ProgramTopic[]) => ts.reduce((s, t) => s + (t.periods || 0), 0)


/** trackCode: chỉ một loại CT (trang chi tiết loại ở tab Loại chương trình), cây Khối › Học phần; nút thêm chủ đề nằm ngay trên bảng (cạnh nút đổi kiểu xem).
 *  noAdd: không có nút thêm chủ đề trong khung; addRef: trang ngoài tự đặt nút "+ Thêm chủ đề/ dự án" (vd đầu trang Tất cả chủ đề) và gọi addRef.current(). startMode: kiểu xem lúc mở (mặc định theo lần chọn trước). */
export function ProgramFrame({ trackCode, noAdd, addRef, startMode }: { trackCode?: string; noAdd?: boolean; addRef?: React.MutableRefObject<(() => void) | null>; startMode?: 'list' | 'grid' } = {}) {
  const { tracks } = useStemTracks()
  const active = tracks.filter(t => trackCode ? t.code === trackCode : t.active !== false)
  const [admin, setAdmin] = useState(false)
  const [modules, setModules] = useState<ProgramModule[]>([])
  const [topics, setTopics] = useState<ProgramTopic[]>([])
  const [msg, setMsg] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [editMod, setEditMod] = useState<ProgramModule | null>(null)
  const modSave = useRef<(() => void) | null>(null)
  const [editTopic, setEditTopic] = useState<TopicDraft | null>(null)
  // Thêm học phần mới từ form chủ đề: giữ bản nháp chủ đề, lưu học phần xong quay lại form chủ đề với học phần mới
  const [afterMod, setAfterMod] = useState<TopicDraft | null>(null)
  const [viewId, setViewId] = useState<string | null>(null)
  const [treeSel, setTreeSel] = useState<Record<string, string>>({})
  const reload = () => loadFrame().then(r => { setModules(r.modules); setTopics(r.topics); setMsg(r.error) })
  useEffect(() => { supabase.rpc('is_platform_admin').then(({ data }) => setAdmin(!!data)); reload() }, [])
  // Mặc định không chọn mục nào trên cây (bảng hiện mọi loại CT); loại CT đang làm việc = nhánh gốc đang chọn, chưa chọn thì lấy loại đầu
  const allSel = treeSel['*'] ?? ''
  const track = tracks.find(t => t.code === allSel.split('/')[0]) ?? active[0]
  const mods = modules.filter(m => m.track_code === track?.code)
  const topicsOf = (id: string) => topics.filter(t => t.module_id === id).sort((a, b) => a.grade - b.grade || a.seq - b.seq)
  const trackTopics = topics.filter(t => mods.some(m => m.id === t.module_id))
  const grades = [...new Set(trackTopics.map(t => t.grade))].sort((a, b) => a - b)

  async function delModule(m: ProgramModule) {
    if (!confirm(`Xoá học phần "${m.name}"? Chỉ xoá được khi học phần chưa có chủ đề.`)) return
    const { data, error } = await supabase.from('program_modules').delete().eq('id', m.id).select('id')
    if (error) return setMsg(frameErr(error.message + ' ' + (error.code ?? '')))
    if (!data?.length) return setMsg(frameErr('row-level'))
    setOpenId(null); setMsg(''); reload()
  }
  async function delTopic(t: ProgramTopic) {
    if (!confirm(`Xoá chủ đề "${t.title}" (${gradeName(t.grade)})?`)) return
    const { data, error } = await supabase.from('program_topics').delete().eq('id', t.id).select('id')
    if (error) return setMsg(frameErr(error.message + ' ' + (error.code ?? '')))
    if (!data?.length) return setMsg(frameErr('row-level'))
    setViewId(null); setMsg(''); reload()
  }
  // Kéo thả đổi thứ tự: học phần (sort) trong một loại, chủ đề (seq) trong một khối
  async function reorder(table: 'program_modules' | 'program_topics', col: 'sort' | 'seq', list: { id: string }[], from: string, to: string, cur: (x: any) => number) {
    const ids = list.map(x => x.id), i = ids.indexOf(from), j = ids.indexOf(to)
    if (i < 0 || j < 0 || i === j) return
    const next = [...list]; const [x] = next.splice(i, 1); next.splice(j, 0, x)
    const res = await Promise.all(next.map((r, k) => cur(r) === k + 1 ? null : supabase.from(table).update({ [col]: k + 1 }).eq('id', r.id)))
    const e = res.find(r => r?.error)?.error
    if (e) setMsg(frameErr(e.message + ' ' + (e.code ?? '')))
    reload()
  }
  const moveTopic = (list: ProgramTopic[]) => (from: string, to: string) => reorder('program_topics', 'seq', list, from, to, (t: ProgramTopic) => t.seq)
  // Ngăn học phần × khối (chốt 17/12): kéo ⠿ đổi Thứ tự bài; kéo sang nhóm khác (HP1, HP2, Dùng chung) thì đổi luôn Phần. Lưu ngay, đánh lại số cả ô.
  async function moveInCell(list: ProgramTopic[], from: string, to: string, split: boolean) {
    const r = moveCell(list, from, to, split); if (!r) return
    const old = new Map(list.map(t => [t.id, t]))
    const res = await Promise.all(r.next.map((t, k) => {
      const o = old.get(t.id)!, patch: Record<string, unknown> = {}
      if (o.seq !== k + 1) patch.seq = k + 1
      if ((o.part ?? null) !== (t.part ?? null)) patch.part = t.part ?? null
      return Object.keys(patch).length ? supabase.from('program_topics').update(patch).eq('id', t.id) : null
    }))
    const e = res.find(x => x?.error)?.error
    setMsg(e ? frameErr(e.message + ' ' + (e.code ?? '')) : '')
    reload()
  }
  const flat = track?.use_modules === false
  // Loại không chia học phần: chủ đề nằm trong học phần ẩn (học phần đầu tiên của loại; chưa có thì tạo "CHUNG")
  async function hiddenModule(code = track!.code): Promise<string | null> {
    const first = modules.filter(m => m.track_code === code).sort((a, b) => a.sort - b.sort)[0]
    if (first) return first.id
    const { data, error } = await supabase.from('program_modules').insert({ track_code: code, name: 'CHUNG', sort: 1 }).select('id')
    if (error || !data?.length) { setMsg(frameErr(error ? error.message + ' ' + (error.code ?? '') : 'row-level')); return null }
    reload(); return data[0].id
  }
  const newModFor = (code: string): ProgramModule => ({ id: '', track_code: code, name: '', description: '', periods: null, sort: modules.filter(m => m.track_code === code).reduce((x, m) => Math.max(x, m.sort), 0) + 1, active: true })
  const nextSeqOf = (mod: string, g: number) => topics.filter(t => t.module_id === mod && t.grade === g).reduce((x, t) => Math.max(x, t.seq), 0) + 1
  // Đổi loại CT trong form thêm chủ đề: loại chỉ có chủ đề dùng học phần ẩn; loại có học phần lấy học phần đầu (chưa có thì để trống)
  async function pickTrack(code: string, draft: TopicDraft) {
    const tr = tracks.find(x => x.code === code)
    const id = tr?.use_modules === false ? await hiddenModule(code) : modules.filter(m => m.track_code === code && m.active !== false).sort((a, b) => a.sort - b.sort)[0]?.id ?? ''
    if (id == null) return
    setEditTopic({ ...draft, track_code: code, module_id: id, seq: id ? nextSeqOf(id, draft.grade) : 1 })
  }
  async function addFlatTopic(g: number) {
    const id = await hiddenModule(); if (!id) return
    const inG = trackTopics.filter(t => t.grade === g)
    setEditTopic({ module_id: id, grade: g, seq: inG.reduce((x, t) => Math.max(x, t.seq), 0) + 1, code: '', title: '', periods: 1, objectives: '', product: '', main_subject: null, subjects: [], textbook_ref: '', active: true, part: null })
  }


  // ----- Sửa học phần / chủ đề -----
  // ----- Chi tiết chủ đề, form sửa: mở bên phải cạnh bảng (split view), không chiếm cả trang -----
  const vt = viewId ? topics.find(t => t.id === viewId) : undefined
  let drawer: React.ReactNode = null
  const inlineMod = !!editMod?.id && editMod.id === openId   // sửa học phần đang xem: sửa tại chỗ, Huỷ · Lưu trên đầu
  if (editMod && !inlineMod) {
    drawer = <Drawer closeOnOutside={false} onClose={() => setEditMod(null)}
      title={<><TrackChip code={editMod.track_code} /> {editMod.id ? 'Sửa học phần' : 'Thêm học phần'}</>}>
      <ModuleForm m={editMod} onCancel={() => { setEditMod(null); if (afterMod) { setEditTopic(afterMod); setAfterMod(null) } }}
        onSaved={async id => { const back = afterMod; setEditMod(null); setAfterMod(null); await reload(); if (back) setEditTopic({ ...back, module_id: id, seq: 1 }) }}
        onDelete={editMod.id ? () => { const m = editMod; setEditMod(null); delModule(m) } : undefined} />
    </Drawer>
  } else if (editTopic) {
    const m = modules.find(x => x.id === editTopic.module_id)
    // Loại CT của form: theo học phần, chưa có học phần thì theo loại đã chọn trong form (trống khi chưa chọn gì trên cây)
    const tc = m?.track_code ?? editTopic.track_code ?? '', ft = tracks.find(x => x.code === tc)
    drawer = <Drawer closeOnOutside={false} onClose={() => setEditTopic(null)} onBack={editTopic.id && viewId ? () => setEditTopic(null) : undefined}
      title={<><TrackChip code={tc} /> {editTopic.id ? 'Sửa chủ đề/ dự án' : 'Thêm chủ đề/ dự án'}</>}>
      <TopicForm key={editTopic.id ?? 'new-' + tc + '-' + editTopic.module_id} t={editTopic} track={ft} nextSeq={nextSeqOf}
        trackPick={{ tracks: active, value: tc, onChange: editTopic.id ? undefined : (code, draft) => pickTrack(code, draft) }}
        modules={!editTopic.id && ft && ft.use_modules !== false ? modules.filter(x => x.track_code === tc && x.active !== false).sort((a, b) => a.sort - b.sort) : undefined}
        onNewModule={!editTopic.id && tc ? draft => { setMsg(''); setAfterMod({ ...draft, track_code: tc }); setEditTopic(null); setEditMod(newModFor(tc)) } : undefined}
        onCancel={() => setEditTopic(null)} onSaved={async (next, id) => { setEditTopic(null); await reload(); if (next && id) { setMsg(''); setViewId(id) } }} />
    </Drawer>
  } else if (vt) {
    const m = modules.find(x => x.id === vt.module_id)
    const acts: Act[] = admin ? [
      { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: () => delTopic(vt) },
    ] : []
    drawer = <Drawer onClose={() => setViewId(null)} title={<><TrackChip code={m?.track_code} /> {vt.title} <StatusPill t={vt} ver={admin} /></>}
      actions={acts.length ? <ActionBar items={acts} /> : undefined}>
      <TopicContents topic={vt} admin={admin} onTopicChanged={reload} module={m} />
    </Drawer>
  }

  // ----- Chi tiết học phần: chủ đề theo khối -----
  const cur = openId ? modules.find(m => m.id === openId) : undefined
  if (cur && inlineMod && editMod) {
    return <ElView back="Chi tiết học phần" onBack={() => setEditMod(null)} title={<><TrackChip code={cur.track_code} /> Sửa học phần</>}
      actions={<HeadSave onCancel={() => setEditMod(null)} onSave={() => modSave.current?.()} />}>
      <ModuleForm key={editMod.id} m={editMod} saveRef={modSave} onCancel={() => setEditMod(null)} onSaved={async () => { setEditMod(null); await reload() }} />
    </ElView>
  }
  if (cur) {
    const ts = topicsOf(cur.id)
    const gs = [...new Set(ts.map(t => t.grade))]
    const nextSeq = (g: number) => ts.filter(t => t.grade === g).reduce((x, t) => Math.max(x, t.seq), 0) + 1
    const blank = (g: number): TopicDraft => ({ module_id: cur.id, grade: g, seq: nextSeq(g), code: '', title: '', periods: 1, objectives: '', product: '', main_subject: null, subjects: [], textbook_ref: '', active: true, part: null })
    const acts: Act[] = admin ? [
      { key: 'add', label: '+ Thêm chủ đề/ dự án', kind: 'primary', onClick: () => setEditTopic(blank(gs[gs.length - 1] ?? 1)) },
      { key: 'edit', label: 'Sửa học phần', icon: 'pencil', onClick: () => setEditMod(cur) },
      { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: () => delModule(cur) },
    ] : []
    return <>
      <DetailHead back="Tất cả chủ đề" onBack={() => { setOpenId(null); setMsg('') }} title={<><TrackChip code={cur.track_code} /> {cur.name}</>} extra={!admin && pill(cur.active)} />
      <div className="bar"><small className="sub">{ts.length} chủ đề · {sum(ts)} tiết · {gs.length ? fmtGrades(gs) : 'chưa có khối'}{cur.description ? ' · ' + cur.description : ''}</small>
        {acts.length > 0 && <div className="tools"><ActionBar items={acts} /></div>}</div>
      {msg && <p className="msg" role="status">{msg}</p>}
      {!gs.length && <p className="sub">Học phần chưa có chủ đề.{admin ? ' Bấm "+ Thêm chủ đề/ dự án".' : ''}</p>}
      {gs.length > 0 && <ModuleTopicTable ts={ts} grades={gs.sort((a, b) => a - b)} admin={admin} onOpen={t => { setMsg(''); setViewId(t.id) }}
        moveTopic={moveTopic} />}
      {drawer}
    </>
  }

  // ----- Danh sách: cây bên trái (Khối · Học phần › Khối · Loại CT › Khối › Học phần), bảng chủ đề bên phải, vừa một màn hình -----
  const all = true
  const sel = allSel
  // Bấm mục đang chọn lần nữa thì bỏ chọn (giống cây Học liệu)
  const setSel = (k: string) => setTreeSel({ ...treeSel, '*': k === sel ? '' : k })
  const selGrade = (() => { const m = /\/g?(\d+)$/.exec(sel); return m ? Number(m[1]) : null })()
  const selMod = mods.find(m => m.id === sel.split('/')[1])
  const newMod = () => setEditMod({ id: '', track_code: track!.code, name: '', description: '', periods: null, sort: mods.reduce((x, m) => Math.max(x, m.sort), 0) + 1, active: true })
  // Thêm chủ đề: điền sẵn học phần, khối theo mục đang chọn trên cây (chưa chọn học phần thì lấy học phần đầu)
  const addTopic = () => { setMsg('')
    if (!sel && !trackCode) return setEditTopic({ module_id: '', grade: 1, seq: 1, code: '', title: '', periods: 1, objectives: '', product: '', main_subject: null, subjects: [], textbook_ref: '', active: true, part: null })
    if (flat) return addFlatTopic(selGrade ?? 1)
    const m = selMod ?? mods.filter(x => x.active !== false).sort((a, b) => a.sort - b.sort)[0]
    if (!m) return newMod()
    const ts = topicsOf(m.id), g = selGrade ?? ts[ts.length - 1]?.grade ?? 1
    setEditTopic({ module_id: m.id, grade: g, seq: nextSeqOf(m.id, g), code: '', title: '', periods: 1, objectives: '', product: '', main_subject: null, subjects: [], textbook_ref: '', active: true, part: null }) }
  const canAdd = admin && !!track && !noAdd
  if (addRef) addRef.current = admin && track ? addTopic : null
  const acts = canAdd ? <>
    <button type="button" className="primary" onClick={addTopic}>+ Thêm chủ đề/ dự án</button>
  </> : undefined
  return <>
    {msg && <p className="msg" role="status">{msg}</p>}
    <FrameTree tracks={active} all={all} single={!!trackCode} startMode={startMode} modules={modules} topics={topics} sel={sel} onSel={setSel} actions={acts} busy={!!drawer}
      onAdd={canAdd ? addTopic : undefined}
      rowMenu={admin ? t => [{ label: 'Sửa', onClick: () => { setMsg(''); setEditTopic(t) } }, { label: 'Xoá', danger: true, onClick: () => delTopic(t) }] : undefined}
      onMoveTopic={admin ? moveInCell : undefined}
      onOpen={t => { setMsg(''); setViewId(t.id) }} />
    {drawer}
  </>
}

type FNode = { key: string; label: React.ReactNode; sub?: string; count: number; dim?: boolean; kids?: FNode[] }
const keyOfTopic = (t: ProgramTopic, m: ProgramModule | undefined, flat: boolean) => flat ? `${m?.track_code}/${t.grade}` : `${m?.track_code}/${t.module_id}/${t.grade}`
const under = (k: string, sel: string) => k === sel || k.startsWith(sel + '/')
/** Chủ đề (khoá k, khối g) có thuộc mục đang chọn không; mục khối của cây Tất cả có dạng `${loại}/g${khối}` */
const inSel = (k: string, g: number, sel: string) => { if (!sel) return true; const m = /^(.+)\/g(\d+)$/.exec(sel)
  return m ? k.startsWith(m[1] + '/') && g === Number(m[2]) : under(k, sel) }
/** Nút cây có chứa mục đang chọn không (để tự mở nhánh) */
const has = (n: FNode, sel: string): boolean => !!sel && sel.startsWith(n.key + '/') || !!n.kids?.some(k => k.key === sel || has(k, sel))

/** Khung chương trình dạng cây: trái là cây (đếm số chủ đề, dòng nhỏ là số tiết), phải là bảng chủ đề của mục đang chọn.
 *  Cả khung vừa một màn hình; cây và bảng cuộn riêng bên trong. */
function FrameTree({ tracks, all, single, startMode, modules, topics, sel, onSel, onOpen, actions, rowMenu, busy, onAdd, onEditMod, onMoveTopic }: {
  tracks: StemTrack[]; all: boolean; single?: boolean; startMode?: 'list' | 'grid'; modules: ProgramModule[]; topics: ProgramTopic[]; sel: string; onSel: (k: string) => void
  onOpen: (t: ProgramTopic) => void; actions?: React.ReactNode; rowMenu?: (t: ProgramTopic) => RowAction[]
  /** Đang mở ngăn khác (xem / sửa chủ đề): tạm ẩn ngăn chủ đề của ô, đóng ngăn kia thì hiện lại */
  busy?: boolean; onAdd?: () => void; onEditMod?: () => void
  /** KDI: kéo ⠿ trong ngăn ô học phần × khối */
  onMoveTopic?: (list: ProgramTopic[], from: string, to: string, split: boolean) => void
}) {
  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  // Mặc định là Tổng hợp; chỉ nhớ khi người dùng đã chọn Danh sách
  const [mode, setModeS] = useState<'list' | 'grid'>(() => { if (startMode) return startMode; try { return localStorage.getItem('frame-mode') === 'list' ? 'list' : 'grid' } catch { return 'grid' } })
  const setMode = (m: 'list' | 'grid') => { setModeS(m); try { localStorage.setItem('frame-mode', m) } catch { /* bỏ qua */ } }
  const [cell, setCell] = useState<string | null>(null)
  const parts = useTopicParts()
  // Ô tìm của bảng Tổng hợp: ô chỉ đếm các chủ đề khớp
  const [q, setQ] = useState(''), [by, setBy] = useState(''), [byEl, setByEl] = useState<HTMLElement | null>(null)
  const modeSw = <div className="seg frmode" role="group" aria-label="Kiểu xem">
    <button type="button" className={mode === 'grid' ? 'on' : ''} aria-pressed={mode === 'grid'} onClick={() => setMode('grid')}>▦ Tổng hợp</button>
    <button type="button" className={mode === 'list' ? 'on' : ''} aria-pressed={mode === 'list'} onClick={() => { setCell(null); setMode('list') }}>☰ Danh sách</button></div>
  // Nút thêm / sửa đứng cùng một chỗ ở cả hai kiểu xem: góc phải, ngay trước nút chuyển kiểu xem.
  // Trang chi tiết loại (single): hàng tab bị ẩn nên nút nằm ngay trên bảng, không đưa lên HeadAction
  const rightTools = <>{actions && (single ? <span className="sysright">{actions}</span> : <HeadAction>{actions}</HeadAction>)}{modeSw}</>
  const modOf = useMemo(() => new Map(modules.map(m => [m.id, m])), [modules])
  const trOf = (code?: string) => tracks.find(t => t.code === code)
  const isFlat = (code?: string) => trOf(code)?.use_modules === false
  const ts = useMemo(() => topics.filter(t => t.active !== false && tracks.some(tr => tr.code === modOf.get(t.module_id)?.track_code)).map(t => {
    const m = modOf.get(t.module_id)!
    return { t, m, key: keyOfTopic(t, m, isFlat(m.track_code)) }
  }), [topics, tracks, modOf])
  const tiet = (l: { t: ProgramTopic }[]) => l.reduce((x, r) => x + (r.t.periods || 0), 0)
  const gradeNodes = (pre: string, l: typeof ts): FNode[] => [...new Set(l.map(r => r.t.grade))].sort((a, b) => a - b).map(g => {
    const x = l.filter(r => r.t.grade === g); return { key: `${pre}/${g}`, label: gradeName(g), sub: `${tiet(x)} tiết`, count: x.length } })
  // Chế độ Tất cả: Loại CT › Khối › Học phần (giống cây Học liệu); nút khối có khoá `${loại}/g${khối}`, nút học phần trùng khoá chủ đề
  const gradeModNodes = (tr: StemTrack, l: typeof ts): FNode[] => [...new Set(l.map(r => r.t.grade))].sort((a, b) => a - b).map(g => {
    const x = l.filter(r => r.t.grade === g)
    const ms = modules.filter(m => m.track_code === tr.code && x.some(r => r.m.id === m.id)).sort((a, b) => a.sort - b.sort)
    return { key: `${tr.code}/g${g}`, label: gradeName(g), sub: `${ms.length} học phần · ${tiet(x)} tiết`, count: x.length,
      kids: ms.map(m => { const y = x.filter(r => r.m.id === m.id); return { key: `${tr.code}/${m.id}/${g}`, label: m.name, sub: `${tiet(y)} tiết`, count: y.length } }) }
  })
  const trackKids = (tr: StemTrack, src: typeof ts): FNode[] => {
    const l = src.filter(r => r.m.track_code === tr.code)
    if (tr.use_modules === false) return gradeNodes(tr.code, l)
    if (all) return gradeModNodes(tr, l)
    return modules.filter(m => m.track_code === tr.code && m.active !== false).sort((a, b) => a.sort - b.sort).map(m => {
      const x = l.filter(r => r.m.id === m.id), gs = [...new Set(x.map(r => r.t.grade))].sort((a, b) => a - b)
      return { key: `${tr.code}/${m.id}`, label: m.name, sub: x.length ? `${fmtGrades(gs)} · ${tiet(x)} tiết` : 'chưa có chủ đề', count: x.length, dim: !x.length, kids: gradeNodes(`${tr.code}/${m.id}`, x) }
    })
  }
  // Cây dựng từ các chủ đề khớp bộ lọc của bảng (src); khi đang lọc thì ẩn nhánh 0 chủ đề, trừ mục đang chọn và nhánh chứa nó
  // Một loại CT (trang chi tiết loại): Tất cả › Khối › Học phần; loại chỉ có chủ đề: Tất cả › Khối
  const rootsOf = (src: typeof ts): FNode[] => single && tracks[0] ? (() => { const tr = tracks[0], l = src.filter(r => r.m.track_code === tr.code)
      return [{ key: '', label: 'Tất cả', sub: `${tiet(l)} tiết`, count: l.length }, ...(tr.use_modules === false ? gradeNodes(tr.code, l) : gradeModNodes(tr, l))] })()
    : all
    // Mục "Tất cả" đứng đầu (khoá rỗng = không lọc), rồi đến từng loại CT
    ? [{ key: '', label: 'Tất cả', sub: `${tiet(src)} tiết`, count: src.length }, ...tracks.map(tr => { const l = src.filter(r => r.m.track_code === tr.code); const nm = modules.filter(m => m.track_code === tr.code && m.active !== false).length
        return { key: tr.code, label: <>{chip(tr.code)} {tr.name}</>, sub: tr.use_modules === false ? `chỉ có chủ đề · ${tiet(l)} tiết` : `${nm} học phần · ${tiet(l)} tiết`, count: l.length, kids: trackKids(tr, src) } })]
    : tracks[0] ? [{ key: tracks[0].code, label: 'Tất cả', sub: `${tiet(src)} tiết`, count: src.length }, ...trackKids(tracks[0], src)] : []
  const prune = (ns: FNode[]): FNode[] => ns.filter(n => n.key === '' || n.count > 0 || n.key === sel || has(n, sel)).map(n => n.kids ? { ...n, kids: prune(n.kids) } : n)
  const item = (n: FNode, depth: number): React.ReactNode => {
    const inside = sel !== n.key && has(n, sel), isOpen = open[n.key] ?? inside
    const btn = <button type="button" className={'gtitem' + (sel === n.key ? ' on' : '') + (n.dim ? ' gtnone' : '')} aria-pressed={sel === n.key}
      title={`${n.count} chủ đề`} onClick={() => { onSel(n.key); if (sel !== n.key && n.kids?.length) setOpen({ ...open, [n.key]: true }) }}>
      <span className="gtlbl">{n.label}{n.sub && <small className="gtsubl">{n.sub}</small>}</span><span className="gtcnt" title={`${n.count} chủ đề`}>{n.count}</span></button>
    if (!n.kids?.length) return <div key={n.key} className="gtrow">{depth > 0 || (all && n.key !== '') ? <span className="gtcaret" aria-hidden /> : null}{btn}</div>
    return <div key={n.key} className="gtlv">
      <div className="gtrow"><button type="button" className="gtcaret" aria-expanded={isOpen} aria-label={isOpen ? 'Thu gọn' : 'Mở'}
        onClick={() => setOpen({ ...open, [n.key]: !isOpen })}>{isOpen ? '▾' : '▸'}</button>{btn}</div>
      {isOpen && <div className="gtsub">{n.kids.map(k => item(k, depth + 1))}</div>}
    </div>
  }
  // Bảng: chủ đề thuộc mục đang chọn, nhóm theo các cấp nằm dưới mục chọn (Loại CT › Khối › Học phần › HP1/HP2)
  const order = (r: typeof ts[number]) => [tracks.findIndex(t => t.code === r.m.track_code), r.t.grade, r.m.sort, r.t.part || 3, r.t.seq]
  const rows = [...ts].sort((a, b) => { const x = order(a), y = order(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0 })
  const split = new Set(ts.filter(r => r.t.part).map(r => r.key))
  type R = typeof ts[number]
  const dash = <small className="sub">—</small>
  const partName = (r: R) => !split.has(r.key) ? '' : r.t.part ? `HP${r.t.part}` : 'Dùng chung'
  const cols: Col<R>[] = [
    // Độ rộng mặc định theo tỉ lệ; phần dư dồn cho cột Chủ đề/ Dự án
    { key: 'grade', label: 'Khối', w: '7%', text: r => gradeName(r.t.grade), cell: r => gradeName(r.t.grade) },
    { key: 'title', label: 'Chủ đề/ Dự án', fixed: true, thClass: 'c-ttl', text: r => r.t.title, cell: r => <b>{r.t.title}</b> },
    { key: 'seq', label: 'Thứ tự bài', w: '8%', text: r => String(r.t.seq), cell: r => `Bài ${r.t.seq}` },
    { key: 'periods', label: 'Số tiết', w: '6%', text: r => String(r.t.periods), cell: r => r.t.periods },
    { key: 'parts', label: 'Nội dung', w: '10%', text: r => partsText(parts, r.t.id), cell: r => <PartsCell m={parts} topicId={r.t.id} /> },
    { key: 'st', label: 'Trạng thái', w: '9%', text: r => statusText(r.t, parts, !!rowMenu), cell: r => <StatusPill t={r.t} ver={!!rowMenu} /> },
    { key: 'part', label: 'Phần', w: '7%', text: partName, cell: r => partName(r) || dash },
    { key: 'mod', label: 'Học phần', w: '18%', text: r => isFlat(r.m.track_code) ? '' : r.m.name, cell: r => isFlat(r.m.track_code) ? dash : r.m.name },
    { key: 'main', label: 'Môn chủ trì', off: true, text: r => r.t.main_subject ?? '', cell: r => r.t.main_subject || dash },
    { key: 'subs', label: 'Môn phối hợp', off: true, text: r => r.t.subjects.join(', '), values: r => r.t.subjects, cell: r => r.t.subjects.join(', ') || dash },
    { key: 'obj', label: 'Yêu cầu cần đạt', off: true, text: r => r.t.objectives, cell: r => <OneLine text={r.t.objectives} /> },
    { key: 'prod', label: 'Sản phẩm', off: true, text: r => r.t.product ?? '', cell: r => <OneLine text={r.t.product ?? ''} /> },
    { key: 'track', label: 'Loại CT', off: true, text: r => trackName(r.m.track_code), cell: r => <TrackName code={r.m.track_code} /> },
  ]
  const BY: [string, string, (r: R) => string][] = [['title', 'Chủ đề/ Dự án', r => r.t.title], ['mod', 'Học phần', r => isFlat(r.m.track_code) ? '' : r.m.name],
    ['subj', 'Môn học', r => [r.t.main_subject ?? '', ...r.t.subjects].join(' ')], ['obj', 'Yêu cầu cần đạt', r => r.t.objectives], ['prod', 'Sản phẩm', r => r.t.product ?? '']]
  const fq = foldVi(q.trim()), fs = BY.filter(b => !by || b[0] === by)
  const allTs = ts, gridTs = fq ? ts.filter(r => fs.some(b => foldVi(b[2](r)).includes(fq))) : ts
  if (mode === 'grid') {
    // Tổng hợp theo khối: mỗi cột một khối, mỗi hàng một học phần (loại chỉ có chủ đề: một hàng); ô = số chủ đề · số tiết, bấm để xem danh sách
    // Luôn hiện đủ 12 khối (K1–K12), khối chưa có chủ đề để trống
    const gs = Array.from({ length: 12 }, (_, i) => i + 1)
    const all0 = allTs, ts = gridTs
    // Bấm ô: chọn mục đó (để nút thêm / sửa điền sẵn) và mở ngăn bên phải với danh sách chủ đề, không chuyển sang Danh sách
    const pick = (k: string) => { if (sel !== k) onSel(k); setCell(k) }
    const cellOf = (l: typeof ts, k: (g: number) => string, c: string) => gs.map(g => { const x = l.filter(r => r.t.grade === g), key = k(g)
      return <td key={g} style={{ textAlign: 'center' }}>{x.length ? <button type="button" className={'frcell' + (cell === key || sel === key ? ' on' : '')} style={{ '--k': c } as React.CSSProperties}
        title={`Xem ${x.length} chủ đề`} aria-pressed={cell === key} onClick={() => pick(key)}>
        <span><b>{x.length}</b> <small className="frcd">CĐ</small></span><small>{tiet(x)} tiết</small></button> : null}</td> })
    // Ngăn chủ đề của ô đang bấm
    let side: React.ReactNode = null
    if (cell && !busy) {
      const [tc, a, b] = cell.split('/'), tr = trOf(tc), m = b !== undefined ? modOf.get(a) : undefined, g = Number(b ?? a)
      const list = ts.filter(r => r.key === cell).sort((x, y) => (x.t.part || 3) - (y.t.part || 3) || x.t.seq - y.t.seq)
      const hp = [1, 2].map(p => list.filter(r => r.t.part === p).length)
      const isSplit = split.has(cell), lt = list.map(r => r.t)
      // Kéo ⠿ (KDI, không kéo khi đang tìm vì danh sách thiếu dòng): thả lên dòng = vào chỗ dòng đó, thả lên dòng nhóm = lên đầu nhóm
      const canMove = !!onMoveTopic && !fq && list.length > 1
      const endDrag = () => { setDrag(null); setOver(null) }
      const dropOn = (to: string) => ({
        onDragOver: (e: React.DragEvent) => { if (!drag) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over !== to) setOver(to) },
        onDrop: (e: React.DragEvent) => { e.preventDefault(); const f = drag; endDrag(); if (f && f !== to) onMoveTopic!(lt, f, to, isSplit) } })
      const sim = drag && over ? moveCell(lt, drag, over, isSplit) : null
      const simAt = sim ? sim.next.findIndex(t => t.id === drag) : -1, moved = sim && drag ? lt.find(t => t.id === drag) : undefined
      const hint = sim && moved ? `${isSplit && (moved.part ?? 0) !== (sim.part ?? 0) ? `Chuyển sang ${sim.part ? 'HP' + sim.part : 'Dùng chung'} · ` : ''}bài ${simAt + 1}` : ''
      const down = (to: string) => { const i = lt.findIndex(t => t.id === drag), j = lt.findIndex(t => t.id === to); return i >= 0 && j > i }
      const ccols: Col<R>[] = [
        { key: 'seq', label: '#', thClass: 'fc-no', text: r => String(r.t.seq), cell: r => canMove
          ? <span className="fcdrag"><span className="sldrag" draggable title="Kéo để đổi thứ tự" aria-label={`Kéo ${r.t.title} để đổi thứ tự`} onClick={e => e.stopPropagation()}
            onDragStart={e => { setDrag(r.t.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', r.t.id); const tr = (e.target as HTMLElement).closest('tr'); if (tr) e.dataTransfer.setDragImage(tr, 20, 16) }}
            onDragEnd={endDrag}>⠿</span><span className="sub">{r.t.seq}</span></span>
          : <span className="sub">{r.t.seq}</span> },
        { key: 'title', label: 'Chủ đề/ Dự án', fixed: true, text: r => r.t.title, cell: r => <b>{r.t.title}</b> },
        { key: 'periods', label: 'Số tiết', thClass: 'fc-per', text: r => String(r.t.periods), cell: r => r.t.periods },
        { key: 'parts', label: 'Nội dung', thClass: 'fc-parts', text: r => partsText(parts, r.t.id), cell: r => <PartsCell m={parts} topicId={r.t.id} /> },
        { key: 'st', label: 'Trạng thái', thClass: 'fc-st', text: r => statusText(r.t, parts, !!rowMenu), cell: r => <StatusPill t={r.t} ver={!!rowMenu} /> },
      ]
      // Học phần chia HP1 / HP2: nhóm danh sách theo phần (dòng nhóm: tên phần · số chủ đề · số tiết), không cần cột Phần
      const partKey = (r: R) => r.t.part || 0
      const partGroup = split.has(cell) ? (r: R, prev: R | undefined, span: number, shown: R[]) => prev && partKey(prev) === partKey(r) ? null : (() => {
        const l = shown.filter(x => partKey(x) === partKey(r))
        const to = 'part:' + partKey(r)
        return <tr className={'grprow' + (drag && over === to ? ' slover dn' : '')} {...(canMove ? dropOn(to) : {})}><td colSpan={span}><b>{r.t.part ? `Học phần ${r.t.part} (HP${r.t.part})` : 'Dùng chung'}</b> <small className="sub">· {l.length} chủ đề · {tiet(l)} tiết</small></td></tr> })() : undefined
      side = <Drawer onClose={() => setCell(null)} title={<>{tr && chip(tr.code)} {m ? m.name : tr?.name} · {gradeName(g)}</>}
        actions={<span className="frside-acts">
          {onAdd && <button type="button" className="primary" onClick={onAdd}>+ Thêm chủ đề/ dự án</button>}
        </span>}>
        <p className="sub" style={{ marginTop: 0 }}>{m && tr ? tr.name + ' · ' : ''}{list.length} chủ đề · {tiet(list)} tiết{hp[0] + hp[1] ? ` · HP1 ${hp[0]} chủ đề, HP2 ${hp[1]} chủ đề` : ''}{list.length > 0 && parts ? <> · <b>đủ 6 phần: {fullCount(parts, list.map(r => r.t.id))}/{list.length} chủ đề</b></> : null}</p>
        {hint && <p className="fcdraghint" role="status">Thả để: {hint}</p>}
        <DataTable id="frame-cell-v4" pro noTools noFoot groupRows={partGroup} rows={list}
          rowProps={canMove ? r => ({ ...dropOn(r.t.id), className: 'clickrow' + (drag === r.t.id ? ' sldragging' : drag && over === r.t.id ? ' slover' + (down(r.t.id) ? ' dn' : '') : '') }) : undefined} rowKey={r => r.t.id} cols={ccols} noun="chủ đề" onRow={r => onOpen(r.t)} className="slt frcelltbl"
          rowMenu={rowMenu ? r => rowMenu(r.t) : undefined} empty={<span className="sub">Chưa có chủ đề.</span>} />
      </Drawer>
    }
    return <div className="frgrid">
      <div className="frgridbar">
        <div className="tsrch">
          <label className="tsin"><svg className="ticon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-3.5-3.5" /></svg>
            <input type="search" placeholder="Tìm trong bảng" aria-label="Tìm trong bảng" value={q} onChange={e => setQ(e.target.value)} /></label>
          <button type="button" className="tdd tby" aria-expanded={!!byEl} onClick={e => setByEl(byEl ? null : e.currentTarget)}>Tìm theo: <b>{BY.find(b => b[0] === by)?.[1] ?? 'Tất cả'}</b><span className="tcar" aria-hidden="true" /></button>
        </div>
        <span className="frlegend">CĐ = chủ đề</span>
        {fq && <small className="sub" style={{ margin: 0 }}>{ts.length}/{all0.length} chủ đề khớp</small>}
        <span style={{ flex: 1 }} />{rightTools}</div>
      {byEl && <Pop anchor={byEl} onClose={() => setByEl(null)} className="tmenu tradio">
        {[['', 'Tất cả'], ...BY].map(([k, l]) => <label key={k as string}><input type="radio" name="frgrid-by" checked={by === k} onChange={() => { setBy(k as string); setByEl(null) }} />{l as string}</label>)}
      </Pop>}
      <FitScreen><div className="frgridwrap"><table className="slt frgridtbl">
        <colgroup><col className="frc-name" />{gs.map(g => <col key={g} />)}<col className="frc-tot" /></colgroup>
        <thead><tr><th>Học phần</th>{gs.map(g => <th key={g} style={{ textAlign: 'center' }}>{gradeShort(g)}</th>)}<th style={{ textAlign: 'center' }}>Tổng</th></tr></thead>
        <tbody>{tracks.map(tr => { const l = ts.filter(r => r.m.track_code === tr.code); const c = PROGRAM_COLOR[tr.code] ?? '#64748b'
          // Đang tìm: chỉ giữ học phần / loại CT có chủ đề khớp
          const mods = modules.filter(m => m.track_code === tr.code && m.active !== false && (!fq || l.some(r => r.m.id === m.id))).sort((a, b) => a.sort - b.sort)
          if (fq && !l.length) return null
          return <Fragment key={tr.code}>
            {!single && <tr className={'frgrp' + (sel === tr.code ? ' on' : '')} style={{ '--k': c } as React.CSSProperties} onClick={() => onSel(tr.code)} title="Chọn loại CT này"><td colSpan={gs.length + 2}>{chip(tr.code)} <b>{tr.name}</b> <small className="sub">· {tr.use_modules === false ? 'chỉ có chủ đề' : `${mods.length} học phần`} · {tiet(l)} tiết</small></td></tr>}
            {tr.use_modules === false
              ? <tr className={sel.startsWith(tr.code + '/') ? 'on' : ''}><td>Chủ đề theo khối</td>{cellOf(l, g => `${tr.code}/${g}`, c)}<td className="frtot"><b>{l.length}</b> <small className="frcd">CĐ</small><small>{tiet(l)} tiết</small></td></tr>
              : mods.map(m => { const x = l.filter(r => r.m.id === m.id), mk = `${tr.code}/${m.id}`
                return <tr key={m.id} className={under(sel, mk) ? 'on' : ''}><td className="frmod" onClick={() => onSel(mk)} title="Chọn học phần này">{x.length ? <b>{m.name}</b> : m.name}</td>{x.length ? cellOf(x, g => `${mk}/${g}`, c)
                  : <td colSpan={gs.length} className="sub" style={{ textAlign: 'center' }}>chưa có chủ đề</td>}<td className="frtot"><b>{x.length}</b> <small className="frcd">CĐ</small><small>{tiet(x)} tiết</small></td></tr> })}
          </Fragment> })}
          {fq && !ts.length && <tr><td colSpan={gs.length + 2} className="sub" style={{ textAlign: 'center', padding: 24 }}>Không có chủ đề nào khớp “{q.trim()}”.</td></tr>}</tbody></table></div></FitScreen>
      {side}
    </div>
  }
  const treeTitle = single ? (tracks[0]?.use_modules === false ? 'Khối' : 'Khối › Học phần') : all ? 'Loại CT › Khối › Học phần' : flatTitle(tracks[0])
  return <div className="fwtree"><DataTable id="frame-topics-v7" right={rightTools} pro colFilter noFoot rows={rows} rowKey={r => r.t.id} cols={cols} noun="chủ đề" onRow={r => onOpen(r.t)}
    className="slt" rowMenu={rowMenu ? r => rowMenu(r.t) : undefined}
    empty={<span className="sub">Chưa có chủ đề.{actions ? ' Bấm "+ Thêm chủ đề/ dự án".' : ''}</span>}
    tree={pre => ({ keep: r => inSel(r.key, r.t.grade, sel), aside: <nav className="gtree" aria-label={treeTitle}>
      <TreeHead title={treeTitle} />
      {(pre.length === ts.length ? rootsOf(pre) : prune(rootsOf(pre))).map(n => item(n, 0))}
    </nav> })} /></div>
}
const flatTitle = (t?: StemTrack) => t?.use_modules === false ? 'Khối' : 'Học phần › Khối'

/** Kéo một chủ đề trong ô học phần × khối (list theo thứ tự đang hiện: phần rồi thứ tự bài).
 *  to = id dòng thả vào (đi xuống: nằm sau dòng đó; đi lên: nằm trước), hoặc 'part:k' = dòng nhóm phần k (0 = Dùng chung): lên đầu nhóm.
 *  Ô chia HP1 / HP2 thì chủ đề nhận phần của chỗ thả. Trả về thứ tự mới (đánh lại số từ 1). */
export function moveCell(list: ProgramTopic[], from: string, to: string, split: boolean): { next: ProgramTopic[]; part: number | null } | null {
  const i = list.findIndex(t => t.id === from); if (i < 0) return null
  const x = list[i], rest = list.filter(t => t.id !== from)
  let at: number, part = x.part ?? null
  if (to.startsWith('part:')) {
    const k = Number(to.slice(5)); at = rest.findIndex(t => (t.part || 0) === k); if (at < 0) return null
    if (split) part = k || null
  } else {
    const j = list.findIndex(t => t.id === to); if (j < 0 || j === i) return null
    at = j; if (split) part = list[j].part ?? null
  }
  const next = [...rest]; next.splice(at, 0, { ...x, part })
  return { next, part }
}

/** Chủ đề của một học phần trong một bảng: nhóm theo khối, trong khối nhóm theo phần HP1 / HP2 (160); chủ đề không ghi phần là "Dùng chung" */
function ModuleTopicTable({ ts, grades, admin, onOpen, moveTopic }: {
  ts: ProgramTopic[]; grades: number[]; admin: boolean; onOpen: (t: ProgramTopic) => void
  moveTopic: (list: ProgramTopic[]) => (from: string, to: string) => void
}) {
  const groups = grades.map(g => {
    const list = ts.filter(t => t.grade === g).sort((a, b) => a.seq - b.seq)
    const split = list.some(t => t.part)
    const parts = split ? [1, 2, 0].map(k => ({ k, list: list.filter(t => (t.part ?? 0) === k) })).filter(x => x.list.length) : [{ k: -1, list }]
    return { g, list, parts }
  })
  // Kéo thả chỉ đổi thứ tự trong cùng nhóm (cùng khối, cùng phần)
  const groupOf = (id: string) => groups.flatMap(x => x.parts).find(x => x.list.some(t => t.id === id))?.list ?? []
  const dnd = useRowDrag((from, to) => { const l = groupOf(from); if (l.some(t => t.id === to)) moveTopic(l)(from, to) })
  const dash = <small className="sub">—</small>
  const N = 7
  // Cây bên trái: Khối › Học phần (giống cây Cấp › Khối); bấm để lọc bảng
  const [sel, setSel] = useGroupSel('mtt')
  const partName = (k: number) => k > 0 ? `Học phần ${k}` : k === 0 ? 'Dùng chung' : ''
  const lbl = (name: string, l: ProgramTopic[]) => <>{name}<br /><small style={MUTED}>{sum(l)} tiết</small></>
  const nodes = groups.map(({ g, list, parts }) => ({ key: String(g), label: lbl(gradeName(g), list), count: list.length,
    kids: parts.some(x => x.k >= 0) ? parts.map(x => ({ key: String(x.k), label: lbl(partName(x.k), x.list), count: x.list.length })) : undefined }))
  const known = sel === 'all' || nodes.some(n => sel === 'a:' + n.key || (n.kids ?? []).some(c => sel === `b:${n.key}|${c.key}`))
  const cur = known ? sel : 'all'
  const shown = groups.map(x => ({ ...x, parts: x.parts.filter(p => inGroup(cur, String(x.g), String(p.k)) || inGroup(cur, String(x.g))) })).filter(x => x.parts.length)
  return <SideSplit aside={<GroupTree nodes={nodes} total={ts.length} sel={cur} onSel={setSel} label="Khối › Học phần" unit="chủ đề" />}>
    <div className="tablewrap"><table className="table slt ttdense">
    <thead><tr><th className="c-no">TT</th><th className="c-ttl">Chủ đề/ Dự án</th><th style={{ width: 80 }}>Số tiết</th><th>Môn chủ trì</th><th>Môn phối hợp</th><th>Yêu cầu cần đạt</th><th>Sản phẩm</th></tr></thead>
    <tbody>{shown.map(({ g, list, parts }) => <Fragment key={g}>
      <tr className="grouprow"><td colSpan={N}><b>{gradeName(g)}</b> <span style={MUTED}>· {list.length} chủ đề · {sum(list)} tiết</span></td></tr>
      {parts.map(({ k, list: pl }) => <Fragment key={k}>
        {k >= 0 && <tr className="partrow"><td colSpan={N} style={{ paddingLeft: 14 }}>
          <span style={{ paddingLeft: 8, borderLeft: `4px solid ${k ? PART_C[k - 1] : 'var(--line)'}` }}>
            <b>{k ? `Học phần ${k} (HP${k})` : 'Dùng chung'}</b> <span style={MUTED}>· {pl.length} chủ đề · {sum(pl)} tiết{k ? '' : ' · gói dùng học phần ở vị trí nào cũng học'}</span></span></td></tr>}
        {pl.map(t => <tr key={t.id} {...(admin ? dnd.row(t.id) : { className: 'clickrow' })} onClick={() => onOpen(t)}>
          <td><span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, whiteSpace: 'nowrap' }}>{admin && dnd.handle(t.id, t.title)}{t.seq}</span></td>
          <td><b>{t.title}</b></td><td>{t.periods}</td><td>{t.main_subject || dash}</td><td>{t.subjects.join(', ') || dash}</td>
          <td><OneLine text={t.objectives} /></td><td><OneLine text={t.product ?? ''} /></td></tr>)}
      </Fragment>)}
    </Fragment>)}</tbody>
  </table></div></SideSplit>
}

/** Kéo thả dòng bảng để đổi thứ tự: tay cầm ⠿ ở ô đầu dòng (giống bảng bài học của chương trình giáo dục) */
function useRowDrag(onMove: (from: string, to: string) => void) {
  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  return {
    handle: (id: string, label: string) => <span className="slact"><span className="sldrag" draggable title="Kéo để đổi vị trí" aria-label={`Kéo ${label} để đổi vị trí`}
      onDragStart={e => { setDrag(id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); const tr = (e.target as HTMLElement).closest('tr'); if (tr) e.dataTransfer.setDragImage(tr, 20, 20) }}
      onDragEnd={() => { setDrag(null); setOver(null) }}>⠿</span></span>,
    row: (id: string) => ({ className: 'clickrow' + (drag === id ? ' sldragging' : over === id && drag ? ' slover' : ''),
      onDragOver: (e: React.DragEvent) => { if (!drag) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over !== id) setOver(id) },
      onDrop: (e: React.DragEvent) => { e.preventDefault(); const f = drag; setDrag(null); setOver(null); if (f && f !== id) onMove(f, id) } }),
  }
}

// Màu phần HP1 / HP2 của chủ đề trong học phần
const PART_C = ['#2563eb', '#0d9488']
const foldVi = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()
/** Tổng quan chủ đề (đầu trang cuộn): nhãn khối / thứ tự / tiết / học phần, 3 thẻ môn và sản phẩm, yêu cầu cần đạt rút gọn */
const MUTED = { color: 'var(--muted)', fontWeight: 400 }

function TopicTable({ list, track, admin, showGrade, weeks, hidePart, onOpen, onMove }: { list: ProgramTopic[]; track?: StemTrack; admin: boolean; showGrade?: boolean; weeks?: boolean; hidePart?: boolean; onOpen: (t: ProgramTopic) => void; onMove?: (from: string, to: string) => void }) {
  const sgk = track?.schedule_mode === 'subject'
  const dnd = useRowDrag(onMove ?? (() => {}))
  // Tuần học: mỗi tuần 1 tiết, chủ đề nhiều tiết kéo dài nhiều tuần (VD: Tuần 1–2)
  const wk = new Map<string, string>(); let at = 1
  for (const t of list) { const n = Math.max(1, t.periods || 1); wk.set(t.id, n > 1 ? `${at}–${at + n - 1}` : String(at)); at += n }
  const dash = <small className="sub">—</small>
  const parts = useTopicParts()
  const cols: Col<ProgramTopic>[] = [
    { key: 'seq', label: weeks ? 'Tuần' : 'Thứ tự bài', fixed: true, thClass: 'c-no', text: t => weeks ? wk.get(t.id) ?? '' : String(t.seq),
      cell: t => <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, whiteSpace: 'nowrap' }}>{admin && onMove && dnd.handle(t.id, t.title)}{weeks ? wk.get(t.id) : t.seq}</span> },
    ...(showGrade ? [{ key: 'g', label: 'Khối', text: (t: ProgramTopic) => gradeName(t.grade), values: (t: ProgramTopic) => [gradeName(t.grade)], cell: (t: ProgramTopic) => gradeName(t.grade) }] : []),
    { key: 'code', label: 'Mã', off: true, text: t => t.code ?? '', cell: t => t.code || dash },
    { key: 'title', label: 'Chủ đề/ Dự án', fixed: true, thClass: 'c-ttl', text: t => t.title,
      cell: t => <b>{t.title}</b> },
    { key: 'p', label: 'Số tiết', text: t => String(t.periods), cell: t => t.periods },
    ...(track?.use_modules !== false && !hidePart ? [{ key: 'part', label: 'Phần', text: (t: ProgramTopic) => t.part ? 'HP' + t.part : 'Chung', values: (t: ProgramTopic) => [t.part ? 'HP' + t.part : 'Chung'],
      cell: (t: ProgramTopic) => t.part ? <span className="pill" style={{ background: PART_C[t.part - 1], color: '#fff' }}>HP{t.part}</span> : <span style={{ color: 'var(--muted)' }}>Chung</span> }] : []),
    { key: 'main', label: 'Môn chủ trì', text: t => t.main_subject ?? '', cell: t => t.main_subject || dash },
    { key: 'subs', label: 'Môn phối hợp', text: t => t.subjects.join(', '), values: t => t.subjects, cell: t => t.subjects.join(', ') || dash },
    { key: 'obj', label: 'Yêu cầu cần đạt', text: t => t.objectives, cell: t => <OneLine text={t.objectives} /> },
    { key: 'prod', label: 'Sản phẩm', text: t => t.product ?? '', cell: t => <OneLine text={t.product ?? ''} /> },
    ...(sgk ? [{ key: 'sgk', label: 'Bài SGK liên quan', off: true, text: (t: ProgramTopic) => t.textbook_ref, cell: (t: ProgramTopic) => t.textbook_ref || dash }] : []),
    { key: 'st', label: 'Trạng thái', off: true, text: t => statusText(t, parts, admin), cell: t => <StatusPill t={t} ver={admin} /> },
  ]
  return <DataTable id="program-topics" className="slt ttdense" rowProps={admin && onMove ? t => dnd.row(t.id) : undefined} rows={list} rowKey={t => t.id} cols={cols} simple noTools noun="chủ đề"
    onRow={onOpen} empty="Chưa có chủ đề." />
}

function ModuleForm({ m, onCancel, onSaved, onDelete, saveRef }: { m: ProgramModule; onCancel: () => void; onSaved: (id: string) => void; onDelete?: () => void; saveRef?: { current: (() => void) | null } }) {
  const [f, setF] = useState(m)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  async function save() {
    if (!f.name.trim()) return setErr('Nhập tên học phần.')
    setBusy(true); setErr('')
    const row = { track_code: f.track_code, name: f.name, description: f.description, sort: Number(f.sort) || 0, active: f.active,
      periods: f.periods == null || (f.periods as unknown) === '' ? null : Number(f.periods) }
    const { data, error } = f.id ? await supabase.from('program_modules').update(row).eq('id', f.id).select('id')
      : await supabase.from('program_modules').insert(row).select('id')
    setBusy(false)
    if (error) return setErr(frameErr(error.message + ' ' + (error.code ?? '')))
    if (!data?.length) return setErr(frameErr('row-level'))
    onSaved(data[0].id)
  }
  if (saveRef) saveRef.current = () => { if (!busy) save() }
  return <section className="panel">
    <div className="formgrid">
      <label className="field wide"><span>Tên học phần *</span><input value={f.name} maxLength={120} onChange={e => setF({ ...f, name: e.target.value })} /></label>
      <label className="field"><span>Thứ tự</span><input type="number" min={0} value={f.sort} onChange={e => setF({ ...f, sort: Number(e.target.value) })} /></label>
      <label className="field"><span>Số tiết / khối</span><input type="number" min={0} max={200} value={f.periods ?? ''} placeholder="VD: 16"
        onChange={e => setF({ ...f, periods: e.target.value === '' ? null : Number(e.target.value) })} /></label>
      <label className="field"><span>Trạng thái</span><select value={f.active ? 'on' : 'off'} onChange={e => setF({ ...f, active: e.target.value === 'on' })}>
        <option value="on">Đang dùng</option><option value="off">Ngừng dùng</option></select></label>
      <label className="field wide"><span>Mô tả</span><textarea rows={2} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></label>
    </div>
    {err && <p className="warnline">{err}</p>}
    {!saveRef && <div className="actions" style={{ marginTop: 12 }}>
      <button className="primary" onClick={save} disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
      <button onClick={onCancel} disabled={busy}>Huỷ</button>
      {onDelete && <button className="danger" style={{ marginLeft: 'auto' }} onClick={onDelete} disabled={busy}>Xoá học phần</button>}
    </div>}
  </section>
}

// ===== Danh mục học phần: KDI thêm, sửa, ẩn / hiện, xoá học phần; nhóm theo loại chương trình (chỉ loại có chia học phần) =====
// Theo CLAUDE.md (15/12): bấm dòng → chi tiết chỉ xem (Ẩn ⇄ Hiện lại · ✎ · 🗑 trên đầu), ✎ mới thành form; lọc loại chương trình bằng Lọc theo cột
type ModRow = ProgramModule & { nT: number; nP: number; pkgs: string[] }
export function ModulesCatalog() {
  const { tracks } = useStemTracks()
  const modSave = useRef<(() => void) | null>(null)
  const [admin, setAdmin] = useState(false)
  const [mods, setMods] = useState<ProgramModule[]>([])
  const [topics, setTopics] = useState<ProgramTopic[]>([])
  const [pk, setPk] = useState<{ packages: ProgramPackage[]; items: PackageItem[] }>({ packages: [], items: [] })
  const [edit, setEdit] = useState<ProgramModule | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  const load = async () => {
    const [f, p] = await Promise.all([loadFrame(), loadPackages()])
    setMods(f.modules); setTopics(f.topics); setPk({ packages: p.packages, items: p.items }); setMsg(f.error || p.error)
  }
  useEffect(() => { supabase.rpc('is_platform_admin').then(({ data }) => setAdmin(!!data)); load() }, [])
  const split = tracks.filter(t => t.use_modules !== false)
  const order = new Map(split.map((t, i) => [t.code, i]))
  const rows: ModRow[] = mods.filter(m => order.has(m.track_code))
    .sort((a, b) => order.get(a.track_code)! - order.get(b.track_code)! || a.sort - b.sort || a.name.localeCompare(b.name, 'vi'))
    .map(m => {
      const ts = topics.filter(t => t.module_id === m.id)
      const used = new Set(pk.items.filter(i => i.module_id === m.id).map(i => i.package_id))
      return { ...m, nT: ts.length, nP: sum(ts), pkgs: pk.packages.filter(p => used.has(p.id)).map(p => p.name) }
    })
  async function save(m: ProgramModule, patch: Partial<ProgramModule>): Promise<string | void> {
    const { data, error } = await supabase.from('program_modules').update(patch).eq('id', m.id).select('id')
    if (error) return frameErr(error.message + ' ' + (error.code ?? ''))
    if (!data?.length) return frameErr('row-level')
    setMsg(''); load()
  }
  async function remove(m: ModRow | ProgramModule) {
    const r = rows.find(x => x.id === m.id)
    if (r && (r.nT || r.pkgs.length)) return setMsg(`Không xoá được "${m.name}": học phần đang có ${r.nT} chủ đề${r.pkgs.length ? ' và được dùng trong ' + r.pkgs.join(', ') : ''}. Có thể chuyển sang Ẩn.`)
    if (!confirm(`Xoá học phần "${m.name}"?`)) return
    const { data, error } = await supabase.from('program_modules').delete().eq('id', m.id).select('id')
    if (error) return setMsg(frameErr(error.message + ' ' + (error.code ?? '')))
    if (!data?.length) return setMsg(frameErr('row-level'))
    setEdit(null); setOpenId(null); setMsg(''); load()
  }
  const note = msg && <p className="msg" role="status">{msg}</p>
  // Khung chia đôi (chốt 15/12): chi tiết, thêm / sửa ở khung phải của bảng
  const cur = openId ? rows.find(m => m.id === openId) : undefined
  const pane = edit ? <SplitPane title={<><TrackChip code={edit.track_code} /> {edit.id ? 'Sửa học phần' : 'Thêm học phần'}</>} onClose={() => setEdit(null)}
      actions={<HeadSave onCancel={() => setEdit(null)} onSave={() => modSave.current?.()} />}>
      {!edit.id && <div className="formgrid g3"><div className="field"><span>Loại chương trình *</span>
        <TrackSelect value={edit.track_code} empty="— Chọn loại —" onChange={code => setEdit({ ...edit, track_code: code, sort: mods.filter(m => m.track_code === code).reduce((x, m) => Math.max(x, m.sort), 0) + 1 })} /></div></div>}
      <ModuleForm key={edit.track_code} m={edit} saveRef={modSave} onCancel={() => setEdit(null)} onSaved={id => { setEdit(null); setOpenId(id); load() }} />
    </SplitPane>
    : cur ? <SplitPane title={cur.name} extra={!admin && <Chip tone={cur.active ? 'good' : ''}>{cur.active ? 'Đang dùng' : 'Ẩn'}</Chip>} onClose={() => setOpenId(null)}
      actions={admin && <><StatusSwitch {...onOffSteps(cur.active, `học phần "${cur.name}"`, v => save(cur, { active: v }), { on: 'Đang dùng', off: 'Ẩn', stop: 'Ẩn', back: 'Hiện lại' })} onError={setMsg} />
        <ActionBar items={[{ key: 'edit', label: 'Sửa', icon: 'pencil', onClick: () => setEdit(cur) }, { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: () => remove(cur) }]} /></>}>
      <SpInfo items={[['Loại chương trình', <TrackName code={cur.track_code} />], ['Chủ đề/ Dự án', String(cur.nT)], ['Số tiết', String(cur.nP)],
        ['Gói đang dùng', cur.pkgs.length ? cur.pkgs.join(', ') : 'Chưa gói nào'], ['Thứ tự', String(cur.sort)], ['Mô tả', cur.description]]} />
    </SplitPane> : null
  const cols: Col<ModRow>[] = [
    { key: 'name', label: 'Học phần', fixed: true, thClass: 'c-ttl', text: m => m.name, cell: m => <b>{m.name}</b> },
    { key: 'ct', label: 'Loại chương trình', text: m => trackName(m.track_code), cell: m => <TrackName code={m.track_code} /> },
    { key: 'desc', label: 'Mô tả', text: m => m.description, cell: m => m.description ? <OneLine text={m.description} /> : '—' },
    { key: 'nt', label: 'Chủ đề/ Dự án', num: true, text: m => String(m.nT), cell: m => m.nT },
    { key: 'np', label: 'Số tiết', num: true, text: m => String(m.nP), cell: m => m.nP },
    { key: 'pkg', label: 'Gói đang dùng', values: m => m.pkgs, text: m => m.pkgs.join(', '), cell: m => m.pkgs.length ? m.pkgs.join(', ') : '—' },
    { key: 'st', label: 'Trạng thái', text: m => m.active ? 'Đang dùng' : 'Ẩn', cell: m => <Chip tone={m.active ? 'good' : ''}>{m.active ? 'Đang dùng' : 'Ẩn'}</Chip> },
  ]
  const groupRows = (r: ModRow, prev: ModRow | undefined, span: number) => prev?.track_code === r.track_code ? null
    : <tr className="grprow"><td colSpan={span}>{chip(r.track_code)} <b>{tracks.find(t => t.code === r.track_code)?.name}</b> <small className="sub">· {rows.filter(x => x.track_code === r.track_code).length} học phần</small></td></tr>
  return <>
    {admin && <HeadAction><button type="button" className="primary ttadd" disabled={!split.length}
      onClick={() => { setOpenId(null); const code = split[0].code; setEdit({ id: '', track_code: code, name: '', description: '', periods: null, sort: mods.filter(m => m.track_code === code).reduce((x, m) => Math.max(x, m.sort), 0) + 1, active: true }) }}>+ Thêm học phần</button></HeadAction>}
    {note}
    <DataTable fit id="program-modules-v2" rows={rows} rowKey={m => m.id} cols={cols} noun="học phần" groupRows={groupRows} onRow={m => { setEdit(null); setOpenId(m.id) }}
      pane={pane} paneCols={['name', 'nt', 'st']} selKey={edit && !edit.id ? null : openId}
      left={<InfoTip>Học phần ẩn không hiện khi thêm chủ đề hay ghép gói, chủ đề cũ vẫn giữ. Chỉ xoá được học phần chưa có chủ đề và chưa gói nào dùng.{admin ? '' : ' Chỉ quản trị nền tảng KDI sửa được danh mục này.'}</InfoTip>}
      empty="Chưa có học phần." />
  </>
}

// ===== Danh mục nhóm vật tư (147): KDI thêm, sửa, xếp thứ tự; vật tư của chủ đề sẽ gắn vào các nhóm này =====
// Theo CLAUDE.md (15/12): khung chia đôi, bấm dòng → chi tiết ở khung phải (Ngừng dùng ⇄ Dùng lại · ✎ · 🗑), form Huỷ · Lưu trên đầu khung, không chọn trạng thái trong form
export function MaterialGroupsCatalog() {
  const [admin, setAdmin] = useState(false)
  const [rows, setRows] = useState<MaterialGroup[]>([])
  const [edit, setEdit] = useState<MaterialGroup | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  const grpSave = useRef<(() => void) | null>(null)
  const load = () => supabase.from('material_groups').select('*').order('sort').order('name')
    .then(({ data, error }) => { setRows((data ?? []) as MaterialGroup[]); setMsg(error ? frameErr(error.message + ' ' + (error.code ?? '')) : '') })
  useEffect(() => { supabase.rpc('is_platform_admin').then(({ data }) => setAdmin(!!data)); load() }, [])
  async function remove(g: MaterialGroup) {
    if (!confirm(`Xoá nhóm vật tư "${g.name}"?`)) return
    const { data, error } = await supabase.from('material_groups').delete().eq('id', g.id).select('id')
    if (error) return setMsg(frameErr(error.message + ' ' + (error.code ?? '')))
    if (!data?.length) return setMsg(frameErr('row-level'))
    setOpenId(null); load()
  }
  async function setActive(g: MaterialGroup, v: boolean): Promise<string | void> {
    const { data, error } = await supabase.from('material_groups').update({ active: v }).eq('id', g.id).select('id')
    if (error) return frameErr(error.message + ' ' + (error.code ?? '')); if (!data?.length) return 'Chưa đổi được trạng thái: tài khoản không có quyền.'
    load()
  }
  const note = msg && <p className="msg" role="status">{msg}</p>
  const cur = openId ? rows.find(g => g.id === openId) : undefined
  const pane = edit ? <SplitPane title={edit.id ? 'Sửa nhóm vật tư' : 'Thêm nhóm vật tư'} onClose={() => setEdit(null)}
      actions={<HeadSave onCancel={() => setEdit(null)} onSave={() => grpSave.current?.()} />}>
      <GroupForm g={edit} saveRef={grpSave} onSaved={() => { setEdit(null); load() }} />
    </SplitPane>
    : cur ? <SplitPane title={cur.name} extra={pill(cur.active)} onClose={() => setOpenId(null)}
      actions={admin && <><StatusSwitch {...onOffSteps(cur.active, `nhóm vật tư "${cur.name}"`, v => setActive(cur, v))} onError={setMsg} />
        <ActionBar items={[{ key: 'edit', label: 'Sửa', icon: 'pencil', onClick: () => setEdit(cur) }, { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: () => remove(cur) }]} /></>}>
      <SpInfo items={[['Thứ tự', String(cur.sort)], ['Mô tả', cur.description]]} />
    </SplitPane> : null
  const cols: Col<MaterialGroup>[] = [
    { key: 'sort', label: 'TT', fixed: true, num: true, thClass: 'c-no', text: g => String(g.sort), cell: g => g.sort },
    { key: 'name', label: 'Nhóm vật tư', fixed: true, thClass: 'c-ttl', text: g => g.name, cell: g => <b>{g.name}</b> },
    { key: 'desc', label: 'Mô tả', text: g => g.description, cell: g => g.description || '—' },
    { key: 'st', label: 'Trạng thái', text: g => g.active ? 'Đang dùng' : 'Ngừng dùng', cell: g => pill(g.active) },
  ]
  return <>
    {admin && <HeadAction><button type="button" className="primary ttadd"
      onClick={() => { setOpenId(null); setEdit({ id: '', name: '', description: '', sort: rows.reduce((x, g) => Math.max(x, g.sort), 0) + 1, active: true }) }}>+ Thêm nhóm vật tư</button></HeadAction>}
    {note}
    <DataTable fit id="material-groups-v2" rows={rows} rowKey={g => g.id} cols={cols} noun="nhóm" onRow={g => { setEdit(null); setOpenId(g.id) }}
      pane={pane} paneCols={['sort', 'name', 'st']} selKey={edit && !edit.id ? null : openId}
      left={<InfoTip>Nhóm vật tư dùng để chia vật tư, thiết bị của mỗi chủ đề (VD: Nhóm 1, Nhóm 2, Nhóm 3 hoặc theo loại).{admin ? '' : ' Chỉ quản trị nền tảng KDI sửa được danh mục này.'}</InfoTip>}
      empty="Chưa có nhóm vật tư." />
  </>
}

function GroupForm({ g, saveRef, onSaved }: { g: MaterialGroup; saveRef: { current: (() => void) | null }; onSaved: () => void }) {
  const [f, setF] = useState(g)
  const [err, setErr] = useState('')
  saveRef.current = async () => {
    if (!f.name.trim()) return setErr('Nhập tên nhóm.')
    setErr('')
    const row = { name: f.name, description: f.description, sort: Number(f.sort) || 0, active: f.active }
    const { data, error } = f.id ? await supabase.from('material_groups').update(row).eq('id', f.id).select('id')
      : await supabase.from('material_groups').insert(row).select('id')
    if (error) return setErr(frameErr(error.message + ' ' + (error.code ?? '')))
    if (!data?.length) return setErr(frameErr('row-level'))
    onSaved()
  }
  return <section className="panel">
    <div className="formgrid g3">
      <label className="field s2"><span>Tên nhóm *</span><input value={f.name} maxLength={80} onChange={e => setF({ ...f, name: e.target.value })} /></label>
      <label className="field"><span>Thứ tự</span><input type="number" min={0} value={f.sort} onChange={e => setF({ ...f, sort: Number(e.target.value) })} /></label>
      <label className="field wide"><span>Mô tả</span><textarea rows={2} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></label>
    </div>
    {err && <p className="warnline">{err}</p>}
  </section>
}
