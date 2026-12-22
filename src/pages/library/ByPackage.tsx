import { MultiSelect } from '../../components/MultiSelect'
import { ViewToggle } from '../../components/ViewToggle'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { TrackChip } from '../../components/TrackName'
import { supabase, fetchAll } from '../../lib/supabase'
import { loadFrame, type ProgramModule, type ProgramTopic, type ProgramPackage, type PackageItem, type PackageSkip } from '../../lib/programFrame'
import { useStemTracks, trackLabel } from '../../lib/stemTracks'
import { trackName } from '../../lib/stemTracks'
import { TrackName } from '../../components/TrackName'
import { gradeName } from '../../lib/eduLevels'
import { PROGRAM_COLOR } from '../teacher/common'
import { Drawer } from '../../components/Drawer'
import { TopicContents, TOPIC_KINDS } from '../topicContents'
import { itemCols, ItemDrawer, type Kind, type Row as Item } from './Catalog'
import { DataTable, ColFilter, type Col } from '../../components/DataTable'
import { TreeHead } from '../../components/TreeHead'
import { LIB_FILTER, LIB_OPEN, takeLibFilter, takeLibOpen } from '../ppct/openTarget'
import { useTopicReview } from '../../lib/topicReview'
import { PartChips, PartsCell, PubPill, pubText, STAGE_LABEL, StatusPill, statusText, topicStage, useTopicParts, type TopicStage } from '../../lib/topicParts'
import { currentYear, loadSchoolPkgs } from '../../lib/schoolPackages'
import { contentItems } from '../../lib/packageContent'
import { Icon } from '../../components/Icon'
import { Tabs } from '../teacher/common'
import { HeadAction } from '../../components/PageFrame'
import { currentIds, orgWeek1, orgWeek1Many } from '../ppct/org'
import { weekDates } from '../ppct/school'
import { myTeacherId } from '../../lib/persona'
import { loadMyClassTracks } from '../../lib/myTracks'

// Học liệu theo chương trình (khung mới, thay tab cũ theo Chương trình giáo dục): Loại CT › Khối › Học phần → chủ đề,
// mỗi chủ đề có 6 nội dung (164–165). Cột cho biết chủ đề đã có kế hoạch giảng dạy, bài giảng chưa và số phiếu, bài kiểm tra, vật tư, học liệu.
// KDI thấy mọi chủ đề và sửa được; trường chỉ thấy chủ đề thuộc gói đã gán cho trường (năm học hiện tại), chỉ xem.

type Count = Record<'plan' | 'lecture' | 'worksheet' | 'test' | 'material' | 'resource', number>
type PlanWeek = { org: string; topic: string; from: number; to: number }
const ZERO: Count = { plan: 0, lecture: 0, worksheet: 0, test: 0, material: 0, resource: 0 }
const chip = (code: string) => <span className="progchip" style={{ background: PROGRAM_COLOR[code], color: '#fff' }}>{trackLabel(code)}</span>

/** Khung + quyền xem dùng chung cho 2 tab Học liệu: KDI thấy mọi chủ đề, trường chỉ chủ đề thuộc gói năm học hiện tại */
export function useLibFrame(orgId: string | null) {
  const [admin, setAdmin] = useState(false)
  const [modules, setModules] = useState<ProgramModule[]>([])
  const [topics, setTopics] = useState<ProgramTopic[]>([])
  const [allowed, setAllowed] = useState<Set<string> | null>(null)   // null = thấy tất cả
  const [multi, setMulti] = useState(false)   // Sở / Phòng: xem gộp các trường trực thuộc
  const [msg, setMsg] = useState('')
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    (async () => {
      const [{ data: adm }, fr] = await Promise.all([supabase.rpc('is_platform_admin'), loadFrame()])
      // Đặt khung + quyền xem cùng lúc ở cuối (11/12): trước đây đặt chủ đề trước khi tính xong `allowed` nên trường / giáo viên thấy chớp toàn bộ chủ đề mọi khối
      let ok: Set<string> | null = null, many = false
      if (!adm && orgId) {
        const { data: o } = await supabase.from('organizations').select('type').eq('id', orgId).maybeSingle()
        if ((o as { type?: string } | null)?.type === 'school') {
          // Năm học: năm hiện tại của trường; trường chưa khai báo năm học thì lấy năm học theo ngày (189: gói nhiều năm)
          const { data: y } = await supabase.from('academic_years').select('name').eq('org_id', orgId).eq('is_current', true).maybeSingle()
          const { data: ts } = await supabase.rpc('school_package_topic_list', { p_org: orgId, p_year: (y as { name: string } | null)?.name ?? currentYear() })
          ok = new Set(((ts ?? []) as { topic_id: string }[]).map(x => x.topic_id))
        } else {
          // Sở / Phòng (chốt 05/12): chủ đề trong các gói mà trường thuộc đơn vị đang dùng (đúng khối đang dùng)
          // 197: theo nội dung chốt lúc gán cho từng trường
          const { rows } = await loadSchoolPkgs(currentYear())
          const ids = new Set<string>()
          for (const r of rows) if (!r.stop_reason) for (const i of contentItems(r.content_id) ?? []) if (r.grades?.includes(i.grade)) i.topics?.forEach(t => ids.add(t))
          ok = ids; many = true
        }
      }
      setAdmin(!!adm); setModules(fr.modules); setTopics(fr.topics.filter(t => t.active)); setMsg(fr.error)
      setAllowed(ok); setMulti(many); setLoaded(true)
    })()
  }, [orgId])
  const modOf = useMemo(() => new Map(modules.map(m => [m.id, m])), [modules])
  const usable = useMemo(() => topics.filter(t => modOf.has(t.module_id) && (!allowed || allowed.has(t.id))), [topics, modOf, allowed])
  // Sửa một chủ đề tại chỗ (vd đổi trạng thái trong ngăn chi tiết) để bảng cập nhật mà không tải lại
  const patchTopic = (nt: ProgramTopic) => setTopics(ts => ts.map(x => x.id === nt.id ? { ...x, ...nt } : x))
  return { admin, multi, modules, modOf, usable, allowed, msg, loaded, patchTopic }
}

