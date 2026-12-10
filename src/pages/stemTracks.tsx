import { useEffect, useRef, useState } from 'react'
import { BgPicker } from '../components/TechCover'
import { TrackCover } from '../components/TrackCard'
import { MultiSelect } from '../components/MultiSelect'
import { SubjectMulti } from '../components/Pickers'
import { supabase } from '../lib/supabase'
import { PROGRAM_COLOR } from './teacher/common'
import { useEduLevels } from '../lib/eduLevels'
import { ElView, HeadSave } from '../components/ElView'
import { DataTable, type Col } from '../components/DataTable'
import { HeadAction } from '../components/PageFrame'
import { DetailHead } from '../components/DetailHead'
import { ActionBar, type Act } from '../components/ActionBar'
import { EDU_ACTIVITIES, EDU_ACTIVITY_NAME, ORDER_MODES, PICK_MODES, SCHEDULE_MODES, SCHEDULE_MODE_NAME, STEM_LEVELS, STEM_LEVEL_NAME, WEEK_MODES, orderModeOf, pickModeOf, schoolRules, useStemTracks, weekModeOf,
  type EduActivity, type OrderMode, type PickMode, type ScheduleMode, type StemLevel, type StemTrack, type WeekMode, trackLabel, defTrackColor } from '../lib/stemTracks'

// Danh mục loại chương trình (migration 062, 064, 147): CT1–CT4; KDI thêm loại mới, sửa tên, mô tả, môn học,
// cấp học áp dụng, ngừng dùng hoặc xoá loại chưa được dùng; đơn vị khác xem. Kèm các chương trình giáo dục đang ban hành của từng loại.
type Prog = { id: string; code: string | null; title: string; ct_code: string; level: string; version_no: number }
export const trackErr = (m: string) => (/stem_tracks_label_uq|duplicate key.*label/i.test(m) ? 'Mã hiển thị này đã có loại chương trình khác dùng.'
  : /stem_tracks_label_check/i.test(m) ? 'Mã hiển thị tối đa 12 ký tự.'
  : /column .*(color|bg_url)/i.test(m) ? 'Hãy chạy migration 205 trên Supabase để lưu hình nền.'
  : /schema cache|does not exist|column .*(sort|active|form|schedule_mode|school_|label|pick_mode|order_mode|week_mode|min_)/i.test(m) ? 'Hãy chạy migration 147–182 trên Supabase.'
  : /row-level|42501|permission/i.test(m) ? 'Chỉ quản trị nền tảng KDI sửa được danh mục này.'
  : /23503|foreign key/i.test(m) ? 'Loại này đang được chương trình, bài giảng, học liệu hoặc lớp dùng — hãy chuyển sang "Ngừng dùng".'
  : /23505|duplicate/i.test(m) ? 'Mã loại đã có.'
  : /stem_tracks_code_check/i.test(m) ? 'Mã gồm 2–12 ký tự: chữ in hoa, số, "-" hoặc "_", bắt đầu bằng chữ (vd. CT5).' : m)
export const BLANK_TRACK: StemTrack = { code: '', name: '', title: '', description: '', subjects: [], levels: [], sort: 0, active: true,
  form: '', edu_activity: '', teachers: '', audience: '', duration: '', notes: '', school_pick_topics: false, school_arrange_ppct: true, schedule_mode: 'timetable', use_modules: true,
  pick_mode: 'module', order_mode: 'fixed', week_mode: 'school', min_per_module: null, min_total: null }
/** Thiết lập KDI cấu hình cho trường (147) — dùng chung ở chi tiết và danh sách */
const settingsOf = (t: StemTrack) => [
  t.use_modules === false ? 'Chỉ có chủ đề' : 'Chia học phần',
  schoolRules(t).pick, schoolRules(t).order, schoolRules(t).week,
  SCHEDULE_MODE_NAME[t.schedule_mode ?? 'timetable'],
]

