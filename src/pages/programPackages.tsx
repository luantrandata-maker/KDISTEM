import { LevelTicks, GRADE_LEVELS, gradesLabel } from '../components/LevelTicks'
import { BgPicker, TechChip, techBg } from '../components/TechCover'
import { TrackChip } from '../components/TrackName'
import { trackName } from '../lib/stemTracks'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FitScreen } from '../components/FitScreen'
import { useColResize } from '../components/ColResize'
import { ApplyTag } from '../components/ApplyTag'
import { supabase } from '../lib/supabase'
import { EDU_ACTIVITY_NAME, useStemTracks, type StemTrack, trackLabel } from '../lib/stemTracks'
import { InfoTip } from '../components/InfoTip'
import { activeGrades, fmtGrades, gradeName, gradeShort, useEduLevels } from '../lib/eduLevels'
import { frameErr, loadFrame, loadPackages, placeKey, sharedTopics, slotTopics, type PackageTopicSlot, type SlotPlace, type PackageItem, type PackageSkip, type ProgramModule, type ProgramPackage, type ProgramTopic } from '../lib/programFrame'
import { PROGRAM_COLOR } from './teacher/common'
import { HeadAction } from '../components/PageFrame'
import { ColFilter, DataTable } from '../components/DataTable'
import { DetailHead } from '../components/DetailHead'
import { ElView } from '../components/ElView'
import { RowMenu } from '../components/ProTools'
import { Chip } from './dist/Editor'
import { MultiSelect } from '../components/MultiSelect'
import { Drawer } from '../components/Drawer'
import { TopicContents } from './topicContents'
import { PartsCell, PubPill, StatusPill, fullCount, useTopicParts } from '../lib/topicParts'
import { usePackageSchoolRows } from './ph1/status'
import { currentYear, type SchoolPkgRow } from '../lib/schoolPackages'
import { deptView } from './ppct/org'
import { PackageHistory, pkgSaveErr, restoreContent } from './packageHistory'
import { lastVersion, loadVersions, pubErr, vText, type PkgVersion } from '../lib/packageVersions'
import { changeText, contentItems, diffItems, loadContents } from '../lib/packageContent'

// Gói STEM theo khung chương trình (148): mỗi gói gồm các loại chương trình; mỗi loại, mỗi khối chọn học phần ở từng vị trí
// (Học phần 1, Học phần 2…). Xem một gói, so sánh các gói (tô màu chỗ khác nhau). Chỉ KDI sửa.

const chip = (code: string) => <span className="progchip" style={{ background: PROGRAM_COLOR[code], color: '#fff' }}>{trackLabel(code)}</span>
const DIFF = { background: '#dbeafe' }
// Màu từng gói, giống thẻ gói ở trang Gói STEM (xanh dương, tím, cam, đỏ)
const PKG_C = ['#2563eb', '#9333ea', '#ea580c', '#e11d48']
/** Màu gói: màu KDI chọn khi sửa gói (169), chưa chọn thì theo thứ tự gói */
const pkgColor = (p: ProgramPackage | undefined, k: number) => p?.color || PKG_C[k % PKG_C.length]
const pkgTh = (c: string) => ({ background: c, color: '#fff' })
const pkgTd = (c: string) => ({ background: `color-mix(in srgb, ${c} 7%, transparent)` })
// Bảng màu gợi ý khi chọn màu gói
const SWATCH = ['#2563eb', '#9333ea', '#ea580c', '#e11d48', '#059669', '#0891b2', '#ca8a04', '#475569']
const tick = () => <span className="pkgtick" style={{ background: '#cfe3fb', color: '#2f6fd6' }} aria-hidden="true">✓</span>
/** 202: trạng thái gói. Đang tạo → Đang dùng → Ngừng dùng; gói Đang tạo chỉ KDI thấy, chưa gán cho trường */
type PkgState = 'draft' | 'on' | 'off'
const pkgState = (p: ProgramPackage): PkgState => p.draft ? 'draft' : p.active ? 'on' : 'off'
const PKG_STATE: Record<PkgState, string> = { draft: 'Đang tạo', on: 'Đang dùng', off: 'Ngừng dùng' }
const hasCard = (p: ProgramPackage) => !!(p.card_tagline?.trim() || p.card_highlights?.some(x => x.trim()) || p.card_footer?.trim())

/** Thẻ gói: đầu thẻ theo màu gói; thân thẻ giống nhau ở mọi gói. KDI đã soạn thẻ (169) thì hiện câu giới thiệu, các dòng nổi bật, dòng cuối;
 *  chưa soạn thì hiện nội dung tự động (`auto`). Dùng ở trang Gói STEM và phần xem trước khi sửa gói. */
export function PkgCard({ p, color, auto, selected, onOpen, menu, schools, badge, act, faded, dim }: {
  p: ProgramPackage; color: string; auto: React.ReactNode; selected?: boolean; onOpen?: () => void; menu?: React.ReactNode
  /** 183: số trường đang dùng gói (KDI: mọi trường; Sở: trường thuộc Sở, bấm xem danh sách) */
  schools?: React.ReactNode
  /** Trường: gói trường đang dùng (thay nhãn trạng thái); act: nút dưới thẻ (Đề xuất mua gói); faded: gói ngừng dùng KDI đang mở xem */
  badge?: string; act?: React.ReactNode; faded?: boolean
  /** Trường / Sở: gói chưa dùng thì mờ (chốt 09/12) */
  dim?: boolean
}) {
  const card = hasCard(p)
  return <div className={'pkgc' + (p.draft ? ' draft' : '') + (selected ? ' on' : '') + (onOpen ? '' : ' still') + (badge ? ' mine' : '') + (faded ? ' faded' : '') + (dim ? ' dim' : '')} style={{ '--c': color } as React.CSSProperties}
    role={onOpen ? 'button' : undefined} tabIndex={onOpen ? 0 : undefined} aria-pressed={onOpen ? !!selected : undefined}
    title={onOpen ? (selected ? 'Bấm để ẩn chi tiết gói' : 'Bấm để xem chi tiết gói ở bên dưới') : undefined}
    onClick={onOpen} onKeyDown={e => { if (onOpen && e.key === 'Enter' && e.target === e.currentTarget) onOpen() }}>
    {/* Đầu thẻ kiểu công nghệ (chốt 10/12): ảnh nền tải lên, hoặc màu gói + hoa văn mạch + chip */}
    <div className={'pkgc-head' + (p.bg_url ? ' img' : '')} style={{ backgroundColor: color, backgroundImage: techBg(color, p.bg_url) }}>
      {!p.bg_url && <TechChip />}
      <div className="bar" style={{ margin: 0, gap: 6 }}><b className="pkgc-name">{p.name || 'Gói mới'}</b>
        <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', marginLeft: 'auto' }} onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
          {badge ? <span className="pill pkgc-mine">{badge}</span> : (menu || !p.active) && <span className={'pill pkgc-st ' + pkgState(p)}>{PKG_STATE[pkgState(p)]}</span>}{menu}</span></div>
      <small title={p.description} className="pkgc-desc">{p.description || 'Chưa có mô tả.'}</small>
    </div>
    <i className="pkgc-line" aria-hidden="true" />
    <div className="pkgc-body">
      {card ? <>
        {p.card_tagline?.trim() && <div className="pkgc-tg">{p.card_tagline}</div>}
        {(p.card_highlights ?? []).filter(x => x.trim()).map((h, k) => <div key={k} className="pkgc-row">{tick()}<div>{h}</div></div>)}
      </> : auto}
      {schools != null && <div className="pkgc-cnt">{schools}</div>}
      <div className="pkgc-foot"><b>{card ? p.card_footer : ''}</b><span className="pkgc-more">{selected ? '▲ Đang xem' : 'Xem chi tiết ▾'}</span></div>
      {act && <div className="pkgc-act" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>{act}</div>}
    </div>
  </div>
}
const keyOf = (t: string, g: number, s: number) => `${t}|${g}|${s}`

/** Gói STEM theo vai trò (chốt 09/12): KDI quản lý (gói ngừng dùng gom vào ô cuối hàng); trường xem gói đang bán, gói của trường có nhãn,
 *  gói khác có Đề xuất mua gói; Sở xem gói đang bán, số trường chỉ tính trường thuộc Sở. Gói đã ngừng vẫn hiện nếu trường (thuộc Sở) còn dùng */
