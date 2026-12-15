import { useEffect, useRef, useState, type ComponentType } from 'react'
import { askLibFilter } from './ppct/openTarget'
import { supabase } from '../lib/supabase'
import { EDU_ACTIVITY_NAME, SCHEDULE_MODE_NAME, STEM_LEVEL_NAME, useStemTracks, type StemTrack, trackLabel, schoolRules } from '../lib/stemTracks'
import { fmtGrades } from '../lib/eduLevels'
import { loadFrame, loadPackages, type PackageItem, type ProgramModule, type ProgramPackage, type ProgramTopic } from '../lib/programFrame'
import { PROGRAM_COLOR } from './teacher/common'
import { DataTable, type Col } from '../components/DataTable'
import { HeadAction } from '../components/PageFrame'
import { DetailHead } from '../components/DetailHead'
import { ElView, HeadSave } from '../components/ElView'
import { ActionBar, type Act } from '../components/ActionBar'
import { StatusSwitch, onOffSteps } from '../components/StatusSwitch'
import { RowMenu } from '../components/ProTools'
import { ViewToggle, type ViewMode } from '../components/ViewToggle'
import { TrackCard } from '../components/TrackCard'
import { Icon } from '../components/Icon'
import { TabbedPages } from '../components/TabbedPages'
import { ProgramFrame } from './programFrame'
import { BLANK_TRACK, TrackForm, trackErr } from './stemTracks'
import { usePackageSchools } from './ph1/status'
import { currentYear } from '../lib/schoolPackages'

// Tab "Loại chương trình" của Chương trình giáo dục (cổng KDI): bảng các loại CT; bấm một loại → trang chi tiết loại
// (thông tin loại + học phần, chủ đề theo khối; nút thêm chủ đề ngay trên bảng). Nút ⋯: Tất cả chủ đề (mọi loại) và các danh mục.

const chip = (code: string) => <span className="progchip" style={{ background: PROGRAM_COLOR[code], color: '#fff' }}>{trackLabel(code)}</span>
const dash = <small className="sub">—</small>
const onPill = (t: StemTrack) => <span className={'pill ' + (t.active === false ? 'inactive' : 'good')}>{t.active === false ? 'Ngừng dùng' : 'Đang dùng'}</span>

type View = { k: 'track'; code: string } | { k: 'all' } | { k: 'cat'; tab: string } | null