export function StemTracksCatalog() {
  const { tracks, reload } = useStemTracks()
  const { name: levelName } = useEduLevels()
  const [admin, setAdmin] = useState(false)
  const [progs, setProgs] = useState<Prog[]>([])
  const [edit, setEdit] = useState<string | null>(null)
  const trackSave = useRef<(() => void) | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  async function remove(t: StemTrack) {
    if (!confirm(`Xoá loại chương trình ${t.code} · ${t.name}? Chỉ xoá được khi chưa có chương trình, bài giảng, học liệu hay lớp nào dùng.`)) return
    const { data, error } = await supabase.from('stem_tracks').delete().eq('code', t.code).select('code')
    if (error) return setMsg(trackErr(error.message + ' ' + (error.code ?? '')))
    if (!data?.length) return setMsg(trackErr('row-level'))
    setMsg(''); setOpen(null); reload()
  }
  useEffect(() => {
    supabase.rpc('is_platform_admin').then(({ data }) => setAdmin(!!data))
    supabase.from('edu_programs').select('id, code, title, ct_code, level, version_no').eq('kind', 'stem').eq('status', 'published').order('code')
      .then(({ data }) => setProgs((data ?? []) as Prog[]))
  }, [])
  if (edit !== null) {
    const t = tracks.find(x => x.code === edit)
    const done = () => { setEdit(null); reload() }
    return <ElView back={open ? 'Chi tiết loại chương trình' : 'Loại chương trình'} onBack={() => setEdit(null)}
      title={t ? <><span className="progchip" style={{ background: PROGRAM_COLOR[t.code], color: '#fff' }}>{trackLabel(t.code)}</span> Sửa loại chương trình</> : 'Thêm loại chương trình'}
      actions={<HeadSave onCancel={() => setEdit(null)} onSave={() => trackSave.current?.()} />}>
      {t ? <TrackForm key={t.code} t={t} saveRef={trackSave} onCancel={() => setEdit(null)} onSaved={done} />
        : <TrackForm t={{ ...BLANK_TRACK, sort: tracks.reduce((m, x) => Math.max(m, x.sort ?? 0), 0) + 1 }} isNew saveRef={trackSave} onCancel={() => setEdit(null)} onSaved={done} />}
    </ElView>
  }
  const cur = open ? tracks.find(x => x.code === open) : undefined
  if (cur) {
    const list = progs.filter(p => p.ct_code === cur.code)
    const acts: Act[] = admin ? [
      { key: 'edit', label: 'Sửa', icon: 'pencil', onClick: () => { setMsg(''); setEdit(cur.code) } },
      { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: () => remove(cur) },
    ] : []
    return <>
      <DetailHead back="Loại chương trình" onBack={() => { setOpen(null); setMsg('') }}
        title={<><span className="progchip" style={{ background: PROGRAM_COLOR[cur.code], color: '#fff' }}>{trackLabel(cur.code)}</span> {cur.title}</>}
        extra={<span className={'pill ' + (cur.active === false ? 'inactive' : 'good')}>{cur.active === false ? 'Ngừng dùng' : 'Đang dùng'}</span>} />
      <div className="bar"><small className="sub">{cur.name}</small>{acts.length > 0 && <div className="tools"><ActionBar items={acts} /></div>}</div>
      {msg && <p className="msg" role="status">{msg}</p>}
      <div className="pdsub pdgrid">
        <div className="pdmain">
          <div className="panel pdcard"><h4>Thông tin triển khai</h4>
            <dl className="pddl">
              <dt>Giáo viên dạy</dt><dd>{cur.teachers || '—'}</dd>
              <dt>Đối tượng học sinh</dt><dd>{cur.audience || '—'}</dd>
              <dt>Thời lượng</dt><dd>{cur.duration || '—'}</dd>
            </dl>
            {cur.notes && <><h5 style={{ margin: '10px 0 4px' }}>Ghi chú, căn cứ</h5><p style={{ margin: 0, whiteSpace: 'pre-line' }}>{cur.notes}</p></>}
          </div>
          <div className="panel pdcard"><h4>Chương trình giáo dục đang ban hành ({list.length})</h4>
            {list.length ? <table className="table"><thead><tr><th>Chương trình</th><th>Mã</th><th>Cấp học</th><th>Phiên bản</th></tr></thead>
              <tbody>{list.map(p => <tr key={p.id}><td>{p.title}</td><td>{p.code ?? '—'}</td><td>{levelName(p.level)}</td><td>v{p.version_no}</td></tr>)}</tbody></table>
              : <small className="sub">Chưa có. Tạo ở tab "Chương trình", chọn loại {cur.code}.</small>}
          </div>
        </div>
        <div className="pdside">
          <div className="panel pdcard"><h4>Thông tin chung</h4>
            <dl className="pddl sm">
              <dt>Mã hiển thị</dt><dd>{trackLabel(cur.code)}{cur.label?.trim() ? <small className="sub"> · mã gốc {cur.code}</small> : null}</dd>
              <dt>Tên ngắn</dt><dd>{cur.name || '—'}</dd>
              <dt>Thứ tự</dt><dd>{cur.sort ?? 0}</dd>
              <dt>Cấp học</dt><dd>{cur.levels.length ? cur.levels.map(l => STEM_LEVEL_NAME[l]).join(', ') : 'Chưa chọn'}</dd>
              <dt>Hình thức</dt><dd>{cur.form || '—'}</dd>
              <dt>Hoạt động giáo dục</dt><dd>{cur.edu_activity ? EDU_ACTIVITY_NAME[cur.edu_activity] : '—'}</dd>
            </dl>
          </div>
          <div className="panel pdcard"><h4>Thiết lập cho trường</h4>
            <dl className="pddl sm">
              <dt>Chia theo học phần</dt><dd>{cur.use_modules === false ? 'Không (chỉ có chủ đề)' : 'Có'}</dd>
              <dt>Trường chọn nội dung</dt><dd>{schoolRules(cur).pick}</dd>
              <dt>Thứ tự chủ đề</dt><dd>{schoolRules(cur).order}</dd>
              <dt>Xếp tuần</dt><dd>{schoolRules(cur).week}</dd>
              <dt>Cách xếp lịch</dt><dd>{SCHEDULE_MODE_NAME[cur.schedule_mode ?? 'timetable']}</dd>
            </dl>
            <small className="sub">Thứ tự học phần và chủ đề do KDI quy định, trường không đổi được.</small>
          </div>
          <div className="panel pdcard"><h4>Mô tả</h4>{cur.description ? <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{cur.description}</p> : <small className="sub">Chưa có</small>}</div>
          <div className="panel pdcard"><h4>Môn học ({cur.subjects.length})</h4>
            <div>{cur.subjects.length ? cur.subjects.map(x => <span key={x} className="chip" style={{ paddingRight: 12 }}>{x}</span>) : <small className="sub">Chưa có</small>}</div></div>
        </div>
      </div>
    </>
  }
  const cols: Col<StemTrack>[] = [
    { key: 'code', label: 'Mã', fixed: true, thClass: 'c-no c-code', text: t => trackLabel(t.code), cell: t => <span className="progchip" style={{ background: PROGRAM_COLOR[t.code], color: '#fff' }}>{trackLabel(t.code)}</span> },
    { key: 'title', label: 'Loại chương trình', fixed: true, thClass: 'c-ttl', text: t => t.title + ' ' + t.name, cell: t => <><b>{t.title}</b>{t.name && t.name.trim() !== t.title.trim() && <span className="sub"> · {t.name}</span>}</> },
    { key: 'desc', label: 'Mô tả', off: true, text: t => t.description ?? '', cell: t => t.description || <small className="sub">—</small> },
    { key: 'subj', label: 'Môn học', text: t => t.subjects.join(', '), values: t => t.subjects, cell: t => t.subjects.length ? t.subjects.join(', ') : <small className="sub">Chưa có</small> },
    { key: 'lv', label: 'Cấp học', text: t => t.levels.map(l => STEM_LEVEL_NAME[l]).join(', '), values: t => t.levels.map(l => STEM_LEVEL_NAME[l]),
      cell: t => t.levels.length ? t.levels.map(l => STEM_LEVEL_NAME[l]).join(', ') : <small className="sub">Chưa chọn</small> },
    { key: 'act', label: 'Hoạt động GD', text: t => t.edu_activity ? EDU_ACTIVITY_NAME[t.edu_activity] : '', values: t => [t.edu_activity ? EDU_ACTIVITY_NAME[t.edu_activity] : 'Chưa chọn'],
      cell: t => t.edu_activity ? EDU_ACTIVITY_NAME[t.edu_activity] : <small className="sub">—</small> },
    { key: 'set', label: 'Thiết lập cho trường', text: t => settingsOf(t).join(', '), cell: t => <small>{settingsOf(t).join(' · ')}</small> },
    { key: 'progs', label: 'CT đang ban hành', off: true, text: t => String(progs.filter(p => p.ct_code === t.code).length), cell: t => {
      const list = progs.filter(p => p.ct_code === t.code)
      return list.length ? <span title={list.map(p => `${p.title} · ${levelName(p.level)} · v${p.version_no}`).join('\n')}>{list.length} chương trình</span> : <small className="sub">Chưa có</small> } },
    { key: 'st', label: 'Trạng thái', text: t => t.active === false ? 'Ngừng dùng' : 'Đang dùng', values: t => [t.active === false ? 'Ngừng dùng' : 'Đang dùng'],
      cell: t => <span className={'pill ' + (t.active === false ? 'inactive' : 'good')}>{t.active === false ? 'Ngừng dùng' : 'Đang dùng'}</span> },
  ]
  return (
    <>
      {admin && <HeadAction><button type="button" className="primary ttadd" onClick={() => { setMsg(''); setEdit('') }}>+ Thêm loại chương trình</button></HeadAction>}
      {msg && <p className="msg" role="status">{msg}</p>}
      <DataTable fit id="stem-tracks" className="trktbl" rows={tracks} rowKey={t => t.code} cols={cols} simple
        onRow={t => { setMsg(''); setOpen(t.code) }}
        empty="Chưa có loại chương trình nào." />
      <p className="tablenote sub">{admin ? 'Bấm một dòng để xem chi tiết, sửa hoặc xoá. Loại đã được dùng thì không xoá được, chỉ chuyển sang "Ngừng dùng".' : 'Chỉ quản trị nền tảng KDI sửa được danh mục này.'} Học phần và chủ đề của từng loại soạn ở tab "Loại chương trình".</p>
    </>
  )
}