export function ProgramPackages({ go }: { go?: (page: string) => void } = {}) {
  const { tracks } = useStemTracks()
  useEduLevels() // vẽ lại khi danh mục cấp học tải xong (khối Mầm, Chồi, Lá khi bật cấp Mầm non)
  const active = tracks.filter(t => t.active !== false)
  const schoolRows = usePackageSchoolRows(currentYear())
  const pkgSchools = new Map<string, SchoolPkgRow[]>()
  for (const s of schoolRows) pkgSchools.set(s.package_id!, [...(pkgSchools.get(s.package_id!) ?? []), s])
  const [admin, setAdmin] = useState(false)
  const [dept, setDept] = useState(false)
  // KDI: tab trạng thái gói (chốt 10/12): Tất cả · Đang dùng · Đang tạo · Ngừng dùng; mặc định Đang dùng, nhớ theo máy
  type PkgTab = 'all' | PkgState
  const [pkgTab, setPkgTabS] = useState<PkgTab>(() => { try { const v = localStorage.getItem('pkg-tab'); return v === 'all' || v === 'draft' || v === 'off' ? v : 'on' } catch { return 'on' } })
  const setPkgTab = (v: PkgTab) => { setPkgTabS(v); try { localStorage.setItem('pkg-tab', v) } catch { /* bỏ qua */ } }
  const [listOf, setListOf] = useState<ProgramPackage | null>(null)   // Sở: danh sách trường dùng gói
  const [packages, setPackages] = useState<ProgramPackage[]>([])
  const [items, setItems] = useState<PackageItem[]>([])
  const [skips, setSkips] = useState<PackageSkip[]>([])
  const [slots, setSlots] = useState<PackageTopicSlot[]>([])
  const [modules, setModules] = useState<ProgramModule[]>([])
  const [topics, setTopics] = useState<ProgramTopic[]>([])
  const [msg, setMsg] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  // Thẻ gói thu gọn khi đang xem / so sánh gói (mặc định); tắt trong nút ⋮ để luôn hiện đủ nội dung thẻ. Nhớ theo máy.
  const [fullCards, setFullCardsS] = useState(() => { try { return localStorage.getItem('pkg-full-cards') === '1' } catch { return false } })
  const setFullCards = (v: boolean) => { setFullCardsS(v); try { localStorage.setItem('pkg-full-cards', v ? '1' : '0') } catch { /* bỏ qua */ } }
  const [cmpShow, setCmpShow] = useState(false)   // bảng so sánh nhanh dưới thẻ khi chưa chọn gói: bấm nút để mở / thu gọn
  const [formSlot, setFormSlot] = useState<HTMLElement | null>(null)   // chỗ đặt nút Lưu / Huỷ trên hàng tiêu đề khi sửa gói
  const [by, setBy] = useState<'grade' | 'mod'>('mod')   // So sánh: xem theo học phần (mặc định) hoặc theo khối
  // Lọc theo cấp / khối, dùng chung cho Tổng quan gói và So sánh (tư vấn cho từng trường, trường liên cấp chọn nhiều cấp)
  const [fGs, setFGs] = useState<number[]>([])   // khối đang lọc, rỗng = cả 12 khối
  const selGrades: number[] = fGs.length ? fGs : LEVELS.flatMap(l => [...l.grades])
  const sel = LEVELS.filter(l => l.grades.every(g => selGrades.includes(g)))
  const fName = fGs.length ? gradesLabel(fGs) : 'Cả 12 khối'
  const gtree = <LevelTicks value={fGs} onChange={setFGs} />
  const [editPkg, setEditPkg] = useState<(ProgramPackage & { copyFrom?: string; tab?: string }) | null>(null)
  const [hist, setHist] = useState<ProgramPackage | null>(null)   // 197: gói đang xem nhật ký thay đổi
  const [versions, setVersions] = useState<PkgVersion[]>([])   // 209: phiên bản đã ban hành, mới nhất trước
  const reload = () => Promise.all([loadPackages(), loadFrame(), loadVersions()]).then(async ([p, f, v]) => {
    await loadContents(p.packages.map(x => lastVersion(v, x.id)?.content_id))
    setPackages(p.packages); setItems(p.items); setSkips(p.skips); setSlots(p.slots); setModules(f.modules); setTopics(f.topics); setVersions(v); setMsg(p.error || f.error)
  })
  useEffect(() => { supabase.rpc('is_platform_admin').then(({ data }) => setAdmin(!!data)); deptView().then(setDept); reload() }, [])

  const modName = (id: string) => modules.find(m => m.id === id)?.name ?? '?'
  const cell = (pkg: string, t: string, g: number, s: number) => items.find(i => i.package_id === pkg && i.track_code === t && i.grade === g && i.slot === s)
  // Vị trí (cột) có giá trị ở loại chương trình t, trong các gói đang xét
  const slotsOf = (t: string, pkgs: string[]) => {
    // Loại chia học phần luôn để sẵn 2 cột học phần (HP1, HP2)
    const n = Math.max(active.find(x => x.code === t)?.use_modules === false ? 0 : 2, ...items.filter(i => i.track_code === t && pkgs.includes(i.package_id)).map(i => i.slot))
    return Array.from({ length: n }, (_, i) => i + 1)
  }
  // Ô nào khác nhau giữa các gói đang dùng
  const live = packages.filter(p => p.active)
  const diffKeys = new Set<string>()
  for (const t of active) for (const g of activeGrades()) for (const s of slotsOf(t.code, live.map(p => p.id))) {
    const v = new Set(live.map(p => cell(p.id, t.code, g, s)?.module_id ?? ''))
    if (v.size > 1) diffKeys.add(keyOf(t.code, g, s))
  }
  const diffTracks = (pkg: string) => active.filter(t => activeGrades().some(g => slotsOf(t.code, [pkg]).some(s => diffKeys.has(keyOf(t.code, g, s))))).map(t => t.code)

  async function delPkg(p: ProgramPackage) {
    if (!confirm(`Xoá ${p.name}? Học phần của gói cũng bị xoá theo.`)) return
    const { data, error } = await supabase.from('program_packages').delete().eq('id', p.id).select('id')
    if (error) return setMsg(frameErr(error.message + ' ' + (error.code ?? '')))
    if (!data?.length) return setMsg(frameErr('row-level'))
    setOpenId(null); setMsg(''); reload()
  }

  // Gói đang xem chi tiết ở dưới thẻ: mặc định chưa chọn gói nào (hiện bảng so sánh nhanh); bấm lại thẻ đang xem để ẩn
  const curId = openId || undefined
  const cur = curId ? packages.find(p => p.id === curId) : undefined
  const topicsOfItem = (i: PackageItem) => slotTopics(topics, items, i)
  const statOf = (pkg: string, t?: string) => {
    const its = items.filter(i => i.package_id === pkg && (!t || i.track_code === t) && selGrades.includes(i.grade))
    return { its, mods: [...new Set(its.map(i => i.module_id))], topics: its.reduce((x, i) => x + topicsOfItem(i).length, 0),
      tracks: [...new Set(its.map(i => i.track_code))] }
  }
  // 202: khối còn trống ở các loại chương trình gói có học (để nhắc trước khi Đưa vào dùng)
  const gapsOf = (pkg: string) => active.flatMap(t => {
    const its = items.filter(i => i.package_id === pkg && i.track_code === t.code)
    if (!its.length) return []
    const miss = activeGrades().filter(g => !its.some(i => i.grade === g))
    return miss.length ? [`${trackName(t.code)}: ${fmtGrades(miss)}`] : []
  })
  async function setPkgLive(p: ProgramPackage) {
    const gaps = gapsOf(p.id)
    if (!confirm(`Đưa ${p.name} vào dùng?\n\nGói sẽ hiện cho Sở và trường, có trong So sánh gói và gán được cho trường. Sau đó không chuyển về Đang tạo được.`
      + (gaps.length ? `\n\nChưa có học phần / chủ đề ở: ${gaps.join('; ')}.` : ''))) return
    const { data, error } = await supabase.from('program_packages').update({ active: true, draft: false }).eq('id', p.id).select('id')
    if (error) return setMsg(/draft/.test(error.message) ? 'Hãy chạy migration 202 trên Supabase để dùng trạng thái Đang tạo.' : error.message)
    if (!data?.length) return setMsg('Chưa đổi được trạng thái: tài khoản không có quyền.'); reload()
  }
  async function setPkgActive(p: ProgramPackage, v: boolean) {
    // Ngừng dùng = ngừng bán (chốt 09/12): trường đang dùng vẫn dạy tới hết hạn, gia hạn giữ gói được; không gán mới, không nâng cấp lên gói này
    const k = pkgSchools.get(p.id)?.length ?? 0
    if (!v && !confirm(`Ngừng dùng ${p.name}?\n\n` + (k ? `${k} trường đang dùng gói này. Các trường vẫn dạy tới hết hạn và gia hạn giữ gói được; ` : '')
      + 'không gán mới và không nâng cấp lên gói này được nữa.')) return
    const { data, error } = await supabase.from('program_packages').update({ active: v }).eq('id', p.id).select('id')
    if (error) return setMsg(error.message); if (!data?.length) return setMsg('Chưa đổi được trạng thái: tài khoản không có quyền.'); reload()
  }
  const pkgMenu = (p: ProgramPackage) => [
    { label: 'Sửa gói', onClick: () => setEditPkg(p) },
    // Chuyển trạng thái một lần bấm (chốt 04/12): để trong menu ⋮ của thẻ gói
    p.draft ? { label: 'Đưa vào dùng', onClick: () => setPkgLive(p) } : { label: p.active ? 'Ngừng dùng' : 'Dùng lại', onClick: () => setPkgActive(p, !p.active) },
    { label: 'Lịch sử phiên bản', onClick: () => setHist(p) },
    { label: 'Sao chép thành gói mới', onClick: () => setEditPkg({ ...p, id: '', code: '', name: p.name + ' (bản sao)', sort: p.sort + 1, active: false, draft: true, copyFrom: p.id }) },
    { label: 'Xoá', danger: true, onClick: () => delPkg(p) }]

  const n = packages.length
  // 209: phiên bản gói. Thay đổi cấu trúc chưa ban hành = nội dung hiện tại khác bản mới nhất
  const flatT = (c: string) => tracks.find(t => t.code === c)?.use_modules === false
  const pendingOf = (p: ProgramPackage) => { const v = lastVersion(versions, p.id), own = v && contentItems(v.content_id)
    return own ? diffItems(own, items.filter(i => i.package_id === p.id), (i, all) => slotTopics(topics, all, i), modName, flatT) : [] }
  async function publish(p: ProgramPackage) {
    const nv = (lastVersion(versions, p.id)?.no ?? 0) + 1
    const note = prompt(`Ban hành ${p.name} ${vText(nv)}?\n\nTrường gán mới sẽ nhận ${vText(nv)}. Trường đang dùng giữ bản cũ cho tới khi cập nhật ở Trường áp dụng (trường không bị ảnh hưởng thì tự lên ${vText(nv)}).\n\nGhi chú ban hành (không bắt buộc):`, '')
    if (note === null) return
    const { error } = await supabase.rpc('package_publish', { p_package: p.id, p_note: note.trim() })
    if (error) return setMsg(pubErr(error.message)); reload()
  }
  async function discard(p: ProgramPackage) {
    const v = lastVersion(versions, p.id), its = v && contentItems(v.content_id)
    if (!v || !its || !confirm(`Huỷ các thay đổi chưa ban hành, đưa ${p.name} về ${vText(v.no)}?`)) return
    const { error } = await restoreContent(p.id, its, topics)
    if (error) return setMsg(pkgSaveErr(error.message, error.code)); reload()
  }
  const verOf = (p: ProgramPackage) => { if (!admin || p.draft) return undefined
    const v = lastVersion(versions, p.id); if (!v) return undefined
    const c = pendingOf(p)
    return { head: <>{<span className="pill info pkgver" title={`Ban hành ${new Date(v.at).toLocaleDateString('vi-VN')}${v.by_name ? ' · ' + v.by_name : ''}`}>{vText(v.no)}</span>}
        {c.length > 0 && <span className="pill warn">Có thay đổi chưa ban hành</span>}</>,
      acts: <><button type="button" className="primary" disabled={!c.length} onClick={() => publish(p)} title={c.length ? '' : 'Không có thay đổi cấu trúc để ban hành'}>Ban hành {vText(v.no + 1)}</button>
        {c.length > 0 && <button type="button" onClick={() => discard(p)}>Huỷ thay đổi</button>}</>,
      banner: c.length > 0 ? <div className="tcverban"><span>ⓘ Thay đổi so với {vText(v.no)}: {changeText(c)}. Trường gán mới vẫn nhận {vText(v.no)} cho tới khi ban hành.</span></div> : null }
  }
  const ORDER: Record<PkgState, number> = { on: 0, draft: 1, off: 2 }
  const tabCnt = (k: PkgTab) => k === 'all' ? packages.length : packages.filter(p => pkgState(p) === k).length
  const tabOn: PkgTab = pkgTab !== 'all' && !tabCnt(pkgTab) ? 'all' : pkgTab   // tab trống thì ẩn, về Tất cả
  const school = !admin && !dept
  // Trường: gói đang dùng lên đầu hàng (kể cả gói KDI đã ngừng bán)
  const shownPkgs = (admin ? packages.filter(p => tabOn === 'all' || pkgState(p) === tabOn).sort((a, b) => ORDER[pkgState(a)] - ORDER[pkgState(b)])
    : packages.filter(p => !p.draft && (p.active || pkgSchools.has(p.id))))
    .sort((a, b) => school ? Number(pkgSchools.has(b.id)) - Number(pkgSchools.has(a.id)) : 0)
  // So sánh gói (chốt 11/12): KDI so sánh theo tab đang chọn (gồm cả gói Ngừng dùng / Đang tạo, có ghi trạng thái cạnh tên); Sở, trường chỉ gói đang dùng
  const cmpPkgs = admin ? shownPkgs.map(p => pkgState(p) === 'on' ? p : { ...p, name: `${p.name} (${pkgState(p) === 'draft' ? 'Đang tạo' : 'Ngừng dùng'})` }) : live
  // Số trường x/tổng (chốt 10/12): tổng = số trường đang dùng gói STEM (KDI: mọi trường; Sở: trường của Sở), kèm %
  const totSchools = new Set(schoolRows.filter(s => s.package_id).map(s => s.org_id)).size
  const ofTot = (k: number) => <><b>{k}<span className="pkgc-tot">/{totSchools}</span></b></>
  const pct = (k: number) => totSchools ? <span className="pkgc-pct">{Math.round(100 * k / totSchools)}%</span> : null
  const cntOf = (p: ProgramPackage): React.ReactNode => { const k = new Set((pkgSchools.get(p.id) ?? []).map(s => s.org_id)).size
    return admin ? (p.draft ? <span className="pkgc-draftnote">Chưa gán được cho trường</span> : <>{ofTot(k)} trường đang dùng{pct(k)}</>) : !dept ? undefined
      : k ? <><button type="button" className="linkbtn pkgc-cntb" onClick={e => { e.stopPropagation(); setListOf(p) }}>{ofTot(k)} trường của Sở ›</button>{pct(k)}</> : <>{ofTot(0)} trường của Sở{pct(0)}</> }
  const mineOf = (p: ProgramPackage) => { if (!school) return undefined
    const gs = [...new Set((pkgSchools.get(p.id) ?? []).flatMap(s => s.grades ?? []))].sort((a, b) => a - b)
    return pkgSchools.has(p.id) ? 'Trường đang dùng' + (gs.length ? ' · ' + fmtGrades(gs, 'K') : '') : undefined }
  // Tóm tắt một loại chương trình trong một gói: khối có học, số học phần (hoặc chủ đề) mỗi khối
  const sumOf = (pkg: string, t: StemTrack) => {
    const x = statOf(pkg, t.code)
    const gs = [...new Set(x.its.map(i => i.grade))].sort((a, b) => a - b)
    const tl = x.its.flatMap(i => topicsOfItem(i))
    const per = t.use_modules === false ? `${perGrade(tl)} chủ đề/khối` : `${Math.max(0, ...gs.map(g => x.its.filter(i => i.grade === g).length))} học phần/khối`
    return { x, gs, text: gs.length ? `${fmtGrades(gs)} · ${per}` : '' }
  }
  const perGrade = (list: ProgramTopic[]) => { const g = new Set(list.map(t => t.grade)); return g.size ? Math.round(list.length / g.size) : 0 }
  const ctick = (bg: string, fg: string) => <span className="pkgtick" style={{ background: bg, color: fg }} aria-hidden="true">✓</span>
  const openPkg = (id: string) => { setMsg(''); setOpenId(curId === id ? null : id) }
  // Thẻ gói chưa được KDI soạn: hiện nội dung tự động như trước (phần chung, điểm riêng của gói)
  const autoBody = (p: ProgramPackage, c: string) => {
    const diff = diffTracks(p.id)
    const common = active.map(t => ({ t, ...sumOf(p.id, t) })).filter(r => r.x.its.length && !diff.includes(r.t.code))
    const own = active.filter(t => diff.includes(t.code)).map(t => ({ t, ...sumOf(p.id, t) })).filter(r => r.x.its.length)
    return <>
      {common.map(r => <div key={r.t.code} className="pkgc-row">{tick()}
        <div><span className="pkgc-code">{trackLabel(r.t.code)}</span> {r.t.name}<small>{r.t.use_modules === false ? fmtGrades(r.gs) : r.text}</small></div></div>)}
      {own.length > 0 && <>
        <div className="pkgc-sep"><span>Điểm riêng của gói</span></div>
        {own.map(r => <div key={r.t.code}>
          <div className="pkgc-cap"><span className="pkgc-code">{trackLabel(r.t.code)}</span> {r.t.name}</div>
          {r.t.use_modules === false
            ? <div className="pkgc-row">{ctick(c, '#fff')}<div>{r.text}</div></div>
            : r.x.mods.map(id => <div key={id} className="pkgc-row">{ctick(c, '#fff')}
              <div>{modName(id)}<small>{fmtGrades([...new Set(r.x.its.filter(i => i.module_id === id).map(i => i.grade))].sort((a, b) => a - b))}</small></div></div>)}
        </div>)}
      </>}
      {!common.length && !own.length && <small className="sub">Chưa có học phần{selGrades.length < 12 ? ` ở ${fName}` : ''}.</small>}
    </>
  }
  const curK = cur ? packages.indexOf(cur) : 0
  if (editPkg) return <ElView back="Gói STEM" onBack={() => setEditPkg(null)}
    title={<>{editPkg.id ? `Sửa gói · ${editPkg.name}` : editPkg.copyFrom ? 'Sao chép gói STEM' : 'Thêm gói STEM'} <span className={'pill ' + ({ draft: 'warn', on: 'good', off: 'inactive' } as const)[pkgState(editPkg)]}>{PKG_STATE[pkgState(editPkg)]}</span></>}
    actions={<span ref={setFormSlot} className="pkfacts" />}>
    <PackageForm slot={formSlot} p={editPkg} defColor={pkgColor(undefined, editPkg.id ? Math.max(0, packages.findIndex(x => x.id === editPkg.id)) : packages.length)} auto={(p, c) => p.id ? autoBody(p, c) : <small className="sub">Chưa soạn thẻ: trang hiện nội dung tự động của gói.</small>} tracks={active} items={items} skips={skips} slots={slots} modules={modules} topics={topics} onCancel={() => setEditPkg(null)} onSaved={id => { setEditPkg(null); if (id) setOpenId(id); reload() }} />
  </ElView>


  return <>
    <HeadAction>
      {cmpPkgs.length > 1 && <button type="button" className={'pkgcmpbtn' + (cmpShow && !cur ? ' on' : '')} aria-expanded={cmpShow && !cur} onClick={() => { if (cur) { setOpenId(null); setCmpShow(true) } else setCmpShow(v => !v) }}>So sánh gói <svg aria-hidden width="14" height="14" viewBox="0 0 14 14" style={{ transform: cmpShow && !cur ? 'none' : 'rotate(180deg)' }}><path d="M3 9l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg></button>}
      {admin && <button type="button" className="primary ttadd" onClick={() => setEditPkg({ id: '', code: '', name: '', description: '', sort: packages.reduce((x, p) => Math.max(x, p.sort), 0) + 1, active: false, draft: true })}>+ Thêm gói</button>}
    </HeadAction>
    {listOf && <Drawer closeOnOutside title={`${listOf.name} · ${pkgSchools.get(listOf.id)?.length ?? 0} trường của Sở`} onClose={() => setListOf(null)}>
      <DataTable id="pkg-dept-schools" className="ttwrap" fitCols simple noFoot noTools rows={pkgSchools.get(listOf.id) ?? []} rowKey={s => s.sp_id!} noun="trường"
        cols={[{ key: 'n', label: 'Trường', fixed: true, text: s => s.name, cell: s => <b>{s.name}</b> }, { key: 'p', label: 'Tỉnh, thành phố', w: '30%', text: s => s.province_name ?? '', cell: s => s.province_name ?? '—' },
          { key: 'g', label: 'Khối', w: '24%', text: s => fmtGrades(s.grades ?? [], 'K'), cell: s => s.grades?.length ? fmtGrades(s.grades, 'K') : '—' }]} />
    </Drawer>}
    {hist && <PackageHistory key={hist.id} pkg={hist} tracks={active} modules={modules} topics={topics} versions={versions} onClose={() => setHist(null)} onRestored={reload} />}
    {msg && !cur && <p className="msg" role="status">{msg}</p>}
    {/* Lọc cấp học / khối chỉ nằm trong khung chi tiết gói */}
    {!n ? <p className="sub">Chưa có gói STEM.</p> : <>
      {/* Đang xem một gói: thẻ thu gọn còn phần đầu để chi tiết gói vừa một màn hình */}
      {admin && <div className="pkgtabs" role="tablist" aria-label="Trạng thái gói">
        {(['all', 'on', 'draft', 'off'] as PkgTab[]).filter(k => k === 'all' || tabCnt(k)).map(k => <button key={k} type="button" role="tab" aria-selected={tabOn === k}
          className={tabOn === k ? 'on' : ''} onClick={() => setPkgTab(k)}>{k === 'all' ? 'Tất cả' : PKG_STATE[k]}<span>{tabCnt(k)}</span></button>)}
      </div>}
      <div className="pkgcardsrow">
      {/* Nút tròn nhỏ ở góc trên phải hàng thẻ: hiện đủ / thu gọn thẻ gói khi đang xem hoặc so sánh gói (nhớ theo máy) */}
      {(cur || (cmpShow && cmpPkgs.length > 1)) && <button type="button" className="pkgcardtgl" aria-pressed={fullCards} onClick={() => setFullCards(!fullCards)}
        title={fullCards ? 'Thu gọn thẻ gói' : 'Hiện đủ nội dung thẻ gói'} aria-label={fullCards ? 'Thu gọn thẻ gói' : 'Hiện đủ nội dung thẻ gói'}>
        <svg aria-hidden width="14" height="14" viewBox="0 0 14 14"><path d={fullCards ? 'M3 9l4-4 4 4' : 'M3 5l4 4 4-4'} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg></button>}
      <div className={'pkgcards' + (!fullCards && (cur || (cmpShow && cmpPkgs.length > 1)) ? ' mini' : '')}>
        {shownPkgs.map(p => { const k = packages.indexOf(p), c = pkgColor(p, k), mine = mineOf(p)
          return <PkgCard key={p.id} p={p} color={c} auto={autoBody(p, c)} selected={p.id === curId} onOpen={() => openPkg(p.id)} schools={cntOf(p)} badge={mine} faded={admin && !p.active && !p.draft} dim={!admin && !pkgSchools.has(p.id)}
            act={school && !mine && p.active && go ? <button type="button" className="linkbtn" onClick={() => go('Đề xuất mua gói')}>Đề xuất mua gói ›</button> : undefined}
            menu={admin ? <RowMenu items={pkgMenu(p)} label={p.name} /> : undefined} />
        })}
      </div>
      </div>
      {cur && <PackageDetail key={cur.id} ver={verOf(cur)} pkg={cur} browse={admin || pkgSchools.has(cur.id)} color={pkgColor(cur, curK)} others={packages.filter(p => p.id !== cur.id)} tracks={active} admin={admin} items={items} modules={modules} topics={topics} msg={msg} setMsg={setMsg}
        slotsOf={slotsOf} topicsOfItem={topicsOfItem} menu={[]}
        onChanged={reload} onLevel={k => setFGs([...(LEVELS.find(l => l.k === k)?.grades ?? [])])} inGrades={selGrades} levelFilter={gtree} onEdit={tab => setEditPkg({ ...cur, tab })} />}
      {/* Chưa chọn gói: hiện sẵn bảng so sánh các gói cho phần dưới không trống */}
      {!cur && cmpShow && cmpPkgs.length > 1 && <section className="pkgdet" style={{ '--c': 'var(--primary)' } as React.CSSProperties} aria-label="So sánh nhanh các gói">
        <CompareView tracks={active} packages={cmpPkgs} items={items} topics={topics} skips={skips} modName={modName} grades={selGrades} levels={sel} name={fName} by={by} inline
          filter={extra => <LevelFilter tree={gtree}
            extra={<>{extra}<Seg label="" items={[['grade', 'Khối'], ['mod', 'Học phần']] as ['grade' | 'mod', string][]} on={v => v === by} onPick={setBy} /></>} />} />
      </section>}
    </>}
  </>
}

/** Chi tiết gói hiện ngay dưới thẻ gói: vừa một màn hình, bảng cuộn bên trong khung. Lọc cấp / khối dùng thanh lọc trên trang;
 *  ở đây chỉ lọc loại CT và đổi kiểu xem. Thao tác gói nằm trong nút ⋮. */
function PackageDetail({ ver, pkg, browse, color, onEdit, others, tracks, admin, items, modules, topics, msg, setMsg, slotsOf, topicsOfItem, menu, onChanged, onLevel, inGrades, levelFilter }: {
  /** Trường / Sở chỉ mở chủ đề của gói đang dùng; gói chưa dùng chỉ xem bảng tổng quan (chốt 09/12) */
  browse: boolean
  /** 209 (KDI): nhãn phiên bản, nút Ban hành / Huỷ thay đổi, dòng báo thay đổi chưa ban hành */
  ver?: { head: React.ReactNode; acts: React.ReactNode; banner: React.ReactNode }
  pkg: ProgramPackage; color: string; onEdit: (tab?: string) => void; others: ProgramPackage[]; tracks: StemTrack[]; admin: boolean; items: PackageItem[]; modules: ProgramModule[]; topics: ProgramTopic[]
  msg: string; setMsg: (m: string) => void; slotsOf: (t: string, pkgs: string[]) => number[]
  topicsOfItem: (i: PackageItem) => ProgramTopic[]; menu: { label: string; onClick: () => void; danger?: boolean }[]; onChanged: () => void
  onLevel: (k: string) => void; inGrades: number[]; levelFilter: React.ReactNode   // lọc cấp / khối nằm trên hàng tiêu đề khung chi tiết
}) {
  const mine = items.filter(i => i.package_id === pkg.id && inGrades.includes(i.grade))
  const [code, setCode] = useState('')   // '' = xem tổng quan mọi loại chương trình
  const [sel, setSel] = useState<{ t: string; g: number; sl: number } | null>(null)
  const [openTopic, setOpenTopic] = useState<ProgramTopic | null>(null)
  // Đổi trạng thái / sửa chủ đề trong ngăn: giữ bản mới trong ngăn và tải lại gói
  const topicChanged = (nt?: ProgramTopic) => { if (nt) setOpenTopic(o => o && o.id === nt.id ? { ...o, ...nt } : o); onChanged() }
  const parts = useTopicParts()
  const full6 = (l: ProgramTopic[]) => admin && l.length && parts ? <> · <b>đủ 6 phần: {fullCount(parts, l.map(t => t.id))}/{l.length} chủ đề</b></> : null
  const [gsel, setGsel] = useState<number | null>(null)   // dạng bảng: bấm khối xem mọi chủ đề của khối
  const [edit, setEdit] = useState(false)
  const [grade, setGrade] = useState<number | null>(null)
  const [flatPick, setFlatPick] = useState<StemTrack | null>(null)   // chọn khối cho loại chỉ có chủ đề (KDI1, KDI4)
  const [copySrc, setCopySrc] = useState('')
  const [tf, setTf] = useState<string[]>([])   // lọc loại CT ở Tổng quan (rỗng = tất cả)
  const [infoT, setInfoT] = useState<StemTrack | null>(null)   // bấm tên loại CT: xem thông tin loại và nội dung loại đó trong gói
  const tl = (t: StemTrack) => `${trackLabel(t.code)} · ${t.name}`
  const [pv, setPvS] = useState<'grid' | 'table'>(() => { try { return localStorage.getItem('pkg-view') === 'table' ? 'table' : 'grid' } catch { return 'grid' } })
  const setPv = (v: 'grid' | 'table') => { setSel(null); setGsel(null); setPvS(v); try { localStorage.setItem('pkg-view', v) } catch { /* bỏ qua */ } }
  const track = tracks.find(t => t.code === code)
  const its = mine.filter(i => i.track_code === track?.code)
  const grades = [...new Set(its.map(i => i.grade))].sort((a, b) => a - b)
  const mod = (id: string) => modules.find(m => m.id === id)
  const nTopics = (list: PackageItem[]) => list.reduce((x, i) => x + topicsOfItem(i).length, 0)
  const periods = (i: PackageItem) => mod(i.module_id)?.periods ?? topicsOfItem(i).reduce((x, t) => x + (t.periods || 0), 0)
  const allGrades = [...new Set(mine.map(i => i.grade))].sort((a, b) => a - b)
  const selTrack = sel ? tracks.find(t => t.code === sel.t) : undefined
  const selIts = sel ? mine.filter(i => i.track_code === sel.t && i.grade === sel.g && (sel.sl === 0 || i.slot === sel.sl)).sort((a, b) => a.slot - b.slot) : []
  const addTrack = (t: StemTrack) => { setSel(null); onEdit(t.code) }
  async function copyFrom() {
    if (!copySrc || !confirm('Chép toàn bộ học phần, chủ đề của gói đã chọn vào gói này?')) return
    const src = items.filter(i => i.package_id === copySrc)
    if (!src.length) return setMsg('Gói đã chọn chưa có học phần.')
    const [sk, sl] = await Promise.all([supabase.from('program_package_topic_skips').select('topic_id').eq('package_id', copySrc),
      supabase.from('program_package_topic_slots').select('track_code, grade, topic_id, slot').eq('package_id', copySrc)])
    const r = await supabase.rpc('package_content_save', { p_package: pkg.id, p_items: src.map(({ track_code, grade, slot, module_id }) => ({ track_code, grade, slot, module_id })), p_skips: (sk.data ?? []).map(x => x.topic_id), p_slots: sl.error ? [] : sl.data ?? [] })
    if (r.error) return setMsg(pkgSaveErr(r.error.message, r.error.code))
    setMsg(''); onChanged()
  }
  const empty = !items.some(i => i.package_id === pkg.id)
  const guide = <div className="pkgguide">
    <b>Gói chưa có nội dung. Cách thêm:</b>
    <ol><li>Chủ đề, học phần soạn ở tab <b>Khung chương trình</b> (đã có thì bỏ qua).</li>
      <li>Bấm <b>Thêm vào gói</b> ở loại chương trình cần dùng, chọn khối và học phần.</li>
      <li>Hoặc nhanh hơn: <b>Sao chép từ gói khác</b> rồi sửa lại.</li></ol>
    <div className="pkgguidecards">{tracks.map(t => <div key={t.code} className="panel" style={{ margin: 0, borderTop: `3px solid ${PROGRAM_COLOR[t.code] ?? 'var(--line)'}` }}>
      {chip(t.code)} <b>{t.name}</b><div className="sub">{t.use_modules === false ? 'Chỉ có chủ đề · tick khối' : 'Chọn học phần theo khối'}</div>
      {admin && <button type="button" style={{ marginTop: 8 }} onClick={() => addTrack(t)}>+ Thêm vào gói</button>}</div>)}</div>
    {admin && others.length > 0 && <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12, flexWrap: 'wrap' }}>
      <select value={copySrc} onChange={e => setCopySrc(e.target.value)} aria-label="Gói nguồn"><option value="">Sao chép từ gói khác…</option>
        {others.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
      <button type="button" disabled={!copySrc} onClick={copyFrom}>Sao chép</button></div>}
  </div>
  const Overview = () => empty ? guide : !allGrades.length ? <p className="sub">Gói chưa có học phần ở khối đang lọc.</p> : <>
    <div className="panel" style={{ padding: 0, overflowX: 'auto' }}>
      <div className="pkggrid gon" style={{ gridTemplateColumns: `200px 64px repeat(${allGrades.length}, minmax(64px, 1fr))` }}>
        <div className="hd lb"><b>Loại chương trình (CT)</b></div><div className="hd" title="Học phần / Chủ đề">Phần</div>
        {allGrades.map(g => <div key={g} className="hd">{gradeName(g)}</div>)}
        {tracks.filter(t => !tf.length || tf.includes(t.code)).map((t, ti) => { const c = PROGRAM_COLOR[t.code] ?? 'var(--line)'
          const band = ti % 2 ? ' alt' : ''
          const slots = t.use_modules === false ? [0] : slotsOf(t.code, [pkg.id])
          // Loại CT chưa có trong gói: một ô trải hết các khối, có nút thêm ngay tại đây
          if (!mine.some(i => i.track_code === t.code)) return [
            <div key={t.code} className={'lb grp lbclick' + band} role="button" tabIndex={0} title={`Xem chi tiết ${trackLabel(t.code)}`} onClick={() => { setSel(null); setInfoT(t) }} onKeyDown={e => { if (e.key === 'Enter') setInfoT(t) }} style={{ boxShadow: `inset 4px 0 0 ${c}` }}>{chip(t.code)}<b>{t.name}</b></div>,
            <div key={t.code + '-none'} className={'hpl grp' + band} style={{ gridColumn: `span ${allGrades.length + 1}`, display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="sub">Chưa có trong gói{inGrades.length < 12 ? ' (ở khối đang lọc)' : ''}</span>
              {admin && <button type="button" onClick={() => addTrack(t)}>+ Thêm vào gói</button>}</div>]
          return [
          <div key={t.code} className={'lb grp lbclick' + band} role="button" tabIndex={0} title={`Xem chi tiết ${trackLabel(t.code)}`} onClick={() => { setSel(null); setInfoT(t) }} onKeyDown={e => { if (e.key === 'Enter') setInfoT(t) }} style={{ boxShadow: `inset 4px 0 0 ${c}`, gridRow: `span ${slots.length || 1}` }}>
            {chip(t.code)}<b>{t.name}</b></div>,
          ...slots.flatMap(sl => {
            // Mỗi khối một ô, tên học phần hiện đủ (xuống dòng) cho dễ đọc
            const runs = allGrades.map(g => ({ gs: [g], list: mine.filter(i => i.track_code === t.code && i.grade === g && (sl === 0 || i.slot === sl)) }))
            return [<div key={t.code + sl + '-hp'} className={'hpl' + band + (sl === slots[0] ? ' grp' : '')}>{sl === 0 ? 'Chủ đề/ Dự án' : 'HP' + sl}</div>, ...runs.map(({ gs, list }) => {
            const g = gs[0]
            const on = sel?.t === t.code && gs.includes(sel.g) && sel.sl === sl
            return <button key={t.code + sl + '-' + g} type="button" className={'gc' + band + (sl === slots[0] ? ' grp' : '') + (on ? ' on' : '')} aria-pressed={on} disabled={!list.length}
              style={gs.length > 1 ? { gridColumn: `span ${gs.length}` } : undefined}
              title={`${trackLabel(t.code)} · ${gs.length > 1 ? fmtGrades(gs) : gradeName(g)}${browse ? ': bấm để xem chủ đề' : ''}`} onClick={browse ? () => { setOpenTopic(null); setSel(on ? null : { t: t.code, g, sl }) } : undefined}>
              {!list.length ? <span className="sub">—</span>
                : sl === 0 ? <span className="num" title="Số chủ đề"><b>{nTopics(list)}</b></span>
                : <span className="hp">{mod(list[0].module_id)?.name ?? '?'}{gs.length > 1 && <i> · {fmtGrades(gs)}</i>}</span>}
            </button>
          })] })] })}
      </div>
    </div>
  </>
  // Xem theo khối: phân bổ chương trình như sheet PhanBoCT, gộp một bảng (hàng = khối theo cấp, nhóm cột = loại CT)
  const PhanBo = () => { const ts = tracks.filter(t => !tf.length || tf.includes(t.code))
    const cols = ts.map(t => ({ t, slots: t.use_modules === false ? [0] : slotsOf(t.code, [pkg.id]), has: mine.some(i => i.track_code === t.code) }))
    const lvls = LEVELS.map(l => ({ ...l, gs: allGrades.filter(g => (l.grades as readonly number[]).includes(g)) })).filter(l => l.gs.length)
    if (!allGrades.length) return <p className="sub">Gói chưa có học phần ở khối đang lọc.</p>
    // Như So sánh: hàng tiêu đề gói + bộ lọc đứng yên, bảng vừa màn hình và cuộn bên trong, tiêu đề cột đứng yên
    return <PkgCmpBox className="pkgpb" scroll={false}><table>
      <thead><tr><th rowSpan={2}>Cấp</th><th rowSpan={2}>Khối / lớp</th>
        {cols.map(c => <th key={c.t.code} colSpan={c.slots.length} style={{ borderTop: `3px solid ${PROGRAM_COLOR[c.t.code] ?? 'var(--line)'}` }}>{chip(c.t.code)} {c.t.name}</th>)}</tr>
        <tr>{cols.flatMap(c => c.slots.map(sl => <th key={c.t.code + sl}>{sl === 0 ? 'Số chủ đề' : 'Học phần ' + sl}</th>))}</tr></thead>
      <tbody>{lvls.flatMap(l => l.gs.map((g, gi) => <tr key={g} className={gi === l.gs.length - 1 ? 'pblast' : undefined}>
        {gi === 0 && <td rowSpan={l.gs.length} className="pblv pbcell" role="button" tabIndex={0} title={`Chỉ xem ${l.name}`}
          onClick={() => { setSel(null); setGsel(null); onLevel(l.k) }} onKeyDown={e => { if (e.key === 'Enter') onLevel(l.k) }}>{l.name}</td>}
        {browse ? <td className={'pbcell' + (gsel === g ? ' on' : '')} role="button" tabIndex={0} title={`Xem mọi chủ đề ${gradeName(g)}`}
          onClick={() => { setSel(null); setOpenTopic(null); setGsel(g) }} onKeyDown={e => { if (e.key === 'Enter') { setSel(null); setOpenTopic(null); setGsel(g) } }}><b>{gradeName(g)}</b></td>
          : <td className="pbg"><b>{gradeName(g)}</b></td>}
        {cols.flatMap(c => c.slots.map(sl => {
          const list = mine.filter(i => i.track_code === c.t.code && i.grade === g && (sl === 0 || i.slot === sl))
          const on = sel?.t === c.t.code && sel.g === g && sel.sl === sl
          if (!list.length) return <td key={c.t.code + sl} className="pbnum"><span className="sub">—</span></td>
          const txt = sl === 0 ? <><b>{nTopics(list)}</b> <small className="sub">chủ đề</small></> : mod(list[0].module_id)?.name ?? '?'
          if (!browse) return <td key={c.t.code + sl} className={sl === 0 ? 'pbnum' : 'pbmod'} title={`${trackLabel(c.t.code)} · ${gradeName(g)}`}>{txt}</td>
          return <td key={c.t.code + sl} className={(sl === 0 ? 'pbnum' : 'pbmod') + ' pbcell' + (on ? ' on' : '')} role="button" tabIndex={0}
            title={`${trackLabel(c.t.code)} · ${gradeName(g)}: bấm để xem chủ đề`} style={{ '--k': PROGRAM_COLOR[c.t.code] ?? 'var(--line)' } as React.CSSProperties}
            onClick={() => { setGsel(null); setOpenTopic(null); setSel(on ? null : { t: c.t.code, g, sl }) }}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpenTopic(null); setSel(on ? null : { t: c.t.code, g, sl }) } }}>
            {sl === 0 ? <><b>{nTopics(list)}</b> <small className="sub">chủ đề</small></> : mod(list[0].module_id)?.name ?? '?'}</td>
        }))}</tr>))}</tbody></table></PkgCmpBox>
  }
  return <>
    <section className={'pkgdet' + (browse ? '' : ' view')} style={{ '--c': color } as React.CSSProperties} aria-label={'Chi tiết ' + pkg.name}>
    <div className="pkgdet-h">
      <h3>{pkg.name}</h3>{ver?.head}
      {!empty && allGrades.length > 0 && <small className="sub pkgdet-sum">{new Set(mine.map(i => i.track_code)).size} loại CT · {fmtGrades(allGrades)} · {nTopics(mine.filter(i => allGrades.includes(i.grade)))} chủ đề</small>}
      <span style={{ flex: 1 }} />
      {!edit && <span className="pkgdet-lv">{levelFilter}</span>}
      {!edit && !empty && <span className="pkgdet-tools">
        <span className="lvgrp"><span className="lvlab">Loại CT</span><ColFilter pin label={tf.length ? tf.map(trackName).join(', ') : 'Tất cả'} value={tracks.filter(t => tf.includes(t.code)).map(tl)}
          options={tracks.map(t => [tl(t), nTopics(mine.filter(i => i.track_code === t.code))] as [string, number])}
          onChange={v => { setSel(null); setTf(tracks.filter(t => v.includes(tl(t))).map(t => t.code)) }} /></span>
        <div className="seg frmode" role="group" aria-label="Kiểu xem">
          <button type="button" className={pv === 'grid' ? 'on' : ''} aria-pressed={pv === 'grid'} onClick={() => setPv('grid')}>▦ Tổng quan</button>
          <button type="button" className={pv === 'table' ? 'on' : ''} aria-pressed={pv === 'table'} onClick={() => setPv('table')}>☰ Xem theo khối</button></div>
      </span>}
      {ver && !edit && <span className="pkgdet-ver">{ver.acts}</span>}
      {menu.length > 0 && <span className="pkgdet-menu"><RowMenu items={menu} label={pkg.name} /></span>}
    </div>
    {!edit && ver?.banner}
    {msg && <p className="msg" role="status">{msg}</p>}
    {track && edit
      ? <TrackGrid pkg={pkg} track={track} admin={admin} items={items} modules={modules.filter(m => m.track_code === track.code)} topics={topics}
        slots={slotsOf(track.code, [pkg.id])} diffKeys={new Set<string>()} onChanged={onChanged} onErr={setMsg} startEdit onDone={() => { setEdit(false); setCode('') }} />
      : <div className="pkgfit">{pv === 'grid' || empty ? <Overview /> : <PhanBo />}</div>}
    {browse && sel && selTrack && <Drawer closeOnOutside onClose={() => { setSel(null); setOpenTopic(null) }} onBack={openTopic ? () => setOpenTopic(null) : undefined}
      title={openTopic ? <><TrackChip code={selTrack.code} /> {openTopic.title}</> : <>{chip(selTrack.code)} {selTrack.name} · {gradeName(sel.g)}{sel.sl > 0 && selIts[0] ? ` · HP${sel.sl}` : ''}</>}>
      {openTopic ? <TopicView t={openTopic} admin={admin} onChanged={topicChanged} mod={selTrack.use_modules === false ? undefined : mod(openTopic.module_id)?.name} sgk={selTrack.schedule_mode === 'subject'} />
        : <>{(() => { const all = selIts.flatMap(i => topicsOfItem(i)); return <p className="sub" style={{ marginTop: 0 }}>{all.length} chủ đề · {all.reduce((x, t) => x + (t.periods || 0), 0)} tiết{full6(all)} · bấm vào chủ đề để xem nội dung</p> })()}
          {selIts.map(i => { const list = topicsOfItem(i); return <div key={i.slot} style={{ marginBottom: 14 }}>
            {selTrack.use_modules !== false && <h4 className="pnhead" style={{ margin: '4px 0 6px' }}>Học phần {i.slot}: {mod(i.module_id)?.name ?? '?'} <small className="sub">· {list.length} chủ đề · {periods(i) || '—'} tiết</small></h4>}
            {list.length ? <table className="table slt ttdense"><thead><tr><th className="c-no">TT</th><th>Chủ đề/ Dự án</th><th style={{ width: 70 }}>Số tiết</th>{admin && <th style={{ width: 120 }}>Nội dung</th>}<th style={{ width: 120 }}>{admin ? 'Trạng thái' : 'Học liệu'}</th><th>Môn chủ trì</th></tr></thead>
              <tbody>{list.map((t, k) => <tr key={t.id} className="clickrow" onClick={() => setOpenTopic(t)}><td>{k + 1}</td><td><b>{t.title}</b></td><td>{t.periods}</td>{admin && <td><PartsCell m={parts} topicId={t.id} /></td>}<td>{admin ? <StatusPill t={t} ver /> : <PubPill t={t} />}</td><td>{t.main_subject || <small className="sub">—</small>}</td></tr>)}</tbody></table>
              : <p className="sub">Học phần chưa có chủ đề.</p>}
          </div> })}</>}
    </Drawer>}
    {browse && gsel != null && (() => { const ts = tracks.filter(t => (!tf.length || tf.includes(t.code)) && mine.some(i => i.track_code === t.code && i.grade === gsel))
      const ot = openTopic && ts.find(t => mine.some(i => i.track_code === t.code && i.grade === gsel && topicsOfItem(i).some(x => x.id === openTopic.id)))
      const all = ts.flatMap(t => mine.filter(i => i.track_code === t.code && i.grade === gsel).flatMap(i => topicsOfItem(i)))
      return <Drawer closeOnOutside onClose={() => { setGsel(null); setOpenTopic(null) }} onBack={openTopic ? () => setOpenTopic(null) : undefined}
        title={openTopic && ot ? <><TrackChip code={ot.code} /> {openTopic.title}</> : <>{gradeName(gsel)} · mọi chủ đề trong gói</>}>
        {openTopic && ot ? <TopicView t={openTopic} admin={admin} onChanged={topicChanged} mod={ot.use_modules === false ? undefined : mod(openTopic.module_id)?.name} sgk={ot.schedule_mode === 'subject'} />
          : <><p className="sub" style={{ marginTop: 0 }}>{all.length} chủ đề · {all.reduce((x, t) => x + (t.periods || 0), 0)} tiết{full6(all)} · bấm vào chủ đề để xem nội dung</p>
            {ts.map(t => <div key={t.code} style={{ marginBottom: 16 }}>
              <h4 className="pnhead" style={{ margin: '4px 0 6px' }}>{chip(t.code)} {t.name}</h4>
              {mine.filter(i => i.track_code === t.code && i.grade === gsel).sort((a, b) => a.slot - b.slot).map(i => { const list = topicsOfItem(i); return <div key={i.slot} style={{ marginBottom: 8 }}>
                {t.use_modules !== false && <div className="sub" style={{ margin: '2px 0 4px' }}>Học phần {i.slot}: <b>{mod(i.module_id)?.name ?? '?'}</b> · {list.length} chủ đề</div>}
                {list.length ? <table className="table slt ttdense"><thead><tr><th className="c-no">TT</th><th>Chủ đề/ Dự án</th><th style={{ width: 70 }}>Số tiết</th>{admin && <th style={{ width: 120 }}>Nội dung</th>}<th style={{ width: 120 }}>{admin ? 'Trạng thái' : 'Học liệu'}</th></tr></thead>
                  <tbody>{list.map((x, k) => <tr key={x.id} className="clickrow" onClick={() => setOpenTopic(x)}><td>{k + 1}</td><td><b>{x.title}</b></td><td>{x.periods}</td>{admin && <td><PartsCell m={parts} topicId={x.id} /></td>}<td>{admin ? <StatusPill t={x} ver /> : <PubPill t={x} />}</td></tr>)}</tbody></table>
                  : <p className="sub">Chưa có chủ đề.</p>}</div> })}</div>)}</>}
      </Drawer> })()}
    {infoT && (() => { const ti = mine.filter(i => i.track_code === infoT.code); const gs = [...new Set(ti.map(i => i.grade))].sort((a, b) => a - b)
      const flatT = infoT.use_modules === false
      return <Drawer closeOnOutside onClose={() => setInfoT(null)} title={<>{chip(infoT.code)} {infoT.title || infoT.name}</>}>
        <p style={{ marginTop: 0 }}>{infoT.description || 'Chưa có mô tả.'}</p>
        <dl className="kv">
          <dt>Hình thức</dt><dd>{infoT.form || '—'}</dd>
          <dt>Hoạt động giáo dục</dt><dd>{infoT.edu_activity ? EDU_ACTIVITY_NAME[infoT.edu_activity] : '—'}</dd>
          <dt>Giáo viên dạy</dt><dd>{infoT.teachers || '—'}</dd>
          <dt>Đối tượng học sinh</dt><dd>{infoT.audience || '—'}</dd>
          <dt>Thời lượng</dt><dd>{infoT.duration || '—'}</dd>
        </dl>
        <h4 className="pnhead" style={{ margin: '16px 0 6px' }}>Trong {pkg.name} <small className="sub" style={{ fontWeight: 400 }}>· {gs.length ? fmtGrades(gs) : 'chưa có khối nào'} · bấm một khối để xem chủ đề</small></h4>
        {gs.length > 0 && <table className="table slt ttdense" style={{ width: '100%' }}><thead><tr><th style={{ width: 90, whiteSpace: 'nowrap' }}>Khối</th>
          {flatT ? <th>Số chủ đề</th> : <><th>Học phần 1</th><th>Học phần 2</th></>}<th style={{ width: 80 }}>Số tiết</th></tr></thead>
          <tbody>{gs.map(g => { const its = ti.filter(i => i.grade === g).sort((a, b) => a.slot - b.slot); const tl = its.flatMap(i => topicsOfItem(i))
            return <tr key={g} className={browse ? 'clickrow' : undefined} onClick={browse ? () => { setInfoT(null); setSel({ t: infoT.code, g, sl: 0 }) } : undefined}><td style={{ whiteSpace: 'nowrap' }}><b>{gradeName(g)}</b></td>
              {flatT ? <td>{tl.length} chủ đề</td> : [1, 2].map(sl => <td key={sl}>{mod(its.find(i => i.slot === sl)?.module_id ?? '')?.name ?? <span className="sub">—</span>}</td>)}
              <td>{tl.reduce((x, t) => x + (t.periods || 0), 0) || '—'}</td></tr> })}</tbody></table>}
        {infoT.notes && <><h5 style={{ margin: '14px 0 4px' }}>Ghi chú, căn cứ</h5><p style={{ margin: 0, whiteSpace: 'pre-line' }}>{infoT.notes}</p></>}
      </Drawer> })()}
    {flatPick && <Drawer onClose={() => setFlatPick(null)} title={<>{chip(flatPick.code)} {flatPick.name} · chọn khối</>}>
      <FlatGrades pkg={pkg} track={flatPick} items={items} modules={modules} topics={topics} onChanged={onChanged} onErr={setMsg} />
    </Drawer>}
    {!edit && !empty && browse && <p className="sub pkgdet-foot">{pv === 'table' ? 'Mỗi hàng là một khối, mỗi nhóm cột là một loại chương trình. Bấm một ô để xem chủ đề; bấm tên khối để xem mọi chủ đề của khối; bấm tên cấp để chỉ xem cấp đó.' : 'Mỗi cột là một khối, mỗi hàng là một loại chương trình. Bấm vào một ô để xem chủ đề.'} Chủ đề soạn ở tab "Loại chương trình".</p>}
    </section>
  </>
}

