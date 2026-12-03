import { useEffect, useRef, useState, type ComponentType } from 'react'
import { supabase } from '../lib/supabase'
import { EDU_ACTIVITY_NAME, SCHEDULE_MODE_NAME, STEM_LEVEL_NAME, useStemTracks, type StemTrack, trackLabel } from '../lib/stemTracks'
import { fmtGrades } from '../lib/eduLevels'
import { loadFrame, loadPackages, type PackageItem, type ProgramModule, type ProgramPackage, type ProgramTopic } from '../lib/programFrame'
import { fullCount, topicStatus, useTopicParts } from '../lib/topicParts'
import { PROGRAM_COLOR } from './teacher/common'
import { DataTable, type Col } from '../components/DataTable'
import { HeadAction } from '../components/PageFrame'
import { DetailHead } from '../components/DetailHead'
import { ElView, HeadSave } from '../components/ElView'
import { ActionBar, type Act } from '../components/ActionBar'
import { RowMenu } from '../components/ProTools'
import { TabbedPages } from '../components/TabbedPages'
import { ProgramFrame } from './programFrame'
import { BLANK_TRACK, TrackForm, trackErr } from './stemTracks'

// Tab "Loại chương trình" của Chương trình giáo dục (cổng KDI): bảng các loại CT; bấm một loại → trang chi tiết loại
// (thông tin loại + học phần, chủ đề theo khối, thêm chủ đề ở đây). Nút ⋯: Tất cả chủ đề (mọi loại) và các danh mục.

const chip = (code: string) => <span className="progchip" style={{ background: PROGRAM_COLOR[code], color: '#fff' }}>{trackLabel(code)}</span>
const dash = <small className="sub">—</small>
const onPill = (t: StemTrack) => <span className={'pill ' + (t.active === false ? 'inactive' : 'good')}>{t.active === false ? 'Ngừng dùng' : 'Đang dùng'}</span>

type View = { k: 'track'; code: string } | { k: 'all' } | { k: 'cat'; tab: string } | null