export function TrackForm({ t, isNew = false, onCancel, onSaved, saveRef }: { t: StemTrack; isNew?: boolean; onCancel: () => void; onSaved: () => void; saveRef?: { current: (() => void) | null } }) {
  const [f, setF] = useState<StemTrack>({ ...t, subjects: [...t.subjects], levels: [...t.levels] })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const toggle = (l: StemLevel) => setF({ ...f, levels: f.levels.includes(l) ? f.levels.filter(x => x !== l) : [...f.levels, l] })
  async function save() {
    if (!f.name.trim() || !f.title.trim()) return setErr('Nhập tên và tên đầy đủ.')
    const code = f.code.trim().toUpperCase()
    if (isNew && !/^[A-Z][A-Z0-9_-]{1,11}$/.test(code)) return setErr(trackErr('stem_tracks_code_check'))
    setBusy(true); setErr('')
    const row = { label: (f.label ?? '').trim(), name: f.name, title: f.title, description: f.description, subjects: f.subjects, levels: f.levels, sort: Number(f.sort) || 0, active: f.active !== false,
      form: f.form ?? '', edu_activity: f.edu_activity ?? '', teachers: f.teachers ?? '', audience: f.audience ?? '', duration: f.duration ?? '', notes: f.notes ?? '',
      use_modules: f.use_modules !== false, schedule_mode: f.schedule_mode ?? 'timetable', color: f.color || null, bg_url: f.bg_url || null,
      pick_mode: pickModeOf(f), order_mode: orderModeOf(f), week_mode: weekModeOf(f), min_per_module: pickModeOf(f) === 'topic' ? f.min_per_module ?? null : null, min_total: pickModeOf(f) === 'all' ? null : f.min_total ?? null }
    const { data, error } = isNew
      ? await supabase.from('stem_tracks').insert({ ...row, code }).select('code')
      : await supabase.from('stem_tracks').update(row).eq('code', t.code).select('code')
    setBusy(false)
    if (error) return setErr(trackErr(error.message + ' ' + (error.code ?? '')))
    if (!data?.length) return setErr(trackErr('row-level'))
    onSaved()
  }
  if (saveRef) saveRef.current = () => { if (!busy) save() }
  // Hai khối: trái = thông tin mô tả (lưới tối đa 3 cột), phải = phạm vi và thiết lập cho trường
  return (
    <div className="pdgrid trackform">
      <section className="panel">
        <div className="formgrid g3">
          {isNew ? <label className="field"><span>Mã loại *</span><input value={f.code} maxLength={12} placeholder="VD: CT6" onChange={e => setF({ ...f, code: e.target.value.toUpperCase() })} /></label>
            : <label className="field"><span>Mã loại</span><input value={t.code} disabled /></label>}
          <label className="field"><span>Mã hiển thị</span><input value={f.label ?? ''} maxLength={12} placeholder={isNew ? 'Để trống = dùng mã loại' : `Để trống = ${t.code}`}
            title={'Mã hiện trên mọi màn hình.' + (isNew ? '' : ` Mã gốc ${t.code} giữ nguyên để nối dữ liệu.`)}
            onChange={e => setF({ ...f, label: e.target.value })} /></label>
          <label className="field"><span>Thứ tự hiển thị</span><input type="number" min={0} value={f.sort ?? 0} onChange={e => setF({ ...f, sort: Number(e.target.value) })} /></label>
          <label className="field"><span>Tên ngắn (hiện trên thẻ) *</span><input value={f.name} maxLength={80} placeholder="VD: Trải nghiệm STEM" onChange={e => setF({ ...f, name: e.target.value })} /></label>
          <label className="field s2"><span>Tên đầy đủ *</span><input value={f.title} maxLength={160} placeholder="VD: Chương trình trải nghiệm STEM cơ bản" onChange={e => setF({ ...f, title: e.target.value })} /></label>
          <label className="field"><span>Trạng thái</span><select value={f.active === false ? 'off' : 'on'} onChange={e => setF({ ...f, active: e.target.value === 'on' })}>
            <option value="on">Đang dùng</option><option value="off">Ngừng dùng (không chọn được khi soạn mới)</option></select></label>
          <label className="field"><span>Hình thức</span><input value={f.form ?? ''} maxLength={120} placeholder="VD: Trải nghiệm STEM" onChange={e => setF({ ...f, form: e.target.value })} /></label>
          <label className="field"><span>Hoạt động giáo dục</span><select value={f.edu_activity ?? ''} onChange={e => setF({ ...f, edu_activity: e.target.value as EduActivity })}>
            {EDU_ACTIVITIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="field wide"><span>Mô tả</span><textarea rows={2} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></label>
          <label className="field"><span>Giáo viên dạy</span><input value={f.teachers ?? ''} onChange={e => setF({ ...f, teachers: e.target.value })} /></label>
          <label className="field s2"><span>Đối tượng học sinh</span><input value={f.audience ?? ''} onChange={e => setF({ ...f, audience: e.target.value })} /></label>
          <label className="field"><span>Thời lượng</span><textarea rows={2} value={f.duration ?? ''} onChange={e => setF({ ...f, duration: e.target.value })} /></label>
          <label className="field s2"><span>Ghi chú, căn cứ</span><textarea rows={2} value={f.notes ?? ''} onChange={e => setF({ ...f, notes: e.target.value })} /></label>
        </div>
        {/* Chốt 10/12: thiết lập cho trường chuyển sang cột trái để form vừa một màn hình; cột phải chỉ còn Hình nền + Phạm vi */}
          <p className="pdsec">Cách dạy & thiết lập cho trường</p>
          <div className="formgrid g3">
              <label className="field inline trk-mods"><input type="checkbox" checked={f.use_modules !== false} onChange={e => setF({ ...f, use_modules: e.target.checked })} /> Chia theo học phần</label>
            <label className="field"><span>Cách xếp lịch</span><select value={f.schedule_mode ?? 'timetable'} onChange={e => setF({ ...f, schedule_mode: e.target.value as ScheduleMode })}>
              {SCHEDULE_MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="field"><span>Xếp tuần</span><select value={weekModeOf(f)} onChange={e => setF({ ...f, week_mode: e.target.value as WeekMode })}>
              {WEEK_MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="field"><span>Trường chọn nội dung</span><select value={pickModeOf(f)} onChange={e => setF({ ...f, pick_mode: e.target.value as PickMode })}>
              {PICK_MODES.map(([k, l]) => <option key={k} value={k}>{k === 'topic' && f.use_modules === false ? 'Chọn từng chủ đề' : l}</option>)}</select></label>
            {pickModeOf(f) !== 'all' && <>
              {pickModeOf(f) === 'topic' && f.use_modules !== false && <label className="field"><span>Tối thiểu mỗi học phần</span>
                <select value={f.min_per_module ?? ''} onChange={e => setF({ ...f, min_per_module: e.target.value ? +e.target.value : null })}>
                    <option value="">Không giới hạn</option>{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n} chủ đề</option>)}</select></label>}
              <label className="field"><span>Tối thiểu cả năm</span>
                <input type="number" min={1} max={500} placeholder="Không giới hạn" value={f.min_total ?? ''} onChange={e => setF({ ...f, min_total: e.target.value ? Math.max(1, +e.target.value) : null })} /></label>
            </>}
            <label className="field"><span>Thứ tự chủ đề/ dự án</span><select value={orderModeOf(f)} onChange={e => setF({ ...f, order_mode: e.target.value as OrderMode })}>
              {ORDER_MODES.filter(([k]) => f.use_modules !== false || k !== 'free').map(([k, l]) => <option key={k} value={k}>{k === 'in_module' && f.use_modules === false ? 'Trường đổi thứ tự' : l}</option>)}</select></label>
          </div>
        {err && <p className="warnline">{err}</p>}
        {!saveRef && <div className="actions">
          <button onClick={onCancel} disabled={busy}>Huỷ</button>
          <button className="primary" onClick={save} disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
        </div>}
      </section>
      <aside className="panel pdcard">
        {/* Hình nền thẻ loại (205): đầu cột phải, giống form gói (chốt 10/12); đầu thẻ xem trước ở trên, màu + ảnh ở dưới */}
        <p className="pdsec">Hình nền</p>
        <div className="trkbg"><BgPicker color={f.color} defColor={defTrackColor(f.code)} url={f.bg_url} onColor={c => setF({ ...f, color: c })} onUrl={u => setF({ ...f, bg_url: u })}
          preview={<TrackCover t={f} />} /></div>
        <p className="pdsec">Phạm vi</p>
        <div className="formgrid">
          <div className="field"><span>Cấp học áp dụng</span>
            <MultiSelect value={f.levels} onChange={v => setF({ ...f, levels: v as StemLevel[] })} options={STEM_LEVELS.map(([k, l]) => [k, l])} placeholder="Chọn cấp học…" ariaLabel="Cấp học áp dụng" /></div>
          <div className="field"><span>Các môn học trong chương trình</span>
            <SubjectMulti value={f.subjects} onChange={v => setF({ ...f, subjects: v })} placeholder="Chọn môn từ danh mục Môn học…" ariaLabel="Các môn học trong chương trình" /></div>
        </div>
      </aside>
    </div>
  )
}