/** Danh sách chủ đề gọn trong một ô: hiện `max` chủ đề đầu, bấm để mở hết */
function TopicChips({ list, max }: { list: ProgramTopic[]; max: number }) {
  const [open, setOpen] = useState(false)
  if (!list.length) return <div><small className="sub">Chưa có chủ đề</small></div>
  const shown = open ? list : list.slice(0, max)
  return <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
    {shown.map((t, k) => <span key={t.id} className="distchip2" title={`${t.title} · ${t.periods} tiết`}>{k + 1}. {t.title}</span>)}
    {list.length > max && <button type="button" className="namelink" style={{ fontSize: 12, color: "var(--primary)" }} onClick={() => setOpen(!open)}>{open ? 'Thu gọn' : `+ ${list.length - max} chủ đề`}</button>}
  </div>
}

/** Loại chỉ có chủ đề (KDI1, KDI4): tick khối đưa vào gói; chủ đề lấy theo khung chương trình của khối đó */
function FlatGrades({ pkg, track, items, modules, topics, onChanged, onErr }: {
  pkg: ProgramPackage; track: StemTrack; items: PackageItem[]; modules: ProgramModule[]; topics: ProgramTopic[]; onChanged: () => void; onErr: (m: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const mod = modules.filter(m => m.track_code === track.code).sort((a, b) => a.sort - b.sort)[0]
  const ts = topics.filter(t => t.module_id === mod?.id && t.active !== false)
  const gs = [...new Set(ts.map(t => t.grade))].sort((a, b) => a - b)
  const has = (g: number) => items.some(i => i.package_id === pkg.id && i.track_code === track.code && i.grade === g)
  async function flip(g: number) {
    if (!mod) return
    setBusy(true)
    const q = has(g)
      ? supabase.from('program_package_items').delete().match({ package_id: pkg.id, track_code: track.code, grade: g }).select('grade')
      : supabase.from('program_package_items').upsert({ package_id: pkg.id, track_code: track.code, grade: g, slot: 1, module_id: mod.id }).select('grade')
    const { data, error } = await q
    setBusy(false)
    if (error) return onErr(frameErr(error.message + ' ' + (error.code ?? '')))
    if (!data?.length) return onErr(frameErr('row-level'))
    onErr(''); onChanged()
  }
  if (!gs.length) return <p className="sub">Khung chương trình chưa có chủ đề nào của {trackName(track.code)}. Soạn chủ đề ở tab "Loại chương trình" trước.</p>
  return <>
    <p className="sub" style={{ marginTop: 0 }}>Tick khối để đưa vào gói. Chủ đề của khối lấy theo Khung chương trình.</p>
    <table className="table slt ttdense" style={{ width: '100%' }}><thead><tr><th style={{ width: 40 }} /><th>Khối</th><th>Số chủ đề</th><th>Số tiết</th></tr></thead>
      <tbody>{gs.map(g => { const l = ts.filter(t => t.grade === g)
        return <tr key={g} className="clickrow" onClick={() => !busy && flip(g)}><td><input type="checkbox" checked={has(g)} disabled={busy} readOnly aria-label={gradeName(g)} /></td>
          <td>{gradeName(g)}</td><td>{l.length}</td><td>{l.reduce((x, t) => x + (t.periods || 0), 0)}</td></tr> })}</tbody></table>
  </>
}

function TrackGrid({ pkg, track, admin, items, modules, topics, slots, diffKeys, onChanged, onErr, startEdit, onDone }: {
  pkg: ProgramPackage; track: StemTrack; admin: boolean; items: PackageItem[]; modules: ProgramModule[]; topics: ProgramTopic[]; slots: number[]
  diffKeys: Set<string>; onChanged: () => void; onErr: (m: string) => void; startEdit?: boolean; onDone?: () => void
}) {
  const [edit, setEdit] = useState(!!startEdit)
  const [extra, setExtra] = useState(0)
  const [open, setOpen] = useState<string | null>(null)   // "khối|vị trí" đang mở danh sách chủ đề
  const itemTopics = (it: PackageItem | undefined) => slotTopics(topics, items, it)
  const periodsOf = (it: PackageItem | undefined) => {
    const m = name(it?.module_id)
    if (!m) return 0
    return m.periods ?? itemTopics(it).reduce((x, t) => x + (t.periods || 0), 0)
  }
  const cols = Array.from({ length: Math.max(slots.length, 1) + extra }, (_, i) => i + 1)
  const mine = items.filter(i => i.package_id === pkg.id && i.track_code === track.code)
  const get = (g: number, s: number) => mine.find(i => i.grade === g && i.slot === s)
  const name = (id?: string) => modules.find(m => m.id === id)
  const rows = edit ? activeGrades() : activeGrades().filter(g => mine.some(i => i.grade === g))
  async function set(g: number, s: number, moduleId: string) {
    const q = moduleId
      ? supabase.from('program_package_items').upsert({ package_id: pkg.id, track_code: track.code, grade: g, slot: s, module_id: moduleId }).select('grade')
      : supabase.from('program_package_items').delete().match({ package_id: pkg.id, track_code: track.code, grade: g, slot: s }).select('grade')
    const { data, error } = await q
    if (error) return onErr(frameErr(error.message + ' ' + (error.code ?? '')))
    if (!data?.length) return onErr(frameErr('row-level'))
    onErr(''); onChanged()
  }
  const total = (g: number) => cols.reduce((x, s) => x + periodsOf(get(g, s)), 0)
  const nTopics = mine.reduce((x, i) => x + itemTopics(i).length, 0)
  return <div className="panel pdcard" style={{ marginBottom: 12 }}>
    <div className="bar"><h4 style={{ margin: 0 }}>{chip(track.code)} {track.name} <small className="sub">· {new Set(mine.map(i => i.module_id)).size} học phần · {nTopics} chủ đề</small></h4>
      {admin && <div className="tools">
        {edit && <button type="button" onClick={() => setExtra(extra + 1)}>+ Cột học phần</button>}
        <button type="button" className={edit ? 'primary' : ''} onClick={() => { if (edit && onDone) return onDone(); setEdit(!edit); setExtra(0) }}>{edit ? 'Xong' : 'Sửa học phần'}</button></div>}</div>
    {!rows.length ? <small className="sub">Gói chưa có học phần của loại này.{admin ? ' Bấm "Sửa học phần".' : ''}</small>
      : <table className="table">
        <thead><tr><th>Khối</th>{cols.map(s => <th key={s}>Học phần {s} <small className="sub">(chủ đề)</small></th>)}<th>Tiết / năm</th></tr></thead>
        <tbody>{rows.flatMap(g => {
          const openSlot = open?.startsWith(g + '|') ? Number(open.split('|')[1]) : null
          const openMod = openSlot ? name(get(g, openSlot)?.module_id) : undefined
          const list = openSlot ? itemTopics(get(g, openSlot!)) : []
          return [<tr key={g}>
            <td>{gradeName(g)}</td>
            {cols.map(s => {
              const it = get(g, s), m = name(it?.module_id), n = itemTopics(it).length, k = g + '|' + s
              return <td key={s} style={diffKeys.has(keyOf(track.code, g, s)) ? DIFF : undefined}>
                {edit ? <select value={it?.module_id ?? ''} onChange={e => set(g, s, e.target.value)} aria-label={`${gradeName(g)} – Học phần ${s}`}>
                  <option value="">—</option>{modules.filter(x => x.active || x.id === it?.module_id).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
                  : m ? <>{m.name}{' '}
                    <button type="button" className="ghostbtn" aria-expanded={open === k} title="Xem các chủ đề trong học phần"
                      onClick={() => setOpen(open === k ? null : k)}>{open === k ? '▾' : '▸'} {n ? `${n} chủ đề` : 'chưa có chủ đề'}</button></>
                  : <small className="sub">—</small>}
              </td>
            })}
            <td>{total(g) || <small className="sub">—</small>}</td>
          </tr>,
          openSlot && openMod ? <tr key={g + '-topics'}><td />
            <td colSpan={cols.length + 1}>
              <div className="sub" style={{ marginBottom: 4 }}><b>{openMod.name}</b> · {gradeName(g)} · {list.length} chủ đề</div>
              {list.length ? <ol style={{ margin: 0, paddingLeft: 20 }}>{list.map(t => <li key={t.id}>{t.title} <small className="sub">· {t.periods} tiết{t.main_subject ? ' · ' + t.main_subject : ''}</small></li>)}</ol>
                : <small className="sub">Học phần chưa có chủ đề ở khối này. Thêm chủ đề ở tab "Loại chương trình".</small>}
            </td></tr> : null]
        })}</tbody>
      </table>}
  </div>
}

// So sánh các gói (tư vấn cho từng trường): lọc theo cấp / khối, xem theo học phần hoặc theo khối.
const LEVELS = GRADE_LEVELS
function Seg<T extends string | number | null>({ label, items, on, onPick }: { label: string; items: [T, string][]; on: (v: T) => boolean; onPick: (v: T) => void }) {
  return <div className="lvgrp">{label && <span className="lvlab">{label}</span>}
    <div className="seg" role="group" aria-label={label}>{items.map(([v, t]) =>
      <button key={String(v)} type="button" className={on(v) ? 'on' : ''} aria-pressed={on(v)} onClick={() => onPick(v)}>{t}</button>)}</div></div>
}
function LevelFilter({ tree, extra }: { tree: React.ReactNode; extra?: React.ReactNode }) {
  // Cả thanh lọc nằm bên phải: Cấp › Khối đứng đầu nhóm
  return <div className="lvfilter"><div className="lvextra">{tree}{extra}</div></div>
}

// So sánh dưới thẻ gói: cả khung vừa một màn hình dưới hàng tab và đứng yên; chỉ bảng cuộn bên trong (tiêu đề cột đứng yên), cuộn bảng không kéo trang
function PkgCmpBox({ className, children, scroll = true }: { className?: string; children: React.ReactNode; scroll?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const fit = () => {
      const box = ref.current; if (!box) return
      const head = box.closest('main')?.querySelector(':scope > .pframe > .pfhead') as HTMLElement | null
      // Thanh lọc đứng yên khi cuộn: thanh lọc của So sánh, hoặc hàng tiêu đề + bộ lọc của chi tiết gói
      const filt = box.closest('.pkgdet')?.querySelector('.lvfilter, .pkgdet-h') as HTMLElement | null
      const top = head ? head.getBoundingClientRect().height : 0
      if (filt) { filt.classList.add('pkgcmpfilt'); filt.style.top = top + 'px' }
      // Cả khung (viền, thanh lọc, bảng) vừa đúng phần màn hình dưới hàng tab: cuộn hết trang là khung nằm trọn, không bị che
      const sec = box.closest('.pkgdet') as HTMLElement | null
      const above = sec ? box.getBoundingClientRect().top - sec.getBoundingClientRect().top : (filt ? filt.getBoundingClientRect().height + 8 : 0)
      // Chừa phần nằm dưới bảng (lề khung, lề trang)
      const below = Math.max(0, document.documentElement.scrollHeight - (box.getBoundingClientRect().bottom + window.scrollY))
      box.style.maxHeight = Math.max(240, window.innerHeight - top - above - below) + 'px'
    }
    fit(); window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  })
  // Mở so sánh: cuộn trang để cả khung nằm ngay dưới hàng tab
  useEffect(() => {
    if (!scroll) return
    const box = ref.current; const sec = box?.closest('.pkgdet') as HTMLElement | null; if (!box || !sec) return
    const head = box.closest('main')?.querySelector(':scope > .pframe > .pfhead') as HTMLElement | null
    const top = head ? head.getBoundingClientRect().height : 0
    window.scrollTo({ top: sec.getBoundingClientRect().top + window.scrollY - top - 8, behavior: 'smooth' })
  }, [])
  return <div ref={ref} className={'pkgcmpbox ' + (className ?? '')}>{children}</div>
}

function CompareView({ tracks, packages: allPkgs, items, topics, skips, modName, grades, name, filter, by, inline }: {
  tracks: StemTrack[]; packages: ProgramPackage[]; items: PackageItem[]; topics: ProgramTopic[]; skips: PackageSkip[]; modName: (id: string) => string
  grades: number[]; levels: (typeof LEVELS)[number][]; name: string; filter: (extra: React.ReactNode) => React.ReactNode; by: 'grade' | 'mod'
  /** Nằm dưới các thẻ gói: bảng cao theo nội dung, tối đa một màn hình (tiêu đề cột đứng yên), thay cho khung vừa màn hình */
  inline?: boolean
}) {
  const Box = inline ? PkgCmpBox : FitScreen
  const rsMod = useColResize('pkgcmp-mod', true), rsK2 = useColResize('pkgcmp-grade', true)   // kéo mép tiêu đề đổi độ rộng cột
  // Chọn gói để so sánh: không chọn gói nào = so sánh tất cả. Màu mỗi gói giữ nguyên theo thứ tự gốc.
  const [pick, setPick] = useState<string[]>([])
  const packages = pick.length ? allPkgs.filter(p => pick.includes(p.id)) : allPkgs
  const ck = (k: number) => allPkgs.indexOf(packages[k])
  const [only, setOnly] = useState(false)   // mặc định hiện tất cả, tick để chỉ xem điểm khác nhau
  const its = items.filter(i => grades.includes(i.grade) && packages.some(p => p.id === i.package_id))
  const has = (p: string, m: string) => its.some(i => i.package_id === p && i.module_id === m)
  // Theo học phần: gói nào có học phần (trong các khối đang lọc) ghi "Có"
  const sections = tracks.map(t => {
    const mods = [...new Set(its.filter(i => i.track_code === t.code).map(i => i.module_id))]
      .sort((a, b) => {
        for (const p of packages) { const x = has(p.id, a), y = has(p.id, b); if (x !== y) return x ? -1 : 1 }
        return modName(a).localeCompare(modName(b), 'vi')
      })
    const rows = mods.map(m => ({ m, d: !packages.every(p => has(p.id, m) === has(packages[0].id, m)) }))
    return { t, rows: only ? rows.filter(r => r.d) : rows }
  }).filter(x => x.rows.length)
  // Theo khối (giống So sánh trường): nhóm theo loại CT, trong mỗi loại là các khối, mỗi phần (chủ đề / HP1, HP2…) một hàng; mỗi gói một cột.
  // Hàng cả các gói giống nhau: chữ xám; ô khác gói đầu: tô vàng.
  const modAt = (p: string, t: string, g: number, s: number) => its.find(i => i.package_id === p && i.track_code === t && i.grade === g && i.slot === s)?.module_id ?? ''
  const nTopics = (p: string, t: string, g: number) => { const ms = new Set(its.filter(i => i.package_id === p && i.track_code === t && i.grade === g).map(i => i.module_id))
    if (!ms.size) return -1
    return topics.filter(x => ms.has(x.module_id) && x.grade === g && x.active !== false && !skips.some(s => s.package_id === p && s.topic_id === x.id)).length }
  const groups = tracks.map(t => {
    const mine = its.filter(i => i.track_code === t.code)
    const val = (p: string, g: number, s: number) => s ? modAt(p, t.code, g, s) : String(nTopics(p, t.code, g))
    const gs = grades.filter(g => mine.some(i => i.grade === g)).map(g => {
      const slots = t.use_modules === false ? [0] : [...new Set(mine.filter(i => i.grade === g).map(i => i.slot))].sort((x, y) => x - y)
      const rows = slots.map(s => { const vs = packages.map(p => val(p.id, g, s)); return { s, vs, same: vs.every(v => v === vs[0]) } })
        .filter(r => !only || !r.same)
      return { g, rows }
    }).filter(x => x.rows.length)
    return { t, gs, n: gs.reduce((x, y) => x + y.rows.length, 0) }
  }).filter(x => x.n)
  const cellTxt = (v: string, s: number) => s ? (v ? modName(v) : <span className="sub">—</span>) : v === '-1' ? <span className="sub">—</span> : `${v} chủ đề`
  // In: chỉ in bảng so sánh (trang có quy tắc in riêng cho giấy chứng nhận ẩn mọi thứ khác)
  const printCmp = () => { document.body.classList.add('cmpprinting'); window.print(); setTimeout(() => document.body.classList.remove('cmpprinting'), 500) }
  return <>
    {filter(<>
      {/* Ô tick đứng đầu thanh lọc; ô chọn Gói gọn như Cấp / Khối, đứng ngay sau */}
      <label className="field inline" style={{ order: -1 }}><input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} /> Chỉ hiện điểm khác nhau</label>
      <span className="lvgrp"><span className="lvlab">Gói</span><ColFilter pin label={pick.length ? packages.map(p => p.name).join(', ') : 'Tất cả'}
        value={allPkgs.filter(p => pick.includes(p.id)).map(p => p.name)}
        options={allPkgs.map(p => [p.name, new Set(items.filter(i => i.package_id === p.id).map(i => i.grade)).size] as [string, number])}
        onChange={v => setPick(allPkgs.filter(p => v.includes(p.name)).map(p => p.id))} /></span>
      <button type="button" onClick={printCmp}>In / Xuất PDF</button>
    </>)}
    <div className="cmpprint">
    <h3 className="printonly">So sánh các gói STEM · {name} · theo {by === 'mod' ? 'học phần' : 'khối'}</h3>
    <Box className="fsbox">
      {by === 'mod' ? <table className="table cmptbl cmplined cmpmodt" {...rsMod.tableProps}>
        <thead><tr><th>Học phần · {name}</th>{packages.map((p, k) => <th key={p.id} className="pkgth" style={pkgTh(pkgColor(p, ck(k)))}>{p.name}</th>)}</tr></thead>
        {sections.map(({ t, rows }) => <tbody key={t.code}>
          <tr className="cmpgrp"><td colSpan={packages.length + 1}>{chip(t.code)} {t.name}</td></tr>
          {rows.map(({ m }) => <tr key={m}><td>{t.use_modules === false ? 'Chủ đề theo khối' : modName(m)}</td>
            {packages.map((p, k) => <td key={p.id} style={pkgTd(pkgColor(p, ck(k)))}>{has(p.id, m) ? <ApplyTag on label="" /> : <span className="sub">—</span>}</td>)}</tr>)}
        </tbody>)}
      </table>
      : !groups.length ? <p className="sub">{only ? 'Các gói đang chọn giống nhau ở các khối này.' : 'Chưa có học phần nào ở các khối này.'}</p>
      : <table className="table cmptbl cmpk2" {...rsK2.tableProps}>
        <thead><tr><th>Loại CT</th><th>Khối</th><th>Phần</th>{packages.map((p, k) => <th key={p.id} className="pkgth" style={pkgTh(pkgColor(p, ck(k)))} title={p.description || undefined}>{p.name}</th>)}</tr></thead>
        {groups.map(({ t, gs, n }) => <tbody key={t.code}>{gs.flatMap(({ g, rows }, gi) => rows.map((r, ri) => <tr key={g + '-' + r.s} className={(r.same ? 'same' : '') + (ri === 0 && gi > 0 ? ' k2g' : '')}>
          {gi === 0 && ri === 0 && <td rowSpan={n} className="k2t">{chip(t.code)}<b>{t.name}</b></td>}
          {ri === 0 && <td rowSpan={rows.length} className="k2k">{gradeName(g)}</td>}
          <td className="k2p">{r.s ? 'HP' + r.s : 'Chủ đề/ Dự án'}</td>
          {r.vs.map((v, k) => <td key={k} className={'k2v' + (!r.same && v !== r.vs[0] ? ' k2d' : '')}>{cellTxt(v, r.s)}</td>)}
        </tr>))}</tbody>)}
      </table>}
    </Box>
    {by === 'grade' && groups.length > 0 && <p className="sub framefoot cmplegend"><span className="cmpnote"><span className="k2sw" /> Khác {packages[0]?.name}. Chữ xám: các gói giống nhau.</span></p>}
    </div>
  </>
}

type Draft = Record<string, string>   // `${track}|${khối}|${HP}` → học phần ('' = khối đã tick, chưa chọn học phần)
const dk = (t: string, g: number, sl: number) => `${t}|${g}|${sl}`
function PackageForm({ p, tracks, items, skips, slots, modules, topics, onCancel, onSaved, slot, defColor, auto }: {
  slot?: HTMLElement | null; defColor: string; auto: (p: ProgramPackage, color: string) => React.ReactNode; p: ProgramPackage & { copyFrom?: string; tab?: string }; tracks: StemTrack[]; items: PackageItem[]; skips: PackageSkip[]; slots: PackageTopicSlot[]; modules: ProgramModule[]; topics: ProgramTopic[]
  onCancel: () => void; onSaved: (id?: string) => void
}) {
  const [f, setF] = useState({ ...p, card_tagline: p.card_tagline ?? '', card_highlights: p.card_highlights?.length ? [...p.card_highlights] : [], card_footer: p.card_footer ?? '' })
  const [busy, setBusy] = useState(false)
  const [drag, setDrag] = useState<number | null>(null)   // dòng nổi bật đang kéo để đổi thứ tự
  const [showTg, setShowTg] = useState(!!p.card_tagline?.trim())   // ô câu giới thiệu: hiện khi đã có hoặc bấm + Thêm nội dung
  const color = f.color || defColor
  const hl = f.card_highlights
  const setHl = (v: string[]) => setF({ ...f, card_highlights: v })
  const [err, setErr] = useState('')
  // Nội dung gói: lấy từ gói đang sửa, hoặc gói gốc khi sao chép
  const srcId = p.id || p.copyFrom || ''
  // 222: gói đào tạo đi kèm (trường có gói STEM này thì tự có). null = chưa tải được, không ghi đè khi Lưu
  const [trOpts, setTrOpts] = useState<[string, string][]>([])
  const [tr0, setTr0] = useState<string[] | null>(null)
  const [trSel, setTrSel] = useState<string[]>([])
  useEffect(() => {
    Promise.all([supabase.from('training_programs').select('family_id, title, status').eq('is_package', true).eq('is_library', false).order('title'),
      srcId ? supabase.from('package_training').select('family_id').eq('package_id', srcId) : Promise.resolve({ data: [], error: null })]).then(([t, m]) => {
      if (t.error || m.error) return
      const on = ((m.data ?? []) as { family_id: string }[]).map(x => x.family_id)
      const live = new Map<string, string>(); ((t.data ?? []) as { family_id: string; title: string; status: string }[]).forEach(x => { if (x.status === 'published' || on.includes(x.family_id)) live.set(x.family_id, x.title) })
      setTrOpts([...live]); setTrSel(on); setTr0(p.id ? on : [])
    })
  }, [srcId, p.id])
  const start = (): Draft => Object.fromEntries(items.filter(i => i.package_id === srcId).map(i => [dk(i.track_code, i.grade, i.slot), i.module_id]))
  const [draft, setDraft] = useState<Draft>(start)
  // Chủ đề bỏ khỏi gói (loại CT chỉ có chủ đề), mặc định chọn hết
  const [skip, setSkip] = useState<Set<string>>(() => new Set(skips.filter(s => s.package_id === srcId).map(s => s.topic_id)))
  // Ô chọn chủ đề: sl = vị trí học phần (HP1, HP2…), không có = cả khối (loại chỉ có chủ đề)
  const [pick, setPick] = useState<{ t: StemTrack; g: number; sl?: number } | null>(null)
  // 235: chủ đề dùng chung (học phần ở cả HP1 và HP2) KDI đưa vào HP nào; mặc định không có trong gói
  const [place, setPlace] = useState<SlotPlace>(() => new Map(slots.filter(x => x.package_id === srcId).map(x => [placeKey(x.track_code, x.grade, x.topic_id), x.slot])))
  const putPlace = (t: string, g: number, id: string, sl: number | null) => {
    const m = new Map(place); if (sl == null) m.delete(placeKey(t, g, id)); else m.set(placeKey(t, g, id), sl); setPlace(m)
    if (sl != null && skip.has(id)) { const s = new Set(skip); s.delete(id); setSkip(s) }
  }
  // Loại chương trình tick ở hàng Loại chương trình (chốt 17/12): chỉ loại được tick mới có cột trong bảng. Gói mới tick hết
  const [showT, setShowT] = useState<Set<string>>(() => { const s = new Set(tracks.filter(t => Object.keys(draft).some(k => k.startsWith(t.code + '|'))).map(t => t.code)); return s.size ? s : new Set(tracks.map(t => t.code)) })
  const vt = tracks.filter(t => showT.has(t.code))
  const flat = (t?: StemTrack) => t?.use_modules === false
  const modsOf = (t: StemTrack) => modules.filter(m => m.track_code === t.code && m.active !== false).sort((a, b) => a.sort - b.sort)
  const flatMod = (t: StemTrack) => modules.filter(m => m.track_code === t.code).sort((a, b) => a.sort - b.sort)[0]
  const keysOf = (t: string, g?: number) => Object.keys(draft).filter(k => k.startsWith(t + '|') && (g == null || k.split('|')[1] === String(g)))
  const gradesOf = (t: string) => [...new Set(keysOf(t).map(k => Number(k.split('|')[1])))].sort((a, b) => a - b)
  const nSl = (t: StemTrack) => Math.max(2, ...keysOf(t.code).map(k => Number(k.split('|')[2])))
  const fake = (t: string, g: number, sl: number): PackageItem => ({ package_id: '_', track_code: t, grade: g, slot: sl, module_id: draft[dk(t, g, sl)], note: null } as unknown as PackageItem)
  const fakeAll = Object.keys(draft).filter(k => draft[k]).map(k => { const [t, g, sl] = k.split('|'); return fake(t, Number(g), Number(sl)) })
  const tps = (t: string, g: number, sl: number) => draft[dk(t, g, sl)] ? slotTopics(topics, fakeAll, fake(t, g, sl), place) : []
  const shr = (t: string, g: number, sl: number) => draft[dk(t, g, sl)] ? sharedTopics(topics, fakeAll, fake(t, g, sl)) : []
  const flatTopics = (t: StemTrack, g: number) => topics.filter(x => x.module_id === flatMod(t)?.id && x.grade === g && x.active !== false).sort((a, b) => a.seq - b.seq)
  // Chủ đề chọn được ở một khối: loại chỉ có chủ đề lấy theo khối; loại có học phần lấy theo các học phần đã chọn
  const pickTopics = (t: StemTrack, g: number) => flat(t) ? flatTopics(t, g) : [...new Map(Array.from({ length: nSl(t) }, (_, i) => tps(t.code, g, i + 1)).flat().map(x => [x.id, x])).values()]
  // Nhóm trong ô chọn chủ đề: theo vị trí học phần (HP1, HP2…); chỉ một nhóm thì không ghi tiêu đề
  const pickGroups = (t: StemTrack, g: number): { key: string; label: string; list: ProgramTopic[] }[] => {
    if (flat(t)) return [{ key: 'all', label: '', list: flatTopics(t, g) }]
    const sl = Array.from({ length: nSl(t) }, (_, i) => ({ i: i + 1, list: tps(t.code, g, i + 1) })).filter(x => x.list.length)
    const cnt = new Map<string, number>(); sl.forEach(x => x.list.forEach(y => cnt.set(y.id, (cnt.get(y.id) ?? 0) + 1)))
    const modName = (i: number) => modules.find(m => m.id === draft[dk(t.code, g, i)])?.name ?? ''
    const out = sl.map(x => ({ key: 'hp' + x.i, label: `Học phần ${x.i} (HP${x.i}) · ${modName(x.i)}`, list: x.list.filter(y => cnt.get(y.id) === 1) }))
    const shared = [...new Map(sl.flatMap(x => x.list).filter(y => (cnt.get(y.id) ?? 0) > 1).map(y => [y.id, y])).values()].sort((a, b) => a.seq - b.seq)
    if (shared.length) out.push({ key: 'chung', label: 'Dùng chung (cả HP1 và HP2)', list: shared })
    const groups = out.filter(x => x.list.length)
    return groups.length > 1 ? groups : [{ key: 'all', label: '', list: groups[0]?.list ?? [] }]
  }
  const flatOn = (t: StemTrack, g: number) => pickTopics(t, g).filter(x => !skip.has(x.id))
  const flipTopic = (id: string) => { const s = new Set(skip); if (s.has(id)) s.delete(id); else s.add(id); setSkip(s) }
  const setAll = (list: ProgramTopic[], on: boolean) => { const s = new Set(skip); list.forEach(x => on ? s.delete(x.id) : s.add(x.id)); setSkip(s) }
  function flipGrade(t: StemTrack, g: number) {
    const d = { ...draft }
    if (keysOf(t.code, g).length) keysOf(t.code, g).forEach(k => delete d[k])
    else d[dk(t.code, g, 1)] = flat(t) ? flatMod(t)?.id ?? '' : ''
    setDraft(d)
  }
  // Khối áp dụng chung cho mọi loại CT: tick một khối = đưa khối đó vào mọi loại có nội dung của khối (loại có học phần lấy sẵn học phần đầu tiên có chủ đề khối đó)
  const modFor = (t: StemTrack, g: number) => flat(t) ? (flatTopics(t, g).length ? flatMod(t)?.id ?? null : null)
    : modsOf(t).find(m => topics.some(x => x.module_id === m.id && x.grade === g && x.active !== false))?.id ?? null
  const canG = (t: StemTrack, g: number) => modFor(t, g) != null
  const sharedOn = (g: number) => tracks.some(t => keysOf(t.code, g).length > 0)
  const sharedNone = (g: number) => !vt.some(t => canG(t, g))
  function addGrades(d: Draft, gs: number[], only?: StemTrack) {
    for (const g of gs) for (const t of only ? [only] : vt) if (!Object.keys(d).some(k => k.startsWith(`${t.code}|${g}|`))) { const id = modFor(t, g); if (id != null) d[dk(t.code, g, 1)] = id }
    return d
  }
  function flipShared(g: number) {
    const d = { ...draft }
    if (sharedOn(g)) tracks.forEach(t => keysOf(t.code, g).forEach(k => delete d[k])); else addGrades(d, [g])
    setDraft(d)
  }
  const pickAll = () => setDraft(addGrades({ ...draft }, activeGrades().filter(g => !sharedNone(g))))
  const clearAll = () => setDraft({})
  // Bỏ tick một loại đã có khối: hỏi rồi xoá các khối của loại đó khỏi gói; tick lại: đưa các khối đang chọn vào loại đó
  function flipTrack(t: StemTrack) {
    const s = new Set(showT), d = { ...draft }
    if (s.has(t.code)) {
      if (keysOf(t.code).length && !confirm(`Bỏ ${t.name} khỏi gói? Các khối, học phần đã chọn của loại này sẽ bị bỏ.`)) return
      keysOf(t.code).forEach(k => delete d[k]); s.delete(t.code)
    } else { s.add(t.code); addGrades(d, activeGrades().filter(sharedOn), t) }
    setShowT(s); setDraft(d)
  }
  function allTracks() {
    const d = { ...draft }
    tracks.filter(t => !showT.has(t.code)).forEach(t => addGrades(d, activeGrades().filter(sharedOn), t))
    setShowT(new Set(tracks.map(t => t.code))); setDraft(d)
  }
  const dropGrade = (t: StemTrack, g: number) => { if (confirm(`Bỏ ${gradeName(g)} khỏi ${t.name}?`)) flipGrade(t, g) }
  const setMod = (t: string, g: number, sl: number, id: string) => {
    const d = { ...draft }
    if (id || sl === 1) d[dk(t, g, sl)] = id; else delete d[dk(t, g, sl)]
    setDraft(d)
  }
  async function save() {
    if (!f.name.trim()) return setErr('Nhập tên gói.')
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/.test(f.code.trim())) return setErr('Mã gói gồm chữ, số, "-" hoặc "_" (tối đa 20 ký tự), VD: 5T.')
    const missT = tracks.filter(t => gradesOf(t.code).some(g => !keysOf(t.code, g).some(k => draft[k])))
    if (missT.length) {
      return setErr(`Chưa chọn học phần: ${missT.flatMap(t => gradesOf(t.code).filter(g => !keysOf(t.code, g).some(k => draft[k])).map(g => `${trackName(t.code)} ${gradeName(g)}`)).join(', ')}. Chọn học phần hoặc bỏ tick khối.`)
    }
    const noTopic = tracks.flatMap(t => gradesOf(t.code).filter(g => pickTopics(t, g).length && !flatOn(t, g).length).map(g => ({ t, g })))
    if (noTopic.length) {
      return setErr(`Chưa chọn chủ đề nào: ${noTopic.map(x => `${trackName(x.t.code)} ${gradeName(x.g)}`).join(', ')}. Chọn ít nhất một chủ đề hoặc bỏ tick khối.`)
    }
    setBusy(true); setErr('')
    const row = { code: f.code.trim(), name: f.name, description: f.description, sort: Number(f.sort) || 0, active: f.active, draft: !!f.draft,
      color: f.color || null, bg_url: f.bg_url || null, card_tagline: f.card_tagline.trim(), card_highlights: hl.map(x => x.trim()).filter(Boolean), card_footer: f.card_footer.trim() }
    const { data, error } = f.id ? await supabase.from('program_packages').update(row).eq('id', f.id).select('id')
      : await supabase.from('program_packages').insert(row).select('id')
    if (error && /draft/.test(error.message)) { setBusy(false); return setErr('Hãy chạy migration 202 trên Supabase để dùng trạng thái Đang tạo.') }
    if (error && /bg_url/.test(error.message)) { setBusy(false); return setErr('Hãy chạy migration 205 trên Supabase để lưu hình nền của gói.') }
    if (error && /card_|'color'/.test(error.message)) { setBusy(false); return setErr('Hãy chạy migration 169 trên Supabase để lưu thẻ giới thiệu và màu gói.') }
    if (error || !data?.length) { setBusy(false); return setErr(frameErr(error ? error.message + ' ' + (error.code ?? '') : 'row-level')) }
    const id = data[0].id as string
    // Lưu nội dung trong một lần (197): tự ghi Nhật ký thay đổi. Chủ đề bỏ: chỉ giữ chủ đề của khối còn tick; chủ đề đang ngừng giữ như cũ
    const its = Object.entries(draft).filter(([, m]) => m).map(([k, m]) => { const [t, g, sl] = k.split('|'); return { track_code: t, grade: Number(g), slot: Number(sl), module_id: m } })
    const sks = [...skip].filter(x => { const t = topics.find(y => y.id === x); return !!t && its.some(i => i.module_id === t.module_id && i.grade === t.grade) })
    // Vị trí chủ đề dùng chung: chỉ giữ chủ đề còn là dùng chung ở đúng vị trí đó
    const sls = [...place].map(([k, sl]) => { const [t, g, tid] = k.split('|'); return { track_code: t, grade: Number(g), topic_id: tid, slot: sl } })
      .filter(x => shr(x.track_code, x.grade, x.slot).some(y => y.id === x.topic_id))
    const r = await supabase.rpc('package_content_save', { p_package: id, p_items: its, p_skips: sks, p_slots: sls })
    if (r.error) { setBusy(false); return setErr(pkgSaveErr(r.error.message, r.error.code)) }
    if (tr0) {
      const add = trSel.filter(x => !tr0.includes(x)), del = tr0.filter(x => !trSel.includes(x))
      const a = add.length ? await supabase.from('package_training').insert(add.map(family_id => ({ package_id: id, family_id }))) : { error: null }
      const b = del.length && !a.error ? await supabase.from('package_training').delete().eq('package_id', id).in('family_id', del) : { error: null }
      const e = a.error ?? b.error
      if (e) { setBusy(false); return setErr('Đã lưu gói, chưa lưu được gói đào tạo đi kèm: ' + e.message) }
    }
    setBusy(false)
    onSaved(id)
  }
  const moveHl = (from: number, to: number) => { if (from === to) return; const v = [...hl]; const [x] = v.splice(from, 1); v.splice(to, 0, x); setHl(v) }
  return <>
    {err && <p className="warnline" role="alert">{err}</p>}
    {/* Chốt 17/12: hàng trên = Thông tin gói (3 cột) + Thẻ giới thiệu (ô soạn bên trái, xem trước bên phải); Nội dung gói trải cả chiều ngang.
        Trạng thái gói là nhãn trên đầu trang, đổi bằng Đưa vào dùng / Ngừng dùng ở trang gói, không chọn trong form */}
    <div className="pkftop2">
    <section className="panel pkfpanel">
      <h4 className="pkfh">Thông tin gói</h4>
      <div className="formgrid g3">
        <label className="field s2"><span>Tên gói *</span><input value={f.name} maxLength={120} placeholder="VD: STEM Tiêu chuẩn" onChange={e => setF({ ...f, name: e.target.value })} /></label>
        <label className="field"><span>Mã gói *</span><input value={f.code} maxLength={20} placeholder="VD: 5T" onChange={e => setF({ ...f, code: e.target.value })} /></label>
        <label className="field"><span>Thứ tự</span><input type="number" min={0} value={f.sort} onChange={e => setF({ ...f, sort: Number(e.target.value) })} /></label>
        <div className="field s2"><span>Gói đào tạo đi kèm</span><MultiSelect value={trSel} onChange={setTrSel} options={trOpts} disabled={!tr0} ariaLabel="Gói đào tạo đi kèm" placeholder="Không kèm" empty="Chưa có gói đào tạo đang dùng." /></div>
        <label className="field wide"><span>Mô tả (gói khác các gói khác ở đâu)</span><textarea rows={2} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></label>
      </div>
    </section>
    <aside className="panel pkfpanel pkfside2">
      <h4 className="pkfh">Thẻ giới thiệu</h4>
      <div className="pkfcardgrid"><div className="pkfcard">
        {/* Hình nền (chốt 10/12): chọn màu hoặc tải ảnh lên; thẻ xem trước bên phải đổi theo */}
        <div className="pkfpvl">Hình nền</div>
        <BgPicker color={f.color} defColor={defColor} url={f.bg_url} onColor={c => setF({ ...f, color: c })} onUrl={u => setF({ ...f, bg_url: u })} swatches={SWATCH} />
        <div className="pkfsep">
          {showTg ? <div className="field"><span>Câu giới thiệu ngắn</span><div className="pkfhl"><input value={f.card_tagline} maxLength={300} placeholder="VD: Đa dạng học phần trải nghiệm" autoFocus={!p.card_tagline}
            onChange={e => setF({ ...f, card_tagline: e.target.value })} />
            <button type="button" className="linkbtn" aria-label="Xoá câu giới thiệu" onClick={() => { setF({ ...f, card_tagline: '' }); setShowTg(false) }}>×</button></div></div>
          : <button type="button" className="linkbtn" style={{ alignSelf: 'flex-start' }} onClick={() => setShowTg(true)}>+ Câu giới thiệu ngắn</button>}
          <div className="field" style={{ marginTop: 10 }}>{hl.length > 0 && <span>Các dòng nổi bật <InfoTip bare label="">Mỗi dòng một ý, kéo ⠿ để đổi thứ tự, tối đa 8 dòng.</InfoTip></span>}
            {hl.map((h, k) => <div key={k} className={'pkfhl' + (drag === k ? ' drag' : '')} onDragOver={e => { if (drag !== null) { e.preventDefault(); if (drag !== k) { moveHl(drag, k); setDrag(k) } } }}>
              <span className="pkfgrip" draggable onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; setDrag(k) }} onDragEnd={() => setDrag(null)} title="Kéo để đổi thứ tự" aria-hidden="true">⠿</span>
              <input value={h} maxLength={160} aria-label={`Dòng nổi bật ${k + 1}`} onChange={e => setHl(hl.map((x, i) => i === k ? e.target.value : x))} />
              <button type="button" className="linkbtn" aria-label={`Xoá dòng ${k + 1}`} onClick={() => setHl(hl.filter((_, i) => i !== k))}>×</button></div>)}
            {hl.length < 8 && <div className="pkfadd">
              <button type="button" className="linkbtn" onClick={() => setHl([...hl, ''])}>+ Thêm dòng nổi bật</button>
            </div>}
          </div>
          <label className="field" style={{ marginTop: 10 }}><span>Dòng cuối thẻ <small className="sub" style={{ fontWeight: 400 }}>(để trống thì ẩn)</small></span>
            <input value={f.card_footer} maxLength={200} placeholder="VD: Từ 180.000đ/HS/năm" onChange={e => setF({ ...f, card_footer: e.target.value })} /></label>
        </div>
      </div>
      <div><div className="pkfpvl">Xem trước thẻ</div><PkgCard p={f} color={color} auto={auto(f, color)} /></div></div>
    </aside>
    </div>
    <section className="panel pkfpanel">
      <h4 className="pkfh">Nội dung gói <InfoTip bare left label="">Chủ đề, học phần soạn ở tab Khung chương trình.{f.copyFrom ? ' Nội dung đã lấy sẵn từ gói gốc.' : ''} Chọn khối một lần cho mọi loại chương trình được tick; loại nào chưa có chủ đề của khối thì để trống. Rê chuột vào ô rồi bấm × để bỏ một khối khỏi riêng một loại.</InfoTip></h4>
      {/* Khối áp dụng (chốt 17/12): Chọn tất cả + K1…K12, không chia cấp; khối chưa có chủ đề ở loại nào thì ẩn */}
      {(() => { const gs = activeGrades().filter(g => sharedOn(g) || !sharedNone(g)), full = gs.length > 0 && gs.every(sharedOn)
        return <div className="pkfgrades pkfshared"><b>Khối áp dụng</b>
          <button type="button" className="pkfall" onClick={full ? clearAll : pickAll}>{full ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}</button>
          {gs.map(g => { const on = sharedOn(g)
            return <label key={g} className={'pkfchk' + (on ? ' on' : '')}><input type="checkbox" checked={on} onChange={() => flipShared(g)} /> {gradeShort(g)}</label> })}
        </div> })()}
      <div className="pkfgrades pkfshared"><b>Loại chương trình</b>
        <button type="button" className="pkfall" onClick={allTracks} disabled={vt.length === tracks.length}>Chọn tất cả</button>
        {tracks.map(t => { const on = showT.has(t.code)
          return <label key={t.code} className={'pkfchk' + (on ? ' on' : '')} title={t.name}><input type="checkbox" checked={on} onChange={() => flipTrack(t)} /> {chip(t.code)} {t.name}</label> })}
      </div>
      {/* Bảng khối × loại chương trình (chốt 17/12): mỗi hàng một khối, loại có học phần chia cột HP1, HP2; ô HP = chọn học phần + nút "x/y CĐ ›" mở chủ đề của đúng học phần đó */}
      {(() => { const gs = activeGrades().filter(sharedOn)
        if (!vt.length) return <p className="sub pkfempty">Tick ít nhất một loại chương trình.</p>
        if (!gs.length) return <p className="sub pkfempty">Chọn khối ở hàng Khối áp dụng.</p>
        const span = (t: StemTrack) => flat(t) ? 1 : nSl(t)
        const minW = 100 + vt.reduce((x, t) => x + (flat(t) ? 180 : nSl(t) * 180), 0)
        const per = (l: ProgramTopic[]) => l.reduce((x, t) => x + (t.periods || 0), 0)
        const isCur = (t: StemTrack, g: number, sl?: number) => pick?.t.code === t.code && pick.g === g && pick.sl === sl
        return <div className="pkftwrap"><table className="pkft" style={{ minWidth: minW }}>
          <colgroup><col style={{ width: 46 }} />{vt.flatMap(t => Array.from({ length: span(t) }, (_, i) => <col key={t.code + i} style={flat(t) ? { width: 180 } : undefined} />))}<col style={{ width: 58 }} /></colgroup>
          <thead><tr><th rowSpan={2} className="pkftg">Khối</th>
            {vt.map(t => <th key={t.code} colSpan={span(t)} className="pkftt" style={{ borderTopColor: PROGRAM_COLOR[t.code] }} title={t.name}>{chip(t.code)} {t.name}</th>)}
            <th rowSpan={2} className="pkftsum" title="Tổng số chủ đề của khối">Tổng CĐ</th></tr>
            <tr>{vt.flatMap(t => flat(t) ? [<th key={t.code}>Chủ đề</th>] : Array.from({ length: nSl(t) }, (_, i) => <th key={t.code + i}>HP{i + 1}</th>))}</tr></thead>
          <tbody>{gs.map(g => <tr key={g}>
            <td className="pkftg" title={gradeName(g)}>{gradeShort(g)}</td>
            {vt.map(t => {
              if (!keysOf(t.code, g).length) return <td key={t.code} colSpan={span(t)} className="pkftadd">
                {canG(t, g) ? <button type="button" className="linkbtn" onClick={() => setDraft(addGrades({ ...draft }, [g], t))}>+ Thêm {gradeName(g)}</button> : <span className="sub" title={`${t.name} chưa có chủ đề ${gradeName(g)}`}>—</span>}</td>
              const rm = <button type="button" className="pkfrm" title={`Bỏ ${gradeName(g)} khỏi ${t.name}`} aria-label={`Bỏ ${gradeName(g)} khỏi ${t.name}`} onClick={() => dropGrade(t, g)}>×</button>
              if (flat(t)) { const all = flatTopics(t, g), on = flatOn(t, g)
                return <td key={t.code} className="pkfcell">{rm}<button type="button" className={'pkfpick' + (isCur(t, g) ? ' on' : '') + (on.length < all.length ? ' pkfwarn' : '')} disabled={!all.length} onClick={() => setPick({ t, g })}>
                  {on.length}/{all.length} chủ đề <small>· {per(on)} tiết</small> ›</button></td> }
              return Array.from({ length: nSl(t) }, (_, i) => { const sl = i + 1, list = tps(t.code, g, sl), on = list.filter(x => !skip.has(x.id))
                return <td key={t.code + sl} className="pkfcell">{i === 0 && rm}<div className="pkfhc">
                  <select value={draft[dk(t.code, g, sl)] ?? ''} onChange={e => setMod(t.code, g, sl, e.target.value)} aria-label={`${t.name} · ${gradeName(g)} · HP${sl}`}>
                    <option value="">{sl === 1 ? 'Chọn học phần' : '—'}</option>{modsOf(t).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
                  {list.length > 0 && <button type="button" className={'pkfpick' + (isCur(t, g, sl) ? ' on' : '') + (on.length < list.length ? ' pkfwarn' : '')} title={`${on.length} chủ đề · ${per(on)} tiết`} onClick={() => setPick({ t, g, sl })}>{on.length}/{list.length} CĐ ›</button>}
                </div></td> }) })}
            {(() => { const all = vt.flatMap(t => keysOf(t.code, g).length ? flatOn(t, g) : [])
              return <td className="pkftsum" title={`${all.length} chủ đề · ${per(all)} tiết`}>{all.length || '—'}</td> })()}
          </tr>)}</tbody></table></div> })()}
    </section>
    {pick && (() => { const all = pick.sl ? tps(pick.t.code, pick.g, pick.sl) : pickTopics(pick.t, pick.g), on = all.filter(x => !skip.has(x.id))
      const mn = pick.sl ? modules.find(m => m.id === draft[dk(pick.t.code, pick.g, pick.sl!)])?.name : ''
      const sh = pick.sl ? shr(pick.t.code, pick.g, pick.sl) : [], shIds = new Set(sh.map(x => x.id)), own = all.filter(x => !shIds.has(x.id))
      const groups = pick.sl ? [{ key: 'all', label: '', list: own }] : pickGroups(pick.t, pick.g)
      return <Drawer onClose={() => setPick(null)} title={<><TrackChip code={pick.t.code} /> Chủ đề {gradeName(pick.g)}{pick.sl ? ` · HP${pick.sl}${mn ? ' · ' + mn : ''}` : ''}</>}
        actions={<button className="primary" onClick={() => setPick(null)}>Xong</button>}>
        <div className="pkfbar"><span className="sub">Đang chọn</span><b className={on.length < all.length ? 'pkfwarn' : undefined}>{on.length} / {all.length}</b>
          <span className="sub">· {on.reduce((x, t) => x + (t.periods || 0), 0)} tiết</span>
          <span style={{ marginLeft: 'auto' }} /><button type="button" onClick={() => setAll(own, true)}>Chọn hết</button><button type="button" onClick={() => setAll(own, false)}>Bỏ hết</button></div>
        {/* Chia theo học phần như Khung chương trình (17/12): mỗi vị trí học phần một nhóm; chủ đề dùng chung ở nhiều vị trí vào nhóm "Dùng chung" */}
        {groups.map(gr => { const n = gr.list.filter(x => !skip.has(x.id))
          return <div key={gr.key} className="pkfgrp">
            {gr.label && <div className="pkfgh"><b>{gr.label}</b><span className="sub">· {n.length}/{gr.list.length} chủ đề · {n.reduce((x, t) => x + (t.periods || 0), 0)} tiết</span></div>}
            <div className="pkftopics">{gr.list.map(x => <label key={x.id} className={'pkftp' + (skip.has(x.id) ? '' : ' on')}>
              <input type="checkbox" checked={!skip.has(x.id)} onChange={() => flipTopic(x.id)} /><span className="sub pkfseq">{x.seq}</span><span className="pkfname">{x.title}</span><span className="sub">{x.periods} tiết</span></label>)}</div></div> })}
        {/* 235 (chốt 18/12): học phần ở cả HP1 và HP2 thì chủ đề dùng chung mặc định không có trong gói; đưa vào đúng một HP */}
        {sh.length > 0 && pick.sl && <div className="pkfgrp">
          <div className="pkfgh"><b>Dùng chung (chọn vào HP1 hoặc HP2)</b><span className="sub">· mặc định chưa chọn</span></div>
          <div className="pkftopics">{sh.map(x => { const at = place.get(placeKey(pick.t.code, pick.g, x.id)), here = at === pick.sl, other = at != null && !here
            return <label key={x.id} className={'pkftp' + (here ? ' on' : ' pkfsh')}>
              <input type="checkbox" checked={here} disabled={other} onChange={() => putPlace(pick.t.code, pick.g, x.id, here ? null : pick.sl!)} />
              <span className="sub pkfseq">{x.seq}</span><span className="pkfname">{x.title}</span><span className="sub">{x.periods} tiết</span>
              {other && <span className="pkfat">Đang ở HP{at}</span>}
              {!here && <button type="button" className="pkfmv" onClick={e => { e.preventDefault(); putPlace(pick.t.code, pick.g, x.id, pick.sl!) }}>{other ? `Chuyển sang HP${pick.sl}` : `+ Đưa vào HP${pick.sl}`}</button>}
            </label> })}</div></div>}
        <p className="sub">Chủ đề bỏ tick sẽ không có trong gói. Bấm Lưu ở form để lưu.</p>
      </Drawer> })()}
    {(() => { const btns = <>
      <button type="button" onClick={onCancel} disabled={busy}>Huỷ</button>
      <button type="button" className="primary" onClick={save} disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</button></>
      return slot ? createPortal(btns, slot) : <div className="actions" style={{ marginTop: 12 }}>{btns}</div> })()}
  </>
}