export function ProgramTypes({ catalogs = [], go, orgId }: { catalogs?: [string, ComponentType<any>][]; go?: (page: string) => void; orgId?: string | null }) {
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
  // Kiểu xem Thẻ | Danh sách (chốt 10/12): mặc định Thẻ, nhớ theo máy
  const [mode, setModeS] = useState<ViewMode>(() => { try { return localStorage.getItem('kdi-view-loai-ct') === 'list' ? 'list' : 'cards' } catch { return 'cards' } })
  const setMode = (v: ViewMode) => { setModeS(v); try { localStorage.setItem('kdi-view-loai-ct', v) } catch { /* bỏ qua */ } }
  const topicAdd = useRef<(() => void) | null>(null)   // nút "+ Thêm chủ đề/ dự án" ở đầu trang Tất cả chủ đề
  const reload = () => {
    loadFrame().then(r => { setModules(r.modules); setTopics(r.topics) })
    loadPackages().then(r => { setPackages(r.packages); setItems(r.items) })
  }
  useEffect(() => { supabase.rpc('is_platform_admin').then(({ data }) => setAdmin(!!data)); reload() }, [])

  const modsOf = (code: string) => modules.filter(m => m.track_code === code)
  const topicsOf = (code: string) => { const ids = new Set(modsOf(code).map(m => m.id)); return topics.filter(t => ids.has(t.module_id) && t.active !== false) }
  const pkgSchools = usePackageSchools(currentYear())
  const pkgsOf = (code: string) => packages.filter(p => p.active !== false && items.some(i => i.package_id === p.id && i.track_code === code))
  const pkgText = (code: string) => { const ps = pkgsOf(code), live = packages.filter(p => p.active !== false)
    return !ps.length ? '' : ps.length === live.length && live.length > 1 ? `Cả ${ps.length} gói` : ps.map(p => p.name).join(', ') }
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
    <DetailHead back="Loại chương trình" onBack={back} title="Tất cả chủ đề"
      actions={admin ? <button type="button" className="primary ttadd" onClick={() => topicAdd.current?.()}>+ Thêm chủ đề/ dự án</button> : undefined} />
    <ProgramFrame noAdd addRef={topicAdd} startMode="list" />
  </>
  if (view?.k === 'cat') return <>
    <DetailHead back="Loại chương trình" onBack={back} title="Danh mục" />
    {/* 15/12: truyền orgId để danh mục (Môn học…) hiện nút + Thêm như khi mở ở trang riêng */}
    <TabbedPages actsInRow tabs={catalogs} start={view.tab} orgId={orgId} />
  </>

  // ----- Chi tiết loại: thông tin loại, học phần và chủ đề theo khối -----
  const cur = view?.k === 'track' ? tracks.find(t => t.code === view.code) : undefined
  if (cur) {
    const acts: Act[] = admin ? [
      { key: 'edit', label: 'Sửa', icon: 'pencil', onClick: () => { setMsg(''); setEdit(cur.code) } },
      { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: () => remove(cur) },
    ] : []
    return <>
      {/* Chuyển trạng thái một lần bấm (chốt 04/12), đặt trước ✎ */}
      <DetailHead back="Loại chương trình" onBack={back} title={<>{chip(cur.code)} {cur.title || cur.name}</>} extra={admin ? undefined : onPill(cur)}
        actions={acts.length ? <>{<StatusSwitch {...onOffSteps(cur.active !== false, `loại chương trình ${trackLabel(cur.code)}`, async v => {
          const { data, error } = await supabase.from('stem_tracks').update({ active: v }).eq('code', cur.code).select('code'); if (error) return error.message; if (!data?.length) return 'Chưa đổi được trạng thái: tài khoản không có quyền.'; reloadTracks() })} />}<ActionBar items={acts} /></> : undefined} />
      {msg && <p className="msg" role="status">{msg}</p>}
      <TrackInfo t={cur} pkgs={pkgsOf(cur.code)} />
      <ProgramFrame key={cur.code} trackCode={cur.code} />
    </>
  }

  // ----- Danh sách các loại -----
  type R = { t: StemTrack; ts: ProgramTopic[]; nm: number }
  const rows: R[] = tracks.map(t => ({ t, ts: topicsOf(t.code), nm: modsOf(t.code).filter(m => m.active !== false).length }))
  const schoolsOf = (code: string) => new Set(pkgsOf(code).flatMap(p => [...(pkgSchools.get(p.id) ?? [])])).size
  const cols: Col<R>[] = [
    { key: 'code', label: 'Mã', fixed: true, thClass: 'c-no c-code', text: r => trackLabel(r.t.code), cell: r => chip(r.t.code) },
    { key: 'title', label: 'Loại chương trình', fixed: true, thClass: 'c-ttl', text: r => r.t.title || r.t.name, cell: r => <b>{r.t.title || r.t.name}</b> },
    { key: 'desc', label: 'Mô tả', w: '22%', text: r => r.t.description ?? '', cell: r => r.t.description ? <span title={r.t.description}>{r.t.description}</span> : dash },
    { key: 'act', label: 'Hoạt động GD', text: r => r.t.edu_activity ? EDU_ACTIVITY_NAME[r.t.edu_activity] : '', values: r => [r.t.edu_activity ? EDU_ACTIVITY_NAME[r.t.edu_activity] : 'Chưa chọn'],
      cell: r => r.t.edu_activity ? EDU_ACTIVITY_NAME[r.t.edu_activity] : dash },
    { key: 'lv', label: 'Cấp học', text: r => levels(r.t), values: r => r.t.levels.map(l => STEM_LEVEL_NAME[l]), cell: r => levels(r.t) || dash },
    { key: 'aud', label: 'Đối tượng học sinh', w: '14%', text: r => r.t.audience ?? '', cell: r => r.t.audience || dash },
    { key: 'sch', label: 'Cách xếp lịch', text: r => SCHEDULE_MODE_NAME[r.t.schedule_mode ?? 'timetable'], values: r => [SCHEDULE_MODE_NAME[r.t.schedule_mode ?? 'timetable']],
      cell: r => SCHEDULE_MODE_NAME[r.t.schedule_mode ?? 'timetable'] },
    { key: 'size', label: 'Quy mô', off: true, text: r => `${r.nm} học phần ${r.ts.length} chủ đề`,
      cell: r => r.ts.length ? <small>{r.t.use_modules === false ? '' : `${r.nm} HP · `}{r.ts.length} CĐ · {fmtGrades(gradesOf(r.ts))}</small> : dash },
    // 183: trường đang dùng loại chương trình (trường dùng gói có loại này)
    { key: 'schools', label: 'Trường đang dùng', num: true, text: r => String(schoolsOf(r.t.code)), cell: r => schoolsOf(r.t.code) || dash },
    { key: 'pkg', label: 'Trong gói', text: r => pkgText(r.t.code), values: r => pkgsOf(r.t.code).map(p => p.name), cell: r => pkgText(r.t.code) || <small className="sub">Chưa có gói nào</small> },
    { key: 'st', label: 'Trạng thái', text: r => r.t.active === false ? 'Ngừng dùng' : 'Đang dùng', values: r => [r.t.active === false ? 'Ngừng dùng' : 'Đang dùng'], cell: r => onPill(r.t) },
  ]
  const open = (r: R) => { setMsg(''); setView({ k: 'track', code: r.t.code }) }
  // KDI (chốt 10/12): dòng "Học liệu x/y chủ đề đã ban hành"; chưa đủ thì bấm mở Học liệu lọc sẵn chủ đề chưa ban hành của loại CT
  const pubLine = (r: R) => { const ok = r.ts.filter(t => t.released).length, all = r.ts.length, full = ok === all
    const txt = <>Học liệu <b>{ok}/{all}</b> chủ đề đã ban hành {full ? '✓' : '›'}</>
    return full ? <span className="trkcard-pub ok">{txt}</span>
      : <span className="trkcard-pub" role="link" tabIndex={0} title="Mở Học liệu: chủ đề chưa ban hành"
        onClick={e => { e.stopPropagation(); askLibFilter(r.t.code); go?.('Học liệu') }}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); askLibFilter(r.t.code); go?.('Học liệu') } }}>{txt}</span> }
  const toggle = <ViewToggle value={mode} onChange={setMode} />
  const menu = [{ label: 'Tất cả chủ đề', onClick: () => setView({ k: 'all' }) },
    ...catalogs.map(([l]) => ({ label: l, group: 'Danh mục', onClick: () => setView({ k: 'cat', tab: l }) }))]
  return <>
    <HeadAction>
      {admin && <button type="button" className="primary ttadd" onClick={() => { setMsg(''); setEdit('') }}>+ Thêm loại chương trình</button>}
      <span className="headmore"><RowMenu items={menu} label="Loại chương trình" /></span>
    </HeadAction>
    {msg && <p className="msg" role="status">{msg}</p>}
    {/* Thẻ | Danh sách dùng chung một bảng (chốt 11/12): cùng ô tìm, Tìm theo, Lọc theo cột, Sắp xếp; dạng Thẻ chỉ đổi cách vẽ */}
    <DataTable fit fitCols className="ttwrap" pro colFilter id="program-types-v2" rows={rows} rowKey={r => r.t.code} cols={cols} noun="loại chương trình"
      right={toggle} onRow={open} empty="Chưa có loại chương trình nào."
      cardFilters={[]}
      cards={mode === 'cards' ? shown => <div className="trkcards">{shown.map(r => <TrackCard key={r.t.code} t={r.t} schools={schoolsOf(r.t.code)} pkgs={pkgText(r.t.code)} onOpen={() => open(r)}
        size={r.ts.length ? <span>{r.t.use_modules === false ? '' : `${r.nm} học phần · `}{r.ts.length} chủ đề</span> : <span className="sub">Chưa có chủ đề</span>}
        extra={admin && r.ts.length ? pubLine(r) : undefined} />)}</div> : undefined} />
  </>
}