export function ProgramTypes({ catalogs = [] }: { catalogs?: [string, ComponentType<any>][] }) {
  const { tracks, reload: reloadTracks } = useStemTracks()
  const [admin, setAdmin] = useState(false)
  const [modules, setModules] = useState<ProgramModule[]>([])
  const [topics, setTopics] = useState<ProgramTopic[]>([])
  const [packages, setPackages] = useState<ProgramPackage[]>([])
  const [items, setItems] = useState<PackageItem[]>([])
  const [view, setView] = useState<View>(null)
  const [edit, setEdit] = useState<string | null>(null)   // '' = thêm loại mới
  const [msg, setMsg] = useState('')
  const trackSave = useRef<(() => void) | null>(null)
  const addTopic = useRef<(() => void) | null>(null)
  const parts = useTopicParts()
  const reload = () => {
    loadFrame().then(r => { setModules(r.modules); setTopics(r.topics) })
    loadPackages().then(r => { setPackages(r.packages); setItems(r.items) })
  }
  useEffect(() => { supabase.rpc('is_platform_admin').then(({ data }) => setAdmin(!!data)); reload() }, [])

  const modsOf = (code: string) => modules.filter(m => m.track_code === code)
  const topicsOf = (code: string) => { const ids = new Set(modsOf(code).map(m => m.id)); return topics.filter(t => ids.has(t.module_id) && t.active !== false) }
  const pkgsOf = (code: string) => packages.filter(p => p.active !== false && items.some(i => i.package_id === p.id && i.track_code === code))
  const pkgText = (code: string) => { const ps = pkgsOf(code), live = packages.filter(p => p.active !== false)
    return !ps.length ? '' : ps.length === live.length && live.length > 1 ? `Cả ${ps.length} gói` : ps.map(p => p.name).join(', ') }
  const tiet = (ts: ProgramTopic[]) => ts.reduce((x, t) => x + (t.periods || 0), 0)
  const gradesOf = (ts: ProgramTopic[]) => [...new Set(ts.map(t => t.grade))].sort((a, b) => a - b)
  const levels = (t: StemTrack) => t.levels.map(l => STEM_LEVEL_NAME[l]).join(', ')

  async function remove(t: StemTrack) {
    if (!confirm(`Xoá loại chương trình ${trackLabel(t.code)} · ${t.name}?\n\nChỉ xoá được khi chưa có chương trình, bài giảng, học liệu hay lớp nào dùng. Đã dùng thì sửa, chọn "Ngừng dùng".`)) return
    const { data, error } = await supabase.from('stem_tracks').delete().eq('code', t.code).select('code')
    if (error) return setMsg(trackErr(error.message + ' ' + (error.code ?? '')))
    if (!data?.length) return setMsg(trackErr('row-level'))
    setMsg(''); setView(null); reloadTracks()
  }

  // ----- Thêm / sửa loại chương trình: trang riêng, Huỷ · Lưu trên đầu -----
  if (edit !== null) {
    const t = tracks.find(x => x.code === edit)
    const done = () => { setEdit(null); reloadTracks() }
    return <ElView back={t ? 'Chi tiết loại chương trình' : 'Loại chương trình'} onBack={() => setEdit(null)}
      title={t ? <>{chip(t.code)} Sửa loại chương trình</> : 'Thêm loại chương trình'}
      actions={<HeadSave onCancel={() => setEdit(null)} onSave={() => trackSave.current?.()} />}>
      {t ? <TrackForm key={t.code} t={t} saveRef={trackSave} onCancel={() => setEdit(null)} onSaved={done} />
        : <TrackForm t={{ ...BLANK_TRACK, sort: tracks.reduce((m, x) => Math.max(m, x.sort ?? 0), 0) + 1 }} isNew saveRef={trackSave} onCancel={() => setEdit(null)} onSaved={done} />}
    </ElView>
  }

  // ----- Tất cả chủ đề (mọi loại) · Danh mục: mở từ nút ⋯ -----
  const back = () => { setView(null); setMsg('') }
  if (view?.k === 'all') return <>
    <DetailHead back="Loại chương trình" onBack={back} title="Tất cả chủ đề" />
    <ProgramFrame noAdd startMode="list" />
  </>
  if (view?.k === 'cat') return <>
    <DetailHead back="Loại chương trình" onBack={back} title="Danh mục" />
    <TabbedPages actsInRow tabs={catalogs} start={view.tab} />
  </>

  // ----- Chi tiết loại: thông tin loại, học phần và chủ đề theo khối -----
  const cur = view?.k === 'track' ? tracks.find(t => t.code === view.code) : undefined
  if (cur) {
    const acts: Act[] = admin ? [
      { key: 'add', label: '+ Thêm chủ đề/ dự án', kind: 'primary', onClick: () => { setMsg(''); addTopic.current?.() } },
      { key: 'edit', label: 'Sửa', icon: 'pencil', onClick: () => { setMsg(''); setEdit(cur.code) } },
      { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: () => remove(cur) },
    ] : []
    return <>
      <DetailHead back="Loại chương trình" onBack={back} title={<>{chip(cur.code)} {cur.title || cur.name}</>} extra={onPill(cur)}
        actions={acts.length ? <ActionBar items={acts} /> : undefined} />
      {msg && <p className="msg" role="status">{msg}</p>}
      <TrackInfo t={cur} pkgs={pkgText(cur.code)} />
      <ProgramFrame key={cur.code} trackCode={cur.code} addRef={addTopic} />
    </>
  }

  // ----- Danh sách các loại -----
  type R = { t: StemTrack; ts: ProgramTopic[]; nm: number }
  const rows: R[] = tracks.map(t => ({ t, ts: topicsOf(t.code), nm: modsOf(t.code).filter(m => m.active !== false).length }))
  const cols: Col<R>[] = [
    { key: 'code', label: 'Mã', fixed: true, thClass: 'c-no c-code', text: r => trackLabel(r.t.code), cell: r => chip(r.t.code) },
    { key: 'title', label: 'Loại chương trình', fixed: true, thClass: 'c-ttl', text: r => r.t.title || r.t.name, cell: r => <b>{r.t.title || r.t.name}</b> },
    { key: 'desc', label: 'Mô tả', w: '22%', text: r => r.t.description ?? '', cell: r => r.t.description ? <span title={r.t.description}>{r.t.description}</span> : dash },
    { key: 'act', label: 'Hoạt động GD', text: r => r.t.edu_activity ? EDU_ACTIVITY_NAME[r.t.edu_activity] : '', values: r => [r.t.edu_activity ? EDU_ACTIVITY_NAME[r.t.edu_activity] : 'Chưa chọn'],
      cell: r => r.t.edu_activity ? EDU_ACTIVITY_NAME[r.t.edu_activity] : dash },
    { key: 'lv', label: 'Cấp học', off: true, text: r => levels(r.t), values: r => r.t.levels.map(l => STEM_LEVEL_NAME[l]), cell: r => levels(r.t) || dash },
    { key: 'mods', label: 'Học phần', text: r => r.t.use_modules === false ? '' : String(r.nm), cell: r => r.t.use_modules === false ? <small className="sub">Chỉ có chủ đề</small> : r.nm },
    { key: 'topics', label: 'Chủ đề', text: r => String(r.ts.length), cell: r => r.ts.length ? `${r.ts.length} CĐ` : dash },
    { key: 'periods', label: 'Số tiết', text: r => String(tiet(r.ts)), cell: r => r.ts.length ? tiet(r.ts) : dash },
    { key: 'grades', label: 'Khối', text: r => fmtGrades(gradesOf(r.ts)), cell: r => r.ts.length ? fmtGrades(gradesOf(r.ts)) : dash },
    { key: 'full', label: 'Đủ 6 phần', text: r => `${fullCount(parts, r.ts.map(t => t.id))}/${r.ts.length}`,
      cell: r => !r.ts.length ? dash : parts ? `${fullCount(parts, r.ts.map(t => t.id))}/${r.ts.length}` : <small className="sub">…</small> },
    { key: 'rel', label: 'Đã ban hành', text: r => `${r.ts.filter(t => topicStatus(t) === 'released').length}/${r.ts.length}`,
      cell: r => r.ts.length ? `${r.ts.filter(t => topicStatus(t) === 'released').length}/${r.ts.length}` : dash },
    { key: 'pkg', label: 'Trong gói', text: r => pkgText(r.t.code), values: r => pkgsOf(r.t.code).map(p => p.name), cell: r => pkgText(r.t.code) || <small className="sub">Chưa có gói nào</small> },
    { key: 'st', label: 'Trạng thái', text: r => r.t.active === false ? 'Ngừng dùng' : 'Đang dùng', values: r => [r.t.active === false ? 'Ngừng dùng' : 'Đang dùng'], cell: r => onPill(r.t) },
  ]
  const menu = [{ label: 'Tất cả chủ đề', onClick: () => setView({ k: 'all' }) },
    ...catalogs.map(([l]) => ({ label: 'Danh mục › ' + l, onClick: () => setView({ k: 'cat', tab: l }) }))]
  return <>
    <HeadAction>
      {admin && <button type="button" className="primary ttadd" onClick={() => { setMsg(''); setEdit('') }}>+ Thêm loại chương trình</button>}
      <span className="headmore"><RowMenu items={menu} label="Loại chương trình" /></span>
    </HeadAction>
    {msg && <p className="msg" role="status">{msg}</p>}
    <DataTable fit pro colFilter id="program-types" rows={rows} rowKey={r => r.t.code} cols={cols} noun="loại chương trình"
      onRow={r => { setMsg(''); setView({ k: 'track', code: r.t.code }) }} empty="Chưa có loại chương trình nào." />
  </>
}