/** Nội dung một chủ đề (xem nhanh trong khung bên phải): Thông tin chung và 6 mục nằm trong TopicContents */
function TopicView({ t, admin, onChanged }: { t: ProgramTopic; mod?: string; sgk?: boolean; admin: boolean; onChanged?: (t?: ProgramTopic) => void }) {
  // 201: trường / Sở chỉ xem học liệu chủ đề đơn vị mình đang dùng; chủ đề gói khác chỉ hiện tên (chưa chạy migration thì coi như được xem)
  const [ok, setOk] = useState<boolean | null>(admin ? true : null)
  // Chủ đề chưa ban hành (224): trang chủ đề tự ghi "Học liệu sẽ có khi KDI ban hành"
  useEffect(() => { if (!admin) { if (!t.released) return setOk(true); supabase.rpc('topic_content_allowed', { p_topic: t.id }).then(({ data, error }) => setOk(error ? true : !!data)) } }, [t.id, t.released, admin])
  if (ok === null) return <p className="sub">Đang tải…</p>
  if (!ok) return <div className="pkgnocontent"><b>{t.title}</b><span className="sub">K{t.grade} · {t.periods} tiết</span>
    <p className="tcverban"><span>ⓘ Học liệu của chủ đề này chỉ mở cho trường đang dùng gói có chủ đề.</span></p></div>
  return <TopicContents topic={t} admin={admin} onTopicChanged={onChanged} />
}