/** Thông tin chung của loại CT ở đầu trang chi tiết (cùng kiểu Thông tin chung của chủ đề): thẻ nhãn, các ô thông tin, mô tả, ghi chú */
export function TrackInfo({ t, pkgs }: { t: StemTrack; pkgs: ProgramPackage[] }) {
  const none = <span className="tcnone">Chưa nhập</span>
  const pills = (l: string[]) => l.length ? <span>{l.map(x => <i key={x} className="tcpill">{x}</i>)}</span> : none
  const [min, setMin] = useState(() => localStorage.getItem('trkov.min') === '1')
  const toggle = () => { setMin(v => { localStorage.setItem('trkov.min', v ? '0' : '1'); return !v }); setTimeout(() => window.dispatchEvent(new Event('resize')), 0) }
  const btn = <button type="button" className="trkmin" onClick={toggle} title={min ? 'Mở rộng thông tin' : 'Thu gọn thông tin'}
    aria-label={min ? 'Mở rộng thông tin' : 'Thu gọn thông tin'} aria-expanded={!min}><Icon n={min ? 'chevDown' : 'chevUp'} /></button>
  if (min) {
    const sum = t.description?.replace(/\s+/g, ' ').trim() || 'Chưa có mô tả'
    return <section className="tcsec tcbox trkov min" aria-label="Thông tin chung của loại chương trình">
      <span className="trksum" title={sum}>{sum}</span>{btn}</section>
  }
  return <section className="tcsec tcbox trkov" aria-label="Thông tin chung của loại chương trình">
    {btn}
    <div className="tcov">
      <div className="tccards">
        <div><small>Hoạt động giáo dục</small>{t.edu_activity ? <b>{EDU_ACTIVITY_NAME[t.edu_activity]}</b> : none}</div>
        <div><small>Cấp học</small>{t.levels.length ? <b>{t.levels.map(l => STEM_LEVEL_NAME[l]).join(', ')}</b> : none}</div>
        <div><small>Cách xếp lịch</small><b>{SCHEDULE_MODE_NAME[t.schedule_mode ?? 'timetable']}</b></div>
        <div><small>Cấu trúc</small><b>{t.use_modules === false ? 'Chỉ có chủ đề' : 'Chia học phần'}</b></div>
        <div><small>Chọn nội dung</small><b>{schoolRules(t).pick}</b></div>
        <div><small>Thứ tự chủ đề</small><b>{schoolRules(t).order}</b></div>
        <div><small>Xếp tuần</small><b>{schoolRules(t).week}</b></div>
        <div><small>Hình thức</small>{t.form ? <b>{t.form}</b> : none}</div>
        <div><small>Giáo viên dạy</small>{t.teachers ? <b>{t.teachers}</b> : none}</div>
        <div><small>Đối tượng học sinh</small>{t.audience ? <b>{t.audience}</b> : none}</div>
        <div><small>Thời lượng</small>{t.duration ? <b title={t.duration}>{t.duration}</b> : none}</div>
        <div><small>Môn học</small>{pills(t.subjects)}</div>
        <div><small>Trong gói</small>{pills(pkgs.map(p => p.name))}</div>
      </div>
      <div className="tcreq"><small>Mô tả</small>{t.description ? <p style={{ whiteSpace: 'pre-line' }}>{t.description}</p> : none}</div>
      {t.notes && <div className="tcreq"><small>Ghi chú, căn cứ</small><p style={{ whiteSpace: 'pre-line' }}>{t.notes}</p></div>}
    </div>
  </section>
}