/** Thông tin loại CT ở đầu trang chi tiết: mô tả bên trái (dài thì "Xem thêm", kèm ghi chú, căn cứ), các mục còn lại xếp lưới bên phải */
function TrackInfo({ t, pkgs }: { t: StemTrack; pkgs: string }) {
  const [more, setMore] = useState(false)
  const settings = [t.use_modules === false ? 'Chỉ có chủ đề' : 'Chia học phần', t.school_pick_topics ? 'Trường tự chọn chủ đề' : 'Học đủ chủ đề',
    t.school_arrange_ppct !== false ? 'Trường tự xếp PPCT' : 'PPCT theo KDI / Sở', SCHEDULE_MODE_NAME[t.schedule_mode ?? 'timetable']].join(' · ')
  const long = (t.description?.length ?? 0) > 160 || !!t.notes
  const kv: [string, string][] = [
    ['Hình thức', t.form ?? ''], ['Hoạt động giáo dục', t.edu_activity ? EDU_ACTIVITY_NAME[t.edu_activity] : ''],
    ['Giáo viên dạy', t.teachers ?? ''], ['Đối tượng học sinh', t.audience ?? ''], ['Thời lượng', t.duration ?? ''],
    ['Cấp học', t.levels.map(l => STEM_LEVEL_NAME[l]).join(', ')], ['Môn học', t.subjects.join(', ')],
    ['Thiết lập cho trường', settings], ['Trong gói', pkgs],
  ]
  return <section className="infogrid" aria-label="Thông tin loại chương trình">
    <div className={'igdesc' + (more ? ' open' : '')}><small>Mô tả</small>
      <p>{t.description || '—'}</p>
      {more && t.notes && <><small>Ghi chú, căn cứ</small><p>{t.notes}</p></>}
      {long && <button type="button" className="linkbtn" onClick={() => setMore(!more)}>{more ? 'Thu gọn' : 'Xem thêm'}</button>}
    </div>
    {kv.map(([k, v]) => <div key={k} className="igcell"><small>{k}</small><span title={v || undefined}>{v || '—'}</span></div>)}
  </section>
}