export function LibraryByPackage({ orgId, teacherId }: { orgId: string | null; teacherId?: string | null }) {
  const { tracks } = useStemTracks()
  const { admin, multi, modules, modOf, usable, allowed, msg, loaded, patchTopic } = useLibFrame(orgId)
  const [counts, setCounts] = useState<Map<string, Count>>(new Map())
  // 183: số trường đã xếp chủ đề vào phân phối đang dùng (năm học hiện tại) — ưu tiên soạn học liệu cho chủ đề sắp dạy
  const [sched, setSched] = useState<Map<string, Set<string>>>(new Map())
  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('ppct_org_plans').select('id, org_id, live_version, weeks_hk1, weeks_hk2').eq('school_year', currentYear()).not('live_version', 'is', null)
      const on = await currentIds(currentYear())   // bản theo gói đang dùng (225)
      const pl = ((data ?? []) as { id: string; org_id: string; live_version: number; weeks_hk1: number; weeks_hk2: number }[]).filter(x => !on || on.has(x.id))
      if (!pl.length) return setPlanWeeks([])
      const v = await supabase.from('ppct_org_versions').select('plan_id, version, items').in('plan_id', pl.map(x => x.id))
      const m = new Map<string, Set<string>>(), wk = new Map<string, [number, number, number]>(), pw: PlanWeek[] = []
      for (const x of (v.data ?? []) as { plan_id: string; version: number; items: { topic_id: string; week_from: number; week_to: number }[] }[]) {
        const p = pl.find(y => y.id === x.plan_id && y.live_version === x.version); if (!p) continue
        for (const it of x.items ?? []) { m.set(it.topic_id, (m.get(it.topic_id) ?? new Set()).add(p.org_id)); pw.push({ org: p.org_id, topic: it.topic_id, from: it.week_from, to: it.week_to }); if (p.org_id === orgId) wk.set(it.topic_id, [it.week_from, it.week_to, it.week_from <= p.weeks_hk1 ? 1 : 2]) }
      }
      if (orgId) {
        const w1 = await orgWeek1(orgId, currentYear()) ?? new Date(`${currentYear().slice(0, 4)}-09-05T00:00:00`)
        const W = Math.max(35, ...pl.filter(x => x.org_id === orgId).map(x => x.weeks_hk1 + x.weeks_hk2)), w = Math.floor((Date.now() - w1.getTime()) / (7 * 86400000)) + 1
        setWeek1(w1); setLastWeek(W); setNowWeek(w); setWeek(Math.min(W, Math.max(1, w)))
      }
      setSched(m); setWeeks(wk); setPlanWeeks(pw)
    })()
  }, [])
  // Sở / Phòng (chốt 08/12): trường trực thuộc đang dạy chủ đề tuần này / tuần sau, tuần tính theo lịch năm học của từng trường
  const [planWeeks, setPlanWeeks] = useState<PlanWeek[] | null>(null)
  const [teach, setTeach] = useState<Map<string, { now: string[]; next: string[] }> | null>(null)
  useEffect(() => {
    if (!multi || !planWeeks) return
    let off = false
    ;(async () => {
      const orgs = [...new Set(planWeeks.map(x => x.org))], week = new Map<string, number>(), name = new Map<string, string>()
      // 258: tuần 1 của mọi trường một lần gọi; tên trường theo lô 200 (giới hạn độ dài đường dẫn)
      const w1s = await orgWeek1Many(orgs, currentYear())
      for (const [id, w1] of w1s) if (w1) week.set(id, Math.floor((Date.now() - w1.getTime()) / (7 * 86400000)) + 1)
      for (let i = 0; i < orgs.length; i += 200) {
        const { data: o } = await supabase.from('organizations').select('id, name').in('id', orgs.slice(i, i + 200))
        for (const x of (o ?? []) as { id: string; name: string }[]) name.set(x.id, x.name)
        if (off) return
      }
      const m = new Map<string, { now: string[]; next: string[] }>()
      for (const x of planWeeks) {
        const w = week.get(x.org), n = name.get(x.org) ?? 'Trường'
        if (w == null || x.from > w + 1 || x.to < w) continue
        const e = m.get(x.topic) ?? { now: [], next: [] }; m.set(x.topic, e)
        const l = x.from <= w ? e.now : e.next
        if (!l.includes(n)) l.push(n)
      }
      setTeach(m)
    })()
    return () => { off = true }
  }, [multi, planWeeks])
  // Ghi rõ từng tuần kèm tên trường: "Tuần này: THCS A, THCS B và 3 trường khác"
  const names = (l: string[]) => l.length <= 3 ? l.join(', ') : `${l.slice(0, 2).join(', ')} và ${l.length - 2} trường khác`
  const teachLines = (t: ProgramTopic) => { const e = teach?.get(t.id); return e ? [e.now.length && `Tuần này: ${names(e.now)}`, e.next.length && `Tuần sau: ${names(e.next)}`].filter((x): x is string => !!x) : [] }
  const teachText = (t: ProgramTopic) => teachLines(t).join(' · ')
  const teachTip = (t: ProgramTopic) => { const e = teach?.get(t.id); return e ? [e.now.length && `Tuần này: ${e.now.join(', ')}`, e.next.length && `Tuần sau: ${e.next.join(', ')}`].filter(Boolean).join('\n') : undefined }
  const tparts = useTopicParts()
  const [weeks, setWeeks] = useState<Map<string, [number, number, number]>>(new Map())   // tuần dạy (từ, đến, học kỳ) theo phân phối đang dùng của trường
  const [nowWeek, setNowWeek] = useState<number | null>(null)
  const [cards, setCards] = useState<boolean | null>(null)   // null = mặc định: trường xem dạng thẻ, KDI dạng bảng
  // Trường, giáo viên (chốt 17/12): Tuần | Cả năm như Phân phối, mặc định Cả năm (chỗ tra cứu); Tuần chỉ gồm chủ đề dạy trong đúng tuần đang chọn
  const [week, setWeek] = useState(1)
  const [week1, setWeek1] = useState<Date | null>(null)
  const [lastWeek, setLastWeek] = useState(35)
  const [span, setSpan] = useState<'week' | 'year'>(() => { try { return localStorage.getItem('kdi-lib-span') === 'week' ? 'week' : 'year' } catch { return 'year' } })
  const pickSpan = (v: 'week' | 'year') => { setSpan(v); try { localStorage.setItem('kdi-lib-span', v) } catch { /* bỏ qua */ } }
  const [weekGrade, setWeekGrade] = useState<number | 'all'>('all')   // Tuần: ít chủ đề nên mở ra ở Tất cả khối
  const [yearAll, setYearAll] = useState(false)                       // Cả năm: mở ra ở khối đang dạy (cg), bấm Tất cả mới hiện mọi khối
  const [tf, setTf] = useState<string[]>([])                          // lọc Loại CT ở dạng thẻ (tên loại)
  const [cg, setCg] = useState<number | null>(null)          // khối đang xem ở dạng thẻ
  const [thisWeek, setThisWeek] = useState(false)
  const [q, setQ] = useState('')
  const [pf, setPf] = useState<string[]>([])   // KDI, dạng thẻ: lọc theo phần học liệu (cùng giá trị với cột Học liệu ở dạng Bảng)
  // Giáo viên (chốt 05/12): mở sẵn khối mình dạy. Chờ biết vai trò (loaded) rồi mới chạy
  // prep: đã biết khối mặc định (giáo viên) → mới vẽ thẻ, tránh chớp khối 1 rồi mới nhảy sang khối mình dạy
  const [prep, setPrep] = useState(false)
  // Giáo viên được phân công theo loại chương trình ở mọi lớp (chốt 15/12): chỉ thấy chủ đề của các loại đó. null = không giới hạn
  const [myTracks, setMyTracks] = useState<Set<string> | null>(null)
  useEffect(() => {
    if (!loaded) return
    if (admin || !orgId) { setPrep(true); return }
    myTeacherId(teacherId).then(async tid => {
      if (!tid) { setPrep(true); return }
      const [a, b, ct] = await Promise.all([supabase.from('timetable_entries').select('classes(grade)').eq('teacher_id', tid).eq('kind', 'stem'),
        supabase.from('teaching_assignments').select('classes(grade)').eq('teacher_id', tid), loadMyClassTracks(tid)])
      const sets = [...ct.values()]
      if (sets.length && sets.every(x => x)) setMyTracks(new Set(sets.flatMap(x => [...x!])))
      const gs = [...(a.data ?? []), ...(b.data ?? [])].map(x => (x as unknown as { classes: { grade: number } | null }).classes?.grade).filter((g): g is number => g != null)
      if (gs.length) setCg(Math.min(...gs))
      setPrep(true)
    }, () => setPrep(true))
  }, [loaded, admin, orgId, teacherId])
  useEffect(() => { if (admin) setThisWeek(false) }, [admin])   // KDI không có Tuần này
  const [sel, setSel] = useState('')            // '' | 't:CT1' | 'm:<id>' | 'g:<module>:<grade>'
  const [open, setOpen] = useState<ProgramTopic | null>(null)
  // Đổi trạng thái chủ đề trong ngăn chi tiết (Ban hành, Ngừng dùng, Dùng lại): sửa luôn dòng trong bảng và chủ đề đang mở
  const topicChanged = (nt?: ProgramTopic) => { if (!nt) return
    patchTopic(nt); setOpen(o => o && o.id === nt.id ? { ...o, ...nt } : o) }
  // KDI: bấm thông báo duyệt ở chuông → mở thẳng chủ đề
  useEffect(() => {
    if (!admin || !loaded) return
    const go = () => { const id = takeLibOpen(), t = id && usable.find(x => x.id === id); if (t) setOpen(t) }
    go(); window.addEventListener(LIB_OPEN, go); return () => window.removeEventListener(LIB_OPEN, go)
  }, [admin, loaded, usable])
  // KDI: hàng lọc theo trạng thái (chốt 08/12), chọn nhiều; Chờ duyệt gồm cả chủ đề đã ban hành đang chờ duyệt thay đổi
  const [stages, setStages] = useState<TopicStage[]>([])
  // KDI: mở từ thẻ loại chương trình → chọn loại CT trên cây + lọc chủ đề chưa ban hành
  useEffect(() => {
    if (!admin || !loaded) return
    const go = () => { const c = takeLibFilter(); if (c) { setSel('t:' + c); setStages(['empty', 'building', 'pending']) } }
    go(); window.addEventListener(LIB_FILTER, go); return () => window.removeEventListener(LIB_FILTER, go)
  }, [admin, loaded])
  const { info: review } = useTopicReview(admin)
  const stagesOf = (t: ProgramTopic): TopicStage[] => { const s = topicStage(t, tparts, true); return s === 'released' && t.review === 'pending' ? [s, 'pending'] : [s] }
  const inStage = (t: ProgramTopic) => !admin || !stages.length || stagesOf(t).some(s => stages.includes(s))
  // 22/12: lọc trạng thái là một ô chọn nhiều (kèm số), thay 3–4 nút nhãn đẩy ô tìm co lại / hàng công cụ rớt dòng
  const stageBar = (l: ProgramTopic[]) => <MultiSelect compact ariaLabel="Trạng thái" placeholder="Trạng thái" value={stages} onChange={v => setStages(v as TopicStage[])}
    options={(['empty', 'building', 'pending', 'released'] as TopicStage[]).filter(k => k !== 'pending' || review?.enabled || stages.includes(k))
      .map(k => [k, `${STAGE_LABEL[k]} (${l.filter(t => stagesOf(t).includes(k)).length})`] as [string, string])} />
  const [fold, setFold] = useState<Record<string, boolean>>({})   // nhánh cây đang mở
  const [pkgs, setPkgs] = useState<{ list: ProgramPackage[]; items: PackageItem[]; skips: Set<string> }>({ list: [], items: [], skips: new Set() })
  useEffect(() => {
    Promise.all([
      supabase.from('program_packages').select('id, code, name, sort, active').order('sort').order('code'),
      supabase.from('program_package_items').select('package_id, track_code, grade, slot, module_id, note'),
      supabase.from('program_package_topic_skips').select('package_id, topic_id'),
    ]).then(([p, i, k]) => setPkgs({
      list: ((p.data ?? []) as ProgramPackage[]).filter(x => x.active !== false),
      items: (i.data ?? []) as PackageItem[],
      skips: new Set(((k.data ?? []) as PackageSkip[]).map(x => x.package_id + '|' + x.topic_id)),
    }))
  }, [])
  // Gói có chủ đề này: gói dùng học phần của chủ đề ở đúng khối, trừ khi gói bỏ riêng chủ đề đó
  const pkgOf = useMemo(() => {
    const m = new Map<string, ProgramPackage[]>()
    for (const t of usable) m.set(t.id, pkgs.list.filter(p => !pkgs.skips.has(p.id + '|' + t.id) &&
      pkgs.items.some(i => i.package_id === p.id && i.module_id === t.module_id && i.grade === t.grade)))
    return m
  }, [usable, pkgs])

  // Gộp Danh mục học liệu: tải luôn các mục (đếm ✓ theo chủ đề và liệt kê khi chọn một loại học liệu)
  const [items, setItems] = useState<Item[]>([])
  const [mode, setMode] = useState<'topic' | Kind>('topic')
  const [lastKind, setLastKind] = useState<Kind>('plan')   // tab con đang chọn khi quay lại "Theo loại học liệu"
  const [view, setView] = useState<Item | null>(null)
  const loadCounts = () => fetchAll(() => supabase.from('program_topic_items').select('*').order('seq').order('id')).then(({ data }) => {
    const rows = (data ?? []) as Item[]
    const m = new Map<string, Count>()
    for (const r of rows) { const c = m.get(r.topic_id) ?? { ...ZERO }; c[r.kind as keyof Count]++; m.set(r.topic_id, c) }
    setCounts(m); setItems(rows)
  })
  useEffect(() => { loadCounts() }, [])

  const cnt = (t: ProgramTopic) => counts.get(t.id) ?? ZERO
  const isEmpty = (c: Count) => Object.values(c).every(n => n === 0)
  const inSel = (t: ProgramTopic) => {
    const m = modOf.get(t.module_id)!
    if (!sel) return true
    const [k, a, b] = sel.split(':')
    return k === 't' ? m.track_code === a : k === 'k' ? m.track_code === a && t.grade === Number(b) : m.id === a && t.grade === Number(b)
  }
  const sorted = [...usable].filter(t => !myTracks || myTracks.has(modOf.get(t.module_id)?.track_code ?? '')).sort((a, b) => {
    const ma = modOf.get(a.module_id)!, mb = modOf.get(b.module_id)!
    const ta = tracks.findIndex(x => x.code === ma.track_code), tb = tracks.findIndex(x => x.code === mb.track_code)
    return ta - tb || a.grade - b.grade || ma.sort - mb.sort || ma.name.localeCompare(mb.name) || a.seq - b.seq
  })
  const shown = sorted.filter(inSel)
  // 6 cột nội dung cùng một kiểu: có thì ✓ xanh (rê chuột xem số lượng), chưa có thì "—" xám, canh giữa
  const n = (v: number) => v ? <span className="cnum cyes" title={`${v} mục`}>✓</span> : <span className="cnum cnone" title="Chưa có">—</span>

  const tiet = (l: ProgramTopic[]) => l.reduce((x, t) => x + (t.periods || 0), 0)
  const [sk, sa, sb] = sel.split(':')
  const selMod = sk === 'g' ? sa : ''
  const selTr = sk === 't' || sk === 'k' ? sa : selMod ? modOf.get(selMod)?.track_code : ''
  const selGrade = sk === 'k' || sk === 'g' ? Number(sb) : null
  // Cây: Loại CT › Khối › Học phần (chỉ những nhánh có chủ đề khớp bộ lọc của bảng, giữ nhánh đang chọn; loại CT không dùng học phần thì dừng ở Khối)
  const tracksSorted = [...tracks].sort((a, b) => a.code.localeCompare(b.code, 'vi', { numeric: true }))
  const treeOf = (src: ProgramTopic[]) => tracksSorted.filter(tr => src.some(t => modOf.get(t.module_id)?.track_code === tr.code) || selTr === tr.code).map(tr => {
    const inTr = src.filter(t => modOf.get(t.module_id)?.track_code === tr.code)
    const gs = [...new Set([...inTr.map(t => t.grade), ...(selTr === tr.code && selGrade != null ? [selGrade] : [])])].sort((a, b) => a - b)
    return { tr, n: inTr.length, gs: gs.map(g => {
      const inG = inTr.filter(t => t.grade === g)
      const mods = modules.filter(m => inG.some(t => t.module_id === m.id) || (selMod === m.id && selGrade === g)).map(m => { const x = inG.filter(t => t.module_id === m.id); return { m, n: x.length, ti: tiet(x) } })
      return { g, n: inG.length, ti: tiet(inG), mods }
    }), ti: tiet(inTr), nMod: new Set(inTr.map(t => t.module_id)).size }
  })
  // Nhánh mở khi bấm ▸ hoặc khi đang chọn mục bên trong
  const isOpen = (key: string, inside: boolean) => fold[key] ?? inside
  const node = (key: string, label: ReactNode, count: number, caret: 'none' | 'open' | 'shut' | 'leaf', sub?: string) =>
    <div key={key} className="gtrow">
      {caret === 'none' ? null : caret === 'leaf' ? <span className="gtcaret" aria-hidden /> :
        <button type="button" className="gtcaret" aria-expanded={caret === 'open'} aria-label={caret === 'open' ? 'Thu gọn' : 'Mở'}
          onClick={() => setFold({ ...fold, [key]: caret !== 'open' })}>{caret === 'open' ? '▾' : '▸'}</button>}
      <button type="button" className={'gtitem' + (sel === key ? ' on' : '')} aria-pressed={sel === key}
        title={sel === key ? 'Bấm lần nữa để bỏ chọn (xem tất cả)' : `${count} chủ đề`}
        onClick={() => { setSel(sel === key ? '' : key); if (caret === 'shut') setFold({ ...fold, [key]: true }) }}>
        <span className="gtlbl">{label}{sub && <small className="gtsubl">{sub}</small>}</span><span className="gtcnt">{count}</span></button></div>

  const has = (v: number) => (v ? 'Đã có' : 'Chưa có')
  // Số phần đã có: theo useTopicParts (tính cả bài giảng tương tác KDI gắn chủ đề, 191)
  const nParts = (t: ProgramTopic) => tparts?.get(t.id)?.size ?? 0
  const num = (k: keyof Count, label: string): Col<ProgramTopic> => ({ key: k, label, thClass: 'c-fit', text: t => has(cnt(t)[k]), cell: t => n(cnt(t)[k]) })
  const cols: Col<ProgramTopic>[] = [
    { key: 'title', label: 'Chủ đề/ Dự án', fixed: true, text: t => `${t.title} ${t.code ?? ''}`, cell: t => <b title={t.code ?? undefined}>{t.title}</b> },
    { key: 'grade', thClass: 'c-fit', label: 'Khối', text: t => gradeName(t.grade), cell: t => gradeName(t.grade) },
    { key: 'mod', thClass: 'c-fit', label: 'Học phần', text: t => modOf.get(t.module_id)!.name, cell: t => <span className="nw">{modOf.get(t.module_id)!.name}</span> },
    { key: 'periods', thClass: 'c-fit', label: 'Tiết', text: t => String(t.periods), cell: t => <span className="cnum">{t.periods}</span> },
    { key: 'state', thClass: 'c-fit', label: 'Trạng thái', text: t => statusText(t, tparts, admin), values: t => stagesOf(t).map(s => STAGE_LABEL[s]), cell: t => <StatusPill t={t} ver={admin} /> },
    // 6 phần học liệu gộp một cột chấm (chốt 05/12). Không bắt buộc đủ 6 phần (11/12): lọc theo cột: Chưa đủ 6 phần / Đủ 6 phần / Chưa có từng phần
    { key: 'parts', label: 'Học liệu', thClass: 'c-fit', text: t => nParts(t) + '/6',
      values: t => { const h = tparts?.get(t.id); return nParts(t) < 6 ? ['Chưa đủ 6 phần', ...TOPIC_KINDS.filter(k => !h?.has(k.key)).map(k => 'Chưa có ' + k.label)] : ['Đủ 6 phần'] },
      vfirst: ['Chưa đủ 6 phần', 'Đủ 6 phần', ...TOPIC_KINDS.map(k => 'Chưa có ' + k.label)],
      cell: t => <PartsCell m={tparts} topicId={t.id} /> },
    // Số trường đã xếp lịch chủ đề: chỉ KDI cần (trường xem học liệu của mình thì bỏ cột này)
    ...(admin ? [{ key: 'sched', label: 'Trường đã xếp lịch', thClass: 'c-fit', text: (t: ProgramTopic) => String(sched.get(t.id)?.size ?? 0),
      cell: (t: ProgramTopic) => { const k = sched.get(t.id)?.size ?? 0; return k ? <span className="cnum">{k}</span> : <span className="sub">—</span> } }] : []),
    // Cột Gói (mọi gói KDI có chủ đề này): chỉ KDI; trường chỉ thấy chủ đề trong gói của mình
    ...(admin ? [{ key: 'pkg', label: 'Gói', thClass: 'c-fit', text: (t: ProgramTopic) => (pkgOf.get(t.id) ?? []).map(p => p.name).join(', '),
      cell: (t: ProgramTopic) => { const ps = pkgOf.get(t.id) ?? []; return ps.length ? <span className="nw">{ps.map(p => p.name).join(', ')}</span> : <span className="sub">—</span> } }] : []),
    { key: 'track', label: 'Loại CT', thClass: 'c-fit', text: t => tracks.find(x => x.code === modOf.get(t.module_id)!.track_code)?.name ?? trackLabel(modOf.get(t.module_id)!.track_code),
      cell: t => { const c = modOf.get(t.module_id)!.track_code; return <span className="nw"><span className="progdot" style={{ background: PROGRAM_COLOR[c] }} />{tracks.find(x => x.code === c)?.name ?? trackLabel(c)}</span> } },
  ]
  // Bảng của trường (chốt 04/12): gọn 7 cột, thêm tuần dạy theo phân phối của trường.
  // Học liệu với trường, Sở, giáo viên theo trạng thái (chốt 10/12): Đã ban hành / KDI đang soạn, không hiện số phần, không lọc "Thiếu …"
  // KDI vẫn xem 6 chấm (PartsCell) để soạn tiếp
  const partIcons = (t: ProgramTopic) => <PartsCell m={tparts} topicId={t.id} />
  const wkText = (t: ProgramTopic) => { const w = weeks.get(t.id); return w ? (w[0] === w[1] ? `Tuần ${w[0]}` : `Tuần ${w[0]}–${w[1]}`) : '' }
  // Ít cột nên chia theo tỉ lệ (chốt 08/12): cột Chủ đề không ăn hết phần dư
  const schoolCols: Col<ProgramTopic>[] = [
    { ...cols[0], w: multi ? '22%' : '30%' }, { ...cols[1], w: '8%' },
    { key: 'track', label: 'Loại CT', w: '17%', thClass: 'c-fit', text: t => trackName(modOf.get(t.module_id)!.track_code), cell: t => <TrackName code={modOf.get(t.module_id)!.track_code} /> },
    { ...cols[2], w: '13%' }, { ...cols[3], w: '6%' },
    // Sở / Phòng xem gộp nhiều trường nên không có một tuần dạy chung: hiện số trường đang dạy
    multi ? { key: 'teach', label: 'Trường dạy tuần này, tuần sau', w: '21%', text: teachText, cell: t => teachText(t) ? <span title={teachTip(t)}>{teachText(t)}</span> : <span className="sub">—</span> }
    : { key: 'week', label: 'Tuần dạy', w: '11%', thClass: 'c-fit', text: t => wkText(t), cell: t => wkText(t) || <span className="sub">—</span> },
    { key: 'parts', label: 'Học liệu', w: '15%', text: t => pubText(t), cell: t => <PubPill t={t} /> },
  ]
  const crumb = !sel ? 'Tất cả' : [`${trackLabel(selTr!)} · ${tracks.find(x => x.code === selTr)?.name ?? ''}`,
    selGrade != null && gradeName(selGrade), selMod && modOf.get(selMod)?.name].filter(Boolean).join(' › ')

  // Chọn một loại học liệu: bảng liệt kê từng mục của các chủ đề đang lọc (thay tab Danh mục học liệu cũ)
  const topicOf = new Map(shown.map(t => [t.id, t])), topicAll = new Map(usable.map(t => [t.id, t]))
  // Bảng nhận mọi mục của các chủ đề dùng được; cây (theo bộ lọc của bảng) lọc tiếp theo mục đang chọn
  const kindRows = mode === 'topic' ? [] : items.filter(i => i.kind === mode && topicAll.has(i.topic_id))
  const flat = (t: ProgramTopic) => tracks.find(x => x.code === modOf.get(t.module_id)?.track_code)?.use_modules === false
  const topicLink = (t: ProgramTopic) => <button type="button" className="linkbtn" onClick={e => { e.stopPropagation(); setOpen(t) }}>{t.title}</button>
  const kcols = mode === 'topic' ? [] : itemCols(mode, i => topicAll.get(i.topic_id)!, modOf, flat, topicLink)
  const nOf = (k: Kind) => items.filter(i => i.kind === k && topicOf.has(i.topic_id)).length
  // Hai cách xem (chốt 18/12), chỉ KDI: Theo chủ đề · Theo loại học liệu; tab thứ hai có hàng tab con 6 loại.
  // Trường, Sở, giáo viên chỉ có danh sách chủ đề: không hàng tab, nút Tuần này / Thẻ | Bảng lên hàng tab của khung (HeadAction).
  const nKinds = TOPIC_KINDS.reduce((a, k) => a + nOf(k.key), 0)
  const pills = <Tabs<string> value={mode === 'topic' ? 'topic' : 'kinds'} onChange={v => setMode(v === 'topic' ? 'topic' : lastKind)}
    items={[['topic', 'Theo chủ đề', shown.length], ['kinds', 'Theo loại học liệu', nKinds]]} />
  const kindTabs = <Tabs<string> value={mode} onChange={v => { setMode(v as Kind); setLastKind(v as Kind) }}
    items={TOPIC_KINDS.map(k => [k.key, k.label, nOf(k.key)] as [string, string, number])} />

  const asCards = mode === 'topic' && (cards ?? !admin)
  const viewBtn = <ViewToggle value={asCards ? 'cards' : 'list'} onChange={v => { if (v === 'cards') setCards(true); else { setCards(false); setMode('topic') } }} />
  const grades = [...new Set(sorted.map(t => t.grade))].sort((a, b) => a - b)
  const g0 = cg != null && grades.includes(cg) ? cg : grades[0]
  const inWeek = (t: ProgramTopic) => !!teach?.has(t.id)   // Sở / Phòng: có trường dạy tuần này, tuần sau
  // Một trường (giáo viên, trường): Tuần | Cả năm
  const single = !admin && !multi, hasWeeks = single && weeks.size > 0, byWeek = hasWeeks && span === 'week'
  const at = (t: ProgramTopic, n: number | null) => { const w = weeks.get(t.id); return !!w && n != null && w[0] <= n && w[1] >= n }
  const spanBar = hasWeeks && <>
    <span className="segmented viewtoggle" role="group" aria-label="Phạm vi">
      <button type="button" className={byWeek ? 'on' : ''} aria-pressed={byWeek} onClick={() => pickSpan('week')}>Tuần</button>
      <button type="button" className={byWeek ? '' : 'on'} aria-pressed={!byWeek} onClick={() => pickSpan('year')}>Cả năm</button></span>
    {byWeek && <div className="seg" role="group" aria-label="Tuần">
      <button type="button" aria-label="Tuần trước" disabled={week <= 1} onClick={() => setWeek(week - 1)}>←</button>
      <button type="button" className={week === nowWeek ? 'on' : ''} title={(week1 ? weekDates(week1, week) : '') + (week === nowWeek ? '' : ' · bấm để về tuần này')} onClick={() => setWeek(Math.min(lastWeek, Math.max(1, nowWeek ?? 1)))}>Tuần {week}</button>
      <button type="button" aria-label="Tuần sau" disabled={week >= lastWeek} onClick={() => setWeek(week + 1)}>→</button></div>}</>
  const partVals = (t: ProgramTopic) => { const h = tparts?.get(t.id); return nParts(t) < 6 ? ['Chưa đủ 6 phần', ...TOPIC_KINDS.filter(k => !h?.has(k.key)).map(k => 'Chưa có ' + k.label)] : ['Đủ 6 phần'] }
  const partOrder = ['Chưa đủ 6 phần', 'Đủ 6 phần', ...TOPIC_KINDS.map(k => 'Chưa có ' + k.label)]
  const cardBase = sorted.filter(t => (thisWeek ? inWeek(t) : t.grade === g0) && inStage(t) && (!q || t.title.toLowerCase().includes(q.toLowerCase())))
  const cardList = !pf.length ? cardBase : cardBase.filter(t => partVals(t).some(v => pf.includes(v)))
  const partOpts = (): [string, number][] => { const m = new Map<string, number>(); cardBase.forEach(t => partVals(t).forEach(v => m.set(v, (m.get(v) ?? 0) + 1))); pf.forEach(v => { if (!m.has(v)) m.set(v, 0) })
    return [...m].sort((a, b) => partOrder.indexOf(a[0]) - partOrder.indexOf(b[0])) }
  const byTrack = tracksSorted.map(tr => ({ tr, list: cardList.filter(t => modOf.get(t.module_id)?.track_code === tr.code) })).filter(x => x.list.length)

  if (!loaded || !prep || (single && !planWeeks)) return <p className="sub">Đang tải…</p>
  const drawer = open && (() => { const m = modOf.get(open.module_id)
    return <Drawer onClose={() => { setOpen(null); loadCounts() }} title={<><TrackChip code={m?.track_code} /> {open.title}</>}>
      <TopicContents topic={open} admin={admin} module={m} onTopicChanged={topicChanged} />
    </Drawer> })()
  // Trường, giáo viên dạng Thẻ (chốt 17/12): một hàng công cụ như Phân phối: Tìm · Khối (bấm một lần) · Loại CT | Tuần | Cả năm · ← Tuần n → · Thẻ | Bảng
  if (asCards && single) {
    const g = byWeek ? weekGrade : yearAll ? 'all' : g0
    const pickG = (x: number | 'all') => { if (byWeek) setWeekGrade(x); else { setYearAll(x === 'all'); if (x !== 'all') setCg(x) } }
    const track = (t: ProgramTopic) => modOf.get(t.module_id)!.track_code
    const base = sorted.filter(t => (g === 'all' || t.grade === g) && (!byWeek || at(t, week)) && (!q.trim() || t.title.toLowerCase().includes(q.trim().toLowerCase())))
    const list = base.filter(t => !tf.length || tf.includes(trackName(track(t))))
      .sort((a, b) => (weeks.get(a.id)?.[0] ?? 999) - (weeks.get(b.id)?.[0] ?? 999) || (weeks.get(a.id)?.[1] ?? 999) - (weeks.get(b.id)?.[1] ?? 999))
    const opts = new Map<string, number>(); base.forEach(t => opts.set(trackName(track(t)), (opts.get(trackName(track(t))) ?? 0) + 1)); tf.forEach(x => { if (!opts.has(x)) opts.set(x, 0) })
    const card = (t: ProgramTopic) => <button key={t.id + t.grade} type="button" className={'libcard' + (at(t, nowWeek) ? ' now' : '')} title={modOf.get(t.module_id)?.name} onClick={() => setOpen(t)}>
      <span className="libtop"><TrackName code={track(t)} /><PubPill t={t} /></span>
      <b className="libct">{t.title}</b>
      <span className="sub">{[gradeName(t.grade), wkText(t), `${t.periods} tiết`].filter(Boolean).join(' · ')}</span>
      {t.released ? <PartChips m={tparts} topicId={t.id} /> : <span className="sub">Chưa có học liệu</span>}</button>
    const sec = (name: string, l: ProgramTopic[]) => l.length > 0 && <section key={name}>{name && <div className="pp-hk">{name} · {l.length} chủ đề · {tiet(l)} tiết</div>}<div className="libcards lib3">{l.map(card)}</div></section>
    return <>
      {msg && <p className="msg">{msg}</p>}
      <div className="libbar libone">
        <input className="libq" placeholder="Tìm chủ đề" value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm chủ đề" />
        {grades.length > 1 && <div className="seg" role="group" aria-label="Khối">
          <button type="button" className={g === 'all' ? 'on' : ''} aria-pressed={g === 'all'} onClick={() => pickG('all')}>Tất cả</button>
          {grades.map((x, i) => <button key={x} type="button" className={g === x ? 'on' : ''} aria-pressed={g === x} aria-label={gradeName(x)} title={`${gradeName(x)} · ${sorted.filter(t => t.grade === x).length} chủ đề`}
            onClick={() => pickG(x)}>{i ? gradeName(x).replace('Khối ', '') : gradeName(x)}</button>)}</div>}
        {(opts.size > 1 || tf.length > 0) && <ColFilter pin label="Loại CT" options={[...opts]} value={tf} onChange={setTf} fewNoSearch />}
        <span className="libend">{spanBar}{viewBtn}</span></div>
      {!list.length ? <p className="sub">{allowed && !allowed.size ? 'Chưa có gói STEM nào đang dùng trong năm học hiện tại.' : q.trim() || tf.length ? 'Không có chủ đề phù hợp.' : byWeek ? `Không có chủ đề nào trong tuần ${week}.` : 'Chưa có chủ đề nào.'}</p>
        : byWeek || !hasWeeks ? sec('', list)
        : <>{sec('Học kỳ I', list.filter(t => weeks.get(t.id)?.[2] === 1))}{sec('Học kỳ II', list.filter(t => weeks.get(t.id)?.[2] === 2))}{sec('Chưa xếp tuần', list.filter(t => !weeks.has(t.id)))}</>}
      {drawer}
    </>
  }
  if (asCards) return <>
    {msg && <p className="msg">{msg}</p>}
    {/* KDI dạng Thẻ vẫn giữ hàng tab Theo chủ đề · Theo loại học liệu (18/12); Thẻ | Bảng nằm cuối hàng tab */}
    {admin && <div className="subtabsrow libtabs">{pills}<div className="subact">{viewBtn}</div></div>}
    {/* KDI, Sở / Phòng. Hai hàng cố định (12/12): Khối + Thẻ | Bảng; hàng dưới: ô tìm (trái) · Học liệu · trạng thái · Tuần này */}
    <div className="libbar">
      <div className="seg" role="tablist" aria-label="Khối">{grades.map(g => <button key={g} type="button" role="tab" aria-selected={!thisWeek && g === g0} className={!thisWeek && g === g0 ? 'on' : ''}
        onClick={() => { setCg(g); setThisWeek(false) }}>{gradeName(g)} <small className="sub">{sorted.filter(t => t.grade === g).length}</small></button>)}</div>
      {!admin && <span className="libend">{viewBtn}</span>}</div>
    <div className="libbar lib2">
      <input className="libq" placeholder="Tìm chủ đề…" value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm chủ đề" />{admin && <ColFilter pin label="Học liệu" options={partOpts()} value={pf} onChange={setPf} fewNoSearch />}
      {admin && stageBar(sorted.filter(t => t.grade === g0))}
      {multi && <button type="button" className={'libweek' + (thisWeek ? ' on' : '')} onClick={() => setThisWeek(!thisWeek)}><Icon n="calendar" /> Tuần này{nowWeek != null && nowWeek > 0 ? ` (T${nowWeek}–${nowWeek + 1})` : ''}</button>}
    </div>
    {!byTrack.length && <p className="sub">{!loaded ? 'Đang tải…' : allowed && !allowed.size ? 'Chưa có gói STEM nào đang dùng trong năm học hiện tại.' : thisWeek ? (teach ? 'Chưa có trường nào dạy theo phân phối đã ban hành trong tuần này và tuần sau.' : 'Đang tải…') : 'Không có chủ đề phù hợp.'}</p>}
    {byTrack.map(({ tr, list }) => <section key={tr.code} className="libgrp" style={{ borderTopColor: PROGRAM_COLOR[tr.code] }}>
      <h3>{chip(tr.code)} {tr.name} <small className="sub">{list.length} chủ đề · {tiet(list)} tiết</small></h3>
      <div className="libcards">{list.map(t => { return <button key={t.id + t.grade} type="button" className="libcard" onClick={() => setOpen(t)}>
          <span className="libtop"><b className="libct">{t.title}</b>{admin ? t.active && !t.released && <StatusPill t={t} ver /> : <PubPill t={t} />}</span>
          <span className="sub">{thisWeek ? gradeName(t.grade) + ' · ' : ''}{modOf.get(t.module_id)?.name} · {t.periods} tiết</span>
          {multi && teachLines(t).map(x => <span key={x} className="libteach" title={teachTip(t)}>{x}</span>)}
          {admin ? partIcons(t) : t.released ? <PartChips m={tparts} topicId={t.id} /> : <span className="sub">Học liệu sẽ có khi KDI ban hành.</span>}
        </button> })}</div>
    </section>)}
    {drawer}
  </>

  return <>
    {msg && <p className="msg">{msg}</p>}
    {admin ? <>
      <div className="subtabsrow libtabs">{pills}<div className="subact">{mode === 'topic' && viewBtn}</div></div>
      {mode !== 'topic' && <div className="subtabsrow libtabs libkinds">{kindTabs}</div>}</>
    : <HeadAction><span className="tools">
      {multi && <button type="button" className={'libweek' + (thisWeek ? ' on' : '')} onClick={() => setThisWeek(!thisWeek)}><Icon n="calendar" /> Tuần này{nowWeek != null && nowWeek > 0 ? ` (T${nowWeek}–${nowWeek + 1})` : ''}</button>}{viewBtn}</span></HeadAction>}
    <div className="fwtree ttcompact"><DataTable key={mode + admin + multi} id={mode === 'topic' ? (admin ? 'lib-topics-v2' : multi ? 'lib-topics-so' : 'lib-topics-school') : 'lib-items-' + mode} pro rows={(mode === 'topic' ? (byWeek ? sorted.filter(t => at(t, week)) : !admin && thisWeek ? sorted.filter(inWeek) : sorted.filter(inStage)) : kindRows) as never[]} rowKey={(r: { id: string }) => r.id}
      cols={(mode === 'topic' ? (admin ? cols : schoolCols) : kcols) as never[]} noun={mode === 'topic' ? 'chủ đề' : 'mục'}
      onRow={((r: ProgramTopic & Item) => mode === 'topic' ? setOpen(r) : mode === 'material' ? setOpen(topicAll.get(r.topic_id)!) : setView(r)) as never} className="slt"
      left={admin && mode === 'topic' ? stageBar(shown) : single ? (mode === 'topic' ? <>{spanBar}{sel && <b className="fwcap">{crumb}</b>}</> : sel ? <b className="fwcap">{crumb}</b> : undefined) : sel || allowed ? <span className="fwcap">{sel && <b>{crumb}</b>}{allowed ? <span className="sub">{sel ? ' · ' : ''}theo gói đang dùng</span> : null}</span> : undefined}
      empty={<span className="sub">{!loaded ? 'Đang tải…' : allowed && !allowed.size ? 'Chưa có gói STEM nào đang dùng trong năm học hiện tại.' : byWeek && mode === 'topic' ? `Không có chủ đề nào trong tuần ${week}.` : 'Không có chủ đề phù hợp.'}</span>}
      tree={((pre: (ProgramTopic | Item)[]) => {
        // Chủ đề khớp bộ lọc của bảng: chế độ chủ đề lấy thẳng các dòng, chế độ học liệu lấy chủ đề của các mục còn lại
        const ids = new Set(pre.map(r => mode === 'topic' ? r.id : (r as Item).topic_id))
        const src = sorted.filter(t => ids.has(t.id))
        return { keep: (r: ProgramTopic | Item) => { const t = mode === 'topic' ? r as ProgramTopic : topicAll.get((r as Item).topic_id); return !!t && inSel(t) }, aside: <nav className="gtree" aria-label="Loại CT › Khối › Học phần">
        <TreeHead title="Loại CT › Khối › Học phần" />
        {node('', 'Tất cả', src.length, 'none', `${tiet(src)} tiết`)}
        {treeOf(src).map(({ tr, n: tn, gs, ti, nMod }) => { const tk = 't:' + tr.code, to = isOpen(tk, selTr === tr.code && sel !== tk), withMod = tr.use_modules !== false
          return <div key={tr.code} className="gtlv">
            {node(tk, <><span className="progdot" style={{ background: PROGRAM_COLOR[tr.code] }} />{tr.name}</>, tn, to ? 'open' : 'shut', withMod ? `${nMod} học phần · ${ti} tiết` : `${ti} tiết`)}
            {to && <div className="gtsub">{gs.map(({ g, n: gn, mods, ti: gt }) => {
              const gk = `k:${tr.code}:${g}`
              if (!withMod) return node(gk, gradeName(g), gn, 'leaf', `${gt} tiết`)
              const go = isOpen(gk, selTr === tr.code && selGrade === g && sel !== gk)
              return <div key={gk} className="gtlv">{node(gk, gradeName(g), gn, go ? 'open' : 'shut', `${mods.length} học phần · ${gt} tiết`)}
                {go && <div className="gtsub">{mods.map(({ m, n: mn, ti: mt }) => node(`g:${m.id}:${g}`, m.name, mn, 'leaf', `${mt} tiết`))}</div>}</div>
            })}</div>}
          </div> })}
      </nav> } }) as never} /></div>
    {drawer}
    {view && <ItemDrawer item={view} topicTitle={topicAll.get(view.topic_id)?.title} onClose={() => setView(null)} />}
  </>
}
